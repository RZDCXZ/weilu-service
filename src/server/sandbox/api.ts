import { Buffer } from "node:buffer";
import { createHash, randomBytes, randomUUID } from "node:crypto";

import { getCookie, setCookie } from "hono/cookie";
import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { z } from "zod";
import sharp from "sharp";

import { decideDemoCommand } from "@/src/server/authorization/command-policy";
import {
  runSandboxCleanupBatch,
  type PrivateFileCleaner,
  type SandboxCleanupStore,
} from "@/src/server/sandbox/cleanup";
import {
  createCsrfToken,
  createSessionToken,
  hashSessionToken,
  readSessionToken,
  sandboxIdForRequest,
  sandboxIdForReset,
  validateCsrfToken,
} from "@/src/server/security/session-token";
import { restorationPauseReasons } from "@/src/server/sla/service-level-agreement";
import {
  CommandIdempotencyMismatchError,
  CustomerAccessForbiddenError,
  CustomerAssociationInvalidError,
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
  IdentityRevisionMismatchError,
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
  IdempotencyPayloadMismatchError,
  JourneyRevisionMismatchError,
  JourneyStepInvalidError,
  LastPortalAdministratorError,
  LeadAccessForbiddenError,
  LeadIdempotencyMismatchError,
  LeadNotFoundError,
  LeadOwnerInvalidError,
  LeadTransitionInvalidError,
  ObjectVersionMismatchError,
  PortalAccessForbiddenError,
  PortalCustomerNotFoundError,
  PortalIdempotencyMismatchError,
  PortalInvitationExpiredError,
  PortalInvitationInvalidError,
  PortalInvitationNotFoundError,
  PortalInvitationUnavailableError,
  PortalMembershipNotFoundError,
  PortalMembershipUnavailableError,
  PortalUserAlreadyAssignedError,
  PrivateAttachmentQuotaError,
  RemoteServiceRecordStaleError,
  ResetIdempotencyMismatchError,
  SandboxNotFoundError,
  SandboxRequestRetiredError,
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
  SlaPauseInputInvalidError,
  SlaPauseNotFoundError,
  SlaPauseStateInvalidError,
  RetiredDeviceServiceRequestError,
  SurveyAccessForbiddenError,
  SurveyAttachmentIdempotencyMismatchError,
  SurveyAttachmentLockedError,
  SurveyAttachmentNotFoundError,
  SurveyEngineerIneligibleError,
  SurveyIdempotencyMismatchError,
  SurveyIncompleteError,
  SurveyNotFoundError,
  SurveyRevisionInvalidError,
  SurveyStateInvalidError,
  type PortalInvitation,
  type SandboxStore,
} from "@/src/server/sandbox/types";

export const DEMO_SESSION_COOKIE = "wl_demo_session";

const createSandboxBody = z
  .object({
    mode: z.enum(["full", "quick"]),
    requestId: z.uuid(),
  })
  .strict();

const resetSandboxBody = z
  .object({
    requestId: z.uuid(),
    confirmation: z.literal("RESET"),
  })
  .strict();

const journeyBody = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("dismiss"),
      revision: z.int().positive(),
    })
    .strict(),
  z
    .object({
      action: z.literal("resume"),
      revision: z.int().positive(),
    })
    .strict(),
  z
    .object({
      action: z.literal("select"),
      revision: z.int().positive(),
      stepIndex: z.int().min(0),
    })
    .strict(),
  z
    .object({
      action: z.literal("complete"),
      revision: z.int().positive(),
      stepIndex: z.int().min(0),
    })
    .strict(),
]);

const switchIdentityBody = z
  .object({
    identityKey: z.enum([
      "sales",
      "dispatch",
      "engineer",
      "warehouse",
      "supervisor",
      "customer_admin",
      "customer_operator",
      "reviewer",
    ]),
    identityRevision: z.int().positive(),
  })
  .strict();

const commandBody = z
  .object({
    expectedVersion: z.int().positive(),
    identityRevision: z.int().positive(),
    idempotencyKey: z.uuid(),
  })
  .strict();

const leadListQuery = z
  .object({
    owner: z
      .string()
      .regex(/^[a-z][a-z-]{1,63}$/)
      .optional(),
    stage: z
      .enum(["new", "contacted", "qualified", "converted", "lost"])
      .optional(),
    next: z.enum(["overdue", "today", "next7", "none"]).optional(),
  })
  .strict();

const createLeadBody = z
  .object({
    identityRevision: z.int().positive(),
    idempotencyKey: z.uuid(),
    organizationName: z.string().trim().min(2).max(80),
    contactName: z.string().trim().min(2).max(40),
    region: z.string().trim().min(2).max(80),
    installationNeed: z.string().trim().min(4).max(240),
    source: z.string().trim().min(2).max(40),
    ownerKey: z.string().regex(/^[a-z][a-z-]{1,63}$/),
    nextStep: z.string().trim().min(2).max(160),
    nextStepAt: z.iso.datetime({ offset: true }),
  })
  .strict();

const leadCommandKey = z.enum([
  "record-follow-up",
  "change-owner",
  "advance-stage",
  "mark-lost",
  "convert",
]);

const leadCommandCommon = {
  expectedVersion: z.int().positive(),
  identityRevision: z.int().positive(),
  idempotencyKey: z.uuid(),
};

const recordFollowUpBody = z
  .object({
    ...leadCommandCommon,
    occurredAt: z.iso.datetime({ offset: true }),
    communicationFact: z.string().trim().min(4).max(800),
    outcome: z.string().trim().min(2).max(400),
    nextStep: z.string().trim().min(2).max(160),
    nextStepAt: z.iso.datetime({ offset: true }),
  })
  .strict();

const changeLeadOwnerBody = z
  .object({
    ...leadCommandCommon,
    targetOwnerKey: z.string().regex(/^[a-z][a-z-]{1,63}$/),
    reason: z.string().trim().min(4).max(240),
  })
  .strict();

const advanceLeadStageBody = z
  .object({
    ...leadCommandCommon,
    targetStage: z.enum(["contacted", "qualified"]),
  })
  .strict();

const markLeadLostBody = z
  .object({
    ...leadCommandCommon,
    reason: z.string().trim().min(4).max(240),
  })
  .strict();

const conversionCustomer = z.discriminatedUnion("mode", [
  z
    .object({
      mode: z.literal("new"),
      customerType: z.enum(["business", "personal"]),
      displayName: z.string().trim().min(2).max(80),
      registrationNumber: z.string().trim().min(4).max(80).nullable(),
    })
    .strict()
    .superRefine((customer, context) => {
      if (
        (customer.customerType === "business" &&
          !customer.registrationNumber) ||
        (customer.customerType === "personal" &&
          customer.registrationNumber !== null)
      ) {
        context.addIssue({
          code: "custom",
          message: "经营客户需要登记号，个人客户不能填写经营登记号",
        });
      }
    }),
  z
    .object({
      mode: z.literal("existing"),
      customerKey: z.string().regex(/^[a-z0-9-]{3,80}$/),
    })
    .strict(),
]);

const conversionContact = z.discriminatedUnion("mode", [
  z
    .object({
      mode: z.literal("new"),
      displayName: z.string().trim().min(2).max(40),
      phone: z.string().trim().min(6).max(32),
      email: z.email().max(120).nullable(),
      title: z.string().trim().min(2).max(40).nullable(),
    })
    .strict(),
  z
    .object({
      mode: z.literal("existing"),
      contactId: z.uuid(),
    })
    .strict(),
]);

const conversionSite = z.discriminatedUnion("mode", [
  z
    .object({
      mode: z.literal("new"),
      name: z.string().trim().min(2).max(80),
      region: z.string().trim().min(2).max(80),
      address: z.string().trim().min(4).max(160),
    })
    .strict(),
  z
    .object({
      mode: z.literal("existing"),
      siteId: z.uuid(),
    })
    .strict(),
]);

const convertLeadBody = z
  .object({
    ...leadCommandCommon,
    customer: conversionCustomer,
    contact: conversionContact,
    site: conversionSite,
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.customer.mode === "new" &&
      (value.contact.mode !== "new" || value.site.mode !== "new")
    ) {
      context.addIssue({
        code: "custom",
        message: "新客户必须同时新建必要联系人和首个站点",
      });
    }
  });

const leadConversionOptionsQuery = z
  .object({
    customerName: z.string().trim().min(1).max(80).optional(),
    contactName: z.string().trim().min(1).max(40).optional(),
    siteName: z.string().trim().min(1).max(80).optional(),
  })
  .strict();

const customerListQuery = z
  .object({
    query: z.string().trim().min(1).max(80).optional(),
    type: z.enum(["business", "personal"]).optional(),
  })
  .strict();

const createPortalInvitationBody = z
  .object({
    identityRevision: z.int().positive(),
    idempotencyKey: z.uuid(),
    inviteeName: z.string().trim().min(2).max(40),
    inviteeEmail: z.email().max(120),
    reason: z.string().trim().min(4).max(240).optional(),
  })
  .strict();

const acceptPortalInvitationBody = z
  .object({
    sandboxId: z.uuid(),
    customerKey: z.string().regex(/^[a-z0-9-]{3,80}$/),
    token: z.string().min(40).max(200),
    idempotencyKey: z.uuid(),
  })
  .strict();

const portalVersionedCommandBody = z
  .object({
    identityRevision: z.int().positive(),
    expectedVersion: z.int().positive(),
    idempotencyKey: z.uuid(),
  })
  .strict();

const deactivatePortalMembershipBody = z
  .object({
    identityRevision: z.int().positive(),
    expectedVersion: z.int().positive(),
    idempotencyKey: z.uuid(),
    reason: z.string().trim().min(4).max(240),
  })
  .strict();

const scheduleSurveyBody = z
  .object({
    identityRevision: z.int().positive(),
    expectedVersion: z.int().positive(),
    idempotencyKey: z.uuid(),
    engineerKey: z.string().regex(/^[a-z][a-z-]{1,63}$/),
    startsAt: z.iso.datetime({ offset: true }),
    endsAt: z.iso.datetime({ offset: true }),
  })
  .strict();

const surveyChecklist = z
  .object({
    siteAuthorization: z.string().trim().max(800),
    propertyStatus: z.string().trim().max(800),
    powerSupplyStatus: z.string().trim().max(800),
    capacityAssessment: z.string().trim().max(800),
    protectionAssessment: z.string().trim().max(800),
    routeAssessment: z.string().trim().max(800),
    locationAssessment: z.string().trim().max(800),
    environmentAssessment: z.string().trim().max(800),
    fireRiskAssessment: z.string().trim().max(800),
  })
  .partial()
  .strict();

const saveSurveyDraftBody = z
  .object({
    identityRevision: z.int().positive(),
    draftSessionId: z.uuid(),
    checklist: surveyChecklist,
    result: z
      .enum(["installable", "remediation_required", "not_installable"])
      .nullable(),
    conclusion: z.string().max(1200),
  })
  .strict();

const submitSurveyVersionBody = z
  .object({
    identityRevision: z.int().positive(),
    expectedVersion: z.int().positive(),
    idempotencyKey: z.uuid(),
    draftSessionId: z.uuid(),
    revisionKind: z.enum(["initial", "reinspection", "correction"]),
    correctsVersionId: z.uuid().nullable(),
    correctionReason: z.string().trim().min(4).max(400).nullable(),
  })
  .strict();

const removeSurveyAttachmentBody = z
  .object({
    identityRevision: z.int().positive(),
    draftSessionId: z.uuid(),
  })
  .strict();

const installationContractItemBody = z
  .object({
    itemType: z.enum(["product", "installation_service", "extra_construction"]),
    productModel: z.string().trim().min(1).max(80).nullable(),
    description: z.string().trim().min(1).max(240),
    quantity: z.int().positive().max(1000),
    unitPriceMinor: z.int().nonnegative().max(100_000_000),
  })
  .strict();

const saveInstallationContractDraftBody = z
  .object({
    identityRevision: z.int().positive(),
    expectedVersion: z.int().positive(),
    surveyVersionId: z.uuid(),
    items: z.array(installationContractItemBody).min(1).max(40),
  })
  .strict();

const installationContractCommandBody = z
  .object({
    identityRevision: z.int().positive(),
    expectedVersion: z.int().positive(),
    idempotencyKey: z.uuid(),
  })
  .strict();

const installationContractCommandKey = z.enum([
  "save-draft",
  "withdraw",
  "create-version",
  "send",
  "reject",
  "confirm",
]);

const createServiceContractProposalBody = z
  .object({
    identityRevision: z.int().positive(),
    idempotencyKey: z.uuid(),
    customerKey: z.string().regex(/^[a-z0-9-]{3,80}$/),
    siteId: z.uuid(),
    deviceIds: z.array(z.uuid()).min(1).max(100),
    serviceLevel: z.literal("priority"),
    startsAt: z.iso.datetime({ offset: true }),
    endsAt: z.iso.datetime({ offset: true }),
    renewsContractId: z.uuid().nullable(),
  })
  .strict()
  .refine((value) => Date.parse(value.endsAt) > Date.parse(value.startsAt), {
    message: "服务合同结束时间必须晚于开始时间",
    path: ["endsAt"],
  });

const serviceContractCommandBody = z
  .object({
    identityRevision: z.int().positive(),
    expectedVersion: z.int().positive(),
    idempotencyKey: z.uuid(),
  })
  .strict();

const serviceRequestSymptom = z.enum([
  "burning_smell",
  "smoke",
  "abnormal_heat",
  "charging_stopped",
  "power_loss",
  "intermittent_charging",
  "unusual_noise",
  "visible_damage",
  "connector_problem",
  "other",
]);

const serviceRequestInputFields = {
  identityRevision: z.int().positive(),
  idempotencyKey: z.uuid(),
  symptoms: z.array(serviceRequestSymptom).min(1).max(10),
  description: z.string().trim().max(1200),
  attachments: z
    .array(
      z
        .object({
          name: z.string().trim().min(1).max(120),
          mediaType: z.enum(["image/jpeg", "image/png", "image/webp"]),
          sizeBytes: z
            .int()
            .positive()
            .max(5 * 1024 * 1024),
          contentBase64: z
            .string()
            .min(1)
            .max(7 * 1024 * 1024)
            .regex(/^[A-Za-z0-9+/]+={0,2}$/),
        })
        .strict(),
    )
    .max(3),
};

const submitServiceRequestBody = z
  .object({ ...serviceRequestInputFields, deviceId: z.uuid() })
  .strict()
  .superRefine((value, context) => {
    if (new Set(value.symptoms).size !== value.symptoms.length) {
      context.addIssue({
        code: "custom",
        path: ["symptoms"],
        message: "症状不能重复选择",
      });
    }
  });

const supplementServiceRequestBody = z
  .object({
    ...serviceRequestInputFields,
    expectedVersion: z.int().positive(),
  })
  .strict();

const cancelServiceRequestBody = z
  .object({
    identityRevision: z.int().positive(),
    idempotencyKey: z.uuid(),
    expectedVersion: z.int().positive(),
    reason: z.string().trim().min(5).max(600),
  })
  .strict();

const assistedServiceRequestBody = z
  .object({
    ...serviceRequestInputFields,
    expectedVersion: z.int().nonnegative(),
    deviceId: z.uuid(),
    reportContactId: z.uuid(),
    sourceChannel: z.enum(["simulated_phone", "simulated_email", "in_person"]),
  })
  .strict();

const dispatchFirstResponseBody = z
  .object({
    identityRevision: z.int().positive(),
    idempotencyKey: z.uuid(),
    expectedVersion: z.int().positive(),
    channel: z.enum(["simulated_phone", "portal_follow_up", "in_person"]),
    summary: z.string().trim().min(5).max(600),
  })
  .strict();

const dispatchTriageBody = z
  .object({
    identityRevision: z.int().positive(),
    idempotencyKey: z.uuid(),
    expectedVersion: z.int().positive(),
    severity: z.enum([
      "safety_hazard",
      "unavailable",
      "degraded",
      "consultation",
    ]),
    priority: z.enum(["emergency", "high", "normal", "low"]),
    severityOverrideReason: z.string().trim().min(5).max(600).nullable(),
    priorityOverrideReason: z.string().trim().min(5).max(600).nullable(),
    decision: z.discriminatedUnion("kind", [
      z
        .object({
          kind: z.literal("reject"),
          reasonCode: z.string().trim().min(1).max(80),
          reasonDetail: z.string().trim().min(5).max(600),
        })
        .strict(),
      z.object({ kind: z.literal("remote") }).strict(),
      z.object({ kind: z.literal("onsite") }).strict(),
    ]),
  })
  .strict();

const dispatchInvitationCreateBody = z
  .object({
    identityRevision: z.int().positive(),
    idempotencyKey: z.uuid(),
    expectedVersion: z.int().positive(),
    candidateId: z.uuid(),
  })
  .strict();

const dispatchInvitationCommandBody = z
  .object({
    identityRevision: z.int().positive(),
    idempotencyKey: z.uuid(),
    expectedVersion: z.int().positive(),
  })
  .strict();

const dispatchInvitationRejectBody = dispatchInvitationCommandBody.extend({
  reason: z.string().trim().min(5).max(600),
});

const serviceVisitScheduleBody = z
  .object({
    identityRevision: z.int().positive(),
    idempotencyKey: z.uuid(),
    expectedVersion: z.int().positive(),
    startsAt: z.iso.datetime({ offset: true }),
    endsAt: z.iso.datetime({ offset: true }),
    customerWindowStartsAt: z.iso.datetime({ offset: true }),
    customerWindowEndsAt: z.iso.datetime({ offset: true }),
    purpose: z.string().trim().min(5).max(600),
  })
  .strict();

const serviceVisitCommandBody = z
  .object({
    identityRevision: z.int().positive(),
    idempotencyKey: z.uuid(),
    expectedVersion: z.int().positive(),
  })
  .strict();

const physicalIsolationAttachmentBody = z
  .object({
    name: z.string().trim().min(1).max(180),
    mediaType: z.enum([
      "image/jpeg",
      "image/png",
      "image/webp",
      "application/pdf",
    ]),
    sizeBytes: z
      .int()
      .positive()
      .max(10 * 1024 * 1024),
    contentBase64: z
      .string()
      .min(4)
      .max(15 * 1024 * 1024),
  })
  .strict();

const physicalIsolationBody = serviceVisitCommandBody
  .extend({
    checklist: z
      .object({
        siteSafetyConfirmed: z.literal(true),
        inputPowerDisconnected: z.literal(true),
        lockedAndTagged: z.literal(true),
        isolationVerified: z.literal(true),
      })
      .strict(),
    method: z.enum(["upstream_breaker_loto", "local_isolator_loto"]),
    methodDetail: z.string().trim().min(5).max(600),
    attachments: z.array(physicalIsolationAttachmentBody).min(1).max(5),
    correctionOfRecordId: z.uuid().nullable(),
    correctionReason: z.string().trim().min(5).max(600).nullable(),
  })
  .strict();

const serviceVisitDiagnosisBody = serviceVisitCommandBody
  .extend({
    conclusion: z.enum(["confirmed_fault", "not_reproduced"]),
    diagnosisSummary: z.string().trim().min(8).max(1200),
    faultCause: z
      .enum([
        "manufacturing_defect",
        "installation_defect",
        "external_cause",
        "improper_use",
        "normal_wear",
      ])
      .nullable(),
    inspectionSteps: z
      .object({
        safetyIsolation: z.literal(true),
        protectiveEarth: z.literal(true),
        insulationResistance: z.literal(true),
        chargingFunction: z.literal(true),
      })
      .strict(),
    evidence: z.string().trim().min(8).max(1200),
    customerVisibility: z.enum(["customer_visible", "internal"]),
  })
  .strict()
  .superRefine((value, context) => {
    if (
      (value.conclusion === "confirmed_fault" && value.faultCause === null) ||
      (value.conclusion === "not_reproduced" && value.faultCause !== null)
    ) {
      context.addIssue({
        code: "custom",
        message: "诊断结论与故障原因必须保持一致",
        path: ["faultCause"],
      });
    }
  });

const warrantyClassificationDecisionBody = z
  .object({
    identityRevision: z.int().positive(),
    idempotencyKey: z.uuid(),
    diagnosisId: z.uuid(),
    expectedDiagnosisVersion: z.int().positive(),
    classification: z.enum([
      "device_warranty",
      "installation_warranty",
      "customer_paid",
    ]),
    rationale: z.string().trim().min(8).max(1200),
  })
  .strict();

const warrantyClassificationDisputeBody = z
  .object({
    identityRevision: z.int().positive(),
    idempotencyKey: z.uuid(),
    originalDecisionId: z.uuid(),
    expectedOriginalDecisionVersion: z.int().positive(),
    reason: z.string().trim().min(8).max(1200),
    evidence: z.string().trim().min(8).max(1200),
  })
  .strict();

const warrantyClassificationReviewBody = z
  .object({
    identityRevision: z.int().positive(),
    idempotencyKey: z.uuid(),
    originalDecisionId: z.uuid(),
    expectedOriginalDecisionVersion: z.int().positive(),
    disputeId: z.uuid(),
    expectedDisputeVersion: z.int().positive(),
    classification: z.enum([
      "device_warranty",
      "installation_warranty",
      "customer_paid",
    ]),
    rationale: z.string().trim().min(8).max(1200),
  })
  .strict();

const paidRepairPartBody = z
  .object({
    sku: z.string().trim().min(1).max(80),
    name: z.string().trim().min(1).max(120),
    quantity: z.int().positive().max(1000),
    unitPriceCnyFen: z.int().positive().max(100_000_000),
  })
  .strict();

const publishPaidRepairPlanBody = z
  .object({
    identityRevision: z.int().positive(),
    idempotencyKey: z.uuid(),
    originalDecisionId: z.uuid(),
    expectedOriginalDecisionVersion: z.int().positive(),
    repairScope: z.string().trim().min(8).max(1200),
    parts: z.array(paidRepairPartBody).min(1).max(50),
    serviceLaborMinutes: z.int().positive().max(100_000),
    quotedPriceCnyFen: z.int().positive().max(100_000_000),
  })
  .strict();

const decidePaidRepairPlanBody = z
  .object({
    identityRevision: z.int().positive(),
    idempotencyKey: z.uuid(),
    expectedPlanVersion: z.int().positive(),
    decision: z.enum(["authorize", "decline"]),
  })
  .strict();

const temporaryRestorationProposalBody = serviceVisitCommandBody
  .extend({
    availableDeviceIds: z.array(z.uuid()).length(3),
    excludedDeviceId: z.uuid(),
    safetyBoundary: z.string().trim().min(8).max(600),
    effectiveScope: z.string().trim().min(8).max(600),
    evidence: z.string().trim().min(8).max(1200),
  })
  .strict();

const temporaryRestorationDecisionBody = z
  .object({
    identityRevision: z.int().positive(),
    idempotencyKey: z.uuid(),
    expectedVersion: z.int().positive(),
    proposalId: z.uuid().nullable().optional(),
    decision: z.enum(["accept", "reject"]),
    rejectionReason: z.string().trim().min(5).max(600).nullable().optional(),
  })
  .strict();

const serviceVisitTransferRequestBody = serviceVisitCommandBody.extend({
  reason: z.string().trim().min(5).max(600),
});

const serviceSlaPauseReason = z.enum(restorationPauseReasons);

const proposeServiceSlaPauseBody = z
  .object({
    identityRevision: z.int().positive(),
    idempotencyKey: z.uuid(),
    expectedCycleNumber: z.int().positive(),
    reasonCode: serviceSlaPauseReason,
    evidence: z.string().trim().min(8).max(1200),
    startsAt: z.iso.datetime({ offset: true }),
  })
  .strict();

const decideServiceSlaPauseBody = z
  .object({
    identityRevision: z.int().positive(),
    idempotencyKey: z.uuid(),
    expectedVersion: z.int().positive(),
    rejectionReason: z.string().trim().min(5).max(600).nullable().optional(),
  })
  .strict();

const endServiceSlaPauseBody = z
  .object({
    identityRevision: z.int().positive(),
    idempotencyKey: z.uuid(),
    expectedVersion: z.int().positive(),
  })
  .strict();

const engineerRemoteServiceRecordBody = z
  .object({
    identityRevision: z.int().positive(),
    idempotencyKey: z.uuid(),
    expectedVersion: z.int().positive(),
    customerSymptoms: z.string().trim().min(5).max(1200),
    guidanceSteps: z
      .array(
        z
          .object({
            instruction: z.string().trim().min(5).max(600),
            visibility: z.enum(["customer_visible", "internal"]),
          })
          .strict(),
      )
      .min(1)
      .max(12)
      .refine(
        (steps) => steps.some((step) => step.visibility === "customer_visible"),
        "至少一个指导步骤必须对客户可见",
      ),
    customerFeedback: z.string().trim().min(5).max(1200),
    durationMinutes: z.int().min(1).max(480),
    correctionOfRecordId: z.uuid().nullable(),
    correctionReason: z.string().trim().min(5).max(600).nullable(),
  })
  .strict();

const customerRemoteResolutionConfirmationBody = z
  .object({
    identityRevision: z.int().positive(),
    idempotencyKey: z.uuid(),
    expectedVersion: z.int().positive(),
    remoteRecordId: z.uuid(),
    expectedRecordVersion: z.int().positive(),
  })
  .strict();

const dispatchRemoteOnsiteFallbackBody = z
  .object({
    identityRevision: z.int().positive(),
    idempotencyKey: z.uuid(),
    expectedVersion: z.int().positive(),
    reason: z.string().trim().min(5).max(600),
  })
  .strict();

const proposeServiceContractTerminationBody = z
  .object({
    identityRevision: z.int().positive(),
    expectedVersion: z.int().positive(),
    idempotencyKey: z.uuid(),
    effectiveMode: z.enum(["upon_approval", "scheduled"]).default("scheduled"),
    effectiveAt: z.iso.datetime({ offset: true }).optional(),
    reason: z.string().trim().min(4).max(800),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.effectiveMode === "scheduled" && !value.effectiveAt) {
      context.addIssue({
        code: "custom",
        path: ["effectiveAt"],
        message: "预约终止需要生效时点",
      });
    }
  });

const installationProjectCommandKey = z.enum([
  "schedule",
  "start",
  "register-device",
  "submit-device-test",
  "submit-project-checks",
  "submit-for-acceptance",
  "accept",
  "reject",
  "suspend",
  "resume",
  "cancel",
  "record-disposition",
]);

const createInstallationChangeBody = z
  .object({
    identityRevision: z.int().positive(),
    projectId: z.uuid(),
    expectedProjectVersion: z.int().positive(),
    idempotencyKey: z.uuid(),
    proposedModel: z.string().trim().min(1).max(80),
    proposedQuantity: z.int().positive().max(1000),
    proposedLocation: z.string().trim().min(2).max(240),
    reason: z.string().trim().min(4).max(800),
  })
  .strict();

const installationChangeCommandBody = z
  .object({
    identityRevision: z.int().positive(),
    expectedVersion: z.int().positive(),
    idempotencyKey: z.uuid(),
  })
  .strict();

const installationChangeRejectionBody = z
  .object({
    identityRevision: z.int().positive(),
    expectedVersion: z.int().positive(),
    idempotencyKey: z.uuid(),
    reason: z.string().trim().min(4).max(800),
  })
  .strict();

const installationChangeSurveyBody = z
  .object({
    identityRevision: z.int().positive(),
    expectedVersion: z.int().positive(),
    idempotencyKey: z.uuid(),
    surveyVersionId: z.uuid(),
  })
  .strict();

