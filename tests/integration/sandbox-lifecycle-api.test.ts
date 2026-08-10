import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createSandboxApi } from "@/src/server/sandbox/api";
import { startApiServer, type ApiServer } from "@/tests/support/api-server";
import {
  startPostgresFixture,
  type PostgresFixture,
} from "@/tests/support/postgres-fixture";

describe("确定性演示沙箱生命周期 HTTP 接口", () => {
  let fixture: PostgresFixture;
  let apiServer: ApiServer;

  function shanghaiDateAtOffset(anchorAt: string, days: number) {
    return new Date(
      new Date(anchorAt).getTime() + (days * 24 + 8) * 60 * 60 * 1000,
    )
      .toISOString()
      .slice(0, 10)
      .replaceAll("-", "");
  }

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

  it("相邻旧版 provision v3 创建的沙箱也会初始化导览进度", async () => {
    const sandboxId = randomUUID();
    const requestId = randomUUID();
    const tokenHash = `rolling-v3-${randomUUID()}`;

    await fixture.appPool.query(
      "select * from app.provision_demo_sandbox_v3($1, $2, $3, $4)",
      [sandboxId, requestId, tokenHash, "quick"],
    );

    const journey = await fixture.adminPool.query<{
      revision: number;
      current_step: number;
      completed_steps: number[];
      dismissed: boolean;
      status: string;
    }>(
      `select revision, current_step, completed_steps, dismissed, status
       from app.sandbox_journeys
       where sandbox_id = $1`,
      [sandboxId],
    );
    expect(journey.rows).toEqual([
      {
        revision: 1,
        current_step: 0,
        completed_steps: [],
        dismissed: false,
        status: "active",
      },
    ]);
  });

  it("以沙箱创建时间为锚点返回可复现的种子基线", async () => {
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
    const expectedAcceptance = new Date(
      new Date(created.createdAt).getTime() - 180 * 24 * 60 * 60 * 1000,
    ).toISOString();

    const leadDate = shanghaiDateAtOffset(created.createdAt, -181);
    const contractDate = shanghaiDateAtOffset(created.createdAt, -173);
    const currentEventDate = shanghaiDateAtOffset(created.createdAt, -1);
    expect(created.seed).toEqual({
      version: "sandbox-v1",
      anchorAt: created.createdAt,
      fingerprint: "weilu-sandbox-v1",
      installationAcceptedAt: expectedAcceptance,
      referenceNumbers: {
        lead: `LEAD-${leadDate}-007`,
        installationContract: `ICV-${contractDate}-003`,
        serviceRequest: `SR-${currentEventDate}-003`,
        workOrder: `WO-${currentEventDate}-003`,
      },
      people: {
        sales: "林夏",
        customerAdmin: "周岚",
        engineer: "陈川",
      },
      relationships: {
        primaryCustomer: "qingcheng-yunqili",
        primaryDevice: "qingcheng-device-03",
      },
      metricInputs: {
        qualifiedLeads: 10,
        effectiveInstallationContracts: 8,
        matureWorkOrders: 12,
        firstVisitPermanentRestorations: 9,
      },
    });
  });

  it("为种子对象生成稳定且按沙箱隔离的内部标识", async () => {
    const create = () =>
      fetch(`${apiServer.baseUrl}/api/sandboxes`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: apiServer.baseUrl,
        },
        body: JSON.stringify({
          mode: "full",
          requestId: "00000000-0000-4000-8000-000000000003",
        }),
      });
    const response = await create();
    const created = await response.json();
    const sessionCookie =
      response.headers.get("set-cookie")?.split(";", 1)[0] ?? "";

    const objectsResponse = await fetch(`${apiServer.baseUrl}/api/objects`, {
      headers: { cookie: sessionCookie },
    });
    const objects = await objectsResponse.json();
    const lead = objects.objects.find(
      (object: { objectType: string }) => object.objectType === "lead",
    );

    expect(lead.id).toBe("d8c805e5-c918-5079-a5ca-37bdb68f247d");
    expect(lead.objectKey).toBe(created.seed.referenceNumbers.lead);

    const replayResponse = await create();
    expect(replayResponse.status).toBe(200);
    const replayed = await replayResponse.json();
    const replayCookie =
      replayResponse.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
    expect(replayed).toMatchObject({
      sandboxId: created.sandboxId,
      createdAt: created.createdAt,
      expiresAt: created.expiresAt,
      seed: created.seed,
      replayed: true,
    });
    const replayObjectsResponse = await fetch(
      `${apiServer.baseUrl}/api/objects`,
      { headers: { cookie: replayCookie } },
    );
    await expect(replayObjectsResponse.json()).resolves.toEqual(objects);

    const supervisorResponse = await fetch(
      `${apiServer.baseUrl}/api/identities/switch`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: replayCookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": replayed.csrfToken,
        },
        body: JSON.stringify({
          identityKey: "supervisor",
          identityRevision: replayed.identityRevision,
        }),
      },
    );
    expect(supervisorResponse.status).toBe(200);
    const allObjectsResponse = await fetch(`${apiServer.baseUrl}/api/objects`, {
      headers: { cookie: replayCookie },
    });
    const allObjects = await allObjectsResponse.json();
    const leadDate = shanghaiDateAtOffset(created.createdAt, -181);
    const contractDate = shanghaiDateAtOffset(created.createdAt, -173);
    const eventDate = shanghaiDateAtOffset(created.createdAt, -1);
    const keysByType = Object.fromEntries(
      [
        "lead",
        "installation_contract",
        "service_request",
        "work_order",
        "parts_request",
        "warranty_review",
      ].map((objectType) => [
        objectType,
        allObjects.objects.find(
          (object: { objectType: string; objectKey: string }) =>
            object.objectType === objectType &&
            !object.objectKey.includes("HIDDEN"),
        )?.objectKey,
      ]),
    );
    expect(keysByType).toMatchObject({
      lead: `LEAD-${leadDate}-007`,
      installation_contract: `ICV-${contractDate}-003`,
      service_request: `SR-${eventDate}-003`,
      work_order: `WO-${eventDate}-003`,
      parts_request: `PR-${eventDate}-003`,
      warranty_review: `WR-${eventDate}-003`,
    });
  });

  it("完整与快速入口共享业务基线并各自从第一步开始", async () => {
    const create = async (mode: "full" | "quick") => {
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
        snapshot: await response.json(),
        cookie: response.headers.get("set-cookie")?.split(";", 1)[0] ?? "",
      };
    };

    const full = await create("full");
    const quick = await create("quick");
    const withoutAnchor = (seed: Record<string, unknown>) => {
      return {
        version: seed.version,
        fingerprint: seed.fingerprint,
        people: seed.people,
        relationships: seed.relationships,
        metricInputs: seed.metricInputs,
        referenceNumbers: Object.fromEntries(
          Object.entries(seed.referenceNumbers as Record<string, string>).map(
            ([key, value]) => [key, value.replace(/\d{8}/, "<anchor-date>")],
          ),
        ),
      };
    };

    expect(withoutAnchor(full.snapshot.seed)).toEqual(
      withoutAnchor(quick.snapshot.seed),
    );
    expect(full.snapshot.journey).toEqual({
      revision: 1,
      currentStep: 0,
      completedSteps: [],
      dismissed: false,
      status: "active",
    });
    expect(quick.snapshot.journey).toEqual(full.snapshot.journey);

    const allObjects = async (created: Awaited<ReturnType<typeof create>>) => {
      const switched = await fetch(
        `${apiServer.baseUrl}/api/identities/switch`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: created.cookie,
            origin: apiServer.baseUrl,
            "x-weilu-csrf-token": created.snapshot.csrfToken,
          },
          body: JSON.stringify({
            identityKey: "supervisor",
            identityRevision: created.snapshot.identityRevision,
          }),
        },
      );
      expect(switched.status).toBe(200);
      const response = await fetch(`${apiServer.baseUrl}/api/objects`, {
        headers: { cookie: created.cookie },
      });
      const body = await response.json();
      return body.objects.map(
        (object: {
          id: string;
          objectKey: string;
          [key: string]: unknown;
        }) => ({
          ...Object.fromEntries(
            Object.entries(object).filter(([key]) => key !== "id"),
          ),
          objectKey: object.objectKey.replace(/\d{8}/, "<anchor-date>"),
        }),
      );
    };

    expect(await allObjects(full)).toEqual(await allObjects(quick));
  });

  it("确认重置后原子创建新代并立即使旧会话失效", async () => {
    const createResponse = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: apiServer.baseUrl,
      },
      body: JSON.stringify({ mode: "quick", requestId: randomUUID() }),
    });
    const original = await createResponse.json();
    const originalCookie =
      createResponse.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
    const originalObjectsResponse = await fetch(
      `${apiServer.baseUrl}/api/objects`,
      { headers: { cookie: originalCookie } },
    );
    const originalObjects = await originalObjectsResponse.json();
    const originalContract = originalObjects.objects.find(
      (object: { objectType: string }) =>
        object.objectType === "installation_contract",
    );

    const resetResponse = await fetch(
      `${apiServer.baseUrl}/api/sandboxes/reset`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: originalCookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": original.csrfToken,
        },
        body: JSON.stringify({
          requestId: randomUUID(),
          confirmation: "RESET",
        }),
      },
    );

    expect(resetResponse.status).toBe(200);
    const reset = await resetResponse.json();
    const resetCookie =
      resetResponse.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
    expect(resetCookie).not.toBe(originalCookie);
    expect(reset).toMatchObject({
      generation: 2,
      mode: "quick",
      replayed: false,
      sandboxPath: `/sandbox/${reset.sandboxId}`,
      journey: {
        revision: 1,
        currentStep: 0,
        completedSteps: [],
        dismissed: false,
        status: "active",
      },
    });
    expect(reset.sandboxId).not.toBe(original.sandboxId);
    expect(reset.seed.fingerprint).toBe(original.seed.fingerprint);

    const oldResponse = await fetch(
      `${apiServer.baseUrl}/api/sandboxes/current`,
      { headers: { cookie: originalCookie } },
    );
    expect(oldResponse.status).toBe(404);

    const oldRequests = [
      fetch(`${apiServer.baseUrl}/api/objects`, {
        headers: { cookie: originalCookie },
      }),
      fetch(`${apiServer.baseUrl}/api/objects/${originalContract.id}`, {
        headers: { cookie: originalCookie },
      }),
      fetch(`${apiServer.baseUrl}/api/identities/switch`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: originalCookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": original.csrfToken,
        },
        body: JSON.stringify({
          identityKey: "supervisor",
          identityRevision: original.identityRevision,
        }),
      }),
      fetch(
        `${apiServer.baseUrl}/api/objects/${originalContract.id}/commands/confirm-contract`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: originalCookie,
            origin: apiServer.baseUrl,
            "x-weilu-csrf-token": original.csrfToken,
          },
          body: JSON.stringify({
            expectedVersion: originalContract.version,
            identityRevision: original.identityRevision,
            idempotencyKey: randomUUID(),
          }),
        },
      ),
    ];
    for (const request of oldRequests) {
      const response = await request;
      expect(response.status).toBe(404);
      await expect(response.json()).resolves.toMatchObject({
        error: "sandbox_not_found",
      });
    }

    const currentResponse = await fetch(
      `${apiServer.baseUrl}/api/sandboxes/current`,
      { headers: { cookie: resetCookie } },
    );
    expect(currentResponse.status).toBe(200);
    await expect(currentResponse.json()).resolves.toMatchObject({
      sandboxId: reset.sandboxId,
      generation: 2,
    });

    const resetObjectsResponse = await fetch(
      `${apiServer.baseUrl}/api/objects`,
      { headers: { cookie: resetCookie } },
    );
    expect(resetObjectsResponse.status).toBe(200);
    const resetObjects = await resetObjectsResponse.json();
    const resetContract = resetObjects.objects.find(
      (object: { objectType: string }) =>
        object.objectType === "installation_contract",
    );
    expect(resetContract.id).not.toBe(originalContract.id);

    const oldDeepLinkInNewGeneration = await fetch(
      `${apiServer.baseUrl}/api/objects/${originalContract.id}`,
      { headers: { cookie: resetCookie } },
    );
    expect(oldDeepLinkInNewGeneration.status).toBe(404);
    await expect(oldDeepLinkInNewGeneration.json()).resolves.toMatchObject({
      error: "object_not_found",
    });
  });

  it("到期代次在读取与写入入口统一表现为不存在", async () => {
    const createRequestId = randomUUID();
    const createResponse = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: apiServer.baseUrl,
      },
      body: JSON.stringify({ mode: "quick", requestId: createRequestId }),
    });
    const created = await createResponse.json();
    const sessionCookie =
      createResponse.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
    const objectsResponse = await fetch(`${apiServer.baseUrl}/api/objects`, {
      headers: { cookie: sessionCookie },
    });
    const objects = await objectsResponse.json();
    const contract = objects.objects.find(
      (object: { objectType: string }) =>
        object.objectType === "installation_contract",
    );

    await fixture.adminPool.query(
      `update app.demo_sandboxes
       set
         created_at = created_at - interval '25 hours',
         expires_at = expires_at - interval '25 hours'
       where id = $1`,
      [created.sandboxId],
    );
    await fixture.adminPool.query(
      `update app.sandbox_sessions
       set
         created_at = created_at - interval '25 hours',
         expires_at = expires_at - interval '25 hours'
       where sandbox_id = $1`,
      [created.sandboxId],
    );

    const replayExpiredCreation = await fetch(
      `${apiServer.baseUrl}/api/sandboxes`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: apiServer.baseUrl,
        },
        body: JSON.stringify({ mode: "quick", requestId: createRequestId }),
      },
    );
    expect(replayExpiredCreation.status).toBe(410);
    expect(replayExpiredCreation.headers.get("set-cookie")).toBeNull();
    await expect(replayExpiredCreation.json()).resolves.toMatchObject({
      error: "sandbox_request_retired",
    });

    const responses = await Promise.all([
      fetch(`${apiServer.baseUrl}/api/sandboxes/current`, {
        headers: { cookie: sessionCookie },
      }),
      fetch(`${apiServer.baseUrl}/api/objects`, {
        headers: { cookie: sessionCookie },
      }),
      fetch(`${apiServer.baseUrl}/api/objects/${contract.id}`, {
        headers: { cookie: sessionCookie },
      }),
      fetch(`${apiServer.baseUrl}/api/identities/switch`, {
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
      }),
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
          body: JSON.stringify({
            expectedVersion: contract.version,
            identityRevision: created.identityRevision,
            idempotencyKey: randomUUID(),
          }),
        },
      ),
    ]);

    for (const response of responses) {
      expect(response.status).toBe(404);
      await expect(response.json()).resolves.toMatchObject({
        error: "sandbox_not_found",
      });
    }
  });

  it("使用相同请求重试重置时回放原新代而不递增代次", async () => {
    const createResponse = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: apiServer.baseUrl,
      },
      body: JSON.stringify({ mode: "full", requestId: randomUUID() }),
    });
    const created = await createResponse.json();
    const originalCookie =
      createResponse.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
    const resetRequestId = randomUUID();
    const reset = (cookie: string, csrfToken: string) =>
      fetch(`${apiServer.baseUrl}/api/sandboxes/reset`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": csrfToken,
        },
        body: JSON.stringify({
          requestId: resetRequestId,
          confirmation: "RESET",
        }),
      });

    const firstResponse = await reset(originalCookie, created.csrfToken);
    const first = await firstResponse.json();
    const firstCookie =
      firstResponse.headers.get("set-cookie")?.split(";", 1)[0] ?? "";

    const replayAfterLostResponse = await reset(
      originalCookie,
      created.csrfToken,
    );
    expect(replayAfterLostResponse.status).toBe(200);
    expect(replayAfterLostResponse.headers.get("set-cookie")).toBeTruthy();
    await expect(replayAfterLostResponse.json()).resolves.toMatchObject({
      sandboxId: first.sandboxId,
      generation: 2,
      createdAt: first.createdAt,
      replayed: true,
    });

    const replayResponse = await reset(firstCookie, first.csrfToken);

    expect(replayResponse.status).toBe(200);
    await expect(replayResponse.json()).resolves.toMatchObject({
      sandboxId: first.sandboxId,
      generation: 2,
      createdAt: first.createdAt,
      replayed: true,
    });

    const advanceResponse = await fetch(
      `${apiServer.baseUrl}/api/sandboxes/reset`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: firstCookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": first.csrfToken,
        },
        body: JSON.stringify({
          requestId: randomUUID(),
          confirmation: "RESET",
        }),
      },
    );
    expect(advanceResponse.status).toBe(200);
    const advanced = await advanceResponse.json();
    const advancedCookie =
      advanceResponse.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
    const reusedInLaterGeneration = await reset(
      advancedCookie,
      advanced.csrfToken,
    );
    expect(reusedInLaterGeneration.status).toBe(409);
    expect(reusedInLaterGeneration.headers.get("set-cookie")).toBeNull();
    await expect(reusedInLaterGeneration.json()).resolves.toMatchObject({
      error: "idempotency_payload_mismatch",
    });
    const advancedCurrent = await fetch(
      `${apiServer.baseUrl}/api/sandboxes/current`,
      { headers: { cookie: advancedCookie } },
    );
    expect(advancedCurrent.status).toBe(200);
    await expect(advancedCurrent.json()).resolves.toMatchObject({
      sandboxId: advanced.sandboxId,
      generation: 3,
    });

    const otherCreateResponse = await fetch(
      `${apiServer.baseUrl}/api/sandboxes`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: apiServer.baseUrl,
        },
        body: JSON.stringify({ mode: "quick", requestId: randomUUID() }),
      },
    );
    const other = await otherCreateResponse.json();
    const otherCookie =
      otherCreateResponse.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
    const otherResetResponse = await reset(otherCookie, other.csrfToken);
    expect(otherResetResponse.status).toBe(200);
    const otherReset = await otherResetResponse.json();
    expect(otherReset).toMatchObject({
      generation: 2,
      replayed: false,
    });
    expect(otherReset.sandboxId).not.toBe(first.sandboxId);
  });

  it("重置末段失败时回滚旧代次失效并保持其他沙箱不变", async () => {
    const create = async (mode: "full" | "quick") => {
      const response = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: apiServer.baseUrl,
        },
        body: JSON.stringify({ mode, requestId: randomUUID() }),
      });
      return {
        snapshot: await response.json(),
        cookie: response.headers.get("set-cookie")?.split(";", 1)[0] ?? "",
      };
    };
    const listObjects = async (cookie: string) => {
      const response = await fetch(`${apiServer.baseUrl}/api/objects`, {
        headers: { cookie },
      });
      return { status: response.status, body: await response.json() };
    };

    const source = await create("full");
    const independent = await create("quick");
    const sourceObjectsBefore = await listObjects(source.cookie);
    const independentObjectsBefore = await listObjects(independent.cookie);
    const resetRequestId = randomUUID();

    await fixture.adminPool.query(`
      create table app.test_cleanup_insert_failures (
        sandbox_id uuid primary key
      );
      create function app.test_fail_selected_cleanup_insert()
      returns trigger
      language plpgsql
      security definer
      set search_path = app, pg_temp
      as $$
      begin
        if exists (
          select 1 from app.test_cleanup_insert_failures failure
          where failure.sandbox_id = new.sandbox_id
        ) then
          raise exception 'forced cleanup enqueue failure';
        end if;
        return new;
      end
      $$;
      create trigger test_fail_selected_cleanup_insert
      before insert on app.sandbox_cleanup_jobs
      for each row execute function app.test_fail_selected_cleanup_insert();
    `);
    await fixture.adminPool.query(
      "insert into app.test_cleanup_insert_failures (sandbox_id) values ($1)",
      [source.snapshot.sandboxId],
    );

    try {
      const failedReset = await fetch(
        `${apiServer.baseUrl}/api/sandboxes/reset`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: source.cookie,
            origin: apiServer.baseUrl,
            "x-weilu-csrf-token": source.snapshot.csrfToken,
          },
          body: JSON.stringify({
            confirmation: "RESET",
            requestId: resetRequestId,
          }),
        },
      );
      expect(failedReset.status).toBe(503);
      expect(failedReset.headers.get("set-cookie")).toBeNull();
      await expect(failedReset.json()).resolves.toMatchObject({
        error: "sandbox_reset_failed",
      });

      const sourceCurrent = await fetch(
        `${apiServer.baseUrl}/api/sandboxes/current`,
        { headers: { cookie: source.cookie } },
      );
      expect(sourceCurrent.status).toBe(200);
      await expect(sourceCurrent.json()).resolves.toMatchObject({
        sandboxId: source.snapshot.sandboxId,
        generation: 1,
      });
      expect(await listObjects(source.cookie)).toEqual(sourceObjectsBefore);

      const independentCurrent = await fetch(
        `${apiServer.baseUrl}/api/sandboxes/current`,
        { headers: { cookie: independent.cookie } },
      );
      expect(independentCurrent.status).toBe(200);
      await expect(independentCurrent.json()).resolves.toMatchObject({
        sandboxId: independent.snapshot.sandboxId,
        generation: 1,
      });
      expect(await listObjects(independent.cookie)).toEqual(
        independentObjectsBefore,
      );

      const databaseFacts = await fixture.adminPool.query<{
        target_count: number;
        source_generation: number;
        source_superseded_at: Date | null;
        cleanup_count: number;
      }>(
        `select
          (select count(*)::integer from app.demo_sandboxes where request_id = $1) as target_count,
          (select generation from app.demo_sandboxes where id = $2) as source_generation,
          (select superseded_at from app.demo_sandboxes where id = $2) as source_superseded_at,
          (select count(*)::integer from app.sandbox_cleanup_jobs where sandbox_id = $2) as cleanup_count`,
        [resetRequestId, source.snapshot.sandboxId],
      );
      expect(databaseFacts.rows[0]).toEqual({
        target_count: 0,
        source_generation: 1,
        source_superseded_at: null,
        cleanup_count: 0,
      });
    } finally {
      await fixture.adminPool.query(`
        drop trigger if exists test_fail_selected_cleanup_insert
          on app.sandbox_cleanup_jobs;
        drop function if exists app.test_fail_selected_cleanup_insert();
        drop table if exists app.test_cleanup_insert_failures;
      `);
    }
  });

  it("读取和身份切换都不续期创建时固定的 24 小时寿命", async () => {
    const createResponse = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: apiServer.baseUrl,
      },
      body: JSON.stringify({ mode: "full", requestId: randomUUID() }),
    });
    const created = await createResponse.json();
    const sessionCookie =
      createResponse.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
    expect(
      new Date(created.expiresAt).getTime() -
        new Date(created.createdAt).getTime(),
    ).toBe(24 * 60 * 60 * 1000);

    const before = await fixture.adminPool.query<{
      created_at: Date;
      sandbox_expires_at: Date;
      session_expires_at: Date;
    }>(
      `select
        sandbox.created_at,
        sandbox.expires_at as sandbox_expires_at,
        session.expires_at as session_expires_at
       from app.demo_sandboxes sandbox
       join app.sandbox_sessions session on session.sandbox_id = sandbox.id
       where sandbox.id = $1`,
      [created.sandboxId],
    );

    const currentResponse = await fetch(
      `${apiServer.baseUrl}/api/sandboxes/current`,
      { headers: { cookie: sessionCookie } },
    );
    expect(currentResponse.status).toBe(200);
    await expect(currentResponse.json()).resolves.toMatchObject({
      createdAt: created.createdAt,
      expiresAt: created.expiresAt,
    });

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
          identityKey: "engineer",
          identityRevision: created.identityRevision,
        }),
      },
    );
    expect(switchResponse.status).toBe(200);
    await expect(switchResponse.json()).resolves.toMatchObject({
      createdAt: created.createdAt,
      expiresAt: created.expiresAt,
    });

    const after = await fixture.adminPool.query<{
      created_at: Date;
      sandbox_expires_at: Date;
      session_expires_at: Date;
    }>(
      `select
        sandbox.created_at,
        sandbox.expires_at as sandbox_expires_at,
        session.expires_at as session_expires_at
       from app.demo_sandboxes sandbox
       join app.sandbox_sessions session on session.sandbox_id = sandbox.id
       where sandbox.id = $1`,
      [created.sandboxId],
    );
    expect(after.rows).toEqual(before.rows);
  });

  it("数据库强制每个代次具备 lineage 且同 lineage 代次唯一", async () => {
    const schema = await fixture.adminPool.query<{
      is_nullable: string;
      indexdef: string;
    }>(`
      select column_info.is_nullable, index_info.indexdef
      from information_schema.columns column_info
      join pg_indexes index_info
        on index_info.schemaname = 'app'
       and index_info.tablename = 'demo_sandboxes'
       and index_info.indexname = 'demo_sandboxes_lineage_generation_unique'
      where column_info.table_schema = 'app'
        and column_info.table_name = 'demo_sandboxes'
        and column_info.column_name = 'lineage_id'
    `);
    expect(schema.rows[0]?.is_nullable).toBe("NO");
    expect(schema.rows[0]?.indexdef).not.toMatch(/\bwhere\b/i);

    const client = await fixture.adminPool.connect();
    const sandboxId = randomUUID();
    try {
      await client.query("begin");
      await client.query(
        `insert into app.demo_sandboxes (
          id, request_id, generation, created_at, expires_at, tour_entry
        ) values ($1, $2, 1, transaction_timestamp(), transaction_timestamp() + interval '24 hours', 'WL-SAL03')`,
        [sandboxId, randomUUID()],
      );
      const assigned = await client.query<{ lineage_id: string }>(
        "select lineage_id from app.demo_sandboxes where id = $1",
        [sandboxId],
      );
      expect(assigned.rows).toEqual([{ lineage_id: sandboxId }]);

      await expect(
        client.query(
          `insert into app.demo_sandboxes (
            id, request_id, generation, created_at, expires_at, tour_entry, lineage_id
          ) values ($1, $2, 1, transaction_timestamp(), transaction_timestamp() + interval '24 hours', 'WL-CUS04', $3)`,
          [randomUUID(), randomUUID(), sandboxId],
        ),
      ).rejects.toMatchObject({ code: "23505" });
    } finally {
      await client.query("rollback");
      client.release();
    }
  });

  it("以 revision 原子推进、暂停和恢复 0-based 导览进度", async () => {
    const createResponse = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: apiServer.baseUrl,
      },
      body: JSON.stringify({ mode: "quick", requestId: randomUUID() }),
    });
    const created = await createResponse.json();
    const sessionCookie =
      createResponse.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
    const updateJourney = (body: Record<string, unknown>) =>
      fetch(`${apiServer.baseUrl}/api/journey`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: sessionCookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": created.csrfToken,
        },
        body: JSON.stringify(body),
      });

    const dismissResponse = await updateJourney({
      action: "dismiss",
      revision: 1,
    });
    expect(dismissResponse.status).toBe(200);
    const dismissed = await dismissResponse.json();
    expect(dismissed).toMatchObject({
      sandboxId: created.sandboxId,
      journey: {
        revision: 2,
        currentStep: 0,
        completedSteps: [],
        dismissed: true,
        status: "active",
      },
    });

    const resumeResponse = await updateJourney({
      action: "resume",
      revision: 2,
    });
    expect(resumeResponse.status).toBe(200);
    await expect(resumeResponse.json()).resolves.toMatchObject({
      journey: { revision: 3, dismissed: false },
    });

    const selectResponse = await updateJourney({
      action: "select",
      revision: 3,
      stepIndex: 2,
    });
    expect(selectResponse.status).toBe(200);
    await expect(selectResponse.json()).resolves.toMatchObject({
      journey: { revision: 4, currentStep: 2 },
    });

    const completeResponse = await updateJourney({
      action: "complete",
      revision: 4,
      stepIndex: 2,
    });
    expect(completeResponse.status).toBe(200);
    await expect(completeResponse.json()).resolves.toMatchObject({
      journey: {
        revision: 5,
        currentStep: 3,
        completedSteps: [2],
        dismissed: false,
        status: "active",
      },
    });

    const staleResponse = await updateJourney({
      action: "dismiss",
      revision: 4,
    });
    expect(staleResponse.status).toBe(409);
    await expect(staleResponse.json()).resolves.toMatchObject({
      error: "journey_revision_mismatch",
    });
  });

  it("按入口限制 0-based 步骤边界并在全部完成后收敛状态", async () => {
    const create = async (mode: "full" | "quick") => {
      const response = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: apiServer.baseUrl,
        },
        body: JSON.stringify({ mode, requestId: randomUUID() }),
      });
      const snapshot = await response.json();
      return {
        snapshot,
        cookie: response.headers.get("set-cookie")?.split(";", 1)[0] ?? "",
      };
    };
    const update = (
      session: Awaited<ReturnType<typeof create>>,
      body: Record<string, unknown>,
    ) =>
      fetch(`${apiServer.baseUrl}/api/journey`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: session.cookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": session.snapshot.csrfToken,
        },
        body: JSON.stringify(body),
      });

    const quick = await create("quick");
    const quickLast = await update(quick, {
      action: "select",
      revision: 1,
      stepIndex: 13,
    });
    expect(quickLast.status).toBe(200);
    await expect(quickLast.json()).resolves.toMatchObject({
      journey: { revision: 2, currentStep: 13 },
    });
    const quickPastEnd = await update(quick, {
      action: "select",
      revision: 2,
      stepIndex: 14,
    });
    expect(quickPastEnd.status).toBe(422);

    const full = await create("full");
    let latest = full.snapshot;
    for (let stepIndex = 0; stepIndex < 15; stepIndex += 1) {
      const response = await update(full, {
        action: "complete",
        revision: stepIndex + 1,
        stepIndex,
      });
      expect(response.status).toBe(200);
      latest = await response.json();
    }
    expect(latest.journey).toEqual({
      revision: 16,
      currentStep: 14,
      completedSteps: Array.from({ length: 15 }, (_, index) => index),
      dismissed: false,
      status: "completed",
    });

    const fullPastEnd = await update(full, {
      action: "select",
      revision: 16,
      stepIndex: 15,
    });
    expect(fullPastEnd.status).toBe(422);
  });
});
