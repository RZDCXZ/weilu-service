alter table app.installation_projects
  add constraint installation_projects_sandbox_fk
    foreign key (sandbox_id)
    references app.demo_sandboxes (id)
    on delete cascade,
  add column state_version integer not null default 1 check (state_version > 0),
  add column required_skills text[] not null default array['installation', 'ac-7kw']::text[],
  add column required_qualification text not null default 'low-voltage-field',
  add column access_starts_at timestamptz not null default (transaction_timestamp() + interval '2 hours'),
  add column access_ends_at timestamptz not null default (transaction_timestamp() + interval '10 hours'),
  add column proposed_starts_at timestamptz not null default (transaction_timestamp() + interval '3 hours'),
  add column proposed_ends_at timestamptz not null default (transaction_timestamp() + interval '7 hours'),
  add column status_before_suspension text,
  add constraint installation_projects_access_window_valid
    check (access_ends_at > access_starts_at),
  add constraint installation_projects_proposed_window_valid
    check (proposed_ends_at > proposed_starts_at),
  add constraint installation_projects_suspension_origin_valid
    check (
      status_before_suspension is null
      or status_before_suspension in ('scheduled', 'installing', 'remediation')
    );

create table app.installation_devices (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  id uuid not null,
  project_id uuid not null,
  manufacturer_key text not null default 'mock-charge',
  product_model text not null,
  serial_number text not null,
  serial_number_normalized text not null,
  location text not null,
  nameplate_reference text not null,
  status text not null default 'pending_acceptance' check (
    status in ('pending_acceptance', 'active', 'inactive_pending_inspection', 'retired')
  ),
  registered_by_identity_key text not null,
  registered_at timestamptz not null default transaction_timestamp(),
  primary key (sandbox_id, id),
  constraint installation_devices_project_fk
    foreign key (sandbox_id, project_id)
    references app.installation_projects (sandbox_id, id)
    on delete cascade,
  constraint installation_devices_registrar_fk
    foreign key (sandbox_id, registered_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
    on delete cascade,
  constraint installation_devices_vendor_serial_unique
    unique (sandbox_id, manufacturer_key, serial_number_normalized),
  constraint installation_devices_serial_not_blank
    check (nullif(btrim(serial_number), '') is not null),
  constraint installation_devices_location_not_blank
    check (nullif(btrim(location), '') is not null),
  constraint installation_devices_nameplate_not_blank
    check (nullif(btrim(nameplate_reference), '') is not null)
);

create table app.installation_test_versions (
  sandbox_id uuid not null,
  id uuid not null,
  project_id uuid not null,
  device_id uuid not null,
  version_number integer not null check (version_number > 0),
  corrects_version_id uuid,
  correction_reason text,
  nameplate_check text not null check (nameplate_check in ('passed', 'failed')),
  wiring_check text not null check (wiring_check in ('passed', 'failed')),
  protection_check text not null check (protection_check in ('passed', 'failed')),
  grounding_check text not null check (grounding_check in ('passed', 'failed')),
  power_on_self_test text not null check (power_on_self_test in ('passed', 'failed')),
  charging_start_check text not null check (charging_start_check in ('passed', 'failed')),
  charging_stop_check text not null check (charging_stop_check in ('passed', 'failed')),
  abnormal_stop_check text not null check (abnormal_stop_check in ('passed', 'failed')),
  access_control_check text not null check (access_control_check in ('passed', 'failed')),
  notes text not null default '',
  submitted_by_identity_key text not null,
  submitted_at timestamptz not null default transaction_timestamp(),
  primary key (sandbox_id, id),
  constraint installation_test_versions_number_unique
    unique (sandbox_id, device_id, version_number),
  constraint installation_test_versions_project_fk
    foreign key (sandbox_id, project_id)
    references app.installation_projects (sandbox_id, id)
    on delete cascade,
  constraint installation_test_versions_device_fk
    foreign key (sandbox_id, device_id)
    references app.installation_devices (sandbox_id, id)
    on delete cascade,
  constraint installation_test_versions_corrects_fk
    foreign key (sandbox_id, corrects_version_id)
    references app.installation_test_versions (sandbox_id, id)
    on delete cascade,
  constraint installation_test_versions_submitter_fk
    foreign key (sandbox_id, submitted_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
    on delete cascade,
  constraint installation_test_versions_correction_shape check (
    (version_number = 1 and corrects_version_id is null and correction_reason is null)
    or
    (version_number > 1 and corrects_version_id is not null
      and nullif(btrim(correction_reason), '') is not null)
  )
);

create table app.installation_project_test_versions (
  sandbox_id uuid not null,
  id uuid not null,
  project_id uuid not null,
  version_number integer not null check (version_number > 0),
  corrects_version_id uuid,
  correction_reason text,
  site_restoration_check text not null check (site_restoration_check in ('passed', 'failed')),
  labels_check text not null check (labels_check in ('passed', 'failed')),
  user_instructions_check text not null check (user_instructions_check in ('passed', 'failed')),
  notes text not null default '',
  submitted_by_identity_key text not null,
  submitted_at timestamptz not null default transaction_timestamp(),
  primary key (sandbox_id, id),
  constraint installation_project_test_versions_number_unique
    unique (sandbox_id, project_id, version_number),
  constraint installation_project_test_versions_project_fk
    foreign key (sandbox_id, project_id)
    references app.installation_projects (sandbox_id, id)
    on delete cascade,
  constraint installation_project_test_versions_corrects_fk
    foreign key (sandbox_id, corrects_version_id)
    references app.installation_project_test_versions (sandbox_id, id)
    on delete cascade,
  constraint installation_project_test_versions_submitter_fk
    foreign key (sandbox_id, submitted_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
    on delete cascade,
  constraint installation_project_test_versions_correction_shape check (
    (version_number = 1 and corrects_version_id is null and correction_reason is null)
    or
    (version_number > 1 and corrects_version_id is not null
      and nullif(btrim(correction_reason), '') is not null)
  )
);

create table app.installation_device_dispositions (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  project_id uuid not null,
  device_id uuid not null,
  note text not null check (nullif(btrim(note), '') is not null),
  recorded_by_identity_key text not null,
  recorded_at timestamptz not null default transaction_timestamp(),
  primary key (sandbox_id, id),
  constraint installation_device_dispositions_device_unique
    unique (sandbox_id, device_id),
  constraint installation_device_dispositions_project_fk
    foreign key (sandbox_id, project_id)
    references app.installation_projects (sandbox_id, id)
    on delete cascade,
  constraint installation_device_dispositions_device_fk
    foreign key (sandbox_id, device_id)
    references app.installation_devices (sandbox_id, id)
    on delete cascade,
  constraint installation_device_dispositions_recorder_fk
    foreign key (sandbox_id, recorded_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
    on delete cascade
);

create function app.reject_installation_test_version_mutation()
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
  raise exception using errcode = 'P0001', message = 'WEILU_INSTALLATION_TEST_IMMUTABLE';
end
$$;

create trigger installation_test_versions_immutable_update
before update on app.installation_test_versions
for each row execute function app.reject_installation_test_version_mutation();
create trigger installation_test_versions_immutable_delete
before delete on app.installation_test_versions
for each row execute function app.reject_installation_test_version_mutation();
create trigger installation_project_test_versions_immutable_update
before update on app.installation_project_test_versions
for each row execute function app.reject_installation_test_version_mutation();
create trigger installation_project_test_versions_immutable_delete
before delete on app.installation_project_test_versions
for each row execute function app.reject_installation_test_version_mutation();

create table app.installation_project_assignments (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  project_id uuid not null,
  engineer_key text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  assigned_by_identity_key text not null,
  assigned_at timestamptz not null default transaction_timestamp(),
  is_current boolean not null default true,
  primary key (sandbox_id, id),
  constraint installation_project_assignments_project_fk
    foreign key (sandbox_id, project_id)
    references app.installation_projects (sandbox_id, id)
    on delete cascade,
  constraint installation_project_assignments_engineer_fk
    foreign key (sandbox_id, engineer_key)
    references app.survey_engineers (sandbox_id, engineer_key)
    on delete cascade,
  constraint installation_project_assignments_actor_fk
    foreign key (sandbox_id, assigned_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
    on delete cascade,
  constraint installation_project_assignments_window_valid
    check (ends_at > starts_at)
);

create unique index installation_project_assignments_one_current
  on app.installation_project_assignments (sandbox_id, project_id)
  where is_current;

create table app.installation_project_command_records (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  idempotency_key uuid not null,
  project_id uuid not null,
  identity_key text not null,
  command_key text not null,
  payload_snapshot jsonb not null,
  result_snapshot jsonb not null,
  completed_at timestamptz not null default transaction_timestamp(),
  primary key (sandbox_id, idempotency_key),
  constraint installation_project_commands_project_fk
    foreign key (sandbox_id, project_id)
    references app.installation_projects (sandbox_id, id)
    on delete cascade,
  constraint installation_project_commands_identity_fk
    foreign key (sandbox_id, identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
    on delete cascade
);

create table app.installation_project_audit_events (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  project_id uuid not null,
  identity_key text not null,
  role_snapshot text not null,
  action_key text not null,
  outcome text not null check (outcome in ('allowed', 'denied')),
  reason_code text,
  before_snapshot jsonb,
  after_snapshot jsonb,
  correlation_number text not null,
  idempotency_key uuid,
  occurred_at timestamptz not null default transaction_timestamp(),
  primary key (sandbox_id, id),
  constraint installation_project_audit_project_fk
    foreign key (sandbox_id, project_id)
    references app.installation_projects (sandbox_id, id)
    on delete cascade,
  constraint installation_project_audit_identity_fk
    foreign key (sandbox_id, identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
    on delete cascade
);

create table app.installation_project_timeline_events (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  project_id uuid not null,
  event_key text not null,
  summary text not null,
  actor_key text not null,
  visibility text not null check (visibility in ('internal', 'customer')),
  occurred_at timestamptz not null default transaction_timestamp(),
  primary key (sandbox_id, id),
  constraint installation_project_timeline_project_fk
    foreign key (sandbox_id, project_id)
    references app.installation_projects (sandbox_id, id)
    on delete cascade,
  constraint installation_project_timeline_actor_fk
    foreign key (sandbox_id, actor_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
    on delete cascade
);

alter table app.installation_project_assignments enable row level security;
alter table app.installation_project_assignments force row level security;
alter table app.installation_project_command_records enable row level security;
alter table app.installation_project_command_records force row level security;
alter table app.installation_project_audit_events enable row level security;
alter table app.installation_project_audit_events force row level security;
alter table app.installation_project_timeline_events enable row level security;
alter table app.installation_project_timeline_events force row level security;
alter table app.installation_devices enable row level security;
alter table app.installation_devices force row level security;
alter table app.installation_test_versions enable row level security;
alter table app.installation_test_versions force row level security;
alter table app.installation_project_test_versions enable row level security;
alter table app.installation_project_test_versions force row level security;
alter table app.installation_device_dispositions enable row level security;
alter table app.installation_device_dispositions force row level security;

create policy installation_project_assignments_current_sandbox
  on app.installation_project_assignments
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy installation_project_commands_current_sandbox
  on app.installation_project_command_records
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy installation_project_audit_current_sandbox
  on app.installation_project_audit_events
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy installation_project_timeline_current_sandbox
  on app.installation_project_timeline_events
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy installation_devices_current_sandbox on app.installation_devices
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy installation_test_versions_current_sandbox on app.installation_test_versions
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy installation_project_test_versions_current_sandbox
  on app.installation_project_test_versions
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy installation_device_dispositions_current_sandbox
  on app.installation_device_dispositions
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create function app.installation_device_json(
  p_sandbox_id uuid,
  p_device_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'id', device.id,
    'projectId', device.project_id,
    'manufacturerKey', device.manufacturer_key,
    'productModel', device.product_model,
    'serialNumber', device.serial_number,
    'location', device.location,
    'nameplateReference', device.nameplate_reference,
    'status', device.status,
    'registeredAt', device.registered_at,
    'dispositionRequired', project.status = 'cancelled' and disposition.id is null,
    'disposition', case when disposition.id is null then null else jsonb_build_object(
      'id', disposition.id,
      'note', disposition.note,
      'recordedBy', jsonb_build_object(
        'identityKey', recorder.identity_key,
        'displayName', recorder.display_name,
        'role', recorder.role_key
      ),
      'recordedAt', disposition.recorded_at,
      'immutable', true
    ) end,
    'testVersions', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id', version.id,
            'versionNumber', version.version_number,
            'correctsVersionId', version.corrects_version_id,
            'correctionReason', version.correction_reason,
            'checks', jsonb_build_object(
              'nameplate', version.nameplate_check,
              'wiring', version.wiring_check,
              'protection', version.protection_check,
              'grounding', version.grounding_check,
              'powerOnSelfTest', version.power_on_self_test,
              'chargingStart', version.charging_start_check,
              'chargingStop', version.charging_stop_check,
              'abnormalStop', version.abnormal_stop_check,
              'accessControl', version.access_control_check
            ),
            'notes', version.notes,
            'passed', version.nameplate_check = 'passed'
              and version.wiring_check = 'passed'
              and version.protection_check = 'passed'
              and version.grounding_check = 'passed'
              and version.power_on_self_test = 'passed'
              and version.charging_start_check = 'passed'
              and version.charging_stop_check = 'passed'
              and version.abnormal_stop_check = 'passed'
              and version.access_control_check = 'passed',
            'submittedBy', jsonb_build_object(
              'identityKey', submitter.identity_key,
              'displayName', submitter.display_name,
              'role', submitter.role_key
            ),
            'submittedAt', version.submitted_at,
            'immutable', true
          ) order by version.version_number desc
        ),
        '[]'::jsonb
      )
      from app.installation_test_versions version
      join app.sandbox_role_presets submitter
        on submitter.sandbox_id = version.sandbox_id
       and submitter.identity_key = version.submitted_by_identity_key
      where version.sandbox_id = device.sandbox_id
        and version.device_id = device.id
    )
  )
  from app.installation_devices device
  join app.installation_projects project
    on project.sandbox_id = device.sandbox_id
   and project.id = device.project_id
  left join app.installation_device_dispositions disposition
    on disposition.sandbox_id = device.sandbox_id
   and disposition.device_id = device.id
  left join app.sandbox_role_presets recorder
    on recorder.sandbox_id = disposition.sandbox_id
   and recorder.identity_key = disposition.recorded_by_identity_key
  where device.sandbox_id = p_sandbox_id and device.id = p_device_id
$$;

create function app.installation_project_test_version_json(
  p_sandbox_id uuid,
  p_version_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'id', version.id,
    'versionNumber', version.version_number,
    'correctsVersionId', version.corrects_version_id,
    'correctionReason', version.correction_reason,
    'checks', jsonb_build_object(
      'siteRestoration', version.site_restoration_check,
      'labels', version.labels_check,
      'userInstructions', version.user_instructions_check
    ),
    'notes', version.notes,
    'passed', version.site_restoration_check = 'passed'
      and version.labels_check = 'passed'
      and version.user_instructions_check = 'passed',
    'submittedBy', jsonb_build_object(
      'identityKey', submitter.identity_key,
      'displayName', submitter.display_name,
      'role', submitter.role_key
    ),
    'submittedAt', version.submitted_at,
    'immutable', true
  )
  from app.installation_project_test_versions version
  join app.sandbox_role_presets submitter
    on submitter.sandbox_id = version.sandbox_id
   and submitter.identity_key = version.submitted_by_identity_key
  where version.sandbox_id = p_sandbox_id and version.id = p_version_id
$$;

create function app.installation_project_technical_complete(
  p_sandbox_id uuid,
  p_project_id uuid
)
returns boolean
language plpgsql
stable
security invoker
set search_path = app, pg_temp
as $$
declare
  v_project app.installation_projects%rowtype;
  v_planned_count integer;
  v_registered_count integer;
  v_project_test app.installation_project_test_versions%rowtype;
begin
  select project.* into v_project
  from app.installation_projects project
  where project.sandbox_id = p_sandbox_id and project.id = p_project_id;
  if not found then return false; end if;

  select coalesce(sum(item.quantity), 0)::integer into v_planned_count
  from app.installation_contract_items item
  where item.sandbox_id = p_sandbox_id
    and item.contract_version_id = v_project.contract_version_id
    and item.item_type = 'product';
  select count(*)::integer into v_registered_count
  from app.installation_devices device
  where device.sandbox_id = p_sandbox_id and device.project_id = p_project_id;
  if v_planned_count = 0 or v_registered_count <> v_planned_count then
    return false;
  end if;
  if exists (
    select 1
    from app.installation_devices device
    left join lateral (
      select version.*
      from app.installation_test_versions version
      where version.sandbox_id = device.sandbox_id
        and version.device_id = device.id
      order by version.version_number desc
      limit 1
    ) latest on true
    where device.sandbox_id = p_sandbox_id
      and device.project_id = p_project_id
      and (
        latest.id is null
        or latest.nameplate_check <> 'passed'
        or latest.wiring_check <> 'passed'
        or latest.protection_check <> 'passed'
        or latest.grounding_check <> 'passed'
        or latest.power_on_self_test <> 'passed'
        or latest.charging_start_check <> 'passed'
        or latest.charging_stop_check <> 'passed'
        or latest.abnormal_stop_check <> 'passed'
        or latest.access_control_check <> 'passed'
      )
  ) then
    return false;
  end if;
  select version.* into v_project_test
  from app.installation_project_test_versions version
  where version.sandbox_id = p_sandbox_id
    and version.project_id = p_project_id
  order by version.version_number desc
  limit 1;
  return found
    and v_project_test.site_restoration_check = 'passed'
    and v_project_test.labels_check = 'passed'
    and v_project_test.user_instructions_check = 'passed';
end
$$;

create function app.installation_project_json(
  p_sandbox_id uuid,
  p_project_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'id', project.id,
    'reference', project.reference,
    'status', project.status,
    'stateVersion', project.state_version,
    'customer', jsonb_build_object(
      'key', customer.customer_key,
      'displayName', customer.display_name
    ),
    'site', jsonb_build_object(
      'id', site.id,
      'name', site.name,
      'address', site.address
    ),
    'contractId', project.contract_id,
    'contractVersionId', project.contract_version_id,
    'contractScope', jsonb_build_object(
      'versionNumber', contract_version.version_number,
      'plannedDevices', (
        select coalesce(
          jsonb_agg(
            jsonb_build_object(
              'productModel', planned.product_model,
              'quantity', planned.quantity
            ) order by planned.product_model
          ),
          '[]'::jsonb
        )
        from (
          select item.product_model, sum(item.quantity)::integer as quantity
          from app.installation_contract_items item
          where item.sandbox_id = project.sandbox_id
            and item.contract_version_id = project.contract_version_id
            and item.item_type = 'product'
          group by item.product_model
        ) planned
      ),
      'items', app.installation_contract_version_json(
        project.sandbox_id,
        project.contract_version_id
      ) -> 'items'
    ),
    'plannedDevices', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'productModel', planned.product_model,
            'quantity', planned.quantity
          ) order by planned.product_model
        ),
        '[]'::jsonb
      )
      from (
        select item.product_model, sum(item.quantity)::integer as quantity
        from app.installation_contract_items item
        where item.sandbox_id = project.sandbox_id
          and item.contract_version_id = project.contract_version_id
          and item.item_type = 'product'
        group by item.product_model
      ) planned
    ),
    'requiredSkills', project.required_skills,
    'requiredQualification', project.required_qualification,
    'accessWindow', jsonb_build_object(
      'startsAt', project.access_starts_at,
      'endsAt', project.access_ends_at
    ),
    'proposedSlot', jsonb_build_object(
      'startsAt', project.proposed_starts_at,
      'endsAt', project.proposed_ends_at
    ),
    'assignedEngineer', case when assignment.id is null then null else jsonb_build_object(
      'engineerKey', engineer.engineer_key,
      'displayName', engineer.display_name,
      'startsAt', assignment.starts_at,
      'endsAt', assignment.ends_at
    ) end,
    'devices', (
      select coalesce(
        jsonb_agg(
          app.installation_device_json(device.sandbox_id, device.id)
          order by device.registered_at, device.id
        ),
        '[]'::jsonb
      )
      from app.installation_devices device
      where device.sandbox_id = project.sandbox_id
        and device.project_id = project.id
    ),
    'projectChecks', (
      select case when count(*) = 0 then null else jsonb_build_object(
        'current', (
          jsonb_agg(
            app.installation_project_test_version_json(version.sandbox_id, version.id)
            order by version.version_number desc
          ) -> 0
        ),
        'versions', jsonb_agg(
          app.installation_project_test_version_json(version.sandbox_id, version.id)
          order by version.version_number desc
        )
      ) end
      from app.installation_project_test_versions version
      where version.sandbox_id = project.sandbox_id
        and version.project_id = project.id
    ),
    'technicalComplete', app.installation_project_technical_complete(
      project.sandbox_id,
      project.id
    ),
    'createdAt', project.created_at
  )
  from app.installation_projects project
  join app.demo_customers customer
    on customer.sandbox_id = project.sandbox_id
   and customer.customer_key = project.customer_key
  join app.crm_customer_sites site
    on site.sandbox_id = project.sandbox_id
   and site.customer_key = project.customer_key
   and site.id = project.site_id
  join app.installation_contract_versions contract_version
    on contract_version.sandbox_id = project.sandbox_id
   and contract_version.id = project.contract_version_id
  left join app.installation_project_assignments assignment
    on assignment.sandbox_id = project.sandbox_id
   and assignment.project_id = project.id
   and assignment.is_current
  left join app.survey_engineers engineer
    on engineer.sandbox_id = assignment.sandbox_id
   and engineer.engineer_key = assignment.engineer_key
  where project.sandbox_id = p_sandbox_id and project.id = p_project_id
