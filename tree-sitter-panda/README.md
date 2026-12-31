# Tree-sitter for Panda

The Panda parser exposes declarations, contracts, expressions, pattern matches and indentation-based blocks. Its language name is `panda` and its scope is `source.panda`. Editor integrations use `queries/highlights.scm` and `queries/folds.scm`. The compiler resolves names and enforces types, capabilities and other semantic rules.

## Build and test

Use Node.js 24, npm and a C compiler. Run these commands in this directory.

```sh
npm ci
npm test
```

The pinned `tree-sitter-cli` npm package downloads the platform executable at installation. For a separately installed matching CLI, set `TREE_SITTER_CLI` to its absolute path when running tests.

`npm test` regenerates the ABI 14 parser in a temporary directory, compares the checked-in generated files, checks the compiler inventory in `../language.json`, and runs corpus and highlight assertions. The test accepts extra files or directories containing valid Panda programs. Every supplied root must include at least one `.panda` file.

```sh
npm test -- ../../panda-lang/examples ../../panda-lang/sdk
```

## Language updates

Refresh `../language.json` with the tooling repository's sync command. Edit `grammar.js` and `src/scanner.c` for syntax changes. Keep syntax captures above the generated section in `queries/highlights.scm`. `npm run generate` rebuilds the parser, public node descriptions, parser header and built-in captures. Include these files with the corresponding grammar changes.

Use `npx --no-install tree-sitter fuzz --iterations 100` to exercise incremental edits against the corpus. `npx --no-install tree-sitter build --wasm` produces a WebAssembly parser and can download the WASI SDK on first use.
