import { readApiResponse, type SandboxResponse } from "@/lib/demo-api";
import type {
  ServiceSlaPause,
  SlaPauseCommandResult,
  SlaSupervision,
} from "@/src/server/sandbox/types";

export const slaPauseReasonOptions = [
  ["customer_access_unavailable", "客户无法进入现场"],
  ["customer_rescheduled", "客户主动改期"],
  ["awaiting_paid_repair_decision", "等待客户付费维修决定"],
  ["external_power_outage", "外部供电故障"],
] as const satisfies ReadonlyArray<
  readonly [ServiceSlaPause["reasonCode"], string]
>;

export const slaPauseReasonLabels = Object.fromEntries(
  slaPauseReasonOptions,
) as Record<ServiceSlaPause["reasonCode"], string>;

function postSlaCommand<T>(
  sandbox: SandboxResponse,
  path: string,
  input: Record<string, unknown>,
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
      ...input,
    }),
  }).then((response) =>
    readApiResponse<T>(response, fallbackError, fallbackMessage),
  );
}

export function readSlaSupervision(signal?: AbortSignal) {
  return fetch("/api/sla/supervision", { signal }).then((response) =>
    readApiResponse<SlaSupervision>(
      response,
      "sla_supervision_failed",
      "暂时无法读取 SLA 监督事实",
    ),
  );
}

export function proposeServiceSlaPause(
  sandbox: SandboxResponse,
  requestId: string,
  input: {
    idempotencyKey: string;
    expectedCycleNumber: number;
    reasonCode: ServiceSlaPause["reasonCode"];
    evidence: string;
    startsAt: string;
  },
) {
  return postSlaCommand<SlaPauseCommandResult>(
    sandbox,
    `/api/sla/service-requests/${requestId}/pauses`,
    input,
    "sla_pause_proposal_failed",
    "暂停申请暂时无法提交，请安全重试",
  );
}

export function decideServiceSlaPause(
  sandbox: SandboxResponse,
  pauseId: string,
  command: "approve" | "reject",
  input: {
    idempotencyKey: string;
    expectedVersion: number;
    rejectionReason?: string | null;
  },
) {
  return postSlaCommand<SlaPauseCommandResult>(
    sandbox,
    `/api/sla/pauses/${pauseId}/commands/${command}`,
    input,
    "sla_pause_decision_failed",
    "暂停审批暂时无法提交，请安全重试",
  );
}

export function endServiceSlaPause(
  sandbox: SandboxResponse,
  pauseId: string,
  input: { idempotencyKey: string; expectedVersion: number },
) {
  return postSlaCommand<SlaPauseCommandResult>(
    sandbox,
    `/api/sla/pauses/${pauseId}/commands/end`,
    input,
    "sla_pause_end_failed",
    "暂停结束暂时无法提交，请安全重试",
  );
}
