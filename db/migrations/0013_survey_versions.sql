create table app.survey_drafts (
  sandbox_id uuid not null,
  task_id uuid not null,
  draft_session_id uuid not null,
  checklist jsonb not null default '{}'::jsonb,
  result text check (
    result is null or result in ('installable', 'remediation_required', 'not_installable')
  ),
  conclusion text not null default '',
  updated_by_identity_key text not null,
  updated_at timestamptz not null default transaction_timestamp(),
  primary key (sandbox_id, task_id, draft_session_id),
  constraint survey_drafts_task_fk
    foreign key (sandbox_id, task_id)
    references app.survey_tasks (sandbox_id, id)
    on delete cascade,
  constraint survey_drafts_identity_fk
    foreign key (sandbox_id, updated_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
    on delete cascade
);

create table app.survey_versions (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  task_id uuid not null,
  source_draft_session_id uuid not null,
  version_number integer not null check (version_number > 0),
  revision_kind text not null check (
    revision_kind in ('initial', 'reinspection', 'correction')
  ),
  corrects_version_id uuid,
  correction_reason text,
  checklist jsonb not null,
  result text not null check (
    result in ('installable', 'remediation_required', 'not_installable')
  ),
  conclusion text not null,
  submitted_by_identity_key text not null,
  submitted_at timestamptz not null default transaction_timestamp(),
  primary key (sandbox_id, id),
  constraint survey_versions_task_version_unique
    unique (sandbox_id, task_id, version_number),
  constraint survey_versions_task_identity_unique
    unique (sandbox_id, task_id, id),
  constraint survey_versions_task_fk
    foreign key (sandbox_id, task_id)
    references app.survey_tasks (sandbox_id, id)
    on delete cascade,
  constraint survey_versions_correction_fk
    foreign key (sandbox_id, task_id, corrects_version_id)
    references app.survey_versions (sandbox_id, task_id, id),
  constraint survey_versions_identity_fk
    foreign key (sandbox_id, submitted_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
    on delete cascade,
  constraint survey_versions_revision_relationship check (
    (revision_kind = 'initial' and corrects_version_id is null and correction_reason is null)
    or
    (
      revision_kind in ('reinspection', 'correction')
      and corrects_version_id is not null
      and nullif(btrim(correction_reason), '') is not null
    )
  ),
  constraint survey_versions_conclusion_required check (
    nullif(btrim(conclusion), '') is not null
  )
);

create table app.survey_timeline_events (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  task_id uuid not null,
  version_id uuid,
  event_key text not null,
  summary text not null,
  actor_key text not null,
  occurred_at timestamptz not null default transaction_timestamp(),
  primary key (sandbox_id, id),
  constraint survey_timeline_task_fk
    foreign key (sandbox_id, task_id)
    references app.survey_tasks (sandbox_id, id)
    on delete cascade,
  constraint survey_timeline_version_fk
    foreign key (sandbox_id, version_id)
    references app.survey_versions (sandbox_id, id),
  constraint survey_timeline_actor_fk
    foreign key (sandbox_id, actor_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
    on delete cascade
);

alter table app.survey_drafts enable row level security;
alter table app.survey_drafts force row level security;
alter table app.survey_versions enable row level security;
alter table app.survey_versions force row level security;
alter table app.survey_timeline_events enable row level security;
alter table app.survey_timeline_events force row level security;

create policy survey_drafts_current_sandbox on app.survey_drafts
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy survey_versions_current_sandbox on app.survey_versions
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy survey_timeline_events_current_sandbox on app.survey_timeline_events
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create function app.reject_survey_version_mutation()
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
  raise exception using errcode = 'P0001', message = 'WEILU_SURVEY_VERSION_IMMUTABLE';
end
$$;

create trigger survey_versions_immutable_update
before update on app.survey_versions
for each row execute function app.reject_survey_version_mutation();
create trigger survey_versions_immutable_delete
before delete on app.survey_versions
for each row execute function app.reject_survey_version_mutation();

create function app.survey_version_json(p_sandbox_id uuid, p_version_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'id', version.id,
    'taskId', version.task_id,
    'versionNumber', version.version_number,
    'revisionKind', version.revision_kind,
    'correctsVersionId', version.corrects_version_id,
    'correctionReason', version.correction_reason,
    'checklist', version.checklist,
    'result', version.result,
    'conclusion', version.conclusion,
    'submittedBy', jsonb_build_object(
      'identityKey', identity.identity_key,
      'displayName', identity.display_name,
      'role', identity.role_key
    ),
    'submittedAt', version.submitted_at,
    'immutable', true
  )
  from app.survey_versions version
  join app.sandbox_role_presets identity
    on identity.sandbox_id = version.sandbox_id
   and identity.identity_key = version.submitted_by_identity_key
  where version.sandbox_id = p_sandbox_id and version.id = p_version_id
$$;

create function app.survey_draft_json(
  p_sandbox_id uuid,
  p_task_id uuid,
  p_draft_session_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'draftSessionId', draft.draft_session_id,
    'checklist', draft.checklist,
    'result', draft.result,
    'conclusion', draft.conclusion,
    'updatedAt', draft.updated_at
  )
  from app.survey_drafts draft
  where draft.sandbox_id = p_sandbox_id
    and draft.task_id = p_task_id
    and draft.draft_session_id = p_draft_session_id
$$;

create function app.get_survey_task_detail(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_task_id uuid,
  p_draft_session_id uuid
)
returns table (payload jsonb)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity_key text;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  select session.current_identity_key into v_identity_key
  from app.sandbox_sessions session
  where session.sandbox_id = p_sandbox_id
    and session.token_hash = p_session_token_hash
    and session.expires_at > transaction_timestamp();
  if not found then
    raise exception using errcode = 'P0001', message = 'WEILU_SANDBOX_SESSION_INVALID';
  end if;
  if not exists (
    select 1 from app.survey_tasks task
    where task.sandbox_id = p_sandbox_id and task.id = p_task_id
  ) then
    raise exception using errcode = 'P0001', message = 'WEILU_SURVEY_NOT_FOUND';
  end if;
  if v_identity_key not in ('dispatch', 'supervisor', 'sales', 'engineer') then
    raise exception using errcode = 'P0001', message = 'WEILU_SURVEY_ACCESS_FORBIDDEN';
  end if;
  if v_identity_key = 'engineer' and not exists (
    select 1
    from app.survey_assignments assignment
    join app.survey_engineers engineer
      on engineer.sandbox_id = assignment.sandbox_id
     and engineer.engineer_key = assignment.engineer_key
    where assignment.sandbox_id = p_sandbox_id
      and assignment.task_id = p_task_id
      and assignment.is_current
      and engineer.identity_key = v_identity_key
  ) then
    raise exception using errcode = 'P0001', message = 'WEILU_SURVEY_ACCESS_FORBIDDEN';
  end if;

  return query select jsonb_build_object(
    'task', app.survey_task_json(p_sandbox_id, p_task_id),
    'draft', case
      when p_draft_session_id is null then null
      else app.survey_draft_json(p_sandbox_id, p_task_id, p_draft_session_id)
    end,
    'versions', (
      select coalesce(
        jsonb_agg(app.survey_version_json(version.sandbox_id, version.id) order by version.version_number),
        '[]'::jsonb
      )
      from app.survey_versions version
      where version.sandbox_id = p_sandbox_id and version.task_id = p_task_id
    ),
    'capabilityBoundary', '系统记录工程师现场结论，不自动完成电气设计或官方合规判定。'
  );
end
$$;

create function app.save_survey_draft(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_task_id uuid,
  p_draft_session_id uuid,
  p_checklist jsonb,
  p_result text,
  p_conclusion text
)
returns table (payload jsonb)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_task app.survey_tasks%rowtype;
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
    and session.expires_at > transaction_timestamp();
  if not found then
    if exists (
      select 1 from app.sandbox_sessions session
      where session.sandbox_id = p_sandbox_id
        and session.token_hash = p_session_token_hash
        and session.expires_at > transaction_timestamp()
    ) then
      raise exception using errcode = 'P0001', message = 'WEILU_IDENTITY_REVISION_MISMATCH';
    end if;
    raise exception using errcode = 'P0001', message = 'WEILU_SANDBOX_SESSION_INVALID';
  end if;
  select task.* into v_task
  from app.survey_tasks task
  where task.sandbox_id = p_sandbox_id and task.id = p_task_id;
  if not found then
    raise exception using errcode = 'P0001', message = 'WEILU_SURVEY_NOT_FOUND';
  end if;
  if v_identity.identity_key <> 'engineer' or not exists (
    select 1
    from app.survey_assignments assignment
    join app.survey_engineers engineer
      on engineer.sandbox_id = assignment.sandbox_id
     and engineer.engineer_key = assignment.engineer_key
    where assignment.sandbox_id = p_sandbox_id
      and assignment.task_id = p_task_id
      and assignment.is_current
      and engineer.identity_key = v_identity.identity_key
  ) then
    raise exception using errcode = 'P0001', message = 'WEILU_SURVEY_ACCESS_FORBIDDEN';
  end if;
  if v_task.status <> 'scheduled' then
    raise exception using errcode = 'P0001', message = 'WEILU_SURVEY_STATE_INVALID';
  end if;

  insert into app.survey_drafts (
    sandbox_id, task_id, draft_session_id, checklist, result, conclusion,
    updated_by_identity_key, updated_at
  ) values (
    p_sandbox_id,
    p_task_id,
    p_draft_session_id,
    coalesce(p_checklist, '{}'::jsonb),
    p_result,
    coalesce(p_conclusion, ''),
    v_identity.identity_key,
    transaction_timestamp()
  )
  on conflict on constraint survey_drafts_pkey do update
  set
    checklist = excluded.checklist,
    result = excluded.result,
    conclusion = excluded.conclusion,
    updated_by_identity_key = excluded.updated_by_identity_key,
    updated_at = excluded.updated_at;

  return query select jsonb_build_object(
    'draft', app.survey_draft_json(p_sandbox_id, p_task_id, p_draft_session_id)
  );
end
$$;

create function app.submit_survey_version(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_task_id uuid,
  p_expected_version integer,
  p_idempotency_key uuid,
  p_draft_session_id uuid,
  p_revision_kind text,
  p_corrects_version_id uuid,
  p_correction_reason text
)
returns table (
  result_snapshot jsonb,
  replayed boolean,
  completed_at timestamptz,
  error_code text,
  missing_fields text[]
)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_task app.survey_tasks%rowtype;
  v_draft app.survey_drafts%rowtype;
  v_existing app.survey_command_records%rowtype;
  v_payload jsonb;
  v_result jsonb;
  v_version_id uuid := gen_random_uuid();
  v_version_number integer;
  v_missing text[] := '{}'::text[];
  v_completed_at timestamptz := transaction_timestamp();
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
    and session.expires_at > v_completed_at;
  if not found then
    if exists (
      select 1 from app.sandbox_sessions session
      where session.sandbox_id = p_sandbox_id
        and session.token_hash = p_session_token_hash
        and session.expires_at > v_completed_at
    ) then
      raise exception using errcode = 'P0001', message = 'WEILU_IDENTITY_REVISION_MISMATCH';
    end if;
    raise exception using errcode = 'P0001', message = 'WEILU_SANDBOX_SESSION_INVALID';
  end if;
  select task.* into v_task
  from app.survey_tasks task
  where task.sandbox_id = p_sandbox_id and task.id = p_task_id
  for update;
  if not found then
    return query select null::jsonb, false, v_completed_at, 'WEILU_SURVEY_NOT_FOUND'::text, '{}'::text[];
    return;
  end if;
  if v_identity.identity_key <> 'engineer' or not exists (
    select 1
    from app.survey_assignments assignment
    join app.survey_engineers engineer
      on engineer.sandbox_id = assignment.sandbox_id
     and engineer.engineer_key = assignment.engineer_key
    where assignment.sandbox_id = p_sandbox_id
      and assignment.task_id = p_task_id
      and assignment.is_current
      and engineer.identity_key = v_identity.identity_key
  ) then
    return query select null::jsonb, false, v_completed_at, 'WEILU_SURVEY_ACCESS_FORBIDDEN'::text, '{}'::text[];
    return;
  end if;

  v_payload := jsonb_build_object(
    'taskId', p_task_id,
    'expectedVersion', p_expected_version,
    'draftSessionId', p_draft_session_id,
    'revisionKind', p_revision_kind,
    'correctsVersionId', p_corrects_version_id,
    'correctionReason', nullif(btrim(p_correction_reason), '')
  );
  select command.* into v_existing
  from app.survey_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.command_key <> 'submit-survey'
      or v_existing.payload_snapshot <> v_payload then
      return query select null::jsonb, false, v_completed_at, 'WEILU_SURVEY_IDEMPOTENCY_MISMATCH'::text, '{}'::text[];
      return;
    end if;
    return query select v_existing.result_snapshot, true, v_existing.completed_at, null::text, '{}'::text[];
    return;
  end if;
  if v_task.status <> 'scheduled' then
    return query select null::jsonb, false, v_completed_at, 'WEILU_SURVEY_STATE_INVALID'::text, '{}'::text[];
    return;
  end if;
  if v_task.version <> p_expected_version then
    return query select null::jsonb, false, v_completed_at, 'WEILU_OBJECT_VERSION_MISMATCH'::text, '{}'::text[];
    return;
  end if;

  select draft.* into v_draft
  from app.survey_drafts draft
  where draft.sandbox_id = p_sandbox_id
    and draft.task_id = p_task_id
    and draft.draft_session_id = p_draft_session_id;
  if not found then
    return query select null::jsonb, false, v_completed_at, 'WEILU_SURVEY_INCOMPLETE'::text, array['draft']::text[];
    return;
  end if;
  if nullif(btrim(v_draft.checklist ->> 'siteAuthorization'), '') is null then v_missing := array_append(v_missing, 'siteAuthorization'); end if;
  if nullif(btrim(v_draft.checklist ->> 'propertyStatus'), '') is null then v_missing := array_append(v_missing, 'propertyStatus'); end if;
  if nullif(btrim(v_draft.checklist ->> 'powerSupplyStatus'), '') is null then v_missing := array_append(v_missing, 'powerSupplyStatus'); end if;
  if nullif(btrim(v_draft.checklist ->> 'capacityAssessment'), '') is null then v_missing := array_append(v_missing, 'capacityAssessment'); end if;
  if nullif(btrim(v_draft.checklist ->> 'protectionAssessment'), '') is null then v_missing := array_append(v_missing, 'protectionAssessment'); end if;
  if nullif(btrim(v_draft.checklist ->> 'routeAssessment'), '') is null then v_missing := array_append(v_missing, 'routeAssessment'); end if;
  if nullif(btrim(v_draft.checklist ->> 'locationAssessment'), '') is null then v_missing := array_append(v_missing, 'locationAssessment'); end if;
  if nullif(btrim(v_draft.checklist ->> 'environmentAssessment'), '') is null then v_missing := array_append(v_missing, 'environmentAssessment'); end if;
  if nullif(btrim(v_draft.checklist ->> 'fireRiskAssessment'), '') is null then v_missing := array_append(v_missing, 'fireRiskAssessment'); end if;
  if v_draft.result is null then v_missing := array_append(v_missing, 'result'); end if;
  if nullif(btrim(v_draft.conclusion), '') is null then v_missing := array_append(v_missing, 'conclusion'); end if;
  if cardinality(v_missing) > 0 then
    return query select null::jsonb, false, v_completed_at, 'WEILU_SURVEY_INCOMPLETE'::text, v_missing;
    return;
  end if;

  select coalesce(max(version.version_number), 0) + 1 into v_version_number
  from app.survey_versions version
  where version.sandbox_id = p_sandbox_id and version.task_id = p_task_id;
  if v_version_number = 1 and (
    p_revision_kind <> 'initial'
    or p_corrects_version_id is not null
    or p_correction_reason is not null
  ) then
    return query select null::jsonb, false, v_completed_at, 'WEILU_SURVEY_REVISION_INVALID'::text, '{}'::text[];
    return;
  end if;
  if v_version_number > 1 and (
    p_revision_kind not in ('reinspection', 'correction')
    or p_corrects_version_id is null
    or nullif(btrim(p_correction_reason), '') is null
    or not exists (
      select 1 from app.survey_versions corrected
      where corrected.sandbox_id = p_sandbox_id
        and corrected.task_id = p_task_id
        and corrected.id = p_corrects_version_id
    )
  ) then
    return query select null::jsonb, false, v_completed_at, 'WEILU_SURVEY_REVISION_INVALID'::text, '{}'::text[];
    return;
  end if;

  insert into app.survey_versions (
    sandbox_id, id, task_id, source_draft_session_id, version_number, revision_kind,
    corrects_version_id, correction_reason, checklist, result, conclusion,
    submitted_by_identity_key, submitted_at
  ) values (
    p_sandbox_id,
    v_version_id,
    p_task_id,
    p_draft_session_id,
    v_version_number,
    p_revision_kind,
    p_corrects_version_id,
    nullif(btrim(p_correction_reason), ''),
    v_draft.checklist,
    v_draft.result,
    v_draft.conclusion,
    v_identity.identity_key,
    v_completed_at
  );
  update app.survey_tasks task
  set status = 'submitted', version = task.version + 1
  where task.sandbox_id = p_sandbox_id and task.id = p_task_id;
  delete from app.survey_drafts draft
  where draft.sandbox_id = p_sandbox_id
    and draft.task_id = p_task_id
    and draft.draft_session_id = p_draft_session_id;

  insert into app.survey_timeline_events (
    sandbox_id, task_id, version_id, event_key, summary, actor_key, occurred_at
  ) values (
    p_sandbox_id,
    p_task_id,
    v_version_id,
    'survey-version-submitted',
    format('勘察 V%s 已由工程师提交，结论：%s', v_version_number, v_draft.result),
    v_identity.identity_key,
    v_completed_at
  );
  insert into app.survey_audit_events (
    sandbox_id, task_id, identity_key, action_key, outcome, safe_metadata, occurred_at
  ) values (
    p_sandbox_id,
    p_task_id,
    v_identity.identity_key,
    'submit-survey-version',
    'allowed',
    jsonb_build_object(
      'versionId', v_version_id,
      'versionNumber', v_version_number,
      'revisionKind', p_revision_kind,
      'result', v_draft.result
    ),
    v_completed_at
  );
  v_result := jsonb_build_object(
    'task', app.survey_task_json(p_sandbox_id, p_task_id),
    'surveyVersion', app.survey_version_json(p_sandbox_id, v_version_id)
  );
  insert into app.survey_command_records (
    sandbox_id, idempotency_key, command_key, payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, 'submit-survey', v_payload, v_result, v_completed_at
  );
  return query select v_result, false, v_completed_at, null::text, '{}'::text[];
end
$$;

revoke all on function app.get_survey_task_detail(uuid, text, uuid, uuid) from public;
revoke all on function app.save_survey_draft(uuid, text, integer, uuid, uuid, jsonb, text, text) from public;
revoke all on function app.submit_survey_version(uuid, text, integer, uuid, integer, uuid, uuid, text, uuid, text) from public;

grant select, insert, update, delete on app.survey_drafts to weilu_app;
grant select, insert on app.survey_versions to weilu_app;
grant select, insert on app.survey_timeline_events to weilu_app;
grant execute on function app.get_survey_task_detail(uuid, text, uuid, uuid) to weilu_app;
grant execute on function app.save_survey_draft(uuid, text, integer, uuid, uuid, jsonb, text, text) to weilu_app;
grant execute on function app.submit_survey_version(uuid, text, integer, uuid, integer, uuid, uuid, text, uuid, text) to weilu_app;
