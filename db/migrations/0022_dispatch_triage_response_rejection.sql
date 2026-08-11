alter table app.service_request_command_records
  drop constraint service_request_command_records_command_key_check,
  add constraint service_request_command_records_command_key_check
    check (command_key in (
      'submit', 'supplement', 'cancel', 'assisted-submit', 'first-response',
      'triage'
    ));

create table app.service_request_first_responses (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  request_id uuid not null,
  channel text not null check (
    channel in ('simulated_phone', 'portal_follow_up', 'in_person')
  ),
  summary text not null check (length(btrim(summary)) between 5 and 600),
  responded_by_identity_key text not null,
  responded_by_snapshot jsonb not null,
  responded_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_request_first_responses_request_unique
    unique (sandbox_id, request_id),
  constraint service_request_first_responses_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint service_request_first_responses_identity_fk
    foreign key (sandbox_id, responded_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
);

alter table app.service_request_first_responses enable row level security;
alter table app.service_request_first_responses force row level security;
create policy service_request_first_responses_current_sandbox
  on app.service_request_first_responses
  using (
    sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  )
  with check (
    sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  );
revoke all on app.service_request_first_responses from public;
grant select, insert on app.service_request_first_responses to weilu_app;

create function app.protect_service_request_acceptance_clock()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  if new.accepted_at is distinct from old.accepted_at
    or new.response_started_at is distinct from old.response_started_at
    or new.restoration_started_at is distinct from old.restoration_started_at then
    raise exception using errcode = 'P0001',
      message = 'WEILU_SERVICE_REQUEST_ACCEPTANCE_CLOCK_IMMUTABLE';
  end if;
  return new;
end
$$;

create trigger service_requests_protect_acceptance_clock
before update on app.service_requests
for each row execute function app.protect_service_request_acceptance_clock();

create function app.protect_service_sla_start()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  if new.started_at is distinct from old.started_at
    or new.response_started_at is distinct from old.response_started_at
    or new.restoration_started_at is distinct from old.restoration_started_at
    or new.response_due_at is distinct from old.response_due_at
    or new.restoration_due_at is distinct from old.restoration_due_at
    or new.response_target_minutes is distinct from old.response_target_minutes
    or new.restoration_target_minutes is distinct from old.restoration_target_minutes
    or new.applied_calendar_version is distinct from old.applied_calendar_version
    then
    raise exception using errcode = 'P0001',
      message = 'WEILU_SERVICE_REQUEST_SLA_START_IMMUTABLE';
  end if;
  return new;
end
$$;

create trigger service_sla_cycles_protect_start
before update on app.service_sla_cycles
for each row execute function app.protect_service_sla_start();

create table app.service_request_triage_decisions (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  request_id uuid not null,
  system_severity text not null check (
    system_severity in ('safety_hazard', 'unavailable', 'degraded', 'consultation')
  ),
  system_priority text not null check (
    system_priority in ('emergency', 'high', 'normal', 'low')
  ),
  final_severity text not null check (
    final_severity in ('safety_hazard', 'unavailable', 'degraded', 'consultation')
  ),
  final_priority text not null check (
    final_priority in ('emergency', 'high', 'normal', 'low')
  ),
  severity_override_reason text,
  priority_override_reason text,
  decision text not null check (decision in ('rejected', 'remote', 'onsite')),
  rejection_reason_code text check (
    rejection_reason_code is null or rejection_reason_code in (
      'invalid_customer_device_relationship',
      'not_charging_device_after_sales',
      'no_meaningful_content'
    )
  ),
  rejection_reason_detail text,
  work_order_id uuid,
  decided_by_identity_key text not null,
  decided_by_snapshot jsonb not null,
  decided_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_request_triage_decisions_request_unique
    unique (sandbox_id, request_id),
  constraint service_request_triage_decisions_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint service_request_triage_decisions_work_order_fk
    foreign key (sandbox_id, work_order_id)
    references app.service_work_orders (sandbox_id, id),
  constraint service_request_triage_decisions_identity_fk
    foreign key (sandbox_id, decided_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint service_request_triage_decisions_override_shape check (
    (final_severity = system_severity and severity_override_reason is null)
    or
    (final_severity <> system_severity
      and length(btrim(severity_override_reason)) between 5 and 600)
  ),
  constraint service_request_triage_decisions_priority_override_shape check (
    (final_priority = system_priority and priority_override_reason is null)
    or
    (final_priority <> system_priority
      and length(btrim(priority_override_reason)) between 5 and 600)
  ),
  constraint service_request_triage_decisions_rejection_shape check (
    (
      decision = 'rejected'
      and rejection_reason_code is not null
      and length(btrim(rejection_reason_detail)) between 5 and 600
      and work_order_id is null
    ) or (
      decision = 'remote'
      and rejection_reason_code is null
      and rejection_reason_detail is null
      and work_order_id is null
    ) or (
      decision = 'onsite'
      and rejection_reason_code is null
      and rejection_reason_detail is null
      and work_order_id is not null
    )
  )
);

alter table app.service_request_triage_decisions enable row level security;
alter table app.service_request_triage_decisions force row level security;
create policy service_request_triage_decisions_current_sandbox
  on app.service_request_triage_decisions
  using (
    sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  )
  with check (
    sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  );
revoke all on app.service_request_triage_decisions from public;
grant select, insert on app.service_request_triage_decisions to weilu_app;

create table app.service_request_triage_supersessions (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  request_id uuid not null,
  triage_decision_id uuid not null,
  work_order_id uuid,
  reason text not null check (reason = 'safety_escalation'),
  required_decision text not null check (required_decision = 'onsite'),
  superseded_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_request_triage_supersessions_request_unique
    unique (sandbox_id, request_id),
  constraint service_request_triage_supersessions_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint service_request_triage_supersessions_decision_fk
    foreign key (sandbox_id, triage_decision_id)
    references app.service_request_triage_decisions (sandbox_id, id),
  constraint service_request_triage_supersessions_work_order_fk
    foreign key (sandbox_id, work_order_id)
    references app.service_work_orders (sandbox_id, id)
);

alter table app.service_request_triage_supersessions enable row level security;
alter table app.service_request_triage_supersessions force row level security;
create policy service_request_triage_supersessions_current_sandbox
  on app.service_request_triage_supersessions
  using (
    sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  )
  with check (
    sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  );
revoke all on app.service_request_triage_supersessions from public;
grant select, insert on app.service_request_triage_supersessions to weilu_app;

create function app.supersede_triage_on_safety_escalation()
returns trigger
language plpgsql
security definer
set search_path = app, pg_temp
as $$
declare
  v_decision app.service_request_triage_decisions%rowtype;
  v_work_order_id uuid;
  v_superseded_at timestamptz;
begin
  if old.severity <> 'safety_hazard' and new.severity = 'safety_hazard' then
    select decision.* into v_decision
    from app.service_request_triage_decisions decision
    where decision.sandbox_id = new.sandbox_id
      and decision.request_id = new.id;
    if found then
      select work_order.id into v_work_order_id
      from app.service_work_orders work_order
      where work_order.sandbox_id = new.sandbox_id
        and work_order.request_id = new.id;
      v_superseded_at := coalesce(
        nullif(
          current_setting('app.service_request_command_now', true),
          ''
        )::timestamptz,
        transaction_timestamp()
      );
      insert into app.service_request_triage_supersessions (
        sandbox_id, request_id, triage_decision_id, work_order_id, reason,
        required_decision, superseded_at
      ) values (
        new.sandbox_id, new.id, v_decision.id, v_work_order_id,
        'safety_escalation', 'onsite', v_superseded_at
      ) on conflict on constraint
        service_request_triage_supersessions_request_unique do nothing;
      insert into app.service_request_timeline_events (
        sandbox_id, request_id, event_key, summary, actor_key, occurred_at
      ) values (
        new.sandbox_id, new.id, 'triage-superseded-by-safety',
        '新增安全症状后，原分诊路径被安全规则取代，当前必须沿紧急现场工单继续。',
        null, v_superseded_at
      );
    end if;
    update app.service_work_orders work_order
    set emergency = true
    where work_order.sandbox_id = new.sandbox_id
      and work_order.request_id = new.id
      and not work_order.emergency;
  end if;
  return new;
end
$$;

create trigger service_requests_supersede_triage_on_safety
after update of severity on app.service_requests
for each row execute function app.supersede_triage_on_safety_escalation();

create function app.enforce_safety_work_order_emergency()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  if exists (
    select 1 from app.service_requests request
    where request.sandbox_id = new.sandbox_id
      and request.id = new.request_id
      and request.severity = 'safety_hazard'
  ) then
    new.emergency := true;
  end if;
  return new;
end
$$;

create trigger service_work_orders_enforce_safety_emergency
before insert or update on app.service_work_orders
for each row execute function app.enforce_safety_work_order_emergency();

create function app.correct_safety_escalation_timeline()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  if new.event_key = 'emergency-work-order-created' and exists (
    select 1 from app.service_request_triage_supersessions supersession
    where supersession.sandbox_id = new.sandbox_id
      and supersession.request_id = new.request_id
      and supersession.work_order_id is not null
  ) then
    new.event_key := 'work-order-escalated-to-emergency';
    new.summary := '唯一现场工单已提升为紧急工单，原工单身份与历史保持不变。';
  end if;
  return new;
end
$$;

create trigger service_request_timeline_correct_safety_escalation
before insert on app.service_request_timeline_events
for each row execute function app.correct_safety_escalation_timeline();

create function app.enrich_safety_supersession_audit()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_supersession app.service_request_triage_supersessions%rowtype;
  v_work_order app.service_work_orders%rowtype;
begin
  if new.action_key in ('supplement', 'assisted-supplement') then
    select supersession.* into v_supersession
    from app.service_request_triage_supersessions supersession
    where supersession.sandbox_id = new.sandbox_id
      and supersession.request_id = new.request_id;
    if found then
      select work_order.* into v_work_order
      from app.service_work_orders work_order
      where work_order.sandbox_id = new.sandbox_id
        and work_order.request_id = new.request_id;
      new.after_snapshot := new.after_snapshot || jsonb_build_object(
        'triageSupersessionId', v_supersession.id,
        'supersededTriageDecisionId', v_supersession.triage_decision_id,
        'requiredDecision', v_supersession.required_decision,
        'workOrderId', v_work_order.id,
        'workOrderEmergency', v_work_order.emergency
      );
    end if;
  end if;
  return new;
end
$$;

create trigger service_request_audit_enrich_safety_supersession
before insert on app.service_request_audit_events
for each row execute function app.enrich_safety_supersession_audit();

create function app.add_service_calendar_minutes(
  p_started_at timestamptz,
  p_minutes numeric,
  p_calendar_version text
)
returns timestamptz
language plpgsql
immutable
set search_path = app, pg_temp
as $$
declare
  v_cursor timestamp := p_started_at at time zone 'Asia/Shanghai';
  v_open timestamp;
  v_close timestamp;
  v_remaining interval := p_minutes * interval '1 minute';
  v_day integer;
begin
  if p_minutes <= 0 then
    raise exception using errcode = '22023', message = 'SLA 分钟必须大于零';
  end if;
  if p_calendar_version = 'safety-24x7-v1' then
    return p_started_at + v_remaining;
  end if;
  if p_calendar_version not in ('standard-v1', 'priority-v1') then
    raise exception using errcode = '22023', message = '未知服务日历版本';
  end if;

  loop
    v_day := extract(dow from v_cursor)::integer;
    if p_calendar_version = 'standard-v1' then
      v_open := date_trunc('day', v_cursor) + interval '9 hours';
      v_close := date_trunc('day', v_cursor) + interval '18 hours';
      if v_day = 0 then
        v_cursor := date_trunc('day', v_cursor) + interval '1 day';
        continue;
      end if;
    else
      v_open := date_trunc('day', v_cursor) + interval '8 hours';
      v_close := date_trunc('day', v_cursor) + interval '22 hours';
    end if;

    if v_cursor < v_open then
      v_cursor := v_open;
    elsif v_cursor >= v_close then
      v_cursor := date_trunc('day', v_cursor) + interval '1 day';
      continue;
    end if;

    if v_cursor + v_remaining <= v_close then
      return (v_cursor + v_remaining) at time zone 'Asia/Shanghai';
    end if;
    v_remaining := v_remaining - (v_close - v_cursor);
    v_cursor := date_trunc('day', v_cursor) + interval '1 day';
  end loop;
end
$$;

create function app.service_request_outcome_detail_json(
  p_sandbox_id uuid,
  p_request_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select detail.payload || jsonb_build_object(
    'fulfillmentResult', case
      when decision.decision = 'rejected' then jsonb_build_object(
        'type', 'provider_rejected',
        'final', true,
        'reasonCode', decision.rejection_reason_code,
        'reasonDetail', decision.rejection_reason_detail,
        'recordedAt', decision.decided_at
      )
      else detail.payload -> 'fulfillmentResult'
    end,
    'customerConfirmation', case
      when decision.decision = 'rejected' then jsonb_build_object(
        'result', 'not_applicable'
      )
      else detail.payload -> 'customerConfirmation'
    end
  )
  from app.service_requests request
  cross join lateral (
    select app.service_request_detail_json(
      request.sandbox_id,
      request.id
    ) as payload
  ) detail
  left join app.service_request_triage_decisions decision
    on decision.sandbox_id = request.sandbox_id
   and decision.request_id = request.id
  where request.sandbox_id = p_sandbox_id
    and request.id = p_request_id
$$;

alter function app.list_customer_service_request_workspace(
  uuid, text, timestamptz
) rename to list_customer_service_request_workspace_v2;

create function app.list_customer_service_request_workspace(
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
  v_workspace jsonb;
begin
  v_workspace := app.list_customer_service_request_workspace_v2(
    p_sandbox_id,
    p_session_token_hash,
    p_as_of
  );

  return jsonb_set(
    v_workspace,
    '{devices}',
    coalesce((
      select jsonb_agg(
        jsonb_set(
          entry.device,
          '{latestRequest}',
          case when latest_request.id is null then 'null'::jsonb else
            jsonb_build_object(
              'id', latest_request.id,
              'reference', latest_request.reference,
              'status', latest_request.status,
              'severity', latest_request.severity,
              'acceptedAt', latest_request.accepted_at
            )
          end
        ) order by entry.position
      )
      from jsonb_array_elements(v_workspace -> 'devices')
        with ordinality as entry(device, position)
      left join lateral (
        select request.*
        from app.service_requests request
        where request.sandbox_id = p_sandbox_id
          and request.device_id = (entry.device ->> 'id')::uuid
        order by request.accepted_at desc, request.id desc
        limit 1
      ) latest_request on true
    ), '[]'::jsonb)
  );
end
$$;

revoke all on function app.list_customer_service_request_workspace(
  uuid, text, timestamptz
) from public;
grant execute on function app.list_customer_service_request_workspace(
  uuid, text, timestamptz
) to weilu_app;

create or replace function app.get_customer_service_request_detail(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_request_id uuid
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity_key text;
  v_customer_key text;
  v_result jsonb;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  v_identity_key := app.installation_contract_session_identity(
    p_sandbox_id,
    p_session_token_hash
  );
  if v_identity_key not in ('customer_admin', 'customer_operator') then
    raise exception using errcode = 'P0001',
      message = 'WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN';
  end if;
  select membership.customer_key into v_customer_key
  from app.customer_portal_memberships membership
  join app.customer_portal_users portal_user
    on portal_user.sandbox_id = membership.sandbox_id
   and portal_user.id = membership.portal_user_id
  where membership.sandbox_id = p_sandbox_id
    and membership.status = 'active'
    and portal_user.identity_key = v_identity_key;
  if not found then
    raise exception using errcode = 'P0001',
      message = 'WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN';
  end if;
  select app.service_request_outcome_detail_json(
    request.sandbox_id,
    request.id
  ) into v_result
  from app.service_requests request
  where request.sandbox_id = p_sandbox_id
    and request.id = p_request_id
    and request.customer_key = v_customer_key;
  return v_result;
end
$$;

create function app.dispatch_service_request_detail_json(
  p_sandbox_id uuid,
  p_request_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select app.service_request_outcome_detail_json(request.sandbox_id, request.id)
    || jsonb_build_object(
      'customer', jsonb_build_object(
        'key', customer.customer_key,
        'displayName', customer.display_name
      ),
      'site', jsonb_build_object(
        'id', site.id,
        'name', site.name,
        'address', coalesce(site.current_address, site.address)
      ),
      'firstResponse', case when first_response.id is null then null else
        jsonb_build_object(
          'id', first_response.id,
          'channel', first_response.channel,
          'summary', first_response.summary,
          'respondedBy', first_response.responded_by_snapshot,
          'respondedAt', first_response.responded_at,
          'immutable', true
        )
      end,
      'systemAssessment', jsonb_build_object(
        'severity', case when supersession.id is not null
          then request.severity
          else coalesce(decision.system_severity, request.severity)
        end,
        'priority', case when supersession.id is not null
          then request.priority
          else coalesce(decision.system_priority, request.priority)
        end
      ),
      'triageDecision', case when decision.id is null then null else
        jsonb_build_object(
          'id', decision.id,
          'systemSeverity', decision.system_severity,
          'systemPriority', decision.system_priority,
          'finalSeverity', decision.final_severity,
          'finalPriority', decision.final_priority,
          'severityOverrideReason', decision.severity_override_reason,
          'priorityOverrideReason', decision.priority_override_reason,
          'decision', decision.decision,
          'rejectionReasonCode', decision.rejection_reason_code,
          'rejectionReasonDetail', decision.rejection_reason_detail,
          'workOrderId', decision.work_order_id,
          'decidedBy', decision.decided_by_snapshot,
          'decidedAt', decision.decided_at,
          'immutable', true
        )
      end,
      'triageSupersession', case when supersession.id is null then null else
        jsonb_build_object(
          'id', supersession.id,
          'triageDecisionId', supersession.triage_decision_id,
          'workOrderId', supersession.work_order_id,
          'reason', supersession.reason,
          'requiredDecision', supersession.required_decision,
          'supersededAt', supersession.superseded_at,
          'immutable', true
        )
      end
    )
  from app.service_requests request
  join app.demo_customers customer
    on customer.sandbox_id = request.sandbox_id
   and customer.customer_key = request.customer_key
  join app.crm_customer_sites site
    on site.sandbox_id = request.sandbox_id
   and site.id = request.site_id
  left join app.service_request_first_responses first_response
    on first_response.sandbox_id = request.sandbox_id
   and first_response.request_id = request.id
  left join app.service_request_triage_decisions decision
    on decision.sandbox_id = request.sandbox_id
   and decision.request_id = request.id
  left join app.service_request_triage_supersessions supersession
    on supersession.sandbox_id = request.sandbox_id
   and supersession.request_id = request.id
  where request.sandbox_id = p_sandbox_id
    and request.id = p_request_id
$$;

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
  if v_identity.identity_key <> 'dispatch' then
    raise exception using errcode = 'P0001',
      message = 'WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN';
  end if;

  return app.dispatch_service_request_detail_json(
    p_sandbox_id,
    p_request_id
  );
end
$$;

create function app.list_dispatch_triage_queue(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_filter text,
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
  if v_identity.identity_key <> 'dispatch' then
    raise exception using errcode = 'P0001',
      message = 'WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN';
  end if;
  if p_filter not in ('all', 'safety', 'sla_risk', 'business_blocked') then
    raise exception using errcode = 'P0001',
      message = 'WEILU_SERVICE_REQUEST_INPUT_INVALID';
  end if;

  with queue_base as (
    select
      request.id,
      request.accepted_at,
      request.severity,
      request.priority,
      app.dispatch_service_request_detail_json(
        request.sandbox_id,
        request.id
      ) as detail,
      case
        when cycle.response_result = 'breached' then 'breached'
        when cycle.response_stopped_at is not null then 'stopped'
        when p_as_of >= cycle.response_due_at then 'breached'
        when p_as_of >= app.add_service_calendar_minutes(
          cycle.response_started_at,
          cycle.response_target_minutes::numeric * 0.75,
          cycle.applied_calendar_version
        )
          then 'at_risk'
        else 'on_track'
      end as response_risk,
      case
        when cycle.restoration_due_at is null then 'not_applicable'
        when cycle.restoration_result = 'breached' then 'breached'
        when cycle.restoration_stopped_at is not null then 'stopped'
        when p_as_of >= cycle.restoration_due_at then 'breached'
        when p_as_of >= app.add_service_calendar_minutes(
          cycle.restoration_started_at,
          cycle.restoration_target_minutes::numeric * 0.75,
          cycle.applied_calendar_version
        )
          then 'at_risk'
        else 'on_track'
      end as restoration_risk,
      case request.severity
        when 'safety_hazard' then 'safety_stop'
        when 'unavailable' then 'full_service_blocked'
        when 'degraded' then 'partial_degradation'
        else 'consultation'
      end as business_blockage,
      case request.severity when 'safety_hazard' then 0 else 1 end
        as safety_rank,
      case request.priority
        when 'emergency' then 0
        when 'high' then 1
        when 'normal' then 2
        else 3
      end as priority_rank,
      case request.severity
        when 'safety_hazard' then 0
        when 'unavailable' then 1
        when 'degraded' then 2
        else 3
      end as blockage_rank
    from app.service_requests request
    join lateral (
      select current_cycle.*
      from app.service_sla_cycles current_cycle
      where current_cycle.sandbox_id = request.sandbox_id
        and current_cycle.request_id = request.id
      order by current_cycle.cycle_number desc
      limit 1
    ) cycle on true
    where request.sandbox_id = p_sandbox_id
      and request.status = 'submitted'
      and not exists (
        select 1 from app.service_request_triage_decisions decision
        where decision.sandbox_id = request.sandbox_id
          and decision.request_id = request.id
      )
  ), ranked as (
    select queue_base.*,
      case
        when response_risk = 'breached' or restoration_risk = 'breached'
          then 'breached'
        when response_risk = 'at_risk' or restoration_risk = 'at_risk'
          then 'at_risk'
        else 'on_track'
      end as highest_risk,
      case
        when response_risk = 'breached' or restoration_risk = 'breached' then 0
        when response_risk = 'at_risk' or restoration_risk = 'at_risk' then 1
        else 2
      end as risk_rank
    from queue_base
  ), matching as (
    select *
    from ranked
    where p_filter = 'all'
      or (p_filter = 'safety' and severity = 'safety_hazard')
      or (p_filter = 'sla_risk' and highest_risk in ('breached', 'at_risk'))
      or (p_filter = 'business_blocked'
        and business_blockage <> 'consultation')
  )
  select jsonb_build_object(
    'asOf', p_as_of,
    'filter', p_filter,
    'identity', jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ),
    'counts', jsonb_build_object(
      'all', (select count(*) from ranked),
      'safety', (select count(*) from ranked where severity = 'safety_hazard'),
      'slaRisk', (select count(*) from ranked
        where highest_risk in ('breached', 'at_risk')),
      'businessBlocked', (select count(*) from ranked
        where business_blockage <> 'consultation')
    ),
    'items', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'request', item.detail -> 'request',
          'customer', item.detail -> 'customer',
          'site', item.detail -> 'site',
          'device', item.detail -> 'device',
          'entitlementSnapshot', item.detail -> 'entitlementSnapshot',
          'systemAssessment', item.detail -> 'systemAssessment',
          'firstResponse', item.detail -> 'firstResponse',
          'workOrder', item.detail -> 'workOrder',
          'sla', (item.detail -> 'sla') || jsonb_build_object(
            'responseRisk', item.response_risk,
            'restorationRisk', item.restoration_risk,
            'highestRisk', item.highest_risk
          ),
          'businessBlockage', item.business_blockage,
          'allowedActions', jsonb_build_object(
            'recordFirstResponse', (item.detail -> 'firstResponse') = 'null'::jsonb,
            'triage', (item.detail -> 'firstResponse') <> 'null'::jsonb
          )
        )
        order by item.safety_rank, item.risk_rank, item.priority_rank,
          item.blockage_rank, item.accepted_at, item.id
      )
      from matching item
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end
$$;

create function app.record_dispatch_service_request_first_response(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_request_id uuid,
  p_expected_version integer,
  p_channel text,
  p_summary text,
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
  v_request app.service_requests%rowtype;
  v_existing_command app.service_request_command_records%rowtype;
  v_payload jsonb;
  v_response_result text;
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
    if exists (
      select 1 from app.sandbox_sessions session
      where session.sandbox_id = p_sandbox_id
        and session.token_hash = p_session_token_hash
        and session.expires_at > p_now
    ) then
      return query select null::jsonb, false, p_now,
        'WEILU_IDENTITY_REVISION_MISMATCH'::text;
    else
      return query select null::jsonb, false, p_now,
        'WEILU_SANDBOX_SESSION_INVALID'::text;
    end if;
    return;
  end if;

  v_payload := jsonb_build_object(
    'requestId', p_request_id,
    'expectedVersion', p_expected_version,
    'channel', p_channel,
    'summary', btrim(p_summary)
  );
  if v_identity.identity_key <> 'dispatch' then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN'::text;
    return;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(
    p_sandbox_id::text || ':service-request-command:'
      || p_idempotency_key::text,
    0
  ));
  select command.* into v_existing_command
  from app.service_request_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing_command.identity_key <> v_identity.identity_key
      or v_existing_command.command_key <> 'first-response'
      or v_existing_command.payload_snapshot <> v_payload then
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_REQUEST_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing_command.result_snapshot, true,
      v_existing_command.completed_at, null::text;
    return;
  end if;

  if p_channel not in ('simulated_phone', 'portal_follow_up', 'in_person')
    or length(btrim(p_summary)) < 5
    or length(btrim(p_summary)) > 600 then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_INPUT_INVALID'::text;
    return;
  end if;

  select request.* into v_request
  from app.service_requests request
  where request.sandbox_id = p_sandbox_id
    and request.id = p_request_id
    and request.status in ('submitted', 'triage', 'in_progress')
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_NOT_FOUND'::text;
    return;
  end if;
  if exists (
    select 1 from app.service_request_first_responses first_response
    where first_response.sandbox_id = p_sandbox_id
      and first_response.request_id = p_request_id
  ) then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_FIRST_RESPONSE_EXISTS'::text;
    return;
  end if;
  if v_request.state_version <> p_expected_version then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_VERSION_MISMATCH'::text;
    return;
  end if;

  select case when p_now < cycle.response_due_at then 'met' else 'breached' end
  into v_response_result
  from app.service_sla_cycles cycle
  where cycle.sandbox_id = p_sandbox_id
    and cycle.request_id = p_request_id
  order by cycle.cycle_number desc
  limit 1
  for update;

  insert into app.service_request_first_responses (
    sandbox_id, request_id, channel, summary,
    responded_by_identity_key, responded_by_snapshot, responded_at
  ) values (
    p_sandbox_id, p_request_id, p_channel, btrim(p_summary),
    v_identity.identity_key,
    jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ),
    p_now
  );
  update app.service_sla_cycles cycle
  set response_stopped_at = p_now,
      response_result = v_response_result
  where cycle.sandbox_id = p_sandbox_id
    and cycle.request_id = p_request_id
    and cycle.cycle_number = (
      select max(latest.cycle_number)
      from app.service_sla_cycles latest
      where latest.sandbox_id = p_sandbox_id
        and latest.request_id = p_request_id
    )
    and cycle.response_result is null;
  update app.service_requests request
  set state_version = request.state_version + 1
  where request.sandbox_id = p_sandbox_id
    and request.id = p_request_id;
  insert into app.service_request_timeline_events (
    sandbox_id, request_id, event_key, summary, actor_key, occurred_at
  ) values (
    p_sandbox_id, p_request_id, 'first-response-recorded',
    '调度已完成首次有效响应，响应 SLA 停止。',
    v_identity.identity_key, p_now
  );

  v_result := app.dispatch_service_request_detail_json(
    p_sandbox_id,
    p_request_id
  );
  insert into app.service_request_audit_events (
    sandbox_id, request_id, identity_key, role_snapshot, action_key,
    outcome, after_snapshot, correlation_number, occurred_at
  ) values (
    p_sandbox_id, p_request_id, v_identity.identity_key, v_identity.role_key,
    'first-response', 'allowed', jsonb_build_object(
      'requestId', p_request_id,
      'stateVersion', v_result #> '{request,stateVersion}',
      'channel', p_channel,
      'respondedAt', p_now,
      'responseResult', v_response_result
    ),
    'SRA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
    p_now
  );
  insert into app.service_request_command_records (
    sandbox_id, idempotency_key, identity_key, command_key, payload_snapshot,
    request_id, result_snapshot, existing_active_request, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_identity.identity_key,
    'first-response', v_payload, p_request_id, v_result, false, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

create function app.decide_dispatch_service_request_triage(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_request_id uuid,
  p_expected_version integer,
  p_severity text,
  p_priority text,
  p_severity_override_reason text,
  p_priority_override_reason text,
  p_decision text,
  p_rejection_reason_code text,
  p_rejection_reason_detail text,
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
  v_request app.service_requests%rowtype;
  v_existing_command app.service_request_command_records%rowtype;
  v_payload jsonb;
  v_work_order app.service_work_orders%rowtype;
  v_work_order_object_id uuid;
  v_work_order_reference text;
  v_sort_order integer;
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
    if exists (
      select 1 from app.sandbox_sessions session
      where session.sandbox_id = p_sandbox_id
        and session.token_hash = p_session_token_hash
        and session.expires_at > p_now
    ) then
      return query select null::jsonb, false, p_now,
        'WEILU_IDENTITY_REVISION_MISMATCH'::text;
    else
      return query select null::jsonb, false, p_now,
        'WEILU_SANDBOX_SESSION_INVALID'::text;
    end if;
    return;
  end if;

  v_payload := jsonb_build_object(
    'requestId', p_request_id,
    'expectedVersion', p_expected_version,
    'severity', p_severity,
    'priority', p_priority,
    'severityOverrideReason', nullif(btrim(p_severity_override_reason), ''),
    'priorityOverrideReason', nullif(btrim(p_priority_override_reason), ''),
    'decision', p_decision,
    'rejectionReasonCode', p_rejection_reason_code,
    'rejectionReasonDetail', nullif(btrim(p_rejection_reason_detail), '')
  );
  if v_identity.identity_key <> 'dispatch' then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN'::text;
    return;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(
    p_sandbox_id::text || ':service-request-command:'
      || p_idempotency_key::text,
    0
  ));
  select command.* into v_existing_command
  from app.service_request_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing_command.identity_key <> v_identity.identity_key
      or v_existing_command.command_key <> 'triage'
      or v_existing_command.payload_snapshot <> v_payload then
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_REQUEST_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing_command.result_snapshot, true,
      v_existing_command.completed_at, null::text;
    return;
  end if;

  if p_severity not in (
      'safety_hazard', 'unavailable', 'degraded', 'consultation'
    ) or p_priority not in ('emergency', 'high', 'normal', 'low')
    or p_decision not in ('rejected', 'remote', 'onsite') then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_INPUT_INVALID'::text;
    return;
  end if;

  select request.* into v_request
  from app.service_requests request
  where request.sandbox_id = p_sandbox_id
    and request.id = p_request_id
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_NOT_FOUND'::text;
    return;
  end if;
  if v_request.status <> 'submitted'
    or exists (
      select 1 from app.service_request_triage_decisions decision
      where decision.sandbox_id = p_sandbox_id
        and decision.request_id = p_request_id
    ) then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_TRIAGE_STATE_INVALID'::text;
    return;
  end if;
  if not exists (
    select 1 from app.service_request_first_responses first_response
    where first_response.sandbox_id = p_sandbox_id
      and first_response.request_id = p_request_id
  ) then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_FIRST_RESPONSE_REQUIRED'::text;
    return;
  end if;
  if v_request.state_version <> p_expected_version then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_VERSION_MISMATCH'::text;
    return;
  end if;

  if v_request.severity = 'safety_hazard'
    and (p_severity <> 'safety_hazard' or p_priority <> 'emergency') then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_SAFETY_DOWNGRADE_FORBIDDEN'::text;
    return;
  end if;
  if v_request.severity <> 'safety_hazard'
    and p_severity = 'safety_hazard' then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_INPUT_INVALID'::text;
    return;
  end if;
  if (p_severity <> v_request.severity and (
      p_severity_override_reason is null
      or length(btrim(p_severity_override_reason)) < 5
      or length(btrim(p_severity_override_reason)) > 600
    )) or (p_severity = v_request.severity
      and nullif(btrim(p_severity_override_reason), '') is not null) then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_OVERRIDE_REASON_REQUIRED'::text;
    return;
  end if;
  if (p_priority <> v_request.priority and (
      p_priority_override_reason is null
      or length(btrim(p_priority_override_reason)) < 5
      or length(btrim(p_priority_override_reason)) > 600
    )) or (p_priority = v_request.priority
      and nullif(btrim(p_priority_override_reason), '') is not null) then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_OVERRIDE_REASON_REQUIRED'::text;
    return;
  end if;

  if p_decision = 'rejected' then
    if p_rejection_reason_code not in (
        'invalid_customer_device_relationship',
        'not_charging_device_after_sales',
        'no_meaningful_content'
      ) or p_rejection_reason_detail is null
      or length(btrim(p_rejection_reason_detail)) < 5
      or length(btrim(p_rejection_reason_detail)) > 600 then
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_REQUEST_REJECTION_REASON_INVALID'::text;
      return;
    end if;
  elsif p_rejection_reason_code is not null
    or nullif(btrim(p_rejection_reason_detail), '') is not null then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_REJECTION_REASON_INVALID'::text;
    return;
  end if;

  if v_request.severity = 'safety_hazard' and p_decision <> 'onsite' then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_REQUEST_FULFILLMENT_PATH_INVALID'::text;
    return;
  end if;

  if p_decision = 'onsite' then
    select work_order.* into v_work_order
    from app.service_work_orders work_order
    where work_order.sandbox_id = p_sandbox_id
      and work_order.request_id = p_request_id;
    if not found then
      perform pg_advisory_xact_lock(hashtextextended(
        p_sandbox_id::text || ':authorization-object-sort', 0
      ));
      v_work_order_object_id := gen_random_uuid();
      v_work_order_reference := 'WO-'
        || to_char(p_now at time zone 'Asia/Shanghai', 'YYYYMMDD')
        || '-' || upper(substr(
          replace(v_work_order_object_id::text, '-', ''), 1, 8
        ));
      select coalesce(max(object.sort_order), 0) + 1 into v_sort_order
      from app.demo_authorization_objects object
      where object.sandbox_id = p_sandbox_id;
      insert into app.demo_authorization_objects (
        sandbox_id, id, object_key, object_type, title, customer_key,
        assigned_identity_key, customer_visible, sort_order
      ) values (
        p_sandbox_id, v_work_order_object_id, v_work_order_reference,
        'work_order', '充电设备现场服务履约', v_request.customer_key,
        'dispatch', true, v_sort_order
      );
      insert into app.service_work_orders (
        sandbox_id, object_id, request_id, reference, status,
        emergency, created_at
      ) values (
        p_sandbox_id, v_work_order_object_id, p_request_id,
        v_work_order_reference, 'pending_dispatch', false, p_now
      ) returning * into v_work_order;
    end if;
  end if;

  update app.service_sla_cycles cycle
  set restoration_stopped_at = case
        when p_decision = 'rejected'
          and cycle.restoration_result is null
          and cycle.restoration_due_at is not null
          then p_now
        else cycle.restoration_stopped_at
      end,
      restoration_result = case
        when p_decision = 'rejected'
          and cycle.restoration_result is null
          and cycle.restoration_due_at is not null
          then case when p_now >= cycle.restoration_due_at
            then 'breached'
            else 'cancelled'
          end
        else cycle.restoration_result
      end
  where cycle.sandbox_id = p_sandbox_id
    and cycle.request_id = p_request_id
    and cycle.cycle_number = (
      select max(latest.cycle_number)
      from app.service_sla_cycles latest
      where latest.sandbox_id = p_sandbox_id
        and latest.request_id = p_request_id
    );
  update app.service_requests request
  set status = case when p_decision = 'rejected'
        then 'rejected' else 'in_progress' end,
      severity = p_severity,
      priority = p_priority,
      state_version = request.state_version + 1
  where request.sandbox_id = p_sandbox_id
    and request.id = p_request_id;
  insert into app.service_request_triage_decisions (
    sandbox_id, request_id, system_severity, system_priority,
    final_severity, final_priority, severity_override_reason,
    priority_override_reason, decision, rejection_reason_code,
    rejection_reason_detail, work_order_id, decided_by_identity_key,
    decided_by_snapshot, decided_at
  ) values (
    p_sandbox_id, p_request_id, v_request.severity, v_request.priority,
    p_severity, p_priority, nullif(btrim(p_severity_override_reason), ''),
    nullif(btrim(p_priority_override_reason), ''), p_decision,
    p_rejection_reason_code, nullif(btrim(p_rejection_reason_detail), ''),
    v_work_order.id, v_identity.identity_key,
    jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ),
    p_now
  );
  insert into app.service_request_timeline_events (
    sandbox_id, request_id, event_key, summary, actor_key, occurred_at
  ) values (
    p_sandbox_id, p_request_id,
    case p_decision
      when 'rejected' then 'service-request-rejected'
      when 'remote' then 'remote-fulfillment-selected'
      else 'onsite-fulfillment-selected'
    end,
    case p_decision
      when 'rejected' then '调度按合法理由拒绝服务请求：'
        || btrim(p_rejection_reason_detail)
      when 'remote' then '调度完成分诊，服务请求进入远程履约路径。'
      else '调度完成分诊，服务请求沿唯一现场工单继续。'
    end,
    v_identity.identity_key, p_now
  );

  v_result := app.dispatch_service_request_detail_json(
    p_sandbox_id,
    p_request_id
  );
  insert into app.service_request_audit_events (
    sandbox_id, request_id, identity_key, role_snapshot, action_key,
    outcome, after_snapshot, correlation_number, occurred_at
  ) values (
    p_sandbox_id, p_request_id, v_identity.identity_key, v_identity.role_key,
    'triage', 'allowed', jsonb_build_object(
      'requestId', p_request_id,
      'stateVersion', v_result #> '{request,stateVersion}',
      'systemSeverity', v_request.severity,
      'systemPriority', v_request.priority,
      'finalSeverity', p_severity,
      'finalPriority', p_priority,
      'severityOverrideReason', nullif(btrim(p_severity_override_reason), ''),
      'priorityOverrideReason', nullif(btrim(p_priority_override_reason), ''),
      'decision', p_decision,
      'rejectionReasonCode', p_rejection_reason_code,
      'workOrderId', v_work_order.id
    ),
    'SRA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
    p_now
  );
  insert into app.service_request_command_records (
    sandbox_id, idempotency_key, identity_key, command_key, payload_snapshot,
    request_id, result_snapshot, existing_active_request, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_identity.identity_key,
    'triage', v_payload, p_request_id, v_result, false, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

revoke all on function app.dispatch_service_request_detail_json(uuid, uuid)
  from public;
revoke all on function app.supersede_triage_on_safety_escalation() from public;
revoke all on function app.enforce_safety_work_order_emergency() from public;
revoke all on function app.correct_safety_escalation_timeline() from public;
revoke all on function app.enrich_safety_supersession_audit() from public;
revoke all on function app.add_service_calendar_minutes(timestamptz, numeric, text)
  from public;
revoke all on function app.service_request_outcome_detail_json(uuid, uuid)
  from public;
revoke all on function app.get_dispatch_service_request_detail(
  uuid, text, uuid, timestamptz
) from public;
revoke all on function app.list_dispatch_triage_queue(
  uuid, text, text, timestamptz
) from public;
revoke all on function app.record_dispatch_service_request_first_response(
  uuid, text, integer, uuid, uuid, integer, text, text, timestamptz
) from public;
revoke all on function app.decide_dispatch_service_request_triage(
  uuid, text, integer, uuid, uuid, integer, text, text, text, text,
  text, text, text, timestamptz
) from public;
grant execute on function app.dispatch_service_request_detail_json(uuid, uuid)
  to weilu_app;
grant execute on function app.add_service_calendar_minutes(
  timestamptz, numeric, text
) to weilu_app;
grant execute on function app.service_request_outcome_detail_json(uuid, uuid)
  to weilu_app;
grant execute on function app.get_dispatch_service_request_detail(
  uuid, text, uuid, timestamptz
) to weilu_app;
grant execute on function app.list_dispatch_triage_queue(
  uuid, text, text, timestamptz
) to weilu_app;
grant execute on function app.record_dispatch_service_request_first_response(
  uuid, text, integer, uuid, uuid, integer, text, text, timestamptz
) to weilu_app;
grant execute on function app.decide_dispatch_service_request_triage(
  uuid, text, integer, uuid, uuid, integer, text, text, text, text,
  text, text, text, timestamptz
) to weilu_app;
