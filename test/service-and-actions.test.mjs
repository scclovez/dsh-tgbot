import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createService } from '../lib/service.js'
import { dispatch } from '../lib/actions.js'

function createMockConnector() {
  const bots = new Map()
  const secrets = new Map()
  return {
    secrets,
    list: () => [...bots.values()],
    get: (id) => bots.get(id),
    state: (id) => ({ kind: bots.get(id)?.enabled ? 'running' : 'stopped', status: 'online' }),
    async create(input) {
      const id = `bot-${bots.size + 1}`
      const rec = { id, satoriId: `telegram:${input.appId}`, ...input }
      bots.set(id, rec)
      secrets.set(id, input.secret)
      return rec
    },
    async update(id, patch) {
      const prev = bots.get(id)
      const next = { ...prev, ...patch }
      bots.set(id, next)
      return next
    },
    async setSecret(id, secret) { secrets.set(id, secret) },
    async remove(id) { bots.delete(id); secrets.delete(id) },
    async check() { return { kind: 'ready' } },
  }
}

test('service and actions manage settings, cursors, and imConnector bots', async () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-tgbot-test-'))
  const connector = createMockConnector()
  const service = createService({ homeDir: home, imConnector: connector })
  try {
    await dispatch(service, 'saveSettings', {
      settings: {
        defaultOwner: '9141412288',
        relayPort: 17999,
        manualProxyUrl: 'http://127.0.0.1:7890',
      },
    })
    assert.equal(service.readSettings().defaultOwner, '9141412288')
    assert.equal(service.effectiveProxyUrl({}), 'http://127.0.0.1:7890')

    service.writeCursor('12345', 88)
    assert.equal(service.readCursor('12345'), 88)

    const bot = await dispatch(service, 'createBot', {
      label: 'kitty',
      token: '12345678:FAKE_TOKEN',
      enabled: true,
      dispatch: { agentPreset: 'default', provider: 'tiansy', model: 'm1', cwd: home },
    })
    assert.equal(bot.appId, '12345678')
    assert.equal(bot.owner, '9141412288')

    const status = await dispatch(service, 'status')
    assert.equal(status.connectorReady, true)
    assert.equal(status.bots.length, 1)

    await dispatch(service, 'updateBot', { id: bot.id, patch: { enabled: false } })
    assert.equal(connector.list()[0].enabled, false)

    await dispatch(service, 'updateBot', {
      id: bot.id,
      patch: { access: { ...connector.get(bot.id).access, chats: ['chat-1'], writable: true } },
    })
    const edited = await dispatch(service, 'updateBotProfile', {
      id: bot.id,
      profile: {
        label: 'kitty-pro',
        provider: 'deepseek-official',
        model: 'deepseek-flash',
        cwd: 'D:/work',
        delivery: 'followup',
        prompt: '你是一个简洁专业的助手。',
        token: '12345678:NEW_FAKE_TOKEN',
      },
    })
    assert.equal(edited.label, 'kitty-pro')
    assert.deepEqual(edited.access.chats, ['chat-1'])
    assert.equal(edited.access.dispatch.provider, 'deepseek-official')
    assert.equal(edited.access.dispatch.model, 'deepseek-flash')
    assert.equal(edited.access.dispatch.cwd, 'D:/work')
    assert.equal(edited.access.dispatch.delivery, 'followup')
    assert.equal(edited.access.dispatch.prompt, '你是一个简洁专业的助手。')
    assert.equal(connector.secrets.get(bot.id), '12345678:NEW_FAKE_TOKEN')

    const cleared = await dispatch(service, 'updateBotProfile', {
      id: bot.id,
      profile: { prompt: '   ' },
    })
    assert.equal('prompt' in cleared.access.dispatch, false)

    const checkRes = await dispatch(service, 'checkBot', { id: bot.id })
    assert.equal(checkRes.kind, 'ready')

    await dispatch(service, 'removeBot', { id: bot.id })
    assert.equal(connector.list().length, 0)
  } finally {
    await service.dispose()
    rmSync(home, { recursive: true, force: true })
  }
})
