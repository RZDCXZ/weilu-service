alter table app.service_request_command_records
  drop constraint service_request_command_records_command_key_check,
  add constraint service_request_command_records_command_key_check
    check (command_key in ('submit', 'supplement', 'cancel', 'assisted-submit'));

create table app.service_request_supplements (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  request_id uuid not null,
  version integer not null check (version > 0),
  source text not null check (source in ('customer_portal', 'assisted')),
  source_channel text check (
    source_channel is null
    or source_channel in ('simulated_phone', 'simulated_email', 'in_person')
  ),
  report_contact_snapshot jsonb,
  symptoms text[] not null check (cardinality(symptoms) > 0),
  description text not null check (length(description) <= 1200),
  attachment_metadata jsonb not null default '[]'::jsonb check (
    jsonb_typeof(attachment_metadata) = 'array'
  ),
  severity_before text not null check (
    severity_before in ('safety_hazard', 'unavailable', 'degraded', 'consultation')
  ),
  severity_after text not null check (
    severity_after in ('safety_hazard', 'unavailable', 'degraded', 'consultation')
  ),
  submitted_by_identity_key text not null,
  submitted_by_snapshot jsonb not null,
  submitted_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_request_supplements_request_version_unique
    unique (sandbox_id, request_id, version),
  constraint service_request_supplements_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint service_request_supplements_identity_fk
    foreign key (sandbox_id, submitted_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint service_request_supplements_origin_shape check (
    (
      source = 'customer_portal'
      and source_channel is null
      and report_contact_snapshot is null
    ) or (
      source = 'assisted'
      and source_channel is not null
      and report_contact_snapshot is not null
    )
  )
);

alter table app.service_request_supplements enable row level security;
alter table app.service_request_supplements force row level security;
create policy service_request_supplements_current_sandbox
  on app.service_request_supplements
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

revoke all on app.service_request_supplements from public;
grant select, insert on app.service_request_supplements to weilu_app;

create function app.mirror_service_request_safety_supplement()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
begin
  perform set_config(
    'app.active_safety_supplement_request_id',
    new.request_id::text,
    true
  );
  select identity.* into strict v_identity
  from app.sandbox_role_presets identity
  where identity.sandbox_id = new.sandbox_id
    and identity.identity_key = new.reported_by_identity_key;

  insert into app.service_request_supplements (
    sandbox_id, id, request_id, version, source, symptoms, description,
    attachment_metadata, severity_before, severity_after,
    submitted_by_identity_key, submitted_by_snapshot, submitted_at
  ) values (
    new.sandbox_id, new.id, new.request_id,
    coalesce((
      select max(supplement.version) + 1
      from app.service_request_supplements supplement
      where supplement.sandbox_id = new.sandbox_id
        and supplement.request_id = new.request_id
    ), 1),
    'customer_portal', new.symptoms, new.description,
    new.attachment_metadata, new.previous_severity, 'safety_hazard',
    new.reported_by_identity_key,
    jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ),
    new.reported_at
  ) on conflict (sandbox_id, id) do nothing;
  return new;
end
$$;

insert into app.service_request_supplements (
  sandbox_id, id, request_id, version, source, symptoms, description,
  attachment_metadata, severity_before, severity_after,
  submitted_by_identity_key, submitted_by_snapshot, submitted_at
)
select supplement.sandbox_id, supplement.id, supplement.request_id, 1,
  'customer_portal', supplement.symptoms, supplement.description,
  supplement.attachment_metadata, supplement.previous_severity,
  'safety_hazard', supplement.reported_by_identity_key,
  jsonb_build_object(
    'identityKey', identity.identity_key,
    'displayName', identity.display_name,
    'role', identity.role_key
  ),
  supplement.reported_at
from app.service_request_safety_supplements supplement
join app.sandbox_role_presets identity
  on identity.sandbox_id = supplement.sandbox_id
 and identity.identity_key = supplement.reported_by_identity_key
on conflict (sandbox_id, id) do nothing;

create trigger mirror_service_request_safety_supplement
after insert on app.service_request_safety_supplements
for each row execute function app.mirror_service_request_safety_supplement();

alter table app.service_requests
  drop constraint service_requests_status_check,
  add constraint service_requests_status_check check (
    status in (
      'submitted', 'triage', 'in_progress', 'waiting_acceptance',
      'cancellation_pending', 'resolved', 'rejected', 'cancelled'
    )
  );

create function app.keep_service_request_original_attachments()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  new.attachment_metadata := old.attachment_metadata;
  return new;
end
$$;

create trigger keep_service_request_original_attachments
before update of attachment_metadata on app.service_requests
for each row execute function app.keep_service_request_original_attachments();

create function app.derive_service_request_severity(p_symptoms text[])
returns text
language sql
immutable
parallel safe
return case
  when p_symptoms && array[
    'burning_smell', 'smoke', 'abnormal_heat'
  ]::text[] then 'safety_hazard'
  when p_symptoms && array[
    'charging_stopped', 'power_loss'
  ]::text[] then 'unavailable'
  when p_symptoms && array[
    'intermittent_charging', 'unusual_noise', 'visible_damage',
    'connector_problem'
  ]::text[] then 'degraded'
  else 'consultation'
end;

create function app.service_request_priority_for_severity(p_severity text)
returns text
language sql
immutable
parallel safe
return case p_severity
  when 'safety_hazard' then 'emergency'
  when 'unavailable' then 'high'
  when 'degraded' then 'normal'
  else 'low'
end;

create function app.escalate_service_request_severity(
  p_current_severity text,
  p_observed_severity text
)
returns text
language sql
immutable
parallel safe
return case
  when p_current_severity = 'safety_hazard'
    or p_observed_severity = 'safety_hazard' then 'safety_hazard'
  when p_current_severity = 'unavailable'
    or p_observed_severity = 'unavailable' then 'unavailable'
  when p_current_severity = 'degraded'
    or p_observed_severity = 'degraded' then 'degraded'
  else 'consultation'
end;
alter table app.service_requests
  add column submission_source text not null default 'customer_portal' check (
    submission_source in ('customer_portal', 'assisted')
  ),
  add column source_channel text check (
    source_channel is null
    or source_channel in ('simulated_phone', 'simulated_email', 'in_person')
  ),
  add column recorded_by_snapshot jsonb,
  add constraint service_requests_origin_shape check (
    (
      submission_source = 'customer_portal'
      and source_channel is null
      and recorded_by_snapshot is null
    ) or (
      submission_source = 'assisted'
      and source_channel is not null
      and recorded_by_snapshot is not null
    )
  );
drop index app.service_requests_one_active_per_device_idx;
create unique index service_requests_one_active_per_device_idx
  on app.service_requests (sandbox_id, device_id)
  where status in (
    'submitted', 'triage', 'in_progress', 'waiting_acceptance',
    'cancellation_pending'
  );

-- Preserve the ticket-13 workspace projection while extending its active set.
-- The wrapper keeps this migration forward-only and avoids changing an applied
-- migration solely to surface the new cancellation-pending status.
alter function app.list_customer_service_request_workspace(uuid, text, timestamptz)
  rename to list_customer_service_request_workspace_v1;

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
  v_workspace := app.list_customer_service_request_workspace_v1(
    p_sandbox_id,
    p_session_token_hash,
    p_as_of
  );

  return jsonb_set(
    v_workspace,
    '{devices}',
    coalesce((
      select jsonb_agg(
        case
          when jsonb_typeof(entry.device -> 'activeRequest') = 'object'
            then entry.device
          when pending_request.id is not null
            then jsonb_set(
              entry.device,
              '{activeRequest}',
              jsonb_build_object(
                'id', pending_request.id,
                'reference', pending_request.reference,
                'status', pending_request.status,
                'severity', pending_request.severity,
                'acceptedAt', pending_request.accepted_at
              )
            )
          else entry.device
        end
        order by entry.position
      )
      from jsonb_array_elements(v_workspace -> 'devices')
        with ordinality as entry(device, position)
      left join lateral (
        select request.*
        from app.service_requests request
        where request.sandbox_id = p_sandbox_id
          and request.device_id = (entry.device ->> 'id')::uuid
          and request.status = 'cancellation_pending'
        limit 1
      ) pending_request on true
    ), '[]'::jsonb)
  );
end
$$;

