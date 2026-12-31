if vim.b.did_ftplugin then return end
vim.b.did_ftplugin = true
vim.bo.commentstring = '# %s'
vim.bo.expandtab = true
vim.bo.shiftwidth = 2
vim.bo.softtabstop = 2
vim.treesitter.start()
vim.b.undo_ftplugin = 'setlocal commentstring< expandtab< shiftwidth< softtabstop< | lua vim.treesitter.stop()'
