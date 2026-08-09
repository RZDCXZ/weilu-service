import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";

import { createSqlSandboxStore } from "@/src/server/db/sql-sandbox-store";
import type { SandboxStore } from "@/src/server/sandbox/types";

export function createNeonSandboxStore(databaseUrl: string): SandboxStore {
  const db = drizzle({ client: neon(databaseUrl) });
  return createSqlSandboxStore((statement) => db.execute(statement));
}
