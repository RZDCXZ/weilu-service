import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";

import { createSqlSandboxCleanupStore } from "@/src/server/db/sql-sandbox-cleanup-store";
import type { SandboxCleanupStore } from "@/src/server/sandbox/cleanup";

export function createNeonSandboxCleanupStore(
  databaseUrl: string,
): SandboxCleanupStore {
  const db = drizzle({ client: neon(databaseUrl) });
  return createSqlSandboxCleanupStore((statement) => db.execute(statement));
}
