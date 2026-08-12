import { sql } from "drizzle-orm";

import type { SandboxCleanupStore } from "@/src/server/sandbox/cleanup";

type EnqueueExpiredInput = Parameters<SandboxCleanupStore["enqueueExpired"]>[0];
type AdvancePortalInvitationExpirationsInput = Parameters<
  SandboxCleanupStore["advancePortalInvitationExpirations"]
>[0];
type AdvanceDispatchInvitationExpirationsInput = Parameters<
  SandboxCleanupStore["advanceDispatchInvitationExpirations"]
>[0];
type AdvanceInstallationContractExpirationsInput = Parameters<
  SandboxCleanupStore["advanceInstallationContractExpirations"]
>[0];
type AdvanceServiceContractExpirationsInput = Parameters<
  SandboxCleanupStore["advanceServiceContractExpirations"]
>[0];
type AdvancePaidRepairPlanExpirationsInput = Parameters<
  NonNullable<SandboxCleanupStore["advancePaidRepairPlanExpirations"]>
>[0];
type ClaimInput = Parameters<SandboxCleanupStore["claim"]>[0];
type FailInput = Parameters<SandboxCleanupStore["fail"]>[0];
type CompleteInput = Parameters<SandboxCleanupStore["complete"]>[0];
type DeliverPendingServiceRequestNotificationsInput = Parameters<
  NonNullable<SandboxCleanupStore["deliverPendingServiceRequestNotifications"]>
>[0];
type AdvanceServiceSlaEventsInput = Parameters<
  NonNullable<SandboxCleanupStore["advanceServiceSlaEvents"]>
>[0];

export function advanceServiceSlaEventsStatement(
  input: AdvanceServiceSlaEventsInput,
) {
  return sql`
    select app.advance_service_sla_events(
      ${input.asOf}::timestamptz,
      ${input.limit}::integer
    ) as payload
  `;
}

export function deliverPendingServiceRequestNotificationsStatement(
  input: DeliverPendingServiceRequestNotificationsInput,
) {
  return sql`
    select app.deliver_pending_service_request_notifications(
      ${input.asOf}::timestamptz,
      ${input.limit}::integer
    ) as delivered_count
  `;
}

export function enqueueExpiredSandboxesStatement(input: EnqueueExpiredInput) {
  return sql`
    select app.enqueue_expired_sandbox_cleanups(
      ${input.asOf}::timestamptz
    ) as enqueued_count
  `;
}

export function advancePortalInvitationExpirationsStatement(
  input: AdvancePortalInvitationExpirationsInput,
) {
  return sql`
    select app.advance_due_customer_portal_invitations(
      ${input.asOf}::timestamptz
    ) as expired_count
  `;
}

export function advanceDispatchInvitationExpirationsStatement(
  input: AdvanceDispatchInvitationExpirationsInput,
) {
  return sql`
    select app.advance_due_dispatch_invitations(
      ${input.asOf}::timestamptz,
      ${input.limit}::integer
    ) as expired_count
  `;
}

export function advanceInstallationContractExpirationsStatement(
  input: AdvanceInstallationContractExpirationsInput,
) {
  return sql`
    select app.advance_due_installation_contract_versions(
      ${input.asOf}::timestamptz
    ) as expired_count
  `;
}

export function advanceServiceContractExpirationsStatement(
  input: AdvanceServiceContractExpirationsInput,
) {
  return sql`
    select app.advance_due_service_contracts(
      ${input.asOf}::timestamptz
    ) as expired_count
  `;
}

export function advancePaidRepairPlanExpirationsStatement(
  input: AdvancePaidRepairPlanExpirationsInput,
) {
  return sql`
    select app.advance_due_paid_repair_plans(
      ${input.asOf}::timestamptz,
      ${input.limit}::integer
    ) as expired_count
  `;
}

export function claimSandboxCleanupStatement(input: ClaimInput) {
  return sql`
    select *
    from app.claim_sandbox_cleanup(
      ${input.asOf}::timestamptz,
      ${input.leaseToken}::uuid,
      ${input.leaseDurationMs}::integer
    )
  `;
}

export function failSandboxCleanupStatement(input: FailInput) {
  return sql`
    select app.fail_sandbox_cleanup(
      ${input.sandboxId}::uuid,
      ${input.leaseToken}::uuid,
      ${input.error},
      ${input.failedAt}::timestamptz
    )
  `;
}

export function completeSandboxCleanupStatement(input: CompleteInput) {
  return sql`
    select app.complete_sandbox_cleanup(
      ${input.sandboxId}::uuid,
      ${input.leaseToken}::uuid,
      ${input.completedAt}::timestamptz
    )
  `;
}
