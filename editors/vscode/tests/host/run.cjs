const assert = require('node:assert/strict')
const { setTimeout: delay } = require('node:timers/promises')
const host = require('vscode')
const extension = require('../../dist/extension.js')

async function checkDiagnostics(expected) {
  for (let i = 0; i < 100 && host.diagnostics.length === 0; i++) await delay(50)
  assert.deepEqual(
    host.diagnostics.shift()?.map((issue) => issue.code),
    expected,
  )
  assert.ok(host.providers.has('hover'))
}

async function run() {
  const subscriptions = []
  await extension.activate({ subscriptions })
  try {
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
