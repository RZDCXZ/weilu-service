import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

import pg from "pg";

const { Pool } = pg;
const databaseUrl = process.env.DATABASE_ADMIN_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_ADMIN_URL 尚未配置；迁移必须使用数据库所有者连接");
}

const migrationsDirectory = new URL("../db/migrations/", import.meta.url);
const migrationFiles = (await readdir(migrationsDirectory))
  .filter((file) => file.endsWith(".sql"))
  .sort((left, right) => left.localeCompare(right));

const pool = new Pool({ connectionString: databaseUrl, max: 1 });
const client = await pool.connect();

try {
  await client.query(`
    create table if not exists public.weilu_schema_migrations (
      filename text primary key,
      checksum text not null,
      applied_at timestamptz not null default transaction_timestamp()
    );
    revoke all on public.weilu_schema_migrations from public;
  `);

  for (const filename of migrationFiles) {
    const sql = await readFile(new URL(filename, migrationsDirectory), "utf8");
    const checksum = createHash("sha256").update(sql).digest("hex");
    const applied = await client.query(
      "select checksum from public.weilu_schema_migrations where filename = $1",
      [filename],
    );

    if (applied.rows[0]) {
      if (applied.rows[0].checksum !== checksum) {
        throw new Error(`已应用迁移 ${filename} 的校验和发生变化`);
      }
      console.info(`skip ${filename}`);
      continue;
    }

    await client.query("begin");
    try {
      await client.query(sql);
      await client.query(
        "insert into public.weilu_schema_migrations (filename, checksum) values ($1, $2)",
        [filename, checksum],
      );
      await client.query("commit");
      console.info(`applied ${filename}`);
    } catch (error) {
      await client.query("rollback");
      throw error;
    }
  }
} finally {
  client.release();
  await pool.end();
}
