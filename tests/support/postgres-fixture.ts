import { readdir, readFile } from "node:fs/promises";

import {
  GenericContainer,
  Wait,
  type StartedTestContainer,
} from "testcontainers";
import { Pool } from "pg";

import { createPgSandboxStore } from "@/src/server/db/pg-sandbox-store";
import type { SandboxStore } from "@/src/server/sandbox/types";

export type PostgresFixture = {
  adminPool: Pool;
  appPool: Pool;
  sandboxStore: SandboxStore;
  stop(): Promise<void>;
};

export async function startPostgresFixture(): Promise<PostgresFixture> {
  const container: StartedTestContainer = await new GenericContainer(
    "postgres:17-alpine",
  )
    .withEnvironment({
      POSTGRES_DB: "weilu_test",
      POSTGRES_PASSWORD: "postgres_test",
      POSTGRES_USER: "postgres",
    })
    .withExposedPorts(5432)
    .withWaitStrategy(
      Wait.forLogMessage(/database system is ready to accept connections/, 2),
    )
    .start();

  const host = container.getHost();
  const port = container.getMappedPort(5432);
  const adminPool = new Pool({
    connectionString: `postgresql://postgres:postgres_test@${host}:${port}/weilu_test`,
  });

  const migrationsDirectory = new URL("../../db/migrations/", import.meta.url);
  const migrationFiles = (await readdir(migrationsDirectory))
    .filter((file) => file.endsWith(".sql"))
    .sort((left, right) => left.localeCompare(right));
  for (const migrationFile of migrationFiles) {
    const migration = await readFile(
      new URL(migrationFile, migrationsDirectory),
      "utf8",
    );
    await adminPool.query(migration);
  }
  await adminPool.query("alter role weilu_app login password 'weilu_app_test'");

  const appPool = new Pool({
    connectionString: `postgresql://weilu_app:weilu_app_test@${host}:${port}/weilu_test`,
  });

  return {
    adminPool,
    appPool,
    sandboxStore: createPgSandboxStore(appPool),
    async stop() {
      await appPool.end();
      await adminPool.end();
      await container.stop();
    },
  };
}
