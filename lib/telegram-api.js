/**
 * Zero-dependency Telegram Bot API client for Node.js >= 22.
 * Supports direct HTTPS, HTTP/HTTPS CONNECT proxies (including PureNodeTgRelay),
 * and SOCKS5 proxies without external packages.
 */
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import tls from 'node:tls'
import { randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { formatTelegramMessages } from './format.js'

export const DEFAULT_API_BASE = 'https://api.telegram.org'

export class TelegramApiError extends Error {
  constructor(message, { status, errorCode, description, retryAfterSec } = {}) {
    super(message)
    this.name = 'TelegramApiError'
    this.status = status
    this.errorCode = errorCode
    this.description = description
    this.retryAfterSec = retryAfterSec
  }
}

export function createChatSendQueue() {
  const queues = new Map()
  return function enqueue(chatId, fn) {
    const key = String(chatId ?? '')
    const prev = queues.get(key) || Promise.resolve()
    const run = prev.catch(() => undefined).then(() => fn())
    const tracked = run.catch(() => undefined)
    queues.set(key, tracked)
    tracked.finally(() => {
      if (queues.get(key) === tracked) queues.delete(key)
    })
    return run
  }
}

export const enqueueChatSend = createChatSendQueue()

export function splitText(text, maxLen = 4000) {
  const str = String(text ?? '')
  if (str.length <= maxLen) return [str]
  const chunks = []
  let rest = str
  while (rest.length > 0) {
    if (rest.length <= maxLen) {
      chunks.push(rest)
      break
    }
    let cut = rest.lastIndexOf('\n', maxLen)
    if (cut < Math.floor(maxLen * 0.4)) cut = rest.lastIndexOf(' ', maxLen)
    if (cut < Math.floor(maxLen * 0.4)) cut = maxLen
    chunks.push(rest.slice(0, cut).trimEnd())
    rest = rest.slice(cut).replace(/^\n+/, '')
  }
  return chunks.filter((c) => c.length > 0)
}

function readExact(socket, size, timeoutMs = 10_000) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let total = 0
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error('Socket read timeout'))
    }, timeoutMs)
    function cleanup() {
      clearTimeout(timer)
      socket.off('data', onData)
      socket.off('error', onErr)
      socket.off('close', onClose)
    }
    function onData(buf) {
      chunks.push(buf)
      total += buf.length
      if (total >= size) {
        cleanup()
        const full = Buffer.concat(chunks)
        const head = full.subarray(0, size)
        const extra = full.subarray(size)
        if (extra.length > 0) socket.unshift(extra)
        resolve(head)
      }
    }
    function onErr(err) {
      cleanup()
      reject(err)
    }
    function onClose() {
      cleanup()
      reject(new Error('Socket closed unexpectedly'))
    }
    socket.on('data', onData)
    socket.on('error', onErr)
    socket.on('close', onClose)
  })
}

function readUntilDoubleCrlf(socket, timeoutMs = 10_000) {
  return new Promise((resolve, reject) => {
    let buf = Buffer.alloc(0)
    const marker = Buffer.from('\r\n\r\n')
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error('Header read timeout'))
    }, timeoutMs)
    function cleanup() {
      clearTimeout(timer)
      socket.off('data', onData)
      socket.off('error', onErr)
      socket.off('close', onClose)
    }
    function onData(chunk) {
      buf = Buffer.concat([buf, chunk])
      const idx = buf.indexOf(marker)
      if (idx !== -1) {
        cleanup()
        const header = buf.subarray(0, idx + 4)
        const extra = buf.subarray(idx + 4)
        if (extra.length > 0) socket.unshift(extra)
        resolve(header)
      }
      if (buf.length > 64 * 1024) {
        cleanup()
        reject(new Error('Proxy response header too large'))
      }
    }
    function onErr(err) {
      cleanup()
      reject(err)
    }
    function onClose() {
      cleanup()
      reject(new Error('Proxy closed connection'))
    }
    socket.on('data', onData)
    socket.on('error', onErr)
    socket.on('close', onClose)
  })
}

