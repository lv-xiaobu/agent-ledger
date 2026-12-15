import { sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";

const headers = { "Cache-Control": "no-store" };

export async function GET() {
  await connection();
  try {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL missing");
    await db.execute(sql`
      select
        exists (select 1 from "user"),
        exists (select 1 from api_key),
        exists (select 1 from usage_bucket),
        exists (select 1 from model_price)
    `);
    return Response.json({ status: "ok" }, { headers });
  } catch {
    console.error("[health] 数据库不可用或迁移缺失");
    return Response.json({ status: "unavailable" }, { status: 503, headers });
  }
}
