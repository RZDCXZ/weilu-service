create table app.crm_sales_owners (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  owner_key text not null,
  display_name text not null,
  active boolean not null default true,
  sort_order integer not null,
  primary key (sandbox_id, owner_key),
  constraint crm_sales_owners_sort_unique unique (sandbox_id, sort_order)
);

create table app.crm_leads (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  id uuid not null,
  reference text not null,
  organization_name text not null,
  contact_name text not null,
  region text not null,
  installation_need text not null,
  source text not null,
  stage text not null check (
    stage in ('new', 'contacted', 'qualified', 'converted', 'lost')
  ),
  owner_key text not null,
  next_step text,
  next_step_at timestamptz,
  loss_reason text,
  version integer not null default 1 check (version > 0),
  created_by_identity_key text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint crm_leads_reference_unique unique (sandbox_id, reference),
  constraint crm_leads_owner_fk foreign key (sandbox_id, owner_key)
    references app.crm_sales_owners (sandbox_id, owner_key) on delete cascade,
  constraint crm_leads_creator_fk
    foreign key (sandbox_id, created_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key) on delete cascade,
  constraint crm_leads_next_step_complete check (
    (next_step is null and next_step_at is null)
    or (next_step is not null and next_step_at is not null)
  ),
  constraint crm_leads_lost_reason check (
    (stage = 'lost' and loss_reason is not null)
    or (stage <> 'lost' and loss_reason is null)
  )
);

create index crm_leads_work_queue_idx
  on app.crm_leads (sandbox_id, owner_key, stage, next_step_at);

create table app.crm_lead_follow_ups (
  sandbox_id uuid not null,
  event_id uuid not null default gen_random_uuid(),
  lead_id uuid not null,
  occurred_at timestamptz not null,
  communication_fact text not null,
  outcome text not null,
  next_step text not null,
  next_step_at timestamptz not null,
  recorded_by_identity_key text not null,
  recorded_at timestamptz not null,
  primary key (sandbox_id, event_id),
  constraint crm_lead_follow_ups_lead_fk foreign key (sandbox_id, lead_id)
    references app.crm_leads (sandbox_id, id) on delete cascade,
  constraint crm_lead_follow_ups_identity_fk
    foreign key (sandbox_id, recorded_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key) on delete cascade
);

create table app.crm_lead_owner_events (
  sandbox_id uuid not null,
  event_id uuid not null default gen_random_uuid(),
  lead_id uuid not null,
  from_owner_key text,
  to_owner_key text not null,
  reason text not null,
  changed_by_identity_key text not null,
  occurred_at timestamptz not null,
  primary key (sandbox_id, event_id),
  constraint crm_lead_owner_events_lead_fk foreign key (sandbox_id, lead_id)
    references app.crm_leads (sandbox_id, id) on delete cascade,
  constraint crm_lead_owner_events_from_owner_fk
    foreign key (sandbox_id, from_owner_key)
    references app.crm_sales_owners (sandbox_id, owner_key) on delete cascade,
  constraint crm_lead_owner_events_to_owner_fk
    foreign key (sandbox_id, to_owner_key)
    references app.crm_sales_owners (sandbox_id, owner_key) on delete cascade,
  constraint crm_lead_owner_events_identity_fk
    foreign key (sandbox_id, changed_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key) on delete cascade
);

create table app.crm_lead_stage_events (
  sandbox_id uuid not null,
  event_id uuid not null default gen_random_uuid(),
  lead_id uuid not null,
  from_stage text,
  to_stage text not null check (
    to_stage in ('new', 'contacted', 'qualified', 'converted', 'lost')
  ),
  reason text,
  changed_by_identity_key text not null,
  occurred_at timestamptz not null,
  primary key (sandbox_id, event_id),
  constraint crm_lead_stage_events_lead_fk foreign key (sandbox_id, lead_id)
    references app.crm_leads (sandbox_id, id) on delete cascade,
  constraint crm_lead_stage_events_from_stage_check check (
    from_stage is null
    or from_stage in ('new', 'contacted', 'qualified', 'converted', 'lost')
  ),
  constraint crm_lead_stage_events_identity_fk
    foreign key (sandbox_id, changed_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key) on delete cascade
);

create table app.crm_lead_timeline_events (
  sandbox_id uuid not null,
  event_id uuid not null default gen_random_uuid(),
  lead_id uuid not null,
  event_key text not null,
  summary text not null,
  safe_metadata jsonb not null default '{}'::jsonb,
  identity_key text not null,
  correlation_number text not null,
  occurred_at timestamptz not null,
  primary key (sandbox_id, event_id),
  constraint crm_lead_timeline_events_lead_fk foreign key (sandbox_id, lead_id)
    references app.crm_leads (sandbox_id, id) on delete cascade,
  constraint crm_lead_timeline_events_identity_fk
    foreign key (sandbox_id, identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key) on delete cascade
);

create table app.crm_lead_audit_events (
  sandbox_id uuid not null,
  event_id uuid not null default gen_random_uuid(),
  lead_id uuid not null,
  identity_key text not null,
  role_snapshot text not null,
  action_key text not null,
  outcome text not null check (outcome in ('allowed', 'denied')),
  allowed_diff jsonb not null default '{}'::jsonb,
  reason text,
  correlation_number text not null,
  idempotency_key uuid,
  safe_metadata jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null,
  primary key (sandbox_id, event_id),
  constraint crm_lead_audit_events_lead_fk foreign key (sandbox_id, lead_id)
    references app.crm_leads (sandbox_id, id) on delete cascade,
  constraint crm_lead_audit_events_identity_fk
    foreign key (sandbox_id, identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key) on delete cascade
);

create table app.crm_lead_command_records (
  sandbox_id uuid not null,
  idempotency_key uuid not null,
  lead_id uuid not null,
  identity_key text not null,
  command_key text not null,
  expected_version integer,
  payload_hash text not null,
  result_version integer not null,
  result_snapshot jsonb not null,
  completed_at timestamptz not null,
  primary key (sandbox_id, idempotency_key),
  constraint crm_lead_command_records_lead_fk foreign key (sandbox_id, lead_id)
    references app.crm_leads (sandbox_id, id) on delete cascade,
  constraint crm_lead_command_records_identity_fk
    foreign key (sandbox_id, identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key) on delete cascade
);

