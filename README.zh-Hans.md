<h1>
  <a href="https://dotpanda.dev/zh-Hans/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/panda-prime/panda/main/docs/brand/panda-dark.svg">
      <img src="https://raw.githubusercontent.com/panda-prime/panda/main/docs/brand/panda.svg" width="244" alt="Panda">
    </picture>
  </a>
</h1>

[English](README.md) · **简体中文**

**Panda 开发工具**为 [Panda](https://dotpanda.dev/zh-Hans/) 提供语法高亮、语法解析和编辑器支持。当前语法适用于 [language.json](language.json) 中指定的开发版编译器，源文件扩展名为 `.panda`。早期的 0.19.0 编译器使用 `.pnd` 文件，无法运行当前开发版示例。

## 编辑器支持

| 编辑器 | 安装方法 | 功能 |
| --- | --- | --- |
| VS Code | 运行 `npm run vsix`，在 **Extensions → Install from VSIX** 中选择 `editors/vscode/panda.vsix` | TextMate 语法高亮、注释、括号匹配和可选的语言客户端 |
| JetBrains 系列 IDE | 启用 TextMate 插件，运行 `npm run jetbrains`，然后在 **Editor → TextMate Bundles** 中添加整个 `dist/jetbrains` 目录 | TextMate 语法高亮 |
| Neovim 0.11+ | 在 macOS 或 Linux 上运行 `npm run neovim`，将 `dist/neovim` 的绝对路径加入运行时路径 | Tree-sitter 语法高亮、代码折叠和可选的 LSP 配置 |
| Zed | 在没有未提交改动的语法仓库中运行 `npm run zed`，然后在 **Install Dev Extension** 中选择 `dist/zed` | Tree-sitter 语法高亮、注释和分隔符配对 |

准备好 Node.js 24、npm 和 C 编译器。构建扩展前，先安装依赖并运行验证。

```sh
npm ci
npm run setup
npm run verify
```

使用 Neovim 时，在打开 Panda 文件之前加载生成的插件。最后一行可选，用于给 Panda 缓冲区启用语言服务器。

```lua
vim.opt.runtimepath:prepend('/absolute/path/to/panda-lang-tooling/dist/neovim')
vim.lsp.enable('panda')
```

VS Code 和 Neovim 默认从 `PATH` 查找单独安装的编译器，运行 `panda lsp --stdio`。[VS Code 扩展](editors/vscode/README.md) 也支持直接指定可执行文件的绝对路径。在 Neovim 中，若要使用其他编译器，请在启用 Panda 之前将 `vim.g.panda_executable` 设为该文件的绝对路径。

只在可信项目中启用语言服务器。随扩展提供的客户端会先检查服务器的初始化响应，再发送文档内容。检查项包括服务器标识、编译器版本是否与 `language.json` 完全一致，以及是否支持 UTF-16 位置编码、增量同步、悬停提示和输入点号后的补全。即使检查未通过，静态语法高亮仍然可用。选好匹配的编译器后，请重启语言服务。

Zed 的开发版清单通过文件 URL 指向本地 Git 仓库中的特定提交，请保留这份工作副本及其原有路径。运行 `npm run zed -- --release` 可生成便于分发的扩展，其语法源指向 GitHub 上的确切提交。安装者需要有权访问该提交。

## 共享的语言定义

- `language.json` 记录了 `panda capabilities --json` 导出的编译器版本、词法单元、保留字和预导入的内置项。
- `grammars/panda.tmLanguage.json` 由这份清单生成。官网使用经过验证的副本配合 Shiki 渲染代码。VS Code 和 JetBrains 的扩展共用这套语法。
- [Tree-sitter](tree-sitter-panda/README.md) 解析完整的 Panda 程序。测试套件会重新生成解析器，并检查高亮与折叠查询、保留字、运算符、后缀和转义序列。语言发生变化时，需要重新审查语法规则。
- 编译器通过 LSP 提供语义高亮和诊断。编辑器扩展不包含编译器。

## 与编译器集成

```sh
export PANDA="$(cd ../panda-lang && pwd)/target/release/panda"
npm run verify -- ../panda-lang/examples ../panda-lang/sdk ../panda-lang-website/examples
npm run test:neovim
```

未设置 `PANDA` 时，验证流程会检查已保存的清单、Shiki、Tree-sitter 解析器和扩展测试环境。设置 `PANDA` 后，还会核对编译器实时导出的清单，并通过 VS Code 客户端测试环境启动实际的语言服务器。可选的 Neovim 测试需要 `nvim`，设置了 `PANDA` 时还会检查语义标记。

运行 `npm run sync`，根据所选编译器重新生成清单、TextMate 语法和内置符号的捕获规则。修改 `grammar.js` 后，还需运行 `npm run generate --prefix tree-sitter-panda`。提交前请检查生成的差异。

如需完整验证，请将开发工具、官网和版本匹配的编译器仓库放在同一父目录下，在编译器仓库中运行 `python3 tools/check-docs.py`。加上 `--sync` 还会更新官网内置的语法文件、编译器目录数据、WebAssembly 示例和验证记录。示例的预期结果和译文由作者手动维护。

## 验证扩展包

开发工具与编译器各自独立编号。在 macOS 或 Linux 上，进入没有未提交改动的工作副本，运行以下命令，核对四种编辑器的构建产物，包括打包后的 VSIX 和原生解析器。

```sh
npm run vsix
npm run jetbrains
npm run neovim
npm run zed -- --release
node scripts/check-bundles.mjs
```

每次推送和提交拉取请求都会触发独立检查。[编译器工作流](https://github.com/panda-prime/panda/actions/workflows/ci.yml) 将官网和开发工具的指定提交与待测编译器一起验证，并将编辑器扩展版本、语法文件摘要、VSIX 摘要和测试主机信息写入 `site/ecosystem.json`。构建编辑器扩展不会安装编译器，也不会把扩展发布到应用市场。

## 许可证

Panda 编辑器工具采用 [MIT 许可证](LICENSE)。[Tree-sitter 解析器头文件](tree-sitter-panda/src/tree_sitter/LICENSE) 保留其原有版权声明。VS Code 扩展包的 `dist/ThirdPartyNotices.txt` 包含随包分发的依赖项许可证。
