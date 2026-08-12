create table app.service_visits (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  work_order_id uuid not null,
  responsibility_id uuid not null,
  candidate_id uuid not null,
  engineer_identity_key text not null,
  state_version integer not null default 1 check (state_version > 0),
  status text not null default 'scheduled' check (
    status in ('scheduled', 'in_service', 'completed', 'reassigned')
  ),
  scheduled_starts_at timestamptz not null,
  scheduled_ends_at timestamptz not null,
  customer_window_starts_at timestamptz not null,
  customer_window_ends_at timestamptz not null,
  purpose text not null check (length(btrim(purpose)) between 5 and 600),
  arrived_at timestamptz,
  departed_at timestamptz,
  reassigned_at timestamptz,
  scheduled_by_identity_key text not null,
  scheduled_by_snapshot jsonb not null,
  scheduled_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_visits_work_order_fk
    foreign key (sandbox_id, work_order_id)
    references app.service_work_orders (sandbox_id, id) on delete cascade,
  constraint service_visits_responsibility_fk
    foreign key (sandbox_id, responsibility_id)
    references app.current_work_order_responsibilities (sandbox_id, id),
  constraint service_visits_candidate_fk
    foreign key (sandbox_id, candidate_id)
    references app.dispatch_engineer_candidates (sandbox_id, id),
  constraint service_visits_engineer_fk
    foreign key (sandbox_id, engineer_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint service_visits_scheduled_by_fk
    foreign key (sandbox_id, scheduled_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint service_visits_schedule_window_valid
    check (scheduled_ends_at > scheduled_starts_at),
  constraint service_visits_customer_window_valid
    check (customer_window_ends_at > customer_window_starts_at),
  constraint service_visits_lifecycle_shape check (
    (status = 'scheduled'
      and arrived_at is null and departed_at is null and reassigned_at is null)
    or (status = 'in_service'
      and arrived_at is not null and departed_at is null and reassigned_at is null)
    or (status = 'completed'
      and arrived_at is not null and departed_at is not null and reassigned_at is null)
    or (status = 'reassigned' and reassigned_at is not null)
  )
);

create index service_visits_current_engineer_schedule_idx
  on app.service_visits (
    sandbox_id, candidate_id, scheduled_starts_at, scheduled_ends_at
  )
  where status in ('scheduled', 'in_service');

create index service_visits_work_order_history_idx
  on app.service_visits (sandbox_id, work_order_id, scheduled_starts_at, id);

create table app.service_visit_command_records (
  sandbox_id uuid not null,
  idempotency_key uuid not null,
  identity_key text not null,
  command_key text not null check (
    command_key in ('schedule', 'arrive', 'depart', 'transfer', 'transfer_request')
  ),
  work_order_id uuid not null,
  visit_id uuid,
  payload_snapshot jsonb not null,
  result_snapshot jsonb not null,
  completed_at timestamptz not null,
  primary key (sandbox_id, idempotency_key),
  constraint service_visit_command_records_identity_fk
    foreign key (sandbox_id, identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint service_visit_command_records_work_order_fk
    foreign key (sandbox_id, work_order_id)
    references app.service_work_orders (sandbox_id, id) on delete cascade,
  constraint service_visit_command_records_visit_fk
    foreign key (sandbox_id, visit_id)
    references app.service_visits (sandbox_id, id)
);

alter table app.service_visits enable row level security;
alter table app.service_visits force row level security;
alter table app.service_visit_command_records enable row level security;
alter table app.service_visit_command_records force row level security;

create policy service_visits_current_sandbox
  on app.service_visits
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create policy service_visit_command_records_current_sandbox
  on app.service_visit_command_records
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create function app.service_visit_json(
  p_sandbox_id uuid,
  p_visit_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'id', visit.id,
    'stateVersion', visit.state_version,
    'status', visit.status,
    'workOrder', jsonb_build_object(
      'id', work_order.id,
      'reference', work_order.reference,
      'stateVersion', work_order.state_version,
      'status', work_order.status,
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
      end
    ),
    'engineer', jsonb_build_object(
      'id', candidate.id,
      'displayName', candidate.display_name
    ),
    'scheduledWindow', jsonb_build_object(
      'startsAt', visit.scheduled_starts_at,
      'endsAt', visit.scheduled_ends_at,
      'timezone', 'Asia/Shanghai'
    ),
    'customerWindow', jsonb_build_object(
      'startsAt', visit.customer_window_starts_at,
      'endsAt', visit.customer_window_ends_at,
      'timezone', 'Asia/Shanghai'
    ),
    'purpose', visit.purpose,
    'customerSymptoms', to_jsonb(request.symptoms),
    'safetyBoundary', case when request.severity = 'safety_hazard'
      then '停用待检，不代表远程断电；到场后先记录物理隔离。'
      else null
    end,
    'arrivedAt', visit.arrived_at,
    'departedAt', visit.departed_at,
    'actualServiceMinutes', case
      when visit.arrived_at is not null and visit.departed_at is not null
        then greatest(0, ceil(extract(epoch from (
          visit.departed_at - visit.arrived_at
        )) / 60)::integer)
      else null
    end,
    'reassignedAt', visit.reassigned_at,
    'canCurrentEngineerOperate', responsibility.ended_at is null
      and visit.status in ('scheduled', 'in_service')
  )
  from app.service_visits visit
  join app.service_work_orders work_order
    on work_order.sandbox_id = visit.sandbox_id
   and work_order.id = visit.work_order_id
  join app.current_work_order_responsibilities responsibility
    on responsibility.sandbox_id = visit.sandbox_id
   and responsibility.id = visit.responsibility_id
  join app.dispatch_engineer_candidates candidate
    on candidate.sandbox_id = visit.sandbox_id
   and candidate.id = visit.candidate_id
  join app.service_requests request
    on request.sandbox_id = work_order.sandbox_id
   and request.id = work_order.request_id
  join app.installation_devices device
    on device.sandbox_id = request.sandbox_id
   and device.id = request.device_id
  join app.crm_customer_sites site
    on site.sandbox_id = request.sandbox_id
   and site.id = request.site_id
  where visit.sandbox_id = p_sandbox_id
    and visit.id = p_visit_id
$$;

create or replace function app.dispatch_work_order_context_json(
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
      'startsAt', coalesce(next_visit.scheduled_starts_at,
        work_order.planned_visit_starts_at),
      'endsAt', coalesce(next_visit.scheduled_ends_at,
        work_order.planned_visit_ends_at),
      'timezone', 'Asia/Shanghai'
    ),
    'nextVisit', case when next_visit.id is null then null else
      jsonb_build_object(
        'id', next_visit.id,
        'status', next_visit.status,
        'startsAt', next_visit.scheduled_starts_at,
        'endsAt', next_visit.scheduled_ends_at,
        'engineer', jsonb_build_object('displayName', next_candidate.display_name)
      )
    end,
    'visitCount', (
      select count(*)::integer
      from app.service_visits visit
      where visit.sandbox_id = work_order.sandbox_id
        and visit.work_order_id = work_order.id
    ),
    'fulfillment', jsonb_build_object(
      'result', request_detail.payload -> 'fulfillmentResult',
      'customerConfirmation', request_detail.payload -> 'customerConfirmation'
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
        'engineer', jsonb_build_object(
          'id', candidate.id,
          'displayName', candidate.display_name
        ),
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
  cross join lateral (
    select app.service_request_detail_json(
      work_order.sandbox_id, work_order.request_id
    ) as payload
  ) request_detail
  left join app.current_work_order_responsibilities responsibility
    on responsibility.sandbox_id = work_order.sandbox_id
   and responsibility.work_order_id = work_order.id
   and responsibility.ended_at is null
  left join app.dispatch_engineer_candidates candidate
    on candidate.sandbox_id = responsibility.sandbox_id
   and candidate.id = responsibility.candidate_id
  left join lateral (
    select visit.*
    from app.service_visits visit
    where visit.sandbox_id = work_order.sandbox_id
      and visit.work_order_id = work_order.id
      and visit.status in ('scheduled', 'in_service')
    order by case when visit.status = 'in_service' then 0 else 1 end,
      visit.scheduled_starts_at, visit.id
    limit 1
  ) next_visit on true
  left join app.dispatch_engineer_candidates next_candidate
    on next_candidate.sandbox_id = next_visit.sandbox_id
   and next_candidate.id = next_visit.candidate_id
  where work_order.sandbox_id = p_sandbox_id
    and work_order.id = p_work_order_id
$$;

create function app.get_engineer_current_service_visit_workspace(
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
  v_current_visit_id uuid;
  v_work_order_id uuid;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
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
      message = 'WEILU_SERVICE_VISIT_ACCESS_FORBIDDEN';
  end if;

  select visit.id, visit.work_order_id
    into v_current_visit_id, v_work_order_id
  from app.service_visits visit
  join app.current_work_order_responsibilities responsibility
    on responsibility.sandbox_id = visit.sandbox_id
   and responsibility.id = visit.responsibility_id
   and responsibility.ended_at is null
  where visit.sandbox_id = p_sandbox_id
    and visit.engineer_identity_key = v_identity.identity_key
    and visit.status in ('scheduled', 'in_service')
  order by case when visit.status = 'in_service' then 0 else 1 end,
    visit.scheduled_starts_at, visit.id
  limit 1;

  return jsonb_build_object(
    'asOf', p_as_of,
    'identity', jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ),
    'currentVisit', case when v_current_visit_id is null then null else
      app.service_visit_json(p_sandbox_id, v_current_visit_id)
    end,
    'existingVisits', case when v_work_order_id is null then '[]'::jsonb else
      coalesce((
        select jsonb_agg(
          app.service_visit_json(visit.sandbox_id, visit.id)
          order by visit.scheduled_starts_at, visit.id
        )
        from app.service_visits visit
        where visit.sandbox_id = p_sandbox_id
          and visit.work_order_id = v_work_order_id
          and visit.id <> v_current_visit_id
      ), '[]'::jsonb)
    end
  );
end
$$;

create function app.schedule_service_visit(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_work_order_id uuid,
  p_expected_version integer,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_customer_window_starts_at timestamptz,
  p_customer_window_ends_at timestamptz,
  p_purpose text,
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
  v_responsibility app.current_work_order_responsibilities%rowtype;
  v_candidate app.dispatch_engineer_candidates%rowtype;
  v_existing app.service_visit_command_records%rowtype;
  v_visit app.service_visits%rowtype;
  v_product_model text;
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
      'WEILU_SERVICE_VISIT_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  if p_ends_at <= p_starts_at
    or p_customer_window_ends_at <= p_customer_window_starts_at
    or p_starts_at < p_customer_window_starts_at
    or p_ends_at > p_customer_window_ends_at
    or (p_starts_at at time zone 'Asia/Shanghai')::date
      <> (p_ends_at at time zone 'Asia/Shanghai')::date
    or (p_customer_window_starts_at at time zone 'Asia/Shanghai')::date
      <> (p_customer_window_ends_at at time zone 'Asia/Shanghai')::date
    or length(btrim(p_purpose)) < 5
    or length(btrim(p_purpose)) > 600 then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_INPUT_INVALID'::text;
    return;
  end if;

  v_payload := jsonb_build_object(
    'workOrderId', p_work_order_id,
    'expectedVersion', p_expected_version,
    'startsAt', p_starts_at,
    'endsAt', p_ends_at,
    'customerWindowStartsAt', p_customer_window_starts_at,
    'customerWindowEndsAt', p_customer_window_ends_at,
    'purpose', btrim(p_purpose)
  );
  perform pg_advisory_xact_lock(hashtextextended(
    p_sandbox_id::text || ':service-visit-command:' || p_idempotency_key::text,
    0
  ));
  select command.* into v_existing
  from app.service_visit_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.identity_key <> v_identity.identity_key
      or v_existing.command_key <> 'schedule'
      or v_existing.payload_snapshot <> v_payload then
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_VISIT_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true,
      v_existing.completed_at, null::text;
    return;
  end if;

  select work_order.* into v_work_order
  from app.service_work_orders work_order
  where work_order.sandbox_id = p_sandbox_id
    and work_order.id = p_work_order_id
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_NOT_FOUND'::text;
    return;
  end if;
  if v_work_order.state_version <> p_expected_version then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_VERSION_MISMATCH'::text;
    return;
  end if;
  if v_work_order.status not in ('scheduled', 'suspended') then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_STATE_INVALID'::text;
    return;
  end if;
  select responsibility.* into v_responsibility
  from app.current_work_order_responsibilities responsibility
  where responsibility.sandbox_id = p_sandbox_id
    and responsibility.work_order_id = p_work_order_id
    and responsibility.ended_at is null
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_STATE_INVALID'::text;
    return;
  end if;
  select candidate.* into v_candidate
  from app.dispatch_engineer_candidates candidate
  where candidate.sandbox_id = p_sandbox_id
    and candidate.id = v_responsibility.candidate_id
  for share;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_SCHEDULE_INVALID'::text;
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(
    p_sandbox_id::text || ':service-visit-engineer:' || v_candidate.id::text,
    0
  ));
  select device.product_model into v_product_model
  from app.service_requests request
  join app.installation_devices device
    on device.sandbox_id = request.sandbox_id
   and device.id = request.device_id
  where request.sandbox_id = p_sandbox_id
    and request.id = v_work_order.request_id;
  if not found
    or not (v_candidate.product_skills @> array[v_product_model])
    or v_candidate.safety_qualification_expires_at < p_ends_at
    or extract(isodow from p_starts_at at time zone 'Asia/Shanghai') not between 1 and 5
    or extract(isodow from p_ends_at at time zone 'Asia/Shanghai') not between 1 and 5
    or (p_starts_at at time zone 'Asia/Shanghai')::time < v_candidate.workday_start
    or (p_ends_at at time zone 'Asia/Shanghai')::time > v_candidate.workday_end
    or exists (
      select 1
      from app.dispatch_engineer_unavailability_exceptions exception
      where exception.sandbox_id = p_sandbox_id
        and exception.candidate_id = v_candidate.id
        and exception.starts_at < p_ends_at
        and exception.ends_at > p_starts_at
    )
    or exists (
      select 1
      from app.dispatch_engineer_visit_conflicts conflict
      where conflict.sandbox_id = p_sandbox_id
        and conflict.candidate_id = v_candidate.id
        and conflict.starts_at < p_ends_at
        and conflict.ends_at > p_starts_at
    )
    or exists (
      select 1
      from app.service_visits visit
      where visit.sandbox_id = p_sandbox_id
        and visit.candidate_id = v_candidate.id
        and visit.status in ('scheduled', 'in_service')
        and visit.scheduled_starts_at < p_ends_at
        and visit.scheduled_ends_at > p_starts_at
    )
    or exists (
      select 1
      from app.current_work_order_responsibilities responsibility
      join app.service_work_orders assigned_work_order
        on assigned_work_order.sandbox_id = responsibility.sandbox_id
       and assigned_work_order.id = responsibility.work_order_id
      where responsibility.sandbox_id = p_sandbox_id
        and responsibility.candidate_id = v_candidate.id
        and responsibility.work_order_id <> p_work_order_id
        and responsibility.ended_at is null
        and assigned_work_order.planned_visit_starts_at < p_ends_at
        and assigned_work_order.planned_visit_ends_at > p_starts_at
    ) then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_SCHEDULE_INVALID'::text;
    return;
  end if;

  insert into app.service_visits (
    sandbox_id, work_order_id, responsibility_id, candidate_id,
    engineer_identity_key, scheduled_starts_at, scheduled_ends_at,
    customer_window_starts_at, customer_window_ends_at, purpose,
    scheduled_by_identity_key, scheduled_by_snapshot, scheduled_at
  ) values (
    p_sandbox_id, p_work_order_id, v_responsibility.id, v_candidate.id,
    v_responsibility.engineer_identity_key, p_starts_at, p_ends_at,
    p_customer_window_starts_at, p_customer_window_ends_at, btrim(p_purpose),
    v_identity.identity_key, jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ), p_now
  ) returning * into v_visit;

  update app.service_work_orders work_order
  set status = 'scheduled',
      planned_visit_starts_at = p_starts_at,
      planned_visit_ends_at = p_ends_at,
      state_version = work_order.state_version + 1
  where work_order.sandbox_id = p_sandbox_id
    and work_order.id = p_work_order_id;

  insert into app.service_request_timeline_events (
    sandbox_id, request_id, event_key, summary, customer_visible,
    actor_key, occurred_at
  ) values (
    p_sandbox_id, v_work_order.request_id, 'service-visit-scheduled',
    '调度已在客户时间窗口内安排服务访问，当前负责工程师将按预约到场。',
    true, v_identity.identity_key, p_now
  );
  v_result := jsonb_build_object(
    'visit', app.service_visit_json(p_sandbox_id, v_visit.id),
    'workOrder', app.dispatch_work_order_context_json(p_sandbox_id, p_work_order_id)
  );
  insert into app.service_request_audit_events (
    sandbox_id, request_id, identity_key, role_snapshot, action_key,
    outcome, after_snapshot, correlation_number, occurred_at
  ) values (
    p_sandbox_id, v_work_order.request_id, v_identity.identity_key,
    v_identity.role_key, 'service-visit-schedule', 'allowed',
    jsonb_build_object(
      'workOrderId', p_work_order_id,
      'visitId', v_visit.id,
      'responsibilityId', v_responsibility.id,
      'startsAt', p_starts_at,
      'endsAt', p_ends_at
    ),
    'DSP-' || upper(substr(replace(p_idempotency_key::text, '-', ''), 1, 12)),
    p_now
  );
  insert into app.service_visit_command_records (
    sandbox_id, idempotency_key, identity_key, command_key, work_order_id,
    visit_id, payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_identity.identity_key, 'schedule',
    p_work_order_id, v_visit.id, v_payload, v_result, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

create table app.service_work_order_transfer_requests (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  work_order_id uuid not null,
  responsibility_id uuid not null,
  state_version integer not null default 1 check (state_version > 0),
  status text not null default 'pending' check (status in ('pending', 'fulfilled')),
  reason text not null check (length(btrim(reason)) between 5 and 600),
  requested_by_identity_key text not null,
  requested_by_snapshot jsonb not null,
  requested_at timestamptz not null,
  resolved_by_identity_key text,
  resolved_at timestamptz,
  primary key (sandbox_id, id),
  constraint service_work_order_transfer_requests_work_order_fk
    foreign key (sandbox_id, work_order_id)
    references app.service_work_orders (sandbox_id, id) on delete cascade,
  constraint service_work_order_transfer_requests_responsibility_fk
    foreign key (sandbox_id, responsibility_id)
    references app.current_work_order_responsibilities (sandbox_id, id),
  constraint service_work_order_transfer_requests_requested_by_fk
    foreign key (sandbox_id, requested_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint service_work_order_transfer_requests_resolved_by_fk
    foreign key (sandbox_id, resolved_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint service_work_order_transfer_requests_lifecycle_shape check (
    (status = 'pending' and resolved_by_identity_key is null and resolved_at is null)
    or (status = 'fulfilled' and resolved_by_identity_key is not null and resolved_at is not null)
  )
);

create unique index service_work_order_transfer_requests_one_pending
  on app.service_work_order_transfer_requests (sandbox_id, responsibility_id)
  where status = 'pending';

alter table app.service_work_order_transfer_requests enable row level security;
alter table app.service_work_order_transfer_requests force row level security;
create policy service_work_order_transfer_requests_current_sandbox
  on app.service_work_order_transfer_requests
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create table app.service_work_order_transfers (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  work_order_id uuid not null,
  previous_responsibility_id uuid not null,
  transfer_request_id uuid,
  authority text not null check (authority in ('dispatch', 'supervisor')),
  reason text not null check (length(btrim(reason)) between 5 and 600),
  started_at_transfer boolean not null,
  safety_scenario boolean not null,
  transferred_by_identity_key text not null,
  transferred_by_snapshot jsonb not null,
  transferred_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_work_order_transfers_work_order_fk
    foreign key (sandbox_id, work_order_id)
    references app.service_work_orders (sandbox_id, id) on delete cascade,
  constraint service_work_order_transfers_previous_responsibility_fk
    foreign key (sandbox_id, previous_responsibility_id)
    references app.current_work_order_responsibilities (sandbox_id, id),
  constraint service_work_order_transfers_request_fk
    foreign key (sandbox_id, transfer_request_id)
    references app.service_work_order_transfer_requests (sandbox_id, id),
  constraint service_work_order_transfers_actor_fk
    foreign key (sandbox_id, transferred_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
);

create index service_work_order_transfers_history_idx
  on app.service_work_order_transfers (
    sandbox_id, work_order_id, transferred_at, id
  );

alter table app.service_work_order_transfers enable row level security;
alter table app.service_work_order_transfers force row level security;
create policy service_work_order_transfers_current_sandbox
  on app.service_work_order_transfers
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create function app.service_work_order_transfer_request_json(
  p_sandbox_id uuid,
  p_transfer_request_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'id', transfer_request.id,
    'stateVersion', transfer_request.state_version,
    'status', transfer_request.status,
    'workOrderId', transfer_request.work_order_id,
    'responsibilityId', transfer_request.responsibility_id,
    'reason', transfer_request.reason,
    'requestedBy', transfer_request.requested_by_snapshot,
    'requestedAt', transfer_request.requested_at,
    'resolvedAt', transfer_request.resolved_at
  )
  from app.service_work_order_transfer_requests transfer_request
  where transfer_request.sandbox_id = p_sandbox_id
    and transfer_request.id = p_transfer_request_id
$$;

create function app.request_service_work_order_transfer(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_work_order_id uuid,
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
  v_work_order app.service_work_orders%rowtype;
  v_responsibility app.current_work_order_responsibilities%rowtype;
  v_existing app.service_visit_command_records%rowtype;
  v_transfer_request app.service_work_order_transfer_requests%rowtype;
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
      'WEILU_SERVICE_VISIT_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  if length(btrim(p_reason)) < 5 or length(btrim(p_reason)) > 600 then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_INPUT_INVALID'::text;
    return;
  end if;
  v_payload := jsonb_build_object(
    'workOrderId', p_work_order_id,
    'expectedVersion', p_expected_version,
    'reason', btrim(p_reason)
  );
  perform pg_advisory_xact_lock(hashtextextended(
    p_sandbox_id::text || ':service-visit-command:' || p_idempotency_key::text,
    0
  ));
  select command.* into v_existing
  from app.service_visit_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.identity_key <> v_identity.identity_key
      or v_existing.command_key <> 'transfer_request'
      or v_existing.payload_snapshot <> v_payload then
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_VISIT_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true,
      v_existing.completed_at, null::text;
    return;
  end if;
  select work_order.* into v_work_order
  from app.service_work_orders work_order
  where work_order.sandbox_id = p_sandbox_id
    and work_order.id = p_work_order_id
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_NOT_FOUND'::text;
    return;
  end if;
  if v_work_order.state_version <> p_expected_version then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_VERSION_MISMATCH'::text;
    return;
  end if;
  if v_work_order.status not in ('scheduled', 'in_service', 'suspended') then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_STATE_INVALID'::text;
    return;
  end if;
  select responsibility.* into v_responsibility
  from app.current_work_order_responsibilities responsibility
  where responsibility.sandbox_id = p_sandbox_id
    and responsibility.work_order_id = p_work_order_id
    and responsibility.ended_at is null
  for update;
  if not found
    or v_responsibility.engineer_identity_key <> v_identity.identity_key then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  if exists (
    select 1
    from app.service_work_order_transfer_requests transfer_request
    where transfer_request.sandbox_id = p_sandbox_id
      and transfer_request.responsibility_id = v_responsibility.id
      and transfer_request.status = 'pending'
  ) then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_STATE_INVALID'::text;
    return;
  end if;

  insert into app.service_work_order_transfer_requests (
    sandbox_id, work_order_id, responsibility_id, reason,
    requested_by_identity_key, requested_by_snapshot, requested_at
  ) values (
    p_sandbox_id, p_work_order_id, v_responsibility.id, btrim(p_reason),
    v_identity.identity_key, jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ), p_now
  ) returning * into v_transfer_request;
  update app.service_work_orders work_order
  set state_version = work_order.state_version + 1
  where work_order.sandbox_id = p_sandbox_id
    and work_order.id = p_work_order_id;
  insert into app.service_request_timeline_events (
    sandbox_id, request_id, event_key, summary, customer_visible,
    actor_key, occurred_at
  ) values (
    p_sandbox_id, v_work_order.request_id, 'service-transfer-requested',
    '当前负责工程师已申请转派，等待符合权限边界的后续处理。',
    false, v_identity.identity_key, p_now
  );
  v_result := jsonb_build_object(
    'transferRequest', app.service_work_order_transfer_request_json(
      p_sandbox_id, v_transfer_request.id
    ),
    'workOrder', app.dispatch_work_order_context_json(p_sandbox_id, p_work_order_id)
  );
  insert into app.service_request_audit_events (
    sandbox_id, request_id, identity_key, role_snapshot, action_key,
    outcome, after_snapshot, correlation_number, occurred_at
  ) values (
    p_sandbox_id, v_work_order.request_id, v_identity.identity_key,
    v_identity.role_key, 'service-transfer-request', 'allowed',
    jsonb_build_object(
      'workOrderId', p_work_order_id,
      'transferRequestId', v_transfer_request.id,
      'responsibilityId', v_responsibility.id,
      'reason', btrim(p_reason)
    ),
    'ENG-' || upper(substr(replace(p_idempotency_key::text, '-', ''), 1, 12)),
    p_now
  );
  insert into app.service_visit_command_records (
    sandbox_id, idempotency_key, identity_key, command_key, work_order_id,
    payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_identity.identity_key,
    'transfer_request', p_work_order_id, v_payload, v_result, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

create function app.service_work_order_transfer_json(
  p_sandbox_id uuid,
  p_transfer_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'id', transfer.id,
    'workOrderId', transfer.work_order_id,
    'responsibilityId', transfer.previous_responsibility_id,
    'authority', transfer.authority,
    'previousEngineer', jsonb_build_object(
      'id', candidate.id,
      'displayName', candidate.display_name
    ),
    'reason', transfer.reason,
    'startedAtTransfer', transfer.started_at_transfer,
    'safetyScenario', transfer.safety_scenario,
    'transferredAt', transfer.transferred_at
  )
  from app.service_work_order_transfers transfer
  join app.current_work_order_responsibilities responsibility
    on responsibility.sandbox_id = transfer.sandbox_id
   and responsibility.id = transfer.previous_responsibility_id
  join app.dispatch_engineer_candidates candidate
    on candidate.sandbox_id = responsibility.sandbox_id
   and candidate.id = responsibility.candidate_id
  where transfer.sandbox_id = p_sandbox_id
    and transfer.id = p_transfer_id
$$;

create function app.transfer_service_work_order(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_work_order_id uuid,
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
  v_work_order app.service_work_orders%rowtype;
  v_request app.service_requests%rowtype;
  v_responsibility app.current_work_order_responsibilities%rowtype;
  v_candidate app.dispatch_engineer_candidates%rowtype;
  v_existing app.service_visit_command_records%rowtype;
  v_transfer_request app.service_work_order_transfer_requests%rowtype;
  v_transfer app.service_work_order_transfers%rowtype;
  v_payload jsonb;
  v_result jsonb;
  v_started_at_transfer boolean;
  v_safety_scenario boolean;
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
  if v_identity.identity_key not in ('dispatch', 'supervisor') then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  if length(btrim(p_reason)) < 5 or length(btrim(p_reason)) > 600 then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_INPUT_INVALID'::text;
    return;
  end if;
  v_payload := jsonb_build_object(
    'workOrderId', p_work_order_id,
    'expectedVersion', p_expected_version,
    'reason', btrim(p_reason)
  );
  perform pg_advisory_xact_lock(hashtextextended(
    p_sandbox_id::text || ':service-visit-command:' || p_idempotency_key::text,
    0
  ));
  select command.* into v_existing
  from app.service_visit_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.identity_key <> v_identity.identity_key
      or v_existing.command_key <> 'transfer'
      or v_existing.payload_snapshot <> v_payload then
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_VISIT_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true,
      v_existing.completed_at, null::text;
    return;
  end if;
  select work_order.* into v_work_order
  from app.service_work_orders work_order
  where work_order.sandbox_id = p_sandbox_id
    and work_order.id = p_work_order_id
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_NOT_FOUND'::text;
    return;
  end if;
  if v_work_order.state_version <> p_expected_version then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_VERSION_MISMATCH'::text;
    return;
  end if;
  if v_work_order.status not in ('scheduled', 'in_service', 'suspended') then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_STATE_INVALID'::text;
    return;
  end if;
  select request.* into v_request
  from app.service_requests request
  where request.sandbox_id = p_sandbox_id
    and request.id = v_work_order.request_id;
  select responsibility.* into v_responsibility
  from app.current_work_order_responsibilities responsibility
  where responsibility.sandbox_id = p_sandbox_id
    and responsibility.work_order_id = p_work_order_id
    and responsibility.ended_at is null
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_STATE_INVALID'::text;
    return;
  end if;
  select candidate.* into v_candidate
  from app.dispatch_engineer_candidates candidate
  where candidate.sandbox_id = p_sandbox_id
    and candidate.id = v_responsibility.candidate_id
  for share;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_NOT_FOUND'::text;
    return;
  end if;
  select exists (
    select 1
    from app.service_visits visit
    where visit.sandbox_id = p_sandbox_id
      and visit.responsibility_id = v_responsibility.id
      and visit.arrived_at is not null
  ) into v_started_at_transfer;
  v_safety_scenario := v_work_order.emergency
    or coalesce(v_request.severity = 'safety_hazard', false);
  if v_identity.identity_key = 'dispatch'
    and (v_started_at_transfer or v_safety_scenario) then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_ACCESS_FORBIDDEN'::text;
    return;
  end if;

  select transfer_request.* into v_transfer_request
  from app.service_work_order_transfer_requests transfer_request
  where transfer_request.sandbox_id = p_sandbox_id
    and transfer_request.responsibility_id = v_responsibility.id
    and transfer_request.status = 'pending'
  for update;
  update app.service_visits visit
  set status = 'reassigned', state_version = visit.state_version + 1,
      reassigned_at = p_now
  where visit.sandbox_id = p_sandbox_id
    and visit.responsibility_id = v_responsibility.id
    and visit.status in ('scheduled', 'in_service');
  update app.current_work_order_responsibilities responsibility
  set ended_at = p_now
  where responsibility.sandbox_id = p_sandbox_id
    and responsibility.id = v_responsibility.id;
  if v_transfer_request.id is not null then
    update app.service_work_order_transfer_requests transfer_request
    set status = 'fulfilled', state_version = transfer_request.state_version + 1,
        resolved_by_identity_key = v_identity.identity_key, resolved_at = p_now
    where transfer_request.sandbox_id = p_sandbox_id
      and transfer_request.id = v_transfer_request.id;
  end if;
  insert into app.service_work_order_transfers (
    sandbox_id, work_order_id, previous_responsibility_id, transfer_request_id,
    authority, reason, started_at_transfer, safety_scenario,
    transferred_by_identity_key, transferred_by_snapshot, transferred_at
  ) values (
    p_sandbox_id, p_work_order_id, v_responsibility.id, v_transfer_request.id,
    v_identity.identity_key, btrim(p_reason), v_started_at_transfer,
    v_safety_scenario, v_identity.identity_key, jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ), p_now
  ) returning * into v_transfer;
  update app.service_work_orders work_order
  set status = 'pending_dispatch', state_version = work_order.state_version + 1
  where work_order.sandbox_id = p_sandbox_id
    and work_order.id = p_work_order_id;
  insert into app.service_request_timeline_events (
    sandbox_id, request_id, event_key, summary, customer_visible,
    actor_key, occurred_at
  ) values (
    p_sandbox_id, v_work_order.request_id, 'service-work-order-transferred',
    '当前现场责任已结束，工单将重新进入合格工程师邀请流程；SLA 继续按原履约周期计算。',
    true, v_identity.identity_key, p_now
  );
  v_result := jsonb_build_object(
    'transfer', app.service_work_order_transfer_json(p_sandbox_id, v_transfer.id),
    'workOrder', app.dispatch_work_order_context_json(p_sandbox_id, p_work_order_id)
  );
  insert into app.service_request_audit_events (
    sandbox_id, request_id, identity_key, role_snapshot, action_key,
    outcome, after_snapshot, correlation_number, occurred_at
  ) values (
    p_sandbox_id, v_work_order.request_id, v_identity.identity_key,
    v_identity.role_key, 'service-work-order-transfer', 'allowed',
    jsonb_build_object(
      'workOrderId', p_work_order_id,
      'transferId', v_transfer.id,
      'previousResponsibilityId', v_responsibility.id,
      'startedAtTransfer', v_started_at_transfer,
      'safetyScenario', v_safety_scenario,
      'reason', btrim(p_reason)
    ),
    'DSP-' || upper(substr(replace(p_idempotency_key::text, '-', ''), 1, 12)),
    p_now
  );
  insert into app.service_visit_command_records (
    sandbox_id, idempotency_key, identity_key, command_key, work_order_id,
    payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_identity.identity_key, 'transfer',
    p_work_order_id, v_payload, v_result, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

create function app.update_service_visit_presence(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_visit_id uuid,
  p_expected_version integer,
  p_action text,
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
  v_visit app.service_visits%rowtype;
  v_work_order app.service_work_orders%rowtype;
  v_responsibility app.current_work_order_responsibilities%rowtype;
  v_existing app.service_visit_command_records%rowtype;
  v_payload jsonb;
  v_result jsonb;
  v_next_visit_exists boolean;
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
      'WEILU_SERVICE_VISIT_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  if p_action not in ('arrive', 'depart') then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_INPUT_INVALID'::text;
    return;
  end if;

  v_payload := jsonb_build_object(
    'visitId', p_visit_id,
    'expectedVersion', p_expected_version,
    'action', p_action
  );
  perform pg_advisory_xact_lock(hashtextextended(
    p_sandbox_id::text || ':service-visit-command:' || p_idempotency_key::text,
    0
  ));
  select command.* into v_existing
  from app.service_visit_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.identity_key <> v_identity.identity_key
      or v_existing.command_key <> p_action
      or v_existing.payload_snapshot <> v_payload then
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_VISIT_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true,
      v_existing.completed_at, null::text;
    return;
  end if;

  select visit.* into v_visit
  from app.service_visits visit
  where visit.sandbox_id = p_sandbox_id
    and visit.id = p_visit_id
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_NOT_FOUND'::text;
    return;
  end if;
  if v_visit.state_version <> p_expected_version then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_VERSION_MISMATCH'::text;
    return;
  end if;
  select responsibility.* into v_responsibility
  from app.current_work_order_responsibilities responsibility
  where responsibility.sandbox_id = p_sandbox_id
    and responsibility.id = v_visit.responsibility_id
  for update;
  if not found
    or v_responsibility.ended_at is not null
    or v_responsibility.engineer_identity_key <> v_identity.identity_key
    or v_visit.engineer_identity_key <> v_identity.identity_key then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  select work_order.* into v_work_order
  from app.service_work_orders work_order
  where work_order.sandbox_id = p_sandbox_id
    and work_order.id = v_visit.work_order_id
  for update;

  if p_action = 'arrive' then
    if v_visit.status <> 'scheduled' then
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_VISIT_STATE_INVALID'::text;
      return;
    end if;
    update app.service_visits visit
    set status = 'in_service', state_version = visit.state_version + 1,
        arrived_at = p_now
    where visit.sandbox_id = p_sandbox_id
      and visit.id = p_visit_id
    returning * into v_visit;
    update app.service_work_orders work_order
    set status = 'in_service', state_version = work_order.state_version + 1
    where work_order.sandbox_id = p_sandbox_id
      and work_order.id = v_work_order.id;
  else
    if v_visit.status <> 'in_service' or v_visit.arrived_at > p_now then
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_VISIT_STATE_INVALID'::text;
      return;
    end if;
    update app.service_visits visit
    set status = 'completed', state_version = visit.state_version + 1,
        departed_at = p_now
    where visit.sandbox_id = p_sandbox_id
      and visit.id = p_visit_id
    returning * into v_visit;
    select exists (
      select 1
      from app.service_visits visit
      where visit.sandbox_id = p_sandbox_id
        and visit.work_order_id = v_work_order.id
        and visit.status = 'scheduled'
    ) into v_next_visit_exists;
    update app.service_work_orders work_order
    set status = case when v_next_visit_exists then 'scheduled' else 'suspended' end,
        state_version = work_order.state_version + 1
    where work_order.sandbox_id = p_sandbox_id
      and work_order.id = v_work_order.id;
  end if;

  insert into app.service_request_timeline_events (
    sandbox_id, request_id, event_key, summary, customer_visible,
    actor_key, occurred_at
  ) values (
    p_sandbox_id, v_work_order.request_id,
    case when p_action = 'arrive' then 'service-visit-arrived'
      else 'service-visit-departed' end,
    case when p_action = 'arrive'
      then '当前负责工程师已记录到场，工单进入服务中。'
      else '当前负责工程师已记录离场，实际服务时间已保留。' end,
    true, v_identity.identity_key, p_now
  );
  v_result := jsonb_build_object(
    'visit', app.service_visit_json(p_sandbox_id, v_visit.id),
    'workOrder', app.dispatch_work_order_context_json(
      p_sandbox_id, v_work_order.id
    )
  );
  insert into app.service_request_audit_events (
    sandbox_id, request_id, identity_key, role_snapshot, action_key,
    outcome, after_snapshot, correlation_number, occurred_at
  ) values (
    p_sandbox_id, v_work_order.request_id, v_identity.identity_key,
    v_identity.role_key,
    case when p_action = 'arrive' then 'service-visit-arrive'
      else 'service-visit-depart' end,
    'allowed', jsonb_build_object(
      'workOrderId', v_work_order.id,
      'visitId', v_visit.id,
      'arrivedAt', v_visit.arrived_at,
      'departedAt', v_visit.departed_at
    ),
    'ENG-' || upper(substr(replace(p_idempotency_key::text, '-', ''), 1, 12)),
    p_now
  );
  insert into app.service_visit_command_records (
    sandbox_id, idempotency_key, identity_key, command_key, work_order_id,
    visit_id, payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_identity.identity_key, p_action,
    v_work_order.id, v_visit.id, v_payload, v_result, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

create function app.record_service_visit_arrival(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_visit_id uuid,
  p_expected_version integer,
  p_now timestamptz
)
returns table (
  result_snapshot jsonb,
  replayed boolean,
  completed_at timestamptz,
  error_code text
)
language sql
security invoker
set search_path = app, pg_temp
as $$
  select * from app.update_service_visit_presence(
    p_sandbox_id, p_session_token_hash, p_identity_revision,
    p_idempotency_key, p_visit_id, p_expected_version, 'arrive', p_now
  )
$$;

create function app.record_service_visit_departure(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_visit_id uuid,
  p_expected_version integer,
  p_now timestamptz
)
returns table (
  result_snapshot jsonb,
  replayed boolean,
  completed_at timestamptz,
  error_code text
)
language sql
security invoker
set search_path = app, pg_temp
as $$
  select * from app.update_service_visit_presence(
    p_sandbox_id, p_session_token_hash, p_identity_revision,
    p_idempotency_key, p_visit_id, p_expected_version, 'depart', p_now
  )
$$;

create function app.list_dispatch_service_work_orders(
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
  if v_identity.identity_key not in ('dispatch', 'supervisor') then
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
    'workOrders', coalesce((
      select jsonb_agg(
        app.dispatch_work_order_context_json(work_order.sandbox_id, work_order.id)
        order by work_order.emergency desc,
          case when work_order.status = 'in_service' then 0 else 1 end,
          work_order.created_at desc, work_order.id
      )
      from app.service_work_orders work_order
      where work_order.sandbox_id = p_sandbox_id
    ), '[]'::jsonb)
  );
end
$$;

create function app.get_dispatch_service_work_order_detail(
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
  v_work_order app.service_work_orders%rowtype;
  v_request_detail jsonb;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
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
  if v_identity.identity_key not in ('dispatch', 'supervisor') then
    raise exception using errcode = 'P0001',
      message = 'WEILU_DISPATCH_INVITATION_ACCESS_FORBIDDEN';
  end if;
  select work_order.* into v_work_order
  from app.service_work_orders work_order
  where work_order.sandbox_id = p_sandbox_id
    and work_order.id = p_work_order_id;
  if not found then
    raise exception using errcode = 'P0001',
      message = 'WEILU_DISPATCH_INVITATION_NOT_FOUND';
  end if;
  v_request_detail := app.service_request_detail_json(
    p_sandbox_id, v_work_order.request_id
  );
  return jsonb_build_object(
    'asOf', p_as_of,
    'identity', jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ),
    'workOrder', app.dispatch_work_order_context_json(
      p_sandbox_id, p_work_order_id
    ),
    'visits', coalesce((
      select jsonb_agg(
        app.service_visit_json(visit.sandbox_id, visit.id)
        order by visit.scheduled_starts_at, visit.id
      )
      from app.service_visits visit
      where visit.sandbox_id = p_sandbox_id
        and visit.work_order_id = p_work_order_id
    ), '[]'::jsonb),
    'invitationHistory', coalesce((
      select jsonb_agg(
        app.dispatch_invitation_json(invitation.sandbox_id, invitation.id, p_as_of)
        order by invitation.invited_at, invitation.id
      )
      from app.dispatch_invitations invitation
      where invitation.sandbox_id = p_sandbox_id
        and invitation.work_order_id = p_work_order_id
    ), '[]'::jsonb),
    'transferHistory', coalesce((
      select jsonb_agg(
        app.service_work_order_transfer_json(transfer.sandbox_id, transfer.id)
        order by transfer.transferred_at, transfer.id
      )
      from app.service_work_order_transfers transfer
      where transfer.sandbox_id = p_sandbox_id
        and transfer.work_order_id = p_work_order_id
    ), '[]'::jsonb),
    'fulfillment', jsonb_build_object(
      'result', v_request_detail -> 'fulfillmentResult',
      'customerConfirmation', v_request_detail -> 'customerConfirmation'
    ),
    'sla', v_request_detail -> 'sla',
    'timeline', coalesce(v_request_detail -> 'timeline', '[]'::jsonb)
  );
end
$$;

revoke all on app.service_visits from public;
revoke all on app.service_visit_command_records from public;
revoke all on app.service_work_order_transfer_requests from public;
revoke all on app.service_work_order_transfers from public;
revoke all on function app.service_visit_json(uuid, uuid) from public;
revoke all on function app.get_engineer_current_service_visit_workspace(uuid, text, timestamptz) from public;
revoke all on function app.service_work_order_transfer_request_json(uuid, uuid) from public;
revoke all on function app.service_work_order_transfer_json(uuid, uuid) from public;
revoke all on function app.request_service_work_order_transfer(
  uuid, text, integer, uuid, uuid, integer, text, timestamptz
) from public;
revoke all on function app.transfer_service_work_order(
  uuid, text, integer, uuid, uuid, integer, text, timestamptz
) from public;
revoke all on function app.schedule_service_visit(
  uuid, text, integer, uuid, uuid, integer, timestamptz, timestamptz,
  timestamptz, timestamptz, text, timestamptz
) from public;
revoke all on function app.update_service_visit_presence(
  uuid, text, integer, uuid, uuid, integer, text, timestamptz
) from public;
revoke all on function app.record_service_visit_arrival(
  uuid, text, integer, uuid, uuid, integer, timestamptz
) from public;
revoke all on function app.record_service_visit_departure(
  uuid, text, integer, uuid, uuid, integer, timestamptz
) from public;
revoke all on function app.list_dispatch_service_work_orders(
  uuid, text, timestamptz
) from public;
revoke all on function app.get_dispatch_service_work_order_detail(
  uuid, text, uuid, timestamptz
) from public;

grant select, insert, update on app.service_visits to weilu_app;
grant select, insert, update on app.service_visit_command_records to weilu_app;
grant select, insert, update on app.service_work_order_transfer_requests to weilu_app;
grant select, insert, update on app.service_work_order_transfers to weilu_app;
grant execute on function app.service_visit_json(uuid, uuid) to weilu_app;
grant execute on function app.get_engineer_current_service_visit_workspace(uuid, text, timestamptz) to weilu_app;
grant execute on function app.service_work_order_transfer_request_json(uuid, uuid) to weilu_app;
grant execute on function app.service_work_order_transfer_json(uuid, uuid) to weilu_app;
grant execute on function app.request_service_work_order_transfer(
  uuid, text, integer, uuid, uuid, integer, text, timestamptz
) to weilu_app;
grant execute on function app.transfer_service_work_order(
  uuid, text, integer, uuid, uuid, integer, text, timestamptz
) to weilu_app;
grant execute on function app.schedule_service_visit(
  uuid, text, integer, uuid, uuid, integer, timestamptz, timestamptz,
  timestamptz, timestamptz, text, timestamptz
) to weilu_app;
grant execute on function app.update_service_visit_presence(
  uuid, text, integer, uuid, uuid, integer, text, timestamptz
) to weilu_app;
grant execute on function app.record_service_visit_arrival(
  uuid, text, integer, uuid, uuid, integer, timestamptz
) to weilu_app;
grant execute on function app.record_service_visit_departure(
  uuid, text, integer, uuid, uuid, integer, timestamptz
) to weilu_app;
grant execute on function app.list_dispatch_service_work_orders(
  uuid, text, timestamptz
) to weilu_app;
grant execute on function app.get_dispatch_service_work_order_detail(
  uuid, text, uuid, timestamptz
) to weilu_app;
