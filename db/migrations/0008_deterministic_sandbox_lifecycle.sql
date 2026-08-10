do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'weilu_cleanup') then
    create role weilu_cleanup
      nologin
      nosuperuser
      nocreatedb
      nocreaterole
      noinherit
      nobypassrls;
  end if;
end
$$;

create or replace function app.demo_seed_snapshot(p_anchor_at timestamptz)
returns jsonb
language sql
immutable
security invoker
set search_path = app, pg_temp
as $$
  with dates as (
    select
      to_char(
        (p_anchor_at at time zone 'Asia/Shanghai')::date - 181,
        'YYYYMMDD'
      ) as lead_date,
      to_char(
        (p_anchor_at at time zone 'Asia/Shanghai')::date - 173,
        'YYYYMMDD'
      ) as contract_date,
      to_char(
        (p_anchor_at at time zone 'Asia/Shanghai')::date - 1,
        'YYYYMMDD'
      ) as current_event_date
  )
  select jsonb_build_object(
    'version', 'sandbox-v1',
    'anchorAt', p_anchor_at,
    'fingerprint', 'weilu-sandbox-v1',
    'installationAcceptedAt', p_anchor_at - interval '180 days',
    'referenceNumbers', jsonb_build_object(
      'lead', 'LEAD-' || dates.lead_date || '-007',
      'installationContract', 'ICV-' || dates.contract_date || '-003',
      'serviceRequest', 'SR-' || dates.current_event_date || '-003',
      'workOrder', 'WO-' || dates.current_event_date || '-003'
    ),
    'people', jsonb_build_object(
      'sales', '林夏',
      'customerAdmin', '周岚',
      'engineer', '陈川'
    ),
    'relationships', jsonb_build_object(
      'primaryCustomer', 'qingcheng-yunqili',
      'primaryDevice', 'qingcheng-device-03'
    ),
    'metricInputs', jsonb_build_object(
      'qualifiedLeads', 10,
      'effectiveInstallationContracts', 8,
      'matureWorkOrders', 12,
      'firstVisitPermanentRestorations', 9
    )
  )
  from dates
$$;

create or replace function app.demo_seed_uuid(
  p_sandbox_id uuid,
  p_seed_key text
)
returns uuid
language sql
immutable
security invoker
  set search_path = app, pg_temp
as $$
  with digest as (
    -- Internal identifiers are generation-scoped so a deep link from a
    -- superseded generation cannot resolve inside its replacement.
    select md5(p_sandbox_id::text || ':' || p_seed_key) as value
  ), versioned as (
    select
      substring(value from 1 for 12)
      || '5'
      || substring(value from 14 for 3)
      || 'a'
      || substring(value from 18 for 15) as value
    from digest
  )
  select (
    substring(value from 1 for 8)
    || '-'
    || substring(value from 9 for 4)
    || '-'
    || substring(value from 13 for 4)
    || '-'
    || substring(value from 17 for 4)
    || '-'
    || substring(value from 21 for 12)
  )::uuid
  from versioned
$$;

