alter table app.demo_customer_memberships
  add constraint demo_customer_memberships_identity_unique
  unique (sandbox_id, identity_key);

update app.demo_authorization_objects
set proposed_by_identity_key = 'engineer'
where object_key = 'WR-20260809-003'
  and proposed_by_identity_key = 'supervisor';

alter table app.demo_authorization_objects
  add column status_key text not null default 'open';

create or replace function app.seed_demo_authorization_data(p_sandbox_id uuid)
returns void
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);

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
    (p_sandbox_id, 'LEAD-20260210-007', 'lead', '青城云栖里民宿线索', 'qingcheng-yunqili', 'sales', null, false, 1),
    (p_sandbox_id, 'ICV-20260218-003', 'installation_contract', '青城云栖里民宿安装合同 V3', 'qingcheng-yunqili', 'sales', null, true, 2),
    (p_sandbox_id, 'SR-20260809-003', 'service_request', '第 3 台设备焦味并停止充电', 'qingcheng-yunqili', 'dispatch', null, true, 3),
    (p_sandbox_id, 'WO-20260809-003', 'work_order', '焦味故障现场履约', 'qingcheng-yunqili', 'engineer', null, true, 4),
    (p_sandbox_id, 'PR-20260809-003', 'parts_request', '兼容接触器备件申请', 'qingcheng-yunqili', 'warehouse', null, false, 5),
    (p_sandbox_id, 'WR-20260809-003', 'warranty_review', '接触器质保争议复核', 'qingcheng-yunqili', 'reviewer', 'engineer', false, 6),
    (p_sandbox_id, 'SR-HIDDEN-001', 'service_request', '其他客户服务请求', 'hidden-customer', 'dispatch', null, true, 7)
  on conflict on constraint demo_authorization_objects_key_unique do nothing;
end
$$;

