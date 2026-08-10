import { sql } from "drizzle-orm";

import type {
  AuthorizedObjectList,
  DemoCommandResult,
  DemoMode,
  ProvisionSandboxInput,
  ResetSandboxInput,
  SandboxSnapshot,
  SandboxJourney,
  SandboxSeedSnapshot,
  UpdateJourneyInput,
  WritePermit,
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
  scope_label: string;
  responsibility: string;
  default_screen: string;
  identity_revision: number | string;
  available_identities: SandboxSnapshot["availableIdentities"] | string;
  seed_snapshot: SandboxSeedSnapshot | string;
  journey_snapshot: SandboxJourney | string;
};

export function provisionSandboxStatement(input: ProvisionSandboxInput) {
  return sql`
    select *
    from app.provision_demo_sandbox_v4(
      ${input.sandboxId}::uuid,
      ${input.requestId}::uuid,
      ${input.sessionTokenHash},
      ${input.mode}
    )
  `;
}

export function resetSandboxStatement(input: ResetSandboxInput) {
  return sql`
    select *
    from app.reset_demo_sandbox(
      ${input.sourceSandboxId}::uuid,
      ${input.sourceSessionTokenHash},
      ${input.requestId}::uuid,
      ${input.targetSandboxId}::uuid,
      ${input.targetSessionTokenHash}
    )
  `;
}

export function updateJourneyStatement(input: UpdateJourneyInput) {
  return sql`
    select *
    from app.update_demo_journey(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.action},
      ${input.revision},
      ${input.stepIndex ?? null}::integer
    )
  `;
}

export function listObjectsStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
}) {
  return sql`
    select *
    from app.list_demo_objects(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash}
    )
  `;
}

export function executeCommandStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  identityKey: string;
  identityRevision: number;
  objectId: string;
  commandKey: string;
  expectedVersion: number;
  idempotencyKey: string;
}) {
  return sql`
    select *
    from app.execute_demo_command(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityKey},
      ${input.identityRevision},
      ${input.objectId}::uuid,
      ${input.commandKey},
      ${input.expectedVersion},
      ${input.idempotencyKey}::uuid
    )
  `;
}

export function recordCommandDenialStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  identityKey: string;
  identityRevision: number;
  objectId: string;
  commandKey: string;
  reasonCode: string;
}) {
  return sql`
    select app.record_demo_command_denial(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityKey},
      ${input.identityRevision},
      ${input.objectId}::uuid,
      ${input.commandKey},
      ${input.reasonCode}
    )
  `;
}

export function consumeWritePermitStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  maxRequests: number;
  windowMs: number;
}) {
  return sql`
    select *
    from app.consume_demo_write_permit(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.maxRequests},
      ${input.windowMs}
    )
  `;
}

export function currentSandboxStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
}) {
  return sql`
    select *
    from app.read_current_sandbox_v3(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash}
    )
  `;
}

export function switchIdentityStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  identityKey: string;
  expectedIdentityRevision: number;
}) {
  return sql`
    select *
    from app.switch_demo_identity_v2(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityKey},
      ${input.expectedIdentityRevision}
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

type RawObjectListRow = {
  identity_key: string;
  display_name: string;
  identity_revision: number | string;
  objects: AuthorizedObjectList["objects"] | string;
};

export function objectListFromResult(result: unknown): AuthorizedObjectList {
  const rows = Array.isArray(result)
    ? (result as RawObjectListRow[])
    : result && typeof result === "object" && "rows" in result
      ? ((result as { rows?: RawObjectListRow[] }).rows ?? [])
      : [];
  const row = rows[0];
  if (!row) throw new Error("对象列表事务没有返回结果");
  return {
    identity: {
      identityKey: row.identity_key,
      displayName: row.display_name,
      identityRevision: Number(row.identity_revision),
    },
    objects:
      typeof row.objects === "string"
        ? (JSON.parse(row.objects) as AuthorizedObjectList["objects"])
        : row.objects,
  };
}

type RawCommandRow = {
  id: string;
  object_key: string;
  object_type: string;
  title: string;
  customer_name: string;
  version: number | string;
  replayed: boolean;
  completed_at: Date | string;
};

export function commandResultFromResult(result: unknown): DemoCommandResult {
  const rows = Array.isArray(result)
    ? (result as RawCommandRow[])
    : result && typeof result === "object" && "rows" in result
      ? ((result as { rows?: RawCommandRow[] }).rows ?? [])
      : [];
  const row = rows[0];
  if (!row) throw new Error("命令事务没有返回结果");
  return {
    object: {
      id: row.id,
      objectKey: row.object_key,
      objectType: row.object_type,
      title: row.title,
      customerName: row.customer_name,
      version: Number(row.version),
    },
    replayed: row.replayed,
    completedAt: iso(row.completed_at),
  };
}

type RawWritePermitRow = {
  allowed: boolean;
  retry_after_seconds: number | string;
};

export function writePermitFromResult(result: unknown): WritePermit {
  const rows = Array.isArray(result)
    ? (result as RawWritePermitRow[])
    : result && typeof result === "object" && "rows" in result
      ? ((result as { rows?: RawWritePermitRow[] }).rows ?? [])
      : [];
  const row = rows[0];
  if (!row) throw new Error("写入频率限制事务没有返回结果");
  return {
    allowed: row.allowed,
    retryAfterSeconds: Number(row.retry_after_seconds),
  };
}

function iso(value: Date | string) {
  return new Date(value).toISOString();
}

export function snapshotFromRow(row: RawSandboxRow): SandboxSnapshot {
  const mode: DemoMode = row.tour_entry === "WL-SAL03" ? "full" : "quick";
  const availableIdentities =
    typeof row.available_identities === "string"
      ? (JSON.parse(
          row.available_identities,
        ) as SandboxSnapshot["availableIdentities"])
      : row.available_identities;
  const rawSeed =
    typeof row.seed_snapshot === "string"
      ? (JSON.parse(row.seed_snapshot) as SandboxSeedSnapshot)
      : row.seed_snapshot;
  const journey =
    typeof row.journey_snapshot === "string"
      ? (JSON.parse(row.journey_snapshot) as SandboxJourney)
      : row.journey_snapshot;
  return {
    sandboxId: row.sandbox_id,
    generation: Number(row.generation),
    createdAt: iso(row.created_at),
    expiresAt: iso(row.expires_at),
    mode,
    tourEntry: row.tour_entry,
    replayed: row.replayed,
    identityRevision: Number(row.identity_revision),
    currentIdentity: {
      identityKey: row.identity_key,
      displayName: row.display_name,
      role: row.role_key,
      scope: row.scope_label,
      responsibility: row.responsibility,
      landingScreen: row.default_screen,
    },
    availableIdentities,
    seed: {
      ...rawSeed,
      anchorAt: iso(rawSeed.anchorAt),
      installationAcceptedAt: iso(rawSeed.installationAcceptedAt),
    },
    journey,
  };
}
