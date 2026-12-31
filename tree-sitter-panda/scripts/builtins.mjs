import { readFileSync, writeFileSync } from 'node:fs'

const text = (file) => readFileSync(new URL(file, import.meta.url), 'utf8')
const { reservedWords, prelude } = JSON.parse(text('../../language.json'))
const constants = ['HalfEven', 'None']
const constructors = ['Err', 'Ok', 'Some']
const types = reservedWords.filter(
  (word) => /^[A-Z]/.test(word) && !constants.includes(word) && !constructors.includes(word),
)
const functions = []
for (const { name, kind } of prelude) {
  if (kind === 'function') functions.push(name)
  else types.push(name)
}

function classify(capture, names) {
  const selector =
    capture === 'function.builtin'
      ? '(call_expression function: (identifier) @' + capture + ')'
      : '(identifier) @' + capture
  const words = [...new Set(names)].sort().map((word) => JSON.stringify(word))
  const lines = []
  while (words.length) lines.push(words.splice(0, 6).join(' '))
  return '(' + selector + '\n (#any-of? @' + capture + '\n  ' + lines.join('\n  ') + '))'
}

const file = '../queries/highlights.scm'
const marker = ';; Generated from language.json by scripts/builtins.mjs'
const current = text(file)
const expected = [
  current.split(marker)[0].trimEnd() + '\n',
  marker,
  classify('constant.builtin', constants),
  classify('constructor', constructors),
  classify('type.builtin', types),
  classify('function.builtin', functions),
  '',
].join('\n')

export function checkBuiltins() {
  if (current !== expected) throw Error('Stale Tree-sitter built-in captures. Run npm run generate')
}

if (import.meta.main) writeFileSync(new URL(file, import.meta.url), expected)
