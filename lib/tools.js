/** Agent-facing DSHU tools for checking, messaging, and controlling the TG relay. */
import { defineTool } from '@deepseek-ai/dsh-tools'

const jsonOutput = () => ({
  schema: { type: 'json' },
  render: (_args, value) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value ?? null, null, 2) }],
})

async function safe(action) {
  try {
    return { ok: true, ...(await action()) }
  } catch (error) {
    return { ok: false, error: error?.message ?? String(error) }
  }
}

export function createTools(service) {
  const statusTool = defineTool({
    name: 'tg_bot_status',
    description: '查看 Telegram 机器人插件状态：已注册机器人、运行状态、TG 专用轻转发状态与当前订阅节点统计。',
    parameters: {},
    output: jsonOutput(),
    async execute() {
      return safe(async () => ({ status: await service.status() }))
    },
  })

  const relayTool = defineTool({
    name: 'tg_bot_relay',
    description: '控制内置 Telegram 专用轻转发器（仅转发 api.telegram.org，不改系统代理/TUN）：sync 拉取订阅，start 启动，stop 停止，status 查看状态。',
    parameters: {
      action: { type: 'string', description: 'status | sync | start | stop' },
      subscriptionUrl: { type: 'string', description: '可选：覆盖订阅链接' },
      node: { type: 'string', description: '可选：固定节点名' },
    },
    output: jsonOutput(),
    async execute(args) {
      return safe(async () => {
        const act = String(args.action || 'status').toLowerCase()
        if (act === 'sync') return service.relaySync(args.subscriptionUrl ? { subscriptionUrl: args.subscriptionUrl } : {})
        if (act === 'start') {
          return service.relayStart({
            ...(args.subscriptionUrl ? { subscriptionUrl: args.subscriptionUrl } : {}),
            ...(args.node ? { relayNode: args.node } : {}),
          })
        }
        if (act === 'stop') return service.relayStop()
        return { relay: service.relay.status() }
      })
    },
  })

  const sendTool = defineTool({
    name: 'tg_bot_send',
    description: '向指定 Telegram Chat ID 发送文本或本地文件（需要传入 token，或先在「Telegram 机器人」面板配置）。',
    parameters: {
      token: { type: 'string', description: 'Telegram Bot Token' },
      chatId: { type: 'string', description: '目标 chat_id（留空使用设置中的 defaultOwner）' },
      text: { type: 'string', description: '文本内容' },
      filePath: { type: 'string', description: '可选：要发送的本地文件绝对路径' },
      caption: { type: 'string', description: '可选：文件说明' },
    },
    output: jsonOutput(),
    async execute(args) {
      return safe(() => service.sendViaTokenOrBot(args))
    },
  })

  return [statusTool, relayTool, sendTool]
}
