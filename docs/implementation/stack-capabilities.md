# Ticket 01 运行时能力核验

核验日期：2026-08-09。

## 结论

Ticket 01 可以按既定边界落地：Next.js App Router 的 Node.js Route Handler 承载 Hono，同源接口通过 Drizzle 的 Neon HTTP 驱动执行单条 PostgreSQL 函数调用；事务、会话上下文和 RLS 均在 PostgreSQL 函数内部完成。EdgeOne Makers 已声明支持 Next.js App Router、React Server Components 与 Route Handlers，其 Cloud Functions 默认 Node.js 20.x；项目固定使用官方预装的 Node.js 20.18.0，并把函数区域放在新加坡，以靠近既定 Neon 新加坡实例。

这份核验只证明代码和托管能力相容，并由本地真实 PostgreSQL 集成测试与生产构建验证。由于当前工作区没有 EdgeOne/Neon 发布凭据，Ticket 01 不声称已经完成线上发布；实际预览、生产环境变量和迁移执行属于部署 ticket。

## 已验证能力与实现选择

| 关注点          | 官方能力                                                                                                                                                                                                                                         | Ticket 01 的选择                                                                                                                          |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Next.js 运行时  | [Next.js Node.js Runtime](https://nextjs.org/docs/app/api-reference/edge) 是默认服务器运行时，可使用完整 Node.js API。                                                                                                                           | `app/api/[[...route]]/route.ts` 明确声明 `runtime = "nodejs"`，避免把数据库代码放进受限 Edge Runtime。                                    |
| Hono 适配       | [Hono Next.js 指南](https://hono.dev/docs/getting-started/nextjs)要求 Node.js runtime，并给出 App Router catch-all Route Handler 与 `hono/vercel` 的 `handle()` 适配方式。                                                                       | 同源 `/api` 使用该官方适配，不建立第二域名或浏览器直连数据库。                                                                            |
| Drizzle + Neon  | [Drizzle Neon 指南](https://orm.drizzle.team/docs/connect-neon)支持 `neon-http`，并说明 HTTP 适合单次、非交互式事务。                                                                                                                            | 每个 API 数据库动作只发送一条参数化的函数调用；原子创建由 PostgreSQL 函数完成，不依赖跨请求连接会话。                                     |
| Neon Serverless | [Neon Serverless Driver](https://neon.com/docs/serverless/serverless-driver)说明 v1 需要 Node.js 19+，HTTP 适合 one-shot 查询，并明确要求 RLS 连接角色不能具有 `BYPASSRLS`。                                                                     | Node.js 20.18.0 满足要求；运行时只用 `weilu_app`，迁移所有者连接与应用连接分离，集成测试检查 `rolsuper = false`、`rolbypassrls = false`。 |
| EdgeOne Next.js | [EdgeOne Next.js 部署说明](https://pages.edgeone.ai/resources/deploy-nextjs-project-to-pages)列出 App Router、SSR、RSC 与 Route Handlers 支持；[框架概览](https://pages.edgeone.ai/document/framework-overview)说明全栈 Next.js 渲染模式受支持。 | 保留标准 Next.js 输出，不引入平台专属 API 路由层。`npm run build` 是 CI 必过项。                                                          |
| EdgeOne Node.js | [Cloud Functions 文档](https://pages.edgeone.ai/document/cloud-functions)给出 Node.js 20.x、120 秒上限、6 MB 请求/响应限制及新加坡区域；[`edgeone.json` 文档](https://pages.edgeone.ai/document/edgeone-json)列出预装 Node.js 20.18.0。          | `edgeone.json` 固定 20.18.0 与 `ap-singapore`；公开沙箱创建是短请求且不传文件，处于限制内。                                               |

## 明确能力差距

- EdgeOne `schedules` 虽支持五段 cron，但官方文档同时说明最短间隔为一天，不承担分钟级 SLA。Ticket 17 已用 Neon `pg_cron` 具名任务每分钟调用可重入数据库函数；配置、发布阻断与运行历史冒烟见 `docs/implementation/sla-scheduler.md`。
- Cloud Functions 本地文件系统不是持久存储，且 6 MB 请求/响应限制不适合作为后续现场证据文件通道。Ticket 01 不上传文件；私有 Blob 访问、对象级授权、大小限制和下载签发必须在证据 ticket 中重新核验。
- Next.js 平台适配仍需线上预览验证。部署 ticket 必须运行迁移、配置非 `BYPASSRLS` 应用角色、注入 `DATABASE_URL`/`SESSION_SECRET`，再从 EdgeOne 域名执行同源创建和刷新读取。这里不会把本地构建等同于已部署。

因此：Ticket 01 为 **go**；后续高频后台任务和私有文件能力保持显式未决，不得以浏览器轮询或公开对象替代规格。
