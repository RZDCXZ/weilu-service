alter table app.service_request_command_records
  drop constraint service_request_command_records_command_key_check,
  add constraint service_request_command_records_command_key_check
    check (command_key in (
      'submit', 'supplement', 'cancel', 'assisted-submit', 'first-response',
      'triage', 'remote-record', 'remote-confirm', 'remote-onsite'
    ));

create table app.service_request_remote_assignments (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  request_id uuid not null,
  engineer_key text not null,
  required_skill text not null,
  assigned_by_identity_key text not null,
  assigned_by_snapshot jsonb not null,
  assigned_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_request_remote_assignments_request_unique
    unique (sandbox_id, request_id),
  constraint service_request_remote_assignments_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint service_request_remote_assignments_engineer_fk
    foreign key (sandbox_id, engineer_key)
    references app.survey_engineers (sandbox_id, engineer_key),
  constraint service_request_remote_assignments_assigner_fk
    foreign key (sandbox_id, assigned_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
);

alter table app.service_request_remote_assignments enable row level security;
alter table app.service_request_remote_assignments force row level security;
create policy service_request_remote_assignments_current_sandbox
  on app.service_request_remote_assignments
  using (
    sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  )
  with check (
    sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  );
revoke all on app.service_request_remote_assignments from public;
grant select, insert on app.service_request_remote_assignments to weilu_app;

create table app.service_request_remote_records (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  request_id uuid not null,
  version integer not null check (version > 0),
  customer_symptoms text not null check (
    length(btrim(customer_symptoms)) between 5 and 1200
  ),
  guidance_steps jsonb not null check (
    jsonb_typeof(guidance_steps) = 'array'
    and jsonb_array_length(guidance_steps) between 1 and 12
  ),
  customer_feedback text not null check (
    length(btrim(customer_feedback)) between 5 and 1200
  ),
  duration_minutes integer not null check (duration_minutes between 1 and 480),
  correction_of_record_id uuid,
  correction_reason text,
  submitted_by_identity_key text not null,
  submitted_by_snapshot jsonb not null,
  submitted_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_request_remote_records_version_unique
    unique (sandbox_id, request_id, version),
  constraint service_request_remote_records_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint service_request_remote_records_correction_fk
    foreign key (sandbox_id, correction_of_record_id)
    references app.service_request_remote_records (sandbox_id, id),
  constraint service_request_remote_records_submitter_fk
    foreign key (sandbox_id, submitted_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint service_request_remote_records_correction_shape check (
    (version = 1 and correction_of_record_id is null and correction_reason is null)
    or
    (version > 1 and correction_of_record_id is not null
      and length(btrim(correction_reason)) between 5 and 600)
  )
);

alter table app.service_request_remote_records enable row level security;
alter table app.service_request_remote_records force row level security;
create policy service_request_remote_records_current_sandbox
  on app.service_request_remote_records
  using (
    sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  )
  with check (
    sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  );
revoke all on app.service_request_remote_records from public;
grant select, insert on app.service_request_remote_records to weilu_app;

create function app.validate_remote_guidance_steps(p_steps jsonb)
returns boolean
language sql
immutable
set search_path = app, pg_temp
as $$
  select jsonb_typeof(p_steps) = 'array'
    and jsonb_array_length(p_steps) between 1 and 12
    and not exists (
      select 1
      from jsonb_array_elements(p_steps) step
      where jsonb_typeof(step) <> 'object'
        or length(btrim(step ->> 'instruction')) not between 5 and 600
        or step ->> 'visibility' not in ('customer_visible', 'internal')
        or (select count(*) from jsonb_object_keys(step)) <> 2
    )
    and exists (
      select 1
      from jsonb_array_elements(p_steps) step
      where step ->> 'visibility' = 'customer_visible'
    )
$$;

create function app.remote_service_requires_onsite_test(
  p_sandbox_id uuid,
  p_request_id uuid
)
returns boolean
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select exists (
    select 1
    from app.service_requests request
    where request.sandbox_id = p_sandbox_id
      and request.id = p_request_id
      and request.symptoms
        && array['visible_damage', 'connector_problem']::text[]
  ) or exists (
    select 1
    from app.service_request_supplements supplement
    where supplement.sandbox_id = p_sandbox_id
      and supplement.request_id = p_request_id
      and supplement.symptoms
        && array['visible_damage', 'connector_problem']::text[]
  )
$$;

alter table app.service_request_remote_records
  add constraint service_request_remote_records_guidance_valid
    check (app.validate_remote_guidance_steps(guidance_steps));

create function app.protect_remote_service_fact()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  raise exception using errcode = 'P0001',
    message = 'WEILU_REMOTE_SERVICE_RECORD_IMMUTABLE';
end
$$;

create trigger service_request_remote_assignments_immutable
before update or delete on app.service_request_remote_assignments
for each row execute function app.protect_remote_service_fact();

create trigger service_request_remote_records_immutable
before update or delete on app.service_request_remote_records
for each row execute function app.protect_remote_service_fact();

create function app.assign_remote_service_engineer()
returns trigger
language plpgsql
security definer
set search_path = app, pg_temp
as $$
declare
  v_required_skill text;
  v_device_status text;
  v_engineer app.survey_engineers%rowtype;
begin
  if new.decision <> 'remote' then
    return new;
  end if;

  if app.remote_service_requires_onsite_test(
    new.sandbox_id, new.request_id
  ) then
    raise exception using errcode = 'P0001',
      message = 'WEILU_REMOTE_ONSITE_TEST_REQUIRED';
  end if;

  select case device.product_model
      when 'MC-AC7' then 'ac-7kw'
      else null
    end, device.status
  into v_required_skill, v_device_status
  from app.service_requests request
  join app.installation_devices device
    on device.sandbox_id = request.sandbox_id
   and device.id = request.device_id
  where request.sandbox_id = new.sandbox_id
    and request.id = new.request_id
  for update of device;

  if not found or v_device_status <> 'active' then
    raise exception using errcode = 'P0001',
      message = 'WEILU_REMOTE_ONSITE_TEST_REQUIRED';
  end if;

  if v_required_skill is null then
    raise exception using errcode = 'P0001',
      message = 'WEILU_REMOTE_PRODUCT_SKILL_REQUIRED';
  end if;

  select engineer.* into v_engineer
  from app.survey_engineers engineer
  join app.survey_engineer_skills skill
    on skill.sandbox_id = engineer.sandbox_id
   and skill.engineer_key = engineer.engineer_key
   and skill.skill_key = v_required_skill
  where engineer.sandbox_id = new.sandbox_id
    and engineer.identity_key is not null
  order by (engineer.engineer_key = 'chen-chuan') desc, engineer.engineer_key
  limit 1;

  if not found then
    raise exception using errcode = 'P0001',
      message = 'WEILU_REMOTE_PRODUCT_SKILL_REQUIRED';
  end if;

  insert into app.service_request_remote_assignments (
    sandbox_id, request_id, engineer_key, required_skill,
    assigned_by_identity_key, assigned_by_snapshot, assigned_at
  ) values (
    new.sandbox_id, new.request_id, v_engineer.engineer_key,
    v_required_skill, new.decided_by_identity_key,
    new.decided_by_snapshot, new.decided_at
  );
  return new;
end
$$;

create trigger service_request_triage_assign_remote_engineer
after insert on app.service_request_triage_decisions
for each row execute function app.assign_remote_service_engineer();

create function app.remote_service_assignment_json(
  p_sandbox_id uuid,
  p_request_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select case when assignment.id is null then null else jsonb_build_object(
    'id', assignment.id,
    'engineerKey', assignment.engineer_key,
    'engineer', jsonb_build_object(
      'identityKey', engineer.identity_key,
      'displayName', engineer.display_name
    ),
    'requiredSkill', assignment.required_skill,
    'assignedBy', assignment.assigned_by_snapshot,
    'assignedAt', assignment.assigned_at,
    'immutable', true
  ) end
  from (select 1) anchor
  left join app.service_request_remote_assignments assignment
    on assignment.sandbox_id = p_sandbox_id
   and assignment.request_id = p_request_id
  left join app.survey_engineers engineer
    on engineer.sandbox_id = assignment.sandbox_id
   and engineer.engineer_key = assignment.engineer_key
$$;

create function app.remote_service_records_json(
  p_sandbox_id uuid,
  p_request_id uuid,
  p_include_internal boolean
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', record.id,
      'version', record.version,
      'customerSymptoms', record.customer_symptoms,
      'guidanceSteps', coalesce((
        select jsonb_agg(step.value order by step.position)
        from jsonb_array_elements(record.guidance_steps)
          with ordinality step(value, position)
        where p_include_internal
          or step.value ->> 'visibility' = 'customer_visible'
      ), '[]'::jsonb),
      'customerFeedback', record.customer_feedback,
      'durationMinutes', record.duration_minutes,
      'correctionOfRecordId', record.correction_of_record_id,
      'correctionReason', record.correction_reason,
      'submittedBy', record.submitted_by_snapshot,
      'submittedAt', record.submitted_at,
      'immutable', true
    ) order by record.version
  ), '[]'::jsonb)
  from app.service_request_remote_records record
  where record.sandbox_id = p_sandbox_id
    and record.request_id = p_request_id
$$;

create function app.engineer_remote_service_detail_json(
  p_sandbox_id uuid,
  p_request_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select app.service_request_outcome_detail_json(p_sandbox_id, p_request_id)
    || jsonb_build_object(
      'remoteAssignment', app.remote_service_assignment_json(
        p_sandbox_id, p_request_id
      ),
      'remoteServiceRecords', app.remote_service_records_json(
        p_sandbox_id, p_request_id, true
      )
    )
$$;

create function app.list_engineer_remote_service_requests(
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
  v_engineer_key text;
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
      message = 'WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN';
  end if;

  select engineer.engineer_key into v_engineer_key
  from app.survey_engineers engineer
  where engineer.sandbox_id = p_sandbox_id
    and engineer.identity_key = v_identity.identity_key;

  return jsonb_build_object(
    'asOf', p_as_of,
    'identity', jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ),
    'items', coalesce((
      select jsonb_agg(
        app.engineer_remote_service_detail_json(
          assignment.sandbox_id,
          assignment.request_id
        ) order by request.accepted_at desc
      )
      from app.service_request_remote_assignments assignment
      join app.service_requests request
        on request.sandbox_id = assignment.sandbox_id
       and request.id = assignment.request_id
      join app.survey_engineer_skills skill
        on skill.sandbox_id = assignment.sandbox_id
       and skill.engineer_key = assignment.engineer_key
       and skill.skill_key = assignment.required_skill
      where assignment.sandbox_id = p_sandbox_id
        and assignment.engineer_key = v_engineer_key
        and request.status in ('in_progress', 'resolved')
        and not app.remote_service_requires_onsite_test(
          assignment.sandbox_id, assignment.request_id
        )
        and not exists (
          select 1
          from app.service_request_triage_supersessions supersession
          where supersession.sandbox_id = assignment.sandbox_id
            and supersession.request_id = assignment.request_id
        )
    ), '[]'::jsonb)
  );
end
$$;

create function app.submit_engineer_remote_service_record(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_request_id uuid,
  p_expected_version integer,
  p_customer_symptoms text,
  p_guidance_steps jsonb,
  p_customer_feedback text,
  p_duration_minutes integer,
  p_correction_of_record_id uuid,
  p_correction_reason text,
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
  v_current_identity_revision integer;
  v_request app.service_requests%rowtype;
  v_assignment app.service_request_remote_assignments%rowtype;
  v_engineer app.survey_engineers%rowtype;
  v_existing_command app.service_request_command_records%rowtype;
  v_previous_record app.service_request_remote_records%rowtype;
  v_payload jsonb;
  v_version integer;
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
    and session.expires_at > p_now;
  if not found then
    raise exception using errcode = 'P0001', message = 'WEILU_SANDBOX_NOT_FOUND';
  end if;
  select session.identity_revision into v_current_identity_revision
  from app.sandbox_sessions session
  where session.sandbox_id = p_sandbox_id
    and session.token_hash = p_session_token_hash
    and session.expires_at > p_now;
  if v_current_identity_revision <> p_identity_revision then
    raise exception using errcode = 'P0001',
      message = 'WEILU_IDENTITY_REVISION_MISMATCH';
  end if;

  v_payload := jsonb_build_object(
    'requestId', p_request_id,
    'expectedVersion', p_expected_version,
    'customerSymptoms', btrim(p_customer_symptoms),
    'guidanceSteps', p_guidance_steps,
    'customerFeedback', btrim(p_customer_feedback),
    'durationMinutes', p_duration_minutes,
    'correctionOfRecordId', p_correction_of_record_id,
    'correctionReason', nullif(btrim(p_correction_reason), '')
  );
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
      or v_existing_command.command_key <> 'remote-record'
      or v_existing_command.payload_snapshot <> v_payload then
      raise exception using errcode = 'P0001',
        message = 'WEILU_SERVICE_REQUEST_IDEMPOTENCY_MISMATCH';
    end if;
    return query select v_existing_command.result_snapshot, true,
      v_existing_command.completed_at, null::text;
    return;
  end if;

  select request.* into v_request
  from app.service_requests request
  where request.sandbox_id = p_sandbox_id and request.id = p_request_id
  for update;
  if not found then
    raise exception using errcode = 'P0001',
      message = 'WEILU_SERVICE_REQUEST_NOT_FOUND';
  end if;
  if v_request.state_version <> p_expected_version then
    raise exception using errcode = 'P0001',
      message = 'WEILU_SERVICE_REQUEST_VERSION_MISMATCH';
  end if;
  perform device.id
  from app.installation_devices device
  where device.sandbox_id = p_sandbox_id
    and device.id = v_request.device_id
    and device.status = 'active'
  for update;
  if not found then
    raise exception using errcode = 'P0001',
      message = 'WEILU_REMOTE_SERVICE_PATH_INVALID';
  end if;
  if v_request.status <> 'in_progress'
    or v_request.severity = 'safety_hazard'
    or app.remote_service_requires_onsite_test(
      p_sandbox_id, p_request_id
    )
    or exists (
      select 1 from app.service_work_orders work_order
      where work_order.sandbox_id = p_sandbox_id
        and work_order.request_id = p_request_id
    )
    or not exists (
      select 1 from app.service_request_triage_decisions decision
      where decision.sandbox_id = p_sandbox_id
        and decision.request_id = p_request_id
        and decision.decision = 'remote'
    )
    or exists (
      select 1 from app.service_request_triage_supersessions supersession
      where supersession.sandbox_id = p_sandbox_id
        and supersession.request_id = p_request_id
    ) then
    raise exception using errcode = 'P0001',
      message = 'WEILU_REMOTE_SERVICE_PATH_INVALID';
  end if;

  select assignment.* into v_assignment
  from app.service_request_remote_assignments assignment
  where assignment.sandbox_id = p_sandbox_id
    and assignment.request_id = p_request_id;
  if not found then
    raise exception using errcode = 'P0001',
      message = 'WEILU_REMOTE_SERVICE_CURRENT_ENGINEER_REQUIRED';
  end if;
  select engineer.* into v_engineer
  from app.survey_engineers engineer
  where engineer.sandbox_id = p_sandbox_id
    and engineer.engineer_key = v_assignment.engineer_key;
  if not found or v_identity.identity_key <> 'engineer'
    or v_engineer.identity_key is distinct from v_identity.identity_key then
    raise exception using errcode = 'P0001',
      message = 'WEILU_REMOTE_SERVICE_CURRENT_ENGINEER_REQUIRED';
  end if;
  if not exists (
    select 1 from app.survey_engineer_skills skill
    where skill.sandbox_id = p_sandbox_id
      and skill.engineer_key = v_assignment.engineer_key
      and skill.skill_key = v_assignment.required_skill
  ) then
    raise exception using errcode = 'P0001',
      message = 'WEILU_REMOTE_PRODUCT_SKILL_REQUIRED';
  end if;
  if length(btrim(p_customer_symptoms)) not between 5 and 1200
    or not app.validate_remote_guidance_steps(p_guidance_steps)
    or length(btrim(p_customer_feedback)) not between 5 and 1200
    or p_duration_minutes not between 1 and 480 then
    raise exception using errcode = 'P0001',
      message = 'WEILU_REMOTE_SERVICE_RECORD_INVALID';
  end if;

  select coalesce(max(record.version), 0) + 1 into v_version
  from app.service_request_remote_records record
  where record.sandbox_id = p_sandbox_id
    and record.request_id = p_request_id;
  if v_version = 1 then
    if p_correction_of_record_id is not null
      or nullif(btrim(p_correction_reason), '') is not null then
      raise exception using errcode = 'P0001',
        message = 'WEILU_REMOTE_SERVICE_CORRECTION_INVALID';
    end if;
  else
    select record.* into v_previous_record
    from app.service_request_remote_records record
    where record.sandbox_id = p_sandbox_id
      and record.request_id = p_request_id
      and record.id = p_correction_of_record_id;
    if not found or p_correction_of_record_id is distinct from (
        select latest.id
        from app.service_request_remote_records latest
        where latest.sandbox_id = p_sandbox_id
          and latest.request_id = p_request_id
        order by latest.version desc
        limit 1
      )
      or length(btrim(p_correction_reason)) not between 5 and 600 then
      raise exception using errcode = 'P0001',
        message = 'WEILU_REMOTE_SERVICE_CORRECTION_INVALID';
    end if;
  end if;

  insert into app.service_request_remote_records (
    sandbox_id, request_id, version, customer_symptoms, guidance_steps,
    customer_feedback, duration_minutes, correction_of_record_id,
    correction_reason, submitted_by_identity_key, submitted_by_snapshot,
    submitted_at
  ) values (
    p_sandbox_id, p_request_id, v_version, btrim(p_customer_symptoms),
    p_guidance_steps, btrim(p_customer_feedback), p_duration_minutes,
    p_correction_of_record_id, nullif(btrim(p_correction_reason), ''),
    v_identity.identity_key,
    jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ),
    p_now
  );
  update app.service_requests request
  set state_version = request.state_version + 1
  where request.sandbox_id = p_sandbox_id and request.id = p_request_id;
  insert into app.service_request_timeline_events (
    sandbox_id, request_id, event_key, summary, customer_visible,
    actor_key, occurred_at
  ) values (
    p_sandbox_id, p_request_id,
    case when v_version = 1 then 'remote-service-record-submitted'
      else 'remote-service-record-corrected' end,
    case when v_version = 1 then '工程师已提交远程服务记录，等待客户确认功能恢复。'
      else '工程师已提交远程服务记录更正 V' || v_version || '，原记录继续保留。' end,
    true, v_identity.identity_key, p_now
  );

  v_result := app.engineer_remote_service_detail_json(
    p_sandbox_id, p_request_id
  );
  insert into app.service_request_audit_events (
    sandbox_id, request_id, identity_key, role_snapshot, action_key,
    outcome, after_snapshot, correlation_number, occurred_at
  ) values (
    p_sandbox_id, p_request_id, v_identity.identity_key, v_identity.role_key,
    'remote-record', 'allowed', jsonb_build_object(
      'requestId', p_request_id,
      'stateVersion', v_result #> '{request,stateVersion}',
      'recordVersion', v_version,
      'durationMinutes', p_duration_minutes,
      'customerVisibleStepCount', (
        select count(*)
        from jsonb_array_elements(p_guidance_steps) step
        where step ->> 'visibility' = 'customer_visible'
      ),
      'correctionOfRecordId', p_correction_of_record_id
    ),
    'SRA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
    p_now
  );
  insert into app.service_request_command_records (
    sandbox_id, idempotency_key, identity_key, command_key, payload_snapshot,
    request_id, result_snapshot, existing_active_request, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_identity.identity_key,
    'remote-record', v_payload, p_request_id, v_result, false, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

revoke all on function app.validate_remote_guidance_steps(jsonb) from public;
revoke all on function app.remote_service_requires_onsite_test(uuid, uuid)
  from public;
revoke all on function app.protect_remote_service_fact() from public;
revoke all on function app.assign_remote_service_engineer() from public;
revoke all on function app.remote_service_assignment_json(uuid, uuid)
  from public;
revoke all on function app.remote_service_records_json(uuid, uuid, boolean)
  from public;
revoke all on function app.engineer_remote_service_detail_json(uuid, uuid)
  from public;
revoke all on function app.list_engineer_remote_service_requests(
  uuid, text, timestamptz
) from public;
revoke all on function app.submit_engineer_remote_service_record(
  uuid, text, integer, uuid, uuid, integer, text, jsonb, text, integer,
  uuid, text, timestamptz
) from public;
grant execute on function app.validate_remote_guidance_steps(jsonb) to weilu_app;
grant execute on function app.remote_service_requires_onsite_test(uuid, uuid)
  to weilu_app;
grant execute on function app.remote_service_assignment_json(uuid, uuid)
  to weilu_app;
grant execute on function app.remote_service_records_json(uuid, uuid, boolean)
  to weilu_app;
grant execute on function app.engineer_remote_service_detail_json(uuid, uuid)
  to weilu_app;
grant execute on function app.list_engineer_remote_service_requests(
  uuid, text, timestamptz
) to weilu_app;
grant execute on function app.submit_engineer_remote_service_record(
  uuid, text, integer, uuid, uuid, integer, text, jsonb, text, integer,
  uuid, text, timestamptz
) to weilu_app;

create table app.service_request_remote_confirmations (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  request_id uuid not null,
  remote_record_id uuid not null,
  remote_record_version integer not null check (remote_record_version > 0),
  confirmed_by_identity_key text not null,
  confirmed_by_snapshot jsonb not null,
  confirmed_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_request_remote_confirmations_request_unique
    unique (sandbox_id, request_id),
  constraint service_request_remote_confirmations_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint service_request_remote_confirmations_record_fk
    foreign key (sandbox_id, remote_record_id)
    references app.service_request_remote_records (sandbox_id, id),
  constraint service_request_remote_confirmations_identity_fk
    foreign key (sandbox_id, confirmed_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
);

create table app.service_request_remote_resolutions (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  request_id uuid not null,
  confirmation_id uuid not null,
  remote_record_id uuid not null,
  resolved_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_request_remote_resolutions_request_unique
    unique (sandbox_id, request_id),
  constraint service_request_remote_resolutions_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint service_request_remote_resolutions_confirmation_fk
    foreign key (sandbox_id, confirmation_id)
    references app.service_request_remote_confirmations (sandbox_id, id),
  constraint service_request_remote_resolutions_record_fk
    foreign key (sandbox_id, remote_record_id)
    references app.service_request_remote_records (sandbox_id, id)
);

alter table app.service_request_remote_confirmations enable row level security;
alter table app.service_request_remote_confirmations force row level security;
alter table app.service_request_remote_resolutions enable row level security;
alter table app.service_request_remote_resolutions force row level security;
create policy service_request_remote_confirmations_current_sandbox
  on app.service_request_remote_confirmations
  using (
    sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  )
  with check (
    sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  );
create policy service_request_remote_resolutions_current_sandbox
  on app.service_request_remote_resolutions
  using (
    sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  )
  with check (
    sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  );
revoke all on app.service_request_remote_confirmations from public;
revoke all on app.service_request_remote_resolutions from public;
grant select, insert on app.service_request_remote_confirmations to weilu_app;
grant select, insert on app.service_request_remote_resolutions to weilu_app;

create trigger service_request_remote_confirmations_immutable
before update or delete on app.service_request_remote_confirmations
for each row execute function app.protect_remote_service_fact();

create trigger service_request_remote_resolutions_immutable
before update or delete on app.service_request_remote_resolutions
for each row execute function app.protect_remote_service_fact();

alter function app.service_request_outcome_detail_json(uuid, uuid)
  rename to service_request_outcome_detail_json_v2;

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
  select base.payload || jsonb_build_object(
    'remoteAssignment', app.remote_service_assignment_json(
      p_sandbox_id, p_request_id
    ),
    'remoteServiceRecords', app.remote_service_records_json(
      p_sandbox_id, p_request_id, false
    ),
    'fulfillmentResult', case when resolution.id is null
      then base.payload -> 'fulfillmentResult'
      else jsonb_build_object(
        'type', 'remote_resolution',
        'final', true,
        'remoteRecordId', resolution.remote_record_id,
        'recordedAt', resolution.resolved_at
      )
    end,
    'customerConfirmation', case when confirmation.id is null
      then base.payload -> 'customerConfirmation'
      else jsonb_build_object(
        'result', 'accepted',
        'remoteRecordId', confirmation.remote_record_id,
        'remoteRecordVersion', confirmation.remote_record_version,
        'confirmedBy', confirmation.confirmed_by_snapshot,
        'confirmedAt', confirmation.confirmed_at
      )
    end
  )
  from lateral (
    select app.service_request_outcome_detail_json_v2(
      p_sandbox_id, p_request_id
    ) as payload
  ) base
  left join app.service_request_remote_confirmations confirmation
    on confirmation.sandbox_id = p_sandbox_id
   and confirmation.request_id = p_request_id
  left join app.service_request_remote_resolutions resolution
    on resolution.sandbox_id = p_sandbox_id
   and resolution.request_id = p_request_id
$$;

create function app.confirm_customer_remote_resolution(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_request_id uuid,
  p_expected_version integer,
  p_remote_record_id uuid,
  p_expected_record_version integer,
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
  v_current_identity_revision integer;
  v_customer_key text;
  v_request app.service_requests%rowtype;
  v_record app.service_request_remote_records%rowtype;
  v_confirmation app.service_request_remote_confirmations%rowtype;
  v_existing_command app.service_request_command_records%rowtype;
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
    and session.expires_at > p_now;
  if not found then
    raise exception using errcode = 'P0001', message = 'WEILU_SANDBOX_NOT_FOUND';
  end if;
  select session.identity_revision into v_current_identity_revision
  from app.sandbox_sessions session
  where session.sandbox_id = p_sandbox_id
    and session.token_hash = p_session_token_hash
    and session.expires_at > p_now;
  if v_current_identity_revision <> p_identity_revision then
    raise exception using errcode = 'P0001',
      message = 'WEILU_IDENTITY_REVISION_MISMATCH';
  end if;
  if v_identity.identity_key not in ('customer_admin', 'customer_operator') then
    raise exception using errcode = 'P0001',
      message = 'WEILU_REMOTE_CONFIRMATION_CUSTOMER_REQUIRED';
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
      message = 'WEILU_REMOTE_CONFIRMATION_CUSTOMER_REQUIRED';
  end if;

  v_payload := jsonb_build_object(
    'requestId', p_request_id,
    'expectedVersion', p_expected_version,
    'remoteRecordId', p_remote_record_id,
    'expectedRecordVersion', p_expected_record_version
  );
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
      or v_existing_command.command_key <> 'remote-confirm'
      or v_existing_command.payload_snapshot <> v_payload then
      raise exception using errcode = 'P0001',
        message = 'WEILU_SERVICE_REQUEST_IDEMPOTENCY_MISMATCH';
    end if;
    return query select v_existing_command.result_snapshot, true,
      v_existing_command.completed_at, null::text;
    return;
  end if;

  select request.* into v_request
  from app.service_requests request
  where request.sandbox_id = p_sandbox_id
    and request.id = p_request_id
    and request.customer_key = v_customer_key
  for update;
  if not found then
    raise exception using errcode = 'P0001',
      message = 'WEILU_SERVICE_REQUEST_NOT_FOUND';
  end if;
  if v_request.state_version <> p_expected_version then
    raise exception using errcode = 'P0001',
      message = 'WEILU_SERVICE_REQUEST_VERSION_MISMATCH';
  end if;
  perform device.id
  from app.installation_devices device
  where device.sandbox_id = p_sandbox_id
    and device.id = v_request.device_id
    and device.status = 'active'
  for update;
  if not found then
    raise exception using errcode = 'P0001',
      message = 'WEILU_REMOTE_SERVICE_PATH_INVALID';
  end if;
  if v_request.status <> 'in_progress'
    or v_request.severity = 'safety_hazard'
    or app.remote_service_requires_onsite_test(
      p_sandbox_id, p_request_id
    )
    or exists (
      select 1 from app.service_work_orders work_order
      where work_order.sandbox_id = p_sandbox_id
        and work_order.request_id = p_request_id
    )
    or not exists (
      select 1 from app.service_request_triage_decisions decision
      where decision.sandbox_id = p_sandbox_id
        and decision.request_id = p_request_id
        and decision.decision = 'remote'
    )
    or exists (
      select 1 from app.service_request_triage_supersessions supersession
      where supersession.sandbox_id = p_sandbox_id
        and supersession.request_id = p_request_id
    ) then
    raise exception using errcode = 'P0001',
      message = 'WEILU_REMOTE_SERVICE_PATH_INVALID';
  end if;

  select record.* into v_record
  from app.service_request_remote_records record
  where record.sandbox_id = p_sandbox_id
    and record.request_id = p_request_id
    and record.id = p_remote_record_id
    and record.version = p_expected_record_version;
  if not found or p_remote_record_id is distinct from (
      select latest.id
      from app.service_request_remote_records latest
      where latest.sandbox_id = p_sandbox_id
        and latest.request_id = p_request_id
      order by latest.version desc
      limit 1
    ) then
    raise exception using errcode = 'P0001',
      message = 'WEILU_REMOTE_SERVICE_RECORD_STALE';
  end if;

  insert into app.service_request_remote_confirmations (
    sandbox_id, request_id, remote_record_id, remote_record_version,
    confirmed_by_identity_key, confirmed_by_snapshot, confirmed_at
  ) values (
    p_sandbox_id, p_request_id, v_record.id, v_record.version,
    v_identity.identity_key,
    jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ),
    p_now
  ) returning * into v_confirmation;
  insert into app.service_request_remote_resolutions (
    sandbox_id, request_id, confirmation_id, remote_record_id, resolved_at
  ) values (
    p_sandbox_id, p_request_id, v_confirmation.id, v_record.id, p_now
  );
  update app.service_sla_cycles cycle
  set restoration_stopped_at = p_now,
      restoration_result = case when p_now < cycle.restoration_due_at
        then 'met' else 'breached' end
  where cycle.sandbox_id = p_sandbox_id
    and cycle.request_id = p_request_id
    and cycle.restoration_due_at is not null
    and cycle.restoration_result is null
    and cycle.cycle_number = (
      select max(latest.cycle_number)
      from app.service_sla_cycles latest
      where latest.sandbox_id = p_sandbox_id
        and latest.request_id = p_request_id
    );
  update app.service_requests request
  set status = 'resolved', state_version = request.state_version + 1
  where request.sandbox_id = p_sandbox_id and request.id = p_request_id;
  insert into app.service_request_timeline_events (
    sandbox_id, request_id, event_key, summary, customer_visible,
    actor_key, occurred_at
  ) values (
    p_sandbox_id, p_request_id, 'remote-resolution-confirmed',
    '客户已确认功能恢复，形成远程解决履约结果；未创建现场工单。',
    true, v_identity.identity_key, p_now
  );

  v_result := app.service_request_outcome_detail_json(
    p_sandbox_id, p_request_id
  );
  insert into app.service_request_audit_events (
    sandbox_id, request_id, identity_key, role_snapshot, action_key,
    outcome, after_snapshot, correlation_number, occurred_at
  ) values (
    p_sandbox_id, p_request_id, v_identity.identity_key, v_identity.role_key,
    'remote-confirm', 'allowed', jsonb_build_object(
      'requestId', p_request_id,
      'stateVersion', v_result #> '{request,stateVersion}',
      'remoteRecordId', v_record.id,
      'remoteRecordVersion', v_record.version,
      'fulfillmentResult', 'remote_resolution',
      'customerConfirmation', 'accepted'
    ),
    'SRA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
    p_now
  );
  insert into app.service_request_command_records (
    sandbox_id, idempotency_key, identity_key, command_key, payload_snapshot,
    request_id, result_snapshot, existing_active_request, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_identity.identity_key,
    'remote-confirm', v_payload, p_request_id, v_result, false, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

revoke all on function app.service_request_outcome_detail_json_v2(uuid, uuid)
  from public;
revoke all on function app.service_request_outcome_detail_json(uuid, uuid)
  from public;
revoke all on function app.confirm_customer_remote_resolution(
  uuid, text, integer, uuid, uuid, integer, uuid, integer, timestamptz
) from public;
grant execute on function app.service_request_outcome_detail_json(uuid, uuid)
  to weilu_app;
grant execute on function app.confirm_customer_remote_resolution(
  uuid, text, integer, uuid, uuid, integer, uuid, integer, timestamptz
) to weilu_app;

create table app.service_request_remote_onsite_fallbacks (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  request_id uuid not null,
  work_order_id uuid not null,
  reason text not null check (length(btrim(reason)) between 5 and 600),
  transitioned_by_identity_key text not null,
  transitioned_by_snapshot jsonb not null,
  transitioned_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_request_remote_onsite_fallbacks_request_unique
    unique (sandbox_id, request_id),
  constraint service_request_remote_onsite_fallbacks_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint service_request_remote_onsite_fallbacks_work_order_fk
    foreign key (sandbox_id, work_order_id)
    references app.service_work_orders (sandbox_id, id),
  constraint service_request_remote_onsite_fallbacks_identity_fk
    foreign key (sandbox_id, transitioned_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
);

alter table app.service_request_remote_onsite_fallbacks enable row level security;
alter table app.service_request_remote_onsite_fallbacks force row level security;
create policy service_request_remote_onsite_fallbacks_current_sandbox
  on app.service_request_remote_onsite_fallbacks
  using (
    sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  )
  with check (
    sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid
  );
revoke all on app.service_request_remote_onsite_fallbacks from public;
grant select, insert on app.service_request_remote_onsite_fallbacks to weilu_app;

create trigger service_request_remote_onsite_fallbacks_immutable
before update or delete on app.service_request_remote_onsite_fallbacks
for each row execute function app.protect_remote_service_fact();

create function app.remote_onsite_fallback_json(
  p_sandbox_id uuid,
  p_request_id uuid,
  p_include_internal boolean
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select case when fallback.id is null then null else jsonb_build_object(
    'id', fallback.id,
    'workOrderId', fallback.work_order_id,
    'customerSummary',
      '远程路径未完成，服务已沿同一请求转入现场履约。',
    'reason', case when p_include_internal then fallback.reason else null end,
    'transitionedBy', case when p_include_internal
      then fallback.transitioned_by_snapshot else null end,
    'transitionedAt', fallback.transitioned_at,
    'immutable', true
  ) end
  from (select 1) anchor
  left join app.service_request_remote_onsite_fallbacks fallback
    on fallback.sandbox_id = p_sandbox_id
   and fallback.request_id = p_request_id
$$;

alter function app.service_request_outcome_detail_json(uuid, uuid)
  rename to service_request_outcome_detail_json_v3;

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
  select app.service_request_outcome_detail_json_v3(
    p_sandbox_id, p_request_id
  ) || jsonb_build_object(
    'remoteOnsiteFallback', app.remote_onsite_fallback_json(
      p_sandbox_id, p_request_id, false
    )
  )
$$;

create or replace function app.engineer_remote_service_detail_json(
  p_sandbox_id uuid,
  p_request_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select app.service_request_outcome_detail_json(p_sandbox_id, p_request_id)
    || jsonb_build_object(
      'remoteAssignment', app.remote_service_assignment_json(
        p_sandbox_id, p_request_id
      ),
      'remoteServiceRecords', app.remote_service_records_json(
        p_sandbox_id, p_request_id, true
      ),
      'remoteOnsiteFallback', app.remote_onsite_fallback_json(
        p_sandbox_id, p_request_id, true
      )
    )
$$;

alter function app.dispatch_service_request_detail_json(uuid, uuid)
  rename to dispatch_service_request_detail_json_v2;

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
  select app.dispatch_service_request_detail_json_v2(
      p_sandbox_id, p_request_id
    ) || jsonb_build_object(
      'remoteAssignment', app.remote_service_assignment_json(
        p_sandbox_id, p_request_id
      ),
      'remoteServiceRecords', app.remote_service_records_json(
        p_sandbox_id, p_request_id, true
      ),
      'remoteOnsiteFallback', app.remote_onsite_fallback_json(
        p_sandbox_id, p_request_id, true
      )
    )
$$;

alter function app.list_dispatch_triage_queue(uuid, text, text, timestamptz)
  rename to list_dispatch_triage_queue_v2;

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
  v_result jsonb;
  v_remote_followups jsonb;
begin
  v_result := app.list_dispatch_triage_queue_v2(
    p_sandbox_id, p_session_token_hash, p_filter, p_as_of
  );
  select coalesce(jsonb_agg(
    app.dispatch_service_request_detail_json(request.sandbox_id, request.id)
    order by request.accepted_at, request.id
  ), '[]'::jsonb)
  into v_remote_followups
  from app.service_requests request
  where request.sandbox_id = p_sandbox_id
    and request.status = 'in_progress'
    and request.severity <> 'safety_hazard'
    and exists (
      select 1
      from app.service_request_triage_decisions decision
      where decision.sandbox_id = request.sandbox_id
        and decision.request_id = request.id
        and decision.decision = 'remote'
    )
    and (
      exists (
        select 1
        from app.service_request_remote_records record
        where record.sandbox_id = request.sandbox_id
          and record.request_id = request.id
      )
      or app.remote_service_requires_onsite_test(
        request.sandbox_id, request.id
      )
    )
    and not exists (
      select 1
      from app.service_request_remote_confirmations confirmation
      where confirmation.sandbox_id = request.sandbox_id
        and confirmation.request_id = request.id
    )
    and not exists (
      select 1
      from app.service_request_remote_onsite_fallbacks fallback
      where fallback.sandbox_id = request.sandbox_id
        and fallback.request_id = request.id
    )
    and not exists (
      select 1
      from app.service_request_triage_supersessions supersession
      where supersession.sandbox_id = request.sandbox_id
        and supersession.request_id = request.id
    )
    and not exists (
      select 1
      from app.service_work_orders work_order
      where work_order.sandbox_id = request.sandbox_id
        and work_order.request_id = request.id
    );
  return v_result || jsonb_build_object(
    'remoteFollowups', v_remote_followups
  );
end
$$;

create function app.move_remote_service_request_onsite(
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
  completed_at timestamptz,
  error_code text
)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_current_identity_revision integer;
  v_request app.service_requests%rowtype;
  v_work_order app.service_work_orders%rowtype;
  v_existing_command app.service_request_command_records%rowtype;
  v_payload jsonb;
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
    and session.expires_at > p_now;
  if not found then
    raise exception using errcode = 'P0001', message = 'WEILU_SANDBOX_NOT_FOUND';
  end if;
  select session.identity_revision into v_current_identity_revision
  from app.sandbox_sessions session
  where session.sandbox_id = p_sandbox_id
    and session.token_hash = p_session_token_hash
    and session.expires_at > p_now;
  if v_current_identity_revision <> p_identity_revision then
    raise exception using errcode = 'P0001',
      message = 'WEILU_IDENTITY_REVISION_MISMATCH';
  end if;
  if v_identity.identity_key <> 'dispatch' then
    raise exception using errcode = 'P0001',
      message = 'WEILU_SERVICE_REQUEST_ACCESS_FORBIDDEN';
  end if;

  v_payload := jsonb_build_object(
    'requestId', p_request_id,
    'expectedVersion', p_expected_version,
    'reason', btrim(p_reason)
  );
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
      or v_existing_command.command_key <> 'remote-onsite'
      or v_existing_command.payload_snapshot <> v_payload then
      raise exception using errcode = 'P0001',
        message = 'WEILU_SERVICE_REQUEST_IDEMPOTENCY_MISMATCH';
    end if;
    return query select v_existing_command.result_snapshot, true,
      v_existing_command.completed_at, null::text;
    return;
  end if;

  select request.* into v_request
  from app.service_requests request
  where request.sandbox_id = p_sandbox_id and request.id = p_request_id
  for update;
  if not found then
    raise exception using errcode = 'P0001',
      message = 'WEILU_SERVICE_REQUEST_NOT_FOUND';
  end if;
  if v_request.state_version <> p_expected_version then
    raise exception using errcode = 'P0001',
      message = 'WEILU_SERVICE_REQUEST_VERSION_MISMATCH';
  end if;
  if length(btrim(p_reason)) not between 5 and 600 then
    raise exception using errcode = 'P0001',
      message = 'WEILU_REMOTE_ONSITE_FALLBACK_INVALID';
  end if;
  if v_request.status <> 'in_progress'
    or v_request.severity = 'safety_hazard'
    or not exists (
      select 1 from app.service_request_triage_decisions decision
      where decision.sandbox_id = p_sandbox_id
        and decision.request_id = p_request_id
        and decision.decision = 'remote'
    )
    or (
      not exists (
        select 1 from app.service_request_remote_records record
        where record.sandbox_id = p_sandbox_id
          and record.request_id = p_request_id
      )
      and not app.remote_service_requires_onsite_test(
        p_sandbox_id, p_request_id
      )
    )
    or exists (
      select 1 from app.service_request_remote_confirmations confirmation
      where confirmation.sandbox_id = p_sandbox_id
        and confirmation.request_id = p_request_id
    )
    or exists (
      select 1 from app.service_request_triage_supersessions supersession
      where supersession.sandbox_id = p_sandbox_id
        and supersession.request_id = p_request_id
    )
    or exists (
      select 1 from app.service_work_orders work_order
      where work_order.sandbox_id = p_sandbox_id
        and work_order.request_id = p_request_id
    ) then
    raise exception using errcode = 'P0001',
      message = 'WEILU_REMOTE_SERVICE_PATH_INVALID';
  end if;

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
  insert into app.service_request_remote_onsite_fallbacks (
    sandbox_id, request_id, work_order_id, reason,
    transitioned_by_identity_key, transitioned_by_snapshot, transitioned_at
  ) values (
    p_sandbox_id, p_request_id, v_work_order.id, btrim(p_reason),
    v_identity.identity_key,
    jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ),
    p_now
  );
  update app.service_requests request
  set state_version = request.state_version + 1
  where request.sandbox_id = p_sandbox_id and request.id = p_request_id;
  insert into app.service_request_timeline_events (
    sandbox_id, request_id, event_key, summary, customer_visible,
    actor_key, occurred_at
  ) values (
    p_sandbox_id, p_request_id, 'remote-path-moved-onsite',
    case when app.remote_service_requires_onsite_test(
      p_sandbox_id, p_request_id
    ) then '补充症状要求现场检查或测试，调度沿原服务请求转入现场履约。'
    else '客户尚未确认远程恢复，调度沿原服务请求转入现场履约。' end,
    true, v_identity.identity_key, p_now
  );

  v_result := app.dispatch_service_request_detail_json(
    p_sandbox_id, p_request_id
  );
  insert into app.service_request_audit_events (
    sandbox_id, request_id, identity_key, role_snapshot, action_key,
    outcome, after_snapshot, correlation_number, occurred_at
  ) values (
    p_sandbox_id, p_request_id, v_identity.identity_key, v_identity.role_key,
    'remote-onsite', 'allowed', jsonb_build_object(
      'requestId', p_request_id,
      'stateVersion', v_result #> '{request,stateVersion}',
      'workOrderId', v_work_order.id,
      'reason', btrim(p_reason),
      'entitlementSnapshotId', v_result #> '{entitlementSnapshot,id}'
    ),
    'SRA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
    p_now
  );
  insert into app.service_request_command_records (
    sandbox_id, idempotency_key, identity_key, command_key, payload_snapshot,
    request_id, result_snapshot, existing_active_request, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_identity.identity_key,
    'remote-onsite', v_payload, p_request_id, v_result, false, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

revoke all on function app.dispatch_service_request_detail_json_v2(uuid, uuid)
  from public;
revoke all on function app.service_request_outcome_detail_json_v3(uuid, uuid)
  from public;
revoke all on function app.service_request_outcome_detail_json(uuid, uuid)
  from public;
revoke all on function app.remote_onsite_fallback_json(uuid, uuid, boolean)
  from public;
revoke all on function app.list_dispatch_triage_queue_v2(
  uuid, text, text, timestamptz
) from public;
revoke all on function app.list_dispatch_triage_queue(
  uuid, text, text, timestamptz
) from public;
revoke all on function app.dispatch_service_request_detail_json(uuid, uuid)
  from public;
revoke all on function app.move_remote_service_request_onsite(
  uuid, text, integer, uuid, uuid, integer, text, timestamptz
) from public;
grant execute on function app.dispatch_service_request_detail_json(uuid, uuid)
  to weilu_app;
grant execute on function app.service_request_outcome_detail_json(uuid, uuid)
  to weilu_app;
grant execute on function app.remote_onsite_fallback_json(uuid, uuid, boolean)
  to weilu_app;
grant execute on function app.engineer_remote_service_detail_json(uuid, uuid)
  to weilu_app;
grant execute on function app.list_dispatch_triage_queue(
  uuid, text, text, timestamptz
) to weilu_app;
grant execute on function app.move_remote_service_request_onsite(
  uuid, text, integer, uuid, uuid, integer, text, timestamptz
) to weilu_app;
