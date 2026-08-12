import { Buffer } from "node:buffer";

import { sql } from "drizzle-orm";

import {
  DataCorrectionAccessForbiddenError,
  DataCorrectionIdempotencyMismatchError,
  DataCorrectionNotFoundError,
  DataCorrectionStateInvalidError,
  DataCorrectionTargetInvalidError,
  DispatchInvitationAccessForbiddenError,
  DispatchInvitationCandidateIneligibleError,
  DispatchInvitationExpiredError,
  DispatchInvitationIdempotencyMismatchError,
  DispatchInvitationInputInvalidError,
  DispatchInvitationNotFoundError,
  DispatchInvitationStateInvalidError,
  DispatchInvitationVersionMismatchError,
  LastPortalAdministratorError,
  InstallationContractAccessForbiddenError,
  InstallationContractIdempotencyMismatchError,
  InstallationContractItemsInvalidError,
  InstallationContractNotFoundError,
  InstallationContractStateInvalidError,
  InstallationContractSurveyInvalidError,
  InstallationChangeAccessForbiddenError,
  InstallationChangeIdempotencyMismatchError,
  InstallationChangeNotFoundError,
  InstallationChangeStateInvalidError,
  InstallationChangeSurveyInvalidError,
  InstallationDeviceModelInvalidError,
  InstallationDeviceQuantityExceededError,
  InstallationDeviceSerialConflictError,
  InstallationProjectAccessForbiddenError,
  InstallationProjectCurrentEngineerRequiredError,
  InstallationProjectIdempotencyMismatchError,
  InstallationProjectNotFoundError,
  InstallationProjectScheduleInvalidError,
  InstallationProjectStateInvalidError,
  InstallationProjectTechnicalIncompleteError,
  InstallationTestInvalidError,
  IdentityRevisionMismatchError,
  ObjectVersionMismatchError,
  PortalAccessForbiddenError,
  PortalIdempotencyMismatchError,
  PortalInvitationExpiredError,
  PortalInvitationInvalidError,
  PortalInvitationNotFoundError,
  PortalInvitationUnavailableError,
  PortalMembershipNotFoundError,
  PortalMembershipUnavailableError,
  PortalUserAlreadyAssignedError,
  SurveyAccessForbiddenError,
  SurveyAttachmentIdempotencyMismatchError,
  SurveyAttachmentLockedError,
  SurveyAttachmentNotFoundError,
  PrivateAttachmentQuotaError,
  SurveyEngineerIneligibleError,
  SurveyIdempotencyMismatchError,
  SurveyIncompleteError,
  SurveyNotFoundError,
  SurveyRevisionInvalidError,
  SurveyStateInvalidError,
  ServiceContractAccessForbiddenError,
  ServiceContractIdempotencyMismatchError,
  ServiceContractNotFoundError,
  ServiceContractOverlapError,
  ServiceContractRenewalInvalidError,
  ServiceContractScopeInvalidError,
  ServiceContractStateInvalidError,
  ServiceContractTerminationBackdatedError,
  ServiceContractTerminationInvalidError,
  ServiceRequestAccessForbiddenError,
  ServiceRequestFirstResponseExistsError,
  ServiceRequestFirstResponseRequiredError,
  ServiceRequestFulfillmentPathInvalidError,
  ServiceRequestIdempotencyMismatchError,
  ServiceRequestInputInvalidError,
  ServiceRequestNotFoundError,
  ServiceRequestOverrideReasonRequiredError,
  ServiceRequestRejectionReasonInvalidError,
  ServiceRequestSafetyDowngradeForbiddenError,
  ServiceRequestTriageStateInvalidError,
  ServiceRequestVersionMismatchError,
  ServiceVisitAccessForbiddenError,
  ServiceVisitIdempotencyMismatchError,
  ServiceVisitInputInvalidError,
  ServiceVisitNotFoundError,
  ServiceVisitScheduleInvalidError,
  ServiceVisitStateInvalidError,
  ServiceVisitVersionMismatchError,
  RetiredDeviceServiceRequestError,
  SandboxNotFoundError,
  SlaPauseInputInvalidError,
  SlaPauseNotFoundError,
  SlaPauseStateInvalidError,
} from "@/src/server/sandbox/types";

import type {
  AuthorizedObjectList,
  AssistedServiceRequestOptions,
  CustomerPortalAccess,
  CustomerDetail,
  CustomerList,
  DataCorrectionCommandResult,
  DataCorrectionList,
  DemoCommandResult,
  DemoMode,
  DispatchServiceRequestCommandResult,
  DispatchServiceRequestDetail,
  DispatchInvitation,
  DispatchInvitationCommandResult,
  DispatchWorkOrderCandidates,
  DispatchWorkOrderContext,
  DispatchWorkOrderDetail,
  DispatchWorkOrderList,
  DispatchTriageQueue,
  EngineerDispatchInvitationWorkspace,
  EngineerCurrentServiceVisitWorkspace,
  EngineerRemoteServiceCommandResult,
  EngineerRemoteServiceRequestDetail,
  EngineerRemoteServiceWorkspace,
  InstallationContractDetail,
  InstallationContractCommandResult,
  InstallationContractList,
  InstallationChangeCommandResult,
  InstallationChangeList,
  InstallationProject,
  InstallationProjectCommandResult,
  InstallationProjectList,
  InstallationProjectSchedulingOptions,
  ServiceContractCommandResult,
  ServiceContract,
  ServiceContractWorkspace,
  ServiceRequestWorkspace,
  ServiceRequestDetail,
  ServiceRequestCommandResult,
  TemporaryRestorationCommandResult,
  TemporaryRestorationProposal,
  TemporaryRestorationDecision,
  TemporaryRestorationState,
  ServiceVisit,
  ServiceVisitCommandResult,
  ServiceVisitDiagnosis,
  ServiceVisitDiagnosisCommandResult,
  PhysicalIsolationCommandResult,
  PhysicalIsolationRecord,
  WarrantyClassificationDecision,
  WarrantyClassificationDispute,
  WarrantyClassificationReview,
  WarrantyClassificationState,
  WarrantyClassificationWorkspace,
  PaidRepairPlan,
  PaidRepairPlanCommandResult,
  PaidRepairPlanState,
  WorkOrderTransfer,
  WorkOrderTransferCommandResult,
  WorkOrderTransferRequest,
  WorkOrderTransferRequestCommandResult,
  ServiceSlaPause,
  SlaPauseCommandResult,
  SlaSupervision,
  SubmitServiceRequestResult,
  LeadCommandResult,
  LeadConversionResult,
  LeadConversionOptions,
  LeadDetail,
  LeadList,
  LeadSummary,
  LeadStage,
  PortalInvitation,
  PortalInvitationAcceptanceResult,
  PortalInvitationCommandResult,
  PortalMembership,
  PortalMembershipCommandResult,
  ProvisionSandboxInput,
  ResetSandboxInput,
  SandboxSnapshot,
  SandboxJourney,
  SandboxSeedSnapshot,
  SurveyScheduleResult,
  SurveySchedulingOptions,
  SurveyAttachment,
  SurveyAttachmentFile,
  SurveySubmitResult,
  SurveyTaskDetail,
  SurveyTaskList,
  UpdateJourneyInput,
  WritePermit,
} from "@/src/server/sandbox/types";

type RawSandboxRow = {
  sandbox_id: string;
  generation: number | string;
  created_at: Date | string;
  expires_at: Date | string;
  tour_entry: "WL-SAL03" | "WL-CUS04";
  replayed: boolean;
  identity_key: string;
  display_name: string;
  role_key: string;
  scope_label: string;
  responsibility: string;
  default_screen: string;
  identity_revision: number | string;
  available_identities: SandboxSnapshot["availableIdentities"] | string;
  seed_snapshot: SandboxSeedSnapshot | string;
  journey_snapshot: SandboxJourney | string;
};

export function provisionSandboxStatement(input: ProvisionSandboxInput) {
  return sql`
    select *
    from app.provision_demo_sandbox_v12(
      ${input.sandboxId}::uuid,
      ${input.requestId}::uuid,
      ${input.sessionTokenHash},
      ${input.mode}
    )
  `;
}

export function listInstallationContractsStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
}) {
  return sql`
    select payload
    from app.list_installation_contracts(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash}
    )
  `;
}

export function listServiceRequestsStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  asOf: string;
}) {
  return sql`
    select app.list_customer_service_request_workspace(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.asOf}::timestamptz
    ) as payload
  `;
}

export function listAssistedServiceRequestOptionsStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  asOf: string;
}) {
  return sql`
    select app.list_assisted_service_request_options(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.asOf}::timestamptz
    ) as payload
  `;
}

export function submitServiceRequestStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["submitServiceRequest"]
  >[0],
) {
  return sql`
    with command_context(command_now) as materialized (
      select set_config(
        'app.service_request_command_now',
        ${input.now}::timestamptz::text,
        true
      )
    )
    select result.*
    from command_context
    cross join lateral app.submit_customer_service_request(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.deviceId}::uuid,
      array(
        select jsonb_array_elements_text(${JSON.stringify(input.symptoms)}::jsonb)
      ),
      ${input.description},
      ${JSON.stringify(input.attachments)}::jsonb,
      command_context.command_now::timestamptz
    ) result
  `;
}

export function submitAssistedServiceRequestStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["submitAssistedServiceRequest"]
  >[0],
) {
  return sql`
    with command_context(command_now) as materialized (
      select set_config(
        'app.service_request_command_now',
        ${input.now}::timestamptz::text,
        true
      )
    )
    select result.*
    from command_context
    cross join lateral app.submit_assisted_service_request(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.expectedVersion},
      ${input.deviceId}::uuid,
      ${input.reportContactId}::uuid,
      ${input.sourceChannel},
      array(
        select jsonb_array_elements_text(${JSON.stringify(input.symptoms)}::jsonb)
      ),
      ${input.description},
      ${JSON.stringify(input.attachments)}::jsonb,
      command_context.command_now::timestamptz
    ) result
  `;
}

export function addServiceRequestSupplementStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["addServiceRequestSupplement"]
  >[0],
) {
  return sql`
    with command_context(command_now) as materialized (
      select set_config(
        'app.service_request_command_now',
        ${input.now}::timestamptz::text,
        true
      )
    )
    select result.*
    from command_context
    cross join lateral app.add_customer_service_request_supplement(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.requestId}::uuid,
      ${input.expectedVersion},
      array(
        select jsonb_array_elements_text(${JSON.stringify(input.symptoms)}::jsonb)
      ),
      ${input.description},
      ${JSON.stringify(input.attachments)}::jsonb,
      command_context.command_now::timestamptz
    ) result
  `;
}

export function requestServiceRequestCancellationStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["requestServiceRequestCancellation"]
  >[0],
) {
  return sql`
    select *
    from app.request_customer_service_request_cancellation(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.requestId}::uuid,
      ${input.expectedVersion},
      ${input.reason},
      ${input.now}::timestamptz
    )
  `;
}

export function getDispatchServiceRequestStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  requestId: string;
  asOf: string;
}) {
  return sql`
    select app.get_dispatch_service_request_detail(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.requestId}::uuid,
      ${input.asOf}::timestamptz
    ) as payload
  `;
}

export function listDispatchTriageQueueStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["listDispatchTriageQueue"]
  >[0],
) {
  return sql`
    select app.list_dispatch_triage_queue(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.filter},
      ${input.asOf}::timestamptz
    ) as payload
  `;
}

export function getDispatchWorkOrderCandidatesStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["getDispatchWorkOrderCandidates"]
  >[0],
) {
  return sql`
    select app.get_dispatch_work_order_candidates(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.workOrderId}::uuid,
      ${input.asOf}::timestamptz
    ) as payload
  `;
}

export function listDispatchWorkOrdersStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["listDispatchWorkOrders"]
  >[0],
) {
  return sql`
    select app.list_dispatch_service_work_orders(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.asOf}::timestamptz
    ) as payload
  `;
}

export function getDispatchWorkOrderDetailStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["getDispatchWorkOrderDetail"]
  >[0],
) {
  return sql`
    select app.get_dispatch_service_work_order_detail(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.workOrderId}::uuid,
      ${input.asOf}::timestamptz
    ) as payload
  `;
}

export function createDispatchInvitationStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["createDispatchInvitation"]
  >[0],
) {
  return sql`
    select *
    from app.create_dispatch_invitation(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.workOrderId}::uuid,
      ${input.expectedVersion},
      ${input.candidateId}::uuid,
      ${input.now}::timestamptz
    )
  `;
}

export function withdrawDispatchInvitationStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["withdrawDispatchInvitation"]
  >[0],
) {
  return sql`
    select *
    from app.withdraw_dispatch_invitation(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.invitationId}::uuid,
      ${input.expectedVersion},
      ${input.now}::timestamptz
    )
  `;
}

export function getEngineerDispatchInvitationWorkspaceStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["getEngineerDispatchInvitationWorkspace"]
  >[0],
) {
  return sql`
    select app.get_engineer_dispatch_invitation_workspace(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.asOf}::timestamptz
    ) as payload
  `;
}

export function getEngineerCurrentServiceVisitWorkspaceStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["getEngineerCurrentServiceVisitWorkspace"]
  >[0],
) {
  return sql`
    select app.get_engineer_current_service_visit_workspace(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.asOf}::timestamptz
    ) as payload
  `;
}

export function scheduleServiceVisitStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["scheduleServiceVisit"]
  >[0],
) {
  return sql`
    select *
    from app.schedule_service_visit(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.workOrderId}::uuid,
      ${input.expectedVersion},
      ${input.startsAt}::timestamptz,
      ${input.endsAt}::timestamptz,
      ${input.customerWindowStartsAt}::timestamptz,
      ${input.customerWindowEndsAt}::timestamptz,
      ${input.purpose},
      ${input.now}::timestamptz
    )
  `;
}

function serviceVisitPresenceStatement(
  functionName:
    "record_service_visit_arrival" | "record_service_visit_departure",
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["recordServiceVisitArrival"]
  >[0],
) {
  const functionReference =
    functionName === "record_service_visit_arrival"
      ? sql`app.record_service_visit_arrival`
      : sql`app.record_service_visit_departure`;
  return sql`
    select *
    from ${functionReference}(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.visitId}::uuid,
      ${input.expectedVersion},
      ${input.now}::timestamptz
    )
  `;
}

export function recordServiceVisitArrivalStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["recordServiceVisitArrival"]
  >[0],
) {
  return serviceVisitPresenceStatement("record_service_visit_arrival", input);
}

export function recordServiceVisitDepartureStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["recordServiceVisitDeparture"]
  >[0],
) {
  return serviceVisitPresenceStatement("record_service_visit_departure", input);
}

export function submitServiceVisitPhysicalIsolationStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["submitServiceVisitPhysicalIsolation"]
  >[0],
) {
  return sql`
    select *
    from app.submit_service_visit_physical_isolation(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.visitId}::uuid,
      ${input.expectedVersion},
      ${JSON.stringify(input.checklist)}::jsonb,
      ${input.method},
      ${input.methodDetail},
      ${JSON.stringify(input.attachments)}::jsonb,
      ${input.correctionOfRecordId}::uuid,
      ${input.correctionReason},
      ${input.now}::timestamptz
    )
  `;
}

export function submitServiceVisitDiagnosisStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["submitServiceVisitDiagnosis"]
  >[0],
) {
  return sql`
    select *
    from app.submit_service_visit_diagnosis(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.visitId}::uuid,
      ${input.expectedVersion},
      ${input.conclusion},
      ${input.diagnosisSummary},
      ${input.faultCause},
      ${JSON.stringify(input.inspectionSteps)}::jsonb,
      ${input.evidence},
      ${input.customerVisibility},
      ${input.now}::timestamptz
    )
  `;
}

export function getWarrantyClassificationWorkspaceStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["getWarrantyClassificationWorkspace"]
  >[0],
) {
  return sql`
    select app.get_warranty_classification_workspace(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.asOf}::timestamptz
    ) as payload
  `;
}

export function decideWarrantyClassificationStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["decideWarrantyClassification"]
  >[0],
) {
  return sql`
    select *
    from app.decide_service_warranty_classification(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.requestId}::uuid,
      ${input.diagnosisId}::uuid,
      ${input.expectedDiagnosisVersion},
      ${input.classification},
      ${input.rationale},
      ${input.now}::timestamptz
    )
  `;
}

export function raiseWarrantyClassificationDisputeStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["raiseWarrantyClassificationDispute"]
  >[0],
) {
  return sql`
    select *
    from app.raise_service_warranty_classification_dispute(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.requestId}::uuid,
      ${input.originalDecisionId}::uuid,
      ${input.expectedOriginalDecisionVersion},
      ${input.reason},
      ${input.evidence},
      ${input.now}::timestamptz
    )
  `;
}

export function reviewWarrantyClassificationStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["reviewWarrantyClassification"]
  >[0],
) {
  return sql`
    select *
    from app.review_service_warranty_classification(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.requestId}::uuid,
      ${input.originalDecisionId}::uuid,
      ${input.expectedOriginalDecisionVersion},
      ${input.disputeId}::uuid,
      ${input.expectedDisputeVersion},
      ${input.classification},
      ${input.rationale},
      ${input.now}::timestamptz
    )
  `;
}

export function publishPaidRepairPlanStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["publishPaidRepairPlan"]
  >[0],
) {
  return sql`
    select *
    from app.publish_paid_repair_plan(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.requestId}::uuid,
      ${input.originalDecisionId}::uuid,
      ${input.expectedOriginalDecisionVersion},
      ${input.repairScope},
      ${JSON.stringify(input.parts)}::jsonb,
      ${input.serviceLaborMinutes},
      ${input.quotedPriceCnyFen},
      ${input.now}::timestamptz
    )
  `;
}

export function decidePaidRepairPlanStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["decidePaidRepairPlan"]
  >[0],
) {
  return sql`
    select *
    from app.decide_paid_repair_plan(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.requestId}::uuid,
      ${input.planId}::uuid,
      ${input.expectedPlanVersion},
      ${input.decision},
      ${input.now}::timestamptz
    )
  `;
}

export function proposeTemporaryRestorationStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["proposeTemporaryRestoration"]
  >[0],
) {
  return sql`
    select *
    from app.propose_service_temporary_restoration(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.visitId}::uuid,
      ${input.expectedVersion},
      ${JSON.stringify(input.availableDeviceIds)}::jsonb,
      ${input.excludedDeviceId}::uuid,
      ${input.safetyBoundary},
      ${input.effectiveScope},
      ${input.evidence},
      ${input.now}::timestamptz
    )
  `;
}

export function getServiceVisitPhysicalIsolationAttachmentStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  attachmentId: string;
  asOf: string;
}) {
  return sql`
    select *
    from app.get_service_visit_physical_isolation_attachment(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.attachmentId}::uuid,
      ${input.asOf}::timestamptz
    )
  `;
}

export function requestWorkOrderTransferStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["requestWorkOrderTransfer"]
  >[0],
) {
  return sql`
    select *
    from app.request_service_work_order_transfer(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.workOrderId}::uuid,
      ${input.expectedVersion},
      ${input.reason},
      ${input.now}::timestamptz
    )
  `;
}

export function transferWorkOrderStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["transferWorkOrder"]
  >[0],
) {
  return sql`
    select *
    from app.transfer_service_work_order(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.workOrderId}::uuid,
      ${input.expectedVersion},
      ${input.reason},
      ${input.now}::timestamptz
    )
  `;
}

export function acceptDispatchInvitationStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["acceptDispatchInvitation"]
  >[0],
) {
  return sql`
    select *
    from app.accept_dispatch_invitation(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.invitationId}::uuid,
      ${input.expectedVersion},
      ${input.now}::timestamptz
    )
  `;
}

export function rejectDispatchInvitationStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["rejectDispatchInvitation"]
  >[0],
) {
  return sql`
    select *
    from app.reject_dispatch_invitation(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.invitationId}::uuid,
      ${input.expectedVersion},
      ${input.reason},
      ${input.now}::timestamptz
    )
  `;
}

export function recordDispatchServiceRequestFirstResponseStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["recordDispatchServiceRequestFirstResponse"]
  >[0],
) {
  return sql`
    select *
    from app.record_dispatch_service_request_first_response(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.requestId}::uuid,
      ${input.expectedVersion},
      ${input.channel},
      ${input.summary},
      ${input.now}::timestamptz
    )
  `;
}

export function decideDispatchServiceRequestTriageStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["decideDispatchServiceRequestTriage"]
  >[0],
) {
  return sql`
    select *
    from app.decide_dispatch_service_request_triage(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.requestId}::uuid,
      ${input.expectedVersion},
      ${input.severity},
      ${input.priority},
      ${input.severityOverrideReason},
      ${input.priorityOverrideReason},
      ${input.decision},
      ${input.rejectionReasonCode},
      ${input.rejectionReasonDetail},
      ${input.now}::timestamptz
    )
  `;
}

export function submitEngineerRemoteServiceRecordStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["submitEngineerRemoteServiceRecord"]
  >[0],
) {
  return sql`
    select *
    from app.submit_engineer_remote_service_record(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.requestId}::uuid,
      ${input.expectedVersion},
      ${input.customerSymptoms},
      ${JSON.stringify(input.guidanceSteps)}::jsonb,
      ${input.customerFeedback},
      ${input.durationMinutes},
      ${input.correctionOfRecordId}::uuid,
      ${input.correctionReason},
      ${input.now}::timestamptz
    )
  `;
}

export function listEngineerRemoteServiceRequestsStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["listEngineerRemoteServiceRequests"]
  >[0],
) {
  return sql`
    select app.list_engineer_remote_service_requests(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.asOf}::timestamptz
    ) as payload
  `;
}

export function confirmCustomerRemoteResolutionStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["confirmCustomerRemoteResolution"]
  >[0],
) {
  return sql`
    select *
    from app.confirm_customer_remote_resolution(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.requestId}::uuid,
      ${input.expectedVersion},
      ${input.remoteRecordId}::uuid,
      ${input.expectedRecordVersion},
      ${input.now}::timestamptz
    )
  `;
}

export function decideTemporaryRestorationStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["decideTemporaryRestoration"]
  >[0],
) {
  return sql`
    select *
    from app.decide_service_temporary_restoration(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.requestId}::uuid,
      ${input.proposalId}::uuid,
      ${input.expectedVersion},
      ${input.decision},
      ${input.rejectionReason},
      ${input.now}::timestamptz
    )
  `;
}

export function moveRemoteServiceRequestOnsiteStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["moveRemoteServiceRequestOnsite"]
  >[0],
) {
  return sql`
    select *
    from app.move_remote_service_request_onsite(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.requestId}::uuid,
      ${input.expectedVersion},
      ${input.reason},
      ${input.now}::timestamptz
    )
  `;
}

export function getServiceRequestStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  requestId: string;
  asOf: string;
}) {
  return sql`
    select app.get_customer_service_request_detail(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.requestId}::uuid,
      ${input.asOf}::timestamptz
    ) as payload
  `;
}

export function proposeServiceSlaPauseStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["proposeServiceSlaPause"]
  >[0],
) {
  return sql`
    select * from app.propose_service_sla_pause(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.requestId}::uuid,
      ${input.expectedCycleNumber},
      ${input.reasonCode},
      ${input.evidence},
      ${input.startsAt}::timestamptz,
      ${input.now}::timestamptz
    )
  `;
}

export function decideServiceSlaPauseStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["decideServiceSlaPause"]
  >[0],
) {
  return sql`
    select * from app.decide_service_sla_pause(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.pauseId}::uuid,
      ${input.expectedVersion},
      ${input.decision},
      ${input.rejectionReason},
      ${input.now}::timestamptz
    )
  `;
}

export function endServiceSlaPauseStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["endServiceSlaPause"]
  >[0],
) {
  return sql`
    select * from app.end_service_sla_pause(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.pauseId}::uuid,
      ${input.expectedVersion},
      ${input.now}::timestamptz
    )
  `;
}

export function getSlaSupervisionStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["getSlaSupervision"]
  >[0],
) {
  return sql`
    select app.list_sla_supervision(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.asOf}::timestamptz
    ) as payload
  `;
}

export function getServiceRequestAttachmentStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  requestId: string;
  attachmentId: string;
}) {
  return sql`
    select *
    from app.get_customer_service_request_attachment(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.requestId}::uuid,
      ${input.attachmentId}::uuid
    )
  `;
}

export function deliverServiceRequestNotificationsStatement(input: {
  sandboxId: string;
  requestId: string;
  deliveredAt: string;
}) {
  return sql`
    select app.deliver_service_request_notifications(
      ${input.sandboxId}::uuid,
      ${input.requestId}::uuid,
      ${input.deliveredAt}::timestamptz
    )
  `;
}

export function getInstallationContractStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  contractId: string;
}) {
  return sql`
    select payload
    from app.get_installation_contract(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.contractId}::uuid
    )
  `;
}

export function saveInstallationContractDraftStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["saveInstallationContractDraft"]
  >[0],
) {
  return sql`
    select *
    from app.save_installation_contract_draft(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.contractId}::uuid,
      ${input.expectedVersion},
      ${input.surveyVersionId}::uuid,
      ${JSON.stringify(input.items)}::jsonb,
      ${input.now}::timestamptz
    )
  `;
}

export function executeInstallationContractCommandStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["executeInstallationContractCommand"]
  >[0],
) {
  return sql`
    select *
    from app.execute_installation_contract_command(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.contractId}::uuid,
      ${input.expectedVersion},
      ${input.idempotencyKey}::uuid,
      ${input.commandKey},
      ${input.now}::timestamptz
    )
  `;
}

export function createServiceContractProposalStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["createServiceContractProposal"]
  >[0],
) {
  return sql`
    select *
    from app.create_service_contract_proposal(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.customerKey},
      ${input.siteId}::uuid,
      array(
        select jsonb_array_elements_text(${JSON.stringify(input.deviceIds)}::jsonb)::uuid
      ),
      ${input.serviceLevel},
      ${input.startsAt}::timestamptz,
      ${input.endsAt}::timestamptz,
      ${input.renewsContractId}::uuid,
      ${input.now}::timestamptz
    )
  `;
}

export function executeServiceContractCommandStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["executeServiceContractCommand"]
  >[0],
) {
  return sql`
    select *
    from app.execute_service_contract_command(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.contractId}::uuid,
      ${input.expectedVersion},
      ${input.idempotencyKey}::uuid,
      ${input.commandKey},
      ${JSON.stringify(input.payload)}::jsonb,
      ${input.now}::timestamptz
    )
  `;
}

export function listServiceContractsStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  asOf: string;
}) {
  return sql`
    select payload
    from app.list_service_contracts(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.asOf}::timestamptz
    )
  `;
}

export function getInstallationProjectStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  projectId: string;
}) {
  return sql`
    select payload
    from app.get_installation_project(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.projectId}::uuid
    )
  `;
}

export function listInstallationProjectsStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
}) {
  return sql`
    select payload
    from app.list_installation_projects(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash}
    )
  `;
}

export function getInstallationProjectSchedulingOptionsStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  projectId: string;
}) {
  return sql`
    select payload
    from app.get_installation_project_scheduling_options(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.projectId}::uuid
    )
  `;
}

export function executeInstallationProjectCommandStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["executeInstallationProjectCommand"]
  >[0],
) {
  return sql`
    select *
    from app.execute_installation_project_command(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.projectId}::uuid,
      ${input.expectedVersion},
      ${input.idempotencyKey}::uuid,
      ${input.commandKey},
      ${JSON.stringify(input.payload)}::jsonb,
      ${input.now}::timestamptz
    )
  `;
}

export function createInstallationChangeStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["createInstallationChange"]
  >[0],
) {
  return sql`
    select *
    from app.create_installation_change(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.projectId}::uuid,
      ${input.expectedProjectVersion},
      ${input.idempotencyKey}::uuid,
      ${input.proposedModel},
      ${input.proposedQuantity},
      ${input.proposedLocation},
      ${input.reason},
      ${input.now}::timestamptz
    )
  `;
}

export function listInstallationChangesStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
}) {
  return sql`
    select payload
    from app.list_installation_changes(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash}
    )
  `;
}

export function executeInstallationChangeCommandStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["executeInstallationChangeCommand"]
  >[0],
) {
  return sql`
    select *
    from app.execute_installation_change_command(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.changeId}::uuid,
      ${input.expectedVersion},
      ${input.idempotencyKey}::uuid,
      ${input.commandKey},
      ${JSON.stringify(input.payload)}::jsonb,
      ${input.now}::timestamptz
    )
  `;
}

export function createDataCorrectionStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["createDataCorrection"]
  >[0],
) {
  return sql`
    select *
    from app.create_data_correction(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.targetType},
      ${input.customerKey},
      ${input.siteId}::uuid,
      ${input.expectedProjectionVersion},
      ${input.idempotencyKey}::uuid,
      ${input.newValue},
      ${input.reason},
      ${input.now}::timestamptz
    )
  `;
}

export function listDataCorrectionsStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
}) {
  return sql`
    select payload
    from app.list_data_corrections(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash}
    )
  `;
}

export function executeDataCorrectionCommandStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["executeDataCorrectionCommand"]
  >[0],
) {
  return sql`
    select *
    from app.execute_data_correction_command(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.correctionId}::uuid,
      ${input.expectedVersion},
      ${input.idempotencyKey}::uuid,
      ${input.commandKey},
      ${JSON.stringify(input.payload)}::jsonb,
      ${input.now}::timestamptz
    )
  `;
}

export function listSurveyTasksStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
}) {
  return sql`
    select payload
    from app.list_survey_tasks(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash}
    )
  `;
}

export function getSurveySchedulingOptionsStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  taskId: string;
}) {
  return sql`
    select payload
    from app.get_survey_scheduling_options(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.taskId}::uuid
    )
  `;
}

export function scheduleSurveyTaskStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  identityRevision: number;
  taskId: string;
  expectedVersion: number;
  idempotencyKey: string;
  engineerKey: string;
  startsAt: string;
  endsAt: string;
}) {
  return sql`
    select *
    from app.schedule_survey_task(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.taskId}::uuid,
      ${input.expectedVersion},
      ${input.idempotencyKey}::uuid,
      ${input.engineerKey},
      ${input.startsAt}::timestamptz,
      ${input.endsAt}::timestamptz
    )
  `;
}

export function getSurveyTaskDetailStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  taskId: string;
  draftSessionId?: string;
}) {
  return sql`
    select payload
    from app.get_survey_task_detail(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.taskId}::uuid,
      ${input.draftSessionId ?? null}::uuid
    )
  `;
}

export function saveSurveyDraftStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["saveSurveyDraft"]
  >[0],
) {
  return sql`
    select payload
    from app.save_survey_draft(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.taskId}::uuid,
      ${input.draftSessionId}::uuid,
      ${JSON.stringify(input.checklist)}::jsonb,
      ${input.result ?? null}::text,
      ${input.conclusion}
    )
  `;
}

export function submitSurveyVersionStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["submitSurveyVersion"]
  >[0],
) {
  return sql`
    select *
    from app.submit_survey_version(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.taskId}::uuid,
      ${input.expectedVersion},
      ${input.idempotencyKey}::uuid,
      ${input.draftSessionId}::uuid,
      ${input.revisionKind},
      ${input.correctsVersionId ?? null}::uuid,
      ${input.correctionReason ?? null}::text
    )
  `;
}

export function uploadSurveyAttachmentStatement(
  input: Parameters<
    import("@/src/server/sandbox/types").SandboxStore["uploadSurveyAttachment"]
  >[0],
) {
  return sql`
    select *
    from app.upload_survey_attachment(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.taskId}::uuid,
      ${input.draftSessionId}::uuid,
      ${input.uploadId}::uuid,
      ${input.fileName},
      ${input.contentType},
      ${input.quotaSizeBytes},
      ${input.sha256},
      ${input.visibility},
      ${input.fileBase64},
      ${input.sanitized},
      ${input.metadataRemoved}
    )
  `;
}

export function getSurveyAttachmentStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  attachmentId: string;
}) {
  return sql`
    select *
    from app.get_survey_attachment(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.attachmentId}::uuid
    )
  `;
}

