import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { apiKey } from "@/db/schema";

export function hashApiKey(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

export function generateApiKey() {
  const key = `al_${randomBytes(32).toString("base64url")}`;
  return { key, keyPrefix: key.slice(0, 11), keyHash: hashApiKey(key) };
}

/** 有效则更新 last_used_at 并返回归属，否则 null。 */
export async function verifyApiKey(
  raw: string,
): Promise<{ userId: string; keyId: string } | null> {
  const [row] = await db
    .update(apiKey)
    .set({ lastUsedAt: new Date() })
    .where(and(eq(apiKey.keyHash, hashApiKey(raw)), isNull(apiKey.revokedAt)))
    .returning({ userId: apiKey.userId, keyId: apiKey.id });
  return row ?? null;
}
