import type { RestorationPauseReason } from "@/src/server/sla/service-level-agreement";

export type DemoMode = "full" | "quick";

export type ProvisionSandboxInput = {
  sandboxId: string;
  requestId: string;
  sessionTokenHash: string;
  mode: DemoMode;
};

export type ResetSandboxInput = {
  sourceSandboxId: string;
  sourceSessionTokenHash: string;
  requestId: string;
  targetSandboxId: string;
  targetSessionTokenHash: string;
};

export type UpdateJourneyInput = {
  sandboxId: string;
  sessionTokenHash: string;
  revision: number;
} & (
  | { action: "dismiss" | "resume"; stepIndex?: never }
  | { action: "select" | "complete"; stepIndex: number }
);

export type SandboxSnapshot = {
  sandboxId: string;
  generation: number;
  createdAt: string;
  expiresAt: string;
  mode: DemoMode;
  tourEntry: "WL-SAL03" | "WL-CUS04";
  replayed: boolean;
  identityRevision: number;
  currentIdentity: DemoIdentity;
  availableIdentities: DemoIdentity[];
  seed: SandboxSeedSnapshot;
  journey: SandboxJourney;
};

export type SandboxJourney = {
  revision: number;
  currentStep: number;
  completedSteps: number[];
  dismissed: boolean;
  status: "active" | "completed";
};

export type SandboxSeedSnapshot = {
  version: "sandbox-v1";
  anchorAt: string;
  fingerprint: "weilu-sandbox-v1";
  installationAcceptedAt: string;
  referenceNumbers: {
    lead: string;
    installationContract: string;
    serviceRequest: string;
    workOrder: string;
  };
  people: {
    sales: string;
    customerAdmin: string;
    engineer: string;
  };
  relationships: {
    primaryCustomer: string;
    primaryDevice: string;
  };
  metricInputs: {
    qualifiedLeads: number;
    effectiveInstallationContracts: number;
    matureWorkOrders: number;
    firstVisitPermanentRestorations: number;
  };
};

export type DemoIdentity = {
  identityKey: string;
  displayName: string;
  role: string;
  scope: string;
  responsibility: string;
  landingScreen: string;
};

export type DemoAuthorizationObject = {
  id: string;
  objectKey: string;
  objectType: string;
  title: string;
  customerName: string;
  version: number;
};

export type AuthorizedObjectList = {
  identity: Pick<DemoIdentity, "identityKey" | "displayName"> & {
    identityRevision: number;
  };
  objects: DemoAuthorizationObject[];
};

export type DemoCommandResult = {
  object: DemoAuthorizationObject;
  replayed: boolean;
  completedAt: string;
};

export type WritePermit = {
  allowed: boolean;
  retryAfterSeconds: number;
};

export type LeadStage =
  "new" | "contacted" | "qualified" | "converted" | "lost";

export type LeadOwner = {
  key: string;
  displayName: string;
};

