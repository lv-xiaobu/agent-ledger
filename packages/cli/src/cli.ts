#!/usr/bin/env node
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { uploadSchema } from "@agent-ledger/schema";
import { loadSalt } from "./config.js";
import { parseProjects } from "./parse.js";
import { UploadError, uploadAll } from "./upload.js";

const VERSION = "0.1.0";

async function main(): Promise<number> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      "dry-run": { type: "boolean" },
      dir: { type: "string" },
      key: { type: "string" },
      endpoint: { type: "string" },
      "max-runs-per-request": { type: "string" },
    },
  });
  if (positionals[0] !== "sync") {
    console.error("用法：agent-ledger sync [--dry-run] [--dir <目录>] [--key <密钥>] [--endpoint <地址>]");
    return 2;
  }
  const key = values.key ?? process.env.AGENT_LEDGER_KEY;
  if (!values["dry-run"] && !key) {
    console.error("缺少密钥：在网站 /settings/keys 生成，用 --key 或环境变量 AGENT_LEDGER_KEY 传入");
    return 1;
  }
  const maxRuns = Number(values["max-runs-per-request"] ?? 200);
  if (!Number.isInteger(maxRuns) || maxRuns < 1) {
    console.error("--max-runs-per-request 必须是正整数");
    return 2;
  }
  const dir = values.dir ?? join(homedir(), ".claude", "projects");
  const salt = loadSalt();
  const { projects, runs } = await parseProjects(dir, salt);
  const upload = uploadSchema.parse({ schemaVersion: 1, cliVersion: VERSION, generatedAt: new Date().toISOString(), projects, runs });
  if (values["dry-run"]) {
    process.stdout.write(JSON.stringify(upload, null, 2) + "\n");
    return 0;
  }
  const endpoint = values.endpoint ?? process.env.AGENT_LEDGER_ENDPOINT ?? "http://localhost:3000";
  try {
    const r = await uploadAll(upload, { key: key!, endpoint, maxRunsPerRequest: maxRuns });
    console.log(`已上传 ${r.runs} 条运行，共 ${r.batches} 批`);
    return 0;
  } catch (err) {
    if (err instanceof UploadError) {
      console.error(err.message);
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
