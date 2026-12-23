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
    description: '控制内置 Telegram 专用轻转发器（仅转发 api.telegram.org，不改系统代理/TUN）：sync 拉取订阅，start 启动，stop 停止，status 查看状态，delay 节点测速，select 热切换节点。',
    parameters: {
      action: { type: 'string', description: 'status | sync | start | stop | delay | select' },
      subscriptionUrl: { type: 'string', description: '可选：覆盖订阅链接' },
      node: { type: 'string', description: '可选：固定/测速/热切换的节点名（TG-BEST 表示自动优选）' },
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
        if (act === 'delay') return service.relayDelayTest({ node: args.node })
        if (act === 'select') return service.relaySelectNode({ node: args.node })
        if (act === 'stop') return service.relayStop()
        return { relay: service.relay.status() }
      })
    },
  })

  const sendTool = defineTool({
    name: 'tg_bot_send',
    description: '向 Telegram 发送分级推送或本地文件（免传 token，默认复用已启用机器人凭据）。支持 P0（响铃）/ P1（静音，默认）/ P2（仅落盘归档到 archive/YYYY-MM-DD.md）与 dedupeKey 30 天去重。长文本自动智能拆分并渲染 Telegram HTML。',
    parameters: {
      level: { type: 'string', description: '可选：P0（响铃）| P1（静音，默认）| P2（仅归档不推送）' },
      botId: { type: 'string', description: '可选：指定已注册机器人 id / satoriId / appId / label' },
      chatId: { type: 'string', description: '可选：目标 chat_id（留空使用 defaultOwner 或机器人 owner）' },
      text: { type: 'string', description: '文本内容（支持 Markdown，超长自动按 [1/N] 拆分）' },
      filePath: { type: 'string', description: '可选：要发送的本地文件绝对路径' },
      caption: { type: 'string', description: '可选：文件说明' },
      dedupeKey: { type: 'string', description: '可选：30 天持久化去重键（如 cve:CVE-2026-12345）' },
      token: { type: 'string', description: '可选：显式覆盖 Bot Token（通常无需填写）' },
    },
    output: jsonOutput(),
    async execute(args) {
      return safe(() => service.sendViaTokenOrBot(args))
    },
  })

  return [statusTool, relayTool, sendTool]
}
