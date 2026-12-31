# Panda for Visual Studio Code

Open a `.panda` file for syntax highlighting, paired delimiters and line comments.

## Language services

Install the Panda compiler separately. In a trusted workspace, opening a local Panda file starts `panda lsp --stdio`. The server provides diagnostics, hover, completion, references, definitions and formatting. The extension also uses semantic highlighting when the server advertises it.

The compiler must be on the extension host's PATH. Alternatively, set `panda.server.path` to its absolute path in the host's user settings. Run **Panda: Restart Language Server** after replacing the executable. The **Panda** output channel contains startup diagnostics.

Set `panda.server.enabled` to `false` to use syntax highlighting alone. The language server stays off in Restricted Mode. The extension does not install a compiler or run the open Panda program.

## Installation from a VSIX

Use **Extensions: Install from VSIX…** in the Command Palette and select `panda.vsix`.

## Development

From `editors/vscode` with Node.js 22 or later, run `npm ci`, `npm test` and `npm run package`. The package includes a byte-for-byte copy of `../../grammars/panda.tmLanguage.json` and the bundled language client.

For an additional integration check, set `PANDA` to the absolute path of a local compiler when running `npm test`. The bundled client launches the compiler over stdio in a small VS Code API test harness. The tests compare editor settings with the compiler vocabulary. The client must receive a missing capability diagnostic, reconnect after a restart and provide semantic tokens for corrected source.
