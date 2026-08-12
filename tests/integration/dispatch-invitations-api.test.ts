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

describe("派工邀请与工程师明确接受 HTTP 接口", () => {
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
    clock = new Date(payload.createdAt);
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

  async function createSafetyWorkOrder(
    session: SandboxSession,
    deviceOrdinal = 3,
  ) {
    await switchIdentity(session, "customer_admin");
    const workspaceResponse = await fetch(
      `${apiServer.baseUrl}/api/service-requests`,
      { headers: { cookie: session.cookie } },
    );
    expect(workspaceResponse.status).toBe(200);
    const workspace = await workspaceResponse.json();
    const device = workspace.devices.find(
      (candidate: { ordinal: number }) => candidate.ordinal === deviceOrdinal,
    );
    expect(device).toBeDefined();
    const response = await jsonCommand(session, "/api/service-requests", {
      idempotencyKey: randomUUID(),
      deviceId: device.id,
      symptoms: ["burning_smell", "charging_stopped"],
      description: "充电中闻到明显焦味，随后停止充电，已停止操作设备。",
      attachments: [],
    });
    expect(response.status).toBe(201);
    return response.json();
  }

  it("调度仅邀请合格陈川；陈川明确接受后建立唯一当前责任", async () => {
    const session = await createSession();
    const created = await createSafetyWorkOrder(session);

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
    expect(chenChuan).toMatchObject({
      eligible: true,
      matchingBasis: expect.arrayContaining(["产品技能", "有效安全资格"]),
    });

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
    const invited = await invitationResponse.json();
    expect(invited.invitation).toMatchObject({
      status: "active",
      engineer: { displayName: "陈川" },
      timeoutMinutes: 5,
    });
    expect(
      new Date(invited.invitation.expiresAt).getTime() - clock.getTime(),
    ).toBe(5 * 60_000);

    await switchIdentity(session, "engineer");
    const inboxResponse = await fetch(
      `${apiServer.baseUrl}/api/engineer/dispatch-invitations`,
      { headers: { cookie: session.cookie } },
    );
    expect(inboxResponse.status).toBe(200);
    const inbox = await inboxResponse.json();
    expect(inbox.pending).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: invited.invitation.id,
          workOrder: expect.objectContaining({
            id: created.workOrder.id,
            risk: expect.objectContaining({ severity: "safety_hazard" }),
          }),
          matchingBasis: expect.arrayContaining(["产品技能"]),
        }),
      ]),
    );

    const acceptedResponse = await jsonCommand(
      session,
      `/api/engineer/dispatch-invitations/${invited.invitation.id}/accept`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: invited.invitation.stateVersion,
      },
    );
    expect(acceptedResponse.status).toBe(200);
    await expect(acceptedResponse.json()).resolves.toMatchObject({
      invitation: { id: invited.invitation.id, status: "accepted" },
      currentResponsibility: {
        engineer: { displayName: "陈川" },
        workOrderId: created.workOrder.id,
      },
    });

    const facts = await fixture.adminPool.query<{
      active_invites: string;
      current_responsibilities: string;
    }>(
      `select
         (select count(*) from app.dispatch_invitations
          where sandbox_id = $1 and status = 'active') as active_invites,
         (select count(*) from app.current_work_order_responsibilities
          where sandbox_id = $1 and work_order_id = $2) as current_responsibilities`,
      [session.sandboxId, created.workOrder.id],
    );
    expect(facts.rows[0]).toEqual({
      active_invites: "0",
      current_responsibilities: "1",
    });

    await switchIdentity(session, "customer_admin");
    const customerDetail = await fetch(
      `${apiServer.baseUrl}/api/service-requests/${created.request.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(customerDetail.status).toBe(200);
    await expect(customerDetail.json()).resolves.toMatchObject({
      workOrder: {
        id: created.workOrder.id,
        currentResponsibility: { engineer: { displayName: "陈川" } },
      },
    });
  });

  it("候选清单明确展示硬约束，并拒绝安全资格已过期的工程师", async () => {
    const session = await createSession();
    const created = await createSafetyWorkOrder(session);
    await switchIdentity(session, "dispatch");

    const candidatesResponse = await fetch(
      `${apiServer.baseUrl}/api/dispatch/work-orders/${created.workOrder.id}/candidates`,
      { headers: { cookie: session.cookie } },
    );
    expect(candidatesResponse.status).toBe(200);
    const candidates = await candidatesResponse.json();
    expect(
      candidates.candidates.map(
        (candidate: { displayName: string }) => candidate.displayName,
      ),
    ).toEqual(["陈川", "唐玮", "顾言", "何平"]);
    expect(candidates.candidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          displayName: "唐玮",
          eligible: false,
          ineligibilityReasons: expect.arrayContaining([
            "安全资格在拟访问结束前到期",
          ]),
        }),
        expect.objectContaining({
          displayName: "顾言",
          eligible: false,
          ineligibilityReasons: expect.arrayContaining([
            "该时段已有不可用例外",
          ]),
        }),
        expect.objectContaining({
          displayName: "何平",
          eligible: false,
          ineligibilityReasons: expect.arrayContaining([
            "缺少当前产品型号所需的产品技能",
            "该时段与既有服务访问冲突",
          ]),
          demoDistance: expect.objectContaining({
            boundary:
              expect.stringContaining("不代表真实坐标、路线、里程或 ETA"),
          }),
        }),
      ]),
    );
    const tangWei = candidates.candidates.find(
      (candidate: { displayName: string }) => candidate.displayName === "唐玮",
    );

    const inviteResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${created.workOrder.id}/invitations`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: candidates.workOrder.stateVersion,
        candidateId: tangWei.id,
      },
    );
    expect(inviteResponse.status).toBe(422);
    await expect(inviteResponse.json()).resolves.toMatchObject({
      error: "engineer_ineligible",
    });
  });

  it("已接受责任会成为访问冲突，且并发接受会在建立责任前重新核验", async () => {
    const session = await createSession();
    const firstWorkOrder = await createSafetyWorkOrder(session, 3);
    const secondWorkOrder = await createSafetyWorkOrder(session, 2);
    await switchIdentity(session, "dispatch");

    async function inviteChen(workOrder: { id: string }) {
      const candidatesResponse = await fetch(
        `${apiServer.baseUrl}/api/dispatch/work-orders/${workOrder.id}/candidates`,
        { headers: { cookie: session.cookie } },
      );
      expect(candidatesResponse.status).toBe(200);
      const candidates = await candidatesResponse.json();
      const chenChuan = candidates.candidates.find(
        (candidate: { displayName: string }) =>
          candidate.displayName === "陈川",
      );
      expect(chenChuan).toMatchObject({ eligible: true });
      const response = await jsonCommand(
        session,
        `/api/dispatch/work-orders/${workOrder.id}/invitations`,
        {
          idempotencyKey: randomUUID(),
          expectedVersion: candidates.workOrder.stateVersion,
          candidateId: chenChuan.id,
        },
      );
      expect(response.status).toBe(201);
      const invitation = await response.json();
      return { candidate: chenChuan, invitation: invitation.invitation };
    }

    const firstInvite = await inviteChen(firstWorkOrder.workOrder);
    const secondInvite = await inviteChen(secondWorkOrder.workOrder);
    await switchIdentity(session, "engineer");

    const invitations = [firstInvite, secondInvite];
    const acceptResponses = await Promise.all(
      invitations.map(({ invitation }) =>
        jsonCommand(
          session,
          `/api/engineer/dispatch-invitations/${invitation.id}/accept`,
          {
            idempotencyKey: randomUUID(),
            expectedVersion: invitation.stateVersion,
          },
        ),
      ),
    );
    expect(acceptResponses.map((response) => response.status).sort()).toEqual([
      200, 422,
    ]);
    const blockedIndex = acceptResponses.findIndex(
      (response) => response.status === 422,
    );
    const blockedInvitation = invitations[blockedIndex];
    expect(blockedInvitation).toBeDefined();
    await expect(acceptResponses[blockedIndex]?.json()).resolves.toMatchObject({
      error: "engineer_ineligible",
    });

    const currentResponsibilities = await fixture.adminPool.query<{
      count: string;
    }>(
      `select count(*) as count
       from app.current_work_order_responsibilities
       where sandbox_id = $1
         and candidate_id = $2
         and ended_at is null`,
      [session.sandboxId, firstInvite.candidate.id],
    );
    expect(currentResponsibilities.rows).toEqual([{ count: "1" }]);

    await switchIdentity(session, "dispatch");
    const losingWorkOrder =
      blockedIndex === 0 ? firstWorkOrder.workOrder : secondWorkOrder.workOrder;
    const candidatesResponse = await fetch(
      `${apiServer.baseUrl}/api/dispatch/work-orders/${losingWorkOrder.id}/candidates`,
      { headers: { cookie: session.cookie } },
    );
    expect(candidatesResponse.status).toBe(200);
    const candidates = await candidatesResponse.json();
    expect(
      candidates.candidates.find(
        (candidate: { displayName: string }) =>
          candidate.displayName === "陈川",
      ),
    ).toMatchObject({
      eligible: false,
      ineligibilityReasons: expect.arrayContaining([
        "该时段与已接受当前责任冲突",
      ]),
    });

    await switchIdentity(session, "engineer");
    const rejectResponse = await jsonCommand(
      session,
      `/api/engineer/dispatch-invitations/${blockedInvitation!.invitation.id}/reject`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: blockedInvitation!.invitation.stateVersion,
        reason: "已有重叠的当前现场责任，不能在同一访问窗口重复承接。",
      },
    );
    expect(rejectResponse.status).toBe(200);
  });

  it("仅 cleanup 身份可跨沙箱推进到期派工邀请", async () => {
    const privileges = await fixture.adminPool.query<{
      app_can_run_global: boolean;
      app_can_run_scoped: boolean;
      cleanup_can_run_global: boolean;
    }>(
      `select
         has_function_privilege(
           'weilu_app',
           'app.advance_due_dispatch_invitations(timestamp with time zone, integer)'::regprocedure,
           'execute'
         ) as app_can_run_global,
         has_function_privilege(
           'weilu_app',
           'app.advance_due_dispatch_invitations_in_current_sandbox(timestamp with time zone, integer)'::regprocedure,
           'execute'
         ) as app_can_run_scoped,
         has_function_privilege(
           'weilu_cleanup',
           'app.advance_due_dispatch_invitations(timestamp with time zone, integer)'::regprocedure,
           'execute'
         ) as cleanup_can_run_global`,
    );
    expect(privileges.rows).toEqual([
      {
        app_can_run_global: false,
        app_can_run_scoped: true,
        cleanup_can_run_global: true,
      },
    ]);
  });

  it("工程师拒绝会保留原因，调度撤回会保留独立的派工尝试历史", async () => {
    const session = await createSession();
    const created = await createSafetyWorkOrder(session);
    await switchIdentity(session, "dispatch");

    const firstCandidatesResponse = await fetch(
      `${apiServer.baseUrl}/api/dispatch/work-orders/${created.workOrder.id}/candidates`,
      { headers: { cookie: session.cookie } },
    );
    const firstCandidates = await firstCandidatesResponse.json();
    const chenChuan = firstCandidates.candidates.find(
      (candidate: { displayName: string }) => candidate.displayName === "陈川",
    );
    const firstInviteResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${created.workOrder.id}/invitations`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: firstCandidates.workOrder.stateVersion,
        candidateId: chenChuan.id,
      },
    );
    expect(firstInviteResponse.status).toBe(201);
    const firstInvite = await firstInviteResponse.json();

    await switchIdentity(session, "engineer");
    const rejectResponse = await jsonCommand(
      session,
      `/api/engineer/dispatch-invitations/${firstInvite.invitation.id}/reject`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: firstInvite.invitation.stateVersion,
        reason:
          "当前现场已有无法安全脱离的抢修任务，需要由其他合格工程师处理。",
      },
    );
    expect(rejectResponse.status).toBe(200);
    await expect(rejectResponse.json()).resolves.toMatchObject({
      invitation: {
        id: firstInvite.invitation.id,
        status: "rejected",
        rejectionReason:
          "当前现场已有无法安全脱离的抢修任务，需要由其他合格工程师处理。",
      },
      workOrder: { status: "pending_dispatch" },
    });

    await switchIdentity(session, "dispatch");
    const secondCandidatesResponse = await fetch(
      `${apiServer.baseUrl}/api/dispatch/work-orders/${created.workOrder.id}/candidates`,
      { headers: { cookie: session.cookie } },
    );
    const secondCandidates = await secondCandidatesResponse.json();
    const secondInviteResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${created.workOrder.id}/invitations`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: secondCandidates.workOrder.stateVersion,
        candidateId: chenChuan.id,
      },
    );
    expect(secondInviteResponse.status).toBe(201);
    const secondInvite = await secondInviteResponse.json();

    const withdrawResponse = await jsonCommand(
      session,
      `/api/dispatch/invitations/${secondInvite.invitation.id}/withdraw`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: secondInvite.invitation.stateVersion,
      },
    );
    expect(withdrawResponse.status).toBe(200);
    await expect(withdrawResponse.json()).resolves.toMatchObject({
      invitation: { id: secondInvite.invitation.id, status: "withdrawn" },
      workOrder: { status: "pending_dispatch" },
    });

    const history = await fixture.adminPool.query<{
      status: string;
      rejection_reason: string | null;
      action_key: string;
    }>(
      `select invitation.status, invitation.rejection_reason, audit.action_key
       from app.dispatch_invitations invitation
       join app.service_request_audit_events audit
         on audit.sandbox_id = invitation.sandbox_id
        and audit.request_id = $2
        and audit.after_snapshot ->> 'invitationId' = invitation.id::text
       where invitation.sandbox_id = $1
       order by invitation.invited_at, invitation.id`,
      [session.sandboxId, created.request.id],
    );
    expect(history.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          status: "rejected",
          rejection_reason:
            "当前现场已有无法安全脱离的抢修任务，需要由其他合格工程师处理。",
          action_key: "dispatch-invitation-reject",
        }),
        expect.objectContaining({
          status: "withdrawn",
          rejection_reason: null,
          action_key: "dispatch-invitation-withdraw",
        }),
      ]),
    );
  });

  it("后台任务到期后禁止接受，并留下不可篡改的过期尝试", async () => {
    const session = await createSession();
    const created = await createSafetyWorkOrder(session);
    await switchIdentity(session, "dispatch");
    const candidatesResponse = await fetch(
      `${apiServer.baseUrl}/api/dispatch/work-orders/${created.workOrder.id}/candidates`,
      { headers: { cookie: session.cookie } },
    );
    const candidates = await candidatesResponse.json();
    const chenChuan = candidates.candidates.find(
      (candidate: { displayName: string }) => candidate.displayName === "陈川",
    );
    const inviteResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${created.workOrder.id}/invitations`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: candidates.workOrder.stateVersion,
        candidateId: chenChuan.id,
      },
    );
    expect(inviteResponse.status).toBe(201);
    const invite = await inviteResponse.json();

    clock = new Date(invite.invitation.expiresAt);
    await expect(
      fixture.cleanupStore.advanceDispatchInvitationExpirations({
        asOf: clock,
        limit: 1_000,
      }),
    ).resolves.toBe(1);

    await switchIdentity(session, "engineer");
    const acceptResponse = await jsonCommand(
      session,
      `/api/engineer/dispatch-invitations/${invite.invitation.id}/accept`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: invite.invitation.stateVersion,
      },
    );
    expect(acceptResponse.status).toBe(409);
    await expect(acceptResponse.json()).resolves.toMatchObject({
      error: "dispatch_invitation_expired",
    });

    const facts = await fixture.adminPool.query<{
      invitation_status: string;
      work_order_status: string;
      audit_action: string;
    }>(
      `select invitation.status as invitation_status,
              work_order.status as work_order_status,
              audit.action_key as audit_action
       from app.dispatch_invitations invitation
       join app.service_work_orders work_order
         on work_order.sandbox_id = invitation.sandbox_id
        and work_order.id = invitation.work_order_id
       join app.service_request_audit_events audit
         on audit.sandbox_id = invitation.sandbox_id
        and audit.request_id = $2
        and audit.action_key = 'dispatch-invitation-expire'
        and audit.after_snapshot ->> 'invitationId' = invitation.id::text
       where invitation.sandbox_id = $1
         and invitation.id = $3`,
      [session.sandboxId, created.request.id, invite.invitation.id],
    );
    expect(facts.rows).toEqual([
      {
        invitation_status: "expired",
        work_order_status: "pending_dispatch",
        audit_action: "dispatch-invitation-expire",
      },
    ]);
  });

  it("真实 PostgreSQL 并发下双邀请与双接受都只产生一个当前责任", async () => {
    const session = await createSession();
    const created = await createSafetyWorkOrder(session);
    await switchIdentity(session, "dispatch");
    const candidatesResponse = await fetch(
      `${apiServer.baseUrl}/api/dispatch/work-orders/${created.workOrder.id}/candidates`,
      { headers: { cookie: session.cookie } },
    );
    const candidates = await candidatesResponse.json();
    const chenChuan = candidates.candidates.find(
      (candidate: { displayName: string }) => candidate.displayName === "陈川",
    );

    const inviteResponses = await Promise.all(
      [randomUUID(), randomUUID()].map((idempotencyKey) =>
        jsonCommand(
          session,
          `/api/dispatch/work-orders/${created.workOrder.id}/invitations`,
          {
            idempotencyKey,
            expectedVersion: candidates.workOrder.stateVersion,
            candidateId: chenChuan.id,
          },
        ),
      ),
    );
    expect(inviteResponses.map((response) => response.status).sort()).toEqual([
      201, 409,
    ]);
    const successfulInviteResponse = inviteResponses.find(
      (response) => response.status === 201,
    );
    expect(successfulInviteResponse).toBeDefined();
    const invited = await successfulInviteResponse!.json();

    const activeBeforeAcceptance = await fixture.adminPool.query<{
      active_invites: string;
    }>(
      `select count(*) as active_invites
       from app.dispatch_invitations
       where sandbox_id = $1 and work_order_id = $2 and status = 'active'`,
      [session.sandboxId, created.workOrder.id],
    );
    expect(activeBeforeAcceptance.rows).toEqual([{ active_invites: "1" }]);

    await switchIdentity(session, "engineer");
    const acceptanceResponses = await Promise.all(
      [randomUUID(), randomUUID()].map((idempotencyKey) =>
        jsonCommand(
          session,
          `/api/engineer/dispatch-invitations/${invited.invitation.id}/accept`,
          {
            idempotencyKey,
            expectedVersion: invited.invitation.stateVersion,
          },
        ),
      ),
    );
    expect(
      acceptanceResponses.map((response) => response.status).sort(),
    ).toEqual([200, 409]);

    const finalFacts = await fixture.adminPool.query<{
      active_invites: string;
      accepted_invites: string;
      current_responsibilities: string;
    }>(
      `select
         (select count(*) from app.dispatch_invitations
          where sandbox_id = $1 and work_order_id = $2 and status = 'active')
           as active_invites,
         (select count(*) from app.dispatch_invitations
          where sandbox_id = $1 and work_order_id = $2 and status = 'accepted')
           as accepted_invites,
         (select count(*) from app.current_work_order_responsibilities
          where sandbox_id = $1 and work_order_id = $2 and ended_at is null)
           as current_responsibilities`,
      [session.sandboxId, created.workOrder.id],
    );
    expect(finalFacts.rows).toEqual([
      {
        active_invites: "0",
        accepted_invites: "1",
        current_responsibilities: "1",
      },
    ]);
  });

  it("过期任务与接受同时到达时不会建立当前责任", async () => {
    const session = await createSession();
    const created = await createSafetyWorkOrder(session);
    await switchIdentity(session, "dispatch");
    const candidatesResponse = await fetch(
      `${apiServer.baseUrl}/api/dispatch/work-orders/${created.workOrder.id}/candidates`,
      { headers: { cookie: session.cookie } },
    );
    const candidates = await candidatesResponse.json();
    const chenChuan = candidates.candidates.find(
      (candidate: { displayName: string }) => candidate.displayName === "陈川",
    );
    const inviteResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${created.workOrder.id}/invitations`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: candidates.workOrder.stateVersion,
        candidateId: chenChuan.id,
      },
    );
    const invited = await inviteResponse.json();
    await switchIdentity(session, "engineer");
    clock = new Date(invited.invitation.expiresAt);

    const [expiration, acceptance] = await Promise.all([
      fixture.cleanupStore.advanceDispatchInvitationExpirations({
        asOf: clock,
        limit: 1_000,
      }),
      jsonCommand(
        session,
        `/api/engineer/dispatch-invitations/${invited.invitation.id}/accept`,
        {
          idempotencyKey: randomUUID(),
          expectedVersion: invited.invitation.stateVersion,
        },
      ),
    ]);
    expect(expiration).toBeGreaterThanOrEqual(0);
    expect(acceptance.status).toBe(409);

    const facts = await fixture.adminPool.query<{
      invitation_status: string;
      current_responsibilities: string;
    }>(
      `select invitation.status as invitation_status,
              (select count(*) from app.current_work_order_responsibilities
               where sandbox_id = invitation.sandbox_id
                 and work_order_id = invitation.work_order_id
                 and ended_at is null) as current_responsibilities
       from app.dispatch_invitations invitation
       where invitation.sandbox_id = $1 and invitation.id = $2`,
      [session.sandboxId, invited.invitation.id],
    );
    expect(facts.rows).toEqual([
      { invitation_status: "expired", current_responsibilities: "0" },
    ]);
  });

  it("邀请和接受均按幂等键重放，变更载荷会被拒绝", async () => {
    const session = await createSession();
    const created = await createSafetyWorkOrder(session);
    await switchIdentity(session, "dispatch");
    const candidatesResponse = await fetch(
      `${apiServer.baseUrl}/api/dispatch/work-orders/${created.workOrder.id}/candidates`,
      { headers: { cookie: session.cookie } },
    );
    const candidates = await candidatesResponse.json();
    const chenChuan = candidates.candidates.find(
      (candidate: { displayName: string }) => candidate.displayName === "陈川",
    );
    const invitationKey = randomUUID();
    const inviteBody = {
      idempotencyKey: invitationKey,
      expectedVersion: candidates.workOrder.stateVersion,
      candidateId: chenChuan.id,
    };
    const createdInvitationResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${created.workOrder.id}/invitations`,
      inviteBody,
    );
    expect(createdInvitationResponse.status).toBe(201);
    const createdInvitation = await createdInvitationResponse.json();

    const replayInvitationResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${created.workOrder.id}/invitations`,
      inviteBody,
    );
    expect(replayInvitationResponse.status).toBe(200);
    await expect(replayInvitationResponse.json()).resolves.toMatchObject({
      replayed: true,
      invitation: { id: createdInvitation.invitation.id, status: "active" },
    });

    const mismatchedInvitationResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${created.workOrder.id}/invitations`,
      { ...inviteBody, expectedVersion: inviteBody.expectedVersion + 1 },
    );
    expect(mismatchedInvitationResponse.status).toBe(409);
    await expect(mismatchedInvitationResponse.json()).resolves.toMatchObject({
      error: "idempotency_payload_mismatch",
    });

    await switchIdentity(session, "engineer");
    const acceptanceKey = randomUUID();
    const acceptanceBody = {
      idempotencyKey: acceptanceKey,
      expectedVersion: createdInvitation.invitation.stateVersion,
    };
    const acceptedResponse = await jsonCommand(
      session,
      `/api/engineer/dispatch-invitations/${createdInvitation.invitation.id}/accept`,
      acceptanceBody,
    );
    expect(acceptedResponse.status).toBe(200);
    const accepted = await acceptedResponse.json();
    const replayAcceptedResponse = await jsonCommand(
      session,
      `/api/engineer/dispatch-invitations/${createdInvitation.invitation.id}/accept`,
      acceptanceBody,
    );
    expect(replayAcceptedResponse.status).toBe(200);
    await expect(replayAcceptedResponse.json()).resolves.toMatchObject({
      replayed: true,
      currentResponsibility: { id: accepted.currentResponsibility.id },
    });
  });

  it("只有职责所需身份可见或操作邀请，主管不能绕过安全资格", async () => {
    const session = await createSession();
    const created = await createSafetyWorkOrder(session);
    await switchIdentity(session, "dispatch");
    const candidatesResponse = await fetch(
      `${apiServer.baseUrl}/api/dispatch/work-orders/${created.workOrder.id}/candidates`,
      { headers: { cookie: session.cookie } },
    );
    const candidates = await candidatesResponse.json();
    const chenChuan = candidates.candidates.find(
      (candidate: { displayName: string }) => candidate.displayName === "陈川",
    );
    const invitationResponse = await jsonCommand(
      session,
      `/api/dispatch/work-orders/${created.workOrder.id}/invitations`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: candidates.workOrder.stateVersion,
        candidateId: chenChuan.id,
      },
    );
    const invitation = await invitationResponse.json();

    const dispatchInbox = await fetch(
      `${apiServer.baseUrl}/api/engineer/dispatch-invitations`,
      { headers: { cookie: session.cookie } },
    );
    expect(dispatchInbox.status).toBe(403);
    const dispatchAccept = await jsonCommand(
      session,
      `/api/engineer/dispatch-invitations/${invitation.invitation.id}/accept`,
      {
        idempotencyKey: randomUUID(),
        expectedVersion: invitation.invitation.stateVersion,
      },
    );
    expect(dispatchAccept.status).toBe(403);

    await switchIdentity(session, "supervisor");
    const supervisorCandidates = await fetch(
      `${apiServer.baseUrl}/api/dispatch/work-orders/${created.workOrder.id}/candidates`,
      { headers: { cookie: session.cookie } },
    );
    expect(supervisorCandidates.status).toBe(403);

    await switchIdentity(session, "customer_admin");
    const customerDetailResponse = await fetch(
      `${apiServer.baseUrl}/api/service-requests/${created.request.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(customerDetailResponse.status).toBe(200);
    const customerDetail = await customerDetailResponse.json();
    expect(customerDetail).not.toHaveProperty("invitations");
    expect(customerDetail.workOrder).toMatchObject({
      id: created.workOrder.id,
      currentResponsibility: null,
    });
  });
});
