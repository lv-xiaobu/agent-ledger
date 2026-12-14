import { describe, expect, it } from "vitest";
import { uploadSchema } from "../src/index.js";

const ok = { schemaVersion: 1, cliVersion: "0.1.0", generatedAt: "2026-12-15T00:00:00.000Z", projects: [], runs: [] };

describe("uploadSchema", () => {
  it("接受空上传", () => expect(uploadSchema.safeParse(ok).success).toBe(true));
  it("拒绝错误的 schemaVersion", () => expect(uploadSchema.safeParse({ ...ok, schemaVersion: 2 }).success).toBe(false));
  it("拒绝缺字段", () => expect(uploadSchema.safeParse({ schemaVersion: 1 }).success).toBe(false));
});
