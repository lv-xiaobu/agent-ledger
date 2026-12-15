import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { project } from "@/db/schema";

const dayMs = 86_400_000;
const optionalLabel = z.string().min(1).max(256).optional();
const paramsSchema = z.object({
  tz: z.string().max(128).regex(/^[A-Za-z0-9_+./-]+$/).default("UTC"),
  days: z.enum(["7", "30"]).default("7"),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  project: z.uuid().optional(),
  agent: optionalLabel,
  model: optionalLabel,
});

export function parseStatsParams(params = new URLSearchParams(), now = new Date()) {
  const parsed = paramsSchema.safeParse(Object.fromEntries(params));
  if (!parsed.success) return null;
  const { tz, days, from, to, ...filters } = parsed.data;
  let today: string;
  try {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
    today = ["year", "month", "day"].map(type => parts.find(part => part.type === type)!.value).join("-");
  } catch {
    return null;
  }
  if (Boolean(from) !== Boolean(to)) return null;
  const last = Date.parse(to ?? today);
  const first = from ? Date.parse(from) : last - (Number(days) - 1) * dayMs;
  const length = (last - first) / dayMs + 1;
  if (!Number.isInteger(length) || length < 1 || length > 31 || first < Date.parse("0001-01-01")) return null;
  const dates = Array.from({ length }, (_, i) => new Date(first + i * dayMs).toISOString().slice(0, 10));
  return { tz, dates, ...filters };
}

export class UnknownStatsProject extends Error {}

type StatsParams = NonNullable<ReturnType<typeof parseStatsParams>>;
export type Usage = {
  runs: number; input: number; output: number; cacheRead: number; cacheWrite5m: number; cacheWrite1h: number;
  tokens: number; searches: number; cost: string | null; missing: number;
};
export type Breakdown = Usage & { key: string; label: string };
export type Stats = {
  tz: string; dates: string[]; total: Usage; daily: Breakdown[];
  groups: Record<"project" | "agent" | "model", Breakdown[]>;
  projects: { id: string; name: string }[]; agents: string[]; models: string[];
};
type QueryRow = {
  dimension: "total" | "day" | "project" | "agent" | "model" | "project-option" | "agent-option" | "model-option";
  key: string; label: string | null; runs: string; input: string; output: string;
  cache_read: string; write5m: string; write1h: string; searches: string; cost: string | null; missing: string;
};

const empty: Usage = { runs: 0, input: 0, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, tokens: 0, searches: 0, cost: null, missing: 0 };

export async function loadStats(userId: string, params: StatsParams): Promise<Stats> {
  const { dates, tz, project: projectId, agent, model } = params;
  // 先按 UTC 范围走 (user_id, hour) 索引，再按所在地日期聚合。同一 SQL 快照供所有面板使用。
  const rows = await db.execute<QueryRow>(sql`
    with owned as (
      select id, display_name from project where user_id = ${userId}
    ), windowed as materialized (
      select b.*, r.agent_type
      from usage_bucket b
      join run r on r.id = b.run_id and r.user_id = b.user_id and r.project_id = b.project_id
      join owned p on p.id = b.project_id
      where b.user_id = ${userId}
        and b.hour >= (${dates[0]}::date::timestamp at time zone ${tz})
        and b.hour < ((${dates.at(-1)}::date + 1)::timestamp at time zone ${tz})
    ), priced as (
      select b.*, (b.hour at time zone ${tz})::date::text as day,
        (b.input_tokens * p.input + b.output_tokens * p.output + b.cache_read_tokens * p.cache_read
          + b.cache_write_5m_tokens * p.cache_write_5m + b.cache_write_1h_tokens * p.cache_write_1h) * 0.000001 as cost
      from windowed b
      left join lateral (
        select input, output, cache_read, cache_write_5m, cache_write_1h from model_price
        where model = b.model and speed = b.speed and effective_from <= b.hour
        order by effective_from desc limit 1
      ) p on true
      where (${projectId ?? null}::uuid is null or b.project_id = ${projectId ?? null}::uuid)
        and (${agent ?? null}::text is null or b.agent_type = ${agent ?? null})
        and (${model ?? null}::text is null or b.model = ${model ?? null})
    ), groups as (
      select case when grouping(day) = 0 then 'day' when grouping(project_id) = 0 then 'project'
        when grouping(agent_type) = 0 then 'agent' when grouping(model) = 0 then 'model' else 'total' end as dimension,
        coalesce(day, project_id::text, agent_type, model, '') as key, null::text as label,
        count(distinct run_id)::text as runs, sum(input_tokens)::text as input, sum(output_tokens)::text as output,
        sum(cache_read_tokens)::text as cache_read, sum(cache_write_5m_tokens)::text as write5m,
        sum(cache_write_1h_tokens)::text as write1h, sum(web_search_requests)::text as searches,
        trim_scale(sum(cost))::text as cost, count(*) filter (where cost is null)::text as missing
      from priced group by grouping sets ((), (day), (project_id), (agent_type), (model))
    ), options as (
      select 'project-option' as dimension, id::text as key, display_name as label from owned
      union all select distinct 'agent-option', agent_type, null from windowed
      union all select distinct 'model-option', model, null from windowed
    )
    select * from groups union all
    select dimension, key, label, null, null, null, null, null, null, null, null, null from options
  `);
  const projects = rows.filter(row => row.dimension === "project-option")
    .map(row => ({ id: row.key, name: row.label! })).sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
  if (projectId && !projects.some(item => item.id === projectId)) throw new UnknownStatsProject();
  const result: Stats = { tz, dates, total: empty, daily: [], groups: { project: [], agent: [], model: [] },
    projects, agents: [], models: [] };
  const daily = new Map<string, Breakdown>();
  const names = new Map(projects.map(item => [item.id, item.name]));
  for (const row of rows) {
    if (row.dimension === "project-option") continue;
    if (row.dimension === "agent-option") { result.agents.push(row.key); continue; }
    if (row.dimension === "model-option") { result.models.push(row.key); continue; }
    const counts = [row.input, row.output, row.cache_read, row.write5m, row.write1h].map(Number);
    const [input, output, cacheRead, cacheWrite5m, cacheWrite1h] = counts;
    const usage = { runs: Number(row.runs), input, output, cacheRead, cacheWrite5m, cacheWrite1h,
      tokens: counts.reduce((sum, value) => sum + value, 0), searches: Number(row.searches), cost: row.cost, missing: Number(row.missing) };
    const group = { ...usage, key: row.key, label: names.get(row.key) ?? row.key };
    if (row.dimension === "total") result.total = usage;
    else if (row.dimension === "day") daily.set(row.key, group);
    else result.groups[row.dimension].push(group);
  }
  result.daily = dates.map(date => daily.get(date) ?? { ...empty, key: date, label: date });
  for (const group of Object.values(result.groups)) {
    group.sort((a, b) => Number(b.cost) - Number(a.cost) || b.tokens - a.tokens || a.label.localeCompare(b.label));
  }
  result.agents.sort();
  result.models.sort();
  return result;
}

export async function renameProject(userId: string, id: string, name: string) {
  const [row] = await db.update(project).set({ displayName: name })
    .where(and(eq(project.id, id), eq(project.userId, userId)))
    .returning({ id: project.id, name: project.displayName });
  return row;
}
