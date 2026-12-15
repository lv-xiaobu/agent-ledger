import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "./auth";

export async function getSession() {
  return auth.api.getSession({ headers: await headers() });
}

/** 服务端组件用：没登录就跳 /login。 */
export async function requireSession() {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}
