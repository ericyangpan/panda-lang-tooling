import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = (path) => readFileSync(path, 'utf8')
const { sourceExtension, lineComment } = JSON.parse(read('language.json'))
const vscode = JSON.parse(read('editors/vscode/package.json'))

test('package metadata matches the repository license', () => {
  assert.match(read('LICENSE'), /^MIT License\n/)
  for (const root of ['', 'tree-sitter-panda/', 'editors/vscode/']) {
    assert.equal(JSON.parse(read(root + 'package.json')).license, 'MIT')
    const lock = JSON.parse(read(root + 'package-lock.json'))
    assert.equal(lock.packages[''].license, 'MIT')
  }
  assert.equal(
    JSON.parse(read('tree-sitter-panda/tree-sitter.json')).metadata.license,
    'MIT',
  )
})

test('editor settings and the shared grammar use the compiler file type', () => {
  const ext = sourceExtension.slice(1)
  const ts = JSON.parse(read('tree-sitter-panda/tree-sitter.json')).grammars[0]
  assert.deepEqual(ts['file-types'], [ext])
  assert.equal(ts.scope, 'source.panda')
  assert.deepEqual(vscode.contributes.languages[0].extensions, [
    sourceExtension,
  ])
  assert.equal(
    JSON.parse(read('editors/vscode/language-configuration.json')).comments
      .lineComment,
    lineComment,
  )
  assert(read('editors/neovim/ftdetect/panda.lua').includes(ext + " = 'panda'"))
  assert(
    read('editors/neovim/ftplugin/panda.lua').includes(
      "'" + lineComment + " %s'",
    ),
  )
})

test('the JetBrains TextMate bundle contains the same grammar without executable extension code', () => {
  execFileSync(process.execPath, ['scripts/editors.mjs', 'jetbrains'])
  const manifest = JSON.parse(read('dist/jetbrains/package.json'))
  assert(!manifest.main)
  assert.equal(manifest.license, 'MIT')
  assert.equal(read('dist/jetbrains/LICENSE'), read('LICENSE'))
  assert.deepEqual(manifest.contributes.languages, vscode.contributes.languages)
  const path = manifest.contributes.grammars[0].path
  assert.equal(
    read('dist/jetbrains/' + path),
    read('grammars/panda.tmLanguage.json'),
  )
})
