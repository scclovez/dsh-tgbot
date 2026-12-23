/**
 * Central runtime service shared by the imConnector platform, adapter,
 * Typert control panel gateway, and agent tools.
 */
import { randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import YAML from 'yaml'
import { createDedupeStore } from './dedupe.js'
import { TgRelayManager } from './relay.js'
import {
  createLogBuffer,
  readCursor,
  readSettings,
  resolveHomeDir,
  safeSettingsSummary,
  writeCursor,
  writeSettings,
} from './settings.js'
import {
  enqueueChatSend,
  extractAppIdFromToken,
  getMe,
  sendFormattedText,
  sendMedia,
  sendMessage,
} from './telegram-api.js'

const PLATFORM_ID = 'telegram'
const VALID_DELIVERIES = new Set(['steer', 'followup', 'inject'])
const VALID_LEVELS = new Set(['P0', 'P1', 'P2'])

/** Normalize a per-bot tool restriction ({ allow?, deny? }); empty lists are dropped. */
function normalizeToolRestriction(raw) {
  if (!raw || typeof raw !== 'object') return undefined
  const clean = (list) => (Array.isArray(list)
    ? [...new Set(list.map((item) => String(item ?? '').trim()).filter(Boolean))]
    : [])
  const allow = clean(raw.allow)
  const deny = clean(raw.deny)
  const out = {}
  if (allow.length > 0) out.allow = allow
  if (deny.length > 0) out.deny = deny
  return Object.keys(out).length > 0 ? out : undefined
}

function formatLocalDate(d = new Date()) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function readProfileModels() {
  const candidates = [
    join(homedir(), '.dsh-uncensored', 'profiles', 'desktop', 'cordis.patch.yml'),
    join(homedir(), '.dsh', 'profiles', 'desktop', 'cordis.patch.yml'),
  ]
  const patchPath = candidates.find((p) => existsSync(p))
  if (!patchPath) return []
  const items = []
  const seen = new Set()
  const push = (provider, model, name) => {
    const p = String(provider || '').trim()
    const m = String(model || '').trim()
    if (!p || !m) return
    const key = `${p}::${m}`
    if (seen.has(key)) return
    seen.add(key)
    items.push({ provider: p, model: m, name: String(name || m) })
  }
  try {
    const parsed = YAML.parse(readFileSync(patchPath, 'utf8'))
    if (!Array.isArray(parsed)) return []
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') continue
      if (entry.id === 'llm-pi-ai' && entry.config?.providers && typeof entry.config.providers === 'object') {
        for (const [provider, pCfg] of Object.entries(entry.config.providers)) {
          const models = Array.isArray(pCfg?.models) ? pCfg.models : []
          for (const m of models) {
            push(provider, m?.id, m?.name || m?.id)
          }
        }
      }
      if (entry.id === 'agent-default-model' && entry.config) {
        push(entry.config.provider, entry.config.model, entry.config.model)
      }
      if (entry.id === 'orchestrator' && Array.isArray(entry.config?.profiles)) {
        for (const prof of entry.config.profiles) {
          if (prof?.planningModel) push(prof.planningModel.provider, prof.planningModel.model, prof.planningModel.model)
          if (prof?.executionModel) push(prof.executionModel.provider, prof.executionModel.model, prof.executionModel.model)
        }
      }
    }
  } catch { /* ignore invalid or unreadable patch */ }
  return items
}

function readProfileWorkspaces() {
  const candidates = [
    join(homedir(), '.dsh-uncensored', 'storages', 'workspace.json'),
    join(homedir(), '.dsh', 'storages', 'workspace.json'),
  ]
  const wsPath = candidates.find((p) => existsSync(p))
  if (!wsPath) return []
  try {
    const parsed = JSON.parse(readFileSync(wsPath, 'utf8'))
    const tables = parsed?.tables?.workspaces
    if (!tables || typeof tables !== 'object') return []
    const rows = Object.values(tables)
      .filter((w) => w && typeof w === 'object' && String(w.path || '').trim())
      .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')))
    const seen = new Set()
    const out = []
    for (const w of rows) {
      const p = String(w.path).trim()
      const norm = p.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase()
      if (seen.has(norm)) continue
      seen.add(norm)
      out.push({ path: p, title: String(w.title || basename(p) || p).trim() })
    }
    return out
  } catch {
    return []
  }
}

