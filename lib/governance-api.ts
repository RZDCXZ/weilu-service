import { readApiResponse, type SandboxResponse } from "@/lib/demo-api";
import type {
  DataCorrectionCommandResult,
  DataCorrectionList,
  InstallationChangeCommandResult,
  InstallationChangeList,
} from "@/src/server/sandbox/types";

function postGovernanceCommand<T>(
  sandbox: SandboxResponse,
  path: string,
  body: Record<string, unknown>,
  fallbackError: string,
  fallbackMessage: string,
) {
  return fetch(path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-weilu-csrf-token": sandbox.csrfToken,
    },
    body: JSON.stringify({
      identityRevision: sandbox.identityRevision,
      ...body,
    }),
  }).then((response) =>
    readApiResponse<T>(response, fallbackError, fallbackMessage),
  );
}

export function readInstallationChanges() {
  return fetch("/api/installation-changes", { cache: "no-store" }).then(
    (response) =>
      readApiResponse<InstallationChangeList>(
        response,
        "installation_change_list_failed",
        "暂时无法读取安装变更记录",
      ),
  );
}

export function createInstallationChange(
  sandbox: SandboxResponse,
  input: {
    projectId: string;
    expectedProjectVersion: number;
    idempotencyKey: string;
    proposedModel: string;
    proposedQuantity: number;
    proposedLocation: string;
    reason: string;
  },
) {
  return postGovernanceCommand<InstallationChangeCommandResult>(
    sandbox,
    "/api/installation-changes",
    input,
    "installation_change_create_failed",
    "安装变更提议暂时无法提交，请保留输入后重试",
  );
}

export function executeInstallationChangeCommand(
  sandbox: SandboxResponse,
  input: {
    changeId: string;
    commandKey:
      | "customer-confirm"
      | "customer-reject"
      | "supervisor-approve"
      | "supervisor-reject"
      | "link-survey";
    expectedVersion: number;
    idempotencyKey: string;
    reason?: string;
    surveyVersionId?: string;
  },
) {
  const { changeId, commandKey, ...body } = input;
  return postGovernanceCommand<InstallationChangeCommandResult>(
    sandbox,
    `/api/installation-changes/${changeId}/commands/${commandKey}`,
    body,
    "installation_change_command_failed",
    "安装变更决定暂时无法提交，请保留当前状态后重试",
  );
}

export function readDataCorrections() {
  return fetch("/api/data-corrections", { cache: "no-store" }).then(
    (response) =>
      readApiResponse<DataCorrectionList>(
        response,
        "data_correction_list_failed",
        "暂时无法读取资料更正记录",
      ),
  );
}

export function createDataCorrection(
  sandbox: SandboxResponse,
  input: {
    targetType: "customer_name" | "site_address";
    customerKey: string;
    siteId: string | null;
    expectedProjectionVersion: number;
    idempotencyKey: string;
    newValue: string;
    reason: string;
  },
) {
  return postGovernanceCommand<DataCorrectionCommandResult>(
    sandbox,
    "/api/data-corrections",
    input,
    "data_correction_create_failed",
    "资料更正提议暂时无法提交，请保留输入后重试",
  );
}

export function executeDataCorrectionCommand(
  sandbox: SandboxResponse,
  input: {
    correctionId: string;
    commandKey: "approve" | "reject";
    expectedVersion: number;
    idempotencyKey: string;
    reason?: string;
  },
) {
  const { correctionId, commandKey, ...body } = input;
  return postGovernanceCommand<DataCorrectionCommandResult>(
    sandbox,
    `/api/data-corrections/${correctionId}/commands/${commandKey}`,
    body,
    "data_correction_command_failed",
    "资料更正决定暂时无法提交，请保留当前状态后重试",
  );
}
