// Panda's compiler determines validity and resolves symbols. This syntax tree
// keeps the boundaries of declarations, suites and expressions during edits.
// Only a comma or a boolean operator can continue a line outside delimiters.
const continuation = /\r?\n/
const list = (rule) => seq(rule, repeat(seq(',', optional(continuation), rule)))
const enclosed = (rule) => seq(rule, repeat(seq(',', rule)), optional(','))
// A parameter group has at most one separator and a nonempty suffix.
// Access, type and compile-time default checks belong to the compiler.
const parameters = (rule) =>
  choice(
    seq(field('separator', '*'), ',', enclosed(rule)),
    seq(
      rule,
      repeat(seq(',', rule)),
      optional(seq(',', field('separator', '*'), ',', rule, repeat(seq(',', rule)))),
      optional(','),
    ),
  )
const suite = ($, ...rules) => seq($._newline, $._indent, ...rules, $._dedent)
const infix = [
  [1, 'or'],
  [2, 'and'],
  [3, '=='],
  [4, choice('<', '>', '<=', '>=')],
  [5, choice('+', '-')],
  [6, choice('*', '/', '//', '%')],
]

module.exports = grammar({
  name: 'panda',
  word: ($) => $.identifier,
  externals: ($) => [
    $._newline,
    $._indent,
    $._dedent,
    $._blank_line,
    $._comment_line,
    '(',
    ')',
    '[',
    ']',
    $.json_literal,
    $._error_sentinel,
  ],
  extras: ($) => [/ +/, $.comment, $._blank_line],
  rules: {
    source_file: ($) =>
      repeat(
        choice(
          $.use_declaration,
          $.function_declaration,
          $.constant_declaration,
          $.type_declaration,
          $.type_alias,
          $.set_declaration,
          $.interface_declaration,
          $.extension,
        ),
      ),

    // Names preserve the predicate and mutation suffixes used in calls.
    identifier: (_) => /(?:\p{XID_Start}|_\p{XID_Continue})\p{XID_Continue}*[?!]?/u,
    comment: ($) => choice($._comment_line, token(seq('#', /[^\r\n]*/))),
    number: (_) => /[0-9]+(\.[0-9]+)?([eE][+-]?[0-9]+)?d?/,
    string: ($) =>
      seq(
        '"',
        repeat(
          choice(
            token.immediate(prec(1, /[^"\\\x00-\x1f]+/)),
            $.escape_sequence,
            token.immediate(/" *\\ *\r?\n *"/),
          ),
        ),
        token.immediate('"'),
      ),
    escape_sequence: (_) => token.immediate(/\\["\\ntr0]/),
    boolean: (_) => choice('true', 'false'),

    visibility: (_) => choice('pub', 'pkg'),
    use_declaration: ($) =>
      seq(
        'use',
        $.module_path,
        $._newline,
        optional(seq($._indent, repeat1(seq($.identifier, $._newline)), $._dedent)),
      ),
    module_path: ($) => seq($.identifier, repeat(seq('.', $.identifier))),
    constant_declaration: ($) =>
      seq(
        optional($.visibility),
        'const',
        field('name', $.identifier),
        '=',
        field('value', $._expression),
        $._newline,
      ),
    set_declaration: ($) =>
      seq(
        optional($.visibility),
        choice('effects', 'errors', 'restrictions'),
        field('name', $.identifier),
        '=',
        list($.type_reference),
        $._newline,
      ),
    type_alias: ($) =>
      seq(
        optional($.visibility),
        choice('alias', 'type'),
        field('name', $.identifier),
        '=',
        $.type_reference,
        optional(seq('where', $.module_path, '(', '@', ')')),
        $._newline,
      ),
    type_declaration: ($) =>
      seq(
        optional($.visibility),
        'type',
        field('name', $.identifier),
        optional($.type_parameters),
        suite(
          $,
          choice(
            seq(optional($.initializer), repeat1($.field_declaration)),
            repeat1($.variant_declaration),
          ),
        ),
      ),
    initializer: ($) => seq($.visibility, 'init', $._newline),
    field_declaration: ($) =>
      seq(
        optional($.visibility),
        optional('mut'),
        field('name', choice($.identifier, alias('init', $.identifier))),
        ':',
        $.type_reference,
        optional(seq('=', $._expression)),
        $._newline,
      ),
    variant_declaration: ($) =>
      seq(field('name', $.identifier), optional($.parameters), $._newline),
    type_parameters: ($) => seq('[', enclosed($.type_parameter), ']'),
    type_parameter: ($) => seq(field('name', $.identifier), optional(seq(':', $.type_reference))),
    type_reference: ($) => seq($.type_path, optional($.type_arguments)),
    type_path: ($) => prec.right(seq($.identifier, repeat(seq('.', $.identifier)))),
    type_arguments: ($) => seq('[', enclosed(choice($.type_reference, $.error_union, $.interval)), ']'),
    error_union: ($) => seq($.type_reference, repeat1(seq('|', $.type_reference))),
    interval: ($) => seq($._endpoint, '..=', $._endpoint),
    _endpoint: ($) => choice(seq(optional('-'), $.number), $.type_path),

    interface_declaration: ($) =>
      seq(
        optional($.visibility),
        'interface',
        optional('type'),
        field('name', $.identifier),
        suite(
          $,
          optional($.effect_bound),
          repeat($.associated_declaration),
          repeat1($.method_signature),
        ),
      ),
    effect_bound: ($) => seq('within', list($.type_reference), $._newline),
    associated_declaration: ($) =>
      choice(
        seq(choice('alias', 'errors'), $.identifier, $._newline),
        seq('effects', $.identifier, $.effect_bound),
      ),
    method_signature: ($) =>
      seq($._signature, $._newline, optional(seq($._indent, repeat1($.contract), $._dedent))),
    extension: ($) =>
      seq(
        'extend',
        optional('type'),
        field('name', $.identifier),
        optional($.type_parameters),
        optional(seq('as', $.type_reference)),
        suite(
          $,
          choice(
            seq('derive', $._newline),
            seq(repeat($.associated_binding), repeat1($.function_declaration)),
          ),
        ),
      ),
    associated_binding: ($) =>
      seq(
        choice('alias', 'errors', 'effects'),
        $.identifier,
        '=',
        choice(list($.type_reference), seq('(', ')')),
        $._newline,
      ),
    function_declaration: ($) =>
      seq(
        optional($.visibility),
        $._signature,
        choice(seq('=>', $._expression_line), $.function_body),
      ),
    _signature: ($) =>
      seq(
        'fn',
        field('name', $.identifier),
        optional($.type_parameters),
        $.parameters,
        optional(seq('->', field('result', $.type_reference))),
      ),
    parameters: ($) => seq('(', optional(parameters($.parameter)), ')'),
    parameter: ($) =>
      seq(
        optional(choice('mut', 'take')),
        optional(field('label', $.identifier)),
        field('name', $.identifier),
        ':',
        $.type_reference,
        optional(seq('=', field('default', $._expression))),
      ),
    function_body: ($) => suite($, repeat($.contract), repeat1($._statement)),
    contract: ($) => seq(choice('fails', 'uses', 'forbids'), list($.type_reference), $._newline),
    block: ($) => suite($, repeat1($._statement)),

    _statement: ($) =>
      choice($.exit_statement, $.discard_statement, $.binding, $.assignment, $._value),
    exit_statement: ($) =>
      seq(
        choice('continue', seq('break', optional($._expression)), seq('fail', $._expression)),
        $._newline,
      ),
    discard_statement: ($) => seq('discard', $._value),
    binding: ($) =>
      seq(
        choice('let', 'mut', 'const'),
        field('name', $.identifier),
        optional(seq(':', $.type_reference)),
        '=',
        field('value', $._value),
      ),
    assignment: ($) =>
      seq(field('target', $._expression), choice('=', '-=', '+=', '*='), field('value', $._value)),
    _value: ($) =>
      choice($.if_expression, $.loop_expression, $.match_expression, $.closure, $._expression_line),
    _expression_line: ($) => seq($._expression, $._newline, optional($.pipeline_continuation)),
    pipeline_continuation: ($) =>
      seq($._indent, repeat1(seq('|>', $._expression, $._newline)), $._dedent),
    if_expression: ($) =>
      seq('if', field('condition', $._expression), $.block, optional(seq('else', $.block))),
    loop_expression: ($) =>
      choice(
        seq('loop', $.block),
        seq(
          choice(
            seq('while', field('condition', $._expression)),
            seq('for', field('name', $.identifier), 'in', field('iterable', $._expression)),
          ),
          $.block,
          optional(seq('else', $.block)),
        ),
      ),
    match_expression: ($) => seq('match', $._expression, suite($, repeat1($.match_arm))),
    match_arm: ($) => seq($.pattern, '->', choice($.block, $._statement)),
    pattern: ($) =>
      seq(
        choice('_', $.module_path),
        optional($.type_arguments),
        optional(seq('(', enclosed($.pattern_field), ')')),
      ),
    pattern_field: ($) => seq(optional(seq(field('label', $.identifier), ':')), $.pattern),
    closure: ($) =>
      seq(
        'fn',
        '(',
        optional(parameters($.closure_parameter)),
        ')',
        choice(seq('=>', $._expression_line), $.block),
      ),
    closure_parameter: ($) =>
      seq(
        optional(choice('mut', 'take')),
        optional(field('label', $.identifier)),
        field('name', $.identifier),
        optional(seq(':', $.type_reference)),
        optional(seq('=', field('default', $._expression))),
      ),

    _expression: ($) =>
      choice(
        $.identifier,
        $.number,
        $.boolean,
        $.string,
        $.json_literal,
        $.array,
        $.unit,
        $.receiver,
        $.receiver_member,
        $.placeholder,
        $.group,
        $.member_expression,
        $.call_expression,
        $.unary_expression,
        $.binary_expression,
        $.cast_expression,
        $.pipeline_expression,
      ),
    array: ($) => seq('[', optional(enclosed($._expression)), ']'),
    unit: (_) => seq('(', ')'),
    receiver: (_) => '@',
    receiver_member: ($) => seq('@', field('member', $.identifier)),
    placeholder: (_) => '$',
    group: ($) => seq('(', $._expression, ')'),
    member_expression: ($) =>
      prec.left(9, seq(field('object', $._expression), '.', field('member', $.identifier))),
    call_expression: ($) =>
      prec.left(
        10,
        seq(
          field('function', choice($.identifier, $.member_expression, $.receiver_member)),
          optional($.type_arguments),
          $.arguments,
        ),
      ),
    arguments: ($) => seq('(', optional(enclosed($.argument)), ')'),
    argument: ($) =>
      seq(
        optional(seq(field('label', $.identifier), ':')),
        optional('mut'),
        $._expression,
        optional(seq('..', $._expression)),
      ),
    unary_expression: ($) => prec.right(7, seq(choice('-', 'try', 'take', 'do'), $._expression)),
    cast_expression: ($) => prec.left(8, seq($._expression, 'as', $.type_path)),
    binary_expression: ($) =>
      choice(
        ...infix.map(([rank, op]) =>
          prec.left(
            rank,
            seq(
              field('left', $._expression),
              field('operator', op),
              ...(op === 'and' || op === 'or' ? [optional(continuation)] : []),
              field('right', $._expression),
            ),
          ),
        ),
      ),
    pipeline_expression: ($) => prec.left(0, seq($._expression, '|>', $._expression)),
  },
})
