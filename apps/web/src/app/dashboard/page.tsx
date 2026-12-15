import { requireSession } from "@/lib/session";
import { loadStats, parseStatsParams } from "@/lib/stats";
import Dashboard from "./dashboard";
import "./dashboard.css";

export const instant = false;

export default async function DashboardPage() {
  const session = await requireSession();
  const params = parseStatsParams()!;
  const data = await loadStats(session.user.id, params).catch(error => {
    console.error("[dashboard] 初始查询失败", error);
    return null;
  });
  return <Dashboard initial={data} email={session.user.email} />;
}