export type LeadSummary = {
  id: string;
  reference: string;
  organizationName: string;
  contactName: string;
  region: string;
  installationNeed: string;
  source: string;
  stage: LeadStage;
  owner: LeadOwner;
  nextStep: string | null;
  nextStepAt: string | null;
  lossReason: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type LeadList = {
  identity: {
    identityKey: string;
    displayName: string;
    identityRevision: number;
  };
  asOf: string;
  filters: {
    owner: string | null;
    stage: LeadStage | null;
    next: "overdue" | "today" | "next7" | "none" | null;
  };
  summary: {
    all: number;
    matching: number;
    overdue: number;
    dueToday: number;
    qualified: number;
  };
  owners: LeadOwner[];
  leads: LeadSummary[];
};

export type LeadDetail = {
  lead: LeadSummary;
  owners: LeadOwner[];
  followUps: Array<{
    id: string;
    occurredAt: string;
    communicationFact: string;
    outcome: string;
    nextStep: string;
    nextStepAt: string;
    recordedBy: string;
    recordedAt: string;
  }>;
  ownerHistory: Array<{
    id: string;
    fromOwner: LeadOwner | null;
    toOwner: LeadOwner;
    reason: string;
    changedBy: string;
    occurredAt: string;
  }>;
  stageHistory: Array<{
    id: string;
    fromStage: LeadStage | null;
    toStage: LeadStage;
    reason: string | null;
    changedBy: string;
    occurredAt: string;
  }>;
  timeline: Array<{
    id: string;
    eventKey: string;
    summary: string;
    metadata: Record<string, unknown>;
    identity: string;
    correlationNumber: string;
    occurredAt: string;
  }>;
};

export type LeadCommandResult = {
  lead: LeadSummary;
  replayed: boolean;
  completedAt: string;
};

export type CustomerType = "business" | "personal";

export type CustomerRecord = {
  key: string;
  customerType: CustomerType;
  displayName: string;
  registrationNumber: string | null;
  projectionVersion: number;
  createdAt: string;
};

export type CustomerContact = {
  id: string;
  customerKey: string;
  displayName: string;
  phone: string;
  email: string | null;
  title: string | null;
  portalAccess: false;
  createdAt: string;
};

export type CustomerSite = {
  id: string;
  customerKey: string;
  name: string;
  region: string;
  address: string;
  projectionVersion: number;
  createdAt: string;
};

export type LeadConversionRelationship = {
  customer: CustomerRecord;
  contact: CustomerContact;
  site: CustomerSite;
  leadSource: string;
  convertedBy: string;
  convertedAt: string;
};

export type LeadConversionResult = {
  lead: LeadSummary;
  relationship: LeadConversionRelationship;
  replayed: boolean;
  completedAt: string;
};

export type LeadConversionOptions = {
  lead: LeadSummary;
  customers: Array<{
    customer: CustomerRecord;
    contacts: CustomerContact[];
    sites: CustomerSite[];
  }>;
  suggestions: {
    customers: Array<CustomerRecord & { reason: "名称相似" }>;
    contacts: Array<CustomerContact & { reason: "联系人相似" }>;
    sites: Array<CustomerSite & { reason: "站点相似" }>;
  };
};

export type CustomerDetail = {
  customer: CustomerRecord;
  contacts: CustomerContact[];
  sites: CustomerSite[];
  originatingLead: {
    id: string;
    reference: string;
    source: string;
    organizationName: string;
  } | null;
  contractSummary: { installationContracts: number };
  serviceSummary: { activeRequests: number };
  timeline: Array<{
    eventKey: "lead-converted";
    summary: string;
    occurredAt: string;
    leadReference: string;
  }>;
  contractEntry: { screen: "WL-SAL07"; enabled: true };
};

export type CustomerSummary = CustomerRecord & {
  primaryContact: string | null;
  contactCount: number;
  siteCount: number;
  leadSource: string | null;
  installationContractCount: number;
  activeServiceCount: number;
};

export type CustomerList = {
  filters: { query: string | null; type: CustomerType | null };
  summary: { all: number; matching: number };
  customers: CustomerSummary[];
};

export type PortalMembershipRole = "customer_admin" | "customer_operator";

export type PortalInvitationStatus =
  "pending" | "accepted" | "expired" | "revoked";

export type PortalInvitation = {
  id: string;
  customerKey: string;
  inviteeName: string;
  inviteeEmail: string;
  membershipRole: PortalMembershipRole;
  invitationKind: "initial_admin" | "member" | "recovery";
  status: PortalInvitationStatus;
  version: number;
  reason: string | null;
  createdAt: string;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  tokenVisible: false;
  invitedBy: {
    identityKey: string;
    displayName: string;
    role: string;
  };
};

export type PortalInvitationCommandResult = {
  invitation: PortalInvitation;
  replayed: boolean;
  completedAt: string;
};

export type PortalMembership = {
  id: string;
  customerKey: string;
  displayName: string;
  email: string;
  membershipRole: PortalMembershipRole;
  status: "active" | "inactive";
  version: number;
  activatedAt: string;
  deactivatedAt: string | null;
  deactivationReason: string | null;
};

export type PortalInvitationAcceptanceResult = {
  invitation: PortalInvitation;
  membership: PortalMembership;
  replayed: boolean;
  completedAt: string;
};

export type CustomerPortalAccess = {
  customer: { key: string; displayName: string };
  identity: { identityKey: string; displayName: string; role: string };
  capabilities: {
    canInviteFirstAdmin: boolean;
    canInviteOperator: boolean;
    canDeactivateMember: boolean;
    canRecoverAdministrator: boolean;
    lastAdministratorProtected: true;
    plainTokenVisible: false;
  };
  members: PortalMembership[];
  invitations: PortalInvitation[];
};

export type PortalMembershipCommandResult = {
  membership: PortalMembership;
  replayed: boolean;
  completedAt: string;
};

export type SurveyTaskSummary = {
  id: string;
  reference: string;
  customer: { key: string; displayName: string };
  site: { id: string; name: string; address: string };
  requiredSkills: string[];
  requiredQualification: string;
  accessWindow: { startsAt: string; endsAt: string };
  status: "pending_schedule" | "scheduled" | "submitted";
  version: number;
  assignedEngineer: {
    engineerKey: string;
    displayName: string;
    startsAt: string;
    endsAt: string;
  } | null;
};

export type SurveyTaskList = { tasks: SurveyTaskSummary[] };

export type SurveySchedulingOptions = {
  task: SurveyTaskSummary;
  recommendedSlot: { startsAt: string; endsAt: string };
  candidates: Array<{
    engineerKey: string;
    displayName: string;
    eligible: boolean;
    blockingReasons: string[];
    qualificationValidUntil: string | null;
  }>;
};

export type SurveyScheduleResult = {
  task: SurveyTaskSummary;
  replayed: boolean;
  completedAt: string;
};

export type SurveyChecklist = Partial<{
  siteAuthorization: string;
  propertyStatus: string;
  powerSupplyStatus: string;
  capacityAssessment: string;
  protectionAssessment: string;
  routeAssessment: string;
  locationAssessment: string;
  environmentAssessment: string;
  fireRiskAssessment: string;
}>;

export type SurveyResult =
  "installable" | "remediation_required" | "not_installable";

export type SurveyDraft = {
  draftSessionId: string;
  checklist: SurveyChecklist;
  result: SurveyResult | null;
  conclusion: string;
  updatedAt: string;
};

export type SurveyVersion = {
  id: string;
  taskId: string;
  versionNumber: number;
  revisionKind: "initial" | "reinspection" | "correction";
  correctsVersionId: string | null;
  correctionReason: string | null;
  checklist: Required<SurveyChecklist>;
  result: SurveyResult;
  conclusion: string;
  submittedBy: { identityKey: string; displayName: string; role: string };
  submittedAt: string;
  immutable: true;
};

export type SurveyTaskDetail = {
  task: SurveyTaskSummary;
  draft: SurveyDraft | null;
  versions: SurveyVersion[];
  capabilityBoundary: string;
  attachments: SurveyAttachment[];
};

export type SurveySubmitResult = {
  task: SurveyTaskSummary;
  surveyVersion: SurveyVersion;
  replayed: boolean;
  completedAt: string;
};

export type SurveyAttachment = {
  id: string;
  taskId: string;
  draftSessionId: string;
  surveyVersionId: string | null;
  fileName: string;
  contentType: "image/jpeg" | "image/png" | "image/webp" | "application/pdf";
  byteLength: number;
  quotaSizeBytes: number;
  sha256: string;
  visibility: "internal" | "customer";
  state: "draft" | "submitted";
  sanitized: boolean;
  metadataRemoved: boolean;
  uploadedAt: string;
};

export type SurveyAttachmentFile = {
  attachment: SurveyAttachment;
  bytes: Uint8Array;
};

export type InstallationContractVersionStatus =
  "draft" | "sent" | "withdrawn" | "rejected" | "expired" | "confirmed";

export type InstallationContractItem = {
  id: string;
  itemType: "product" | "installation_service" | "extra_construction";
  productModel: string | null;
  description: string;
  quantity: number;
  unitPriceMinor: number;
  lineTotalMinor: number;
};

export type InstallationContractVersion = {
  id: string;
  contractId: string;
  versionNumber: number;
  stateVersion: number;
  status: InstallationContractVersionStatus;
  frozen: boolean;
  validForDays: 7;
  surveyVersion: SurveyVersion;
  items: InstallationContractItem[];
  currency: "CNY";
  totalAmountMinor: number;
  createdAt: string;
  sentAt: string | null;
  expiresAt: string | null;
  customerDecision: "confirmed" | "rejected" | null;
  decidedAt: string | null;
  decidedBy: {
    identityKey: string;
    displayName: string;
    role: string;
  } | null;
};

export type InstallationContractSummary = {
  id: string;
  reference: string;
  status: "proposal" | "active";
  customer: { key: string; displayName: string };
  site: { id: string; name: string; address: string };
  currentVersion: InstallationContractVersion;
  activeVersionId: string | null;
  activatedAt: string | null;
};

export type InstallationContractList = {
  contracts: InstallationContractSummary[];
};

export type InstallationContractDetail = InstallationContractSummary & {
  history: InstallationContractVersion[];
  timeline: Array<{
    id: string;
    eventKey: string;
    summary: string;
    occurredAt: string;
  }>;
};

export type InstallationContractCommandResult = {
  contract: InstallationContractSummary;
  version: InstallationContractVersion;
  project?: {
    id: string;
    reference: string;
    contractId: string;
    contractVersionId: string;
    customerKey: string;
    siteId: string;
    status: "pending_schedule";
    createdAt: string;
  };
  replayed: boolean;
  completedAt: string;
};

export type InstallationContractDraftItemInput = {
  itemType: InstallationContractItem["itemType"];
  productModel: string | null;
  description: string;
  quantity: number;
  unitPriceMinor: number;
};

export type InstallationProjectStatus =
  | "pending_schedule"
  | "scheduled"
  | "installing"
  | "pending_customer_acceptance"
  | "completed"
  | "remediation"
  | "suspended"
  | "cancelled";

export type InstallationProject = {
  id: string;
  reference: string;
  status: InstallationProjectStatus;
  stateVersion: number;
  customer: { key: string; displayName: string };
  site: { id: string; name: string; address: string };
  contractId: string;
  contractVersionId: string;
  contractScope: {
    versionNumber: number;
    currency: "CNY";
    totalAmountMinor: number;
    plannedDevices: Array<{ productModel: string; quantity: number }>;
    items: InstallationContractItem[];
  };
  plannedDevices: Array<{ productModel: string; quantity: number }>;
  approvedLocation?: string;
  requiredSkills: string[];
  requiredQualification: string;
  accessWindow: { startsAt: string; endsAt: string };
  proposedSlot: { startsAt: string; endsAt: string };
  assignedEngineer: {
    engineerKey: string;
    displayName: string;
    startsAt: string;
    endsAt: string;
  } | null;
  devices: InstallationDevice[];
  projectChecks: {
    current: InstallationProjectTestVersion;
    versions: InstallationProjectTestVersion[];
  } | null;
  acceptance: {
    current: InstallationAcceptanceDecision;
    history: InstallationAcceptanceDecision[];
  } | null;
  installationWarranty: InstallationWarranty | null;
  technicalComplete: boolean;
  createdAt: string;
};

export type InstallationCheckResult = "passed" | "failed";

export type InstallationDeviceChecks = {
  nameplate: InstallationCheckResult;
  wiring: InstallationCheckResult;
  protection: InstallationCheckResult;
  grounding: InstallationCheckResult;
  powerOnSelfTest: InstallationCheckResult;
  chargingStart: InstallationCheckResult;
  chargingStop: InstallationCheckResult;
  abnormalStop: InstallationCheckResult;
  accessControl: InstallationCheckResult;
};

export type InstallationTestVersion = {
  id: string;
  versionNumber: number;
  correctsVersionId: string | null;
  correctionReason: string | null;
  checks: InstallationDeviceChecks;
  notes: string;
  passed: boolean;
  submittedBy: { identityKey: string; displayName: string; role: string };
  submittedAt: string;
  immutable: true;
};

export type InstallationDevice = {
  id: string;
  projectId: string;
  manufacturerKey: string;
  productModel: string;
  serialNumber: string;
  location: string;
  nameplateReference: string;
  status:
    "pending_acceptance" | "active" | "inactive_pending_inspection" | "retired";
  registeredAt: string;
  dispositionRequired: boolean;
  disposition: {
    id: string;
    note: string;
    recordedBy: { identityKey: string; displayName: string; role: string };
    recordedAt: string;
    immutable: true;
  } | null;
  ownership: {
    customerKey: string;
    siteId: string;
    startedAt: string;
  } | null;
  warranty: InstallationWarranty | null;
  testVersions: InstallationTestVersion[];
};

export type InstallationAcceptanceRejectionReason =
  | "delivery_deviation"
  | "cosmetic_damage"
  | "site_not_restored"
  | "material_missing";

export type InstallationAcceptanceDecision = {
  id: string;
  decisionNumber: number;
  decision: "accepted" | "rejected";
  rejectionReasonCode: InstallationAcceptanceRejectionReason | null;
  rejectionDetail: string | null;
  projectTestVersionId: string;
  deviceTestSnapshot: Array<{
    deviceId: string;
    testVersionId: string;
    testVersionNumber: number;
  }>;
  decidedBy: { identityKey: string; displayName: string; role: string };
  decidedAt: string;
  immutable: true;
};

export type InstallationWarranty = {
  id: string;
  startsAt: string;
  endsAt: string;
};

export type ServiceContractStatus =
  "pending_confirmation" | "active" | "expired" | "terminated";

export type ServiceContract = {
  id: string;
  reference: string;
  status: ServiceContractStatus;
  stateVersion: number;
  customer: { key: string; displayName: string };
  site: { id: string; name: string; address: string };
  versionNumber: number;
  renewsContractId: string | null;
  serviceLevel: "priority";
  serviceCalendar: {
    version: "priority-v1";
    schedule: "每日 08:00–22:00";
    timezone: "Asia/Shanghai";
  };
  slaPolicyVersion: "priority-sla-v1";
  startsAt: string;
  endsAt: string;
  effectiveEndsAt: string;
  proposedBy: { identityKey: string; displayName: string; role: string };
  proposedAt: string;
  confirmedBy: {
    identityKey: string;
    displayName: string;
    role: string;
  } | null;
  confirmedAt: string | null;
  termination: {
    id: string;
    status: "pending" | "approved";
    effectiveMode: "upon_approval" | "scheduled";
    effectiveAt: string | null;
    reason: string;
    proposedBy: { identityKey: string; displayName: string; role: string };
    proposedAt: string;
    approvedBy: {
      identityKey: string;
      displayName: string;
      role: string;
    } | null;
    approvedAt: string | null;
  } | null;
  devices: Array<{
    id: string;
    productModel: string;
    serialNumber: string;
    location: string;
    status: InstallationDevice["status"];
    deviceWarranty: InstallationWarranty | null;
    installationWarranty: InstallationWarranty | null;
  }>;
};

export type ServiceContractCommandResult = {
  contract: ServiceContract;
  replayed: boolean;
  completedAt: string;
};

export type ServiceContractWorkspace = {
  asOf: string;
  identity: {
    identityKey: string;
    displayName: string;
    role: string;
    readOnly: boolean;
  };
  contracts: ServiceContract[];
  proposalOptions: Array<{
    deviceId: string;
    customer: { key: string; displayName: string };
    site: { id: string; name: string; address: string };
    productModel: string;
    serialNumber: string;
    location: string;
    status: InstallationDevice["status"];
    installationAcceptedAt: string;
  }>;
  currentEntitlements: Array<{
    deviceId: string;
    serviceLevel: "standard" | "priority";
    serviceCalendar: {
      version: "standard-v1" | "priority-v1";
      schedule: "周一至周六 09:00–18:00" | "每日 08:00–22:00";
      timezone: "Asia/Shanghai";
    };
    contractId: string | null;
    contractVersionNumber: number | null;
    deviceWarranty: InstallationWarranty | null;
    installationWarranty: InstallationWarranty | null;
    warrantyDeterminesRepairCost: true;
    repairCostResponsibility: "pending_diagnosis";
  }>;
};

export type ServiceRequestWorkspace = {
  asOf: string;
  identity: {
    identityKey: "customer_admin" | "customer_operator";
    displayName: string;
    role: string;
    customerKey: string;
  };
  sites: Array<{
    id: string;
    customerKey: string;
    name: string;
    address: string;
  }>;
  devices: Array<{
    id: string;
    ordinal: number;
    customerKey: string;
    siteId: string;
    productModel: string;
    serialNumber: string;
    location: string;
    status: InstallationDevice["status"];
    deviceWarranty:
      (InstallationWarranty & { status: "active" | "expired" }) | null;
    installationWarranty:
      (InstallationWarranty & { status: "active" | "expired" }) | null;
    serviceEntitlement: {
      serviceLevel: "standard" | "priority";
      contractId: string | null;
      contractReference: string | null;
      contractStatus: "standard" | "active";
      serviceCalendarVersion: "standard-v1" | "priority-v1";
    };
    activeRequest: {
      id: string;
      reference: string;
      status:
        | "submitted"
        | "triage"
        | "in_progress"
        | "waiting_acceptance"
        | "cancellation_pending";
      severity: "safety_hazard" | "unavailable" | "degraded" | "consultation";
      acceptedAt: string;
    } | null;
    latestRequest: {
      id: string;
      reference: string;
      status: string;
      severity: "safety_hazard" | "unavailable" | "degraded" | "consultation";
      acceptedAt: string;
    } | null;
  }>;
};

export type ServiceRequestSymptom =
  | "burning_smell"
  | "smoke"
  | "abnormal_heat"
  | "charging_stopped"
  | "power_loss"
  | "intermittent_charging"
  | "unusual_noise"
  | "visible_damage"
  | "connector_problem"
  | "other";

export type ServiceSlaPauseReason = RestorationPauseReason;

export type ServiceSlaPause = {
  id: string;
  requestId: string;
  cycleNumber: number;
  stateVersion: number;
  status: "pending" | "approved" | "rejected" | "ended";
  reasonCode: ServiceSlaPauseReason;
  evidence: string;
  requestedBy: {
    identityKey: "dispatch" | "supervisor";
    displayName: string;
    role: string;
  };
  requestedAt: string;
  startsAt: string;
  reviewedBy: {
    identityKey: "supervisor";
    displayName: string;
    role: string;
  } | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
  endedBy: {
    identityKey: "customer_admin" | "dispatch" | "supervisor";
    displayName: string;
    role: string;
  } | null;
  endedAt: string | null;
};

export type ServiceSlaThresholdEvent = {
  id: string;
  kind: "warning" | "breach";
  thresholdPercent: 75 | 100;
  occurredAt: string;
  detectedAt: string;
  immutable: true;
};

export type ServiceSlaClock = {
  kind: "response" | "restoration";
  targetMinutes: number;
  startedAt: string;
  calendarVersion: "standard-v1" | "priority-v1" | "safety-24x7-v1";
  elapsedMinutes: number;
  remainingMinutes: number;
  pausedMinutes: number;
  dueAt: string;
  status: "on_track" | "warning" | "paused" | "met" | "breached" | "cancelled";
  warning: ServiceSlaThresholdEvent | null;
  breach: ServiceSlaThresholdEvent | null;
  result: "met" | "breached" | "cancelled" | null;
  stoppedAt: string | null;
  activePause: ServiceSlaPause | null;
};

export type TemporaryRestorationDecision = {
  decision: "accepted" | "rejected";
  rejectionReason: string | null;
  decidedBy: {
    identityKey: "customer_admin" | "customer_operator";
    displayName: string;
    role: string;
  };
  decidedAt: string;
};

export type TemporaryRestorationProposal = {
  id: string;
  requestId: string;
  workOrderId: string;
  serviceVisitId: string;
  version: number;
  stateVersion: number;
  status: "pending" | "accepted" | "rejected";
  availableDeviceIds: string[];
  excludedDeviceId: string;
  safetyBoundary: string;
  effectiveScope: string;
  evidence: string;
  proposedBy: {
    identityKey: "engineer";
    displayName: string;
    role: string;
  };
  proposedAt: string;
  decision: TemporaryRestorationDecision | null;
  immutable: true;
};

export type TemporaryRestorationState = {
  proposal: TemporaryRestorationProposal | null;
  proposals: TemporaryRestorationProposal[];
  decision: TemporaryRestorationDecision | null;
  lastDecision: TemporaryRestorationDecision | null;
};

export type ServiceRequestDetail = {
  request: {
    id: string;
    reference: string;
    stateVersion: number;
    status: string;
    severity: "safety_hazard" | "unavailable" | "degraded" | "consultation";
    priority: "emergency" | "high" | "normal" | "low";
    symptoms: ServiceRequestSymptom[];
    description: string;
    attachments: Array<{
      id: string;
      name: string;
      mediaType: "image/jpeg" | "image/png" | "image/webp";
      sizeBytes: number;
      visibility: "private";
      immutable: true;
      downloadUrl: string;
    }>;
    contactSnapshot: {
      displayName: string;
      email: string | null;
      phone?: string;
      title?: string | null;
      membershipRole?: "customer_admin" | "customer_operator";
    };
    origin: {
      type: "customer_portal" | "assisted";
      channel: "simulated_phone" | "simulated_email" | "in_person" | null;
      recordedBy: {
        identityKey: "dispatch";
        displayName: string;
        role: string;
      } | null;
    };
    acceptedAt: string;
  };
  supplements: Array<{
    id: string;
    version: number;
    source: "customer_portal" | "assisted";
    sourceChannel: "simulated_phone" | "simulated_email" | "in_person" | null;
    reportContactSnapshot: {
      displayName: string;
      phone: string | null;
      email: string | null;
      title: string | null;
    } | null;
    symptoms: ServiceRequestSymptom[];
    description: string;
    attachments: ServiceRequestDetail["request"]["attachments"];
    severityBefore:
      "safety_hazard" | "unavailable" | "degraded" | "consultation";
    severityAfter:
      "safety_hazard" | "unavailable" | "degraded" | "consultation";
    submittedBy: {
      identityKey: string;
      displayName: string;
      role: string;
    };
    submittedAt: string;
    immutable: true;
  }>;
  safetySupplement: {
    id: string;
    previousSeverity: "unavailable" | "degraded" | "consultation";
    symptoms: ServiceRequestSymptom[];
    description: string;
    attachments: ServiceRequestDetail["request"]["attachments"];
    reportedByIdentityKey: "customer_admin" | "customer_operator";
    reportedAt: string;
    immutable: true;
  } | null;
  device: {
    id: string;
    productModel: string;
    serialNumber: string;
    location: string;
    status: InstallationDevice["status"];
    remotePowerState: "unknown";
  };
  entitlementSnapshot: {
    id: string;
    serviceRequestObjectId: string;
    deviceId: string;
    acceptedAt: string;
    serviceLevel: "standard" | "priority";
    contractId: string | null;
    contractVersionNumber: number | null;
    serviceCalendarVersion: "standard-v1" | "priority-v1";
    slaPolicyVersion: "standard-sla-v1" | "priority-sla-v1";
    deviceWarranty: InstallationWarranty | null;
    installationWarranty: InstallationWarranty | null;
    warrantyDeterminesRepairCost: true;
    immutable: true;
    createdAt: string;
  };
  sla: {
    cycleNumber: number;
    responseTargetMinutes: number;
    restorationTargetMinutes: number | null;
    appliedCalendarVersion: "standard-v1" | "priority-v1" | "safety-24x7-v1";
    startedAt: string;
    responseStartedAt: string;
    restorationStartedAt: string | null;
    responseDueAt: string;
    restorationDueAt: string | null;
    responseStoppedAt: string | null;
    restorationStoppedAt: string | null;
    responseResult: "met" | "breached" | "cancelled" | null;
    restorationResult: "met" | "breached" | "cancelled" | null;
    response?: ServiceSlaClock;
    restoration?: ServiceSlaClock | null;
    pauses?: ServiceSlaPause[];
  };
  safetyHazard: {
    id: string;
    hazardType: "electrical_fire_risk";
    status: "open" | "controlled" | "cleared";
    recordedAt: string;
  } | null;
  workOrder: {
    id: string;
    reference: string;
    stateVersion?: number;
    status: string;
    emergency: boolean;
    currentEngineer: null;
    nextVisit: null;
    currentResponsibility?: {
      id: string;
      workOrderId: string;
      engineer: { displayName: string };
      acceptedAt: string;
    } | null;
  } | null;
  cancellation: {
    id: string;
    status: "completed" | "pending";
    reason: string;
    blockers: Array<
      "safety_disposition" | "field_work" | "parts_reconciliation"
    >;
    requestedBy: {
      identityKey: "customer_admin" | "customer_operator";
      displayName: string;
      role: string;
    };
    requestedAt: string;
  } | null;
  remoteAssignment: {
    id: string;
    engineerKey: string;
    engineer: {
      identityKey: "engineer";
      displayName: string;
    };
    requiredSkill: string;
    assignedBy: {
      identityKey: "dispatch";
      displayName: string;
      role: string;
    };
    assignedAt: string;
    immutable: true;
  } | null;
  remoteServiceRecords: Array<{
    id: string;
    version: number;
    customerSymptoms: string;
    guidanceSteps: RemoteServiceGuidanceStep[];
    customerFeedback: string;
    durationMinutes: number;
    correctionOfRecordId: string | null;
    correctionReason: string | null;
    submittedBy: {
      identityKey: "engineer";
      displayName: string;
      role: string;
    };
    submittedAt: string;
    immutable: true;
  }>;
  remoteOnsiteFallback: {
    id: string;
    workOrderId: string;
    customerSummary: string;
    reason: string | null;
    transitionedBy: {
      identityKey: "dispatch";
      displayName: string;
      role: string;
    } | null;
    transitionedAt: string;
    immutable: true;
  } | null;
  temporaryRestoration: TemporaryRestorationState;
  diagnosis?: ServiceVisitDiagnosis | null;
  warrantyClassification?: WarrantyClassificationState;
  paidRepair?: PaidRepairPlanState;
  fulfillmentResult:
    | {
        type: "customer_cancelled";
        final: true;
        recordedAt: string;
      }
    | {
        type: "provider_rejected";
        final: true;
        reasonCode:
          | "invalid_customer_device_relationship"
          | "not_charging_device_after_sales"
          | "no_meaningful_content";
        reasonDetail: string;
        recordedAt: string;
      }
    | {
        type: "remote_resolution";
        final: true;
        remoteRecordId: string;
        recordedAt: string;
      }
    | {
        type: "temporary_restoration";
        final: false;
        proposalId: string;
        proposalVersion: number;
        availableDeviceIds: string[];
        excludedDeviceId: string;
        recordedAt: string;
      }
    | {
        type: "customer_unauthorized_repair";
        final: true;
        reason: "declined" | "expired";
        planId: string;
        planVersion: number;
        recordedAt: string;
        deviceRestored: false;
      }
    | null;
  customerConfirmation:
    | { result: "not_applicable" }
    | {
        result: "accepted";
        remoteRecordId: string;
        remoteRecordVersion: number;
        confirmedBy: {
          identityKey: "customer_admin" | "customer_operator";
          displayName: string;
          role: string;
        };
        confirmedAt: string;
      }
    | {
        result: "accepted" | "rejected";
        kind: "temporary_restoration";
        proposalId: string;
        proposalVersion: number;
        rejectionReason: string | null;
        confirmedBy: {
          identityKey: "customer_admin" | "customer_operator";
          displayName: string;
          role: string;
        };
        confirmedAt: string;
      }
    | null;
  safetyGuidance: {
    title: string;
    steps: string[];
    deviceMarkedInactivePendingInspection: boolean;
    remoteDisconnectionClaimed: false;
    boundary: string;
  } | null;
  timeline: Array<{
    id: string;
    eventKey: string;
    summary: string;
    actorKey: string | null;
    occurredAt: string;
  }>;
};

export type SubmitServiceRequestResult = ServiceRequestDetail & {
  replayed: boolean;
  existingActiveRequest: boolean;
  completedAt: string;
};

export type ServiceRequestCommandResult = ServiceRequestDetail & {
  replayed: boolean;
  completedAt: string;
};

export type TemporaryRestorationCommandResult = ServiceRequestCommandResult & {
  proposal: TemporaryRestorationProposal;
};

export type WarrantyClassificationWorkspace = {
  asOf: string;
  identity: {
    identityKey: "supervisor" | "reviewer";
    displayName: string;
    role: string;
  };
  items: Array<{
    request: Pick<
      ServiceRequestDetail["request"],
      "id" | "reference" | "severity" | "status"
    >;
    device: Pick<
      ServiceRequestDetail["device"],
      "id" | "productModel" | "serialNumber" | "location" | "status"
    >;
    entitlementSnapshot: ServiceRequestDetail["entitlementSnapshot"];
    diagnosis: ServiceVisitDiagnosis;
    classification: WarrantyClassificationState;
    allowedClassifications: WarrantyClassification[];
  }>;
};

export type DispatchServiceRequestDetail = ServiceRequestDetail & {
  customer: { key: string; displayName: string };
  site: { id: string; name: string; address: string };
  firstResponse: {
    id: string;
    channel: "simulated_phone" | "portal_follow_up" | "in_person";
    summary: string;
    respondedBy: {
      identityKey: "dispatch";
      displayName: string;
      role: string;
    };
    respondedAt: string;
    immutable: true;
  } | null;
  systemAssessment: {
    severity: ServiceRequestDetail["request"]["severity"];
    priority: ServiceRequestDetail["request"]["priority"];
  };
  triageDecision: {
    id: string;
    systemSeverity: ServiceRequestDetail["request"]["severity"];
    systemPriority: ServiceRequestDetail["request"]["priority"];
    finalSeverity: ServiceRequestDetail["request"]["severity"];
    finalPriority: ServiceRequestDetail["request"]["priority"];
    severityOverrideReason: string | null;
    priorityOverrideReason: string | null;
    decision: "rejected" | "remote" | "onsite";
    rejectionReasonCode:
      | "invalid_customer_device_relationship"
      | "not_charging_device_after_sales"
      | "no_meaningful_content"
      | null;
    rejectionReasonDetail: string | null;
    workOrderId: string | null;
    decidedBy: {
      identityKey: "dispatch";
      displayName: string;
      role: string;
    };
    decidedAt: string;
    immutable: true;
  } | null;
  triageSupersession: {
    id: string;
    triageDecisionId: string;
    workOrderId: string | null;
    reason: "safety_escalation";
    requiredDecision: "onsite";
    supersededAt: string;
    immutable: true;
  } | null;
};

export type DispatchServiceRequestCommandResult =
  DispatchServiceRequestDetail & {
    replayed: boolean;
    completedAt: string;
  };

export type DispatchWorkOrderContext = {
  id: string;
  reference: string;
  stateVersion: number;
  status: string;
  emergency: boolean;
  plannedVisit: {
    startsAt: string;
    endsAt: string;
    timezone: "Asia/Shanghai";
  };
  nextVisit: {
    id: string;
    status: ServiceVisitStatus;
    startsAt: string;
    endsAt: string;
    engineer: { displayName: string };
  } | null;
  visitCount: number;
  fulfillment: {
    result: ServiceRequestDetail["fulfillmentResult"];
    customerConfirmation: ServiceRequestDetail["customerConfirmation"];
  };
  risk: {
    severity: ServiceRequestDetail["request"]["severity"];
    priority: ServiceRequestDetail["request"]["priority"];
    safetyHazard: boolean;
  };
  device: Pick<
    ServiceRequestDetail["device"],
    "id" | "productModel" | "serialNumber" | "location" | "status"
  >;
  site: { id: string; name: string; address: string };
  accessIntent: string;
  currentResponsibility: {
    id: string;
    workOrderId: string;
    engineer: {
      displayName: string;
      safetyQualificationExpiresAt: string | null;
    };
    acceptedAt: string;
  } | null;
};

export type DispatchEngineerCandidate = {
  id: string;
  displayName: string;
  eligible: boolean;
  ineligibilityReasons: string[];
  matchingBasis: string[];
  safetyQualification: {
    validUntil: string;
    validForPlannedVisit: boolean;
  };
  workHours: {
    label: string;
    startsAt: string;
    endsAt: string;
    fitsPlannedVisit: boolean;
  };
  demoDistance: {
    label: "演示距离";
    order: number;
    boundary: string;
  };
};

export type DispatchWorkOrderCandidates = {
  asOf: string;
  identity: {
    identityKey: "dispatch" | "supervisor";
    displayName: string;
    role: string;
  };
  workOrder: DispatchWorkOrderContext;
  activeInvitation: DispatchInvitation | null;
  candidates: DispatchEngineerCandidate[];
};

export type DispatchInvitation = {
  id: string;
  stateVersion: number;
  status: "active" | "withdrawn" | "rejected" | "expired" | "accepted";
  timeoutMinutes: 5 | 15;
  expiresAt: string;
  remainingSeconds: number;
  engineer: { id: string; displayName: string };
  workOrder: DispatchWorkOrderContext;
  matchingBasis: string[];
  invitedBy: {
    identityKey: "dispatch";
    displayName: string;
    role: string;
  };
  invitedAt: string;
  withdrawnAt: string | null;
  rejectionReason: string | null;
  rejectedAt: string | null;
  acceptedAt: string | null;
  immutable: boolean;
};

export type EngineerDispatchInvitationWorkspace = {
  asOf: string;
  identity: {
    identityKey: "engineer";
    displayName: string;
    role: string;
  };
  pending: DispatchInvitation[];
  currentResponsibilities: Array<{
    id: string;
    workOrderId: string;
    workOrder: DispatchWorkOrderContext;
    acceptedAt: string;
  }>;
};

export type DispatchInvitationCommandResult = {
  invitation: DispatchInvitation;
  workOrder: DispatchWorkOrderContext;
  currentResponsibility?: {
    id: string;
    workOrderId: string;
    engineer: { displayName: string };
    acceptedAt: string;
  };
  replayed: boolean;
  completedAt: string;
};

export type ServiceVisitStatus =
  "scheduled" | "in_service" | "completed" | "reassigned";

export type PhysicalIsolationChecklist = {
  siteSafetyConfirmed: boolean;
  inputPowerDisconnected: boolean;
  lockedAndTagged: boolean;
  isolationVerified: boolean;
};

export type PhysicalIsolationAttachment = {
  id: string;
  fileName: string;
  contentType: "image/jpeg" | "image/png" | "image/webp" | "application/pdf";
  sizeBytes: number;
  sha256: string;
  state: "submitted";
  sanitized: boolean;
  metadataRemoved: boolean;
  submittedAt: string;
};

export type PhysicalIsolationRecord = {
  id: string;
  version: number;
  visitId: string;
  workOrderId: string;
  requestId: string;
  deviceId: string;
  correctsRecordId: string | null;
  correctionReason: string | null;
  checklist: PhysicalIsolationChecklist;
  method: "upstream_breaker_loto" | "local_isolator_loto";
  methodDetail: string;
  confirmedBy: {
    identityKey: "engineer";
    displayName: string;
    role: string;
  };
  confirmedAt: string;
  submittedAt: string;
  immutable: true;
  attachments: PhysicalIsolationAttachment[];
};

/** 诊断记录只追加，不会改写客户最初报修的症状或成为结案事实。 */
export type ServiceVisitDiagnosisConclusion =
  "confirmed_fault" | "not_reproduced";

export type FaultCause =
  | "manufacturing_defect"
  | "installation_defect"
  | "external_cause"
  | "improper_use"
  | "normal_wear";

export type ServiceVisitInspectionSteps = {
  safetyIsolation: boolean;
  protectiveEarth: boolean;
  insulationResistance: boolean;
  chargingFunction: boolean;
};

export type ServiceVisitDiagnosis = {
  id: string;
  requestId: string;
  workOrderId: string;
  visitId: string;
  version: number;
  stateVersion: number;
  customerSymptoms: ServiceRequestSymptom[];
  conclusion: ServiceVisitDiagnosisConclusion;
  diagnosisSummary: string;
  faultCause: FaultCause | null;
  inspectionSteps: ServiceVisitInspectionSteps;
  evidence: string;
  customerVisibility: "customer_visible" | "internal";
  recordedBy: {
    identityKey: "engineer";
    displayName: string;
    role: string;
  };
  recordedAt: string;
  immutable: true;
};

export type WarrantyClassification =
  "device_warranty" | "installation_warranty" | "customer_paid";

export type WarrantyClassificationDecision = {
  id: string;
  requestId: string;
  diagnosisId: string;
  diagnosisVersion: number;
  stateVersion: number;
  entitlementSnapshotId: string;
  classification: WarrantyClassification;
  rationale: string;
  decidedBy: {
    identityKey: "supervisor";
    displayName: string;
    role: string;
  };
  decidedAt: string;
  immutable: true;
};

export type WarrantyClassificationDispute = {
  id: string;
  requestId: string;
  originalDecisionId: string;
  originalDecisionVersion: number;
  stateVersion: number;
  reason: string;
  evidence: string;
  raisedBy: {
    identityKey: "customer_admin";
    displayName: string;
    role: string;
  };
  raisedAt: string;
  immutable: true;
};

export type WarrantyClassificationReview = {
  id: string;
  requestId: string;
  originalDecisionId: string;
  originalDecisionVersion: number;
  disputeId: string;
  disputeVersion: number;
  classification: WarrantyClassification;
  rationale: string;
  reviewedBy: {
    identityKey: "reviewer";
    displayName: string;
    role: string;
  };
  reviewedAt: string;
  immutable: true;
};

export type WarrantyClassificationState = {
  decision: WarrantyClassificationDecision | null;
  dispute: WarrantyClassificationDispute | null;
  reviews: WarrantyClassificationReview[];
  effectiveClassification: WarrantyClassification | null;
};

export type PaidRepairPlanStatus =
  | "awaiting_customer_decision"
  | "authorized"
  | "declined"
  | "expired"
  | "superseded"
  | "warranty_review_pending"
  | "warranty_review_changed_responsibility";

export type PaidRepairPart = {
  sku: string;
  name: string;
  quantity: number;
  unitPriceCnyFen: number;
};

export type PaidRepairPlan = {
  id: string;
  requestId: string;
  version: number;
  stateVersion: 1;
  originalDecisionId: string;
  originalDecisionVersion: number;
  diagnosisId: string;
  diagnosisVersion: number;
  repairScope: string;
  parts: PaidRepairPart[];
  serviceLaborMinutes: number;
  quotedPrice: { currency: "CNY"; amountFen: number };
  publishedBy: {
    identityKey: "supervisor";
    displayName: string;
    role: string;
  };
  publishedAt: string;
  expiresAt: string;
  status: PaidRepairPlanStatus;
  decision: {
    id: string;
    decision: "authorize" | "decline";
    decidedBy: {
      identityKey: "customer_admin";
      displayName: string;
      role: string;
    };
    decidedAt: string;
    immutable: true;
  } | null;
  expiration: {
    id: string;
    expiredAt: string;
    detectedAt: string;
    immutable: true;
  } | null;
  slaPause: {
    id: string;
    status: "approved" | "ended";
    startsAt: string;
    endedAt: string | null;
    reasonCode: "awaiting_paid_repair_decision";
  } | null;
  immutable: true;
};

export type PaidRepairPlanState = {
  versions: PaidRepairPlan[];
  currentPlan: PaidRepairPlan | null;
  currentFeeResponsibility: WarrantyClassification | null;
  authorizationAllowed: boolean;
};

export type PaidRepairPlanCommandResult = ServiceRequestCommandResult & {
  paidRepairPlan: PaidRepairPlan;
};

export type ServiceVisit = {
  id: string;
  stateVersion: number;
  status: ServiceVisitStatus;
  workOrder: {
    id: string;
    reference: string;
    stateVersion: number;
    status: string;
    risk: DispatchWorkOrderContext["risk"];
    device: DispatchWorkOrderContext["device"];
    site: DispatchWorkOrderContext["site"];
    accessIntent: string;
  };
  engineer: { id: string; displayName: string };
  scheduledWindow: {
    startsAt: string;
    endsAt: string;
    timezone: "Asia/Shanghai";
  };
  customerWindow: {
    startsAt: string;
    endsAt: string;
    timezone: "Asia/Shanghai";
  };
  purpose: string;
  customerSymptoms: ServiceRequestSymptom[];
  safetyBoundary: string | null;
  arrivedAt: string | null;
  departedAt: string | null;
  actualServiceMinutes: number | null;
  reassignedAt: string | null;
  canCurrentEngineerOperate: boolean;
  physicalIsolation: PhysicalIsolationRecord | null;
  physicalIsolationQualificationHandoff: {
    qualificationExpiresAt: string;
    authorizedByIdentityKey: "supervisor";
    reason: string;
    recordedAt: string;
    immutable: true;
  } | null;
  physicalIsolationRequired: boolean;
  diagnosis?: ServiceVisitDiagnosis | null;
  temporaryRestorationAvailableDeviceIds: string[];
  temporaryRestoration: TemporaryRestorationState;
};

export type ServiceVisitCommandResult = {
  visit: ServiceVisit;
  workOrder: DispatchWorkOrderContext;
  replayed: boolean;
  completedAt: string;
};

export type PhysicalIsolationCommandResult = ServiceVisitCommandResult & {
  isolation: PhysicalIsolationRecord;
};

export type ServiceVisitDiagnosisCommandResult = ServiceVisitCommandResult & {
  diagnosis: ServiceVisitDiagnosis;
};

export type EngineerCurrentServiceVisitWorkspace = {
  asOf: string;
  identity: {
    identityKey: "engineer";
    displayName: string;
    role: string;
  };
  currentVisit: ServiceVisit | null;
  existingVisits: ServiceVisit[];
};

export type WorkOrderTransferRequest = {
  id: string;
  stateVersion: number;
  status: "pending" | "fulfilled";
  workOrderId: string;
  responsibilityId: string;
  reason: string;
  requestedBy: {
    identityKey: "engineer";
    displayName: string;
    role: string;
  };
  requestedAt: string;
  resolvedAt: string | null;
};

export type WorkOrderTransferRequestCommandResult = {
  transferRequest: WorkOrderTransferRequest;
  workOrder: DispatchWorkOrderContext;
  replayed: boolean;
  completedAt: string;
};

export type WorkOrderTransfer = {
  id: string;
  workOrderId: string;
  responsibilityId: string;
  authority: "dispatch" | "supervisor";
  previousEngineer: { id: string; displayName: string };
  reason: string;
  startedAtTransfer: boolean;
  safetyScenario: boolean;
  transferredAt: string;
};

export type WorkOrderTransferCommandResult = {
  transfer: WorkOrderTransfer;
  workOrder: DispatchWorkOrderContext;
  replayed: boolean;
  completedAt: string;
};

export type DispatchWorkOrderList = {
  asOf: string;
  identity: {
    identityKey: "dispatch" | "supervisor";
    displayName: string;
    role: string;
  };
  workOrders: DispatchWorkOrderContext[];
};

export type DispatchWorkOrderDetail = {
  asOf: string;
  identity: {
    identityKey: "dispatch" | "supervisor";
    displayName: string;
    role: string;
  };
  workOrder: DispatchWorkOrderContext;
  visits: ServiceVisit[];
  invitationHistory: DispatchInvitation[];
  transferHistory: WorkOrderTransfer[];
  fulfillment: {
    result: ServiceRequestDetail["fulfillmentResult"];
    customerConfirmation: ServiceRequestDetail["customerConfirmation"];
  };
  sla: ServiceRequestDetail["sla"];
  timeline: ServiceRequestDetail["timeline"];
};

export type RemoteServiceGuidanceStep = {
  instruction: string;
  visibility: "customer_visible" | "internal";
};

export type EngineerRemoteServiceRequestDetail = ServiceRequestDetail & {
  remoteAssignment: NonNullable<ServiceRequestDetail["remoteAssignment"]>;
};

export type EngineerRemoteServiceWorkspace = {
  asOf: string;
  identity: {
    identityKey: "engineer";
    displayName: string;
    role: string;
  };
  items: EngineerRemoteServiceRequestDetail[];
};

export type EngineerRemoteServiceCommandResult =
  EngineerRemoteServiceRequestDetail & {
    replayed: boolean;
    completedAt: string;
  };

export type DispatchTriageQueue = {
  asOf: string;
  filter: "all" | "safety" | "sla_risk" | "business_blocked";
  identity: {
    identityKey: "dispatch";
    displayName: string;
    role: string;
  };
  counts: {
    all: number;
    safety: number;
    slaRisk: number;
    businessBlocked: number;
  };
  items: Array<{
    request: DispatchServiceRequestDetail["request"];
    customer: DispatchServiceRequestDetail["customer"];
    site: DispatchServiceRequestDetail["site"];
    device: DispatchServiceRequestDetail["device"];
    entitlementSnapshot: DispatchServiceRequestDetail["entitlementSnapshot"];
    systemAssessment: DispatchServiceRequestDetail["systemAssessment"];
    firstResponse: DispatchServiceRequestDetail["firstResponse"];
    workOrder: DispatchServiceRequestDetail["workOrder"];
    sla: DispatchServiceRequestDetail["sla"] & {
      responseRisk: "breached" | "at_risk" | "on_track" | "stopped";
      restorationRisk:
        "breached" | "at_risk" | "on_track" | "stopped" | "not_applicable";
      highestRisk: "breached" | "at_risk" | "on_track";
    };
    businessBlockage:
      | "safety_stop"
      | "full_service_blocked"
      | "partial_degradation"
      | "consultation";
    allowedActions: {
      recordFirstResponse: boolean;
      triage: boolean;
    };
  }>;
  remoteFollowups: DispatchServiceRequestDetail[];
};

export type SlaPauseCommandResult = {
  pause: ServiceSlaPause;
  replayed: boolean;
  completedAt: string;
};

export type SlaSupervision = {
  asOf: string;
  identity: {
    identityKey: "supervisor";
    displayName: string;
    role: string;
  };
  counts: {
    pendingApprovals: number;
    activePauses: number;
    warnings: number;
    breaches: number;
  };
  items: Array<{
    request: Pick<
      ServiceRequestDetail["request"],
      "id" | "reference" | "status" | "severity" | "priority" | "acceptedAt"
    >;
    customer: { key: string; displayName: string };
    site: { id: string; name: string };
    device: {
      id: string;
      serialNumber: string;
      location: string;
      status: InstallationDevice["status"];
    };
    currentResponsibility: string;
    sla: ServiceRequestDetail["sla"];
  }>;
};

export type AssistedServiceRequestOptions = {
  asOf: string;
  identity: {
    identityKey: "dispatch";
    displayName: string;
    role: string;
  };
  channels: Array<{
    value: "simulated_phone" | "simulated_email" | "in_person";
    label: string;
  }>;
  devices: Array<{
    id: string;
    ordinal: number;
    customerKey: string;
    customerName: string;
    siteId: string;
    siteName: string;
    productModel: string;
    serialNumber: string;
    location: string;
    status: InstallationDevice["status"];
    activeRequest: {
      id: string;
      reference: string;
      stateVersion: number;
      status: string;
      severity: ServiceRequestDetail["request"]["severity"];
    } | null;
  }>;
  contacts: Array<{
    id: string;
    customerKey: string;
    displayName: string;
    phone: string;
    email: string | null;
    title: string | null;
  }>;
};

export type InstallationProjectTestVersion = {
  id: string;
  versionNumber: number;
  correctsVersionId: string | null;
  correctionReason: string | null;
  checks: {
    siteRestoration: InstallationCheckResult;
    labels: InstallationCheckResult;
    userInstructions: InstallationCheckResult;
  };
  notes: string;
  passed: boolean;
  submittedBy: { identityKey: string; displayName: string; role: string };
  submittedAt: string;
  immutable: true;
};

export type InstallationProjectSchedulingOptions = {
  project: InstallationProject;
  recommendedSlot: { startsAt: string; endsAt: string };
  candidates: Array<{
    engineerKey: string;
    displayName: string;
    eligible: boolean;
    blockingReasons: string[];
    qualificationValidUntil: string | null;
  }>;
};

export type InstallationProjectList = { projects: InstallationProject[] };

export type InstallationProjectCommandResult = {
  project: InstallationProject;
  replayed: boolean;
  completedAt: string;
};

export type InstallationChangeDecision = {
  decision: "approved" | "rejected";
  reason: string | null;
  identityKey: string;
  displayName: string;
  decidedAt: string;
};

export type InstallationChange = {
  id: string;
  reference: string;
  project: {
    id: string;
    reference: string;
    customerKey: string;
    siteId: string;
  };
  targetProjectVersion: number;
  stateVersion: number;
  status: "pending" | "approved" | "rejected";
  originalContractVersionId: string;
  originalScope: {
    productModel: string;
    quantity: number;
    location: string;
  };
  proposedScope: {
    productModel: string;
    quantity: number;
    location: string;
  };
  reason: string;
  affectedObjects: Array<{
    type: "installation_project" | "installation_contract_version" | "site";
    id: string;
    reference?: string;
  }>;
  requiresReinspection: boolean;
  surveyRelationship: {
    originalVersion: SurveyVersion;
    replacementVersion: SurveyVersion | null;
  };
  decisions: {
    customer: InstallationChangeDecision | null;
    supervisor: InstallationChangeDecision | null;
  };
  proposedBy: {
    identityKey: string;
    displayName: string;
    role: string;
  };
  proposedAt: string;
  finalizedAt: string | null;
  events: Array<{
    id: string;
    eventKey: string;
    summary: string;
    actorKey: string | null;
    occurredAt: string;
  }>;
};

export type InstallationChangeCommandResult = {
  change: InstallationChange;
  project: InstallationProject | null;
  replayed: boolean;
  completedAt: string;
};

export type InstallationChangeList = { changes: InstallationChange[] };

export type DataCorrection = {
  id: string;
  reference: string;
  targetType: "customer_name" | "site_address";
  customerKey: string;
  siteId: string | null;
  targetProjectionVersion: number;
  stateVersion: number;
  status: "pending" | "approved" | "rejected";
  originalValue: string;
  newValue: string;
  reason: string;
  affectedScope: string[];
  proposedBy: {
    identityKey: string;
    displayName: string;
    role: string;
  };
  proposedAt: string;
  approvedBy: {
    identityKey: string;
    displayName: string;
    role: string;
  } | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  events: Array<{
    id: string;
    eventKey: string;
    summary: string;
    actorKey: string;
    occurredAt: string;
  }>;
};

export type DataCorrectionCommandResult = {
  correction: DataCorrection;
  replayed: boolean;
  completedAt: string;
};

export type DataCorrectionList = { corrections: DataCorrection[] };

export interface SandboxStore {
  provision(input: ProvisionSandboxInput): Promise<SandboxSnapshot>;
  reset(input: ResetSandboxInput): Promise<SandboxSnapshot>;
  updateJourney(input: UpdateJourneyInput): Promise<SandboxSnapshot>;
  getCurrent(input: {
    sandboxId: string;
    sessionTokenHash: string;
  }): Promise<SandboxSnapshot | null>;
  switchIdentity(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityKey: string;
    expectedIdentityRevision: number;
  }): Promise<SandboxSnapshot>;
  listObjects(input: {
    sandboxId: string;
    sessionTokenHash: string;
  }): Promise<AuthorizedObjectList>;
  listLeads(input: {
    sandboxId: string;
    sessionTokenHash: string;
    owner?: string;
    stage?: LeadStage;
    next?: "overdue" | "today" | "next7" | "none";
  }): Promise<LeadList>;
  getLead(input: {
    sandboxId: string;
    sessionTokenHash: string;
    leadId: string;
  }): Promise<LeadDetail | null>;
  createLead(input: {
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
  }): Promise<LeadCommandResult>;
  executeLeadCommand(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    leadId: string;
    commandKey:
      "record-follow-up" | "change-owner" | "advance-stage" | "mark-lost";
    expectedVersion: number;
    idempotencyKey: string;
    payload: Record<string, unknown>;
  }): Promise<LeadCommandResult>;
  convertLead(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    leadId: string;
    expectedVersion: number;
    idempotencyKey: string;
    payload: Record<string, unknown>;
  }): Promise<LeadConversionResult>;
  getLeadConversionOptions(input: {
    sandboxId: string;
    sessionTokenHash: string;
    leadId: string;
    customerName?: string;
    contactName?: string;
    siteName?: string;
  }): Promise<LeadConversionOptions | null>;
  getCustomer(input: {
    sandboxId: string;
    sessionTokenHash: string;
    customerKey: string;
  }): Promise<CustomerDetail | null>;
  listCustomers(input: {
    sandboxId: string;
    sessionTokenHash: string;
    query?: string;
    customerType?: CustomerType;
  }): Promise<CustomerList>;
  createPortalInvitation(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    customerKey: string;
    idempotencyKey: string;
    inviteeName: string;
    inviteeEmail: string;
    reason?: string;
    tokenHash: string;
  }): Promise<PortalInvitationCommandResult>;
  acceptPortalInvitation(input: {
    sandboxId: string;
    customerKey: string;
    idempotencyKey: string;
    tokenHash: string;
  }): Promise<PortalInvitationAcceptanceResult>;
  consumePortalInvitationPermit(input: {
    sandboxId: string;
    maxRequests: number;
    windowMs: number;
  }): Promise<WritePermit>;
  recordPortalInvitationAcceptanceDenial(input: {
    sandboxId: string;
    sessionTokenHash: string;
    customerKey: string;
    tokenHash: string;
  }): Promise<void>;
  revokePortalInvitation(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    customerKey: string;
    invitationId: string;
    expectedVersion: number;
    idempotencyKey: string;
  }): Promise<PortalInvitationCommandResult>;
  getCustomerPortalAccess(input: {
    sandboxId: string;
    sessionTokenHash: string;
    customerKey: string;
  }): Promise<CustomerPortalAccess>;
  deactivatePortalMembership(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    customerKey: string;
    membershipId: string;
    expectedVersion: number;
    idempotencyKey: string;
    reason: string;
  }): Promise<PortalMembershipCommandResult>;
  listSurveyTasks(input: {
    sandboxId: string;
    sessionTokenHash: string;
  }): Promise<SurveyTaskList>;
  getSurveySchedulingOptions(input: {
    sandboxId: string;
    sessionTokenHash: string;
    taskId: string;
  }): Promise<SurveySchedulingOptions>;
  scheduleSurveyTask(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    taskId: string;
    expectedVersion: number;
    idempotencyKey: string;
    engineerKey: string;
    startsAt: string;
    endsAt: string;
  }): Promise<SurveyScheduleResult>;
  getSurveyTaskDetail(input: {
    sandboxId: string;
    sessionTokenHash: string;
    taskId: string;
    draftSessionId?: string;
  }): Promise<SurveyTaskDetail>;
  saveSurveyDraft(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    taskId: string;
    draftSessionId: string;
    checklist: SurveyChecklist;
    result: SurveyResult | null;
    conclusion: string;
  }): Promise<{ draft: SurveyDraft }>;
  submitSurveyVersion(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    taskId: string;
    expectedVersion: number;
    idempotencyKey: string;
    draftSessionId: string;
    revisionKind: "initial" | "reinspection" | "correction";
    correctsVersionId: string | null;
    correctionReason: string | null;
  }): Promise<SurveySubmitResult>;
  uploadSurveyAttachment(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    taskId: string;
    draftSessionId: string;
    uploadId: string;
    fileName: string;
    contentType: SurveyAttachment["contentType"];
    quotaSizeBytes: number;
    sha256: string;
    visibility: SurveyAttachment["visibility"];
    fileBase64: string;
    sanitized: boolean;
    metadataRemoved: boolean;
  }): Promise<{ attachment: SurveyAttachment }>;
  getSurveyAttachment(input: {
    sandboxId: string;
    sessionTokenHash: string;
    attachmentId: string;
  }): Promise<SurveyAttachmentFile | null>;
  listSurveyAttachments(input: {
    sandboxId: string;
    sessionTokenHash: string;
    taskId: string;
  }): Promise<SurveyAttachment[]>;
  removeSurveyAttachment(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    attachmentId: string;
    draftSessionId: string;
  }): Promise<{ attachment: SurveyAttachment }>;
  listInstallationContracts(input: {
    sandboxId: string;
    sessionTokenHash: string;
  }): Promise<InstallationContractList>;
  getInstallationContract(input: {
    sandboxId: string;
    sessionTokenHash: string;
    contractId: string;
  }): Promise<InstallationContractDetail | null>;
  saveInstallationContractDraft(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    contractId: string;
    expectedVersion: number;
    surveyVersionId: string;
    items: InstallationContractDraftItemInput[];
    now: string;
  }): Promise<{ version: InstallationContractVersion }>;
  executeInstallationContractCommand(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    contractId: string;
    expectedVersion: number;
    idempotencyKey: string;
    commandKey: "withdraw" | "create-version" | "send" | "reject" | "confirm";
    now: string;
  }): Promise<InstallationContractCommandResult>;
  createServiceContractProposal(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    customerKey: string;
    siteId: string;
    deviceIds: string[];
    serviceLevel: "priority";
    startsAt: string;
    endsAt: string;
    renewsContractId: string | null;
    now: string;
  }): Promise<ServiceContractCommandResult>;
  listServiceContracts(input: {
    sandboxId: string;
    sessionTokenHash: string;
    asOf: string;
  }): Promise<ServiceContractWorkspace>;
  listServiceRequests(input: {
    sandboxId: string;
    sessionTokenHash: string;
    asOf: string;
  }): Promise<ServiceRequestWorkspace>;
  listAssistedServiceRequestOptions(input: {
    sandboxId: string;
    sessionTokenHash: string;
    asOf: string;
  }): Promise<AssistedServiceRequestOptions>;
  getServiceRequest(input: {
    sandboxId: string;
    sessionTokenHash: string;
    requestId: string;
    asOf: string;
  }): Promise<ServiceRequestDetail | null>;
  submitServiceRequest(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    deviceId: string;
    symptoms: ServiceRequestSymptom[];
    description: string;
    attachments: Array<{
      name: string;
      mediaType: "image/jpeg" | "image/png" | "image/webp";
      sizeBytes: number;
      contentBase64: string;
      sha256: string;
      sanitized: boolean;
      metadataRemoved: boolean;
    }>;
    now: string;
  }): Promise<SubmitServiceRequestResult>;
  submitAssistedServiceRequest(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    expectedVersion: number;
    deviceId: string;
    reportContactId: string;
    sourceChannel: "simulated_phone" | "simulated_email" | "in_person";
    symptoms: ServiceRequestSymptom[];
    description: string;
    attachments: Array<{
      name: string;
      mediaType: "image/jpeg" | "image/png" | "image/webp";
      sizeBytes: number;
      contentBase64: string;
      sha256: string;
      sanitized: boolean;
      metadataRemoved: boolean;
    }>;
    now: string;
  }): Promise<SubmitServiceRequestResult>;
  addServiceRequestSupplement(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    requestId: string;
    expectedVersion: number;
    symptoms: ServiceRequestSymptom[];
    description: string;
    attachments: Array<{
      name: string;
      mediaType: "image/jpeg" | "image/png" | "image/webp";
      sizeBytes: number;
      contentBase64: string;
      sha256: string;
      sanitized: boolean;
      metadataRemoved: boolean;
    }>;
    now: string;
  }): Promise<ServiceRequestCommandResult>;
  requestServiceRequestCancellation(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    requestId: string;
    expectedVersion: number;
    reason: string;
    now: string;
  }): Promise<ServiceRequestCommandResult>;
  getDispatchServiceRequest(input: {
    sandboxId: string;
    sessionTokenHash: string;
    requestId: string;
    asOf: string;
  }): Promise<DispatchServiceRequestDetail | null>;
  listDispatchTriageQueue(input: {
    sandboxId: string;
    sessionTokenHash: string;
    filter: DispatchTriageQueue["filter"];
    asOf: string;
  }): Promise<DispatchTriageQueue>;
  getDispatchWorkOrderCandidates(input: {
    sandboxId: string;
    sessionTokenHash: string;
    workOrderId: string;
    asOf: string;
  }): Promise<DispatchWorkOrderCandidates>;
  listDispatchWorkOrders(input: {
    sandboxId: string;
    sessionTokenHash: string;
    asOf: string;
  }): Promise<DispatchWorkOrderList>;
  getDispatchWorkOrderDetail(input: {
    sandboxId: string;
    sessionTokenHash: string;
    workOrderId: string;
    asOf: string;
  }): Promise<DispatchWorkOrderDetail>;
  createDispatchInvitation(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    workOrderId: string;
    expectedVersion: number;
    candidateId: string;
    now: string;
  }): Promise<DispatchInvitationCommandResult>;
  withdrawDispatchInvitation(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    invitationId: string;
    expectedVersion: number;
    now: string;
  }): Promise<DispatchInvitationCommandResult>;
  getEngineerDispatchInvitationWorkspace(input: {
    sandboxId: string;
    sessionTokenHash: string;
    asOf: string;
  }): Promise<EngineerDispatchInvitationWorkspace>;
  acceptDispatchInvitation(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    invitationId: string;
    expectedVersion: number;
    now: string;
  }): Promise<DispatchInvitationCommandResult>;
  rejectDispatchInvitation(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    invitationId: string;
    expectedVersion: number;
    reason: string;
    now: string;
  }): Promise<DispatchInvitationCommandResult>;
  getEngineerCurrentServiceVisitWorkspace(input: {
    sandboxId: string;
    sessionTokenHash: string;
    asOf: string;
  }): Promise<EngineerCurrentServiceVisitWorkspace>;
  scheduleServiceVisit(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    workOrderId: string;
    expectedVersion: number;
    startsAt: string;
    endsAt: string;
    customerWindowStartsAt: string;
    customerWindowEndsAt: string;
    purpose: string;
    now: string;
  }): Promise<ServiceVisitCommandResult>;
  recordServiceVisitArrival(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    visitId: string;
    expectedVersion: number;
    now: string;
  }): Promise<ServiceVisitCommandResult>;
  recordServiceVisitDeparture(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    visitId: string;
    expectedVersion: number;
    now: string;
  }): Promise<ServiceVisitCommandResult>;
  submitServiceVisitPhysicalIsolation(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    visitId: string;
    expectedVersion: number;
    checklist: PhysicalIsolationChecklist;
    method: PhysicalIsolationRecord["method"];
    methodDetail: string;
    attachments: Array<{
      fileName: string;
      contentType: PhysicalIsolationAttachment["contentType"];
      sizeBytes: number;
      sha256: string;
      fileBase64: string;
      sanitized: boolean;
      metadataRemoved: boolean;
    }>;
    correctionOfRecordId: string | null;
    correctionReason: string | null;
    now: string;
  }): Promise<PhysicalIsolationCommandResult>;
  submitServiceVisitDiagnosis(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    visitId: string;
    expectedVersion: number;
    conclusion: ServiceVisitDiagnosisConclusion;
    diagnosisSummary: string;
    faultCause: FaultCause | null;
    inspectionSteps: ServiceVisitInspectionSteps;
    evidence: string;
    customerVisibility: ServiceVisitDiagnosis["customerVisibility"];
    now: string;
  }): Promise<ServiceVisitDiagnosisCommandResult>;
  getWarrantyClassificationWorkspace(input: {
    sandboxId: string;
    sessionTokenHash: string;
    asOf: string;
  }): Promise<WarrantyClassificationWorkspace>;
  decideWarrantyClassification(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    requestId: string;
    diagnosisId: string;
    expectedDiagnosisVersion: number;
    classification: WarrantyClassification;
    rationale: string;
    now: string;
  }): Promise<ServiceRequestCommandResult>;
  raiseWarrantyClassificationDispute(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    requestId: string;
    originalDecisionId: string;
    expectedOriginalDecisionVersion: number;
    reason: string;
    evidence: string;
    now: string;
  }): Promise<ServiceRequestCommandResult>;
  reviewWarrantyClassification(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    requestId: string;
    originalDecisionId: string;
    expectedOriginalDecisionVersion: number;
    disputeId: string;
    expectedDisputeVersion: number;
    classification: WarrantyClassification;
    rationale: string;
    now: string;
  }): Promise<ServiceRequestCommandResult>;
  publishPaidRepairPlan(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    requestId: string;
    originalDecisionId: string;
    expectedOriginalDecisionVersion: number;
    repairScope: string;
    parts: PaidRepairPart[];
    serviceLaborMinutes: number;
    quotedPriceCnyFen: number;
    now: string;
  }): Promise<PaidRepairPlanCommandResult>;
  decidePaidRepairPlan(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    requestId: string;
    planId: string;
    expectedPlanVersion: number;
    decision: "authorize" | "decline";
    now: string;
  }): Promise<PaidRepairPlanCommandResult>;
  proposeTemporaryRestoration(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    visitId: string;
    expectedVersion: number;
    availableDeviceIds: string[];
    excludedDeviceId: string;
    safetyBoundary: string;
    effectiveScope: string;
    evidence: string;
    now: string;
  }): Promise<TemporaryRestorationCommandResult>;
  getServiceVisitPhysicalIsolationAttachment(input: {
    sandboxId: string;
    sessionTokenHash: string;
    attachmentId: string;
    asOf: string;
  }): Promise<{
    attachment: Pick<
      PhysicalIsolationAttachment,
      "fileName" | "contentType" | "sizeBytes"
    >;
    bytes: Buffer;
  } | null>;
  requestWorkOrderTransfer(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    workOrderId: string;
    expectedVersion: number;
    reason: string;
    now: string;
  }): Promise<WorkOrderTransferRequestCommandResult>;
  transferWorkOrder(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    workOrderId: string;
    expectedVersion: number;
    reason: string;
    now: string;
  }): Promise<WorkOrderTransferCommandResult>;
  recordDispatchServiceRequestFirstResponse(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    requestId: string;
    expectedVersion: number;
    channel: "simulated_phone" | "portal_follow_up" | "in_person";
    summary: string;
    now: string;
  }): Promise<DispatchServiceRequestCommandResult>;
  decideDispatchServiceRequestTriage(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    requestId: string;
    expectedVersion: number;
    severity: ServiceRequestDetail["request"]["severity"];
    priority: ServiceRequestDetail["request"]["priority"];
    severityOverrideReason: string | null;
    priorityOverrideReason: string | null;
    decision: "rejected" | "remote" | "onsite";
    rejectionReasonCode: string | null;
    rejectionReasonDetail: string | null;
    now: string;
  }): Promise<DispatchServiceRequestCommandResult>;
  proposeServiceSlaPause(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    requestId: string;
    expectedCycleNumber: number;
    reasonCode: ServiceSlaPauseReason;
    evidence: string;
    startsAt: string;
    now: string;
  }): Promise<SlaPauseCommandResult>;
  decideServiceSlaPause(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    pauseId: string;
    expectedVersion: number;
    decision: "approve" | "reject";
    rejectionReason: string | null;
    now: string;
  }): Promise<SlaPauseCommandResult>;
  endServiceSlaPause(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    pauseId: string;
    expectedVersion: number;
    now: string;
  }): Promise<SlaPauseCommandResult>;
  getSlaSupervision(input: {
    sandboxId: string;
    sessionTokenHash: string;
    asOf: string;
  }): Promise<SlaSupervision>;
  submitEngineerRemoteServiceRecord(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    requestId: string;
    expectedVersion: number;
    customerSymptoms: string;
    guidanceSteps: RemoteServiceGuidanceStep[];
    customerFeedback: string;
    durationMinutes: number;
    correctionOfRecordId: string | null;
    correctionReason: string | null;
    now: string;
  }): Promise<EngineerRemoteServiceCommandResult>;
  listEngineerRemoteServiceRequests(input: {
    sandboxId: string;
    sessionTokenHash: string;
    asOf: string;
  }): Promise<EngineerRemoteServiceWorkspace>;
  confirmCustomerRemoteResolution(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    requestId: string;
    expectedVersion: number;
    remoteRecordId: string;
    expectedRecordVersion: number;
    now: string;
  }): Promise<ServiceRequestCommandResult>;
  decideTemporaryRestoration(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    requestId: string;
    proposalId: string | null;
    expectedVersion: number;
    decision: "accept" | "reject";
    rejectionReason: string | null;
    now: string;
  }): Promise<TemporaryRestorationCommandResult>;
  moveRemoteServiceRequestOnsite(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    idempotencyKey: string;
    requestId: string;
    expectedVersion: number;
    reason: string;
    now: string;
  }): Promise<DispatchServiceRequestCommandResult>;
  getServiceRequestAttachment(input: {
    sandboxId: string;
    sessionTokenHash: string;
    requestId: string;
    attachmentId: string;
  }): Promise<{
    name: string;
    mediaType: "image/jpeg" | "image/png" | "image/webp";
    bytes: Buffer;
  } | null>;
  deliverServiceRequestNotifications(input: {
    sandboxId: string;
    requestId: string;
    deliveredAt: string;
  }): Promise<void>;
  executeServiceContractCommand(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    contractId: string;
    expectedVersion: number;
    idempotencyKey: string;
    commandKey: "confirm" | "propose-termination" | "approve-termination";
    payload: Record<string, unknown>;
    now: string;
  }): Promise<ServiceContractCommandResult>;
  getInstallationProject(input: {
    sandboxId: string;
    sessionTokenHash: string;
    projectId: string;
  }): Promise<InstallationProject | null>;
  listInstallationProjects(input: {
    sandboxId: string;
    sessionTokenHash: string;
  }): Promise<InstallationProjectList>;
  getInstallationProjectSchedulingOptions(input: {
    sandboxId: string;
    sessionTokenHash: string;
    projectId: string;
  }): Promise<InstallationProjectSchedulingOptions | null>;
  executeInstallationProjectCommand(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    projectId: string;
    expectedVersion: number;
    idempotencyKey: string;
    commandKey: string;
    payload: Record<string, unknown>;
    now: string;
  }): Promise<InstallationProjectCommandResult>;
  createInstallationChange(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    projectId: string;
    expectedProjectVersion: number;
    idempotencyKey: string;
    proposedModel: string;
    proposedQuantity: number;
    proposedLocation: string;
    reason: string;
    now: string;
  }): Promise<InstallationChangeCommandResult>;
  listInstallationChanges(input: {
    sandboxId: string;
    sessionTokenHash: string;
  }): Promise<InstallationChangeList>;
  executeInstallationChangeCommand(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    changeId: string;
    expectedVersion: number;
    idempotencyKey: string;
    commandKey: string;
    payload: Record<string, unknown>;
    now: string;
  }): Promise<InstallationChangeCommandResult>;
  createDataCorrection(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    targetType: "customer_name" | "site_address";
    customerKey: string;
    siteId: string | null;
    expectedProjectionVersion: number;
    idempotencyKey: string;
    newValue: string;
    reason: string;
    now: string;
  }): Promise<DataCorrectionCommandResult>;
  listDataCorrections(input: {
    sandboxId: string;
    sessionTokenHash: string;
  }): Promise<DataCorrectionList>;
  executeDataCorrectionCommand(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityRevision: number;
    correctionId: string;
    expectedVersion: number;
    idempotencyKey: string;
    commandKey: "approve" | "reject";
    payload: Record<string, unknown>;
    now: string;
  }): Promise<DataCorrectionCommandResult>;
  getObject(input: {
    sandboxId: string;
    sessionTokenHash: string;
    objectId: string;
  }): Promise<DemoAuthorizationObject | null>;
  executeCommand(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityKey: string;
    identityRevision: number;
    objectId: string;
    commandKey: string;
    expectedVersion: number;
    idempotencyKey: string;
  }): Promise<DemoCommandResult>;
  recordCommandDenial(input: {
    sandboxId: string;
    sessionTokenHash: string;
    identityKey: string;
    identityRevision: number;
    objectId: string;
    commandKey: string;
    reasonCode: string;
  }): Promise<void>;
  consumeWritePermit(input: {
    sandboxId: string;
    sessionTokenHash: string;
    maxRequests: number;
    windowMs: number;
  }): Promise<WritePermit>;
}

