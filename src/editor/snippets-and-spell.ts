import * as monaco from 'monaco-editor'
import type { DocumentSymbol, SnippetItem } from '../types/models'

export const BUILTIN_SNIPPETS: SnippetItem[] = [
  {
    id: 'builtin-ts-fn',
    prefix: 'fn',
    label: '函数定义 (TypeScript/JS)',
    language: 'typescript',
    body: 'function ${1:name}(${2:params}) {\n  ${0}\n}',
  },
  {
    id: 'builtin-ts-afn',
    prefix: 'afn',
    label: '异步函数 (async function)',
    language: 'typescript',
    body: 'export async function ${1:name}(${2:params}): Promise<${3:void}> {\n  ${0}\n}',
  },
  {
    id: 'builtin-ts-iface',
    prefix: 'iface',
    label: '接口定义 (interface)',
    language: 'typescript',
    body: 'export interface ${1:Name} {\n  ${2:field}: ${3:string}\n}',
  },
  {
    id: 'builtin-rs-fn',
    prefix: 'rsfn',
    label: 'Rust 函数',
    language: 'rust',
    body: 'pub fn ${1:name}(${2:arg}: ${3:&str}) -> ${4:Result<(), String>} {\n    ${0}\n}',
  },
  {
    id: 'builtin-rs-test',
    prefix: 'rstest',
    label: 'Rust 单元测试',
    language: 'rust',
    body: '#[test]\nfn ${1:should_work}() {\n    ${0}\n}',
  },
  {
    id: 'builtin-py-def',
    prefix: 'pydef',
    label: 'Python 函数',
    language: 'python',
    body: 'def ${1:name}(${2:args}):\n    ${0:pass}',
  },
  {
    id: 'builtin-md-table',
    prefix: 'mdtbl',
    label: 'Markdown 表格',
    language: 'markdown',
    body: '| ${1:列1} | ${2:列2} |\n| --- | --- |\n| ${3:值1} | ${4:值2} |',
  },
  {
    id: 'builtin-sql-sel',
    prefix: 'sqlsel',
    label: 'SQL 查询模板',
    language: 'sql',
    body: 'SELECT ${1:*}\nFROM ${2:table_name}\nWHERE ${3:1 = 1}\nLIMIT ${4:100};',
  },
]

let completionProvidersRegistered = false
let cachedWorkspaceSymbols: DocumentSymbol[] = []
let cachedUserSnippets: SnippetItem[] = []

export function updateCompletionContext(
  symbols: DocumentSymbol[],
  userSnippets: SnippetItem[],
): void {
  cachedWorkspaceSymbols = symbols
  cachedUserSnippets = userSnippets
}

export function registerSnippetsAndSymbolCompletion(): void {
  if (completionProvidersRegistered) return
  completionProvidersRegistered = true

  const langs = [
    'typescript',
    'javascript',
    'rust',
    'python',
    'go',
    'java',
    'swift',
    'cpp',
    'markdown',
    'sql',
    'html',
    'css',
    'scss',
    'plaintext',
  ]

  for (const lang of langs) {
    monaco.languages.registerCompletionItemProvider(lang, {
      provideCompletionItems(model, position) {
        const word = model.getWordUntilPosition(position)
        const range: monaco.IRange = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn: word.startColumn,
          endColumn: word.endColumn,
        }

        const suggestions: monaco.languages.CompletionItem[] = []
        const allSnippets = [...BUILTIN_SNIPPETS, ...cachedUserSnippets]

        for (const snip of allSnippets) {
          if (snip.language === '*' || snip.language === lang) {
            suggestions.push({
              label: snip.prefix,
              kind: monaco.languages.CompletionItemKind.Snippet,
              detail: snip.label,
              insertText: snip.body,
              insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
              range,
            })
          }
        }

        const seenNames = new Set<string>()
        for (const sym of cachedWorkspaceSymbols) {
          if (seenNames.has(sym.name)) continue
          seenNames.add(sym.name)
          suggestions.push({
            label: sym.name,
            kind: mapSymbolKindToCompletion(sym.kind),
            detail: `${sym.detail} · ${sym.relativePath}`,
            insertText: sym.name,
            range,
          })
        }

        return { suggestions }
      },
    })
  }
}