$$;

create function app.installation_project_engineer_blocking_reasons(
  p_sandbox_id uuid,
  p_project_id uuid,
  p_engineer_key text,
  p_starts_at timestamptz,
  p_ends_at timestamptz
)
returns text[]
language plpgsql
stable
security invoker
set search_path = app, pg_temp
as $$
declare
  v_project app.installation_projects%rowtype;
  v_engineer app.survey_engineers%rowtype;
  v_qualification_valid_until timestamptz;
  v_reasons text[] := '{}'::text[];
begin
  select project.* into v_project
  from app.installation_projects project
  where project.sandbox_id = p_sandbox_id and project.id = p_project_id;
  if not found then return array['安装项目不存在']::text[]; end if;

  select engineer.* into v_engineer
  from app.survey_engineers engineer
  where engineer.sandbox_id = p_sandbox_id
    and engineer.engineer_key = p_engineer_key;
  if not found then
    return array['工程师不存在或已停用']::text[];
  end if;
  if v_engineer.identity_key is null then
    v_reasons := array_append(v_reasons, '当前演示无可提交身份');
  end if;
  if not (
    select coalesce(array_agg(skill.skill_key order by skill.skill_key), '{}'::text[])
      @> v_project.required_skills
    from app.survey_engineer_skills skill
    where skill.sandbox_id = p_sandbox_id
      and skill.engineer_key = p_engineer_key
  ) then
    v_reasons := array_append(v_reasons, '缺少安装或产品技能');
  end if;
  select qualification.valid_until into v_qualification_valid_until
  from app.survey_safety_qualifications qualification
  where qualification.sandbox_id = p_sandbox_id
    and qualification.engineer_key = p_engineer_key
    and qualification.qualification_key = v_project.required_qualification;
  if v_qualification_valid_until is null or v_qualification_valid_until < p_ends_at then
    v_reasons := array_append(v_reasons, '安全资格在作业前失效');
  end if;
  if not exists (
    select 1 from app.survey_work_windows work_window
    where work_window.sandbox_id = p_sandbox_id
      and work_window.engineer_key = p_engineer_key
      and tstzrange(work_window.starts_at, work_window.ends_at, '[)')
        @> tstzrange(p_starts_at, p_ends_at, '[)')
  ) then
    v_reasons := array_append(v_reasons, '不在工程师工作时段');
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
      and tstzrange(assignment.starts_at, assignment.ends_at, '[)')
        && tstzrange(p_starts_at, p_ends_at, '[)')
  ) or exists (
    select 1 from app.installation_project_assignments assignment
    where assignment.sandbox_id = p_sandbox_id
      and assignment.engineer_key = p_engineer_key
      and assignment.project_id <> p_project_id
      and assignment.is_current
      and tstzrange(assignment.starts_at, assignment.ends_at, '[)')
        && tstzrange(p_starts_at, p_ends_at, '[)')
  ) then
    v_reasons := array_append(v_reasons, '计划时段存在冲突');
  end if;
  if not (
    tstzrange(v_project.access_starts_at, v_project.access_ends_at, '[)')
      @> tstzrange(p_starts_at, p_ends_at, '[)')
  ) then
    v_reasons := array_append(v_reasons, '不在站点可入场时段');
  end if;
  return v_reasons;