revoke all on function app.list_customer_service_request_workspace(uuid, text, timestamptz)
  from public;
grant execute on function app.list_customer_service_request_workspace(uuid, text, timestamptz)
  to weilu_app;

alter table app.service_sla_cycles
  add column response_stopped_at timestamptz,
  add column restoration_stopped_at timestamptz,
  add column response_result text check (
    response_result is null or response_result in ('met', 'breached', 'cancelled')
  ),
  add column restoration_result text check (
    restoration_result is null
    or restoration_result in ('met', 'breached', 'cancelled')
  );

create function app.keep_original_sla_cycle_on_safety_supplement()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  if new.cycle_number > 1
    and nullif(current_setting(
      'app.active_safety_supplement_request_id', true
    ), '')::uuid = new.request_id then
    return null;
  end if;
  return new;
end
$$;

create trigger keep_original_sla_cycle_on_safety_supplement
before insert on app.service_sla_cycles
for each row execute function app.keep_original_sla_cycle_on_safety_supplement();

create function app.redact_legacy_service_request_safety_audit()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_supplement app.service_request_supplements%rowtype;
begin
  if new.action_key = 'submit' then
    new.after_snapshot := jsonb_build_object(
      'requestId', new.request_id,
      'stateVersion', new.after_snapshot #> '{request,stateVersion}',
      'status', new.after_snapshot #> '{request,status}',
      'severity', new.after_snapshot #> '{request,severity}',
      'submissionSource', coalesce(
        new.after_snapshot #> '{request,origin,type}',
        '"customer_portal"'::jsonb
      )
    );
    return new;
  end if;
  if new.action_key <> 'escalate-safety' then
    return new;
  end if;
  select supplement.* into strict v_supplement
  from app.service_request_supplements supplement
  where supplement.sandbox_id = new.sandbox_id
    and supplement.request_id = new.request_id
  order by supplement.version desc
  limit 1;
  new.after_snapshot := jsonb_build_object(
    'requestId', new.request_id,
    'stateVersion', new.after_snapshot #> '{request,stateVersion}',
    'supplementVersion', v_supplement.version,
    'severityBefore', v_supplement.severity_before,
    'severityAfter', v_supplement.severity_after
  );
  return new;
end
$$;

create trigger redact_legacy_service_request_safety_audit
before insert on app.service_request_audit_events
for each row execute function app.redact_legacy_service_request_safety_audit();

create function app.correct_legacy_safety_supplement_notification()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  if new.event_key = 'safety-hazard-accepted'
    and new.recipient_identity_key = 'supervisor'
    and new.body like '%响应 SLA 已重算%' then
    new.body := replace(
      new.body,
      '响应 SLA 已重算',
      '原受理 SLA 承诺保持不变，请立即处置'
    );
  end if;
  return new;
end
$$;

create trigger correct_legacy_safety_supplement_notification
before insert on app.service_notification_outbox
for each row execute function app.correct_legacy_safety_supplement_notification();

create table app.service_request_parts_responsibilities (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  request_id uuid not null,
  reference text not null check (length(btrim(reference)) between 1 and 120),
  issued_quantity integer not null check (issued_quantity > 0),
  recorded_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_request_parts_responsibilities_request_reference_unique
    unique (sandbox_id, request_id, reference),
  constraint service_request_parts_responsibilities_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade
);

alter table app.service_request_parts_responsibilities enable row level security;
alter table app.service_request_parts_responsibilities force row level security;
create policy service_request_parts_responsibilities_current_sandbox
  on app.service_request_parts_responsibilities
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
revoke all on app.service_request_parts_responsibilities from public;
grant select, insert on app.service_request_parts_responsibilities
  to weilu_app;

create table app.service_request_parts_reconciliation_entries (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  responsibility_id uuid not null,
  disposition text not null check (
    disposition in (
      'used', 'return_accepted', 'write_off_approved', 'compensation'
    )
  ),
  quantity_delta integer not null check (quantity_delta <> 0),
  reference text not null check (length(btrim(reference)) between 1 and 120),
  recorded_by_identity_key text not null,
  recorded_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_request_parts_reconciliation_entries_reference_unique
    unique (sandbox_id, responsibility_id, reference),
  constraint service_request_parts_reconciliation_entries_responsibility_fk
    foreign key (sandbox_id, responsibility_id)
    references app.service_request_parts_responsibilities (sandbox_id, id)
    on delete cascade,
  constraint service_request_parts_reconciliation_entries_actor_fk
    foreign key (sandbox_id, recorded_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint service_request_parts_reconciliation_entries_quantity_shape check (
    disposition = 'compensation' or quantity_delta > 0
  )
);

alter table app.service_request_parts_reconciliation_entries
  enable row level security;
alter table app.service_request_parts_reconciliation_entries
  force row level security;
create policy service_request_parts_reconciliation_entries_current_sandbox
  on app.service_request_parts_reconciliation_entries
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
revoke all on app.service_request_parts_reconciliation_entries from public;
grant select, insert on app.service_request_parts_reconciliation_entries
  to weilu_app;

create function app.validate_service_request_parts_reconciliation_entry()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_issued_quantity integer;
  v_reconciled_quantity integer;
begin
  select responsibility.issued_quantity into strict v_issued_quantity
  from app.service_request_parts_responsibilities responsibility
  where responsibility.sandbox_id = new.sandbox_id
    and responsibility.id = new.responsibility_id
  for update;
  select coalesce(sum(entry.quantity_delta), 0)
  into v_reconciled_quantity
  from app.service_request_parts_reconciliation_entries entry
  where entry.sandbox_id = new.sandbox_id
    and entry.responsibility_id = new.responsibility_id;
  v_reconciled_quantity := v_reconciled_quantity + new.quantity_delta;
  if v_reconciled_quantity < 0 or v_reconciled_quantity > v_issued_quantity then
    raise exception using errcode = 'P0001',
      message = 'WEILU_SERVICE_REQUEST_PARTS_RECONCILIATION_INVALID';
  end if;
  return new;
end
$$;

create trigger validate_service_request_parts_reconciliation_entry
before insert on app.service_request_parts_reconciliation_entries
for each row
execute function app.validate_service_request_parts_reconciliation_entry();

create table app.service_request_cancellations (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  request_id uuid not null,
  status text not null check (status in ('completed', 'pending')),
  reason text not null check (length(btrim(reason)) between 5 and 600),
  blockers text[] not null default '{}'::text[] check (
    blockers <@ array[
      'safety_disposition', 'field_work', 'parts_reconciliation'
    ]::text[]
  ),
  requested_by_identity_key text not null,
  requested_by_snapshot jsonb not null,
  requested_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_request_cancellations_request_unique
    unique (sandbox_id, request_id),
  constraint service_request_cancellations_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint service_request_cancellations_identity_fk
    foreign key (sandbox_id, requested_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
);

alter table app.service_request_cancellations enable row level security;
alter table app.service_request_cancellations force row level security;
create policy service_request_cancellations_current_sandbox
  on app.service_request_cancellations
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
revoke all on app.service_request_cancellations from public;
grant select, insert on app.service_request_cancellations to weilu_app;

create function app.list_assisted_service_request_options(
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

  return jsonb_build_object(
    'asOf', p_as_of,
    'identity', jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ),
    'channels', jsonb_build_array(
      jsonb_build_object('value', 'simulated_phone', 'label', '模拟电话'),
      jsonb_build_object('value', 'simulated_email', 'label', '模拟邮件'),
      jsonb_build_object('value', 'in_person', 'label', '现场代录')
    ),
    'devices', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', device.id,
          'ordinal', device.ordinal,
          'customerKey', device.customer_key,
          'customerName', customer.display_name,
          'siteId', device.site_id,
          'siteName', site.name,
          'productModel', device.product_model,
          'serialNumber', device.serial_number,
          'location', device.location,
          'status', device.status,
          'activeRequest', case when active_request.id is null then null else
            jsonb_build_object(
              'id', active_request.id,
              'reference', active_request.reference,
              'stateVersion', active_request.state_version,
              'status', active_request.status,
              'severity', active_request.severity
            )
          end
        ) order by customer.display_name, site.name, device.ordinal
      )
      from (
        select source.*,
          row_number() over (
            partition by source.customer_key
            order by source.registered_at, source.id
          ) as ordinal
        from app.installation_devices source
        where source.sandbox_id = p_sandbox_id
      ) device
      join app.installation_projects project
        on project.sandbox_id = device.sandbox_id
       and project.id = device.project_id
       and project.status = 'completed'
      join app.demo_customers customer
        on customer.sandbox_id = device.sandbox_id
       and customer.customer_key = device.customer_key
      join app.crm_customer_sites site
        on site.sandbox_id = device.sandbox_id
       and site.id = device.site_id
       and site.customer_key = device.customer_key
      left join lateral (
        select request.*
        from app.service_requests request
        where request.sandbox_id = device.sandbox_id
          and request.device_id = device.id
          and request.status in (
            'submitted', 'triage', 'in_progress', 'waiting_acceptance',
            'cancellation_pending'
          )
        limit 1
      ) active_request on true
      where device.customer_key is not null
        and device.status <> 'pending_acceptance'
    ), '[]'::jsonb),
    'contacts', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', contact.id,
          'customerKey', contact.customer_key,
          'displayName', contact.display_name,
          'phone', contact.phone,
          'email', contact.email,
          'title', contact.title
        ) order by contact.customer_key, contact.created_at, contact.id
      )
      from app.crm_customer_contacts contact
      where contact.sandbox_id = p_sandbox_id
        and exists (
          select 1
          from app.installation_devices device
          join app.installation_projects project
            on project.sandbox_id = device.sandbox_id
           and project.id = device.project_id
           and project.status = 'completed'
          where device.sandbox_id = contact.sandbox_id
            and device.customer_key = contact.customer_key
            and device.status <> 'pending_acceptance'
        )
    ), '[]'::jsonb)
  );
