import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createSandboxApi } from "@/src/server/sandbox/api";
import { submitServiceRequestFromResult } from "@/src/server/db/sandbox-statements";
import { noPrivateFilesCleaner } from "@/src/server/sandbox/cleanup";
import { SandboxNotFoundError } from "@/src/server/sandbox/types";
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

describe("客户服务请求与安全处置 HTTP 接口", () => {
  let fixture: PostgresFixture;
  let apiServer: ApiServer;
  let clock = new Date("2026-08-11T02:30:00.000Z");
  const tinyPngBase64 =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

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

  async function readWorkspace(session: SandboxSession) {
    const response = await fetch(`${apiServer.baseUrl}/api/service-requests`, {
      headers: { cookie: session.cookie },
    });
    expect(response.status).toBe(200);
    return response.json();
  }

  async function createRemoteServiceRequest(session: SandboxSession) {
    await switchIdentity(session, "customer_operator");
    const workspace = await readWorkspace(session);
    const acceptedResponse = await jsonCommand(
      session,
      "/api/service-requests",
      {
        idempotencyKey: randomUUID(),
        deviceId: workspace.devices[1].id,
        symptoms: ["intermittent_charging"],
        description: "设备充电过程偶发中断，当前没有观察到安全危险症状。",
        attachments: [],
      },
    );
    expect(acceptedResponse.status).toBe(201);
    const accepted = await acceptedResponse.json();

    await switchIdentity(session, "dispatch");
    const firstResponse = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${accepted.request.id}/first-response`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: accepted.request.stateVersion,
        channel: "portal_follow_up",
        summary: "已通过门户回访客户，确认当前没有焦味、冒烟或触电风险。",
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
    return triageResponse.json();
  }

  async function submitRemoteServiceRecord(
    session: SandboxSession,
    triaged: { request: { id: string; stateVersion: number } },
  ) {
    await switchIdentity(session, "engineer");
    const response = await jsonCommand(
      session,
      `/api/engineer/service-requests/${triaged.request.id}/remote-records`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: triaged.request.stateVersion,
        customerSymptoms:
          "客户反馈充电约十分钟后偶发中断，重新插枪可短暂恢复。",
        guidanceSteps: [
          {
            instruction: "在设备待机状态下重新插紧充电枪，并观察指示灯一分钟。",
            visibility: "customer_visible",
          },
          {
            instruction: "核对 MC-AC7 远程指导清单，未发现需要现场测试的征兆。",
            visibility: "internal",
          },
        ],
        customerFeedback: "客户按步骤操作后连续试充十五分钟，暂未再次中断。",
        durationMinutes: 18,
        correctionOfRecordId: null,
        correctionReason: null,
      },
    );
    expect(response.status).toBe(201);
    return response.json();
  }

  it("客户成员只读取当前客户站点与设备，并分开展示设备、质保、合同和有效请求", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_admin");

    const response = await fetch(`${apiServer.baseUrl}/api/service-requests`, {
      headers: { cookie: session.cookie },
    });

    expect(response.status).toBe(200);
    const workspace = await response.json();
    expect(workspace.identity).toMatchObject({
      identityKey: "customer_admin",
      customerKey: "qingcheng-yunqili",
    });
    expect(workspace.sites).toEqual([
      expect.objectContaining({
        customerKey: "qingcheng-yunqili",
        name: "青城云栖里民宿停车区",
      }),
    ]);
    expect(workspace.devices).toHaveLength(4);
    expect(workspace.devices).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ordinal: 3,
          status: "active",
          deviceWarranty: expect.objectContaining({ status: "active" }),
          installationWarranty: expect.objectContaining({ status: "active" }),
          serviceEntitlement: expect.objectContaining({
            serviceLevel: "priority",
            contractStatus: "active",
          }),
          activeRequest: null,
        }),
      ]),
    );
    expect(
      workspace.devices.every(
        (device: { customerKey: string }) =>
          device.customerKey === "qingcheng-yunqili",
      ),
    ).toBe(true);
  });

  it("焦味请求原子冻结权益并形成停用待检、安全事实、双 SLA、紧急工单和通知", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_admin");
    const workspace = await readWorkspace(session);
    const device = workspace.devices.find(
      (candidate: { ordinal: number }) => candidate.ordinal === 3,
    );

    const response = await jsonCommand(session, "/api/service-requests", {
      idempotencyKey: randomUUID(),
      deviceId: device.id,
      symptoms: ["burning_smell", "charging_stopped"],
      description: "充电中闻到明显焦味，随后停止充电，已停止操作设备。",
      attachments: [
        {
          name: "第3台设备焦味现场.png",
          mediaType: "image/png",
          sizeBytes: Buffer.from(tinyPngBase64, "base64").byteLength,
          contentBase64: tinyPngBase64,
        },
      ],
    });

    expect(response.status).toBe(201);
    const result = await response.json();
    expect(result).toMatchObject({
      replayed: false,
      existingActiveRequest: false,
      request: {
        status: "submitted",
        severity: "safety_hazard",
        priority: "emergency",
        symptoms: ["burning_smell", "charging_stopped"],
        description: "充电中闻到明显焦味，随后停止充电，已停止操作设备。",
        attachments: [
          expect.objectContaining({
            name: "第3台设备焦味现场.png",
            visibility: "private",
            immutable: true,
            downloadUrl: expect.stringContaining(
              `/api/service-requests/${result.request.id}/attachments/`,
            ),
          }),
        ],
      },
      device: {
        id: device.id,
        status: "inactive_pending_inspection",
        remotePowerState: "unknown",
      },
      entitlementSnapshot: {
        serviceLevel: "priority",
        contractId: device.serviceEntitlement.contractId,
        contractVersionNumber: 1,
        serviceCalendarVersion: "priority-v1",
        warrantyDeterminesRepairCost: true,
        immutable: true,
      },
      sla: {
        responseTargetMinutes: 15,
        restorationTargetMinutes: 480,
        appliedCalendarVersion: "safety-24x7-v1",
      },
      safetyHazard: {
        hazardType: "electrical_fire_risk",
        status: "open",
      },
      workOrder: {
        status: "pending_dispatch",
        emergency: true,
      },
      safetyGuidance: {
        remoteDisconnectionClaimed: false,
      },
    });
    expect(result.request.acceptedAt).toBe(result.sla.startedAt);
    expect(result.request.acceptedAt).toBe(result.sla.responseStartedAt);
    expect(result.request.acceptedAt).toBe(result.sla.restorationStartedAt);

    const attachmentResponse = await fetch(
      `${apiServer.baseUrl}${result.request.attachments[0].downloadUrl}`,
      { headers: { cookie: session.cookie } },
    );
    expect(attachmentResponse.status).toBe(200);
    expect(attachmentResponse.headers.get("content-type")).toBe("image/png");
    expect((await attachmentResponse.arrayBuffer()).byteLength).toBeGreaterThan(
      0,
    );

    const detailResponse = await fetch(
      `${apiServer.baseUrl}/api/service-requests/${result.request.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(detailResponse.status).toBe(200);
    await expect(detailResponse.json()).resolves.toMatchObject({
      request: { id: result.request.id, status: "submitted" },
      device: { status: "inactive_pending_inspection" },
      workOrder: { status: "pending_dispatch" },
      fulfillmentResult: null,
      customerConfirmation: null,
      sla: {
        responseTargetMinutes: 15,
        restorationTargetMinutes: 480,
      },
      timeline: expect.arrayContaining([
        expect.objectContaining({ eventKey: "service-request-accepted" }),
        expect.objectContaining({ eventKey: "safety-hazard-recorded" }),
        expect.objectContaining({ eventKey: "emergency-work-order-created" }),
      ]),
    });

    const facts = await fixture.adminPool.query<{
      hazards: string;
      work_orders: string;
      notifications: string;
      delivered_notifications: string;
      audits: string;
      timelines: string;
    }>(
      `select
         (select count(*) from app.service_safety_hazards where sandbox_id = $1) as hazards,
         (select count(*) from app.service_work_orders where sandbox_id = $1) as work_orders,
         (select count(*) from app.service_notification_outbox where sandbox_id = $1) as notifications,
         (select count(*) from app.service_notifications where sandbox_id = $1) as delivered_notifications,
         (select count(*) from app.service_request_audit_events where sandbox_id = $1) as audits,
         (select count(*) from app.service_request_timeline_events where sandbox_id = $1) as timelines`,
      [session.sandboxId],
    );
    expect(facts.rows[0]).toEqual({
      hazards: "1",
      work_orders: "1",
      notifications: "2",
      delivered_notifications: "2",
      audits: "1",
      timelines: "3",
    });

    const crossSandbox = await createSession();
    await switchIdentity(crossSandbox, "customer_admin");
    const crossSandboxAttachment = await fetch(
      `${apiServer.baseUrl}${result.request.attachments[0].downloadUrl}`,
      { headers: { cookie: crossSandbox.cookie } },
    );
    expect(crossSandboxAttachment.status).toBe(404);

    const dispatch = await createSession();
    await switchIdentity(dispatch, "dispatch");
    const dispatchAttachment = await fetch(
      `${apiServer.baseUrl}${result.request.attachments[0].downloadUrl}`,
      { headers: { cookie: dispatch.cookie } },
    );
    expect(dispatchAttachment.status).toBe(403);

    await fixture.adminPool.query(
      `update app.sandbox_sessions
       set created_at = $2::timestamptz - interval '2 seconds',
           expires_at = $2::timestamptz - interval '1 second'
       where sandbox_id = $1`,
      [session.sandboxId, clock.toISOString()],
    );
    const expiredAttachment = await fetch(
      `${apiServer.baseUrl}${result.request.attachments[0].downloadUrl}`,
      { headers: { cookie: session.cookie } },
    );
    expect(expiredAttachment.status).toBe(404);
  });

  it("相同幂等键和载荷返回原受理结果，不同载荷拒绝复用", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_operator");
    const workspace = await readWorkspace(session);
    const device = workspace.devices[2];
    const idempotencyKey = randomUUID();
    const payload = {
      idempotencyKey,
      deviceId: device.id,
      symptoms: ["burning_smell", "charging_stopped"],
      description: "焦味后停止充电。",
      attachments: [],
    };

    const first = await jsonCommand(session, "/api/service-requests", payload);
    const replay = await jsonCommand(session, "/api/service-requests", payload);
    const mismatch = await jsonCommand(session, "/api/service-requests", {
      ...payload,
      description: "同一个键改成另一段说明。",
    });

    expect(first.status).toBe(201);
    expect(replay.status).toBe(200);
    expect(mismatch.status).toBe(409);
    const firstResult = await first.json();
    const replayResult = await replay.json();
    expect(replayResult).toMatchObject({
      replayed: true,
      existingActiveRequest: false,
      request: { id: firstResult.request.id },
    });
    await expect(mismatch.json()).resolves.toMatchObject({
      error: "idempotency_payload_mismatch",
    });
    const count = await fixture.adminPool.query<{ requests: string }>(
      `select count(*) as requests
       from app.service_requests
       where sandbox_id = $1`,
      [session.sandboxId],
    );
    expect(count.rows[0].requests).toBe("1");
  });

  it("普通有效请求补报安全症状时原子升级同一履约链", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_admin");
    const workspace = await readWorkspace(session);
    const device = workspace.devices[2];

    const ordinary = await jsonCommand(session, "/api/service-requests", {
      idempotencyKey: randomUUID(),
      deviceId: device.id,
      symptoms: ["charging_stopped"],
      description: "设备停止充电，现场暂未发现明显异味。",
      attachments: [],
    });
    expect(ordinary.status).toBe(201);
    const ordinaryResult = await ordinary.json();

    const safety = await jsonCommand(session, "/api/service-requests", {
      idempotencyKey: randomUUID(),
      deviceId: device.id,
      symptoms: ["burning_smell", "charging_stopped"],
      description: "随后闻到明显焦味，已经停止使用并远离设备。",
      attachments: [
        {
          name: "后续焦味现场.png",
          mediaType: "image/png",
          sizeBytes: Buffer.from(tinyPngBase64, "base64").byteLength,
          contentBase64: tinyPngBase64,
        },
      ],
    });
    expect(safety.status).toBe(200);
    const safetyResult = await safety.json();
    expect(safetyResult).toMatchObject({
      existingActiveRequest: true,
      request: {
        id: ordinaryResult.request.id,
        severity: "safety_hazard",
        priority: "emergency",
        stateVersion: 2,
        description: "设备停止充电，现场暂未发现明显异味。",
        attachments: [],
      },
      safetySupplement: {
        previousSeverity: "unavailable",
        description: "随后闻到明显焦味，已经停止使用并远离设备。",
        attachments: [
          expect.objectContaining({
            name: "后续焦味现场.png",
            immutable: true,
          }),
        ],
        immutable: true,
      },
      device: { status: "inactive_pending_inspection" },
      safetyHazard: { status: "open" },
      workOrder: { emergency: true },
      sla: {
        cycleNumber: 1,
        responseTargetMinutes: ordinaryResult.sla.responseTargetMinutes,
        restorationTargetMinutes: ordinaryResult.sla.restorationTargetMinutes,
        appliedCalendarVersion: ordinaryResult.sla.appliedCalendarVersion,
      },
    });
    expect(safetyResult.supplements[0].attachments).toEqual(
      safetyResult.safetySupplement.attachments,
    );

    const facts = await fixture.adminPool.query<{
      requests: string;
      hazards: string;
      work_orders: string;
      notifications: string;
    }>(
      `select
         (select count(*) from app.service_requests where sandbox_id = $1) as requests,
         (select count(*) from app.service_safety_hazards where sandbox_id = $1) as hazards,
         (select count(*) from app.service_work_orders where sandbox_id = $1) as work_orders,
         (select count(*) from app.service_notification_outbox where sandbox_id = $1) as notifications`,
      [session.sandboxId],
    );
    expect(facts.rows[0]).toEqual({
      requests: "1",
      hazards: "1",
      work_orders: "1",
      notifications: "2",
    });
    const cycles = await fixture.adminPool.query<{
      cycle_number: number;
      response_target_minutes: number;
      restoration_target_minutes: number;
      applied_calendar_version: string;
    }>(
      `select cycle_number, response_target_minutes,
         restoration_target_minutes, applied_calendar_version
       from app.service_sla_cycles
       where sandbox_id = $1 and request_id = $2
       order by cycle_number`,
      [session.sandboxId, ordinaryResult.request.id],
    );
    expect(cycles.rows).toEqual([
      {
        cycle_number: 1,
        response_target_minutes: 60,
        restoration_target_minutes: 480,
        applied_calendar_version: "priority-v1",
      },
    ]);
    const audit = await fixture.adminPool.query<{
      after_snapshot: Record<string, unknown>;
      supervisor_body: string;
    }>(
      `select audit.after_snapshot,
         (select notification.body
          from app.service_notification_outbox notification
          where notification.sandbox_id = audit.sandbox_id
            and notification.request_id = audit.request_id
            and notification.event_key = 'safety-hazard-accepted'
            and notification.recipient_identity_key = 'supervisor')
           as supervisor_body
       from app.service_request_audit_events audit
       where audit.sandbox_id = $1
         and audit.request_id = $2
         and audit.action_key = 'escalate-safety'`,
      [session.sandboxId, ordinaryResult.request.id],
    );
    expect(audit.rows[0].after_snapshot).toEqual({
      requestId: ordinaryResult.request.id,
      stateVersion: 2,
      supplementVersion: 1,
      severityBefore: "unavailable",
      severityAfter: "safety_hazard",
    });
    expect(audit.rows[0].supervisor_body).toContain("原受理 SLA 承诺保持不变");
  });

  it("客户补充形成新版本并保留原始报告、提交来源与客户可见证据", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_operator");
    const workspace = await readWorkspace(session);
    const device = workspace.devices[0];
    const original = await jsonCommand(session, "/api/service-requests", {
      idempotencyKey: randomUUID(),
      deviceId: device.id,
      symptoms: ["intermittent_charging"],
      description: "原始报告：充电过程偶尔中断，重新连接后可以继续。",
      attachments: [],
    });
    expect(original.status).toBe(201);
    const originalResult = await original.json();

    const supplement = await jsonCommand(
      session,
      `/api/service-requests/${originalResult.request.id}/supplements`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: originalResult.request.stateVersion,
        symptoms: ["unusual_noise"],
        description: "补充报告：今天再次中断时听到持续异响，已停止继续尝试。",
        attachments: [
          {
            name: "补充异响现场.png",
            mediaType: "image/png",
            sizeBytes: Buffer.from(tinyPngBase64, "base64").byteLength,
            contentBase64: tinyPngBase64,
          },
        ],
      },
    );

    expect(supplement.status).toBe(200);
    const result = await supplement.json();
    expect(result).toMatchObject({
      replayed: false,
      request: {
        id: originalResult.request.id,
        stateVersion: 2,
        symptoms: ["intermittent_charging"],
        description: "原始报告：充电过程偶尔中断，重新连接后可以继续。",
      },
      supplements: [
        {
          version: 1,
          source: "customer_portal",
          symptoms: ["unusual_noise"],
          description: "补充报告：今天再次中断时听到持续异响，已停止继续尝试。",
          submittedBy: {
            identityKey: "customer_operator",
            displayName: "唐唯",
          },
          attachments: [
            expect.objectContaining({
              name: "补充异响现场.png",
              visibility: "private",
              immutable: true,
            }),
          ],
          immutable: true,
        },
      ],
    });
    expect(result.request.attachments).toEqual([]);
    expect(result.request.description).toBe(originalResult.request.description);

    const attachment = await fetch(
      `${apiServer.baseUrl}${result.supplements[0].attachments[0].downloadUrl}`,
      { headers: { cookie: session.cookie } },
    );
    expect(attachment.status).toBe(200);
  });

  it("客户补充命令拒绝陈旧版本，并安全回放相同键、拒绝同键异载荷", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_operator");
    const workspace = await readWorkspace(session);
    const original = await jsonCommand(session, "/api/service-requests", {
      idempotencyKey: randomUUID(),
      deviceId: workspace.devices[0].id,
      symptoms: ["intermittent_charging"],
      description: "设备偶发中断，先保留原始报告。",
      attachments: [],
    });
    const originalResult = await original.json();
    const path = `/api/service-requests/${originalResult.request.id}/supplements`;
    const stale = await jsonCommand(session, path, {
      idempotencyKey: randomUUID(),
      expectedVersion: 99,
      symptoms: ["unusual_noise"],
      description: "这条补充使用了陈旧版本。",
      attachments: [],
    });
    expect(stale.status).toBe(409);
    await expect(stale.json()).resolves.toMatchObject({
      error: "service_request_changed",
    });

    const idempotencyKey = randomUUID();
    const payload = {
      idempotencyKey,
      expectedVersion: originalResult.request.stateVersion,
      symptoms: ["unusual_noise"],
      description: "补充记录持续异响，等待进一步检查。",
      attachments: [],
    };
    const first = await jsonCommand(session, path, payload);
    const replay = await jsonCommand(session, path, payload);
    const mismatch = await jsonCommand(session, path, {
      ...payload,
      description: "复用相同幂等键但修改了说明。",
    });
    expect(first.status).toBe(200);
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toMatchObject({
      replayed: true,
      request: { id: originalResult.request.id, stateVersion: 2 },
      supplements: [{ version: 1 }],
    });
    expect(mismatch.status).toBe(409);
    await expect(mismatch.json()).resolves.toMatchObject({
      error: "idempotency_payload_mismatch",
    });

    const persisted = await fixture.adminPool.query<{
      supplements: string;
      after_snapshot: Record<string, unknown>;
    }>(
      `select
         (select count(*)::text
          from app.service_request_supplements
          where sandbox_id = $1 and request_id = $2) as supplements,
         audit.after_snapshot
       from app.service_request_audit_events audit
       where audit.sandbox_id = $1
         and audit.request_id = $2
         and audit.action_key = 'supplement'`,
      [session.sandboxId, originalResult.request.id],
    );
    expect(persisted.rows[0]).toMatchObject({
      supplements: "1",
      after_snapshot: {
        requestId: originalResult.request.id,
        stateVersion: 2,
        supplementVersion: 1,
        severityBefore: "degraded",
        severityAfter: "degraded",
      },
    });
    expect(JSON.stringify(persisted.rows[0].after_snapshot)).not.toMatch(
      /phone|email|attachments/i,
    );
  });

  it("客户补充安全症状会升级同一请求并且后续普通补充不能降级安全历史", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_admin");
    const workspace = await readWorkspace(session);
    const device = workspace.devices[1];
    const original = await jsonCommand(session, "/api/service-requests", {
      idempotencyKey: randomUUID(),
      deviceId: device.id,
      symptoms: ["intermittent_charging"],
      description: "充电时偶发中断，当前未观察到安全症状。",
      attachments: [],
    });
    const originalResult = await original.json();

    const escalation = await jsonCommand(
      session,
      `/api/service-requests/${originalResult.request.id}/supplements`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: 1,
        symptoms: ["burning_smell"],
        description: "刚才再次尝试时闻到焦味，已立即停止使用并远离设备。",
        attachments: [],
      },
    );
    expect(escalation.status).toBe(200);
    const escalated = await escalation.json();
    expect(escalated).toMatchObject({
      request: {
        id: originalResult.request.id,
        stateVersion: 2,
        severity: "safety_hazard",
        priority: "emergency",
      },
      device: { status: "inactive_pending_inspection" },
      safetyHazard: { status: "open" },
      workOrder: { emergency: true, status: "pending_dispatch" },
      sla: {
        cycleNumber: 1,
        responseTargetMinutes: originalResult.sla.responseTargetMinutes,
        restorationTargetMinutes: originalResult.sla.restorationTargetMinutes,
        appliedCalendarVersion: originalResult.sla.appliedCalendarVersion,
      },
      supplements: [
        {
          version: 1,
          severityBefore: "degraded",
          severityAfter: "safety_hazard",
        },
      ],
    });

    const later = await jsonCommand(
      session,
      `/api/service-requests/${originalResult.request.id}/supplements`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: 2,
        symptoms: ["other"],
        description: "补充现场已保持人员远离，等待服务团队安排检查。",
        attachments: [],
      },
    );
    expect(later.status).toBe(200);
    await expect(later.json()).resolves.toMatchObject({
      request: {
        stateVersion: 3,
        severity: "safety_hazard",
        priority: "emergency",
      },
      device: { status: "inactive_pending_inspection" },
      safetyHazard: { status: "open" },
      workOrder: { emergency: true },
      sla: {
        cycleNumber: 1,
        appliedCalendarVersion: originalResult.sla.appliedCalendarVersion,
      },
      supplements: [
        { version: 1, severityAfter: "safety_hazard" },
        {
          version: 2,
          severityBefore: "safety_hazard",
          severityAfter: "safety_hazard",
        },
      ],
    });
    const cycles = await fixture.adminPool.query<{ count: string }>(
      `select count(*)::text as count
       from app.service_sla_cycles
       where sandbox_id = $1 and request_id = $2`,
      [session.sandboxId, originalResult.request.id],
    );
    expect(cycles.rows[0].count).toBe("1");
  });

  it("客户操作员提出取消意愿后立即停止尚未结束的 SLA 并在无现场责任时直接取消", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_operator");
    const workspace = await readWorkspace(session);
    const accepted = await jsonCommand(session, "/api/service-requests", {
      idempotencyKey: randomUUID(),
      deviceId: workspace.devices[0].id,
      symptoms: ["charging_stopped"],
      description: "设备当前无法充电，先提交服务请求等待进一步安排。",
      attachments: [],
    });
    const request = await accepted.json();

    const path = `/api/service-requests/${request.request.id}/cancellation`;
    const stale = await jsonCommand(session, path, {
      idempotencyKey: randomUUID(),
      expectedVersion: 99,
      reason: "现场已经决定暂不继续本次服务，请停止当前安排。",
    });
    expect(stale.status).toBe(409);
    await expect(stale.json()).resolves.toMatchObject({
      error: "service_request_changed",
    });

    const idempotencyKey = randomUUID();
    const payload = {
      idempotencyKey,
      expectedVersion: request.request.stateVersion,
      reason: "现场已经决定暂不继续本次服务，请停止当前安排。",
    };
    const cancelled = await jsonCommand(session, path, payload);

    expect(cancelled.status).toBe(200);
    await expect(cancelled.json()).resolves.toMatchObject({
      replayed: false,
      request: { status: "cancelled", stateVersion: 2 },
      cancellation: {
        status: "completed",
        reason: "现场已经决定暂不继续本次服务，请停止当前安排。",
        blockers: [],
        requestedBy: {
          identityKey: "customer_operator",
          displayName: "唐唯",
        },
      },
      sla: {
        responseResult: "cancelled",
        restorationResult: "cancelled",
      },
      fulfillmentResult: {
        type: "customer_cancelled",
        final: true,
      },
      customerConfirmation: { result: "not_applicable" },
    });

    const facts = await fixture.adminPool.query<{
      response_stopped_at: Date | null;
      restoration_stopped_at: Date | null;
    }>(
      `select response_stopped_at, restoration_stopped_at
       from app.service_sla_cycles
       where sandbox_id = $1 and request_id = $2`,
      [session.sandboxId, request.request.id],
    );
    expect(facts.rows[0].response_stopped_at?.toISOString()).toBe(
      clock.toISOString(),
    );
    expect(facts.rows[0].restoration_stopped_at?.toISOString()).toBe(
      clock.toISOString(),
    );

    const replay = await jsonCommand(session, path, payload);
    const mismatch = await jsonCommand(session, path, {
      ...payload,
      reason: "复用相同幂等键但修改取消原因。",
    });
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toMatchObject({
      replayed: true,
      request: { id: request.request.id, status: "cancelled" },
    });
    expect(mismatch.status).toBe(409);
    await expect(mismatch.json()).resolves.toMatchObject({
      error: "idempotency_payload_mismatch",
    });

    const audit = await fixture.adminPool.query<{
      after_snapshot: Record<string, unknown>;
    }>(
      `select after_snapshot
       from app.service_request_audit_events
       where sandbox_id = $1 and request_id = $2 and action_key = 'cancel'`,
      [session.sandboxId, request.request.id],
    );
    expect(audit.rows[0].after_snapshot).toEqual({
      requestId: request.request.id,
      stateVersion: 2,
      status: "cancelled",
      blockers: [],
    });
  });

  it("已有安全现场工作时保留取消处理中和明确的安全处置阻塞", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_admin");
    const workspace = await readWorkspace(session);
    const accepted = await jsonCommand(session, "/api/service-requests", {
      idempotencyKey: randomUUID(),
      deviceId: workspace.devices[2].id,
      symptoms: ["burning_smell", "charging_stopped"],
      description: "设备出现焦味并停止充电，已经停止使用并保持人员远离。",
      attachments: [],
    });
    const request = await accepted.json();

    const cancellation = await jsonCommand(
      session,
      `/api/service-requests/${request.request.id}/cancellation`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: request.request.stateVersion,
        reason: "客户不再要求继续一般维修，但请先完成安全处置和现场责任核对。",
      },
    );

    expect(cancellation.status).toBe(200);
    await expect(cancellation.json()).resolves.toMatchObject({
      request: { status: "cancellation_pending", stateVersion: 2 },
      cancellation: {
        status: "pending",
        blockers: ["safety_disposition", "field_work"],
      },
      sla: {
        responseResult: "cancelled",
        restorationResult: "cancelled",
      },
      safetyHazard: { status: "open" },
      workOrder: { status: "pending_dispatch", emergency: true },
      fulfillmentResult: null,
      customerConfirmation: null,
    });
    const reloadedWorkspace = await readWorkspace(session);
    expect(
      reloadedWorkspace.devices.find(
        (device: { id: string }) => device.id === workspace.devices[2].id,
      )?.activeRequest,
    ).toMatchObject({
      id: request.request.id,
      status: "cancellation_pending",
    });
  });

  it("已有现场工作历史或未完成备件核对时都不会提前形成最终取消", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_admin");
    const workspace = await readWorkspace(session);

    const fieldAccepted = await jsonCommand(session, "/api/service-requests", {
      idempotencyKey: randomUUID(),
      deviceId: workspace.devices[0].id,
      symptoms: ["burning_smell"],
      description: "先形成安全现场工作，再验证完成后的现场责任仍需主管收口。",
      attachments: [],
    });
    const fieldRequest = await fieldAccepted.json();
    await fixture.adminPool.query(
      `update app.service_safety_hazards
       set status = 'cleared'
       where sandbox_id = $1 and request_id = $2`,
      [session.sandboxId, fieldRequest.request.id],
    );
    await fixture.adminPool.query(
      `update app.service_work_orders
       set status = 'completed'
       where sandbox_id = $1 and request_id = $2`,
      [session.sandboxId, fieldRequest.request.id],
    );
    const fieldCancellation = await jsonCommand(
      session,
      `/api/service-requests/${fieldRequest.request.id}/cancellation`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: fieldRequest.request.stateVersion,
        reason: "现场工作虽已完成，仍请主管核对既有责任后结束。",
      },
    );
    expect(fieldCancellation.status).toBe(200);
    await expect(fieldCancellation.json()).resolves.toMatchObject({
      request: { status: "cancellation_pending" },
      cancellation: { status: "pending", blockers: ["field_work"] },
      fulfillmentResult: null,
    });

    const partsAccepted = await jsonCommand(session, "/api/service-requests", {
      idempotencyKey: randomUUID(),
      deviceId: workspace.devices[1].id,
      symptoms: ["charging_stopped"],
      description: "设备无法充电，后续已有备件发放责任需要核对。",
      attachments: [],
    });
    const partsRequest = await partsAccepted.json();
    await fixture.adminPool.query(
      `with responsibility as (
         insert into app.service_request_parts_responsibilities (
           sandbox_id, request_id, reference, issued_quantity, recorded_at
         ) values ($1, $2, 'ISSUE-TEST-001', 2, $3)
         returning id
       )
       insert into app.service_request_parts_reconciliation_entries (
         sandbox_id, responsibility_id, disposition, quantity_delta,
         reference, recorded_by_identity_key, recorded_at
       )
       select $1, responsibility.id, 'used', 1,
         'USE-TEST-001', 'engineer', $3
       from responsibility`,
      [session.sandboxId, partsRequest.request.id, clock.toISOString()],
    );
    const partsCancellation = await jsonCommand(
      session,
      `/api/service-requests/${partsRequest.request.id}/cancellation`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: partsRequest.request.stateVersion,
        reason: "客户希望停止服务，但请先核对已发放备件的剩余责任。",
      },
    );
    expect(partsCancellation.status).toBe(200);
    await expect(partsCancellation.json()).resolves.toMatchObject({
      request: { status: "cancellation_pending" },
      cancellation: {
        status: "pending",
        blockers: ["parts_reconciliation"],
      },
      workOrder: null,
      fulfillmentResult: null,
    });

    const reconciledAccepted = await jsonCommand(
      session,
      "/api/service-requests",
      {
        idempotencyKey: randomUUID(),
        deviceId: workspace.devices[2].id,
        symptoms: ["charging_stopped"],
        description: "设备无法充电，但已发放备件已经完成退回验收。",
        attachments: [],
      },
    );
    const reconciledRequest = await reconciledAccepted.json();
    await fixture.adminPool.query(
      `with responsibility as (
         insert into app.service_request_parts_responsibilities (
           sandbox_id, request_id, reference, issued_quantity, recorded_at
         ) values ($1, $2, 'ISSUE-TEST-002', 1, $3)
         returning id
       )
       insert into app.service_request_parts_reconciliation_entries (
         sandbox_id, responsibility_id, disposition, quantity_delta,
         reference, recorded_by_identity_key, recorded_at
       )
       select $1, responsibility.id, 'return_accepted', 1,
         'RETURN-TEST-002', 'warehouse', $3
       from responsibility`,
      [session.sandboxId, reconciledRequest.request.id, clock.toISOString()],
    );
    const reconciledCancellation = await jsonCommand(
      session,
      `/api/service-requests/${reconciledRequest.request.id}/cancellation`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: reconciledRequest.request.stateVersion,
        reason: "备件责任已经通过仓库退回验收核对完成，请结束本次服务。",
      },
    );
    expect(reconciledCancellation.status).toBe(200);
    await expect(reconciledCancellation.json()).resolves.toMatchObject({
      request: { status: "cancelled" },
      cancellation: { status: "completed", blockers: [] },
      fulfillmentResult: { type: "customer_cancelled", final: true },
    });
  });

  it("调度协助报修保留报告联系人、来源渠道与罗宁代录身份快照", async () => {
    const session = await createSession();
    await switchIdentity(session, "dispatch");
    const optionsResponse = await fetch(
      `${apiServer.baseUrl}/api/service-requests/assisted-options`,
      { headers: { cookie: session.cookie } },
    );
    expect(optionsResponse.status).toBe(200);
    const options = await optionsResponse.json();
    expect(options.identity).toMatchObject({
      identityKey: "dispatch",
      displayName: "罗宁",
    });
    const device = options.devices.find(
      (candidate: { ordinal: number }) => candidate.ordinal === 1,
    );
    const contact = options.contacts.find(
      (candidate: { customerKey: string }) =>
        candidate.customerKey === device.customerKey,
    );

    const assistedPath = "/api/service-requests/assisted";
    const assistedPayload = {
      idempotencyKey: randomUUID(),
      expectedVersion: device.activeRequest?.stateVersion ?? 0,
      deviceId: device.id,
      reportContactId: contact.id,
      sourceChannel: "simulated_phone",
      symptoms: ["charging_stopped"],
      description: "周岚通过模拟电话报告设备无法开始充电，请服务团队协助检查。",
      attachments: [
        {
          name: "模拟电话报修现场.png",
          mediaType: "image/png",
          sizeBytes: Buffer.from(tinyPngBase64, "base64").byteLength,
          contentBase64: tinyPngBase64,
        },
      ],
    };
    const assisted = await jsonCommand(session, assistedPath, assistedPayload);

    expect(assisted.status).toBe(201);
    const result = await assisted.json();
    expect(result).toMatchObject({
      replayed: false,
      existingActiveRequest: false,
      request: {
        severity: "unavailable",
        contactSnapshot: {
          displayName: "周岚",
          phone: "13800005101",
          email: "zhou.lan@example.invalid",
          title: "经营负责人",
        },
        origin: {
          type: "assisted",
          channel: "simulated_phone",
          recordedBy: {
            identityKey: "dispatch",
            displayName: "罗宁",
            role: "调度",
          },
        },
      },
    });

    const replay = await jsonCommand(session, assistedPath, assistedPayload);
    const mismatch = await jsonCommand(session, assistedPath, {
      ...assistedPayload,
      description: "复用相同幂等键但修改了协助报修说明。",
    });
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toMatchObject({
      replayed: true,
      request: { id: result.request.id },
    });
    expect(mismatch.status).toBe(409);
    await expect(mismatch.json()).resolves.toMatchObject({
      error: "idempotency_payload_mismatch",
    });

    const audit = await fixture.adminPool.query<{
      after_snapshot: Record<string, unknown>;
    }>(
      `select after_snapshot
       from app.service_request_audit_events
       where sandbox_id = $1
         and request_id = $2
         and action_key = 'assisted-submit'`,
      [session.sandboxId, result.request.id],
    );
    expect(audit.rows[0].after_snapshot).toEqual({
      requestId: result.request.id,
      stateVersion: 1,
      status: "submitted",
      submissionSource: "assisted",
      sourceChannel: "simulated_phone",
    });
    expect(JSON.stringify(audit.rows[0].after_snapshot)).not.toMatch(
      /"phone"|"email"|"attachments"/i,
    );

    await fixture.adminPool.query(
      `update app.crm_customer_contacts
       set display_name = '后续变更联系人'
       where sandbox_id = $1 and id = $2`,
      [session.sandboxId, contact.id],
    );
    await switchIdentity(session, "customer_admin");
    const detail = await fetch(
      `${apiServer.baseUrl}/api/service-requests/${result.request.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(detail.status).toBe(200);
    await expect(detail.json()).resolves.toMatchObject({
      request: {
        contactSnapshot: { displayName: "周岚" },
        origin: {
          type: "assisted",
          channel: "simulated_phone",
          recordedBy: { displayName: "罗宁" },
        },
      },
    });
  });

  it("重复协助报修返回既有有效请求且非有效客户设备不可代录", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_admin");
    const workspace = await readWorkspace(session);
    const existingResponse = await jsonCommand(
      session,
      "/api/service-requests",
      {
        idempotencyKey: randomUUID(),
        deviceId: workspace.devices[0].id,
        symptoms: ["charging_stopped"],
        description: "客户门户已经提交这台设备无法充电的报告。",
        attachments: [],
      },
    );
    const existing = await existingResponse.json();
    await switchIdentity(session, "dispatch");
    const optionsResponse = await fetch(
      `${apiServer.baseUrl}/api/service-requests/assisted-options`,
      { headers: { cookie: session.cookie } },
    );
    const options = await optionsResponse.json();
    const assistedDevice = options.devices.find(
      (candidate: { id: string }) => candidate.id === workspace.devices[0].id,
    );
    const contact = options.contacts.find(
      (candidate: { customerKey: string }) =>
        candidate.customerKey === workspace.devices[0].customerKey,
    );
    const duplicatePayload = {
      idempotencyKey: randomUUID(),
      expectedVersion: assistedDevice.activeRequest.stateVersion,
      deviceId: workspace.devices[0].id,
      reportContactId: contact.id,
      sourceChannel: "simulated_phone",
      symptoms: ["burning_smell"],
      description: "模拟电话补报设备出现焦味，现场人员已停止使用并远离设备。",
      attachments: [
        {
          name: "电话补报焦味现场.png",
          mediaType: "image/png",
          sizeBytes: Buffer.from(tinyPngBase64, "base64").byteLength,
          contentBase64: tinyPngBase64,
        },
      ],
    };
    const stale = await jsonCommand(session, "/api/service-requests/assisted", {
      ...duplicatePayload,
      idempotencyKey: randomUUID(),
      expectedVersion: 0,
    });
    expect(stale.status).toBe(409);
    await expect(stale.json()).resolves.toMatchObject({
      error: "service_request_changed",
    });
    const duplicate = await jsonCommand(
      session,
      "/api/service-requests/assisted",
      duplicatePayload,
    );
    expect(duplicate.status).toBe(200);
    const duplicateResult = await duplicate.json();
    expect(duplicateResult).toMatchObject({
      existingActiveRequest: true,
      request: {
        id: existing.request.id,
        stateVersion: 2,
        severity: "safety_hazard",
        priority: "emergency",
        attachments: [],
        origin: { type: "customer_portal", channel: null },
      },
      supplements: [
        {
          version: 1,
          source: "assisted",
          sourceChannel: "simulated_phone",
          reportContactSnapshot: {
            displayName: contact.displayName,
          },
          symptoms: ["burning_smell"],
          submittedBy: {
            identityKey: "dispatch",
            displayName: "罗宁",
          },
          attachments: [
            expect.objectContaining({
              name: "电话补报焦味现场.png",
              immutable: true,
            }),
          ],
        },
      ],
      device: { status: "inactive_pending_inspection" },
      safetyHazard: { status: "open" },
      workOrder: { status: "pending_dispatch", emergency: true },
      sla: {
        cycleNumber: 1,
        responseTargetMinutes: existing.sla.responseTargetMinutes,
        restorationTargetMinutes: existing.sla.restorationTargetMinutes,
        appliedCalendarVersion: existing.sla.appliedCalendarVersion,
      },
    });
    const replay = await jsonCommand(
      session,
      "/api/service-requests/assisted",
      duplicatePayload,
    );
    const mismatch = await jsonCommand(
      session,
      "/api/service-requests/assisted",
      { ...duplicatePayload, description: "同键改写协助补充说明。" },
    );
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toMatchObject({
      replayed: true,
      existingActiveRequest: true,
      request: { id: existing.request.id, stateVersion: 2 },
      supplements: [{ version: 1 }],
    });
    expect(mismatch.status).toBe(409);
    await expect(mismatch.json()).resolves.toMatchObject({
      error: "idempotency_payload_mismatch",
    });

    const assistedFacts = await fixture.adminPool.query<{
      supplements: string;
      cycles: string;
      after_snapshot: Record<string, unknown>;
    }>(
      `select
         (select count(*)::text
          from app.service_request_supplements
          where sandbox_id = $1 and request_id = $2) as supplements,
         (select count(*)::text
          from app.service_sla_cycles
          where sandbox_id = $1 and request_id = $2) as cycles,
         audit.after_snapshot
       from app.service_request_audit_events audit
       where audit.sandbox_id = $1
         and audit.request_id = $2
         and audit.action_key = 'assisted-supplement'`,
      [session.sandboxId, existing.request.id],
    );
    expect(assistedFacts.rows[0]).toEqual({
      supplements: "1",
      cycles: "1",
      after_snapshot: {
        requestId: existing.request.id,
        stateVersion: 2,
        supplementVersion: 1,
        severityBefore: "unavailable",
        severityAfter: "safety_hazard",
        submissionSource: "assisted",
        sourceChannel: "simulated_phone",
      },
    });

    await fixture.adminPool.query(
      `update app.installation_devices
       set status = 'retired'
       where sandbox_id = $1 and id = $2`,
      [session.sandboxId, workspace.devices[0].id],
    );
    const retiredSupplement = await jsonCommand(
      session,
      "/api/service-requests/assisted",
      {
        ...duplicatePayload,
        idempotencyKey: randomUUID(),
        expectedVersion: duplicateResult.request.stateVersion,
        symptoms: ["other"],
        description: "设备退役后再次通过模拟电话补充现场保持人员远离。",
        attachments: [],
      },
    );
    expect(retiredSupplement.status).toBe(200);
    await expect(retiredSupplement.json()).resolves.toMatchObject({
      existingActiveRequest: true,
      request: {
        id: existing.request.id,
        stateVersion: 3,
        severity: "safety_hazard",
      },
      device: { status: "retired" },
      supplements: [
        { version: 1, severityAfter: "safety_hazard" },
        {
          version: 2,
          source: "assisted",
          symptoms: ["other"],
          severityBefore: "safety_hazard",
          severityAfter: "safety_hazard",
        },
      ],
    });

    const pendingDeviceId = randomUUID();
    await fixture.adminPool.query(
      `insert into app.installation_devices (
         sandbox_id, id, project_id, product_model, serial_number,
         serial_number_normalized, location, nameplate_reference, status,
         registered_by_identity_key, registered_at
       )
       select $1, $2, project.id, 'WL-AC7-PENDING', 'PENDING-TEST-001',
         'PENDING-TEST-001', '待验收车位', '铭牌可见', 'pending_acceptance',
         'engineer', $3
       from app.installation_projects project
       where project.sandbox_id = $1
       order by project.created_at
       limit 1`,
      [session.sandboxId, pendingDeviceId, clock.toISOString()],
    );
    const invalid = await jsonCommand(
      session,
      "/api/service-requests/assisted",
      {
        idempotencyKey: randomUUID(),
        expectedVersion: 0,
        deviceId: pendingDeviceId,
        reportContactId: contact.id,
        sourceChannel: "simulated_phone",
        symptoms: ["charging_stopped"],
        description: "尝试为尚未成为客户在用资产的设备代录。",
        attachments: [],
      },
    );
    expect(invalid.status).toBe(404);
    await expect(invalid.json()).resolves.toMatchObject({
      error: "device_not_found",
    });
  });

  it("协助报修不会让调度获得客户服务结果确认能力", async () => {
    const session = await createSession();
    await switchIdentity(session, "dispatch");
    const options = await (
      await fetch(
        `${apiServer.baseUrl}/api/service-requests/assisted-options`,
        {
          headers: { cookie: session.cookie },
        },
      )
    ).json();
    const device = options.devices[2];
    const contact = options.contacts.find(
      (candidate: { customerKey: string }) =>
        candidate.customerKey === device.customerKey,
    );
    const response = await jsonCommand(
      session,
      "/api/service-requests/assisted",
      {
        idempotencyKey: randomUUID(),
        expectedVersion: device.activeRequest?.stateVersion ?? 0,
        deviceId: device.id,
        reportContactId: contact.id,
        sourceChannel: "simulated_phone",
        symptoms: ["burning_smell", "charging_stopped"],
        description: "模拟电话报告焦味和停止充电，罗宁仅协助录入。",
        attachments: [],
      },
    );
    expect(response.status).toBe(201);
    const assisted = await response.json();
    const objectListResponse = await fetch(`${apiServer.baseUrl}/api/objects`, {
      headers: { cookie: session.cookie },
    });
    const objectList = await objectListResponse.json();
    const workOrder = objectList.objects.find(
      (object: { objectKey: string }) =>
        object.objectKey === assisted.workOrder.reference,
    );
    const confirmation = await jsonCommand(
      session,
      `/api/objects/${workOrder.id}/commands/accept-service-result`,
      {
        expectedVersion: workOrder.version,
        idempotencyKey: randomUUID(),
      },
    );
    expect(confirmation.status).toBe(403);
    await expect(confirmation.json()).resolves.toMatchObject({
      error: "action_forbidden",
    });
  });

  it("普通报修与安全补报混合并发仍收敛到一条安全履约链", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_admin");
    const workspace = await readWorkspace(session);
    const device = workspace.devices[2];
    const responses = await Promise.all([
      jsonCommand(session, "/api/service-requests", {
        idempotencyKey: randomUUID(),
        deviceId: device.id,
        symptoms: ["charging_stopped"],
        description: "并发普通报告：设备停止充电。",
        attachments: [],
      }),
      jsonCommand(session, "/api/service-requests", {
        idempotencyKey: randomUUID(),
        deviceId: device.id,
        symptoms: ["burning_smell", "charging_stopped"],
        description: "并发安全报告：随后闻到焦味，已停止使用。",
        attachments: [],
      }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([
      200, 201,
    ]);
    const results = await Promise.all(
      responses.map((response) => response.json()),
    );
    const acceptedResult =
      results[responses.findIndex((response) => response.status === 201)];
    expect(new Set(results.map((result) => result.request.id)).size).toBe(1);
    const requestId = results[0].request.id;
    const detailResponse = await fetch(
      `${apiServer.baseUrl}/api/service-requests/${requestId}`,
      { headers: { cookie: session.cookie } },
    );
    expect(detailResponse.status).toBe(200);
    await expect(detailResponse.json()).resolves.toMatchObject({
      request: { severity: "safety_hazard" },
      device: { status: "inactive_pending_inspection" },
      safetyHazard: { status: "open" },
      workOrder: { emergency: true },
      sla: {
        cycleNumber: 1,
        responseTargetMinutes: acceptedResult.sla.responseTargetMinutes,
        restorationTargetMinutes: acceptedResult.sla.restorationTargetMinutes,
        appliedCalendarVersion: acceptedResult.sla.appliedCalendarVersion,
      },
    });
    const counts = await fixture.adminPool.query<{
      requests: string;
      hazards: string;
      work_orders: string;
      sla_cycles: string;
    }>(
      `select
         (select count(*) from app.service_requests where sandbox_id = $1) as requests,
         (select count(*) from app.service_safety_hazards where sandbox_id = $1) as hazards,
         (select count(*) from app.service_work_orders where sandbox_id = $1) as work_orders,
         (select count(*) from app.service_sla_cycles where sandbox_id = $1) as sla_cycles`,
      [session.sandboxId],
    );
    expect(counts.rows[0]).toEqual({
      requests: "1",
      hazards: "1",
      work_orders: "1",
      sla_cycles: "1",
    });
  });

  it("过期会话不能读取客户工作区，非客户身份得到 403", async () => {
    const expired = await createSession();
    await switchIdentity(expired, "customer_admin");
    await fixture.adminPool.query(
      `update app.sandbox_sessions
       set created_at = $2::timestamptz - interval '2 seconds',
           expires_at = $2::timestamptz - interval '1 second'
       where sandbox_id = $1`,
      [expired.sandboxId, clock.toISOString()],
    );
    const expiredResponse = await fetch(
      `${apiServer.baseUrl}/api/service-requests`,
      { headers: { cookie: expired.cookie } },
    );
    expect(expiredResponse.status).toBe(404);

    const dispatch = await createSession();
    await switchIdentity(dispatch, "dispatch");
    const forbidden = await fetch(`${apiServer.baseUrl}/api/service-requests`, {
      headers: { cookie: dispatch.cookie },
    });
    expect(forbidden.status).toBe(403);
    await expect(forbidden.json()).resolves.toMatchObject({
      error: "action_forbidden",
    });
  });

  it("身份版本变化返回 409，服务日历按上海服务时段计算", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_admin");
    const workspace = await readWorkspace(session);
    const staleRevision = await fetch(
      `${apiServer.baseUrl}/api/service-requests`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: session.cookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": session.csrfToken,
        },
        body: JSON.stringify({
          identityRevision: session.identityRevision - 1,
          idempotencyKey: randomUUID(),
          deviceId: workspace.devices[0].id,
          symptoms: ["charging_stopped"],
          description: "验证身份版本变化不会被错误映射为服务不可用。",
          attachments: [],
        }),
      },
    );
    expect(staleRevision.status).toBe(409);
    await expect(staleRevision.json()).resolves.toMatchObject({
      error: "identity_changed",
    });

    const calendar = await fixture.adminPool.query<{
      standard_due: Date;
      priority_due: Date;
      safety_due: Date;
    }>(
      `select
         app.add_service_calendar_minutes(
           '2026-08-15 16:00:00+08'::timestamptz,
           480,
           'standard-v1'
         ) as standard_due,
         app.add_service_calendar_minutes(
           '2026-08-16 21:00:00+08'::timestamptz,
           120,
           'priority-v1'
         ) as priority_due,
         app.add_service_calendar_minutes(
           '2026-08-16 21:00:00+08'::timestamptz,
           120,
           'safety-24x7-v1'
         ) as safety_due`,
    );
    expect(calendar.rows[0].standard_due.toISOString()).toBe(
      "2026-08-17T07:00:00.000Z",
    );
    expect(calendar.rows[0].priority_due.toISOString()).toBe(
      "2026-08-17T01:00:00.000Z",
    );
    expect(calendar.rows[0].safety_due.toISOString()).toBe(
      "2026-08-16T15:00:00.000Z",
    );
  });

  it("同设备真实并发双重报修只受理一条履约链并返回同一请求", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_admin");
    const workspace = await readWorkspace(session);
    const device = workspace.devices[2];
    const payload = {
      deviceId: device.id,
      symptoms: ["burning_smell", "charging_stopped"],
      description: "并发提交：闻到焦味并停止充电。",
      attachments: [],
    };

    const responses = await Promise.all([
      jsonCommand(session, "/api/service-requests", {
        ...payload,
        idempotencyKey: randomUUID(),
      }),
      jsonCommand(session, "/api/service-requests", {
        ...payload,
        idempotencyKey: randomUUID(),
      }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([
      200, 201,
    ]);
    const results = await Promise.all(
      responses.map((response) => response.json()),
    );
    expect(new Set(results.map((result) => result.request.id)).size).toBe(1);
    expect(results.some((result) => result.existingActiveRequest)).toBe(true);

    const counts = await fixture.adminPool.query<{
      requests: string;
      hazards: string;
      work_orders: string;
      notifications: string;
    }>(
      `select
         (select count(*) from app.service_requests where sandbox_id = $1) as requests,
         (select count(*) from app.service_safety_hazards where sandbox_id = $1) as hazards,
         (select count(*) from app.service_work_orders where sandbox_id = $1) as work_orders,
         (select count(*) from app.service_notification_outbox where sandbox_id = $1) as notifications`,
      [session.sandboxId],
    );
    expect(counts.rows[0]).toEqual({
      requests: "1",
      hazards: "1",
      work_orders: "1",
      notifications: "2",
    });
  });

  it("不同设备并发受理不冲突，并使用完整优先服务 SLA 矩阵", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_admin");
    const workspace = await readWorkspace(session);
    const responses = await Promise.all([
      jsonCommand(session, "/api/service-requests", {
        idempotencyKey: randomUUID(),
        deviceId: workspace.devices[0].id,
        symptoms: ["intermittent_charging"],
        description: "充电过程反复中断，但重新插拔后可以短暂恢复。",
        attachments: [],
      }),
      jsonCommand(session, "/api/service-requests", {
        idempotencyKey: randomUUID(),
        deviceId: workspace.devices[1].id,
        symptoms: ["other"],
        description: "咨询设备例行维护周期与现场检查安排。",
        attachments: [],
      }),
    ]);
    expect(responses.map((response) => response.status)).toEqual([201, 201]);
    const [degraded, consultation] = await Promise.all(
      responses.map((response) => response.json()),
    );
    expect(degraded.sla).toMatchObject({
      responseTargetMinutes: 120,
      restorationTargetMinutes: 960,
      appliedCalendarVersion: "priority-v1",
    });
    expect(consultation.sla).toMatchObject({
      responseTargetMinutes: 240,
      restorationTargetMinutes: null,
      restorationStartedAt: null,
      restorationDueAt: null,
      appliedCalendarVersion: "priority-v1",
    });
    expect(consultation.timeline).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          eventKey: "service-request-accepted",
          summary:
            "服务请求已受理；响应时限从受理时刻启动，咨询维护不启动恢复时限。",
        }),
      ]),
    );

    const duplicateSortOrders = await fixture.adminPool.query<{
      count: string;
    }>(
      `select count(*)::text as count
       from (
         select sort_order
         from app.demo_authorization_objects
         where sandbox_id = $1
         group by sort_order
         having count(*) > 1
       ) duplicate`,
      [session.sandboxId],
    );
    expect(duplicateSortOrders.rows[0].count).toBe("0");
  });

  it("成员关系撤销后不能借旧幂等结果绕过客户范围授权", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_operator");
    const workspace = await readWorkspace(session);
    const payload = {
      idempotencyKey: randomUUID(),
      deviceId: workspace.devices[0].id,
      symptoms: ["charging_stopped"],
      description: "先提交请求，再验证成员关系撤销后的幂等回放授权。",
      attachments: [],
    };
    const accepted = await jsonCommand(
      session,
      "/api/service-requests",
      payload,
    );
    expect(accepted.status).toBe(201);
    await fixture.adminPool.query(
      `update app.customer_portal_memberships membership
       set status = 'inactive',
           deactivated_at = $2::timestamptz,
           deactivation_reason = 'authorization regression test'
       from app.customer_portal_users portal_user
       where membership.sandbox_id = $1
         and portal_user.sandbox_id = membership.sandbox_id
         and portal_user.id = membership.portal_user_id
         and portal_user.identity_key = 'customer_operator'`,
      [session.sandboxId, clock.toISOString()],
    );
    const replay = await jsonCommand(session, "/api/service-requests", payload);
    expect(replay.status).toBe(403);
    await expect(replay.json()).resolves.toMatchObject({
      error: "action_forbidden",
    });
  });

  it("跨客户设备不可见，载荷也不能伪造客户 ID", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_admin");
    const workspace = await readWorkspace(session);
    const ownDevice = workspace.devices[0];
    const crossCustomerDevice = workspace.devices[3];
    await fixture.adminPool.query(
      `update app.installation_devices device
       set customer_key = 'hidden-customer',
           site_id = app.demo_seed_uuid($1, 'crm-site-hidden')
       where device.sandbox_id = $1 and device.id = $2`,
      [session.sandboxId, crossCustomerDevice.id],
    );

    const crossCustomer = await jsonCommand(session, "/api/service-requests", {
      idempotencyKey: randomUUID(),
      deviceId: crossCustomerDevice.id,
      symptoms: ["charging_stopped"],
      description: "尝试提交其他客户设备。",
      attachments: [],
    });
    const forgedCustomer = await jsonCommand(session, "/api/service-requests", {
      idempotencyKey: randomUUID(),
      deviceId: ownDevice.id,
      customerId: "hidden-customer",
      symptoms: ["charging_stopped"],
      description: "载荷伪造客户身份。",
      attachments: [],
    });

    expect(crossCustomer.status).toBe(404);
    await expect(crossCustomer.json()).resolves.toMatchObject({
      error: "device_not_found",
    });
    expect(forgedCustomer.status).toBe(422);
    const count = await fixture.adminPool.query<{ requests: string }>(
      `select count(*) as requests from app.service_requests where sandbox_id = $1`,
      [session.sandboxId],
    );
    expect(count.rows[0].requests).toBe("0");
  });

  it("无服务合同且质保过期仍按标准服务受理并保留费用责任待判定", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_admin");
    const workspace = await readWorkspace(session);
    const device = workspace.devices[0];
    await fixture.adminPool.query(
      `delete from app.service_contract_device_coverages
       where sandbox_id = $1 and device_id = $2`,
      [session.sandboxId, device.id],
    );
    await fixture.adminPool.query(
      `update app.installation_device_warranties
       set starts_at = $3::timestamptz - interval '4 years' - interval '1 day',
           ends_at = $3::timestamptz - interval '1 day'
       where sandbox_id = $1 and device_id = $2`,
      [session.sandboxId, device.id, clock.toISOString()],
    );
    await fixture.adminPool.query(
      `update app.installation_warranties warranty
       set starts_at = $3::timestamptz - interval '2 years' - interval '1 day',
           ends_at = $3::timestamptz - interval '1 day'
       from app.installation_devices device
       where warranty.sandbox_id = $1
         and device.sandbox_id = warranty.sandbox_id
         and device.project_id = warranty.project_id
         and device.id = $2`,
      [session.sandboxId, device.id, clock.toISOString()],
    );

    const response = await jsonCommand(session, "/api/service-requests", {
      idempotencyKey: randomUUID(),
      deviceId: device.id,
      symptoms: ["charging_stopped"],
      description: "设备停止充电。",
      attachments: [],
    });

    expect(response.status).toBe(201);
    const result = await response.json();
    expect(result).toMatchObject({
      request: { severity: "unavailable", priority: "high" },
      entitlementSnapshot: {
        serviceLevel: "standard",
        contractId: null,
        contractVersionNumber: null,
        serviceCalendarVersion: "standard-v1",
        warrantyDeterminesRepairCost: true,
        repairCostResponsibility: "pending_diagnosis",
      },
      sla: {
        responseTargetMinutes: 240,
        restorationTargetMinutes: 960,
        appliedCalendarVersion: "standard-v1",
      },
      safetyHazard: null,
      workOrder: null,
    });
    expect(
      Date.parse(result.entitlementSnapshot.deviceWarranty.endsAt),
    ).toBeLessThan(Date.parse(result.request.acceptedAt));
  });

  it("已退役设备阻止普通请求但仍接受安全危险报告", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_operator");
    const workspace = await readWorkspace(session);
    const device = workspace.devices[1];
    await fixture.adminPool.query(
      `update app.installation_devices
       set status = 'retired'
       where sandbox_id = $1 and id = $2`,
      [session.sandboxId, device.id],
    );

    const ordinary = await jsonCommand(session, "/api/service-requests", {
      idempotencyKey: randomUUID(),
      deviceId: device.id,
      symptoms: ["other"],
      description: "已退役设备普通咨询。",
      attachments: [],
    });
    const safety = await jsonCommand(session, "/api/service-requests", {
      idempotencyKey: randomUUID(),
      deviceId: device.id,
      symptoms: ["smoke"],
      description: "已退役设备附近观察到冒烟。",
      attachments: [],
    });

    expect(ordinary.status).toBe(409);
    await expect(ordinary.json()).resolves.toMatchObject({
      error: "retired_device",
    });
    expect(safety.status).toBe(201);
    const safetyResult = await safety.json();
    expect(safetyResult).toMatchObject({
      request: { severity: "safety_hazard" },
      device: { status: "retired", remotePowerState: "unknown" },
      safetyHazard: { status: "open" },
      workOrder: { emergency: true },
      safetyGuidance: {
        deviceMarkedInactivePendingInspection: false,
        remoteDisconnectionClaimed: false,
      },
    });
    expect(safetyResult.timeline).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          eventKey: "safety-hazard-recorded",
          summary:
            "系统根据客户观察识别安全危险；设备保持退役状态，且没有声称远程断电。",
        }),
      ]),
    );
  });

  it("安全处置任一事务写入失败时不保留请求、停用、权益、SLA 或工单", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_admin");
    const workspace = await readWorkspace(session);
    const device = workspace.devices[2];
    await fixture.adminPool.query(`
      create function app.fail_service_audit_for_test()
      returns trigger
      language plpgsql
      as $$
      begin
        raise exception 'FORCED_SERVICE_AUDIT_FAILURE';
      end
      $$;
      create trigger fail_service_audit_for_test
      before insert on app.service_request_audit_events
      for each row execute function app.fail_service_audit_for_test();
    `);

    let response: Response;
    try {
      response = await jsonCommand(session, "/api/service-requests", {
        idempotencyKey: randomUUID(),
        deviceId: device.id,
        symptoms: ["burning_smell"],
        description: "用于验证事务回滚的安全请求。",
        attachments: [],
      });
    } finally {
      await fixture.adminPool.query(`
        drop trigger fail_service_audit_for_test
          on app.service_request_audit_events;
        drop function app.fail_service_audit_for_test();
      `);
    }

    expect(response.status).toBe(503);
    const facts = await fixture.adminPool.query<{
      requests: string;
      snapshots: string;
      sla_cycles: string;
      hazards: string;
      work_orders: string;
      timelines: string;
      notifications: string;
      device_status: string;
    }>(
      `select
         (select count(*) from app.service_requests where sandbox_id = $1) as requests,
         (select count(*) from app.service_entitlement_snapshots where sandbox_id = $1) as snapshots,
         (select count(*) from app.service_sla_cycles where sandbox_id = $1) as sla_cycles,
         (select count(*) from app.service_safety_hazards where sandbox_id = $1) as hazards,
         (select count(*) from app.service_work_orders where sandbox_id = $1) as work_orders,
         (select count(*) from app.service_request_timeline_events where sandbox_id = $1) as timelines,
         (select count(*) from app.service_notification_outbox where sandbox_id = $1) as notifications,
         (select status from app.installation_devices where sandbox_id = $1 and id = $2) as device_status`,
      [session.sandboxId, device.id],
    );
    expect(facts.rows[0]).toEqual({
      requests: "0",
      snapshots: "0",
      sla_cycles: "0",
      hazards: "0",
      work_orders: "0",
      timelines: "0",
      notifications: "0",
      device_status: "active",
    });
  });

  it("通知投递失败不回滚安全事实，并由后台消费者幂等重试", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_admin");
    const workspace = await readWorkspace(session);
    const device = workspace.devices[2];
    await fixture.adminPool.query(`
      create function app.fail_service_notification_delivery_for_test()
      returns trigger
      language plpgsql
      as $$
      begin
        raise exception 'FORCED_SERVICE_NOTIFICATION_DELIVERY_FAILURE';
      end
      $$;
      create trigger fail_service_notification_delivery_for_test
      before insert on app.service_notifications
      for each row execute function app.fail_service_notification_delivery_for_test();
    `);

    let response: Response;
    try {
      response = await jsonCommand(session, "/api/service-requests", {
        idempotencyKey: randomUUID(),
        deviceId: device.id,
        symptoms: ["burning_smell"],
        description: "通知投递故障期间仍需完成安全受理。",
        attachments: [],
      });
    } finally {
      await fixture.adminPool.query(`
        drop trigger fail_service_notification_delivery_for_test
          on app.service_notifications;
        drop function app.fail_service_notification_delivery_for_test();
      `);
    }

    expect(response.status).toBe(201);
    const accepted = await response.json();
    expect(accepted).toMatchObject({
      device: { status: "inactive_pending_inspection" },
      safetyHazard: { status: "open" },
      workOrder: { emergency: true },
    });
    const pending = await fixture.adminPool.query<{
      requests: string;
      pending: string;
      delivered: string;
    }>(
      `select
         (select count(*) from app.service_requests where sandbox_id = $1) as requests,
         (select count(*) from app.service_notification_outbox where sandbox_id = $1 and status = 'pending') as pending,
         (select count(*) from app.service_notifications where sandbox_id = $1) as delivered`,
      [session.sandboxId],
    );
    expect(pending.rows[0]).toEqual({
      requests: "1",
      pending: "2",
      delivered: "0",
    });

    expect(
      fixture.cleanupStore.deliverPendingServiceRequestNotifications,
    ).toBeDefined();
    await expect(
      fixture.cleanupStore.deliverPendingServiceRequestNotifications?.({
        asOf: clock,
        limit: 100,
      }),
    ).resolves.toBe(2);
    const delivered = await fixture.adminPool.query<{
      pending: string;
      delivered: string;
    }>(
      `select
         (select count(*) from app.service_notification_outbox where sandbox_id = $1 and status = 'pending') as pending,
         (select count(*) from app.service_notifications where sandbox_id = $1) as delivered`,
      [session.sandboxId],
    );
    expect(delivered.rows[0]).toEqual({ pending: "0", delivered: "2" });
  });

  it("调度首次有效响应形成唯一事实并独立停止响应 SLA", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_admin");
    const workspace = await readWorkspace(session);
    const acceptedResponse = await jsonCommand(
      session,
      "/api/service-requests",
      {
        idempotencyKey: randomUUID(),
        deviceId: workspace.devices[0].id,
        symptoms: ["charging_stopped"],
        description: "设备无法开始充电，客户等待调度确认后续处理路径。",
        attachments: [],
      },
    );
    expect(acceptedResponse.status).toBe(201);
    const accepted = await acceptedResponse.json();
    const acceptedAt = accepted.request.acceptedAt;
    const responseStartedAt = accepted.sla.responseStartedAt;
    const restorationStartedAt = accepted.sla.restorationStartedAt;

    await switchIdentity(session, "dispatch");
    const idempotencyKey = randomUUID();
    const first = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${accepted.request.id}/first-response`,
      {
        idempotencyKey,
        expectedVersion: accepted.request.stateVersion,
        channel: "simulated_phone",
        summary: "已联系客户核对设备现象，并确认设备当前保持停止使用。",
      },
    );
    expect(first.status).toBe(200);
    const firstResult = await first.json();
    expect(firstResult).toMatchObject({
      replayed: false,
      request: {
        id: accepted.request.id,
        stateVersion: accepted.request.stateVersion + 1,
        acceptedAt,
      },
      firstResponse: {
        channel: "simulated_phone",
        summary: "已联系客户核对设备现象，并确认设备当前保持停止使用。",
        respondedBy: {
          identityKey: "dispatch",
          displayName: "罗宁",
        },
        immutable: true,
      },
      sla: {
        responseStartedAt,
        restorationStartedAt,
        responseStoppedAt: firstResult.firstResponse.respondedAt,
        responseResult: "met",
      },
    });

    const replay = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${accepted.request.id}/first-response`,
      {
        idempotencyKey,
        expectedVersion: accepted.request.stateVersion,
        channel: "simulated_phone",
        summary: "已联系客户核对设备现象，并确认设备当前保持停止使用。",
      },
    );
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toMatchObject({
      replayed: true,
      request: { stateVersion: accepted.request.stateVersion + 1 },
      firstResponse: { respondedAt: firstResult.firstResponse.respondedAt },
    });

    const duplicate = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${accepted.request.id}/first-response`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: accepted.request.stateVersion + 1,
        channel: "portal_follow_up",
        summary: "尝试重复记录另一条首次响应事实。",
      },
    );
    expect(duplicate.status).toBe(409);
    await expect(duplicate.json()).resolves.toMatchObject({
      error: "first_response_already_recorded",
    });

    const facts = await fixture.adminPool.query<{
      first_responses: string;
      accepted_at: Date;
      response_started_at: Date;
      restoration_started_at: Date;
    }>(
      `select
         (select count(*) from app.service_request_first_responses
          where sandbox_id = $1 and request_id = $2) as first_responses,
         request.accepted_at,
         request.response_started_at,
         request.restoration_started_at
       from app.service_requests request
       where request.sandbox_id = $1 and request.id = $2`,
      [session.sandboxId, accepted.request.id],
    );
    expect(facts.rows[0]).toMatchObject({
      first_responses: "1",
      accepted_at: new Date(acceptedAt),
      response_started_at: new Date(responseStartedAt),
      restoration_started_at: new Date(restorationStartedAt),
    });
  });

  it("调度命令统一返回服务请求不存在，恰达截止时刻记为超时", async () => {
    const originalClock = clock;
    try {
      const session = await createSession();
      await switchIdentity(session, "customer_admin");
      const workspace = await readWorkspace(session);
      const acceptedResponse = await jsonCommand(
        session,
        "/api/service-requests",
        {
          idempotencyKey: randomUUID(),
          deviceId: workspace.devices[0].id,
          symptoms: ["charging_stopped"],
          description: "设备无法充电，等待调度在响应时限内完成首次有效联络。",
          attachments: [],
        },
      );
      const accepted = await acceptedResponse.json();
      await switchIdentity(session, "dispatch");

      const missing = await jsonCommand(
        session,
        `/api/dispatch/service-requests/${randomUUID()}/first-response`,
        {
          idempotencyKey: randomUUID(),
          expectedVersion: 1,
          channel: "portal_follow_up",
          summary: "尝试为不存在的服务请求记录首次有效响应。",
        },
      );
      expect(missing.status).toBe(404);
      await expect(missing.json()).resolves.toMatchObject({
        error: "service_request_not_found",
      });

      clock = new Date(accepted.sla.responseDueAt);
      const exactDue = await jsonCommand(
        session,
        `/api/dispatch/service-requests/${accepted.request.id}/first-response`,
        {
          idempotencyKey: randomUUID(),
          expectedVersion: accepted.request.stateVersion,
          channel: "portal_follow_up",
          summary:
            "恰在响应截止时刻完成有效联络，必须保留已达到百分之百的超时事实。",
        },
      );
      expect(exactDue.status).toBe(200);
      await expect(exactDue.json()).resolves.toMatchObject({
        sla: { responseResult: "breached" },
      });
    } finally {
      clock = originalClock;
    }
  });

  it("调度只允许三个合法拒绝理由并保存明确拒绝事实", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_operator");
    const workspace = await readWorkspace(session);
    const acceptedResponse = await jsonCommand(
      session,
      "/api/service-requests",
      {
        idempotencyKey: randomUUID(),
        deviceId: workspace.devices[1].id,
        symptoms: ["charging_stopped"],
        description:
          "客户报告设备无法充电，等待服务商核对是否属于有效售后事项。",
        attachments: [],
      },
    );
    const accepted = await acceptedResponse.json();
    await switchIdentity(session, "dispatch");
    const responseRecord = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${accepted.request.id}/first-response`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: accepted.request.stateVersion,
        channel: "simulated_phone",
        summary: "已联系客户并核对原请求内容，下一步进入正式分诊。",
      },
    );
    const responded = await responseRecord.json();

    const illegal = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${accepted.request.id}/triage`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: responded.request.stateVersion,
        severity: "unavailable",
        priority: "high",
        severityOverrideReason: null,
        priorityOverrideReason: null,
        decision: {
          kind: "reject",
          reasonCode: "no_contract",
          reasonDetail: "当前设备没有有效服务合同。",
        },
      },
    );
    expect(illegal.status).toBe(422);
    await expect(illegal.json()).resolves.toMatchObject({
      error: "invalid_rejection_reason",
    });

    const valid = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${accepted.request.id}/triage`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: responded.request.stateVersion,
        severity: "unavailable",
        priority: "high",
        severityOverrideReason: null,
        priorityOverrideReason: null,
        decision: {
          kind: "reject",
          reasonCode: "no_meaningful_content",
          reasonDetail:
            "回访后确认原请求只有测试字符，没有可核对的设备售后现象。",
        },
      },
    );
    expect(valid.status).toBe(200);
    const result = await valid.json();
    expect(result).toMatchObject({
      replayed: false,
      request: {
        id: accepted.request.id,
        stateVersion: accepted.request.stateVersion + 2,
        status: "rejected",
        severity: "unavailable",
        priority: "high",
        acceptedAt: accepted.request.acceptedAt,
      },
      triageDecision: {
        systemSeverity: "unavailable",
        systemPriority: "high",
        finalSeverity: "unavailable",
        finalPriority: "high",
        severityOverrideReason: null,
        priorityOverrideReason: null,
        decision: "rejected",
        rejectionReasonCode: "no_meaningful_content",
        rejectionReasonDetail:
          "回访后确认原请求只有测试字符，没有可核对的设备售后现象。",
        decidedBy: { identityKey: "dispatch", displayName: "罗宁" },
        immutable: true,
      },
      fulfillmentResult: {
        type: "provider_rejected",
        final: true,
        reasonCode: "no_meaningful_content",
      },
      customerConfirmation: { result: "not_applicable" },
      sla: {
        startedAt: accepted.sla.startedAt,
        responseStartedAt: accepted.sla.responseStartedAt,
        restorationStartedAt: accepted.sla.restorationStartedAt,
        restorationResult: "cancelled",
      },
    });

    const stored = await fixture.adminPool.query<{
      decisions: string;
      reason_code: string;
      reason_detail: string;
    }>(
      `select
         count(*) over ()::text as decisions,
         decision.rejection_reason_code as reason_code,
         decision.rejection_reason_detail as reason_detail
       from app.service_request_triage_decisions decision
       where decision.sandbox_id = $1 and decision.request_id = $2`,
      [session.sandboxId, accepted.request.id],
    );
    expect(stored.rows[0]).toEqual({
      decisions: "1",
      reason_code: "no_meaningful_content",
      reason_detail: "回访后确认原请求只有测试字符，没有可核对的设备售后现象。",
    });

    await switchIdentity(session, "customer_operator");
    const reloadedWorkspace = await readWorkspace(session);
    expect(
      reloadedWorkspace.devices.find(
        (device: { id: string }) => device.id === workspace.devices[1].id,
      ),
    ).toMatchObject({
      activeRequest: null,
      latestRequest: {
        id: accepted.request.id,
        status: "rejected",
      },
    });
    const customerDetailResponse = await fetch(
      `${apiServer.baseUrl}/api/service-requests/${accepted.request.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(customerDetailResponse.status).toBe(200);
    await expect(customerDetailResponse.json()).resolves.toMatchObject({
      request: { status: "rejected" },
      fulfillmentResult: {
        type: "provider_rejected",
        final: true,
        reasonCode: "no_meaningful_content",
        reasonDetail:
          "回访后确认原请求只有测试字符，没有可核对的设备售后现象。",
      },
      customerConfirmation: { result: "not_applicable" },
    });
  });

  it("合法拒绝保留已达恢复截止的超时事实，无恢复目标不造结果", async () => {
    const originalClock = clock;
    try {
      const deadlineSession = await createSession();
      await switchIdentity(deadlineSession, "customer_admin");
      const deadlineWorkspace = await readWorkspace(deadlineSession);
      const deadlineAcceptedResponse = await jsonCommand(
        deadlineSession,
        "/api/service-requests",
        {
          idempotencyKey: randomUUID(),
          deviceId: deadlineWorkspace.devices[0].id,
          symptoms: ["charging_stopped"],
          description: "设备完全无法充电，等待调度核对请求事实与恢复时限。",
          attachments: [],
        },
      );
      const deadlineAccepted = await deadlineAcceptedResponse.json();
      await switchIdentity(deadlineSession, "dispatch");
      const deadlineFirstResponse = await jsonCommand(
        deadlineSession,
        `/api/dispatch/service-requests/${deadlineAccepted.request.id}/first-response`,
        {
          idempotencyKey: randomUUID(),
          expectedVersion: deadlineAccepted.request.stateVersion,
          channel: "portal_follow_up",
          summary: "已联系客户核对请求内容，确认当前没有可验证的售后故障事实。",
        },
      );
      const deadlineResponded = await deadlineFirstResponse.json();
      clock = new Date(deadlineAccepted.sla.restorationDueAt);
      const rejectedAtDeadline = await jsonCommand(
        deadlineSession,
        `/api/dispatch/service-requests/${deadlineAccepted.request.id}/triage`,
        {
          idempotencyKey: randomUUID(),
          expectedVersion: deadlineResponded.request.stateVersion,
          severity: "unavailable",
          priority: "high",
          severityOverrideReason: null,
          priorityOverrideReason: null,
          decision: {
            kind: "reject",
            reasonCode: "no_meaningful_content",
            reasonDetail: "回访核对后确认原请求没有可验证的设备售后现象。",
          },
        },
      );
      expect(rejectedAtDeadline.status).toBe(200);
      await expect(rejectedAtDeadline.json()).resolves.toMatchObject({
        sla: {
          restorationStoppedAt: deadlineAccepted.sla.restorationDueAt,
          restorationResult: "breached",
        },
      });
    } finally {
      clock = originalClock;
    }

    const consultationSession = await createSession();
    await switchIdentity(consultationSession, "customer_operator");
    const consultationWorkspace = await readWorkspace(consultationSession);
    const consultationAcceptedResponse = await jsonCommand(
      consultationSession,
      "/api/service-requests",
      {
        idempotencyKey: randomUUID(),
        deviceId: consultationWorkspace.devices[0].id,
        symptoms: ["other"],
        description: "仅包含无法识别的测试文字，没有可核对的设备售后现象。",
        attachments: [],
      },
    );
    const consultationAccepted = await consultationAcceptedResponse.json();
    expect(consultationAccepted.sla).toMatchObject({
      restorationStartedAt: null,
      restorationDueAt: null,
    });
    await switchIdentity(consultationSession, "dispatch");
    const consultationFirstResponse = await jsonCommand(
      consultationSession,
      `/api/dispatch/service-requests/${consultationAccepted.request.id}/first-response`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: consultationAccepted.request.stateVersion,
        channel: "simulated_phone",
        summary: "已联系报告人核对内容，确认没有可继续处理的售后事实。",
      },
    );
    const consultationResponded = await consultationFirstResponse.json();
    const consultationRejected = await jsonCommand(
      consultationSession,
      `/api/dispatch/service-requests/${consultationAccepted.request.id}/triage`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: consultationResponded.request.stateVersion,
        severity: "consultation",
        priority: "low",
        severityOverrideReason: null,
        priorityOverrideReason: null,
        decision: {
          kind: "reject",
          reasonCode: "no_meaningful_content",
          reasonDetail: "回访确认请求只有测试文字，没有可核对的设备售后现象。",
        },
      },
    );
    expect(consultationRejected.status).toBe(200);
    await expect(consultationRejected.json()).resolves.toMatchObject({
      sla: {
        restorationStartedAt: null,
        restorationDueAt: null,
        restorationStoppedAt: null,
        restorationResult: null,
      },
    });
  });

  it("安全危险不可降级或远程，并沿既有唯一紧急工单继续", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_admin");
    const workspace = await readWorkspace(session);
    const acceptedResponse = await jsonCommand(
      session,
      "/api/service-requests",
      {
        idempotencyKey: randomUUID(),
        deviceId: workspace.devices[2].id,
        symptoms: ["burning_smell", "charging_stopped"],
        description: "设备出现焦味并停止充电，客户已停止使用并远离设备。",
        attachments: [],
      },
    );
    const accepted = await acceptedResponse.json();
    const emergencyWorkOrderId = accepted.workOrder.id;
    await switchIdentity(session, "dispatch");
    const firstResponse = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${accepted.request.id}/first-response`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: accepted.request.stateVersion,
        channel: "simulated_phone",
        summary: "已确认客户保持停止使用并远离设备，安全状态继续有效。",
      },
    );
    const responded = await firstResponse.json();

    const downgrade = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${accepted.request.id}/triage`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: responded.request.stateVersion,
        severity: "unavailable",
        priority: "high",
        severityOverrideReason: "现场工程师资源不足，尝试降低严重度。",
        priorityOverrideReason: "当前备件库存不足，尝试降低优先级。",
        decision: { kind: "onsite" },
      },
    );
    expect(downgrade.status).toBe(422);
    await expect(downgrade.json()).resolves.toMatchObject({
      error: "safety_downgrade_forbidden",
    });

    const remote = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${accepted.request.id}/triage`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: responded.request.stateVersion,
        severity: "safety_hazard",
        priority: "emergency",
        severityOverrideReason: null,
        priorityOverrideReason: null,
        decision: { kind: "remote" },
      },
    );
    expect(remote.status).toBe(422);
    await expect(remote.json()).resolves.toMatchObject({
      error: "invalid_fulfillment_path",
    });

    const stale = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${accepted.request.id}/triage`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: accepted.request.stateVersion,
        severity: "safety_hazard",
        priority: "emergency",
        severityOverrideReason: null,
        priorityOverrideReason: null,
        decision: { kind: "onsite" },
      },
    );
    expect(stale.status).toBe(409);
    await expect(stale.json()).resolves.toMatchObject({
      error: "service_request_changed",
    });

    const onsite = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${accepted.request.id}/triage`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: responded.request.stateVersion,
        severity: "safety_hazard",
        priority: "emergency",
        severityOverrideReason: null,
        priorityOverrideReason: null,
        decision: { kind: "onsite" },
      },
    );
    expect(onsite.status).toBe(200);
    const result = await onsite.json();
    expect(result).toMatchObject({
      request: {
        status: "in_progress",
        severity: "safety_hazard",
        priority: "emergency",
        acceptedAt: accepted.request.acceptedAt,
      },
      device: { status: "inactive_pending_inspection" },
      workOrder: {
        id: emergencyWorkOrderId,
        emergency: true,
        status: "pending_dispatch",
      },
      triageDecision: {
        decision: "onsite",
        workOrderId: emergencyWorkOrderId,
      },
      sla: {
        startedAt: accepted.sla.startedAt,
        responseStartedAt: accepted.sla.responseStartedAt,
        restorationStartedAt: accepted.sla.restorationStartedAt,
        restorationStoppedAt: null,
      },
    });

    const count = await fixture.adminPool.query<{ work_orders: string }>(
      `select count(*) as work_orders
       from app.service_work_orders
       where sandbox_id = $1 and request_id = $2`,
      [session.sandboxId, accepted.request.id],
    );
    expect(count.rows[0].work_orders).toBe("1");

    await switchIdentity(session, "customer_admin");
    const forbidden = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${accepted.request.id}/triage`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: result.request.stateVersion,
        severity: "safety_hazard",
        priority: "emergency",
        severityOverrideReason: null,
        priorityOverrideReason: null,
        decision: { kind: "onsite" },
      },
    );
    expect(forbidden.status).toBe(403);
    await expect(forbidden.json()).resolves.toMatchObject({
      error: "action_forbidden",
    });
  });

  it("调度队列按安全与 SLA 风险排序，筛选计数来自同一真实队列", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_admin");
    const workspace = await readWorkspace(session);

    const ordinaryResponse = await jsonCommand(
      session,
      "/api/service-requests",
      {
        idempotencyKey: randomUUID(),
        deviceId: workspace.devices[0].id,
        symptoms: ["charging_stopped"],
        description: "设备无法启动充电，客户经营受到影响并等待调度处理。",
        attachments: [],
      },
    );
    const ordinary = await ordinaryResponse.json();
    const safetyResponse = await jsonCommand(session, "/api/service-requests", {
      idempotencyKey: randomUUID(),
      deviceId: workspace.devices[1].id,
      symptoms: ["burning_smell", "charging_stopped"],
      description: "设备出现明显焦味，客户已经停用设备并远离现场。",
      attachments: [],
    });
    const safety = await safetyResponse.json();
    const originalClock = clock;
    try {
      clock = new Date(Date.parse(ordinary.sla.responseDueAt) + 60_000);

      await switchIdentity(session, "dispatch");
      const lateFirstResponse = await jsonCommand(
        session,
        `/api/dispatch/service-requests/${ordinary.request.id}/first-response`,
        {
          idempotencyKey: randomUUID(),
          expectedVersion: ordinary.request.stateVersion,
          channel: "portal_follow_up",
          summary:
            "已完成迟到回访并确认客户现象，响应超时事实必须继续进入风险队列。",
        },
      );
      expect(lateFirstResponse.status).toBe(200);
      await expect(lateFirstResponse.json()).resolves.toMatchObject({
        sla: { responseResult: "breached" },
      });
      const allResponse = await fetch(
        `${apiServer.baseUrl}/api/dispatch/service-requests?filter=all`,
        { headers: { cookie: session.cookie } },
      );
      expect(allResponse.status).toBe(200);
      const all = await allResponse.json();
      expect(all).toMatchObject({
        filter: "all",
        identity: { identityKey: "dispatch", displayName: "罗宁" },
        counts: {
          all: 2,
          safety: 1,
          slaRisk: 2,
          businessBlocked: 2,
        },
      });
      expect(all.items).toHaveLength(all.counts.all);
      expect(
        all.items.map((item: { request: { id: string } }) => item.request.id),
      ).toEqual([safety.request.id, ordinary.request.id]);
      expect(all.items[0]).toMatchObject({
        request: {
          severity: "safety_hazard",
          priority: "emergency",
        },
        businessBlockage: "safety_stop",
        allowedActions: {
          recordFirstResponse: true,
          triage: false,
        },
      });
      expect(all.items[1]).toMatchObject({
        sla: { responseRisk: "breached", highestRisk: "breached" },
        businessBlockage: "full_service_blocked",
        allowedActions: {
          recordFirstResponse: false,
          triage: true,
        },
      });

      const riskResponse = await fetch(
        `${apiServer.baseUrl}/api/dispatch/service-requests?filter=sla_risk`,
        { headers: { cookie: session.cookie } },
      );
      expect(riskResponse.status).toBe(200);
      const risk = await riskResponse.json();
      expect(risk.filter).toBe("sla_risk");
      expect(risk.items).toHaveLength(risk.counts.slaRisk);
      expect(risk.items).toHaveLength(2);
      expect(risk.items[0].request.id).toBe(safety.request.id);
      expect(risk.items[1].request.id).toBe(ordinary.request.id);
    } finally {
      clock = originalClock;
    }
    const forbiddenSession = await createSession();
    await switchIdentity(forbiddenSession, "customer_operator");
    const forbidden = await fetch(
      `${apiServer.baseUrl}/api/dispatch/service-requests?filter=all`,
      { headers: { cookie: forbiddenSession.cookie } },
    );
    expect(forbidden.status).toBe(403);
  });

  it("SLA 75% 风险只按服务日历消耗计算", async () => {
    const originalClock = clock;
    clock = new Date("2026-08-11T09:00:00.000Z");
    try {
      const session = await createSession();
      await switchIdentity(session, "customer_operator");
      const workspace = await readWorkspace(session);
      const device = workspace.devices[2];
      await fixture.adminPool.query(
        `delete from app.service_contract_device_coverages
         where sandbox_id = $1 and device_id = $2`,
        [session.sandboxId, device.id],
      );

      const acceptedResponse = await jsonCommand(
        session,
        "/api/service-requests",
        {
          idempotencyKey: randomUUID(),
          deviceId: device.id,
          symptoms: ["charging_stopped"],
          description:
            "临近服务时段结束时设备停止充电，等待调度按服务日历处理。",
          attachments: [],
        },
      );
      expect(acceptedResponse.status).toBe(201);
      const accepted = await acceptedResponse.json();
      expect(accepted.entitlementSnapshot.serviceCalendarVersion).toBe(
        "standard-v1",
      );

      await switchIdentity(session, "dispatch");
      clock = new Date("2026-08-12T00:00:00.000Z");
      const beforeOpeningResponse = await fetch(
        `${apiServer.baseUrl}/api/dispatch/service-requests?filter=all`,
        { headers: { cookie: session.cookie } },
      );
      expect(beforeOpeningResponse.status).toBe(200);
      const beforeOpening = await beforeOpeningResponse.json();
      expect(beforeOpening.items[0]).toMatchObject({
        request: { id: accepted.request.id },
        sla: { responseRisk: "on_track" },
      });

      clock = new Date("2026-08-12T03:00:00.000Z");
      const atThresholdResponse = await fetch(
        `${apiServer.baseUrl}/api/dispatch/service-requests?filter=sla_risk`,
        { headers: { cookie: session.cookie } },
      );
      expect(atThresholdResponse.status).toBe(200);
      const atThreshold = await atThresholdResponse.json();
      expect(atThreshold.items[0]).toMatchObject({
        request: { id: accepted.request.id },
        sla: { responseRisk: "at_risk" },
      });
    } finally {
      clock = originalClock;
    }
  });

  it("安全响应在精确 75% 秒级边界进入风险队列", async () => {
    const originalClock = clock;
    try {
      const session = await createSession();
      await switchIdentity(session, "customer_admin");
      const workspace = await readWorkspace(session);
      const acceptedResponse = await jsonCommand(
        session,
        "/api/service-requests",
        {
          idempotencyKey: randomUUID(),
          deviceId: workspace.devices[2].id,
          symptoms: ["burning_smell", "charging_stopped"],
          description: "设备出现焦味并停止充电，客户已经停用设备并远离现场。",
          attachments: [],
        },
      );
      const accepted = await acceptedResponse.json();
      await switchIdentity(session, "dispatch");

      clock = new Date(Date.parse(accepted.request.acceptedAt) + 674_999);
      const beforeResponse = await fetch(
        `${apiServer.baseUrl}/api/dispatch/service-requests?filter=all`,
        { headers: { cookie: session.cookie } },
      );
      expect(beforeResponse.status).toBe(200);
      const before = await beforeResponse.json();
      expect(before.items[0]).toMatchObject({
        request: { id: accepted.request.id },
        sla: { responseRisk: "on_track" },
      });

      clock = new Date(Date.parse(accepted.request.acceptedAt) + 675_000);
      const exactResponse = await fetch(
        `${apiServer.baseUrl}/api/dispatch/service-requests?filter=sla_risk`,
        { headers: { cookie: session.cookie } },
      );
      expect(exactResponse.status).toBe(200);
      const exact = await exactResponse.json();
      expect(exact.items[0]).toMatchObject({
        request: { id: accepted.request.id },
        sla: { responseRisk: "at_risk" },
      });
    } finally {
      clock = originalClock;
    }
  });

  it("无合同请求继续受理，非安全覆盖需写原因并可进入远程路径", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_operator");
    const workspace = await readWorkspace(session);
    const device = workspace.devices[2];
    await fixture.adminPool.query(
      `delete from app.service_contract_device_coverages
       where sandbox_id = $1 and device_id = $2`,
      [session.sandboxId, device.id],
    );

    const acceptedResponse = await jsonCommand(
      session,
      "/api/service-requests",
      {
        idempotencyKey: randomUUID(),
        deviceId: device.id,
        symptoms: ["charging_stopped"],
        description: "设备暂时不能充电，但客户仍需要服务商完成诊断与处理。",
        attachments: [],
      },
    );
    expect(acceptedResponse.status).toBe(201);
    const accepted = await acceptedResponse.json();
    expect(accepted.entitlementSnapshot).toMatchObject({
      serviceLevel: "standard",
      contractId: null,
      contractVersionNumber: null,
    });

    await switchIdentity(session, "dispatch");
    const firstResponse = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${accepted.request.id}/first-response`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: accepted.request.stateVersion,
        channel: "portal_follow_up",
        summary: "已通过门户回访客户，确认设备现象和当前可用替代方案。",
      },
    );
    const responded = await firstResponse.json();
    const missingReasons = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${accepted.request.id}/triage`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: responded.request.stateVersion,
        severity: "degraded",
        priority: "normal",
        severityOverrideReason: null,
        priorityOverrideReason: null,
        decision: { kind: "remote" },
      },
    );
    expect(missingReasons.status).toBe(422);
    await expect(missingReasons.json()).resolves.toMatchObject({
      error: "override_reason_required",
    });

    const unsafeUpgrade = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${accepted.request.id}/triage`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: responded.request.stateVersion,
        severity: "safety_hazard",
        priority: "emergency",
        severityOverrideReason:
          "调度人工发现安全风险，但该命令不能绕过安全停用与紧急建单流程。",
        priorityOverrideReason:
          "安全危险需要进入专用安全升级流程后才能使用紧急优先级。",
        decision: { kind: "remote" },
      },
    );
    expect(unsafeUpgrade.status).toBe(422);
    await expect(unsafeUpgrade.json()).resolves.toMatchObject({
      error: "invalid_service_request",
    });

    const remote = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${accepted.request.id}/triage`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: responded.request.stateVersion,
        severity: "degraded",
        priority: "normal",
        severityOverrideReason:
          "回访确认设备仍可间歇充电，影响程度由完全不可用调整为降级。",
        priorityOverrideReason:
          "客户现场有可用替代设备，处理优先级按实际业务影响调整。",
        decision: { kind: "remote" },
      },
    );
    expect(remote.status).toBe(200);
    await expect(remote.json()).resolves.toMatchObject({
      request: {
        status: "in_progress",
        severity: "degraded",
        priority: "normal",
        acceptedAt: accepted.request.acceptedAt,
      },
      entitlementSnapshot: { serviceLevel: "standard", contractId: null },
      triageDecision: {
        systemSeverity: "unavailable",
        systemPriority: "high",
        finalSeverity: "degraded",
        finalPriority: "normal",
        severityOverrideReason:
          "回访确认设备仍可间歇充电，影响程度由完全不可用调整为降级。",
        priorityOverrideReason:
          "客户现场有可用替代设备，处理优先级按实际业务影响调整。",
        decision: "remote",
        workOrderId: null,
      },
      workOrder: null,
      sla: {
        startedAt: accepted.sla.startedAt,
        responseStartedAt: accepted.sla.responseStartedAt,
        restorationStartedAt: accepted.sla.restorationStartedAt,
      },
    });
  });

  it("远程或普通现场分诊后升级安全会取代当前路径并保持唯一紧急工单", async () => {
    for (const decision of ["remote", "onsite"] as const) {
      const session = await createSession();
      await switchIdentity(session, "customer_admin");
      const workspace = await readWorkspace(session);
      const acceptedResponse = await jsonCommand(
        session,
        "/api/service-requests",
        {
          idempotencyKey: randomUUID(),
          deviceId: workspace.devices[1].id,
          symptoms: ["intermittent_charging"],
          description: "设备充电过程偶发中断，当前没有观察到安全危险症状。",
          attachments: [],
        },
      );
      const accepted = await acceptedResponse.json();
      await switchIdentity(session, "dispatch");
      const firstResponse = await jsonCommand(
        session,
        `/api/dispatch/service-requests/${accepted.request.id}/first-response`,
        {
          idempotencyKey: randomUUID(),
          expectedVersion: accepted.request.stateVersion,
          channel: "portal_follow_up",
          summary: "已联系客户核对充电中断现象，当前没有收到安全危险报告。",
        },
      );
      const responded = await firstResponse.json();
      const triageResponse = await jsonCommand(
        session,
        `/api/dispatch/service-requests/${accepted.request.id}/triage`,
        {
          idempotencyKey: randomUUID(),
          expectedVersion: responded.request.stateVersion,
          severity: accepted.request.severity,
          priority: accepted.request.priority,
          severityOverrideReason: null,
          priorityOverrideReason: null,
          decision: { kind: decision },
        },
      );
      expect(triageResponse.status).toBe(200);
      const triaged = await triageResponse.json();
      const originalWorkOrderId = triaged.workOrder?.id ?? null;

      await switchIdentity(session, "customer_admin");
      const escalationResponse = await jsonCommand(
        session,
        `/api/service-requests/${accepted.request.id}/supplements`,
        {
          idempotencyKey: randomUUID(),
          expectedVersion: triaged.request.stateVersion,
          symptoms: ["burning_smell"],
          description: "再次尝试时闻到明显焦味，已立即停用设备并让人员远离。",
          attachments: [],
        },
      );
      expect(escalationResponse.status).toBe(200);
      const escalated = await escalationResponse.json();
      expect(escalated).toMatchObject({
        request: { severity: "safety_hazard", priority: "emergency" },
        workOrder: { emergency: true },
      });
      if (decision === "onsite") {
        expect(escalated.workOrder.id).toBe(originalWorkOrderId);
      }

      await switchIdentity(session, "dispatch");
      const dispatchDetailResponse = await fetch(
        `${apiServer.baseUrl}/api/dispatch/service-requests/${accepted.request.id}`,
        { headers: { cookie: session.cookie } },
      );
      expect(dispatchDetailResponse.status).toBe(200);
      const dispatchDetail = await dispatchDetailResponse.json();
      expect(dispatchDetail).toMatchObject({
        systemAssessment: {
          severity: "safety_hazard",
          priority: "emergency",
        },
        triageDecision: { decision },
        triageSupersession: {
          triageDecisionId: triaged.triageDecision.id,
          reason: "safety_escalation",
          requiredDecision: "onsite",
          immutable: true,
        },
        workOrder: { emergency: true },
      });

      const evidence = await fixture.adminPool.query<{
        decisions: string;
        supersessions: string;
        work_orders: string;
        work_order_emergency: boolean;
        event_keys: string[];
        audit_snapshot: Record<string, unknown>;
      }>(
        `select
           (select count(*) from app.service_request_triage_decisions
            where sandbox_id = $1 and request_id = $2)::text as decisions,
           (select count(*) from app.service_request_triage_supersessions
            where sandbox_id = $1 and request_id = $2)::text as supersessions,
           (select count(*) from app.service_work_orders
            where sandbox_id = $1 and request_id = $2)::text as work_orders,
           (select emergency from app.service_work_orders
            where sandbox_id = $1 and request_id = $2) as work_order_emergency,
           (select array_agg(event_key order by occurred_at, id)
            from app.service_request_timeline_events
            where sandbox_id = $1 and request_id = $2
              and event_key in (
                'triage-superseded-by-safety',
                'emergency-work-order-created',
                'work-order-escalated-to-emergency'
              )) as event_keys,
           (select after_snapshot from app.service_request_audit_events
            where sandbox_id = $1 and request_id = $2
              and action_key = 'supplement'
            order by occurred_at desc limit 1) as audit_snapshot`,
        [session.sandboxId, accepted.request.id],
      );
      expect(evidence.rows[0]).toMatchObject({
        decisions: "1",
        supersessions: "1",
        work_orders: "1",
        work_order_emergency: true,
        audit_snapshot: {
          supersededTriageDecisionId: triaged.triageDecision.id,
          requiredDecision: "onsite",
          workOrderEmergency: true,
        },
      });
      expect(evidence.rows[0].event_keys).toContain(
        "triage-superseded-by-safety",
      );
      expect(evidence.rows[0].event_keys).toContain(
        decision === "onsite"
          ? "work-order-escalated-to-emergency"
          : "emergency-work-order-created",
      );
    }
  });

  it("历史普通补报后通过再次提交升级安全会使用本次命令时间取代分诊", async () => {
    const originalClock = clock;
    try {
      const session = await createSession();
      await switchIdentity(session, "customer_admin");
      const workspace = await readWorkspace(session);
      const device = workspace.devices[1];
      const acceptedResponse = await jsonCommand(
        session,
        "/api/service-requests",
        {
          idempotencyKey: randomUUID(),
          deviceId: device.id,
          symptoms: ["intermittent_charging"],
          description: "设备充电偶发中断，当前没有安全危险症状。",
          attachments: [],
        },
      );
      const accepted = await acceptedResponse.json();

      clock = new Date(originalClock.getTime() + 60_000);
      const ordinarySupplementResponse = await jsonCommand(
        session,
        `/api/service-requests/${accepted.request.id}/supplements`,
        {
          idempotencyKey: randomUUID(),
          expectedVersion: accepted.request.stateVersion,
          symptoms: ["other"],
          description: "补充现场网络正常，充电中断仍会偶发出现。",
          attachments: [],
        },
      );
      const supplemented = await ordinarySupplementResponse.json();

      clock = new Date(originalClock.getTime() + 120_000);
      await switchIdentity(session, "dispatch");
      const firstResponse = await jsonCommand(
        session,
        `/api/dispatch/service-requests/${accepted.request.id}/first-response`,
        {
          idempotencyKey: randomUUID(),
          expectedVersion: supplemented.request.stateVersion,
          channel: "portal_follow_up",
          summary: "已联系客户核对间歇中断现象，暂未收到安全危险报告。",
        },
      );
      const responded = await firstResponse.json();

      clock = new Date(originalClock.getTime() + 180_000);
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
      const triaged = await triageResponse.json();

      clock = new Date(originalClock.getTime() + 240_000);
      await switchIdentity(session, "customer_admin");
      const escalationResponse = await jsonCommand(
        session,
        "/api/service-requests",
        {
          idempotencyKey: randomUUID(),
          deviceId: device.id,
          symptoms: ["burning_smell"],
          description: "刚才再次尝试时闻到明显焦味，已停用设备并远离。",
          attachments: [],
        },
      );
      expect(escalationResponse.status).toBe(200);
      const escalated = await escalationResponse.json();
      expect(escalated).toMatchObject({
        existingActiveRequest: true,
        request: { id: accepted.request.id, severity: "safety_hazard" },
      });

      await switchIdentity(session, "dispatch");
      const detailResponse = await fetch(
        `${apiServer.baseUrl}/api/dispatch/service-requests/${accepted.request.id}`,
        { headers: { cookie: session.cookie } },
      );
      expect(detailResponse.status).toBe(200);
      const detail = await detailResponse.json();
      expect(detail.triageSupersession.supersededAt).toBe(clock.toISOString());
      expect(detail.triageSupersession.supersededAt).toBe(
        escalated.completedAt,
      );
      expect(
        Date.parse(detail.triageSupersession.supersededAt),
      ).toBeGreaterThan(Date.parse(triaged.triageDecision.decidedAt));
    } finally {
      clock = originalClock;
    }
  });

  it("普通现场分诊并发时原子创建最多一张工单并支持幂等重放", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_admin");
    const workspace = await readWorkspace(session);
    const acceptedResponse = await jsonCommand(
      session,
      "/api/service-requests",
      {
        idempotencyKey: randomUUID(),
        deviceId: workspace.devices[3].id,
        symptoms: ["visible_damage", "charging_stopped"],
        description: "枪头外壳可见破损且无法充电，需要安排现场检查。",
        attachments: [],
      },
    );
    const accepted = await acceptedResponse.json();
    await switchIdentity(session, "dispatch");
    const firstResponse = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${accepted.request.id}/first-response`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: accepted.request.stateVersion,
        channel: "simulated_phone",
        summary: "已电话核对破损位置并要求客户在现场检查前停止使用设备。",
      },
    );
    const responded = await firstResponse.json();
    const keys = [randomUUID(), randomUUID()];
    const body = {
      expectedVersion: responded.request.stateVersion,
      severity: responded.request.severity,
      priority: responded.request.priority,
      severityOverrideReason: null,
      priorityOverrideReason: null,
      decision: { kind: "onsite" },
    };
    const attempts = await Promise.all(
      keys.map((idempotencyKey) =>
        jsonCommand(
          session,
          `/api/dispatch/service-requests/${accepted.request.id}/triage`,
          { idempotencyKey, ...body },
        ),
      ),
    );
    expect(attempts.map((response) => response.status).sort()).toEqual([
      200, 409,
    ]);
    const winningIndex = attempts.findIndex(
      (response) => response.status === 200,
    );
    const winner = await attempts[winningIndex].json();
    expect(winner).toMatchObject({
      replayed: false,
      request: { status: "in_progress" },
      triageDecision: {
        decision: "onsite",
        workOrderId: winner.workOrder.id,
      },
      workOrder: { emergency: false, status: "pending_dispatch" },
    });
    const replay = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${accepted.request.id}/triage`,
      { idempotencyKey: keys[winningIndex], ...body },
    );
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toMatchObject({
      replayed: true,
      workOrder: { id: winner.workOrder.id },
    });
    const count = await fixture.adminPool.query<{ work_orders: string }>(
      `select count(*) as work_orders
       from app.service_work_orders
       where sandbox_id = $1 and request_id = $2`,
      [session.sandboxId, accepted.request.id],
    );
    expect(count.rows[0].work_orders).toBe("1");
  });

  it("提交函数返回会话失效码时映射为沙箱不存在而非 503", () => {
    expect(() =>
      submitServiceRequestFromResult({
        rows: [
          {
            result_snapshot: null,
            replayed: false,
            existing_active_request: false,
            completed_at: clock,
            error_code: "WEILU_SANDBOX_SESSION_INVALID",
          },
        ],
      }),
    ).toThrow(SandboxNotFoundError);
  });

  it("当前被分配且具备产品技能的工程师在线提交不可变远程服务记录", async () => {
    const session = await createSession();
    const triaged = await createRemoteServiceRequest(session);
    await switchIdentity(session, "engineer");

    const assignedResponse = await fetch(
      `${apiServer.baseUrl}/api/engineer/remote-service-requests`,
      { headers: { cookie: session.cookie } },
    );
    expect(assignedResponse.status).toBe(200);
    await expect(assignedResponse.json()).resolves.toMatchObject({
      identity: { identityKey: "engineer", displayName: "陈川" },
      items: [
        {
          request: { id: triaged.request.id, status: "in_progress" },
          remoteAssignment: {
            engineerKey: "chen-chuan",
            requiredSkill: "ac-7kw",
          },
          remoteServiceRecords: [],
        },
      ],
    });

    const response = await jsonCommand(
      session,
      `/api/engineer/service-requests/${triaged.request.id}/remote-records`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: triaged.request.stateVersion,
        customerSymptoms:
          "客户反馈充电约十分钟后偶发中断，重新插枪可短暂恢复。",
        guidanceSteps: [
          {
            instruction: "在设备待机状态下重新插紧充电枪，并观察指示灯一分钟。",
            visibility: "customer_visible",
          },
          {
            instruction: "核对 MC-AC7 远程指导清单，未发现需要现场测试的征兆。",
            visibility: "internal",
          },
        ],
        customerFeedback: "客户按步骤操作后连续试充十五分钟，暂未再次中断。",
        durationMinutes: 18,
        correctionOfRecordId: null,
        correctionReason: null,
      },
    );

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({
      replayed: false,
      request: {
        id: triaged.request.id,
        status: "in_progress",
        stateVersion: triaged.request.stateVersion + 1,
      },
      remoteAssignment: {
        engineerKey: "chen-chuan",
        engineer: { identityKey: "engineer", displayName: "陈川" },
        requiredSkill: "ac-7kw",
      },
      remoteServiceRecords: [
        {
          version: 1,
          customerSymptoms:
            "客户反馈充电约十分钟后偶发中断，重新插枪可短暂恢复。",
          guidanceSteps: [
            {
              instruction:
                "在设备待机状态下重新插紧充电枪，并观察指示灯一分钟。",
              visibility: "customer_visible",
            },
            {
              instruction:
                "核对 MC-AC7 远程指导清单，未发现需要现场测试的征兆。",
              visibility: "internal",
            },
          ],
          customerFeedback: "客户按步骤操作后连续试充十五分钟，暂未再次中断。",
          durationMinutes: 18,
          submittedBy: { identityKey: "engineer", displayName: "陈川" },
          immutable: true,
        },
      ],
      fulfillmentResult: null,
      customerConfirmation: null,
      workOrder: null,
    });
  });

  it("非当前工程师不能提交远程服务记录", async () => {
    const session = await createSession();
    const triaged = await createRemoteServiceRequest(session);
    await fixture.adminPool.query(
      `update app.survey_engineers
       set identity_key = null
       where sandbox_id = $1 and engineer_key = 'chen-chuan'`,
      [session.sandboxId],
    );
    await switchIdentity(session, "engineer");

    const response = await jsonCommand(
      session,
      `/api/engineer/service-requests/${triaged.request.id}/remote-records`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: triaged.request.stateVersion,
        customerSymptoms: "客户反馈设备仍会偶发中断。",
        guidanceSteps: [
          {
            instruction: "请重新插紧充电枪并观察指示灯一分钟。",
            visibility: "customer_visible",
          },
        ],
        customerFeedback: "客户完成步骤后暂时恢复充电。",
        durationMinutes: 12,
        correctionOfRecordId: null,
        correctionReason: null,
      },
    );

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: "action_forbidden",
    });
  });

  it("当前工程师缺少对应产品技能时不能提交远程服务记录", async () => {
    const session = await createSession();
    const triaged = await createRemoteServiceRequest(session);
    await fixture.adminPool.query(
      `delete from app.survey_engineer_skills
       where sandbox_id = $1
         and engineer_key = 'chen-chuan'
         and skill_key = 'ac-7kw'`,
      [session.sandboxId],
    );
    await switchIdentity(session, "engineer");

    const assignedResponse = await fetch(
      `${apiServer.baseUrl}/api/engineer/remote-service-requests`,
      { headers: { cookie: session.cookie } },
    );
    expect(assignedResponse.status).toBe(200);
    await expect(assignedResponse.json()).resolves.toMatchObject({ items: [] });

    const response = await jsonCommand(
      session,
      `/api/engineer/service-requests/${triaged.request.id}/remote-records`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: triaged.request.stateVersion,
        customerSymptoms: "客户反馈设备仍会偶发中断。",
        guidanceSteps: [
          {
            instruction: "请重新插紧充电枪并观察指示灯一分钟。",
            visibility: "customer_visible",
          },
        ],
        customerFeedback: "客户完成步骤后暂时恢复充电。",
        durationMinutes: 12,
        correctionOfRecordId: null,
        correctionReason: null,
      },
    );

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: "action_forbidden",
    });
  });

  it("停用待检设备即使当前请求不是安全危险也不能进入或完成远程路径", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_operator");
    const workspace = await readWorkspace(session);
    const device = workspace.devices[1];
    const acceptedResponse = await jsonCommand(
      session,
      "/api/service-requests",
      {
        idempotencyKey: randomUUID(),
        deviceId: device.id,
        symptoms: ["intermittent_charging"],
        description: "设备偶发中断，当前没有焦味、冒烟或异常发热。",
        attachments: [],
      },
    );
    const accepted = await acceptedResponse.json();
    await switchIdentity(session, "dispatch");
    const firstResponse = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${accepted.request.id}/first-response`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: accepted.request.stateVersion,
        channel: "portal_follow_up",
        summary: "已核对非安全症状，但设备当前已被独立标记为停用待检。",
      },
    );
    const responded = await firstResponse.json();
    await fixture.adminPool.query(
      `update app.installation_devices set status = 'inactive_pending_inspection'
       where sandbox_id = $1 and id = $2`,
      [session.sandboxId, device.id],
    );

    const blockedTriage = await jsonCommand(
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
    expect(blockedTriage.status).toBe(422);
    await expect(blockedTriage.json()).resolves.toMatchObject({
      error: "invalid_fulfillment_path",
    });

    await fixture.adminPool.query(
      `update app.installation_devices set status = 'active'
       where sandbox_id = $1 and id = $2`,
      [session.sandboxId, device.id],
    );
    const triage = await jsonCommand(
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
    expect(triage.status).toBe(200);
    const triaged = await triage.json();
    await fixture.adminPool.query(
      `update app.installation_devices set status = 'inactive_pending_inspection'
       where sandbox_id = $1 and id = $2`,
      [session.sandboxId, device.id],
    );
    await switchIdentity(session, "engineer");
    const blockedRecord = await jsonCommand(
      session,
      `/api/engineer/service-requests/${accepted.request.id}/remote-records`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: triaged.request.stateVersion,
        customerSymptoms: "客户反馈设备仍会偶发中断。",
        guidanceSteps: [
          {
            instruction: "请保持设备停用并等待现场检查。",
            visibility: "customer_visible",
          },
        ],
        customerFeedback: "客户确认设备保持停用。",
        durationMinutes: 8,
        correctionOfRecordId: null,
        correctionReason: null,
      },
    );
    expect(blockedRecord.status).toBe(422);

    await fixture.adminPool.query(
      `update app.installation_devices set status = 'active'
       where sandbox_id = $1 and id = $2`,
      [session.sandboxId, device.id],
    );
    const recorded = await submitRemoteServiceRecord(session, triaged);
    await fixture.adminPool.query(
      `update app.installation_devices set status = 'inactive_pending_inspection'
       where sandbox_id = $1 and id = $2`,
      [session.sandboxId, device.id],
    );
    await switchIdentity(session, "customer_operator");
    const blockedConfirmation = await jsonCommand(
      session,
      `/api/service-requests/${accepted.request.id}/remote-resolution-confirmation`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: recorded.request.stateVersion,
        remoteRecordId: recorded.remoteServiceRecords[0].id,
        expectedRecordVersion: recorded.remoteServiceRecords[0].version,
      },
    );
    expect(blockedConfirmation.status).toBe(422);
    await expect(blockedConfirmation.json()).resolves.toMatchObject({
      error: "invalid_fulfillment_path",
    });
  });

  it("客户操作员确认功能恢复后原子形成远程解决结果并停止恢复时限", async () => {
    const session = await createSession();
    const triaged = await createRemoteServiceRequest(session);
    const recorded = await submitRemoteServiceRecord(session, triaged);
    const record = recorded.remoteServiceRecords[0];
    await switchIdentity(session, "customer_operator");
    const idempotencyKey = randomUUID();
    const confirmationBody = {
      idempotencyKey,
      expectedVersion: recorded.request.stateVersion,
      remoteRecordId: record.id,
      expectedRecordVersion: record.version,
    };

    const response = await jsonCommand(
      session,
      `/api/service-requests/${triaged.request.id}/remote-resolution-confirmation`,
      confirmationBody,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      replayed: false,
      request: {
        id: triaged.request.id,
        status: "resolved",
        stateVersion: recorded.request.stateVersion + 1,
      },
      remoteServiceRecords: [
        {
          id: record.id,
          version: 1,
          guidanceSteps: [
            {
              instruction:
                "在设备待机状态下重新插紧充电枪，并观察指示灯一分钟。",
              visibility: "customer_visible",
            },
          ],
          immutable: true,
        },
      ],
      fulfillmentResult: {
        type: "remote_resolution",
        final: true,
        remoteRecordId: record.id,
        recordedAt: clock.toISOString(),
      },
      customerConfirmation: {
        result: "accepted",
        remoteRecordId: record.id,
        confirmedBy: {
          identityKey: "customer_operator",
          displayName: "唐唯",
        },
        confirmedAt: clock.toISOString(),
      },
      sla: {
        restorationStoppedAt: clock.toISOString(),
        restorationResult: "met",
      },
      workOrder: null,
      timeline: expect.arrayContaining([
        expect.objectContaining({
          eventKey: "remote-service-record-submitted",
        }),
        expect.objectContaining({ eventKey: "remote-resolution-confirmed" }),
      ]),
    });

    const replay = await jsonCommand(
      session,
      `/api/service-requests/${triaged.request.id}/remote-resolution-confirmation`,
      confirmationBody,
    );
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toMatchObject({
      replayed: true,
      request: { status: "resolved" },
      fulfillmentResult: { type: "remote_resolution" },
      customerConfirmation: { result: "accepted" },
    });
  });

  it("咨询类请求远程确认后不制造不存在的恢复 SLA 结果", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_operator");
    const workspace = await readWorkspace(session);
    const acceptedResponse = await jsonCommand(
      session,
      "/api/service-requests",
      {
        idempotencyKey: randomUUID(),
        deviceId: workspace.devices[2].id,
        symptoms: ["other"],
        description: "咨询设备例行维护后的联网状态检查，没有功能中断。",
        attachments: [],
      },
    );
    const accepted = await acceptedResponse.json();
    expect(accepted.request.severity).toBe("consultation");
    await switchIdentity(session, "dispatch");
    const response = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${accepted.request.id}/first-response`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: accepted.request.stateVersion,
        channel: "portal_follow_up",
        summary: "已确认这是联网状态咨询，不涉及设备功能中断或安全危险。",
      },
    );
    const responded = await response.json();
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
    const triaged = await triageResponse.json();
    const recorded = await submitRemoteServiceRecord(session, triaged);
    await switchIdentity(session, "customer_operator");
    const confirmation = await jsonCommand(
      session,
      `/api/service-requests/${accepted.request.id}/remote-resolution-confirmation`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: recorded.request.stateVersion,
        remoteRecordId: recorded.remoteServiceRecords[0].id,
        expectedRecordVersion: recorded.remoteServiceRecords[0].version,
      },
    );
    expect(confirmation.status).toBe(200);
    await expect(confirmation.json()).resolves.toMatchObject({
      request: { status: "resolved" },
      fulfillmentResult: { type: "remote_resolution" },
      sla: {
        restorationDueAt: null,
        restorationStoppedAt: null,
        restorationResult: null,
      },
    });
  });

  it("服务商角色、主管和工程师都不能代替客户确认远程恢复", async () => {
    const session = await createSession();
    const triaged = await createRemoteServiceRequest(session);
    const recorded = await submitRemoteServiceRecord(session, triaged);
    const record = recorded.remoteServiceRecords[0];

    for (const identityKey of ["dispatch", "supervisor", "engineer"] as const) {
      await switchIdentity(session, identityKey);
      const response = await jsonCommand(
        session,
        `/api/service-requests/${triaged.request.id}/remote-resolution-confirmation`,
        {
          idempotencyKey: randomUUID(),
          expectedVersion: recorded.request.stateVersion,
          remoteRecordId: record.id,
          expectedRecordVersion: record.version,
        },
      );
      expect(response.status).toBe(403);
      await expect(response.json()).resolves.toMatchObject({
        error: "action_forbidden",
      });
    }
  });

  it("远程服务错误以更正版本保留原记录，客户不能确认陈旧版本", async () => {
    const session = await createSession();
    const triaged = await createRemoteServiceRequest(session);
    const recorded = await submitRemoteServiceRecord(session, triaged);
    const original = recorded.remoteServiceRecords[0];

    const correctionResponse = await jsonCommand(
      session,
      `/api/engineer/service-requests/${triaged.request.id}/remote-records`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: recorded.request.stateVersion,
        customerSymptoms:
          "客户更正反馈：中断发生在充电约十二分钟后，重新插枪可短暂恢复。",
        guidanceSteps: [
          {
            instruction: "在设备待机状态下重新插紧充电枪，并观察指示灯两分钟。",
            visibility: "customer_visible",
          },
          {
            instruction: "内部复核远程清单，无需现场带电或保护测试。",
            visibility: "internal",
          },
        ],
        customerFeedback: "客户按更正步骤连续试充二十分钟，暂未再次中断。",
        durationMinutes: 22,
        correctionOfRecordId: original.id,
        correctionReason: "客户补充了准确的中断时点，并更正了观察时长。",
      },
    );
    expect(correctionResponse.status).toBe(201);
    const corrected = await correctionResponse.json();
    expect(corrected.remoteServiceRecords).toMatchObject([
      { id: original.id, version: 1, immutable: true },
      {
        version: 2,
        correctionOfRecordId: original.id,
        correctionReason: "客户补充了准确的中断时点，并更正了观察时长。",
        immutable: true,
      },
    ]);

    await expect(
      fixture.adminPool.query(
        `update app.service_request_remote_records
         set customer_feedback = '试图静默覆盖'
         where sandbox_id = $1 and id = $2`,
        [session.sandboxId, original.id],
      ),
    ).rejects.toThrow("WEILU_REMOTE_SERVICE_RECORD_IMMUTABLE");

    await switchIdentity(session, "customer_admin");
    const detailResponse = await fetch(
      `${apiServer.baseUrl}/api/service-requests/${triaged.request.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(detailResponse.status).toBe(200);
    const detail = await detailResponse.json();
    expect(detail.remoteServiceRecords).toMatchObject([
      {
        version: 1,
        guidanceSteps: [
          expect.objectContaining({ visibility: "customer_visible" }),
        ],
      },
      {
        version: 2,
        guidanceSteps: [
          expect.objectContaining({ visibility: "customer_visible" }),
        ],
      },
    ]);
    expect(
      detail.remoteServiceRecords.flatMap(
        (record: { guidanceSteps: Array<{ visibility: string }> }) =>
          record.guidanceSteps,
      ),
    ).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ visibility: "internal" }),
      ]),
    );

    const stale = await jsonCommand(
      session,
      `/api/service-requests/${triaged.request.id}/remote-resolution-confirmation`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: corrected.request.stateVersion,
        remoteRecordId: original.id,
        expectedRecordVersion: original.version,
      },
    );
    expect(stale.status).toBe(409);
    await expect(stale.json()).resolves.toMatchObject({
      error: "remote_service_record_changed",
    });
  });

  it("调度沿原请求转现场且不复制权益或向客户泄露内部原因", async () => {
    const session = await createSession();
    const triaged = await createRemoteServiceRequest(session);
    const recorded = await submitRemoteServiceRecord(session, triaged);
    await switchIdentity(session, "dispatch");
    const internalFallbackReason =
      "内部排班备注：明日上午由值班工程师携带测试仪到场，客户无需知晓人员安排。";

    const response = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${triaged.request.id}/onsite-fallback`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: recorded.request.stateVersion,
        reason: internalFallbackReason,
      },
    );

    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result).toMatchObject({
      replayed: false,
      request: {
        id: triaged.request.id,
        status: "in_progress",
        stateVersion: recorded.request.stateVersion + 1,
      },
      entitlementSnapshot: {
        id: triaged.entitlementSnapshot.id,
        serviceRequestObjectId:
          triaged.entitlementSnapshot.serviceRequestObjectId,
      },
      triageDecision: { decision: "remote", workOrderId: null },
      remoteOnsiteFallback: {
        customerSummary: "远程路径未完成，服务已沿同一请求转入现场履约。",
        reason: internalFallbackReason,
        transitionedBy: { identityKey: "dispatch", displayName: "罗宁" },
        immutable: true,
      },
      remoteServiceRecords: [{ version: 1, immutable: true }],
      workOrder: {
        status: "pending_dispatch",
        emergency: false,
      },
      fulfillmentResult: null,
      customerConfirmation: null,
      sla: {
        restorationStoppedAt: null,
        restorationResult: null,
      },
      timeline: expect.arrayContaining([
        expect.objectContaining({ eventKey: "remote-path-moved-onsite" }),
      ]),
    });

    const counts = await fixture.adminPool.query<{
      requests: string;
      entitlement_snapshots: string;
      work_orders: string;
    }>(
      `select
        (select count(*) from app.service_requests
         where sandbox_id = $1 and id = $2) as requests,
        (select count(*) from app.service_entitlement_snapshots
         where sandbox_id = $1 and service_request_object_id = $3) as entitlement_snapshots,
        (select count(*) from app.service_work_orders
         where sandbox_id = $1 and request_id = $2) as work_orders`,
      [
        session.sandboxId,
        triaged.request.id,
        triaged.entitlementSnapshot.serviceRequestObjectId,
      ],
    );
    expect(counts.rows[0]).toEqual({
      requests: "1",
      entitlement_snapshots: "1",
      work_orders: "1",
    });

    const queueResponse = await fetch(
      `${apiServer.baseUrl}/api/dispatch/service-requests?filter=all`,
      { headers: { cookie: session.cookie } },
    );
    expect(queueResponse.status).toBe(200);
    const queue = await queueResponse.json();
    expect(queue.remoteFollowups).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ request: { id: triaged.request.id } }),
      ]),
    );

    await switchIdentity(session, "engineer");
    const engineerWorkspaceResponse = await fetch(
      `${apiServer.baseUrl}/api/engineer/remote-service-requests`,
      { headers: { cookie: session.cookie } },
    );
    const engineerWorkspace = await engineerWorkspaceResponse.json();
    expect(engineerWorkspace.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          request: expect.objectContaining({ id: triaged.request.id }),
          remoteOnsiteFallback: expect.objectContaining({
            workOrderId: result.workOrder.id,
          }),
        }),
      ]),
    );

    await switchIdentity(session, "customer_operator");
    const customerDetailResponse = await fetch(
      `${apiServer.baseUrl}/api/service-requests/${triaged.request.id}`,
      { headers: { cookie: session.cookie } },
    );
    const customerDetail = await customerDetailResponse.json();
    expect(customerDetail.remoteOnsiteFallback).toMatchObject({
      workOrderId: result.workOrder.id,
      customerSummary: "远程路径未完成，服务已沿同一请求转入现场履约。",
      reason: null,
      transitionedBy: null,
    });
    expect(JSON.stringify(customerDetail)).not.toContain("内部排班备注");
  });

  it("远程待确认请求进入调度跟进列表并可从工作台转现场", async () => {
    const session = await createSession();
    const triaged = await createRemoteServiceRequest(session);
    const recorded = await submitRemoteServiceRecord(session, triaged);
    await switchIdentity(session, "dispatch");

    const response = await fetch(
      `${apiServer.baseUrl}/api/dispatch/service-requests?filter=all`,
      { headers: { cookie: session.cookie } },
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      remoteFollowups: [
        expect.objectContaining({
          request: expect.objectContaining({
            id: triaged.request.id,
            stateVersion: recorded.request.stateVersion,
          }),
          triageDecision: expect.objectContaining({ decision: "remote" }),
          remoteServiceRecords: expect.arrayContaining([
            expect.objectContaining({ version: 1 }),
          ]),
          remoteOnsiteFallback: null,
        }),
      ],
    });
  });

  it("远程记录、客户确认和转现场对相同幂等键的并发重试均返回同一次结果", async () => {
    const recordSession = await createSession();
    const recordTriaged = await createRemoteServiceRequest(recordSession);
    await switchIdentity(recordSession, "engineer");
    const recordKey = randomUUID();
    const recordBody = {
      idempotencyKey: recordKey,
      expectedVersion: recordTriaged.request.stateVersion,
      customerSymptoms: "客户反馈充电约十分钟后偶发中断。",
      guidanceSteps: [
        {
          instruction: "请重新插紧充电枪并观察指示灯一分钟。",
          visibility: "customer_visible",
        },
      ],
      customerFeedback: "客户完成步骤后连续试充，暂未再次中断。",
      durationMinutes: 12,
      correctionOfRecordId: null,
      correctionReason: null,
    };
    const recordAttempts = await Promise.all([
      jsonCommand(
        recordSession,
        `/api/engineer/service-requests/${recordTriaged.request.id}/remote-records`,
        recordBody,
      ),
      jsonCommand(
        recordSession,
        `/api/engineer/service-requests/${recordTriaged.request.id}/remote-records`,
        recordBody,
      ),
    ]);
    expect(recordAttempts.map((response) => response.status)).toEqual([
      201, 201,
    ]);
    const recordResults = await Promise.all(
      recordAttempts.map((response) => response.json()),
    );
    expect(recordResults.map((result) => result.replayed).sort()).toEqual([
      false,
      true,
    ]);

    const confirmedRecord = recordResults[0].remoteServiceRecords[0];
    const recordedState = recordResults[0].request.stateVersion;
    await switchIdentity(recordSession, "customer_operator");
    const confirmationKey = randomUUID();
    const confirmationBody = {
      idempotencyKey: confirmationKey,
      expectedVersion: recordedState,
      remoteRecordId: confirmedRecord.id,
      expectedRecordVersion: confirmedRecord.version,
    };
    const confirmationAttempts = await Promise.all([
      jsonCommand(
        recordSession,
        `/api/service-requests/${recordTriaged.request.id}/remote-resolution-confirmation`,
        confirmationBody,
      ),
      jsonCommand(
        recordSession,
        `/api/service-requests/${recordTriaged.request.id}/remote-resolution-confirmation`,
        confirmationBody,
      ),
    ]);
    expect(confirmationAttempts.map((response) => response.status)).toEqual([
      200, 200,
    ]);
    const confirmationResults = await Promise.all(
      confirmationAttempts.map((response) => response.json()),
    );
    expect(confirmationResults.map((result) => result.replayed).sort()).toEqual(
      [false, true],
    );

    const onsiteSession = await createSession();
    const onsiteTriaged = await createRemoteServiceRequest(onsiteSession);
    const onsiteRecorded = await submitRemoteServiceRecord(
      onsiteSession,
      onsiteTriaged,
    );
    await switchIdentity(onsiteSession, "dispatch");
    const onsiteBody = {
      idempotencyKey: randomUUID(),
      expectedVersion: onsiteRecorded.request.stateVersion,
      reason: "客户尚未确认功能恢复，需要现场检查并完成必要测试。",
    };
    const onsiteAttempts = await Promise.all([
      jsonCommand(
        onsiteSession,
        `/api/dispatch/service-requests/${onsiteTriaged.request.id}/onsite-fallback`,
        onsiteBody,
      ),
      jsonCommand(
        onsiteSession,
        `/api/dispatch/service-requests/${onsiteTriaged.request.id}/onsite-fallback`,
        onsiteBody,
      ),
    ]);
    expect(onsiteAttempts.map((response) => response.status)).toEqual([
      200, 200,
    ]);
    const onsiteResults = await Promise.all(
      onsiteAttempts.map((response) => response.json()),
    );
    expect(onsiteResults.map((result) => result.replayed).sort()).toEqual([
      false,
      true,
    ]);
    expect(onsiteResults[0].workOrder.id).toBe(onsiteResults[1].workOrder.id);
  });

  it("需要现场检查或测试的请求不能选择远程履约路径", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_operator");
    const workspace = await readWorkspace(session);
    const acceptedResponse = await jsonCommand(
      session,
      "/api/service-requests",
      {
        idempotencyKey: randomUUID(),
        deviceId: workspace.devices[0].id,
        symptoms: ["visible_damage", "connector_problem"],
        description: "连接器外壳出现裂纹，需要现场完成结构检查与功能测试。",
        attachments: [],
      },
    );
    expect(acceptedResponse.status).toBe(201);
    const accepted = await acceptedResponse.json();
    await switchIdentity(session, "dispatch");
    const firstResponse = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${accepted.request.id}/first-response`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: accepted.request.stateVersion,
        channel: "portal_follow_up",
        summary: "已核对连接器外壳裂纹位置，确认需要现场检查与功能测试。",
      },
    );
    const responded = await firstResponse.json();

    const remote = await jsonCommand(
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
    expect(remote.status).toBe(422);
    await expect(remote.json()).resolves.toMatchObject({
      error: "invalid_fulfillment_path",
    });
  });

  it("分诊前补充现场检查症状后不能再选择远程履约", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_operator");
    const workspace = await readWorkspace(session);
    const acceptedResponse = await jsonCommand(
      session,
      "/api/service-requests",
      {
        idempotencyKey: randomUUID(),
        deviceId: workspace.devices[1].id,
        symptoms: ["intermittent_charging"],
        description: "设备偶发充电中断，初次报告未发现外观异常。",
        attachments: [],
      },
    );
    const accepted = await acceptedResponse.json();
    const supplementResponse = await jsonCommand(
      session,
      `/api/service-requests/${accepted.request.id}/supplements`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: accepted.request.stateVersion,
        symptoms: ["visible_damage", "connector_problem"],
        description: "补充发现连接器外壳裂纹，需要现场完成结构检查与功能测试。",
        attachments: [],
      },
    );
    expect(supplementResponse.status).toBe(200);
    const supplemented = await supplementResponse.json();
    await switchIdentity(session, "dispatch");
    const firstResponse = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${accepted.request.id}/first-response`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: supplemented.request.stateVersion,
        channel: "portal_follow_up",
        summary: "已核对补充的连接器裂纹，确认必须安排现场检查与功能测试。",
      },
    );
    const responded = await firstResponse.json();
    const remote = await jsonCommand(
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
    expect(remote.status).toBe(422);
    await expect(remote.json()).resolves.toMatchObject({
      error: "invalid_fulfillment_path",
    });
  });

  it("远程分诊后补充现场检查症状会关闭记录与确认并保留转现场入口", async () => {
    const recordSession = await createSession();
    const triaged = await createRemoteServiceRequest(recordSession);
    await switchIdentity(recordSession, "customer_operator");
    const supplementResponse = await jsonCommand(
      recordSession,
      `/api/service-requests/${triaged.request.id}/supplements`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: triaged.request.stateVersion,
        symptoms: ["visible_damage"],
        description: "远程分诊后补充发现外壳裂纹，需要现场结构检查。",
        attachments: [],
      },
    );
    const supplemented = await supplementResponse.json();
    await switchIdentity(recordSession, "engineer");
    const engineerResponse = await fetch(
      `${apiServer.baseUrl}/api/engineer/remote-service-requests`,
      { headers: { cookie: recordSession.cookie } },
    );
    const engineerWorkspace = await engineerResponse.json();
    expect(engineerWorkspace.items).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          request: expect.objectContaining({ id: triaged.request.id }),
        }),
      ]),
    );
    const blockedRecord = await jsonCommand(
      recordSession,
      `/api/engineer/service-requests/${triaged.request.id}/remote-records`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: supplemented.request.stateVersion,
        customerSymptoms: "客户补充发现设备外壳裂纹。",
        guidanceSteps: [
          {
            instruction: "请保持设备停用并等待现场检查。",
            visibility: "customer_visible",
          },
        ],
        customerFeedback: "客户确认不会继续操作设备。",
        durationMinutes: 8,
        correctionOfRecordId: null,
        correctionReason: null,
      },
    );
    expect(blockedRecord.status).toBe(422);

    await switchIdentity(recordSession, "dispatch");
    const dispatchQueueResponse = await fetch(
      `${apiServer.baseUrl}/api/dispatch/service-requests?filter=all`,
      { headers: { cookie: recordSession.cookie } },
    );
    const dispatchQueue = await dispatchQueueResponse.json();
    expect(dispatchQueue.remoteFollowups).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          request: expect.objectContaining({ id: triaged.request.id }),
          remoteServiceRecords: [],
        }),
      ]),
    );
    const fallback = await jsonCommand(
      recordSession,
      `/api/dispatch/service-requests/${triaged.request.id}/onsite-fallback`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: supplemented.request.stateVersion,
        reason: "补充症状要求现场检查，必须终止远程路径并安排现场测试。",
      },
    );
    expect(fallback.status).toBe(200);
    await expect(fallback.json()).resolves.toMatchObject({
      remoteOnsiteFallback: expect.objectContaining({ immutable: true }),
      workOrder: { emergency: false, status: "pending_dispatch" },
      timeline: expect.arrayContaining([
        expect.objectContaining({
          eventKey: "remote-path-moved-onsite",
          summary: "补充症状要求现场检查或测试，调度沿原服务请求转入现场履约。",
        }),
      ]),
    });

    const confirmationSession = await createSession();
    const confirmationTriaged =
      await createRemoteServiceRequest(confirmationSession);
    const recorded = await submitRemoteServiceRecord(
      confirmationSession,
      confirmationTriaged,
    );
    await switchIdentity(confirmationSession, "customer_operator");
    const confirmationSupplementResponse = await jsonCommand(
      confirmationSession,
      `/api/service-requests/${confirmationTriaged.request.id}/supplements`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: recorded.request.stateVersion,
        symptoms: ["connector_problem"],
        description: "确认前补充发现连接器卡滞，需要现场拆检与功能测试。",
        attachments: [],
      },
    );
    const confirmationSupplemented =
      await confirmationSupplementResponse.json();
    const blockedConfirmation = await jsonCommand(
      confirmationSession,
      `/api/service-requests/${confirmationTriaged.request.id}/remote-resolution-confirmation`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: confirmationSupplemented.request.stateVersion,
        remoteRecordId: recorded.remoteServiceRecords[0].id,
        expectedRecordVersion: recorded.remoteServiceRecords[0].version,
      },
    );
    expect(blockedConfirmation.status).toBe(422);
    await expect(blockedConfirmation.json()).resolves.toMatchObject({
      error: "invalid_fulfillment_path",
    });

    const customerDetailResponse = await fetch(
      `${apiServer.baseUrl}/api/service-requests/${confirmationTriaged.request.id}`,
      { headers: { cookie: confirmationSession.cookie } },
    );
    await expect(customerDetailResponse.json()).resolves.toMatchObject({
      remoteServiceRecords: [expect.objectContaining({ version: 1 })],
      supplements: [
        expect.objectContaining({ symptoms: ["connector_problem"] }),
      ],
      customerConfirmation: null,
    });
  });

  it("远程处理中升级为安全危险后不能再提交记录或以远程确认解除停用待检", async () => {
    const session = await createSession();
    const triaged = await createRemoteServiceRequest(session);
    await switchIdentity(session, "customer_admin");
    const escalationResponse = await jsonCommand(
      session,
      `/api/service-requests/${triaged.request.id}/supplements`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: triaged.request.stateVersion,
        symptoms: ["burning_smell"],
        description: "再次尝试时闻到明显焦味，已立即停止使用并让人员远离。",
        attachments: [],
      },
    );
    expect(escalationResponse.status).toBe(200);
    const escalated = await escalationResponse.json();
    expect(escalated).toMatchObject({
      request: { severity: "safety_hazard" },
      device: { status: "inactive_pending_inspection" },
      workOrder: { emergency: true },
    });
    await switchIdentity(session, "engineer");

    const record = await jsonCommand(
      session,
      `/api/engineer/service-requests/${triaged.request.id}/remote-records`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: escalated.request.stateVersion,
        customerSymptoms: "客户补充报告焦味，设备已经停用。",
        guidanceSteps: [
          {
            instruction: "继续保持设备停用并等待工程师现场检查。",
            visibility: "customer_visible",
          },
        ],
        customerFeedback: "客户确认不会继续使用或尝试复位设备。",
        durationMinutes: 8,
        correctionOfRecordId: null,
        correctionReason: null,
      },
    );
    expect(record.status).toBe(422);
    await expect(record.json()).resolves.toMatchObject({
      error: "invalid_fulfillment_path",
    });
  });

  it("已有远程记录再升级安全危险后从三个远程待办投影中关闭", async () => {
    const session = await createSession();
    const triaged = await createRemoteServiceRequest(session);
    const recorded = await submitRemoteServiceRecord(session, triaged);
    await switchIdentity(session, "customer_admin");
    const escalation = await jsonCommand(
      session,
      `/api/service-requests/${triaged.request.id}/supplements`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: recorded.request.stateVersion,
        symptoms: ["burning_smell"],
        description: "远程记录提交后再次尝试时闻到明显焦味，已停用设备并远离。",
        attachments: [],
      },
    );
    expect(escalation.status).toBe(200);
    const escalated = await escalation.json();
    expect(escalated).toMatchObject({
      request: { id: triaged.request.id, severity: "safety_hazard" },
      device: { status: "inactive_pending_inspection" },
      workOrder: { emergency: true },
    });

    const customerDetailResponse = await fetch(
      `${apiServer.baseUrl}/api/service-requests/${triaged.request.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(customerDetailResponse.status).toBe(200);
    await expect(customerDetailResponse.json()).resolves.toMatchObject({
      request: { severity: "safety_hazard" },
      workOrder: { emergency: true },
      remoteServiceRecords: [expect.objectContaining({ version: 1 })],
      customerConfirmation: null,
    });

    await switchIdentity(session, "engineer");
    const engineerResponse = await fetch(
      `${apiServer.baseUrl}/api/engineer/remote-service-requests`,
      { headers: { cookie: session.cookie } },
    );
    expect(engineerResponse.status).toBe(200);
    const engineerWorkspace = await engineerResponse.json();
    expect(engineerWorkspace.items).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          request: expect.objectContaining({ id: triaged.request.id }),
        }),
      ]),
    );

    await switchIdentity(session, "dispatch");
    const dispatchResponse = await fetch(
      `${apiServer.baseUrl}/api/dispatch/service-requests?filter=all`,
      { headers: { cookie: session.cookie } },
    );
    expect(dispatchResponse.status).toBe(200);
    const dispatchQueue = await dispatchResponse.json();
    expect(dispatchQueue.remoteFollowups).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          request: expect.objectContaining({ id: triaged.request.id }),
        }),
      ]),
    );
  });

  it("远程记录的业务事实、时间线、审计和幂等结果原子提交", async () => {
    const session = await createSession();
    const triaged = await createRemoteServiceRequest(session);
    await switchIdentity(session, "engineer");
    await fixture.adminPool.query(`
      create function app.test_reject_remote_record_audit()
      returns trigger
      language plpgsql
      as $test$
      begin
        if new.action_key = 'remote-record' then
          raise exception 'TEST_REMOTE_RECORD_AUDIT_FAILURE';
        end if;
        return new;
      end
      $test$;
      create trigger test_reject_remote_record_audit
      before insert on app.service_request_audit_events
      for each row execute function app.test_reject_remote_record_audit();
    `);
    const idempotencyKey = randomUUID();
    try {
      const response = await jsonCommand(
        session,
        `/api/engineer/service-requests/${triaged.request.id}/remote-records`,
        {
          idempotencyKey,
          expectedVersion: triaged.request.stateVersion,
          customerSymptoms: "客户反馈设备仍会偶发中断。",
          guidanceSteps: [
            {
              instruction: "请重新插紧充电枪并观察指示灯一分钟。",
              visibility: "customer_visible",
            },
          ],
          customerFeedback: "客户完成步骤后暂时恢复充电。",
          durationMinutes: 12,
          correctionOfRecordId: null,
          correctionReason: null,
        },
      );
      expect(response.status).toBe(503);
    } finally {
      await fixture.adminPool.query(`
        drop trigger test_reject_remote_record_audit
          on app.service_request_audit_events;
        drop function app.test_reject_remote_record_audit();
      `);
    }

    const facts = await fixture.adminPool.query<{
      state_version: number;
      records: string;
      timelines: string;
      audits: string;
      commands: string;
    }>(
      `select request.state_version,
        (select count(*) from app.service_request_remote_records record
         where record.sandbox_id = $1 and record.request_id = $2) as records,
        (select count(*) from app.service_request_timeline_events event
         where event.sandbox_id = $1 and event.request_id = $2
           and event.event_key = 'remote-service-record-submitted') as timelines,
        (select count(*) from app.service_request_audit_events audit
         where audit.sandbox_id = $1 and audit.request_id = $2
           and audit.action_key = 'remote-record') as audits,
        (select count(*) from app.service_request_command_records command
         where command.sandbox_id = $1
           and command.idempotency_key = $3) as commands
       from app.service_requests request
       where request.sandbox_id = $1 and request.id = $2`,
      [session.sandboxId, triaged.request.id, idempotencyKey],
    );
    expect(facts.rows[0]).toEqual({
      state_version: triaged.request.stateVersion,
      records: "0",
      timelines: "0",
      audits: "0",
      commands: "0",
    });
  });
});
