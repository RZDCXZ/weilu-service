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

describe("线索显式命令事实链 HTTP 接口", () => {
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

  it("销售可按唯一负责人、阶段和下一步期限查询真实线索与可下钻计数", async () => {
    const session = await createSalesSession();
    const response = await fetch(
      `${apiServer.baseUrl}/api/leads?owner=sales&stage=contacted&next=overdue`,
      { headers: { cookie: session.cookie } },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    const payload = await response.json();
    expect(payload.identity).toMatchObject({
      identityKey: "sales",
      displayName: "林夏",
      identityRevision: session.identityRevision,
    });
    expect(payload.filters).toEqual({
      owner: "sales",
      stage: "contacted",
      next: "overdue",
    });
    expect(payload.summary).toMatchObject({
      all: 18,
      matching: payload.leads.length,
      overdue: expect.any(Number),
      dueToday: expect.any(Number),
    });
    expect(payload.leads.length).toBeGreaterThan(0);
    expect(
      payload.leads.every(
        (lead: { owner: { key: string }; stage: string; nextStepAt: string }) =>
          lead.owner.key === "sales" &&
          lead.stage === "contacted" &&
          new Date(lead.nextStepAt).getTime() <
            new Date(payload.asOf).getTime(),
      ),
    ).toBe(true);
  });

  it("主演示线索保留既有跟进、唯一负责人历史和从新建到已合格的阶段事实", async () => {
    const session = await createSalesSession();
    const listResponse = await fetch(
      `${apiServer.baseUrl}/api/leads?stage=qualified`,
      { headers: { cookie: session.cookie } },
    );
    const list = await listResponse.json();
    const primaryLead = list.leads.find(
      (lead: { organizationName: string }) =>
        lead.organizationName === "青城云栖里民宿",
    );
    expect(primaryLead).toBeDefined();

    const detailResponse = await fetch(
      `${apiServer.baseUrl}/api/leads/${primaryLead.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(detailResponse.status).toBe(200);
    const detail = await detailResponse.json();
    expect(detail.lead).toMatchObject({
      organizationName: "青城云栖里民宿",
      stage: "qualified",
      owner: { key: "sales", displayName: "林夏" },
    });
    expect(detail.followUps).toEqual([
      expect.objectContaining({
        communicationFact: expect.any(String),
        outcome: expect.any(String),
        nextStep: expect.any(String),
      }),
      expect.objectContaining({
        communicationFact: expect.any(String),
        outcome: expect.any(String),
        nextStep: expect.any(String),
      }),
    ]);
    expect(detail.ownerHistory).toHaveLength(1);
    expect(
      detail.stageHistory.map((event: { toStage: string }) => event.toStage),
    ).toEqual(["new", "contacted", "qualified"]);
    expect(detail.timeline.length).toBeGreaterThanOrEqual(4);
  });

  it("销售创建线索时原子形成唯一负责人、初始阶段、业务时间线和内部审计", async () => {
    const session = await createSalesSession();
    const idempotencyKey = randomUUID();
    const nextStepAt = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const body = {
      identityRevision: session.identityRevision,
      idempotencyKey,
      organizationName: "合成资料 · 东安湖社区中心",
      contactName: "宁女士",
      region: "成都 · 龙泉驿",
      installationNeed: "公共停车区安装 4 台 7kW 交流充电设备",
      source: "官网咨询",
      ownerKey: "sales",
      nextStep: "确认物业配电资料",
      nextStepAt,
    };
    const submit = (payload: Record<string, unknown>) =>
      fetch(`${apiServer.baseUrl}/api/leads`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: session.cookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": session.csrfToken,
        },
        body: JSON.stringify(payload),
      });

    const concurrentResponses = await Promise.all([submit(body), submit(body)]);
    expect(
      concurrentResponses.map((response) => response.status).sort(),
    ).toEqual([200, 201]);
    const concurrentResults = await Promise.all(
      concurrentResponses.map((response) => response.json()),
    );
    const created = concurrentResults.find(
      (result: { replayed: boolean }) => !result.replayed,
    );
    expect(created).toBeDefined();
    expect(created).toMatchObject({
      replayed: false,
      lead: {
        reference: expect.stringMatching(/^LEAD-\d{8}-\d{3}$/),
        organizationName: body.organizationName,
        stage: "new",
        owner: { key: "sales", displayName: "林夏" },
        nextStep: body.nextStep,
        version: 1,
      },
    });

    const replayResponse = await submit(body);
    expect(replayResponse.status).toBe(200);
    await expect(replayResponse.json()).resolves.toMatchObject({
      replayed: true,
      completedAt: created.completedAt,
      lead: { id: created.lead.id, reference: created.lead.reference },
    });

    const detailResponse = await fetch(
      `${apiServer.baseUrl}/api/leads/${created.lead.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(detailResponse.status).toBe(200);
    await expect(detailResponse.json()).resolves.toMatchObject({
      lead: { id: created.lead.id, version: 1 },
      ownerHistory: [
        expect.objectContaining({
          toOwner: { key: "sales", displayName: "林夏" },
          reason: "创建线索时指定负责人",
        }),
      ],
      stageHistory: [
        expect.objectContaining({ fromStage: null, toStage: "new" }),
      ],
      followUps: [],
      timeline: [
        expect.objectContaining({
          eventKey: "lead-created",
          correlationNumber: expect.stringMatching(/^CRM-[A-F0-9]{12}$/),
        }),
      ],
    });

    const committed = await fixture.adminPool.query(
      `select
         (select count(*)::integer from app.crm_lead_timeline_events where sandbox_id = $1 and lead_id = $2) as timeline_count,
         (select count(*)::integer from app.crm_lead_audit_events where sandbox_id = $1 and lead_id = $2 and outcome = 'allowed') as audit_count,
         (select count(*)::integer from app.crm_lead_owner_events where sandbox_id = $1 and lead_id = $2) as owner_count`,
      [session.sandboxId, created.lead.id],
    );
    expect(committed.rows).toEqual([
      { timeline_count: 1, audit_count: 1, owner_count: 1 },
    ]);
    const audit = await fixture.adminPool.query(
      `select
         identity_key,
         role_snapshot,
         action_key,
         allowed_diff,
         reason,
         correlation_number,
         idempotency_key,
         safe_metadata
       from app.crm_lead_audit_events
       where sandbox_id = $1 and lead_id = $2`,
      [session.sandboxId, created.lead.id],
    );
    expect(audit.rows).toEqual([
      expect.objectContaining({
        identity_key: "sales",
        role_snapshot: "销售",
        action_key: "create-lead",
        allowed_diff: expect.objectContaining({
          stage: { from: null, to: "new" },
          ownerKey: { from: null, to: "sales" },
        }),
        reason: "创建安装需求线索",
        correlation_number: expect.stringMatching(/^CRM-[A-F0-9]{12}$/),
        idempotency_key: idempotencyKey,
        safe_metadata: {
          identityRevision: session.identityRevision,
        },
      }),
    ]);
  });

  it("销售通过跟进、变更负责人、推进阶段和标记丢失命令追加完整事实链", async () => {
    const session = await createSalesSession();
    const createResponse = await fetch(`${apiServer.baseUrl}/api/leads`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: session.cookie,
        origin: apiServer.baseUrl,
        "x-weilu-csrf-token": session.csrfToken,
      },
      body: JSON.stringify({
        identityRevision: session.identityRevision,
        idempotencyKey: randomUUID(),
        organizationName: "合成资料 · 锦城社区",
        contactName: "乔女士",
        region: "成都 · 锦江",
        installationNeed: "经营停车区安装 3 台交流充电设备",
        source: "客户转介",
        ownerKey: "sales",
        nextStep: "首次需求沟通",
        nextStepAt: new Date(Date.now() + 86_400_000).toISOString(),
      }),
    });
    const created = await createResponse.json();
    const leadId = created.lead.id as string;

    const command = (
      commandKey: string,
      expectedVersion: number,
      payload: Record<string, unknown>,
    ) =>
      fetch(`${apiServer.baseUrl}/api/leads/${leadId}/commands/${commandKey}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: session.cookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": session.csrfToken,
        },
        body: JSON.stringify({
          expectedVersion,
          identityRevision: session.identityRevision,
          idempotencyKey: randomUUID(),
          ...payload,
        }),
      });

    const happenedAt = new Date().toISOString();
    const nextStepAt = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const followUpResponse = await command("record-follow-up", 1, {
      occurredAt: happenedAt,
      communicationFact: "客户确认停车区具备独立配电间，并提供合成容量资料。",
      outcome: "资料齐全，可继续确认现场条件。",
      nextStep: "安排容量预评估",
      nextStepAt,
    });
    expect(followUpResponse.status).toBe(200);
    await expect(followUpResponse.json()).resolves.toMatchObject({
      replayed: false,
      lead: { id: leadId, version: 2, nextStep: "安排容量预评估" },
    });

    const ownerResponse = await command("change-owner", 2, {
      targetOwnerKey: "sales-liang",
      reason: "按区域轮值交由梁悦继续推进",
    });
    expect(ownerResponse.status).toBe(200);
    await expect(ownerResponse.json()).resolves.toMatchObject({
      lead: {
        version: 3,
        owner: { key: "sales-liang", displayName: "梁悦" },
      },
    });

    const contactedResponse = await command("advance-stage", 3, {
      targetStage: "contacted",
    });
    expect(contactedResponse.status).toBe(200);
    await expect(contactedResponse.json()).resolves.toMatchObject({
      lead: { version: 4, stage: "contacted" },
    });

    const qualifiedResponse = await command("advance-stage", 4, {
      targetStage: "qualified",
    });
    expect(qualifiedResponse.status).toBe(200);
    await expect(qualifiedResponse.json()).resolves.toMatchObject({
      lead: { version: 5, stage: "qualified" },
    });

    const lostResponse = await command("mark-lost", 5, {
      reason: "客户决定本年度暂停停车区改造",
    });
    expect(lostResponse.status).toBe(200);
    await expect(lostResponse.json()).resolves.toMatchObject({
      lead: {
        version: 6,
        stage: "lost",
        lossReason: "客户决定本年度暂停停车区改造",
      },
    });

    const detailResponse = await fetch(
      `${apiServer.baseUrl}/api/leads/${leadId}`,
      { headers: { cookie: session.cookie } },
    );
    const detail = await detailResponse.json();
    expect(detail.followUps).toEqual([
      expect.objectContaining({
        occurredAt: happenedAt,
        communicationFact: "客户确认停车区具备独立配电间，并提供合成容量资料。",
        outcome: "资料齐全，可继续确认现场条件。",
        nextStep: "安排容量预评估",
        nextStepAt,
      }),
    ]);
    expect(detail.ownerHistory).toHaveLength(2);
    expect(
      detail.stageHistory.map((event: { toStage: string }) => event.toStage),
    ).toEqual(["new", "contacted", "qualified", "lost"]);
    expect(detail.timeline).toHaveLength(6);
  });

  it("非法转换、陈旧版本、不同载荷重试和非销售身份都不能静默覆盖线索", async () => {
    const session = await createSalesSession();
    const listResponse = await fetch(
      `${apiServer.baseUrl}/api/leads?owner=sales&stage=new`,
      { headers: { cookie: session.cookie } },
    );
    const list = await listResponse.json();
    const lead = list.leads[0];

    const genericPatchResponse = await fetch(
      `${apiServer.baseUrl}/api/leads/${lead.id}`,
      {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          cookie: session.cookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": session.csrfToken,
        },
        body: JSON.stringify({ status: "qualified" }),
      },
    );
    expect(genericPatchResponse.status).toBe(404);

    const command = (
      commandKey: string,
      body: Record<string, unknown>,
      identityRevision = session.identityRevision,
    ) =>
      fetch(
        `${apiServer.baseUrl}/api/leads/${lead.id}/commands/${commandKey}`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: session.cookie,
            origin: apiServer.baseUrl,
            "x-weilu-csrf-token": session.csrfToken,
          },
          body: JSON.stringify({ identityRevision, ...body }),
        },
      );

    const illegalResponse = await command("advance-stage", {
      expectedVersion: lead.version,
      idempotencyKey: randomUUID(),
      targetStage: "qualified",
    });
    expect(illegalResponse.status).toBe(409);
    await expect(illegalResponse.json()).resolves.toMatchObject({
      error: "invalid_transition",
    });

    const idempotencyKey = randomUUID();
    const followUpBody = {
      expectedVersion: lead.version,
      idempotencyKey,
      occurredAt: new Date().toISOString(),
      communicationFact: "已与联系人核对安装数量和停车区使用安排。",
      outcome: "客户同意继续补充物业资料。",
      nextStep: "收集物业资料",
      nextStepAt: new Date(Date.now() + 86_400_000).toISOString(),
    };
    const firstResponse = await command("record-follow-up", followUpBody);
    expect(firstResponse.status).toBe(200);
    const first = await firstResponse.json();
    expect(first).toMatchObject({ replayed: false, lead: { version: 2 } });

    const replayResponse = await command("record-follow-up", followUpBody);
    expect(replayResponse.status).toBe(200);
    await expect(replayResponse.json()).resolves.toMatchObject({
      replayed: true,
      completedAt: first.completedAt,
      lead: { version: 2 },
    });

    const mismatchedRetry = await command("record-follow-up", {
      ...followUpBody,
      communicationFact: "试图用相同幂等键改变沟通事实。",
    });
    expect(mismatchedRetry.status).toBe(409);
    await expect(mismatchedRetry.json()).resolves.toMatchObject({
      error: "idempotency_payload_mismatch",
    });

    const staleResponse = await command("advance-stage", {
      expectedVersion: lead.version,
      idempotencyKey: randomUUID(),
      targetStage: "contacted",
    });
    expect(staleResponse.status).toBe(409);
    await expect(staleResponse.json()).resolves.toMatchObject({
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

    const deniedList = await fetch(`${apiServer.baseUrl}/api/leads`, {
      headers: { cookie: session.cookie },
    });
    expect(deniedList.status).toBe(403);

    const deniedCommand = await command(
      "advance-stage",
      {
        expectedVersion: 2,
        idempotencyKey: randomUUID(),
        targetStage: "contacted",
      },
      switched.identityRevision,
    );
    expect(deniedCommand.status).toBe(403);
    await expect(deniedCommand.json()).resolves.toMatchObject({
      error: "action_forbidden",
    });

    const stored = await fixture.adminPool.query(
      `select version, stage from app.crm_leads where sandbox_id = $1 and id = $2`,
      [session.sandboxId, lead.id],
    );
    expect(stored.rows).toEqual([{ version: 2, stage: "new" }]);
  });

  it("审计写入失败时业务状态、跟进、时间线和幂等记录全部回滚并可安全重试", async () => {
    const session = await createSalesSession();
    const listResponse = await fetch(
      `${apiServer.baseUrl}/api/leads?owner=sales&stage=new`,
      { headers: { cookie: session.cookie } },
    );
    const list = await listResponse.json();
    const lead = list.leads[0];
    const idempotencyKey = randomUUID();
    const body = {
      expectedVersion: lead.version,
      identityRevision: session.identityRevision,
      idempotencyKey,
      occurredAt: new Date().toISOString(),
      communicationFact: "客户确认计划安装数量，等待物业资料。",
      outcome: "继续推进资料收集。",
      nextStep: "收集物业资料",
      nextStepAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
    };
    const submit = () =>
      fetch(
        `${apiServer.baseUrl}/api/leads/${lead.id}/commands/record-follow-up`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: session.cookie,
            origin: apiServer.baseUrl,
            "x-weilu-csrf-token": session.csrfToken,
          },
          body: JSON.stringify(body),
        },
      );

    await fixture.adminPool.query(`
      create function app.test_fail_crm_lead_audit()
      returns trigger
      language plpgsql
      as $$
      begin
        raise exception 'TEST_CRM_LEAD_AUDIT_FAILURE';
      end
      $$;

      create trigger test_fail_crm_lead_audit
      before insert on app.crm_lead_audit_events
      for each statement execute function app.test_fail_crm_lead_audit();
    `);

    try {
      const failedResponse = await submit();
      expect(failedResponse.status).toBe(503);
      await expect(failedResponse.json()).resolves.toMatchObject({
        error: "lead_command_failed",
        correlationId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      });

      const rolledBack = await fixture.adminPool.query(
        `select
           lead.version,
           (select count(*)::integer from app.crm_lead_follow_ups where sandbox_id = lead.sandbox_id and lead_id = lead.id) as follow_up_count,
           (select count(*)::integer from app.crm_lead_timeline_events where sandbox_id = lead.sandbox_id and lead_id = lead.id) as timeline_count,
           (select count(*)::integer from app.crm_lead_command_records where sandbox_id = lead.sandbox_id and lead_id = lead.id) as command_count
         from app.crm_leads lead
         where lead.sandbox_id = $1 and lead.id = $2`,
        [session.sandboxId, lead.id],
      );
      expect(rolledBack.rows).toEqual([
        {
          version: 1,
          follow_up_count: 0,
          timeline_count: 0,
          command_count: 0,
        },
      ]);
    } finally {
      await fixture.adminPool.query(`
        drop trigger if exists test_fail_crm_lead_audit on app.crm_lead_audit_events;
        drop function if exists app.test_fail_crm_lead_audit();
      `);
    }

    const retryResponse = await submit();
    expect(retryResponse.status).toBe(200);
    await expect(retryResponse.json()).resolves.toMatchObject({
      replayed: false,
      lead: { id: lead.id, version: 2 },
    });
  });

  it("线索详情和命令对另一沙箱的对象统一表现为不存在", async () => {
    const own = await createSalesSession();
    const other = await createSalesSession();
    const otherListResponse = await fetch(`${apiServer.baseUrl}/api/leads`, {
      headers: { cookie: other.cookie },
    });
    const otherList = await otherListResponse.json();
    const otherLead = otherList.leads[0];

    const detailResponse = await fetch(
      `${apiServer.baseUrl}/api/leads/${otherLead.id}`,
      { headers: { cookie: own.cookie } },
    );
    expect(detailResponse.status).toBe(404);
    await expect(detailResponse.json()).resolves.toMatchObject({
      error: "lead_not_found",
      message: "线索不存在或不在当前身份可见范围内",
    });

    const commandResponse = await fetch(
      `${apiServer.baseUrl}/api/leads/${otherLead.id}/commands/advance-stage`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: own.cookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": own.csrfToken,
        },
        body: JSON.stringify({
          expectedVersion: otherLead.version,
          identityRevision: own.identityRevision,
          idempotencyKey: randomUUID(),
          targetStage: "contacted",
        }),
      },
    );
    expect(commandResponse.status).toBe(404);
    await expect(commandResponse.json()).resolves.toMatchObject({
      error: "lead_not_found",
    });
  });
});