end
$$;

create or replace function app.service_request_detail_json(
  p_sandbox_id uuid,
  p_request_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'request', jsonb_build_object(
      'id', request.id,
      'reference', request.reference,
      'stateVersion', request.state_version,
      'status', request.status,
      'severity', request.severity,
      'priority', request.priority,
      'symptoms', to_jsonb(request.symptoms),
      'description', request.description,
      'attachments', request.attachment_metadata,
      'contactSnapshot', request.contact_snapshot,
      'origin', jsonb_build_object(
        'type', request.submission_source,
        'channel', request.source_channel,
        'recordedBy', request.recorded_by_snapshot
      ),
      'acceptedAt', request.accepted_at
    ),
    'supplements', coalesce(supplements.payload, '[]'::jsonb),
    'safetySupplement', case when safety_supplement.id is null then null else
      jsonb_build_object(
        'id', safety_supplement.id,
        'previousSeverity', safety_supplement.previous_severity,
        'symptoms', to_jsonb(safety_supplement.symptoms),
        'description', safety_supplement.description,
        'attachments', safety_supplement.attachment_metadata,
        'reportedByIdentityKey', safety_supplement.reported_by_identity_key,
        'reportedAt', safety_supplement.reported_at,
        'immutable', true
      )
    end,
    'device', jsonb_build_object(
      'id', device.id,
      'productModel', device.product_model,
      'serialNumber', device.serial_number,
      'location', device.location,
      'status', device.status,
      'remotePowerState', 'unknown'
    ),
    'entitlementSnapshot', app.service_entitlement_snapshot_json(
      request.sandbox_id,
      sla.entitlement_snapshot_id
    ) || jsonb_build_object('repairCostResponsibility', 'pending_diagnosis'),
    'sla', jsonb_build_object(
      'cycleNumber', sla.cycle_number,
      'responseTargetMinutes', sla.response_target_minutes,
      'restorationTargetMinutes', sla.restoration_target_minutes,
      'appliedCalendarVersion', sla.applied_calendar_version,
      'startedAt', sla.started_at,
      'responseStartedAt', sla.response_started_at,
      'restorationStartedAt', sla.restoration_started_at,
      'responseDueAt', sla.response_due_at,
      'restorationDueAt', sla.restoration_due_at,
      'responseStoppedAt', sla.response_stopped_at,
      'restorationStoppedAt', sla.restoration_stopped_at,
      'responseResult', sla.response_result,
      'restorationResult', sla.restoration_result
    ),
    'safetyHazard', case when hazard.id is null then null else jsonb_build_object(
      'id', hazard.id,
      'hazardType', hazard.hazard_type,
      'status', hazard.status,
      'recordedAt', hazard.recorded_at
    ) end,
    'workOrder', case when work_order.id is null then null else jsonb_build_object(
      'id', work_order.id,
      'reference', work_order.reference,
      'status', work_order.status,
      'emergency', work_order.emergency,
      'currentEngineer', null,
      'nextVisit', null
    ) end,
    'cancellation', case when cancellation.id is null then null else
      jsonb_build_object(
        'id', cancellation.id,
        'status', cancellation.status,
        'reason', cancellation.reason,
        'blockers', to_jsonb(cancellation.blockers),
        'requestedBy', cancellation.requested_by_snapshot,
        'requestedAt', cancellation.requested_at
      )
    end,
    'fulfillmentResult', case
      when cancellation.status = 'completed' then jsonb_build_object(
        'type', 'customer_cancelled',
        'final', true,
        'recordedAt', cancellation.requested_at
      )
      else null
    end,
    'customerConfirmation', case
      when cancellation.status = 'completed' then jsonb_build_object(
        'result', 'not_applicable'
      )
      else null
    end,
    'safetyGuidance', case when request.severity <> 'safety_hazard' then null else
      jsonb_build_object(
        'title', '立即停止使用并远离设备',
        'steps', jsonb_build_array(
          '停止充电，不要再次操作设备或充电枪。',
          '如现场出现烟火、强烈异味或人员不适，请撤离并联系消防急救。',
          '等待具备条件的专业人员检查并记录物理隔离。'
        ),
        'deviceMarkedInactivePendingInspection',
          device.status = 'inactive_pending_inspection',
        'remoteDisconnectionClaimed', false,
        'boundary', case when device.status = 'retired'
          then '设备保持退役状态；系统没有声称已经远程断电。'
          else '停用待检不代表设备已经远程断电。'
        end
      )
    end,
    'timeline', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', event.id,
          'eventKey', event.event_key,
          'summary', event.summary,
          'actorKey', event.actor_key,
          'occurredAt', event.occurred_at
        ) order by event.occurred_at, event.id
      )
      from app.service_request_timeline_events event
      where event.sandbox_id = request.sandbox_id
        and event.request_id = request.id
        and event.customer_visible
    ), '[]'::jsonb)
  )
  from app.service_requests request
  join app.installation_devices device
    on device.sandbox_id = request.sandbox_id
   and device.id = request.device_id
  join lateral (
    select cycle.*
    from app.service_sla_cycles cycle
    where cycle.sandbox_id = request.sandbox_id
      and cycle.request_id = request.id
    order by cycle.cycle_number desc
    limit 1
  ) sla on true
  left join app.service_request_safety_supplements safety_supplement
    on safety_supplement.sandbox_id = request.sandbox_id
   and safety_supplement.request_id = request.id
  left join lateral (
    select jsonb_agg(
      jsonb_build_object(
        'id', supplement.id,
        'version', supplement.version,
        'source', supplement.source,
        'sourceChannel', supplement.source_channel,
        'reportContactSnapshot', supplement.report_contact_snapshot,
        'symptoms', to_jsonb(supplement.symptoms),
        'description', supplement.description,
        'attachments', supplement.attachment_metadata,
        'severityBefore', supplement.severity_before,
        'severityAfter', supplement.severity_after,
        'submittedBy', supplement.submitted_by_snapshot,
        'submittedAt', supplement.submitted_at,
        'immutable', true
      ) order by supplement.version
    ) as payload
    from app.service_request_supplements supplement
    where supplement.sandbox_id = request.sandbox_id
      and supplement.request_id = request.id
  ) supplements on true
  left join app.service_safety_hazards hazard
    on hazard.sandbox_id = request.sandbox_id
   and hazard.request_id = request.id
  left join app.service_work_orders work_order
    on work_order.sandbox_id = request.sandbox_id
   and work_order.request_id = request.id
  left join app.service_request_cancellations cancellation
    on cancellation.sandbox_id = request.sandbox_id
   and cancellation.request_id = request.id
  where request.sandbox_id = p_sandbox_id
    and request.id = p_request_id
