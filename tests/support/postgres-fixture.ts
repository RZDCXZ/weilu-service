import { readdir, readFile } from "node:fs/promises";

import {
  GenericContainer,
  Wait,
  type StartedTestContainer,
} from "testcontainers";
import { Pool } from "pg";

import { createPgSandboxCleanupStore } from "@/src/server/db/pg-sandbox-cleanup-store";
import { createPgSandboxStore } from "@/src/server/db/pg-sandbox-store";
import type { SandboxCleanupStore } from "@/src/server/sandbox/cleanup";
import type { SandboxStore } from "@/src/server/sandbox/types";

export type PostgresFixture = {
  adminPool: Pool;
  appPool: Pool;
  cleanupPool: Pool;
  appDatabaseUrl: string;
  cleanupDatabaseUrl: string;
  sandboxStore: SandboxStore;
  cleanupStore: SandboxCleanupStore;
  stop(): Promise<void>;
};

export type PostgresFixtureOptions = {
  throughMigration?: string;
};

export async function startPostgresFixture(
  options: PostgresFixtureOptions = {},
): Promise<PostgresFixture> {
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
  const appDatabaseUrl = `postgresql://weilu_app:weilu_app_test@${host}:${port}/weilu_test`;
  const cleanupDatabaseUrl = `postgresql://weilu_cleanup:weilu_cleanup_test@${host}:${port}/weilu_test`;
  const adminPool = new Pool({
    connectionString: `postgresql://postgres:postgres_test@${host}:${port}/weilu_test`,
  });

  const migrationsDirectory = new URL("../../db/migrations/", import.meta.url);
  const migrationFiles = (await readdir(migrationsDirectory))
    .filter((file) => file.endsWith(".sql"))
    .filter(
      (file) =>
        !options.throughMigration ||
        file.localeCompare(options.throughMigration) <= 0,
    )
    .sort((left, right) => left.localeCompare(right));
  for (const migrationFile of migrationFiles) {
    const migration = await readFile(
      new URL(migrationFile, migrationsDirectory),
      "utf8",
    );
    await adminPool.query(migration);
  }
  await adminPool.query("alter role weilu_app login password 'weilu_app_test'");
  await adminPool.query(
    "alter role weilu_cleanup login password 'weilu_cleanup_test'",
  );

  const appPool = new Pool({
    connectionString: appDatabaseUrl,
  });
  const cleanupPool = new Pool({
    connectionString: cleanupDatabaseUrl,
  });

  return {
    adminPool,
    appPool,
    cleanupPool,
    appDatabaseUrl,
    cleanupDatabaseUrl,
    sandboxStore: createPgSandboxStore(appPool),
    cleanupStore: createPgSandboxCleanupStore(cleanupPool),
    async stop() {
      await cleanupPool.end();
      await appPool.end();
      await adminPool.end();
      await container.stop();
    },
  };
}