function connectSocket(host, port, { useTls = false, servername, rejectUnauthorized = true, timeoutMs = 12_000 } = {}) {
  return new Promise((resolve, reject) => {
    const opts = { host, port }
    const sock = useTls
      ? tls.connect({ ...opts, servername: servername || host, rejectUnauthorized })
      : net.connect(opts)
    const event = useTls ? 'secureConnect' : 'connect'
    const timer = setTimeout(() => {
      sock.destroy()
      reject(new Error(`Connect timeout to ${host}:${port}`))
    }, timeoutMs)
    sock.once(event, () => {
      clearTimeout(timer)
      resolve(sock)
    })
    sock.once('error', (err) => {
      clearTimeout(timer)
      sock.destroy()
      reject(err)
    })
  })
}

export async function openProxyTunnel(proxyUrl, targetHost, targetPort, timeoutMs = 12_000) {
  const parsed = new URL(proxyUrl)
  const scheme = parsed.protocol.replace(':', '').toLowerCase()
  const proxyHost = parsed.hostname
  const proxyPort = Number(parsed.port || (scheme === 'https' ? 443 : scheme.startsWith('socks') ? 1080 : 80))
  const username = parsed.username ? decodeURIComponent(parsed.username) : ''
  const password = parsed.password ? decodeURIComponent(parsed.password) : ''

  if (scheme === 'http' || scheme === 'https') {
    const sock = await connectSocket(proxyHost, proxyPort, {
      useTls: scheme === 'https',
      servername: proxyHost,
      timeoutMs,
    })
    try {
      const lines = [
        `CONNECT ${targetHost}:${targetPort} HTTP/1.1`,
        `Host: ${targetHost}:${targetPort}`,
      ]
      if (username) {
        const auth = Buffer.from(`${username}:${password}`, 'utf8').toString('base64')
        lines.push(`Proxy-Authorization: Basic ${auth}`)
      }
      sock.write(lines.join('\r\n') + '\r\n\r\n')
      const head = await readUntilDoubleCrlf(sock, timeoutMs)
      const statusLine = head.toString('ascii').split('\r\n', 1)[0]
      if (!/ 200\b/.test(statusLine)) {
        throw new Error(`HTTP proxy CONNECT rejected: ${statusLine}`)
      }
      return sock
    } catch (err) {
      sock.destroy()
      throw err
    }
  }

  if (scheme === 'socks5' || scheme === 'socks5h' || scheme === 'socks') {
    const sock = await connectSocket(proxyHost, proxyPort, { timeoutMs })
    try {
      sock.write(username ? Buffer.from([0x05, 0x02, 0x00, 0x02]) : Buffer.from([0x05, 0x01, 0x00]))
      const greeting = await readExact(sock, 2, timeoutMs)
      if (greeting[0] !== 0x05) throw new Error('SOCKS5 invalid version')
      if (greeting[1] === 0x02) {
        const uBuf = Buffer.from(username, 'utf8')
        const pBuf = Buffer.from(password, 'utf8')
        sock.write(Buffer.concat([Buffer.from([0x01, uBuf.length]), uBuf, Buffer.from([pBuf.length]), pBuf]))
        const authResp = await readExact(sock, 2, timeoutMs)
        if (authResp[1] !== 0x00) throw new Error('SOCKS5 auth failed')
      } else if (greeting[1] !== 0x00) {
        throw new Error(`SOCKS5 unsupported auth method: ${greeting[1]}`)
      }
      const hostBuf = Buffer.from(targetHost, 'ascii')
      const portBuf = Buffer.alloc(2)
      portBuf.writeUInt16BE(targetPort, 0)
      sock.write(Buffer.concat([Buffer.from([0x05, 0x01, 0x00, 0x03, hostBuf.length]), hostBuf, portBuf]))
      const respHead = await readExact(sock, 4, timeoutMs)
      if (respHead[1] !== 0x00) throw new Error(`SOCKS5 CONNECT failed (code=${respHead[1]})`)
      const atyp = respHead[3]
      if (atyp === 0x01) await readExact(sock, 6, timeoutMs)
      else if (atyp === 0x03) {
        const lenBuf = await readExact(sock, 1, timeoutMs)
        await readExact(sock, lenBuf[0] + 2, timeoutMs)
      } else if (atyp === 0x04) await readExact(sock, 18, timeoutMs)
      return sock
    } catch (err) {
      sock.destroy()
      throw err
    }
  }

  throw new Error(`Unsupported proxy scheme: ${scheme}`)
}