$$;

create type app.service_request_safety_fact_source as enum (
  'customer_supplement',
  'assisted_supplement',
  'assisted_initial'
);
revoke all on type app.service_request_safety_fact_source from public;
grant usage on type app.service_request_safety_fact_source to weilu_app;

create function app.ensure_service_request_safety_facts(
  p_sandbox_id uuid,
  p_request_id uuid,
  p_actor_identity_key text,
  p_source app.service_request_safety_fact_source,
  p_now timestamptz
)
returns void
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_request app.service_requests%rowtype;
  v_device app.installation_devices%rowtype;
  v_work_order_object_id uuid;
  v_work_order_reference text;
  v_sort_order integer;
  v_retired_safety_summary text;
  v_active_safety_summary text;
  v_work_order_summary text;
  v_dispatch_title text;
  v_dispatch_body text;
  v_supervisor_body text;
begin
  if p_source = 'assisted_initial' then
    v_retired_safety_summary :=
      '系统根据协助报修信息识别安全危险；设备保持退役状态，且没有声称远程断电。';
    v_active_safety_summary :=
      '系统根据协助报修信息识别安全危险；设备标为停用待检，不代表远程断电。';
    v_work_order_summary :=
      '紧急工单已形成，等待调度安排具备资格的工程师到场。';
    v_dispatch_title := '新的协助报修安全危险';
    v_dispatch_body := ' 已受理，请立即分诊并安排现场处置。';
    v_supervisor_body := ' 已通过协助报修受理，响应 SLA 已启动。';
  elsif p_source = 'assisted_supplement' then
    v_retired_safety_summary :=
      '调度根据客户新增报告记录安全危险；设备保持退役状态，且没有声称远程断电。';
    v_active_safety_summary :=
      '调度根据客户新增报告记录安全危险；设备标为停用待检，不代表远程断电。';
    v_work_order_summary :=
      '原服务请求已升级并形成紧急工单，等待调度安排现场处置。';
    v_dispatch_title := '协助报修补充安全危险';
    v_dispatch_body := ' 已升级，请立即分诊并安排现场处置。';
    v_supervisor_body :=
      ' 已升级为安全危险；原受理 SLA 承诺保持不变，请立即处置。';
  else
    v_retired_safety_summary :=
      '客户补充安全症状；系统记录危险，设备保持退役状态，且没有声称远程断电。';
    v_active_safety_summary :=
      '客户补充安全症状；系统记录危险并标为停用待检，不代表远程断电。';
    v_work_order_summary :=
      '原服务请求已升级并形成紧急工单，等待调度安排现场处置。';
    v_dispatch_title := '服务请求补充安全危险';
    v_dispatch_body := ' 已升级，请立即分诊并安排现场处置。';
    v_supervisor_body :=
      ' 已升级为安全危险；原受理 SLA 承诺保持不变，请立即处置。';
  end if;

  select request.* into strict v_request
  from app.service_requests request
  where request.sandbox_id = p_sandbox_id
    and request.id = p_request_id;
  select device.* into strict v_device
  from app.installation_devices device
  where device.sandbox_id = p_sandbox_id
    and device.id = v_request.device_id;

  if v_device.status <> 'retired' then
    update app.installation_devices device
    set status = 'inactive_pending_inspection'
    where device.sandbox_id = p_sandbox_id
      and device.id = v_request.device_id;
  end if;
  insert into app.service_safety_hazards (
    sandbox_id, request_id, device_id, hazard_type, status, recorded_at
  ) values (
    p_sandbox_id, p_request_id, v_request.device_id,
    'electrical_fire_risk', 'open', p_now
  ) on conflict (sandbox_id, request_id) do nothing;

  if not exists (
    select 1 from app.service_work_orders work_order
    where work_order.sandbox_id = p_sandbox_id
      and work_order.request_id = p_request_id
  ) then
    perform pg_advisory_xact_lock(
      hashtextextended(p_sandbox_id::text || ':authorization-object-sort', 0)
    );
    select object.id, object.object_key
    into v_work_order_object_id, v_work_order_reference
    from app.demo_authorization_objects object
    where object.sandbox_id = p_sandbox_id
      and object.id = app.demo_seed_uuid(p_sandbox_id, 'work-order-primary')
      and v_request.object_id = app.demo_seed_uuid(
        p_sandbox_id,
        'service-request-primary'
      )
      and not exists (
        select 1 from app.service_work_orders work_order
        where work_order.sandbox_id = object.sandbox_id
          and work_order.object_id = object.id
      );
    if v_work_order_object_id is null then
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
        'work_order', '安全危险现场履约', v_request.customer_key,
        'dispatch', true, v_sort_order
      );
    end if;
    insert into app.service_work_orders (
      sandbox_id, object_id, request_id, reference, status,
      emergency, created_at
    ) values (
      p_sandbox_id, v_work_order_object_id, p_request_id,
      v_work_order_reference, 'pending_dispatch', true, p_now
    ) on conflict (sandbox_id, request_id) do nothing;
  end if;

  insert into app.service_request_timeline_events (
    sandbox_id, request_id, event_key, summary, actor_key, occurred_at
  ) values
    (
      p_sandbox_id, p_request_id, 'safety-hazard-recorded',
      case when v_device.status = 'retired'
        then v_retired_safety_summary else v_active_safety_summary end,
      p_actor_identity_key, p_now
    ),
    (
      p_sandbox_id, p_request_id, 'emergency-work-order-created',
      v_work_order_summary,
      p_actor_identity_key, p_now
    );
  insert into app.service_notification_outbox (
    sandbox_id, request_id, event_key, recipient_identity_key,
    title, body, created_at
  ) values
    (
      p_sandbox_id, p_request_id, 'safety-hazard-accepted', 'dispatch',
      v_dispatch_title,
      v_request.reference || v_dispatch_body,
      p_now
    ),
    (
      p_sandbox_id, p_request_id, 'safety-hazard-accepted', 'supervisor',
      '安全危险需要主管关注',
      v_request.reference || v_supervisor_body,
      p_now
    )
  on conflict (
    sandbox_id, request_id, event_key, recipient_identity_key
  ) do nothing;
end
$$;

