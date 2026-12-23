/** Action dispatcher shared by the Typert gateway and unit tests. */
export async function dispatch(service, action, data = {}) {
  switch (action) {
    case 'status':
      return service.status()
    case 'settings':
      return service.readSettings()
    case 'saveSettings':
      return service.updateSettings(data.settings || data.values || {})
    case 'bots':
      return service.listBots()
    case 'createBot':
      return service.createBot(data.bot || data)
    case 'updateBot':
      return service.updateBot(data.id, data.patch || {})
    case 'updateBotProfile':
      return service.updateBotProfile(data.id, data.profile || data)
    case 'setBotSecret':
      return service.setBotSecret(data.id, data.secret)
    case 'removeBot':
      return service.removeBot(data.id)
    case 'checkBot':
      return service.checkBot(data.id)
    case 'testTelegram':
      return service.testTelegram(data)
    case 'sendPing':
      return service.sendViaTokenOrBot(data)
    case 'relaySync':
      return service.relaySync(data)
    case 'relayStart':
      return service.relayStart(data)
    case 'relayDelayTest':
      return service.relayDelayTest(data)
    case 'relaySelectNode':
      return service.relaySelectNode(data)
    case 'relayStop':
      return service.relayStop()
    case 'logs':
      return service.logs.list(data.since || 0)
    case 'clearLogs':
      service.logs.clear()
      return { ok: true }
    default:
      throw new Error(`未知操作: ${action}`)
  }
}
