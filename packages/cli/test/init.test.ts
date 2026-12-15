import { execFile, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, expect, it } from "vitest";
import { uploadSchema } from "@agent-ledger/schema";

const exec = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const cli = join(here, "../dist/cli.js");
const key = "al_init_fixture_secret";
const roots: string[] = [];
const oldHook = { matcher: "clear", hooks: [{ type: "command", command: "printf preserved" }] };
const posixTest = it.skipIf(process.platform === "win32");

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "al init's $test-"));
  roots.push(root);
  const settings = join(root, "settings.json");
  const config = join(root, "data");
  const projects = join(root, "fixture", "projects");
  const env: NodeJS.ProcessEnv = { ...process.env, CLAUDE_CONFIG_DIR: root, AGENT_LEDGER_CONFIG_DIR: config, AGENT_LEDGER_KEY: key };
  delete env.AGENT_LEDGER_ENDPOINT;
  return { root, settings, config, projects, env };
}
const run = (f: ReturnType<typeof fixture>, args: string[]) => spawnSync(process.execPath, [cli, ...args], {
  env: f.env, encoding: "utf8",
});

async function until(predicate: () => boolean) {
  const expires = Date.now() + 6500;
  while (!predicate()) {
    if (Date.now() > expires) throw new Error("后台同步未在验收窗口内完成");
    await delay(30);
  }
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

posixTest("安装、更新、移除均保留已有配置，重复执行不改写", () => {
  const f = fixture();
  const original = { theme: "dark", hooks: { SessionStart: [oldHook], SessionEnd: [oldHook] } };
  writeFileSync(f.settings, JSON.stringify(original), { mode: 0o600 });
  const args = ["init", "--endpoint", "https://agent-ledger.onrender.com/", "--dir", f.projects];
  expect(run(f, args).status).toBe(0);
  const installed = readFileSync(f.settings, "utf8");
  const parsed = JSON.parse(installed);
  expect(parsed.theme).toBe("dark");
  expect(parsed.hooks.SessionStart).toEqual([oldHook]);
  expect(parsed.hooks.SessionEnd[0]).toEqual(oldHook);
  expect(parsed.hooks.SessionEnd).toHaveLength(2);
  expect(installed).not.toContain(key);
  expect(statSync(f.settings).mode & 0o777).toBe(0o600);
  expect(run(f, args).stdout).toContain("已安装");
  expect(readFileSync(f.settings, "utf8")).toBe(installed);
  expect(run(f, ["init", "--endpoint", "http://127.0.0.1:9000"]).status).toBe(0);
  expect(JSON.parse(readFileSync(f.settings, "utf8")).hooks.SessionEnd).toHaveLength(2);
  expect(run(f, ["init", "--remove"]).status).toBe(0);
  expect(JSON.parse(readFileSync(f.settings, "utf8"))).toEqual(original);
  expect(run(f, ["init", "--remove"]).status).toBe(0);
});

posixTest("坏配置、符号链接和不安全地址不会被写入", () => {
  const f = fixture();
  const valid = ["init", "--endpoint", "https://ledger.example"];
  writeFileSync(f.settings, "{broken");
  expect(run(f, valid).status).toBe(1);
  expect(readFileSync(f.settings, "utf8")).toBe("{broken");
  const path = join(f.root, "symlink.json");
  symlinkSync(f.settings, path);
  expect(run(f, [...valid, "--settings", path]).status).toBe(1);
  const absent = join(f.root, "absent.json");
  expect(run(f, ["init", "--endpoint", "http://ledger.example", "--settings", absent]).status).toBe(1);
  const wrongKey = run(f, [...valid, "--settings", absent, "--key", key]);
  expect(wrongKey.status).toBe(1);
  expect(wrongKey.stderr).not.toContain(key);
  expect(existsSync(absent)).toBe(false);
});

posixTest("实际执行 SessionEnd 命令，后台脱敏上传、串行重传，缺密钥时不上报", async () => {
  const f = fixture();
  expect(spawnSync(process.execPath, [join(here, "fixtures/generate.mjs"), join(f.root, "fixture")]).status).toBe(0);
  const requests: { key?: string; raw: string }[] = [];
  let release: (() => void) | undefined;
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    requests.push({ key: req.headers.authorization, raw: Buffer.concat(chunks).toString() });
    if (requests.length > 2) {
      res.writeHead(401, { "Content-Type": "application/json" }).end(JSON.stringify({ error: key }));
      return;
    }
    await new Promise<void>(resolve => { release = resolve; });
    res.writeHead(200, { "Content-Type": "application/json" }).end("{}");
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const port = (server.address() as { port: number }).port;
    expect(run(f, ["init", "--endpoint", `http://127.0.0.1:${port}`, "--dir", f.projects]).status).toBe(0);
    const command = JSON.parse(readFileSync(f.settings, "utf8")).hooks.SessionEnd[0].hooks[0].command;
    const statusFile = join(f.config, "last-sync.json");
    // 两次 shell 调用都应立即返回，第一批 HTTP 故意等待测试释放。
    await exec("/bin/sh", ["-c", command], { env: f.env, timeout: 1500, cwd: tmpdir() });
    await until(() => requests.length === 1);
    await exec("/bin/sh", ["-c", command], { env: f.env, timeout: 1500, cwd: tmpdir() });
    await delay(120);
    expect(requests).toHaveLength(1);
    expect(existsSync(statusFile)).toBe(false);
    expect(requests[0].key).toBe("Bearer " + key);
    expect(uploadSchema.parse(JSON.parse(requests[0].raw)).runs).toHaveLength(3);
    expect(requests[0].raw).not.toMatch(/CANARY_BODY|canary-sess|canary-proj/);
    release?.();
    await until(() => requests.length === 2);
    expect(uploadSchema.parse(JSON.parse(requests[1].raw)).runs).toEqual(uploadSchema.parse(JSON.parse(requests[0].raw)).runs);
    release?.();
    await until(() => existsSync(statusFile) && !existsSync(join(f.config, ".session-sync.lock")));
    expect(JSON.parse(readFileSync(statusFile, "utf8")).status).toBe("ok");
    await exec("/bin/sh", ["-c", command + " --background"], { env: f.env, timeout: 3000 });
    const rejected = readFileSync(statusFile, "utf8");
    expect(JSON.parse(rejected).status).toBe("failed");
    expect(rejected).not.toContain(key);
    await exec("/bin/sh", ["-c", command + " --background"], { env: { ...f.env, AGENT_LEDGER_KEY: "" }, timeout: 1500 });
    const status = readFileSync(statusFile, "utf8");
    expect(JSON.parse(status).status).toBe("missing_key");
    expect(status).not.toContain(key);
    expect(requests).toHaveLength(3);
  } finally {
    release?.();
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
}, 12_000);
