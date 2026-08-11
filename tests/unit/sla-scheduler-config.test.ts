import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

describe("SLA 数据库调度配置", () => {
  it("用具名 pg_cron 任务每分钟推进可重入 SLA 事实函数", async () => {
    const sql = await readFile(
      new URL("../../db/deploy/neon-sla-scheduler.sql", import.meta.url),
      "utf8",
    );

    expect(sql).toContain("create extension if not exists pg_cron");
    expect(sql).toContain("'weilu-service-sla-events'");
    expect(sql).toContain("'* * * * *'");
    expect(sql).toContain(
      "app.advance_service_sla_events(clock_timestamp(), 1000)",
    );
    expect(sql).toContain(
      "app.advance_due_dispatch_invitations(clock_timestamp(), 1000)",
    );
    expect(sql).toContain("cron.job_run_details");
  });
});
