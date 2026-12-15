#!/usr/bin/env node
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { uploadSchema } from "@agent-ledger/schema";
import { configDir, loadSalt } from "./config.js";
import { configureSessionEnd, checkHookEndpoint } from "./init.js";
import { launchHook, runHook } from "./hook.js";
import { parseProjects } from "./parse.js";
import { UploadError, uploadAll } from "./upload.js";

const VERSION = "0.1.0";
const entry = fileURLToPath(import.meta.url);

async function main(): Promise<number> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      "dry-run": { type: "boolean" },
      dir: { type: "string" },
      key: { type: "string" },
      endpoint: { type: "string" },
      "max-runs-per-request": { type: "string" },
      settings: { type: "string" },
      remove: { type: "boolean" },
      "config-dir": { type: "string" },
      "agent-ledger-managed-hook": { type: "boolean" },
      background: { type: "boolean" },
    },
  });
  const command = positionals[0];
  const claudeDir = process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
  const automatic = command === "hook";
  const dir = values.dir ?? join(claudeDir, "projects");
  const config = resolve(values["config-dir"] ?? configDir());
  const endpoint = values.endpoint ?? process.env.AGENT_LEDGER_ENDPOINT;
  if (command === "init") {
    if (values.key !== undefined) throw new Error("init 不接收 --key；请给 Claude Code 设置 AGENT_LEDGER_KEY 环境变量");
    const changed = configureSessionEnd({
      settings: values.settings ?? join(claudeDir, "settings.json"), entry, config, projects: dir, endpoint, remove: values.remove,
    });
    console.log(values.remove ? (changed ? "已移除自动同步钩子" : "未安装自动同步钩子")
      : (changed ? "已安装自动同步钩子；Claude Code 需要继承 AGENT_LEDGER_KEY" : "自动同步钩子已安装"));
    return 0;
  }
  if (automatic && values["agent-ledger-managed-hook"] && !values.background) {
    launchHook(entry, process.argv.slice(2));
    return 0;
  }
  if (command !== "sync" && !(automatic && values["agent-ledger-managed-hook"] && values.background)) {
    console.error("用法：agent-ledger sync [--dry-run] [--dir <目录>] [--key <密钥>] [--endpoint <地址>]，或 agent-ledger init [--endpoint <地址> | --remove]");
    return 2;
  }
  const key = automatic ? process.env.AGENT_LEDGER_KEY : values.key ?? process.env.AGENT_LEDGER_KEY;
  if (!automatic && !values["dry-run"] && !key) {
    console.error("缺少密钥：在网站 /settings/keys 生成，用 --key 或环境变量 AGENT_LEDGER_KEY 传入");
    return 1;
  }
  const maxRuns = Number(values["max-runs-per-request"] ?? 200);
  if (!Number.isInteger(maxRuns) || maxRuns < 1) {
    console.error("--max-runs-per-request 必须是正整数");
    return 2;
  }
  if (automatic) {
    await runHook(config, key, () => sync(dir, config, maxRuns, key, checkHookEndpoint(values.endpoint ?? ""), false, true));
    return 0;
  }
  return sync(dir, config, maxRuns, key, endpoint ?? "http://localhost:3000", values["dry-run"] ?? false, false);
}

async function sync(dir: string, config: string, maxRuns: number, key: string | undefined, endpoint: string, dryRun: boolean, quiet: boolean) {
  const salt = loadSalt(config);
  const { projects, runs } = await parseProjects(dir, salt);
  const upload = uploadSchema.parse({ schemaVersion: 1, cliVersion: VERSION, generatedAt: new Date().toISOString(), projects, runs });
  if (dryRun) {
    process.stdout.write(JSON.stringify(upload, null, 2) + "\n");
    return 0;
  }
  try {
    const r = await uploadAll(upload, { key: key!, endpoint, maxRunsPerRequest: maxRuns });
    if (!quiet) console.log(`已上传 ${r.runs} 条运行，共 ${r.batches} 批`);
    return 0;
  } catch (err) {
    if (err instanceof UploadError) {
      if (!quiet) console.error(err.message);
      return 1;
    }
    throw err;
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    console.error(`错误：${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  },
);
