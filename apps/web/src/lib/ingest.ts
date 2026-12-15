import { eq, lt, sql } from "drizzle-orm";
import { uploadSchema } from "@agent-ledger/schema";
import { db } from "@/db";
import { project, rateLimit, run, runTool, syncLog, usageBucket } from "@/db/schema";
import { verifyApiKey } from "./api-key";

export const MAX_BODY_BYTES = 2 * 1024 * 1024;
export const RATE_LIMIT_PER_MINUTE = 20;
const CHUNK = 2000;

const json = (body: unknown, status: number, headers?: Record<string, string>) =>
  Response.json(body, { status, headers });

function chunks<T>(rows: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += CHUNK) out.push(rows.slice(i, i + CHUNK));
  return out;
}

class BadRequest extends Error {}

async function reject(userId: string, keyId: string, bytes: number, reason: string, status: number) {
  try {
    await db.insert(syncLog).values({
      userId, apiKeyId: keyId, runs: 0, bytes, status: "rejected", error: reason.slice(0, 2000),
    });
  } catch (e) {
    console.error("[ingest] 写 sync_log 失败", e);
  }
  return json({ error: reason }, status);
}

export async function handleIngest(req: Request): Promise<Response> {
  const auth = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(\S+)$/i.exec(auth);
  const who = m ? await verifyApiKey(m[1]) : null;
  if (!who) return json({ error: "密钥无效或已吊销" }, 401);
  const { userId, keyId } = who;

  // 限流：固定窗口，一条 SQL 加一并返回新值
  const now = new Date();
  const windowStart = new Date(Math.floor(now.getTime() / 60000) * 60000);
  const rl = await db.execute<{ count: number }>(sql`
    insert into rate_limit (bucket_key, window_start, count)
    values (${`ingest:${keyId}`}, ${windowStart.toISOString()}, 1)
    on conflict (bucket_key, window_start) do update set count = rate_limit.count + 1
    returning count`);
  await db
    .delete(rateLimit)
    .where(lt(rateLimit.windowStart, new Date(now.getTime() - 3600_000)))
    .catch((e) => console.error("[ingest] 清理 rate_limit 失败", e));
  if (Number(rl[0].count) > RATE_LIMIT_PER_MINUTE) {
    const retry = Math.max(1, Math.ceil((windowStart.getTime() + 60000 - now.getTime()) / 1000));
    return json({ error: "请求过于频繁，请稍后再试" }, 429, { "Retry-After": String(retry) });
  }

  // 大小
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) {
    return reject(userId, keyId, Math.min(declared, 2147483647), "请求体超过 2MB", 413);
  }
  const buf = Buffer.from(await req.arrayBuffer());
  const bytes = buf.length;
  if (bytes > MAX_BODY_BYTES) return reject(userId, keyId, bytes, "请求体超过 2MB", 413);

  // 校验
  let raw: unknown;
  try {
    raw = JSON.parse(buf.toString("utf8"));
  } catch {
    return reject(userId, keyId, bytes, "请求体不是合法 JSON", 400);
  }
  const parsed = uploadSchema.safeParse(raw);
  if (!parsed.success) {
    const reason = parsed.error.issues
      .slice(0, 10)
      .map((i) => `${i.path.join(".") || "(根)"}: ${i.message}`)
      .join("; ");
    return reject(userId, keyId, bytes, `载荷格式不对：${reason}`, 400);
  }
  const data = parsed.data;
  const projectKeys = new Set(data.projects.map((p) => p.projectKey));
  const runKeys = new Set<string>();
  for (const [i, r] of data.runs.entries()) {
    let bad: string | null = null;
    if (!projectKeys.has(r.projectKey)) bad = `runs.${i}.projectKey: 不在 projects 列表里`;
    else if (runKeys.has(r.runKey)) bad = `runs.${i}.runKey: 重复`;
    else if (new Set(r.buckets.map((b) => `${b.hour}|${b.model}|${b.speed}`)).size !== r.buckets.length)
      bad = `runs.${i}.buckets: 小时、模型、速度重复`;
    else if (new Set(r.tools.map((t) => t.name)).size !== r.tools.length)
      bad = `runs.${i}.tools: 工具名重复`;
    if (bad) return reject(userId, keyId, bytes, `载荷内容不对：${bad}`, 400);
    runKeys.add(r.runKey);
  }

  // 写入
  try {
    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);

      const existing = await tx
        .select({ id: project.id, projectKey: project.projectKey })
        .from(project)
        .where(eq(project.userId, userId));
      const idByKey = new Map(existing.map((p) => [p.projectKey, p.id]));
      const fresh = [...projectKeys].filter((k) => !idByKey.has(k));
      if (fresh.length) {
        const inserted = await tx
          .insert(project)
          .values(
            fresh.map((k, i) => ({
              userId, projectKey: k, displayName: `项目 ${existing.length + i + 1}`,
            })),
          )
          .returning({ id: project.id, projectKey: project.projectKey });
        for (const p of inserted) idByKey.set(p.projectKey, p.id);
      }

      const idByRun = new Map<string, string>();
      const runRows = data.runs.map((r) => ({
        userId,
        projectId: idByKey.get(r.projectKey)!,
        runKey: r.runKey,
        sessionKey: r.sessionKey,
        agentType: r.agentType,
        startedAt: new Date(r.startedAt),
        endedAt: new Date(r.endedAt),
        toolCalls: r.toolCalls,
        imageReads: r.imageReads,
        fixedWaitSeconds: String(r.fixedWaitSeconds),
        peakContextTokens: r.peakContextTokens,
        cliVersion: data.cliVersion,
        updatedAt: new Date(),
      }));
      for (const part of chunks(runRows)) {
        const rows = await tx
          .insert(run)
          .values(part)
          .onConflictDoUpdate({
            target: [run.userId, run.runKey],
            set: {
              projectId: sql`excluded.project_id`,
              sessionKey: sql`excluded.session_key`,
              agentType: sql`excluded.agent_type`,
              startedAt: sql`excluded.started_at`,
              endedAt: sql`excluded.ended_at`,
              toolCalls: sql`excluded.tool_calls`,
              imageReads: sql`excluded.image_reads`,
              fixedWaitSeconds: sql`excluded.fixed_wait_seconds`,
              peakContextTokens: sql`excluded.peak_context_tokens`,
              cliVersion: sql`excluded.cli_version`,
              updatedAt: sql`now()`,
            },
          })
          .returning({ id: run.id, runKey: run.runKey });
        for (const r of rows) idByRun.set(r.runKey, r.id);
      }

      const ids = [...idByRun.values()];
      for (const part of chunks(ids)) {
        const list = sql.join(part.map((id) => sql`${id}::uuid`), sql`, `);
        await tx.execute(sql`delete from usage_bucket where run_id in (${list})`);
        await tx.execute(sql`delete from run_tool where run_id in (${list})`);
      }

      const bucketRows = data.runs.flatMap((r) =>
        r.buckets.map((b) => ({
          runId: idByRun.get(r.runKey)!,
          hour: new Date(b.hour),
          model: b.model,
          speed: b.speed,
          userId,
          projectId: idByKey.get(r.projectKey)!,
          turns: b.turns,
          inputTokens: b.inputTokens,
          outputTokens: b.outputTokens,
          cacheReadTokens: b.cacheReadTokens,
          cacheWrite5mTokens: b.cacheWrite5mTokens,
          cacheWrite1hTokens: b.cacheWrite1hTokens,
          webSearchRequests: b.webSearchRequests,
        })),
      );
      for (const part of chunks(bucketRows)) await tx.insert(usageBucket).values(part);

      const toolRows = data.runs.flatMap((r) =>
        r.tools.map((t) => ({ runId: idByRun.get(r.runKey)!, toolName: t.name, calls: t.calls })),
      );
      for (const part of chunks(toolRows)) await tx.insert(runTool).values(part);

      await tx.insert(syncLog).values({
        userId, apiKeyId: keyId, runs: data.runs.length, bytes, status: "ok",
      });
      return { runs: data.runs.length, projectsCreated: fresh.length, buckets: bucketRows.length };
    });
    return json(result, 200);
  } catch (e) {
    console.error("[ingest] 写入失败", e);
    return json({ error: "服务器内部错误" }, 500);
  }
}