export class IdempotencyPayloadMismatchError extends Error {
  constructor() {
    super("相同请求标识不能用于不同的演示模式");
    this.name = "IdempotencyPayloadMismatchError";
  }
}

export class IdentityRevisionMismatchError extends Error {
  constructor() {
    super("当前身份已经变化，请按最新身份继续");
    this.name = "IdentityRevisionMismatchError";
  }
}

export class ObjectVersionMismatchError extends Error {
  constructor() {
    super("对象版本已经变化，请读取最新事实后重试");
    this.name = "ObjectVersionMismatchError";
  }
}

export class CommandIdempotencyMismatchError extends Error {
  constructor() {
    super("相同幂等键不能用于不同命令或载荷");
    this.name = "CommandIdempotencyMismatchError";
  }
}

export class LeadAccessForbiddenError extends Error {
  constructor() {
    super("当前身份不能查看或操作线索");
    this.name = "LeadAccessForbiddenError";
  }
}

export class LeadIdempotencyMismatchError extends Error {
  constructor() {
    super("相同幂等键不能用于不同的线索命令或载荷");
    this.name = "LeadIdempotencyMismatchError";
  }
}

export class LeadOwnerInvalidError extends Error {
  constructor() {
    super("线索负责人不存在或已停用");
    this.name = "LeadOwnerInvalidError";
  }
}

