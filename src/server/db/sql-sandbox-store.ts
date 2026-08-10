import type { SQL } from "drizzle-orm";

import {
  commandResultFromResult,
  consumeWritePermitStatement,
  currentSandboxStatement,
  executeCommandStatement,
  listObjectsStatement,
  objectListFromResult,
  provisionSandboxStatement,
  recordCommandDenialStatement,
  rowsFromResult,
  snapshotFromRow,
  switchIdentityStatement,
  writePermitFromResult,
} from "@/src/server/db/sandbox-statements";
import {
  CommandIdempotencyMismatchError,
  IdentityRevisionMismatchError,
  IdempotencyPayloadMismatchError,
  ObjectVersionMismatchError,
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
  if (errorChainIncludes(error, "WEILU_IDENTITY_REVISION_MISMATCH")) {
    throw new IdentityRevisionMismatchError();
  }
  if (errorChainIncludes(error, "WEILU_OBJECT_VERSION_MISMATCH")) {
    throw new ObjectVersionMismatchError();
  }
  if (errorChainIncludes(error, "WEILU_COMMAND_IDEMPOTENCY_MISMATCH")) {
    throw new CommandIdempotencyMismatchError();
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

    async switchIdentity(input) {
      try {
        const rows = rowsFromResult(
          await execute(switchIdentityStatement(input)),
        );
        if (!rows[0]) throw new Error("身份切换事务没有返回结果");
        return snapshotFromRow(rows[0]);
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async listObjects(input) {
      return objectListFromResult(await execute(listObjectsStatement(input)));
    },

    async getObject(input) {
      const result = objectListFromResult(
        await execute(listObjectsStatement(input)),
      );
      return (
        result.objects.find((object) => object.id === input.objectId) ?? null
      );
    },

    async executeCommand(input) {
      try {
        return commandResultFromResult(
          await execute(executeCommandStatement(input)),
        );
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async recordCommandDenial(input) {
      try {
        await execute(recordCommandDenialStatement(input));
      } catch (error) {
        translateDatabaseError(error);
      }
    },

    async consumeWritePermit(input) {
      return writePermitFromResult(
        await execute(consumeWritePermitStatement(input)),
      );
    },
  };
}
