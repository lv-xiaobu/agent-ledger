# 里程碑 1：本地解析与建表 验收用例

依据：`../../../../设计/01-技术选型与数据表.md`（下称「设计」）第 2、4、5、7、8 节。
出处标「推断」的是设计没有写明、由主会话推出来的要求。

运行前提（所有用例共用）：在仓库根目录 `agent-ledger/` 下执行过 `pnpm install`。
命令行入口：`pnpm --filter agent-ledger exec agent-ledger <参数>`，或仓库 README 里写的等价命令。

## A. 构建和测试

| 编号 | 前置条件 | 操作 | 预期结果 | 出处 |
|---|---|---|---|---|
| A1 | 无 | 根目录 `pnpm -r typecheck` | 退出码 0，无类型错误 | 推断 |
| A2 | 无 | 根目录 `pnpm -r build` | 退出码 0 | 推断 |
| A3 | 无 | 根目录 `pnpm -r test` | 退出码 0，用例数 > 0 | 设计 §2「Vitest 测解析和聚合」 |

## B. 数据库（前置：Docker 引擎在运行；B1 之后的用例依赖 B1、B2）

| 编号 | 前置条件 | 操作 | 预期结果 | 出处 |
|---|---|---|---|---|
| B1 | 没有本项目的容器 | `docker compose up -d`，等健康检查通过 | 容器状态 healthy；`select version()` 返回 PostgreSQL 17.x | 设计 §2「PostgreSQL 17：本地 Docker」 |
| B2 | B1；空库（`docker compose down -v` 后重新 up） | 执行 README 里的迁移命令 | 退出码 0；库里有业务表 api_key、project、run、usage_bucket、run_tool、model_price、sync_log、rate_limit，和登录表 user、session、account、verification，共 12 张 | 设计 §5 |
| B3 | B2 | 再执行一次迁移命令 | 退出码 0，表结构没有变化 | 推断 |
| B4 | B2 | 在 run 表插入两行 user_id、run_key 都相同的数据 | 第二条报唯一约束冲突 | 设计 §5 run「唯一约束 (user_id, run_key)」 |
| B5 | B2 | api_key 插两行相同 key_hash；project 插两行相同 (user_id, project_key) | 都报唯一约束冲突 | 设计 §5 api_key、project |
| B6 | B2 | 插一条 run，带 2 行 usage_bucket、2 行 run_tool，然后删掉这条 run | 对应的 usage_bucket、run_tool 行一起被删除 | 设计 §5 usage_bucket「删 run 时级联删除」；run_tool 级联为推断 |
| B7 | B2 | 查 information_schema 看列类型 | usage_bucket 的 5 个 token 列是 bigint；hour、各表时间列是 timestamptz；model_price 的 5 个价格列是 numeric(12,6)；没有任何 real / double precision 列 | 设计 §5「金额用 numeric，不用浮点」 |
| B8 | B2 | 查索引 | usage_bucket 有 (user_id, hour) 索引；usage_bucket 主键是 (run_id, hour, model, speed)；run_tool 主键是 (run_id, tool_name)；model_price 主键是 (model, speed, effective_from)；rate_limit 主键是 (bucket_key, window_start) | 设计 §5 |

## C. 命令行 dry-run（用仓库里的样例数据；每条都用一个新建的临时配置目录，配置目录由环境变量 `AGENT_LEDGER_CONFIG_DIR` 指定）

样例数据由仓库里的脚本生成，位置和埋点见 README。样例里埋了「金丝雀」字符串：项目目录名、会话 ID、代理 ID、消息正文、子代理 description、文件路径、Bash 命令原文、git 分支名，各有一个独一无二的字符串。

