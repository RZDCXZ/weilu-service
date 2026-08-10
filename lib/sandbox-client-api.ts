import {
  readApiResponse,
  type DemoAuthorizationObjectListResponse,
  type SandboxResponse,
} from "@/lib/demo-api";
import { calculateServerClockOffset } from "@/lib/sandbox-client-state";

type ReadOptions = {
  signal?: AbortSignal;
};

export async function readCurrentSandboxSnapshot(options: ReadOptions = {}) {
  const requestStartedAt = Date.now();
  const response = await fetch("/api/sandboxes/current", {
    cache: "no-store",
    signal: options.signal,
  });
  const responseReceivedAt = Date.now();
  const sandbox = await readApiResponse<SandboxResponse>(
    response,
    "sandbox_read_failed",
    "暂时无法读取演示沙箱",
  );

  return {
    sandbox,
    clockOffsetMs: calculateServerClockOffset(
      response.headers.get("date"),
      requestStartedAt,
      responseReceivedAt,
    ),
  };
}

export async function readCurrentSandboxBundle(
  expectedSandboxId: string,
  options: ReadOptions = {},
) {
  const [current, objectsResponse] = await Promise.all([
    readCurrentSandboxSnapshot(options),
    fetch("/api/objects", {
      cache: "no-store",
      signal: options.signal,
    }),
  ]);
  const authorized = await readApiResponse<DemoAuthorizationObjectListResponse>(
    objectsResponse,
    "authorization_read_failed",
    "暂时无法读取当前身份的数据范围",
  );

  if (current.sandbox.sandboxId !== expectedSandboxId) {
    throw {
      error: "sandbox_not_found",
      message: "演示沙箱不存在或已失效",
    };
  }
  if (
    authorized.identity.identityKey !==
      current.sandbox.currentIdentity.identityKey ||
    authorized.identity.identityRevision !== current.sandbox.identityRevision
  ) {
    throw {
      error: "identity_changed",
      message: "读取期间身份已经变化，请刷新后继续",
    };
  }

  return {
    ...current,
    objects: authorized.objects,
  };
}
