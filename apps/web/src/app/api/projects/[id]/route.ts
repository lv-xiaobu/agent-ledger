import { z } from "zod";
import { getSession } from "@/lib/session";
import { renameProject } from "@/lib/stats";

const schema = z.object({ name: z.string().trim().min(1).max(50) });

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return Response.json({ error: "未登录" }, { status: 401 });
  const { id } = await params;
  const body = schema.safeParse(await req.json().catch(() => null));
  if (!z.uuid().safeParse(id).success || !body.success) {
    return Response.json({ error: "项目 ID 无效或名称不在 1 到 50 个字符之间" }, { status: 400 });
  }
  const row = await renameProject(session.user.id, id, body.data.name);
  return row ? Response.json(row) : Response.json({ error: "项目不存在" }, { status: 404 });
}
