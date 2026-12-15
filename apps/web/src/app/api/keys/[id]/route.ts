import { and, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { apiKey } from "@/db/schema";
import { getSession } from "@/lib/session";

const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 });

  const { id } = await params;
  if (!uuidRe.test(id)) return NextResponse.json({ error: "密钥不存在" }, { status: 404 });

  const [own] = await db
    .select({ revokedAt: apiKey.revokedAt })
    .from(apiKey)
    .where(and(eq(apiKey.id, id), eq(apiKey.userId, session.user.id)));
  if (!own) return NextResponse.json({ error: "密钥不存在" }, { status: 404 });
  if (own.revokedAt) return NextResponse.json({ error: "密钥已吊销" }, { status: 409 });

  await db
    .update(apiKey)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiKey.id, id), isNull(apiKey.revokedAt)));
  return NextResponse.json({ ok: true });
}