create function app.add_customer_service_request_supplement(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_request_id uuid,
  p_expected_version integer,
  p_symptoms text[],
  p_description text,
  p_attachments jsonb,
  p_now timestamptz
)
returns table (
  result_snapshot jsonb,
  replayed boolean,
  existing_active_request boolean,
  completed_at timestamptz,
  error_code text
)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_portal_user app.customer_portal_users%rowtype;
  v_membership app.customer_portal_memberships%rowtype;
  v_request app.service_requests%rowtype;
  v_existing_command app.service_request_command_records%rowtype;
  v_payload jsonb;
  v_observed_severity text;
  v_next_severity text;
  v_next_priority text;
  v_supplement_id uuid := gen_random_uuid();
  v_supplement_version integer;
  v_attachment_metadata jsonb;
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
      return query select null::jsonb, false, false, p_now,
        'WEILU_IDENTITY_REVISION_MISMATCH'::text;
    else
      return query select null::jsonb, false, false, p_now,
        'WEILU_SANDBOX_SESSION_INVALID'::text;
    end if;
    return;
  end if;

  v_payload := jsonb_build_object(
    'requestId', p_request_id,
    'expectedVersion', p_expected_version,
    'symptoms', to_jsonb(p_symptoms),
    'description', p_description,
    'attachments', case when jsonb_typeof(p_attachments) = 'array' then (
      select coalesce(
        jsonb_agg(attachment - 'contentBase64' order by attachment_index),
        '[]'::jsonb
      )
      from jsonb_array_elements(p_attachments) with ordinality
        as item(attachment, attachment_index)
    ) else p_attachments end
  );
  if v_identity.identity_key not in ('customer_admin', 'customer_operator') then
    return query select null::jsonb, false, false, p_now,
      'WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  select membership.* into v_membership
  from app.customer_portal_memberships membership
  join app.customer_portal_users portal_user
    on portal_user.sandbox_id = membership.sandbox_id
   and portal_user.id = membership.portal_user_id
  where membership.sandbox_id = p_sandbox_id
    and membership.status = 'active'
    and portal_user.identity_key = v_identity.identity_key;
  if not found then
    return query select null::jsonb, false, false, p_now,
      'WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  select portal_user.* into strict v_portal_user
  from app.customer_portal_users portal_user
  where portal_user.sandbox_id = v_membership.sandbox_id
    and portal_user.id = v_membership.portal_user_id;

  select command.* into v_existing_command
  from app.service_request_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing_command.identity_key <> v_identity.identity_key
      or v_existing_command.command_key <> 'supplement'
      or v_existing_command.payload_snapshot <> v_payload then
      return query select null::jsonb, false, false, p_now,
        'WEILU_SERVICE_REQUEST_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing_command.result_snapshot, true, false,
      v_existing_command.completed_at, null::text;
    return;
  end if;

  if cardinality(p_symptoms) < 1
    or array_position(p_symptoms, null) is not null
    or not p_symptoms <@ array[
      'burning_smell', 'smoke', 'abnormal_heat', 'charging_stopped',
      'power_loss', 'intermittent_charging', 'unusual_noise', 'visible_damage',
      'connector_problem', 'other'
    ]::text[]
    or length(p_description) > 1200
    or jsonb_typeof(p_attachments) <> 'array'
    or jsonb_array_length(p_attachments) > 3 then
    return query select null::jsonb, false, false, p_now,
      'WEILU_SERVICE_REQUEST_INPUT_INVALID'::text;
    return;
  end if;

  select request.* into v_request
  from app.service_requests request
  where request.sandbox_id = p_sandbox_id
    and request.id = p_request_id
    and request.customer_key = v_membership.customer_key
    and request.status in ('submitted', 'triage', 'in_progress', 'waiting_acceptance')
  for update;
  if not found then
    return query select null::jsonb, false, false, p_now,
      'WEILU_SERVICE_REQUEST_NOT_FOUND'::text;
    return;
  end if;
  if v_request.state_version <> p_expected_version then
    return query select null::jsonb, false, false, p_now,
      'WEILU_SERVICE_REQUEST_VERSION_MISMATCH'::text;
    return;
  end if;

  v_observed_severity := app.derive_service_request_severity(p_symptoms);
  v_next_severity := app.escalate_service_request_severity(
    v_request.severity,
    v_observed_severity
  );
  v_next_priority := app.service_request_priority_for_severity(v_next_severity);
  select coalesce(max(supplement.version), 0) + 1
  into v_supplement_version
  from app.service_request_supplements supplement
  where supplement.sandbox_id = p_sandbox_id
    and supplement.request_id = p_request_id;
  select coalesce(jsonb_agg(
    (attachment - 'contentBase64') || jsonb_build_object(
      'id', generated.attachment_id,
      'visibility', 'private',
      'immutable', true,
      'downloadUrl', '/api/service-requests/' || p_request_id::text
        || '/attachments/' || generated.attachment_id::text
    ) order by attachment_index
  ), '[]'::jsonb) into v_attachment_metadata
  from jsonb_array_elements(p_attachments) with ordinality
    as item(attachment, attachment_index)
  cross join lateral (
    select gen_random_uuid() as attachment_id where attachment_index > 0
  ) generated;

  insert into app.service_request_supplements (
    sandbox_id, id, request_id, version, source, symptoms, description,
    attachment_metadata, severity_before, severity_after,
    submitted_by_identity_key, submitted_by_snapshot, submitted_at
  ) values (
    p_sandbox_id, v_supplement_id, p_request_id, v_supplement_version,
    'customer_portal', p_symptoms, p_description, v_attachment_metadata,
    v_request.severity, v_next_severity, v_identity.identity_key,
    jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ),
    p_now
  );
  insert into app.service_request_attachments (
    sandbox_id, id, request_id, name, media_type, size_bytes, sha256,
    file_bytes, sanitized, metadata_removed, created_at
  )
  select p_sandbox_id, (metadata.attachment->>'id')::uuid, p_request_id,
    source.attachment->>'name', source.attachment->>'mediaType',
    (source.attachment->>'sizeBytes')::integer,
    source.attachment->>'sha256',
    decode(source.attachment->>'contentBase64', 'base64'),
    (source.attachment->>'sanitized')::boolean,
    (source.attachment->>'metadataRemoved')::boolean,
    p_now
  from jsonb_array_elements(p_attachments) with ordinality
    as source(attachment, attachment_index)
  join jsonb_array_elements(v_attachment_metadata) with ordinality
    as metadata(attachment, attachment_index)
    using (attachment_index);

  update app.service_requests request
  set state_version = request.state_version + 1,
      severity = v_next_severity,
      priority = v_next_priority
  where request.sandbox_id = p_sandbox_id and request.id = p_request_id;
  if v_request.severity <> 'safety_hazard'
    and v_next_severity = 'safety_hazard' then
    perform app.ensure_service_request_safety_facts(
      p_sandbox_id,
      p_request_id,
      v_identity.identity_key,
      'customer_supplement',
      p_now
    );
  end if;
  insert into app.service_request_timeline_events (
    sandbox_id, request_id, event_key, summary, actor_key, occurred_at
  ) values (
    p_sandbox_id, p_request_id, 'customer-supplement-added',
    '客户追加了新的症状、说明或证据；原始报告保持不变。',
    v_identity.identity_key, p_now
  );
  v_result := app.service_request_detail_json(p_sandbox_id, p_request_id);
  insert into app.service_request_audit_events (
    sandbox_id, request_id, identity_key, role_snapshot, action_key,
    outcome, after_snapshot, correlation_number, occurred_at
  ) values (
    p_sandbox_id, p_request_id, v_identity.identity_key, v_identity.role_key,
    'supplement', 'allowed', jsonb_build_object(
      'requestId', p_request_id,
      'stateVersion', v_result #> '{request,stateVersion}',
      'supplementVersion', v_supplement_version,
      'severityBefore', v_request.severity,
      'severityAfter', v_next_severity
    ),
    'SRA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
    p_now
  );
  insert into app.service_request_command_records (
    sandbox_id, idempotency_key, identity_key, command_key, payload_snapshot,
    request_id, result_snapshot, existing_active_request, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_identity.identity_key, 'supplement',
    v_payload, p_request_id, v_result, false, p_now
  );
  return query select v_result, false, false, p_now, null::text;
end
$$;

