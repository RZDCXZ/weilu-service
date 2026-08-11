import { readApiResponse, type SandboxResponse } from "@/lib/demo-api";
import { remoteServiceRequiresOnsiteTest } from "@/lib/remote-service-api";
import type {
  DispatchInvitationCommandResult,
  DispatchServiceRequestCommandResult,
  DispatchServiceRequestDetail,
  DispatchTriageQueue,
  DispatchWorkOrderCandidates,
  EngineerDispatchInvitationWorkspace,
  ServiceRequestDetail,
  ServiceRequestSymptom,
} from "@/src/server/sandbox/types";

export function dispatchRemoteOnsiteTransitionRequired(detail: {
  request: { symptoms: ServiceRequestSymptom[] };
  supplements: Array<{ symptoms: ServiceRequestSymptom[] }>;
  triageDecision: { decision: "rejected" | "remote" | "onsite" } | null;
  remoteOnsiteFallback: unknown | null;
}) {
  return (
    detail.triageDecision?.decision === "remote" &&
    !detail.remoteOnsiteFallback &&
    remoteServiceRequiresOnsiteTest(detail)
  );
}

export const dispatchSeverityLabels: Record<
  ServiceRequestDetail["request"]["severity"],
  string
> = {
  safety_hazard: "安全危险",
  unavailable: "完全不可用",
  degraded: "功能降级",
  consultation: "咨询维护",
};

export const dispatchPriorityLabels: Record<
  ServiceRequestDetail["request"]["priority"],
  string
> = {
  emergency: "紧急",
  high: "高",
  normal: "普通",
  low: "低",
};

export const dispatchSymptomLabels: Record<string, string> = {
  burning_smell: "闻到焦味",
  smoke: "看到烟雾",
  abnormal_heat: "异常发热",
  charging_stopped: "无法充电",
  power_loss: "设备无电",
  intermittent_charging: "充电中断",
  unusual_noise: "异常声响",
  visible_damage: "外观损坏",
  connector_problem: "连接器问题",
  other: "其他现象",
};

export function readDispatchTriageQueue(
  filter: DispatchTriageQueue["filter"],
  signal?: AbortSignal,
) {
  const query = new URLSearchParams({ filter });
  return fetch(`/api/dispatch/service-requests?${query}`, {
    cache: "no-store",
    signal,
  }).then((response) =>
    readApiResponse<DispatchTriageQueue>(
      response,
      "dispatch_triage_queue_failed",
      "暂时无法读取调度分诊队列",
    ),
  );
}

export function readDispatchServiceRequest(
  requestId: string,
  signal?: AbortSignal,
) {
  return fetch(`/api/dispatch/service-requests/${requestId}`, {
    cache: "no-store",
    signal,
  }).then((response) =>
    readApiResponse<DispatchServiceRequestDetail>(
      response,
      "dispatch_service_request_detail_failed",
      "暂时无法读取调度分诊详情",
    ),
  );
}

export function readDispatchWorkOrderCandidates(
  workOrderId: string,
  signal?: AbortSignal,
) {
  return fetch(`/api/dispatch/work-orders/${workOrderId}/candidates`, {
    cache: "no-store",
    signal,
  }).then((response) =>
    readApiResponse<DispatchWorkOrderCandidates>(
      response,
      "dispatch_invitation_candidates_failed",
      "暂时无法读取工程师候选与硬约束",
    ),
  );
}

