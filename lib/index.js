/**
 * dsh-tgbot Cordis plugin entry.
 *
 * Registers:
 *  - `telegram` platform in `ctx.imConnector`
 *  - `remote.tgBot` Typert gateway for the sidebar "Telegram 机器人" panel
 *  - `tg_bot_status`, `tg_bot_relay`, `tg_bot_send` agent tools
 *  - optional autostart for the Telegram-only local relay
 */
import Schema from '@deepseek-ai/schemastery'
import { createService } from './service.js'
import { telegramPlatform } from './platform.js'
import { TgBotGateway, MANIFEST } from './gateway.js'
import { createTools } from './tools.js'

export const name = 'dsh-tgbot'

export const Config = Schema.object({
  autoStartRelay: Schema.boolean().default(false).description('DSH 启动时自动拉起 Telegram 专用轻转发'),
}).default({})

function readConfig(config) {
  if (config && typeof config.get === 'function') return config.get() ?? {}
  return config ?? {}
}

export function apply(ctx, config) {
  const values = readConfig(config)
  const service = createService({ bundleConfig: values })

  ctx.inject(['imConnector'], (host) => {
    service.attachConnector(host.imConnector)
    host.effect(
      () => host.imConnector.registerPlatform(telegramPlatform(service)),
      'dsh-tgbot: imConnector telegram platform',
    )
  })

  ctx.inject(['credentials'], (credCtx) => {
    service.attachCredentials(credCtx.credentials)
  })

  ctx.inject(['agentPresets'], (host) => {
    service.attachAgentPresets(host.agentPresets)
  })

  ctx.inject(['llm'], (host) => {
    service.attachLlm(host.llm)
  })

  ctx.inject(['agentDefaultModel'], (host) => {
    service.attachDefaultModel(host.agentDefaultModel)
  })

  ctx.inject(['typert'], (host) => {
    new TgBotGateway(host, service)
    host.effect(() => host.typert.register(MANIFEST), 'dsh-tgbot: panel gateway')
  })

  ctx.inject(['tools'], (toolCtx) => {
    for (const tool of createTools(service)) toolCtx.tools.register(tool)
  })

  ctx.effect(() => {
    let cancelled = false
    void (async () => {
      try {
        const s = service.readSettings()
        if (cancelled || !s.autoStartRelay || !s.relayEnabled || !s.subscriptionUrl || s.manualProxyUrl) return
        const res = await service.relayStart()
        console.log(`[dsh-tgbot] autostart relay: ${res.detail}`)
      } catch (err) {
        console.error('[dsh-tgbot] autostart relay failed:', err?.message ?? err)
      }
    })()
    return () => {
      cancelled = true
      void service.dispose().catch(() => {})
    }
  }, 'dsh-tgbot: lifecycle')
}