create or replace function app.seed_demo_authorization_data(p_sandbox_id uuid)
returns void
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_anchor_at timestamptz;
  v_lead_date text;
  v_contract_date text;
  v_current_event_date text;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);

  select sandbox.created_at into strict v_anchor_at
  from app.demo_sandboxes sandbox
  where sandbox.id = p_sandbox_id;
  v_lead_date := to_char(
    (v_anchor_at at time zone 'Asia/Shanghai')::date - 181,
    'YYYYMMDD'
  );
  v_contract_date := to_char(
    (v_anchor_at at time zone 'Asia/Shanghai')::date - 173,
    'YYYYMMDD'
  );
  v_current_event_date := to_char(
    (v_anchor_at at time zone 'Asia/Shanghai')::date - 1,
    'YYYYMMDD'
  );

  insert into app.demo_customers (sandbox_id, customer_key, display_name)
  values
    (p_sandbox_id, 'qingcheng-yunqili', '青城云栖里民宿'),
    (p_sandbox_id, 'hidden-customer', '锦官里合成客户')
  on conflict on constraint demo_customers_pkey do nothing;

  insert into app.demo_customer_memberships (
    sandbox_id,
    identity_key,
    customer_key,
    membership_role
  )
  values
    (p_sandbox_id, 'customer_admin', 'qingcheng-yunqili', 'customer_admin'),
    (p_sandbox_id, 'customer_operator', 'qingcheng-yunqili', 'customer_operator')
  on conflict on constraint demo_customer_memberships_pkey do nothing;

  insert into app.demo_authorization_objects (
    sandbox_id,
    id,
    object_key,
    object_type,
    title,
    customer_key,
    assigned_identity_key,
    proposed_by_identity_key,
    customer_visible,
    sort_order
  )
  values
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'lead-primary'), 'LEAD-' || v_lead_date || '-007', 'lead', '青城云栖里民宿线索', 'qingcheng-yunqili', 'sales', null, false, 1),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'installation-contract-primary'), 'ICV-' || v_contract_date || '-003', 'installation_contract', '青城云栖里民宿安装合同 V3', 'qingcheng-yunqili', 'sales', null, true, 2),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'service-request-primary'), 'SR-' || v_current_event_date || '-003', 'service_request', '第 3 台设备焦味并停止充电', 'qingcheng-yunqili', 'dispatch', null, true, 3),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'work-order-primary'), 'WO-' || v_current_event_date || '-003', 'work_order', '焦味故障现场履约', 'qingcheng-yunqili', 'engineer', null, true, 4),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'parts-request-primary'), 'PR-' || v_current_event_date || '-003', 'parts_request', '兼容接触器备件申请', 'qingcheng-yunqili', 'warehouse', null, false, 5),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'warranty-review-primary'), 'WR-' || v_current_event_date || '-003', 'warranty_review', '接触器质保争议复核', 'qingcheng-yunqili', 'reviewer', 'engineer', false, 6),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'service-request-hidden'), 'SR-HIDDEN-001', 'service_request', '其他客户服务请求', 'hidden-customer', 'dispatch', null, true, 7)
  on conflict on constraint demo_authorization_objects_key_unique do nothing;
end
$$;

-- Existing v3 sandboxes keep their object identifiers (and therefore every
-- object foreign key) while their seeded reference numbers move to the same
-- created-at-relative scheme used by new generations. Historical snapshot
-- columns intentionally retain the value that was visible when recorded.
update app.demo_authorization_objects object
set object_key = case object.sort_order
  when 1 then
    'LEAD-' || to_char(
      (sandbox.created_at at time zone 'Asia/Shanghai')::date - 181,
      'YYYYMMDD'
    ) || '-007'
  when 2 then
    'ICV-' || to_char(
      (sandbox.created_at at time zone 'Asia/Shanghai')::date - 173,
      'YYYYMMDD'
    ) || '-003'
  when 3 then
    'SR-' || to_char(
      (sandbox.created_at at time zone 'Asia/Shanghai')::date - 1,
      'YYYYMMDD'
    ) || '-003'
  when 4 then
    'WO-' || to_char(
      (sandbox.created_at at time zone 'Asia/Shanghai')::date - 1,
      'YYYYMMDD'
    ) || '-003'
  when 5 then
    'PR-' || to_char(
      (sandbox.created_at at time zone 'Asia/Shanghai')::date - 1,
      'YYYYMMDD'
    ) || '-003'
  when 6 then
    'WR-' || to_char(
      (sandbox.created_at at time zone 'Asia/Shanghai')::date - 1,
      'YYYYMMDD'
    ) || '-003'
  else object.object_key
end
from app.demo_sandboxes sandbox
where sandbox.id = object.sandbox_id
  and object.sort_order between 1 and 6;

alter table app.demo_sandboxes
  add column lineage_id uuid,
  add column previous_sandbox_id uuid,
  add column superseded_at timestamptz;

update app.demo_sandboxes
set lineage_id = id
where lineage_id is null;

create or replace function app.assign_demo_sandbox_lineage()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  new.lineage_id := coalesce(new.lineage_id, new.id);
  return new;
end
$$;

create trigger demo_sandboxes_assign_lineage
before insert on app.demo_sandboxes
for each row execute function app.assign_demo_sandbox_lineage();

alter table app.demo_sandboxes
  alter column lineage_id set not null;

create unique index demo_sandboxes_lineage_generation_unique
  on app.demo_sandboxes (lineage_id, generation);

create index demo_sandboxes_expiry_cleanup_idx
  on app.demo_sandboxes (expires_at, id);

alter table app.demo_sandboxes
  add constraint demo_sandboxes_previous_generation_fk
  foreign key (previous_sandbox_id)
  references app.demo_sandboxes (id)
  on delete set null;

create table app.sandbox_reset_requests (
  lineage_id uuid not null,
  request_id uuid not null,
  source_sandbox_id uuid not null,
  target_sandbox_id uuid not null,
  source_token_hash text not null,
  target_token_hash text not null,
  created_at timestamptz not null,
  primary key (lineage_id, request_id),
  constraint sandbox_reset_requests_target_unique unique (target_sandbox_id)
);

