/**
 * Lightweight Telegram-only API relay for dsh-tgbot.
 * Binds strictly to 127.0.0.1:<port> and ONLY allows *.telegram.org hosts.
 * Never modifies Windows system proxy or TUN interfaces.
 */
import http from 'node:http'
import net from 'node:net'
import tls from 'node:tls'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import YAML from 'yaml'
import { openProxyTunnel } from './telegram-api.js'
import { maskUrlSecret, writeJsonAtomic } from './settings.js'

const ALLOWED_HOSTS = new Set(['api.telegram.org'])
const ALLOWED_SUFFIXES = ['.telegram.org']

export function isAllowedTelegramHost(host) {
  const h = String(host ?? '').trim().toLowerCase().replace(/\.+$/, '')
  if (!h) return false
  if (ALLOWED_HOSTS.has(h)) return true
  return ALLOWED_SUFFIXES.some((sfx) => h.endsWith(sfx))
}

function decodeBase64Flexible(text) {
  const compact = String(text ?? '').replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/')
  const pad = (4 - (compact.length % 4)) % 4
  return Buffer.from(compact + '='.repeat(pad), 'base64').toString('utf8')
}

function parseUriLine(line, idx) {
  const s = line.trim()
  if (!s || !s.includes('://')) return null
  const scheme = s.split('://', 1)[0].toLowerCase()

  if (scheme === 'vmess') {
    let name = `vmess-${idx}`
    let server = ''
    let port = 0
    try {
      const obj = JSON.parse(decodeBase64Flexible(s.slice('vmess://'.length)))
      if (obj && typeof obj === 'object') {
        name = String(obj.ps || name)
        server = String(obj.add || '')
        port = Number(obj.port || 0)
      }
    } catch { /* ignore malformed vmess metadata */ }
    return { name, type: 'vmess', server, port, _rawUri: s }
  }

  let parsed
  try {
    parsed = new URL(s)
  } catch {
    return null
  }
  const name = parsed.hash ? decodeURIComponent(parsed.hash.slice(1)) : `${scheme}-${idx}`
  const server = parsed.hostname
  const port = Number(parsed.port || 0)
  const qs = parsed.searchParams

  if (scheme === 'trojan') {
    const network = (qs.get('type') || qs.get('network') || 'tcp').toLowerCase()
    const sni = qs.get('sni') || qs.get('peer') || server
    const insecure = ['1', 'true', 'yes'].includes((qs.get('allowInsecure') || qs.get('insecure') || '').toLowerCase())
    return {
      name,
      type: 'trojan',
      server,
      port,
      password: decodeURIComponent(parsed.username || ''),
      sni,
      network,
      'skip-cert-verify': insecure,
    }
  }

  if (scheme === 'socks5' || scheme === 'socks' || scheme === 'socks5h') {
    const item = { name, type: 'socks5', server, port }
    if (parsed.username) item.username = decodeURIComponent(parsed.username)
    if (parsed.password) item.password = decodeURIComponent(parsed.password)
    return item
  }

  if (scheme === 'http' || scheme === 'https') {
    const item = { name, type: 'http', server, port, tls: scheme === 'https' }
    if (parsed.username) item.username = decodeURIComponent(parsed.username)
    if (parsed.password) item.password = decodeURIComponent(parsed.password)
    return item
  }

  if (['vless', 'ss', 'ssr', 'hysteria', 'hysteria2', 'hy2', 'tuic', 'wireguard'].includes(scheme)) {
    return { name, type: scheme, server, port, _rawUri: s }
  }
  return null
}

export function parseSubscriptionText(text) {
  const stripped = String(text ?? '').trim()
  if (!stripped) return { format: 'empty', proxies: [] }

  if (stripped.includes('proxies:')) {
    try {
      const doc = YAML.parse(stripped)
      if (doc && typeof doc === 'object' && Array.isArray(doc.proxies)) {
        const proxies = []
        for (let i = 0; i < doc.proxies.length; i++) {
          const entry = doc.proxies[i]
          if (!entry || typeof entry !== 'object') continue
          const type = String(entry.type ?? '').trim().toLowerCase()
          const server = String(entry.server ?? '').trim()
          const port = Number(entry.port ?? 0)
          if (!type || !server || !Number.isFinite(port) || port <= 0) continue
          proxies.push({
            ...entry,
            type,
            name: String(entry.name || `${type}-${i + 1}`),
            server,
            port,
          })
        }
        return { format: 'clash-yaml', proxies }
      }
    } catch { /* fall through to URI parser */ }
  }

  let candidate = stripped
  if (!candidate.includes('://')) {
    try {
      const decoded = decodeBase64Flexible(candidate)
      if (decoded.includes('://')) candidate = decoded
    } catch { /* ignore */ }
  }

  const proxies = []
  const lines = candidate.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const parsed = parseUriLine(lines[i], i + 1)
    if (parsed) proxies.push(parsed)
  }
  return { format: proxies.length > 0 ? 'uri-list' : 'unknown', proxies }
}