export class LeadNotFoundError extends Error {
  constructor() {
    super("线索不存在或不在当前身份可见范围内");
    this.name = "LeadNotFoundError";
  }
}

export class LeadTransitionInvalidError extends Error {
  constructor() {
    super("当前线索阶段不允许执行此命令");
    this.name = "LeadTransitionInvalidError";
  }
}

export class CustomerAccessForbiddenError extends Error {
  constructor() {
    super("当前身份不能查看或操作客户商业资料");
    this.name = "CustomerAccessForbiddenError";
  }
}

export class CustomerAssociationInvalidError extends Error {
  constructor() {
    super("客户、联系人或站点不存在，或不属于当前沙箱与所选客户");
    this.name = "CustomerAssociationInvalidError";
  }
}

export class PortalAccessForbiddenError extends Error {
  constructor() {
    super("当前身份不能管理客户门户邀请或成员关系");
    this.name = "PortalAccessForbiddenError";
  }
}

export class PortalCustomerNotFoundError extends Error {
  constructor() {
    super("客户不存在或不在当前身份可见范围内");
    this.name = "PortalCustomerNotFoundError";
  }
}

export class PortalInvitationInvalidError extends Error {
  constructor(message = "当前客户状态不允许发出此门户邀请") {
    super(message);
    this.name = "PortalInvitationInvalidError";
  }
}

