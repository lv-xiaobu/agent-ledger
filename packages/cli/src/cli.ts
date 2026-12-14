#!/usr/bin/env node
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { uploadSchema } from "@agent-ledger/schema";
import { loadSalt } from "./config.js";
import { parseProjects } from "./parse.js";

const VERSION = "0.1.0";

async function main(): Promise<number> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { "dry-run": { type: "boolean" }, dir: { type: "string" } },
  });
  if (positionals[0] !== "sync") {
    console.error("用法：agent-ledger sync --dry-run [--dir <目录>]");
    return 2;
  }
  if (!values["dry-run"]) {
    console.error("上传功能在后续版本提供，目前请加 --dry-run");
    return 1;
  }
  const dir = values.dir ?? join(homedir(), ".claude", "projects");
  const salt = loadSalt();
  const { projects, runs } = await parseProjects(dir, salt);
  const upload = uploadSchema.parse({ schemaVersion: 1, cliVersion: VERSION, generatedAt: new Date().toISOString(), projects, runs });
  process.stdout.write(JSON.stringify(upload, null, 2) + "\n");
  return 0;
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
