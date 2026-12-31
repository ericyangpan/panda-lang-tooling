import assert from 'node:assert/strict'
import { copyFile, readFile, readdir, writeFile } from 'node:fs/promises'
import { build } from 'esbuild'

const grammar = await readFile('../../grammars/panda.tmLanguage.json')
const { compiler } = JSON.parse(await readFile('../../language.json'))
assert.match(compiler, /^\d+\.\d+\.\d+$/u, 'Expected a compiler version in language.json')
const { scopeName, patterns, fileTypes } = JSON.parse(grammar)
assert.equal(scopeName, 'source.panda')
assert.ok(patterns.length)
const manifest = JSON.parse(await readFile('package.json'))
assert.deepEqual(
  fileTypes.map((name) => '.' + name),
  manifest.contributes.languages[0].extensions,
)

const { metafile } = await build({
  entryPoints: ['src/extension.mjs'],
  outfile: 'dist/extension.js',
  platform: 'node',
  target: 'node20',
  bundle: true,
  minify: true,
  metafile: true,
  define: { PANDA_COMPILER: JSON.stringify(compiler) },
  external: ['vscode'],
})
await writeFile('dist/panda.tmLanguage.json', grammar)
await copyFile('../../LICENSE', 'LICENSE.txt')

// Some runtime packages (notably minimatch) prebundle dependencies, which
// esbuild cannot list separately in its metafile. Include the full runtime
// closure from the lockfile and check the bundle against it.
const lock = JSON.parse(await readFile('package-lock.json'))
const packages = new Set(Object.keys(lock.packages).filter((key) => key && !lock.packages[key].dev))
for (const file of Object.keys(metafile.inputs)) {
  const root = file.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+/u)?.[0]
  if (root) assert.ok(packages.has(root), 'Unexpected bundled package ' + root)
}
const notices = []
for (const root of [...packages].sort()) {
  const { name, version } = JSON.parse(await readFile(root + '/package.json'))
  assert.equal(version, lock.packages[root].version, name)
  const license = (await readdir(root)).find((file) => /^licen[cs]e(\.txt|\.md)?$/i.test(file))
  assert.ok(license, 'Missing license for ' + name)
  notices.push(name + ' ' + version + '\n' + (await readFile(root + '/' + license, 'utf8')))
}
await writeFile('dist/ThirdPartyNotices.txt', notices.join('\n\n'))
