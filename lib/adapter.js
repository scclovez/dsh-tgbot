/**
 * Satori adapter for Telegram Bot API long polling.
 * Exposes inbound attachments via bot-local /media/:id for DSHU Vision/File tools.
 */
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  Adapter,
  defineMode,
  ElementRegistry,
  h,
  normalize,
  PlatformError,
  toText,
} from '@deepseek-ai/cordis-plugin-im-core'
import {
  downloadTelegramFile,
  enqueueChatSend,
  getMe,
  getUpdates,
  sendChatAction,
  sendMedia,
  sendMessage,
  TelegramApiError,
} from './telegram-api.js'
import { formatTelegramMessages } from './format.js'
import { DEFAULT_MAX_TEXT_LENGTH, DEFAULT_POLL_TIMEOUT_SEC } from './options.js'

const MAX_MEDIA_CACHE = 512
const RETRY_BACKOFF_MS = [1000, 2000, 5000, 10_000, 30_000]
const CONFLICT_BACKOFF_MS = [15_000, 30_000]
// A reply quoting the same inbound message more than once inside this window is
// dropped: local models sometimes call im_reply several times for one message.
const REPLY_DEDUPE_WINDOW_MS = 5 * 60 * 1000
const BLOCK = Object.freeze({ kind: 'block' })

function isBlock(node) {
  return typeof node === 'object' && node !== null && node.kind === 'block'
}

function defaultFileName(kind, src, explicit) {
  if (explicit && String(explicit).trim()) return String(explicit).trim()
  try {
    const u = new URL(src)
    const last = u.pathname.split('/').filter(Boolean).pop()
    if (last) return decodeURIComponent(last)
  } catch { /* ignore */ }
  if (kind === 'image') return 'image.png'
  if (kind === 'video') return 'video.mp4'
  if (kind === 'audio') return 'audio.mp3'
  return 'file.bin'
}

function createTelegramTextMode(maxTextLength) {
  const media = (el, ctx) => {
    const attrs = el.attrs || {}
    const kind = el.type === 'img' ? 'image' : el.type === 'audio' ? 'audio' : el.type === 'video' ? 'video' : 'file'
    const name = el.type === 'img' ? attrs.alt : attrs.name
    return {
      kind: 'media',
      tag: el.type,
      ref: ctx.resource(kind, attrs.src, name ? { name } : undefined),
      name,
    }
  }

  const elements = new ElementRegistry()
    .register('text', (el) => el.attrs.content)
    .register('p', (el, ctx) => [BLOCK, ...ctx.render(el.children), BLOCK])
    .register('br', () => '\n')
    .register('code', (el, ctx) => ctx.render(el.children))
    .register('pre', (el, ctx) => [BLOCK, ...ctx.render(el.children), BLOCK])
    .register('img', (el, ctx) => media(el, ctx), { variants: ['inline'] })
    .register('audio', (el, ctx) => media(el, ctx))
    .register('video', (el, ctx) => media(el, ctx))
    .register('file', (el, ctx) => media(el, ctx))
    .fallback('a', (el) => {
      const label = toText(el.children).trim()
      const href = el.attrs.href
      if (!label || label === href) return href
      return href ? [...el.children, ` (${href})`] : el.children
    })

  return defineMode()({
    id: 'text',
    elements,
    limits: { 'limit.text.chars': maxTextLength },
    assemble(nodes) {
      const drafts = []
      let buffer = ''
      const flushText = () => {
        const cleaned = buffer.replace(/\n{3,}/g, '\n\n').trim()
        buffer = ''
        if (!cleaned) return
        const items = formatTelegramMessages(cleaned, Math.min(maxTextLength, 3800))
        items.forEach((item, idx) => {
          drafts.push({
            kind: 'text',
            text: item.raw,
            html: item.html,
            chunkIndex: idx,
            chunkTotal: items.length,
          })
        })
      }
      for (const node of nodes) {
        if (typeof node === 'string') {
          buffer += node
        } else if (isBlock(node)) {
          if (buffer && !buffer.endsWith('\n\n')) buffer += buffer.endsWith('\n') ? '\n' : '\n\n'
        } else {
          flushText()
          drafts.push({ kind: 'media', tag: node.tag, ref: node.ref, name: node.name })
        }
      }
      flushText()
      return drafts
    },
    serialize(prepared, ctx) {
      const { draft, resolved } = prepared
      if (draft.kind === 'text') {
        return {
          kind: 'text',
          chatId: ctx.target.chat.id,
          text: draft.text,
          html: draft.html,
          chunkIndex: draft.chunkIndex ?? 0,
          chunkTotal: draft.chunkTotal ?? 1,
        }
      }
      const entry = resolved.get(draft.ref)
      const meta = entry?.extra
      if (!meta) {
        throw new PlatformError('invalid', `Missing Telegram upload buffer for ${draft.ref.src}`, { published: 'no' })
      }
      return {
        kind: draft.tag,
        chatId: ctx.target.chat.id,
        data: meta.data,
        filename: meta.filename,
        contentType: meta.contentType,
      }
    },
  })
}