export class PortalIdempotencyMismatchError extends Error {
  constructor() {
    super("相同幂等键不能用于不同的门户邀请或成员命令");
    this.name = "PortalIdempotencyMismatchError";
  }
}

export class PortalUserAlreadyAssignedError extends Error {
  constructor() {
    super("该门户用户已经在当前沙箱代表一个客户");
    this.name = "PortalUserAlreadyAssignedError";
  }
}

export class PortalInvitationNotFoundError extends Error {
  constructor() {
    super("门户邀请不存在或不属于当前客户");
    this.name = "PortalInvitationNotFoundError";
  }
}

export class PortalInvitationExpiredError extends Error {
  constructor() {
    super("门户邀请已经超过二十四小时有效期");
    this.name = "PortalInvitationExpiredError";
  }
}

export class PortalInvitationUnavailableError extends Error {
  constructor(message = "门户邀请已经失效") {
    super(message);
    this.name = "PortalInvitationUnavailableError";
  }
}

export class PortalMembershipNotFoundError extends Error {
  constructor() {
    super("客户成员关系不存在或不属于当前客户");
    this.name = "PortalMembershipNotFoundError";
  }
}

export class PortalMembershipUnavailableError extends Error {
  constructor() {
    super("客户成员关系已经停用");
    this.name = "PortalMembershipUnavailableError";
  }
}

