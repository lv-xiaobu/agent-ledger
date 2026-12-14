import { createHmac } from "node:crypto";
import { createReadStream, existsSync, readFileSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { Bucket, Run } from "@agent-ledger/schema";

export const hmac = (salt: string, value: string): string => createHmac("sha256", salt).update(value).digest("hex");

interface Usage {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number };
  speed?: string;
  server_tool_use?: { web_search_requests?: number };
}

interface Kept {
  usage: Usage;
  timestamp?: string;
  model?: string;
}

export interface FileStats {
  startedAt: string;
  endedAt: string;
  toolCalls: number;
  imageReads: number;
  fixedWaitSeconds: number;
  peakContextTokens: number;
  tools: { name: string; calls: number }[];
  buckets: Bucket[];
}

const n = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) ? x : 0);
const sum = (re: RegExp, s: string): number => [...s.matchAll(re)].reduce((a, m) => a + parseFloat(m[1]!), 0);

function hourOf(ts: string): string | null {
  const t = Date.parse(ts);
  if (Number.isNaN(t)) return null;
  return new Date(t - (t % 3600000)).toISOString();
}

export async function scanFile(path: string): Promise<FileStats | null> {
  const kept = new Map<string, Kept>();
  const tools = new Map<string, number>();
  let first: string | undefined;
  let last: string | undefined;
  let toolCalls = 0;
  let imageReads = 0;
  let wait = 0;

  const rl = createInterface({ input: createReadStream(path, { encoding: "utf8" }), crlfDelay: Infinity });
  for await (const line of rl) {
    let d: any;
    try {
      d = JSON.parse(line);
    } catch {
      continue;
    }
    if (!d || typeof d !== "object") continue;
    if (d.timestamp) {
      first ??= d.timestamp;
      last = d.timestamp;
    }
    if (d.type !== "assistant") continue;
    const msg = d.message || {};
    if (msg.usage && msg.id) kept.set(msg.id, { usage: msg.usage, timestamp: d.timestamp, model: msg.model });
    if (!Array.isArray(msg.content)) continue;
    for (const c of msg.content) {
      if (!c || c.type !== "tool_use") continue;
      toolCalls++;
      const name = String(c.name);
      tools.set(name, (tools.get(name) ?? 0) + 1);
      const inp = c.input || {};
      if (name === "Bash") {
        const cmd = String(inp.command ?? "");
        wait += sum(/\bsleep\s+([\d.]+)/g, cmd) + sum(/\bwait\s+(\d+)\b/g, cmd) / 1000;
      }
      if (name === "Read" && /\.(png|jpe?g|webp)$/i.test(String(inp.file_path ?? ""))) imageReads++;
    }
  }
  if (!first || !last) return null;

  const buckets = new Map<string, Bucket>();
  let peak = 0;
  for (const { usage: u, timestamp, model } of kept.values()) {
    const hour = (timestamp && hourOf(timestamp)) || hourOf(first) || new Date(0).toISOString();
    const speed = u.speed || "standard";
    const m = model || "unknown";
    const key = `${hour}|${m}|${speed}`;
    let b = buckets.get(key);
    if (!b) {
      b = { hour, model: m, speed, turns: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWrite5mTokens: 0, cacheWrite1hTokens: 0, webSearchRequests: 0 };
      buckets.set(key, b);
    }
    const cc = u.cache_creation;
    const has = cc && (cc.ephemeral_5m_input_tokens !== undefined || cc.ephemeral_1h_input_tokens !== undefined);
    const w5 = has ? n(cc!.ephemeral_5m_input_tokens) : n(u.cache_creation_input_tokens);
    const w1 = has ? n(cc!.ephemeral_1h_input_tokens) : 0;
    b.turns++;
    b.inputTokens += n(u.input_tokens);
    b.outputTokens += n(u.output_tokens);
    b.cacheReadTokens += n(u.cache_read_input_tokens);
    b.cacheWrite5mTokens += w5;
    b.cacheWrite1hTokens += w1;
    b.webSearchRequests += n(u.server_tool_use?.web_search_requests);
    peak = Math.max(peak, n(u.input_tokens) + n(u.cache_read_input_tokens) + n(u.cache_creation_input_tokens));
  }
  return {
    startedAt: new Date(first).toISOString(),
    endedAt: new Date(last).toISOString(),
    toolCalls,
    imageReads,
    fixedWaitSeconds: Math.round(wait * 1000) / 1000,
    peakContextTokens: peak,
    tools: [...tools].map(([name, calls]) => ({ name, calls })).sort((a, b) => a.name.localeCompare(b.name)),
    buckets: [...buckets.values()].sort((a, b) => a.hour.localeCompare(b.hour) || a.model.localeCompare(b.model) || a.speed.localeCompare(b.speed)),
  };
}

async function subdirs(dir: string): Promise<string[]> {
  return (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort();
}

function agentTypeOf(jsonl: string): string {
  const meta = jsonl.replace(/\.jsonl$/, ".meta.json");
  if (!existsSync(meta)) return "unknown";
  try {
    const t = JSON.parse(readFileSync(meta, "utf8")).agentType;
    return typeof t === "string" && t ? t : "unknown";
  } catch {
    return "unknown";
  }
}

export async function parseProjects(dir: string, salt: string): Promise<{ projects: { projectKey: string }[]; runs: Run[] }> {
  const st = await stat(dir).catch(() => null);
  if (!st || !st.isDirectory()) throw new Error(`目录不存在或不是目录：${dir}`);
  const projects: { projectKey: string }[] = [];
  const runs: Run[] = [];

  const add = async (file: string, project: string, sessionId: string, agentId: string, agentType: string) => {
    const s = await scanFile(file);
    if (!s) return;
    runs.push({
      runKey: hmac(salt, `${sessionId}:${agentId}`),
      sessionKey: hmac(salt, sessionId),
      projectKey: hmac(salt, project),
      agentType,
      ...s,
    });
  };

  for (const project of await subdirs(dir)) {
    const pdir = join(dir, project);
    const before = runs.length;
    const entries = (await readdir(pdir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      if (e.isFile() && e.name.endsWith(".jsonl")) {
        await add(join(pdir, e.name), project, e.name.slice(0, -6), "main", "main");
      } else if (e.isDirectory()) {
        const sub = join(pdir, e.name, "subagents");
        if (!existsSync(sub)) continue;
        for (const f of (await readdir(sub)).sort()) {
          const m = /^agent-(.+)\.jsonl$/.exec(f);
          if (m) await add(join(sub, f), project, e.name, m[1]!, agentTypeOf(join(sub, f)));
        }
      }
    }
    if (runs.length > before) projects.push({ projectKey: hmac(salt, project) });
  }
  return { projects, runs };
}
