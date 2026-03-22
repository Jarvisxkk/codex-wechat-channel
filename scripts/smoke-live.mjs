import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { handleCodexTurn } from "../dist/codex.js";

const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "codex-wechat-channel-"));
const dataDir = path.join(tempRoot, "data");
const workDir = path.join(tempRoot, "workspace");

await fs.mkdir(dataDir, { recursive: true });
await fs.mkdir(workDir, { recursive: true });

const config = {
  dataDir,
  weixinBaseUrl: "",
  weixinCdnBaseUrl: "",
  codexBin: process.env.CODEX_BIN || "codex",
  codexCwd: workDir,
  codexModel: process.env.CODEX_MODEL,
  codexSystemPrompt: "只做简短回答，不要解释。",
};

console.log(`[smoke] tempRoot=${tempRoot}`);
console.log("[smoke] this uses temporary directories, but it does send two real requests via your current Codex CLI login");

const first = await handleCodexTurn({
  config,
  userId: "smoke-user",
  message: "只回复 SMOKE_OK_1",
});

const second = await handleCodexTurn({
  config,
  userId: "smoke-user",
  message: "只回复 SMOKE_OK_2",
});

const sessionMap = JSON.parse(await fs.readFile(path.join(dataDir, "codex-sessions.json"), "utf-8"));

console.log(`[smoke] first=${first}`);
console.log(`[smoke] second=${second}`);
console.log(`[smoke] sessionKeys=${Object.keys(sessionMap).join(",")}`);

if (first.trim() !== "SMOKE_OK_1") {
  throw new Error(`unexpected first response: ${first}`);
}

if (second.trim() !== "SMOKE_OK_2") {
  throw new Error(`unexpected second response: ${second}`);
}

if (!sessionMap["smoke-user"]) {
  throw new Error("session map missing smoke-user");
}

console.log("[smoke] PASS");