export function listSurveyAttachmentsStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  taskId: string;
}) {
  return sql`
    select payload
    from app.list_survey_attachments(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.taskId}::uuid
    )
  `;
}

export function removeSurveyAttachmentStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  identityRevision: number;
  attachmentId: string;
  draftSessionId: string;
}) {
  return sql`
    select *
    from app.remove_survey_attachment(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.attachmentId}::uuid,
      ${input.draftSessionId}::uuid
    )
  `;
}

export function createPortalInvitationStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  identityRevision: number;
  customerKey: string;
  idempotencyKey: string;
  inviteeName: string;
  inviteeEmail: string;
  reason?: string;
  tokenHash: string;
}) {
  return sql`
    select *
    from app.create_customer_portal_invitation(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.customerKey},
      ${input.idempotencyKey}::uuid,
      ${input.inviteeName},
      ${input.inviteeEmail},
      ${input.reason ?? null}::text,
      ${input.tokenHash}
    )
  `;
}

export function acceptPortalInvitationStatement(input: {
  sandboxId: string;
  customerKey: string;
  idempotencyKey: string;
  tokenHash: string;
}) {
  return sql`
    select *
    from app.accept_customer_portal_invitation(
      ${input.sandboxId}::uuid,
      ${input.customerKey},
      ${input.idempotencyKey}::uuid,
      ${input.tokenHash}
    )
  `;
}

export function consumePortalInvitationPermitStatement(input: {
  sandboxId: string;
  maxRequests: number;
  windowMs: number;
}) {
  return sql`
    select *
    from app.consume_customer_portal_invitation_accept_permit(
      ${input.sandboxId}::uuid,
      ${input.maxRequests},
      ${input.windowMs}
    )
  `;
}

export function recordPortalInvitationAcceptanceDenialStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  customerKey: string;
  tokenHash: string;
}) {
  return sql`
    select app.record_customer_portal_invitation_acceptance_denial(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.customerKey},
      ${input.tokenHash}
    )
  `;
}

export function revokePortalInvitationStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  identityRevision: number;
  customerKey: string;
  invitationId: string;
  expectedVersion: number;
  idempotencyKey: string;
}) {
  return sql`
    select *
    from app.revoke_customer_portal_invitation(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.customerKey},
      ${input.invitationId}::uuid,
      ${input.expectedVersion},
      ${input.idempotencyKey}::uuid
    )
  `;
}

export function getCustomerPortalAccessStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  customerKey: string;
}) {
  return sql`
    select *
    from app.get_customer_portal_access(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.customerKey}
    )
  `;
}

export function deactivatePortalMembershipStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  identityRevision: number;
  customerKey: string;
  membershipId: string;
  expectedVersion: number;
  idempotencyKey: string;
  reason: string;
}) {
  return sql`
    select *
    from app.deactivate_customer_portal_membership(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.customerKey},
      ${input.membershipId}::uuid,
      ${input.expectedVersion},
      ${input.idempotencyKey}::uuid,
      ${input.reason}
    )
  `;
}

export function listLeadsStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  owner?: string;
  stage?: LeadStage;
  next?: "overdue" | "today" | "next7" | "none";
}) {
  return sql`
    select *
    from app.list_crm_leads(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.owner ?? null}::text,
      ${input.stage ?? null}::text,
      ${input.next ?? null}::text
    )
  `;
}

export function getLeadStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  leadId: string;
}) {
  return sql`
    select *
    from app.get_crm_lead(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.leadId}::uuid
    )
  `;
}

export function createLeadStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  identityRevision: number;
  idempotencyKey: string;
  organizationName: string;
  contactName: string;
  region: string;
  installationNeed: string;
  source: string;
  ownerKey: string;
  nextStep: string;
  nextStepAt: string;
}) {
  return sql`
    select *
    from app.create_crm_lead(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.organizationName},
      ${input.contactName},
      ${input.region},
      ${input.installationNeed},
      ${input.source},
      ${input.ownerKey},
      ${input.nextStep},
      ${input.nextStepAt}::timestamptz
    )
  `;
}

export function executeLeadCommandStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  identityRevision: number;
  leadId: string;
  commandKey: string;
  expectedVersion: number;
  idempotencyKey: string;
  payload: Record<string, unknown>;
}) {
  return sql`
    select *
    from app.execute_crm_lead_command(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.leadId}::uuid,
      ${input.commandKey},
      ${input.expectedVersion},
      ${input.idempotencyKey}::uuid,
      ${JSON.stringify(input.payload)}::jsonb
    )
  `;
}

export function convertLeadStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  identityRevision: number;
  leadId: string;
  expectedVersion: number;
  idempotencyKey: string;
  payload: Record<string, unknown>;
}) {
  return sql`
    select *
    from app.convert_crm_lead(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.leadId}::uuid,
      ${input.expectedVersion},
      ${input.idempotencyKey}::uuid,
      ${JSON.stringify(input.payload)}::jsonb
    )
  `;
}

export function getCustomerStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  customerKey: string;
}) {
  return sql`
    select *
    from app.get_crm_customer(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.customerKey}
    )
  `;
}

export function getLeadConversionOptionsStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  leadId: string;
  customerName?: string;
  contactName?: string;
  siteName?: string;
}) {
  return sql`
    select *
    from app.get_crm_lead_conversion_options(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.leadId}::uuid,
      ${input.customerName ?? null},
      ${input.contactName ?? null},
      ${input.siteName ?? null}
    )
  `;
}

export function listCustomersStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  query?: string;
  customerType?: "business" | "personal";
}) {
  return sql`
    select *
    from app.list_crm_customers(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.query ?? null},
      ${input.customerType ?? null}
    )
  `;
}

export function resetSandboxStatement(input: ResetSandboxInput) {
  return sql`
    select *
    from app.reset_demo_sandbox(
      ${input.sourceSandboxId}::uuid,
      ${input.sourceSessionTokenHash},
      ${input.requestId}::uuid,
      ${input.targetSandboxId}::uuid,
      ${input.targetSessionTokenHash}
    )
  `;
}

export function updateJourneyStatement(input: UpdateJourneyInput) {
  return sql`
    select *
    from app.update_demo_journey(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.action},
      ${input.revision},
      ${input.stepIndex ?? null}::integer
    )
  `;
}

export function listObjectsStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
}) {
  return sql`
    select *
    from app.list_demo_objects(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash}
    )
  `;
}

export function executeCommandStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  identityKey: string;
  identityRevision: number;
  objectId: string;
  commandKey: string;
  expectedVersion: number;
  idempotencyKey: string;
}) {
  return sql`
    select *
    from app.execute_demo_command(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityKey},
      ${input.identityRevision},
      ${input.objectId}::uuid,
      ${input.commandKey},
      ${input.expectedVersion},
      ${input.idempotencyKey}::uuid
    )
  `;
}

export function recordCommandDenialStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  identityKey: string;
  identityRevision: number;
  objectId: string;
  commandKey: string;
  reasonCode: string;
}) {
  return sql`
    select app.record_demo_command_denial(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityKey},
      ${input.identityRevision},
      ${input.objectId}::uuid,
      ${input.commandKey},
      ${input.reasonCode}
    )
  `;
}

export function consumeWritePermitStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  maxRequests: number;
  windowMs: number;
}) {
  return sql`
    select *
    from app.consume_demo_write_permit(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.maxRequests},
      ${input.windowMs}
    )
  `;
}

export function currentSandboxStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
}) {
  return sql`
    select *
    from app.read_current_sandbox_v3(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash}
    )
  `;
}

export function switchIdentityStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  identityKey: string;
  expectedIdentityRevision: number;
}) {
  return sql`
    select *
    from app.switch_demo_identity_v2(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityKey},
      ${input.expectedIdentityRevision}
    )
  `;
}

export function rowsFromResult(result: unknown): RawSandboxRow[] {
  if (Array.isArray(result)) return result as RawSandboxRow[];
  if (result && typeof result === "object" && "rows" in result) {
    const rows = (result as { rows?: unknown }).rows;
    if (Array.isArray(rows)) return rows as RawSandboxRow[];
  }
  return [];
}

type RawObjectListRow = {
  identity_key: string;
  display_name: string;
  identity_revision: number | string;
  objects: AuthorizedObjectList["objects"] | string;
};

export function objectListFromResult(result: unknown): AuthorizedObjectList {
  const rows = Array.isArray(result)
    ? (result as RawObjectListRow[])
    : result && typeof result === "object" && "rows" in result
      ? ((result as { rows?: RawObjectListRow[] }).rows ?? [])
      : [];
  const row = rows[0];
  if (!row) throw new Error("对象列表事务没有返回结果");
  return {
    identity: {
      identityKey: row.identity_key,
      displayName: row.display_name,
      identityRevision: Number(row.identity_revision),
    },
    objects:
      typeof row.objects === "string"
        ? (JSON.parse(row.objects) as AuthorizedObjectList["objects"])
        : row.objects,
  };
}

type RawLeadListRow = {
  identity_key: string;
  display_name: string;
  identity_revision: number | string;
  as_of: Date | string;
  filters: LeadList["filters"] | string;
  summary: LeadList["summary"] | string;
  owners: LeadList["owners"] | string;
  leads: LeadList["leads"] | string;
};

function jsonValue<T>(value: T | string): T {
  return typeof value === "string" ? (JSON.parse(value) as T) : value;
}

function isoOrNull(value: string | null) {
  return value ? iso(value) : null;
}

function normalizeLead(lead: LeadSummary): LeadSummary {
  return {
    ...lead,
    nextStepAt: isoOrNull(lead.nextStepAt),
    createdAt: iso(lead.createdAt),
    updatedAt: iso(lead.updatedAt),
  };
}

export function leadListFromResult(result: unknown): LeadList {
  const rows = Array.isArray(result)
    ? (result as RawLeadListRow[])
    : result && typeof result === "object" && "rows" in result
      ? ((result as { rows?: RawLeadListRow[] }).rows ?? [])
      : [];
  const row = rows[0];
  if (!row) throw new Error("线索列表事务没有返回结果");
  return {
    identity: {
      identityKey: row.identity_key,
      displayName: row.display_name,
      identityRevision: Number(row.identity_revision),
    },
    asOf: iso(row.as_of),
    filters: jsonValue(row.filters),
    summary: jsonValue(row.summary),
    owners: jsonValue(row.owners),
    leads: jsonValue<LeadList["leads"]>(row.leads).map(normalizeLead),
  };
}

type RawLeadDetailRow = { detail: LeadDetail | string };

export function leadDetailFromResult(result: unknown): LeadDetail | null {
  const rows = Array.isArray(result)
    ? (result as RawLeadDetailRow[])
    : result && typeof result === "object" && "rows" in result
      ? ((result as { rows?: RawLeadDetailRow[] }).rows ?? [])
      : [];
  if (!rows[0]) return null;
  const detail = jsonValue(rows[0].detail);
  return {
    ...detail,
    lead: normalizeLead(detail.lead),
    followUps: detail.followUps.map((followUp) => ({
      ...followUp,
      occurredAt: iso(followUp.occurredAt),
      nextStepAt: iso(followUp.nextStepAt),
      recordedAt: iso(followUp.recordedAt),
    })),
    ownerHistory: detail.ownerHistory.map((event) => ({
      ...event,
      occurredAt: iso(event.occurredAt),
    })),
    stageHistory: detail.stageHistory.map((event) => ({
      ...event,
      occurredAt: iso(event.occurredAt),
    })),
    timeline: detail.timeline.map((event) => ({
      ...event,
      occurredAt: iso(event.occurredAt),
    })),
  };
}

type RawLeadCommandRow = {
  result_snapshot: LeadCommandResult["lead"] | string;
  replayed: boolean;
  completed_at: Date | string;
};

export function leadCommandFromResult(result: unknown): LeadCommandResult {
  const rows = Array.isArray(result)
    ? (result as RawLeadCommandRow[])
    : result && typeof result === "object" && "rows" in result
      ? ((result as { rows?: RawLeadCommandRow[] }).rows ?? [])
      : [];
  const row = rows[0];
  if (!row) throw new Error("线索命令事务没有返回结果");
  return {
    lead: normalizeLead(jsonValue(row.result_snapshot)),
    replayed: row.replayed,
    completedAt: iso(row.completed_at),
  };
}

type RawLeadConversionRow = {
  result_snapshot: Pick<LeadConversionResult, "lead" | "relationship"> | string;
  replayed: boolean;
  completed_at: Date | string;
};

export function leadConversionFromResult(
  result: unknown,
): LeadConversionResult {
  const rows = Array.isArray(result)
    ? (result as RawLeadConversionRow[])
    : result && typeof result === "object" && "rows" in result
      ? ((result as { rows?: RawLeadConversionRow[] }).rows ?? [])
      : [];
  const row = rows[0];
  if (!row) throw new Error("线索转化事务没有返回结果");
  const snapshot = jsonValue(row.result_snapshot);
  return {
    lead: normalizeLead(snapshot.lead),
    relationship: {
      ...snapshot.relationship,
      customer: {
        ...snapshot.relationship.customer,
        createdAt: iso(snapshot.relationship.customer.createdAt),
      },
      contact: {
        ...snapshot.relationship.contact,
        createdAt: iso(snapshot.relationship.contact.createdAt),
      },
      site: {
        ...snapshot.relationship.site,
        createdAt: iso(snapshot.relationship.site.createdAt),
      },
      convertedAt: iso(snapshot.relationship.convertedAt),
    },
    replayed: row.replayed,
    completedAt: iso(row.completed_at),
  };
}

type RawLeadConversionOptionsRow = { options: LeadConversionOptions | string };

export function leadConversionOptionsFromResult(
  result: unknown,
): LeadConversionOptions | null {
  const rows = Array.isArray(result)
    ? (result as RawLeadConversionOptionsRow[])
    : result && typeof result === "object" && "rows" in result
      ? ((result as { rows?: RawLeadConversionOptionsRow[] }).rows ?? [])
      : [];
  if (!rows[0]) return null;
  const options = jsonValue(rows[0].options);
  const normalizeCustomer = (customer: CustomerDetail["customer"]) => ({
    ...customer,
    createdAt: iso(customer.createdAt),
  });
  const normalizeContact = (contact: CustomerDetail["contacts"][number]) => ({
    ...contact,
    createdAt: iso(contact.createdAt),
  });
  const normalizeSite = (site: CustomerDetail["sites"][number]) => ({
    ...site,
    createdAt: iso(site.createdAt),
  });
  return {
    lead: normalizeLead(options.lead),
    customers: options.customers.map((choice) => ({
      customer: normalizeCustomer(choice.customer),
      contacts: choice.contacts.map(normalizeContact),
      sites: choice.sites.map(normalizeSite),
    })),
    suggestions: {
      customers: options.suggestions.customers.map((customer) => ({
        ...normalizeCustomer(customer),
        reason: customer.reason,
      })),
      contacts: options.suggestions.contacts.map((contact) => ({
        ...normalizeContact(contact),
        reason: contact.reason,
      })),
      sites: options.suggestions.sites.map((site) => ({
        ...normalizeSite(site),
        reason: site.reason,
      })),
    },
  };
}

type RawCustomerDetailRow = { detail: CustomerDetail | string };

export function customerDetailFromResult(
  result: unknown,
): CustomerDetail | null {
  const rows = Array.isArray(result)
    ? (result as RawCustomerDetailRow[])
    : result && typeof result === "object" && "rows" in result
      ? ((result as { rows?: RawCustomerDetailRow[] }).rows ?? [])
      : [];
  if (!rows[0]) return null;
  const detail = jsonValue(rows[0].detail);
  return {
    ...detail,
    customer: { ...detail.customer, createdAt: iso(detail.customer.createdAt) },
    contacts: detail.contacts.map((contact) => ({
      ...contact,
      createdAt: iso(contact.createdAt),
    })),
    sites: detail.sites.map((site) => ({
      ...site,
      createdAt: iso(site.createdAt),
    })),
    contractSummary: {
      installationContracts: Number(
        detail.contractSummary.installationContracts,
      ),
    },
    serviceSummary: {
      activeRequests: Number(detail.serviceSummary.activeRequests),
    },
    timeline: detail.timeline.map((event) => ({
      ...event,
      occurredAt: iso(event.occurredAt),
    })),
  };
}

