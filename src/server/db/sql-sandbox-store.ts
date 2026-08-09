import type { SQL } from "drizzle-orm";

import {
  currentSandboxStatement,
  provisionSandboxStatement,
  rowsFromResult,
  snapshotFromRow,
} from "@/src/server/db/sandbox-statements";
import {
  IdempotencyPayloadMismatchError,
  type SandboxStore,
} from "@/src/server/sandbox/types";

type ExecuteStatement = (statement: SQL) => Promise<unknown>;

function errorChainIncludes(error: unknown, message: string) {
  const seen = new Set<unknown>();
  let current = error;

  while (current instanceof Error && !seen.has(current)) {
    if (current.message.includes(message)) return true;
    seen.add(current);
    current = current.cause;
  }

  return false;
}

function translateDatabaseError(error: unknown): never {
  if (errorChainIncludes(error, "WEILU_IDEMPOTENCY_PAYLOAD_MISMATCH")) {
    throw new IdempotencyPayloadMismatchError();
  }
  throw error;
}

export function createSqlSandboxStore(execute: ExecuteStatement): SandboxStore {
  return {
    async provision(input) {
      try {
        const rows = rowsFromResult(
          await execute(provisionSandboxStatement(input)),
        );
        if (!rows[0]) throw new Error("沙箱创建事务没有返回结果");
        return snapshotFromRow(rows[0]);
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async getCurrent(input) {
      const rows = rowsFromResult(
        await execute(currentSandboxStatement(input)),
      );
      return rows[0] ? snapshotFromRow(rows[0]) : null;
    },
  };
}
