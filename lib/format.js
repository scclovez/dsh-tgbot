/**
 * Smart Markdown splitting and Markdown -> Telegram HTML rendering.
 * Never converts long messages into file attachments.
 */

const TELEGRAM_HARD_LIMIT = 4096
const DEFAULT_MAX_LEN = 3800

export function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

function matchFenceOpen(line) {
  const m = String(line).match(/^[ \t]{0,3}(`{3,}|~{3,})(.*)$/)
  if (!m) return null
  const marker = m[1]
  const info = m[2] || ''
  const char = marker[0]
  if (char === '`' && info.includes('`')) return null
  const lang = info.trim().split(/\s+/, 1)[0] || ''
  return {
    char,
    len: marker.length,
    marker,
    lang,
    openLine: `${marker}${lang}`,
    closeLine: marker,
  }
}

function isFenceClose(line, fence) {
  if (!fence) return false
  const escaped = fence.char === '`' ? '`' : '~'
  const re = new RegExp(`^[ \\t]{0,3}${escaped}{${fence.len},}[ \\t]*$`)
  return re.test(String(line))
}

function chunkHasContent(lines, startedInFence) {
  if (lines.length === 0) return false
  if (!startedInFence) return lines.some((l) => l.trim().length > 0)
  // Ignore opener + closer only chunks
  const inner = lines.slice(1)
  return inner.some((l) => l.trim().length > 0)
}

function stripTrailingEmpty(lines) {
  while (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop()
  }
  return lines
}

/**
 * Split long Markdown text into Telegram-safe chunks.
 * - Prefers blank lines (paragraph boundaries) -> line breaks -> spaces -> hard cut
 * - Auto-closes and reopens fenced code blocks across chunk boundaries
 * - Adds `[i/N]\n` prefix when split into multiple chunks
 */
export function smartSplitMarkdown(text, maxLen = DEFAULT_MAX_LEN) {
  const normalized = String(text ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  if (normalized.length === 0) return []
  const limit = Math.max(32, Math.min(TELEGRAM_HARD_LIMIT, Number(maxLen) || DEFAULT_MAX_LEN))
  if (normalized.length <= limit) return [normalized]

  // Reserve room for `[i/N]\n` prefix so final chunks stay <= limit
  const bodyLimit = Math.max(16, limit - 12)
  const queue = normalized.split('\n')
  const rawChunks = []

  let curLines = []
  let curLen = 0
  let curStartedInFence = false
  let fence = null

  const joinLen = (lines) => (lines.length === 0 ? 0 : lines.reduce((s, l) => s + l.length, 0) + (lines.length - 1))

  const closeReserveFor = (f) => (f ? 1 + f.closeLine.length : 0)

  const emitChunk = (lines, activeFence) => {
    const out = lines.slice()
    if (activeFence) {
      out.push(activeFence.closeLine)
    } else {
      stripTrailingEmpty(out)
    }
    if (chunkHasContent(out, curStartedInFence)) {
      rawChunks.push(out.join('\n'))
    }
    curLines = []
    curLen = 0
    if (activeFence) {
      curLines.push(activeFence.openLine)
      curLen = activeFence.openLine.length
      curStartedInFence = true
    } else {
      curStartedInFence = false
    }
  }

  const findLastSafeBlankBreak = () => {
    // Track fence state across curLines to ensure blank line is outside a fence
    let f = curStartedInFence ? fence : null
    // If curStartedInFence is true, curLines[0] is the synthetic openLine
    let startIdx = 0
    if (curStartedInFence && curLines.length > 0) {
      f = matchFenceOpen(curLines[0])
      startIdx = 1
    } else {
      f = null
    }
    let lastBlank = -1
    let runningLen = startIdx === 1 ? curLines[0].length : 0
    for (let i = startIdx; i < curLines.length; i++) {
      const l = curLines[i]
      if (!f) {
        if (l.trim() === '' && i > 0) {
          const beforeLen = joinLen(stripTrailingEmpty(curLines.slice(0, i)))
          if (beforeLen >= Math.floor(bodyLimit * 0.35)) {
            lastBlank = i
          }
        }
        const opened = matchFenceOpen(l)
        if (opened) f = opened
      } else if (isFenceClose(l, f)) {
        f = null
      }
      runningLen += (i === 0 ? 0 : 1) + l.length
    }
    void runningLen
    return lastBlank
  }

  const recomputeFenceFor = (lines) => {
    let f = null
    for (const l of lines) {
      if (!f) {
        const opened = matchFenceOpen(l)
        if (opened) f = opened
      } else if (isFenceClose(l, f)) {
        f = null
      }
    }
    return f
  }

  while (queue.length > 0) {
    const line = queue.shift()
    const sep = curLines.length > 0 ? 1 : 0
    const lineFenceBefore = fence
    let nextFence = fence
    if (!fence) {
      const opened = matchFenceOpen(line)
      if (opened) nextFence = opened
    } else if (isFenceClose(line, fence)) {
      nextFence = null
    }

    const projectedLen = curLen + sep + line.length + closeReserveFor(nextFence)
    if (projectedLen <= bodyLimit) {
      curLines.push(line)
      curLen += sep + line.length
      fence = nextFence
      continue
    }

    // Current line does not fit in curLines.
    const hasRealContent = chunkHasContent(curLines, curStartedInFence)
    if (hasRealContent) {
      // Priority 1: Split at last blank line outside a fence (if reasonable size)
      if (lineFenceBefore !== null || curLines.some((l) => l.trim() === '')) {
        const blankIdx = findLastSafeBlankBreak()
        if (blankIdx > 0) {
          const head = curLines.slice(0, blankIdx)
          const tail = curLines.slice(blankIdx + 1)
          const tailFence = recomputeFenceFor(tail)
          const headNonEmpty = stripTrailingEmpty(head.slice())
          if (chunkHasContent(headNonEmpty, curStartedInFence)) {
            rawChunks.push(headNonEmpty.join('\n'))
          }
          // Re-queue tail + current line so they are cleanly placed next
          queue.unshift(line)
          for (let i = tail.length - 1; i >= 0; i--) {
            queue.unshift(tail[i])
          }
          curLines = []
          curLen = 0
          curStartedInFence = false
          fence = null
          void tailFence
          continue
        }
      }

      // Priority 2: Split at current line boundary
      // Put the line back and emit current chunk (closing fence if inside one)
      queue.unshift(line)
      emitChunk(curLines, lineFenceBefore)
      fence = lineFenceBefore
      continue
    }

    // Single line itself exceeds bodyLimit: split by space, then hard cut.
    const reserve = closeReserveFor(nextFence) + sep
    const avail = Math.max(8, bodyLimit - curLen - reserve)

    if (line.length <= avail) {
      curLines.push(line)
      curLen += sep + line.length
      fence = nextFence
      continue
    }

    // Priority 3: Space boundary; Priority 4: hard cut
    let cut = line.lastIndexOf(' ', avail)
    if (cut < Math.floor(avail * 0.4)) cut = avail
    const piece = line.slice(0, cut).trimEnd()
    const rest = line.slice(cut).replace(/^ +/, '')
    const effectivePiece = piece.length > 0 ? piece : line.slice(0, avail)
    const effectiveRest = piece.length > 0 ? rest : line.slice(avail)

    curLines.push(effectivePiece)
    curLen += sep + effectivePiece.length
    if (effectiveRest.length > 0) {
      queue.unshift(effectiveRest)
    }
    // Emit immediately with closing fence if currently inside a fence
    const activeForEmit = fence
    emitChunk(curLines, activeForEmit)
    fence = activeForEmit
  }

  // Flush remaining
  if (chunkHasContent(curLines, curStartedInFence)) {
    const out = curLines.slice()
    if (fence) out.push(fence.closeLine)
    else stripTrailingEmpty(out)
    if (chunkHasContent(out, curStartedInFence)) {
      rawChunks.push(out.join('\n'))
    }
  }

  if (rawChunks.length <= 1) {
    return rawChunks.length === 1 ? rawChunks : [normalized]
  }

  const total = rawChunks.length
  return rawChunks.map((chunk, i) => `[${i + 1}/${total}]\n${chunk}`)
}

function formatInlineStyles(text) {
  let out = String(text ?? '')
  // Bold: **text** and __text__
  out = out.replace(/\*\*([^\n*](?:.*?[^\n*])?)\*\*/g, '<b>$1</b>')
  out = out.replace(/(?<![A-Za-z0-9_])__([^\n_](?:.*?[^\n_])?)__(?![A-Za-z0-9_])/g, '<b>$1</b>')
  // Strikethrough: ~~text~~
  out = out.replace(/~~([^\n~](?:.*?[^\n~])?)~~/g, '<s>$1</s>')
  // Italic: *text* and _text_ (avoid bullet lists and snake_case)
  out = out.replace(/(?<!\*)\*(?!\s)([^\n*]+?)(?<!\s)\*(?!\*)/g, '<i>$1</i>')
  out = out.replace(/(?<![A-Za-z0-9_])_([^\s_](?:[^\n]*?[^\s_])?)_(?![A-Za-z0-9_])/g, '<i>$1</i>')
  return out
}

/**
 * Convert common Markdown subset to Telegram-compatible HTML.
 */
export function markdownToTelegramHtml(md) {
  const src = String(md ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  if (!src) return ''

  const codeBlocks = []
  const inlineCodes = []
  const links = []

  const cbToken = (i) => `\uE000CB${i}\uE001`
  const icToken = (i) => `\uE000IC${i}\uE001`
  const lkToken = (i) => `\uE000LK${i}\uE001`

  // Step 1: Extract fenced code blocks line-by-line
  const lines = src.split('\n')
  const withoutFences = []
  let activeFence = null
  let buf = []
  for (const line of lines) {
    if (!activeFence) {
      const opened = matchFenceOpen(line)
      if (opened) {
        activeFence = opened
        buf = []
      } else {
        withoutFences.push(line)
      }
    } else if (isFenceClose(line, activeFence)) {
      const safeLang = /^[A-Za-z0-9_+#.-]+$/.test(activeFence.lang) ? activeFence.lang : ''
      const code = escapeHtml(buf.join('\n'))
      const html = safeLang
        ? `<pre><code class="language-${escapeHtml(safeLang)}">${code}</code></pre>`
        : `<pre><code>${code}</code></pre>`
      const idx = codeBlocks.length
      codeBlocks.push(html)
      withoutFences.push(cbToken(idx))
      activeFence = null
      buf = []
    } else {
      buf.push(line)
    }
  }
  if (activeFence) {
    // Unclosed fence: still close safely so HTML tags stay balanced
    const safeLang = /^[A-Za-z0-9_+#.-]+$/.test(activeFence.lang) ? activeFence.lang : ''
    const code = escapeHtml(buf.join('\n'))
    const html = safeLang
      ? `<pre><code class="language-${escapeHtml(safeLang)}">${code}</code></pre>`
      : `<pre><code>${code}</code></pre>`
    const idx = codeBlocks.length
    codeBlocks.push(html)
    withoutFences.push(cbToken(idx))
  }

  let text = withoutFences.join('\n')

  // Step 2: Extract inline code (double backtick first, then single)
  text = text.replace(/``([^\n]+?)``/g, (_m, code) => {
    const idx = inlineCodes.length
    inlineCodes.push(`<code>${escapeHtml(code.trim())}</code>`)
    return icToken(idx)
  })
  text = text.replace(/`([^`\n]+?)`/g, (_m, code) => {
    const idx = inlineCodes.length
    inlineCodes.push(`<code>${escapeHtml(code)}</code>`)
    return icToken(idx)
  })

  // Step 3: Escape HTML in all remaining plain text
  text = escapeHtml(text)

  // Step 4: Extract Markdown links [label](https://...) so URL chars are never mangled
  text = text.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (full, rawLabel, rawUrl) => {
    const unescapedUrl = rawUrl.replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>')
    if (!/^https?:\/\//i.test(unescapedUrl)) return full
    const safeHref = escapeHtml(unescapedUrl).replaceAll('"', '&quot;')
    const labelHtml = formatInlineStyles(rawLabel)
    const idx = links.length
    links.push(`<a href="${safeHref}">${labelHtml}</a>`)
    return lkToken(idx)
  })

  // Step 5: Block-level headings and blockquotes
  const blockLines = text.split('\n')
  const outLines = []
  let quoteBuf = []
  const flushQuote = () => {
    if (quoteBuf.length === 0) return
    outLines.push(`<blockquote>${quoteBuf.join('\n')}</blockquote>`)
    quoteBuf = []
  }

  for (const line of blockLines) {
    const qm = line.match(/^&gt;(?: ?(.*))$/)
    if (qm) {
      quoteBuf.push(formatInlineStyles(qm[1] ?? ''))
      continue
    }
    flushQuote()
    const hm = line.match(/^#{1,6}\s+(.+)$/)
    if (hm) {
      outLines.push(`<b>${formatInlineStyles(hm[1])}</b>`)
      continue
    }
    // Step 6: Inline styles on ordinary lines
    outLines.push(formatInlineStyles(line))
  }
  flushQuote()

  text = outLines.join('\n')

  // Step 7: Restore links, inline code, and fenced code blocks
  text = text.replace(/\uE000LK(\d+)\uE001/g, (_m, i) => links[Number(i)] ?? '')
  text = text.replace(/\uE000IC(\d+)\uE001/g, (_m, i) => inlineCodes[Number(i)] ?? '')
  text = text.replace(/\uE000CB(\d+)\uE001/g, (_m, i) => codeBlocks[Number(i)] ?? '')

  return text
}

/**
 * Split Markdown into top-level paragraphs (blank-line separated) without
 * breaking inside fenced code blocks. Blank lines inside a fence are content.
 */
export function splitParagraphs(text) {
  const normalized = String(text ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  if (!normalized.trim()) return []
  const lines = normalized.split('\n')
  const paragraphs = []
  let buf = []
  let fence = null
  const flush = () => {
    stripTrailingEmpty(buf)
    const joined = buf.join('\n')
    if (joined.trim()) paragraphs.push(joined)
    buf = []
  }
  for (const line of lines) {
    if (!fence) {
      if (line.trim() === '') {
        flush()
        continue
      }
      const opened = matchFenceOpen(line)
      if (opened) fence = opened
      buf.push(line)
    } else {
      buf.push(line)
      if (isFenceClose(line, fence)) fence = null
    }
  }
  flush()
  return paragraphs
}

const NUMBER_PREFIX_LEN = 12

/**
 * Build the raw message chunks that are actually published:
 * - one Telegram message per paragraph (blank-line separated, fence-aware)
 * - any paragraph longer than the limit falls back to smartSplitMarkdown
 * - multi-message output carries a global `[i/N]\n` prefix on every chunk
 */
function splitIntoMessageChunks(input, limit) {
  const normalized = String(input ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const bodyLimit = Math.max(16, limit - NUMBER_PREFIX_LEN)
  const chunks = []
  for (const paragraph of splitParagraphs(normalized)) {
    const trimmed = paragraph.trim()
    if (!trimmed) continue
    if (trimmed.length <= bodyLimit) {
      chunks.push(trimmed)
      continue
    }
    for (const part of smartSplitMarkdown(trimmed, limit)) {
      const body = part.replace(/^\[\d+\/\d+\]\n/, '').trim()
      if (body) chunks.push(body)
    }
  }
  if (chunks.length <= 1) return chunks
  const total = chunks.length
  return chunks.map((chunk, i) => `[${i + 1}/${total}]\n${chunk}`)
}

/**
 * Split Markdown and render each chunk to Telegram HTML, ensuring final HTML
 * stays within Telegram's 4096-character limit whenever possible.
 *
 * Multi-paragraph replies are always split into separate messages at paragraph
 * boundaries (outside code fences), so a long answer never arrives as one wall
 * of text; single-paragraph text is only split when it exceeds the limit.
 */
export function formatTelegramMessages(text, maxLen = DEFAULT_MAX_LEN) {
  const input = String(text ?? '')
  if (!input.trim()) return []
  let limit = Math.max(32, Math.min(DEFAULT_MAX_LEN, Number(maxLen) || DEFAULT_MAX_LEN))
  let items = []
  for (let attempt = 0; attempt < 5; attempt++) {
    const chunks = splitIntoMessageChunks(input, limit)
    items = chunks.map((raw) => ({ raw, html: markdownToTelegramHtml(raw) }))
    if (items.every((item) => item.html.length <= TELEGRAM_HARD_LIMIT)) {
      return items
    }
    limit = Math.max(400, Math.floor(limit * 0.65))
  }
  return items.map((item) => ({
    raw: item.raw,
    html: item.html.length <= TELEGRAM_HARD_LIMIT ? item.html : null,
  }))
}
