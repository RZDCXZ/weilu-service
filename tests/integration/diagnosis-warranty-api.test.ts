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

type AcceptedSafetyWorkOrder = {
  requestId: string;
  workOrder: { id: string; stateVersion: number };
};

const tinyPngBase64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

const completedInspectionSteps = {
  safetyIsolation: true,
  protectiveEarth: true,
  insulationResistance: true,
  chargingFunction: true,
};

describe("诊断与质保判定 HTTP 接口", () => {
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
    identityKey:
      "customer_admin" | "dispatch" | "engineer" | "supervisor" | "reviewer",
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
    const accepted = await acceptanceResponse.json();
    return {
      requestId: created.request.id as string,
      workOrder: accepted.workOrder as AcceptedSafetyWorkOrder["workOrder"],
    } satisfies AcceptedSafetyWorkOrder;
  }

  async function arriveAndIsolate(
    session: SandboxSession,
    accepted: AcceptedSafetyWorkOrder,
  ) {
    await switchIdentity(session, "dispatch");
    const scheduledResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/visits`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: accepted.workOrder.stateVersion,
        startsAt: "2026-08-11T02:00:00.000Z",
        endsAt: "2026-08-11T04:00:00.000Z",
        customerWindowStartsAt: "2026-08-11T01:00:00.000Z",
        customerWindowEndsAt: "2026-08-11T05:00:00.000Z",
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
    return isolationResponse.json();
  }

  function diagnosisCommand(
    expectedVersion: number,
    overrides: Partial<{
      idempotencyKey: string;
      conclusion: "confirmed_fault" | "not_reproduced";
      diagnosisSummary: string;
      faultCause: string | null;
      inspectionSteps: typeof completedInspectionSteps;
      evidence: string;
      customerVisibility: "customer_visible" | "internal";
    }> = {},
  ) {
    return {
      idempotencyKey: randomUUID(),
      expectedVersion,
      conclusion: "confirmed_fault" as const,
      diagnosisSummary: "拆检确认交流接触器触点烧蚀，无法稳定闭合。",
      faultCause: "manufacturing_defect",
      inspectionSteps: completedInspectionSteps,
      evidence: "接触器触点烧蚀照片与绝缘测试记录均对应第 3 台设备。",
      customerVisibility: "customer_visible" as const,
      ...overrides,
    };
  }

  it("由当前工程师以不可变字段保存客户症状、诊断、原因、检查、证据与可见性", async () => {
    const session = await createSession();
    const accepted = await createAcceptedSafetyWorkOrder(session);
    const isolation = await arriveAndIsolate(session, accepted);

    const diagnosisResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${isolation.visit.id}/diagnoses`,
      diagnosisCommand(isolation.visit.stateVersion),
    );

    expect(diagnosisResponse.status).toBe(201);
    const recorded = await diagnosisResponse.json();
    expect(recorded).toMatchObject({
      replayed: false,
      diagnosis: {
        conclusion: "confirmed_fault",
        diagnosisSummary: "拆检确认交流接触器触点烧蚀，无法稳定闭合。",
        customerSymptoms: ["burning_smell", "charging_stopped"],
        faultCause: "manufacturing_defect",
        inspectionSteps: {
          safetyIsolation: true,
          protectiveEarth: true,
          insulationResistance: true,
          chargingFunction: true,
        },
        evidence: "接触器触点烧蚀照片与绝缘测试记录均对应第 3 台设备。",
        customerVisibility: "customer_visible",
        immutable: true,
      },
      visit: {
        diagnosis: {
          conclusion: "confirmed_fault",
          customerSymptoms: ["burning_smell", "charging_stopped"],
        },
        workOrder: {
          risk: { severity: "safety_hazard" },
        },
      },
    });
    expect(recorded.visit.workOrder.device.status).toBe(
      "inactive_pending_inspection",
    );

    const currentVisitResponse = await fetch(
      `${apiServer.baseUrl}/api/engineer/service-visits/current`,
      { headers: { cookie: session.cookie } },
    );
    expect(currentVisitResponse.status).toBe(200);
    await expect(currentVisitResponse.json()).resolves.toMatchObject({
      currentVisit: {
        id: isolation.visit.id,
        diagnosis: {
          id: recorded.diagnosis.id,
          customerSymptoms: ["burning_smell", "charging_stopped"],
          immutable: true,
        },
      },
    });
  });

  it("主管仅按冻结质保期与不可变诊断做归类，不改变 SLA、诊断或永久恢复状态", async () => {
    const session = await createSession();
    const accepted = await createAcceptedSafetyWorkOrder(session);
    const isolation = await arriveAndIsolate(session, accepted);
    const diagnosisKey = randomUUID();
    const diagnosisResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${isolation.visit.id}/diagnoses`,
      diagnosisCommand(isolation.visit.stateVersion, {
        idempotencyKey: diagnosisKey,
      }),
    );
    expect(diagnosisResponse.status).toBe(201);
    const diagnosis = await diagnosisResponse.json();

    const engineerDenied = await jsonCommand(
      session,
      `/api/supervisor/service-requests/${accepted.requestId}/warranty-classifications`,
      {
        idempotencyKey: randomUUID(),
        diagnosisId: diagnosis.diagnosis.id,
        expectedDiagnosisVersion: diagnosis.diagnosis.stateVersion,
        classification: "device_warranty",
        rationale: "工程师不能代替主管确认费用归类。",
      },
    );
    expect(engineerDenied.status).toBe(403);

    await switchIdentity(session, "supervisor");
    const workspaceResponse = await fetch(
      `${apiServer.baseUrl}/api/supervisor/warranty-classifications`,
      { headers: { cookie: session.cookie } },
    );
    expect(workspaceResponse.status).toBe(200);
    const workspace = await workspaceResponse.json();
    const item = workspace.items.find(
      (candidate: { request: { id: string } }) =>
        candidate.request.id === accepted.requestId,
    );
    expect(item).toMatchObject({
      diagnosis: {
        id: diagnosis.diagnosis.id,
        faultCause: "manufacturing_defect",
        customerSymptoms: ["burning_smell", "charging_stopped"],
        immutable: true,
      },
      entitlementSnapshot: {
        warrantyDeterminesRepairCost: true,
        immutable: true,
      },
    });
    expect(item.entitlementSnapshot.deviceWarranty).toEqual(
      expect.objectContaining({
        startsAt: expect.any(String),
        endsAt: expect.any(String),
      }),
    );
    expect(item.entitlementSnapshot.installationWarranty).toEqual(
      expect.objectContaining({
        startsAt: expect.any(String),
        endsAt: expect.any(String),
      }),
    );
    expect(
      new Date(
        item.entitlementSnapshot.deviceWarranty.endsAt,
      ).getUTCFullYear() -
        new Date(
          item.entitlementSnapshot.deviceWarranty.startsAt,
        ).getUTCFullYear(),
    ).toBe(4);
    expect(
      new Date(
        item.entitlementSnapshot.installationWarranty.endsAt,
      ).getUTCFullYear() -
        new Date(
          item.entitlementSnapshot.installationWarranty.startsAt,
        ).getUTCFullYear(),
    ).toBe(2);

    const expectedClassification = item.allowedClassifications[0];
    const staleDecision = await jsonCommand(
      session,
      `/api/supervisor/service-requests/${accepted.requestId}/warranty-classifications`,
      {
        idempotencyKey: randomUUID(),
        diagnosisId: diagnosis.diagnosis.id,
        expectedDiagnosisVersion: diagnosis.diagnosis.stateVersion + 1,
        classification: expectedClassification,
        rationale: "陈旧诊断版本不能形成新的主管费用归类。",
      },
    );
    expect(staleDecision.status).toBe(409);

    const warrantyBoundary = await fixture.adminPool.query<{
      starts_at: string;
      ends_at: string;
      at_start: string[];
      at_end: string[];
    }>(
      `
        select
          snapshot.device_warranty_starts_at::text as starts_at,
          snapshot.device_warranty_ends_at::text as ends_at,
          app.service_request_warranty_allowed_classifications(
            $1, $2, snapshot.device_warranty_starts_at
          ) as at_start,
          app.service_request_warranty_allowed_classifications(
            $1, $2, snapshot.device_warranty_ends_at
          ) as at_end
        from app.service_entitlement_snapshots snapshot
        join app.service_sla_cycles cycle
          on cycle.sandbox_id = snapshot.sandbox_id
         and cycle.entitlement_snapshot_id = snapshot.id
        where snapshot.sandbox_id = $1
          and cycle.request_id = $3
      `,
      [session.sandboxId, diagnosis.diagnosis.id, accepted.requestId],
    );
    expect(warrantyBoundary.rows).toHaveLength(1);
    expect(warrantyBoundary.rows[0]).toMatchObject({
      at_start: ["device_warranty"],
      at_end: ["customer_paid"],
    });

    const otherClassification = [
      "device_warranty",
      "installation_warranty",
      "customer_paid",
    ].find((classification) => classification !== expectedClassification);
    expect(otherClassification).toBeDefined();
    const invalidDecision = await jsonCommand(
      session,
      `/api/supervisor/service-requests/${accepted.requestId}/warranty-classifications`,
      {
        idempotencyKey: randomUUID(),
        diagnosisId: diagnosis.diagnosis.id,
        expectedDiagnosisVersion: diagnosis.diagnosis.stateVersion,
        classification: otherClassification,
        rationale: "费用归类不能脱离工程原因和冻结的质保日期。",
      },
    );
    expect(invalidDecision.status, await invalidDecision.clone().text()).toBe(
      422,
    );

    const decisionKey = randomUUID();
    const decisionBody = {
      idempotencyKey: decisionKey,
      diagnosisId: diagnosis.diagnosis.id,
      expectedDiagnosisVersion: diagnosis.diagnosis.stateVersion,
      classification: expectedClassification,
      rationale: "依据不可变的现场诊断和受理时冻结的质保期限完成费用归类。",
    };
    const decisionResponse = await jsonCommand(
      session,
      `/api/supervisor/service-requests/${accepted.requestId}/warranty-classifications`,
      decisionBody,
    );
    expect(decisionResponse.status).toBe(201);
    const decision = await decisionResponse.json();
    expect(decision).toMatchObject({
      replayed: false,
      diagnosis: {
        id: diagnosis.diagnosis.id,
        faultCause: "manufacturing_defect",
        immutable: true,
      },
      warrantyClassification: {
        decision: {
          diagnosisId: diagnosis.diagnosis.id,
          classification: expectedClassification,
          immutable: true,
        },
        effectiveClassification: expectedClassification,
      },
      fulfillmentResult: null,
    });
    expect(decision.device.status).toBe("inactive_pending_inspection");
    expect(decision.sla.appliedCalendarVersion).toBe("safety-24x7-v1");
    expect(decision.sla.appliedCalendarVersion).not.toBe(
      item.entitlementSnapshot.serviceCalendarVersion,
    );
    const audit = await fixture.adminPool.query<{
      action_key: string;
      outcome: string;
      after_snapshot: { changesPermanentRestoration: boolean };
    }>(
      `
        select action_key, outcome, after_snapshot
        from app.service_request_audit_events
        where sandbox_id = $1
          and request_id = $2
          and action_key = 'warranty-classification-decide'
      `,
      [session.sandboxId, accepted.requestId],
    );
    expect(audit.rows).toEqual([
      expect.objectContaining({
        action_key: "warranty-classification-decide",
        outcome: "allowed",
        after_snapshot: expect.objectContaining({
          changesPermanentRestoration: false,
        }),
      }),
    ]);

    const replayResponse = await jsonCommand(
      session,
      `/api/supervisor/service-requests/${accepted.requestId}/warranty-classifications`,
      decisionBody,
    );
    expect(replayResponse.status).toBe(200);
    await expect(replayResponse.json()).resolves.toMatchObject({
      replayed: true,
      warrantyClassification: {
        decision: { id: decision.warrantyClassification.decision.id },
      },
    });
  });

  it("未复现仍需完整检查，且不会降低安全事实或允许非当前工程师写入", async () => {
    const session = await createSession();
    const accepted = await createAcceptedSafetyWorkOrder(session);
    const isolation = await arriveAndIsolate(session, accepted);

    const incompleteChecks = await jsonCommand(
      session,
      `/api/engineer/service-visits/${isolation.visit.id}/diagnoses`,
      diagnosisCommand(isolation.visit.stateVersion, {
        conclusion: "not_reproduced",
        faultCause: null,
        inspectionSteps: {
          ...completedInspectionSteps,
          chargingFunction: false,
        },
      }),
    );
    expect(incompleteChecks.status).toBe(422);

    await fixture.adminPool.query(
      `
        insert into app.sandbox_role_presets (
          sandbox_id, identity_key, display_name, role_key, scope_label, is_default
        ) values ($1, 'engineer_alt', '李沐', '工程师', '测试用非当前工程师', false)
      `,
      [session.sandboxId],
    );
    await fixture.adminPool.query(
      `
        update app.sandbox_sessions
        set current_identity_key = 'engineer_alt',
            identity_revision = identity_revision + 1
        where sandbox_id = $1
      `,
      [session.sandboxId],
    );
    session.identityRevision += 1;
    const nonCurrentEngineerDenied = await jsonCommand(
      session,
      `/api/engineer/service-visits/${isolation.visit.id}/diagnoses`,
      diagnosisCommand(isolation.visit.stateVersion, {
        conclusion: "not_reproduced",
        faultCause: null,
      }),
    );
    expect(nonCurrentEngineerDenied.status).toBe(403);

    await switchIdentity(session, "supervisor");
    const supervisorDenied = await jsonCommand(
      session,
      `/api/engineer/service-visits/${isolation.visit.id}/diagnoses`,
      diagnosisCommand(isolation.visit.stateVersion, {
        conclusion: "not_reproduced",
        faultCause: null,
      }),
    );
    expect(supervisorDenied.status).toBe(403);

    await switchIdentity(session, "engineer");
    const recordedResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${isolation.visit.id}/diagnoses`,
      diagnosisCommand(isolation.visit.stateVersion, {
        conclusion: "not_reproduced",
        faultCause: null,
        diagnosisSummary:
          "现场完成绝缘、接地和功能检查后，未复现客户所述异常。",
      }),
    );
    expect(recordedResponse.status).toBe(201);
    await expect(recordedResponse.json()).resolves.toMatchObject({
      diagnosis: {
        conclusion: "not_reproduced",
        faultCause: null,
        inspectionSteps: completedInspectionSteps,
        customerSymptoms: ["burning_smell", "charging_stopped"],
        immutable: true,
      },
      visit: {
        workOrder: {
          risk: { severity: "safety_hazard" },
          device: { status: "inactive_pending_inspection" },
        },
      },
    });
  });

  it("安装缺陷与外部原因在同一冻结质保期内落入不同费用责任", async () => {
    const cases = [
      {
        faultCause: "installation_defect",
        expectedClassification: "installation_warranty",
      },
      {
        faultCause: "external_cause",
        expectedClassification: "customer_paid",
      },
    ] as const;

    for (const testCase of cases) {
      const session = await createSession();
      const accepted = await createAcceptedSafetyWorkOrder(session);
      const isolation = await arriveAndIsolate(session, accepted);
      const diagnosisResponse = await jsonCommand(
        session,
        `/api/engineer/service-visits/${isolation.visit.id}/diagnoses`,
        diagnosisCommand(isolation.visit.stateVersion, {
          faultCause: testCase.faultCause,
          diagnosisSummary: `现场检查确认${
            testCase.faultCause === "installation_defect"
              ? "安装接线端子压接不符合要求"
              : "外部浪涌造成接触器损坏"
          }。`,
        }),
      );
      expect(diagnosisResponse.status).toBe(201);
      const diagnosis = await diagnosisResponse.json();

      await switchIdentity(session, "supervisor");
      const workspaceResponse = await fetch(
        `${apiServer.baseUrl}/api/supervisor/warranty-classifications`,
        { headers: { cookie: session.cookie } },
      );
      expect(workspaceResponse.status).toBe(200);
      const workspace = await workspaceResponse.json();
      const item = workspace.items.find(
        (candidate: { request: { id: string } }) =>
          candidate.request.id === accepted.requestId,
      );
      expect(item).toMatchObject({
        diagnosis: {
          id: diagnosis.diagnosis.id,
          faultCause: testCase.faultCause,
        },
        allowedClassifications: [testCase.expectedClassification],
      });
    }
  });

  it("客户异议触发独立复核；复核引用原判定并可改变当前费用效力", async () => {
    const session = await createSession();
    const accepted = await createAcceptedSafetyWorkOrder(session);
    const isolation = await arriveAndIsolate(session, accepted);
    const diagnosisResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${isolation.visit.id}/diagnoses`,
      diagnosisCommand(isolation.visit.stateVersion, {
        faultCause: "external_cause",
        diagnosisSummary:
          "现场检查确认外部浪涌造成接触器损坏，原客户症状保留。",
      }),
    );
    expect(diagnosisResponse.status).toBe(201);
    const diagnosis = await diagnosisResponse.json();

    await switchIdentity(session, "supervisor");
    const decisionResponse = await jsonCommand(
      session,
      `/api/supervisor/service-requests/${accepted.requestId}/warranty-classifications`,
      {
        idempotencyKey: randomUUID(),
        diagnosisId: diagnosis.diagnosis.id,
        expectedDiagnosisVersion: diagnosis.diagnosis.stateVersion,
        classification: "customer_paid",
        rationale: "外部原因不属于设备或安装质保范围，形成客户付费原判定。",
      },
    );
    expect(decisionResponse.status).toBe(201);
    const decision = await decisionResponse.json();
    const originalDecision = decision.warrantyClassification.decision;

    await switchIdentity(session, "reviewer");
    const directReview = await jsonCommand(
      session,
      `/api/reviewer/service-requests/${accepted.requestId}/warranty-classification-reviews`,
      {
        idempotencyKey: randomUUID(),
        originalDecisionId: originalDecision.id,
        expectedOriginalDecisionVersion: originalDecision.stateVersion,
        disputeId: randomUUID(),
        expectedDisputeVersion: 1,
        classification: "device_warranty",
        rationale: "没有客户提出的异议，独立复核人不能自行开始费用效力复核。",
      },
    );
    expect(directReview.status).toBe(422);

    await switchIdentity(session, "customer_admin");
    const disputeBody = {
      idempotencyKey: randomUUID(),
      originalDecisionId: originalDecision.id,
      expectedOriginalDecisionVersion: originalDecision.stateVersion,
      reason:
        "客户认为浪涌证据来自公共配电设施，应再次核验设备侧保护与质保责任。",
      evidence: "补充配电柜巡检照片和电网侧维护记录，供独立主管重新审查。",
    };
    const disputeResponse = await jsonCommand(
      session,
      `/api/customer/service-requests/${accepted.requestId}/warranty-classification-disputes`,
      disputeBody,
    );
    expect(disputeResponse.status).toBe(201);
    const dispute = await disputeResponse.json();
    const originalDispute = dispute.warrantyClassification.dispute;
    expect(dispute).toMatchObject({
      warrantyClassification: {
        decision: { id: originalDecision.id, immutable: true },
        dispute: {
          originalDecisionId: originalDecision.id,
          originalDecisionVersion: originalDecision.stateVersion,
          raisedBy: { identityKey: "customer_admin" },
          immutable: true,
        },
        effectiveClassification: "customer_paid",
      },
    });

    await switchIdentity(session, "reviewer");
    const staleReview = await jsonCommand(
      session,
      `/api/reviewer/service-requests/${accepted.requestId}/warranty-classification-reviews`,
      {
        idempotencyKey: randomUUID(),
        originalDecisionId: originalDecision.id,
        expectedOriginalDecisionVersion: originalDecision.stateVersion + 1,
        disputeId: originalDispute.id,
        expectedDisputeVersion: originalDispute.stateVersion,
        classification: "device_warranty",
        rationale: "陈旧的主管决定版本不能进入独立复核。",
      },
    );
    expect(staleReview.status).toBe(409);

    const reviewBody = {
      idempotencyKey: randomUUID(),
      originalDecisionId: originalDecision.id,
      expectedOriginalDecisionVersion: originalDecision.stateVersion,
      disputeId: originalDispute.id,
      expectedDisputeVersion: originalDispute.stateVersion,
      classification: "device_warranty",
      rationale:
        "独立复核已核验客户补充证据与冻结权益快照，改以设备质保作为当前费用效力。",
    };
    const reviewResponse = await jsonCommand(
      session,
      `/api/reviewer/service-requests/${accepted.requestId}/warranty-classification-reviews`,
      reviewBody,
    );
    expect(reviewResponse.status).toBe(201);
    const review = await reviewResponse.json();
    expect(review).toMatchObject({
      replayed: false,
      diagnosis: { id: diagnosis.diagnosis.id, immutable: true },
      warrantyClassification: {
        decision: { id: originalDecision.id, immutable: true },
        reviews: [
          {
            originalDecisionId: originalDecision.id,
            originalDecisionVersion: originalDecision.stateVersion,
            disputeId: originalDispute.id,
            disputeVersion: originalDispute.stateVersion,
            classification: "device_warranty",
            immutable: true,
          },
        ],
        effectiveClassification: "device_warranty",
      },
    });

    const audit = await fixture.adminPool.query<{
      action_key: string;
      outcome: string;
    }>(
      `
        select action_key, outcome
        from app.service_request_audit_events
        where sandbox_id = $1
          and request_id = $2
          and action_key in (
            'service-visit-diagnosis-record',
            'warranty-classification-dispute',
            'warranty-classification-review'
          )
        order by action_key
      `,
      [session.sandboxId, accepted.requestId],
    );
    expect(audit.rows).toEqual([
      { action_key: "service-visit-diagnosis-record", outcome: "allowed" },
      {
        action_key: "warranty-classification-dispute",
        outcome: "allowed",
      },
      { action_key: "warranty-classification-review", outcome: "allowed" },
    ]);

    const replayResponse = await jsonCommand(
      session,
      `/api/reviewer/service-requests/${accepted.requestId}/warranty-classification-reviews`,
      reviewBody,
    );
    expect(replayResponse.status).toBe(200);
    await expect(replayResponse.json()).resolves.toMatchObject({
      replayed: true,
      warrantyClassification: {
        decision: { id: originalDecision.id },
        reviews: [{ originalDecisionId: originalDecision.id }],
      },
    });
  });
});
