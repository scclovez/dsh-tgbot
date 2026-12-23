import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import http from 'node:http'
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
      dispatch: {
        agentPreset: 'default',
        provider: 'tiansy',
        model: 'm1',
        cwd: home,
        restrict: { allow: [' im_reply ', 'im_send', 'im_reply', ''] },
      },
    })
    assert.equal(bot.appId, '12345678')
    assert.equal(bot.owner, '9141412288')
    assert.deepEqual(bot.access.dispatch.restrict, { allow: ['im_reply', 'im_send'] })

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
        restrict: { allow: ['im_reply', 'web_search', 'im_reply'] },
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
    assert.deepEqual(edited.access.dispatch.restrict, { allow: ['im_reply', 'web_search'] })
    assert.equal(connector.secrets.get(bot.id), '12345678:NEW_FAKE_TOKEN')

    const cleared = await dispatch(service, 'updateBotProfile', {
      id: bot.id,
      profile: { prompt: '   ', restrict: null },
    })
    assert.equal('prompt' in cleared.access.dispatch, false)
    assert.equal('restrict' in cleared.access.dispatch, false)

    const checkRes = await dispatch(service, 'checkBot', { id: bot.id })
    assert.equal(checkRes.kind, 'ready')

    await dispatch(service, 'removeBot', { id: bot.id })
    assert.equal(connector.list().length, 0)
  } finally {
    await service.dispose()
    rmSync(home, { recursive: true, force: true })
  }
})

test('sendViaTokenOrBot supports token-less credentials, P0/P1/P2 levels, and dedupeKey', async () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-tgbot-send-'))
  const connector = createMockConnector()
  const requests = []
  let shouldFail = false
  const server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
    requests.push({ url: req.url, body })
    if (shouldFail) {
      res.statusCode = 500
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ ok: false, error_code: 500, description: 'Internal error' }))
      return
    }
    res.statusCode = 200
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ ok: true, result: { message_id: requests.length } }))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const apiBase = `http://127.0.0.1:${server.address().port}`

  const credentials = {
    async readRecord(key) {
      const botId = key.replace(/^im-connector\//, '')
      const secret = connector.secrets.get(botId)
      return secret ? { payload: { secret } } : null
    },
  }

  const service = createService({ homeDir: home, imConnector: connector, credentials })
  try {
    service.updateSettings({ defaultOwner: '9141412288', apiBase })
    const bot1 = await dispatch(service, 'createBot', {
      label: 'bot-disabled',
      token: '11111:TOK_DISABLED',
      enabled: false,
      dispatch: { agentPreset: 'standard', provider: 'p', model: 'm', cwd: home },
    })
    const bot2 = await dispatch(service, 'createBot', {
      label: 'bot-enabled',
      token: '22222:TOK_ENABLED',
      enabled: true,
      dispatch: { agentPreset: 'standard', provider: 'p', model: 'm', cwd: home },
    })

    // Default (P1) uses enabled bot credential and sets disable_notification: true
    const r1 = await service.sendViaTokenOrBot({ text: '**daily** summary', dedupeKey: 'news:1' })
    assert.equal(r1.ok, true)
    assert.equal(r1.level, 'P1')
    assert.equal(r1.silent, true)
    assert.equal(r1.botId, bot2.id)
    assert.ok(requests[0].url.includes('/bot22222:TOK_ENABLED/sendMessage'))
    assert.equal(requests[0].body.disable_notification, true)
    assert.equal(requests[0].body.parse_mode, 'HTML')

    // Duplicate dedupeKey skips without calling API
    const dup = await service.sendViaTokenOrBot({ text: 'again', dedupeKey: 'news:1' })
    assert.equal(dup.ok, true)
    assert.equal(dup.skipped, true)
    assert.equal(dup.reason, 'duplicate')
    assert.equal(requests.length, 1)

    // P0 sends with disable_notification: false and explicit botId works
    const r0 = await service.sendViaTokenOrBot({
      botId: bot1.id,
      level: 'P0',
      text: 'urgent alert',
      dedupeKey: 'cve:1',
    })
    assert.equal(r0.ok, true)
    assert.equal(r0.level, 'P0')
    assert.equal(r0.silent, false)
    assert.ok(requests[1].url.includes('/bot11111:TOK_DISABLED/sendMessage'))
    assert.equal(requests[1].body.disable_notification, false)

    // Explicit token overrides credentials
    await service.sendViaTokenOrBot({ token: '99999:OVERRIDE', text: 'override ok' })
    assert.ok(requests[2].url.includes('/bot99999:OVERRIDE/sendMessage'))

    // P2 archives locally without hitting Telegram API and dedupes
    const r2 = await service.sendViaTokenOrBot({
      level: 'P2',
      text: 'low priority item',
      dedupeKey: 'archive:1',
    })
    assert.equal(r2.ok, true)
    assert.equal(r2.archived, true)
    assert.ok(existsSync(r2.path))
    assert.ok(readFileSync(r2.path, 'utf8').includes('low priority item'))
    assert.equal(requests.length, 3)

    const r2Dup = await service.sendViaTokenOrBot({ level: 'P2', text: 'dup', dedupeKey: 'archive:1' })
    assert.equal(r2Dup.skipped, true)

    // Failed send must NOT record dedupeKey so retry succeeds
    shouldFail = true
    await assert.rejects(() => service.sendViaTokenOrBot({ text: 'will fail', dedupeKey: 'retry:1' }))
    shouldFail = false
    const retryOk = await service.sendViaTokenOrBot({ text: 'retry succeeds', dedupeKey: 'retry:1' })
    assert.equal(retryOk.ok, true)
    assert.equal(retryOk.skipped, undefined)
  } finally {
    await service.dispose()
    await new Promise((r) => server.close(r))
    rmSync(home, { recursive: true, force: true })
  }
})