export async function fetchSubscription(subUrl, { verifySsl = false, timeoutMs = 20_000 } = {}) {
  const url = String(subUrl ?? '').trim()
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    throw new Error('订阅链接必须以 http:// 或 https:// 开头')
  }
  const mod = url.startsWith('https://') ? await import('node:https') : await import('node:http')
  const parsed = new URL(url)
  const text = await new Promise((resolve, reject) => {
    const req = mod.request(
      {
        method: 'GET',
        hostname: parsed.hostname,
        port: parsed.port || (url.startsWith('https://') ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        headers: { 'User-Agent': 'clash.meta/1.19' },
        rejectUnauthorized: Boolean(verifySsl),
        agent: false,
      },
      (res) => {
        if ((res.statusCode === 301 || res.statusCode === 302 || res.statusCode === 307 || res.statusCode === 308) && res.headers.location) {
          res.resume()
          fetchSubscription(new URL(res.headers.location, url).toString(), { verifySsl, timeoutMs }).then(resolve, reject)
          return
        }
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => {
          if ((res.statusCode || 0) >= 400) {
            reject(new Error(`订阅接口返回 HTTP ${res.statusCode}`))
            return
          }
          resolve(Buffer.concat(chunks).toString('utf8'))
        })
        res.on('error', reject)
      },
    )
    const timer = setTimeout(() => {
      req.destroy(new Error(`拉取订阅超时 (${timeoutMs}ms)`))
    }, timeoutMs)
    req.on('close', () => clearTimeout(timer))
    req.on('error', reject)
    req.end()
  })
  if (typeof text === 'object' && text !== null && 'proxies' in text) return text
  return parseSubscriptionText(text)
}

export function isNodeSupportedProxy(proxy) {
  if (!proxy || typeof proxy !== 'object') return false
  const type = String(proxy.type || '').toLowerCase()
  if (!proxy.server || !proxy.port) return false
  if (type === 'trojan') {
    const netType = String(proxy.network || 'tcp').toLowerCase()
    return (netType === '' || netType === 'tcp') && Boolean(proxy.password)
  }
  return type === 'socks5' || type === 'socks' || type === 'http'
}

export function summarizeProtocols(proxies) {
  const counts = {}
  for (const p of proxies || []) {
    const t = String(p?.type || 'unknown').toLowerCase()
    counts[t] = (counts[t] || 0) + 1
  }
  return counts
}

const INFO_NODE_RE = /剩余流量|过期时间|套餐到期|到期时间|官网|重置|expire|traffic/i

export const MIHOMO_RESTART_BACKOFF_MS = [2000, 5000, 10_000, 20_000, 30_000]
export const MIHOMO_RESTART_WINDOW_MS = 5 * 60 * 1000
export const MIHOMO_MAX_RESTARTS = 5

export function createRestartTracker({
  windowMs = MIHOMO_RESTART_WINDOW_MS,
  maxRestarts = MIHOMO_MAX_RESTARTS,
  backoffMs = MIHOMO_RESTART_BACKOFF_MS,
  now = () => Date.now(),
} = {}) {
  const timestamps = []
  function prune(ts) {
    while (timestamps.length > 0 && ts - timestamps[0] >= windowMs) {
      timestamps.shift()
    }
  }
  return {
    recordAndGetDelay() {
      const ts = now()
      prune(ts)
      if (timestamps.length >= maxRestarts) return null
      const idx = timestamps.length
      timestamps.push(ts)
      return backoffMs[Math.min(idx, backoffMs.length - 1)] ?? backoffMs[backoffMs.length - 1]
    },
    count() {
      prune(now())
      return timestamps.length
    },
    reset() {
      timestamps.length = 0
    },
  }
}

