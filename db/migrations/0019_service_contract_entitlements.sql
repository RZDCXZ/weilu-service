create extension if not exists btree_gist;

create table app.service_contracts (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  id uuid not null,
  reference text not null,
  customer_key text not null,
  site_id uuid not null,
  version_number integer not null check (version_number > 0),
  renews_contract_id uuid,
  state_version integer not null default 1 check (state_version > 0),
  status text not null default 'pending_confirmation' check (
    status in ('pending_confirmation', 'active', 'expired', 'terminated')
  ),
  service_level text not null check (service_level = 'priority'),
  service_calendar_version text not null check (
    service_calendar_version = 'priority-v1'
  ),
  sla_policy_version text not null check (sla_policy_version = 'priority-sla-v1'),
  starts_at timestamptz not null,
  contractual_ends_at timestamptz not null,
  effective_ends_at timestamptz not null,
  proposed_by_identity_key text not null,
  proposed_at timestamptz not null,
  confirmed_by_identity_key text,
  confirmed_at timestamptz,
  primary key (sandbox_id, id),
  constraint service_contracts_reference_unique unique (sandbox_id, reference),
  constraint service_contracts_version_unique
    unique (sandbox_id, customer_key, site_id, version_number),
  constraint service_contracts_site_fk
    foreign key (sandbox_id, customer_key, site_id)
    references app.crm_customer_sites (sandbox_id, customer_key, id),
  constraint service_contracts_proposer_fk
    foreign key (sandbox_id, proposed_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint service_contracts_confirmer_fk
    foreign key (sandbox_id, confirmed_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint service_contracts_period check (
    contractual_ends_at > starts_at
    and effective_ends_at > starts_at
    and effective_ends_at <= contractual_ends_at
  ),
  constraint service_contracts_confirmation_shape check (
    (
      status = 'pending_confirmation'
      and confirmed_by_identity_key is null
      and confirmed_at is null
    )
    or (
      status <> 'pending_confirmation'
      and confirmed_by_identity_key is not null
      and confirmed_at is not null
    )
  )
);

alter table app.service_contracts
  add constraint service_contracts_renewal_fk
  foreign key (sandbox_id, renews_contract_id)
  references app.service_contracts (sandbox_id, id);

create unique index service_contracts_one_renewal_per_contract
  on app.service_contracts (sandbox_id, renews_contract_id)
  where renews_contract_id is not null;

create table app.service_contract_device_coverages (
  sandbox_id uuid not null,
  contract_id uuid not null,
  device_id uuid not null,
  starts_at timestamptz not null,
  effective_ends_at timestamptz not null,
  confirmed boolean not null default false,
  primary key (sandbox_id, contract_id, device_id),
  constraint service_contract_coverages_contract_fk
    foreign key (sandbox_id, contract_id)
    references app.service_contracts (sandbox_id, id) on delete cascade,
  constraint service_contract_coverages_device_fk
    foreign key (sandbox_id, device_id)
    references app.installation_devices (sandbox_id, id) on delete cascade,
  constraint service_contract_coverages_period check (
    effective_ends_at > starts_at
  ),
  constraint service_contract_coverages_no_confirmed_overlap
    exclude using gist (
      sandbox_id with =,
      device_id with =,
      tstzrange(starts_at, effective_ends_at, '[)') with &&
    ) where (confirmed)
);

create table app.service_contract_terminations (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  contract_id uuid not null,
  status text not null default 'pending' check (status in ('pending', 'approved')),
  effective_mode text not null default 'scheduled' check (
    effective_mode in ('upon_approval', 'scheduled')
  ),
  effective_at timestamptz,
  reason text not null check (nullif(btrim(reason), '') is not null),
  proposed_by_identity_key text not null,
  proposed_at timestamptz not null,
  approved_by_identity_key text,
  approved_at timestamptz,
  primary key (sandbox_id, id),
  constraint service_contract_terminations_contract_unique
    unique (sandbox_id, contract_id),
  constraint service_contract_terminations_contract_fk
    foreign key (sandbox_id, contract_id)
    references app.service_contracts (sandbox_id, id) on delete cascade,
  constraint service_contract_terminations_proposer_fk
    foreign key (sandbox_id, proposed_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint service_contract_terminations_approver_fk
    foreign key (sandbox_id, approved_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint service_contract_terminations_approval_shape check (
    (status = 'pending' and approved_by_identity_key is null and approved_at is null)
    or (status = 'approved' and approved_by_identity_key is not null and approved_at is not null)
  ),
  constraint service_contract_terminations_effective_shape check (
    (effective_mode = 'scheduled' and effective_at is not null)
    or (
      effective_mode = 'upon_approval'
      and (
        (status = 'pending' and effective_at is null)
        or (status = 'approved' and effective_at is not null)
      )
    )
  )
);

create table app.service_contract_timeline_events (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  contract_id uuid not null,
  event_key text not null,
  summary text not null,
  actor_key text,
  occurred_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_contract_timeline_contract_fk
    foreign key (sandbox_id, contract_id)
    references app.service_contracts (sandbox_id, id) on delete cascade
);

create table app.service_contract_audit_events (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  contract_id uuid not null,
  identity_key text,
  role_snapshot text not null,
  action_key text not null,
  outcome text not null check (outcome in ('allowed', 'denied')),
  reason_code text,
  before_snapshot jsonb,
  after_snapshot jsonb,
  correlation_number text not null,
  idempotency_key uuid,
  occurred_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_contract_audit_contract_fk
    foreign key (sandbox_id, contract_id)
    references app.service_contracts (sandbox_id, id) on delete cascade
);

create table app.service_contract_command_records (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  idempotency_key uuid not null,
  contract_id uuid not null,
  identity_key text not null,
  command_key text not null,
  payload_snapshot jsonb not null,
  result_snapshot jsonb not null,
  completed_at timestamptz not null,
  primary key (sandbox_id, idempotency_key),
  constraint service_contract_commands_contract_fk
    foreign key (sandbox_id, contract_id)
    references app.service_contracts (sandbox_id, id) on delete cascade
);

create table app.service_entitlement_snapshots (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  service_request_object_id uuid not null,
  device_id uuid not null,
  accepted_at timestamptz not null,
  contract_id uuid,
  contract_version_number integer,
  service_level text not null check (service_level in ('standard', 'priority')),
  service_calendar_version text not null check (
    service_calendar_version in ('standard-v1', 'priority-v1')
  ),
  sla_policy_version text not null check (
    sla_policy_version in ('standard-sla-v1', 'priority-sla-v1')
  ),
  device_warranty_starts_at timestamptz,
  device_warranty_ends_at timestamptz,
  installation_warranty_starts_at timestamptz,
  installation_warranty_ends_at timestamptz,
  created_at timestamptz not null default transaction_timestamp(),
  primary key (sandbox_id, id),
  constraint service_entitlement_snapshots_request_unique
    unique (sandbox_id, service_request_object_id),
  constraint service_entitlement_snapshots_request_fk
    foreign key (sandbox_id, service_request_object_id)
    references app.demo_authorization_objects (sandbox_id, id),
  constraint service_entitlement_snapshots_device_fk
    foreign key (sandbox_id, device_id)
    references app.installation_devices (sandbox_id, id),
  constraint service_entitlement_snapshots_contract_fk
    foreign key (sandbox_id, contract_id)
    references app.service_contracts (sandbox_id, id),
  constraint service_entitlement_snapshots_contract_shape check (
    (
      service_level = 'standard'
      and contract_id is null
      and contract_version_number is null
      and service_calendar_version = 'standard-v1'
      and sla_policy_version = 'standard-sla-v1'
    )
    or (
      service_level = 'priority'
      and contract_id is not null
      and contract_version_number is not null
      and service_calendar_version = 'priority-v1'
      and sla_policy_version = 'priority-sla-v1'
    )
  ),
  constraint service_entitlement_snapshots_device_warranty_shape check (
    (device_warranty_starts_at is null and device_warranty_ends_at is null)
    or device_warranty_ends_at > device_warranty_starts_at
  ),
  constraint service_entitlement_snapshots_installation_warranty_shape check (
    (installation_warranty_starts_at is null and installation_warranty_ends_at is null)
    or installation_warranty_ends_at > installation_warranty_starts_at
  )
);

alter table app.service_contracts enable row level security;
alter table app.service_contracts force row level security;
alter table app.service_contract_device_coverages enable row level security;
alter table app.service_contract_device_coverages force row level security;
alter table app.service_contract_timeline_events enable row level security;
alter table app.service_contract_timeline_events force row level security;
alter table app.service_contract_audit_events enable row level security;
alter table app.service_contract_audit_events force row level security;
alter table app.service_contract_command_records enable row level security;
alter table app.service_contract_command_records force row level security;
alter table app.service_contract_terminations enable row level security;
alter table app.service_contract_terminations force row level security;
alter table app.service_entitlement_snapshots enable row level security;
alter table app.service_entitlement_snapshots force row level security;

create policy service_contracts_current_sandbox on app.service_contracts
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy service_contract_coverages_current_sandbox on app.service_contract_device_coverages
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy service_contract_timeline_current_sandbox on app.service_contract_timeline_events
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy service_contract_audit_current_sandbox on app.service_contract_audit_events
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy service_contract_commands_current_sandbox on app.service_contract_command_records
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy service_contract_terminations_current_sandbox on app.service_contract_terminations
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy service_entitlement_snapshots_current_sandbox on app.service_entitlement_snapshots
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create function app.reject_service_entitlement_snapshot_mutation()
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
  raise exception using errcode = 'P0001',
    message = 'WEILU_SERVICE_ENTITLEMENT_SNAPSHOT_IMMUTABLE';
end
$$;

create trigger service_entitlement_snapshots_immutable_update
before update on app.service_entitlement_snapshots
for each row execute function app.reject_service_entitlement_snapshot_mutation();
create trigger service_entitlement_snapshots_immutable_delete
before delete on app.service_entitlement_snapshots
for each row execute function app.reject_service_entitlement_snapshot_mutation();

create function app.service_contract_json(
  p_sandbox_id uuid,
  p_contract_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'id', contract.id,
    'reference', contract.reference,
    'status', contract.status,
    'stateVersion', contract.state_version,
    'customer', jsonb_build_object(
      'key', customer.customer_key,
      'displayName', customer.display_name
    ),
    'site', jsonb_build_object(
      'id', site.id,
      'name', site.name,
      'address', coalesce(site.current_address, site.address)
    ),
    'versionNumber', contract.version_number,
    'renewsContractId', contract.renews_contract_id,
    'serviceLevel', contract.service_level,
    'serviceCalendar', jsonb_build_object(
      'version', contract.service_calendar_version,
      'schedule', '每日 08:00–22:00',
      'timezone', 'Asia/Shanghai'
    ),
    'slaPolicyVersion', contract.sla_policy_version,
    'startsAt', contract.starts_at,
    'endsAt', contract.contractual_ends_at,
    'effectiveEndsAt', contract.effective_ends_at,
    'proposedBy', jsonb_build_object(
      'identityKey', proposer.identity_key,
      'displayName', proposer.display_name,
      'role', proposer.role_key
    ),
    'proposedAt', contract.proposed_at,
    'confirmedBy', case when confirmer.identity_key is null then null else jsonb_build_object(
      'identityKey', confirmer.identity_key,
      'displayName', confirmer.display_name,
      'role', confirmer.role_key
    ) end,
    'confirmedAt', contract.confirmed_at,
    'termination', (
      select jsonb_build_object(
        'id', termination.id,
        'status', termination.status,
        'effectiveMode', termination.effective_mode,
        'effectiveAt', termination.effective_at,
        'reason', termination.reason,
        'proposedBy', jsonb_build_object(
          'identityKey', termination_proposer.identity_key,
          'displayName', termination_proposer.display_name,
          'role', termination_proposer.role_key
        ),
        'proposedAt', termination.proposed_at,
        'approvedBy', case when termination_approver.identity_key is null then null else jsonb_build_object(
          'identityKey', termination_approver.identity_key,
          'displayName', termination_approver.display_name,
          'role', termination_approver.role_key
        ) end,
        'approvedAt', termination.approved_at
      )
      from app.service_contract_terminations termination
      join app.sandbox_role_presets termination_proposer
        on termination_proposer.sandbox_id = termination.sandbox_id
       and termination_proposer.identity_key = termination.proposed_by_identity_key
      left join app.sandbox_role_presets termination_approver
        on termination_approver.sandbox_id = termination.sandbox_id
       and termination_approver.identity_key = termination.approved_by_identity_key
      where termination.sandbox_id = contract.sandbox_id
        and termination.contract_id = contract.id
    ),
    'devices', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', device.id,
          'productModel', device.product_model,
          'serialNumber', device.serial_number,
          'location', device.location,
          'status', device.status,
          'deviceWarranty', case when device_warranty.id is null then null else jsonb_build_object(
            'startsAt', device_warranty.starts_at,
            'endsAt', device_warranty.ends_at
          ) end,
          'installationWarranty', case when installation_warranty.id is null then null else jsonb_build_object(
            'startsAt', installation_warranty.starts_at,
            'endsAt', installation_warranty.ends_at
          ) end
        ) order by device.registered_at, device.id
      )
      from app.service_contract_device_coverages coverage
      join app.installation_devices device
        on device.sandbox_id = coverage.sandbox_id
       and device.id = coverage.device_id
      left join app.installation_device_warranties device_warranty
        on device_warranty.sandbox_id = device.sandbox_id
       and device_warranty.device_id = device.id
      left join app.installation_warranties installation_warranty
        on installation_warranty.sandbox_id = device.sandbox_id
       and installation_warranty.project_id = device.project_id
      where coverage.sandbox_id = contract.sandbox_id
        and coverage.contract_id = contract.id
    ), '[]'::jsonb)
  )
  from app.service_contracts contract
  join app.demo_customers customer
    on customer.sandbox_id = contract.sandbox_id
   and customer.customer_key = contract.customer_key
  join app.crm_customer_sites site
    on site.sandbox_id = contract.sandbox_id
   and site.customer_key = contract.customer_key
   and site.id = contract.site_id
  join app.sandbox_role_presets proposer
    on proposer.sandbox_id = contract.sandbox_id
   and proposer.identity_key = contract.proposed_by_identity_key
  left join app.sandbox_role_presets confirmer
    on confirmer.sandbox_id = contract.sandbox_id
   and confirmer.identity_key = contract.confirmed_by_identity_key
  where contract.sandbox_id = p_sandbox_id and contract.id = p_contract_id
