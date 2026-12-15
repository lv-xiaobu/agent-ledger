import Link from "next/link";
import { requireSession } from "@/lib/session";
import KeysManager from "./keys-manager";

export const instant = false;

export default async function KeysPage() {
  await requireSession();
  return (
    <main className="page">
      <p><Link href="/dashboard">返回看板</Link></p>
      <h1>API 密钥</h1>
      <KeysManager />
    </main>
  );
}
