import { randomUUID } from "node:crypto";

import { getCookie, setCookie } from "hono/cookie";
import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { z } from "zod";

import { decideDemoCommand } from "@/src/server/authorization/command-policy";
import {
  createCsrfToken,
  createSessionToken,
  hashSessionToken,
  readSessionToken,
  sandboxIdForRequest,
  validateCsrfToken,
} from "@/src/server/security/session-token";
import {
  CommandIdempotencyMismatchError,
  IdentityRevisionMismatchError,
  IdempotencyPayloadMismatchError,
  ObjectVersionMismatchError,
  type SandboxStore,
} from "@/src/server/sandbox/types";

export const DEMO_SESSION_COOKIE = "wl_demo_session";

const createSandboxBody = z
  .object({
    mode: z.enum(["full", "quick"]),
    requestId: z.uuid(),
  })
  .strict();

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

type SandboxApiOptions = {
  sandboxStore: SandboxStore;
  sessionSecret: string | (() => string);
  secureCookies?: boolean;
  writeRateLimit?: {
    maxRequests: number;
    windowMs: number;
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

export function createSandboxApi(options: SandboxApiOptions) {
  const app = new Hono().basePath("/api");
  const writeRateLimit = options.writeRateLimit ?? {
    maxRequests: Number(process.env.DEMO_WRITE_RATE_LIMIT_MAX ?? 30),
    windowMs: Number(process.env.DEMO_WRITE_RATE_LIMIT_WINDOW_MS ?? 60_000),
  };
  if (
    !Number.isSafeInteger(writeRateLimit.maxRequests) ||
    writeRateLimit.maxRequests < 1 ||
    !Number.isSafeInteger(writeRateLimit.windowMs) ||
    writeRateLimit.windowMs < 1
  ) {
    throw new Error("写入频率限制配置必须为正整数");
  }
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
