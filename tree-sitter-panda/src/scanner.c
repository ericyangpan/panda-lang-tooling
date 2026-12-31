#include "tree_sitter/parser.h"
#include <string.h>

// The token order is shared with grammar.js. The compiler accepts 65
// indentation levels in addition to the implicit outermost column zero.
enum Token { NEWLINE, INDENT, DEDENT, BLANK_LINE, COMMENT_LINE, ERROR_SENTINEL };
enum { MAX_DEPTH = 65 };

typedef struct {
  uint32_t columns[MAX_DEPTH];
  unsigned depth;
  unsigned pending;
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
  memcpy(buffer + 1, layout->columns, length);
  return 1 + length;
}

void tree_sitter_panda_external_scanner_deserialize(void *payload,
                                                    const char *buffer,
                                                    unsigned length) {
  Layout *layout = payload;
  layout->depth = 0;
  layout->pending = 0;
  if (length && length - 1 <= sizeof(layout->columns)) {
    memcpy(layout->columns, buffer + 1, length - 1);
    layout->depth = (length - 1) / sizeof(uint32_t);
    layout->pending = (uint8_t)buffer[0];
  }
}

static uint32_t spaces(TSLexer *lexer) {
  uint32_t count = 0;
  while (lexer->lookahead == ' ') {
    lexer->advance(lexer, false);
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
    uint32_t column = spaces(lexer);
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

  if (!lexer->eof(lexer) && lexer->lookahead != ' ' &&
      lexer->lookahead != '\n' && lexer->lookahead != '\r' &&
      lexer->lookahead != '#') return false;
  bool line_start = lexer->get_column(lexer) == 0;
  uint32_t column = spaces(lexer);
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
    if (!valid[NEWLINE]) {
      if (!line_start || !valid[BLANK_LINE] || lexer->eof(lexer)) return false;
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

  uint32_t current = layout->depth ? layout->columns[layout->depth - 1] : 0;
  if (!line_start || !valid[INDENT] || column <= current ||
      layout->depth == MAX_DEPTH) return false;
  layout->columns[layout->depth++] = column;
  lexer->result_symbol = INDENT;
  return true;
}
