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