alter table app.crm_sales_owners enable row level security;
alter table app.crm_sales_owners force row level security;
alter table app.crm_leads enable row level security;
alter table app.crm_leads force row level security;
alter table app.crm_lead_follow_ups enable row level security;
alter table app.crm_lead_follow_ups force row level security;
alter table app.crm_lead_owner_events enable row level security;
alter table app.crm_lead_owner_events force row level security;
alter table app.crm_lead_stage_events enable row level security;
alter table app.crm_lead_stage_events force row level security;
alter table app.crm_lead_timeline_events enable row level security;
alter table app.crm_lead_timeline_events force row level security;
alter table app.crm_lead_audit_events enable row level security;
alter table app.crm_lead_audit_events force row level security;
alter table app.crm_lead_command_records enable row level security;
alter table app.crm_lead_command_records force row level security;

create policy crm_sales_owners_current_sandbox on app.crm_sales_owners
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create policy crm_leads_current_sandbox on app.crm_leads
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create policy crm_lead_follow_ups_current_sandbox on app.crm_lead_follow_ups
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy crm_lead_owner_events_current_sandbox on app.crm_lead_owner_events
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy crm_lead_stage_events_current_sandbox on app.crm_lead_stage_events
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy crm_lead_timeline_events_current_sandbox on app.crm_lead_timeline_events
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy crm_lead_audit_events_current_sandbox on app.crm_lead_audit_events
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy crm_lead_command_records_current_sandbox on app.crm_lead_command_records
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create or replace function app.seed_crm_leads(p_sandbox_id uuid)
returns void
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_anchor_at timestamptz;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);

  select sandbox.created_at into strict v_anchor_at
  from app.demo_sandboxes sandbox
  where sandbox.id = p_sandbox_id;

  insert into app.crm_sales_owners (
    sandbox_id, owner_key, display_name, sort_order
  )
  values
    (p_sandbox_id, 'sales', '林夏', 1),
    (p_sandbox_id, 'sales-liang', '梁悦', 2),
    (p_sandbox_id, 'sales-he', '贺敏', 3)
  on conflict on constraint crm_sales_owners_pkey do nothing;

  insert into app.crm_leads (
    sandbox_id,
    id,
    reference,
    organization_name,
    contact_name,
    region,
    installation_need,
    source,
    stage,
    owner_key,
    next_step,
    next_step_at,
    loss_reason,
    created_by_identity_key,
    created_at,
    updated_at
  )
  select
    p_sandbox_id,
    app.demo_seed_uuid(p_sandbox_id, seed.seed_key),
    'LEAD-'
      || to_char(
        (v_anchor_at at time zone 'Asia/Shanghai')::date + seed.created_day,
        'YYYYMMDD'
      )
      || '-'
      || lpad(seed.sequence::text, 3, '0'),
    seed.organization_name,
    seed.contact_name,
    seed.region,
    seed.installation_need,
    seed.source,
    seed.stage,
    seed.owner_key,
    seed.next_step,
    case
      when seed.next_day is null then null
      else v_anchor_at + make_interval(days => seed.next_day, hours => seed.next_hour)
    end,
    seed.loss_reason,
    'sales',
    v_anchor_at + make_interval(days => seed.created_day),
    v_anchor_at + make_interval(days => seed.updated_day)
  from (values
    ('crm-lead-primary', 7, '青城云栖里民宿', '周岚', '成都 · 都江堰', '经营场所安装 4 台 7kW 交流充电设备', '合作伙伴转介', 'converted', 'sales', null::text, null::integer, 0, -181, -173, null::text),
    ('crm-lead-001', 1, '锦江合成设计工作室', '苏女士', '成都 · 锦江', '地下车位安装 2 台', '官网咨询', 'new', 'sales', '确认物业配电资料', 1, 10, -4, -1, null),
    ('crm-lead-002', 2, '高新合成科创中心', '魏先生', '成都 · 高新', '园区安装 6 台', '客户转介', 'contacted', 'sales', '回访容量评估结果', -1, 9, -12, -2, null),
    ('crm-lead-003', 3, '武侯合成公寓', '陈女士', '成都 · 武侯', '停车区安装 3 台', '合作伙伴转介', 'qualified', 'sales', '预约现场勘察', 0, 14, -18, -1, null),
    ('crm-lead-004', 4, '青羊合成书店', '罗先生', '成都 · 青羊', '经营场所安装 1 台', '到店咨询', 'contacted', 'sales-liang', '补充停车位照片', 2, 11, -9, -1, null),
    ('crm-lead-005', 5, '成华合成社区中心', '孔女士', '成都 · 成华', '公共区域安装 4 台', '官网咨询', 'new', 'sales-he', '首次电话沟通', -2, 15, -6, -2, null),
    ('crm-lead-006', 6, '天府合成咖啡工坊', '杜先生', '成都 · 天府新区', '门店安装 2 台', '活动登记', 'qualified', 'sales', '确认勘察时段', 3, 9, -21, -1, null),
    ('crm-lead-008', 8, '金牛合成物流站', '许先生', '成都 · 金牛', '场站安装 5 台', '客户转介', 'lost', 'sales-liang', null, null, 0, -30, -8, '近期不再推进场地改造'),
    ('crm-lead-009', 9, '龙泉合成民宿', '唐女士', '成都 · 龙泉驿', '民宿安装 3 台', '合作伙伴转介', 'contacted', 'sales', '确认经营主体资料', -3, 10, -14, -3, null),
    ('crm-lead-010', 10, '温江合成花园酒店', '顾先生', '成都 · 温江', '停车区安装 4 台', '官网咨询', 'new', 'sales-he', '发送需求清单', 4, 13, -3, -1, null),
    ('crm-lead-011', 11, '郫都合成制造园', '何女士', '成都 · 郫都', '员工停车区安装 8 台', '活动登记', 'qualified', 'sales-liang', '安排勘察工程师', 1, 16, -24, -2, null),
    ('crm-lead-012', 12, '双流合成航空服务部', '莫先生', '成都 · 双流', '办公区安装 2 台', '客户转介', 'contacted', 'sales', '核对供电容量', 0, 16, -11, -1, null),
    ('crm-lead-013', 13, '新都合成家居馆', '沈女士', '成都 · 新都', '门店安装 2 台', '官网咨询', 'lost', 'sales-he', null, null, 0, -40, -6, '客户选择暂停安装计划'),
    ('crm-lead-014', 14, '青白江合成仓储点', '田先生', '成都 · 青白江', '仓储区安装 3 台', '合作伙伴转介', 'new', 'sales-liang', '完成首次联系', 5, 9, -2, -1, null),
    ('crm-lead-015', 15, '简阳合成服务区', '范女士', '成都 · 简阳', '停车区安装 5 台', '客户转介', 'contacted', 'sales-he', '回访场地资料', -1, 17, -15, -2, null),
    ('crm-lead-016', 16, '蒲江合成果园民宿', '叶先生', '成都 · 蒲江', '民宿安装 2 台', '官网咨询', 'qualified', 'sales', '确认勘察授权', 6, 10, -19, -1, null),
    ('crm-lead-017', 17, '邛崃合成文旅中心', '吕女士', '成都 · 邛崃', '停车区安装 4 台', '活动登记', 'new', 'sales-liang', '发送首次沟通信息', 1, 15, -5, -1, null),
    ('crm-lead-018', 18, '大邑合成山居', '秦先生', '成都 · 大邑', '民宿安装 3 台', '合作伙伴转介', 'contacted', 'sales', '确认下一次沟通时间', -2, 11, -13, -2, null)
  ) as seed(
    seed_key,
    sequence,
    organization_name,
    contact_name,
    region,
    installation_need,
    source,
    stage,
    owner_key,
    next_step,
    next_day,
    next_hour,
    created_day,
    updated_day,
    loss_reason
  )
  on conflict on constraint crm_leads_reference_unique do nothing;

  insert into app.crm_lead_owner_events (
    sandbox_id,
    event_id,
    lead_id,
    from_owner_key,
    to_owner_key,
    reason,
    changed_by_identity_key,
    occurred_at
  )
  select
    lead.sandbox_id,
    app.demo_seed_uuid(p_sandbox_id, 'crm-owner-initial:' || lead.reference),
    lead.id,
    null,
    lead.owner_key,
    '创建线索时指定负责人',
    'sales',
    lead.created_at
  from app.crm_leads lead
  where lead.sandbox_id = p_sandbox_id
  on conflict on constraint crm_lead_owner_events_pkey do nothing;

  insert into app.crm_lead_stage_events (
    sandbox_id,
    event_id,
    lead_id,
    from_stage,
    to_stage,
    reason,
    changed_by_identity_key,
    occurred_at
  )
  select
    lead.sandbox_id,
    app.demo_seed_uuid(p_sandbox_id, 'crm-stage-initial:' || lead.reference),
    lead.id,
    null,
    lead.stage,
    case when lead.stage = 'lost' then lead.loss_reason else '创建线索' end,
    'sales',
    lead.created_at
  from app.crm_leads lead
  where lead.sandbox_id = p_sandbox_id
    and lead.id <> app.demo_seed_uuid(p_sandbox_id, 'crm-lead-primary')
  on conflict on constraint crm_lead_stage_events_pkey do nothing;

  insert into app.crm_lead_stage_events (
    sandbox_id,
    event_id,
    lead_id,
    from_stage,
    to_stage,
    reason,
    changed_by_identity_key,
    occurred_at
  )
  values
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'crm-primary-stage-new'), app.demo_seed_uuid(p_sandbox_id, 'crm-lead-primary'), null, 'new', '合作伙伴转介形成安装需求', 'sales', v_anchor_at - interval '181 days'),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'crm-primary-stage-contacted'), app.demo_seed_uuid(p_sandbox_id, 'crm-lead-primary'), 'new', 'contacted', '完成首次需求沟通', 'sales', v_anchor_at - interval '178 days'),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'crm-primary-stage-qualified'), app.demo_seed_uuid(p_sandbox_id, 'crm-lead-primary'), 'contacted', 'qualified', '确认经营客户、联系人和首个站点', 'sales', v_anchor_at - interval '176 days'),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'crm-primary-stage-converted'), app.demo_seed_uuid(p_sandbox_id, 'crm-lead-primary'), 'qualified', 'converted', '原子转化为客户、联系人和站点', 'sales', v_anchor_at - interval '173 days')
  on conflict on constraint crm_lead_stage_events_pkey do nothing;

  insert into app.crm_lead_follow_ups (
    sandbox_id,
    event_id,
    lead_id,
    occurred_at,
    communication_fact,
    outcome,
    next_step,
    next_step_at,
    recorded_by_identity_key,
    recorded_at
  )
  values
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'crm-primary-follow-up-1'), app.demo_seed_uuid(p_sandbox_id, 'crm-lead-primary'), v_anchor_at - interval '178 days', '与周岚完成首次沟通，确认民宿停车区计划安装四台设备。', '客户同意补充场地和物业资料。', '核对经营主体与站点资料', v_anchor_at - interval '177 days', 'sales', v_anchor_at - interval '178 days'),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'crm-primary-follow-up-2'), app.demo_seed_uuid(p_sandbox_id, 'crm-lead-primary'), v_anchor_at - interval '176 days', '核对经营主体、联系人、站点位置与四台设备安装需求。', '资料齐全，线索达到合格条件。', '发起线索转化', v_anchor_at - interval '173 days', 'sales', v_anchor_at - interval '176 days')
  on conflict on constraint crm_lead_follow_ups_pkey do nothing;

  insert into app.crm_lead_timeline_events (
    sandbox_id,
    event_id,
    lead_id,
    event_key,
    summary,
    safe_metadata,
    identity_key,
    correlation_number,
    occurred_at
  )
  values
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'crm-primary-timeline-created'), app.demo_seed_uuid(p_sandbox_id, 'crm-lead-primary'), 'lead-created', '合作伙伴转介形成线索并指定林夏负责', jsonb_build_object('stage', 'new', 'ownerKey', 'sales'), 'sales', 'CRM-SEED-LEAD01', v_anchor_at - interval '181 days'),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'crm-primary-timeline-follow-up-1'), app.demo_seed_uuid(p_sandbox_id, 'crm-lead-primary'), 'record-follow-up', '记录首次需求沟通与下一步', jsonb_build_object('resultVersion', 1), 'sales', 'CRM-SEED-LEAD02', v_anchor_at - interval '178 days'),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'crm-primary-timeline-contacted'), app.demo_seed_uuid(p_sandbox_id, 'crm-lead-primary'), 'advance-stage', '线索阶段推进为已联系', jsonb_build_object('stage', 'contacted'), 'sales', 'CRM-SEED-LEAD03', v_anchor_at - interval '178 days' + interval '1 minute'),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'crm-primary-timeline-follow-up-2'), app.demo_seed_uuid(p_sandbox_id, 'crm-lead-primary'), 'record-follow-up', '核对主体、联系人和站点资料', jsonb_build_object('resultVersion', 1), 'sales', 'CRM-SEED-LEAD04', v_anchor_at - interval '176 days'),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'crm-primary-timeline-qualified'), app.demo_seed_uuid(p_sandbox_id, 'crm-lead-primary'), 'advance-stage', '线索阶段推进为已合格', jsonb_build_object('stage', 'qualified'), 'sales', 'CRM-SEED-LEAD05', v_anchor_at - interval '176 days' + interval '1 minute'),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'crm-primary-timeline-converted'), app.demo_seed_uuid(p_sandbox_id, 'crm-lead-primary'), 'lead-converted', '原子创建客户、联系人和首个站点，原线索保留', jsonb_build_object('stage', 'converted'), 'sales', 'CRM-SEED-LEAD06', v_anchor_at - interval '173 days')
  on conflict on constraint crm_lead_timeline_events_pkey do nothing;
