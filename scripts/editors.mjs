import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  cpSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { zedFiles, zedRepository } from './zed.mjs'

const read = (name) => JSON.parse(readFileSync(name, 'utf8'))
const grammar = 'grammars/panda.tmLanguage.json'
const language = read('language.json')
const { version } = read('package.json')
const info = read('editors/vscode/package.json')
const string = JSON.stringify
const [target, ...options] = process.argv.slice(2)
if (!['neovim', 'zed', 'jetbrains'].includes(target))
  throw Error('Select neovim, zed or jetbrains')
const release =
  target === 'zed' && options.length === 1 && options[0] === '--release'
if (options.length && !release)
  throw Error('Only zed accepts an option: --release')
const out = join('dist', target)
const dir = (...parts) => mkdirSync(join(out, ...parts), { recursive: true })
const write = (path, data) => writeFileSync(join(out, path), data)
const query = (file, name) =>
  copyFileSync(
    'tree-sitter-panda/queries/' + name + '.scm',
    join(out, file, name + '.scm'),
  )
const extension = language.sourceExtension.slice(1)
const parserLicense = 'tree-sitter-panda/src/tree_sitter/LICENSE'
if (target !== 'zed') {
  dir()
  copyFileSync('LICENSE', join(out, 'LICENSE'))
  if (target === 'neovim')
    copyFileSync(parserLicense, join(out, 'ThirdPartyNotices.txt'))
}
if (target === 'jetbrains') {
  // A syntax-only VS Code bundle is an accepted JetBrains TextMate format.
  const { languages, grammars } = info.contributes
  const file = 'panda.tmLanguage.json'
  const metadata = {
    name: info.name,
    version,
    license: info.license,
    publisher: info.publisher,
    engines: info.engines,
    contributes: {
      languages,
      grammars: [{ ...grammars[0], path: './' + file }],
    },
  }
  write('package.json', string(metadata, null, 2) + '\n')
  copyFileSync(grammar, join(out, file))
  copyFileSync(
    'editors/vscode/language-configuration.json',
    join(out, 'language-configuration.json'),
  )
}
if (target === 'neovim') {
  assert(
    ['darwin', 'linux'].includes(process.platform),
    'Build the Neovim parser on macOS or Linux.',
  )
  dir('queries', 'panda')
  dir('parser')
  dir('lsp')
  const template = readFileSync('editors/neovim/lsp/panda.lua', 'utf8')
  assert.match(language.compiler, /^\d+\.\d+\.\d+(?:[-+][a-zA-Z0-9.+-]+)?$/)
  write('lsp/panda.lua', template.replace('@PANDA_COMPILER@', language.compiler))
  for (const part of ['ftdetect', 'ftplugin'])
    cpSync('editors/neovim/' + part, join(out, part), { recursive: true })
  for (const name of ['highlights', 'folds']) query('queries/panda', name)
  const flags = process.platform === 'darwin'
    ? ['-dynamiclib', '-Wl,-install_name,@rpath/panda.so']
    : ['-shared']
  execFileSync(
    process.env.CC || 'cc',
    [
      ...flags,
      '-O2',
      '-fPIC',
      '-Isrc',
      'src/parser.c',
      'src/scanner.c',
      '-o',
      resolve(out, 'parser/panda.so'),
    ],
    { cwd: 'tree-sitter-panda', stdio: 'inherit' },
  )
}
if (target === 'zed') {
  const git = (...args) =>
    execFileSync('git', args, { encoding: 'utf8' }).trim()
  const root = git('rev-parse', '--show-toplevel')
  assert.equal(
    resolve(root),
    process.cwd(),
    'Build Zed from the tooling Git root.',
  )
  const rev = git('rev-parse', '--verify', 'HEAD^{commit}')
  assert.match(rev, /^[0-9a-f]{40}$/, 'Zed requires a full Git commit SHA.')
  assert(
    !git(
      'status',
      '--porcelain',
      '--untracked-files=all',
      '--',
      'tree-sitter-panda',
      'language.json',
    ),
    'Commit the grammar changes before generating the Zed extension.',
  )
  const files = {
    LICENSE: readFileSync('LICENSE'),
    'ThirdPartyNotices.txt': readFileSync(parserLicense),
    'languages/panda/highlights.scm': readFileSync(
      'tree-sitter-panda/queries/highlights.scm',
    ),
    ...zedFiles({
      repository: release ? zedRepository : pathToFileURL(root).href,
      revision: rev,
      version,
      extension,
      lineComment: language.lineComment,
    }),
  }
  if (release) {
    const localPath = /file:\/|(?:^|[\s"'=])(?:\/[\w.-]|[a-z]:[\\/])/im
    for (const [name, data] of Object.entries(files)) {
      const text = data.toString()
      assert(
        !text.includes(root) && !localPath.test(text),
        'Local path in Zed release file: ' + name,
      )
    }
  }
  // Rebuild the entire generated directory without following links into a checkout.
  for (const path of ['dist', out]) {
    const entry = lstatSync(path, { throwIfNoEntry: false })
    assert(!entry || entry.isDirectory(), 'Unsafe Zed output: ' + path)
  }
  rmSync(out, { recursive: true, force: true })
  dir('languages', 'panda')
  for (const [name, data] of Object.entries(files)) write(name, data)
}
console.log('Built ' + out + ' for Panda ' + language.compiler)
