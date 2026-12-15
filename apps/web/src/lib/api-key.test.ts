import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { db } from "@/db";
import { apiKey, user } from "@/db/schema";
import { generateApiKey, verifyApiKey } from "./api-key";

const uid = "vitest-api-key-user";

describe("generateApiKey", () => {
  it("格式、前缀、哈希", () => {
    const { key, keyPrefix, keyHash } = generateApiKey();
    expect(key).toMatch(/^al_[A-Za-z0-9_-]{43}$/);
    expect(keyPrefix).toHaveLength(11);
    expect(keyPrefix).toBe(key.slice(0, 11));
    expect(keyHash).toBe(createHash("sha256").update(key).digest("hex"));
    expect(generateApiKey().key).not.toBe(key);
  });
});

describe("verifyApiKey（连本地库）", () => {
  const clean = () => db.delete(user).where(eq(user.id, uid));
  beforeAll(async () => {
    await clean();
    await db.insert(user).values({ id: uid, name: "vitest", email: "vitest-key@test.local" });
  });
  afterAll(clean);

  it("有效、已吊销、不存在", async () => {
    const ok = generateApiKey();
    const revoked = generateApiKey();
    const [row] = await db
      .insert(apiKey)
      .values({ userId: uid, name: "ok", keyPrefix: ok.keyPrefix, keyHash: ok.keyHash })
      .returning();
    await db.insert(apiKey).values({
      userId: uid, name: "rev", keyPrefix: revoked.keyPrefix, keyHash: revoked.keyHash,
      revokedAt: new Date(),
    });

    expect(await verifyApiKey(ok.key)).toEqual({ userId: uid, keyId: row.id });
    const [after] = await db.select().from(apiKey).where(eq(apiKey.id, row.id));
    expect(after.lastUsedAt).not.toBeNull();
    expect(await verifyApiKey(revoked.key)).toBeNull();
    expect(await verifyApiKey(generateApiKey().key)).toBeNull();
  });
});
