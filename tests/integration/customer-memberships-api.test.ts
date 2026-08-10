import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createSandboxApi } from "@/src/server/sandbox/api";
import { startApiServer, type ApiServer } from "@/tests/support/api-server";
import {
  startPostgresFixture,
  type PostgresFixture,
} from "@/tests/support/postgres-fixture";

type CreatedSandbox = {
  cookie: string;
  payload: {
    sandboxId: string;
    csrfToken: string;
    identityRevision: number;
  };
};

describe("客户门户邀请与成员关系 HTTP 接口", () => {
  let fixture: PostgresFixture;
  let apiServer: ApiServer;
  const deliveredTokens = new Map<string, string>();

  beforeAll(async () => {
    fixture = await startPostgresFixture();
    apiServer = await startApiServer(
      createSandboxApi({
        sandboxStore: fixture.sandboxStore,
        sessionSecret: "test-session-secret-with-at-least-32-chars",
        deliverPortalInvitation: ({ invitation, token }) => {
          deliveredTokens.set(invitation.id, token);
        },
        portalInvitationRateLimit: {
          maxRequests: 4,
          windowMs: 60_000,
        },
      }).fetch,
    );
  });

  afterAll(async () => {
    await apiServer?.stop();
    await fixture?.stop();
  });

  async function createSandbox(mode: "full" | "quick" = "full") {
    const response = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: apiServer.baseUrl,
      },
      body: JSON.stringify({ mode, requestId: randomUUID() }),
    });
    expect(response.status).toBe(201);
    return {
      cookie: response.headers.get("set-cookie")?.split(";", 1)[0] ?? "",
      payload: await response.json(),
    } as CreatedSandbox;
  }

  async function switchIdentity(
    sandbox: CreatedSandbox,
    identityKey: string,
    identityRevision = sandbox.payload.identityRevision,
  ) {
    const response = await fetch(`${apiServer.baseUrl}/api/identities/switch`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: sandbox.cookie,
        origin: apiServer.baseUrl,
        "x-weilu-csrf-token": sandbox.payload.csrfToken,
      },
      body: JSON.stringify({ identityKey, identityRevision }),
    });
    expect(response.status).toBe(200);
    return response.json() as Promise<{ identityRevision: number }>;
  }

  it("销售为尚无管理员的已转化客户创建首位管理员邀请且重试不产生第二个令牌", async () => {
    const sandbox = await createSandbox();
    const idempotencyKey = randomUUID();
    const submit = (inviteeEmail = "meng.ran@example.invalid") =>
      fetch(
        `${apiServer.baseUrl}/api/customers/hidden-customer/portal-invitations`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: sandbox.cookie,
            origin: apiServer.baseUrl,
            "x-weilu-csrf-token": sandbox.payload.csrfToken,
          },
          body: JSON.stringify({
            identityRevision: sandbox.payload.identityRevision,
            idempotencyKey,
            inviteeName: "孟冉",
            inviteeEmail,
          }),
        },
      );

    const firstResponse = await submit();
    expect(firstResponse.status).toBe(201);
    const first = await firstResponse.json();
    expect(first).toMatchObject({
      replayed: false,
      invitation: {
        customerKey: "hidden-customer",
        inviteeName: "孟冉",
        inviteeEmail: "meng.ran@example.invalid",
        membershipRole: "customer_admin",
        invitationKind: "initial_admin",
        status: "pending",
        version: 1,
        tokenVisible: false,
      },
    });
    expect(JSON.stringify(first)).not.toMatch(/acceptanceToken|tokenHash/i);
    expect(
      new Date(first.invitation.expiresAt).getTime() -
        new Date(first.invitation.createdAt).getTime(),
    ).toBe(24 * 60 * 60 * 1000);

    const retryResponse = await submit();
    expect(retryResponse.status).toBe(200);
    await expect(retryResponse.json()).resolves.toMatchObject({
      replayed: true,
      invitation: { id: first.invitation.id, status: "pending" },
    });

    const mismatchedResponse = await submit("other@example.invalid");
    expect(mismatchedResponse.status).toBe(409);
    await expect(mismatchedResponse.json()).resolves.toMatchObject({
      error: "idempotency_payload_mismatch",
    });

    const persisted = await fixture.adminPool.query(
      `select
         invitation.status,
         invitation.token_hash,
         invitation.invitation_kind,
         invitation.membership_role,
         (select count(*)::integer
          from app.customer_portal_audit_events audit
          where audit.sandbox_id = invitation.sandbox_id
            and audit.object_id = invitation.id) as audit_count
       from app.customer_portal_invitations invitation
       where invitation.sandbox_id = $1
         and invitation.customer_key = 'hidden-customer'`,
      [sandbox.payload.sandboxId],
    );
    expect(persisted.rows).toEqual([
      {
        status: "pending",
        token_hash: expect.stringMatching(/^[0-9a-f]{64}$/),
        invitation_kind: "initial_admin",
        membership_role: "customer_admin",
        audit_count: 1,
      },
    ]);
    expect(JSON.stringify(persisted.rows)).not.toContain(
      "meng.ran@example.invalid",
    );
  });

  it("受邀人只能用匹配客户的一次性令牌接受邀请且响应丢失后可安全重试", async () => {
    const sandbox = await createSandbox();
    const invitationResponse = await fetch(
      `${apiServer.baseUrl}/api/customers/hidden-customer/portal-invitations`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: sandbox.cookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": sandbox.payload.csrfToken,
        },
        body: JSON.stringify({
          identityRevision: sandbox.payload.identityRevision,
          idempotencyKey: randomUUID(),
          inviteeName: "孟冉",
          inviteeEmail: "meng.ran@example.invalid",
        }),
      },
    );
    expect(invitationResponse.status).toBe(201);
    const invitationResult = await invitationResponse.json();
    const token = deliveredTokens.get(invitationResult.invitation.id);
    expect(token).toMatch(/^[A-Za-z0-9_-]{40,}$/);

    const idempotencyKey = randomUUID();
    const accept = (customerKey: string, commandKey = idempotencyKey) =>
      fetch(`${apiServer.baseUrl}/api/portal-invitations/accept`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: apiServer.baseUrl,
        },
        body: JSON.stringify({
          sandboxId: sandbox.payload.sandboxId,
          customerKey,
          token,
          idempotencyKey: commandKey,
        }),
      });

    const crossCustomerResponse = await accept("qingcheng-yunqili");
    expect(crossCustomerResponse.status).toBe(404);
    await expect(crossCustomerResponse.json()).resolves.toMatchObject({
      error: "invitation_not_found",
    });

    const firstResponse = await accept("hidden-customer");
    expect(firstResponse.status).toBe(201);
    const first = await firstResponse.json();
    expect(first).toMatchObject({
      replayed: false,
      invitation: {
        id: invitationResult.invitation.id,
        status: "accepted",
      },
      membership: {
        customerKey: "hidden-customer",
        displayName: "孟冉",
        email: "meng.ran@example.invalid",
        membershipRole: "customer_admin",
        status: "active",
        version: 1,
      },
    });

    const retryResponse = await accept("hidden-customer");
    expect(retryResponse.status).toBe(200);
    await expect(retryResponse.json()).resolves.toMatchObject({
      replayed: true,
      invitation: { id: invitationResult.invitation.id, status: "accepted" },
      membership: { id: first.membership.id },
    });

    const reusedResponse = await accept("hidden-customer", randomUUID());
    expect(reusedResponse.status).toBe(409);
    await expect(reusedResponse.json()).resolves.toMatchObject({
      error: "invitation_already_accepted",
    });

    const limitedResponse = await accept("hidden-customer", randomUUID());
    expect(limitedResponse.status).toBe(429);
    expect(limitedResponse.headers.get("retry-after")).toBe("60");
    await expect(limitedResponse.json()).resolves.toMatchObject({
      error: "write_rate_limited",
      retryAfterSeconds: 60,
    });

    const facts = await fixture.adminPool.query(
      `select
         invitation.status,
         count(distinct membership.id)::integer as membership_count,
         count(distinct timeline.id)::integer as timeline_count,
         count(distinct audit.id)::integer as audit_count
       from app.customer_portal_invitations invitation
       join app.customer_portal_users portal_user
         on portal_user.sandbox_id = invitation.sandbox_id
        and lower(portal_user.email) = lower(invitation.invitee_email)
       join app.customer_portal_memberships membership
         on membership.sandbox_id = portal_user.sandbox_id
        and membership.portal_user_id = portal_user.id
       left join app.customer_portal_timeline_events timeline
         on timeline.sandbox_id = invitation.sandbox_id
        and timeline.object_id in (invitation.id, membership.id)
       left join app.customer_portal_audit_events audit
         on audit.sandbox_id = invitation.sandbox_id
        and audit.object_id in (invitation.id, membership.id)
       where invitation.sandbox_id = $1
         and invitation.id = $2
       group by invitation.status`,
      [sandbox.payload.sandboxId, invitationResult.invitation.id],
    );
    expect(facts.rows).toEqual([
      {
        status: "accepted",
        membership_count: 1,
        timeline_count: 2,
        audit_count: 2,
      },
    ]);
  });

  it("客户管理员可以邀请操作员并撤销待接受邀请，过期令牌会原子转为已过期", async () => {
    const sandbox = await createSandbox("quick");
    const createInvitation = async (name: string, email: string) => {
      const response = await fetch(
        `${apiServer.baseUrl}/api/customers/qingcheng-yunqili/portal-invitations`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: sandbox.cookie,
            origin: apiServer.baseUrl,
            "x-weilu-csrf-token": sandbox.payload.csrfToken,
          },
          body: JSON.stringify({
            identityRevision: sandbox.payload.identityRevision,
            idempotencyKey: randomUUID(),
            inviteeName: name,
            inviteeEmail: email,
          }),
        },
      );
      expect(response.status).toBe(201);
      return response.json();
    };

    const revokedInvitation = await createInvitation(
      "余乔",
      "yu.qiao@example.invalid",
    );
    expect(revokedInvitation.invitation).toMatchObject({
      membershipRole: "customer_operator",
      invitationKind: "member",
      status: "pending",
    });
    const revokeKey = randomUUID();
    const revoke = () =>
      fetch(
        `${apiServer.baseUrl}/api/customers/qingcheng-yunqili/portal-invitations/${revokedInvitation.invitation.id}/commands/revoke`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: sandbox.cookie,
            origin: apiServer.baseUrl,
            "x-weilu-csrf-token": sandbox.payload.csrfToken,
          },
          body: JSON.stringify({
            identityRevision: sandbox.payload.identityRevision,
            expectedVersion: revokedInvitation.invitation.version,
            idempotencyKey: revokeKey,
          }),
        },
      );

    const revokeResponse = await revoke();
    expect(revokeResponse.status).toBe(200);
    await expect(revokeResponse.json()).resolves.toMatchObject({
      replayed: false,
      invitation: { status: "revoked", version: 2 },
    });
    const revokeRetry = await revoke();
    expect(revokeRetry.status).toBe(200);
    await expect(revokeRetry.json()).resolves.toMatchObject({
      replayed: true,
      invitation: { status: "revoked", version: 2 },
    });

    const revokedToken = deliveredTokens.get(revokedInvitation.invitation.id);
    const revokedAcceptResponse = await fetch(
      `${apiServer.baseUrl}/api/portal-invitations/accept`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: apiServer.baseUrl,
        },
        body: JSON.stringify({
          sandboxId: sandbox.payload.sandboxId,
          customerKey: "qingcheng-yunqili",
          token: revokedToken,
          idempotencyKey: randomUUID(),
        }),
      },
    );
    expect(revokedAcceptResponse.status).toBe(409);
    await expect(revokedAcceptResponse.json()).resolves.toMatchObject({
      error: "invitation_revoked",
    });

    const expiredInvitation = await createInvitation(
      "贺雨",
      "he.yu@example.invalid",
    );
    await fixture.adminPool.query(
      `update app.customer_portal_invitations
       set
         created_at = transaction_timestamp() - interval '25 hours',
         expires_at = transaction_timestamp() - interval '1 hour'
       where sandbox_id = $1 and id = $2`,
      [sandbox.payload.sandboxId, expiredInvitation.invitation.id],
    );
    const expiryJob = await fixture.cleanupPool.query(
      "select app.advance_due_customer_portal_invitations(transaction_timestamp()) as expired_count",
    );
    expect(expiryJob.rows).toEqual([{ expired_count: 1 }]);
    const reissuedResponse = await fetch(
      `${apiServer.baseUrl}/api/customers/qingcheng-yunqili/portal-invitations`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: sandbox.cookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": sandbox.payload.csrfToken,
        },
        body: JSON.stringify({
          identityRevision: sandbox.payload.identityRevision,
          idempotencyKey: randomUUID(),
          inviteeName: "贺雨",
          inviteeEmail: "he.yu@example.invalid",
        }),
      },
    );
    expect(reissuedResponse.status).toBe(201);
    const expiredToken = deliveredTokens.get(expiredInvitation.invitation.id);
    const expiredResponse = await fetch(
      `${apiServer.baseUrl}/api/portal-invitations/accept`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: apiServer.baseUrl,
        },
        body: JSON.stringify({
          sandboxId: sandbox.payload.sandboxId,
          customerKey: "qingcheng-yunqili",
          token: expiredToken,
          idempotencyKey: randomUUID(),
        }),
      },
    );
    expect(expiredResponse.status).toBe(410);
    await expect(expiredResponse.json()).resolves.toMatchObject({
      error: "invitation_expired",
    });
    const expiredState = await fixture.adminPool.query(
      `select status, version
       from app.customer_portal_invitations
       where sandbox_id = $1 and id = $2`,
      [sandbox.payload.sandboxId, expiredInvitation.invitation.id],
    );
    expect(expiredState.rows).toEqual([{ status: "expired", version: 2 }]);
    const expiryFacts = await fixture.adminPool.query(
      `select
         (select count(*)::integer
          from app.customer_portal_timeline_events
          where sandbox_id = $1
            and object_id = $2
            and event_key = 'portal-invitation-expired') as timeline_count,
         (select count(*)::integer
          from app.customer_portal_audit_events
          where sandbox_id = $1
            and object_id = $2
            and action_key = 'expire-portal-invitation'
            and outcome = 'allowed') as audit_count`,
      [sandbox.payload.sandboxId, expiredInvitation.invitation.id],
    );
    expect(expiryFacts.rows).toEqual([{ timeline_count: 1, audit_count: 1 }]);
  });

  it("主管带原因发起恢复邀请且不能看到令牌，并发停用两名管理员时保留最后一名", async () => {
    const sandbox = await createSandbox("quick");
    const supervisor = await switchIdentity(sandbox, "supervisor");
    const recoveryResponse = await fetch(
      `${apiServer.baseUrl}/api/customers/qingcheng-yunqili/portal-invitations`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: sandbox.cookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": sandbox.payload.csrfToken,
        },
        body: JSON.stringify({
          identityRevision: supervisor.identityRevision,
          idempotencyKey: randomUUID(),
          inviteeName: "苏晴",
          inviteeEmail: "su.qing@example.invalid",
          reason: "唯一客户管理员无法访问当前设备",
        }),
      },
    );
    expect(recoveryResponse.status).toBe(201);
    const recovery = await recoveryResponse.json();
    expect(recovery).toMatchObject({
      invitation: {
        invitationKind: "recovery",
        membershipRole: "customer_admin",
        reason: "唯一客户管理员无法访问当前设备",
        status: "pending",
        tokenVisible: false,
        invitedBy: { displayName: "许峥", role: "主管" },
      },
    });
    expect(JSON.stringify(recovery)).not.toMatch(/acceptanceToken|tokenHash/i);

    const token = deliveredTokens.get(recovery.invitation.id);
    expect(token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    const supervisorAcceptResponse = await fetch(
      `${apiServer.baseUrl}/api/portal-invitations/accept`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: sandbox.cookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": sandbox.payload.csrfToken,
        },
        body: JSON.stringify({
          sandboxId: sandbox.payload.sandboxId,
          customerKey: "qingcheng-yunqili",
          token,
          idempotencyKey: randomUUID(),
        }),
      },
    );
    expect(supervisorAcceptResponse.status).toBe(403);
    await expect(supervisorAcceptResponse.json()).resolves.toMatchObject({
      error: "action_forbidden",
    });
    const supervisorDenial = await fixture.adminPool.query(
      `select outcome, reason, safe_metadata ->> 'tokenVisible' as token_visible
       from app.customer_portal_audit_events
       where sandbox_id = $1
         and object_id = $2
         and identity_key = 'supervisor'
         and action_key = 'accept-portal-invitation'`,
      [sandbox.payload.sandboxId, recovery.invitation.id],
    );
    expect(supervisorDenial.rows).toEqual([
      {
        outcome: "denied",
        reason: "service_identity_cannot_accept_invitation",
        token_visible: "false",
      },
    ]);

    const acceptResponse = await fetch(
      `${apiServer.baseUrl}/api/portal-invitations/accept`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: apiServer.baseUrl,
        },
        body: JSON.stringify({
          sandboxId: sandbox.payload.sandboxId,
          customerKey: "qingcheng-yunqili",
          token,
          idempotencyKey: randomUUID(),
        }),
      },
    );
    expect(acceptResponse.status).toBe(201);

    const customerAdmin = await switchIdentity(
      sandbox,
      "customer_admin",
      supervisor.identityRevision,
    );
    const accessResponse = await fetch(
      `${apiServer.baseUrl}/api/customers/qingcheng-yunqili/portal-access`,
      { headers: { cookie: sandbox.cookie } },
    );
    expect(accessResponse.status).toBe(200);
    const access = await accessResponse.json();
    const administrators = access.members.filter(
      (membership: { membershipRole: string; status: string }) =>
        membership.membershipRole === "customer_admin" &&
        membership.status === "active",
    );
    expect(administrators).toHaveLength(2);
    expect(access.capabilities).toMatchObject({
      canInviteOperator: true,
      canDeactivateMember: true,
      lastAdministratorProtected: true,
    });

    const deactivate = (membership: { id: string; version: number }) =>
      fetch(
        `${apiServer.baseUrl}/api/customers/qingcheng-yunqili/portal-memberships/${membership.id}/commands/deactivate`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: sandbox.cookie,
            origin: apiServer.baseUrl,
            "x-weilu-csrf-token": sandbox.payload.csrfToken,
          },
          body: JSON.stringify({
            identityRevision: customerAdmin.identityRevision,
            expectedVersion: membership.version,
            idempotencyKey: randomUUID(),
            reason: "成员职责已经调整并完成交接",
          }),
        },
      );
    const results = await Promise.all(administrators.map(deactivate));
    expect(results.map((response) => response.status).sort()).toEqual([
      200, 409,
    ]);
    const denied = results.find((response) => response.status === 409);
    await expect(denied?.json()).resolves.toMatchObject({
      error: "last_administrator_required",
    });

    const activeAdministrators = await fixture.adminPool.query(
      `select count(*)::integer as count
       from app.customer_portal_memberships
       where sandbox_id = $1
         and customer_key = 'qingcheng-yunqili'
         and membership_role = 'customer_admin'
         and status = 'active'`,
      [sandbox.payload.sandboxId],
    );
    expect(activeAdministrators.rows).toEqual([{ count: 1 }]);
    const deniedLastAdministrator = await fixture.adminPool.query(
      `select count(*)::integer as count
       from app.customer_portal_audit_events
       where sandbox_id = $1
         and action_key = 'deactivate-portal-membership'
         and outcome = 'denied'
         and reason = 'last_administrator_required'`,
      [sandbox.payload.sandboxId],
    );
    expect(deniedLastAdministrator.rows).toEqual([{ count: 1 }]);
  });

  it("数据库拒绝同一门户用户加入第二个客户，重置后恢复成员演示事实", async () => {
    const sandbox = await createSandbox("quick");
    const portalUser = await fixture.adminPool.query(
      `select id
       from app.customer_portal_users
       where sandbox_id = $1
         and user_key = 'tang-wei'`,
      [sandbox.payload.sandboxId],
    );

    await expect(
      fixture.adminPool.query(
        `insert into app.customer_portal_memberships (
           sandbox_id, portal_user_id, customer_key, membership_role
         ) values ($1, $2, 'hidden-customer', 'customer_operator')`,
        [sandbox.payload.sandboxId, portalUser.rows[0].id],
      ),
    ).rejects.toMatchObject({
      constraint: "customer_portal_memberships_user_unique",
    });

    const resetResponse = await fetch(
      `${apiServer.baseUrl}/api/sandboxes/reset`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: sandbox.cookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": sandbox.payload.csrfToken,
        },
        body: JSON.stringify({
          requestId: randomUUID(),
          confirmation: "RESET",
        }),
      },
    );
    expect(resetResponse.status).toBe(200);
    const reset = await resetResponse.json();

    const seededFacts = await fixture.adminPool.query(
      `select
         (select count(*)::integer
          from app.customer_portal_memberships
          where sandbox_id = $1) as membership_count,
         (select count(*)::integer
          from app.customer_portal_invitations
          where sandbox_id = $1) as invitation_count`,
      [reset.sandboxId],
    );
    expect(seededFacts.rows).toEqual([
      { membership_count: 2, invitation_count: 3 },
    ]);
  });

  it("唐唯可以查看本客户并完成服务动作，但成员与商业确认的直接命令统一返回 403", async () => {
    const sandbox = await createSandbox("quick");
    const operator = await switchIdentity(sandbox, "customer_operator");

    const objectResponse = await fetch(`${apiServer.baseUrl}/api/objects`, {
      headers: { cookie: sandbox.cookie },
    });
    expect(objectResponse.status).toBe(200);
    const objectList = await objectResponse.json();
    expect(
      objectList.objects.map(
        (object: { objectType: string }) => object.objectType,
      ),
    ).toEqual(["installation_contract", "service_request", "work_order"]);
    const contract = objectList.objects.find(
      (object: { objectType: string }) =>
        object.objectType === "installation_contract",
    );
    const serviceRequest = objectList.objects.find(
      (object: { objectType: string }) =>
        object.objectType === "service_request",
    );
    const workOrder = objectList.objects.find(
      (object: { objectType: string }) => object.objectType === "work_order",
    );
    const submitObjectCommand = (
      object: { id: string; version: number },
      commandKey: string,
    ) =>
      fetch(
        `${apiServer.baseUrl}/api/objects/${object.id}/commands/${commandKey}`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: sandbox.cookie,
            origin: apiServer.baseUrl,
            "x-weilu-csrf-token": sandbox.payload.csrfToken,
          },
          body: JSON.stringify({
            identityRevision: operator.identityRevision,
            expectedVersion: object.version,
            idempotencyKey: randomUUID(),
          }),
        },
      );

    for (const commandKey of [
      "confirm-contract",
      "confirm-installation",
      "confirm-paid-repair",
    ]) {
      const denied = await submitObjectCommand(contract, commandKey);
      expect(denied.status).toBe(403);
      await expect(denied.json()).resolves.toMatchObject({
        error: "action_forbidden",
      });
    }

    const supplement = await submitObjectCommand(
      serviceRequest,
      "supplement-service-request",
    );
    expect(supplement.status).toBe(200);
    const acceptance = await submitObjectCommand(
      workOrder,
      "accept-service-result",
    );
    expect(acceptance.status).toBe(200);

    const accessResponse = await fetch(
      `${apiServer.baseUrl}/api/customers/qingcheng-yunqili/portal-access`,
      { headers: { cookie: sandbox.cookie } },
    );
    expect(accessResponse.status).toBe(403);
    await expect(accessResponse.json()).resolves.toMatchObject({
      error: "action_forbidden",
    });

    const forbiddenInvitation = await fetch(
      `${apiServer.baseUrl}/api/customers/qingcheng-yunqili/portal-invitations`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: sandbox.cookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": sandbox.payload.csrfToken,
        },
        body: JSON.stringify({
          identityRevision: operator.identityRevision,
          idempotencyKey: randomUUID(),
          inviteeName: "越权成员",
          inviteeEmail: "forbidden@example.invalid",
        }),
      },
    );
    expect(forbiddenInvitation.status).toBe(403);

    const tangMembership = await fixture.adminPool.query(
      `select membership.id, membership.version
       from app.customer_portal_memberships membership
       join app.customer_portal_users portal_user
         on portal_user.sandbox_id = membership.sandbox_id
        and portal_user.id = membership.portal_user_id
       where membership.sandbox_id = $1
         and portal_user.identity_key = 'customer_operator'`,
      [sandbox.payload.sandboxId],
    );
    const forbiddenDeactivate = await fetch(
      `${apiServer.baseUrl}/api/customers/qingcheng-yunqili/portal-memberships/${tangMembership.rows[0].id}/commands/deactivate`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: sandbox.cookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": sandbox.payload.csrfToken,
        },
        body: JSON.stringify({
          identityRevision: operator.identityRevision,
          expectedVersion: tangMembership.rows[0].version,
          idempotencyKey: randomUUID(),
          reason: "尝试越权停用成员关系",
        }),
      },
    );
    expect(forbiddenDeactivate.status).toBe(403);

    const portalDenials = await fixture.adminPool.query(
      `select action_key, outcome, reason
       from app.customer_portal_audit_events
       where sandbox_id = $1
         and identity_key = 'customer_operator'
       order by action_key`,
      [sandbox.payload.sandboxId],
    );
    expect(portalDenials.rows).toEqual([
      {
        action_key: "create-portal-invitation",
        outcome: "denied",
        reason: "portal_access_forbidden",
      },
      {
        action_key: "deactivate-portal-membership",
        outcome: "denied",
        reason: "portal_access_forbidden",
      },
    ]);
  });
});
