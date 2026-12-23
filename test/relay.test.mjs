import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import YAML from 'yaml'
import {
  MihomoTgRelay,
  PureNodeTgRelay,
  buildMihomoConfig,
  createRestartTracker,
  isAllowedTelegramHost,
  isNodeSupportedProxy,
  parseSubscriptionText,
} from '../lib/relay.js'
import { maskUrlSecret } from '../lib/settings.js'

test('isAllowedTelegramHost enforces strict Telegram allowlist', () => {
  assert.equal(isAllowedTelegramHost('api.telegram.org'), true)
  assert.equal(isAllowedTelegramHost('core.telegram.org'), true)
  assert.equal(isAllowedTelegramHost('example.com'), false)
  assert.equal(isAllowedTelegramHost('eviltelegram.org'), false)
  assert.equal(isAllowedTelegramHost('127.0.0.1'), false)
})

test('maskUrlSecret hides query tokens', () => {
  const masked = maskUrlSecret('https://example.com:5000/api/v1/client/subscribe?token=SUPERSECRET')
  assert.ok(!masked.includes('SUPERSECRET'))
  assert.ok(masked.includes('?***'))
})

test('parseSubscriptionText handles Clash YAML and buildMihomoConfig locks down rules', () => {
  const sample = `
proxies:
  - name: HK Trojan
    type: trojan
    server: hk.example.com
    port: 443
    password: pw1
    sni: hk.example.com
  - name: JP VLESS
    type: vless
    server: jp.example.com
    port: 443
    uuid: 11111111-1111-1111-1111-111111111111
`
  const parsed = parseSubscriptionText(sample)
  assert.equal(parsed.format, 'clash-yaml')
  assert.equal(parsed.proxies.length, 2)
  assert.equal(isNodeSupportedProxy(parsed.proxies[0]), true)
  assert.equal(isNodeSupportedProxy(parsed.proxies[1]), false)

  const cfg = YAML.parse(buildMihomoConfig(parsed.proxies, 17891, 'HK Trojan', { controllerPort: 17892, controllerSecret: 'FAKE_CTRL_SECRET' }))
  assert.equal(cfg['bind-address'], '127.0.0.1')
  assert.equal(cfg['mixed-port'], 17891)
  assert.equal(cfg['allow-lan'], false)
  assert.equal(cfg['external-controller'], '127.0.0.1:17892')
  assert.equal(cfg.secret, 'FAKE_CTRL_SECRET')
  assert.equal(cfg['proxy-groups'][0].name, 'TG-AUTO')
  assert.equal(cfg['proxy-groups'][0].type, 'select')
  assert.ok(cfg['proxy-groups'][0].proxies.includes('TG-BEST'))
  assert.ok(cfg['proxy-groups'][0].proxies.includes('HK Trojan'))
  assert.equal(cfg['proxy-groups'][1].name, 'TG-BEST')
  assert.equal(cfg['proxy-groups'][1].type, 'url-test')
  assert.ok(cfg.rules.includes('DOMAIN-SUFFIX,telegram.org,TG-AUTO'))
  assert.equal(cfg.rules.at(-1), 'MATCH,REJECT')
})

test('createRestartTracker applies backoff schedule, 5-in-5m cap, and window reset', () => {
  let fakeNow = 1_000_000
  const tracker = createRestartTracker({ now: () => fakeNow })
  assert.equal(tracker.recordAndGetDelay(), 2000)
  assert.equal(tracker.recordAndGetDelay(), 5000)
  assert.equal(tracker.recordAndGetDelay(), 10_000)
  assert.equal(tracker.recordAndGetDelay(), 20_000)
  assert.equal(tracker.recordAndGetDelay(), 30_000)
  assert.equal(tracker.recordAndGetDelay(), null)
  assert.equal(tracker.count(), 5)

  // Advance past 5-minute window
  fakeNow += 5 * 60 * 1000 + 1
  assert.equal(tracker.count(), 0)
  assert.equal(tracker.recordAndGetDelay(), 2000)
})

