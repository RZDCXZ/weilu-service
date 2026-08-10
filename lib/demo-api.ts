import journeySource from "@/product-ui/demo-journeys.json";

export type DemoMode = "full" | "quick";

export type DemoJourneyStep = {
  screen: string;
  relatedScreens: string[];
  identity: string;
  person: string;
  role: string;
  action: string;
  evidence: string;
  blockedRecovery: string;
};

export type DemoJourneyDefinition = {
  label: string;
  duration: string;
  entryScreen: string;
  entryIdentity: string;
  steps: DemoJourneyStep[];
};

export type DemoJourneyCollection = Record<DemoMode, DemoJourneyDefinition>;

export const demoJourneys: DemoJourneyCollection = journeySource;

export type DemoJourneyState = {
  revision: number;
  currentStep: number;
  completedSteps: number[];
  dismissed: boolean;
  status: "active" | "completed";
};

export type SandboxSeedResponse = {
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
  journey: DemoJourneyState;
  seed: SandboxSeedResponse;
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

export function normalizeApiError(
  value: unknown,
  fallbackError: string,
  fallbackMessage: string,
): ApiError {
  if (!value || typeof value !== "object") {
    return { error: fallbackError, message: fallbackMessage };
  }

  const candidate = value as Partial<ApiError>;
  return {
    error:
      typeof candidate.error === "string" ? candidate.error : fallbackError,
    message:
      typeof candidate.message === "string"
        ? candidate.message
        : fallbackMessage,
    ...(typeof candidate.correlationId === "string"
      ? { correlationId: candidate.correlationId }
      : {}),
  };
}

export async function readApiResponse<T>(
  response: Response,
  fallbackError: string,
  fallbackMessage: string,
): Promise<T> {
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw {
      error: fallbackError,
      message: response.ok
        ? "服务返回了无法识别的结果，请稍后重试"
        : fallbackMessage,
    } satisfies ApiError;
  }

  if (!response.ok) {
    throw normalizeApiError(payload, fallbackError, fallbackMessage);
  }
  if (!payload || typeof payload !== "object") {
    throw {
      error: fallbackError,
      message: "服务返回了无法识别的结果，请稍后重试",
    } satisfies ApiError;
  }

  return payload as T;
}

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
