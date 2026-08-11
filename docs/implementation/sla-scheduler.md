# Ticket 17 SLA 分钟级后台调度

核验日期：2026-08-11。

## 结论

75% 预警与 100% 超时由 PostgreSQL 内的可重入函数
`app.advance_service_sla_events` 形成；生产部署使用 Neon `pg_cron` 每分钟执行一次，
不依赖客户、调度或主管打开页面。EdgeOne 的每日 schedule 只保留沙箱生命周期清理，
不能承担 15 分钟安全 SLA。

Neon 已向所有用户开放 `pg_cron`，后台 worker 每分钟检查到期任务，并在
`cron.job_run_details` 保存执行状态。配置位于
`db/deploy/neon-sla-scheduler.sql`，会同时推进阈值事实和投递站内通知。

## 发布步骤与失败边界

1. 使用只在发布环境存在的 `DATABASE_ADMIN_URL` 执行 `npm run db:deploy`；该命令先跑
   schema migration，再安装并验证具名任务 `weilu-service-sla-events`。
2. 配置脚本必须读到唯一、active、`* * * * *` 的任务，否则以非零状态阻断发布。
3. 等待至少一个分钟边界，查询 `cron.job_run_details`；最新运行必须为
   `succeeded`。任何 `failed` 都是发布阻断，而不是回退到页面轮询。
4. `/api/jobs/sla-events` 仅作为人工可重入补偿入口；生产正确性不依赖它。

任务函数用唯一约束保证同一周期、时钟和阈值只形成一份事实，重复调度安全；
`service_sla_events` 的不可变触发器拒绝更新或删除。分钟调度可能在阈值后不足一分钟
检测到事件，但 `occurred_at` 仍反算为准确阈值时刻，`detected_at` 保存实际检测时刻。

## 依据

- [Neon：pg_cron 已向所有用户开放](https://neon.com/docs/changelog/2025-01-31)
- [Neon：pg_cron worker 每分钟检查任务并记录运行历史](https://neon.com/blog/how-to-fix-missing-table-errors-in-pg_cron)
