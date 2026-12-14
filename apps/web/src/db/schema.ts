import {
  bigint,
  index,
  integer,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth-schema";

export * from "./auth-schema";

const tstz = (name: string) => timestamp(name, { withTimezone: true });
const userId = () =>
  text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" });

export const apiKey = pgTable("api_key", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: userId(),
  name: text("name").notNull(),
  keyPrefix: text("key_prefix").notNull(),
  keyHash: text("key_hash").notNull().unique(),
  createdAt: tstz("created_at").defaultNow().notNull(),
  lastUsedAt: tstz("last_used_at"),
  revokedAt: tstz("revoked_at"),
});

export const project = pgTable(
  "project",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: userId(),
    projectKey: text("project_key").notNull(),
    displayName: text("display_name").notNull(),
    createdAt: tstz("created_at").defaultNow().notNull(),
  },
  (t) => [unique("project_user_id_project_key_unique").on(t.userId, t.projectKey)],
);

export const run = pgTable(
  "run",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: userId(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    runKey: text("run_key").notNull(),
    sessionKey: text("session_key").notNull(),
    agentType: text("agent_type").notNull(),
    startedAt: tstz("started_at").notNull(),
    endedAt: tstz("ended_at").notNull(),
    toolCalls: integer("tool_calls").notNull().default(0),
    imageReads: integer("image_reads").notNull().default(0),
    fixedWaitSeconds: numeric("fixed_wait_seconds").notNull().default("0"),
    peakContextTokens: integer("peak_context_tokens").notNull().default(0),
    cliVersion: text("cli_version"),
    updatedAt: tstz("updated_at").defaultNow().notNull(),
  },
  (t) => [unique("run_user_id_run_key_unique").on(t.userId, t.runKey)],
);

export const usageBucket = pgTable(
  "usage_bucket",
  {
    runId: uuid("run_id")
      .notNull()
      .references(() => run.id, { onDelete: "cascade" }),
    hour: tstz("hour").notNull(),
    model: text("model").notNull(),
    speed: text("speed").notNull(),
    userId: userId(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    turns: integer("turns").notNull().default(0),
    inputTokens: bigint("input_tokens", { mode: "number" }).notNull().default(0),
    outputTokens: bigint("output_tokens", { mode: "number" }).notNull().default(0),
    cacheReadTokens: bigint("cache_read_tokens", { mode: "number" }).notNull().default(0),
    cacheWrite5mTokens: bigint("cache_write_5m_tokens", { mode: "number" }).notNull().default(0),
    cacheWrite1hTokens: bigint("cache_write_1h_tokens", { mode: "number" }).notNull().default(0),
    webSearchRequests: integer("web_search_requests").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.runId, t.hour, t.model, t.speed] }),
    index("usage_bucket_user_id_hour_idx").on(t.userId, t.hour),
  ],
);

export const runTool = pgTable(
  "run_tool",
  {
    runId: uuid("run_id")
      .notNull()
      .references(() => run.id, { onDelete: "cascade" }),
    toolName: text("tool_name").notNull(),
    calls: integer("calls").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.runId, t.toolName] })],
);

const price = (name: string) => numeric(name, { precision: 12, scale: 6 }).notNull();

export const modelPrice = pgTable(
  "model_price",
  {
    model: text("model").notNull(),
    speed: text("speed").notNull(),
    effectiveFrom: tstz("effective_from").notNull(),
    input: price("input"),
    output: price("output"),
    cacheRead: price("cache_read"),
    cacheWrite5m: price("cache_write_5m"),
    cacheWrite1h: price("cache_write_1h"),
  },
  (t) => [primaryKey({ columns: [t.model, t.speed, t.effectiveFrom] })],
);

export const syncLog = pgTable("sync_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: userId(),
  apiKeyId: uuid("api_key_id").references(() => apiKey.id),
  receivedAt: tstz("received_at").defaultNow().notNull(),
  runs: integer("runs").notNull().default(0),
  bytes: integer("bytes").notNull().default(0),
  status: text("status").notNull(),
  error: text("error"),
});

export const rateLimit = pgTable(
  "rate_limit",
  {
    bucketKey: text("bucket_key").notNull(),
    windowStart: tstz("window_start").notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.bucketKey, t.windowStart] })],
);
