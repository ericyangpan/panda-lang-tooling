export const zedRepository = 'https://github.com/ericyangpan/panda-lang-tooling'

export function zedFiles({
  repository,
  revision,
  version,
  extension,
  lineComment,
}) {
  const string = JSON.stringify
  return {
    'extension.toml': `id = "panda"
name = "Panda"
description = "Syntax highlighting for Panda"
version = ${string(version)}
schema_version = 1
authors = ["ericyangpan"]
repository = "${zedRepository}"

[grammars.panda]
repository = ${string(repository)}
rev = "${revision}"
path = "tree-sitter-panda"
`,
    'languages/panda/config.toml': `name = "Panda"
grammar = "panda"
path_suffixes = [${string(extension)}]
line_comments = [${string(lineComment + ' ')}]
tab_size = 2
brackets = [
  { start = "(", end = ")", close = true, newline = false },
  { start = "[", end = "]", close = true, newline = false },
  { start = '"', end = '"', close = true, newline = false, not_in = ["string", "comment"] },
]
`,
  }
}
