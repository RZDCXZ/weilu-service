import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createSandboxApi } from "@/src/server/sandbox/api";
import { noPrivateFilesCleaner } from "@/src/server/sandbox/cleanup";
import type { InstallationProject } from "@/src/server/sandbox/types";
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

describe("安装项目、设备登记与测试版本 HTTP 接口", () => {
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
      "sales" | "customer_admin" | "dispatch" | "engineer" | "supervisor",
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
      body: JSON.stringify({
        identityRevision: session.identityRevision,
        ...body,
      }),
    });
  }

  async function confirmContract(session: SandboxSession) {
    const listResponse = await fetch(
      `${apiServer.baseUrl}/api/installation-contracts`,
      { headers: { cookie: session.cookie } },
    );
    expect(listResponse.status).toBe(200);
    const list = await listResponse.json();
    const contract = list.contracts[0];
    await switchIdentity(session, "customer_admin");
    const response = await jsonCommand(
      session,
      `/api/installation-contracts/${contract.id}/commands/confirm`,
      {
        expectedVersion: contract.currentVersion.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(response.status).toBe(200);
    return (await response.json()).project;
  }

  async function scheduleForChen(session: SandboxSession) {
    const project = await confirmContract(session);
    await switchIdentity(session, "dispatch");
    const optionsResponse = await fetch(
      `${apiServer.baseUrl}/api/installation-projects/${project.id}/scheduling-options`,
      { headers: { cookie: session.cookie } },
    );
    expect(optionsResponse.status).toBe(200);
    const options = await optionsResponse.json();
    const scheduleResponse = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/schedule`,
      {
        expectedVersion: options.project.stateVersion,
        idempotencyKey: randomUUID(),
        engineerKey: "chen-chuan",
        startsAt: options.recommendedSlot.startsAt,
        endsAt: options.recommendedSlot.endsAt,
      },
    );
    expect(scheduleResponse.status).toBe(200);
    const scheduled = await scheduleResponse.json();
    await switchIdentity(session, "engineer");
    return scheduled.project;
  }

  async function startInstallation(session: SandboxSession) {
    const scheduled = await scheduleForChen(session);
    const response = await jsonCommand(
      session,
      `/api/installation-projects/${scheduled.id}/commands/start`,
      {
        expectedVersion: scheduled.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(response.status).toBe(200);
    return (await response.json()).project;
  }

  async function clonePendingInstallationProject(
    session: SandboxSession,
    sourceProjectId: string,
  ) {
    const contractId = randomUUID();
    const versionId = randomUUID();
    const projectId = randomUUID();
    const suffix = projectId.slice(0, 8).toUpperCase();
    const client = await fixture.adminPool.connect();
    try {
      await client.query("begin");
      await client.query(
        `insert into app.installation_contracts (
           sandbox_id, id, reference, customer_key, site_id, status,
           current_version_id, active_version_id, created_by_identity_key,
           created_at, activated_at
         )
         select source.sandbox_id, $3, source.reference || '-' || $4,
                source.customer_key, source.site_id, 'proposal', null, null,
                source.created_by_identity_key, source.created_at, null
         from app.installation_projects project
         join app.installation_contracts source
           on source.sandbox_id = project.sandbox_id
          and source.id = project.contract_id
         where project.sandbox_id = $1 and project.id = $2`,
        [session.sandboxId, sourceProjectId, contractId, suffix],
      );
      await client.query(
        `insert into app.installation_contract_versions (
           sandbox_id, id, contract_id, version_number, state_version, status,
           survey_version_id, currency, total_amount_minor,
           created_by_identity_key, created_at, sent_at, expires_at,
           customer_decision, decided_by_identity_key, decided_at
         )
         select source.sandbox_id, $4, $3, source.version_number,
                1, 'draft', source.survey_version_id,
                source.currency, source.total_amount_minor,
                source.created_by_identity_key, source.created_at,
                null, null, null, null, null
         from app.installation_projects project
         join app.installation_contract_versions source
           on source.sandbox_id = project.sandbox_id
          and source.id = project.contract_version_id
         where project.sandbox_id = $1 and project.id = $2`,
        [session.sandboxId, sourceProjectId, contractId, versionId],
      );
      await client.query(
        `insert into app.installation_contract_items (
           sandbox_id, id, contract_version_id, sort_order, item_type,
           product_model, description, quantity, unit_price_minor
         )
         select item.sandbox_id, gen_random_uuid(), $3, item.sort_order,
                item.item_type, item.product_model, item.description,
                item.quantity, item.unit_price_minor
         from app.installation_projects project
         join app.installation_contract_items item
           on item.sandbox_id = project.sandbox_id
          and item.contract_version_id = project.contract_version_id
         where project.sandbox_id = $1 and project.id = $2`,
        [session.sandboxId, sourceProjectId, versionId],
      );
      await client.query(
        `update app.installation_contract_versions target
         set status = 'sent', sent_at = source.sent_at,
             expires_at = source.expires_at
         from app.installation_projects project
         join app.installation_contract_versions source
           on source.sandbox_id = project.sandbox_id
          and source.id = project.contract_version_id
         where project.sandbox_id = $1 and project.id = $2
           and target.sandbox_id = $1 and target.id = $3`,
        [session.sandboxId, sourceProjectId, versionId],
      );
      await client.query(
        `update app.installation_contract_versions target
         set state_version = source.state_version,
             status = source.status,
             customer_decision = source.customer_decision,
             decided_by_identity_key = source.decided_by_identity_key,
             decided_at = source.decided_at
         from app.installation_projects project
         join app.installation_contract_versions source
           on source.sandbox_id = project.sandbox_id
          and source.id = project.contract_version_id
         where project.sandbox_id = $1 and project.id = $2
           and target.sandbox_id = $1 and target.id = $3`,
        [session.sandboxId, sourceProjectId, versionId],
      );
      await client.query(
        `update app.installation_contracts
         set status = 'active', current_version_id = $3,
             active_version_id = $3, activated_at = transaction_timestamp()
         where sandbox_id = $1 and id = $2`,
        [session.sandboxId, contractId, versionId],
      );
      await client.query(
        `insert into app.installation_projects (
           sandbox_id, id, reference, contract_id, contract_version_id,
           customer_key, site_id, status, created_at, state_version,
           required_skills, required_qualification, access_starts_at,
           access_ends_at, proposed_starts_at, proposed_ends_at,
           status_before_suspension
         )
         select source.sandbox_id, $5, source.reference || '-' || $6,
                $3, $4, source.customer_key, source.site_id,
                'pending_schedule', source.created_at, 1,
                source.required_skills, source.required_qualification,
                source.access_starts_at, source.access_ends_at,
                source.proposed_starts_at, source.proposed_ends_at, null
         from app.installation_projects source
         where source.sandbox_id = $1 and source.id = $2`,
        [
          session.sandboxId,
          sourceProjectId,
          contractId,
          versionId,
          projectId,
          suffix,
        ],
      );
      await client.query("commit");
      return projectId;
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally {
      client.release();
    }
  }

  async function registerFourDevices(
    session: SandboxSession,
    initialProject: InstallationProject,
  ) {
    let project = initialProject;
    for (let index = 1; index <= 4; index += 1) {
      const response = await jsonCommand(
        session,
        `/api/installation-projects/${project.id}/commands/register-device`,
        {
          expectedVersion: project.stateVersion,
          idempotencyKey: randomUUID(),
          productModel: "MC-AC7",
          serialNumber: `MCA7-${session.sandboxId.slice(0, 8)}-${index}`,
          location: `民宿后院 ${String(index).padStart(2, "0")} 号车位`,
          nameplateReference: `合成铭牌照片 ${index}`,
        },
      );
      expect(response.status).toBe(201);
      project = (await response.json()).project;
    }
    return project;
  }

  const passingDeviceChecks = {
    nameplate: "passed",
    wiring: "passed",
    protection: "passed",
    grounding: "passed",
    powerOnSelfTest: "passed",
    chargingStart: "passed",
    chargingStop: "passed",
    abnormalStop: "passed",
    accessControl: "passed",
  } as const;

  it("调度按技能、资格、工作时段和冲突排期，只有当前工程师可读取任务", async () => {
    const session = await createSession();
    const project = await confirmContract(session);
    await switchIdentity(session, "dispatch");

    const listResponse = await fetch(
      `${apiServer.baseUrl}/api/installation-projects`,
      { headers: { cookie: session.cookie } },
    );
    expect(listResponse.status).toBe(200);
    const projectList = await listResponse.json();
    expect(projectList.projects).toHaveLength(2);
    expect(
      projectList.projects.find(
        (candidate: { id: string }) => candidate.id === project.id,
      ),
    ).toMatchObject({
      id: project.id,
      status: "pending_schedule",
      plannedDevices: [{ productModel: "MC-AC7", quantity: 4 }],
    });

    const optionsResponse = await fetch(
      `${apiServer.baseUrl}/api/installation-projects/${project.id}/scheduling-options`,
      { headers: { cookie: session.cookie } },
    );
    expect(optionsResponse.status).toBe(200);
    const options = await optionsResponse.json();
    expect(options.project).toMatchObject({
      id: project.id,
      status: "pending_schedule",
      stateVersion: 1,
      customer: { displayName: "青城云栖里民宿" },
      plannedDevices: [{ productModel: "MC-AC7", quantity: 4 }],
    });
    expect(options.candidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          engineerKey: "chen-chuan",
          displayName: "陈川",
          eligible: true,
          blockingReasons: [],
        }),
        expect.objectContaining({
          engineerKey: "zhao-fan",
          eligible: false,
          blockingReasons: expect.arrayContaining(["安全资格在作业前失效"]),
        }),
        expect.objectContaining({
          engineerKey: "sun-ning",
          eligible: false,
          blockingReasons: expect.arrayContaining(["计划时段存在冲突"]),
        }),
        expect.objectContaining({
          engineerKey: "guo-yu",
          eligible: false,
          blockingReasons: expect.arrayContaining(["当前演示无可提交身份"]),
        }),
      ]),
    );

    await switchIdentity(session, "engineer");
    const forbiddenSchedule = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/schedule`,
      {
        expectedVersion: options.project.stateVersion,
        idempotencyKey: randomUUID(),
        engineerKey: "chen-chuan",
        startsAt: options.recommendedSlot.startsAt,
        endsAt: options.recommendedSlot.endsAt,
      },
    );
    expect(forbiddenSchedule.status).toBe(403);
    await expect(forbiddenSchedule.json()).resolves.toMatchObject({
      error: "action_forbidden",
    });
    const deniedAudit = await fixture.adminPool.query(
      `select outcome, reason_code
       from app.installation_project_audit_events
       where sandbox_id = $1 and project_id = $2
         and action_key = 'schedule' and outcome = 'denied'`,
      [session.sandboxId, project.id],
    );
    expect(deniedAudit.rows).toEqual([
      { outcome: "denied", reason_code: "dispatch_required" },
    ]);
    await switchIdentity(session, "dispatch");

    const scheduleResponse = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/schedule`,
      {
        expectedVersion: options.project.stateVersion,
        idempotencyKey: randomUUID(),
        engineerKey: "chen-chuan",
        startsAt: options.recommendedSlot.startsAt,
        endsAt: options.recommendedSlot.endsAt,
      },
    );
    expect(scheduleResponse.status).toBe(200);
    await expect(scheduleResponse.json()).resolves.toMatchObject({
      replayed: false,
      project: {
        status: "scheduled",
        stateVersion: 2,
        assignedEngineer: { engineerKey: "chen-chuan" },
      },
    });

    await switchIdentity(session, "engineer");
    const detailResponse = await fetch(
      `${apiServer.baseUrl}/api/installation-projects/${project.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(detailResponse.status).toBe(200);
    await expect(detailResponse.json()).resolves.toMatchObject({
      id: project.id,
      status: "scheduled",
      assignedEngineer: { engineerKey: "chen-chuan" },
      contractScope: {
        versionNumber: 3,
        plannedDevices: [{ productModel: "MC-AC7", quantity: 4 }],
      },
      projectChecks: null,
    });
  });

  it("两个项目并发安排同一工程师到重叠时段时只有一个成功", async () => {
    const session = await createSession();
    const firstProject = await confirmContract(session);
    const secondProjectId = await clonePendingInstallationProject(
      session,
      firstProject.id,
    );
    await switchIdentity(session, "dispatch");
    const optionsResponse = await fetch(
      `${apiServer.baseUrl}/api/installation-projects/${firstProject.id}/scheduling-options`,
      { headers: { cookie: session.cookie } },
    );
    expect(optionsResponse.status).toBe(200);
    const options = await optionsResponse.json();

    await fixture.adminPool.query(
      `create function app.pause_ticket09_assignment_for_test()
       returns trigger language plpgsql as $$
       begin
         if new.project_id in ('${firstProject.id}'::uuid, '${secondProjectId}'::uuid) then
           perform pg_sleep(0.2);
         end if;
         return new;
       end
       $$`,
    );
    await fixture.adminPool.query(
      `create trigger pause_ticket09_assignment_for_test
       before insert on app.installation_project_assignments
       for each row execute function app.pause_ticket09_assignment_for_test()`,
    );

    const schedule = (projectId: string) =>
      jsonCommand(
        session,
        `/api/installation-projects/${projectId}/commands/schedule`,
        {
          expectedVersion: 1,
          idempotencyKey: randomUUID(),
          engineerKey: "chen-chuan",
          startsAt: options.recommendedSlot.startsAt,
          endsAt: options.recommendedSlot.endsAt,
        },
      );
    const responses = await Promise.all([
      schedule(firstProject.id),
      schedule(secondProjectId),
    ]);

    await fixture.adminPool.query(
      "drop trigger pause_ticket09_assignment_for_test on app.installation_project_assignments",
    );
    await fixture.adminPool.query(
      "drop function app.pause_ticket09_assignment_for_test()",
    );
    expect(responses.map((response) => response.status).sort()).toEqual([
      200, 422,
    ]);
    const rejected = responses.find((response) => response.status === 422);
    await expect(rejected?.json()).resolves.toMatchObject({
      error: "engineer_ineligible",
    });
    const assignments = await fixture.adminPool.query(
      `select count(*)::integer as count
       from app.installation_project_assignments
       where sandbox_id = $1 and engineer_key = 'chen-chuan'
         and is_current
         and tstzrange(starts_at, ends_at, '[)')
           && tstzrange($2::timestamptz, $3::timestamptz, '[)')`,
      [
        session.sandboxId,
        options.recommendedSlot.startsAt,
        options.recommendedSlot.endsAt,
      ],
    );
    expect(assignments.rows).toEqual([{ count: 1 }]);
  });

  it("调度可显式挂起并恢复原项目状态，非法重复恢复被拒绝", async () => {
    const session = await createSession();
    let project = await scheduleForChen(session);
    await switchIdentity(session, "dispatch");

    const suspendResponse = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/suspend`,
      {
        expectedVersion: project.stateVersion,
        idempotencyKey: randomUUID(),
        reason: "站点临时停止入场，需要重新确认施工窗口",
      },
    );
    expect(suspendResponse.status).toBe(200);
    project = (await suspendResponse.json()).project;
    expect(project).toMatchObject({ status: "suspended", stateVersion: 3 });

    const resumeResponse = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/resume`,
      {
        expectedVersion: project.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(resumeResponse.status).toBe(200);
    project = (await resumeResponse.json()).project;
    expect(project).toMatchObject({ status: "scheduled", stateVersion: 4 });

    const duplicateResume = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/resume`,
      {
        expectedVersion: project.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(duplicateResume.status).toBe(409);
    await expect(duplicateResume.json()).resolves.toMatchObject({
      error: "invalid_transition",
    });
  });

  it("现场登记时才创建待验收设备，安装测试通过保留原记录的新版本更正", async () => {
    const session = await createSession();
    let project = await scheduleForChen(session);

    const startResponse = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/start`,
      {
        expectedVersion: project.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(startResponse.status).toBe(200);
    project = (await startResponse.json()).project;
    expect(project).toMatchObject({ status: "installing", devices: [] });

    const registerResponse = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/register-device`,
      {
        expectedVersion: project.stateVersion,
        idempotencyKey: randomUUID(),
        productModel: "MC-AC7",
        serialNumber: "MCA7-2026-0001",
        location: "民宿后院 01 号车位",
        nameplateReference: "合成铭牌照片 01",
      },
    );
    expect(registerResponse.status).toBe(201);
    project = (await registerResponse.json()).project;
    expect(project.devices).toEqual([
      expect.objectContaining({
        productModel: "MC-AC7",
        serialNumber: "MCA7-2026-0001",
        location: "民宿后院 01 号车位",
        nameplateReference: "合成铭牌照片 01",
        status: "pending_acceptance",
        testVersions: [],
      }),
    ]);
    const device = project.devices[0];

    const failedTestResponse = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/submit-device-test`,
      {
        expectedVersion: project.stateVersion,
        idempotencyKey: randomUUID(),
        deviceId: device.id,
        checks: { ...passingDeviceChecks, grounding: "failed" },
        notes: "接地连续性首次测试未通过。",
        correctsVersionId: null,
        correctionReason: null,
      },
    );
    expect(failedTestResponse.status).toBe(201);
    project = (await failedTestResponse.json()).project;
    expect(project).toMatchObject({ technicalComplete: false });
    expect(project.devices[0].testVersions).toEqual([
      expect.objectContaining({
        versionNumber: 1,
        immutable: true,
        passed: false,
        checks: expect.objectContaining({ grounding: "failed" }),
      }),
    ]);

    const originalVersion = project.devices[0].testVersions[0];
    const correctionResponse = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/submit-device-test`,
      {
        expectedVersion: project.stateVersion,
        idempotencyKey: randomUUID(),
        deviceId: device.id,
        checks: passingDeviceChecks,
        notes: "重新压接并复测，接地连续性通过。",
        correctsVersionId: originalVersion.id,
        correctionReason: "修正首次未通过的接地测试。",
      },
    );
    expect(correctionResponse.status).toBe(201);
    project = (await correctionResponse.json()).project;
    expect(project.devices[0].testVersions).toEqual([
      expect.objectContaining({
        id: expect.any(String),
        versionNumber: 2,
        correctsVersionId: originalVersion.id,
        correctionReason: "修正首次未通过的接地测试。",
        passed: true,
      }),
      expect.objectContaining({
        id: originalVersion.id,
        versionNumber: 1,
        passed: false,
      }),
    ]);

    await expect(
      fixture.adminPool.query(
        `update app.installation_test_versions
         set notes = '试图覆盖原记录'
         where sandbox_id = $1 and id = $2`,
        [session.sandboxId, originalVersion.id],
      ),
    ).rejects.toThrow(/WEILU_INSTALLATION_TEST_IMMUTABLE/);
  });

  it("拒绝错误型号、超合同数量和非当前工程师，取消后保留序列号并由主管记录处置", async () => {
    const session = await createSession();
    let project = await scheduleForChen(session);
    const startResponse = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/start`,
      {
        expectedVersion: project.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    project = (await startResponse.json()).project;

    const wrongModel = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/register-device`,
      {
        expectedVersion: project.stateVersion,
        idempotencyKey: randomUUID(),
        productModel: "MC-DC120",
        serialNumber: "WRONG-MODEL-001",
        location: "民宿后院 01 号车位",
        nameplateReference: "合成铭牌照片",
      },
    );
    expect(wrongModel.status).toBe(422);
    await expect(wrongModel.json()).resolves.toMatchObject({
      error: "invalid_product_model",
    });

    const registeredSerials: string[] = [];
    for (let index = 1; index <= 4; index += 1) {
      const serialNumber = `MCA7-2026-${String(index).padStart(4, "0")}`;
      const response = await jsonCommand(
        session,
        `/api/installation-projects/${project.id}/commands/register-device`,
        {
          expectedVersion: project.stateVersion,
          idempotencyKey: randomUUID(),
          productModel: "MC-AC7",
          serialNumber,
          location: `民宿后院 ${String(index).padStart(2, "0")} 号车位`,
          nameplateReference: `合成铭牌照片 ${index}`,
        },
      );
      expect(response.status).toBe(201);
      project = (await response.json()).project;
      registeredSerials.push(serialNumber);
    }
    expect(project.devices).toHaveLength(4);

    const tooMany = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/register-device`,
      {
        expectedVersion: project.stateVersion,
        idempotencyKey: randomUUID(),
        productModel: "MC-AC7",
        serialNumber: "MCA7-2026-0005",
        location: "民宿后院 05 号车位",
        nameplateReference: "合成铭牌照片 05",
      },
    );
    expect(tooMany.status).toBe(422);
    await expect(tooMany.json()).resolves.toMatchObject({
      error: "contract_quantity_exceeded",
    });

    await switchIdentity(session, "dispatch");
    const notCurrentEngineer = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/register-device`,
      {
        expectedVersion: project.stateVersion,
        idempotencyKey: randomUUID(),
        productModel: "MC-AC7",
        serialNumber: "MCA7-2026-0999",
        location: "民宿后院临时位置",
        nameplateReference: "合成铭牌照片",
      },
    );
    expect(notCurrentEngineer.status).toBe(403);
    await expect(notCurrentEngineer.json()).resolves.toMatchObject({
      error: "current_engineer_required",
    });

    const cancelResponse = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/cancel`,
      {
        expectedVersion: project.stateVersion,
        idempotencyKey: randomUUID(),
        reason: "客户现场条件变化，停止本次安装。",
      },
    );
    expect(cancelResponse.status).toBe(200);
    project = (await cancelResponse.json()).project;
    expect(project).toMatchObject({ status: "cancelled" });
    expect(project.devices).toHaveLength(4);
    expect(project.devices).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          serialNumber: registeredSerials[0],
          dispositionRequired: true,
          disposition: null,
        }),
      ]),
    );

    await expect(
      fixture.adminPool.query(
        `insert into app.installation_devices (
           sandbox_id, id, project_id, product_model, serial_number,
           serial_number_normalized, location, nameplate_reference,
           registered_by_identity_key
         ) values ($1, $2, $3, 'MC-AC7', $4, $4, '另一位置', '另一铭牌', 'engineer')`,
        [session.sandboxId, randomUUID(), project.id, registeredSerials[0]],
      ),
    ).rejects.toThrow(/installation_devices_vendor_serial_unique/);

    await switchIdentity(session, "supervisor");
    const dispositionResponse = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/record-disposition`,
      {
        expectedVersion: project.stateVersion,
        idempotencyKey: randomUUID(),
        deviceId: project.devices[0].id,
        disposition: "设备已退回服务商隔离区，等待厂商处理。",
      },
    );
    expect(dispositionResponse.status).toBe(201);
    project = (await dispositionResponse.json()).project;
    expect(project.devices[0]).toMatchObject({
      dispositionRequired: false,
      disposition: expect.objectContaining({
        note: "设备已退回服务商隔离区，等待厂商处理。",
        recordedBy: expect.objectContaining({ identityKey: "supervisor" }),
      }),
    });
  });

  it("项目级检查与逐设备最新版本共同决定技术完成，门槛命令支持冲突与幂等重试", async () => {
    const session = await createSession();
    let project = await startInstallation(session);
    project = await registerFourDevices(session, project);

    for (const device of project.devices) {
      const response = await jsonCommand(
        session,
        `/api/installation-projects/${project.id}/commands/submit-device-test`,
        {
          expectedVersion: project.stateVersion,
          idempotencyKey: randomUUID(),
          deviceId: device.id,
          checks: passingDeviceChecks,
          notes: "九项强制检查均通过。",
          correctsVersionId: null,
          correctionReason: null,
        },
      );
      expect(response.status).toBe(201);
      project = (await response.json()).project;
    }
    expect(project.technicalComplete).toBe(false);

    const failedProjectChecks = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/submit-project-checks`,
      {
        expectedVersion: project.stateVersion,
        idempotencyKey: randomUUID(),
        checks: {
          siteRestoration: "failed",
          labels: "passed",
          userInstructions: "passed",
        },
        notes: "场地仍有施工围挡待清理。",
        correctsVersionId: null,
        correctionReason: null,
      },
    );
    expect(failedProjectChecks.status).toBe(201);
    project = (await failedProjectChecks.json()).project;
    expect(project).toMatchObject({
      technicalComplete: false,
      projectChecks: {
        current: expect.objectContaining({ versionNumber: 1, passed: false }),
      },
    });

    const blockedAcceptance = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/submit-for-acceptance`,
      {
        expectedVersion: project.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(blockedAcceptance.status).toBe(409);
    await expect(blockedAcceptance.json()).resolves.toMatchObject({
      error: "technical_incomplete",
    });

    const firstProjectVersion = project.projectChecks.current;
    const correctedProjectChecks = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/submit-project-checks`,
      {
        expectedVersion: project.stateVersion,
        idempotencyKey: randomUUID(),
        checks: {
          siteRestoration: "passed",
          labels: "passed",
          userInstructions: "passed",
        },
        notes: "围挡已清理，场地恢复完成。",
        correctsVersionId: firstProjectVersion.id,
        correctionReason: "完成场地恢复后重新检查。",
      },
    );
    expect(correctedProjectChecks.status).toBe(201);
    project = (await correctedProjectChecks.json()).project;
    expect(project).toMatchObject({
      technicalComplete: true,
      projectChecks: {
        current: expect.objectContaining({
          versionNumber: 2,
          correctsVersionId: firstProjectVersion.id,
          passed: true,
        }),
        versions: [
          expect.objectContaining({ versionNumber: 2, passed: true }),
          expect.objectContaining({ versionNumber: 1, passed: false }),
        ],
      },
    });

    const staleProjectChecks = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/submit-project-checks`,
      {
        expectedVersion: project.stateVersion - 1,
        idempotencyKey: randomUUID(),
        checks: {
          siteRestoration: "passed",
          labels: "passed",
          userInstructions: "passed",
        },
        notes: "陈旧页面重复提交。",
        correctsVersionId: project.projectChecks.current.id,
        correctionReason: "陈旧页面不应覆盖。",
      },
    );
    expect(staleProjectChecks.status).toBe(409);
    await expect(staleProjectChecks.json()).resolves.toMatchObject({
      error: "version_conflict",
    });

    const idempotencyKey = randomUUID();
    const acceptancePayload = {
      expectedVersion: project.stateVersion,
      idempotencyKey,
    };
    const accepted = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/submit-for-acceptance`,
      acceptancePayload,
    );
    expect(accepted.status).toBe(200);
    const firstResult = await accepted.json();
    expect(firstResult).toMatchObject({
      replayed: false,
      project: { status: "pending_customer_acceptance" },
    });

    const replay = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/submit-for-acceptance`,
      acceptancePayload,
    );
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toMatchObject({
      replayed: true,
      project: {
        id: firstResult.project.id,
        stateVersion: firstResult.project.stateVersion,
        status: "pending_customer_acceptance",
      },
    });

    const mismatch = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/submit-for-acceptance`,
      { expectedVersion: project.stateVersion - 1, idempotencyKey },
    );
    expect(mismatch.status).toBe(409);
    await expect(mismatch.json()).resolves.toMatchObject({
      error: "idempotency_payload_mismatch",
    });
  });

  it("审计写入失败时设备登记、项目版本和时间线在同一事务回滚", async () => {
    const session = await createSession();
    const project = await startInstallation(session);
    await fixture.adminPool.query(
      `create function app.fail_ticket09_audit_for_test()
       returns trigger language plpgsql as $$
       begin
         if new.project_id = '${project.id}'::uuid and new.action_key = 'register-device' then
           raise exception 'FORCED_TICKET09_AUDIT_FAILURE';
         end if;
         return new;
       end
       $$`,
    );
    await fixture.adminPool.query(
      `create trigger fail_ticket09_audit_for_test
       before insert on app.installation_project_audit_events
       for each row execute function app.fail_ticket09_audit_for_test()`,
    );

    const response = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/register-device`,
      {
        expectedVersion: project.stateVersion,
        idempotencyKey: randomUUID(),
        productModel: "MC-AC7",
        serialNumber: "MCA7-ROLLBACK-0001",
        location: "民宿后院回滚测试车位",
        nameplateReference: "合成铭牌照片",
      },
    );
    expect(response.status).toBe(503);

    const detailResponse = await fetch(
      `${apiServer.baseUrl}/api/installation-projects/${project.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(detailResponse.status).toBe(200);
    await expect(detailResponse.json()).resolves.toMatchObject({
      stateVersion: project.stateVersion,
      devices: [],
    });
    const facts = await fixture.adminPool.query(
      `select
         (select count(*)::integer from app.installation_devices
          where sandbox_id = $1 and project_id = $2) as devices,
         (select count(*)::integer from app.installation_project_timeline_events
          where sandbox_id = $1 and project_id = $2 and event_key = 'device-registered') as timeline_events,
         (select count(*)::integer from app.installation_project_command_records
          where sandbox_id = $1 and project_id = $2 and command_key = 'register-device') as command_records`,
      [session.sandboxId, project.id],
    );
    expect(facts.rows).toEqual([
      { devices: 0, timeline_events: 0, command_records: 0 },
    ]);

    await fixture.adminPool.query(
      "drop trigger fail_ticket09_audit_for_test on app.installation_project_audit_events",
    );
    await fixture.adminPool.query(
      "drop function app.fail_ticket09_audit_for_test()",
    );
  });

  it("两个并发登记相同厂商序列号只有一个成功并返回明确唯一性冲突", async () => {
    const session = await createSession();
    const project = await startInstallation(session);
    const register = (serialNumber: string) =>
      jsonCommand(
        session,
        `/api/installation-projects/${project.id}/commands/register-device`,
        {
          expectedVersion: project.stateVersion,
          idempotencyKey: randomUUID(),
          productModel: "MC-AC7",
          serialNumber,
          location: "民宿后院并发测试车位",
          nameplateReference: "合成铭牌照片",
        },
      );

    const responses = await Promise.all([
      register("MCA7CONCURRENT0001"),
      register("MCA7 CONCURRENT 0001"),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([
      201, 409,
    ]);
    const conflict = responses.find((response) => response.status === 409);
    await expect(conflict?.json()).resolves.toMatchObject({
      error: "serial_number_conflict",
    });
    const devices = await fixture.adminPool.query(
      `select serial_number_normalized
       from app.installation_devices
       where sandbox_id = $1 and serial_number_normalized = 'MCA7CONCURRENT0001'`,
      [session.sandboxId],
    );
    expect(devices.rows).toEqual([
      { serial_number_normalized: "MCA7CONCURRENT0001" },
    ]);
  });

  it("含不可变安装测试版本的沙箱仍可按生命周期整体清理", async () => {
    const session = await createSession();
    let project = await startInstallation(session);
    const registerResponse = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/register-device`,
      {
        expectedVersion: project.stateVersion,
        idempotencyKey: randomUUID(),
        productModel: "MC-AC7",
        serialNumber: "MCA7-CLEANUP-0001",
        location: "民宿后院清理测试车位",
        nameplateReference: "合成铭牌照片",
      },
    );
    expect(registerResponse.status).toBe(201);
    project = (await registerResponse.json()).project;
    const device = project.devices[0];

    const firstDeviceTest = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/submit-device-test`,
      {
        expectedVersion: project.stateVersion,
        idempotencyKey: randomUUID(),
        deviceId: device.id,
        checks: { ...passingDeviceChecks, grounding: "failed" },
        notes: "清理测试设备 V1。",
        correctsVersionId: null,
        correctionReason: null,
      },
    );
    expect(firstDeviceTest.status).toBe(201);
    project = (await firstDeviceTest.json()).project;
    const firstDeviceVersion = project.devices[0].testVersions[0];
    const correctedDeviceTest = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/submit-device-test`,
      {
        expectedVersion: project.stateVersion,
        idempotencyKey: randomUUID(),
        deviceId: device.id,
        checks: passingDeviceChecks,
        notes: "清理测试设备 V2。",
        correctsVersionId: firstDeviceVersion.id,
        correctionReason: "清理测试更正版本。",
      },
    );
    expect(correctedDeviceTest.status).toBe(201);
    project = (await correctedDeviceTest.json()).project;

    const firstProjectTest = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/submit-project-checks`,
      {
        expectedVersion: project.stateVersion,
        idempotencyKey: randomUUID(),
        checks: {
          siteRestoration: "failed",
          labels: "passed",
          userInstructions: "passed",
        },
        notes: "清理测试项目 V1。",
        correctsVersionId: null,
        correctionReason: null,
      },
    );
    expect(firstProjectTest.status).toBe(201);
    project = (await firstProjectTest.json()).project;
    const firstProjectVersion = project.projectChecks.current;
    const correctedProjectTest = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/submit-project-checks`,
      {
        expectedVersion: project.stateVersion,
        idempotencyKey: randomUUID(),
        checks: {
          siteRestoration: "passed",
          labels: "passed",
          userInstructions: "passed",
        },
        notes: "清理测试项目 V2。",
        correctsVersionId: firstProjectVersion.id,
        correctionReason: "清理测试更正版本。",
      },
    );
    expect(correctedProjectTest.status).toBe(201);

    await fixture.adminPool.query(
      "delete from app.demo_authorization_objects where sandbox_id = $1",
      [session.sandboxId],
    );
    const deleted = await fixture.adminPool.query(
      "delete from app.demo_sandboxes where id = $1",
      [session.sandboxId],
    );
    expect(deleted.rowCount).toBe(1);
    const retained = await fixture.adminPool.query(
      `select
         (select count(*)::integer from app.installation_devices where sandbox_id = $1) as devices,
         (select count(*)::integer from app.installation_test_versions where sandbox_id = $1) as device_tests,
         (select count(*)::integer from app.installation_project_test_versions where sandbox_id = $1) as project_tests`,
      [session.sandboxId],
    );
    expect(retained.rows).toEqual([
      { devices: 0, device_tests: 0, project_tests: 0 },
    ]);
  });
});
