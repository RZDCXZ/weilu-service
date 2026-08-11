import { readApiResponse, type SandboxResponse } from "@/lib/demo-api";
import type {
  EngineerRemoteServiceCommandResult,
  EngineerRemoteServiceWorkspace,
  RemoteServiceGuidanceStep,
  ServiceRequestSymptom,
  ServiceRequestCommandResult,
} from "@/src/server/sandbox/types";

export const defaultRemoteOnsiteFallbackReason =
  "客户尚未确认功能恢复，需要安排现场检查并完成必要测试。";

type RemoteOnsiteTestDetail = {
  request: { symptoms: ServiceRequestSymptom[] };
  supplements: Array<{ symptoms: ServiceRequestSymptom[] }>;
};

export function remoteServiceRequiresOnsiteTest(
  detail: RemoteOnsiteTestDetail,
) {
  const onsiteSymptoms = new Set(["visible_damage", "connector_problem"]);
  return (
    detail.request.symptoms.some((symptom) => onsiteSymptoms.has(symptom)) ||
    detail.supplements.some((supplement) =>
      supplement.symptoms.some((symptom) => onsiteSymptoms.has(symptom)),
    )
  );
}

export function remoteOnsiteFallbackReason(detail: RemoteOnsiteTestDetail) {
  return remoteServiceRequiresOnsiteTest(detail)
    ? "补充症状要求现场检查或测试，必须终止远程路径并安排现场服务。"
    : defaultRemoteOnsiteFallbackReason;
}

export function readEngineerRemoteServiceWorkspace() {
  return fetch("/api/engineer/remote-service-requests", {
    cache: "no-store",
  }).then((response) =>
    readApiResponse<EngineerRemoteServiceWorkspace>(
      response,
      "engineer_remote_service_list_failed",
      "暂时无法读取远程服务任务",
    ),
  );
}

export function submitEngineerRemoteServiceRecord(
  sandbox: SandboxResponse,
  requestId: string,
  input: {
    idempotencyKey: string;
    expectedVersion: number;
    customerSymptoms: string;
    guidanceSteps: RemoteServiceGuidanceStep[];
    customerFeedback: string;
    durationMinutes: number;
    correctionOfRecordId: string | null;
    correctionReason: string | null;
  },
) {
  return fetch(`/api/engineer/service-requests/${requestId}/remote-records`, {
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
    readApiResponse<EngineerRemoteServiceCommandResult>(
      response,
      "engineer_remote_service_record_failed",
      "远程服务记录暂时无法提交，请安全重试",
    ),
  );
}

export function confirmCustomerRemoteResolution(
  sandbox: SandboxResponse,
  requestId: string,
  input: {
    idempotencyKey: string;
    expectedVersion: number;
    remoteRecordId: string;
    expectedRecordVersion: number;
  },
) {
  return fetch(
    `/api/service-requests/${requestId}/remote-resolution-confirmation`,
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
    readApiResponse<ServiceRequestCommandResult>(
      response,
      "customer_remote_resolution_confirmation_failed",
      "恢复确认暂时无法提交，请安全重试",
    ),
  );
}