end
$$;

create or replace function app.provision_demo_sandbox_v5(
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
  from app.provision_demo_sandbox_v4(
    p_sandbox_id,
    p_request_id,
    p_session_token_hash,
    p_mode
  );

  perform app.seed_crm_leads(p_sandbox_id);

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
    v_base.seed_snapshot,
    v_base.journey_snapshot;
end
$$;

create or replace function app.crm_lead_snapshot_json(
  p_sandbox_id uuid,
  p_lead_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'id', lead.id,
    'reference', lead.reference,
    'organizationName', lead.organization_name,
    'contactName', lead.contact_name,
    'region', lead.region,
    'installationNeed', lead.installation_need,
    'source', lead.source,
    'stage', lead.stage,
    'owner', jsonb_build_object(
      'key', owner.owner_key,
      'displayName', owner.display_name
    ),
    'nextStep', lead.next_step,
    'nextStepAt', lead.next_step_at,
    'lossReason', lead.loss_reason,
    'version', lead.version,
    'createdAt', lead.created_at,
    'updatedAt', lead.updated_at
  )
  from app.crm_leads lead
  join app.crm_sales_owners owner
    on owner.sandbox_id = lead.sandbox_id
   and owner.owner_key = lead.owner_key
  where lead.sandbox_id = p_sandbox_id
    and lead.id = p_lead_id
$$;

create or replace function app.create_crm_lead(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_organization_name text,
  p_contact_name text,
  p_region text,
  p_installation_need text,
  p_source text,
  p_owner_key text,
  p_next_step text,
  p_next_step_at timestamptz
)
returns table (
  result_snapshot jsonb,
  replayed boolean,
  completed_at timestamptz
)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_existing app.crm_lead_command_records%rowtype;
  v_lead_id uuid := gen_random_uuid();
  v_reference text;
  v_completed_at timestamptz := transaction_timestamp();
  v_payload jsonb;
  v_payload_hash text;
  v_snapshot jsonb;
  v_correlation text := 'CRM-' || upper(substring(replace(p_idempotency_key::text, '-', '') from 1 for 12));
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
    and session.expires_at > transaction_timestamp();

  if not found then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_IDENTITY_REVISION_MISMATCH';
  end if;

  if v_identity.identity_key <> 'sales' then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_LEAD_ACCESS_FORBIDDEN';
  end if;

  v_payload := jsonb_build_object(
    'organizationName', p_organization_name,
    'contactName', p_contact_name,
    'region', p_region,
    'installationNeed', p_installation_need,
    'source', p_source,
    'ownerKey', p_owner_key,
    'nextStep', p_next_step,
    'nextStepAt', p_next_step_at
  );
  v_payload_hash := md5(v_payload::text);

  -- Serialize retries sharing one idempotency key so concurrent duplicates
  -- observe the committed command record instead of racing the write model.
  perform pg_advisory_xact_lock(
    hashtextextended(p_sandbox_id::text || ':' || p_idempotency_key::text, 0)
  );

  select command.* into v_existing
  from app.crm_lead_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;

  if found then
    if v_existing.identity_key <> v_identity.identity_key
      or v_existing.command_key <> 'create-lead'
      or v_existing.expected_version is not null
      or v_existing.payload_hash <> v_payload_hash then
      raise exception using
        errcode = 'P0001',
        message = 'WEILU_LEAD_IDEMPOTENCY_MISMATCH';
    end if;

    return query select v_existing.result_snapshot, true, v_existing.completed_at;
    return;
  end if;

  if not exists (
    select 1
    from app.crm_sales_owners owner
    where owner.sandbox_id = p_sandbox_id
      and owner.owner_key = p_owner_key
      and owner.active
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_LEAD_OWNER_INVALID';
  end if;

  perform 1
  from app.demo_sandboxes sandbox
  where sandbox.id = p_sandbox_id
  for update;

  v_reference := 'LEAD-'
    || to_char(v_completed_at at time zone 'Asia/Shanghai', 'YYYYMMDD')
    || '-'
    || lpad(((select count(*) from app.crm_leads lead where lead.sandbox_id = p_sandbox_id) + 1)::text, 3, '0');

  insert into app.crm_leads (
    sandbox_id,
    id,
    reference,
    organization_name,
    contact_name,
    region,
    installation_need,
    source,
    stage,
    owner_key,
    next_step,
    next_step_at,
    created_by_identity_key,
    created_at,
    updated_at
  )
  values (
    p_sandbox_id,
    v_lead_id,
    v_reference,
    p_organization_name,
    p_contact_name,
    p_region,
    p_installation_need,
    p_source,
    'new',
    p_owner_key,
    p_next_step,
    p_next_step_at,
    v_identity.identity_key,
    v_completed_at,
    v_completed_at
  );

  insert into app.crm_lead_owner_events (
    sandbox_id,
    lead_id,
    from_owner_key,
    to_owner_key,
    reason,
    changed_by_identity_key,
    occurred_at
  ) values (
    p_sandbox_id,
    v_lead_id,
    null,
    p_owner_key,
    '创建线索时指定负责人',
    v_identity.identity_key,
    v_completed_at
  );

  insert into app.crm_lead_stage_events (
    sandbox_id,
    lead_id,
    from_stage,
    to_stage,
    reason,
    changed_by_identity_key,
    occurred_at
  ) values (
    p_sandbox_id,
    v_lead_id,
    null,
    'new',
    '创建线索',
    v_identity.identity_key,
    v_completed_at
  );

  insert into app.crm_lead_timeline_events (
    sandbox_id,
    lead_id,
    event_key,
    summary,
    safe_metadata,
    identity_key,
    correlation_number,
    occurred_at
  ) values (
    p_sandbox_id,
    v_lead_id,
    'lead-created',
    '创建线索并指定唯一负责人',
    jsonb_build_object(
      'stage', 'new',
      'ownerKey', p_owner_key,
      'nextStepAt', p_next_step_at
    ),
    v_identity.identity_key,
    v_correlation,
    v_completed_at
  );

  insert into app.crm_lead_audit_events (
    sandbox_id,
    lead_id,
    identity_key,
    role_snapshot,
    action_key,
    outcome,
    allowed_diff,
    reason,
    correlation_number,
    idempotency_key,
    safe_metadata,
    occurred_at
  ) values (
    p_sandbox_id,
    v_lead_id,
    v_identity.identity_key,
    v_identity.role_key,
    'create-lead',
    'allowed',
    jsonb_build_object(
      'stage', jsonb_build_object('from', null, 'to', 'new'),
      'ownerKey', jsonb_build_object('from', null, 'to', p_owner_key),
      'nextStepAt', jsonb_build_object('from', null, 'to', p_next_step_at)
    ),
    '创建安装需求线索',
    v_correlation,
    p_idempotency_key,
    jsonb_build_object('identityRevision', p_identity_revision),
    v_completed_at
  );

  v_snapshot := app.crm_lead_snapshot_json(p_sandbox_id, v_lead_id);

  insert into app.crm_lead_command_records (
    sandbox_id,
    idempotency_key,
    lead_id,
    identity_key,
    command_key,
    expected_version,
    payload_hash,
    result_version,
    result_snapshot,
    completed_at
  ) values (
    p_sandbox_id,
    p_idempotency_key,
    v_lead_id,
    v_identity.identity_key,
    'create-lead',
    null,
    v_payload_hash,
    1,
    v_snapshot,
    v_completed_at
  );

  return query select v_snapshot, false, v_completed_at;
end
$$;

create or replace function app.get_crm_lead(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_lead_id uuid
)
returns table (detail jsonb)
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
    and session.expires_at > transaction_timestamp();

  if not found then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_SANDBOX_SESSION_INVALID';
  end if;

  if v_identity.identity_key not in ('sales', 'supervisor') then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_LEAD_ACCESS_FORBIDDEN';
  end if;

  return query
  select jsonb_build_object(
    'lead', app.crm_lead_snapshot_json(p_sandbox_id, lead.id),
    'owners', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object('key', owner.owner_key, 'displayName', owner.display_name)
          order by owner.sort_order
        ),
        '[]'::jsonb
      )
      from app.crm_sales_owners owner
      where owner.sandbox_id = p_sandbox_id and owner.active
    ),
    'followUps', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id', follow_up.event_id,
            'occurredAt', follow_up.occurred_at,
            'communicationFact', follow_up.communication_fact,
            'outcome', follow_up.outcome,
            'nextStep', follow_up.next_step,
            'nextStepAt', follow_up.next_step_at,
            'recordedBy', identity.display_name,
            'recordedAt', follow_up.recorded_at
          ) order by follow_up.occurred_at desc, follow_up.event_id
        ),
        '[]'::jsonb
      )
      from app.crm_lead_follow_ups follow_up
      join app.sandbox_role_presets identity
        on identity.sandbox_id = follow_up.sandbox_id
       and identity.identity_key = follow_up.recorded_by_identity_key
      where follow_up.sandbox_id = p_sandbox_id
        and follow_up.lead_id = lead.id
    ),
    'ownerHistory', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id', event.event_id,
            'fromOwner', case when from_owner.owner_key is null then null else jsonb_build_object('key', from_owner.owner_key, 'displayName', from_owner.display_name) end,
            'toOwner', jsonb_build_object('key', to_owner.owner_key, 'displayName', to_owner.display_name),
            'reason', event.reason,
            'changedBy', identity.display_name,
            'occurredAt', event.occurred_at
          ) order by event.occurred_at, event.event_id
        ),
        '[]'::jsonb
      )
      from app.crm_lead_owner_events event
      left join app.crm_sales_owners from_owner
        on from_owner.sandbox_id = event.sandbox_id
       and from_owner.owner_key = event.from_owner_key
      join app.crm_sales_owners to_owner
        on to_owner.sandbox_id = event.sandbox_id
       and to_owner.owner_key = event.to_owner_key
      join app.sandbox_role_presets identity
        on identity.sandbox_id = event.sandbox_id
       and identity.identity_key = event.changed_by_identity_key
      where event.sandbox_id = p_sandbox_id and event.lead_id = lead.id
    ),
    'stageHistory', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id', event.event_id,
            'fromStage', event.from_stage,
            'toStage', event.to_stage,
            'reason', event.reason,
            'changedBy', identity.display_name,
            'occurredAt', event.occurred_at
          ) order by event.occurred_at, event.event_id
        ),
        '[]'::jsonb
      )
      from app.crm_lead_stage_events event
      join app.sandbox_role_presets identity
        on identity.sandbox_id = event.sandbox_id
       and identity.identity_key = event.changed_by_identity_key
      where event.sandbox_id = p_sandbox_id and event.lead_id = lead.id
    ),
    'timeline', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id', event.event_id,
            'eventKey', event.event_key,
            'summary', event.summary,
            'metadata', event.safe_metadata,
            'identity', identity.display_name,
            'correlationNumber', event.correlation_number,
            'occurredAt', event.occurred_at
          ) order by event.occurred_at desc, event.event_id
        ),
        '[]'::jsonb
      )
      from app.crm_lead_timeline_events event
      join app.sandbox_role_presets identity
        on identity.sandbox_id = event.sandbox_id
       and identity.identity_key = event.identity_key
      where event.sandbox_id = p_sandbox_id and event.lead_id = lead.id
    )
  )
  from app.crm_leads lead
  where lead.sandbox_id = p_sandbox_id and lead.id = p_lead_id;
