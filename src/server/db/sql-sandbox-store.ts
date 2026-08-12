import type { SQL } from "drizzle-orm";

import {
  addServiceRequestSupplementStatement,
  assistedServiceRequestOptionsFromResult,
  acceptPortalInvitationStatement,
  commandResultFromResult,
  confirmCustomerRemoteResolutionStatement,
  decideTemporaryRestorationStatement,
  consumePortalInvitationPermitStatement,
  consumeWritePermitStatement,
  convertLeadStatement,
  createServiceContractProposalStatement,
  createDataCorrectionStatement,
  createInstallationChangeStatement,
  createLeadStatement,
  createPortalInvitationStatement,
  customerPortalAccessFromResult,
  deactivatePortalMembershipStatement,
  deliverServiceRequestNotificationsStatement,
  decideDispatchServiceRequestTriageStatement,
  decideServiceSlaPauseStatement,
  createDispatchInvitationStatement,
  withdrawDispatchInvitationStatement,
  acceptDispatchInvitationStatement,
  rejectDispatchInvitationStatement,
  getDispatchWorkOrderCandidatesStatement,
  getDispatchWorkOrderDetailStatement,
  getEngineerDispatchInvitationWorkspaceStatement,
  getEngineerCurrentServiceVisitWorkspaceStatement,
  scheduleServiceVisitStatement,
  recordServiceVisitArrivalStatement,
  recordServiceVisitDepartureStatement,
  submitServiceVisitPhysicalIsolationStatement,
  submitServiceVisitDiagnosisStatement,
  getWarrantyClassificationWorkspaceStatement,
  decideWarrantyClassificationStatement,
  raiseWarrantyClassificationDisputeStatement,
  reviewWarrantyClassificationStatement,
  publishPaidRepairPlanStatement,
  decidePaidRepairPlanStatement,
  proposeTemporaryRestorationStatement,
  getServiceVisitPhysicalIsolationAttachmentStatement,
  requestWorkOrderTransferStatement,
  transferWorkOrderStatement,
  dispatchInvitationCommandFromResult,
  dispatchWorkOrderCandidatesFromResult,
  dispatchWorkOrderDetailFromResult,
  dispatchWorkOrderListFromResult,
  engineerDispatchInvitationWorkspaceFromResult,
  engineerCurrentServiceVisitWorkspaceFromResult,
  serviceVisitCommandFromResult,
  physicalIsolationCommandFromResult,
  serviceVisitDiagnosisCommandFromResult,
  warrantyClassificationWorkspaceFromResult,
  paidRepairPlanCommandFromResult,
  temporaryRestorationCommandFromResult,
  serviceVisitPhysicalIsolationAttachmentFromResult,
  workOrderTransferRequestCommandFromResult,
  workOrderTransferCommandFromResult,
  dispatchServiceRequestCommandFromResult,
  dispatchServiceRequestDetailFromResult,
  dispatchTriageQueueFromResult,
  engineerRemoteServiceCommandFromResult,
  engineerRemoteServiceWorkspaceFromResult,
  customerDetailFromResult,
  customerListFromResult,
  dataCorrectionCommandFromResult,
  dataCorrectionListFromResult,
  currentSandboxStatement,
  executeCommandStatement,
  executeDataCorrectionCommandStatement,
  executeInstallationContractCommandStatement,
  executeInstallationChangeCommandStatement,
  executeInstallationProjectCommandStatement,
  executeLeadCommandStatement,
  executeServiceContractCommandStatement,
  getCustomerStatement,
  getDispatchServiceRequestStatement,
  getSlaSupervisionStatement,
  getServiceRequestStatement,
  getServiceRequestAttachmentStatement,
  getCustomerPortalAccessStatement,
  getLeadStatement,
  getLeadConversionOptionsStatement,
  getSurveySchedulingOptionsStatement,
  getInstallationContractStatement,
  getInstallationProjectSchedulingOptionsStatement,
  getInstallationProjectStatement,
  getSurveyAttachmentStatement,
  getSurveyTaskDetailStatement,
  leadCommandFromResult,
  leadConversionFromResult,
  leadConversionOptionsFromResult,
  leadDetailFromResult,
  leadListFromResult,
  listLeadsStatement,
  listEngineerRemoteServiceRequestsStatement,
  moveRemoteServiceRequestOnsiteStatement,
  proposeServiceSlaPauseStatement,
  listDispatchTriageQueueStatement,
  listDispatchWorkOrdersStatement,
  listServiceContractsStatement,
  listServiceRequestsStatement,
  listAssistedServiceRequestOptionsStatement,
  listCustomersStatement,
  listInstallationContractsStatement,
  listInstallationChangesStatement,
  listInstallationProjectsStatement,
  listDataCorrectionsStatement,
  listObjectsStatement,
  listSurveyTasksStatement,
  listSurveyAttachmentsStatement,
  objectListFromResult,
  portalInvitationCommandFromResult,
  portalInvitationAcceptanceFromResult,
  portalInvitationMutationFromResult,
  portalMembershipCommandFromResult,
  provisionSandboxStatement,
  recordPortalInvitationAcceptanceDenialStatement,
  recordDispatchServiceRequestFirstResponseStatement,
  requestServiceRequestCancellationStatement,
  resetSandboxStatement,
  recordCommandDenialStatement,
  removeSurveyAttachmentStatement,
  installationContractDetailFromResult,
  installationContractCommandFromResult,
  installationContractDraftFromResult,
  installationContractListFromResult,
  installationChangeCommandFromResult,
  installationChangeListFromResult,
  installationProjectCommandFromResult,
  installationProjectFromResult,
  installationProjectListFromResult,
  installationProjectSchedulingOptionsFromResult,
  revokePortalInvitationStatement,
  rowsFromResult,
  snapshotFromRow,
  scheduleSurveyTaskStatement,
  saveSurveyDraftStatement,
  saveInstallationContractDraftStatement,
  surveyAttachmentFileFromResult,
  surveyAttachmentListFromResult,
  surveyAttachmentRemovalFromResult,
  surveyAttachmentUploadFromResult,
  surveyScheduleFromResult,
  surveySchedulingOptionsFromResult,
  surveyDraftFromResult,
  surveySubmitFromResult,
  surveyTaskDetailFromResult,
  surveyTaskListFromResult,
  serviceContractCommandFromResult,
  serviceContractWorkspaceFromResult,
  serviceRequestWorkspaceFromResult,
  serviceRequestDetailFromResult,
  serviceRequestAttachmentFromResult,
  serviceRequestCommandFromResult,
  slaPauseCommandFromResult,
  slaSupervisionFromResult,
  submitServiceRequestFromResult,
  submitAssistedServiceRequestStatement,
  submitEngineerRemoteServiceRecordStatement,
  submitServiceRequestStatement,
  submitSurveyVersionStatement,
  uploadSurveyAttachmentStatement,
  switchIdentityStatement,
  endServiceSlaPauseStatement,
  updateJourneyStatement,
  writePermitFromResult,
} from "@/src/server/db/sandbox-statements";
import {
  CommandIdempotencyMismatchError,
  CustomerAccessForbiddenError,
  CustomerAssociationInvalidError,
  DispatchInvitationAccessForbiddenError,
  DispatchInvitationCandidateIneligibleError,
  DispatchInvitationExpiredError,
  DispatchInvitationIdempotencyMismatchError,
  DispatchInvitationInputInvalidError,
  DispatchInvitationNotFoundError,
  DispatchInvitationStateInvalidError,
  DispatchInvitationVersionMismatchError,
  IdentityRevisionMismatchError,
  IdempotencyPayloadMismatchError,
  InstallationContractAccessForbiddenError,
  InstallationChangeAccessForbiddenError,
  InstallationProjectAccessForbiddenError,
  JourneyRevisionMismatchError,
  JourneyStepInvalidError,
  LeadAccessForbiddenError,
  LeadIdempotencyMismatchError,
  LeadNotFoundError,
  LeadOwnerInvalidError,
  LeadTransitionInvalidError,
  ObjectVersionMismatchError,
  PortalAccessForbiddenError,
  PortalCustomerNotFoundError,
  PortalIdempotencyMismatchError,
  PortalInvitationInvalidError,
  PortalUserAlreadyAssignedError,
  PrivateAttachmentQuotaError,
  ResetIdempotencyMismatchError,
  RemoteServiceRecordStaleError,
  SandboxNotFoundError,
  SandboxRequestRetiredError,
  ServiceRequestAccessForbiddenError,
  ServiceRequestFirstResponseExistsError,
  ServiceRequestFirstResponseRequiredError,
  ServiceRequestFulfillmentPathInvalidError,
  ServiceRequestOverrideReasonRequiredError,
  ServiceRequestRejectionReasonInvalidError,
  ServiceRequestSafetyDowngradeForbiddenError,
  ServiceRequestTriageStateInvalidError,
  ServiceRequestVersionMismatchError,
  SurveyAccessForbiddenError,
  SurveyIdempotencyMismatchError,
  SurveyNotFoundError,
  type SandboxStore,
} from "@/src/server/sandbox/types";