export class LastPortalAdministratorError extends Error {
  constructor() {
    super("不能停用最后一名有效客户管理员");
    this.name = "LastPortalAdministratorError";
  }
}

export class SurveyAccessForbiddenError extends Error {
  constructor() {
    super("当前身份不能查看或操作现场勘察");
    this.name = "SurveyAccessForbiddenError";
  }
}

export class SurveyNotFoundError extends Error {
  constructor() {
    super("勘察任务不存在或不在当前身份可见范围内");
    this.name = "SurveyNotFoundError";
  }
}

export class SurveyEngineerIneligibleError extends Error {
  constructor(public readonly reasons: string[]) {
    super("所选工程师不满足当前勘察的硬约束");
    this.name = "SurveyEngineerIneligibleError";
  }
}

export class SurveyStateInvalidError extends Error {
  constructor() {
    super("当前勘察状态不允许执行此命令");
    this.name = "SurveyStateInvalidError";
  }
}

export class SurveyIdempotencyMismatchError extends Error {
  constructor() {
    super("相同幂等键不能用于不同的勘察命令或载荷");
    this.name = "SurveyIdempotencyMismatchError";
  }
}

export class SurveyIncompleteError extends Error {
  constructor(public readonly missingFields: string[]) {
    super("勘察清单、结论或结果尚未完整");
    this.name = "SurveyIncompleteError";
  }
}

