import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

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

describe("第一次服务访问物理隔离 HTTP 接口", () => {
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

  async function createSession(
    server: ApiServer = apiServer,
  ): Promise<SandboxSession> {
    const response = await fetch(`${server.baseUrl}/api/sandboxes`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: server.baseUrl,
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
    server: ApiServer = apiServer,
  ) {
    const response = await fetch(`${server.baseUrl}/api/identities/switch`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: session.cookie,
        origin: server.baseUrl,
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
    server: ApiServer = apiServer,
  ) {
    return fetch(`${server.baseUrl}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: session.cookie,
        origin: server.baseUrl,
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
    server: ApiServer = apiServer,
  ): Promise<AcceptedSafetyWorkOrder> {
    await switchIdentity(session, "customer_admin", server);
    const workspaceResponse = await fetch(
      `${server.baseUrl}/api/service-requests`,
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
      server,
    );
    expect(requestResponse.status).toBe(201);
    const created = await requestResponse.json();

    await switchIdentity(session, "dispatch", server);
    const candidatesResponse = await fetch(
      `${server.baseUrl}/api/dispatch/work-orders/${created.workOrder.id}/candidates`,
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
      server,
    );
    expect(invitationResponse.status).toBe(201);
    const invitation = await invitationResponse.json();

    await switchIdentity(session, "engineer", server);
    const acceptanceResponse = await jsonCommand(
      session,
      `/api/engineer/dispatch-invitations/${invitation.invitation.id}/accept`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: invitation.invitation.stateVersion,
      },
      server,
    );
    expect(acceptanceResponse.status).toBe(200);
    const accepted = await acceptanceResponse.json();
    return {
      requestId: created.request.id,
      workOrder: accepted.workOrder,
    };
  }

  async function createAcceptedStandardWorkOrder(
    session: SandboxSession,
    server: ApiServer = apiServer,
  ): Promise<AcceptedSafetyWorkOrder> {
    await switchIdentity(session, "customer_admin", server);
    const workspaceResponse = await fetch(
      `${server.baseUrl}/api/service-requests`,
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
        description: "充电过程偶发中断，当前没有观察到焦味、烟雾或异常发热。",
        attachments: [],
      },
      server,
    );
    expect(requestResponse.status).toBe(201);
    const created = await requestResponse.json();

    await switchIdentity(session, "dispatch", server);
    const firstResponse = await jsonCommand(
      session,
      `/api/dispatch/service-requests/${created.request.id}/first-response`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: created.request.stateVersion,
        channel: "portal_follow_up",
        summary: "已回访客户，确认当前没有安全危险，需安排现场复测。",
      },
      server,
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
      server,
    );
    expect(triageResponse.status).toBe(200);
    const triaged = await triageResponse.json();

    const candidatesResponse = await fetch(
      `${server.baseUrl}/api/dispatch/work-orders/${triaged.workOrder.id}/candidates`,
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
      server,
    );
    expect(invitationResponse.status).toBe(201);
    const invitation = await invitationResponse.json();

    await switchIdentity(session, "engineer", server);
    const acceptanceResponse = await jsonCommand(
      session,
      `/api/engineer/dispatch-invitations/${invitation.invitation.id}/accept`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: invitation.invitation.stateVersion,
      },
      server,
    );
    expect(acceptanceResponse.status).toBe(200);
    const accepted = await acceptanceResponse.json();
    return {
      requestId: created.request.id,
      workOrder: accepted.workOrder,
    };
  }

  async function scheduleAndArrive(
    session: SandboxSession,
    accepted: AcceptedSafetyWorkOrder,
    server: ApiServer = apiServer,
  ) {
    await switchIdentity(session, "dispatch", server);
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
      server,
    );
    expect(scheduledResponse.status).toBe(201);
    const scheduled = await scheduledResponse.json();

    await switchIdentity(session, "engineer", server);
    const arrivedResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/arrive`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: scheduled.visit.stateVersion,
      },
      server,
    );
    expect(arrivedResponse.status).toBe(200);
    return { scheduled, arrived: await arrivedResponse.json() };
  }

  async function insertPrivateRequestAttachments(
    sandboxId: string,
    requestId: string,
    count: number,
  ) {
    return fixture.adminPool.query(
      `insert into app.service_request_attachments (
         sandbox_id, id, request_id, name, media_type, size_bytes, sha256,
         file_bytes, sanitized, metadata_removed, created_at
       )
       select
         $1,
         gen_random_uuid(),
         $2,
         'existing-private-evidence-' || item.ordinal || '.png',
         'image/png',
         1,
         repeat('0', 64),
         decode('00', 'hex'),
         true,
         true,
         $3::timestamptz
       from generate_series(1, $4) as item(ordinal)`,
      [sandboxId, requestId, clock.toISOString(), count],
    );
  }

  it("只允许当前负责工程师在到场后按完整安全步骤与证据提交物理隔离", async () => {
    const session = await createSession();
    const accepted = await createAcceptedSafetyWorkOrder(session);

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

    const dispatchAttempt = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/physical-isolations`,
      physicalIsolationPayload(scheduled.visit.stateVersion),
    );
    expect(dispatchAttempt.status).toBe(403);

    await switchIdentity(session, "engineer");
    const beforeArrival = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/physical-isolations`,
      physicalIsolationPayload(scheduled.visit.stateVersion),
    );
    expect(beforeArrival.status).toBe(409);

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

    const prematureDeparture = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/depart`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: arrived.visit.stateVersion,
      },
    );
    expect(prematureDeparture.status).toBe(409);

    const incomplete = physicalIsolationPayload(arrived.visit.stateVersion);
    incomplete.checklist.lockedAndTagged = false;
    const incompleteResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/physical-isolations`,
      incomplete,
    );
    expect(incompleteResponse.status).toBe(422);

    const withoutEvidence = physicalIsolationPayload(
      arrived.visit.stateVersion,
    );
    withoutEvidence.attachments = [];
    const withoutEvidenceResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/physical-isolations`,
      withoutEvidence,
    );
    expect(withoutEvidenceResponse.status).toBe(422);

    const beforeFacts = await fixture.adminPool.query<{
      device_status: string;
      request_status: string;
      restoration_stopped_at: string | null;
      fulfillment_result: unknown;
    }>(
      `select device.status as device_status,
              request.status as request_status,
              cycle.restoration_stopped_at::text,
              app.service_request_detail_json(request.sandbox_id, request.id)
                -> 'fulfillmentResult' as fulfillment_result
       from app.service_requests request
       join app.installation_devices device
         on device.sandbox_id = request.sandbox_id
        and device.id = request.device_id
       join app.service_sla_cycles cycle
         on cycle.sandbox_id = request.sandbox_id
        and cycle.request_id = request.id
       where request.sandbox_id = $1 and request.id = $2`,
      [session.sandboxId, accepted.requestId],
    );

    const payload = physicalIsolationPayload(arrived.visit.stateVersion);
    const isolatedResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/physical-isolations`,
      payload,
    );
    expect(isolatedResponse.status).toBe(201);
    const isolated = await isolatedResponse.json();
    expect(isolated).toMatchObject({
      replayed: false,
      completedAt: clock.toISOString(),
      visit: {
        id: scheduled.visit.id,
        status: "in_service",
        arrivedAt: clock.toISOString(),
      },
      workOrder: {
        id: accepted.workOrder.id,
        status: "in_service",
      },
      isolation: {
        version: 1,
        visitId: scheduled.visit.id,
        checklist: payload.checklist,
        method: payload.method,
        methodDetail: payload.methodDetail,
        confirmedBy: {
          identityKey: "engineer",
          displayName: "陈川",
        },
        confirmedAt: clock.toISOString(),
        immutable: true,
        attachments: [
          expect.objectContaining({
            fileName: "upstream-breaker-off.png",
            contentType: "image/png",
            state: "submitted",
            metadataRemoved: true,
          }),
        ],
      },
    });

    const commandSnapshot = await fixture.adminPool.query<{
      payload_snapshot: Record<string, unknown>;
    }>(
      `select payload_snapshot
       from app.service_visit_command_records
       where sandbox_id = $1
         and idempotency_key = $2`,
      [session.sandboxId, payload.idempotencyKey],
    );
    expect(commandSnapshot.rows).toEqual([
      {
        payload_snapshot: expect.objectContaining({
          attachments: [
            expect.objectContaining({
              fileName: "upstream-breaker-off.png",
              contentType: "image/png",
              sha256: expect.any(String),
              sanitized: true,
              metadataRemoved: true,
            }),
          ],
        }),
      },
    ]);
    const serializedCommandSnapshot = JSON.stringify(
      commandSnapshot.rows[0]?.payload_snapshot,
    );
    expect(serializedCommandSnapshot).not.toContain("fileBase64");
    expect(serializedCommandSnapshot).not.toContain(tinyPngBase64);

    const afterFacts = await fixture.adminPool.query(
      `select device.status as device_status,
              request.status as request_status,
              cycle.restoration_stopped_at::text,
              app.service_request_detail_json(request.sandbox_id, request.id)
                -> 'fulfillmentResult' as fulfillment_result
       from app.service_requests request
       join app.installation_devices device
         on device.sandbox_id = request.sandbox_id
        and device.id = request.device_id
       join app.service_sla_cycles cycle
         on cycle.sandbox_id = request.sandbox_id
        and cycle.request_id = request.id
       where request.sandbox_id = $1 and request.id = $2`,
      [session.sandboxId, accepted.requestId],
    );
    expect(afterFacts.rows).toEqual(beforeFacts.rows);

    const auditAndTimeline = await fixture.adminPool.query<{
      timeline_count: string;
      audit_count: string;
    }>(
      `select
         (select count(*) from app.service_request_timeline_events
          where sandbox_id = $1 and request_id = $2
            and event_key = 'physical-isolation-recorded')::text as timeline_count,
         (select count(*) from app.service_request_audit_events
          where sandbox_id = $1 and request_id = $2
            and action_key = 'physical-isolation-record')::text as audit_count`,
      [session.sandboxId, accepted.requestId],
    );
    expect(auditAndTimeline.rows).toEqual([
      { timeline_count: "1", audit_count: "1" },
    ]);

    await expect(
      fixture.adminPool.query(
        `update app.service_visit_physical_isolation_records
         set method_detail = '不能覆盖已提交事实'
         where sandbox_id = $1 and id = $2`,
        [session.sandboxId, isolated.isolation.id],
      ),
    ).rejects.toThrow(/WEILU_PHYSICAL_ISOLATION_RECORD_IMMUTABLE/);

    await expect(
      fixture.adminPool.query(
        `delete from app.service_visit_physical_isolation_attachments
         where sandbox_id = $1 and record_id = $2`,
        [session.sandboxId, isolated.isolation.id],
      ),
    ).rejects.toThrow(/WEILU_PHYSICAL_ISOLATION_RECORD_IMMUTABLE/);

    await expect(
      fixture.adminPool.query(
        `delete from app.service_visit_physical_isolation_records
         where sandbox_id = $1 and id = $2`,
        [session.sandboxId, isolated.isolation.id],
      ),
    ).rejects.toThrow(/WEILU_PHYSICAL_ISOLATION_RECORD_IMMUTABLE/);

    await expect(
      fixture.adminPool.query(
        `insert into app.service_visit_physical_isolation_attachments (
           sandbox_id, record_id, ordinal, file_name, content_type, size_bytes,
           sha256, file_bytes, sanitized, metadata_removed, submitted_at
         ) values (
           $1, $2, 2, 'unprocessed.png', 'image/png', 1,
           repeat('0', 64), decode('00', 'hex'), false, false, $3
         )`,
        [session.sandboxId, isolated.isolation.id, clock.toISOString()],
      ),
    ).rejects.toThrow(
      /service_visit_physical_isolation_attachments_processing_check/,
    );
  });

  it("在实际提交时复核当前工程师的安全资格仍然有效", async () => {
    const session = await createSession();
    const accepted = await createAcceptedSafetyWorkOrder(session);
    const { scheduled, arrived } = await scheduleAndArrive(session, accepted);

    await fixture.adminPool.query(
      `update app.dispatch_engineer_candidates candidate
       set safety_qualification_expires_at = $3
       from app.service_visits visit
       where visit.sandbox_id = $1
         and visit.id = $2
         and candidate.sandbox_id = visit.sandbox_id
         and candidate.id = visit.candidate_id`,
      [session.sandboxId, scheduled.visit.id, "2026-08-11T02:29:59.000Z"],
    );

    const expiredResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/physical-isolations`,
      physicalIsolationPayload(arrived.visit.stateVersion),
    );
    expect(expiredResponse.status).toBe(409);
    await expect(expiredResponse.json()).resolves.toMatchObject({
      error: "service_visit_unavailable",
    });

    const records = await fixture.adminPool.query<{ count: string }>(
      `select count(*)::text as count
       from app.service_visit_physical_isolation_records
       where sandbox_id = $1 and visit_id = $2`,
      [session.sandboxId, scheduled.visit.id],
    );
    expect(records.rows).toEqual([{ count: "0" }]);
  });

  it("在审计写入失败时回滚隔离记录、证据与时间线", async () => {
    const session = await createSession();
    const accepted = await createAcceptedSafetyWorkOrder(session);
    const { scheduled, arrived } = await scheduleAndArrive(session, accepted);
    const constraintName = "physical_isolation_audit_atomicity";

    await fixture.adminPool.query(
      `alter table app.service_request_audit_events
       add constraint ${constraintName}
       check (action_key <> 'physical-isolation-record') not valid`,
    );
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const privateAttachmentMarker = "PRIVATE_ISOLATION_EVIDENCE_MARKER";
    try {
      const payload = physicalIsolationPayload(arrived.visit.stateVersion);
      payload.attachments = payload.attachments.map((attachment) =>
        attachment.name === "upstream-breaker-off.png"
          ? { ...attachment, name: `${privateAttachmentMarker}.png` }
          : attachment,
      );
      const failedResponse = await jsonCommand(
        session,
        `/api/engineer/service-visits/${scheduled.visit.id}/physical-isolations`,
        payload,
      );
      expect(failedResponse.status).toBe(503);
      const logged = consoleError.mock.calls.find(
        ([event]) => event === "physical_isolation_submit_failed",
      );
      expect(logged).toEqual([
        "physical_isolation_submit_failed",
        expect.objectContaining({
          correlationId: expect.any(String),
          errorCategory: "unmapped_store_error",
        }),
      ]);
      expect(JSON.stringify(consoleError.mock.calls)).not.toContain(
        privateAttachmentMarker,
      );

      const persisted = await fixture.adminPool.query<{
        record_count: string;
        attachment_count: string;
        timeline_count: string;
        audit_count: string;
        visit_status: string;
        visit_version: string;
      }>(
        `select
           (select count(*) from app.service_visit_physical_isolation_records
            where sandbox_id = $1 and visit_id = $2)::text as record_count,
           (select count(*) from app.service_visit_physical_isolation_attachments
            where sandbox_id = $1)::text as attachment_count,
           (select count(*) from app.service_request_timeline_events
            where sandbox_id = $1 and request_id = $3
              and event_key = 'physical-isolation-recorded')::text as timeline_count,
           (select count(*) from app.service_request_audit_events
            where sandbox_id = $1 and request_id = $3
              and action_key = 'physical-isolation-record')::text as audit_count,
           visit.status as visit_status,
           visit.state_version::text as visit_version
         from app.service_visits visit
         where visit.sandbox_id = $1 and visit.id = $2`,
        [session.sandboxId, scheduled.visit.id, accepted.requestId],
      );
      expect(persisted.rows).toEqual([
        {
          record_count: "0",
          attachment_count: "0",
          timeline_count: "0",
          audit_count: "0",
          visit_status: "in_service",
          visit_version: String(arrived.visit.stateVersion),
        },
      ]);
    } finally {
      consoleError.mockRestore();
      await fixture.adminPool.query(
        `alter table app.service_request_audit_events
         drop constraint if exists ${constraintName}`,
      );
    }
  });

  it("将隔离附件按当前责任授权，并让重复提交返回原隔离时间与结果", async () => {
    const session = await createSession();
    const accepted = await createAcceptedSafetyWorkOrder(session);
    const { scheduled, arrived } = await scheduleAndArrive(session, accepted);
    const payload = physicalIsolationPayload(arrived.visit.stateVersion);

    const firstResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/physical-isolations`,
      payload,
    );
    expect(firstResponse.status).toBe(201);
    const first = await firstResponse.json();

    const replayResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/physical-isolations`,
      payload,
    );
    expect(replayResponse.status).toBe(200);
    await expect(replayResponse.json()).resolves.toMatchObject({
      replayed: true,
      completedAt: first.completedAt,
      isolation: {
        id: first.isolation.id,
        confirmedAt: first.isolation.confirmedAt,
      },
    });

    const staleResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/physical-isolations`,
      physicalIsolationPayload(arrived.visit.stateVersion),
    );
    expect(staleResponse.status).toBe(409);

    const attachmentResponse = await fetch(
      `${apiServer.baseUrl}/api/physical-isolation-attachments/${first.isolation.attachments[0].id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(attachmentResponse.status).toBe(200);
    expect(attachmentResponse.headers.get("content-type")).toBe("image/png");

    await switchIdentity(session, "customer_admin");
    const customerRead = await fetch(
      `${apiServer.baseUrl}/api/physical-isolation-attachments/${first.isolation.attachments[0].id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(customerRead.status).toBe(404);

    await switchIdentity(session, "supervisor");
    const supervisorRead = await fetch(
      `${apiServer.baseUrl}/api/physical-isolation-attachments/${first.isolation.attachments[0].id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(supervisorRead.status).toBe(200);

    const transferResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/transfer`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: first.workOrder.stateVersion,
        reason: "隔离已经完成，主管受控结束旧现场责任并重新派工。",
      },
    );
    expect(transferResponse.status).toBe(200);

    // 转派已结束旧责任、继任者尚未接受时，内部调度和主管仍可审阅锁定证据。
    const supervisorReadDuringTransfer = await fetch(
      `${apiServer.baseUrl}/api/physical-isolation-attachments/${first.isolation.attachments[0].id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(supervisorReadDuringTransfer.status).toBe(200);

    // 原责任结束后，即使仍是同一工程师身份也不能继续读取旧附件。
    await switchIdentity(session, "engineer");
    const formerResponsibilityRead = await fetch(
      `${apiServer.baseUrl}/api/physical-isolation-attachments/${first.isolation.attachments[0].id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(formerResponsibilityRead.status).toBe(404);

    // 重新接受同一工单后，当前责任工程师可以读取已有的私有隔离事实。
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
    const invitationResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/invitations`,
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
    const currentResponsibilityRead = await fetch(
      `${apiServer.baseUrl}/api/physical-isolation-attachments/${first.isolation.attachments[0].id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(currentResponsibilityRead.status).toBe(200);
  });

  it("隔离附件读取失败时不会把私有证据内容写入日志", async () => {
    const session = await createSession();
    const privateAttachmentMarker = "PRIVATE_ATTACHMENT_READ_MARKER";
    const storeError = Object.assign(new Error("driver read failure"), {
      parameters: {
        fileBase64: privateAttachmentMarker,
      },
    });
    const read = vi
      .spyOn(fixture.sandboxStore, "getServiceVisitPhysicalIsolationAttachment")
      .mockRejectedValueOnce(storeError);
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    try {
      const response = await fetch(
        `${apiServer.baseUrl}/api/physical-isolation-attachments/${randomUUID()}`,
        { headers: { cookie: session.cookie } },
      );
      expect(response.status).toBe(503);
      const logged = consoleError.mock.calls.find(
        ([event]) => event === "physical_isolation_attachment_read_failed",
      );
      expect(logged).toEqual([
        "physical_isolation_attachment_read_failed",
        expect.objectContaining({
          correlationId: expect.any(String),
          errorCategory: "unmapped_attachment_read_error",
        }),
      ]);
      expect(JSON.stringify(consoleError.mock.calls)).not.toContain(
        privateAttachmentMarker,
      );
    } finally {
      read.mockRestore();
      consoleError.mockRestore();
    }
  });

  it("既有报修附件占满全局配额时，隔离证据不能绕过限制", async () => {
    const session = await createSession();
    const accepted = await createAcceptedSafetyWorkOrder(session);
    const { scheduled, arrived } = await scheduleAndArrive(session, accepted);

    await insertPrivateRequestAttachments(
      session.sandboxId,
      accepted.requestId,
      20,
    );

    const quotaResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/physical-isolations`,
      physicalIsolationPayload(arrived.visit.stateVersion),
    );
    expect(quotaResponse.status).toBe(413);
    await expect(quotaResponse.json()).resolves.toMatchObject({
      error: "attachment_quota_exceeded",
      quota: { files: 20, bytes: 25 * 1024 * 1024 },
    });
  });

  it("隔离证据已占用配额时，后续报修附件同样会被全局限制", async () => {
    const session = await createSession();
    const accepted = await createAcceptedSafetyWorkOrder(session);
    const { scheduled, arrived } = await scheduleAndArrive(session, accepted);
    const isolationResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/physical-isolations`,
      physicalIsolationPayload(arrived.visit.stateVersion),
    );
    expect(isolationResponse.status).toBe(201);

    await insertPrivateRequestAttachments(
      session.sandboxId,
      accepted.requestId,
      19,
    );

    await expect(
      insertPrivateRequestAttachments(session.sandboxId, accepted.requestId, 1),
    ).rejects.toThrow(/WEILU_PRIVATE_ATTACHMENT_QUOTA/);
  });

  it("保留原隔离事实，并只允许通过带原因的更正版本修正它", async () => {
    const session = await createSession();
    const accepted = await createAcceptedSafetyWorkOrder(session);
    const { scheduled, arrived } = await scheduleAndArrive(session, accepted);
    const firstPayload = physicalIsolationPayload(arrived.visit.stateVersion);

    const firstResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/physical-isolations`,
      firstPayload,
    );
    expect(firstResponse.status).toBe(201);
    const first = await firstResponse.json();

    const correctionPayload = {
      ...physicalIsolationPayload(first.visit.stateVersion),
      method: "local_isolator_loto",
      methodDetail: "现场隔离开关已断开、上锁并挂牌，补充了开关位置。",
      correctionOfRecordId: first.isolation.id,
      correctionReason: "补充现场隔离开关的位置说明，原隔离事实继续保留。",
    };
    const correctionResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/physical-isolations`,
      correctionPayload,
    );
    expect(correctionResponse.status).toBe(201);
    await expect(correctionResponse.json()).resolves.toMatchObject({
      replayed: false,
      isolation: {
        version: 2,
        correctsRecordId: first.isolation.id,
        correctionReason: correctionPayload.correctionReason,
        method: "local_isolator_loto",
        immutable: true,
      },
    });

    const recordChain = await fixture.adminPool.query<{
      version: number;
      corrects_record_id: string | null;
    }>(
      `select version, corrects_record_id
       from app.service_visit_physical_isolation_records
       where sandbox_id = $1 and visit_id = $2
       order by version`,
      [session.sandboxId, scheduled.visit.id],
    );
    expect(recordChain.rows).toEqual([
      { version: 1, corrects_record_id: null },
      { version: 2, corrects_record_id: first.isolation.id },
    ]);

    const unqualifiedRewrite = physicalIsolationPayload(
      first.visit.stateVersion + 1,
    );
    const unqualifiedRewriteResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/physical-isolations`,
      unqualifiedRewrite,
    );
    expect(unqualifiedRewriteResponse.status).toBe(409);
  });

  it("在首次访问离场后，可由后续当前访问追加原隔离事实的更正版本", async () => {
    const session = await createSession();
    const accepted = await createAcceptedSafetyWorkOrder(session);
    const { scheduled: firstScheduled, arrived: firstArrived } =
      await scheduleAndArrive(session, accepted);

    const firstIsolationResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${firstScheduled.visit.id}/physical-isolations`,
      physicalIsolationPayload(firstArrived.visit.stateVersion),
    );
    expect(firstIsolationResponse.status).toBe(201);
    const firstIsolation = await firstIsolationResponse.json();

    clock = new Date("2026-08-11T03:00:00.000Z");
    const firstDepartureResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${firstScheduled.visit.id}/depart`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: firstIsolation.visit.stateVersion,
      },
    );
    expect(firstDepartureResponse.status).toBe(200);
    const firstDeparture = await firstDepartureResponse.json();

    await switchIdentity(session, "dispatch");
    const secondScheduleResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/visits`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: firstDeparture.workOrder.stateVersion,
        startsAt: "2026-08-11T05:00:00.000Z",
        endsAt: "2026-08-11T07:00:00.000Z",
        customerWindowStartsAt: "2026-08-11T04:30:00.000Z",
        customerWindowEndsAt: "2026-08-11T07:30:00.000Z",
        purpose: "复访并更正首次现场隔离说明",
      },
    );
    expect(secondScheduleResponse.status).toBe(201);
    const secondScheduled = await secondScheduleResponse.json();

    await switchIdentity(session, "engineer");
    clock = new Date("2026-08-11T05:30:00.000Z");
    const secondArrivalResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${secondScheduled.visit.id}/arrive`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: secondScheduled.visit.stateVersion,
      },
    );
    expect(secondArrivalResponse.status).toBe(200);
    const secondArrived = await secondArrivalResponse.json();

    const correctionPayload = {
      ...physicalIsolationPayload(secondArrived.visit.stateVersion),
      method: "local_isolator_loto",
      methodDetail: "现场隔离开关已断开、上锁并挂牌，补充复访核验的位置说明。",
      correctionOfRecordId: firstIsolation.isolation.id,
      correctionReason: "复访时补充核验隔离开关位置，原首次隔离事实继续保留。",
    };
    const correctionResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${secondScheduled.visit.id}/physical-isolations`,
      correctionPayload,
    );
    expect(correctionResponse.status).toBe(201);
    const correction = await correctionResponse.json();
    expect(correction).toMatchObject({
      visit: { id: secondScheduled.visit.id },
      isolation: {
        version: 2,
        visitId: firstScheduled.visit.id,
        correctsRecordId: firstIsolation.isolation.id,
        correctionReason: correctionPayload.correctionReason,
      },
    });

    const staleBranchResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${secondScheduled.visit.id}/physical-isolations`,
      {
        ...physicalIsolationPayload(correction.visit.stateVersion),
        correctionOfRecordId: firstIsolation.isolation.id,
        correctionReason: "不能从已被更正的首次隔离版本再次分叉。",
      },
    );
    expect(staleBranchResponse.status).toBe(409);
    await expect(staleBranchResponse.json()).resolves.toMatchObject({
      error: "service_visit_unavailable",
    });

    const recordChain = await fixture.adminPool.query<{
      visit_id: string;
      version: number;
      corrects_record_id: string | null;
    }>(
      `select visit_id, version, corrects_record_id
       from app.service_visit_physical_isolation_records
       where sandbox_id = $1 and visit_id = $2
       order by version`,
      [session.sandboxId, firstScheduled.visit.id],
    );
    expect(recordChain.rows).toEqual([
      {
        visit_id: firstScheduled.visit.id,
        version: 1,
        corrects_record_id: null,
      },
      {
        visit_id: firstScheduled.visit.id,
        version: 2,
        corrects_record_id: firstIsolation.isolation.id,
      },
    ]);
  });

  it("只要求安全工单的第一次服务访问完成隔离，后续访问不重复记录", async () => {
    const session = await createSession();
    const accepted = await createAcceptedSafetyWorkOrder(session);
    const { scheduled, arrived } = await scheduleAndArrive(session, accepted);

    const firstIsolationResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/physical-isolations`,
      physicalIsolationPayload(arrived.visit.stateVersion),
    );
    expect(firstIsolationResponse.status).toBe(201);
    const firstIsolation = await firstIsolationResponse.json();

    clock = new Date("2026-08-11T03:00:00.000Z");
    const firstDepartureResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/depart`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: firstIsolation.visit.stateVersion,
      },
    );
    expect(firstDepartureResponse.status).toBe(200);
    const firstDeparture = await firstDepartureResponse.json();

    await switchIdentity(session, "dispatch");
    const secondScheduleResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/visits`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: firstDeparture.workOrder.stateVersion,
        startsAt: "2026-08-11T05:00:00.000Z",
        endsAt: "2026-08-11T07:00:00.000Z",
        customerWindowStartsAt: "2026-08-11T04:30:00.000Z",
        customerWindowEndsAt: "2026-08-11T07:30:00.000Z",
        purpose: "完成首次隔离后的复访检查",
      },
    );
    expect(secondScheduleResponse.status).toBe(201);
    const secondSchedule = await secondScheduleResponse.json();

    await switchIdentity(session, "engineer");
    clock = new Date("2026-08-11T05:30:00.000Z");
    const secondArrivalResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${secondSchedule.visit.id}/arrive`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: secondSchedule.visit.stateVersion,
      },
    );
    expect(secondArrivalResponse.status).toBe(200);
    const secondArrival = await secondArrivalResponse.json();

    const duplicateIsolationResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${secondSchedule.visit.id}/physical-isolations`,
      physicalIsolationPayload(secondArrival.visit.stateVersion),
    );
    expect(duplicateIsolationResponse.status).toBe(409);

    clock = new Date("2026-08-11T06:00:00.000Z");
    const secondDepartureResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${secondSchedule.visit.id}/depart`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: secondArrival.visit.stateVersion,
      },
    );
    expect(secondDepartureResponse.status).toBe(200);
  });

  it("安全工单一旦到场但尚未隔离，主管也不能转派离开首次现场访问", async () => {
    const session = await createSession();
    const accepted = await createAcceptedSafetyWorkOrder(session);
    const { scheduled, arrived } = await scheduleAndArrive(session, accepted);

    await switchIdentity(session, "customer_admin");
    const unauthorizedTransferResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/transfer`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: arrived.workOrder.stateVersion,
        reason: "首次安全访问尚未完成隔离，必须先保留当前现场责任。",
      },
    );
    expect(unauthorizedTransferResponse.status).toBe(403);

    await switchIdentity(session, "supervisor");
    const transferResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/transfer`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: arrived.workOrder.stateVersion,
        reason: "首次安全访问尚未完成隔离，必须先保留当前现场责任。",
      },
    );
    expect(transferResponse.status).toBe(409);

    await switchIdentity(session, "engineer");
    const isolationResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/physical-isolations`,
      physicalIsolationPayload(arrived.visit.stateVersion),
    );
    expect(isolationResponse.status).toBe(201);
  });

  it("普通现场完成后升级为安全危险时，后续首次到场必须隔离且完成后恢复转派", async () => {
    const session = await createSession();
    const accepted = await createAcceptedStandardWorkOrder(session);
    const { scheduled: ordinaryVisit, arrived: ordinaryArrival } =
      await scheduleAndArrive(session, accepted);

    clock = new Date("2026-08-11T03:00:00.000Z");
    const ordinaryDepartureResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${ordinaryVisit.visit.id}/depart`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: ordinaryArrival.visit.stateVersion,
      },
    );
    expect(ordinaryDepartureResponse.status).toBe(200);
    const ordinaryDeparture = await ordinaryDepartureResponse.json();

    const requestVersion = await fixture.adminPool.query<{
      state_version: number;
    }>(
      `select state_version
       from app.service_requests
       where sandbox_id = $1 and id = $2`,
      [session.sandboxId, accepted.requestId],
    );
    clock = new Date("2026-08-11T03:10:00.000Z");
    await switchIdentity(session, "customer_admin");
    const escalationResponse = await jsonCommand(
      session,
      `/api/service-requests/${accepted.requestId}/supplements`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: requestVersion.rows[0].state_version,
        symptoms: ["burning_smell"],
        description: "普通复测后再次闻到明显焦味，已停止操作并让现场人员远离。",
        attachments: [],
      },
    );
    expect(escalationResponse.status).toBe(200);
    const escalated = await escalationResponse.json();
    expect(escalated).toMatchObject({
      request: { severity: "safety_hazard", priority: "emergency" },
      workOrder: { id: accepted.workOrder.id, emergency: true },
    });

    await switchIdentity(session, "dispatch");
    const followUpScheduleResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/visits`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: escalated.workOrder.stateVersion,
        startsAt: "2026-08-11T05:00:00.000Z",
        endsAt: "2026-08-11T07:00:00.000Z",
        customerWindowStartsAt: "2026-08-11T04:30:00.000Z",
        customerWindowEndsAt: "2026-08-11T07:30:00.000Z",
        purpose: "升级安全危险后的首次现场隔离与电气检查",
      },
    );
    expect(followUpScheduleResponse.status).toBe(201);
    const followUpScheduled = await followUpScheduleResponse.json();

    await switchIdentity(session, "engineer");
    clock = new Date("2026-08-11T05:30:00.000Z");
    const followUpArrivalResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${followUpScheduled.visit.id}/arrive`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: followUpScheduled.visit.stateVersion,
      },
    );
    expect(followUpArrivalResponse.status).toBe(200);
    const followUpArrived = await followUpArrivalResponse.json();

    const blockedDepartureResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${followUpScheduled.visit.id}/depart`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: followUpArrived.visit.stateVersion,
      },
    );
    expect(blockedDepartureResponse.status).toBe(409);

    await switchIdentity(session, "supervisor");
    const blockedTransferResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/transfer`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: followUpArrived.workOrder.stateVersion,
        reason: "升级后的首次安全现场尚未完成物理隔离，不能结束当前责任。",
      },
    );
    expect(blockedTransferResponse.status).toBe(409);

    await switchIdentity(session, "engineer");
    const isolationResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${followUpScheduled.visit.id}/physical-isolations`,
      physicalIsolationPayload(followUpArrived.visit.stateVersion),
    );
    expect(isolationResponse.status).toBe(201);
    const isolation = await isolationResponse.json();
    expect(isolation).toMatchObject({
      isolation: { version: 1, visitId: followUpScheduled.visit.id },
    });

    await switchIdentity(session, "supervisor");
    const restoredTransferResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/transfer`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: isolation.workOrder.stateVersion,
        reason: "首次隔离已提交，主管受控结束现场责任并重新派工。",
      },
    );
    expect(restoredTransferResponse.status).toBe(200);
    expect(ordinaryDeparture.workOrder.id).toBe(accepted.workOrder.id);
  });

  it("当前工程师资格失效时仅主管可保留交接事实，继任新访问仍须完成首份隔离", async () => {
    const session = await createSession();
    const accepted = await createAcceptedSafetyWorkOrder(session);
    const { scheduled, arrived } = await scheduleAndArrive(session, accepted);

    await fixture.adminPool.query(
      `update app.dispatch_engineer_candidates candidate
       set safety_qualification_expires_at = $3
       from app.service_visits visit
       where visit.sandbox_id = $1
         and visit.id = $2
         and candidate.sandbox_id = visit.sandbox_id
         and candidate.id = visit.candidate_id`,
      [session.sandboxId, scheduled.visit.id, "2026-08-11T02:29:59.000Z"],
    );

    const expiredIsolationResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/physical-isolations`,
      physicalIsolationPayload(arrived.visit.stateVersion),
    );
    expect(expiredIsolationResponse.status).toBe(409);

    await switchIdentity(session, "dispatch");
    const dispatchTransferResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/transfer`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: arrived.workOrder.stateVersion,
        reason: "当前工程师资格到期，需由主管受控记录交接事实。",
      },
    );
    expect(dispatchTransferResponse.status).toBe(409);

    await switchIdentity(session, "supervisor");
    const supervisorTransferResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/transfer`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: arrived.workOrder.stateVersion,
        reason: "当前工程师资格到期，主管记录未完成到场并交接给合格工程师。",
      },
    );
    expect(supervisorTransferResponse.status).toBe(200);
    const supervisorTransfer = await supervisorTransferResponse.json();

    const handoffFacts = await fixture.adminPool.query<{
      visit_id: string;
      qualification_expires_at: string;
      authorized_by_identity_key: string;
      reason: string;
      timeline_count: string;
      audit_count: string;
    }>(
      `select handoff.visit_id,
              handoff.qualification_expires_at::text,
              handoff.authorized_by_identity_key,
              handoff.reason,
              (select count(*)::text
               from app.service_request_timeline_events event
               where event.sandbox_id = handoff.sandbox_id
                 and event.request_id = $3
                 and event.event_key = 'physical-isolation-qualification-handoff-recorded'
              ) as timeline_count,
              (select count(*)::text
               from app.service_request_audit_events audit
               where audit.sandbox_id = handoff.sandbox_id
                 and audit.request_id = $3
                 and audit.action_key = 'physical-isolation-qualification-handoff'
              ) as audit_count
       from app.service_visit_physical_isolation_qualification_handoffs handoff
       where handoff.sandbox_id = $1 and handoff.work_order_id = $2`,
      [session.sandboxId, accepted.workOrder.id, accepted.requestId],
    );
    expect(handoffFacts.rows).toEqual([
      expect.objectContaining({
        visit_id: scheduled.visit.id,
        authorized_by_identity_key: "supervisor",
        reason: "当前工程师资格到期，主管记录未完成到场并交接给合格工程师。",
        timeline_count: "1",
        audit_count: "1",
      }),
    ]);
    await expect(
      fixture.adminPool.query(
        `update app.service_visit_physical_isolation_qualification_handoffs
         set reason = '不能改写已记录的资格交接事实'
         where sandbox_id = $1 and visit_id = $2`,
        [session.sandboxId, scheduled.visit.id],
      ),
    ).rejects.toThrow(/WEILU_PHYSICAL_ISOLATION_RECORD_IMMUTABLE/);

    await fixture.adminPool.query(
      `update app.dispatch_engineer_candidates candidate
       set safety_qualification_expires_at = $3
       where candidate.sandbox_id = $1
         and candidate.id = (
           select visit.candidate_id
           from app.service_visits visit
           where visit.sandbox_id = $1 and visit.id = $2
         )`,
      [session.sandboxId, scheduled.visit.id, "2027-08-11T02:30:00.000Z"],
    );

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

    const invitationResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/invitations`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: supervisorTransfer.workOrder.stateVersion,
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
    const acceptedSuccessor = await acceptanceResponse.json();

    await switchIdentity(session, "dispatch");
    const successorScheduleResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/visits`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: acceptedSuccessor.workOrder.stateVersion,
        startsAt: "2026-08-11T05:00:00.000Z",
        endsAt: "2026-08-11T07:00:00.000Z",
        customerWindowStartsAt: "2026-08-11T04:30:00.000Z",
        customerWindowEndsAt: "2026-08-11T07:30:00.000Z",
        purpose: "资格交接后的首次现场隔离与电气测试",
      },
    );
    expect(successorScheduleResponse.status).toBe(201);
    const successorScheduled = await successorScheduleResponse.json();

    await switchIdentity(session, "engineer");
    clock = new Date("2026-08-11T05:30:00.000Z");
    const successorArrivalResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${successorScheduled.visit.id}/arrive`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: successorScheduled.visit.stateVersion,
      },
    );
    expect(successorArrivalResponse.status).toBe(200);
    const successorArrived = await successorArrivalResponse.json();

    const successorDepartureResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${successorScheduled.visit.id}/depart`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: successorArrived.visit.stateVersion,
      },
    );
    expect(successorDepartureResponse.status).toBe(409);

    // 已记录一次资格到期交接后，即使继任者也在现场资格失效，主管也
    // 不能再创建第二个 handoff 来无限推迟 V1；先恢复资格后仍须由该
    // 继任现场完成首次隔离。
    await fixture.adminPool.query(
      `update app.dispatch_engineer_candidates candidate
       set safety_qualification_expires_at = $3
       from app.service_visits visit
       where visit.sandbox_id = $1
         and visit.id = $2
         and candidate.sandbox_id = visit.sandbox_id
         and candidate.id = visit.candidate_id`,
      [
        session.sandboxId,
        successorScheduled.visit.id,
        "2026-08-11T05:29:59.000Z",
      ],
    );

    await switchIdentity(session, "supervisor");
    const successorTransferBlockedResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/transfer`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: successorArrived.workOrder.stateVersion,
        reason: "新的合格现场访问尚未完成首次隔离，不能再次转派。",
      },
    );
    expect(successorTransferBlockedResponse.status).toBe(409);

    const chainedHandoffCount = await fixture.adminPool.query<{
      count: string;
    }>(
      `select count(*)::text as count
       from app.service_visit_physical_isolation_qualification_handoffs
       where sandbox_id = $1 and work_order_id = $2`,
      [session.sandboxId, accepted.workOrder.id],
    );
    expect(chainedHandoffCount.rows).toEqual([{ count: "1" }]);

    await fixture.adminPool.query(
      `update app.dispatch_engineer_candidates candidate
       set safety_qualification_expires_at = $3
       from app.service_visits visit
       where visit.sandbox_id = $1
         and visit.id = $2
         and candidate.sandbox_id = visit.sandbox_id
         and candidate.id = visit.candidate_id`,
      [
        session.sandboxId,
        successorScheduled.visit.id,
        "2027-08-11T05:30:00.000Z",
      ],
    );

    await switchIdentity(session, "engineer");
    const successorIsolationResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${successorScheduled.visit.id}/physical-isolations`,
      physicalIsolationPayload(successorArrived.visit.stateVersion),
    );
    expect(successorIsolationResponse.status).toBe(201);
    const successorIsolation = await successorIsolationResponse.json();
    expect(successorIsolation).toMatchObject({
      isolation: { version: 1, visitId: successorScheduled.visit.id },
    });

    await switchIdentity(session, "supervisor");
    const restoredTransferResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/transfer`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: successorIsolation.workOrder.stateVersion,
        reason: "新现场访问已提交首次隔离，主管可以继续受控转派。",
      },
    );
    expect(restoredTransferResponse.status).toBe(200);
  });

  it("只向应用角色公开受安全边界保护的离场与转派入口", async () => {
    const privileges = await fixture.appPool.query<{
      presence: boolean;
      arrival_v26: boolean;
      departure_v26: boolean;
      transfer_v26: boolean;
      arrival: boolean;
      departure: boolean;
      transfer: boolean;
      visits_insert: boolean;
      visits_update: boolean;
      visit_commands_insert: boolean;
      responsibilities_insert: boolean;
      responsibilities_update: boolean;
      candidates_insert: boolean;
      candidates_update: boolean;
      isolation_records_insert: boolean;
      isolation_attachments_insert: boolean;
      qualification_handoffs_insert: boolean;
    }>(
      `select
         has_function_privilege(
           current_user,
           'app.update_service_visit_presence(uuid,text,integer,uuid,uuid,integer,text,timestamp with time zone)',
           'EXECUTE'
         ) as presence,
         has_function_privilege(
           current_user,
           'app.record_service_visit_arrival_v26(uuid,text,integer,uuid,uuid,integer,timestamp with time zone)',
           'EXECUTE'
         ) as arrival_v26,
         has_function_privilege(
           current_user,
           'app.record_service_visit_departure_v26(uuid,text,integer,uuid,uuid,integer,timestamp with time zone)',
           'EXECUTE'
         ) as departure_v26,
         has_function_privilege(
           current_user,
           'app.transfer_service_work_order_v26(uuid,text,integer,uuid,uuid,integer,text,timestamp with time zone)',
           'EXECUTE'
         ) as transfer_v26,
         has_function_privilege(
           current_user,
           'app.record_service_visit_arrival(uuid,text,integer,uuid,uuid,integer,timestamp with time zone)',
           'EXECUTE'
         ) as arrival,
         has_function_privilege(
           current_user,
           'app.record_service_visit_departure(uuid,text,integer,uuid,uuid,integer,timestamp with time zone)',
           'EXECUTE'
         ) as departure,
         has_function_privilege(
           current_user,
           'app.transfer_service_work_order(uuid,text,integer,uuid,uuid,integer,text,timestamp with time zone)',
           'EXECUTE'
         ) as transfer,
         has_table_privilege(
           current_user,
           'app.service_visits',
           'INSERT'
         ) as visits_insert,
         has_table_privilege(
           current_user,
           'app.service_visits',
           'UPDATE'
         ) as visits_update,
         has_table_privilege(
           current_user,
           'app.service_visit_command_records',
           'INSERT'
         ) as visit_commands_insert,
         has_table_privilege(
           current_user,
           'app.current_work_order_responsibilities',
           'INSERT'
         ) as responsibilities_insert,
         has_table_privilege(
           current_user,
           'app.current_work_order_responsibilities',
           'UPDATE'
         ) as responsibilities_update,
         has_table_privilege(
           current_user,
           'app.dispatch_engineer_candidates',
           'INSERT'
         ) as candidates_insert,
         has_table_privilege(
           current_user,
           'app.dispatch_engineer_candidates',
           'UPDATE'
         ) as candidates_update,
         has_table_privilege(
           current_user,
           'app.service_visit_physical_isolation_records',
           'INSERT'
         ) as isolation_records_insert,
         has_table_privilege(
           current_user,
           'app.service_visit_physical_isolation_attachments',
           'INSERT'
         ) as isolation_attachments_insert,
         has_table_privilege(
           current_user,
           'app.service_visit_physical_isolation_qualification_handoffs',
           'INSERT'
         ) as qualification_handoffs_insert`,
    );
    expect(privileges.rows).toEqual([
      {
        presence: false,
        arrival_v26: false,
        departure_v26: false,
        transfer_v26: false,
        arrival: true,
        departure: true,
        transfer: true,
        visits_insert: false,
        visits_update: false,
        visit_commands_insert: false,
        responsibilities_insert: false,
        responsibilities_update: false,
        candidates_insert: false,
        candidates_update: false,
        isolation_records_insert: false,
        isolation_attachments_insert: false,
        qualification_handoffs_insert: false,
      },
    ]);

    await expect(
      fixture.appPool.query(
        "update app.service_visits set status = status where false",
      ),
    ).rejects.toThrow(/permission denied/i);
    await expect(
      fixture.appPool.query(
        "update app.current_work_order_responsibilities set ended_at = ended_at where false",
      ),
    ).rejects.toThrow(/permission denied/i);
    await expect(
      fixture.appPool.query(
        "update app.dispatch_engineer_candidates set safety_qualification_expires_at = safety_qualification_expires_at where false",
      ),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      fixture.appPool.query(
        `select *
         from app.update_service_visit_presence(
           '00000000-0000-0000-0000-000000000000'::uuid,
           'direct-bypass-attempt',
           1,
           '00000000-0000-0000-0000-000000000001'::uuid,
           '00000000-0000-0000-0000-000000000002'::uuid,
           1,
           'depart',
           '2026-08-11T02:30:00.000Z'::timestamptz
         )`,
      ),
    ).rejects.toThrow(
      /permission denied for function update_service_visit_presence/,
    );

    await expect(
      fixture.appPool.query(
        `insert into app.service_visit_physical_isolation_attachments (
           sandbox_id, record_id, ordinal, file_name, content_type, size_bytes,
           sha256, file_bytes, sanitized, metadata_removed, submitted_at
         ) values (
           '00000000-0000-0000-0000-000000000000'::uuid,
           '00000000-0000-0000-0000-000000000001'::uuid,
           1, 'direct-append.png', 'image/png', 1, repeat('0', 64),
           decode('00', 'hex'), true, true, '2026-08-11T02:30:00.000Z'::timestamptz
         )`,
      ),
    ).rejects.toThrow(
      /permission denied for table service_visit_physical_isolation_attachments/,
    );
  });

  it("应用连接不能改写安全请求目标、降级请求、重连工单或恢复设备来绕过首次隔离", async () => {
    const session = await createSession();
    const safetyAccepted = await createAcceptedSafetyWorkOrder(session);
    await switchIdentity(session, "customer_admin");
    const workspaceResponse = await fetch(
      `${apiServer.baseUrl}/api/service-requests`,
      { headers: { cookie: session.cookie } },
    );
    expect(workspaceResponse.status).toBe(200);
    const workspace = await workspaceResponse.json();
    const standardDevice = workspace.devices.find(
      (candidate: { ordinal: number }) => candidate.ordinal === 1,
    );
    expect(standardDevice).toBeDefined();
    const standardRequestResponse = await jsonCommand(
      session,
      "/api/service-requests",
      {
        idempotencyKey: randomUUID(),
        deviceId: standardDevice.id,
        symptoms: ["intermittent_charging"],
        description: "作为同一沙箱普通请求，仅用于验证工单不能被重新关联。",
        attachments: [],
      },
    );
    expect(standardRequestResponse.status).toBe(201);
    const standardRequest = await standardRequestResponse.json();
    const safetyTarget = await fixture.adminPool.query<{ device_id: string }>(
      `select device_id
       from app.service_requests
       where sandbox_id = $1 and id = $2`,
      [session.sandboxId, safetyAccepted.requestId],
    );
    expect(safetyTarget.rows).toHaveLength(1);
    const safetyCandidate = await fixture.adminPool.query<{
      candidate_id: string;
    }>(
      `select responsibility.candidate_id
       from app.current_work_order_responsibilities responsibility
       where responsibility.sandbox_id = $1
         and responsibility.work_order_id = $2
         and responsibility.ended_at is null`,
      [session.sandboxId, safetyAccepted.workOrder.id],
    );
    expect(safetyCandidate.rows).toHaveLength(1);
    const client = await fixture.appPool.connect();

    try {
      await client.query("begin");
      await client.query(
        "select set_config('app.current_sandbox_id', $1, true)",
        [session.sandboxId],
      );
      await expect(
        client.query(
          `update app.service_requests
           set severity = 'unavailable'
           where sandbox_id = $1 and id = $2`,
          [session.sandboxId, safetyAccepted.requestId],
        ),
      ).rejects.toThrow(/WEILU_SERVICE_REQUEST_SAFETY_DOWNGRADE_FORBIDDEN/);
      await client.query("rollback");

      await client.query("begin");
      await client.query(
        "select set_config('app.current_sandbox_id', $1, true)",
        [session.sandboxId],
      );
      await expect(
        client.query(
          `update app.service_work_orders
           set request_id = $3
           where sandbox_id = $1 and id = $2`,
          [
            session.sandboxId,
            safetyAccepted.workOrder.id,
            standardRequest.request.id,
          ],
        ),
      ).rejects.toThrow(/WEILU_SERVICE_WORK_ORDER_REQUEST_IMMUTABLE/);
      await client.query("rollback");

      await client.query("begin");
      await client.query(
        "select set_config('app.current_sandbox_id', $1, true)",
        [session.sandboxId],
      );
      await expect(
        client.query(
          `update app.service_requests
           set device_id = $3
           where sandbox_id = $1 and id = $2`,
          [session.sandboxId, safetyAccepted.requestId, standardDevice.id],
        ),
      ).rejects.toThrow(/WEILU_SERVICE_REQUEST_TARGET_IMMUTABLE/);
      await client.query("rollback");

      await client.query("begin");
      await client.query(
        "select set_config('app.current_sandbox_id', $1, true)",
        [session.sandboxId],
      );
      await expect(
        client.query(
          `update app.dispatch_engineer_candidates
           set safety_qualification_expires_at = $3
           where sandbox_id = $1 and id = $2`,
          [
            session.sandboxId,
            safetyCandidate.rows[0]?.candidate_id,
            "2036-08-11T02:30:00.000Z",
          ],
        ),
      ).rejects.toThrow(/permission denied/i);
      await client.query("rollback");

      await client.query("begin");
      await client.query(
        "select set_config('app.current_sandbox_id', $1, true)",
        [session.sandboxId],
      );
      await expect(
        client.query(
          `update app.installation_devices
           set status = 'active'
           where sandbox_id = $1 and id = $2`,
          [session.sandboxId, safetyTarget.rows[0]?.device_id],
        ),
      ).rejects.toThrow(/WEILU_DEVICE_SAFETY_REACTIVATION_FORBIDDEN/);
      await client.query("rollback");
    } finally {
      client.release();
    }
  });

  it("以第一次实际到场确定隔离访问，并拒绝较晚到场的非当前访问", async () => {
    const session = await createSession();
    const accepted = await createAcceptedSafetyWorkOrder(session);

    await switchIdentity(session, "dispatch");
    const firstScheduleResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/visits`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: accepted.workOrder.stateVersion,
        startsAt: "2026-08-11T02:00:00.000Z",
        endsAt: "2026-08-11T04:00:00.000Z",
        customerWindowStartsAt: "2026-08-11T01:00:00.000Z",
        customerWindowEndsAt: "2026-08-11T04:30:00.000Z",
        purpose: "首次现场安全检查与物理隔离",
      },
    );
    expect(firstScheduleResponse.status).toBe(201);
    const firstSchedule = await firstScheduleResponse.json();

    const secondScheduleResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${accepted.workOrder.id}/visits`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: firstSchedule.workOrder.stateVersion,
        startsAt: "2026-08-11T05:00:00.000Z",
        endsAt: "2026-08-11T07:00:00.000Z",
        customerWindowStartsAt: "2026-08-11T04:30:00.000Z",
        customerWindowEndsAt: "2026-08-11T07:30:00.000Z",
        purpose: "首次隔离完成后的后续复访",
      },
    );
    expect(secondScheduleResponse.status).toBe(201);
    const secondSchedule = await secondScheduleResponse.json();

    await switchIdentity(session, "engineer");
    const secondArrivalResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${secondSchedule.visit.id}/arrive`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: secondSchedule.visit.stateVersion,
      },
    );
    expect(secondArrivalResponse.status).toBe(200);
    const secondArrival = await secondArrivalResponse.json();

    clock = new Date("2026-08-11T02:45:00.000Z");
    const firstArrivalResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${firstSchedule.visit.id}/arrive`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: firstSchedule.visit.stateVersion,
      },
    );
    expect(firstArrivalResponse.status).toBe(200);
    const firstArrival = await firstArrivalResponse.json();

    const nonCurrentIsolationResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${firstSchedule.visit.id}/physical-isolations`,
      physicalIsolationPayload(firstArrival.visit.stateVersion),
    );
    expect(nonCurrentIsolationResponse.status).toBe(403);

    const firstActualIsolationResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${secondSchedule.visit.id}/physical-isolations`,
      physicalIsolationPayload(secondArrival.visit.stateVersion),
    );
    expect(firstActualIsolationResponse.status).toBe(201);
  });

  it("拒绝非安全访问和已不再当前负责的工程师提交隔离", async () => {
    const nonSafetySession = await createSession();
    const nonSafetyAccepted =
      await createAcceptedStandardWorkOrder(nonSafetySession);
    const { scheduled: nonSafetyVisit, arrived: nonSafetyArrival } =
      await scheduleAndArrive(nonSafetySession, nonSafetyAccepted);
    const nonSafetyAttempt = await jsonCommand(
      nonSafetySession,
      `/api/engineer/service-visits/${nonSafetyVisit.visit.id}/physical-isolations`,
      physicalIsolationPayload(nonSafetyArrival.visit.stateVersion),
    );
    expect(nonSafetyAttempt.status).toBe(409);

    const formerEngineerSession = await createSession();
    const formerEngineerAccepted = await createAcceptedSafetyWorkOrder(
      formerEngineerSession,
    );
    await switchIdentity(formerEngineerSession, "dispatch");
    const scheduledResponse = await jsonCommand(
      formerEngineerSession,
      `/api/dispatch/work-orders/${formerEngineerAccepted.workOrder.id}/visits`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: formerEngineerAccepted.workOrder.stateVersion,
        startsAt: "2026-08-11T02:00:00.000Z",
        endsAt: "2026-08-11T04:00:00.000Z",
        customerWindowStartsAt: "2026-08-11T01:00:00.000Z",
        customerWindowEndsAt: "2026-08-11T05:00:00.000Z",
        purpose: "安全检查、物理隔离与电气测试",
      },
    );
    expect(scheduledResponse.status).toBe(201);
    const formerEngineerVisit = await scheduledResponse.json();
    await fixture.adminPool.query(
      `update app.current_work_order_responsibilities
       set ended_at = $3
       where sandbox_id = $1 and work_order_id = $2 and ended_at is null`,
      [
        formerEngineerSession.sandboxId,
        formerEngineerAccepted.workOrder.id,
        clock.toISOString(),
      ],
    );
    await switchIdentity(formerEngineerSession, "engineer");
    const formerEngineerAttempt = await jsonCommand(
      formerEngineerSession,
      `/api/engineer/service-visits/${formerEngineerVisit.visit.id}/physical-isolations`,
      physicalIsolationPayload(formerEngineerVisit.visit.stateVersion),
    );
    expect(formerEngineerAttempt.status).toBe(403);
  });

  it("从 0026 升级后，让已有到场事实的安全工单完成后续现场隔离", async () => {
    const legacyFixture = await startPostgresFixture({
      throughMigration: "0026_service_visits_transfer.sql",
    });
    let legacyApiServer: ApiServer | undefined;
    try {
      legacyApiServer = await startApiServer(
        createSandboxApi({
          sandboxStore: legacyFixture.sandboxStore,
          sessionSecret: "test-session-secret-with-at-least-32-chars",
          cleanup: {
            store: legacyFixture.cleanupStore,
            fileCleaner: noPrivateFilesCleaner,
          },
          now: () => clock,
        }).fetch,
      );

      const legacySession = await createSession(legacyApiServer);
      const accepted = await createAcceptedSafetyWorkOrder(
        legacySession,
        legacyApiServer,
      );
      const { scheduled, arrived } = await scheduleAndArrive(
        legacySession,
        accepted,
        legacyApiServer,
      );

      await legacyFixture.adminPool.query(
        await readFile(
          new URL(
            "../../db/migrations/0027_physical_isolation_first_visit.sql",
            import.meta.url,
          ),
          "utf8",
        ),
      );

      const exemptions = await legacyFixture.adminPool.query<{
        count: string;
      }>(
        `select count(*)::text as count
         from app.service_visit_physical_isolation_rollout_exemptions
         where sandbox_id = $1 and work_order_id = $2`,
        [legacySession.sandboxId, accepted.workOrder.id],
      );
      expect(exemptions.rows).toEqual([{ count: "1" }]);

      clock = new Date("2026-08-11T03:00:00.000Z");
      const departureResponse = await jsonCommand(
        legacySession,
        `/api/engineer/service-visits/${scheduled.visit.id}/depart`,
        {
          idempotencyKey: randomUUID(),
          expectedVersion: arrived.visit.stateVersion,
        },
        legacyApiServer,
      );
      expect(departureResponse.status).toBe(200);
      const departed = await departureResponse.json();

      await switchIdentity(legacySession, "dispatch", legacyApiServer);
      const followUpScheduleResponse = await jsonCommand(
        legacySession,
        `/api/dispatch/work-orders/${accepted.workOrder.id}/visits`,
        {
          idempotencyKey: randomUUID(),
          expectedVersion: departed.workOrder.stateVersion,
          startsAt: "2026-08-11T05:00:00.000Z",
          endsAt: "2026-08-11T07:00:00.000Z",
          customerWindowStartsAt: "2026-08-11T04:30:00.000Z",
          customerWindowEndsAt: "2026-08-11T07:30:00.000Z",
          purpose: "升级后复访并补记现场物理隔离事实",
        },
        legacyApiServer,
      );
      expect(followUpScheduleResponse.status).toBe(201);
      const followUpScheduled = await followUpScheduleResponse.json();

      await switchIdentity(legacySession, "engineer", legacyApiServer);
      clock = new Date("2026-08-11T05:30:00.000Z");
      const followUpArrivalResponse = await jsonCommand(
        legacySession,
        `/api/engineer/service-visits/${followUpScheduled.visit.id}/arrive`,
        {
          idempotencyKey: randomUUID(),
          expectedVersion: followUpScheduled.visit.stateVersion,
        },
        legacyApiServer,
      );
      expect(followUpArrivalResponse.status).toBe(200);
      const followUpArrived = await followUpArrivalResponse.json();

      const blockedDepartureResponse = await jsonCommand(
        legacySession,
        `/api/engineer/service-visits/${followUpScheduled.visit.id}/depart`,
        {
          idempotencyKey: randomUUID(),
          expectedVersion: followUpArrived.visit.stateVersion,
        },
        legacyApiServer,
      );
      expect(blockedDepartureResponse.status).toBe(409);

      await switchIdentity(legacySession, "supervisor", legacyApiServer);
      const blockedTransferResponse = await jsonCommand(
        legacySession,
        `/api/dispatch/work-orders/${accepted.workOrder.id}/transfer`,
        {
          idempotencyKey: randomUUID(),
          expectedVersion: followUpArrived.workOrder.stateVersion,
          reason: "升级后的新现场访问尚未完成物理隔离，不能转派。",
        },
        legacyApiServer,
      );
      expect(blockedTransferResponse.status).toBe(409);

      await switchIdentity(legacySession, "engineer", legacyApiServer);

      const isolationResponse = await jsonCommand(
        legacySession,
        `/api/engineer/service-visits/${followUpScheduled.visit.id}/physical-isolations`,
        physicalIsolationPayload(followUpArrived.visit.stateVersion),
        legacyApiServer,
      );
      expect(isolationResponse.status).toBe(201);
      await expect(isolationResponse.json()).resolves.toMatchObject({
        isolation: {
          version: 1,
          visitId: followUpScheduled.visit.id,
        },
      });
    } finally {
      await legacyApiServer?.stop();
      await legacyFixture.stop();
    }
  });

  it("在沙箱清理时允许级联删除已锁定的隔离事实", async () => {
    const session = await createSession();
    const accepted = await createAcceptedSafetyWorkOrder(session);
    const { scheduled, arrived } = await scheduleAndArrive(session, accepted);

    const isolatedResponse = await jsonCommand(
      session,
      `/api/engineer/service-visits/${scheduled.visit.id}/physical-isolations`,
      physicalIsolationPayload(arrived.visit.stateVersion),
    );
    expect(isolatedResponse.status).toBe(201);

    await fixture.adminPool.query(
      `insert into app.sandbox_cleanup_jobs (
         sandbox_id, lineage_id, reason, file_prefix, state, due_at,
         attempt_count, lease_token, lease_expires_at, created_at, updated_at
       )
       select id, lineage_id, 'expired', 'sandboxes/' || id::text || '/',
              'leased', $2::timestamptz, 1, $3::uuid, $4::timestamptz,
              $2::timestamptz, $2::timestamptz
       from app.demo_sandboxes
       where id = $1`,
      [
        session.sandboxId,
        "2026-08-11T03:00:00.000Z",
        randomUUID(),
        "2026-08-11T03:30:00.000Z",
      ],
    );
    await expect(
      fixture.adminPool.query(
        `delete from app.service_visit_physical_isolation_records
         where sandbox_id = $1 and id = $2`,
        [
          session.sandboxId,
          (await isolatedResponse.clone().json()).isolation.id,
        ],
      ),
    ).resolves.toBeDefined();

    const remaining = await fixture.adminPool.query<{ count: string }>(
      `select count(*)::text as count
       from app.service_visit_physical_isolation_records
       where sandbox_id = $1`,
      [session.sandboxId],
    );
    expect(remaining.rows).toEqual([{ count: "0" }]);
  });
});
