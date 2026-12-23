import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = dirname(dirname(fileURLToPath(import.meta.url)))

test('built client.js wraps dsh-tgbot module and passes node --check', () => {
  const clientPath = join(root, 'lib', 'client.js')
  assert.ok(existsSync(clientPath), 'lib/client.js should exist after npm run build')
  const content = readFileSync(clientPath, 'utf8')
  assert.ok(content.includes("window.__ModuleLoader__.load({id:'dsh-tgbot'"))
  assert.ok(content.includes("service:'tgBot'"))
  assert.ok(content.includes('Telegram 机器人'))
  execFileSync(process.execPath, ['--check', clientPath], { stdio: 'inherit' })
})
