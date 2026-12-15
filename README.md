# agent-ledger

Claude Code 用量账本：本地命令行工具把用量统计（只含数字，不含对话和代码）上传，网页上按项目、代理类型、模型看花费。

开发中，见 `test/README.md` 的验收进度。

Render 与 Neon 的部署、OAuth 配置和回滚步骤见 [部署手册](docs/deployment.md)。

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

登录：

- 测试登录（邮箱密码，给验收造账号用）：`ENABLE_TEST_LOGIN=1` 写进 `apps/web/.env.local` 后重启 dev，登录页下方出现注册 / 登录表单。生产环境无论开关都关闭。
- GitHub / Google 登录：在对应平台建 OAuth 应用，回调地址填 `http://localhost:3000/api/auth/callback/github` 和 `http://localhost:3000/api/auth/callback/google`，client id / secret 写进 `apps/web/.env.local`（变量名见 `.env.example`）。没填的 provider，点按钮会提示「未配置」。

重置数据库：`docker compose down -v && docker compose up -d --wait && pnpm db:migrate`。

连 TablePlus（或 psql）：

| 项 | 值 |
|---|---|
| Host | localhost |
| Port | 5432 |
| Database | agent_ledger |
| User | agent_ledger |
| Password | agent_ledger_local（仅本地） |