export function buildMihomoConfig(
  proxies,
  port,
  preferredNode = '',
  { controllerPort = 17892, controllerSecret = '' } = {},
) {
  const cleanProxies = (proxies || [])
    .filter((p) => p && !p._rawUri)
    .map((p) => Object.fromEntries(Object.entries(p).filter(([k]) => !k.startsWith('_'))))
  const allNames = cleanProxies.map((p) => String(p.name))
  const realNames = allNames.filter((n) => !INFO_NODE_RE.test(n))
  const autoNames = realNames.length > 0 ? realNames : allNames
  const dedupeNames = (list) => [...new Set(list.filter(Boolean))]
  const selectProxies = preferredNode && allNames.includes(preferredNode)
    ? dedupeNames([preferredNode, 'TG-BEST', ...autoNames])
    : dedupeNames(['TG-BEST', ...autoNames])
  const ctrlPort = Number.isInteger(Number(controllerPort)) && Number(controllerPort) >= 1024 && Number(controllerPort) <= 65535
    ? Number(controllerPort)
    : 17892
  const secret = String(controllerSecret || '').trim() || randomBytes(16).toString('hex')

  const cfg = {
    'mixed-port': Number(port),
    'bind-address': '127.0.0.1',
    'allow-lan': false,
    'external-controller': `127.0.0.1:${ctrlPort}`,
    secret,
    mode: 'rule',
    'log-level': 'warning',
    ipv6: false,
    proxies: cleanProxies,
    'proxy-groups': [
      { name: 'TG-AUTO', type: 'select', proxies: selectProxies },
      { name: 'TG-BEST', type: 'url-test', url: 'https://api.telegram.org', interval: 300, tolerance: 100, proxies: autoNames },
    ],
    rules: [
      'DOMAIN,api.telegram.org,TG-AUTO',
      'DOMAIN-SUFFIX,telegram.org,TG-AUTO',
      'MATCH,REJECT',
    ],
  }
  return YAML.stringify(cfg)
}

export function dialTrojan(proxy, targetHost, targetPort, timeoutMs = 10_000) {
  return new Promise((resolve, reject) => {
    const server = String(proxy.server)
    const port = Number(proxy.port)
    const password = String(proxy.password || '')
    const sni = String(proxy.sni || proxy.servername || server)
    const skipVerify = Boolean(proxy['skip-cert-verify'])
    const sock = tls.connect({
      host: server,
      port,
      servername: sni,
      rejectUnauthorized: !skipVerify,
    })
    const timer = setTimeout(() => {
      sock.destroy()
      reject(new Error(`Trojan connect timeout: ${server}:${port}`))
    }, timeoutMs)
    sock.once('secureConnect', () => {
      clearTimeout(timer)
      const pwHash = createHash('sha224').update(password, 'utf8').digest('hex')
      const hostBuf = Buffer.from(targetHost, 'ascii')
      const portBuf = Buffer.alloc(2)
      portBuf.writeUInt16BE(targetPort, 0)
      const header = Buffer.concat([
        Buffer.from(`${pwHash}\r\n`, 'ascii'),
        Buffer.from([0x01, 0x03, hostBuf.length]),
        hostBuf,
        portBuf,
        Buffer.from('\r\n', 'ascii'),
      ])
      sock.write(header)
      resolve(sock)
    })
    sock.once('error', (err) => {
      clearTimeout(timer)
      sock.destroy()
      reject(err)
    })
  })
}

export async function dialUpstream(proxy, targetHost, targetPort, timeoutMs = 10_000) {
  const type = String(proxy?.type || '').toLowerCase()
  if (type === 'trojan') return dialTrojan(proxy, targetHost, targetPort, timeoutMs)
  if (type === 'socks5' || type === 'socks') {
    const auth = proxy.username ? `${encodeURIComponent(proxy.username)}:${encodeURIComponent(proxy.password || '')}@` : ''
    return openProxyTunnel(`socks5://${auth}${proxy.server}:${proxy.port}`, targetHost, targetPort, timeoutMs)
  }
  if (type === 'http') {
    const scheme = proxy.tls ? 'https' : 'http'
    const auth = proxy.username ? `${encodeURIComponent(proxy.username)}:${encodeURIComponent(proxy.password || '')}@` : ''
    return openProxyTunnel(`${scheme}://${auth}${proxy.server}:${proxy.port}`, targetHost, targetPort, timeoutMs)
  }
  throw new Error(`纯 Node 引擎不支持协议: ${type}`)
}

function isLocalPortOpen(port, timeoutMs = 400) {
  return new Promise((resolve) => {
    const sock = net.connect({ host: '127.0.0.1', port })
    const done = (ok) => {
      sock.destroy()
      resolve(ok)
    }
    sock.setTimeout(timeoutMs, () => done(false))
    sock.once('connect', () => done(true))
    sock.once('error', () => done(false))
  })
}

