import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { uploadSchema } from "@agent-ledger/schema";
import { hmac } from "../src/parse.js";

const here = dirname(fileURLToPath(import.meta.url));
const cli = join(here, "..", "dist", "cli.js");
let root: string;
let projects: string;
let expected: any;

const tmp = (p: string) => mkdtempSync(join(tmpdir(), p));
function run(args: string[], cfg: string) {
  return spawnSync("node", [cli, ...args], { encoding: "utf8", env: { ...process.env, AGENT_LEDGER_CONFIG_DIR: cfg }, maxBuffer: 1 << 28 });
}
const salt = (cfg: string): string => JSON.parse(readFileSync(join(cfg, "config.json"), "utf8")).salt;

beforeAll(() => {
  root = tmp("al-fixture-");
  const g = spawnSync("node", [join(here, "fixtures", "generate.mjs"), root], { encoding: "utf8" });
  expect(g.status).toBe(0);
  projects = join(root, "projects");
  expected = JSON.parse(readFileSync(join(root, "expected.json"), "utf8"));
});

describe("sync --dry-run", () => {
  it("输出通过 schema，且含 3 条运行（坏行被跳过）", () => {
    const cfg = tmp("al-cfg-");
    const r = run(["sync", "--dry-run", "--dir", projects], cfg);
    expect(r.status).toBe(0);
    const up = uploadSchema.parse(JSON.parse(r.stdout));
    expect(up.runs).toHaveLength(3);
    expect(up.projects).toEqual([{ projectKey: hmac(salt(cfg), expected.projectDir) }]);
  });

  it("每条运行的聚合与期望一致（去重、分桶、5m/1h、agentType、工具、读图、固定等待）", () => {
    const cfg = tmp("al-cfg-");
    const up = uploadSchema.parse(JSON.parse(run(["sync", "--dry-run", "--dir", projects], cfg).stdout));
    const s = salt(cfg);
    for (const e of expected.runs) {
      const got = up.runs.find((r) => r.runKey === hmac(s, `${e.sessionId}:${e.agentId}`));
      expect(got, e.label).toBeDefined();
      expect(got!.sessionKey).toBe(hmac(s, e.sessionId));
      expect(got!.projectKey).toBe(hmac(s, expected.projectDir));
      const { label, sessionId, agentId, ...want } = e;
      expect(got).toMatchObject(want);
      expect(got!.buckets).toEqual(want.buckets);
    }
  });

  it("金丝雀字符串一个都不出现", () => {
    const out = run(["sync", "--dry-run", "--dir", projects], tmp("al-cfg-")).stdout;
    for (const c of expected.canaries) expect(out.includes(c), c).toBe(false);
  });

  it("盐稳定：同一配置目录两次输出的键相同，并生成 32 字节 hex 盐", () => {
    const cfg = tmp("al-cfg-");
    const keys = () => {
      const up = JSON.parse(run(["sync", "--dry-run", "--dir", projects], cfg).stdout);
      return up.runs.map((r: any) => [r.runKey, r.sessionKey, r.projectKey]);
    };
    const a = keys();
    expect(existsSync(join(cfg, "config.json"))).toBe(true);
    expect(salt(cfg)).toMatch(/^[0-9a-f]{64}$/);
    expect(keys()).toEqual(a);
  });

  it("不同配置目录的键都不同", () => {
    const keys = () => JSON.parse(run(["sync", "--dry-run", "--dir", projects], tmp("al-cfg-")).stdout).runs.map((r: any) => [r.runKey, r.sessionKey, r.projectKey]);
    const a = keys();
    const b = keys();
    a.forEach((x: string[], i: number) => x.forEach((k, j) => expect(k).not.toBe(b[i][j])));
  });

  it("目录不存在：退出码非 0，一行错误，无堆栈", () => {
    const r = run(["sync", "--dry-run", "--dir", "/不存在的目录"], tmp("al-cfg-"));
    expect(r.status).not.toBe(0);
    expect(r.stderr.trim().split("\n")).toHaveLength(1);
    expect(r.stderr).not.toMatch(/\bat .*\(|node:internal/);
  });

  it("不带 --dry-run：退出码 1，提示上传功能后续提供", () => {
    const r = run(["sync", "--dir", projects], tmp("al-cfg-"));
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("上传功能在后续版本提供");
  });
});
