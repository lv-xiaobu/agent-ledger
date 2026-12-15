import { spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";

type Status = "ok" | "missing_key" | "failed";
const code = (error: unknown) => (error as NodeJS.ErrnoException).code;

export function launchHook(entry: string, argv: string[]) {
  const child = spawn(process.execPath, [entry, ...argv, "--background"], {
    cwd: tmpdir(), detached: true, stdio: "ignore", windowsHide: true,
  });
  child.on("error", () => { process.exitCode = 1; });
  child.unref();
}

const leaseMs = 10 * 60_000;
const workerMs = 4 * 60_000;

function acquire(path: string): boolean {
  try {
    closeSync(openSync(path, "wx", 0o600));
    return true;
  } catch (error) {
    if (code(error) === "EEXIST") return false;
    throw error;
  }
}

function lock(path: string): boolean {
  if (acquire(path)) return true;
  const reap = path + ".reap";
  if (!acquire(reap)) return false;
  try {
    if (!existsSync(path)) return acquire(path);
    if (Date.now() - statSync(path).mtimeMs < leaseMs) return false;
    unlinkSync(path);
    return acquire(path);
  } catch (error) {
    if (code(error) === "ENOENT") return acquire(path);
    throw error;
  } finally {
    unlinkSync(reap);
  }
}

export async function runHook(config: string, key: string | undefined, upload: () => Promise<number>) {
  mkdirSync(config, { recursive: true, mode: 0o700 });
  const lockFile = join(config, ".session-sync.lock");
  const deadline = Date.now() + workerMs + 15_000;
  while (!lock(lockFile)) {
    if (Date.now() >= deadline) return;
    // 上一个会话可能在当前会话写完之前就做了快照，等锁以后再读取完整记录。
    await delay(250);
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const record = (status: Status) => {
    writeFileSync(join(config, "last-sync.json"), JSON.stringify({ status, at: new Date().toISOString() }) + "\n", { mode: 0o600 });
  };
  try {
    if (!key) { record("missing_key"); return; }
    // 超时退出，避免后台任务长期占着本地锁。下次同步会重传相同 runKey。
    timer = setTimeout(() => {
      try { record("failed"); } finally { unlinkSync(lockFile); process.exit(1); }
    }, workerMs);
    record(await upload() === 0 ? "ok" : "failed");
  } catch {
    record("failed");
  } finally {
    clearTimeout(timer);
    unlinkSync(lockFile);
  }
}
