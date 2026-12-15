import { getSession } from "@/lib/session";
import { loadStats, parseStatsParams, UnknownStatsProject } from "@/lib/stats";

export async function GET(req: Request) {
  const session = await getSession();
  if (!session) return Response.json({ error: "未登录" }, { status: 401 });
  const params = parseStatsParams(new URL(req.url).searchParams);
  if (!params) return Response.json({ error: "日期、时区或筛选格式不正确" }, { status: 400 });
  try {
    return Response.json(await loadStats(session.user.id, params), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof UnknownStatsProject) return Response.json({ error: "项目不存在" }, { status: 404 });
    console.error("[stats] 查询失败", error);
    return Response.json({ error: "暂时无法加载用量" }, { status: 500 });
  }
}
