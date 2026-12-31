-- Run from the tooling checkout with nvim --headless -u NONE -l editors/neovim/test.lua.
local runtime = vim.fn.fnamemodify('dist/neovim', ':p')
vim.opt.runtimepath:prepend(runtime)
vim.cmd('filetype plugin on')
vim.cmd('new sample.panda')
assert(vim.bo.filetype == 'panda', 'expected Panda file type')
assert(vim.bo.commentstring == '# %s' and vim.bo.shiftwidth == 2)
local lines = { 'fn main()', '  uses Console', '  do print("🐼")' }
vim.api.nvim_buf_set_lines(0, 0, -1, false, lines)
local parser = vim.treesitter.get_parser(0)
local tree = parser:parse()[1]
assert(tree and not tree:root():has_error())
local highlight = vim.treesitter.query.get('panda', 'highlights')
local seen = {}
for id, node in highlight:iter_captures(tree:root(), 0, 0, -1) do
  local key = highlight.captures[id]
  seen[key] = vim.treesitter.get_node_text(node, 0)
end
assert(seen['function.builtin'] == 'print' and seen['string'] == '"🐼"')
assert(vim.treesitter.query.get('panda', 'folds'))
local config = vim.lsp.config.panda
assert(vim.deep_equal(config.cmd, { 'panda', 'lsp', '--stdio' }))
if vim.env.PANDA then
  config.cmd[1] = vim.env.PANDA
  config.root_dir = vim.fn.getcwd()
  local id = assert(vim.lsp.start(config))
  local client = assert(vim.lsp.get_client_by_id(id))
  assert(vim.wait(5000, function() return client.initialized end))
  assert(client.server_capabilities.semanticTokensProvider)
  local reply = client:request_sync('textDocument/semanticTokens/full',
      { textDocument = vim.lsp.util.make_text_document_params(0) }, 3000, 0)
  assert(reply and reply.result and #reply.result.data > 0)
  client:stop()
  assert(vim.wait(5000, function() return client:is_stopped() end))
end
print('Verified Neovim file type, parser, captures and language server configuration')
