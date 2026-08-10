import type {
  ApiError,
  DemoAuthorizationObjectResponse,
  SandboxResponse,
  SandboxSeedResponse,
} from "@/lib/demo-api";
import type { SandboxLifecyclePhase } from "@/lib/sandbox-lifecycle";

type IdentitySnapshot = {
  identityKey: string;
  identityRevision: number;
};

export function needsServerExpiryVerification(
  lifecyclePhase: SandboxLifecyclePhase,
) {
  return lifecyclePhase === "expired";
}

export function calculateServerClockOffset(
  serverDate: string | null,
  requestStartedAt: number,
  responseReceivedAt: number,
) {
  if (!serverDate) return undefined;
  const serverNow = Date.parse(serverDate);
  if (!Number.isFinite(serverNow)) return undefined;
  const localMidpoint =
    requestStartedAt + (responseReceivedAt - requestStartedAt) / 2;
  return serverNow - localMidpoint;
}

export function classifyResetReconciliation(
  sourceSandboxId: string,
  current: Pick<SandboxResponse, "sandboxId" | "sandboxPath">,
) {
  return current.sandboxId === sourceSandboxId
    ? ({ kind: "retained" } as const)
    : ({ kind: "replaced", sandboxPath: current.sandboxPath } as const);
}

export function decideResetRecovery(
  sourceSandboxId: string,
  outcome:
    | {
        kind: "current";
        sandbox: Pick<SandboxResponse, "sandboxId" | "sandboxPath">;
      }
    | { kind: "error"; error: Pick<ApiError, "error"> },
) {
  if (outcome.kind === "current") {
    return classifyResetReconciliation(sourceSandboxId, outcome.sandbox);
  }

  return isSandboxUnavailableError(outcome.error)
    ? ({ kind: "replay" } as const)
    : ({ kind: "unknown" } as const);
}

export function decideResetReplayFailure(error: Pick<ApiError, "error">) {
  if (isSandboxUnavailableError(error)) return "expired";
  return [
    "sandbox_reset_failed",
    "sandbox_reset_replay_failed",
    "sandbox_reset_invalid_response",
  ].includes(error.error)
    ? "unknown"
    : "failed";
}

export function isSandboxUnavailableError(error: Pick<ApiError, "error">) {
  return [
    "sandbox_not_found",
    "sandbox_session_missing",
    "sandbox_session_invalid",
  ].includes(error.error);
}

export function sandboxIdentityChanged(
  current: IdentitySnapshot,
  next: IdentitySnapshot,
) {
  return (
    current.identityKey !== next.identityKey ||
    current.identityRevision !== next.identityRevision
  );
}

export function selectSandboxContextObject(
  referenceNumbers: SandboxSeedResponse["referenceNumbers"],
  objects: DemoAuthorizationObjectResponse[],
) {
  return (
    objects.find(
      (object) =>
        object.objectType === "service_request" &&
        object.objectKey === referenceNumbers.serviceRequest,
    ) ??
    objects.find((object) => object.objectType === "service_request") ??
    objects[0]
  );
}
