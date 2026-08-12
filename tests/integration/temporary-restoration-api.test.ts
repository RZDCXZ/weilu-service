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
  deviceIds: string[];
  excludedDeviceId: string;
  visit: { id: string; stateVersion: number };
};

const tinyPngBase64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

describe("安全临时恢复方案 HTTP 接口", () => {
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

  async function createAcceptedSafetyWorkOrder(
    session: SandboxSession,
    isolate = true,
  ): Promise<AcceptedSafetyWorkOrder> {
    await switchIdentity(session, "customer_admin");
    const workspaceResponse = await fetch(
      `${apiServer.baseUrl}/api/service-requests`,
      { headers: { cookie: session.cookie } },
    );
    expect(workspaceResponse.status).toBe(200);
    const workspace = await workspaceResponse.json();
    const devices = workspace.devices as Array<{
      id: string;
      ordinal: number;
    }>;
    const excludedDevice = devices.find((device) => device.ordinal === 3);
    if (!excludedDevice) throw new Error("测试沙箱缺少第 3 台设备");

    const requestResponse = await jsonCommand(
      session,
      "/api/service-requests",
      {
        idempotencyKey: randomUUID(),
        deviceId: excludedDevice.id,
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
    expect(engineer).toMatchObject({ eligible: true });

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
    const engineerWorkspaceResponse = await fetch(
      `${apiServer.baseUrl}/api/engineer/service-visits/current`,
      { headers: { cookie: session.cookie } },
    );
    expect(engineerWorkspaceResponse.status).toBe(200);
    const engineerWorkspace = await engineerWorkspaceResponse.json();
    expect(
      engineerWorkspace.currentVisit.temporaryRestorationAvailableDeviceIds,
    ).toHaveLength(3);
    expect(engineerWorkspace.currentVisit.temporaryRestoration).toMatchObject({
      proposal: null,
      proposals: [],
      decision: null,
      lastDecision: null,
    });
    if (!isolate) {
      return {
        requestId: created.request.id,
        workOrder: accepted.workOrder,
        deviceIds: devices.map((device) => device.id),
        excludedDeviceId: excludedDevice.id,
        visit: arrived.visit,
      };
    }
    const isolatedResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/physical-isolations`,
      physicalIsolationPayload(arrived.visit.stateVersion),
    );
    expect(isolatedResponse.status).toBe(201);
    const isolated = await isolatedResponse.json();

    return {
      requestId: created.request.id,
      workOrder: accepted.workOrder,
      deviceIds: devices.map((device) => device.id),
      excludedDeviceId: excludedDevice.id,
      visit: isolated.visit,
    };
  }

  async function proposeTemporaryRestoration(
    session: SandboxSession,
    accepted: AcceptedSafetyWorkOrder,
    overrides: Record<string, unknown> = {},
  ) {
    const availableDeviceIds = accepted.deviceIds.filter(
      (deviceId) => deviceId !== accepted.excludedDeviceId,
    );
    const response = await jsonCommand(
      session,
      `/api/engineer/service-visits/${accepted.visit.id}/temporary-restoration-proposals`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: accepted.visit.stateVersion,
        availableDeviceIds,
        excludedDeviceId: accepted.excludedDeviceId,
        safetyBoundary:
          "第 3 台设备继续停用待检；不得恢复供电、拆机或尝试复位。",
        effectiveScope: "仅其他三台设备可继续正常服务，直至永久恢复方案完成。",
        evidence: "已完成上游断路器断开、上锁挂牌、验电并上传现场隔离证据。",
        ...overrides,
      },
    );
    return { response, payload: await response.json(), availableDeviceIds };
  }

  it("工程师基于已完成物理隔离提出方案，客户接受后停止恢复 SLA 但保持工单开放", async () => {
    const session = await createSession();
    const accepted = await createAcceptedSafetyWorkOrder(session);
    const {
      response: proposalResponse,
      payload: proposalResult,
      availableDeviceIds,
    } = await proposeTemporaryRestoration(session, accepted);
    expect(proposalResponse.status).toBe(201);
    expect(proposalResult).toMatchObject({
      replayed: false,
      proposal: {
        version: 1,
        status: "pending",
        availableDeviceIds,
        excludedDeviceId: accepted.excludedDeviceId,
      },
    });

    await switchIdentity(session, "customer_admin");
    const detailResponse = await fetch(
      `${apiServer.baseUrl}/api/service-requests/${accepted.requestId}`,
      { headers: { cookie: session.cookie } },
    );
    expect(detailResponse.status).toBe(200);
    const pendingDetail = await detailResponse.json();
    expect(pendingDetail.temporaryRestoration.proposal).toMatchObject({
      id: proposalResult.proposal.id,
      version: 1,
      status: "pending",
      availableDeviceIds,
      excludedDeviceId: accepted.excludedDeviceId,
    });
    expect(pendingDetail.timeline).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ eventKey: "temporary-restoration-proposed" }),
      ]),
    );

    const decisionResponse = await jsonCommand(
      session,
      `/api/service-requests/${accepted.requestId}/temporary-restoration-decision`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: proposalResult.proposal.stateVersion,
        decision: "accept",
        rejectionReason: null,
      },
    );
    expect(decisionResponse.status).toBe(200);
    const decisionResult = await decisionResponse.json();
    expect(decisionResult).toMatchObject({
      replayed: false,
      temporaryRestoration: {
        proposal: { status: "accepted", version: 1 },
        decision: { decision: "accepted" },
      },
      request: { status: "submitted" },
      workOrder: { id: accepted.workOrder.id },
      fulfillmentResult: {
        type: "temporary_restoration",
        final: false,
      },
      customerConfirmation: {
        result: "accepted",
        kind: "temporary_restoration",
      },
    });
    expect(decisionResult.sla.restorationStoppedAt).toBe(clock.toISOString());
    expect(decisionResult.sla.responseStoppedAt).toBeNull();
    expect(decisionResult.device.status).toBe("inactive_pending_inspection");
    expect(decisionResult.timeline).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ eventKey: "temporary-restoration-accepted" }),
      ]),
    );

    const facts = await fixture.adminPool.query<{
      proposal_count: string;
      decision_count: string;
      restoration_stopped_at: string | null;
      request_status: string;
      work_order_status: string;
      excluded_device_status: string;
    }>(
      `select
         (select count(*) from app.service_request_temporary_restoration_proposals
          where sandbox_id = $1 and request_id = $2)::text as proposal_count,
         (select count(*) from app.service_request_temporary_restoration_decisions
          where sandbox_id = $1 and request_id = $2)::text as decision_count,
         cycle.restoration_stopped_at::text,
         request.status as request_status,
         work_order.status as work_order_status,
         device.status as excluded_device_status
       from app.service_requests request
       join app.service_sla_cycles cycle
         on cycle.sandbox_id = request.sandbox_id and cycle.request_id = request.id
       join app.service_work_orders work_order
         on work_order.sandbox_id = request.sandbox_id and work_order.request_id = request.id
       join app.installation_devices device
         on device.sandbox_id = request.sandbox_id and device.id = request.device_id
       where request.sandbox_id = $1 and request.id = $2
       order by cycle.cycle_number desc
       limit 1`,
      [session.sandboxId, accepted.requestId],
    );
    expect(facts.rows).toMatchObject([
      {
        proposal_count: "1",
        decision_count: "1",
        restoration_stopped_at: expect.any(String),
        request_status: "submitted",
        work_order_status: "in_service",
        excluded_device_status: "inactive_pending_inspection",
      },
    ]);
    expect(
      new Date(facts.rows[0]?.restoration_stopped_at ?? "").toISOString(),
    ).toBe(clock.toISOString());
  });

  it("客户操作员可以拒绝并保留原因；拒绝后新方案只能形成新的版本", async () => {
    const session = await createSession();
    const accepted = await createAcceptedSafetyWorkOrder(session);
    const first = await proposeTemporaryRestoration(session, accepted);
    expect(first.response.status).toBe(201);

    await switchIdentity(session, "customer_operator");
    const rejectionResponse = await jsonCommand(
      session,
      `/api/service-requests/${accepted.requestId}/temporary-restoration-decision`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: first.payload.proposal.stateVersion,
        decision: "reject",
        rejectionReason: "现场运营需要四台设备同时工作，暂不接受部分恢复边界。",
      },
    );
    expect(rejectionResponse.status).toBe(200);
    const rejected = await rejectionResponse.json();
    expect(rejected).toMatchObject({
      temporaryRestoration: {
        proposal: { version: 1, status: "rejected" },
        decision: {
          decision: "rejected",
          rejectionReason:
            "现场运营需要四台设备同时工作，暂不接受部分恢复边界。",
        },
      },
      fulfillmentResult: null,
      customerConfirmation: {
        result: "rejected",
        kind: "temporary_restoration",
      },
    });
    expect(rejected.sla.restorationStoppedAt).toBeNull();
    expect(rejected.timeline).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ eventKey: "temporary-restoration-rejected" }),
      ]),
    );

    await switchIdentity(session, "engineer");
    const second = await proposeTemporaryRestoration(session, accepted);
    expect(second.response.status).toBe(201);
    expect(second.payload.proposal).toMatchObject({
      version: 2,
      status: "pending",
    });

    const history = await fixture.adminPool.query<{
      version: number;
      status: string;
      rejection_reason: string | null;
    }>(
      `select version, status, rejection_reason
       from app.service_request_temporary_restoration_proposals
       where sandbox_id = $1 and request_id = $2
       order by version`,
      [session.sandboxId, accepted.requestId],
    );
    expect(history.rows).toEqual([
      {
        version: 1,
        status: "rejected",
        rejection_reason:
          "现场运营需要四台设备同时工作，暂不接受部分恢复边界。",
      },
      { version: 2, status: "pending", rejection_reason: null },
    ]);
    await expect(
      fixture.adminPool.query(
        `update app.service_request_temporary_restoration_proposals
         set effective_scope = '不能改写已经展示给客户的旧方案'
         where sandbox_id = $1 and id = $2`,
        [session.sandboxId, first.payload.proposal.id],
      ),
    ).rejects.toThrow(/WEILU_TEMPORARY_RESTORATION_PROPOSAL_IMMUTABLE/);
  });

  it("没有完成物理隔离不能提出方案，主管和工程师不能代办客户决定，陈旧版本被拒绝", async () => {
    const session = await createSession();
    const arrived = await createAcceptedSafetyWorkOrder(session, false);
    const noIsolation = await proposeTemporaryRestoration(session, arrived);
    expect(noIsolation.response.status).toBe(422);
    expect(noIsolation.payload).toMatchObject({
      error: "invalid_fulfillment_path",
    });

    const readySession = await createSession();
    const ready = await createAcceptedSafetyWorkOrder(readySession);
    const proposal = await proposeTemporaryRestoration(readySession, ready);
    expect(proposal.response.status).toBe(201);

    await switchIdentity(readySession, "supervisor");
    const supervisorDecision = await jsonCommand(
      readySession,
      `/api/service-requests/${ready.requestId}/temporary-restoration-decision`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: proposal.payload.proposal.stateVersion,
        decision: "accept",
        rejectionReason: null,
      },
    );
    expect(supervisorDecision.status).toBe(403);

    await switchIdentity(readySession, "engineer");
    const engineerDecision = await jsonCommand(
      readySession,
      `/api/service-requests/${ready.requestId}/temporary-restoration-decision`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: proposal.payload.proposal.stateVersion,
        decision: "accept",
        rejectionReason: null,
      },
    );
    expect(engineerDecision.status).toBe(403);

    await switchIdentity(readySession, "customer_admin");
    const staleDecision = await jsonCommand(
      readySession,
      `/api/service-requests/${ready.requestId}/temporary-restoration-decision`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: proposal.payload.proposal.stateVersion + 1,
        decision: "accept",
        rejectionReason: null,
      },
    );
    expect(staleDecision.status).toBe(409);
  });

  it("同一方案的并发接受与拒绝只有一个决定生效", async () => {
    const session = await createSession();
    const accepted = await createAcceptedSafetyWorkOrder(session);
    const proposal = await proposeTemporaryRestoration(session, accepted);
    expect(proposal.response.status).toBe(201);
    await switchIdentity(session, "customer_admin");

    const expectedVersion = proposal.payload.proposal.stateVersion;
    const responses = await Promise.all([
      jsonCommand(
        session,
        `/api/service-requests/${accepted.requestId}/temporary-restoration-decision`,
        {
          idempotencyKey: randomUUID(),
          expectedVersion,
          decision: "accept",
          rejectionReason: null,
        },
      ),
      jsonCommand(
        session,
        `/api/service-requests/${accepted.requestId}/temporary-restoration-decision`,
        {
          idempotencyKey: randomUUID(),
          expectedVersion,
          decision: "reject",
          rejectionReason: "需要先确认四台设备的共同运行安排。",
        },
      ),
    ]);
    expect(
      responses
        .map((response) => response.status)
        .sort((left, right) => left - right),
    ).toEqual([200, 409]);
    const resultBodies = await Promise.all(
      responses.map((response) => response.json()),
    );
    expect(
      resultBodies.filter((body) => body.temporaryRestoration),
    ).toHaveLength(1);

    const decisions = await fixture.adminPool.query<{ count: string }>(
      `select count(*)::text as count
       from app.service_request_temporary_restoration_decisions
       where sandbox_id = $1 and request_id = $2`,
      [session.sandboxId, accepted.requestId],
    );
    expect(decisions.rows).toEqual([{ count: "1" }]);
  });

  it("同一决定的重复请求幂等重放，换载荷不能复用原键", async () => {
    const session = await createSession();
    const accepted = await createAcceptedSafetyWorkOrder(session);
    const proposal = await proposeTemporaryRestoration(session, accepted);
    expect(proposal.response.status).toBe(201);
    await switchIdentity(session, "customer_admin");
    const idempotencyKey = randomUUID();
    const body = {
      idempotencyKey,
      expectedVersion: proposal.payload.proposal.stateVersion,
      decision: "accept" as const,
      rejectionReason: null,
    };
    const first = await jsonCommand(
      session,
      `/api/service-requests/${accepted.requestId}/temporary-restoration-decision`,
      body,
    );
    expect(first.status).toBe(200);
    const firstPayload = await first.json();
    const replay = await jsonCommand(
      session,
      `/api/service-requests/${accepted.requestId}/temporary-restoration-decision`,
      body,
    );
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toMatchObject({
      replayed: true,
      completedAt: firstPayload.completedAt,
      proposal: { id: firstPayload.proposal.id, status: "accepted" },
    });

    const mismatch = await jsonCommand(
      session,
      `/api/service-requests/${accepted.requestId}/temporary-restoration-decision`,
      {
        ...body,
        decision: "reject",
        rejectionReason: "不能改变已经完成的客户决定。",
      },
    );
    expect(mismatch.status).toBe(409);
    await expect(mismatch.json()).resolves.toMatchObject({
      error: "idempotency_payload_mismatch",
    });
  });
});
