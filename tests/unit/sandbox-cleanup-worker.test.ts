import { describe, expect, it, vi } from "vitest";

import {
  runSandboxCleanupBatch,
  runNextSandboxCleanup,
  type PrivateFileCleaner,
  type SandboxCleanupJob,
  type SandboxCleanupStore,
} from "@/src/server/sandbox/cleanup";

const NOW = new Date("2026-08-10T12:00:00.000Z");
const LEASE_TOKEN = "3f95d8fd-8437-48a2-962a-6887f574d83a";
const JOB: SandboxCleanupJob = {
  sandboxId: "9cb1493f-06bb-4320-bca7-73c64ce5c87f",
  lineageId: "4f141134-f30c-4a99-8d89-2c8bf4505631",
  filePrefix: "sandboxes/9cb1493f-06bb-4320-bca7-73c64ce5c87f/",
  leaseToken: LEASE_TOKEN,
  attemptCount: 1,
  reason: "reset",
};

function cleanupStore(
  overrides: Partial<SandboxCleanupStore> = {},
): SandboxCleanupStore {
  return {
    advanceDispatchInvitationExpirations: vi.fn().mockResolvedValue(0),
    advancePortalInvitationExpirations: vi.fn().mockResolvedValue(0),
    advanceInstallationContractExpirations: vi.fn().mockResolvedValue(0),
    advanceServiceContractExpirations: vi.fn().mockResolvedValue(0),
    enqueueExpired: vi.fn().mockResolvedValue(0),
    claim: vi.fn().mockResolvedValue(null),
    fail: vi.fn().mockResolvedValue(undefined),
    complete: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function fileCleaner(
  deleteGeneration = vi.fn().mockResolvedValue(undefined),
): PrivateFileCleaner {
  return { deleteGeneration };
}

describe("沙箱清理 worker", () => {
  it("批处理先推进到期派工邀请，使过期不依赖工程师刷新页面", async () => {
    const advanceDispatchInvitationExpirations = vi.fn().mockResolvedValue(2);
    const store = cleanupStore({ advanceDispatchInvitationExpirations });

    await runSandboxCleanupBatch({
      store,
      fileCleaner: fileCleaner(),
      now: NOW,
    });

    expect(advanceDispatchInvitationExpirations).toHaveBeenCalledWith({
      asOf: NOW,
      limit: 1_000,
    });
  });

  it("通知重试失败不会阻断到期沙箱登记与清理", async () => {
    const store = cleanupStore({
      deliverPendingServiceRequestNotifications: vi
        .fn()
        .mockRejectedValue(new Error("notification inbox unavailable")),
    });
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    try {
      await expect(
        runSandboxCleanupBatch({
          store,
          fileCleaner: fileCleaner(),
          now: NOW,
        }),
      ).resolves.toEqual({
        status: "idle",
        processed: 0,
        retriesScheduled: 0,
      });
    } finally {
      consoleError.mockRestore();
    }
    expect(store.enqueueExpired).toHaveBeenCalledOnce();
    expect(store.claim).toHaveBeenCalledOnce();
  });

  it("批处理在固定上限内持续登记并清理，随后遇到空闲即停止", async () => {
    const secondJob: SandboxCleanupJob = {
      ...JOB,
      sandboxId: "b03773a7-bf88-4f56-a98f-39a1192e124f",
      filePrefix: "sandboxes/b03773a7-bf88-4f56-a98f-39a1192e124f/",
      leaseToken: "27027347-2fcd-4e20-964a-0032e1452149",
    };
    const store = cleanupStore({
      claim: vi
        .fn()
        .mockResolvedValueOnce(JOB)
        .mockResolvedValueOnce(secondJob)
        .mockResolvedValueOnce(null),
    });

    await expect(
      runSandboxCleanupBatch({
        store,
        fileCleaner: fileCleaner(),
        now: NOW,
        maxJobs: 50,
      }),
    ).resolves.toEqual({
      status: "completed",
      processed: 2,
      retriesScheduled: 0,
    });
    expect(store.enqueueExpired).toHaveBeenCalledTimes(3);
    expect(store.advancePortalInvitationExpirations).toHaveBeenCalledOnce();
    expect(store.claim).toHaveBeenCalledTimes(3);
    expect(store.complete).toHaveBeenCalledTimes(2);
  });

  it("批处理的每轮登记、领取与完成都使用各自发生时的时间", async () => {
    const enqueuedAt = new Date("2026-08-10T12:00:00.000Z");
    const claimedAt = new Date("2026-08-10T12:00:01.000Z");
    const completedAt = new Date("2026-08-10T12:00:02.000Z");
    const nextEnqueuedAt = new Date("2026-08-10T12:00:03.000Z");
    const nextClaimedAt = new Date("2026-08-10T12:00:04.000Z");
    const clock = vi
      .fn<() => Date>()
      .mockReturnValueOnce(enqueuedAt)
      .mockReturnValueOnce(enqueuedAt)
      .mockReturnValueOnce(enqueuedAt)
      .mockReturnValueOnce(enqueuedAt)
      .mockReturnValueOnce(enqueuedAt)
      .mockReturnValueOnce(claimedAt)
      .mockReturnValueOnce(completedAt)
      .mockReturnValueOnce(nextEnqueuedAt)
      .mockReturnValueOnce(nextClaimedAt);
    const enqueueExpired = vi.fn().mockResolvedValue(0);
    const claim = vi
      .fn()
      .mockResolvedValueOnce(JOB)
      .mockResolvedValueOnce(null);
    const complete = vi.fn().mockResolvedValue(undefined);
    const store = cleanupStore({ enqueueExpired, claim, complete });

    await runSandboxCleanupBatch({
      store,
      fileCleaner: fileCleaner(),
      clock,
      maxJobs: 50,
    });

    expect(enqueueExpired.mock.calls.map(([input]) => input.asOf)).toEqual([
      enqueuedAt,
      nextEnqueuedAt,
    ]);
    expect(store.advancePortalInvitationExpirations).toHaveBeenCalledWith({
      asOf: enqueuedAt,
    });
    expect(store.advanceDispatchInvitationExpirations).toHaveBeenCalledWith({
      asOf: enqueuedAt,
      limit: 1_000,
    });
    expect(store.advanceInstallationContractExpirations).toHaveBeenCalledWith({
      asOf: enqueuedAt,
    });
    expect(store.advanceServiceContractExpirations).toHaveBeenCalledWith({
      asOf: enqueuedAt,
    });
    expect(claim.mock.calls.map(([input]) => input.asOf)).toEqual([
      claimedAt,
      nextClaimedAt,
    ]);
    expect(complete).toHaveBeenCalledWith({
      sandboxId: JOB.sandboxId,
      leaseToken: JOB.leaseToken,
      completedAt,
    });
  });

  it("批次耗尽 wall-clock 预算后不再领取下一任务", async () => {
    const secondJob: SandboxCleanupJob = {
      ...JOB,
      sandboxId: "b03773a7-bf88-4f56-a98f-39a1192e124f",
      filePrefix: "sandboxes/b03773a7-bf88-4f56-a98f-39a1192e124f/",
      leaseToken: "27027347-2fcd-4e20-964a-0032e1452149",
    };
    let elapsedMs = 0;
    const enqueueExpired = vi.fn(async () => {
      if (elapsedMs > 0) elapsedMs = 50_000;
      return 0;
    });
    const claim = vi
      .fn()
      .mockResolvedValueOnce(JOB)
      .mockResolvedValueOnce(secondJob)
      .mockResolvedValueOnce(null);
    const cleaner = fileCleaner(
      vi.fn(async () => {
        elapsedMs = 49_999;
      }),
    );
    const store = cleanupStore({ enqueueExpired, claim });

    await expect(
      runSandboxCleanupBatch({
        store,
        fileCleaner: cleaner,
        now: NOW,
        maxJobs: 50,
        monotonicNow: () => elapsedMs,
      }),
    ).resolves.toEqual({
      status: "completed",
      processed: 1,
      retriesScheduled: 0,
    });

    expect(enqueueExpired).toHaveBeenCalledTimes(2);
    expect(claim).toHaveBeenCalledTimes(1);
    expect(cleaner.deleteGeneration).toHaveBeenCalledTimes(1);
  });

  it("没有到期任务时保持空闲且不触碰文件和完成状态", async () => {
    const store = cleanupStore();
    const cleaner = fileCleaner();

    await expect(
      runNextSandboxCleanup({
        store,
        fileCleaner: cleaner,
        now: NOW,
        leaseToken: LEASE_TOKEN,
        leaseDurationMs: 30_000,
      }),
    ).resolves.toEqual({ status: "idle" });

    expect(store.claim).toHaveBeenCalledWith({
      asOf: NOW,
      leaseToken: LEASE_TOKEN,
      leaseDurationMs: 30_000,
    });
    expect(cleaner.deleteGeneration).not.toHaveBeenCalled();
    expect(store.fail).not.toHaveBeenCalled();
    expect(store.complete).not.toHaveBeenCalled();
  });

  it("领取与完成分别使用操作发生时的最新时间", async () => {
    const claimedAt = new Date("2026-08-10T12:00:00.000Z");
    const completedAt = new Date("2026-08-10T12:00:05.000Z");
    const clock = vi
      .fn<() => Date>()
      .mockReturnValueOnce(claimedAt)
      .mockReturnValueOnce(completedAt);
    const store = cleanupStore({
      claim: vi.fn().mockResolvedValue(JOB),
    });

    await runNextSandboxCleanup({
      store,
      fileCleaner: fileCleaner(),
      clock,
      leaseToken: LEASE_TOKEN,
    });

    expect(store.claim).toHaveBeenCalledWith({
      asOf: claimedAt,
      leaseToken: LEASE_TOKEN,
      leaseDurationMs: 5 * 60_000,
    });
    expect(store.complete).toHaveBeenCalledWith({
      sandboxId: JOB.sandboxId,
      leaseToken: JOB.leaseToken,
      completedAt,
    });
  });

  it("先删除私有文件，成功后才完成并删除数据库代次", async () => {
    const order: string[] = [];
    const store = cleanupStore({
      claim: vi.fn().mockResolvedValue(JOB),
      complete: vi.fn(async () => {
        order.push("complete");
      }),
    });
    const cleaner = fileCleaner(
      vi.fn(async () => {
        order.push("files");
      }),
    );

    await expect(
      runNextSandboxCleanup({
        store,
        fileCleaner: cleaner,
        now: NOW,
        leaseToken: LEASE_TOKEN,
      }),
    ).resolves.toEqual({
      status: "completed",
      sandboxId: JOB.sandboxId,
      attemptCount: 1,
    });

    expect(order).toEqual(["files", "complete"]);
    expect(cleaner.deleteGeneration).toHaveBeenCalledWith({
      sandboxId: JOB.sandboxId,
      filePrefix: JOB.filePrefix,
    });
    expect(store.complete).toHaveBeenCalledWith({
      sandboxId: JOB.sandboxId,
      leaseToken: JOB.leaseToken,
      completedAt: NOW,
    });
    expect(store.fail).not.toHaveBeenCalled();
  });

  it("文件删除失败时按失败发生时的最新时间安排重试", async () => {
    const claimedAt = new Date("2026-08-10T12:00:00.000Z");
    const failedAt = new Date("2026-08-10T12:00:07.000Z");
    const clock = vi
      .fn<() => Date>()
      .mockReturnValueOnce(claimedAt)
      .mockReturnValueOnce(failedAt);
    const store = cleanupStore({
      claim: vi.fn().mockResolvedValue(JOB),
    });

    await runNextSandboxCleanup({
      store,
      fileCleaner: fileCleaner(
        vi.fn().mockRejectedValue(new Error("object storage unavailable")),
      ),
      clock,
      leaseToken: LEASE_TOKEN,
    });

    expect(store.fail).toHaveBeenCalledWith({
      sandboxId: JOB.sandboxId,
      leaseToken: JOB.leaseToken,
      failedAt,
      error: "object storage unavailable",
    });
  });

  it("文件删除失败时只登记失败，并允许下一次租约重试", async () => {
    const retryJob = {
      ...JOB,
      leaseToken: "9f9a0778-e421-4cf0-8640-1e42901897b5",
      attemptCount: 2,
    };
    const store = cleanupStore({
      claim: vi.fn().mockResolvedValueOnce(JOB).mockResolvedValueOnce(retryJob),
    });
    const cleaner = fileCleaner(
      vi
        .fn()
        .mockRejectedValueOnce(new Error("object storage unavailable"))
        .mockResolvedValueOnce(undefined),
    );

    await expect(
      runNextSandboxCleanup({
        store,
        fileCleaner: cleaner,
        now: NOW,
        leaseToken: LEASE_TOKEN,
      }),
    ).resolves.toEqual({
      status: "retry_scheduled",
      sandboxId: JOB.sandboxId,
      attemptCount: 1,
    });

    expect(store.fail).toHaveBeenCalledWith({
      sandboxId: JOB.sandboxId,
      leaseToken: JOB.leaseToken,
      failedAt: NOW,
      error: "object storage unavailable",
    });
    expect(store.complete).not.toHaveBeenCalled();

    const retryAt = new Date("2026-08-10T12:01:00.000Z");
    await expect(
      runNextSandboxCleanup({
        store,
        fileCleaner: cleaner,
        now: retryAt,
        leaseToken: retryJob.leaseToken,
      }),
    ).resolves.toEqual({
      status: "completed",
      sandboxId: JOB.sandboxId,
      attemptCount: 2,
    });
    expect(store.complete).toHaveBeenCalledWith({
      sandboxId: JOB.sandboxId,
      leaseToken: retryJob.leaseToken,
      completedAt: retryAt,
    });
  });

  it("已完成任务再次执行时为空闲，不会重复删除文件", async () => {
    const store = cleanupStore({
      claim: vi.fn().mockResolvedValueOnce(JOB).mockResolvedValueOnce(null),
    });
    const cleaner = fileCleaner();

    const input = {
      store,
      fileCleaner: cleaner,
      now: NOW,
      leaseToken: LEASE_TOKEN,
    };
    await runNextSandboxCleanup(input);
    await expect(runNextSandboxCleanup(input)).resolves.toEqual({
      status: "idle",
    });

    expect(cleaner.deleteGeneration).toHaveBeenCalledTimes(1);
    expect(store.complete).toHaveBeenCalledTimes(1);
  });
});
