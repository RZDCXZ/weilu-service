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
