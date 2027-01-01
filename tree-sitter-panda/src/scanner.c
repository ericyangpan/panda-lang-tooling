#include "tree_sitter/parser.h"
#include <string.h>

// The token order is shared with grammar.js. The compiler accepts 65
// indentation levels in addition to the implicit outermost column zero.
enum Token {
  NEWLINE, INDENT, DEDENT, BLANK_LINE, COMMENT_LINE,
  OPEN_PAREN, CLOSE_PAREN, OPEN_BRACKET, CLOSE_BRACKET,
  JSON_LITERAL, ERROR_SENTINEL
};
enum { MAX_DEPTH = 65 };

typedef struct {
  uint32_t columns[MAX_DEPTH];
  unsigned depth;
  unsigned pending;
  uint16_t nesting;
} Layout;

void *tree_sitter_panda_external_scanner_create(void) {
  return calloc(1, sizeof(Layout));
}

void tree_sitter_panda_external_scanner_destroy(void *payload) {
  free(payload);
}

unsigned tree_sitter_panda_external_scanner_serialize(void *payload, char *buffer) {
  const Layout *layout = payload;
  unsigned length = layout->depth * sizeof(uint32_t);
  buffer[0] = (char)layout->pending;
  memcpy(buffer + 1, &layout->nesting, sizeof(layout->nesting));
  unsigned header = 1 + sizeof(layout->nesting);
  memcpy(buffer + header, layout->columns, length);
  return header + length;
}

void tree_sitter_panda_external_scanner_deserialize(void *payload,
                                                    const char *buffer,
                                                    unsigned length) {
  Layout *layout = payload;
  layout->depth = 0;
  layout->pending = 0;
  layout->nesting = 0;
  unsigned header = 1 + sizeof(layout->nesting);
  if (length >= header && length - header <= sizeof(layout->columns)) {
    memcpy(layout->columns, buffer + header, length - header);
    layout->depth = (length - header) / sizeof(uint32_t);
    memcpy(&layout->nesting, buffer + 1, sizeof(layout->nesting));
    layout->pending = (uint8_t)buffer[0];
  }
}

static uint32_t spaces(TSLexer *lexer, uint32_t skip) {
  uint32_t count = 0;
  while (lexer->lookahead == ' ') {
    lexer->advance(lexer, count < skip);
    count++;
  }
  return count;
}

static void comment(TSLexer *lexer) {
  while (!lexer->eof(lexer) && lexer->lookahead != '\n')
    lexer->advance(lexer, false);
}

// Look past blank and comment-only lines without consuming them. This keeps
// doc comments following a declaration outside the previous function body.
static uint32_t next_column(TSLexer *lexer) {
  while (!lexer->eof(lexer)) {
    uint32_t column = spaces(lexer, 0);
    if (lexer->lookahead == '#') comment(lexer);
    if (lexer->lookahead == '\r') lexer->advance(lexer, false);
    if (lexer->eof(lexer)) break;
    if (lexer->lookahead != '\n') return column;
    lexer->advance(lexer, false);
  }
  return 0;
}

// Panda treats a JSON document as one token. Its own strings, escapes and
// physical lines must not change the surrounding Panda layout. The compiler
// checks duplicate keys, Unicode scalar values and document budgets.
static bool take(TSLexer *lexer, int32_t ch) {
  if (lexer->lookahead != ch) return false;
  lexer->advance(lexer, false);
  return true;
}

static bool word(TSLexer *lexer, const char *text) {
  while (*text) {
    if (!take(lexer, *text++)) return false;
  }
  return true;
}

static void json_space(TSLexer *lexer) {
  while (take(lexer, ' ') || take(lexer, '\t') ||
         take(lexer, '\r') || take(lexer, '\n')) {}
}

static bool digit(int32_t ch) {
  return '0' <= ch && ch <= '9';
}

static bool digits(TSLexer *lexer) {
  if (!digit(lexer->lookahead)) return false;
  do lexer->advance(lexer, false); while (digit(lexer->lookahead));
  return true;
}

static bool json_string(TSLexer *lexer) {
  if (!take(lexer, '"')) return false;
  while (!take(lexer, '"')) {
    if (lexer->lookahead < 0x20) return false;
    if (take(lexer, '\\')) {
      if (take(lexer, 'u')) {
        for (int i = 0; i < 4; i++) {
          int32_t ch = lexer->lookahead;
          if (!digit(ch) && !(ch >= 'A' && ch <= 'F') && !(ch >= 'a' && ch <= 'f'))
            return false;
          lexer->advance(lexer, false);
        }
        continue;
      }
      int32_t ch = lexer->lookahead;
      if (ch <= 0 || ch > 127 || !strchr("\"\\/bfnrt", ch)) return false;
    }
    lexer->advance(lexer, false);
  }
  return true;
}

