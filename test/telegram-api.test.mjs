import test from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'
import { buildMultipartBody, extractAppIdFromToken, splitText, telegramCall } from '../lib/telegram-api.js'

test('splitText respects max length and newline boundaries', () => {
  const input = Array.from({ length: 120 }, (_, i) => `line-${i}-${'x'.repeat(60)}`).join('\n')
  const chunks = splitText(input, 1000)
  assert.ok(chunks.length > 4)
  for (const c of chunks) assert.ok(c.length <= 1000)
})

test('extractAppIdFromToken extracts numeric bot id prefix', () => {
  assert.equal(extractAppIdFromToken('123456789:AAFakeSecret'), '123456789')
  assert.equal(extractAppIdFromToken('invalid'), '')
  assert.equal(extractAppIdFromToken('abc:123'), '')
})

test('buildMultipartBody formats fields and binary file parts', () => {
  const built = buildMultipartBody(
    { chat_id: '9141412288', caption: 'hello' },
    [{ field: 'document', filename: 'report.md', contentType: 'text/markdown', data: Buffer.from('# hi') }],
  )
  const text = built.body.toString('utf8')
  assert.ok(built.contentType.startsWith('multipart/form-data; boundary='))
  assert.ok(text.includes('name="chat_id"'))
  assert.ok(text.includes('9141412288'))
  assert.ok(text.includes('filename="report.md"'))
  assert.ok(text.includes('# hi'))
})

test('telegramCall tunnels HTTPS requests through HTTP proxy instead of dialing directly', async () => {
  let seenConnect = ''
  const mockProxy = net.createServer((sock) => {
    sock.once('data', (chunk) => {
      seenConnect = chunk.toString('ascii').split('\r\n', 1)[0]
      sock.end('HTTP/1.1 502 Bad Gateway\r\n\r\n')
    })
  })
  await new Promise((r) => mockProxy.listen(0, '127.0.0.1', r))
  const port = mockProxy.address().port
  try {
    await assert.rejects(
      () => telegramCall({
        token: '0:invalid',
        method: 'getMe',
        apiBase: 'https://api.telegram.org',
        proxyUrl: `http://127.0.0.1:${port}`,
        timeoutMs: 3000,
      }),
      /502/,
    )
    assert.equal(seenConnect, 'CONNECT api.telegram.org:443 HTTP/1.1')
  } finally {
    await new Promise((r) => mockProxy.close(r))
  }
})
