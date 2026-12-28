import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { ipc, parseIpcError } from '../ipc/bridge'
import { useSettingsStore } from './settings'
import { updateCompletionContext } from '../editor/snippets-and-spell'
import { basenameOf } from './documents'
import type {
  ProjectReplacePreview,
  ProjectSearchResult,
  ReplaceBatchSummary,
  TreeEntry,
} from '../types/models'

function splitCsvPatterns(raw: string): string[] {
  return raw
    .split(/[,，\n]/)
    .map((s) => s.trim())
    .filter(Boolean)
}

export const useWorkspaceStore = defineStore('workspace', () => {
  const settingsStore = useSettingsStore()

  // 多根目录工作区（P2）
  const roots = ref<string[]>([])
  const gitBranch = ref<string | null>(null)
  const gitStatuses = ref<Record<string, string>>({})
  const expandedDirs = ref<Record<string, boolean>>({})
  const childrenByDir = ref<Record<string, TreeEntry[]>>({})
  const loadingDirs = ref<Record<string, boolean>>({})
  const selectedPath = ref<string | null>(null)

  // 项目内查找与批量替换状态
  const searchQuery = ref('')
  const replaceWith = ref('')
  const searchInclude = ref('')
  const searchExclude = ref('')
  const searchCaseSensitive = ref(false)
  const searchUseRegex = ref(false)
  const searching = ref(false)
  const searchResult = ref<ProjectSearchResult | null>(null)
  const replacePreview = ref<ProjectReplacePreview | null>(null)
  const replaceHistory = ref<ReplaceBatchSummary[]>([])
  const searchError = ref<string | null>(null)

  const rootPath = computed(() => roots.value[0] ?? null)
  const rootName = computed(() => (rootPath.value ? basenameOf(rootPath.value) : ''))

  async function openFolder(path: string): Promise<void> {
    roots.value = [path]
    expandedDirs.value = { [path]: true }
    childrenByDir.value = {}
    selectedPath.value = path
    await Promise.all([
      loadDirectory(path),
      refreshGitInfo(),
      refreshWorkspaceSymbolsForCompletion(),
      settingsStore.recordRecentFolder(path),
    ])
  }

  async function openMultipleFolders(paths: string[]): Promise<void> {
    const unique = Array.from(new Set(paths.filter(Boolean)))
    if (unique.length === 0) return
    roots.value = unique
    const exp: Record<string, boolean> = {}
    for (const r of unique) exp[r] = true
    expandedDirs.value = exp
    childrenByDir.value = {}
    selectedPath.value = unique[0]
    await Promise.all([
      ...unique.map((r) => loadDirectory(r)),
      refreshGitInfo(),
      refreshWorkspaceSymbolsForCompletion(),
    ])
  }

  async function addFolder(path: string): Promise<void> {
    if (!path || roots.value.includes(path)) return
    roots.value.push(path)
    expandedDirs.value[path] = true
    await Promise.all([
      loadDirectory(path),
      refreshGitInfo(),
      refreshWorkspaceSymbolsForCompletion(),
      settingsStore.recordRecentFolder(path),
    ])
  }

  function removeFolder(path: string): void {
    roots.value = roots.value.filter((r) => r !== path)
    delete expandedDirs.value[path]
    if (roots.value.length === 0) {
      gitBranch.value = null
      gitStatuses.value = {}
      searchResult.value = null
      replacePreview.value = null
    } else {
      void refreshGitInfo()
      void refreshWorkspaceSymbolsForCompletion()
    }
  }

  function closeFolder(): void {
    roots.value = []
    gitBranch.value = null
    gitStatuses.value = {}
    expandedDirs.value = {}
    childrenByDir.value = {}
    selectedPath.value = null
    searchResult.value = null
    replacePreview.value = null
  }

  async function loadDirectory(dirPath: string): Promise<void> {
    loadingDirs.value[dirPath] = true
    try {
      const entries = await ipc.listDirectory(
        dirPath,
        false,
        settingsStore.settings.excludePatterns,
      )
      childrenByDir.value[dirPath] = entries
    } catch (err) {
      console.error('读取目录失败:', parseIpcError(err).message)
    } finally {
      loadingDirs.value[dirPath] = false
    }
  }

  async function toggleDirectory(dirPath: string): Promise<void> {
    const next = !expandedDirs.value[dirPath]
    expandedDirs.value[dirPath] = next
    if (next && !childrenByDir.value[dirPath]) {
      await loadDirectory(dirPath)
    }
  }

  async function refreshGitBranch(targetPath?: string | null): Promise<void> {
    const p = targetPath ?? rootPath.value
    if (!p) {
      gitBranch.value = null
      return
    }
    try {
      gitBranch.value = await ipc.getGitBranch(p)
    } catch {
      gitBranch.value = null
    }
  }

  async function refreshGitInfo(): Promise<void> {
    if (roots.value.length === 0) {
      gitBranch.value = null
      gitStatuses.value = {}
      return
    }
    await refreshGitBranch(roots.value[0])
    const merged: Record<string, string> = {}
    for (const r of roots.value) {
      try {
        const statuses = await ipc.getGitFileStatuses(r)
        Object.assign(merged, statuses)
      } catch {
        // ignore
      }
    }
    gitStatuses.value = merged
  }

  async function refreshWorkspaceSymbolsForCompletion(): Promise<void> {
    if (roots.value.length === 0) {
      updateCompletionContext([], settingsStore.settings.userSnippets)
      return
    }
    try {
      const syms = await ipc.indexProjectSymbols(
        roots.value,
        '',
        250,
        settingsStore.settings.excludePatterns,
      )
      updateCompletionContext(syms, settingsStore.settings.userSnippets)
    } catch {
      // ignore
    }
  }

  function effectiveExcludePatterns(): string[] {
    return [
      ...settingsStore.settings.excludePatterns,
      ...splitCsvPatterns(searchExclude.value),
    ]
  }

  async function runProjectSearch(): Promise<void> {
    if (roots.value.length === 0) return
    const q = searchQuery.value
    if (!q.trim()) {
      searchResult.value = null
      replacePreview.value = null
      searchError.value = null
      return
    }
    searching.value = true
    searchError.value = null
    replacePreview.value = null
    try {
      const res = await ipc.searchWorkspaceText(roots.value, {
        query: q,
        caseSensitive: searchCaseSensitive.value,
        useRegex: searchUseRegex.value,
        maxTotalMatches: 500,
        includePatterns: splitCsvPatterns(searchInclude.value),
        excludePatterns: effectiveExcludePatterns(),
      })
      if (!res.cancelled) {
        searchResult.value = res
      }
    } catch (err) {
      searchError.value = parseIpcError(err).message
    } finally {
      searching.value = false
    }
  }

  async function runReplacePreview(): Promise<void> {
    if (roots.value.length === 0 || !searchQuery.value.trim()) return
    searching.value = true
    searchError.value = null
    try {
      replacePreview.value = await ipc.previewProjectReplace(
        roots.value,
        {
          query: searchQuery.value,
          caseSensitive: searchCaseSensitive.value,
          useRegex: searchUseRegex.value,
          includePatterns: splitCsvPatterns(searchInclude.value),
          excludePatterns: effectiveExcludePatterns(),
        },
        replaceWith.value,
      )
    } catch (err) {
      searchError.value = parseIpcError(err).message
    } finally {
      searching.value = false
    }
  }

  async function applyBatchReplace(selectedPaths: string[] | null = null) {
    if (roots.value.length === 0 || !searchQuery.value.trim()) return null
    searching.value = true
    searchError.value = null
    try {
      const report = await ipc.applyProjectReplace(
        roots.value,
        {
          query: searchQuery.value,
          caseSensitive: searchCaseSensitive.value,
          useRegex: searchUseRegex.value,
          includePatterns: splitCsvPatterns(searchInclude.value),
          excludePatterns: effectiveExcludePatterns(),
        },
        replaceWith.value,
        selectedPaths,
      )
      replacePreview.value = null
      await Promise.all([loadReplaceHistory(), runProjectSearch(), refreshGitInfo()])
      return report
    } catch (err) {
      searchError.value = parseIpcError(err).message
      return null
    } finally {
      searching.value = false
    }
  }

  async function loadReplaceHistory(): Promise<void> {
    try {
      replaceHistory.value = await ipc.listProjectReplaceHistory()
    } catch {
      replaceHistory.value = []
    }
  }

  async function rollbackReplaceBatch(batchId: string) {
    try {
      const rep = await ipc.restoreProjectReplace(batchId)
      await Promise.all([loadReplaceHistory(), refreshGitInfo()])
      return rep
    } catch (err) {
      searchError.value = parseIpcError(err).message
      return null
    }
  }

  return {
    roots,
    rootPath,
    rootName,
    gitBranch,
    gitStatuses,
    expandedDirs,
    childrenByDir,
    loadingDirs,
    selectedPath,
    searchQuery,
    replaceWith,
    searchInclude,
    searchExclude,
    searchCaseSensitive,
    searchUseRegex,
    searching,
    searchResult,
    replacePreview,
    replaceHistory,
    searchError,
    openFolder,
    openMultipleFolders,
    addFolder,
    removeFolder,
    closeFolder,
    loadDirectory,
    toggleDirectory,
    refreshGitBranch,
    refreshGitInfo,
    refreshWorkspaceSymbolsForCompletion,
    runProjectSearch,
    runReplacePreview,
    applyBatchReplace,
    loadReplaceHistory,
    rollbackReplaceBatch,
  }
})
