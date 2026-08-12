import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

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

const tinyPngBase64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

describe("服务访问排期与转派 HTTP 接口", () => {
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

  beforeEach(() => {
    clock = new Date("2026-08-11T02:30:00.000Z");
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
    identityKey: "customer_admin" | "dispatch" | "engineer" | "supervisor",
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

  function physicalIsolationPayload(expectedVersion: number) {
    return {
      idempotencyKey: randomUUID(),
      expectedVersion,
      checklist: {
        siteSafetyConfirmed: true,
        inputPowerDisconnected: true,
        lockedAndTagged: true,
        isolationVerified: true,
      },
      method: "upstream_breaker_loto",
      methodDetail: "配电柜上游交流断路器已断开、上锁并挂牌。",
      attachments: [
        {
          name: "upstream-breaker-off.png",
          mediaType: "image/png",
          sizeBytes: Buffer.from(tinyPngBase64, "base64").byteLength,
          contentBase64: tinyPngBase64,
        },
      ],
      correctionOfRecordId: null,
      correctionReason: null,
    };
  }

  async function createAcceptedSafetyWorkOrder(session: SandboxSession) {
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
    expect(device).toBeDefined();

    const requestResponse = await jsonCommand(
      session,
      "/api/service-requests",
      {
        idempotencyKey: randomUUID(),
        deviceId: device.id,
        symptoms: ["burning_smell", "charging_stopped"],
        description: "充电中闻到明显焦味，随后停止充电，已停止操作设备。",
        attachments: [],
      },
    );
    expect(requestResponse.status).toBe(201);
    const created = await requestResponse.json();

    await switchIdentity(session, "dispatch");
    const candidatesResponse = await fetch(
      `${apiServer.baseUrl}/api/dispatch/work-orders/${created.workOrder.id}/candidates`,
      { headers: { cookie: session.cookie } },
    );
    expect(candidatesResponse.status).toBe(200);
    const candidates = await candidatesResponse.json();
    const chenChuan = candidates.candidates.find(
      (candidate: { displayName: string }) => candidate.displayName === "陈川",
    );
    expect(chenChuan).toMatchObject({ eligible: true });

    const invitationResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${created.workOrder.id}/invitations`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: candidates.workOrder.stateVersion,
        candidateId: chenChuan.id,
      },
    );
    expect(invitationResponse.status).toBe(201);
    const invitation = await invitationResponse.json();

    await switchIdentity(session, "engineer");
    const acceptanceResponse = await jsonCommand(
      session,
      `/api/engineer/dispatch-invitations/${invitation.invitation.id}/accept`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: invitation.invitation.stateVersion,
      },
    );
    expect(acceptanceResponse.status).toBe(200);
    return {
      ...(await acceptanceResponse.json()),
      requestId: created.request.id as string,
    };
  }

  async function createAcceptedStandardWorkOrder(session: SandboxSession) {
    await switchIdentity(session, "customer_admin");
    const workspaceResponse = await fetch(
      `${apiServer.baseUrl}/api/service-requests`,
      { headers: { cookie: session.cookie } },
    );
    expect(workspaceResponse.status).toBe(200);
    const workspace = await workspaceResponse.json();
    const device = workspace.devices.find(
      (candidate: { ordinal: number }) => candidate.ordinal === 1,
    );
    expect(device).toBeDefined();
    const requestResponse = await jsonCommand(
      session,
      "/api/service-requests",
      {
        idempotencyKey: randomUUID(),
        deviceId: device.id,
        symptoms: ["intermittent_charging"],
        description: "充电过程偶发中断，未观察到焦味、烟雾或异常发热。",
        attachments: [],
      },
    );
    expect(requestResponse.status).toBe(201);
    const created = await requestResponse.json();

    await switchIdentity(session, "dispatch");
    const firstResponse = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${created.request.id}/first-response`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: created.request.stateVersion,
        channel: "portal_follow_up",
        summary: "已回访客户，确认当前没有安全危险，需安排现场复测。",
      },
    );
    expect(firstResponse.status).toBe(200);
    const responded = await firstResponse.json();
    const triageResponse = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${created.request.id}/triage`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: responded.request.stateVersion,
        severity: responded.request.severity,
        priority: responded.request.priority,
        severityOverrideReason: null,
        priorityOverrideReason: null,
        decision: { kind: "onsite" },
      },
    );
    expect(triageResponse.status).toBe(200);
    const triaged = await triageResponse.json();

    const candidatesResponse = await fetch(
      `${apiServer.baseUrl}/api/dispatch/work-orders/${triaged.workOrder.id}/candidates`,
      { headers: { cookie: session.cookie } },
    );
    expect(candidatesResponse.status).toBe(200);
    const candidates = await candidatesResponse.json();
    const chenChuan = candidates.candidates.find(
      (candidate: { displayName: string }) => candidate.displayName === "陈川",
    );
    expect(chenChuan).toMatchObject({ eligible: true });
    const invitationResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${triaged.workOrder.id}/invitations`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: candidates.workOrder.stateVersion,
        candidateId: chenChuan.id,
      },
    );
    expect(invitationResponse.status).toBe(201);
    const invitation = await invitationResponse.json();
    await switchIdentity(session, "engineer");
    const acceptanceResponse = await jsonCommand(
      session,
      `/api/engineer/dispatch-invitations/${invitation.invitation.id}/accept`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: invitation.invitation.stateVersion,
      },
    );
    expect(acceptanceResponse.status).toBe(200);
    return {
      ...(await acceptanceResponse.json()),
      requestId: created.request.id as string,
    };
  }

  it("调度为当前负责工程师安排首次服务访问，并让工程师读取自己的当前访问", async () => {
    const session = await createSession();
    const accepted = await createAcceptedSafetyWorkOrder(session);

    await switchIdentity(session, "dispatch");
    const scheduledResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/visits`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: accepted.workOrder.stateVersion,
        startsAt: "2026-08-12T02:00:00.000Z",
        endsAt: "2026-08-12T04:00:00.000Z",
        customerWindowStartsAt: "2026-08-12T01:00:00.000Z",
        customerWindowEndsAt: "2026-08-12T05:00:00.000Z",
        purpose: "安全检查、物理隔离与电气测试",
      },
    );

    expect(scheduledResponse.status).toBe(201);
    const scheduled = await scheduledResponse.json();
    expect(scheduled).toMatchObject({
      visit: {
        status: "scheduled",
        purpose: "安全检查、物理隔离与电气测试",
        engineer: { displayName: "陈川" },
      },
      workOrder: {
        status: "scheduled",
        currentResponsibility: { engineer: { displayName: "陈川" } },
      },
    });

    await switchIdentity(session, "engineer");
    const currentResponse = await fetch(
      `${apiServer.baseUrl}/api/engineer/service-visits/current`,
      { headers: { cookie: session.cookie } },
    );

    expect(currentResponse.status).toBe(200);
    await expect(currentResponse.json()).resolves.toMatchObject({
      currentVisit: {
        id: scheduled.visit.id,
        workOrder: { id: accepted.workOrder.id },
        purpose: "安全检查、物理隔离与电气测试",
      },
      existingVisits: [],
    });
  });

  it("拒绝跨越上海自然日的服务访问，不能绕过工程师工作时段", async () => {
    const session = await createSession();
    const accepted = await createAcceptedStandardWorkOrder(session);

    await switchIdentity(session, "dispatch");
    const response = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/visits`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: accepted.workOrder.stateVersion,
        startsAt: "2026-08-14T11:00:00.000Z",
        endsAt: "2026-08-17T02:00:00.000Z",
        customerWindowStartsAt: "2026-08-14T10:00:00.000Z",
        customerWindowEndsAt: "2026-08-17T03:00:00.000Z",
        purpose: "跨自然日的服务访问必须被工作时段边界拒绝",
      },
    );

    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({
      error: "invalid_service_visit",
    });
  });

  it("拒绝工作时段外、不可用例外和外部冲突中的服务访问", async () => {
    const session = await createSession();
    const accepted = await createAcceptedStandardWorkOrder(session);

    await switchIdentity(session, "dispatch");
    const outsideWorkday = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/visits`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: accepted.workOrder.stateVersion,
        startsAt: "2026-08-11T23:00:00.000Z",
        endsAt: "2026-08-12T01:00:00.000Z",
        customerWindowStartsAt: "2026-08-11T22:00:00.000Z",
        customerWindowEndsAt: "2026-08-12T02:00:00.000Z",
        purpose: "工作时段开始前的服务访问必须被拒绝",
      },
    );
    expect(outsideWorkday.status).toBe(422);

    const responsibility = await fixture.adminPool.query<{
      candidate_id: string;
    }>(
      `select candidate_id
       from app.current_work_order_responsibilities
       where sandbox_id = $1 and work_order_id = $2 and ended_at is null`,
      [session.sandboxId, accepted.workOrder.id],
    );
    const candidateId = responsibility.rows[0]?.candidate_id;
    expect(candidateId).toBeDefined();

    await fixture.adminPool.query(
      `insert into app.dispatch_engineer_unavailability_exceptions (
         sandbox_id, candidate_id, starts_at, ends_at, reason
       ) values ($1, $2, $3, $4, $5)`,
      [
        session.sandboxId,
        candidateId,
        "2026-08-12T02:00:00.000Z",
        "2026-08-12T04:00:00.000Z",
        "已登记的不可用例外应阻止服务访问。",
      ],
    );
    const unavailable = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/visits`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: accepted.workOrder.stateVersion,
        startsAt: "2026-08-12T02:00:00.000Z",
        endsAt: "2026-08-12T04:00:00.000Z",
        customerWindowStartsAt: "2026-08-12T01:00:00.000Z",
        customerWindowEndsAt: "2026-08-12T05:00:00.000Z",
        purpose: "不可用例外重叠时必须拒绝服务访问",
      },
    );
    expect(unavailable.status).toBe(422);

    await fixture.adminPool.query(
      `insert into app.dispatch_engineer_visit_conflicts (
         sandbox_id, candidate_id, starts_at, ends_at, purpose
       ) values ($1, $2, $3, $4, $5)`,
      [
        session.sandboxId,
        candidateId,
        "2026-08-12T05:00:00.000Z",
        "2026-08-12T07:00:00.000Z",
        "外部现场访问冲突",
      ],
    );
    const conflict = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/visits`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: accepted.workOrder.stateVersion,
        startsAt: "2026-08-12T05:00:00.000Z",
        endsAt: "2026-08-12T07:00:00.000Z",
        customerWindowStartsAt: "2026-08-12T04:00:00.000Z",
        customerWindowEndsAt: "2026-08-12T08:00:00.000Z",
        purpose: "外部现场冲突时必须拒绝服务访问",
      },
    );
    expect(conflict.status).toBe(422);
  });

  it("调度工作台分别返回工单摘要与事实详情，保留访问、派工和转派历史", async () => {
    const session = await createSession();
    const accepted = await createAcceptedSafetyWorkOrder(session);

    await switchIdentity(session, "dispatch");
    const scheduledResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/visits`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: accepted.workOrder.stateVersion,
        startsAt: "2026-08-12T02:00:00.000Z",
        endsAt: "2026-08-12T04:00:00.000Z",
        customerWindowStartsAt: "2026-08-12T01:00:00.000Z",
        customerWindowEndsAt: "2026-08-12T05:00:00.000Z",
        purpose: "安全检查、物理隔离与电气测试",
      },
    );
    expect(scheduledResponse.status).toBe(201);
    const scheduled = await scheduledResponse.json();

    const listResponse = await fetch(
      `${apiServer.baseUrl}/api/dispatch/work-orders`,
      {
        headers: { cookie: session.cookie },
      },
    );
    expect(listResponse.status).toBe(200);
    const list = await listResponse.json();
    expect(list.workOrders).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: accepted.workOrder.id,
          status: "scheduled",
          currentResponsibility: expect.objectContaining({
            engineer: expect.objectContaining({ displayName: "陈川" }),
          }),
          nextVisit: expect.objectContaining({
            id: scheduled.visit.id,
            status: "scheduled",
          }),
          fulfillment: {
            result: null,
            customerConfirmation: null,
          },
        }),
      ]),
    );

    const detailResponse = await fetch(
      `${apiServer.baseUrl}/api/dispatch/work-orders/${accepted.workOrder.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(detailResponse.status).toBe(200);
    await expect(detailResponse.json()).resolves.toMatchObject({
      workOrder: expect.objectContaining({
        id: accepted.workOrder.id,
        visitCount: 1,
      }),
      visits: [expect.objectContaining({ id: scheduled.visit.id })],
      invitationHistory: [
        expect.objectContaining({
          status: "accepted",
          engineer: expect.objectContaining({ displayName: "陈川" }),
        }),
      ],
      transferHistory: [],
      fulfillment: expect.objectContaining({
        result: null,
        customerConfirmation: null,
      }),
      sla: expect.objectContaining({ responseDueAt: expect.any(String) }),
      timeline: expect.arrayContaining([
        expect.objectContaining({ eventKey: "service-visit-scheduled" }),
      ]),
    });
  });

  it("只有当前负责工程师能通过到场与离场命令推进服务访问", async () => {
    const session = await createSession();
    const accepted = await createAcceptedSafetyWorkOrder(session);

    await switchIdentity(session, "dispatch");
    const scheduledResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/visits`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: accepted.workOrder.stateVersion,
        startsAt: "2026-08-12T02:00:00.000Z",
        endsAt: "2026-08-12T04:00:00.000Z",
        customerWindowStartsAt: "2026-08-12T01:00:00.000Z",
        customerWindowEndsAt: "2026-08-12T05:00:00.000Z",
        purpose: "安全检查、物理隔离与电气测试",
      },
    );
    expect(scheduledResponse.status).toBe(201);
    const scheduled = await scheduledResponse.json();

    const dispatchArrival = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/arrive`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: scheduled.visit.stateVersion,
      },
    );
    expect(dispatchArrival.status).toBe(403);

    await switchIdentity(session, "engineer");
    const arrivalResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/arrive`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: scheduled.visit.stateVersion,
      },
    );
    expect(arrivalResponse.status).toBe(200);
    const arrived = await arrivalResponse.json();
    expect(arrived).toMatchObject({
      visit: {
        id: scheduled.visit.id,
        status: "in_service",
        arrivedAt: clock.toISOString(),
      },
      workOrder: { id: accepted.workOrder.id, status: "in_service" },
    });

    const isolationResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/physical-isolations`,
      physicalIsolationPayload(arrived.visit.stateVersion),
    );
    expect(isolationResponse.status).toBe(201);
    const isolation = await isolationResponse.json();

    clock = new Date("2026-08-11T03:15:00.000Z");
    const departureResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/depart`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: isolation.visit.stateVersion,
      },
    );
    expect(departureResponse.status).toBe(200);
    await expect(departureResponse.json()).resolves.toMatchObject({
      visit: {
        id: scheduled.visit.id,
        status: "completed",
        departedAt: clock.toISOString(),
        actualServiceMinutes: 45,
      },
      workOrder: { id: accepted.workOrder.id, status: "suspended" },
    });
  });

  it("工程师只能申请转派，申请本身不指定继任者或暂停 SLA", async () => {
    const session = await createSession();
    const accepted = await createAcceptedSafetyWorkOrder(session);

    await switchIdentity(session, "dispatch");
    const scheduledResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/visits`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: accepted.workOrder.stateVersion,
        startsAt: "2026-08-12T02:00:00.000Z",
        endsAt: "2026-08-12T04:00:00.000Z",
        customerWindowStartsAt: "2026-08-12T01:00:00.000Z",
        customerWindowEndsAt: "2026-08-12T05:00:00.000Z",
        purpose: "安全检查、物理隔离与电气测试",
      },
    );
    expect(scheduledResponse.status).toBe(201);
    const scheduled = await scheduledResponse.json();

    await switchIdentity(session, "engineer");
    const requestResponse = await jsonCommand(
      session,
      `/api/engineer/work-orders/${accepted.workOrder.id}/transfer-requests`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: scheduled.workOrder.stateVersion,
        reason: "当前安全访问需要由主管协调后续现场责任。",
      },
    );

    expect(requestResponse.status).toBe(201);
    await expect(requestResponse.json()).resolves.toMatchObject({
      transferRequest: {
        status: "pending",
        reason: "当前安全访问需要由主管协调后续现场责任。",
        requestedBy: { displayName: "陈川" },
      },
      workOrder: {
        id: accepted.workOrder.id,
        status: "scheduled",
      },
    });
  });

  it("安全场景阻止调度转派，仅主管能结束旧责任并回到邀请流程而不中断 SLA", async () => {
    const session = await createSession();
    const accepted = await createAcceptedSafetyWorkOrder(session);

    await switchIdentity(session, "dispatch");
    const scheduledResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/visits`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: accepted.workOrder.stateVersion,
        startsAt: "2026-08-12T02:00:00.000Z",
        endsAt: "2026-08-12T04:00:00.000Z",
        customerWindowStartsAt: "2026-08-12T01:00:00.000Z",
        customerWindowEndsAt: "2026-08-12T05:00:00.000Z",
        purpose: "安全检查、物理隔离与电气测试",
      },
    );
    expect(scheduledResponse.status).toBe(201);
    const scheduled = await scheduledResponse.json();
    const slaBefore = await fixture.adminPool.query<{
      count: string;
      restoration_stopped_at: string | null;
    }>(
      `select count(*) as count, max(restoration_stopped_at)::text as restoration_stopped_at
       from app.service_sla_cycles
       where sandbox_id = $1 and request_id = $2`,
      [session.sandboxId, accepted.requestId],
    );

    const dispatchTransfer = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/transfer`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: scheduled.workOrder.stateVersion,
        reason: "安全危险需要主管介入并重新安排后续现场责任。",
      },
    );
    expect(dispatchTransfer.status).toBe(403);

    await switchIdentity(session, "supervisor");
    const supervisorTransfer = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/transfer`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: scheduled.workOrder.stateVersion,
        reason: "安全危险需要主管介入并重新安排后续现场责任。",
      },
    );
    expect(supervisorTransfer.status).toBe(200);
    const transferred = await supervisorTransfer.json();
    expect(transferred).toMatchObject({
      transfer: {
        authority: "supervisor",
        previousEngineer: { displayName: "陈川" },
      },
      workOrder: {
        id: accepted.workOrder.id,
        status: "pending_dispatch",
        currentResponsibility: null,
      },
    });

    const reassignedVisit = await fixture.adminPool.query<{
      state_version: number;
    }>(
      `select state_version from app.service_visits
       where sandbox_id = $1 and id = $2`,
      [session.sandboxId, scheduled.visit.id],
    );
    const reassignedVisitVersion = reassignedVisit.rows[0]?.state_version;
    if (reassignedVisitVersion === undefined) {
      throw new Error("转派后未找到原服务访问的版本");
    }

    await switchIdentity(session, "engineer");
    const oldEngineerArrival = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/arrive`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: reassignedVisitVersion,
      },
    );
    expect(oldEngineerArrival.status).toBe(403);

    const transferFacts = await fixture.adminPool.query<{
      ended_responsibilities: string;
      reassigned_visits: string;
    }>(
      `select
         (select count(*) from app.current_work_order_responsibilities
          where sandbox_id = $1 and work_order_id = $2 and ended_at is not null)
           as ended_responsibilities,
         (select count(*) from app.service_visits
          where sandbox_id = $1 and work_order_id = $2 and status = 'reassigned')
           as reassigned_visits`,
      [session.sandboxId, accepted.workOrder.id],
    );
    expect(transferFacts.rows).toEqual([
      { ended_responsibilities: "1", reassigned_visits: "1" },
    ]);

    const slaAfter = await fixture.adminPool.query<{
      count: string;
      restoration_stopped_at: string | null;
    }>(
      `select count(*) as count, max(restoration_stopped_at)::text as restoration_stopped_at
       from app.service_sla_cycles
       where sandbox_id = $1 and request_id = $2`,
      [session.sandboxId, accepted.requestId],
    );
    expect(slaAfter.rows).toEqual(slaBefore.rows);

    await switchIdentity(session, "dispatch");
    const candidatesResponse = await fetch(
      `${apiServer.baseUrl}/api/dispatch/work-orders/${accepted.workOrder.id}/candidates`,
      { headers: { cookie: session.cookie } },
    );
    expect(candidatesResponse.status).toBe(200);
    const candidates = await candidatesResponse.json();
    const chenChuan = candidates.candidates.find(
      (candidate: { displayName: string }) => candidate.displayName === "陈川",
    );
    expect(chenChuan).toMatchObject({ eligible: true });
    const reInvitation = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/invitations`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: candidates.workOrder.stateVersion,
        candidateId: chenChuan.id,
      },
    );
    expect(reInvitation.status).toBe(201);
  });

  it("非安全现场在到场前允许调度转派，且不创建新的工单或履约周期", async () => {
    const session = await createSession();
    const accepted = await createAcceptedStandardWorkOrder(session);

    await switchIdentity(session, "dispatch");
    const scheduledResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/visits`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: accepted.workOrder.stateVersion,
        startsAt: "2026-08-12T02:00:00.000Z",
        endsAt: "2026-08-12T04:00:00.000Z",
        customerWindowStartsAt: "2026-08-12T01:00:00.000Z",
        customerWindowEndsAt: "2026-08-12T05:00:00.000Z",
        purpose: "现场诊断、连接器检查与充电功能复测",
      },
    );
    expect(scheduledResponse.status).toBe(201);
    const scheduled = await scheduledResponse.json();
    const before = await fixture.adminPool.query<{
      work_orders: string;
      sla_cycles: string;
    }>(
      `select
         (select count(*) from app.service_work_orders
          where sandbox_id = $1 and request_id = $2) as work_orders,
         (select count(*) from app.service_sla_cycles
          where sandbox_id = $1 and request_id = $2) as sla_cycles`,
      [session.sandboxId, accepted.requestId],
    );

    const transferResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/transfer`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: scheduled.workOrder.stateVersion,
        reason: "预约尚未开始，原工程师临时不可用，需要重新邀请合格工程师。",
      },
    );
    expect(transferResponse.status).toBe(200);
    await expect(transferResponse.json()).resolves.toMatchObject({
      transfer: {
        authority: "dispatch",
        startedAtTransfer: false,
        safetyScenario: false,
      },
      workOrder: {
        id: accepted.workOrder.id,
        status: "pending_dispatch",
        currentResponsibility: null,
      },
    });
    const after = await fixture.adminPool.query<{
      work_orders: string;
      sla_cycles: string;
    }>(
      `select
         (select count(*) from app.service_work_orders
          where sandbox_id = $1 and request_id = $2) as work_orders,
         (select count(*) from app.service_sla_cycles
          where sandbox_id = $1 and request_id = $2) as sla_cycles`,
      [session.sandboxId, accepted.requestId],
    );
    expect(after.rows).toEqual(before.rows);
  });

  it("非安全现场开始后，调度不能转派而主管可以受控结束旧责任", async () => {
    const session = await createSession();
    const accepted = await createAcceptedStandardWorkOrder(session);

    await switchIdentity(session, "dispatch");
    const scheduledResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/visits`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: accepted.workOrder.stateVersion,
        startsAt: "2026-08-12T02:00:00.000Z",
        endsAt: "2026-08-12T04:00:00.000Z",
        customerWindowStartsAt: "2026-08-12T01:00:00.000Z",
        customerWindowEndsAt: "2026-08-12T05:00:00.000Z",
        purpose: "现场诊断、连接器检查与充电功能复测",
      },
    );
    expect(scheduledResponse.status).toBe(201);
    const scheduled = await scheduledResponse.json();

    await switchIdentity(session, "engineer");
    const arrivalResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/arrive`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: scheduled.visit.stateVersion,
      },
    );
    expect(arrivalResponse.status).toBe(200);
    const arrived = await arrivalResponse.json();

    await switchIdentity(session, "dispatch");
    const dispatchTransfer = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/transfer`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: arrived.workOrder.stateVersion,
        reason: "工程师已经到场，必须由主管处理后续现场责任。",
      },
    );
    expect(dispatchTransfer.status).toBe(403);

    await switchIdentity(session, "supervisor");
    const supervisorTransfer = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/transfer`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: arrived.workOrder.stateVersion,
        reason: "工程师已经到场，主管受控结束旧责任并重新派工。",
      },
    );
    expect(supervisorTransfer.status).toBe(200);
    await expect(supervisorTransfer.json()).resolves.toMatchObject({
      transfer: {
        authority: "supervisor",
        startedAtTransfer: true,
        safetyScenario: false,
      },
      workOrder: {
        status: "pending_dispatch",
        currentResponsibility: null,
      },
    });
  });

  it("拒绝重叠访问和陈旧版本，并在并发命令后保留一张工单的多次访问历史", async () => {
    const session = await createSession();
    const accepted = await createAcceptedSafetyWorkOrder(session);

    await switchIdentity(session, "dispatch");
    const firstResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/visits`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: accepted.workOrder.stateVersion,
        startsAt: "2026-08-12T02:00:00.000Z",
        endsAt: "2026-08-12T04:00:00.000Z",
        customerWindowStartsAt: "2026-08-12T01:00:00.000Z",
        customerWindowEndsAt: "2026-08-12T05:00:00.000Z",
        purpose: "首次安全检查、物理隔离与电气测试",
      },
    );
    expect(firstResponse.status).toBe(201);
    const first = await firstResponse.json();

    const overlapResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/visits`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: first.workOrder.stateVersion,
        startsAt: "2026-08-12T03:00:00.000Z",
        endsAt: "2026-08-12T05:00:00.000Z",
        customerWindowStartsAt: "2026-08-12T02:00:00.000Z",
        customerWindowEndsAt: "2026-08-12T06:00:00.000Z",
        purpose: "与首次访问重叠的排期，必须被拒绝",
      },
    );
    expect(overlapResponse.status).toBe(422);

    const staleResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/visits`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: accepted.workOrder.stateVersion,
        startsAt: "2026-08-12T05:00:00.000Z",
        endsAt: "2026-08-12T06:00:00.000Z",
        customerWindowStartsAt: "2026-08-12T04:00:00.000Z",
        customerWindowEndsAt: "2026-08-12T07:00:00.000Z",
        purpose: "使用陈旧版本安排的复访，必须被拒绝",
      },
    );
    expect(staleResponse.status).toBe(409);

    const concurrent = await Promise.all([
      jsonCommand(
        session,
        `/api/dispatch/work-orders/${accepted.workOrder.id}/visits`,
        {
          idempotencyKey: randomUUID(),
          expectedVersion: first.workOrder.stateVersion,
          startsAt: "2026-08-12T05:00:00.000Z",
          endsAt: "2026-08-12T06:00:00.000Z",
          customerWindowStartsAt: "2026-08-12T04:00:00.000Z",
          customerWindowEndsAt: "2026-08-12T07:00:00.000Z",
          purpose: "并发提交的第一次复访排期",
        },
      ),
      jsonCommand(
        session,
        `/api/dispatch/work-orders/${accepted.workOrder.id}/visits`,
        {
          idempotencyKey: randomUUID(),
          expectedVersion: first.workOrder.stateVersion,
          startsAt: "2026-08-12T07:00:00.000Z",
          endsAt: "2026-08-12T08:00:00.000Z",
          customerWindowStartsAt: "2026-08-12T06:00:00.000Z",
          customerWindowEndsAt: "2026-08-12T09:00:00.000Z",
          purpose: "并发提交的第二次复访排期",
        },
      ),
    ]);
    expect(concurrent.map((response) => response.status).sort()).toEqual([
      201, 409,
    ]);

    await switchIdentity(session, "engineer");
    clock = new Date("2026-08-12T02:15:00.000Z");
    const arrivedResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${first.visit.id}/arrive`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: first.visit.stateVersion,
      },
    );
    expect(arrivedResponse.status).toBe(200);
    const arrived = await arrivedResponse.json();
    const isolationResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${first.visit.id}/physical-isolations`,
      physicalIsolationPayload(arrived.visit.stateVersion),
    );
    expect(isolationResponse.status).toBe(201);
    const isolation = await isolationResponse.json();
    clock = new Date("2026-08-12T03:00:00.000Z");
    const departedResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${first.visit.id}/depart`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: isolation.visit.stateVersion,
      },
    );
    expect(departedResponse.status).toBe(200);

    const currentResponse = await fetch(
      `${apiServer.baseUrl}/api/engineer/service-visits/current`,
      { headers: { cookie: session.cookie } },
    );
    expect(currentResponse.status).toBe(200);
    await expect(currentResponse.json()).resolves.toMatchObject({
      currentVisit: {
        workOrder: { id: accepted.workOrder.id },
        status: "scheduled",
      },
      existingVisits: [
        expect.objectContaining({ id: first.visit.id, status: "completed" }),
      ],
    });
  });
});
