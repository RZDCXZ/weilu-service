import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createSandboxApi } from "@/src/server/sandbox/api";
import { runNextSandboxCleanup } from "@/src/server/sandbox/cleanup";
import { startApiServer, type ApiServer } from "@/tests/support/api-server";
import {
  startPostgresFixture,
  type PostgresFixture,
} from "@/tests/support/postgres-fixture";

function expectClampedDatabaseTime(actual: Date | undefined, requested: Date) {
  const actualTime = actual?.getTime();
  expect(actualTime).toBeLessThanOrEqual(requested.getTime());
  expect(requested.getTime() - (actualTime ?? 0)).toBeLessThanOrEqual(1_000);
}

describe("沙箱代次清理数据库边界", () => {
  let fixture: PostgresFixture;
  let apiServer: ApiServer;

  beforeAll(async () => {
    fixture = await startPostgresFixture();
    apiServer = await startApiServer(
      createSandboxApi({
        sandboxStore: fixture.sandboxStore,
        sessionSecret: "test-session-secret-with-at-least-32-chars",
        cleanup: {
          store: fixture.cleanupStore,
          fileCleaner: { async deleteGeneration() {} },
        },
      }).fetch,
    );
  });

  afterAll(async () => {
    await apiServer?.stop();
    await fixture?.stop();
  });

  it("重置在同一事务中预排旧代次且普通应用角色不能领取清理任务", async () => {
    const createRequestId = randomUUID();
    const createResponse = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: apiServer.baseUrl,
      },
      body: JSON.stringify({ mode: "full", requestId: createRequestId }),
    });
    const created = await createResponse.json();
    const sessionCookie =
      createResponse.headers.get("set-cookie")?.split(";", 1)[0] ?? "";

    const identityResponse = await fetch(
      `${apiServer.baseUrl}/api/identities/switch`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: sessionCookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": created.csrfToken,
        },
        body: JSON.stringify({
          identityKey: "customer_admin",
          identityRevision: created.identityRevision,
        }),
      },
    );
    expect(identityResponse.status).toBe(200);
    const customerSession = await identityResponse.json();
    const workspaceResponse = await fetch(
      `${apiServer.baseUrl}/api/service-requests`,
      { headers: { cookie: sessionCookie } },
    );
    expect(workspaceResponse.status).toBe(200);
    const workspace = await workspaceResponse.json();
    const serviceResponse = await fetch(
      `${apiServer.baseUrl}/api/service-requests`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: sessionCookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": customerSession.csrfToken,
        },
        body: JSON.stringify({
          identityRevision: customerSession.identityRevision,
          idempotencyKey: randomUUID(),
          deviceId: workspace.devices[2].id,
          symptoms: ["burning_smell", "charging_stopped"],
          description: "清理测试：焦味后停止充电，已停止使用。",
          attachments: [],
        }),
      },
    );
    expect(serviceResponse.status).toBe(201);

    const resetResponse = await fetch(
      `${apiServer.baseUrl}/api/sandboxes/reset`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: sessionCookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": customerSession.csrfToken,
        },
        body: JSON.stringify({
          confirmation: "RESET",
          requestId: randomUUID(),
        }),
      },
    );
    expect(resetResponse.status).toBe(200);
    const reset = await resetResponse.json();
    const resetCookie =
      resetResponse.headers.get("set-cookie")?.split(";", 1)[0] ?? "";

    const queued = await fixture.adminPool.query<{
      sandbox_id: string;
      lineage_id: string;
      reason: string;
      state: string;
      attempt_count: number;
      file_prefix: string;
    }>(
      `select sandbox_id, lineage_id, reason, state, attempt_count, file_prefix
       from app.sandbox_cleanup_jobs
       where sandbox_id = $1`,
      [created.sandboxId],
    );
    expect(queued.rows).toEqual([
      {
        sandbox_id: created.sandboxId,
        lineage_id: created.sandboxId,
        reason: "reset",
        state: "pending",
        attempt_count: 0,
        file_prefix: `sandboxes/${created.sandboxId}/`,
      },
    ]);

    const replayWhileCleanupPending = await fetch(
      `${apiServer.baseUrl}/api/sandboxes`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: apiServer.baseUrl,
        },
        body: JSON.stringify({ mode: "full", requestId: createRequestId }),
      },
    );
    expect(replayWhileCleanupPending.status).toBe(410);
    expect(replayWhileCleanupPending.headers.get("set-cookie")).toBeNull();
    await expect(replayWhileCleanupPending.json()).resolves.toMatchObject({
      error: "sandbox_request_retired",
    });

    await expect(
      fixture.appPool.query(
        "select * from app.claim_sandbox_cleanup($1, $2, $3)",
        [new Date().toISOString(), randomUUID(), 300_000],
      ),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      fixture.cleanupPool.query("select * from app.sandbox_cleanup_jobs"),
    ).rejects.toThrow(/permission denied/i);

    const failedAt = new Date();
    const firstLease = randomUUID();
    const failedRun = await runNextSandboxCleanup({
      store: fixture.cleanupStore,
      fileCleaner: {
        async deleteGeneration() {
          throw new Error("private storage unavailable");
        },
      },
      now: failedAt,
      leaseToken: firstLease,
    });
    expect(failedRun).toEqual({
      status: "retry_scheduled",
      sandboxId: created.sandboxId,
      attemptCount: 1,
    });

    const preserved = await fixture.adminPool.query(
      "select id from app.demo_sandboxes where id = $1",
      [created.sandboxId],
    );
    expect(preserved.rowCount).toBe(1);
    const failedJob = await fixture.adminPool.query<{
      state: string;
      attempt_count: number;
      last_error: string;
      due_at: Date;
    }>(
      `select state, attempt_count, last_error, due_at
       from app.sandbox_cleanup_jobs where sandbox_id = $1`,
      [created.sandboxId],
    );
    expect(failedJob.rows[0]).toMatchObject({
      state: "pending",
      attempt_count: 1,
      last_error: "private storage unavailable",
    });
    expect(failedJob.rows[0]?.due_at.toISOString()).toBe(
      new Date(failedAt.getTime() + 30_000).toISOString(),
    );

    await expect(
      runNextSandboxCleanup({
        store: fixture.cleanupStore,
        fileCleaner: { async deleteGeneration() {} },
        now: new Date(failedAt.getTime() + 29_999),
        leaseToken: randomUUID(),
      }),
    ).resolves.toEqual({ status: "idle" });

    await fixture.adminPool.query(
      `update app.sandbox_cleanup_jobs
       set due_at = clock_timestamp() - interval '1 second'
       where sandbox_id = $1`,
      [created.sandboxId],
    );

    let deletedFilesFor: string | undefined;
    const completedAt = new Date();
    await expect(
      runNextSandboxCleanup({
        store: fixture.cleanupStore,
        fileCleaner: {
          async deleteGeneration(input) {
            deletedFilesFor = input.filePrefix;
          },
        },
        now: completedAt,
        leaseToken: randomUUID(),
      }),
    ).resolves.toEqual({
      status: "completed",
      sandboxId: created.sandboxId,
      attemptCount: 2,
    });
    expect(deletedFilesFor).toBe(`sandboxes/${created.sandboxId}/`);

    const completed = await fixture.adminPool.query<{
      state: string;
      reason: string;
      attempt_count: number;
      completed_at: Date;
    }>(
      `select state, reason, attempt_count, completed_at
       from app.sandbox_cleanup_jobs where sandbox_id = $1`,
      [created.sandboxId],
    );
    expect(completed.rows[0]).toMatchObject({
      state: "completed",
      reason: "reset",
      attempt_count: 2,
    });
    expectClampedDatabaseTime(completed.rows[0]?.completed_at, completedAt);
    const removed = await fixture.adminPool.query(
      "select id from app.demo_sandboxes where id = $1",
      [created.sandboxId],
    );
    expect(removed.rowCount).toBe(0);

    const retiredReplay = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: apiServer.baseUrl,
      },
      body: JSON.stringify({ mode: "full", requestId: createRequestId }),
    });
    expect(retiredReplay.status).toBe(410);
    expect(retiredReplay.headers.get("set-cookie")).toBeNull();
    await expect(retiredReplay.json()).resolves.toMatchObject({
      error: "sandbox_request_retired",
    });
    const stillRemoved = await fixture.adminPool.query(
      "select id from app.demo_sandboxes where id = $1",
      [created.sandboxId],
    );
    expect(stillRemoved.rowCount).toBe(0);
    await expect(
      fixture.appPool.query(
        "select * from app.provision_demo_sandbox_v3($1, $2, $3, $4)",
        [created.sandboxId, createRequestId, randomUUID(), "full"],
      ),
    ).rejects.toThrow(/WEILU_SANDBOX_RETIRED/);
    const retainedTombstone = await fixture.adminPool.query<{
      state: string;
      completed_at: Date;
    }>(
      `select state, completed_at
       from app.sandbox_cleanup_jobs
       where sandbox_id = $1`,
      [created.sandboxId],
    );
    expect(retainedTombstone.rows[0]).toMatchObject({ state: "completed" });
    expectClampedDatabaseTime(
      retainedTombstone.rows[0]?.completed_at,
      completedAt,
    );

    await expect(
      runNextSandboxCleanup({
        store: fixture.cleanupStore,
        fileCleaner: {
          async deleteGeneration() {
            throw new Error("不应再次清理已完成任务");
          },
        },
        now: new Date(completedAt.getTime() + 1),
        leaseToken: randomUUID(),
      }),
    ).resolves.toEqual({ status: "idle" });

    const newGeneration = await fetch(
      `${apiServer.baseUrl}/api/sandboxes/current`,
      { headers: { cookie: resetCookie } },
    );
    expect(newGeneration.status).toBe(200);
    await expect(newGeneration.json()).resolves.toMatchObject({
      sandboxId: reset.sandboxId,
      generation: 2,
    });

    const targetExpiresAt = new Date(reset.expiresAt);
    await expect(
      fixture.cleanupStore.enqueueExpired({ asOf: targetExpiresAt }),
    ).resolves.toBe(0);
    await fixture.adminPool.query(
      `update app.demo_sandboxes
       set
         created_at = created_at - interval '25 hours',
         expires_at = expires_at - interval '25 hours'
       where id = $1`,
      [reset.sandboxId],
    );
    const targetCleanupAt = new Date();
    await expect(
      fixture.cleanupStore.enqueueExpired({ asOf: targetCleanupAt }),
    ).resolves.toBe(1);
    await expect(
      runNextSandboxCleanup({
        store: fixture.cleanupStore,
        fileCleaner: { async deleteGeneration() {} },
        now: targetCleanupAt,
        leaseToken: randomUUID(),
      }),
    ).resolves.toMatchObject({
      status: "completed",
      sandboxId: reset.sandboxId,
    });
  });

  it("用显式 as-of 预排到期代次且不到期时不提前领取", async () => {
    const createResponse = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: apiServer.baseUrl,
      },
      body: JSON.stringify({ mode: "quick", requestId: randomUUID() }),
    });
    const created = await createResponse.json();
    const expiresAt = new Date(created.expiresAt);

    await expect(
      fixture.cleanupStore.enqueueExpired({ asOf: expiresAt }),
    ).resolves.toBe(0);
    await fixture.adminPool.query(
      `update app.demo_sandboxes
       set
         created_at = created_at - interval '25 hours',
         expires_at = expires_at - interval '25 hours'
       where id = $1`,
      [created.sandboxId],
    );
    const cleanupAt = new Date();
    await expect(
      fixture.cleanupStore.enqueueExpired({ asOf: cleanupAt }),
    ).resolves.toBe(1);

    let cleaned = 0;
    await expect(
      runNextSandboxCleanup({
        store: fixture.cleanupStore,
        fileCleaner: {
          async deleteGeneration() {
            cleaned += 1;
          },
        },
        now: cleanupAt,
        leaseToken: randomUUID(),
      }),
    ).resolves.toEqual({
      status: "completed",
      sandboxId: created.sandboxId,
      attemptCount: 1,
    });
    expect(cleaned).toBe(1);

    const job = await fixture.adminPool.query<{
      state: string;
      reason: string;
    }>(
      "select state, reason from app.sandbox_cleanup_jobs where sandbox_id = $1",
      [created.sandboxId],
    );
    expect(job.rows).toEqual([{ state: "completed", reason: "expired" }]);
  });

  it("公开 HTTP 入口在固定批次内清理到期代次且不泄露任务标识", async () => {
    const idle = await fetch(`${apiServer.baseUrl}/api/jobs/sandbox-cleanup`, {
      method: "POST",
    });
    expect(idle.status).toBe(200);
    await expect(idle.json()).resolves.toEqual({
      cleanup: "idle",
      processed: 0,
      retriesScheduled: 0,
    });

    const create = async () => {
      const response = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: apiServer.baseUrl,
        },
        body: JSON.stringify({ mode: "full", requestId: randomUUID() }),
      });
      return response.json();
    };
    const created = await create();
    const second = await create();
    await fixture.adminPool.query(
      `update app.demo_sandboxes
       set
         created_at = created_at - interval '25 hours',
         expires_at = expires_at - interval '25 hours'
       where id = any($1::uuid[])`,
      [[created.sandboxId, second.sandboxId]],
    );

    const triggered = await fetch(
      `${apiServer.baseUrl}/api/jobs/sandbox-cleanup`,
      { method: "POST" },
    );
    expect(triggered.status).toBe(200);
    const triggeredBody = await triggered.json();
    expect(triggeredBody).toEqual({
      cleanup: "completed",
      processed: 2,
      retriesScheduled: 0,
    });
    expect(JSON.stringify(triggeredBody)).not.toContain(created.sandboxId);
    expect(JSON.stringify(triggeredBody)).not.toContain(second.sandboxId);

    const afterFirst = await fixture.adminPool.query<{
      remaining: number;
      pending: number;
      completed: number;
    }>(
      `select
        (select count(*)::integer
         from app.demo_sandboxes
         where id = any($1::uuid[])) as remaining,
        count(*) filter (where state = 'pending')::integer as pending,
        count(*) filter (where state = 'completed')::integer as completed
       from app.sandbox_cleanup_jobs
       where sandbox_id = any($1::uuid[])`,
      [[created.sandboxId, second.sandboxId]],
    );
    expect(afterFirst.rows).toEqual([
      { remaining: 0, pending: 0, completed: 2 },
    ]);

    const replay = await fetch(
      `${apiServer.baseUrl}/api/jobs/sandbox-cleanup`,
      {
        method: "POST",
      },
    );
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toEqual({
      cleanup: "idle",
      processed: 0,
      retriesScheduled: 0,
    });
  });

  it("公开清理批次最多处理 50 个代次并让积压可由后续触发收敛", async () => {
    const sandboxIds = Array.from({ length: 51 }, () => randomUUID());
    const requestIds = Array.from({ length: 51 }, () => randomUUID());
    await fixture.adminPool.query(
      `with inputs as (
         select sandbox_ids.id, request_ids.request_id
         from unnest($1::uuid[]) with ordinality sandbox_ids(id, position)
         join unnest($2::uuid[]) with ordinality request_ids(request_id, position)
           using (position)
       )
       insert into app.demo_sandboxes (
         id,
         request_id,
         generation,
         created_at,
         expires_at,
         tour_entry
       )
       select
         inputs.id,
         inputs.request_id,
         1,
         transaction_timestamp() - interval '25 hours',
         transaction_timestamp() - interval '1 hour',
         'WL-CUS04'
       from inputs`,
      [sandboxIds, requestIds],
    );

    const firstRun = await fetch(
      `${apiServer.baseUrl}/api/jobs/sandbox-cleanup`,
      { method: "POST" },
    );
    expect(firstRun.status).toBe(200);
    await expect(firstRun.json()).resolves.toEqual({
      cleanup: "completed",
      processed: 50,
      retriesScheduled: 0,
    });
    const afterFirst = await fixture.adminPool.query<{
      remaining: number;
      completed: number;
    }>(
      `select
        (select count(*)::integer
         from app.demo_sandboxes
         where id = any($1::uuid[])) as remaining,
        count(*) filter (where state = 'completed')::integer as completed
       from app.sandbox_cleanup_jobs
       where sandbox_id = any($1::uuid[])`,
      [sandboxIds],
    );
    expect(afterFirst.rows).toEqual([{ remaining: 1, completed: 50 }]);

    const secondRun = await fetch(
      `${apiServer.baseUrl}/api/jobs/sandbox-cleanup`,
      { method: "POST" },
    );
    await expect(secondRun.json()).resolves.toEqual({
      cleanup: "completed",
      processed: 1,
      retriesScheduled: 0,
    });
    const idleRun = await fetch(
      `${apiServer.baseUrl}/api/jobs/sandbox-cleanup`,
      { method: "POST" },
    );
    await expect(idleRun.json()).resolves.toEqual({
      cleanup: "idle",
      processed: 0,
      retriesScheduled: 0,
    });
  });

  it("高尝试次数的指数退避封顶且不会整数溢出", async () => {
    const createResponse = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: apiServer.baseUrl,
      },
      body: JSON.stringify({ mode: "quick", requestId: randomUUID() }),
    });
    const created = await createResponse.json();
    const cookie =
      createResponse.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
    const resetResponse = await fetch(
      `${apiServer.baseUrl}/api/sandboxes/reset`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": created.csrfToken,
        },
        body: JSON.stringify({
          confirmation: "RESET",
          requestId: randomUUID(),
        }),
      },
    );
    expect(resetResponse.status).toBe(200);

    const leaseToken = randomUUID();
    await fixture.adminPool.query(
      `update app.sandbox_cleanup_jobs
       set
         state = 'leased',
         attempt_count = 100,
         lease_token = $2,
         lease_expires_at = clock_timestamp() + interval '5 minutes'
       where sandbox_id = $1`,
      [created.sandboxId, leaseToken],
    );
    const failedAt = new Date();
    await expect(
      fixture.cleanupStore.fail({
        sandboxId: created.sandboxId,
        leaseToken,
        failedAt,
        error: "still unavailable",
      }),
    ).resolves.toBeUndefined();

    const retry = await fixture.adminPool.query<{ retry_seconds: number }>(
      `select extract(epoch from (due_at - $2::timestamptz))::integer as retry_seconds
       from app.sandbox_cleanup_jobs where sandbox_id = $1`,
      [created.sandboxId, failedAt],
    );
    expect(retry.rows).toEqual([{ retry_seconds: 3600 }]);
  });

  it("失败与完成时间钳制到数据库时钟，拒绝调用方未来漂移", async () => {
    const createResponse = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: apiServer.baseUrl,
      },
      body: JSON.stringify({ mode: "full", requestId: randomUUID() }),
    });
    const created = await createResponse.json();
    const cookie =
      createResponse.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
    const resetResponse = await fetch(
      `${apiServer.baseUrl}/api/sandboxes/reset`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": created.csrfToken,
        },
        body: JSON.stringify({
          confirmation: "RESET",
          requestId: randomUUID(),
        }),
      },
    );
    expect(resetResponse.status).toBe(200);

    const firstLease = randomUUID();
    await fixture.adminPool.query(
      `update app.sandbox_cleanup_jobs
       set
         state = 'leased',
         attempt_count = 1,
         lease_token = $2,
         lease_expires_at = clock_timestamp() + interval '5 minutes'
       where sandbox_id = $1`,
      [created.sandboxId, firstLease],
    );
    const callerFuture = new Date(Date.now() + 7 * 24 * 60 * 60_000);
    await fixture.cleanupStore.fail({
      sandboxId: created.sandboxId,
      leaseToken: firstLease,
      failedAt: callerFuture,
      error: "future clock",
    });

    const failed = await fixture.adminPool.query<{
      due_is_bounded: boolean;
      updated_is_bounded: boolean;
    }>(
      `select
         due_at <= clock_timestamp() + interval '31 seconds' as due_is_bounded,
         updated_at <= clock_timestamp() + interval '1 second' as updated_is_bounded
       from app.sandbox_cleanup_jobs
       where sandbox_id = $1`,
      [created.sandboxId],
    );
    expect(failed.rows).toEqual([
      { due_is_bounded: true, updated_is_bounded: true },
    ]);

    const secondLease = randomUUID();
    await fixture.adminPool.query(
      `update app.sandbox_cleanup_jobs
       set
         state = 'leased',
         lease_token = $2,
         lease_expires_at = clock_timestamp() + interval '5 minutes'
       where sandbox_id = $1`,
      [created.sandboxId, secondLease],
    );
    await fixture.cleanupStore.complete({
      sandboxId: created.sandboxId,
      leaseToken: secondLease,
      completedAt: callerFuture,
    });
    const completed = await fixture.adminPool.query<{
      completed_is_bounded: boolean;
    }>(
      `select completed_at <= clock_timestamp() + interval '1 second' as completed_is_bounded
       from app.sandbox_cleanup_jobs
       where sandbox_id = $1`,
      [created.sandboxId],
    );
    expect(completed.rows).toEqual([{ completed_is_bounded: true }]);
  });
});