static bool json_value(TSLexer *lexer, unsigned depth) {
  if (depth > 64) return false;
  if (lexer->lookahead == '{' || lexer->lookahead == '[') {
    bool object = lexer->lookahead == '{';
    int32_t close = object ? '}' : ']';
    lexer->advance(lexer, false);
    json_space(lexer);
    if (take(lexer, close)) return true;
    do {
      json_space(lexer);
      if (object) {
        if (!json_string(lexer)) return false;
        json_space(lexer);
        if (!take(lexer, ':')) return false;
        json_space(lexer);
      }
      if (!json_value(lexer, depth + 1)) return false;
      json_space(lexer);
    } while (take(lexer, ','));
    return take(lexer, close);
  }
  switch (lexer->lookahead) {
    case '"': return json_string(lexer);
    case 't': return word(lexer, "true");
    case 'f': return word(lexer, "false");
    case 'n': return word(lexer, "null");
    default:
      take(lexer, '-');
      if (!take(lexer, '0') && !digits(lexer)) return false;
      if (take(lexer, '.') && !digits(lexer)) return false;
      if (!take(lexer, 'e') && !take(lexer, 'E')) return true;
      if (!take(lexer, '-')) take(lexer, '+');
      return digits(lexer);
  }
}

bool tree_sitter_panda_external_scanner_scan(void *payload, TSLexer *lexer,
                                            const bool *valid) {
  Layout *layout = payload;
  if (valid[ERROR_SENTINEL]) return false;
  if (layout->pending && layout->depth && valid[DEDENT]) {
    layout->depth--;
    layout->pending--;
    lexer->result_symbol = DEDENT;
    return true;
  }

  int32_t ch = lexer->lookahead;
  if (!lexer->eof(lexer) && ch != ' ' && ch != '\n' && ch != '\r' &&
      ch != '#' && ch != '(' && ch != ')' && ch != '[' && ch != ']' && ch != 'j')
    return false;
  bool line_start = lexer->get_column(lexer) == 0;
  bool can_indent = line_start && valid[INDENT] && !layout->nesting;
  uint32_t current = layout->depth ? layout->columns[layout->depth - 1] : 0;
  // Only the extra indentation can be part of a token. Delimiters start
  // at the punctuation itself, even at the beginning of a sibling statement.
  uint32_t column = spaces(lexer, can_indent ? current : UINT32_MAX);
  if (lexer->lookahead == '#') {
    if (!line_start || !valid[COMMENT_LINE]) return false;
    comment(lexer);
    if (lexer->lookahead == '\n') lexer->advance(lexer, false);
    lexer->result_symbol = COMMENT_LINE;
    return true;
  }
  if (lexer->lookahead == '\r') {
    lexer->advance(lexer, false);
    if (lexer->lookahead != '\n') return false;
  }
  if (lexer->lookahead == '\n' || lexer->eof(lexer)) {
    if (layout->nesting || !valid[NEWLINE]) {
      if ((!line_start && !layout->nesting) || !valid[BLANK_LINE] || lexer->eof(lexer))
        return false;
      lexer->advance(lexer, false);
      lexer->result_symbol = BLANK_LINE;
      return true;
    }
    // The compiler also terminates the final line without a trailing LF.
    if (!lexer->eof(lexer)) lexer->advance(lexer, false);
    lexer->mark_end(lexer);
    uint32_t next = next_column(lexer);
    unsigned remaining = layout->depth;
    while (remaining && layout->columns[remaining - 1] > next) remaining--;
    if (remaining < layout->depth &&
        next != (remaining ? layout->columns[remaining - 1] : 0)) return false;
    layout->pending = layout->depth - remaining;
    lexer->result_symbol = NEWLINE;
    return true;
  }

  if (can_indent && column > current) {
    if (layout->depth == MAX_DEPTH) return false;
    layout->columns[layout->depth++] = column;
    lexer->result_symbol = INDENT;
    return true;
  }

  // A failed match leaves json.decode(...) and json [pkg.Type](...) to
  // the regular identifier and generic-call rules.
  if (valid[JSON_LITERAL] && lexer->lookahead == 'j') {
    if (!word(lexer, "json")) return false;
    bool gap = spaces(lexer, 0) > 0;
    if (lexer->lookahead != '{' && !(gap && lexer->lookahead == '['))
      return false;
    if (!json_value(lexer, 0)) return false;
    lexer->result_symbol = JSON_LITERAL;
    return true;
  }

  // Physical newlines inside a group never change the suite indentation.
  enum Token token;
  switch (lexer->lookahead) {
    case '(': token = OPEN_PAREN; break;
    case ')': token = CLOSE_PAREN; break;
    case '[': token = OPEN_BRACKET; break;
    case ']': token = CLOSE_BRACKET; break;
    default: return false;
  }
  if (!valid[token]) return false;
  if (token == OPEN_PAREN || token == OPEN_BRACKET) {
    if (layout->nesting == UINT16_MAX) return false;
    layout->nesting++;
  } else if (layout->nesting) {
    layout->nesting--;
  }
  lexer->advance(lexer, false);
  lexer->result_symbol = token;
  return true;
}
