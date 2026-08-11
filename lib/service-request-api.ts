import { readApiResponse, type SandboxResponse } from "@/lib/demo-api";
import type {
  ServiceRequestDetail,
  ServiceRequestSymptom,
  ServiceRequestWorkspace,
  SubmitServiceRequestResult,
} from "@/src/server/sandbox/types";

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
    attachments: Array<{
      name: string;
      mediaType: "image/jpeg" | "image/png" | "image/webp";
      sizeBytes: number;
      contentBase64: string;
    }>;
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
