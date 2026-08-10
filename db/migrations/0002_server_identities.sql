alter table app.sandbox_role_presets
  add column if not exists responsibility text,
  add column if not exists default_screen text,
  add column if not exists sort_order integer;

insert into app.sandbox_role_presets (
  sandbox_id,
  identity_key,
  display_name,
  role_key,
  scope_label,
  is_default,
  responsibility,
  default_screen,
  sort_order
)
select
  ds.id,
  identity.identity_key,
  identity.display_name,
  identity.role_key,
  identity.scope_label,
  false,
  identity.responsibility,
  identity.default_screen,
  identity.sort_order
from app.demo_sandboxes ds
cross join (
  values
    (
      'customer_operator',
      '唐唯',
      '客户操作员',
      '青城云栖里民宿 · 操作范围',
      '查看本客户站点和设备、提交与补充服务请求并执行服务验收',
      'WL-CUS01',
      7
    ),
    (
      'reviewer',
      '顾言',
      '独立复核主管',
      '质保争议与高风险复核',
      '独立复核争议与高风险事项，形成新记录且不覆盖原事实',
      'WL-SUP05',
      8
    )
) as identity (
  identity_key,
  display_name,
  role_key,
  scope_label,
  responsibility,
  default_screen,
  sort_order
)
on conflict on constraint sandbox_role_presets_pkey do nothing;

update app.sandbox_role_presets
set
  responsibility = case identity_key
    when 'sales' then '推进线索、客户商业资料、合同与首位客户管理员邀请'
    when 'dispatch' then '安排勘察、安装与售后工作，并完成分诊、派工和规则内转派'
    when 'engineer' then '执行本人现场任务并提交证据、测试、诊断与备件申请'
    when 'warehouse' then '管理备件目录、预留、发放、退回验收与盘点提议'
    when 'supervisor' then '监督完整业务事实并审批受控例外，同时受领域不变量约束'
    when 'customer_admin' then '管理本客户成员、确认合同与维修方案并执行安装和服务验收'
    when 'customer_operator' then '查看本客户站点和设备、提交与补充服务请求并执行服务验收'
    when 'reviewer' then '独立复核争议与高风险事项，形成新记录且不覆盖原事实'
  end,
  default_screen = case identity_key
    when 'sales' then 'WL-SAL01'
    when 'dispatch' then 'WL-DSP01'
    when 'engineer' then 'WL-ENG01'
    when 'warehouse' then 'WL-WHS01'
    when 'supervisor' then 'WL-SUP01'
    when 'customer_admin' then 'WL-CUS01'
    when 'customer_operator' then 'WL-CUS01'
    when 'reviewer' then 'WL-SUP05'
  end,
  sort_order = case identity_key
    when 'sales' then 1
    when 'dispatch' then 2
    when 'engineer' then 3
    when 'warehouse' then 4
    when 'supervisor' then 5
    when 'customer_admin' then 6
    when 'customer_operator' then 7
    when 'reviewer' then 8
  end;

create unique index if not exists sandbox_role_presets_sort_order_unique
  on app.sandbox_role_presets (sandbox_id, sort_order);

alter table app.sandbox_sessions
  add column if not exists current_identity_key text,
  add column if not exists identity_revision integer not null default 1;

update app.sandbox_sessions ss
set current_identity_key = rp.identity_key
from app.sandbox_role_presets rp
where rp.sandbox_id = ss.sandbox_id
  and rp.is_default
  and ss.current_identity_key is null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'sandbox_sessions_current_identity_fk'
  ) then
    alter table app.sandbox_sessions
      add constraint sandbox_sessions_current_identity_fk
      foreign key (sandbox_id, current_identity_key)
      references app.sandbox_role_presets (sandbox_id, identity_key);
  end if;
end
$$;

