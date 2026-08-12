-- Ticket 23: a paid-repair proposal is an immutable 72-hour version.  Customer
-- decisions, expirations and warranty reviews are separate facts, so none can
-- rewrite the commercial version or the original warranty decision.

create table app.paid_repair_plan_versions (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  request_id uuid not null,
  version integer not null check (version > 0),
  state_version integer not null default 1 check (state_version = 1),
  original_decision_id uuid not null,
  original_decision_version integer not null check (original_decision_version > 0),
  diagnosis_id uuid not null,
  diagnosis_version integer not null check (diagnosis_version > 0),
  repair_scope text not null check (length(btrim(repair_scope)) between 8 and 1200),
  parts jsonb not null check (jsonb_typeof(parts) = 'array' and jsonb_array_length(parts) > 0),
  service_labor_minutes integer not null check (service_labor_minutes > 0),
  quoted_price_cny_fen integer not null check (quoted_price_cny_fen > 0),
  published_by_identity_key text not null,
  published_by_snapshot jsonb not null,
  published_at timestamptz not null,
  expires_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint paid_repair_plan_request_version_unique unique (sandbox_id, request_id, version),
  constraint paid_repair_plan_request_fk foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint paid_repair_plan_decision_fk foreign key (sandbox_id, original_decision_id)
    references app.service_request_warranty_decisions (sandbox_id, id),
  constraint paid_repair_plan_diagnosis_fk foreign key (sandbox_id, diagnosis_id)
    references app.service_visit_diagnosis_records (sandbox_id, id),
  constraint paid_repair_plan_publisher_fk foreign key (sandbox_id, published_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint paid_repair_plan_window check (expires_at = published_at + interval '72 hours')
);

create table app.paid_repair_plan_decisions (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  request_id uuid not null,
  plan_id uuid not null,
  plan_version integer not null check (plan_version > 0),
  decision text not null check (decision in ('authorize', 'decline')),
  decided_by_identity_key text not null,
  decided_by_snapshot jsonb not null,
  decided_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint paid_repair_plan_decision_plan_unique unique (sandbox_id, plan_id),
  constraint paid_repair_plan_decision_request_fk foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint paid_repair_plan_decision_plan_fk foreign key (sandbox_id, plan_id)
    references app.paid_repair_plan_versions (sandbox_id, id),
  constraint paid_repair_plan_decision_actor_fk foreign key (sandbox_id, decided_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
);

create table app.paid_repair_plan_expirations (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  request_id uuid not null,
  plan_id uuid not null,
  plan_version integer not null check (plan_version > 0),
  expired_at timestamptz not null,
  detected_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint paid_repair_plan_expiration_plan_unique unique (sandbox_id, plan_id),
  constraint paid_repair_plan_expiration_request_fk foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint paid_repair_plan_expiration_plan_fk foreign key (sandbox_id, plan_id)
    references app.paid_repair_plan_versions (sandbox_id, id),
  constraint paid_repair_plan_expiration_detection check (detected_at >= expired_at)
);

create table app.paid_repair_plan_sla_pauses (
  sandbox_id uuid not null,
  plan_id uuid not null,
  pause_id uuid not null,
  primary key (sandbox_id, plan_id),
  constraint paid_repair_plan_pause_plan_fk foreign key (sandbox_id, plan_id)
    references app.paid_repair_plan_versions (sandbox_id, id) on delete cascade,
  constraint paid_repair_plan_pause_pause_unique unique (sandbox_id, pause_id),
  constraint paid_repair_plan_pause_pause_fk foreign key (sandbox_id, pause_id)
    references app.service_sla_pauses (sandbox_id, id) on delete cascade
);

create table app.paid_repair_plan_command_records (
  sandbox_id uuid not null,
  idempotency_key uuid not null,
  identity_key text not null,
  command_key text not null check (command_key in ('publish-paid-repair-plan', 'decide-paid-repair-plan')),
  request_id uuid not null,
  plan_id uuid not null,
  payload_snapshot jsonb not null,
  result_snapshot jsonb not null,
  completed_at timestamptz not null,
  primary key (sandbox_id, idempotency_key),
  constraint paid_repair_plan_command_identity_fk foreign key (sandbox_id, identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint paid_repair_plan_command_request_fk foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint paid_repair_plan_command_plan_fk foreign key (sandbox_id, plan_id)
    references app.paid_repair_plan_versions (sandbox_id, id)
);

alter table app.paid_repair_plan_versions enable row level security;
alter table app.paid_repair_plan_versions force row level security;
alter table app.paid_repair_plan_decisions enable row level security;
alter table app.paid_repair_plan_decisions force row level security;
alter table app.paid_repair_plan_expirations enable row level security;
alter table app.paid_repair_plan_expirations force row level security;
alter table app.paid_repair_plan_sla_pauses enable row level security;
alter table app.paid_repair_plan_sla_pauses force row level security;
alter table app.paid_repair_plan_command_records enable row level security;
alter table app.paid_repair_plan_command_records force row level security;

create policy paid_repair_plan_versions_current_sandbox on app.paid_repair_plan_versions
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy paid_repair_plan_decisions_current_sandbox on app.paid_repair_plan_decisions
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy paid_repair_plan_expirations_current_sandbox on app.paid_repair_plan_expirations
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy paid_repair_plan_sla_pauses_current_sandbox on app.paid_repair_plan_sla_pauses
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy paid_repair_plan_commands_current_sandbox on app.paid_repair_plan_command_records
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create function app.prevent_paid_repair_immutable_mutation()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  if not exists (select 1 from app.demo_sandboxes sandbox where sandbox.id = old.sandbox_id) then
    return old;
  end if;
  raise exception using errcode = 'P0001', message = 'WEILU_PAID_REPAIR_PLAN_IMMUTABLE';
end
$$;

create trigger paid_repair_plan_versions_immutable before update or delete on app.paid_repair_plan_versions
  for each row execute function app.prevent_paid_repair_immutable_mutation();
create trigger paid_repair_plan_decisions_immutable before update or delete on app.paid_repair_plan_decisions
  for each row execute function app.prevent_paid_repair_immutable_mutation();
create trigger paid_repair_plan_expirations_immutable before update or delete on app.paid_repair_plan_expirations
  for each row execute function app.prevent_paid_repair_immutable_mutation();
create trigger paid_repair_plan_commands_immutable before update or delete on app.paid_repair_plan_command_records
  for each row execute function app.prevent_paid_repair_immutable_mutation();

create function app.paid_repair_plan_state_json(
  p_sandbox_id uuid,
  p_request_id uuid,
  p_as_of timestamptz
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  with plans as (
    select plan.*,
      decision.id as customer_decision_id,
      decision.decision as customer_decision,
      decision.decided_by_snapshot,
      decision.decided_at,
      expiration.id as expiration_id,
      expiration.expired_at,
      expiration.detected_at,
      pause.id as pause_id,
      pause.status as pause_status,
      pause.starts_at as pause_starts_at,
      pause.ended_at as pause_ended_at,
      exists (
        select 1 from app.paid_repair_plan_versions newer
        where newer.sandbox_id = plan.sandbox_id
          and newer.request_id = plan.request_id
          and newer.version > plan.version
      ) as superseded
    from app.paid_repair_plan_versions plan
    left join app.paid_repair_plan_decisions decision
      on decision.sandbox_id = plan.sandbox_id and decision.plan_id = plan.id
    left join app.paid_repair_plan_expirations expiration
      on expiration.sandbox_id = plan.sandbox_id and expiration.plan_id = plan.id
    left join app.paid_repair_plan_sla_pauses link
      on link.sandbox_id = plan.sandbox_id and link.plan_id = plan.id
    left join app.service_sla_pauses pause
      on pause.sandbox_id = link.sandbox_id and pause.id = link.pause_id
    where plan.sandbox_id = p_sandbox_id and plan.request_id = p_request_id
  ), warranty as (
    select app.service_request_warranty_classification_state_json(p_sandbox_id, p_request_id) as state
  ), dispute_state as (
    select
      exists (select 1 from app.service_request_warranty_disputes dispute
        where dispute.sandbox_id = p_sandbox_id and dispute.request_id = p_request_id) as disputed,
      exists (select 1 from app.service_request_warranty_reviews review
        where review.sandbox_id = p_sandbox_id and review.request_id = p_request_id) as reviewed,
      exists (
        select 1 from app.service_request_warranty_disputes dispute
        where dispute.sandbox_id = p_sandbox_id and dispute.request_id = p_request_id
          and not exists (
            select 1 from app.service_request_warranty_reviews review
            where review.sandbox_id = dispute.sandbox_id and review.dispute_id = dispute.id
          )
      ) as pending_review
  )
  select jsonb_build_object(
    'versions', coalesce((select jsonb_agg(jsonb_build_object(
      'id', plan.id,
      'requestId', plan.request_id,
      'version', plan.version,
      'stateVersion', plan.state_version,
      'originalDecisionId', plan.original_decision_id,
      'originalDecisionVersion', plan.original_decision_version,
      'diagnosisId', plan.diagnosis_id,
      'diagnosisVersion', plan.diagnosis_version,
      'repairScope', plan.repair_scope,
      'parts', plan.parts,
      'serviceLaborMinutes', plan.service_labor_minutes,
      'quotedPrice', jsonb_build_object('currency', 'CNY', 'amountFen', plan.quoted_price_cny_fen),
      'publishedBy', plan.published_by_snapshot,
      'publishedAt', plan.published_at,
      'expiresAt', plan.expires_at,
      'status', case
        when plan.superseded then 'superseded'
        when (warranty.state ->> 'effectiveClassification') <> 'customer_paid' then 'warranty_review_changed_responsibility'
        when dispute_state.pending_review then 'warranty_review_pending'
        when plan.customer_decision = 'authorize' then 'authorized'
        when plan.customer_decision = 'decline' then 'declined'
        when plan.expiration_id is not null or p_as_of >= plan.expires_at then 'expired'
        else 'awaiting_customer_decision'
      end,
      'decision', case when plan.customer_decision_id is null then null else jsonb_build_object(
        'id', plan.customer_decision_id,
        'decision', plan.customer_decision,
        'decidedBy', plan.decided_by_snapshot,
        'decidedAt', plan.decided_at,
        'immutable', true
      ) end,
      'expiration', case when plan.expiration_id is null then null else jsonb_build_object(
        'id', plan.expiration_id,
        'expiredAt', plan.expired_at,
        'detectedAt', plan.detected_at,
        'immutable', true
      ) end,
      'slaPause', case when plan.pause_id is null then null else jsonb_build_object(
        'id', plan.pause_id,
        'status', plan.pause_status,
        'startsAt', plan.pause_starts_at,
        'endedAt', plan.pause_ended_at,
        'reasonCode', 'awaiting_paid_repair_decision'
      ) end,
      'immutable', true
    ) order by plan.version) from plans plan), '[]'::jsonb),
    'currentPlan', (select jsonb_build_object(
      'id', plan.id,
      'requestId', plan.request_id,
      'version', plan.version,
      'stateVersion', plan.state_version,
      'originalDecisionId', plan.original_decision_id,
      'originalDecisionVersion', plan.original_decision_version,
      'diagnosisId', plan.diagnosis_id,
      'diagnosisVersion', plan.diagnosis_version,
      'repairScope', plan.repair_scope,
      'parts', plan.parts,
      'serviceLaborMinutes', plan.service_labor_minutes,
      'quotedPrice', jsonb_build_object('currency', 'CNY', 'amountFen', plan.quoted_price_cny_fen),
      'publishedBy', plan.published_by_snapshot,
      'publishedAt', plan.published_at,
      'expiresAt', plan.expires_at,
      'status', case
        when (warranty.state ->> 'effectiveClassification') <> 'customer_paid' then 'warranty_review_changed_responsibility'
        when dispute_state.pending_review then 'warranty_review_pending'
        when plan.customer_decision = 'authorize' then 'authorized'
        when plan.customer_decision = 'decline' then 'declined'
        when plan.expiration_id is not null or p_as_of >= plan.expires_at then 'expired'
        else 'awaiting_customer_decision'
      end,
      'decision', case when plan.customer_decision_id is null then null else jsonb_build_object(
        'id', plan.customer_decision_id, 'decision', plan.customer_decision,
        'decidedBy', plan.decided_by_snapshot, 'decidedAt', plan.decided_at, 'immutable', true
      ) end,
      'expiration', case when plan.expiration_id is null then null else jsonb_build_object(
        'id', plan.expiration_id, 'expiredAt', plan.expired_at,
        'detectedAt', plan.detected_at, 'immutable', true
      ) end,
      'slaPause', case when plan.pause_id is null then null else jsonb_build_object(
        'id', plan.pause_id, 'status', plan.pause_status,
        'startsAt', plan.pause_starts_at, 'endedAt', plan.pause_ended_at,
        'reasonCode', 'awaiting_paid_repair_decision'
      ) end,
      'immutable', true
    ) from plans plan cross join warranty cross join dispute_state
      order by plan.version desc limit 1),
    'currentFeeResponsibility', warranty.state ->> 'effectiveClassification',
    'authorizationAllowed', coalesce((select
      not plan.superseded
      and plan.customer_decision_id is null
      and plan.expiration_id is null
      and p_as_of < plan.expires_at
      and warranty.state ->> 'effectiveClassification' = 'customer_paid'
      and not dispute_state.pending_review
      from plans plan cross join warranty cross join dispute_state
      order by plan.version desc limit 1), false)
  )
  from warranty cross join dispute_state
$$;

alter function app.service_request_detail_json(uuid, uuid)
  rename to service_request_detail_json_v30;

create function app.service_request_detail_json(p_sandbox_id uuid, p_request_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  with base as (
    select app.service_request_detail_json_v30(p_sandbox_id, p_request_id) as payload
  ), paid as (
    select app.paid_repair_plan_state_json(p_sandbox_id, p_request_id, clock_timestamp()) as state
  )
  select base.payload || jsonb_build_object(
    'sla', app.service_request_sla_json(p_sandbox_id, p_request_id, clock_timestamp()),
    'paidRepair', paid.state,
    'fulfillmentResult', case
      when paid.state #>> '{currentPlan,decision,decision}' = 'decline'
        or paid.state #>> '{currentPlan,expiration,id}' is not null
        or (
          paid.state #>> '{currentPlan,decision,id}' is null
          and clock_timestamp() >= (paid.state #>> '{currentPlan,expiresAt}')::timestamptz
        ) then jsonb_build_object(
        'type', 'customer_unauthorized_repair',
        'final', true,
        'reason', case when paid.state #>> '{currentPlan,decision,decision}' = 'decline'
          then 'declined' else 'expired' end,
        'planId', paid.state #>> '{currentPlan,id}',
        'planVersion', (paid.state #>> '{currentPlan,version}')::integer,
        'recordedAt', coalesce(
          paid.state #>> '{currentPlan,decision,decidedAt}',
          paid.state #>> '{currentPlan,expiration,expiredAt}',
          paid.state #>> '{currentPlan,expiresAt}'
        ),
        'deviceRestored', false
      ) else base.payload -> 'fulfillmentResult' end
  )
  from base cross join paid
$$;

create function app.publish_paid_repair_plan(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_request_id uuid,
  p_original_decision_id uuid,
  p_expected_original_decision_version integer,
  p_repair_scope text,
  p_parts jsonb,
  p_service_labor_minutes integer,
  p_quoted_price_cny_fen integer,
  p_now timestamptz
)
returns table (result_snapshot jsonb, replayed boolean, completed_at timestamptz, error_code text)
language plpgsql
security definer
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_existing app.paid_repair_plan_command_records%rowtype;
  v_decision app.service_request_warranty_decisions%rowtype;
  v_diagnosis app.service_visit_diagnosis_records%rowtype;
  v_cycle app.service_sla_cycles%rowtype;
  v_plan app.paid_repair_plan_versions%rowtype;
  v_pause app.service_sla_pauses%rowtype;
  v_payload jsonb;
  v_result jsonb;
  v_version integer;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  select identity.* into v_identity
  from app.sandbox_sessions session
  join app.sandbox_role_presets identity on identity.sandbox_id = session.sandbox_id
    and identity.identity_key = session.current_identity_key
  where session.sandbox_id = p_sandbox_id and session.token_hash = p_session_token_hash
    and session.identity_revision = p_identity_revision and session.expires_at > p_now;
  if not found then return query select null::jsonb, false, p_now, 'WEILU_SANDBOX_SESSION_INVALID'::text; return; end if;
  if v_identity.identity_key <> 'supervisor' then
    if not exists (
      select 1 from app.service_requests request
      where request.sandbox_id = p_sandbox_id and request.id = p_request_id
        and (
          v_identity.identity_key not in ('customer_admin', 'customer_operator')
          or exists (
            select 1 from app.customer_portal_memberships membership
            join app.customer_portal_users portal_user
              on portal_user.sandbox_id = membership.sandbox_id
              and portal_user.id = membership.portal_user_id
            where membership.sandbox_id = request.sandbox_id
              and membership.customer_key = request.customer_key
              and membership.status = 'active'
              and portal_user.identity_key = v_identity.identity_key
          )
        )
    ) then
      return query select null::jsonb, false, p_now, 'WEILU_SERVICE_REQUEST_NOT_FOUND'::text; return;
    end if;
    insert into app.service_request_audit_events (
      sandbox_id, request_id, identity_key, role_snapshot, action_key, outcome,
      after_snapshot, correlation_number, occurred_at
    )
    select p_sandbox_id, request.id, v_identity.identity_key, v_identity.role_key,
      'paid-repair-plan-publish', 'denied', jsonb_build_object(
        'originalDecisionId', p_original_decision_id,
        'reason', 'identity-not-supervisor'
      ), 'RPD-' || upper(substr(replace(p_idempotency_key::text, '-', ''), 1, 12)), p_now
    from app.service_requests request
    where request.sandbox_id = p_sandbox_id and request.id = p_request_id
    on conflict (sandbox_id, correlation_number) do nothing;
    return query select null::jsonb, false, p_now, 'WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN'::text; return;
  end if;
  if p_expected_original_decision_version < 1
    or length(btrim(p_repair_scope)) not between 8 and 1200
    or jsonb_typeof(p_parts) <> 'array' or jsonb_array_length(p_parts) < 1
    or p_service_labor_minutes < 1 or p_quoted_price_cny_fen < 1
    or exists (select 1 from jsonb_array_elements(p_parts) part where
      jsonb_typeof(part) <> 'object'
      or length(btrim(coalesce(part ->> 'sku', ''))) < 1
      or length(btrim(coalesce(part ->> 'name', ''))) < 1
      or coalesce((part ->> 'quantity') ~ '^[1-9][0-9]*$', false) is false
      or coalesce((part ->> 'unitPriceCnyFen') ~ '^[1-9][0-9]*$', false) is false)
  then return query select null::jsonb, false, p_now, 'WEILU_SERVICE_REQUEST_INPUT_INVALID'::text; return; end if;
  v_payload := jsonb_build_object(
    'requestId', p_request_id, 'originalDecisionId', p_original_decision_id,
    'expectedOriginalDecisionVersion', p_expected_original_decision_version,
    'repairScope', btrim(p_repair_scope), 'parts', p_parts,
    'serviceLaborMinutes', p_service_labor_minutes,
    'quotedPriceCnyFen', p_quoted_price_cny_fen
  );
  perform pg_advisory_xact_lock(hashtextextended(p_sandbox_id::text || ':paid-repair:' || p_request_id::text, 0));
  select command.* into v_existing from app.paid_repair_plan_command_records command
    where command.sandbox_id = p_sandbox_id and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.identity_key <> v_identity.identity_key
      or v_existing.command_key <> 'publish-paid-repair-plan'
      or v_existing.payload_snapshot <> v_payload then
      return query select null::jsonb, false, p_now, 'WEILU_SERVICE_REQUEST_IDEMPOTENCY_MISMATCH'::text; return;
    end if;
    return query select v_existing.result_snapshot, true, v_existing.completed_at, null::text; return;
  end if;
  select decision.* into v_decision from app.service_request_warranty_decisions decision
    where decision.sandbox_id = p_sandbox_id and decision.request_id = p_request_id
      and decision.id = p_original_decision_id for update;
  if not found then return query select null::jsonb, false, p_now, 'WEILU_SERVICE_REQUEST_NOT_FOUND'::text; return; end if;
  if v_decision.state_version <> p_expected_original_decision_version then
    return query select null::jsonb, false, p_now, 'WEILU_SERVICE_REQUEST_VERSION_MISMATCH'::text; return;
  end if;
  if v_decision.classification <> 'customer_paid'
    or app.service_request_warranty_classification_state_json(p_sandbox_id, p_request_id) ->> 'effectiveClassification' <> 'customer_paid'
    or exists (
      select 1 from app.service_request_warranty_disputes dispute
      where dispute.sandbox_id = p_sandbox_id and dispute.request_id = p_request_id
        and not exists (
          select 1 from app.service_request_warranty_reviews review
          where review.sandbox_id = dispute.sandbox_id and review.dispute_id = dispute.id
        )
    ) then
    return query select null::jsonb, false, p_now, 'WEILU_SERVICE_REQUEST_FULFILLMENT_PATH_INVALID'::text; return;
  end if;
  select diagnosis.* into strict v_diagnosis from app.service_visit_diagnosis_records diagnosis
    where diagnosis.sandbox_id = p_sandbox_id and diagnosis.id = v_decision.diagnosis_id;
  select coalesce(max(plan.version), 0) + 1 into v_version
    from app.paid_repair_plan_versions plan where plan.sandbox_id = p_sandbox_id and plan.request_id = p_request_id;
  -- A newer version closes only an earlier paid-repair waiting interval.  Other
  -- customer/provider pause reasons remain independent and are never rewritten.
  update app.service_sla_pauses pause set status = 'ended', state_version = pause.state_version + 1,
    ended_by_identity_key = v_identity.identity_key,
    ended_by_snapshot = jsonb_build_object('identityKey', v_identity.identity_key, 'displayName', v_identity.display_name, 'role', v_identity.role_key),
    ended_at = p_now
  from app.paid_repair_plan_sla_pauses link
  where link.sandbox_id = p_sandbox_id and pause.sandbox_id = link.sandbox_id and pause.id = link.pause_id
    and pause.request_id = p_request_id and pause.status = 'approved';
  insert into app.paid_repair_plan_versions (
    sandbox_id, request_id, version, original_decision_id, original_decision_version,
    diagnosis_id, diagnosis_version, repair_scope, parts, service_labor_minutes,
    quoted_price_cny_fen, published_by_identity_key, published_by_snapshot,
    published_at, expires_at
  ) values (
    p_sandbox_id, p_request_id, v_version, v_decision.id, v_decision.state_version,
    v_diagnosis.id, v_diagnosis.state_version, btrim(p_repair_scope), p_parts,
    p_service_labor_minutes, p_quoted_price_cny_fen, v_identity.identity_key,
    jsonb_build_object('identityKey', v_identity.identity_key, 'displayName', v_identity.display_name, 'role', v_identity.role_key),
    p_now, p_now + interval '72 hours'
  ) returning * into v_plan;
  select cycle.* into v_cycle from app.service_sla_cycles cycle
    where cycle.sandbox_id = p_sandbox_id and cycle.request_id = p_request_id
    order by cycle.cycle_number desc limit 1 for update;
  if found and v_cycle.restoration_target_minutes is not null and v_cycle.restoration_stopped_at is null
    and not exists (select 1 from app.service_sla_pauses pause where pause.sandbox_id = p_sandbox_id
      and pause.cycle_id = v_cycle.id and pause.status in ('pending', 'approved')) then
    insert into app.service_sla_pauses (
      sandbox_id, cycle_id, request_id, cycle_number, status, reason_code, evidence,
      requested_by_identity_key, requested_by_snapshot, requested_at, starts_at,
      reviewed_by_identity_key, reviewed_by_snapshot, reviewed_at
    ) values (
      p_sandbox_id, v_cycle.id, p_request_id, v_cycle.cycle_number, 'approved',
      'awaiting_paid_repair_decision', '付费维修方案 V' || v_plan.version || ' 已发布，等待客户管理员授权或拒绝。',
      v_identity.identity_key, v_plan.published_by_snapshot, p_now, p_now,
      v_identity.identity_key, v_plan.published_by_snapshot, p_now
    ) returning * into v_pause;
    insert into app.paid_repair_plan_sla_pauses (sandbox_id, plan_id, pause_id)
      values (p_sandbox_id, v_plan.id, v_pause.id);
  end if;
  insert into app.service_request_timeline_events (sandbox_id, request_id, event_key, summary, customer_visible, actor_key, occurred_at)
    values (p_sandbox_id, p_request_id, 'paid-repair-plan-published',
      '不可变付费维修方案 V' || v_plan.version || ' 已发布，人民币报价在 72 小时内等待客户决定。', true, v_identity.identity_key, p_now);
  insert into app.service_request_audit_events (sandbox_id, request_id, identity_key, role_snapshot, action_key, outcome, after_snapshot, correlation_number, occurred_at)
    values (p_sandbox_id, p_request_id, v_identity.identity_key, v_identity.role_key, 'paid-repair-plan-publish', 'allowed',
      jsonb_build_object('planId', v_plan.id, 'version', v_plan.version, 'expiresAt', v_plan.expires_at, 'quotedPriceCnyFen', v_plan.quoted_price_cny_fen, 'immutable', true),
      'RPR-' || upper(substr(replace(p_idempotency_key::text, '-', ''), 1, 12)), p_now);
  v_result := app.service_request_detail_json(p_sandbox_id, p_request_id)
    || jsonb_build_object('paidRepairPlan', app.paid_repair_plan_state_json(p_sandbox_id, p_request_id, p_now) -> 'currentPlan');
  insert into app.paid_repair_plan_command_records (sandbox_id, idempotency_key, identity_key, command_key, request_id, plan_id, payload_snapshot, result_snapshot, completed_at)
    values (p_sandbox_id, p_idempotency_key, v_identity.identity_key, 'publish-paid-repair-plan', p_request_id, v_plan.id, v_payload, v_result, p_now);
  return query select v_result, false, p_now, null::text;
end
$$;

create function app.decide_paid_repair_plan(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_request_id uuid,
  p_plan_id uuid,
  p_expected_plan_version integer,
  p_decision text,
  p_now timestamptz
)
returns table (result_snapshot jsonb, replayed boolean, completed_at timestamptz, error_code text)
language plpgsql
security definer
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_membership app.customer_portal_memberships%rowtype;
  v_existing app.paid_repair_plan_command_records%rowtype;
  v_plan app.paid_repair_plan_versions%rowtype;
  v_customer_decision app.paid_repair_plan_decisions%rowtype;
  v_payload jsonb;
  v_result jsonb;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  select identity.* into v_identity from app.sandbox_sessions session
  join app.sandbox_role_presets identity on identity.sandbox_id = session.sandbox_id and identity.identity_key = session.current_identity_key
  where session.sandbox_id = p_sandbox_id and session.token_hash = p_session_token_hash
    and session.identity_revision = p_identity_revision and session.expires_at > p_now;
  if not found then return query select null::jsonb, false, p_now, 'WEILU_SANDBOX_SESSION_INVALID'::text; return; end if;
  if v_identity.identity_key <> 'customer_admin' then
    if not exists (
      select 1 from app.service_requests request
      join app.customer_portal_memberships membership
        on membership.sandbox_id = request.sandbox_id
        and membership.customer_key = request.customer_key
        and membership.status = 'active'
      join app.customer_portal_users portal_user
        on portal_user.sandbox_id = membership.sandbox_id
        and portal_user.id = membership.portal_user_id
        and portal_user.identity_key = v_identity.identity_key
      where request.sandbox_id = p_sandbox_id and request.id = p_request_id
    ) then
      return query select null::jsonb, false, p_now, 'WEILU_SERVICE_REQUEST_NOT_FOUND'::text; return;
    end if;
    insert into app.service_request_audit_events (
      sandbox_id, request_id, identity_key, role_snapshot, action_key, outcome,
      after_snapshot, correlation_number, occurred_at
    )
    select p_sandbox_id, request.id, v_identity.identity_key, v_identity.role_key,
      case when p_decision in ('authorize', 'decline')
        then 'paid-repair-plan-' || p_decision else 'paid-repair-plan-decision' end,
      'denied', jsonb_build_object(
        'planId', p_plan_id,
        'expectedPlanVersion', p_expected_plan_version,
        'reason', 'customer-admin-required'
      ), 'CDD-' || upper(substr(replace(p_idempotency_key::text, '-', ''), 1, 12)), p_now
    from app.service_requests request
    join app.customer_portal_memberships membership
      on membership.sandbox_id = request.sandbox_id
      and membership.customer_key = request.customer_key
      and membership.status = 'active'
    join app.customer_portal_users portal_user
      on portal_user.sandbox_id = membership.sandbox_id
      and portal_user.id = membership.portal_user_id
      and portal_user.identity_key = v_identity.identity_key
    where request.sandbox_id = p_sandbox_id and request.id = p_request_id
    on conflict (sandbox_id, correlation_number) do nothing;
    return query select null::jsonb, false, p_now, 'WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN'::text; return;
  end if;
  if p_expected_plan_version < 1 or p_decision not in ('authorize', 'decline') then
    return query select null::jsonb, false, p_now, 'WEILU_SERVICE_REQUEST_INPUT_INVALID'::text; return;
  end if;
  select membership.* into v_membership from app.customer_portal_memberships membership
  join app.customer_portal_users portal_user on portal_user.sandbox_id = membership.sandbox_id and portal_user.id = membership.portal_user_id
  where membership.sandbox_id = p_sandbox_id and membership.membership_role = 'customer_admin'
    and membership.status = 'active' and portal_user.identity_key = v_identity.identity_key;
  if not found then return query select null::jsonb, false, p_now, 'WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN'::text; return; end if;
  v_payload := jsonb_build_object('requestId', p_request_id, 'planId', p_plan_id,
    'expectedPlanVersion', p_expected_plan_version, 'decision', p_decision);
  perform pg_advisory_xact_lock(hashtextextended(p_sandbox_id::text || ':paid-repair:' || p_request_id::text, 0));
  select command.* into v_existing from app.paid_repair_plan_command_records command
    where command.sandbox_id = p_sandbox_id and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.identity_key <> v_identity.identity_key
      or v_existing.command_key <> 'decide-paid-repair-plan'
      or v_existing.payload_snapshot <> v_payload then
      return query select null::jsonb, false, p_now, 'WEILU_SERVICE_REQUEST_IDEMPOTENCY_MISMATCH'::text; return;
    end if;
    return query select v_existing.result_snapshot, true, v_existing.completed_at, null::text; return;
  end if;
  select plan.* into v_plan from app.paid_repair_plan_versions plan
    join app.service_requests request on request.sandbox_id = plan.sandbox_id and request.id = plan.request_id
    where plan.sandbox_id = p_sandbox_id and plan.id = p_plan_id and plan.request_id = p_request_id
      and request.customer_key = v_membership.customer_key for update of plan;
  if not found then return query select null::jsonb, false, p_now, 'WEILU_SERVICE_REQUEST_NOT_FOUND'::text; return; end if;
  if v_plan.version <> p_expected_plan_version
    or exists (select 1 from app.paid_repair_plan_versions newer
      where newer.sandbox_id = p_sandbox_id and newer.request_id = p_request_id
        and newer.version > v_plan.version) then
    return query select null::jsonb, false, p_now, 'WEILU_SERVICE_REQUEST_VERSION_MISMATCH'::text; return;
  end if;
  if p_now >= v_plan.expires_at
    or exists (select 1 from app.paid_repair_plan_decisions decision where decision.sandbox_id = p_sandbox_id and decision.plan_id = v_plan.id)
    or exists (select 1 from app.paid_repair_plan_expirations expiration where expiration.sandbox_id = p_sandbox_id and expiration.plan_id = v_plan.id)
    or exists (
      select 1 from app.service_request_warranty_disputes dispute
      where dispute.sandbox_id = p_sandbox_id and dispute.request_id = p_request_id
        and not exists (
          select 1 from app.service_request_warranty_reviews review
          where review.sandbox_id = dispute.sandbox_id and review.dispute_id = dispute.id
        )
    )
    or app.service_request_warranty_classification_state_json(p_sandbox_id, p_request_id) ->> 'effectiveClassification' <> 'customer_paid' then
    return query select null::jsonb, false, p_now, 'WEILU_SERVICE_REQUEST_FULFILLMENT_PATH_INVALID'::text; return;
  end if;
  insert into app.paid_repair_plan_decisions (sandbox_id, request_id, plan_id, plan_version, decision, decided_by_identity_key, decided_by_snapshot, decided_at)
    values (p_sandbox_id, p_request_id, v_plan.id, v_plan.version, p_decision, v_identity.identity_key,
      jsonb_build_object('identityKey', v_identity.identity_key, 'displayName', v_identity.display_name, 'role', v_identity.role_key), p_now)
    returning * into v_customer_decision;
  update app.service_sla_pauses pause set status = 'ended', state_version = pause.state_version + 1,
    ended_by_identity_key = v_identity.identity_key,
    ended_by_snapshot = v_customer_decision.decided_by_snapshot, ended_at = p_now
  from app.paid_repair_plan_sla_pauses link where link.sandbox_id = p_sandbox_id
    and link.plan_id = v_plan.id and pause.sandbox_id = link.sandbox_id and pause.id = link.pause_id and pause.status = 'approved';
  insert into app.service_request_timeline_events (sandbox_id, request_id, event_key, summary, customer_visible, actor_key, occurred_at)
    values (p_sandbox_id, p_request_id, case when p_decision = 'authorize' then 'paid-repair-authorized' else 'paid-repair-declined' end,
      case when p_decision = 'authorize' then '客户管理员已授权确切付费维修方案；恢复 SLA 继续，允许进入维修。'
        else '客户管理员已拒绝付费维修；形成客户未授权维修结果，设备没有恢复。' end,
      true, v_identity.identity_key, p_now);
  insert into app.service_request_audit_events (sandbox_id, request_id, identity_key, role_snapshot, action_key, outcome, after_snapshot, correlation_number, occurred_at)
    values (p_sandbox_id, p_request_id, v_identity.identity_key, v_identity.role_key, 'paid-repair-plan-' || p_decision, 'allowed',
      jsonb_build_object('planId', v_plan.id, 'planVersion', v_plan.version, 'decision', p_decision, 'deviceRestored', false),
      'CUS-' || upper(substr(replace(p_idempotency_key::text, '-', ''), 1, 12)), p_now);
  v_result := app.service_request_detail_json(p_sandbox_id, p_request_id)
    || jsonb_build_object('paidRepairPlan', app.paid_repair_plan_state_json(p_sandbox_id, p_request_id, p_now) -> 'currentPlan');
  insert into app.paid_repair_plan_command_records (sandbox_id, idempotency_key, identity_key, command_key, request_id, plan_id, payload_snapshot, result_snapshot, completed_at)
    values (p_sandbox_id, p_idempotency_key, v_identity.identity_key, 'decide-paid-repair-plan', p_request_id, v_plan.id, v_payload, v_result, p_now);
  return query select v_result, false, p_now, null::text;
end
$$;

create function app.advance_due_paid_repair_plans(p_as_of timestamptz, p_limit integer)
returns integer
language plpgsql
security definer
set search_path = app, pg_temp
set row_security = off
as $$
declare
  v_plan app.paid_repair_plan_versions%rowtype;
  v_expired integer := 0;
begin
  if p_limit < 1 or p_limit > 10000 then
    raise exception using errcode = '22023', message = '付费维修方案过期任务批次上限无效';
  end if;
  for v_plan in
    select plan.* from app.paid_repair_plan_versions plan
    where plan.expires_at <= p_as_of
      and not exists (select 1 from app.paid_repair_plan_decisions decision where decision.sandbox_id = plan.sandbox_id and decision.plan_id = plan.id)
      and not exists (select 1 from app.paid_repair_plan_expirations expiration where expiration.sandbox_id = plan.sandbox_id and expiration.plan_id = plan.id)
      and not exists (select 1 from app.paid_repair_plan_versions newer where newer.sandbox_id = plan.sandbox_id and newer.request_id = plan.request_id and newer.version > plan.version)
    order by plan.expires_at, plan.id
    limit p_limit
    for update skip locked
  loop
    -- The row lock can wait behind a customer decision.  Re-read every mutually
    -- exclusive fact after acquiring it so the cleanup snapshot cannot create
    -- an expiration beside a decision or a newer commercial version.
    if exists (select 1 from app.paid_repair_plan_decisions decision
        where decision.sandbox_id = v_plan.sandbox_id and decision.plan_id = v_plan.id)
      or exists (select 1 from app.paid_repair_plan_expirations expiration
        where expiration.sandbox_id = v_plan.sandbox_id and expiration.plan_id = v_plan.id)
      or exists (select 1 from app.paid_repair_plan_versions newer
        where newer.sandbox_id = v_plan.sandbox_id and newer.request_id = v_plan.request_id
          and newer.version > v_plan.version) then
      continue;
    end if;
    insert into app.paid_repair_plan_expirations (sandbox_id, request_id, plan_id, plan_version, expired_at, detected_at)
      values (v_plan.sandbox_id, v_plan.request_id, v_plan.id, v_plan.version, v_plan.expires_at, p_as_of)
      on conflict (sandbox_id, plan_id) do nothing;
    if found then
      update app.service_sla_pauses pause set status = 'ended', state_version = pause.state_version + 1,
        ended_by_identity_key = v_plan.published_by_identity_key,
        ended_by_snapshot = v_plan.published_by_snapshot, ended_at = v_plan.expires_at
      from app.paid_repair_plan_sla_pauses link where link.sandbox_id = v_plan.sandbox_id
        and link.plan_id = v_plan.id and pause.sandbox_id = link.sandbox_id and pause.id = link.pause_id and pause.status = 'approved';
      insert into app.service_request_timeline_events (sandbox_id, request_id, event_key, summary, customer_visible, actor_key, occurred_at)
        values (v_plan.sandbox_id, v_plan.request_id, 'paid-repair-plan-expired',
          '付费维修方案 V' || v_plan.version || ' 已满 72 小时；形成客户未授权维修结果，设备没有恢复。',
          true, null, v_plan.expires_at);
      insert into app.service_request_audit_events (
        sandbox_id, request_id, identity_key, role_snapshot, action_key, outcome,
        after_snapshot, correlation_number, occurred_at
      ) values (
        v_plan.sandbox_id, v_plan.request_id, null, '后台任务',
        'paid-repair-plan-expire', 'allowed', jsonb_build_object(
          'planId', v_plan.id,
          'planVersion', v_plan.version,
          'expiresAt', v_plan.expires_at,
          'detectedAt', p_as_of,
          'deviceRestored', false
        ), 'RPE-' || upper(substr(replace(v_plan.id::text, '-', ''), 1, 12)), p_as_of
      );
      v_expired := v_expired + 1;
    end if;
  end loop;
  return v_expired;
end
$$;

-- Once a customer disputes the customer-paid finding, review waiting must not
-- consume the paid-plan pause.  The append-only dispute trigger ends only the
-- pause linked to the exact commercial version and leaves the plan untouched.
create function app.end_paid_repair_pause_on_warranty_dispute()
returns trigger
language plpgsql
security definer
set search_path = app, pg_temp
as $$
begin
  update app.service_sla_pauses pause set status = 'ended', state_version = pause.state_version + 1,
    ended_by_identity_key = new.raised_by_identity_key,
    ended_by_snapshot = new.raised_by_snapshot, ended_at = new.raised_at
  from app.paid_repair_plan_sla_pauses link
  join app.paid_repair_plan_versions plan on plan.sandbox_id = link.sandbox_id and plan.id = link.plan_id
  where plan.sandbox_id = new.sandbox_id and plan.request_id = new.request_id
    and pause.sandbox_id = link.sandbox_id and pause.id = link.pause_id and pause.status = 'approved';
  return new;
end
$$;

create trigger paid_repair_pause_ends_on_warranty_dispute
  after insert on app.service_request_warranty_disputes
  for each row execute function app.end_paid_repair_pause_on_warranty_dispute();

revoke all on app.paid_repair_plan_versions, app.paid_repair_plan_decisions,
  app.paid_repair_plan_expirations, app.paid_repair_plan_sla_pauses,
  app.paid_repair_plan_command_records from public;
grant select on app.paid_repair_plan_versions, app.paid_repair_plan_decisions,
  app.paid_repair_plan_expirations, app.paid_repair_plan_sla_pauses,
  app.paid_repair_plan_command_records to weilu_app;

revoke all on function app.prevent_paid_repair_immutable_mutation() from public;
revoke all on function app.paid_repair_plan_state_json(uuid, uuid, timestamptz) from public;
revoke all on function app.service_request_detail_json(uuid, uuid) from public;
revoke all on function app.publish_paid_repair_plan(uuid, text, integer, uuid, uuid, uuid, integer, text, jsonb, integer, integer, timestamptz) from public;
revoke all on function app.decide_paid_repair_plan(uuid, text, integer, uuid, uuid, uuid, integer, text, timestamptz) from public;
revoke all on function app.advance_due_paid_repair_plans(timestamptz, integer) from public;
revoke all on function app.end_paid_repair_pause_on_warranty_dispute() from public;

grant execute on function app.paid_repair_plan_state_json(uuid, uuid, timestamptz) to weilu_app;
grant execute on function app.service_request_detail_json(uuid, uuid) to weilu_app;
grant execute on function app.publish_paid_repair_plan(uuid, text, integer, uuid, uuid, uuid, integer, text, jsonb, integer, integer, timestamptz) to weilu_app;
grant execute on function app.decide_paid_repair_plan(uuid, text, integer, uuid, uuid, uuid, integer, text, timestamptz) to weilu_app;
grant execute on function app.advance_due_paid_repair_plans(timestamptz, integer) to weilu_cleanup;
