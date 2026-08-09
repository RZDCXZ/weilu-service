import { randomUUID } from "node:crypto";

import { getCookie, setCookie } from "hono/cookie";
import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { z } from "zod";

import {
  createSessionToken,
  hashSessionToken,
  readSessionToken,
  sandboxIdForRequest,
} from "@/src/server/security/session-token";
import {
  IdempotencyPayloadMismatchError,
  type SandboxStore,
} from "@/src/server/sandbox/types";

export const DEMO_SESSION_COOKIE = "wl_demo_session";

const createSandboxBody = z
  .object({
    mode: z.enum(["full", "quick"]),
    requestId: z.uuid(),
  })
  .strict();

type SandboxApiOptions = {
  sandboxStore: SandboxStore;
  sessionSecret: string | (() => string);
  secureCookies?: boolean;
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
) {
  return {
    ...snapshot,
    sandboxPath: `/sandbox/${snapshot.sandboxId}`,
  };
}

export function createSandboxApi(options: SandboxApiOptions) {
  const app = new Hono().basePath("/api");
  app.use("*", secureHeaders());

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

      return c.json(publicSnapshot(snapshot), snapshot.replayed ? 200 : 201);
    } catch (error) {
      if (error instanceof IdempotencyPayloadMismatchError) {
        return c.json(
          { error: "idempotency_payload_mismatch", message: error.message },
          409,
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
      return c.json(publicSnapshot(snapshot));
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

  return app;
}
