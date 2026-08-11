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
  requestId: string;
  sandboxId: string;
};

describe("版本化安装合同 HTTP 接口", () => {
  let fixture: PostgresFixture;
  let apiServer: ApiServer;
  let controlledNow = new Date();

  beforeEach(() => {
    controlledNow = new Date();
  });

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
        now: () => controlledNow,
      }).fetch,
    );
  });

  afterAll(async () => {
    await apiServer?.stop();
    await fixture?.stop();
  });

  async function createSession() {
    const requestId = randomUUID();
    const response = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: apiServer.baseUrl,
      },
      body: JSON.stringify({ mode: "full", requestId }),
    });
    expect(response.status).toBe(201);
    const payload = await response.json();
    return {
      cookie: response.headers.get("set-cookie")?.split(";", 1)[0] ?? "",
      csrfToken: payload.csrfToken,
      identityRevision: payload.identityRevision,
      requestId,
      sandboxId: payload.sandboxId,
    } satisfies SandboxSession;
  }

  async function switchIdentity(
    session: SandboxSession,
    identityKey: "sales" | "customer_admin" | "customer_operator",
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
    return payload;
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
      body: JSON.stringify(body),
    });
  }

  async function firstContract(session: SandboxSession) {
    const response = await fetch(
      `${apiServer.baseUrl}/api/installation-contracts`,
      { headers: { cookie: session.cookie } },
    );
    expect(response.status).toBe(200);
    const payload = await response.json();
    return payload.contracts[0];
  }

  it("销售读取冻结 V3、历史版本与确切可安装勘察引用", async () => {
    const session = await createSession();

    const listResponse = await fetch(
      `${apiServer.baseUrl}/api/installation-contracts`,
      { headers: { cookie: session.cookie } },
    );
    expect(listResponse.status).toBe(200);
    const list = await listResponse.json();
    expect(list.contracts).toHaveLength(2);
    const currentProposal = list.contracts.find(
      (contract: { reference: string }) =>
        /^ICV-\d{8}-003$/.test(contract.reference),
    );
    expect(currentProposal).toMatchObject({
      reference: expect.stringMatching(/^ICV-\d{8}-003$/),
      customer: { key: "qingcheng-yunqili", displayName: "青城云栖里民宿" },
      site: { name: "青城云栖里民宿停车区" },
      currentVersion: {
        versionNumber: 3,
        status: "sent",
        totalAmountMinor: 3_280_000,
        currency: "CNY",
      },
    });

    const detailResponse = await fetch(
      `${apiServer.baseUrl}/api/installation-contracts/${currentProposal!.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(detailResponse.status).toBe(200);
    const detail = await detailResponse.json();
    expect(detail.currentVersion).toMatchObject({
      versionNumber: 3,
      status: "sent",
      frozen: true,
      validForDays: 7,
      surveyVersion: {
        versionNumber: 1,
        result: "installable",
        immutable: true,
      },
      items: [
        {
          itemType: "product",
          productModel: "MC-AC7",
          description: "7kW 壁挂式交流充电设备",
          quantity: 4,
          unitPriceMinor: 600_000,
          lineTotalMinor: 2_400_000,
        },
        {
          itemType: "installation_service",
          description: "标准安装服务",
          quantity: 4,
          unitPriceMinor: 150_000,
          lineTotalMinor: 600_000,
        },
        {
          itemType: "extra_construction",
          description: "停车区防撞与线路额外施工",
          quantity: 1,
          unitPriceMinor: 280_000,
          lineTotalMinor: 280_000,
        },
      ],
      totalAmountMinor: 3_280_000,
      currency: "CNY",
    });
    expect(
      detail.history.map(
        (version: { versionNumber: number }) => version.versionNumber,
      ),
    ).toEqual([3, 2, 1]);
    expect(new Date(detail.currentVersion.expiresAt).getTime()).toBe(
      new Date(detail.currentVersion.sentAt).getTime() +
        7 * 24 * 60 * 60 * 1000,
    );
  });

  it("销售撤回冻结版本后以新草稿修改范围并重新发送七日版本", async () => {
    const session = await createSession();
    const contract = await firstContract(session);
    const v3 = contract.currentVersion;

    const withdrawResponse = await jsonCommand(
      session,
      `/api/installation-contracts/${contract.id}/commands/withdraw`,
      {
        identityRevision: session.identityRevision,
        expectedVersion: v3.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(withdrawResponse.status).toBe(200);
    const withdrawn = await withdrawResponse.json();
    expect(withdrawn.version).toMatchObject({
      id: v3.id,
      versionNumber: 3,
      status: "withdrawn",
      stateVersion: v3.stateVersion + 1,
    });

    const replayResponse = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: apiServer.baseUrl,
      },
      body: JSON.stringify({ mode: "full", requestId: session.requestId }),
    });
    expect(replayResponse.status).toBe(200);
    await expect(replayResponse.json()).resolves.toMatchObject({
      sandboxId: session.sandboxId,
      replayed: true,
    });
    await expect(firstContract(session)).resolves.toMatchObject({
      currentVersion: { versionNumber: 3, status: "withdrawn" },
    });

    const createVersionResponse = await jsonCommand(
      session,
      `/api/installation-contracts/${contract.id}/commands/create-version`,
      {
        identityRevision: session.identityRevision,
        expectedVersion: withdrawn.version.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(createVersionResponse.status).toBe(201);
    const created = await createVersionResponse.json();
    expect(created.version).toMatchObject({
      versionNumber: 4,
      stateVersion: 1,
      status: "draft",
      frozen: false,
      totalAmountMinor: 3_280_000,
    });

    await switchIdentity(session, "customer_admin");
    const customerListContract = await firstContract(session);
    expect(customerListContract.currentVersion).toMatchObject({
      versionNumber: 3,
      status: "withdrawn",
    });
    const customerDetailResponse = await fetch(
      `${apiServer.baseUrl}/api/installation-contracts/${contract.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(customerDetailResponse.status).toBe(200);
    const customerDetail = await customerDetailResponse.json();
    expect(customerDetail.currentVersion).toMatchObject({
      versionNumber: 3,
      status: "withdrawn",
    });
    expect(
      customerDetail.history.map(
        (version: { versionNumber: number }) => version.versionNumber,
      ),
    ).toEqual([3, 2, 1]);
    expect(
      customerDetail.timeline.map(
        (event: { eventKey: string }) => event.eventKey,
      ),
    ).not.toContain("contract-version-created");
    await switchIdentity(session, "sales");

    const movableDraftItemId = randomUUID();
    await fixture.adminPool.query(
      `insert into app.installation_contract_items (
         sandbox_id, id, contract_version_id, sort_order, item_type,
         product_model, description, quantity, unit_price_minor
       ) values ($1, $2, $3, 4, 'extra_construction', null, '草稿临时施工项', 1, 1)`,
      [session.sandboxId, movableDraftItemId, created.version.id],
    );
    await expect(
      fixture.adminPool.query(
        `update app.installation_contract_items
         set contract_version_id = $1
         where sandbox_id = $2 and id = $3`,
        [v3.id, session.sandboxId, movableDraftItemId],
      ),
    ).rejects.toThrow(/WEILU_INSTALLATION_CONTRACT_VERSION_FROZEN/);

    const changedItems = [
      {
        itemType: "product",
        productModel: "MC-AC7",
        description: "7kW 壁挂式交流充电设备",
        quantity: 5,
        unitPriceMinor: 600_000,
      },
      {
        itemType: "installation_service",
        productModel: null,
        description: "标准安装服务",
        quantity: 5,
        unitPriceMinor: 150_000,
      },
      {
        itemType: "extra_construction",
        productModel: null,
        description: "停车区防撞、线路与新增车位施工",
        quantity: 1,
        unitPriceMinor: 300_000,
      },
    ];
    const wrongSurveyResponse = await jsonCommand(
      session,
      `/api/installation-contracts/${contract.id}/commands/save-draft`,
      {
        identityRevision: session.identityRevision,
        expectedVersion: created.version.stateVersion,
        surveyVersionId: randomUUID(),
        items: changedItems,
      },
    );
    expect(wrongSurveyResponse.status).toBe(422);
    await expect(wrongSurveyResponse.json()).resolves.toMatchObject({
      error: "invalid_survey_reference",
    });

    const saveResponse = await jsonCommand(
      session,
      `/api/installation-contracts/${contract.id}/commands/save-draft`,
      {
        identityRevision: session.identityRevision,
        expectedVersion: created.version.stateVersion,
        surveyVersionId: created.version.surveyVersion.id,
        items: changedItems,
      },
    );
    expect(saveResponse.status).toBe(200);
    const saved = await saveResponse.json();
    expect(saved.version).toMatchObject({
      versionNumber: 4,
      stateVersion: 2,
      status: "draft",
      totalAmountMinor: 4_050_000,
    });

    const sendResponse = await jsonCommand(
      session,
      `/api/installation-contracts/${contract.id}/commands/send`,
      {
        identityRevision: session.identityRevision,
        expectedVersion: saved.version.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(sendResponse.status).toBe(200);
    const sent = await sendResponse.json();
    expect(sent.version).toMatchObject({
      versionNumber: 4,
      stateVersion: 3,
      status: "sent",
      frozen: true,
      totalAmountMinor: 4_050_000,
    });
    expect(new Date(sent.version.sentAt).getTime()).toBe(
      controlledNow.getTime(),
    );
    expect(new Date(sent.version.expiresAt).getTime()).toBe(
      controlledNow.getTime() + 7 * 24 * 60 * 60 * 1000,
    );

    await expect(
      fixture.adminPool.query(
        `update app.installation_contract_items
         set quantity = 6
         where sandbox_id = $1 and contract_version_id = $2`,
        [session.sandboxId, sent.version.id],
      ),
    ).rejects.toThrow(/WEILU_INSTALLATION_CONTRACT_VERSION_FROZEN/);
    await expect(
      fixture.adminPool.query(
        `update app.installation_contract_versions
         set status = 'draft', sent_at = null, expires_at = null,
             state_version = state_version + 1
         where sandbox_id = $1 and id = $2`,
        [session.sandboxId, sent.version.id],
      ),
    ).rejects.toThrow(/WEILU_INSTALLATION_CONTRACT_VERSION_FROZEN/);
    await expect(
      fixture.adminPool.query(
        `insert into app.installation_contract_items (
           sandbox_id, id, contract_version_id, sort_order, item_type,
           product_model, description, quantity, unit_price_minor
         ) values ($1, $2, $3, 4, 'extra_construction', null, '冻结后追加', 1, 1)`,
        [session.sandboxId, randomUUID(), sent.version.id],
      ),
    ).rejects.toThrow(/WEILU_INSTALLATION_CONTRACT_VERSION_FROZEN/);
    await expect(
      fixture.adminPool.query(
        `update app.installation_contract_versions
         set total_amount_minor = total_amount_minor + 1
         where sandbox_id = $1 and id = $2`,
        [session.sandboxId, sent.version.id],
      ),
    ).rejects.toThrow(/WEILU_INSTALLATION_CONTRACT_VERSION_FROZEN/);
  });

  it("客户操作员不能决定合同，管理员拒绝时校验当前版本并保留决定", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_operator");
    const contract = await firstContract(session);

    const operatorResponse = await jsonCommand(
      session,
      `/api/installation-contracts/${contract.id}/commands/reject`,
      {
        identityRevision: session.identityRevision,
        expectedVersion: contract.currentVersion.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(operatorResponse.status).toBe(403);
    await expect(operatorResponse.json()).resolves.toMatchObject({
      error: "action_forbidden",
    });

    await switchIdentity(session, "customer_admin");
    const staleResponse = await jsonCommand(
      session,
      `/api/installation-contracts/${contract.id}/commands/reject`,
      {
        identityRevision: session.identityRevision,
        expectedVersion: contract.currentVersion.stateVersion - 1,
        idempotencyKey: randomUUID(),
      },
    );
    expect(staleResponse.status).toBe(409);
    await expect(staleResponse.json()).resolves.toMatchObject({
      error: "version_conflict",
    });

    const rejectResponse = await jsonCommand(
      session,
      `/api/installation-contracts/${contract.id}/commands/reject`,
      {
        identityRevision: session.identityRevision,
        expectedVersion: contract.currentVersion.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(rejectResponse.status).toBe(200);
    const rejected = await rejectResponse.json();
    expect(rejected.version).toMatchObject({
      id: contract.currentVersion.id,
      status: "rejected",
      customerDecision: "rejected",
      decidedBy: {
        identityKey: "customer_admin",
        displayName: "周岚",
      },
    });

    const audit = await fixture.adminPool.query(
      `select identity_key, role_snapshot, action_key, outcome, reason_code
       from app.installation_contract_audit_events
       where sandbox_id = $1 and contract_id = $2
       order by occurred_at, outcome`,
      [session.sandboxId, contract.id],
    );
    expect(audit.rows).toEqual(
      expect.arrayContaining([
        {
          identity_key: "customer_operator",
          role_snapshot: "客户操作员",
          action_key: "reject",
          outcome: "denied",
          reason_code: "customer_admin_required",
        },
        expect.objectContaining({
          identity_key: "customer_admin",
          action_key: "reject",
          outcome: "allowed",
        }),
      ]),
    );
  });

  it("后台任务把七日后未决定版本推进为过期且可重入", async () => {
    const session = await createSession();
    const contract = await firstContract(session);
    const dueAt = new Date(controlledNow.getTime() - 1);
    await fixture.adminPool.query(
      `update app.installation_contract_versions
       set sent_at = $3::timestamptz - interval '7 days', expires_at = $3
       where sandbox_id = $1 and id = $2`,
      [session.sandboxId, contract.currentVersion.id, dueAt.toISOString()],
    );

    const firstJob = await fetch(
      `${apiServer.baseUrl}/api/jobs/installation-contract-expirations`,
      { method: "POST" },
    );
    expect(firstJob.status).toBe(200);
    await expect(firstJob.json()).resolves.toEqual({ expired: 1 });
    const repeatedJob = await fetch(
      `${apiServer.baseUrl}/api/jobs/installation-contract-expirations`,
      { method: "POST" },
    );
    expect(repeatedJob.status).toBe(200);
    await expect(repeatedJob.json()).resolves.toEqual({ expired: 0 });

    const expiredContract = await firstContract(session);
    expect(expiredContract.currentVersion.status).toBe("expired");
    await switchIdentity(session, "customer_admin");
    const confirmation = await jsonCommand(
      session,
      `/api/installation-contracts/${contract.id}/commands/confirm`,
      {
        identityRevision: session.identityRevision,
        expectedVersion: expiredContract.currentVersion.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(confirmation.status).toBe(409);
    await expect(confirmation.json()).resolves.toMatchObject({
      error: "invalid_transition",
    });
  });

  it("确认原子激活合同、创建唯一安装项目并以同键返回原结果", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_admin");
    const contract = await firstContract(session);
    const idempotencyKey = randomUUID();
    const payload = {
      identityRevision: session.identityRevision,
      expectedVersion: contract.currentVersion.stateVersion,
      idempotencyKey,
    };

    const firstResponse = await jsonCommand(
      session,
      `/api/installation-contracts/${contract.id}/commands/confirm`,
      payload,
    );
    expect(firstResponse.status).toBe(200);
    const first = await firstResponse.json();
    expect(first).toMatchObject({
      replayed: false,
      contract: {
        id: contract.id,
        status: "active",
        activeVersionId: contract.currentVersion.id,
      },
      version: {
        id: contract.currentVersion.id,
        status: "confirmed",
        customerDecision: "confirmed",
      },
      project: {
        customerKey: "qingcheng-yunqili",
        siteId: contract.site.id,
        contractId: contract.id,
        contractVersionId: contract.currentVersion.id,
        status: "pending_schedule",
      },
    });

    const replayResponse = await jsonCommand(
      session,
      `/api/installation-contracts/${contract.id}/commands/confirm`,
      payload,
    );
    expect(replayResponse.status).toBe(200);
    const replay = await replayResponse.json();
    expect(replay).toMatchObject({
      replayed: true,
      project: { id: first.project.id },
      version: { id: first.version.id, status: "confirmed" },
    });

    const facts = await fixture.adminPool.query(
      `select
         (select count(*)::integer from app.installation_projects where sandbox_id = $1 and contract_id = $2) as projects,
         (select count(*)::integer from app.installation_contract_audit_events where sandbox_id = $1 and contract_id = $2 and action_key = 'confirm' and outcome = 'allowed') as audits,
         (select count(*)::integer from app.installation_contract_timeline_events where sandbox_id = $1 and contract_id = $2 and event_key = 'contract-version-confirmed') as timeline_events`,
      [session.sandboxId, contract.id],
    );
    expect(facts.rows).toEqual([
      { projects: 1, audits: 1, timeline_events: 1 },
    ]);
  });

  it("两个并发确认只有一个成功且只创建一个安装项目", async () => {
    const session = await createSession();
    await switchIdentity(session, "customer_admin");
    const contract = await firstContract(session);
    const confirm = (idempotencyKey: string) =>
      jsonCommand(
        session,
        `/api/installation-contracts/${contract.id}/commands/confirm`,
        {
          identityRevision: session.identityRevision,
          expectedVersion: contract.currentVersion.stateVersion,
          idempotencyKey,
        },
      );

    const responses = await Promise.all([
      confirm(randomUUID()),
      confirm(randomUUID()),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([
      200, 409,
    ]);
    const projectCount = await fixture.adminPool.query(
      `select count(*)::integer as count
       from app.installation_projects
       where sandbox_id = $1 and contract_id = $2`,
      [session.sandboxId, contract.id],
    );
    expect(projectCount.rows).toEqual([{ count: 1 }]);
  });
});
