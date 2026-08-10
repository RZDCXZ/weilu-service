import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createSandboxApi } from "@/src/server/sandbox/api";
import { startApiServer, type ApiServer } from "@/tests/support/api-server";
import {
  startPostgresFixture,
  type PostgresFixture,
} from "@/tests/support/postgres-fixture";

describe("演示身份与对象授权 HTTP 接口", () => {
  let fixture: PostgresFixture;
  let apiServer: ApiServer;

  beforeAll(async () => {
    fixture = await startPostgresFixture();
    apiServer = await startApiServer(
      createSandboxApi({
        sandboxStore: fixture.sandboxStore,
        sessionSecret: "test-session-secret-with-at-least-32-chars",
      }).fetch,
    );
  });

  afterAll(async () => {
    await apiServer?.stop();
    await fixture?.stop();
  });

  it("从服务端获得八个固定身份及其职责、范围和切换落点", async () => {
    const response = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: apiServer.baseUrl,
      },
      body: JSON.stringify({ mode: "full", requestId: randomUUID() }),
    });

    expect(response.status).toBe(201);
    const created = await response.json();

    expect(created.currentIdentity).toMatchObject({
      identityKey: "sales",
      displayName: "林夏",
      role: "销售",
      scope: "商业与交付关系",
      landingScreen: "WL-SAL01",
    });
    expect(created.availableIdentities).toEqual([
      expect.objectContaining({
        identityKey: "sales",
        displayName: "林夏",
        role: "销售",
        responsibility: expect.any(String),
        scope: "商业与交付关系",
        landingScreen: "WL-SAL01",
      }),
      expect.objectContaining({
        identityKey: "dispatch",
        displayName: "罗宁",
        role: "调度",
        landingScreen: "WL-DSP01",
      }),
      expect.objectContaining({
        identityKey: "engineer",
        displayName: "陈川",
        role: "工程师",
        landingScreen: "WL-ENG01",
      }),
      expect.objectContaining({
        identityKey: "warehouse",
        displayName: "何平",
        role: "仓库人员",
        landingScreen: "WL-WHS01",
      }),
      expect.objectContaining({
        identityKey: "supervisor",
        displayName: "许峥",
        role: "主管",
        landingScreen: "WL-SUP01",
      }),
      expect.objectContaining({
        identityKey: "customer_admin",
        displayName: "周岚",
        role: "客户管理员",
        landingScreen: "WL-CUS01",
      }),
      expect.objectContaining({
        identityKey: "customer_operator",
        displayName: "唐唯",
        role: "客户操作员",
        landingScreen: "WL-CUS01",
      }),
      expect.objectContaining({
        identityKey: "reviewer",
        displayName: "顾言",
        role: "独立复核主管",
        landingScreen: "WL-SUP05",
      }),
    ]);
  });

  it("使用服务端签发的 CSRF 令牌切换身份并递增会话版本", async () => {
    const createResponse = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: apiServer.baseUrl,
      },
      body: JSON.stringify({ mode: "full", requestId: randomUUID() }),
    });
    const sessionCookie =
      createResponse.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
    const created = await createResponse.json();

    const switchResponse = await fetch(
      `${apiServer.baseUrl}/api/identities/switch`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: sessionCookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": created.csrfToken,
        },
        body: JSON.stringify({
          identityKey: "customer_operator",
          identityRevision: created.identityRevision,
        }),
      },
    );

    expect(switchResponse.status).toBe(200);
    expect(switchResponse.headers.get("cache-control")).toContain("no-store");
    await expect(switchResponse.json()).resolves.toMatchObject({
      identityRevision: 2,
      currentIdentity: {
        identityKey: "customer_operator",
        displayName: "唐唯",
        role: "客户操作员",
        scope: "青城云栖里民宿 · 操作范围",
        landingScreen: "WL-CUS01",
      },
    });

    const currentResponse = await fetch(
      `${apiServer.baseUrl}/api/sandboxes/current`,
      { headers: { cookie: sessionCookie } },
    );
    expect(currentResponse.status).toBe(200);
    await expect(currentResponse.json()).resolves.toMatchObject({
      identityRevision: 2,
      currentIdentity: { identityKey: "customer_operator" },
    });
  });

  it("缺少服务端签发的 CSRF 令牌时拒绝身份切换和对象命令", async () => {
    const createResponse = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: apiServer.baseUrl,
      },
      body: JSON.stringify({ mode: "quick", requestId: randomUUID() }),
    });
    const sessionCookie =
      createResponse.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
    const created = await createResponse.json();

    const switchResponse = await fetch(
      `${apiServer.baseUrl}/api/identities/switch`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: sessionCookie,
          origin: apiServer.baseUrl,
        },
        body: JSON.stringify({
          identityKey: "customer_operator",
          identityRevision: created.identityRevision,
        }),
      },
    );
    expect(switchResponse.status).toBe(403);
    await expect(switchResponse.json()).resolves.toMatchObject({
      error: "csrf_validation_failed",
    });

    const listResponse = await fetch(`${apiServer.baseUrl}/api/objects`, {
      headers: { cookie: sessionCookie },
    });
    const list = await listResponse.json();
    const contract = list.objects.find(
      (object: { objectType: string }) =>
        object.objectType === "installation_contract",
    );
    const commandResponse = await fetch(
      `${apiServer.baseUrl}/api/objects/${contract.id}/commands/confirm-contract`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: sessionCookie,
          origin: apiServer.baseUrl,
        },
        body: JSON.stringify({
          expectedVersion: contract.version,
          identityRevision: created.identityRevision,
          idempotencyKey: randomUUID(),
        }),
      },
    );
    expect(commandResponse.status).toBe(403);
    await expect(commandResponse.json()).resolves.toMatchObject({
      error: "csrf_validation_failed",
    });
  });

  it("对象列表从当前客户成员关系推导范围且忽略伪造客户查询", async () => {
    const createResponse = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: apiServer.baseUrl,
      },
      body: JSON.stringify({ mode: "quick", requestId: randomUUID() }),
    });
    const sessionCookie =
      createResponse.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
    const created = await createResponse.json();

    const listResponse = await fetch(
      `${apiServer.baseUrl}/api/objects?customerId=forged-customer`,
      { headers: { cookie: sessionCookie } },
    );

    expect(listResponse.status).toBe(200);
    const payload = await listResponse.json();
    expect(payload.identity).toMatchObject({
      identityKey: "customer_admin",
      displayName: "周岚",
      identityRevision: created.identityRevision,
    });
    expect(
      payload.objects.map((object: { objectKey: string }) => object.objectKey),
    ).toEqual([
      created.seed.referenceNumbers.installationContract,
      created.seed.referenceNumbers.serviceRequest,
      created.seed.referenceNumbers.workOrder,
    ]);
    expect(
      payload.objects.every(
        (object: { customerName: string }) =>
          object.customerName === "青城云栖里民宿",
      ),
    ).toBe(true);

    await expect(
      fixture.adminPool.query(
        `insert into app.demo_customer_memberships (
           sandbox_id, identity_key, customer_key, membership_role
         ) values ($1, 'customer_admin', 'hidden-customer', 'customer_admin')`,
        [created.sandboxId],
      ),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("详情对可见对象返回 200，对不可见对象与跨沙箱对象统一返回 404", async () => {
    const createSandbox = async () => {
      const response = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: apiServer.baseUrl,
        },
        body: JSON.stringify({ mode: "quick", requestId: randomUUID() }),
      });
      return {
        cookie: response.headers.get("set-cookie")?.split(";", 1)[0] ?? "",
        payload: await response.json(),
      };
    };

    const own = await createSandbox();
    const other = await createSandbox();
    const ownListResponse = await fetch(`${apiServer.baseUrl}/api/objects`, {
      headers: { cookie: own.cookie },
    });
    const ownList = await ownListResponse.json();
    const visibleObjectId = ownList.objects[0].id as string;
    const crossSandboxObjectId = randomUUID();
    await fixture.adminPool.query(
      `insert into app.demo_authorization_objects (
        sandbox_id,
        id,
        object_key,
        object_type,
        title,
        customer_key,
        assigned_identity_key,
        proposed_by_identity_key,
        customer_visible,
        sort_order
      ) values ($1, $2, $3, 'installation_contract', '另一沙箱唯一合成合同',
        'qingcheng-yunqili', 'sales', null, true, 99)`,
      [
        other.payload.sandboxId,
        crossSandboxObjectId,
        `ICV-CROSS-${crossSandboxObjectId}`,
      ],
    );
    const hiddenObject = await fixture.adminPool.query(
      `select id
       from app.demo_authorization_objects
       where sandbox_id = $1 and object_key = 'SR-HIDDEN-001'`,
      [own.payload.sandboxId],
    );

    const visibleResponse = await fetch(
      `${apiServer.baseUrl}/api/objects/${visibleObjectId}`,
      { headers: { cookie: own.cookie } },
    );
    expect(visibleResponse.status).toBe(200);
    await expect(visibleResponse.json()).resolves.toMatchObject({
      object: {
        id: visibleObjectId,
        objectKey: own.payload.seed.referenceNumbers.installationContract,
      },
    });

    const visibleOnlyInOtherSandbox = await fetch(
      `${apiServer.baseUrl}/api/objects/${crossSandboxObjectId}`,
      { headers: { cookie: other.cookie } },
    );
    expect(visibleOnlyInOtherSandbox.status).toBe(200);

    for (const hiddenId of [
      hiddenObject.rows[0].id as string,
      crossSandboxObjectId,
    ]) {
      const hiddenResponse = await fetch(
        `${apiServer.baseUrl}/api/objects/${hiddenId}`,
        { headers: { cookie: own.cookie } },
      );
      expect(hiddenResponse.status).toBe(404);
      await expect(hiddenResponse.json()).resolves.toMatchObject({
        error: "object_not_found",
        message: "对象不存在或不在当前身份可见范围内",
      });
    }
  });

  it("命令只使用当前服务端身份并以版本和幂等键提交", async () => {
    const createResponse = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: apiServer.baseUrl,
      },
      body: JSON.stringify({ mode: "quick", requestId: randomUUID() }),
    });
    const sessionCookie =
      createResponse.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
    const created = await createResponse.json();
    const listResponse = await fetch(`${apiServer.baseUrl}/api/objects`, {
      headers: { cookie: sessionCookie },
    });
    const list = await listResponse.json();
    const contract = list.objects.find(
      (object: { objectType: string }) =>
        object.objectType === "installation_contract",
    );
    const idempotencyKey = randomUUID();
    const submit = (body: Record<string, unknown>) =>
      fetch(
        `${apiServer.baseUrl}/api/objects/${contract.id}/commands/confirm-contract`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: sessionCookie,
            origin: apiServer.baseUrl,
            "x-weilu-csrf-token": created.csrfToken,
          },
          body: JSON.stringify(body),
        },
      );

    const commandBody = {
      expectedVersion: contract.version,
      identityRevision: created.identityRevision,
      idempotencyKey,
    };
    const firstResponse = await submit(commandBody);
    expect(firstResponse.status).toBe(200);
    await expect(firstResponse.json()).resolves.toMatchObject({
      replayed: false,
      object: {
        id: contract.id,
        objectKey: created.seed.referenceNumbers.installationContract,
        version: 2,
      },
    });

    const retryResponse = await submit(commandBody);
    expect(retryResponse.status).toBe(200);
    await expect(retryResponse.json()).resolves.toMatchObject({
      replayed: true,
      object: { id: contract.id, version: 2 },
    });

    const committedFacts = await fixture.adminPool.query(
      `select
         object.status_key,
         (select count(*)::integer
          from app.demo_business_timeline_events event
          where event.sandbox_id = object.sandbox_id
            and event.object_id = object.id) as timeline_count,
         (select count(*)::integer
          from app.demo_internal_audit_events audit
          where audit.sandbox_id = object.sandbox_id
            and audit.object_id = object.id
            and audit.outcome = 'allowed') as audit_count
       from app.demo_authorization_objects object
       where object.sandbox_id = $1 and object.id = $2`,
      [created.sandboxId, contract.id],
    );
    expect(committedFacts.rows).toEqual([
      {
        status_key: "contract_confirmed",
        timeline_count: 1,
        audit_count: 1,
      },
    ]);

    const forgedResponse = await submit({
      ...commandBody,
      idempotencyKey: randomUUID(),
      role: "supervisor",
      customerId: "hidden-customer",
    });
    expect(forgedResponse.status).toBe(422);
    await expect(forgedResponse.json()).resolves.toMatchObject({
      error: "invalid_request",
    });
  });

  it("按可配置窗口限制当前会话的写入频率", async () => {
    const limitedServer = await startApiServer(
      createSandboxApi({
        sandboxStore: fixture.sandboxStore,
        sessionSecret: "test-session-secret-with-at-least-32-chars",
        writeRateLimit: { maxRequests: 1, windowMs: 60_000 },
      }).fetch,
    );

    try {
      const createResponse = await fetch(
        `${limitedServer.baseUrl}/api/sandboxes`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: limitedServer.baseUrl,
          },
          body: JSON.stringify({ mode: "full", requestId: randomUUID() }),
        },
      );
      const sessionCookie =
        createResponse.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
      const created = await createResponse.json();
      const switchIdentity = (identityKey: string, identityRevision: number) =>
        fetch(`${limitedServer.baseUrl}/api/identities/switch`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: sessionCookie,
            origin: limitedServer.baseUrl,
            "x-weilu-csrf-token": created.csrfToken,
          },
          body: JSON.stringify({ identityKey, identityRevision }),
        });

      const firstResponse = await switchIdentity(
        "dispatch",
        created.identityRevision,
      );
      expect(firstResponse.status).toBe(200);
      const first = await firstResponse.json();

      const limitedResponse = await switchIdentity(
        "engineer",
        first.identityRevision,
      );
      expect(limitedResponse.status).toBe(429);
      expect(
        Number(limitedResponse.headers.get("retry-after")),
      ).toBeGreaterThan(0);
      await expect(limitedResponse.json()).resolves.toMatchObject({
        error: "write_rate_limited",
        retryAfterSeconds: expect.any(Number),
        correlationId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      });
    } finally {
      await limitedServer.stop();
    }
  });

  it("可见对象上的无权动作返回 403，并以脱敏字段审计职责分离", async () => {
    const createResponse = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: apiServer.baseUrl,
      },
      body: JSON.stringify({ mode: "quick", requestId: randomUUID() }),
    });
    const sessionCookie =
      createResponse.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
    const created = await createResponse.json();
    const switchResponse = await fetch(
      `${apiServer.baseUrl}/api/identities/switch`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: sessionCookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": created.csrfToken,
        },
        body: JSON.stringify({
          identityKey: "customer_operator",
          identityRevision: created.identityRevision,
        }),
      },
    );
    const switched = await switchResponse.json();
    const listResponse = await fetch(`${apiServer.baseUrl}/api/objects`, {
      headers: { cookie: sessionCookie },
    });
    const list = await listResponse.json();
    const contract = list.objects.find(
      (object: { objectType: string }) =>
        object.objectType === "installation_contract",
    );

    const deniedResponse = await fetch(
      `${apiServer.baseUrl}/api/objects/${contract.id}/commands/confirm-contract`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: sessionCookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": created.csrfToken,
        },
        body: JSON.stringify({
          expectedVersion: contract.version,
          identityRevision: switched.identityRevision,
          idempotencyKey: randomUUID(),
        }),
      },
    );

    expect(deniedResponse.status).toBe(403);
    await expect(deniedResponse.json()).resolves.toMatchObject({
      error: "action_forbidden",
    });

    const audit = await fixture.adminPool.query(
      `select identity_key, role_snapshot, action_key, outcome, reason_code, safe_metadata
       from app.demo_internal_audit_events
       where sandbox_id = $1 and object_id = $2`,
      [created.sandboxId, contract.id],
    );
    expect(audit.rows).toEqual([
      {
        identity_key: "customer_operator",
        role_snapshot: "客户操作员",
        action_key: "confirm-contract",
        outcome: "denied",
        reason_code: "customer_admin_required",
        safe_metadata: { identityRevision: switched.identityRevision },
      },
    ]);
    expect(JSON.stringify(audit.rows)).not.toMatch(
      /cookie|token|attachment|contact|phone|email/i,
    );
  });

  it("许峥与顾言在质保判定和独立复核上保持职责分离", async () => {
    const createResponse = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: apiServer.baseUrl,
      },
      body: JSON.stringify({ mode: "full", requestId: randomUUID() }),
    });
    const sessionCookie =
      createResponse.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
    const created = await createResponse.json();
    const seededReview = await fixture.adminPool.query(
      `select proposed_by_identity_key
       from app.demo_authorization_objects
       where sandbox_id = $1 and object_type = 'warranty_review'`,
      [created.sandboxId],
    );
    expect(seededReview.rows).toEqual([
      { proposed_by_identity_key: "engineer" },
    ]);
    const switchIdentity = async (
      identityKey: string,
      identityRevision: number,
    ) => {
      const response = await fetch(
        `${apiServer.baseUrl}/api/identities/switch`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: sessionCookie,
            origin: apiServer.baseUrl,
            "x-weilu-csrf-token": created.csrfToken,
          },
          body: JSON.stringify({ identityKey, identityRevision }),
        },
      );
      expect(response.status).toBe(200);
      return response.json();
    };
    const readReview = async () => {
      const response = await fetch(`${apiServer.baseUrl}/api/objects`, {
        headers: { cookie: sessionCookie },
      });
      const list = await response.json();
      return list.objects.find(
        (object: { objectType: string }) =>
          object.objectType === "warranty_review",
      );
    };
    const submit = (
      object: { id: string; version: number },
      commandKey: string,
      identityRevision: number,
    ) =>
      fetch(
        `${apiServer.baseUrl}/api/objects/${object.id}/commands/${commandKey}`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: sessionCookie,
            origin: apiServer.baseUrl,
            "x-weilu-csrf-token": created.csrfToken,
          },
          body: JSON.stringify({
            expectedVersion: object.version,
            identityRevision,
            idempotencyKey: randomUUID(),
          }),
        },
      );

    const supervisor = await switchIdentity(
      "supervisor",
      created.identityRevision,
    );
    const reviewForSupervisor = await readReview();
    expect(
      (
        await submit(
          reviewForSupervisor,
          "review-warranty",
          supervisor.identityRevision,
        )
      ).status,
    ).toBe(403);
    const decisionResponse = await submit(
      reviewForSupervisor,
      "decide-warranty",
      supervisor.identityRevision,
    );
    expect(decisionResponse.status).toBe(200);
    const decision = await decisionResponse.json();

    const reviewer = await switchIdentity(
      "reviewer",
      supervisor.identityRevision,
    );
    const reviewerListResponse = await fetch(
      `${apiServer.baseUrl}/api/objects`,
      { headers: { cookie: sessionCookie } },
    );
    const reviewerList = await reviewerListResponse.json();
    expect(reviewerList.identity).toMatchObject({
      identityKey: "reviewer",
      identityRevision: reviewer.identityRevision,
    });
    expect(
      reviewerList.objects.map(
        (object: { objectType: string }) => object.objectType,
      ),
    ).toEqual(["warranty_review"]);
    const reviewForReviewer = reviewerList.objects[0];
    expect(reviewForReviewer.version).toBe(decision.object.version);
    expect(
      (
        await submit(
          reviewForReviewer,
          "decide-warranty",
          reviewer.identityRevision,
        )
      ).status,
    ).toBe(403);
    const reviewResponse = await submit(
      reviewForReviewer,
      "review-warranty",
      reviewer.identityRevision,
    );
    expect(reviewResponse.status).toBe(200);
  });

  it("伪造角色字段被拒绝，旧标签页写入因身份版本过期而停止", async () => {
    const createResponse = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: apiServer.baseUrl,
      },
      body: JSON.stringify({ mode: "quick", requestId: randomUUID() }),
    });
    const sessionCookie =
      createResponse.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
    const created = await createResponse.json();

    const forgedSwitch = await fetch(
      `${apiServer.baseUrl}/api/identities/switch`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: sessionCookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": created.csrfToken,
        },
        body: JSON.stringify({
          identityKey: "customer_operator",
          identityRevision: created.identityRevision,
          role: "supervisor",
          customerId: "hidden-customer",
        }),
      },
    );
    expect(forgedSwitch.status).toBe(422);

    const listResponse = await fetch(`${apiServer.baseUrl}/api/objects`, {
      headers: { cookie: sessionCookie },
    });
    const list = await listResponse.json();
    const contract = list.objects.find(
      (object: { objectType: string }) =>
        object.objectType === "installation_contract",
    );
    const validSwitch = await fetch(
      `${apiServer.baseUrl}/api/identities/switch`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: sessionCookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": created.csrfToken,
        },
        body: JSON.stringify({
          identityKey: "customer_operator",
          identityRevision: created.identityRevision,
        }),
      },
    );
    expect(validSwitch.status).toBe(200);

    const staleCommand = await fetch(
      `${apiServer.baseUrl}/api/objects/${contract.id}/commands/confirm-contract`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: sessionCookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": created.csrfToken,
        },
        body: JSON.stringify({
          expectedVersion: contract.version,
          identityRevision: created.identityRevision,
          idempotencyKey: randomUUID(),
        }),
      },
    );
    expect(staleCommand.status).toBe(409);
    await expect(staleCommand.json()).resolves.toMatchObject({
      error: "identity_changed",
    });
  });

  it("主管不能越过客户意愿、安全资格、库存、证据或 SLA 不变量", async () => {
    const createResponse = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: apiServer.baseUrl,
      },
      body: JSON.stringify({ mode: "full", requestId: randomUUID() }),
    });
    const sessionCookie =
      createResponse.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
    const created = await createResponse.json();
    const switchResponse = await fetch(
      `${apiServer.baseUrl}/api/identities/switch`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: sessionCookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": created.csrfToken,
        },
        body: JSON.stringify({
          identityKey: "supervisor",
          identityRevision: created.identityRevision,
        }),
      },
    );
    const supervisor = await switchResponse.json();
    const listResponse = await fetch(`${apiServer.baseUrl}/api/objects`, {
      headers: { cookie: sessionCookie },
    });
    const list = await listResponse.json();
    const objectsByType = Object.fromEntries(
      list.objects
        .filter(
          (object: { objectKey: string }) =>
            !object.objectKey.includes("HIDDEN"),
        )
        .map((object: { objectType: string }) => [object.objectType, object]),
    ) as Record<string, { id: string; version: number }>;
    const denials = [
      ["installation_contract", "confirm-contract"],
      ["work_order", "waive-safety-qualification"],
      ["parts_request", "set-inventory"],
      ["work_order", "overwrite-evidence"],
      ["service_request", "rewrite-sla"],
    ] as const;

    for (const [objectType, commandKey] of denials) {
      const object = objectsByType[objectType];
      const response = await fetch(
        `${apiServer.baseUrl}/api/objects/${object.id}/commands/${commandKey}`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: sessionCookie,
            origin: apiServer.baseUrl,
            "x-weilu-csrf-token": created.csrfToken,
          },
          body: JSON.stringify({
            expectedVersion: object.version,
            identityRevision: supervisor.identityRevision,
            idempotencyKey: randomUUID(),
          }),
        },
      );
      expect(response.status).toBe(403);
    }

    const audit = await fixture.adminPool.query(
      `select action_key, reason_code
       from app.demo_internal_audit_events
       where sandbox_id = $1 and identity_key = 'supervisor' and outcome = 'denied'
       order by occurred_at, action_key`,
      [created.sandboxId],
    );
    expect(audit.rows).toEqual(
      expect.arrayContaining([
        {
          action_key: "confirm-contract",
          reason_code: "customer_confirmation_separation",
        },
        {
          action_key: "waive-safety-qualification",
          reason_code: "safety_qualification_cannot_be_waived",
        },
        {
          action_key: "set-inventory",
          reason_code: "inventory_requires_compensating_transaction",
        },
        {
          action_key: "overwrite-evidence",
          reason_code: "submitted_evidence_is_immutable",
        },
        {
          action_key: "rewrite-sla",
          reason_code: "sla_fact_is_immutable",
        },
      ]),
    );
  });
});
