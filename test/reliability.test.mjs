import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  enqueueChatSend,
  sendFormattedText,
  sendMessage,
  TelegramApiError,
  telegramCall,
} from '../lib/telegram-api.js'
import { createService } from '../lib/service.js'

async function startMockTelegramServer(handler) {
  const server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const raw = Buffer.concat(chunks).toString('utf8')
    let body = null
    try { body = raw ? JSON.parse(raw) : null } catch { body = raw }
    const out = await handler({ method: req.method, url: req.url, body })
    res.statusCode = out.status ?? 200
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(out.json))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  return {
    apiBase: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  }
}

test('telegramCall retries 429 Too Many Requests respecting retry_after and succeeds', async () => {
  let calls = 0
  const mock = await startMockTelegramServer(() => {
    calls += 1
    if (calls < 3) {
      return {
        status: 429,
        json: {
          ok: false,
          error_code: 429,
          description: 'Too Many Requests: retry after 0.05',
          parameters: { retry_after: 0.05 },
        },
      }
    }
    return { status: 200, json: { ok: true, result: { message_id: 42 } } }
  })

  try {
    const res = await telegramCall({
      token: '123456:FAKE',
      method: 'sendMessage',
      params: { chat_id: '1', text: 'hi' },
      apiBase: mock.apiBase,
      retryPaddingMs: 10,
      max429Retries: 3,
    })
    assert.equal(calls, 3)
    assert.equal(res.message_id, 42)
  } finally {
    await mock.close()
  }
})

test('telegramCall throws TelegramApiError with retryAfterSec when 429 retries are exhausted', async () => {
  let calls = 0
  const mock = await startMockTelegramServer(() => {
    calls += 1
    return {
      status: 429,
      json: {
        ok: false,
        error_code: 429,
        description: 'Too Many Requests: retry after 0.02',
        parameters: { retry_after: 0.02 },
      },
    }
  })

  try {
    await assert.rejects(
      () => telegramCall({
        token: '123456:FAKE',
        method: 'sendMessage',
        params: { chat_id: '1', text: 'hi' },
        apiBase: mock.apiBase,
        retryPaddingMs: 5,
        max429Retries: 3,
      }),
      (err) => {
        assert.ok(err instanceof TelegramApiError)
        assert.equal(err.status, 429)
        assert.equal(err.retryAfterSec, 0.02)
        return true
      },
    )
    assert.equal(calls, 4)
  } finally {
    await mock.close()
  }
})

test('sendMessage falls back to plain text on 400 entity parse error and logs warning', async () => {
  const received = []
  const logs = []
  const mock = await startMockTelegramServer(({ body }) => {
    received.push(body)
    if (body.parse_mode === 'HTML') {
      return {
        status: 400,
        json: {
          ok: false,
          error_code: 400,
          description: "Bad Request: can't parse entities: Can't find end tag",
        },
      }
    }
    return { status: 200, json: { ok: true, result: { message_id: 99, text: body.text } } }
  })

  try {
    const res = await sendMessage(
      { token: '123456:FAKE', apiBase: mock.apiBase },
      {
        chatId: '777',
        text: '<b>broken html',
        fallbackText: 'plain fallback',
        parseMode: 'HTML',
        onLog: (msg, level) => logs.push({ msg, level }),
      },
    )
    assert.equal(res.message_id, 99)
    assert.equal(received.length, 2)
    assert.equal(received[0].parse_mode, 'HTML')
    assert.equal(received[1].parse_mode, undefined)
    assert.equal(received[1].text, 'plain fallback')
    assert.equal(logs.length, 1)
    assert.equal(logs[0].level, 'warn')
  } finally {
    await mock.close()
  }
})

test('sendFormattedText serializes multi-chunk sends per chatId without interleaving', async () => {
  const events = []
  let seq = 0
  const mock = await startMockTelegramServer(async ({ body }) => {
    seq += 1
    const id = seq
    events.push({ chatId: body.chat_id, text: body.text })
    await new Promise((r) => setTimeout(r, 15))
    return { status: 200, json: { ok: true, result: { message_id: id } } }
  })

  const makeLong = (label) => Array.from({ length: 6 }, (_, i) => `${label}-${i}: ${'x'.repeat(60)}`).join('\n\n')

  try {
    await Promise.all([
      sendFormattedText(
        { token: '123456:FAKE', apiBase: mock.apiBase },
        { chatId: 'chatA', text: makeLong('FIRST'), maxLen: 150, chunkDelayMs: 5 },
      ),
      sendFormattedText(
        { token: '123456:FAKE', apiBase: mock.apiBase },
        { chatId: 'chatA', text: makeLong('SECOND'), maxLen: 150, chunkDelayMs: 5 },
      ),
    ])

    const firstIndices = events.map((e, i) => (e.text.includes('FIRST-') ? i : -1)).filter((i) => i >= 0)
    const secondIndices = events.map((e, i) => (e.text.includes('SECOND-') ? i : -1)).filter((i) => i >= 0)
    assert.ok(firstIndices.length >= 2)
    assert.ok(secondIndices.length >= 2)
    assert.ok(
      Math.max(...firstIndices) < Math.min(...secondIndices),
      `expected all FIRST chunks before SECOND chunks, got: ${JSON.stringify(events.map((e) => e.text.slice(0, 20)))}`,
    )

    // Different chatIds should not block each other
    const order = []
    await Promise.all([
      enqueueChatSend('slow-chat', async () => {
        order.push('slow-start')
        await new Promise((r) => setTimeout(r, 50))
        order.push('slow-end')
      }),
      enqueueChatSend('fast-chat', async () => {
        order.push('fast-done')
      }),
    ])
    assert.ok(order.indexOf('fast-done') < order.indexOf('slow-end'))
  } finally {
    await mock.close()
  }
})

test('service tracks and clears 409 conflictWarning in status()', async () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-tgbot-conflict-'))
  const service = createService({ homeDir: home })
  try {
    let st = await service.status()
    assert.equal(st.conflictWarning, null)
    assert.deepEqual(st.conflictWarnings, [])

    service.setConflictWarning('telegram:12345', 'Conflict: terminated by other getUpdates request')
    st = await service.status()
    assert.equal(st.conflictWarning.botId, 'telegram:12345')
    assert.ok(st.conflictWarning.message.includes('Conflict'))
    assert.equal(st.conflictWarnings.length, 1)

    service.clearConflictWarning('telegram:12345')
    st = await service.status()
    assert.equal(st.conflictWarning, null)
    assert.deepEqual(st.conflictWarnings, [])
  } finally {
    await service.dispose()
    rmSync(home, { recursive: true, force: true })
  }
})
