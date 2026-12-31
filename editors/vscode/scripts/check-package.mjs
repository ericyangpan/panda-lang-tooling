import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { buffer } from 'node:stream/consumers'
import { openPromise } from 'yauzl'

const zip = await openPromise('panda.vsix')
const files = new Map()
for await (const entry of zip.eachEntry()) {
  if (entry.fileName.startsWith('extension/')) {
    const sourceFile = entry.fileName.slice('extension/'.length)
    files.set(
      sourceFile === 'readme.md' ? 'README.md' : sourceFile,
      await buffer(await zip.openReadStreamPromise(entry)),
    )
  }
}
const manifest = JSON.parse(await readFile('package.json'))
const packaged = JSON.parse(files.get('package.json'))
assert.deepEqual(packaged.contributes, manifest.contributes)
assert.equal(packaged.main, manifest.main)
assert.equal(packaged.license, 'MIT')
assert.deepEqual(files.get('LICENSE.txt'), await readFile('../../LICENSE'))
assert.equal(manifest.name, 'panda-lang')
assert.deepEqual([...files.keys()].sort(), [...manifest.files, 'package.json'].sort())
for (const file of manifest.files) {
  assert.deepEqual(files.get(file), await readFile(file), file)
}
assert.deepEqual(
  files.get('dist/panda.tmLanguage.json'),
  await readFile('../../grammars/panda.tmLanguage.json'),
)
console.log('Verified Panda VSIX contents and shared grammar.')
