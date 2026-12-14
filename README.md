# agent-ledger

Claude Code 用量账本：本地命令行工具把用量统计（只含数字，不含对话和代码）上传，网页上按项目、代理类型、模型看花费。

开发中，见 `test/README.md` 的验收进度。

## 本地开发

需要 Node 22+、pnpm 11、Docker（本机用 OrbStack）。

```bash
pnpm install
docker compose up -d --wait          # 起 PostgreSQL 17，等健康检查通过
cp .env.example apps/web/.env.local  # 本地连接串，不进仓库
pnpm db:migrate                      # 在库里建表（12 张）
pnpm db:generate                     # 改了 apps/web/src/db/ 的表定义后，生成新的迁移文件
pnpm --filter @agent-ledger/web dev  # 起网站，http://localhost:3000
```

重置数据库：`docker compose down -v && docker compose up -d --wait && pnpm db:migrate`。

连 TablePlus（或 psql）：

| 项 | 值 |
|---|---|
| Host | localhost |
| Port | 5432 |
| Database | agent_ledger |
| User | agent_ledger |
| Password | agent_ledger_local（仅本地） |
