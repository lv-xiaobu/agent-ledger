"use client";

import Link from "next/link";
import { useEffect, useState, type CSSProperties, type FormEvent } from "react";
import type { Breakdown, Stats, Usage } from "@/lib/stats";
import SignOutButton from "./sign-out-button";
import Trend, { compact, money } from "./trend";

const labels = { project: "项目", agent: "代理类型", model: "模型" };
type Dimension = keyof typeof labels;
const dimensions = Object.keys(labels) as Dimension[];

function price(usage: Usage) {
  if (usage.cost === null) return usage.missing ? "暂无价格" : "—";
  return money(usage.cost);
}

function share(row: Breakdown, total: Usage) {
  return Number(total.cost) > 0 && row.cost !== null ? Number(row.cost) / Number(total.cost) * 100 : 0;
}

function Rank({ title, rows, total }: { title: string; rows: Breakdown[]; total: Usage }) {
  return <section className="panel">
    <div className="panel-title"><h2>{title}</h2><span className="caption">USD</span></div>
    <div className="rank-list">{rows.slice(0, 6).map(row => <div className="rank-item" key={row.key}>
      <span className="rank-name">{row.label}</span>
      <strong className="number">{price(row)}{row.missing > 0 && row.cost !== null && <small> · 部分</small>}</strong>
      <span className="rank-track" aria-hidden="true"><i style={{ "--share": `${share(row, total)}%` } as CSSProperties} /></span>
    </div>)}</div>
  </section>;
}

