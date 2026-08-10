import { handle } from "hono/vercel";
import { Pool } from "pg";

import { createNeonSandboxStore } from "@/src/server/db/neon-sandbox-store";
import { createPgSandboxStore } from "@/src/server/db/pg-sandbox-store";
import { createSandboxApi } from "@/src/server/sandbox/api";
import type { SandboxStore } from "@/src/server/sandbox/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let configuredStore: SandboxStore | undefined;
let configuredPool: Pool | undefined;

function requiredEnvironment(name: "DATABASE_URL" | "SESSION_SECRET") {
  const value = process.env[name];
  if (!value) throw new Error(`${name} 尚未配置`);
  return value;
}

function databaseStore() {
  if (!configuredStore) {
    const databaseUrl = requiredEnvironment("DATABASE_URL");
    if (process.env.DATABASE_DRIVER === "pg") {
      configuredPool = new Pool({ connectionString: databaseUrl });
      configuredStore = createPgSandboxStore(configuredPool);
    } else {
      configuredStore = createNeonSandboxStore(databaseUrl);
    }
  }
  return configuredStore;
}

const lazyStore: SandboxStore = {
  provision: (input) => databaseStore().provision(input),
  getCurrent: (input) => databaseStore().getCurrent(input),
  switchIdentity: (input) => databaseStore().switchIdentity(input),
  listObjects: (input) => databaseStore().listObjects(input),
  getObject: (input) => databaseStore().getObject(input),
  executeCommand: (input) => databaseStore().executeCommand(input),
  recordCommandDenial: (input) => databaseStore().recordCommandDenial(input),
  consumeWritePermit: (input) => databaseStore().consumeWritePermit(input),
};

const api = createSandboxApi({
  sandboxStore: lazyStore,
  sessionSecret: () => requiredEnvironment("SESSION_SECRET"),
});

const routeHandler = handle(api);

export const GET = routeHandler;
export const POST = routeHandler;
