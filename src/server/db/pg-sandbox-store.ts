import { drizzle } from "drizzle-orm/node-postgres";
import type { Pool } from "pg";

import { createSqlSandboxStore } from "@/src/server/db/sql-sandbox-store";
import type { SandboxStore } from "@/src/server/sandbox/types";

export function createPgSandboxStore(pool: Pool): SandboxStore {
  const db = drizzle({ client: pool });
  return createSqlSandboxStore((statement) => db.execute(statement));
}
