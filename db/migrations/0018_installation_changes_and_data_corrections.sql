alter table app.installation_projects
  add column scope_projection jsonb;

alter table app.crm_customer_profiles
  add column current_display_name text,
  add column projection_version integer not null default 1
    check (projection_version > 0);

alter table app.crm_customer_sites
  add column current_address text,
  add column projection_version integer not null default 1
    check (projection_version > 0);

alter function app.crm_customer_json(uuid, text)
  rename to crm_customer_historical_json;

create function app.crm_customer_json(
  p_sandbox_id uuid,
  p_customer_key text
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select app.crm_customer_historical_json(profile.sandbox_id, profile.customer_key)
    || jsonb_build_object(
      'displayName', coalesce(
        profile.current_display_name,
        app.crm_customer_historical_json(profile.sandbox_id, profile.customer_key) ->> 'displayName'
      ),
      'projectionVersion', profile.projection_version
    )
  from app.crm_customer_profiles profile
  where profile.sandbox_id = p_sandbox_id
    and profile.customer_key = p_customer_key
$$;

alter function app.crm_site_json(uuid, uuid)
  rename to crm_site_historical_json;

create function app.crm_site_json(
  p_sandbox_id uuid,
  p_site_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select app.crm_site_historical_json(site.sandbox_id, site.id)
    || jsonb_build_object(
      'address', coalesce(site.current_address, site.address),
      'projectionVersion', site.projection_version
    )
  from app.crm_customer_sites site
  where site.sandbox_id = p_sandbox_id and site.id = p_site_id
$$;

create table app.data_corrections (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  id uuid not null,
  reference text not null,
  target_type text not null check (
    target_type in ('customer_name', 'site_address')
  ),
  customer_key text not null,
  site_id uuid,
  target_projection_version integer not null check (target_projection_version > 0),
  state_version integer not null default 1 check (state_version > 0),
  status text not null default 'pending' check (
    status in ('pending', 'approved', 'rejected')
  ),
  original_value text not null,
  new_value text not null,
  reason text not null check (nullif(btrim(reason), '') is not null),
  affected_scope jsonb not null,
  proposed_by_identity_key text not null,
  proposed_at timestamptz not null,
  approved_by_identity_key text,
  approved_at timestamptz,
  rejection_reason text,
  primary key (sandbox_id, id),
  constraint data_corrections_reference_unique unique (sandbox_id, reference),
  constraint data_corrections_customer_fk
    foreign key (sandbox_id, customer_key)
    references app.demo_customers (sandbox_id, customer_key),
  constraint data_corrections_site_fk
    foreign key (sandbox_id, customer_key, site_id)
    references app.crm_customer_sites (sandbox_id, customer_key, id),
  constraint data_corrections_proposer_fk
    foreign key (sandbox_id, proposed_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint data_corrections_approver_fk
    foreign key (sandbox_id, approved_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint data_corrections_target_consistent check (
    (target_type = 'customer_name' and site_id is null)
    or (target_type = 'site_address' and site_id is not null)
  ),
  constraint data_corrections_decision_consistent check (
    (status = 'pending' and approved_by_identity_key is null
      and approved_at is null and rejection_reason is null)
    or (status = 'approved' and approved_by_identity_key is not null
      and approved_at is not null and rejection_reason is null)
    or (status = 'rejected' and approved_by_identity_key is not null
      and approved_at is not null
      and nullif(btrim(rejection_reason), '') is not null)
  )
);

create unique index data_corrections_one_pending_target
  on app.data_corrections (
    sandbox_id,
    target_type,
    customer_key,
    coalesce(site_id, '00000000-0000-0000-0000-000000000000'::uuid)
  ) where status = 'pending';

create table app.data_correction_events (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  correction_id uuid not null,
  event_key text not null,
  summary text not null,
  actor_key text not null,
  occurred_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint data_correction_events_correction_fk
    foreign key (sandbox_id, correction_id)
    references app.data_corrections (sandbox_id, id) on delete cascade,
  constraint data_correction_events_actor_fk
    foreign key (sandbox_id, actor_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
);

create table app.data_correction_audit_events (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  correction_id uuid not null,
  identity_key text not null,
  role_snapshot text not null,
  action_key text not null,
  outcome text not null check (outcome in ('allowed', 'denied')),
  reason_code text,
  before_snapshot jsonb,
  after_snapshot jsonb,
  correlation_number text not null,
  idempotency_key uuid,
  occurred_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint data_correction_audit_correction_fk
    foreign key (sandbox_id, correction_id)
    references app.data_corrections (sandbox_id, id) on delete cascade
);

create table app.data_correction_command_records (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  idempotency_key uuid not null,
  correction_id uuid not null,
  identity_key text not null,
  command_key text not null,
  payload_snapshot jsonb not null,
  result_snapshot jsonb not null,
  completed_at timestamptz not null,
  primary key (sandbox_id, idempotency_key),
  constraint data_correction_commands_correction_fk
    foreign key (sandbox_id, correction_id)
    references app.data_corrections (sandbox_id, id) on delete cascade
);

alter table app.data_corrections enable row level security;
alter table app.data_corrections force row level security;
alter table app.data_correction_events enable row level security;
alter table app.data_correction_events force row level security;
alter table app.data_correction_audit_events enable row level security;
alter table app.data_correction_audit_events force row level security;
alter table app.data_correction_command_records enable row level security;
alter table app.data_correction_command_records force row level security;

create policy data_corrections_current_sandbox on app.data_corrections
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy data_correction_events_current_sandbox on app.data_correction_events
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy data_correction_audit_current_sandbox on app.data_correction_audit_events
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy data_correction_commands_current_sandbox on app.data_correction_command_records
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create function app.data_correction_json(
  p_sandbox_id uuid,
  p_correction_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'id', correction.id,
    'reference', correction.reference,
    'targetType', correction.target_type,
    'customerKey', correction.customer_key,
    'siteId', correction.site_id,
    'targetProjectionVersion', correction.target_projection_version,
    'stateVersion', correction.state_version,
    'status', correction.status,
    'originalValue', correction.original_value,
    'newValue', correction.new_value,
    'reason', correction.reason,
    'affectedScope', correction.affected_scope,
    'proposedBy', jsonb_build_object(
      'identityKey', proposer.identity_key,
      'displayName', proposer.display_name,
      'role', proposer.role_key
    ),
    'proposedAt', correction.proposed_at,
    'approvedBy', case when approver.identity_key is null then null else jsonb_build_object(
      'identityKey', approver.identity_key,
      'displayName', approver.display_name,
      'role', approver.role_key
    ) end,
    'approvedAt', correction.approved_at,
    'rejectionReason', correction.rejection_reason,
    'events', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', event.id,
        'eventKey', event.event_key,
        'summary', event.summary,
        'actorKey', event.actor_key,
        'occurredAt', event.occurred_at
      ) order by event.occurred_at, event.id), '[]'::jsonb)
      from app.data_correction_events event
      where event.sandbox_id = correction.sandbox_id
        and event.correction_id = correction.id
    )
  )
  from app.data_corrections correction
  join app.sandbox_role_presets proposer
    on proposer.sandbox_id = correction.sandbox_id
   and proposer.identity_key = correction.proposed_by_identity_key
  left join app.sandbox_role_presets approver
    on approver.sandbox_id = correction.sandbox_id
   and approver.identity_key = correction.approved_by_identity_key
  where correction.sandbox_id = p_sandbox_id and correction.id = p_correction_id
$$;

create function app.list_data_corrections(
  p_sandbox_id uuid,
  p_session_token_hash text
)
returns table (payload jsonb)
language plpgsql
stable
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity_key text;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  v_identity_key := app.installation_contract_session_identity(
    p_sandbox_id,
    p_session_token_hash
  );
  if v_identity_key not in ('sales', 'supervisor') then
    raise exception using errcode = 'P0001',
      message = 'WEILU_DATA_CORRECTION_ACCESS_FORBIDDEN';
  end if;
  return query select jsonb_build_object(
    'corrections', coalesce(jsonb_agg(
      app.data_correction_json(correction.sandbox_id, correction.id)
      order by correction.proposed_at desc, correction.id
    ), '[]'::jsonb)
  )
  from app.data_corrections correction
  where correction.sandbox_id = p_sandbox_id;
end
$$;

create function app.create_data_correction(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_target_type text,
  p_customer_key text,
  p_site_id uuid,
  p_expected_projection_version integer,
  p_idempotency_key uuid,
  p_new_value text,
  p_reason text,
  p_now timestamptz
)
returns table (
  result_snapshot jsonb,
  replayed boolean,
  completed_at timestamptz,
  error_code text
)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_existing app.data_correction_command_records%rowtype;
  v_correction_id uuid := gen_random_uuid();
  v_payload jsonb;
  v_original_value text;
  v_projection_version integer;
  v_reference text;
  v_affected_scope jsonb;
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
    if exists (
      select 1 from app.sandbox_sessions session
      where session.sandbox_id = p_sandbox_id
        and session.token_hash = p_session_token_hash
        and session.expires_at > p_now
    ) then
      raise exception using errcode = 'P0001', message = 'WEILU_IDENTITY_REVISION_MISMATCH';
    end if;
    raise exception using errcode = 'P0001', message = 'WEILU_SANDBOX_SESSION_INVALID';
  end if;
  v_payload := jsonb_build_object(
    'targetType', p_target_type,
    'customerKey', p_customer_key,
    'siteId', p_site_id,
    'expectedProjectionVersion', p_expected_projection_version,
    'newValue', btrim(p_new_value),
    'reason', btrim(p_reason)
  );
  select command.* into v_existing
  from app.data_correction_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.identity_key <> v_identity.identity_key
      or v_existing.command_key <> 'propose'
      or v_existing.payload_snapshot <> v_payload then
      return query select null::jsonb, false, p_now,
        'WEILU_DATA_CORRECTION_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true,
      v_existing.completed_at, null::text;
    return;
  end if;
  if v_identity.identity_key <> 'sales' then
    return query select null::jsonb, false, p_now,
      'WEILU_DATA_CORRECTION_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  if p_target_type = 'customer_name' and p_site_id is null then
    select coalesce(profile.current_display_name, customer.display_name),
           profile.projection_version
    into v_original_value, v_projection_version
    from app.crm_customer_profiles profile
    join app.demo_customers customer
      on customer.sandbox_id = profile.sandbox_id
     and customer.customer_key = profile.customer_key
    where profile.sandbox_id = p_sandbox_id
      and profile.customer_key = p_customer_key
    for update of profile;
    v_affected_scope := jsonb_build_array(
      '当前客户资料投影', '后续新业务资料'
    );
  elsif p_target_type = 'site_address' and p_site_id is not null then
    select coalesce(site.current_address, site.address), site.projection_version
    into v_original_value, v_projection_version
    from app.crm_customer_sites site
    where site.sandbox_id = p_sandbox_id
      and site.customer_key = p_customer_key
      and site.id = p_site_id
    for update;
    if found and not exists (
      select 1 from app.installation_projects project
      where project.sandbox_id = p_sandbox_id
        and project.customer_key = p_customer_key
        and project.site_id = p_site_id
        and project.status = 'completed'
    ) then
      return query select null::jsonb, false, p_now,
        'WEILU_DATA_CORRECTION_TARGET_INVALID'::text;
      return;
    end if;
    v_affected_scope := jsonb_build_array(
      '当前站点资料投影', '后续新业务资料'
    );
  else
    return query select null::jsonb, false, p_now,
      'WEILU_DATA_CORRECTION_TARGET_INVALID'::text;
    return;
  end if;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_DATA_CORRECTION_NOT_FOUND'::text;
    return;
  end if;
  if v_projection_version <> p_expected_projection_version then
    return query select null::jsonb, false, p_now,
      'WEILU_OBJECT_VERSION_MISMATCH'::text;
    return;
  end if;
  if nullif(btrim(p_new_value), '') is null
    or btrim(p_new_value) = v_original_value then
    return query select null::jsonb, false, p_now,
      'WEILU_DATA_CORRECTION_TARGET_INVALID'::text;
    return;
  end if;
  select 'DCR-' || to_char(p_now at time zone 'Asia/Shanghai', 'YYYYMMDD')
    || '-' || lpad((count(*) + 1)::text, 3, '0')
  into v_reference
  from app.data_corrections correction
  where correction.sandbox_id = p_sandbox_id;
  insert into app.data_corrections (
    sandbox_id, id, reference, target_type, customer_key, site_id,
    target_projection_version, original_value, new_value, reason,
    affected_scope, proposed_by_identity_key, proposed_at
  ) values (
    p_sandbox_id, v_correction_id, v_reference, p_target_type,
    p_customer_key, p_site_id, v_projection_version, v_original_value,
    btrim(p_new_value), btrim(p_reason), v_affected_scope,
    v_identity.identity_key, p_now
  );
  insert into app.data_correction_events (
    sandbox_id, correction_id, event_key, summary, actor_key, occurred_at
  ) values (
    p_sandbox_id, v_correction_id, 'correction-proposed',
    '销售提出资料更正；原始业务事实保持不变。',
    v_identity.identity_key, p_now
  );
  insert into app.data_correction_audit_events (
    sandbox_id, correction_id, identity_key, role_snapshot, action_key,
    outcome, after_snapshot, correlation_number, idempotency_key, occurred_at
  ) values (
    p_sandbox_id, v_correction_id, v_identity.identity_key,
    v_identity.role_key, 'propose', 'allowed', v_payload,
    'DCR-A-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
    p_idempotency_key, p_now
  );
  v_result := jsonb_build_object(
    'correction', app.data_correction_json(p_sandbox_id, v_correction_id)
  );
  insert into app.data_correction_command_records (
    sandbox_id, idempotency_key, correction_id, identity_key, command_key,
    payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_correction_id,
    v_identity.identity_key, 'propose', v_payload, v_result, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

create function app.execute_data_correction_command(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_correction_id uuid,
  p_expected_version integer,
  p_idempotency_key uuid,
  p_command_key text,
  p_payload jsonb,
  p_now timestamptz
)
returns table (
  result_snapshot jsonb,
  replayed boolean,
  completed_at timestamptz,
  error_code text
)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_correction app.data_corrections%rowtype;
  v_existing app.data_correction_command_records%rowtype;
  v_command_payload jsonb;
  v_projection_version integer;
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
    if exists (
      select 1 from app.sandbox_sessions session
      where session.sandbox_id = p_sandbox_id
        and session.token_hash = p_session_token_hash
        and session.expires_at > p_now
    ) then
      raise exception using errcode = 'P0001', message = 'WEILU_IDENTITY_REVISION_MISMATCH';
    end if;
    raise exception using errcode = 'P0001', message = 'WEILU_SANDBOX_SESSION_INVALID';
  end if;
  v_command_payload := jsonb_build_object(
    'correctionId', p_correction_id,
    'expectedVersion', p_expected_version,
    'commandKey', p_command_key,
    'payload', p_payload
  );
  select command.* into v_existing
  from app.data_correction_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.identity_key <> v_identity.identity_key
      or v_existing.payload_snapshot <> v_command_payload then
      return query select null::jsonb, false, p_now,
        'WEILU_DATA_CORRECTION_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true,
      v_existing.completed_at, null::text;
    return;
  end if;
  select correction.* into v_correction
  from app.data_corrections correction
  where correction.sandbox_id = p_sandbox_id
    and correction.id = p_correction_id
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_DATA_CORRECTION_NOT_FOUND'::text;
    return;
  end if;
  if v_identity.identity_key <> 'supervisor' then
    insert into app.data_correction_audit_events (
      sandbox_id, correction_id, identity_key, role_snapshot, action_key,
      outcome, reason_code, before_snapshot, correlation_number,
      idempotency_key, occurred_at
    ) values (
      p_sandbox_id, p_correction_id, v_identity.identity_key,
      v_identity.role_key, p_command_key, 'denied',
      'WEILU_DATA_CORRECTION_ACCESS_FORBIDDEN',
      jsonb_build_object(
        'status', v_correction.status,
        'stateVersion', v_correction.state_version
      ),
      'DCR-A-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
      p_idempotency_key, p_now
    );
    return query select null::jsonb, false, p_now,
      'WEILU_DATA_CORRECTION_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  if v_correction.state_version <> p_expected_version then
    return query select null::jsonb, false, p_now,
      'WEILU_OBJECT_VERSION_MISMATCH'::text;
    return;
  end if;
  if v_correction.status <> 'pending'
    or p_command_key not in ('approve', 'reject')
    or (p_command_key = 'reject'
      and nullif(btrim(p_payload ->> 'reason'), '') is null) then
    return query select null::jsonb, false, p_now,
      'WEILU_DATA_CORRECTION_STATE_INVALID'::text;
    return;
  end if;
  if v_correction.target_type = 'customer_name' then
    select profile.projection_version into v_projection_version
    from app.crm_customer_profiles profile
    where profile.sandbox_id = p_sandbox_id
      and profile.customer_key = v_correction.customer_key
    for update;
  else
    select site.projection_version into v_projection_version
    from app.crm_customer_sites site
    where site.sandbox_id = p_sandbox_id
      and site.id = v_correction.site_id
    for update;
  end if;
  if v_projection_version <> v_correction.target_projection_version then
    return query select null::jsonb, false, p_now,
      'WEILU_OBJECT_VERSION_MISMATCH'::text;
    return;
  end if;
  if p_command_key = 'approve' then
    if v_correction.target_type = 'customer_name' then
      update app.crm_customer_profiles profile
      set current_display_name = v_correction.new_value,
          projection_version = profile.projection_version + 1
      where profile.sandbox_id = p_sandbox_id
        and profile.customer_key = v_correction.customer_key;
    else
      update app.crm_customer_sites site
      set current_address = v_correction.new_value,
          projection_version = site.projection_version + 1
      where site.sandbox_id = p_sandbox_id and site.id = v_correction.site_id;
    end if;
  end if;
  update app.data_corrections correction
  set status = case when p_command_key = 'approve' then 'approved' else 'rejected' end,
      state_version = correction.state_version + 1,
      approved_by_identity_key = v_identity.identity_key,
      approved_at = p_now,
      rejection_reason = case when p_command_key = 'reject'
        then btrim(p_payload ->> 'reason') else null end
  where correction.sandbox_id = p_sandbox_id and correction.id = p_correction_id;
  insert into app.data_correction_events (
    sandbox_id, correction_id, event_key, summary, actor_key, occurred_at
  ) values (
    p_sandbox_id, p_correction_id,
    case when p_command_key = 'approve' then 'correction-approved' else 'correction-rejected' end,
    case when p_command_key = 'approve'
      then '主管批准资料更正；只更新当前有效资料投影。'
      else format('主管拒绝资料更正：%s', btrim(p_payload ->> 'reason')) end,
    v_identity.identity_key, p_now
  );
  insert into app.data_correction_audit_events (
    sandbox_id, correction_id, identity_key, role_snapshot, action_key,
    outcome, before_snapshot, after_snapshot, correlation_number,
    idempotency_key, occurred_at
  ) values (
    p_sandbox_id, p_correction_id, v_identity.identity_key,
    v_identity.role_key, p_command_key, 'allowed',
    jsonb_build_object('status', v_correction.status, 'stateVersion', v_correction.state_version),
    jsonb_build_object('status', case when p_command_key = 'approve' then 'approved' else 'rejected' end,
      'stateVersion', v_correction.state_version + 1),
    'DCR-A-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
    p_idempotency_key, p_now
  );
  v_result := jsonb_build_object(
    'correction', app.data_correction_json(p_sandbox_id, p_correction_id)
  );
  insert into app.data_correction_command_records (
    sandbox_id, idempotency_key, correction_id, identity_key, command_key,
    payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, p_correction_id,
    v_identity.identity_key, p_command_key, v_command_payload, v_result, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

create table app.installation_changes (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  id uuid not null,
  reference text not null,
  project_id uuid not null,
  target_project_version integer not null check (target_project_version > 0),
  state_version integer not null default 1 check (state_version > 0),
  status text not null default 'pending' check (
    status in ('pending', 'approved', 'rejected')
  ),
  original_contract_version_id uuid not null,
  original_survey_version_id uuid not null,
  replacement_survey_version_id uuid,
  original_scope jsonb not null,
  proposed_scope jsonb not null,
  reason text not null check (nullif(btrim(reason), '') is not null),
  affected_objects jsonb not null,
  requires_reinspection boolean not null,
  proposed_by_identity_key text not null,
  proposed_at timestamptz not null,
  finalized_at timestamptz,
  primary key (sandbox_id, id),
  constraint installation_changes_reference_unique unique (sandbox_id, reference),
  constraint installation_changes_project_fk
    foreign key (sandbox_id, project_id)
    references app.installation_projects (sandbox_id, id),
  constraint installation_changes_contract_version_fk
    foreign key (sandbox_id, original_contract_version_id)
    references app.installation_contract_versions (sandbox_id, id),
  constraint installation_changes_original_survey_fk
    foreign key (sandbox_id, original_survey_version_id)
    references app.survey_versions (sandbox_id, id),
  constraint installation_changes_replacement_survey_fk
    foreign key (sandbox_id, replacement_survey_version_id)
    references app.survey_versions (sandbox_id, id),
  constraint installation_changes_proposer_fk
    foreign key (sandbox_id, proposed_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint installation_changes_finalization_consistent check (
    (status = 'pending' and finalized_at is null)
    or (status in ('approved', 'rejected') and finalized_at is not null)
  )
);

create unique index installation_changes_one_pending_per_project
  on app.installation_changes (sandbox_id, project_id, target_project_version)
  where status = 'pending';

create table app.installation_change_decisions (
  sandbox_id uuid not null,
  id uuid not null,
  change_id uuid not null,
  party text not null check (party in ('customer', 'supervisor')),
  decision text not null check (decision in ('approved', 'rejected')),
  reason text,
  identity_key text not null,
  decided_at timestamptz not null,
  primary key (sandbox_id, id),
  unique (sandbox_id, change_id, party),
  constraint installation_change_decisions_change_fk
    foreign key (sandbox_id, change_id)
    references app.installation_changes (sandbox_id, id) on delete cascade,
  constraint installation_change_decisions_identity_fk
    foreign key (sandbox_id, identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint installation_change_decisions_reason_consistent check (
    (decision = 'approved' and reason is null)
    or (decision = 'rejected' and nullif(btrim(reason), '') is not null)
  )
);

create table app.installation_change_events (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  change_id uuid not null,
  event_key text not null,
  summary text not null,
  actor_key text,
  occurred_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint installation_change_events_change_fk
    foreign key (sandbox_id, change_id)
    references app.installation_changes (sandbox_id, id) on delete cascade,
  constraint installation_change_events_actor_fk
    foreign key (sandbox_id, actor_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
);

create table app.installation_change_audit_events (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  change_id uuid not null,
  project_id uuid not null,
  identity_key text not null,
  role_snapshot text not null,
  action_key text not null,
  outcome text not null check (outcome in ('allowed', 'denied')),
  reason_code text,
  before_snapshot jsonb,
  after_snapshot jsonb,
  correlation_number text not null,
  idempotency_key uuid,
  occurred_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint installation_change_audit_change_fk
    foreign key (sandbox_id, change_id)
    references app.installation_changes (sandbox_id, id) on delete cascade,
  constraint installation_change_audit_project_fk
    foreign key (sandbox_id, project_id)
    references app.installation_projects (sandbox_id, id)
);

create table app.installation_change_command_records (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  idempotency_key uuid not null,
  change_id uuid not null,
  identity_key text not null,
  command_key text not null,
  payload_snapshot jsonb not null,
  result_snapshot jsonb not null,
  completed_at timestamptz not null,
  primary key (sandbox_id, idempotency_key),
  constraint installation_change_commands_change_fk
    foreign key (sandbox_id, change_id)
    references app.installation_changes (sandbox_id, id) on delete cascade
);

alter table app.installation_changes enable row level security;
alter table app.installation_changes force row level security;
alter table app.installation_change_decisions enable row level security;
alter table app.installation_change_decisions force row level security;
alter table app.installation_change_events enable row level security;
alter table app.installation_change_events force row level security;
alter table app.installation_change_audit_events enable row level security;
alter table app.installation_change_audit_events force row level security;
alter table app.installation_change_command_records enable row level security;
alter table app.installation_change_command_records force row level security;

create policy installation_changes_current_sandbox on app.installation_changes
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy installation_change_decisions_current_sandbox on app.installation_change_decisions
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy installation_change_events_current_sandbox on app.installation_change_events
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy installation_change_audit_current_sandbox on app.installation_change_audit_events
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy installation_change_commands_current_sandbox on app.installation_change_command_records
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create function app.installation_change_json(
  p_sandbox_id uuid,
  p_change_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'id', change.id,
    'reference', change.reference,
    'project', jsonb_build_object(
      'id', project.id,
      'reference', project.reference,
      'customerKey', project.customer_key,
      'siteId', project.site_id
    ),
    'targetProjectVersion', change.target_project_version,
    'stateVersion', change.state_version,
    'status', change.status,
    'originalContractVersionId', change.original_contract_version_id,
    'originalScope', change.original_scope,
    'proposedScope', change.proposed_scope,
    'reason', change.reason,
    'affectedObjects', change.affected_objects,
    'requiresReinspection', change.requires_reinspection,
    'surveyRelationship', jsonb_build_object(
      'originalVersion', app.survey_version_json(
        change.sandbox_id,
        change.original_survey_version_id
      ),
      'replacementVersion', case
        when change.replacement_survey_version_id is null then null
        else app.survey_version_json(
          change.sandbox_id,
          change.replacement_survey_version_id
        )
      end
    ),
    'decisions', jsonb_build_object(
      'customer', (
        select jsonb_build_object(
          'decision', decision.decision,
          'reason', decision.reason,
          'identityKey', decision.identity_key,
          'displayName', actor.display_name,
          'decidedAt', decision.decided_at
        )
        from app.installation_change_decisions decision
        join app.sandbox_role_presets actor
          on actor.sandbox_id = decision.sandbox_id
         and actor.identity_key = decision.identity_key
        where decision.sandbox_id = change.sandbox_id
          and decision.change_id = change.id
          and decision.party = 'customer'
      ),
      'supervisor', (
        select jsonb_build_object(
          'decision', decision.decision,
          'reason', decision.reason,
          'identityKey', decision.identity_key,
          'displayName', actor.display_name,
          'decidedAt', decision.decided_at
        )
        from app.installation_change_decisions decision
        join app.sandbox_role_presets actor
          on actor.sandbox_id = decision.sandbox_id
         and actor.identity_key = decision.identity_key
        where decision.sandbox_id = change.sandbox_id
          and decision.change_id = change.id
          and decision.party = 'supervisor'
      )
    ),
    'proposedBy', jsonb_build_object(
      'identityKey', proposer.identity_key,
      'displayName', proposer.display_name,
      'role', proposer.role_key
    ),
    'proposedAt', change.proposed_at,
    'finalizedAt', change.finalized_at,
    'events', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', event.id,
        'eventKey', event.event_key,
        'summary', event.summary,
        'actorKey', event.actor_key,
        'occurredAt', event.occurred_at
      ) order by event.occurred_at, event.id), '[]'::jsonb)
      from app.installation_change_events event
      where event.sandbox_id = change.sandbox_id
        and event.change_id = change.id
    )
  )
  from app.installation_changes change
  join app.installation_projects project
    on project.sandbox_id = change.sandbox_id
   and project.id = change.project_id
  join app.sandbox_role_presets proposer
    on proposer.sandbox_id = change.sandbox_id
   and proposer.identity_key = change.proposed_by_identity_key
  where change.sandbox_id = p_sandbox_id and change.id = p_change_id
$$;

create function app.list_installation_changes(
  p_sandbox_id uuid,
  p_session_token_hash text
)
returns table (payload jsonb)
language plpgsql
stable
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity_key text;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  v_identity_key := app.installation_contract_session_identity(
    p_sandbox_id,
    p_session_token_hash
  );
  if v_identity_key not in ('sales', 'supervisor', 'customer_admin') then
    raise exception using errcode = 'P0001',
      message = 'WEILU_INSTALLATION_CHANGE_ACCESS_FORBIDDEN';
  end if;
  return query select jsonb_build_object(
    'changes', coalesce(jsonb_agg(
      app.installation_change_json(change.sandbox_id, change.id)
      order by change.proposed_at desc, change.id
    ), '[]'::jsonb)
  )
  from app.installation_changes change
  join app.installation_projects project
    on project.sandbox_id = change.sandbox_id
   and project.id = change.project_id
  where change.sandbox_id = p_sandbox_id
    and (
      v_identity_key in ('sales', 'supervisor')
      or exists (
        select 1
        from app.customer_portal_memberships membership
        join app.customer_portal_users portal_user
          on portal_user.sandbox_id = membership.sandbox_id
         and portal_user.id = membership.portal_user_id
        where membership.sandbox_id = change.sandbox_id
          and membership.customer_key = project.customer_key
          and membership.membership_role = 'customer_admin'
          and membership.status = 'active'
          and portal_user.identity_key = v_identity_key
      )
    );
end
$$;

alter function app.installation_project_json(uuid, uuid)
  rename to installation_project_acceptance_json;

create function app.installation_project_json(
  p_sandbox_id uuid,
  p_project_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select app.installation_project_acceptance_json(project.sandbox_id, project.id)
    || case when project.scope_projection is null then '{}'::jsonb else jsonb_build_object(
      'plannedDevices', project.scope_projection -> 'plannedDevices',
      'approvedLocation', project.scope_projection ->> 'location'
    ) end
  from app.installation_projects project
  where project.sandbox_id = p_sandbox_id and project.id = p_project_id
$$;

create function app.create_installation_change(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_project_id uuid,
  p_expected_project_version integer,
  p_idempotency_key uuid,
  p_proposed_model text,
  p_proposed_quantity integer,
  p_proposed_location text,
  p_reason text,
  p_now timestamptz
)
returns table (
  result_snapshot jsonb,
  replayed boolean,
  completed_at timestamptz,
  error_code text
)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_project app.installation_projects%rowtype;
  v_existing app.installation_change_command_records%rowtype;
  v_contract_version app.installation_contract_versions%rowtype;
  v_change_id uuid := gen_random_uuid();
  v_payload jsonb;
  v_original_model text;
  v_original_quantity integer;
  v_original_location text;
  v_current_model text;
  v_current_quantity integer;
  v_current_location text;
  v_requires_reinspection boolean;
  v_reference text;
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
    if exists (
      select 1 from app.sandbox_sessions session
      where session.sandbox_id = p_sandbox_id
        and session.token_hash = p_session_token_hash
        and session.expires_at > p_now
    ) then
      raise exception using errcode = 'P0001', message = 'WEILU_IDENTITY_REVISION_MISMATCH';
    end if;
    raise exception using errcode = 'P0001', message = 'WEILU_SANDBOX_SESSION_INVALID';
  end if;

  v_payload := jsonb_build_object(
    'projectId', p_project_id,
    'expectedProjectVersion', p_expected_project_version,
    'proposedModel', btrim(p_proposed_model),
    'proposedQuantity', p_proposed_quantity,
    'proposedLocation', btrim(p_proposed_location),
    'reason', btrim(p_reason)
  );
  select command.* into v_existing
  from app.installation_change_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.identity_key <> v_identity.identity_key
      or v_existing.command_key <> 'propose'
      or v_existing.payload_snapshot <> v_payload then
      return query select null::jsonb, false, p_now,
        'WEILU_INSTALLATION_CHANGE_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true,
      v_existing.completed_at, null::text;
    return;
  end if;

  select project.* into v_project
  from app.installation_projects project
  where project.sandbox_id = p_sandbox_id and project.id = p_project_id
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_INSTALLATION_CHANGE_NOT_FOUND'::text;
    return;
  end if;
  if v_identity.identity_key <> 'customer_admin'
    or not exists (
      select 1
      from app.customer_portal_memberships membership
      join app.customer_portal_users portal_user
        on portal_user.sandbox_id = membership.sandbox_id
       and portal_user.id = membership.portal_user_id
        where membership.sandbox_id = p_sandbox_id
        and membership.customer_key = v_project.customer_key
        and membership.membership_role = 'customer_admin'
        and membership.status = 'active'
        and portal_user.identity_key = v_identity.identity_key
    ) then
    return query select null::jsonb, false, p_now,
      'WEILU_INSTALLATION_CHANGE_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  if v_project.state_version <> p_expected_project_version then
    return query select null::jsonb, false, p_now,
      'WEILU_OBJECT_VERSION_MISMATCH'::text;
    return;
  end if;
  if v_project.status not in ('pending_schedule', 'scheduled') then
    return query select null::jsonb, false, p_now,
      'WEILU_INSTALLATION_CHANGE_STATE_INVALID'::text;
    return;
  end if;

  select version.* into strict v_contract_version
  from app.installation_contract_versions version
  where version.sandbox_id = p_sandbox_id
    and version.id = v_project.contract_version_id;
  select item.product_model, sum(item.quantity)::integer
  into v_original_model, v_original_quantity
  from app.installation_contract_items item
  where item.sandbox_id = p_sandbox_id
    and item.contract_version_id = v_project.contract_version_id
    and item.item_type = 'product'
  group by item.product_model
  order by item.product_model
  limit 1;
  v_current_model := coalesce(
    v_project.scope_projection #>> '{plannedDevices,0,productModel}',
    v_original_model
  );
  v_current_quantity := coalesce(
    (v_project.scope_projection #>> '{plannedDevices,0,quantity}')::integer,
    v_original_quantity
  );
  select site.name
  into v_original_location
  from app.crm_customer_sites site
  where site.sandbox_id = p_sandbox_id and site.id = v_project.site_id;
  v_current_location := coalesce(
    v_project.scope_projection ->> 'location',
    v_original_location
  );

  if p_proposed_quantity <= 0
    or nullif(btrim(p_proposed_model), '') is null
    or nullif(btrim(p_proposed_location), '') is null
    or (
      btrim(p_proposed_model) = v_current_model
      and p_proposed_quantity = v_current_quantity
      and btrim(p_proposed_location) = v_current_location
    ) then
    return query select null::jsonb, false, p_now,
      'WEILU_INSTALLATION_CHANGE_STATE_INVALID'::text;
    return;
  end if;

  v_requires_reinspection := btrim(p_proposed_model) <> v_current_model
    or p_proposed_quantity > v_current_quantity
    or btrim(p_proposed_location) <> v_current_location;
  select 'ICH-' || to_char(p_now at time zone 'Asia/Shanghai', 'YYYYMMDD')
    || '-' || lpad((count(*) + 1)::text, 3, '0')
  into v_reference
  from app.installation_changes change
  where change.sandbox_id = p_sandbox_id;

  insert into app.installation_changes (
    sandbox_id, id, reference, project_id, target_project_version,
    original_contract_version_id,
    original_survey_version_id, original_scope, proposed_scope, reason,
    affected_objects, requires_reinspection, proposed_by_identity_key,
    proposed_at
  ) values (
    p_sandbox_id, v_change_id, v_reference, p_project_id,
    v_project.state_version,
    v_project.contract_version_id, v_contract_version.survey_version_id,
    jsonb_build_object(
      'productModel', v_original_model,
      'quantity', v_original_quantity,
      'location', v_original_location
    ),
    jsonb_build_object(
      'productModel', btrim(p_proposed_model),
      'quantity', p_proposed_quantity,
      'location', btrim(p_proposed_location)
    ),
    btrim(p_reason),
    jsonb_build_array(
      jsonb_build_object('type', 'installation_project', 'id', v_project.id, 'reference', v_project.reference),
      jsonb_build_object('type', 'installation_contract_version', 'id', v_project.contract_version_id),
      jsonb_build_object('type', 'site', 'id', v_project.site_id)
    ),
    v_requires_reinspection, v_identity.identity_key, p_now
  );
  insert into app.installation_change_events (
    sandbox_id, change_id, event_key, summary, actor_key, occurred_at
  ) values (
    p_sandbox_id, v_change_id, 'change-proposed',
    '客户管理员提出安装范围变更；原合同版本保持不可变。',
    v_identity.identity_key, p_now
  );
  insert into app.installation_change_audit_events (
    sandbox_id, change_id, project_id, identity_key, role_snapshot,
    action_key, outcome, after_snapshot, correlation_number,
    idempotency_key, occurred_at
  ) values (
    p_sandbox_id, v_change_id, p_project_id, v_identity.identity_key,
    v_identity.role_key, 'propose', 'allowed', v_payload,
    'ICH-A-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
    p_idempotency_key, p_now
  );
  v_result := jsonb_build_object(
    'change', app.installation_change_json(p_sandbox_id, v_change_id)
  );
  insert into app.installation_change_command_records (
    sandbox_id, idempotency_key, change_id, identity_key, command_key,
    payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_change_id, v_identity.identity_key,
    'propose', v_payload, v_result, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

create function app.execute_installation_change_command(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_change_id uuid,
  p_expected_version integer,
  p_idempotency_key uuid,
  p_command_key text,
  p_payload jsonb,
  p_now timestamptz
)
returns table (
  result_snapshot jsonb,
  replayed boolean,
  completed_at timestamptz,
  error_code text
)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_change app.installation_changes%rowtype;
  v_project app.installation_projects%rowtype;
  v_existing app.installation_change_command_records%rowtype;
  v_command_payload jsonb;
  v_party text;
  v_decision text;
  v_replacement app.survey_versions%rowtype;
  v_customer_approved boolean;
  v_supervisor_approved boolean;
  v_approved boolean := false;
  v_rejected boolean := false;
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
    if exists (
      select 1 from app.sandbox_sessions session
      where session.sandbox_id = p_sandbox_id
        and session.token_hash = p_session_token_hash
        and session.expires_at > p_now
    ) then
      raise exception using errcode = 'P0001', message = 'WEILU_IDENTITY_REVISION_MISMATCH';
    end if;
    raise exception using errcode = 'P0001', message = 'WEILU_SANDBOX_SESSION_INVALID';
  end if;
  v_command_payload := jsonb_build_object(
    'changeId', p_change_id,
    'expectedVersion', p_expected_version,
    'commandKey', p_command_key,
    'payload', p_payload
  );
  select command.* into v_existing
  from app.installation_change_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.identity_key <> v_identity.identity_key
      or v_existing.payload_snapshot <> v_command_payload then
      return query select null::jsonb, false, p_now,
        'WEILU_INSTALLATION_CHANGE_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true,
      v_existing.completed_at, null::text;
    return;
  end if;
  select change.* into v_change
  from app.installation_changes change
  where change.sandbox_id = p_sandbox_id and change.id = p_change_id
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_INSTALLATION_CHANGE_NOT_FOUND'::text;
    return;
  end if;
  select project.* into strict v_project
  from app.installation_projects project
  where project.sandbox_id = p_sandbox_id and project.id = v_change.project_id
  for update;

  if p_command_key = 'link-survey' then
    if v_identity.identity_key <> 'supervisor' then
      insert into app.installation_change_audit_events (
        sandbox_id, change_id, project_id, identity_key, role_snapshot,
        action_key, outcome, reason_code, before_snapshot,
        correlation_number, idempotency_key, occurred_at
      ) values (
        p_sandbox_id, p_change_id, v_change.project_id,
        v_identity.identity_key, v_identity.role_key, p_command_key, 'denied',
        'WEILU_INSTALLATION_CHANGE_ACCESS_FORBIDDEN',
        jsonb_build_object('status', v_change.status, 'stateVersion', v_change.state_version),
        'ICH-A-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
        p_idempotency_key, p_now
      );
      return query select null::jsonb, false, p_now,
        'WEILU_INSTALLATION_CHANGE_ACCESS_FORBIDDEN'::text;
      return;
    end if;
  elsif p_command_key in ('customer-confirm', 'customer-reject') then
    v_party := 'customer';
    v_decision := case when p_command_key = 'customer-reject'
      then 'rejected' else 'approved' end;
    if v_identity.identity_key <> 'customer_admin'
      or not exists (
        select 1
        from app.customer_portal_memberships membership
        join app.customer_portal_users portal_user
          on portal_user.sandbox_id = membership.sandbox_id
         and portal_user.id = membership.portal_user_id
      where membership.sandbox_id = p_sandbox_id
          and membership.customer_key = v_project.customer_key
          and membership.membership_role = 'customer_admin'
          and membership.status = 'active'
          and portal_user.identity_key = v_identity.identity_key
      ) then
      insert into app.installation_change_audit_events (
        sandbox_id, change_id, project_id, identity_key, role_snapshot,
        action_key, outcome, reason_code, before_snapshot,
        correlation_number, idempotency_key, occurred_at
      ) values (
        p_sandbox_id, p_change_id, v_change.project_id,
        v_identity.identity_key, v_identity.role_key, p_command_key, 'denied',
        'WEILU_INSTALLATION_CHANGE_ACCESS_FORBIDDEN',
        jsonb_build_object('status', v_change.status, 'stateVersion', v_change.state_version),
        'ICH-A-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
        p_idempotency_key, p_now
      );
      return query select null::jsonb, false, p_now,
        'WEILU_INSTALLATION_CHANGE_ACCESS_FORBIDDEN'::text;
      return;
    end if;
  elsif p_command_key in ('supervisor-approve', 'supervisor-reject') then
    v_party := 'supervisor';
    v_decision := case when p_command_key = 'supervisor-reject'
      then 'rejected' else 'approved' end;
    if v_identity.identity_key <> 'supervisor' then
      insert into app.installation_change_audit_events (
        sandbox_id, change_id, project_id, identity_key, role_snapshot,
        action_key, outcome, reason_code, before_snapshot,
        correlation_number, idempotency_key, occurred_at
      ) values (
        p_sandbox_id, p_change_id, v_change.project_id,
        v_identity.identity_key, v_identity.role_key, p_command_key, 'denied',
        'WEILU_INSTALLATION_CHANGE_ACCESS_FORBIDDEN',
        jsonb_build_object('status', v_change.status, 'stateVersion', v_change.state_version),
        'ICH-A-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
        p_idempotency_key, p_now
      );
      return query select null::jsonb, false, p_now,
        'WEILU_INSTALLATION_CHANGE_ACCESS_FORBIDDEN'::text;
      return;
    end if;
  else
    return query select null::jsonb, false, p_now,
      'WEILU_INSTALLATION_CHANGE_STATE_INVALID'::text;
    return;
  end if;
  if v_change.state_version <> p_expected_version then
    return query select null::jsonb, false, p_now,
      'WEILU_OBJECT_VERSION_MISMATCH'::text;
    return;
  end if;
  if v_change.status <> 'pending' then
    return query select null::jsonb, false, p_now,
      'WEILU_INSTALLATION_CHANGE_STATE_INVALID'::text;
    return;
  end if;
  if v_project.state_version <> v_change.target_project_version then
    return query select null::jsonb, false, p_now,
      'WEILU_OBJECT_VERSION_MISMATCH'::text;
    return;
  end if;
  if p_command_key <> 'link-survey' and exists (
      select 1 from app.installation_change_decisions decision
      where decision.sandbox_id = p_sandbox_id
        and decision.change_id = p_change_id
        and decision.party = v_party
    ) then
    return query select null::jsonb, false, p_now,
      'WEILU_INSTALLATION_CHANGE_STATE_INVALID'::text;
    return;
  end if;
  if p_command_key = 'link-survey' then
    if not v_change.requires_reinspection
      or v_change.replacement_survey_version_id is not null then
      return query select null::jsonb, false, p_now,
        'WEILU_INSTALLATION_CHANGE_STATE_INVALID'::text;
      return;
    end if;
    select version.* into v_replacement
    from app.survey_versions version
    join app.survey_tasks task
      on task.sandbox_id = version.sandbox_id
     and task.id = version.task_id
    where version.sandbox_id = p_sandbox_id
      and version.id = (p_payload ->> 'surveyVersionId')::uuid
      and version.id <> v_change.original_survey_version_id
      and version.corrects_version_id = v_change.original_survey_version_id
      and version.revision_kind = 'reinspection'
      and version.result = 'installable'
      and task.customer_key = v_project.customer_key
      and task.site_id = v_project.site_id;
    if not found then
      return query select null::jsonb, false, p_now,
        'WEILU_INSTALLATION_CHANGE_SURVEY_INVALID'::text;
      return;
    end if;
    update app.installation_changes change
    set replacement_survey_version_id = v_replacement.id,
        state_version = change.state_version + 1
    where change.sandbox_id = p_sandbox_id and change.id = p_change_id;
  elsif v_decision = 'rejected'
    and nullif(btrim(p_payload ->> 'reason'), '') is null then
    return query select null::jsonb, false, p_now,
      'WEILU_INSTALLATION_CHANGE_STATE_INVALID'::text;
    return;
  end if;

  if p_command_key <> 'link-survey' then
    insert into app.installation_change_decisions (
      sandbox_id, id, change_id, party, decision, reason, identity_key, decided_at
    ) values (
      p_sandbox_id, gen_random_uuid(), p_change_id, v_party, v_decision,
      case when v_decision = 'rejected' then btrim(p_payload ->> 'reason') else null end,
      v_identity.identity_key, p_now
    );
    update app.installation_changes change
    set state_version = change.state_version + 1
    where change.sandbox_id = p_sandbox_id and change.id = p_change_id;
    if v_decision = 'rejected' then
      update app.installation_changes change
      set status = 'rejected', finalized_at = p_now
      where change.sandbox_id = p_sandbox_id and change.id = p_change_id;
      v_rejected := true;
    end if;
  end if;
  select
    exists (
      select 1 from app.installation_change_decisions decision
      where decision.sandbox_id = p_sandbox_id
        and decision.change_id = p_change_id
        and decision.party = 'customer'
        and decision.decision = 'approved'
    ),
    exists (
      select 1 from app.installation_change_decisions decision
      where decision.sandbox_id = p_sandbox_id
        and decision.change_id = p_change_id
        and decision.party = 'supervisor'
        and decision.decision = 'approved'
    )
  into v_customer_approved, v_supervisor_approved;
  if not v_rejected and v_customer_approved and v_supervisor_approved
    and (not v_change.requires_reinspection
      or v_change.replacement_survey_version_id is not null
      or v_replacement.id is not null) then
    update app.installation_changes change
    set status = 'approved', finalized_at = p_now
    where change.sandbox_id = p_sandbox_id and change.id = p_change_id;
    update app.installation_projects project
    set scope_projection = jsonb_build_object(
          'plannedDevices', jsonb_build_array(jsonb_build_object(
            'productModel', v_change.proposed_scope ->> 'productModel',
            'quantity', (v_change.proposed_scope ->> 'quantity')::integer
          )),
          'location', v_change.proposed_scope ->> 'location',
          'sourceChangeId', p_change_id
        ),
        state_version = project.state_version + 1
    where project.sandbox_id = p_sandbox_id
      and project.id = v_change.project_id
      and project.state_version = v_change.target_project_version;
    if not found then
      raise exception using errcode = 'P0001',
        message = 'WEILU_OBJECT_VERSION_MISMATCH';
    end if;
    v_approved := true;
  end if;
  insert into app.installation_change_events (
    sandbox_id, change_id, event_key, summary, actor_key, occurred_at
  ) values (
    p_sandbox_id, p_change_id,
    case
      when v_approved then 'change-approved'
      when v_rejected then 'change-rejected'
      else 'change-party-approved'
    end,
    case when v_approved
      then '客户管理员与主管分别确认；当前安装范围投影已更新，原合同保持不可变。'
      when v_rejected then format(
        '%s拒绝安装变更：%s',
        case when v_party = 'customer' then '客户管理员' else '主管' end,
        btrim(p_payload ->> 'reason')
      )
      else case
        when p_command_key = 'link-survey'
          then '新的可安装勘察版本已关联，等待双方决定齐全。'
        when v_party = 'customer'
        then '客户管理员已确认变更，等待主管决定。'
        else '主管已确认变更，等待客户管理员决定。'
      end
    end,
    v_identity.identity_key, p_now
  );
  insert into app.installation_change_audit_events (
    sandbox_id, change_id, project_id, identity_key, role_snapshot,
    action_key, outcome, before_snapshot, after_snapshot,
    correlation_number, idempotency_key, occurred_at
  ) values (
    p_sandbox_id, p_change_id, v_change.project_id, v_identity.identity_key,
    v_identity.role_key, p_command_key, 'allowed',
    jsonb_build_object('status', v_change.status, 'stateVersion', v_change.state_version),
    jsonb_build_object('status', case
        when v_approved then 'approved'
        when v_rejected then 'rejected'
        else 'pending'
      end,
      'stateVersion', v_change.state_version + 1),
    'ICH-A-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
    p_idempotency_key, p_now
  );
  v_result := jsonb_build_object(
    'change', app.installation_change_json(p_sandbox_id, p_change_id),
    'project', case when v_approved
      then app.installation_project_json(p_sandbox_id, v_change.project_id)
      else null
    end
  );
  insert into app.installation_change_command_records (
    sandbox_id, idempotency_key, change_id, identity_key, command_key,
    payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, p_change_id, v_identity.identity_key,
    p_command_key, v_command_payload, v_result, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

create or replace function app.installation_project_technical_complete(
  p_sandbox_id uuid,
  p_project_id uuid
)
returns boolean
language plpgsql
stable
security invoker
set search_path = app, pg_temp
as $$
declare
  v_project app.installation_projects%rowtype;
  v_planned_count integer;
  v_projected_model text;
  v_registered_count integer;
  v_project_test app.installation_project_test_versions%rowtype;
begin
  select project.* into v_project
  from app.installation_projects project
  where project.sandbox_id = p_sandbox_id and project.id = p_project_id;
  if not found then return false; end if;

  if v_project.scope_projection is not null then
    v_planned_count := coalesce(
      (v_project.scope_projection #>> '{plannedDevices,0,quantity}')::integer,
      0
    );
    v_projected_model := nullif(
      v_project.scope_projection #>> '{plannedDevices,0,productModel}',
      ''
    );
  else
    select coalesce(sum(item.quantity), 0)::integer into v_planned_count
    from app.installation_contract_items item
    where item.sandbox_id = p_sandbox_id
      and item.contract_version_id = v_project.contract_version_id
      and item.item_type = 'product';
  end if;

  select count(*)::integer into v_registered_count
  from app.installation_devices device
  where device.sandbox_id = p_sandbox_id and device.project_id = p_project_id;
  if v_planned_count = 0 or v_registered_count <> v_planned_count then
    return false;
  end if;
  if v_projected_model is not null and exists (
    select 1
    from app.installation_devices device
    where device.sandbox_id = p_sandbox_id
      and device.project_id = p_project_id
      and device.product_model <> v_projected_model
  ) then
    return false;
  end if;
  if exists (
    select 1
    from app.installation_devices device
    left join lateral (
      select version.*
      from app.installation_test_versions version
      where version.sandbox_id = device.sandbox_id
        and version.device_id = device.id
      order by version.version_number desc
      limit 1
    ) latest on true
    where device.sandbox_id = p_sandbox_id
      and device.project_id = p_project_id
      and (
        latest.id is null
        or latest.nameplate_check <> 'passed'
        or latest.wiring_check <> 'passed'
        or latest.protection_check <> 'passed'
        or latest.grounding_check <> 'passed'
        or latest.power_on_self_test <> 'passed'
        or latest.charging_start_check <> 'passed'
        or latest.charging_stop_check <> 'passed'
        or latest.abnormal_stop_check <> 'passed'
        or latest.access_control_check <> 'passed'
      )
  ) then
    return false;
  end if;
  select version.* into v_project_test
  from app.installation_project_test_versions version
  where version.sandbox_id = p_sandbox_id
    and version.project_id = p_project_id
  order by version.version_number desc
  limit 1;
  return found
    and v_project_test.site_restoration_check = 'passed'
    and v_project_test.labels_check = 'passed'
    and v_project_test.user_instructions_check = 'passed';
end
$$;

alter function app.execute_installation_project_delivery_command(
  uuid, text, integer, uuid, integer, uuid, text, jsonb, timestamptz
) rename to execute_installation_project_contract_scope_command;

create function app.execute_installation_project_delivery_command(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_project_id uuid,
  p_expected_version integer,
  p_idempotency_key uuid,
  p_command_key text,
  p_payload jsonb,
  p_now timestamptz
)
returns table (
  result_snapshot jsonb,
  replayed boolean,
  completed_at timestamptz,
  error_code text
)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_project app.installation_projects%rowtype;
  v_existing app.installation_project_command_records%rowtype;
  v_command_payload jsonb;
  v_result jsonb;
  v_planned_model text;
  v_planned_quantity integer;
  v_registered_quantity integer;
  v_device_id uuid;
  v_is_current_engineer boolean;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  if p_command_key <> 'register-device' or not exists (
    select 1
    from app.installation_projects project
    where project.sandbox_id = p_sandbox_id
      and project.id = p_project_id
      and project.scope_projection is not null
  ) then
    return query select *
    from app.execute_installation_project_contract_scope_command(
      p_sandbox_id, p_session_token_hash, p_identity_revision,
      p_project_id, p_expected_version, p_idempotency_key,
      p_command_key, p_payload, p_now
    );
    return;
  end if;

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
    if exists (
      select 1 from app.sandbox_sessions session
      where session.sandbox_id = p_sandbox_id
        and session.token_hash = p_session_token_hash
        and session.expires_at > p_now
    ) then
      raise exception using errcode = 'P0001', message = 'WEILU_IDENTITY_REVISION_MISMATCH';
    end if;
    raise exception using errcode = 'P0001', message = 'WEILU_SANDBOX_SESSION_INVALID';
  end if;

  select project.* into v_project
  from app.installation_projects project
  where project.sandbox_id = p_sandbox_id and project.id = p_project_id
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_INSTALLATION_PROJECT_NOT_FOUND'::text;
    return;
  end if;
  v_command_payload := jsonb_build_object(
    'projectId', p_project_id,
    'expectedVersion', p_expected_version,
    'commandKey', p_command_key,
    'payload', p_payload
  );
  select command.* into v_existing
  from app.installation_project_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.identity_key <> v_identity.identity_key
      or v_existing.payload_snapshot <> v_command_payload then
      return query select null::jsonb, false, p_now,
        'WEILU_INSTALLATION_PROJECT_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true,
      v_existing.completed_at, null::text;
    return;
  end if;

  select exists (
    select 1
    from app.installation_project_assignments assignment
    join app.survey_engineers engineer
      on engineer.sandbox_id = assignment.sandbox_id
     and engineer.engineer_key = assignment.engineer_key
    where assignment.sandbox_id = p_sandbox_id
      and assignment.project_id = p_project_id
      and assignment.is_current
      and engineer.identity_key = v_identity.identity_key
  ) into v_is_current_engineer;
  if not v_is_current_engineer then
    insert into app.installation_project_audit_events (
      sandbox_id, project_id, identity_key, role_snapshot, action_key, outcome,
      reason_code, before_snapshot, correlation_number, idempotency_key, occurred_at
    ) values (
      p_sandbox_id, p_project_id, v_identity.identity_key, v_identity.role_key,
      p_command_key, 'denied', 'current_engineer_required',
      jsonb_build_object(
        'status', v_project.status,
        'stateVersion', v_project.state_version
      ),
      'IPA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
      p_idempotency_key, p_now
    );
    return query select null::jsonb, false, p_now,
      'WEILU_INSTALLATION_PROJECT_CURRENT_ENGINEER_REQUIRED'::text;
    return;
  end if;
  if exists (
    select 1 from app.installation_devices device
    where device.sandbox_id = p_sandbox_id
      and device.manufacturer_key = 'mock-charge'
      and device.serial_number_normalized = upper(
        regexp_replace(btrim(p_payload ->> 'serialNumber'), E'\\s+', '', 'g')
      )
  ) then
    return query select null::jsonb, false, p_now,
      'WEILU_INSTALLATION_DEVICE_SERIAL_CONFLICT'::text;
    return;
  end if;
  if v_project.state_version <> p_expected_version then
    raise exception using errcode = 'P0001', message = 'WEILU_OBJECT_VERSION_MISMATCH';
  end if;
  if v_project.status not in ('installing', 'remediation') then
    return query select null::jsonb, false, p_now,
      'WEILU_INSTALLATION_PROJECT_STATE_INVALID'::text;
    return;
  end if;
  if nullif(btrim(p_payload ->> 'productModel'), '') is null
    or nullif(btrim(p_payload ->> 'serialNumber'), '') is null
    or nullif(btrim(p_payload ->> 'location'), '') is null
    or nullif(btrim(p_payload ->> 'nameplateReference'), '') is null then
    return query select null::jsonb, false, p_now,
      'WEILU_INSTALLATION_DEVICE_INVALID'::text;
    return;
  end if;

  v_planned_model := v_project.scope_projection #>> '{plannedDevices,0,productModel}';
  v_planned_quantity := coalesce(
    (v_project.scope_projection #>> '{plannedDevices,0,quantity}')::integer,
    0
  );
  if v_planned_model is null
    or v_planned_model <> btrim(p_payload ->> 'productModel') then
    return query select null::jsonb, false, p_now,
      'WEILU_INSTALLATION_DEVICE_MODEL_INVALID'::text;
    return;
  end if;
  select count(*)::integer into v_registered_quantity
  from app.installation_devices device
  where device.sandbox_id = p_sandbox_id
    and device.project_id = p_project_id
    and device.product_model = v_planned_model;
  if v_planned_quantity = 0 or v_registered_quantity >= v_planned_quantity then
    return query select null::jsonb, false, p_now,
      'WEILU_INSTALLATION_DEVICE_QUANTITY_EXCEEDED'::text;
    return;
  end if;

  v_device_id := gen_random_uuid();
  begin
    insert into app.installation_devices (
      sandbox_id, id, project_id, product_model, serial_number,
      serial_number_normalized, location, nameplate_reference,
      registered_by_identity_key, registered_at
    ) values (
      p_sandbox_id, v_device_id, p_project_id,
      v_planned_model, btrim(p_payload ->> 'serialNumber'),
      upper(regexp_replace(btrim(p_payload ->> 'serialNumber'), E'\\s+', '', 'g')),
      btrim(p_payload ->> 'location'), btrim(p_payload ->> 'nameplateReference'),
      v_identity.identity_key, p_now
    );
  exception when unique_violation then
    return query select null::jsonb, false, p_now,
      'WEILU_INSTALLATION_DEVICE_SERIAL_CONFLICT'::text;
    return;
  end;
  update app.installation_projects project
  set state_version = project.state_version + 1
  where project.sandbox_id = p_sandbox_id and project.id = p_project_id;
  v_result := app.installation_project_json(p_sandbox_id, p_project_id);
  insert into app.installation_project_timeline_events (
    sandbox_id, project_id, event_key, summary, actor_key, visibility, occurred_at
  ) values (
    p_sandbox_id, p_project_id, 'device-registered',
    format('现场登记待验收设备 %s。', btrim(p_payload ->> 'serialNumber')),
    v_identity.identity_key, 'internal', p_now
  );
  insert into app.installation_project_audit_events (
    sandbox_id, project_id, identity_key, role_snapshot, action_key, outcome,
    before_snapshot, after_snapshot, correlation_number, idempotency_key, occurred_at
  ) values (
    p_sandbox_id, p_project_id, v_identity.identity_key, v_identity.role_key,
    p_command_key, 'allowed',
    jsonb_build_object('status', v_project.status, 'stateVersion', v_project.state_version),
    jsonb_build_object('status', v_result -> 'status', 'stateVersion', v_result -> 'stateVersion'),
    'IPA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
    p_idempotency_key, p_now
  );
  insert into app.installation_project_command_records (
    sandbox_id, idempotency_key, project_id, identity_key, command_key,
    payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, p_project_id, v_identity.identity_key,
    p_command_key, v_command_payload, v_result, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

alter function app.execute_installation_project_command(
  uuid, text, integer, uuid, integer, uuid, text, jsonb, timestamptz
) rename to execute_installation_project_prechange_command;

create function app.execute_installation_project_command(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_project_id uuid,
  p_expected_version integer,
  p_idempotency_key uuid,
  p_command_key text,
  p_payload jsonb,
  p_now timestamptz
)
returns table (
  result_snapshot jsonb,
  replayed boolean,
  completed_at timestamptz,
  error_code text
)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  if p_command_key = 'register-device' then
    return query select *
    from app.execute_installation_project_delivery_command(
      p_sandbox_id, p_session_token_hash, p_identity_revision,
      p_project_id, p_expected_version, p_idempotency_key,
      p_command_key, p_payload, p_now
    );
    return;
  end if;
  return query select *
  from app.execute_installation_project_prechange_command(
    p_sandbox_id, p_session_token_hash, p_identity_revision,
    p_project_id, p_expected_version, p_idempotency_key,
    p_command_key, p_payload, p_now
  );
end
$$;

revoke all on app.installation_changes from public;
revoke all on app.installation_change_decisions from public;
revoke all on app.installation_change_events from public;
revoke all on app.installation_change_audit_events from public;
revoke all on app.installation_change_command_records from public;
revoke all on function app.installation_change_json(uuid, uuid) from public;
revoke all on function app.list_installation_changes(uuid, text) from public;
revoke all on function app.installation_project_json(uuid, uuid) from public;
revoke all on function app.create_installation_change(uuid, text, integer, uuid, integer, uuid, text, integer, text, text, timestamptz) from public;
revoke all on function app.execute_installation_change_command(uuid, text, integer, uuid, integer, uuid, text, jsonb, timestamptz) from public;
revoke all on function app.execute_installation_project_contract_scope_command(uuid, text, integer, uuid, integer, uuid, text, jsonb, timestamptz) from public;
revoke all on function app.execute_installation_project_delivery_command(uuid, text, integer, uuid, integer, uuid, text, jsonb, timestamptz) from public;
revoke all on function app.execute_installation_project_prechange_command(uuid, text, integer, uuid, integer, uuid, text, jsonb, timestamptz) from public;
revoke all on function app.execute_installation_project_command(uuid, text, integer, uuid, integer, uuid, text, jsonb, timestamptz) from public;

grant select, insert, update on app.installation_changes to weilu_app;
grant select, insert on app.installation_change_decisions to weilu_app;
grant select, insert on app.installation_change_events to weilu_app;
grant select, insert on app.installation_change_audit_events to weilu_app;
grant select, insert on app.installation_change_command_records to weilu_app;
grant update (scope_projection, state_version) on app.installation_projects to weilu_app;
grant execute on function app.installation_change_json(uuid, uuid) to weilu_app;
grant execute on function app.list_installation_changes(uuid, text) to weilu_app;
grant execute on function app.installation_project_json(uuid, uuid) to weilu_app;
grant execute on function app.create_installation_change(uuid, text, integer, uuid, integer, uuid, text, integer, text, text, timestamptz) to weilu_app;
grant execute on function app.execute_installation_change_command(uuid, text, integer, uuid, integer, uuid, text, jsonb, timestamptz) to weilu_app;
grant execute on function app.execute_installation_project_contract_scope_command(uuid, text, integer, uuid, integer, uuid, text, jsonb, timestamptz) to weilu_app;
grant execute on function app.execute_installation_project_delivery_command(uuid, text, integer, uuid, integer, uuid, text, jsonb, timestamptz) to weilu_app;
grant execute on function app.execute_installation_project_prechange_command(uuid, text, integer, uuid, integer, uuid, text, jsonb, timestamptz) to weilu_app;
grant execute on function app.execute_installation_project_command(uuid, text, integer, uuid, integer, uuid, text, jsonb, timestamptz) to weilu_app;

revoke all on app.data_corrections from public;
revoke all on app.data_correction_events from public;
revoke all on app.data_correction_audit_events from public;
revoke all on app.data_correction_command_records from public;
revoke all on function app.crm_customer_json(uuid, text) from public;
revoke all on function app.crm_site_json(uuid, uuid) from public;
revoke all on function app.data_correction_json(uuid, uuid) from public;
revoke all on function app.list_data_corrections(uuid, text) from public;
revoke all on function app.create_data_correction(uuid, text, integer, text, text, uuid, integer, uuid, text, text, timestamptz) from public;
revoke all on function app.execute_data_correction_command(uuid, text, integer, uuid, integer, uuid, text, jsonb, timestamptz) from public;

grant update (current_display_name, projection_version)
  on app.crm_customer_profiles to weilu_app;
grant update (current_address, projection_version)
  on app.crm_customer_sites to weilu_app;
grant select, insert, update on app.data_corrections to weilu_app;
grant select, insert on app.data_correction_events to weilu_app;
grant select, insert on app.data_correction_audit_events to weilu_app;
grant select, insert on app.data_correction_command_records to weilu_app;
grant execute on function app.crm_customer_json(uuid, text) to weilu_app;
grant execute on function app.crm_site_json(uuid, uuid) to weilu_app;
grant execute on function app.data_correction_json(uuid, uuid) to weilu_app;
grant execute on function app.list_data_corrections(uuid, text) to weilu_app;
grant execute on function app.create_data_correction(uuid, text, integer, text, text, uuid, integer, uuid, text, text, timestamptz) to weilu_app;
grant execute on function app.execute_data_correction_command(uuid, text, integer, uuid, integer, uuid, text, jsonb, timestamptz) to weilu_app;
