import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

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

describe("安装变更与受控资料更正 HTTP 接口", () => {
  let fixture: PostgresFixture;
  let apiServer: ApiServer;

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
      }).fetch,
    );
  });

  afterAll(async () => {
    await apiServer?.stop();
    await fixture?.stop();
  });

  async function createSession() {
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
    } satisfies SandboxSession;
  }

  async function switchIdentity(
    session: SandboxSession,
    identityKey:
      | "sales"
      | "dispatch"
      | "engineer"
      | "supervisor"
      | "customer_admin"
      | "customer_operator",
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

  async function createActiveProject(session: SandboxSession) {
    const contractsResponse = await fetch(
      `${apiServer.baseUrl}/api/installation-contracts`,
      { headers: { cookie: session.cookie } },
    );
    expect(contractsResponse.status).toBe(200);
    const contracts = await contractsResponse.json();
    const contract = contracts.contracts[0];
    await switchIdentity(session, "customer_admin");
    const confirmationResponse = await jsonCommand(
      session,
      `/api/installation-contracts/${contract.id}/commands/confirm`,
      {
        expectedVersion: contract.currentVersion.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(confirmationResponse.status).toBe(200);
    const confirmed = await confirmationResponse.json();
    const projectResponse = await fetch(
      `${apiServer.baseUrl}/api/installation-projects/${confirmed.project.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(projectResponse.status).toBe(200);
    return (await projectResponse.json()) as {
      id: string;
      stateVersion: number;
    };
  }

  async function proposeChange(
    session: SandboxSession,
    project: { id: string; stateVersion: number },
    overrides: Partial<{
      proposedModel: string;
      proposedQuantity: number;
      proposedLocation: string;
      reason: string;
    }> = {},
  ) {
    const response = await jsonCommand(session, "/api/installation-changes", {
      projectId: project.id,
      expectedProjectVersion: project.stateVersion,
      idempotencyKey: randomUUID(),
      proposedModel: "MC-AC7",
      proposedQuantity: 3,
      proposedLocation: "青城云栖里民宿停车区",
      reason: "客户确认减少一台设备，安装位置保持原合同站点不变。",
      ...overrides,
    });
    expect(response.status, JSON.stringify(await response.clone().json())).toBe(
      201,
    );
    return (await response.json()).change;
  }

  it("客户管理员与主管可按任一顺序分别确认，最终只更新安装范围投影", async () => {
    const session = await createSession();
    const project = await createActiveProject(session);

    let change = await proposeChange(session, project);
    const customerQueue = await fetch(
      `${apiServer.baseUrl}/api/installation-changes`,
      { headers: { cookie: session.cookie } },
    );
    expect(customerQueue.status).toBe(200);
    await expect(customerQueue.json()).resolves.toMatchObject({
      changes: [expect.objectContaining({ id: change.id, status: "pending" })],
    });
    expect(change).toMatchObject({
      status: "pending",
      requiresReinspection: false,
      originalScope: {
        productModel: "MC-AC7",
        quantity: 4,
        location: "青城云栖里民宿停车区",
      },
      proposedScope: {
        productModel: "MC-AC7",
        quantity: 3,
        location: "青城云栖里民宿停车区",
      },
      decisions: { customer: null, supervisor: null },
    });

    await switchIdentity(session, "supervisor");
    const supervisorResponse = await jsonCommand(
      session,
      `/api/installation-changes/${change.id}/commands/supervisor-approve`,
      {
        expectedVersion: change.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(supervisorResponse.status).toBe(200);
    change = (await supervisorResponse.json()).change;
    expect(change).toMatchObject({
      status: "pending",
      decisions: {
        customer: null,
        supervisor: { decision: "approved", identityKey: "supervisor" },
      },
    });

    await switchIdentity(session, "customer_admin");
    const customerResponse = await jsonCommand(
      session,
      `/api/installation-changes/${change.id}/commands/customer-confirm`,
      {
        expectedVersion: change.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(customerResponse.status).toBe(200);
    const result = await customerResponse.json();
    expect(result.change).toMatchObject({
      status: "approved",
      decisions: {
        customer: { decision: "approved", identityKey: "customer_admin" },
        supervisor: { decision: "approved", identityKey: "supervisor" },
      },
    });
    expect(result.project).toMatchObject({
      contractScope: {
        plannedDevices: [{ productModel: "MC-AC7", quantity: 4 }],
      },
      plannedDevices: [{ productModel: "MC-AC7", quantity: 3 }],
    });

    const immutableContract = await fixture.adminPool.query(
      `select item.quantity
       from app.installation_projects project
       join app.installation_contract_items item
         on item.sandbox_id = project.sandbox_id
        and item.contract_version_id = project.contract_version_id
        and item.item_type = 'product'
       where project.sandbox_id = $1 and project.id = $2`,
      [session.sandboxId, project.id],
    );
    expect(immutableContract.rows).toEqual([{ quantity: 4 }]);

    await switchIdentity(session, "dispatch");
    const optionsResponse = await fetch(
      `${apiServer.baseUrl}/api/installation-projects/${project.id}/scheduling-options`,
      { headers: { cookie: session.cookie } },
    );
    expect(optionsResponse.status).toBe(200);
    const scheduling = await optionsResponse.json();
    const scheduleResponse = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/schedule`,
      {
        expectedVersion: scheduling.project.stateVersion,
        idempotencyKey: randomUUID(),
        engineerKey: "chen-chuan",
        startsAt: scheduling.recommendedSlot.startsAt,
        endsAt: scheduling.recommendedSlot.endsAt,
      },
    );
    expect(scheduleResponse.status).toBe(200);
    let deliveryProject = (await scheduleResponse.json()).project;
    await switchIdentity(session, "engineer");
    const startResponse = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/start`,
      {
        expectedVersion: deliveryProject.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(startResponse.status).toBe(200);
    deliveryProject = (await startResponse.json()).project;

    for (let index = 1; index <= 3; index += 1) {
      const registerResponse = await jsonCommand(
        session,
        `/api/installation-projects/${project.id}/commands/register-device`,
        {
          expectedVersion: deliveryProject.stateVersion,
          idempotencyKey: randomUUID(),
          productModel: "MC-AC7",
          serialNumber: `T11-MCA7-${index}`,
          location: `民宿停车区 ${index} 号车位`,
          nameplateReference: `票据 11 铭牌照片 ${index}`,
        },
      );
      expect(registerResponse.status).toBe(201);
      deliveryProject = (await registerResponse.json()).project;
    }
    const overApprovedScope = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/register-device`,
      {
        expectedVersion: deliveryProject.stateVersion,
        idempotencyKey: randomUUID(),
        productModel: "MC-AC7",
        serialNumber: "T11-MCA7-4",
        location: "民宿停车区 4 号车位",
        nameplateReference: "票据 11 铭牌照片 4",
      },
    );
    expect(overApprovedScope.status).toBe(422);
    await expect(overApprovedScope.json()).resolves.toMatchObject({
      error: "contract_quantity_exceeded",
    });
  });

  it("双方不能互相代办，客户操作员被拒绝，任一方拒绝时安装范围不变", async () => {
    const session = await createSession();
    const project = await createActiveProject(session);
    let change = await proposeChange(session, project);

    const customerActsAsSupervisor = await jsonCommand(
      session,
      `/api/installation-changes/${change.id}/commands/supervisor-approve`,
      {
        expectedVersion: change.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(customerActsAsSupervisor.status).toBe(403);

    await switchIdentity(session, "supervisor");
    const supervisorActsAsCustomer = await jsonCommand(
      session,
      `/api/installation-changes/${change.id}/commands/customer-confirm`,
      {
        expectedVersion: change.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(supervisorActsAsCustomer.status).toBe(403);

    await switchIdentity(session, "customer_operator");
    const operatorQueue = await fetch(
      `${apiServer.baseUrl}/api/installation-changes`,
      { headers: { cookie: session.cookie } },
    );
    expect(operatorQueue.status).toBe(403);
    const operatorProposal = await jsonCommand(
      session,
      "/api/installation-changes",
      {
        projectId: project.id,
        expectedProjectVersion: project.stateVersion,
        idempotencyKey: randomUUID(),
        proposedModel: "MC-AC7",
        proposedQuantity: 2,
        proposedLocation: "青城云栖里民宿停车区",
        reason: "客户操作员不能代替管理员提出安装变更。",
      },
    );
    expect(operatorProposal.status).toBe(403);

    const deniedAudits = await fixture.adminPool.query(
      `select identity_key, action_key, outcome, reason_code
       from app.installation_change_audit_events
       where sandbox_id = $1 and change_id = $2 and outcome = 'denied'
       order by occurred_at, identity_key`,
      [session.sandboxId, change.id],
    );
    expect(deniedAudits.rows).toEqual([
      {
        identity_key: "customer_admin",
        action_key: "supervisor-approve",
        outcome: "denied",
        reason_code: "WEILU_INSTALLATION_CHANGE_ACCESS_FORBIDDEN",
      },
      {
        identity_key: "supervisor",
        action_key: "customer-confirm",
        outcome: "denied",
        reason_code: "WEILU_INSTALLATION_CHANGE_ACCESS_FORBIDDEN",
      },
    ]);

    await switchIdentity(session, "supervisor");
    const rejection = await jsonCommand(
      session,
      `/api/installation-changes/${change.id}/commands/supervisor-reject`,
      {
        expectedVersion: change.stateVersion,
        idempotencyKey: randomUUID(),
        reason: "变更理由不足，维持原安装范围。",
      },
    );
    expect(rejection.status).toBe(200);
    change = (await rejection.json()).change;
    expect(change).toMatchObject({
      status: "rejected",
      decisions: {
        customer: null,
        supervisor: { decision: "rejected", identityKey: "supervisor" },
      },
    });

    const projectResponse = await fetch(
      `${apiServer.baseUrl}/api/installation-projects/${project.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(projectResponse.status).toBe(200);
    await expect(projectResponse.json()).resolves.toMatchObject({
      stateVersion: project.stateVersion,
      plannedDevices: [{ productModel: "MC-AC7", quantity: 4 }],
    });
  });

  it("位置或增量变化必须先关联同站点的新可安装勘察版本，且旧新版本可追溯", async () => {
    const session = await createSession();
    const project = await createActiveProject(session);
    let change = await proposeChange(session, project, {
      proposedQuantity: 5,
      proposedLocation: "青城云栖里民宿东侧新停车区",
      reason: "新增一台设备并迁至东侧新停车区，需要重新核验安装条件。",
    });
    expect(change).toMatchObject({
      requiresReinspection: true,
      surveyRelationship: {
        originalVersion: { result: "installable", immutable: true },
        replacementVersion: null,
      },
    });
    const originalSurveyVersionId =
      change.surveyRelationship.originalVersion.id;

    const customerConfirmation = await jsonCommand(
      session,
      `/api/installation-changes/${change.id}/commands/customer-confirm`,
      {
        expectedVersion: change.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(customerConfirmation.status).toBe(200);
    change = (await customerConfirmation.json()).change;

    await switchIdentity(session, "supervisor");
    const supervisorApproval = await jsonCommand(
      session,
      `/api/installation-changes/${change.id}/commands/supervisor-approve`,
      {
        expectedVersion: change.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(supervisorApproval.status).toBe(200);
    change = (await supervisorApproval.json()).change;
    expect(change.status).toBe("pending");

    const blockedProject = await fetch(
      `${apiServer.baseUrl}/api/installation-projects/${project.id}`,
      { headers: { cookie: session.cookie } },
    ).then((response) => response.json());
    expect(blockedProject).toMatchObject({
      stateVersion: project.stateVersion,
      plannedDevices: [{ productModel: "MC-AC7", quantity: 4 }],
    });

    const ordinaryCorrection = await fixture.adminPool.query<{ id: string }>(
      `insert into app.survey_versions (
         sandbox_id, id, task_id, source_draft_session_id, version_number,
         revision_kind, corrects_version_id, correction_reason, checklist,
         result, conclusion, submitted_by_identity_key, submitted_at
       )
       select source.sandbox_id, gen_random_uuid(), source.task_id,
              gen_random_uuid(), source.version_number + 1, 'correction',
              source.id, '普通勘察纠错不能充当安装变更复勘。', source.checklist,
              'installable', '普通纠错版本仍保持可安装结论。',
              'engineer', transaction_timestamp()
       from app.survey_versions source
       where source.sandbox_id = $1 and source.id = $2
       returning id`,
      [session.sandboxId, originalSurveyVersionId],
    );
    const invalidLinkResponse = await jsonCommand(
      session,
      `/api/installation-changes/${change.id}/commands/link-survey`,
      {
        expectedVersion: change.stateVersion,
        idempotencyKey: randomUUID(),
        surveyVersionId: ordinaryCorrection.rows[0].id,
      },
    );
    expect(invalidLinkResponse.status).toBe(422);
    await expect(invalidLinkResponse.json()).resolves.toMatchObject({
      error: "survey_version_invalid",
    });

    const reinspection = await fixture.adminPool.query<{ id: string }>(
      `insert into app.survey_versions (
         sandbox_id, id, task_id, source_draft_session_id, version_number,
         revision_kind, corrects_version_id, correction_reason, checklist,
         result, conclusion, submitted_by_identity_key, submitted_at
       )
       select source.sandbox_id, gen_random_uuid(), source.task_id,
              gen_random_uuid(), source.version_number + 2, 'reinspection',
              source.id, '安装范围变化后重新核验站点条件。', source.checklist,
              'installable', '东侧新停车区具备五台设备安装条件。',
              'engineer', transaction_timestamp()
       from app.survey_versions source
       where source.sandbox_id = $1 and source.id = $2
       returning id`,
      [session.sandboxId, originalSurveyVersionId],
    );
    const replacementSurveyVersionId = reinspection.rows[0].id;

    const linkResponse = await jsonCommand(
      session,
      `/api/installation-changes/${change.id}/commands/link-survey`,
      {
        expectedVersion: change.stateVersion,
        idempotencyKey: randomUUID(),
        surveyVersionId: replacementSurveyVersionId,
      },
    );
    expect(linkResponse.status).toBe(200);
    const result = await linkResponse.json();
    expect(result.change).toMatchObject({
      status: "approved",
      surveyRelationship: {
        originalVersion: { id: originalSurveyVersionId },
        replacementVersion: {
          id: replacementSurveyVersionId,
          revisionKind: "reinspection",
          correctsVersionId: originalSurveyVersionId,
          result: "installable",
          immutable: true,
        },
      },
    });
    expect(result.project).toMatchObject({
      plannedDevices: [{ productModel: "MC-AC7", quantity: 5 }],
      approvedLocation: "青城云栖里民宿东侧新停车区",
    });
  });

  it("陈旧版本不改变范围，并发决定只有一个成功提交", async () => {
    const session = await createSession();
    const project = await createActiveProject(session);
    let change = await proposeChange(session, project);
    const staleVersion = change.stateVersion;

    await switchIdentity(session, "supervisor");
    const supervisorApproval = await jsonCommand(
      session,
      `/api/installation-changes/${change.id}/commands/supervisor-approve`,
      {
        expectedVersion: change.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(supervisorApproval.status).toBe(200);
    change = (await supervisorApproval.json()).change;

    await switchIdentity(session, "customer_admin");
    const staleResponse = await jsonCommand(
      session,
      `/api/installation-changes/${change.id}/commands/customer-confirm`,
      {
        expectedVersion: staleVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(staleResponse.status).toBe(409);
    await expect(staleResponse.json()).resolves.toMatchObject({
      error: "version_conflict",
    });
    const unchanged = await fixture.adminPool.query(
      `select state_version, scope_projection
       from app.installation_projects
       where sandbox_id = $1 and id = $2`,
      [session.sandboxId, project.id],
    );
    expect(unchanged.rows).toEqual([
      { state_version: project.stateVersion, scope_projection: null },
    ]);

    const decisions = await Promise.all(
      [randomUUID(), randomUUID()].map((idempotencyKey) =>
        jsonCommand(
          session,
          `/api/installation-changes/${change.id}/commands/customer-confirm`,
          {
            expectedVersion: change.stateVersion,
            idempotencyKey,
          },
        ),
      ),
    );
    expect(decisions.map((response) => response.status).sort()).toEqual([
      200, 409,
    ]);
    const facts = await fixture.adminPool.query(
      `select
         (select count(*)::integer
          from app.installation_change_decisions decision
          where decision.sandbox_id = $1 and decision.change_id = $2
            and decision.party = 'customer') as customer_decisions,
         (select count(*)::integer
          from app.installation_change_command_records command
          where command.sandbox_id = $1 and command.change_id = $2
            and command.command_key = 'customer-confirm') as customer_commands,
         (select state_version from app.installation_projects project
          where project.sandbox_id = $1 and project.id = $3) as project_version`,
      [session.sandboxId, change.id, project.id],
    );
    expect(facts.rows).toEqual([
      {
        customer_decisions: 1,
        customer_commands: 1,
        project_version: project.stateVersion + 1,
      },
    ]);
  });

  it("提议后项目版本变化会返回当前状态且不覆盖并发事实", async () => {
    const session = await createSession();
    const project = await createActiveProject(session);
    let change = await proposeChange(session, project);

    await switchIdentity(session, "supervisor");
    const supervisorApproval = await jsonCommand(
      session,
      `/api/installation-changes/${change.id}/commands/supervisor-approve`,
      {
        expectedVersion: change.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(supervisorApproval.status).toBe(200);
    change = (await supervisorApproval.json()).change;

    await fixture.adminPool.query(
      `update app.installation_projects
       set state_version = state_version + 1
       where sandbox_id = $1 and id = $2`,
      [session.sandboxId, project.id],
    );

    await switchIdentity(session, "customer_admin");
    const staleProjectApproval = await jsonCommand(
      session,
      `/api/installation-changes/${change.id}/commands/customer-confirm`,
      {
        expectedVersion: change.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(staleProjectApproval.status).toBe(409);
    await expect(staleProjectApproval.json()).resolves.toMatchObject({
      error: "version_conflict",
    });
    const unchanged = await fixture.adminPool.query(
      `select project.state_version, project.scope_projection,
              change.status as change_status,
              change.finalized_at is not null as change_closed,
              (select count(*)::integer
               from app.installation_change_events event
               where event.sandbox_id = change.sandbox_id
                 and event.change_id = change.id) as event_count
       from app.installation_projects project
       join app.installation_changes change
         on change.sandbox_id = project.sandbox_id
        and change.project_id = project.id
       where project.sandbox_id = $1 and project.id = $2`,
      [session.sandboxId, project.id],
    );
    expect(unchanged.rows).toEqual([
      {
        state_version: project.stateVersion + 1,
        scope_projection: null,
        change_status: "pending",
        change_closed: false,
        event_count: 2,
      },
    ]);
    const replacement = await jsonCommand(
      session,
      "/api/installation-changes",
      {
        projectId: project.id,
        expectedProjectVersion: project.stateVersion + 1,
        idempotencyKey: randomUUID(),
        proposedModel: "MC-AC7",
        proposedQuantity: 2,
        proposedLocation: "青城云栖里民宿停车区",
        reason: "项目变化后基于最新版本重新提出安装范围调整。",
      },
    );
    expect(replacement.status).toBe(201);
  });

  it("已有当前范围投影时，后续变更仍记录不可变的原合同范围", async () => {
    const session = await createSession();
    const project = await createActiveProject(session);
    const projectedProject = await fixture.adminPool.query<{
      state_version: number;
    }>(
      `update app.installation_projects
       set scope_projection = jsonb_build_object(
             'plannedDevices', jsonb_build_array(jsonb_build_object(
               'productModel', 'MC-AC7', 'quantity', 3
             )),
             'location', '青城云栖里民宿停车区',
             'sourceChangeId', $3::uuid
           ),
           state_version = state_version + 1
       where sandbox_id = $1 and id = $2
       returning state_version`,
      [session.sandboxId, project.id, randomUUID()],
    );
    const laterChange = await proposeChange(
      session,
      { id: project.id, stateVersion: projectedProject.rows[0].state_version },
      {
        proposedQuantity: 2,
        reason: "再次减少一台设备，仍需保留最初合同四台的基线。",
      },
    );
    expect(laterChange.originalScope).toMatchObject({
      productModel: "MC-AC7",
      quantity: 4,
      location: "青城云栖里民宿停车区",
    });
  });

  it("销售提出客户主体名称更正，主管批准后只更新当前资料投影并保留历史原值", async () => {
    const session = await createSession();
    const customerResponse = await fetch(
      `${apiServer.baseUrl}/api/customers/qingcheng-yunqili`,
      { headers: { cookie: session.cookie } },
    );
    expect(customerResponse.status).toBe(200);
    const customer = await customerResponse.json();
    expect(customer.customer).toMatchObject({
      displayName: "青城云栖里民宿",
      projectionVersion: 1,
    });

    const proposalResponse = await jsonCommand(
      session,
      "/api/data-corrections",
      {
        targetType: "customer_name",
        customerKey: "qingcheng-yunqili",
        siteId: null,
        expectedProjectionVersion: customer.customer.projectionVersion,
        idempotencyKey: randomUUID(),
        newValue: "成都青城云栖里民宿",
        reason: "交付资料中的客户主体名称遗漏属地前缀。",
      },
    );
    expect(
      proposalResponse.status,
      JSON.stringify(await proposalResponse.clone().json()),
    ).toBe(201);
    let correction = (await proposalResponse.json()).correction;
    const salesQueue = await fetch(
      `${apiServer.baseUrl}/api/data-corrections`,
      {
        headers: { cookie: session.cookie },
      },
    );
    expect(salesQueue.status).toBe(200);
    await expect(salesQueue.json()).resolves.toMatchObject({
      corrections: [
        expect.objectContaining({ id: correction.id, status: "pending" }),
      ],
    });
    expect(correction).toMatchObject({
      status: "pending",
      targetType: "customer_name",
      customerKey: "qingcheng-yunqili",
      originalValue: "青城云栖里民宿",
      newValue: "成都青城云栖里民宿",
      reason: "交付资料中的客户主体名称遗漏属地前缀。",
      proposedBy: { identityKey: "sales" },
      approvedBy: null,
      affectedScope: ["当前客户资料投影", "后续新业务资料"],
    });

    const salesApproval = await jsonCommand(
      session,
      `/api/data-corrections/${correction.id}/commands/approve`,
      {
        expectedVersion: correction.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(salesApproval.status).toBe(403);
    const deniedAudit = await fixture.adminPool.query(
      `select identity_key, action_key, outcome, reason_code
       from app.data_correction_audit_events
       where sandbox_id = $1 and correction_id = $2 and outcome = 'denied'`,
      [session.sandboxId, correction.id],
    );
    expect(deniedAudit.rows).toEqual([
      {
        identity_key: "sales",
        action_key: "approve",
        outcome: "denied",
        reason_code: "WEILU_DATA_CORRECTION_ACCESS_FORBIDDEN",
      },
    ]);

    await switchIdentity(session, "supervisor");
    const approvalResponse = await jsonCommand(
      session,
      `/api/data-corrections/${correction.id}/commands/approve`,
      {
        expectedVersion: correction.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(approvalResponse.status).toBe(200);
    correction = (await approvalResponse.json()).correction;
    expect(correction).toMatchObject({
      status: "approved",
      originalValue: "青城云栖里民宿",
      newValue: "成都青城云栖里民宿",
      approvedBy: { identityKey: "supervisor" },
    });

    const projectedCustomer = await fetch(
      `${apiServer.baseUrl}/api/customers/qingcheng-yunqili`,
      { headers: { cookie: session.cookie } },
    );
    expect(projectedCustomer.status).toBe(200);
    await expect(projectedCustomer.json()).resolves.toMatchObject({
      customer: {
        displayName: "成都青城云栖里民宿",
        projectionVersion: 2,
      },
    });

    const contractResponse = await fetch(
      `${apiServer.baseUrl}/api/installation-contracts`,
      { headers: { cookie: session.cookie } },
    );
    expect(contractResponse.status).toBe(200);
    const contractList = await contractResponse.json();
    expect(contractList.contracts).toHaveLength(2);
    expect(
      contractList.contracts.every(
        (contract: { customer: { key: string; displayName: string } }) =>
          contract.customer.key === "qingcheng-yunqili" &&
          contract.customer.displayName === "青城云栖里民宿",
      ),
    ).toBe(true);

    const history = await fixture.adminPool.query(
      `select customer.display_name as historical_name,
              profile.current_display_name,
              profile.projection_version,
              correction.original_value,
              correction.new_value,
              correction.status
       from app.demo_customers customer
       join app.crm_customer_profiles profile
         on profile.sandbox_id = customer.sandbox_id
        and profile.customer_key = customer.customer_key
       join app.data_corrections correction
         on correction.sandbox_id = customer.sandbox_id
        and correction.customer_key = customer.customer_key
       where customer.sandbox_id = $1
         and customer.customer_key = 'qingcheng-yunqili'`,
      [session.sandboxId],
    );
    expect(history.rows).toEqual([
      {
        historical_name: "青城云栖里民宿",
        current_display_name: "成都青城云栖里民宿",
        projection_version: 2,
        original_value: "青城云栖里民宿",
        new_value: "成都青城云栖里民宿",
        status: "approved",
      },
    ]);
  });

  it("已交付站点地址可受控更正，未交付站点与历史合同地址保持受保护", async () => {
    const session = await createSession();
    await createActiveProject(session);
    await switchIdentity(session, "sales");
    const customer = await fetch(
      `${apiServer.baseUrl}/api/customers/qingcheng-yunqili`,
      { headers: { cookie: session.cookie } },
    ).then((response) => response.json());
    const site = customer.sites[0];

    const undeliveredSiteId = randomUUID();
    await fixture.adminPool.query(
      `insert into app.crm_customer_sites (
         sandbox_id, id, customer_key, name, region, address, created_at
       ) values ($1, $2, 'qingcheng-yunqili', '尚未交付测试站点',
         '成都 · 都江堰', '合成地址 · 尚未交付路 1 号', $3)`,
      [session.sandboxId, undeliveredSiteId, new Date().toISOString()],
    );

    const undelivered = await jsonCommand(session, "/api/data-corrections", {
      targetType: "site_address",
      customerKey: "qingcheng-yunqili",
      siteId: undeliveredSiteId,
      expectedProjectionVersion: 1,
      idempotencyKey: randomUUID(),
      newValue: "四川省成都市都江堰市青城山镇云栖里 23 号附 1 号",
      reason: "站点门牌附号在交付资料中遗漏。",
    });
    expect(undelivered.status).toBe(422);

    const proposal = await jsonCommand(session, "/api/data-corrections", {
      targetType: "site_address",
      customerKey: "qingcheng-yunqili",
      siteId: site.id,
      expectedProjectionVersion: site.projectionVersion,
      idempotencyKey: randomUUID(),
      newValue: "四川省成都市都江堰市青城山镇云栖里 23 号附 1 号",
      reason: "站点门牌附号在交付资料中遗漏。",
    });
    expect(proposal.status).toBe(201);
    const correction = (await proposal.json()).correction;

    await switchIdentity(session, "supervisor");
    const approval = await jsonCommand(
      session,
      `/api/data-corrections/${correction.id}/commands/approve`,
      {
        expectedVersion: correction.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(approval.status).toBe(200);
    const projected = await fetch(
      `${apiServer.baseUrl}/api/customers/qingcheng-yunqili`,
      { headers: { cookie: session.cookie } },
    ).then((response) => response.json());
    expect(projected.sites[0]).toMatchObject({
      address: "四川省成都市都江堰市青城山镇云栖里 23 号附 1 号",
      projectionVersion: 2,
    });
    const historicalContract = await fetch(
      `${apiServer.baseUrl}/api/installation-contracts`,
      { headers: { cookie: session.cookie } },
    ).then((response) => response.json());
    expect(historicalContract.contracts[0].site.address).toBe(site.address);
  });

  it("审批审计写入失败时资料投影、更正状态、时间线与幂等结果全部回滚", async () => {
    const session = await createSession();
    const customer = await fetch(
      `${apiServer.baseUrl}/api/customers/qingcheng-yunqili`,
      { headers: { cookie: session.cookie } },
    ).then((response) => response.json());
    const proposal = await jsonCommand(session, "/api/data-corrections", {
      targetType: "customer_name",
      customerKey: "qingcheng-yunqili",
      siteId: null,
      expectedProjectionVersion: customer.customer.projectionVersion,
      idempotencyKey: randomUUID(),
      newValue: "成都青城云栖里民宿",
      reason: "受控测试：审批事务必须原子提交。",
    });
    expect(proposal.status).toBe(201);
    const correction = (await proposal.json()).correction;
    await switchIdentity(session, "supervisor");

    await fixture.adminPool.query(
      `create function app.fail_ticket11_correction_audit_for_test()
       returns trigger language plpgsql as $$
       begin
         if new.correction_id = '${correction.id}'::uuid
           and new.action_key = 'approve' then
           raise exception 'FORCED_TICKET11_CORRECTION_AUDIT_FAILURE';
         end if;
         return new;
       end
       $$`,
    );
    await fixture.adminPool.query(
      `create trigger fail_ticket11_correction_audit_for_test
       before insert on app.data_correction_audit_events
       for each row execute function app.fail_ticket11_correction_audit_for_test()`,
    );
    const approval = await jsonCommand(
      session,
      `/api/data-corrections/${correction.id}/commands/approve`,
      {
        expectedVersion: correction.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(approval.status).toBe(503);

    const facts = await fixture.adminPool.query(
      `select correction.status, correction.state_version,
              profile.current_display_name, profile.projection_version,
              (select count(*)::integer from app.data_correction_events event
               where event.sandbox_id = correction.sandbox_id
                 and event.correction_id = correction.id
                 and event.event_key = 'correction-approved') as approval_events,
              (select count(*)::integer from app.data_correction_command_records command
               where command.sandbox_id = correction.sandbox_id
                 and command.correction_id = correction.id
                 and command.command_key = 'approve') as approval_commands
       from app.data_corrections correction
       join app.crm_customer_profiles profile
         on profile.sandbox_id = correction.sandbox_id
        and profile.customer_key = correction.customer_key
       where correction.sandbox_id = $1 and correction.id = $2`,
      [session.sandboxId, correction.id],
    );
    expect(facts.rows).toEqual([
      {
        status: "pending",
        state_version: correction.stateVersion,
        current_display_name: null,
        projection_version: 1,
        approval_events: 0,
        approval_commands: 0,
      },
    ]);
    await fixture.adminPool.query(
      "drop trigger fail_ticket11_correction_audit_for_test on app.data_correction_audit_events",
    );
    await fixture.adminPool.query(
      "drop function app.fail_ticket11_correction_audit_for_test()",
    );
  });

  it("安装变更与资料更正父账本物理删除会级联清理子记录", async () => {
    const session = await createSession();
    const project = await createActiveProject(session);
    const change = await proposeChange(session, project);
    await fixture.adminPool.query(
      `update app.installation_projects
       set status = 'completed'
       where sandbox_id = $1 and id = $2`,
      [session.sandboxId, project.id],
    );
    await switchIdentity(session, "sales");
    const customer = await fetch(
      `${apiServer.baseUrl}/api/customers/qingcheng-yunqili`,
      { headers: { cookie: session.cookie } },
    ).then((response) => response.json());
    const correctionResponse = await jsonCommand(
      session,
      "/api/data-corrections",
      {
        targetType: "customer_name",
        customerKey: "qingcheng-yunqili",
        siteId: null,
        expectedProjectionVersion: customer.customer.projectionVersion,
        idempotencyKey: randomUUID(),
        newValue: "成都青城云栖里民宿",
        reason: "验证沙箱物理删除能够级联清理受控资料更正账本。",
      },
    );
    expect(correctionResponse.status).toBe(201);
    const correction = (await correctionResponse.json()).correction;

    const changeDeletion = await fixture.adminPool.query(
      "delete from app.installation_changes where sandbox_id = $1 and id = $2",
      [session.sandboxId, change.id],
    );
    const correctionDeletion = await fixture.adminPool.query(
      "delete from app.data_corrections where sandbox_id = $1 and id = $2",
      [session.sandboxId, correction.id],
    );
    expect(changeDeletion.rowCount).toBe(1);
    expect(correctionDeletion.rowCount).toBe(1);
  });
});
