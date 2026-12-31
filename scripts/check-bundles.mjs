import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { zedFiles } from './zed.mjs'

const { arch, platform } = process
const read = (file) => readFileSync(file, 'utf8')
const json = (file) => JSON.parse(read(file))
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const { compiler, sourceExtension, lineComment } = json('language.json')
const { version: toolingVersion, license } = json('package.json')
const vscode = json('editors/vscode/package.json')
const grammar = readFileSync('grammars/panda.tmLanguage.json')
const textMate = JSON.parse(grammar)
const tree = json('tree-sitter-panda/tree-sitter.json')
const repository = 'https://github.com/ericyangpan/panda-lang-tooling'
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const revision = git('rev-parse', '--verify', 'HEAD^{commit}')
const extension = sourceExtension.slice(1)
const vsix = 'editors/vscode/panda.vsix'

assert.match(revision, /^[a-f0-9]{40}$/)
const versionPattern = /^\d+\.\d+\.\d+(?:[-+][a-zA-Z0-9.+-]+)?$/
assert.match(compiler, versionPattern)
assert.match(toolingVersion, versionPattern)
assert.match(sourceExtension, /^\.[a-z]+$/)
assert.equal(license, 'MIT')
assert.match(read('LICENSE'), /^MIT License\n/)
const parserPackage = json('tree-sitter-panda/package.json')
for (const info of [vscode, tree.metadata, parserPackage]) {
  assert.equal(info.version, toolingVersion)
  assert.equal(info.license, license)
}
const { languages, grammars } = vscode.contributes
assert.equal(vscode.name, 'panda-lang')
assert.equal(vscode.publisher, 'ericyangpan')
assert.equal(vscode.capabilities.untrustedWorkspaces.supported, 'limited')
assert.equal(vscode.capabilities.virtualWorkspaces.supported, 'limited')
assert.equal(languages.length, 1)
assert.equal(languages[0].id, 'panda')
assert.deepEqual(languages[0].extensions, [sourceExtension])
assert.equal(languages[0].configuration, './language-configuration.json')
assert.deepEqual(grammars, [
  {
    language: 'panda',
    scopeName: 'source.panda',
    path: './dist/panda.tmLanguage.json',
  },
])
assert.equal(textMate.scopeName, 'source.panda')
assert.deepEqual(textMate.fileTypes, [extension])
assert(textMate.patterns.length > 0)
assert.equal(tree.grammars[0].scope, 'source.panda')
assert.deepEqual(tree.grammars[0]['file-types'], [extension])
const config = read('editors/vscode/language-configuration.json')
assert.equal(JSON.parse(config).comments.lineComment, lineComment)

// Reject leftovers and links even if all required entries are present.
function bundle(root, expected) {
  assert(lstatSync(root).isDirectory(), root)
  const names = Object.keys(expected)
  const entries = readdirSync(root, { recursive: true, withFileTypes: true })
  for (const item of entries) {
    const file = join(item.parentPath, item.name)
    const name = relative(root, file)
    if (item.isDirectory()) {
      assert(names.some((path) => path.startsWith(name + '/')), file)
    } else {
      assert(item.isFile() && Object.hasOwn(expected, name), file)
    }
  }
  for (const [name, value] of Object.entries(expected)) {
    const file = join(root, name)
    const bytes = readFileSync(file)
    assert(bytes.length && !bytes.includes(process.cwd()), file)
    const localPath = /file:\/|\/(Users|home|private\/var\/folders|tmp)\/|\b[A-Z]:[\\/]/i
    assert(!localPath.test(bytes.toString()), file)
    if (typeof value === 'function') value(bytes)
    else if (Buffer.isBuffer(value)) assert(bytes.equals(value), file)
    else if (typeof value === 'string') assert(bytes.toString() === value, file)
    else assert.deepEqual(JSON.parse(bytes), value, file)
  }
}

