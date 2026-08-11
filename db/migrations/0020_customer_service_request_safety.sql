alter table app.service_entitlement_snapshots
  drop constraint service_entitlement_snapshots_request_fk,
  add constraint service_entitlement_snapshots_request_fk
    foreign key (sandbox_id, service_request_object_id)
    references app.demo_authorization_objects (sandbox_id, id) on delete cascade;

create or replace function app.reject_service_entitlement_snapshot_mutation()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  if not exists (
    select 1 from app.demo_sandboxes sandbox where sandbox.id = old.sandbox_id
  ) then
    return old;
  end if;
  if tg_op = 'DELETE' and exists (
    select 1
    from app.sandbox_cleanup_jobs job
    where job.sandbox_id = old.sandbox_id
      and job.state = 'leased'
  ) then
    return old;
  end if;
  raise exception using errcode = 'P0001',
    message = 'WEILU_SERVICE_ENTITLEMENT_SNAPSHOT_IMMUTABLE';
end
$$;

create table app.service_requests (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  object_id uuid not null,
  reference text not null,
  device_id uuid not null,
  customer_key text not null,
  site_id uuid not null,
  state_version integer not null default 1 check (state_version > 0),
  status text not null default 'submitted' check (
    status in (
      'submitted', 'triage', 'in_progress', 'waiting_acceptance',
      'resolved', 'rejected', 'cancelled'
    )
  ),
  severity text not null check (
    severity in ('safety_hazard', 'unavailable', 'degraded', 'consultation')
  ),
  priority text not null check (priority in ('emergency', 'high', 'normal', 'low')),
  symptoms text[] not null,
  description text not null default '',
  attachment_metadata jsonb not null default '[]'::jsonb,
  contact_snapshot jsonb not null,
  submitted_by_identity_key text not null,
  accepted_at timestamptz not null,
  response_started_at timestamptz not null,
  restoration_started_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_requests_object_unique unique (sandbox_id, object_id),
  constraint service_requests_reference_unique unique (sandbox_id, reference),
  constraint service_requests_object_fk
    foreign key (sandbox_id, object_id)
    references app.demo_authorization_objects (sandbox_id, id) on delete cascade,
  constraint service_requests_device_fk
    foreign key (sandbox_id, device_id)
    references app.installation_devices (sandbox_id, id),
  constraint service_requests_customer_fk
    foreign key (sandbox_id, customer_key)
    references app.demo_customers (sandbox_id, customer_key),
  constraint service_requests_site_fk
    foreign key (sandbox_id, site_id)
    references app.crm_customer_sites (sandbox_id, id),
  constraint service_requests_submitter_fk
    foreign key (sandbox_id, submitted_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint service_requests_symptoms_present check (cardinality(symptoms) > 0),
  constraint service_requests_description_length check (length(description) <= 1200),
  constraint service_requests_attachments_array check (
    jsonb_typeof(attachment_metadata) = 'array'
  ),
  constraint service_requests_start_times_equal check (
    accepted_at = response_started_at and accepted_at = restoration_started_at
  )
);

create unique index service_requests_one_active_per_device_idx
  on app.service_requests (sandbox_id, device_id)
  where status in ('submitted', 'triage', 'in_progress', 'waiting_acceptance');

alter table app.service_requests enable row level security;
alter table app.service_requests force row level security;

create policy service_requests_current_sandbox on app.service_requests
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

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
  v_identity app.sandbox_role_presets%rowtype;
  v_customer_key text;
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
  if v_identity.identity_key not in ('customer_admin', 'customer_operator') then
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
    and portal_user.identity_key = v_identity.identity_key;
  if not found then
    raise exception using errcode = 'P0001',
      message = 'WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN';
  end if;

  return jsonb_build_object(
    'asOf', p_as_of,
    'identity', jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key,
      'customerKey', v_customer_key
    ),
    'sites', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', site.id,
          'customerKey', site.customer_key,
          'name', site.name,
          'address', coalesce(site.current_address, site.address)
        ) order by site.created_at, site.id
      )
      from app.crm_customer_sites site
      where site.sandbox_id = p_sandbox_id
        and site.customer_key = v_customer_key
    ), '[]'::jsonb),
    'devices', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', device.id,
          'ordinal', device.ordinal,
          'customerKey', device.customer_key,
          'siteId', device.site_id,
          'productModel', device.product_model,
          'serialNumber', device.serial_number,
          'location', device.location,
          'status', device.status,
          'deviceWarranty', case when device_warranty.id is null then null else
            jsonb_build_object(
              'startsAt', device_warranty.starts_at,
              'endsAt', device_warranty.ends_at,
              'status', case
                when device_warranty.starts_at <= p_as_of
                 and device_warranty.ends_at > p_as_of then 'active'
                else 'expired'
              end
            )
          end,
          'installationWarranty', case when installation_warranty.id is null then null else
            jsonb_build_object(
              'startsAt', installation_warranty.starts_at,
              'endsAt', installation_warranty.ends_at,
              'status', case
                when installation_warranty.starts_at <= p_as_of
                 and installation_warranty.ends_at > p_as_of then 'active'
                else 'expired'
              end
            )
          end,
          'serviceEntitlement', case when service_contract.id is null then
            jsonb_build_object(
              'serviceLevel', 'standard',
              'contractId', null,
              'contractReference', null,
              'contractStatus', 'standard',
              'serviceCalendarVersion', 'standard-v1'
            )
          else jsonb_build_object(
              'serviceLevel', service_contract.service_level,
              'contractId', service_contract.id,
              'contractReference', service_contract.reference,
              'contractStatus', 'active',
              'serviceCalendarVersion', service_contract.service_calendar_version
            )
          end,
          'activeRequest', case when active_request.id is null then null else
            jsonb_build_object(
              'id', active_request.id,
              'reference', active_request.reference,
              'status', active_request.status,
              'severity', active_request.severity,
              'acceptedAt', active_request.accepted_at
            )
          end
        ) order by device.ordinal
      )
      from (
        select source.*,
          row_number() over (order by source.registered_at, source.id) as ordinal
        from app.installation_devices source
        where source.sandbox_id = p_sandbox_id
          and source.customer_key = v_customer_key
      ) device
      left join app.installation_device_warranties device_warranty
        on device_warranty.sandbox_id = device.sandbox_id
       and device_warranty.device_id = device.id
      left join app.installation_warranties installation_warranty
        on installation_warranty.sandbox_id = device.sandbox_id
       and installation_warranty.project_id = device.project_id
      left join lateral (
        select contract.*
        from app.service_contract_device_coverages coverage
        join app.service_contracts contract
          on contract.sandbox_id = coverage.sandbox_id
         and contract.id = coverage.contract_id
        where coverage.sandbox_id = device.sandbox_id
          and coverage.device_id = device.id
          and coverage.confirmed
          and coverage.starts_at <= p_as_of
          and coverage.effective_ends_at > p_as_of
          and contract.status <> 'pending_confirmation'
        order by contract.confirmed_at desc, contract.id
        limit 1
      ) service_contract on true
      left join lateral (
        select request.*
        from app.service_requests request
        where request.sandbox_id = device.sandbox_id
          and request.device_id = device.id
          and request.status in (
            'submitted', 'triage', 'in_progress', 'waiting_acceptance'
          )
        limit 1
      ) active_request on true
    ), '[]'::jsonb)
  );
