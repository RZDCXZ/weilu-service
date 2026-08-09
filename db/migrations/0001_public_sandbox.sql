create schema if not exists app;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'weilu_app') then
    create role weilu_app
      nologin
      nosuperuser
      nocreatedb
      nocreaterole
      noinherit
      nobypassrls;
  end if;
end
$$;

create table app.demo_sandboxes (
  id uuid primary key,
  request_id uuid not null,
  generation integer not null check (generation > 0),
  created_at timestamptz not null,
  expires_at timestamptz not null,
  tour_entry text not null check (tour_entry in ('WL-SAL03', 'WL-CUS04')),
  constraint demo_sandboxes_fixed_ttl check (expires_at = created_at + interval '24 hours'),
  constraint demo_sandboxes_sandbox_request_unique unique (id, request_id),
  constraint demo_sandboxes_sandbox_generation_unique unique (id, generation)
);

create table app.sandbox_sessions (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  token_hash text not null,
  created_at timestamptz not null,
  expires_at timestamptz not null,
  primary key (sandbox_id, token_hash),
  constraint sandbox_sessions_expiry_valid check (expires_at > created_at)
);

create index sandbox_sessions_expiry_idx
  on app.sandbox_sessions (sandbox_id, expires_at);

create table app.sandbox_role_presets (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  identity_key text not null,
  display_name text not null,
  role_key text not null,
  scope_label text not null,
  is_default boolean not null default false,
  primary key (sandbox_id, identity_key),
  constraint sandbox_role_presets_sandbox_role_name_unique
    unique (sandbox_id, role_key, display_name)
);

create unique index sandbox_role_presets_one_default_idx
  on app.sandbox_role_presets (sandbox_id)
  where is_default;