export default function Dashboard({ initial, email }: { initial: Stats | null; email: string }) {
  const [dark, setDark] = useState(true);
  const [view, setView] = useState<"overview" | "detail">("overview");
  const [dimension, setDimension] = useState<Dimension>("project");
  const [dates, setDates] = useState("7");
  const [project, setProject] = useState("");
  const [agent, setAgent] = useState("");
  const [model, setModel] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState<{ request: string; data: Stats | null; error?: string }>({ request: "", data: initial });
  const [editing, setEditing] = useState<{ id: string; name: string }>();
  const [renameError, setRenameError] = useState("");
  const [saving, setSaving] = useState(false);

  const query = new URLSearchParams({ days: dates });
  if (project) query.set("project", project);
  if (agent) query.set("agent", agent);
  if (model) query.set("model", model);
  const params = query.toString();
  const request = `${params}:${refresh}`;
  useEffect(() => {
    const controller = new AbortController();
    const search = new URLSearchParams(params);
    search.set("tz", Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
    fetch(`/api/stats/overview?${search}`, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("加载失败");
        return response.json() as Promise<Stats>;
      })
      .then(data => { if (!controller.signal.aborted) setResult({ request, data }); })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ request, data: null, error: "暂时无法加载用量，请重试。" });
      });
    return () => controller.abort();
  }, [params, request]);

  const loading = request !== result.request;
  const data = result.data;
  const total = data?.total;
  const groups = data?.groups[dimension] ?? [];
  const top = total && groups.length && groups[0].cost !== null ? groups[0] : undefined;
  const topShare = top && total ? share(top, total) : 0;
  const heading = view === "overview" ? "用量概览" : "费用明细";

  async function saveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || saving) return;
    if (!editing.name.trim()) { setRenameError("请输入项目名称。"); return; }
    setSaving(true);
    setRenameError("");
    try {
      const resp = await fetch(`/api/projects/${editing.id}`, { method: "PATCH",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: editing.name }) });
      if (!resp.ok) throw new Error("改名失败");
      setEditing(undefined);
      setRefresh(value => value + 1);
    } catch {
      setRenameError("项目改名失败，请重试。");
    } finally {
      setSaving(false);
    }
  }

  function changeRange(value: string) {
    setDates(value);
    setAgent("");
    setModel("");
  }

  return <div className="ledger-dashboard frame" data-dark={dark ? "" : undefined}>
    <aside className="sidebar">
      <div className="brand"><span className="mark" aria-hidden="true">A</span>Agent Ledger</div>
      <nav aria-label="用量看板视图">
        <button type="button" className="nav-btn" aria-pressed={view === "overview"} onClick={() => setView("overview")}>用量概览</button>
        <button type="button" className="nav-btn" aria-pressed={view === "detail"} onClick={() => setView("detail")}>费用明细</button>
        <Link className="nav-btn" href="/settings/keys">管理 API 密钥</Link>
      </nav>
      <div className="avatar"><span data-testid="user-email">{email}</span><SignOutButton /></div>
    </aside>
    <main>
      <header className="top">
        <div><p className="breadcrumb">工作区 / Agent Ledger</p><h1>{heading}</h1>
          {data && <p className="sub">{data.dates[0]} – {data.dates.at(-1)} · {data.tz}</p>}
        </div>
        <button className="pill" type="button" aria-pressed={dark} onClick={() => setDark(!dark)}>{dark ? "浅色模式" : "深色模式"}</button>
      </header>
      <div className="filters" aria-label="用量筛选">
        <select aria-label="项目" value={project} onChange={event => setProject(event.target.value)}>
          <option value="">全部项目</option>{data?.projects.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <select aria-label="代理" value={agent} onChange={event => setAgent(event.target.value)}>
          <option value="">全部代理</option>{data?.agents.map(item => <option key={item}>{item}</option>)}
        </select>
        <select aria-label="模型" value={model} onChange={event => setModel(event.target.value)}>
          <option value="">全部模型</option>{data?.models.map(item => <option key={item}>{item}</option>)}
        </select>
        <select className="period" aria-label="日期范围" value={dates} onChange={event => changeRange(event.target.value)}>
          <option value="7">最近 7 天</option><option value="30">最近 30 天</option>
        </select>
      </div>
      <div className="dashboard-results" aria-busy={loading}>
        {loading && <p role="status" className="loading-indicator">正在更新用量…</p>}
        {!loading && result.error && <div className="panel empty-state">
          <p role="alert">{result.error}</p><button type="button" className="pill" onClick={() => setRefresh(value => value + 1)}>重试</button>
        </div>}
        {data && total && (total.runs > 0 ? <>
          <dl className="metrics" key={result.request}>
            <div className="metric"><dt className="metric-label">估算费用</dt><dd className="value">{price(total)}</dd><dd className="caption">{total.missing ? total.cost === null ? "所有用量缺少单价" : "部分用量缺少单价" : "USD · Token 费用"}</dd></div>
            <div className="metric"><dt className="metric-label">总 Token</dt><dd className="value">{compact.format(total.tokens)}</dd><dd className="caption">含缓存读取与写入</dd></div>
            <div className="metric"><dt className="metric-label">运行次数</dt><dd className="value">{total.runs.toLocaleString("zh-CN")}</dd><dd className="caption">主会话和子代理</dd></div>
            <div className="metric"><dt className="metric-label">缓存读取</dt><dd className="value">{compact.format(total.cacheRead)}</dd><dd className="caption">Token</dd></div>
          </dl>
          {view === "overview" ? <>
            <div className="overview">
              <Trend key={result.request} days={data.daily} dark={dark} />
              <Rank title="项目费用" rows={data.groups.project} total={total} />
            </div>
            <div className="below"><Rank title="代理费用" rows={data.groups.agent} total={total} /><Rank title="模型费用" rows={data.groups.model} total={total} /></div>
          </> : <div className="detail-grid">
            <section className="panel detail-summary">
              <h2>估算费用最高项</h2>
              <div className="donut" style={{ "--part": `${topShare}%` } as CSSProperties}>
                <div className="donut-label"><strong>{top ? `${topShare.toFixed(1)}%` : "—"}</strong><span className="caption">{top?.label ?? "暂无价格"}</span></div>
              </div>
              <div className="toggle" role="group" aria-label="分组维度">
                {dimensions.map(key => <button type="button" key={key} aria-pressed={key === dimension} onClick={() => setDimension(key)}>{labels[key]}</button>)}
              </div>
            </section>
            <section className="panel">
              <div className="panel-title"><h2 id="table-title">按{labels[dimension]}统计</h2><span className="caption">USD</span></div>
              <div className="scroll-table" tabIndex={0} role="region" aria-labelledby="table-title">
                <table aria-labelledby="table-title"><thead><tr>
                  <th scope="col">{labels[dimension]}</th><th scope="col">Token</th><th scope="col">运行</th><th scope="col">已计价占比</th><th scope="col">估算费用</th>
                </tr></thead><tbody>{groups.map(row => <tr key={row.key}>
                  <td>{row.label}{dimension === "project" && <button className="rename-button" type="button" aria-label={`重命名 ${row.label}`}
                    onClick={() => { setEditing({ id: row.key, name: row.label }); setRenameError(""); }}>改名</button>}</td>
                  <td>{compact.format(row.tokens)}</td><td>{row.runs}</td>
                  <td>{row.cost === null ? "—" : <><span className="share" aria-hidden="true"><i style={{ "--share": `${share(row, total)}%` } as CSSProperties} /></span>{share(row, total).toFixed(1)}%</>}</td>
                  <td>{price(row)}{row.missing > 0 && row.cost !== null && "（部分）"}</td>
                </tr>)}</tbody></table>
              </div>
            </section>
          </div>}
          <p className="chart-foot">输入 {compact.format(total.input)} · 输出 {compact.format(total.output)} · 缓存读取 {compact.format(total.cacheRead)} · 缓存写入 5m {compact.format(total.cacheWrite5m)} / 1h {compact.format(total.cacheWrite1h)} · Web Search {total.searches} 次。金额为已知 Token 单价估算。</p>
        </> : !loading && <section className="panel empty-state">
          <h2>{data.projects.length ? "当前筛选没有用量" : "还没有同步用量"}</h2>
          {data.projects.length ? <p>试试扩大日期范围或清除筛选。</p>
            : <><p>生成 API 密钥后，在本机运行命令行同步。</p><code>agent-ledger sync --endpoint &lt;服务地址&gt;</code>
              <p>通过 AGENT_LEDGER_KEY 环境变量提供密钥。</p><Link className="pill" href="/settings/keys">管理 API 密钥</Link></>}
        </section>)}
      </div>
      {editing && <form onSubmit={saveName} className="panel rename-form">
        <label htmlFor="project-name">项目显示名</label>
        <input id="project-name" value={editing.name} maxLength={50} onChange={event => setEditing({ ...editing, name: event.target.value })} />
        <button className="pill" disabled={saving}>保存</button>
        <button className="pill" type="button" disabled={saving} onClick={() => setEditing(undefined)}>取消</button>
        {renameError && <p role="alert">{renameError}</p>}
      </form>}
    </main>
  </div>;
}