test('status().dispatchChoices fetches live presets, providers/models, and defaultModel', async () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-tgbot-choices-'))
  const agentPresets = {
    defaultId: 'standard',
    async remoteExportList() {
      return {
        presets: [
          { id: 'standard', name: 'Standard Mode', description: 'Default mode', isDefault: true },
          { id: 'research', name: 'Research Mode', description: 'Deep research', isDefault: false },
          { id: 'bad-preset', name: 'Broken Mode', broken: 'missing plugin' },
        ],
      }
    },
  }
  const llm = {
    listProviders() {
      return [
        { id: 'live-prov', name: 'Live Provider' },
        { id: 'flaky-prov', name: 'Flaky Provider' },
      ]
    },
    async listModels(provider) {
      if (provider === 'flaky-prov') throw new Error('upstream timeout')
      return [
        { id: 'live-model-1', name: 'Live Model 1' },
        { id: 'live-model-2', name: 'Live Model 2' },
      ]
    },
  }
  const agentDefaultModel = {
    currentSelection() {
      return { provider: 'live-prov', model: 'live-model-2' }
    },
  }
  const service = createService({ homeDir: home, agentPresets, llm, agentDefaultModel })
  try {
    const st = await dispatch(service, 'status')
    const dc = st.dispatchChoices
    assert.ok(dc)
    assert.equal(dc.livePresets, true)
    assert.equal(dc.liveModels, true)
    assert.equal(dc.defaultPreset, 'standard')
    assert.deepEqual(dc.presets.map((p) => p.id), ['standard', 'research', 'bad-preset'])
    assert.equal(dc.presets[0].isDefault, true)
    assert.equal(dc.presets[2].broken, true)

    const liveProv = dc.providers.find((p) => p.id === 'live-prov')
    assert.ok(liveProv)
    assert.equal(liveProv.name, 'Live Provider')
    assert.deepEqual(liveProv.models.map((m) => m.id), ['live-model-1', 'live-model-2'])

    const flakyProv = dc.providers.find((p) => p.id === 'flaky-prov')
    assert.ok(flakyProv, 'flaky provider should still appear without throwing')
    assert.deepEqual(dc.defaultModel, { provider: 'live-prov', model: 'live-model-2' })
    assert.equal(dc.deliveries.length, 3)
  } finally {
    await service.dispose()
    rmSync(home, { recursive: true, force: true })
  }
})