async function probeNodeLatency(proxy, timeoutMs = 5000) {
  const started = Date.now()
  let upstream
  let tlsSock
  try {
    upstream = await dialUpstream(proxy, 'api.telegram.org', 443, timeoutMs)
    tlsSock = await new Promise((resolve, reject) => {
      const s = tls.connect({ socket: upstream, servername: 'api.telegram.org' })
      const timer = setTimeout(() => { s.destroy(); reject(new Error('probe tls timeout')) }, timeoutMs)
      s.once('secureConnect', () => { clearTimeout(timer); resolve(s) })
      s.once('error', (err) => { clearTimeout(timer); s.destroy(); reject(err) })
    })
    tlsSock.write('HEAD / HTTP/1.1\r\nHost: api.telegram.org\r\nConnection: close\r\n\r\n')
    const ok = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), timeoutMs)
      tlsSock.once('data', (chunk) => {
        clearTimeout(timer)
        resolve(chunk.toString('ascii').startsWith('HTTP/'))
      })
      tlsSock.once('error', () => { clearTimeout(timer); resolve(false) })
      tlsSock.once('close', () => { clearTimeout(timer); resolve(false) })
    })
    return ok ? { proxy, ms: Date.now() - started } : null
  } catch {
    return null
  } finally {
    tlsSock?.destroy()
    upstream?.destroy()
  }
}

export class PureNodeTgRelay {
  constructor(proxies, port, preferredNode = '') {
    this._proxies = (proxies || []).filter(isNodeSupportedProxy)
    this.port = Number(port)
    this._preferredNode = String(preferredNode || '').trim()
    this.activeNode = ''
    this._selectedProxy = null
    this._server = null
    this._sockets = new Set()
  }

  async start({ probe = true } = {}) {
    if (this._proxies.length === 0) {
      throw new Error('没有可供纯 Node 引擎使用的节点（支持 trojan-tcp / socks5 / http）')
    }
    this._selectedProxy = await this._pickNode(probe)
    this.activeNode = String(this._selectedProxy.name || 'unknown')
    this._server = net.createServer((clientSock) => this._handleClient(clientSock))
    await new Promise((resolve, reject) => {
      this._server.once('error', reject)
      this._server.listen(this.port, '127.0.0.1', () => {
        this._server.off('error', reject)
        this.port = this._server.address().port
        resolve()
      })
    })
  }

  async _pickNode(probe) {
    if (this._preferredNode) {
      const hit = this._proxies.find((p) => String(p.name) === this._preferredNode)
      if (hit) return hit
    }
    if (!probe || this._proxies.length === 1) return this._proxies[0]
    const candidates = this._proxies.slice(0, 8)
    const results = await Promise.all(candidates.map((p) => probeNodeLatency(p)))
    const working = results.filter(Boolean).sort((a, b) => a.ms - b.ms)
    return working.length > 0 ? working[0].proxy : this._proxies[0]
  }

  _track(sock) {
    this._sockets.add(sock)
    sock.once('close', () => this._sockets.delete(sock))
  }

  _handleClient(clientSock) {
    this._track(clientSock)
    let buf = Buffer.alloc(0)
    const marker = Buffer.from('\r\n\r\n')
    let headerDone = false

    const onError = () => clientSock.destroy()
    clientSock.on('error', onError)

    const onData = async (chunk) => {
      if (headerDone) return
      buf = Buffer.concat([buf, chunk])
      const idx = buf.indexOf(marker)
      if (idx === -1) {
        if (buf.length > 32 * 1024) clientSock.destroy()
        return
      }
      headerDone = true
      clientSock.off('data', onData)
      const headText = buf.subarray(0, idx).toString('ascii')
      const extra = buf.subarray(idx + 4)
      const firstLine = headText.split('\r\n', 1)[0] || ''
      const parts = firstLine.split(/\s+/)
      if (parts.length < 2 || parts[0].toUpperCase() !== 'CONNECT') {
        clientSock.end('HTTP/1.1 405 Method Not Allowed\r\nContent-Length: 0\r\nConnection: close\r\n\r\n')
        return
      }
      const target = parts[1]
      const colonIdx = target.lastIndexOf(':')
      const host = (colonIdx > 0 ? target.slice(0, colonIdx) : target).replace(/^\[|\]$/g, '')
      const targetPort = colonIdx > 0 ? Number(target.slice(colonIdx + 1)) : 443

      if (!isAllowedTelegramHost(host)) {
        const body = 'Telegram-only relay\n'
        clientSock.end(
          `HTTP/1.1 403 Forbidden\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n${body}`,
        )
        return
      }

      let upstream
      try {
        upstream = await dialUpstream(this._selectedProxy, host, targetPort)
        this._track(upstream)
        upstream.on('error', () => clientSock.destroy())
        clientSock.on('error', () => upstream.destroy())
        clientSock.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        if (extra.length > 0) upstream.write(extra)
        clientSock.pipe(upstream)
        upstream.pipe(clientSock)
      } catch {
        upstream?.destroy()
        if (!clientSock.destroyed) {
          clientSock.end('HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\nConnection: close\r\n\r\n')
        }
      }
    }
    clientSock.on('data', onData)
  }