export class TelegramBot extends Adapter {
  static inject = ['satori']

  constructor(ctx, config) {
    super(ctx, config, { id: `telegram:${config.appId}`, platform: 'telegram' })
    this.selfId = String(config.appId)
    this.user = { id: this.selfId, isBot: true }
    this._service = config.service
    this._mediaMap = new Map()
    this._recentReplyTargets = new Map()
    this._offset = 0
    this._pollController = null
    this._pollTask = null
    this.modeOrder = ['text']
    this.modes = { text: createTelegramTextMode(config.maxTextLength ?? DEFAULT_MAX_TEXT_LENGTH) }

    this.defineInternalRoute('/media/:id', async (request) => {
      const fileId = this._mediaMap.get(request.params.id)
      if (!fileId) return new Response('Not found', { status: 404 })
      try {
        const downloaded = await downloadTelegramFile(this._apiOpts(request.signal), fileId)
        return new Response(new Uint8Array(downloaded.data), {
          status: 200,
          headers: { 'Content-Type': downloaded.contentType },
        })
      } catch (err) {
        return new Response(err?.message || String(err), { status: 502 })
      }
    })
  }

  _apiOpts(signal) {
    const opts = {
      apiBase: this.config.apiBase || '',
      proxyUrl: this.config.proxyUrl || '',
    }
    return {
      token: this.config.token,
      apiBase: this._service ? this._service.effectiveApiBase(opts) : (opts.apiBase || 'https://api.telegram.org'),
      proxyUrl: this._service ? this._service.effectiveProxyUrl(opts) : opts.proxyUrl,
      signal,
    }
  }

  _registerMedia(fileId) {
    if (!fileId) return ''
    const id = randomUUID()
    if (this._mediaMap.size >= MAX_MEDIA_CACHE) {
      const oldest = this._mediaMap.keys().next().value
      if (oldest !== undefined) this._mediaMap.delete(oldest)
    }
    this._mediaMap.set(id, String(fileId))
    return this.getInternalUrl(`/media/${id}`)
  }

  async connect() {
    // Guard against duplicate in-process polling on hot reload or repeated connect()
    if (this._pollController || this._pollTask) {
      this._pollController?.abort()
      this._pollController = null
      if (this._pollTask) {
        await this._pollTask.catch(() => undefined)
        this._pollTask = null
      }
    }
    if (this._service) {
      this._offset = this._service.readCursor(this.config.appId)
      if (typeof this._service.ensureRelayIfNeeded === 'function') {
        await this._service.ensureRelayIfNeeded().catch(() => undefined)
      }
    }
    try {
      const me = await getMe(this._apiOpts())
      this.user = {
        id: String(me.id),
        name: me.username || me.first_name || this.selfId,
        isBot: true,
      }
      this._service?.logs?.push(`[${this.id}] 已上线 @${me.username}`)
    } catch (err) {
      this._service?.logs?.push(`[${this.id}] getMe 暂未连通，继续重试轮询: ${err?.message || err}`, 'warn')
    }
    this.online()
    if (this.config.polling !== false) {
      this._pollController = new AbortController()
      this._pollTask = this._runPollLoop(this._pollController.signal)
    }
  }

  async disconnect() {
    this._pollController?.abort()
    this._pollController = null
    if (this._pollTask) {
      await this._pollTask.catch(() => undefined)
      this._pollTask = null
    }
    this._service?.clearConflictWarning?.(this.id)
  }

  resourceScope(target, kind) {
    return `${target.chat.id}:${kind}`
  }

  async upload(ref, _scope, ctx) {
    const fetched = await ctx.fetch(ref.src, ctx.signal)
    const data = Buffer.from(fetched.data)
    const filename = defaultFileName(ref.kind, ref.src, ref.meta?.name ?? fetched.name)
    return {
      key: `${ref.kind}:${filename}:${data.length}`,
      extra: { data, filename, contentType: fetched.contentType || 'application/octet-stream' },
    }
  }

  _recentReplyId(chatId, replyToMessageId) {
    if (replyToMessageId === undefined || replyToMessageId === null) return null
    const key = `${chatId}:${replyToMessageId}`
    const hit = this._recentReplyTargets.get(key)
    if (!hit) return null
    if (this.now() - hit.at > REPLY_DEDUPE_WINDOW_MS) {
      this._recentReplyTargets.delete(key)
      return null
    }
    return hit.messageId ?? null
  }