export function createService({
  homeDir,
  bundleConfig = {},
  imConnector = null,
  credentials = null,
  agentPresets = null,
  llm = null,
  agentDefaultModel = null,
  getDispatchChoices = null,
} = {}) {
  const resolvedHome = resolveHomeDir(homeDir)
  const logs = createLogBuffer(400)
  const dedupe = createDedupeStore(resolvedHome)
  const relay = new TgRelayManager(resolvedHome, { onLog: (msg, level) => logs.push(msg, level) })
  const conflictWarnings = new Map()
  let connector = imConnector
  let creds = credentials
  let agentPresetsService = agentPresets
  let llmService = llm
  let defaultModelService = agentDefaultModel
  let activeSettings = readSettings(resolvedHome)
  let refreshTimer = null

  function configureSubRefreshTimer() {
    if (refreshTimer) {
      clearInterval(refreshTimer)
      refreshTimer = null
    }
    const mins = Number(activeSettings.subRefreshMinutes || 0)
    if (!Number.isFinite(mins) || mins <= 0 || !activeSettings.subscriptionUrl) return
    refreshTimer = setInterval(() => {
      void relaySync().catch(() => undefined)
    }, mins * 60 * 1000)
    refreshTimer.unref?.()
  }

  configureSubRefreshTimer()

  function setConflictWarning(botId, message) {
    const id = String(botId || 'telegram')
    conflictWarnings.set(id, {
      botId: id,
      message: String(message || '409 Conflict'),
      at: Date.now(),
    })
  }

  function clearConflictWarning(botId) {
    if (botId) conflictWarnings.delete(String(botId))
    else conflictWarnings.clear()
  }

  function getConflictWarnings() {
    return [...conflictWarnings.values()].sort((a, b) => b.at - a.at)
  }

  // Apply bundle default only on first run when no explicit setting exists.
  if (bundleConfig && typeof bundleConfig.autoStartRelay === 'boolean' && !activeSettings.autoStartRelay && bundleConfig.autoStartRelay) {
    activeSettings = writeSettings(resolvedHome, { autoStartRelay: true })
  }

  function reloadSettings() {
    activeSettings = readSettings(resolvedHome)
    return activeSettings
  }

  function updateSettings(patch) {
    activeSettings = writeSettings(resolvedHome, patch || {})
    configureSubRefreshTimer()
    logs.push(`[settings] 已更新设置: ${JSON.stringify(safeSettingsSummary(activeSettings))}`)
    return activeSettings
  }

  function effectiveProxyUrl(botOptions = {}) {
    const perBot = String(botOptions?.proxyUrl ?? '').trim()
    if (perBot) return perBot
    const manual = String(activeSettings.manualProxyUrl ?? '').trim()
    if (manual) return manual
    const r = relay.status()
    if (r.running && r.proxyUrl) return r.proxyUrl
    if (activeSettings.relayEnabled && activeSettings.subscriptionUrl) {
      return `http://127.0.0.1:${activeSettings.relayPort}`
    }
    return ''
  }

  function effectiveApiBase(botOptions = {}) {
    const perBot = String(botOptions?.apiBase ?? '').trim().replace(/\/+$/, '')
    if (perBot) return perBot
    return String(activeSettings.apiBase || 'https://api.telegram.org').replace(/\/+$/, '')
  }

  function attachConnector(nextConnector) {
    connector = nextConnector
  }

  function attachCredentials(nextCredentials) {
    creds = nextCredentials
  }

  function attachAgentPresets(nextPresets) {
    agentPresetsService = nextPresets
  }

  function attachLlm(nextLlm) {
    llmService = nextLlm
  }

  function attachDefaultModel(nextDefaultModel) {
    defaultModelService = nextDefaultModel
  }

  async function collectDispatchChoices() {
    // 1. Presets
    let presets = []
    let defaultPreset = ''
    if (agentPresetsService) {
      try {
        const exported = typeof agentPresetsService.remoteExportList === 'function'
          ? await agentPresetsService.remoteExportList()
          : null
        const rawList = Array.isArray(exported?.presets)
          ? exported.presets
          : (typeof agentPresetsService.list === 'function' ? await agentPresetsService.list() : [])
        defaultPreset = String(agentPresetsService.defaultId || '').trim()
        presets = rawList
          .filter((row) => row && row.id)
          .map((row) => {
            const isDef = Boolean(row.isDefault || (defaultPreset && row.id === defaultPreset))
            return {
              id: String(row.id),
              name: String(row.name || row.id),
              description: String(row.description || ''),
              isDefault: isDef,
              broken: Boolean(row.broken),
            }
          })
        if (!defaultPreset) {
          const marked = presets.find((p) => p.isDefault) || presets.find((p) => p.id === 'standard' && !p.broken) || presets.find((p) => !p.broken)
          defaultPreset = marked?.id || 'standard'
        }
      } catch { /* fall back below */ }
    }
    if (presets.length === 0) {
      presets = [{ id: 'standard', name: 'standard', description: '', isDefault: true, broken: false }]
      defaultPreset = 'standard'
    }

    // 2. Providers & Models (live ctx.llm merged with cordis.patch.yml)
    const providerMap = new Map()
    const ensureProvider = (id, name) => {
      const pid = String(id || '').trim()
      if (!pid) return null
      if (!providerMap.has(pid)) {
        providerMap.set(pid, { id: pid, name: String(name || pid), models: new Map() })
      } else if (name && providerMap.get(pid).name === pid) {
        providerMap.get(pid).name = String(name)
      }
      return providerMap.get(pid)
    }
    const ensureModel = (providerId, modelId, modelName) => {
      const p = ensureProvider(providerId)
      const mid = String(modelId || '').trim()
      if (!p || !mid) return
      if (!p.models.has(mid)) {
        p.models.set(mid, { id: mid, name: String(modelName || mid) })
      }
    }

    let liveModels = false
    if (llmService && typeof llmService.listProviders === 'function') {
      try {
        const liveProviders = llmService.listProviders() || []
        liveModels = liveProviders.length > 0
        for (const prov of liveProviders) {
          const pid = String(prov?.id || '').trim()
          if (!pid) continue
          ensureProvider(pid, prov?.name || pid)
          if (typeof llmService.listModels === 'function') {
            try {
              const list = await llmService.listModels(pid)
              for (const m of list || []) {
                ensureModel(pid, m?.id, m?.name || m?.id)
              }
            } catch { /* skip provider whose catalog lookup threw */ }
          }
        }
      } catch { /* ignore */ }
    }

    for (const s of readProfileModels()) {
      ensureModel(s.provider, s.model, s.name)
    }

    const providers = [...providerMap.values()].map((p) => ({
      id: p.id,
      name: p.name,
      models: [...p.models.values()],
    }))

    // 3. Default model
    let defaultModel = null
    if (defaultModelService && typeof defaultModelService.currentSelection === 'function') {
      try {
        const sel = defaultModelService.currentSelection()
        if (sel?.provider && sel?.model) {
          defaultModel = { provider: String(sel.provider), model: String(sel.model) }
          ensureModel(sel.provider, sel.model, sel.model)
        }
      } catch { /* ignore */ }
    }
    if (!defaultModel && providers.length > 0) {
      const first = providers.find((p) => p.models.length > 0) || providers[0]
      if (first) {
        defaultModel = {
          provider: first.id,
          model: first.models[0]?.id || '',
        }
      }
    }

    // 4. Workspaces (workspace.json + existing bots' cwd)
    const wsSeen = new Set()
    const workspaces = []
    const addWs = (p, title) => {
      const cleaned = String(p || '').trim()
      if (!cleaned) return
      const norm = cleaned.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase()
      if (wsSeen.has(norm)) return
      wsSeen.add(norm)
      workspaces.push({ path: cleaned, title: String(title || basename(cleaned) || cleaned) })
    }
    for (const ws of readProfileWorkspaces()) addWs(ws.path, ws.title)
    for (const b of listBots()) {
      if (b.access?.dispatch?.cwd) addWs(b.access.dispatch.cwd, basename(b.access.dispatch.cwd) || b.label)
    }

    return {
      defaultPreset,
      presets,
      defaultModel,
      providers,
      workspaces,
      deliveries: [
        { id: 'steer', name: 'steer（推荐：实时插话引导）' },
        { id: 'followup', name: 'followup（排队跟进）' },
        { id: 'inject', name: 'inject（直接注入上下文）' },
      ],
      livePresets: Boolean(agentPresetsService),
      liveModels,
    }
  }

  function listBots() {
    if (!connector) return []
    return connector.list()
      .filter((b) => b.platform === PLATFORM_ID)
      .map((bot) => {
        let state = { kind: 'unavailable' }
        try {
          state = connector.state(bot.id)
        } catch { /* ignore */ }
        return {
          id: bot.id,
          label: bot.label,
          appId: bot.appId,
          satoriId: bot.satoriId,
          owner: bot.owner || '',
          enabled: Boolean(bot.enabled),
          options: bot.options || {},
          access: bot.access || { users: [], chats: [], writable: true },
          state,
        }
      })
  }

  function requireConnector() {
    if (!connector) throw new Error('DSHU imConnector 服务尚未就绪')
    return connector
  }

  async function ensureRelayIfNeeded() {
    if (activeSettings.manualProxyUrl) return { ok: true, skipped: true }
    if (!activeSettings.relayEnabled || !activeSettings.subscriptionUrl) return { ok: true, skipped: true }
    if (relay.status().running) return { ok: true, skipped: true }
    return relayStart({})
  }

  async function createBot(input = {}) {
    const c = requireConnector()
    const token = String(input.token || input.secret || '').trim()
    if (!token) throw new Error('请填写 Telegram Bot Token')
    const appId = String(input.appId || extractAppIdFromToken(token)).trim()
    if (!appId) throw new Error('无法从 Token 提取 appId（格式应为 数字:密钥）')
    const label = String(input.label || `TG-${appId.slice(-4)}`).trim()
    const owner = String(input.owner || activeSettings.defaultOwner || '').trim()
    let dispatch
    if (input.dispatch && typeof input.dispatch === 'object') {
      const rawDelivery = String(input.dispatch.delivery || 'steer').trim().toLowerCase()
      const delivery = VALID_DELIVERIES.has(rawDelivery) ? rawDelivery : 'steer'
      const customPrompt = String(input.dispatch.prompt || '').trim()
      const restrict = normalizeToolRestriction(input.dispatch.restrict)
      dispatch = {
        agentPreset: String(input.dispatch.agentPreset || 'standard').trim() || 'standard',
        provider: String(input.dispatch.provider || '').trim(),
        model: String(input.dispatch.model || '').trim(),
        cwd: String(input.dispatch.cwd || '').trim(),
        delivery,
        ...(customPrompt ? { prompt: customPrompt } : {}),
        ...(restrict ? { restrict } : {}),
      }
    }
    if (input.enabled && !dispatch) {
      throw new Error('启用机器人前需要填写 Agent 绑定信息（preset/provider/model/cwd）')
    }
    const users = Array.isArray(input.users) && input.users.length > 0
      ? input.users.map(String)
      : (owner ? [owner] : [])
    const chats = Array.isArray(input.chats) ? input.chats.map(String) : []
    const options = {
      apiBase: String(input.apiBase || '').trim(),
      proxyUrl: String(input.proxyUrl || '').trim(),
      pollTimeoutSec: Number(input.pollTimeoutSec || 25),
      sendTyping: input.sendTyping !== false,
      maxTextLength: Number(input.maxTextLength || 4000),
    }
    if (input.enabled) await ensureRelayIfNeeded()
    const bot = await c.create({
      platform: PLATFORM_ID,
      label,
      appId,
      secret: token,
      options,
      ...(owner ? { owner } : {}),
      enabled: Boolean(input.enabled),
      access: {
        users,
        chats,
        writable: true,
        ...(dispatch ? { dispatch } : {}),
      },
    })
    logs.push(`[bot] 已创建机器人 ${label} (${bot.satoriId})`)
    return bot
  }

  async function updateBot(id, patch = {}) {
    const c = requireConnector()
    if (patch.enabled === true) await ensureRelayIfNeeded()
    const next = await c.update(id, patch)
    logs.push(`[bot] 已更新机器人 ${next.label} (enabled=${next.enabled})`)
    return next
  }

  async function updateBotProfile(id, data = {}) {
    const c = requireConnector()
    const existing = typeof c.get === 'function'
      ? c.get(id)
      : c.list().find((b) => b.id === id)
    if (!existing) throw new Error(`未找到机器人: ${id}`)

    const curAccess = existing.access || { users: [], chats: [], writable: true }
    const curDispatch = curAccess.dispatch || {}
    const nextLabel = data.label !== undefined && String(data.label).trim()
      ? String(data.label).trim()
      : existing.label

    const ownerInput = data.owner !== undefined ? String(data.owner).trim() : null
    const nextUsers = ownerInput !== null
      ? (ownerInput ? ownerInput.split(/[,，\s]+/).map((s) => s.trim()).filter(Boolean) : [])
      : (Array.isArray(curAccess.users) ? [...curAccess.users] : [])

    const rawDelivery = String(data.delivery || curDispatch.delivery || 'steer').trim().toLowerCase()
    const nextDelivery = VALID_DELIVERIES.has(rawDelivery) ? rawDelivery : 'steer'
    const nextDispatch = {
      ...curDispatch,
      agentPreset: String(data.agentPreset ?? curDispatch.agentPreset ?? 'standard').trim() || 'standard',
      provider: String(data.provider ?? curDispatch.provider ?? '').trim(),
      model: String(data.model ?? curDispatch.model ?? '').trim(),
      cwd: String(data.cwd ?? curDispatch.cwd ?? '').trim(),
      delivery: nextDelivery,
    }
    if (!nextDispatch.provider || !nextDispatch.model || !nextDispatch.cwd) {
      throw new Error('Provider、Model 和工作目录 (cwd) 均不能为空')
    }

    if (data.prompt !== undefined) {
      const trimmedPrompt = String(data.prompt).trim()
      if (trimmedPrompt) nextDispatch.prompt = trimmedPrompt
      else delete nextDispatch.prompt
    }

    if (data.restrict !== undefined || data.toolsAllow !== undefined) {
      const nextRestrict = normalizeToolRestriction(
        data.restrict !== undefined ? data.restrict : { allow: data.toolsAllow },
      )
      if (nextRestrict) nextDispatch.restrict = nextRestrict
      else delete nextDispatch.restrict
    }

    const nextAccess = {
      ...curAccess,
      users: nextUsers,
      chats: Array.isArray(curAccess.chats) ? [...curAccess.chats] : [],
      writable: curAccess.writable !== false,
      dispatch: nextDispatch,
    }

    const updated = await c.update(id, { label: nextLabel, access: nextAccess })
    if (data.token && String(data.token).trim()) {
      await c.setSecret(id, String(data.token).trim())
      logs.push(`[bot] 已更新机器人 ${updated.label} 的 Token`)
    }
    logs.push(`[bot] 已更新 ${updated.label} 配置: ${nextDispatch.provider}/${nextDispatch.model} (cwd=${nextDispatch.cwd})`)
    return updated
  }

  async function setBotSecret(id, secret) {
    const c = requireConnector()
    const tok = String(secret || '').trim()
    if (!tok) throw new Error('Token 不能为空')
    await c.setSecret(id, tok)
    logs.push(`[bot] 已更新机器人 ${id} 的 Token`)
    return { ok: true }
  }

  async function removeBot(id) {
    const c = requireConnector()
    await c.remove(id)
    logs.push(`[bot] 已删除机器人 ${id}`)
    return { ok: true }
  }

  async function checkBot(id) {
    const c = requireConnector()
    await ensureRelayIfNeeded()
    return c.check(id)
  }

  async function testTelegram({ token, proxyUrl, apiBase, pingChatId } = {}) {
    const tok = String(token || '').trim()
    if (!tok) throw new Error('请先填写 TG Bot Token')
    const effProxy = String(proxyUrl ?? '').trim() || effectiveProxyUrl({})
    const effBase = String(apiBase ?? '').trim() || effectiveApiBase({})
    const started = Date.now()
    const me = await getMe({ token: tok, proxyUrl: effProxy, apiBase: effBase, timeoutMs: 15_000 })
    const ms = Date.now() - started
    let detail = `已连通 @${me.username} (${me.first_name || ''}) · ${ms} ms`
    if (pingChatId) {
      await sendMessage(
        { token: tok, proxyUrl: effProxy, apiBase: effBase, timeoutMs: 15_000 },
        { chatId: String(pingChatId).trim(), text: '✅ dsh-tgbot 控制面板测试消息已送达' },
      )
      detail += `；已向 ${pingChatId} 发送测试消息`
    }
    logs.push(`[test] ${detail}`)
    return { ok: true, latencyMs: ms, me, detail, proxyUsed: effProxy || 'direct' }
  }

  function resolveTelegramBot(botId) {
    if (!connector) return null
    const tgBots = connector.list().filter((b) => b.platform === PLATFORM_ID)
    if (tgBots.length === 0) return null
    const target = String(botId || '').trim()
    if (target) {
      return tgBots.find(
        (b) => b.id === target || b.satoriId === target || String(b.appId) === target || b.label === target,
      ) || null
    }
    return tgBots.find((b) => b.enabled) || tgBots[0]
  }

  async function resolveTokenForSend({ token, botId } = {}) {
    const explicit = String(token || '').trim()
    const selectedBot = resolveTelegramBot(botId)
    if (explicit) return { token: explicit, bot: selectedBot }
    if (botId && !selectedBot) {
      throw new Error(`未找到指定的 Telegram 机器人: ${botId}`)
    }
    if (!selectedBot) {
      throw new Error('未提供 token，且未找到已注册的 Telegram 机器人')
    }
    if (!creds || typeof creds.readRecord !== 'function') {
      throw new Error('DSHU credentials 服务尚未就绪，请传入 token 或等待凭证服务加载完成')
    }
    const record = await creds.readRecord(`im-connector/${selectedBot.id}`)
    const secret = String(record?.payload?.secret ?? record?.secret ?? '').trim()
    if (!secret) {
      throw new Error(`无法从 credentials 读取机器人 ${selectedBot.label || selectedBot.id} 的 Token`)
    }
    return { token: secret, bot: selectedBot }
  }

  async function sendViaTokenOrBot({
    token,
    botId,
    chatId,
    text,
    filePath,
    caption,
    level = 'P1',
    dedupeKey,
    proxyUrl,
    apiBase,
    chunkDelayMs,
  } = {}) {
    const normLevel = String(level || 'P1').trim().toUpperCase()
    if (!VALID_LEVELS.has(normLevel)) {
      throw new Error(`无效的通知级别: ${level}（支持 P0 / P1 / P2）`)
    }
    const normDedupeKey = String(dedupeKey || '').trim()
    if (normDedupeKey && dedupe.has(normDedupeKey)) {
      logs.push(`[send] 去重跳过重复通知: ${normDedupeKey}`)
      return { ok: true, skipped: true, reason: 'duplicate', dedupeKey: normDedupeKey }
    }

    if (normLevel === 'P2') {
      const archiveDir = join(resolvedHome, 'archive')
      mkdirSync(archiveDir, { recursive: true })
      const now = new Date()
      const archivePath = join(archiveDir, `${formatLocalDate(now)}.md`)
      const ts = now.toISOString()
      const parts = [`## ${ts}${normDedupeKey ? ` · \`${normDedupeKey}\`` : ''}`]
      if (text !== undefined && String(text).trim()) parts.push(String(text).trim())
      if (filePath) parts.push(`- 附件路径: \`${filePath}\``)
      if (caption) parts.push(`- 说明: ${caption}`)
      const entry = parts.join('\n\n') + '\n\n---\n\n'
      appendFileSync(archivePath, entry, 'utf8')
      if (normDedupeKey) dedupe.record(normDedupeKey)
      logs.push(`[send] P2 已归档到本地: ${archivePath}`)
      return {
        ok: true,
        level: 'P2',
        archived: true,
        path: archivePath,
        ...(normDedupeKey ? { dedupeKey: normDedupeKey } : {}),
      }
    }

    const { token: resolvedToken, bot: selectedBot } = await resolveTokenForSend({ token, botId })
    const targetChat = String(
      chatId ||
      activeSettings.defaultOwner ||
      selectedBot?.owner ||
      selectedBot?.access?.users?.[0] ||
      '',
    ).trim()
    if (!targetChat) throw new Error('缺少 chatId（请传入 chatId 或在设置中填写默认 Owner ID）')

    const disableNotification = normLevel === 'P1'
    const opts = {
      token: resolvedToken,
      proxyUrl: String(proxyUrl ?? '').trim() || effectiveProxyUrl(selectedBot?.options || {}),
      apiBase: String(apiBase ?? '').trim() || effectiveApiBase(selectedBot?.options || {}),
      timeoutMs: 30_000,
    }

    if (filePath) {
      const data = await readFile(filePath)
      const filename = basename(filePath)
      const res = await enqueueChatSend(targetChat, () => sendMedia(opts, {
        method: 'sendDocument',
        field: 'document',
        chatId: targetChat,
        data,
        filename,
        caption: caption || '',
        disableNotification,
      }))
      if (normDedupeKey) dedupe.record(normDedupeKey)
      return {
        ok: true,
        level: normLevel,
        silent: disableNotification,
        messageId: res?.message_id,
        file: filename,
        ...(selectedBot ? { botId: selectedBot.id } : {}),
        ...(normDedupeKey ? { dedupeKey: normDedupeKey } : {}),
      }
    }

    const res = await sendFormattedText(opts, {
      chatId: targetChat,
      text: String(text || ''),
      disableNotification,
      chunkDelayMs,
      onLog: (m, l) => logs.push(m, l),
    })
    if (normDedupeKey) dedupe.record(normDedupeKey)
    return {
      ok: true,
      level: normLevel,
      silent: disableNotification,
      messageIds: res.messageIds,
      chunks: res.chunks,
      ...(selectedBot ? { botId: selectedBot.id } : {}),
      ...(normDedupeKey ? { dedupeKey: normDedupeKey } : {}),
    }
  }

  async function relaySync(override = {}) {
    const subUrl = String(override.subscriptionUrl ?? activeSettings.subscriptionUrl ?? '').trim()
    const verifySsl = override.subVerifySsl !== undefined ? Boolean(override.subVerifySsl) : activeSettings.subVerifySsl
    return relay.sync(subUrl, { verifySsl })
  }

  async function relayStart(override = {}) {
    const subUrl = String(override.subscriptionUrl ?? activeSettings.subscriptionUrl ?? '').trim()
    const port = Number(override.relayPort ?? activeSettings.relayPort ?? 17891)
    const controllerPort = Number(override.controllerPort ?? activeSettings.controllerPort ?? 17892)
    let controllerSecret = String(override.controllerSecret ?? activeSettings.controllerSecret ?? '').trim()
    if (!controllerSecret) {
      controllerSecret = randomBytes(16).toString('hex')
      activeSettings = writeSettings(resolvedHome, { controllerSecret })
    }
    const engine = String(override.relayEngine ?? activeSettings.relayEngine ?? 'auto')
    const verifySsl = override.subVerifySsl !== undefined ? Boolean(override.subVerifySsl) : activeSettings.subVerifySsl
    const preferredNode = String(override.relayNode ?? activeSettings.relayNode ?? '')
    return relay.start({
      subUrl,
      port,
      controllerPort,
      controllerSecret,
      engine,
      verifySsl,
      preferredNode,
      refresh: Boolean(override.refresh),
    })
  }

  async function relayDelayTest({ node } = {}) {
    return relay.delayTest(node)
  }

  async function relaySelectNode({ node } = {}) {
    const res = await relay.selectNode(node)
    const nextNode = res.node === 'TG-BEST' ? '' : res.node
    activeSettings = writeSettings(resolvedHome, { relayNode: nextNode })
    return { ...res, status: relay.status() }
  }

  async function relayStop() {
    return relay.stop()
  }

  async function status() {
    const choices = getDispatchChoices
      ? await getDispatchChoices().catch(() => null)
      : await collectDispatchChoices().catch(() => null)
    const suggestionsMap = new Map()
    const addSug = (provider, model, name) => {
      const p = String(provider || '').trim()
      const m = String(model || '').trim()
      if (!p || !m) return
      const key = `${p}::${m}`
      if (!suggestionsMap.has(key)) suggestionsMap.set(key, { provider: p, model: m, name: String(name || m) })
    }
    if (choices?.providers) {
      for (const p of choices.providers) {
        for (const m of p.models || []) addSug(p.id, m.id, m.name)
      }
    }
    for (const s of readProfileModels()) addSug(s.provider, s.model, s.name)
    const warnings = getConflictWarnings()
    return {
      homeDir: resolvedHome,
      settings: safeSettingsSummary(activeSettings),
      relay: relay.status(),
      connectorReady: Boolean(connector),
      bots: listBots(),
      dispatchChoices: choices,
      modelSuggestions: [...suggestionsMap.values()],
      conflictWarning: warnings[0] || null,
      conflictWarnings: warnings,
    }
  }

  return {
    homeDir: resolvedHome,
    relay,
    logs,
    readSettings: () => reloadSettings(),
    updateSettings,
    effectiveProxyUrl,
    effectiveApiBase,
    readCursor: (appId) => readCursor(resolvedHome, appId),
    writeCursor: (appId, offset) => writeCursor(resolvedHome, appId, offset),
    setConflictWarning,
    clearConflictWarning,
    attachConnector,
    attachCredentials,
    attachAgentPresets,
    attachLlm,
    attachDefaultModel,
    ensureRelayIfNeeded,
    listBots,
    createBot,
    updateBot,
    updateBotProfile,
    setBotSecret,
    removeBot,
    checkBot,
    testTelegram,
    sendViaTokenOrBot,
    relaySync,
    relayStart,
    relayDelayTest,
    relaySelectNode,
    relayStop,
    status,
    async dispose() {
      if (refreshTimer) {
        clearInterval(refreshTimer)
        refreshTimer = null
      }
      await relay.stop()
    },
  }
}