end
$$;

create function app.get_installation_project(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_project_id uuid
)
returns table (payload jsonb)
language plpgsql
stable
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity_key text;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  v_identity_key := app.installation_contract_session_identity(
    p_sandbox_id,
    p_session_token_hash
  );
  if v_identity_key not in ('dispatch', 'engineer', 'supervisor', 'sales') then
    raise exception using errcode = 'P0001', message = 'WEILU_INSTALLATION_PROJECT_ACCESS_FORBIDDEN';
  end if;
  return query
  select app.installation_project_json(project.sandbox_id, project.id)
  from app.installation_projects project
  where project.sandbox_id = p_sandbox_id
    and project.id = p_project_id
    and (
      v_identity_key <> 'engineer'
      or exists (
        select 1
        from app.installation_project_assignments assignment
        join app.survey_engineers engineer
          on engineer.sandbox_id = assignment.sandbox_id
         and engineer.engineer_key = assignment.engineer_key
        where assignment.sandbox_id = project.sandbox_id
          and assignment.project_id = project.id
          and assignment.is_current
          and engineer.identity_key = v_identity_key
      )
    );
end
$$;

create function app.list_installation_projects(
  p_sandbox_id uuid,
  p_session_token_hash text
)
returns table (payload jsonb)
language plpgsql
stable
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity_key text;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  v_identity_key := app.installation_contract_session_identity(
    p_sandbox_id,
    p_session_token_hash
  );
  if v_identity_key not in ('dispatch', 'engineer', 'supervisor', 'sales') then
    raise exception using errcode = 'P0001', message = 'WEILU_INSTALLATION_PROJECT_ACCESS_FORBIDDEN';
  end if;
  return query select jsonb_build_object(
    'projects', coalesce(
      jsonb_agg(
        app.installation_project_json(project.sandbox_id, project.id)
        order by project.created_at desc
      ),
      '[]'::jsonb
    )
  )
  from app.installation_projects project
  where project.sandbox_id = p_sandbox_id
    and (
      v_identity_key <> 'engineer'
      or exists (
        select 1
        from app.installation_project_assignments assignment
        join app.survey_engineers engineer
          on engineer.sandbox_id = assignment.sandbox_id
         and engineer.engineer_key = assignment.engineer_key
        where assignment.sandbox_id = project.sandbox_id
          and assignment.project_id = project.id
          and assignment.is_current
          and engineer.identity_key = v_identity_key
      )
    );