create function app.request_customer_service_request_cancellation(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_request_id uuid,
  p_expected_version integer,
  p_reason text,
  p_now timestamptz
)
returns table (
  result_snapshot jsonb,
  replayed boolean,
  existing_active_request boolean,
  completed_at timestamptz,
  error_code text
)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_membership app.customer_portal_memberships%rowtype;
  v_request app.service_requests%rowtype;
  v_existing_command app.service_request_command_records%rowtype;
  v_payload jsonb;
  v_blockers text[] := '{}'::text[];
  v_status text;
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
      return query select null::jsonb, false, false, p_now,
        'WEILU_IDENTITY_REVISION_MISMATCH'::text;
    else
      return query select null::jsonb, false, false, p_now,
        'WEILU_SANDBOX_SESSION_INVALID'::text;
    end if;
    return;
  end if;
  v_payload := jsonb_build_object(
    'requestId', p_request_id,
    'expectedVersion', p_expected_version,
    'reason', p_reason
  );
  if v_identity.identity_key not in ('customer_admin', 'customer_operator') then
    return query select null::jsonb, false, false, p_now,
      'WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  select membership.* into v_membership
  from app.customer_portal_memberships membership
  join app.customer_portal_users portal_user
    on portal_user.sandbox_id = membership.sandbox_id
   and portal_user.id = membership.portal_user_id
  where membership.sandbox_id = p_sandbox_id
    and membership.status = 'active'
    and portal_user.identity_key = v_identity.identity_key;
  if not found then
    return query select null::jsonb, false, false, p_now,
      'WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN'::text;
    return;
  end if;

  select command.* into v_existing_command
  from app.service_request_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing_command.identity_key <> v_identity.identity_key
      or v_existing_command.command_key <> 'cancel'
      or v_existing_command.payload_snapshot <> v_payload then
      return query select null::jsonb, false, false, p_now,
        'WEILU_SERVICE_REQUEST_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing_command.result_snapshot, true, false,
      v_existing_command.completed_at, null::text;
    return;
  end if;
  if length(btrim(p_reason)) < 5 or length(btrim(p_reason)) > 600 then
    return query select null::jsonb, false, false, p_now,
      'WEILU_SERVICE_REQUEST_INPUT_INVALID'::text;
    return;
  end if;
  select request.* into v_request
  from app.service_requests request
  where request.sandbox_id = p_sandbox_id
    and request.id = p_request_id
    and request.customer_key = v_membership.customer_key
    and request.status in ('submitted', 'triage', 'in_progress', 'waiting_acceptance')
  for update;
  if not found then
    return query select null::jsonb, false, false, p_now,
      'WEILU_SERVICE_REQUEST_NOT_FOUND'::text;
    return;
  end if;
  if v_request.state_version <> p_expected_version then
    return query select null::jsonb, false, false, p_now,
      'WEILU_SERVICE_REQUEST_VERSION_MISMATCH'::text;
    return;
  end if;

  if exists (
    select 1 from app.service_safety_hazards hazard
    where hazard.sandbox_id = p_sandbox_id
      and hazard.request_id = p_request_id
      and hazard.status <> 'cleared'
  ) then
    v_blockers := array_append(v_blockers, 'safety_disposition');
  end if;
  if exists (
    select 1 from app.service_work_orders work_order
    where work_order.sandbox_id = p_sandbox_id
      and work_order.request_id = p_request_id
  ) then
    v_blockers := array_append(v_blockers, 'field_work');
  end if;
  if exists (
    select 1
    from app.service_request_parts_responsibilities responsibility
    where responsibility.sandbox_id = p_sandbox_id
      and responsibility.request_id = p_request_id
      and coalesce((
        select sum(entry.quantity_delta)
        from app.service_request_parts_reconciliation_entries entry
        where entry.sandbox_id = responsibility.sandbox_id
          and entry.responsibility_id = responsibility.id
      ), 0) <> responsibility.issued_quantity
  ) then
    v_blockers := array_append(v_blockers, 'parts_reconciliation');
  end if;
  v_status := case when cardinality(v_blockers) = 0
    then 'completed' else 'pending' end;

  update app.service_sla_cycles cycle
  set response_stopped_at = case
        when cycle.response_result is null then p_now
        else cycle.response_stopped_at
      end,
      response_result = coalesce(cycle.response_result, 'cancelled'),
      restoration_stopped_at = case
        when cycle.restoration_started_at is not null
         and cycle.restoration_result is null then p_now
        else cycle.restoration_stopped_at
      end,
      restoration_result = case
        when cycle.restoration_started_at is not null
          then coalesce(cycle.restoration_result, 'cancelled')
        else cycle.restoration_result
      end
  where cycle.sandbox_id = p_sandbox_id
    and cycle.request_id = p_request_id;
  insert into app.service_request_cancellations (
    sandbox_id, request_id, status, reason, blockers,
    requested_by_identity_key, requested_by_snapshot, requested_at
  ) values (
    p_sandbox_id, p_request_id, v_status, btrim(p_reason), v_blockers,
    v_identity.identity_key,
    jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ),
    p_now
  );
  update app.service_requests request
  set status = case when v_status = 'completed'
        then 'cancelled' else 'cancellation_pending' end,
      state_version = request.state_version + 1
  where request.sandbox_id = p_sandbox_id and request.id = p_request_id;
  insert into app.service_request_timeline_events (
    sandbox_id, request_id, event_key, summary, actor_key, occurred_at
  ) values (
    p_sandbox_id, p_request_id,
    case when v_status = 'completed'
      then 'customer-cancellation-completed'
      else 'customer-cancellation-pending'
    end,
    case when v_status = 'completed'
      then '客户提出有因取消；尚未结束的 SLA 已停止，本次请求形成客户取消结果。'
      else '客户提出有因取消；尚未结束的 SLA 已停止，现场安全处置或责任核对完成前保持取消处理中。'
    end,
    v_identity.identity_key, p_now
  );
  v_result := app.service_request_detail_json(p_sandbox_id, p_request_id);
  insert into app.service_request_audit_events (
    sandbox_id, request_id, identity_key, role_snapshot, action_key,
    outcome, after_snapshot, correlation_number, occurred_at
  ) values (
    p_sandbox_id, p_request_id, v_identity.identity_key, v_identity.role_key,
    'cancel', 'allowed', jsonb_build_object(
      'requestId', p_request_id,
      'stateVersion', v_result #> '{request,stateVersion}',
      'status', v_result #> '{request,status}',
      'blockers', to_jsonb(v_blockers)
    ),
    'SRA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
    p_now
  );
  insert into app.service_request_command_records (
    sandbox_id, idempotency_key, identity_key, command_key, payload_snapshot,
    request_id, result_snapshot, existing_active_request, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_identity.identity_key, 'cancel',
    v_payload, p_request_id, v_result, false, p_now
  );
  return query select v_result, false, false, p_now, null::text;
end
$$;