  _markRecentReply(chatId, replyToMessageId, messageId) {
    if (replyToMessageId === undefined || replyToMessageId === null) return
    this._recentReplyTargets.set(`${chatId}:${replyToMessageId}`, { at: this.now(), messageId })
    if (this._recentReplyTargets.size > 500) {
      const cutoff = this.now() - REPLY_DEDUPE_WINDOW_MS
      for (const [key, entry] of this._recentReplyTargets) {
        if (entry.at < cutoff) this._recentReplyTargets.delete(key)
      }
    }
  }

  async sendPayload(payload, target, ctx) {
    const opts = this._apiOpts(ctx.options.signal)
    const chatId = payload.chatId ?? target.chat.id
    const replyToMessageId = target.referrer?.messageId
    const chunkIndex = payload.chunkIndex ?? 0
    if (payload.kind === 'text') {
      const suppressedFrom = ctx.previous?.find?.((part) => part?.suppressed === true)
      const duplicateOf = chunkIndex === 0
        ? this._recentReplyId(chatId, replyToMessageId)
        : suppressedFrom?.id
      if (duplicateOf !== null && duplicateOf !== undefined) {
        this._service?.logs?.push(
          `[${this.id}] 跳过对同一条消息的重复回复（已有消息 ${duplicateOf}）`,
          'warn',
        )
        return {
          id: String(duplicateOf),
          kind: 'text',
          time: this.now(),
          referrer: { messageId: duplicateOf },
          suppressed: true,
        }
      }
    }
    const chunkDelayMs = Math.max(0, Number(this.config.chunkDelayMs ?? 200))
    const sent = await enqueueChatSend(chatId, async () => {
      if (payload.kind === 'text') {
        if (chunkIndex > 0 && chunkDelayMs > 0) {
          await sleep(chunkDelayMs, undefined, { signal: ctx.options.signal })
        }
        return sendMessage(opts, {
          chatId,
          text: payload.html ?? payload.text,
          fallbackText: payload.text,
          parseMode: payload.html ? 'HTML' : undefined,
          replyToMessageId: chunkIndex > 0 ? undefined : replyToMessageId,
          onLog: (m, l) => this._service?.logs?.push(m, l),
        })
      }
      if (payload.kind === 'img') {
        return sendMedia(opts, { method: 'sendPhoto', field: 'photo', chatId, data: payload.data, filename: payload.filename, contentType: payload.contentType, replyToMessageId })
      }
      if (payload.kind === 'video') {
        return sendMedia(opts, { method: 'sendVideo', field: 'video', chatId, data: payload.data, filename: payload.filename, contentType: payload.contentType, replyToMessageId })
      }
      if (payload.kind === 'audio') {
        return sendMedia(opts, { method: 'sendAudio', field: 'audio', chatId, data: payload.data, filename: payload.filename, contentType: payload.contentType, replyToMessageId })
      }
      return sendMedia(opts, { method: 'sendDocument', field: 'document', chatId, data: payload.data, filename: payload.filename, contentType: payload.contentType, replyToMessageId })
    })
    if (payload.kind === 'text' && chunkIndex === 0) {
      this._markRecentReply(chatId, replyToMessageId, sent?.message_id)
    }
    return {
      id: String(sent?.message_id ?? randomUUID()),
      kind: payload.kind === 'img' ? 'image' : payload.kind,
      time: sent?.date ? sent.date * 1000 : this.now(),
      referrer: { messageId: sent?.message_id },
    }
  }

  classify(error) {
    if (error instanceof PlatformError) return error
    if (error instanceof TelegramApiError) {
      if (error.status === 401 || error.status === 403) {
        return new PlatformError('fatal', error.message, { published: 'no', cause: error })
      }
      if (error.status === 429) {
        return new PlatformError('rate-limit', error.message, { published: 'no', cause: error })
      }
      if (error.status >= 500) {
        return new PlatformError('retryable', error.message, { published: 'unknown', cause: error })
      }
      return new PlatformError('invalid', error.message, { published: 'no', cause: error })
    }
    return new PlatformError('retryable', error?.message || String(error), { published: 'unknown', cause: error })
  }