function wrapTlsSocket(rawSocket, servername, timeoutMs = 12_000, signal) {
  return new Promise((resolve, reject) => {
    const tlsSock = tls.connect({ socket: rawSocket, servername })
    let settled = false
    const cleanup = () => {
      clearTimeout(timer)
      if (signal) signal.removeEventListener('abort', onAbort)
    }
    const fail = (err) => {
      if (settled) return
      settled = true
      cleanup()
      tlsSock.destroy()
      rawSocket.destroy()
      reject(err)
    }
    const onAbort = () => fail(signal?.reason || new Error('Aborted'))
    const timer = setTimeout(() => fail(new Error(`TLS handshake timeout for ${servername}`)), timeoutMs)
    if (signal) {
      if (signal.aborted) { onAbort(); return }
      signal.addEventListener('abort', onAbort, { once: true })
    }
    tlsSock.once('secureConnect', () => {
      if (settled) return
      settled = true
      cleanup()
      resolve(tlsSock)
    })
    tlsSock.once('error', fail)
  })
}

async function rawRequest(urlStr, { method = 'GET', headers = {}, body, proxyUrl = '', timeoutMs = 30_000, signal } = {}) {
  const url = new URL(urlStr)
  const isHttps = url.protocol === 'https:'
  const port = Number(url.port || (isHttps ? 443 : 80))
  const path = `${url.pathname}${url.search}`
  const bodyBuf = body === undefined ? undefined : Buffer.isBuffer(body) ? body : Buffer.from(body)
  const connectTimeoutMs = Math.min(timeoutMs, 15_000)

  let connectedSocket = null
  let customAgent = null
  if (proxyUrl && proxyUrl.trim()) {
    const rawSock = await openProxyTunnel(proxyUrl.trim(), url.hostname, port, connectTimeoutMs)
    try {
      connectedSocket = isHttps
        ? await wrapTlsSocket(rawSock, url.hostname, connectTimeoutMs, signal)
        : rawSock
    } catch (err) {
      rawSock.destroy()
      throw err
    }
    // Pass an explicit Agent with createConnection so Node's http.request uses
    // the already-established TLS tunnel instead of opening a direct socket.
    customAgent = new http.Agent({ keepAlive: false })
    customAgent.createConnection = () => connectedSocket
  }

  const reqHeaders = { ...headers, Host: url.host }
  if (bodyBuf !== undefined && reqHeaders['Content-Length'] === undefined && reqHeaders['content-length'] === undefined) {
    reqHeaders['Content-Length'] = String(bodyBuf.length)
  }

  return new Promise((resolve, reject) => {
    let settled = false
    const done = (fn, val) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (signal && onAbort) signal.removeEventListener('abort', onAbort)
      if (customAgent) customAgent.destroy()
      fn(val)
    }

    const reqOpts = {
      method,
      hostname: url.hostname,
      port,
      path,
      headers: reqHeaders,
      agent: customAgent || false,
    }

    // Use http.request when tunneling over an already-connected TLS socket so
    // Node does not attempt double TLS or ignore createConnection.
    const mod = connectedSocket ? http : (isHttps ? https : http)
    const req = mod.request(reqOpts, (res) => {
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => {
        done(resolve, {
          status: res.statusCode || 0,
          headers: res.headers,
          body: Buffer.concat(chunks),
        })
      })
      res.on('error', (err) => {
        if (connectedSocket) connectedSocket.destroy()
        done(reject, err)
      })
    })

    const onAbort = () => {
      req.destroy(signal?.reason || new Error('Aborted'))
      if (connectedSocket) connectedSocket.destroy()
      done(reject, signal?.reason || new Error('Aborted'))
    }
    if (signal) {
      if (signal.aborted) {
        onAbort()
        return
      }
      signal.addEventListener('abort', onAbort, { once: true })
    }

    const timer = setTimeout(() => {
      req.destroy(new Error(`Request timeout after ${timeoutMs}ms`))
      if (connectedSocket) connectedSocket.destroy()
      done(reject, new Error(`Request timeout after ${timeoutMs}ms`))
    }, timeoutMs)

    req.on('error', (err) => {
      if (connectedSocket) connectedSocket.destroy()
      done(reject, err)
    })

    if (bodyBuf !== undefined) req.write(bodyBuf)
    req.end()
  })
}

