import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const TOKEN_VERSION = "v1";

function signature(value: string, secret: string) {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

export function sandboxIdForRequest(requestId: string, secret: string) {
  const bytes = createHmac("sha256", secret)
    .update(`weilu:sandbox:${requestId}`)
    .digest()
    .subarray(0, 16);

  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function sandboxIdForReset(
  sourceSandboxId: string,
  requestId: string,
  secret: string,
) {
  const bytes = createHmac("sha256", secret)
    .update(`weilu:sandbox-reset:${sourceSandboxId}:${requestId}`)
    .digest()
    .subarray(0, 16);

  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function createSessionToken(sandboxId: string, secret: string) {
  const payload = `${TOKEN_VERSION}.${sandboxId}`;
  return `${payload}.${signature(payload, secret)}`;
}

export function readSessionToken(token: string, secret: string) {
  const [version, sandboxId, suppliedSignature, extra] = token.split(".");
  if (version !== TOKEN_VERSION || !sandboxId || !suppliedSignature || extra)
    return null;

  const payload = `${version}.${sandboxId}`;
  const expectedSignature = signature(payload, secret);
  const expected = Buffer.from(expectedSignature);
  const supplied = Buffer.from(suppliedSignature);

  if (
    expected.length !== supplied.length ||
    !timingSafeEqual(expected, supplied)
  )
    return null;
  return sandboxId;
}

export function hashSessionToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function createCsrfToken(sessionToken: string, secret: string) {
  return signature(`weilu:csrf:${hashSessionToken(sessionToken)}`, secret);
}

export function validateCsrfToken(
  suppliedToken: string | undefined,
  sessionToken: string,
  secret: string,
) {
  if (!suppliedToken) return false;
  const expected = Buffer.from(createCsrfToken(sessionToken, secret));
  const supplied = Buffer.from(suppliedToken);
  return (
    expected.length === supplied.length && timingSafeEqual(expected, supplied)
  );
}
