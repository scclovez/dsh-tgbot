# `dsh-tgbot` 后续功能需求与设计文档（Feature Spec）

> 本文档整理自 `/grill-me` 需求对齐会话，供新会话直接按优先级（P0 → P1）实施与验收，无需重复背景说明。

---

## 1. 项目现状基线（v0.1.0）

| 项目 | 位置 / 说明 |
| --- | --- |
| 插件仓库 | `D:\Administrator\Documents\code\dsh-tgbot` |
| Git 远端 | `https://github.com/scclovez/dsh-tgbot.git`（分支 `main`，最近提交 `408fac7`） |
| DSHU 安装目录 | `C:\Users\Administrator\.dsh-uncensored\profiles\desktop\node_modules\dsh-tgbot` |
| 本机运行态目录 | `C:\Users\Administrator\.dsh-uncensored\tgbot\`（可通过 `DSH_TGBOT_HOME` 覆盖），包含 `settings.json`、`bin/mihomo.exe`、`relay/`、`cursors/` |
| 构建 / 测试 / 安装 | `npm.cmd run build` → `npm.cmd test`（当前 11/11 通过）→ `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\install.ps1` |

### 现有模块清单
- `lib/index.js`：Cordis 插件入口（注册 `imConnector` 平台、`typert` 网关、`tg_bot_*` 工具、可选自启轻转发）
- `lib/adapter.js` & `lib/platform.js` & `lib/options.js`：Satori `TelegramBot` 适配器、`getUpdates` 长轮询、`/media/:id` 入站媒体路由、`getMe` 就绪检查
- `lib/telegram-api.js`：零依赖 Telegram Bot API 客户端（支持直连及 HTTP/SOCKS5 代理隧道）
- `lib/relay.js`：TG 专用轻转发（严格绑定 `127.0.0.1:17891`、仅放行 `*.telegram.org`；支持纯 Node 引擎 + `mihomo.exe` 回退，已过滤流量/到期伪节点）
- `lib/settings.js`：运行态配置、游标与内存日志环形缓冲
- `lib/service.js`：业务编排、`imConnector` 桥接、`updateBotProfile`（模型/工作目录/`dispatch.prompt` 编辑）、自动读取 DSHU `cordis.patch.yml` 模型建议
- `lib/actions.js` & `lib/gateway.js`：`remote.tgBot` Typert 网关
- `lib/tools.js`：`tg_bot_status`、`tg_bot_relay`、`tg_bot_send`
- `lib/panel-style.js`、`lib/panel.js`、`lib/client.js`（由 `scripts/build-client.mjs` 构建）：DSHU 侧边栏「Telegram 机器人」面板

### 必须遵守的关键约束
1. **零密钥入库**：任何真实 Telegram Bot Token、订阅链接、mihomo controller secret 均不得写入 Git 仓库文件。
2. **Profile JSON 无 BOM**：`scripts/install.ps1` 写回 DSHU profile `package.json` 必须使用 UTF-8 **无 BOM**（否则 DSHU `JSON.parse` 启动报错）。
3. **Node.js 代理隧道写法**：`lib/telegram-api.js` 走代理时必须先完成 `openProxyTunnel` + `wrapTlsSocket`，再通过显式 `new http.Agent({ keepAlive: false })`（覆写 `createConnection`）交给 `http.request()`；禁止在 `https.request()` 上传 `agent: false` + `createConnection`（Node 会忽略它并直连导致 `ECONNRESET`）。
4. **仅转发 Telegram 流量**：轻转发器严格只放行 `api.telegram.org` / `*.telegram.org`，不改 Windows 系统代理、不建 TUN 网卡。

---

## 2. 本次需求决策总览（`/grill-me` 结论）

### 纳入范围（In Scope）
| 优先级 | 编号 | 功能 | 决策要点 |
| --- | --- | --- | --- |
| **P0** | P0-1 | 纯智能长回复拆分 + Markdown → TG HTML 富文本 | 不论多长都按段落/代码块边界拆成多条发送；自动闭合/续接 ` ``` ` 代码围栏；多条带 `[1/N]` 序号；**不自动转 `.md` 附件**；Markdown 自动转 Telegram HTML，解析失败自动降级纯文本防丢消息 |
| **P0** | P0-2 | 串行发送队列 + 429 限流 + 409 单实例冲突防护 | 每 `chatId` 串行队列 + 块间间隔防乱序；429 按 `parameters.retry_after` 自动退避重发；409 冲突面板红条高亮提示 + 退避 + `connect()` 防进程内重复轮询 |
| **P0** | P0-3 | 免 Token 分级推送（`tg_bot_send` 升级）+ 30 天去重 | 复用默认已启用机器人凭据，支持 `P0`（响铃）/`P1`（静音）/`P2`（仅落盘归档）；支持可选 `dedupeKey` 30 天去重 |
| **P1** | P1-1 | `mihomo` 轻转发稳定性与节点运维 | 本地 `external-controller`（仅 `127.0.0.1` + 随机 secret）支持节点测速与热切换；捕获 `mihomo.exe` 日志；异常退出自动拉起；可选定时刷新订阅 |