$$;

create function app.create_service_contract_proposal(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_customer_key text,
  p_site_id uuid,
  p_device_ids uuid[],
  p_service_level text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_renews_contract_id uuid,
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
  v_existing app.service_contract_command_records%rowtype;
  v_contract_id uuid := gen_random_uuid();
  v_version integer;
  v_payload jsonb;
  v_result jsonb;
  v_reference text;
  v_renewed_contract app.service_contracts%rowtype;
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

  v_payload := jsonb_build_object(
    'customerKey', p_customer_key,
    'siteId', p_site_id,
    'deviceIds', to_jsonb(p_device_ids),
    'serviceLevel', p_service_level,
    'startsAt', p_starts_at,
    'endsAt', p_ends_at,
    'renewsContractId', p_renews_contract_id
  );
  select command.* into v_existing
  from app.service_contract_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.command_key <> 'create-proposal'
      or v_existing.identity_key <> v_identity.identity_key
      or v_existing.payload_snapshot <> v_payload then
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_CONTRACT_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true,
      v_existing.completed_at, null::text;
    return;
  end if;

  if v_identity.identity_key <> 'sales' then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_CONTRACT_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  if p_service_level <> 'priority'
    or p_ends_at <= p_starts_at
    or cardinality(p_device_ids) < 1
    or cardinality(p_device_ids) <> (
      select count(distinct device_id) from unnest(p_device_ids) as device_id
    ) then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_CONTRACT_SCOPE_INVALID'::text;
    return;
  end if;
  if not exists (
    select 1 from app.crm_customer_sites site
    where site.sandbox_id = p_sandbox_id
      and site.customer_key = p_customer_key
      and site.id = p_site_id
  ) or (
    select count(*)
    from app.installation_devices device
    join app.installation_projects project
      on project.sandbox_id = device.sandbox_id
     and project.id = device.project_id
    where device.sandbox_id = p_sandbox_id
      and device.id = any(p_device_ids)
      and device.customer_key = p_customer_key
      and device.site_id = p_site_id
      and device.status = 'active'
      and project.status = 'completed'
      and exists (
        select 1
        from app.installation_acceptance_decisions decision
        where decision.sandbox_id = project.sandbox_id
          and decision.project_id = project.id
          and decision.decision = 'accepted'
      )
  ) <> cardinality(p_device_ids) then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_CONTRACT_SCOPE_INVALID'::text;
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_sandbox_id::text, 0));
  if p_renews_contract_id is not null then
    select contract.* into v_renewed_contract
    from app.service_contracts contract
    where contract.sandbox_id = p_sandbox_id
      and contract.id = p_renews_contract_id
    for share;
    if not found
      or v_renewed_contract.customer_key <> p_customer_key
      or v_renewed_contract.site_id <> p_site_id
      or v_renewed_contract.status = 'pending_confirmation'
      or p_starts_at < v_renewed_contract.effective_ends_at
      or exists (
        select 1 from app.service_contracts renewal
        where renewal.sandbox_id = p_sandbox_id
          and renewal.renews_contract_id = p_renews_contract_id
      )
      or cardinality(p_device_ids) <> (
        select count(*)
        from app.service_contract_device_coverages coverage
        where coverage.sandbox_id = p_sandbox_id
          and coverage.contract_id = p_renews_contract_id
      )
      or exists (
        select 1
        from app.service_contract_device_coverages coverage
        where coverage.sandbox_id = p_sandbox_id
          and coverage.contract_id = p_renews_contract_id
          and coverage.device_id <> all(p_device_ids)
      ) then
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_CONTRACT_RENEWAL_INVALID'::text;
      return;
    end if;
  end if;

  select coalesce(max(contract.version_number), 0) + 1 into v_version
  from app.service_contracts contract
  where contract.sandbox_id = p_sandbox_id
    and contract.customer_key = p_customer_key
    and contract.site_id = p_site_id;
  v_reference := 'SC-' || to_char(p_now at time zone 'Asia/Shanghai', 'YYYYMMDD')
    || '-' || lpad((
      select (count(*) + 1)::text from app.service_contracts contract
      where contract.sandbox_id = p_sandbox_id
    ), 3, '0');
  insert into app.service_contracts (
    sandbox_id, id, reference, customer_key, site_id, version_number,
    renews_contract_id, service_level, service_calendar_version,
    sla_policy_version, starts_at, contractual_ends_at, effective_ends_at,
    proposed_by_identity_key, proposed_at
  ) values (
    p_sandbox_id, v_contract_id, v_reference, p_customer_key, p_site_id,
    v_version, p_renews_contract_id, 'priority', 'priority-v1',
    'priority-sla-v1', p_starts_at, p_ends_at, p_ends_at,
    v_identity.identity_key, p_now
  );
  insert into app.service_contract_device_coverages (
    sandbox_id, contract_id, device_id, starts_at, effective_ends_at
  )
  select p_sandbox_id, v_contract_id, device_id, p_starts_at, p_ends_at
  from unnest(p_device_ids) as device_id;

  v_result := app.service_contract_json(p_sandbox_id, v_contract_id);
  insert into app.service_contract_timeline_events (
    sandbox_id, contract_id, event_key, summary, actor_key, occurred_at
  ) values (
    p_sandbox_id, v_contract_id, 'service-contract-proposed',
    format('销售提出服务合同 V%s，等待客户管理员确认。', v_version),
    v_identity.identity_key, p_now
  );
  insert into app.service_contract_audit_events (
    sandbox_id, contract_id, identity_key, role_snapshot, action_key, outcome,
    after_snapshot, correlation_number, idempotency_key, occurred_at
  ) values (
    p_sandbox_id, v_contract_id, v_identity.identity_key, v_identity.role_key,
    'create-proposal', 'allowed', v_result,
    'SCA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
    p_idempotency_key, p_now
  );
  insert into app.service_contract_command_records (
    sandbox_id, idempotency_key, contract_id, identity_key, command_key,
    payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_contract_id, v_identity.identity_key,
    'create-proposal', v_payload, v_result, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

create function app.execute_service_contract_command(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_contract_id uuid,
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
  v_contract app.service_contracts%rowtype;
  v_existing app.service_contract_command_records%rowtype;
  v_command_payload jsonb;
  v_result jsonb;
  v_customer_admin boolean;
  v_termination app.service_contract_terminations%rowtype;
  v_effective_mode text;
  v_effective_at timestamptz;
  v_reason text;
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

  select contract.* into v_contract
  from app.service_contracts contract
  where contract.sandbox_id = p_sandbox_id and contract.id = p_contract_id
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_CONTRACT_NOT_FOUND'::text;
    return;
  end if;

  v_command_payload := jsonb_build_object(
    'contractId', p_contract_id,
    'expectedVersion', p_expected_version,
    'commandKey', p_command_key,
    'payload', p_payload
  );
  select command.* into v_existing
  from app.service_contract_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.contract_id <> p_contract_id
      or v_existing.identity_key <> v_identity.identity_key
      or v_existing.command_key <> p_command_key
      or v_existing.payload_snapshot <> v_command_payload then
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_CONTRACT_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true,
      v_existing.completed_at, null::text;
    return;
  end if;

  if p_command_key = 'propose-termination' then
    if v_identity.identity_key <> 'sales' then
      insert into app.service_contract_audit_events (
        sandbox_id, contract_id, identity_key, role_snapshot, action_key,
        outcome, reason_code, before_snapshot, correlation_number,
        idempotency_key, occurred_at
      ) values (
        p_sandbox_id, p_contract_id, v_identity.identity_key,
        v_identity.role_key, p_command_key, 'denied', 'sales_required',
        app.service_contract_json(p_sandbox_id, p_contract_id),
        'SCA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
        p_idempotency_key, p_now
      );
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_CONTRACT_ACCESS_FORBIDDEN'::text;
      return;
    end if;
    if v_contract.state_version <> p_expected_version then
      raise exception using errcode = 'P0001', message = 'WEILU_OBJECT_VERSION_MISMATCH';
    end if;
    v_effective_mode := coalesce(p_payload ->> 'effectiveMode', 'scheduled');
    if v_effective_mode = 'upon_approval' then
      v_effective_at := null;
    elsif v_effective_mode = 'scheduled' then
      v_effective_at := (p_payload ->> 'effectiveAt')::timestamptz;
    else
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_CONTRACT_TERMINATION_INVALID'::text;
      return;
    end if;
    v_reason := nullif(btrim(p_payload ->> 'reason'), '');
    if v_effective_mode = 'scheduled' and v_effective_at < p_now then
      insert into app.service_contract_audit_events (
        sandbox_id, contract_id, identity_key, role_snapshot, action_key,
        outcome, reason_code, before_snapshot, correlation_number,
        idempotency_key, occurred_at
      ) values (
        p_sandbox_id, p_contract_id, v_identity.identity_key,
        v_identity.role_key, p_command_key, 'denied', 'termination_backdated',
        app.service_contract_json(p_sandbox_id, p_contract_id),
        'SCA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
        p_idempotency_key, p_now
      );
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_CONTRACT_TERMINATION_BACKDATED'::text;
      return;
    end if;
    if v_contract.status <> 'active'
      or v_reason is null
      or (
        v_effective_mode = 'scheduled'
        and (
          v_effective_at <= v_contract.starts_at
          or v_effective_at >= v_contract.effective_ends_at
        )
      )
      or (
        v_effective_mode = 'upon_approval'
        and (
          p_now <= v_contract.starts_at
          or p_now >= v_contract.effective_ends_at
        )
      )
      or exists (
        select 1 from app.service_contract_terminations termination
        where termination.sandbox_id = p_sandbox_id
          and termination.contract_id = p_contract_id
      ) then
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_CONTRACT_TERMINATION_INVALID'::text;
      return;
    end if;
    insert into app.service_contract_terminations (
      sandbox_id, contract_id, effective_mode, effective_at, reason,
      proposed_by_identity_key, proposed_at
    ) values (
      p_sandbox_id, p_contract_id, v_effective_mode, v_effective_at, v_reason,
      v_identity.identity_key, p_now
    );
    update app.service_contracts contract
    set state_version = contract.state_version + 1
    where contract.sandbox_id = p_sandbox_id and contract.id = p_contract_id;
    v_result := app.service_contract_json(p_sandbox_id, p_contract_id);
    insert into app.service_contract_timeline_events (
      sandbox_id, contract_id, event_key, summary, actor_key, occurred_at
    ) values (
      p_sandbox_id, p_contract_id, 'service-contract-termination-proposed',
      case
        when v_effective_mode = 'upon_approval'
          then '销售提出在主管批准时立即终止服务合同。'
        else format('销售提出于 %s 提前终止服务合同，等待主管批准。', v_effective_at)
      end,
      v_identity.identity_key, p_now
    );
    insert into app.service_contract_audit_events (
      sandbox_id, contract_id, identity_key, role_snapshot, action_key,
      outcome, before_snapshot, after_snapshot, correlation_number,
      idempotency_key, occurred_at
    ) values (
      p_sandbox_id, p_contract_id, v_identity.identity_key, v_identity.role_key,
      p_command_key, 'allowed',
      jsonb_build_object('status', v_contract.status, 'stateVersion', v_contract.state_version),
      v_result,
      'SCA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
      p_idempotency_key, p_now
    );
    insert into app.service_contract_command_records (
      sandbox_id, idempotency_key, contract_id, identity_key, command_key,
      payload_snapshot, result_snapshot, completed_at
    ) values (
      p_sandbox_id, p_idempotency_key, p_contract_id, v_identity.identity_key,
      p_command_key, v_command_payload, v_result, p_now
    );
    return query select v_result, false, p_now, null::text;
    return;
  end if;

  if p_command_key = 'approve-termination' then
    if v_identity.identity_key <> 'supervisor' then
      insert into app.service_contract_audit_events (
        sandbox_id, contract_id, identity_key, role_snapshot, action_key,
        outcome, reason_code, before_snapshot, correlation_number,
        idempotency_key, occurred_at
      ) values (
        p_sandbox_id, p_contract_id, v_identity.identity_key,
        v_identity.role_key, p_command_key, 'denied', 'supervisor_required',
        app.service_contract_json(p_sandbox_id, p_contract_id),
        'SCA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
        p_idempotency_key, p_now
      );
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_CONTRACT_ACCESS_FORBIDDEN'::text;
      return;
    end if;
    if v_contract.state_version <> p_expected_version then
      raise exception using errcode = 'P0001', message = 'WEILU_OBJECT_VERSION_MISMATCH';
    end if;
    select termination.* into v_termination
    from app.service_contract_terminations termination
    where termination.sandbox_id = p_sandbox_id
      and termination.contract_id = p_contract_id
    for update;
    if not found or v_termination.status <> 'pending'
      or v_contract.status <> 'active' then
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_CONTRACT_TERMINATION_INVALID'::text;
      return;
    end if;
    if v_termination.effective_mode = 'upon_approval' then
      v_effective_at := p_now;
      if v_effective_at <= v_contract.starts_at
        or v_effective_at >= v_contract.effective_ends_at then
        return query select null::jsonb, false, p_now,
          'WEILU_SERVICE_CONTRACT_TERMINATION_INVALID'::text;
        return;
      end if;
    else
      -- A supervisor may decide after the requested scheduled instant, but the
      -- resulting termination must never rewrite the elapsed interval. In that
      -- case approval takes effect now, while the requested instant remains in
      -- the audit before-snapshot and command payload.
      v_effective_at := greatest(v_termination.effective_at, p_now);
      if v_effective_at >= v_contract.effective_ends_at then
        return query select null::jsonb, false, p_now,
          'WEILU_SERVICE_CONTRACT_TERMINATION_INVALID'::text;
        return;
      end if;
    end if;
    update app.service_contract_terminations termination
    set status = 'approved',
        effective_at = v_effective_at,
        approved_by_identity_key = v_identity.identity_key,
        approved_at = p_now
    where termination.sandbox_id = p_sandbox_id
      and termination.contract_id = p_contract_id;
    update app.service_contracts contract
    set state_version = contract.state_version + 1,
        effective_ends_at = v_effective_at
    where contract.sandbox_id = p_sandbox_id and contract.id = p_contract_id;
    update app.service_contract_device_coverages coverage
    set effective_ends_at = v_effective_at
    where coverage.sandbox_id = p_sandbox_id
      and coverage.contract_id = p_contract_id;
    v_result := app.service_contract_json(p_sandbox_id, p_contract_id);
    insert into app.service_contract_timeline_events (
      sandbox_id, contract_id, event_key, summary, actor_key, occurred_at
    ) values (
      p_sandbox_id, p_contract_id, 'service-contract-termination-approved',
      format('主管批准提前终止；增强权益将于 %s 结束，原合同期限仍保留。', v_effective_at),
      v_identity.identity_key, p_now
    );
    insert into app.service_contract_audit_events (
      sandbox_id, contract_id, identity_key, role_snapshot, action_key,
      outcome, before_snapshot, after_snapshot, correlation_number,
      idempotency_key, occurred_at
    ) values (
      p_sandbox_id, p_contract_id, v_identity.identity_key, v_identity.role_key,
      p_command_key, 'allowed',
      jsonb_build_object('status', v_contract.status, 'stateVersion', v_contract.state_version),
      v_result,
      'SCA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
      p_idempotency_key, p_now
    );
    insert into app.service_contract_command_records (
      sandbox_id, idempotency_key, contract_id, identity_key, command_key,
      payload_snapshot, result_snapshot, completed_at
    ) values (
      p_sandbox_id, p_idempotency_key, p_contract_id, v_identity.identity_key,
      p_command_key, v_command_payload, v_result, p_now
    );
    return query select v_result, false, p_now, null::text;
    return;
  end if;

  if p_command_key <> 'confirm' then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_CONTRACT_STATE_INVALID'::text;
    return;
  end if;
  select exists (
    select 1
    from app.customer_portal_memberships membership
    join app.customer_portal_users portal_user
      on portal_user.sandbox_id = membership.sandbox_id
     and portal_user.id = membership.portal_user_id
    where membership.sandbox_id = p_sandbox_id
      and membership.customer_key = v_contract.customer_key
      and membership.membership_role = 'customer_admin'
      and membership.status = 'active'
      and portal_user.identity_key = v_identity.identity_key
  ) into v_customer_admin;
  if not v_customer_admin then
    insert into app.service_contract_audit_events (
      sandbox_id, contract_id, identity_key, role_snapshot, action_key,
      outcome, reason_code, before_snapshot, correlation_number,
      idempotency_key, occurred_at
    ) values (
      p_sandbox_id, p_contract_id, v_identity.identity_key,
      v_identity.role_key, 'confirm', 'denied', 'customer_admin_required',
      app.service_contract_json(p_sandbox_id, p_contract_id),
      'SCA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
      p_idempotency_key, p_now
    );
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_CONTRACT_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  if v_contract.state_version <> p_expected_version then
    raise exception using errcode = 'P0001', message = 'WEILU_OBJECT_VERSION_MISMATCH';
  end if;
  if v_contract.status <> 'pending_confirmation' then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_CONTRACT_STATE_INVALID'::text;
    return;
  end if;

  begin
    update app.service_contracts contract
    set status = 'active',
        state_version = contract.state_version + 1,
        confirmed_by_identity_key = v_identity.identity_key,
        confirmed_at = p_now
    where contract.sandbox_id = p_sandbox_id and contract.id = p_contract_id;
    update app.service_contract_device_coverages coverage
    set confirmed = true
    where coverage.sandbox_id = p_sandbox_id
      and coverage.contract_id = p_contract_id;
  exception when exclusion_violation then
    insert into app.service_contract_audit_events (
      sandbox_id, contract_id, identity_key, role_snapshot, action_key,
      outcome, reason_code, before_snapshot, correlation_number,
      idempotency_key, occurred_at
    ) values (
      p_sandbox_id, p_contract_id, v_identity.identity_key,
      v_identity.role_key, 'confirm', 'denied', 'coverage_overlap',
      app.service_contract_json(p_sandbox_id, p_contract_id),
      'SCA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
      p_idempotency_key, p_now
    );
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_CONTRACT_OVERLAP'::text;
    return;
  end;

  v_result := app.service_contract_json(p_sandbox_id, p_contract_id);
  insert into app.service_contract_timeline_events (
    sandbox_id, contract_id, event_key, summary, actor_key, occurred_at
  ) values (
    p_sandbox_id, p_contract_id, 'service-contract-confirmed',
    '客户管理员确认服务合同；服务等级、服务日历与 SLA 按约定期限生效，维修费用责任仍由质保决定。',
    v_identity.identity_key, p_now
  );
  insert into app.service_contract_audit_events (
    sandbox_id, contract_id, identity_key, role_snapshot, action_key, outcome,
    before_snapshot, after_snapshot, correlation_number, idempotency_key,
    occurred_at
  ) values (
    p_sandbox_id, p_contract_id, v_identity.identity_key, v_identity.role_key,
    'confirm', 'allowed',
    jsonb_build_object('status', v_contract.status, 'stateVersion', v_contract.state_version),
    v_result,
    'SCA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
    p_idempotency_key, p_now
  );
  insert into app.service_contract_command_records (
    sandbox_id, idempotency_key, contract_id, identity_key, command_key,
    payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, p_contract_id, v_identity.identity_key,
    p_command_key, v_command_payload, v_result, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

create function app.list_service_contracts(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_as_of timestamptz
)
returns table (payload jsonb)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity_key text;
  v_customer_scope boolean;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  v_identity_key := app.installation_contract_session_identity(
    p_sandbox_id,
    p_session_token_hash
  );
  if v_identity_key not in (
    'sales', 'supervisor', 'customer_admin', 'customer_operator'
  ) then
    raise exception using errcode = 'P0001',
      message = 'WEILU_SERVICE_CONTRACT_ACCESS_FORBIDDEN';
  end if;
  v_customer_scope := v_identity_key in ('customer_admin', 'customer_operator');

  return query select jsonb_build_object(
    'asOf', p_as_of,
    'identity', jsonb_build_object(
      'identityKey', identity.identity_key,
      'displayName', identity.display_name,
      'role', identity.role_key,
      'readOnly', identity.identity_key = 'customer_operator'
    ),
    'contracts', coalesce((
      select jsonb_agg(
        app.service_contract_json(contract.sandbox_id, contract.id)
        order by contract.proposed_at desc, contract.version_number desc, contract.id
      )
      from app.service_contracts contract
      where contract.sandbox_id = p_sandbox_id
        and (
          not v_customer_scope
          or exists (
            select 1
            from app.customer_portal_memberships membership
            join app.customer_portal_users portal_user
              on portal_user.sandbox_id = membership.sandbox_id
             and portal_user.id = membership.portal_user_id
            where membership.sandbox_id = contract.sandbox_id
              and membership.customer_key = contract.customer_key
              and membership.status = 'active'
              and portal_user.identity_key = v_identity_key
          )
        )
    ), '[]'::jsonb),
    'proposalOptions', case when v_identity_key = 'sales' then coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'deviceId', device.id,
          'customer', jsonb_build_object(
            'key', customer.customer_key,
            'displayName', customer.display_name
          ),
          'site', jsonb_build_object(
            'id', site.id,
            'name', site.name,
            'address', coalesce(site.current_address, site.address)
          ),
          'productModel', device.product_model,
          'serialNumber', device.serial_number,
          'location', device.location,
          'status', device.status,
          'installationAcceptedAt', device.owned_at
        ) order by device.registered_at, device.id
      )
      from app.installation_devices device
      join app.installation_projects project
        on project.sandbox_id = device.sandbox_id
       and project.id = device.project_id
      join app.demo_customers customer
        on customer.sandbox_id = device.sandbox_id
       and customer.customer_key = device.customer_key
      join app.crm_customer_sites site
        on site.sandbox_id = device.sandbox_id
       and site.customer_key = device.customer_key
       and site.id = device.site_id
      where device.sandbox_id = p_sandbox_id
        and device.status = 'active'
        and project.status = 'completed'
        and exists (
          select 1
          from app.installation_acceptance_decisions decision
          where decision.sandbox_id = project.sandbox_id
            and decision.project_id = project.id
            and decision.decision = 'accepted'
        )
    ), '[]'::jsonb) else '[]'::jsonb end,
    'currentEntitlements', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'deviceId', device.id,
          'serviceLevel', case when active_contract.id is null then 'standard' else 'priority' end,
          'serviceCalendar', case when active_contract.id is null
            then jsonb_build_object(
              'version', 'standard-v1',
              'schedule', '周一至周六 09:00–18:00',
              'timezone', 'Asia/Shanghai'
            )
            else jsonb_build_object(
              'version', active_contract.service_calendar_version,
              'schedule', '每日 08:00–22:00',
              'timezone', 'Asia/Shanghai'
            ) end,
          'contractId', active_contract.id,
          'contractVersionNumber', active_contract.version_number,
          'deviceWarranty', case when device_warranty.id is null then null else jsonb_build_object(
            'startsAt', device_warranty.starts_at,
            'endsAt', device_warranty.ends_at
          ) end,
          'installationWarranty', case when installation_warranty.id is null then null else jsonb_build_object(
            'startsAt', installation_warranty.starts_at,
            'endsAt', installation_warranty.ends_at
          ) end,
          'warrantyDeterminesRepairCost', true
        ) order by device.registered_at, device.id
      )
      from app.installation_devices device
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
          and contract.status = 'active'
          and coverage.starts_at <= p_as_of
          and coverage.effective_ends_at > p_as_of
        order by contract.confirmed_at desc
        limit 1
      ) active_contract on true
      where device.sandbox_id = p_sandbox_id
        and device.status <> 'pending_acceptance'
        and (
          not v_customer_scope
          or exists (
            select 1
            from app.customer_portal_memberships membership
            join app.customer_portal_users portal_user
              on portal_user.sandbox_id = membership.sandbox_id
             and portal_user.id = membership.portal_user_id
            where membership.sandbox_id = device.sandbox_id
              and membership.customer_key = device.customer_key
              and membership.status = 'active'
              and portal_user.identity_key = v_identity_key
          )
        )
    ), '[]'::jsonb)
  )
  from app.sandbox_role_presets identity
  where identity.sandbox_id = p_sandbox_id
    and identity.identity_key = v_identity_key;
