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
