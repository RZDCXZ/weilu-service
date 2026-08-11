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
  const clock = new Date("2026-08-11T02:30:00.000Z");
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
    identityKey: "customer_admin" | "customer_operator" | "dispatch",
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
});
