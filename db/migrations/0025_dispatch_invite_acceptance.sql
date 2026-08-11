alter table app.service_work_orders
  add column state_version integer not null default 1 check (state_version > 0),
  add column planned_visit_starts_at timestamptz,
  add column planned_visit_ends_at timestamptz;

-- 后台推进没有人类身份；审计以空身份配合角色快照保留其系统来源。
alter table app.service_request_audit_events
  alter column identity_key drop not null;

create function app.default_dispatch_visit_start(p_created_at timestamptz)
returns timestamptz
language sql
stable
set search_path = app, pg_temp
as $$
  select (
    ((p_created_at at time zone 'Asia/Shanghai')::date + time '10:00')
    at time zone 'Asia/Shanghai'
  )
$$;

update app.service_work_orders
set planned_visit_starts_at = app.default_dispatch_visit_start(created_at),
    planned_visit_ends_at = app.default_dispatch_visit_start(created_at)
      + interval '2 hours'
where planned_visit_starts_at is null;

alter table app.service_work_orders
  alter column planned_visit_starts_at set not null,
  alter column planned_visit_ends_at set not null,
  add constraint service_work_orders_planned_visit_valid
    check (planned_visit_ends_at > planned_visit_starts_at);

create function app.set_default_dispatch_visit_window()
returns trigger
language plpgsql
set search_path = app, pg_temp
as $$
begin
  if new.planned_visit_starts_at is null then
    new.planned_visit_starts_at := app.default_dispatch_visit_start(new.created_at);
  end if;
  if new.planned_visit_ends_at is null then
    new.planned_visit_ends_at := new.planned_visit_starts_at + interval '2 hours';
  end if;
  return new;
end
$$;

create trigger service_work_orders_set_default_dispatch_visit_window
before insert on app.service_work_orders
for each row execute function app.set_default_dispatch_visit_window();

