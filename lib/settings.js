/**
 * Persistent local runtime state for dsh-tgbot (kept outside the git repo).
 * Default directory: ~/.dsh-uncensored/tgbot (override via DSH_TGBOT_HOME).
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export const DEFAULT_SETTINGS = Object.freeze({
  subscriptionUrl: '',
  subVerifySsl: false,
  relayEnabled: true,
  relayPort: 17891,
  controllerPort: 17892,
  controllerSecret: '',
  subRefreshMinutes: 0,
  relayEngine: 'auto',
  relayNode: '',
  manualProxyUrl: '',
  apiBase: 'https://api.telegram.org',
  defaultOwner: '',
  autoStartRelay: false,
})

const VALID_ENGINES = new Set(['auto', 'node', 'mihomo'])

export function resolveHomeDir(override) {
  if (override && String(override).trim()) return String(override).trim()
  if (process.env.DSH_TGBOT_HOME && process.env.DSH_TGBOT_HOME.trim()) {
    return process.env.DSH_TGBOT_HOME.trim()
  }
  const dshu = join(homedir(), '.dsh-uncensored')
  if (existsSync(dshu)) return join(dshu, 'tgbot')
  return join(homedir(), '.dsh', 'tgbot')
}

export function maskUrlSecret(url) {
  const cleaned = String(url ?? '').trim()
  if (!cleaned) return ''
  try {
    const parsed = new URL(cleaned)
    if (parsed.search) return `${parsed.origin}${parsed.pathname}?***`
    return `${parsed.origin}${parsed.pathname}`
  } catch {
    return cleaned.includes('?') ? `${cleaned.split('?', 1)[0]}?***` : cleaned
  }
}

export function normalizeSettings(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {}
  let relayPort = Number(src.relayPort ?? DEFAULT_SETTINGS.relayPort)
  if (!Number.isInteger(relayPort) || relayPort < 1024 || relayPort > 65535) {
    relayPort = DEFAULT_SETTINGS.relayPort
  }
  let controllerPort = Number(src.controllerPort ?? DEFAULT_SETTINGS.controllerPort)
  if (!Number.isInteger(controllerPort) || controllerPort < 1024 || controllerPort > 65535) {
    controllerPort = DEFAULT_SETTINGS.controllerPort
  }
  const rawRefresh = Number(src.subRefreshMinutes ?? DEFAULT_SETTINGS.subRefreshMinutes)
  const subRefreshMinutes = Number.isFinite(rawRefresh) && rawRefresh > 0 ? Math.floor(rawRefresh) : 0
  let relayEngine = String(src.relayEngine ?? DEFAULT_SETTINGS.relayEngine).trim().toLowerCase()
  if (!VALID_ENGINES.has(relayEngine)) relayEngine = 'auto'
  const apiBase = String(src.apiBase ?? DEFAULT_SETTINGS.apiBase).trim().replace(/\/+$/, '') || DEFAULT_SETTINGS.apiBase
  return {
    subscriptionUrl: String(src.subscriptionUrl ?? '').trim(),
    subVerifySsl: Boolean(src.subVerifySsl ?? DEFAULT_SETTINGS.subVerifySsl),
    relayEnabled: src.relayEnabled !== false,
    relayPort,
    controllerPort,
    controllerSecret: String(src.controllerSecret ?? '').trim(),
    subRefreshMinutes,
    relayEngine,
    relayNode: String(src.relayNode ?? '').trim(),
    manualProxyUrl: String(src.manualProxyUrl ?? '').trim(),
    apiBase,
    defaultOwner: String(src.defaultOwner ?? '').trim(),
    autoStartRelay: Boolean(src.autoStartRelay ?? DEFAULT_SETTINGS.autoStartRelay),
  }
}

export function writeJsonAtomic(filePath, data) {
  mkdirSync(dirname(filePath), { recursive: true })
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`
  writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8')
  renameSync(tmp, filePath)
}

export function readSettings(homeDir) {
  const filePath = join(homeDir, 'settings.json')
  if (!existsSync(filePath)) return normalizeSettings({})
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8'))
    return normalizeSettings(parsed)
  } catch {
    return normalizeSettings({})
  }
}

export function writeSettings(homeDir, patch, { replace = false } = {}) {
  const base = replace ? {} : readSettings(homeDir)
  const merged = normalizeSettings({ ...base, ...patch })
  writeJsonAtomic(join(homeDir, 'settings.json'), merged)
  return merged
}

export function safeSettingsSummary(settings) {
  return {
    ...settings,
    subscriptionUrl: maskUrlSecret(settings.subscriptionUrl),
    controllerSecret: settings.controllerSecret ? '***' : '',
  }
}

function cursorPath(homeDir, appId) {
  const safe = String(appId).replace(/[^A-Za-z0-9._-]/g, '_')
  return join(homeDir, 'cursors', `${safe}.json`)
}

export function readCursor(homeDir, appId) {
  const file = cursorPath(homeDir, appId)
  if (!existsSync(file)) return 0
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    const offset = Number(parsed?.offset ?? 0)
    return Number.isInteger(offset) && offset > 0 ? offset : 0
  } catch {
    return 0
  }
}

export function writeCursor(homeDir, appId, offset) {
  const val = Number(offset)
  if (!Number.isInteger(val) || val <= 0) return
  try {
    writeJsonAtomic(cursorPath(homeDir, appId), { offset: val, updatedAt: Date.now() })
  } catch {
    /* best effort cursor persistence */
  }
}

export function createLogBuffer(maxLines = 400) {
  const lines = []
  let nextId = 1
  return {
    push(message, level = 'info') {
      const now = new Date()
      const ts = now.toTimeString().slice(0, 8)
      lines.push({ id: nextId++, ts, level, text: String(message ?? '') })
      if (lines.length > maxLines) lines.splice(0, lines.length - maxLines)
    },
    list(since = 0) {
      const s = Math.max(0, Number(since) || 0)
      return { lines: lines.filter((item) => item.id > s), nextId: nextId - 1 }
    },
    clear() {
      lines.length = 0
    },
  }
}
