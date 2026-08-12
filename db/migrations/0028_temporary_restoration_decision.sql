-- Ticket 21: the engineer records a bounded temporary-restoration proposal;
-- the customer records the decision as a separate fact.  A proposal's
-- content never changes after submission.  A rejected proposal is followed
-- by a new version instead of rewriting the old decision.

create table app.service_request_temporary_restoration_proposals (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  request_id uuid not null,
  work_order_id uuid not null,
  service_visit_id uuid not null,
  version integer not null check (version > 0),
  state_version integer not null default 1 check (state_version > 0),
  status text not null default 'pending' check (
    status in ('pending', 'accepted', 'rejected')
  ),
  available_device_ids uuid[] not null check (
    cardinality(available_device_ids) = 3
  ),
  excluded_device_id uuid not null,
  safety_boundary text not null check (
    length(btrim(safety_boundary)) between 8 and 600
  ),
  effective_scope text not null check (
    length(btrim(effective_scope)) between 8 and 600
  ),
  evidence text not null check (
    length(btrim(evidence)) between 8 and 1200
  ),
  proposed_by_identity_key text not null,
  proposed_by_snapshot jsonb not null,
  proposed_at timestamptz not null,
  decided_by_identity_key text,
  decided_by_snapshot jsonb,
  decided_at timestamptz,
  rejection_reason text,
  primary key (sandbox_id, id),
  constraint service_request_temporary_restoration_proposals_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint service_request_temporary_restoration_proposals_work_order_fk
    foreign key (sandbox_id, work_order_id)
    references app.service_work_orders (sandbox_id, id) on delete cascade,
  constraint service_request_temporary_restoration_proposals_visit_fk
    foreign key (sandbox_id, service_visit_id)
    references app.service_visits (sandbox_id, id) on delete cascade,
  constraint service_request_temporary_restoration_proposals_device_fk
    foreign key (sandbox_id, excluded_device_id)
    references app.installation_devices (sandbox_id, id),
  constraint service_request_temporary_restoration_proposals_version_unique
    unique (sandbox_id, request_id, version),
  constraint service_request_temporary_restoration_proposals_state_shape check (
    (status = 'pending'
      and decided_by_identity_key is null
      and decided_by_snapshot is null
      and decided_at is null
      and rejection_reason is null)
    or
    (status = 'accepted'
      and decided_by_identity_key is not null
      and decided_by_snapshot is not null
      and decided_at is not null
      and rejection_reason is null)
    or
    (status = 'rejected'
      and decided_by_identity_key is not null
      and decided_by_snapshot is not null
      and decided_at is not null
      and length(btrim(rejection_reason)) between 5 and 600)
  )
);

create unique index service_request_temporary_restoration_one_pending
  on app.service_request_temporary_restoration_proposals (sandbox_id, request_id)
  where status = 'pending';