end
$$;

create function app.service_entitlement_snapshot_json(
  p_sandbox_id uuid,
  p_snapshot_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'id', snapshot.id,
    'serviceRequestObjectId', snapshot.service_request_object_id,
    'deviceId', snapshot.device_id,
    'acceptedAt', snapshot.accepted_at,
    'serviceLevel', snapshot.service_level,
    'contractId', snapshot.contract_id,
    'contractVersionNumber', snapshot.contract_version_number,
    'serviceCalendarVersion', snapshot.service_calendar_version,
    'slaPolicyVersion', snapshot.sla_policy_version,
    'deviceWarranty', case
      when snapshot.device_warranty_starts_at is null then null
      else jsonb_build_object(
        'startsAt', snapshot.device_warranty_starts_at,
        'endsAt', snapshot.device_warranty_ends_at
      )
    end,
    'installationWarranty', case
      when snapshot.installation_warranty_starts_at is null then null
      else jsonb_build_object(
        'startsAt', snapshot.installation_warranty_starts_at,
        'endsAt', snapshot.installation_warranty_ends_at
      )
    end,
    'warrantyDeterminesRepairCost', true,
    'immutable', true,
    'createdAt', snapshot.created_at
  )
  from app.service_entitlement_snapshots snapshot
  where snapshot.sandbox_id = p_sandbox_id
    and snapshot.id = p_snapshot_id
