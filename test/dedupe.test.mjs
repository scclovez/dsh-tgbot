import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDedupeStore, DEFAULT_DEDUPE_TTL_MS } from '../lib/dedupe.js'

test('dedupe store persists keys across instances', () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-tgbot-dedupe-'))
  try {
    const store1 = createDedupeStore(home)
    assert.equal(store1.has('cve:CVE-2026-0001'), false)
    store1.record('cve:CVE-2026-0001')
    assert.equal(store1.has('cve:CVE-2026-0001'), true)

    const store2 = createDedupeStore(home)
    assert.equal(store2.has('cve:CVE-2026-0001'), true)
    assert.equal(store2.size(), 1)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('dedupe store expires entries older than 30 days TTL', () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-tgbot-dedupe-ttl-'))
  let fakeNow = 1_700_000_000_000
  try {
    const store = createDedupeStore(home, {
      ttlMs: DEFAULT_DEDUPE_TTL_MS,
      now: () => fakeNow,
    })
    store.record('k-old')
    fakeNow += DEFAULT_DEDUPE_TTL_MS - 1000
    assert.equal(store.has('k-old'), true)
    fakeNow += 2000
    assert.equal(store.has('k-old'), false)
    assert.equal(store.size(), 0)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('dedupe store enforces maxItems by evicting oldest entries', () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-tgbot-dedupe-cap-'))
  let fakeNow = 1_700_000_000_000
  try {
    const store = createDedupeStore(home, { maxItems: 3, now: () => fakeNow })
    for (let i = 1; i <= 5; i++) {
      fakeNow += 1000
      store.record(`item-${i}`)
    }
    assert.equal(store.size(), 3)
    assert.equal(store.has('item-1'), false)
    assert.equal(store.has('item-2'), false)
    assert.equal(store.has('item-3'), true)
    assert.equal(store.has('item-4'), true)
    assert.equal(store.has('item-5'), true)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})
