import { readApiResponse, type SandboxResponse } from "@/lib/demo-api";
import type {
  PaidRepairPart,
  PaidRepairPlanCommandResult,
} from "@/src/server/sandbox/types";

export function publishPaidRepairPlan(
  sandbox: SandboxResponse,
  requestId: string,
  input: {
    idempotencyKey: string;
    originalDecisionId: string;
    expectedOriginalDecisionVersion: number;
    repairScope: string;
    parts: PaidRepairPart[];
    serviceLaborMinutes: number;
    quotedPriceCnyFen: number;
  },
) {
  return fetch(
    `/api/supervisor/service-requests/${requestId}/paid-repair-plans`,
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
    readApiResponse<PaidRepairPlanCommandResult>(
      response,
      "paid_repair_plan_publish_failed",
      "付费维修方案暂时无法发布，请安全重试",
    ),
  );
}

export function decidePaidRepairPlan(
  sandbox: SandboxResponse,
  requestId: string,
  planId: string,
  input: {
    idempotencyKey: string;
    expectedPlanVersion: number;
    decision: "authorize" | "decline";
  },
) {
  return fetch(
    `/api/customer/service-requests/${requestId}/paid-repair-plans/${planId}/decisions`,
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
    readApiResponse<PaidRepairPlanCommandResult>(
      response,
      "paid_repair_plan_decision_failed",
      "维修授权暂时无法记录，请安全重试",
    ),
  );
}