$$;

create function app.freeze_service_entitlement_snapshot(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_service_request_object_id uuid,
  p_device_id uuid,
  p_accepted_at timestamptz
)
returns table (payload jsonb)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity_key text;
  v_request_customer_key text;
  v_device_customer_key text;
  v_device_project_id uuid;
  v_contract app.service_contracts%rowtype;
  v_snapshot_id uuid;
  v_existing app.service_entitlement_snapshots%rowtype;
  v_device_warranty app.installation_device_warranties%rowtype;
  v_installation_warranty app.installation_warranties%rowtype;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  v_identity_key := app.installation_contract_session_identity(
    p_sandbox_id,
    p_session_token_hash
  );

  select object.customer_key into v_request_customer_key
  from app.demo_authorization_objects object
  where object.sandbox_id = p_sandbox_id
    and object.id = p_service_request_object_id
    and object.object_type = 'service_request';
  if not found then
    raise exception using errcode = 'P0001',
      message = 'WEILU_SERVICE_REQUEST_SCOPE_INVALID';
  end if;

  select device.customer_key, device.project_id
  into v_device_customer_key, v_device_project_id
  from app.installation_devices device
  join app.installation_projects project
    on project.sandbox_id = device.sandbox_id
   and project.id = device.project_id
  where device.sandbox_id = p_sandbox_id
    and device.id = p_device_id
    and device.status <> 'pending_acceptance'
    and project.status = 'completed';
  if not found or v_device_customer_key <> v_request_customer_key then
    raise exception using errcode = 'P0001',
      message = 'WEILU_SERVICE_REQUEST_SCOPE_INVALID';
  end if;

  if v_identity_key in ('customer_admin', 'customer_operator') and not exists (
    select 1
    from app.customer_portal_memberships membership
    join app.customer_portal_users portal_user
      on portal_user.sandbox_id = membership.sandbox_id
     and portal_user.id = membership.portal_user_id
    where membership.sandbox_id = p_sandbox_id
      and membership.customer_key = v_request_customer_key
      and membership.status = 'active'
      and portal_user.identity_key = v_identity_key
  ) then
    raise exception using errcode = 'P0001',
      message = 'WEILU_SERVICE_REQUEST_SCOPE_INVALID';
  end if;

  select snapshot.* into v_existing
  from app.service_entitlement_snapshots snapshot
  where snapshot.sandbox_id = p_sandbox_id
    and snapshot.service_request_object_id = p_service_request_object_id;
  if found then
    if v_existing.device_id <> p_device_id
      or v_existing.accepted_at <> p_accepted_at then
      raise exception using errcode = 'P0001',
        message = 'WEILU_SERVICE_ENTITLEMENT_SNAPSHOT_IMMUTABLE';
    end if;
    return query select app.service_entitlement_snapshot_json(
      p_sandbox_id,
      v_existing.id
    );
    return;
  end if;

  select contract.* into v_contract
  from app.service_contract_device_coverages coverage
  join app.service_contracts contract
    on contract.sandbox_id = coverage.sandbox_id
   and contract.id = coverage.contract_id
  where coverage.sandbox_id = p_sandbox_id
    and coverage.device_id = p_device_id
    and coverage.confirmed
    and contract.status <> 'pending_confirmation'
    and coverage.starts_at <= p_accepted_at
    and coverage.effective_ends_at > p_accepted_at
  order by contract.confirmed_at desc, contract.id
  limit 1;

  select warranty.* into v_device_warranty
  from app.installation_device_warranties warranty
  where warranty.sandbox_id = p_sandbox_id
    and warranty.device_id = p_device_id;
  select warranty.* into v_installation_warranty
  from app.installation_warranties warranty
  where warranty.sandbox_id = p_sandbox_id
    and warranty.project_id = v_device_project_id;

  v_snapshot_id := gen_random_uuid();
  insert into app.service_entitlement_snapshots (
    sandbox_id, id, service_request_object_id, device_id, accepted_at,
    contract_id, contract_version_number, service_level,
    service_calendar_version, sla_policy_version,
    device_warranty_starts_at, device_warranty_ends_at,
    installation_warranty_starts_at, installation_warranty_ends_at
  ) values (
    p_sandbox_id, v_snapshot_id, p_service_request_object_id, p_device_id,
    p_accepted_at, v_contract.id, v_contract.version_number,
    case when v_contract.id is null then 'standard' else 'priority' end,
    case when v_contract.id is null then 'standard-v1'
      else v_contract.service_calendar_version end,
    case when v_contract.id is null then 'standard-sla-v1'
      else v_contract.sla_policy_version end,
    v_device_warranty.starts_at, v_device_warranty.ends_at,
    v_installation_warranty.starts_at, v_installation_warranty.ends_at
  );

  return query select app.service_entitlement_snapshot_json(
    p_sandbox_id,
    v_snapshot_id
  );
