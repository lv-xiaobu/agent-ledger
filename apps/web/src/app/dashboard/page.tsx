import Link from "next/link";
import { requireSession } from "@/lib/session";
import SignOutButton from "./sign-out-button";

export const instant = false;

export default async function DashboardPage() {
  const session = await requireSession();
  return (
    <main className="page">
      <h1>看板</h1>
      <p>当前用户：<span data-testid="user-email">{session.user.email}</span></p>
      <p><Link href="/settings/keys">管理 API 密钥</Link></p>
      <p>看板在里程碑 4 提供</p>
      <SignOutButton />
    </main>
  );
}
