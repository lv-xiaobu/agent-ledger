// 对数：命令行 dry-run（真实数据）vs ~/claude-config/scripts/agent-usage.py。
// 用法：node test/m1-local-parse/scripts/compare-agent-usage.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const cfg = mkdtempSync(join(tmpdir(), "al-compare-cfg-"));
const outFile = "/tmp/agent-ledger-compare-dryrun.json";

const json = execFileSync("node", [join(root, "packages/cli/dist/cli.js"), "sync", "--dry-run"], {
  env: { ...process.env, AGENT_LEDGER_CONFIG_DIR: cfg },
  encoding: "utf8",
  maxBuffer: 1 << 30,
});
writeFileSync(outFile, json);
const runs = JSON.parse(json).runs;

const total = (rs, f) => rs.reduce((a, r) => a + f(r), 0);
const rows = [];
let bad = 0;
for (const type of ["implementer", "verifier", "designer"]) {
  const mine = runs.filter((r) => r.agentType === type);
  const py = JSON.parse(
    execFileSync("python3", [join(homedir(), "claude-config/scripts/agent-usage.py"), "--type", type, "--json"], { encoding: "utf8", maxBuffer: 1 << 30 }),
  );
  const m = {
    运行条数: mine.length,
    turns: total(mine, (r) => total(r.buckets, (b) => b.turns)),
    output: total(mine, (r) => total(r.buckets, (b) => b.outputTokens)),
    cache_read: total(mine, (r) => total(r.buckets, (b) => b.cacheReadTokens)),
    cache_write: total(mine, (r) => total(r.buckets, (b) => b.cacheWrite5mTokens + b.cacheWrite1hTokens)),
    工具调用: total(mine, (r) => r.toolCalls),
    读图: total(mine, (r) => r.imageReads),
  };
  const p = {
    运行条数: py.length,
    turns: total(py, (r) => r.turns),
    output: total(py, (r) => r.output),
    cache_read: total(py, (r) => r.cache_read),
    cache_write: total(py, (r) => r.cache_write),
    工具调用: total(py, (r) => r.calls),
    读图: total(py, (r) => r.images ?? 0),
  };
  for (const k of Object.keys(m)) {
    const ok = m[k] === p[k];
    if (!ok) bad++;
    rows.push({ 类型: type, 指标: k, 命令行: m[k], "agent-usage.py": p[k], 结果: ok ? "相等" : "不等" });
  }
}
console.table(rows);
if (bad) {
  console.error(`有 ${bad} 项不相等：`);
  for (const r of rows.filter((r) => r.结果 === "不等")) console.error(`  ${r.类型} ${r.指标}: ${r.命令行} vs ${r["agent-usage.py"]}`);
  process.exit(1);
}
console.log(`全部相等（dry-run 输出：${outFile}）`);