end
$$;

create function app.get_installation_project_scheduling_options(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_project_id uuid
)
returns table (payload jsonb)
language plpgsql
stable
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity_key text;
  v_project app.installation_projects%rowtype;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  v_identity_key := app.installation_contract_session_identity(
    p_sandbox_id,
    p_session_token_hash
  );
  if v_identity_key not in ('dispatch', 'supervisor') then
    raise exception using errcode = 'P0001', message = 'WEILU_INSTALLATION_PROJECT_ACCESS_FORBIDDEN';
  end if;
  select project.* into v_project
  from app.installation_projects project
  where project.sandbox_id = p_sandbox_id and project.id = p_project_id;
  if not found then return; end if;
  return query select jsonb_build_object(
    'project', app.installation_project_json(p_sandbox_id, p_project_id),
    'recommendedSlot', jsonb_build_object(
      'startsAt', v_project.proposed_starts_at,
      'endsAt', v_project.proposed_ends_at
    ),
    'candidates', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'engineerKey', engineer.engineer_key,
            'displayName', engineer.display_name,
            'eligible', cardinality(candidate.blocking_reasons) = 0,
            'blockingReasons', candidate.blocking_reasons,
            'qualificationValidUntil', qualification.valid_until
          ) order by cardinality(candidate.blocking_reasons), engineer.display_name
        ),
        '[]'::jsonb
      )
      from app.survey_engineers engineer
      cross join lateral (
        select app.installation_project_engineer_blocking_reasons(
          p_sandbox_id,
          p_project_id,
          engineer.engineer_key,
          v_project.proposed_starts_at,
          v_project.proposed_ends_at
        ) as blocking_reasons
      ) candidate
      left join app.survey_safety_qualifications qualification
        on qualification.sandbox_id = engineer.sandbox_id
       and qualification.engineer_key = engineer.engineer_key
       and qualification.qualification_key = v_project.required_qualification
      where engineer.sandbox_id = p_sandbox_id
    )
  );
