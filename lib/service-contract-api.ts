import { readApiResponse, type SandboxResponse } from "@/lib/demo-api";
import type {
  ServiceContractCommandResult,
  ServiceContractWorkspace,
} from "@/src/server/sandbox/types";

export function readServiceContracts() {
  return fetch("/api/service-contracts", { cache: "no-store" }).then(
    (response) =>
      readApiResponse<ServiceContractWorkspace>(
        response,
        "service_contract_list_failed",
        "暂时无法读取服务合同与当前权益",
      ),
  );
}

export function proposeServiceContract(
  sandbox: SandboxResponse,
  input: {
    idempotencyKey: string;
    customerKey: string;
    siteId: string;
    deviceIds: string[];
    serviceLevel: "priority";
    startsAt: string;
    endsAt: string;
    renewsContractId: string | null;
  },
) {
  return fetch("/api/service-contracts", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-weilu-csrf-token": sandbox.csrfToken,
    },
    body: JSON.stringify({
      identityRevision: sandbox.identityRevision,
      ...input,
    }),
  }).then((response) =>
    readApiResponse<ServiceContractCommandResult>(
      response,
      "service_contract_proposal_failed",
      "服务合同提议暂时无法提交",
    ),
  );
}

export function executeServiceContractCommand(
  sandbox: SandboxResponse,
  input: {
    contractId: string;
    commandKey: "confirm" | "propose-termination" | "approve-termination";
    expectedVersion: number;
    idempotencyKey: string;
    effectiveMode?: "upon_approval" | "scheduled";
    effectiveAt?: string;
    reason?: string;
  },
) {
  const { contractId, commandKey, ...body } = input;
  return fetch(`/api/service-contracts/${contractId}/commands/${commandKey}`, {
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
    readApiResponse<ServiceContractCommandResult>(
      response,
      "service_contract_command_failed",
      "服务合同命令暂时无法提交",
    ),
  );
}

export function formatServiceContractDate(value: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}
