import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export function configDir(): string {
  return process.env.AGENT_LEDGER_CONFIG_DIR || join(homedir(), ".config", "agent-ledger");
}

/** 读取盐；第一次运行时生成 config.json（32 字节随机 hex）。 */
export function loadSalt(): string {
  const dir = configDir();
  const file = join(dir, "config.json");
  if (existsSync(file)) {
    const salt = JSON.parse(readFileSync(file, "utf8")).salt;
    if (typeof salt === "string" && salt.length > 0) return salt;
    throw new Error(`配置文件缺少 salt：${file}`);
  }
  mkdirSync(dir, { recursive: true });
  const salt = randomBytes(32).toString("hex");
  writeFileSync(file, JSON.stringify({ salt }, null, 2) + "\n", { mode: 0o600 });
  return salt;
}
