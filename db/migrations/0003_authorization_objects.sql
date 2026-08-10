create table app.demo_customers (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  customer_key text not null,
  display_name text not null,
  primary key (sandbox_id, customer_key)
);

create table app.demo_customer_memberships (
  sandbox_id uuid not null,
  identity_key text not null,
  customer_key text not null,
  membership_role text not null check (
    membership_role in ('customer_admin', 'customer_operator')
  ),
  primary key (sandbox_id, identity_key, customer_key),
  constraint demo_customer_memberships_identity_fk
    foreign key (sandbox_id, identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
    on delete cascade,
  constraint demo_customer_memberships_customer_fk
    foreign key (sandbox_id, customer_key)
    references app.demo_customers (sandbox_id, customer_key)
    on delete cascade
);

create table app.demo_authorization_objects (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  object_key text not null,
  object_type text not null,
  title text not null,
  customer_key text not null,
  assigned_identity_key text,
  proposed_by_identity_key text,
  customer_visible boolean not null default false,
  version integer not null default 1 check (version > 0),
  sort_order integer not null,
  primary key (sandbox_id, id),
  constraint demo_authorization_objects_key_unique
    unique (sandbox_id, object_key),
  constraint demo_authorization_objects_customer_fk
    foreign key (sandbox_id, customer_key)
    references app.demo_customers (sandbox_id, customer_key)
    on delete cascade,
  constraint demo_authorization_objects_assigned_identity_fk
    foreign key (sandbox_id, assigned_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint demo_authorization_objects_proposer_identity_fk
    foreign key (sandbox_id, proposed_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
);

create unique index demo_authorization_objects_sort_order_unique
  on app.demo_authorization_objects (sandbox_id, sort_order);

alter table app.demo_customers enable row level security;
alter table app.demo_customers force row level security;
alter table app.demo_customer_memberships enable row level security;
alter table app.demo_customer_memberships force row level security;
alter table app.demo_authorization_objects enable row level security;
alter table app.demo_authorization_objects force row level security;

create policy demo_customers_current_sandbox on app.demo_customers
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create policy demo_customer_memberships_current_sandbox on app.demo_customer_memberships
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create policy demo_authorization_objects_current_sandbox on app.demo_authorization_objects
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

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
    (p_sandbox_id, 'WR-20260809-003', 'warranty_review', '接触器质保争议复核', 'qingcheng-yunqili', 'reviewer', 'supervisor', false, 6),
    (p_sandbox_id, 'SR-HIDDEN-001', 'service_request', '其他客户服务请求', 'hidden-customer', 'dispatch', null, true, 7)
  on conflict on constraint demo_authorization_objects_key_unique do nothing;
end
$$;

create or replace function app.provision_demo_sandbox_v3(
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
  available_identities jsonb
)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_base record;
begin
  select * into strict v_base
  from app.provision_demo_sandbox_v2(
    p_sandbox_id,
    p_request_id,
    p_session_token_hash,
    p_mode
  );

  perform app.seed_demo_authorization_data(p_sandbox_id);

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
    v_base.available_identities;
end
$$;

create or replace function app.list_demo_objects(
  p_sandbox_id uuid,
  p_session_token_hash text
)
returns table (
  identity_key text,
  display_name text,
  objects jsonb
)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);

  select identity.* into v_identity
  from app.sandbox_sessions ss
  join app.sandbox_role_presets identity
    on identity.sandbox_id = ss.sandbox_id
   and identity.identity_key = ss.current_identity_key
  where ss.sandbox_id = p_sandbox_id
    and ss.token_hash = p_session_token_hash
    and ss.expires_at > transaction_timestamp();

  if not found then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_SANDBOX_SESSION_INVALID';
  end if;

  return query
  select
    v_identity.identity_key,
    v_identity.display_name,
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', object.id,
          'objectKey', object.object_key,
          'objectType', object.object_type,
          'title', object.title,
          'customerName', customer.display_name,
          'version', object.version
        )
        order by object.sort_order
      ) filter (where object.id is not null),
      '[]'::jsonb
    )
  from app.demo_authorization_objects object
  join app.demo_customers customer
    on customer.sandbox_id = object.sandbox_id
   and customer.customer_key = object.customer_key
  where object.sandbox_id = p_sandbox_id
    and (
      (v_identity.identity_key = 'sales' and object.object_type in ('lead', 'installation_contract'))
      or (v_identity.identity_key = 'dispatch' and object.object_type in ('service_request', 'work_order'))
      or (v_identity.identity_key = 'engineer' and object.assigned_identity_key = 'engineer')
      or (v_identity.identity_key = 'warehouse' and object.object_type = 'parts_request')
      or v_identity.identity_key = 'supervisor'
      or (v_identity.identity_key = 'reviewer' and object.object_type = 'warranty_review')
      or (
        v_identity.identity_key in ('customer_admin', 'customer_operator')
        and object.customer_visible
        and exists (
          select 1
          from app.demo_customer_memberships membership
          where membership.sandbox_id = object.sandbox_id
            and membership.identity_key = v_identity.identity_key
            and membership.customer_key = object.customer_key
        )
      )
    );
end
$$;

do $$
declare
  v_sandbox_id uuid;
begin
  for v_sandbox_id in select id from app.demo_sandboxes loop
    perform app.seed_demo_authorization_data(v_sandbox_id);
  end loop;
end
$$;

revoke all on app.demo_customers from public;
revoke all on app.demo_customer_memberships from public;
revoke all on app.demo_authorization_objects from public;
revoke all on function app.seed_demo_authorization_data(uuid) from public;
revoke all on function app.provision_demo_sandbox_v3(uuid, uuid, text, text) from public;
revoke all on function app.list_demo_objects(uuid, text) from public;

grant select, insert on app.demo_customers to weilu_app;
grant select, insert on app.demo_customer_memberships to weilu_app;
grant select, insert, update on app.demo_authorization_objects to weilu_app;
grant execute on function app.seed_demo_authorization_data(uuid) to weilu_app;
grant execute on function app.provision_demo_sandbox_v3(uuid, uuid, text, text) to weilu_app;
grant execute on function app.list_demo_objects(uuid, text) to weilu_app;
