import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  cpSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { test } from 'node:test'

const skip = !['darwin', 'linux'].includes(process.platform)
const read = (file) => readFileSync(file, 'utf8')
const hash = (path) =>
  createHash('sha256').update(readFileSync(path)).digest('hex')

test('release bundle report', { skip }, async (t) => {
  // Use the checkout's HEAD without modifying any existing package outputs.
  mkdirSync('dist', { recursive: true })
  assert(lstatSync('dist').isDirectory())
  const cwd = mkdtempSync('dist/check-bundles-')
  t.after(() => rmSync(cwd, { force: true, recursive: true }))
  const path = (file) => join(cwd, file)
  const git = (...args) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
  git('clone', '--quiet', '--shared', process.cwd(), '.')
  cpSync('editors/neovim', path('editors/neovim'), { recursive: true })
  for (const args of [['jetbrains'], ['neovim'], ['zed', '--release']]) {
    const script = resolve('scripts/editors.mjs')
    execFileSync(process.execPath, [script, ...args], { cwd })
  }

  // The real archive gets its own integration test in npm run vsix. Keep
  // root tests independent of the editor's packaging dependencies.
  const vsix = 'editors/vscode/panda.vsix'
  writeFileSync(path(vsix), 'fixture')
  writeFileSync(path('editors/vscode/scripts/check-package.mjs'), `
    import { readFileSync } from 'node:fs'
    if (readFileSync('panda.vsix', 'utf8') !== 'fixture') process.exit(1)
    console.log('This diagnostic must stay out of the report.')
  `)
  const check = resolve('scripts/check-bundles.mjs')
  const run = () => spawnSync(process.execPath, [check], { cwd, encoding: 'utf8' })
  const result = run()
  assert.equal(result.status, 0, result.stderr)
  const { compiler, sourceExtension } = JSON.parse(read(path('language.json')))
  const revision = git('rev-parse', 'HEAD')
  assert.deepEqual(JSON.parse(result.stdout), {
    format: 1,
    compiler,
    toolingVersion: JSON.parse(read(path('package.json'))).version,
    sourceExtension,
    license: 'MIT',
    grammarSha256: hash(path('grammars/panda.tmLanguage.json')),
    editors: {
      vscode: { path: vsix, sha256: hash(path(vsix)) },
      jetbrains: { path: 'dist/jetbrains' },
      neovim: {
        path: 'dist/neovim',
        platform: process.platform,
        arch: process.arch,
      },
      zed: {
        path: 'dist/zed',
        repository: 'https://github.com/ericyangpan/panda-lang-tooling',
        revision,
      },
    },
  })
  const rejects = () => {
    const failed = run()
    assert.equal(failed.status, 1, failed.stderr)
    assert.equal(failed.stdout, '')
  }
  const change = (name, file, update) =>
    t.test(name, (t) => {
      const original = readFileSync(path(file))
      t.after(() => writeFileSync(path(file), original))
      if (!update) rmSync(path(file))
      else writeFileSync(path(file), update(original))
      rejects()
    })

  const extension = 'editors/vscode/package.json'
  const jetbrains = 'dist/jetbrains/'
  const neovim = 'dist/neovim/'
  const zed = 'dist/zed/extension.toml'
  await change('rejected VSIX', vsix, () => 'broken')
  await change('mismatched tooling version', extension, (data) =>
    JSON.stringify({ ...JSON.parse(data), version: '999.0.0' }))
  await change('changed workspace permissions', extension, (data) => {
    const manifest = JSON.parse(data)
    manifest.capabilities.untrustedWorkspaces.supported = true
    return JSON.stringify(manifest)
  })
  await change('mismatched extension', 'language.json', (data) =>
    JSON.stringify({ ...JSON.parse(data), sourceExtension: '.pnd' }))
  await change('JetBrains code', jetbrains + 'package.json', (data) =>
    JSON.stringify({ ...JSON.parse(data), main: 'index.js' }))
  await change('stale grammar', jetbrains + 'panda.tmLanguage.json', (data) =>
    data + '\n')
  await change('missing license', jetbrains + 'LICENSE')
  await change('stale query', neovim + 'queries/panda/highlights.scm',
    () => '; stale')
  await change('stale Neovim compiler', neovim + 'lsp/panda.lua', (data) =>
    data.toString().replace(compiler, '999.0.0'))
  await change('wrong native target', neovim + 'parser/panda.so', (data) => {
    const bytes = Buffer.from(data)
    bytes[process.platform === 'darwin' ? 4 : 18] ^= 1
    return bytes
  })
  await change('local parser path', neovim + 'parser/panda.so', (data) =>
    Buffer.concat([data, Buffer.from('/Users/example/build/panda.so')]))
  await change('missing parser notice', neovim + 'ThirdPartyNotices.txt')
  await change('local development URL', zed, (data) =>
    data.toString().replace(
      /(\[grammars\.panda\]\nrepository = ).*/,
      '$1"file:///private/checkout"',
    ))
  await change('stale grammar revision', zed, (data) =>
    data.toString().replace(revision, '0'.repeat(40)))
  await change('dirty grammar', 'tree-sitter-panda/src/parser.c', (data) =>
    data + '\n')
  await change('stale Zed file type', 'dist/zed/languages/panda/config.toml',
    (data) => data.toString().replace('["panda"]', '["pnd"]'))
  await t.test('extra file', (t) => {
    const file = path('dist/jetbrains/stale.json')
    t.after(() => rmSync(file))
    writeFileSync(file, '{}')
    rejects()
  })
  await t.test('symlink to correct bytes', () => {
    const file = path('dist/zed/LICENSE')
    rmSync(file)
    symlinkSync('../../LICENSE', file)
    rejects()
  })
})
