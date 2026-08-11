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
  customer: { key: string };
  site: { id: string };
  devices: Array<{ id: string; status: string }>;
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

describe("服务合同与当前权益 HTTP 接口", () => {
  let fixture: PostgresFixture;
  let apiServer: ApiServer;
  let clock = new Date();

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
        now: () => clock,
      }).fetch,
    );
  });

  afterAll(async () => {
    await apiServer?.stop();
    await fixture?.stop();
  });

  async function createSession(): Promise<SandboxSession> {
    clock = new Date();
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

  async function switchIdentity(
    session: SandboxSession,
    identityKey:
      | "sales"
      | "dispatch"
      | "engineer"
      | "customer_admin"
      | "customer_operator"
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

  async function prepareAcceptedInstallation(session: SandboxSession) {
    const contractsResponse = await fetch(
      `${apiServer.baseUrl}/api/installation-contracts`,
      { headers: { cookie: session.cookie } },
    );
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
    project = (await startResponse.json()).project;

    for (let index = 1; index <= 4; index += 1) {
      const response = await jsonCommand(
        session,
        `/api/installation-projects/${project.id}/commands/register-device`,
        {
          expectedVersion: project.stateVersion,
          idempotencyKey: randomUUID(),
          productModel: "MC-AC7",
          serialNumber: `SC-${session.sandboxId.slice(0, 8)}-${index}`,
          location: `服务合同测试车位 ${index}`,
          nameplateReference: `服务合同测试铭牌 ${index}`,
        },
      );
      project = (await response.json()).project;
    }

    for (const device of project.devices) {
      const response = await jsonCommand(
        session,
        `/api/installation-projects/${project.id}/commands/submit-device-test`,
        {
          expectedVersion: project.stateVersion,
          idempotencyKey: randomUUID(),
          deviceId: device.id,
          checks: passingDeviceChecks,
          notes: "服务合同前置安装测试通过。",
          correctsVersionId: null,
          correctionReason: null,
        },
      );
      project = (await response.json()).project;
    }

    const checksResponse = await jsonCommand(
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
        notes: "服务合同前置项目检查通过。",
        correctsVersionId: null,
        correctionReason: null,
      },
    );
    project = (await checksResponse.json()).project;

    const submitResponse = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/submit-for-acceptance`,
      {
        expectedVersion: project.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    project = (await submitResponse.json()).project;

    await switchIdentity(session, "customer_admin");
    const acceptResponse = await jsonCommand(
      session,
      `/api/installation-projects/${project.id}/commands/accept`,
      {
        expectedVersion: project.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(acceptResponse.status).toBe(200);
    return (await acceptResponse.json()).project as ProjectSnapshot;
  }

  it("新沙箱包含主演示客户已验收设备与当前有效服务合同", async () => {
    const session = await createSession();
    const response = await fetch(`${apiServer.baseUrl}/api/service-contracts`, {
      headers: { cookie: session.cookie },
    });

    expect(response.status).toBe(200);
    const workspace = await response.json();
    expect(workspace.contracts).toEqual([
      expect.objectContaining({
        status: "active",
        versionNumber: 1,
        customer: { key: "qingcheng-yunqili", displayName: "青城云栖里民宿" },
        serviceLevel: "priority",
        confirmedBy: expect.objectContaining({
          identityKey: "customer_admin",
        }),
        devices: expect.arrayContaining([
          expect.objectContaining({ status: "active" }),
        ]),
      }),
    ]);
    expect(workspace.contracts[0].devices).toHaveLength(4);
    expect(workspace.currentEntitlements).toHaveLength(4);
    expect(workspace.currentEntitlements).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          serviceLevel: "priority",
          contractVersionNumber: 1,
        }),
      ]),
    );

    const history = await fixture.adminPool.query<{
      accepted_at: Date;
      contract_starts_at: Date;
      sandbox_created_at: Date;
    }>(
      `select decision.decided_at as accepted_at,
              contract.starts_at as contract_starts_at,
              sandbox.created_at as sandbox_created_at
       from app.installation_acceptance_decisions decision
       join app.installation_projects project
         on project.sandbox_id = decision.sandbox_id
        and project.id = decision.project_id
       join app.installation_devices device
         on device.sandbox_id = project.sandbox_id
        and device.project_id = project.id
       join app.service_contract_device_coverages coverage
         on coverage.sandbox_id = device.sandbox_id
        and coverage.device_id = device.id
       join app.service_contracts contract
         on contract.sandbox_id = coverage.sandbox_id
        and contract.id = coverage.contract_id
       join app.demo_sandboxes sandbox on sandbox.id = decision.sandbox_id
       where decision.sandbox_id = $1
         and decision.decision = 'accepted'
       limit 1`,
      [session.sandboxId],
    );
    expect(
      history.rows[0].sandbox_created_at.getTime() -
        history.rows[0].accepted_at.getTime(),
    ).toBe(180 * 24 * 60 * 60_000);
    expect(history.rows[0].contract_starts_at.getTime()).toBeLessThanOrEqual(
      clock.getTime(),
    );
  });

  it("销售只为已完成安装验收的同客户同站点在用设备提出明确期限的优先服务合同", async () => {
    const session = await createSession();
    const project = await prepareAcceptedInstallation(session);
    await switchIdentity(session, "sales");
    const startsAt = new Date(Date.now() + 60_000).toISOString();
    const endsAt = new Date(Date.now() + 31 * 24 * 60 * 60_000).toISOString();

    const response = await jsonCommand(session, "/api/service-contracts", {
      idempotencyKey: randomUUID(),
      customerKey: project.customer.key,
      siteId: project.site.id,
      deviceIds: project.devices.map((device) => device.id),
      serviceLevel: "priority",
      startsAt,
      endsAt,
      renewsContractId: null,
    });

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({
      replayed: false,
      contract: {
        status: "pending_confirmation",
        stateVersion: 1,
        customer: { key: project.customer.key },
        site: { id: project.site.id },
        versionNumber: 2,
        serviceLevel: "priority",
        serviceCalendar: {
          version: "priority-v1",
          schedule: "每日 08:00–22:00",
        },
        startsAt,
        endsAt,
        devices: project.devices.map((device) =>
          expect.objectContaining({ id: device.id, status: "active" }),
        ),
      },
    });
  });

  it("提议支持严格幂等回放并拒绝跨客户设备范围与非销售身份", async () => {
    const session = await createSession();
    const project = await prepareAcceptedInstallation(session);
    await switchIdentity(session, "sales");
    const idempotencyKey = randomUUID();
    const proposal = {
      idempotencyKey,
      customerKey: project.customer.key,
      siteId: project.site.id,
      deviceIds: project.devices.map((device) => device.id),
      serviceLevel: "priority",
      startsAt: new Date(clock.getTime() + 60_000).toISOString(),
      endsAt: new Date(clock.getTime() + 31 * 24 * 60 * 60_000).toISOString(),
      renewsContractId: null,
    };
    const created = await jsonCommand(
      session,
      "/api/service-contracts",
      proposal,
    );
    expect(created.status).toBe(201);
    const first = await created.json();

    const replay = await jsonCommand(
      session,
      "/api/service-contracts",
      proposal,
    );
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toMatchObject({
      replayed: true,
      completedAt: first.completedAt,
      contract: { id: first.contract.id },
    });

    const mismatch = await jsonCommand(session, "/api/service-contracts", {
      ...proposal,
      endsAt: new Date(clock.getTime() + 32 * 24 * 60 * 60_000).toISOString(),
    });
    expect(mismatch.status).toBe(409);
    await expect(mismatch.json()).resolves.toMatchObject({
      error: "idempotency_payload_mismatch",
    });

    const hiddenSite = await fixture.adminPool.query<{ id: string }>(
      `select id from app.crm_customer_sites
       where sandbox_id = $1 and customer_key = 'hidden-customer'`,
      [session.sandboxId],
    );
    const crossCustomer = await jsonCommand(session, "/api/service-contracts", {
      ...proposal,
      idempotencyKey: randomUUID(),
      customerKey: "hidden-customer",
      siteId: hiddenSite.rows[0].id,
    });
    expect(crossCustomer.status).toBe(422);
    await expect(crossCustomer.json()).resolves.toMatchObject({
      error: "invalid_service_contract_scope",
    });

    await switchIdentity(session, "customer_operator");
    const operatorProposal = await jsonCommand(
      session,
      "/api/service-contracts",
      {
        ...proposal,
        idempotencyKey: randomUUID(),
      },
    );
    expect(operatorProposal.status).toBe(403);
    await expect(operatorProposal.json()).resolves.toMatchObject({
      error: "action_forbidden",
    });
  });

  it("只有本客户管理员能确认确切服务合同版本，操作员与服务商身份均被拒绝", async () => {
    const session = await createSession();
    const project = await prepareAcceptedInstallation(session);
    await switchIdentity(session, "sales");
    const proposalResponse = await jsonCommand(
      session,
      "/api/service-contracts",
      {
        idempotencyKey: randomUUID(),
        customerKey: project.customer.key,
        siteId: project.site.id,
        deviceIds: project.devices.map((device) => device.id),
        serviceLevel: "priority",
        startsAt: new Date(Date.now() + 60_000).toISOString(),
        endsAt: new Date(Date.now() + 31 * 24 * 60 * 60_000).toISOString(),
        renewsContractId: null,
      },
    );
    const proposal = await proposalResponse.json();

    for (const identityKey of [
      "customer_operator",
      "sales",
      "supervisor",
    ] as const) {
      await switchIdentity(session, identityKey);
      const denied = await jsonCommand(
        session,
        `/api/service-contracts/${proposal.contract.id}/commands/confirm`,
        {
          expectedVersion: proposal.contract.stateVersion,
          idempotencyKey: randomUUID(),
        },
      );
      expect(denied.status).toBe(403);
      await expect(denied.json()).resolves.toMatchObject({
        error: "action_forbidden",
      });
    }

    await switchIdentity(session, "customer_admin");
    const confirmed = await jsonCommand(
      session,
      `/api/service-contracts/${proposal.contract.id}/commands/confirm`,
      {
        expectedVersion: proposal.contract.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(confirmed.status).toBe(200);
    await expect(confirmed.json()).resolves.toMatchObject({
      replayed: false,
      contract: {
        id: proposal.contract.id,
        status: "active",
        stateVersion: 2,
        confirmedBy: {
          identityKey: "customer_admin",
          role: "客户管理员",
        },
      },
    });

    const audit = await fixture.adminPool.query(
      `select identity_key, outcome, reason_code
       from app.service_contract_audit_events
       where sandbox_id = $1 and contract_id = $2 and action_key = 'confirm'
       order by occurred_at`,
      [session.sandboxId, proposal.contract.id],
    );
    expect(audit.rows).toHaveLength(4);
    expect(audit.rows).toEqual(
      expect.arrayContaining([
        {
          identity_key: "customer_operator",
          outcome: "denied",
          reason_code: "customer_admin_required",
        },
        {
          identity_key: "sales",
          outcome: "denied",
          reason_code: "customer_admin_required",
        },
        {
          identity_key: "supervisor",
          outcome: "denied",
          reason_code: "customer_admin_required",
        },
        {
          identity_key: "customer_admin",
          outcome: "allowed",
          reason_code: null,
        },
      ]),
    );
  });

  it("并发确认由 PostgreSQL 原子拒绝设备覆盖期重叠，成功命令可幂等回放且当前权益唯一", async () => {
    const session = await createSession();
    const project = await prepareAcceptedInstallation(session);
    await switchIdentity(session, "sales");
    const startsAt = new Date(Date.now() - 1_000).toISOString();
    const endsAt = new Date(Date.now() + 31 * 24 * 60 * 60_000).toISOString();
    const proposals: Array<{ id: string; stateVersion: number }> = [];
    for (let index = 0; index < 2; index += 1) {
      const response = await jsonCommand(session, "/api/service-contracts", {
        idempotencyKey: randomUUID(),
        customerKey: project.customer.key,
        siteId: project.site.id,
        deviceIds: project.devices.map((device) => device.id),
        serviceLevel: "priority",
        startsAt,
        endsAt,
        renewsContractId: null,
      });
      proposals.push((await response.json()).contract);
    }

    await switchIdentity(session, "customer_admin");
    const keys = [randomUUID(), randomUUID()];
    const confirmations = await Promise.all(
      proposals.map((proposal, index) =>
        jsonCommand(
          session,
          `/api/service-contracts/${proposal.id}/commands/confirm`,
          {
            expectedVersion: proposal.stateVersion,
            idempotencyKey: keys[index],
          },
        ),
      ),
    );
    expect(confirmations.map((response) => response.status).sort()).toEqual([
      200, 409,
    ]);
    const successIndex = confirmations.findIndex(
      (response) => response.status === 200,
    );
    const failedIndex = successIndex === 0 ? 1 : 0;
    await expect(confirmations[failedIndex].json()).resolves.toMatchObject({
      error: "service_contract_overlap",
    });
    const firstResult = await confirmations[successIndex].json();

    const replay = await jsonCommand(
      session,
      `/api/service-contracts/${proposals[successIndex].id}/commands/confirm`,
      {
        expectedVersion: proposals[successIndex].stateVersion,
        idempotencyKey: keys[successIndex],
      },
    );
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toMatchObject({
      replayed: true,
      completedAt: firstResult.completedAt,
      contract: { id: proposals[successIndex].id, status: "active" },
    });

    const listResponse = await fetch(
      `${apiServer.baseUrl}/api/service-contracts`,
      {
        headers: { cookie: session.cookie },
      },
    );
    expect(listResponse.status).toBe(200);
    const list = await listResponse.json();
    expect(list.contracts).toHaveLength(3);
    expect(
      list.currentEntitlements.filter((entitlement: { deviceId: string }) =>
        project.devices.some((device) => device.id === entitlement.deviceId),
      ),
    ).toEqual(
      project.devices.map((device) =>
        expect.objectContaining({
          deviceId: device.id,
          serviceLevel: "priority",
          contractId: proposals[successIndex].id,
          warrantyDeterminesRepairCost: true,
        }),
      ),
    );

    const facts = await fixture.adminPool.query(
      `select
         (select count(*)::integer from app.service_contracts
          where sandbox_id = $1 and status = 'active') as active_contracts,
         (select count(*)::integer from app.service_contract_device_coverages
          where sandbox_id = $1 and confirmed) as confirmed_coverages,
         (select count(*)::integer from app.service_contract_command_records
          where sandbox_id = $1 and command_key = 'confirm') as confirmation_commands`,
      [session.sandboxId],
    );
    expect(facts.rows).toEqual([
      {
        active_contracts: 2,
        confirmed_coverages: 8,
        confirmation_commands: 1,
      },
    ]);
  });

  it("到期后台任务幂等回退标准服务且不自动续约", async () => {
    const session = await createSession();
    const project = await prepareAcceptedInstallation(session);
    await switchIdentity(session, "sales");
    const startsAt = new Date(clock.getTime() - 60_000).toISOString();
    const endsAt = new Date(clock.getTime() + 24 * 60 * 60_000).toISOString();
    const proposalResponse = await jsonCommand(
      session,
      "/api/service-contracts",
      {
        idempotencyKey: randomUUID(),
        customerKey: project.customer.key,
        siteId: project.site.id,
        deviceIds: project.devices.map((device) => device.id),
        serviceLevel: "priority",
        startsAt,
        endsAt,
        renewsContractId: null,
      },
    );
    const proposal = (await proposalResponse.json()).contract;
    await switchIdentity(session, "customer_admin");
    const confirmation = await jsonCommand(
      session,
      `/api/service-contracts/${proposal.id}/commands/confirm`,
      {
        expectedVersion: proposal.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(confirmation.status).toBe(200);

    const dueAt = new Date(Date.now() - 1).toISOString();
    await fixture.adminPool.query("begin");
    try {
      await fixture.adminPool.query(
        `update app.service_contracts
         set contractual_ends_at = $3, effective_ends_at = $3
         where sandbox_id = $1 and id = $2`,
        [session.sandboxId, proposal.id, dueAt],
      );
      await fixture.adminPool.query(
        `update app.service_contract_device_coverages
         set effective_ends_at = $3
         where sandbox_id = $1 and contract_id = $2`,
        [session.sandboxId, proposal.id, dueAt],
      );
      await fixture.adminPool.query("commit");
    } catch (error) {
      await fixture.adminPool.query("rollback");
      throw error;
    }
    clock = new Date();
    const firstJob = await fetch(
      `${apiServer.baseUrl}/api/jobs/service-contract-expirations`,
      { method: "POST" },
    );
    expect(firstJob.status).toBe(200);
    await expect(firstJob.json()).resolves.toEqual({ expired: 1 });
    const replayJob = await fetch(
      `${apiServer.baseUrl}/api/jobs/service-contract-expirations`,
      { method: "POST" },
    );
    await expect(replayJob.json()).resolves.toEqual({ expired: 0 });

    const listResponse = await fetch(
      `${apiServer.baseUrl}/api/service-contracts`,
      {
        headers: { cookie: session.cookie },
      },
    );
    const list = await listResponse.json();
    expect(list.contracts).toHaveLength(2);
    expect(
      list.contracts.find(
        (contract: { id: string }) => contract.id === proposal.id,
      ),
    ).toMatchObject({
      id: proposal.id,
      status: "expired",
      stateVersion: 3,
    });
    expect(
      list.currentEntitlements.filter((entitlement: { deviceId: string }) =>
        project.devices.some((device) => device.id === entitlement.deviceId),
      ),
    ).toEqual(
      project.devices.map((device) =>
        expect.objectContaining({
          deviceId: device.id,
          serviceLevel: "standard",
          contractId: null,
          serviceCalendar: {
            version: "standard-v1",
            schedule: "周一至周六 09:00–18:00",
            timezone: "Asia/Shanghai",
          },
          warrantyDeterminesRepairCost: true,
        }),
      ),
    );
  });

  it("续约创建新的无重叠合同并保留原合同版本", async () => {
    const session = await createSession();
    const project = await prepareAcceptedInstallation(session);
    await switchIdentity(session, "sales");
    const firstStartsAt = new Date(clock.getTime() - 60_000).toISOString();
    const firstEndsAt = new Date(
      clock.getTime() + 24 * 60 * 60_000,
    ).toISOString();
    const firstProposalResponse = await jsonCommand(
      session,
      "/api/service-contracts",
      {
        idempotencyKey: randomUUID(),
        customerKey: project.customer.key,
        siteId: project.site.id,
        deviceIds: project.devices.map((device) => device.id),
        serviceLevel: "priority",
        startsAt: firstStartsAt,
        endsAt: firstEndsAt,
        renewsContractId: null,
      },
    );
    const first = (await firstProposalResponse.json()).contract;
    await switchIdentity(session, "customer_admin");
    const firstConfirmation = await jsonCommand(
      session,
      `/api/service-contracts/${first.id}/commands/confirm`,
      {
        expectedVersion: first.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(firstConfirmation.status).toBe(200);

    await switchIdentity(session, "sales");
    const overlapRenewal = await jsonCommand(
      session,
      "/api/service-contracts",
      {
        idempotencyKey: randomUUID(),
        customerKey: project.customer.key,
        siteId: project.site.id,
        deviceIds: project.devices.map((device) => device.id),
        serviceLevel: "priority",
        startsAt: new Date(Date.parse(firstEndsAt) - 1).toISOString(),
        endsAt: new Date(
          Date.parse(firstEndsAt) + 24 * 60 * 60_000,
        ).toISOString(),
        renewsContractId: first.id,
      },
    );
    expect(overlapRenewal.status).toBe(422);
    await expect(overlapRenewal.json()).resolves.toMatchObject({
      error: "invalid_service_contract_renewal",
    });

    const renewalEndsAt = new Date(
      Date.parse(firstEndsAt) + 31 * 24 * 60 * 60_000,
    ).toISOString();
    const renewalResponse = await jsonCommand(
      session,
      "/api/service-contracts",
      {
        idempotencyKey: randomUUID(),
        customerKey: project.customer.key,
        siteId: project.site.id,
        deviceIds: project.devices.map((device) => device.id),
        serviceLevel: "priority",
        startsAt: firstEndsAt,
        endsAt: renewalEndsAt,
        renewsContractId: first.id,
      },
    );
    expect(renewalResponse.status).toBe(201);
    const renewal = (await renewalResponse.json()).contract;
    expect(renewal).toMatchObject({
      status: "pending_confirmation",
      versionNumber: 3,
      renewsContractId: first.id,
      startsAt: firstEndsAt,
      endsAt: renewalEndsAt,
    });

    await switchIdentity(session, "customer_admin");
    const renewalConfirmation = await jsonCommand(
      session,
      `/api/service-contracts/${renewal.id}/commands/confirm`,
      {
        expectedVersion: renewal.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(renewalConfirmation.status).toBe(200);

    const listResponse = await fetch(
      `${apiServer.baseUrl}/api/service-contracts`,
      {
        headers: { cookie: session.cookie },
      },
    );
    const list = await listResponse.json();
    expect(list.contracts).toHaveLength(3);
    expect(
      list.contracts.filter((contract: { id: string }) =>
        [renewal.id, first.id].includes(contract.id),
      ),
    ).toEqual([
      expect.objectContaining({
        id: renewal.id,
        versionNumber: 3,
        renewsContractId: first.id,
        status: "active",
      }),
      expect.objectContaining({
        id: first.id,
        versionNumber: 2,
        renewsContractId: null,
        status: "active",
      }),
    ]);
  });

  it("提前终止必须由销售提出未来时点并由主管批准，不能回溯改写合同期限", async () => {
    const session = await createSession();
    const project = await prepareAcceptedInstallation(session);
    await switchIdentity(session, "sales");
    const startsAt = new Date(clock.getTime() - 60_000).toISOString();
    const endsAt = new Date(
      clock.getTime() + 31 * 24 * 60 * 60_000,
    ).toISOString();
    const proposalResponse = await jsonCommand(
      session,
      "/api/service-contracts",
      {
        idempotencyKey: randomUUID(),
        customerKey: project.customer.key,
        siteId: project.site.id,
        deviceIds: project.devices.map((device) => device.id),
        serviceLevel: "priority",
        startsAt,
        endsAt,
        renewsContractId: null,
      },
    );
    const proposal = (await proposalResponse.json()).contract;
    await switchIdentity(session, "customer_admin");
    const confirmationResponse = await jsonCommand(
      session,
      `/api/service-contracts/${proposal.id}/commands/confirm`,
      {
        expectedVersion: proposal.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    const active = (await confirmationResponse.json()).contract;

    await switchIdentity(session, "sales");
    const backdated = await jsonCommand(
      session,
      `/api/service-contracts/${proposal.id}/commands/propose-termination`,
      {
        expectedVersion: active.stateVersion,
        idempotencyKey: randomUUID(),
        effectiveAt: new Date(clock.getTime() - 1).toISOString(),
        reason: "客户业务安排变化，尝试回溯结束增强服务。",
      },
    );
    expect(backdated.status).toBe(422);
    await expect(backdated.json()).resolves.toMatchObject({
      error: "service_contract_termination_backdated",
    });

    const effectiveAt = new Date(
      clock.getTime() + 24 * 60 * 60_000,
    ).toISOString();
    const terminationProposal = await jsonCommand(
      session,
      `/api/service-contracts/${proposal.id}/commands/propose-termination`,
      {
        expectedVersion: active.stateVersion,
        idempotencyKey: randomUUID(),
        effectiveAt,
        reason: "客户经营安排变化，约定从明日起回到标准服务。",
      },
    );
    expect(terminationProposal.status).toBe(200);
    const pending = (await terminationProposal.json()).contract;
    expect(pending).toMatchObject({
      stateVersion: 3,
      status: "active",
      endsAt,
      effectiveEndsAt: endsAt,
      termination: {
        status: "pending",
        effectiveAt,
        reason: "客户经营安排变化，约定从明日起回到标准服务。",
        proposedBy: { identityKey: "sales" },
      },
    });

    const salesCannotApprove = await jsonCommand(
      session,
      `/api/service-contracts/${proposal.id}/commands/approve-termination`,
      {
        expectedVersion: pending.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(salesCannotApprove.status).toBe(403);

    await switchIdentity(session, "supervisor");
    const staleApproval = await jsonCommand(
      session,
      `/api/service-contracts/${proposal.id}/commands/approve-termination`,
      {
        expectedVersion: pending.stateVersion - 1,
        idempotencyKey: randomUUID(),
      },
    );
    expect(staleApproval.status).toBe(409);
    await expect(staleApproval.json()).resolves.toMatchObject({
      error: "version_conflict",
    });

    const approval = await jsonCommand(
      session,
      `/api/service-contracts/${proposal.id}/commands/approve-termination`,
      {
        expectedVersion: pending.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(approval.status).toBe(200);
    await expect(approval.json()).resolves.toMatchObject({
      contract: {
        stateVersion: 4,
        status: "active",
        endsAt,
        effectiveEndsAt: effectiveAt,
        termination: {
          status: "approved",
          effectiveAt,
          approvedBy: { identityKey: "supervisor" },
        },
      },
    });
  });

  it("预约终止若在审批前经过则以批准时刻生效且不形成僵尸审批", async () => {
    const session = await createSession();
    await switchIdentity(session, "sales");
    const listResponse = await fetch(
      `${apiServer.baseUrl}/api/service-contracts`,
      { headers: { cookie: session.cookie } },
    );
    const seeded = (await listResponse.json()).contracts[0];
    const requestedAt = new Date(clock.getTime() + 60_000).toISOString();
    const terminationProposal = await jsonCommand(
      session,
      `/api/service-contracts/${seeded.id}/commands/propose-termination`,
      {
        expectedVersion: seeded.stateVersion,
        idempotencyKey: randomUUID(),
        effectiveMode: "scheduled",
        effectiveAt: requestedAt,
        reason: "客户安排在一分钟后结束增强服务，等待主管独立批准。",
      },
    );
    expect(terminationProposal.status).toBe(200);
    const pending = (await terminationProposal.json()).contract;
    expect(pending.termination).toMatchObject({
      status: "pending",
      effectiveAt: requestedAt,
    });

    clock = new Date(clock.getTime() + 2 * 60_000);
    await switchIdentity(session, "supervisor");
    const approval = await jsonCommand(
      session,
      `/api/service-contracts/${seeded.id}/commands/approve-termination`,
      {
        expectedVersion: pending.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(approval.status).toBe(200);
    await expect(approval.json()).resolves.toMatchObject({
      contract: {
        effectiveEndsAt: clock.toISOString(),
        termination: {
          status: "approved",
          effectiveMode: "scheduled",
          effectiveAt: clock.toISOString(),
          approvedBy: { identityKey: "supervisor" },
        },
      },
    });
  });

  it("当前终止在主管批准时立即生效且不回溯", async () => {
    const session = await createSession();
    const project = await prepareAcceptedInstallation(session);
    await switchIdentity(session, "sales");
    const startsAt = new Date(clock.getTime() - 60_000).toISOString();
    const endsAt = new Date(
      clock.getTime() + 31 * 24 * 60 * 60_000,
    ).toISOString();
    const proposalResponse = await jsonCommand(
      session,
      "/api/service-contracts",
      {
        idempotencyKey: randomUUID(),
        customerKey: project.customer.key,
        siteId: project.site.id,
        deviceIds: project.devices.map((device) => device.id),
        serviceLevel: "priority",
        startsAt,
        endsAt,
        renewsContractId: null,
      },
    );
    const proposal = (await proposalResponse.json()).contract;
    await switchIdentity(session, "customer_admin");
    const confirmationResponse = await jsonCommand(
      session,
      `/api/service-contracts/${proposal.id}/commands/confirm`,
      {
        expectedVersion: proposal.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    const active = (await confirmationResponse.json()).contract;

    await switchIdentity(session, "sales");
    const terminationProposal = await jsonCommand(
      session,
      `/api/service-contracts/${proposal.id}/commands/propose-termination`,
      {
        expectedVersion: active.stateVersion,
        idempotencyKey: randomUUID(),
        effectiveMode: "upon_approval",
        reason: "客户与销售约定，经主管批准后立即回到标准服务。",
      },
    );
    expect(terminationProposal.status).toBe(200);
    const pending = (await terminationProposal.json()).contract;
    expect(pending.termination).toMatchObject({
      status: "pending",
      effectiveMode: "upon_approval",
      effectiveAt: null,
    });

    clock = new Date(clock.getTime() + 60_000);
    await switchIdentity(session, "supervisor");
    const approval = await jsonCommand(
      session,
      `/api/service-contracts/${proposal.id}/commands/approve-termination`,
      {
        expectedVersion: pending.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    expect(approval.status).toBe(200);
    await expect(approval.json()).resolves.toMatchObject({
      contract: {
        endsAt,
        effectiveEndsAt: clock.toISOString(),
        termination: {
          status: "approved",
          effectiveMode: "upon_approval",
          effectiveAt: clock.toISOString(),
          approvedBy: { identityKey: "supervisor" },
        },
      },
    });
  });

  it("服务请求冻结确认时有效的合同版本且后续合同变化不能改写权益快照", async () => {
    const session = await createSession();
    const project = await prepareAcceptedInstallation(session);
    await switchIdentity(session, "sales");
    const startsAt = new Date(clock.getTime() - 60_000).toISOString();
    const endsAt = new Date(
      clock.getTime() + 31 * 24 * 60 * 60_000,
    ).toISOString();
    const proposalResponse = await jsonCommand(
      session,
      "/api/service-contracts",
      {
        idempotencyKey: randomUUID(),
        customerKey: project.customer.key,
        siteId: project.site.id,
        deviceIds: project.devices.map((device) => device.id),
        serviceLevel: "priority",
        startsAt,
        endsAt,
        renewsContractId: null,
      },
    );
    const proposal = (await proposalResponse.json()).contract;
    await switchIdentity(session, "customer_admin");
    const confirmation = await jsonCommand(
      session,
      `/api/service-contracts/${proposal.id}/commands/confirm`,
      {
        expectedVersion: proposal.stateVersion,
        idempotencyKey: randomUUID(),
      },
    );
    const active = (await confirmation.json()).contract;
    const databaseFacts = await fixture.adminPool.query<{
      request_id: string;
      token_hash: string;
    }>(
      `select object.id as request_id, session.token_hash
       from app.demo_authorization_objects object
       join app.sandbox_sessions session on session.sandbox_id = object.sandbox_id
       where object.sandbox_id = $1
         and object.object_type = 'service_request'
         and object.customer_key = 'qingcheng-yunqili'
       order by object.sort_order
       limit 1`,
      [session.sandboxId],
    );
    const databaseFact = databaseFacts.rows[0];
    const snapshotResult = await fixture.appPool.query<{ payload: unknown }>(
      `select payload
       from app.freeze_service_entitlement_snapshot($1, $2, $3, $4, $5)`,
      [
        session.sandboxId,
        databaseFact.token_hash,
        databaseFact.request_id,
        project.devices[0].id,
        clock.toISOString(),
      ],
    );
    expect(snapshotResult.rows[0]?.payload).toMatchObject({
      serviceRequestObjectId: databaseFact.request_id,
      deviceId: project.devices[0].id,
      serviceLevel: "priority",
      contractId: active.id,
      contractVersionNumber: 2,
      serviceCalendarVersion: "priority-v1",
      immutable: true,
    });

    await switchIdentity(session, "sales");
    const terminationProposal = await jsonCommand(
      session,
      `/api/service-contracts/${active.id}/commands/propose-termination`,
      {
        expectedVersion: active.stateVersion,
        idempotencyKey: randomUUID(),
        effectiveAt: new Date(clock.getTime() + 24 * 60 * 60_000).toISOString(),
        reason: "验证后续合同变化不会改写既有服务权益快照。",
      },
    );
    expect(terminationProposal.status).toBe(200);

    const stored = await fixture.adminPool.query(
      `select contract_id, contract_version_number, service_level,
              service_calendar_version
       from app.service_entitlement_snapshots
       where sandbox_id = $1 and service_request_object_id = $2`,
      [session.sandboxId, databaseFact.request_id],
    );
    expect(stored.rows).toEqual([
      {
        contract_id: active.id,
        contract_version_number: 2,
        service_level: "priority",
        service_calendar_version: "priority-v1",
      },
    ]);
    await expect(
      fixture.adminPool.query(
        `update app.service_entitlement_snapshots
         set service_level = 'standard'
         where sandbox_id = $1 and service_request_object_id = $2`,
        [session.sandboxId, databaseFact.request_id],
      ),
    ).rejects.toThrow(/WEILU_SERVICE_ENTITLEMENT_SNAPSHOT_IMMUTABLE/);
  });
});
