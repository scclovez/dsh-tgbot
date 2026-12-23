import test from 'node:test'
import assert from 'node:assert/strict'
import {
  escapeHtml,
  formatTelegramMessages,
  markdownToTelegramHtml,
  smartSplitMarkdown,
} from '../lib/format.js'

test('escapeHtml escapes &, <, and >', () => {
  assert.equal(escapeHtml('a < b & c > d'), 'a &lt; b &amp; c &gt; d')
})

test('smartSplitMarkdown returns single chunk without prefix when short', () => {
  const input = 'Hello world\n\nSecond paragraph.'
  const chunks = smartSplitMarkdown(input, 3800)
  assert.deepEqual(chunks, [input])
  assert.ok(!chunks[0].startsWith('[1/1]'))
})

test('smartSplitMarkdown returns empty array for empty text', () => {
  assert.deepEqual(smartSplitMarkdown('', 3800), [])
})

test('smartSplitMarkdown splits multi-paragraph text at paragraph boundaries with [i/N]', () => {
  const para = (i) => `Paragraph ${i}: ` + 'word '.repeat(55).trim()
  const input = Array.from({ length: 12 }, (_, i) => para(i + 1)).join('\n\n')
  const chunks = smartSplitMarkdown(input, 600)
  assert.ok(chunks.length >= 4)
  chunks.forEach((chunk, idx) => {
    assert.ok(chunk.startsWith(`[${idx + 1}/${chunks.length}]\n`), `missing prefix on chunk ${idx + 1}`)
    assert.ok(chunk.length <= 600, `chunk ${idx + 1} length ${chunk.length} > 600`)
  })
})

