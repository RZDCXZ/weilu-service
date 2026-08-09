import { sql } from "drizzle-orm";

import type {
  DemoMode,
  ProvisionSandboxInput,
  SandboxSnapshot,
} from "@/src/server/sandbox/types";

type RawSandboxRow = {
  sandbox_id: string;
  generation: number | string;
  created_at: Date | string;
  expires_at: Date | string;
  tour_entry: "WL-SAL03" | "WL-CUS04";
  replayed: boolean;
  identity_key: string;
  display_name: string;
  role_key: string;
};

export function provisionSandboxStatement(input: ProvisionSandboxInput) {
  return sql`
    select *
    from app.provision_demo_sandbox(
      ${input.sandboxId}::uuid,
      ${input.requestId}::uuid,
      ${input.sessionTokenHash},
      ${input.mode}
    )
  `;
}

export function currentSandboxStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
}) {
  return sql`
    select *
    from app.read_current_sandbox(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash}
    )
  `;
}

export function rowsFromResult(result: unknown): RawSandboxRow[] {
  if (Array.isArray(result)) return result as RawSandboxRow[];
  if (result && typeof result === "object" && "rows" in result) {
    const rows = (result as { rows?: unknown }).rows;
    if (Array.isArray(rows)) return rows as RawSandboxRow[];
  }
  return [];
}

function iso(value: Date | string) {
  return new Date(value).toISOString();
}

export function snapshotFromRow(row: RawSandboxRow): SandboxSnapshot {
  const mode: DemoMode = row.tour_entry === "WL-SAL03" ? "full" : "quick";
  return {
    sandboxId: row.sandbox_id,
    generation: Number(row.generation),
    createdAt: iso(row.created_at),
    expiresAt: iso(row.expires_at),
    mode,
    tourEntry: row.tour_entry,
    replayed: row.replayed,
    currentIdentity: {
      identityKey: row.identity_key,
      displayName: row.display_name,
      role: row.role_key,
    },
  };
}
