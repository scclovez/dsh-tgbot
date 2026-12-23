/**
 * Central runtime service shared by the imConnector platform, adapter,
 * Typert control panel gateway, and agent tools.
 */
import { existsSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import YAML from 'yaml'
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
import { extractAppIdFromToken, getMe, sendMedia, sendMessage, splitText } from './telegram-api.js'

const PLATFORM_ID = 'telegram'
const VALID_DELIVERIES = new Set(['steer', 'followup', 'inject'])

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

export function createService({ homeDir, bundleConfig = {}, imConnector = null, getDispatchChoices = null } = {}) {
  const resolvedHome = resolveHomeDir(homeDir)
  const logs = createLogBuffer(400)
  const relay = new TgRelayManager(resolvedHome, { onLog: (msg, level) => logs.push(msg, level) })
  let connector = imConnector
  let activeSettings = readSettings(resolvedHome)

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
      dispatch = {
        agentPreset: String(input.dispatch.agentPreset || 'default').trim() || 'default',
        provider: String(input.dispatch.provider || '').trim(),
        model: String(input.dispatch.model || '').trim(),
        cwd: String(input.dispatch.cwd || '').trim(),
        delivery,
        ...(customPrompt ? { prompt: customPrompt } : {}),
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
      agentPreset: String(data.agentPreset ?? curDispatch.agentPreset ?? 'default').trim() || 'default',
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

  async function sendViaTokenOrBot({ token, chatId, text, filePath, caption, proxyUrl, apiBase } = {}) {
    const targetChat = String(chatId || activeSettings.defaultOwner || '').trim()
    if (!targetChat) throw new Error('缺少 chatId（请传入 chatId 或在设置中填写默认 Owner ID）')
    const tok = String(token || '').trim()
    if (!tok) throw new Error('缺少 Telegram Bot Token（请传入 token 或在控制面板测试发送）')
    const opts = {
      token: tok,
      proxyUrl: String(proxyUrl ?? '').trim() || effectiveProxyUrl({}),
      apiBase: String(apiBase ?? '').trim() || effectiveApiBase({}),
      timeoutMs: 30_000,
    }
    if (filePath) {
      const data = await readFile(filePath)
      const filename = basename(filePath)
      const res = await sendMedia(opts, {
        method: 'sendDocument',
        field: 'document',
        chatId: targetChat,
        data,
        filename,
        caption: caption || '',
      })
      return { ok: true, messageId: res?.message_id, file: filename }
    }
    const chunks = splitText(String(text || ''), 4000)
    const ids = []
    for (const chunk of chunks) {
      const res = await sendMessage(opts, { chatId: targetChat, text: chunk })
      ids.push(res?.message_id)
    }
    return { ok: true, messageIds: ids, chunks: chunks.length }
  }

  async function relaySync(override = {}) {
    const subUrl = String(override.subscriptionUrl ?? activeSettings.subscriptionUrl ?? '').trim()
    const verifySsl = override.subVerifySsl !== undefined ? Boolean(override.subVerifySsl) : activeSettings.subVerifySsl
    return relay.sync(subUrl, { verifySsl })
  }

  async function relayStart(override = {}) {
    const subUrl = String(override.subscriptionUrl ?? activeSettings.subscriptionUrl ?? '').trim()
    const port = Number(override.relayPort ?? activeSettings.relayPort ?? 17891)
    const engine = String(override.relayEngine ?? activeSettings.relayEngine ?? 'auto')
    const verifySsl = override.subVerifySsl !== undefined ? Boolean(override.subVerifySsl) : activeSettings.subVerifySsl
    const preferredNode = String(override.relayNode ?? activeSettings.relayNode ?? '')
    return relay.start({ subUrl, port, engine, verifySsl, preferredNode, refresh: Boolean(override.refresh) })
  }

  async function relayStop() {
    return relay.stop()
  }

  async function status() {
    const choices = getDispatchChoices ? await getDispatchChoices().catch(() => null) : null
    return {
      homeDir: resolvedHome,
      settings: activeSettings,
      relay: relay.status(),
      connectorReady: Boolean(connector),
      bots: listBots(),
      dispatchChoices: choices,
      modelSuggestions: readProfileModels(),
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
    attachConnector,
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
    relayStop,
    status,
    async dispose() {
      await relay.stop()
    },
  }
}
