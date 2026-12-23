import test from 'node:test'
import assert from 'node:assert/strict'
import { buildMultipartBody, extractAppIdFromToken, splitText } from '../lib/telegram-api.js'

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