create table app.sandbox_tour_progress (
  sandbox_id uuid not null,
  identity_key text not null,
  entry_screen text not null,
  current_screen text not null,
  updated_at timestamptz not null,
  primary key (sandbox_id, identity_key),
  constraint sandbox_tour_progress_role_fk
    foreign key (sandbox_id, identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
    on delete cascade,
  constraint sandbox_tour_progress_sandbox_current_unique
    unique (sandbox_id, identity_key, current_screen)
);

alter table app.demo_sandboxes enable row level security;
alter table app.demo_sandboxes force row level security;
alter table app.sandbox_sessions enable row level security;
alter table app.sandbox_sessions force row level security;
alter table app.sandbox_role_presets enable row level security;
alter table app.sandbox_role_presets force row level security;
alter table app.sandbox_tour_progress enable row level security;
alter table app.sandbox_tour_progress force row level security;

create policy demo_sandboxes_current_sandbox on app.demo_sandboxes
  using (id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create policy sandbox_sessions_current_sandbox on app.sandbox_sessions
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create policy sandbox_role_presets_current_sandbox on app.sandbox_role_presets
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create policy sandbox_tour_progress_current_sandbox on app.sandbox_tour_progress
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create or replace function app.provision_demo_sandbox(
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
  role_key text
)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_sandbox app.demo_sandboxes%rowtype;
  v_replayed boolean := false;
  v_entry text;
  v_default_identity text;
begin
  if p_mode not in ('full', 'quick') then
    raise exception using errcode = '22023', message = 'WEILU_INVALID_DEMO_MODE';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_sandbox_id::text, 0));
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  v_entry := case when p_mode = 'full' then 'WL-SAL03' else 'WL-CUS04' end;
  v_default_identity := case when p_mode = 'full' then 'sales' else 'customer_admin' end;

  select ds.* into v_sandbox
  from app.demo_sandboxes ds
  where ds.id = p_sandbox_id;

  if found then
    if v_sandbox.request_id <> p_request_id or v_sandbox.tour_entry <> v_entry then
      raise exception using
        errcode = 'P0001',
        message = 'WEILU_IDEMPOTENCY_PAYLOAD_MISMATCH';
    end if;
    v_replayed := true;
  else
    insert into app.demo_sandboxes (
      id,
      request_id,
      generation,
      created_at,
      expires_at,
      tour_entry
    )
    values (
      p_sandbox_id,
      p_request_id,
      1,
      transaction_timestamp(),
      transaction_timestamp() + interval '24 hours',
      v_entry
    )
    returning * into v_sandbox;
  end if;

  insert into app.sandbox_sessions (
    sandbox_id,
    token_hash,
    created_at,
    expires_at
  )
  values (
    p_sandbox_id,
    p_session_token_hash,
    v_sandbox.created_at,
    v_sandbox.expires_at
  )
  on conflict on constraint sandbox_sessions_pkey do nothing;

  insert into app.sandbox_role_presets (
    sandbox_id,
    identity_key,
    display_name,
    role_key,
    scope_label,
    is_default
  )
  values
    (p_sandbox_id, 'sales', '林夏', '销售', '商业与交付关系', v_default_identity = 'sales'),
    (p_sandbox_id, 'dispatch', '罗宁', '调度', '服务请求与唯一责任', false),
    (p_sandbox_id, 'engineer', '陈川', '工程师', '本人任务与现场证据', false),
    (p_sandbox_id, 'warehouse', '何平', '仓库人员', '备件数量与实物责任', false),
    (p_sandbox_id, 'supervisor', '许峥', '主管', '安全、例外、指标与审计', false),
    (p_sandbox_id, 'customer_admin', '周岚', '客户管理员', '青城云栖里民宿', v_default_identity = 'customer_admin')
  on conflict on constraint sandbox_role_presets_pkey do nothing;

  insert into app.sandbox_tour_progress (
    sandbox_id,
    identity_key,
    entry_screen,
    current_screen,
    updated_at
  )
  values (
    p_sandbox_id,
    v_default_identity,
    v_entry,
    v_entry,
    transaction_timestamp()
  )
  on conflict on constraint sandbox_tour_progress_pkey do nothing;

  return query
  select
    v_sandbox.id,
    v_sandbox.generation,
    v_sandbox.created_at,
    v_sandbox.expires_at,
    v_sandbox.tour_entry,
    v_replayed,
    rp.identity_key,
    rp.display_name,
    rp.role_key
  from app.sandbox_role_presets rp
  where rp.sandbox_id = p_sandbox_id
    and rp.is_default;
end
$$;

create or replace function app.read_current_sandbox(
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
  role_key text
)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);

  return query
  select
    ds.id,
    ds.generation,
    ds.created_at,
    ds.expires_at,
    ds.tour_entry,
    false,
    rp.identity_key,
    rp.display_name,
    rp.role_key
  from app.demo_sandboxes ds
  join app.sandbox_sessions ss
    on ss.sandbox_id = ds.id
   and ss.token_hash = p_session_token_hash
  join app.sandbox_role_presets rp
    on rp.sandbox_id = ds.id
   and rp.is_default
  join app.sandbox_tour_progress tp
    on tp.sandbox_id = rp.sandbox_id
   and tp.identity_key = rp.identity_key
  where ds.id = p_sandbox_id
    and ds.expires_at > transaction_timestamp()
    and ss.expires_at > transaction_timestamp();
end
$$;

revoke all on schema app from public;
revoke all on all tables in schema app from public;
revoke all on all functions in schema app from public;

grant usage on schema app to weilu_app;
grant select, insert, update on app.demo_sandboxes to weilu_app;
grant select, insert, update on app.sandbox_sessions to weilu_app;
grant select, insert, update on app.sandbox_role_presets to weilu_app;
grant select, insert, update on app.sandbox_tour_progress to weilu_app;
grant execute on function app.provision_demo_sandbox(uuid, uuid, text, text) to weilu_app;
grant execute on function app.read_current_sandbox(uuid, text) to weilu_app;