export class SurveyRevisionInvalidError extends Error {
  constructor() {
    super("勘察版本关系或更正原因无效");
    this.name = "SurveyRevisionInvalidError";
  }
}

export class PrivateAttachmentQuotaError extends Error {
  constructor() {
    super("当前沙箱的附件文件数或总大小已达到上限");
    this.name = "PrivateAttachmentQuotaError";
  }
}

export class SurveyAttachmentIdempotencyMismatchError extends Error {
  constructor() {
    super("相同上传标识不能用于不同的附件内容或属性");
    this.name = "SurveyAttachmentIdempotencyMismatchError";
  }
}

export class SurveyAttachmentLockedError extends Error {
  constructor() {
    super("附件已经随勘察版本提交，不能替换或删除");
    this.name = "SurveyAttachmentLockedError";
  }
}

export class SurveyAttachmentNotFoundError extends Error {
  constructor() {
    super("附件不存在或不在当前身份可见范围内");
    this.name = "SurveyAttachmentNotFoundError";
  }
}

export class InstallationContractAccessForbiddenError extends Error {
  constructor() {
    super("当前身份不能访问安装合同");
    this.name = "InstallationContractAccessForbiddenError";
  }
}

export class InstallationContractNotFoundError extends Error {
  constructor() {
    super("安装合同不存在或不在当前身份范围内");
    this.name = "InstallationContractNotFoundError";
  }
}

export class InstallationContractStateInvalidError extends Error {
  constructor() {
    super("当前安装合同版本状态不允许执行此命令");
    this.name = "InstallationContractStateInvalidError";
  }
}

export class InstallationContractIdempotencyMismatchError extends Error {
  constructor() {
    super("相同幂等键不能用于不同的安装合同命令或载荷");
    this.name = "InstallationContractIdempotencyMismatchError";
  }
}

export class InstallationContractSurveyInvalidError extends Error {
  constructor() {
    super("安装合同只能引用同一客户站点的确切可安装勘察版本");
    this.name = "InstallationContractSurveyInvalidError";
  }
}

export class InstallationContractItemsInvalidError extends Error {
  constructor() {
    super("安装合同条目、数量或人民币金额无效");
    this.name = "InstallationContractItemsInvalidError";
  }
}

export class ServiceContractAccessForbiddenError extends Error {
  constructor(message = "当前身份不能提出或确认服务合同") {
    super(message);
    this.name = "ServiceContractAccessForbiddenError";
  }
}

export class ServiceContractScopeInvalidError extends Error {
  constructor(
    message = "服务合同只能覆盖同客户同站点、已完成安装验收的在用设备",
  ) {
    super(message);
    this.name = "ServiceContractScopeInvalidError";
  }
}

export class ServiceContractRenewalInvalidError extends Error {
  constructor(message = "服务合同续约关系无效") {
    super(message);
    this.name = "ServiceContractRenewalInvalidError";
  }
}

export class ServiceContractIdempotencyMismatchError extends Error {
  constructor(message = "服务合同幂等键已用于不同身份或载荷") {
    super(message);
    this.name = "ServiceContractIdempotencyMismatchError";
  }
}

export class ServiceContractNotFoundError extends Error {
  constructor(message = "服务合同不存在或不在当前身份范围内") {
    super(message);
    this.name = "ServiceContractNotFoundError";
  }
}

export class ServiceContractStateInvalidError extends Error {
  constructor(message = "服务合同当前状态不允许执行该动作") {
    super(message);
    this.name = "ServiceContractStateInvalidError";
  }
}

export class ServiceContractOverlapError extends Error {
  constructor(message = "同一设备已有覆盖期重叠的已确认服务合同") {
    super(message);
    this.name = "ServiceContractOverlapError";
  }
}

export class ServiceContractTerminationInvalidError extends Error {
  constructor(message = "服务合同提前终止提议或批准状态无效") {
    super(message);
    this.name = "ServiceContractTerminationInvalidError";
  }
}