end
$$;

create or replace function app.execute_crm_lead_command(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_lead_id uuid,
  p_command_key text,
  p_expected_version integer,
  p_idempotency_key uuid,
  p_payload jsonb
)
returns table (
  result_snapshot jsonb,
  replayed boolean,
  completed_at timestamptz
)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_existing app.crm_lead_command_records%rowtype;
  v_lead app.crm_leads%rowtype;
  v_before app.crm_leads%rowtype;
  v_payload_hash text := md5(p_payload::text);
  v_completed_at timestamptz := transaction_timestamp();
  v_snapshot jsonb;
  v_diff jsonb := '{}'::jsonb;
  v_reason text;
  v_summary text;
  v_correlation text := 'CRM-' || upper(substring(replace(p_idempotency_key::text, '-', '') from 1 for 12));
  v_target_owner text;
  v_target_stage text;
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
    and session.expires_at > transaction_timestamp();

  if not found then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_IDENTITY_REVISION_MISMATCH';
  end if;

  if v_identity.identity_key <> 'sales' then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_LEAD_ACCESS_FORBIDDEN';
  end if;

  if p_command_key not in (
    'record-follow-up', 'change-owner', 'advance-stage', 'mark-lost'
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_LEAD_COMMAND_INVALID';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(p_sandbox_id::text || ':' || p_idempotency_key::text, 0)
  );

  select command.* into v_existing
  from app.crm_lead_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;

  if found then
    if v_existing.lead_id <> p_lead_id
      or v_existing.identity_key <> v_identity.identity_key
      or v_existing.command_key <> p_command_key
      or v_existing.expected_version <> p_expected_version
      or v_existing.payload_hash <> v_payload_hash then
      raise exception using
        errcode = 'P0001',
        message = 'WEILU_LEAD_IDEMPOTENCY_MISMATCH';
    end if;

    return query select v_existing.result_snapshot, true, v_existing.completed_at;
    return;
  end if;

  select lead.* into v_lead
  from app.crm_leads lead
  where lead.sandbox_id = p_sandbox_id and lead.id = p_lead_id
  for update;

  if not found then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_LEAD_NOT_FOUND';
  end if;

  if v_lead.version <> p_expected_version then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_OBJECT_VERSION_MISMATCH';
  end if;

  if v_lead.stage not in ('new', 'contacted', 'qualified') then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_LEAD_TRANSITION_INVALID';
  end if;

  v_before := v_lead;

  case p_command_key
    when 'record-follow-up' then
      insert into app.crm_lead_follow_ups (
        sandbox_id,
        lead_id,
        occurred_at,
        communication_fact,
        outcome,
        next_step,
        next_step_at,
        recorded_by_identity_key,
        recorded_at
      ) values (
        p_sandbox_id,
        p_lead_id,
        (p_payload->>'occurredAt')::timestamptz,
        p_payload->>'communicationFact',
        p_payload->>'outcome',
        p_payload->>'nextStep',
        (p_payload->>'nextStepAt')::timestamptz,
        v_identity.identity_key,
        v_completed_at
      );

      update app.crm_leads lead
      set
        next_step = p_payload->>'nextStep',
        next_step_at = (p_payload->>'nextStepAt')::timestamptz,
        version = lead.version + 1,
        updated_at = v_completed_at
      where lead.sandbox_id = p_sandbox_id and lead.id = p_lead_id
      returning lead.* into v_lead;

      v_diff := jsonb_build_object(
        'nextStep', jsonb_build_object('from', v_before.next_step, 'to', v_lead.next_step),
        'nextStepAt', jsonb_build_object('from', v_before.next_step_at, 'to', v_lead.next_step_at)
      );
      v_reason := '记录客户沟通事实';
      v_summary := '记录跟进并更新下一步事项';

    when 'change-owner' then
      v_target_owner := p_payload->>'targetOwnerKey';
      if v_target_owner = v_lead.owner_key or not exists (
        select 1
        from app.crm_sales_owners owner
        where owner.sandbox_id = p_sandbox_id
          and owner.owner_key = v_target_owner
          and owner.active
      ) then
        raise exception using
          errcode = 'P0001',
          message = 'WEILU_LEAD_OWNER_INVALID';
      end if;

      insert into app.crm_lead_owner_events (
        sandbox_id,
        lead_id,
        from_owner_key,
        to_owner_key,
        reason,
        changed_by_identity_key,
        occurred_at
      ) values (
        p_sandbox_id,
        p_lead_id,
        v_lead.owner_key,
        v_target_owner,
        p_payload->>'reason',
        v_identity.identity_key,
        v_completed_at
      );

      update app.crm_leads lead
      set
        owner_key = v_target_owner,
        version = lead.version + 1,
        updated_at = v_completed_at
      where lead.sandbox_id = p_sandbox_id and lead.id = p_lead_id
      returning lead.* into v_lead;

      v_diff := jsonb_build_object(
        'ownerKey', jsonb_build_object('from', v_before.owner_key, 'to', v_lead.owner_key)
      );
      v_reason := p_payload->>'reason';
      v_summary := '变更唯一线索负责人';

    when 'advance-stage' then
      v_target_stage := p_payload->>'targetStage';
      if not (
        (v_lead.stage = 'new' and v_target_stage = 'contacted')
        or (v_lead.stage = 'contacted' and v_target_stage = 'qualified')
      ) then
        raise exception using
          errcode = 'P0001',
          message = 'WEILU_LEAD_TRANSITION_INVALID';
      end if;

      insert into app.crm_lead_stage_events (
        sandbox_id,
        lead_id,
        from_stage,
        to_stage,
        reason,
        changed_by_identity_key,
        occurred_at
      ) values (
        p_sandbox_id,
        p_lead_id,
        v_lead.stage,
        v_target_stage,
        '按销售进展推进阶段',
        v_identity.identity_key,
        v_completed_at
      );

      update app.crm_leads lead
      set
        stage = v_target_stage,
        version = lead.version + 1,
        updated_at = v_completed_at
      where lead.sandbox_id = p_sandbox_id and lead.id = p_lead_id
      returning lead.* into v_lead;

      v_diff := jsonb_build_object(
        'stage', jsonb_build_object('from', v_before.stage, 'to', v_lead.stage)
      );
      v_reason := '按销售进展推进阶段';
      v_summary := '线索阶段推进为' || v_target_stage;

    when 'mark-lost' then
      insert into app.crm_lead_stage_events (
        sandbox_id,
        lead_id,
        from_stage,
        to_stage,
        reason,
        changed_by_identity_key,
        occurred_at
      ) values (
        p_sandbox_id,
        p_lead_id,
        v_lead.stage,
        'lost',
        p_payload->>'reason',
        v_identity.identity_key,
        v_completed_at
      );

      update app.crm_leads lead
      set
        stage = 'lost',
        loss_reason = p_payload->>'reason',
        next_step = null,
        next_step_at = null,
        version = lead.version + 1,
        updated_at = v_completed_at
      where lead.sandbox_id = p_sandbox_id and lead.id = p_lead_id
      returning lead.* into v_lead;

      v_diff := jsonb_build_object(
        'stage', jsonb_build_object('from', v_before.stage, 'to', 'lost'),
        'lossReason', jsonb_build_object('from', null, 'to', v_lead.loss_reason),
        'nextStep', jsonb_build_object('from', v_before.next_step, 'to', null),
        'nextStepAt', jsonb_build_object('from', v_before.next_step_at, 'to', null)
      );
      v_reason := p_payload->>'reason';
      v_summary := '线索已带原因标记为丢失';
  end case;

  insert into app.crm_lead_timeline_events (
    sandbox_id,
    lead_id,
    event_key,
    summary,
    safe_metadata,
    identity_key,
    correlation_number,
    occurred_at
  ) values (
    p_sandbox_id,
    p_lead_id,
    p_command_key,
    v_summary,
    jsonb_build_object(
      'expectedVersion', p_expected_version,
      'resultVersion', v_lead.version
    ),
    v_identity.identity_key,
    v_correlation,
    v_completed_at
  );

  insert into app.crm_lead_audit_events (
    sandbox_id,
    lead_id,
    identity_key,
    role_snapshot,
    action_key,
    outcome,
    allowed_diff,
    reason,
    correlation_number,
    idempotency_key,
    safe_metadata,
    occurred_at
  ) values (
    p_sandbox_id,
    p_lead_id,
    v_identity.identity_key,
    v_identity.role_key,
    p_command_key,
    'allowed',
    v_diff,
    v_reason,
    v_correlation,
    p_idempotency_key,
    jsonb_build_object(
      'identityRevision', p_identity_revision,
      'expectedVersion', p_expected_version,
      'resultVersion', v_lead.version
    ),
    v_completed_at
  );

  v_snapshot := app.crm_lead_snapshot_json(p_sandbox_id, p_lead_id);

  insert into app.crm_lead_command_records (
    sandbox_id,
    idempotency_key,
    lead_id,
    identity_key,
    command_key,
    expected_version,
    payload_hash,
    result_version,
    result_snapshot,
    completed_at
  ) values (
    p_sandbox_id,
    p_idempotency_key,
    p_lead_id,
    v_identity.identity_key,
    p_command_key,
    p_expected_version,
    v_payload_hash,
    v_lead.version,
    v_snapshot,
    v_completed_at
  );

  return query select v_snapshot, false, v_completed_at;