create function app.submit_assisted_service_request(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_expected_version integer,
  p_device_id uuid,
  p_report_contact_id uuid,
  p_source_channel text,
  p_symptoms text[],
  p_description text,
  p_attachments jsonb,
  p_now timestamptz
)
returns table (
  result_snapshot jsonb,
  replayed boolean,
  existing_active_request boolean,
  completed_at timestamptz,
  error_code text
)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_device app.installation_devices%rowtype;
  v_contact app.crm_customer_contacts%rowtype;
  v_existing_command app.service_request_command_records%rowtype;
  v_existing_request app.service_requests%rowtype;
  v_payload jsonb;
  v_request_id uuid := gen_random_uuid();
  v_request_object_id uuid;
  v_request_reference text;
  v_severity text;
  v_next_severity text;
  v_priority text;
  v_supplement_id uuid;
  v_supplement_version integer;
  v_attachment_metadata jsonb;
  v_entitlement jsonb;
  v_response_target integer;
  v_restoration_target integer;
  v_applied_calendar text;
  v_result jsonb;
  v_sort_order integer;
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
      return query select null::jsonb, false, false, p_now,
        'WEILU_IDENTITY_REVISION_MISMATCH'::text;
    else
      return query select null::jsonb, false, false, p_now,
        'WEILU_SANDBOX_SESSION_INVALID'::text;
    end if;
    return;
  end if;
  v_payload := jsonb_build_object(
    'expectedVersion', p_expected_version,
    'deviceId', p_device_id,
    'reportContactId', p_report_contact_id,
    'sourceChannel', p_source_channel,
    'symptoms', to_jsonb(p_symptoms),
    'description', p_description,
    'attachments', case when jsonb_typeof(p_attachments) = 'array' then (
      select coalesce(
        jsonb_agg(attachment - 'contentBase64' order by attachment_index),
        '[]'::jsonb
      )
      from jsonb_array_elements(p_attachments) with ordinality
        as item(attachment, attachment_index)
    ) else p_attachments end
  );
  if v_identity.identity_key <> 'dispatch' then
    return query select null::jsonb, false, false, p_now,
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
      or v_existing_command.command_key <> 'assisted-submit'
      or v_existing_command.payload_snapshot <> v_payload then
      return query select null::jsonb, false, false, p_now,
        'WEILU_SERVICE_REQUEST_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing_command.result_snapshot, true,
      v_existing_command.existing_active_request,
      v_existing_command.completed_at, null::text;
    return;
  end if;
  if p_expected_version < 0
    or cardinality(p_symptoms) < 1
    or array_position(p_symptoms, null) is not null
    or not p_symptoms <@ array[
      'burning_smell', 'smoke', 'abnormal_heat', 'charging_stopped',
      'power_loss', 'intermittent_charging', 'unusual_noise', 'visible_damage',
      'connector_problem', 'other'
    ]::text[]
    or p_source_channel not in (
      'simulated_phone', 'simulated_email', 'in_person'
    )
    or length(p_description) > 1200
    or jsonb_typeof(p_attachments) <> 'array'
    or jsonb_array_length(p_attachments) > 3 then
    return query select null::jsonb, false, false, p_now,
      'WEILU_SERVICE_REQUEST_INPUT_INVALID'::text;
    return;
  end if;
  select device.* into v_device
  from app.installation_devices device
  join app.installation_projects project
    on project.sandbox_id = device.sandbox_id
   and project.id = device.project_id
  where device.sandbox_id = p_sandbox_id
    and device.id = p_device_id
    and device.customer_key is not null
    and device.status <> 'pending_acceptance'
    and project.status = 'completed';
  if not found then
    return query select null::jsonb, false, false, p_now,
      'WEILU_SERVICE_REQUEST_NOT_FOUND'::text;
    return;
  end if;
  select contact.* into v_contact
  from app.crm_customer_contacts contact
  where contact.sandbox_id = p_sandbox_id
    and contact.id = p_report_contact_id
    and contact.customer_key = v_device.customer_key;
  if not found then
    return query select null::jsonb, false, false, p_now,
      'WEILU_SERVICE_REQUEST_NOT_FOUND'::text;
    return;
  end if;
  v_severity := app.derive_service_request_severity(p_symptoms);
  v_priority := app.service_request_priority_for_severity(v_severity);

  perform pg_advisory_xact_lock(
    hashtextextended(p_sandbox_id::text || ':' || p_device_id::text, 0)
  );
  perform pg_advisory_xact_lock(
    hashtextextended(p_sandbox_id::text || ':authorization-object-sort', 0)
  );
  select request.* into v_existing_request
  from app.service_requests request
  where request.sandbox_id = p_sandbox_id
    and request.device_id = p_device_id
    and request.status in (
      'submitted', 'triage', 'in_progress', 'waiting_acceptance',
      'cancellation_pending'
    )
  for update;
  if found then
    if v_existing_request.state_version <> p_expected_version then
      return query select null::jsonb, false, false, p_now,
        'WEILU_SERVICE_REQUEST_VERSION_MISMATCH'::text;
      return;
    end if;
    v_supplement_id := gen_random_uuid();
    v_next_severity := app.escalate_service_request_severity(
      v_existing_request.severity,
      v_severity
    );
    v_priority := app.service_request_priority_for_severity(v_next_severity);
    select coalesce(max(supplement.version), 0) + 1
    into v_supplement_version
    from app.service_request_supplements supplement
    where supplement.sandbox_id = p_sandbox_id
      and supplement.request_id = v_existing_request.id;
    select coalesce(jsonb_agg(
      (attachment - 'contentBase64') || jsonb_build_object(
        'id', generated.attachment_id,
        'visibility', 'private',
        'immutable', true,
        'downloadUrl', '/api/service-requests/' || v_existing_request.id::text
          || '/attachments/' || generated.attachment_id::text
      ) order by attachment_index
    ), '[]'::jsonb) into v_attachment_metadata
    from jsonb_array_elements(p_attachments) with ordinality
      as item(attachment, attachment_index)
    cross join lateral (
      select gen_random_uuid() as attachment_id where attachment_index > 0
    ) generated;
    insert into app.service_request_supplements (
      sandbox_id, id, request_id, version, source, source_channel,
      report_contact_snapshot, symptoms, description, attachment_metadata,
      severity_before, severity_after, submitted_by_identity_key,
      submitted_by_snapshot, submitted_at
    ) values (
      p_sandbox_id, v_supplement_id, v_existing_request.id,
      v_supplement_version, 'assisted', p_source_channel,
      jsonb_build_object(
        'displayName', v_contact.display_name,
        'phone', v_contact.phone,
        'email', v_contact.email,
        'title', v_contact.title
      ),
      p_symptoms, p_description, v_attachment_metadata,
      v_existing_request.severity, v_next_severity, v_identity.identity_key,
      jsonb_build_object(
        'identityKey', v_identity.identity_key,
        'displayName', v_identity.display_name,
        'role', v_identity.role_key
      ),
      p_now
    );
    insert into app.service_request_attachments (
      sandbox_id, id, request_id, name, media_type, size_bytes, sha256,
      file_bytes, sanitized, metadata_removed, created_at
    )
    select p_sandbox_id, (metadata.attachment->>'id')::uuid,
      v_existing_request.id, source.attachment->>'name',
      source.attachment->>'mediaType',
      (source.attachment->>'sizeBytes')::integer,
      source.attachment->>'sha256',
      decode(source.attachment->>'contentBase64', 'base64'),
      (source.attachment->>'sanitized')::boolean,
      (source.attachment->>'metadataRemoved')::boolean,
      p_now
    from jsonb_array_elements(p_attachments) with ordinality
      as source(attachment, attachment_index)
    join jsonb_array_elements(v_attachment_metadata) with ordinality
      as metadata(attachment, attachment_index)
      using (attachment_index);
    update app.service_requests request
    set state_version = request.state_version + 1,
        severity = v_next_severity,
        priority = v_priority
    where request.sandbox_id = p_sandbox_id
      and request.id = v_existing_request.id;
    if v_existing_request.severity <> 'safety_hazard'
      and v_next_severity = 'safety_hazard' then
      perform app.ensure_service_request_safety_facts(
        p_sandbox_id,
        v_existing_request.id,
        v_identity.identity_key,
        'assisted_supplement',
        p_now
      );
    end if;
    insert into app.service_request_timeline_events (
      sandbox_id, request_id, event_key, summary, actor_key, occurred_at
    ) values (
      p_sandbox_id, v_existing_request.id, 'assisted-supplement-added',
      '调度根据客户新增报告追加了症状、说明或证据；原始报告保持不变。',
      v_identity.identity_key, p_now
    );
    v_result := app.service_request_detail_json(
      p_sandbox_id,
      v_existing_request.id
    );
    insert into app.service_request_audit_events (
      sandbox_id, request_id, identity_key, role_snapshot, action_key,
      outcome, after_snapshot, correlation_number, occurred_at
    ) values (
      p_sandbox_id, v_existing_request.id, v_identity.identity_key,
      v_identity.role_key, 'assisted-supplement', 'allowed',
      jsonb_build_object(
        'requestId', v_existing_request.id,
        'stateVersion', v_result #> '{request,stateVersion}',
        'supplementVersion', v_supplement_version,
        'severityBefore', v_existing_request.severity,
        'severityAfter', v_next_severity,
        'submissionSource', 'assisted',
        'sourceChannel', p_source_channel
      ),
      'SRA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
      p_now
    );
    insert into app.service_request_command_records (
      sandbox_id, idempotency_key, identity_key, command_key,
      payload_snapshot, request_id, result_snapshot, existing_active_request,
      completed_at
    ) values (
      p_sandbox_id, p_idempotency_key, v_identity.identity_key,
      'assisted-submit', v_payload, v_existing_request.id, v_result, true, p_now
    );
    return query select v_result, false, true, p_now, null::text;
    return;
  end if;
  if p_expected_version <> 0 then
    return query select null::jsonb, false, false, p_now,
      'WEILU_SERVICE_REQUEST_VERSION_MISMATCH'::text;
    return;
  end if;
  if v_device.status = 'retired' and v_severity <> 'safety_hazard' then
    return query select null::jsonb, false, false, p_now,
      'WEILU_SERVICE_REQUEST_RETIRED_DEVICE'::text;
    return;
  end if;

  select object.id, object.object_key
  into v_request_object_id, v_request_reference
  from app.demo_authorization_objects object
  where object.sandbox_id = p_sandbox_id
    and object.id = app.demo_seed_uuid(p_sandbox_id, 'service-request-primary')
    and object.customer_key = v_device.customer_key
    and not exists (
      select 1 from app.service_requests request
      where request.sandbox_id = object.sandbox_id
        and request.object_id = object.id
    )
    and p_device_id = app.demo_seed_uuid(
      p_sandbox_id,
      'service-history-device-3'
    );
  if v_request_object_id is null then
    v_request_object_id := gen_random_uuid();
    v_request_reference := 'SR-'
      || to_char(p_now at time zone 'Asia/Shanghai', 'YYYYMMDD')
      || '-' || upper(substr(
        replace(v_request_object_id::text, '-', ''), 1, 8
      ));
    select coalesce(max(object.sort_order), 0) + 1 into v_sort_order
    from app.demo_authorization_objects object
    where object.sandbox_id = p_sandbox_id;
    insert into app.demo_authorization_objects (
      sandbox_id, id, object_key, object_type, title, customer_key,
      assigned_identity_key, customer_visible, sort_order
    ) values (
      p_sandbox_id, v_request_object_id, v_request_reference,
      'service_request', '调度协助录入的充电设备服务请求',
      v_device.customer_key, 'dispatch', true, v_sort_order
    );
  end if;
  select coalesce(jsonb_agg(
    (attachment - 'contentBase64') || jsonb_build_object(
      'id', generated.attachment_id,
      'visibility', 'private',
      'immutable', true,
      'downloadUrl', '/api/service-requests/' || v_request_id::text
        || '/attachments/' || generated.attachment_id::text
    ) order by attachment_index
  ), '[]'::jsonb) into v_attachment_metadata
  from jsonb_array_elements(p_attachments) with ordinality
    as item(attachment, attachment_index)
  cross join lateral (
    select gen_random_uuid() as attachment_id where attachment_index > 0
  ) generated;
  insert into app.service_requests (
    sandbox_id, id, object_id, reference, device_id, customer_key, site_id,
    status, severity, priority, symptoms, description, attachment_metadata,
    contact_snapshot, submitted_by_identity_key, accepted_at,
    response_started_at, restoration_started_at, submission_source,
    source_channel, recorded_by_snapshot
  ) values (
    p_sandbox_id, v_request_id, v_request_object_id, v_request_reference,
    p_device_id, v_device.customer_key, v_device.site_id, 'submitted',
    v_severity, v_priority, p_symptoms, p_description, v_attachment_metadata,
    jsonb_build_object(
      'displayName', v_contact.display_name,
      'phone', v_contact.phone,
      'email', v_contact.email,
      'title', v_contact.title
    ),
    v_identity.identity_key, p_now, p_now, p_now, 'assisted',
    p_source_channel,
    jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    )
  );
  insert into app.service_request_attachments (
    sandbox_id, id, request_id, name, media_type, size_bytes, sha256,
    file_bytes, sanitized, metadata_removed, created_at
  )
  select p_sandbox_id, (metadata.attachment->>'id')::uuid, v_request_id,
    source.attachment->>'name', source.attachment->>'mediaType',
    (source.attachment->>'sizeBytes')::integer,
    source.attachment->>'sha256',
    decode(source.attachment->>'contentBase64', 'base64'),
    (source.attachment->>'sanitized')::boolean,
    (source.attachment->>'metadataRemoved')::boolean,
    p_now
  from jsonb_array_elements(p_attachments) with ordinality
    as source(attachment, attachment_index)
  join jsonb_array_elements(v_attachment_metadata) with ordinality
    as metadata(attachment, attachment_index)
    using (attachment_index);

  select payload into strict v_entitlement
  from app.freeze_service_entitlement_snapshot(
    p_sandbox_id, p_session_token_hash, v_request_object_id, p_device_id, p_now
  );
  if v_severity = 'safety_hazard' then
    v_response_target := 15;
    v_restoration_target := 480;
    v_applied_calendar := 'safety-24x7-v1';
  elsif v_severity = 'unavailable' then
    v_response_target := case
      when v_entitlement->>'serviceLevel' = 'priority' then 60 else 240 end;
    v_restoration_target := case
      when v_entitlement->>'serviceLevel' = 'priority' then 480 else 960 end;
    v_applied_calendar := v_entitlement->>'serviceCalendarVersion';
  elsif v_severity = 'degraded' then
    v_response_target := case
      when v_entitlement->>'serviceLevel' = 'priority' then 120 else 480 end;
    v_restoration_target := case
      when v_entitlement->>'serviceLevel' = 'priority' then 960 else 1920 end;
    v_applied_calendar := v_entitlement->>'serviceCalendarVersion';
  else
    v_response_target := case
      when v_entitlement->>'serviceLevel' = 'priority' then 240 else 480 end;
    v_restoration_target := null;
    v_applied_calendar := v_entitlement->>'serviceCalendarVersion';
  end if;
  insert into app.service_sla_cycles (
    sandbox_id, request_id, entitlement_snapshot_id,
    response_target_minutes, restoration_target_minutes,
    applied_calendar_version, started_at, response_started_at,
    restoration_started_at, response_due_at, restoration_due_at
  ) values (
    p_sandbox_id, v_request_id, (v_entitlement->>'id')::uuid,
    v_response_target, v_restoration_target, v_applied_calendar,
    p_now, p_now, case when v_restoration_target is null then null else p_now end,
    app.add_service_calendar_minutes(p_now, v_response_target, v_applied_calendar),
    case when v_restoration_target is null then null else
      app.add_service_calendar_minutes(
        p_now, v_restoration_target, v_applied_calendar
      )
    end
  );
  insert into app.service_request_timeline_events (
    sandbox_id, request_id, event_key, summary, actor_key, occurred_at
  ) values (
    p_sandbox_id, v_request_id, 'assisted-service-request-accepted',
    '调度根据客户提供的信息协助录入；报告联系人、来源渠道与代录身份已保存为快照。',
    v_identity.identity_key, p_now
  );

  if v_severity = 'safety_hazard' then
    perform app.ensure_service_request_safety_facts(
      p_sandbox_id,
      v_request_id,
      v_identity.identity_key,
      'assisted_initial',
      p_now
    );
  end if;
  v_result := app.service_request_detail_json(p_sandbox_id, v_request_id);
  insert into app.service_request_audit_events (
    sandbox_id, request_id, identity_key, role_snapshot, action_key,
    outcome, after_snapshot, correlation_number, occurred_at
  ) values (
    p_sandbox_id, v_request_id, v_identity.identity_key, v_identity.role_key,
    'assisted-submit', 'allowed', jsonb_build_object(
      'requestId', v_request_id,
      'stateVersion', v_result #> '{request,stateVersion}',
      'status', v_result #> '{request,status}',
      'submissionSource', 'assisted',
      'sourceChannel', p_source_channel
    ),
    'SRA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
    p_now
  );
  insert into app.service_request_command_records (
    sandbox_id, idempotency_key, identity_key, command_key, payload_snapshot,
    request_id, result_snapshot, existing_active_request, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_identity.identity_key,
    'assisted-submit', v_payload, v_request_id, v_result, false, p_now
  );
  return query select v_result, false, false, p_now, null::text;