create table app.dispatch_engineer_candidates (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  display_name text not null,
  accepting_identity_key text,
  product_skills text[] not null default '{}'::text[],
  safety_qualification_expires_at timestamptz not null,
  workday_start time not null,
  workday_end time not null,
  demo_distance_order integer not null check (demo_distance_order > 0),
  primary key (sandbox_id, id),
  constraint dispatch_engineer_candidates_identity_fk
    foreign key (sandbox_id, accepting_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint dispatch_engineer_candidates_hours_valid
    check (workday_end > workday_start),
  constraint dispatch_engineer_candidates_distance_unique
    unique (sandbox_id, demo_distance_order)
);

create table app.dispatch_engineer_unavailability_exceptions (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  candidate_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text not null check (length(btrim(reason)) between 5 and 600),
  primary key (sandbox_id, id),
  constraint dispatch_engineer_unavailability_candidate_fk
    foreign key (sandbox_id, candidate_id)
    references app.dispatch_engineer_candidates (sandbox_id, id) on delete cascade,
  constraint dispatch_engineer_unavailability_window_valid
    check (ends_at > starts_at)
);

create table app.dispatch_engineer_visit_conflicts (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  candidate_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  purpose text not null check (length(btrim(purpose)) between 5 and 600),
  primary key (sandbox_id, id),
  constraint dispatch_engineer_visit_conflicts_candidate_fk
    foreign key (sandbox_id, candidate_id)
    references app.dispatch_engineer_candidates (sandbox_id, id) on delete cascade,
  constraint dispatch_engineer_visit_conflicts_window_valid
    check (ends_at > starts_at)
);

create table app.dispatch_invitations (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  work_order_id uuid not null,
  candidate_id uuid not null,
  state_version integer not null default 1 check (state_version > 0),
  status text not null check (
    status in ('active', 'withdrawn', 'rejected', 'expired', 'accepted')
  ),
  timeout_minutes integer not null check (timeout_minutes in (5, 15)),
  expires_at timestamptz not null,
  invited_by_identity_key text not null,
  invited_by_snapshot jsonb not null,
  invited_at timestamptz not null,
  withdrawn_at timestamptz,
  withdrawn_by_identity_key text,
  rejection_reason text,
  rejected_at timestamptz,
  accepted_at timestamptz,
  primary key (sandbox_id, id),
  constraint dispatch_invitations_work_order_fk
    foreign key (sandbox_id, work_order_id)
    references app.service_work_orders (sandbox_id, id) on delete cascade,
  constraint dispatch_invitations_candidate_fk
    foreign key (sandbox_id, candidate_id)
    references app.dispatch_engineer_candidates (sandbox_id, id),
  constraint dispatch_invitations_invited_by_fk
    foreign key (sandbox_id, invited_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint dispatch_invitations_withdrawn_by_fk
    foreign key (sandbox_id, withdrawn_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint dispatch_invitations_expiry_valid check (expires_at > invited_at),
  constraint dispatch_invitations_terminal_shape check (
    (status = 'active'
      and withdrawn_at is null and withdrawn_by_identity_key is null
      and rejection_reason is null and rejected_at is null and accepted_at is null)
    or (status = 'withdrawn'
      and withdrawn_at is not null and withdrawn_by_identity_key is not null
      and rejection_reason is null and rejected_at is null and accepted_at is null)
    or (status = 'rejected'
      and rejection_reason is not null and rejected_at is not null
      and withdrawn_at is null and withdrawn_by_identity_key is null
      and accepted_at is null)
    or (status = 'expired'
      and withdrawn_at is null and withdrawn_by_identity_key is null
      and rejection_reason is null and rejected_at is null and accepted_at is null)
    or (status = 'accepted'
      and accepted_at is not null
      and withdrawn_at is null and withdrawn_by_identity_key is null
      and rejection_reason is null and rejected_at is null)
  )
);

create unique index dispatch_invitations_one_active_per_work_order
  on app.dispatch_invitations (sandbox_id, work_order_id)
  where status = 'active';

create table app.current_work_order_responsibilities (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  work_order_id uuid not null,
  invitation_id uuid not null,
  candidate_id uuid not null,
  engineer_identity_key text not null,
  accepted_at timestamptz not null,
  ended_at timestamptz,
  primary key (sandbox_id, id),
  constraint current_work_order_responsibilities_work_order_fk
    foreign key (sandbox_id, work_order_id)
    references app.service_work_orders (sandbox_id, id) on delete cascade,
  constraint current_work_order_responsibilities_invitation_fk
    foreign key (sandbox_id, invitation_id)
    references app.dispatch_invitations (sandbox_id, id),
  constraint current_work_order_responsibilities_candidate_fk
    foreign key (sandbox_id, candidate_id)
    references app.dispatch_engineer_candidates (sandbox_id, id),
  constraint current_work_order_responsibilities_engineer_fk
    foreign key (sandbox_id, engineer_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint current_work_order_responsibilities_end_valid
    check (ended_at is null or ended_at >= accepted_at)
);

create unique index current_work_order_responsibilities_one_current_per_work_order
  on app.current_work_order_responsibilities (sandbox_id, work_order_id)
  where ended_at is null;

create table app.dispatch_invitation_command_records (
  sandbox_id uuid not null,
  idempotency_key uuid not null,
  identity_key text not null,
  command_key text not null check (
    command_key in ('invite', 'withdraw', 'accept', 'reject')
  ),
  invitation_id uuid,
  payload_snapshot jsonb not null,
  result_snapshot jsonb not null,
  completed_at timestamptz not null,
  primary key (sandbox_id, idempotency_key),
  constraint dispatch_invitation_command_records_identity_fk
    foreign key (sandbox_id, identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint dispatch_invitation_command_records_invitation_fk
    foreign key (sandbox_id, invitation_id)
    references app.dispatch_invitations (sandbox_id, id)
);

create index dispatch_invitations_due_idx
  on app.dispatch_invitations (expires_at, sandbox_id, id)
  where status = 'active';

create index dispatch_engineer_unavailability_lookup_idx
  on app.dispatch_engineer_unavailability_exceptions (
    sandbox_id, candidate_id, starts_at, ends_at
  );

create index dispatch_engineer_visit_conflicts_lookup_idx
  on app.dispatch_engineer_visit_conflicts (
    sandbox_id, candidate_id, starts_at, ends_at
  );

alter table app.dispatch_engineer_candidates enable row level security;
alter table app.dispatch_engineer_candidates force row level security;
alter table app.dispatch_engineer_unavailability_exceptions enable row level security;
alter table app.dispatch_engineer_unavailability_exceptions force row level security;
alter table app.dispatch_engineer_visit_conflicts enable row level security;
alter table app.dispatch_engineer_visit_conflicts force row level security;
alter table app.dispatch_invitations enable row level security;
alter table app.dispatch_invitations force row level security;
alter table app.current_work_order_responsibilities enable row level security;
alter table app.current_work_order_responsibilities force row level security;
alter table app.dispatch_invitation_command_records enable row level security;
alter table app.dispatch_invitation_command_records force row level security;

create policy dispatch_engineer_candidates_current_sandbox
  on app.dispatch_engineer_candidates
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy dispatch_engineer_unavailability_current_sandbox
  on app.dispatch_engineer_unavailability_exceptions
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy dispatch_engineer_visit_conflicts_current_sandbox
  on app.dispatch_engineer_visit_conflicts
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy dispatch_invitations_current_sandbox
  on app.dispatch_invitations
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy current_work_order_responsibilities_current_sandbox
  on app.current_work_order_responsibilities
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy dispatch_invitation_command_records_current_sandbox
  on app.dispatch_invitation_command_records
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create function app.seed_dispatch_engineer_candidates(
  p_sandbox_id uuid,
  p_work_order_id uuid
)
returns void
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_anchor_at timestamptz;
  v_window_start timestamptz;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  select sandbox.created_at into v_anchor_at
  from app.demo_sandboxes sandbox
  where sandbox.id = p_sandbox_id;
  if not found then
    return;
  end if;
  select work_order.planned_visit_starts_at into v_window_start
  from app.service_work_orders work_order
  where work_order.sandbox_id = p_sandbox_id
    and work_order.id = p_work_order_id;
  if not found then
    v_window_start := app.default_dispatch_visit_start(v_anchor_at);
  end if;

  insert into app.dispatch_engineer_candidates (
    sandbox_id, id, display_name, accepting_identity_key, product_skills,
    safety_qualification_expires_at, workday_start, workday_end,
    demo_distance_order
  ) values
    (
      p_sandbox_id,
      app.demo_seed_uuid(p_sandbox_id, 'dispatch-candidate-chen-chuan'),
      '陈川', 'engineer', array['MC-AC7'], v_anchor_at + interval '365 days',
      time '08:00', time '20:00', 1
    ),
    (
      p_sandbox_id,
      app.demo_seed_uuid(p_sandbox_id, 'dispatch-candidate-tang-wei'),
      '唐玮', null, array['MC-AC7'], v_anchor_at - interval '1 day',
      time '08:00', time '20:00', 2
    ),
    (
      p_sandbox_id,
      app.demo_seed_uuid(p_sandbox_id, 'dispatch-candidate-gu-yan'),
      '顾言', null, array['MC-AC7'], v_anchor_at + interval '365 days',
      time '08:00', time '20:00', 3
    ),
    (
      p_sandbox_id,
      app.demo_seed_uuid(p_sandbox_id, 'dispatch-candidate-he-ping'),
      '何平', null, array['MC-AC3'], v_anchor_at + interval '365 days',
      time '08:00', time '20:00', 4
    )
  on conflict (sandbox_id, id) do nothing;

  insert into app.dispatch_engineer_unavailability_exceptions (
    sandbox_id, id, candidate_id, starts_at, ends_at, reason
  ) values (
    p_sandbox_id,
    app.demo_seed_uuid(p_sandbox_id, 'dispatch-candidate-gu-yan-unavailable'),
    app.demo_seed_uuid(p_sandbox_id, 'dispatch-candidate-gu-yan'),
    v_window_start - interval '1 hour',
    v_window_start + interval '3 hours',
    '已登记同一服务窗口的不可用例外，不能接受新的现场访问。'
  ) on conflict (sandbox_id, id) do nothing;

  insert into app.dispatch_engineer_visit_conflicts (
    sandbox_id, id, candidate_id, starts_at, ends_at, purpose
  ) values (
    p_sandbox_id,
    app.demo_seed_uuid(p_sandbox_id, 'dispatch-candidate-he-ping-conflict'),
    app.demo_seed_uuid(p_sandbox_id, 'dispatch-candidate-he-ping'),
    v_window_start - interval '30 minutes',
    v_window_start + interval '90 minutes',
    '已排期其他现场服务访问，时间窗口不可重叠。'
  ) on conflict (sandbox_id, id) do nothing;
end
$$;

create function app.dispatch_work_order_context_json(
  p_sandbox_id uuid,
  p_work_order_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'id', work_order.id,
    'reference', work_order.reference,
    'stateVersion', work_order.state_version,
    'status', work_order.status,
    'emergency', work_order.emergency,
    'plannedVisit', jsonb_build_object(
      'startsAt', work_order.planned_visit_starts_at,
      'endsAt', work_order.planned_visit_ends_at,
      'timezone', 'Asia/Shanghai'
    ),
    'risk', jsonb_build_object(
      'severity', request.severity,
      'priority', request.priority,
      'safetyHazard', request.severity = 'safety_hazard'
    ),
    'device', jsonb_build_object(
      'id', device.id,
      'productModel', device.product_model,
      'serialNumber', device.serial_number,
      'location', device.location,
      'status', device.status
    ),
    'site', jsonb_build_object(
      'id', site.id,
      'name', site.name,
      'address', coalesce(site.current_address, site.address)
    ),
    'accessIntent', case when request.severity = 'safety_hazard'
      then '安全检查、物理隔离与电气测试'
      else '现场诊断与功能测试'
    end,
    'currentResponsibility', case when responsibility.id is null then null else
      jsonb_build_object(
        'id', responsibility.id,
        'workOrderId', responsibility.work_order_id,
        'engineer', jsonb_build_object('displayName', candidate.display_name),
        'acceptedAt', responsibility.accepted_at
      )
    end
  )
  from app.service_work_orders work_order
  join app.service_requests request
    on request.sandbox_id = work_order.sandbox_id
   and request.id = work_order.request_id
  join app.installation_devices device
    on device.sandbox_id = request.sandbox_id
   and device.id = request.device_id
  join app.crm_customer_sites site
    on site.sandbox_id = request.sandbox_id
   and site.id = request.site_id
  left join app.current_work_order_responsibilities responsibility
    on responsibility.sandbox_id = work_order.sandbox_id
   and responsibility.work_order_id = work_order.id
   and responsibility.ended_at is null
  left join app.dispatch_engineer_candidates candidate
    on candidate.sandbox_id = responsibility.sandbox_id
   and candidate.id = responsibility.candidate_id
  where work_order.sandbox_id = p_sandbox_id
    and work_order.id = p_work_order_id
$$;

create function app.dispatch_engineer_candidate_json(
  p_sandbox_id uuid,
  p_work_order_id uuid,
  p_candidate_id uuid,
  p_as_of timestamptz
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  with context as (
    select work_order.planned_visit_starts_at, work_order.planned_visit_ends_at,
      device.product_model
    from app.service_work_orders work_order
    join app.service_requests request
      on request.sandbox_id = work_order.sandbox_id
     and request.id = work_order.request_id
    join app.installation_devices device
      on device.sandbox_id = request.sandbox_id
     and device.id = request.device_id
    where work_order.sandbox_id = p_sandbox_id
      and work_order.id = p_work_order_id
  ), candidate_state as (
    select candidate.*, context.*,
      candidate.product_skills @> array[context.product_model] as has_product_skill,
      candidate.safety_qualification_expires_at >= context.planned_visit_ends_at
        as safety_qualification_valid,
      extract(isodow from context.planned_visit_starts_at at time zone 'Asia/Shanghai')
        between 1 and 5
        and (context.planned_visit_starts_at at time zone 'Asia/Shanghai')::time
          >= candidate.workday_start
        and (context.planned_visit_ends_at at time zone 'Asia/Shanghai')::time
          <= candidate.workday_end as within_workday,
      exists (
        select 1
        from app.dispatch_engineer_unavailability_exceptions exception
        where exception.sandbox_id = candidate.sandbox_id
          and exception.candidate_id = candidate.id
          and exception.starts_at < context.planned_visit_ends_at
          and exception.ends_at > context.planned_visit_starts_at
      ) as has_unavailability_exception,
      exists (
        select 1
        from app.dispatch_engineer_visit_conflicts conflict
        where conflict.sandbox_id = candidate.sandbox_id
          and conflict.candidate_id = candidate.id
          and conflict.starts_at < context.planned_visit_ends_at
          and conflict.ends_at > context.planned_visit_starts_at
      ) as has_visit_conflict,
      exists (
        select 1
        from app.current_work_order_responsibilities responsibility
        join app.service_work_orders assigned_work_order
          on assigned_work_order.sandbox_id = responsibility.sandbox_id
         and assigned_work_order.id = responsibility.work_order_id
        where responsibility.sandbox_id = candidate.sandbox_id
          and responsibility.candidate_id = candidate.id
          and responsibility.work_order_id <> p_work_order_id
          and responsibility.ended_at is null
          and assigned_work_order.planned_visit_starts_at
            < context.planned_visit_ends_at
          and assigned_work_order.planned_visit_ends_at
            > context.planned_visit_starts_at
      ) as has_current_responsibility_conflict
    from app.dispatch_engineer_candidates candidate
    cross join context
    where candidate.sandbox_id = p_sandbox_id
      and candidate.id = p_candidate_id
  ), evaluated as (
    select candidate_state.*,
      array_remove(array[
        case when not has_product_skill
          then '缺少当前产品型号所需的产品技能' end,
        case when not safety_qualification_valid
          then '安全资格在拟访问结束前到期' end,
        case when not within_workday
          then '拟访问不在工程师工作时段内' end,
        case when has_unavailability_exception
          then '该时段已有不可用例外' end,
        case when has_visit_conflict
          then '该时段与既有服务访问冲突' end,
        case when has_current_responsibility_conflict
          then '该时段与已接受当前责任冲突' end,
        case when accepting_identity_key is null
          then '该候选人未关联可接受邀请的工程师身份' end
      ], null) as ineligibility_reasons
    from candidate_state
  )
  select jsonb_build_object(
    'id', candidate.id,
    'displayName', candidate.display_name,
    'eligible', cardinality(candidate.ineligibility_reasons) = 0
      and candidate.accepting_identity_key is not null,
    'ineligibilityReasons', to_jsonb(candidate.ineligibility_reasons),
    'matchingBasis', to_jsonb(array_remove(array[
      case when candidate.has_product_skill then '产品技能' end,
      case when candidate.safety_qualification_valid then '有效安全资格' end,
      case when candidate.within_workday then '工作时段' end,
      case when not candidate.has_unavailability_exception then '无不可用例外' end,
      case when not candidate.has_visit_conflict
        and not candidate.has_current_responsibility_conflict
        then '无访问冲突' end
    ], null)),
    'safetyQualification', jsonb_build_object(
      'validUntil', candidate.safety_qualification_expires_at,
      'validForPlannedVisit', candidate.safety_qualification_valid
    ),
    'workHours', jsonb_build_object(
      'label', '周一至周五',
      'startsAt', candidate.workday_start,
      'endsAt', candidate.workday_end,
      'fitsPlannedVisit', candidate.within_workday
    ),
    'demoDistance', jsonb_build_object(
      'label', '演示距离',
      'order', candidate.demo_distance_order,
      'boundary', '仅用于确定性演示排序；不代表真实坐标、路线、里程或 ETA。'
    )
  )
  from evaluated candidate
$$;

create function app.dispatch_invitation_json(
  p_sandbox_id uuid,
  p_invitation_id uuid,
  p_as_of timestamptz
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'id', invitation.id,
    'stateVersion', invitation.state_version,
    'status', invitation.status,
    'timeoutMinutes', invitation.timeout_minutes,
    'expiresAt', invitation.expires_at,
    'remainingSeconds', greatest(
      0, floor(extract(epoch from invitation.expires_at - p_as_of))::integer
    ),
    'engineer', jsonb_build_object(
      'id', candidate.id,
      'displayName', candidate.display_name
    ),
    'workOrder', app.dispatch_work_order_context_json(
      invitation.sandbox_id, invitation.work_order_id
    ),
    'matchingBasis', app.dispatch_engineer_candidate_json(
      invitation.sandbox_id, invitation.work_order_id, invitation.candidate_id,
      p_as_of
    ) -> 'matchingBasis',
    'invitedBy', invitation.invited_by_snapshot,
    'invitedAt', invitation.invited_at,
    'withdrawnAt', invitation.withdrawn_at,
    'rejectionReason', invitation.rejection_reason,
    'rejectedAt', invitation.rejected_at,
    'acceptedAt', invitation.accepted_at,
    'immutable', invitation.status <> 'active'
  )
  from app.dispatch_invitations invitation
  join app.dispatch_engineer_candidates candidate
    on candidate.sandbox_id = invitation.sandbox_id
   and candidate.id = invitation.candidate_id
  where invitation.sandbox_id = p_sandbox_id
    and invitation.id = p_invitation_id
$$;

create function app.advance_due_dispatch_invitations(
  p_as_of timestamptz,
  p_limit integer default 1000
)
returns integer
language plpgsql
security definer
set search_path = app, pg_temp
set row_security = off
as $$
declare
  v_invitation app.dispatch_invitations%rowtype;
  v_request_id uuid;
  v_expired_count integer := 0;
begin
  if p_limit < 1 or p_limit > 10000 then
    raise exception using errcode = '22023', message = '派工邀请任务批次上限无效';
  end if;
  for v_invitation in
    select invitation.*
    from app.dispatch_invitations invitation
    where invitation.status = 'active'
      and invitation.expires_at <= p_as_of
    order by invitation.expires_at, invitation.sandbox_id, invitation.id
    for update skip locked
    limit p_limit
  loop
    update app.dispatch_invitations invitation
    set status = 'expired', state_version = invitation.state_version + 1
    where invitation.sandbox_id = v_invitation.sandbox_id
      and invitation.id = v_invitation.id
      and invitation.status = 'active';
    if not found then
      continue;
    end if;
    update app.service_work_orders work_order
    set status = 'pending_dispatch', state_version = work_order.state_version + 1
    where work_order.sandbox_id = v_invitation.sandbox_id
      and work_order.id = v_invitation.work_order_id
      and not exists (
        select 1
        from app.current_work_order_responsibilities responsibility
        where responsibility.sandbox_id = work_order.sandbox_id
          and responsibility.work_order_id = work_order.id
          and responsibility.ended_at is null
      )
      and not exists (
        select 1
        from app.dispatch_invitations active_invitation
        where active_invitation.sandbox_id = work_order.sandbox_id
          and active_invitation.work_order_id = work_order.id
          and active_invitation.status = 'active'
      );
    select work_order.request_id into v_request_id
    from app.service_work_orders work_order
    where work_order.sandbox_id = v_invitation.sandbox_id
      and work_order.id = v_invitation.work_order_id;
    insert into app.service_request_timeline_events (
      sandbox_id, request_id, event_key, summary, customer_visible,
      actor_key, occurred_at
    ) values (
      v_invitation.sandbox_id, v_request_id, 'dispatch-invitation-expired',
      '工程师未在时限内明确接受，派工尝试已失效并回到待派工。',
      false, null, p_as_of
    );
    insert into app.service_request_audit_events (
      sandbox_id, request_id, identity_key, role_snapshot, action_key,
      outcome, after_snapshot, correlation_number, occurred_at
    ) values (
      v_invitation.sandbox_id, v_request_id, null, '后台任务',
      'dispatch-invitation-expire', 'allowed', jsonb_build_object(
        'invitationId', v_invitation.id,
        'workOrderId', v_invitation.work_order_id,
        'expiresAt', v_invitation.expires_at
      ),
      'DSP-' || upper(substr(replace(v_invitation.id::text, '-', ''), 1, 12)),
      p_as_of
    );
    v_expired_count := v_expired_count + 1;
  end loop;
  return v_expired_count;
end
$$;

-- 正常请求只推进当前 RLS 沙箱；跨沙箱扫描只保留给 cleanup 身份的函数。
create function app.advance_due_dispatch_invitations_in_current_sandbox(
  p_as_of timestamptz,
  p_limit integer default 1000
)
returns integer
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_sandbox_id uuid := nullif(
    current_setting('app.current_sandbox_id', true), ''
  )::uuid;
  v_invitation app.dispatch_invitations%rowtype;
  v_request_id uuid;
  v_expired_count integer := 0;
begin
  if v_sandbox_id is null then
    raise exception using errcode = 'P0001',
      message = 'WEILU_SANDBOX_NOT_FOUND';
  end if;
  if p_limit < 1 or p_limit > 10000 then
    raise exception using errcode = '22023', message = '派工邀请任务批次上限无效';
  end if;
  for v_invitation in
    select invitation.*
    from app.dispatch_invitations invitation
    where invitation.sandbox_id = v_sandbox_id
      and invitation.status = 'active'
      and invitation.expires_at <= p_as_of
    order by invitation.expires_at, invitation.id
    for update skip locked
    limit p_limit
  loop
    update app.dispatch_invitations invitation
    set status = 'expired', state_version = invitation.state_version + 1
    where invitation.sandbox_id = v_invitation.sandbox_id
      and invitation.id = v_invitation.id
      and invitation.status = 'active';
    if not found then
      continue;
    end if;
    update app.service_work_orders work_order
    set status = 'pending_dispatch', state_version = work_order.state_version + 1
    where work_order.sandbox_id = v_invitation.sandbox_id
      and work_order.id = v_invitation.work_order_id
      and not exists (
        select 1
        from app.current_work_order_responsibilities responsibility
        where responsibility.sandbox_id = work_order.sandbox_id
          and responsibility.work_order_id = work_order.id
          and responsibility.ended_at is null
      )
      and not exists (
        select 1
        from app.dispatch_invitations active_invitation
        where active_invitation.sandbox_id = work_order.sandbox_id
          and active_invitation.work_order_id = work_order.id
          and active_invitation.status = 'active'
      );
    select work_order.request_id into v_request_id
    from app.service_work_orders work_order
    where work_order.sandbox_id = v_invitation.sandbox_id
      and work_order.id = v_invitation.work_order_id;
    insert into app.service_request_timeline_events (
      sandbox_id, request_id, event_key, summary, customer_visible,
      actor_key, occurred_at
    ) values (
      v_invitation.sandbox_id, v_request_id, 'dispatch-invitation-expired',
      '工程师未在时限内明确接受，派工尝试已失效并回到待派工。',
      false, null, p_as_of
    );
    insert into app.service_request_audit_events (
      sandbox_id, request_id, identity_key, role_snapshot, action_key,
      outcome, after_snapshot, correlation_number, occurred_at
    ) values (
      v_invitation.sandbox_id, v_request_id, null, '后台任务',
      'dispatch-invitation-expire', 'allowed', jsonb_build_object(
        'invitationId', v_invitation.id,
        'workOrderId', v_invitation.work_order_id,
        'expiresAt', v_invitation.expires_at
      ),
      'DSP-' || upper(substr(replace(v_invitation.id::text, '-', ''), 1, 12)),
      p_as_of
    );
    v_expired_count := v_expired_count + 1;
  end loop;
  return v_expired_count;
end
$$;

alter function app.service_request_detail_json(uuid, uuid)
  rename to service_request_detail_json_v25;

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
  with detail as (
    select app.service_request_detail_json_v25(p_sandbox_id, p_request_id)
      as payload
  )
  select detail.payload || jsonb_build_object(
    'workOrder', case when work_order.id is null then null else
      (detail.payload -> 'workOrder') || jsonb_build_object(
        'stateVersion', work_order.state_version,
        'currentResponsibility', case when responsibility.id is null then null else
          jsonb_build_object(
            'id', responsibility.id,
            'workOrderId', responsibility.work_order_id,
            'engineer', jsonb_build_object('displayName', candidate.display_name),
            'acceptedAt', responsibility.accepted_at
          )
        end
      )
    end
  )
  from detail
  left join app.service_work_orders work_order
    on work_order.sandbox_id = p_sandbox_id
   and work_order.request_id = p_request_id
  left join app.current_work_order_responsibilities responsibility
    on responsibility.sandbox_id = work_order.sandbox_id
   and responsibility.work_order_id = work_order.id
   and responsibility.ended_at is null
  left join app.dispatch_engineer_candidates candidate
    on candidate.sandbox_id = responsibility.sandbox_id
   and candidate.id = responsibility.candidate_id
$$;

create function app.get_dispatch_work_order_candidates(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_work_order_id uuid,
  p_as_of timestamptz
)
returns jsonb
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_context jsonb;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  perform app.seed_dispatch_engineer_candidates(p_sandbox_id, p_work_order_id);
  perform app.advance_due_dispatch_invitations_in_current_sandbox(p_as_of, 1000);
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
  if v_identity.identity_key <> 'dispatch' then
    raise exception using errcode = 'P0001',
      message = 'WEILU_DISPATCH_INVITATION_ACCESS_FORBIDDEN';
  end if;
  v_context := app.dispatch_work_order_context_json(p_sandbox_id, p_work_order_id);
  if v_context is null then
    raise exception using errcode = 'P0001',
      message = 'WEILU_DISPATCH_INVITATION_NOT_FOUND';
  end if;
  return jsonb_build_object(
    'asOf', p_as_of,
    'identity', jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ),
    'workOrder', v_context,
    'activeInvitation', (
      select app.dispatch_invitation_json(
        invitation.sandbox_id, invitation.id, p_as_of
      )
      from app.dispatch_invitations invitation
      where invitation.sandbox_id = p_sandbox_id
        and invitation.work_order_id = p_work_order_id
        and invitation.status = 'active'
      limit 1
    ),
    'candidates', coalesce((
      select jsonb_agg(
        app.dispatch_engineer_candidate_json(
          candidate.sandbox_id, p_work_order_id, candidate.id, p_as_of
        ) order by candidate.demo_distance_order, candidate.id
      )
      from app.dispatch_engineer_candidates candidate
      where candidate.sandbox_id = p_sandbox_id
    ), '[]'::jsonb)
  );
end
$$;

create function app.get_engineer_dispatch_invitation_workspace(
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
  perform app.advance_due_dispatch_invitations_in_current_sandbox(p_as_of, 1000);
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
  if v_identity.identity_key <> 'engineer' then
    raise exception using errcode = 'P0001',
      message = 'WEILU_DISPATCH_INVITATION_ACCESS_FORBIDDEN';
  end if;
  return jsonb_build_object(
    'asOf', p_as_of,
    'identity', jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ),
    'pending', coalesce((
      select jsonb_agg(
        app.dispatch_invitation_json(invitation.sandbox_id, invitation.id, p_as_of)
        order by invitation.expires_at, invitation.id
      )
      from app.dispatch_invitations invitation
      join app.dispatch_engineer_candidates candidate
        on candidate.sandbox_id = invitation.sandbox_id
       and candidate.id = invitation.candidate_id
      where invitation.sandbox_id = p_sandbox_id
        and invitation.status = 'active'
        and candidate.accepting_identity_key = v_identity.identity_key
    ), '[]'::jsonb),
    'currentResponsibilities', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', responsibility.id,
        'workOrderId', responsibility.work_order_id,
        'workOrder', app.dispatch_work_order_context_json(
          responsibility.sandbox_id, responsibility.work_order_id
        ),
        'acceptedAt', responsibility.accepted_at
      ) order by responsibility.accepted_at desc, responsibility.id)
      from app.current_work_order_responsibilities responsibility
      where responsibility.sandbox_id = p_sandbox_id
        and responsibility.engineer_identity_key = v_identity.identity_key
        and responsibility.ended_at is null
    ), '[]'::jsonb)
  );
end
$$;

create function app.create_dispatch_invitation(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_work_order_id uuid,
  p_expected_version integer,
  p_candidate_id uuid,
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
  v_work_order app.service_work_orders%rowtype;
  v_candidate app.dispatch_engineer_candidates%rowtype;
  v_existing app.dispatch_invitation_command_records%rowtype;
  v_invitation app.dispatch_invitations%rowtype;
  v_payload jsonb;
  v_candidate_json jsonb;
  v_timeout_minutes integer;
  v_result jsonb;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  perform app.seed_dispatch_engineer_candidates(p_sandbox_id, p_work_order_id);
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
  if v_identity.identity_key <> 'dispatch' then
    return query select null::jsonb, false, p_now,
      'WEILU_DISPATCH_INVITATION_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  v_payload := jsonb_build_object(
    'workOrderId', p_work_order_id,
    'expectedVersion', p_expected_version,
    'candidateId', p_candidate_id
  );
  perform pg_advisory_xact_lock(hashtextextended(
    p_sandbox_id::text || ':dispatch-invitation-command:' || p_idempotency_key::text,
    0
  ));
  select command.* into v_existing
  from app.dispatch_invitation_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.identity_key <> v_identity.identity_key
      or v_existing.command_key <> 'invite'
      or v_existing.payload_snapshot <> v_payload then
      return query select null::jsonb, false, p_now,
        'WEILU_DISPATCH_INVITATION_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true,
      v_existing.completed_at, null::text;
    return;
  end if;
  perform app.advance_due_dispatch_invitations_in_current_sandbox(p_now, 10000);
  select work_order.* into v_work_order
  from app.service_work_orders work_order
  where work_order.sandbox_id = p_sandbox_id
    and work_order.id = p_work_order_id
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_DISPATCH_INVITATION_NOT_FOUND'::text;
    return;
  end if;
  if v_work_order.state_version <> p_expected_version then
    return query select null::jsonb, false, p_now,
      'WEILU_DISPATCH_INVITATION_VERSION_MISMATCH'::text;
    return;
  end if;
  if v_work_order.status not in ('pending_dispatch', 'pending_engineer_acceptance')
    or exists (
      select 1 from app.current_work_order_responsibilities responsibility
      where responsibility.sandbox_id = p_sandbox_id
        and responsibility.work_order_id = p_work_order_id
        and responsibility.ended_at is null
    ) then
    return query select null::jsonb, false, p_now,
      'WEILU_DISPATCH_INVITATION_STATE_INVALID'::text;
    return;
  end if;
  select candidate.* into v_candidate
  from app.dispatch_engineer_candidates candidate
  where candidate.sandbox_id = p_sandbox_id
    and candidate.id = p_candidate_id
  for share;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_DISPATCH_INVITATION_CANDIDATE_INELIGIBLE'::text;
    return;
  end if;
  v_candidate_json := app.dispatch_engineer_candidate_json(
    p_sandbox_id, p_work_order_id, p_candidate_id, p_now
  );
  if coalesce((v_candidate_json ->> 'eligible')::boolean, false) is not true
    or v_candidate.accepting_identity_key is null then
    return query select null::jsonb, false, p_now,
      'WEILU_DISPATCH_INVITATION_CANDIDATE_INELIGIBLE'::text;
    return;
  end if;
  if exists (
    select 1 from app.dispatch_invitations invitation
    where invitation.sandbox_id = p_sandbox_id
      and invitation.work_order_id = p_work_order_id
      and invitation.status = 'active'
  ) then
    return query select null::jsonb, false, p_now,
      'WEILU_DISPATCH_INVITATION_STATE_INVALID'::text;
    return;
  end if;
  v_timeout_minutes := case when v_work_order.emergency then 5 else 15 end;
  insert into app.dispatch_invitations (
    sandbox_id, work_order_id, candidate_id, status, timeout_minutes,
    expires_at, invited_by_identity_key, invited_by_snapshot, invited_at
  ) values (
    p_sandbox_id, p_work_order_id, p_candidate_id, 'active', v_timeout_minutes,
    p_now + make_interval(mins => v_timeout_minutes), v_identity.identity_key,
    jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ), p_now
  ) returning * into v_invitation;
  update app.service_work_orders work_order
  set status = 'pending_engineer_acceptance',
      state_version = work_order.state_version + 1
  where work_order.sandbox_id = p_sandbox_id
    and work_order.id = p_work_order_id;
  insert into app.service_request_timeline_events (
    sandbox_id, request_id, event_key, summary, customer_visible,
    actor_key, occurred_at
  ) values (
    p_sandbox_id, v_work_order.request_id, 'dispatch-invitation-sent',
    '调度已向合格工程师发出限时派工邀请，等待明确接受或拒绝。',
    false, v_identity.identity_key, p_now
  );
  v_result := jsonb_build_object(
    'invitation', app.dispatch_invitation_json(p_sandbox_id, v_invitation.id, p_now),
    'workOrder', app.dispatch_work_order_context_json(p_sandbox_id, p_work_order_id)
  );
  insert into app.service_request_audit_events (
    sandbox_id, request_id, identity_key, role_snapshot, action_key,
    outcome, after_snapshot, correlation_number, occurred_at
  ) values (
    p_sandbox_id, v_work_order.request_id, v_identity.identity_key,
    v_identity.role_key, 'dispatch-invite', 'allowed', jsonb_build_object(
      'invitationId', v_invitation.id,
      'workOrderId', p_work_order_id,
      'candidateId', p_candidate_id,
      'timeoutMinutes', v_timeout_minutes
    ),
    'DSP-' || upper(substr(replace(p_idempotency_key::text, '-', ''), 1, 12)),
    p_now
  );
  insert into app.dispatch_invitation_command_records (
    sandbox_id, idempotency_key, identity_key, command_key, invitation_id,
    payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_identity.identity_key, 'invite',
    v_invitation.id, v_payload, v_result, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

create function app.withdraw_dispatch_invitation(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_invitation_id uuid,
  p_expected_version integer,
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
  v_invitation app.dispatch_invitations%rowtype;
  v_work_order app.service_work_orders%rowtype;
  v_existing app.dispatch_invitation_command_records%rowtype;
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
  if v_identity.identity_key <> 'dispatch' then
    return query select null::jsonb, false, p_now,
      'WEILU_DISPATCH_INVITATION_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  v_payload := jsonb_build_object(
    'invitationId', p_invitation_id,
    'expectedVersion', p_expected_version
  );
  perform pg_advisory_xact_lock(hashtextextended(
    p_sandbox_id::text || ':dispatch-invitation-command:' || p_idempotency_key::text,
    0
  ));
  select command.* into v_existing
  from app.dispatch_invitation_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.identity_key <> v_identity.identity_key
      or v_existing.command_key <> 'withdraw'
      or v_existing.payload_snapshot <> v_payload then
      return query select null::jsonb, false, p_now,
        'WEILU_DISPATCH_INVITATION_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true,
      v_existing.completed_at, null::text;
    return;
  end if;
  perform app.advance_due_dispatch_invitations_in_current_sandbox(p_now, 10000);
  select invitation.* into v_invitation
  from app.dispatch_invitations invitation
  where invitation.sandbox_id = p_sandbox_id
    and invitation.id = p_invitation_id
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_DISPATCH_INVITATION_NOT_FOUND'::text;
    return;
  end if;
  if v_invitation.status <> 'active' then
    return query select null::jsonb, false, p_now,
      case when v_invitation.status = 'expired'
        then 'WEILU_DISPATCH_INVITATION_EXPIRED'
        else 'WEILU_DISPATCH_INVITATION_STATE_INVALID' end;
    return;
  end if;
  if v_invitation.state_version <> p_expected_version then
    return query select null::jsonb, false, p_now,
      'WEILU_DISPATCH_INVITATION_VERSION_MISMATCH'::text;
    return;
  end if;
  select work_order.* into v_work_order
  from app.service_work_orders work_order
  where work_order.sandbox_id = p_sandbox_id
    and work_order.id = v_invitation.work_order_id
  for update;
  update app.dispatch_invitations invitation
  set status = 'withdrawn', state_version = invitation.state_version + 1,
      withdrawn_at = p_now, withdrawn_by_identity_key = v_identity.identity_key
  where invitation.sandbox_id = p_sandbox_id
    and invitation.id = v_invitation.id
  returning * into v_invitation;
  update app.service_work_orders work_order
  set status = 'pending_dispatch', state_version = work_order.state_version + 1
  where work_order.sandbox_id = p_sandbox_id
    and work_order.id = v_work_order.id;
  insert into app.service_request_timeline_events (
    sandbox_id, request_id, event_key, summary, customer_visible,
    actor_key, occurred_at
  ) values (
    p_sandbox_id, v_work_order.request_id, 'dispatch-invitation-withdrawn',
    '调度已撤回尚未接受的派工邀请，工单回到待派工。',
    false, v_identity.identity_key, p_now
  );
  v_result := jsonb_build_object(
    'invitation', app.dispatch_invitation_json(p_sandbox_id, v_invitation.id, p_now),
    'workOrder', app.dispatch_work_order_context_json(p_sandbox_id, v_work_order.id)
  );
  insert into app.service_request_audit_events (
    sandbox_id, request_id, identity_key, role_snapshot, action_key,
    outcome, after_snapshot, correlation_number, occurred_at
  ) values (
    p_sandbox_id, v_work_order.request_id, v_identity.identity_key,
    v_identity.role_key, 'dispatch-invitation-withdraw', 'allowed',
    jsonb_build_object('invitationId', v_invitation.id, 'workOrderId', v_work_order.id),
    'DSP-' || upper(substr(replace(p_idempotency_key::text, '-', ''), 1, 12)),
    p_now
  );
  insert into app.dispatch_invitation_command_records (
    sandbox_id, idempotency_key, identity_key, command_key, invitation_id,
    payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_identity.identity_key, 'withdraw',
    v_invitation.id, v_payload, v_result, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

create function app.accept_dispatch_invitation(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_invitation_id uuid,
  p_expected_version integer,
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
  v_invitation app.dispatch_invitations%rowtype;
  v_candidate app.dispatch_engineer_candidates%rowtype;
  v_work_order app.service_work_orders%rowtype;
  v_responsibility app.current_work_order_responsibilities%rowtype;
  v_existing app.dispatch_invitation_command_records%rowtype;
  v_payload jsonb;
  v_candidate_json jsonb;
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
      'WEILU_DISPATCH_INVITATION_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  v_payload := jsonb_build_object(
    'invitationId', p_invitation_id,
    'expectedVersion', p_expected_version
  );
  perform pg_advisory_xact_lock(hashtextextended(
    p_sandbox_id::text || ':dispatch-invitation-command:' || p_idempotency_key::text,
    0
  ));
  select command.* into v_existing
  from app.dispatch_invitation_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.identity_key <> v_identity.identity_key
      or v_existing.command_key <> 'accept'
      or v_existing.payload_snapshot <> v_payload then
      return query select null::jsonb, false, p_now,
        'WEILU_DISPATCH_INVITATION_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true,
      v_existing.completed_at, null::text;
    return;
  end if;
  perform app.advance_due_dispatch_invitations_in_current_sandbox(p_now, 10000);
  select invitation.* into v_invitation
  from app.dispatch_invitations invitation
  where invitation.sandbox_id = p_sandbox_id
    and invitation.id = p_invitation_id
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_DISPATCH_INVITATION_NOT_FOUND'::text;
    return;
  end if;
  if v_invitation.status <> 'active' then
    return query select null::jsonb, false, p_now,
      case when v_invitation.status = 'expired'
        then 'WEILU_DISPATCH_INVITATION_EXPIRED'
        else 'WEILU_DISPATCH_INVITATION_STATE_INVALID' end;
    return;
  end if;
  if v_invitation.state_version <> p_expected_version then
    return query select null::jsonb, false, p_now,
      'WEILU_DISPATCH_INVITATION_VERSION_MISMATCH'::text;
    return;
  end if;
  select candidate.* into v_candidate
  from app.dispatch_engineer_candidates candidate
  where candidate.sandbox_id = p_sandbox_id
    and candidate.id = v_invitation.candidate_id
  for share;
  if not found or v_candidate.accepting_identity_key <> v_identity.identity_key then
    return query select null::jsonb, false, p_now,
      'WEILU_DISPATCH_INVITATION_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  select work_order.* into v_work_order
  from app.service_work_orders work_order
  where work_order.sandbox_id = p_sandbox_id
    and work_order.id = v_invitation.work_order_id
  for update;
  if exists (
    select 1 from app.current_work_order_responsibilities responsibility
    where responsibility.sandbox_id = p_sandbox_id
      and responsibility.work_order_id = v_work_order.id
      and responsibility.ended_at is null
  ) then
    return query select null::jsonb, false, p_now,
      'WEILU_DISPATCH_INVITATION_STATE_INVALID'::text;
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(
    p_sandbox_id::text || ':dispatch-engineer-schedule:' || v_candidate.id::text,
    0
  ));
  v_candidate_json := app.dispatch_engineer_candidate_json(
    p_sandbox_id, v_work_order.id, v_candidate.id, p_now
  );
  if coalesce((v_candidate_json ->> 'eligible')::boolean, false) is not true then
    return query select null::jsonb, false, p_now,
      'WEILU_DISPATCH_INVITATION_CANDIDATE_INELIGIBLE'::text;
    return;
  end if;
  update app.dispatch_invitations invitation
  set status = 'accepted', state_version = invitation.state_version + 1,
      accepted_at = p_now
  where invitation.sandbox_id = p_sandbox_id
    and invitation.id = v_invitation.id
  returning * into v_invitation;
  insert into app.current_work_order_responsibilities (
    sandbox_id, work_order_id, invitation_id, candidate_id,
    engineer_identity_key, accepted_at
  ) values (
    p_sandbox_id, v_work_order.id, v_invitation.id, v_candidate.id,
    v_identity.identity_key, p_now
  ) returning * into v_responsibility;
  update app.service_work_orders work_order
  set status = 'scheduled', state_version = work_order.state_version + 1
  where work_order.sandbox_id = p_sandbox_id
    and work_order.id = v_work_order.id;
  insert into app.service_request_timeline_events (
    sandbox_id, request_id, event_key, summary, customer_visible,
    actor_key, occurred_at
  ) values (
    p_sandbox_id, v_work_order.request_id, 'dispatch-invitation-accepted',
    '工程师已明确接受派工，当前现场责任已确认。',
    true, v_identity.identity_key, p_now
  );
  v_result := jsonb_build_object(
    'invitation', app.dispatch_invitation_json(p_sandbox_id, v_invitation.id, p_now),
    'currentResponsibility', jsonb_build_object(
      'id', v_responsibility.id,
      'workOrderId', v_responsibility.work_order_id,
      'engineer', jsonb_build_object('displayName', v_candidate.display_name),
      'acceptedAt', v_responsibility.accepted_at
    ),
    'workOrder', app.dispatch_work_order_context_json(p_sandbox_id, v_work_order.id)
  );
  insert into app.service_request_audit_events (
    sandbox_id, request_id, identity_key, role_snapshot, action_key,
    outcome, after_snapshot, correlation_number, occurred_at
  ) values (
    p_sandbox_id, v_work_order.request_id, v_identity.identity_key,
    v_identity.role_key, 'dispatch-invitation-accept', 'allowed',
    jsonb_build_object(
      'invitationId', v_invitation.id,
      'workOrderId', v_work_order.id,
      'currentResponsibilityId', v_responsibility.id
    ),
    'DSP-' || upper(substr(replace(p_idempotency_key::text, '-', ''), 1, 12)),
    p_now
  );
  insert into app.dispatch_invitation_command_records (
    sandbox_id, idempotency_key, identity_key, command_key, invitation_id,
    payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_identity.identity_key, 'accept',
    v_invitation.id, v_payload, v_result, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

create function app.reject_dispatch_invitation(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_invitation_id uuid,
  p_expected_version integer,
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
  v_invitation app.dispatch_invitations%rowtype;
  v_candidate app.dispatch_engineer_candidates%rowtype;
  v_work_order app.service_work_orders%rowtype;
  v_existing app.dispatch_invitation_command_records%rowtype;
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
      'WEILU_DISPATCH_INVITATION_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  if length(btrim(p_reason)) < 5 or length(btrim(p_reason)) > 600 then
    return query select null::jsonb, false, p_now,
      'WEILU_DISPATCH_INVITATION_INPUT_INVALID'::text;
    return;
  end if;
  v_payload := jsonb_build_object(
    'invitationId', p_invitation_id,
    'expectedVersion', p_expected_version,
    'reason', btrim(p_reason)
  );
  perform pg_advisory_xact_lock(hashtextextended(
    p_sandbox_id::text || ':dispatch-invitation-command:' || p_idempotency_key::text,
    0
  ));
  select command.* into v_existing
  from app.dispatch_invitation_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.identity_key <> v_identity.identity_key
      or v_existing.command_key <> 'reject'
      or v_existing.payload_snapshot <> v_payload then
      return query select null::jsonb, false, p_now,
        'WEILU_DISPATCH_INVITATION_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true,
      v_existing.completed_at, null::text;
    return;
  end if;
  perform app.advance_due_dispatch_invitations_in_current_sandbox(p_now, 10000);
  select invitation.* into v_invitation
  from app.dispatch_invitations invitation
  where invitation.sandbox_id = p_sandbox_id
    and invitation.id = p_invitation_id
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_DISPATCH_INVITATION_NOT_FOUND'::text;
    return;
  end if;
  if v_invitation.status <> 'active' then
    return query select null::jsonb, false, p_now,
      case when v_invitation.status = 'expired'
        then 'WEILU_DISPATCH_INVITATION_EXPIRED'
        else 'WEILU_DISPATCH_INVITATION_STATE_INVALID' end;
    return;
  end if;
  if v_invitation.state_version <> p_expected_version then
    return query select null::jsonb, false, p_now,
      'WEILU_DISPATCH_INVITATION_VERSION_MISMATCH'::text;
    return;
  end if;
  select candidate.* into v_candidate
  from app.dispatch_engineer_candidates candidate
  where candidate.sandbox_id = p_sandbox_id
    and candidate.id = v_invitation.candidate_id
  for share;
  if not found or v_candidate.accepting_identity_key <> v_identity.identity_key then
    return query select null::jsonb, false, p_now,
      'WEILU_DISPATCH_INVITATION_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  select work_order.* into v_work_order
  from app.service_work_orders work_order
  where work_order.sandbox_id = p_sandbox_id
    and work_order.id = v_invitation.work_order_id
  for update;
  update app.dispatch_invitations invitation
  set status = 'rejected', state_version = invitation.state_version + 1,
      rejection_reason = btrim(p_reason), rejected_at = p_now
  where invitation.sandbox_id = p_sandbox_id
    and invitation.id = v_invitation.id
  returning * into v_invitation;
  update app.service_work_orders work_order
  set status = 'pending_dispatch', state_version = work_order.state_version + 1
  where work_order.sandbox_id = p_sandbox_id
    and work_order.id = v_work_order.id;
  insert into app.service_request_timeline_events (
    sandbox_id, request_id, event_key, summary, customer_visible,
    actor_key, occurred_at
  ) values (
    p_sandbox_id, v_work_order.request_id, 'dispatch-invitation-rejected',
    '工程师已明确拒绝派工并保存原因，工单回到待派工。',
    false, v_identity.identity_key, p_now
  );
  v_result := jsonb_build_object(
    'invitation', app.dispatch_invitation_json(p_sandbox_id, v_invitation.id, p_now),
    'workOrder', app.dispatch_work_order_context_json(p_sandbox_id, v_work_order.id)
  );
  insert into app.service_request_audit_events (
    sandbox_id, request_id, identity_key, role_snapshot, action_key,
    outcome, after_snapshot, correlation_number, occurred_at
  ) values (
    p_sandbox_id, v_work_order.request_id, v_identity.identity_key,
    v_identity.role_key, 'dispatch-invitation-reject', 'allowed',
    jsonb_build_object(
      'invitationId', v_invitation.id,
      'workOrderId', v_work_order.id,
      'reason', btrim(p_reason)
    ),
    'DSP-' || upper(substr(replace(p_idempotency_key::text, '-', ''), 1, 12)),
    p_now
  );
  insert into app.dispatch_invitation_command_records (
    sandbox_id, idempotency_key, identity_key, command_key, invitation_id,
    payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_identity.identity_key, 'reject',
    v_invitation.id, v_payload, v_result, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

revoke all on app.dispatch_engineer_candidates from public;
revoke all on app.dispatch_engineer_unavailability_exceptions from public;
revoke all on app.dispatch_engineer_visit_conflicts from public;
revoke all on app.dispatch_invitations from public;
revoke all on app.current_work_order_responsibilities from public;
revoke all on app.dispatch_invitation_command_records from public;
revoke all on function app.default_dispatch_visit_start(timestamptz) from public;
revoke all on function app.seed_dispatch_engineer_candidates(uuid, uuid) from public;
revoke all on function app.dispatch_work_order_context_json(uuid, uuid) from public;
revoke all on function app.dispatch_engineer_candidate_json(uuid, uuid, uuid, timestamptz) from public;
revoke all on function app.dispatch_invitation_json(uuid, uuid, timestamptz) from public;
revoke all on function app.advance_due_dispatch_invitations(timestamptz, integer) from public;
revoke all on function app.advance_due_dispatch_invitations_in_current_sandbox(timestamptz, integer) from public;
revoke all on function app.service_request_detail_json(uuid, uuid) from public;
revoke all on function app.get_dispatch_work_order_candidates(uuid, text, uuid, timestamptz) from public;
revoke all on function app.get_engineer_dispatch_invitation_workspace(uuid, text, timestamptz) from public;
revoke all on function app.create_dispatch_invitation(uuid, text, integer, uuid, uuid, integer, uuid, timestamptz) from public;
revoke all on function app.withdraw_dispatch_invitation(uuid, text, integer, uuid, uuid, integer, timestamptz) from public;
revoke all on function app.accept_dispatch_invitation(uuid, text, integer, uuid, uuid, integer, timestamptz) from public;
revoke all on function app.reject_dispatch_invitation(uuid, text, integer, uuid, uuid, integer, text, timestamptz) from public;

grant select, insert, update on app.dispatch_engineer_candidates to weilu_app;
grant select, insert, update on app.dispatch_engineer_unavailability_exceptions to weilu_app;
grant select, insert, update on app.dispatch_engineer_visit_conflicts to weilu_app;
grant select, insert, update on app.dispatch_invitations to weilu_app;
grant select, insert, update on app.current_work_order_responsibilities to weilu_app;
grant select, insert, update on app.dispatch_invitation_command_records to weilu_app;
grant select, update on app.service_work_orders to weilu_app;
grant execute on function app.default_dispatch_visit_start(timestamptz) to weilu_app;
grant execute on function app.seed_dispatch_engineer_candidates(uuid, uuid) to weilu_app;
grant execute on function app.dispatch_work_order_context_json(uuid, uuid) to weilu_app;
grant execute on function app.dispatch_engineer_candidate_json(uuid, uuid, uuid, timestamptz) to weilu_app;
grant execute on function app.dispatch_invitation_json(uuid, uuid, timestamptz) to weilu_app;
revoke execute on function app.advance_due_dispatch_invitations(timestamptz, integer) from weilu_app;
grant execute on function app.advance_due_dispatch_invitations(timestamptz, integer) to weilu_cleanup;
grant execute on function app.advance_due_dispatch_invitations_in_current_sandbox(timestamptz, integer) to weilu_app;
grant execute on function app.service_request_detail_json(uuid, uuid) to weilu_app;
grant execute on function app.get_dispatch_work_order_candidates(uuid, text, uuid, timestamptz) to weilu_app;
grant execute on function app.get_engineer_dispatch_invitation_workspace(uuid, text, timestamptz) to weilu_app;
grant execute on function app.create_dispatch_invitation(uuid, text, integer, uuid, uuid, integer, uuid, timestamptz) to weilu_app;
grant execute on function app.withdraw_dispatch_invitation(uuid, text, integer, uuid, uuid, integer, timestamptz) to weilu_app;
grant execute on function app.accept_dispatch_invitation(uuid, text, integer, uuid, uuid, integer, timestamptz) to weilu_app;
grant execute on function app.reject_dispatch_invitation(uuid, text, integer, uuid, uuid, integer, text, timestamptz) to weilu_app;
