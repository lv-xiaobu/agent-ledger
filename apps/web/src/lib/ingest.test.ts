import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/db";
import { apiKey, project, run, runTool, syncLog, usageBucket, user } from "@/db/schema";
import { generateApiKey } from "./api-key";
import { handleIngest } from "./ingest";

const U1 = "vitest-ingest-u1";
const U2 = "vitest-ingest-u2";
const keys: Record<string, { key: string; id: string }> = {};

async function mkUser(id: string, label: string) {
  await db.insert(user).values({ id, name: id, email: `${id}@test.local` });
  const g = generateApiKey();
  const [row] = await db
    .insert(apiKey)
    .values({ userId: id, name: label, keyPrefix: g.keyPrefix, keyHash: g.keyHash })
    .returning();
  keys[label] = { key: g.key, id: row.id };
}
const clean = () => db.delete(user).where(sql`${user.id} in (${U1}, ${U2})`);

function payload() {
  const bucket = (h: number, model: string, out: number) => ({
    hour: `2026-12-01T${String(h).padStart(2, "0")}:00:00.000Z`, model, speed: "standard",
    turns: 2, inputTokens: 10, outputTokens: out, cacheReadTokens: 5,
    cacheWrite5mTokens: 3, cacheWrite1hTokens: 1, webSearchRequests: 0,
  });
  const mk = (n: number, pk: string) => ({
    runKey: `rk${n}`, sessionKey: `sk${n}`, projectKey: pk, agentType: "main",
    startedAt: "2026-12-01T00:10:00.000Z", endedAt: "2026-12-01T03:10:00.000Z",
    toolCalls: 4, imageReads: 0, fixedWaitSeconds: 1.5, peakContextTokens: 100,
    tools: [{ name: "Bash", calls: 3 }, { name: "Read", calls: 1 }],
    buckets: [bucket(0, "m1", 100), bucket(1, "m1", 200), bucket(2, "m2", 300)],
  });
  return {
    schemaVersion: 1, cliVersion: "0.0.0-test", generatedAt: "2026-12-02T00:00:00.000Z",
    projects: [{ projectKey: "pA" }, { projectKey: "pB" }],
    runs: [mk(1, "pA"), mk(2, "pA"), mk(3, "pB")],
  };
}

