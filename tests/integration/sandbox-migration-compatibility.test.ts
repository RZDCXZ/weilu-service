import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import {
  GenericContainer,
  Wait,
  type StartedTestContainer,
} from "testcontainers";

describe("沙箱生命周期相邻迁移兼容", () => {
  let container: StartedTestContainer;
  let adminPool: Pool;
  let appPool: Pool;
  let migrationFiles: string[];

  beforeAll(async () => {
    container = await new GenericContainer("postgres:17-alpine")
      .withEnvironment({
        POSTGRES_DB: "weilu_upgrade_test",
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
    adminPool = new Pool({
      connectionString: `postgresql://postgres:postgres_test@${host}:${port}/weilu_upgrade_test`,
    });
    migrationFiles = (
      await readdir(new URL("../../db/migrations/", import.meta.url))
    )
      .filter((file) => file.endsWith(".sql"))
      .sort((left, right) => left.localeCompare(right));

    for (const migrationFile of migrationFiles.filter(
      (file) => file < "0008_",
    )) {
      await adminPool.query(
        await readFile(
          new URL(`../../db/migrations/${migrationFile}`, import.meta.url),
          "utf8",
        ),
      );
    }
    await adminPool.query(
      "alter role weilu_app login password 'weilu_app_test'",
    );
    appPool = new Pool({
      connectionString: `postgresql://weilu_app:weilu_app_test@${host}:${port}/weilu_upgrade_test`,
    });
  });

  afterAll(async () => {
    await appPool?.end();
    await adminPool?.end();
    await container?.stop();
  });

  it("升级前活动沙箱保留对象 ID，并迁移到 created-at 相对编号后可幂等回放", async () => {
    const sandboxId = randomUUID();
    const requestId = randomUUID();
    const tokenHash = "rolling-upgrade-token-hash";
    await appPool.query(
      "select * from app.provision_demo_sandbox_v3($1, $2, $3, $4)",
      [sandboxId, requestId, tokenHash, "full"],
    );
    const migratedAnchor = new Date("2030-01-15T04:00:00.000Z");
    await adminPool.query(
      `update app.demo_sandboxes
       set created_at = $2, expires_at = $2::timestamptz + interval '24 hours'
       where id = $1`,
      [sandboxId, migratedAnchor],
    );
    await adminPool.query(
      `update app.sandbox_sessions
       set created_at = $2, expires_at = $2::timestamptz + interval '24 hours'
       where sandbox_id = $1`,
      [sandboxId, migratedAnchor],
    );
    const before = await adminPool.query<{
      id: string;
      object_key: string;
      sort_order: number;
    }>(
      `select id, object_key, sort_order
       from app.demo_authorization_objects
       where sandbox_id = $1
       order by sort_order`,
      [sandboxId],
    );
    expect(before.rows[0]?.object_key).toBe("LEAD-20260210-007");

    const lifecycleMigration = migrationFiles.find((file) =>
      file.startsWith("0008_"),
    );
    if (!lifecycleMigration) throw new Error("缺少 0008 生命周期迁移");
    await adminPool.query(
      await readFile(
        new URL(`../../db/migrations/${lifecycleMigration}`, import.meta.url),
        "utf8",
      ),
    );

    const replay = await appPool.query<{
      replayed: boolean;
      seed_snapshot: {
        referenceNumbers: {
          lead: string;
          installationContract: string;
          serviceRequest: string;
          workOrder: string;
        };
      };
    }>("select * from app.provision_demo_sandbox_v4($1, $2, $3, $4)", [
      sandboxId,
      requestId,
      tokenHash,
      "full",
    ]);
    expect(replay.rows[0]?.replayed).toBe(true);

    const after = await adminPool.query<{
      id: string;
      object_key: string;
      sort_order: number;
    }>(
      `select id, object_key, sort_order
       from app.demo_authorization_objects
       where sandbox_id = $1
       order by sort_order`,
      [sandboxId],
    );
    expect(
      after.rows.map(({ id, sort_order }) => ({ id, sort_order })),
    ).toEqual(before.rows.map(({ id, sort_order }) => ({ id, sort_order })));
    const references = replay.rows[0]?.seed_snapshot.referenceNumbers;
    expect(after.rows.slice(0, 4).map((object) => object.object_key)).toEqual([
      references?.lead,
      references?.installationContract,
      references?.serviceRequest,
      references?.workOrder,
    ]);
  });
});