end
$$;

create function app.execute_installation_project_command(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_project_id uuid,
  p_expected_version integer,
  p_idempotency_key uuid,
  p_command_key text,
  p_payload jsonb,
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
  v_project app.installation_projects%rowtype;
  v_existing app.installation_project_command_records%rowtype;
  v_command_payload jsonb;
  v_result jsonb;
  v_starts_at timestamptz;
  v_ends_at timestamptz;
  v_engineer_key text;
  v_engineer app.survey_engineers%rowtype;
  v_reasons text[];
  v_device app.installation_devices%rowtype;
  v_latest_test app.installation_test_versions%rowtype;
  v_latest_project_test app.installation_project_test_versions%rowtype;
  v_device_id uuid;
  v_test_id uuid;
  v_test_version integer;
  v_planned_quantity integer;
  v_registered_quantity integer;
  v_is_current_engineer boolean;
  v_access_reason text;
  v_access_error text;
  v_event_key text;
  v_summary text;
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
      raise exception using errcode = 'P0001', message = 'WEILU_IDENTITY_REVISION_MISMATCH';
    end if;
    raise exception using errcode = 'P0001', message = 'WEILU_SANDBOX_SESSION_INVALID';
  end if;
  select project.* into v_project
  from app.installation_projects project
  where project.sandbox_id = p_sandbox_id and project.id = p_project_id
  for update;
  if not found then
    return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_PROJECT_NOT_FOUND'::text;
    return;
  end if;
  v_command_payload := jsonb_build_object(
    'projectId', p_project_id,
    'expectedVersion', p_expected_version,
    'commandKey', p_command_key,
    'payload', p_payload
  );
  select command.* into v_existing
  from app.installation_project_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.identity_key <> v_identity.identity_key
      or v_existing.payload_snapshot <> v_command_payload then
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_PROJECT_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true, v_existing.completed_at, null::text;
    return;
  end if;

  select exists (
    select 1
    from app.installation_project_assignments assignment
    join app.survey_engineers engineer
      on engineer.sandbox_id = assignment.sandbox_id
     and engineer.engineer_key = assignment.engineer_key
    where assignment.sandbox_id = p_sandbox_id
      and assignment.project_id = p_project_id
      and assignment.is_current
      and engineer.identity_key = v_identity.identity_key
  ) into v_is_current_engineer;
  if p_command_key = 'schedule' and v_identity.identity_key <> 'dispatch' then
    v_access_reason := 'dispatch_required';
    v_access_error := 'WEILU_INSTALLATION_PROJECT_ACCESS_FORBIDDEN';
  elsif p_command_key in (
    'start', 'register-device', 'submit-device-test',
    'submit-project-checks', 'submit-for-acceptance'
  ) and not v_is_current_engineer then
    v_access_reason := 'current_engineer_required';
    v_access_error := 'WEILU_INSTALLATION_PROJECT_CURRENT_ENGINEER_REQUIRED';
  elsif p_command_key in ('suspend', 'resume', 'cancel')
    and v_identity.identity_key not in ('dispatch', 'supervisor') then
    v_access_reason := 'operations_role_required';
    v_access_error := 'WEILU_INSTALLATION_PROJECT_ACCESS_FORBIDDEN';
  elsif p_command_key = 'record-disposition'
    and v_identity.identity_key <> 'supervisor' then
    v_access_reason := 'supervisor_required';
    v_access_error := 'WEILU_INSTALLATION_PROJECT_ACCESS_FORBIDDEN';
  end if;
  if v_access_error is not null then
    insert into app.installation_project_audit_events (
      sandbox_id, project_id, identity_key, role_snapshot, action_key, outcome,
      reason_code, before_snapshot, correlation_number, idempotency_key, occurred_at
    ) values (
      p_sandbox_id, p_project_id, v_identity.identity_key, v_identity.role_key,
      p_command_key, 'denied', v_access_reason,
      jsonb_build_object('status', v_project.status, 'stateVersion', v_project.state_version),
      'IPA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
      p_idempotency_key, p_now
    );
    return query select null::jsonb, false, p_now, v_access_error;
    return;
  end if;

  if p_command_key = 'register-device'
    and exists (
      select 1
      from app.installation_project_assignments assignment
      join app.survey_engineers engineer
        on engineer.sandbox_id = assignment.sandbox_id
       and engineer.engineer_key = assignment.engineer_key
      where assignment.sandbox_id = p_sandbox_id
        and assignment.project_id = p_project_id
        and assignment.is_current
        and engineer.identity_key = v_identity.identity_key
    )
    and exists (
      select 1 from app.installation_devices device
      where device.sandbox_id = p_sandbox_id
        and device.manufacturer_key = 'mock-charge'
        and device.serial_number_normalized = upper(
          regexp_replace(btrim(p_payload ->> 'serialNumber'), E'\\s+', '', 'g')
        )
    ) then
    return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_DEVICE_SERIAL_CONFLICT'::text;
    return;
  end if;
  if v_project.state_version <> p_expected_version then
    raise exception using errcode = 'P0001', message = 'WEILU_OBJECT_VERSION_MISMATCH';
  end if;

  if p_command_key = 'schedule' then
    if v_project.status not in ('pending_schedule', 'scheduled') then
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_PROJECT_STATE_INVALID'::text;
      return;
    end if;
    v_engineer_key := nullif(btrim(p_payload ->> 'engineerKey'), '');
    v_starts_at := (p_payload ->> 'startsAt')::timestamptz;
    v_ends_at := (p_payload ->> 'endsAt')::timestamptz;
    if v_engineer_key is null or v_ends_at <= v_starts_at then
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_PROJECT_SCHEDULE_INVALID'::text;
      return;
    end if;
    select engineer.* into v_engineer
    from app.survey_engineers engineer
    where engineer.sandbox_id = p_sandbox_id
      and engineer.engineer_key = v_engineer_key
    for update;
    if not found then
      v_reasons := array['工程师不存在或已停用']::text[];
    else
      v_reasons := app.installation_project_engineer_blocking_reasons(
        p_sandbox_id,
        p_project_id,
        v_engineer_key,
        v_starts_at,
        v_ends_at
      );
    end if;
    if cardinality(v_reasons) > 0 then
      insert into app.installation_project_audit_events (
        sandbox_id, project_id, identity_key, role_snapshot, action_key, outcome,
        reason_code, before_snapshot, correlation_number, idempotency_key, occurred_at
      ) values (
        p_sandbox_id, p_project_id, v_identity.identity_key, v_identity.role_key,
        p_command_key, 'denied', 'engineer_ineligible',
        jsonb_build_object(
          'status', v_project.status,
          'stateVersion', v_project.state_version,
          'engineerKey', v_engineer_key,
          'reasons', v_reasons
        ),
        'IPA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
        p_idempotency_key, p_now
      );
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_PROJECT_SCHEDULE_INVALID'::text;
      return;
    end if;
    update app.installation_project_assignments assignment
    set is_current = false
    where assignment.sandbox_id = p_sandbox_id
      and assignment.project_id = p_project_id
      and assignment.is_current;
    insert into app.installation_project_assignments (
      sandbox_id, project_id, engineer_key, starts_at, ends_at,
      assigned_by_identity_key, assigned_at
    ) values (
      p_sandbox_id, p_project_id, v_engineer_key, v_starts_at, v_ends_at,
      v_identity.identity_key, p_now
    );
    update app.installation_projects project
    set status = 'scheduled', state_version = project.state_version + 1,
        proposed_starts_at = v_starts_at, proposed_ends_at = v_ends_at
    where project.sandbox_id = p_sandbox_id and project.id = p_project_id;
    v_event_key := 'project-scheduled';
    v_summary := format('安装项目已安排给 %s。', v_engineer_key);
  elsif p_command_key = 'start' then
    if v_project.status <> 'scheduled' then
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_PROJECT_STATE_INVALID'::text;
      return;
    end if;
    update app.installation_projects project
    set status = 'installing', state_version = project.state_version + 1
    where project.sandbox_id = p_sandbox_id and project.id = p_project_id;
    v_event_key := 'installation-started';
    v_summary := '当前获派工程师开始现场安装。';
  elsif p_command_key = 'register-device' then
    if v_project.status not in ('installing', 'remediation') then
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_PROJECT_STATE_INVALID'::text;
      return;
    end if;
    if nullif(btrim(p_payload ->> 'productModel'), '') is null
      or nullif(btrim(p_payload ->> 'serialNumber'), '') is null
      or nullif(btrim(p_payload ->> 'location'), '') is null
      or nullif(btrim(p_payload ->> 'nameplateReference'), '') is null then
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_DEVICE_INVALID'::text;
      return;
    end if;
    select coalesce(sum(item.quantity), 0)::integer into v_planned_quantity
    from app.installation_contract_items item
    where item.sandbox_id = p_sandbox_id
      and item.contract_version_id = v_project.contract_version_id
      and item.item_type = 'product'
      and item.product_model = p_payload ->> 'productModel';
    if v_planned_quantity = 0 then
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_DEVICE_MODEL_INVALID'::text;
      return;
    end if;
    select count(*)::integer into v_registered_quantity
    from app.installation_devices device
    where device.sandbox_id = p_sandbox_id
      and device.project_id = p_project_id
      and device.product_model = p_payload ->> 'productModel';
    if v_registered_quantity >= v_planned_quantity then
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_DEVICE_QUANTITY_EXCEEDED'::text;
      return;
    end if;
    v_device_id := gen_random_uuid();
    begin
      insert into app.installation_devices (
        sandbox_id, id, project_id, product_model, serial_number,
        serial_number_normalized, location, nameplate_reference,
        registered_by_identity_key, registered_at
      ) values (
        p_sandbox_id, v_device_id, p_project_id,
        btrim(p_payload ->> 'productModel'), btrim(p_payload ->> 'serialNumber'),
        upper(regexp_replace(btrim(p_payload ->> 'serialNumber'), E'\\s+', '', 'g')),
        btrim(p_payload ->> 'location'), btrim(p_payload ->> 'nameplateReference'),
        v_identity.identity_key, p_now
      );
    exception when unique_violation then
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_DEVICE_SERIAL_CONFLICT'::text;
      return;
    end;
    update app.installation_projects project
    set state_version = project.state_version + 1
    where project.sandbox_id = p_sandbox_id and project.id = p_project_id;
    v_event_key := 'device-registered';
    v_summary := format('现场登记待验收设备 %s。', btrim(p_payload ->> 'serialNumber'));
  elsif p_command_key = 'submit-device-test' then
    if v_project.status not in ('installing', 'remediation') then
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_PROJECT_STATE_INVALID'::text;
      return;
    end if;
    begin
      v_device_id := (p_payload ->> 'deviceId')::uuid;
    exception when invalid_text_representation then
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_TEST_INVALID'::text;
      return;
    end;
    select device.* into v_device
    from app.installation_devices device
    where device.sandbox_id = p_sandbox_id
      and device.id = v_device_id
      and device.project_id = p_project_id;
    if not found or not coalesce((
      select count(*) = 9 and bool_and(
        value in ('passed', 'failed') and check_item.key in (
          'nameplate', 'wiring', 'protection', 'grounding', 'powerOnSelfTest',
          'chargingStart', 'chargingStop', 'abnormalStop', 'accessControl'
        )
      )
      from jsonb_each_text(p_payload -> 'checks') check_item(key, value)
    ), false) then
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_TEST_INVALID'::text;
      return;
    end if;
    select version.* into v_latest_test
    from app.installation_test_versions version
    where version.sandbox_id = p_sandbox_id
      and version.device_id = v_device_id
    order by version.version_number desc
    limit 1;
    if found then
      if p_payload ->> 'correctsVersionId' is null
        or (p_payload ->> 'correctsVersionId')::uuid <> v_latest_test.id
        or nullif(btrim(p_payload ->> 'correctionReason'), '') is null then
        return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_TEST_INVALID'::text;
        return;
      end if;
      v_test_version := v_latest_test.version_number + 1;
    else
      if p_payload ->> 'correctsVersionId' is not null
        or p_payload ->> 'correctionReason' is not null then
        return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_TEST_INVALID'::text;
        return;
      end if;
      v_test_version := 1;
    end if;
    v_test_id := gen_random_uuid();
    insert into app.installation_test_versions (
      sandbox_id, id, project_id, device_id, version_number,
      corrects_version_id, correction_reason,
      nameplate_check, wiring_check, protection_check, grounding_check,
      power_on_self_test, charging_start_check, charging_stop_check,
      abnormal_stop_check, access_control_check, notes,
      submitted_by_identity_key, submitted_at
    ) values (
      p_sandbox_id, v_test_id, p_project_id, v_device_id, v_test_version,
      case when v_test_version = 1 then null else v_latest_test.id end,
      case when v_test_version = 1 then null else btrim(p_payload ->> 'correctionReason') end,
      p_payload -> 'checks' ->> 'nameplate',
      p_payload -> 'checks' ->> 'wiring',
      p_payload -> 'checks' ->> 'protection',
      p_payload -> 'checks' ->> 'grounding',
      p_payload -> 'checks' ->> 'powerOnSelfTest',
      p_payload -> 'checks' ->> 'chargingStart',
      p_payload -> 'checks' ->> 'chargingStop',
      p_payload -> 'checks' ->> 'abnormalStop',
      p_payload -> 'checks' ->> 'accessControl',
      coalesce(btrim(p_payload ->> 'notes'), ''),
      v_identity.identity_key, p_now
    );
    update app.installation_projects project
    set state_version = project.state_version + 1
    where project.sandbox_id = p_sandbox_id and project.id = p_project_id;
    v_event_key := 'device-test-submitted';
    v_summary := format('设备 %s 安装测试 V%s 已提交并锁定。', v_device.serial_number, v_test_version);
  elsif p_command_key = 'submit-project-checks' then
    if v_project.status not in ('installing', 'remediation') or not coalesce((
      select count(*) = 3 and bool_and(
        value in ('passed', 'failed') and check_item.key in (
          'siteRestoration', 'labels', 'userInstructions'
        )
      )
      from jsonb_each_text(p_payload -> 'checks') check_item(key, value)
    ), false) then
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_TEST_INVALID'::text;
      return;
    end if;
    select version.* into v_latest_project_test
    from app.installation_project_test_versions version
    where version.sandbox_id = p_sandbox_id
      and version.project_id = p_project_id
    order by version.version_number desc
    limit 1;
    if found then
      if p_payload ->> 'correctsVersionId' is null
        or (p_payload ->> 'correctsVersionId')::uuid <> v_latest_project_test.id
        or nullif(btrim(p_payload ->> 'correctionReason'), '') is null then
        return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_TEST_INVALID'::text;
        return;
      end if;
      v_test_version := v_latest_project_test.version_number + 1;
    else
      if p_payload ->> 'correctsVersionId' is not null
        or p_payload ->> 'correctionReason' is not null then
        return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_TEST_INVALID'::text;
        return;
      end if;
      v_test_version := 1;
    end if;
    v_test_id := gen_random_uuid();
    insert into app.installation_project_test_versions (
      sandbox_id, id, project_id, version_number, corrects_version_id,
      correction_reason, site_restoration_check, labels_check,
      user_instructions_check, notes, submitted_by_identity_key, submitted_at
    ) values (
      p_sandbox_id, v_test_id, p_project_id, v_test_version,
      case when v_test_version = 1 then null else v_latest_project_test.id end,
      case when v_test_version = 1 then null else btrim(p_payload ->> 'correctionReason') end,
      p_payload -> 'checks' ->> 'siteRestoration',
      p_payload -> 'checks' ->> 'labels',
      p_payload -> 'checks' ->> 'userInstructions',
      coalesce(btrim(p_payload ->> 'notes'), ''),
      v_identity.identity_key, p_now
    );
    update app.installation_projects project
    set state_version = project.state_version + 1
    where project.sandbox_id = p_sandbox_id and project.id = p_project_id;
    v_event_key := 'project-checks-submitted';
    v_summary := format('项目级安装检查 V%s 已提交并锁定。', v_test_version);
  elsif p_command_key = 'submit-for-acceptance' then
    if v_project.status not in ('installing', 'remediation') then
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_PROJECT_STATE_INVALID'::text;
      return;
    end if;
    if not app.installation_project_technical_complete(p_sandbox_id, p_project_id) then
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_PROJECT_TECHNICAL_INCOMPLETE'::text;
      return;
    end if;
    update app.installation_projects project
    set status = 'pending_customer_acceptance',
        state_version = project.state_version + 1
    where project.sandbox_id = p_sandbox_id and project.id = p_project_id;
    v_event_key := 'project-submitted-for-acceptance';
    v_summary := '全部强制安装测试通过，项目已提交客户整体验收。';
  elsif p_command_key = 'suspend' then
    if v_project.status not in ('scheduled', 'installing', 'remediation')
      or nullif(btrim(p_payload ->> 'reason'), '') is null then
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_PROJECT_STATE_INVALID'::text;
      return;
    end if;
    update app.installation_projects project
    set status_before_suspension = v_project.status,
        status = 'suspended', state_version = project.state_version + 1
    where project.sandbox_id = p_sandbox_id and project.id = p_project_id;
    v_event_key := 'project-suspended';
    v_summary := format('安装项目已挂起：%s', btrim(p_payload ->> 'reason'));
  elsif p_command_key = 'resume' then
    if v_project.status <> 'suspended'
      or v_project.status_before_suspension is null then
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_PROJECT_STATE_INVALID'::text;
      return;
    end if;
    update app.installation_projects project
    set status = v_project.status_before_suspension,
        status_before_suspension = null,
        state_version = project.state_version + 1
    where project.sandbox_id = p_sandbox_id and project.id = p_project_id;
    v_event_key := 'project-resumed';
    v_summary := format('安装项目已恢复至%s状态。', v_project.status_before_suspension);
  elsif p_command_key = 'cancel' then
    if v_project.status not in (
      'pending_schedule', 'scheduled', 'installing', 'remediation', 'suspended'
    ) or nullif(btrim(p_payload ->> 'reason'), '') is null then
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_PROJECT_STATE_INVALID'::text;
      return;
    end if;
    update app.installation_projects project
    set status = 'cancelled', state_version = project.state_version + 1,
        status_before_suspension = null
    where project.sandbox_id = p_sandbox_id and project.id = p_project_id;
    v_event_key := 'project-cancelled';
    v_summary := format('安装项目已取消：%s', btrim(p_payload ->> 'reason'));
  elsif p_command_key = 'record-disposition' then
    begin
      v_device_id := (p_payload ->> 'deviceId')::uuid;
    exception when invalid_text_representation then
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_TEST_INVALID'::text;
      return;
    end;
    select device.* into v_device
    from app.installation_devices device
    where device.sandbox_id = p_sandbox_id
      and device.id = v_device_id
      and device.project_id = p_project_id;
    if v_project.status <> 'cancelled' or not found
      or nullif(btrim(p_payload ->> 'disposition'), '') is null then
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_PROJECT_STATE_INVALID'::text;
      return;
    end if;
    begin
      insert into app.installation_device_dispositions (
        sandbox_id, project_id, device_id, note,
        recorded_by_identity_key, recorded_at
      ) values (
        p_sandbox_id, p_project_id, v_device_id,
        btrim(p_payload ->> 'disposition'), v_identity.identity_key, p_now
      );
    exception when unique_violation then
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_PROJECT_STATE_INVALID'::text;
      return;
    end;
    update app.installation_projects project
    set state_version = project.state_version + 1
    where project.sandbox_id = p_sandbox_id and project.id = p_project_id;
    v_event_key := 'device-disposition-recorded';
    v_summary := format('主管已记录设备 %s 的实物处置。', v_device.serial_number);
  else
    return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_PROJECT_STATE_INVALID'::text;
    return;
  end if;
  v_result := app.installation_project_json(p_sandbox_id, p_project_id);
  insert into app.installation_project_timeline_events (
    sandbox_id, project_id, event_key, summary, actor_key, visibility, occurred_at
  ) values (
    p_sandbox_id, p_project_id, v_event_key, v_summary,
    v_identity.identity_key, 'internal', p_now
  );
  insert into app.installation_project_audit_events (
    sandbox_id, project_id, identity_key, role_snapshot, action_key, outcome,
    before_snapshot, after_snapshot, correlation_number, idempotency_key, occurred_at
  ) values (
    p_sandbox_id, p_project_id, v_identity.identity_key, v_identity.role_key,
    p_command_key, 'allowed',
    jsonb_build_object('status', v_project.status, 'stateVersion', v_project.state_version),
    jsonb_build_object('status', v_result -> 'status', 'stateVersion', v_result -> 'stateVersion'),
    'IPA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
    p_idempotency_key, p_now
  );
  insert into app.installation_project_command_records (
    sandbox_id, idempotency_key, project_id, identity_key, command_key,
    payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, p_project_id, v_identity.identity_key,
    p_command_key, v_command_payload, v_result, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

create function app.seed_installation_delivery(p_sandbox_id uuid)
returns void
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  insert into app.survey_engineer_skills (sandbox_id, engineer_key, skill_key)
  select p_sandbox_id, engineer.engineer_key, 'installation'
  from app.survey_engineers engineer
  where engineer.sandbox_id = p_sandbox_id
    and engineer.engineer_key in ('chen-chuan', 'zhao-fan', 'sun-ning')
  on conflict on constraint survey_engineer_skills_pkey do nothing;
end
$$;

create function app.provision_demo_sandbox_v10(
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
  from app.provision_demo_sandbox_v9(
    p_sandbox_id, p_request_id, p_session_token_hash, p_mode
  );
  if not v_base.replayed then
    perform app.seed_installation_delivery(p_sandbox_id);
  end if;
  return query select
    v_base.sandbox_id, v_base.generation, v_base.created_at, v_base.expires_at,
    v_base.tour_entry, v_base.replayed, v_base.identity_key,
    v_base.display_name, v_base.role_key, v_base.scope_label,
    v_base.responsibility, v_base.default_screen, v_base.identity_revision,
    v_base.available_identities, v_base.seed_snapshot, v_base.journey_snapshot;
end
$$;

select app.seed_installation_delivery(sandbox.id)
from app.demo_sandboxes sandbox;

revoke all on app.installation_project_assignments from public;
revoke all on app.installation_project_command_records from public;
revoke all on app.installation_project_audit_events from public;
revoke all on app.installation_project_timeline_events from public;
revoke all on app.installation_devices from public;
revoke all on app.installation_test_versions from public;
revoke all on app.installation_project_test_versions from public;
revoke all on app.installation_device_dispositions from public;
revoke all on function app.reject_installation_test_version_mutation() from public;
revoke all on function app.installation_device_json(uuid, uuid) from public;
revoke all on function app.installation_project_test_version_json(uuid, uuid) from public;
revoke all on function app.installation_project_technical_complete(uuid, uuid) from public;
revoke all on function app.installation_project_json(uuid, uuid) from public;
revoke all on function app.installation_project_engineer_blocking_reasons(uuid, uuid, text, timestamptz, timestamptz) from public;
revoke all on function app.get_installation_project(uuid, text, uuid) from public;
revoke all on function app.list_installation_projects(uuid, text) from public;
revoke all on function app.get_installation_project_scheduling_options(uuid, text, uuid) from public;
revoke all on function app.execute_installation_project_command(uuid, text, integer, uuid, integer, uuid, text, jsonb, timestamptz) from public;
revoke all on function app.seed_installation_delivery(uuid) from public;
revoke all on function app.provision_demo_sandbox_v10(uuid, uuid, text, text) from public;

grant select, insert, update on app.installation_project_assignments to weilu_app;
grant update on app.installation_projects to weilu_app;
grant select, insert on app.installation_project_command_records to weilu_app;
grant select, insert on app.installation_project_audit_events to weilu_app;
grant select, insert on app.installation_project_timeline_events to weilu_app;
grant select, insert on app.installation_devices to weilu_app;
grant select, insert on app.installation_test_versions to weilu_app;
grant select, insert on app.installation_project_test_versions to weilu_app;
grant select, insert on app.installation_device_dispositions to weilu_app;
grant execute on function app.installation_device_json(uuid, uuid) to weilu_app;
grant execute on function app.installation_project_test_version_json(uuid, uuid) to weilu_app;
grant execute on function app.installation_project_technical_complete(uuid, uuid) to weilu_app;
grant execute on function app.installation_project_json(uuid, uuid) to weilu_app;
grant execute on function app.installation_project_engineer_blocking_reasons(uuid, uuid, text, timestamptz, timestamptz) to weilu_app;
grant execute on function app.get_installation_project(uuid, text, uuid) to weilu_app;
grant execute on function app.list_installation_projects(uuid, text) to weilu_app;
grant execute on function app.get_installation_project_scheduling_options(uuid, text, uuid) to weilu_app;
grant execute on function app.execute_installation_project_command(uuid, text, integer, uuid, integer, uuid, text, jsonb, timestamptz) to weilu_app;
grant execute on function app.seed_installation_delivery(uuid) to weilu_app;
grant execute on function app.provision_demo_sandbox_v10(uuid, uuid, text, text) to weilu_app;
