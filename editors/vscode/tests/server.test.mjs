import { test } from 'node:test'
import { execFileSync } from 'node:child_process'

import assert from 'node:assert/strict'
import { readFile, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, delimiter, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { compatibilityError, compilerPath, manageServer } from '../src/server.mjs'

const panda = { languageId: 'panda', uri: { scheme: 'file' } }
const { compiler } = JSON.parse(await readFile('../../language.json'))
const compatible = {
  serverInfo: { name: 'panda', version: compiler },
  capabilities: {
    positionEncoding: 'utf-16',
    textDocumentSync: { openClose: true, change: 2, save: true },
    hoverProvider: true,
    completionProvider: { triggerCharacters: ['.'] },
  },
}

function fixture({
  trusted = true,
  documents = [panda],
  path = process.execPath,
  fail = false,
  result = compatible,
  choice,
} = {}) {
  const events = []
  const actions = []
  const hooks = {}
  const config = { 'server.path': path, 'server.enabled': true }
  const workspace = {
    isTrusted: trusted,
    textDocuments: documents,
    getConfiguration: () => ({ get: (name) => config[name] }),
    onDidOpenTextDocument: (fn) => {
      hooks.open = fn
    },
    onDidGrantWorkspaceTrust: (fn) => {
      hooks.trust = fn
    },
    onDidChangeConfiguration: (fn) => {
      hooks.change = fn
    },
  }
  const vscode = {
    workspace,
    window: {
      createOutputChannel: () => ({ error() {} }),
      showWarningMessage: async (message, ...buttons) => {
        events.push(message)
        return buttons[choice]
      },
    },
    Uri: { parse: (value) => new URL(value) },
    env: { openExternal: (uri) => actions.push(uri.href) },
    commands: {
      executeCommand: (...args) => actions.push(args),
      registerCommand: (name, fn) => {
        assert.equal(name, 'panda.restartLanguageServer')
        hooks.restart = fn
      },
    },
  }
  class Client {
    constructor(id, name, server, options) {
      assert.equal(id, 'panda')
      assert.equal(name, 'Panda')
      assert.deepEqual(server, {
        command: process.execPath,
        args: ['lsp', '--stdio'],
        options: { shell: false },
      })
      assert.deepEqual(options.documentSelector, [{ language: 'panda', scheme: 'file' }])
      this.options = options
    }
    async start() {
      events.push('start')
      if (fail) throw Error('LSP init failed')
      this.options.initializationOptions()
      const { messageStrategy } = this.options.connectionOptions
      const log = { method: 'window/logMessage' }
      messageStrategy.handleMessage(log, (message) => assert.equal(message, log))
      messageStrategy.handleMessage({ id: 0, result }, (message) => {
        hooks.ready = !!message.result.capabilities.textDocumentSync
      })
    }
    async dispose() {
      events.push('stop')
    }
  }
  const controller = manageServer(vscode, Client, [], compiler)
  return { workspace, hooks, events, actions, config, controller }
}

test('manifest and grammar use a single Panda language ID', async () => {
  const pkg = JSON.parse(await readFile('package.json'))
  const [language] = pkg.contributes.languages
  const [grammar] = pkg.contributes.grammars
  assert.equal(language.id, 'panda')
  assert.deepEqual(language.extensions, ['.panda'])
  assert.equal(grammar.language, language.id)
  assert.equal(grammar.scopeName, 'source.panda')
  assert.equal(pkg.capabilities.untrustedWorkspaces.supported, 'limited')
  assert.equal(pkg.contributes.configuration.properties['panda.server.path'].scope, 'machine')
  assert.deepEqual(
    await readFile(grammar.path),
    await readFile('../../grammars/panda.tmLanguage.json'),
  )
  const { wordPattern } = JSON.parse(await readFile(language.configuration))
  assert.deepEqual('items.append!(姓, valid?)'.match(new RegExp(wordPattern, 'gu')), [
    'items',
    'append!',
    '姓',
    'valid?',
  ])
})

test('compiler must be an executable, found by an absolute setting or an absolute PATH entry', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'Panda compiler '))
  t.after(() => rm(dir, { force: true, recursive: true }))
  const filename = process.platform === 'win32' ? 'panda.exe' : 'panda'
  const exe = join(dir, filename)
  await writeFile(exe, '', { mode: 0o755 })
  assert.equal(await compilerPath('', ['.', dir].join(delimiter)), exe)
  assert.equal(await compilerPath(exe, ''), exe)
  await assert.rejects(compilerPath('./panda', dir), /absolute path/)
  await assert.rejects(compilerPath('', '.'), /installed Panda compiler/)
  await assert.rejects(compilerPath(dir, dir), /installed Panda compiler/)
})

test('no server in Restricted Mode, even for explicit restart requests', async () => {
  const { events, workspace, hooks, controller } = fixture({ trusted: false })
  await hooks.restart()
  assert.deepEqual(events, [])
  workspace.isTrusted = true
  await hooks.trust()
  assert.deepEqual(events, ['start'])
  await controller.stop()
  assert.deepEqual(events, ['start', 'stop'])
})

test('only file-backed Panda documents start the server', async () => {
  const { events, workspace, hooks, controller } = fixture({ documents: [] })
  for (const doc of [
    { ...panda, uri: { scheme: 'git' } },
    { ...panda, languageId: 'python' },
  ]) {
    workspace.textDocuments.push(doc)
    await hooks.open(doc)
  }
  assert.deepEqual(events, [])
  workspace.textDocuments.push(panda)
  await hooks.open(panda)
  await hooks.open(panda)
  assert.deepEqual(events, ['start'])
  await controller.stop()
})