  async delayTest(nodeName) {
    const targetName = String(nodeName || this.activeNode || '').trim()
    const proxy = this._proxies.find((p) => String(p.name) === targetName) || this._selectedProxy
    if (!proxy) throw new Error(`未找到节点: ${targetName}`)
    const res = await probeNodeLatency(proxy, 5000)
    if (!res) throw new Error(`节点 ${proxy.name} 测速超时或不可达`)
    return { ok: true, node: String(proxy.name), delayMs: res.ms }
  }

  async selectNode(nodeName) {
    const targetName = String(nodeName || '').trim()
    if (!targetName || targetName === 'TG-BEST') {
      this._selectedProxy = await this._pickNode(true)
      this.activeNode = String(this._selectedProxy.name || 'unknown')
      return { ok: true, node: this.activeNode }
    }
    const hit = this._proxies.find((p) => String(p.name) === targetName)
    if (!hit) throw new Error(`未找到可供纯 Node 引擎切换的节点: ${targetName}`)
    this._selectedProxy = hit
    this.activeNode = String(hit.name)
    return { ok: true, node: this.activeNode }
  }

  async stop() {
    for (const sock of this._sockets) {
      sock.destroy()
    }
    this._sockets.clear()
    if (!this._server) return
    const srv = this._server
    this._server = null
    await new Promise((resolve) => srv.close(() => resolve()))
  }
}

function controllerRequest({ port, secret, method = 'GET', path, body, timeoutMs = 8000 }) {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? Buffer.from(JSON.stringify(body), 'utf8') : undefined
    const headers = {}
    if (secret) headers.Authorization = `Bearer ${secret}`
    if (payload !== undefined) {
      headers['Content-Type'] = 'application/json'
      headers['Content-Length'] = String(payload.length)
    }
    const req = http.request(
      { host: '127.0.0.1', port: Number(port), method, path, headers, agent: false },
      (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8')
          let json = null
          try { json = text ? JSON.parse(text) : null } catch { /* ignore */ }
          if ((res.statusCode || 0) >= 400) {
            reject(new Error(json?.message || `mihomo controller HTTP ${res.statusCode}`))
            return
          }
          resolve(json)
        })
        res.on('error', reject)
      },
    )
    const timer = setTimeout(() => req.destroy(new Error(`mihomo controller 请求超时 (${timeoutMs}ms)`)), timeoutMs)
    req.on('close', () => clearTimeout(timer))
    req.on('error', reject)
    if (payload !== undefined) req.write(payload)
    req.end()
  })
}

function attachLineLogger(stream, isStderr, onLog) {
  if (!stream || typeof onLog !== 'function') return
  let remainder = ''
  stream.on('data', (chunk) => {
    remainder += chunk.toString('utf8')
    const lines = remainder.split(/\r?\n/)
    remainder = lines.pop() ?? ''
    for (const raw of lines) {
      const line = raw.trim()
      if (!line) continue
      const isFatal = /\b(fatal|ftl|panic)\b|level=(fatal|panic)/i.test(line)
      const isError = /\b(error|err)\b|level=error/i.test(line)
      const isWarn = /\b(warning|warn|wrn)\b|level=warning/i.test(line)
      if (isFatal || isError) onLog(`[mihomo] ${line}`, 'error')
      else if (isWarn || isStderr) onLog(`[mihomo] ${line}`, 'warn')
    }
  })
}

export class MihomoTgRelay {
  constructor(binaryPath, workDir, proxies, port, preferredNode = '', opts = {}) {
    this.binaryPath = binaryPath
    this.workDir = workDir
    this._proxies = proxies || []
    this.port = Number(port)
    this._preferredNode = String(preferredNode || '').trim()
    this.controllerPort = Number(opts.controllerPort || 17892)
    this.controllerSecret = String(opts.controllerSecret || '').trim() || randomBytes(16).toString('hex')
    this._onLog = typeof opts.onLog === 'function' ? opts.onLog : () => {}
    this._onCrashExhausted = typeof opts.onCrashExhausted === 'function' ? opts.onCrashExhausted : null
    this.activeNode = this._preferredNode || 'TG-BEST'
    this._proc = null
    this._started = false
    this._stopping = false
    this._restartTimer = null
    this._restartTracker = createRestartTracker({
      windowMs: opts.restartWindowMs,
      maxRestarts: opts.maxRestarts,
      backoffMs: opts.restartBackoffMs,
      now: opts.now,
    })
  }

