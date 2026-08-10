import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createSandboxApi } from "@/src/server/sandbox/api";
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

describe("线索原子转化 HTTP 接口", () => {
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

  async function createSalesSession(): Promise<SandboxSession> {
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

  async function qualifiedLead(session: SandboxSession) {
    const response = await fetch(
      `${apiServer.baseUrl}/api/leads?owner=sales&stage=qualified`,
      { headers: { cookie: session.cookie } },
    );
    expect(response.status).toBe(200);
    const payload = await response.json();
    return payload.leads.find(
      (lead: { organizationName: string }) =>
        lead.organizationName === "武侯合成公寓",
    );
  }

  function submitConversion(
    session: SandboxSession,
    lead: { id: string; version: number },
    idempotencyKey: string,
    relationship: Record<string, unknown>,
    expectedVersion = lead.version,
    identityRevision = session.identityRevision,
  ) {
    return fetch(`${apiServer.baseUrl}/api/leads/${lead.id}/commands/convert`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: session.cookie,
        origin: apiServer.baseUrl,
        "x-weilu-csrf-token": session.csrfToken,
      },
      body: JSON.stringify({
        expectedVersion,
        identityRevision,
        idempotencyKey,
        ...relationship,
      }),
    });
  }

  function newPersonalRelationship(suffix: string) {
    return {
      customer: {
        mode: "new",
        customerType: "personal",
        displayName: `合成个人客户 ${suffix}`,
        registrationNumber: null,
      },
      contact: {
        mode: "new",
        displayName: `联系人 ${suffix}`,
        phone: `1390000${suffix.padStart(4, "0")}`,
        email: null,
        title: null,
      },
      site: {
        mode: "new",
        name: `个人停车位 ${suffix}`,
        region: "成都 · 武侯",
        address: `合成地址 · 测试路 ${suffix} 号`,
      },
    };
  }

  it("把已合格线索一次性转化为新经营客户、必要联系人和首个站点", async () => {
    const session = await createSalesSession();
    const lead = await qualifiedLead(session);
    expect(lead).toBeDefined();

    const response = await fetch(
      `${apiServer.baseUrl}/api/leads/${lead.id}/commands/convert`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: session.cookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": session.csrfToken,
        },
        body: JSON.stringify({
          expectedVersion: lead.version,
          identityRevision: session.identityRevision,
          idempotencyKey: randomUUID(),
          customer: {
            mode: "new",
            customerType: "business",
            displayName: "武侯合成公寓管理处",
            registrationNumber: "SYNTH-CD-2026-0001",
          },
          contact: {
            mode: "new",
            displayName: "陈女士",
            phone: "13800000001",
            email: "chen@example.invalid",
            title: "现场负责人",
          },
          site: {
            mode: "new",
            name: "武侯合成公寓停车区",
            region: "成都 · 武侯",
            address: "合成地址 · 武侯区示范路 18 号",
          },
        }),
      },
    );

    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result).toMatchObject({
      replayed: false,
      lead: { id: lead.id, stage: "converted", version: lead.version + 1 },
      relationship: {
        customer: {
          customerType: "business",
          displayName: "武侯合成公寓管理处",
          registrationNumber: "SYNTH-CD-2026-0001",
        },
        contact: {
          displayName: "陈女士",
          portalAccess: false,
        },
        site: {
          name: "武侯合成公寓停车区",
          address: "合成地址 · 武侯区示范路 18 号",
        },
        leadSource: lead.source,
      },
    });

    const customerResponse = await fetch(
      `${apiServer.baseUrl}/api/customers/${result.relationship.customer.key}`,
      { headers: { cookie: session.cookie } },
    );
    expect(customerResponse.status).toBe(200);
    await expect(customerResponse.json()).resolves.toMatchObject({
      customer: result.relationship.customer,
      contacts: [result.relationship.contact],
      sites: [result.relationship.site],
      originatingLead: {
        id: lead.id,
        source: lead.source,
      },
      contractEntry: {
        screen: "WL-SAL07",
        enabled: true,
      },
    });
  });

  it("按名称、联系人和站点提示相似项，并按销售选择关联既有关系", async () => {
    const session = await createSalesSession();
    const listResponse = await fetch(
      `${apiServer.baseUrl}/api/leads?owner=sales&stage=qualified`,
      { headers: { cookie: session.cookie } },
    );
    const list = await listResponse.json();
    const lead = list.leads.find(
      (candidate: { organizationName: string }) =>
        candidate.organizationName === "青城云栖里民宿",
    );
    expect(lead).toBeDefined();

    const optionsResponse = await fetch(
      `${apiServer.baseUrl}/api/leads/${lead.id}/conversion-options?customerName=${encodeURIComponent("青城云栖里")}&contactName=${encodeURIComponent("周岚")}&siteName=${encodeURIComponent("云栖里民宿停车区")}`,
      { headers: { cookie: session.cookie } },
    );
    expect(optionsResponse.status).toBe(200);
    const options = await optionsResponse.json();
    expect(options).toMatchObject({
      lead: { id: lead.id, stage: "qualified" },
      suggestions: {
        customers: [
          expect.objectContaining({
            key: "qingcheng-yunqili",
            displayName: "青城云栖里民宿",
            reason: "名称相似",
          }),
        ],
        contacts: [
          expect.objectContaining({
            customerKey: "qingcheng-yunqili",
            displayName: "周岚",
            reason: "联系人相似",
          }),
        ],
        sites: [
          expect.objectContaining({
            customerKey: "qingcheng-yunqili",
            name: "青城云栖里民宿停车区",
            reason: "站点相似",
          }),
        ],
      },
    });

    const shortInputResponse = await fetch(
      `${apiServer.baseUrl}/api/leads/${lead.id}/conversion-options?customerName=${encodeURIComponent("青")}`,
      { headers: { cookie: session.cookie } },
    );
    expect(shortInputResponse.status).toBe(200);
    await expect(shortInputResponse.json()).resolves.toMatchObject({
      suggestions: { customers: [], contacts: [], sites: [] },
    });

    const customer = options.suggestions.customers[0];
    const contact = options.suggestions.contacts[0];
    const site = options.suggestions.sites[0];
    const response = await fetch(
      `${apiServer.baseUrl}/api/leads/${lead.id}/commands/convert`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: session.cookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": session.csrfToken,
        },
        body: JSON.stringify({
          expectedVersion: lead.version,
          identityRevision: session.identityRevision,
          idempotencyKey: randomUUID(),
          customer: { mode: "existing", customerKey: customer.key },
          contact: { mode: "existing", contactId: contact.id },
          site: { mode: "existing", siteId: site.id },
        }),
      },
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      lead: { id: lead.id, stage: "converted" },
      relationship: {
        customer: { key: "qingcheng-yunqili" },
        contact: { id: contact.id },
        site: { id: site.id },
      },
    });
  });

  it("客户列表从真实关系展示类型、联系人、站点、线索来源与合同服务摘要", async () => {
    const session = await createSalesSession();
    const leadsResponse = await fetch(
      `${apiServer.baseUrl}/api/leads?owner=sales&stage=qualified`,
      { headers: { cookie: session.cookie } },
    );
    const leads = await leadsResponse.json();
    const lead = leads.leads.find(
      (candidate: { organizationName: string }) =>
        candidate.organizationName === "青城云栖里民宿",
    );
    const optionsResponse = await fetch(
      `${apiServer.baseUrl}/api/leads/${lead.id}/conversion-options?customerName=${encodeURIComponent("青城云栖里")}&contactName=${encodeURIComponent("周岚")}&siteName=${encodeURIComponent("云栖里民宿停车区")}`,
      { headers: { cookie: session.cookie } },
    );
    const options = await optionsResponse.json();
    const conversionResponse = await fetch(
      `${apiServer.baseUrl}/api/leads/${lead.id}/commands/convert`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: session.cookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": session.csrfToken,
        },
        body: JSON.stringify({
          expectedVersion: lead.version,
          identityRevision: session.identityRevision,
          idempotencyKey: randomUUID(),
          customer: {
            mode: "existing",
            customerKey: "qingcheng-yunqili",
          },
          contact: {
            mode: "existing",
            contactId: options.suggestions.contacts[0].id,
          },
          site: {
            mode: "existing",
            siteId: options.suggestions.sites[0].id,
          },
        }),
      },
    );
    expect(conversionResponse.status).toBe(200);

    const response = await fetch(
      `${apiServer.baseUrl}/api/customers?query=${encodeURIComponent("青城")}&type=business`,
      { headers: { cookie: session.cookie } },
    );
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload).toMatchObject({
      filters: { query: "青城", type: "business" },
      summary: { all: 2, matching: 1 },
      customers: [
        {
          key: "qingcheng-yunqili",
          customerType: "business",
          displayName: "青城云栖里民宿",
          primaryContact: "周岚",
          contactCount: 1,
          siteCount: 1,
          leadSource: lead.source,
          installationContractCount: 1,
          activeServiceCount: 1,
        },
      ],
    });
  });

  it("并发双重转化只有一次成功，同幂等请求返回同一客户关系", async () => {
    const session = await createSalesSession();
    const lead = await qualifiedLead(session);
    const relationship = newPersonalRelationship("21");
    const keys = [randomUUID(), randomUUID()];

    const responses = await Promise.all(
      keys.map((key) => submitConversion(session, lead, key, relationship)),
    );
    expect(responses.map((response) => response.status).sort()).toEqual([
      200, 409,
    ]);
    const results = await Promise.all(
      responses.map((response) => response.json()),
    );
    const successfulIndex = responses.findIndex(
      (response) => response.status === 200,
    );
    const successful = results[successfulIndex];
    const conflict = results[1 - successfulIndex];
    expect(successful).toMatchObject({
      replayed: false,
      lead: { stage: "converted", version: lead.version + 1 },
      relationship: {
        customer: { customerType: "personal" },
        contact: { portalAccess: false },
      },
    });
    expect(conflict).toMatchObject({ error: "version_conflict" });

    const replay = await submitConversion(
      session,
      lead,
      keys[successfulIndex],
      relationship,
    );
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toMatchObject({
      replayed: true,
      completedAt: successful.completedAt,
      relationship: {
        customer: { key: successful.relationship.customer.key },
        contact: { id: successful.relationship.contact.id },
        site: { id: successful.relationship.site.id },
      },
    });

    const committed = await fixture.adminPool.query(
      `select
         (select count(*)::integer from app.crm_lead_conversions where sandbox_id = $1 and lead_id = $2) as conversion_count,
         (select count(*)::integer from app.crm_customer_profiles where sandbox_id = $1 and created_from_lead_id = $2) as customer_count,
         (select count(*)::integer from app.crm_customer_contacts where sandbox_id = $1 and created_from_lead_id = $2) as contact_count,
         (select count(*)::integer from app.crm_customer_sites where sandbox_id = $1 and created_from_lead_id = $2) as site_count`,
      [session.sandboxId, lead.id],
    );
    expect(committed.rows).toEqual([
      {
        conversion_count: 1,
        customer_count: 1,
        contact_count: 1,
        site_count: 1,
      },
    ]);
  });

  it("非法阶段、陈旧版本、非销售身份和跨沙箱关联都被拒绝", async () => {
    const session = await createSalesSession();
    const newListResponse = await fetch(
      `${apiServer.baseUrl}/api/leads?owner=sales&stage=new`,
      { headers: { cookie: session.cookie } },
    );
    const newList = await newListResponse.json();
    const newLead = newList.leads[0];
    const illegal = await submitConversion(
      session,
      newLead,
      randomUUID(),
      newPersonalRelationship("31"),
    );
    expect(illegal.status).toBe(409);
    await expect(illegal.json()).resolves.toMatchObject({
      error: "invalid_transition",
    });

    const qualified = await qualifiedLead(session);
    const stale = await submitConversion(
      session,
      qualified,
      randomUUID(),
      newPersonalRelationship("32"),
      qualified.version + 1,
    );
    expect(stale.status).toBe(409);
    await expect(stale.json()).resolves.toMatchObject({
      error: "version_conflict",
    });

    const switchResponse = await fetch(
      `${apiServer.baseUrl}/api/identities/switch`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: session.cookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": session.csrfToken,
        },
        body: JSON.stringify({
          identityKey: "dispatch",
          identityRevision: session.identityRevision,
        }),
      },
    );
    const switched = await switchResponse.json();
    const forbidden = await submitConversion(
      session,
      qualified,
      randomUUID(),
      newPersonalRelationship("33"),
      qualified.version,
      switched.identityRevision,
    );
    expect(forbidden.status).toBe(403);
    await expect(forbidden.json()).resolves.toMatchObject({
      error: "action_forbidden",
    });

    const own = await createSalesSession();
    const other = await createSalesSession();
    const otherLead = await qualifiedLead(other);
    const otherConversion = await submitConversion(
      other,
      otherLead,
      randomUUID(),
      newPersonalRelationship("34"),
    );
    const otherResult = await otherConversion.json();
    const ownLead = await qualifiedLead(own);
    const crossSandbox = await submitConversion(own, ownLead, randomUUID(), {
      customer: {
        mode: "existing",
        customerKey: otherResult.relationship.customer.key,
      },
      contact: {
        mode: "existing",
        contactId: otherResult.relationship.contact.id,
      },
      site: {
        mode: "existing",
        siteId: otherResult.relationship.site.id,
      },
    });
    expect(crossSandbox.status).toBe(422);
    await expect(crossSandbox.json()).resolves.toMatchObject({
      error: "invalid_association",
    });

    const stored = await fixture.adminPool.query(
      `select version, stage from app.crm_leads where sandbox_id = $1 and id = $2`,
      [own.sandboxId, ownLead.id],
    );
    expect(stored.rows).toEqual([
      { version: ownLead.version, stage: "qualified" },
    ]);
  });

  it("下游审计写入失败时客户、联系人、站点、关系与线索阶段全部回滚", async () => {
    const session = await createSalesSession();
    const lead = await qualifiedLead(session);
    const idempotencyKey = randomUUID();
    const relationship = newPersonalRelationship("41");

    await fixture.adminPool.query(`
      create function app.test_fail_crm_conversion_audit()
      returns trigger
      language plpgsql
      as $$
      begin
        if new.action_key = 'convert' then
          raise exception 'TEST_CRM_CONVERSION_AUDIT_FAILURE';
        end if;
        return new;
      end
      $$;

      create trigger test_fail_crm_conversion_audit
      before insert on app.crm_lead_audit_events
      for each row execute function app.test_fail_crm_conversion_audit();
    `);

    try {
      const failed = await submitConversion(
        session,
        lead,
        idempotencyKey,
        relationship,
      );
      expect(failed.status).toBe(503);
      await expect(failed.json()).resolves.toMatchObject({
        error: "lead_command_failed",
        correlationId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      });

      const rolledBack = await fixture.adminPool.query(
        `select
           lead.version,
           lead.stage,
           (select count(*)::integer from app.crm_lead_conversions where sandbox_id = lead.sandbox_id and lead_id = lead.id) as conversion_count,
           (select count(*)::integer from app.crm_customer_profiles where sandbox_id = lead.sandbox_id and created_from_lead_id = lead.id) as customer_count,
           (select count(*)::integer from app.crm_customer_contacts where sandbox_id = lead.sandbox_id and created_from_lead_id = lead.id) as contact_count,
           (select count(*)::integer from app.crm_customer_sites where sandbox_id = lead.sandbox_id and created_from_lead_id = lead.id) as site_count,
           (select count(*)::integer from app.crm_lead_command_records where sandbox_id = lead.sandbox_id and lead_id = lead.id and command_key = 'convert') as command_count
         from app.crm_leads lead
         where lead.sandbox_id = $1 and lead.id = $2`,
        [session.sandboxId, lead.id],
      );
      expect(rolledBack.rows).toEqual([
        {
          version: lead.version,
          stage: "qualified",
          conversion_count: 0,
          customer_count: 0,
          contact_count: 0,
          site_count: 0,
          command_count: 0,
        },
      ]);
    } finally {
      await fixture.adminPool.query(`
        drop trigger if exists test_fail_crm_conversion_audit on app.crm_lead_audit_events;
        drop function if exists app.test_fail_crm_conversion_audit();
      `);
    }

    const retry = await submitConversion(
      session,
      lead,
      idempotencyKey,
      relationship,
    );
    expect(retry.status).toBe(200);
    await expect(retry.json()).resolves.toMatchObject({
      replayed: false,
      lead: { stage: "converted", version: lead.version + 1 },
    });
  });

  it("沙箱重置后重新生成线索与客户关系，并仍可原子转化", async () => {
    const original = await createSalesSession();
    const resetResponse = await fetch(
      `${apiServer.baseUrl}/api/sandboxes/reset`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: original.cookie,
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
    const resetSession: SandboxSession = {
      cookie: resetResponse.headers.get("set-cookie")?.split(";", 1)[0] ?? "",
      csrfToken: reset.csrfToken,
      identityRevision: reset.identityRevision,
      sandboxId: reset.sandboxId,
    };

    const lead = await qualifiedLead(resetSession);
    expect(lead).toBeDefined();
    const customersResponse = await fetch(
      `${apiServer.baseUrl}/api/customers`,
      {
        headers: { cookie: resetSession.cookie },
      },
    );
    expect(customersResponse.status).toBe(200);
    await expect(customersResponse.json()).resolves.toMatchObject({
      customers: [
        expect.objectContaining({ displayName: "锦官里合成客户" }),
        expect.objectContaining({ displayName: "青城云栖里民宿" }),
      ],
    });

    const conversionResponse = await submitConversion(
      resetSession,
      lead,
      randomUUID(),
      newPersonalRelationship("51"),
    );
    expect(conversionResponse.status).toBe(200);
    await expect(conversionResponse.json()).resolves.toMatchObject({
      replayed: false,
      lead: { id: lead.id, stage: "converted" },
      relationship: {
        customer: { displayName: "合成个人客户 51" },
        contact: { portalAccess: false },
        site: { name: "个人停车位 51" },
      },
    });
  });
});