end
$$;

create or replace function app.list_crm_leads(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_owner_key text,
  p_stage text,
  p_next_filter text
)
returns table (
  identity_key text,
  display_name text,
  identity_revision integer,
  as_of timestamptz,
  filters jsonb,
  summary jsonb,
  owners jsonb,
  leads jsonb
)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_session app.sandbox_sessions%rowtype;
  v_as_of timestamptz := transaction_timestamp();
  v_today date := (transaction_timestamp() at time zone 'Asia/Shanghai')::date;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);

  select session.* into v_session
  from app.sandbox_sessions session
  where session.sandbox_id = p_sandbox_id
    and session.token_hash = p_session_token_hash
    and session.expires_at > transaction_timestamp();

  if not found then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_SANDBOX_SESSION_INVALID';
  end if;

  select identity.* into strict v_identity
  from app.sandbox_role_presets identity
  where identity.sandbox_id = v_session.sandbox_id
    and identity.identity_key = v_session.current_identity_key;

  if v_identity.identity_key not in ('sales', 'supervisor') then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_LEAD_ACCESS_FORBIDDEN';
  end if;

  return query
  select
    v_identity.identity_key,
    v_identity.display_name,
    v_session.identity_revision,
    v_as_of,
    jsonb_build_object(
      'owner', p_owner_key,
      'stage', p_stage,
      'next', p_next_filter
    ),
    jsonb_build_object(
      'all', (select count(*) from app.crm_leads lead where lead.sandbox_id = p_sandbox_id),
      'matching', count(filtered.id),
      'overdue', (
        select count(*)
        from app.crm_leads lead
        where lead.sandbox_id = p_sandbox_id
          and lead.stage in ('new', 'contacted', 'qualified')
          and lead.next_step_at < v_as_of
      ),
      'dueToday', (
        select count(*)
        from app.crm_leads lead
        where lead.sandbox_id = p_sandbox_id
          and lead.stage in ('new', 'contacted', 'qualified')
          and (lead.next_step_at at time zone 'Asia/Shanghai')::date = v_today
      ),
      'qualified', (
        select count(*)
        from app.crm_leads lead
        where lead.sandbox_id = p_sandbox_id and lead.stage = 'qualified'
      )
    ),
    (
      select coalesce(
        jsonb_agg(
          jsonb_build_object('key', owner.owner_key, 'displayName', owner.display_name)
          order by owner.sort_order
        ),
        '[]'::jsonb
      )
      from app.crm_sales_owners owner
      where owner.sandbox_id = p_sandbox_id and owner.active
    ),
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', filtered.id,
          'reference', filtered.reference,
          'organizationName', filtered.organization_name,
          'contactName', filtered.contact_name,
          'region', filtered.region,
          'installationNeed', filtered.installation_need,
          'source', filtered.source,
          'stage', filtered.stage,
          'owner', jsonb_build_object(
            'key', filtered.owner_key,
            'displayName', filtered.owner_name
          ),
          'nextStep', filtered.next_step,
          'nextStepAt', filtered.next_step_at,
          'lossReason', filtered.loss_reason,
          'version', filtered.version,
          'createdAt', filtered.created_at,
          'updatedAt', filtered.updated_at
        )
        order by filtered.next_step_at nulls last, filtered.created_at desc
      ) filter (where filtered.id is not null),
      '[]'::jsonb
    )
  from (
    select lead.*, owner.display_name as owner_name
    from app.crm_leads lead
    join app.crm_sales_owners owner
      on owner.sandbox_id = lead.sandbox_id
     and owner.owner_key = lead.owner_key
    where lead.sandbox_id = p_sandbox_id
      and (p_owner_key is null or lead.owner_key = p_owner_key)
      and (p_stage is null or lead.stage = p_stage)
      and (
        p_next_filter is null
        or (p_next_filter = 'overdue' and lead.next_step_at < v_as_of)
        or (
          p_next_filter = 'today'
          and (lead.next_step_at at time zone 'Asia/Shanghai')::date = v_today
        )
        or (
          p_next_filter = 'next7'
          and lead.next_step_at >= v_as_of
          and lead.next_step_at < v_as_of + interval '7 days'
        )
        or (p_next_filter = 'none' and lead.next_step_at is null)
      )
  ) filtered;