const post = (k: string, body: unknown) =>
  handleIngest(
    new Request("http://x/api/ingest", {
      method: "POST",
      headers: { authorization: `Bearer ${k}` },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

async function counts(uid: string) {
  const c = async (t: typeof run | typeof usageBucket | typeof runTool | typeof project | typeof syncLog) => {
    if (t === runTool) {
      const r = await db.execute<{ n: number }>(
        sql`select count(*)::int n from run_tool rt join run r on r.id = rt.run_id where r.user_id = ${uid}`);
      return r[0].n;
    }
    const col = (t as typeof run).userId;
    const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(t as typeof run).where(eq(col, uid));
    return r.n;
  };
  const [s] = await db
    .select({ o: sql<number>`coalesce(sum(output_tokens),0)::int` })
    .from(usageBucket).where(eq(usageBucket.userId, uid));
  return {
    project: await c(project), run: await c(run), bucket: await c(usageBucket),
    tool: await c(runTool), out: s.o,
  };
}

describe("POST /api/ingest（连本地库）", () => {
  beforeAll(async () => {
    await clean();
    await mkUser(U1, "k1");
    await mkUser(U2, "k2");
    await db.insert(apiKey).values([1, 2].map((i) => {
      const g = generateApiKey();
      keys[`extra${i}`] = { key: g.key, id: "" };
      return { userId: U1, name: `extra${i}`, keyPrefix: g.keyPrefix, keyHash: g.keyHash };
    }));
  });
  afterAll(clean);

  it("首传、重复传不变", async () => {
    const res = await post(keys.k1.key, payload());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ runs: 3, projectsCreated: 2, buckets: 9 });
    const first = await counts(U1);
    expect(first).toEqual({ project: 2, run: 3, bucket: 9, tool: 6, out: 1800 });
    const names = (await db.select().from(project).where(eq(project.userId, U1))).map((p) => p.displayName).sort();
    expect(names).toEqual(["项目 1", "项目 2"]);
    expect((await post(keys.k1.key, payload())).status).toBe(200);
    expect(await counts(U1)).toEqual(first);
    const logs = await db.select().from(syncLog).where(eq(syncLog.userId, U1));
    expect(logs).toHaveLength(2);
    expect(logs[0]).toMatchObject({ status: "ok", runs: 3, apiKeyId: keys.k1.id });
    expect(logs[0].bytes).toBe(Buffer.byteLength(JSON.stringify(payload())));
  });

  it("改值后覆盖、删桶后库里也删", async () => {
    const p = payload();
    p.runs[0].buckets[0].outputTokens += 1000;
    p.runs[0].buckets.splice(2, 1);
    expect((await post(keys.k1.key, p)).status).toBe(200);
    const [r] = await db.select().from(run).where(and(eq(run.userId, U1), eq(run.runKey, "rk1")));
    const bs = await db.select().from(usageBucket).where(eq(usageBucket.runId, r.id));
    expect(bs).toHaveLength(2);
    expect(bs.find((b) => b.model === "m1" && b.hour.getUTCHours() === 0)!.outputTokens).toBe(1100);
    expect(bs.find((b) => b.model === "m2")).toBeUndefined();
    expect(await counts(U1)).toMatchObject({ run: 3, bucket: 8, out: 1800 + 1000 - 300 });
  });

  it("坏载荷 400 并写 rejected；projectKey 不存在 400", async () => {
    const before = await counts(U1);
    const p = payload();
    p.runs[0].projectKey = "nope";
    const r1 = await post(keys.k1.key, p);
    expect(r1.status).toBe(400);
    expect((await r1.json()).error).toContain("projectKey");
    const r2 = await post(keys.k1.key, "{oops");
    expect(r2.status).toBe(400);
    const neg = payload();
    neg.runs[0].buckets[0].outputTokens = -1;
    const r3 = await post(keys.k1.key, neg);
    expect(r3.status).toBe(400);
    expect((await r3.json()).error).toContain("outputTokens");
    expect(await counts(U1)).toEqual(before);
    const rej = await db.select().from(syncLog).where(and(eq(syncLog.userId, U1), eq(syncLog.status, "rejected")));
    expect(rej).toHaveLength(3);
    expect(rej.every((l) => l.runs === 0 && l.error)).toBe(true);
  });

  it("401 与 413", async () => {
    expect((await post("al_bad", payload())).status).toBe(401);
    const big = JSON.stringify({ pad: "x".repeat(2 * 1024 * 1024 + 1) });
    expect((await post(keys.k1.key, big)).status).toBe(413);
  });

  it("两个用户隔离", async () => {
    const u1 = await counts(U1);
    expect((await post(keys.k2.key, payload())).status).toBe(200);
    expect(await counts(U1)).toEqual(u1);
    expect(await counts(U2)).toMatchObject({ project: 2, run: 3, bucket: 9, out: 1800 });
  });

  it("并发两次同载荷结果一致", async () => {
    await db.delete(run).where(eq(run.userId, U2));
    await db.delete(project).where(eq(project.userId, U2));
    const [a, b] = await Promise.all([post(keys.k2.key, payload()), post(keys.k2.key, payload())]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(await counts(U2)).toEqual({ project: 2, run: 3, bucket: 9, tool: 6, out: 1800 });
    const names = (await db.select().from(project).where(eq(project.userId, U2))).map((p) => p.displayName).sort();
    expect(names).toEqual(["项目 1", "项目 2"]);
  });

  it("限流：第 21 次 429 带 Retry-After，别的密钥不受影响", async () => {
    const k = keys.extra1.key;
    const empty = { ...payload(), projects: [], runs: [] };
    // 避开整分钟边界造成窗口切换
    if (new Date().getSeconds() > 50) await new Promise((r) => setTimeout(r, 11000));
    const codes: number[] = [];
    let last: Response | undefined;
    for (let i = 0; i < 21; i++) {
      last = await post(k, empty);
      codes.push(last.status);
    }
    expect(codes.slice(0, 20).every((c) => c === 200)).toBe(true);
    expect(codes[20]).toBe(429);
    expect(Number(last!.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect((await post(keys.extra2.key, empty)).status).toBe(200);
  }, 30000);
});
