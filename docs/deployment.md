# Agent Ledger 上线手册

## Render 与 Neon

1. 使用新加坡的 Neon 项目，首发仍按 PostgreSQL 17 兼容性验收。用直连地址执行迁移后，再启动 Web 服务。
2. 在 Render 导入 `lv-xiaobu/agent-ledger` 的 Blueprint，选择包含 `render.yaml` 的分支。Blueprint 创建 Singapore 的 Free Web Service，读取仓库根目录的 pnpm 工作区并构建共享 schema 包。
3. 首次导入时在 Render 的环境变量界面填写 Neon pooled URL。首次发布采用平台分配的 HTTPS 地址，平台自动生成独立的认证密钥。确认发布提交和构建日志中的 pnpm 版本。
4. 自动部署默认关闭，后续手动发版。免费实例是联调环境，休眠后启动可能超过 CLI 的 60 秒超时。先打开站点并确认健康检查返回 200，再做首次 CLI 上传验收。

参考：[Render Blueprint](https://render.com/docs/blueprint-spec)、[工作区部署](https://render.com/docs/monorepo-support)、[免费实例限制](https://render.com/docs/free)、[Neon 地区](https://neon.com/docs/introduction/regions)。

| 变量 | 用途 |
|---|---|
| `DATABASE_URL` | 生产 Web 的 Neon pooled URL，保留 Neon 提供的 TLS 参数。 |
| `DATABASE_URL_UNPOOLED` | 发布维护终端使用的 Neon direct URL。Drizzle 优先读取它，本地可留空。 |
| `BETTER_AUTH_SECRET` | 生产独立随机值，可用 `openssl rand -hex 32` 生成。 |
| `BETTER_AUTH_URL` | 显式覆盖默认 HTTPS 地址时设置。Render 默认使用平台注入的 `RENDER_EXTERNAL_URL`。 |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | 生产 GitHub OAuth 应用的凭据。 |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | 生产 Google OAuth Web 客户端的凭据。 |

在两家 OAuth 控制台分别登记 `<站点 HTTPS 地址>/api/auth/callback/github` 和 `<站点 HTTPS 地址>/api/auth/callback/google`。Google 若处于测试状态，先给验收账号添加测试用户。将凭据配置到 Render 后手动重新部署。生产环境保持测试登录关闭。

参考：[Neon pooled 与 direct 连接](https://neon.com/docs/connect/connection-pooling)、[Better Auth GitHub](https://better-auth.com/docs/authentication/github)、[Better Auth Google](https://better-auth.com/docs/authentication/google)。

## 迁移与发布

从待部署提交的仓库根目录，在维护终端通过环境变量加载生产直连地址，核对目标 Neon 项目和分支后执行 `pnpm db:migrate`。首次发布应确认三次迁移和价目表都已应用。应用构建与迁移分开执行，避免预览构建或重建误修改生产库。

上线后顺序执行 [M5 验收用例](../test/m5-deploy/cases/cases.md)。`GET /api/health` 对已迁移的库返回 200，对连接失败或缺必要表的库返回 503，响应不含环境详情。应用错误可在 Render Logs 查找。给失败通知做一次真实测试，并把监控结果写入验收报告。若接入外部 HTTP 监控，测试时要把免费实例的休眠和冷启动计入告警阈值。

参考：[Render Runtime Logs](https://render.com/docs/logging)、[Render Health Checks](https://render.com/docs/health-checks)。

## 回滚

有上一版健康部署时，恢复上一版流量并重新执行健康检查与核心用例。保留本次已应用的向后兼容迁移。若涉及破坏性数据变更，先把 Neon 恢复点恢复到独立分支并核验，再决定如何切换。首次上线失败时保留构建和运行日志，修复后重新验收再确认生产发布。