create table app.demo_business_timeline_events (
  sandbox_id uuid not null,
  event_id uuid not null default gen_random_uuid(),
  object_id uuid not null,
  object_key_snapshot text not null,
  identity_key text not null,
  event_key text not null,
  status_before text not null,
  status_after text not null,
  safe_metadata jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null,
  primary key (sandbox_id, event_id),
  constraint demo_business_timeline_events_object_fk
    foreign key (sandbox_id, object_id)
    references app.demo_authorization_objects (sandbox_id, id)
    on delete cascade,
  constraint demo_business_timeline_events_identity_fk
    foreign key (sandbox_id, identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
);

alter table app.demo_business_timeline_events enable row level security;
alter table app.demo_business_timeline_events force row level security;

create policy demo_business_timeline_events_current_sandbox
  on app.demo_business_timeline_events
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create or replace function app.execute_demo_command(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_key text,
  p_identity_revision integer,
  p_object_id uuid,
  p_command_key text,
  p_expected_version integer,
  p_idempotency_key uuid
)
returns table (
  id uuid,
  object_key text,
  object_type text,
  title text,
  customer_name text,
  version integer,
  replayed boolean,
  completed_at timestamptz
)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_object app.demo_authorization_objects%rowtype;
  v_existing app.demo_command_records%rowtype;
  v_completed_at timestamptz;
  v_event_id uuid := gen_random_uuid();
  v_status_before text;
  v_status_after text;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);

  select identity.* into v_identity
  from app.sandbox_sessions ss
  join app.sandbox_role_presets identity
    on identity.sandbox_id = ss.sandbox_id
   and identity.identity_key = ss.current_identity_key
  where ss.sandbox_id = p_sandbox_id
    and ss.token_hash = p_session_token_hash
    and ss.current_identity_key = p_identity_key
    and ss.identity_revision = p_identity_revision
    and ss.expires_at > transaction_timestamp();

  if not found then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_IDENTITY_REVISION_MISMATCH';
  end if;

  select command.* into v_existing
  from app.demo_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;

  if found then
    if v_existing.object_id <> p_object_id
      or v_existing.identity_key <> p_identity_key
      or v_existing.command_key <> p_command_key
      or v_existing.expected_version <> p_expected_version then
      raise exception using
        errcode = 'P0001',
        message = 'WEILU_COMMAND_IDEMPOTENCY_MISMATCH';
    end if;

    return query
    select
      object.id,
      object.object_key,
      object.object_type,
      object.title,
      customer.display_name,
      v_existing.result_version,
      true,
      v_existing.completed_at
    from app.demo_authorization_objects object
    join app.demo_customers customer
      on customer.sandbox_id = object.sandbox_id
     and customer.customer_key = object.customer_key
    where object.sandbox_id = p_sandbox_id
      and object.id = v_existing.object_id;
    return;
  end if;

  select object.* into v_object
  from app.demo_authorization_objects object
  where object.sandbox_id = p_sandbox_id
    and object.id = p_object_id
  for update;

  if not found then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_OBJECT_NOT_FOUND';
  end if;

  if v_object.version <> p_expected_version then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_OBJECT_VERSION_MISMATCH';
  end if;

  v_status_before := v_object.status_key;
  v_status_after := case p_command_key
    when 'record-follow-up' then 'follow_up_recorded'
    when 'triage-request' then 'request_triaged'
    when 'dispatch-engineer' then 'engineer_dispatched'
    when 'record-physical-isolation' then 'physical_isolation_recorded'
    when 'reserve-parts' then 'parts_reserved'
    when 'confirm-contract' then 'contract_confirmed'
    when 'cancel-service-request' then 'cancellation_requested'
    when 'supplement-service-request' then 'request_supplemented'
    when 'accept-service-result' then 'service_result_accepted'
    when 'decide-warranty' then 'warranty_decided'
    when 'review-warranty' then 'warranty_reviewed'
    else 'command_completed'
  end;

  update app.demo_authorization_objects object
  set
    version = object.version + 1,
    status_key = v_status_after
  where object.sandbox_id = p_sandbox_id
    and object.id = p_object_id
  returning object.* into v_object;

  v_completed_at := transaction_timestamp();

  insert into app.demo_command_records (
    sandbox_id,
    idempotency_key,
    object_id,
    identity_key,
    command_key,
    expected_version,
    result_version,
    completed_at
  )
  values (
    p_sandbox_id,
    p_idempotency_key,
    p_object_id,
    p_identity_key,
    p_command_key,
    p_expected_version,
    v_object.version,
    v_completed_at
  );

  insert into app.demo_business_timeline_events (
    sandbox_id,
    event_id,
    object_id,
    object_key_snapshot,
    identity_key,
    event_key,
    status_before,
    status_after,
    safe_metadata,
    occurred_at
  )
  values (
    p_sandbox_id,
    v_event_id,
    v_object.id,
    v_object.object_key,
    v_identity.identity_key,
    p_command_key,
    v_status_before,
    v_status_after,
    jsonb_build_object(
      'expectedVersion', p_expected_version,
      'resultVersion', v_object.version
    ),
    v_completed_at
  );

  insert into app.demo_internal_audit_events (
    sandbox_id,
    identity_key,
    role_snapshot,
    object_id,
    object_key_snapshot,
    action_key,
    outcome,
    safe_metadata,
    occurred_at
  )
  values (
    p_sandbox_id,
    v_identity.identity_key,
    v_identity.role_key,
    v_object.id,
    v_object.object_key,
    p_command_key,
    'allowed',
    jsonb_build_object(
      'businessEventId', v_event_id,
      'expectedVersion', p_expected_version,
      'resultVersion', v_object.version,
      'idempotencyKey', p_idempotency_key
    ),
    v_completed_at
  );

  return query
  select
    v_object.id,
    v_object.object_key,
    v_object.object_type,
    v_object.title,
    customer.display_name,
    v_object.version,
    false,
    v_completed_at
  from app.demo_customers customer
  where customer.sandbox_id = p_sandbox_id
    and customer.customer_key = v_object.customer_key;
end
$$;

revoke all on app.demo_business_timeline_events from public;
revoke all on function app.execute_demo_command(uuid, text, text, integer, uuid, text, integer, uuid) from public;

grant select, insert on app.demo_business_timeline_events to weilu_app;
grant execute on function app.execute_demo_command(uuid, text, text, integer, uuid, text, integer, uuid) to weilu_app;