type ExecuteStatement = (statement: SQL) => Promise<unknown>;

function errorChainIncludes(error: unknown, message: string) {
  const seen = new Set<unknown>();
  let current = error;

  while (current instanceof Error && !seen.has(current)) {
    if (current.message.includes(message)) return true;
    seen.add(current);
    current = current.cause;
  }

  return false;
}

function translateDatabaseError(error: unknown): never {
  if (errorChainIncludes(error, "WEILU_PRIVATE_ATTACHMENT_QUOTA")) {
    throw new PrivateAttachmentQuotaError();
  }
  if (errorChainIncludes(error, "WEILU_IDEMPOTENCY_PAYLOAD_MISMATCH")) {
    throw new IdempotencyPayloadMismatchError();
  }
  if (errorChainIncludes(error, "WEILU_IDENTITY_REVISION_MISMATCH")) {
    throw new IdentityRevisionMismatchError();
  }
  if (errorChainIncludes(error, "WEILU_OBJECT_VERSION_MISMATCH")) {
    throw new ObjectVersionMismatchError();
  }
  if (errorChainIncludes(error, "WEILU_COMMAND_IDEMPOTENCY_MISMATCH")) {
    throw new CommandIdempotencyMismatchError();
  }
  if (errorChainIncludes(error, "WEILU_LEAD_ACCESS_FORBIDDEN")) {
    throw new LeadAccessForbiddenError();
  }
  if (errorChainIncludes(error, "WEILU_LEAD_IDEMPOTENCY_MISMATCH")) {
    throw new LeadIdempotencyMismatchError();
  }
  if (errorChainIncludes(error, "WEILU_LEAD_OWNER_INVALID")) {
    throw new LeadOwnerInvalidError();
  }
  if (errorChainIncludes(error, "WEILU_LEAD_NOT_FOUND")) {
    throw new LeadNotFoundError();
  }
  if (errorChainIncludes(error, "WEILU_LEAD_TRANSITION_INVALID")) {
    throw new LeadTransitionInvalidError();
  }
  if (errorChainIncludes(error, "WEILU_CUSTOMER_ACCESS_FORBIDDEN")) {
    throw new CustomerAccessForbiddenError();
  }
  if (errorChainIncludes(error, "WEILU_CUSTOMER_ASSOCIATION_INVALID")) {
    throw new CustomerAssociationInvalidError();
  }
  if (errorChainIncludes(error, "WEILU_PORTAL_ACCESS_FORBIDDEN")) {
    throw new PortalAccessForbiddenError();
  }
  if (errorChainIncludes(error, "WEILU_PORTAL_CUSTOMER_NOT_FOUND")) {
    throw new PortalCustomerNotFoundError();
  }
  if (errorChainIncludes(error, "WEILU_PORTAL_IDEMPOTENCY_MISMATCH")) {
    throw new PortalIdempotencyMismatchError();
  }
  if (errorChainIncludes(error, "WEILU_INITIAL_ADMIN_EXISTS")) {
    throw new PortalInvitationInvalidError(
      "该客户已有有效管理员，销售不能再次发出首位管理员邀请",
    );
  }
  if (errorChainIncludes(error, "WEILU_RECOVERY_INVITATION_INVALID")) {
    throw new PortalInvitationInvalidError(
      "恢复邀请要求客户当前只有一名有效管理员并填写原因",
    );
  }
  if (errorChainIncludes(error, "WEILU_PORTAL_USER_ALREADY_ASSIGNED")) {
    throw new PortalUserAlreadyAssignedError();
  }
  if (errorChainIncludes(error, "WEILU_SURVEY_ACCESS_FORBIDDEN")) {
    throw new SurveyAccessForbiddenError();
  }
  if (errorChainIncludes(error, "WEILU_SURVEY_NOT_FOUND")) {
    throw new SurveyNotFoundError();
  }
  if (errorChainIncludes(error, "WEILU_SURVEY_IDEMPOTENCY_MISMATCH")) {
    throw new SurveyIdempotencyMismatchError();
  }
  if (
    errorChainIncludes(error, "WEILU_INSTALLATION_CONTRACT_ACCESS_FORBIDDEN")
  ) {
    throw new InstallationContractAccessForbiddenError();
  }
  if (
    errorChainIncludes(error, "WEILU_INSTALLATION_PROJECT_ACCESS_FORBIDDEN")
  ) {
    throw new InstallationProjectAccessForbiddenError();
  }
  if (errorChainIncludes(error, "WEILU_INSTALLATION_CHANGE_ACCESS_FORBIDDEN")) {
    throw new InstallationChangeAccessForbiddenError();
  }
  if (errorChainIncludes(error, "WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN")) {
    throw new ServiceRequestAccessForbiddenError();
  }
  if (errorChainIncludes(error, "WEILU_DISPATCH_INVITATION_ACCESS_FORBIDDEN")) {
    throw new DispatchInvitationAccessForbiddenError();
  }
  if (errorChainIncludes(error, "WEILU_DISPATCH_INVITATION_NOT_FOUND")) {
    throw new DispatchInvitationNotFoundError();
  }
  if (
    errorChainIncludes(error, "WEILU_DISPATCH_INVITATION_CANDIDATE_INELIGIBLE")
  ) {
    throw new DispatchInvitationCandidateIneligibleError();
  }
  if (errorChainIncludes(error, "WEILU_DISPATCH_INVITATION_STATE_INVALID")) {
    throw new DispatchInvitationStateInvalidError();
  }
  if (errorChainIncludes(error, "WEILU_DISPATCH_INVITATION_VERSION_MISMATCH")) {
    throw new DispatchInvitationVersionMismatchError();
  }
  if (errorChainIncludes(error, "WEILU_DISPATCH_INVITATION_EXPIRED")) {
    throw new DispatchInvitationExpiredError();
  }
  if (
    errorChainIncludes(error, "WEILU_DISPATCH_INVITATION_IDEMPOTENCY_MISMATCH")
  ) {
    throw new DispatchInvitationIdempotencyMismatchError();
  }
  if (errorChainIncludes(error, "WEILU_DISPATCH_INVITATION_INPUT_INVALID")) {
    throw new DispatchInvitationInputInvalidError();
  }
  if (
    errorChainIncludes(
      error,
      "WEILU_REMOTE_SERVICE_CURRENT_ENGINEER_REQUIRED",
    ) ||
    errorChainIncludes(error, "WEILU_REMOTE_PRODUCT_SKILL_REQUIRED") ||
    errorChainIncludes(error, "WEILU_REMOTE_CONFIRMATION_CUSTOMER_REQUIRED")
  ) {
    throw new ServiceRequestAccessForbiddenError();
  }
  if (
    errorChainIncludes(error, "WEILU_SERVICE_REQUEST_FIRST_RESPONSE_EXISTS")
  ) {
    throw new ServiceRequestFirstResponseExistsError();
  }
  if (
    errorChainIncludes(error, "WEILU_SERVICE_REQUEST_FIRST_RESPONSE_REQUIRED")
  ) {
    throw new ServiceRequestFirstResponseRequiredError();
  }
  if (errorChainIncludes(error, "WEILU_SERVICE_REQUEST_TRIAGE_STATE_INVALID")) {
    throw new ServiceRequestTriageStateInvalidError();
  }
  if (
    errorChainIncludes(
      error,
      "WEILU_SERVICE_REQUEST_SAFETY_DOWNGRADE_FORBIDDEN",
    )
  ) {
    throw new ServiceRequestSafetyDowngradeForbiddenError();
  }
  if (
    errorChainIncludes(error, "WEILU_SERVICE_REQUEST_OVERRIDE_REASON_REQUIRED")
  ) {
    throw new ServiceRequestOverrideReasonRequiredError();
  }
  if (
    errorChainIncludes(error, "WEILU_SERVICE_REQUEST_REJECTION_REASON_INVALID")
  ) {
    throw new ServiceRequestRejectionReasonInvalidError();
  }
  if (
    errorChainIncludes(
      error,
      "WEILU_SERVICE_REQUEST_FULFILLMENT_PATH_INVALID",
    ) ||
    errorChainIncludes(error, "WEILU_REMOTE_SERVICE_PATH_INVALID") ||
    errorChainIncludes(error, "WEILU_REMOTE_ONSITE_TEST_REQUIRED")
  ) {
    throw new ServiceRequestFulfillmentPathInvalidError();
  }
  if (errorChainIncludes(error, "WEILU_SERVICE_REQUEST_VERSION_MISMATCH")) {
    throw new ServiceRequestVersionMismatchError();
  }
  if (errorChainIncludes(error, "WEILU_REMOTE_SERVICE_RECORD_STALE")) {
    throw new RemoteServiceRecordStaleError();
  }
  if (errorChainIncludes(error, "WEILU_SANDBOX_NOT_FOUND")) {
    throw new SandboxNotFoundError();
  }
  if (errorChainIncludes(error, "WEILU_SANDBOX_SESSION_INVALID")) {
    throw new SandboxNotFoundError();
  }
  if (errorChainIncludes(error, "WEILU_SANDBOX_RETIRED")) {
    throw new SandboxRequestRetiredError();
  }
  if (errorChainIncludes(error, "WEILU_RESET_IDEMPOTENCY_MISMATCH")) {
    throw new ResetIdempotencyMismatchError();
  }
  if (errorChainIncludes(error, "WEILU_JOURNEY_REVISION_MISMATCH")) {
    throw new JourneyRevisionMismatchError();
  }
  if (errorChainIncludes(error, "WEILU_INVALID_JOURNEY_STEP")) {
    throw new JourneyStepInvalidError();
  }
  throw error;
}

