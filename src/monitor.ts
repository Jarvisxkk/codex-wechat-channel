import { getUpdates } from "./weixin/api.js";
import { SESSION_EXPIRED_ERRCODE, pauseSession, getRemainingPauseMs } from "./weixin/session-guard.js";
import { bodyFromItemList, setContextToken } from "./weixin/inbound.js";
import { loadSyncBuf, saveSyncBuf } from "./weixin/auth.js";
import { logger } from "./logger.js";
import type { Config } from "./config.js";
import { MessageType } from "./weixin/types.js";

const DEFAULT_LONG_POLL_TIMEOUT_MS = 35_000;
const MAX_CONSECUTIVE_FAILURES = 3;
const BACKOFF_DELAY_MS = 30_000;
const RETRY_DELAY_MS = 2_000;

export type MonitorOpts = {
  config: Config;
  token: string;
  accountId: string;
  onTextMessage: (params: { userId: string; text: string }) => Promise<void>;
  abortSignal?: AbortSignal;
};

export async function startMonitor(opts: MonitorOpts): Promise<void> {
  const { config, token, accountId, onTextMessage, abortSignal } = opts;
  const baseUrl = config.weixinBaseUrl;

  logger.info(`monitor started: baseUrl=${baseUrl} accountId=${accountId}`);

  let getUpdatesBuf = loadSyncBuf();
  if (getUpdatesBuf) {
    logger.info(`resuming from previous sync buf (${getUpdatesBuf.length} bytes)`);
  } else {
    logger.info(`no previous sync buf, starting fresh`);
  }

  let nextTimeoutMs = DEFAULT_LONG_POLL_TIMEOUT_MS;
  let consecutiveFailures = 0;

  while (!abortSignal?.aborted) {
    try {
      const resp = await getUpdates({
        baseUrl,
        token,
        get_updates_buf: getUpdatesBuf,
        timeoutMs: nextTimeoutMs,
      });

      if (resp.longpolling_timeout_ms != null && resp.longpolling_timeout_ms > 0) {
        nextTimeoutMs = resp.longpolling_timeout_ms;
      }

      const isApiError =
        (resp.ret !== undefined && resp.ret !== 0) ||
        (resp.errcode !== undefined && resp.errcode !== 0);

      if (isApiError) {
        const isSessionExpired =
          resp.errcode === SESSION_EXPIRED_ERRCODE || resp.ret === SESSION_EXPIRED_ERRCODE;

        if (isSessionExpired) {
          pauseSession(accountId);
          const pauseMs = getRemainingPauseMs(accountId);
          logger.error(
            `getUpdates: session expired (errcode=${resp.errcode}), pausing for ${Math.ceil(pauseMs / 60_000)} min`,
          );
          consecutiveFailures = 0;
          await sleep(pauseMs, abortSignal);
          continue;
        }

        consecutiveFailures += 1;
        logger.error(
          `getUpdates failed: ret=${resp.ret} errcode=${resp.errcode} errmsg=${resp.errmsg ?? ""} (${consecutiveFailures}/${MAX_CONSECUTIVE_FAILURES})`,
        );

        if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
          logger.error(`${MAX_CONSECUTIVE_FAILURES} consecutive failures, backing off 30s`);
          consecutiveFailures = 0;
          await sleep(BACKOFF_DELAY_MS, abortSignal);
        } else {
          await sleep(RETRY_DELAY_MS, abortSignal);
        }
        continue;
      }

      consecutiveFailures = 0;

      if (resp.get_updates_buf != null && resp.get_updates_buf !== "") {
        saveSyncBuf(resp.get_updates_buf);
        getUpdatesBuf = resp.get_updates_buf;
      }

      const msgs = resp.msgs ?? [];
      for (const msg of msgs) {
        // Skip bot's own messages
        if (msg.message_type === MessageType.BOT) continue;

        const fromUserId = msg.from_user_id ?? "";
        if (!fromUserId) continue;

        // Cache context token
        if (msg.context_token) {
          setContextToken(fromUserId, msg.context_token);
        }

        // Extract text
        const text = bodyFromItemList(msg.item_list);
        if (!text) {
          logger.debug(`skipping non-text message from ${fromUserId}`);
          continue;
        }

        logger.info(`inbound: from=${fromUserId} text="${text.substring(0, 100)}"`);

        try {
          await onTextMessage({ userId: fromUserId, text });
          logger.info(`message handled for ${fromUserId}`);
        } catch (err) {
          logger.error(`failed to handle message for ${fromUserId}: ${String(err)}`);
        }
      }
    } catch (err) {
      if (abortSignal?.aborted) {
        logger.info("monitor stopped (aborted)");
        return;
      }
      consecutiveFailures += 1;
      logger.error(`getUpdates error (${consecutiveFailures}/${MAX_CONSECUTIVE_FAILURES}): ${String(err)}`);
      if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
        logger.error(`${MAX_CONSECUTIVE_FAILURES} consecutive failures, backing off 30s`);
        consecutiveFailures = 0;
        await sleep(BACKOFF_DELAY_MS, abortSignal);
      } else {
        await sleep(RETRY_DELAY_MS, abortSignal);
      }
    }
  }

  logger.info("monitor ended");
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        reject(new Error("aborted"));
      },
      { once: true },
    );
  });
}
