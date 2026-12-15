import { spawn, spawnSync } from "node:child_process";
import { createServer, type Server } from "node:http";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { uploadSchema } from "@agent-ledger/schema";

const here = dirname(fileURLToPath(import.meta.url));
const cli = join(here, "..", "dist", "cli.js");
const KEY = "al_TESTKEY_canary_0123456789abcdef";
let projects: string;
let servers: Server[] = [];

interface Got { auth?: string; body: any; raw: number }
type Handler = (n: number) => { status: number; headers?: Record<string, string>; body?: unknown };

async function mock(handler: Handler) {
  const got: Got[] = [];
  const srv = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const buf = Buffer.concat(chunks);
      got.push({ auth: req.headers.authorization, body: JSON.parse(buf.toString()), raw: buf.length });
      const r = handler(got.length);
      res.writeHead(r.status, { "Content-Type": "application/json", ...r.headers });
      res.end(JSON.stringify(r.body ?? { runs: 0, projectsCreated: 0, buckets: 0 }));
    });
  });
  servers.push(srv);
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const port = (srv.address() as { port: number }).port;
  return { got, endpoint: `http://127.0.0.1:${port}` };
}

function run(args: string[], env: Record<string, string> = {}) {
  const cfg = mkdtempSync(join(tmpdir(), "al-cfg-"));
  return new Promise<{ code: number | null; out: string; err: string; cfg: string }>((resolve) => {
    const e = { ...process.env, AGENT_LEDGER_CONFIG_DIR: cfg, ...env };
    delete (e as any).AGENT_LEDGER_KEY;
    delete (e as any).AGENT_LEDGER_ENDPOINT;
    Object.assign(e, env);
    const p = spawn("node", [cli, ...args], { env: e });
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("close", (code) => resolve({ code, out, err, cfg }));
  });
}

beforeAll(() => {
  const root = mkdtempSync(join(tmpdir(), "al-fixture-"));
  expect(spawnSync("node", [join(here, "fixtures", "generate.mjs"), root]).status).toBe(0);
  projects = join(root, "projects");
});
afterEach(async () => {
  await Promise.all(servers.map((s) => new Promise((r) => s.close(r))));
  servers = [];
});

const base = (endpoint: string) => ["sync", "--dir", projects, "--key", KEY, "--endpoint", endpoint];
const noKey = (r: { out: string; err: string; cfg: string }) => {
  expect(r.out + r.err).not.toContain(KEY);
  for (const f of readdirSync(r.cfg)) expect(readFileSync(join(r.cfg, f), "utf8")).not.toContain(KEY);
};

