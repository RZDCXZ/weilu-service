alter table app.installation_devices
  add column customer_key text,
  add column site_id uuid,
  add column owned_at timestamptz,
  add constraint installation_devices_customer_fk
    foreign key (sandbox_id, customer_key)
    references app.demo_customers (sandbox_id, customer_key),
  add constraint installation_devices_site_fk
    foreign key (sandbox_id, customer_key, site_id)
    references app.crm_customer_sites (sandbox_id, customer_key, id),
  add constraint installation_devices_ownership_shape check (
    (
      status = 'pending_acceptance'
      and customer_key is null
      and site_id is null
      and owned_at is null
    )
    or
    (
      status <> 'pending_acceptance'
      and customer_key is not null
      and site_id is not null
      and owned_at is not null
    )
  );

create table app.installation_acceptance_decisions (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  project_id uuid not null,
  decision_number integer not null check (decision_number > 0),
  decision text not null check (decision in ('accepted', 'rejected')),
  rejection_reason_code text check (
    rejection_reason_code in (
      'delivery_deviation',
      'cosmetic_damage',
      'site_not_restored',
      'material_missing'
    )
  ),
  rejection_detail text,
  project_test_version_id uuid not null,
  device_test_snapshot jsonb not null,
  decided_by_identity_key text not null,
  decided_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint installation_acceptance_decisions_number_unique
    unique (sandbox_id, project_id, decision_number),
  constraint installation_acceptance_decisions_project_fk
    foreign key (sandbox_id, project_id)
    references app.installation_projects (sandbox_id, id)
    on delete cascade,
  constraint installation_acceptance_decisions_project_test_fk
    foreign key (sandbox_id, project_test_version_id)
    references app.installation_project_test_versions (sandbox_id, id),
  constraint installation_acceptance_decisions_actor_fk
    foreign key (sandbox_id, decided_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
    on delete cascade,
  constraint installation_acceptance_decisions_reason_shape check (
    (
      decision = 'accepted'
      and rejection_reason_code is null
      and rejection_detail is null
    )
    or
    (
      decision = 'rejected'
      and rejection_reason_code is not null
      and nullif(btrim(rejection_detail), '') is not null
    )
  ),
  constraint installation_acceptance_decisions_snapshot_array check (
    jsonb_typeof(device_test_snapshot) = 'array'
  )
);

create table app.installation_device_warranties (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  project_id uuid not null,
  device_id uuid not null,
  acceptance_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint installation_device_warranties_device_unique
    unique (sandbox_id, device_id),
  constraint installation_device_warranties_project_fk
    foreign key (sandbox_id, project_id)
    references app.installation_projects (sandbox_id, id)
    on delete cascade,
  constraint installation_device_warranties_device_fk
    foreign key (sandbox_id, device_id)
    references app.installation_devices (sandbox_id, id)
    on delete cascade,
  constraint installation_device_warranties_acceptance_fk
    foreign key (sandbox_id, acceptance_id)
    references app.installation_acceptance_decisions (sandbox_id, id),
  constraint installation_device_warranties_period check (
    ends_at = starts_at + interval '4 years'
  )
);

create table app.installation_warranties (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  project_id uuid not null,
  acceptance_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint installation_warranties_project_unique
    unique (sandbox_id, project_id),
  constraint installation_warranties_project_fk
    foreign key (sandbox_id, project_id)
    references app.installation_projects (sandbox_id, id)
    on delete cascade,
  constraint installation_warranties_acceptance_fk
    foreign key (sandbox_id, acceptance_id)
    references app.installation_acceptance_decisions (sandbox_id, id),
  constraint installation_warranties_period check (
    ends_at = starts_at + interval '2 years'
  )
);

create function app.reject_installation_acceptance_mutation()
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
  raise exception using errcode = 'P0001', message = 'WEILU_INSTALLATION_ACCEPTANCE_IMMUTABLE';
end
$$;

create trigger installation_acceptance_decisions_immutable_update
before update on app.installation_acceptance_decisions
for each row execute function app.reject_installation_acceptance_mutation();
create trigger installation_acceptance_decisions_immutable_delete
before delete on app.installation_acceptance_decisions
for each row execute function app.reject_installation_acceptance_mutation();

alter table app.installation_acceptance_decisions enable row level security;
alter table app.installation_acceptance_decisions force row level security;
alter table app.installation_device_warranties enable row level security;
alter table app.installation_device_warranties force row level security;
alter table app.installation_warranties enable row level security;
alter table app.installation_warranties force row level security;

create policy installation_acceptance_decisions_current_sandbox
  on app.installation_acceptance_decisions
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy installation_device_warranties_current_sandbox
  on app.installation_device_warranties
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy installation_warranties_current_sandbox
  on app.installation_warranties
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create function app.installation_acceptance_json(
  p_sandbox_id uuid,
  p_acceptance_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'id', decision.id,
    'decisionNumber', decision.decision_number,
    'decision', decision.decision,
    'rejectionReasonCode', decision.rejection_reason_code,
    'rejectionDetail', decision.rejection_detail,
    'projectTestVersionId', decision.project_test_version_id,
    'deviceTestSnapshot', decision.device_test_snapshot,
    'decidedBy', jsonb_build_object(
      'identityKey', actor.identity_key,
      'displayName', actor.display_name,
      'role', actor.role_key
    ),
    'decidedAt', decision.decided_at,
    'immutable', true
  )
  from app.installation_acceptance_decisions decision
  join app.sandbox_role_presets actor
    on actor.sandbox_id = decision.sandbox_id
   and actor.identity_key = decision.decided_by_identity_key
  where decision.sandbox_id = p_sandbox_id and decision.id = p_acceptance_id
$$;

alter function app.installation_device_json(uuid, uuid)
  rename to installation_device_delivery_json;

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
  select app.installation_device_delivery_json(device.sandbox_id, device.id)
    || jsonb_build_object(
      'ownership', case when device.customer_key is null then null else jsonb_build_object(
        'customerKey', device.customer_key,
        'siteId', device.site_id,
        'startedAt', device.owned_at
      ) end,
      'warranty', case when warranty.id is null then null else jsonb_build_object(
        'id', warranty.id,
        'startsAt', warranty.starts_at,
        'endsAt', warranty.ends_at
      ) end
    )
  from app.installation_devices device
  left join app.installation_device_warranties warranty
    on warranty.sandbox_id = device.sandbox_id
   and warranty.device_id = device.id
  where device.sandbox_id = p_sandbox_id and device.id = p_device_id
$$;

alter function app.installation_project_json(uuid, uuid)
  rename to installation_project_delivery_json;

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
  with project_base as (
    select
      project.*,
      contract_version.currency,
      contract_version.total_amount_minor,
      app.installation_project_delivery_json(project.sandbox_id, project.id) as payload
    from app.installation_projects project
    join app.installation_contract_versions contract_version
      on contract_version.sandbox_id = project.sandbox_id
     and contract_version.id = project.contract_version_id
    where project.sandbox_id = p_sandbox_id and project.id = p_project_id
  )
  select base.payload || jsonb_build_object(
    'contractScope', (base.payload -> 'contractScope') || jsonb_build_object(
      'currency', base.currency,
      'totalAmountMinor', base.total_amount_minor
    ),
    'devices', (
      select coalesce(
        jsonb_agg(
          app.installation_device_json(device.sandbox_id, device.id)
          order by device.registered_at, device.id
        ),
        '[]'::jsonb
      )
      from app.installation_devices device
      where device.sandbox_id = base.sandbox_id
        and device.project_id = base.id
    ),
    'acceptance', (
      select case when count(*) = 0 then null else jsonb_build_object(
        'current', (
          jsonb_agg(
            app.installation_acceptance_json(decision.sandbox_id, decision.id)
            order by decision.decision_number desc
          ) -> 0
        ),
        'history', jsonb_agg(
          app.installation_acceptance_json(decision.sandbox_id, decision.id)
          order by decision.decision_number desc
        )
      ) end
      from app.installation_acceptance_decisions decision
      where decision.sandbox_id = base.sandbox_id
        and decision.project_id = base.id
    ),
    'installationWarranty', (
      select case when warranty.id is null then null else jsonb_build_object(
        'id', warranty.id,
        'startsAt', warranty.starts_at,
        'endsAt', warranty.ends_at
      ) end
      from app.installation_warranties warranty
      where warranty.sandbox_id = base.sandbox_id
        and warranty.project_id = base.id
    )
  )
  from project_base base
$$;

create or replace function app.get_installation_project(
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
  if v_identity_key not in (
    'dispatch', 'engineer', 'supervisor', 'sales',
    'customer_admin', 'customer_operator'
  ) then
    raise exception using errcode = 'P0001', message = 'WEILU_INSTALLATION_PROJECT_ACCESS_FORBIDDEN';
  end if;
  return query
  select app.installation_project_json(project.sandbox_id, project.id)
  from app.installation_projects project
  where project.sandbox_id = p_sandbox_id
    and project.id = p_project_id
    and (
      v_identity_key in ('dispatch', 'supervisor', 'sales')
      or (
        v_identity_key = 'engineer'
        and exists (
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
      )
      or (
        v_identity_key in ('customer_admin', 'customer_operator')
        and exists (
          select 1
          from app.customer_portal_memberships membership
          join app.customer_portal_users portal_user
            on portal_user.sandbox_id = membership.sandbox_id
           and portal_user.id = membership.portal_user_id
          where membership.sandbox_id = project.sandbox_id
            and membership.customer_key = project.customer_key
            and membership.status = 'active'
            and portal_user.identity_key = v_identity_key
        )
      )
    );
end
$$;

create or replace function app.list_installation_projects(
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
  if v_identity_key not in (
    'dispatch', 'engineer', 'supervisor', 'sales',
    'customer_admin', 'customer_operator'
  ) then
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
      v_identity_key in ('dispatch', 'supervisor', 'sales')
      or (
        v_identity_key = 'engineer'
        and exists (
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
      )
      or (
        v_identity_key in ('customer_admin', 'customer_operator')
        and exists (
          select 1
          from app.customer_portal_memberships membership
          join app.customer_portal_users portal_user
            on portal_user.sandbox_id = membership.sandbox_id
           and portal_user.id = membership.portal_user_id
          where membership.sandbox_id = project.sandbox_id
            and membership.customer_key = project.customer_key
            and membership.status = 'active'
            and portal_user.identity_key = v_identity_key
        )
      )
    );
end
$$;

create function app.execute_installation_acceptance_command(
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
  v_acceptance_id uuid;
  v_decision_number integer;
  v_project_test app.installation_project_test_versions%rowtype;
  v_device_tests jsonb;
  v_result jsonb;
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

  if not (
    v_identity.identity_key in ('dispatch', 'supervisor', 'sales')
    or (
      v_identity.identity_key = 'engineer'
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
    )
    or (
      v_identity.identity_key in ('customer_admin', 'customer_operator')
      and exists (
        select 1
        from app.customer_portal_memberships membership
        join app.customer_portal_users portal_user
          on portal_user.sandbox_id = membership.sandbox_id
         and portal_user.id = membership.portal_user_id
        where membership.sandbox_id = p_sandbox_id
          and membership.customer_key = v_project.customer_key
          and membership.status = 'active'
          and portal_user.identity_key = v_identity.identity_key
      )
    )
  ) then
    return query select null::jsonb, false, p_now,
      'WEILU_INSTALLATION_PROJECT_NOT_FOUND'::text;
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

  if v_identity.identity_key <> 'customer_admin'
    or not exists (
      select 1
      from app.customer_portal_memberships membership
      join app.customer_portal_users portal_user
        on portal_user.sandbox_id = membership.sandbox_id
       and portal_user.id = membership.portal_user_id
      where membership.sandbox_id = p_sandbox_id
        and membership.customer_key = v_project.customer_key
        and membership.membership_role = 'customer_admin'
        and membership.status = 'active'
        and portal_user.identity_key = v_identity.identity_key
    ) then
    insert into app.installation_project_audit_events (
      sandbox_id, project_id, identity_key, role_snapshot, action_key, outcome,
      reason_code, before_snapshot, correlation_number, idempotency_key, occurred_at
    ) values (
      p_sandbox_id, p_project_id, v_identity.identity_key, v_identity.role_key,
      p_command_key, 'denied', 'customer_admin_required',
      jsonb_build_object('status', v_project.status, 'stateVersion', v_project.state_version),
      'IPA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
      p_idempotency_key, p_now
    );
    return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_PROJECT_ACCESS_FORBIDDEN'::text;
    return;
  end if;

  if v_project.state_version <> p_expected_version then
    raise exception using errcode = 'P0001', message = 'WEILU_OBJECT_VERSION_MISMATCH';
  end if;
  if v_project.status <> 'pending_customer_acceptance' then
    return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_PROJECT_STATE_INVALID'::text;
    return;
  end if;
  if not app.installation_project_technical_complete(p_sandbox_id, p_project_id) then
    return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_PROJECT_TECHNICAL_INCOMPLETE'::text;
    return;
  end if;

  select version.* into strict v_project_test
  from app.installation_project_test_versions version
  where version.sandbox_id = p_sandbox_id
    and version.project_id = p_project_id
  order by version.version_number desc
  limit 1;
  select jsonb_agg(
    jsonb_build_object(
      'deviceId', device.id,
      'testVersionId', latest.id,
      'testVersionNumber', latest.version_number
    ) order by device.registered_at, device.id
  ) into v_device_tests
  from app.installation_devices device
  cross join lateral (
    select version.id, version.version_number
    from app.installation_test_versions version
    where version.sandbox_id = device.sandbox_id
      and version.device_id = device.id
    order by version.version_number desc
    limit 1
  ) latest
  where device.sandbox_id = p_sandbox_id
    and device.project_id = p_project_id;

  select coalesce(max(decision.decision_number), 0) + 1
  into v_decision_number
  from app.installation_acceptance_decisions decision
  where decision.sandbox_id = p_sandbox_id
    and decision.project_id = p_project_id;
  v_acceptance_id := gen_random_uuid();

  if p_command_key = 'accept' then
    if exists (
      select 1 from app.installation_devices device
      where device.sandbox_id = p_sandbox_id
        and device.project_id = p_project_id
        and device.status <> 'pending_acceptance'
    ) then
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_PROJECT_STATE_INVALID'::text;
      return;
    end if;
    insert into app.installation_acceptance_decisions (
      sandbox_id, id, project_id, decision_number, decision,
      project_test_version_id, device_test_snapshot,
      decided_by_identity_key, decided_at
    ) values (
      p_sandbox_id, v_acceptance_id, p_project_id, v_decision_number, 'accepted',
      v_project_test.id, v_device_tests, v_identity.identity_key, p_now
    );
    update app.installation_devices device
    set status = 'active', customer_key = v_project.customer_key,
        site_id = v_project.site_id, owned_at = p_now
    where device.sandbox_id = p_sandbox_id
      and device.project_id = p_project_id;
    insert into app.installation_device_warranties (
      sandbox_id, project_id, device_id, acceptance_id, starts_at, ends_at
    )
    select p_sandbox_id, p_project_id, device.id, v_acceptance_id,
           p_now, p_now + interval '4 years'
    from app.installation_devices device
    where device.sandbox_id = p_sandbox_id
      and device.project_id = p_project_id;
    insert into app.installation_warranties (
      sandbox_id, project_id, acceptance_id, starts_at, ends_at
    ) values (
      p_sandbox_id, p_project_id, v_acceptance_id,
      p_now, p_now + interval '2 years'
    );
    update app.installation_projects project
    set status = 'completed', state_version = project.state_version + 1
    where project.sandbox_id = p_sandbox_id and project.id = p_project_id;
    v_event_key := 'installation-accepted';
    v_summary := '客户管理员接受整个安装项目；全部设备所有权与质保已同时起算。';
  elsif p_command_key = 'reject' then
    if p_payload ->> 'reasonCode' not in (
      'delivery_deviation', 'cosmetic_damage',
      'site_not_restored', 'material_missing'
    ) or nullif(btrim(p_payload ->> 'reasonDetail'), '') is null then
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_PROJECT_STATE_INVALID'::text;
      return;
    end if;
    insert into app.installation_acceptance_decisions (
      sandbox_id, id, project_id, decision_number, decision,
      rejection_reason_code, rejection_detail,
      project_test_version_id, device_test_snapshot,
      decided_by_identity_key, decided_at
    ) values (
      p_sandbox_id, v_acceptance_id, p_project_id, v_decision_number, 'rejected',
      p_payload ->> 'reasonCode', btrim(p_payload ->> 'reasonDetail'),
      v_project_test.id, v_device_tests, v_identity.identity_key, p_now
    );
    update app.installation_projects project
    set status = 'remediation', state_version = project.state_version + 1
    where project.sandbox_id = p_sandbox_id and project.id = p_project_id;
    v_event_key := 'installation-rejected';
    v_summary := format('客户管理员驳回整体安装验收：%s', btrim(p_payload ->> 'reasonDetail'));
  else
    return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_PROJECT_STATE_INVALID'::text;
    return;
  end if;

  v_result := app.installation_project_json(p_sandbox_id, p_project_id);
  insert into app.installation_project_timeline_events (
    sandbox_id, project_id, event_key, summary, actor_key, visibility, occurred_at
  ) values (
    p_sandbox_id, p_project_id, v_event_key, v_summary,
    v_identity.identity_key, 'customer', p_now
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

alter function app.execute_installation_project_command(
  uuid, text, integer, uuid, integer, uuid, text, jsonb, timestamptz
) rename to execute_installation_project_delivery_command;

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
  v_project_status text;
  v_rejected_project_test_id uuid;
  v_current_project_test_id uuid;
begin
  if p_command_key in ('accept', 'reject') then
    return query select *
    from app.execute_installation_acceptance_command(
      p_sandbox_id, p_session_token_hash, p_identity_revision,
      p_project_id, p_expected_version, p_idempotency_key,
      p_command_key, p_payload, p_now
    );
    return;
  end if;

  if p_command_key = 'submit-for-acceptance' then
    perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
    select project.status into v_project_status
    from app.installation_projects project
    where project.sandbox_id = p_sandbox_id and project.id = p_project_id;
    if v_project_status = 'remediation' then
      select decision.project_test_version_id
      into v_rejected_project_test_id
      from app.installation_acceptance_decisions decision
      where decision.sandbox_id = p_sandbox_id
        and decision.project_id = p_project_id
        and decision.decision = 'rejected'
      order by decision.decision_number desc
      limit 1;
      select version.id into v_current_project_test_id
      from app.installation_project_test_versions version
      where version.sandbox_id = p_sandbox_id
        and version.project_id = p_project_id
      order by version.version_number desc
      limit 1;
      if v_rejected_project_test_id is not null
        and v_current_project_test_id = v_rejected_project_test_id then
        return query select null::jsonb, false, p_now,
          'WEILU_INSTALLATION_PROJECT_TECHNICAL_INCOMPLETE'::text;
        return;
      end if;
    end if;
  end if;

  return query select *
  from app.execute_installation_project_delivery_command(
    p_sandbox_id, p_session_token_hash, p_identity_revision,
    p_project_id, p_expected_version, p_idempotency_key,
    p_command_key, p_payload, p_now
  );
end
$$;

create function app.provision_demo_sandbox_v11(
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
language sql
security invoker
set search_path = app, pg_temp
as $$
  select * from app.provision_demo_sandbox_v10(
    p_sandbox_id,
    p_request_id,
    p_session_token_hash,
    p_mode
  )
$$;

revoke all on app.installation_acceptance_decisions from public;
revoke all on app.installation_device_warranties from public;
revoke all on app.installation_warranties from public;
revoke all on function app.reject_installation_acceptance_mutation() from public;
revoke all on function app.installation_acceptance_json(uuid, uuid) from public;
revoke all on function app.installation_device_json(uuid, uuid) from public;
revoke all on function app.installation_project_json(uuid, uuid) from public;
revoke all on function app.execute_installation_acceptance_command(uuid, text, integer, uuid, integer, uuid, text, jsonb, timestamptz) from public;
revoke all on function app.execute_installation_project_command(uuid, text, integer, uuid, integer, uuid, text, jsonb, timestamptz) from public;
revoke all on function app.provision_demo_sandbox_v11(uuid, uuid, text, text) from public;

grant select, insert on app.installation_acceptance_decisions to weilu_app;
grant select, insert on app.installation_device_warranties to weilu_app;
grant select, insert on app.installation_warranties to weilu_app;
grant update (status, customer_key, site_id, owned_at) on app.installation_devices to weilu_app;
grant execute on function app.installation_acceptance_json(uuid, uuid) to weilu_app;
grant execute on function app.installation_device_json(uuid, uuid) to weilu_app;
grant execute on function app.installation_project_json(uuid, uuid) to weilu_app;
grant execute on function app.execute_installation_acceptance_command(uuid, text, integer, uuid, integer, uuid, text, jsonb, timestamptz) to weilu_app;
grant execute on function app.execute_installation_project_command(uuid, text, integer, uuid, integer, uuid, text, jsonb, timestamptz) to weilu_app;
grant execute on function app.provision_demo_sandbox_v11(uuid, uuid, text, text) to weilu_app;
