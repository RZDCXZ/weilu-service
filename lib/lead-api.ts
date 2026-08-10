import { readApiResponse, type SandboxResponse } from "@/lib/demo-api";
import type {
  LeadCommandResult,
  LeadDetail,
  LeadList,
  LeadStage,
} from "@/src/server/sandbox/types";

export type {
  LeadCommandResult,
  LeadDetail,
  LeadList,
  LeadOwner,
  LeadStage,
  LeadSummary,
} from "@/src/server/sandbox/types";

export type LeadFilters = {
  owner?: string;
  stage?: LeadStage;
  next?: "overdue" | "today" | "next7" | "none";
};

export async function readLeads(filters: LeadFilters, signal?: AbortSignal) {
  const query = new URLSearchParams();
  if (filters.owner) query.set("owner", filters.owner);
  if (filters.stage) query.set("stage", filters.stage);
  if (filters.next) query.set("next", filters.next);
  const response = await fetch(
    `/api/leads${query.size > 0 ? `?${query.toString()}` : ""}`,
    { cache: "no-store", signal },
  );
  return readApiResponse<LeadList>(
    response,
    "lead_list_failed",
    "暂时无法读取线索列表",
  );
}

export async function readLead(leadId: string, signal?: AbortSignal) {
  const response = await fetch(`/api/leads/${leadId}`, {
    cache: "no-store",
    signal,
  });
  return readApiResponse<LeadDetail>(
    response,
    "lead_read_failed",
    "暂时无法读取线索详情",
  );
}

export type CreateLeadInput = {
  organizationName: string;
  contactName: string;
  region: string;
  installationNeed: string;
  source: string;
  ownerKey: string;
  nextStep: string;
  nextStepAt: string;
  idempotencyKey: string;
};

export async function createLead(
  sandbox: SandboxResponse,
  input: CreateLeadInput,
) {
  const response = await fetch("/api/leads", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-weilu-csrf-token": sandbox.csrfToken,
    },
    body: JSON.stringify({
      identityRevision: sandbox.identityRevision,
      ...input,
    }),
  });
  return readApiResponse<LeadCommandResult>(
    response,
    "lead_create_failed",
    "线索暂时无法创建，请使用相同幂等键安全重试",
  );
}

export type LeadCommandKey =
  "record-follow-up" | "change-owner" | "advance-stage" | "mark-lost";

export async function executeLeadCommand(
  sandbox: SandboxResponse,
  leadId: string,
  commandKey: LeadCommandKey,
  expectedVersion: number,
  idempotencyKey: string,
  payload: Record<string, unknown>,
) {
  const response = await fetch(`/api/leads/${leadId}/commands/${commandKey}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-weilu-csrf-token": sandbox.csrfToken,
    },
    body: JSON.stringify({
      expectedVersion,
      identityRevision: sandbox.identityRevision,
      idempotencyKey,
      ...payload,
    }),
  });
  return readApiResponse<LeadCommandResult>(
    response,
    "lead_command_failed",
    "线索命令暂时无法提交，请使用相同幂等键安全重试",
  );
}
