create table app.survey_engineers (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  engineer_key text not null,
  display_name text not null,
  identity_key text,
  primary key (sandbox_id, engineer_key),
  constraint survey_engineers_identity_fk
    foreign key (sandbox_id, identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
    on delete cascade
);

create table app.survey_engineer_skills (
  sandbox_id uuid not null,
  engineer_key text not null,
  skill_key text not null,
  primary key (sandbox_id, engineer_key, skill_key),
  constraint survey_engineer_skills_engineer_fk
    foreign key (sandbox_id, engineer_key)
    references app.survey_engineers (sandbox_id, engineer_key)
    on delete cascade
);

create table app.survey_safety_qualifications (
  sandbox_id uuid not null,
  engineer_key text not null,
  qualification_key text not null,
  valid_until timestamptz not null,
  primary key (sandbox_id, engineer_key, qualification_key),
  constraint survey_safety_qualifications_engineer_fk
    foreign key (sandbox_id, engineer_key)
    references app.survey_engineers (sandbox_id, engineer_key)
    on delete cascade
);

create table app.survey_work_windows (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  engineer_key text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint survey_work_windows_engineer_fk
    foreign key (sandbox_id, engineer_key)
    references app.survey_engineers (sandbox_id, engineer_key)
    on delete cascade,
  constraint survey_work_windows_valid check (ends_at > starts_at)
);

create table app.survey_tasks (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  id uuid not null,
  reference text not null,
  customer_key text not null,
  site_id uuid not null,
  required_skills text[] not null,
  required_qualification text not null,
  access_starts_at timestamptz not null,
  access_ends_at timestamptz not null,
  proposed_starts_at timestamptz not null,
  proposed_ends_at timestamptz not null,
  status text not null default 'pending_schedule' check (
    status in ('pending_schedule', 'scheduled', 'submitted')
  ),
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint survey_tasks_reference_unique unique (sandbox_id, reference),
  constraint survey_tasks_site_fk
    foreign key (sandbox_id, customer_key, site_id)
    references app.crm_customer_sites (sandbox_id, customer_key, id)
    on delete cascade,
  constraint survey_tasks_access_valid check (access_ends_at > access_starts_at),
  constraint survey_tasks_proposed_valid check (proposed_ends_at > proposed_starts_at)
);

create table app.survey_assignments (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  task_id uuid not null,
  engineer_key text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  assigned_by_identity_key text not null,
  assigned_at timestamptz not null default transaction_timestamp(),
  is_current boolean not null default true,
  primary key (sandbox_id, id),
  constraint survey_assignments_task_fk
    foreign key (sandbox_id, task_id)
    references app.survey_tasks (sandbox_id, id)
    on delete cascade,
  constraint survey_assignments_engineer_fk
    foreign key (sandbox_id, engineer_key)
    references app.survey_engineers (sandbox_id, engineer_key)
    on delete cascade,
  constraint survey_assignments_identity_fk
    foreign key (sandbox_id, assigned_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
    on delete cascade,
  constraint survey_assignments_window_valid check (ends_at > starts_at)
);

create unique index survey_assignments_one_current_task
  on app.survey_assignments (sandbox_id, task_id)
  where is_current;

create table app.survey_schedule_conflicts (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  engineer_key text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  summary text not null,
  primary key (sandbox_id, id),
  constraint survey_schedule_conflicts_engineer_fk
    foreign key (sandbox_id, engineer_key)
    references app.survey_engineers (sandbox_id, engineer_key)
    on delete cascade,
  constraint survey_schedule_conflicts_window_valid check (ends_at > starts_at)
);

create table app.survey_command_records (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  idempotency_key uuid not null,
  command_key text not null,
  payload_snapshot jsonb not null,
  result_snapshot jsonb not null,
  completed_at timestamptz not null default transaction_timestamp(),
  primary key (sandbox_id, idempotency_key)
);

create table app.survey_audit_events (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  task_id uuid not null,
  identity_key text not null,
  action_key text not null,
  outcome text not null check (outcome in ('allowed', 'denied')),
  reason text,
  safe_metadata jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default transaction_timestamp(),
  primary key (sandbox_id, id),
  constraint survey_audit_task_fk
    foreign key (sandbox_id, task_id)
    references app.survey_tasks (sandbox_id, id)
    on delete cascade,
  constraint survey_audit_identity_fk
    foreign key (sandbox_id, identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
    on delete cascade
);

alter table app.survey_engineers enable row level security;
alter table app.survey_engineers force row level security;
alter table app.survey_engineer_skills enable row level security;
alter table app.survey_engineer_skills force row level security;
alter table app.survey_safety_qualifications enable row level security;
alter table app.survey_safety_qualifications force row level security;
alter table app.survey_work_windows enable row level security;
alter table app.survey_work_windows force row level security;
alter table app.survey_tasks enable row level security;
alter table app.survey_tasks force row level security;
alter table app.survey_assignments enable row level security;
alter table app.survey_assignments force row level security;
alter table app.survey_schedule_conflicts enable row level security;
alter table app.survey_schedule_conflicts force row level security;
alter table app.survey_command_records enable row level security;
alter table app.survey_command_records force row level security;
alter table app.survey_audit_events enable row level security;
alter table app.survey_audit_events force row level security;

create policy survey_engineers_current_sandbox on app.survey_engineers
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy survey_engineer_skills_current_sandbox on app.survey_engineer_skills
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy survey_safety_qualifications_current_sandbox on app.survey_safety_qualifications
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy survey_work_windows_current_sandbox on app.survey_work_windows
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy survey_tasks_current_sandbox on app.survey_tasks
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy survey_assignments_current_sandbox on app.survey_assignments
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy survey_schedule_conflicts_current_sandbox on app.survey_schedule_conflicts
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy survey_command_records_current_sandbox on app.survey_command_records
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy survey_audit_events_current_sandbox on app.survey_audit_events
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create function app.seed_survey_scheduling(p_sandbox_id uuid)
returns void
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_anchor_at timestamptz;
  v_site_id uuid;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  select sandbox.created_at into strict v_anchor_at
  from app.demo_sandboxes sandbox
  where sandbox.id = p_sandbox_id;

  select site.id into v_site_id
  from app.crm_customer_sites site
  where site.sandbox_id = p_sandbox_id
    and site.customer_key = 'qingcheng-yunqili'
  order by site.created_at
  limit 1;
  if v_site_id is null then return; end if;

  insert into app.survey_engineers (
    sandbox_id, engineer_key, display_name, identity_key
  ) values
    (p_sandbox_id, 'chen-chuan', '陈川', 'engineer'),
    (p_sandbox_id, 'lin-qi', '林琪', null),
    (p_sandbox_id, 'zhao-fan', '赵帆', null),
    (p_sandbox_id, 'sun-ning', '孙宁', null),
    (p_sandbox_id, 'guo-yu', '郭宇', null)
  on conflict on constraint survey_engineers_pkey do nothing;

  insert into app.survey_engineer_skills (sandbox_id, engineer_key, skill_key)
  values
    (p_sandbox_id, 'chen-chuan', 'site-survey'),
    (p_sandbox_id, 'chen-chuan', 'ac-7kw'),
    (p_sandbox_id, 'lin-qi', 'ac-7kw'),
    (p_sandbox_id, 'zhao-fan', 'site-survey'),
    (p_sandbox_id, 'zhao-fan', 'ac-7kw'),
    (p_sandbox_id, 'sun-ning', 'site-survey'),
    (p_sandbox_id, 'sun-ning', 'ac-7kw'),
    (p_sandbox_id, 'guo-yu', 'site-survey'),
    (p_sandbox_id, 'guo-yu', 'ac-7kw')
  on conflict on constraint survey_engineer_skills_pkey do nothing;

  insert into app.survey_safety_qualifications (
    sandbox_id, engineer_key, qualification_key, valid_until
  ) values
    (p_sandbox_id, 'chen-chuan', 'low-voltage-field', v_anchor_at + interval '90 days'),
    (p_sandbox_id, 'lin-qi', 'low-voltage-field', v_anchor_at + interval '90 days'),
    (p_sandbox_id, 'zhao-fan', 'low-voltage-field', v_anchor_at - interval '1 day'),
    (p_sandbox_id, 'sun-ning', 'low-voltage-field', v_anchor_at + interval '90 days'),
    (p_sandbox_id, 'guo-yu', 'low-voltage-field', v_anchor_at + interval '90 days')
  on conflict on constraint survey_safety_qualifications_pkey do nothing;

  insert into app.survey_work_windows (
    sandbox_id, id, engineer_key, starts_at, ends_at
  ) values
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'survey-window-chen'), 'chen-chuan', v_anchor_at + interval '2 hours', v_anchor_at + interval '10 hours'),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'survey-window-lin'), 'lin-qi', v_anchor_at + interval '2 hours', v_anchor_at + interval '10 hours'),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'survey-window-zhao'), 'zhao-fan', v_anchor_at + interval '2 hours', v_anchor_at + interval '10 hours'),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'survey-window-sun'), 'sun-ning', v_anchor_at + interval '2 hours', v_anchor_at + interval '10 hours'),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'survey-window-guo'), 'guo-yu', v_anchor_at + interval '2 hours', v_anchor_at + interval '10 hours')
  on conflict on constraint survey_work_windows_pkey do nothing;

  insert into app.survey_tasks (
    sandbox_id, id, reference, customer_key, site_id, required_skills,
    required_qualification, access_starts_at, access_ends_at,
    proposed_starts_at, proposed_ends_at, created_at
  ) values (
    p_sandbox_id,
    app.demo_seed_uuid(p_sandbox_id, 'survey-task-qingcheng'),
    'SV-001',
    'qingcheng-yunqili',
    v_site_id,
    array['site-survey', 'ac-7kw']::text[],
    'low-voltage-field',
    v_anchor_at + interval '2 hours',
    v_anchor_at + interval '10 hours',
    v_anchor_at + interval '3 hours',
    v_anchor_at + interval '5 hours',
    v_anchor_at
  ) on conflict on constraint survey_tasks_pkey do nothing;

  insert into app.survey_schedule_conflicts (
    sandbox_id, id, engineer_key, starts_at, ends_at, summary
  ) values (
    p_sandbox_id,
    app.demo_seed_uuid(p_sandbox_id, 'survey-conflict-sun'),
    'sun-ning',
    v_anchor_at + interval '3 hours',
    v_anchor_at + interval '5 hours',
    '既有安装排期'
  ) on conflict on constraint survey_schedule_conflicts_pkey do nothing;
