export type DemoMode = "full" | "quick";

export type SandboxResponse = {
  sandboxId: string;
  generation: number;
  createdAt: string;
  expiresAt: string;
  mode: DemoMode;
  tourEntry: "WL-SAL03" | "WL-CUS04";
  replayed: boolean;
  sandboxPath: string;
  csrfToken: string;
  identityRevision: number;
  currentIdentity: DemoIdentityResponse;
  availableIdentities: DemoIdentityResponse[];
};

export type DemoIdentityResponse = {
  identityKey: string;
  displayName: string;
  role: string;
  scope: string;
  responsibility: string;
  landingScreen: string;
};

export type ApiError = {
  error: string;
  message: string;
  correlationId?: string;
};

export type DemoAuthorizationObjectResponse = {
  id: string;
  objectKey: string;
  objectType: string;
  title: string;
  customerName: string;
  version: number;
};

export type DemoAuthorizationObjectListResponse = {
  identity: Pick<DemoIdentityResponse, "identityKey" | "displayName"> & {
    identityRevision: number;
  };
  objects: DemoAuthorizationObjectResponse[];
};
