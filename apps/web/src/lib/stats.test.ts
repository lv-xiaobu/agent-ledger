import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { db } from "@/db";
import { apiKey, modelPrice, rateLimit, user } from "@/db/schema";
import { generateApiKey } from "./api-key";
import { handleIngest } from "./ingest";
import { loadStats, parseStatsParams, renameProject, UnknownStatsProject } from "./stats";

const uid = `stats-${randomUUID()}`;
const other = `stats-${randomUUID()}`;
const model = `model-${uid}`;
const unknown = `unknown-${uid}`;
const keys = new Map<string, string>();
const rateKeys: string[] = [];
const query = (extra = "") => parseStatsParams(new URLSearchParams(`tz=Asia/Shanghai&from=2026-12-01&to=2026-12-02${extra}`))!;
const bucket = (hour: string, speed = "standard", name = model) => ({
  hour: `2026-12-01T${hour}:00:00.000Z`, model: name, speed, turns: 1,
  inputTokens: 1_000_000, outputTokens: 1_000_000, cacheReadTokens: 1_000_000,
  cacheWrite5mTokens: 1_000_000, cacheWrite1hTokens: 1_000_000, webSearchRequests: 1,
});
const upload = (out = 1_000_000) => ({
  projects: [{ projectKey: "p" }], schemaVersion: 1, cliVersion: "test", generatedAt: "2026-12-02T00:00:00.000Z",
  runs: [{
    runKey: "r", sessionKey: "s", projectKey: "p", agentType: "implementer",
    startedAt: "2026-12-01T15:00:00.000Z", endedAt: "2026-12-01T17:00:00.000Z",
    toolCalls: 0, imageReads: 0, fixedWaitSeconds: 0, peakContextTokens: 0, tools: [],
    buckets: [{ ...bucket("15"), outputTokens: out }, bucket("16"), bucket("16", "fast"), bucket("17", "standard", unknown)],
  }],
});

async function post(id: string, payload = upload()) {
  const response = await handleIngest(new Request("http://localhost/api/ingest", { method: "POST",
    headers: { Authorization: `Bearer ${keys.get(id)}` }, body: JSON.stringify(payload) }));
  expect(response.status).toBe(200);
}

beforeAll(async () => {
  for (const id of [uid, other]) {
    await db.insert(user).values({ id, name: id, email: `${id}@test.local` });
    const key = generateApiKey();
    keys.set(id, key.key);
    const [row] = await db.insert(apiKey)
      .values({ userId: id, name: "stats test", keyHash: key.keyHash, keyPrefix: key.keyPrefix })
      .returning({ id: apiKey.id });
    rateKeys.push(`ingest:${row.id}`);
    await post(id);
  }
  const base = { model, speed: "standard", effectiveFrom: new Date("2026-12-01T00:00:00Z"),
    input: "1", output: "5", cacheRead: "0.1", cacheWrite5m: "1.25", cacheWrite1h: "2" };
  await db.insert(modelPrice).values([
    base,
    { ...base, effectiveFrom: new Date("2026-12-01T16:00:00Z"), output: "6" },
    { ...base, speed: "fast", input: "10" },
  ]);
});
afterAll(async () => {
  await db.delete(rateLimit).where(inArray(rateLimit.bucketKey, rateKeys));
  await db.delete(user).where(inArray(user.id, [uid, other]));
  await db.delete(modelPrice).where(eq(modelPrice.model, model));
});

it("按时区归日、价格版本与速度估算，缺价仍计用量", async () => {
  const data = await loadStats(uid, query());
  expect(data.daily.map(day => [day.key, day.cost, day.runs])).toEqual([
    ["2026-12-01", "9.35", 1], ["2026-12-02", "28.7", 1],
  ]);
  expect(data.total).toMatchObject({ cost: "38.05", tokens: 20_000_000, runs: 1, searches: 4, missing: 1 });
  const missing = await loadStats(uid, query(`&model=${unknown}`));
  expect(missing.total).toMatchObject({ tokens: 5_000_000, cost: null, missing: 1 });
  const last = await loadStats(uid, parseStatsParams(new URLSearchParams("tz=Asia/Shanghai&from=2026-12-02&to=2026-12-02"))!);
  expect(last.total).toMatchObject({ tokens: 15_000_000, cost: "28.7", runs: 1 });
});

it("隔离项目归属并允许修改自己的显示名", async () => {
  const own = (await loadStats(uid, query())).projects[0];
  const foreign = (await loadStats(other, query())).projects[0];
  await expect(loadStats(uid, query(`&project=${foreign.id}`))).rejects.toBeInstanceOf(UnknownStatsProject);
  expect(await renameProject(uid, foreign.id, "不能修改")).toBeUndefined();
  expect(await renameProject(uid, own.id, "账本用量")).toEqual({ id: own.id, name: "账本用量" });
  const filtered = await loadStats(uid, query(`&project=${own.id}&model=${model}&agent=implementer`));
  expect(filtered.groups.project[0]).toMatchObject({ key: own.id, label: "账本用量", tokens: 15_000_000 });
  expect((await loadStats(uid, query("&agent=verifier"))).total.runs).toBe(0);
});

it("重传不累加，修改后的用量覆盖原估算", async () => {
  await post(uid);
  expect((await loadStats(uid, query())).total.cost).toBe("38.05");
  await post(uid, upload(2_000_000));
  expect((await loadStats(uid, query())).total).toMatchObject({ cost: "43.05", runs: 1, tokens: 21_000_000 });
});

it("校验日期、时区与筛选参数", () => {
  const now = new Date("2026-12-01T16:00:00Z");
  expect(parseStatsParams(new URLSearchParams("tz=Asia/Shanghai"), now)?.dates.at(-1)).toBe("2026-12-02");
  for (const invalid of ["tz=Bad/Zone", "from=2026-02-30&to=2026-03-01", "from=2026-12-01",
    "from=2026-12-02&to=2026-12-01", "from=2026-10-01&to=2026-12-01", "project=invalid", "days=3"]) {
    expect(parseStatsParams(new URLSearchParams(invalid), now)).toBeNull();
  }
});