end
$$;

create function app.seed_survey_scheduling_after_site()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  if new.customer_key = 'qingcheng-yunqili' then
    perform app.seed_survey_scheduling(new.sandbox_id);
  end if;
  return new;
end
$$;

create trigger seed_survey_scheduling_after_site
after insert on app.crm_customer_sites
for each row
execute function app.seed_survey_scheduling_after_site();

select app.seed_survey_scheduling(sandbox.id)
from app.demo_sandboxes sandbox;

create function app.provision_demo_sandbox_v8(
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
  from app.provision_demo_sandbox_v7(
    p_sandbox_id,
    p_request_id,
    p_session_token_hash,
    p_mode
  );
  perform app.seed_survey_scheduling(p_sandbox_id);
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

create function app.survey_task_json(p_sandbox_id uuid, p_task_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'id', task.id,
    'reference', task.reference,
    'customer', jsonb_build_object(
      'key', customer.customer_key,
      'displayName', customer.display_name
    ),
    'site', jsonb_build_object(
      'id', site.id,
      'name', site.name,
      'address', site.address
    ),
    'requiredSkills', array['现场勘察', '7kW 交流充电设备']::text[],
    'requiredQualification', '低压现场安全资格',
    'accessWindow', jsonb_build_object(
      'startsAt', task.access_starts_at,
      'endsAt', task.access_ends_at
    ),
    'status', task.status,
    'version', task.version,
    'assignedEngineer', case when assignment.id is null then null else jsonb_build_object(
      'engineerKey', engineer.engineer_key,
      'displayName', engineer.display_name,
      'startsAt', assignment.starts_at,
      'endsAt', assignment.ends_at
    ) end
  )
  from app.survey_tasks task
  join app.demo_customers customer
    on customer.sandbox_id = task.sandbox_id
   and customer.customer_key = task.customer_key
  join app.crm_customer_sites site
    on site.sandbox_id = task.sandbox_id
   and site.id = task.site_id
  left join app.survey_assignments assignment
    on assignment.sandbox_id = task.sandbox_id
   and assignment.task_id = task.id
   and assignment.is_current
  left join app.survey_engineers engineer
    on engineer.sandbox_id = assignment.sandbox_id
   and engineer.engineer_key = assignment.engineer_key
  where task.sandbox_id = p_sandbox_id and task.id = p_task_id
$$;

create function app.list_survey_tasks(
  p_sandbox_id uuid,
  p_session_token_hash text
)
returns table (payload jsonb)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity_key text;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  select session.current_identity_key into v_identity_key
  from app.sandbox_sessions session
  where session.sandbox_id = p_sandbox_id
    and session.token_hash = p_session_token_hash
    and session.expires_at > transaction_timestamp();
  if not found then
    raise exception using errcode = 'P0001', message = 'WEILU_SANDBOX_SESSION_INVALID';
  end if;
  if v_identity_key not in ('dispatch', 'engineer', 'supervisor', 'sales') then
    raise exception using errcode = 'P0001', message = 'WEILU_SURVEY_ACCESS_FORBIDDEN';
  end if;
  return query select jsonb_build_object(
    'tasks', coalesce(jsonb_agg(app.survey_task_json(task.sandbox_id, task.id) order by task.created_at), '[]'::jsonb)
  )
  from app.survey_tasks task
  where task.sandbox_id = p_sandbox_id
    and (
      v_identity_key <> 'engineer'
      or exists (
        select 1
        from app.survey_assignments assignment
        join app.survey_engineers engineer
          on engineer.sandbox_id = assignment.sandbox_id
         and engineer.engineer_key = assignment.engineer_key
        where assignment.sandbox_id = task.sandbox_id
          and assignment.task_id = task.id
          and assignment.is_current
          and engineer.identity_key = v_identity_key
      )
    );
end
$$;

create function app.survey_engineer_blocking_reasons(
  p_sandbox_id uuid,
  p_task_id uuid,
  p_engineer_key text,
  p_starts_at timestamptz,
  p_ends_at timestamptz
)
returns text[]
language plpgsql
volatile
security invoker
set search_path = app, pg_temp
as $$
declare
  v_task app.survey_tasks%rowtype;
  v_engineer app.survey_engineers%rowtype;
  v_qualification_valid_until timestamptz;
  v_reasons text[] := '{}'::text[];
begin
  select task.* into v_task
  from app.survey_tasks task
  where task.sandbox_id = p_sandbox_id and task.id = p_task_id;
  if not found then return array['勘察任务不存在']::text[]; end if;

  select engineer.* into v_engineer
  from app.survey_engineers engineer
  where engineer.sandbox_id = p_sandbox_id
    and engineer.engineer_key = p_engineer_key;
  if not found then return array['工程师不存在或已停用']::text[]; end if;

  if v_engineer.identity_key is null then
    v_reasons := array_append(v_reasons, '当前演示无可提交身份');
  end if;
  if not (
    select coalesce(array_agg(skill.skill_key order by skill.skill_key), '{}'::text[]) @> v_task.required_skills
    from app.survey_engineer_skills skill
    where skill.sandbox_id = p_sandbox_id
      and skill.engineer_key = p_engineer_key
  ) then
    v_reasons := array_append(v_reasons, '缺少所需产品技能');
  end if;
  select qualification.valid_until into v_qualification_valid_until
  from app.survey_safety_qualifications qualification
  where qualification.sandbox_id = p_sandbox_id
    and qualification.engineer_key = p_engineer_key
    and qualification.qualification_key = v_task.required_qualification;
  if v_qualification_valid_until is null or v_qualification_valid_until < p_ends_at then
    v_reasons := array_append(v_reasons, '安全资格已失效');
  end if;
  if not exists (
    select 1 from app.survey_work_windows work_window
    where work_window.sandbox_id = p_sandbox_id
      and work_window.engineer_key = p_engineer_key
      and tstzrange(work_window.starts_at, work_window.ends_at, '[)')
        @> tstzrange(p_starts_at, p_ends_at, '[)')
  ) then
    v_reasons := array_append(v_reasons, '不在可用工作时段');
  end if;
  if exists (
    select 1 from app.survey_schedule_conflicts conflict
    where conflict.sandbox_id = p_sandbox_id
      and conflict.engineer_key = p_engineer_key
      and tstzrange(conflict.starts_at, conflict.ends_at, '[)')
        && tstzrange(p_starts_at, p_ends_at, '[)')
  ) or exists (
    select 1 from app.survey_assignments assignment
    where assignment.sandbox_id = p_sandbox_id
      and assignment.engineer_key = p_engineer_key
      and assignment.is_current
      and assignment.task_id <> p_task_id
      and tstzrange(assignment.starts_at, assignment.ends_at, '[)')
        && tstzrange(p_starts_at, p_ends_at, '[)')
  ) then
    v_reasons := array_append(v_reasons, '已有排期冲突');
  end if;
  if not (
    tstzrange(v_task.access_starts_at, v_task.access_ends_at, '[)')
      @> tstzrange(p_starts_at, p_ends_at, '[)')
  ) then
    v_reasons := array_append(v_reasons, '不在站点访问时段');
  end if;
  return v_reasons;
end
$$;

create function app.get_survey_scheduling_options(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_task_id uuid
)
returns table (payload jsonb)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity_key text;
  v_task app.survey_tasks%rowtype;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  select session.current_identity_key into v_identity_key
  from app.sandbox_sessions session
  where session.sandbox_id = p_sandbox_id
    and session.token_hash = p_session_token_hash
    and session.expires_at > transaction_timestamp();
  if not found then
    raise exception using errcode = 'P0001', message = 'WEILU_SANDBOX_SESSION_INVALID';
  end if;
  if v_identity_key not in ('dispatch', 'supervisor') then
    raise exception using errcode = 'P0001', message = 'WEILU_SURVEY_ACCESS_FORBIDDEN';
  end if;
  select task.* into v_task
  from app.survey_tasks task
  where task.sandbox_id = p_sandbox_id and task.id = p_task_id;
  if not found then
    raise exception using errcode = 'P0001', message = 'WEILU_SURVEY_NOT_FOUND';
  end if;

  return query select jsonb_build_object(
    'task', app.survey_task_json(p_sandbox_id, p_task_id),
    'recommendedSlot', jsonb_build_object(
      'startsAt', v_task.proposed_starts_at,
      'endsAt', v_task.proposed_ends_at
    ),
    'candidates', (
      select jsonb_agg(
        jsonb_build_object(
          'engineerKey', candidate.engineer_key,
          'displayName', candidate.display_name,
          'eligible', cardinality(candidate.reasons) = 0,
          'blockingReasons', candidate.reasons,
          'qualificationValidUntil', candidate.valid_until
        ) order by candidate.display_name
      )
      from (
        select
          engineer.engineer_key,
          engineer.display_name,
          qualification.valid_until,
          app.survey_engineer_blocking_reasons(
            p_sandbox_id,
            p_task_id,
            engineer.engineer_key,
            v_task.proposed_starts_at,
            v_task.proposed_ends_at
          ) as reasons
        from app.survey_engineers engineer
        left join app.survey_safety_qualifications qualification
          on qualification.sandbox_id = engineer.sandbox_id
         and qualification.engineer_key = engineer.engineer_key
         and qualification.qualification_key = v_task.required_qualification
        where engineer.sandbox_id = p_sandbox_id
      ) candidate
    )
  );
end
$$;

create function app.schedule_survey_task(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_task_id uuid,
  p_expected_version integer,
  p_idempotency_key uuid,
  p_engineer_key text,
  p_starts_at timestamptz,
  p_ends_at timestamptz
)
returns table (
  result_snapshot jsonb,
  replayed boolean,
  completed_at timestamptz,
  error_code text,
  blocking_reasons text[]
)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_task app.survey_tasks%rowtype;
  v_engineer app.survey_engineers%rowtype;
  v_existing app.survey_command_records%rowtype;
  v_payload jsonb;
  v_result jsonb;
  v_reasons text[] := '{}'::text[];
  v_completed_at timestamptz := transaction_timestamp();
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
    and session.expires_at > v_completed_at;
  if not found then
    if exists (
      select 1 from app.sandbox_sessions session
      where session.sandbox_id = p_sandbox_id
        and session.token_hash = p_session_token_hash
        and session.expires_at > v_completed_at
    ) then
      raise exception using errcode = 'P0001', message = 'WEILU_IDENTITY_REVISION_MISMATCH';
    end if;
    raise exception using errcode = 'P0001', message = 'WEILU_SANDBOX_SESSION_INVALID';
  end if;

  select task.* into v_task
  from app.survey_tasks task
  where task.sandbox_id = p_sandbox_id and task.id = p_task_id
  for update;
  if not found then
    return query select null::jsonb, false, v_completed_at, 'WEILU_SURVEY_NOT_FOUND'::text, '{}'::text[];
    return;
  end if;
  if v_identity.identity_key <> 'dispatch' then
    insert into app.survey_audit_events (
      sandbox_id, task_id, identity_key, action_key, outcome, reason
    ) values (
      p_sandbox_id, p_task_id, v_identity.identity_key, 'schedule-survey', 'denied', 'survey_access_forbidden'
    );
    return query select null::jsonb, false, v_completed_at, 'WEILU_SURVEY_ACCESS_FORBIDDEN'::text, '{}'::text[];
    return;
  end if;

  v_payload := jsonb_build_object(
    'taskId', p_task_id,
    'expectedVersion', p_expected_version,
    'engineerKey', p_engineer_key,
    'startsAt', p_starts_at,
    'endsAt', p_ends_at
  );
  select command.* into v_existing
  from app.survey_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.command_key <> 'schedule-survey'
      or v_existing.payload_snapshot <> v_payload then
      return query select null::jsonb, false, v_completed_at, 'WEILU_SURVEY_IDEMPOTENCY_MISMATCH'::text, '{}'::text[];
      return;
    end if;
    return query select v_existing.result_snapshot, true, v_existing.completed_at, null::text, '{}'::text[];
    return;
  end if;

  if v_task.version <> p_expected_version then
    return query select null::jsonb, false, v_completed_at, 'WEILU_OBJECT_VERSION_MISMATCH'::text, '{}'::text[];
    return;
  end if;
  if v_task.status not in ('pending_schedule', 'submitted') then
    return query select null::jsonb, false, v_completed_at, 'WEILU_SURVEY_STATE_INVALID'::text, '{}'::text[];
    return;
  end if;
  if p_ends_at <= p_starts_at then
    return query select null::jsonb, false, v_completed_at, 'WEILU_SURVEY_SCHEDULE_INVALID'::text, array['排期结束必须晚于开始']::text[];
    return;
  end if;

  select engineer.* into v_engineer
  from app.survey_engineers engineer
  where engineer.sandbox_id = p_sandbox_id
    and engineer.engineer_key = p_engineer_key
  for update;
  if not found then
    v_reasons := array_append(v_reasons, '工程师不存在或已停用');
  else
    v_reasons := app.survey_engineer_blocking_reasons(
      p_sandbox_id,
      p_task_id,
      p_engineer_key,
      p_starts_at,
      p_ends_at
    );
  end if;
  if cardinality(v_reasons) > 0 then
    insert into app.survey_audit_events (
      sandbox_id, task_id, identity_key, action_key, outcome, reason, safe_metadata
    ) values (
      p_sandbox_id,
      p_task_id,
      v_identity.identity_key,
      'schedule-survey',
      'denied',
      'engineer_ineligible',
      jsonb_build_object('engineerKey', p_engineer_key, 'reasons', v_reasons)
    );
    return query select null::jsonb, false, v_completed_at, 'WEILU_SURVEY_ENGINEER_INELIGIBLE'::text, v_reasons;
    return;
  end if;

  update app.survey_assignments assignment
  set is_current = false
  where assignment.sandbox_id = p_sandbox_id
    and assignment.task_id = p_task_id
    and assignment.is_current;
  insert into app.survey_assignments (
    sandbox_id, task_id, engineer_key, starts_at, ends_at, assigned_by_identity_key, assigned_at
  ) values (
    p_sandbox_id, p_task_id, p_engineer_key, p_starts_at, p_ends_at, v_identity.identity_key, v_completed_at
  );
  update app.survey_tasks task
  set status = 'scheduled', version = task.version + 1
  where task.sandbox_id = p_sandbox_id and task.id = p_task_id;
  v_result := app.survey_task_json(p_sandbox_id, p_task_id);
  insert into app.survey_audit_events (
    sandbox_id, task_id, identity_key, action_key, outcome, safe_metadata, occurred_at
  ) values (
    p_sandbox_id,
    p_task_id,
    v_identity.identity_key,
    'schedule-survey',
    'allowed',
    jsonb_build_object('engineerKey', p_engineer_key, 'startsAt', p_starts_at, 'endsAt', p_ends_at),
    v_completed_at
  );
  insert into app.survey_command_records (
    sandbox_id, idempotency_key, command_key, payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, 'schedule-survey', v_payload, v_result, v_completed_at
  );
  return query select v_result, false, v_completed_at, null::text, '{}'::text[];
end
$$;

revoke all on function app.provision_demo_sandbox_v8(uuid, uuid, text, text) from public;
revoke all on function app.list_survey_tasks(uuid, text) from public;
revoke all on function app.survey_engineer_blocking_reasons(uuid, uuid, text, timestamptz, timestamptz) from public;
revoke all on function app.get_survey_scheduling_options(uuid, text, uuid) from public;
revoke all on function app.schedule_survey_task(uuid, text, integer, uuid, integer, uuid, text, timestamptz, timestamptz) from public;

grant select, insert, update on app.survey_engineers to weilu_app;
grant select, insert, update on app.survey_engineer_skills to weilu_app;
grant select, insert, update on app.survey_safety_qualifications to weilu_app;
grant select, insert, update on app.survey_work_windows to weilu_app;
grant select, insert, update on app.survey_tasks to weilu_app;
grant select, insert, update on app.survey_assignments to weilu_app;
grant select, insert, update on app.survey_schedule_conflicts to weilu_app;
grant select, insert, update on app.survey_command_records to weilu_app;
grant select, insert, update on app.survey_audit_events to weilu_app;
grant execute on function app.provision_demo_sandbox_v8(uuid, uuid, text, text) to weilu_app;
grant execute on function app.list_survey_tasks(uuid, text) to weilu_app;
grant execute on function app.survey_engineer_blocking_reasons(uuid, uuid, text, timestamptz, timestamptz) to weilu_app;
grant execute on function app.get_survey_scheduling_options(uuid, text, uuid) to weilu_app;
grant execute on function app.schedule_survey_task(uuid, text, integer, uuid, integer, uuid, text, timestamptz, timestamptz) to weilu_app;
