export type DemoMode = "full" | "quick";

export type ProvisionSandboxInput = {
  sandboxId: string;
  requestId: string;
  sessionTokenHash: string;
  mode: DemoMode;
};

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

export interface SandboxStore {
  provision(input: ProvisionSandboxInput): Promise<SandboxSnapshot>;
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
