import { drizzle } from "drizzle-orm/node-postgres";
import type { Pool } from "pg";

import { createSqlSandboxCleanupStore } from "@/src/server/db/sql-sandbox-cleanup-store";
import type { SandboxCleanupStore } from "@/src/server/sandbox/cleanup";

export function createPgSandboxCleanupStore(pool: Pool): SandboxCleanupStore {
  const db = drizzle({ client: pool });
  return createSqlSandboxCleanupStore((statement) => db.execute(statement));
}
