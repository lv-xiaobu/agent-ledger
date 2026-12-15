import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { testLoginEnabled } from "@/lib/auth";
import LoginForm from "./login-form";

export const instant = false;

export default async function LoginPage() {
  if (await getSession()) redirect("/dashboard");
  return (
    <main className="page">
      <h1>登录 Agent Ledger</h1>
      <LoginForm testLogin={testLoginEnabled} />
    </main>
  );
}
