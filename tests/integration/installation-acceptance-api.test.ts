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

type ProjectSnapshot = {
  id: string;
  stateVersion: number;
  status: string;
  devices: Array<{ id: string; status: string }>;
  projectChecks: { current: { id: string } } | null;
};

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

describe("安装整体验收、整改与质保 HTTP 接口", () => {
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
      | "customer_admin"
      | "customer_operator"
      | "dispatch"
      | "engineer"
      | "supervisor",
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

  async function preparePendingCustomerAcceptance(session: SandboxSession) {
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
    let project = (await confirmationResponse.json())
      .project as ProjectSnapshot;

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
    project = (await scheduleResponse.json()).project;

    await switchIdentity(session, "engineer");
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

    for (let index = 1; index <= 4; index += 1) {
      const registerResponse = await jsonCommand(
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
      expect(registerResponse.status).toBe(201);
      project = (await registerResponse.json()).project;
    }

    for (const device of project.devices) {
      const testResponse = await jsonCommand(
        session,
        `/api/installation-projects/${project.id}/commands/submit-device-test`,
        {
          expectedVersion: project.stateVersion,
          idempotencyKey: randomUUID(),
          deviceId: device.id,
          checks: passingDeviceChecks,
          notes: "九项强制安装测试均通过。",
          correctsVersionId: null,
          correctionReason: null,
        },
      );
      expect(testResponse.status).toBe(201);
      project = (await testResponse.json()).project;
    }

    const projectChecksResponse = await jsonCommand(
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
        notes: "场地、标识与使用说明均已完成。",
        correctsVersionId: null,
        correctionReason: null,
      },
    );
    expect(projectChecksResponse.status).toBe(201);
    project = (await projectChecksResponse.json()).project;

    const submitResponse = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/submit-for-acceptance`,
      {
        expectedVersion: project.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(submitResponse.status).toBe(200);
    return (await submitResponse.json()).project as ProjectSnapshot;
  }

  it("客户管理员整体验收时原子转移四台设备并从同一时刻启动两类质保", async () => {
    const session = await createSession();
    const pending = await preparePendingCustomerAcceptance(session);
    await switchIdentity(session, "customer_admin");

    const response = await jsonCommand(
      session,
      `/api/installation-projects/${pending.id}/commands/accept`,
      {
        expectedVersion: pending.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result).toMatchObject({
      replayed: false,
      project: {
        status: "completed",
        acceptance: {
          current: {
            decision: "accepted",
            immutable: true,
            decidedBy: { identityKey: "customer_admin" },
          },
        },
        installationWarranty: {
          startsAt: expect.any(String),
        },
        devices: Array.from({ length: 4 }, () =>
          expect.objectContaining({
            status: "active",
            ownership: expect.objectContaining({
              customerKey: "qingcheng-yunqili",
              startedAt: expect.any(String),
            }),
            warranty: expect.objectContaining({ startsAt: expect.any(String) }),
          }),
        ),
      },
    });
    expect(Date.parse(result.project.installationWarranty.startsAt)).toBe(
      Date.parse(result.completedAt),
    );
    expect(result.project.acceptance.current.deviceTestSnapshot).toHaveLength(
      4,
    );
    for (const snapshot of result.project.acceptance.current
      .deviceTestSnapshot) {
      const device = result.project.devices.find(
        (candidate: { id: string }) => candidate.id === snapshot.deviceId,
      );
      expect(snapshot.testVersionId).toBe(device.testVersions[0].id);
      expect(snapshot.testVersionNumber).toBe(
        device.testVersions[0].versionNumber,
      );
    }
    for (const device of result.project.devices) {
      expect(Date.parse(device.ownership.startedAt)).toBe(
        Date.parse(result.completedAt),
      );
      expect(Date.parse(device.warranty.startsAt)).toBe(
        Date.parse(result.completedAt),
      );
    }

    const facts = await fixture.adminPool.query(
      `select
         (select count(*)::integer from app.installation_acceptance_decisions
          where sandbox_id = $1 and project_id = $2 and decision = 'accepted') as acceptances,
         (select count(*)::integer from app.installation_device_warranties
          where sandbox_id = $1 and project_id = $2) as device_warranties,
         (select count(*)::integer from app.installation_warranties
          where sandbox_id = $1 and project_id = $2) as installation_warranties,
         (select count(*)::integer from app.installation_devices
          where sandbox_id = $1 and project_id = $2 and status = 'active'
            and customer_key = 'qingcheng-yunqili' and owned_at = $3) as active_owned_devices,
         (select count(*)::integer from app.installation_project_timeline_events
          where sandbox_id = $1 and project_id = $2
            and event_key = 'installation-accepted' and visibility = 'customer') as timeline_events,
         (select count(*)::integer from app.installation_project_audit_events
          where sandbox_id = $1 and project_id = $2
            and action_key = 'accept' and outcome = 'allowed') as audit_events`,
      [session.sandboxId, pending.id, result.completedAt],
    );
    expect(facts.rows).toEqual([
      {
        acceptances: 1,
        device_warranties: 4,
        installation_warranties: 1,
        active_owned_devices: 4,
        timeline_events: 1,
        audit_events: 1,
      },
    ]);
  });

  it("只接受四类交付驳回原因，并要求在原项目完成新整改版本后重新提交整体验收", async () => {
    const session = await createSession();
    const pending = await preparePendingCustomerAcceptance(session);
    await switchIdentity(session, "customer_admin");

    const invalidRejection = await jsonCommand(
      session,
      `/api/installation-projects/${pending.id}/commands/reject`,
      {
        expectedVersion: pending.stateVersion,
        idempotencyKey: randomUUID(),
        reasonCode: "technical_failure",
        reasonDetail: "试图用客户驳回绕过强制技术测试。",
      },
    );
    expect(invalidRejection.status).toBe(422);

    const rejectionResponse = await jsonCommand(
      session,
      `/api/installation-projects/${pending.id}/commands/reject`,
      {
        expectedVersion: pending.stateVersion,
        idempotencyKey: randomUUID(),
        reasonCode: "material_missing",
        reasonDetail: "四台设备的客户交付材料缺少最终使用说明清单。",
      },
    );
    expect(rejectionResponse.status).toBe(200);
    let project = (await rejectionResponse.json()).project;
    expect(project).toMatchObject({
      status: "remediation",
      acceptance: {
        current: {
          decision: "rejected",
          rejectionReasonCode: "material_missing",
          rejectionDetail: "四台设备的客户交付材料缺少最终使用说明清单。",
          immutable: true,
        },
      },
      installationWarranty: null,
      devices: Array.from({ length: 4 }, () =>
        expect.objectContaining({
          status: "pending_acceptance",
          ownership: null,
          warranty: null,
        }),
      ),
    });

    await switchIdentity(session, "engineer");
    const prematureResubmission = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/submit-for-acceptance`,
      {
        expectedVersion: project.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(prematureResubmission.status).toBe(409);
    await expect(prematureResubmission.json()).resolves.toMatchObject({
      error: "technical_incomplete",
    });

    const correctionResponse = await jsonCommand(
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
        notes: "缺失材料已经补齐并再次向客户逐项交付。",
        correctsVersionId: project.projectChecks.current.id,
        correctionReason: "根据客户驳回补齐最终使用说明清单。",
      },
    );
    expect(correctionResponse.status).toBe(201);
    project = (await correctionResponse.json()).project;
    expect(project).toMatchObject({ status: "remediation" });

    const resubmissionResponse = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/submit-for-acceptance`,
      {
        expectedVersion: project.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(resubmissionResponse.status).toBe(200);
    await expect(resubmissionResponse.json()).resolves.toMatchObject({
      project: { status: "pending_customer_acceptance" },
    });
  });

  it("强制测试重新失败时接受和驳回都不能绕过技术门禁", async () => {
    const session = await createSession();
    const pending = await preparePendingCustomerAcceptance(session);
    await fixture.adminPool.query(
      `insert into app.installation_test_versions (
         sandbox_id, id, project_id, device_id, version_number,
         corrects_version_id, correction_reason,
         nameplate_check, wiring_check, protection_check, grounding_check,
         power_on_self_test, charging_start_check, charging_stop_check,
         abnormal_stop_check, access_control_check, notes,
         submitted_by_identity_key, submitted_at
       )
       select source.sandbox_id, gen_random_uuid(), source.project_id,
              source.device_id, source.version_number + 1, source.id,
              '验收提交后的受控技术复核发现接地失败。',
              'passed', 'passed', 'passed', 'failed', 'passed',
              'passed', 'passed', 'passed', 'passed',
              '受控测试：客户不能用验收驳回绕过技术失败。',
              source.submitted_by_identity_key, transaction_timestamp()
       from app.installation_test_versions source
       where source.sandbox_id = $1 and source.device_id = $2
       order by source.version_number desc
       limit 1`,
      [session.sandboxId, pending.devices[0].id],
    );
    await switchIdentity(session, "customer_admin");

    for (const [command, body] of [
      ["accept", {}],
      [
        "reject",
        {
          reasonCode: "delivery_deviation",
          reasonDetail: "客户验收驳回不能替代工程师技术整改。",
        },
      ],
    ] as const) {
      const response = await jsonCommand(
        session,
        `/api/installation-projects/${pending.id}/commands/${command}`,
        {
          expectedVersion: pending.stateVersion,
          idempotencyKey: randomUUID(),
          ...body,
        },
      );
      expect(response.status).toBe(409);
      await expect(response.json()).resolves.toMatchObject({
        error: "technical_incomplete",
      });
    }

    const unchanged = await fixture.adminPool.query(
      `select project.status,
              (select count(*)::integer
               from app.installation_acceptance_decisions decision
               where decision.sandbox_id = project.sandbox_id
                 and decision.project_id = project.id) as decisions
       from app.installation_projects project
       where project.sandbox_id = $1 and project.id = $2`,
      [session.sandboxId, pending.id],
    );
    expect(unchanged.rows).toEqual([
      { status: "pending_customer_acceptance", decisions: 0 },
    ]);
  });

  it("客户操作员和主管都不能代办安装验收，并留下拒绝审计", async () => {
    const session = await createSession();
    const pending = await preparePendingCustomerAcceptance(session);

    await switchIdentity(session, "customer_operator");
    const operatorDetail = await fetch(
      `${apiServer.baseUrl}/api/installation-projects/${pending.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(operatorDetail.status).toBe(200);
    const operatorResponse = await jsonCommand(
      session,
      `/api/installation-projects/${pending.id}/commands/accept`,
      {
        expectedVersion: pending.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(operatorResponse.status).toBe(403);
    await expect(operatorResponse.json()).resolves.toMatchObject({
      error: "action_forbidden",
    });

    await switchIdentity(session, "supervisor");
    const supervisorResponse = await jsonCommand(
      session,
      `/api/installation-projects/${pending.id}/commands/reject`,
      {
        expectedVersion: pending.stateVersion,
        idempotencyKey: randomUUID(),
        reasonCode: "material_missing",
        reasonDetail: "主管不能代替客户表达安装验收意愿。",
      },
    );
    expect(supervisorResponse.status).toBe(403);
    await expect(supervisorResponse.json()).resolves.toMatchObject({
      error: "action_forbidden",
    });

    const denied = await fixture.adminPool.query(
      `select identity_key, action_key, reason_code
       from app.installation_project_audit_events
       where sandbox_id = $1 and project_id = $2
         and outcome = 'denied' and action_key in ('accept', 'reject')
       order by identity_key`,
      [session.sandboxId, pending.id],
    );
    expect(denied.rows).toEqual([
      {
        identity_key: "customer_operator",
        action_key: "accept",
        reason_code: "customer_admin_required",
      },
      {
        identity_key: "supervisor",
        action_key: "reject",
        reason_code: "customer_admin_required",
      },
    ]);
  });

  it("客户管理员失去当前客户成员关系后，验收命令按不可见对象返回 404", async () => {
    const session = await createSession();
    const pending = await preparePendingCustomerAcceptance(session);
    await switchIdentity(session, "customer_admin");
    await fixture.adminPool.query(
      `update app.customer_portal_memberships membership
       set status = 'inactive',
           version = membership.version + 1,
           deactivated_at = transaction_timestamp(),
           deactivation_reason = '受控测试：撤销当前客户成员关系'
       from app.customer_portal_users portal_user
       where membership.sandbox_id = $1
         and membership.customer_key = 'qingcheng-yunqili'
         and membership.membership_role = 'customer_admin'
         and portal_user.sandbox_id = membership.sandbox_id
         and portal_user.id = membership.portal_user_id
         and portal_user.identity_key = 'customer_admin'`,
      [session.sandboxId],
    );

    const response = await jsonCommand(
      session,
      `/api/installation-projects/${pending.id}/commands/accept`,
      {
        expectedVersion: pending.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({
      error: "installation_project_not_found",
    });
  });

  it("并发双重验收只成功一次，相同幂等命令返回原结果", async () => {
    const session = await createSession();
    const pending = await preparePendingCustomerAcceptance(session);
    await switchIdentity(session, "customer_admin");
    const keys = [randomUUID(), randomUUID()];
    const responses = await Promise.all(
      keys.map((idempotencyKey) =>
        jsonCommand(
          session,
          `/api/installation-projects/${pending.id}/commands/accept`,
          {
            expectedVersion: pending.stateVersion,
            idempotencyKey,
          },
        ),
      ),
    );
    expect(responses.map((response) => response.status).sort()).toEqual([
      200, 409,
    ]);
    const successIndex = responses.findIndex(
      (response) => response.status === 200,
    );
    const firstResult = await responses[successIndex].json();

    const replayResponse = await jsonCommand(
      session,
      `/api/installation-projects/${pending.id}/commands/accept`,
      {
        expectedVersion: pending.stateVersion,
        idempotencyKey: keys[successIndex],
      },
    );
    expect(replayResponse.status).toBe(200);
    await expect(replayResponse.json()).resolves.toMatchObject({
      replayed: true,
      completedAt: firstResult.completedAt,
      project: {
        id: pending.id,
        status: "completed",
        stateVersion: firstResult.project.stateVersion,
      },
    });

    const facts = await fixture.adminPool.query(
      `select
         (select count(*)::integer from app.installation_acceptance_decisions
          where sandbox_id = $1 and project_id = $2 and decision = 'accepted') as acceptances,
         (select count(*)::integer from app.installation_project_command_records
          where sandbox_id = $1 and project_id = $2 and command_key = 'accept') as commands`,
      [session.sandboxId, pending.id],
    );
    expect(facts.rows).toEqual([{ acceptances: 1, commands: 1 }]);
  });

  it("审计写入失败时项目、设备、质保、时间线和幂等结果全部回滚", async () => {
    const session = await createSession();
    const pending = await preparePendingCustomerAcceptance(session);
    await switchIdentity(session, "customer_admin");
    await fixture.adminPool.query(
      `create function app.fail_ticket10_audit_for_test()
       returns trigger language plpgsql as $$
       begin
         if new.project_id = '${pending.id}'::uuid and new.action_key = 'accept' then
           raise exception 'FORCED_TICKET10_AUDIT_FAILURE';
         end if;
         return new;
       end
       $$`,
    );
    await fixture.adminPool.query(
      `create trigger fail_ticket10_audit_for_test
       before insert on app.installation_project_audit_events
       for each row execute function app.fail_ticket10_audit_for_test()`,
    );

    const response = await jsonCommand(
      session,
      `/api/installation-projects/${pending.id}/commands/accept`,
      {
        expectedVersion: pending.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(response.status).toBe(503);

    const facts = await fixture.adminPool.query(
      `select project.status, project.state_version,
         (select count(*)::integer from app.installation_acceptance_decisions
          where sandbox_id = $1 and project_id = $2) as decisions,
         (select count(*)::integer from app.installation_device_warranties
          where sandbox_id = $1 and project_id = $2) as device_warranties,
         (select count(*)::integer from app.installation_warranties
          where sandbox_id = $1 and project_id = $2) as installation_warranties,
         (select count(*)::integer from app.installation_devices
          where sandbox_id = $1 and project_id = $2 and status = 'active') as active_devices,
         (select count(*)::integer from app.installation_project_timeline_events
          where sandbox_id = $1 and project_id = $2
            and event_key = 'installation-accepted') as timeline_events,
         (select count(*)::integer from app.installation_project_command_records
          where sandbox_id = $1 and project_id = $2 and command_key = 'accept') as commands
       from app.installation_projects project
       where project.sandbox_id = $1 and project.id = $2`,
      [session.sandboxId, pending.id],
    );
    expect(facts.rows).toEqual([
      {
        status: "pending_customer_acceptance",
        state_version: pending.stateVersion,
        decisions: 0,
        device_warranties: 0,
        installation_warranties: 0,
        active_devices: 0,
        timeline_events: 0,
        commands: 0,
      },
    ]);

    await fixture.adminPool.query(
      "drop trigger fail_ticket10_audit_for_test on app.installation_project_audit_events",
    );
    await fixture.adminPool.query(
      "drop function app.fail_ticket10_audit_for_test()",
    );
  });
});
