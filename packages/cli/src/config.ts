import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, linkSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export function configDir(): string {
  return process.env.AGENT_LEDGER_CONFIG_DIR || join(homedir(), ".config", "agent-ledger");
}

/** 读取盐；第一次运行时生成 config.json（32 字节随机 hex）。 */
export function loadSalt(dir = configDir()): string {
  const file = join(dir, "config.json");
  if (existsSync(file)) {
    const salt = JSON.parse(readFileSync(file, "utf8")).salt;
    if (typeof salt === "string" && salt.length > 0) return salt;
    throw new Error(`配置文件缺少 salt：${file}`);
  }
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const salt = randomBytes(32).toString("hex");
  const temp = join(dir, ".salt-" + randomUUID());
  writeFileSync(temp, JSON.stringify({ salt }, null, 2) + "\n", { mode: 0o600, flag: "wx" });
  try {
    linkSync(temp, file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    return loadSalt(dir);
  } finally {
    unlinkSync(temp);
  }
  return salt;
}
