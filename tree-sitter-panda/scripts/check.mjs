import { checkBuiltins } from './builtins.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('../', import.meta.url))
const json = (path) => JSON.parse(readFileSync(path, 'utf8'))
const cli =
  process.env.TREE_SITTER_CLI ??
  join(
    here,
    'node_modules',
    'tree-sitter-cli',
    process.platform === 'win32' ? 'tree-sitter.exe' : 'tree-sitter',
  )
const language = json(join(here, '../language.json'))
const grammar = json(join(here, 'tree-sitter.json')).grammars[0]

// Compare the actual grammar literals to the compiler vocabulary. Capitalized
// built-ins are parsed as names, then classified by highlight predicates.
function vocabulary(rules) {
  assert.deepEqual(grammar['file-types'], [language.sourceExtension.slice(1)])
  const literals = new Set()
  function visit(node) {
    if (!node || typeof node !== 'object') return
    if (node.type === 'STRING') literals.add(node.value)
    for (const child of Object.values(node)) visit(child)
  }
  visit(rules)
  const upper = (word) => /^[A-Z]/.test(word)
  const words = language.reservedWords.filter((word) => !upper(word))
  // init is contextual in record definitions. It remains a legal identifier.
  assert.deepEqual(
    literals,
    new Set([
      ...words,
      ...language.symbols,
      'init',
      language.lineComment,
      language.stringDelimiter,
    ]),
    'Tree-sitter grammar and compiler tokens differ',
  )
  const highlights = readFileSync(join(here, grammar.highlights), 'utf8')
  for (const name of language.reservedWords.filter(upper))
    assert(
      highlights.includes(JSON.stringify(name)),
      'Missing built-in highlight for ' + name,
    )
  const captureLiterals = new Set(
    [...highlights.matchAll(/"([^"]+)"/g)].map((match) => match[1]),
  )
  for (const token of literals) {
    if (
      ![
        language.lineComment,
        language.stringDelimiter,
        '$',
        'true',
        'false',
      ].includes(token)
    )
      assert(captureLiterals.has(token), 'Missing highlight for ' + token)
  }

  const alphabet = Array.from({ length: 128 }, (_, i) => String.fromCharCode(i))
  const matches = ({ value, flags }, prefix) => {
    const regex = new RegExp('^(?:' + value + ')$', flags)
    return alphabet.filter((c) => regex.test(prefix + c))
  }
  assert.deepEqual(
    matches(rules.identifier, 'name').filter((c) => !/\w/.test(c)),
    [...language.identifierSuffixes].sort(),
    'Identifier suffixes differ',
  )
  assert.deepEqual(
    matches(rules.escape_sequence.content, '\\'),
    [...language.escapeCodes].sort(),
    'String escapes differ',
  )
}

function sources(path) {
  const files = []
  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const file = join(dir, entry.name)
      if (entry.isDirectory()) walk(file)
      else if (entry.isFile() && file.endsWith(language.sourceExtension))
        files.push(file)
    }
  }
  if (statSync(path).isDirectory()) walk(path)
  else if (path.endsWith(language.sourceExtension)) files.push(path)
  assert(files.length, 'No Panda source files in ' + path)
  return files.sort()
}

const cache = join(here, '.cache')
mkdirSync(cache, { recursive: true })
const dir = mkdtempSync(join(cache, 'check-'))
function run(command, args, stdio = 'inherit') {
  const options =
    command === 'generate' ? [] : ['--config-path', 'scripts/config.json']
  return execFileSync(cli, [command, ...options, ...args], {
    cwd: here,
    env: {
      ...process.env,
      XDG_CACHE_HOME: dir,
      TREE_SITTER_LIBDIR: join(dir, 'lib'),
    },
    encoding: 'utf8',
    stdio,
    maxBuffer: 32 * 1024 * 1024,
  })
}

try {
  checkBuiltins()
  run('generate', ['--abi', '14', '-o', dir])
  vocabulary(json(join(dir, 'grammar.json')).rules)
  for (const name of [
    'parser.c',
    'grammar.json',
    'node-types.json',
    'tree_sitter/parser.h',
  ]) {
    const expected = readFileSync(join(dir, name))
    const actual = readFileSync(join(here, 'src', name))
    assert(
      expected.equals(actual),
      'Stale src/' + name + '. Run npm run generate',
    )
  }

  run('test', [])
  const fixtures = join(here, 'test/highlight')
  const external = process.argv
    .slice(2)
    .flatMap((path) => sources(resolve(path)))
  const sample = join(dir, 'crlf.panda')
  writeFileSync(
    sample,
    'fn main()\r\n  uses Console\r\n  if true\r\n    do print("🐼")',
  )
  const paths = join(dir, 'paths.txt')
  const files = [...new Set([...sources(fixtures), sample, ...external])]
  writeFileSync(paths, files.join('\n') + '\n')
  const inputs = ['--quiet', '--paths', paths]
  const report = JSON.parse(
    run('parse', ['--json-summary', ...inputs], ['ignore', 'pipe', 'inherit']),
  )
  assert.equal(report.cumulative_stats.successful_parses, files.length)
  for (const name of ['highlights', 'folds'])
    run(
      'query',
      ['queries/' + name + '.scm', ...inputs],
      ['ignore', 'ignore', 'inherit'],
    )
  console.log(
    'Panda grammar, parser and queries agree on ' + files.length + ' files',
  )
} finally {
  rmSync(dir, { recursive: true, force: true })
}
