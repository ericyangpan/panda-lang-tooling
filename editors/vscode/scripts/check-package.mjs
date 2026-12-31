import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { buffer } from 'node:stream/consumers'
import { openPromise } from 'yauzl'

const zip = await openPromise('panda.vsix')
const files = new Map()
const checkout = resolve('../..')
for await (const entry of zip.eachEntry()) {
  assert.ok(!files.has(entry.fileName), 'Duplicate VSIX entry ' + entry.fileName)
  const bytes = await buffer(await zip.openReadStreamPromise(entry))
  assert.ok(!bytes.includes(checkout), 'Local checkout path in ' + entry.fileName)
  files.set(entry.fileName, bytes)
}
const entryName = (file) => 'extension/' + (file === 'README.md' ? 'readme.md' : file)
const manifest = JSON.parse(await readFile('package.json'))
const expected = [
  '[Content_Types].xml',
  'extension.vsixmanifest',
  'extension/package.json',
  ...manifest.files.map(entryName),
]
assert.deepEqual([...files.keys()].sort(), expected.sort())
const metadata = files.get('extension.vsixmanifest').toString()
const packaged = JSON.parse(files.get('extension/package.json'))
assert.deepEqual(packaged, manifest)
assert.equal(packaged.name, 'panda-lang')
assert.equal(packaged.publisher, 'ericyangpan')
assert.equal(packaged.license, 'MIT')
const identity = metadata.match(/<Identity\b[^>]+>/gu)
assert.equal(identity?.length, 1, 'Expected a single VSIX identity')
for (const key of ['Id', 'Version', 'Publisher']) {
  const value = key === 'Id' ? packaged.name : packaged[key.toLowerCase()]
  assert.ok(identity[0].includes(` ${key}="${value}"`), 'VSIX ' + key)
}
assert.ok(metadata.includes('<License>extension/LICENSE.txt</License>'))
assert.ok(metadata.includes(`Id="Microsoft.VisualStudio.Code.Engine" Value="${packaged.engines.vscode}"`))
assert.deepEqual(files.get('extension/LICENSE.txt'), await readFile('../../LICENSE'))
for (const file of manifest.files) {
  assert.deepEqual(files.get(entryName(file)), await readFile(file), file)
}
assert.deepEqual(
  files.get('extension/dist/panda.tmLanguage.json'),
  await readFile('../../grammars/panda.tmLanguage.json'),
)
const { compiler } = JSON.parse(await readFile('../../language.json'))
assert.ok(files.get('extension/dist/extension.js').includes(JSON.stringify(compiler)), 'VSIX compiler target')
console.log(`Verified VSIX ${packaged.version} for Panda ${compiler} and its shared grammar.`)
