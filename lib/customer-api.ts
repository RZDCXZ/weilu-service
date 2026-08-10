import { readApiResponse, type SandboxResponse } from "@/lib/demo-api";
import type {
  CustomerDetail,
  CustomerList,
  CustomerType,
  LeadConversionOptions,
  LeadConversionResult,
} from "@/src/server/sandbox/types";

export type {
  CustomerContact,
  CustomerDetail,
  CustomerList,
  CustomerRecord,
  CustomerSite,
  CustomerSummary,
  CustomerType,
  LeadConversionOptions,
  LeadConversionResult,
} from "@/src/server/sandbox/types";

export async function readLeadConversionOptions(
  leadId: string,
  fields: {
    customerName?: string;
    contactName?: string;
    siteName?: string;
  },
  signal?: AbortSignal,
) {
  const query = new URLSearchParams();
  if (fields.customerName) query.set("customerName", fields.customerName);
  if (fields.contactName) query.set("contactName", fields.contactName);
  if (fields.siteName) query.set("siteName", fields.siteName);
  const response = await fetch(
    `/api/leads/${leadId}/conversion-options${query.size > 0 ? `?${query.toString()}` : ""}`,
    { cache: "no-store", signal },
  );
  return readApiResponse<LeadConversionOptions>(
    response,
    "lead_conversion_options_failed",
    "暂时无法读取转化关系与相似项",
  );
}

export async function convertLead(
  sandbox: SandboxResponse,
  leadId: string,
  input: {
    expectedVersion: number;
    idempotencyKey: string;
    customer: Record<string, unknown>;
    contact: Record<string, unknown>;
    site: Record<string, unknown>;
  },
) {
  const response = await fetch(`/api/leads/${leadId}/commands/convert`, {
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
  return readApiResponse<LeadConversionResult>(
    response,
    "lead_command_failed",
    "线索转化暂时无法提交，请保留输入并按命令结果处理",
  );
}

export async function readCustomers(
  filters: { query?: string; customerType?: CustomerType },
  signal?: AbortSignal,
) {
  const query = new URLSearchParams();
  if (filters.query) query.set("query", filters.query);
  if (filters.customerType) query.set("type", filters.customerType);
  const response = await fetch(
    `/api/customers${query.size > 0 ? `?${query.toString()}` : ""}`,
    { cache: "no-store", signal },
  );
  return readApiResponse<CustomerList>(
    response,
    "customer_list_failed",
    "暂时无法读取客户列表",
  );
}

export async function readCustomer(customerKey: string, signal?: AbortSignal) {
  const response = await fetch(`/api/customers/${customerKey}`, {
    cache: "no-store",
    signal,
  });
  return readApiResponse<CustomerDetail>(
    response,
    "customer_read_failed",
    "暂时无法读取客户事实详情",
  );
}
