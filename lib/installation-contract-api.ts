import { readApiResponse, type SandboxResponse } from "@/lib/demo-api";
import type {
  InstallationContractCommandResult,
  InstallationContractDetail,
  InstallationContractDraftItemInput,
  InstallationContractList,
  InstallationContractVersion,
} from "@/src/server/sandbox/types";

function readContractResponse<T>(
  response: Response,
  error: string,
  message: string,
) {
  return readApiResponse<T>(response, error, message);
}

export function readInstallationContracts() {
  return fetch("/api/installation-contracts", { cache: "no-store" }).then(
    (response) =>
      readContractResponse<InstallationContractList>(
        response,
        "installation_contract_list_failed",
        "暂时无法读取安装合同列表",
      ),
  );
}

export function readInstallationContract(contractId: string) {
  return fetch(`/api/installation-contracts/${contractId}`, {
    cache: "no-store",
  }).then((response) =>
    readContractResponse<InstallationContractDetail>(
      response,
      "installation_contract_detail_failed",
      "暂时无法读取安装合同详情",
    ),
  );
}

function postInstallationContractCommand<T>(
  sandbox: SandboxResponse,
  contractId: string,
  commandKey: string,
  body: Record<string, unknown>,
  error: string,
  message: string,
) {
  return fetch(
    `/api/installation-contracts/${contractId}/commands/${commandKey}`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-weilu-csrf-token": sandbox.csrfToken,
      },
      body: JSON.stringify({
        identityRevision: sandbox.identityRevision,
        ...body,
      }),
    },
  ).then((response) => readContractResponse<T>(response, error, message));
}

export function saveInstallationContractDraft(
  sandbox: SandboxResponse,
  input: {
    contractId: string;
    expectedVersion: number;
    surveyVersionId: string;
    items: InstallationContractDraftItemInput[];
  },
) {
  const { contractId, ...body } = input;
  return postInstallationContractCommand<{
    version: InstallationContractVersion;
  }>(
    sandbox,
    contractId,
    "save-draft",
    body,
    "installation_contract_draft_save_failed",
    "安装合同草稿暂时无法保存，当前输入仍保留在本页",
  );
}

export function executeInstallationContractCommand(
  sandbox: SandboxResponse,
  input: {
    contractId: string;
    commandKey: "withdraw" | "create-version" | "send" | "reject" | "confirm";
    expectedVersion: number;
    idempotencyKey: string;
  },
) {
  const { contractId, commandKey, ...body } = input;
  return postInstallationContractCommand<InstallationContractCommandResult>(
    sandbox,
    contractId,
    commandKey,
    body,
    "installation_contract_command_failed",
    "安装合同命令暂时无法提交",
  );
}

export function formatRenminbi(amountMinor: number) {
  return new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
    maximumFractionDigits: 0,
  }).format(amountMinor / 100);
}

export function formatContractDeadline(value: string | null) {
  if (!value) return "尚未发送";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}