  async handleUpdate(update) {
    const updId = Number(update?.update_id ?? 0)
    if (updId >= this._offset) {
      this._offset = updId + 1
      this._service?.writeCursor(this.config.appId, this._offset)
    }
    const msg = update?.message
    if (!msg || !msg.chat) return

    const chatId = String(msg.chat.id)
    const fromId = msg.from ? String(msg.from.id) : chatId
    const senderName = msg.from
      ? [msg.from.first_name, msg.from.last_name].filter(Boolean).join(' ') || msg.from.username || fromId
      : fromId
    const nodes = []
    const text = msg.text || msg.caption || ''
    if (text) nodes.push(h.text(text))

    if (Array.isArray(msg.photo) && msg.photo.length > 0) {
      const largest = msg.photo[msg.photo.length - 1]
      const src = this._registerMedia(largest.file_id)
      if (src) nodes.push(h('img', { src }))
    }
    if (msg.document?.file_id) {
      const src = this._registerMedia(msg.document.file_id)
      if (src) nodes.push(h('file', { src, ...(msg.document.file_name ? { name: msg.document.file_name } : {}) }))
    }
    if (msg.voice?.file_id) {
      const src = this._registerMedia(msg.voice.file_id)
      if (src) nodes.push(h('audio', { src }))
    }
    if (msg.audio?.file_id) {
      const src = this._registerMedia(msg.audio.file_id)
      if (src) nodes.push(h('audio', { src, ...(msg.audio.file_name ? { name: msg.audio.file_name } : {}) }))
    }
    if (msg.video?.file_id) {
      const src = this._registerMedia(msg.video.file_id)
      if (src) nodes.push(h('video', { src, ...(msg.video.file_name ? { name: msg.video.file_name } : {}) }))
    }

    if (nodes.length === 0) return

    if (this.config.sendTyping !== false) {
      void sendChatAction(this._apiOpts(), { chatId, action: 'typing' }).catch(() => undefined)
    }

    const quoteMsg = msg.reply_to_message
    const quoteText = quoteMsg ? (quoteMsg.text || quoteMsg.caption || '') : ''
    const quote = quoteMsg && quoteText
      ? { id: String(quoteMsg.message_id), content: normalize([h.text(quoteText)]) }
      : undefined

    const time = typeof msg.date === 'number' && msg.date > 0 ? msg.date * 1000 : this.now()
    const inbound = {
      id: String(msg.message_id),
      chat: { id: chatId, type: msg.chat.type === 'private' ? 'direct' : 'group' },
      sender: { id: fromId, name: senderName, isBot: Boolean(msg.from?.is_bot) },
      content: normalize(nodes),
      mentions: { self: false, all: false, users: [] },
      time,
      referrer: { messageId: msg.message_id },
      ...(quote ? { quote } : {}),
      raw: msg,
    }
    const session = this.session({ type: 'message', id: String(msg.message_id), timestamp: time, message: inbound })
    await this.receive(session)
  }

  async _runPollLoop(signal) {
    let failures = 0
    let conflictFailures = 0
    while (!signal.aborted) {
      try {
        const timeoutSec = Number(this.config.pollTimeoutSec ?? DEFAULT_POLL_TIMEOUT_SEC)
        const updates = await getUpdates(this._apiOpts(signal), { offset: this._offset, timeoutSec })
        failures = 0
        conflictFailures = 0
        this._service?.clearConflictWarning?.(this.id)
        if (!this.isActive) this.online()
        for (const upd of updates || []) {
          if (signal.aborted) break
          await this.handleUpdate(upd)
        }
      } catch (err) {
        if (signal.aborted) break
        if (err instanceof TelegramApiError && err.status === 401) {
          this._service?.logs?.push(`[${this.id}] Bot Token 无效 (401)，已停止轮询`, 'error')
          this.offline(err)
          break
        }
        const isConflict =
          (err instanceof TelegramApiError && err.status === 409) ||
          /\bconflict\b/i.test(err?.message || '')
        if (isConflict) {
          conflictFailures += 1
          const waitMs = CONFLICT_BACKOFF_MS[Math.min(conflictFailures - 1, CONFLICT_BACKOFF_MS.length - 1)] ?? 30_000
          const msg = err?.description || err?.message || '409 Conflict'
          this._service?.setConflictWarning?.(this.id, msg)
          this._service?.logs?.push(
            `[${this.id}] 检测到 409 Conflict（可能另有实例在使用同一 Token 轮询）：${msg}；${waitMs}ms 后重试`,
            'error',
          )
          await sleep(waitMs, undefined, { signal }).catch(() => undefined)
          continue
        }
        failures += 1
        const waitMs = RETRY_BACKOFF_MS[Math.min(failures - 1, RETRY_BACKOFF_MS.length - 1)] ?? 30_000
        this._service?.logs?.push(`[${this.id}] getUpdates 失败: ${err?.message || err}；${waitMs}ms 后重试`, 'warn')
        await sleep(waitMs, undefined, { signal }).catch(() => undefined)
      }
    }
  }
}