test('MihomoTgRelay delayTest and selectNode call local controller with Bearer secret', async () => {
  const seen = []
  const server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const body = Buffer.concat(chunks).toString('utf8')
    seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, body })
    res.statusCode = 200
    res.setHeader('Content-Type', 'application/json')
    if (req.url.includes('/delay')) {
      res.end(JSON.stringify({ delay: 123 }))
      return
    }
    res.end(JSON.stringify({}))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const ctrlPort = server.address().port
  const relay = new MihomoTgRelay('nonexistent', 'nonexistent', [], 17891, '', {
    controllerPort: ctrlPort,
    controllerSecret: 'UNIT_TEST_SECRET',
  })
  try {
    const d = await relay.delayTest('HK Trojan')
    assert.equal(d.ok, true)
    assert.equal(d.node, 'HK Trojan')
    assert.equal(d.delayMs, 123)
    assert.equal(seen[0].method, 'GET')
    assert.equal(seen[0].auth, 'Bearer UNIT_TEST_SECRET')
    assert.ok(seen[0].url.includes('/proxies/HK%20Trojan/delay'))
    assert.ok(seen[0].url.includes('timeout=5000'))
    assert.ok(seen[0].url.includes('https%3A%2F%2Fapi.telegram.org'))

    const s = await relay.selectNode('JP Node')
    assert.equal(s.ok, true)
    assert.equal(s.node, 'JP Node')
    assert.equal(relay.activeNode, 'JP Node')
    assert.equal(seen[1].method, 'PUT')
    assert.equal(seen[1].url, '/proxies/TG-AUTO')
    assert.equal(seen[1].auth, 'Bearer UNIT_TEST_SECRET')
    assert.deepEqual(JSON.parse(seen[1].body), { name: 'JP Node' })
  } finally {
    await new Promise((r) => server.close(r))
  }
})

test('parseSubscriptionText handles Base64 URI lists', () => {
  const raw = [
    'trojan://pass@t1.example.com:443?sni=t1.example.com&type=tcp#Trojan1',
    'socks5://u:p@s1.example.com:1080#Socks1',
    'http://h1.example.com:8080#Http1',
    'vless://uuid@v1.example.com:443#Vless1',
  ].join('\n')
  const encoded = Buffer.from(raw, 'utf8').toString('base64')
  const parsed = parseSubscriptionText(encoded)
  assert.equal(parsed.format, 'uri-list')
  assert.equal(parsed.proxies.length, 4)
  assert.equal(parsed.proxies[0].name, 'Trojan1')
  assert.equal(isNodeSupportedProxy(parsed.proxies[0]), true)
  assert.equal(isNodeSupportedProxy(parsed.proxies[1]), true)
  assert.equal(isNodeSupportedProxy(parsed.proxies[2]), true)
  assert.equal(isNodeSupportedProxy(parsed.proxies[3]), false)
})

test('PureNodeTgRelay rejects non-Telegram hosts with 403 and relays Telegram CONNECT', async () => {
  let seenTarget = ''
  const upstream = net.createServer((sock) => {
    let headDone = false
    sock.on('data', (chunk) => {
      if (!headDone) {
        headDone = true
        seenTarget = chunk.toString('ascii').split('\r\n', 1)[0].split(' ')[1]
        sock.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        return
      }
      sock.write(Buffer.concat([Buffer.from('ECHO:'), chunk]))
    })
  })
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r))
  const upstreamPort = upstream.address().port

  const relay = new PureNodeTgRelay(
    [{ name: 'local-http', type: 'http', server: '127.0.0.1', port: upstreamPort }],
    0,
  )
  await relay.start({ probe: false })

  try {
    const blocked = await new Promise((resolve, reject) => {
      const s = net.connect({ host: '127.0.0.1', port: relay.port }, () => {
        s.write('CONNECT example.com:443 HTTP/1.1\r\nHost: example.com:443\r\n\r\n')
      })
      s.once('data', (d) => { s.destroy(); resolve(d.toString('ascii')) })
      s.once('error', reject)
    })
    assert.ok(blocked.includes('403 Forbidden'))

    const echoed = await new Promise((resolve, reject) => {
      const s = net.connect({ host: '127.0.0.1', port: relay.port }, () => {
        s.write('CONNECT api.telegram.org:443 HTTP/1.1\r\nHost: api.telegram.org:443\r\n\r\n')
      })
      let stage = 0
      s.on('data', (d) => {
        if (stage === 0) {
          assert.ok(d.toString('ascii').includes('200 Connection Established'))
          stage = 1
          s.write('ping-dsh')
          return
        }
        s.destroy()
        resolve(d.toString('ascii'))
      })
      s.once('error', reject)
    })
    assert.equal(echoed, 'ECHO:ping-dsh')
    assert.equal(seenTarget, 'api.telegram.org:443')
  } finally {
    await relay.stop()
    await new Promise((r) => upstream.close(r))
  }
})
