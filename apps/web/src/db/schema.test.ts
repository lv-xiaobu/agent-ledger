import { getTableName } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as schema from "./schema";

describe("db schema", () => {
  it("导出 12 张表", () => {
    const names = [
      schema.user, schema.session, schema.account, schema.verification,
      schema.apiKey, schema.project, schema.run, schema.usageBucket,
      schema.runTool, schema.modelPrice, schema.syncLog, schema.rateLimit,
    ].map(getTableName);
    expect(names.sort()).toEqual(
      ["account", "api_key", "model_price", "project", "rate_limit", "run",
        "run_tool", "session", "sync_log", "usage_bucket", "user", "verification"].sort(),
    );
  });
});
