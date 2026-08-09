import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createSandboxApi } from "@/src/server/sandbox/api";
import { startApiServer, type ApiServer } from "@/tests/support/api-server";
import {
  startPostgresFixture,
  type PostgresFixture,
} from "@/tests/support/postgres-fixture";

describe("公开演示沙箱 HTTP 接口", () => {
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

  it("匿名访客可创建由 PostgreSQL 持久化的完整演示沙箱", async () => {
    const response = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: apiServer.baseUrl,
      },
      body: JSON.stringify({ mode: "full", requestId: randomUUID() }),
    });

    expect(response.status).toBe(201);
    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("wl_demo_session=");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Path=/");
    const maxAge = Number(setCookie.match(/Max-Age=(\d+)/)?.[1]);
    expect(maxAge).toBeGreaterThanOrEqual(86_390);
    expect(maxAge).toBeLessThanOrEqual(86_400);

    const created = await response.json();
    expect(created).toMatchObject({
      generation: 1,
      mode: "full",
      tourEntry: "WL-SAL03",
      replayed: false,
      currentIdentity: {
        displayName: "林夏",
        role: "销售",
      },
    });

    const lifetime =
      new Date(created.expiresAt).getTime() -
      new Date(created.createdAt).getTime();
    expect(lifetime).toBe(24 * 60 * 60 * 1000);

    const currentResponse = await fetch(
      `${apiServer.baseUrl}/api/sandboxes/current`,
      {
        headers: { cookie: setCookie.split(";", 1)[0] },
      },
    );

    expect(currentResponse.status).toBe(200);
    await expect(currentResponse.json()).resolves.toMatchObject({
      sandboxId: created.sandboxId,
      generation: 1,
      mode: "full",
      tourEntry: "WL-SAL03",
    });
  });

  it("客户端用相同请求标识重试时返回原沙箱而不重复创建", async () => {
    const requestId = randomUUID();
    const request = () =>
      fetch(`${apiServer.baseUrl}/api/sandboxes`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: apiServer.baseUrl,
        },
        body: JSON.stringify({ mode: "quick", requestId }),
      });

    const firstResponse = await request();
    const first = await firstResponse.json();
    const retryResponse = await request();
    const retried = await retryResponse.json();

    expect(firstResponse.status).toBe(201);
    expect(retryResponse.status).toBe(200);
    expect(retryResponse.headers.get("set-cookie")).toContain("HttpOnly");
    expect(retried).toMatchObject({
      sandboxId: first.sandboxId,
      createdAt: first.createdAt,
      expiresAt: first.expiresAt,
      generation: 1,
      mode: "quick",
      tourEntry: "WL-CUS04",
      replayed: true,
      currentIdentity: {
        displayName: "周岚",
        role: "客户管理员",
      },
    });
  });

  it("拒绝把相同请求标识复用于不同演示模式", async () => {
    const requestId = randomUUID();
    const request = (mode: "full" | "quick") =>
      fetch(`${apiServer.baseUrl}/api/sandboxes`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: apiServer.baseUrl,
        },
        body: JSON.stringify({ mode, requestId }),
      });

    const firstResponse = await request("full");
    const conflictingResponse = await request("quick");

    expect(firstResponse.status).toBe(201);
    expect(conflictingResponse.status).toBe(409);
    expect(conflictingResponse.headers.get("set-cookie")).toBeNull();
    await expect(conflictingResponse.json()).resolves.toMatchObject({
      error: "idempotency_payload_mismatch",
    });

    const persisted = await fixture.adminPool.query(
      "select count(*)::integer as count from app.demo_sandboxes where request_id = $1",
      [requestId],
    );
    expect(persisted.rows).toEqual([{ count: 1 }]);
  });

  it("相同请求标识并发到达时只创建一次并让另一请求回读原结果", async () => {
    await fixture.adminPool.query(`
      create function app.test_delay_sandbox_insert()
      returns trigger
      language plpgsql
      as $$
      begin
        perform pg_sleep(0.2);
        return new;
      end
      $$;

      create trigger test_delay_sandbox_insert
      before insert on app.demo_sandboxes
      for each row execute function app.test_delay_sandbox_insert();
    `);

    const requestId = randomUUID();
    const request = () =>
      fetch(`${apiServer.baseUrl}/api/sandboxes`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: apiServer.baseUrl,
        },
        body: JSON.stringify({ mode: "full", requestId }),
      });

    try {
      const responses = await Promise.all([request(), request()]);
      const payloads = await Promise.all(
        responses.map((response) => response.json()),
      );

      expect(responses.map((response) => response.status).sort()).toEqual([
        200, 201,
      ]);
      expect(
        new Set(payloads.map((payload) => payload.sandboxId)),
      ).toHaveLength(1);
      expect(payloads.map((payload) => payload.replayed).sort()).toEqual([
        false,
        true,
      ]);

      const persisted = await fixture.adminPool.query(
        "select count(*)::integer as count from app.demo_sandboxes where request_id = $1",
        [requestId],
      );
      expect(persisted.rows).toEqual([{ count: 1 }]);
    } finally {
      await fixture.adminPool.query(`
        drop trigger if exists test_delay_sandbox_insert on app.demo_sandboxes;
        drop function if exists app.test_delay_sandbox_insert();
      `);
    }
  });

  it("拒绝无效演示模式且不签发匿名会话", async () => {
    const response = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: apiServer.baseUrl,
      },
      body: JSON.stringify({ mode: "instant", requestId: randomUUID() }),
    });

    expect(response.status).toBe(422);
    expect(response.headers.get("set-cookie")).toBeNull();
    await expect(response.json()).resolves.toMatchObject({
      error: "invalid_request",
    });
  });

  it("部署适配器重建内部请求 URL 时仍按公开 Host 判断同源", async () => {
    const proxyApi = createSandboxApi({
      sandboxStore: fixture.sandboxStore,
      sessionSecret: "test-session-secret-with-at-least-32-chars",
    });
    const response = await proxyApi.fetch(
      new Request("http://internal-runtime:3000/api/sandboxes", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          host: "portfolio.example",
          origin: "https://portfolio.example",
          "x-forwarded-proto": "https",
        },
        body: JSON.stringify({ mode: "full", requestId: randomUUID() }),
      }),
    );

    expect(response.status).toBe(201);
    expect(response.headers.get("set-cookie")).toContain("wl_demo_session=");
  });

  it("数据库事务中途失败时不伪装成功，使用原请求可安全重试", async () => {
    await fixture.adminPool.query(`
      create function app.test_fail_role_seed()
      returns trigger
      language plpgsql
      as $$
      begin
        raise exception 'TEST_ROLE_SEED_FAILURE';
      end
      $$;

      create trigger test_fail_role_seed
      before insert on app.sandbox_role_presets
      for each statement execute function app.test_fail_role_seed();
    `);

    const requestId = randomUUID();
    const request = () =>
      fetch(`${apiServer.baseUrl}/api/sandboxes`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: apiServer.baseUrl,
        },
        body: JSON.stringify({ mode: "quick", requestId }),
      });

    const failedResponse = await request();
    const failed = await failedResponse.json();

    expect(failedResponse.status).toBe(503);
    expect(failedResponse.headers.get("set-cookie")).toBeNull();
    expect(failed).toMatchObject({ error: "sandbox_provision_failed" });
    expect(failed.correlationId).toMatch(/^[0-9a-f-]{36}$/);

    await fixture.adminPool.query(`
      drop trigger test_fail_role_seed on app.sandbox_role_presets;
      drop function app.test_fail_role_seed();
    `);

    const retryResponse = await request();
    expect(retryResponse.status).toBe(201);
    await expect(retryResponse.json()).resolves.toMatchObject({
      generation: 1,
      replayed: false,
      tourEntry: "WL-CUS04",
    });
  });

  it("正常应用身份不能读取或修改另一沙箱的记录", async () => {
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
      return response.json();
    };

    const own = await create("full");
    const other = await create("quick");
    const client = await fixture.appPool.connect();

    try {
      const role = await client.query(
        "select rolsuper, rolbypassrls from pg_roles where rolname = current_user",
      );
      expect(role.rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });

      await client.query("begin");
      await client.query(
        "select set_config('app.current_sandbox_id', $1, true)",
        [own.sandboxId],
      );

      const hidden = await client.query(
        "select current_screen from app.sandbox_tour_progress where sandbox_id = $1",
        [other.sandboxId],
      );
      expect(hidden.rows).toEqual([]);

      const modified = await client.query(
        "update app.sandbox_tour_progress set current_screen = 'WL-G03' where sandbox_id = $1",
        [other.sandboxId],
      );
      expect(modified.rowCount).toBe(0);

      const ownRecord = await client.query(
        "select current_screen from app.sandbox_tour_progress where sandbox_id = $1",
        [own.sandboxId],
      );
      expect(ownRecord.rows).toEqual([{ current_screen: "WL-SAL03" }]);
    } finally {
      await client.query("rollback");
      client.release();
    }
  });
});