test('smartSplitMarkdown auto-closes and reopens fenced code blocks across chunks', () => {
  const codeLines = Array.from({ length: 40 }, (_, i) => `print("line ${i} value=${'x'.repeat(18)}")`)
  const input = ['Intro text.', '', '```python', ...codeLines, '```', '', 'Outro text.'].join('\n')
  const chunks = smartSplitMarkdown(input, 450)
  assert.ok(chunks.length >= 3)
  for (let i = 0; i < chunks.length; i++) {
    const body = chunks[i].replace(/^\[\d+\/\d+\]\n/, '')
    const fenceCount = (body.match(/^```/gm) || []).length
    assert.equal(fenceCount % 2, 0, `unbalanced code fences in chunk ${i + 1}:\n${body}`)
    assert.ok(chunks[i].length <= 450, `chunk ${i + 1} exceeded maxLen`)
  }
  assert.ok(chunks.some((c) => c.includes('```python\nprint("line ')), 'reopened fence should preserve language')
})

test('smartSplitMarkdown supports ~~~ fences and keeps short code blocks intact', () => {
  const shortBlock = ['Before', '~~~bash', 'echo ok', 'echo done', '~~~', 'After'].join('\n')
  const chunks = smartSplitMarkdown(shortBlock, 3800)
  assert.equal(chunks.length, 1)
  assert.equal(chunks[0], shortBlock)

  const longTilde = ['~~~js', ...Array.from({ length: 30 }, (_, i) => `const v${i} = "${'a'.repeat(20)}"`), '~~~'].join('\n')
  const split = smartSplitMarkdown(longTilde, 300)
  assert.ok(split.length >= 3)
  for (const c of split) {
    const body = c.replace(/^\[\d+\/\d+\]\n/, '')
    const count = (body.match(/^~~~/gm) || []).length
    assert.equal(count % 2, 0, `unbalanced ~~~ fences:\n${body}`)
    assert.ok(c.length <= 300)
  }
  assert.ok(split[1].includes('~~~js\n'))
})

test('smartSplitMarkdown hard-cuts super-long single line without spaces safely', () => {
  const longLine = 'A'.repeat(1200)
  const chunks = smartSplitMarkdown(longLine, 250)
  assert.ok(chunks.length >= 5)
  const reconstructed = chunks.map((c) => c.replace(/^\[\d+\/\d+\]\n/, '')).join('')
  assert.equal(reconstructed, longLine)
  for (const c of chunks) assert.ok(c.length <= 250)
})

test('markdownToTelegramHtml renders common Markdown subset safely', () => {
  const md = [
    '# Title Here',
    '',
    'Text with **bold**, __also bold__, *italic*, _also italic_, ~~strike~~, and snake_case_name.',
    'Inline `<script>&alert(1)</script>` and raw <tag> & ampersand.',
    'Link [docs](https://example.com/a_b?x=1&y=2) and bad [xss](javascript:alert(1)).',
    '> Quote line 1',
    '> Quote line 2',
    '',
    '```python',
    'if a < b and c > 0:',
    '    print("**not bold**")',
    '```',
    '',
    '```',
    'plain <code&>',
    '```',
  ].join('\n')

  const html = markdownToTelegramHtml(md)
  assert.ok(html.includes('<b>Title Here</b>'))
  assert.ok(html.includes('<b>bold</b>'))
  assert.ok(html.includes('<b>also bold</b>'))
  assert.ok(html.includes('<i>italic</i>'))
  assert.ok(html.includes('<i>also italic</i>'))
  assert.ok(html.includes('<s>strike</s>'))
  assert.ok(html.includes('snake_case_name'))
  assert.ok(html.includes('<code>&lt;script&gt;&amp;alert(1)&lt;/script&gt;</code>'))
  assert.ok(html.includes('&lt;tag&gt; &amp; ampersand.'))
  assert.ok(html.includes('<a href="https://example.com/a_b?x=1&amp;y=2">docs</a>'))
  assert.ok(!html.includes('href="javascript:'))
  assert.ok(html.includes('<blockquote>Quote line 1\nQuote line 2</blockquote>'))
  assert.ok(html.includes('<pre><code class="language-python">if a &lt; b and c &gt; 0:\n    print("**not bold**")</code></pre>'))
  assert.ok(html.includes('<pre><code>plain &lt;code&amp;&gt;</code></pre>'))
})

test('formatTelegramMessages sends multi-paragraph replies as separate messages without numbering', () => {
  const input = '第一段。\n\n第二段内容稍长一点。\n\n第三段。'
  const items = formatTelegramMessages(input, 3800)
  assert.equal(items.length, 3)
  items.forEach((item) => {
    assert.ok(!/^\[\d+\/\d+\]\n/.test(item.raw), 'chunks must not carry a [i/N] prefix')
    assert.ok(item.html && item.html.length <= 4096)
  })
  assert.equal(items[0].raw, '第一段。')
  assert.equal(items[1].raw, '第二段内容稍长一点。')
  assert.equal(items[2].raw, '第三段。')
})

test('formatTelegramMessages keeps single-paragraph short text as one message without prefix', () => {
  const items = formatTelegramMessages('只有一段话。', 3800)
  assert.equal(items.length, 1)
  assert.equal(items[0].raw, '只有一段话。')
  assert.ok(!items[0].raw.startsWith('[1/1]'))
})

test('formatTelegramMessages does not split blank lines inside fenced code blocks', () => {
  const code = '```js\nconst a = 1\n\nconst b = 2\n```'
  const input = `开头段落\n\n${code}\n\n结尾段落`
  const items = formatTelegramMessages(input, 3800)
  assert.equal(items.length, 3)
  assert.ok(items[1].raw.includes(code), 'code block with blank line must stay in one message')
})

test('formatTelegramMessages splits an overlong paragraph without numbering', () => {
  const longPara = Array.from({ length: 120 }, (_, i) => `第${i + 1}句内容`).join('')
  const input = `短开头\n\n${longPara}`
  const items = formatTelegramMessages(input, 400)
  assert.ok(items.length >= 2)
  items.forEach((item) => {
    assert.ok(!/^\[\d+\/\d+\]\n/.test(item.raw), 'chunks must not carry a [i/N] prefix')
    assert.ok(item.raw.length <= 400)
  })
  assert.equal(items[0].raw, '短开头')
  assert.equal(items.slice(1).map((item) => item.raw).join(''), longPara)
})

test('formatTelegramMessages shrinks chunk limit when HTML escaping expands length', () => {
  const heavy = '<>&'.repeat(1200) // 3600 raw chars -> ~16800 HTML chars
  const items = formatTelegramMessages(heavy, 3800)
  assert.ok(items.length >= 5)
  for (const item of items) {
    assert.ok(item.html !== null && item.html.length <= 4096, `HTML length ${item.html?.length} exceeded 4096`)
  }
})
