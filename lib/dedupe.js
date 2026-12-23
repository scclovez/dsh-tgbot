/**
 * Persistent 30-day deduplication store for dsh-tgbot notifications.
 * Stored atomically at <DSH_TGBOT_HOME>/dedupe.json.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { writeJsonAtomic } from './settings.js'

export const DEFAULT_DEDUPE_TTL_MS = 30 * 24 * 60 * 60 * 1000
export const DEFAULT_DEDUPE_MAX_ITEMS = 5000

export function createDedupeStore(
  homeDir,
  {
    ttlMs = DEFAULT_DEDUPE_TTL_MS,
    maxItems = DEFAULT_DEDUPE_MAX_ITEMS,
    now = () => Date.now(),
  } = {},
) {
  const filePath = join(homeDir, 'dedupe.json')
  const ttl = Math.max(1000, Number(ttlMs) || DEFAULT_DEDUPE_TTL_MS)
  const cap = Math.max(1, Number(maxItems) || DEFAULT_DEDUPE_MAX_ITEMS)

  function loadRaw() {
    if (!existsSync(filePath)) return {}
    try {
      const parsed = JSON.parse(readFileSync(filePath, 'utf8'))
      if (parsed && typeof parsed.items === 'object' && parsed.items !== null && !Array.isArray(parsed.items)) {
        return { ...parsed.items }
      }
      return {}
    } catch {
      return {}
    }
  }

  function prune(items, tsNow) {
    const kept = []
    for (const [k, v] of Object.entries(items)) {
      const ts = Number(v)
      if (!Number.isFinite(ts) || ts <= 0) continue
      if (tsNow - ts > ttl) continue
      kept.push([k, ts])
    }
    if (kept.length > cap) {
      kept.sort((a, b) => b[1] - a[1])
      kept.length = cap
    }
    const out = {}
    for (const [k, ts] of kept) out[k] = ts
    return out
  }

  return {
    filePath,
    has(key) {
      const k = String(key ?? '').trim()
      if (!k) return false
      const items = prune(loadRaw(), now())
      return Object.prototype.hasOwnProperty.call(items, k)
    },
    record(key) {
      const k = String(key ?? '').trim()
      if (!k) return false
      const tsNow = now()
      const items = loadRaw()
      items[k] = tsNow
      const pruned = prune(items, tsNow)
      writeJsonAtomic(filePath, { items: pruned })
      return true
    },
    size() {
      return Object.keys(prune(loadRaw(), now())).length
    },
  }
}
