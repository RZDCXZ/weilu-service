import { readApiResponse, type SandboxResponse } from "@/lib/demo-api";
import { remoteServiceRequiresOnsiteTest } from "@/lib/remote-service-api";
import type {
  DispatchInvitationCommandResult,
  DispatchServiceRequestCommandResult,
  DispatchServiceRequestDetail,
  DispatchTriageQueue,
  DispatchWorkOrderCandidates,
  DispatchWorkOrderDetail,
  DispatchWorkOrderList,
  EngineerDispatchInvitationWorkspace,
  EngineerCurrentServiceVisitWorkspace,
  PhysicalIsolationCommandResult,
  PhysicalIsolationChecklist,
  PhysicalIsolationRecord,
  ServiceVisitCommandResult,
  TemporaryRestorationCommandResult,
  ServiceRequestDetail,
  ServiceRequestSymptom,
  WorkOrderTransferCommandResult,
  WorkOrderTransferRequestCommandResult,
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

export function readDispatchWorkOrders(signal?: AbortSignal) {
  return fetch("/api/dispatch/work-orders", {
    cache: "no-store",
    signal,
  }).then((response) =>
    readApiResponse<DispatchWorkOrderList>(
      response,
      "dispatch_work_order_list_failed",
      "暂时无法读取服务工单列表",
    ),
  );
}

export function readDispatchWorkOrderDetail(
  workOrderId: string,
  signal?: AbortSignal,
) {
  return fetch(`/api/dispatch/work-orders/${workOrderId}`, {
    cache: "no-store",
    signal,
  }).then((response) =>
    readApiResponse<DispatchWorkOrderDetail>(
      response,
      "dispatch_work_order_detail_failed",
      "暂时无法读取服务工单详情",
    ),
  );
}

export function scheduleServiceVisit(
  sandbox: SandboxResponse,
  workOrderId: string,
  input: {
    idempotencyKey: string;
    expectedVersion: number;
    startsAt: string;
    endsAt: string;
    customerWindowStartsAt: string;
    customerWindowEndsAt: string;
    purpose: string;
  },
) {
  return fetch(`/api/dispatch/work-orders/${workOrderId}/visits`, {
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
    readApiResponse<ServiceVisitCommandResult>(
      response,
      "service_visit_schedule_failed",
      "服务访问暂时无法安排，请安全重试",
    ),
  );
}

export function transferWorkOrder(
  sandbox: SandboxResponse,
  workOrderId: string,
  input: { idempotencyKey: string; expectedVersion: number; reason: string },
) {
  return fetch(`/api/dispatch/work-orders/${workOrderId}/transfer`, {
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
    readApiResponse<WorkOrderTransferCommandResult>(
      response,
      "service_work_order_transfer_failed",
      "服务转派暂时无法提交，请安全重试",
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

export function readEngineerCurrentServiceVisitWorkspace(signal?: AbortSignal) {
  return fetch("/api/engineer/service-visits/current", {
    cache: "no-store",
    signal,
  }).then((response) =>
    readApiResponse<EngineerCurrentServiceVisitWorkspace>(
      response,
      "engineer_current_service_visit_failed",
      "暂时无法读取当前服务访问",
    ),
  );
}

function serviceVisitPresenceCommand(
  sandbox: SandboxResponse,
  visitId: string,
  action: "arrive" | "depart",
  input: { idempotencyKey: string; expectedVersion: number },
) {
  return fetch(`/api/engineer/service-visits/${visitId}/${action}`, {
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
    readApiResponse<ServiceVisitCommandResult>(
      response,
      `service_visit_${action}_failed`,
      action === "arrive"
        ? "到场记录暂时无法提交，请安全重试"
        : "离场记录暂时无法提交，请安全重试",
    ),
  );
}

export function recordServiceVisitArrival(
  sandbox: SandboxResponse,
  visitId: string,
  input: { idempotencyKey: string; expectedVersion: number },
) {
  return serviceVisitPresenceCommand(sandbox, visitId, "arrive", input);
}

export function recordServiceVisitDeparture(
  sandbox: SandboxResponse,
  visitId: string,
  input: { idempotencyKey: string; expectedVersion: number },
) {
  return serviceVisitPresenceCommand(sandbox, visitId, "depart", input);
}

export function submitServiceVisitPhysicalIsolation(
  sandbox: SandboxResponse,
  visitId: string,
  input: {
    idempotencyKey: string;
    expectedVersion: number;
    checklist: PhysicalIsolationChecklist;
    method: PhysicalIsolationRecord["method"];
    methodDetail: string;
    attachments: Array<{
      name: string;
      mediaType: "image/jpeg" | "image/png" | "image/webp" | "application/pdf";
      sizeBytes: number;
      contentBase64: string;
    }>;
    correctionOfRecordId: string | null;
    correctionReason: string | null;
  },
) {
  return fetch(`/api/engineer/service-visits/${visitId}/physical-isolations`, {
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
    readApiResponse<PhysicalIsolationCommandResult>(
      response,
      "physical_isolation_submit_failed",
      "物理隔离暂时无法正式记录，请安全重试",
    ),
  );
}

export function proposeTemporaryRestoration(
  sandbox: SandboxResponse,
  visitId: string,
  input: {
    idempotencyKey: string;
    expectedVersion: number;
    availableDeviceIds: string[];
    excludedDeviceId: string;
    safetyBoundary: string;
    effectiveScope: string;
    evidence: string;
  },
) {
  return fetch(
    `/api/engineer/service-visits/${visitId}/temporary-restoration-proposals`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-weilu-csrf-token": sandbox.csrfToken,
      },
      body: JSON.stringify({
        identityRevision: sandbox.identityRevision,
        ...input,
      }),
    },
  ).then((response) =>
    readApiResponse<TemporaryRestorationCommandResult>(
      response,
      "temporary_restoration_proposal_failed",
      "临时恢复方案暂时无法提出，请安全重试",
    ),
  );
}

export function requestWorkOrderTransfer(
  sandbox: SandboxResponse,
  workOrderId: string,
  input: { idempotencyKey: string; expectedVersion: number; reason: string },
) {
  return fetch(`/api/engineer/work-orders/${workOrderId}/transfer-requests`, {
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
    readApiResponse<WorkOrderTransferRequestCommandResult>(
      response,
      "service_transfer_request_failed",
      "转派申请暂时无法提交，请安全重试",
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