end
$$;

do $$
declare
  v_sandbox_id uuid;
begin
  for v_sandbox_id in select id from app.demo_sandboxes loop
    perform app.seed_crm_leads(v_sandbox_id);
  end loop;
end
$$;

revoke all on app.crm_sales_owners from public;
revoke all on app.crm_leads from public;
revoke all on app.crm_lead_follow_ups from public;
revoke all on app.crm_lead_owner_events from public;
revoke all on app.crm_lead_stage_events from public;
revoke all on app.crm_lead_timeline_events from public;
revoke all on app.crm_lead_audit_events from public;
revoke all on app.crm_lead_command_records from public;
revoke all on function app.seed_crm_leads(uuid) from public;
revoke all on function app.provision_demo_sandbox_v5(uuid, uuid, text, text) from public;
revoke all on function app.crm_lead_snapshot_json(uuid, uuid) from public;
revoke all on function app.create_crm_lead(uuid, text, integer, uuid, text, text, text, text, text, text, text, timestamptz) from public;
revoke all on function app.get_crm_lead(uuid, text, uuid) from public;
revoke all on function app.execute_crm_lead_command(uuid, text, integer, uuid, text, integer, uuid, jsonb) from public;
revoke all on function app.list_crm_leads(uuid, text, text, text, text) from public;

grant select, insert on app.crm_sales_owners to weilu_app;
grant select, insert, update on app.crm_leads to weilu_app;
grant select, insert on app.crm_lead_follow_ups to weilu_app;
grant select, insert on app.crm_lead_owner_events to weilu_app;
grant select, insert on app.crm_lead_stage_events to weilu_app;
grant select, insert on app.crm_lead_timeline_events to weilu_app;
grant select, insert on app.crm_lead_audit_events to weilu_app;
grant select, insert on app.crm_lead_command_records to weilu_app;
grant execute on function app.seed_crm_leads(uuid) to weilu_app;
grant execute on function app.provision_demo_sandbox_v5(uuid, uuid, text, text) to weilu_app;
grant execute on function app.crm_lead_snapshot_json(uuid, uuid) to weilu_app;
grant execute on function app.create_crm_lead(uuid, text, integer, uuid, text, text, text, text, text, text, text, timestamptz) to weilu_app;
grant execute on function app.get_crm_lead(uuid, text, uuid) to weilu_app;
grant execute on function app.execute_crm_lead_command(uuid, text, integer, uuid, text, integer, uuid, jsonb) to weilu_app;
grant execute on function app.list_crm_leads(uuid, text, text, text, text) to weilu_app;