export function createSqlSandboxStore(execute: ExecuteStatement): SandboxStore {
  return {
    async provision(input) {
      try {
        const rows = rowsFromResult(
          await execute(provisionSandboxStatement(input)),
        );
        if (!rows[0]) throw new Error("沙箱创建事务没有返回结果");
        return snapshotFromRow(rows[0]);
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async reset(input) {
      try {
        const rows = rowsFromResult(
          await execute(resetSandboxStatement(input)),
        );
        if (!rows[0]) throw new Error("沙箱重置事务没有返回结果");
        return snapshotFromRow(rows[0]);
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async updateJourney(input) {
      try {
        const rows = rowsFromResult(
          await execute(updateJourneyStatement(input)),
        );
        if (!rows[0]) throw new Error("导览进度事务没有返回结果");
        return snapshotFromRow(rows[0]);
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async getCurrent(input) {
      const rows = rowsFromResult(
        await execute(currentSandboxStatement(input)),
      );
      return rows[0] ? snapshotFromRow(rows[0]) : null;
    },

    async switchIdentity(input) {
      try {
        const rows = rowsFromResult(
          await execute(switchIdentityStatement(input)),
        );
        if (!rows[0]) throw new Error("身份切换事务没有返回结果");
        return snapshotFromRow(rows[0]);
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async listObjects(input) {
      try {
        return objectListFromResult(await execute(listObjectsStatement(input)));
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async listLeads(input) {
      try {
        return leadListFromResult(await execute(listLeadsStatement(input)));
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async getLead(input) {
      try {
        return leadDetailFromResult(await execute(getLeadStatement(input)));
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async createLead(input) {
      try {
        return leadCommandFromResult(await execute(createLeadStatement(input)));
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async executeLeadCommand(input) {
      try {
        return leadCommandFromResult(
          await execute(executeLeadCommandStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async convertLead(input) {
      try {
        return leadConversionFromResult(
          await execute(convertLeadStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async getLeadConversionOptions(input) {
      try {
        return leadConversionOptionsFromResult(
          await execute(getLeadConversionOptionsStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async getCustomer(input) {
      try {
        return customerDetailFromResult(
          await execute(getCustomerStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async listCustomers(input) {
      try {
        return customerListFromResult(
          await execute(listCustomersStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async createPortalInvitation(input) {
      try {
        return portalInvitationCommandFromResult(
          await execute(createPortalInvitationStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async acceptPortalInvitation(input) {
      try {
        return portalInvitationAcceptanceFromResult(
          await execute(acceptPortalInvitationStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async consumePortalInvitationPermit(input) {
      try {
        return writePermitFromResult(
          await execute(consumePortalInvitationPermitStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async recordPortalInvitationAcceptanceDenial(input) {
      try {
        await execute(recordPortalInvitationAcceptanceDenialStatement(input));
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async revokePortalInvitation(input) {
      try {
        return portalInvitationMutationFromResult(
          await execute(revokePortalInvitationStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async getCustomerPortalAccess(input) {
      try {
        return customerPortalAccessFromResult(
          await execute(getCustomerPortalAccessStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async deactivatePortalMembership(input) {
      try {
        return portalMembershipCommandFromResult(
          await execute(deactivatePortalMembershipStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async listSurveyTasks(input) {
      try {
        return surveyTaskListFromResult(
          await execute(listSurveyTasksStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async listInstallationContracts(input) {
      try {
        return installationContractListFromResult(
          await execute(listInstallationContractsStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async getInstallationContract(input) {
      try {
        return installationContractDetailFromResult(
          await execute(getInstallationContractStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async saveInstallationContractDraft(input) {
      try {
        return installationContractDraftFromResult(
          await execute(saveInstallationContractDraftStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async executeInstallationContractCommand(input) {
      try {
        return installationContractCommandFromResult(
          await execute(executeInstallationContractCommandStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async createServiceContractProposal(input) {
      try {
        return serviceContractCommandFromResult(
          await execute(createServiceContractProposalStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async listServiceContracts(input) {
      try {
        return serviceContractWorkspaceFromResult(
          await execute(listServiceContractsStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async listServiceRequests(input) {
      try {
        return serviceRequestWorkspaceFromResult(
          await execute(listServiceRequestsStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async listAssistedServiceRequestOptions(input) {
      try {
        return assistedServiceRequestOptionsFromResult(
          await execute(listAssistedServiceRequestOptionsStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async getServiceRequest(input) {
      try {
        return serviceRequestDetailFromResult(
          await execute(getServiceRequestStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async getServiceRequestAttachment(input) {
      try {
        return serviceRequestAttachmentFromResult(
          await execute(getServiceRequestAttachmentStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async deliverServiceRequestNotifications(input) {
      try {
        await execute(deliverServiceRequestNotificationsStatement(input));
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async submitServiceRequest(input) {
      try {
        return submitServiceRequestFromResult(
          await execute(submitServiceRequestStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async submitAssistedServiceRequest(input) {
      try {
        return submitServiceRequestFromResult(
          await execute(submitAssistedServiceRequestStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async addServiceRequestSupplement(input) {
      try {
        return serviceRequestCommandFromResult(
          await execute(addServiceRequestSupplementStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async requestServiceRequestCancellation(input) {
      try {
        return serviceRequestCommandFromResult(
          await execute(requestServiceRequestCancellationStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async getDispatchServiceRequest(input) {
      try {
        return dispatchServiceRequestDetailFromResult(
          await execute(getDispatchServiceRequestStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async listDispatchTriageQueue(input) {
      try {
        return dispatchTriageQueueFromResult(
          await execute(listDispatchTriageQueueStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async getDispatchWorkOrderCandidates(input) {
      try {
        return dispatchWorkOrderCandidatesFromResult(
          await execute(getDispatchWorkOrderCandidatesStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async listDispatchWorkOrders(input) {
      try {
        return dispatchWorkOrderListFromResult(
          await execute(listDispatchWorkOrdersStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async getDispatchWorkOrderDetail(input) {
      try {
        return dispatchWorkOrderDetailFromResult(
          await execute(getDispatchWorkOrderDetailStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async createDispatchInvitation(input) {
      try {
        return dispatchInvitationCommandFromResult(
          await execute(createDispatchInvitationStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async withdrawDispatchInvitation(input) {
      try {
        return dispatchInvitationCommandFromResult(
          await execute(withdrawDispatchInvitationStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async recordDispatchServiceRequestFirstResponse(input) {
      try {
        return dispatchServiceRequestCommandFromResult(
          await execute(
            recordDispatchServiceRequestFirstResponseStatement(input),
          ),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async decideDispatchServiceRequestTriage(input) {
      try {
        return dispatchServiceRequestCommandFromResult(
          await execute(decideDispatchServiceRequestTriageStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async proposeServiceSlaPause(input) {
      try {
        return slaPauseCommandFromResult(
          await execute(proposeServiceSlaPauseStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async decideServiceSlaPause(input) {
      try {
        return slaPauseCommandFromResult(
          await execute(decideServiceSlaPauseStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async endServiceSlaPause(input) {
      try {
        return slaPauseCommandFromResult(
          await execute(endServiceSlaPauseStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async getSlaSupervision(input) {
      try {
        return slaSupervisionFromResult(
          await execute(getSlaSupervisionStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async submitEngineerRemoteServiceRecord(input) {
      try {
        return engineerRemoteServiceCommandFromResult(
          await execute(submitEngineerRemoteServiceRecordStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async listEngineerRemoteServiceRequests(input) {
      try {
        return engineerRemoteServiceWorkspaceFromResult(
          await execute(listEngineerRemoteServiceRequestsStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async getEngineerDispatchInvitationWorkspace(input) {
      try {
        return engineerDispatchInvitationWorkspaceFromResult(
          await execute(getEngineerDispatchInvitationWorkspaceStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async getEngineerCurrentServiceVisitWorkspace(input) {
      try {
        return engineerCurrentServiceVisitWorkspaceFromResult(
          await execute(
            getEngineerCurrentServiceVisitWorkspaceStatement(input),
          ),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async scheduleServiceVisit(input) {
      try {
        return serviceVisitCommandFromResult(
          await execute(scheduleServiceVisitStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async recordServiceVisitArrival(input) {
      try {
        return serviceVisitCommandFromResult(
          await execute(recordServiceVisitArrivalStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async recordServiceVisitDeparture(input) {
      try {
        return serviceVisitCommandFromResult(
          await execute(recordServiceVisitDepartureStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async submitServiceVisitPhysicalIsolation(input) {
      try {
        return physicalIsolationCommandFromResult(
          await execute(submitServiceVisitPhysicalIsolationStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async submitServiceVisitDiagnosis(input) {
      try {
        return serviceVisitDiagnosisCommandFromResult(
          await execute(submitServiceVisitDiagnosisStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async getWarrantyClassificationWorkspace(input) {
      try {
        return warrantyClassificationWorkspaceFromResult(
          await execute(getWarrantyClassificationWorkspaceStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async decideWarrantyClassification(input) {
      try {
        return serviceRequestCommandFromResult(
          await execute(decideWarrantyClassificationStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async raiseWarrantyClassificationDispute(input) {
      try {
        return serviceRequestCommandFromResult(
          await execute(raiseWarrantyClassificationDisputeStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async reviewWarrantyClassification(input) {
      try {
        return serviceRequestCommandFromResult(
          await execute(reviewWarrantyClassificationStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async publishPaidRepairPlan(input) {
      try {
        return paidRepairPlanCommandFromResult(
          await execute(publishPaidRepairPlanStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async decidePaidRepairPlan(input) {
      try {
        return paidRepairPlanCommandFromResult(
          await execute(decidePaidRepairPlanStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async proposeTemporaryRestoration(input) {
      try {
        return temporaryRestorationCommandFromResult(
          await execute(proposeTemporaryRestorationStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async getServiceVisitPhysicalIsolationAttachment(input) {
      try {
        return serviceVisitPhysicalIsolationAttachmentFromResult(
          await execute(
            getServiceVisitPhysicalIsolationAttachmentStatement(input),
          ),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async requestWorkOrderTransfer(input) {
      try {
        return workOrderTransferRequestCommandFromResult(
          await execute(requestWorkOrderTransferStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async transferWorkOrder(input) {
      try {
        return workOrderTransferCommandFromResult(
          await execute(transferWorkOrderStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async acceptDispatchInvitation(input) {
      try {
        return dispatchInvitationCommandFromResult(
          await execute(acceptDispatchInvitationStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async rejectDispatchInvitation(input) {
      try {
        return dispatchInvitationCommandFromResult(
          await execute(rejectDispatchInvitationStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async confirmCustomerRemoteResolution(input) {
      try {
        return serviceRequestCommandFromResult(
          await execute(confirmCustomerRemoteResolutionStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async decideTemporaryRestoration(input) {
      try {
        return temporaryRestorationCommandFromResult(
          await execute(decideTemporaryRestorationStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async moveRemoteServiceRequestOnsite(input) {
      try {
        return dispatchServiceRequestCommandFromResult(
          await execute(moveRemoteServiceRequestOnsiteStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async executeServiceContractCommand(input) {
      try {
        return serviceContractCommandFromResult(
          await execute(executeServiceContractCommandStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async getInstallationProject(input) {
      try {
        return installationProjectFromResult(
          await execute(getInstallationProjectStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async listInstallationProjects(input) {
      try {
        return installationProjectListFromResult(
          await execute(listInstallationProjectsStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async getInstallationProjectSchedulingOptions(input) {
      try {
        return installationProjectSchedulingOptionsFromResult(
          await execute(
            getInstallationProjectSchedulingOptionsStatement(input),
          ),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async executeInstallationProjectCommand(input) {
      try {
        return installationProjectCommandFromResult(
          await execute(executeInstallationProjectCommandStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async createInstallationChange(input) {
      try {
        return installationChangeCommandFromResult(
          await execute(createInstallationChangeStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async listInstallationChanges(input) {
      try {
        return installationChangeListFromResult(
          await execute(listInstallationChangesStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async executeInstallationChangeCommand(input) {
      try {
        return installationChangeCommandFromResult(
          await execute(executeInstallationChangeCommandStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async createDataCorrection(input) {
      try {
        return dataCorrectionCommandFromResult(
          await execute(createDataCorrectionStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async listDataCorrections(input) {
      try {
        return dataCorrectionListFromResult(
          await execute(listDataCorrectionsStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async executeDataCorrectionCommand(input) {
      try {
        return dataCorrectionCommandFromResult(
          await execute(executeDataCorrectionCommandStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async getSurveySchedulingOptions(input) {
      try {
        return surveySchedulingOptionsFromResult(
          await execute(getSurveySchedulingOptionsStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async scheduleSurveyTask(input) {
      try {
        return surveyScheduleFromResult(
          await execute(scheduleSurveyTaskStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async getSurveyTaskDetail(input) {
      try {
        return surveyTaskDetailFromResult(
          await execute(getSurveyTaskDetailStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async saveSurveyDraft(input) {
      try {
        return surveyDraftFromResult(
          await execute(saveSurveyDraftStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async submitSurveyVersion(input) {
      try {
        return surveySubmitFromResult(
          await execute(submitSurveyVersionStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async uploadSurveyAttachment(input) {
      try {
        return surveyAttachmentUploadFromResult(
          await execute(uploadSurveyAttachmentStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async getSurveyAttachment(input) {
      try {
        return surveyAttachmentFileFromResult(
          await execute(getSurveyAttachmentStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async listSurveyAttachments(input) {
      try {
        return surveyAttachmentListFromResult(
          await execute(listSurveyAttachmentsStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async removeSurveyAttachment(input) {
      try {
        return surveyAttachmentRemovalFromResult(
          await execute(removeSurveyAttachmentStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async getObject(input) {
      try {
        const result = objectListFromResult(
          await execute(listObjectsStatement(input)),
        );
        return (
          result.objects.find((object) => object.id === input.objectId) ?? null
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async executeCommand(input) {
      try {
        return commandResultFromResult(
          await execute(executeCommandStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async recordCommandDenial(input) {
      try {
        await execute(recordCommandDenialStatement(input));
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async consumeWritePermit(input) {
      try {
        return writePermitFromResult(
          await execute(consumeWritePermitStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },
  };
}
