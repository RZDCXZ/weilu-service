create table app.demo_command_records (
  sandbox_id uuid not null,
  idempotency_key uuid not null,
  object_id uuid not null,
  identity_key text not null,
  command_key text not null,
  expected_version integer not null,
  result_version integer not null,
  completed_at timestamptz not null,
  primary key (sandbox_id, idempotency_key),
  constraint demo_command_records_object_fk
    foreign key (sandbox_id, object_id)
    references app.demo_authorization_objects (sandbox_id, id)
    on delete cascade,
  constraint demo_command_records_identity_fk
    foreign key (sandbox_id, identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
);

create table app.demo_internal_audit_events (
  sandbox_id uuid not null,
  event_id uuid not null default gen_random_uuid(),
  identity_key text not null,
  role_snapshot text not null,
  object_id uuid not null,
  object_key_snapshot text not null,
  action_key text not null,
  outcome text not null check (outcome in ('allowed', 'denied')),
  reason_code text,
  safe_metadata jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null,
  primary key (sandbox_id, event_id),
  constraint demo_internal_audit_events_object_fk
    foreign key (sandbox_id, object_id)
    references app.demo_authorization_objects (sandbox_id, id)
    on delete cascade,
  constraint demo_internal_audit_events_identity_fk
    foreign key (sandbox_id, identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
);

alter table app.demo_command_records enable row level security;
alter table app.demo_command_records force row level security;
alter table app.demo_internal_audit_events enable row level security;
alter table app.demo_internal_audit_events force row level security;

create policy demo_command_records_current_sandbox on app.demo_command_records
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create policy demo_internal_audit_events_current_sandbox on app.demo_internal_audit_events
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

  update app.demo_authorization_objects object
  set version = object.version + 1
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

create or replace function app.record_demo_command_denial(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_key text,
  p_identity_revision integer,
  p_object_id uuid,
  p_command_key text,
  p_reason_code text
)
returns void
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_object app.demo_authorization_objects%rowtype;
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

  select object.* into strict v_object
  from app.demo_authorization_objects object
  where object.sandbox_id = p_sandbox_id
    and object.id = p_object_id;

  insert into app.demo_internal_audit_events (
    sandbox_id,
    identity_key,
    role_snapshot,
    object_id,
    object_key_snapshot,
    action_key,
    outcome,
    reason_code,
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
    'denied',
    p_reason_code,
    jsonb_build_object('identityRevision', p_identity_revision),
    transaction_timestamp()
  );
end
$$;

revoke all on app.demo_command_records from public;
revoke all on app.demo_internal_audit_events from public;
revoke all on function app.execute_demo_command(uuid, text, text, integer, uuid, text, integer, uuid) from public;
revoke all on function app.record_demo_command_denial(uuid, text, text, integer, uuid, text, text) from public;

grant select, insert on app.demo_command_records to weilu_app;
grant select, insert on app.demo_internal_audit_events to weilu_app;
grant execute on function app.execute_demo_command(uuid, text, text, integer, uuid, text, integer, uuid) to weilu_app;
grant execute on function app.record_demo_command_denial(uuid, text, text, integer, uuid, text, text) to weilu_app;