const installationChangeCommandKey = z.enum([
  "customer-confirm",
  "customer-reject",
  "supervisor-approve",
  "supervisor-reject",
  "link-survey",
]);

const createDataCorrectionBody = z
  .object({
    identityRevision: z.int().positive(),
    targetType: z.enum(["customer_name", "site_address"]),
    customerKey: z.string().regex(/^[a-z0-9-]{3,80}$/),
    siteId: z.uuid().nullable(),
    expectedProjectionVersion: z.int().positive(),
    idempotencyKey: z.uuid(),
    newValue: z.string().trim().min(2).max(240),
    reason: z.string().trim().min(4).max(800),
  })
  .strict();

const dataCorrectionCommandBody = z
  .object({
    identityRevision: z.int().positive(),
    expectedVersion: z.int().positive(),
    idempotencyKey: z.uuid(),
  })
  .strict();

const dataCorrectionRejectionBody = z
  .object({
    identityRevision: z.int().positive(),
    expectedVersion: z.int().positive(),
    idempotencyKey: z.uuid(),
    reason: z.string().trim().min(4).max(800),
  })
  .strict();

const dataCorrectionCommandKey = z.enum(["approve", "reject"]);

const installationProjectCommandBase = {
  identityRevision: z.int().positive(),
  expectedVersion: z.int().positive(),
  idempotencyKey: z.uuid(),
};

const startInstallationProjectBody = z
  .object(installationProjectCommandBase)
  .strict();

const rejectInstallationAcceptanceBody = z
  .object({
    ...installationProjectCommandBase,
    reasonCode: z.enum([
      "delivery_deviation",
      "cosmetic_damage",
      "site_not_restored",
      "material_missing",
    ]),
    reasonDetail: z.string().trim().min(4).max(800),
  })
  .strict();

const registerInstallationDeviceBody = z
  .object({
    ...installationProjectCommandBase,
    productModel: z.string().trim().min(1).max(80),
    serialNumber: z.string().trim().min(4).max(120),
    location: z.string().trim().min(2).max(240),
    nameplateReference: z.string().trim().min(2).max(240),
  })
  .strict();

const installationDeviceChecks = z
  .object({
    nameplate: z.enum(["passed", "failed"]),
    wiring: z.enum(["passed", "failed"]),
    protection: z.enum(["passed", "failed"]),
    grounding: z.enum(["passed", "failed"]),
    powerOnSelfTest: z.enum(["passed", "failed"]),
    chargingStart: z.enum(["passed", "failed"]),
    chargingStop: z.enum(["passed", "failed"]),
    abnormalStop: z.enum(["passed", "failed"]),
    accessControl: z.enum(["passed", "failed"]),
  })
  .strict();

const submitInstallationDeviceTestBody = z
  .object({
    ...installationProjectCommandBase,
    deviceId: z.uuid(),
    checks: installationDeviceChecks,
    notes: z.string().trim().max(1200),
    correctsVersionId: z.uuid().nullable(),
    correctionReason: z.string().trim().min(4).max(400).nullable(),
  })
  .strict();

const submitInstallationProjectChecksBody = z
  .object({
    ...installationProjectCommandBase,
    checks: z
      .object({
        siteRestoration: z.enum(["passed", "failed"]),
        labels: z.enum(["passed", "failed"]),
        userInstructions: z.enum(["passed", "failed"]),
      })
      .strict(),
    notes: z.string().trim().max(1200),
    correctsVersionId: z.uuid().nullable(),
    correctionReason: z.string().trim().min(4).max(400).nullable(),
  })
  .strict();

const cancelInstallationProjectBody = z
  .object({
    ...installationProjectCommandBase,
    reason: z.string().trim().min(4).max(400),
  })
  .strict();

const suspendInstallationProjectBody = z
  .object({
    ...installationProjectCommandBase,
    reason: z.string().trim().min(4).max(400),
  })
  .strict();

const recordInstallationDeviceDispositionBody = z
  .object({
    ...installationProjectCommandBase,
    deviceId: z.uuid(),
    disposition: z.string().trim().min(4).max(800),
  })
  .strict();

const SURVEY_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
const SURVEY_ATTACHMENT_QUOTA_BYTES = 25 * 1024 * 1024;
const SURVEY_ATTACHMENT_QUOTA_FILES = 20;
const PRIVATE_EVIDENCE_QUOTA_BYTES = 25 * 1024 * 1024;
const PRIVATE_EVIDENCE_QUOTA_FILES = 20;

type SurveyAttachmentKind = {
  contentType: "image/jpeg" | "image/png" | "image/webp" | "application/pdf";
  extensions: readonly string[];
};

function detectSurveyAttachment(
  bytes: Uint8Array,
): SurveyAttachmentKind | null {
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return { contentType: "image/jpeg", extensions: ["jpg", "jpeg"] };
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { contentType: "image/png", extensions: ["png"] };
  }
  if (
    bytes.length >= 12 &&
    Buffer.from(bytes.subarray(0, 4)).toString("ascii") === "RIFF" &&
    Buffer.from(bytes.subarray(8, 12)).toString("ascii") === "WEBP"
  ) {
    return { contentType: "image/webp", extensions: ["webp"] };
  }
  if (
    bytes.length >= 5 &&
    Buffer.from(bytes.subarray(0, 5)).toString("ascii") === "%PDF-"
  ) {
    return { contentType: "application/pdf", extensions: ["pdf"] };
  }
  return null;
}

async function sanitizeSurveyAttachment(
  bytes: Uint8Array,
  kind: SurveyAttachmentKind,
) {
  if (kind.contentType === "application/pdf") {
    return {
      bytes: Buffer.from(bytes),
      sanitized: false,
      metadataRemoved: false,
    };
  }
  const pipeline = sharp(bytes, { failOn: "error" }).rotate();
  const sanitized =
    kind.contentType === "image/jpeg"
      ? await pipeline.jpeg({ quality: 90 }).toBuffer()
      : kind.contentType === "image/png"
        ? await pipeline.png().toBuffer()
        : await pipeline.webp({ quality: 90 }).toBuffer();
  return { bytes: sanitized, sanitized: true, metadataRemoved: true };
}

async function processServiceRequestAttachments(
  attachments: z.infer<typeof submitServiceRequestBody>["attachments"],
): Promise<
  | {
      ok: true;
      attachments: Parameters<
        SandboxStore["submitServiceRequest"]
      >[0]["attachments"];
    }
  | {
      ok: false;
      status: 413 | 422;
      error: "attachment_signature_mismatch" | "attachment_too_large";
      message: string;
    }
> {
  const processedAttachments: Parameters<
    SandboxStore["submitServiceRequest"]
  >[0]["attachments"] = [];
  for (const attachment of attachments) {
    const originalBytes = Buffer.from(attachment.contentBase64, "base64");
    const kind = detectSurveyAttachment(originalBytes);
    const extension = attachment.name.split(".").at(-1)?.toLowerCase();
    if (
      originalBytes.byteLength !== attachment.sizeBytes ||
      !kind ||
      kind.contentType !== attachment.mediaType ||
      !extension ||
      !kind.extensions.includes(extension)
    ) {
      return {
        ok: false,
        status: 422,
        error: "attachment_signature_mismatch",
        message: "附件扩展名、声明类型与真实内容签名必须一致",
      };
    }
    let processed: Awaited<ReturnType<typeof sanitizeSurveyAttachment>>;
    try {
      processed = await sanitizeSurveyAttachment(originalBytes, kind);
    } catch {
      return {
        ok: false,
        status: 422,
        error: "attachment_signature_mismatch",
        message: "图片内容无法安全解码与重新编码",
      };
    }
    if (processed.bytes.byteLength > 5 * 1024 * 1024) {
      return {
        ok: false,
        status: 413,
        error: "attachment_too_large",
        message: "单张照片不能超过 5 MB",
      };
    }
    processedAttachments.push({
      name: attachment.name,
      mediaType: attachment.mediaType,
      sizeBytes: processed.bytes.byteLength,
      contentBase64: processed.bytes.toString("base64"),
      sha256: createHash("sha256").update(processed.bytes).digest("hex"),
      sanitized: processed.sanitized,
      metadataRemoved: processed.metadataRemoved,
    });
  }
  return { ok: true, attachments: processedAttachments };
}

async function processPhysicalIsolationAttachments(
  attachments: z.infer<typeof physicalIsolationBody>["attachments"],
): Promise<
  | {
      ok: true;
      attachments: Parameters<
        SandboxStore["submitServiceVisitPhysicalIsolation"]
      >[0]["attachments"];
    }
  | {
      ok: false;
      status: 413 | 422;
      error: "attachment_signature_mismatch" | "attachment_too_large";
      message: string;
    }
> {
  const processedAttachments: Parameters<
    SandboxStore["submitServiceVisitPhysicalIsolation"]
  >[0]["attachments"] = [];
  for (const attachment of attachments) {
    const originalBytes = Buffer.from(attachment.contentBase64, "base64");
    const kind = detectSurveyAttachment(originalBytes);
    const extension = attachment.name.split(".").at(-1)?.toLowerCase();
    if (
      originalBytes.byteLength !== attachment.sizeBytes ||
      !kind ||
      kind.contentType !== attachment.mediaType ||
      !extension ||
      !kind.extensions.includes(extension)
    ) {
      return {
        ok: false,
        status: 422,
        error: "attachment_signature_mismatch",
        message: "隔离证据的扩展名、声明类型与真实内容签名必须一致",
      };
    }
    let processed: Awaited<ReturnType<typeof sanitizeSurveyAttachment>>;
    try {
      processed = await sanitizeSurveyAttachment(originalBytes, kind);
    } catch {
      return {
        ok: false,
        status: 422,
        error: "attachment_signature_mismatch",
        message: "隔离证据图片无法安全解码与重新编码",
      };
    }
    if (processed.bytes.byteLength > 10 * 1024 * 1024) {
      return {
        ok: false,
        status: 413,
        error: "attachment_too_large",
        message: "单个隔离证据不能超过 10 MB",
      };
    }
    processedAttachments.push({
      fileName: attachment.name,
      contentType: attachment.mediaType,
      sizeBytes: processed.bytes.byteLength,
      fileBase64: processed.bytes.toString("base64"),
      sha256: createHash("sha256").update(processed.bytes).digest("hex"),
      sanitized: processed.sanitized,
      metadataRemoved: processed.metadataRemoved,
    });
  }
  return { ok: true, attachments: processedAttachments };
}

const leadCommandBodies = {
  "record-follow-up": recordFollowUpBody,
  "change-owner": changeLeadOwnerBody,
  "advance-stage": advanceLeadStageBody,
  "mark-lost": markLeadLostBody,
  convert: convertLeadBody,
} satisfies Record<z.infer<typeof leadCommandKey>, z.ZodType>;

type SandboxApiOptions = {
  sandboxStore: SandboxStore;
  sessionSecret: string | (() => string);
  secureCookies?: boolean;
  now?: () => Date;
  writeRateLimit?: {
    maxRequests: number;
    windowMs: number;
  };
  portalInvitationRateLimit?: {
    maxRequests: number;
    windowMs: number;
  };
  deliverPortalInvitation?: (input: {
    invitation: PortalInvitation;
    token: string;
  }) => void | Promise<void>;
  cleanup?: {
    store: SandboxCleanupStore;
    fileCleaner: PrivateFileCleaner;
    now?: () => Date;
  };
};

function resolveSessionSecret(value: SandboxApiOptions["sessionSecret"]) {
  const secret = typeof value === "function" ? value() : value;
  if (secret.length < 32) throw new Error("SESSION_SECRET 至少需要 32 个字符");
  return secret;
}

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;

  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",", 1)[0]
    ?.trim();
  const forwardedProtocol = request.headers
    .get("x-forwarded-proto")
    ?.split(",", 1)[0]
    ?.trim();
  const requestUrl = new URL(request.url);
  const host = forwardedHost || request.headers.get("host") || requestUrl.host;
  const protocol = forwardedProtocol || requestUrl.protocol.replace(/:$/, "");

  try {
    return new URL(origin).origin === new URL(`${protocol}://${host}`).origin;
  } catch {
    return false;
  }
}

function publicSnapshot(
  snapshot: Awaited<ReturnType<SandboxStore["provision"]>>,
  csrfToken: string,
) {
  return {
    ...snapshot,
    sandboxPath: `/sandbox/${snapshot.sandboxId}`,
    csrfToken,
  };
}

type LeadJsonWriteContext = {
  sandboxId: string;
  sessionTokenHash: string;
  json: unknown;
};

function jsonError(
  status: number,
  error: string,
  message: string,
  extra?: Record<string, unknown>,
  headers?: HeadersInit,
) {
  return Response.json({ error, message, ...extra }, { status, headers });
}

function createPortalInvitationToken() {
  return randomBytes(32).toString("base64url");
}

