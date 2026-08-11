create table app.service_sla_pauses (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  cycle_id uuid not null,
  request_id uuid not null,
  cycle_number integer not null check (cycle_number > 0),
  state_version integer not null default 1 check (state_version > 0),
  status text not null default 'pending' check (
    status in ('pending', 'approved', 'rejected', 'ended')
  ),
  reason_code text not null check (
    reason_code in (
      'customer_access_unavailable',
      'customer_rescheduled',
      'awaiting_paid_repair_decision',
      'external_power_outage'
    )
  ),
  evidence text not null check (length(btrim(evidence)) between 8 and 1200),
  requested_by_identity_key text not null,
  requested_by_snapshot jsonb not null,
  requested_at timestamptz not null,
  starts_at timestamptz not null,
  reviewed_by_identity_key text,
  reviewed_by_snapshot jsonb,
  reviewed_at timestamptz,
  rejection_reason text,
  ended_by_identity_key text,
  ended_by_snapshot jsonb,
  ended_at timestamptz,
  primary key (sandbox_id, id),
  constraint service_sla_pauses_cycle_fk
    foreign key (sandbox_id, cycle_id)
    references app.service_sla_cycles (sandbox_id, id) on delete cascade,
  constraint service_sla_pauses_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint service_sla_pauses_requester_fk
    foreign key (sandbox_id, requested_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint service_sla_pauses_reviewer_fk
    foreign key (sandbox_id, reviewed_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint service_sla_pauses_ended_by_fk
    foreign key (sandbox_id, ended_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint service_sla_pauses_review_shape check (
    (status = 'pending'
      and reviewed_by_identity_key is null
      and reviewed_by_snapshot is null
      and reviewed_at is null
      and rejection_reason is null
      and ended_by_identity_key is null
      and ended_by_snapshot is null
      and ended_at is null)
    or
    (status = 'approved'
      and reviewed_by_identity_key is not null
      and reviewed_by_snapshot is not null
      and reviewed_at is not null
      and rejection_reason is null
      and ended_by_identity_key is null
      and ended_by_snapshot is null
      and ended_at is null)
    or
    (status = 'rejected'
      and reviewed_by_identity_key is not null
      and reviewed_by_snapshot is not null
      and reviewed_at is not null
      and length(btrim(rejection_reason)) between 5 and 600
      and ended_by_identity_key is null
      and ended_by_snapshot is null
      and ended_at is null)
    or
    (status = 'ended'
      and reviewed_by_identity_key is not null
      and reviewed_by_snapshot is not null
      and reviewed_at is not null
      and rejection_reason is null
      and ended_by_identity_key is not null
      and ended_by_snapshot is not null
      and ended_at is not null
      and ended_at >= starts_at)
  )
);

create unique index service_sla_pauses_one_pending_or_active
  on app.service_sla_pauses (sandbox_id, cycle_id)
  where status in ('pending', 'approved');

create table app.service_sla_events (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  cycle_id uuid not null,
  request_id uuid not null,
  clock_kind text not null check (clock_kind in ('response', 'restoration')),
  event_kind text not null check (event_kind in ('warning', 'breach')),
  threshold_percent integer not null check (threshold_percent in (75, 100)),
  occurred_at timestamptz not null,
  detected_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_sla_events_fact_unique
    unique (sandbox_id, cycle_id, clock_kind, event_kind),
  constraint service_sla_events_cycle_fk
    foreign key (sandbox_id, cycle_id)
    references app.service_sla_cycles (sandbox_id, id) on delete cascade,
  constraint service_sla_events_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint service_sla_events_threshold_shape check (
    (event_kind = 'warning' and threshold_percent = 75)
    or (event_kind = 'breach' and threshold_percent = 100)
  )
);

create table app.service_sla_command_records (
  sandbox_id uuid not null,
  idempotency_key uuid not null,
  identity_key text not null,
  command_key text not null check (
    command_key in ('propose-pause', 'approve-pause', 'reject-pause', 'end-pause')
  ),
  pause_id uuid not null,
  payload_snapshot jsonb not null,
  result_snapshot jsonb not null,
  completed_at timestamptz not null,
  primary key (sandbox_id, idempotency_key),
  constraint service_sla_commands_identity_fk
    foreign key (sandbox_id, identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint service_sla_commands_pause_fk
    foreign key (sandbox_id, pause_id)
    references app.service_sla_pauses (sandbox_id, id) on delete cascade
);

alter table app.service_sla_pauses enable row level security;
alter table app.service_sla_pauses force row level security;
alter table app.service_sla_events enable row level security;
alter table app.service_sla_events force row level security;
alter table app.service_sla_command_records enable row level security;
alter table app.service_sla_command_records force row level security;

create policy service_sla_pauses_current_sandbox on app.service_sla_pauses
  using (
    sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  )
  with check (
    sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  );
create policy service_sla_events_current_sandbox on app.service_sla_events
  using (
    sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  )
  with check (
    sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  );
create policy service_sla_commands_current_sandbox
  on app.service_sla_command_records
  using (
    sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  )
  with check (
    sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  );

revoke all on app.service_sla_pauses from public;
revoke all on app.service_sla_events from public;
revoke all on app.service_sla_command_records from public;
grant select, insert, update on app.service_sla_pauses to weilu_app;
grant select on app.service_sla_events to weilu_app;
grant select, insert on app.service_sla_command_records to weilu_app;

create function app.reject_service_sla_event_mutation()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  raise exception using errcode = 'P0001',
    message = 'WEILU_SLA_EVENT_IMMUTABLE';
end
$$;

create trigger service_sla_events_are_immutable
before update or delete on app.service_sla_events
for each row execute function app.reject_service_sla_event_mutation();

create function app.apply_pause_aware_remote_restoration_result()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_due_at timestamptz;
begin
  if old.restoration_result is null
    and new.restoration_stopped_at is not null
    and new.restoration_result in ('met', 'breached')
    and exists (
      select 1
      from app.service_request_remote_confirmations confirmation
      where confirmation.sandbox_id = new.sandbox_id
        and confirmation.request_id = new.request_id
        and confirmation.confirmed_at = new.restoration_stopped_at
    ) then
    if exists (
      select 1 from app.service_sla_events event
      where event.sandbox_id = new.sandbox_id
        and event.cycle_id = new.id
        and event.clock_kind = 'restoration'
        and event.event_kind = 'breach'
    ) then
      new.restoration_result := 'breached';
    else
      v_due_at := app.service_sla_threshold_at(
        old.id, 'restoration', old.restoration_target_minutes,
        new.restoration_stopped_at
      );
      new.restoration_result := case
        when new.restoration_stopped_at < v_due_at then 'met'
        else 'breached'
      end;
    end if;
  end if;
  return new;
end
$$;

create trigger service_sla_remote_restoration_uses_approved_pauses
before update of restoration_stopped_at, restoration_result
on app.service_sla_cycles
for each row execute function app.apply_pause_aware_remote_restoration_result();

create function app.service_calendar_minutes_between(
  p_started_at timestamptz,
  p_ended_at timestamptz,
  p_calendar_version text
)
returns numeric
language plpgsql
immutable
set search_path = app, pg_temp
as $$
declare
  v_cursor timestamp := p_started_at at time zone 'Asia/Shanghai';
  v_end timestamp := p_ended_at at time zone 'Asia/Shanghai';
  v_day_start timestamp;
  v_open timestamp;
  v_close timestamp;
  v_interval_start timestamp;
  v_interval_end timestamp;
  v_elapsed numeric := 0;
  v_day integer;
begin
  if p_ended_at < p_started_at then
    raise exception using errcode = '22023',
      message = 'SLA 结束时间不能早于开始时间';
  end if;
  if p_calendar_version not in (
    'standard-v1', 'priority-v1', 'safety-24x7-v1'
  ) then
    raise exception using errcode = '22023', message = '未知服务日历版本';
  end if;
  if p_calendar_version = 'safety-24x7-v1' then
    return extract(epoch from (p_ended_at - p_started_at)) / 60;
  end if;

  v_day_start := date_trunc('day', v_cursor);
  while v_day_start < v_end loop
    v_day := extract(dow from v_day_start)::integer;
    if p_calendar_version = 'standard-v1' then
      v_open := v_day_start + interval '9 hours';
      v_close := v_day_start + interval '18 hours';
    else
      v_open := v_day_start + interval '8 hours';
      v_close := v_day_start + interval '22 hours';
    end if;
    if (p_calendar_version = 'standard-v1' and v_day <> 0)
      or p_calendar_version = 'priority-v1' then
      v_interval_start := greatest(v_cursor, v_open);
      v_interval_end := least(v_end, v_close);
      if v_interval_end > v_interval_start then
        v_elapsed := v_elapsed
          + extract(epoch from (v_interval_end - v_interval_start)) / 60;
      end if;
    end if;
    v_day_start := v_day_start + interval '1 day';
  end loop;
  return v_elapsed;
end
$$;

create function app.service_sla_pause_json(p_pause app.service_sla_pauses)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'id', p_pause.id,
    'requestId', p_pause.request_id,
    'cycleNumber', p_pause.cycle_number,
    'stateVersion', p_pause.state_version,
    'status', p_pause.status,
    'reasonCode', p_pause.reason_code,
    'evidence', p_pause.evidence,
    'requestedBy', p_pause.requested_by_snapshot,
    'requestedAt', p_pause.requested_at,
    'startsAt', p_pause.starts_at,
    'reviewedBy', p_pause.reviewed_by_snapshot,
    'reviewedAt', p_pause.reviewed_at,
    'rejectionReason', p_pause.rejection_reason,
    'endedBy', p_pause.ended_by_snapshot,
    'endedAt', p_pause.ended_at
  )
$$;

create function app.service_sla_threshold_at(
  p_cycle_id uuid,
  p_clock_kind text,
  p_target_minutes numeric,
  p_as_of timestamptz
)
returns timestamptz
language plpgsql
stable
security invoker
set search_path = app, pg_temp
as $$
declare
  v_cycle app.service_sla_cycles%rowtype;
  v_candidate timestamptz;
  v_next_candidate timestamptz;
  v_paused_minutes numeric := 0;
  v_iteration integer := 0;
begin
  select cycle.* into strict v_cycle
  from app.service_sla_cycles cycle
  where cycle.id = p_cycle_id;
  v_candidate := app.add_service_calendar_minutes(
    v_cycle.started_at,
    p_target_minutes,
    v_cycle.applied_calendar_version
  );
  if p_clock_kind = 'response' then
    return v_candidate;
  end if;
  if p_clock_kind <> 'restoration' then
    raise exception using errcode = '22023', message = '未知 SLA 时钟';
  end if;

  loop
    select coalesce(sum(app.service_calendar_minutes_between(
      greatest(pause.starts_at, v_cycle.started_at),
      least(coalesce(pause.ended_at, p_as_of), v_candidate, p_as_of),
      v_cycle.applied_calendar_version
    )), 0)
    into v_paused_minutes
    from app.service_sla_pauses pause
    where pause.cycle_id = v_cycle.id
      and pause.status in ('approved', 'ended')
      and pause.starts_at < least(v_candidate, p_as_of)
      and coalesce(pause.ended_at, p_as_of) > v_cycle.started_at;
    v_next_candidate := app.add_service_calendar_minutes(
      v_cycle.started_at,
      p_target_minutes + v_paused_minutes,
      v_cycle.applied_calendar_version
    );
    v_iteration := v_iteration + 1;
    exit when v_next_candidate = v_candidate or v_iteration >= 32;
    v_candidate := v_next_candidate;
  end loop;
  return v_next_candidate;
end
$$;

create function app.service_sla_elapsed_minutes(
  p_cycle_id uuid,
  p_clock_kind text,
  p_as_of timestamptz
)
returns numeric
language plpgsql
stable
security invoker
set search_path = app, pg_temp
as $$
declare
  v_cycle app.service_sla_cycles%rowtype;
  v_started_at timestamptz;
  v_stopped_at timestamptz;
  v_effective_end timestamptz;
  v_raw_elapsed numeric;
  v_paused_minutes numeric := 0;
begin
  select cycle.* into strict v_cycle
  from app.service_sla_cycles cycle
  where cycle.id = p_cycle_id;
  if p_clock_kind = 'response' then
    v_started_at := v_cycle.response_started_at;
    v_stopped_at := v_cycle.response_stopped_at;
  elsif p_clock_kind = 'restoration' then
    v_started_at := v_cycle.restoration_started_at;
    v_stopped_at := v_cycle.restoration_stopped_at;
  else
    raise exception using errcode = '22023', message = '未知 SLA 时钟';
  end if;
  if v_started_at is null then
    return null;
  end if;
  v_effective_end := least(p_as_of, coalesce(v_stopped_at, p_as_of));
  v_raw_elapsed := app.service_calendar_minutes_between(
    v_started_at, v_effective_end, v_cycle.applied_calendar_version
  );
  if p_clock_kind = 'restoration' then
    select coalesce(sum(app.service_calendar_minutes_between(
      greatest(pause.starts_at, v_started_at),
      least(coalesce(pause.ended_at, v_effective_end), v_effective_end),
      v_cycle.applied_calendar_version
    )), 0)
    into v_paused_minutes
    from app.service_sla_pauses pause
    where pause.cycle_id = v_cycle.id
      and pause.status in ('approved', 'ended')
      and pause.starts_at < v_effective_end
      and coalesce(pause.ended_at, v_effective_end) > v_started_at;
  end if;
  return greatest(0, v_raw_elapsed - v_paused_minutes);
end
$$;

create function app.service_sla_clock_json(
  p_cycle_id uuid,
  p_clock_kind text,
  p_as_of timestamptz
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = app, pg_temp
as $$
declare
  v_cycle app.service_sla_cycles%rowtype;
  v_started_at timestamptz;
  v_stopped_at timestamptz;
  v_effective_end timestamptz;
  v_target_minutes integer;
  v_result text;
  v_raw_elapsed numeric;
  v_paused_minutes numeric := 0;
  v_elapsed_minutes numeric;
  v_remaining_minutes numeric;
  v_due_at timestamptz;
  v_warning jsonb;
  v_breach jsonb;
  v_active_pause jsonb;
  v_status text;
begin
  select cycle.* into strict v_cycle
  from app.service_sla_cycles cycle
  where cycle.id = p_cycle_id;
  if p_clock_kind = 'response' then
    v_started_at := v_cycle.response_started_at;
    v_stopped_at := v_cycle.response_stopped_at;
    v_target_minutes := v_cycle.response_target_minutes;
    v_result := v_cycle.response_result;
  elsif p_clock_kind = 'restoration' then
    v_started_at := v_cycle.restoration_started_at;
    v_stopped_at := v_cycle.restoration_stopped_at;
    v_target_minutes := v_cycle.restoration_target_minutes;
    v_result := v_cycle.restoration_result;
  else
    raise exception using errcode = '22023', message = '未知 SLA 时钟';
  end if;
  if v_started_at is null or v_target_minutes is null then
    return null;
  end if;
  v_effective_end := least(p_as_of, coalesce(v_stopped_at, p_as_of));
  v_raw_elapsed := app.service_calendar_minutes_between(
    v_started_at, v_effective_end, v_cycle.applied_calendar_version
  );
  if p_clock_kind = 'restoration' then
    select coalesce(sum(app.service_calendar_minutes_between(
      greatest(pause.starts_at, v_started_at),
      least(coalesce(pause.ended_at, v_effective_end), v_effective_end),
      v_cycle.applied_calendar_version
    )), 0)
    into v_paused_minutes
    from app.service_sla_pauses pause
    where pause.cycle_id = v_cycle.id
      and pause.status in ('approved', 'ended')
      and pause.starts_at < v_effective_end
      and coalesce(pause.ended_at, v_effective_end) > v_started_at;
    select app.service_sla_pause_json(pause)
    into v_active_pause
    from app.service_sla_pauses pause
    where pause.cycle_id = v_cycle.id
      and pause.status = 'approved'
      and pause.starts_at <= p_as_of
    order by pause.starts_at desc
    limit 1;
  end if;
  v_elapsed_minutes := greatest(0, v_raw_elapsed - v_paused_minutes);
  v_remaining_minutes := greatest(0, v_target_minutes - v_elapsed_minutes);
  v_due_at := app.service_sla_threshold_at(
    v_cycle.id, p_clock_kind, v_target_minutes, p_as_of
  );
  select jsonb_build_object(
    'id', event.id,
    'kind', event.event_kind,
    'thresholdPercent', event.threshold_percent,
    'occurredAt', event.occurred_at,
    'detectedAt', event.detected_at,
    'immutable', true
  ) into v_warning
  from app.service_sla_events event
  where event.cycle_id = v_cycle.id
    and event.clock_kind = p_clock_kind
    and event.event_kind = 'warning';
  select jsonb_build_object(
    'id', event.id,
    'kind', event.event_kind,
    'thresholdPercent', event.threshold_percent,
    'occurredAt', event.occurred_at,
    'detectedAt', event.detected_at,
    'immutable', true
  ) into v_breach
  from app.service_sla_events event
  where event.cycle_id = v_cycle.id
    and event.clock_kind = p_clock_kind
    and event.event_kind = 'breach';

  v_status := case
    when v_breach is not null then 'breached'
    when v_result = 'cancelled' then 'cancelled'
    when v_result = 'met' then 'met'
    when v_result = 'breached' then 'breached'
    when v_active_pause is not null then 'paused'
    when v_elapsed_minutes >= v_target_minutes then 'breached'
    when v_elapsed_minutes >= v_target_minutes * 0.75 then 'warning'
    else 'on_track'
  end;
  return jsonb_build_object(
    'kind', p_clock_kind,
    'targetMinutes', v_target_minutes,
    'startedAt', v_started_at,
    'calendarVersion', v_cycle.applied_calendar_version,
    'elapsedMinutes', floor(v_elapsed_minutes),
    'remainingMinutes', ceil(v_remaining_minutes),
    'pausedMinutes', floor(v_paused_minutes),
    'dueAt', v_due_at,
    'status', v_status,
    'warning', v_warning,
    'breach', v_breach,
    'result', v_result,
    'stoppedAt', v_stopped_at,
    'activePause', v_active_pause
  );
end
$$;

create function app.service_request_sla_json(
  p_sandbox_id uuid,
  p_request_id uuid,
  p_as_of timestamptz
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'cycleNumber', cycle.cycle_number,
    'responseTargetMinutes', cycle.response_target_minutes,
    'restorationTargetMinutes', cycle.restoration_target_minutes,
    'appliedCalendarVersion', cycle.applied_calendar_version,
    'startedAt', cycle.started_at,
    'responseStartedAt', cycle.response_started_at,
    'restorationStartedAt', cycle.restoration_started_at,
    'responseDueAt', cycle.response_due_at,
    'restorationDueAt', cycle.restoration_due_at,
    'responseStoppedAt', cycle.response_stopped_at,
    'restorationStoppedAt', cycle.restoration_stopped_at,
    'responseResult', cycle.response_result,
    'restorationResult', cycle.restoration_result,
    'response', app.service_sla_clock_json(cycle.id, 'response', p_as_of),
    'restoration', app.service_sla_clock_json(
      cycle.id, 'restoration', p_as_of
    ),
    'pauses', coalesce((
      select jsonb_agg(app.service_sla_pause_json(pause)
        order by pause.starts_at, pause.id)
      from app.service_sla_pauses pause
      where pause.cycle_id = cycle.id
    ), '[]'::jsonb)
  )
  from app.service_sla_cycles cycle
  where cycle.sandbox_id = p_sandbox_id
    and cycle.request_id = p_request_id
  order by cycle.cycle_number desc
  limit 1
$$;

create function app.get_customer_service_request_detail(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_request_id uuid,
  p_as_of timestamptz
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = app, pg_temp
as $$
declare
  v_result jsonb;
begin
  v_result := app.get_customer_service_request_detail(
    p_sandbox_id, p_session_token_hash, p_request_id
  );
  if v_result is null then return null; end if;
  return jsonb_set(
    v_result,
    '{sla}',
    app.service_request_sla_json(p_sandbox_id, p_request_id, p_as_of)
  );
end
$$;

alter function app.get_dispatch_service_request_detail(
  uuid, text, uuid, timestamptz
) rename to get_dispatch_service_request_detail_v3;

create function app.get_dispatch_service_request_detail(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_request_id uuid,
  p_as_of timestamptz
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = app, pg_temp
as $$
declare
  v_result jsonb;
begin
  v_result := app.get_dispatch_service_request_detail_v3(
    p_sandbox_id, p_session_token_hash, p_request_id, p_as_of
  );
  if v_result is null then return null; end if;
  return jsonb_set(
    v_result,
    '{sla}',
    app.service_request_sla_json(p_sandbox_id, p_request_id, p_as_of)
  );
end
$$;

create function app.list_sla_supervision(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_as_of timestamptz
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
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
    and session.expires_at > p_as_of;
  if not found then
    raise exception using errcode = 'P0001', message = 'WEILU_SANDBOX_NOT_FOUND';
  end if;
  if v_identity.identity_key <> 'supervisor' then
    raise exception using errcode = 'P0001',
      message = 'WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN';
  end if;

  with latest_cycles as (
    select distinct on (cycle.request_id) cycle.*
    from app.service_sla_cycles cycle
    where cycle.sandbox_id = p_sandbox_id
    order by cycle.request_id, cycle.cycle_number desc
  ), current_cycles as (
    select cycle.*
    from latest_cycles cycle
    join app.service_requests request
      on request.sandbox_id = cycle.sandbox_id
     and request.id = cycle.request_id
    where request.status in (
      'submitted', 'triage', 'in_progress', 'waiting_acceptance',
      'cancellation_pending'
    )
  ), items as (
    select
      request.id,
      request.accepted_at,
      request.severity,
      coalesce(risk.has_breach, false) as has_breach,
      coalesce(risk.has_warning, false) as has_warning,
      coalesce(risk.has_pending_pause, false) as has_pending_pause,
      coalesce(risk.has_active_pause, false) as has_active_pause,
      least(
        (sla.payload #>> '{response,dueAt}')::timestamptz,
        coalesce(
          (sla.payload #>> '{restoration,dueAt}')::timestamptz,
          'infinity'::timestamptz
        )
      ) as next_due_at,
      jsonb_build_object(
        'request', jsonb_build_object(
          'id', request.id,
          'reference', request.reference,
          'status', request.status,
          'severity', request.severity,
          'priority', request.priority,
          'acceptedAt', request.accepted_at
        ),
        'customer', jsonb_build_object(
          'key', customer.customer_key,
          'displayName', customer.display_name
        ),
        'site', jsonb_build_object(
          'id', site.id,
          'name', site.name
        ),
        'device', jsonb_build_object(
          'id', device.id,
          'serialNumber', device.serial_number,
          'location', device.location,
          'status', device.status
        ),
        'currentResponsibility', case
          when work_order.id is not null then '调度 / 现场工单'
          else '调度 / 服务请求'
        end,
        'sla', sla.payload
      ) as payload
    from app.service_requests request
    join current_cycles cycle on cycle.request_id = request.id
    join app.demo_customers customer
      on customer.sandbox_id = request.sandbox_id
     and customer.customer_key = request.customer_key
    join app.crm_customer_sites site
      on site.sandbox_id = request.sandbox_id
     and site.id = request.site_id
    join app.installation_devices device
      on device.sandbox_id = request.sandbox_id
     and device.id = request.device_id
    left join app.service_work_orders work_order
      on work_order.sandbox_id = request.sandbox_id
     and work_order.request_id = request.id
    cross join lateral (
      select app.service_request_sla_json(
        request.sandbox_id, request.id, p_as_of
      ) as payload
    ) sla
    cross join lateral (
      select
        exists (
          select 1 from app.service_sla_events event
          where event.sandbox_id = request.sandbox_id
            and event.cycle_id = cycle.id
            and event.event_kind = 'breach'
        ) as has_breach,
        exists (
          select 1 from app.service_sla_events event
          where event.sandbox_id = request.sandbox_id
            and event.cycle_id = cycle.id
            and event.event_kind = 'warning'
        ) as has_warning,
        exists (
          select 1 from app.service_sla_pauses pause
          where pause.sandbox_id = request.sandbox_id
            and pause.cycle_id = cycle.id
            and pause.status = 'pending'
        ) as has_pending_pause,
        exists (
          select 1 from app.service_sla_pauses pause
          where pause.sandbox_id = request.sandbox_id
            and pause.cycle_id = cycle.id
            and pause.status = 'approved'
        ) as has_active_pause
    ) risk
    where request.sandbox_id = p_sandbox_id
  )
  select jsonb_build_object(
    'asOf', p_as_of,
    'identity', jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ),
    'counts', jsonb_build_object(
      'pendingApprovals', (
        select count(*)
        from app.service_sla_pauses pause
        join current_cycles cycle on cycle.id = pause.cycle_id
        where pause.sandbox_id = p_sandbox_id and pause.status = 'pending'
      ),
      'activePauses', (
        select count(*)
        from app.service_sla_pauses pause
        join current_cycles cycle on cycle.id = pause.cycle_id
        where pause.sandbox_id = p_sandbox_id and pause.status = 'approved'
      ),
      'warnings', (
        select count(*)
        from app.service_sla_events event
        join current_cycles cycle on cycle.id = event.cycle_id
        where event.sandbox_id = p_sandbox_id and event.event_kind = 'warning'
      ),
      'breaches', (
        select count(*)
        from app.service_sla_events event
        join current_cycles cycle on cycle.id = event.cycle_id
        where event.sandbox_id = p_sandbox_id and event.event_kind = 'breach'
      )
    ),
    'items', coalesce((
      select jsonb_agg(item.payload order by
        case
          when item.has_breach then 0
          when item.has_warning then 1
          when item.has_pending_pause then 2
          when item.has_active_pause then 3
          else 4
        end,
        case item.severity when 'safety_hazard' then 0 else 1 end,
        item.next_due_at,
        item.accepted_at, item.id)
      from items item
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end
$$;

create function app.propose_service_sla_pause(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_request_id uuid,
  p_expected_cycle_number integer,
  p_reason_code text,
  p_evidence text,
  p_starts_at timestamptz,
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
  v_cycle app.service_sla_cycles%rowtype;
  v_pause app.service_sla_pauses%rowtype;
  v_existing app.service_sla_command_records%rowtype;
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
      'WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  v_payload := jsonb_build_object(
    'requestId', p_request_id,
    'expectedCycleNumber', p_expected_cycle_number,
    'reasonCode', p_reason_code,
    'evidence', btrim(p_evidence),
    'startsAt', p_starts_at
  );
  perform pg_advisory_xact_lock(hashtextextended(
    p_sandbox_id::text || ':sla-command:' || p_idempotency_key::text, 0
  ));
  select command.* into v_existing
  from app.service_sla_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.identity_key <> v_identity.identity_key
      or v_existing.command_key <> 'propose-pause'
      or v_existing.payload_snapshot <> v_payload then
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_REQUEST_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true,
      v_existing.completed_at, null::text;
    return;
  end if;
  if p_reason_code not in (
      'customer_access_unavailable',
      'customer_rescheduled',
      'awaiting_paid_repair_decision',
      'external_power_outage'
    )
    or length(btrim(p_evidence)) < 8
    or length(btrim(p_evidence)) > 1200
    or p_starts_at > p_now then
    return query select null::jsonb, false, p_now,
      'WEILU_SLA_PAUSE_INPUT_INVALID'::text;
    return;
  end if;
  select cycle.* into v_cycle
  from app.service_sla_cycles cycle
  where cycle.sandbox_id = p_sandbox_id
    and cycle.request_id = p_request_id
  order by cycle.cycle_number desc
  limit 1
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_NOT_FOUND'::text;
    return;
  end if;
  if v_cycle.cycle_number <> p_expected_cycle_number then
    return query select null::jsonb, false, p_now,
      'WEILU_SLA_CYCLE_CHANGED'::text;
    return;
  end if;
  if v_cycle.restoration_target_minutes is null
    or v_cycle.restoration_stopped_at is not null
    or p_starts_at < v_cycle.restoration_started_at
    or exists (
      select 1 from app.service_sla_events event
      where event.cycle_id = v_cycle.id
        and event.clock_kind = 'restoration'
        and event.event_kind = 'breach'
    )
    or exists (
      select 1 from app.service_sla_pauses pause
      where pause.cycle_id = v_cycle.id
        and pause.status in ('pending', 'approved')
    )
    or exists (
      select 1 from app.service_sla_pauses pause
      where pause.cycle_id = v_cycle.id
        and pause.status = 'ended'
        and p_starts_at < pause.ended_at
    ) then
    return query select null::jsonb, false, p_now,
      'WEILU_SLA_PAUSE_STATE_INVALID'::text;
    return;
  end if;

  insert into app.service_sla_pauses (
    sandbox_id, cycle_id, request_id, cycle_number, reason_code, evidence,
    requested_by_identity_key, requested_by_snapshot, requested_at, starts_at
  ) values (
    p_sandbox_id, v_cycle.id, p_request_id, v_cycle.cycle_number,
    p_reason_code, btrim(p_evidence), v_identity.identity_key,
    jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ), p_now, p_starts_at
  ) returning * into v_pause;
  insert into app.service_request_timeline_events (
    sandbox_id, request_id, event_key, summary, customer_visible,
    actor_key, occurred_at
  ) values (
    p_sandbox_id, p_request_id, 'sla-pause-requested',
    '调度已提交有据恢复 SLA 暂停申请；主管批准前时钟继续。',
    true, v_identity.identity_key, p_now
  );
  insert into app.service_request_audit_events (
    sandbox_id, request_id, identity_key, role_snapshot, action_key,
    outcome, after_snapshot, correlation_number, occurred_at
  ) values (
    p_sandbox_id, p_request_id, v_identity.identity_key, v_identity.role_key,
    'sla-pause-request', 'allowed', jsonb_build_object(
      'pauseId', v_pause.id,
      'cycleNumber', v_pause.cycle_number,
      'reasonCode', v_pause.reason_code,
      'startsAt', v_pause.starts_at,
      'status', v_pause.status
    ),
    'SLA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
    p_now
  );
  v_result := jsonb_build_object('pause', app.service_sla_pause_json(v_pause));
  insert into app.service_sla_command_records (
    sandbox_id, idempotency_key, identity_key, command_key, pause_id,
    payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_identity.identity_key,
    'propose-pause', v_pause.id, v_payload, v_result, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

create function app.decide_service_sla_pause(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_pause_id uuid,
  p_expected_version integer,
  p_decision text,
  p_rejection_reason text,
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
  v_pause app.service_sla_pauses%rowtype;
  v_cycle app.service_sla_cycles%rowtype;
  v_existing app.service_sla_command_records%rowtype;
  v_payload jsonb;
  v_result jsonb;
  v_command_key text;
  v_restoration_elapsed numeric;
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
  if v_identity.identity_key <> 'supervisor' then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  if p_decision not in ('approve', 'reject')
    or (p_decision = 'approve' and nullif(btrim(p_rejection_reason), '') is not null)
    or (p_decision = 'reject' and (
      p_rejection_reason is null
      or length(btrim(p_rejection_reason)) < 5
      or length(btrim(p_rejection_reason)) > 600
    )) then
    return query select null::jsonb, false, p_now,
      'WEILU_SLA_PAUSE_INPUT_INVALID'::text;
    return;
  end if;
  v_command_key := case when p_decision = 'approve'
    then 'approve-pause' else 'reject-pause' end;
  v_payload := jsonb_build_object(
    'pauseId', p_pause_id,
    'expectedVersion', p_expected_version,
    'decision', p_decision,
    'rejectionReason', nullif(btrim(p_rejection_reason), '')
  );
  perform pg_advisory_xact_lock(hashtextextended(
    p_sandbox_id::text || ':sla-command:' || p_idempotency_key::text, 0
  ));
  select command.* into v_existing
  from app.service_sla_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.identity_key <> v_identity.identity_key
      or v_existing.command_key <> v_command_key
      or v_existing.payload_snapshot <> v_payload then
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_REQUEST_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true,
      v_existing.completed_at, null::text;
    return;
  end if;
  select pause.* into v_pause
  from app.service_sla_pauses pause
  where pause.sandbox_id = p_sandbox_id and pause.id = p_pause_id
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_SLA_PAUSE_NOT_FOUND'::text;
    return;
  end if;
  select cycle.* into strict v_cycle
  from app.service_sla_cycles cycle
  where cycle.sandbox_id = p_sandbox_id
    and cycle.id = v_pause.cycle_id
  for update;
  if v_pause.status <> 'pending'
    or v_pause.state_version <> p_expected_version
    or (
      p_decision = 'approve'
      and exists (
        select 1 from app.service_sla_events event
        where event.sandbox_id = p_sandbox_id
          and event.cycle_id = v_pause.cycle_id
          and event.clock_kind = 'restoration'
          and event.event_kind = 'breach'
      )
    ) then
    return query select null::jsonb, false, p_now,
      'WEILU_SLA_PAUSE_STATE_INVALID'::text;
    return;
  end if;
  if p_decision = 'approve' then
    select greatest(
      app.service_calendar_minutes_between(
        v_cycle.restoration_started_at,
        p_now,
        v_cycle.applied_calendar_version
      ) - coalesce(sum(app.service_calendar_minutes_between(
        greatest(pause.starts_at, v_cycle.restoration_started_at),
        least(coalesce(pause.ended_at, p_now), p_now),
        v_cycle.applied_calendar_version
      )) filter (where
        pause.status in ('approved', 'ended')
        and pause.starts_at < p_now
      ), 0),
      0
    ) into v_restoration_elapsed
    from app.service_sla_pauses pause
    where pause.sandbox_id = p_sandbox_id
      and pause.cycle_id = v_cycle.id;
    if v_restoration_elapsed >= v_cycle.restoration_target_minutes then
      return query select null::jsonb, false, p_now,
        'WEILU_SLA_PAUSE_STATE_INVALID'::text;
      return;
    end if;
  end if;
  update app.service_sla_pauses pause
  set status = case when p_decision = 'approve' then 'approved' else 'rejected' end,
      state_version = pause.state_version + 1,
      reviewed_by_identity_key = v_identity.identity_key,
      reviewed_by_snapshot = jsonb_build_object(
        'identityKey', v_identity.identity_key,
        'displayName', v_identity.display_name,
        'role', v_identity.role_key
      ),
      reviewed_at = p_now,
      rejection_reason = case when p_decision = 'reject'
        then btrim(p_rejection_reason) else null end
  where pause.sandbox_id = p_sandbox_id and pause.id = p_pause_id
  returning * into v_pause;
  insert into app.service_request_timeline_events (
    sandbox_id, request_id, event_key, summary, customer_visible,
    actor_key, occurred_at
  ) values (
    p_sandbox_id, v_pause.request_id,
    case when p_decision = 'approve'
      then 'sla-pause-approved' else 'sla-pause-rejected' end,
    case when p_decision = 'approve'
      then '主管已批准有据暂停；仅恢复 SLA 从记录起点扣除，响应 SLA 继续。'
      else '主管未批准恢复 SLA 暂停，时钟持续消耗。' end,
    true, v_identity.identity_key, p_now
  );
  insert into app.service_request_audit_events (
    sandbox_id, request_id, identity_key, role_snapshot, action_key,
    outcome, after_snapshot, correlation_number, occurred_at
  ) values (
    p_sandbox_id, v_pause.request_id, v_identity.identity_key,
    v_identity.role_key, 'sla-pause-' || p_decision, 'allowed',
    jsonb_build_object(
      'pauseId', v_pause.id,
      'stateVersion', v_pause.state_version,
      'status', v_pause.status,
      'reasonCode', v_pause.reason_code
    ),
    'SLA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
    p_now
  );
  v_result := jsonb_build_object('pause', app.service_sla_pause_json(v_pause));
  insert into app.service_sla_command_records (
    sandbox_id, idempotency_key, identity_key, command_key, pause_id,
    payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_identity.identity_key,
    v_command_key, v_pause.id, v_payload, v_result, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

create function app.end_service_sla_pause(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_pause_id uuid,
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
  v_pause app.service_sla_pauses%rowtype;
  v_existing app.service_sla_command_records%rowtype;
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
  if v_identity.identity_key not in ('dispatch', 'supervisor') then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  v_payload := jsonb_build_object(
    'pauseId', p_pause_id,
    'expectedVersion', p_expected_version
  );
  perform pg_advisory_xact_lock(hashtextextended(
    p_sandbox_id::text || ':sla-command:' || p_idempotency_key::text, 0
  ));
  select command.* into v_existing
  from app.service_sla_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.identity_key <> v_identity.identity_key
      or v_existing.command_key <> 'end-pause'
      or v_existing.payload_snapshot <> v_payload then
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_REQUEST_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true,
      v_existing.completed_at, null::text;
    return;
  end if;
  select pause.* into v_pause
  from app.service_sla_pauses pause
  where pause.sandbox_id = p_sandbox_id and pause.id = p_pause_id
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_SLA_PAUSE_NOT_FOUND'::text;
    return;
  end if;
  if v_pause.status <> 'approved'
    or v_pause.state_version <> p_expected_version
    or p_now < v_pause.starts_at then
    return query select null::jsonb, false, p_now,
      'WEILU_SLA_PAUSE_STATE_INVALID'::text;
    return;
  end if;
  update app.service_sla_pauses pause
  set status = 'ended',
      state_version = pause.state_version + 1,
      ended_by_identity_key = v_identity.identity_key,
      ended_by_snapshot = jsonb_build_object(
        'identityKey', v_identity.identity_key,
        'displayName', v_identity.display_name,
        'role', v_identity.role_key
      ),
      ended_at = p_now
  where pause.sandbox_id = p_sandbox_id and pause.id = p_pause_id
  returning * into v_pause;
  insert into app.service_request_timeline_events (
    sandbox_id, request_id, event_key, summary, customer_visible,
    actor_key, occurred_at
  ) values (
    p_sandbox_id, v_pause.request_id, 'sla-pause-ended',
    '有据暂停区间已结束，恢复 SLA 从该时刻继续消耗。',
    true, v_identity.identity_key, p_now
  );
  v_result := jsonb_build_object('pause', app.service_sla_pause_json(v_pause));
  insert into app.service_sla_command_records (
    sandbox_id, idempotency_key, identity_key, command_key, pause_id,
    payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_identity.identity_key,
    'end-pause', v_pause.id, v_payload, v_result, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

create function app.advance_service_sla_events(
  p_as_of timestamptz,
  p_limit integer default 1000
)
returns jsonb
language plpgsql
security definer
set search_path = app, pg_temp
set row_security = off
as $$
declare
  v_warning_count integer := 0;
  v_breach_count integer := 0;
begin
  if p_limit < 1 or p_limit > 10000 then
    raise exception using errcode = '22023', message = 'SLA 任务批次上限无效';
  end if;
  with locked_cycles as materialized (
    select cycle.*
    from app.service_sla_cycles cycle
    where (
      app.service_sla_elapsed_minutes(cycle.id, 'response', p_as_of)
        >= cycle.response_target_minutes * 0.75
      and not exists (
        select 1 from app.service_sla_events event
        where event.sandbox_id = cycle.sandbox_id
          and event.cycle_id = cycle.id
          and event.clock_kind = 'response'
          and event.event_kind = 'warning'
      )
    ) or (
      cycle.restoration_target_minutes is not null
      and app.service_sla_elapsed_minutes(cycle.id, 'restoration', p_as_of)
        >= cycle.restoration_target_minutes * 0.75
      and not exists (
        select 1 from app.service_sla_events event
        where event.sandbox_id = cycle.sandbox_id
          and event.cycle_id = cycle.id
          and event.clock_kind = 'restoration'
          and event.event_kind = 'warning'
      )
    )
    order by cycle.sandbox_id, cycle.request_id, cycle.cycle_number
    for update skip locked
    limit p_limit
  ), clock_candidates as (
    select cycle.sandbox_id, cycle.id as cycle_id, cycle.request_id,
      'response'::text as clock_kind,
      cycle.response_started_at as started_at,
      cycle.response_stopped_at as stopped_at,
      cycle.response_target_minutes as target_minutes,
      cycle.applied_calendar_version
    from locked_cycles cycle
    union all
    select cycle.sandbox_id, cycle.id, cycle.request_id,
      'restoration', cycle.restoration_started_at,
      cycle.restoration_stopped_at, cycle.restoration_target_minutes,
      cycle.applied_calendar_version
    from locked_cycles cycle
    where cycle.restoration_target_minutes is not null
  ), progress as (
    select candidate.*,
      app.service_calendar_minutes_between(
        candidate.started_at,
        least(p_as_of, coalesce(candidate.stopped_at, p_as_of)),
        candidate.applied_calendar_version
      ) - case when candidate.clock_kind = 'restoration' then coalesce((
        select sum(app.service_calendar_minutes_between(
          greatest(pause.starts_at, candidate.started_at),
          least(
            coalesce(pause.ended_at,
              least(p_as_of, coalesce(candidate.stopped_at, p_as_of))),
            least(p_as_of, coalesce(candidate.stopped_at, p_as_of))
          ),
          candidate.applied_calendar_version
        ))
        from app.service_sla_pauses pause
        where pause.cycle_id = candidate.cycle_id
          and pause.status in ('approved', 'ended')
          and pause.starts_at < least(
            p_as_of, coalesce(candidate.stopped_at, p_as_of)
          )
      ), 0) else 0 end as elapsed_minutes
    from clock_candidates candidate
    where candidate.started_at is not null
  ), due_warnings as (
    select * from progress
    where elapsed_minutes >= target_minutes * 0.75
      and not exists (
        select 1 from app.service_sla_events event
        where event.sandbox_id = progress.sandbox_id
          and event.cycle_id = progress.cycle_id
          and event.clock_kind = progress.clock_kind
          and event.event_kind = 'warning'
    )
    order by sandbox_id, request_id, clock_kind
  ), inserted as (
    insert into app.service_sla_events (
      sandbox_id, cycle_id, request_id, clock_kind, event_kind,
      threshold_percent, occurred_at, detected_at
    )
    select warning.sandbox_id, warning.cycle_id, warning.request_id,
      warning.clock_kind, 'warning', 75,
      app.service_sla_threshold_at(
        warning.cycle_id, warning.clock_kind,
        warning.target_minutes * 0.75, p_as_of
      ), p_as_of
    from due_warnings warning
    on conflict on constraint service_sla_events_fact_unique do nothing
    returning *
  )
  select count(*) into v_warning_count from inserted;

  with locked_cycles as materialized (
    select cycle.*
    from app.service_sla_cycles cycle
    where (
      app.service_sla_elapsed_minutes(cycle.id, 'response', p_as_of)
        >= cycle.response_target_minutes
      and not exists (
        select 1 from app.service_sla_events event
        where event.sandbox_id = cycle.sandbox_id
          and event.cycle_id = cycle.id
          and event.clock_kind = 'response'
          and event.event_kind = 'breach'
      )
    ) or (
      cycle.restoration_target_minutes is not null
      and app.service_sla_elapsed_minutes(cycle.id, 'restoration', p_as_of)
        >= cycle.restoration_target_minutes
      and not exists (
        select 1 from app.service_sla_events event
        where event.sandbox_id = cycle.sandbox_id
          and event.cycle_id = cycle.id
          and event.clock_kind = 'restoration'
          and event.event_kind = 'breach'
      )
    )
    order by cycle.sandbox_id, cycle.request_id, cycle.cycle_number
    for update skip locked
    limit p_limit
  ), clock_candidates as (
    select cycle.sandbox_id, cycle.id as cycle_id, cycle.request_id,
      'response'::text as clock_kind,
      cycle.response_started_at as started_at,
      cycle.response_stopped_at as stopped_at,
      cycle.response_target_minutes as target_minutes,
      cycle.applied_calendar_version
    from locked_cycles cycle
    union all
    select cycle.sandbox_id, cycle.id, cycle.request_id,
      'restoration', cycle.restoration_started_at,
      cycle.restoration_stopped_at, cycle.restoration_target_minutes,
      cycle.applied_calendar_version
    from locked_cycles cycle
    where cycle.restoration_target_minutes is not null
  ), progress as (
    select candidate.*,
      app.service_calendar_minutes_between(
        candidate.started_at,
        least(p_as_of, coalesce(candidate.stopped_at, p_as_of)),
        candidate.applied_calendar_version
      ) - case when candidate.clock_kind = 'restoration' then coalesce((
        select sum(app.service_calendar_minutes_between(
          greatest(pause.starts_at, candidate.started_at),
          least(
            coalesce(pause.ended_at,
              least(p_as_of, coalesce(candidate.stopped_at, p_as_of))),
            least(p_as_of, coalesce(candidate.stopped_at, p_as_of))
          ),
          candidate.applied_calendar_version
        ))
        from app.service_sla_pauses pause
        where pause.cycle_id = candidate.cycle_id
          and pause.status in ('approved', 'ended')
          and pause.starts_at < least(
            p_as_of, coalesce(candidate.stopped_at, p_as_of)
          )
      ), 0) else 0 end as elapsed_minutes
    from clock_candidates candidate
    where candidate.started_at is not null
  ), due_breaches as (
    select * from progress
    where elapsed_minutes >= target_minutes
      and not exists (
        select 1 from app.service_sla_events event
        where event.sandbox_id = progress.sandbox_id
          and event.cycle_id = progress.cycle_id
          and event.clock_kind = progress.clock_kind
          and event.event_kind = 'breach'
    )
    order by sandbox_id, request_id, clock_kind
  ), inserted as (
    insert into app.service_sla_events (
      sandbox_id, cycle_id, request_id, clock_kind, event_kind,
      threshold_percent, occurred_at, detected_at
    )
    select breach.sandbox_id, breach.cycle_id, breach.request_id,
      breach.clock_kind, 'breach', 100,
      app.service_sla_threshold_at(
        breach.cycle_id, breach.clock_kind,
        breach.target_minutes, p_as_of
      ), p_as_of
    from due_breaches breach
    on conflict on constraint service_sla_events_fact_unique do nothing
    returning *
  )
  select count(*) into v_breach_count from inserted;

  insert into app.service_notification_outbox (
    sandbox_id, request_id, event_key, recipient_identity_key,
    title, body, created_at
  )
  select event.sandbox_id, event.request_id,
    'sla-' || event.clock_kind || '-' || event.event_kind,
    recipient.identity_key,
    case when event.event_kind = 'warning'
      then 'SLA 已消耗 75%' else 'SLA 已形成不可撤销超时' end,
    request.reference || ' 的'
      || case when event.clock_kind = 'response' then '响应' else '恢复' end
      || case when event.event_kind = 'warning'
        then '时限已达到 75%，请主动干预。'
        else '时限已达到 100%，后续恢复不会删除该事实。' end,
    event.detected_at
  from app.service_sla_events event
  join app.service_requests request
    on request.sandbox_id = event.sandbox_id and request.id = event.request_id
  cross join (values ('dispatch'::text), ('supervisor'::text)) recipient(identity_key)
  where event.detected_at = p_as_of
  on conflict on constraint service_notification_outbox_recipient_unique
    do nothing;
  return jsonb_build_object(
    'warningsCreated', v_warning_count,
    'breachesCreated', v_breach_count
  );
end
$$;

revoke all on function app.reject_service_sla_event_mutation() from public;
revoke all on function app.apply_pause_aware_remote_restoration_result()
  from public;
revoke all on function app.service_calendar_minutes_between(
  timestamptz, timestamptz, text
) from public;
revoke all on function app.service_sla_pause_json(app.service_sla_pauses)
  from public;
revoke all on function app.service_sla_threshold_at(uuid, text, numeric, timestamptz)
  from public;
revoke all on function app.service_sla_clock_json(uuid, text, timestamptz)
  from public;
revoke all on function app.service_sla_elapsed_minutes(uuid, text, timestamptz)
  from public;
revoke all on function app.service_request_sla_json(uuid, uuid, timestamptz)
  from public;
revoke all on function app.get_customer_service_request_detail(
  uuid, text, uuid, timestamptz
) from public;
revoke all on function app.get_dispatch_service_request_detail(
  uuid, text, uuid, timestamptz
) from public;
revoke all on function app.list_sla_supervision(uuid, text, timestamptz)
  from public;
revoke all on function app.propose_service_sla_pause(
  uuid, text, integer, uuid, uuid, integer, text, text, timestamptz, timestamptz
) from public;
revoke all on function app.decide_service_sla_pause(
  uuid, text, integer, uuid, uuid, integer, text, text, timestamptz
) from public;
revoke all on function app.end_service_sla_pause(
  uuid, text, integer, uuid, uuid, integer, timestamptz
) from public;
revoke all on function app.advance_service_sla_events(timestamptz, integer)
  from public;

grant execute on function app.service_calendar_minutes_between(
  timestamptz, timestamptz, text
) to weilu_app;
grant execute on function app.service_sla_pause_json(app.service_sla_pauses)
  to weilu_app;
grant execute on function app.service_sla_threshold_at(
  uuid, text, numeric, timestamptz
) to weilu_app;
grant execute on function app.service_sla_clock_json(uuid, text, timestamptz)
  to weilu_app;
grant execute on function app.service_request_sla_json(uuid, uuid, timestamptz)
  to weilu_app;
grant execute on function app.get_customer_service_request_detail(
  uuid, text, uuid, timestamptz
) to weilu_app;
grant execute on function app.get_dispatch_service_request_detail(
  uuid, text, uuid, timestamptz
) to weilu_app;
grant execute on function app.list_sla_supervision(uuid, text, timestamptz)
  to weilu_app;
grant execute on function app.propose_service_sla_pause(
  uuid, text, integer, uuid, uuid, integer, text, text, timestamptz, timestamptz
) to weilu_app;
grant execute on function app.decide_service_sla_pause(
  uuid, text, integer, uuid, uuid, integer, text, text, timestamptz
) to weilu_app;
grant execute on function app.end_service_sla_pause(
  uuid, text, integer, uuid, uuid, integer, timestamptz
) to weilu_app;
grant execute on function app.advance_service_sla_events(timestamptz, integer)
  to weilu_cleanup;
