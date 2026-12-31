import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const read = (name) => JSON.parse(readFileSync(name, 'utf8'))
const grammar = 'grammars/panda.tmLanguage.json'
const language = read('language.json')
const { version } = read('package.json')
const info = read('editors/vscode/package.json')
const string = JSON.stringify
const host = 'https://github.com/ericyangpan/panda-lang-tooling'
const target = process.argv[2]
if (!['neovim', 'zed', 'jetbrains'].includes(target))
  throw Error('Select neovim, zed or jetbrains')
const out = join('dist', target)
const dir = (...parts) => mkdirSync(join(out, ...parts), { recursive: true })
const write = (path, data) => writeFileSync(join(out, path), data)
const query = (file, name) =>
  copyFileSync(
    'tree-sitter-panda/queries/' + name + '.scm',
    join(out, file, name + '.scm'),
  )
const extension = language.sourceExtension.slice(1)
dir()
copyFileSync('LICENSE', join(out, 'LICENSE'))
if (target === 'neovim' || target === 'zed')
  copyFileSync(
    'tree-sitter-panda/src/tree_sitter/LICENSE',
    join(out, 'ThirdPartyNotices.txt'),
  )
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
  for (const part of ['ftdetect', 'ftplugin', 'lsp'])
    cpSync('editors/neovim/' + part, join(out, part), { recursive: true })
  for (const name of ['highlights', 'folds']) query('queries/panda', name)
  const flags = process.platform === 'darwin' ? '-dynamiclib' : '-shared'
  execFileSync(
    process.env.CC || 'cc',
    [
      flags,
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
  // Zed loads parsers from Git. Local file URLs also work for private checkouts.
  const rev = git('rev-parse', '--verify', 'HEAD')
  const repo = pathToFileURL(git('rev-parse', '--show-toplevel')).href
  assert(
    !git('status', '--porcelain', '--', 'tree-sitter-panda', 'language.json'),
    'Commit the grammar changes before generating the Zed extension.',
  )
  dir('languages', 'panda')
  write(
    'extension.toml',
    `id = "panda"
name = "Panda"
description = "Syntax highlighting for Panda"
version = "${version}"
schema_version = 1
authors = ["ericyangpan"]
repository = "${host}"

[grammars.panda]
repository = ${string(repo)}
rev = "${rev}"
path = "tree-sitter-panda"
`,
  )
  write(
    'languages/panda/config.toml',
    `name = "Panda"
grammar = "panda"
path_suffixes = [${string(extension)}]
line_comments = [${string(language.lineComment + ' ')}]
tab_size = 2
brackets = [
  { start = "(", end = ")", close = true, newline = false },
  { start = "[", end = "]", close = true, newline = false },
  { start = '"', end = '"', close = true, newline = false, not_in = ["string", "comment"] },
]
`,
  )
  query('languages/panda', 'highlights')
}
console.log('Built ' + out + ' for Panda ' + language.compiler)