export function createDispatchInvitation(
  sandbox: SandboxResponse,
  workOrderId: string,
  input: {
    idempotencyKey: string;
    expectedVersion: number;
    candidateId: string;
  },
) {
  return fetch(`/api/dispatch/work-orders/${workOrderId}/invitations`, {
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
    readApiResponse<DispatchInvitationCommandResult>(
      response,
      "dispatch_invitation_create_failed",
      "派工邀请暂时无法提交，请安全重试",
    ),
  );
}

export function withdrawDispatchInvitation(
  sandbox: SandboxResponse,
  invitationId: string,
  input: { idempotencyKey: string; expectedVersion: number },
) {
  return fetch(`/api/dispatch/invitations/${invitationId}/withdraw`, {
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
    readApiResponse<DispatchInvitationCommandResult>(
      response,
      "dispatch_invitation_withdraw_failed",
      "派工邀请暂时无法撤回，请安全重试",
    ),
  );
}

export function readEngineerDispatchInvitationWorkspace(signal?: AbortSignal) {
  return fetch("/api/engineer/dispatch-invitations", {
    cache: "no-store",
    signal,
  }).then((response) =>
    readApiResponse<EngineerDispatchInvitationWorkspace>(
      response,
      "engineer_dispatch_invitation_list_failed",
      "暂时无法读取待接受派工",
    ),
  );
}

export function acceptDispatchInvitation(
  sandbox: SandboxResponse,
  invitationId: string,
  input: { idempotencyKey: string; expectedVersion: number },
) {
  return fetch(`/api/engineer/dispatch-invitations/${invitationId}/accept`, {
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
    readApiResponse<DispatchInvitationCommandResult>(
      response,
      "dispatch_invitation_accept_failed",
      "派工接受暂时无法提交，请安全重试",
    ),
  );
}

export function rejectDispatchInvitation(
  sandbox: SandboxResponse,
  invitationId: string,
  input: { idempotencyKey: string; expectedVersion: number; reason: string },
) {
  return fetch(`/api/engineer/dispatch-invitations/${invitationId}/reject`, {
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
    readApiResponse<DispatchInvitationCommandResult>(
      response,
      "dispatch_invitation_reject_failed",
      "派工拒绝暂时无法提交，请安全重试",
    ),
  );
}

function dispatchCommand<T>(
  sandbox: SandboxResponse,
  requestId: string,
  command: "first-response" | "triage" | "onsite-fallback",
  input: Record<string, unknown>,
  fallbackError: string,
  fallbackMessage: string,
) {
  return fetch(`/api/dispatch/service-requests/${requestId}/${command}`, {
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

export function recordDispatchFirstResponse(
  sandbox: SandboxResponse,
  requestId: string,
  input: {
    idempotencyKey: string;
    expectedVersion: number;
    channel: "simulated_phone" | "portal_follow_up" | "in_person";
    summary: string;
  },
) {
  return dispatchCommand<DispatchServiceRequestCommandResult>(
    sandbox,
    requestId,
    "first-response",
    input,
    "dispatch_first_response_failed",
    "首次响应暂时无法记录，请安全重试",
  );
}

export function decideDispatchTriage(
  sandbox: SandboxResponse,
  requestId: string,
  input: {
    idempotencyKey: string;
    expectedVersion: number;
    severity: ServiceRequestDetail["request"]["severity"];
    priority: ServiceRequestDetail["request"]["priority"];
    severityOverrideReason: string | null;
    priorityOverrideReason: string | null;
    decision:
      | { kind: "remote" }
      | { kind: "onsite" }
      | {
          kind: "reject";
          reasonCode:
            | "invalid_customer_device_relationship"
            | "not_charging_device_after_sales"
            | "no_meaningful_content";
          reasonDetail: string;
        };
  },
) {
  return dispatchCommand<DispatchServiceRequestCommandResult>(
    sandbox,
    requestId,
    "triage",
    input,
    "dispatch_triage_failed",
    "分诊决定暂时无法提交，请安全重试",
  );
}

export function moveRemoteServiceOnsite(
  sandbox: SandboxResponse,
  requestId: string,
  input: {
    idempotencyKey: string;
    expectedVersion: number;
    reason: string;
  },
) {
  return dispatchCommand<DispatchServiceRequestCommandResult>(
    sandbox,
    requestId,
    "onsite-fallback",
    input,
    "remote_onsite_fallback_failed",
    "暂时无法转入现场服务，请安全重试",
  );
}
