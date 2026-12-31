import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHighlighterCore } from '@shikijs/core'
import { createOnigurumaEngine } from '@shikijs/engine-oniguruma'
const read = (file) => JSON.parse(readFileSync(file, 'utf8'))
const language = read('language.json')
const grammar = read('grammars/panda.tmLanguage.json')
const highlighter = await createHighlighterCore({
  engine: createOnigurumaEngine(
    import('@shikijs/engine-oniguruma/wasm-inlined'),
  ),
  langs: [{ ...grammar, name: 'panda' }],
  themes: [],
})
const syntax = highlighter.getLanguage('panda')
function tokens(line) {
  const values = syntax
    .tokenizeLine(line, null)
    .tokens.map((t) => [line.slice(t.startIndex, t.endIndex), t.scopes.at(-1)])
  assert.equal(values.map(([v]) => v).join(''), line)
  return values.filter(([v]) => v.trim())
}

test('every compiler token has a matching TextMate scope', () => {
  for (const word of language.reservedWords) {
    const spans = tokens(word)
    assert.equal(spans.length, 1)
    assert.match(
      spans[0][1],
      /^(keyword.control|constant.language|support.type)\.panda$/,
      word,
    )
  }
  for (const op of language.symbols)
    assert.deepEqual(tokens(op), [[op, 'keyword.operator.panda']])
  for (const key of language.escapeCodes)
    assert.equal(
      tokens('"\\' + key + '"')[1][1],
      'constant.character.escape.panda',
    )
  for (const suffix of language.identifierSuffixes)
    assert.deepEqual(tokens('数组' + suffix + '()')[0], [
      '数组' + suffix,
      'entity.name.function.panda',
    ])
})
test('calls, keywords, numbers and Unicode names have distinct boundaries', () => {
  for (const call of [
    'get',
    'append!',
    'contains?',
    '验证',
    'if?',
    'if_result',
    'split',
    'decode[Array[Int]]',
  ]) {
    const name = call.split('[')[0]
    assert.deepEqual(tokens('a.' + call + '(v)')[2], [
      name,
      'entity.name.function.panda',
    ])
  }
  assert.equal(tokens('if结果 = 0')[0][1], 'variable.other.panda')
  assert.deepEqual(
    tokens('1..=2.5e-4d').map((t) => t[0]),
    ['1', '..=', '2.5e-4d'],
  )
  assert.equal(tokens('## 文档')[0][1], 'comment.line.documentation.panda')
  assert.equal(
    tokens('"🐼 # \\"x\\"" # note').filter((t) => t[1].startsWith('comment.'))
      .length,
    1,
  )
  assert.equal(tokens('"\\z"')[1][1], 'invalid.illegal.escape.panda')
})
