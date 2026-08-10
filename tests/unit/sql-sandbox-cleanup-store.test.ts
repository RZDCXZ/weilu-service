import { describe, expect, it, vi } from "vitest";

import { createSqlSandboxCleanupStore } from "@/src/server/db/sql-sandbox-cleanup-store";

const NOW = new Date("2026-08-10T12:00:00.000Z");
const LEASE_TOKEN = "3f95d8fd-8437-48a2-962a-6887f574d83a";

describe("SQL 沙箱清理 store", () => {
  it("解析入队数量和租约任务，并把数字字段规范为 number", async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ enqueued_count: "3" }] })
      .mockResolvedValueOnce({
        rows: [
          {
            sandbox_id: "9cb1493f-06bb-4320-bca7-73c64ce5c87f",
            lineage_id: "4f141134-f30c-4a99-8d89-2c8bf4505631",
            file_prefix: "sandboxes/9cb1493f-06bb-4320-bca7-73c64ce5c87f/",
            lease_token: LEASE_TOKEN,
            attempt_count: "2",
            reason: "expired",
          },
        ],
      });
    const store = createSqlSandboxCleanupStore(execute);

    await expect(store.enqueueExpired({ asOf: NOW })).resolves.toBe(3);
    await expect(
      store.claim({
        asOf: NOW,
        leaseToken: LEASE_TOKEN,
        leaseDurationMs: 300_000,
      }),
    ).resolves.toEqual({
      sandboxId: "9cb1493f-06bb-4320-bca7-73c64ce5c87f",
      lineageId: "4f141134-f30c-4a99-8d89-2c8bf4505631",
      filePrefix: "sandboxes/9cb1493f-06bb-4320-bca7-73c64ce5c87f/",
      leaseToken: LEASE_TOKEN,
      attemptCount: 2,
      reason: "expired",
    });
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it("没有可租任务时返回 null", async () => {
    const store = createSqlSandboxCleanupStore(
      vi.fn().mockResolvedValue({ rows: [] }),
    );

    await expect(
      store.claim({
        asOf: NOW,
        leaseToken: LEASE_TOKEN,
        leaseDurationMs: 300_000,
      }),
    ).resolves.toBeNull();
  });

  it("失败和完成操作保持无返回值，允许数据库端实现幂等", async () => {
    const execute = vi.fn().mockResolvedValue({ rows: [{ accepted: true }] });
    const store = createSqlSandboxCleanupStore(execute);

    await expect(
      store.fail({
        sandboxId: "9cb1493f-06bb-4320-bca7-73c64ce5c87f",
        leaseToken: LEASE_TOKEN,
        failedAt: NOW,
        error: "object storage unavailable",
      }),
    ).resolves.toBeUndefined();
    await expect(
      store.complete({
        sandboxId: "9cb1493f-06bb-4320-bca7-73c64ce5c87f",
        leaseToken: LEASE_TOKEN,
        completedAt: NOW,
      }),
    ).resolves.toBeUndefined();
    expect(execute).toHaveBeenCalledTimes(2);
  });
});
