import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { ipc, parseIpcError } from '../ipc/bridge'
import type { UpdateStateSnapshot } from '../types/models'

function createInitialUpdateState(): UpdateStateSnapshot {
  return {
    phase: 'idle',
    currentVersion: '0.1.11',
    currentPlatform: navigator.platform.toLowerCase().includes('mac') ? 'macos' : 'windows',
    currentArch: '',
    manifestUrl:
      'https://github.com/Altair-Codes/Quick-Note/releases/latest/download/update-manifest.json',
    releasesUrl: 'https://github.com/Altair-Codes/Quick-Note/releases',
    lastCheckedAtMs: null,
    availableVersion: null,
    availableTag: null,
    publishedAt: null,
    releaseNotes: null,
    releaseUrl: null,
    assetSizeBytes: null,
    downloadProgress: 0,
    downloadedBytes: 0,
    totalBytes: 0,
    errorMessage: null,
  }
}

export const useUpdaterStore = defineStore('updater', () => {
  const state = ref<UpdateStateSnapshot>(createInitialUpdateState())
  let unlisten: UnlistenFn | null = null
  let initialized = false

  const isBusy = computed(() =>
    ['checking', 'downloading', 'verifying', 'installing'].includes(state.value.phase),
  )

  const hasUpdate = computed(
    () =>
      Boolean(state.value.availableVersion) &&
      ['available', 'downloading', 'verifying', 'ready_to_install', 'installing'].includes(
        state.value.phase,
      ),
  )

  async function init(): Promise<void> {
    if (initialized) return
    initialized = true

    try {
      state.value = await ipc.getUpdateState()
    } catch {
      // 非 Tauri 预览环境下保持默认状态
    }

    if (!unlisten) {
      try {
        unlisten = await listen<UpdateStateSnapshot>('frostnote:update-state', (ev) => {
          state.value = ev.payload
        })
      } catch {
        // non-Tauri environment
      }
    }
  }

  async function checkForUpdates(silent = false): Promise<UpdateStateSnapshot | null> {
    if (isBusy.value) return state.value
    try {
      const next = await ipc.checkForUpdates(silent)
      state.value = next
      return next
    } catch (err) {
      if (!silent) {
        state.value = {
          ...state.value,
          phase: 'failed',
          errorMessage: parseIpcError(err).message,
        }
      }
      return null
    }
  }

  async function downloadAndInstallUpdate(): Promise<boolean> {
    if (isBusy.value) return false
    try {
      const prepared = await ipc.downloadAndPrepareUpdate()
      state.value = prepared
      if (prepared.phase === 'ready_to_install') {
        await ipc.requestUpdateRelaunch()
        return true
      }
      return false
    } catch (err) {
      state.value = {
        ...state.value,
        phase: 'failed',
        errorMessage: parseIpcError(err).message,
      }
      return false
    }
  }

  async function openReleasesPage(): Promise<void> {
    const target = state.value.releaseUrl || state.value.releasesUrl
    try {
      await ipc.openReleasesPage(target)
    } catch {
      window.open(target, '_blank', 'noopener,noreferrer')
    }
  }

  function dispose(): void {
    if (unlisten) {
      unlisten()
      unlisten = null
    }
    initialized = false
  }

  return {
    state,
    isBusy,
    hasUpdate,
    init,
    checkForUpdates,
    downloadAndInstallUpdate,
    openReleasesPage,
    dispose,
  }
})