end
$$;

create function app.advance_due_service_contracts(p_as_of timestamptz)
returns integer
language plpgsql
security definer
set search_path = app, pg_temp
set row_security = off
as $$
declare
  v_contract app.service_contracts%rowtype;
  v_expired integer := 0;
  v_as_of timestamptz := least(p_as_of, clock_timestamp());
begin
  for v_contract in
    update app.service_contracts contract
    set status = case when exists (
          select 1
          from app.service_contract_terminations termination
          where termination.sandbox_id = contract.sandbox_id
            and termination.contract_id = contract.id
            and termination.status = 'approved'
            and termination.effective_at <= v_as_of
        ) then 'terminated' else 'expired' end,
        state_version = contract.state_version + 1
    where contract.status = 'active'
      and contract.effective_ends_at <= v_as_of
    returning contract.*
  loop
    insert into app.service_contract_timeline_events (
      sandbox_id, contract_id, event_key, summary, actor_key, occurred_at
    ) values (
      v_contract.sandbox_id, v_contract.id,
      case when v_contract.status = 'terminated'
        then 'service-contract-terminated'
        else 'service-contract-expired' end,
      case when v_contract.status = 'terminated'
        then '服务合同已按批准的提前终止时点结束；覆盖设备回到标准服务，历史合同保留。'
        else '服务合同已到期；覆盖设备回到标准服务，不自动续约。' end,
      null, v_as_of
    );
    insert into app.service_contract_audit_events (
      sandbox_id, contract_id, identity_key, role_snapshot, action_key,
      outcome, after_snapshot, correlation_number, occurred_at
    ) values (
      v_contract.sandbox_id, v_contract.id, null, '系统规则',
      case when v_contract.status = 'terminated' then 'terminate' else 'expire' end,
      'allowed',
      jsonb_build_object(
        'status', v_contract.status,
        'stateVersion', v_contract.state_version,
        'fallbackServiceLevel', 'standard',
        'autoRenewed', false
      ),
      'SCA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
      v_as_of
    );
    v_expired := v_expired + 1;
  end loop;
  return v_expired;