  _writeConfig() {
    mkdirSync(this.workDir, { recursive: true })
    const cfgPath = join(this.workDir, 'tg-relay.yaml')
    writeFileSync(
      cfgPath,
      buildMihomoConfig(this._proxies, this.port, this._preferredNode, {
        controllerPort: this.controllerPort,
        controllerSecret: this.controllerSecret,
      }),
      'utf8',
    )
    return cfgPath
  }

  async _spawnAndWait(cfgPath) {
    const proc = spawn(this.binaryPath, ['-d', this.workDir, '-f', cfgPath], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    this._proc = proc
    attachLineLogger(proc.stdout, false, this._onLog)
    attachLineLogger(proc.stderr, true, this._onLog)
    proc.once('exit', (code, signal) => {
      if (this._proc === proc) this._proc = null
      if (!this._stopping && this._started) {
        this._handleUnexpectedExit(code, signal)
      }
    })

    const deadline = Date.now() + 6000
    while (Date.now() < deadline) {
      if (proc.exitCode !== null) {
        throw new Error(`mihomo 启动后退出 (code=${proc.exitCode})`)
      }
      if (await isLocalPortOpen(this.port)) return
      await new Promise((r) => setTimeout(r, 150))
    }
    try { proc.kill() } catch { /* ignore */ }
    if (process.platform === 'win32' && proc.pid) {
      spawnSync('taskkill', ['/F', '/T', '/PID', String(proc.pid)], { stdio: 'ignore', windowsHide: true })
    }
    if (this._proc === proc) this._proc = null
    throw new Error(`mihomo 未能在 6 秒内监听 127.0.0.1:${this.port}`)
  }

  _handleUnexpectedExit(code, signal) {
    if (this._stopping) return
    const delay = this._restartTracker.recordAndGetDelay()
    if (delay === null) {
      this._onLog(
        `[mihomo] 5 分钟内异常退出已达 ${MIHOMO_MAX_RESTARTS} 次上限 (code=${code}, signal=${signal || 'none'})，停止自动拉起`,
        'error',
      )
      this._started = false
      this._onCrashExhausted?.()
      return
    }
    const count = this._restartTracker.count()
    this._onLog(
      `[mihomo] 进程异常退出 (code=${code}, signal=${signal || 'none'})，${delay}ms 后进行第 ${count}/${MIHOMO_MAX_RESTARTS} 次自动拉起`,
      'warn',
    )
    this._restartTimer = setTimeout(() => {
      this._restartTimer = null
      if (this._stopping) return
      const cfgPath = this._writeConfig()
      void this._spawnAndWait(cfgPath).then(
        () => {
          this._onLog(`[mihomo] 自动拉起成功（127.0.0.1:${this.port}）`)
        },
        (err) => {
          this._onLog(`[mihomo] 自动拉起失败: ${err?.message || err}`, 'error')
          if (!this._stopping) this._handleUnexpectedExit(-1, 'restart-failed')
        },
      )
    }, delay)
    this._restartTimer.unref?.()
  }

  async start() {
    if (!existsSync(this.binaryPath)) {
      throw new Error(`未找到 mihomo 核心: ${this.binaryPath}`)
    }
    this._stopping = false
    this._started = false
    const cfgPath = this._writeConfig()
    await this._spawnAndWait(cfgPath)
    this._started = true
  }

  isRunning() {
    return this._proc !== null && this._proc.exitCode === null
  }

  isRestarting() {
    return this._restartTimer !== null
  }

  restartCount() {
    return this._restartTracker.count()
  }

  async delayTest(nodeName) {
    const target = String(nodeName || this.activeNode || 'TG-BEST').trim()
    const url = encodeURIComponent('https://api.telegram.org')
    const data = await controllerRequest({
      port: this.controllerPort,
      secret: this.controllerSecret,
      method: 'GET',
      path: `/proxies/${encodeURIComponent(target)}/delay?timeout=5000&url=${url}`,
      timeoutMs: 8000,
    })
    return { ok: true, node: target, delayMs: Number(data?.delay ?? 0) }
  }

  async selectNode(nodeName) {
    const target = String(nodeName || 'TG-BEST').trim()
    await controllerRequest({
      port: this.controllerPort,
      secret: this.controllerSecret,
      method: 'PUT',
      path: '/proxies/TG-AUTO',
      body: { name: target },
      timeoutMs: 6000,
    })
    this.activeNode = target
    this._preferredNode = target === 'TG-BEST' ? '' : target
    return { ok: true, node: target }
  }

  async stop() {
    this._stopping = true
    this._started = false
    if (this._restartTimer) {
      clearTimeout(this._restartTimer)
      this._restartTimer = null
    }
    const proc = this._proc
    this._proc = null
    if (!proc || proc.exitCode !== null) return
    try {
      proc.kill()
    } catch { /* ignore */ }
    if (process.platform === 'win32' && proc.pid) {
      spawnSync('taskkill', ['/F', '/T', '/PID', String(proc.pid)], { stdio: 'ignore', windowsHide: true })
    }
  }
}

export function findMihomoBinary(homeDir) {
  const exe = process.platform === 'win32' ? 'mihomo.exe' : 'mihomo'
  const candidates = [
    join(homeDir, 'bin', exe),
    join(homedir(), '.dsh-uncensored', 'tun-proxy', 'bin', exe),
    join(homedir(), '.dsh', 'tun-proxy', 'bin', exe),
  ]
  return candidates.find((p) => existsSync(p)) || ''
}

export class TgRelayManager {
  constructor(homeDir, { onLog } = {}) {
    this.homeDir = homeDir
    this.relayDir = join(homeDir, 'relay')
    this.cachePath = join(this.relayDir, 'subscription_cache.json')
    this._onLog = typeof onLog === 'function' ? onLog : () => {}
    this._engine = null
    this._nodeRelay = null
    this._mihomoRelay = null
    this._port = 17891
    this._lastError = ''
    this._cachedFormat = ''
    this._cachedProxies = []
    this._loadCache()
  }

