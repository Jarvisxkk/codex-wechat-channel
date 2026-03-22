#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { loadConfig } from "./config.js";
import { logger } from "./logger.js";
import { setDataDir, loadAccount, saveAccount, loginWithQR } from "./weixin/auth.js";
import { getContextToken } from "./weixin/inbound.js";
import { sendMessageWeixin, markdownToPlainText } from "./weixin/send.js";
import { startMonitor } from "./monitor.js";
import { handleCodexTurn } from "./codex.js";

// ── .env loading ──────────────────────────────────────────────────────────────

try {
  const envPath = path.resolve(process.cwd(), ".env");
  if (fs.existsSync(envPath)) {
    const content = fs.readFileSync(envPath, "utf-8");
    for (const line of content.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx <= 0) continue;
      const key = trimmed.substring(0, eqIdx).trim();
      const value = trimmed.substring(eqIdx + 1).trim();
      if (!process.env[key]) {
        process.env[key] = value;
      }
    }
  }
} catch {
  /* ignore */
}

// ── Config ────────────────────────────────────────────────────────────────────

const config = loadConfig();
fs.mkdirSync(config.dataDir, { recursive: true });
fs.mkdirSync(config.codexCwd, { recursive: true });
setDataDir(config.dataDir);

const WEIXIN_MAX_CHARS = 4000;

function splitMessage(text: string): string[] {
  if (text.length <= WEIXIN_MAX_CHARS) return [text];

  const chunks: string[] = [];
  let remaining = text;

  while (remaining.length > 0) {
    if (remaining.length <= WEIXIN_MAX_CHARS) {
      chunks.push(remaining);
      break;
    }
    let splitAt = remaining.lastIndexOf("\n", WEIXIN_MAX_CHARS);
    if (splitAt <= 0 || splitAt < WEIXIN_MAX_CHARS * 0.5) {
      splitAt = WEIXIN_MAX_CHARS;
    }
    chunks.push(remaining.substring(0, splitAt));
    remaining = remaining.substring(splitAt).trimStart();
  }

  return chunks;
}

let weixinToken = "";

async function replyToWeixin(userId: string, text: string): Promise<void> {
  const contextToken = getContextToken(userId);
  if (!contextToken) {
    throw new Error(`没有 user_id=${userId} 的 contextToken，无法发送回复`);
  }

  const chunks = splitMessage(markdownToPlainText(text));
  for (const chunk of chunks) {
    await sendMessageWeixin({
      to: userId,
      text: chunk,
      opts: {
        baseUrl: config.weixinBaseUrl,
        token: weixinToken,
        contextToken,
      },
    });
  }

  logger.info(`reply sent to ${userId}: ${chunks.length} chunk(s)`);
}

// ── Bootstrap ─────────────────────────────────────────────────────────────────

async function bootstrap(): Promise<void> {
  logger.info("codex-wechat-channel bootstrapping");

  // WeChat login
  let account = loadAccount();

  if (!account?.token || !account?.accountId) {
    logger.info("未找到已保存的账号，开始微信登录...");
    const result = await loginWithQR({ apiBaseUrl: config.weixinBaseUrl });

    if (!result.connected || !result.botToken || !result.accountId) {
      logger.error(`登录失败: ${result.message}`);
      process.exit(1);
    }

    saveAccount(result.accountId, {
      token: result.botToken,
      baseUrl: result.baseUrl,
      userId: result.userId,
    });

    logger.info(result.message);
    account = loadAccount();
  }

  if (!account?.token || !account?.accountId) {
    logger.error("无法加载账号信息");
    process.exit(1);
  }

  weixinToken = account.token;
  logger.info(`已登录账号: ${account.accountId}`);

  // Graceful shutdown
  const abortController = new AbortController();

  const shutdown = () => {
    logger.info("正在退出...");
    abortController.abort();
    setTimeout(() => process.exit(0), 2000);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  // Start monitor
  try {
    await startMonitor({
      config,
      token: account.token,
      accountId: account.accountId,
      onTextMessage: async ({ userId, text }) => {
        logger.info(`dispatching inbound text to codex: user=${userId}`);
        try {
          const reply = await handleCodexTurn({
            config,
            userId,
            message: text,
          });
          await replyToWeixin(userId, reply);
        } catch (error) {
          logger.error(`codex turn failed for ${userId}: ${String(error)}`);
          await replyToWeixin(
            userId,
            "抱歉，这次调用 Codex 失败了。请稍后重试，或检查本机 Codex 登录状态与网络连接。",
          );
        }
      },
      abortSignal: abortController.signal,
    });
  } catch (err) {
    if (abortController.signal.aborted) {
      logger.info("程序已退出");
    } else {
      logger.error(`monitor 异常退出: ${String(err)}`);
      process.exit(1);
    }
  }
}

bootstrap().catch((err) => {
  logger.error(`Fatal error: ${String(err)}`);
  process.exit(1);
});
