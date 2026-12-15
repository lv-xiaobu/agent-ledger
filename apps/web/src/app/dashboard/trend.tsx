"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { Breakdown } from "@/lib/stats";

export const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 });
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const money = (value: string | null) => value === null ? "—" : dollars.format(Number(value));
const shortDate = (key: string) => key.slice(5).replace("-", ".");
type Metric = "cost" | "tokens";

function plotSignal(canvas: HTMLCanvasElement, values: (number | null)[], ceiling: number, active: number) {
  const { clientWidth: width, clientHeight: height } = canvas;
  if (!width || !height) return;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.scale(ratio, ratio);
  const colors = getComputedStyle(canvas);
  ctx.strokeStyle = colors.getPropertyValue("--line");
  ctx.lineWidth = 2;
  const glow = colors.getPropertyValue("--glow");
  const fill = ctx.createLinearGradient(0, 0, 0, height);
  fill.addColorStop(0, glow);
  fill.addColorStop(1, "transparent");
  const x = (i: number) => width * (i + .5) / values.length;
  const y = (value: number) => Math.max(4, height * (1 - value / ceiling));
  let segment: number[] = [];
  function drawSegment() {
    if (!segment.length || !ctx) return;
    function trace() {
      if (!ctx) return;
      ctx.beginPath();
      segment.forEach((i, j) => j ? ctx.lineTo(x(i), y(values[i]!)) : ctx.moveTo(x(i), y(values[i]!)));
    }
    trace();
    ctx.lineTo(x(segment.at(-1)!), height);
    ctx.lineTo(x(segment[0]), height);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    trace();
    ctx.shadowColor = glow;
    ctx.shadowBlur = 8;
    ctx.stroke();
    ctx.shadowBlur = 0;
    segment = [];
  }
  values.forEach((value, i) => value === null ? drawSegment() : segment.push(i));
  drawSegment();
  const current = values[active];
  if (current == null) return;
  ctx.beginPath();
  ctx.arc(x(active), y(current), 4, 0, 2 * Math.PI);
  ctx.fillStyle = colors.getPropertyValue("--paper");
  ctx.fill();
  ctx.stroke();
}

export default function Trend({ days, dark }: { days: Breakdown[]; dark: boolean }) {
  const [metric, setMetric] = useState<Metric>("cost");
  const [selected, setSelected] = useState<number>();
  const [preview, setPreview] = useState<number>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const values = days.map(day => metric === "tokens" ? day.tokens : day.cost !== null ? Number(day.cost) : day.missing ? null : 0);
  const peak = values.reduce<number>((best, value, i) => (value ?? -1) > (values[best] ?? -1) ? i : best, 0);
  const current = selected ?? peak;
  const active = preview ?? current;
  const max = Math.max(0, ...values.map(value => value ?? 0));
  const step = metric === "cost" ? Math.max(.25, Math.ceil(max * 2) / 8) : Math.max(1, Math.ceil(max / 4));
  const label = (index: number) => metric === "tokens" ? compact.format(days[index].tokens)
    : values[index] === null ? "暂无价格" : `${money(String(values[index]))}${days[index].missing ? "（部分）" : ""}`;

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const draw = () => plotSignal(el, values, step * 4, active);
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(el);
    return () => observer.disconnect();
  }, [values, step, active, dark]);

  return <section className="panel" aria-labelledby="trend-title">
    <div className="panel-title">
      <h2 id="trend-title">每日用量</h2>
      <div className="toggle" role="group" aria-label="图表指标">
        {(["cost", "tokens"] as const).map(item => <button key={item} type="button" aria-pressed={metric === item}
          onClick={() => { setMetric(item); setSelected(undefined); setPreview(undefined); }}>
          {item === "cost" ? "费用" : "Token"}
        </button>)}
      </div>
    </div>
    <figure key={metric}>
      <div className="plot">
        <div className="axis" aria-hidden="true">
          {Array.from({ length: 5 }, (_, i) => <span key={i}>{metric === "cost" ? money(String(i * step)) : compact.format(i * step)}</span>)}
        </div>
        <div className="columns" data-preview={preview !== undefined ? "" : undefined} role="group"
          aria-label="按日期查看数据" style={{ "--days": days.length } as CSSProperties}>
          <canvas className="signal" ref={canvas} aria-hidden="true" />
          {preview !== undefined && <div className="readout-float" aria-hidden="true"
            style={{ "--at": `${(preview + .5) / days.length * 100}%` } as CSSProperties}>
            {shortDate(days[preview].key)} · {label(preview)}
          </div>}
          {days.map((day, i) => <div className="column" key={day.key}>
            <button type="button" className="bar" data-preview={preview === i ? "" : undefined}
              aria-pressed={current === i} aria-label={`${day.key} ${label(i)}`}
              style={{ "--amount": `${(values[i] ?? 0) / (step * 4) * 100}%`, "--delay": `${Math.min(i * 35, 175)}ms` } as CSSProperties}
              onPointerEnter={event => { if (event.pointerType !== "touch") setPreview(i); }}
              onPointerLeave={() => setPreview(undefined)}
              onFocus={() => setPreview(i)} onBlur={() => setPreview(undefined)} onClick={() => setSelected(i)} />
            <span className="day" aria-hidden="true">
              {(days.length <= 7 || i % 7 === 0 && i < days.length - 6 || i === days.length - 1) && shortDate(day.key)}
            </span>
          </div>)}
        </div>
      </div>
      <figcaption className="chart-readout" aria-live="polite">
        {shortDate(days[current].key)} · {metric === "cost" ? "估算费用" : "Token"} <strong>{label(current)}</strong>
      </figcaption>
    </figure>
  </section>;
}
