import * as vscode from 'vscode'
import { LanguageClient } from 'vscode-languageclient/node'
import { manageServer } from './server.mjs'

let server

export function activate(context) {
  server = manageServer(vscode, LanguageClient, context.subscriptions, PANDA_COMPILER)
}

export function deactivate() {
  return server?.stop()
}
