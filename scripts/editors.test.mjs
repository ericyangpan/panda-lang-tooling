import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, normalize, resolve } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'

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

// Exercise real Git revisions and dirty trees without editing the caller's checkout.
function zedFixture(t) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'Panda Zed ')))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const git = (...args) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
  git('clone', '--quiet', '--shared', process.cwd(), '.')
  const path = (name) => join(cwd, name)
  const build = (...args) =>
    execFileSync(process.execPath, [resolve('scripts/editors.mjs'), ...args], {
      cwd,
      stdio: 'pipe',
    })
  return { cwd, path, git, build }
}

test('Zed release replaces the dev bundle and pins the same grammar commit', (t) => {
  const { cwd, path, git, build } = zedFixture(t)
  const manifest = path('dist/zed/extension.toml')
  const rev = git('rev-parse', 'HEAD')
  assert.match(rev, /^[0-9a-f]{40}$/)
  build('zed')
  const dev = read(manifest)
  assert(dev.includes('repository = "' + pathToFileURL(cwd).href + '"'))
  writeFileSync(path('dist/zed/languages/panda/dev.log'), cwd)
  writeFileSync(path('dist/sibling'), 'keep')
  build('zed', '--release')
  const host = 'https://github.com/ericyangpan/panda-lang-tooling'
  const release = read(manifest)
  assert.equal(release, dev.replace(pathToFileURL(cwd).href, host))
  assert(
    release.endsWith(
      `[grammars.panda]\nrepository = "${host}"\nrev = "${rev}"\npath = "tree-sitter-panda"\n`,
    ),
  )
  const files = [
    'LICENSE',
    'ThirdPartyNotices.txt',
    'extension.toml',
    'languages/panda/config.toml',
    'languages/panda/highlights.scm',
  ]
  assert.deepEqual(
    readdirSync(path('dist/zed'), { recursive: true }).sort(),
    [...files, 'languages', 'languages/panda'].map(normalize).sort(),
  )
  for (const name of files) {
    const text = read(path('dist/zed/' + name))
    assert(!text.includes(cwd))
    assert.doesNotMatch(text, /file:\//i)
  }
  assert.equal(read(path('dist/sibling')), 'keep')
})

test('Zed rejects untracked, staged and modified grammar inputs', (t) => {
  const { path, git, build } = zedFixture(t)
  const dirty = /Commit the grammar changes/
  const query = 'tree-sitter-panda/queries/extra.scm'
  git('config', 'status.showUntrackedFiles', 'no')
  writeFileSync(path(query), '; extra')
  assert.throws(() => build('zed', '--release'), dirty)
  git('add', query)
  assert.throws(() => build('zed', '--release'), dirty)
  git('rm', '--cached', '-q', query)
  rmSync(path(query))
  const inventory = path('language.json')
  writeFileSync(inventory, read(inventory) + '\n')
  assert.throws(() => build('zed', '--release'), dirty)
  assert.throws(() => build('zed'), dirty)
  assert(!existsSync(path('dist/zed')))
})

test('Zed refuses local paths and unsafe output directories', (t) => {
  const { path, build } = zedFixture(t)
  const release = () => build('zed', '--release')
  const license = read(path('LICENSE'))
  for (const leak of ['file:///other/dev', '/Users/dev/build', 'C:\\dev\\build']) {
    writeFileSync(path('LICENSE'), license + leak)
    assert.throws(release, /Local path in Zed release file/)
  }
  writeFileSync(path('LICENSE'), license)
  mkdirSync(path('outside'))
  for (const name of ['dist', 'dist/zed']) {
    symlinkSync(path('outside'), path(name), 'junction')
    assert.throws(release, /Unsafe Zed output/)
    assert.deepEqual(readdirSync(path('outside')), [])
    rmSync(path(name))
    mkdirSync(path(name))
  }
})

test('only Zed accepts the explicit --release flag', (t) => {
  const { build } = zedFixture(t)
  for (const args of [
    ['zed', '--release', '--release'],
    ['zed', '--relese'],
    ['jetbrains', '--release'],
    ['neovim', '--release'],
  ]) {
    assert.throws(() => build(...args), /Only zed accepts/)
  }
})