type RawCustomerListRow = {
  filters: CustomerList["filters"] | string;
  summary: CustomerList["summary"] | string;
  customers: CustomerList["customers"] | string;
};

export function customerListFromResult(result: unknown): CustomerList {
  const rows = Array.isArray(result)
    ? (result as RawCustomerListRow[])
    : result && typeof result === "object" && "rows" in result
      ? ((result as { rows?: RawCustomerListRow[] }).rows ?? [])
      : [];
  const row = rows[0];
  if (!row) throw new Error("客户列表事务没有返回结果");
  const summary = jsonValue(row.summary);
  return {
    filters: jsonValue(row.filters),
    summary: {
      all: Number(summary.all),
      matching: Number(summary.matching),
    },
    customers: jsonValue<CustomerList["customers"]>(row.customers).map(
      (customer) => ({
        ...customer,
        createdAt: iso(customer.createdAt),
        contactCount: Number(customer.contactCount),
        siteCount: Number(customer.siteCount),
        installationContractCount: Number(customer.installationContractCount),
        activeServiceCount: Number(customer.activeServiceCount),
      }),
    ),
  };
}

type RawJsonPayloadRow = { payload: unknown };

export function installationContractListFromResult(
  result: unknown,
): InstallationContractList {
  const row = (result as { rows?: RawJsonPayloadRow[] }).rows?.[0];
  if (!row) throw new Error("安装合同列表查询没有返回结果");
  return jsonValue(row.payload) as InstallationContractList;
}

export function installationContractDetailFromResult(
  result: unknown,
): InstallationContractDetail | null {
  const row = (result as { rows?: RawJsonPayloadRow[] }).rows?.[0];
  return row ? (jsonValue(row.payload) as InstallationContractDetail) : null;
}

type RawInstallationContractMutationRow = {
  result_snapshot: unknown;
  replayed?: boolean;
  completed_at?: Date | string;
  error_code: string | null;
};

function throwInstallationContractError(errorCode: string | null) {
  if (!errorCode) return;
  if (errorCode === "WEILU_INSTALLATION_CONTRACT_NOT_FOUND") {
    throw new InstallationContractNotFoundError();
  }
  if (errorCode === "WEILU_INSTALLATION_CONTRACT_ACCESS_FORBIDDEN") {
    throw new InstallationContractAccessForbiddenError();
  }
  if (errorCode === "WEILU_INSTALLATION_CONTRACT_STATE_INVALID") {
    throw new InstallationContractStateInvalidError();
  }
  if (errorCode === "WEILU_INSTALLATION_CONTRACT_IDEMPOTENCY_MISMATCH") {
    throw new InstallationContractIdempotencyMismatchError();
  }
  if (errorCode === "WEILU_INSTALLATION_CONTRACT_SURVEY_INVALID") {
    throw new InstallationContractSurveyInvalidError();
  }
  if (errorCode === "WEILU_INSTALLATION_CONTRACT_ITEMS_INVALID") {
    throw new InstallationContractItemsInvalidError();
  }
  if (errorCode === "WEILU_OBJECT_VERSION_MISMATCH") {
    throw new ObjectVersionMismatchError();
  }
  throw new Error(`未知的安装合同错误：${errorCode}`);
}

export function installationContractDraftFromResult(result: unknown): {
  version: import("@/src/server/sandbox/types").InstallationContractVersion;
} {
  const row = (result as { rows?: RawInstallationContractMutationRow[] })
    .rows?.[0];
  if (!row) throw new InstallationContractNotFoundError();
  throwInstallationContractError(row.error_code);
  return {
    version: jsonValue(
      row.result_snapshot,
    ) as import("@/src/server/sandbox/types").InstallationContractVersion,
  };
}

export function installationContractCommandFromResult(
  result: unknown,
): InstallationContractCommandResult {
  const row = (result as { rows?: RawInstallationContractMutationRow[] })
    .rows?.[0];
  if (!row) throw new InstallationContractNotFoundError();
  throwInstallationContractError(row.error_code);
  const snapshot = jsonValue<
    Pick<InstallationContractCommandResult, "contract" | "version" | "project">
  >(
    row.result_snapshot as
      | string
      | Pick<
          InstallationContractCommandResult,
          "contract" | "version" | "project"
        >,
  );
  return {
    ...snapshot,
    replayed: row.replayed ?? false,
    completedAt: iso(row.completed_at ?? new Date(0)),
  };
}

function throwServiceContractError(errorCode: string | null) {
  if (!errorCode) return;
  if (errorCode === "WEILU_SERVICE_CONTRACT_ACCESS_FORBIDDEN") {
    throw new ServiceContractAccessForbiddenError();
  }
  if (errorCode === "WEILU_SERVICE_CONTRACT_SCOPE_INVALID") {
    throw new ServiceContractScopeInvalidError();
  }
  if (errorCode === "WEILU_SERVICE_CONTRACT_RENEWAL_INVALID") {
    throw new ServiceContractRenewalInvalidError();
  }
  if (errorCode === "WEILU_SERVICE_CONTRACT_IDEMPOTENCY_MISMATCH") {
    throw new ServiceContractIdempotencyMismatchError();
  }
  if (errorCode === "WEILU_SERVICE_CONTRACT_NOT_FOUND") {
    throw new ServiceContractNotFoundError();
  }
  if (errorCode === "WEILU_SERVICE_CONTRACT_STATE_INVALID") {
    throw new ServiceContractStateInvalidError();
  }
  if (errorCode === "WEILU_SERVICE_CONTRACT_OVERLAP") {
    throw new ServiceContractOverlapError();
  }
  if (errorCode === "WEILU_SERVICE_CONTRACT_TERMINATION_INVALID") {
    throw new ServiceContractTerminationInvalidError();
  }
  if (errorCode === "WEILU_SERVICE_CONTRACT_TERMINATION_BACKDATED") {
    throw new ServiceContractTerminationBackdatedError();
  }
  throw new Error(`未知的服务合同错误：${errorCode}`);
}

export function serviceContractCommandFromResult(
  result: unknown,
): ServiceContractCommandResult {
  const row = (result as { rows?: RawInstallationContractMutationRow[] })
    .rows?.[0];
  if (!row) throw new ServiceContractScopeInvalidError();
  throwServiceContractError(row.error_code);
  const contract = jsonValue<ServiceContractCommandResult["contract"]>(
    row.result_snapshot as string | ServiceContractCommandResult["contract"],
  );
  return {
    contract: normalizeServiceContract(contract),
    replayed: row.replayed ?? false,
    completedAt: iso(row.completed_at ?? new Date(0)),
  };
}

function normalizeWarranty<T extends { startsAt: string; endsAt: string }>(
  warranty: T | null,
) {
  return warranty
    ? {
        ...warranty,
        startsAt: iso(warranty.startsAt),
        endsAt: iso(warranty.endsAt),
      }
    : null;
}

function normalizeServiceContract(contract: ServiceContract): ServiceContract {
  return {
    ...contract,
    startsAt: iso(contract.startsAt),
    endsAt: iso(contract.endsAt),
    effectiveEndsAt: iso(contract.effectiveEndsAt),
    proposedAt: iso(contract.proposedAt),
    confirmedAt: isoOrNull(contract.confirmedAt),
    termination: contract.termination
      ? {
          ...contract.termination,
          effectiveAt: isoOrNull(contract.termination.effectiveAt),
          proposedAt: iso(contract.termination.proposedAt),
          approvedAt: isoOrNull(contract.termination.approvedAt),
        }
      : null,
    devices: contract.devices.map((device) => ({
      ...device,
      deviceWarranty: normalizeWarranty(device.deviceWarranty),
      installationWarranty: normalizeWarranty(device.installationWarranty),
    })),
  };
}

export function serviceContractWorkspaceFromResult(
  result: unknown,
): ServiceContractWorkspace {
  const row = (result as { rows?: RawJsonPayloadRow[] }).rows?.[0];
  if (!row) throw new Error("服务合同工作区查询没有返回结果");
  const workspace = jsonValue<ServiceContractWorkspace>(
    row.payload as string | ServiceContractWorkspace,
  );
  return {
    ...workspace,
    asOf: iso(workspace.asOf),
    contracts: workspace.contracts.map(normalizeServiceContract),
    proposalOptions: workspace.proposalOptions.map((option) => ({
      ...option,
      installationAcceptedAt: iso(option.installationAcceptedAt),
    })),
    currentEntitlements: workspace.currentEntitlements.map((entitlement) => ({
      ...entitlement,
      deviceWarranty: normalizeWarranty(entitlement.deviceWarranty),
      installationWarranty: normalizeWarranty(entitlement.installationWarranty),
    })),
  };
}

export function serviceRequestWorkspaceFromResult(
  result: unknown,
): ServiceRequestWorkspace {
  const row = (result as { rows?: RawJsonPayloadRow[] }).rows?.[0];
  if (!row) throw new Error("客户服务请求工作区查询没有返回结果");
  const workspace = jsonValue<ServiceRequestWorkspace>(
    row.payload as string | ServiceRequestWorkspace,
  );
  return {
    ...workspace,
    asOf: iso(workspace.asOf),
    devices: workspace.devices.map((device) => ({
      ...device,
      deviceWarranty: normalizeWarranty(device.deviceWarranty),
      installationWarranty: normalizeWarranty(device.installationWarranty),
      activeRequest: device.activeRequest
        ? {
            ...device.activeRequest,
            acceptedAt: iso(device.activeRequest.acceptedAt),
          }
        : null,
      latestRequest: device.latestRequest
        ? {
            ...device.latestRequest,
            acceptedAt: iso(device.latestRequest.acceptedAt),
          }
        : null,
    })),
  };
}

export function assistedServiceRequestOptionsFromResult(
  result: unknown,
): AssistedServiceRequestOptions {
  const row = (result as { rows?: RawJsonPayloadRow[] }).rows?.[0];
  if (!row) throw new Error("协助报修选项查询没有返回结果");
  const options = jsonValue<AssistedServiceRequestOptions>(
    row.payload as string | AssistedServiceRequestOptions,
  );
  return { ...options, asOf: iso(options.asOf) };
}

function throwServiceRequestError(errorCode: string | null) {
  if (!errorCode) return;
  if (errorCode === "WEILU_IDENTITY_REVISION_MISMATCH") {
    throw new IdentityRevisionMismatchError();
  }
  if (errorCode === "WEILU_SANDBOX_SESSION_INVALID") {
    throw new SandboxNotFoundError();
  }
  if (errorCode === "WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN") {
    throw new ServiceRequestAccessForbiddenError();
  }
  if (errorCode === "WEILU_SERVICE_REQUEST_NOT_FOUND") {
    throw new ServiceRequestNotFoundError();
  }
  if (errorCode === "WEILU_SERVICE_REQUEST_IDEMPOTENCY_MISMATCH") {
    throw new ServiceRequestIdempotencyMismatchError();
  }
  if (errorCode === "WEILU_SERVICE_REQUEST_INPUT_INVALID") {
    throw new ServiceRequestInputInvalidError();
  }
  if (errorCode === "WEILU_TEMPORARY_RESTORATION_INPUT_INVALID") {
    throw new ServiceRequestInputInvalidError();
  }
  if (errorCode === "WEILU_TEMPORARY_RESTORATION_IDEMPOTENCY_MISMATCH") {
    throw new ServiceRequestIdempotencyMismatchError();
  }
  if (errorCode === "WEILU_TEMPORARY_RESTORATION_NOT_FOUND") {
    throw new ServiceRequestNotFoundError();
  }
  if (errorCode === "WEILU_TEMPORARY_RESTORATION_STATE_INVALID") {
    throw new ServiceRequestFulfillmentPathInvalidError();
  }
  if (errorCode === "WEILU_TEMPORARY_RESTORATION_VERSION_MISMATCH") {
    throw new ServiceRequestVersionMismatchError();
  }
  if (errorCode === "WEILU_SERVICE_REQUEST_VERSION_MISMATCH") {
    throw new ServiceRequestVersionMismatchError();
  }
  if (errorCode === "WEILU_SERVICE_REQUEST_FIRST_RESPONSE_EXISTS") {
    throw new ServiceRequestFirstResponseExistsError();
  }
  if (errorCode === "WEILU_SERVICE_REQUEST_FIRST_RESPONSE_REQUIRED") {
    throw new ServiceRequestFirstResponseRequiredError();
  }
  if (errorCode === "WEILU_SERVICE_REQUEST_TRIAGE_STATE_INVALID") {
    throw new ServiceRequestTriageStateInvalidError();
  }
  if (errorCode === "WEILU_SERVICE_REQUEST_SAFETY_DOWNGRADE_FORBIDDEN") {
    throw new ServiceRequestSafetyDowngradeForbiddenError();
  }
  if (errorCode === "WEILU_SERVICE_REQUEST_OVERRIDE_REASON_REQUIRED") {
    throw new ServiceRequestOverrideReasonRequiredError();
  }
  if (errorCode === "WEILU_SERVICE_REQUEST_REJECTION_REASON_INVALID") {
    throw new ServiceRequestRejectionReasonInvalidError();
  }
  if (errorCode === "WEILU_SERVICE_REQUEST_FULFILLMENT_PATH_INVALID") {
    throw new ServiceRequestFulfillmentPathInvalidError();
  }
  if (errorCode === "WEILU_SERVICE_REQUEST_RETIRED_DEVICE") {
    throw new RetiredDeviceServiceRequestError();
  }
  if (errorCode === "WEILU_SLA_PAUSE_INPUT_INVALID") {
    throw new SlaPauseInputInvalidError();
  }
  if (
    errorCode === "WEILU_SLA_PAUSE_STATE_INVALID" ||
    errorCode === "WEILU_SLA_CYCLE_CHANGED"
  ) {
    throw new SlaPauseStateInvalidError();
  }
  if (errorCode === "WEILU_SLA_PAUSE_NOT_FOUND") {
    throw new SlaPauseNotFoundError();
  }
  throw new Error(`未知的服务请求错误：${errorCode}`);
}

export function submitServiceRequestFromResult(
  result: unknown,
): SubmitServiceRequestResult {
  const row = (
    result as {
      rows?: Array<{
        result_snapshot: ServiceRequestDetail | string | null;
        replayed: boolean;
        existing_active_request: boolean;
        completed_at: Date | string;
        error_code: string | null;
      }>;
    }
  ).rows?.[0];
  if (!row) throw new ServiceRequestNotFoundError();
  throwServiceRequestError(row.error_code);
  const detail = jsonValue<ServiceRequestDetail>(
    row.result_snapshot as ServiceRequestDetail | string,
  );
  return {
    ...normalizeServiceRequestDetail(detail),
    replayed: row.replayed ?? false,
    existingActiveRequest: row.existing_active_request ?? false,
    completedAt: iso(row.completed_at),
  };
}

export function serviceRequestCommandFromResult(
  result: unknown,
): ServiceRequestCommandResult {
  const row = (
    result as {
      rows?: Array<{
        result_snapshot: ServiceRequestDetail | string | null;
        replayed: boolean;
        completed_at: Date | string;
        error_code: string | null;
      }>;
    }
  ).rows?.[0];
  if (!row) throw new ServiceRequestNotFoundError();
  throwServiceRequestError(row.error_code);
  return {
    ...normalizeServiceRequestDetail(
      jsonValue<ServiceRequestDetail>(
        row.result_snapshot as ServiceRequestDetail | string,
      ),
    ),
    replayed: row.replayed ?? false,
    completedAt: iso(row.completed_at),
  };
}

function normalizeTemporaryRestorationDecision(
  decision: TemporaryRestorationDecision | null,
): TemporaryRestorationDecision | null {
  if (!decision) return null;
  return {
    ...decision,
    decidedAt: iso(decision.decidedAt),
  };
}

function normalizeTemporaryRestorationProposal(
  proposal: TemporaryRestorationProposal,
): TemporaryRestorationProposal {
  return {
    ...proposal,
    proposedAt: iso(proposal.proposedAt),
    decision: normalizeTemporaryRestorationDecision(proposal.decision),
  };
}