  _loadCache() {
    if (!existsSync(this.cachePath)) return
    try {
      const data = JSON.parse(readFileSync(this.cachePath, 'utf8'))
      if (data && Array.isArray(data.proxies)) {
        this._cachedFormat = String(data.format || '')
        this._cachedProxies = data.proxies
      }
    } catch { /* ignore corrupt cache */ }
  }

  _saveCache(format, proxies) {
    writeJsonAtomic(this.cachePath, { format, updatedAt: Date.now(), proxies })
    this._cachedFormat = format
    this._cachedProxies = proxies
  }

  async sync(subUrl, { verifySsl = false } = {}) {
    let parsed
    try {
      parsed = await fetchSubscription(subUrl, { verifySsl })
    } catch (err) {
      this._lastError = `拉取订阅失败 (${maskUrlSecret(subUrl)}): ${err.message}`
      this._onLog(this._lastError, 'warn')
      return { ok: false, detail: this._lastError, protocols: {}, nodes: [] }
    }
    if (!parsed.proxies.length) {
      this._lastError = `订阅解析成功 (${parsed.format}) 但未找到可用节点`
      this._onLog(this._lastError, 'warn')
      return { ok: false, detail: this._lastError, protocols: {}, nodes: [] }
    }
    this._saveCache(parsed.format, parsed.proxies)
    this._lastError = ''
    const protocols = summarizeProtocols(parsed.proxies)
    const nodeSupported = parsed.proxies.filter(isNodeSupportedProxy).length
    const mihomoPath = findMihomoBinary(this.homeDir)
    const detail = `已解析 ${parsed.proxies.length} 个节点（${parsed.format}；纯 Node 可直连 ${nodeSupported} 个）`
    this._onLog(`[relay] ${detail}`)
    return {
      ok: true,
      format: parsed.format,
      total: parsed.proxies.length,
      nodeSupported,
      protocols,
      mihomoPresent: Boolean(mihomoPath),
      nodes: parsed.proxies.map((p) => ({ name: String(p.name), type: String(p.type), direct: isNodeSupportedProxy(p) })),
      detail,
    }
  }