export function buildMultipartBody(fields = {}, files = []) {
  const boundary = `----dshTgBot${randomBytes(12).toString('hex')}`
  const parts = []
  for (const [name, value] of Object.entries(fields)) {
    if (value === undefined || value === null || value === '') continue
    parts.push(Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${String(value)}\r\n`,
      'utf8',
    ))
  }
  for (const file of files) {
    const filename = String(file.filename || 'file.bin').replace(/[\r\n"]/g, '_')
    const contentType = file.contentType || 'application/octet-stream'
    const data = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data)
    parts.push(Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${file.field}"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
      'utf8',
    ))
    parts.push(data)
    parts.push(Buffer.from('\r\n', 'utf8'))
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'))
  return {
    body: Buffer.concat(parts),
    contentType: `multipart/form-data; boundary=${boundary}`,
  }
}

export async function telegramCall({
  token,
  method,
  params,
  files,
  apiBase = DEFAULT_API_BASE,
  proxyUrl = '',
  timeoutMs = 30_000,
  signal,
  max429Retries = 3,
  retryPaddingMs = 500,
}) {
  const root = (apiBase || DEFAULT_API_BASE).trim().replace(/\/+$/, '')
  const url = `${root}/bot${token}/${method}`
  let body
  const headers = {}
  if (files && files.length > 0) {
    const built = buildMultipartBody(params || {}, files)
    body = built.body
    headers['Content-Type'] = built.contentType
  } else if (params !== undefined) {
    body = Buffer.from(JSON.stringify(params), 'utf8')
    headers['Content-Type'] = 'application/json'
  }

  const httpMethod = params !== undefined || (files && files.length > 0) ? 'POST' : 'GET'
  const retriesAllowed = Math.max(0, Number(max429Retries ?? 3))

  for (let attempt = 0; ; attempt++) {
    const res = await rawRequest(url, {
      method: httpMethod,
      headers,
      body,
      proxyUrl,
      timeoutMs,
      signal,
    })
    let payload
    try {
      payload = JSON.parse(res.body.toString('utf8'))
    } catch {
      throw new TelegramApiError(`Telegram ${method} invalid JSON (HTTP ${res.status})`, { status: res.status })
    }
    if (res.status >= 400 || !payload?.ok) {
      const desc = payload?.description || `HTTP ${res.status}`
      const rawRetryAfter = Number(payload?.parameters?.retry_after)
      const retryAfterSec = Number.isFinite(rawRetryAfter) && rawRetryAfter > 0 ? rawRetryAfter : undefined
      const isRateLimit = res.status === 429 || payload?.error_code === 429
      if (isRateLimit && attempt < retriesAllowed) {
        const waitMs = (retryAfterSec ?? 1) * 1000 + Math.max(0, Number(retryPaddingMs ?? 500))
        await sleep(waitMs, undefined, { signal })
        continue
      }
      throw new TelegramApiError(`Telegram ${method} failed: ${desc}`, {
        status: res.status,
        errorCode: payload?.error_code,
        description: desc,
        retryAfterSec,
      })
    }
    return payload.result
  }
}

export const getMe = (opts) => telegramCall({ ...opts, method: 'getMe' })

export const getUpdates = (opts, { offset = 0, timeoutSec = 25 } = {}) =>
  telegramCall({
    ...opts,
    method: 'getUpdates',
    params: { offset, timeout: timeoutSec, allowed_updates: ['message'] },
    timeoutMs: (timeoutSec + 15) * 1000,
  })

export async function sendMessage(
  opts,
  { chatId, text, replyToMessageId, parseMode, disableNotification, fallbackText, onLog } = {},
) {
  const params = { chat_id: chatId, text: String(text ?? '') }
  if (replyToMessageId !== undefined && replyToMessageId !== null) {
    params.reply_to_message_id = replyToMessageId
  }
  if (parseMode) {
    params.parse_mode = parseMode
  }
  if (typeof disableNotification === 'boolean') {
    params.disable_notification = disableNotification
  }
  try {
    return await telegramCall({ ...opts, method: 'sendMessage', params })
  } catch (err) {
    const isParseError =
      Boolean(parseMode) &&
      err instanceof TelegramApiError &&
      (err.status === 400 || err.errorCode === 400) &&
      /can't parse entities|\bentity\b|entities/i.test(err.description || err.message || '')
    if (!isParseError) throw err
    const log = typeof onLog === 'function' ? onLog : typeof opts?.onLog === 'function' ? opts.onLog : null
    if (log) {
      log(`[telegram] HTML 实体解析失败，已自动降级为纯文本重发: ${err.description || err.message}`, 'warn')
    }
    const plainParams = { chat_id: chatId, text: String(fallbackText ?? text ?? '') }
    if (replyToMessageId !== undefined && replyToMessageId !== null) {
      plainParams.reply_to_message_id = replyToMessageId
    }
    if (typeof disableNotification === 'boolean') {
      plainParams.disable_notification = disableNotification
    }
    return telegramCall({ ...opts, method: 'sendMessage', params: plainParams })
  }
}

export async function sendFormattedText(
  opts,
  {
    chatId,
    text,
    replyToMessageId,
    disableNotification,
    maxLen = 3800,
    chunkDelayMs = 200,
    onLog,
    queue,
  } = {},
) {
  const items = formatTelegramMessages(text, maxLen)
  const runQueue = typeof queue === 'function' ? queue : enqueueChatSend
  const delay = Math.max(0, Number(chunkDelayMs ?? 200))
  return runQueue(chatId, async () => {
    const messages = []
    const messageIds = []
    for (let i = 0; i < items.length; i++) {
      if (i > 0 && delay > 0) {
        await sleep(delay, undefined, { signal: opts?.signal })
      }
      const item = items[i]
      const res = await sendMessage(opts, {
        chatId,
        text: item.html ?? item.raw,
        fallbackText: item.raw,
        parseMode: item.html ? 'HTML' : undefined,
        replyToMessageId: i === 0 ? replyToMessageId : undefined,
        disableNotification,
        onLog,
      })
      messages.push(res)
      messageIds.push(res?.message_id)
    }
    return { messageIds, chunks: items.length, messages }
  })
}

export const sendChatAction = (opts, { chatId, action = 'typing' }) =>
  telegramCall({ ...opts, method: 'sendChatAction', params: { chat_id: chatId, action }, timeoutMs: 8000 })

export const sendMedia = (
  opts,
  { method, field, chatId, data, filename, contentType, caption, replyToMessageId, disableNotification },
) => {
  const params = { chat_id: chatId }
  if (caption) params.caption = String(caption).slice(0, 1024)
  if (replyToMessageId !== undefined && replyToMessageId !== null) {
    params.reply_to_message_id = replyToMessageId
  }
  if (typeof disableNotification === 'boolean') {
    params.disable_notification = disableNotification ? 'true' : 'false'
  }
  return telegramCall({
    ...opts,
    method,
    params,
    files: [{ field, data, filename, contentType }],
    timeoutMs: 60_000,
  })
}

export const getFile = (opts, fileId) =>
  telegramCall({ ...opts, method: 'getFile', params: { file_id: fileId } })

export async function downloadTelegramFile(opts, fileId) {
  const info = await getFile(opts, fileId)
  const filePath = String(info?.file_path || '')
  if (!filePath) throw new TelegramApiError('getFile returned empty file_path')
  const root = (opts.apiBase || DEFAULT_API_BASE).trim().replace(/\/+$/, '')
  const url = `${root}/file/bot${opts.token}/${filePath}`
  const res = await rawRequest(url, {
    method: 'GET',
    proxyUrl: opts.proxyUrl || '',
    timeoutMs: opts.timeoutMs || 45_000,
    signal: opts.signal,
  })
  if (res.status >= 400) {
    throw new TelegramApiError(`Telegram file download failed (HTTP ${res.status})`, { status: res.status })
  }
  const filename = filePath.split('/').pop() || 'file.bin'
  return {
    data: res.body,
    filename,
    contentType: String(res.headers['content-type'] || 'application/octet-stream'),
  }
}

export function extractAppIdFromToken(token) {
  const t = String(token ?? '').trim()
  const idx = t.indexOf(':')
  if (idx <= 0) return ''
  const head = t.slice(0, idx)
  return /^\d+$/.test(head) ? head : ''
}