test('manual restarts and configuration changes serialize server lifetimes', async () => {
  const { events, hooks, config, controller } = fixture()
  await Promise.all([hooks.restart(), hooks.restart()])
  assert.deepEqual(events, ['start', 'stop', 'start', 'stop', 'start'])
  config['server.enabled'] = false
  await hooks.change({ affectsConfiguration: (name) => name === 'panda.server' })
  await hooks.restart()
  assert.equal(events.length, 6)
  config['server.enabled'] = true
  await hooks.change({ affectsConfiguration: () => true })
  await controller.stop()
  assert.deepEqual(events.slice(-3), ['stop', 'start', 'stop'])
})

test('bad compiler path does not prevent a later recovery', async () => {
  const missing = fixture({ documents: [], path: join(tmpdir(), 'missing', 'panda') })
  missing.workspace.textDocuments.push(panda)
  await missing.hooks.open(panda)
  assert.match(missing.events[0], /Syntax highlighting remains active/)
  missing.config['server.path'] = process.execPath
  await missing.hooks.restart()
  assert.equal(missing.events.at(-1), 'start')
  await missing.controller.stop()
})

test('failed initialization is disposed and reported without rejecting activation', async () => {
  const { events, workspace, hooks, controller } = fixture({ fail: true, documents: [] })
  workspace.textDocuments.push(panda)
  await hooks.open(panda)
  assert.deepEqual(events.slice(0, 2), ['start', 'stop'])
  assert.match(events.at(-1), /LSP init failed/)
  await controller.stop()
})

test('handshake checks Panda identity, exact version and required language services', () => {
  const check = (info, caps) =>
    compatibilityError(
      {
        serverInfo: { ...compatible.serverInfo, ...info },
        capabilities: { ...compatible.capabilities, ...caps },
      },
      process.execPath,
      compiler,
    )
  assert.equal(check(), undefined)
  assert.equal(check({}, { positionEncoding: undefined, textDocumentSync: 2, hoverProvider: {} }), undefined)
  assert.match(check({ name: 'other' }).message, /identity/)
  assert.match(check({ version: undefined }).message, /unknown/)
  assert.match(check({ version: '99.1.0' }).message, /99\.1\.0/)
  assert.match(compatibilityError(null, process.execPath, compiler).message, /unknown/)
  for (const [overrides, expected] of [
    [{ positionEncoding: 'utf-8' }, /UTF-16/],
    [{ textDocumentSync: 1 }, /incremental/],
    [{ textDocumentSync: { change: 2 } }, /incremental/],
    [{ hoverProvider: false }, /hover/],
    [{ completionProvider: undefined }, /completion/],
    [{ completionProvider: { triggerCharacters: [':'] } }, /completion/],
  ]) {
    assert.match(check({}, overrides).message, expected)
  }
})

test('old compiler stays disconnected until restart with a compatible executable', async () => {
  const result = { ...compatible, serverInfo: { name: 'panda', version: '0.19.0' } }
  const { workspace, hooks, events, actions, controller } = fixture({
    documents: [], result, choice: 0,
  })
  workspace.textDocuments.push(panda)
  await hooks.open(panda)
  await hooks.open(panda)
  assert.equal(hooks.ready, false)
  assert.equal(events.length, 3)
  assert.equal(events[0], 'start')
  assert.equal(events[2], 'stop')
  for (const text of ['0.19.0', compiler, process.execPath, 'panda.server.path', 'Syntax highlighting'])
    assert.ok(events[1].includes(text), events[1])
  assert.deepEqual(actions, [['workbench.action.openSettings', 'panda.server.path']])
  result.serverInfo = compatible.serverInfo
  await hooks.restart()
  assert.ok(hooks.ready)
  await controller.stop()
})

test('missing capabilities keep highlighting and offer docs for the bundled compiler', async () => {
  const result = { ...compatible, capabilities: {} }
  for (const choice of [undefined, 1]) {
    const { workspace, hooks, events, actions, controller } = fixture({ documents: [], result, choice })
    workspace.textDocuments.push(panda)
    await hooks.open(panda)
    assert.equal(hooks.ready, false)
    assert.match(events[1], /incremental.*hover.*completion.*Syntax highlighting/)
    assert.deepEqual(actions, choice ? [`https://panda.yangpan.com/v/${compiler}/docs/`] : [])
    await controller.stop()
  }
})

test(
  'editor language configuration matches compiler vocabulary',
  {
    skip: process.env.PANDA ? false : 'Set PANDA to verify compiler vocabulary.',
  },
  async () => {
    const { language, compiler: version } = JSON.parse(
      execFileSync(process.env.PANDA, ['capabilities', '--json']),
    )
    assert.equal(version, compiler)
    assert.ok(language, 'Panda must export language metadata')
    const [entry] = JSON.parse(await readFile('package.json')).contributes.languages
    assert.deepEqual(entry.extensions, [language.sourceExtension])
    const config = JSON.parse(await readFile(entry.configuration))
    assert.equal(config.comments.lineComment, language.lineComment)
    assert.ok(
      config.autoClosingPairs.some(
        (pair) => pair.open === language.stringDelimiter && pair.close === language.stringDelimiter,
      ),
    )
    for (const suffix of language.identifierSuffixes) {
      const name = 'value' + suffix
      assert.deepEqual(name.match(new RegExp(config.wordPattern, 'gu')), [name])
    }
  },
)

test(
  'bundled client connects and reconnects to Panda over stdio',
  {
    skip: process.env.PANDA ? false : 'Set PANDA to a local compiler to run this integration test.',
  },
  () => {
    execFileSync(process.execPath, ['tests/host/run.cjs'], {
      env: { ...process.env, NODE_PATH: resolve('tests/host') },
      timeout: 15000,
      stdio: 'inherit',
    })
  },
)
