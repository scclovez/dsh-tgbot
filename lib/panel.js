import { PANEL_CSS } from './panel-style.js'

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function stateBadge(state) {
  const kind = state?.kind || 'stopped'
  if (kind === 'running') {
    const label = state.status === 'online' ? '在线' : state.status === 'offline' ? '离线' : '连接中'
    return `<span class="dtg-pill on">${label}</span>`
  }
  if (kind === 'failed') return `<span class="dtg-pill err">失败</span>`
  if (kind === 'starting') return `<span class="dtg-pill">启动中</span>`
  if (kind === 'conflict') return `<span class="dtg-pill err">ID 冲突</span>`
  if (kind === 'unavailable') return `<span class="dtg-pill">平台未就绪</span>`
  return `<span class="dtg-pill">已停止</span>`
}

export function mountPanel(root, call, back = () => {}) {
  const state = {
    tab: 'bots',
    status: null,
    logs: [],
    lastLogId: 0,
    notice: '',
    error: '',
    busy: false,
    draft: {
      label: 'tiansy-tg',
      token: '',
      owner: '',
      cwd: 'D:\\Administrator\\Documents\\code\\dsh-tgbot',
      agentPreset: 'default',
      provider: 'tiansy',
      model: 'qwen4-35b-a3b-abliterated-nvfp4',
      delivery: 'steer',
      prompt: '',
      enabled: true,
    },
    editingBotId: null,
    editDraft: null,
  }
  let disposed = false
  let pollTimer = null

  function setMsg(notice = '', error = '') {
    state.notice = notice
    state.error = error
    render()
  }

  async function loadStatus() {
    try {
      const res = await call('status')
      state.status = res
      if (!state.draft.owner && res?.settings?.defaultOwner) {
        state.draft.owner = res.settings.defaultOwner
      }
      render()
    } catch (err) {
      if (!disposed) setMsg('', err?.message || String(err))
    }
  }

  async function loadLogs() {
    try {
      const res = await call('logs', { since: state.lastLogId })
      const incoming = Array.isArray(res?.lines) ? res.lines : []
      if (incoming.length > 0) {
        state.logs.push(...incoming)
        state.lastLogId = Number(res.nextId || state.lastLogId)
        if (state.tab === 'logs') render()
      }
    } catch { /* ignore polling error */ }
  }

  function buildModelOptionsHtml(selectedProvider, selectedModel) {
    const suggestions = state.status?.modelSuggestions || []
    if (!suggestions.length) return ''
    const curKey = `${selectedProvider}::${selectedModel}`
    const opts = suggestions.map((m) => {
      const key = `${m.provider}::${m.model}`
      const label = `${m.provider} / ${m.name || m.model}`
      return `<option value="${esc(key)}" ${key === curKey ? 'selected' : ''}>${esc(label)}</option>`
    }).join('')
    return `<option value="">-- 快速填充已配置模型 --</option>${opts}`
  }

  function renderEditBotForm(b) {
    const e = state.editDraft
    if (!e) return ''
    const modelOpts = buildModelOptionsHtml(e.provider, e.model)
    return `<div class="dtg-edit-box">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <b>编辑机器人配置：${esc(b.label)}</b>
        <span style="color:var(--tertiary);font-size:12px;">satoriId: ${esc(b.satoriId)}</span>
      </div>
      <div class="dtg-grid">
        <label class="dtg-field"><span>名称</span><input data-edit="label" value="${esc(e.label)}" /></label>
        <label class="dtg-field"><span>白名单用户 ID（多个用逗号分隔）</span><input data-edit="owner" value="${esc(e.owner)}" placeholder="9141412288" /></label>
        ${modelOpts ? `<label class="dtg-field dtg-field-full"><span>快速选择已配置模型（选中自动填入下方 Provider / Model）</span><select data-edit-preset-model="1">${modelOpts}</select></label>` : ''}
        <label class="dtg-field"><span>Agent Preset</span><input data-edit="agentPreset" value="${esc(e.agentPreset)}" /></label>
        <label class="dtg-field"><span>Provider / Model</span>
          <div style="display:flex;gap:8px;">
            <input data-edit="provider" value="${esc(e.provider)}" placeholder="tiansy" style="width:40%;" />
            <input data-edit="model" value="${esc(e.model)}" placeholder="model-id" />
          </div>
        </label>
        <label class="dtg-field"><span>工作目录（cwd）</span><input data-edit="cwd" value="${esc(e.cwd)}" /></label>
        <label class="dtg-field"><span>消息投递方式（delivery）</span>
          <select data-edit="delivery">
            <option value="steer" ${e.delivery === 'steer' ? 'selected' : ''}>steer（推荐：实时插话引导）</option>
            <option value="followup" ${e.delivery === 'followup' ? 'selected' : ''}>followup（排队跟进）</option>
            <option value="inject" ${e.delivery === 'inject' ? 'selected' : ''}>inject（直接注入上下文）</option>
          </select>
        </label>
        <label class="dtg-field dtg-field-full"><span>专属人设与指令提示词（<code>dispatch.prompt</code>，留空使用 DSHU 默认 IM 提示词）</span>
          <textarea data-edit="prompt" placeholder="留空使用 DSHU 默认 IM 调度提示词；可填写专属角色设定、回复风格、职责范围等">${esc(e.prompt)}</textarea>
        </label>
        <label class="dtg-field dtg-field-full"><span>更换 Bot Token（可选，留空不修改）</span><input data-edit="token" type="password" value="${esc(e.token)}" placeholder="仅需更换 Token 时填写" /></label>
      </div>
      <div class="dtg-actions" style="margin-top:12px;justify-content:flex-end;">
        <button class="sm" data-action="cancelEditBot">取消</button>
        <button class="sm primary" data-action="saveEditBot" data-id="${esc(b.id)}">保存修改</button>
      </div>
    </div>`
  }

  function renderBotsTab() {
    const bots = state.status?.bots || []
    const rows = bots.length
      ? bots.map((b) => {
          const disp = b.access?.dispatch
          const meta = [
            `satoriId: ${b.satoriId}`,
            b.owner ? `Owner: ${b.owner}` : 'Owner: 未限制',
            disp ? `Agent: ${disp.agentPreset} / ${disp.provider}:${disp.model}` : '未绑定 Agent',
            stateBadge(b.state),
          ].join(' · ')
          const cwdLine = disp?.cwd
            ? `<div class="dtg-bot-meta">cwd: <code>${esc(disp.cwd)}</code> · delivery: ${esc(disp.delivery || 'steer')}</div>`
            : ''
          const promptLine = disp?.prompt
            ? `<div class="dtg-bot-meta">自定义人设提示词：${esc(disp.prompt.slice(0, 80))}${disp.prompt.length > 80 ? '...' : ''}</div>`
            : ''
          const errLine = b.state?.kind === 'failed' && b.state.error
            ? `<div class="dtg-bot-meta" style="color:var(--err)">错误：${esc(b.state.error)}</div>`
            : ''
          const editBox = state.editingBotId === b.id ? renderEditBotForm(b) : ''
          return `<div class="dtg-bot" style="flex-direction:column;align-items:stretch;">
            <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:14px;flex-wrap:wrap;">
              <div>
                <b>${esc(b.label)}</b>
                <div class="dtg-bot-meta">${meta}</div>
                ${cwdLine}
                ${promptLine}
                ${errLine}
              </div>
              <div class="dtg-actions">
                <button class="sm" data-action="openEditBot" data-id="${esc(b.id)}">${state.editingBotId === b.id ? '收起编辑' : '编辑模型/人设'}</button>
                <button class="sm" data-action="toggleBot" data-id="${esc(b.id)}" data-enabled="${b.enabled ? '0' : '1'}">${b.enabled ? '停用' : '启用'}</button>
                <button class="sm" data-action="checkBot" data-id="${esc(b.id)}">检查</button>
                <button class="sm danger" data-action="removeBot" data-id="${esc(b.id)}">删除</button>
              </div>
            </div>
            ${editBox}
          </div>`
        }).join('')
      : `<div class="dtg-empty">还没有已注册的 Telegram 机器人，在下方填入 Token 即可一键创建并接入 DSHU。</div>`

    const d = state.draft
    const draftModelOpts = buildModelOptionsHtml(d.provider, d.model)
    return `
      <div class="dtg-card">
        <h2>已注册机器人（imConnector）</h2>
        ${rows}
      </div>
      <div class="dtg-card">
        <h2>添加 Telegram 机器人</h2>
        <div class="dtg-grid">
          <label class="dtg-field"><span>名称</span><input data-draft="label" value="${esc(d.label)}" placeholder="tiansy-tg" /></label>
          <label class="dtg-field"><span>Bot Token（自动提取 appId）</span><input data-draft="token" type="password" value="${esc(d.token)}" placeholder="123456789:AAH..." /></label>
          <label class="dtg-field"><span>白名单用户 ID（Owner）</span><input data-draft="owner" value="${esc(d.owner)}" placeholder="9141412288" /></label>
          <label class="dtg-field"><span>Agent 工作目录（cwd）</span><input data-draft="cwd" value="${esc(d.cwd)}" /></label>
          ${draftModelOpts ? `<label class="dtg-field dtg-field-full"><span>快速选择已配置模型（选中自动填入下方 Provider / Model）</span><select data-draft-preset-model="1">${draftModelOpts}</select></label>` : ''}
          <label class="dtg-field"><span>Preset</span><input data-draft="agentPreset" value="${esc(d.agentPreset)}" /></label>
          <label class="dtg-field"><span>Provider / Model</span>
            <div style="display:flex;gap:8px;">
              <input data-draft="provider" value="${esc(d.provider)}" placeholder="tiansy" style="width:40%;" />
              <input data-draft="model" value="${esc(d.model)}" placeholder="model-id" />
            </div>
          </label>
          <label class="dtg-field dtg-field-full"><span>专属人设提示词（<code>dispatch.prompt</code>，可选，留空用默认）</span>
            <textarea data-draft="prompt" placeholder="留空使用 DSHU 默认 IM 调度提示词；可填写专属角色设定、回复风格、职责范围等">${esc(d.prompt || '')}</textarea>
          </label>
        </div>
        <div class="dtg-actions" style="margin-top:14px;justify-content:space-between;">
          <label class="dtg-toggle"><input type="checkbox" data-draft="enabled" ${d.enabled ? 'checked' : ''} /> 创建后立即启用</label>
          <div class="dtg-actions">
            <button data-action="testDraftTG">测试连通</button>
            <button data-action="pingDraftTG">发测试消息</button>
            <button class="primary" data-action="createBot">创建并接入</button>
          </div>
        </div>
      </div>`
  }

  function renderRelayTab() {
    const s = state.status?.settings || {}
    const r = state.status?.relay || {}
    const protos = Object.entries(r.protocols || {}).map(([k, v]) => `${k}:${v}`).join(', ') || '无'
    const nodeOpts = (r.nodes || []).map((n) => `<option value="${esc(n.name)}">${esc(n.type)}</option>`).join('')
    return `
      <div class="dtg-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:12px;">
          <div>
            <h2 style="margin:0;">TG 专用轻转发（免装代理软件）</h2>
            <p>仅放行 <code>api.telegram.org</code> / <code>*.telegram.org</code>，不改 Windows 系统代理、不建 TUN 网卡。</p>
          </div>
          <span class="dtg-pill ${r.running ? 'on' : ''}">${r.running ? `运行中 · ${esc(r.engine)} · :${r.port}` : '未运行'}</span>
        </div>
        <div class="dtg-grid">
          <label class="dtg-field"><span>节点订阅链接</span><input data-cfg="subscriptionUrl" type="password" value="${esc(s.subscriptionUrl || '')}" placeholder="https://.../subscribe?token=..." /></label>
          <label class="dtg-field"><span>本地监听端口（127.0.0.1）</span><input data-cfg="relayPort" type="number" value="${esc(s.relayPort ?? 17891)}" /></label>
          <label class="dtg-field"><span>转发引擎</span>
            <select data-cfg="relayEngine">
              <option value="auto" ${s.relayEngine === 'auto' ? 'selected' : ''}>auto（有 mihomo.exe 用 mihomo，否则纯 Node）</option>
              <option value="node" ${s.relayEngine === 'node' ? 'selected' : ''}>node（仅 trojan-tcp / socks5 / http）</option>
              <option value="mihomo" ${s.relayEngine === 'mihomo' ? 'selected' : ''}>mihomo（需 mihomo.exe）</option>
            </select>
          </label>
          <label class="dtg-field"><span>固定节点名（留空自动优选）</span>
            <input data-cfg="relayNode" list="dtg-node-list" value="${esc(s.relayNode || '')}" placeholder="自动测速优选" />
            <datalist id="dtg-node-list">${nodeOpts}</datalist>
          </label>
          <label class="dtg-field"><span>手动代理覆盖（可选，留空用轻转发）</span><input data-cfg="manualProxyUrl" value="${esc(s.manualProxyUrl || '')}" placeholder="http://127.0.0.1:7890" /></label>
          <label class="dtg-field"><span>TG API 基址（支持 Cloudflare Worker）</span><input data-cfg="apiBase" value="${esc(s.apiBase || 'https://api.telegram.org')}" /></label>
          <label class="dtg-field"><span>默认 Owner User ID</span><input data-cfg="defaultOwner" value="${esc(s.defaultOwner || '')}" placeholder="9141412288" /></label>
          <div class="dtg-field" style="justify-content:center;gap:8px;padding-top:14px;">
            <label class="dtg-toggle"><input type="checkbox" data-cfg="relayEnabled" ${s.relayEnabled !== false ? 'checked' : ''} /> 启用 TG 专用轻转发</label>
            <label class="dtg-toggle"><input type="checkbox" data-cfg="subVerifySsl" ${s.subVerifySsl ? 'checked' : ''} /> 校验订阅 SSL 证书</label>
            <label class="dtg-toggle"><input type="checkbox" data-cfg="autoStartRelay" ${s.autoStartRelay ? 'checked' : ''} /> DSHU 启动时自动拉起轻转发</label>
          </div>
        </div>
        <p style="margin-top:12px;">已缓存节点：<b>${r.nodeCount || 0}</b>（纯 Node 可直连 ${r.nodeSupported || 0}） · 协议：<code>${esc(protos)}</code> · mihomo.exe：<b>${r.mihomoPresent ? '已就绪' : '未安装'}</b></p>
        ${r.lastError ? `<div class="dtg-msg err" style="margin-top:10px;margin-bottom:0;">${esc(r.lastError)}</div>` : ''}
        <div class="dtg-actions" style="margin-top:14px;">
          <button class="primary" data-action="saveSettings">保存设置</button>
          <button data-action="relaySync">拉取订阅</button>
          <button data-action="relayStart" ${r.running ? 'disabled' : ''}>启动轻转发</button>
          <button class="danger" data-action="relayStop" ${r.running ? '' : 'disabled'}>停止轻转发</button>
        </div>
      </div>`
  }

  function renderLogsTab() {
    const text = state.logs.length
      ? state.logs.map((l) => `[${l.ts}] ${l.text}`).join('\n')
      : '暂无日志。拉取订阅、启动轻转发或创建机器人后这里会实时显示输出。'
    return `
      <div class="dtg-card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <h2 style="margin:0;">运行日志</h2>
          <div class="dtg-actions">
            <button class="sm" data-action="refreshLogs">刷新</button>
            <button class="sm" data-action="clearLogs">清空</button>
          </div>
        </div>
        <pre class="dtg-logs">${esc(text)}</pre>
      </div>`
  }

  function render() {
    if (disposed) return
    const r = state.status?.relay || {}
    const bots = state.status?.bots || []
    const onlineCount = bots.filter((b) => b.state?.kind === 'running' && b.state?.status === 'online').length
    const msgHtml = state.error
      ? `<div class="dtg-msg err">${esc(state.error)}</div>`
      : state.notice
        ? `<div class="dtg-msg ok">${esc(state.notice)}</div>`
        : ''
    const body = state.tab === 'bots' ? renderBotsTab() : state.tab === 'relay' ? renderRelayTab() : renderLogsTab()
    root.innerHTML = `<style>${PANEL_CSS}</style><div class="dtg">
      <button class="dtg-back" data-action="back">← 返回对话</button>
      <div class="dtg-top">
        <div>
          <h1>Telegram 机器人</h1>
          <p>原生接入 DSHU <code>imConnector</code> 与内置 TG 专用轻转发（状态目录：<code>${esc(state.status?.homeDir || '...')}</code>）</p>
        </div>
        <div class="dtg-actions">
          <button data-action="refresh">刷新</button>
        </div>
      </div>
      <div class="dtg-stats">
        <div class="dtg-stat"><strong>${bots.length} 个（在线 ${onlineCount}）</strong><span>Telegram 机器人</span></div>
        <div class="dtg-stat"><strong>${r.running ? `${esc(r.engine)} · :${r.port}` : '未运行'}</strong><span>TG 专用轻转发</span></div>
        <div class="dtg-stat"><strong>${state.status?.connectorReady ? '已就绪' : '等待中'}</strong><span>imConnector 服务</span></div>
      </div>
      ${msgHtml}
      <div class="dtg-tabs">
        <button class="${state.tab === 'bots' ? 'active' : ''}" data-tab="bots">机器人</button>
        <button class="${state.tab === 'relay' ? 'active' : ''}" data-tab="relay">轻转发与网络</button>
        <button class="${state.tab === 'logs' ? 'active' : ''}" data-tab="logs">日志</button>
      </div>
      ${body}
    </div>`
  }

  function collectSettings() {
    const patch = {}
    root.querySelectorAll('[data-cfg]').forEach((el) => {
      const k = el.dataset.cfg
      patch[k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value.trim()
    })
    return patch
  }

  function collectDraft() {
    root.querySelectorAll('[data-draft]').forEach((el) => {
      const k = el.dataset.draft
      state.draft[k] = el.type === 'checkbox' ? el.checked : el.value
    })
    if (state.editDraft) {
      root.querySelectorAll('[data-edit]').forEach((el) => {
        const k = el.dataset.edit
        state.editDraft[k] = el.type === 'checkbox' ? el.checked : el.value
      })
    }
  }

  function onChange(event) {
    const el = event.target
    if (el.dataset?.draftPresetModel && el.value.includes('::')) {
      const [provider, model] = el.value.split('::')
      collectDraft()
      state.draft.provider = provider
      state.draft.model = model
      render()
      return
    }
    if (el.dataset?.editPresetModel && el.value.includes('::') && state.editDraft) {
      const [provider, model] = el.value.split('::')
      collectDraft()
      state.editDraft.provider = provider
      state.editDraft.model = model
      render()
    }
  }

  async function onClick(event) {
    const tabBtn = event.target.closest('[data-tab]')
    if (tabBtn) {
      collectDraft()
      state.tab = tabBtn.dataset.tab
      render()
      if (state.tab === 'logs') await loadLogs()
      return
    }
    const btn = event.target.closest('[data-action]')
    if (!btn || state.busy) return
    const action = btn.dataset.action
    if (action === 'back') { back(); return }
    if (action === 'refresh') { await loadStatus(); return }
    if (action === 'refreshLogs') { await loadLogs(); return }

    collectDraft()
    state.busy = true
    try {
      if (action === 'clearLogs') {
        await call('clearLogs')
        state.logs = []
        state.lastLogId = 0
        setMsg('日志已清空')
      } else if (action === 'saveSettings') {
        await call('saveSettings', { settings: collectSettings() })
        await loadStatus()
        setMsg('设置已保存')
      } else if (action === 'relaySync') {
        const cfg = collectSettings()
        await call('saveSettings', { settings: cfg })
        const res = await call('relaySync', cfg)
        await loadStatus()
        await loadLogs()
        setMsg(res.ok ? res.detail : '', res.ok ? '' : res.detail)
      } else if (action === 'relayStart') {
        const cfg = collectSettings()
        await call('saveSettings', { settings: cfg })
        const res = await call('relayStart', cfg)
        await loadStatus()
        await loadLogs()
        setMsg(res.ok ? res.detail : '', res.ok ? '' : res.detail)
      } else if (action === 'relayStop') {
        const res = await call('relayStop')
        await loadStatus()
        await loadLogs()
        setMsg(res.detail)
      } else if (action === 'testDraftTG' || action === 'pingDraftTG') {
        const res = await call('testTelegram', {
          token: state.draft.token,
          pingChatId: action === 'pingDraftTG' ? state.draft.owner : undefined,
        })
        await loadLogs()
        setMsg(res.detail)
      } else if (action === 'openEditBot') {
        const id = btn.dataset.id
        if (state.editingBotId === id) {
          state.editingBotId = null
          state.editDraft = null
          render()
          return
        }
        const bot = (state.status?.bots || []).find((b) => b.id === id)
        if (!bot) return
        const disp = bot.access?.dispatch || {}
        const users = Array.isArray(bot.access?.users) ? bot.access.users : []
        state.editingBotId = id
        state.editDraft = {
          label: bot.label || '',
          owner: users.length > 0 ? users.join(', ') : (bot.owner || ''),
          agentPreset: disp.agentPreset || 'default',
          provider: disp.provider || 'tiansy',
          model: disp.model || '',
          cwd: disp.cwd || '',
          delivery: disp.delivery || 'steer',
          prompt: disp.prompt || '',
          token: '',
        }
        render()
      } else if (action === 'cancelEditBot') {
        state.editingBotId = null
        state.editDraft = null
        render()
      } else if (action === 'saveEditBot') {
        const id = btn.dataset.id
        const e = state.editDraft
        if (!e) return
        await call('updateBotProfile', {
          id,
          profile: {
            label: e.label,
            owner: e.owner,
            agentPreset: e.agentPreset,
            provider: e.provider,
            model: e.model,
            cwd: e.cwd,
            delivery: e.delivery,
            prompt: e.prompt,
            token: e.token,
          },
        })
        state.editingBotId = null
        state.editDraft = null
        await loadStatus()
        await loadLogs()
        setMsg('已保存专属模型 / 工作目录 / 人设提示词配置')
      } else if (action === 'createBot') {
        const d = state.draft
        await call('createBot', {
          label: d.label,
          token: d.token,
          owner: d.owner,
          enabled: d.enabled,
          dispatch: {
            agentPreset: d.agentPreset.trim() || 'default',
            provider: d.provider.trim(),
            model: d.model.trim(),
            cwd: d.cwd.trim(),
            delivery: d.delivery || 'steer',
            prompt: (d.prompt || '').trim(),
          },
        })
        state.draft.token = ''
        await loadStatus()
        await loadLogs()
        setMsg('已创建并接入 Telegram 机器人')
      } else if (action === 'toggleBot') {
        const enabled = btn.dataset.enabled === '1'
        await call('updateBot', { id: btn.dataset.id, patch: { enabled } })
        await loadStatus()
        setMsg(enabled ? '已启用机器人' : '已停用机器人')
      } else if (action === 'checkBot') {
        const res = await call('checkBot', { id: btn.dataset.id })
        setMsg(
          res.kind === 'ready' ? '检查通过：Token 有效且可连通 Telegram API' : '',
          res.kind === 'ready' ? '' : (res.error || (res.issues || []).map((i) => i.message).join('; ') || res.kind),
        )
      } else if (action === 'removeBot') {
        await call('removeBot', { id: btn.dataset.id })
        await loadStatus()
        setMsg('已删除机器人')
      }
    } catch (err) {
      setMsg('', err?.message || String(err))
    } finally {
      state.busy = false
    }
  }

  root.addEventListener('click', onClick)
  root.addEventListener('change', onChange)
  render()
  void loadStatus().then(() => loadLogs())
  pollTimer = setInterval(() => {
    if (!disposed && state.tab === 'logs') void loadLogs()
  }, 2500)

  return () => {
    disposed = true
    if (pollTimer) clearInterval(pollTimer)
    root.removeEventListener('click', onClick)
    root.removeEventListener('change', onChange)
    root.innerHTML = ''
  }
}
