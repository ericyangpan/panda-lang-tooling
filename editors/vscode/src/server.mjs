import { constants } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import { delimiter, isAbsolute, join } from 'node:path'

// Resolve an absolute path before spawning. A relative PATH entry must never
// select a compiler supplied by the workspace.
export async function compilerPath(configured, path = process.env.PATH ?? '') {
  const command = process.platform === 'win32' ? 'panda.exe' : 'panda'
  if (configured && !isAbsolute(configured))
    throw Error('Set panda.server.path to an absolute path to the Panda compiler.')
  const candidates = configured
    ? [configured]
    : path
        .split(delimiter)
        .filter(isAbsolute)
        .map((dir) => join(dir, command))
  for (const file of candidates) {
    try {
      if (!(await stat(file)).isFile()) continue
      await access(file, constants.X_OK)
      return file
    } catch {
      // Continue searching the user's PATH.
    }
  }
  throw Error(
    'Set panda.server.path to an installed Panda compiler or make panda available on PATH.',
  )
}

const isPanda = (doc) => doc.languageId === 'panda' && doc.uri.scheme === 'file'

export function manageServer(vscode, LanguageClient, subscriptions) {
  const { workspace, commands, window } = vscode
  const output = window.createOutputChannel('Panda', { log: true })
  let client
  let active = true
  let attempted = false
  let operations = Promise.resolve()

  async function stopClient() {
    const previous = client
    client = undefined
    await previous?.dispose()
  }

  async function restart() {
    await stopClient()
    if (!active || !workspace.isTrusted || !workspace.textDocuments.some(isPanda)) return
    const config = workspace.getConfiguration('panda')
    if (!config.get('server.enabled', true)) return
    const command = await compilerPath(config.get('server.path', ''))
    if (!active || !workspace.isTrusted) return
    client = new LanguageClient(
      'panda',
      'Panda',
      { command, args: ['lsp', '--stdio'], options: { shell: false } },
      { documentSelector: [{ language: 'panda', scheme: 'file' }], outputChannel: output },
    )
    await client.start()
  }

  // Configuration changes and manual restarts may arrive while the previous
  // process is still negotiating its LSP connection or shutting down.
  function schedule() {
    attempted = workspace.textDocuments.some(isPanda)
    operations = operations.then(restart).catch(async (error) => {
      output.error(error)
      await stopClient().catch((error) => output.error(error))
      if (!active) return
      const message = `Panda language services unavailable. ${error.message} Syntax highlighting remains active.`
      void window.showWarningMessage(message, 'Open Settings').then((choice) => {
        if (choice)
          return commands.executeCommand('workbench.action.openSettings', 'panda.server.path')
      })
    })
    return operations
  }

  subscriptions.push(
    output,
    commands.registerCommand('panda.restartLanguageServer', schedule),
    workspace.onDidGrantWorkspaceTrust(schedule),
    workspace.onDidOpenTextDocument((doc) => {
      if (!attempted && isPanda(doc)) return schedule()
    }),
    workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('panda.server')) return schedule()
    }),
  )
  if (workspace.isTrusted && workspace.textDocuments.some(isPanda)) schedule()
  return {
    stop() {
      active = false
      return operations.then(stopClient)
    },
  }
}
