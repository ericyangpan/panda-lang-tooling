const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { setTimeout: delay } = require('node:timers/promises')
const host = require('vscode')
const extension = require('../../dist/extension.js')
const { compiler } = require('../../../../language.json')

async function checkDiagnostics(expected) {
  for (let i = 0; i < 100 && host.diagnostics.length === 0; i++) await delay(50)
  assert.deepEqual(
    host.diagnostics.shift()?.map((issue) => issue.code),
    expected,
  )
  assert.ok(host.providers.has('hover'))
}

async function checkRejection(subscriptions, executable) {
  const expected = process.env.PANDA
  const version = execFileSync(executable, ['--version'], { encoding: 'utf8' })
    .trim().split(/\s+/).at(-1)
  assert.notEqual(version, compiler, 'PANDA_INCOMPATIBLE must be a different compiler')
  const [doc] = host.workspace.textDocuments
  const getText = doc.getText
  const warnings = []
  const { showWarningMessage, createOutputChannel } = host.window
  const errors = []
  host.window.showWarningMessage = async (message) => warnings.push(message)
  host.window.createOutputChannel = () => {
    const channel = createOutputChannel()
    channel.error = (error) => errors.push(error)
    return channel
  }
  doc.getText = () => assert.fail('An incompatible server must never receive document text')
  process.env.PANDA = executable
  try {
    await extension.activate({ subscriptions })
    for (let i = 0; i < 100 && warnings.length === 0; i++) await delay(50)
    assert.equal(warnings.length, 1)
    for (const text of [compiler, version, executable, 'panda.server.path', 'Syntax highlighting'])
      assert.ok(warnings[0].includes(text), warnings[0])
    assert.equal(host.providers.size, 0)
    assert.deepEqual(host.diagnostics, [])
    assert.equal(errors.length, 1)
    assert.ok(warnings[0].includes(errors[0].message))
  } finally {
    process.env.PANDA = expected
    doc.getText = getText
    Object.assign(host.window, { showWarningMessage, createOutputChannel })
  }
  await host.commandHandlers.get('panda.restartLanguageServer')()
}

async function run() {
  const subscriptions = []
  try {
    if (process.env.PANDA_INCOMPATIBLE)
      await checkRejection(subscriptions, process.env.PANDA_INCOMPATIBLE)
    else await extension.activate({ subscriptions })
    await checkDiagnostics(['E0501'])
    const [doc] = host.workspace.textDocuments
    doc.getText = () => 'fn main()\n  uses Console\n\n  do print(42)\n'
    await host.commandHandlers.get('panda.restartLanguageServer')()
    await checkDiagnostics([])
    const token = new host.CancellationTokenSource().token
    const result = await host.providers.get('semantic').provideDocumentSemanticTokens(doc, token)
    assert.deepEqual([...result.data.slice(0, 3)], [0, 3, 4], 'semantic token for main')
  } finally {
    await extension.deactivate()
    subscriptions.forEach((item) => item.dispose())
  }
  assert.equal(host.providers.size, 0)
}
run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