describe("sync 上传", () => {
  it("成功上传，核对请求头和内容", async () => {
    const m = await mock(() => ({ status: 200 }));
    const r = await run(base(m.endpoint));
    expect(r.code).toBe(0);
    expect(r.out).toContain("已上传 3 条运行，共 1 批");
    expect(m.got).toHaveLength(1);
    expect(m.got[0]!.auth).toBe(`Bearer ${KEY}`);
    const up = uploadSchema.parse(m.got[0]!.body);
    expect(up.runs).toHaveLength(3);
    expect(up.cliVersion).toBeTruthy();
    noKey(r);
  });

  it("--max-runs-per-request 1：每批一条，projects 只含引用到的", async () => {
    const m = await mock(() => ({ status: 200 }));
    const r = await run([...base(m.endpoint), "--max-runs-per-request", "1"]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("已上传 3 条运行，共 3 批");
    for (const g of m.got) {
      const up = uploadSchema.parse(g.body);
      expect(up.runs).toHaveLength(1);
      expect(up.projects.map((p) => p.projectKey)).toEqual([up.runs[0]!.projectKey]);
      expect(up.schemaVersion).toBe(1);
      expect(up.generatedAt).toBeTruthy();
    }
  });

  it("环境变量生效，参数优先", async () => {
    const m = await mock(() => ({ status: 200 }));
    const r = await run(["sync", "--dir", projects], { AGENT_LEDGER_KEY: KEY, AGENT_LEDGER_ENDPOINT: m.endpoint });
    expect(r.code).toBe(0);
    expect(m.got[0]!.auth).toBe(`Bearer ${KEY}`);
    const m2 = await mock(() => ({ status: 200 }));
    const r2 = await run(["sync", "--dir", projects, "--endpoint", m2.endpoint, "--key", "al_other"], { AGENT_LEDGER_KEY: KEY, AGENT_LEDGER_ENDPOINT: m.endpoint });
    expect(r2.code).toBe(0);
    expect(m2.got[0]!.auth).toBe("Bearer al_other");
    expect(m.got).toHaveLength(1);
  });

  it("429 后按 Retry-After 重试成功", async () => {
    const m = await mock((n) => (n === 1 ? { status: 429, headers: { "Retry-After": "1" } } : { status: 200 }));
    const r = await run(base(m.endpoint));
    expect(r.code).toBe(0);
    expect(m.got).toHaveLength(2);
    expect(r.out).toContain("共 1 批");
  });

  it("401 立即停止", async () => {
    const m = await mock(() => ({ status: 401, body: { error: "x" } }));
    const r = await run([...base(m.endpoint), "--max-runs-per-request", "1"]);
    expect(r.code).toBe(1);
    expect(r.err).toContain("密钥无效或已吊销");
    expect(r.err).not.toContain("at ");
    expect(m.got).toHaveLength(1);
    noKey(r);
  });

  it("500 停止，带状态码、服务端 error 和已成功批数", async () => {
    const m = await mock((n) => (n === 1 ? { status: 200 } : { status: 500, body: { error: "boom" } }));
    const r = await run([...base(m.endpoint), "--max-runs-per-request", "1"]);
    expect(r.code).toBe(1);
    expect(r.err).toContain("500");
    expect(r.err).toContain("boom");
    expect(r.err).toContain("前 1 批已上传");
    expect(m.got).toHaveLength(2);
    noKey(r);
  });

  it("连不上服务器", async () => {
    const m = await mock(() => ({ status: 200 }));
    const ep = m.endpoint;
    await new Promise((r) => servers.pop()!.close(r));
    const r = await run(base(ep));
    expect(r.code).toBe(1);
    expect(r.err).toContain(`连不上服务器 ${ep}`);
    expect(r.err).not.toContain("at ");
    noKey(r);
  });

  it("没给密钥", async () => {
    const r = await run(["sync", "--dir", projects]);
    expect(r.code).toBe(1);
    expect(r.err).toContain("缺少密钥");
    expect(r.err).toContain("/settings/keys");
  });
});

describe("分批规则", () => {
  it("单批不超过 1MB，超大单条独立成批", async () => {
    const { splitBatches } = await import("../src/upload.js");
    const mkRun = (i: number, pad: number) => ({ projectKey: `p${i % 2}`, pad: "x".repeat(pad), i }) as any;
    const up: any = {
      schemaVersion: 1, cliVersion: "t", generatedAt: "t",
      projects: [{ projectKey: "p0" }, { projectKey: "p1" }],
      runs: [mkRun(0, 400_000), mkRun(1, 400_000), mkRun(2, 400_000), mkRun(3, 1_200_000), mkRun(4, 10)],
    };
    const b = splitBatches(up, 200);
    expect(b.map((x) => x.runs.length)).toEqual([2, 1, 1, 1]);
    expect(b[2]!.runs).toHaveLength(1);
    for (const x of b.filter((y) => y.runs.length > 1 || (y.runs[0] as any).pad.length < 1_000_000)) expect(Buffer.byteLength(JSON.stringify(x))).toBeLessThanOrEqual(1024 * 1024);
    expect(b[1]!.projects).toEqual([{ projectKey: "p0" }]);
  });
});
