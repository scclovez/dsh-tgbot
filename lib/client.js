window.__ModuleLoader__.load({id:'dsh-tgbot',factory(require){
const React=require('react');
const PANEL_CSS = `
.dtg{--text:var(--dsw-alias-label-primary,#e6e9f2);--muted:var(--dsw-alias-label-secondary,#929ab0);--tertiary:var(--dsw-alias-label-tertiary,#6d7589);--line:var(--dsw-alias-border-l2,#2a3142);--surface:var(--dsw-alias-bg-layer-3,#171a23);--input:var(--dsw-alias-bg-layer-1,#0f1117);--hover:var(--dsw-alias-interactive-bg-hover,#252b3b);--accent:var(--dsw-alias-state-business-primary,#4d6bfe);--on-accent:var(--dsw-alias-state-business-on-primary,#fff);--ok:var(--dsw-alias-state-success-primary,#2ecc71);--err:var(--dsw-alias-state-error-primary,#ff5c6c);box-sizing:border-box;height:100%;overflow:auto;display:flex;flex-direction:column;align-items:center;padding:24px clamp(20px,4vw,44px) 48px;color:var(--text);font:inherit;font-size:13px;line-height:20px}
.dtg>*{width:100%;max-width:900px;flex-shrink:0}
.dtg *{box-sizing:border-box}
.dtg h1{margin:0;font-size:20px;font-weight:550;line-height:28px}
.dtg h2{margin:0 0 12px;font-size:14px;font-weight:550;line-height:22px}
.dtg p{margin:4px 0 0;color:var(--muted);font-size:12.5px}
.dtg code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px}
.dtg-top{display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap;margin:10px 0 18px}
.dtg-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dtg button{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:32px;padding:5px 12px;border:1px solid var(--line);border-radius:7px;background:transparent;color:var(--text);font:inherit;font-size:12.5px;cursor:pointer;white-space:nowrap}
.dtg button:hover:not(:disabled){background:var(--hover)}
.dtg button:disabled{opacity:.45;cursor:default}
.dtg button.primary{background:var(--accent);border-color:transparent;color:var(--on-accent)}
.dtg button.primary:hover:not(:disabled){filter:brightness(.94)}
.dtg button.danger{color:var(--err)}
.dtg button.sm{min-height:27px;padding:3px 9px;font-size:12px}
.dtg-back{border:0!important;padding:0!important;min-height:20px!important;color:var(--tertiary)!important;justify-content:flex-start!important}
.dtg-back:hover{background:transparent!important;color:var(--text)!important}
.dtg-tabs{display:flex;gap:4px;border-bottom:1px solid var(--line);margin-bottom:18px;flex-wrap:wrap}
.dtg-tabs button{border:0;border-bottom:2px solid transparent;border-radius:0;margin-bottom:-1px;color:var(--muted);padding:7px 12px}
.dtg-tabs button.active{color:var(--text);border-bottom-color:var(--accent);font-weight:550}
.dtg-card{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:16px 18px;margin-bottom:16px}
.dtg-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 16px}
.dtg-field{display:flex;flex-direction:column;gap:5px;min-width:0}
.dtg-field>span{font-size:12px;color:var(--muted);font-weight:500}
.dtg input:not([type=checkbox]),.dtg select,.dtg textarea{width:100%;height:34px;padding:6px 10px;border:1px solid var(--line);border-radius:7px;background:var(--input);color:var(--text);font:inherit;font-size:12.5px;outline:none}
.dtg textarea{height:auto;min-height:92px;padding:8px 10px;resize:vertical;line-height:1.5}
.dtg input:not([type=checkbox]):focus,.dtg select:focus,.dtg textarea:focus{border-color:var(--accent)}
.dtg-edit-box{margin-top:12px;padding:14px;border:1px solid var(--line);border-radius:9px;background:var(--input)}
.dtg-field-full{grid-column:1/-1}
.dtg-toggle{display:flex;align-items:center;gap:8px;font-size:12.5px;color:var(--text);cursor:pointer}
.dtg-msg{padding:9px 12px;border-radius:8px;border:1px solid var(--line);margin-bottom:14px;font-size:12px;white-space:pre-wrap;overflow-wrap:anywhere}
.dtg-msg.ok{color:var(--ok);border-color:color-mix(in srgb,var(--ok) 30%,transparent);background:color-mix(in srgb,var(--ok) 8%,transparent)}
.dtg-msg.err{color:var(--err);border-color:color-mix(in srgb,var(--err) 30%,transparent);background:color-mix(in srgb,var(--err) 8%,transparent)}
.dtg-conflict{padding:11px 14px;border-radius:9px;border:1px solid color-mix(in srgb,var(--err) 55%,transparent);background:color-mix(in srgb,var(--err) 14%,transparent);color:var(--err);margin-bottom:14px;font-size:12.5px;line-height:1.5;overflow-wrap:anywhere}
.dtg-conflict strong{display:block;font-weight:600;margin-bottom:2px}
.dtg-pill{display:inline-flex;align-items:center;gap:6px;padding:2px 9px;border-radius:999px;font-size:11.5px;background:var(--hover);color:var(--muted)}
.dtg-pill.on{color:var(--ok);background:color-mix(in srgb,var(--ok) 12%,transparent)}
.dtg-pill.err{color:var(--err);background:color-mix(in srgb,var(--err) 12%,transparent)}
.dtg-bot{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;padding:12px 0;border-bottom:1px solid var(--line)}
.dtg-bot:last-child{border-bottom:0;padding-bottom:0}
.dtg-bot-meta{color:var(--tertiary);font-size:12px;margin-top:3px;overflow-wrap:anywhere}
.dtg-empty{padding:22px;text-align:center;color:var(--tertiary);border:1px dashed var(--line);border-radius:8px;font-size:12.5px}
.dtg-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-bottom:16px}
.dtg-stat{background:var(--surface);border:1px solid var(--line);border-radius:9px;padding:12px 14px}
.dtg-stat strong{display:block;font-size:14.5px;font-weight:550;overflow-wrap:anywhere}
.dtg-stat span{display:block;font-size:11.5px;color:var(--tertiary);margin-top:2px}
.dtg-logs{margin:0;padding:12px;border:1px solid var(--line);border-radius:8px;background:var(--dsw-alias-markdown-code-block,var(--input));font:12px/18px ui-monospace,SFMono-Regular,Consolas,monospace;max-height:460px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere}
@media(max-width:720px){.dtg-grid{grid-template-columns:1fr}.dtg-stats{grid-template-columns:1fr}.dtg-bot{flex-direction:column}}
`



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

const RECOMMENDED_IM_PROMPT = '【重要】你正在通过 Telegram 与用户对话，你的普通回复文本只会留在本地会话中，用户完全看不到！每次收到用户消息后，无论内容长短，都必须调用 im_reply（或 im_send）工具把回复内容发回给用户，禁止只输出普通文本而不调用 im_reply。'

function normPathKey(p) {
  return String(p ?? '').trim().replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase()
}

function parseToolList(text) {
  return String(text ?? '').split(/[,，\s]+/).map((item) => item.trim()).filter(Boolean)
}

function mountPanel(root, call, back = () => {}) {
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
      cwd: '',
      cwdCustom: false,
      agentPreset: '',
      provider: '',
      model: '',
      delivery: 'steer',
      prompt: '',
      toolsAllow: '',
      enabled: true,
    },
    editingBotId: null,
    editDraft: null,
    nodeLatency: null,
  }
  let disposed = false
  let pollTimer = null

  function setMsg(notice = '', error = '') {
    state.notice = notice
    state.error = error
    render()
  }

  function choices() {
    return state.status?.dispatchChoices || {
      defaultPreset: 'standard',
      presets: [{ id: 'standard', name: 'standard', isDefault: true }],
      defaultModel: null,
      providers: [],
      workspaces: [],
      deliveries: [
        { id: 'steer', name: 'steer（推荐：实时插话引导）' },
        { id: 'followup', name: 'followup（排队跟进）' },
        { id: 'inject', name: 'inject（直接注入上下文）' },
      ],
    }
  }

  function modelsForProvider(providerId) {
    const prov = (choices().providers || []).find((p) => p.id === providerId)
    return Array.isArray(prov?.models) ? prov.models : []
  }

  function syncDraftDefaults(res) {
    const c = res?.dispatchChoices
    if (!c) return
    if (!state.draft.agentPreset) {
      state.draft.agentPreset = c.defaultPreset || c.presets?.[0]?.id || 'standard'
    }
    if (!state.draft.provider) {
      state.draft.provider = c.defaultModel?.provider || c.providers?.[0]?.id || ''
    }
    if (!state.draft.model) {
      const pModels = (c.providers || []).find((p) => p.id === state.draft.provider)?.models || []
      if (c.defaultModel?.provider === state.draft.provider && c.defaultModel?.model) {
        state.draft.model = c.defaultModel.model
      } else {
        state.draft.model = pModels[0]?.id || ''
      }
    }
    if (!state.draft.cwd && !state.draft.cwdCustom) {
      state.draft.cwd = c.workspaces?.[0]?.path || ''
    }
  }

  async function loadStatus() {
    try {
      const res = await call('status')
      state.status = res
      if (!state.draft.owner && res?.settings?.defaultOwner) {
        state.draft.owner = res.settings.defaultOwner
      }
      syncDraftDefaults(res)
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

  function renderPresetSelect(attr, currentVal) {
    const list = choices().presets || []
    const cur = String(currentVal || '').trim()
    const hasCur = !cur || list.some((p) => p.id === cur)
    const opts = []
    if (!hasCur) {
      opts.push(`<option value="${esc(cur)}" selected>${esc(cur)}（当前保存值，建议改选客户端模式）</option>`)
    }
    for (const p of list) {
      const tags = []
      if (p.isDefault) tags.push('默认')
      if (p.broken) tags.push('不可用')
      const suffix = tags.length ? ` [${tags.join('·')}]` : ''
      const label = p.name && p.name !== p.id ? `${p.name} (${p.id})${suffix}` : `${p.id}${suffix}`
      opts.push(`<option value="${esc(p.id)}" ${p.id === cur ? 'selected' : ''}>${esc(label)}</option>`)
    }
    return `<select ${attr}>${opts.join('')}</select>`
  }

  function renderProviderSelect(attr, currentProvider) {
    const list = choices().providers || []
    const cur = String(currentProvider || '').trim()
    const hasCur = !cur || list.some((p) => p.id === cur)
    const opts = []
    if (list.length === 0 && !cur) {
      opts.push(`<option value="">（未检测到可用 Provider）</option>`)
    }
    if (!hasCur) {
      opts.push(`<option value="${esc(cur)}" selected>${esc(cur)}（当前保存值）</option>`)
    }
    for (const p of list) {
      const label = p.name && p.name !== p.id ? `${p.name} (${p.id})` : p.id
      opts.push(`<option value="${esc(p.id)}" ${p.id === cur ? 'selected' : ''}>${esc(label)}</option>`)
    }
    return `<select ${attr}>${opts.join('')}</select>`
  }

  function renderModelSelect(attr, currentProvider, currentModel) {
    const list = modelsForProvider(currentProvider)
    const cur = String(currentModel || '').trim()
    const hasCur = !cur || list.some((m) => m.id === cur)
    const opts = []
    if (list.length === 0 && !cur) {
      opts.push(`<option value="">（当前 Provider 暂无模型列表）</option>`)
    }
    if (!hasCur) {
      opts.push(`<option value="${esc(cur)}" selected>${esc(cur)}（当前保存值）</option>`)
    }
    for (const m of list) {
      const label = m.name && m.name !== m.id ? `${m.name} (${m.id})` : m.id
      opts.push(`<option value="${esc(m.id)}" ${m.id === cur ? 'selected' : ''}>${esc(label)}</option>`)
    }
    return `<select ${attr}>${opts.join('')}</select>`
  }

  function renderDeliverySelect(attr, currentDelivery) {
    const list = choices().deliveries || [
      { id: 'steer', name: 'steer（推荐：实时插话引导）' },
      { id: 'followup', name: 'followup（排队跟进）' },
      { id: 'inject', name: 'inject（直接注入上下文）' },
    ]
    const cur = String(currentDelivery || 'steer').trim()
    return `<select ${attr}>${list.map((d) => `<option value="${esc(d.id)}" ${d.id === cur ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select>`
  }

  function renderCwdSelect(mode, currentCwd, isCustom) {
    const list = choices().workspaces || []
    const cur = String(currentCwd || '').trim()
    const curNorm = normPathKey(cur)
    const matched = list.find((w) => normPathKey(w.path) === curNorm)
    const showInput = Boolean(isCustom || (cur && !matched))
    const opts = list.map((w) => {
      const sel = !showInput && normPathKey(w.path) === curNorm ? 'selected' : ''
      const label = w.title && w.title !== w.path ? `${w.title} — ${w.path}` : w.path
      return `<option value="${esc(w.path)}" ${sel}>${esc(label)}</option>`
    })
    opts.push(`<option value="__custom__" ${showInput ? 'selected' : ''}>自定义路径...</option>`)
    const customInput = showInput
      ? `<input data-${mode}="cwd" value="${esc(cur)}" placeholder="例如 D:\\work\\project" style="margin-top:6px;" />`
      : `<input data-${mode}="cwd" type="hidden" value="${esc(matched ? matched.path : cur)}" />`
    return `<select data-${mode}-cwd-select="1">${opts.join('')}</select>${customInput}`
  }

  function renderEditBotForm(b) {
    const e = state.editDraft
    if (!e) return ''
    return `<div class="dtg-edit-box">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <b>编辑机器人配置：${esc(b.label)}</b>
        <span style="color:var(--tertiary);font-size:12px;">satoriId: ${esc(b.satoriId)}</span>
      </div>
      <div class="dtg-grid">
        <label class="dtg-field"><span>名称</span><input data-edit="label" value="${esc(e.label)}" /></label>
        <label class="dtg-field"><span>白名单用户 ID（多个用逗号分隔）</span><input data-edit="owner" value="${esc(e.owner)}" placeholder="9141412288" /></label>
        <label class="dtg-field"><span>客户端模式（Agent Preset）</span>${renderPresetSelect('data-edit="agentPreset"', e.agentPreset)}</label>
        <label class="dtg-field"><span>消息投递方式（delivery）</span>${renderDeliverySelect('data-edit="delivery"', e.delivery)}</label>
        <label class="dtg-field"><span>模型服务商（Provider）</span>${renderProviderSelect('data-edit="provider"', e.provider)}</label>
        <label class="dtg-field"><span>模型（Model）</span>${renderModelSelect('data-edit="model"', e.provider, e.model)}</label>
        <label class="dtg-field dtg-field-full"><span>工作目录（cwd）</span>${renderCwdSelect('edit', e.cwd, e.cwdCustom)}</label>
        <label class="dtg-field dtg-field-full">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <span>专属人设与指令提示词（<code>dispatch.prompt</code>，留空使用 DSHU 默认 IM 提示词）</span>
            <button type="button" class="sm" data-action="fillEditImPrompt">填入防静默 IM 提示词（强制调 im_reply）</button>
          </div>
          <textarea data-edit="prompt" placeholder="留空使用 DSHU 默认 IM 调度提示词；若本地模型（如 qwen4-35b）只输出文字不发回 Telegram，点上方按钮填入即可">${esc(e.prompt)}</textarea>
          <span style="color:var(--tertiary);font-size:11.5px;font-weight:400;">提示：部分本地模型（如 <code>qwen4-35b</code>）默认不会主动调用 <code>im_reply</code>，请点上方按钮填入强制提示词，或改选 <code>deepseek-official / deepseek-flash</code>。</span>
        </label>
        <label class="dtg-field dtg-field-full">
          <span>允许调用的工具（<code>dispatch.restrict.allow</code>，逗号分隔；留空=不限制）</span>
          <input data-edit="toolsAllow" value="${esc(e.toolsAllow || '')}" placeholder="例如：im_reply, im_send, im_history, web_search, schedule_create" />
          <span style="color:var(--tertiary);font-size:11.5px;font-weight:400;">填了工具名后，机器人会话只能看到列表内的工具（其余全部移除）；如对话型只留 im_* 与 schedule_*，新闻型再加 web_search / web_fetch / tg_bot_send。</span>
        </label>
        <label class="dtg-field dtg-field-full"><span>更换 Bot Token（可选，留空不修改）</span><input data-edit="token" type="password" value="${esc(e.token)}" placeholder="仅需更换 Token 时填写" /></label>
      </div>
      <div class="dtg-actions" style="margin-top:12px;justify-content:flex-end;">
        <button class="sm" data-action="cancelEditBot">取消</button>
        <button class="sm primary" data-action="saveEditBot" data-id="${esc(b.id)}">保存修改</button>
      </div>
    </div>`
  }

  function renderConflictBanner() {
    const warnings = Array.isArray(state.status?.conflictWarnings) && state.status.conflictWarnings.length > 0
      ? state.status.conflictWarnings
      : (state.status?.conflictWarning ? [state.status.conflictWarning] : [])
    if (warnings.length === 0) return ''
    return warnings.map((w) => {
      const timeStr = w.at ? new Date(w.at).toTimeString().slice(0, 8) : ''
      return `<div class="dtg-conflict" role="alert">
        <strong>⚠ 409 单实例轮询冲突（${esc(w.botId)}）${timeStr ? ` · ${esc(timeStr)}` : ''}</strong>
        <div>${esc(w.message)} — 请检查是否还有其他进程/电脑/容器正在使用同一 Bot Token 调用 getUpdates 轮询，并保留唯一实例。系统已自动退避重连。</div>
      </div>`
    }).join('')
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
    return `
      ${renderConflictBanner()}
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
          <label class="dtg-field"><span>消息投递方式（delivery）</span>${renderDeliverySelect('data-draft="delivery"', d.delivery)}</label>
          <label class="dtg-field"><span>客户端模式（Agent Preset）</span>${renderPresetSelect('data-draft="agentPreset"', d.agentPreset)}</label>
          <label class="dtg-field"><span>模型服务商（Provider）</span>${renderProviderSelect('data-draft="provider"', d.provider)}</label>
          <label class="dtg-field"><span>模型（Model）</span>${renderModelSelect('data-draft="model"', d.provider, d.model)}</label>
          <label class="dtg-field"><span>Agent 工作目录（cwd）</span>${renderCwdSelect('draft', d.cwd, d.cwdCustom)}</label>
          <label class="dtg-field dtg-field-full">
            <span>允许调用的工具（<code>dispatch.restrict.allow</code>，逗号分隔；留空=不限制）</span>
            <input data-draft="toolsAllow" value="${esc(d.toolsAllow || '')}" placeholder="例如：im_reply, im_send, im_history, web_search, schedule_create" />
            <span style="color:var(--tertiary);font-size:11.5px;font-weight:400;">填了工具名后，该机器人会话只能看到列表内的工具；对话型建议只留 im_*（可加 schedule_*），新闻型再加 web_search / web_fetch / tg_bot_send。</span>
          </label>
          <label class="dtg-field dtg-field-full">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <span>专属人设提示词（<code>dispatch.prompt</code>，可选，留空用默认）</span>
              <button type="button" class="sm" data-action="fillDraftImPrompt">填入防静默 IM 提示词（强制调 im_reply）</button>
            </div>
            <textarea data-draft="prompt" placeholder="留空使用 DSHU 默认 IM 调度提示词；若本地模型（如 qwen4-35b）只输出文字不发回 Telegram，点上方按钮填入即可">${esc(d.prompt || '')}</textarea>
            <span style="color:var(--tertiary);font-size:11.5px;font-weight:400;">提示：部分本地模型（如 <code>qwen4-35b</code>）默认不会主动调用 <code>im_reply</code>，请点上方按钮填入强制提示词，或改选 <code>deepseek-official / deepseek-flash</code>。</span>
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
    const curNode = String(s.relayNode || '').trim()
    const rawNodes = Array.isArray(r.nodes) ? r.nodes : []
    const hasCurNode = !curNode || curNode === 'TG-BEST' || rawNodes.some((n) => String(n.name) === curNode)
    const nodeSelectOpts = [
      `<option value="" ${!curNode || curNode === 'TG-BEST' ? 'selected' : ''}>自动测速优选 (TG-BEST)</option>`,
      ...(!hasCurNode ? [`<option value="${esc(curNode)}" selected>${esc(curNode)}（当前保存值）</option>`] : []),
      ...rawNodes.map((n) => `<option value="${esc(n.name)}" ${String(n.name) === curNode ? 'selected' : ''}>${esc(n.name)} [${esc(n.type)}]</option>`),
    ].join('')
    const latencyStr = state.nodeLatency
      ? ` · 最近测速：<b>${esc(state.nodeLatency.node)}</b> = ${esc(state.nodeLatency.delayMs)} ms`
      : ''
    const statusLabel = r.running
      ? `运行中 · ${esc(r.engine)} · :${r.port}`
      : r.restarting
        ? `自动重启中（${r.restartCount || 0}/5）`
        : '未运行'
    return `
      <div class="dtg-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:12px;">
          <div>
            <h2 style="margin:0;">TG 专用轻转发（免装代理软件）</h2>
            <p>仅放行 <code>api.telegram.org</code> / <code>*.telegram.org</code>，不改 Windows 系统代理、不建 TUN 网卡。</p>
          </div>
          <span class="dtg-pill ${r.running ? 'on' : r.restarting ? 'err' : ''}">${statusLabel}</span>
        </div>
        <div class="dtg-grid">
          <label class="dtg-field"><span>节点订阅链接</span><input data-cfg="subscriptionUrl" type="password" value="${esc(s.subscriptionUrl || '')}" placeholder="https://.../subscribe?token=..." /></label>
          <label class="dtg-field"><span>本地监听端口（127.0.0.1）</span><input data-cfg="relayPort" type="number" value="${esc(s.relayPort ?? 17891)}" /></label>
          <label class="dtg-field"><span>控制器端口（仅 127.0.0.1）</span><input data-cfg="controllerPort" type="number" value="${esc(s.controllerPort ?? 17892)}" /></label>
          <label class="dtg-field"><span>定时刷新订阅（分钟，0=关闭）</span><input data-cfg="subRefreshMinutes" type="number" min="0" value="${esc(s.subRefreshMinutes ?? 0)}" /></label>
          <label class="dtg-field"><span>转发引擎</span>
            <select data-cfg="relayEngine">
              <option value="auto" ${s.relayEngine === 'auto' ? 'selected' : ''}>auto（有 mihomo.exe 用 mihomo，否则纯 Node）</option>
              <option value="node" ${s.relayEngine === 'node' ? 'selected' : ''}>node（仅 trojan-tcp / socks5 / http）</option>
              <option value="mihomo" ${s.relayEngine === 'mihomo' ? 'selected' : ''}>mihomo（需 mihomo.exe）</option>
            </select>
          </label>
          <label class="dtg-field"><span>固定 / 目标节点名（留空自动优选）</span>
            <select data-cfg="relayNode">${nodeSelectOpts}</select>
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
        <p style="margin-top:12px;">已缓存节点：<b>${r.nodeCount || 0}</b>（纯 Node 可直连 ${r.nodeSupported || 0}） · 当前节点：<b>${esc(r.activeNode || '无')}</b>${latencyStr} · 协议：<code>${esc(protos)}</code> · mihomo.exe：<b>${r.mihomoPresent ? '已就绪' : '未安装'}</b></p>
        ${r.lastError ? `<div class="dtg-msg err" style="margin-top:10px;margin-bottom:0;">${esc(r.lastError)}</div>` : ''}
        <div class="dtg-actions" style="margin-top:14px;">
          <button class="primary" data-action="saveSettings">保存设置</button>
          <button data-action="relaySync">拉取订阅</button>
          <button data-action="relayStart" ${r.running ? 'disabled' : ''}>启动轻转发</button>
          <button data-action="relayDelayTest" ${r.running ? '' : 'disabled'}>测速当前/选中节点</button>
          <button data-action="relaySelectNode" ${r.running ? '' : 'disabled'}>热切换节点</button>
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
      ${state.tab !== 'bots' ? renderConflictBanner() : ''}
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
    if (el.dataset?.draft === 'provider') {
      collectDraft()
      const nextProvider = el.value
      state.draft.provider = nextProvider
      const list = modelsForProvider(nextProvider)
      state.draft.model = list[0]?.id || ''
      render()
      return
    }
    if (el.dataset?.edit === 'provider' && state.editDraft) {
      collectDraft()
      const nextProvider = el.value
      state.editDraft.provider = nextProvider
      const list = modelsForProvider(nextProvider)
      state.editDraft.model = list[0]?.id || ''
      render()
      return
    }
    if (el.dataset?.draftCwdSelect) {
      collectDraft()
      if (el.value === '__custom__') {
        state.draft.cwdCustom = true
      } else {
        state.draft.cwdCustom = false
        state.draft.cwd = el.value
      }
      render()
      return
    }
    if (el.dataset?.editCwdSelect && state.editDraft) {
      collectDraft()
      if (el.value === '__custom__') {
        state.editDraft.cwdCustom = true
      } else {
        state.editDraft.cwdCustom = false
        state.editDraft.cwd = el.value
      }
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
      } else if (action === 'relayDelayTest') {
        const cfg = collectSettings()
        const target = cfg.relayNode || state.status?.relay?.activeNode || 'TG-BEST'
        const res = await call('relayDelayTest', { node: target })
        state.nodeLatency = { node: res.node, delayMs: res.delayMs }
        await loadLogs()
        setMsg(`节点 ${res.node} 延迟：${res.delayMs} ms`)
      } else if (action === 'relaySelectNode') {
        const cfg = collectSettings()
        const target = cfg.relayNode || 'TG-BEST'
        const res = await call('relaySelectNode', { node: target })
        await loadStatus()
        await loadLogs()
        setMsg(`已热切换至节点：${res.node}`)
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
      } else if (action === 'fillDraftImPrompt') {
        state.draft.prompt = RECOMMENDED_IM_PROMPT
        render()
        return
      } else if (action === 'fillEditImPrompt') {
        if (state.editDraft) {
          state.editDraft.prompt = RECOMMENDED_IM_PROMPT
          render()
        }
        return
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
        const wsList = choices().workspaces || []
        const cwdVal = disp.cwd || ''
        const cwdMatched = wsList.some((w) => normPathKey(w.path) === normPathKey(cwdVal))
        state.editingBotId = id
        state.editDraft = {
          label: bot.label || '',
          owner: users.length > 0 ? users.join(', ') : (bot.owner || ''),
          agentPreset: disp.agentPreset || choices().defaultPreset || 'standard',
          provider: disp.provider || choices().defaultModel?.provider || '',
          model: disp.model || '',
          cwd: cwdVal,
          cwdCustom: Boolean(cwdVal && !cwdMatched),
          delivery: disp.delivery || 'steer',
          prompt: disp.prompt || '',
          toolsAllow: Array.isArray(disp.restrict?.allow) ? disp.restrict.allow.join(', ') : '',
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
        const toolsAllow = parseToolList(e.toolsAllow)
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
            restrict: toolsAllow.length > 0 ? { allow: toolsAllow } : null,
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
        const toolsAllow = parseToolList(d.toolsAllow)
        await call('createBot', {
          label: d.label,
          token: d.token,
          owner: d.owner,
          enabled: d.enabled,
          dispatch: {
            agentPreset: d.agentPreset.trim() || 'standard',
            provider: d.provider.trim(),
            model: d.model.trim(),
            cwd: d.cwd.trim(),
            delivery: d.delivery || 'steer',
            prompt: (d.prompt || '').trim(),
            ...(toolsAllow.length > 0 ? { restrict: { allow: toolsAllow } } : {}),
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

const schema={parse(value){if(typeof value!=='string')throw new Error('Expected JSON string');return value}};
const codec={mode:'strict',typeSymbol:'dsh-tgbot#JSON',schema,create:()=>schema};
const descriptor={id:'dsh-tgbot#tgBot/invoke',service:'tgBot',namespace:'tgBot',method:'invoke',invocation:{kind:'direct'},parameters:[{name:'payload',wire:'payload',source:'json',codec}],result:codec};
function Page(props){const ref=React.useRef(null);React.useEffect(()=>mountPanel(ref.current,props.call,props.back),[props.call,props.back]);return React.createElement('div',{ref,style:{height:'100%',minHeight:0,flex:1}})}
return {inject:['slots','remote','layout'],apply(ctx){
const mount=ctx.remote.$mount({package:'dsh-tgbot',descriptors:[descriptor]});
const call=async(action,data={})=>{await mount;const response=await ctx.get('remote.tgBot').invoke(JSON.stringify({...data,action}));if(!response.ok)throw new Error(response.error?.message||'DSH connection failed');const result=JSON.parse(response.value);if(!result.ok)throw new Error(result.error);return result.result};
const back=()=>ctx.get('layout')?.selectPanel(null);
ctx.slots.inject('sidebar.panellist',()=>ctx.slots.register({name:'sidebar.panellist',id:'dsh-tgbot',order:4,label:()=> 'Telegram 机器人'},()=>React.createElement('svg',{width:16,height:16,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.5,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},React.createElement('path',{d:'m22 2-7 20-4-9-9-4Z'}),React.createElement('path',{d:'M22 2 11 13'}))));
ctx.slots.inject('main',()=>ctx.slots.register({name:'main',key:'dsh-tgbot',inject:()=>({call,back})},Page));
}};
}});
