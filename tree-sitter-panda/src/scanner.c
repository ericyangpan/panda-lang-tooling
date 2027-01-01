#include "tree_sitter/parser.h"
#include <string.h>

// The token order is shared with grammar.js. The compiler accepts 65
// indentation levels in addition to the implicit outermost column zero.
enum Token {
  NEWLINE, INDENT, DEDENT, BLANK_LINE, COMMENT_LINE,
  OPEN_PAREN, CLOSE_PAREN, OPEN_BRACKET, CLOSE_BRACKET, ERROR_SENTINEL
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
      ch != '#' && ch != '(' && ch != ')' && ch != '[' && ch != ']')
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