export class ServiceContractTerminationBackdatedError extends Error {
  constructor(message = "服务合同提前终止只能发生在当前或未来，不能回溯") {
    super(message);
    this.name = "ServiceContractTerminationBackdatedError";
  }
}

export class ServiceRequestAccessForbiddenError extends Error {
  constructor() {
    super("当前身份不能查看或提交客户服务请求");
    this.name = "ServiceRequestAccessForbiddenError";
  }
}

export class ServiceRequestNotFoundError extends Error {
  constructor() {
    super("设备不存在或不在当前客户可见范围内");
    this.name = "ServiceRequestNotFoundError";
  }
}

export class ServiceRequestIdempotencyMismatchError extends Error {
  constructor() {
    super("服务请求幂等键已用于不同身份或载荷");
    this.name = "ServiceRequestIdempotencyMismatchError";
  }
}

export class ServiceRequestInputInvalidError extends Error {
  constructor() {
    super("服务请求症状、说明或附件无效");
    this.name = "ServiceRequestInputInvalidError";
  }
}

export class ServiceRequestVersionMismatchError extends Error {
  constructor() {
    super("服务请求已经更新，请刷新后继续");
    this.name = "ServiceRequestVersionMismatchError";
  }
}

export class RemoteServiceRecordStaleError extends Error {
  constructor() {
    super("远程服务记录已有更正版本，请刷新后确认最新版本");
    this.name = "RemoteServiceRecordStaleError";
  }
}

export class ServiceRequestFirstResponseExistsError extends Error {
  constructor() {
    super("服务请求已经记录首次有效响应，不能重复创建第二条事实");
    this.name = "ServiceRequestFirstResponseExistsError";
  }
}

export class ServiceRequestFirstResponseRequiredError extends Error {
  constructor() {
    super("完成首次有效响应后才能提交分诊决定");
    this.name = "ServiceRequestFirstResponseRequiredError";
  }
}

export class ServiceRequestTriageStateInvalidError extends Error {
  constructor() {
    super("服务请求当前状态不能再次提交分诊决定");
    this.name = "ServiceRequestTriageStateInvalidError";
  }
}

export class ServiceRequestSafetyDowngradeForbiddenError extends Error {
  constructor() {
    super("安全危险不能降低严重度或处理优先级");
    this.name = "ServiceRequestSafetyDowngradeForbiddenError";
  }
}

export class ServiceRequestOverrideReasonRequiredError extends Error {
  constructor() {
    super("覆盖系统严重度或处理优先级必须填写明确原因");
    this.name = "ServiceRequestOverrideReasonRequiredError";
  }
}

export class ServiceRequestRejectionReasonInvalidError extends Error {
  constructor() {
    super("服务请求只能按三个合法理由拒绝并填写明确说明");
    this.name = "ServiceRequestRejectionReasonInvalidError";
  }
}

export class ServiceRequestFulfillmentPathInvalidError extends Error {
  constructor() {
    super("安全请求必须沿既有紧急工单继续，不能选择远程或拒绝路径");
    this.name = "ServiceRequestFulfillmentPathInvalidError";
  }
}

export class DispatchInvitationAccessForbiddenError extends Error {
  constructor() {
    super("当前身份不能查看或操作该派工邀请");
    this.name = "DispatchInvitationAccessForbiddenError";
  }
}

export class DispatchInvitationNotFoundError extends Error {
  constructor() {
    super("工单、候选人或派工邀请不存在或不在当前范围内");
    this.name = "DispatchInvitationNotFoundError";
  }
}

export class DispatchInvitationCandidateIneligibleError extends Error {
  constructor() {
    super("该工程师不满足产品技能、安全资格、工作时段或访问冲突等硬约束");
    this.name = "DispatchInvitationCandidateIneligibleError";
  }
}

export class DispatchInvitationStateInvalidError extends Error {
  constructor() {
    super("当前派工邀请或工单状态不允许执行该动作");
    this.name = "DispatchInvitationStateInvalidError";
  }
}

export class DispatchInvitationVersionMismatchError extends Error {
  constructor() {
    super("派工邀请或工单已变化，请刷新后继续");
    this.name = "DispatchInvitationVersionMismatchError";
  }
}

export class DispatchInvitationExpiredError extends Error {
  constructor() {
    super("派工邀请已过期，不能再接受、拒绝或撤回");
    this.name = "DispatchInvitationExpiredError";
  }
}

export class DispatchInvitationIdempotencyMismatchError extends Error {
  constructor() {
    super("相同幂等键不能用于不同的派工邀请命令或载荷");
    this.name = "DispatchInvitationIdempotencyMismatchError";
  }
}

export class DispatchInvitationInputInvalidError extends Error {
  constructor() {
    super("派工邀请的版本、候选人或拒绝原因无效");
    this.name = "DispatchInvitationInputInvalidError";
  }
}

export class ServiceVisitAccessForbiddenError extends Error {
  constructor() {
    super("当前身份不能查看或操作该服务访问");
    this.name = "ServiceVisitAccessForbiddenError";
  }
}

export class ServiceVisitNotFoundError extends Error {
  constructor() {
    super("服务访问或工单不存在或不在当前范围内");
    this.name = "ServiceVisitNotFoundError";
  }
}

export class ServiceVisitScheduleInvalidError extends Error {
  constructor() {
    super("当前负责工程师不满足工作时段、资格或访问冲突等排期约束");
    this.name = "ServiceVisitScheduleInvalidError";
  }
}

export class ServiceVisitStateInvalidError extends Error {
  constructor() {
    super("当前工单或服务访问状态不允许执行该动作");
    this.name = "ServiceVisitStateInvalidError";
  }
}

export class ServiceVisitVersionMismatchError extends Error {
  constructor() {
    super("工单或服务访问已变化，请刷新后继续");
    this.name = "ServiceVisitVersionMismatchError";
  }
}

export class ServiceVisitIdempotencyMismatchError extends Error {
  constructor() {
    super("相同幂等键不能用于不同的服务访问命令或载荷");
    this.name = "ServiceVisitIdempotencyMismatchError";
  }
}

export class ServiceVisitInputInvalidError extends Error {
  constructor() {
    super("服务访问的时间窗口、目的或版本无效");
    this.name = "ServiceVisitInputInvalidError";
  }
}

export class SlaPauseInputInvalidError extends Error {
  constructor() {
    super("恢复 SLA 暂停理由、证据或开始时间无效");
    this.name = "SlaPauseInputInvalidError";
  }
}

export class SlaPauseStateInvalidError extends Error {
  constructor() {
    super("SLA 周期或暂停审批状态已经变化，请刷新后继续");
    this.name = "SlaPauseStateInvalidError";
  }
}

export class SlaPauseNotFoundError extends Error {
  constructor() {
    super("SLA 暂停申请不存在或不在当前沙箱范围内");
    this.name = "SlaPauseNotFoundError";
  }
}

export class RetiredDeviceServiceRequestError extends Error {
  constructor() {
    super("已退役设备不能提交普通服务请求，但仍可报告安全危险");
    this.name = "RetiredDeviceServiceRequestError";
  }
}

export class InstallationProjectAccessForbiddenError extends Error {
  constructor() {
    super("当前身份不能访问或操作安装项目");
    this.name = "InstallationProjectAccessForbiddenError";
  }
}

export class InstallationProjectNotFoundError extends Error {
  constructor() {
    super("安装项目不存在或不在当前身份范围内");
    this.name = "InstallationProjectNotFoundError";
  }
}

export class InstallationProjectStateInvalidError extends Error {
  constructor() {
    super("当前安装项目状态不允许执行此命令");
    this.name = "InstallationProjectStateInvalidError";
  }
}

export class InstallationProjectIdempotencyMismatchError extends Error {
  constructor() {
    super("相同幂等键不能用于不同的安装项目命令或载荷");
    this.name = "InstallationProjectIdempotencyMismatchError";
  }
}

export class InstallationProjectScheduleInvalidError extends Error {
  constructor() {
    super("所选工程师、技能、资格、时段或冲突不满足安装排期要求");
    this.name = "InstallationProjectScheduleInvalidError";
  }
}

export class InstallationProjectCurrentEngineerRequiredError extends Error {
  constructor() {
    super("只有当前获派工程师可以执行现场安装命令");
    this.name = "InstallationProjectCurrentEngineerRequiredError";
  }
}

export class InstallationDeviceModelInvalidError extends Error {
  constructor() {
    super("登记型号不在已确认安装合同范围内");
    this.name = "InstallationDeviceModelInvalidError";
  }
}

export class InstallationDeviceQuantityExceededError extends Error {
  constructor() {
    super("该型号登记数量已经达到已确认安装合同数量");
    this.name = "InstallationDeviceQuantityExceededError";
  }
}

export class InstallationDeviceSerialConflictError extends Error {
  constructor() {
    super("该设备厂商序列号已经登记且不能复用");
    this.name = "InstallationDeviceSerialConflictError";
  }
}

export class InstallationTestInvalidError extends Error {
  constructor() {
    super("安装测试字段、设备或更正关系无效");
    this.name = "InstallationTestInvalidError";
  }
}

export class InstallationProjectTechnicalIncompleteError extends Error {
  constructor() {
    super("强制设备测试或项目级检查尚未全部通过，项目技术未完成");
    this.name = "InstallationProjectTechnicalIncompleteError";
  }
}

export class InstallationChangeAccessForbiddenError extends Error {
  constructor(message = "当前身份不能代替另一方处理安装变更") {
    super(message);
    this.name = "InstallationChangeAccessForbiddenError";
  }
}

export class InstallationChangeNotFoundError extends Error {
  constructor(message = "安装变更不存在或不在当前身份范围内") {
    super(message);
    this.name = "InstallationChangeNotFoundError";
  }
}

export class InstallationChangeStateInvalidError extends Error {
  constructor(message = "安装变更当前状态不允许执行该动作") {
    super(message);
    this.name = "InstallationChangeStateInvalidError";
  }
}

export class InstallationChangeIdempotencyMismatchError extends Error {
  constructor(message = "安装变更幂等键已用于不同身份或载荷") {
    super(message);
    this.name = "InstallationChangeIdempotencyMismatchError";
  }
}

export class InstallationChangeSurveyInvalidError extends Error {
  constructor(message = "只能关联同站点、纠正原版本且结论可安装的新复勘版本") {
    super(message);
    this.name = "InstallationChangeSurveyInvalidError";
  }
}

export class DataCorrectionAccessForbiddenError extends Error {
  constructor(message = "当前身份不能提出或审批资料更正") {
    super(message);
    this.name = "DataCorrectionAccessForbiddenError";
  }
}

export class DataCorrectionNotFoundError extends Error {
  constructor(message = "资料更正不存在或不在当前身份范围内") {
    super(message);
    this.name = "DataCorrectionNotFoundError";
  }
}

export class DataCorrectionStateInvalidError extends Error {
  constructor(message = "资料更正当前状态不允许执行该动作") {
    super(message);
    this.name = "DataCorrectionStateInvalidError";
  }
}

export class DataCorrectionTargetInvalidError extends Error {
  constructor(message = "资料更正目标无效或站点尚未交付") {
    super(message);
    this.name = "DataCorrectionTargetInvalidError";
  }
}

export class DataCorrectionIdempotencyMismatchError extends Error {
  constructor(message = "资料更正幂等键已用于不同身份或载荷") {
    super(message);
    this.name = "DataCorrectionIdempotencyMismatchError";
  }
}

export class SandboxNotFoundError extends Error {
  constructor() {
    super("演示沙箱不存在或已失效");
    this.name = "SandboxNotFoundError";
  }
}

export class SandboxRequestRetiredError extends Error {
  constructor() {
    super("该沙箱创建请求已完成生命周期，不能复活已清理代次");
    this.name = "SandboxRequestRetiredError";
  }
}

export class ResetIdempotencyMismatchError extends Error {
  constructor() {
    super("相同重置请求不能产生不同的沙箱代次");
    this.name = "ResetIdempotencyMismatchError";
  }
}

export class JourneyRevisionMismatchError extends Error {
  constructor() {
    super("导览进度已经变化，请按最新进度继续");
    this.name = "JourneyRevisionMismatchError";
  }
}

export class JourneyStepInvalidError extends Error {
  constructor() {
    super("导览步骤超出当前入口范围");
    this.name = "JourneyStepInvalidError";
  }
}
