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
local compiler = vim.json.decode(table.concat(vim.fn.readfile('language.json'), '\n')).compiler
config.root_dir = vim.fn.getcwd()
assert(#vim.lsp.get_clients({ bufnr = 0 }) == 0, 'LSP must be opt-in')

local warnings = {}
local notify = vim.notify
vim.notify = function(message, level)
  assert(level == vim.log.levels.WARN, message)
  table.insert(warnings, message)
end
local function check_warning(reason)
  assert(#warnings == 1, vim.inspect(warnings))
  local message = table.remove(warnings)
  for _, part in ipairs({ reason, compiler, 'vim.g.panda_executable', 'Tree-sitter' }) do
    assert(message:find(part, 1, true), message)
  end
end

vim.g.panda_executable = '/missing/executable/panda'
assert(not vim.lsp.start(config))
check_warning('not executable')
vim.g.panda_executable = './panda'
assert(not vim.lsp.start(config))
check_warning('absolute path')

-- Exercise Neovim's real initialization and attachment path with a controlled transport.
local attached = false
vim.api.nvim_create_autocmd('LspAttach', { callback = function() attached = true end })
local start = vim.lsp.rpc.start
vim.g.panda_executable = vim.v.progpath
local function handshake(reason, change, custom)
  local info = { name = 'panda', version = compiler }
  local caps = {
    textDocumentSync = { openClose = true, change = 2 },
    hoverProvider = true,
    completionProvider = { triggerCharacters = { '.' } },
  }
  change(info, caps)
  attached = false
  local opened, stopped = false, false
  vim.lsp.rpc.start = function(cmd, dispatchers)
    assert(vim.deep_equal(cmd, { vim.v.progpath, 'lsp', '--stdio' }))
    return {
      request = function(method, _, callback)
        assert(method == 'initialize')
        vim.schedule(function()
          callback(nil, { serverInfo = info, capabilities = caps }, 1)
        end)
        return true, 1
      end,
      notify = function(method)
        if method == 'textDocument/didOpen' then opened = true end
        return true
      end,
      is_closing = function() return stopped end,
      terminate = function()
        stopped = true
        vim.schedule(function() dispatchers.on_exit(0, 0) end)
      end,
    }
  end
  local options = vim.deepcopy(config)
  if custom == 'command' then
    options.cmd = { vim.v.progpath, 'lsp', '--stdio' }
  elseif custom == '0.11.0' then
    options.cmd = function(dispatchers) return config.cmd(dispatchers) end
  end
  local id = assert(vim.lsp.start(options))
  if not reason then
    assert(vim.wait(1000, function() return opened and attached end))
    vim.lsp.get_client_by_id(id):stop(true)
  end
  assert(vim.wait(1000, function() return vim.lsp.get_client_by_id(id) == nil end))
  if reason then
    assert(stopped and not opened and not attached, 'incompatible server received a buffer')
    check_warning(reason)
  end
end
handshake('serverInfo.name', function(info) info.name = 'other' end)
handshake('0.19.0', function(info) info.version = '0.19.0' end)
handshake('unknown', function(info) info.version = nil end, 'command')
handshake('UTF-16', function(_, caps) caps.positionEncoding = 'utf-8' end)
handshake('incremental', function(_, caps) caps.textDocumentSync.change = 1 end)
handshake('hover', function(_, caps) caps.hoverProvider = {} end)
handshake('completion', function(_, caps) caps.completionProvider.triggerCharacters = {} end)
assert(vim.treesitter.get_parser(0) == parser and not parser:parse()[1]:root():has_error())
handshake(nil, function() end)
handshake(nil, function(_, caps)
  caps.textDocumentSync = 2
  caps.hoverProvider = vim.empty_dict()
end, '0.11.0')
assert(#warnings == 0, vim.inspect(warnings))
vim.lsp.rpc.start = start
vim.notify = notify
vim.g.panda_executable = nil

if vim.env.PANDA then
  vim.g.panda_executable = vim.fn.exepath(vim.env.PANDA)
  local id = assert(vim.lsp.start(config))
  local client = assert(vim.lsp.get_client_by_id(id))
  assert(vim.wait(5000, function() return client.initialized end))
  assert(client.server_info.name == 'panda' and client.server_info.version == compiler)
  assert(client.server_capabilities.semanticTokensProvider)
  local reply = client:request_sync('textDocument/semanticTokens/full',
      { textDocument = vim.lsp.util.make_text_document_params(0) }, 3000, 0)
  assert(reply and reply.result and #reply.result.data > 0)
  client:stop()
  assert(vim.wait(5000, function() return client:is_stopped() end))
end
print('Verified Neovim file type, parser, captures and language server compatibility')
