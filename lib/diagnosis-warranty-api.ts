import { readApiResponse, type SandboxResponse } from "@/lib/demo-api";
import type {
  FaultCause,
  ServiceVisitDiagnosis,
  ServiceVisitDiagnosisCommandResult,
  ServiceVisitInspectionSteps,
  WarrantyClassification,
  WarrantyClassificationWorkspace,
  ServiceRequestCommandResult,
} from "@/src/server/sandbox/types";

export const faultCauseLabels: Record<FaultCause, string> = {
  manufacturing_defect: "制造 / 设备缺陷",
  installation_defect: "安装缺陷",
  external_cause: "外部原因",
  improper_use: "不当使用",
  normal_wear: "正常磨损",
};

export const warrantyClassificationLabels: Record<
  WarrantyClassification,
  string
> = {
  device_warranty: "设备质保",
  installation_warranty: "安装质保",
  customer_paid: "客户付费",
};

export function readWarrantyClassificationWorkspace(signal?: AbortSignal) {
  return fetch("/api/supervisor/warranty-classifications", {
    cache: "no-store",
    signal,
  }).then((response) =>
    readApiResponse<WarrantyClassificationWorkspace>(
      response,
      "warranty_classification_workspace_failed",
      "暂时无法读取质保判定工作台",
    ),
  );
}

export function submitServiceVisitDiagnosis(
  sandbox: SandboxResponse,
  visitId: string,
  input: {
    idempotencyKey: string;
    expectedVersion: number;
    conclusion: ServiceVisitDiagnosis["conclusion"];
    diagnosisSummary: string;
    faultCause: FaultCause | null;
    inspectionSteps: ServiceVisitInspectionSteps;
    evidence: string;
    customerVisibility: ServiceVisitDiagnosis["customerVisibility"];
  },
) {
  return fetch(`/api/engineer/service-visits/${visitId}/diagnoses`, {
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
    readApiResponse<ServiceVisitDiagnosisCommandResult>(
      response,
      "service_visit_diagnosis_submit_failed",
      "诊断暂时无法正式记录，请安全重试",
    ),
  );
}

export function decideWarrantyClassification(
  sandbox: SandboxResponse,
  requestId: string,
  input: {
    idempotencyKey: string;
    diagnosisId: string;
    expectedDiagnosisVersion: number;
    classification: WarrantyClassification;
    rationale: string;
  },
) {
  return fetch(
    `/api/supervisor/service-requests/${requestId}/warranty-classifications`,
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
      "warranty_classification_decision_failed",
      "质保判定暂时无法正式记录，请安全重试",
    ),
  );
}

export function raiseWarrantyClassificationDispute(
  sandbox: SandboxResponse,
  requestId: string,
  input: {
    idempotencyKey: string;
    originalDecisionId: string;
    expectedOriginalDecisionVersion: number;
    reason: string;
    evidence: string;
  },
) {
  return fetch(
    `/api/customer/service-requests/${requestId}/warranty-classification-disputes`,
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
      "warranty_classification_dispute_failed",
      "质保异议暂时无法正式记录，请安全重试",
    ),
  );
}

export function reviewWarrantyClassification(
  sandbox: SandboxResponse,
  requestId: string,
  input: {
    idempotencyKey: string;
    originalDecisionId: string;
    expectedOriginalDecisionVersion: number;
    disputeId: string;
    expectedDisputeVersion: number;
    classification: WarrantyClassification;
    rationale: string;
  },
) {
  return fetch(
    `/api/reviewer/service-requests/${requestId}/warranty-classification-reviews`,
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
      "warranty_classification_review_failed",
      "独立复核暂时无法正式记录，请安全重试",
    ),
  );
}