function normalizeTemporaryRestorationState(
  state: TemporaryRestorationState | null | undefined,
): TemporaryRestorationState {
  return {
    proposal: state?.proposal
      ? normalizeTemporaryRestorationProposal(state.proposal)
      : null,
    proposals: (state?.proposals ?? []).map(
      normalizeTemporaryRestorationProposal,
    ),
    decision: normalizeTemporaryRestorationDecision(state?.decision ?? null),
    lastDecision: normalizeTemporaryRestorationDecision(
      state?.lastDecision ?? null,
    ),
  };
}

export function temporaryRestorationCommandFromResult(
  result: unknown,
): TemporaryRestorationCommandResult {
  const row = (
    result as {
      rows?: Array<{
        result_snapshot:
          | (ServiceRequestDetail & {
              proposal: TemporaryRestorationProposal;
            })
          | string
          | null;
        replayed: boolean;
        completed_at: Date | string;
        error_code: string | null;
      }>;
    }
  ).rows?.[0];
  if (!row) throw new ServiceRequestNotFoundError();
  throwServiceRequestError(row.error_code);
  const snapshot = jsonValue<
    ServiceRequestDetail & { proposal: TemporaryRestorationProposal }
  >(
    row.result_snapshot as
      | string
      | (ServiceRequestDetail & {
          proposal: TemporaryRestorationProposal;
        }),
  );
  return {
    ...normalizeServiceRequestDetail(snapshot),
    proposal: normalizeTemporaryRestorationProposal(snapshot.proposal),
    replayed: row.replayed ?? false,
    completedAt: iso(row.completed_at),
  };
}

function normalizeSlaPause(pause: ServiceSlaPause): ServiceSlaPause {
  return {
    ...pause,
    requestedAt: iso(pause.requestedAt),
    startsAt: iso(pause.startsAt),
    reviewedAt: pause.reviewedAt ? iso(pause.reviewedAt) : null,
    endedAt: pause.endedAt ? iso(pause.endedAt) : null,
  };
}

export function slaPauseCommandFromResult(
  result: unknown,
): SlaPauseCommandResult {
  const row = (
    result as {
      rows?: Array<{
        result_snapshot: { pause: ServiceSlaPause } | string | null;
        replayed: boolean;
        completed_at: Date | string;
        error_code: string | null;
      }>;
    }
  ).rows?.[0];
  if (!row) throw new SlaPauseNotFoundError();
  throwServiceRequestError(row.error_code);
  const snapshot = jsonValue<{ pause: ServiceSlaPause }>(
    row.result_snapshot as { pause: ServiceSlaPause } | string,
  );
  return {
    pause: normalizeSlaPause(snapshot.pause),
    replayed: row.replayed ?? false,
    completedAt: iso(row.completed_at),
  };
}

export function slaSupervisionFromResult(result: unknown): SlaSupervision {
  const row = (result as { rows?: Array<{ payload: unknown }> }).rows?.[0];
  if (!row || row.payload === null) throw new ServiceRequestNotFoundError();
  const supervision = jsonValue<SlaSupervision>(
    row.payload as string | SlaSupervision,
  );
  return {
    ...supervision,
    asOf: iso(supervision.asOf),
    items: supervision.items.map((item) => ({
      ...item,
      request: { ...item.request, acceptedAt: iso(item.request.acceptedAt) },
      sla: normalizeServiceSla(item.sla),
    })),
  };
}

function normalizeDispatchServiceRequestDetail(
  detail: DispatchServiceRequestDetail,
): DispatchServiceRequestDetail {
  return {
    ...normalizeServiceRequestDetail(detail),
    customer: detail.customer,
    site: detail.site,
    systemAssessment: detail.systemAssessment,
    firstResponse: detail.firstResponse
      ? {
          ...detail.firstResponse,
          respondedAt: iso(detail.firstResponse.respondedAt),
        }
      : null,
    triageDecision: detail.triageDecision
      ? {
          ...detail.triageDecision,
          decidedAt: iso(detail.triageDecision.decidedAt),
        }
      : null,
    triageSupersession: detail.triageSupersession
      ? {
          ...detail.triageSupersession,
          supersededAt: iso(detail.triageSupersession.supersededAt),
        }
      : null,
  };
}

export function dispatchServiceRequestDetailFromResult(
  result: unknown,
): DispatchServiceRequestDetail | null {
  const row = (result as { rows?: Array<{ payload: unknown }> }).rows?.[0];
  if (!row || row.payload === null) return null;
  return normalizeDispatchServiceRequestDetail(
    jsonValue<DispatchServiceRequestDetail>(
      row.payload as string | DispatchServiceRequestDetail,
    ),
  );
}

export function dispatchTriageQueueFromResult(
  result: unknown,
): DispatchTriageQueue {
  const row = (result as { rows?: Array<{ payload: unknown }> }).rows?.[0];
  if (!row || row.payload === null) throw new ServiceRequestNotFoundError();
  const queue = jsonValue<DispatchTriageQueue>(
    row.payload as string | DispatchTriageQueue,
  );
  return {
    ...queue,
    asOf: iso(queue.asOf),
    remoteFollowups: (queue.remoteFollowups ?? []).map(
      normalizeDispatchServiceRequestDetail,
    ),
  };
}

export function dispatchServiceRequestCommandFromResult(
  result: unknown,
): DispatchServiceRequestCommandResult {
  const row = (
    result as {
      rows?: Array<{
        result_snapshot: DispatchServiceRequestDetail | string | null;
        replayed: boolean;
        completed_at: Date | string;
        error_code: string | null;
      }>;
    }
  ).rows?.[0];
  if (!row) throw new ServiceRequestNotFoundError();
  throwServiceRequestError(row.error_code);
  return {
    ...normalizeDispatchServiceRequestDetail(
      jsonValue<DispatchServiceRequestDetail>(
        row.result_snapshot as DispatchServiceRequestDetail | string,
      ),
    ),
    replayed: row.replayed ?? false,
    completedAt: iso(row.completed_at),
  };
}

function throwDispatchInvitationError(errorCode: string | null) {
  if (!errorCode) return;
  if (errorCode === "WEILU_IDENTITY_REVISION_MISMATCH") {
    throw new IdentityRevisionMismatchError();
  }
  if (errorCode === "WEILU_SANDBOX_SESSION_INVALID") {
    throw new SandboxNotFoundError();
  }
  if (errorCode === "WEILU_DISPATCH_INVITATION_ACCESS_FORBIDDEN") {
    throw new DispatchInvitationAccessForbiddenError();
  }
  if (errorCode === "WEILU_DISPATCH_INVITATION_NOT_FOUND") {
    throw new DispatchInvitationNotFoundError();
  }
  if (errorCode === "WEILU_DISPATCH_INVITATION_CANDIDATE_INELIGIBLE") {
    throw new DispatchInvitationCandidateIneligibleError();
  }
  if (errorCode === "WEILU_DISPATCH_INVITATION_STATE_INVALID") {
    throw new DispatchInvitationStateInvalidError();
  }
  if (errorCode === "WEILU_DISPATCH_INVITATION_VERSION_MISMATCH") {
    throw new DispatchInvitationVersionMismatchError();
  }
  if (errorCode === "WEILU_DISPATCH_INVITATION_EXPIRED") {
    throw new DispatchInvitationExpiredError();
  }
  if (errorCode === "WEILU_DISPATCH_INVITATION_IDEMPOTENCY_MISMATCH") {
    throw new DispatchInvitationIdempotencyMismatchError();
  }
  if (errorCode === "WEILU_DISPATCH_INVITATION_INPUT_INVALID") {
    throw new DispatchInvitationInputInvalidError();
  }
  throw new Error(`未知的派工邀请错误：${errorCode}`);
}

function throwServiceVisitError(errorCode: string | null) {
  if (!errorCode) return;
  if (errorCode === "WEILU_SANDBOX_SESSION_INVALID") {
    throw new SandboxNotFoundError();
  }
  if (errorCode === "WEILU_SERVICE_VISIT_ACCESS_FORBIDDEN") {
    throw new ServiceVisitAccessForbiddenError();
  }
  if (errorCode === "WEILU_SERVICE_VISIT_NOT_FOUND") {
    throw new ServiceVisitNotFoundError();
  }
  if (errorCode === "WEILU_SERVICE_VISIT_SCHEDULE_INVALID") {
    throw new ServiceVisitScheduleInvalidError();
  }
  if (errorCode === "WEILU_SERVICE_VISIT_STATE_INVALID") {
    throw new ServiceVisitStateInvalidError();
  }
  if (errorCode === "WEILU_SERVICE_VISIT_VERSION_MISMATCH") {
    throw new ServiceVisitVersionMismatchError();
  }
  if (errorCode === "WEILU_SERVICE_VISIT_IDEMPOTENCY_MISMATCH") {
    throw new ServiceVisitIdempotencyMismatchError();
  }
  if (errorCode === "WEILU_SERVICE_VISIT_INPUT_INVALID") {
    throw new ServiceVisitInputInvalidError();
  }
  if (errorCode === "WEILU_PRIVATE_ATTACHMENT_QUOTA") {
    throw new PrivateAttachmentQuotaError();
  }
  throw new Error(`未知的服务访问错误：${errorCode}`);
}

function normalizeDispatchWorkOrderContext(
  workOrder: DispatchWorkOrderContext,
): DispatchWorkOrderContext {
  return {
    ...workOrder,
    plannedVisit: {
      ...workOrder.plannedVisit,
      startsAt: iso(workOrder.plannedVisit.startsAt),
      endsAt: iso(workOrder.plannedVisit.endsAt),
    },
    nextVisit: workOrder.nextVisit
      ? {
          ...workOrder.nextVisit,
          startsAt: iso(workOrder.nextVisit.startsAt),
          endsAt: iso(workOrder.nextVisit.endsAt),
        }
      : null,
    fulfillment: normalizeWorkOrderFulfillment(workOrder.fulfillment),
    currentResponsibility: workOrder.currentResponsibility
      ? {
          ...workOrder.currentResponsibility,
          engineer: {
            ...workOrder.currentResponsibility.engineer,
            safetyQualificationExpiresAt: isoOrNull(
              workOrder.currentResponsibility.engineer
                .safetyQualificationExpiresAt,
            ),
          },
          acceptedAt: iso(workOrder.currentResponsibility.acceptedAt),
        }
      : null,
  };
}

function normalizeWorkOrderFulfillment(
  fulfillment: DispatchWorkOrderContext["fulfillment"],
): DispatchWorkOrderContext["fulfillment"] {
  return {
    result: fulfillment.result
      ? {
          ...fulfillment.result,
          recordedAt: iso(fulfillment.result.recordedAt),
        }
      : null,
    customerConfirmation:
      fulfillment.customerConfirmation?.result === "accepted"
        ? {
            ...fulfillment.customerConfirmation,
            confirmedAt: iso(fulfillment.customerConfirmation.confirmedAt),
          }
        : fulfillment.customerConfirmation,
  };
}

function normalizeServiceVisitDiagnosis(
  diagnosis: ServiceVisitDiagnosis | null | undefined,
): ServiceVisitDiagnosis | null {
  return diagnosis
    ? {
        ...diagnosis,
        recordedAt: iso(diagnosis.recordedAt),
      }
    : null;
}

function normalizeWarrantyClassificationDecision(
  decision: WarrantyClassificationDecision | null | undefined,
): WarrantyClassificationDecision | null {
  return decision
    ? {
        ...decision,
        decidedAt: iso(decision.decidedAt),
      }
    : null;
}

function normalizeWarrantyClassificationDispute(
  dispute: WarrantyClassificationDispute | null | undefined,
): WarrantyClassificationDispute | null {
  return dispute
    ? {
        ...dispute,
        raisedAt: iso(dispute.raisedAt),
      }
    : null;
}

function normalizeWarrantyClassificationReview(
  review: WarrantyClassificationReview,
): WarrantyClassificationReview {
  return { ...review, reviewedAt: iso(review.reviewedAt) };
}

function normalizeWarrantyClassificationState(
  state: WarrantyClassificationState | null | undefined,
): WarrantyClassificationState {
  return {
    decision: normalizeWarrantyClassificationDecision(state?.decision),
    dispute: normalizeWarrantyClassificationDispute(state?.dispute),
    reviews: (state?.reviews ?? []).map(normalizeWarrantyClassificationReview),
    effectiveClassification: state?.effectiveClassification ?? null,
  };
}

function normalizePaidRepairPlan(plan: PaidRepairPlan): PaidRepairPlan {
  return {
    ...plan,
    publishedAt: iso(plan.publishedAt),
    expiresAt: iso(plan.expiresAt),
    decision: plan.decision
      ? { ...plan.decision, decidedAt: iso(plan.decision.decidedAt) }
      : null,
    expiration: plan.expiration
      ? {
          ...plan.expiration,
          expiredAt: iso(plan.expiration.expiredAt),
          detectedAt: iso(plan.expiration.detectedAt),
        }
      : null,
    slaPause: plan.slaPause
      ? {
          ...plan.slaPause,
          startsAt: iso(plan.slaPause.startsAt),
          endedAt: plan.slaPause.endedAt ? iso(plan.slaPause.endedAt) : null,
        }
      : null,
  };
}

function normalizePaidRepairPlanState(
  state: PaidRepairPlanState | null | undefined,
): PaidRepairPlanState {
  return {
    versions: (state?.versions ?? []).map(normalizePaidRepairPlan),
    currentPlan: state?.currentPlan
      ? normalizePaidRepairPlan(state.currentPlan)
      : null,
    currentFeeResponsibility: state?.currentFeeResponsibility ?? null,
    authorizationAllowed: state?.authorizationAllowed ?? false,
  };
}

export function paidRepairPlanCommandFromResult(
  result: unknown,
): PaidRepairPlanCommandResult {
  const row = (
    result as {
      rows?: Array<{
        result_snapshot: PaidRepairPlanCommandResult | string | null;
        replayed: boolean;
        completed_at: Date | string;
        error_code: string | null;
      }>;
    }
  ).rows?.[0];
  if (!row) throw new ServiceRequestNotFoundError();
  throwServiceRequestError(row.error_code);
  const snapshot = jsonValue<PaidRepairPlanCommandResult>(
    row.result_snapshot as PaidRepairPlanCommandResult | string,
  );
  return {
    ...normalizeServiceRequestDetail(snapshot),
    paidRepairPlan: normalizePaidRepairPlan(snapshot.paidRepairPlan),
    replayed: row.replayed ?? false,
    completedAt: iso(row.completed_at),
  };
}

function normalizeServiceVisit(visit: ServiceVisit): ServiceVisit {
  return {
    ...visit,
    scheduledWindow: {
      ...visit.scheduledWindow,
      startsAt: iso(visit.scheduledWindow.startsAt),
      endsAt: iso(visit.scheduledWindow.endsAt),
    },
    customerWindow: {
      ...visit.customerWindow,
      startsAt: iso(visit.customerWindow.startsAt),
      endsAt: iso(visit.customerWindow.endsAt),
    },
    arrivedAt: isoOrNull(visit.arrivedAt),
    departedAt: isoOrNull(visit.departedAt),
    reassignedAt: isoOrNull(visit.reassignedAt),
    physicalIsolation: visit.physicalIsolation
      ? normalizePhysicalIsolationRecord(visit.physicalIsolation)
      : null,
    physicalIsolationQualificationHandoff:
      visit.physicalIsolationQualificationHandoff
        ? {
            ...visit.physicalIsolationQualificationHandoff,
            qualificationExpiresAt: iso(
              visit.physicalIsolationQualificationHandoff
                .qualificationExpiresAt,
            ),
            recordedAt: iso(
              visit.physicalIsolationQualificationHandoff.recordedAt,
            ),
          }
        : null,
    diagnosis: normalizeServiceVisitDiagnosis(visit.diagnosis),
    temporaryRestorationAvailableDeviceIds:
      visit.temporaryRestorationAvailableDeviceIds ?? [],
    temporaryRestoration: normalizeTemporaryRestorationState(
      visit.temporaryRestoration,
    ),
  };
}

function normalizePhysicalIsolationRecord(
  record: PhysicalIsolationRecord,
): PhysicalIsolationRecord {
  return {
    ...record,
    confirmedAt: iso(record.confirmedAt),
    submittedAt: iso(record.submittedAt),
    attachments: record.attachments.map((attachment) => ({
      ...attachment,
      submittedAt: iso(attachment.submittedAt),
    })),
  };
}

