import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createSandboxApi } from "@/src/server/sandbox/api";
import { noPrivateFilesCleaner } from "@/src/server/sandbox/cleanup";
import { startApiServer, type ApiServer } from "@/tests/support/api-server";
import {
  startPostgresFixture,
  type PostgresFixture,
} from "@/tests/support/postgres-fixture";

type IdentityKey =
  | "customer_admin"
  | "customer_operator"
  | "dispatch"
  | "engineer"
  | "supervisor"
  | "reviewer";

type SandboxSession = {
  cookie: string;
  csrfToken: string;
  identityRevision: number;
  sandboxId: string;
};

type CustomerPaidRequest = {
  requestId: string;
  decision: { id: string; stateVersion: number };
};

const tinyPngBase64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

describe("付费维修方案与独立质保复核 HTTP 接口", () => {
  let fixture: PostgresFixture;
  let apiServer: ApiServer;
  let clock = new Date("2026-08-12T02:30:00.000Z");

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
    clock = new Date("2026-08-12T02:30:00.000Z");
  });

  async function createSession(): Promise<SandboxSession> {
    const response = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: apiServer.baseUrl,
      },
      body: JSON.stringify({ mode: "quick", requestId: randomUUID() }),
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
    identityKey: IdentityKey,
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

  async function extendSandboxSession(
    session: SandboxSession,
    expiresAt: string,
  ) {
    await fixture.adminPool.query(
      `update app.demo_sandboxes
       set created_at = $2::timestamptz - interval '24 hours', expires_at = $2
       where id = $1`,
      [session.sandboxId, expiresAt],
    );
    await fixture.adminPool.query(
      `update app.sandbox_sessions
       set created_at = $2::timestamptz - interval '24 hours', expires_at = $2
       where sandbox_id = $1`,
      [session.sandboxId, expiresAt],
    );
  }

  async function prepareCustomerPaidRequest(
    session: SandboxSession,
  ): Promise<CustomerPaidRequest> {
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
    const engineer = candidates.candidates.find(
      (candidate: { displayName: string }) => candidate.displayName === "陈川",
    );
    const invitationResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${created.workOrder.id}/invitations`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: candidates.workOrder.stateVersion,
        candidateId: engineer.id,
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
    const accepted = await acceptanceResponse.json();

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
    const arrivedResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/arrive`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: scheduled.visit.stateVersion,
      },
    );
    expect(arrivedResponse.status).toBe(200);
    const arrived = await arrivedResponse.json();
    const isolationResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/physical-isolations`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: arrived.visit.stateVersion,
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
      },
    );
    expect(isolationResponse.status).toBe(201);
    const isolation = await isolationResponse.json();
    const diagnosisResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/diagnoses`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: isolation.visit.stateVersion,
        conclusion: "confirmed_fault",
        diagnosisSummary:
          "拆检确认外部浪涌造成交流接触器触点烧蚀，无法稳定闭合。",
        faultCause: "external_cause",
        inspectionSteps: {
          safetyIsolation: true,
          protectiveEarth: true,
          insulationResistance: true,
          chargingFunction: true,
        },
        evidence: "接触器触点烧蚀照片与配电侧浪涌记录对应第 3 台设备。",
        customerVisibility: "customer_visible",
      },
    );
    expect(diagnosisResponse.status).toBe(201);
    const diagnosis = await diagnosisResponse.json();

    await switchIdentity(session, "supervisor");
    const decisionResponse = await jsonCommand(
      session,
      `/api/supervisor/service-requests/${created.request.id}/warranty-classifications`,
      {
        idempotencyKey: randomUUID(),
        diagnosisId: diagnosis.diagnosis.id,
        expectedDiagnosisVersion: diagnosis.diagnosis.stateVersion,
        classification: "customer_paid",
        rationale: "外部浪涌不属于设备或安装质保范围，当前费用责任为客户自费。",
      },
    );
    expect(decisionResponse.status).toBe(201);
    const decision = await decisionResponse.json();
    return {
      requestId: created.request.id,
      decision: decision.warrantyClassification.decision,
    };
  }

  function completePlanBody(
    request: CustomerPaidRequest,
    overrides: Record<string, unknown> = {},
  ) {
    return {
      idempotencyKey: randomUUID(),
      originalDecisionId: request.decision.id,
      expectedOriginalDecisionVersion: request.decision.stateVersion,
      repairScope: "更换交流接触器并完成绝缘、保护接地和充电功能复测。",
      parts: [
        {
          sku: "CT-AC-40A",
          name: "交流接触器",
          quantity: 1,
          unitPriceCnyFen: 86000,
        },
      ],
      serviceLaborMinutes: 120,
      quotedPriceCnyFen: 128000,
      ...overrides,
    };
  }

  async function publishPlan(
    session: SandboxSession,
    request: CustomerPaidRequest,
    overrides: Record<string, unknown> = {},
  ) {
    await switchIdentity(session, "supervisor");
    const response = await jsonCommand(
      session,
      `/api/supervisor/service-requests/${request.requestId}/paid-repair-plans`,
      completePlanBody(request, overrides),
    );
    expect(response.status).toBe(201);
    return response.json();
  }

  it("只在诊断、范围、备件、服务工时和人民币报价完整时发布 72 小时不可变版本", async () => {
    const session = await createSession();
    const request = await prepareCustomerPaidRequest(session);

    const incompleteResponse = await jsonCommand(
      session,
      `/api/supervisor/service-requests/${request.requestId}/paid-repair-plans`,
      completePlanBody(request, { parts: [] }),
    );
    expect(incompleteResponse.status).toBe(422);

    await switchIdentity(session, "customer_operator");
    const deniedPublishResponse = await jsonCommand(
      session,
      `/api/supervisor/service-requests/${request.requestId}/paid-repair-plans`,
      completePlanBody(request),
    );
    expect(deniedPublishResponse.status).toBe(403);
    const deniedPublishAudit = await fixture.adminPool.query<{ count: string }>(
      `select count(*)::text as count
       from app.service_request_audit_events
       where sandbox_id = $1 and request_id = $2
         and action_key = 'paid-repair-plan-publish'
         and outcome = 'denied'`,
      [session.sandboxId, request.requestId],
    );
    expect(deniedPublishAudit.rows[0]?.count).toBe("1");
    await switchIdentity(session, "supervisor");

    const publishedResponse = await jsonCommand(
      session,
      `/api/supervisor/service-requests/${request.requestId}/paid-repair-plans`,
      completePlanBody(request),
    );
    expect(publishedResponse.status).toBe(201);
    const published = await publishedResponse.json();
    expect(published).toMatchObject({
      replayed: false,
      paidRepairPlan: {
        version: 1,
        stateVersion: 1,
        status: "awaiting_customer_decision",
        repairScope: "更换交流接触器并完成绝缘、保护接地和充电功能复测。",
        parts: [
          {
            sku: "CT-AC-40A",
            name: "交流接触器",
            quantity: 1,
            unitPriceCnyFen: 86000,
          },
        ],
        serviceLaborMinutes: 120,
        quotedPrice: { currency: "CNY", amountFen: 128000 },
        originalDecisionId: request.decision.id,
        immutable: true,
      },
    });
    expect(published.paidRepairPlan.publishedAt).toBe(
      "2026-08-12T02:30:00.000Z",
    );
    expect(published.paidRepairPlan.expiresAt).toBe("2026-08-15T02:30:00.000Z");

    await expect(
      fixture.adminPool.query(
        `update app.paid_repair_plan_versions set repair_scope = '覆盖原方案' where sandbox_id = $1 and id = $2`,
        [session.sandboxId, published.paidRepairPlan.id],
      ),
    ).rejects.toThrow("WEILU_PAID_REPAIR_PLAN_IMMUTABLE");
  });

  it("内容变化创建新版本并结束旧暂停区间，不覆盖已发布方案", async () => {
    const session = await createSession();
    const request = await prepareCustomerPaidRequest(session);
    const first = await publishPlan(session, request);

    clock = new Date("2026-08-12T03:00:00.000Z");
    const second = await publishPlan(session, request, {
      repairScope:
        "更换交流接触器、清理端子并完成绝缘、保护接地和充电功能复测。",
      quotedPriceCnyFen: 138000,
    });

    expect(second.paidRepairPlan).toMatchObject({
      version: 2,
      quotedPrice: { currency: "CNY", amountFen: 138000 },
      status: "awaiting_customer_decision",
      slaPause: {
        status: "approved",
        startsAt: "2026-08-12T03:00:00.000Z",
        endedAt: null,
      },
    });
    expect(second.paidRepair.versions).toEqual([
      expect.objectContaining({
        id: first.paidRepairPlan.id,
        version: 1,
        status: "superseded",
        quotedPrice: { currency: "CNY", amountFen: 128000 },
        slaPause: expect.objectContaining({
          status: "ended",
          startsAt: "2026-08-12T02:30:00.000Z",
          endedAt: "2026-08-12T03:00:00.000Z",
        }),
      }),
      expect.objectContaining({ id: second.paidRepairPlan.id, version: 2 }),
    ]);
  });

  it("客户操作员只能读取；管理员确认后恢复 SLA、允许维修且重复提交返回原结果", async () => {
    const session = await createSession();
    const request = await prepareCustomerPaidRequest(session);
    const published = await publishPlan(session, request);
    const plan = published.paidRepairPlan;
    const body = {
      idempotencyKey: randomUUID(),
      expectedPlanVersion: plan.version,
      decision: "authorize",
    };

    await switchIdentity(session, "customer_operator");
    const operatorRead = await fetch(
      `${apiServer.baseUrl}/api/service-requests/${request.requestId}`,
      { headers: { cookie: session.cookie } },
    );
    expect(operatorRead.status).toBe(200);
    await expect(operatorRead.json()).resolves.toMatchObject({
      paidRepair: {
        currentPlan: { id: plan.id, quotedPrice: { currency: "CNY" } },
        authorizationAllowed: true,
      },
    });
    const operatorDecision = await jsonCommand(
      session,
      `/api/customer/service-requests/${request.requestId}/paid-repair-plans/${plan.id}/decisions`,
      body,
    );
    expect(operatorDecision.status).toBe(403);
    const deniedDecisionAudit = await fixture.adminPool.query<{
      count: string;
    }>(
      `select count(*)::text as count
       from app.service_request_audit_events
       where sandbox_id = $1 and request_id = $2
         and action_key = 'paid-repair-plan-authorize'
         and outcome = 'denied'`,
      [session.sandboxId, request.requestId],
    );
    expect(deniedDecisionAudit.rows[0]?.count).toBe("1");

    const foreignSession = await createSession();
    const hiddenRequest = await prepareCustomerPaidRequest(foreignSession);
    const hiddenPublishResponse = await jsonCommand(
      session,
      `/api/supervisor/service-requests/${hiddenRequest.requestId}/paid-repair-plans`,
      completePlanBody(request),
    );
    expect(hiddenPublishResponse.status).toBe(404);
    const hiddenDecisionResponse = await jsonCommand(
      session,
      `/api/customer/service-requests/${hiddenRequest.requestId}/paid-repair-plans/${plan.id}/decisions`,
      { ...body, idempotencyKey: randomUUID() },
    );
    expect(hiddenDecisionResponse.status).toBe(404);

    clock = new Date("2026-08-12T03:15:00.000Z");
    await switchIdentity(session, "customer_admin");
    const staleVersionResponse = await jsonCommand(
      session,
      `/api/customer/service-requests/${request.requestId}/paid-repair-plans/${plan.id}/decisions`,
      {
        idempotencyKey: randomUUID(),
        expectedPlanVersion: plan.version + 1,
        decision: "authorize",
      },
    );
    expect(staleVersionResponse.status).toBe(409);
    await expect(staleVersionResponse.json()).resolves.toMatchObject({
      error: "service_request_changed",
      current: {
        paidRepair: {
          currentPlan: { id: plan.id, version: plan.version },
        },
      },
    });

    clock = new Date("2026-08-12T03:00:00.000Z");
    await switchIdentity(session, "supervisor");
    const replacement = await publishPlan(session, request, {
      repairScope:
        "更换交流接触器、清理端子并完成绝缘、保护接地和充电功能复测。",
      quotedPriceCnyFen: 138000,
    });
    await switchIdentity(session, "customer_admin");
    clock = new Date("2026-08-12T03:15:00.000Z");
    const supersededVersionResponse = await jsonCommand(
      session,
      `/api/customer/service-requests/${request.requestId}/paid-repair-plans/${plan.id}/decisions`,
      {
        idempotencyKey: randomUUID(),
        expectedPlanVersion: plan.version,
        decision: "authorize",
      },
    );
    expect(supersededVersionResponse.status).toBe(409);
    await expect(supersededVersionResponse.json()).resolves.toMatchObject({
      error: "service_request_changed",
      current: {
        paidRepair: {
          currentPlan: {
            id: replacement.paidRepairPlan.id,
            version: replacement.paidRepairPlan.version,
          },
        },
      },
    });

    const authorizedResponse = await jsonCommand(
      session,
      `/api/customer/service-requests/${request.requestId}/paid-repair-plans/${replacement.paidRepairPlan.id}/decisions`,
      {
        ...body,
        expectedPlanVersion: replacement.paidRepairPlan.version,
      },
    );
    expect(authorizedResponse.status).toBe(201);
    const authorized = await authorizedResponse.json();
    expect(authorized).toMatchObject({
      replayed: false,
      paidRepairPlan: {
        id: replacement.paidRepairPlan.id,
        status: "authorized",
        decision: {
          decision: "authorize",
          decidedBy: { identityKey: "customer_admin" },
          decidedAt: "2026-08-12T03:15:00.000Z",
          immutable: true,
        },
        slaPause: {
          status: "ended",
          startsAt: "2026-08-12T03:00:00.000Z",
          endedAt: "2026-08-12T03:15:00.000Z",
        },
      },
      fulfillmentResult: null,
    });

    const replayResponse = await jsonCommand(
      session,
      `/api/customer/service-requests/${request.requestId}/paid-repair-plans/${replacement.paidRepairPlan.id}/decisions`,
      {
        ...body,
        expectedPlanVersion: replacement.paidRepairPlan.version,
      },
    );
    expect(replayResponse.status).toBe(200);
    await expect(replayResponse.json()).resolves.toMatchObject({
      replayed: true,
      paidRepairPlan: {
        id: replacement.paidRepairPlan.id,
        status: "authorized",
      },
    });
  });

  it("拒绝与后台 72 小时过期都形成客户未授权维修且不显示设备已恢复", async () => {
    const declinedSession = await createSession();
    const declinedRequest = await prepareCustomerPaidRequest(declinedSession);
    const declinedPublished = await publishPlan(
      declinedSession,
      declinedRequest,
    );
    await switchIdentity(declinedSession, "customer_admin");
    const declinedResponse = await jsonCommand(
      declinedSession,
      `/api/customer/service-requests/${declinedRequest.requestId}/paid-repair-plans/${declinedPublished.paidRepairPlan.id}/decisions`,
      {
        idempotencyKey: randomUUID(),
        expectedPlanVersion: declinedPublished.paidRepairPlan.version,
        decision: "decline",
      },
    );
    expect(declinedResponse.status).toBe(201);
    await expect(declinedResponse.json()).resolves.toMatchObject({
      paidRepairPlan: { status: "declined" },
      fulfillmentResult: {
        type: "customer_unauthorized_repair",
        reason: "declined",
        final: true,
        deviceRestored: false,
      },
      workOrder: { status: "in_service" },
    });

    clock = new Date("2026-08-12T02:30:00.000Z");
    const expiredSession = await createSession();
    const expiredRequest = await prepareCustomerPaidRequest(expiredSession);
    const expiredPublished = await publishPlan(expiredSession, expiredRequest);
    clock = new Date("2026-08-15T02:30:00.000Z");
    const expiredCount =
      await fixture.cleanupStore.advancePaidRepairPlanExpirations?.({
        asOf: clock,
        limit: 1000,
      });
    expect(expiredCount).toBeGreaterThanOrEqual(1);
    await expect(
      fixture.cleanupStore.advancePaidRepairPlanExpirations?.({
        asOf: clock,
        limit: 1000,
      }),
    ).resolves.toBe(0);
    await switchIdentity(expiredSession, "customer_admin");
    const expiredDetailResponse = await fetch(
      `${apiServer.baseUrl}/api/service-requests/${expiredRequest.requestId}`,
      { headers: { cookie: expiredSession.cookie } },
    );
    expect(expiredDetailResponse.status).toBe(200);
    await expect(expiredDetailResponse.json()).resolves.toMatchObject({
      paidRepair: {
        currentPlan: {
          id: expiredPublished.paidRepairPlan.id,
          status: "expired",
          expiration: {
            expiredAt: "2026-08-15T02:30:00.000Z",
            detectedAt: "2026-08-15T02:30:00.000Z",
            immutable: true,
          },
          slaPause: {
            status: "ended",
            endedAt: "2026-08-15T02:30:00.000Z",
          },
        },
      },
      fulfillmentResult: {
        type: "customer_unauthorized_repair",
        reason: "expired",
        deviceRestored: false,
      },
      workOrder: { status: "in_service" },
    });
    const expirationAudit = await fixture.adminPool.query<{ count: string }>(
      `select count(*)::text as count
       from app.service_request_audit_events
       where sandbox_id = $1 and request_id = $2
         and action_key = 'paid-repair-plan-expire'
         and outcome = 'allowed'
         and after_snapshot ->> 'planId' = $3`,
      [
        expiredSession.sandboxId,
        expiredRequest.requestId,
        expiredPublished.paidRepairPlan.id,
      ],
    );
    expect(expirationAudit.rows[0]?.count).toBe("1");
  });

  it("质保争议结束方案暂停；原判定人不能复核，顾言复核只改变当前费用效力", async () => {
    const session = await createSession();
    const request = await prepareCustomerPaidRequest(session);
    await extendSandboxSession(session, "2026-08-20T02:30:00.000Z");
    const published = await publishPlan(session, request);
    clock = new Date("2026-08-15T02:30:00.000Z");
    await fixture.cleanupStore.advancePaidRepairPlanExpirations?.({
      asOf: clock,
      limit: 1000,
    });
    // The dispute window includes the exact seventh-day boundary measured from
    // Xu Zheng's immutable customer-paid decision.
    clock = new Date("2026-08-19T02:30:00.000Z");

    await switchIdentity(session, "customer_admin");
    const disputeResponse = await jsonCommand(
      session,
      `/api/customer/service-requests/${request.requestId}/warranty-classification-disputes`,
      {
        idempotencyKey: randomUUID(),
        originalDecisionId: request.decision.id,
        expectedOriginalDecisionVersion: request.decision.stateVersion,
        reason:
          "客户认为浪涌记录不能排除设备保护器件自身缺陷，请进行独立复核。",
        evidence:
          "补充配电柜巡检记录与同回路其他设备正常运行照片，供独立复核。",
      },
    );
    expect(disputeResponse.status).toBe(201);
    const disputed = await disputeResponse.json();
    expect(disputed).toMatchObject({
      warrantyClassification: {
        decision: { id: request.decision.id, immutable: true },
        effectiveClassification: "customer_paid",
      },
      paidRepair: {
        currentPlan: {
          id: published.paidRepairPlan.id,
          status: "warranty_review_pending",
          slaPause: {
            status: "ended",
            endedAt: "2026-08-15T02:30:00.000Z",
          },
        },
        authorizationAllowed: false,
      },
      fulfillmentResult: {
        type: "customer_unauthorized_repair",
        reason: "expired",
        final: true,
        deviceRestored: false,
      },
    });
    expect(disputed.sla.restoration.pausedMinutes).toBeGreaterThan(0);
    expect(disputed.sla.restoration.activePause).toBeNull();
    const pausedMinutesAtDispute = disputed.sla.restoration.pausedMinutes;
    const dispute = disputed.warrantyClassification.dispute;

    await switchIdentity(session, "supervisor");
    const sameSupervisorReview = await jsonCommand(
      session,
      `/api/reviewer/service-requests/${request.requestId}/warranty-classification-reviews`,
      {
        idempotencyKey: randomUUID(),
        originalDecisionId: request.decision.id,
        expectedOriginalDecisionVersion: request.decision.stateVersion,
        disputeId: dispute.id,
        expectedDisputeVersion: dispute.stateVersion,
        classification: "device_warranty",
        rationale: "原判定人许峥不能复核自己的客户付费判定。",
      },
    );
    expect(sameSupervisorReview.status).toBe(403);

    clock = new Date("2026-08-19T03:30:00.000Z");
    await switchIdentity(session, "reviewer");
    const reviewResponse = await jsonCommand(
      session,
      `/api/reviewer/service-requests/${request.requestId}/warranty-classification-reviews`,
      {
        idempotencyKey: randomUUID(),
        originalDecisionId: request.decision.id,
        expectedOriginalDecisionVersion: request.decision.stateVersion,
        disputeId: dispute.id,
        expectedDisputeVersion: dispute.stateVersion,
        classification: "device_warranty",
        rationale: "顾言核验补充证据后认定保护器件自身缺陷应由设备质保承担。",
      },
    );
    expect(reviewResponse.status).toBe(201);
    const reviewed = await reviewResponse.json();
    expect(reviewed).toMatchObject({
      warrantyClassification: {
        decision: {
          id: request.decision.id,
          classification: "customer_paid",
          immutable: true,
        },
        reviews: [
          {
            classification: "device_warranty",
            reviewedBy: { identityKey: "reviewer", displayName: "顾言" },
            immutable: true,
          },
        ],
        effectiveClassification: "device_warranty",
      },
      paidRepair: {
        currentPlan: {
          id: published.paidRepairPlan.id,
          status: "warranty_review_changed_responsibility",
          slaPause: {
            status: "ended",
            endedAt: "2026-08-15T02:30:00.000Z",
          },
        },
        currentFeeResponsibility: "device_warranty",
        authorizationAllowed: false,
      },
      fulfillmentResult: {
        type: "customer_unauthorized_repair",
        reason: "expired",
        final: true,
        deviceRestored: false,
      },
    });
    expect(reviewed.sla.restoration.pausedMinutes).toBe(pausedMinutesAtDispute);
    expect(reviewed.sla.restoration.activePause).toBeNull();
  });

  it("方案发布前可争议，独立复核仍为客户自费后可发布并决定方案", async () => {
    const session = await createSession();
    const request = await prepareCustomerPaidRequest(session);

    await switchIdentity(session, "customer_admin");
    const disputeResponse = await jsonCommand(
      session,
      `/api/customer/service-requests/${request.requestId}/warranty-classification-disputes`,
      {
        idempotencyKey: randomUUID(),
        originalDecisionId: request.decision.id,
        expectedOriginalDecisionVersion: request.decision.stateVersion,
        reason: "客户要求复核外部浪涌是否仍应归入客户自费责任。",
        evidence: "补充配电巡检记录和同回路设备运行记录供顾言独立判断。",
      },
    );
    expect(disputeResponse.status).toBe(201);
    const disputed = await disputeResponse.json();

    await switchIdentity(session, "reviewer");
    const reviewResponse = await jsonCommand(
      session,
      `/api/reviewer/service-requests/${request.requestId}/warranty-classification-reviews`,
      {
        idempotencyKey: randomUUID(),
        originalDecisionId: request.decision.id,
        expectedOriginalDecisionVersion: request.decision.stateVersion,
        disputeId: disputed.warrantyClassification.dispute.id,
        expectedDisputeVersion:
          disputed.warrantyClassification.dispute.stateVersion,
        classification: "customer_paid",
        rationale: "顾言复核补充证据后确认外部浪涌仍属于客户自费责任。",
      },
    );
    expect(reviewResponse.status).toBe(201);
    await expect(reviewResponse.json()).resolves.toMatchObject({
      paidRepair: {
        currentPlan: null,
        currentFeeResponsibility: "customer_paid",
        authorizationAllowed: false,
      },
    });

    const published = await publishPlan(session, request);
    expect(published).toMatchObject({
      paidRepairPlan: { status: "awaiting_customer_decision" },
      paidRepair: { authorizationAllowed: true },
    });
    await switchIdentity(session, "customer_admin");
    const authorizationResponse = await jsonCommand(
      session,
      `/api/customer/service-requests/${request.requestId}/paid-repair-plans/${published.paidRepairPlan.id}/decisions`,
      {
        idempotencyKey: randomUUID(),
        expectedPlanVersion: published.paidRepairPlan.version,
        decision: "authorize",
      },
    );
    expect(authorizationResponse.status).toBe(201);
    await expect(authorizationResponse.json()).resolves.toMatchObject({
      paidRepairPlan: { status: "authorized" },
    });
  });

  it("客户决定与后台过期并发时只形成一个互斥不可变结果", async () => {
    const session = await createSession();
    const request = await prepareCustomerPaidRequest(session);
    const published = await publishPlan(session, request);
    await extendSandboxSession(session, "2026-08-16T02:30:00.000Z");
    await switchIdentity(session, "customer_admin");
    clock = new Date("2026-08-15T02:29:59.999Z");

    const [decisionResponse] = await Promise.all([
      jsonCommand(
        session,
        `/api/customer/service-requests/${request.requestId}/paid-repair-plans/${published.paidRepairPlan.id}/decisions`,
        {
          idempotencyKey: randomUUID(),
          expectedPlanVersion: published.paidRepairPlan.version,
          decision: "authorize",
        },
      ),
      fixture.cleanupStore.advancePaidRepairPlanExpirations?.({
        asOf: new Date("2026-08-15T02:30:00.000Z"),
        limit: 1000,
      }),
    ]);
    expect([201, 422]).toContain(decisionResponse.status);

    const facts = await fixture.adminPool.query<{
      decision_count: string;
      expiration_count: string;
    }>(
      `select
         (select count(*) from app.paid_repair_plan_decisions
          where sandbox_id = $1 and plan_id = $2)::text as decision_count,
         (select count(*) from app.paid_repair_plan_expirations
          where sandbox_id = $1 and plan_id = $2)::text as expiration_count`,
      [session.sandboxId, published.paidRepairPlan.id],
    );
    const decisionCount = Number(facts.rows[0]?.decision_count ?? 0);
    const expirationCount = Number(facts.rows[0]?.expiration_count ?? 0);
    expect(decisionCount + expirationCount).toBe(1);
  });

  it("客户管理员超过原自费判定七日后不能再提出质保争议", async () => {
    const session = await createSession();
    const request = await prepareCustomerPaidRequest(session);
    await extendSandboxSession(session, "2026-08-20T02:30:00.000Z");
    clock = new Date("2026-08-19T02:30:00.001Z");
    await switchIdentity(session, "customer_admin");
    const response = await jsonCommand(
      session,
      `/api/customer/service-requests/${request.requestId}/warranty-classification-disputes`,
      {
        idempotencyKey: randomUUID(),
        originalDecisionId: request.decision.id,
        expectedOriginalDecisionVersion: request.decision.stateVersion,
        reason: "超过七日后才提出的费用责任争议不能进入本次独立复核。",
        evidence: "客户补充了一份超过窗口后才取得的配电巡检记录。",
      },
    );
    expect(response.status).toBe(422);
  });
});