create or replace function app.provision_demo_sandbox_v2(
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
  from app.provision_demo_sandbox(
    p_sandbox_id,
    p_request_id,
    p_session_token_hash,
    p_mode
  );

  insert into app.sandbox_role_presets (
    sandbox_id,
    identity_key,
    display_name,
    role_key,
    scope_label,
    is_default,
    responsibility,
    default_screen,
    sort_order
  )
  values
    (p_sandbox_id, 'sales', '林夏', '销售', '商业与交付关系', p_mode = 'full', '推进线索、客户商业资料、合同与首位客户管理员邀请', 'WL-SAL01', 1),
    (p_sandbox_id, 'dispatch', '罗宁', '调度', '服务请求与唯一责任', false, '安排勘察、安装与售后工作，并完成分诊、派工和规则内转派', 'WL-DSP01', 2),
    (p_sandbox_id, 'engineer', '陈川', '工程师', '本人任务与现场证据', false, '执行本人现场任务并提交证据、测试、诊断与备件申请', 'WL-ENG01', 3),
    (p_sandbox_id, 'warehouse', '何平', '仓库人员', '备件数量与实物责任', false, '管理备件目录、预留、发放、退回验收与盘点提议', 'WL-WHS01', 4),
    (p_sandbox_id, 'supervisor', '许峥', '主管', '安全、例外、指标与审计', false, '监督完整业务事实并审批受控例外，同时受领域不变量约束', 'WL-SUP01', 5),
    (p_sandbox_id, 'customer_admin', '周岚', '客户管理员', '青城云栖里民宿', p_mode = 'quick', '管理本客户成员、确认合同与维修方案并执行安装和服务验收', 'WL-CUS01', 6),
    (p_sandbox_id, 'customer_operator', '唐唯', '客户操作员', '青城云栖里民宿 · 操作范围', false, '查看本客户站点和设备、提交与补充服务请求并执行服务验收', 'WL-CUS01', 7),
    (p_sandbox_id, 'reviewer', '顾言', '独立复核主管', '质保争议与高风险复核', false, '独立复核争议与高风险事项，形成新记录且不覆盖原事实', 'WL-SUP05', 8)
  on conflict on constraint sandbox_role_presets_pkey do update
  set
    display_name = excluded.display_name,
    role_key = excluded.role_key,
    scope_label = excluded.scope_label,
    responsibility = excluded.responsibility,
    default_screen = excluded.default_screen,
    sort_order = excluded.sort_order;

  update app.sandbox_sessions
  set current_identity_key = coalesce(current_identity_key, v_base.identity_key)
  where sandbox_sessions.sandbox_id = p_sandbox_id
    and token_hash = p_session_token_hash;

  return query
  select
    ds.id,
    ds.generation,
    ds.created_at,
    ds.expires_at,
    ds.tour_entry,
    v_base.replayed,
    current_identity.identity_key,
    current_identity.display_name,
    current_identity.role_key,
    current_identity.scope_label,
    current_identity.responsibility,
    current_identity.default_screen,
    ss.identity_revision,
    (
      select jsonb_agg(
        jsonb_build_object(
          'identityKey', identity.identity_key,
          'displayName', identity.display_name,
          'role', identity.role_key,
          'scope', identity.scope_label,
          'responsibility', identity.responsibility,
          'landingScreen', identity.default_screen
        )
        order by identity.sort_order
      )
      from app.sandbox_role_presets identity
      where identity.sandbox_id = ds.id
    )
  from app.demo_sandboxes ds
  join app.sandbox_sessions ss
    on ss.sandbox_id = ds.id
   and ss.token_hash = p_session_token_hash
  join app.sandbox_role_presets current_identity
    on current_identity.sandbox_id = ss.sandbox_id
   and current_identity.identity_key = ss.current_identity_key
  where ds.id = p_sandbox_id;
end
$$;

create or replace function app.read_current_sandbox_v2(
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
  available_identities jsonb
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
    current_identity.identity_key,
    current_identity.display_name,
    current_identity.role_key,
    current_identity.scope_label,
    current_identity.responsibility,
    current_identity.default_screen,
    ss.identity_revision,
    (
      select jsonb_agg(
        jsonb_build_object(
          'identityKey', identity.identity_key,
          'displayName', identity.display_name,
          'role', identity.role_key,
          'scope', identity.scope_label,
          'responsibility', identity.responsibility,
          'landingScreen', identity.default_screen
        )
        order by identity.sort_order
      )
      from app.sandbox_role_presets identity
      where identity.sandbox_id = ds.id
    )
  from app.demo_sandboxes ds
  join app.sandbox_sessions ss
    on ss.sandbox_id = ds.id
   and ss.token_hash = p_session_token_hash
  join app.sandbox_role_presets current_identity
    on current_identity.sandbox_id = ss.sandbox_id
   and current_identity.identity_key = ss.current_identity_key
  where ds.id = p_sandbox_id
    and ds.expires_at > transaction_timestamp()
    and ss.expires_at > transaction_timestamp();
end
$$;

revoke all on function app.provision_demo_sandbox_v2(uuid, uuid, text, text) from public;
revoke all on function app.read_current_sandbox_v2(uuid, text) from public;
grant execute on function app.provision_demo_sandbox_v2(uuid, uuid, text, text) to weilu_app;
grant execute on function app.read_current_sandbox_v2(uuid, text) to weilu_app;

create or replace function app.switch_demo_identity(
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
  available_identities jsonb
)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_session app.sandbox_sessions%rowtype;
  v_target app.sandbox_role_presets%rowtype;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);

  select ss.* into v_session
  from app.sandbox_sessions ss
  where ss.sandbox_id = p_sandbox_id
    and ss.token_hash = p_session_token_hash
    and ss.expires_at > transaction_timestamp()
  for update;

  if not found then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_SANDBOX_SESSION_INVALID';
  end if;

  if v_session.identity_revision <> p_expected_identity_revision then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_IDENTITY_REVISION_MISMATCH';
  end if;

  select identity.* into v_target
  from app.sandbox_role_presets identity
  where identity.sandbox_id = p_sandbox_id
    and identity.identity_key = p_identity_key;

  if not found then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_IDENTITY_NOT_FOUND';
  end if;

  update app.sandbox_sessions ss
  set
    current_identity_key = v_target.identity_key,
    identity_revision = ss.identity_revision + 1
  where ss.sandbox_id = p_sandbox_id
    and ss.token_hash = p_session_token_hash
  returning ss.* into v_session;

  insert into app.sandbox_tour_progress (
    sandbox_id,
    identity_key,
    entry_screen,
    current_screen,
    updated_at
  )
  values (
    p_sandbox_id,
    v_target.identity_key,
    v_target.default_screen,
    v_target.default_screen,
    transaction_timestamp()
  )
  on conflict on constraint sandbox_tour_progress_pkey do update
  set
    current_screen = excluded.current_screen,
    updated_at = excluded.updated_at;

  return query
  select
    ds.id,
    ds.generation,
    ds.created_at,
    ds.expires_at,
    ds.tour_entry,
    false,
    v_target.identity_key,
    v_target.display_name,
    v_target.role_key,
    v_target.scope_label,
    v_target.responsibility,
    v_target.default_screen,
    v_session.identity_revision,
    (
      select jsonb_agg(
        jsonb_build_object(
          'identityKey', identity.identity_key,
          'displayName', identity.display_name,
          'role', identity.role_key,
          'scope', identity.scope_label,
          'responsibility', identity.responsibility,
          'landingScreen', identity.default_screen
        )
        order by identity.sort_order
      )
      from app.sandbox_role_presets identity
      where identity.sandbox_id = ds.id
    )
  from app.demo_sandboxes ds
  where ds.id = p_sandbox_id
    and ds.expires_at > transaction_timestamp();
end
$$;

revoke all on function app.switch_demo_identity(uuid, text, text, integer) from public;
grant execute on function app.switch_demo_identity(uuid, text, text, integer) to weilu_app;
