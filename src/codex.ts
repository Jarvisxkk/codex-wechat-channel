import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";

import type { Config } from "./config.js";
import { logger } from "./logger.js";

type SessionMap = Record<string, string>;

type CodexTurnResult = {
  threadId: string;
  reply: string;
};

function sessionsPath(dataDir: string): string {
  return path.join(dataDir, "codex-sessions.json");
}

function loadSessionMap(dataDir: string): SessionMap {
  try {
    const file = sessionsPath(dataDir);
    if (!fs.existsSync(file)) return {};
    return JSON.parse(fs.readFileSync(file, "utf-8")) as SessionMap;
  } catch {
    return {};
  }
}

function saveSessionMap(dataDir: string, sessions: SessionMap): void {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(sessionsPath(dataDir), JSON.stringify(sessions, null, 2), "utf-8");
}

function resolveCodexBin(bin: string): string {
  if (path.isAbsolute(bin) && fs.existsSync(bin)) {
    return bin;
  }

  const locator = process.platform === "win32" ? "where" : "which";
  const located = spawnSync(locator, [bin], { encoding: "utf-8" });
  if (located.status === 0) {
    const resolved = located.stdout
      .split(/\r?\n/)
      .map((item) => item.trim())
      .find(Boolean);
    if (resolved) return resolved;
  }

  const macAppBin = "/Applications/Codex.app/Contents/Resources/codex";
  if (fs.existsSync(macAppBin)) {
    return macAppBin;
  }

  return bin;
}

function buildPrompt(message: string, systemPrompt?: string): string {
  if (!systemPrompt?.trim()) return message;
  return `${systemPrompt.trim()}\n\n用户消息:\n${message}`;
}

function buildArgs(config: Config, sessionId: string | undefined, prompt: string): string[] {
  const args = ["exec"];

  if (sessionId) {
    args.push("resume", sessionId);
  }

  args.push("--skip-git-repo-check", "--json");

  if (config.codexModel) {
    args.push("--model", config.codexModel);
  }

  if (!sessionId) {
    args.push("--cd", config.codexCwd);
  }

  args.push(prompt);
  return args;
}

function parseJsonLines(stdout: string): { threadId?: string; reply?: string } {
  let threadId: string | undefined;
  let reply: string | undefined;

  for (const line of stdout.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      const event = JSON.parse(trimmed) as {
        type?: string;
        thread_id?: string;
        item?: { type?: string; text?: string };
      };
      if (event.type === "thread.started" && event.thread_id) {
        threadId = event.thread_id;
      }
      if (event.type === "item.completed" && event.item?.type === "agent_message" && event.item.text) {
        reply = event.item.text;
      }
    } catch {
      continue;
    }
  }

  return { threadId, reply };
}

async function runCodex(config: Config, sessionId: string | undefined, prompt: string): Promise<CodexTurnResult> {
  const codexBin = resolveCodexBin(config.codexBin);
  const args = buildArgs(config, sessionId, buildPrompt(prompt, config.codexSystemPrompt));
  logger.info(`running codex: ${codexBin} ${args.slice(0, -1).join(" ")}`);

  return await new Promise((resolve, reject) => {
    const child = spawn(codexBin, args, {
      cwd: config.codexCwd,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });

    child.stderr.on("data", (chunk) => {
      const text = chunk.toString();
      stderr += text;
      logger.debug(text.trim());
    });

    child.on("error", (error) => reject(error));

    child.on("close", (code) => {
      const parsed = parseJsonLines(stdout);
      if (code !== 0) {
        reject(new Error(`codex exited with code ${code}: ${stderr || stdout}`));
        return;
      }
      if (!parsed.threadId) {
        reject(new Error("codex did not return a thread id"));
        return;
      }
      if (!parsed.reply) {
        reject(new Error("codex did not return a final agent message"));
        return;
      }
      resolve({ threadId: parsed.threadId, reply: parsed.reply });
    });
  });
}

export async function handleCodexTurn(params: {
  config: Config;
  userId: string;
  message: string;
}): Promise<string> {
  const { config, userId, message } = params;
  fs.mkdirSync(config.codexCwd, { recursive: true });
  const sessions = loadSessionMap(config.dataDir);
  const previousSessionId = sessions[userId];
  const result = await runCodex(config, previousSessionId, message);

  if (sessions[userId] !== result.threadId) {
    sessions[userId] = result.threadId;
    saveSessionMap(config.dataDir, sessions);
  }

  return result.reply;
}
