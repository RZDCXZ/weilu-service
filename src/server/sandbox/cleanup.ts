import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";

export type SandboxCleanupReason = "reset" | "expired";

export type SandboxCleanupJob = {
  sandboxId: string;
  lineageId: string;
  filePrefix: string;
  leaseToken: string;
  attemptCount: number;
  reason: SandboxCleanupReason;
};

export interface SandboxCleanupStore {
  advanceDispatchInvitationExpirations(input: {
    asOf: Date;
    limit: number;
  }): Promise<number>;
  advanceServiceSlaEvents?(input: {
    asOf: Date;
    limit: number;
  }): Promise<{ warningsCreated: number; breachesCreated: number }>;
  deliverPendingServiceRequestNotifications?(input: {
    asOf: Date;
    limit: number;
  }): Promise<number>;
  advancePortalInvitationExpirations(input: { asOf: Date }): Promise<number>;
  advanceInstallationContractExpirations(input: {
    asOf: Date;
  }): Promise<number>;
  advanceServiceContractExpirations(input: { asOf: Date }): Promise<number>;
  advancePaidRepairPlanExpirations?(input: {
    asOf: Date;
    limit: number;
  }): Promise<number>;
  enqueueExpired(input: { asOf: Date }): Promise<number>;
  claim(input: {
    asOf: Date;
    leaseToken: string;
    leaseDurationMs: number;
  }): Promise<SandboxCleanupJob | null>;
  fail(input: {
    sandboxId: string;
    leaseToken: string;
    failedAt: Date;
    error: string;
  }): Promise<void>;
  complete(input: {
    sandboxId: string;
    leaseToken: string;
    completedAt: Date;
  }): Promise<void>;
}

export interface PrivateFileCleaner {
  /** Implementations must treat deleting an already absent generation as success. */
  deleteGeneration(input: {
    sandboxId: string;
    filePrefix: string;
  }): Promise<void>;
}

/** 私有附件当前存于代次数据库并随事务级级联清理；接入外部对象存储后替换此实现。 */
export const noPrivateFilesCleaner: PrivateFileCleaner = {
  async deleteGeneration() {},
};

export type SandboxCleanupRunResult =
  | { status: "idle" }
  | {
      status: "completed" | "retry_scheduled";
      sandboxId: string;
      attemptCount: number;
    };

const DEFAULT_LEASE_DURATION_MS = 5 * 60_000;
const DEFAULT_CLEANUP_WALL_CLOCK_BUDGET_MS = 50_000;
export const MAX_CLEANUP_JOBS_PER_RUN = 50;

function cleanupErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, 1_000);
}

function cleanupTimestamp(input: { now?: Date; clock?: () => Date }) {
  return input.now ?? input.clock?.() ?? new Date();
}

export async function runNextSandboxCleanup(input: {
  store: SandboxCleanupStore;
  fileCleaner: PrivateFileCleaner;
  now?: Date;
  clock?: () => Date;
  leaseToken?: string;
  leaseDurationMs?: number;
}): Promise<SandboxCleanupRunResult> {
  const claimedAt = cleanupTimestamp(input);
  const job = await input.store.claim({
    asOf: claimedAt,
    leaseToken: input.leaseToken ?? randomUUID(),
    leaseDurationMs: input.leaseDurationMs ?? DEFAULT_LEASE_DURATION_MS,
  });

  if (!job) return { status: "idle" };

  try {
    await input.fileCleaner.deleteGeneration({
      sandboxId: job.sandboxId,
      filePrefix: job.filePrefix,
    });
  } catch (error) {
    await input.store.fail({
      sandboxId: job.sandboxId,
      leaseToken: job.leaseToken,
      failedAt: cleanupTimestamp(input),
      error: cleanupErrorMessage(error),
    });
    return {
      status: "retry_scheduled",
      sandboxId: job.sandboxId,
      attemptCount: job.attemptCount,
    };
  }

  await input.store.complete({
    sandboxId: job.sandboxId,
    leaseToken: job.leaseToken,
    completedAt: cleanupTimestamp(input),
  });
  return {
    status: "completed",
    sandboxId: job.sandboxId,
    attemptCount: job.attemptCount,
  };
}

export type SandboxCleanupBatchResult = {
  status: "idle" | "completed" | "retry_scheduled";
  processed: number;
  retriesScheduled: number;
};

export async function runSandboxCleanupBatch(input: {
  store: SandboxCleanupStore;
  fileCleaner: PrivateFileCleaner;
  now?: Date;
  clock?: () => Date;
  maxJobs?: number;
  monotonicNow?: () => number;
}): Promise<SandboxCleanupBatchResult> {
  const maxJobs = input.maxJobs ?? MAX_CLEANUP_JOBS_PER_RUN;
  if (!Number.isSafeInteger(maxJobs) || maxJobs < 1) {
    throw new Error("沙箱清理批次上限必须为正整数");
  }
  const monotonicNow = input.monotonicNow ?? (() => performance.now());
  const startedAt = monotonicNow();
  const wallClockBudgetExhausted = () =>
    monotonicNow() - startedAt >= DEFAULT_CLEANUP_WALL_CLOCK_BUDGET_MS;

  let processed = 0;
  let retriesScheduled = 0;
  await input.store.advanceDispatchInvitationExpirations({
    asOf: cleanupTimestamp(input),
    limit: 1000,
  });
  await input.store.advancePortalInvitationExpirations({
    asOf: cleanupTimestamp(input),
  });
  await input.store.advanceInstallationContractExpirations({
    asOf: cleanupTimestamp(input),
  });
  await input.store.advanceServiceContractExpirations({
    asOf: cleanupTimestamp(input),
  });
  await input.store.advancePaidRepairPlanExpirations?.({
    asOf: cleanupTimestamp(input),
    limit: 1000,
  });
  try {
    await input.store.advanceServiceSlaEvents?.({
      asOf: cleanupTimestamp(input),
      limit: 1000,
    });
  } catch (error) {
    console.error("service_sla_event_advancement_retry_failed", {
      error: cleanupErrorMessage(error),
    });
  }
  try {
    await input.store.deliverPendingServiceRequestNotifications?.({
      asOf: cleanupTimestamp(input),
      limit: 100,
    });
  } catch (error) {
    console.error("service_request_notification_delivery_retry_failed", {
      error: cleanupErrorMessage(error),
    });
  }
  while (processed < maxJobs) {
    if (wallClockBudgetExhausted()) break;
    await input.store.enqueueExpired({
      asOf: cleanupTimestamp(input),
    });
    if (wallClockBudgetExhausted()) break;
    const result = await runNextSandboxCleanup({
      store: input.store,
      fileCleaner: input.fileCleaner,
      now: input.now,
      clock: input.clock,
    });
    if (result.status === "idle") break;

    processed += 1;
    if (result.status === "retry_scheduled") retriesScheduled += 1;
  }

  return {
    status:
      processed === 0
        ? "idle"
        : retriesScheduled > 0
          ? "retry_scheduled"
          : "completed",
    processed,
    retriesScheduled,
  };
}
