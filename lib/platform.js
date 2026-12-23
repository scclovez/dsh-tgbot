/** The `telegram` platform registration handed to `ctx.imConnector`. */
import { TelegramBot } from './adapter.js'
import { TelegramBotOptions } from './options.js'
import { getMe, TelegramApiError } from './telegram-api.js'

export const PLATFORM_ID = 'telegram'

export function telegramPlatform(service) {
  return {
    id: PLATFORM_ID,
    options: TelegramBotOptions,
    adapter: TelegramBot,
    satoriId: (appId) => `telegram:${appId}`,
    adapterConfig(bot, options, secret) {
      return {
        appId: bot.appId,
        token: secret,
        apiBase: options.apiBase,
        proxyUrl: options.proxyUrl,
        pollTimeoutSec: options.pollTimeoutSec,
        sendTyping: options.sendTyping,
        maxTextLength: options.maxTextLength,
        service,
      }
    },
    async check(_bot, options, secret, signal) {
      try {
        await getMe({
          token: secret,
          apiBase: service.effectiveApiBase(options),
          proxyUrl: service.effectiveProxyUrl(options),
          signal,
          timeoutMs: 10_000,
        })
        return { kind: 'ready' }
      } catch (err) {
        if (signal?.aborted) throw err
        if (err instanceof TelegramApiError && (err.status === 401 || err.status === 403)) {
          return {
            kind: 'incomplete',
            issues: [{
              code: 'credentials',
              message: 'Telegram Bot Token 无效或已被撤销，请在 @BotFather 检查或更新 Token。',
            }],
          }
        }
        return { kind: 'unknown', error: err?.message ?? String(err) }
      }
    },
  }
}
