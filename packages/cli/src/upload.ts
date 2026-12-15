import type { Upload } from "@agent-ledger/schema";

const MAX_BYTES = 1024 * 1024;
const MAX_RETRIES = 3;

export class UploadError extends Error {
  constructor(message: string) {
    super(message);
  }
}

export interface UploadOptions {
  key: string;
  endpoint: string;
  maxRunsPerRequest: number;
}

/** 按条数和序列化大小分批；每批只带引用到的 projects。 */
export function splitBatches(upload: Upload, maxRuns: number): Upload[] {
  const enc = (s: string) => Buffer.byteLength(s);
  const baseSize = enc(JSON.stringify({ ...upload, projects: [], runs: [] }));
  const groups: (typeof upload.runs)[] = [];
  let cur: typeof upload.runs = [];
  let size = baseSize;
  for (const run of upload.runs) {
    const n = enc(JSON.stringify(run)) + 1;
    if (cur.length > 0 && (cur.length >= maxRuns || size + n + 200 > MAX_BYTES)) {
      groups.push(cur);
      cur = [];
      size = baseSize;
    }
    cur.push(run);
    size += n;
  }
  if (cur.length > 0) groups.push(cur);
  return groups.map((runs) => {
    const keys = new Set(runs.map((r) => r.projectKey));
    return { ...upload, projects: upload.projects.filter((p) => keys.has(p.projectKey)), runs };
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function sendBatch(url: string, opts: UploadOptions, batch: Upload, done: number): Promise<void> {
  const prefix = done > 0 ? `（前 ${done} 批已上传）` : "";
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${opts.key}`, "Content-Type": "application/json" },
        body: JSON.stringify(batch),
        signal: AbortSignal.timeout(60_000),
      });
    } catch {
      throw new UploadError(`连不上服务器 ${opts.endpoint}${prefix}`);
    }
    if (res.ok) return;
    if (res.status === 401) throw new UploadError(`密钥无效或已吊销${prefix}`);
    if (res.status === 429 && attempt < MAX_RETRIES) {
      const sec = Number(res.headers.get("retry-after"));
      await sleep((Number.isFinite(sec) && sec >= 0 ? sec : 1) * 1000);
      continue;
    }
    let text = "";
    try {
      const body = (await res.json()) as { error?: unknown };
      text = typeof body.error === "string" ? body.error : "";
    } catch {}
    throw new UploadError(`上传失败：HTTP ${res.status}${text ? ` ${text}` : ""}${prefix}`);
  }
}

/** 返回 { runs, batches }；失败抛 UploadError（消息里不含密钥）。 */
export async function uploadAll(upload: Upload, opts: UploadOptions): Promise<{ runs: number; batches: number }> {
  const url = `${opts.endpoint.replace(/\/+$/, "")}/api/ingest`;
  const batches = splitBatches(upload, opts.maxRunsPerRequest);
  for (let i = 0; i < batches.length; i++) await sendBatch(url, opts, batches[i]!, i);
  return { runs: upload.runs.length, batches: batches.length };
}