end
$$;

revoke all on app.service_requests from public;
revoke all on function app.list_customer_service_request_workspace(uuid, text, timestamptz) from public;

grant select, insert, update on app.service_requests to weilu_app;
grant execute on function app.list_customer_service_request_workspace(uuid, text, timestamptz) to weilu_app;

create table app.service_request_attachments (
  sandbox_id uuid not null,
  id uuid not null,
  request_id uuid not null,
  name text not null,
  media_type text not null check (media_type in ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 5242880),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  file_bytes bytea not null,
  sanitized boolean not null,
  metadata_removed boolean not null,
  created_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_request_attachments_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint service_request_attachments_size_matches check (
    octet_length(file_bytes) = size_bytes
  )
);

alter table app.service_request_attachments enable row level security;
alter table app.service_request_attachments force row level security;
create policy service_request_attachments_current_sandbox
  on app.service_request_attachments
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

revoke all on app.service_request_attachments from public;
grant select, insert on app.service_request_attachments to weilu_app;

create table app.service_request_safety_supplements (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  request_id uuid not null,
  previous_severity text not null check (
    previous_severity in ('unavailable', 'degraded', 'consultation')
  ),
  symptoms text[] not null check (cardinality(symptoms) > 0),
  description text not null check (length(description) <= 1200),
  attachment_metadata jsonb not null default '[]'::jsonb check (
    jsonb_typeof(attachment_metadata) = 'array'
  ),
  reported_by_identity_key text not null,
  reported_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_request_safety_supplements_request_unique
    unique (sandbox_id, request_id),
  constraint service_request_safety_supplements_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint service_request_safety_supplements_reporter_fk
    foreign key (sandbox_id, reported_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
);

alter table app.service_request_safety_supplements enable row level security;
alter table app.service_request_safety_supplements force row level security;
create policy service_request_safety_supplements_current_sandbox
  on app.service_request_safety_supplements
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

revoke all on app.service_request_safety_supplements from public;
grant select, insert on app.service_request_safety_supplements to weilu_app;

create table app.service_safety_hazards (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  request_id uuid not null,
  device_id uuid not null,
  hazard_type text not null check (hazard_type = 'electrical_fire_risk'),
  status text not null default 'open' check (status in ('open', 'controlled', 'cleared')),
  recorded_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_safety_hazards_request_unique unique (sandbox_id, request_id),
  constraint service_safety_hazards_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint service_safety_hazards_device_fk
    foreign key (sandbox_id, device_id)
    references app.installation_devices (sandbox_id, id)
);

create table app.service_work_orders (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  object_id uuid not null,
  request_id uuid not null,
  reference text not null,
  status text not null default 'pending_dispatch' check (
    status in (
      'pending_dispatch', 'pending_engineer_acceptance', 'scheduled',
      'in_service', 'suspended', 'waiting_acceptance', 'completed', 'cancelled'
    )
  ),
  emergency boolean not null default false,
  created_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_work_orders_object_unique unique (sandbox_id, object_id),
  constraint service_work_orders_request_unique unique (sandbox_id, request_id),
  constraint service_work_orders_reference_unique unique (sandbox_id, reference),
  constraint service_work_orders_object_fk
    foreign key (sandbox_id, object_id)
    references app.demo_authorization_objects (sandbox_id, id) on delete cascade,
  constraint service_work_orders_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade
);

create table app.service_sla_cycles (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  request_id uuid not null,
  cycle_number integer not null default 1 check (cycle_number > 0),
  entitlement_snapshot_id uuid not null,
  response_target_minutes integer not null check (response_target_minutes > 0),
  restoration_target_minutes integer check (
    restoration_target_minutes is null or restoration_target_minutes > 0
  ),
  applied_calendar_version text not null check (
    applied_calendar_version in ('standard-v1', 'priority-v1', 'safety-24x7-v1')
  ),
  started_at timestamptz not null,
  response_started_at timestamptz not null,
  restoration_started_at timestamptz,
  response_due_at timestamptz not null,
  restoration_due_at timestamptz,
  primary key (sandbox_id, id),
  constraint service_sla_cycles_number_unique
    unique (sandbox_id, request_id, cycle_number),
  constraint service_sla_cycles_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint service_sla_cycles_entitlement_fk
    foreign key (sandbox_id, entitlement_snapshot_id)
    references app.service_entitlement_snapshots (sandbox_id, id) on delete cascade,
  constraint service_sla_cycles_start_times_equal check (
    started_at = response_started_at
    and (restoration_started_at is null or started_at = restoration_started_at)
  ),
  constraint service_sla_cycles_deadlines_valid check (
    response_due_at > started_at
    and (
      (restoration_target_minutes is null
        and restoration_started_at is null
        and restoration_due_at is null)
      or
      (restoration_target_minutes is not null
        and restoration_started_at is not null
        and restoration_due_at > started_at)
    )
  )
);

create table app.service_request_timeline_events (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  request_id uuid not null,
  event_key text not null,
  summary text not null,
  customer_visible boolean not null default true,
  actor_key text,
  occurred_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_request_timeline_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint service_request_timeline_actor_fk
    foreign key (sandbox_id, actor_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
);

create table app.service_request_audit_events (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  request_id uuid not null,
  identity_key text not null,
  role_snapshot text not null,
  action_key text not null,
  outcome text not null check (outcome in ('allowed', 'denied')),
  after_snapshot jsonb not null,
  correlation_number text not null,
  occurred_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_request_audit_correlation_unique
    unique (sandbox_id, correlation_number),
  constraint service_request_audit_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint service_request_audit_identity_fk
    foreign key (sandbox_id, identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
);

create table app.service_notification_outbox (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  request_id uuid not null,
  event_key text not null,
  recipient_identity_key text not null,
  title text not null,
  body text not null,
  status text not null default 'pending' check (status in ('pending', 'delivered')),
  created_at timestamptz not null,
  delivered_at timestamptz,
  primary key (sandbox_id, id),
  constraint service_notification_outbox_recipient_unique
    unique (sandbox_id, request_id, event_key, recipient_identity_key),
  constraint service_notification_outbox_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint service_notification_outbox_recipient_fk
    foreign key (sandbox_id, recipient_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint service_notification_outbox_delivery_shape check (
    (status = 'pending' and delivered_at is null)
    or (status = 'delivered' and delivered_at is not null)
  )
);

create table app.service_notifications (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  outbox_id uuid not null,
  request_id uuid not null,
  recipient_identity_key text not null,
  title text not null,
  body text not null,
  read_at timestamptz,
  created_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_notifications_outbox_unique unique (sandbox_id, outbox_id),
  constraint service_notifications_outbox_fk
    foreign key (sandbox_id, outbox_id)
    references app.service_notification_outbox (sandbox_id, id) on delete cascade,
  constraint service_notifications_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint service_notifications_recipient_fk
    foreign key (sandbox_id, recipient_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
);

create table app.service_request_command_records (
  sandbox_id uuid not null,
  idempotency_key uuid not null,
  identity_key text not null,
  command_key text not null check (command_key = 'submit'),
  payload_snapshot jsonb not null,
  request_id uuid not null,
  result_snapshot jsonb not null,
  existing_active_request boolean not null,
  completed_at timestamptz not null,
  primary key (sandbox_id, idempotency_key),
  constraint service_request_commands_identity_fk
    foreign key (sandbox_id, identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint service_request_commands_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade
);

alter table app.service_safety_hazards enable row level security;
alter table app.service_safety_hazards force row level security;
alter table app.service_work_orders enable row level security;
alter table app.service_work_orders force row level security;
alter table app.service_sla_cycles enable row level security;
alter table app.service_sla_cycles force row level security;
alter table app.service_request_timeline_events enable row level security;
alter table app.service_request_timeline_events force row level security;
alter table app.service_request_audit_events enable row level security;
alter table app.service_request_audit_events force row level security;
alter table app.service_notification_outbox enable row level security;
alter table app.service_notification_outbox force row level security;
alter table app.service_notifications enable row level security;
alter table app.service_notifications force row level security;
alter table app.service_request_command_records enable row level security;
alter table app.service_request_command_records force row level security;

create policy service_safety_hazards_current_sandbox on app.service_safety_hazards
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy service_work_orders_current_sandbox on app.service_work_orders
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy service_sla_cycles_current_sandbox on app.service_sla_cycles
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy service_request_timeline_current_sandbox on app.service_request_timeline_events
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy service_request_audit_current_sandbox on app.service_request_audit_events
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy service_notification_outbox_current_sandbox on app.service_notification_outbox
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy service_notifications_current_sandbox on app.service_notifications
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy service_request_commands_current_sandbox on app.service_request_command_records
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create function app.add_service_calendar_minutes(
  p_started_at timestamptz,
  p_minutes integer,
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
  v_remaining interval := make_interval(mins => p_minutes);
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

create function app.deliver_service_request_notifications(
  p_sandbox_id uuid,
  p_request_id uuid,
  p_delivered_at timestamptz
)
returns void
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  insert into app.service_notifications (
    sandbox_id, outbox_id, request_id, recipient_identity_key,
    title, body, created_at
  )
  select outbox.sandbox_id, outbox.id, outbox.request_id,
    outbox.recipient_identity_key, outbox.title, outbox.body, p_delivered_at
  from app.service_notification_outbox outbox
  where outbox.sandbox_id = p_sandbox_id
    and outbox.request_id = p_request_id
    and outbox.status = 'pending'
  on conflict (sandbox_id, outbox_id) do nothing;

  update app.service_notification_outbox outbox
  set status = 'delivered', delivered_at = p_delivered_at
  where outbox.sandbox_id = p_sandbox_id
    and outbox.request_id = p_request_id
    and outbox.status = 'pending';
end
$$;

create function app.deliver_pending_service_request_notifications(
  p_delivered_at timestamptz,
  p_limit integer default 100
)
returns integer
language plpgsql
security definer
set search_path = app, pg_temp
set row_security = off
as $$
declare
  v_ids uuid[];
  v_delivered integer;
begin
  if p_limit < 1 or p_limit > 1000 then
    raise exception using errcode = '22023', message = '通知投递批次上限无效';
  end if;
  select array_agg(pending.id) into v_ids
  from (
    select outbox.id
    from app.service_notification_outbox outbox
    where outbox.status = 'pending'
    order by outbox.created_at, outbox.id
    for update skip locked
    limit p_limit
  ) pending;
  if coalesce(cardinality(v_ids), 0) = 0 then
    return 0;
  end if;

  insert into app.service_notifications (
    sandbox_id, outbox_id, request_id, recipient_identity_key,
    title, body, created_at
  )
  select outbox.sandbox_id, outbox.id, outbox.request_id,
    outbox.recipient_identity_key, outbox.title, outbox.body, p_delivered_at
  from app.service_notification_outbox outbox
  where outbox.id = any(v_ids)
  on conflict (sandbox_id, outbox_id) do nothing;

  update app.service_notification_outbox outbox
  set status = 'delivered', delivered_at = p_delivered_at
  where outbox.id = any(v_ids)
    and outbox.status = 'pending';
  get diagnostics v_delivered = row_count;
  return v_delivered;
end
$$;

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
      'acceptedAt', request.accepted_at
    ),
    'safetySupplement', case when supplement.id is null then null else
      jsonb_build_object(
        'id', supplement.id,
        'previousSeverity', supplement.previous_severity,
        'symptoms', to_jsonb(supplement.symptoms),
        'description', supplement.description,
        'attachments', supplement.attachment_metadata,
        'reportedByIdentityKey', supplement.reported_by_identity_key,
        'reportedAt', supplement.reported_at,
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
      'responseResult', null,
      'restorationResult', null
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
    'fulfillmentResult', null,
    'customerConfirmation', null,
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
  left join app.service_request_safety_supplements supplement
    on supplement.sandbox_id = request.sandbox_id
   and supplement.request_id = request.id
  left join app.service_safety_hazards hazard
    on hazard.sandbox_id = request.sandbox_id
   and hazard.request_id = request.id
  left join app.service_work_orders work_order
    on work_order.sandbox_id = request.sandbox_id
   and work_order.request_id = request.id
  where request.sandbox_id = p_sandbox_id
    and request.id = p_request_id
$$;

create function app.submit_customer_service_request(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_device_id uuid,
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
  v_device app.installation_devices%rowtype;
  v_existing_command app.service_request_command_records%rowtype;
  v_existing_request app.service_requests%rowtype;
  v_payload jsonb;
  v_request_id uuid := gen_random_uuid();
  v_request_object_id uuid;
  v_request_reference text;
  v_work_order_id uuid;
  v_work_order_object_id uuid;
  v_work_order_reference text;
  v_severity text;
  v_priority text;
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
      return;
    end if;
    return query select null::jsonb, false, false, p_now,
      'WEILU_SANDBOX_SESSION_INVALID'::text;
    return;
  end if;

  v_payload := jsonb_build_object(
    'deviceId', p_device_id,
    'symptoms', to_jsonb(p_symptoms),
    'description', p_description,
    'attachments', case when jsonb_typeof(p_attachments) = 'array' then (
      select coalesce(jsonb_agg(attachment - 'contentBase64' order by attachment_index), '[]'::jsonb)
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
  from app.customer_portal_users portal_user
  join app.customer_portal_memberships membership
    on membership.sandbox_id = portal_user.sandbox_id
   and membership.portal_user_id = portal_user.id
  where portal_user.sandbox_id = p_sandbox_id
    and portal_user.identity_key = v_identity.identity_key
    and membership.status = 'active';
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
      or v_existing_command.command_key <> 'submit'
      or v_existing_command.payload_snapshot <> v_payload then
      return query select null::jsonb, false, false, p_now,
        'WEILU_SERVICE_REQUEST_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    if not exists (
      select 1 from app.service_requests request
      where request.sandbox_id = p_sandbox_id
        and request.id = v_existing_command.request_id
        and request.customer_key = v_membership.customer_key
    ) then
      return query select null::jsonb, false, false, p_now,
        'WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN'::text;
      return;
    end if;
    return query select v_existing_command.result_snapshot, true,
      v_existing_command.existing_active_request,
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

  select device.* into v_device
  from app.installation_devices device
  join app.installation_projects project
    on project.sandbox_id = device.sandbox_id
   and project.id = device.project_id
  where device.sandbox_id = p_sandbox_id
    and device.id = p_device_id
    and device.customer_key = v_membership.customer_key
    and device.status <> 'pending_acceptance'
    and project.status = 'completed';
  if not found then
    return query select null::jsonb, false, false, p_now,
      'WEILU_SERVICE_REQUEST_NOT_FOUND'::text;
    return;
  end if;

  if p_symptoms && array['burning_smell', 'smoke', 'abnormal_heat']::text[] then
    v_severity := 'safety_hazard';
    v_priority := 'emergency';
  elsif p_symptoms && array['charging_stopped', 'power_loss']::text[] then
    v_severity := 'unavailable';
    v_priority := 'high';
  elsif p_symptoms && array[
      'intermittent_charging', 'unusual_noise', 'visible_damage',
      'connector_problem'
    ]::text[] then
    v_severity := 'degraded';
    v_priority := 'normal';
  else
    v_severity := 'consultation';
    v_priority := 'low';
  end if;
  if v_device.status = 'retired' and v_severity <> 'safety_hazard' then
    return query select null::jsonb, false, false, p_now,
      'WEILU_SERVICE_REQUEST_RETIRED_DEVICE'::text;
    return;
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(p_sandbox_id::text || ':' || p_device_id::text, 0)
  );
  perform pg_advisory_xact_lock(
    hashtextextended(p_sandbox_id::text || ':authorization-object-sort', 0)
  );
  select command.* into v_existing_command
  from app.service_request_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing_command.identity_key <> v_identity.identity_key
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

  select request.* into v_existing_request
  from app.service_requests request
  where request.sandbox_id = p_sandbox_id
    and request.device_id = p_device_id
    and request.status in ('submitted', 'triage', 'in_progress', 'waiting_acceptance');
  if found then
    if v_severity = 'safety_hazard'
      and v_existing_request.severity <> 'safety_hazard' then
      if jsonb_array_length(v_existing_request.attachment_metadata)
        + jsonb_array_length(p_attachments) > 3 then
        return query select null::jsonb, false, false, p_now,
          'WEILU_SERVICE_REQUEST_INPUT_INVALID'::text;
        return;
      end if;

      v_request_id := v_existing_request.id;
      v_request_object_id := v_existing_request.object_id;
      v_request_reference := v_existing_request.reference;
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
        select gen_random_uuid() as attachment_id
        where attachment_index > 0
      ) generated;

      update app.service_requests request
      set severity = 'safety_hazard',
          priority = 'emergency',
          attachment_metadata = request.attachment_metadata || v_attachment_metadata,
          state_version = request.state_version + 1
      where request.sandbox_id = p_sandbox_id
        and request.id = v_request_id;

      insert into app.service_request_safety_supplements (
        sandbox_id, request_id, previous_severity, symptoms, description,
        attachment_metadata, reported_by_identity_key, reported_at
      ) values (
        p_sandbox_id, v_request_id, v_existing_request.severity, p_symptoms,
        p_description, v_attachment_metadata, v_identity.identity_key, p_now
      );

      insert into app.service_request_attachments (
        sandbox_id, id, request_id, name, media_type, size_bytes, sha256,
        file_bytes, sanitized, metadata_removed, created_at
      )
      select
        p_sandbox_id,
        (metadata.attachment->>'id')::uuid,
        v_request_id,
        source.attachment->>'name',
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

      if v_device.status <> 'retired' then
        update app.installation_devices device
        set status = 'inactive_pending_inspection'
        where device.sandbox_id = p_sandbox_id and device.id = p_device_id;
      end if;
      insert into app.service_safety_hazards (
        sandbox_id, request_id, device_id, hazard_type, status, recorded_at
      ) values (
        p_sandbox_id, v_request_id, p_device_id,
        'electrical_fire_risk', 'open', p_now
      );

      select object.id, object.object_key
      into v_work_order_object_id, v_work_order_reference
      from app.demo_authorization_objects object
      where object.sandbox_id = p_sandbox_id
        and object.id = app.demo_seed_uuid(p_sandbox_id, 'work-order-primary')
        and v_request_object_id = app.demo_seed_uuid(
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
          || '-' || upper(substr(replace(v_work_order_object_id::text, '-', ''), 1, 8));
        select coalesce(max(object.sort_order), 0) + 1 into v_sort_order
        from app.demo_authorization_objects object
        where object.sandbox_id = p_sandbox_id;
        insert into app.demo_authorization_objects (
          sandbox_id, id, object_key, object_type, title, customer_key,
          assigned_identity_key, customer_visible, sort_order
        ) values (
          p_sandbox_id, v_work_order_object_id, v_work_order_reference,
          'work_order', '安全危险现场履约', v_membership.customer_key,
          'dispatch', true, v_sort_order
        );
      end if;
      v_work_order_id := gen_random_uuid();
      insert into app.service_work_orders (
        sandbox_id, id, object_id, request_id, reference, status,
        emergency, created_at
      ) values (
        p_sandbox_id, v_work_order_id, v_work_order_object_id, v_request_id,
        v_work_order_reference, 'pending_dispatch', true, p_now
      );

      insert into app.service_sla_cycles (
        sandbox_id, request_id, cycle_number, entitlement_snapshot_id,
        response_target_minutes, restoration_target_minutes,
        applied_calendar_version, started_at, response_started_at,
        restoration_started_at, response_due_at, restoration_due_at
      )
      select
        original.sandbox_id, original.request_id, 2,
        original.entitlement_snapshot_id, 15, 480, 'safety-24x7-v1',
        p_now, p_now, p_now,
        app.add_service_calendar_minutes(p_now, 15, 'safety-24x7-v1'),
        app.add_service_calendar_minutes(p_now, 480, 'safety-24x7-v1')
      from app.service_sla_cycles original
      where original.sandbox_id = p_sandbox_id
        and original.request_id = v_request_id
        and original.cycle_number = 1;

      insert into app.service_request_timeline_events (
        sandbox_id, request_id, event_key, summary, actor_key, occurred_at
      ) values
        (
          p_sandbox_id, v_request_id, 'safety-hazard-recorded',
          case when v_device.status = 'retired'
            then '客户补报安全症状；系统记录危险，设备保持退役状态，且没有声称远程断电。'
            else '客户补报安全症状；系统记录危险并标为停用待检，不代表远程断电。'
          end,
          v_identity.identity_key, p_now
        ),
        (
          p_sandbox_id, v_request_id, 'emergency-work-order-created',
          '原服务请求已升级并形成紧急工单，等待调度安排现场处置。',
          null, p_now
        );
      insert into app.service_notification_outbox (
        sandbox_id, request_id, event_key, recipient_identity_key,
        title, body, created_at
      ) values
        (
          p_sandbox_id, v_request_id, 'safety-hazard-accepted', 'dispatch',
          '服务请求补报安全危险',
          v_request_reference || ' 已升级，请立即分诊并安排现场处置。', p_now
        ),
        (
          p_sandbox_id, v_request_id, 'safety-hazard-accepted', 'supervisor',
          '安全危险需要主管关注',
          v_request_reference || ' 已升级为安全危险，响应 SLA 已重算。', p_now
        );
      v_result := app.service_request_detail_json(p_sandbox_id, v_request_id);
      insert into app.service_request_audit_events (
        sandbox_id, request_id, identity_key, role_snapshot, action_key,
        outcome, after_snapshot, correlation_number, occurred_at
      ) values (
        p_sandbox_id, v_request_id, v_identity.identity_key, v_identity.role_key,
        'escalate-safety', 'allowed', v_result,
        'SRA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
        p_now
      );
      insert into app.service_request_command_records (
        sandbox_id, idempotency_key, identity_key, command_key,
        payload_snapshot, request_id, result_snapshot, existing_active_request,
        completed_at
      ) values (
        p_sandbox_id, p_idempotency_key, v_identity.identity_key, 'submit',
        v_payload, v_request_id, v_result, true, p_now
      );
      return query select v_result, false, true, p_now, null::text;
      return;
    end if;

    v_result := app.service_request_detail_json(p_sandbox_id, v_existing_request.id);
    insert into app.service_request_command_records (
      sandbox_id, idempotency_key, identity_key, command_key,
      payload_snapshot, request_id, result_snapshot, existing_active_request,
      completed_at
    ) values (
      p_sandbox_id, p_idempotency_key, v_identity.identity_key, 'submit',
      v_payload, v_existing_request.id, v_result, true, p_now
    );
    return query select v_result, false, true, p_now, null::text;
    return;
  end if;

  select object.id, object.object_key
  into v_request_object_id, v_request_reference
  from app.demo_authorization_objects object
  where object.sandbox_id = p_sandbox_id
    and object.id = app.demo_seed_uuid(p_sandbox_id, 'service-request-primary')
    and object.customer_key = v_membership.customer_key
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
    v_request_reference := 'SR-' || to_char(p_now at time zone 'Asia/Shanghai', 'YYYYMMDD')
      || '-' || upper(substr(replace(v_request_object_id::text, '-', ''), 1, 8));
    select coalesce(max(object.sort_order), 0) + 1 into v_sort_order
    from app.demo_authorization_objects object
    where object.sandbox_id = p_sandbox_id;
    insert into app.demo_authorization_objects (
      sandbox_id, id, object_key, object_type, title, customer_key,
      assigned_identity_key, customer_visible, sort_order
    ) values (
      p_sandbox_id, v_request_object_id, v_request_reference,
      'service_request', '客户提交的充电设备服务请求',
      v_membership.customer_key, 'dispatch', true, v_sort_order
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
    select gen_random_uuid() as attachment_id
    where attachment_index > 0
  ) generated;

  insert into app.service_requests (
    sandbox_id, id, object_id, reference, device_id, customer_key, site_id,
    status, severity, priority, symptoms, description, attachment_metadata,
    contact_snapshot, submitted_by_identity_key, accepted_at,
    response_started_at, restoration_started_at
  ) values (
    p_sandbox_id, v_request_id, v_request_object_id, v_request_reference,
    p_device_id, v_membership.customer_key, v_device.site_id,
    'submitted', v_severity, v_priority, p_symptoms, p_description,
    v_attachment_metadata,
    jsonb_build_object(
      'displayName', v_portal_user.display_name,
      'email', v_portal_user.email,
      'membershipRole', v_membership.membership_role
    ),
    v_identity.identity_key, p_now, p_now, p_now
  );

  insert into app.service_request_attachments (
    sandbox_id, id, request_id, name, media_type, size_bytes, sha256,
    file_bytes, sanitized, metadata_removed, created_at
  )
  select
    p_sandbox_id,
    (metadata.attachment->>'id')::uuid,
    v_request_id,
    source.attachment->>'name',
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

  select payload into strict v_entitlement
  from app.freeze_service_entitlement_snapshot(
    p_sandbox_id, p_session_token_hash, v_request_object_id, p_device_id, p_now
  );
  if v_severity = 'safety_hazard' then
    v_response_target := 15;
    v_restoration_target := 480;
    v_applied_calendar := 'safety-24x7-v1';
  elsif v_severity = 'unavailable' then
    v_response_target := case when v_entitlement->>'serviceLevel' = 'priority' then 60 else 240 end;
    v_restoration_target := case when v_entitlement->>'serviceLevel' = 'priority' then 480 else 960 end;
    v_applied_calendar := v_entitlement->>'serviceCalendarVersion';
  elsif v_severity = 'degraded' then
    v_response_target := case when v_entitlement->>'serviceLevel' = 'priority' then 120 else 480 end;
    v_restoration_target := case when v_entitlement->>'serviceLevel' = 'priority' then 960 else 1920 end;
    v_applied_calendar := v_entitlement->>'serviceCalendarVersion';
  else
    v_response_target := case when v_entitlement->>'serviceLevel' = 'priority' then 240 else 480 end;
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
      app.add_service_calendar_minutes(p_now, v_restoration_target, v_applied_calendar)
    end
  );

  insert into app.service_request_timeline_events (
    sandbox_id, request_id, event_key, summary, actor_key, occurred_at
  ) values (
    p_sandbox_id, v_request_id, 'service-request-accepted',
    case when v_restoration_target is null
      then '服务请求已受理；响应时限从受理时刻启动，咨询维护不启动恢复时限。'
      else '服务请求已受理；响应与恢复时限从同一时刻启动。'
    end,
    v_identity.identity_key, p_now
  );

  if v_severity = 'safety_hazard' then
    if v_device.status <> 'retired' then
      update app.installation_devices device
      set status = 'inactive_pending_inspection'
      where device.sandbox_id = p_sandbox_id and device.id = p_device_id;
    end if;
    insert into app.service_safety_hazards (
      sandbox_id, request_id, device_id, hazard_type, status, recorded_at
    ) values (
      p_sandbox_id, v_request_id, p_device_id,
      'electrical_fire_risk', 'open', p_now
    );

    select object.id, object.object_key
    into v_work_order_object_id, v_work_order_reference
    from app.demo_authorization_objects object
    where object.sandbox_id = p_sandbox_id
      and object.id = app.demo_seed_uuid(p_sandbox_id, 'work-order-primary')
      and v_request_object_id = app.demo_seed_uuid(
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
      v_work_order_reference := 'WO-' || to_char(p_now at time zone 'Asia/Shanghai', 'YYYYMMDD')
        || '-' || upper(substr(replace(v_work_order_object_id::text, '-', ''), 1, 8));
      select coalesce(max(object.sort_order), 0) + 1 into v_sort_order
      from app.demo_authorization_objects object
      where object.sandbox_id = p_sandbox_id;
      insert into app.demo_authorization_objects (
        sandbox_id, id, object_key, object_type, title, customer_key,
        assigned_identity_key, customer_visible, sort_order
      ) values (
        p_sandbox_id, v_work_order_object_id, v_work_order_reference,
        'work_order', '安全危险现场履约', v_membership.customer_key,
        'dispatch', true, v_sort_order
      );
    end if;
    v_work_order_id := gen_random_uuid();
    insert into app.service_work_orders (
      sandbox_id, id, object_id, request_id, reference, status,
      emergency, created_at
    ) values (
      p_sandbox_id, v_work_order_id, v_work_order_object_id, v_request_id,
      v_work_order_reference, 'pending_dispatch', true, p_now
    );
    insert into app.service_request_timeline_events (
      sandbox_id, request_id, event_key, summary, actor_key, occurred_at
    ) values
      (
        p_sandbox_id, v_request_id, 'safety-hazard-recorded',
        case when v_device.status = 'retired'
          then '系统根据客户观察识别安全危险；设备保持退役状态，且没有声称远程断电。'
          else '系统根据客户观察识别安全危险；设备标为停用待检，不代表远程断电。'
        end,
        null, p_now
      ),
      (
        p_sandbox_id, v_request_id, 'emergency-work-order-created',
        '紧急工单已形成，等待调度安排具备资格的工程师到场。',
        null, p_now
      );
    insert into app.service_notification_outbox (
      sandbox_id, request_id, event_key, recipient_identity_key,
      title, body, created_at
    ) values
      (
        p_sandbox_id, v_request_id, 'safety-hazard-accepted', 'dispatch',
        '新的安全危险服务请求',
        v_request_reference || ' 已受理，请立即分诊并安排现场处置。', p_now
      ),
      (
        p_sandbox_id, v_request_id, 'safety-hazard-accepted', 'supervisor',
        '安全危险需要主管关注',
        v_request_reference || ' 已受理，响应 SLA 已启动。', p_now
      );
  end if;

  v_result := app.service_request_detail_json(p_sandbox_id, v_request_id);
  insert into app.service_request_audit_events (
    sandbox_id, request_id, identity_key, role_snapshot, action_key,
    outcome, after_snapshot, correlation_number, occurred_at
  ) values (
    p_sandbox_id, v_request_id, v_identity.identity_key, v_identity.role_key,
    'submit', 'allowed', v_result,
    'SRA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
    p_now
  );
  insert into app.service_request_command_records (
    sandbox_id, idempotency_key, identity_key, command_key,
    payload_snapshot, request_id, result_snapshot, existing_active_request,
    completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_identity.identity_key, 'submit',
    v_payload, v_request_id, v_result, false, p_now
  );
  return query select v_result, false, false, p_now, null::text;
end
$$;

create function app.get_customer_service_request_detail(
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
  select app.service_request_detail_json(request.sandbox_id, request.id)
  into v_result
  from app.service_requests request
  where request.sandbox_id = p_sandbox_id
    and request.id = p_request_id
    and request.customer_key = v_customer_key;
  return v_result;
end
$$;

create function app.get_customer_service_request_attachment(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_request_id uuid,
  p_attachment_id uuid
)
returns table (payload jsonb, file_base64 text)
language plpgsql
stable
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity_key text;
  v_customer_key text;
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

  return query
  select jsonb_build_object(
      'name', attachment.name,
      'mediaType', attachment.media_type
    ),
    encode(attachment.file_bytes, 'base64')
  from app.service_request_attachments attachment
  join app.service_requests request
    on request.sandbox_id = attachment.sandbox_id
   and request.id = attachment.request_id
  where attachment.sandbox_id = p_sandbox_id
    and attachment.request_id = p_request_id
    and attachment.id = p_attachment_id
    and request.customer_key = v_customer_key;
end
$$;

revoke all on app.service_safety_hazards from public;
revoke all on app.service_work_orders from public;
revoke all on app.service_sla_cycles from public;
revoke all on app.service_request_timeline_events from public;
revoke all on app.service_request_audit_events from public;
revoke all on app.service_notification_outbox from public;
revoke all on app.service_notifications from public;
revoke all on app.service_request_command_records from public;
revoke all on function app.service_request_detail_json(uuid, uuid) from public;
revoke all on function app.add_service_calendar_minutes(timestamptz, integer, text) from public;
revoke all on function app.deliver_service_request_notifications(uuid, uuid, timestamptz) from public;
revoke all on function app.deliver_pending_service_request_notifications(timestamptz, integer) from public;
revoke all on function app.get_customer_service_request_detail(uuid, text, uuid) from public;
revoke all on function app.get_customer_service_request_attachment(uuid, text, uuid, uuid) from public;
revoke all on function app.submit_customer_service_request(uuid, text, integer, uuid, uuid, text[], text, jsonb, timestamptz) from public;

grant select, insert on app.service_safety_hazards to weilu_app;
grant select, insert on app.service_work_orders to weilu_app;
grant select, insert, update on app.service_sla_cycles to weilu_app;
grant select, insert on app.service_request_timeline_events to weilu_app;
grant select, insert on app.service_request_audit_events to weilu_app;
grant select, insert, update on app.service_notification_outbox to weilu_app;
grant select, insert on app.service_notifications to weilu_app;
grant select, insert on app.service_request_command_records to weilu_app;
grant execute on function app.service_request_detail_json(uuid, uuid) to weilu_app;
grant execute on function app.add_service_calendar_minutes(timestamptz, integer, text) to weilu_app;
grant execute on function app.deliver_service_request_notifications(uuid, uuid, timestamptz) to weilu_app;
grant execute on function app.deliver_pending_service_request_notifications(timestamptz, integer) to weilu_cleanup;
grant execute on function app.get_customer_service_request_detail(uuid, text, uuid) to weilu_app;
grant execute on function app.get_customer_service_request_attachment(uuid, text, uuid, uuid) to weilu_app;
grant execute on function app.submit_customer_service_request(uuid, text, integer, uuid, uuid, text[], text, jsonb, timestamptz) to weilu_app;
