/** Per-bot options schema for the `telegram` imConnector platform. */
import z from '@deepseek-ai/schemastery'

export const DEFAULT_TELEGRAM_API_BASE = 'https://api.telegram.org'
export const DEFAULT_POLL_TIMEOUT_SEC = 25
export const DEFAULT_MAX_TEXT_LENGTH = 4000

export const TelegramBotOptions = z.object({
  apiBase: z.string().default(''),
  proxyUrl: z.string().default(''),
  pollTimeoutSec: z.number().min(5).max(50).default(DEFAULT_POLL_TIMEOUT_SEC),
  sendTyping: z.boolean().default(true),
  maxTextLength: z.number().min(500).max(4096).default(DEFAULT_MAX_TEXT_LENGTH),
})
