# agent-ledger 命令行

读本机 Claude Code 记录（`~/.claude/projects`），算成统计数字。`sync --dry-run` 只输出 JSON；不带 `--dry-run` 则上传到服务端。

## 会话结束时自动同步

macOS 和 Linux 支持通过 Claude Code `SessionEnd` 钩子自动同步。CLI 要安装在固定目录，钩子会记录当前 Node 和 CLI 的绝对路径。从 npm 临时缓存运行的 `npx` 适合手动同步，安装钩子请使用全局安装或固定 checkout。移动目录或变更 Node 版本后重新执行 `init`。

```sh
agent-ledger init --endpoint https://agent-ledger.onrender.com
agent-ledger init --remove
```

安装会更新 Claude 用户配置里的账本钩子并保留已有设置。默认文件为 `~/.claude/settings.json`，也支持 `CLAUDE_CONFIG_DIR` 或用 `--settings <文件>` 指定 Claude 实际加载的配置。建议用 `--dir <projects目录>` 限定上传范围。默认读取 Claude 配置目录下的整个 `projects` 树，包含其中所有项目的用量。

启动 Claude Code 的环境需要提供 `AGENT_LEDGER_KEY`。密钥无需作为 `init` 参数。会话退出时启动分离进程，上传仍使用 `sync` 的全量协议；同一配置目录内的后台任务会串行执行。最后一次结果在配置目录的 `last-sync.json`，只含时间和状态（`ok`、`missing_key`、`failed`）。遇到 `failed` 可以手动执行 `sync` 重试。卸载钩子会保留本地脱敏盐和最后一次结果。

## 打包后安装

在仓库根目录执行 `pnpm --filter agent-ledger pack --pack-destination /tmp`，然后用 `npm install --global /tmp/agent-ledger-0.1.0.tgz` 安装。打包流程把内部 schema 编译进 CLI，公开运行时依赖由 npm 安装。

## 构建和测试

```
pnpm --filter agent-ledger build     # 会先构建 @agent-ledger/schema
pnpm --filter agent-ledger typecheck
pnpm --filter agent-ledger test      # 先 build，再 vitest run
```

## 生成样例数据

```
node packages/cli/test/fixtures/generate.mjs /tmp/al-fixture
```

生成 `/tmp/al-fixture/projects/`（假的 projects 目录）和 `/tmp/al-fixture/expected.json`（期望值和金丝雀字符串列表）。

## 跑 dry-run

```
AGENT_LEDGER_CONFIG_DIR=/tmp/al-cfg node packages/cli/dist/cli.js sync --dry-run --dir /tmp/al-fixture/projects
```

- `--dir` 默认 `~/.claude/projects`。
- 配置目录由 `AGENT_LEDGER_CONFIG_DIR` 指定，默认 `~/.config/agent-ledger`；第一次运行生成 `config.json`（随机盐）。
- 出错（如目录不存在）输出一行错误，退出码非 0。

## 上传

```
agent-ledger sync --key <密钥> [--endpoint <地址>] [--dir <目录>] [--max-runs-per-request <n>]
```

- 密钥在网站 `/settings/keys` 生成。`--key` 或环境变量 `AGENT_LEDGER_KEY`，参数优先。密钥不写进配置文件，任何输出都不打印。
- 服务地址：`--endpoint` 或 `AGENT_LEDGER_ENDPOINT`，默认 `http://localhost:3000`。
- 分批：每批不超过 `--max-runs-per-request` 条运行（默认 200）且序列化后不超过 1MB；每批只带引用到的 projects。逐批顺序发送。
- 429 按 `Retry-After` 等待后重试该批，最多 3 次；401、400、413、500、网络错误立即停止，退出码 1，并说明前几批已上传。
- 成功输出：`已上传 N 条运行，共 M 批`。

## 和 agent-usage.py 对数

```
pnpm --filter agent-ledger build
node test/m1-local-parse/scripts/compare-agent-usage.mjs
```

用临时配置目录对本机真实数据跑 dry-run（输出写 `/tmp/agent-ledger-compare-dryrun.json`），再对 implementer、verifier、designer 各跑 `agent-usage.py --type <类型> --json`，比运行条数、turns、output、cache_read、cache_write、工具调用、读图。全相等退出 0，否则退出 1 并列出差异。注意 agent-usage.py 只统计有 meta.json 的子代理，对比按 agentType 过滤。
