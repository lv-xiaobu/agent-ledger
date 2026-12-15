"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";

export default function LoginForm({ testLogin }: { testLogin: boolean }) {
  const [msg, setMsg] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  async function social(provider: "github" | "google") {
    setMsg("");
    const { error } = await authClient.signIn.social({ provider, callbackURL: "/dashboard" });
    if (error) setMsg(`${provider === "github" ? "GitHub" : "Google"} 登录未配置`);
  }

  async function emailAuth(mode: "signup" | "signin") {
    setMsg("");
    const res =
      mode === "signup"
        ? await authClient.signUp.email({ email, password, name: email.split("@")[0] || "测试用户" })
        : await authClient.signIn.email({ email, password });
    if (res.error) setMsg(res.error.message || "操作失败");
    else window.location.href = "/dashboard";
  }

  return (
    <>
      <div className="stack">
        <button type="button" onClick={() => social("github")}>使用 GitHub 登录</button>
        <button type="button" onClick={() => social("google")}>使用 Google 登录</button>
      </div>
      {testLogin && (
        <form
          className="stack"
          aria-label="测试登录"
          onSubmit={(e) => e.preventDefault()}
        >
          <h2>测试登录</h2>
          <label>邮箱 <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
          <label>密码 <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} /></label>
          <div className="row">
            <button type="button" onClick={() => emailAuth("signup")}>注册</button>
            <button type="button" onClick={() => emailAuth("signin")}>登录</button>
          </div>
        </form>
      )}
      {msg && <p role="alert" className="error">{msg}</p>}
    </>
  );
}
