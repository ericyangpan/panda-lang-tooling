# Panda for Visual Studio Code

Open a `.panda` file for syntax highlighting, paired delimiters and line comments.

## Language services

Install the Panda compiler separately. In a trusted workspace, opening a local Panda file starts `panda lsp --stdio`. A compatible server provides diagnostics, hover, completion, references, definitions and formatting. The extension also uses semantic highlighting when the server advertises it.

The compiler must be on the extension host's PATH. Alternatively, set `panda.server.path` to its absolute path in the host's user settings. Run **Panda: Restart Language Server** after replacing the executable. The **Panda** output channel contains startup diagnostics.

Set `panda.server.enabled` to `false` to use syntax highlighting alone. The language server stays off in Restricted Mode. The extension does not install a compiler or run the open Panda program.

## Compiler compatibility

Each build targets the exact compiler version recorded in the tooling repository's `language.json`. The extension has its own version number. Before sending document text, the client checks that the server identifies itself as `panda` at the target version and supports UTF-16 positions, incremental document synchronization, hover and completion after `.`.

An incompatible server stops. Syntax highlighting, comments, paired delimiters and settings remain available. For example, Panda 0.19.0 uses `.pnd` files and cannot analyze these `.panda` documents.

The warning identifies the executable, reports the detected version when available and offers documentation for the required compiler. Choose **Open Settings** to point `panda.server.path` at a matching installation. Check that executable with `panda --version` and run **Panda: Restart Language Server** if you replaced it in place.

## Installation from a VSIX

Use **Extensions: Install from VSIX…** in the Command Palette and select `panda.vsix`.

## Development

From `editors/vscode` with Node.js 22 or later, run `npm ci`, `npm test` and `npm run package`. The package includes a byte-for-byte copy of `../../grammars/panda.tmLanguage.json` and the bundled language client.

For an additional integration check, set `PANDA` to the absolute path of a matching local compiler when running `npm test`. The bundled client launches the compiler over stdio in a small VS Code API test harness. The tests compare the compiler version and vocabulary, check diagnostics, restart the server and request semantic tokens for corrected source.

Optionally set `PANDA_INCOMPATIBLE` to the absolute path of an older compiler as well. The harness checks that the extension refuses that server before sending document text and recovers after switching to `PANDA`.
