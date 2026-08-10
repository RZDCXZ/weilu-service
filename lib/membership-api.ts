import { readApiResponse, type SandboxResponse } from "@/lib/demo-api";
import type {
  CustomerPortalAccess,
  PortalInvitationCommandResult,
  PortalMembershipCommandResult,
} from "@/src/server/sandbox/types";

export type {
  CustomerPortalAccess,
  PortalInvitation,
  PortalInvitationCommandResult,
  PortalMembership,
  PortalMembershipCommandResult,
} from "@/src/server/sandbox/types";

export async function readCustomerPortalAccess(
  customerKey: string,
  signal?: AbortSignal,
) {
  const response = await fetch(`/api/customers/${customerKey}/portal-access`, {
    cache: "no-store",
    signal,
  });
  return readApiResponse<CustomerPortalAccess>(
    response,
    "customer_portal_access_failed",
    "暂时无法读取客户成员与邀请",
  );
}

export async function createPortalInvitation(
  sandbox: SandboxResponse,
  customerKey: string,
  input: {
    idempotencyKey: string;
    inviteeName: string;
    inviteeEmail: string;
    reason?: string;
  },
) {
  const response = await fetch(
    `/api/customers/${customerKey}/portal-invitations`,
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
  );
  return readApiResponse<PortalInvitationCommandResult>(
    response,
    "portal_invitation_create_failed",
    "门户邀请暂时无法创建，请保留输入并安全重试",
  );
}

export async function revokePortalInvitation(
  sandbox: SandboxResponse,
  customerKey: string,
  invitationId: string,
  input: { expectedVersion: number; idempotencyKey: string },
) {
  const response = await fetch(
    `/api/customers/${customerKey}/portal-invitations/${invitationId}/commands/revoke`,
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
  );
  return readApiResponse<PortalInvitationCommandResult>(
    response,
    "portal_invitation_revoke_failed",
    "门户邀请暂时无法撤销，请安全重试",
  );
}

export async function deactivatePortalMembership(
  sandbox: SandboxResponse,
  customerKey: string,
  membershipId: string,
  input: {
    expectedVersion: number;
    idempotencyKey: string;
    reason: string;
  },
) {
  const response = await fetch(
    `/api/customers/${customerKey}/portal-memberships/${membershipId}/commands/deactivate`,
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
  );
  return readApiResponse<PortalMembershipCommandResult>(
    response,
    "portal_membership_deactivate_failed",
    "客户成员暂时无法停用，请保留原因并安全重试",
  );
}
