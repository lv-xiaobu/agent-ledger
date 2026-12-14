// 造一份假的 ~/.claude/projects 目录，并写出 expected.json（期望值 + 金丝雀字符串）。
// 用法：node generate.mjs <输出目录>   （expected.json 写在 <输出目录>/expected.json，不在 projects 子目录里）
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const out = resolve(process.argv[2] ?? "");
if (!process.argv[2]) {
  console.error("用法：node generate.mjs <输出目录>");
  process.exit(1);
}
rmSync(out, { recursive: true, force: true });
const projectsDir = join(out, "projects");

const C = {
  projectDir: "-canary-proj-Zx81qLp",
  sessionId: "canary-sess-4b7e1a90-c3d2",
  agentId1: "canaryagent1x9f3",
  agentId2: "canaryagent2k7m5",
  body: "CANARY_BODY_TEXT_p0o9i8",
  description: "CANARY_DESCRIPTION_q1w2e3",
  path: "/canary/secret/path/shot.png",
  command: "sleep 5 && echo CANARY_CMD_r4t5y6 && wait 2000",
  gitBranch: "canary-branch-u7i8o9",
  cwd: "/canary/cwd/v1b2n3",
};

const MODEL_A = "claude-fixture-a";
const MODEL_B = "claude-fixture-b";
const common = { gitBranch: C.gitBranch, cwd: C.cwd, sessionId: C.sessionId };
const line = (o) => JSON.stringify({ ...common, ...o });
const asst = (id, ts, model, usage, content) =>
  line({ type: "assistant", timestamp: ts, message: { id, model, role: "assistant", content, usage } });
const text = [{ type: "text", text: C.body }];

// 主会话：m1 拆 3 行；m2、m3 跨 UTC 小时和模型
const main = [
  line({ type: "user", timestamp: "2026-12-01T10:30:00.000Z", message: { role: "user", content: C.body } }),
  asst("m1", "2026-12-01T10:31:00.000Z", MODEL_A, { input_tokens: 10, output_tokens: 1, cache_read_input_tokens: 1000, cache_creation_input_tokens: 500, cache_creation: { ephemeral_5m_input_tokens: 200, ephemeral_1h_input_tokens: 300 } }, text),
  asst("m1", "2026-12-01T10:31:01.000Z", MODEL_A, { input_tokens: 10, output_tokens: 100, cache_read_input_tokens: 1000, cache_creation_input_tokens: 500, cache_creation: { ephemeral_5m_input_tokens: 200, ephemeral_1h_input_tokens: 300 } },
    [{ type: "tool_use", id: "t1", name: "Read", input: { file_path: C.path } }]),
  "{ this is not valid json",
  asst("m1", "2026-12-01T10:31:02.000Z", MODEL_A, { input_tokens: 10, output_tokens: 300, cache_read_input_tokens: 1000, cache_creation_input_tokens: 500, cache_creation: { ephemeral_5m_input_tokens: 200, ephemeral_1h_input_tokens: 300 } },
    [{ type: "tool_use", id: "t2", name: "Bash", input: { command: C.command } }]),
  asst("m2", "2026-12-01T10:59:59.000Z", MODEL_A, { input_tokens: 5, output_tokens: 50, cache_read_input_tokens: 2000, cache_creation_input_tokens: 100 },
    [{ type: "tool_use", id: "t3", name: "Edit", input: { file_path: C.path, old_string: C.body } }]),
  asst("m3", "2026-12-01T11:05:00.000Z", MODEL_B, { input_tokens: 7, output_tokens: 70, cache_read_input_tokens: 3000, cache_creation_input_tokens: 0, speed: "fast", server_tool_use: { web_search_requests: 2 } }, text),
  line({ type: "user", timestamp: "2026-12-01T11:06:00.000Z", message: { role: "user", content: C.body } }),
].join("\n") + "\n";

