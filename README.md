# dsh-tgbot

原生接入 **DeepSeek Harness Uncensored (`dshu`)** 的 Telegram 机器人插件，整合了：

1. **原生 `imConnector` 平台（`telegram`）**：通过 Satori `Adapter` 长轮询收发消息，支持**长回复按段落/代码块边界自动分段成多条消息发送**（不带序号前缀，不会把一段长文塞进一条消息；同一条用户消息 5 分钟内只落一次回复，避免模型重复调用 `im_reply` 造成刷屏）、图片/文件/语音/视频收发（入站媒体通过 bot 本地 `/media/:id` 路由供 DSHU 视觉模型读取）、引用消息、`typing` 状态与 `offset` 游标持久化。
2. **内置 TG 专用轻转发（免装代理软件）**：纯 Node.js 实现的 HTTP CONNECT 转发器，严格绑定 `127.0.0.1:17891`，**只放行 `api.telegram.org` / `*.telegram.org`**（其余域名一律 `403 Forbidden`），不修改 Windows 系统代理、不创建 TUN 网卡。支持 Clash YAML 与 Base64 URI 订阅的 `trojan`（TCP+TLS）/ `socks5` / `http` 节点直连；若订阅仅包含 VLESS+REALITY/Hysteria2/VMess/SS2022 等协议，可运行 `scripts/get-mihomo.ps1` 自动下载单文件 `mihomo.exe` 回退（也会自动复用 `dsh-tun-proxy` 已安装的 `mihomo.exe`）。
3. **DSHU 侧边栏控制面板（`Telegram 机器人`）**：使用 DSHU 原生 `--dsw-alias-*` 主题令牌，提供一键添加/启停/检查/删除机器人、订阅拉取与轻转发启停、`getMe` / 测试消息诊断和实时日志。
4. **Agent 工具**：`tg_bot_status`、`tg_bot_send`、`tg_bot_relay`。

> **安全说明**：仓库内不包含任何真实 Bot Token 或订阅链接。本机运行态配置与订阅缓存存储在 `%USERPROFILE%\.dsh-uncensored\tgbot\`（可通过环境变量 `DSH_TGBOT_HOME` 覆盖）；Bot Token 由 DSHU 的 `credentials` 域加密/安全托管。

## 安装到 DSHU

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install.ps1
```

安装完成后**重启 DSHU**，左侧栏会出现 **「Telegram 机器人」**。

卸载：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\uninstall.ps1
```

## 快速配置

打开 DSHU 左侧栏 **「Telegram 机器人」**：

1. **轻转发与网络** 标签页：
   - 填入节点订阅链接（`subscriptionUrl`），点击 **「保存设置」** → **「拉取订阅」** → **「启动轻转发」**。
   - 如订阅协议仅限原生核心，运行一次 `powershell -ExecutionPolicy Bypass -File .\scripts\get-mihomo.ps1`，再点 **「启动轻转发」**。
   - 也可改用 **Cloudflare Worker 零代理方案**：部署 `deploy/cf-worker-tg-proxy.js` 后把 `apiBase` 设为 Worker 地址即可。
2. **机器人** 标签页：
   - 填入名称、Bot Token（自动从 `:` 前的数字提取 `appId`）、白名单 Owner User ID（如 `9141412288`）、DSHU Preset / Provider / Model / 工作目录。
   - **工具权限**：在「允许调用的工具」里填逗号分隔的工具名白名单（写入 `dispatch.restrict.allow`，留空=不限制）。例如对话型只留 `im_reply, im_send, im_history, im_read, im_members, schedule_create, schedule_list, schedule_edit, schedule_view`；新闻型再加 `web_search, web_fetch, tg_bot_send, tg_bot_status`。
   - **输出 Token 上限**：由模型目录（profile `cordis.patch.yml` 的 `llm-pi-ai` 配置）里各模型条目的 `maxTokens` 控制，创建/编辑机器人时选择对应的模型即可，例如 `qwen4-35b-chat`（1024）用于聊天短回复、`qwen4-35b-news`（8192）用于新闻长文。
   - 创建后点击 **「启用」** / **「检查」** / **「发测试消息」**。

## 开发与测试

```powershell
npm.cmd install --omit=dev --ignore-scripts --legacy-peer-deps --no-audit --no-fund
npm.cmd run build
npm.cmd test
```

## 目录结构

```text
dsh-tgbot/
├── cordis.patch.yml
├── lib/
│   ├── index.js          # Cordis 插件入口
│   ├── options.js        # Schemastery 机器人配置
│   ├── telegram-api.js   # 零依赖 Telegram API 客户端（支持 HTTP/SOCKS5 代理隧道）
│   ├── relay.js          # 纯 Node TG 专用轻转发 + mihomo 回退
│   ├── settings.js       # 本地运行态与游标持久化
│   ├── service.js        # 业务编排与 imConnector 桥接
│   ├── adapter.js        # Satori TelegramBot 适配器
│   ├── platform.js       # imConnector telegram 平台注册
│   ├── actions.js        # 控制面板动作分发
│   ├── gateway.js        # Typert 远程网关 (remote.tgBot)
│   ├── tools.js          # tg_bot_* Agent 工具
│   ├── panel-style.js    # DSHU 语义令牌样式
│   ├── panel.js          # 控制面板 UI 逻辑
│   └── client.js         # 构建产物 (npm run build)
├── scripts/
│   ├── build-client.mjs
│   ├── install.ps1
│   ├── uninstall.ps1
│   └── get-mihomo.ps1
├── deploy/
│   └── cf-worker-tg-proxy.js
└── test/
```
