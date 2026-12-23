/** Typert Remote gateway exposing `remote.tgBot.invoke(JSON) -> JSON`. */
import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { dispatch } from './actions.js'

const schema = {
  parse(value) {
    if (typeof value !== 'string') throw new Error('Expected JSON string')
    return value
  },
}
const codec = { mode: 'strict', typeSymbol: 'dsh-tgbot#JSON', schema, create: () => schema }

export const DESCRIPTOR = {
  id: 'dsh-tgbot#tgBot/invoke',
  service: 'tgBot',
  namespace: 'tgBot',
  method: 'invoke',
  invocation: { kind: 'direct' },
  parameters: [{ name: 'payload', wire: 'payload', source: 'json', codec }],
  result: codec,
}

export const MANIFEST = { package: 'dsh-tgbot', face: 'host', schemas: [], invocations: [DESCRIPTOR] }

export class TgBotGateway extends TypertRemoteService {
  constructor(ctx, service) {
    super(ctx, 'tgBot')
    this.service = service
  }

  async invoke(payload) {
    if (payload.length > 2 * 1024 * 1024) throw new Error('请求过大')
    let body
    try {
      body = JSON.parse(payload)
    } catch {
      return JSON.stringify({ ok: false, error: 'payload 不是合法 JSON' })
    }
    try {
      const result = await dispatch(this.service, body.action, body)
      return JSON.stringify({ ok: true, result })
    } catch (error) {
      return JSON.stringify({ ok: false, error: error?.message ?? String(error) })
    }
  }
}