function hashPortalInvitationToken(token: string) {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

async function prepareLeadJsonWrite(
  request: Request,
  sessionToken: string | undefined,
  sessionSecret: string,
  messages: { crossOrigin: string; csrf: string },
): Promise<LeadJsonWriteContext | Response> {
  if (!sameOrigin(request)) {
    return jsonError(403, "cross_origin_request", messages.crossOrigin);
  }

  const sandboxId = sessionToken
    ? readSessionToken(sessionToken, sessionSecret)
    : null;
  if (!sessionToken || !sandboxId) {
    return jsonError(404, "sandbox_not_found", "演示沙箱不存在或已失效");
  }
  if (
    !validateCsrfToken(
      request.headers.get("x-weilu-csrf-token") ?? undefined,
      sessionToken,
      sessionSecret,
    )
  ) {
    return jsonError(403, "csrf_validation_failed", messages.csrf);
  }
  if (
    !request.headers
      .get("content-type")
      ?.toLowerCase()
      .startsWith("application/json")
  ) {
    return jsonError(415, "unsupported_media_type", "请求体必须为 JSON");
  }

  try {
    return {
      sandboxId,
      sessionTokenHash: hashSessionToken(sessionToken),
      json: await request.json(),
    };
  } catch {
    return jsonError(400, "invalid_json", "请求体不是有效 JSON");
  }
}

async function applyLeadWriteRateLimit(
  store: SandboxStore,
  context: Pick<LeadJsonWriteContext, "sandboxId" | "sessionTokenHash">,
  writeRateLimit: { maxRequests: number; windowMs: number },
) {
  const permit = await store.consumeWritePermit({
    ...context,
    ...writeRateLimit,
  });
  if (permit.allowed) return undefined;

  const correlationId = randomUUID();
  return jsonError(
    429,
    "write_rate_limited",
    `请求过于频繁，请在 ${permit.retryAfterSeconds} 秒后重试`,
    {
      retryAfterSeconds: permit.retryAfterSeconds,
      correlationId,
    },
    { "Retry-After": String(permit.retryAfterSeconds) },
  );
}

function leadWriteDomainError(error: unknown) {
  if (error instanceof IdentityRevisionMismatchError) {
    return jsonError(409, "identity_changed", error.message);
  }
  if (error instanceof ObjectVersionMismatchError) {
    return jsonError(409, "version_conflict", error.message);
  }
  if (error instanceof LeadTransitionInvalidError) {
    return jsonError(409, "invalid_transition", error.message);
  }
  if (error instanceof LeadIdempotencyMismatchError) {
    return jsonError(409, "idempotency_payload_mismatch", error.message);
  }
  if (error instanceof LeadOwnerInvalidError) {
    return jsonError(422, "invalid_request", error.message);
  }
  if (error instanceof CustomerAssociationInvalidError) {
    return jsonError(422, "invalid_association", error.message);
  }
  if (error instanceof CustomerAccessForbiddenError) {
    return jsonError(403, "action_forbidden", error.message);
  }
  if (error instanceof LeadAccessForbiddenError) {
    return jsonError(403, "action_forbidden", error.message);
  }
  if (error instanceof LeadNotFoundError) {
    return jsonError(404, "lead_not_found", error.message);
  }
  if (error instanceof SandboxNotFoundError) {
    return jsonError(404, "sandbox_not_found", error.message);
  }
  return undefined;
}

function surveyDomainError(error: unknown) {
  if (error instanceof IdentityRevisionMismatchError) {
    return jsonError(409, "identity_changed", error.message);
  }
  if (error instanceof ObjectVersionMismatchError) {
    return jsonError(409, "version_conflict", error.message);
  }
  if (error instanceof SurveyEngineerIneligibleError) {
    return jsonError(422, "engineer_ineligible", error.message, {
      reasons: error.reasons,
    });
  }
  if (error instanceof SurveyStateInvalidError) {
    return jsonError(409, "invalid_transition", error.message);
  }
  if (error instanceof SurveyIncompleteError) {
    return jsonError(422, "survey_incomplete", error.message, {
      missingFields: error.missingFields,
    });
  }
  if (error instanceof SurveyRevisionInvalidError) {
    return jsonError(422, "invalid_revision", error.message);
  }
  if (error instanceof PrivateAttachmentQuotaError) {
    return jsonError(413, "attachment_quota_exceeded", error.message, {
      quota: {
        files: SURVEY_ATTACHMENT_QUOTA_FILES,
        bytes: SURVEY_ATTACHMENT_QUOTA_BYTES,
      },
    });
  }
  if (error instanceof SurveyAttachmentIdempotencyMismatchError) {
    return jsonError(409, "idempotency_payload_mismatch", error.message);
  }
  if (error instanceof SurveyAttachmentLockedError) {
    return jsonError(409, "attachment_locked", error.message);
  }
  if (error instanceof SurveyAttachmentNotFoundError) {
    return jsonError(404, "attachment_not_found", error.message);
  }
  if (error instanceof SurveyIdempotencyMismatchError) {
    return jsonError(409, "idempotency_payload_mismatch", error.message);
  }
  if (error instanceof SurveyAccessForbiddenError) {
    return jsonError(403, "action_forbidden", error.message);
  }
  if (error instanceof SurveyNotFoundError) {
    return jsonError(404, "survey_not_found", error.message);
  }
  if (error instanceof SandboxNotFoundError) {
    return jsonError(404, "sandbox_not_found", error.message);
  }
  return undefined;
}

function installationContractDomainError(error: unknown) {
  if (error instanceof IdentityRevisionMismatchError) {
    return jsonError(409, "identity_changed", error.message);
  }
  if (error instanceof ObjectVersionMismatchError) {
    return jsonError(409, "version_conflict", error.message);
  }
  if (error instanceof InstallationContractIdempotencyMismatchError) {
    return jsonError(409, "idempotency_payload_mismatch", error.message);
  }
  if (error instanceof InstallationContractStateInvalidError) {
    return jsonError(409, "invalid_transition", error.message);
  }
  if (error instanceof InstallationContractSurveyInvalidError) {
    return jsonError(422, "invalid_survey_reference", error.message);
  }
  if (error instanceof InstallationContractItemsInvalidError) {
    return jsonError(422, "invalid_contract_items", error.message);
  }
  if (error instanceof InstallationContractAccessForbiddenError) {
    return jsonError(403, "action_forbidden", error.message);
  }
  if (error instanceof InstallationContractNotFoundError) {
    return jsonError(404, "installation_contract_not_found", error.message);
  }
  if (error instanceof SandboxNotFoundError) {
    return jsonError(404, "sandbox_not_found", error.message);
  }
  return undefined;
}

function serviceContractDomainError(error: unknown) {
  if (error instanceof IdentityRevisionMismatchError) {
    return jsonError(409, "identity_changed", error.message);
  }
  if (error instanceof ObjectVersionMismatchError) {
    return jsonError(409, "version_conflict", error.message);
  }
  if (error instanceof ServiceContractIdempotencyMismatchError) {
    return jsonError(409, "idempotency_payload_mismatch", error.message);
  }
  if (error instanceof ServiceContractAccessForbiddenError) {
    return jsonError(403, "action_forbidden", error.message);
  }
  if (error instanceof ServiceContractScopeInvalidError) {
    return jsonError(422, "invalid_service_contract_scope", error.message);
  }
  if (error instanceof ServiceContractRenewalInvalidError) {
    return jsonError(422, "invalid_service_contract_renewal", error.message);
  }
  if (error instanceof ServiceContractNotFoundError) {
    return jsonError(404, "service_contract_not_found", error.message);
  }
  if (error instanceof ServiceContractStateInvalidError) {
    return jsonError(409, "invalid_transition", error.message);
  }
  if (error instanceof ServiceContractOverlapError) {
    return jsonError(409, "service_contract_overlap", error.message);
  }
  if (error instanceof ServiceContractTerminationInvalidError) {
    return jsonError(
      409,
      "service_contract_termination_invalid",
      error.message,
    );
  }
  if (error instanceof ServiceContractTerminationBackdatedError) {
    return jsonError(
      422,
      "service_contract_termination_backdated",
      error.message,
    );
  }
  if (error instanceof SandboxNotFoundError) {
    return jsonError(404, "sandbox_not_found", error.message);
  }
  return undefined;
}

function serviceRequestDomainError(
  error: unknown,
  notFoundError:
    "device_not_found" | "service_request_not_found" = "device_not_found",
) {
  if (error instanceof PrivateAttachmentQuotaError) {
    return jsonError(413, "attachment_quota_exceeded", error.message, {
      quota: {
        files: PRIVATE_EVIDENCE_QUOTA_FILES,
        bytes: PRIVATE_EVIDENCE_QUOTA_BYTES,
      },
    });
  }
  if (error instanceof IdentityRevisionMismatchError) {
    return jsonError(409, "identity_changed", error.message);
  }
  if (error instanceof ServiceRequestIdempotencyMismatchError) {
    return jsonError(409, "idempotency_payload_mismatch", error.message);
  }
  if (error instanceof ServiceRequestAccessForbiddenError) {
    return jsonError(403, "action_forbidden", error.message);
  }
  if (error instanceof ServiceRequestFirstResponseExistsError) {
    return jsonError(409, "first_response_already_recorded", error.message);
  }
  if (error instanceof ServiceRequestFirstResponseRequiredError) {
    return jsonError(409, "first_response_required", error.message);
  }
  if (error instanceof ServiceRequestTriageStateInvalidError) {
    return jsonError(409, "triage_already_decided", error.message);
  }
  if (error instanceof ServiceRequestSafetyDowngradeForbiddenError) {
    return jsonError(422, "safety_downgrade_forbidden", error.message);
  }
  if (error instanceof ServiceRequestOverrideReasonRequiredError) {
    return jsonError(422, "override_reason_required", error.message);
  }
  if (error instanceof ServiceRequestRejectionReasonInvalidError) {
    return jsonError(422, "invalid_rejection_reason", error.message);
  }
  if (error instanceof ServiceRequestFulfillmentPathInvalidError) {
    return jsonError(422, "invalid_fulfillment_path", error.message);
  }
  if (error instanceof ServiceRequestNotFoundError) {
    return jsonError(404, notFoundError, error.message);
  }
  if (error instanceof ServiceRequestInputInvalidError) {
    return jsonError(422, "invalid_service_request", error.message);
  }
  if (error instanceof ServiceRequestVersionMismatchError) {
    return jsonError(409, "service_request_changed", error.message);
  }
  if (error instanceof SlaPauseInputInvalidError) {
    return jsonError(422, "invalid_sla_pause", error.message);
  }
  if (error instanceof SlaPauseStateInvalidError) {
    return jsonError(409, "sla_pause_changed", error.message);
  }
  if (error instanceof SlaPauseNotFoundError) {
    return jsonError(404, "sla_pause_not_found", error.message);
  }
  if (error instanceof RemoteServiceRecordStaleError) {
    return jsonError(409, "remote_service_record_changed", error.message);
  }
  if (error instanceof RetiredDeviceServiceRequestError) {
    return jsonError(409, "retired_device", error.message);
  }
  if (error instanceof SandboxNotFoundError) {
    return jsonError(404, "sandbox_not_found", error.message);
  }
  return undefined;
}

function dispatchInvitationDomainError(error: unknown) {
  if (error instanceof IdentityRevisionMismatchError) {
    return jsonError(409, "identity_changed", error.message);
  }
  if (error instanceof DispatchInvitationIdempotencyMismatchError) {
    return jsonError(409, "idempotency_payload_mismatch", error.message);
  }
  if (error instanceof DispatchInvitationAccessForbiddenError) {
    return jsonError(403, "action_forbidden", error.message);
  }
  if (error instanceof DispatchInvitationNotFoundError) {
    return jsonError(404, "dispatch_invitation_not_found", error.message);
  }
  if (error instanceof DispatchInvitationCandidateIneligibleError) {
    return jsonError(422, "engineer_ineligible", error.message);
  }
  if (error instanceof DispatchInvitationInputInvalidError) {
    return jsonError(422, "invalid_dispatch_invitation", error.message);
  }
  if (error instanceof DispatchInvitationVersionMismatchError) {
    return jsonError(409, "dispatch_invitation_changed", error.message);
  }
  if (error instanceof DispatchInvitationExpiredError) {
    return jsonError(409, "dispatch_invitation_expired", error.message);
  }
  if (error instanceof DispatchInvitationStateInvalidError) {
    return jsonError(409, "dispatch_invitation_unavailable", error.message);
  }
  if (error instanceof SandboxNotFoundError) {
    return jsonError(404, "sandbox_not_found", error.message);
  }
  return undefined;
}

function serviceVisitDomainError(error: unknown) {
  if (error instanceof IdentityRevisionMismatchError) {
    return jsonError(409, "identity_changed", error.message);
  }
  if (error instanceof ServiceVisitIdempotencyMismatchError) {
    return jsonError(409, "idempotency_payload_mismatch", error.message);
  }
  if (error instanceof ServiceVisitAccessForbiddenError) {
    return jsonError(403, "action_forbidden", error.message);
  }
  if (error instanceof ServiceVisitNotFoundError) {
    return jsonError(404, "service_visit_not_found", error.message);
  }
  if (error instanceof ServiceVisitScheduleInvalidError) {
    return jsonError(422, "engineer_ineligible", error.message);
  }
  if (error instanceof ServiceVisitInputInvalidError) {
    return jsonError(422, "invalid_service_visit", error.message);
  }
  if (error instanceof PrivateAttachmentQuotaError) {
    return jsonError(413, "attachment_quota_exceeded", error.message, {
      quota: {
        files: PRIVATE_EVIDENCE_QUOTA_FILES,
        bytes: PRIVATE_EVIDENCE_QUOTA_BYTES,
      },
    });
  }
  if (error instanceof ServiceVisitVersionMismatchError) {
    return jsonError(409, "service_visit_changed", error.message);
  }
  if (error instanceof ServiceVisitStateInvalidError) {
    return jsonError(409, "service_visit_unavailable", error.message);
  }
  if (error instanceof SandboxNotFoundError) {
    return jsonError(404, "sandbox_not_found", error.message);
  }
  return undefined;
}

function installationProjectDomainError(error: unknown) {
  if (error instanceof IdentityRevisionMismatchError) {
    return jsonError(409, "identity_changed", error.message);
  }
  if (error instanceof ObjectVersionMismatchError) {
    return jsonError(409, "version_conflict", error.message);
  }
  if (error instanceof InstallationProjectIdempotencyMismatchError) {
    return jsonError(409, "idempotency_payload_mismatch", error.message);
  }
  if (error instanceof InstallationProjectStateInvalidError) {
    return jsonError(409, "invalid_transition", error.message);
  }
  if (error instanceof InstallationProjectScheduleInvalidError) {
    return jsonError(422, "engineer_ineligible", error.message);
  }
  if (error instanceof InstallationProjectCurrentEngineerRequiredError) {
    return jsonError(403, "current_engineer_required", error.message);
  }
  if (error instanceof InstallationDeviceModelInvalidError) {
    return jsonError(422, "invalid_product_model", error.message);
  }
  if (error instanceof InstallationDeviceQuantityExceededError) {
    return jsonError(422, "contract_quantity_exceeded", error.message);
  }
  if (error instanceof InstallationDeviceSerialConflictError) {
    return jsonError(409, "serial_number_conflict", error.message);
  }
  if (error instanceof InstallationTestInvalidError) {
    return jsonError(422, "invalid_installation_test", error.message);
  }
  if (error instanceof InstallationProjectTechnicalIncompleteError) {
    return jsonError(409, "technical_incomplete", error.message);
  }
  if (error instanceof InstallationProjectAccessForbiddenError) {
    return jsonError(403, "action_forbidden", error.message);
  }
  if (error instanceof InstallationProjectNotFoundError) {
    return jsonError(404, "installation_project_not_found", error.message);
  }
  if (error instanceof SandboxNotFoundError) {
    return jsonError(404, "sandbox_not_found", error.message);
  }
  return undefined;
}

function installationChangeDomainError(error: unknown) {
  if (error instanceof IdentityRevisionMismatchError) {
    return jsonError(409, "identity_changed", error.message);
  }
  if (error instanceof ObjectVersionMismatchError) {
    return jsonError(409, "version_conflict", error.message);
  }
  if (error instanceof InstallationChangeIdempotencyMismatchError) {
    return jsonError(409, "idempotency_payload_mismatch", error.message);
  }
  if (error instanceof InstallationChangeStateInvalidError) {
    return jsonError(409, "invalid_transition", error.message);
  }
  if (error instanceof InstallationChangeSurveyInvalidError) {
    return jsonError(422, "survey_version_invalid", error.message);
  }
  if (error instanceof InstallationChangeAccessForbiddenError) {
    return jsonError(403, "action_forbidden", error.message);
  }
  if (error instanceof InstallationChangeNotFoundError) {
    return jsonError(404, "installation_change_not_found", error.message);
  }
  if (error instanceof SandboxNotFoundError) {
    return jsonError(404, "sandbox_not_found", error.message);
  }
  return undefined;
}

function dataCorrectionDomainError(error: unknown) {
  if (error instanceof IdentityRevisionMismatchError) {
    return jsonError(409, "identity_changed", error.message);
  }
  if (error instanceof ObjectVersionMismatchError) {
    return jsonError(409, "version_conflict", error.message);
  }
  if (error instanceof DataCorrectionIdempotencyMismatchError) {
    return jsonError(409, "idempotency_payload_mismatch", error.message);
  }
  if (error instanceof DataCorrectionStateInvalidError) {
    return jsonError(409, "invalid_transition", error.message);
  }
  if (error instanceof DataCorrectionTargetInvalidError) {
    return jsonError(422, "invalid_correction_target", error.message);
  }
  if (error instanceof DataCorrectionAccessForbiddenError) {
    return jsonError(403, "action_forbidden", error.message);
  }
  if (error instanceof DataCorrectionNotFoundError) {
    return jsonError(404, "data_correction_not_found", error.message);
  }
  if (error instanceof SandboxNotFoundError) {
    return jsonError(404, "sandbox_not_found", error.message);
  }
  return undefined;
}

export function createSandboxApi(options: SandboxApiOptions) {
  const app = new Hono().basePath("/api");
  const writeRateLimit = options.writeRateLimit ?? {
    maxRequests: Number(process.env.DEMO_WRITE_RATE_LIMIT_MAX ?? 30),
    windowMs: Number(process.env.DEMO_WRITE_RATE_LIMIT_WINDOW_MS ?? 60_000),
  };
  const portalInvitationRateLimit = options.portalInvitationRateLimit ?? {
    maxRequests: Number(process.env.PORTAL_INVITATION_RATE_LIMIT_MAX ?? 30),
    windowMs: Number(
      process.env.PORTAL_INVITATION_RATE_LIMIT_WINDOW_MS ?? 60_000,
    ),
  };
  if (
    !Number.isSafeInteger(writeRateLimit.maxRequests) ||
    writeRateLimit.maxRequests < 1 ||
    !Number.isSafeInteger(writeRateLimit.windowMs) ||
    writeRateLimit.windowMs < 1
  ) {
    throw new Error("写入频率限制配置必须为正整数");
  }
  if (
    !Number.isSafeInteger(portalInvitationRateLimit.maxRequests) ||
    portalInvitationRateLimit.maxRequests < 1 ||
    !Number.isSafeInteger(portalInvitationRateLimit.windowMs) ||
    portalInvitationRateLimit.windowMs < 1
  ) {
    throw new Error("门户邀请接受频率限制配置必须为正整数");
  }
  app.use("*", secureHeaders());

  const cleanupOptions = options.cleanup;
  if (cleanupOptions) {
    app.post("/jobs/installation-contract-expirations", async (c) => {
      try {
        const expired =
          await cleanupOptions.store.advanceInstallationContractExpirations({
            asOf: options.now?.() ?? cleanupOptions.now?.() ?? new Date(),
          });
        c.header("Cache-Control", "no-store");
        return c.json({ expired });
      } catch (error) {
        const correlationId = randomUUID();
        console.error("installation_contract_expiration_job_failed", {
          correlationId,
          error,
        });
        return c.json(
          {
            error: "installation_contract_expiration_job_failed",
            message: "安装合同过期任务暂时无法执行",
            correlationId,
          },
          503,
        );
      }
    });

    app.post("/jobs/service-contract-expirations", async (c) => {
      try {
        const expired =
          await cleanupOptions.store.advanceServiceContractExpirations({
            asOf: options.now?.() ?? cleanupOptions.now?.() ?? new Date(),
          });
        c.header("Cache-Control", "no-store");
        return c.json({ expired });
      } catch (error) {
        const correlationId = randomUUID();
        console.error("service_contract_expiration_job_failed", {
          correlationId,
          error,
        });
        return c.json(
          {
            error: "service_contract_expiration_job_failed",
            message: "服务合同到期任务暂时无法执行",
            correlationId,
          },
          503,
        );
      }
    });

    app.post("/jobs/sla-events", async (c) => {
      try {
        const result = await cleanupOptions.store.advanceServiceSlaEvents?.({
          asOf: options.now?.() ?? cleanupOptions.now?.() ?? new Date(),
          limit: 1000,
        });
        if (!result) throw new Error("SLA 时间事件任务未配置");
        await cleanupOptions.store.deliverPendingServiceRequestNotifications?.({
          asOf: options.now?.() ?? cleanupOptions.now?.() ?? new Date(),
          limit: 1000,
        });
        c.header("Cache-Control", "no-store");
        return c.json(result);
      } catch (error) {
        const correlationId = randomUUID();
        console.error("service_sla_event_job_failed", {
          correlationId,
          error,
        });
        return c.json(
          {
            error: "service_sla_event_job_failed",
            message: "SLA 预警与超时任务暂时无法执行",
            correlationId,
          },
          503,
        );
      }
    });

    app.post("/jobs/sandbox-cleanup", async (c) => {
      try {
        const cleanup = await runSandboxCleanupBatch({
          store: cleanupOptions.store,
          fileCleaner: cleanupOptions.fileCleaner,
          clock: cleanupOptions.now,
        });
        c.header("Cache-Control", "no-store");
        return c.json({
          cleanup: cleanup.status,
          processed: cleanup.processed,
          retriesScheduled: cleanup.retriesScheduled,
        });
      } catch (error) {
        const correlationId = randomUUID();
        console.error("sandbox_cleanup_job_failed", { correlationId, error });
        return c.json(
          {
            error: "sandbox_cleanup_job_failed",
            message: "沙箱清理任务暂时无法执行",
            correlationId,
          },
          503,
        );
      }
    });
  }

  app.post("/sandboxes", async (c) => {
    if (!sameOrigin(c.req.raw)) {
      return c.json(
        { error: "cross_origin_request", message: "只接受同源创建请求" },
        403,
      );
    }

    if (
      !c.req
        .header("content-type")
        ?.toLowerCase()
        .startsWith("application/json")
    ) {
      return c.json(
        { error: "unsupported_media_type", message: "请求体必须为 JSON" },
        415,
      );
    }

    let json: unknown;
    try {
      json = await c.req.json();
    } catch {
      return c.json(
        { error: "invalid_json", message: "请求体不是有效 JSON" },
        400,
      );
    }

    const parsed = createSandboxBody.safeParse(json);
    if (!parsed.success) {
      return c.json(
        { error: "invalid_request", message: "演示模式或请求标识无效" },
        422,
      );
    }

    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const sandboxId = sandboxIdForRequest(parsed.data.requestId, sessionSecret);
    const sessionToken = createSessionToken(sandboxId, sessionSecret);

    try {
      const snapshot = await options.sandboxStore.provision({
        sandboxId,
        requestId: parsed.data.requestId,
        sessionTokenHash: hashSessionToken(sessionToken),
        mode: parsed.data.mode,
      });

      const maxAge = Math.max(
        0,
        Math.floor(
          (new Date(snapshot.expiresAt).getTime() - Date.now()) / 1000,
        ),
      );
      setCookie(c, DEMO_SESSION_COOKIE, sessionToken, {
        httpOnly: true,
        sameSite: "Lax",
        secure: options.secureCookies ?? process.env.NODE_ENV === "production",
        path: "/",
        maxAge,
      });

      c.header("Cache-Control", "private, no-store");
      return c.json(
        publicSnapshot(snapshot, createCsrfToken(sessionToken, sessionSecret)),
        snapshot.replayed ? 200 : 201,
      );
    } catch (error) {
      if (error instanceof IdempotencyPayloadMismatchError) {
        return c.json(
          { error: "idempotency_payload_mismatch", message: error.message },
          409,
        );
      }
      if (error instanceof SandboxRequestRetiredError) {
        return c.json(
          { error: "sandbox_request_retired", message: error.message },
          410,
        );
      }

      const correlationId = randomUUID();
      console.error("sandbox_provision_failed", { correlationId, error });
      return c.json(
        {
          error: "sandbox_provision_failed",
          message: "演示沙箱暂时无法创建，请使用相同请求重试",
          correlationId,
        },
        503,
      );
    }
  });

  app.get("/sandboxes/current", async (c) => {
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    if (!sessionToken) {
      return c.json(
        { error: "sandbox_session_missing", message: "匿名沙箱会话不存在" },
        401,
      );
    }

    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const sandboxId = readSessionToken(sessionToken, sessionSecret);
    if (!sandboxId) {
      return c.json(
        { error: "sandbox_session_invalid", message: "匿名沙箱会话无效" },
        401,
      );
    }

    try {
      const snapshot = await options.sandboxStore.getCurrent({
        sandboxId,
        sessionTokenHash: hashSessionToken(sessionToken),
      });
      if (!snapshot) {
        return c.json(
          { error: "sandbox_not_found", message: "演示沙箱不存在或已失效" },
          404,
        );
      }
      c.header("Cache-Control", "private, no-store");
      return c.json(
        publicSnapshot(snapshot, createCsrfToken(sessionToken, sessionSecret)),
      );
    } catch (error) {
      const correlationId = randomUUID();
      console.error("sandbox_read_failed", { correlationId, error });
      return c.json(
        {
          error: "sandbox_read_failed",
          message: "暂时无法读取演示沙箱",
          correlationId,
        },
        503,
      );
    }
  });

  app.post("/sandboxes/reset", async (c) => {
    if (!sameOrigin(c.req.raw)) {
      return c.json(
        { error: "cross_origin_request", message: "只接受同源重置请求" },
        403,
      );
    }

    const sourceSessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    if (!sourceSessionToken) {
      return c.json(
        { error: "sandbox_not_found", message: "演示沙箱不存在或已失效" },
        404,
      );
    }
    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const sourceSandboxId = readSessionToken(sourceSessionToken, sessionSecret);
    if (!sourceSandboxId) {
      return c.json(
        { error: "sandbox_not_found", message: "演示沙箱不存在或已失效" },
        404,
      );
    }
    if (
      !validateCsrfToken(
        c.req.header("x-weilu-csrf-token"),
        sourceSessionToken,
        sessionSecret,
      )
    ) {
      return c.json(
        { error: "csrf_validation_failed", message: "重置请求校验失败" },
        403,
      );
    }
    if (
      !c.req
        .header("content-type")
        ?.toLowerCase()
        .startsWith("application/json")
    ) {
      return c.json(
        { error: "unsupported_media_type", message: "请求体必须为 JSON" },
        415,
      );
    }

    let json: unknown;
    try {
      json = await c.req.json();
    } catch {
      return c.json(
        { error: "invalid_json", message: "请求体不是有效 JSON" },
        400,
      );
    }
    const parsed = resetSandboxBody.safeParse(json);
    if (!parsed.success) {
      return c.json(
        { error: "invalid_request", message: "重置确认或请求标识无效" },
        422,
      );
    }

    const sourceSessionTokenHash = hashSessionToken(sourceSessionToken);
    try {
      const current = await options.sandboxStore.getCurrent({
        sandboxId: sourceSandboxId,
        sessionTokenHash: sourceSessionTokenHash,
      });
      if (current) {
        const permit = await options.sandboxStore.consumeWritePermit({
          sandboxId: sourceSandboxId,
          sessionTokenHash: sourceSessionTokenHash,
          ...writeRateLimit,
        });
        if (!permit.allowed) {
          const correlationId = randomUUID();
          c.header("Retry-After", String(permit.retryAfterSeconds));
          return c.json(
            {
              error: "write_rate_limited",
              message: `请求过于频繁，请在 ${permit.retryAfterSeconds} 秒后重试`,
              retryAfterSeconds: permit.retryAfterSeconds,
              correlationId,
            },
            429,
          );
        }
      }

      const targetSandboxId = sandboxIdForReset(
        sourceSandboxId,
        parsed.data.requestId,
        sessionSecret,
      );
      const proposedTargetSessionToken = createSessionToken(
        targetSandboxId,
        sessionSecret,
      );
      const snapshot = await options.sandboxStore.reset({
        sourceSandboxId,
        sourceSessionTokenHash,
        requestId: parsed.data.requestId,
        targetSandboxId,
        targetSessionTokenHash: hashSessionToken(proposedTargetSessionToken),
      });
      const targetSessionToken = createSessionToken(
        snapshot.sandboxId,
        sessionSecret,
      );
      const maxAge = Math.max(
        0,
        Math.floor(
          (new Date(snapshot.expiresAt).getTime() - Date.now()) / 1000,
        ),
      );
      setCookie(c, DEMO_SESSION_COOKIE, targetSessionToken, {
        httpOnly: true,
        sameSite: "Lax",
        secure: options.secureCookies ?? process.env.NODE_ENV === "production",
        path: "/",
        maxAge,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(
        publicSnapshot(
          snapshot,
          createCsrfToken(targetSessionToken, sessionSecret),
        ),
      );
    } catch (error) {
      if (error instanceof SandboxNotFoundError) {
        return c.json(
          { error: "sandbox_not_found", message: error.message },
          404,
        );
      }
      if (error instanceof ResetIdempotencyMismatchError) {
        return c.json(
          { error: "idempotency_payload_mismatch", message: error.message },
          409,
        );
      }
      const correlationId = randomUUID();
      console.error("sandbox_reset_failed", { correlationId, error });
      return c.json(
        {
          error: "sandbox_reset_failed",
          message: "演示沙箱暂时无法重置，原代次仍然保留",
          correlationId,
        },
        503,
      );
    }
  });

  app.post("/service-requests", async (c) => {
    const context = await prepareLeadJsonWrite(
      c.req.raw,
      getCookie(c, DEMO_SESSION_COOKIE),
      resolveSessionSecret(options.sessionSecret),
      {
        crossOrigin: "只接受同源客户服务请求",
        csrf: "客户服务请求校验失败",
      },
    );
    if (context instanceof Response) return context;
    const parsed = submitServiceRequestBody.safeParse(context.json);
    if (!parsed.success) {
      return c.json(
        { error: "invalid_request", message: "服务请求症状、说明或附件无效" },
        422,
      );
    }
    try {
      const limited = await applyLeadWriteRateLimit(
        options.sandboxStore,
        context,
        writeRateLimit,
      );
      if (limited) return limited;
      const processed = await processServiceRequestAttachments(
        parsed.data.attachments,
      );
      if (!processed.ok) {
        return c.json(
          { error: processed.error, message: processed.message },
          processed.status,
        );
      }
      const acceptedAt = (options.now?.() ?? new Date()).toISOString();
      const result = await options.sandboxStore.submitServiceRequest({
        sandboxId: context.sandboxId,
        sessionTokenHash: context.sessionTokenHash,
        now: acceptedAt,
        ...parsed.data,
        attachments: processed.attachments,
      });
      try {
        await options.sandboxStore.deliverServiceRequestNotifications({
          sandboxId: context.sandboxId,
          requestId: result.request.id,
          deliveredAt: acceptedAt,
        });
      } catch (deliveryError) {
        console.error("service_request_notification_delivery_deferred", {
          requestId: result.request.id,
          error: deliveryError,
        });
      }
      c.header("Cache-Control", "private, no-store");
      return c.json(
        result,
        result.replayed || result.existingActiveRequest ? 200 : 201,
      );
    } catch (error) {
      const domainResponse = serviceRequestDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("service_request_submit_failed", { correlationId, error });
      return c.json(
        {
          error: "service_request_submit_failed",
          message: "服务请求暂时无法提交，请安全重试",
          correlationId,
        },
        503,
      );
    }
  });

  app.post("/service-requests/:requestId/supplements", async (c) => {
    const requestId = z.uuid().safeParse(c.req.param("requestId"));
    if (!requestId.success) {
      return c.json(
        { error: "service_request_not_found", message: "服务请求不存在" },
        404,
      );
    }
    const context = await prepareLeadJsonWrite(
      c.req.raw,
      getCookie(c, DEMO_SESSION_COOKIE),
      resolveSessionSecret(options.sessionSecret),
      {
        crossOrigin: "只接受同源客户补充",
        csrf: "客户补充校验失败",
      },
    );
    if (context instanceof Response) return context;
    const parsed = supplementServiceRequestBody.safeParse(context.json);
    if (!parsed.success) {
      return c.json(
        { error: "invalid_request", message: "补充症状、说明或附件无效" },
        422,
      );
    }
    try {
      const limited = await applyLeadWriteRateLimit(
        options.sandboxStore,
        context,
        writeRateLimit,
      );
      if (limited) return limited;
      const processed = await processServiceRequestAttachments(
        parsed.data.attachments,
      );
      if (!processed.ok) {
        return c.json(
          { error: processed.error, message: processed.message },
          processed.status,
        );
      }
      const completedAt = (options.now?.() ?? new Date()).toISOString();
      const result = await options.sandboxStore.addServiceRequestSupplement({
        sandboxId: context.sandboxId,
        sessionTokenHash: context.sessionTokenHash,
        requestId: requestId.data,
        now: completedAt,
        ...parsed.data,
        attachments: processed.attachments,
      });
      try {
        await options.sandboxStore.deliverServiceRequestNotifications({
          sandboxId: context.sandboxId,
          requestId: result.request.id,
          deliveredAt: completedAt,
        });
      } catch (deliveryError) {
        console.error("service_request_notification_delivery_deferred", {
          requestId: result.request.id,
          error: deliveryError,
        });
      }
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = serviceRequestDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("service_request_supplement_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "service_request_supplement_failed",
          message: "客户补充暂时无法提交，请安全重试",
          correlationId,
        },
        503,
      );
    }
  });

  app.post("/service-requests/assisted", async (c) => {
    const context = await prepareLeadJsonWrite(
      c.req.raw,
      getCookie(c, DEMO_SESSION_COOKIE),
      resolveSessionSecret(options.sessionSecret),
      {
        crossOrigin: "只接受同源协助报修",
        csrf: "协助报修校验失败",
      },
    );
    if (context instanceof Response) return context;
    const parsed = assistedServiceRequestBody.safeParse(context.json);
    if (!parsed.success) {
      return c.json(
        {
          error: "invalid_request",
          message: "协助报修设备、联系人、来源或症状无效",
        },
        422,
      );
    }
    try {
      const limited = await applyLeadWriteRateLimit(
        options.sandboxStore,
        context,
        writeRateLimit,
      );
      if (limited) return limited;
      const processed = await processServiceRequestAttachments(
        parsed.data.attachments,
      );
      if (!processed.ok) {
        return c.json(
          { error: processed.error, message: processed.message },
          processed.status,
        );
      }
      const acceptedAt = (options.now?.() ?? new Date()).toISOString();
      const result = await options.sandboxStore.submitAssistedServiceRequest({
        sandboxId: context.sandboxId,
        sessionTokenHash: context.sessionTokenHash,
        now: acceptedAt,
        ...parsed.data,
        attachments: processed.attachments,
      });
      try {
        await options.sandboxStore.deliverServiceRequestNotifications({
          sandboxId: context.sandboxId,
          requestId: result.request.id,
          deliveredAt: acceptedAt,
        });
      } catch (deliveryError) {
        console.error("service_request_notification_delivery_deferred", {
          requestId: result.request.id,
          error: deliveryError,
        });
      }
      c.header("Cache-Control", "private, no-store");
      return c.json(
        result,
        result.replayed || result.existingActiveRequest ? 200 : 201,
      );
    } catch (error) {
      const domainResponse = serviceRequestDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("assisted_service_request_submit_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "assisted_service_request_submit_failed",
          message: "协助报修暂时无法提交，请安全重试",
          correlationId,
        },
        503,
      );
    }
  });

  app.post("/service-requests/:requestId/cancellation", async (c) => {
    const requestId = z.uuid().safeParse(c.req.param("requestId"));
    if (!requestId.success) {
      return c.json(
        { error: "service_request_not_found", message: "服务请求不存在" },
        404,
      );
    }
    const context = await prepareLeadJsonWrite(
      c.req.raw,
      getCookie(c, DEMO_SESSION_COOKIE),
      resolveSessionSecret(options.sessionSecret),
      {
        crossOrigin: "只接受同源客户取消意愿",
        csrf: "客户取消意愿校验失败",
      },
    );
    if (context instanceof Response) return context;
    const parsed = cancelServiceRequestBody.safeParse(context.json);
    if (!parsed.success) {
      return c.json(
        { error: "invalid_request", message: "取消原因或请求版本无效" },
        422,
      );
    }
    try {
      const limited = await applyLeadWriteRateLimit(
        options.sandboxStore,
        context,
        writeRateLimit,
      );
      if (limited) return limited;
      const result =
        await options.sandboxStore.requestServiceRequestCancellation({
          sandboxId: context.sandboxId,
          sessionTokenHash: context.sessionTokenHash,
          requestId: requestId.data,
          now: (options.now?.() ?? new Date()).toISOString(),
          ...parsed.data,
        });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = serviceRequestDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("service_request_cancellation_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "service_request_cancellation_failed",
          message: "取消意愿暂时无法提交，请安全重试",
          correlationId,
        },
        503,
      );
    }
  });

  app.post(
    "/dispatch/service-requests/:requestId/first-response",
    async (c) => {
      const requestId = z.uuid().safeParse(c.req.param("requestId"));
      if (!requestId.success) {
        return c.json(
          { error: "service_request_not_found", message: "服务请求不存在" },
          404,
        );
      }
      const context = await prepareLeadJsonWrite(
        c.req.raw,
        getCookie(c, DEMO_SESSION_COOKIE),
        resolveSessionSecret(options.sessionSecret),
        {
          crossOrigin: "只接受同源调度首次响应",
          csrf: "调度首次响应校验失败",
        },
      );
      if (context instanceof Response) return context;
      const parsed = dispatchFirstResponseBody.safeParse(context.json);
      if (!parsed.success) {
        return c.json(
          { error: "invalid_request", message: "首次响应渠道、摘要或版本无效" },
          422,
        );
      }
      try {
        const limited = await applyLeadWriteRateLimit(
          options.sandboxStore,
          context,
          writeRateLimit,
        );
        if (limited) return limited;
        const result =
          await options.sandboxStore.recordDispatchServiceRequestFirstResponse({
            sandboxId: context.sandboxId,
            sessionTokenHash: context.sessionTokenHash,
            requestId: requestId.data,
            now: (options.now?.() ?? new Date()).toISOString(),
            ...parsed.data,
          });
        c.header("Cache-Control", "private, no-store");
        return c.json(result);
      } catch (error) {
        const domainResponse = serviceRequestDomainError(
          error,
          "service_request_not_found",
        );
        if (domainResponse) return domainResponse;
        const correlationId = randomUUID();
        console.error("dispatch_first_response_failed", {
          correlationId,
          error,
        });
        return c.json(
          {
            error: "dispatch_first_response_failed",
            message: "首次响应暂时无法记录，请安全重试",
            correlationId,
          },
          503,
        );
      }
    },
  );

  app.post("/dispatch/service-requests/:requestId/triage", async (c) => {
    const requestId = z.uuid().safeParse(c.req.param("requestId"));
    if (!requestId.success) {
      return c.json(
        { error: "service_request_not_found", message: "服务请求不存在" },
        404,
      );
    }
    const context = await prepareLeadJsonWrite(
      c.req.raw,
      getCookie(c, DEMO_SESSION_COOKIE),
      resolveSessionSecret(options.sessionSecret),
      {
        crossOrigin: "只接受同源调度分诊",
        csrf: "调度分诊校验失败",
      },
    );
    if (context instanceof Response) return context;
    const parsed = dispatchTriageBody.safeParse(context.json);
    if (!parsed.success) {
      return c.json(
        { error: "invalid_request", message: "分诊决定、原因或版本无效" },
        422,
      );
    }
    try {
      const limited = await applyLeadWriteRateLimit(
        options.sandboxStore,
        context,
        writeRateLimit,
      );
      if (limited) return limited;
      const decision = parsed.data.decision;
      const result =
        await options.sandboxStore.decideDispatchServiceRequestTriage({
          sandboxId: context.sandboxId,
          sessionTokenHash: context.sessionTokenHash,
          requestId: requestId.data,
          now: (options.now?.() ?? new Date()).toISOString(),
          identityRevision: parsed.data.identityRevision,
          idempotencyKey: parsed.data.idempotencyKey,
          expectedVersion: parsed.data.expectedVersion,
          severity: parsed.data.severity,
          priority: parsed.data.priority,
          severityOverrideReason: parsed.data.severityOverrideReason,
          priorityOverrideReason: parsed.data.priorityOverrideReason,
          decision: decision.kind === "reject" ? "rejected" : decision.kind,
          rejectionReasonCode:
            decision.kind === "reject" ? decision.reasonCode : null,
          rejectionReasonDetail:
            decision.kind === "reject" ? decision.reasonDetail : null,
        });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = serviceRequestDomainError(
        error,
        "service_request_not_found",
      );
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("dispatch_triage_failed", { correlationId, error });
      return c.json(
        {
          error: "dispatch_triage_failed",
          message: "分诊决定暂时无法提交，请安全重试",
          correlationId,
        },
        503,
      );
    }
  });

  app.get("/dispatch/work-orders", async (c) => {
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    const sandboxId = sessionToken
      ? readSessionToken(
          sessionToken,
          resolveSessionSecret(options.sessionSecret),
        )
      : null;
    if (!sessionToken || !sandboxId) {
      return c.json(
        { error: "dispatch_invitation_not_found", message: "工单不存在" },
        404,
      );
    }
    try {
      const result = await options.sandboxStore.listDispatchWorkOrders({
        sandboxId,
        sessionTokenHash: hashSessionToken(sessionToken),
        asOf: (options.now?.() ?? new Date()).toISOString(),
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = dispatchInvitationDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("dispatch_work_order_list_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "dispatch_work_order_list_failed",
          message: "暂时无法读取服务工单列表",
          correlationId,
        },
        503,
      );
    }
  });

  app.get("/dispatch/work-orders/:workOrderId", async (c) => {
    const workOrderId = z.uuid().safeParse(c.req.param("workOrderId"));
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    const sandboxId = sessionToken
      ? readSessionToken(
          sessionToken,
          resolveSessionSecret(options.sessionSecret),
        )
      : null;
    if (!workOrderId.success || !sessionToken || !sandboxId) {
      return c.json(
        { error: "dispatch_invitation_not_found", message: "工单不存在" },
        404,
      );
    }
    try {
      const result = await options.sandboxStore.getDispatchWorkOrderDetail({
        sandboxId,
        sessionTokenHash: hashSessionToken(sessionToken),
        workOrderId: workOrderId.data,
        asOf: (options.now?.() ?? new Date()).toISOString(),
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = dispatchInvitationDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("dispatch_work_order_detail_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "dispatch_work_order_detail_failed",
          message: "暂时无法读取服务工单详情",
          correlationId,
        },
        503,
      );
    }
  });

  app.get("/dispatch/work-orders/:workOrderId/candidates", async (c) => {
    const workOrderId = z.uuid().safeParse(c.req.param("workOrderId"));
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    const sandboxId = sessionToken
      ? readSessionToken(
          sessionToken,
          resolveSessionSecret(options.sessionSecret),
        )
      : null;
    if (!workOrderId.success || !sessionToken || !sandboxId) {
      return c.json(
        { error: "dispatch_invitation_not_found", message: "工单不存在" },
        404,
      );
    }
    try {
      const result = await options.sandboxStore.getDispatchWorkOrderCandidates({
        sandboxId,
        sessionTokenHash: hashSessionToken(sessionToken),
        workOrderId: workOrderId.data,
        asOf: (options.now?.() ?? new Date()).toISOString(),
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = dispatchInvitationDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("dispatch_work_order_candidates_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "dispatch_work_order_candidates_failed",
          message: "暂时无法读取工程师候选与硬约束",
          correlationId,
        },
        503,
      );
    }
  });

  app.post("/dispatch/work-orders/:workOrderId/invitations", async (c) => {
    const workOrderId = z.uuid().safeParse(c.req.param("workOrderId"));
    if (!workOrderId.success) {
      return c.json(
        { error: "dispatch_invitation_not_found", message: "工单不存在" },
        404,
      );
    }
    const context = await prepareLeadJsonWrite(
      c.req.raw,
      getCookie(c, DEMO_SESSION_COOKIE),
      resolveSessionSecret(options.sessionSecret),
      {
        crossOrigin: "只接受同源派工邀请",
        csrf: "派工邀请校验失败",
      },
    );
    if (context instanceof Response) return context;
    const parsed = dispatchInvitationCreateBody.safeParse(context.json);
    if (!parsed.success) {
      return c.json(
        {
          error: "invalid_dispatch_invitation",
          message: "候选人或工单版本无效",
        },
        422,
      );
    }
    try {
      const limited = await applyLeadWriteRateLimit(
        options.sandboxStore,
        context,
        writeRateLimit,
      );
      if (limited) return limited;
      const result = await options.sandboxStore.createDispatchInvitation({
        sandboxId: context.sandboxId,
        sessionTokenHash: context.sessionTokenHash,
        workOrderId: workOrderId.data,
        now: (options.now?.() ?? new Date()).toISOString(),
        ...parsed.data,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result, result.replayed ? 200 : 201);
    } catch (error) {
      const domainResponse = dispatchInvitationDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("dispatch_invitation_create_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "dispatch_invitation_create_failed",
          message: "派工邀请暂时无法提交，请安全重试",
          correlationId,
        },
        503,
      );
    }
  });

  app.post("/dispatch/invitations/:invitationId/withdraw", async (c) => {
    const invitationId = z.uuid().safeParse(c.req.param("invitationId"));
    if (!invitationId.success) {
      return c.json(
        { error: "dispatch_invitation_not_found", message: "派工邀请不存在" },
        404,
      );
    }
    const context = await prepareLeadJsonWrite(
      c.req.raw,
      getCookie(c, DEMO_SESSION_COOKIE),
      resolveSessionSecret(options.sessionSecret),
      {
        crossOrigin: "只接受同源撤回派工邀请",
        csrf: "撤回派工邀请校验失败",
      },
    );
    if (context instanceof Response) return context;
    const parsed = dispatchInvitationCommandBody.safeParse(context.json);
    if (!parsed.success) {
      return c.json(
        { error: "invalid_dispatch_invitation", message: "派工邀请版本无效" },
        422,
      );
    }
    try {
      const limited = await applyLeadWriteRateLimit(
        options.sandboxStore,
        context,
        writeRateLimit,
      );
      if (limited) return limited;
      const result = await options.sandboxStore.withdrawDispatchInvitation({
        sandboxId: context.sandboxId,
        sessionTokenHash: context.sessionTokenHash,
        invitationId: invitationId.data,
        now: (options.now?.() ?? new Date()).toISOString(),
        ...parsed.data,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = dispatchInvitationDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("dispatch_invitation_withdraw_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "dispatch_invitation_withdraw_failed",
          message: "派工邀请暂时无法撤回，请安全重试",
          correlationId,
        },
        503,
      );
    }
  });

  app.get("/engineer/dispatch-invitations", async (c) => {
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    const sandboxId = sessionToken
      ? readSessionToken(
          sessionToken,
          resolveSessionSecret(options.sessionSecret),
        )
      : null;
    if (!sessionToken || !sandboxId) {
      return c.json(
        { error: "sandbox_not_found", message: "演示沙箱不存在或已失效" },
        404,
      );
    }
    try {
      const workspace =
        await options.sandboxStore.getEngineerDispatchInvitationWorkspace({
          sandboxId,
          sessionTokenHash: hashSessionToken(sessionToken),
          asOf: (options.now?.() ?? new Date()).toISOString(),
        });
      c.header("Cache-Control", "private, no-store");
      return c.json(workspace);
    } catch (error) {
      const domainResponse = dispatchInvitationDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("engineer_dispatch_invitation_workspace_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "engineer_dispatch_invitation_workspace_failed",
          message: "暂时无法读取派工邀请",
          correlationId,
        },
        503,
      );
    }
  });

  app.post("/engineer/dispatch-invitations/:invitationId/accept", async (c) => {
    const invitationId = z.uuid().safeParse(c.req.param("invitationId"));
    if (!invitationId.success) {
      return c.json(
        { error: "dispatch_invitation_not_found", message: "派工邀请不存在" },
        404,
      );
    }
    const context = await prepareLeadJsonWrite(
      c.req.raw,
      getCookie(c, DEMO_SESSION_COOKIE),
      resolveSessionSecret(options.sessionSecret),
      {
        crossOrigin: "只接受同源接受派工",
        csrf: "接受派工校验失败",
      },
    );
    if (context instanceof Response) return context;
    const parsed = dispatchInvitationCommandBody.safeParse(context.json);
    if (!parsed.success) {
      return c.json(
        { error: "invalid_dispatch_invitation", message: "派工邀请版本无效" },
        422,
      );
    }
    try {
      const limited = await applyLeadWriteRateLimit(
        options.sandboxStore,
        context,
        writeRateLimit,
      );
      if (limited) return limited;
      const result = await options.sandboxStore.acceptDispatchInvitation({
        sandboxId: context.sandboxId,
        sessionTokenHash: context.sessionTokenHash,
        invitationId: invitationId.data,
        now: (options.now?.() ?? new Date()).toISOString(),
        ...parsed.data,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = dispatchInvitationDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("dispatch_invitation_accept_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "dispatch_invitation_accept_failed",
          message: "派工接受暂时无法提交，请安全重试",
          correlationId,
        },
        503,
      );
    }
  });

  app.post("/engineer/dispatch-invitations/:invitationId/reject", async (c) => {
    const invitationId = z.uuid().safeParse(c.req.param("invitationId"));
    if (!invitationId.success) {
      return c.json(
        { error: "dispatch_invitation_not_found", message: "派工邀请不存在" },
        404,
      );
    }
    const context = await prepareLeadJsonWrite(
      c.req.raw,
      getCookie(c, DEMO_SESSION_COOKIE),
      resolveSessionSecret(options.sessionSecret),
      {
        crossOrigin: "只接受同源拒绝派工",
        csrf: "拒绝派工校验失败",
      },
    );
    if (context instanceof Response) return context;
    const parsed = dispatchInvitationRejectBody.safeParse(context.json);
    if (!parsed.success) {
      return c.json(
        {
          error: "invalid_dispatch_invitation",
          message: "派工邀请版本或拒绝原因无效",
        },
        422,
      );
    }
    try {
      const limited = await applyLeadWriteRateLimit(
        options.sandboxStore,
        context,
        writeRateLimit,
      );
      if (limited) return limited;
      const result = await options.sandboxStore.rejectDispatchInvitation({
        sandboxId: context.sandboxId,
        sessionTokenHash: context.sessionTokenHash,
        invitationId: invitationId.data,
        now: (options.now?.() ?? new Date()).toISOString(),
        ...parsed.data,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = dispatchInvitationDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("dispatch_invitation_reject_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "dispatch_invitation_reject_failed",
          message: "派工拒绝暂时无法提交，请安全重试",
          correlationId,
        },
        503,
      );
    }
  });

  app.post(
    "/engineer/work-orders/:workOrderId/transfer-requests",
    async (c) => {
      const workOrderId = z.uuid().safeParse(c.req.param("workOrderId"));
      if (!workOrderId.success) {
        return c.json(
          { error: "service_visit_not_found", message: "工单不存在" },
          404,
        );
      }
      const context = await prepareLeadJsonWrite(
        c.req.raw,
        getCookie(c, DEMO_SESSION_COOKIE),
        resolveSessionSecret(options.sessionSecret),
        {
          crossOrigin: "只接受同源工程师转派申请",
          csrf: "工程师转派申请校验失败",
        },
      );
      if (context instanceof Response) return context;
      const parsed = serviceVisitTransferRequestBody.safeParse(context.json);
      if (!parsed.success) {
        return c.json(
          { error: "invalid_service_visit", message: "转派申请版本或原因无效" },
          422,
        );
      }
      try {
        const limited = await applyLeadWriteRateLimit(
          options.sandboxStore,
          context,
          writeRateLimit,
        );
        if (limited) return limited;
        const result = await options.sandboxStore.requestWorkOrderTransfer({
          sandboxId: context.sandboxId,
          sessionTokenHash: context.sessionTokenHash,
          workOrderId: workOrderId.data,
          now: (options.now?.() ?? new Date()).toISOString(),
          ...parsed.data,
        });
        c.header("Cache-Control", "private, no-store");
        return c.json(result, result.replayed ? 200 : 201);
      } catch (error) {
        const domainResponse = serviceVisitDomainError(error);
        if (domainResponse) return domainResponse;
        const correlationId = randomUUID();
        console.error("service_transfer_request_failed", {
          correlationId,
          error,
        });
        return c.json(
          {
            error: "service_transfer_request_failed",
            message: "转派申请暂时无法提交，请安全重试",
            correlationId,
          },
          503,
        );
      }
    },
  );

  app.get("/engineer/service-visits/current", async (c) => {
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    const sandboxId = sessionToken
      ? readSessionToken(
          sessionToken,
          resolveSessionSecret(options.sessionSecret),
        )
      : null;
    if (!sessionToken || !sandboxId) {
      return c.json(
        { error: "sandbox_not_found", message: "演示沙箱不存在或已失效" },
        404,
      );
    }
    try {
      const workspace =
        await options.sandboxStore.getEngineerCurrentServiceVisitWorkspace({
          sandboxId,
          sessionTokenHash: hashSessionToken(sessionToken),
          asOf: (options.now?.() ?? new Date()).toISOString(),
        });
      c.header("Cache-Control", "private, no-store");
      return c.json(workspace);
    } catch (error) {
      const domainResponse = serviceVisitDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("engineer_current_service_visit_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "engineer_current_service_visit_failed",
          message: "暂时无法读取当前服务访问",
          correlationId,
        },
        503,
      );
    }
  });

  app.post("/dispatch/work-orders/:workOrderId/visits", async (c) => {
    const workOrderId = z.uuid().safeParse(c.req.param("workOrderId"));
    if (!workOrderId.success) {
      return c.json(
        { error: "service_visit_not_found", message: "工单不存在" },
        404,
      );
    }
    const context = await prepareLeadJsonWrite(
      c.req.raw,
      getCookie(c, DEMO_SESSION_COOKIE),
      resolveSessionSecret(options.sessionSecret),
      {
        crossOrigin: "只接受同源服务访问排期",
        csrf: "服务访问排期校验失败",
      },
    );
    if (context instanceof Response) return context;
    const parsed = serviceVisitScheduleBody.safeParse(context.json);
    if (!parsed.success) {
      return c.json(
        { error: "invalid_service_visit", message: "服务访问排期字段无效" },
        422,
      );
    }
    try {
      const limited = await applyLeadWriteRateLimit(
        options.sandboxStore,
        context,
        writeRateLimit,
      );
      if (limited) return limited;
      const result = await options.sandboxStore.scheduleServiceVisit({
        sandboxId: context.sandboxId,
        sessionTokenHash: context.sessionTokenHash,
        workOrderId: workOrderId.data,
        now: (options.now?.() ?? new Date()).toISOString(),
        ...parsed.data,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result, result.replayed ? 200 : 201);
    } catch (error) {
      const domainResponse = serviceVisitDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("service_visit_schedule_failed", { correlationId, error });
      return c.json(
        {
          error: "service_visit_schedule_failed",
          message: "服务访问暂时无法安排，请安全重试",
          correlationId,
        },
        503,
      );
    }
  });

  app.post("/dispatch/work-orders/:workOrderId/transfer", async (c) => {
    const workOrderId = z.uuid().safeParse(c.req.param("workOrderId"));
    if (!workOrderId.success) {
      return c.json(
        { error: "service_visit_not_found", message: "工单不存在" },
        404,
      );
    }
    const context = await prepareLeadJsonWrite(
      c.req.raw,
      getCookie(c, DEMO_SESSION_COOKIE),
      resolveSessionSecret(options.sessionSecret),
      { crossOrigin: "只接受同源服务转派", csrf: "服务转派校验失败" },
    );
    if (context instanceof Response) return context;
    const parsed = serviceVisitTransferRequestBody.safeParse(context.json);
    if (!parsed.success) {
      return c.json(
        { error: "invalid_service_visit", message: "服务转派版本或原因无效" },
        422,
      );
    }
    try {
      const limited = await applyLeadWriteRateLimit(
        options.sandboxStore,
        context,
        writeRateLimit,
      );
      if (limited) return limited;
      const result = await options.sandboxStore.transferWorkOrder({
        sandboxId: context.sandboxId,
        sessionTokenHash: context.sessionTokenHash,
        workOrderId: workOrderId.data,
        now: (options.now?.() ?? new Date()).toISOString(),
        ...parsed.data,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = serviceVisitDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("service_work_order_transfer_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "service_work_order_transfer_failed",
          message: "服务转派暂时无法提交，请安全重试",
          correlationId,
        },
        503,
      );
    }
  });

  app.post("/engineer/service-visits/:visitId/arrive", async (c) => {
    const visitId = z.uuid().safeParse(c.req.param("visitId"));
    if (!visitId.success) {
      return c.json(
        { error: "service_visit_not_found", message: "服务访问不存在" },
        404,
      );
    }
    const context = await prepareLeadJsonWrite(
      c.req.raw,
      getCookie(c, DEMO_SESSION_COOKIE),
      resolveSessionSecret(options.sessionSecret),
      { crossOrigin: "只接受同源服务访问到场", csrf: "服务访问到场校验失败" },
    );
    if (context instanceof Response) return context;
    const parsed = serviceVisitCommandBody.safeParse(context.json);
    if (!parsed.success) {
      return c.json(
        { error: "invalid_service_visit", message: "服务访问版本无效" },
        422,
      );
    }
    try {
      const limited = await applyLeadWriteRateLimit(
        options.sandboxStore,
        context,
        writeRateLimit,
      );
      if (limited) return limited;
      const result = await options.sandboxStore.recordServiceVisitArrival({
        sandboxId: context.sandboxId,
        sessionTokenHash: context.sessionTokenHash,
        visitId: visitId.data,
        now: (options.now?.() ?? new Date()).toISOString(),
        ...parsed.data,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = serviceVisitDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("service_visit_arrival_failed", { correlationId, error });
      return c.json(
        {
          error: "service_visit_arrival_failed",
          message: "到场记录暂时无法提交，请安全重试",
          correlationId,
        },
        503,
      );
    }
  });

  app.post("/engineer/service-visits/:visitId/depart", async (c) => {
    const visitId = z.uuid().safeParse(c.req.param("visitId"));
    if (!visitId.success) {
      return c.json(
        { error: "service_visit_not_found", message: "服务访问不存在" },
        404,
      );
    }
    const context = await prepareLeadJsonWrite(
      c.req.raw,
      getCookie(c, DEMO_SESSION_COOKIE),
      resolveSessionSecret(options.sessionSecret),
      { crossOrigin: "只接受同源服务访问离场", csrf: "服务访问离场校验失败" },
    );
    if (context instanceof Response) return context;
    const parsed = serviceVisitCommandBody.safeParse(context.json);
    if (!parsed.success) {
      return c.json(
        { error: "invalid_service_visit", message: "服务访问版本无效" },
        422,
      );
    }
    try {
      const limited = await applyLeadWriteRateLimit(
        options.sandboxStore,
        context,
        writeRateLimit,
      );
      if (limited) return limited;
      const result = await options.sandboxStore.recordServiceVisitDeparture({
        sandboxId: context.sandboxId,
        sessionTokenHash: context.sessionTokenHash,
        visitId: visitId.data,
        now: (options.now?.() ?? new Date()).toISOString(),
        ...parsed.data,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = serviceVisitDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("service_visit_departure_failed", { correlationId, error });
      return c.json(
        {
          error: "service_visit_departure_failed",
          message: "离场记录暂时无法提交，请安全重试",
          correlationId,
        },
        503,
      );
    }
  });

  app.post(
    "/engineer/service-visits/:visitId/physical-isolations",
    async (c) => {
      const visitId = z.uuid().safeParse(c.req.param("visitId"));
      if (!visitId.success) {
        return c.json(
          { error: "service_visit_not_found", message: "服务访问不存在" },
          404,
        );
      }
      const context = await prepareLeadJsonWrite(
        c.req.raw,
        getCookie(c, DEMO_SESSION_COOKIE),
        resolveSessionSecret(options.sessionSecret),
        {
          crossOrigin: "只接受同源物理隔离记录",
          csrf: "物理隔离记录校验失败",
        },
      );
      if (context instanceof Response) return context;
      const parsed = physicalIsolationBody.safeParse(context.json);
      if (!parsed.success) {
        return c.json(
          {
            error: "invalid_service_visit",
            message: "物理隔离步骤、方法、版本或修正说明无效",
          },
          422,
        );
      }
      const processedAttachments = await processPhysicalIsolationAttachments(
        parsed.data.attachments,
      );
      if (!processedAttachments.ok) {
        return c.json(
          {
            error: processedAttachments.error,
            message: processedAttachments.message,
          },
          processedAttachments.status,
        );
      }
      try {
        const limited = await applyLeadWriteRateLimit(
          options.sandboxStore,
          context,
          writeRateLimit,
        );
        if (limited) return limited;
        const result =
          await options.sandboxStore.submitServiceVisitPhysicalIsolation({
            sandboxId: context.sandboxId,
            sessionTokenHash: context.sessionTokenHash,
            visitId: visitId.data,
            now: (options.now?.() ?? new Date()).toISOString(),
            ...parsed.data,
            attachments: processedAttachments.attachments,
          });
        c.header("Cache-Control", "private, no-store");
        return c.json(result, result.replayed ? 200 : 201);
      } catch (error) {
        const domainResponse = serviceVisitDomainError(error);
        if (domainResponse) return domainResponse;
        const correlationId = randomUUID();
        // 隔离附件的字节会作为受控 SQL 命令参数传递；数据库驱动异常可能
        // 将参数附在 error 上。日志只留稳定分类与关联号，绝不序列化异常
        // 对象、请求体或任何私有证据内容。
        console.error("physical_isolation_submit_failed", {
          correlationId,
          errorCategory: "unmapped_store_error",
        });
        return c.json(
          {
            error: "physical_isolation_submit_failed",
            message: "物理隔离暂时无法正式记录，请使用相同幂等键安全重试",
            correlationId,
          },
          503,
        );
      }
    },
  );

  app.post("/engineer/service-visits/:visitId/diagnoses", async (c) => {
    const visitId = z.uuid().safeParse(c.req.param("visitId"));
    if (!visitId.success) {
      return c.json(
        { error: "service_visit_not_found", message: "服务访问不存在" },
        404,
      );
    }
    const context = await prepareLeadJsonWrite(
      c.req.raw,
      getCookie(c, DEMO_SESSION_COOKIE),
      resolveSessionSecret(options.sessionSecret),
      { crossOrigin: "只接受同源诊断记录", csrf: "诊断记录校验失败" },
    );
    if (context instanceof Response) return context;
    const parsed = serviceVisitDiagnosisBody.safeParse(context.json);
    if (!parsed.success) {
      return c.json(
        {
          error: "invalid_service_visit",
          message: "诊断结论、故障原因、检查步骤或证据无效",
        },
        422,
      );
    }
    try {
      const limited = await applyLeadWriteRateLimit(
        options.sandboxStore,
        context,
        writeRateLimit,
      );
      if (limited) return limited;
      const result = await options.sandboxStore.submitServiceVisitDiagnosis({
        sandboxId: context.sandboxId,
        sessionTokenHash: context.sessionTokenHash,
        visitId: visitId.data,
        now: (options.now?.() ?? new Date()).toISOString(),
        ...parsed.data,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result, result.replayed ? 200 : 201);
    } catch (error) {
      const domainResponse = serviceVisitDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("service_visit_diagnosis_submit_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "service_visit_diagnosis_submit_failed",
          message: "诊断暂时无法正式记录，请使用相同幂等键安全重试",
          correlationId,
        },
        503,
      );
    }
  });

  app.post(
    "/engineer/service-visits/:visitId/temporary-restoration-proposals",
    async (c) => {
      const visitId = z.uuid().safeParse(c.req.param("visitId"));
      if (!visitId.success) {
        return c.json(
          { error: "service_visit_not_found", message: "服务访问不存在" },
          404,
        );
      }
      const context = await prepareLeadJsonWrite(
        c.req.raw,
        getCookie(c, DEMO_SESSION_COOKIE),
        resolveSessionSecret(options.sessionSecret),
        {
          crossOrigin: "只接受同源临时恢复方案提议",
          csrf: "临时恢复方案提议校验失败",
        },
      );
      if (context instanceof Response) return context;
      const parsed = temporaryRestorationProposalBody.safeParse(context.json);
      if (!parsed.success) {
        return c.json(
          {
            error: "invalid_temporary_restoration",
            message: "临时恢复方案的设备范围、安全边界、有效范围或证据无效",
          },
          422,
        );
      }
      try {
        const limited = await applyLeadWriteRateLimit(
          options.sandboxStore,
          context,
          writeRateLimit,
        );
        if (limited) return limited;
        const result = await options.sandboxStore.proposeTemporaryRestoration({
          sandboxId: context.sandboxId,
          sessionTokenHash: context.sessionTokenHash,
          visitId: visitId.data,
          now: (options.now?.() ?? new Date()).toISOString(),
          ...parsed.data,
        });
        c.header("Cache-Control", "private, no-store");
        return c.json(result, result.replayed ? 200 : 201);
      } catch (error) {
        const domainResponse = serviceRequestDomainError(
          error,
          "service_request_not_found",
        );
        if (domainResponse) return domainResponse;
        const correlationId = randomUUID();
        console.error("temporary_restoration_proposal_failed", {
          correlationId,
          error,
        });
        return c.json(
          {
            error: "temporary_restoration_proposal_failed",
            message: "临时恢复方案暂时无法提交，请安全重试",
            correlationId,
          },
          503,
        );
      }
    },
  );

  app.get("/physical-isolation-attachments/:attachmentId", async (c) => {
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    const sandboxId = sessionToken
      ? readSessionToken(
          sessionToken,
          resolveSessionSecret(options.sessionSecret),
        )
      : null;
    const attachmentId = z.uuid().safeParse(c.req.param("attachmentId"));
    if (!sessionToken || !sandboxId || !attachmentId.success) {
      return c.json(
        {
          error: "attachment_not_found",
          message: "隔离证据不存在或不在当前身份可见范围内",
        },
        404,
      );
    }
    try {
      const file =
        await options.sandboxStore.getServiceVisitPhysicalIsolationAttachment({
          sandboxId,
          sessionTokenHash: hashSessionToken(sessionToken),
          attachmentId: attachmentId.data,
          asOf: (options.now?.() ?? new Date()).toISOString(),
        });
      if (!file) {
        return c.json(
          {
            error: "attachment_not_found",
            message: "隔离证据不存在或不在当前身份可见范围内",
          },
          404,
        );
      }
      c.header("Cache-Control", "private, no-store");
      c.header("Content-Type", file.attachment.contentType);
      c.header("Content-Length", String(file.bytes.byteLength));
      if (file.attachment.contentType === "application/pdf") {
        c.header(
          "Content-Disposition",
          `attachment; filename*=UTF-8''${encodeURIComponent(file.attachment.fileName)}`,
        );
      }
      const body = file.bytes.buffer.slice(
        file.bytes.byteOffset,
        file.bytes.byteOffset + file.bytes.byteLength,
      ) as ArrayBuffer;
      return c.body(body);
    } catch {
      const correlationId = randomUUID();
      // 读取路径的数据库驱动异常同样可能携带 file_base64 或查询参数；
      // 不能因为下载失败把私有证据扩散到应用日志。
      console.error("physical_isolation_attachment_read_failed", {
        correlationId,
        errorCategory: "unmapped_attachment_read_error",
      });
      return c.json(
        {
          error: "attachment_read_failed",
          message: "隔离证据暂时无法读取",
          correlationId,
        },
        503,
      );
    }
  });

  app.post("/sla/service-requests/:requestId/pauses", async (c) => {
    const requestId = z.uuid().safeParse(c.req.param("requestId"));
    if (!requestId.success) {
      return c.json(
        { error: "service_request_not_found", message: "服务请求不存在" },
        404,
      );
    }
    const context = await prepareLeadJsonWrite(
      c.req.raw,
      getCookie(c, DEMO_SESSION_COOKIE),
      resolveSessionSecret(options.sessionSecret),
      {
        crossOrigin: "只接受同源 SLA 暂停申请",
        csrf: "SLA 暂停申请校验失败",
      },
    );
    if (context instanceof Response) return context;
    const parsed = proposeServiceSlaPauseBody.safeParse(context.json);
    if (!parsed.success) {
      return c.json(
        {
          error: "invalid_sla_pause",
          message:
            "只允许客户进入/改期、付费维修决定或外部供电故障形成有据暂停",
        },
        422,
      );
    }
    try {
      const limited = await applyLeadWriteRateLimit(
        options.sandboxStore,
        context,
        writeRateLimit,
      );
      if (limited) return limited;
      const result = await options.sandboxStore.proposeServiceSlaPause({
        sandboxId: context.sandboxId,
        sessionTokenHash: context.sessionTokenHash,
        requestId: requestId.data,
        now: (options.now?.() ?? new Date()).toISOString(),
        ...parsed.data,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result, result.replayed ? 200 : 201);
    } catch (error) {
      const domainResponse = serviceRequestDomainError(
        error,
        "service_request_not_found",
      );
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("service_sla_pause_proposal_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "service_sla_pause_proposal_failed",
          message: "恢复 SLA 暂停申请暂时无法提交，请安全重试",
          correlationId,
        },
        503,
      );
    }
  });

  app.post("/sla/pauses/:pauseId/commands/:command", async (c) => {
    const pauseId = z.uuid().safeParse(c.req.param("pauseId"));
    const command = z
      .enum(["approve", "reject", "end"])
      .safeParse(c.req.param("command"));
    if (!pauseId.success || !command.success) {
      return c.json(
        { error: "sla_pause_not_found", message: "SLA 暂停申请不存在" },
        404,
      );
    }
    const context = await prepareLeadJsonWrite(
      c.req.raw,
      getCookie(c, DEMO_SESSION_COOKIE),
      resolveSessionSecret(options.sessionSecret),
      {
        crossOrigin: "只接受同源 SLA 暂停命令",
        csrf: "SLA 暂停命令校验失败",
      },
    );
    if (context instanceof Response) return context;
    const parsed = (
      command.data === "end"
        ? endServiceSlaPauseBody
        : decideServiceSlaPauseBody
    ).safeParse(context.json);
    if (!parsed.success) {
      return c.json(
        { error: "invalid_sla_pause", message: "暂停命令或版本无效" },
        422,
      );
    }
    try {
      const limited = await applyLeadWriteRateLimit(
        options.sandboxStore,
        context,
        writeRateLimit,
      );
      if (limited) return limited;
      const now = (options.now?.() ?? new Date()).toISOString();
      const result =
        command.data === "end"
          ? await options.sandboxStore.endServiceSlaPause({
              sandboxId: context.sandboxId,
              sessionTokenHash: context.sessionTokenHash,
              pauseId: pauseId.data,
              now,
              identityRevision: parsed.data.identityRevision,
              idempotencyKey: parsed.data.idempotencyKey,
              expectedVersion: parsed.data.expectedVersion,
            })
          : await options.sandboxStore.decideServiceSlaPause({
              sandboxId: context.sandboxId,
              sessionTokenHash: context.sessionTokenHash,
              pauseId: pauseId.data,
              now,
              identityRevision: parsed.data.identityRevision,
              idempotencyKey: parsed.data.idempotencyKey,
              expectedVersion: parsed.data.expectedVersion,
              decision: command.data,
              rejectionReason:
                "rejectionReason" in parsed.data &&
                typeof parsed.data.rejectionReason === "string"
                  ? parsed.data.rejectionReason
                  : null,
            });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = serviceRequestDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("service_sla_pause_command_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "service_sla_pause_command_failed",
          message: "SLA 暂停命令暂时无法提交，请安全重试",
          correlationId,
        },
        503,
      );
    }
  });

  app.get("/engineer/remote-service-requests", async (c) => {
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    const sandboxId = sessionToken
      ? readSessionToken(
          sessionToken,
          resolveSessionSecret(options.sessionSecret),
        )
      : null;
    if (!sessionToken || !sandboxId) {
      return c.json(
        { error: "sandbox_not_found", message: "演示沙箱不存在或已失效" },
        404,
      );
    }
    try {
      const workspace =
        await options.sandboxStore.listEngineerRemoteServiceRequests({
          sandboxId,
          sessionTokenHash: hashSessionToken(sessionToken),
          asOf: (options.now?.() ?? new Date()).toISOString(),
        });
      c.header("Cache-Control", "private, no-store");
      return c.json(workspace);
    } catch (error) {
      const domainResponse = serviceRequestDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("engineer_remote_service_list_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "engineer_remote_service_list_failed",
          message: "暂时无法读取远程服务任务",
          correlationId,
        },
        503,
      );
    }
  });

  app.post(
    "/engineer/service-requests/:requestId/remote-records",
    async (c) => {
      const requestId = z.uuid().safeParse(c.req.param("requestId"));
      if (!requestId.success) {
        return c.json(
          { error: "service_request_not_found", message: "服务请求不存在" },
          404,
        );
      }
      const context = await prepareLeadJsonWrite(
        c.req.raw,
        getCookie(c, DEMO_SESSION_COOKIE),
        resolveSessionSecret(options.sessionSecret),
        {
          crossOrigin: "只接受同源远程服务记录",
          csrf: "远程服务记录校验失败",
        },
      );
      if (context instanceof Response) return context;
      const parsed = engineerRemoteServiceRecordBody.safeParse(context.json);
      if (!parsed.success) {
        return c.json(
          {
            error: "invalid_request",
            message: "远程症状、指导步骤、客户反馈、耗时或更正信息无效",
          },
          422,
        );
      }
      try {
        const limited = await applyLeadWriteRateLimit(
          options.sandboxStore,
          context,
          writeRateLimit,
        );
        if (limited) return limited;
        const result =
          await options.sandboxStore.submitEngineerRemoteServiceRecord({
            sandboxId: context.sandboxId,
            sessionTokenHash: context.sessionTokenHash,
            requestId: requestId.data,
            now: (options.now?.() ?? new Date()).toISOString(),
            ...parsed.data,
          });
        c.header("Cache-Control", "private, no-store");
        return c.json(result, 201);
      } catch (error) {
        const domainResponse = serviceRequestDomainError(
          error,
          "service_request_not_found",
        );
        if (domainResponse) return domainResponse;
        const correlationId = randomUUID();
        console.error("engineer_remote_service_record_failed", {
          correlationId,
          error,
        });
        return c.json(
          {
            error: "engineer_remote_service_record_failed",
            message: "远程服务记录暂时无法提交，请安全重试",
            correlationId,
          },
          503,
        );
      }
    },
  );

  app.post(
    "/customer/service-requests/:requestId/paid-repair-plans/:planId/decisions",
    async (c) => {
      const requestId = z.uuid().safeParse(c.req.param("requestId"));
      const planId = z.uuid().safeParse(c.req.param("planId"));
      if (!requestId.success || !planId.success) {
        return c.json(
          { error: "service_request_not_found", message: "付费维修方案不存在" },
          404,
        );
      }
      const context = await prepareLeadJsonWrite(
        c.req.raw,
        getCookie(c, DEMO_SESSION_COOKIE),
        resolveSessionSecret(options.sessionSecret),
        { crossOrigin: "只接受同源维修授权", csrf: "维修授权校验失败" },
      );
      if (context instanceof Response) return context;
      const parsed = decidePaidRepairPlanBody.safeParse(context.json);
      if (!parsed.success) {
        return c.json(
          { error: "invalid_service_request", message: "维修授权字段无效" },
          422,
        );
      }
      try {
        const limited = await applyLeadWriteRateLimit(
          options.sandboxStore,
          context,
          writeRateLimit,
        );
        if (limited) return limited;
        const result = await options.sandboxStore.decidePaidRepairPlan({
          sandboxId: context.sandboxId,
          sessionTokenHash: context.sessionTokenHash,
          requestId: requestId.data,
          planId: planId.data,
          now: (options.now?.() ?? new Date()).toISOString(),
          ...parsed.data,
        });
        c.header("Cache-Control", "private, no-store");
        return c.json(result, result.replayed ? 200 : 201);
      } catch (error) {
        if (error instanceof ServiceRequestVersionMismatchError) {
          const current = await options.sandboxStore.getServiceRequest({
            sandboxId: context.sandboxId,
            sessionTokenHash: context.sessionTokenHash,
            requestId: requestId.data,
            asOf: (options.now?.() ?? new Date()).toISOString(),
          });
          c.header("Cache-Control", "private, no-store");
          return c.json(
            {
              error: "service_request_changed",
              message: error.message,
              current,
            },
            409,
          );
        }
        const domainResponse = serviceRequestDomainError(
          error,
          "service_request_not_found",
        );
        if (domainResponse) return domainResponse;
        const correlationId = randomUUID();
        console.error("paid_repair_plan_decision_failed", {
          correlationId,
          error,
        });
        return c.json(
          {
            error: "paid_repair_plan_decision_failed",
            message: "维修授权暂时无法正式记录，请使用相同幂等键安全重试",
            correlationId,
          },
          503,
        );
      }
    },
  );

  app.post(
    "/customer/service-requests/:requestId/warranty-classification-disputes",
    async (c) => {
      const requestId = z.uuid().safeParse(c.req.param("requestId"));
      if (!requestId.success) {
        return c.json(
          { error: "service_request_not_found", message: "服务请求不存在" },
          404,
        );
      }
      const context = await prepareLeadJsonWrite(
        c.req.raw,
        getCookie(c, DEMO_SESSION_COOKIE),
        resolveSessionSecret(options.sessionSecret),
        { crossOrigin: "只接受同源质保异议", csrf: "质保异议校验失败" },
      );
      if (context instanceof Response) return context;
      const parsed = warrantyClassificationDisputeBody.safeParse(context.json);
      if (!parsed.success) {
        return c.json(
          { error: "invalid_service_request", message: "质保异议字段无效" },
          422,
        );
      }
      try {
        const limited = await applyLeadWriteRateLimit(
          options.sandboxStore,
          context,
          writeRateLimit,
        );
        if (limited) return limited;
        const result =
          await options.sandboxStore.raiseWarrantyClassificationDispute({
            sandboxId: context.sandboxId,
            sessionTokenHash: context.sessionTokenHash,
            requestId: requestId.data,
            now: (options.now?.() ?? new Date()).toISOString(),
            ...parsed.data,
          });
        c.header("Cache-Control", "private, no-store");
        return c.json(result, result.replayed ? 200 : 201);
      } catch (error) {
        const domainResponse = serviceRequestDomainError(
          error,
          "service_request_not_found",
        );
        if (domainResponse) return domainResponse;
        const correlationId = randomUUID();
        console.error("warranty_classification_dispute_failed", {
          correlationId,
          error,
        });
        return c.json(
          {
            error: "warranty_classification_dispute_failed",
            message: "质保异议暂时无法正式记录，请使用相同幂等键安全重试",
            correlationId,
          },
          503,
        );
      }
    },
  );

  app.post(
    "/dispatch/service-requests/:requestId/onsite-fallback",
    async (c) => {
      const requestId = z.uuid().safeParse(c.req.param("requestId"));
      if (!requestId.success) {
        return c.json(
          { error: "service_request_not_found", message: "服务请求不存在" },
          404,
        );
      }
      const context = await prepareLeadJsonWrite(
        c.req.raw,
        getCookie(c, DEMO_SESSION_COOKIE),
        resolveSessionSecret(options.sessionSecret),
        {
          crossOrigin: "只接受同源远程转现场命令",
          csrf: "远程转现场命令校验失败",
        },
      );
      if (context instanceof Response) return context;
      const parsed = dispatchRemoteOnsiteFallbackBody.safeParse(context.json);
      if (!parsed.success) {
        return c.json(
          { error: "invalid_request", message: "转现场原因或版本无效" },
          422,
        );
      }
      try {
        const limited = await applyLeadWriteRateLimit(
          options.sandboxStore,
          context,
          writeRateLimit,
        );
        if (limited) return limited;
        const result =
          await options.sandboxStore.moveRemoteServiceRequestOnsite({
            sandboxId: context.sandboxId,
            sessionTokenHash: context.sessionTokenHash,
            requestId: requestId.data,
            now: (options.now?.() ?? new Date()).toISOString(),
            ...parsed.data,
          });
        c.header("Cache-Control", "private, no-store");
        return c.json(result);
      } catch (error) {
        const domainResponse = serviceRequestDomainError(
          error,
          "service_request_not_found",
        );
        if (domainResponse) return domainResponse;
        const correlationId = randomUUID();
        console.error("remote_service_onsite_fallback_failed", {
          correlationId,
          error,
        });
        return c.json(
          {
            error: "remote_service_onsite_fallback_failed",
            message: "远程服务暂时无法转入现场路径，请安全重试",
            correlationId,
          },
          503,
        );
      }
    },
  );

  app.post(
    "/service-requests/:requestId/temporary-restoration-decision",
    async (c) => {
      const requestId = z.uuid().safeParse(c.req.param("requestId"));
      if (!requestId.success) {
        return c.json(
          { error: "service_request_not_found", message: "服务请求不存在" },
          404,
        );
      }
      const context = await prepareLeadJsonWrite(
        c.req.raw,
        getCookie(c, DEMO_SESSION_COOKIE),
        resolveSessionSecret(options.sessionSecret),
        {
          crossOrigin: "只接受同源临时恢复方案决定",
          csrf: "临时恢复方案决定校验失败",
        },
      );
      if (context instanceof Response) return context;
      const parsed = temporaryRestorationDecisionBody.safeParse(context.json);
      if (!parsed.success) {
        return c.json(
          {
            error: "invalid_temporary_restoration",
            message: "临时恢复方案决定、版本或拒绝原因无效",
          },
          422,
        );
      }
      try {
        const limited = await applyLeadWriteRateLimit(
          options.sandboxStore,
          context,
          writeRateLimit,
        );
        if (limited) return limited;
        const result = await options.sandboxStore.decideTemporaryRestoration({
          sandboxId: context.sandboxId,
          sessionTokenHash: context.sessionTokenHash,
          requestId: requestId.data,
          now: (options.now?.() ?? new Date()).toISOString(),
          ...parsed.data,
          proposalId: parsed.data.proposalId ?? null,
          rejectionReason: parsed.data.rejectionReason ?? null,
        });
        c.header("Cache-Control", "private, no-store");
        return c.json(result);
      } catch (error) {
        const domainResponse = serviceRequestDomainError(
          error,
          "service_request_not_found",
        );
        if (domainResponse) return domainResponse;
        const correlationId = randomUUID();
        console.error("temporary_restoration_decision_failed", {
          correlationId,
          error,
        });
        return c.json(
          {
            error: "temporary_restoration_decision_failed",
            message: "临时恢复方案决定暂时无法提交，请安全重试",
            correlationId,
          },
          503,
        );
      }
    },
  );

  app.post(
    "/service-requests/:requestId/remote-resolution-confirmation",
    async (c) => {
      const requestId = z.uuid().safeParse(c.req.param("requestId"));
      if (!requestId.success) {
        return c.json(
          { error: "service_request_not_found", message: "服务请求不存在" },
          404,
        );
      }
      const context = await prepareLeadJsonWrite(
        c.req.raw,
        getCookie(c, DEMO_SESSION_COOKIE),
        resolveSessionSecret(options.sessionSecret),
        {
          crossOrigin: "只接受同源客户远程恢复确认",
          csrf: "客户远程恢复确认校验失败",
        },
      );
      if (context instanceof Response) return context;
      const parsed = customerRemoteResolutionConfirmationBody.safeParse(
        context.json,
      );
      if (!parsed.success) {
        return c.json(
          { error: "invalid_request", message: "客户确认版本或记录无效" },
          422,
        );
      }
      try {
        const limited = await applyLeadWriteRateLimit(
          options.sandboxStore,
          context,
          writeRateLimit,
        );
        if (limited) return limited;
        const result =
          await options.sandboxStore.confirmCustomerRemoteResolution({
            sandboxId: context.sandboxId,
            sessionTokenHash: context.sessionTokenHash,
            requestId: requestId.data,
            now: (options.now?.() ?? new Date()).toISOString(),
            ...parsed.data,
          });
        c.header("Cache-Control", "private, no-store");
        return c.json(result);
      } catch (error) {
        const domainResponse = serviceRequestDomainError(
          error,
          "service_request_not_found",
        );
        if (domainResponse) return domainResponse;
        const correlationId = randomUUID();
        console.error("customer_remote_resolution_confirmation_failed", {
          correlationId,
          error,
        });
        return c.json(
          {
            error: "customer_remote_resolution_confirmation_failed",
            message: "客户远程恢复确认暂时无法提交，请安全重试",
            correlationId,
          },
          503,
        );
      }
    },
  );

  app.post("/journey", async (c) => {
    if (!sameOrigin(c.req.raw)) {
      return c.json(
        { error: "cross_origin_request", message: "只接受同源导览请求" },
        403,
      );
    }

    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    if (!sessionToken) {
      return c.json(
        { error: "sandbox_not_found", message: "演示沙箱不存在或已失效" },
        404,
      );
    }
    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const sandboxId = readSessionToken(sessionToken, sessionSecret);
    if (!sandboxId) {
      return c.json(
        { error: "sandbox_not_found", message: "演示沙箱不存在或已失效" },
        404,
      );
    }
    if (
      !validateCsrfToken(
        c.req.header("x-weilu-csrf-token"),
        sessionToken,
        sessionSecret,
      )
    ) {
      return c.json(
        { error: "csrf_validation_failed", message: "导览请求校验失败" },
        403,
      );
    }
    if (
      !c.req
        .header("content-type")
        ?.toLowerCase()
        .startsWith("application/json")
    ) {
      return c.json(
        { error: "unsupported_media_type", message: "请求体必须为 JSON" },
        415,
      );
    }

    let json: unknown;
    try {
      json = await c.req.json();
    } catch {
      return c.json(
        { error: "invalid_json", message: "请求体不是有效 JSON" },
        400,
      );
    }
    const parsed = journeyBody.safeParse(json);
    if (!parsed.success) {
      return c.json(
        { error: "invalid_request", message: "导览动作、步骤或版本无效" },
        422,
      );
    }

    const sessionTokenHash = hashSessionToken(sessionToken);
    try {
      const permit = await options.sandboxStore.consumeWritePermit({
        sandboxId,
        sessionTokenHash,
        ...writeRateLimit,
      });
      if (!permit.allowed) {
        const correlationId = randomUUID();
        c.header("Retry-After", String(permit.retryAfterSeconds));
        return c.json(
          {
            error: "write_rate_limited",
            message: `请求过于频繁，请在 ${permit.retryAfterSeconds} 秒后重试`,
            retryAfterSeconds: permit.retryAfterSeconds,
            correlationId,
          },
          429,
        );
      }

      const snapshot = await options.sandboxStore.updateJourney({
        sandboxId,
        sessionTokenHash,
        ...parsed.data,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(
        publicSnapshot(snapshot, createCsrfToken(sessionToken, sessionSecret)),
      );
    } catch (error) {
      if (error instanceof SandboxNotFoundError) {
        return c.json(
          { error: "sandbox_not_found", message: error.message },
          404,
        );
      }
      if (error instanceof JourneyRevisionMismatchError) {
        return c.json(
          { error: "journey_revision_mismatch", message: error.message },
          409,
        );
      }
      if (error instanceof JourneyStepInvalidError) {
        return c.json(
          { error: "invalid_request", message: error.message },
          422,
        );
      }

      const correlationId = randomUUID();
      console.error("journey_update_failed", { correlationId, error });
      return c.json(
        {
          error: "journey_update_failed",
          message: "暂时无法更新导览进度",
          correlationId,
        },
        503,
      );
    }
  });

  app.get("/objects", async (c) => {
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    if (!sessionToken) {
      return c.json(
        { error: "sandbox_session_missing", message: "匿名沙箱会话不存在" },
        401,
      );
    }

    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const sandboxId = readSessionToken(sessionToken, sessionSecret);
    if (!sandboxId) {
      return c.json(
        { error: "sandbox_session_invalid", message: "匿名沙箱会话无效" },
        401,
      );
    }

    try {
      const result = await options.sandboxStore.listObjects({
        sandboxId,
        sessionTokenHash: hashSessionToken(sessionToken),
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      if (error instanceof SandboxNotFoundError) {
        return c.json(
          { error: "sandbox_not_found", message: error.message },
          404,
        );
      }
      const correlationId = randomUUID();
      console.error("object_list_failed", { correlationId, error });
      return c.json(
        {
          error: "object_list_failed",
          message: "暂时无法读取当前身份的对象列表",
          correlationId,
        },
        503,
      );
    }
  });

  app.get("/leads", async (c) => {
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    if (!sessionToken) {
      return c.json(
        { error: "sandbox_session_missing", message: "匿名沙箱会话不存在" },
        401,
      );
    }

    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const sandboxId = readSessionToken(sessionToken, sessionSecret);
    if (!sandboxId) {
      return c.json(
        { error: "sandbox_session_invalid", message: "匿名沙箱会话无效" },
        401,
      );
    }

    const parsed = leadListQuery.safeParse({
      owner: c.req.query("owner"),
      stage: c.req.query("stage"),
      next: c.req.query("next"),
    });
    if (!parsed.success) {
      return c.json(
        { error: "invalid_request", message: "线索筛选条件无效" },
        422,
      );
    }

    try {
      const result = await options.sandboxStore.listLeads({
        sandboxId,
        sessionTokenHash: hashSessionToken(sessionToken),
        ...parsed.data,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      if (error instanceof SandboxNotFoundError) {
        return c.json(
          { error: "sandbox_not_found", message: error.message },
          404,
        );
      }
      if (error instanceof LeadAccessForbiddenError) {
        return c.json(
          { error: "action_forbidden", message: error.message },
          403,
        );
      }
      const correlationId = randomUUID();
      console.error("lead_list_failed", { correlationId, error });
      return c.json(
        {
          error: "lead_list_failed",
          message: "暂时无法读取线索列表",
          correlationId,
        },
        503,
      );
    }
  });

  app.post("/leads", async (c) => {
    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const context = await prepareLeadJsonWrite(
      c.req.raw,
      getCookie(c, DEMO_SESSION_COOKIE),
      sessionSecret,
      {
        crossOrigin: "只接受同源线索创建请求",
        csrf: "线索创建请求校验失败",
      },
    );
    if (context instanceof Response) return context;

    const parsed = createLeadBody.safeParse(context.json);
    if (!parsed.success) {
      return c.json(
        { error: "invalid_request", message: "线索资料或命令标识无效" },
        422,
      );
    }

    try {
      const limited = await applyLeadWriteRateLimit(
        options.sandboxStore,
        context,
        writeRateLimit,
      );
      if (limited) return limited;

      const result = await options.sandboxStore.createLead({
        sandboxId: context.sandboxId,
        sessionTokenHash: context.sessionTokenHash,
        ...parsed.data,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result, result.replayed ? 200 : 201);
    } catch (error) {
      const domainResponse = leadWriteDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("lead_create_failed", { correlationId, error });
      return c.json(
        {
          error: "lead_create_failed",
          message: "线索暂时无法创建，请使用相同幂等键安全重试",
          correlationId,
        },
        503,
      );
    }
  });

  app.get("/leads/:leadId", async (c) => {
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    if (!sessionToken) {
      return c.json(
        { error: "sandbox_session_missing", message: "匿名沙箱会话不存在" },
        401,
      );
    }
    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const sandboxId = readSessionToken(sessionToken, sessionSecret);
    if (!sandboxId) {
      return c.json(
        { error: "sandbox_session_invalid", message: "匿名沙箱会话无效" },
        401,
      );
    }
    const leadId = z.uuid().safeParse(c.req.param("leadId"));
    if (!leadId.success) {
      return c.json(
        {
          error: "lead_not_found",
          message: "线索不存在或不在当前身份可见范围内",
        },
        404,
      );
    }

    try {
      const detail = await options.sandboxStore.getLead({
        sandboxId,
        sessionTokenHash: hashSessionToken(sessionToken),
        leadId: leadId.data,
      });
      if (!detail) {
        return c.json(
          {
            error: "lead_not_found",
            message: "线索不存在或不在当前身份可见范围内",
          },
          404,
        );
      }
      c.header("Cache-Control", "private, no-store");
      return c.json(detail);
    } catch (error) {
      if (error instanceof LeadAccessForbiddenError) {
        return c.json(
          { error: "action_forbidden", message: error.message },
          403,
        );
      }
      if (error instanceof SandboxNotFoundError) {
        return c.json(
          { error: "sandbox_not_found", message: error.message },
          404,
        );
      }
      const correlationId = randomUUID();
      console.error("lead_read_failed", { correlationId, error });
      return c.json(
        {
          error: "lead_read_failed",
          message: "暂时无法读取线索详情",
          correlationId,
        },
        503,
      );
    }
  });

  app.get("/leads/:leadId/conversion-options", async (c) => {
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    if (!sessionToken) {
      return c.json(
        { error: "sandbox_session_missing", message: "匿名沙箱会话不存在" },
        401,
      );
    }
    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const sandboxId = readSessionToken(sessionToken, sessionSecret);
    if (!sandboxId) {
      return c.json(
        { error: "sandbox_session_invalid", message: "匿名沙箱会话无效" },
        401,
      );
    }
    const leadId = z.uuid().safeParse(c.req.param("leadId"));
    const query = leadConversionOptionsQuery.safeParse({
      customerName: c.req.query("customerName"),
      contactName: c.req.query("contactName"),
      siteName: c.req.query("siteName"),
    });
    if (!leadId.success || !query.success) {
      return c.json(
        { error: "invalid_request", message: "线索或相似项查询条件无效" },
        422,
      );
    }

    try {
      const conversionOptions =
        await options.sandboxStore.getLeadConversionOptions({
          sandboxId,
          sessionTokenHash: hashSessionToken(sessionToken),
          leadId: leadId.data,
          ...query.data,
        });
      if (!conversionOptions) {
        return c.json(
          {
            error: "lead_not_found",
            message: "线索不存在或不在当前身份可见范围内",
          },
          404,
        );
      }
      c.header("Cache-Control", "private, no-store");
      return c.json(conversionOptions);
    } catch (error) {
      if (error instanceof LeadAccessForbiddenError) {
        return c.json(
          { error: "action_forbidden", message: error.message },
          403,
        );
      }
      if (error instanceof SandboxNotFoundError) {
        return c.json(
          { error: "sandbox_not_found", message: error.message },
          404,
        );
      }
      const correlationId = randomUUID();
      console.error("lead_conversion_options_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "lead_conversion_options_failed",
          message: "暂时无法读取转化关系与相似项",
          correlationId,
        },
        503,
      );
    }
  });

  app.post("/leads/:leadId/commands/:commandKey", async (c) => {
    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const context = await prepareLeadJsonWrite(
      c.req.raw,
      getCookie(c, DEMO_SESSION_COOKIE),
      sessionSecret,
      {
        crossOrigin: "只接受同源线索命令",
        csrf: "线索命令请求校验失败",
      },
    );
    if (context instanceof Response) return context;

    const leadId = z.uuid().safeParse(c.req.param("leadId"));
    const commandKey = leadCommandKey.safeParse(c.req.param("commandKey"));
    if (!leadId.success || !commandKey.success) {
      return c.json(
        {
          error: "lead_not_found",
          message: "线索不存在或不在当前身份可见范围内",
        },
        404,
      );
    }

    const parsed = leadCommandBodies[commandKey.data].safeParse(context.json);
    if (!parsed.success) {
      return c.json(
        { error: "invalid_request", message: "线索命令资料无效" },
        422,
      );
    }

    const { expectedVersion, identityRevision, idempotencyKey, ...payload } =
      parsed.data;
    try {
      const limited = await applyLeadWriteRateLimit(
        options.sandboxStore,
        context,
        writeRateLimit,
      );
      if (limited) return limited;

      const result =
        commandKey.data === "convert"
          ? await options.sandboxStore.convertLead({
              sandboxId: context.sandboxId,
              sessionTokenHash: context.sessionTokenHash,
              identityRevision,
              leadId: leadId.data,
              expectedVersion,
              idempotencyKey,
              payload,
            })
          : await options.sandboxStore.executeLeadCommand({
              sandboxId: context.sandboxId,
              sessionTokenHash: context.sessionTokenHash,
              identityRevision,
              leadId: leadId.data,
              commandKey: commandKey.data,
              expectedVersion,
              idempotencyKey,
              payload,
            });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = leadWriteDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("lead_command_failed", { correlationId, error });
      return c.json(
        {
          error: "lead_command_failed",
          message: "线索命令暂时无法提交，请使用相同幂等键安全重试",
          correlationId,
        },
        503,
      );
    }
  });

  app.get("/customers", async (c) => {
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    if (!sessionToken) {
      return c.json(
        { error: "sandbox_session_missing", message: "匿名沙箱会话不存在" },
        401,
      );
    }
    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const sandboxId = readSessionToken(sessionToken, sessionSecret);
    if (!sandboxId) {
      return c.json(
        { error: "sandbox_session_invalid", message: "匿名沙箱会话无效" },
        401,
      );
    }
    const query = customerListQuery.safeParse({
      query: c.req.query("query"),
      type: c.req.query("type"),
    });
    if (!query.success) {
      return c.json(
        { error: "invalid_request", message: "客户筛选条件无效" },
        422,
      );
    }

    try {
      const list = await options.sandboxStore.listCustomers({
        sandboxId,
        sessionTokenHash: hashSessionToken(sessionToken),
        query: query.data.query,
        customerType: query.data.type,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(list);
    } catch (error) {
      if (error instanceof CustomerAccessForbiddenError) {
        return c.json(
          { error: "action_forbidden", message: error.message },
          403,
        );
      }
      if (error instanceof SandboxNotFoundError) {
        return c.json(
          { error: "sandbox_not_found", message: error.message },
          404,
        );
      }
      const correlationId = randomUUID();
      console.error("customer_list_failed", { correlationId, error });
      return c.json(
        {
          error: "customer_list_failed",
          message: "暂时无法读取客户列表",
          correlationId,
        },
        503,
      );
    }
  });

  app.post("/customers/:customerKey/portal-invitations", async (c) => {
    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const context = await prepareLeadJsonWrite(
      c.req.raw,
      getCookie(c, DEMO_SESSION_COOKIE),
      sessionSecret,
      {
        crossOrigin: "只接受同源门户邀请请求",
        csrf: "门户邀请请求校验失败",
      },
    );
    if (context instanceof Response) return context;

    const customerKey = z
      .string()
      .regex(/^[a-z0-9-]{3,80}$/)
      .safeParse(c.req.param("customerKey"));
    const parsed = createPortalInvitationBody.safeParse(context.json);
    if (!customerKey.success || !parsed.success) {
      return c.json(
        { error: "invalid_request", message: "门户邀请资料或命令标识无效" },
        422,
      );
    }

    try {
      const limited = await applyLeadWriteRateLimit(
        options.sandboxStore,
        context,
        writeRateLimit,
      );
      if (limited) return limited;

      const invitationToken = createPortalInvitationToken();
      const result = await options.sandboxStore.createPortalInvitation({
        sandboxId: context.sandboxId,
        sessionTokenHash: context.sessionTokenHash,
        customerKey: customerKey.data,
        tokenHash: hashPortalInvitationToken(invitationToken),
        ...parsed.data,
      });
      if (!result.replayed && options.deliverPortalInvitation) {
        try {
          await options.deliverPortalInvitation({
            invitation: result.invitation,
            token: invitationToken,
          });
        } catch {
          const deliveryCorrelationId = randomUUID();
          console.error("portal_invitation_delivery_failed", {
            correlationId: deliveryCorrelationId,
            invitationId: result.invitation.id,
          });
        }
      }
      c.header("Cache-Control", "private, no-store");
      return c.json(result, result.replayed ? 200 : 201);
    } catch (error) {
      if (error instanceof IdentityRevisionMismatchError) {
        return c.json(
          { error: "identity_changed", message: error.message },
          409,
        );
      }
      if (error instanceof PortalIdempotencyMismatchError) {
        return c.json(
          { error: "idempotency_payload_mismatch", message: error.message },
          409,
        );
      }
      if (
        error instanceof PortalInvitationInvalidError ||
        error instanceof PortalUserAlreadyAssignedError
      ) {
        return c.json(
          { error: "portal_invitation_conflict", message: error.message },
          409,
        );
      }
      if (error instanceof PortalAccessForbiddenError) {
        return c.json(
          { error: "action_forbidden", message: error.message },
          403,
        );
      }
      if (error instanceof PortalCustomerNotFoundError) {
        return c.json(
          { error: "customer_not_found", message: error.message },
          404,
        );
      }
      if (error instanceof SandboxNotFoundError) {
        return c.json(
          { error: "sandbox_not_found", message: error.message },
          404,
        );
      }
      const correlationId = randomUUID();
      console.error("portal_invitation_create_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "portal_invitation_create_failed",
          message: "门户邀请暂时无法创建，请使用相同幂等键安全重试",
          correlationId,
        },
        503,
      );
    }
  });

  app.post("/portal-invitations/accept", async (c) => {
    if (!sameOrigin(c.req.raw)) {
      return c.json(
        {
          error: "cross_origin_request",
          message: "只接受同源门户邀请接受请求",
        },
        403,
      );
    }
    if (
      !c.req
        .header("content-type")
        ?.toLowerCase()
        .startsWith("application/json")
    ) {
      return c.json(
        { error: "unsupported_media_type", message: "请求体必须为 JSON" },
        415,
      );
    }

    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json(
        { error: "invalid_json", message: "请求体不是有效 JSON" },
        400,
      );
    }
    const parsed = acceptPortalInvitationBody.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: "invalid_request", message: "门户邀请令牌或命令标识无效" },
        422,
      );
    }

    try {
      const tokenHash = hashPortalInvitationToken(parsed.data.token);
      const permit = await options.sandboxStore.consumePortalInvitationPermit({
        sandboxId: parsed.data.sandboxId,
        ...portalInvitationRateLimit,
      });
      if (!permit.allowed) {
        const correlationId = randomUUID();
        c.header("Cache-Control", "private, no-store");
        c.header("Retry-After", String(permit.retryAfterSeconds));
        return c.json(
          {
            error: "write_rate_limited",
            message: `请求过于频繁，请在 ${permit.retryAfterSeconds} 秒后重试`,
            retryAfterSeconds: permit.retryAfterSeconds,
            correlationId,
          },
          429,
        );
      }

      const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
      if (sessionToken) {
        const sessionSecret = resolveSessionSecret(options.sessionSecret);
        const sessionSandboxId = readSessionToken(sessionToken, sessionSecret);
        if (sessionSandboxId === parsed.data.sandboxId) {
          await options.sandboxStore.recordPortalInvitationAcceptanceDenial({
            sandboxId: parsed.data.sandboxId,
            sessionTokenHash: hashSessionToken(sessionToken),
            customerKey: parsed.data.customerKey,
            tokenHash,
          });
        }
        c.header("Cache-Control", "private, no-store");
        return c.json(
          {
            error: "action_forbidden",
            message: "登录中的演示身份不能代替受邀人接受门户邀请",
          },
          403,
        );
      }

      const result = await options.sandboxStore.acceptPortalInvitation({
        sandboxId: parsed.data.sandboxId,
        customerKey: parsed.data.customerKey,
        idempotencyKey: parsed.data.idempotencyKey,
        tokenHash,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result, result.replayed ? 200 : 201);
    } catch (error) {
      if (error instanceof PortalInvitationNotFoundError) {
        return c.json(
          { error: "invitation_not_found", message: error.message },
          404,
        );
      }
      if (error instanceof PortalInvitationExpiredError) {
        return c.json(
          { error: "invitation_expired", message: error.message },
          410,
        );
      }
      if (error instanceof PortalInvitationUnavailableError) {
        return c.json(
          {
            error: error.message.includes("接受")
              ? "invitation_already_accepted"
              : "invitation_revoked",
            message: error.message,
          },
          409,
        );
      }
      if (
        error instanceof PortalIdempotencyMismatchError ||
        error instanceof PortalUserAlreadyAssignedError
      ) {
        return c.json(
          { error: "portal_invitation_conflict", message: error.message },
          409,
        );
      }
      if (error instanceof SandboxNotFoundError) {
        return c.json(
          { error: "sandbox_not_found", message: error.message },
          404,
        );
      }
      const correlationId = randomUUID();
      console.error("portal_invitation_accept_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "portal_invitation_accept_failed",
          message: "门户邀请暂时无法接受，请使用相同幂等键安全重试",
          correlationId,
        },
        503,
      );
    }
  });

  app.post(
    "/customers/:customerKey/portal-invitations/:invitationId/commands/revoke",
    async (c) => {
      const sessionSecret = resolveSessionSecret(options.sessionSecret);
      const context = await prepareLeadJsonWrite(
        c.req.raw,
        getCookie(c, DEMO_SESSION_COOKIE),
        sessionSecret,
        {
          crossOrigin: "只接受同源门户邀请撤销请求",
          csrf: "门户邀请撤销请求校验失败",
        },
      );
      if (context instanceof Response) return context;

      const customerKey = z
        .string()
        .regex(/^[a-z0-9-]{3,80}$/)
        .safeParse(c.req.param("customerKey"));
      const invitationId = z.uuid().safeParse(c.req.param("invitationId"));
      const parsed = portalVersionedCommandBody.safeParse(context.json);
      if (!customerKey.success || !invitationId.success || !parsed.success) {
        return c.json(
          { error: "invalid_request", message: "门户邀请撤销命令无效" },
          422,
        );
      }

      try {
        const limited = await applyLeadWriteRateLimit(
          options.sandboxStore,
          context,
          writeRateLimit,
        );
        if (limited) return limited;

        const result = await options.sandboxStore.revokePortalInvitation({
          sandboxId: context.sandboxId,
          sessionTokenHash: context.sessionTokenHash,
          customerKey: customerKey.data,
          invitationId: invitationId.data,
          ...parsed.data,
        });
        c.header("Cache-Control", "private, no-store");
        return c.json(result);
      } catch (error) {
        if (error instanceof IdentityRevisionMismatchError) {
          return c.json(
            { error: "identity_changed", message: error.message },
            409,
          );
        }
        if (error instanceof ObjectVersionMismatchError) {
          return c.json(
            { error: "version_conflict", message: error.message },
            409,
          );
        }
        if (error instanceof PortalInvitationNotFoundError) {
          return c.json(
            { error: "invitation_not_found", message: error.message },
            404,
          );
        }
        if (error instanceof PortalInvitationExpiredError) {
          return c.json(
            { error: "invitation_expired", message: error.message },
            410,
          );
        }
        if (error instanceof PortalInvitationUnavailableError) {
          return c.json(
            { error: "invitation_unavailable", message: error.message },
            409,
          );
        }
        if (error instanceof PortalIdempotencyMismatchError) {
          return c.json(
            { error: "idempotency_payload_mismatch", message: error.message },
            409,
          );
        }
        if (error instanceof PortalAccessForbiddenError) {
          return c.json(
            { error: "action_forbidden", message: error.message },
            403,
          );
        }
        if (error instanceof SandboxNotFoundError) {
          return c.json(
            { error: "sandbox_not_found", message: error.message },
            404,
          );
        }
        const correlationId = randomUUID();
        console.error("portal_invitation_revoke_failed", {
          correlationId,
          error,
        });
        return c.json(
          {
            error: "portal_invitation_revoke_failed",
            message: "门户邀请暂时无法撤销，请安全重试",
            correlationId,
          },
          503,
        );
      }
    },
  );

  app.get("/customers/:customerKey/portal-access", async (c) => {
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    if (!sessionToken) {
      return c.json(
        { error: "sandbox_session_missing", message: "匿名沙箱会话不存在" },
        401,
      );
    }
    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const sandboxId = readSessionToken(sessionToken, sessionSecret);
    if (!sandboxId) {
      return c.json(
        { error: "sandbox_session_invalid", message: "匿名沙箱会话无效" },
        401,
      );
    }
    const customerKey = z
      .string()
      .regex(/^[a-z0-9-]{3,80}$/)
      .safeParse(c.req.param("customerKey"));
    if (!customerKey.success) {
      return c.json(
        {
          error: "customer_not_found",
          message: "客户不存在或不在当前身份可见范围内",
        },
        404,
      );
    }

    try {
      const access = await options.sandboxStore.getCustomerPortalAccess({
        sandboxId,
        sessionTokenHash: hashSessionToken(sessionToken),
        customerKey: customerKey.data,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(access);
    } catch (error) {
      if (error instanceof PortalAccessForbiddenError) {
        return c.json(
          { error: "action_forbidden", message: error.message },
          403,
        );
      }
      if (error instanceof PortalCustomerNotFoundError) {
        return c.json(
          { error: "customer_not_found", message: error.message },
          404,
        );
      }
      if (error instanceof SandboxNotFoundError) {
        return c.json(
          { error: "sandbox_not_found", message: error.message },
          404,
        );
      }
      const correlationId = randomUUID();
      console.error("customer_portal_access_read_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "customer_portal_access_read_failed",
          message: "暂时无法读取客户成员与邀请",
          correlationId,
        },
        503,
      );
    }
  });

  app.post(
    "/customers/:customerKey/portal-memberships/:membershipId/commands/deactivate",
    async (c) => {
      const sessionSecret = resolveSessionSecret(options.sessionSecret);
      const context = await prepareLeadJsonWrite(
        c.req.raw,
        getCookie(c, DEMO_SESSION_COOKIE),
        sessionSecret,
        {
          crossOrigin: "只接受同源客户成员停用请求",
          csrf: "客户成员停用请求校验失败",
        },
      );
      if (context instanceof Response) return context;

      const customerKey = z
        .string()
        .regex(/^[a-z0-9-]{3,80}$/)
        .safeParse(c.req.param("customerKey"));
      const membershipId = z.uuid().safeParse(c.req.param("membershipId"));
      const parsed = deactivatePortalMembershipBody.safeParse(context.json);
      if (!customerKey.success || !membershipId.success || !parsed.success) {
        return c.json(
          { error: "invalid_request", message: "客户成员停用命令无效" },
          422,
        );
      }

      try {
        const limited = await applyLeadWriteRateLimit(
          options.sandboxStore,
          context,
          writeRateLimit,
        );
        if (limited) return limited;

        const result = await options.sandboxStore.deactivatePortalMembership({
          sandboxId: context.sandboxId,
          sessionTokenHash: context.sessionTokenHash,
          customerKey: customerKey.data,
          membershipId: membershipId.data,
          ...parsed.data,
        });
        c.header("Cache-Control", "private, no-store");
        return c.json(result);
      } catch (error) {
        if (error instanceof IdentityRevisionMismatchError) {
          return c.json(
            { error: "identity_changed", message: error.message },
            409,
          );
        }
        if (error instanceof ObjectVersionMismatchError) {
          return c.json(
            { error: "version_conflict", message: error.message },
            409,
          );
        }
        if (error instanceof PortalMembershipNotFoundError) {
          return c.json(
            { error: "membership_not_found", message: error.message },
            404,
          );
        }
        if (error instanceof PortalMembershipUnavailableError) {
          return c.json(
            { error: "membership_inactive", message: error.message },
            409,
          );
        }
        if (error instanceof LastPortalAdministratorError) {
          return c.json(
            { error: "last_administrator_required", message: error.message },
            409,
          );
        }
        if (error instanceof PortalIdempotencyMismatchError) {
          return c.json(
            { error: "idempotency_payload_mismatch", message: error.message },
            409,
          );
        }
        if (error instanceof PortalAccessForbiddenError) {
          return c.json(
            { error: "action_forbidden", message: error.message },
            403,
          );
        }
        if (error instanceof SandboxNotFoundError) {
          return c.json(
            { error: "sandbox_not_found", message: error.message },
            404,
          );
        }
        const correlationId = randomUUID();
        console.error("portal_membership_deactivate_failed", {
          correlationId,
          error,
        });
        return c.json(
          {
            error: "portal_membership_deactivate_failed",
            message: "客户成员暂时无法停用，请安全重试",
            correlationId,
          },
          503,
        );
      }
    },
  );

  app.get("/customers/:customerKey", async (c) => {
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    if (!sessionToken) {
      return c.json(
        { error: "sandbox_session_missing", message: "匿名沙箱会话不存在" },
        401,
      );
    }
    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const sandboxId = readSessionToken(sessionToken, sessionSecret);
    if (!sandboxId) {
      return c.json(
        { error: "sandbox_session_invalid", message: "匿名沙箱会话无效" },
        401,
      );
    }
    const customerKey = z
      .string()
      .regex(/^[a-z0-9-]{3,80}$/)
      .safeParse(c.req.param("customerKey"));
    if (!customerKey.success) {
      return c.json(
        {
          error: "customer_not_found",
          message: "客户不存在或不在当前身份可见范围内",
        },
        404,
      );
    }

    try {
      const detail = await options.sandboxStore.getCustomer({
        sandboxId,
        sessionTokenHash: hashSessionToken(sessionToken),
        customerKey: customerKey.data,
      });
      if (!detail) {
        return c.json(
          {
            error: "customer_not_found",
            message: "客户不存在或不在当前身份可见范围内",
          },
          404,
        );
      }
      c.header("Cache-Control", "private, no-store");
      return c.json(detail);
    } catch (error) {
      if (error instanceof CustomerAccessForbiddenError) {
        return c.json(
          { error: "action_forbidden", message: error.message },
          403,
        );
      }
      if (error instanceof SandboxNotFoundError) {
        return c.json(
          { error: "sandbox_not_found", message: error.message },
          404,
        );
      }
      const correlationId = randomUUID();
      console.error("customer_read_failed", { correlationId, error });
      return c.json(
        {
          error: "customer_read_failed",
          message: "暂时无法读取客户事实详情",
          correlationId,
        },
        503,
      );
    }
  });

  app.get("/service-contracts", async (c) => {
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    if (!sessionToken) {
      return c.json(
        { error: "sandbox_session_missing", message: "匿名沙箱会话不存在" },
        401,
      );
    }
    const sandboxId = readSessionToken(
      sessionToken,
      resolveSessionSecret(options.sessionSecret),
    );
    if (!sandboxId) {
      return c.json(
        { error: "sandbox_session_invalid", message: "匿名沙箱会话无效" },
        401,
      );
    }
    try {
      const result = await options.sandboxStore.listServiceContracts({
        sandboxId,
        sessionTokenHash: hashSessionToken(sessionToken),
        asOf: (options.now?.() ?? new Date()).toISOString(),
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = serviceContractDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("service_contract_list_failed", { correlationId, error });
      return c.json(
        {
          error: "service_contract_list_failed",
          message: "暂时无法读取服务合同与当前权益",
          correlationId,
        },
        503,
      );
    }
  });

  app.get("/service-requests", async (c) => {
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    if (!sessionToken) {
      return c.json(
        { error: "sandbox_session_missing", message: "匿名沙箱会话不存在" },
        401,
      );
    }
    const sandboxId = readSessionToken(
      sessionToken,
      resolveSessionSecret(options.sessionSecret),
    );
    if (!sandboxId) {
      return c.json(
        { error: "sandbox_session_invalid", message: "匿名沙箱会话无效" },
        401,
      );
    }
    try {
      const result = await options.sandboxStore.listServiceRequests({
        sandboxId,
        sessionTokenHash: hashSessionToken(sessionToken),
        asOf: (options.now?.() ?? new Date()).toISOString(),
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = serviceRequestDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("service_request_list_failed", { correlationId, error });
      return c.json(
        {
          error: "service_request_list_failed",
          message: "暂时无法读取客户站点、设备与服务请求",
          correlationId,
        },
        503,
      );
    }
  });

  app.get("/dispatch/service-requests", async (c) => {
    const filter = z
      .enum(["all", "safety", "sla_risk", "business_blocked"])
      .safeParse(c.req.query("filter") ?? "all");
    if (!filter.success) {
      return c.json(
        { error: "invalid_request", message: "调度队列筛选条件无效" },
        422,
      );
    }
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    const sandboxId = sessionToken
      ? readSessionToken(
          sessionToken,
          resolveSessionSecret(options.sessionSecret),
        )
      : null;
    if (!sessionToken || !sandboxId) {
      return c.json(
        { error: "sandbox_not_found", message: "演示沙箱不存在或已失效" },
        404,
      );
    }
    try {
      const queue = await options.sandboxStore.listDispatchTriageQueue({
        sandboxId,
        sessionTokenHash: hashSessionToken(sessionToken),
        filter: filter.data,
        asOf: (options.now?.() ?? new Date()).toISOString(),
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(queue);
    } catch (error) {
      const domainResponse = serviceRequestDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("dispatch_triage_queue_failed", { correlationId, error });
      return c.json(
        {
          error: "dispatch_triage_queue_failed",
          message: "暂时无法读取调度分诊队列",
          correlationId,
        },
        503,
      );
    }
  });

  app.get("/sla/supervision", async (c) => {
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    const sandboxId = sessionToken
      ? readSessionToken(
          sessionToken,
          resolveSessionSecret(options.sessionSecret),
        )
      : null;
    if (!sessionToken || !sandboxId) {
      return c.json(
        { error: "sandbox_not_found", message: "演示沙箱不存在或已失效" },
        404,
      );
    }
    try {
      const result = await options.sandboxStore.getSlaSupervision({
        sandboxId,
        sessionTokenHash: hashSessionToken(sessionToken),
        asOf: (options.now?.() ?? new Date()).toISOString(),
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = serviceRequestDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("sla_supervision_failed", { correlationId, error });
      return c.json(
        {
          error: "sla_supervision_failed",
          message: "暂时无法读取安全与 SLA 监督事实",
          correlationId,
        },
        503,
      );
    }
  });

  app.get("/supervisor/warranty-classifications", async (c) => {
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    const sandboxId = sessionToken
      ? readSessionToken(
          sessionToken,
          resolveSessionSecret(options.sessionSecret),
        )
      : null;
    if (!sessionToken || !sandboxId) {
      return c.json(
        { error: "sandbox_not_found", message: "演示沙箱不存在或已失效" },
        404,
      );
    }
    try {
      const workspace =
        await options.sandboxStore.getWarrantyClassificationWorkspace({
          sandboxId,
          sessionTokenHash: hashSessionToken(sessionToken),
          asOf: (options.now?.() ?? new Date()).toISOString(),
        });
      c.header("Cache-Control", "private, no-store");
      return c.json(workspace);
    } catch (error) {
      const domainResponse = serviceRequestDomainError(
        error,
        "service_request_not_found",
      );
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("warranty_classification_workspace_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "warranty_classification_workspace_failed",
          message: "暂时无法读取质保判定工作台",
          correlationId,
        },
        503,
      );
    }
  });

  app.post(
    "/supervisor/service-requests/:requestId/warranty-classifications",
    async (c) => {
      const requestId = z.uuid().safeParse(c.req.param("requestId"));
      if (!requestId.success) {
        return c.json(
          { error: "service_request_not_found", message: "服务请求不存在" },
          404,
        );
      }
      const context = await prepareLeadJsonWrite(
        c.req.raw,
        getCookie(c, DEMO_SESSION_COOKIE),
        resolveSessionSecret(options.sessionSecret),
        { crossOrigin: "只接受同源质保判定", csrf: "质保判定校验失败" },
      );
      if (context instanceof Response) return context;
      const parsed = warrantyClassificationDecisionBody.safeParse(context.json);
      if (!parsed.success) {
        return c.json(
          { error: "invalid_service_request", message: "质保判定字段无效" },
          422,
        );
      }
      try {
        const limited = await applyLeadWriteRateLimit(
          options.sandboxStore,
          context,
          writeRateLimit,
        );
        if (limited) return limited;
        const result = await options.sandboxStore.decideWarrantyClassification({
          sandboxId: context.sandboxId,
          sessionTokenHash: context.sessionTokenHash,
          requestId: requestId.data,
          now: (options.now?.() ?? new Date()).toISOString(),
          ...parsed.data,
        });
        c.header("Cache-Control", "private, no-store");
        return c.json(result, result.replayed ? 200 : 201);
      } catch (error) {
        const domainResponse = serviceRequestDomainError(
          error,
          "service_request_not_found",
        );
        if (domainResponse) return domainResponse;
        const correlationId = randomUUID();
        console.error("warranty_classification_decision_failed", {
          correlationId,
          error,
        });
        return c.json(
          {
            error: "warranty_classification_decision_failed",
            message: "质保判定暂时无法正式记录，请使用相同幂等键安全重试",
            correlationId,
          },
          503,
        );
      }
    },
  );

  app.post(
    "/supervisor/service-requests/:requestId/paid-repair-plans",
    async (c) => {
      const requestId = z.uuid().safeParse(c.req.param("requestId"));
      if (!requestId.success) {
        return c.json(
          { error: "service_request_not_found", message: "服务请求不存在" },
          404,
        );
      }
      const context = await prepareLeadJsonWrite(
        c.req.raw,
        getCookie(c, DEMO_SESSION_COOKIE),
        resolveSessionSecret(options.sessionSecret),
        { crossOrigin: "只接受同源付费维修方案", csrf: "付费维修方案校验失败" },
      );
      if (context instanceof Response) return context;
      const parsed = publishPaidRepairPlanBody.safeParse(context.json);
      if (!parsed.success) {
        return c.json(
          {
            error: "invalid_service_request",
            message: "付费维修方案资料不完整",
          },
          422,
        );
      }
      try {
        const limited = await applyLeadWriteRateLimit(
          options.sandboxStore,
          context,
          writeRateLimit,
        );
        if (limited) return limited;
        const result = await options.sandboxStore.publishPaidRepairPlan({
          sandboxId: context.sandboxId,
          sessionTokenHash: context.sessionTokenHash,
          requestId: requestId.data,
          now: (options.now?.() ?? new Date()).toISOString(),
          ...parsed.data,
        });
        c.header("Cache-Control", "private, no-store");
        return c.json(result, result.replayed ? 200 : 201);
      } catch (error) {
        const domainResponse = serviceRequestDomainError(
          error,
          "service_request_not_found",
        );
        if (domainResponse) return domainResponse;
        const correlationId = randomUUID();
        console.error("paid_repair_plan_publish_failed", {
          correlationId,
          error,
        });
        return c.json(
          {
            error: "paid_repair_plan_publish_failed",
            message: "付费维修方案暂时无法发布，请使用相同幂等键安全重试",
            correlationId,
          },
          503,
        );
      }
    },
  );

  app.post(
    "/reviewer/service-requests/:requestId/warranty-classification-reviews",
    async (c) => {
      const requestId = z.uuid().safeParse(c.req.param("requestId"));
      if (!requestId.success) {
        return c.json(
          { error: "service_request_not_found", message: "服务请求不存在" },
          404,
        );
      }
      const context = await prepareLeadJsonWrite(
        c.req.raw,
        getCookie(c, DEMO_SESSION_COOKIE),
        resolveSessionSecret(options.sessionSecret),
        { crossOrigin: "只接受同源独立复核", csrf: "独立复核校验失败" },
      );
      if (context instanceof Response) return context;
      const parsed = warrantyClassificationReviewBody.safeParse(context.json);
      if (!parsed.success) {
        return c.json(
          { error: "invalid_service_request", message: "独立复核字段无效" },
          422,
        );
      }
      try {
        const limited = await applyLeadWriteRateLimit(
          options.sandboxStore,
          context,
          writeRateLimit,
        );
        if (limited) return limited;
        const result = await options.sandboxStore.reviewWarrantyClassification({
          sandboxId: context.sandboxId,
          sessionTokenHash: context.sessionTokenHash,
          requestId: requestId.data,
          now: (options.now?.() ?? new Date()).toISOString(),
          ...parsed.data,
        });
        c.header("Cache-Control", "private, no-store");
        return c.json(result, result.replayed ? 200 : 201);
      } catch (error) {
        const domainResponse = serviceRequestDomainError(
          error,
          "service_request_not_found",
        );
        if (domainResponse) return domainResponse;
        const correlationId = randomUUID();
        console.error("warranty_classification_review_failed", {
          correlationId,
          error,
        });
        return c.json(
          {
            error: "warranty_classification_review_failed",
            message: "独立复核暂时无法正式记录，请使用相同幂等键安全重试",
            correlationId,
          },
          503,
        );
      }
    },
  );

  app.get("/dispatch/service-requests/:requestId", async (c) => {
    const requestId = z.uuid().safeParse(c.req.param("requestId"));
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    const sandboxId = sessionToken
      ? readSessionToken(
          sessionToken,
          resolveSessionSecret(options.sessionSecret),
        )
      : null;
    if (!requestId.success || !sessionToken || !sandboxId) {
      return c.json(
        { error: "service_request_not_found", message: "服务请求不存在" },
        404,
      );
    }
    try {
      const detail = await options.sandboxStore.getDispatchServiceRequest({
        sandboxId,
        sessionTokenHash: hashSessionToken(sessionToken),
        requestId: requestId.data,
        asOf: (options.now?.() ?? new Date()).toISOString(),
      });
      if (!detail) {
        return c.json(
          { error: "service_request_not_found", message: "服务请求不存在" },
          404,
        );
      }
      c.header("Cache-Control", "private, no-store");
      return c.json(detail);
    } catch (error) {
      const domainResponse = serviceRequestDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("dispatch_service_request_detail_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "dispatch_service_request_detail_failed",
          message: "暂时无法读取调度分诊详情",
          correlationId,
        },
        503,
      );
    }
  });

  app.get("/service-requests/assisted-options", async (c) => {
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    const sandboxId = sessionToken
      ? readSessionToken(
          sessionToken,
          resolveSessionSecret(options.sessionSecret),
        )
      : null;
    if (!sessionToken || !sandboxId) {
      return c.json(
        { error: "sandbox_not_found", message: "演示沙箱不存在或已失效" },
        404,
      );
    }
    try {
      const result =
        await options.sandboxStore.listAssistedServiceRequestOptions({
          sandboxId,
          sessionTokenHash: hashSessionToken(sessionToken),
          asOf: (options.now?.() ?? new Date()).toISOString(),
        });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = serviceRequestDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("assisted_service_request_options_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "assisted_service_request_options_failed",
          message: "暂时无法读取协助报修选项",
          correlationId,
        },
        503,
      );
    }
  });

  app.get("/service-requests/:requestId", async (c) => {
    const requestId = z.uuid().safeParse(c.req.param("requestId"));
    if (!requestId.success) {
      return c.json(
        { error: "service_request_not_found", message: "服务请求不存在" },
        404,
      );
    }
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    const sandboxId = sessionToken
      ? readSessionToken(
          sessionToken,
          resolveSessionSecret(options.sessionSecret),
        )
      : null;
    if (!sessionToken || !sandboxId) {
      return c.json(
        { error: "sandbox_not_found", message: "演示沙箱不存在或已失效" },
        404,
      );
    }
    try {
      const detail = await options.sandboxStore.getServiceRequest({
        sandboxId,
        sessionTokenHash: hashSessionToken(sessionToken),
        requestId: requestId.data,
        asOf: (options.now?.() ?? new Date()).toISOString(),
      });
      if (!detail) {
        return c.json(
          {
            error: "service_request_not_found",
            message: "服务请求不存在或不在当前客户范围内",
          },
          404,
        );
      }
      c.header("Cache-Control", "private, no-store");
      return c.json(detail);
    } catch (error) {
      const domainResponse = serviceRequestDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("service_request_detail_failed", { correlationId, error });
      return c.json(
        {
          error: "service_request_detail_failed",
          message: "暂时无法读取服务请求详情",
          correlationId,
        },
        503,
      );
    }
  });

  app.get(
    "/service-requests/:requestId/attachments/:attachmentId",
    async (c) => {
      const requestId = z.uuid().safeParse(c.req.param("requestId"));
      const attachmentId = z.uuid().safeParse(c.req.param("attachmentId"));
      const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
      const sandboxId = sessionToken
        ? readSessionToken(
            sessionToken,
            resolveSessionSecret(options.sessionSecret),
          )
        : null;
      if (
        !sessionToken ||
        !sandboxId ||
        !requestId.success ||
        !attachmentId.success
      ) {
        return c.json(
          { error: "attachment_not_found", message: "附件不存在或不可见" },
          404,
        );
      }
      try {
        const file = await options.sandboxStore.getServiceRequestAttachment({
          sandboxId,
          sessionTokenHash: hashSessionToken(sessionToken),
          requestId: requestId.data,
          attachmentId: attachmentId.data,
        });
        if (!file) {
          return c.json(
            { error: "attachment_not_found", message: "附件不存在或不可见" },
            404,
          );
        }
        c.header("Cache-Control", "private, no-store");
        c.header("Content-Type", file.mediaType);
        c.header("Content-Length", String(file.bytes.byteLength));
        c.header("Content-Disposition", "inline");
        const body = file.bytes.buffer.slice(
          file.bytes.byteOffset,
          file.bytes.byteOffset + file.bytes.byteLength,
        ) as ArrayBuffer;
        return c.body(body);
      } catch (error) {
        const domainResponse = serviceRequestDomainError(error);
        if (domainResponse) return domainResponse;
        const correlationId = randomUUID();
        console.error("service_request_attachment_read_failed", {
          correlationId,
          error,
        });
        return c.json(
          {
            error: "attachment_read_failed",
            message: "附件暂时无法读取",
            correlationId,
          },
          503,
        );
      }
    },
  );

  app.post("/service-contracts", async (c) => {
    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const context = await prepareLeadJsonWrite(
      c.req.raw,
      getCookie(c, DEMO_SESSION_COOKIE),
      sessionSecret,
      {
        crossOrigin: "只接受同源服务合同提议",
        csrf: "服务合同提议校验失败",
      },
    );
    if (context instanceof Response) return context;
    const parsed = createServiceContractProposalBody.safeParse(context.json);
    if (!parsed.success) {
      return c.json(
        { error: "invalid_request", message: "服务合同范围或期限无效" },
        422,
      );
    }
    try {
      const limited = await applyLeadWriteRateLimit(
        options.sandboxStore,
        context,
        writeRateLimit,
      );
      if (limited) return limited;
      const result = await options.sandboxStore.createServiceContractProposal({
        sandboxId: context.sandboxId,
        sessionTokenHash: context.sessionTokenHash,
        now: (options.now?.() ?? new Date()).toISOString(),
        ...parsed.data,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result, result.replayed ? 200 : 201);
    } catch (error) {
      const domainResponse = serviceContractDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("service_contract_proposal_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "service_contract_proposal_failed",
          message: "服务合同提议暂时无法提交",
          correlationId,
        },
        503,
      );
    }
  });

  app.post("/service-contracts/:contractId/commands/:commandKey", async (c) => {
    const contractId = z.uuid().safeParse(c.req.param("contractId"));
    const commandKey = z
      .enum(["confirm", "propose-termination", "approve-termination"])
      .safeParse(c.req.param("commandKey"));
    if (!contractId.success || !commandKey.success) {
      return c.json(
        { error: "invalid_request", message: "服务合同或命令标识无效" },
        422,
      );
    }
    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const context = await prepareLeadJsonWrite(
      c.req.raw,
      getCookie(c, DEMO_SESSION_COOKIE),
      sessionSecret,
      {
        crossOrigin: "只接受同源服务合同命令",
        csrf: "服务合同命令校验失败",
      },
    );
    if (context instanceof Response) return context;
    const parsed = (
      commandKey.data === "propose-termination"
        ? proposeServiceContractTerminationBody
        : serviceContractCommandBody
    ).safeParse(context.json);
    if (!parsed.success) {
      return c.json(
        { error: "invalid_request", message: "服务合同命令载荷无效" },
        422,
      );
    }
    try {
      const limited = await applyLeadWriteRateLimit(
        options.sandboxStore,
        context,
        writeRateLimit,
      );
      if (limited) return limited;
      const { identityRevision, expectedVersion, idempotencyKey, ...payload } =
        parsed.data;
      const result = await options.sandboxStore.executeServiceContractCommand({
        sandboxId: context.sandboxId,
        sessionTokenHash: context.sessionTokenHash,
        contractId: contractId.data,
        commandKey: commandKey.data,
        identityRevision,
        expectedVersion,
        idempotencyKey,
        payload,
        now: (options.now?.() ?? new Date()).toISOString(),
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = serviceContractDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("service_contract_command_failed", {
        correlationId,
        commandKey: commandKey.data,
        error,
      });
      return c.json(
        {
          error: "service_contract_command_failed",
          message: "服务合同命令暂时无法提交",
          correlationId,
        },
        503,
      );
    }
  });

  app.get("/installation-contracts", async (c) => {
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    if (!sessionToken) {
      return c.json(
        { error: "sandbox_session_missing", message: "匿名沙箱会话不存在" },
        401,
      );
    }
    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const sandboxId = readSessionToken(sessionToken, sessionSecret);
    if (!sandboxId) {
      return c.json(
        { error: "sandbox_session_invalid", message: "匿名沙箱会话无效" },
        401,
      );
    }
    try {
      const result = await options.sandboxStore.listInstallationContracts({
        sandboxId,
        sessionTokenHash: hashSessionToken(sessionToken),
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      if (error instanceof InstallationContractAccessForbiddenError) {
        return c.json(
          { error: "action_forbidden", message: error.message },
          403,
        );
      }
      if (error instanceof SandboxNotFoundError) {
        return c.json(
          { error: "sandbox_not_found", message: error.message },
          404,
        );
      }
      const correlationId = randomUUID();
      console.error("installation_contract_list_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "installation_contract_list_failed",
          message: "暂时无法读取安装合同列表",
          correlationId,
        },
        503,
      );
    }
  });

  app.get("/installation-contracts/:contractId", async (c) => {
    const parsedId = z.uuid().safeParse(c.req.param("contractId"));
    if (!parsedId.success) {
      return c.json(
        { error: "invalid_request", message: "安装合同标识无效" },
        422,
      );
    }
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    if (!sessionToken) {
      return c.json(
        { error: "sandbox_session_missing", message: "匿名沙箱会话不存在" },
        401,
      );
    }
    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const sandboxId = readSessionToken(sessionToken, sessionSecret);
    if (!sandboxId) {
      return c.json(
        { error: "sandbox_session_invalid", message: "匿名沙箱会话无效" },
        401,
      );
    }
    try {
      const result = await options.sandboxStore.getInstallationContract({
        sandboxId,
        sessionTokenHash: hashSessionToken(sessionToken),
        contractId: parsedId.data,
      });
      if (!result) {
        return c.json(
          {
            error: "installation_contract_not_found",
            message: "安装合同不存在或不在当前身份范围内",
          },
          404,
        );
      }
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      if (error instanceof InstallationContractAccessForbiddenError) {
        return c.json(
          { error: "action_forbidden", message: error.message },
          403,
        );
      }
      if (error instanceof SandboxNotFoundError) {
        return c.json(
          { error: "sandbox_not_found", message: error.message },
          404,
        );
      }
      const correlationId = randomUUID();
      console.error("installation_contract_detail_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "installation_contract_detail_failed",
          message: "暂时无法读取安装合同详情",
          correlationId,
        },
        503,
      );
    }
  });

  app.post(
    "/installation-contracts/:contractId/commands/:commandKey",
    async (c) => {
      const parsedContractId = z.uuid().safeParse(c.req.param("contractId"));
      const parsedCommand = installationContractCommandKey.safeParse(
        c.req.param("commandKey"),
      );
      if (!parsedContractId.success || !parsedCommand.success) {
        return c.json(
          { error: "invalid_request", message: "安装合同或命令标识无效" },
          422,
        );
      }
      const sessionSecret = resolveSessionSecret(options.sessionSecret);
      const context = await prepareLeadJsonWrite(
        c.req.raw,
        getCookie(c, DEMO_SESSION_COOKIE),
        sessionSecret,
        {
          crossOrigin: "只接受同源安装合同命令",
          csrf: "安装合同命令校验失败",
        },
      );
      if (context instanceof Response) return context;
      if (parsedCommand.data === "save-draft") {
        const parsedDraft = saveInstallationContractDraftBody.safeParse(
          context.json,
        );
        if (!parsedDraft.success) {
          return c.json(
            { error: "invalid_request", message: "安装合同草稿资料无效" },
            422,
          );
        }
        try {
          const limited = await applyLeadWriteRateLimit(
            options.sandboxStore,
            context,
            writeRateLimit,
          );
          if (limited) return limited;
          const result =
            await options.sandboxStore.saveInstallationContractDraft({
              sandboxId: context.sandboxId,
              sessionTokenHash: context.sessionTokenHash,
              contractId: parsedContractId.data,
              now: (options.now?.() ?? new Date()).toISOString(),
              ...parsedDraft.data,
            });
          c.header("Cache-Control", "private, no-store");
          return c.json(result);
        } catch (error) {
          const domainResponse = installationContractDomainError(error);
          if (domainResponse) return domainResponse;
          const correlationId = randomUUID();
          console.error("installation_contract_draft_save_failed", {
            correlationId,
            error,
          });
          return c.json(
            {
              error: "installation_contract_draft_save_failed",
              message: "安装合同草稿暂时无法保存，当前输入仍保留在本页",
              correlationId,
            },
            503,
          );
        }
      }
      const parsedBody = installationContractCommandBody.safeParse(
        context.json,
      );
      if (!parsedBody.success) {
        return c.json(
          { error: "invalid_request", message: "安装合同命令载荷无效" },
          422,
        );
      }
      try {
        const limited = await applyLeadWriteRateLimit(
          options.sandboxStore,
          context,
          writeRateLimit,
        );
        if (limited) return limited;
        const result =
          await options.sandboxStore.executeInstallationContractCommand({
            sandboxId: context.sandboxId,
            sessionTokenHash: context.sessionTokenHash,
            contractId: parsedContractId.data,
            commandKey: parsedCommand.data,
            now: (options.now?.() ?? new Date()).toISOString(),
            ...parsedBody.data,
          });
        c.header("Cache-Control", "private, no-store");
        return c.json(
          result,
          parsedCommand.data === "create-version" && !result.replayed
            ? 201
            : 200,
        );
      } catch (error) {
        const domainResponse = installationContractDomainError(error);
        if (domainResponse) return domainResponse;
        const correlationId = randomUUID();
        console.error("installation_contract_command_failed", {
          correlationId,
          commandKey: parsedCommand.data,
          error,
        });
        return c.json(
          {
            error: "installation_contract_command_failed",
            message: "安装合同命令暂时无法提交",
            correlationId,
          },
          503,
        );
      }
    },
  );

  app.get("/data-corrections", async (c) => {
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    if (!sessionToken) {
      return c.json(
        { error: "sandbox_session_missing", message: "匿名沙箱会话不存在" },
        401,
      );
    }
    const sandboxId = readSessionToken(
      sessionToken,
      resolveSessionSecret(options.sessionSecret),
    );
    if (!sandboxId) {
      return c.json(
        { error: "sandbox_session_invalid", message: "匿名沙箱会话无效" },
        401,
      );
    }
    try {
      const result = await options.sandboxStore.listDataCorrections({
        sandboxId,
        sessionTokenHash: hashSessionToken(sessionToken),
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = dataCorrectionDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("data_correction_list_failed", { correlationId, error });
      return c.json(
        {
          error: "data_correction_list_failed",
          message: "暂时无法读取资料更正列表",
          correlationId,
        },
        503,
      );
    }
  });

  app.post("/data-corrections", async (c) => {
    const context = await prepareLeadJsonWrite(
      c.req.raw,
      getCookie(c, DEMO_SESSION_COOKIE),
      resolveSessionSecret(options.sessionSecret),
      {
        crossOrigin: "只接受同源资料更正提议",
        csrf: "资料更正提议请求校验失败",
      },
    );
    if (context instanceof Response) return context;
    const parsed = createDataCorrectionBody.safeParse(context.json);
    if (!parsed.success) {
      return c.json(
        { error: "invalid_request", message: "资料更正提议载荷无效" },
        422,
      );
    }
    try {
      const limited = await applyLeadWriteRateLimit(
        options.sandboxStore,
        context,
        writeRateLimit,
      );
      if (limited) return limited;
      const result = await options.sandboxStore.createDataCorrection({
        sandboxId: context.sandboxId,
        sessionTokenHash: context.sessionTokenHash,
        now: (options.now?.() ?? new Date()).toISOString(),
        ...parsed.data,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result, result.replayed ? 200 : 201);
    } catch (error) {
      const domainResponse = dataCorrectionDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("data_correction_create_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "data_correction_create_failed",
          message: "资料更正提议暂时无法提交，请安全重试",
          correlationId,
        },
        503,
      );
    }
  });

  app.post(
    "/data-corrections/:correctionId/commands/:commandKey",
    async (c) => {
      const context = await prepareLeadJsonWrite(
        c.req.raw,
        getCookie(c, DEMO_SESSION_COOKIE),
        resolveSessionSecret(options.sessionSecret),
        {
          crossOrigin: "只接受同源资料更正决定",
          csrf: "资料更正决定请求校验失败",
        },
      );
      if (context instanceof Response) return context;
      const correctionId = z.uuid().safeParse(c.req.param("correctionId"));
      const commandKey = dataCorrectionCommandKey.safeParse(
        c.req.param("commandKey"),
      );
      const parsed = (
        commandKey.success && commandKey.data === "reject"
          ? dataCorrectionRejectionBody
          : dataCorrectionCommandBody
      ).safeParse(context.json);
      if (!correctionId.success || !commandKey.success || !parsed.success) {
        return c.json(
          { error: "invalid_request", message: "资料更正决定载荷无效" },
          422,
        );
      }
      try {
        const limited = await applyLeadWriteRateLimit(
          options.sandboxStore,
          context,
          writeRateLimit,
        );
        if (limited) return limited;
        const {
          expectedVersion,
          idempotencyKey,
          identityRevision,
          ...payload
        } = parsed.data;
        const result = await options.sandboxStore.executeDataCorrectionCommand({
          sandboxId: context.sandboxId,
          sessionTokenHash: context.sessionTokenHash,
          identityRevision,
          correctionId: correctionId.data,
          expectedVersion,
          idempotencyKey,
          commandKey: commandKey.data,
          payload,
          now: (options.now?.() ?? new Date()).toISOString(),
        });
        c.header("Cache-Control", "private, no-store");
        return c.json(result);
      } catch (error) {
        const domainResponse = dataCorrectionDomainError(error);
        if (domainResponse) return domainResponse;
        const correlationId = randomUUID();
        console.error("data_correction_command_failed", {
          correlationId,
          commandKey: commandKey.data,
          error,
        });
        return c.json(
          {
            error: "data_correction_command_failed",
            message: "资料更正决定暂时无法提交，请安全重试",
            correlationId,
          },
          503,
        );
      }
    },
  );

  app.get("/installation-changes", async (c) => {
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    if (!sessionToken) {
      return c.json(
        { error: "sandbox_session_missing", message: "匿名沙箱会话不存在" },
        401,
      );
    }
    const sandboxId = readSessionToken(
      sessionToken,
      resolveSessionSecret(options.sessionSecret),
    );
    if (!sandboxId) {
      return c.json(
        { error: "sandbox_session_invalid", message: "匿名沙箱会话无效" },
        401,
      );
    }
    try {
      const result = await options.sandboxStore.listInstallationChanges({
        sandboxId,
        sessionTokenHash: hashSessionToken(sessionToken),
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = installationChangeDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("installation_change_list_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "installation_change_list_failed",
          message: "暂时无法读取安装变更列表",
          correlationId,
        },
        503,
      );
    }
  });

  app.post("/installation-changes", async (c) => {
    const context = await prepareLeadJsonWrite(
      c.req.raw,
      getCookie(c, DEMO_SESSION_COOKIE),
      resolveSessionSecret(options.sessionSecret),
      {
        crossOrigin: "只接受同源安装变更提议",
        csrf: "安装变更提议请求校验失败",
      },
    );
    if (context instanceof Response) return context;
    const parsed = createInstallationChangeBody.safeParse(context.json);
    if (!parsed.success) {
      return c.json(
        { error: "invalid_request", message: "安装变更提议载荷无效" },
        422,
      );
    }
    try {
      const limited = await applyLeadWriteRateLimit(
        options.sandboxStore,
        context,
        writeRateLimit,
      );
      if (limited) return limited;
      const result = await options.sandboxStore.createInstallationChange({
        sandboxId: context.sandboxId,
        sessionTokenHash: context.sessionTokenHash,
        now: (options.now?.() ?? new Date()).toISOString(),
        ...parsed.data,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result, result.replayed ? 200 : 201);
    } catch (error) {
      const domainResponse = installationChangeDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("installation_change_create_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "installation_change_create_failed",
          message: "安装变更提议暂时无法提交，请安全重试",
          correlationId,
        },
        503,
      );
    }
  });

  app.post(
    "/installation-changes/:changeId/commands/:commandKey",
    async (c) => {
      const context = await prepareLeadJsonWrite(
        c.req.raw,
        getCookie(c, DEMO_SESSION_COOKIE),
        resolveSessionSecret(options.sessionSecret),
        {
          crossOrigin: "只接受同源安装变更决定",
          csrf: "安装变更决定请求校验失败",
        },
      );
      if (context instanceof Response) return context;
      const changeId = z.uuid().safeParse(c.req.param("changeId"));
      const commandKey = installationChangeCommandKey.safeParse(
        c.req.param("commandKey"),
      );
      const parsed = (
        commandKey.success && commandKey.data === "link-survey"
          ? installationChangeSurveyBody
          : commandKey.success && commandKey.data.endsWith("-reject")
            ? installationChangeRejectionBody
            : installationChangeCommandBody
      ).safeParse(context.json);
      if (!changeId.success || !commandKey.success || !parsed.success) {
        return c.json(
          { error: "invalid_request", message: "安装变更决定载荷无效" },
          422,
        );
      }
      try {
        const limited = await applyLeadWriteRateLimit(
          options.sandboxStore,
          context,
          writeRateLimit,
        );
        if (limited) return limited;
        const {
          expectedVersion,
          idempotencyKey,
          identityRevision,
          ...payload
        } = parsed.data;
        const result =
          await options.sandboxStore.executeInstallationChangeCommand({
            sandboxId: context.sandboxId,
            sessionTokenHash: context.sessionTokenHash,
            identityRevision,
            changeId: changeId.data,
            expectedVersion,
            idempotencyKey,
            commandKey: commandKey.data,
            payload,
            now: (options.now?.() ?? new Date()).toISOString(),
          });
        c.header("Cache-Control", "private, no-store");
        return c.json(result);
      } catch (error) {
        const domainResponse = installationChangeDomainError(error);
        if (domainResponse) return domainResponse;
        const correlationId = randomUUID();
        console.error("installation_change_command_failed", {
          correlationId,
          commandKey: commandKey.data,
          error,
        });
        return c.json(
          {
            error: "installation_change_command_failed",
            message: "安装变更决定暂时无法提交，请安全重试",
            correlationId,
          },
          503,
        );
      }
    },
  );

  app.get("/installation-projects", async (c) => {
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    if (!sessionToken) {
      return c.json(
        { error: "sandbox_session_missing", message: "匿名沙箱会话不存在" },
        401,
      );
    }
    const sandboxId = readSessionToken(
      sessionToken,
      resolveSessionSecret(options.sessionSecret),
    );
    if (!sandboxId) {
      return c.json(
        { error: "sandbox_session_invalid", message: "匿名沙箱会话无效" },
        401,
      );
    }
    try {
      const result = await options.sandboxStore.listInstallationProjects({
        sandboxId,
        sessionTokenHash: hashSessionToken(sessionToken),
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = installationProjectDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("installation_project_list_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "installation_project_list_failed",
          message: "暂时无法读取安装项目列表",
          correlationId,
        },
        503,
      );
    }
  });

  app.get("/installation-projects/:projectId", async (c) => {
    const projectId = z.uuid().safeParse(c.req.param("projectId"));
    if (!projectId.success) {
      return c.json(
        { error: "invalid_request", message: "安装项目标识无效" },
        422,
      );
    }
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    if (!sessionToken) {
      return c.json(
        { error: "sandbox_session_missing", message: "匿名沙箱会话不存在" },
        401,
      );
    }
    const sandboxId = readSessionToken(
      sessionToken,
      resolveSessionSecret(options.sessionSecret),
    );
    if (!sandboxId) {
      return c.json(
        { error: "sandbox_session_invalid", message: "匿名沙箱会话无效" },
        401,
      );
    }
    try {
      const result = await options.sandboxStore.getInstallationProject({
        sandboxId,
        sessionTokenHash: hashSessionToken(sessionToken),
        projectId: projectId.data,
      });
      if (!result) {
        return c.json(
          {
            error: "installation_project_not_found",
            message: "安装项目不存在或不在当前身份范围内",
          },
          404,
        );
      }
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = installationProjectDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("installation_project_detail_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "installation_project_detail_failed",
          message: "暂时无法读取安装项目",
          correlationId,
        },
        503,
      );
    }
  });

  app.get("/installation-projects/:projectId/scheduling-options", async (c) => {
    const projectId = z.uuid().safeParse(c.req.param("projectId"));
    if (!projectId.success) {
      return c.json(
        { error: "invalid_request", message: "安装项目标识无效" },
        422,
      );
    }
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    if (!sessionToken) {
      return c.json(
        { error: "sandbox_session_missing", message: "匿名沙箱会话不存在" },
        401,
      );
    }
    const sandboxId = readSessionToken(
      sessionToken,
      resolveSessionSecret(options.sessionSecret),
    );
    if (!sandboxId) {
      return c.json(
        { error: "sandbox_session_invalid", message: "匿名沙箱会话无效" },
        401,
      );
    }
    try {
      const result =
        await options.sandboxStore.getInstallationProjectSchedulingOptions({
          sandboxId,
          sessionTokenHash: hashSessionToken(sessionToken),
          projectId: projectId.data,
        });
      if (!result) {
        return c.json(
          {
            error: "installation_project_not_found",
            message: "安装项目不存在或不在当前身份范围内",
          },
          404,
        );
      }
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = installationProjectDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("installation_project_scheduling_options_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "installation_project_scheduling_options_failed",
          message: "暂时无法读取安装排期约束",
          correlationId,
        },
        503,
      );
    }
  });

  app.post(
    "/installation-projects/:projectId/commands/:commandKey",
    async (c) => {
      const sessionSecret = resolveSessionSecret(options.sessionSecret);
      const context = await prepareLeadJsonWrite(
        c.req.raw,
        getCookie(c, DEMO_SESSION_COOKIE),
        sessionSecret,
        {
          crossOrigin: "只接受同源安装项目命令",
          csrf: "安装项目请求校验失败",
        },
      );
      if (context instanceof Response) return context;
      const projectId = z.uuid().safeParse(c.req.param("projectId"));
      const commandKey = installationProjectCommandKey.safeParse(
        c.req.param("commandKey"),
      );
      if (!projectId.success || !commandKey.success) {
        return c.json(
          { error: "invalid_request", message: "安装项目或命令标识无效" },
          422,
        );
      }
      const commandBody =
        commandKey.data === "schedule"
          ? scheduleSurveyBody
          : commandKey.data === "start"
            ? startInstallationProjectBody
            : commandKey.data === "register-device"
              ? registerInstallationDeviceBody
              : commandKey.data === "submit-device-test"
                ? submitInstallationDeviceTestBody
                : commandKey.data === "submit-project-checks"
                  ? submitInstallationProjectChecksBody
                  : commandKey.data === "submit-for-acceptance"
                    ? startInstallationProjectBody
                    : commandKey.data === "accept"
                      ? startInstallationProjectBody
                      : commandKey.data === "reject"
                        ? rejectInstallationAcceptanceBody
                        : commandKey.data === "suspend"
                          ? suspendInstallationProjectBody
                          : commandKey.data === "resume"
                            ? startInstallationProjectBody
                            : commandKey.data === "cancel"
                              ? cancelInstallationProjectBody
                              : recordInstallationDeviceDispositionBody;
      const parsed = commandBody.safeParse(context.json);
      if (!parsed.success) {
        return c.json(
          { error: "invalid_request", message: "安装项目命令载荷无效" },
          422,
        );
      }
      try {
        const limited = await applyLeadWriteRateLimit(
          options.sandboxStore,
          context,
          writeRateLimit,
        );
        if (limited) return limited;
        const {
          expectedVersion,
          idempotencyKey,
          identityRevision,
          ...payload
        } = parsed.data;
        const result =
          await options.sandboxStore.executeInstallationProjectCommand({
            sandboxId: context.sandboxId,
            sessionTokenHash: context.sessionTokenHash,
            identityRevision,
            projectId: projectId.data,
            expectedVersion,
            idempotencyKey,
            commandKey: commandKey.data,
            payload,
            now: (options.now?.() ?? new Date()).toISOString(),
          });
        c.header("Cache-Control", "private, no-store");
        return c.json(
          result,
          [
            "register-device",
            "submit-device-test",
            "submit-project-checks",
            "record-disposition",
          ].includes(commandKey.data) && !result.replayed
            ? 201
            : 200,
        );
      } catch (error) {
        const domainResponse = installationProjectDomainError(error);
        if (domainResponse) return domainResponse;
        const correlationId = randomUUID();
        console.error("installation_project_command_failed", {
          correlationId,
          commandKey: commandKey.data,
          error,
        });
        return c.json(
          {
            error: "installation_project_command_failed",
            message: "安装项目命令暂时无法提交，请使用相同幂等键安全重试",
            correlationId,
          },
          503,
        );
      }
    },
  );

  app.get("/survey-tasks", async (c) => {
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    if (!sessionToken) {
      return c.json(
        { error: "sandbox_session_missing", message: "匿名沙箱会话不存在" },
        401,
      );
    }
    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const sandboxId = readSessionToken(sessionToken, sessionSecret);
    if (!sandboxId) {
      return c.json(
        { error: "sandbox_session_invalid", message: "匿名沙箱会话无效" },
        401,
      );
    }
    try {
      const result = await options.sandboxStore.listSurveyTasks({
        sandboxId,
        sessionTokenHash: hashSessionToken(sessionToken),
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = surveyDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("survey_list_failed", { correlationId, error });
      return c.json(
        {
          error: "survey_list_failed",
          message: "暂时无法读取勘察任务",
          correlationId,
        },
        503,
      );
    }
  });

  app.post("/survey-tasks/:taskId/attachments", async (c) => {
    if (!sameOrigin(c.req.raw)) {
      return c.json(
        { error: "cross_origin_request", message: "只接受同源附件上传" },
        403,
      );
    }
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const sandboxId = sessionToken
      ? readSessionToken(sessionToken, sessionSecret)
      : null;
    if (!sessionToken || !sandboxId) {
      return c.json(
        { error: "sandbox_not_found", message: "演示沙箱不存在或已失效" },
        404,
      );
    }
    if (
      !validateCsrfToken(
        c.req.header("x-weilu-csrf-token"),
        sessionToken,
        sessionSecret,
      )
    ) {
      return c.json(
        { error: "csrf_validation_failed", message: "附件上传请求校验失败" },
        403,
      );
    }
    const taskId = z.uuid().safeParse(c.req.param("taskId"));
    const draftSessionId = z
      .uuid()
      .safeParse(c.req.header("x-weilu-draft-session-id"));
    const identityRevision = z.coerce
      .number()
      .int()
      .positive()
      .safeParse(c.req.header("x-weilu-identity-revision"));
    const visibility = z
      .enum(["internal", "customer"])
      .safeParse(c.req.header("x-weilu-evidence-visibility"));
    const uploadId = z.uuid().safeParse(c.req.header("x-weilu-upload-id"));
    const fileName = c.req.header("x-weilu-file-name")?.trim();
    if (
      !taskId.success ||
      !draftSessionId.success ||
      !identityRevision.success ||
      !visibility.success ||
      !uploadId.success ||
      !fileName ||
      fileName.length > 120 ||
      fileName.includes("/") ||
      fileName.includes("\\")
    ) {
      return c.json(
        { error: "invalid_request", message: "附件对象、名称或草稿会话无效" },
        422,
      );
    }
    const declaredContentType = c.req
      .header("content-type")
      ?.split(";", 1)[0]
      ?.trim()
      .toLowerCase();
    const declaredLength = Number(c.req.header("content-length"));
    if (
      Number.isFinite(declaredLength) &&
      declaredLength > SURVEY_ATTACHMENT_MAX_BYTES
    ) {
      return c.json(
        {
          error: "attachment_too_large",
          message: "单个附件不能超过 10MB",
          maxBytes: SURVEY_ATTACHMENT_MAX_BYTES,
        },
        413,
      );
    }
    const context = {
      sandboxId,
      sessionTokenHash: hashSessionToken(sessionToken),
    };
    try {
      const limited = await applyLeadWriteRateLimit(
        options.sandboxStore,
        context,
        writeRateLimit,
      );
      if (limited) return limited;
      const originalBytes = new Uint8Array(await c.req.arrayBuffer());
      if (
        originalBytes.length === 0 ||
        originalBytes.length > SURVEY_ATTACHMENT_MAX_BYTES
      ) {
        return c.json(
          {
            error: "attachment_too_large",
            message: "附件不能为空且单个附件不能超过 10MB",
            maxBytes: SURVEY_ATTACHMENT_MAX_BYTES,
          },
          413,
        );
      }
      const kind = detectSurveyAttachment(originalBytes);
      const extension = fileName.split(".").at(-1)?.toLowerCase();
      if (
        !kind ||
        declaredContentType !== kind.contentType ||
        !extension ||
        !kind.extensions.includes(extension)
      ) {
        return c.json(
          {
            error: "attachment_signature_mismatch",
            message: "附件扩展名、声明类型与真实内容签名必须一致",
          },
          422,
        );
      }
      let processed: Awaited<ReturnType<typeof sanitizeSurveyAttachment>>;
      try {
        processed = await sanitizeSurveyAttachment(originalBytes, kind);
      } catch {
        return c.json(
          {
            error: "attachment_signature_mismatch",
            message: "图片内容无法安全解码与重新编码",
          },
          422,
        );
      }
      const result = await options.sandboxStore.uploadSurveyAttachment({
        ...context,
        identityRevision: identityRevision.data,
        taskId: taskId.data,
        draftSessionId: draftSessionId.data,
        uploadId: uploadId.data,
        fileName,
        contentType: kind.contentType,
        quotaSizeBytes: originalBytes.length,
        sha256: createHash("sha256").update(processed.bytes).digest("hex"),
        visibility: visibility.data,
        fileBase64: processed.bytes.toString("base64"),
        sanitized: processed.sanitized,
        metadataRemoved: processed.metadataRemoved,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result, 201);
    } catch (error) {
      const domainResponse = surveyDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("survey_attachment_upload_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "attachment_upload_failed",
          message: "附件暂时无法保存，请安全重试",
          correlationId,
        },
        503,
      );
    }
  });

  app.get("/survey-tasks/:taskId", async (c) => {
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    if (!sessionToken) {
      return c.json(
        { error: "sandbox_session_missing", message: "匿名沙箱会话不存在" },
        401,
      );
    }
    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const sandboxId = readSessionToken(sessionToken, sessionSecret);
    const taskId = z.uuid().safeParse(c.req.param("taskId"));
    const draftSessionId = z
      .uuid()
      .optional()
      .safeParse(c.req.query("draftSessionId"));
    if (!sandboxId || !taskId.success || !draftSessionId.success) {
      return c.json(
        {
          error: "survey_not_found",
          message: "勘察任务不存在或不在当前身份可见范围内",
        },
        404,
      );
    }
    try {
      const sessionTokenHash = hashSessionToken(sessionToken);
      const detail = await options.sandboxStore.getSurveyTaskDetail({
        sandboxId,
        sessionTokenHash,
        taskId: taskId.data,
        draftSessionId: draftSessionId.data,
      });
      detail.attachments = await options.sandboxStore.listSurveyAttachments({
        sandboxId,
        sessionTokenHash,
        taskId: taskId.data,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(detail);
    } catch (error) {
      const domainResponse = surveyDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("survey_detail_failed", { correlationId, error });
      return c.json(
        {
          error: "survey_detail_failed",
          message: "暂时无法读取勘察任务与版本",
          correlationId,
        },
        503,
      );
    }
  });

  app.get("/survey-tasks/:taskId/scheduling-options", async (c) => {
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    if (!sessionToken) {
      return c.json(
        { error: "sandbox_session_missing", message: "匿名沙箱会话不存在" },
        401,
      );
    }
    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const sandboxId = readSessionToken(sessionToken, sessionSecret);
    const taskId = z.uuid().safeParse(c.req.param("taskId"));
    if (!sandboxId || !taskId.success) {
      return c.json(
        {
          error: "survey_not_found",
          message: "勘察任务不存在或不在当前身份可见范围内",
        },
        404,
      );
    }
    try {
      const result = await options.sandboxStore.getSurveySchedulingOptions({
        sandboxId,
        sessionTokenHash: hashSessionToken(sessionToken),
        taskId: taskId.data,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = surveyDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("survey_scheduling_options_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "survey_scheduling_options_failed",
          message: "暂时无法读取勘察排期约束",
          correlationId,
        },
        503,
      );
    }
  });

  app.post("/survey-tasks/:taskId/commands/schedule", async (c) => {
    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const context = await prepareLeadJsonWrite(
      c.req.raw,
      getCookie(c, DEMO_SESSION_COOKIE),
      sessionSecret,
      {
        crossOrigin: "只接受同源勘察排期命令",
        csrf: "勘察排期请求校验失败",
      },
    );
    if (context instanceof Response) return context;

    const taskId = z.uuid().safeParse(c.req.param("taskId"));
    const parsed = scheduleSurveyBody.safeParse(context.json);
    if (!taskId.success || !parsed.success) {
      return c.json(
        { error: "invalid_request", message: "勘察排期资料或命令标识无效" },
        422,
      );
    }
    try {
      const limited = await applyLeadWriteRateLimit(
        options.sandboxStore,
        context,
        writeRateLimit,
      );
      if (limited) return limited;
      const result = await options.sandboxStore.scheduleSurveyTask({
        sandboxId: context.sandboxId,
        sessionTokenHash: context.sessionTokenHash,
        taskId: taskId.data,
        ...parsed.data,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = surveyDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("survey_schedule_failed", { correlationId, error });
      return c.json(
        {
          error: "survey_schedule_failed",
          message: "勘察排期暂时无法提交，请使用相同幂等键安全重试",
          correlationId,
        },
        503,
      );
    }
  });

  app.post("/survey-tasks/:taskId/commands/save-draft", async (c) => {
    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const context = await prepareLeadJsonWrite(
      c.req.raw,
      getCookie(c, DEMO_SESSION_COOKIE),
      sessionSecret,
      {
        crossOrigin: "只接受同源勘察草稿请求",
        csrf: "勘察草稿请求校验失败",
      },
    );
    if (context instanceof Response) return context;
    const taskId = z.uuid().safeParse(c.req.param("taskId"));
    const parsed = saveSurveyDraftBody.safeParse(context.json);
    if (!taskId.success || !parsed.success) {
      return c.json(
        { error: "invalid_request", message: "勘察草稿资料无效" },
        422,
      );
    }
    try {
      const limited = await applyLeadWriteRateLimit(
        options.sandboxStore,
        context,
        writeRateLimit,
      );
      if (limited) return limited;
      const result = await options.sandboxStore.saveSurveyDraft({
        sandboxId: context.sandboxId,
        sessionTokenHash: context.sessionTokenHash,
        taskId: taskId.data,
        ...parsed.data,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = surveyDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("survey_draft_save_failed", { correlationId, error });
      return c.json(
        {
          error: "survey_draft_save_failed",
          message: "勘察草稿暂时无法保存，当前输入仍保留在本页",
          correlationId,
        },
        503,
      );
    }
  });

  app.post("/survey-tasks/:taskId/commands/submit", async (c) => {
    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const context = await prepareLeadJsonWrite(
      c.req.raw,
      getCookie(c, DEMO_SESSION_COOKIE),
      sessionSecret,
      {
        crossOrigin: "只接受同源勘察正式提交",
        csrf: "勘察正式提交请求校验失败",
      },
    );
    if (context instanceof Response) return context;
    const taskId = z.uuid().safeParse(c.req.param("taskId"));
    const parsed = submitSurveyVersionBody.safeParse(context.json);
    if (!taskId.success || !parsed.success) {
      return c.json(
        {
          error: "invalid_request",
          message: "勘察提交版本、关系或命令标识无效",
        },
        422,
      );
    }
    try {
      const limited = await applyLeadWriteRateLimit(
        options.sandboxStore,
        context,
        writeRateLimit,
      );
      if (limited) return limited;
      const result = await options.sandboxStore.submitSurveyVersion({
        sandboxId: context.sandboxId,
        sessionTokenHash: context.sessionTokenHash,
        taskId: taskId.data,
        ...parsed.data,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = surveyDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("survey_submit_failed", { correlationId, error });
      return c.json(
        {
          error: "survey_submit_failed",
          message: "勘察暂时无法正式提交，请使用相同幂等键安全重试",
          correlationId,
        },
        503,
      );
    }
  });

  app.get("/survey-attachments/:attachmentId", async (c) => {
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const sandboxId = sessionToken
      ? readSessionToken(sessionToken, sessionSecret)
      : null;
    const attachmentId = z.uuid().safeParse(c.req.param("attachmentId"));
    if (!sessionToken || !sandboxId || !attachmentId.success) {
      return c.json(
        {
          error: "attachment_not_found",
          message: "附件不存在或不在当前身份可见范围内",
        },
        404,
      );
    }
    try {
      const file = await options.sandboxStore.getSurveyAttachment({
        sandboxId,
        sessionTokenHash: hashSessionToken(sessionToken),
        attachmentId: attachmentId.data,
      });
      if (!file) {
        return c.json(
          {
            error: "attachment_not_found",
            message: "附件不存在或不在当前身份可见范围内",
          },
          404,
        );
      }
      c.header("Cache-Control", "private, no-store");
      c.header("Content-Type", file.attachment.contentType);
      c.header("Content-Length", String(file.bytes.byteLength));
      if (file.attachment.contentType === "application/pdf") {
        c.header(
          "Content-Disposition",
          `attachment; filename*=UTF-8''${encodeURIComponent(file.attachment.fileName)}`,
        );
      }
      const body = file.bytes.buffer.slice(
        file.bytes.byteOffset,
        file.bytes.byteOffset + file.bytes.byteLength,
      ) as ArrayBuffer;
      return c.body(body);
    } catch (error) {
      const domainResponse = surveyDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("survey_attachment_read_failed", { correlationId, error });
      return c.json(
        {
          error: "attachment_read_failed",
          message: "附件暂时无法读取",
          correlationId,
        },
        503,
      );
    }
  });

  app.post("/survey-attachments/:attachmentId/commands/remove", async (c) => {
    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const context = await prepareLeadJsonWrite(
      c.req.raw,
      getCookie(c, DEMO_SESSION_COOKIE),
      sessionSecret,
      {
        crossOrigin: "只接受同源草稿附件移除请求",
        csrf: "草稿附件移除请求校验失败",
      },
    );
    if (context instanceof Response) return context;
    const attachmentId = z.uuid().safeParse(c.req.param("attachmentId"));
    const parsed = removeSurveyAttachmentBody.safeParse(context.json);
    if (!attachmentId.success || !parsed.success) {
      return c.json(
        { error: "invalid_request", message: "草稿附件或会话标识无效" },
        422,
      );
    }
    try {
      const limited = await applyLeadWriteRateLimit(
        options.sandboxStore,
        context,
        writeRateLimit,
      );
      if (limited) return limited;
      const result = await options.sandboxStore.removeSurveyAttachment({
        sandboxId: context.sandboxId,
        sessionTokenHash: context.sessionTokenHash,
        attachmentId: attachmentId.data,
        ...parsed.data,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      const domainResponse = surveyDomainError(error);
      if (domainResponse) return domainResponse;
      const correlationId = randomUUID();
      console.error("survey_attachment_remove_failed", {
        correlationId,
        error,
      });
      return c.json(
        {
          error: "attachment_remove_failed",
          message: "草稿附件暂时无法移除",
          correlationId,
        },
        503,
      );
    }
  });

  app.get("/objects/:objectId", async (c) => {
    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    if (!sessionToken) {
      return c.json(
        { error: "sandbox_session_missing", message: "匿名沙箱会话不存在" },
        401,
      );
    }

    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const sandboxId = readSessionToken(sessionToken, sessionSecret);
    if (!sandboxId) {
      return c.json(
        { error: "sandbox_session_invalid", message: "匿名沙箱会话无效" },
        401,
      );
    }

    const objectId = z.uuid().safeParse(c.req.param("objectId"));
    if (!objectId.success) {
      return c.json(
        {
          error: "object_not_found",
          message: "对象不存在或不在当前身份可见范围内",
        },
        404,
      );
    }

    try {
      const object = await options.sandboxStore.getObject({
        sandboxId,
        sessionTokenHash: hashSessionToken(sessionToken),
        objectId: objectId.data,
      });
      if (!object) {
        return c.json(
          {
            error: "object_not_found",
            message: "对象不存在或不在当前身份可见范围内",
          },
          404,
        );
      }
      c.header("Cache-Control", "private, no-store");
      return c.json({ object });
    } catch (error) {
      if (error instanceof SandboxNotFoundError) {
        return c.json(
          { error: "sandbox_not_found", message: error.message },
          404,
        );
      }
      const correlationId = randomUUID();
      console.error("object_read_failed", { correlationId, error });
      return c.json(
        {
          error: "object_read_failed",
          message: "暂时无法读取当前对象",
          correlationId,
        },
        503,
      );
    }
  });

  app.post("/objects/:objectId/commands/:commandKey", async (c) => {
    if (!sameOrigin(c.req.raw)) {
      return c.json(
        { error: "cross_origin_request", message: "只接受同源命令请求" },
        403,
      );
    }

    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    if (!sessionToken) {
      return c.json(
        { error: "sandbox_session_missing", message: "匿名沙箱会话不存在" },
        401,
      );
    }

    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const sandboxId = readSessionToken(sessionToken, sessionSecret);
    if (!sandboxId) {
      return c.json(
        { error: "sandbox_session_invalid", message: "匿名沙箱会话无效" },
        401,
      );
    }

    if (
      !validateCsrfToken(
        c.req.header("x-weilu-csrf-token"),
        sessionToken,
        sessionSecret,
      )
    ) {
      return c.json(
        { error: "csrf_validation_failed", message: "命令请求校验失败" },
        403,
      );
    }

    const sessionTokenHash = hashSessionToken(sessionToken);
    try {
      const permit = await options.sandboxStore.consumeWritePermit({
        sandboxId,
        sessionTokenHash,
        ...writeRateLimit,
      });
      if (!permit.allowed) {
        const correlationId = randomUUID();
        c.header("Retry-After", String(permit.retryAfterSeconds));
        return c.json(
          {
            error: "write_rate_limited",
            message: `请求过于频繁，请在 ${permit.retryAfterSeconds} 秒后重试`,
            retryAfterSeconds: permit.retryAfterSeconds,
            correlationId,
          },
          429,
        );
      }
    } catch (error) {
      if (error instanceof SandboxNotFoundError) {
        return c.json(
          { error: "sandbox_not_found", message: error.message },
          404,
        );
      }
      const correlationId = randomUUID();
      console.error("write_rate_limit_failed", { correlationId, error });
      return c.json(
        {
          error: "write_rate_limit_failed",
          message: "暂时无法校验写入频率",
          correlationId,
        },
        503,
      );
    }

    if (
      !c.req
        .header("content-type")
        ?.toLowerCase()
        .startsWith("application/json")
    ) {
      return c.json(
        { error: "unsupported_media_type", message: "请求体必须为 JSON" },
        415,
      );
    }

    const objectId = z.uuid().safeParse(c.req.param("objectId"));
    const commandKey = z
      .string()
      .regex(/^[a-z][a-z-]{1,63}$/)
      .safeParse(c.req.param("commandKey"));
    if (!objectId.success || !commandKey.success) {
      return c.json(
        {
          error: "object_not_found",
          message: "对象不存在或不在当前身份可见范围内",
        },
        404,
      );
    }

    let json: unknown;
    try {
      json = await c.req.json();
    } catch {
      return c.json(
        { error: "invalid_json", message: "请求体不是有效 JSON" },
        400,
      );
    }
    const parsed = commandBody.safeParse(json);
    if (!parsed.success) {
      return c.json(
        { error: "invalid_request", message: "命令版本或幂等键无效" },
        422,
      );
    }

    try {
      const snapshot = await options.sandboxStore.getCurrent({
        sandboxId,
        sessionTokenHash,
      });
      if (!snapshot) {
        return c.json(
          { error: "sandbox_not_found", message: "演示沙箱不存在或已失效" },
          404,
        );
      }
      if (snapshot.identityRevision !== parsed.data.identityRevision) {
        return c.json(
          {
            error: "identity_changed",
            message: "当前身份已经变化，请按最新身份继续",
          },
          409,
        );
      }

      const object = await options.sandboxStore.getObject({
        sandboxId,
        sessionTokenHash,
        objectId: objectId.data,
      });
      if (!object) {
        return c.json(
          {
            error: "object_not_found",
            message: "对象不存在或不在当前身份可见范围内",
          },
          404,
        );
      }

      const decision = decideDemoCommand({
        identityKey: snapshot.currentIdentity.identityKey,
        objectType: object.objectType,
        commandKey: commandKey.data,
      });
      if (!decision.allowed) {
        await options.sandboxStore.recordCommandDenial({
          sandboxId,
          sessionTokenHash,
          identityKey: snapshot.currentIdentity.identityKey,
          identityRevision: snapshot.identityRevision,
          objectId: object.id,
          commandKey: commandKey.data,
          reasonCode: decision.reasonCode,
        });
        return c.json(
          {
            error: "action_forbidden",
            message: "对象可见，但当前身份不能执行此动作",
            allowedRole: "按对象职责切换至获授权身份",
          },
          403,
        );
      }

      const result = await options.sandboxStore.executeCommand({
        sandboxId,
        sessionTokenHash,
        identityKey: snapshot.currentIdentity.identityKey,
        identityRevision: snapshot.identityRevision,
        objectId: object.id,
        commandKey: commandKey.data,
        expectedVersion: parsed.data.expectedVersion,
        idempotencyKey: parsed.data.idempotencyKey,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(result);
    } catch (error) {
      if (error instanceof IdentityRevisionMismatchError) {
        return c.json(
          { error: "identity_changed", message: error.message },
          409,
        );
      }
      if (error instanceof ObjectVersionMismatchError) {
        return c.json(
          { error: "version_conflict", message: error.message },
          409,
        );
      }
      if (error instanceof CommandIdempotencyMismatchError) {
        return c.json(
          { error: "idempotency_payload_mismatch", message: error.message },
          409,
        );
      }
      if (error instanceof SandboxNotFoundError) {
        return c.json(
          { error: "sandbox_not_found", message: error.message },
          404,
        );
      }

      const correlationId = randomUUID();
      console.error("object_command_failed", { correlationId, error });
      return c.json(
        {
          error: "object_command_failed",
          message: "命令暂时无法提交，请使用相同幂等键安全重试",
          correlationId,
        },
        503,
      );
    }
  });

  app.post("/identities/switch", async (c) => {
    if (!sameOrigin(c.req.raw)) {
      return c.json(
        { error: "cross_origin_request", message: "只接受同源身份切换请求" },
        403,
      );
    }

    const sessionToken = getCookie(c, DEMO_SESSION_COOKIE);
    if (!sessionToken) {
      return c.json(
        { error: "sandbox_session_missing", message: "匿名沙箱会话不存在" },
        401,
      );
    }

    const sessionSecret = resolveSessionSecret(options.sessionSecret);
    const sandboxId = readSessionToken(sessionToken, sessionSecret);
    if (!sandboxId) {
      return c.json(
        { error: "sandbox_session_invalid", message: "匿名沙箱会话无效" },
        401,
      );
    }

    if (
      !validateCsrfToken(
        c.req.header("x-weilu-csrf-token"),
        sessionToken,
        sessionSecret,
      )
    ) {
      return c.json(
        { error: "csrf_validation_failed", message: "身份切换请求校验失败" },
        403,
      );
    }

    const sessionTokenHash = hashSessionToken(sessionToken);
    try {
      const permit = await options.sandboxStore.consumeWritePermit({
        sandboxId,
        sessionTokenHash,
        ...writeRateLimit,
      });
      if (!permit.allowed) {
        const correlationId = randomUUID();
        c.header("Retry-After", String(permit.retryAfterSeconds));
        return c.json(
          {
            error: "write_rate_limited",
            message: `请求过于频繁，请在 ${permit.retryAfterSeconds} 秒后重试`,
            retryAfterSeconds: permit.retryAfterSeconds,
            correlationId,
          },
          429,
        );
      }
    } catch (error) {
      if (error instanceof SandboxNotFoundError) {
        return c.json(
          { error: "sandbox_not_found", message: error.message },
          404,
        );
      }
      const correlationId = randomUUID();
      console.error("write_rate_limit_failed", { correlationId, error });
      return c.json(
        {
          error: "write_rate_limit_failed",
          message: "暂时无法校验写入频率",
          correlationId,
        },
        503,
      );
    }

    if (
      !c.req
        .header("content-type")
        ?.toLowerCase()
        .startsWith("application/json")
    ) {
      return c.json(
        { error: "unsupported_media_type", message: "请求体必须为 JSON" },
        415,
      );
    }

    let json: unknown;
    try {
      json = await c.req.json();
    } catch {
      return c.json(
        { error: "invalid_json", message: "请求体不是有效 JSON" },
        400,
      );
    }

    const parsed = switchIdentityBody.safeParse(json);
    if (!parsed.success) {
      return c.json(
        { error: "invalid_request", message: "演示身份或身份版本无效" },
        422,
      );
    }

    try {
      const snapshot = await options.sandboxStore.switchIdentity({
        sandboxId,
        sessionTokenHash,
        identityKey: parsed.data.identityKey,
        expectedIdentityRevision: parsed.data.identityRevision,
      });
      c.header("Cache-Control", "private, no-store");
      return c.json(
        publicSnapshot(snapshot, createCsrfToken(sessionToken, sessionSecret)),
      );
    } catch (error) {
      if (error instanceof IdentityRevisionMismatchError) {
        return c.json(
          { error: "identity_changed", message: error.message },
          409,
        );
      }
      if (error instanceof SandboxNotFoundError) {
        return c.json(
          { error: "sandbox_not_found", message: error.message },
          404,
        );
      }

      const correlationId = randomUUID();
      console.error("identity_switch_failed", { correlationId, error });
      return c.json(
        {
          error: "identity_switch_failed",
          message: "暂时无法切换演示身份",
          correlationId,
        },
        503,
      );
    }
  });

  return app;
}
