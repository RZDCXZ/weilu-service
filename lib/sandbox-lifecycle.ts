export type SandboxLifecyclePhase = "normal" | "hour" | "ten" | "expired";

export type SandboxLifecycle = {
  phase: SandboxLifecyclePhase;
  remainingMs: number;
  display: string;
};

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

export function getSandboxLifecycle(
  expiresAt: string,
  now: number | Date,
): SandboxLifecycle {
  const nowMs = now instanceof Date ? now.getTime() : now;
  const rawRemaining = new Date(expiresAt).getTime() - nowMs;
  const remainingMs = Math.max(
    0,
    Number.isFinite(rawRemaining) ? rawRemaining : 0,
  );
  const phase: SandboxLifecyclePhase =
    remainingMs <= 0
      ? "expired"
      : remainingMs <= 10 * MINUTE_MS
        ? "ten"
        : remainingMs <= HOUR_MS
          ? "hour"
          : "normal";
  const totalMinutes = Math.ceil(remainingMs / MINUTE_MS);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  return {
    phase,
    remainingMs,
    display: `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`,
  };
}
