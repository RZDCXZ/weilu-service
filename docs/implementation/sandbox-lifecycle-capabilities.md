# Ticket 03 沙箱生命周期与后台清理能力核验

核验日期：2026-08-10。

## 结论

沙箱是否可访问由 PostgreSQL 中不可续期的 `created_at + 24 hours` 和代次失效事实决定；物理清理由数据库任务队列和独立清理身份推进。页面读取只会观察到期或旧代次，不负责创建到期事实，也不是清理任务的唯一触发器。

EdgeOne Makers 的定时任务当前支持五段 cron、指定函数路径、方法和时区，但最短执行间隔仍为一天。项目因此每天在 `Asia/Shanghai` 03:15 触发一次代次清理 runner；重置或到期后，代次立即不可访问，数据库和私有文件随后由可重入任务最终清理。平台触发频率不会改变 24 小时访问边界。

EdgeOne 定时任务不能附加自定义请求头，所以 `/api/jobs/sandbox-cleanup` 有意设计为公开、无凭据的 bounded trigger。Cloud Functions 的 Node.js `maxDuration` 配置为 60 秒；runner 一次最多循环登记并处理 50 个数据库已经判定为旧代次或到期的任务，并在 50 秒 wall-clock 预算耗尽后不再领取下一任务，为响应与平台收尾保留余量。每次登记、领取、失败或完成都重新取运行时钟，数据库函数仍会把接收到的时间截断到 `clock_timestamp()`；响应只返回批次状态、处理数和重试数，不会暴露沙箱、任务、租约或尝试次数。HTTP 入口本身不拥有跨沙箱表权限；真正的权限边界是 `DATABASE_CLEANUP_URL` 对应的独立 `weilu_cleanup` 登录及四个窄接口函数。

Neon 已向所有用户开放 `pg_cron`。沙箱物理清理仍使用 EdgeOne 每日任务；Ticket 17 另以 `db/deploy/neon-sla-scheduler.sql` 配置每分钟数据库任务，专门推进短时 SLA 预警与超时。

本票的 CI 会在 fresh PostgreSQL 上跑完迁移、77 项 Vitest，再以 `next start` 执行 Playwright + axe 关键浏览器回归。当前工作区没有 EdgeOne/Neon 发布凭据，因此不声称已经完成托管环境冒烟；真实部署后的创建、越权、重置、到期与清理由 ticket 43 继续验证。

## 已核验资料与实现选择

| 关注点           | 当前官方能力                                                                                                                                                                                      | Ticket 03 的选择                                                                                                                                                     |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EdgeOne 定时任务 | [EdgeOne `edgeone.json` 文档](https://pages.edgeone.ai/document/edgeone-json)支持 `schedules`、五段 cron、函数路径、HTTP 方法和 IANA 时区；最短间隔为一天，且 schedule 不能配置自定义认证请求头。 | `edgeone.json` 每日调用公开的 `/api/jobs/sandbox-cleanup`。runner 单次最多处理 50 个已经到期或被重置的代次，重复或恶意调用不能提前删除有效沙箱，也不会返回任务标识。 |
| Neon 数据库调度  | [Neon `pg_cron` 更新说明](https://neon.com/docs/changelog/2025-01-31)说明扩展已向所有用户开放，可直接在 PostgreSQL 中调度周期任务。                                                               | schema migration 仍兼容普通 PostgreSQL；生产发布通过 `npm run db:deploy` 安装并验证具名分钟任务，配置与冒烟边界见 `sla-scheduler.md`。                               |
| Neon HTTP 查询   | [Neon Serverless Driver 文档](https://neon.com/docs/serverless/serverless-driver)建议 HTTP 用于一次性、非交互事务，并要求 RLS 连接角色不能拥有 `BYPASSRLS`。                                      | 访客动作仍是一条 PostgreSQL 函数调用；清理 runner 使用独立窄权限连接和领取、失败、完成函数，不把跨沙箱清理权限授予普通应用身份。                                     |

## 运维边界

- 运行时必须分别配置 `DATABASE_URL`（`weilu_app`）与 `DATABASE_CLEANUP_URL`（`weilu_cleanup`），两者不得复用。清理登录自身不拥有表级跨沙箱权限，只能执行 `enqueue`、`claim`、`fail`、`complete` 四个 security-definer 函数；普通应用登录不能执行这些函数。
- 迁移身份必须能够拥有这些 security-definer 函数并绕过强制 RLS，或具备等效的数据库所有者权限。`DATABASE_ADMIN_URL` 只用于迁移，绝不能进入应用运行时。真实 PostgreSQL 集成测试以非超级 `weilu_cleanup` 登录证明函数可调用，同时证明 `weilu_app` 被拒绝。
- 每个代次拥有可推导的私有文件前缀。文件删除适配器必须按此前缀幂等删除并自行设置短于 runner 预算的操作超时；批次预算只会阻止领取下一任务，不能中断一个已经开始且不返回的外部存储调用。文件失败时保留数据库任务并重试。
- 当前 RC 尚未开放附件写入，因此运行时显式使用 `noPrivateFilesCleaner`；一旦接入私有附件存储，必须在同一 `PrivateFileCleaner` seam 替换为真实的按代次删除适配器，不能让 no-op 与附件写入同时启用。
- 只有文件阶段完成后才删除代次数据库根记录；若数据库完成阶段失败，下次重试可以安全重复文件删除。
- 清理任务一旦入队就作为已退役 `sandbox_id` 的墓碑；完成后仍保留不含业务正文的最小执行结果，以便证明重试和隔离。所有新旧相邻 provision 入口都会拒绝复活已失效或已物理清理的确定性 ID，旧 cookie/token 因此不会重新变为有效；该记录不进入客户时间线或领域审计。
- 0008 会在切换动态 seed 读取前，把既有 v3 沙箱的对象编号按其 `created_at` 回填；对象 ID、外键和历史快照不改写。分阶段迁移测试证明旧活动沙箱可在升级后继续幂等回放。
- 每日清理调度同时受 50 个任务上限和 50 秒 wall-clock 预算约束；实际吞吐以部署环境观测值为准，不能仅凭任务数量上限推断。物理残留仍可能晚于不可访问时点约一天。短时 SLA 不复用该调度，而由 Ticket 17 的 Neon `pg_cron` 分钟任务推进。
