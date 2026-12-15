import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

type JsonObject = Record<string, unknown>;

function object(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

const marker = "--agent-ledger-managed-hook";
const shellWord = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";
const code = (error: unknown) => (error as NodeJS.ErrnoException).code;

function readSettings(path: string) {
  try {
    const stat = lstatSync(path);
    if (!stat.isFile()) throw new Error("Claude 配置必须是常规文件，请用 --settings 指定实际文件");
    return { text: readFileSync(path, "utf8"), mode: stat.mode & 0o777 };
  } catch (error) {
    if (code(error) !== "ENOENT") throw error;
    return { text: undefined, mode: 0o600 };
  }
}

export function checkHookEndpoint(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("自动同步地址格式不正确");
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.username || url.password || url.search || url.hash || (url.protocol !== "https:" && !(local && url.protocol === "http:"))) {
    throw new Error("自动同步需要 HTTPS 地址，本机开发地址可用 HTTP，且地址不能含凭据、查询参数或片段");
  }
  return url.href.replace(/\/+$/, "");
}

export function configureSessionEnd(options: {
  settings: string; entry: string; config: string; projects: string; endpoint?: string; remove?: boolean;
}): boolean {
  if (process.platform === "win32") throw new Error("自动同步目前支持 macOS 和 Linux");
  const path = resolve(options.settings);
  const original = readSettings(path);
  let parsed: unknown;
  try {
    parsed = original.text === undefined ? {} : JSON.parse(original.text);
  } catch {
    throw new Error("Claude 配置不是有效 JSON，文件未修改");
  }
  if (!object(parsed) || (parsed.hooks !== undefined && !object(parsed.hooks))) {
    throw new Error("Claude 配置的 hooks 格式不正确");
  }
  const hooks = (parsed.hooks ?? {}) as JsonObject;
  const existing = hooks.SessionEnd === undefined ? [] : hooks.SessionEnd;
  if (!Array.isArray(existing) || existing.some(group => !object(group) || !Array.isArray(group.hooks))) {
    throw new Error("Claude 配置的 SessionEnd 格式不正确");
  }
  const managed = (hook: unknown) => object(hook) && hook.type === "command" &&
    typeof hook.command === "string" && hook.command.endsWith(" " + marker);
  const next: JsonObject[] = [];
  for (const group of existing as (JsonObject & { hooks: unknown[] })[]) {
    const rest = group.hooks.filter(hook => !managed(hook));
    if (rest.length === group.hooks.length) next.push(group);
    else if (rest.length) next.push({ ...group, hooks: rest });
  }
  if (!options.remove) {
    if (!options.endpoint) throw new Error("请用 --endpoint 或 AGENT_LEDGER_ENDPOINT 指定自动同步地址");
    const argv = [process.execPath, resolve(options.entry), "hook", "--endpoint", checkHookEndpoint(options.endpoint),
      "--config-dir", resolve(options.config), "--dir", resolve(options.projects)];
    next.push({ hooks: [{ type: "command", command: argv.map(shellWord).join(" ") + " " + marker }] });
  }
  if (JSON.stringify(existing) === JSON.stringify(next)) return false;
  if (next.length) hooks.SessionEnd = next;
  else delete hooks.SessionEnd;
  if (Object.keys(hooks).length) parsed.hooks = hooks;
  else delete parsed.hooks;

  const dir = dirname(path);
  mkdirSync(dir, { recursive: true });
  const temp = resolve(dir, ".agent-ledger-" + randomUUID() + ".tmp");
  writeFileSync(temp, JSON.stringify(parsed, null, 2) + "\n", { mode: original.mode, flag: "wx" });
  try {
    if (readSettings(path).text !== original.text) throw new Error("Claude 配置同时发生了修改，请重试");
    renameSync(temp, path);
  } finally {
    try { unlinkSync(temp); } catch (error) { if (code(error) !== "ENOENT") throw error; }
  }
  return true;
}
