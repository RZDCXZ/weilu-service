import type {
  SurveyAttachment,
  SurveyChecklist,
  SurveyDraft,
  SurveyResult,
  SurveyScheduleResult,
  SurveySchedulingOptions,
  SurveySubmitResult,
  SurveyTaskDetail,
  SurveyTaskList,
} from "@/src/server/sandbox/types";

import {
  normalizeApiError,
  readApiResponse,
  type ApiError,
  type SandboxResponse,
} from "@/lib/demo-api";

async function readSurveyResponse<T>(
  response: Response,
  error: string,
  message: string,
) {
  return readApiResponse<T>(response, error, message);
}

export function readSurveyTasks() {
  return fetch("/api/survey-tasks", { cache: "no-store" }).then((response) =>
    readSurveyResponse<SurveyTaskList>(
      response,
      "survey_list_failed",
      "暂时无法读取勘察任务",
    ),
  );
}

export function readSurveySchedulingOptions(taskId: string) {
  return fetch(`/api/survey-tasks/${taskId}/scheduling-options`, {
    cache: "no-store",
  }).then((response) =>
    readSurveyResponse<SurveySchedulingOptions>(
      response,
      "survey_scheduling_options_failed",
      "暂时无法读取排期约束",
    ),
  );
}

export function readSurveyTask(taskId: string, draftSessionId: string) {
  const query = new URLSearchParams({ draftSessionId });
  return fetch(`/api/survey-tasks/${taskId}?${query}`, {
    cache: "no-store",
  }).then((response) =>
    readSurveyResponse<SurveyTaskDetail>(
      response,
      "survey_detail_failed",
      "暂时无法读取勘察记录",
    ),
  );
}

function postSurveyCommand<T>(
  sandbox: SandboxResponse,
  path: string,
  body: Record<string, unknown>,
  error: string,
  message: string,
) {
  return fetch(path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-weilu-csrf-token": sandbox.csrfToken,
    },
    body: JSON.stringify(body),
  }).then((response) => readSurveyResponse<T>(response, error, message));
}

export function scheduleSurvey(
  sandbox: SandboxResponse,
  input: {
    taskId: string;
    expectedVersion: number;
    idempotencyKey: string;
    engineerKey: string;
    startsAt: string;
    endsAt: string;
  },
) {
  const { taskId, ...body } = input;
  return postSurveyCommand<SurveyScheduleResult>(
    sandbox,
    `/api/survey-tasks/${taskId}/commands/schedule`,
    { identityRevision: sandbox.identityRevision, ...body },
    "survey_schedule_failed",
    "排期暂时无法提交",
  );
}

export function saveSurveyDraft(
  sandbox: SandboxResponse,
  input: {
    taskId: string;
    draftSessionId: string;
    checklist: SurveyChecklist;
    result: SurveyResult | null;
    conclusion: string;
  },
) {
  const { taskId, ...body } = input;
  return postSurveyCommand<{ draft: SurveyDraft }>(
    sandbox,
    `/api/survey-tasks/${taskId}/commands/save-draft`,
    { identityRevision: sandbox.identityRevision, ...body },
    "survey_draft_save_failed",
    "草稿暂时无法保存，当前输入仍保留在本页",
  );
}

export function submitSurveyVersion(
  sandbox: SandboxResponse,
  input: {
    taskId: string;
    expectedVersion: number;
    idempotencyKey: string;
    draftSessionId: string;
    revisionKind: "initial" | "reinspection" | "correction";
    correctsVersionId: string | null;
    correctionReason: string | null;
  },
) {
  const { taskId, ...body } = input;
  return postSurveyCommand<SurveySubmitResult>(
    sandbox,
    `/api/survey-tasks/${taskId}/commands/submit`,
    { identityRevision: sandbox.identityRevision, ...body },
    "survey_submit_failed",
    "勘察版本暂时无法提交",
  );
}

export function removeSurveyAttachment(
  sandbox: SandboxResponse,
  attachmentId: string,
  draftSessionId: string,
) {
  return postSurveyCommand<{ attachment: SurveyAttachment }>(
    sandbox,
    `/api/survey-attachments/${attachmentId}/commands/remove`,
    { identityRevision: sandbox.identityRevision, draftSessionId },
    "attachment_remove_failed",
    "草稿附件暂时无法移除",
  );
}

export function uploadSurveyAttachment(
  sandbox: SandboxResponse,
  input: {
    taskId: string;
    draftSessionId: string;
    uploadId: string;
    file: File;
    visibility: "internal" | "customer";
  },
  onProgress: (progress: number) => void,
) {
  return new Promise<{ attachment: SurveyAttachment }>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", `/api/survey-tasks/${input.taskId}/attachments`);
    request.setRequestHeader("Content-Type", input.file.type);
    request.setRequestHeader("X-Weilu-Csrf-Token", sandbox.csrfToken);
    request.setRequestHeader(
      "X-Weilu-Identity-Revision",
      String(sandbox.identityRevision),
    );
    request.setRequestHeader("X-Weilu-Draft-Session-Id", input.draftSessionId);
    request.setRequestHeader("X-Weilu-Upload-Id", input.uploadId);
    request.setRequestHeader("X-Weilu-File-Name", input.file.name);
    request.setRequestHeader("X-Weilu-Evidence-Visibility", input.visibility);
    request.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    });
    request.addEventListener("load", () => {
      let payload: unknown;
      try {
        payload = JSON.parse(request.responseText);
      } catch {
        reject({
          error: "attachment_upload_failed",
          message: "附件服务返回了无法识别的结果",
        } satisfies ApiError);
        return;
      }
      if (request.status < 200 || request.status >= 300) {
        reject(
          normalizeApiError(
            payload,
            "attachment_upload_failed",
            "附件暂时无法上传",
          ),
        );
        return;
      }
      onProgress(1);
      resolve(payload as { attachment: SurveyAttachment });
    });
    request.addEventListener("error", () =>
      reject({
        error: "attachment_upload_failed",
        message: "网络中断，附件可使用原上传标识安全重试",
      } satisfies ApiError),
    );
    request.send(input.file);
  });
}
