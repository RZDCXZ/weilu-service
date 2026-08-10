import { randomUUID } from "node:crypto";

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

/** 当前 RC 尚未开放附件写入；接入私有存储后必须替换为真实代次删除器。 */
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
export const MAX_CLEANUP_JOBS_PER_RUN = 50;

function cleanupErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, 1_000);
}

export async function runNextSandboxCleanup(input: {
  store: SandboxCleanupStore;
  fileCleaner: PrivateFileCleaner;
  now?: Date;
  leaseToken?: string;
  leaseDurationMs?: number;
}): Promise<SandboxCleanupRunResult> {
  const now = input.now ?? new Date();
  const job = await input.store.claim({
    asOf: now,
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
      failedAt: now,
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
    completedAt: now,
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
  maxJobs?: number;
}): Promise<SandboxCleanupBatchResult> {
  const now = input.now ?? new Date();
  const maxJobs = input.maxJobs ?? MAX_CLEANUP_JOBS_PER_RUN;
  if (!Number.isSafeInteger(maxJobs) || maxJobs < 1) {
    throw new Error("沙箱清理批次上限必须为正整数");
  }

  let processed = 0;
  let retriesScheduled = 0;
  while (processed < maxJobs) {
    await input.store.enqueueExpired({ asOf: now });
    const result = await runNextSandboxCleanup({
      store: input.store,
      fileCleaner: input.fileCleaner,
      now,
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
