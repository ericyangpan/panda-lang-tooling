import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

const roots = process.argv.slice(2).map((path) => resolve(path))
const run = (cwd, ...args) =>
  execFileSync(process.execPath, args, { cwd, stdio: 'inherit' })
run('.', 'scripts/grammar.mjs')
run('.', '--test', 'scripts/grammar.test.mjs', 'scripts/editors.test.mjs', 'scripts/check-bundles.test.mjs')
run('tree-sitter-panda', 'scripts/check.mjs', ...roots)
run('editors/vscode', 'scripts/build.mjs')
run('editors/vscode', '--test', 'tests/server.test.mjs')