function normalizeWorkOrderTransferRequest(
  transferRequest: WorkOrderTransferRequest,
): WorkOrderTransferRequest {
  return {
    ...transferRequest,
    requestedAt: iso(transferRequest.requestedAt),
    resolvedAt: isoOrNull(transferRequest.resolvedAt),
  };
}

function normalizeWorkOrderTransfer(
  transfer: WorkOrderTransfer,
): WorkOrderTransfer {
  return {
    ...transfer,
    transferredAt: iso(transfer.transferredAt),
  };
}

function normalizeDispatchInvitation(
  invitation: DispatchInvitation,
): DispatchInvitation {
  return {
    ...invitation,
    expiresAt: iso(invitation.expiresAt),
    workOrder: normalizeDispatchWorkOrderContext(invitation.workOrder),
    invitedAt: iso(invitation.invitedAt),
    withdrawnAt: isoOrNull(invitation.withdrawnAt),
    rejectedAt: isoOrNull(invitation.rejectedAt),
    acceptedAt: isoOrNull(invitation.acceptedAt),
  };
}

export function dispatchWorkOrderCandidatesFromResult(
  result: unknown,
): DispatchWorkOrderCandidates {
  const row = (result as { rows?: Array<{ payload: unknown }> }).rows?.[0];
  if (!row || row.payload === null) throw new DispatchInvitationNotFoundError();
  const candidates = jsonValue<DispatchWorkOrderCandidates>(
    row.payload as string | DispatchWorkOrderCandidates,
  );
  return {
    ...candidates,
    asOf: iso(candidates.asOf),
    workOrder: normalizeDispatchWorkOrderContext(candidates.workOrder),
    activeInvitation: candidates.activeInvitation
      ? normalizeDispatchInvitation(candidates.activeInvitation)
      : null,
    candidates: candidates.candidates.map((candidate) => ({
      ...candidate,
      safetyQualification: {
        ...candidate.safetyQualification,
        validUntil: iso(candidate.safetyQualification.validUntil),
      },
    })),
  };
}

export function dispatchWorkOrderListFromResult(
  result: unknown,
): DispatchWorkOrderList {
  const row = (result as { rows?: Array<{ payload: unknown }> }).rows?.[0];
  if (!row || row.payload === null) throw new DispatchInvitationNotFoundError();
  const workspace = jsonValue<DispatchWorkOrderList>(
    row.payload as string | DispatchWorkOrderList,
  );
  return {
    ...workspace,
    asOf: iso(workspace.asOf),
    workOrders: workspace.workOrders.map(normalizeDispatchWorkOrderContext),
  };
}

export function dispatchWorkOrderDetailFromResult(
  result: unknown,
): DispatchWorkOrderDetail {
  const row = (result as { rows?: Array<{ payload: unknown }> }).rows?.[0];
  if (!row || row.payload === null) throw new DispatchInvitationNotFoundError();
  const detail = jsonValue<DispatchWorkOrderDetail>(
    row.payload as string | DispatchWorkOrderDetail,
  );
  return {
    ...detail,
    asOf: iso(detail.asOf),
    workOrder: normalizeDispatchWorkOrderContext(detail.workOrder),
    visits: detail.visits.map(normalizeServiceVisit),
    invitationHistory: detail.invitationHistory.map(
      normalizeDispatchInvitation,
    ),
    transferHistory: detail.transferHistory.map(normalizeWorkOrderTransfer),
    fulfillment: normalizeWorkOrderFulfillment(detail.fulfillment),
    sla: normalizeServiceSla(detail.sla),
    timeline: detail.timeline.map((event) => ({
      ...event,
      occurredAt: iso(event.occurredAt),
    })),
  };
}

export function engineerDispatchInvitationWorkspaceFromResult(
  result: unknown,
): EngineerDispatchInvitationWorkspace {
  const row = (result as { rows?: Array<{ payload: unknown }> }).rows?.[0];
  if (!row || row.payload === null) throw new DispatchInvitationNotFoundError();
  const workspace = jsonValue<EngineerDispatchInvitationWorkspace>(
    row.payload as string | EngineerDispatchInvitationWorkspace,
  );
  return {
    ...workspace,
    asOf: iso(workspace.asOf),
    pending: workspace.pending.map(normalizeDispatchInvitation),
    currentResponsibilities: workspace.currentResponsibilities.map(
      (responsibility) => ({
        ...responsibility,
        acceptedAt: iso(responsibility.acceptedAt),
        workOrder: normalizeDispatchWorkOrderContext(responsibility.workOrder),
      }),
    ),
  };
}

export function dispatchInvitationCommandFromResult(
  result: unknown,
): DispatchInvitationCommandResult {
  const row = (
    result as {
      rows?: Array<{
        result_snapshot: DispatchInvitationCommandResult | string | null;
        replayed: boolean;
        completed_at: Date | string;
        error_code: string | null;
      }>;
    }
  ).rows?.[0];
  if (!row) {
    throw new DispatchInvitationNotFoundError();
  }
  throwDispatchInvitationError(row.error_code);
  if (row.result_snapshot === null) {
    throw new DispatchInvitationNotFoundError();
  }
  const snapshot = jsonValue<DispatchInvitationCommandResult>(
    row.result_snapshot as string | DispatchInvitationCommandResult,
  );
  return {
    ...snapshot,
    invitation: normalizeDispatchInvitation(snapshot.invitation),
    workOrder: normalizeDispatchWorkOrderContext(snapshot.workOrder),
    currentResponsibility: snapshot.currentResponsibility
      ? {
          ...snapshot.currentResponsibility,
          acceptedAt: iso(snapshot.currentResponsibility.acceptedAt),
        }
      : undefined,
    replayed: row.replayed ?? false,
    completedAt: iso(row.completed_at),
  };
}

export function engineerCurrentServiceVisitWorkspaceFromResult(
  result: unknown,
): EngineerCurrentServiceVisitWorkspace {
  const row = (result as { rows?: Array<{ payload: unknown }> }).rows?.[0];
  if (!row || row.payload === null) throw new ServiceVisitNotFoundError();
  const workspace = jsonValue<EngineerCurrentServiceVisitWorkspace>(
    row.payload as string | EngineerCurrentServiceVisitWorkspace,
  );
  return {
    ...workspace,
    asOf: iso(workspace.asOf),
    currentVisit: workspace.currentVisit
      ? normalizeServiceVisit(workspace.currentVisit)
      : null,
    existingVisits: workspace.existingVisits.map(normalizeServiceVisit),
  };
}

export function warrantyClassificationWorkspaceFromResult(
  result: unknown,
): WarrantyClassificationWorkspace {
  const row = (result as { rows?: Array<{ payload: unknown }> }).rows?.[0];
  if (!row || row.payload === null) throw new ServiceRequestNotFoundError();
  const workspace = jsonValue<WarrantyClassificationWorkspace>(
    row.payload as string | WarrantyClassificationWorkspace,
  );
  return {
    ...workspace,
    asOf: iso(workspace.asOf),
    items: workspace.items.map((item) => ({
      ...item,
      entitlementSnapshot: {
        ...item.entitlementSnapshot,
        acceptedAt: iso(item.entitlementSnapshot.acceptedAt),
        createdAt: iso(item.entitlementSnapshot.createdAt),
        deviceWarranty: normalizeWarranty(
          item.entitlementSnapshot.deviceWarranty,
        ),
        installationWarranty: normalizeWarranty(
          item.entitlementSnapshot.installationWarranty,
        ),
      },
      diagnosis: normalizeServiceVisitDiagnosis(item.diagnosis)!,
      classification: normalizeWarrantyClassificationState(item.classification),
    })),
  };
}

export function serviceVisitCommandFromResult(
  result: unknown,
): ServiceVisitCommandResult {
  const row = (
    result as {
      rows?: Array<{
        result_snapshot: ServiceVisitCommandResult | string | null;
        replayed: boolean;
        completed_at: Date | string;
        error_code: string | null;
      }>;
    }
  ).rows?.[0];
  if (!row) throw new ServiceVisitNotFoundError();
  throwServiceVisitError(row.error_code);
  if (row.result_snapshot === null) throw new ServiceVisitNotFoundError();
  const snapshot = jsonValue<ServiceVisitCommandResult>(
    row.result_snapshot as string | ServiceVisitCommandResult,
  );
  return {
    ...snapshot,
    visit: normalizeServiceVisit(snapshot.visit),
    workOrder: normalizeDispatchWorkOrderContext(snapshot.workOrder),
    replayed: row.replayed ?? false,
    completedAt: iso(row.completed_at),
  };
}

export function physicalIsolationCommandFromResult(
  result: unknown,
): PhysicalIsolationCommandResult {
  const row = (
    result as {
      rows?: Array<{
        result_snapshot: PhysicalIsolationCommandResult | string | null;
        replayed: boolean;
        completed_at: Date | string;
        error_code: string | null;
      }>;
    }
  ).rows?.[0];
  if (!row) throw new ServiceVisitNotFoundError();
  throwServiceVisitError(row.error_code);
  if (row.result_snapshot === null) throw new ServiceVisitNotFoundError();
  const snapshot = jsonValue<PhysicalIsolationCommandResult>(
    row.result_snapshot as string | PhysicalIsolationCommandResult,
  );
  return {
    ...snapshot,
    visit: normalizeServiceVisit(snapshot.visit),
    workOrder: normalizeDispatchWorkOrderContext(snapshot.workOrder),
    isolation: normalizePhysicalIsolationRecord(snapshot.isolation),
    replayed: row.replayed ?? false,
    completedAt: iso(row.completed_at),
  };
}

export function serviceVisitDiagnosisCommandFromResult(
  result: unknown,
): ServiceVisitDiagnosisCommandResult {
  const row = (
    result as {
      rows?: Array<{
        result_snapshot: ServiceVisitDiagnosisCommandResult | string | null;
        replayed: boolean;
        completed_at: Date | string;
        error_code: string | null;
      }>;
    }
  ).rows?.[0];
  if (!row) throw new ServiceVisitNotFoundError();
  throwServiceVisitError(row.error_code);
  if (row.result_snapshot === null) throw new ServiceVisitNotFoundError();
  const snapshot = jsonValue<ServiceVisitDiagnosisCommandResult>(
    row.result_snapshot as string | ServiceVisitDiagnosisCommandResult,
  );
  return {
    ...snapshot,
    visit: normalizeServiceVisit(snapshot.visit),
    workOrder: normalizeDispatchWorkOrderContext(snapshot.workOrder),
    diagnosis: normalizeServiceVisitDiagnosis(snapshot.diagnosis)!,
    replayed: row.replayed ?? false,
    completedAt: iso(row.completed_at),
  };
}

export function serviceVisitPhysicalIsolationAttachmentFromResult(
  result: unknown,
): {
  attachment: {
    fileName: string;
    contentType: "image/jpeg" | "image/png" | "image/webp" | "application/pdf";
    sizeBytes: number;
  };
  bytes: Buffer;
} | null {
  const row = (
    result as {
      rows?: Array<{ payload: unknown; file_base64: string }>;
    }
  ).rows?.[0];
  if (!row) return null;
  const payload = jsonValue<{
    fileName: string;
    contentType: string;
    sizeBytes: number;
  }>(
    row.payload as
      | string
      | {
          fileName: string;
          contentType: string;
          sizeBytes: number;
        },
  );
  if (
    !["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(
      payload.contentType,
    )
  ) {
    throw new Error("物理隔离附件媒体类型无效");
  }
  return {
    attachment: {
      fileName: payload.fileName,
      contentType: payload.contentType as
        "image/jpeg" | "image/png" | "image/webp" | "application/pdf",
      sizeBytes: payload.sizeBytes,
    },
    bytes: Buffer.from(row.file_base64, "base64"),
  };
}

export function workOrderTransferRequestCommandFromResult(
  result: unknown,
): WorkOrderTransferRequestCommandResult {
  const row = (
    result as {
      rows?: Array<{
        result_snapshot: WorkOrderTransferRequestCommandResult | string | null;
        replayed: boolean;
        completed_at: Date | string;
        error_code: string | null;
      }>;
    }
  ).rows?.[0];
  if (!row) throw new ServiceVisitNotFoundError();
  throwServiceVisitError(row.error_code);
  if (row.result_snapshot === null) throw new ServiceVisitNotFoundError();
  const snapshot = jsonValue<WorkOrderTransferRequestCommandResult>(
    row.result_snapshot as string | WorkOrderTransferRequestCommandResult,
  );
  return {
    ...snapshot,
    transferRequest: normalizeWorkOrderTransferRequest(
      snapshot.transferRequest,
    ),
    workOrder: normalizeDispatchWorkOrderContext(snapshot.workOrder),
    replayed: row.replayed ?? false,
    completedAt: iso(row.completed_at),
  };
}

export function workOrderTransferCommandFromResult(
  result: unknown,
): WorkOrderTransferCommandResult {
  const row = (
    result as {
      rows?: Array<{
        result_snapshot: WorkOrderTransferCommandResult | string | null;
        replayed: boolean;
        completed_at: Date | string;
        error_code: string | null;
      }>;
    }
  ).rows?.[0];
  if (!row) throw new ServiceVisitNotFoundError();
  throwServiceVisitError(row.error_code);
  if (row.result_snapshot === null) throw new ServiceVisitNotFoundError();
  const snapshot = jsonValue<WorkOrderTransferCommandResult>(
    row.result_snapshot as string | WorkOrderTransferCommandResult,
  );
  return {
    ...snapshot,
    transfer: normalizeWorkOrderTransfer(snapshot.transfer),
    workOrder: normalizeDispatchWorkOrderContext(snapshot.workOrder),
    replayed: row.replayed ?? false,
    completedAt: iso(row.completed_at),
  };
}

export function engineerRemoteServiceCommandFromResult(
  result: unknown,
): EngineerRemoteServiceCommandResult {
  const row = (
    result as {
      rows?: Array<{
        result_snapshot: EngineerRemoteServiceRequestDetail | string | null;
        replayed: boolean;
        completed_at: Date | string;
        error_code: string | null;
      }>;
    }
  ).rows?.[0];
  if (!row || row.result_snapshot === null) {
    throw new ServiceRequestNotFoundError();
  }
  throwServiceRequestError(row.error_code);
  return {
    ...normalizeEngineerRemoteServiceRequestDetail(
      jsonValue<EngineerRemoteServiceRequestDetail>(row.result_snapshot),
    ),
    replayed: row.replayed,
    completedAt: iso(row.completed_at),
  };
}

export function engineerRemoteServiceWorkspaceFromResult(
  result: unknown,
): EngineerRemoteServiceWorkspace {
  const row = (result as { rows?: Array<{ payload: unknown }> }).rows?.[0];
  if (!row || row.payload === null) throw new ServiceRequestNotFoundError();
  const workspace = jsonValue<EngineerRemoteServiceWorkspace>(
    row.payload as string | EngineerRemoteServiceWorkspace,
  );
  return {
    ...workspace,
    asOf: iso(workspace.asOf),
    items: workspace.items.map(normalizeEngineerRemoteServiceRequestDetail),
  };
}

function normalizeEngineerRemoteServiceRequestDetail(
  detail: EngineerRemoteServiceRequestDetail,
): EngineerRemoteServiceRequestDetail {
  const normalized = normalizeServiceRequestDetail(detail);
  if (!normalized.remoteAssignment) throw new ServiceRequestNotFoundError();
  return { ...normalized, remoteAssignment: normalized.remoteAssignment };
}

