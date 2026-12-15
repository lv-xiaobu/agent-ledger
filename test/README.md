# 验收用例索引

| 功能 | 覆盖范围 | 用例数 | 运行次数 | 最近结果 |
|---|---|---|---|---|
| [m1-local-parse](m1-local-parse/cases/cases.md) | 本地数据库建表、命令行 `sync --dry-run` 解析、与 agent-usage.py 对数 | 27 | 1 | 2026-12-15 第 1 次：27/27 通过 |
| [m2-auth-keys](m2-auth-keys/cases/cases.md) | /login、/dashboard、/settings/keys，/api/keys，测试登录开关 | 22 | 1 | 2026-12-15 第 1 次：22/22 通过（含复验） |
| [m3-ingest](m3-ingest/cases/cases.md) | POST /api/ingest，命令行 `sync` 上传，真实数据入库对数 | 25 | 1 | 2026-12-15 第 1 次：25/25 通过 |
| [m4-dashboard](m4-dashboard/cases/cases.md) | 用量趋势、费用估算、项目改名、看板交互与回归 | 12 | 1 | 2026-12-15 第 1 次：12/12 通过 |
