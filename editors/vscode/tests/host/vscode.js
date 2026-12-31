// Minimal in-process VS Code API for the bundled-client smoke test. The
// language client, child process, transport and compiler are all real.
const { pathToFileURL } = require('node:url')
const { join } = require('node:path')

const uri = pathToFileURL(join(__dirname, 'unsaved.panda'))
uri.scheme = 'file'
const document = {
  languageId: 'panda',
  uri,
  version: 1,
  getText: () => 'fn main()\n  do print(42)\n',
}
const diagnostics = []
const providers = new Map()
const commandHandlers = new Map()
const disposable = () => ({ dispose() {} })
const api = (fields) =>
  new Proxy(fields, { get: (target, key) => (key in target ? target[key] : disposable) })
class Placeholder {
  dispose() {}
  event() {
    return disposable()
  }
  fire() {}
}
const workspace = api({
  isTrusted: true,
  textDocuments: [document],
  notebookDocuments: [],
  workspaceFolders: undefined,
  getConfiguration: () => ({
    get: (key, fallback) => (key === 'server.path' ? process.env.PANDA : fallback),
  }),
})
const window = api({
  tabGroups: api({ all: [] }),
  visibleTextEditors: [],
  createOutputChannel: () => api({ error: console.error, logLevel: 3 }),
  showWarningMessage: async (message) => {
    throw Error(message)
  },
  showErrorMessage: async (message) => {
    throw Error(message)
  },
})
const languages = api({
  match: () => 1,
  createDiagnosticCollection: () => api({ set: (_, issues) => diagnostics.push(issues) }),
  registerDocumentSemanticTokensProvider: (_, provider) => {
    providers.set('semantic', provider)
    return { dispose: () => providers.delete('semantic') }
  },
  registerHoverProvider: (_, provider) => {
    providers.set('hover', provider)
    return { dispose: () => providers.delete('hover') }
  },
})
const commands = api({
  registerCommand: (name, handler) => {
    commandHandlers.set(name, handler)
    return disposable()
  },
})
const host = {
  workspace,
  window,
  languages,
  commands,
  diagnostics,
  providers,
  commandHandlers,
  __esModule: true,
  version: '1.95.0',
  env: { language: 'en', appName: 'Panda extension test' },
  CancellationTokenSource: class extends Placeholder {
    token = { isCancellationRequested: false, onCancellationRequested: disposable }
    cancel() {}
  },
  Disposable: class {
    constructor(dispose) {
      this.dispose = dispose
    }
  },
  SemanticTokens: class {
    constructor(data) {
      this.data = data
    }
  },
  Uri: { parse: (value) => new URL(value), file: pathToFileURL },
  LogLevel: { Off: 0, Trace: 1, Debug: 2, Info: 3, Warning: 4, Error: 5 },
}
module.exports = new Proxy(host, {
  get: (object, key) => (key in object ? object[key] : Placeholder),
})
