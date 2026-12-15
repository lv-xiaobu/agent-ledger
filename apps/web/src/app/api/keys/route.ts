import { and, count, desc, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { apiKey } from "@/db/schema";
import { generateApiKey } from "@/lib/api-key";
import { getSession } from "@/lib/session";

const publicFields = {
  id: apiKey.id,
  name: apiKey.name,
  keyPrefix: apiKey.keyPrefix,
  createdAt: apiKey.createdAt,
  lastUsedAt: apiKey.lastUsedAt,
  revokedAt: apiKey.revokedAt,
};

const bodySchema = z.object({ name: z.string().trim().min(1).max(50) });

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 });
  const rows = await db
    .select(publicFields)
    .from(apiKey)
    .where(eq(apiKey.userId, session.user.id))
    .orderBy(desc(apiKey.createdAt));
  return NextResponse.json(rows);
}

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "名称需为 1 到 50 个字符" }, { status: 400 });
  }

  const userId = session.user.id;
  const [{ n }] = await db
    .select({ n: count() })
    .from(apiKey)
    .where(and(eq(apiKey.userId, userId), isNull(apiKey.revokedAt)));
  if (n >= 10) {
    return NextResponse.json({ error: "未吊销的密钥已达 10 个上限" }, { status: 409 });
  }

  const { key, keyPrefix, keyHash } = generateApiKey();
  const [row] = await db
    .insert(apiKey)
    .values({ userId, name: parsed.data.name, keyPrefix, keyHash })
    .returning(publicFields);
  return NextResponse.json({ ...row, key }, { status: 201 });
}