  async start({
    subUrl,
    port = 17891,
    controllerPort = 17892,
    controllerSecret = '',
    engine = 'auto',
    verifySsl = false,
    preferredNode = '',
    refresh = false,
  } = {}) {
    await this.stop()
    if (refresh || this._cachedProxies.length === 0) {
      const syncRes = await this.sync(subUrl, { verifySsl })
      if (!syncRes.ok) return { ok: false, detail: syncRes.detail, status: this.status() }
    }

    const proxies = this._cachedProxies
    const nodeProxies = proxies.filter(isNodeSupportedProxy)
    const protocols = summarizeProtocols(proxies)
    const mihomoPath = findMihomoBinary(this.homeDir)

    let chosen = engine === 'mihomo' ? 'mihomo' : engine === 'node' ? 'node' : 'auto'
    if (chosen === 'auto') {
      if (mihomoPath) chosen = 'mihomo'
      else if (nodeProxies.length > 0) chosen = 'node'
      else {
        const protoStr = Object.entries(protocols).map(([k, v]) => `${k}:${v}`).join(', ') || '未知'
        this._lastError = `订阅节点协议（${protoStr}）需单文件核心，请运行 scripts\\get-mihomo.ps1 下载 mihomo.exe 后再启动轻转发。`
        this._onLog(`[relay] ${this._lastError}`, 'warn')
        return { ok: false, detail: this._lastError, status: this.status() }
      }
    }

    try {
      if (chosen === 'mihomo') {
        const relay = new MihomoTgRelay(mihomoPath, this.relayDir, proxies, port, preferredNode, {
          controllerPort,
          controllerSecret,
          onLog: this._onLog,
          onCrashExhausted: () => {
            this._lastError = `mihomo 连续崩溃达到 ${MIHOMO_MAX_RESTARTS} 次上限，已停止自动重启`
          },
        })
        await relay.start()
        this._mihomoRelay = relay
        this._engine = 'mihomo'
        this._port = Number(port)
        this._controllerPort = Number(controllerPort)
        this._lastError = ''
        const detail = `轻转发已启动（mihomo 核心，127.0.0.1:${this._port}，控制器 :${this._controllerPort}，仅 TG）`
        this._onLog(`[relay] ${detail}`)
        return { ok: true, detail, status: this.status() }
      }
      const relay = new PureNodeTgRelay(nodeProxies, port, preferredNode)
      await relay.start({ probe: true })
      this._nodeRelay = relay
      this._engine = 'node'
      this._port = relay.port
      this._lastError = ''
      const detail = `轻转发已启动（纯 Node，节点 ${relay.activeNode}，127.0.0.1:${this._port}）`
      this._onLog(`[relay] ${detail}`)
      return { ok: true, detail, status: this.status() }
    } catch (err) {
      this._lastError = err?.message ?? String(err)
      this._onLog(`[relay] 启动失败: ${this._lastError}`, 'error')
      return { ok: false, detail: `启动轻转发失败: ${this._lastError}`, status: this.status() }
    }
  }

  async delayTest(nodeName) {
    if (this._mihomoRelay && this._mihomoRelay.isRunning()) {
      const res = await this._mihomoRelay.delayTest(nodeName)
      this._onLog(`[relay] 测速 ${res.node}: ${res.delayMs} ms`)
      return res
    }
    if (this._nodeRelay) {
      const res = await this._nodeRelay.delayTest(nodeName)
      this._onLog(`[relay] 测速 ${res.node}: ${res.delayMs} ms`)
      return res
    }
    throw new Error('轻转发尚未运行，无法测速')
  }

  async selectNode(nodeName) {
    if (this._mihomoRelay && this._mihomoRelay.isRunning()) {
      const res = await this._mihomoRelay.selectNode(nodeName)
      this._onLog(`[relay] 已热切换节点: ${res.node}`)
      return res
    }
    if (this._nodeRelay) {
      const res = await this._nodeRelay.selectNode(nodeName)
      this._onLog(`[relay] 已热切换节点: ${res.node}`)
      return res
    }
    throw new Error('轻转发尚未运行，无法热切换节点')
  }

  async stop() {
    const nodeRelay = this._nodeRelay
    const mihomoRelay = this._mihomoRelay
    this._nodeRelay = null
    this._mihomoRelay = null
    this._engine = null
    if (nodeRelay) await nodeRelay.stop()
    if (mihomoRelay) await mihomoRelay.stop()
    return { ok: true, detail: '轻转发已停止', status: this.status() }
  }

  status() {
    let running = false
    let restarting = false
    let restartCount = 0
    let activeNode = ''
    if (this._nodeRelay) {
      running = true
      activeNode = this._nodeRelay.activeNode
    } else if (this._mihomoRelay) {
      running = this._mihomoRelay.isRunning()
      restarting = this._mihomoRelay.isRestarting()
      restartCount = this._mihomoRelay.restartCount()
      activeNode = this._mihomoRelay.activeNode
      if (!running && !restarting) {
        this._mihomoRelay = null
        this._engine = null
      }
    }
    const mihomoPath = findMihomoBinary(this.homeDir)
    return {
      running,
      restarting,
      restartCount,
      engine: (running || restarting) ? this._engine : null,
      port: this._port,
      controllerPort: this._controllerPort || 17892,
      proxyUrl: running ? `http://127.0.0.1:${this._port}` : '',
      activeNode,
      nodeCount: this._cachedProxies.length,
      nodeSupported: this._cachedProxies.filter(isNodeSupportedProxy).length,
      protocols: summarizeProtocols(this._cachedProxies),
      mihomoPresent: Boolean(mihomoPath),
      mihomoPath: mihomoPath || '',
      lastError: this._lastError,
      nodes: this._cachedProxies.map((p) => ({ name: String(p.name), type: String(p.type), direct: isNodeSupportedProxy(p) })),
    }
  }
}