function mapSymbolKindToCompletion(kind: DocumentSymbol['kind']): monaco.languages.CompletionItemKind {
  switch (kind) {
    case 'function':
      return monaco.languages.CompletionItemKind.Function
    case 'class':
      return monaco.languages.CompletionItemKind.Class
    case 'interface':
    case 'trait':
      return monaco.languages.CompletionItemKind.Interface
    case 'struct':
      return monaco.languages.CompletionItemKind.Struct
    case 'enum':
      return monaco.languages.CompletionItemKind.Enum
    case 'constant':
      return monaco.languages.CompletionItemKind.Constant
    default:
      return monaco.languages.CompletionItemKind.Reference
  }
}

/**
 * 轻量离线英文拼写检查词典（覆盖常用英语、办公与编程基础词根），完全本地离线运行。
 */
const CORE_ENGLISH_WORDS = new Set(
  (
    'a about above across act action active add address after again against age all allow almost alone along already also always am among an and another any anyone anything appear apply approach area are around arrive art article as ask assume at attack attention auto available avoid away back bad bag base basic be bear beat beautiful because become bed before begin behavior behind believe benefit best better between beyond big bill bit black blood blue board body book both box boy break bring brother budget build building business but buy by call camera can cancel cancer candidate capital car card care career carry case catch cause cell center central century certain certainly chair challenge chance change character charge check child choice choose church citizen city civil claim class clear clearly close coach code cold collection college color come commercial common community company compare computer concern condition conference congress consider consumer contain continue control copy cost could country couple course court cover create crime cultural culture cup current custom customer cut dark data database date daughter day dead deal death debate decade decide decision deep default defense degree delete democrat democratic describe design despite detail determine develop development die difference different difficult dinner direction director discover discuss discussion disease do doctor dog door down draw dream drive drop drug during each early east easy eat economic economy edge edit editor education effect effort eight either election else employee end energy enjoy enough enter entire environment environmental error especially establish even evening event ever every everybody everyone everything evidence exactly example executive exist expect experience expert explain export eye face fact factor fail fall family far fast father fear federal feel feeling few field fight figure file fill film final finally financial find fine finger finish fire firm first fish five floor fly focus folder follow food foot for force foreign forget form former forward four free friend from front full function fund future game garden gas general generation get girl give glass global go goal good government great green ground group grow growth guess gun guy hair half hand handle hang happen happy hard have he head health hear heart heat heavy help her here herself high him himself his history hit hold home hope hospital hot hotel hour house how however huge human hundred husband i idea identify if image imagine impact import important improve in include including increase indeed indicate individual industry info information inside instead institution interest interesting international interview into investment involve issue it item its itself job join just keep key kid kill kind kitchen know knowledge land language large last late later laugh law lawyer lay lead leader learn least leave left leg legal less let letter level lie life light like likely line list listen little live local long look lose loss lot love low machine magazine main maintain major majority make man manage management manager many market marriage material matter may maybe me mean measure media medical meet meeting member memory mention menu message method middle might military million mind minute miss mission mode model modern moment money month more morning most mother mouth move movement movie much music must my myself name nation national natural nature near nearly necessary need network never new news newspaper next nice night no none nor north not note nothing notice now number occur of off offer office officer official often oh oil ok old on once one only onto open operation opportunity option or order organization other others our out outside over own owner page pain painting paper parent part participant particular particularly partner party pass past patient pattern pay peace people per perform performance perhaps period person personal phone physical pick picture piece place plain plan plant play player pm point police policy political politics poor popular population position positive possible power practice prepare present president pressure pretty prevent price private probably problem process produce product production professional professor program project property protect prove provide public pull purpose push put quality question quick quickly quite race radio raise range rate rather reach read ready real reality realize really reason receive recent recently recognize record red reduce reflect region relate relationship religious remain remember remove report represent republican require research resource respond response responsibility rest result return reveal rich right rise risk road rock role room rule run safe same save say scene school science scientist score sea search season seat second section security see seek seem sell send senior sense series serious serve service set setting seven several shake share she shoot short shot should shoulder show side sign significant similar simple simply since sing single sister sit site situation six size skill skin small smile so social society soldier some somebody someone something sometimes son song soon sort sound source south southern space speak special specific speech spend split sport spring staff stage stand standard star start state statement station stay step still stock stop store story strategy street strong structure student study stuff style subject success successful such suddenly suffer suggest summer support sure surface sync system tab table take talk task tax teach teacher team technology television tell ten tend term test text than thank that the their them themselves then theory there these they thing think third this those though thought thousand threat three through throughout throw thus time title to today together tonight too top total touch toward town trade traditional training travel treat treatment tree trial trip trouble true truth try turn tv two type under understand unit until up upon us use usually value various very victim view violence visit voice vote wait walk wall want war watch water way we weapon wear week weight well west western what whatever when where whether which while white who whole whom whose why wide wife will win wind window wish with within without woman wonder word work worker world worry would wrap write writer wrong yard yeah year yes yet you young your yourself ' +
    'frostnote sublime tauri monaco typescript javascript vue rust cargo github macos windows linux json yaml toml html css scss sql utf bom crlf lf git head index diff hunk bookmark snippet macro async await const let var pub fn struct enum impl trait mod crate match return true false null undefined void string number boolean object array map set promise console error warn log debug info todo fixme readme license '
  )
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean),
)

