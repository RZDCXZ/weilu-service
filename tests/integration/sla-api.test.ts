import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createSandboxApi } from "@/src/server/sandbox/api";
import { noPrivateFilesCleaner } from "@/src/server/sandbox/cleanup";
import { startApiServer, type ApiServer } from "@/tests/support/api-server";
import {
  startPostgresFixture,
  type PostgresFixture,
} from "@/tests/support/postgres-fixture";

type SandboxSession = {
  cookie: string;
  csrfToken: string;
  identityRevision: number;
  sandboxId: string;
};

describe("完整 SLA 日历、暂停、预警与超时 HTTP 接口", () => {
  let fixture: PostgresFixture;
  let apiServer: ApiServer;
  let clock = new Date("2026-08-11T02:30:00.000Z");

  beforeAll(async () => {
    fixture = await startPostgresFixture();
    apiServer = await startApiServer(
      createSandboxApi({
        sandboxStore: fixture.sandboxStore,
        sessionSecret: "test-session-secret-with-at-least-32-chars",
        cleanup: {
          store: fixture.cleanupStore,
          fileCleaner: noPrivateFilesCleaner,
        },
        now: () => clock,
      }).fetch,
    );
  });

  afterAll(async () => {
    await apiServer?.stop();
    await fixture?.stop();
  });

  async function createSession(): Promise<SandboxSession> {
    const response = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: apiServer.baseUrl,
      },
      body: JSON.stringify({ mode: "full", requestId: randomUUID() }),
    });
    expect(response.status).toBe(201);
    const payload = await response.json();
    return {
      cookie: response.headers.get("set-cookie")?.split(";", 1)[0] ?? "",
      csrfToken: payload.csrfToken,
      identityRevision: payload.identityRevision,
      sandboxId: payload.sandboxId,
    };
  }

  async function switchIdentity(
    session: SandboxSession,
    identityKey:
      | "customer_admin"
      | "customer_operator"
      | "dispatch"
      | "engineer"
      | "supervisor",
  ) {
    const response = await fetch(`${apiServer.baseUrl}/api/identities/switch`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: session.cookie,
        origin: apiServer.baseUrl,
        "x-weilu-csrf-token": session.csrfToken,
      },
      body: JSON.stringify({
        identityKey,
        identityRevision: session.identityRevision,
      }),
    });
    expect(response.status).toBe(200);
    const payload = await response.json();
    session.identityRevision = payload.identityRevision;
    session.csrfToken = payload.csrfToken;
  }

  function jsonCommand(
    session: SandboxSession,
    path: string,
    body: Record<string, unknown>,
  ) {
    return fetch(`${apiServer.baseUrl}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: session.cookie,
        origin: apiServer.baseUrl,
        "x-weilu-csrf-token": session.csrfToken,
      },
      body: JSON.stringify({
        identityRevision: session.identityRevision,
        ...body,
      }),
    });
  }

  async function createUnavailableRequest(session: SandboxSession) {
    await switchIdentity(session, "customer_admin");
    const workspaceResponse = await fetch(
      `${apiServer.baseUrl}/api/service-requests`,
      { headers: { cookie: session.cookie } },
    );
    expect(workspaceResponse.status).toBe(200);
    const workspace = await workspaceResponse.json();
    const response = await jsonCommand(session, "/api/service-requests", {
      idempotencyKey: randomUUID(),
      deviceId: workspace.devices[0].id,
      symptoms: ["charging_stopped"],
      description: "设备完全无法开始充电，客户现场可以配合后续检查。",
      attachments: [],
    });
    expect(response.status).toBe(201);
    return response.json();
  }

  async function createSafetyRequest(session: SandboxSession) {
    await switchIdentity(session, "customer_admin");
    const workspaceResponse = await fetch(
      `${apiServer.baseUrl}/api/service-requests`,
      { headers: { cookie: session.cookie } },
    );
    expect(workspaceResponse.status).toBe(200);
    const workspace = await workspaceResponse.json();
    const device = workspace.devices.find(
      (candidate: { ordinal: number }) => candidate.ordinal === 3,
    );
    const response = await jsonCommand(session, "/api/service-requests", {
      idempotencyKey: randomUUID(),
      deviceId: device.id,
      symptoms: ["burning_smell", "charging_stopped"],
      description: "充电时出现明显焦味并停止工作，现场已经停止使用设备。",
      attachments: [],
    });
    expect(response.status).toBe(201);
    return response.json();
  }

  it("调度只能申请合法有据暂停，主管审批后恢复时钟暂停且响应继续", async () => {
    const session = await createSession();
    const accepted = await createUnavailableRequest(session);
    await switchIdentity(session, "dispatch");

    const forbidden = await jsonCommand(
      session,
      `/api/sla/service-requests/${accepted.request.id}/pauses`,
      {
        idempotencyKey: randomUUID(),
        expectedCycleNumber: 1,
        reasonCode: "inventory_shortage",
        evidence: "仓库当前没有可用备件，正在等待采购补货。",
        startsAt: clock.toISOString(),
      },
    );
    expect(forbidden.status).toBe(422);

    const proposedResponse = await jsonCommand(
      session,
      `/api/sla/service-requests/${accepted.request.id}/pauses`,
      {
        idempotencyKey: randomUUID(),
        expectedCycleNumber: 1,
        reasonCode: "customer_access_unavailable",
        evidence: "客户确认今日无法安排人员进入设备所在停车区。",
        startsAt: clock.toISOString(),
      },
    );
    expect(proposedResponse.status).toBe(201);
    const proposed = await proposedResponse.json();
    expect(proposed.pause).toMatchObject({
      requestId: accepted.request.id,
      cycleNumber: 1,
      stateVersion: 1,
      status: "pending",
      reasonCode: "customer_access_unavailable",
      requestedBy: { identityKey: "dispatch", displayName: "罗宁" },
    });

    await switchIdentity(session, "supervisor");
    const supervisionResponse = await fetch(
      `${apiServer.baseUrl}/api/sla/supervision`,
      { headers: { cookie: session.cookie } },
    );
    expect(supervisionResponse.status).toBe(200);
    await expect(supervisionResponse.json()).resolves.toMatchObject({
      identity: { identityKey: "supervisor", displayName: "许峥" },
      counts: { pendingApprovals: 1 },
      items: expect.arrayContaining([
        expect.objectContaining({
          request: expect.objectContaining({ id: accepted.request.id }),
          sla: expect.objectContaining({
            pauses: [expect.objectContaining({ status: "pending" })],
          }),
        }),
      ]),
    });

    const approvedResponse = await jsonCommand(
      session,
      `/api/sla/pauses/${proposed.pause.id}/commands/approve`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: 1,
      },
    );
    expect(approvedResponse.status).toBe(200);
    await expect(approvedResponse.json()).resolves.toMatchObject({
      pause: {
        id: proposed.pause.id,
        stateVersion: 2,
        status: "approved",
        reviewedBy: { identityKey: "supervisor", displayName: "许峥" },
      },
    });

    clock = new Date(clock.getTime() + 60 * 60_000);
    await switchIdentity(session, "customer_admin");
    const detailResponse = await fetch(
      `${apiServer.baseUrl}/api/service-requests/${accepted.request.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(detailResponse.status).toBe(200);
    await expect(detailResponse.json()).resolves.toMatchObject({
      sla: {
        pauses: [
          expect.objectContaining({
            id: proposed.pause.id,
            status: "approved",
            reasonCode: "customer_access_unavailable",
          }),
        ],
        response: {
          targetMinutes: 60,
          elapsedMinutes: 60,
          pausedMinutes: 0,
          status: "breached",
        },
        restoration: {
          elapsedMinutes: 0,
          pausedMinutes: 60,
          status: "paused",
        },
      },
    });

    await switchIdentity(session, "dispatch");
    const endIdempotencyKey = randomUUID();
    const endResponse = await jsonCommand(
      session,
      `/api/sla/pauses/${proposed.pause.id}/commands/end`,
      {
        idempotencyKey: endIdempotencyKey,
        expectedVersion: 2,
      },
    );
    expect(endResponse.status).toBe(200);
    await expect(endResponse.json()).resolves.toMatchObject({
      replayed: false,
      pause: {
        id: proposed.pause.id,
        stateVersion: 3,
        status: "ended",
        endedBy: { identityKey: "dispatch", displayName: "罗宁" },
      },
    });
    const endReplay = await jsonCommand(
      session,
      `/api/sla/pauses/${proposed.pause.id}/commands/end`,
      {
        idempotencyKey: endIdempotencyKey,
        expectedVersion: 2,
      },
    );
    expect(endReplay.status).toBe(200);
    await expect(endReplay.json()).resolves.toMatchObject({
      replayed: true,
      pause: { stateVersion: 3, status: "ended" },
    });

    clock = new Date(clock.getTime() + 60 * 60_000);
    await switchIdentity(session, "customer_admin");
    const resumedDetailResponse = await fetch(
      `${apiServer.baseUrl}/api/service-requests/${accepted.request.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(resumedDetailResponse.status).toBe(200);
    await expect(resumedDetailResponse.json()).resolves.toMatchObject({
      sla: {
        pauses: [
          expect.objectContaining({
            id: proposed.pause.id,
            status: "ended",
          }),
        ],
        response: {
          elapsedMinutes: 120,
          pausedMinutes: 0,
          status: "breached",
        },
        restoration: {
          elapsedMinutes: 60,
          pausedMinutes: 60,
          dueAt: new Date(
            new Date(accepted.request.acceptedAt).getTime() + 9 * 60 * 60_000,
          ).toISOString(),
          status: "on_track",
        },
      },
    });
  });

  it("结束后的新暂停不能回溯重叠，连续区间仍可从上一段终点开始", async () => {
    const session = await createSession();
    const acceptedAt = clock;
    const accepted = await createUnavailableRequest(session);
    await switchIdentity(session, "dispatch");
    const proposedResponse = await jsonCommand(
      session,
      `/api/sla/service-requests/${accepted.request.id}/pauses`,
      {
        idempotencyKey: randomUUID(),
        expectedCycleNumber: 1,
        reasonCode: "customer_access_unavailable",
        evidence: "客户确认一小时内无法安排人员进入设备所在停车区。",
        startsAt: acceptedAt.toISOString(),
      },
    );
    expect(proposedResponse.status).toBe(201);
    const proposed = await proposedResponse.json();

    await switchIdentity(session, "supervisor");
    const approvedResponse = await jsonCommand(
      session,
      `/api/sla/pauses/${proposed.pause.id}/commands/approve`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: 1,
      },
    );
    expect(approvedResponse.status).toBe(200);

    const firstEndedAt = new Date(acceptedAt.getTime() + 60 * 60_000);
    clock = firstEndedAt;
    await switchIdentity(session, "dispatch");
    const endedResponse = await jsonCommand(
      session,
      `/api/sla/pauses/${proposed.pause.id}/commands/end`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: 2,
      },
    );
    expect(endedResponse.status).toBe(200);

    clock = new Date(acceptedAt.getTime() + 90 * 60_000);
    const overlappingResponse = await jsonCommand(
      session,
      `/api/sla/service-requests/${accepted.request.id}/pauses`,
      {
        idempotencyKey: randomUUID(),
        expectedCycleNumber: 1,
        reasonCode: "customer_rescheduled",
        evidence: "客户改约并要求继续等待，但申请区间回溯进入上一段暂停。",
        startsAt: new Date(acceptedAt.getTime() + 30 * 60_000).toISOString(),
      },
    );
    expect(overlappingResponse.status).toBe(409);
    await expect(overlappingResponse.json()).resolves.toMatchObject({
      error: "sla_pause_changed",
    });

    const contiguousResponse = await jsonCommand(
      session,
      `/api/sla/service-requests/${accepted.request.id}/pauses`,
      {
        idempotencyKey: randomUUID(),
        expectedCycleNumber: 1,
        reasonCode: "customer_rescheduled",
        evidence: "客户改约并要求从上一段暂停结束时继续等待现场访问。",
        startsAt: firstEndedAt.toISOString(),
      },
    );
    expect(contiguousResponse.status).toBe(201);
    await expect(contiguousResponse.json()).resolves.toMatchObject({
      pause: {
        status: "pending",
        startsAt: firstEndedAt.toISOString(),
      },
    });
    clock = acceptedAt;
  });

  it("后台任务只形成一次 75% 预警和一次不可撤销超时，迟到响应不改写事实", async () => {
    const session = await createSession();
    const acceptedAt = clock;
    const accepted = await createSafetyRequest(session);

    clock = new Date(acceptedAt.getTime() + 12 * 60_000);
    const warningResponse = await fetch(
      `${apiServer.baseUrl}/api/jobs/sla-events`,
      { method: "POST" },
    );
    expect(warningResponse.status).toBe(200);
    const warningJob = await warningResponse.json();
    expect(warningJob.warningsCreated).toBeGreaterThanOrEqual(1);

    const warningRetry = await fetch(
      `${apiServer.baseUrl}/api/jobs/sla-events`,
      { method: "POST" },
    );
    expect(warningRetry.status).toBe(200);
    await expect(warningRetry.json()).resolves.toEqual({
      warningsCreated: 0,
      breachesCreated: 0,
    });

    clock = new Date(acceptedAt.getTime() + 16 * 60_000);
    const breachResponse = await fetch(
      `${apiServer.baseUrl}/api/jobs/sla-events`,
      { method: "POST" },
    );
    expect(breachResponse.status).toBe(200);
    await expect(breachResponse.json()).resolves.toEqual({
      warningsCreated: 0,
      breachesCreated: 1,
    });

    const breachRetry = await fetch(
      `${apiServer.baseUrl}/api/jobs/sla-events`,
      { method: "POST" },
    );
    expect(breachRetry.status).toBe(200);
    await expect(breachRetry.json()).resolves.toEqual({
      warningsCreated: 0,
      breachesCreated: 0,
    });

    const eventsBeforeResponse = await fixture.adminPool.query<{
      id: string;
      event_kind: "warning" | "breach";
      occurred_at: Date;
    }>(
      `select id, event_kind, occurred_at
       from app.service_sla_events
       where sandbox_id = $1 and request_id = $2 and clock_kind = 'response'
       order by threshold_percent`,
      [session.sandboxId, accepted.request.id],
    );
    expect(eventsBeforeResponse.rows.map((event) => event.event_kind)).toEqual([
      "warning",
      "breach",
    ]);
    expect(eventsBeforeResponse.rows[0].occurred_at.toISOString()).toBe(
      new Date(acceptedAt.getTime() + 11.25 * 60_000).toISOString(),
    );
    expect(eventsBeforeResponse.rows[1].occurred_at.toISOString()).toBe(
      new Date(acceptedAt.getTime() + 15 * 60_000).toISOString(),
    );

    const alerts = await fixture.adminPool.query<{ count: string }>(
      `select count(*)
       from app.service_notification_outbox
       where sandbox_id = $1 and request_id = $2
         and event_key in ('sla-response-warning', 'sla-response-breach')`,
      [session.sandboxId, accepted.request.id],
    );
    expect(alerts.rows[0].count).toBe("4");

    await switchIdentity(session, "dispatch");
    const firstResponse = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${accepted.request.id}/first-response`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: accepted.request.stateVersion,
        channel: "portal_follow_up",
        summary: "已迟到联系客户并确认设备继续保持停用，超时事实需要保留。",
      },
    );
    expect(firstResponse.status).toBe(200);

    const detailResponse = await fetch(
      `${apiServer.baseUrl}/api/dispatch/service-requests/${accepted.request.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(detailResponse.status).toBe(200);
    await expect(detailResponse.json()).resolves.toMatchObject({
      sla: {
        response: {
          status: "breached",
          result: "breached",
          warning: {
            id: eventsBeforeResponse.rows[0].id,
            immutable: true,
          },
          breach: {
            id: eventsBeforeResponse.rows[1].id,
            immutable: true,
          },
        },
      },
    });

    await expect(
      fixture.adminPool.query(
        `update app.service_sla_events set detected_at = detected_at
         where id = $1`,
        [eventsBeforeResponse.rows[1].id],
      ),
    ).rejects.toThrow(/WEILU_SLA_EVENT_IMMUTABLE/);
    await expect(
      fixture.adminPool.query(
        `delete from app.service_sla_events where id = $1`,
        [eventsBeforeResponse.rows[1].id],
      ),
    ).rejects.toThrow(/WEILU_SLA_EVENT_IMMUTABLE/);
  });

  it("主管不能用追溯暂停抹去审批前已经越过的恢复超时", async () => {
    const session = await createSession();
    const acceptedAt = clock;
    const accepted = await createSafetyRequest(session);
    await switchIdentity(session, "dispatch");
    const proposedResponse = await jsonCommand(
      session,
      `/api/sla/service-requests/${accepted.request.id}/pauses`,
      {
        idempotencyKey: randomUUID(),
        expectedCycleNumber: 1,
        reasonCode: "customer_access_unavailable",
        evidence: "客户书面确认停车区持续封闭，当前无法安排人员进入设备现场。",
        startsAt: acceptedAt.toISOString(),
      },
    );
    expect(proposedResponse.status).toBe(201);
    const proposed = await proposedResponse.json();

    clock = new Date(acceptedAt.getTime() + 481 * 60_000);
    await switchIdentity(session, "supervisor");
    const approvedResponse = await jsonCommand(
      session,
      `/api/sla/pauses/${proposed.pause.id}/commands/approve`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: 1,
      },
    );
    expect(approvedResponse.status).toBe(409);
    await expect(approvedResponse.json()).resolves.toMatchObject({
      error: "sla_pause_changed",
    });

    const advanceResponse = await fetch(
      `${apiServer.baseUrl}/api/jobs/sla-events`,
      { method: "POST" },
    );
    expect(advanceResponse.status).toBe(200);
    const detailResponse = await fetch(
      `${apiServer.baseUrl}/api/sla/supervision`,
      { headers: { cookie: session.cookie } },
    );
    expect(detailResponse.status).toBe(200);
    const supervision = await detailResponse.json();
    const item = supervision.items.find(
      (candidate: { request: { id: string } }) =>
        candidate.request.id === accepted.request.id,
    );
    expect(item.sla.restoration).toMatchObject({
      status: "breached",
      breach: { immutable: true, thresholdPercent: 100 },
    });
    expect(item.sla.pauses).toEqual([
      expect.objectContaining({ id: proposed.pause.id, status: "pending" }),
    ]);
    clock = acceptedAt;
  });

  it("分钟任务先固化超时时，审批等待同一周期并在任务提交后拒绝", async () => {
    const session = await createSession();
    const acceptedAt = clock;
    const accepted = await createSafetyRequest(session);
    await switchIdentity(session, "dispatch");
    const proposedResponse = await jsonCommand(
      session,
      `/api/sla/service-requests/${accepted.request.id}/pauses`,
      {
        idempotencyKey: randomUUID(),
        expectedCycleNumber: 1,
        reasonCode: "customer_access_unavailable",
        evidence: "客户书面确认停车区持续封闭，当前无法安排人员进入设备现场。",
        startsAt: acceptedAt.toISOString(),
      },
    );
    expect(proposedResponse.status).toBe(201);
    const proposed = await proposedResponse.json();

    clock = new Date(acceptedAt.getTime() + 481 * 60_000);
    await switchIdentity(session, "supervisor");
    const cleanupClient = await fixture.cleanupPool.connect();
    let cleanupTransactionOpen = false;
    try {
      await cleanupClient.query("begin");
      cleanupTransactionOpen = true;
      const advanced = await cleanupClient.query<{ result: unknown }>(
        `select app.advance_service_sla_events(
           $1::timestamptz, 1000
         ) as result`,
        [clock.toISOString()],
      );
      expect(advanced.rows[0].result).toMatchObject({ breachesCreated: 2 });

      const approvalPromise = jsonCommand(
        session,
        `/api/sla/pauses/${proposed.pause.id}/commands/approve`,
        {
          idempotencyKey: randomUUID(),
          expectedVersion: 1,
        },
      );
      const approvalState = await Promise.race([
        approvalPromise.then(() => "settled" as const),
        new Promise<"waiting">((resolve) => {
          setTimeout(() => resolve("waiting"), 100);
        }),
      ]);
      expect(approvalState).toBe("waiting");

      await cleanupClient.query("commit");
      cleanupTransactionOpen = false;
      const approvalResponse = await approvalPromise;
      expect(approvalResponse.status).toBe(409);
      await expect(approvalResponse.json()).resolves.toMatchObject({
        error: "sla_pause_changed",
      });

      const breach = await fixture.adminPool.query(
        `select 1
         from app.service_sla_events event
         join app.service_sla_cycles cycle on cycle.id = event.cycle_id
         where event.sandbox_id = $1
           and cycle.request_id = $2
           and event.clock_kind = 'restoration'
           and event.event_kind = 'breach'`,
        [session.sandboxId, accepted.request.id],
      );
      expect(breach.rowCount).toBe(1);
    } finally {
      if (cleanupTransactionOpen) {
        await cleanupClient.query("rollback");
      }
      cleanupClient.release();
      clock = acceptedAt;
    }
  });

  it("审批先锁定周期时分钟任务跳过，提交后按已批准暂停重算", async () => {
    const session = await createSession();
    const acceptedAt = clock;
    const accepted = await createSafetyRequest(session);
    await switchIdentity(session, "dispatch");
    const proposedResponse = await jsonCommand(
      session,
      `/api/sla/service-requests/${accepted.request.id}/pauses`,
      {
        idempotencyKey: randomUUID(),
        expectedCycleNumber: 1,
        reasonCode: "customer_access_unavailable",
        evidence: "客户书面确认停车区持续封闭，当前无法安排人员进入设备现场。",
        startsAt: acceptedAt.toISOString(),
      },
    );
    expect(proposedResponse.status).toBe(201);
    const proposed = await proposedResponse.json();

    clock = new Date(acceptedAt.getTime() + 479 * 60_000);
    await switchIdentity(session, "supervisor");
    const sessionRow = await fixture.adminPool.query<{ token_hash: string }>(
      `select token_hash
       from app.sandbox_sessions
       where sandbox_id = $1`,
      [session.sandboxId],
    );
    expect(sessionRow.rowCount).toBe(1);

    const appClient = await fixture.appPool.connect();
    let appTransactionOpen = false;
    try {
      await appClient.query("begin");
      appTransactionOpen = true;
      const approved = await appClient.query<{
        error_code: string | null;
        result_snapshot: { pause: { status: string } };
      }>(
        `select * from app.decide_service_sla_pause(
           $1::uuid, $2::text, $3::integer, $4::uuid, $5::uuid,
           $6::integer, $7::text, $8::text, $9::timestamptz
         )`,
        [
          session.sandboxId,
          sessionRow.rows[0].token_hash,
          session.identityRevision,
          randomUUID(),
          proposed.pause.id,
          1,
          "approve",
          null,
          clock.toISOString(),
        ],
      );
      expect(approved.rows[0]).toMatchObject({
        error_code: null,
        result_snapshot: { pause: { status: "approved" } },
      });

      const cleanupClient = await fixture.cleanupPool.connect();
      try {
        await cleanupClient.query("begin");
        await cleanupClient.query("set local statement_timeout = '1000ms'");
        clock = new Date(acceptedAt.getTime() + 481 * 60_000);
        await cleanupClient.query(
          `select app.advance_service_sla_events(
             $1::timestamptz, 1000
           )`,
          [clock.toISOString()],
        );
        await cleanupClient.query("commit");
      } catch (error) {
        await cleanupClient.query("rollback");
        throw error;
      } finally {
        cleanupClient.release();
      }

      const breachBeforeCommit = await fixture.adminPool.query(
        `select 1
         from app.service_sla_events event
         join app.service_sla_cycles cycle on cycle.id = event.cycle_id
         where event.sandbox_id = $1
           and cycle.request_id = $2
           and event.clock_kind = 'restoration'
           and event.event_kind = 'breach'`,
        [session.sandboxId, accepted.request.id],
      );
      expect(breachBeforeCommit.rowCount).toBe(0);

      await appClient.query("commit");
      appTransactionOpen = false;
      await fixture.cleanupPool.query(
        `select app.advance_service_sla_events(
           $1::timestamptz, 1000
         )`,
        [clock.toISOString()],
      );

      const breachAfterCommit = await fixture.adminPool.query(
        `select 1
         from app.service_sla_events event
         join app.service_sla_cycles cycle on cycle.id = event.cycle_id
         where event.sandbox_id = $1
           and cycle.request_id = $2
           and event.clock_kind = 'restoration'
           and event.event_kind = 'breach'`,
        [session.sandboxId, accepted.request.id],
      );
      expect(breachAfterCommit.rowCount).toBe(0);
    } finally {
      if (appTransactionOpen) {
        await appClient.query("rollback");
      }
      appClient.release();
      clock = acceptedAt;
    }
  });

  it("小批次会跳过已固化周期并在下一轮推进后续到期周期", async () => {
    await fixture.adminPool.query(
      `update app.service_sla_cycles
       set response_stopped_at = response_started_at,
           restoration_stopped_at = restoration_started_at
       where response_stopped_at is null
          or restoration_stopped_at is null`,
    );
    const session = await createSession();
    const acceptedAt = clock;
    const accepted = await createSafetyRequest(session);
    const inserted = await fixture.adminPool.query(
      `insert into app.service_sla_cycles (
         sandbox_id, request_id, cycle_number, entitlement_snapshot_id,
         response_target_minutes, restoration_target_minutes,
         applied_calendar_version, started_at, response_started_at,
         restoration_started_at, response_due_at, restoration_due_at
       )
       select sandbox_id, request_id, 2, entitlement_snapshot_id,
         response_target_minutes, restoration_target_minutes,
         applied_calendar_version, started_at, response_started_at,
         restoration_started_at, response_due_at, restoration_due_at
       from app.service_sla_cycles
       where sandbox_id = $1 and request_id = $2 and cycle_number = 1`,
      [session.sandboxId, accepted.request.id],
    );
    expect(inserted.rowCount).toBe(1);
    clock = new Date(acceptedAt.getTime() + 481 * 60_000);

    try {
      const firstRun = await fixture.cleanupPool.query<{ result: unknown }>(
        `select app.advance_service_sla_events(
           $1::timestamptz, 1
         ) as result`,
        [clock.toISOString()],
      );
      expect(firstRun.rows[0].result).toMatchObject({
        warningsCreated: 2,
        breachesCreated: 2,
      });
      const firstFacts = await fixture.adminPool.query<{
        cycle_number: number;
      }>(
        `select cycle.cycle_number
         from app.service_sla_events event
         join app.service_sla_cycles cycle on cycle.id = event.cycle_id
         where event.sandbox_id = $1
           and event.request_id = $2
           and event.clock_kind = 'restoration'
           and event.event_kind = 'breach'
         order by cycle.cycle_number`,
        [session.sandboxId, accepted.request.id],
      );
      expect(firstFacts.rows).toEqual([{ cycle_number: 1 }]);

      const secondRun = await fixture.cleanupPool.query<{ result: unknown }>(
        `select app.advance_service_sla_events(
           $1::timestamptz, 1
         ) as result`,
        [clock.toISOString()],
      );
      expect(secondRun.rows[0].result).toMatchObject({
        warningsCreated: 2,
        breachesCreated: 2,
      });
      const allFacts = await fixture.adminPool.query<{ cycle_number: number }>(
        `select cycle.cycle_number
         from app.service_sla_events event
         join app.service_sla_cycles cycle on cycle.id = event.cycle_id
         where event.sandbox_id = $1
           and event.request_id = $2
           and event.clock_kind = 'restoration'
           and event.event_kind = 'breach'
         order by cycle.cycle_number`,
        [session.sandboxId, accepted.request.id],
      );
      expect(allFacts.rows).toEqual([{ cycle_number: 1 }, { cycle_number: 2 }]);
    } finally {
      clock = acceptedAt;
    }
  });

  it("新 SLA 周期可独立审批暂停，不受旧周期超时事实阻断", async () => {
    const session = await createSession();
    const acceptedAt = clock;
    const accepted = await createSafetyRequest(session);
    clock = new Date(acceptedAt.getTime() + 16 * 60_000);
    const advanceResponse = await fetch(
      `${apiServer.baseUrl}/api/jobs/sla-events`,
      { method: "POST" },
    );
    expect(advanceResponse.status).toBe(200);

    const inserted = await fixture.adminPool.query<{ id: string }>(
      `insert into app.service_sla_cycles (
         sandbox_id, request_id, cycle_number, entitlement_snapshot_id,
         response_target_minutes, restoration_target_minutes,
         applied_calendar_version, started_at, response_started_at,
         restoration_started_at, response_due_at, restoration_due_at
       )
       select sandbox_id, request_id, 2, entitlement_snapshot_id,
         response_target_minutes, restoration_target_minutes,
         applied_calendar_version, $3::timestamptz, $3::timestamptz,
         $3::timestamptz,
         app.add_service_calendar_minutes(
           $3::timestamptz, response_target_minutes, applied_calendar_version
         ),
         app.add_service_calendar_minutes(
           $3::timestamptz, restoration_target_minutes, applied_calendar_version
         )
       from app.service_sla_cycles
       where sandbox_id = $1 and request_id = $2 and cycle_number = 1
       returning id`,
      [session.sandboxId, accepted.request.id, clock.toISOString()],
    );
    expect(inserted.rowCount).toBe(1);

    await switchIdentity(session, "dispatch");
    const proposedResponse = await jsonCommand(
      session,
      `/api/sla/service-requests/${accepted.request.id}/pauses`,
      {
        idempotencyKey: randomUUID(),
        expectedCycleNumber: 2,
        reasonCode: "external_power_outage",
        evidence: "供电公司工单确认当前片区外部供电中断，设备无法恢复运行。",
        startsAt: clock.toISOString(),
      },
    );
    expect(proposedResponse.status).toBe(201);
    const proposed = await proposedResponse.json();

    await switchIdentity(session, "supervisor");
    const approvedResponse = await jsonCommand(
      session,
      `/api/sla/pauses/${proposed.pause.id}/commands/approve`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: 1,
      },
    );
    expect(approvedResponse.status).toBe(200);
    await expect(approvedResponse.json()).resolves.toMatchObject({
      pause: { cycleNumber: 2, status: "approved" },
    });
    clock = acceptedAt;
  });

  it("主管队列只统计当前请求，并把预警风险排在正常截止之前", async () => {
    const session = await createSession();
    const historicalAt = clock;
    const historical = await createSafetyRequest(session);
    clock = new Date(historicalAt.getTime() + 16 * 60_000);
    const historicalAdvance = await fetch(
      `${apiServer.baseUrl}/api/jobs/sla-events`,
      { method: "POST" },
    );
    expect(historicalAdvance.status).toBe(200);
    await fixture.adminPool.query(
      `update app.service_requests set status = 'resolved'
       where sandbox_id = $1 and id = $2`,
      [session.sandboxId, historical.request.id],
    );

    const normal = await createUnavailableRequest(session);
    const warningAt = clock;
    const warning = await createSafetyRequest(session);
    clock = new Date(warningAt.getTime() + 12 * 60_000);
    const warningAdvance = await fetch(
      `${apiServer.baseUrl}/api/jobs/sla-events`,
      { method: "POST" },
    );
    expect(warningAdvance.status).toBe(200);

    await switchIdentity(session, "supervisor");
    const response = await fetch(`${apiServer.baseUrl}/api/sla/supervision`, {
      headers: { cookie: session.cookie },
    });
    expect(response.status).toBe(200);
    const supervision = await response.json();
    expect(
      supervision.items.map(
        (item: { request: { id: string } }) => item.request.id,
      ),
    ).toEqual([warning.request.id, normal.request.id]);
    expect(supervision.counts).toMatchObject({ warnings: 1, breaches: 0 });
    clock = historicalAt;
  });

  it("主管拒绝暂停时记录理由且恢复时钟不扣除待审批区间", async () => {
    const session = await createSession();
    const accepted = await createUnavailableRequest(session);
    await switchIdentity(session, "dispatch");
    const proposedResponse = await jsonCommand(
      session,
      `/api/sla/service-requests/${accepted.request.id}/pauses`,
      {
        idempotencyKey: randomUUID(),
        expectedCycleNumber: 1,
        reasonCode: "external_power_outage",
        evidence: "供电公司告知该片区停电，但尚未提供正式停电工单编号。",
        startsAt: clock.toISOString(),
      },
    );
    expect(proposedResponse.status).toBe(201);
    const proposed = await proposedResponse.json();

    await switchIdentity(session, "supervisor");
    const rejectedResponse = await jsonCommand(
      session,
      `/api/sla/pauses/${proposed.pause.id}/commands/reject`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: 1,
        rejectionReason:
          "缺少可核验的停电工单或供电方通知，请补齐证据后重新申请。",
      },
    );
    expect(rejectedResponse.status).toBe(200);
    await expect(rejectedResponse.json()).resolves.toMatchObject({
      pause: {
        stateVersion: 2,
        status: "rejected",
        rejectionReason:
          "缺少可核验的停电工单或供电方通知，请补齐证据后重新申请。",
      },
    });

    clock = new Date(clock.getTime() + 30 * 60_000);
    await switchIdentity(session, "customer_admin");
    const detailResponse = await fetch(
      `${apiServer.baseUrl}/api/service-requests/${accepted.request.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(detailResponse.status).toBe(200);
    await expect(detailResponse.json()).resolves.toMatchObject({
      sla: {
        pauses: [expect.objectContaining({ status: "rejected" })],
        restoration: {
          elapsedMinutes: 30,
          pausedMinutes: 0,
          status: "on_track",
        },
      },
    });
  });

  it("获批暂停顺延真实恢复截止，静态截止之后恢复仍按动态时钟记为达标", async () => {
    const session = await createSession();
    const acceptedAt = clock;
    const accepted = await createUnavailableRequest(session);
    await switchIdentity(session, "dispatch");
    const firstResponse = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${accepted.request.id}/first-response`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: accepted.request.stateVersion,
        channel: "portal_follow_up",
        summary: "已联系客户确认没有安全危险，先进行远程诊断。",
      },
    );
    expect(firstResponse.status).toBe(200);
    const responded = await firstResponse.json();
    const triageResponse = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${accepted.request.id}/triage`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: responded.request.stateVersion,
        severity: responded.request.severity,
        priority: responded.request.priority,
        severityOverrideReason: null,
        priorityOverrideReason: null,
        decision: { kind: "remote" },
      },
    );
    expect(triageResponse.status).toBe(200);
    const triaged = await triageResponse.json();

    const proposedResponse = await jsonCommand(
      session,
      `/api/sla/service-requests/${accepted.request.id}/pauses`,
      {
        idempotencyKey: randomUUID(),
        expectedCycleNumber: 1,
        reasonCode: "customer_access_unavailable",
        evidence: "客户确认停车区暂时封闭一小时，期间无法按远程步骤接触设备。",
        startsAt: acceptedAt.toISOString(),
      },
    );
    expect(proposedResponse.status).toBe(201);
    const proposed = await proposedResponse.json();
    await switchIdentity(session, "supervisor");
    const approvedResponse = await jsonCommand(
      session,
      `/api/sla/pauses/${proposed.pause.id}/commands/approve`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: 1,
      },
    );
    expect(approvedResponse.status).toBe(200);

    clock = new Date(acceptedAt.getTime() + 60 * 60_000);
    await switchIdentity(session, "dispatch");
    const endedResponse = await jsonCommand(
      session,
      `/api/sla/pauses/${proposed.pause.id}/commands/end`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: 2,
      },
    );
    expect(endedResponse.status).toBe(200);

    clock = new Date(acceptedAt.getTime() + 8.5 * 60 * 60_000);
    await switchIdentity(session, "engineer");
    const recordResponse = await jsonCommand(
      session,
      `/api/engineer/service-requests/${accepted.request.id}/remote-records`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: triaged.request.stateVersion,
        customerSymptoms: "客户反馈设备无法开始充电，但没有焦味或异常发热。",
        guidanceSteps: [
          {
            instruction: "重新插紧充电枪并观察设备指示灯一分钟。",
            visibility: "customer_visible",
          },
          {
            instruction: "核对远程日志，确认没有需要现场测试的安全征兆。",
            visibility: "internal",
          },
        ],
        customerFeedback: "客户完成操作后连续试充十五分钟，功能恢复。",
        durationMinutes: 18,
        correctionOfRecordId: null,
        correctionReason: null,
      },
    );
    expect(recordResponse.status).toBe(201);
    const recorded = await recordResponse.json();
    const record = recorded.remoteServiceRecords[0];

    await switchIdentity(session, "customer_operator");
    const confirmationResponse = await jsonCommand(
      session,
      `/api/service-requests/${accepted.request.id}/remote-resolution-confirmation`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: recorded.request.stateVersion,
        remoteRecordId: record.id,
        expectedRecordVersion: record.version,
      },
    );
    expect(confirmationResponse.status).toBe(200);
    await expect(confirmationResponse.json()).resolves.toMatchObject({
      request: { status: "resolved" },
      sla: {
        restorationStoppedAt: clock.toISOString(),
        restorationResult: "met",
      },
    });

    const detailResponse = await fetch(
      `${apiServer.baseUrl}/api/service-requests/${accepted.request.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(detailResponse.status).toBe(200);
    const detail = await detailResponse.json();
    expect(new Date(detail.sla.restoration.dueAt).getTime()).toBeGreaterThan(
      new Date(detail.sla.restorationDueAt).getTime(),
    );
    expect(detail.sla.restoration).toMatchObject({
      elapsedMinutes: 450,
      pausedMinutes: 60,
      status: "met",
      result: "met",
      breach: null,
    });
  });
});