end
$$;

revoke all on function app.keep_service_request_original_attachments()
  from public;
revoke all on function app.keep_original_sla_cycle_on_safety_supplement()
  from public;
revoke all on function app.redact_legacy_service_request_safety_audit()
  from public;
revoke all on function app.correct_legacy_safety_supplement_notification()
  from public;
revoke all on function app.validate_service_request_parts_reconciliation_entry()
  from public;
revoke all on function app.derive_service_request_severity(text[])
  from public;
grant execute on function app.derive_service_request_severity(text[])
  to weilu_app;
revoke all on function app.service_request_priority_for_severity(text)
  from public;
grant execute on function app.service_request_priority_for_severity(text)
  to weilu_app;
revoke all on function app.escalate_service_request_severity(text, text)
  from public;
grant execute on function app.escalate_service_request_severity(text, text)
  to weilu_app;
revoke all on function app.ensure_service_request_safety_facts(
  uuid, uuid, text, app.service_request_safety_fact_source, timestamptz
) from public;
grant execute on function app.ensure_service_request_safety_facts(
  uuid, uuid, text, app.service_request_safety_fact_source, timestamptz
) to weilu_app;
revoke all on function app.mirror_service_request_safety_supplement() from public;
revoke all on function app.add_customer_service_request_supplement(
  uuid, text, integer, uuid, uuid, integer, text[], text, jsonb, timestamptz
) from public;
grant execute on function app.add_customer_service_request_supplement(
  uuid, text, integer, uuid, uuid, integer, text[], text, jsonb, timestamptz
) to weilu_app;
revoke all on function app.request_customer_service_request_cancellation(
  uuid, text, integer, uuid, uuid, integer, text, timestamptz
) from public;
grant execute on function app.request_customer_service_request_cancellation(
  uuid, text, integer, uuid, uuid, integer, text, timestamptz
) to weilu_app;
revoke all on function app.list_assisted_service_request_options(
  uuid, text, timestamptz
) from public;
grant execute on function app.list_assisted_service_request_options(
  uuid, text, timestamptz
) to weilu_app;
revoke all on function app.submit_assisted_service_request(
  uuid, text, integer, uuid, integer, uuid, uuid, text, text[], text, jsonb,
  timestamptz
) from public;
grant execute on function app.submit_assisted_service_request(
  uuid, text, integer, uuid, integer, uuid, uuid, text, text[], text, jsonb,
  timestamptz
) to weilu_app;
