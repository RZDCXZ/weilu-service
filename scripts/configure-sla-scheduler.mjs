import { readFile } from "node:fs/promises";

import pg from "pg";

const { Pool } = pg;
const databaseUrl = process.env.DATABASE_ADMIN_URL;

if (!databaseUrl) {
  throw new Error(
    "DATABASE_ADMIN_URL 尚未配置；SLA 调度必须使用数据库所有者连接",
  );
}

const sql = await readFile(
  new URL("../db/deploy/neon-sla-scheduler.sql", import.meta.url),
  "utf8",
);
const pool = new Pool({ connectionString: databaseUrl, max: 1 });
const client = await pool.connect();

try {
  await client.query(sql);
  const verification = await client.query(
    `select jobid, schedule, active, command
     from cron.job
     where jobname = 'weilu-service-sla-events'`,
  );
  const job = verification.rows[0];
  if (
    verification.rowCount !== 1 ||
    job.schedule !== "* * * * *" ||
    job.active !== true ||
    !job.command.includes("app.advance_service_sla_events") ||
    !job.command.includes("app.advance_due_dispatch_invitations")
  ) {
    throw new Error("SLA 分钟级 pg_cron 任务未通过配置后验证");
  }
  console.info(`verified SLA scheduler job ${job.jobid}: ${job.schedule}`);
} finally {
  client.release();
  await pool.end();
}