create table app.service_request_temporary_restoration_decisions (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  request_id uuid not null,
  proposal_id uuid not null,
  decision text not null check (decision in ('accepted', 'rejected')),
  rejection_reason text,
  decided_by_identity_key text not null,
  decided_by_snapshot jsonb not null,
  decided_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_request_temporary_restoration_decisions_proposal_unique
    unique (sandbox_id, proposal_id),
  constraint service_request_temporary_restoration_decisions_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint service_request_temporary_restoration_decisions_proposal_fk
    foreign key (sandbox_id, proposal_id)
    references app.service_request_temporary_restoration_proposals (sandbox_id, id)
    on delete cascade,
  constraint service_request_temporary_restoration_decisions_reviewer_fk
    foreign key (sandbox_id, decided_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint service_request_temporary_restoration_decisions_reason_shape check (
    (decision = 'accepted' and rejection_reason is null)
    or
    (decision = 'rejected'
      and length(btrim(rejection_reason)) between 5 and 600)
  )
);

create table app.service_request_temporary_restoration_command_records (
  sandbox_id uuid not null,
  idempotency_key uuid not null,
  identity_key text not null,
  command_key text not null check (
    command_key in ('propose-temporary-restoration', 'accept-temporary-restoration',
      'reject-temporary-restoration')
  ),
  request_id uuid not null,
  proposal_id uuid not null,
  payload_snapshot jsonb not null,
  result_snapshot jsonb not null,
  completed_at timestamptz not null,
  primary key (sandbox_id, idempotency_key),
  constraint service_request_temporary_restoration_commands_identity_fk
    foreign key (sandbox_id, identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint service_request_temporary_restoration_commands_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint service_request_temporary_restoration_commands_proposal_fk
    foreign key (sandbox_id, proposal_id)
    references app.service_request_temporary_restoration_proposals (sandbox_id, id)
    on delete cascade
);

alter table app.service_request_temporary_restoration_proposals
  enable row level security;
alter table app.service_request_temporary_restoration_proposals
  force row level security;
alter table app.service_request_temporary_restoration_decisions
  enable row level security;
alter table app.service_request_temporary_restoration_decisions
  force row level security;
alter table app.service_request_temporary_restoration_command_records
  enable row level security;
alter table app.service_request_temporary_restoration_command_records
  force row level security;

create policy service_request_temporary_restoration_proposals_current_sandbox
  on app.service_request_temporary_restoration_proposals
  using (
    sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  )
  with check (
    sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  );
create policy service_request_temporary_restoration_decisions_current_sandbox
  on app.service_request_temporary_restoration_decisions
  using (
    sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  )
  with check (
    sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  );
create policy service_request_temporary_restoration_commands_current_sandbox
  on app.service_request_temporary_restoration_command_records
  using (
    sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  )
  with check (
    sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  );

revoke all on app.service_request_temporary_restoration_proposals from public;
revoke all on app.service_request_temporary_restoration_decisions from public;
revoke all on app.service_request_temporary_restoration_command_records from public;
grant select on app.service_request_temporary_restoration_proposals
  to weilu_app;
grant select on app.service_request_temporary_restoration_decisions
  to weilu_app;
grant select on app.service_request_temporary_restoration_command_records
  to weilu_app;

create function app.prevent_temporary_restoration_proposal_mutation()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  if tg_op = 'DELETE'
    or old.request_id is distinct from new.request_id
    or old.work_order_id is distinct from new.work_order_id
    or old.service_visit_id is distinct from new.service_visit_id
    or old.version is distinct from new.version
    or old.available_device_ids is distinct from new.available_device_ids
    or old.excluded_device_id is distinct from new.excluded_device_id
    or old.safety_boundary is distinct from new.safety_boundary
    or old.effective_scope is distinct from new.effective_scope
    or old.evidence is distinct from new.evidence
    or old.proposed_by_identity_key is distinct from new.proposed_by_identity_key
    or old.proposed_by_snapshot is distinct from new.proposed_by_snapshot
    or old.proposed_at is distinct from new.proposed_at
    or old.status <> 'pending'
    or new.status = 'pending'
    or new.state_version <> old.state_version + 1 then
    raise exception using errcode = 'P0001',
      message = 'WEILU_TEMPORARY_RESTORATION_PROPOSAL_IMMUTABLE';
  end if;
  return new;
end
$$;

create function app.prevent_temporary_restoration_decision_mutation()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  raise exception using errcode = 'P0001',
    message = 'WEILU_TEMPORARY_RESTORATION_DECISION_IMMUTABLE';
end
$$;

create trigger service_request_temporary_restoration_proposals_immutable
before update or delete on app.service_request_temporary_restoration_proposals
for each row execute function app.prevent_temporary_restoration_proposal_mutation();

create trigger service_request_temporary_restoration_decisions_immutable
before update or delete on app.service_request_temporary_restoration_decisions
for each row execute function app.prevent_temporary_restoration_decision_mutation();

create function app.service_request_temporary_restoration_decision_json(
  p_sandbox_id uuid,
  p_proposal_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select case when proposal.decided_at is null then null else jsonb_build_object(
    'decision', case when proposal.status = 'accepted'
      then 'accepted' else 'rejected' end,
    'rejectionReason', proposal.rejection_reason,
    'decidedBy', proposal.decided_by_snapshot,
    'decidedAt', proposal.decided_at
  ) end
  from app.service_request_temporary_restoration_proposals proposal
  where proposal.sandbox_id = p_sandbox_id
    and proposal.id = p_proposal_id
$$;

create function app.service_request_temporary_restoration_proposal_json(
  p_sandbox_id uuid,
  p_proposal_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'id', proposal.id,
    'requestId', proposal.request_id,
    'workOrderId', proposal.work_order_id,
    'serviceVisitId', proposal.service_visit_id,
    'version', proposal.version,
    'stateVersion', proposal.state_version,
    'status', proposal.status,
    'availableDeviceIds', to_jsonb(proposal.available_device_ids),
    'excludedDeviceId', proposal.excluded_device_id,
    'safetyBoundary', proposal.safety_boundary,
    'effectiveScope', proposal.effective_scope,
    'evidence', proposal.evidence,
    'proposedBy', proposal.proposed_by_snapshot,
    'proposedAt', proposal.proposed_at,
    'decision', app.service_request_temporary_restoration_decision_json(
      proposal.sandbox_id, proposal.id
    ),
    'immutable', true
  )
  from app.service_request_temporary_restoration_proposals proposal
  where proposal.sandbox_id = p_sandbox_id
    and proposal.id = p_proposal_id
$$;

create function app.service_request_temporary_restoration_state_json(
  p_sandbox_id uuid,
  p_request_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'proposal', case when latest.id is null then null else
      app.service_request_temporary_restoration_proposal_json(
        p_sandbox_id, latest.id
      )
    end,
    'proposals', coalesce((
      select jsonb_agg(
        app.service_request_temporary_restoration_proposal_json(
          proposal.sandbox_id, proposal.id
        ) order by proposal.version
      )
      from app.service_request_temporary_restoration_proposals proposal
      where proposal.sandbox_id = p_sandbox_id
        and proposal.request_id = p_request_id
    ), '[]'::jsonb),
    'decision', case when latest.id is null then null else
      app.service_request_temporary_restoration_decision_json(
        p_sandbox_id, latest.id
      )
    end,
    'lastDecision', case when last_decided.id is null then null else
      app.service_request_temporary_restoration_decision_json(
        p_sandbox_id, last_decided.id
      )
    end
  )
  from (select 1) anchor
  left join lateral (
    select proposal.*
    from app.service_request_temporary_restoration_proposals proposal
    where proposal.sandbox_id = p_sandbox_id
      and proposal.request_id = p_request_id
    order by proposal.version desc, proposal.id desc
    limit 1
  ) latest on true
  left join lateral (
    select proposal.*
    from app.service_request_temporary_restoration_proposals proposal
    where proposal.sandbox_id = p_sandbox_id
      and proposal.request_id = p_request_id
      and proposal.status <> 'pending'
    order by proposal.decided_at desc, proposal.version desc, proposal.id desc
    limit 1
  ) last_decided on true
$$;

alter function app.service_request_detail_json(uuid, uuid)
  rename to service_request_detail_json_v28;

create function app.service_request_detail_json(
  p_sandbox_id uuid,
  p_request_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  with base as (
    select app.service_request_detail_json_v28(p_sandbox_id, p_request_id)
      as payload
  ), temporary_restoration as (
    select app.service_request_temporary_restoration_state_json(
      p_sandbox_id, p_request_id
    ) as payload
  )
  select base.payload || jsonb_build_object(
    'temporaryRestoration', temporary_restoration.payload,
    'fulfillmentResult', case
      when temporary_restoration.payload #>> '{decision,decision}' = 'accepted'
        and base.payload ->> 'fulfillmentResult' is null
      then jsonb_build_object(
        'type', 'temporary_restoration',
        'final', false,
        'proposalId', temporary_restoration.payload #>> '{proposal,id}',
        'proposalVersion',
          (temporary_restoration.payload #>> '{proposal,version}')::integer,
        'availableDeviceIds',
          temporary_restoration.payload #> '{proposal,availableDeviceIds}',
        'excludedDeviceId', temporary_restoration.payload #>> '{proposal,excludedDeviceId}',
        'recordedAt', temporary_restoration.payload #>> '{decision,decidedAt}'
      )
      else base.payload -> 'fulfillmentResult'
    end,
    'customerConfirmation', case
      when temporary_restoration.payload #>> '{decision,decision}' is not null
      then jsonb_build_object(
        'result', temporary_restoration.payload #>> '{decision,decision}',
        'kind', 'temporary_restoration',
        'proposalId', temporary_restoration.payload #>> '{proposal,id}',
        'proposalVersion',
          (temporary_restoration.payload #>> '{proposal,version}')::integer,
        'rejectionReason',
          temporary_restoration.payload #> '{decision,rejectionReason}',
        'confirmedBy', temporary_restoration.payload #> '{decision,decidedBy}',
        'confirmedAt', temporary_restoration.payload #>> '{decision,decidedAt}'
      )
      else base.payload -> 'customerConfirmation'
    end
  )
  from base
  cross join temporary_restoration
$$;

create function app.propose_service_temporary_restoration(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_visit_id uuid,
  p_expected_version integer,
  p_available_device_ids jsonb,
  p_excluded_device_id uuid,
  p_safety_boundary text,
  p_effective_scope text,
  p_evidence text,
  p_now timestamptz
)
returns table (
  result_snapshot jsonb,
  replayed boolean,
  completed_at timestamptz,
  error_code text
)
language plpgsql
security definer
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_visit app.service_visits%rowtype;
  v_work_order app.service_work_orders%rowtype;
  v_request app.service_requests%rowtype;
  v_responsibility app.current_work_order_responsibilities%rowtype;
  v_candidate app.dispatch_engineer_candidates%rowtype;
  v_existing app.service_request_temporary_restoration_command_records%rowtype;
  v_proposal app.service_request_temporary_restoration_proposals%rowtype;
  v_available_device_ids uuid[];
  v_available_count integer;
  v_next_version integer;
  v_payload jsonb;
  v_result jsonb;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  select identity.* into v_identity
  from app.sandbox_sessions session
  join app.sandbox_role_presets identity
    on identity.sandbox_id = session.sandbox_id
   and identity.identity_key = session.current_identity_key
  where session.sandbox_id = p_sandbox_id
    and session.token_hash = p_session_token_hash
    and session.identity_revision = p_identity_revision
    and session.expires_at > p_now;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_SANDBOX_SESSION_INVALID'::text;
    return;
  end if;
  if v_identity.identity_key <> 'engineer' then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  if p_expected_version < 1
    or jsonb_typeof(p_available_device_ids) <> 'array'
    or jsonb_array_length(p_available_device_ids) <> 3
    or length(btrim(p_safety_boundary)) not between 8 and 600
    or length(btrim(p_effective_scope)) not between 8 and 600
    or length(btrim(p_evidence)) not between 8 and 1200 then
    return query select null::jsonb, false, p_now,
      'WEILU_TEMPORARY_RESTORATION_INPUT_INVALID'::text;
    return;
  end if;

  select array_agg(item.value::uuid order by item.ordinality)
    into v_available_device_ids
  from jsonb_array_elements_text(p_available_device_ids)
    with ordinality as item(value, ordinality);
  if v_available_device_ids is null
    or cardinality(v_available_device_ids) <> 3
    or (select count(distinct device_id)
        from unnest(v_available_device_ids) as device_id) <> 3 then
    return query select null::jsonb, false, p_now,
      'WEILU_TEMPORARY_RESTORATION_INPUT_INVALID'::text;
    return;
  end if;

  v_payload := jsonb_build_object(
    'visitId', p_visit_id,
    'expectedVersion', p_expected_version,
    'availableDeviceIds', p_available_device_ids,
    'excludedDeviceId', p_excluded_device_id,
    'safetyBoundary', btrim(p_safety_boundary),
    'effectiveScope', btrim(p_effective_scope),
    'evidence', btrim(p_evidence)
  );
  perform pg_advisory_xact_lock(hashtextextended(
    p_sandbox_id::text || ':temporary-restoration-command:'
      || p_idempotency_key::text,
    0
  ));
  select command.* into v_existing
  from app.service_request_temporary_restoration_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.identity_key <> v_identity.identity_key
      or v_existing.command_key <> 'propose-temporary-restoration'
      or v_existing.payload_snapshot <> v_payload then
      return query select null::jsonb, false, p_now,
        'WEILU_TEMPORARY_RESTORATION_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true,
      v_existing.completed_at, null::text;
    return;
  end if;

  select visit.* into v_visit
  from app.service_visits visit
  where visit.sandbox_id = p_sandbox_id
    and visit.id = p_visit_id
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_TEMPORARY_RESTORATION_NOT_FOUND'::text;
    return;
  end if;
  select work_order.* into v_work_order
  from app.service_work_orders work_order
  where work_order.sandbox_id = p_sandbox_id
    and work_order.id = v_visit.work_order_id
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_TEMPORARY_RESTORATION_NOT_FOUND'::text;
    return;
  end if;
  select request.* into v_request
  from app.service_requests request
  where request.sandbox_id = p_sandbox_id
    and request.id = v_work_order.request_id
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_TEMPORARY_RESTORATION_NOT_FOUND'::text;
    return;
  end if;
  select responsibility.* into v_responsibility
  from app.current_work_order_responsibilities responsibility
  where responsibility.sandbox_id = p_sandbox_id
    and responsibility.id = v_visit.responsibility_id
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_TEMPORARY_RESTORATION_STATE_INVALID'::text;
    return;
  end if;
  select candidate.* into v_candidate
  from app.dispatch_engineer_candidates candidate
  where candidate.sandbox_id = p_sandbox_id
    and candidate.id = v_responsibility.candidate_id
  for share;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_TEMPORARY_RESTORATION_STATE_INVALID'::text;
    return;
  end if;

  if v_visit.state_version <> p_expected_version
    or v_visit.status <> 'in_service'
    or v_visit.arrived_at is null
    or v_work_order.status <> 'in_service'
    or v_request.status not in ('submitted', 'triage', 'in_progress')
    or v_request.severity <> 'safety_hazard'
    or v_responsibility.ended_at is not null
    or v_responsibility.engineer_identity_key <> v_identity.identity_key
    or v_visit.engineer_identity_key <> v_identity.identity_key
    or v_candidate.safety_qualification_expires_at < p_now
    or not exists (
      select 1
      from app.installation_devices device
      where device.sandbox_id = p_sandbox_id
        and device.id = v_request.device_id
        and device.status = 'inactive_pending_inspection'
    )
    or not exists (
      select 1
      from app.service_visit_physical_isolation_records record
      where record.sandbox_id = p_sandbox_id
        and record.work_order_id = v_work_order.id
    ) then
    return query select null::jsonb, false, p_now,
      case when v_visit.state_version <> p_expected_version
        then 'WEILU_TEMPORARY_RESTORATION_VERSION_MISMATCH'::text
        else 'WEILU_TEMPORARY_RESTORATION_STATE_INVALID'::text end;
    return;
  end if;

  if p_excluded_device_id <> v_request.device_id
    or p_excluded_device_id = any(v_available_device_ids)
    or exists (
      select 1
      from app.service_request_temporary_restoration_proposals proposal
      where proposal.sandbox_id = p_sandbox_id
        and proposal.request_id = v_request.id
        and proposal.status in ('pending', 'accepted')
    ) then
    return query select null::jsonb, false, p_now,
      'WEILU_TEMPORARY_RESTORATION_STATE_INVALID'::text;
    return;
  end if;
  select count(*) into v_available_count
  from app.installation_devices device
  where device.sandbox_id = p_sandbox_id
    and device.id = any(v_available_device_ids)
    and device.customer_key = v_request.customer_key
    and device.site_id = v_request.site_id
    and device.status = 'active';
  if v_available_count <> 3 then
    return query select null::jsonb, false, p_now,
      'WEILU_TEMPORARY_RESTORATION_INPUT_INVALID'::text;
    return;
  end if;

  select coalesce(max(proposal.version), 0) + 1 into v_next_version
  from app.service_request_temporary_restoration_proposals proposal
  where proposal.sandbox_id = p_sandbox_id
    and proposal.request_id = v_request.id;
  insert into app.service_request_temporary_restoration_proposals (
    sandbox_id, request_id, work_order_id, service_visit_id, version,
    available_device_ids, excluded_device_id, safety_boundary, effective_scope,
    evidence, proposed_by_identity_key, proposed_by_snapshot, proposed_at
  ) values (
    p_sandbox_id, v_request.id, v_work_order.id, v_visit.id, v_next_version,
    v_available_device_ids, p_excluded_device_id, btrim(p_safety_boundary),
    btrim(p_effective_scope), btrim(p_evidence), v_identity.identity_key,
    jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ), p_now
  ) returning * into v_proposal;
  insert into app.service_request_timeline_events (
    sandbox_id, request_id, event_key, summary, customer_visible,
    actor_key, occurred_at
  ) values (
    p_sandbox_id, v_request.id, 'temporary-restoration-proposed',
    '当前工程师已基于已完成物理隔离记录提出临时恢复方案；其他三台设备可继续服务，第 3 台设备仍停用待检。',
    true, v_identity.identity_key, p_now
  );
  insert into app.service_request_audit_events (
    sandbox_id, request_id, identity_key, role_snapshot, action_key,
    outcome, after_snapshot, correlation_number, occurred_at
  ) values (
    p_sandbox_id, v_request.id, v_identity.identity_key, v_identity.role_key,
    'temporary-restoration-proposal', 'allowed', jsonb_build_object(
      'proposalId', v_proposal.id,
      'proposalVersion', v_proposal.version,
      'workOrderId', v_proposal.work_order_id,
      'serviceVisitId', v_proposal.service_visit_id,
      'availableDeviceIds', to_jsonb(v_proposal.available_device_ids),
      'excludedDeviceId', v_proposal.excluded_device_id,
      'status', v_proposal.status
    ),
    'SRT-' || upper(substr(replace(p_idempotency_key::text, '-', ''), 1, 12)),
    p_now
  );
  v_result := app.service_request_outcome_detail_json(
    p_sandbox_id, v_request.id
  ) || jsonb_build_object(
    'proposal', app.service_request_temporary_restoration_proposal_json(
      p_sandbox_id, v_proposal.id
    )
  );
  insert into app.service_request_temporary_restoration_command_records (
    sandbox_id, idempotency_key, identity_key, command_key, request_id,
    proposal_id, payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_identity.identity_key,
    'propose-temporary-restoration', v_request.id, v_proposal.id,
    v_payload, v_result, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

create function app.decide_service_temporary_restoration(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_request_id uuid,
  p_proposal_id uuid,
  p_expected_version integer,
  p_decision text,
  p_rejection_reason text,
  p_now timestamptz
)
returns table (
  result_snapshot jsonb,
  replayed boolean,
  completed_at timestamptz,
  error_code text
)
language plpgsql
security definer
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_request app.service_requests%rowtype;
  v_proposal app.service_request_temporary_restoration_proposals%rowtype;
  v_decision app.service_request_temporary_restoration_decisions%rowtype;
  v_existing app.service_request_temporary_restoration_command_records%rowtype;
  v_customer_key text;
  v_command_key text;
  v_payload jsonb;
  v_result jsonb;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  select identity.* into v_identity
  from app.sandbox_sessions session
  join app.sandbox_role_presets identity
    on identity.sandbox_id = session.sandbox_id
   and identity.identity_key = session.current_identity_key
  where session.sandbox_id = p_sandbox_id
    and session.token_hash = p_session_token_hash
    and session.identity_revision = p_identity_revision
    and session.expires_at > p_now;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_SANDBOX_SESSION_INVALID'::text;
    return;
  end if;
  if v_identity.identity_key not in ('customer_admin', 'customer_operator') then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  select membership.customer_key into v_customer_key
  from app.customer_portal_memberships membership
  join app.customer_portal_users portal_user
    on portal_user.sandbox_id = membership.sandbox_id
   and portal_user.id = membership.portal_user_id
  where membership.sandbox_id = p_sandbox_id
    and membership.status = 'active'
    and portal_user.identity_key = v_identity.identity_key;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  if p_expected_version < 1
    or p_decision not in ('accept', 'reject')
    or (p_decision = 'accept' and nullif(btrim(p_rejection_reason), '') is not null)
    or (p_decision = 'reject'
      and (p_rejection_reason is null
        or length(btrim(p_rejection_reason)) not between 5 and 600)) then
    return query select null::jsonb, false, p_now,
      'WEILU_TEMPORARY_RESTORATION_INPUT_INVALID'::text;
    return;
  end if;
  v_command_key := case when p_decision = 'accept'
    then 'accept-temporary-restoration'
    else 'reject-temporary-restoration' end;
  v_payload := jsonb_build_object(
    'requestId', p_request_id,
    'proposalId', p_proposal_id,
    'expectedVersion', p_expected_version,
    'decision', p_decision,
    'rejectionReason', nullif(btrim(p_rejection_reason), '')
  );
  perform pg_advisory_xact_lock(hashtextextended(
    p_sandbox_id::text || ':temporary-restoration-command:'
      || p_idempotency_key::text,
    0
  ));
  select command.* into v_existing
  from app.service_request_temporary_restoration_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.identity_key <> v_identity.identity_key
      or v_existing.command_key <> v_command_key
      or v_existing.payload_snapshot <> v_payload then
      return query select null::jsonb, false, p_now,
        'WEILU_TEMPORARY_RESTORATION_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true,
      v_existing.completed_at, null::text;
    return;
  end if;

  select request.* into v_request
  from app.service_requests request
  where request.sandbox_id = p_sandbox_id
    and request.id = p_request_id
    and request.customer_key = v_customer_key
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_TEMPORARY_RESTORATION_NOT_FOUND'::text;
    return;
  end if;
  if p_proposal_id is null then
    select proposal.* into v_proposal
    from app.service_request_temporary_restoration_proposals proposal
    where proposal.sandbox_id = p_sandbox_id
      and proposal.request_id = p_request_id
      and proposal.status = 'pending'
    order by proposal.version desc
    limit 1
    for update;
  else
    select proposal.* into v_proposal
    from app.service_request_temporary_restoration_proposals proposal
    where proposal.sandbox_id = p_sandbox_id
      and proposal.request_id = p_request_id
      and proposal.id = p_proposal_id
    for update;
  end if;
  if not found then
    if p_proposal_id is null and exists (
      select 1
      from app.service_request_temporary_restoration_proposals proposal
      where proposal.sandbox_id = p_sandbox_id
        and proposal.request_id = p_request_id
    ) then
      return query select null::jsonb, false, p_now,
        'WEILU_TEMPORARY_RESTORATION_VERSION_MISMATCH'::text;
    else
      return query select null::jsonb, false, p_now,
        'WEILU_TEMPORARY_RESTORATION_NOT_FOUND'::text;
    end if;
    return;
  end if;
  if v_proposal.state_version <> p_expected_version
    or v_proposal.status <> 'pending' then
    return query select null::jsonb, false, p_now,
      'WEILU_TEMPORARY_RESTORATION_VERSION_MISMATCH'::text;
    return;
  end if;

  insert into app.service_request_temporary_restoration_decisions (
    sandbox_id, request_id, proposal_id, decision, rejection_reason,
    decided_by_identity_key, decided_by_snapshot, decided_at
  ) values (
    p_sandbox_id, p_request_id, v_proposal.id,
    case when p_decision = 'accept' then 'accepted' else 'rejected' end,
    case when p_decision = 'reject' then btrim(p_rejection_reason) else null end,
    v_identity.identity_key,
    jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ), p_now
  ) returning * into v_decision;
  update app.service_request_temporary_restoration_proposals proposal
  set status = v_decision.decision,
      state_version = proposal.state_version + 1,
      decided_by_identity_key = v_decision.decided_by_identity_key,
      decided_by_snapshot = v_decision.decided_by_snapshot,
      decided_at = v_decision.decided_at,
      rejection_reason = v_decision.rejection_reason
  where proposal.sandbox_id = p_sandbox_id
    and proposal.id = v_proposal.id
  returning * into v_proposal;

  if p_decision = 'accept' then
    update app.service_sla_cycles cycle
    set restoration_stopped_at = p_now,
        restoration_result = case when exists (
          select 1
          from app.service_sla_events event
          where event.sandbox_id = p_sandbox_id
            and event.cycle_id = cycle.id
            and event.clock_kind = 'restoration'
            and event.event_kind = 'breach'
        ) or p_now >= cycle.restoration_due_at then 'breached' else 'met' end
    where cycle.sandbox_id = p_sandbox_id
      and cycle.request_id = p_request_id
      and cycle.restoration_due_at is not null
      and cycle.restoration_result is null
      and cycle.cycle_number = (
        select max(latest.cycle_number)
        from app.service_sla_cycles latest
        where latest.sandbox_id = p_sandbox_id
          and latest.request_id = p_request_id
      );
  end if;

  insert into app.service_request_timeline_events (
    sandbox_id, request_id, event_key, summary, customer_visible,
    actor_key, occurred_at
  ) values (
    p_sandbox_id, p_request_id,
    case when p_decision = 'accept'
      then 'temporary-restoration-accepted'
      else 'temporary-restoration-rejected' end,
    case when p_decision = 'accept'
      then '客户已接受临时恢复方案；其他三台设备可继续服务，第 3 台设备仍停用待检，恢复时限停止，工单继续开放。'
      else '客户已拒绝临时恢复方案；拒绝原因已记录，恢复时限继续消耗。' end,
    true, v_identity.identity_key, p_now
  );
  insert into app.service_request_audit_events (
    sandbox_id, request_id, identity_key, role_snapshot, action_key,
    outcome, after_snapshot, correlation_number, occurred_at
  ) values (
    p_sandbox_id, p_request_id, v_identity.identity_key, v_identity.role_key,
    case when p_decision = 'accept'
      then 'temporary-restoration-accept'
      else 'temporary-restoration-reject' end,
    'allowed', jsonb_build_object(
      'proposalId', v_proposal.id,
      'proposalVersion', v_proposal.version,
      'proposalStateVersion', v_proposal.state_version,
      'decision', v_decision.decision,
      'rejectionReason', v_decision.rejection_reason,
      'restorationStoppedAt', (
        select cycle.restoration_stopped_at
        from app.service_sla_cycles cycle
        where cycle.sandbox_id = p_sandbox_id
          and cycle.request_id = p_request_id
        order by cycle.cycle_number desc
        limit 1
      )
    ),
    'SRT-' || upper(substr(replace(p_idempotency_key::text, '-', ''), 1, 12)),
    p_now
  );
  v_result := app.service_request_outcome_detail_json(
    p_sandbox_id, p_request_id
  ) || jsonb_build_object(
    'proposal', app.service_request_temporary_restoration_proposal_json(
      p_sandbox_id, v_proposal.id
    )
  );
  insert into app.service_request_temporary_restoration_command_records (
    sandbox_id, idempotency_key, identity_key, command_key, request_id,
    proposal_id, payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_identity.identity_key, v_command_key,
    p_request_id, v_proposal.id, v_payload, v_result, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

revoke all on function app.prevent_temporary_restoration_proposal_mutation()
  from public;
revoke all on function app.prevent_temporary_restoration_decision_mutation()
  from public;
revoke all on function app.service_request_temporary_restoration_decision_json(
  uuid, uuid
) from public;
revoke all on function app.service_request_temporary_restoration_proposal_json(
  uuid, uuid
) from public;
revoke all on function app.service_request_temporary_restoration_state_json(
  uuid, uuid
) from public;
revoke all on function app.service_request_detail_json_v28(uuid, uuid)
  from public;
revoke all on function app.service_request_detail_json(uuid, uuid)
  from public;
revoke all on function app.propose_service_temporary_restoration(
  uuid, text, integer, uuid, uuid, integer, jsonb, uuid, text, text, text,
  timestamptz
) from public;
revoke all on function app.decide_service_temporary_restoration(
  uuid, text, integer, uuid, uuid, uuid, integer, text, text, timestamptz
) from public;

grant execute on function app.service_request_temporary_restoration_decision_json(
  uuid, uuid
) to weilu_app;
grant execute on function app.service_request_temporary_restoration_proposal_json(
  uuid, uuid
) to weilu_app;
grant execute on function app.service_request_temporary_restoration_state_json(
  uuid, uuid
) to weilu_app;
grant execute on function app.service_request_detail_json(uuid, uuid)
  to weilu_app;
grant execute on function app.propose_service_temporary_restoration(
  uuid, text, integer, uuid, uuid, integer, jsonb, uuid, text, text, text,
  timestamptz
) to weilu_app;
grant execute on function app.decide_service_temporary_restoration(
  uuid, text, integer, uuid, uuid, uuid, integer, text, text, timestamptz
) to weilu_app;

-- 工程师提出方案时只需要选择现场边界；可继续服务的同站点设备由服务端
-- 从项目事实投影，避免客户端自行拼接设备 ID 或越过站点关系。
alter function app.service_visit_json(uuid, uuid)
  rename to service_visit_json_v27;

create function app.service_visit_json(
  p_sandbox_id uuid,
  p_visit_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select app.service_visit_json_v27(p_sandbox_id, p_visit_id)
    || jsonb_build_object(
      'temporaryRestorationAvailableDeviceIds', coalesce((
        select jsonb_agg(device.id order by device.registered_at, device.id)
        from app.service_visits visit
        join app.service_work_orders work_order
          on work_order.sandbox_id = visit.sandbox_id
         and work_order.id = visit.work_order_id
        join app.service_requests request
          on request.sandbox_id = work_order.sandbox_id
         and request.id = work_order.request_id
        join app.installation_devices excluded_device
          on excluded_device.sandbox_id = work_order.sandbox_id
         and excluded_device.id = request.device_id
        join app.installation_devices device
          on device.sandbox_id = excluded_device.sandbox_id
         and device.project_id = excluded_device.project_id
         and device.site_id = excluded_device.site_id
         and device.status = 'active'
         and device.id <> excluded_device.id
        where visit.sandbox_id = p_sandbox_id
          and visit.id = p_visit_id
      ), '[]'::jsonb),
      'temporaryRestoration', coalesce((
        select app.service_request_temporary_restoration_state_json(
          p_sandbox_id, work_order.request_id
        )
        from app.service_visits visit
        join app.service_work_orders work_order
          on work_order.sandbox_id = visit.sandbox_id
         and work_order.id = visit.work_order_id
        join app.service_requests request
          on request.sandbox_id = work_order.sandbox_id
         and request.id = work_order.request_id
        where visit.sandbox_id = p_sandbox_id
          and visit.id = p_visit_id
      ), jsonb_build_object(
        'proposal', null,
        'proposals', '[]'::jsonb,
        'decision', null,
        'lastDecision', null
      ))
    )
$$;

revoke all on function app.service_visit_json_v27(uuid, uuid) from public;
revoke all on function app.service_visit_json(uuid, uuid) from public;
grant execute on function app.service_visit_json(uuid, uuid) to weilu_app;