const sub1 = [
  asst("s1m1", "2026-12-02T08:10:00.000Z", MODEL_A, { input_tokens: 3, output_tokens: 30, cache_read_input_tokens: 300, cache_creation_input_tokens: 40 },
    [{ type: "tool_use", id: "u1", name: "Grep", input: { pattern: C.body } }]),
].join("\n") + "\n";
const sub2 = [
  asst("s2m1", "2026-12-02T09:10:00.000Z", MODEL_B, { input_tokens: 4, output_tokens: 40, cache_read_input_tokens: 400, cache_creation_input_tokens: 50, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 50 } }, text),
].join("\n") + "\n";

const base = join(projectsDir, C.projectDir);
const subDir = join(base, C.sessionId, "subagents");
mkdirSync(subDir, { recursive: true });
writeFileSync(join(base, `${C.sessionId}.jsonl`), main);
writeFileSync(join(subDir, `agent-${C.agentId1}.jsonl`), sub1);
writeFileSync(join(subDir, `agent-${C.agentId1}.meta.json`), JSON.stringify({ agentType: "implementer", description: C.description }));
writeFileSync(join(subDir, `agent-${C.agentId2}.jsonl`), sub2);
writeFileSync(join(subDir, `agent-${C.agentId2}.meta.json`), JSON.stringify({ description: C.description }));

const bk = (hour, model, speed, turns, i, o, cr, w5, w1, ws) => ({ hour, model, speed, turns, inputTokens: i, outputTokens: o, cacheReadTokens: cr, cacheWrite5mTokens: w5, cacheWrite1hTokens: w1, webSearchRequests: ws });
const expected = {
  canaries: Object.values(C),
  projectDir: C.projectDir,
  runs: [
    {
      label: "main",
      sessionId: C.sessionId,
      agentId: "main",
      agentType: "main",
      startedAt: "2026-12-01T10:30:00.000Z",
      endedAt: "2026-12-01T11:06:00.000Z",
      toolCalls: 3,
      imageReads: 1,
      fixedWaitSeconds: 7,
      peakContextTokens: 3007,
      tools: [{ name: "Bash", calls: 1 }, { name: "Edit", calls: 1 }, { name: "Read", calls: 1 }],
      // m1 只算 1 轮（最后一次 usage）；m1 的 5m=200、1h=300；m2 无细分，100 全进 5m
      buckets: [
        bk("2026-12-01T10:00:00.000Z", MODEL_A, "standard", 2, 15, 350, 3000, 300, 300, 0),
        bk("2026-12-01T11:00:00.000Z", MODEL_B, "fast", 1, 7, 70, 3000, 0, 0, 2),
      ],
    },
    {
      label: "sub-with-type",
      sessionId: C.sessionId,
      agentId: C.agentId1,
      agentType: "implementer",
      startedAt: "2026-12-02T08:10:00.000Z",
      endedAt: "2026-12-02T08:10:00.000Z",
      toolCalls: 1,
      imageReads: 0,
      fixedWaitSeconds: 0,
      peakContextTokens: 343,
      tools: [{ name: "Grep", calls: 1 }],
      buckets: [bk("2026-12-02T08:00:00.000Z", MODEL_A, "standard", 1, 3, 30, 300, 40, 0, 0)],
    },
    {
      label: "sub-no-type",
      sessionId: C.sessionId,
      agentId: C.agentId2,
      agentType: "unknown",
      startedAt: "2026-12-02T09:10:00.000Z",
      endedAt: "2026-12-02T09:10:00.000Z",
      toolCalls: 0,
      imageReads: 0,
      fixedWaitSeconds: 0,
      peakContextTokens: 454,
      tools: [],
      buckets: [bk("2026-12-02T09:00:00.000Z", MODEL_B, "standard", 1, 4, 40, 400, 0, 50, 0)],
    },
  ],
};
writeFileSync(join(out, "expected.json"), JSON.stringify(expected, null, 2) + "\n");
console.log(`样例已生成：${projectsDir}\n期望值：${join(out, "expected.json")}`);
