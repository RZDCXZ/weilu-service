import { sql } from "drizzle-orm";

import type {
  AuthorizedObjectList,
  DemoCommandResult,
  DemoMode,
  LeadCommandResult,
  LeadDetail,
  LeadList,
  LeadSummary,
  LeadStage,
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
    from app.provision_demo_sandbox_v5(
      ${input.sandboxId}::uuid,
      ${input.requestId}::uuid,
      ${input.sessionTokenHash},
      ${input.mode}
    )
  `;
}

export function listLeadsStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  owner?: string;
  stage?: LeadStage;
  next?: "overdue" | "today" | "next7" | "none";
}) {
  return sql`
    select *
    from app.list_crm_leads(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.owner ?? null}::text,
      ${input.stage ?? null}::text,
      ${input.next ?? null}::text
    )
  `;
}

export function getLeadStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  leadId: string;
}) {
  return sql`
    select *
    from app.get_crm_lead(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.leadId}::uuid
    )
  `;
}

export function createLeadStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  identityRevision: number;
  idempotencyKey: string;
  organizationName: string;
  contactName: string;
  region: string;
  installationNeed: string;
  source: string;
  ownerKey: string;
  nextStep: string;
  nextStepAt: string;
}) {
  return sql`
    select *
    from app.create_crm_lead(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.idempotencyKey}::uuid,
      ${input.organizationName},
      ${input.contactName},
      ${input.region},
      ${input.installationNeed},
      ${input.source},
      ${input.ownerKey},
      ${input.nextStep},
      ${input.nextStepAt}::timestamptz
    )
  `;
}

export function executeLeadCommandStatement(input: {
  sandboxId: string;
  sessionTokenHash: string;
  identityRevision: number;
  leadId: string;
  commandKey: string;
  expectedVersion: number;
  idempotencyKey: string;
  payload: Record<string, unknown>;
}) {
  return sql`
    select *
    from app.execute_crm_lead_command(
      ${input.sandboxId}::uuid,
      ${input.sessionTokenHash},
      ${input.identityRevision},
      ${input.leadId}::uuid,
      ${input.commandKey},
      ${input.expectedVersion},
      ${input.idempotencyKey}::uuid,
      ${JSON.stringify(input.payload)}::jsonb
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

type RawLeadListRow = {
  identity_key: string;
  display_name: string;
  identity_revision: number | string;
  as_of: Date | string;
  filters: LeadList["filters"] | string;
  summary: LeadList["summary"] | string;
  owners: LeadList["owners"] | string;
  leads: LeadList["leads"] | string;
};

function jsonValue<T>(value: T | string): T {
  return typeof value === "string" ? (JSON.parse(value) as T) : value;
}

function isoOrNull(value: string | null) {
  return value ? iso(value) : null;
}

function normalizeLead(lead: LeadSummary): LeadSummary {
  return {
    ...lead,
    nextStepAt: isoOrNull(lead.nextStepAt),
    createdAt: iso(lead.createdAt),
    updatedAt: iso(lead.updatedAt),
  };
}

export function leadListFromResult(result: unknown): LeadList {
  const rows = Array.isArray(result)
    ? (result as RawLeadListRow[])
    : result && typeof result === "object" && "rows" in result
      ? ((result as { rows?: RawLeadListRow[] }).rows ?? [])
      : [];
  const row = rows[0];
  if (!row) throw new Error("线索列表事务没有返回结果");
  return {
    identity: {
      identityKey: row.identity_key,
      displayName: row.display_name,
      identityRevision: Number(row.identity_revision),
    },
    asOf: iso(row.as_of),
    filters: jsonValue(row.filters),
    summary: jsonValue(row.summary),
    owners: jsonValue(row.owners),
    leads: jsonValue<LeadList["leads"]>(row.leads).map(normalizeLead),
  };
}

type RawLeadDetailRow = { detail: LeadDetail | string };

export function leadDetailFromResult(result: unknown): LeadDetail | null {
  const rows = Array.isArray(result)
    ? (result as RawLeadDetailRow[])
    : result && typeof result === "object" && "rows" in result
      ? ((result as { rows?: RawLeadDetailRow[] }).rows ?? [])
      : [];
  if (!rows[0]) return null;
  const detail = jsonValue(rows[0].detail);
  return {
    ...detail,
    lead: normalizeLead(detail.lead),
    followUps: detail.followUps.map((followUp) => ({
      ...followUp,
      occurredAt: iso(followUp.occurredAt),
      nextStepAt: iso(followUp.nextStepAt),
      recordedAt: iso(followUp.recordedAt),
    })),
    ownerHistory: detail.ownerHistory.map((event) => ({
      ...event,
      occurredAt: iso(event.occurredAt),
    })),
    stageHistory: detail.stageHistory.map((event) => ({
      ...event,
      occurredAt: iso(event.occurredAt),
    })),
    timeline: detail.timeline.map((event) => ({
      ...event,
      occurredAt: iso(event.occurredAt),
    })),
  };
}

type RawLeadCommandRow = {
  result_snapshot: LeadCommandResult["lead"] | string;
  replayed: boolean;
  completed_at: Date | string;
};

export function leadCommandFromResult(result: unknown): LeadCommandResult {
  const rows = Array.isArray(result)
    ? (result as RawLeadCommandRow[])
    : result && typeof result === "object" && "rows" in result
      ? ((result as { rows?: RawLeadCommandRow[] }).rows ?? [])
      : [];
  const row = rows[0];
  if (!row) throw new Error("线索命令事务没有返回结果");
  return {
    lead: normalizeLead(jsonValue(row.result_snapshot)),
    replayed: row.replayed,
    completedAt: iso(row.completed_at),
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
