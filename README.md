# codex-wechat-channel

微信桥接器 for Codex。

让 Codex 直接通过微信收发消息。微信消息到达后，项目会为每个微信用户维持一个独立的 Codex 会话，并把回复发回微信。

## 当前状态

- 可用的首个公开版本
- 已验证文本消息主链路
- 适合开发者自部署，不是零配置 SaaS 产品

## 工作原理

本项目是一个独立的 Node.js 服务。三方各司其职：

| 角色 | 职责 |
|------|------|
| **微信** | 用户发送/接收消息的 IM 平台 |
| **codex-wechat-channel** | 轮询微信 API 获取新消息，按微信用户维护 Codex thread，调用 `codex exec/resume` 处理消息，再将回复发回微信 |
| **Codex CLI** | 在本机执行推理和工具调用，保留每个用户的会话上下文 |

## 快速开始

### 前置条件

- 已安装并登录的 `codex` CLI
- [Node.js](https://nodejs.org/) 18+ 或 [Bun](https://bun.sh/) 运行时

### 1. 安装

```bash
npm install
npm run build
```

也可以发布后直接用：`npx codex-wechat-channel`

### 2. 配置环境变量

复制 `.env.example` 为 `.env`，至少设置：

```bash
DATA_DIR=~/.wechat-codex
CODEX_BIN=codex
CODEX_CWD=~/workspace
```

建议把 `CODEX_CWD` 指向一个独立目录，用来承载微信用户通过 Codex 触发的工作上下文。

可选项：

- `CODEX_MODEL`：指定模型
- `CODEX_SYSTEM_PROMPT`：给所有微信消息附加一个系统提示词

### 3. 启动

```bash
node dist/server.js
```

首次启动会自动弹出微信登录二维码图片，用微信扫码登录。登录凭证会保存到 `~/.wechat-codex/`，后续启动自动恢复。

如需重新登录，删除凭证目录即可：`~/.wechat-codex/accounts/`

### 4. 开始使用

从微信机器人发消息，Codex 会自动接收并回复。

## 隔离与安全

- 本项目不会修改你的 OpenClaw 配置
- 微信登录凭证和会话映射只写入 `DATA_DIR`
- Codex 的工作目录只使用 `CODEX_CWD`
- 建议不要把 `DATA_DIR` 或 `.env` 提交到 Git

## 配置

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `DATA_DIR` | `~/.wechat-codex` | 数据持久化目录（账号凭证、同步状态、用户 thread 映射） |
| `CODEX_BIN` | `codex` | Codex CLI 可执行文件；如果不在 PATH，可填绝对路径 |
| `CODEX_CWD` | `.` | Codex 运行目录 |
| `CODEX_MODEL` | 未设置 | 可选，指定 Codex 模型 |
| `CODEX_SYSTEM_PROMPT` | 未设置 | 可选，给每条消息追加的系统提示 |
| `DEBUG` | 未设置 | 设置任意值开启调试日志 |

## 内置处理

- **自动分段**：微信单条消息限制 4000 字符，超长回复会自动拆分为多条发送
- **Markdown 转纯文本**：Codex 的回复会自动去除 markdown 格式（微信不支持渲染）
- **会话持久化**：每个微信用户都会绑定一个 Codex thread，保存在 `DATA_DIR/codex-sessions.json`
- **凭证持久化**：微信登录凭证保存在 `DATA_DIR` 目录下，重启自动恢复登录状态
- **二维码自动打开**：登录二维码会保存为图片并自动用系统默认程序打开（macOS / Linux / Windows）

## 本地验证

只做编译检查：

```bash
npm run check
```

做一次隔离式 live smoke test：

```bash
npm run smoke:live
```

这个 smoke test 只会使用临时目录，不会复用你的 OpenClaw 数据目录，也不会写入你的常用工作目录。
但它会使用你当前已登录的 Codex CLI 发起两次真实请求，用来验证会话创建和续聊。

## 注意事项

- 当前版本优先支持文本消息主链路
- 如果 Codex CLI 未登录或网络不可用，消息处理会失败
- 首次发布前，请把 `package.json` 里的 GitHub 用户名占位符改成你自己的
- `DATA_DIR` 下的凭证文件请妥善保管

## 致谢

- 微信接入思路参考了 `claude-wechat-channel`，但当前实现已改为面向 Codex CLI 的独立桥接服务

## 仓库维护

- 贡献说明见 [CONTRIBUTING.md](./CONTRIBUTING.md)
- 发布前检查见 [RELEASE_CHECKLIST.md](./RELEASE_CHECKLIST.md)

## License

MIT
