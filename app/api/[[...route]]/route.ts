import { handle } from "hono/vercel";
import { Pool } from "pg";

import { createNeonSandboxCleanupStore } from "@/src/server/db/neon-sandbox-cleanup-store";
import { createNeonSandboxStore } from "@/src/server/db/neon-sandbox-store";
import { createPgSandboxCleanupStore } from "@/src/server/db/pg-sandbox-cleanup-store";
import { createPgSandboxStore } from "@/src/server/db/pg-sandbox-store";
import { createSandboxApi } from "@/src/server/sandbox/api";
import {
  noPrivateFilesCleaner,
  type SandboxCleanupStore,
} from "@/src/server/sandbox/cleanup";
import type { SandboxStore } from "@/src/server/sandbox/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let configuredStore: SandboxStore | undefined;
let configuredPool: Pool | undefined;
let configuredCleanupStore: SandboxCleanupStore | undefined;
let configuredCleanupPool: Pool | undefined;

function requiredEnvironment(
  name: "DATABASE_URL" | "DATABASE_CLEANUP_URL" | "SESSION_SECRET",
) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} 尚未配置`);
  return value;
}

function cleanupDatabaseStore() {
  if (!configuredCleanupStore) {
    const databaseUrl = requiredEnvironment("DATABASE_CLEANUP_URL");
    if (process.env.DATABASE_DRIVER === "pg") {
      configuredCleanupPool = new Pool({ connectionString: databaseUrl });
      configuredCleanupStore = createPgSandboxCleanupStore(
        configuredCleanupPool,
      );
    } else {
      configuredCleanupStore = createNeonSandboxCleanupStore(databaseUrl);
    }
  }
  return configuredCleanupStore;
}

function databaseStore() {
  if (!configuredStore) {
    const databaseUrl = requiredEnvironment("DATABASE_URL");
    if (process.env.DATABASE_DRIVER === "pg") {
      configuredPool = new Pool({ connectionString: databaseUrl });
      configuredStore = createPgSandboxStore(configuredPool);
    } else {
      configuredStore = createNeonSandboxStore(databaseUrl);
    }
  }
  return configuredStore;
}

const lazyStore: SandboxStore = {
  provision: (input) => databaseStore().provision(input),
  reset: (input) => databaseStore().reset(input),
  updateJourney: (input) => databaseStore().updateJourney(input),
  getCurrent: (input) => databaseStore().getCurrent(input),
  switchIdentity: (input) => databaseStore().switchIdentity(input),
  listObjects: (input) => databaseStore().listObjects(input),
  listLeads: (input) => databaseStore().listLeads(input),
  getLead: (input) => databaseStore().getLead(input),
  createLead: (input) => databaseStore().createLead(input),
  executeLeadCommand: (input) => databaseStore().executeLeadCommand(input),
  convertLead: (input) => databaseStore().convertLead(input),
  getLeadConversionOptions: (input) =>
    databaseStore().getLeadConversionOptions(input),
  getCustomer: (input) => databaseStore().getCustomer(input),
  listCustomers: (input) => databaseStore().listCustomers(input),
  createPortalInvitation: (input) =>
    databaseStore().createPortalInvitation(input),
  acceptPortalInvitation: (input) =>
    databaseStore().acceptPortalInvitation(input),
  consumePortalInvitationPermit: (input) =>
    databaseStore().consumePortalInvitationPermit(input),
  recordPortalInvitationAcceptanceDenial: (input) =>
    databaseStore().recordPortalInvitationAcceptanceDenial(input),
  revokePortalInvitation: (input) =>
    databaseStore().revokePortalInvitation(input),
  getCustomerPortalAccess: (input) =>
    databaseStore().getCustomerPortalAccess(input),
  deactivatePortalMembership: (input) =>
    databaseStore().deactivatePortalMembership(input),
  listSurveyTasks: (input) => databaseStore().listSurveyTasks(input),
  listInstallationContracts: (input) =>
    databaseStore().listInstallationContracts(input),
  getInstallationContract: (input) =>
    databaseStore().getInstallationContract(input),
  saveInstallationContractDraft: (input) =>
    databaseStore().saveInstallationContractDraft(input),
  executeInstallationContractCommand: (input) =>
    databaseStore().executeInstallationContractCommand(input),
  createServiceContractProposal: (input) =>
    databaseStore().createServiceContractProposal(input),
  listServiceContracts: (input) => databaseStore().listServiceContracts(input),
  listServiceRequests: (input) => databaseStore().listServiceRequests(input),
  listAssistedServiceRequestOptions: (input) =>
    databaseStore().listAssistedServiceRequestOptions(input),
  getServiceRequest: (input) => databaseStore().getServiceRequest(input),
  getServiceRequestAttachment: (input) =>
    databaseStore().getServiceRequestAttachment(input),
  deliverServiceRequestNotifications: (input) =>
    databaseStore().deliverServiceRequestNotifications(input),
  submitServiceRequest: (input) => databaseStore().submitServiceRequest(input),
  submitAssistedServiceRequest: (input) =>
    databaseStore().submitAssistedServiceRequest(input),
  addServiceRequestSupplement: (input) =>
    databaseStore().addServiceRequestSupplement(input),
  requestServiceRequestCancellation: (input) =>
    databaseStore().requestServiceRequestCancellation(input),
  getDispatchServiceRequest: (input) =>
    databaseStore().getDispatchServiceRequest(input),
  listDispatchTriageQueue: (input) =>
    databaseStore().listDispatchTriageQueue(input),
  getDispatchWorkOrderCandidates: (input) =>
    databaseStore().getDispatchWorkOrderCandidates(input),
  listDispatchWorkOrders: (input) =>
    databaseStore().listDispatchWorkOrders(input),
  getDispatchWorkOrderDetail: (input) =>
    databaseStore().getDispatchWorkOrderDetail(input),
  createDispatchInvitation: (input) =>
    databaseStore().createDispatchInvitation(input),
  withdrawDispatchInvitation: (input) =>
    databaseStore().withdrawDispatchInvitation(input),
  getEngineerDispatchInvitationWorkspace: (input) =>
    databaseStore().getEngineerDispatchInvitationWorkspace(input),
  getEngineerCurrentServiceVisitWorkspace: (input) =>
    databaseStore().getEngineerCurrentServiceVisitWorkspace(input),
  scheduleServiceVisit: (input) => databaseStore().scheduleServiceVisit(input),
  recordServiceVisitArrival: (input) =>
    databaseStore().recordServiceVisitArrival(input),
  recordServiceVisitDeparture: (input) =>
    databaseStore().recordServiceVisitDeparture(input),
  submitServiceVisitPhysicalIsolation: (input) =>
    databaseStore().submitServiceVisitPhysicalIsolation(input),
  submitServiceVisitDiagnosis: (input) =>
    databaseStore().submitServiceVisitDiagnosis(input),
  getWarrantyClassificationWorkspace: (input) =>
    databaseStore().getWarrantyClassificationWorkspace(input),
  decideWarrantyClassification: (input) =>
    databaseStore().decideWarrantyClassification(input),
  raiseWarrantyClassificationDispute: (input) =>
    databaseStore().raiseWarrantyClassificationDispute(input),
  reviewWarrantyClassification: (input) =>
    databaseStore().reviewWarrantyClassification(input),
  publishPaidRepairPlan: (input) =>
    databaseStore().publishPaidRepairPlan(input),
  decidePaidRepairPlan: (input) => databaseStore().decidePaidRepairPlan(input),
  proposeTemporaryRestoration: (input) =>
    databaseStore().proposeTemporaryRestoration(input),
  getServiceVisitPhysicalIsolationAttachment: (input) =>
    databaseStore().getServiceVisitPhysicalIsolationAttachment(input),
  requestWorkOrderTransfer: (input) =>
    databaseStore().requestWorkOrderTransfer(input),
  transferWorkOrder: (input) => databaseStore().transferWorkOrder(input),
  acceptDispatchInvitation: (input) =>
    databaseStore().acceptDispatchInvitation(input),
  rejectDispatchInvitation: (input) =>
    databaseStore().rejectDispatchInvitation(input),
  recordDispatchServiceRequestFirstResponse: (input) =>
    databaseStore().recordDispatchServiceRequestFirstResponse(input),
  decideDispatchServiceRequestTriage: (input) =>
    databaseStore().decideDispatchServiceRequestTriage(input),
  proposeServiceSlaPause: (input) =>
    databaseStore().proposeServiceSlaPause(input),
  decideServiceSlaPause: (input) =>
    databaseStore().decideServiceSlaPause(input),
  endServiceSlaPause: (input) => databaseStore().endServiceSlaPause(input),
  getSlaSupervision: (input) => databaseStore().getSlaSupervision(input),
  submitEngineerRemoteServiceRecord: (input) =>
    databaseStore().submitEngineerRemoteServiceRecord(input),
  listEngineerRemoteServiceRequests: (input) =>
    databaseStore().listEngineerRemoteServiceRequests(input),
  confirmCustomerRemoteResolution: (input) =>
    databaseStore().confirmCustomerRemoteResolution(input),
  decideTemporaryRestoration: (input) =>
    databaseStore().decideTemporaryRestoration(input),
  moveRemoteServiceRequestOnsite: (input) =>
    databaseStore().moveRemoteServiceRequestOnsite(input),
  executeServiceContractCommand: (input) =>
    databaseStore().executeServiceContractCommand(input),
  getInstallationProject: (input) =>
    databaseStore().getInstallationProject(input),
  listInstallationProjects: (input) =>
    databaseStore().listInstallationProjects(input),
  getInstallationProjectSchedulingOptions: (input) =>
    databaseStore().getInstallationProjectSchedulingOptions(input),
  executeInstallationProjectCommand: (input) =>
    databaseStore().executeInstallationProjectCommand(input),
  createInstallationChange: (input) =>
    databaseStore().createInstallationChange(input),
  listInstallationChanges: (input) =>
    databaseStore().listInstallationChanges(input),
  executeInstallationChangeCommand: (input) =>
    databaseStore().executeInstallationChangeCommand(input),
  createDataCorrection: (input) => databaseStore().createDataCorrection(input),
  listDataCorrections: (input) => databaseStore().listDataCorrections(input),
  executeDataCorrectionCommand: (input) =>
    databaseStore().executeDataCorrectionCommand(input),
  getSurveySchedulingOptions: (input) =>
    databaseStore().getSurveySchedulingOptions(input),
  scheduleSurveyTask: (input) => databaseStore().scheduleSurveyTask(input),
  getSurveyTaskDetail: (input) => databaseStore().getSurveyTaskDetail(input),
  saveSurveyDraft: (input) => databaseStore().saveSurveyDraft(input),
  submitSurveyVersion: (input) => databaseStore().submitSurveyVersion(input),
  uploadSurveyAttachment: (input) =>
    databaseStore().uploadSurveyAttachment(input),
  getSurveyAttachment: (input) => databaseStore().getSurveyAttachment(input),
  listSurveyAttachments: (input) =>
    databaseStore().listSurveyAttachments(input),
  removeSurveyAttachment: (input) =>
    databaseStore().removeSurveyAttachment(input),
  getObject: (input) => databaseStore().getObject(input),
  executeCommand: (input) => databaseStore().executeCommand(input),
  recordCommandDenial: (input) => databaseStore().recordCommandDenial(input),
  consumeWritePermit: (input) => databaseStore().consumeWritePermit(input),
};

const lazyCleanupStore: SandboxCleanupStore = {
  advanceDispatchInvitationExpirations: (input) =>
    cleanupDatabaseStore().advanceDispatchInvitationExpirations(input),
  advanceServiceSlaEvents: (input) =>
    cleanupDatabaseStore().advanceServiceSlaEvents!(input),
  advancePortalInvitationExpirations: (input) =>
    cleanupDatabaseStore().advancePortalInvitationExpirations(input),
  advanceInstallationContractExpirations: (input) =>
    cleanupDatabaseStore().advanceInstallationContractExpirations(input),
  advanceServiceContractExpirations: (input) =>
    cleanupDatabaseStore().advanceServiceContractExpirations(input),
  advancePaidRepairPlanExpirations: (input) =>
    cleanupDatabaseStore().advancePaidRepairPlanExpirations!(input),
  enqueueExpired: (input) => cleanupDatabaseStore().enqueueExpired(input),
  claim: (input) => cleanupDatabaseStore().claim(input),
  fail: (input) => cleanupDatabaseStore().fail(input),
  complete: (input) => cleanupDatabaseStore().complete(input),
};

const api = createSandboxApi({
  sandboxStore: lazyStore,
  sessionSecret: () => requiredEnvironment("SESSION_SECRET"),
  cleanup: {
    store: lazyCleanupStore,
    fileCleaner: noPrivateFilesCleaner,
  },
});

const routeHandler = handle(api);

export const GET = routeHandler;
export const POST = routeHandler;