### 明确不做（Out of Scope，避免过度设计）
- 不做内联按钮（`inline_keyboard`）交互。
- 不做 `setMyCommands` 自动注册命令菜单。
- 不做长任务流式/原地编辑状态气泡。
- 不做超长回复自动转 `.md` 文档附件（仅当调用方显式传 `filePath` 时才发文件）。
- 不在插件内另造独立的 cron 定时调度器（定时触发直接复用 DSHU 自带的「自动化任务」）。
- 不在控制面板增加「通知记录」历史 UI 页面或免打扰时段延迟投递队列。

### 与 DSHU 原生渠道的分工说明
- **在 Telegram 会话内创建的定时任务**：直接挂在该 IM 会话下，可直接使用 DSHU 原生 `im_send` / `im_reply` / `im_send_file` 原渠道回复。
- **在 DSHU 桌面端「自动化任务」新建的独立任务**：不属于任何 IM 会话，调原生 `im_send` 会被拦截（`ImError('ownership')`）；统一通过本插件升级后的免 Token `tg_bot_send` 推送到 Telegram。

---

## 3. 功能详细设计

### P0-1：纯智能长回复拆分 + Markdown → Telegram HTML 富文本渲染

**涉及文件**：
- 新建：`lib/format.js`
- 修改：`lib/telegram-api.js`、`lib/adapter.js`、`lib/service.js`
- 测试：`test/format.test.mjs`（新建）