end
$$;

create function app.seed_service_contract_entitlements(p_sandbox_id uuid)
returns void
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_anchor_at timestamptz;
  v_site_id uuid;
  v_installation_contract_id uuid := app.demo_seed_uuid(
    p_sandbox_id,
    'service-history-installation-contract'
  );
  v_installation_version_id uuid := app.demo_seed_uuid(
    p_sandbox_id,
    'service-history-installation-version'
  );
  v_project_id uuid := app.demo_seed_uuid(
    p_sandbox_id,
    'service-history-installation-project'
  );
  v_project_test_id uuid := app.demo_seed_uuid(
    p_sandbox_id,
    'service-history-project-test'
  );
  v_acceptance_id uuid := app.demo_seed_uuid(
    p_sandbox_id,
    'service-history-acceptance'
  );
  v_service_contract_id uuid := app.demo_seed_uuid(
    p_sandbox_id,
    'service-contract-primary'
  );
  v_acceptance_snapshot jsonb;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  select sandbox.created_at into strict v_anchor_at
  from app.demo_sandboxes sandbox
  where sandbox.id = p_sandbox_id;
  select site.id into v_site_id
  from app.crm_customer_sites site
  where site.sandbox_id = p_sandbox_id
    and site.customer_key = 'qingcheng-yunqili'
  order by site.created_at, site.id
  limit 1;
  if v_site_id is null then return; end if;

  insert into app.installation_contracts (
    sandbox_id, id, reference, customer_key, site_id, status,
    current_version_id, active_version_id, created_by_identity_key,
    created_at, activated_at
  ) values (
    p_sandbox_id, v_installation_contract_id,
    'ICV-' || to_char(
      (v_anchor_at - interval '193 days') at time zone 'Asia/Shanghai',
      'YYYYMMDD'
    ) || '-001',
    'qingcheng-yunqili', v_site_id, 'proposal', null, null, 'sales',
    v_anchor_at - interval '193 days', null
  ) on conflict on constraint installation_contracts_pkey do nothing;

  insert into app.installation_contract_versions (
    sandbox_id, id, contract_id, version_number, state_version, status,
    survey_version_id, total_amount_minor, created_by_identity_key, created_at,
    sent_at, expires_at, customer_decision, decided_by_identity_key, decided_at
  ) values (
    p_sandbox_id, v_installation_version_id, v_installation_contract_id,
    1, 2, 'confirmed',
    app.demo_seed_uuid(p_sandbox_id, 'contract-installable-survey-version'),
    3060000, 'sales', v_anchor_at - interval '193 days',
    v_anchor_at - interval '192 days', v_anchor_at - interval '185 days',
    'confirmed', 'customer_admin', v_anchor_at - interval '190 days'
  ) on conflict on constraint installation_contract_versions_pkey do nothing;

  update app.installation_contracts contract
  set status = 'active',
      current_version_id = v_installation_version_id,
      active_version_id = v_installation_version_id,
      activated_at = v_anchor_at - interval '190 days'
  where contract.sandbox_id = p_sandbox_id
    and contract.id = v_installation_contract_id
    and contract.status = 'proposal';

  insert into app.installation_projects (
    sandbox_id, id, reference, contract_id, contract_version_id,
    customer_key, site_id, status, created_at, state_version,
    required_skills, required_qualification, access_starts_at, access_ends_at,
    proposed_starts_at, proposed_ends_at, scope_projection
  ) values (
    p_sandbox_id, v_project_id,
    'IP-' || to_char(
      (v_anchor_at - interval '190 days') at time zone 'Asia/Shanghai',
      'YYYYMMDD'
    ) || '-001',
    v_installation_contract_id, v_installation_version_id,
    'qingcheng-yunqili', v_site_id, 'completed',
    v_anchor_at - interval '190 days', 8,
    array['installation', 'ac-7kw']::text[], 'low-voltage-field',
    v_anchor_at - interval '183 days', v_anchor_at - interval '182 days',
    v_anchor_at - interval '183 days',
    v_anchor_at - interval '183 days' + interval '4 hours',
    jsonb_build_object(
      'plannedDevices', jsonb_build_array(
        jsonb_build_object('productModel', 'MC-AC7', 'quantity', 4)
      ),
      'location', '青城云栖里民宿停车区'
    )
  ) on conflict on constraint installation_projects_pkey do nothing;

  insert into app.installation_devices (
    sandbox_id, id, project_id, manufacturer_key, product_model,
    serial_number, serial_number_normalized, location, nameplate_reference,
    status, registered_by_identity_key, registered_at,
    customer_key, site_id, owned_at
  )
  select
    p_sandbox_id,
    app.demo_seed_uuid(p_sandbox_id, 'service-history-device-' || seed.number),
    v_project_id, 'mock-charge', 'MC-AC7',
    'MC-DEMO-' || upper(substr(replace(p_sandbox_id::text, '-', ''), 1, 8))
      || '-' || seed.number,
    'MCDEMO' || upper(substr(replace(p_sandbox_id::text, '-', ''), 1, 8))
      || seed.number,
    '停车区 ' || seed.number || ' 号车位',
    '主演示设备铭牌 ' || seed.number,
    'active', 'engineer', v_anchor_at - interval '181 days',
    'qingcheng-yunqili', v_site_id, v_anchor_at - interval '180 days'
  from generate_series(1, 4) as seed(number)
  on conflict on constraint installation_devices_pkey do nothing;

  insert into app.installation_test_versions (
    sandbox_id, id, project_id, device_id, version_number,
    corrects_version_id, correction_reason, nameplate_check, wiring_check,
    protection_check, grounding_check, power_on_self_test,
    charging_start_check, charging_stop_check, abnormal_stop_check,
    access_control_check, notes, submitted_by_identity_key, submitted_at
  )
  select
    p_sandbox_id,
    app.demo_seed_uuid(p_sandbox_id, 'service-history-device-test-' || seed.number),
    v_project_id,
    app.demo_seed_uuid(p_sandbox_id, 'service-history-device-' || seed.number),
    1, null, null, 'passed', 'passed', 'passed', 'passed', 'passed',
    'passed', 'passed', 'passed', 'passed',
    '主演示安装设备检查通过。', 'engineer',
    v_anchor_at - interval '180 days' - interval '2 hours'
  from generate_series(1, 4) as seed(number)
  on conflict on constraint installation_test_versions_pkey do nothing;

  insert into app.installation_project_test_versions (
    sandbox_id, id, project_id, version_number, corrects_version_id,
    correction_reason, site_restoration_check, labels_check,
    user_instructions_check, notes, submitted_by_identity_key, submitted_at
  ) values (
    p_sandbox_id, v_project_test_id, v_project_id, 1, null, null,
    'passed', 'passed', 'passed', '主演示安装项目检查通过。',
    'engineer', v_anchor_at - interval '180 days' - interval '1 hour'
  ) on conflict on constraint installation_project_test_versions_pkey do nothing;

  select jsonb_agg(
    jsonb_build_object(
      'deviceId', device.id,
      'testVersionId', test.id,
      'testVersionNumber', test.version_number,
      'result', 'passed'
    ) order by device.registered_at, device.id
  ) into v_acceptance_snapshot
  from app.installation_devices device
  join app.installation_test_versions test
    on test.sandbox_id = device.sandbox_id
   and test.device_id = device.id
  where device.sandbox_id = p_sandbox_id
    and device.project_id = v_project_id;

  insert into app.installation_acceptance_decisions (
    sandbox_id, id, project_id, decision_number, decision,
    rejection_reason_code, rejection_detail, project_test_version_id,
    device_test_snapshot, decided_by_identity_key, decided_at
  ) values (
    p_sandbox_id, v_acceptance_id, v_project_id, 1, 'accepted',
    null, null, v_project_test_id, coalesce(v_acceptance_snapshot, '[]'::jsonb),
    'customer_admin', v_anchor_at - interval '180 days'
  ) on conflict on constraint installation_acceptance_decisions_pkey do nothing;

  insert into app.installation_device_warranties (
    sandbox_id, id, project_id, device_id, acceptance_id, starts_at, ends_at
  )
  select
    p_sandbox_id,
    app.demo_seed_uuid(p_sandbox_id, 'service-history-device-warranty-' || seed.number),
    v_project_id,
    app.demo_seed_uuid(p_sandbox_id, 'service-history-device-' || seed.number),
    v_acceptance_id, v_anchor_at - interval '180 days',
    v_anchor_at - interval '180 days' + interval '4 years'
  from generate_series(1, 4) as seed(number)
  on conflict on constraint installation_device_warranties_pkey do nothing;

  insert into app.installation_warranties (
    sandbox_id, id, project_id, acceptance_id, starts_at, ends_at
  ) values (
    p_sandbox_id,
    app.demo_seed_uuid(p_sandbox_id, 'service-history-installation-warranty'),
    v_project_id, v_acceptance_id, v_anchor_at - interval '180 days',
    v_anchor_at - interval '180 days' + interval '2 years'
  ) on conflict on constraint installation_warranties_pkey do nothing;

  insert into app.service_contracts (
    sandbox_id, id, reference, customer_key, site_id, version_number,
    renews_contract_id, state_version, status, service_level,
    service_calendar_version, sla_policy_version, starts_at,
    contractual_ends_at, effective_ends_at, proposed_by_identity_key,
    proposed_at, confirmed_by_identity_key, confirmed_at
  ) values (
    p_sandbox_id, v_service_contract_id,
    'SC-' || to_char(
      (v_anchor_at - interval '150 days') at time zone 'Asia/Shanghai',
      'YYYYMMDD'
    ) || '-001',
    'qingcheng-yunqili', v_site_id, 1, null, 2, 'active', 'priority',
    'priority-v1', 'priority-sla-v1', v_anchor_at - interval '150 days',
    v_anchor_at + interval '215 days', v_anchor_at + interval '215 days',
    'sales', v_anchor_at - interval '151 days',
    'customer_admin', v_anchor_at - interval '150 days'
  ) on conflict on constraint service_contracts_pkey do nothing;

  insert into app.service_contract_device_coverages (
    sandbox_id, contract_id, device_id, starts_at, effective_ends_at, confirmed
  )
  select
    p_sandbox_id, v_service_contract_id,
    app.demo_seed_uuid(p_sandbox_id, 'service-history-device-' || seed.number),
    v_anchor_at - interval '150 days', v_anchor_at + interval '215 days', true
  from generate_series(1, 4) as seed(number)
  on conflict on constraint service_contract_device_coverages_pkey do nothing;

  insert into app.service_contract_timeline_events (
    sandbox_id, id, contract_id, event_key, summary, actor_key, occurred_at
  ) values
    (
      p_sandbox_id,
      app.demo_seed_uuid(p_sandbox_id, 'service-contract-primary-proposed'),
      v_service_contract_id, 'service-contract-proposed',
      '销售提出主演示服务合同 V1。', 'sales',
      v_anchor_at - interval '151 days'
    ),
    (
      p_sandbox_id,
      app.demo_seed_uuid(p_sandbox_id, 'service-contract-primary-confirmed'),
      v_service_contract_id, 'service-contract-confirmed',
      '客户管理员确认主演示服务合同 V1，优先服务按期限生效。',
      'customer_admin', v_anchor_at - interval '150 days'
    )
  on conflict on constraint service_contract_timeline_events_pkey do nothing;

  insert into app.service_contract_audit_events (
    sandbox_id, id, contract_id, identity_key, role_snapshot, action_key,
    outcome, after_snapshot, correlation_number, occurred_at
  ) values (
    p_sandbox_id,
    app.demo_seed_uuid(p_sandbox_id, 'service-contract-primary-confirm-audit'),
    v_service_contract_id, 'customer_admin', '客户管理员', 'confirm', 'allowed',
    app.service_contract_json(p_sandbox_id, v_service_contract_id),
    'SCA-DEMO-' || upper(substr(replace(p_sandbox_id::text, '-', ''), 1, 8)),
    v_anchor_at - interval '150 days'
  ) on conflict on constraint service_contract_audit_events_pkey do nothing;
