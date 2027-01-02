<h1>
  <a href="https://dotpanda.dev/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/panda-prime/panda/main/docs/brand/panda-dark.svg">
      <img src="https://raw.githubusercontent.com/panda-prime/panda/main/docs/brand/panda.svg" width="244" alt="Panda">
    </picture>
  </a>
</h1>

**English** · [简体中文](README.zh-Hans.md)

**Panda language tooling** provides syntax highlighting, parsing and editor support for [Panda](https://dotpanda.dev/). The current grammar targets the development compiler in [language.json](language.json) and the `.panda` file extension. The earlier 0.19.0 compiler uses `.pnd` files. It cannot run the development examples.

## Editor support

| Editor | Installation | Features |
| --- | --- | --- |
| VS Code | Run `npm run vsix` and install `editors/vscode/panda.vsix` with **Extensions → Install from VSIX** | TextMate highlighting, comments, brackets and an optional language client |
| JetBrains IDEs | Run `npm run jetbrains` and add the entire `dist/jetbrains` directory under **Editor → TextMate Bundles** with the TextMate plugin enabled | TextMate highlighting |
| Neovim 0.11+ | On macOS or Linux, run `npm run neovim` and add the absolute `dist/neovim` directory to the runtime path | Tree-sitter highlighting, folds and optional LSP configuration |
| Zed | From a clean grammar checkout, run `npm run zed` and choose `dist/zed` in **Install Dev Extension** | Tree-sitter highlighting, comments and paired delimiters |

Use Node.js 24, npm and a C compiler. Install the dependencies before building the extensions.

```sh
npm ci
npm run setup
npm run verify
```

For Neovim, load the generated plugin before opening Panda files. The last line is optional and starts the server for Panda buffers.

```lua
vim.opt.runtimepath:prepend('/absolute/path/to/panda-lang-tooling/dist/neovim')
vim.lsp.enable('panda')
```

VS Code and Neovim use a separately installed compiler on PATH for `panda lsp --stdio`. The [VS Code extension](editors/vscode/README.md) also accepts an absolute executable path. Only enable a language server in projects you trust. The bundled clients inspect the server's initial reply before sending document text. They check its identity and the exact compiler version from `language.json`, UTF-16 positions, incremental sync, hover and completion after a dot. A mismatch leaves static highlighting available. Restart language services after selecting a matching compiler. To use a different executable in Neovim, set `vim.g.panda_executable` to an absolute path before enabling Panda.

The Zed development manifest points to the local Git revision through a file URL. Keep that checkout in place. Use `npm run zed -- --release` for a portable extension whose grammar source points to the exact GitHub commit. The commit must be available to the person installing the extension.

## Shared language definitions

- `language.json` contains the compiler version, lexer vocabulary, reserved words and prelude exported by `panda capabilities --json`.
- `grammars/panda.tmLanguage.json` is generated from that inventory. The website uses a checked copy with Shiki. Both editor bundles use the same grammar.
- [Tree-sitter](tree-sitter-panda/README.md) parses complete programs. Its test suite regenerates the parser and checks the highlight and fold queries, reserved words, operators, suffixes and escape codes. Syntax rules require review when the language changes.
- Semantic highlighting and diagnostics come from the compiler over LSP. The editor packages contain no compiler.

## Compiler integration

```sh
export PANDA="$(cd ../panda-lang && pwd)/target/release/panda"
npm run verify -- ../panda-lang/examples ../panda-lang/sdk ../panda-lang-website/examples
npm run test:neovim
```

Without `PANDA`, verification checks the saved inventory, Shiki, the Tree-sitter parser and the extension harness. With `PANDA`, it also checks the live inventory and starts the real language server from the VS Code client harness. The optional Neovim test requires `nvim` and checks semantic tokens when `PANDA` is set.

Run `npm run sync` to regenerate the inventory, TextMate grammar and built-in captures from the selected compiler. For changes to `grammar.js`, also run `npm run generate --prefix tree-sitter-panda`. Review the resulting diffs before committing.

For a complete check, use `python3 tools/check-docs.py` in a matching compiler checkout with the tooling and website repositories beside it. Its `--sync` option also updates the website's vendored grammar, compiler catalog, WebAssembly demos and verification record. Example expectations and translations remain author-maintained.

## Verified bundles

The tooling version and compiler version are independent. Run the following in a clean checkout on macOS or Linux to compare all four builds, including the packaged VSIX and native parser.

```sh
npm run vsix
npm run jetbrains
npm run neovim
npm run zed -- --release
node scripts/check-bundles.mjs
```

Each push and pull request runs standalone checks. The [compiler workflow](https://github.com/panda-prime/panda/actions/workflows/ci.yml) combines pinned website and tooling commits with the tested compiler. It records the editor version, grammar digest, VSIX digest and tested host in `site/ecosystem.json`. An editor build does not install a compiler or publish to a marketplace.

## License

Panda editor tooling is available under the [MIT License](LICENSE). The [Tree-sitter parser header](tree-sitter-panda/src/tree_sitter/LICENSE) retains its own copyright notice. The VS Code package includes the licenses of its bundled dependencies in `dist/ThirdPartyNotices.txt`.