**拆分规则（`smartSplitMarkdown(text, maxLen = 3800)`）**：
1. 预留约 `200–300` 字符余量给 `[1/N]` 序号头和 HTML 标签膨胀，确保最终每条 Telegram 消息长度严格 `<= 4096`。
2. 逐行扫描并维护 fenced code block 状态（`inFence`、围栏标记 ` ``` ` 或 `~~~`、语言标识 `lang`）。
3. 切分优先级：空行（段落边界） → 普通换行 → 空格 → 硬切（仅当单行超长且无空格时）。
4. 若切分点位于代码块内部：
   - 当前块末尾自动补全闭合围栏（如 `\n``` `）；
   - 下一块开头自动续接打开围栏（如 ```` ```python\n ````）。
5. 总块数 `> 1` 时，在每块顶部附加 `[i/N]\n`（或纯文本/HTML 兼容的简短前缀 `[1/3]\n`）。
6. 严禁因长度自动改发 `.md` 文件附件。

**Markdown → Telegram HTML（`markdownToTelegramHtml(md)`）**：
1. 先将代码块（` ```lang\n...\n``` `）与行内代码（`` `...` ``）提取为占位符，避免内部字符被误解析。
2. 对普通文本严格执行 HTML 转义：`&` → `&amp;`、`<` → `&lt;`、`>` → `&gt;`。
3. 支持常用子集：
   - 代码块 → `<pre><code class="language-...">...</code></pre>`（无语言则为 `<pre><code>...</code></pre>`）
   - 行内代码 → `<code>...</code>`
   - 粗体 `**text**` / `__text__` → `<b>...</b>`
   - 斜体 `*text*` / `_text_` → `<i>...</i>`
   - 删除线 `~~text~~` → `<s>...</s>`
   - 链接 `[label](https://...)` → `<a href="...">...</a>`（仅放行 `http://`、`https://`）
   - 引用行 `> ...` → `<blockquote>...</blockquote>`
   - 标题 `# Title` → `<b>Title</b>`
4. 还原占位符并确保每个 HTML 标签在单块内成对闭合。

**发送降级策略**：
- `sendMessage` 支持可选 `parseMode: 'HTML'` 与 `disableNotification: boolean`。
- 若 Telegram API 返回 HTTP `400` 且描述包含 `can't parse entities` / `entity`，自动去掉 `parse_mode` 以纯文本原样重发该块，确保**不丢消息**，并写入一条 `warn` 日志便于排查。

---

### P0-2：串行发送队列 + 429 限流保护 + 409 单实例冲突防护

**涉及文件**：
- 修改：`lib/telegram-api.js`、`lib/adapter.js`、`lib/service.js`、`lib/panel.js`
- 测试：`test/telegram-api.test.mjs`、`test/relay.test.mjs` 或新增 `test/reliability.test.mjs`

**1. 每 `chatId` 串行发送队列与块间间隔**：
- 在 `lib/telegram-api.js` 或 `lib/service.js` 维护 `Map<string, Promise<void>>` 链式队列，保证同一 `chatId` 的多段长回复与并发推送严格按 FIFO 顺序发出。
- 连续发送多块长回复时，相邻两块之间插入轻微间隔（默认 `200ms`），降低触发 Telegram 频控的概率。

**2. `429 Too Many Requests` 自动退避重发**：
- `TelegramApiError` 新增 `retryAfterSec` 字段，解析响应 JSON 的 `parameters.retry_after`。
- `telegramCall()` 遇到 `status === 429` 时（最多重试 `3` 次），按 `(retryAfterSec || 1) * 1000 + 500` ms 等待（响应 `signal` 中止）后自动重发。

**3. `409 Conflict` 单实例冲突防护**：
- `TelegramBot.connect()` 开始时先中止并清理残留的 `this._pollController`，防止热重载/重复 `connect()` 导致进程内双轮询。
- `_runPollLoop()` 识别 `err.status === 409` 或消息含 `Conflict` 时：
  - 将状态写入 `service`（如 `conflictWarning: { botId, message, at }`），并在恢复正常拉取后自动清除；
  - 退避策略采用 `15000ms` → `30000ms`（避免无效高频撞墙）；
  - 控制面板「机器人」页与顶部状态栏检测到 `conflictWarning` 时展示醒目红条提示（引导排查是否还有其他实例正在用同一 Token 轮询）。

---

### P0-3：免 Token 分级推送（`tg_bot_send` 升级）+ 30 天去重

**涉及文件**：
- 新建：`lib/dedupe.js`
- 修改：`lib/index.js`、`lib/service.js`、`lib/tools.js`、`lib/settings.js`
- 测试：`test/dedupe.test.mjs`（新建）、`test/service-and-actions.test.mjs`

**1. 免 Token 自动解析默认机器人密钥**：
- 在 `lib/index.js` 增加可选注入：
  ```js
  ctx.inject(['credentials'], (credCtx) => {
    service.attachCredentials(credCtx.credentials)
  })
  ```
- 当 `tg_bot_send` 未显式传 `token` 时，自动按以下顺序解析：
  1. 选定机器人（参数 `botId` 指定，否则取第一个 `enabled === true` 的 `telegram` 机器人，否则取第一个 `telegram` 机器人）；
  2. 从 `credentials.readRecord('im-connector/' + bot.id)` 读取 `record.payload.secret`；
  3. 仅在明确传入 `token` 参数时使用覆盖值。
- 未传入 `chatId` 时默认使用 `settings.defaultOwner`（或选中机器人的 `owner`）。

**2. 分级通知参数（`level`）**：
- `tg_bot_send` 参数扩展：
  - `level`: `'P0' | 'P1' | 'P2'`（默认 `'P1'`）
    - **`P0`**：立即响铃推送（`disable_notification: false`），适合命中关注资产的高危 1-day、紧急报错。
    - **`P1`**：静音推送（`disable_notification: true`），适合每日情报汇总、常规任务完成。
    - **`P2`**：**不调用 Telegram API**，仅按日期追加归档到 `<DSH_TGBOT_HOME>/archive/YYYY-MM-DD.md`（含时间戳与 `dedupeKey`），返回 `{ ok: true, archived: true, path }`。
  - `botId`: 可选，指定使用哪个已注册机器人。
  - `chatId`: 可选，默认 `defaultOwner`。
  - `text`: 文本内容（自动走 P0-1 智能拆分 + Markdown→HTML + 降级）。
  - `filePath` / `caption`: 可选，显式传入本地文件时走 `sendDocument`。
  - `dedupeKey`: 可选，去重键（如 `cve:CVE-2026-12345` 或 `gh:owner/repo@v1.2.3`）。
  - `token`: 可选，保留兼容旧调用。

**3. 30 天持久化去重（`lib/dedupe.js`）**：
- 存储位置：`<DSH_TGBOT_HOME>/dedupe.json`（使用 `writeJsonAtomic` 原子写入）。
- 数据结构：`{ items: { [key]: timestampMs } }`。
- 每次检查/写入时自动清理 `Date.now() - timestampMs > 30 * 86400 * 1000` 的过期键（并可设上限如 `5000` 条防无限膨胀）。
- 命中已存在且未过期的 `dedupeKey` 时，跳过发送与重复归档，返回 `{ ok: true, skipped: true, reason: 'duplicate', dedupeKey }`。
- 仅在发送成功（或 `P2` 归档成功）后才记录 `dedupeKey`，避免发送失败导致后续永远被误跳。

---

### P1-1：`mihomo` 轻转发稳定性与节点运维增强

**涉及文件**：
- 修改：`lib/relay.js`、`lib/settings.js`、`lib/service.js`、`lib/actions.js`、`lib/panel.js`
- 测试：`test/relay.test.mjs`

**1. 本地控制器（测速 + 热切换节点，免重启 `mihomo`）**：
- `buildMihomoConfig()` 增加：
  - `external-controller: 127.0.0.1:<controllerPort>`（默认 `17892`，或在 `settings.json` 可配）
  - `secret: <随机生成并保存在 settings.json 或运行态的令牌>`（禁止暴露给局域网）
- `TgRelayManager` 新增：
  - `delayTest(nodeName)`：调 `GET /proxies/{name}/delay?timeout=5000&url=https%3A%2F%2Fapi.telegram.org`
  - `selectNode(nodeName)`：调 `PUT /proxies/TG-AUTO` 切换节点并更新 `settings.relayNode`（仅当 `TG-AUTO` 为 `select` 时热切换；若是 `url-test`，可同时保留一个外层 `select` 组包裹 `url-test` 与具体节点！）
- 面板「轻转发与网络」增加 **「测速当前/选中节点」** 与 **「热切换节点」** 按钮及延迟显示。

**2. 捕获 `mihomo.exe` 日志**：
- 将 `MihomoTgRelay` 的 `stdio: 'ignore'` 改为 `stdio: ['ignore', 'pipe', 'pipe']`，按行读取并过滤输出 `warning`/`error`/`fatal` 到 `service.logs`（前缀 `[mihomo]`）。

**3. 崩溃自动拉起 + 定时刷新订阅**：
- `MihomoTgRelay` 监听非主动 `stop()` 的进程退出事件，在 `5 分钟` 滑窗内最多自动重启 `5` 次（退避 `2s → 5s → 10s → 20s → 30s`），超限后停止并写入清晰错误日志。
- `settings.json` 新增 `subRefreshMinutes`（默认 `0` 表示关闭；设为如 `360` 则每 6 小时后台静默刷新订阅缓存，并 `unref()` 定时器不阻止进程退出）。

---

## 4. 推荐实施顺序与验收清单

### Phase 1：可靠性与消息体验（P0-1 + P0-2）
- [ ] 新建 `lib/format.js`（智能拆分、围栏闭合/续接、`[i/N]` 序号、Markdown→TG HTML）
- [ ] 升级 `lib/telegram-api.js`（`parse_mode: 'HTML'` + `400` 降级纯文本、`429 retry_after` 重试、每 `chatId` 串行发送队列与块间延迟）
- [ ] 升级 `lib/adapter.js` 与 `lib/panel.js`（`connect()` 清理旧轮询、`409 Conflict` 退避与面板红条告警）
- [ ] 单测：`test/format.test.mjs` + `429`/降级/串行顺序测试全通过

### Phase 2：免 Token 分级推送与去重（P0-3）
- [ ] 新建 `lib/dedupe.js`（30 天 TTL + 原子落盘 + 容量上限）
- [ ] 更新 `lib/index.js`（注入 `credentials`）与 `lib/service.js`（自动读 `im-connector/<botId>` 密钥、`P0`/`P1`/`P2` 发送与归档）
- [ ] 升级 `lib/tools.js` 的 `tg_bot_send` Schema 与文档说明
- [ ] 单测：`test/dedupe.test.mjs` + 免 Token 解析 / P0-P1-P2 分级 / 失败不记去重键测试全通过

### Phase 3：轻转发运维增强（P1-1）
- [ ] 更新 `lib/relay.js`（`external-controller`、`select`+`url-test` 组合组、测速与热切换、`mihomo` 日志捕获、崩溃自动拉起、可选定时刷新订阅）
- [ ] 更新 `lib/actions.js` 与 `lib/panel.js`（节点延迟展示、一键测速与热切换）
- [ ] 单测：校验生成的 YAML 包含 `127.0.0.1` controller、`secret`、`MATCH,REJECT` 以及自动重启计数逻辑

### 最终验收（每阶段完成后执行）
1. `npm.cmd run build && npm.cmd test` 全部通过（0 failures）。
2. 执行 `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\install.ps1` 重新安装到本机 DSHU profile。
3. 密钥扫描确认仓库零真实 Token / 订阅链接泄露。
4. 重启 DSHU，实测：
   - 发送一段触发 > 5000 字且含多段代码块的回复，确认按 `[1/N]` 拆分、代码块闭合完整、HTML 样式正常且无乱序。
   - 在 DSHU 桌面「自动化任务」或对话中免传 `token` 调 `tg_bot_send`，分别验证 `P0`（响铃）、`P1`（静音）、`P2`（仅落盘 `archive/`）、重复 `dedupeKey` 自动跳过。
   - 面板「轻转发与网络」实测测速、热切换节点与 `mihomo` 错误日志捕获。