end
$$;

create function app.provision_demo_sandbox_v12(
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
  from app.provision_demo_sandbox_v11(
    p_sandbox_id, p_request_id, p_session_token_hash, p_mode
  );
  if not v_base.replayed then
    perform app.seed_service_contract_entitlements(p_sandbox_id);
  end if;
  return query select
    v_base.sandbox_id, v_base.generation, v_base.created_at, v_base.expires_at,
    v_base.tour_entry, v_base.replayed, v_base.identity_key,
    v_base.display_name, v_base.role_key, v_base.scope_label,
    v_base.responsibility, v_base.default_screen, v_base.identity_revision,
    v_base.available_identities, v_base.seed_snapshot, v_base.journey_snapshot;
end
$$;

select app.seed_service_contract_entitlements(sandbox.id)
from app.demo_sandboxes sandbox;

revoke all on app.service_contracts from public;
revoke all on app.service_contract_device_coverages from public;
revoke all on app.service_contract_terminations from public;
revoke all on app.service_contract_timeline_events from public;
revoke all on app.service_contract_audit_events from public;
revoke all on app.service_contract_command_records from public;
revoke all on app.service_entitlement_snapshots from public;
revoke all on function app.service_contract_json(uuid, uuid) from public;
revoke all on function app.create_service_contract_proposal(uuid, text, integer, uuid, text, uuid, uuid[], text, timestamptz, timestamptz, uuid, timestamptz) from public;
revoke all on function app.execute_service_contract_command(uuid, text, integer, uuid, integer, uuid, text, jsonb, timestamptz) from public;
revoke all on function app.list_service_contracts(uuid, text, timestamptz) from public;
revoke all on function app.service_entitlement_snapshot_json(uuid, uuid) from public;
revoke all on function app.freeze_service_entitlement_snapshot(uuid, text, uuid, uuid, timestamptz) from public;
revoke all on function app.advance_due_service_contracts(timestamptz) from public;
revoke all on function app.seed_service_contract_entitlements(uuid) from public;
revoke all on function app.provision_demo_sandbox_v12(uuid, uuid, text, text) from public;

grant select, insert, update on app.service_contracts to weilu_app;
grant select, insert, update on app.service_contract_device_coverages to weilu_app;
grant select, insert, update on app.service_contract_terminations to weilu_app;
grant select, insert on app.service_contract_timeline_events to weilu_app;
grant select, insert on app.service_contract_audit_events to weilu_app;
grant select, insert on app.service_contract_command_records to weilu_app;
grant select, insert on app.service_entitlement_snapshots to weilu_app;
grant execute on function app.service_contract_json(uuid, uuid) to weilu_app;
grant execute on function app.create_service_contract_proposal(uuid, text, integer, uuid, text, uuid, uuid[], text, timestamptz, timestamptz, uuid, timestamptz) to weilu_app;
grant execute on function app.execute_service_contract_command(uuid, text, integer, uuid, integer, uuid, text, jsonb, timestamptz) to weilu_app;
grant execute on function app.list_service_contracts(uuid, text, timestamptz) to weilu_app;
grant execute on function app.service_entitlement_snapshot_json(uuid, uuid) to weilu_app;
grant execute on function app.freeze_service_entitlement_snapshot(uuid, text, uuid, uuid, timestamptz) to weilu_app;
grant execute on function app.advance_due_service_contracts(timestamptz) to weilu_cleanup;
grant execute on function app.seed_service_contract_entitlements(uuid) to weilu_app;
grant execute on function app.provision_demo_sandbox_v12(uuid, uuid, text, text) to weilu_app;