| 编号 | 前置条件 | 操作 | 预期结果 | 出处 |
|---|---|---|---|---|
| C1 | 样例数据已生成 | `sync --dry-run --dir <样例目录>` | 退出码 0；标准输出是一段 JSON，能通过 `packages/schema` 里的上传 schema 校验 | 设计 §1、§3 |
| C2 | 同 C1 | 在 C1 的输出里搜所有金丝雀字符串 | 一个都搜不到 | 设计 §4「不上传的」、§8 |
| C3 | 样例里有一条 message.id 被拆成 3 行的消息 | 看这条消息所在运行的输出 | 这条消息只算 1 轮，token 只算一次 | 设计 §4「按 message.id 去重」 |
| C4 | 样例里有一个运行跨两个 UTC 小时、用了两个模型 | 看它的 usage_bucket | 按（小时，模型，speed）拆成多个桶，每个桶的轮次和各类 token 与样例生成脚本里写的期望值一致 | 设计 §5 usage_bucket |
| C5 | 样例里有同时带 5 分钟和 1 小时缓存写入的消息 | 看对应桶 | cache_write_5m_tokens、cache_write_1h_tokens 分别等于样例里两项之和，不合并 | 设计 §4 |
| C6 | 样例里有主会话、带 agentType 的子代理、meta 里没有 agentType 的子代理 | 看各运行的 agent_type | 主会话是 `main`；有 agentType 的照原样；没有的是 `unknown` | 设计 §8「主会话也算」；`unknown` 为推断 |
| C7 | 新的空配置目录 | 连续跑两次 C1 | 第一次后配置目录里生成了含随机盐的配置文件；两次输出里的 project_key、run_key、session_key 完全相同 | 设计 §8「加盐哈希」 |
| C8 | 两个不同的空配置目录 | 分别跑 C1 | 两次输出的 project_key、run_key、session_key 都不同 | 设计 §8 |
| C9 | 同 C1 | 看 run_tool 和 image_reads | 工具调用次数和读图次数与样例生成脚本里的期望值一致；工具名里不含参数 | 设计 §5 run_tool |
| C10 | 无 | `sync --dry-run --dir /不存在的目录` | 退出码非 0；输出一行能看懂的中文或英文错误；没有 JS 堆栈 | 推断 |
| C11 | 样例里有一行不是合法 JSON | 跑 C1 | 正常完成，退出码 0，这行被跳过 | 推断（沿用 agent-usage.py 的做法） |
| C12 | 无 | 不带 `--dry-run` 跑 `sync --dir <样例目录>` | 退出码非 0；提示上传功能还没做；不发任何网络请求 | 推断（里程碑 1 不含上传） |

## D. 本机真实数据对数（前置：本机 `~/.claude/projects` 有数据；输出只写到 `/tmp`，不进仓库）

| 编号 | 前置条件 | 操作 | 预期结果 | 出处 |
|---|---|---|---|---|
| D1 | 无 | 跑 `test/m1-local-parse/scripts/compare-agent-usage.mjs`：它先后执行命令行 dry-run 和 `python3 ~/claude-config/scripts/agent-usage.py --type <类型> --json`，按 implementer、verifier、designer 三种类型分别比 | 每种类型下：运行条数、轮次总和、output 总和、cache_read 总和、cache_write 总和（5m+1h）、工具调用总数、读图总数，两边相等。数值从这两个数据源现算，不写死 | 设计 §7「和 agent-usage.py 对数」 |
| D2 | 同 D1 | 在 D1 的 dry-run 输出里，搜 `~/.claude/projects` 下每个目录名，以及每个 `.jsonl` 文件名里的会话 ID | 一个都搜不到 | 设计 §4、§8 |

D1 如有不相等：先看差异是否来自对比期间仍在写入的会话文件（文件修改时间在对比开始之后），是的话记为「不稳定」并重跑一次，不直接判不通过。

## E. 仓库卫生

| 编号 | 前置条件 | 操作 | 预期结果 | 出处 |
|---|---|---|---|---|
| E1 | 无 | 看 `.gitignore`，并在根目录建一个 `.env.local` 后跑 `git status --porcelain` | `.gitignore` 覆盖 `.env*`（`.env.example` 除外）、`node_modules`、`test/**/evidence/`；`.env.local` 不出现在 git status 里。验完删掉这个文件 | 设计 §8「.gitignore 第一天就配好」 |
| E2 | 无 | 在仓库所有未被忽略的文件里（本用例文件除外）搜 `companyProject`、`fanyi`、`longstock`，以及本机任意一个真实会话 ID | 都搜不到 | 设计 §8「测试数据用脚本造」 |
