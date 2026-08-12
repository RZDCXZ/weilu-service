import type { SQL } from "drizzle-orm";

import {
  advanceDispatchInvitationExpirationsStatement,
  advanceServiceSlaEventsStatement,
  advanceInstallationContractExpirationsStatement,
  advancePortalInvitationExpirationsStatement,
  advanceServiceContractExpirationsStatement,
  advancePaidRepairPlanExpirationsStatement,
  claimSandboxCleanupStatement,
  completeSandboxCleanupStatement,
  deliverPendingServiceRequestNotificationsStatement,
  enqueueExpiredSandboxesStatement,
  failSandboxCleanupStatement,
} from "@/src/server/db/sandbox-cleanup-statements";
import type {
  SandboxCleanupJob,
  SandboxCleanupReason,
  SandboxCleanupStore,
} from "@/src/server/sandbox/cleanup";

type ExecuteStatement = (statement: SQL) => Promise<unknown>;

type RawEnqueuedRow = {
  enqueued_count: number | string;
};

type RawExpirationCountRow = {
  expired_count: number | string;
};

type RawDeliveryCountRow = {
  delivered_count: number | string;
};

type RawSlaEventAdvancementRow = {
  payload:
    | string
    | { warningsCreated: number | string; breachesCreated: number | string };
};

type RawCleanupJobRow = {
  sandbox_id: string;
  lineage_id: string;
  file_prefix: string;
  lease_token: string;
  attempt_count: number | string;
  reason: string;
};

function rowsFromResult<Row>(result: unknown): Row[] {
  if (Array.isArray(result)) return result as Row[];
  if (result && typeof result === "object" && "rows" in result) {
    const rows = (result as { rows?: unknown }).rows;
    if (Array.isArray(rows)) return rows as Row[];
  }
  return [];
}

function cleanupReason(value: string): SandboxCleanupReason {
  if (value === "reset" || value === "expired") return value;
  throw new Error(`未知的沙箱清理原因：${value}`);
}

function cleanupJobFromRow(row: RawCleanupJobRow): SandboxCleanupJob {
  const attemptCount = Number(row.attempt_count);
  if (!Number.isSafeInteger(attemptCount) || attemptCount < 1) {
    throw new Error("沙箱清理任务返回了无效尝试次数");
  }
  return {
    sandboxId: row.sandbox_id,
    lineageId: row.lineage_id,
    filePrefix: row.file_prefix,
    leaseToken: row.lease_token,
    attemptCount,
    reason: cleanupReason(row.reason),
  };
}

export function createSqlSandboxCleanupStore(
  execute: ExecuteStatement,
): SandboxCleanupStore {
  return {
    async advanceDispatchInvitationExpirations(input) {
      const row = rowsFromResult<RawExpirationCountRow>(
        await execute(advanceDispatchInvitationExpirationsStatement(input)),
      )[0];
      if (!row) throw new Error("派工邀请过期任务没有返回结果");
      const count = Number(row.expired_count);
      if (!Number.isSafeInteger(count) || count < 0) {
        throw new Error("派工邀请过期任务返回了无效数量");
      }
      return count;
    },

    async advanceServiceSlaEvents(input) {
      const row = rowsFromResult<RawSlaEventAdvancementRow>(
        await execute(advanceServiceSlaEventsStatement(input)),
      )[0];
      if (!row) throw new Error("SLA 时间事件任务没有返回结果");
      const payload =
        typeof row.payload === "string"
          ? (JSON.parse(row.payload) as {
              warningsCreated: number | string;
              breachesCreated: number | string;
            })
          : row.payload;
      const warningsCreated = Number(payload.warningsCreated);
      const breachesCreated = Number(payload.breachesCreated);
      if (
        !Number.isSafeInteger(warningsCreated) ||
        warningsCreated < 0 ||
        !Number.isSafeInteger(breachesCreated) ||
        breachesCreated < 0
      ) {
        throw new Error("SLA 时间事件任务返回了无效数量");
      }
      return { warningsCreated, breachesCreated };
    },

    async deliverPendingServiceRequestNotifications(input) {
      const row = rowsFromResult<RawDeliveryCountRow>(
        await execute(
          deliverPendingServiceRequestNotificationsStatement(input),
        ),
      )[0];
      if (!row) throw new Error("服务请求通知投递任务没有返回结果");
      const count = Number(row.delivered_count);
      if (!Number.isSafeInteger(count) || count < 0) {
        throw new Error("服务请求通知投递任务返回了无效数量");
      }
      return count;
    },

    async advancePortalInvitationExpirations(input) {
      const row = rowsFromResult<RawExpirationCountRow>(
        await execute(advancePortalInvitationExpirationsStatement(input)),
      )[0];
      if (!row) throw new Error("门户邀请过期任务没有返回结果");
      const count = Number(row.expired_count);
      if (!Number.isSafeInteger(count) || count < 0) {
        throw new Error("门户邀请过期任务返回了无效数量");
      }
      return count;
    },

    async advanceInstallationContractExpirations(input) {
      const row = rowsFromResult<RawExpirationCountRow>(
        await execute(advanceInstallationContractExpirationsStatement(input)),
      )[0];
      if (!row) throw new Error("安装合同过期任务没有返回结果");
      const count = Number(row.expired_count);
      if (!Number.isSafeInteger(count) || count < 0) {
        throw new Error("安装合同过期任务返回了无效数量");
      }
      return count;
    },

    async advanceServiceContractExpirations(input) {
      const row = rowsFromResult<RawExpirationCountRow>(
        await execute(advanceServiceContractExpirationsStatement(input)),
      )[0];
      if (!row) throw new Error("服务合同到期任务没有返回结果");
      const count = Number(row.expired_count);
      if (!Number.isSafeInteger(count) || count < 0) {
        throw new Error("服务合同到期任务返回了无效数量");
      }
      return count;
    },

    async advancePaidRepairPlanExpirations(input) {
      const row = rowsFromResult<RawExpirationCountRow>(
        await execute(advancePaidRepairPlanExpirationsStatement(input)),
      )[0];
      if (!row) throw new Error("付费维修方案过期任务没有返回结果");
      const count = Number(row.expired_count);
      if (!Number.isSafeInteger(count) || count < 0) {
        throw new Error("付费维修方案过期任务返回了无效数量");
      }
      return count;
    },

    async enqueueExpired(input) {
      const row = rowsFromResult<RawEnqueuedRow>(
        await execute(enqueueExpiredSandboxesStatement(input)),
      )[0];
      if (!row) throw new Error("到期沙箱入队事务没有返回结果");
      const count = Number(row.enqueued_count);
      if (!Number.isSafeInteger(count) || count < 0) {
        throw new Error("到期沙箱入队事务返回了无效数量");
      }
      return count;
    },

    async claim(input) {
      const row = rowsFromResult<RawCleanupJobRow>(
        await execute(claimSandboxCleanupStatement(input)),
      )[0];
      return row ? cleanupJobFromRow(row) : null;
    },

    async fail(input) {
      await execute(failSandboxCleanupStatement(input));
    },

    async complete(input) {
      await execute(completeSandboxCleanupStatement(input));
    },
  };
}
