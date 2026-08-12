-- Ticket 22: diagnosis, warranty classification and an independent review are
-- separate append-only facts.  None of these records closes a work order,
-- restores a device, or rewrites a customer symptom/evidence record.

create table app.service_visit_diagnosis_records (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  request_id uuid not null,
  work_order_id uuid not null,
  service_visit_id uuid not null,
  version integer not null default 1 check (version > 0),
  state_version integer not null default 1 check (state_version > 0),
  customer_symptoms jsonb not null check (jsonb_typeof(customer_symptoms) = 'array'),
  conclusion text not null check (conclusion in ('confirmed_fault', 'not_reproduced')),
  diagnosis_summary text not null check (length(btrim(diagnosis_summary)) between 8 and 1200),
  fault_cause text check (fault_cause in (
    'manufacturing_defect', 'installation_defect', 'external_cause',
    'improper_use', 'normal_wear'
  )),
  inspection_steps jsonb not null check (inspection_steps = jsonb_build_object(
    'safetyIsolation', true,
    'protectiveEarth', true,
    'insulationResistance', true,
    'chargingFunction', true
  )),
  evidence text not null check (length(btrim(evidence)) between 8 and 1200),
  customer_visibility text not null check (
    customer_visibility in ('customer_visible', 'internal')
  ),
  recorded_by_identity_key text not null,
  recorded_by_snapshot jsonb not null,
  recorded_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_visit_diagnosis_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint service_visit_diagnosis_work_order_fk
    foreign key (sandbox_id, work_order_id)
    references app.service_work_orders (sandbox_id, id) on delete cascade,
  constraint service_visit_diagnosis_visit_fk
    foreign key (sandbox_id, service_visit_id)
    references app.service_visits (sandbox_id, id) on delete cascade,
  constraint service_visit_diagnosis_engineer_fk
    foreign key (sandbox_id, recorded_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint service_visit_diagnosis_one_per_visit
    unique (sandbox_id, service_visit_id),
  constraint service_visit_diagnosis_request_version
    unique (sandbox_id, request_id, version),
  constraint service_visit_diagnosis_conclusion_shape check (
    (conclusion = 'confirmed_fault' and fault_cause is not null)
    or (conclusion = 'not_reproduced' and fault_cause is null)
  )
);

create table app.service_request_warranty_decisions (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  request_id uuid not null,
  diagnosis_id uuid not null,
  diagnosis_version integer not null check (diagnosis_version > 0),
  entitlement_snapshot_id uuid not null,
  state_version integer not null default 1 check (state_version > 0),
  classification text not null check (classification in (
    'device_warranty', 'installation_warranty', 'customer_paid'
  )),
  rationale text not null check (length(btrim(rationale)) between 8 and 1200),
  decided_by_identity_key text not null,
  decided_by_snapshot jsonb not null,
  decided_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_request_warranty_decisions_request_unique
    unique (sandbox_id, request_id),
  constraint service_request_warranty_decisions_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint service_request_warranty_decisions_diagnosis_fk
    foreign key (sandbox_id, diagnosis_id)
    references app.service_visit_diagnosis_records (sandbox_id, id),
  constraint service_request_warranty_decisions_snapshot_fk
    foreign key (sandbox_id, entitlement_snapshot_id)
    references app.service_entitlement_snapshots (sandbox_id, id),
  constraint service_request_warranty_decisions_supervisor_fk
    foreign key (sandbox_id, decided_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
);

create table app.service_request_warranty_disputes (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  request_id uuid not null,
  original_decision_id uuid not null,
  original_decision_version integer not null check (original_decision_version > 0),
  state_version integer not null default 1 check (state_version > 0),
  reason text not null check (length(btrim(reason)) between 8 and 1200),
  evidence text not null check (length(btrim(evidence)) between 8 and 1200),
  raised_by_identity_key text not null,
  raised_by_snapshot jsonb not null,
  raised_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_request_warranty_disputes_original_unique
    unique (sandbox_id, original_decision_id),
  constraint service_request_warranty_disputes_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint service_request_warranty_disputes_decision_fk
    foreign key (sandbox_id, original_decision_id)
    references app.service_request_warranty_decisions (sandbox_id, id),
  constraint service_request_warranty_disputes_customer_admin_fk
    foreign key (sandbox_id, raised_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
);

create table app.service_request_warranty_reviews (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  request_id uuid not null,
  original_decision_id uuid not null,
  original_decision_version integer not null check (original_decision_version > 0),
  dispute_id uuid not null,
  dispute_version integer not null check (dispute_version > 0),
  classification text not null check (classification in (
    'device_warranty', 'installation_warranty', 'customer_paid'
  )),
  rationale text not null check (length(btrim(rationale)) between 8 and 1200),
  reviewed_by_identity_key text not null,
  reviewed_by_snapshot jsonb not null,
  reviewed_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_request_warranty_reviews_original_unique
    unique (sandbox_id, original_decision_id),
  constraint service_request_warranty_reviews_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint service_request_warranty_reviews_decision_fk
    foreign key (sandbox_id, original_decision_id)
    references app.service_request_warranty_decisions (sandbox_id, id),
  constraint service_request_warranty_reviews_dispute_fk
    foreign key (sandbox_id, dispute_id)
    references app.service_request_warranty_disputes (sandbox_id, id),
  constraint service_request_warranty_reviews_reviewer_fk
    foreign key (sandbox_id, reviewed_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
);

create table app.service_request_warranty_command_records (
  sandbox_id uuid not null,
  idempotency_key uuid not null,
  identity_key text not null,
  command_key text not null check (command_key in (
    'decide-warranty-classification', 'raise-warranty-classification-dispute',
    'review-warranty-classification'
  )),
  request_id uuid not null,
  payload_snapshot jsonb not null,
  result_snapshot jsonb not null,
  completed_at timestamptz not null,
  primary key (sandbox_id, idempotency_key),
  constraint service_request_warranty_commands_identity_fk
    foreign key (sandbox_id, identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint service_request_warranty_commands_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade
);

alter table app.service_visit_diagnosis_records enable row level security;
alter table app.service_visit_diagnosis_records force row level security;
alter table app.service_request_warranty_decisions enable row level security;
alter table app.service_request_warranty_decisions force row level security;
alter table app.service_request_warranty_disputes enable row level security;
alter table app.service_request_warranty_disputes force row level security;
alter table app.service_request_warranty_reviews enable row level security;
alter table app.service_request_warranty_reviews force row level security;
alter table app.service_request_warranty_command_records enable row level security;
alter table app.service_request_warranty_command_records force row level security;

create policy service_visit_diagnosis_records_current_sandbox
  on app.service_visit_diagnosis_records
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy service_request_warranty_decisions_current_sandbox
  on app.service_request_warranty_decisions
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy service_request_warranty_disputes_current_sandbox
  on app.service_request_warranty_disputes
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy service_request_warranty_reviews_current_sandbox
  on app.service_request_warranty_reviews
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy service_request_warranty_commands_current_sandbox
  on app.service_request_warranty_command_records
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create function app.prevent_ticket22_immutable_mutation()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  -- Sandbox retirement deletes its parent row first; application users never
  -- receive a mutation grant and every normal update/delete is rejected.
  if not exists (
    select 1 from app.demo_sandboxes sandbox where sandbox.id = old.sandbox_id
  ) then
    return old;
  end if;
  raise exception using errcode = 'P0001',
    message = 'WEILU_TICKET22_RECORD_IMMUTABLE';
end
$$;

create trigger service_visit_diagnosis_records_immutable
  before update or delete on app.service_visit_diagnosis_records
  for each row execute function app.prevent_ticket22_immutable_mutation();
create trigger service_request_warranty_decisions_immutable
  before update or delete on app.service_request_warranty_decisions
  for each row execute function app.prevent_ticket22_immutable_mutation();
create trigger service_request_warranty_disputes_immutable
  before update or delete on app.service_request_warranty_disputes
  for each row execute function app.prevent_ticket22_immutable_mutation();
create trigger service_request_warranty_reviews_immutable
  before update or delete on app.service_request_warranty_reviews
  for each row execute function app.prevent_ticket22_immutable_mutation();
create trigger service_request_warranty_commands_immutable
  before update or delete on app.service_request_warranty_command_records
  for each row execute function app.prevent_ticket22_immutable_mutation();

alter table app.service_visit_command_records
  drop constraint service_visit_command_records_command_key_check,
  add constraint service_visit_command_records_command_key_check check (
    command_key in (
      'schedule', 'arrive', 'depart', 'transfer', 'transfer_request',
      'physical_isolation', 'diagnosis'
    )
  );

create function app.service_visit_diagnosis_json(
  p_sandbox_id uuid,
  p_diagnosis_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'id', diagnosis.id,
    'requestId', diagnosis.request_id,
    'workOrderId', diagnosis.work_order_id,
    'visitId', diagnosis.service_visit_id,
    'version', diagnosis.version,
    'stateVersion', diagnosis.state_version,
    'customerSymptoms', diagnosis.customer_symptoms,
    'conclusion', diagnosis.conclusion,
    'diagnosisSummary', diagnosis.diagnosis_summary,
    'faultCause', diagnosis.fault_cause,
    'inspectionSteps', diagnosis.inspection_steps,
    'evidence', diagnosis.evidence,
    'customerVisibility', diagnosis.customer_visibility,
    'recordedBy', diagnosis.recorded_by_snapshot,
    'recordedAt', diagnosis.recorded_at,
    'immutable', true
  )
  from app.service_visit_diagnosis_records diagnosis
  where diagnosis.sandbox_id = p_sandbox_id
    and diagnosis.id = p_diagnosis_id
$$;

create function app.service_request_warranty_decision_json(
  p_sandbox_id uuid,
  p_decision_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'id', decision.id,
    'requestId', decision.request_id,
    'diagnosisId', decision.diagnosis_id,
    'diagnosisVersion', decision.diagnosis_version,
    'stateVersion', decision.state_version,
    'entitlementSnapshotId', decision.entitlement_snapshot_id,
    'classification', decision.classification,
    'rationale', decision.rationale,
    'decidedBy', decision.decided_by_snapshot,
    'decidedAt', decision.decided_at,
    'immutable', true
  )
  from app.service_request_warranty_decisions decision
  where decision.sandbox_id = p_sandbox_id
    and decision.id = p_decision_id
$$;

create function app.service_request_warranty_dispute_json(
  p_sandbox_id uuid,
  p_dispute_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'id', dispute.id,
    'requestId', dispute.request_id,
    'originalDecisionId', dispute.original_decision_id,
    'originalDecisionVersion', dispute.original_decision_version,
    'stateVersion', dispute.state_version,
    'reason', dispute.reason,
    'evidence', dispute.evidence,
    'raisedBy', dispute.raised_by_snapshot,
    'raisedAt', dispute.raised_at,
    'immutable', true
  )
  from app.service_request_warranty_disputes dispute
  where dispute.sandbox_id = p_sandbox_id
    and dispute.id = p_dispute_id
$$;

create function app.service_request_warranty_review_json(
  p_sandbox_id uuid,
  p_review_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'id', review.id,
    'requestId', review.request_id,
    'originalDecisionId', review.original_decision_id,
    'originalDecisionVersion', review.original_decision_version,
    'disputeId', review.dispute_id,
    'disputeVersion', review.dispute_version,
    'classification', review.classification,
    'rationale', review.rationale,
    'reviewedBy', review.reviewed_by_snapshot,
    'reviewedAt', review.reviewed_at,
    'immutable', true
  )
  from app.service_request_warranty_reviews review
  where review.sandbox_id = p_sandbox_id
    and review.id = p_review_id
$$;

create function app.service_request_warranty_classification_state_json(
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
    'decision', case when decision.id is null then null else
      app.service_request_warranty_decision_json(p_sandbox_id, decision.id)
    end,
    'dispute', case when dispute.id is null then null else
      app.service_request_warranty_dispute_json(p_sandbox_id, dispute.id)
    end,
    'reviews', coalesce((
      select jsonb_agg(
        app.service_request_warranty_review_json(p_sandbox_id, review.id)
        order by review.reviewed_at, review.id
      )
      from app.service_request_warranty_reviews review
      where review.sandbox_id = p_sandbox_id
        and review.request_id = p_request_id
    ), '[]'::jsonb),
    'effectiveClassification', coalesce(latest_review.classification, decision.classification)
  )
  from (select 1) anchor
  left join lateral (
    select candidate.*
    from app.service_request_warranty_decisions candidate
    where candidate.sandbox_id = p_sandbox_id
      and candidate.request_id = p_request_id
    limit 1
  ) decision on true
  left join lateral (
    select candidate.*
    from app.service_request_warranty_disputes candidate
    where candidate.sandbox_id = p_sandbox_id
      and candidate.request_id = p_request_id
    limit 1
  ) dispute on true
  left join lateral (
    select review.*
    from app.service_request_warranty_reviews review
    where review.sandbox_id = p_sandbox_id
      and review.request_id = p_request_id
    order by review.reviewed_at desc, review.id desc
    limit 1
  ) latest_review on true
$$;

create function app.service_request_warranty_allowed_classifications(
  p_sandbox_id uuid,
  p_diagnosis_id uuid,
  p_as_of timestamptz
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select coalesce((
    select case
      when diagnosis.fault_cause = 'manufacturing_defect'
        and snapshot.device_warranty_starts_at <= p_as_of
        and snapshot.device_warranty_ends_at > p_as_of
      then jsonb_build_array('device_warranty')
      when diagnosis.fault_cause = 'installation_defect'
        and snapshot.installation_warranty_starts_at <= p_as_of
        and snapshot.installation_warranty_ends_at > p_as_of
      then jsonb_build_array('installation_warranty')
      else jsonb_build_array('customer_paid')
    end
    from app.service_visit_diagnosis_records diagnosis
    join lateral (
      select cycle.*
      from app.service_sla_cycles cycle
      where cycle.sandbox_id = diagnosis.sandbox_id
        and cycle.request_id = diagnosis.request_id
      order by cycle.cycle_number desc
      limit 1
    ) cycle on true
    join app.service_entitlement_snapshots snapshot
      on snapshot.sandbox_id = cycle.sandbox_id
     and snapshot.id = cycle.entitlement_snapshot_id
    where diagnosis.sandbox_id = p_sandbox_id
      and diagnosis.id = p_diagnosis_id
  ), jsonb_build_array('customer_paid'))
$$;

create function app.service_request_warranty_eligible_classification(
  p_sandbox_id uuid,
  p_diagnosis_id uuid,
  p_as_of timestamptz
)
returns text
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select app.service_request_warranty_allowed_classifications(
    p_sandbox_id, p_diagnosis_id, p_as_of
  ) ->> 0
$$;

alter function app.service_request_detail_json(uuid, uuid)
  rename to service_request_detail_json_v29;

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
    select app.service_request_detail_json_v29(p_sandbox_id, p_request_id) as payload
  ), diagnosis as (
    select case when record.id is null then null else
      app.service_visit_diagnosis_json(p_sandbox_id, record.id)
    end as payload
    from (select 1) anchor
    left join lateral (
      select candidate.*
      from app.service_visit_diagnosis_records candidate
      where candidate.sandbox_id = p_sandbox_id
        and candidate.request_id = p_request_id
      order by candidate.recorded_at desc, candidate.id desc
      limit 1
    ) record on true
  )
  select base.payload || jsonb_build_object(
    'diagnosis', diagnosis.payload,
    'warrantyClassification', app.service_request_warranty_classification_state_json(
      p_sandbox_id, p_request_id
    )
  )
  from base cross join diagnosis
$$;

create function app.get_warranty_classification_workspace(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_as_of timestamptz
)
returns jsonb
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  select identity.* into v_identity
  from app.sandbox_sessions session
  join app.sandbox_role_presets identity
    on identity.sandbox_id = session.sandbox_id
   and identity.identity_key = session.current_identity_key
  where session.sandbox_id = p_sandbox_id
    and session.token_hash = p_session_token_hash
    and session.expires_at > p_as_of;
  if not found then
    raise exception using errcode = 'P0001', message = 'WEILU_SANDBOX_NOT_FOUND';
  end if;
  if v_identity.identity_key not in ('supervisor', 'reviewer') then
    raise exception using errcode = 'P0001',
      message = 'WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN';
  end if;

  return jsonb_build_object(
    'asOf', p_as_of,
    'identity', jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ),
    'items', coalesce((
      select jsonb_agg(item.payload order by diagnosis.recorded_at desc, diagnosis.id desc)
      from app.service_visit_diagnosis_records diagnosis
      join app.service_requests request
        on request.sandbox_id = diagnosis.sandbox_id
       and request.id = diagnosis.request_id
      join app.installation_devices device
        on device.sandbox_id = request.sandbox_id
       and device.id = request.device_id
      join lateral (
        select cycle.*
        from app.service_sla_cycles cycle
        where cycle.sandbox_id = diagnosis.sandbox_id
          and cycle.request_id = diagnosis.request_id
        order by cycle.cycle_number desc
        limit 1
      ) cycle on true
      cross join lateral (
        select jsonb_build_object(
          'request', jsonb_build_object(
            'id', request.id,
            'reference', request.reference,
            'severity', request.severity,
            'status', request.status
          ),
          'device', jsonb_build_object(
            'id', device.id,
            'productModel', device.product_model,
            'serialNumber', device.serial_number,
            'location', device.location,
            'status', device.status
          ),
          'entitlementSnapshot', app.service_entitlement_snapshot_json(
            diagnosis.sandbox_id, cycle.entitlement_snapshot_id
          ),
          'diagnosis', app.service_visit_diagnosis_json(
            diagnosis.sandbox_id, diagnosis.id
          ),
          'classification', app.service_request_warranty_classification_state_json(
            diagnosis.sandbox_id, diagnosis.request_id
          ),
          'allowedClassifications', app.service_request_warranty_allowed_classifications(
            diagnosis.sandbox_id, diagnosis.id, p_as_of
          )
        ) as payload
      ) item
      where diagnosis.sandbox_id = p_sandbox_id
        and not exists (
          select 1
          from app.service_visit_diagnosis_records newer
          where newer.sandbox_id = diagnosis.sandbox_id
            and newer.request_id = diagnosis.request_id
            and (newer.recorded_at, newer.id) > (diagnosis.recorded_at, diagnosis.id)
        )
    ), '[]'::jsonb)
  );
end
$$;

create function app.submit_service_visit_diagnosis(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_visit_id uuid,
  p_expected_version integer,
  p_conclusion text,
  p_diagnosis_summary text,
  p_fault_cause text,
  p_inspection_steps jsonb,
  p_evidence text,
  p_customer_visibility text,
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
  v_existing app.service_visit_command_records%rowtype;
  v_diagnosis app.service_visit_diagnosis_records%rowtype;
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
      'WEILU_SERVICE_VISIT_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  if p_expected_version < 1
    or p_conclusion not in ('confirmed_fault', 'not_reproduced')
    or length(btrim(p_diagnosis_summary)) not between 8 and 1200
    or length(btrim(p_evidence)) not between 8 and 1200
    or p_customer_visibility not in ('customer_visible', 'internal')
    or p_inspection_steps <> jsonb_build_object(
      'safetyIsolation', true,
      'protectiveEarth', true,
      'insulationResistance', true,
      'chargingFunction', true
    )
    or (p_conclusion = 'confirmed_fault' and p_fault_cause not in (
      'manufacturing_defect', 'installation_defect', 'external_cause',
      'improper_use', 'normal_wear'
    ))
    or (p_conclusion = 'not_reproduced' and p_fault_cause is not null) then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_INPUT_INVALID'::text;
    return;
  end if;

  v_payload := jsonb_build_object(
    'visitId', p_visit_id,
    'expectedVersion', p_expected_version,
    'conclusion', p_conclusion,
    'diagnosisSummary', btrim(p_diagnosis_summary),
    'faultCause', p_fault_cause,
    'inspectionSteps', p_inspection_steps,
    'evidence', btrim(p_evidence),
    'customerVisibility', p_customer_visibility
  );
  perform pg_advisory_xact_lock(hashtextextended(
    p_sandbox_id::text || ':service-visit-command:' || p_idempotency_key::text,
    0
  ));
  select command.* into v_existing
  from app.service_visit_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.identity_key <> v_identity.identity_key
      or v_existing.command_key <> 'diagnosis'
      or v_existing.payload_snapshot <> v_payload then
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_VISIT_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true,
      v_existing.completed_at, null::text;
    return;
  end if;

  select visit.* into v_visit
  from app.service_visits visit
  where visit.sandbox_id = p_sandbox_id and visit.id = p_visit_id
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_NOT_FOUND'::text;
    return;
  end if;
  if v_visit.state_version <> p_expected_version then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_VERSION_MISMATCH'::text;
    return;
  end if;
  select responsibility.* into v_responsibility
  from app.current_work_order_responsibilities responsibility
  where responsibility.sandbox_id = p_sandbox_id
    and responsibility.id = v_visit.responsibility_id
  for update;
  if not found
    or v_responsibility.ended_at is not null
    or v_responsibility.engineer_identity_key <> v_identity.identity_key
    or v_visit.engineer_identity_key <> v_identity.identity_key then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  -- Direct calls must obey the same current-visit order as the engineer
  -- workspace; a reassigned or non-current engineer cannot backfill a record.
  if exists (
    select 1
    from app.service_visits current_visit
    join app.current_work_order_responsibilities current_responsibility
      on current_responsibility.sandbox_id = current_visit.sandbox_id
     and current_responsibility.id = current_visit.responsibility_id
     and current_responsibility.ended_at is null
    where current_visit.sandbox_id = p_sandbox_id
      and current_visit.engineer_identity_key = v_identity.identity_key
      and current_visit.status in ('scheduled', 'in_service')
      and current_visit.id <> v_visit.id
      and (
        case when current_visit.status = 'in_service' then 0 else 1 end,
        case when current_visit.status = 'in_service'
          then current_visit.arrived_at else current_visit.scheduled_starts_at end,
        current_visit.id
      ) < (
        case when v_visit.status = 'in_service' then 0 else 1 end,
        case when v_visit.status = 'in_service'
          then v_visit.arrived_at else v_visit.scheduled_starts_at end,
        v_visit.id
      )
  ) then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  select work_order.* into v_work_order
  from app.service_work_orders work_order
  where work_order.sandbox_id = p_sandbox_id
    and work_order.id = v_visit.work_order_id
  for update;
  select request.* into v_request
  from app.service_requests request
  where request.sandbox_id = p_sandbox_id
    and request.id = v_work_order.request_id
  for share;
  if not found
    or v_visit.status <> 'in_service'
    or v_visit.arrived_at is null
    or v_work_order.status <> 'in_service' then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_STATE_INVALID'::text;
    return;
  end if;
  if v_request.severity = 'safety_hazard' and not exists (
    select 1 from app.service_visit_physical_isolation_records isolation
    where isolation.sandbox_id = p_sandbox_id
      and isolation.work_order_id = v_work_order.id
  ) then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_STATE_INVALID'::text;
    return;
  end if;
  if exists (
    select 1 from app.service_visit_diagnosis_records diagnosis
    where diagnosis.sandbox_id = p_sandbox_id
      and diagnosis.service_visit_id = v_visit.id
  ) then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_STATE_INVALID'::text;
    return;
  end if;

  insert into app.service_visit_diagnosis_records (
    sandbox_id, request_id, work_order_id, service_visit_id, customer_symptoms,
    conclusion, diagnosis_summary, fault_cause, inspection_steps, evidence,
    customer_visibility, recorded_by_identity_key, recorded_by_snapshot, recorded_at
  ) values (
    p_sandbox_id, v_request.id, v_work_order.id, v_visit.id,
    to_jsonb(v_request.symptoms), p_conclusion, btrim(p_diagnosis_summary),
    p_fault_cause, p_inspection_steps, btrim(p_evidence), p_customer_visibility,
    v_identity.identity_key, jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ), p_now
  ) returning * into v_diagnosis;

  update app.service_visits visit
  set state_version = visit.state_version + 1
  where visit.sandbox_id = p_sandbox_id and visit.id = v_visit.id
  returning * into v_visit;
  insert into app.service_request_timeline_events (
    sandbox_id, request_id, event_key, summary, customer_visible, actor_key, occurred_at
  ) values (
    p_sandbox_id, v_request.id, 'diagnosis-recorded',
    case when p_conclusion = 'not_reproduced'
      then '现场检查后未复现故障；原始报修症状、严重度和安全历史均已保留。'
      else '现场诊断已记录；原始报修症状、严重度和安全历史均已保留。'
    end,
    p_customer_visibility = 'customer_visible', v_identity.identity_key, p_now
  );
  insert into app.service_request_audit_events (
    sandbox_id, request_id, identity_key, role_snapshot, action_key, outcome,
    after_snapshot, correlation_number, occurred_at
  ) values (
    p_sandbox_id, v_request.id, v_identity.identity_key, v_identity.role_key,
    'service-visit-diagnosis-record', 'allowed', jsonb_build_object(
      'visitId', v_visit.id,
      'diagnosisId', v_diagnosis.id,
      'diagnosisVersion', v_diagnosis.version,
      'conclusion', v_diagnosis.conclusion,
      'faultCause', v_diagnosis.fault_cause,
      'deviceStatusUnchanged', true
    ), 'ENG-' || upper(substr(replace(p_idempotency_key::text, '-', ''), 1, 12)), p_now
  );
  v_result := jsonb_build_object(
    'visit', app.service_visit_json(p_sandbox_id, v_visit.id),
    'workOrder', app.dispatch_work_order_context_json(p_sandbox_id, v_work_order.id),
    'diagnosis', app.service_visit_diagnosis_json(p_sandbox_id, v_diagnosis.id)
  );
  insert into app.service_visit_command_records (
    sandbox_id, idempotency_key, identity_key, command_key, work_order_id,
    visit_id, payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_identity.identity_key, 'diagnosis',
    v_work_order.id, v_visit.id, v_payload, v_result, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

create function app.decide_service_warranty_classification(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_request_id uuid,
  p_diagnosis_id uuid,
  p_expected_diagnosis_version integer,
  p_classification text,
  p_rationale text,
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
  v_diagnosis app.service_visit_diagnosis_records%rowtype;
  v_existing app.service_request_warranty_command_records%rowtype;
  v_decision app.service_request_warranty_decisions%rowtype;
  v_snapshot_id uuid;
  v_allowed text;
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
  if v_identity.identity_key <> 'supervisor' then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  if p_expected_diagnosis_version < 1
    or p_classification not in (
      'device_warranty', 'installation_warranty', 'customer_paid'
    )
    or length(btrim(p_rationale)) not between 8 and 1200 then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_INPUT_INVALID'::text;
    return;
  end if;
  v_payload := jsonb_build_object(
    'requestId', p_request_id,
    'diagnosisId', p_diagnosis_id,
    'expectedDiagnosisVersion', p_expected_diagnosis_version,
    'classification', p_classification,
    'rationale', btrim(p_rationale)
  );
  perform pg_advisory_xact_lock(hashtextextended(
    p_sandbox_id::text || ':warranty-classification:' || p_idempotency_key::text,
    0
  ));
  select command.* into v_existing
  from app.service_request_warranty_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.identity_key <> v_identity.identity_key
      or v_existing.command_key <> 'decide-warranty-classification'
      or v_existing.payload_snapshot <> v_payload then
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_REQUEST_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true,
      v_existing.completed_at, null::text;
    return;
  end if;
  select diagnosis.* into v_diagnosis
  from app.service_visit_diagnosis_records diagnosis
  where diagnosis.sandbox_id = p_sandbox_id
    and diagnosis.id = p_diagnosis_id
    and diagnosis.request_id = p_request_id
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_NOT_FOUND'::text;
    return;
  end if;
  if v_diagnosis.state_version <> p_expected_diagnosis_version then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_VERSION_MISMATCH'::text;
    return;
  end if;
  select cycle.entitlement_snapshot_id into v_snapshot_id
  from app.service_sla_cycles cycle
  where cycle.sandbox_id = p_sandbox_id and cycle.request_id = p_request_id
  order by cycle.cycle_number desc
  limit 1;
  if v_snapshot_id is null or exists (
    select 1 from app.service_request_warranty_decisions decision
    where decision.sandbox_id = p_sandbox_id and decision.request_id = p_request_id
  ) then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_FULFILLMENT_PATH_INVALID'::text;
    return;
  end if;
  v_allowed := app.service_request_warranty_eligible_classification(
    p_sandbox_id, p_diagnosis_id, p_now
  );
  if p_classification <> v_allowed then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_FULFILLMENT_PATH_INVALID'::text;
    return;
  end if;
  insert into app.service_request_warranty_decisions (
    sandbox_id, request_id, diagnosis_id, diagnosis_version, entitlement_snapshot_id,
    classification, rationale, decided_by_identity_key, decided_by_snapshot, decided_at
  ) values (
    p_sandbox_id, p_request_id, v_diagnosis.id, v_diagnosis.version, v_snapshot_id,
    p_classification, btrim(p_rationale), v_identity.identity_key,
    jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ), p_now
  ) returning * into v_decision;
  insert into app.service_request_timeline_events (
    sandbox_id, request_id, event_key, summary, customer_visible, actor_key, occurred_at
  ) values (
    p_sandbox_id, p_request_id, 'warranty-classification-recorded',
    '质保费用归类已记录；工程诊断、证据、设备状态和 SLA 事实均未被改写。',
    true, v_identity.identity_key, p_now
  );
  insert into app.service_request_audit_events (
    sandbox_id, request_id, identity_key, role_snapshot, action_key, outcome,
    after_snapshot, correlation_number, occurred_at
  ) values (
    p_sandbox_id, p_request_id, v_identity.identity_key, v_identity.role_key,
    'warranty-classification-decide', 'allowed', jsonb_build_object(
      'decisionId', v_decision.id,
      'diagnosisId', v_diagnosis.id,
      'classification', v_decision.classification,
      'entitlementSnapshotId', v_snapshot_id,
      'usesServiceLevelForEligibility', false,
      'changesPermanentRestoration', false
    ), 'SUP-' || upper(substr(replace(p_idempotency_key::text, '-', ''), 1, 12)), p_now
  );
  v_result := app.service_request_detail_json(p_sandbox_id, p_request_id);
  insert into app.service_request_warranty_command_records (
    sandbox_id, idempotency_key, identity_key, command_key, request_id,
    payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_identity.identity_key,
    'decide-warranty-classification', p_request_id, v_payload, v_result, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

create function app.raise_service_warranty_classification_dispute(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_request_id uuid,
  p_original_decision_id uuid,
  p_expected_original_decision_version integer,
  p_reason text,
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
  v_membership app.customer_portal_memberships%rowtype;
  v_existing app.service_request_warranty_command_records%rowtype;
  v_decision app.service_request_warranty_decisions%rowtype;
  v_dispute app.service_request_warranty_disputes%rowtype;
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
  if v_identity.identity_key <> 'customer_admin' then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  if p_expected_original_decision_version < 1
    or length(btrim(p_reason)) not between 8 and 1200
    or length(btrim(p_evidence)) not between 8 and 1200 then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_INPUT_INVALID'::text;
    return;
  end if;
  select membership.* into v_membership
  from app.customer_portal_memberships membership
  join app.customer_portal_users portal_user
    on portal_user.sandbox_id = membership.sandbox_id
   and portal_user.id = membership.portal_user_id
  where membership.sandbox_id = p_sandbox_id
    and membership.membership_role = 'customer_admin'
    and membership.status = 'active'
    and portal_user.identity_key = v_identity.identity_key;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  v_payload := jsonb_build_object(
    'requestId', p_request_id,
    'originalDecisionId', p_original_decision_id,
    'expectedOriginalDecisionVersion', p_expected_original_decision_version,
    'reason', btrim(p_reason),
    'evidence', btrim(p_evidence)
  );
  perform pg_advisory_xact_lock(hashtextextended(
    p_sandbox_id::text || ':warranty-dispute:' || p_idempotency_key::text,
    0
  ));
  select command.* into v_existing
  from app.service_request_warranty_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.identity_key <> v_identity.identity_key
      or v_existing.command_key <> 'raise-warranty-classification-dispute'
      or v_existing.payload_snapshot <> v_payload then
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_REQUEST_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true,
      v_existing.completed_at, null::text;
    return;
  end if;
  if not exists (
    select 1
    from app.service_requests request
    where request.sandbox_id = p_sandbox_id
      and request.id = p_request_id
      and request.customer_key = v_membership.customer_key
  ) then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_NOT_FOUND'::text;
    return;
  end if;
  select decision.* into v_decision
  from app.service_request_warranty_decisions decision
  where decision.sandbox_id = p_sandbox_id
    and decision.id = p_original_decision_id
    and decision.request_id = p_request_id
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_NOT_FOUND'::text;
    return;
  end if;
  if v_decision.state_version <> p_expected_original_decision_version then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_VERSION_MISMATCH'::text;
    return;
  end if;
  if v_decision.classification <> 'customer_paid'
    or p_now > v_decision.decided_at + interval '7 days'
    or exists (
      select 1
      from app.service_request_warranty_disputes dispute
      where dispute.sandbox_id = p_sandbox_id
        and dispute.original_decision_id = v_decision.id
    ) then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_FULFILLMENT_PATH_INVALID'::text;
    return;
  end if;
  insert into app.service_request_warranty_disputes (
    sandbox_id, request_id, original_decision_id, original_decision_version,
    reason, evidence, raised_by_identity_key, raised_by_snapshot, raised_at
  ) values (
    p_sandbox_id, p_request_id, v_decision.id, v_decision.state_version,
    btrim(p_reason), btrim(p_evidence), v_identity.identity_key,
    jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ), p_now
  ) returning * into v_dispute;
  insert into app.service_request_timeline_events (
    sandbox_id, request_id, event_key, summary, customer_visible, actor_key, occurred_at
  ) values (
    p_sandbox_id, p_request_id, 'warranty-classification-disputed',
    '客户已在质保争议窗口内提出异议，等待独立复核；原判定继续保留。',
    true, v_identity.identity_key, p_now
  );
  insert into app.service_request_audit_events (
    sandbox_id, request_id, identity_key, role_snapshot, action_key, outcome,
    after_snapshot, correlation_number, occurred_at
  ) values (
    p_sandbox_id, p_request_id, v_identity.identity_key, v_identity.role_key,
    'warranty-classification-dispute', 'allowed', jsonb_build_object(
      'disputeId', v_dispute.id,
      'originalDecisionId', v_decision.id,
      'originalDecisionVersion', v_decision.state_version,
      'changesOriginalDecision', false
    ), 'CUS-' || upper(substr(replace(p_idempotency_key::text, '-', ''), 1, 12)), p_now
  );
  v_result := app.service_request_detail_json(p_sandbox_id, p_request_id);
  insert into app.service_request_warranty_command_records (
    sandbox_id, idempotency_key, identity_key, command_key, request_id,
    payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_identity.identity_key,
    'raise-warranty-classification-dispute', p_request_id, v_payload, v_result, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

create function app.review_service_warranty_classification(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_request_id uuid,
  p_original_decision_id uuid,
  p_expected_original_decision_version integer,
  p_dispute_id uuid,
  p_expected_dispute_version integer,
  p_classification text,
  p_rationale text,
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
  v_existing app.service_request_warranty_command_records%rowtype;
  v_decision app.service_request_warranty_decisions%rowtype;
  v_dispute app.service_request_warranty_disputes%rowtype;
  v_review app.service_request_warranty_reviews%rowtype;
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
  if v_identity.identity_key <> 'reviewer' then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  if p_expected_original_decision_version < 1
    or p_expected_dispute_version < 1
    or p_classification not in (
      'device_warranty', 'installation_warranty', 'customer_paid'
    )
    or length(btrim(p_rationale)) not between 8 and 1200 then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_INPUT_INVALID'::text;
    return;
  end if;
  v_payload := jsonb_build_object(
    'requestId', p_request_id,
    'originalDecisionId', p_original_decision_id,
    'expectedOriginalDecisionVersion', p_expected_original_decision_version,
    'disputeId', p_dispute_id,
    'expectedDisputeVersion', p_expected_dispute_version,
    'classification', p_classification,
    'rationale', btrim(p_rationale)
  );
  perform pg_advisory_xact_lock(hashtextextended(
    p_sandbox_id::text || ':warranty-review:' || p_idempotency_key::text,
    0
  ));
  select command.* into v_existing
  from app.service_request_warranty_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.identity_key <> v_identity.identity_key
      or v_existing.command_key <> 'review-warranty-classification'
      or v_existing.payload_snapshot <> v_payload then
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_REQUEST_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true,
      v_existing.completed_at, null::text;
    return;
  end if;
  select decision.* into v_decision
  from app.service_request_warranty_decisions decision
  where decision.sandbox_id = p_sandbox_id
    and decision.id = p_original_decision_id
    and decision.request_id = p_request_id
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_NOT_FOUND'::text;
    return;
  end if;
  if v_decision.state_version <> p_expected_original_decision_version then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_VERSION_MISMATCH'::text;
    return;
  end if;
  select dispute.* into v_dispute
  from app.service_request_warranty_disputes dispute
  where dispute.sandbox_id = p_sandbox_id
    and dispute.id = p_dispute_id
    and dispute.request_id = p_request_id
    and dispute.original_decision_id = v_decision.id
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_FULFILLMENT_PATH_INVALID'::text;
    return;
  end if;
  if v_dispute.state_version <> p_expected_dispute_version
    or v_dispute.original_decision_version <> v_decision.state_version then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_VERSION_MISMATCH'::text;
    return;
  end if;
  -- Only a customer-admin dispute submitted within its seven-day window can
  -- enter independent review.  The review becomes the current fee effect but
  -- never overwrites the original decision or the engineering facts.
  if v_decision.classification <> 'customer_paid'
    or v_dispute.raised_at > v_decision.decided_at + interval '7 days'
    or exists (
      select 1 from app.service_request_warranty_reviews review
      where review.sandbox_id = p_sandbox_id
        and review.original_decision_id = v_decision.id
    ) then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_FULFILLMENT_PATH_INVALID'::text;
    return;
  end if;
  insert into app.service_request_warranty_reviews (
    sandbox_id, request_id, original_decision_id, original_decision_version,
    dispute_id, dispute_version, classification, rationale,
    reviewed_by_identity_key, reviewed_by_snapshot, reviewed_at
  ) values (
    p_sandbox_id, p_request_id, v_decision.id, v_decision.state_version,
    v_dispute.id, v_dispute.state_version, p_classification, btrim(p_rationale), v_identity.identity_key,
    jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ), p_now
  ) returning * into v_review;
  insert into app.service_request_timeline_events (
    sandbox_id, request_id, event_key, summary, customer_visible, actor_key, occurred_at
  ) values (
    p_sandbox_id, p_request_id, 'warranty-classification-reviewed',
    '独立复核已记录，并引用原质保判定；原工程诊断和判定均未被覆盖。',
    true, v_identity.identity_key, p_now
  );
  insert into app.service_request_audit_events (
    sandbox_id, request_id, identity_key, role_snapshot, action_key, outcome,
    after_snapshot, correlation_number, occurred_at
  ) values (
    p_sandbox_id, p_request_id, v_identity.identity_key, v_identity.role_key,
    'warranty-classification-review', 'allowed', jsonb_build_object(
      'reviewId', v_review.id,
      'originalDecisionId', v_decision.id,
      'originalDecisionVersion', v_decision.state_version,
      'disputeId', v_dispute.id,
      'disputeVersion', v_dispute.state_version,
      'classification', v_review.classification,
      'overwritesOriginalDecision', false,
      'changesCurrentFeeEffect', v_review.classification <> v_decision.classification
    ), 'REV-' || upper(substr(replace(p_idempotency_key::text, '-', ''), 1, 12)), p_now
  );
  v_result := app.service_request_detail_json(p_sandbox_id, p_request_id);
  insert into app.service_request_warranty_command_records (
    sandbox_id, idempotency_key, identity_key, command_key, request_id,
    payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_identity.identity_key,
    'review-warranty-classification', p_request_id, v_payload, v_result, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

alter function app.service_visit_json(uuid, uuid)
  rename to service_visit_json_v28;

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
  select app.service_visit_json_v28(p_sandbox_id, p_visit_id)
    || jsonb_build_object(
      'diagnosis', (
        select app.service_visit_diagnosis_json(p_sandbox_id, diagnosis.id)
        from app.service_visit_diagnosis_records diagnosis
        where diagnosis.sandbox_id = p_sandbox_id
          and diagnosis.service_visit_id = p_visit_id
      )
    )
$$;

revoke all on app.service_visit_diagnosis_records from public;
revoke all on app.service_request_warranty_decisions from public;
revoke all on app.service_request_warranty_disputes from public;
revoke all on app.service_request_warranty_reviews from public;
revoke all on app.service_request_warranty_command_records from public;
grant select on app.service_visit_diagnosis_records to weilu_app;
grant select on app.service_request_warranty_decisions to weilu_app;
grant select on app.service_request_warranty_disputes to weilu_app;
grant select on app.service_request_warranty_reviews to weilu_app;
grant select on app.service_request_warranty_command_records to weilu_app;

revoke all on function app.prevent_ticket22_immutable_mutation() from public;
revoke all on function app.service_visit_diagnosis_json(uuid, uuid) from public;
revoke all on function app.service_request_warranty_decision_json(uuid, uuid) from public;
revoke all on function app.service_request_warranty_dispute_json(uuid, uuid) from public;
revoke all on function app.service_request_warranty_review_json(uuid, uuid) from public;
revoke all on function app.service_request_warranty_classification_state_json(uuid, uuid) from public;
revoke all on function app.service_request_warranty_allowed_classifications(uuid, uuid, timestamptz) from public;
revoke all on function app.service_request_warranty_eligible_classification(uuid, uuid, timestamptz) from public;
revoke all on function app.service_request_detail_json_v29(uuid, uuid) from public;
revoke all on function app.service_request_detail_json(uuid, uuid) from public;
revoke all on function app.get_warranty_classification_workspace(uuid, text, timestamptz) from public;
revoke all on function app.submit_service_visit_diagnosis(
  uuid, text, integer, uuid, uuid, integer, text, text, text, jsonb, text, text, timestamptz
) from public;
revoke all on function app.decide_service_warranty_classification(
  uuid, text, integer, uuid, uuid, uuid, integer, text, text, timestamptz
) from public;
revoke all on function app.raise_service_warranty_classification_dispute(
  uuid, text, integer, uuid, uuid, uuid, integer, text, text, timestamptz
) from public;
revoke all on function app.review_service_warranty_classification(
  uuid, text, integer, uuid, uuid, uuid, integer, uuid, integer, text, text, timestamptz
) from public;
revoke all on function app.service_visit_json_v28(uuid, uuid) from public;
revoke all on function app.service_visit_json(uuid, uuid) from public;

grant execute on function app.service_visit_diagnosis_json(uuid, uuid) to weilu_app;
grant execute on function app.service_request_warranty_decision_json(uuid, uuid) to weilu_app;
grant execute on function app.service_request_warranty_dispute_json(uuid, uuid) to weilu_app;
grant execute on function app.service_request_warranty_review_json(uuid, uuid) to weilu_app;
grant execute on function app.service_request_warranty_classification_state_json(uuid, uuid) to weilu_app;
grant execute on function app.service_request_warranty_allowed_classifications(uuid, uuid, timestamptz) to weilu_app;
grant execute on function app.service_request_warranty_eligible_classification(uuid, uuid, timestamptz) to weilu_app;
grant execute on function app.service_request_detail_json(uuid, uuid) to weilu_app;
grant execute on function app.get_warranty_classification_workspace(uuid, text, timestamptz) to weilu_app;
grant execute on function app.submit_service_visit_diagnosis(
  uuid, text, integer, uuid, uuid, integer, text, text, text, jsonb, text, text, timestamptz
) to weilu_app;
grant execute on function app.decide_service_warranty_classification(
  uuid, text, integer, uuid, uuid, uuid, integer, text, text, timestamptz
) to weilu_app;
grant execute on function app.raise_service_warranty_classification_dispute(
  uuid, text, integer, uuid, uuid, uuid, integer, text, text, timestamptz
) to weilu_app;
grant execute on function app.review_service_warranty_classification(
  uuid, text, integer, uuid, uuid, uuid, integer, uuid, integer, text, text, timestamptz
) to weilu_app;
grant execute on function app.service_visit_json(uuid, uuid) to weilu_app;