create table app.sandbox_cleanup_jobs (
  sandbox_id uuid primary key,
  lineage_id uuid not null,
  reason text not null check (reason in ('reset', 'expired')),
  file_prefix text not null,
  state text not null default 'pending'
    check (state in ('pending', 'leased', 'completed')),
  due_at timestamptz not null,
  attempt_count integer not null default 0 check (attempt_count >= 0),
  lease_token uuid,
  lease_expires_at timestamptz,
  last_error text,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  completed_at timestamptz,
  constraint sandbox_cleanup_jobs_lease_state check (
    (state = 'leased') = (lease_token is not null and lease_expires_at is not null)
  ),
  constraint sandbox_cleanup_jobs_completion_state check (
    (state = 'completed') = (completed_at is not null)
  )
);

create index sandbox_cleanup_jobs_claim_idx
  on app.sandbox_cleanup_jobs (state, due_at, lease_expires_at);

create unique index sandbox_cleanup_jobs_lease_token_unique
  on app.sandbox_cleanup_jobs (lease_token)
  where lease_token is not null;

alter table app.sandbox_cleanup_jobs enable row level security;
alter table app.sandbox_cleanup_jobs force row level security;

create or replace function app.reject_retired_demo_sandbox_id()
returns trigger
language plpgsql
security definer
set search_path = app, pg_temp
set row_security = off
as $$
begin
  if exists (
    select 1
    from app.sandbox_cleanup_jobs job
    where job.sandbox_id = new.id
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_SANDBOX_RETIRED';
  end if;
  return new;
end
$$;

create trigger demo_sandboxes_reject_retired_id
before insert on app.demo_sandboxes
for each row execute function app.reject_retired_demo_sandbox_id();

create or replace function app.reject_retired_demo_sandbox_session()
returns trigger
language plpgsql
security definer
set search_path = app, pg_temp
set row_security = off
as $$
begin
  if exists (
    select 1
    from app.demo_sandboxes sandbox
    where sandbox.id = new.sandbox_id
      and (
        sandbox.superseded_at is not null
        or sandbox.expires_at <= transaction_timestamp()
      )
  ) or exists (
    select 1
    from app.sandbox_cleanup_jobs job
    where job.sandbox_id = new.sandbox_id
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_SANDBOX_RETIRED';
  end if;
  return new;
end
$$;

create trigger sandbox_sessions_reject_retired_id
before insert on app.sandbox_sessions
for each row execute function app.reject_retired_demo_sandbox_session();

create policy sandbox_cleanup_jobs_enqueue_current
  on app.sandbox_cleanup_jobs
  for insert
  to weilu_app
  with check (
    sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
    and reason = 'reset'
    and file_prefix = 'sandboxes/' || sandbox_id::text || '/'
    and state = 'pending'
    and attempt_count = 0
    and lease_token is null
    and lease_expires_at is null
    and completed_at is null
    and due_at = transaction_timestamp()
    and created_at = transaction_timestamp()
    and updated_at = transaction_timestamp()
    and exists (
      select 1
      from app.demo_sandboxes sandbox
      where sandbox.id = sandbox_cleanup_jobs.sandbox_id
        and sandbox.lineage_id = sandbox_cleanup_jobs.lineage_id
        and sandbox.superseded_at is not null
    )
  );

create index sandbox_reset_requests_source_request_idx
  on app.sandbox_reset_requests (source_sandbox_id, request_id);

alter table app.sandbox_reset_requests enable row level security;
alter table app.sandbox_reset_requests force row level security;

create policy sandbox_reset_requests_current_generation
  on app.sandbox_reset_requests
  using (
    source_sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
    or target_sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  )
  with check (
    source_sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
    or target_sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  );

create table app.sandbox_journeys (
  sandbox_id uuid primary key references app.demo_sandboxes (id) on delete cascade,
  revision integer not null default 1 check (revision > 0),
  current_step integer not null default 0 check (current_step >= 0),
  completed_steps integer[] not null default '{}'::integer[],
  dismissed boolean not null default false,
  status text not null default 'active' check (status in ('active', 'completed')),
  updated_at timestamptz not null
);

alter table app.sandbox_journeys enable row level security;
alter table app.sandbox_journeys force row level security;

create policy sandbox_journeys_current_sandbox on app.sandbox_journeys
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

insert into app.sandbox_journeys (sandbox_id, updated_at)
select id, created_at
from app.demo_sandboxes
on conflict on constraint sandbox_journeys_pkey do nothing;

create or replace function app.initialize_demo_sandbox_journey()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  insert into app.sandbox_journeys (sandbox_id, updated_at)
  values (new.id, new.created_at)
  on conflict on constraint sandbox_journeys_pkey do nothing;
  return new;
end
$$;

create trigger demo_sandboxes_initialize_journey
after insert on app.demo_sandboxes
for each row execute function app.initialize_demo_sandbox_journey();

create or replace function app.demo_journey_snapshot(p_sandbox_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'revision', journey.revision,
    'currentStep', journey.current_step,
    'completedSteps', to_jsonb(journey.completed_steps),
    'dismissed', journey.dismissed,
    'status', journey.status
  )
  from app.sandbox_journeys journey
  where journey.sandbox_id = p_sandbox_id
$$;

create or replace function app.provision_demo_sandbox_v4(
  p_sandbox_id uuid,
  p_request_id uuid,
  p_session_token_hash text,
  p_mode text
)
returns table (
  sandbox_id uuid,
  generation integer,
  created_at timestamptz,
  expires_at timestamptz,
  tour_entry text,
  replayed boolean,
  identity_key text,
  display_name text,
  role_key text,
  scope_label text,
  responsibility text,
  default_screen text,
  identity_revision integer,
  available_identities jsonb,
  seed_snapshot jsonb,
  journey_snapshot jsonb
)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_base record;
begin
  select * into strict v_base
  from app.provision_demo_sandbox_v3(
    p_sandbox_id,
    p_request_id,
    p_session_token_hash,
    p_mode
  );

  insert into app.sandbox_journeys (sandbox_id, updated_at)
  values (p_sandbox_id, v_base.created_at)
  on conflict on constraint sandbox_journeys_pkey do nothing;

  return query select
    v_base.sandbox_id,
    v_base.generation,
    v_base.created_at,
    v_base.expires_at,
    v_base.tour_entry,
    v_base.replayed,
    v_base.identity_key,
    v_base.display_name,
    v_base.role_key,
    v_base.scope_label,
    v_base.responsibility,
    v_base.default_screen,
    v_base.identity_revision,
    v_base.available_identities,
    app.demo_seed_snapshot(v_base.created_at),
    app.demo_journey_snapshot(p_sandbox_id);
end
$$;

create or replace function app.read_current_sandbox_v3(
  p_sandbox_id uuid,
  p_session_token_hash text
)
returns table (
  sandbox_id uuid,
  generation integer,
  created_at timestamptz,
  expires_at timestamptz,
  tour_entry text,
  replayed boolean,
  identity_key text,
  display_name text,
  role_key text,
  scope_label text,
  responsibility text,
  default_screen text,
  identity_revision integer,
  available_identities jsonb,
  seed_snapshot jsonb,
  journey_snapshot jsonb
)
language sql
security invoker
set search_path = app, pg_temp
as $$
  select
    base.*,
    app.demo_seed_snapshot(base.created_at),
    app.demo_journey_snapshot(base.sandbox_id)
  from app.read_current_sandbox_v2(
    p_sandbox_id,
    p_session_token_hash
  ) base
  join app.demo_sandboxes sandbox
    on sandbox.id = base.sandbox_id
   and sandbox.superseded_at is null
$$;

create or replace function app.switch_demo_identity_v2(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_key text,
  p_expected_identity_revision integer
)
returns table (
  sandbox_id uuid,
  generation integer,
  created_at timestamptz,
  expires_at timestamptz,
  tour_entry text,
  replayed boolean,
  identity_key text,
  display_name text,
  role_key text,
  scope_label text,
  responsibility text,
  default_screen text,
  identity_revision integer,
  available_identities jsonb,
  seed_snapshot jsonb,
  journey_snapshot jsonb
)
language sql
security invoker
set search_path = app, pg_temp
as $$
  select
    base.*,
    app.demo_seed_snapshot(base.created_at),
    app.demo_journey_snapshot(base.sandbox_id)
  from app.switch_demo_identity(
    p_sandbox_id,
    p_session_token_hash,
    p_identity_key,
    p_expected_identity_revision
  ) base
$$;

create or replace function app.reset_demo_sandbox(
  p_source_sandbox_id uuid,
  p_source_session_token_hash text,
  p_request_id uuid,
  p_target_sandbox_id uuid,
  p_target_session_token_hash text
)
returns table (
  sandbox_id uuid,
  generation integer,
  created_at timestamptz,
  expires_at timestamptz,
  tour_entry text,
  replayed boolean,
  identity_key text,
  display_name text,
  role_key text,
  scope_label text,
  responsibility text,
  default_screen text,
  identity_revision integer,
  available_identities jsonb,
  seed_snapshot jsonb,
  journey_snapshot jsonb
)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_source app.demo_sandboxes%rowtype;
  v_existing app.sandbox_reset_requests%rowtype;
  v_target record;
  v_mode text;
begin
  perform pg_advisory_xact_lock(
    hashtextextended('weilu:reset:' || p_source_sandbox_id::text, 0)
  );
  perform set_config('app.current_sandbox_id', p_source_sandbox_id::text, true);

  select reset.* into v_existing
  from app.sandbox_reset_requests reset
  where reset.request_id = p_request_id
    and (
      (
        reset.source_sandbox_id = p_source_sandbox_id
        and reset.source_token_hash = p_source_session_token_hash
      )
      or (
        reset.target_sandbox_id = p_source_sandbox_id
        and reset.target_token_hash = p_source_session_token_hash
      )
    );

  if found then
    perform set_config(
      'app.current_sandbox_id',
      v_existing.target_sandbox_id::text,
      true
    );
    select * into v_target
    from app.read_current_sandbox_v3(
      v_existing.target_sandbox_id,
      v_existing.target_token_hash
    );
    if not found then
      raise exception using
        errcode = 'P0001',
        message = 'WEILU_SANDBOX_NOT_FOUND';
    end if;

    return query select
      v_target.sandbox_id,
      v_target.generation,
      v_target.created_at,
      v_target.expires_at,
      v_target.tour_entry,
      true,
      v_target.identity_key,
      v_target.display_name,
      v_target.role_key,
      v_target.scope_label,
      v_target.responsibility,
      v_target.default_screen,
      v_target.identity_revision,
      v_target.available_identities,
      v_target.seed_snapshot,
      v_target.journey_snapshot;
    return;
  end if;

  select sandbox.* into v_source
  from app.demo_sandboxes sandbox
  join app.sandbox_sessions session
    on session.sandbox_id = sandbox.id
   and session.token_hash = p_source_session_token_hash
   and session.expires_at > transaction_timestamp()
  where sandbox.id = p_source_sandbox_id
    and sandbox.superseded_at is null
    and sandbox.expires_at > transaction_timestamp()
  for update of sandbox;

  if not found then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_SANDBOX_NOT_FOUND';
  end if;

  if p_target_sandbox_id = p_source_sandbox_id then
    raise exception using
      errcode = '22023',
      message = 'WEILU_INVALID_RESET_TARGET';
  end if;

  v_mode := case
    when v_source.tour_entry = 'WL-SAL03' then 'full'
    else 'quick'
  end;

  perform set_config('app.current_sandbox_id', p_target_sandbox_id::text, true);
  perform app.provision_demo_sandbox_v4(
    p_target_sandbox_id,
    p_request_id,
    p_target_session_token_hash,
    v_mode
  );

  update app.demo_sandboxes sandbox
  set
    lineage_id = v_source.lineage_id,
    previous_sandbox_id = v_source.id,
    generation = v_source.generation + 1
  where sandbox.id = p_target_sandbox_id;

  perform set_config('app.current_sandbox_id', p_source_sandbox_id::text, true);
  update app.demo_sandboxes sandbox
  set superseded_at = transaction_timestamp()
  where sandbox.id = p_source_sandbox_id;

  update app.sandbox_sessions session
  set expires_at = greatest(
    session.created_at + interval '1 microsecond',
    transaction_timestamp()
  )
  where session.sandbox_id = p_source_sandbox_id;

  insert into app.sandbox_cleanup_jobs (
    sandbox_id,
    lineage_id,
    reason,
    file_prefix,
    state,
    due_at,
    created_at,
    updated_at
  )
  values (
    p_source_sandbox_id,
    v_source.lineage_id,
    'reset',
    'sandboxes/' || p_source_sandbox_id::text || '/',
    'pending',
    transaction_timestamp(),
    transaction_timestamp(),
    transaction_timestamp()
  );

  begin
    insert into app.sandbox_reset_requests (
      lineage_id,
      request_id,
      source_sandbox_id,
      target_sandbox_id,
      source_token_hash,
      target_token_hash,
      created_at
    )
    values (
      v_source.lineage_id,
      p_request_id,
      p_source_sandbox_id,
      p_target_sandbox_id,
      p_source_session_token_hash,
      p_target_session_token_hash,
      transaction_timestamp()
    );
  exception when unique_violation then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_RESET_IDEMPOTENCY_MISMATCH';
  end;

  perform set_config('app.current_sandbox_id', p_target_sandbox_id::text, true);
  select * into strict v_target
  from app.read_current_sandbox_v3(
    p_target_sandbox_id,
    p_target_session_token_hash
  );

  return query select
    v_target.sandbox_id,
    v_target.generation,
    v_target.created_at,
    v_target.expires_at,
    v_target.tour_entry,
    false,
    v_target.identity_key,
    v_target.display_name,
    v_target.role_key,
    v_target.scope_label,
    v_target.responsibility,
    v_target.default_screen,
    v_target.identity_revision,
    v_target.available_identities,
    v_target.seed_snapshot,
    v_target.journey_snapshot;
end
$$;

create or replace function app.update_demo_journey(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_action text,
  p_revision integer,
  p_step_index integer default null
)
returns table (
  sandbox_id uuid,
  generation integer,
  created_at timestamptz,
  expires_at timestamptz,
  tour_entry text,
  replayed boolean,
  identity_key text,
  display_name text,
  role_key text,
  scope_label text,
  responsibility text,
  default_screen text,
  identity_revision integer,
  available_identities jsonb,
  seed_snapshot jsonb,
  journey_snapshot jsonb
)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_journey app.sandbox_journeys%rowtype;
  v_snapshot record;
  v_total_steps integer;
  v_completed integer[];
  v_next_step integer;
  v_status text;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);

  select case sandbox.tour_entry
    when 'WL-SAL03' then 15
    when 'WL-CUS04' then 14
  end into v_total_steps
  from app.demo_sandboxes sandbox
  join app.sandbox_sessions session
    on session.sandbox_id = sandbox.id
   and session.token_hash = p_session_token_hash
   and session.expires_at > transaction_timestamp()
  where sandbox.id = p_sandbox_id
    and sandbox.superseded_at is null
    and sandbox.expires_at > transaction_timestamp();

  if not found then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_SANDBOX_NOT_FOUND';
  end if;

  select journey.* into strict v_journey
  from app.sandbox_journeys journey
  where journey.sandbox_id = p_sandbox_id
  for update;

  if v_journey.revision <> p_revision then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_JOURNEY_REVISION_MISMATCH';
  end if;

  if p_action not in ('dismiss', 'resume', 'select', 'complete') then
    raise exception using errcode = '22023', message = 'WEILU_INVALID_JOURNEY_ACTION';
  end if;
  if p_action in ('select', 'complete')
    and (p_step_index is null or p_step_index < 0 or p_step_index >= v_total_steps) then
    raise exception using errcode = '22023', message = 'WEILU_INVALID_JOURNEY_STEP';
  end if;
  if p_action in ('dismiss', 'resume') and p_step_index is not null then
    raise exception using errcode = '22023', message = 'WEILU_INVALID_JOURNEY_STEP';
  end if;

  v_completed := v_journey.completed_steps;
  v_next_step := v_journey.current_step;
  v_status := v_journey.status;

  if p_action = 'select' then
    v_next_step := p_step_index;
  elsif p_action = 'complete' then
    select coalesce(array_agg(step order by step), '{}'::integer[])
    into v_completed
    from (
      select distinct unnest(v_journey.completed_steps || p_step_index) as step
    ) completed;

    if cardinality(v_completed) >= v_total_steps then
      v_status := 'completed';
      v_next_step := p_step_index;
    else
      select min(candidate) into v_next_step
      from generate_series(p_step_index + 1, v_total_steps - 1) candidate
      where not (candidate = any(v_completed));

      if v_next_step is null then
        select min(candidate) into v_next_step
        from generate_series(0, v_total_steps - 1) candidate
        where not (candidate = any(v_completed));
      end if;
    end if;
  end if;

  update app.sandbox_journeys journey
  set
    revision = journey.revision + 1,
    current_step = v_next_step,
    completed_steps = v_completed,
    dismissed = case
      when p_action = 'dismiss' then true
      else false
    end,
    status = v_status,
    updated_at = transaction_timestamp()
  where journey.sandbox_id = p_sandbox_id;

  select * into strict v_snapshot
  from app.read_current_sandbox_v3(p_sandbox_id, p_session_token_hash);

  return query select
    v_snapshot.sandbox_id,
    v_snapshot.generation,
    v_snapshot.created_at,
    v_snapshot.expires_at,
    v_snapshot.tour_entry,
    v_snapshot.replayed,
    v_snapshot.identity_key,
    v_snapshot.display_name,
    v_snapshot.role_key,
    v_snapshot.scope_label,
    v_snapshot.responsibility,
    v_snapshot.default_screen,
    v_snapshot.identity_revision,
    v_snapshot.available_identities,
    v_snapshot.seed_snapshot,
    v_snapshot.journey_snapshot;
end
$$;

create or replace function app.enqueue_expired_sandbox_cleanups(
  p_as_of timestamptz
)
returns integer
language plpgsql
security definer
set search_path = app, pg_temp
set row_security = off
as $$
declare
  v_enqueued integer;
  v_as_of timestamptz := least(p_as_of, clock_timestamp());
begin
  insert into app.sandbox_cleanup_jobs (
    sandbox_id,
    lineage_id,
    reason,
    file_prefix,
    state,
    due_at,
    created_at,
    updated_at
  )
  select
    sandbox.id,
    sandbox.lineage_id,
    'expired',
    'sandboxes/' || sandbox.id::text || '/',
    'pending',
    sandbox.expires_at,
    v_as_of,
    v_as_of
  from app.demo_sandboxes sandbox
  where sandbox.expires_at <= v_as_of
    and not exists (
      select 1
      from app.sandbox_cleanup_jobs existing_job
      where existing_job.sandbox_id = sandbox.id
    )
  order by sandbox.expires_at, sandbox.id
  limit 1
  on conflict on constraint sandbox_cleanup_jobs_pkey do nothing;

  get diagnostics v_enqueued = row_count;
  return v_enqueued;
end
$$;

create or replace function app.claim_sandbox_cleanup(
  p_as_of timestamptz,
  p_lease_token uuid,
  p_lease_duration_ms integer
)
returns table (
  sandbox_id uuid,
  lineage_id uuid,
  file_prefix text,
  lease_token uuid,
  attempt_count integer,
  reason text
)
language plpgsql
security definer
set search_path = app, pg_temp
set row_security = off
as $$
declare
  v_job app.sandbox_cleanup_jobs%rowtype;
  v_as_of timestamptz := least(p_as_of, clock_timestamp());
begin
  if p_lease_duration_ms < 1 or p_lease_duration_ms > 86400000 then
    raise exception using
      errcode = '22023',
      message = 'WEILU_INVALID_CLEANUP_LEASE_DURATION';
  end if;

  select job.* into v_job
  from app.sandbox_cleanup_jobs job
  join app.demo_sandboxes sandbox on sandbox.id = job.sandbox_id
  where (
      (job.state = 'pending' and job.due_at <= v_as_of)
      or (job.state = 'leased' and job.lease_expires_at <= v_as_of)
    )
    and (
      sandbox.superseded_at is not null
      or sandbox.expires_at <= v_as_of
    )
  order by job.due_at, job.created_at, job.sandbox_id
  for update of job skip locked
  limit 1;

  if not found then
    return;
  end if;

  update app.sandbox_cleanup_jobs job
  set
    state = 'leased',
    attempt_count = job.attempt_count + 1,
    lease_token = p_lease_token,
    lease_expires_at = v_as_of + p_lease_duration_ms * interval '1 millisecond',
    updated_at = v_as_of
  where job.sandbox_id = v_job.sandbox_id
  returning job.* into v_job;

  return query select
    v_job.sandbox_id,
    v_job.lineage_id,
    v_job.file_prefix,
    v_job.lease_token,
    v_job.attempt_count,
    v_job.reason;
end
$$;

create or replace function app.fail_sandbox_cleanup(
  p_sandbox_id uuid,
  p_lease_token uuid,
  p_error text,
  p_failed_at timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = app, pg_temp
set row_security = off
as $$
declare
  v_job app.sandbox_cleanup_jobs%rowtype;
  v_retry_seconds integer;
  v_failed_at timestamptz := least(p_failed_at, clock_timestamp());
begin
  select job.* into v_job
  from app.sandbox_cleanup_jobs job
  where job.sandbox_id = p_sandbox_id
  for update;

  if not found or v_job.state = 'completed' then
    return false;
  end if;
  if v_job.state <> 'leased' or v_job.lease_token <> p_lease_token then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_CLEANUP_LEASE_MISMATCH';
  end if;

  v_retry_seconds := least(
    3600,
    (
      30 * power(
        2,
        least(greatest(v_job.attempt_count - 1, 0), 7)
      )
    )::integer
  );
  update app.sandbox_cleanup_jobs job
  set
    state = 'pending',
    due_at = v_failed_at + make_interval(secs => v_retry_seconds),
    lease_token = null,
    lease_expires_at = null,
    last_error = left(coalesce(p_error, 'unknown cleanup failure'), 1000),
    updated_at = v_failed_at
  where job.sandbox_id = p_sandbox_id;

  return true;
end
$$;

create or replace function app.complete_sandbox_cleanup(
  p_sandbox_id uuid,
  p_lease_token uuid,
  p_completed_at timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = app, pg_temp
set row_security = off
as $$
declare
  v_job app.sandbox_cleanup_jobs%rowtype;
  v_completed_at timestamptz := least(p_completed_at, clock_timestamp());
begin
  select job.* into v_job
  from app.sandbox_cleanup_jobs job
  where job.sandbox_id = p_sandbox_id
  for update;

  if not found or v_job.state = 'completed' then
    return false;
  end if;
  if v_job.state <> 'leased' or v_job.lease_token <> p_lease_token then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_CLEANUP_LEASE_MISMATCH';
  end if;

  delete from app.demo_authorization_objects object
  where object.sandbox_id = p_sandbox_id;

  delete from app.demo_sandboxes sandbox
  where sandbox.id = p_sandbox_id;

  if not exists (
    select 1
    from app.demo_sandboxes sandbox
    where sandbox.lineage_id = v_job.lineage_id
  ) then
    delete from app.sandbox_reset_requests reset
    where reset.lineage_id = v_job.lineage_id;
  end if;

  update app.sandbox_cleanup_jobs job
  set
    state = 'completed',
    lease_token = null,
    lease_expires_at = null,
    last_error = null,
    updated_at = v_completed_at,
    completed_at = v_completed_at
  where job.sandbox_id = p_sandbox_id;

  return true;
end
$$;

revoke all on function app.demo_seed_snapshot(timestamptz) from public;
revoke all on function app.demo_seed_uuid(uuid, text) from public;
revoke all on function app.assign_demo_sandbox_lineage() from public;
revoke all on function app.reject_retired_demo_sandbox_id() from public;
revoke all on function app.reject_retired_demo_sandbox_session() from public;
revoke all on function app.initialize_demo_sandbox_journey() from public;
revoke all on app.sandbox_journeys from public;
revoke all on app.sandbox_reset_requests from public;
revoke all on app.sandbox_cleanup_jobs from public;
revoke all on function app.demo_journey_snapshot(uuid) from public;
revoke all on function app.provision_demo_sandbox_v4(uuid, uuid, text, text) from public;
revoke all on function app.read_current_sandbox_v3(uuid, text) from public;
revoke all on function app.switch_demo_identity_v2(uuid, text, text, integer) from public;
revoke all on function app.reset_demo_sandbox(uuid, text, uuid, uuid, text) from public;
revoke all on function app.update_demo_journey(uuid, text, text, integer, integer) from public;
revoke all on function app.enqueue_expired_sandbox_cleanups(timestamptz) from public;
revoke all on function app.claim_sandbox_cleanup(timestamptz, uuid, integer) from public;
revoke all on function app.fail_sandbox_cleanup(uuid, uuid, text, timestamptz) from public;
revoke all on function app.complete_sandbox_cleanup(uuid, uuid, timestamptz) from public;

revoke all on function app.enqueue_expired_sandbox_cleanups(timestamptz) from weilu_app;
revoke all on function app.claim_sandbox_cleanup(timestamptz, uuid, integer) from weilu_app;
revoke all on function app.fail_sandbox_cleanup(uuid, uuid, text, timestamptz) from weilu_app;
revoke all on function app.complete_sandbox_cleanup(uuid, uuid, timestamptz) from weilu_app;

grant execute on function app.demo_seed_snapshot(timestamptz) to weilu_app;
grant execute on function app.demo_seed_uuid(uuid, text) to weilu_app;
grant select, insert, update on app.sandbox_journeys to weilu_app;
grant select, insert on app.sandbox_reset_requests to weilu_app;
grant insert on app.sandbox_cleanup_jobs to weilu_app;
grant execute on function app.demo_journey_snapshot(uuid) to weilu_app;
grant execute on function app.provision_demo_sandbox_v4(uuid, uuid, text, text) to weilu_app;
grant execute on function app.read_current_sandbox_v3(uuid, text) to weilu_app;
grant execute on function app.switch_demo_identity_v2(uuid, text, text, integer) to weilu_app;
grant execute on function app.reset_demo_sandbox(uuid, text, uuid, uuid, text) to weilu_app;
grant execute on function app.update_demo_journey(uuid, text, text, integer, integer) to weilu_app;

grant usage on schema app to weilu_cleanup;
grant execute on function app.enqueue_expired_sandbox_cleanups(timestamptz) to weilu_cleanup;
grant execute on function app.claim_sandbox_cleanup(timestamptz, uuid, integer) to weilu_cleanup;
grant execute on function app.fail_sandbox_cleanup(uuid, uuid, text, timestamptz) to weilu_cleanup;
grant execute on function app.complete_sandbox_cleanup(uuid, uuid, timestamptz) to weilu_cleanup;