export function runOfflineSpellCheck(
  model: monaco.editor.ITextModel,
  enabled: boolean,
  userDictionary: string[],
): void {
  if (!enabled) {
    monaco.editor.setModelMarkers(model, 'frostnote-spell', [])
    return
  }

  const userSet = new Set(userDictionary.map((w) => w.toLowerCase()))
  const markers: monaco.editor.IMarkerData[] = []
  const lineCount = Math.min(model.getLineCount(), 1500)
  const wordRe = /\b[A-Za-z]{3,28}\b/g

  for (let line = 1; line <= lineCount; line++) {
    const content = model.getLineContent(line)
    let m: RegExpExecArray | null
    wordRe.lastIndex = 0
    while ((m = wordRe.exec(content)) !== null) {
      const token = m[0]
      // 跳过全大写缩写（如 API/JSON/CRLF）与驼峰代码标识符（如 saveNote）
      if (token === token.toUpperCase()) continue
      if (/[a-z][A-Z]/.test(token)) continue

      const lower = token.toLowerCase()
      if (isKnownEnglishWord(lower, userSet)) continue

      markers.push({
        severity: monaco.MarkerSeverity.Info,
        message: `拼写提示：未在词典中找到 “${token}”`,
        startLineNumber: line,
        startColumn: m.index + 1,
        endLineNumber: line,
        endColumn: m.index + 1 + token.length,
      })
      if (markers.length >= 200) break
    }
    if (markers.length >= 200) break
  }

  monaco.editor.setModelMarkers(model, 'frostnote-spell', markers)
}

function isKnownEnglishWord(lower: string, userSet: Set<string>): boolean {
  if (CORE_ENGLISH_WORDS.has(lower) || userSet.has(lower)) return true
  // 常见词形变化（复数/过去式/进行时）
  if (lower.endsWith('s') && CORE_ENGLISH_WORDS.has(lower.slice(0, -1))) return true
  if (lower.endsWith('es') && CORE_ENGLISH_WORDS.has(lower.slice(0, -2))) return true
  if (lower.endsWith('ed') && (CORE_ENGLISH_WORDS.has(lower.slice(0, -2)) || CORE_ENGLISH_WORDS.has(lower.slice(0, -1)))) return true
  if (lower.endsWith('ing') && (CORE_ENGLISH_WORDS.has(lower.slice(0, -3)) || CORE_ENGLISH_WORDS.has(lower.slice(0, -3) + 'e'))) return true
  if (lower.endsWith('ly') && CORE_ENGLISH_WORDS.has(lower.slice(0, -2))) return true
  return false
}
