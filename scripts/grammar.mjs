import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { isDeepStrictEqual } from 'node:util'

const read = (file) => JSON.parse(readFileSync(file, 'utf8'))
const write = process.argv.includes('--write')
const grammarFile = 'grammars/panda.tmLanguage.json'
const emit = (file, data) => {
  const text = JSON.stringify(data, null, 2) + '\n'
  if (write) writeFileSync(file, text)
  else if (readFileSync(file, 'utf8') !== text)
    throw Error(file + ' is stale. Run npm run sync with PANDA set.')
}
const compiler = process.env.PANDA
if (write && !compiler)
  throw Error('Set PANDA to the compiler executable before syncing.')
let language = read('language.json')
if (compiler) {
  const report = JSON.parse(
    execFileSync(compiler, ['capabilities', '--json'], { encoding: 'utf8' }),
  )
  if (!report.ok || !report.language)
    throw Error('This compiler does not export a language inventory.')
  const inventory = {
    compiler: report.compiler,
    ...report.language,
    prelude: report.symbols
      .filter((item) => !item.name.includes('.'))
      .map(({ name, kind }) => ({ name, kind })),
  }
  if (!write && !isDeepStrictEqual(language, inventory)) {
    const changes = Object.keys(inventory).filter(
      (k) => !isDeepStrictEqual(language[k], inventory[k]),
    )
    throw Error(
      'Compiler language inventory changed (' +
        changes.join(', ') +
        '). Review and run npm run sync.',
    )
  }
  language = inventory
}
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const alt = (items) =>
  '(?:' +
  [...new Set(items)]
    .sort((a, b) => b.length - a.length)
    .map(escape)
    .join('|') +
  ')'
const {
  sourceExtension,
  lineComment,
  stringDelimiter,
  identifierSuffixes,
  reservedWords,
  symbols,
  prelude,
  escapeCodes,
} = language
const left = String.raw`(?<![\p{XID_Continue}_])`
const right = String.raw`(?![\p{XID_Continue}_]|${alt(identifierSuffixes)})`
const word = (words) => left + alt(words) + right
const identifier = String.raw`[\p{XID_Start}_][\p{XID_Continue}_]*${alt(identifierSuffixes)}?`
const call = String.raw`(?= *(?:\[[^\n(]*\] *)?\()`
const values = reservedWords.filter((s) =>
  ['true', 'false', 'None', 'Some', 'Ok', 'Err', 'HalfEven'].includes(s),
)
const types = reservedWords.filter(
  (s) => !values.includes(s) && /^[A-Z]/.test(s),
)
const keywords = reservedWords.filter(
  (s) => !values.includes(s) && !types.includes(s),
)
const quote = escape(stringDelimiter)
const comment = escape(lineComment)
const grammar = {
  name: 'Panda',
  scopeName: 'source.panda',
  fileTypes: [sourceExtension.slice(1)],
  patterns: [
    {
      name: 'comment.line.documentation.panda',
      match: comment + comment + '.*$',
    },
    { name: 'comment.line.number-sign.panda', match: comment + '.*$' },
    {
      name: 'string.quoted.double.panda',
      begin: quote,
      end: quote + '|$',
      patterns: [
        {
          name: 'constant.character.escape.panda',
          match: '\\\\' + alt(escapeCodes),
        },
        { name: 'invalid.illegal.escape.panda', match: '\\\\.' },
      ],
    },
    {
      name: 'constant.numeric.panda',
      match: left + String.raw`[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?d?`,
    },
    { name: 'constant.language.panda', match: word(values) },
    { name: 'keyword.control.panda', match: word(keywords) },
    {
      name: 'support.type.panda',
      match: word([
        ...types,
        ...prelude.filter((x) => x.kind !== 'function').map((x) => x.name),
      ]),
    },
    {
      name: 'support.function.panda',
      match:
        word(prelude.filter((x) => x.kind === 'function').map((x) => x.name)) +
        call,
    },
    { name: 'entity.name.function.panda', match: left + identifier + call },
    {
      name: 'entity.name.type.panda',
      match: left + String.raw`\p{Lu}[\p{XID_Continue}_]*`,
    },
    { name: 'variable.other.panda', match: left + identifier },
    { name: 'keyword.operator.panda', match: alt(symbols) },
  ],
}
emit('language.json', language)
emit(grammarFile, grammar)
console.log(
  'Panda ' +
    language.compiler +
    ', ' +
    reservedWords.length +
    ' reserved words, ' +
    symbols.length +
    ' symbols',
)