function normalizeServiceSla(
  sla: ServiceRequestDetail["sla"],
): ServiceRequestDetail["sla"] {
  const normalizeClock = (
    clock: NonNullable<ServiceRequestDetail["sla"]["response"]>,
  ) => ({
    ...clock,
    startedAt: iso(clock.startedAt),
    dueAt: iso(clock.dueAt),
    stoppedAt: clock.stoppedAt ? iso(clock.stoppedAt) : null,
    warning: clock.warning
      ? {
          ...clock.warning,
          occurredAt: iso(clock.warning.occurredAt),
          detectedAt: iso(clock.warning.detectedAt),
        }
      : null,
    breach: clock.breach
      ? {
          ...clock.breach,
          occurredAt: iso(clock.breach.occurredAt),
          detectedAt: iso(clock.breach.detectedAt),
        }
      : null,
    activePause: clock.activePause
      ? normalizeSlaPause(clock.activePause)
      : null,
  });
  return {
    ...sla,
    startedAt: iso(sla.startedAt),
    responseStartedAt: iso(sla.responseStartedAt),
    restorationStartedAt: sla.restorationStartedAt
      ? iso(sla.restorationStartedAt)
      : null,
    responseDueAt: iso(sla.responseDueAt),
    restorationDueAt: sla.restorationDueAt ? iso(sla.restorationDueAt) : null,
    responseStoppedAt: sla.responseStoppedAt
      ? iso(sla.responseStoppedAt)
      : null,
    restorationStoppedAt: sla.restorationStoppedAt
      ? iso(sla.restorationStoppedAt)
      : null,
    response: sla.response ? normalizeClock(sla.response) : undefined,
    restoration: sla.restoration
      ? normalizeClock(sla.restoration)
      : sla.restoration,
    pauses: sla.pauses?.map(normalizeSlaPause),
  };
}

function normalizeServiceRequestDetail(
  detail: ServiceRequestDetail,
): ServiceRequestDetail {
  return {
    ...detail,
    request: {
      ...detail.request,
      acceptedAt: iso(detail.request.acceptedAt),
    },
    safetySupplement: detail.safetySupplement
      ? {
          ...detail.safetySupplement,
          reportedAt: iso(detail.safetySupplement.reportedAt),
        }
      : null,
    supplements: detail.supplements.map((supplement) => ({
      ...supplement,
      submittedAt: iso(supplement.submittedAt),
    })),
    entitlementSnapshot: {
      ...detail.entitlementSnapshot,
      acceptedAt: iso(detail.entitlementSnapshot.acceptedAt),
      createdAt: iso(detail.entitlementSnapshot.createdAt),
      deviceWarranty: normalizeWarranty(
        detail.entitlementSnapshot.deviceWarranty,
      ),
      installationWarranty: normalizeWarranty(
        detail.entitlementSnapshot.installationWarranty,
      ),
    },
    sla: normalizeServiceSla(detail.sla),
    safetyHazard: detail.safetyHazard
      ? {
          ...detail.safetyHazard,
          recordedAt: iso(detail.safetyHazard.recordedAt),
        }
      : null,
    cancellation: detail.cancellation
      ? {
          ...detail.cancellation,
          requestedAt: iso(detail.cancellation.requestedAt),
        }
      : null,
    remoteAssignment: detail.remoteAssignment
      ? {
          ...detail.remoteAssignment,
          assignedAt: iso(detail.remoteAssignment.assignedAt),
        }
      : null,
    remoteServiceRecords: (detail.remoteServiceRecords ?? []).map((record) => ({
      ...record,
      submittedAt: iso(record.submittedAt),
    })),
    remoteOnsiteFallback: detail.remoteOnsiteFallback
      ? {
          ...detail.remoteOnsiteFallback,
          transitionedAt: iso(detail.remoteOnsiteFallback.transitionedAt),
        }
      : null,
    temporaryRestoration: normalizeTemporaryRestorationState(
      detail.temporaryRestoration,
    ),
    diagnosis: normalizeServiceVisitDiagnosis(detail.diagnosis),
    warrantyClassification: normalizeWarrantyClassificationState(
      detail.warrantyClassification,
    ),
    paidRepair: normalizePaidRepairPlanState(detail.paidRepair),
    fulfillmentResult: detail.fulfillmentResult
      ? {
          ...detail.fulfillmentResult,
          recordedAt: iso(detail.fulfillmentResult.recordedAt),
        }
      : null,
    customerConfirmation:
      detail.customerConfirmation?.result === "accepted"
        ? {
            ...detail.customerConfirmation,
            confirmedAt: iso(detail.customerConfirmation.confirmedAt),
          }
        : detail.customerConfirmation,
    timeline: detail.timeline.map((event) => ({
      ...event,
      occurredAt: iso(event.occurredAt),
    })),
  };
}

export function serviceRequestDetailFromResult(
  result: unknown,
): ServiceRequestDetail | null {
  const row = (result as { rows?: Array<{ payload: unknown }> }).rows?.[0];
  if (!row || row.payload === null) return null;
  return normalizeServiceRequestDetail(
    jsonValue<ServiceRequestDetail>(
      row.payload as string | ServiceRequestDetail,
    ),
  );
}

export function serviceRequestAttachmentFromResult(result: unknown): {
  name: string;
  mediaType: "image/jpeg" | "image/png" | "image/webp";
  bytes: Buffer;
} | null {
  const row = (
    result as {
      rows?: Array<{ payload: unknown; file_base64: string }>;
    }
  ).rows?.[0];
  if (!row) return null;
  const payload = jsonValue<{ name: string; mediaType: string }>(
    row.payload as string | { name: string; mediaType: string },
  );
  if (!["image/jpeg", "image/png", "image/webp"].includes(payload.mediaType)) {
    throw new Error("服务请求附件媒体类型无效");
  }
  return {
    name: payload.name,
    mediaType: payload.mediaType as "image/jpeg" | "image/png" | "image/webp",
    bytes: Buffer.from(row.file_base64, "base64"),
  };
}

export function installationProjectFromResult(
  result: unknown,
): InstallationProject | null {
  const row = (result as { rows?: RawJsonPayloadRow[] }).rows?.[0];
  return row ? (jsonValue(row.payload) as InstallationProject) : null;
}

export function installationProjectListFromResult(
  result: unknown,
): InstallationProjectList {
  const row = (result as { rows?: RawJsonPayloadRow[] }).rows?.[0];
  if (!row) throw new Error("安装项目列表查询没有返回结果");
  return jsonValue(row.payload) as InstallationProjectList;
}

export function installationProjectSchedulingOptionsFromResult(
  result: unknown,
): InstallationProjectSchedulingOptions | null {
  const row = (result as { rows?: RawJsonPayloadRow[] }).rows?.[0];
  return row
    ? (jsonValue(row.payload) as InstallationProjectSchedulingOptions)
    : null;
}

function throwInstallationProjectError(errorCode: string | null) {
  if (!errorCode) return;
  if (errorCode === "WEILU_INSTALLATION_PROJECT_NOT_FOUND") {
    throw new InstallationProjectNotFoundError();
  }
  if (errorCode === "WEILU_INSTALLATION_PROJECT_ACCESS_FORBIDDEN") {
    throw new InstallationProjectAccessForbiddenError();
  }
  if (errorCode === "WEILU_INSTALLATION_PROJECT_STATE_INVALID") {
    throw new InstallationProjectStateInvalidError();
  }
  if (errorCode === "WEILU_INSTALLATION_PROJECT_IDEMPOTENCY_MISMATCH") {
    throw new InstallationProjectIdempotencyMismatchError();
  }
  if (errorCode === "WEILU_INSTALLATION_PROJECT_SCHEDULE_INVALID") {
    throw new InstallationProjectScheduleInvalidError();
  }
  if (errorCode === "WEILU_INSTALLATION_PROJECT_CURRENT_ENGINEER_REQUIRED") {
    throw new InstallationProjectCurrentEngineerRequiredError();
  }
  if (errorCode === "WEILU_INSTALLATION_DEVICE_MODEL_INVALID") {
    throw new InstallationDeviceModelInvalidError();
  }
  if (errorCode === "WEILU_INSTALLATION_DEVICE_QUANTITY_EXCEEDED") {
    throw new InstallationDeviceQuantityExceededError();
  }
  if (errorCode === "WEILU_INSTALLATION_DEVICE_SERIAL_CONFLICT") {
    throw new InstallationDeviceSerialConflictError();
  }
  if (
    errorCode === "WEILU_INSTALLATION_DEVICE_INVALID" ||
    errorCode === "WEILU_INSTALLATION_TEST_INVALID"
  ) {
    throw new InstallationTestInvalidError();
  }
  if (errorCode === "WEILU_INSTALLATION_PROJECT_TECHNICAL_INCOMPLETE") {
    throw new InstallationProjectTechnicalIncompleteError();
  }
  if (errorCode === "WEILU_OBJECT_VERSION_MISMATCH") {
    throw new ObjectVersionMismatchError();
  }
  throw new Error(`未知的安装项目错误：${errorCode}`);
}

export function installationProjectCommandFromResult(
  result: unknown,
): InstallationProjectCommandResult {
  const row = (result as { rows?: RawInstallationContractMutationRow[] })
    .rows?.[0];
  if (!row) throw new InstallationProjectNotFoundError();
  throwInstallationProjectError(row.error_code);
  return {
    project: jsonValue(row.result_snapshot) as InstallationProject,
    replayed: row.replayed ?? false,
    completedAt: iso(row.completed_at ?? new Date(0)),
  };
}

function throwInstallationChangeError(errorCode: string | null) {
  if (!errorCode) return;
  if (errorCode === "WEILU_INSTALLATION_CHANGE_NOT_FOUND") {
    throw new InstallationChangeNotFoundError();
  }
  if (errorCode === "WEILU_INSTALLATION_CHANGE_ACCESS_FORBIDDEN") {
    throw new InstallationChangeAccessForbiddenError();
  }
  if (errorCode === "WEILU_INSTALLATION_CHANGE_STATE_INVALID") {
    throw new InstallationChangeStateInvalidError();
  }
  if (errorCode === "WEILU_INSTALLATION_CHANGE_IDEMPOTENCY_MISMATCH") {
    throw new InstallationChangeIdempotencyMismatchError();
  }
  if (errorCode === "WEILU_INSTALLATION_CHANGE_SURVEY_INVALID") {
    throw new InstallationChangeSurveyInvalidError();
  }
  if (errorCode === "WEILU_OBJECT_VERSION_MISMATCH") {
    throw new ObjectVersionMismatchError();
  }
  throw new Error(`未知的安装变更错误：${errorCode}`);
}

export function installationChangeCommandFromResult(
  result: unknown,
): InstallationChangeCommandResult {
  const row = (result as { rows?: RawInstallationContractMutationRow[] })
    .rows?.[0];
  if (!row) throw new InstallationChangeNotFoundError();
  throwInstallationChangeError(row.error_code);
  const snapshot = jsonValue<
    Pick<InstallationChangeCommandResult, "change" | "project">
  >(
    row.result_snapshot as
      string | Pick<InstallationChangeCommandResult, "change" | "project">,
  );
  return {
    ...snapshot,
    project: snapshot.project ?? null,
    replayed: row.replayed ?? false,
    completedAt: iso(row.completed_at ?? new Date(0)),
  };
}

export function installationChangeListFromResult(
  result: unknown,
): InstallationChangeList {
  const row = (result as { rows?: RawJsonPayloadRow[] }).rows?.[0];
  if (!row) throw new Error("安装变更列表查询没有返回结果");
  return jsonValue(row.payload) as InstallationChangeList;
}

function throwDataCorrectionError(errorCode: string | null) {
  if (!errorCode) return;
  if (errorCode === "WEILU_DATA_CORRECTION_NOT_FOUND") {
    throw new DataCorrectionNotFoundError();
  }
  if (errorCode === "WEILU_DATA_CORRECTION_ACCESS_FORBIDDEN") {
    throw new DataCorrectionAccessForbiddenError();
  }
  if (errorCode === "WEILU_DATA_CORRECTION_STATE_INVALID") {
    throw new DataCorrectionStateInvalidError();
  }
  if (errorCode === "WEILU_DATA_CORRECTION_TARGET_INVALID") {
    throw new DataCorrectionTargetInvalidError();
  }
  if (errorCode === "WEILU_DATA_CORRECTION_IDEMPOTENCY_MISMATCH") {
    throw new DataCorrectionIdempotencyMismatchError();
  }
  if (errorCode === "WEILU_OBJECT_VERSION_MISMATCH") {
    throw new ObjectVersionMismatchError();
  }
  throw new Error(`未知的资料更正错误：${errorCode}`);
}

export function dataCorrectionCommandFromResult(
  result: unknown,
): DataCorrectionCommandResult {
  const row = (result as { rows?: RawInstallationContractMutationRow[] })
    .rows?.[0];
  if (!row) throw new DataCorrectionNotFoundError();
  throwDataCorrectionError(row.error_code);
  const snapshot = jsonValue<Pick<DataCorrectionCommandResult, "correction">>(
    row.result_snapshot as
      string | Pick<DataCorrectionCommandResult, "correction">,
  );
  return {
    ...snapshot,
    replayed: row.replayed ?? false,
    completedAt: iso(row.completed_at ?? new Date(0)),
  };
}

export function dataCorrectionListFromResult(
  result: unknown,
): DataCorrectionList {
  const row = (result as { rows?: RawJsonPayloadRow[] }).rows?.[0];
  if (!row) throw new Error("资料更正列表查询没有返回结果");
  return jsonValue(row.payload) as DataCorrectionList;
}

export function surveyTaskListFromResult(result: unknown): SurveyTaskList {
  const row = (result as { rows?: RawJsonPayloadRow[] }).rows?.[0];
  if (!row) throw new Error("勘察任务查询没有返回结果");
  return jsonValue(row.payload) as SurveyTaskList;
}

export function surveySchedulingOptionsFromResult(
  result: unknown,
): SurveySchedulingOptions {
  const row = (result as { rows?: RawJsonPayloadRow[] }).rows?.[0];
  if (!row) throw new SurveyNotFoundError();
  return jsonValue(row.payload) as SurveySchedulingOptions;
}

export function surveyTaskDetailFromResult(result: unknown): SurveyTaskDetail {
  const row = (result as { rows?: RawJsonPayloadRow[] }).rows?.[0];
  if (!row) throw new SurveyNotFoundError();
  return jsonValue(row.payload) as SurveyTaskDetail;
}

export function surveyDraftFromResult(result: unknown) {
  const row = (result as { rows?: RawJsonPayloadRow[] }).rows?.[0];
  if (!row) throw new Error("勘察草稿命令没有返回结果");
  return jsonValue(row.payload) as {
    draft: import("@/src/server/sandbox/types").SurveyDraft;
  };
}

type RawSurveyScheduleRow = {
  result_snapshot: unknown;
  replayed: boolean;
  completed_at: Date | string;
  error_code: string | null;
  blocking_reasons: string[] | null;
};

export function surveyScheduleFromResult(
  result: unknown,
): SurveyScheduleResult {
  const row = (result as { rows?: RawSurveyScheduleRow[] }).rows?.[0];
  if (!row) throw new Error("勘察排期命令没有返回结果");
  if (row.error_code === "WEILU_SURVEY_NOT_FOUND") {
    throw new SurveyNotFoundError();
  }
  if (row.error_code === "WEILU_SURVEY_ACCESS_FORBIDDEN") {
    throw new SurveyAccessForbiddenError();
  }
  if (row.error_code === "WEILU_SURVEY_ENGINEER_INELIGIBLE") {
    throw new SurveyEngineerIneligibleError(row.blocking_reasons ?? []);
  }
  if (
    row.error_code === "WEILU_SURVEY_STATE_INVALID" ||
    row.error_code === "WEILU_SURVEY_SCHEDULE_INVALID"
  ) {
    throw new SurveyStateInvalidError();
  }
  if (row.error_code === "WEILU_SURVEY_IDEMPOTENCY_MISMATCH") {
    throw new SurveyIdempotencyMismatchError();
  }
  if (row.error_code === "WEILU_OBJECT_VERSION_MISMATCH") {
    throw new ObjectVersionMismatchError();
  }
  const task = jsonValue(row.result_snapshot);
  return {
    task,
    replayed: row.replayed,
    completedAt: iso(row.completed_at),
  } as SurveyScheduleResult;
}

type RawSurveySubmitRow = {
  result_snapshot: unknown;
  replayed: boolean;
  completed_at: Date | string;
  error_code: string | null;
  missing_fields: string[] | null;
};

