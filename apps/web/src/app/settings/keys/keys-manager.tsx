"use client";

import { useCallback, useEffect, useState } from "react";

type Key = {
  id: string;
  name: string;
  keyPrefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
};

const fmt = (s: string) => new Date(s).toLocaleString("zh-CN");

export default function KeysManager() {
  const [keys, setKeys] = useState<Key[] | null>(null);
  const [name, setName] = useState("");
  const [newKey, setNewKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/keys");
    if (res.status === 401) {
      window.location.href = "/login";
      return;
    }
    setKeys(await res.json());
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setCopied(false);
    const res = await fetch("/api/keys", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name }),
    });
    const data = await res.json();
    if (!res.ok) {
      setNewKey(null);
      setError(data.error || "生成失败");
      return;
    }
    setNewKey(data.key);
    setName("");
    await load();
  }

  async function revoke(k: Key) {
    if (!window.confirm(`确定吊销密钥「${k.name}」？吊销后不能恢复。`)) return;
    setError("");
    const res = await fetch(`/api/keys/${k.id}`, { method: "DELETE" });
    if (!res.ok) setError((await res.json()).error || "吊销失败");
    await load();
  }

  return (
    <>
      <form className="row" onSubmit={create} aria-label="生成密钥">
        <label>
          名称 <input value={name} onChange={(e) => setName(e.target.value)} maxLength={50} placeholder="比如：公司电脑" />
        </label>
        <button type="submit">生成密钥</button>
      </form>
      {error && <p role="alert" className="error">{error}</p>}
      {newKey && (
        <div className="notice" data-testid="new-key-box">
          <p><strong>只显示这一次，请立即保存</strong></p>
          <code data-testid="new-key">{newKey}</code>
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(newKey);
              setCopied(true);
            }}
          >
            {copied ? "已复制" : "复制"}
          </button>
        </div>
      )}
      {keys === null ? (
        <p>加载中…</p>
      ) : keys.length === 0 ? (
        <p data-testid="empty">还没有密钥，在上面填个名称生成一个。</p>
      ) : (
        <table data-testid="keys-table">
          <thead>
            <tr><th>名称</th><th>前缀</th><th>创建时间</th><th>最后使用</th><th>状态</th><th>操作</th></tr>
          </thead>
          <tbody>
            {keys.map((k) => (
              <tr key={k.id} data-testid="key-row">
                <td>{k.name}</td>
                <td><code>{k.keyPrefix}</code></td>
                <td>{fmt(k.createdAt)}</td>
                <td>{k.lastUsedAt ? fmt(k.lastUsedAt) : "从未使用"}</td>
                <td>{k.revokedAt ? "已吊销" : "有效"}</td>
                <td>{!k.revokedAt && <button type="button" onClick={() => revoke(k)}>吊销</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
