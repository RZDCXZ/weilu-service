import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import sharp from "sharp";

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

describe("现场勘察排期、版本与私有证据 HTTP 接口", () => {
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

  async function createSession(mode: "full" | "quick" = "full") {
    const response = await fetch(`${apiServer.baseUrl}/api/sandboxes`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: apiServer.baseUrl,
      },
      body: JSON.stringify({ mode, requestId: randomUUID() }),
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
    identityKey: "dispatch" | "engineer" | "supervisor" | "customer_admin",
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

  async function firstSurveyTask(session: SandboxSession) {
    const response = await fetch(`${apiServer.baseUrl}/api/survey-tasks`, {
      headers: { cookie: session.cookie },
    });
    expect(response.status).toBe(200);
    const payload = await response.json();
    return payload.tasks.find(
      (candidate: { reference: string }) => candidate.reference === "SV-001",
    );
  }

  async function scheduleSurvey(
    session: SandboxSession,
    engineerKey = "chen-chuan",
  ) {
    const task = await firstSurveyTask(session);
    const optionsResponse = await fetch(
      `${apiServer.baseUrl}/api/survey-tasks/${task.id}/scheduling-options`,
      { headers: { cookie: session.cookie } },
    );
    expect(optionsResponse.status).toBe(200);
    const options = await optionsResponse.json();
    const response = await jsonCommand(
      session,
      `/api/survey-tasks/${task.id}/commands/schedule`,
      {
        identityRevision: session.identityRevision,
        expectedVersion: task.version,
        idempotencyKey: randomUUID(),
        engineerKey,
        startsAt: options.recommendedSlot.startsAt,
        endsAt: options.recommendedSlot.endsAt,
      },
    );
    expect(response.status).toBe(200);
    const result = await response.json();
    return result.task;
  }

  const completeChecklist = {
    siteAuthorization: "已核验合成站点授权与入场联系人",
    propertyStatus: "物业书面同意在合成停车区施工",
    powerSupplyStatus: "单相 220V 供电状态稳定",
    capacityAssessment: "现有容量可承载 7kW 设备",
    protectionAssessment: "上游保护与独立回路需按整改项补齐",
    routeAssessment: "线路路径可施工且不穿越疏散通道",
    locationAssessment: "安装位置满足维护与车辆通行间距",
    environmentAssessment: "遮雨、通风与防撞条件可补强",
    fireRiskAssessment: "未见即时消防危险，整改后复勘",
  };

  function uploadAttachment(
    session: SandboxSession,
    taskId: string,
    draftSessionId: string,
    input: {
      bytes: Uint8Array;
      contentType: string;
      fileName: string;
      uploadId?: string;
      visibility?: "internal" | "customer";
    },
  ) {
    return fetch(
      `${apiServer.baseUrl}/api/survey-tasks/${taskId}/attachments`,
      {
        method: "POST",
        headers: {
          "content-type": input.contentType,
          cookie: session.cookie,
          origin: apiServer.baseUrl,
          "x-weilu-csrf-token": session.csrfToken,
          "x-weilu-identity-revision": String(session.identityRevision),
          "x-weilu-draft-session-id": draftSessionId,
          "x-weilu-evidence-visibility": input.visibility ?? "internal",
          "x-weilu-file-name": input.fileName,
          "x-weilu-upload-id": input.uploadId ?? randomUUID(),
        },
        body: Buffer.from(input.bytes),
      },
    );
  }

  it("只允许调度把勘察安排给满足技能、安全资格、时段与冲突约束的工程师", async () => {
    const session = await createSession();
    await switchIdentity(session, "dispatch");

    const listResponse = await fetch(`${apiServer.baseUrl}/api/survey-tasks`, {
      headers: { cookie: session.cookie },
    });
    expect(listResponse.status).toBe(200);
    const list = await listResponse.json();
    const task = list.tasks.find(
      (candidate: { reference: string }) => candidate.reference === "SV-001",
    );
    expect(task).toBeDefined();

    const optionsResponse = await fetch(
      `${apiServer.baseUrl}/api/survey-tasks/${task.id}/scheduling-options`,
      { headers: { cookie: session.cookie } },
    );
    expect(optionsResponse.status).toBe(200);
    const options = await optionsResponse.json();
    expect(options.task).toMatchObject({
      id: task.id,
      requiredSkills: ["现场勘察", "7kW 交流充电设备"],
      status: "pending_schedule",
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
          engineerKey: "lin-qi",
          eligible: false,
          blockingReasons: expect.arrayContaining(["缺少所需产品技能"]),
        }),
        expect.objectContaining({
          engineerKey: "zhao-fan",
          eligible: false,
          blockingReasons: expect.arrayContaining(["安全资格已失效"]),
        }),
        expect.objectContaining({
          engineerKey: "sun-ning",
          eligible: false,
          blockingReasons: expect.arrayContaining(["已有排期冲突"]),
        }),
        expect.objectContaining({
          engineerKey: "guo-yu",
          eligible: false,
          blockingReasons: expect.arrayContaining(["当前演示无可提交身份"]),
        }),
      ]),
    );

    const slot = options.recommendedSlot;
    const unqualifiedResponse = await jsonCommand(
      session,
      `/api/survey-tasks/${task.id}/commands/schedule`,
      {
        identityRevision: session.identityRevision,
        expectedVersion: task.version,
        idempotencyKey: randomUUID(),
        engineerKey: "lin-qi",
        startsAt: slot.startsAt,
        endsAt: slot.endsAt,
      },
    );
    expect(unqualifiedResponse.status).toBe(422);
    await expect(unqualifiedResponse.json()).resolves.toMatchObject({
      error: "engineer_ineligible",
      reasons: expect.arrayContaining(["缺少所需产品技能"]),
    });

    const unavailableIdentityResponse = await jsonCommand(
      session,
      `/api/survey-tasks/${task.id}/commands/schedule`,
      {
        identityRevision: session.identityRevision,
        expectedVersion: task.version,
        idempotencyKey: randomUUID(),
        engineerKey: "guo-yu",
        startsAt: slot.startsAt,
        endsAt: slot.endsAt,
      },
    );
    expect(unavailableIdentityResponse.status).toBe(422);
    await expect(unavailableIdentityResponse.json()).resolves.toMatchObject({
      error: "engineer_ineligible",
      reasons: expect.arrayContaining(["当前演示无可提交身份"]),
    });

    const scheduledResponse = await jsonCommand(
      session,
      `/api/survey-tasks/${task.id}/commands/schedule`,
      {
        identityRevision: session.identityRevision,
        expectedVersion: task.version,
        idempotencyKey: randomUUID(),
        engineerKey: "chen-chuan",
        startsAt: slot.startsAt,
        endsAt: slot.endsAt,
      },
    );
    expect(scheduledResponse.status).toBe(200);
    await expect(scheduledResponse.json()).resolves.toMatchObject({
      replayed: false,
      task: {
        id: task.id,
        status: "scheduled",
        assignedEngineer: { engineerKey: "chen-chuan", displayName: "陈川" },
        version: task.version + 1,
      },
    });
  });

  it("工程师恢复本浏览器会话草稿并以新不可变版本表达复勘", async () => {
    const session = await createSession();
    await switchIdentity(session, "dispatch");
    const scheduled = await scheduleSurvey(session);
    await switchIdentity(session, "engineer");
    const draftSessionId = randomUUID();

    const partialDraftResponse = await jsonCommand(
      session,
      `/api/survey-tasks/${scheduled.id}/commands/save-draft`,
      {
        identityRevision: session.identityRevision,
        draftSessionId,
        checklist: {
          siteAuthorization: completeChecklist.siteAuthorization,
        },
        result: null,
        conclusion: "",
      },
    );
    expect(partialDraftResponse.status).toBe(200);
    await expect(partialDraftResponse.json()).resolves.toMatchObject({
      draft: {
        draftSessionId,
        checklist: {
          siteAuthorization: completeChecklist.siteAuthorization,
        },
      },
    });

    const recoveredResponse = await fetch(
      `${apiServer.baseUrl}/api/survey-tasks/${scheduled.id}?draftSessionId=${draftSessionId}`,
      { headers: { cookie: session.cookie } },
    );
    expect(recoveredResponse.status).toBe(200);
    await expect(recoveredResponse.json()).resolves.toMatchObject({
      task: { id: scheduled.id, status: "scheduled" },
      draft: {
        draftSessionId,
        checklist: {
          siteAuthorization: completeChecklist.siteAuthorization,
        },
      },
      versions: [],
      capabilityBoundary:
        "系统记录工程师现场结论，不自动完成电气设计或官方合规判定。",
    });

    const incompleteSubmit = await jsonCommand(
      session,
      `/api/survey-tasks/${scheduled.id}/commands/submit`,
      {
        identityRevision: session.identityRevision,
        expectedVersion: scheduled.version,
        idempotencyKey: randomUUID(),
        draftSessionId,
        revisionKind: "initial",
        correctsVersionId: null,
        correctionReason: null,
      },
    );
    expect(incompleteSubmit.status).toBe(422);
    await expect(incompleteSubmit.json()).resolves.toMatchObject({
      error: "survey_incomplete",
      missingFields: expect.arrayContaining([
        "propertyStatus",
        "fireRiskAssessment",
        "result",
      ]),
    });

    const savedDraftResponse = await jsonCommand(
      session,
      `/api/survey-tasks/${scheduled.id}/commands/save-draft`,
      {
        identityRevision: session.identityRevision,
        draftSessionId,
        checklist: completeChecklist,
        result: "remediation_required",
        conclusion: "补齐独立保护与防撞设施后复勘。",
      },
    );
    expect(savedDraftResponse.status).toBe(200);

    const firstSubmitResponse = await jsonCommand(
      session,
      `/api/survey-tasks/${scheduled.id}/commands/submit`,
      {
        identityRevision: session.identityRevision,
        expectedVersion: scheduled.version,
        idempotencyKey: randomUUID(),
        draftSessionId,
        revisionKind: "initial",
        correctsVersionId: null,
        correctionReason: null,
      },
    );
    expect(firstSubmitResponse.status).toBe(200);
    const firstSubmit = await firstSubmitResponse.json();
    expect(firstSubmit).toMatchObject({
      replayed: false,
      task: { status: "submitted", version: scheduled.version + 1 },
      surveyVersion: {
        versionNumber: 1,
        revisionKind: "initial",
        result: "remediation_required",
        conclusion: "补齐独立保护与防撞设施后复勘。",
        submittedBy: { identityKey: "engineer", displayName: "陈川" },
      },
    });

    await expect(
      fixture.adminPool.query(
        `update app.survey_versions
         set conclusion = '试图覆盖原始结论'
         where sandbox_id = $1 and id = $2`,
        [session.sandboxId, firstSubmit.surveyVersion.id],
      ),
    ).rejects.toThrow(/WEILU_SURVEY_VERSION_IMMUTABLE/);

    await switchIdentity(session, "dispatch");
    const rescheduled = await scheduleSurvey(session);
    expect(rescheduled).toMatchObject({
      status: "scheduled",
      version: firstSubmit.task.version + 1,
    });
    await switchIdentity(session, "engineer");

    const reinspectionDraftSessionId = randomUUID();
    const reinspectionChecklist = {
      ...completeChecklist,
      protectionAssessment: "独立保护已按整改要求完成并现场核验",
      environmentAssessment: "防撞设施与遮雨条件已完成整改",
      fireRiskAssessment: "复勘未见消防风险",
    };
    const reinspectionDraft = await jsonCommand(
      session,
      `/api/survey-tasks/${scheduled.id}/commands/save-draft`,
      {
        identityRevision: session.identityRevision,
        draftSessionId: reinspectionDraftSessionId,
        checklist: reinspectionChecklist,
        result: "installable",
        conclusion: "整改完成，工程师结论为可安装。",
      },
    );
    expect(reinspectionDraft.status).toBe(200);

    const reinspectionResponse = await jsonCommand(
      session,
      `/api/survey-tasks/${scheduled.id}/commands/submit`,
      {
        identityRevision: session.identityRevision,
        expectedVersion: rescheduled.version,
        idempotencyKey: randomUUID(),
        draftSessionId: reinspectionDraftSessionId,
        revisionKind: "reinspection",
        correctsVersionId: firstSubmit.surveyVersion.id,
        correctionReason: "客户完成独立保护与防撞整改",
      },
    );
    expect(reinspectionResponse.status).toBe(200);
    const reinspection = await reinspectionResponse.json();
    expect(reinspection).toMatchObject({
      surveyVersion: {
        versionNumber: 2,
        revisionKind: "reinspection",
        correctsVersionId: firstSubmit.surveyVersion.id,
        result: "installable",
      },
    });

    const versionHistoryResponse = await fetch(
      `${apiServer.baseUrl}/api/survey-tasks/${scheduled.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(versionHistoryResponse.status).toBe(200);
    const history = await versionHistoryResponse.json();
    expect(history.versions).toHaveLength(2);
    expect(history.versions[0]).toMatchObject({
      id: firstSubmit.surveyVersion.id,
      result: "remediation_required",
      conclusion: "补齐独立保护与防撞设施后复勘。",
    });
    expect(history.versions[1]).toMatchObject({
      id: reinspection.surveyVersion.id,
      result: "installable",
    });
  });

  it("只有当前获派工程师可以保存或提交相应勘察任务", async () => {
    const session = await createSession();
    await switchIdentity(session, "dispatch");
    const scheduled = await scheduleSurvey(session);
    await switchIdentity(session, "engineer");
    const draftSessionId = randomUUID();
    const attachmentResponse = await uploadAttachment(
      session,
      scheduled.id,
      draftSessionId,
      {
        bytes: Buffer.from("%PDF-1.7\nreassignment evidence\n%%EOF"),
        contentType: "application/pdf",
        fileName: "before-reassignment.pdf",
      },
    );
    expect(attachmentResponse.status).toBe(201);
    const attachment = await attachmentResponse.json();
    await fixture.adminPool.query(
      `with previous_assignment as (
         update app.survey_assignments
         set is_current = false
         where sandbox_id = $1 and task_id = $2 and is_current
         returning starts_at, ends_at, assigned_by_identity_key
       )
       insert into app.survey_assignments (
         sandbox_id, task_id, engineer_key, starts_at, ends_at,
         assigned_by_identity_key, is_current
       )
       select $1, $2, 'guo-yu', starts_at, ends_at,
         assigned_by_identity_key, true
       from previous_assignment`,
      [session.sandboxId, scheduled.id],
    );

    const response = await jsonCommand(
      session,
      `/api/survey-tasks/${scheduled.id}/commands/save-draft`,
      {
        identityRevision: session.identityRevision,
        draftSessionId,
        checklist: completeChecklist,
        result: "installable",
        conclusion: "不应由未获派工程师提交",
      },
    );
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: "action_forbidden",
    });

    const detailResponse = await fetch(
      `${apiServer.baseUrl}/api/survey-tasks/${scheduled.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(detailResponse.status).toBe(403);
    const attachmentReadResponse = await fetch(
      `${apiServer.baseUrl}/api/survey-attachments/${attachment.attachment.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(attachmentReadResponse.status).toBe(404);
  });

  it("并发排期不会把同一工程师安排到重叠任务", async () => {
    const session = await createSession();
    await switchIdentity(session, "dispatch");
    const firstTask = await firstSurveyTask(session);
    const secondTaskId = randomUUID();
    await fixture.adminPool.query(
      `insert into app.survey_tasks (
         sandbox_id, id, reference, customer_key, site_id, required_skills,
         required_qualification, access_starts_at, access_ends_at,
         proposed_starts_at, proposed_ends_at, created_at
       )
       select sandbox_id, $3, 'SV-002', customer_key, site_id, required_skills,
         required_qualification, access_starts_at, access_ends_at,
         proposed_starts_at, proposed_ends_at, created_at + interval '1 second'
       from app.survey_tasks
       where sandbox_id = $1 and id = $2`,
      [session.sandboxId, firstTask.id, secondTaskId],
    );
    const optionsResponse = await fetch(
      `${apiServer.baseUrl}/api/survey-tasks/${firstTask.id}/scheduling-options`,
      { headers: { cookie: session.cookie } },
    );
    const options = await optionsResponse.json();
    const command = (taskId: string) =>
      jsonCommand(session, `/api/survey-tasks/${taskId}/commands/schedule`, {
        identityRevision: session.identityRevision,
        expectedVersion: 1,
        idempotencyKey: randomUUID(),
        engineerKey: "chen-chuan",
        startsAt: options.recommendedSlot.startsAt,
        endsAt: options.recommendedSlot.endsAt,
      });

    const responses = await Promise.all([
      command(firstTask.id),
      command(secondTaskId),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([
      200, 422,
    ]);
    const rejected = responses.find((response) => response.status === 422);
    await expect(rejected?.json()).resolves.toMatchObject({
      error: "engineer_ineligible",
      reasons: expect.arrayContaining(["已有排期冲突"]),
    });
    const assignments = await fixture.adminPool.query(
      `select count(*)::integer as count
       from app.survey_assignments
       where sandbox_id = $1
         and engineer_key = 'chen-chuan'
         and is_current`,
      [session.sandboxId],
    );
    expect(assignments.rows).toEqual([{ count: 1 }]);
  });

  it("校验真实类型、移除图片元数据、强制下载 PDF 并锁定已提交证据", async () => {
    const session = await createSession();
    await switchIdentity(session, "dispatch");
    const scheduled = await scheduleSurvey(session);
    await switchIdentity(session, "engineer");
    const draftSessionId = randomUUID();

    const exifImage = await sharp({
      create: {
        width: 48,
        height: 48,
        channels: 3,
        background: { r: 184, g: 92, b: 45 },
      },
    })
      .jpeg()
      .withMetadata({
        exif: { IFD0: { Copyright: "synthetic-private-marker" } },
      })
      .toBuffer();
    expect((await sharp(exifImage).metadata()).exif).toBeDefined();

    const imageUploadId = randomUUID();
    const imageUploadInput = {
      bytes: exifImage,
      contentType: "image/jpeg",
      fileName: "survey-photo.jpg",
      uploadId: imageUploadId,
      visibility: "customer" as const,
    };
    const imageUploadResponse = await uploadAttachment(
      session,
      scheduled.id,
      draftSessionId,
      imageUploadInput,
    );
    expect(imageUploadResponse.status).toBe(201);
    const imageUpload = await imageUploadResponse.json();
    expect(imageUpload.attachment).toMatchObject({
      fileName: "survey-photo.jpg",
      contentType: "image/jpeg",
      visibility: "customer",
      state: "draft",
      sanitized: true,
      metadataRemoved: true,
    });
    const imageReplayResponse = await uploadAttachment(
      session,
      scheduled.id,
      draftSessionId,
      imageUploadInput,
    );
    expect(imageReplayResponse.status).toBe(201);
    await expect(imageReplayResponse.json()).resolves.toMatchObject({
      attachment: { id: imageUpload.attachment.id },
    });
    const imageMismatchResponse = await uploadAttachment(
      session,
      scheduled.id,
      draftSessionId,
      { ...imageUploadInput, fileName: "different-name.jpg" },
    );
    expect(imageMismatchResponse.status).toBe(409);
    await expect(imageMismatchResponse.json()).resolves.toMatchObject({
      error: "idempotency_payload_mismatch",
    });

    await switchIdentity(session, "customer_admin");
    const customerDraftResponse = await fetch(
      `${apiServer.baseUrl}/api/survey-attachments/${imageUpload.attachment.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(customerDraftResponse.status).toBe(404);
    await switchIdentity(session, "engineer");

    const imageResponse = await fetch(
      `${apiServer.baseUrl}/api/survey-attachments/${imageUpload.attachment.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(imageResponse.status).toBe(200);
    expect(imageResponse.headers.get("cache-control")).toContain("no-store");
    expect(imageResponse.headers.get("content-disposition")).toBeNull();
    const sanitizedImage = Buffer.from(await imageResponse.arrayBuffer());
    const sanitizedMetadata = await sharp(sanitizedImage).metadata();
    expect(sanitizedMetadata.format).toBe("jpeg");
    expect(sanitizedMetadata.exif).toBeUndefined();

    const pdf = Buffer.from(
      "%PDF-1.7\nsynthetic survey evidence\n%%EOF",
      "utf8",
    );
    const pdfUploadResponse = await uploadAttachment(
      session,
      scheduled.id,
      draftSessionId,
      {
        bytes: pdf,
        contentType: "application/pdf",
        fileName: "survey-note.pdf",
      },
    );
    expect(pdfUploadResponse.status).toBe(201);
    const pdfUpload = await pdfUploadResponse.json();
    const pdfResponse = await fetch(
      `${apiServer.baseUrl}/api/survey-attachments/${pdfUpload.attachment.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(pdfResponse.status).toBe(200);
    expect(pdfResponse.headers.get("content-disposition")).toContain(
      "attachment",
    );
    expect(await pdfResponse.text()).toBe(pdf.toString("utf8"));

    const fakeExtensionResponse = await uploadAttachment(
      session,
      scheduled.id,
      draftSessionId,
      {
        bytes: pdf,
        contentType: "image/jpeg",
        fileName: "not-really-a-photo.jpg",
      },
    );
    expect(fakeExtensionResponse.status).toBe(422);
    await expect(fakeExtensionResponse.json()).resolves.toMatchObject({
      error: "attachment_signature_mismatch",
    });

    const removableUploadResponse = await uploadAttachment(
      session,
      scheduled.id,
      draftSessionId,
      {
        bytes: pdf,
        contentType: "application/pdf",
        fileName: "draft-only.pdf",
      },
    );
    const removable = await removableUploadResponse.json();
    const removeResponse = await jsonCommand(
      session,
      `/api/survey-attachments/${removable.attachment.id}/commands/remove`,
      {
        identityRevision: session.identityRevision,
        draftSessionId,
      },
    );
    expect(removeResponse.status).toBe(200);
    const removedRead = await fetch(
      `${apiServer.baseUrl}/api/survey-attachments/${removable.attachment.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(removedRead.status).toBe(404);

    await jsonCommand(
      session,
      `/api/survey-tasks/${scheduled.id}/commands/save-draft`,
      {
        identityRevision: session.identityRevision,
        draftSessionId,
        checklist: completeChecklist,
        result: "installable",
        conclusion: "工程师现场结论为可安装。",
      },
    );
    const submitResponse = await jsonCommand(
      session,
      `/api/survey-tasks/${scheduled.id}/commands/submit`,
      {
        identityRevision: session.identityRevision,
        expectedVersion: scheduled.version,
        idempotencyKey: randomUUID(),
        draftSessionId,
        revisionKind: "initial",
        correctsVersionId: null,
        correctionReason: null,
      },
    );
    expect(submitResponse.status).toBe(200);

    const removeLockedResponse = await jsonCommand(
      session,
      `/api/survey-attachments/${imageUpload.attachment.id}/commands/remove`,
      {
        identityRevision: session.identityRevision,
        draftSessionId,
      },
    );
    expect(removeLockedResponse.status).toBe(409);
    await expect(removeLockedResponse.json()).resolves.toMatchObject({
      error: "attachment_locked",
    });
    await expect(
      fixture.adminPool.query(
        `delete from app.survey_attachments
         where sandbox_id = $1 and id = $2`,
        [session.sandboxId, imageUpload.attachment.id],
      ),
    ).rejects.toThrow(/WEILU_SURVEY_ATTACHMENT_IMMUTABLE/);

    const otherSandbox = await createSession();
    const crossSandboxResponse = await fetch(
      `${apiServer.baseUrl}/api/survey-attachments/${imageUpload.attachment.id}`,
      { headers: { cookie: otherSandbox.cookie } },
    );
    expect(crossSandboxResponse.status).toBe(404);

    await switchIdentity(session, "customer_admin");
    const customerVisibleResponse = await fetch(
      `${apiServer.baseUrl}/api/survey-attachments/${imageUpload.attachment.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(customerVisibleResponse.status).toBe(200);
    const internalPdfResponse = await fetch(
      `${apiServer.baseUrl}/api/survey-attachments/${pdfUpload.attachment.id}`,
      { headers: { cookie: session.cookie } },
    );
    expect(internalPdfResponse.status).toBe(404);
  });

  it("执行单文件 10MB 与沙箱 20 文件/25MB 配额并随沙箱代次清理", async () => {
    const countSession = await createSession();
    await switchIdentity(countSession, "dispatch");
    const countTask = await scheduleSurvey(countSession);
    await switchIdentity(countSession, "engineer");
    const countDraftSessionId = randomUUID();
    const tinyPdf = Buffer.from("%PDF-1.7\nsynthetic\n%%EOF", "utf8");
    for (let index = 0; index < 20; index += 1) {
      const response = await uploadAttachment(
        countSession,
        countTask.id,
        countDraftSessionId,
        {
          bytes: tinyPdf,
          contentType: "application/pdf",
          fileName: `evidence-${index + 1}.pdf`,
        },
      );
      expect(response.status).toBe(201);
    }
    const twentyFirst = await uploadAttachment(
      countSession,
      countTask.id,
      countDraftSessionId,
      {
        bytes: tinyPdf,
        contentType: "application/pdf",
        fileName: "evidence-21.pdf",
      },
    );
    expect(twentyFirst.status).toBe(413);
    await expect(twentyFirst.json()).resolves.toMatchObject({
      error: "attachment_quota_exceeded",
      quota: { files: 20, bytes: 25 * 1024 * 1024 },
    });

    const byteSession = await createSession();
    await switchIdentity(byteSession, "dispatch");
    const byteTask = await scheduleSurvey(byteSession);
    await switchIdentity(byteSession, "engineer");
    const byteDraftSessionId = randomUUID();
    const nineMegabytePdf = Buffer.concat([
      Buffer.from("%PDF-1.7\n", "utf8"),
      Buffer.alloc(9 * 1024 * 1024 - 9, 0x20),
    ]);
    for (let index = 0; index < 2; index += 1) {
      const response = await uploadAttachment(
        byteSession,
        byteTask.id,
        byteDraftSessionId,
        {
          bytes: nineMegabytePdf,
          contentType: "application/pdf",
          fileName: `large-${index + 1}.pdf`,
        },
      );
      expect(response.status).toBe(201);
    }
    const quotaResponse = await uploadAttachment(
      byteSession,
      byteTask.id,
      byteDraftSessionId,
      {
        bytes: nineMegabytePdf,
        contentType: "application/pdf",
        fileName: "large-3.pdf",
      },
    );
    expect(quotaResponse.status).toBe(413);
    await expect(quotaResponse.json()).resolves.toMatchObject({
      error: "attachment_quota_exceeded",
    });

    const oversizedPdf = Buffer.concat([
      Buffer.from("%PDF-1.7\n", "utf8"),
      Buffer.alloc(10 * 1024 * 1024, 0x20),
    ]);
    const oversizedResponse = await uploadAttachment(
      byteSession,
      byteTask.id,
      byteDraftSessionId,
      {
        bytes: oversizedPdf,
        contentType: "application/pdf",
        fileName: "over-10mb.pdf",
      },
    );
    expect(oversizedResponse.status).toBe(413);
    await expect(oversizedResponse.json()).resolves.toMatchObject({
      error: "attachment_too_large",
      maxBytes: 10 * 1024 * 1024,
    });

    const oldSandboxId = byteSession.sandboxId;
    const resetResponse = await jsonCommand(
      byteSession,
      "/api/sandboxes/reset",
      { requestId: randomUUID(), confirmation: "RESET" },
    );
    expect(resetResponse.status).toBe(200);
    const cleanupResponse = await fetch(
      `${apiServer.baseUrl}/api/jobs/sandbox-cleanup`,
      { method: "POST", headers: { origin: apiServer.baseUrl } },
    );
    expect(cleanupResponse.status).toBe(200);
    const remaining = await fixture.adminPool.query(
      `select count(*)::integer as count
       from app.survey_attachments
       where sandbox_id = $1`,
      [oldSandboxId],
    );
    expect(remaining.rows).toEqual([{ count: 0 }]);
  });
});
