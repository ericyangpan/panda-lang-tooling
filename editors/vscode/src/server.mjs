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

export function compatibilityError(result, command, compiler) {
  const { serverInfo, capabilities: caps } = result ?? {}
  const version = serverInfo?.version
  const missing = []
  if (serverInfo?.name !== 'panda') missing.push('Panda server identity')
  // LSP defaults to UTF-16 and permits a numeric sync kind as shorthand.
  if (caps?.positionEncoding !== undefined && caps.positionEncoding !== 'utf-16')
    missing.push('UTF-16 positions')
  const sync = caps?.textDocumentSync
  if (sync !== 2 && !(sync?.openClose === true && sync.change === 2))
    missing.push('incremental document sync')
  const hover = caps?.hoverProvider
  if (hover !== true && !(hover && typeof hover === 'object' && !Array.isArray(hover)))
    missing.push('hover')
  const triggers = caps?.completionProvider?.triggerCharacters
  if (!Array.isArray(triggers) || !triggers.includes('.')) missing.push('completion after "."')
  if (version !== compiler || missing.length) {
    const detected = typeof version === 'string' && version.trim() ? version : 'unknown'
    const expected = version === compiler ? '' : `This extension requires Panda ${compiler}. `
    const reason = missing.length ? `Missing ${missing.join(', ')}. ` : ''
    return Error(
      `Detected version ${detected} at ${command}. ${expected}${reason}` +
        'Set panda.server.path to a compatible compiler and restart the language server.',
    )
  }
}

export function manageServer(vscode, LanguageClient, subscriptions, compiler) {
  const { workspace, commands, window } = vscode
  const output = window.createOutputChannel('Panda', { log: true })
  let client
  let active = true
  let attempted = false
  let operations = Promise.resolve()

  function warn(error) {
    if (!active) return
    const message = `Panda language services unavailable. ${error.message} Syntax highlighting remains active.`
    const docs = `Panda ${compiler} Docs`
    void window.showWarningMessage(message, 'Open Settings', docs).then((choice) => {
      if (choice === 'Open Settings')
        return commands.executeCommand('workbench.action.openSettings', 'panda.server.path')
      if (choice === docs)
        return vscode.env.openExternal(vscode.Uri.parse(`https://panda.yangpan.com/v/${compiler}/docs/`))
    })
  }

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
    let initializing = false
    let failure
    // Until initialization completes, initialize is the only outstanding LSP
    // request. Inspect the real reply before the client registers any provider
    // or sends didOpen. An empty capability set permits a clean shutdown even
    // for a malformed reply or an encoding the client itself would reject.
    const messageStrategy = {
      handleMessage(message, next) {
        if (initializing && Object.hasOwn(message, 'result')) {
          initializing = false
          failure = compatibilityError(message.result, command, compiler)
          if (failure) return next({ ...message, result: { capabilities: {} } })
        }
        return next(message)
      },
    }
    class PandaClient extends LanguageClient {
      // Report a failed initialize request once, through the settings warning.
      error(message, data, notify) {
        super.error(message, data, initializing ? false : notify)
      }

      // The language client also calls start() on automatic reconnection.
      async start() {
        try {
          await super.start()
        } finally {
          initializing = false
        }
        if (failure && client === this) {
          output.error(failure)
          warn(failure)
          await stopClient()
        }
      }
    }
    client = new PandaClient(
      'panda',
      'Panda',
      { command, args: ['lsp', '--stdio'], options: { shell: false } },
      {
        documentSelector: [{ language: 'panda', scheme: 'file' }],
        outputChannel: output,
        initializationOptions() {
          initializing = true
        },
        initializationFailedHandler: () => false,
        connectionOptions: { messageStrategy },
      },
    )
    try {
      await client.start()
    } catch (error) {
      throw Error(
        `Cannot start Panda ${compiler} language services at ${command}. ${error.message} Check panda.server.path.`,
        { cause: error },
      )
    }
  }

  // Configuration changes and manual restarts may arrive while the previous
  // process is still negotiating its LSP connection or shutting down.
  function schedule() {
    attempted = workspace.textDocuments.some(isPanda)
    operations = operations.then(restart).catch(async (error) => {
      output.error(error)
      await stopClient().catch((error) => output.error(error))
      warn(error)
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
