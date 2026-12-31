local compiler = '@PANDA_COMPILER@'

local function diagnostic(reason)
  return ('Panda LSP disabled: %s. Install Panda %s on PATH or set vim.g.panda_executable '
    .. 'to its absolute path. Tree-sitter highlighting remains available.'):format(reason, compiler)
end

local function incompatibility(result)
  local info = type(result) == 'table' and result.serverInfo
  if type(info) ~= 'table' or info.name ~= 'panda' then
    return 'expected serverInfo.name "panda"'
  end
  if info.version ~= compiler then
    return 'server version ' .. (type(info.version) == 'string' and info.version or 'unknown')
  end
  local caps = result.capabilities
  if type(caps) ~= 'table' then return 'missing server capabilities' end
  if caps.positionEncoding ~= nil and caps.positionEncoding ~= 'utf-16' then
    return 'UTF-16 positions required'
  end
  local sync = caps.textDocumentSync
  -- Neovim also treats the numeric incremental shorthand as open/close enabled.
  if sync ~= 2 and not (type(sync) == 'table' and sync.openClose == true and sync.change == 2) then
    return 'open/close and incremental document sync required'
  end
  local hover = caps.hoverProvider
  if hover ~= true and not (type(hover) == 'table' and not vim.islist(hover)) then
    return 'hover unavailable'
  end
  local completion = caps.completionProvider
  local triggers = type(completion) == 'table' and completion.triggerCharacters
  if not vim.islist(triggers) or not vim.list_contains(triggers, '.') then
    return 'completion with "." trigger required'
  end
end

local function start(dispatchers, config)
  config = config or {} -- Neovim 0.11.0 passes only dispatchers.
  local executable = vim.g.panda_executable
  if executable ~= nil and (type(executable) ~= 'string' or executable:sub(1, 1) ~= '/') then
    error(diagnostic('vim.g.panda_executable must be an absolute path'), 0)
  end
  executable = executable or 'panda'
  if vim.fn.executable(executable) ~= 1 then
    error(diagnostic(executable .. ' is not executable'), 0)
  end

  -- Inspect the actual initialize reply before Neovim sends any buffer text.
  local waiting = true
  local on_exit = dispatchers.on_exit
  dispatchers.on_exit = function(code, signal)
    if waiting then
      waiting = false
      vim.schedule(function()
        vim.notify_once(diagnostic('server exited before initialization'), vim.log.levels.WARN)
      end)
    end
    on_exit(code, signal)
  end
  local rpc = vim.lsp.rpc.start({ executable, 'lsp', '--stdio' }, dispatchers, {
    cwd = config.cmd_cwd or config.root_dir, env = config.cmd_env, detached = config.detached,
  })
  local function reject(reason)
    waiting = false
    rpc.terminate()
    vim.notify_once(diagnostic(reason), vim.log.levels.WARN)
  end
  vim.defer_fn(function()
    if waiting then reject('server initialization timed out') end
  end, 10000)
  local request = rpc.request
  rpc.request = function(method, params, callback, ...)
    if method ~= 'initialize' then return request(method, params, callback, ...) end
    rpc.request = request
    return request(method, params, function(err, result, id)
      if not waiting then return end
      local reason = err and 'initialization failed' or incompatibility(result)
      if reason then return reject(reason) end
      waiting = false
      callback(err, result, id)
    end, ...)
  end
  return rpc
end

return {
  cmd = start,
  filetypes = { 'panda' },
  root_markers = { 'Panda.toml', '.git' },
  -- A custom cmd bypasses start(). Detach before Neovim's first didOpen.
  on_init = function(client, result)
    if client.config.cmd == start then return end
    local reason = incompatibility(result)
    if not reason then return end
    client:stop(true)
    for _, buf in ipairs(vim.tbl_keys(client.attached_buffers)) do
      vim.lsp.buf_detach_client(buf, client.id)
    end
    vim.notify_once(diagnostic(reason), vim.log.levels.WARN)
  end,
}