// Check the target and shared library type without loading native code.
function parser(bytes) {
  const target = 'Expected a Panda parser for ' + platform + '/' + arch
  assert(bytes.length >= 64 && bytes.includes('tree_sitter_panda\0'), target)
  if (platform === 'darwin') {
    assert.equal(bytes.readUInt32LE(0), 0xfeedfacf, target)
    const cpu = { arm64: 0x100000c, x64: 0x1000007 }
    assert.equal(bytes.readUInt32LE(4), cpu[arch], target)
    assert.equal(bytes.readUInt32LE(12), 6, target)
    assert(bytes.includes('@rpath/panda.so\0'), target)
  } else {
    assert.equal(platform, 'linux', target)
    // ELF magic, 64-bit class, little endian, ET_DYN and e_machine.
    const machine = { arm64: 183, x64: 62, riscv64: 243, loong64: 258 }
    assert.equal(bytes.toString('latin1', 0, 6), '\x7fELF\x02\x01', target)
    assert.equal(bytes.readUInt16LE(16), 3, target)
    assert.equal(bytes.readUInt16LE(18), machine[arch], target)
  }
}

assert(lstatSync('dist').isDirectory(), 'dist')
const LICENSE = read('LICENSE')
const notices = read('tree-sitter-panda/src/tree_sitter/LICENSE')
assert.match(notices, /^The MIT License \(MIT\)\n/)
const highlights = read('tree-sitter-panda/queries/highlights.scm')
const detect = read('editors/neovim/ftdetect/panda.lua')
const plugin = read('editors/neovim/ftplugin/panda.lua')
const lsp = read('editors/neovim/lsp/panda.lua')
assert(detect.includes(extension + " = 'panda'"))
assert(plugin.includes("'" + lineComment + " %s'"))
assert(lsp.includes("local compiler = '@PANDA_COMPILER@'"))
bundle('dist/jetbrains', {
  LICENSE,
  'language-configuration.json': config,
  'panda.tmLanguage.json': grammar,
  'package.json': {
    name: vscode.name,
    version: toolingVersion,
    license,
    publisher: vscode.publisher,
    engines: vscode.engines,
    contributes: {
      languages,
      grammars: [{ ...grammars[0], path: './panda.tmLanguage.json' }],
    },
  },
})
bundle('dist/neovim', {
  LICENSE,
  'ThirdPartyNotices.txt': notices,
  'ftdetect/panda.lua': detect,
  'ftplugin/panda.lua': plugin,
  'lsp/panda.lua': lsp.replace('@PANDA_COMPILER@', compiler),
  'queries/panda/highlights.scm': highlights,
  'queries/panda/folds.scm': read('tree-sitter-panda/queries/folds.scm'),
  'parser/panda.so': parser,
})

// The pinned revision must still describe the parser inputs on disk.
assert.equal(
  git('status', '--porcelain', '--untracked-files=all', '--',
    'tree-sitter-panda', 'language.json'),
  '',
  'Zed grammar sources differ from HEAD',
)
const zed = zedFiles({
  repository,
  revision,
  version: toolingVersion,
  extension,
  lineComment,
})
const pin = `[grammars.panda]
repository = "${repository}"
rev = "${revision}"
path = "tree-sitter-panda"
`
assert(zed['extension.toml'].endsWith(pin))
bundle('dist/zed', {
  LICENSE,
  'ThirdPartyNotices.txt': notices,
  'languages/panda/highlights.scm': highlights,
  ...zed,
})

// The VSIX checker compares the archive entries with the built extension.
assert(lstatSync(vsix).isFile(), vsix)
execFileSync(process.execPath, ['scripts/check-package.mjs'], {
  cwd: 'editors/vscode',
  stdio: 'pipe',
})
const report = {
  format: 1,
  compiler,
  toolingVersion,
  sourceExtension,
  license,
  grammarSha256: sha256(grammar),
  editors: {
    vscode: { path: vsix, sha256: sha256(readFileSync(vsix)) },
    jetbrains: { path: 'dist/jetbrains' },
    neovim: { path: 'dist/neovim', platform, arch },
    zed: { path: 'dist/zed', repository, revision },
  },
}
console.log(JSON.stringify(report))