export function surveySubmitFromResult(result: unknown): SurveySubmitResult {
  const row = (result as { rows?: RawSurveySubmitRow[] }).rows?.[0];
  if (!row) throw new Error("勘察提交命令没有返回结果");
  if (row.error_code === "WEILU_SURVEY_NOT_FOUND") {
    throw new SurveyNotFoundError();
  }
  if (row.error_code === "WEILU_SURVEY_ACCESS_FORBIDDEN") {
    throw new SurveyAccessForbiddenError();
  }
  if (row.error_code === "WEILU_SURVEY_INCOMPLETE") {
    throw new SurveyIncompleteError(row.missing_fields ?? []);
  }
  if (row.error_code === "WEILU_SURVEY_REVISION_INVALID") {
    throw new SurveyRevisionInvalidError();
  }
  if (row.error_code === "WEILU_SURVEY_STATE_INVALID") {
    throw new SurveyStateInvalidError();
  }
  if (row.error_code === "WEILU_SURVEY_IDEMPOTENCY_MISMATCH") {
    throw new SurveyIdempotencyMismatchError();
  }
  if (row.error_code === "WEILU_OBJECT_VERSION_MISMATCH") {
    throw new ObjectVersionMismatchError();
  }
  const snapshot = jsonValue<{
    task: SurveySubmitResult["task"];
    surveyVersion: SurveySubmitResult["surveyVersion"];
  }>(
    row.result_snapshot as
      | string
      | {
          task: SurveySubmitResult["task"];
          surveyVersion: SurveySubmitResult["surveyVersion"];
        },
  );
  return {
    ...snapshot,
    replayed: row.replayed,
    completedAt: iso(row.completed_at),
  };
}

type RawSurveyAttachmentMutationRow = {
  payload: unknown;
  error_code: string | null;
};

function surveyAttachmentMutationFromResult(result: unknown): {
  attachment: SurveyAttachment;
} {
  const row = (result as { rows?: RawSurveyAttachmentMutationRow[] }).rows?.[0];
  if (!row) throw new SurveyAttachmentNotFoundError();
  if (
    row.error_code === "WEILU_SURVEY_ATTACHMENT_QUOTA" ||
    row.error_code === "WEILU_PRIVATE_ATTACHMENT_QUOTA"
  ) {
    throw new PrivateAttachmentQuotaError();
  }
  if (row.error_code === "WEILU_SURVEY_ATTACHMENT_IDEMPOTENCY_MISMATCH") {
    throw new SurveyAttachmentIdempotencyMismatchError();
  }
  if (row.error_code === "WEILU_SURVEY_ATTACHMENT_LOCKED") {
    throw new SurveyAttachmentLockedError();
  }
  if (row.error_code === "WEILU_SURVEY_ATTACHMENT_NOT_FOUND") {
    throw new SurveyAttachmentNotFoundError();
  }
  if (row.error_code === "WEILU_SURVEY_NOT_FOUND") {
    throw new SurveyNotFoundError();
  }
  if (row.error_code === "WEILU_SURVEY_ACCESS_FORBIDDEN") {
    throw new SurveyAccessForbiddenError();
  }
  if (row.error_code === "WEILU_SURVEY_STATE_INVALID") {
    throw new SurveyStateInvalidError();
  }
  return {
    attachment: jsonValue(
      row.payload as SurveyAttachment | string,
    ) as SurveyAttachment,
  };
}

export const surveyAttachmentUploadFromResult =
  surveyAttachmentMutationFromResult;
export const surveyAttachmentRemovalFromResult =
  surveyAttachmentMutationFromResult;

type RawSurveyAttachmentFileRow = {
  payload: unknown;
  file_base64: string;
};

export function surveyAttachmentFileFromResult(
  result: unknown,
): SurveyAttachmentFile | null {
  const row = (result as { rows?: RawSurveyAttachmentFileRow[] }).rows?.[0];
  if (!row) return null;
  return {
    attachment: jsonValue(
      row.payload as SurveyAttachment | string,
    ) as SurveyAttachment,
    bytes: Buffer.from(row.file_base64, "base64"),
  };
}

export function surveyAttachmentListFromResult(
  result: unknown,
): SurveyAttachment[] {
  const row = (result as { rows?: RawJsonPayloadRow[] }).rows?.[0];
  if (!row) return [];
  const payload = jsonValue(
    row.payload as { attachments: SurveyAttachment[] } | string,
  ) as { attachments: SurveyAttachment[] };
  return payload.attachments;
}

type RawPortalInvitationCommandRow = {
  result_snapshot: PortalInvitation | string | null;
  replayed: boolean;
  completed_at: Date | string;
  error_code: string | null;
};

function throwPortalInvitationCommandError(errorCode: string | null) {
  if (errorCode === "WEILU_PORTAL_IDEMPOTENCY_MISMATCH") {
    throw new PortalIdempotencyMismatchError();
  }
  if (errorCode === "WEILU_INITIAL_ADMIN_EXISTS") {
    throw new PortalInvitationInvalidError("该客户已经有门户管理员");
  }
  if (errorCode === "WEILU_RECOVERY_INVITATION_INVALID") {
    throw new PortalInvitationInvalidError(
      "仅可为唯一在任管理员发起带原因的恢复邀请",
    );
  }
  if (errorCode === "WEILU_PORTAL_ACCESS_FORBIDDEN") {
    throw new PortalAccessForbiddenError();
  }
  if (errorCode === "WEILU_PORTAL_USER_ALREADY_ASSIGNED") {
    throw new PortalUserAlreadyAssignedError();
  }
}

export function portalInvitationCommandFromResult(
  result: unknown,
): PortalInvitationCommandResult {
  const rows = Array.isArray(result)
    ? (result as RawPortalInvitationCommandRow[])
    : result && typeof result === "object" && "rows" in result
      ? ((result as { rows?: RawPortalInvitationCommandRow[] }).rows ?? [])
      : [];
  const row = rows[0];
  if (!row) throw new Error("门户邀请命令事务没有返回结果");
  throwPortalInvitationCommandError(row.error_code);
  if (!row.result_snapshot) throw new Error("门户邀请命令事务缺少结果");
  const invitation = jsonValue(row.result_snapshot);
  return {
    invitation: {
      ...invitation,
      version: Number(invitation.version),
      createdAt: iso(invitation.createdAt),
      expiresAt: iso(invitation.expiresAt),
      acceptedAt: isoOrNull(invitation.acceptedAt),
      revokedAt: isoOrNull(invitation.revokedAt),
    },
    replayed: row.replayed,
    completedAt: iso(row.completed_at),
  };
}

type RawPortalInvitationMutationRow = RawPortalInvitationCommandRow & {
  error_code: string | null;
};

export function portalInvitationMutationFromResult(
  result: unknown,
): PortalInvitationCommandResult {
  const rows = Array.isArray(result)
    ? (result as RawPortalInvitationMutationRow[])
    : result && typeof result === "object" && "rows" in result
      ? ((result as { rows?: RawPortalInvitationMutationRow[] }).rows ?? [])
      : [];
  const row = rows[0];
  if (!row) throw new Error("门户邀请状态命令事务没有返回结果");
  if (row.error_code === "WEILU_PORTAL_INVITATION_NOT_FOUND") {
    throw new PortalInvitationNotFoundError();
  }
  if (row.error_code === "WEILU_PORTAL_INVITATION_EXPIRED") {
    throw new PortalInvitationExpiredError();
  }
  if (row.error_code === "WEILU_PORTAL_INVITATION_REVOKED") {
    throw new PortalInvitationUnavailableError("门户邀请已经撤销");
  }
  if (row.error_code === "WEILU_PORTAL_INVITATION_ACCEPTED") {
    throw new PortalInvitationUnavailableError("门户邀请已经接受");
  }
  if (row.error_code === "WEILU_PORTAL_IDEMPOTENCY_MISMATCH") {
    throw new PortalIdempotencyMismatchError();
  }
  if (row.error_code === "WEILU_OBJECT_VERSION_MISMATCH") {
    throw new ObjectVersionMismatchError();
  }
  if (row.error_code === "WEILU_PORTAL_ACCESS_FORBIDDEN") {
    throw new PortalAccessForbiddenError();
  }
  return portalInvitationCommandFromResult(result);
}

type RawPortalInvitationAcceptanceRow = {
  result_snapshot:
    | { invitation: PortalInvitation; membership: PortalMembership }
    | string
    | null;
  replayed: boolean;
  completed_at: Date | string;
  error_code: string | null;
};

export function portalInvitationAcceptanceFromResult(
  result: unknown,
): PortalInvitationAcceptanceResult {
  const rows = Array.isArray(result)
    ? (result as RawPortalInvitationAcceptanceRow[])
    : result && typeof result === "object" && "rows" in result
      ? ((result as { rows?: RawPortalInvitationAcceptanceRow[] }).rows ?? [])
      : [];
  const row = rows[0];
  if (!row) throw new Error("门户邀请接受事务没有返回结果");
  if (row.error_code === "WEILU_PORTAL_INVITATION_NOT_FOUND") {
    throw new PortalInvitationNotFoundError();
  }
  if (row.error_code === "WEILU_PORTAL_INVITATION_EXPIRED") {
    throw new PortalInvitationExpiredError();
  }
  if (row.error_code === "WEILU_PORTAL_INVITATION_REVOKED") {
    throw new PortalInvitationUnavailableError("门户邀请已经撤销");
  }
  if (row.error_code === "WEILU_PORTAL_INVITATION_ACCEPTED") {
    throw new PortalInvitationUnavailableError(
      "门户邀请已经接受，不能再次使用",
    );
  }
  if (row.error_code === "WEILU_PORTAL_IDEMPOTENCY_MISMATCH") {
    throw new PortalIdempotencyMismatchError();
  }
  if (row.error_code === "WEILU_PORTAL_USER_ALREADY_ASSIGNED") {
    throw new PortalUserAlreadyAssignedError();
  }
  if (!row.result_snapshot) {
    throw new Error("门户邀请接受事务缺少结果");
  }
  const snapshot = jsonValue(row.result_snapshot);
  return {
    invitation: {
      ...snapshot.invitation,
      version: Number(snapshot.invitation.version),
      createdAt: iso(snapshot.invitation.createdAt),
      expiresAt: iso(snapshot.invitation.expiresAt),
      acceptedAt: isoOrNull(snapshot.invitation.acceptedAt),
      revokedAt: isoOrNull(snapshot.invitation.revokedAt),
    },
    membership: {
      ...snapshot.membership,
      version: Number(snapshot.membership.version),
      activatedAt: iso(snapshot.membership.activatedAt),
      deactivatedAt: isoOrNull(snapshot.membership.deactivatedAt),
    },
    replayed: row.replayed,
    completedAt: iso(row.completed_at),
  };
}

type RawCustomerPortalAccessRow = { access: CustomerPortalAccess | string };

export function customerPortalAccessFromResult(
  result: unknown,
): CustomerPortalAccess {
  const rows = Array.isArray(result)
    ? (result as RawCustomerPortalAccessRow[])
    : result && typeof result === "object" && "rows" in result
      ? ((result as { rows?: RawCustomerPortalAccessRow[] }).rows ?? [])
      : [];
  const row = rows[0];
  if (!row) throw new Error("客户门户访问查询没有返回结果");
  const access = jsonValue(row.access);
  return {
    ...access,
    members: access.members.map((membership) => ({
      ...membership,
      version: Number(membership.version),
      activatedAt: iso(membership.activatedAt),
      deactivatedAt: isoOrNull(membership.deactivatedAt),
    })),
    invitations: access.invitations.map((invitation) => ({
      ...invitation,
      version: Number(invitation.version),
      createdAt: iso(invitation.createdAt),
      expiresAt: iso(invitation.expiresAt),
      acceptedAt: isoOrNull(invitation.acceptedAt),
      revokedAt: isoOrNull(invitation.revokedAt),
    })),
  };
}

type RawPortalMembershipCommandRow = {
  result_snapshot: PortalMembership | string | null;
  replayed: boolean;
  completed_at: Date | string;
  error_code: string | null;
};

export function portalMembershipCommandFromResult(
  result: unknown,
): PortalMembershipCommandResult {
  const rows = Array.isArray(result)
    ? (result as RawPortalMembershipCommandRow[])
    : result && typeof result === "object" && "rows" in result
      ? ((result as { rows?: RawPortalMembershipCommandRow[] }).rows ?? [])
      : [];
  const row = rows[0];
  if (!row) throw new Error("客户成员命令事务没有返回结果");
  if (row.error_code === "WEILU_PORTAL_MEMBERSHIP_NOT_FOUND") {
    throw new PortalMembershipNotFoundError();
  }
  if (row.error_code === "WEILU_PORTAL_MEMBERSHIP_INACTIVE") {
    throw new PortalMembershipUnavailableError();
  }
  if (row.error_code === "WEILU_LAST_ADMINISTRATOR") {
    throw new LastPortalAdministratorError();
  }
  if (row.error_code === "WEILU_PORTAL_IDEMPOTENCY_MISMATCH") {
    throw new PortalIdempotencyMismatchError();
  }
  if (row.error_code === "WEILU_OBJECT_VERSION_MISMATCH") {
    throw new ObjectVersionMismatchError();
  }
  if (row.error_code === "WEILU_PORTAL_ACCESS_FORBIDDEN") {
    throw new PortalAccessForbiddenError();
  }
  if (!row.result_snapshot) throw new Error("客户成员命令事务缺少结果");
  const membership = jsonValue(row.result_snapshot);
  return {
    membership: {
      ...membership,
      version: Number(membership.version),
      activatedAt: iso(membership.activatedAt),
      deactivatedAt: isoOrNull(membership.deactivatedAt),
    },
    replayed: row.replayed,
    completedAt: iso(row.completed_at),
  };
}

type RawCommandRow = {
  id: string;
  object_key: string;
  object_type: string;
  title: string;
  customer_name: string;
  version: number | string;
  replayed: boolean;
  completed_at: Date | string;
};

export function commandResultFromResult(result: unknown): DemoCommandResult {
  const rows = Array.isArray(result)
    ? (result as RawCommandRow[])
    : result && typeof result === "object" && "rows" in result
      ? ((result as { rows?: RawCommandRow[] }).rows ?? [])
      : [];
  const row = rows[0];
  if (!row) throw new Error("命令事务没有返回结果");
  return {
    object: {
      id: row.id,
      objectKey: row.object_key,
      objectType: row.object_type,
      title: row.title,
      customerName: row.customer_name,
      version: Number(row.version),
    },
    replayed: row.replayed,
    completedAt: iso(row.completed_at),
  };
}

type RawWritePermitRow = {
  allowed: boolean;
  retry_after_seconds: number | string;
};

export function writePermitFromResult(result: unknown): WritePermit {
  const rows = Array.isArray(result)
    ? (result as RawWritePermitRow[])
    : result && typeof result === "object" && "rows" in result
      ? ((result as { rows?: RawWritePermitRow[] }).rows ?? [])
      : [];
  const row = rows[0];
  if (!row) throw new Error("写入频率限制事务没有返回结果");
  return {
    allowed: row.allowed,
    retryAfterSeconds: Number(row.retry_after_seconds),
  };
}

function iso(value: Date | string) {
  return new Date(value).toISOString();
}

export function snapshotFromRow(row: RawSandboxRow): SandboxSnapshot {
  const mode: DemoMode = row.tour_entry === "WL-SAL03" ? "full" : "quick";
  const availableIdentities =
    typeof row.available_identities === "string"
      ? (JSON.parse(
          row.available_identities,
        ) as SandboxSnapshot["availableIdentities"])
      : row.available_identities;
  const rawSeed =
    typeof row.seed_snapshot === "string"
      ? (JSON.parse(row.seed_snapshot) as SandboxSeedSnapshot)
      : row.seed_snapshot;
  const journey =
    typeof row.journey_snapshot === "string"
      ? (JSON.parse(row.journey_snapshot) as SandboxJourney)
      : row.journey_snapshot;
  return {
    sandboxId: row.sandbox_id,
    generation: Number(row.generation),
    createdAt: iso(row.created_at),
    expiresAt: iso(row.expires_at),
    mode,
    tourEntry: row.tour_entry,
    replayed: row.replayed,
    identityRevision: Number(row.identity_revision),
    currentIdentity: {
      identityKey: row.identity_key,
      displayName: row.display_name,
      role: row.role_key,
      scope: row.scope_label,
      responsibility: row.responsibility,
      landingScreen: row.default_screen,
    },
    availableIdentities,
    seed: {
      ...rawSeed,
      anchorAt: iso(rawSeed.anchorAt),
      installationAcceptedAt: iso(rawSeed.installationAcceptedAt),
    },
    journey,
  };
}
