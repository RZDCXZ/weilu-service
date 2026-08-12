import { readApiResponse, type SandboxResponse } from "@/lib/demo-api";
import type {
  AssistedServiceRequestOptions,
  ServiceRequestCommandResult,
  ServiceRequestDetail,
  ServiceRequestSymptom,
  ServiceRequestWorkspace,
  SubmitServiceRequestResult,
} from "@/src/server/sandbox/types";

export type ServiceRequestAttachmentInput = {
  name: string;
  mediaType: "image/jpeg" | "image/png" | "image/webp";
  sizeBytes: number;
  contentBase64: string;
};

export const serviceRequestSymptomOptions: Array<{
  value: ServiceRequestSymptom;
  label: string;
  hint: string;
}> = [
  { value: "burning_smell", label: "闻到焦味", hint: "电气或塑料焦糊气味" },
  { value: "smoke", label: "看到烟雾", hint: "设备附近出现烟或雾" },
  { value: "abnormal_heat", label: "异常发热", hint: "外壳或插头明显过热" },
  { value: "charging_stopped", label: "无法充电", hint: "连接后无法开始充电" },
  { value: "power_loss", label: "设备无电", hint: "屏幕与指示灯均不亮" },
  {
    value: "intermittent_charging",
    label: "充电中断",
    hint: "充电过程反复停止",
  },
  { value: "unusual_noise", label: "异常声响", hint: "出现持续或反复异响" },
  { value: "visible_damage", label: "外观损坏", hint: "外壳或面板可见损坏" },
  { value: "connector_problem", label: "连接器问题", hint: "插头或线缆异常" },
  { value: "other", label: "其他现象", hint: "请在描述中补充" },
];

const safetySymptoms = new Set<ServiceRequestSymptom>([
  "burning_smell",
  "smoke",
  "abnormal_heat",
]);

export function includesSafetySymptom(symptoms: ServiceRequestSymptom[]) {
  return symptoms.some((symptom) => safetySymptoms.has(symptom));
}

const manageableServiceRequestStatuses = new Set([
  "submitted",
  "triage",
  "in_progress",
  "waiting_acceptance",
]);

export function isManageableServiceRequestStatus(status: string) {
  return manageableServiceRequestStatuses.has(status);
}

export function selectServiceRequestDetailId(input: {
  manageOnly: boolean;
  selectedActiveRequestId?: string;
  selectedLatestRequestId?: string;
  fallbackActiveRequestId?: string;
  fallbackLatestRequestId?: string;
}) {
  if (input.manageOnly) {
    return input.selectedActiveRequestId;
  }
  return (
    input.selectedActiveRequestId ??
    input.selectedLatestRequestId ??
    input.fallbackActiveRequestId ??
    input.fallbackLatestRequestId
  );
}

export function serviceRequestCommandIdempotencyKey(
  keyRef: { current: string | undefined },
  fingerprintRef: { current: string | undefined },
  payload: unknown,
) {
  const fingerprint = JSON.stringify(payload);
  if (!keyRef.current || fingerprintRef.current !== fingerprint) {
    keyRef.current = crypto.randomUUID();
    fingerprintRef.current = fingerprint;
  }
  return keyRef.current;
}

export async function serviceRequestFilesToAttachments(files: File[]) {
  return Promise.all(
    files.map(async (file): Promise<ServiceRequestAttachmentInput> => {
      const contentBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("照片读取失败"));
        reader.onload = () => {
          const result = String(reader.result ?? "");
          const separator = result.indexOf(",");
          if (separator < 0) reject(new Error("照片读取失败"));
          else resolve(result.slice(separator + 1));
        };
        reader.readAsDataURL(file);
      });
      return {
        name: file.name,
        mediaType: file.type as ServiceRequestAttachmentInput["mediaType"],
        sizeBytes: file.size,
        contentBase64,
      };
    }),
  );
}

export function readServiceRequestWorkspace() {
  return fetch("/api/service-requests", { cache: "no-store" }).then(
    (response) =>
      readApiResponse<ServiceRequestWorkspace>(
        response,
        "service_request_list_failed",
        "暂时无法读取客户站点、设备与服务请求",
      ),
  );
}

export function readServiceRequest(requestId: string) {
  return fetch(`/api/service-requests/${requestId}`, {
    cache: "no-store",
  }).then((response) =>
    readApiResponse<ServiceRequestDetail>(
      response,
      "service_request_detail_failed",
      "暂时无法读取服务请求详情",
    ),
  );
}

export function submitServiceRequest(
  sandbox: SandboxResponse,
  input: {
    idempotencyKey: string;
    deviceId: string;
    symptoms: ServiceRequestSymptom[];
    description: string;
    attachments: ServiceRequestAttachmentInput[];
  },
) {
  return fetch("/api/service-requests", {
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
    readApiResponse<SubmitServiceRequestResult>(
      response,
      "service_request_submit_failed",
      "服务请求暂时无法提交，请安全重试",
    ),
  );
}

export function addServiceRequestSupplement(
  sandbox: SandboxResponse,
  requestId: string,
  input: {
    idempotencyKey: string;
    expectedVersion: number;
    symptoms: ServiceRequestSymptom[];
    description: string;
    attachments: ServiceRequestAttachmentInput[];
  },
) {
  return fetch(`/api/service-requests/${requestId}/supplements`, {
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
    readApiResponse<ServiceRequestCommandResult>(
      response,
      "service_request_supplement_failed",
      "补充暂时无法提交，请安全重试",
    ),
  );
}

export function cancelServiceRequest(
  sandbox: SandboxResponse,
  requestId: string,
  input: {
    idempotencyKey: string;
    expectedVersion: number;
    reason: string;
  },
) {
  return fetch(`/api/service-requests/${requestId}/cancellation`, {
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
    readApiResponse<ServiceRequestCommandResult>(
      response,
      "service_request_cancel_failed",
      "取消意愿暂时无法提交，请安全重试",
    ),
  );
}

export function decideTemporaryRestoration(
  sandbox: SandboxResponse,
  requestId: string,
  input: {
    idempotencyKey: string;
    expectedVersion: number;
    proposalId?: string | null;
    decision: "accept" | "reject";
    rejectionReason?: string | null;
  },
) {
  return fetch(
    `/api/service-requests/${requestId}/temporary-restoration-decision`,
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
      "temporary_restoration_decision_failed",
      "临时恢复方案决定暂时无法提交，请安全重试",
    ),
  );
}

export function readAssistedServiceRequestOptions() {
  return fetch("/api/service-requests/assisted-options", {
    cache: "no-store",
  }).then((response) =>
    readApiResponse<AssistedServiceRequestOptions>(
      response,
      "assisted_service_request_options_failed",
      "暂时无法读取可代录的客户设备与联系人",
    ),
  );
}

export function submitAssistedServiceRequest(
  sandbox: SandboxResponse,
  input: {
    idempotencyKey: string;
    expectedVersion: number;
    deviceId: string;
    reportContactId: string;
    sourceChannel: "simulated_phone" | "simulated_email" | "in_person";
    symptoms: ServiceRequestSymptom[];
    description: string;
    attachments: ServiceRequestAttachmentInput[];
  },
) {
  return fetch("/api/service-requests/assisted", {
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
    readApiResponse<SubmitServiceRequestResult>(
      response,
      "assisted_service_request_submit_failed",
      "协助报修暂时无法提交，请安全重试",
    ),
  );
}

export function formatServiceRequestDate(value: string) {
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

export function formatServiceMinutes(minutes: number) {
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = minutes / 60;
  return Number.isInteger(hours) ? `${hours} 小时` : `${hours.toFixed(1)} 小时`;
}
