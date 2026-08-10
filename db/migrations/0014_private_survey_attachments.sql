create table app.survey_attachments (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  task_id uuid not null,
  draft_session_id uuid not null,
  upload_id uuid not null,
  survey_version_id uuid,
  file_name text not null,
  content_type text not null check (
    content_type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')
  ),
  byte_length integer not null check (byte_length > 0 and byte_length <= 10485760),
  quota_size_bytes integer not null check (quota_size_bytes > 0 and quota_size_bytes <= 10485760),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  visibility text not null check (visibility in ('internal', 'customer')),
  file_bytes bytea not null,
  sanitized boolean not null,
  metadata_removed boolean not null,
  uploaded_by_identity_key text not null,
  uploaded_at timestamptz not null default transaction_timestamp(),
  primary key (sandbox_id, id),
  constraint survey_attachments_task_fk
    foreign key (sandbox_id, task_id)
    references app.survey_tasks (sandbox_id, id)
    on delete cascade,
  constraint survey_attachments_upload_unique unique (sandbox_id, upload_id),
  constraint survey_attachments_version_fk
    foreign key (sandbox_id, task_id, survey_version_id)
    references app.survey_versions (sandbox_id, task_id, id),
  constraint survey_attachments_identity_fk
    foreign key (sandbox_id, uploaded_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
    on delete cascade,
  constraint survey_attachments_processing_check check (
    (content_type like 'image/%' and sanitized and metadata_removed)
    or (content_type = 'application/pdf' and not sanitized and not metadata_removed)
  )
);

alter table app.survey_attachments enable row level security;
alter table app.survey_attachments force row level security;

create policy survey_attachments_current_sandbox on app.survey_attachments
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create function app.survey_attachment_json(
  p_sandbox_id uuid,
  p_attachment_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'id', attachment.id,
    'taskId', attachment.task_id,
    'draftSessionId', attachment.draft_session_id,
    'surveyVersionId', attachment.survey_version_id,
    'fileName', attachment.file_name,
    'contentType', attachment.content_type,
    'byteLength', attachment.byte_length,
    'quotaSizeBytes', attachment.quota_size_bytes,
    'sha256', attachment.sha256,
    'visibility', attachment.visibility,
    'state', case when attachment.survey_version_id is null then 'draft' else 'submitted' end,
    'sanitized', attachment.sanitized,
    'metadataRemoved', attachment.metadata_removed,
    'uploadedAt', attachment.uploaded_at
  )
  from app.survey_attachments attachment
  where attachment.sandbox_id = p_sandbox_id and attachment.id = p_attachment_id
$$;

create function app.reject_submitted_survey_attachment_mutation()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  if old.survey_version_id is null then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;
  if not exists (
    select 1 from app.demo_sandboxes sandbox where sandbox.id = old.sandbox_id
  ) then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;
  raise exception using errcode = 'P0001', message = 'WEILU_SURVEY_ATTACHMENT_IMMUTABLE';
end
$$;

create trigger survey_attachments_immutable_update
before update on app.survey_attachments
for each row execute function app.reject_submitted_survey_attachment_mutation();
create trigger survey_attachments_immutable_delete
before delete on app.survey_attachments
for each row execute function app.reject_submitted_survey_attachment_mutation();

create function app.bind_survey_attachments_to_version()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  update app.survey_attachments attachment
  set survey_version_id = new.id
  where attachment.sandbox_id = new.sandbox_id
    and attachment.task_id = new.task_id
    and attachment.draft_session_id = new.source_draft_session_id
    and attachment.survey_version_id is null;
  return new;
end
$$;

create trigger bind_survey_attachments_after_version
after insert on app.survey_versions
for each row execute function app.bind_survey_attachments_to_version();

create function app.upload_survey_attachment(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_task_id uuid,
  p_draft_session_id uuid,
  p_upload_id uuid,
  p_file_name text,
  p_content_type text,
  p_quota_size_bytes integer,
  p_sha256 text,
  p_visibility text,
  p_file_base64 text,
  p_sanitized boolean,
  p_metadata_removed boolean
)
returns table (payload jsonb, error_code text)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_task app.survey_tasks%rowtype;
  v_attachment_id uuid := gen_random_uuid();
  v_bytes bytea := decode(p_file_base64, 'base64');
  v_file_count integer;
  v_total_bytes bigint;
  v_existing app.survey_attachments%rowtype;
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
    return query select null::jsonb, 'WEILU_SURVEY_NOT_FOUND'::text;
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
    return query select null::jsonb, 'WEILU_SURVEY_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  if v_task.status <> 'scheduled' then
    return query select null::jsonb, 'WEILU_SURVEY_STATE_INVALID'::text;
    return;
  end if;

  select attachment.* into v_existing
  from app.survey_attachments attachment
  where attachment.sandbox_id = p_sandbox_id
    and attachment.upload_id = p_upload_id;
  if found then
    if v_existing.task_id <> p_task_id
      or v_existing.draft_session_id <> p_draft_session_id
      or v_existing.file_name <> p_file_name
      or v_existing.content_type <> p_content_type
      or v_existing.quota_size_bytes <> p_quota_size_bytes
      or v_existing.sha256 <> p_sha256
      or v_existing.visibility <> p_visibility then
      return query select null::jsonb, 'WEILU_SURVEY_ATTACHMENT_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select app.survey_attachment_json(p_sandbox_id, v_existing.id), null::text;
    return;
  end if;

  perform 1 from app.demo_sandboxes sandbox
  where sandbox.id = p_sandbox_id
  for update;
  select count(*)::integer, coalesce(sum(attachment.quota_size_bytes), 0)
  into v_file_count, v_total_bytes
  from app.survey_attachments attachment
  where attachment.sandbox_id = p_sandbox_id;
  if v_file_count >= 20 or v_total_bytes + p_quota_size_bytes > 26214400 then
    return query select null::jsonb, 'WEILU_SURVEY_ATTACHMENT_QUOTA'::text;
    return;
  end if;

  insert into app.survey_attachments (
    sandbox_id, id, task_id, draft_session_id, upload_id, file_name, content_type,
    byte_length, quota_size_bytes, sha256, visibility, file_bytes,
    sanitized, metadata_removed, uploaded_by_identity_key
  ) values (
    p_sandbox_id,
    v_attachment_id,
    p_task_id,
    p_draft_session_id,
    p_upload_id,
    p_file_name,
    p_content_type,
    octet_length(v_bytes),
    p_quota_size_bytes,
    p_sha256,
    p_visibility,
    v_bytes,
    p_sanitized,
    p_metadata_removed,
    v_identity.identity_key
  );
  return query select app.survey_attachment_json(p_sandbox_id, v_attachment_id), null::text;
end
$$;

create function app.get_survey_attachment(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_attachment_id uuid
)
returns table (payload jsonb, file_base64 text)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity_key text;
  v_attachment app.survey_attachments%rowtype;
  v_customer_key text;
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
  select attachment.* into v_attachment
  from app.survey_attachments attachment
  where attachment.sandbox_id = p_sandbox_id
    and attachment.id = p_attachment_id;
  if not found then return; end if;
  select task.customer_key into strict v_customer_key
  from app.survey_tasks task
  where task.sandbox_id = p_sandbox_id
    and task.id = v_attachment.task_id;

  if v_identity_key in ('dispatch', 'supervisor', 'sales') then
    null;
  elsif v_identity_key = 'engineer' and exists (
    select 1
    from app.survey_assignments assignment
    join app.survey_engineers engineer
      on engineer.sandbox_id = assignment.sandbox_id
     and engineer.engineer_key = assignment.engineer_key
    where assignment.sandbox_id = p_sandbox_id
      and assignment.task_id = v_attachment.task_id
      and assignment.is_current
      and engineer.identity_key = v_identity_key
  ) then
    null;
  elsif v_attachment.visibility = 'customer'
    and v_attachment.survey_version_id is not null
    and exists (
    select 1
    from app.customer_portal_memberships membership
    join app.customer_portal_users portal_user
      on portal_user.sandbox_id = membership.sandbox_id
     and portal_user.id = membership.portal_user_id
    where membership.sandbox_id = p_sandbox_id
      and membership.customer_key = v_customer_key
      and membership.status = 'active'
      and portal_user.identity_key = v_identity_key
  ) then
    null;
  else
    return;
  end if;
  return query select
    app.survey_attachment_json(p_sandbox_id, p_attachment_id),
    encode(v_attachment.file_bytes, 'base64');
end
$$;

create function app.list_survey_attachments(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_task_id uuid
)
returns table (payload jsonb)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity_key text;
  v_customer_key text;
  v_customer_scope boolean := false;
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
  select task.customer_key into v_customer_key
  from app.survey_tasks task
  where task.sandbox_id = p_sandbox_id and task.id = p_task_id;
  if not found then
    raise exception using errcode = 'P0001', message = 'WEILU_SURVEY_NOT_FOUND';
  end if;
  if v_identity_key in ('dispatch', 'supervisor', 'sales') then
    null;
  elsif v_identity_key = 'engineer' and exists (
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
    null;
  elsif exists (
    select 1
    from app.customer_portal_memberships membership
    join app.customer_portal_users portal_user
      on portal_user.sandbox_id = membership.sandbox_id
     and portal_user.id = membership.portal_user_id
    where membership.sandbox_id = p_sandbox_id
      and membership.customer_key = v_customer_key
      and membership.status = 'active'
      and portal_user.identity_key = v_identity_key
  ) then
    v_customer_scope := true;
  else
    raise exception using errcode = 'P0001', message = 'WEILU_SURVEY_ACCESS_FORBIDDEN';
  end if;
  return query select jsonb_build_object(
    'attachments', coalesce(
      jsonb_agg(
        app.survey_attachment_json(attachment.sandbox_id, attachment.id)
        order by attachment.uploaded_at
      ) filter (
        where not v_customer_scope
          or (attachment.visibility = 'customer' and attachment.survey_version_id is not null)
      ),
      '[]'::jsonb
    )
  )
  from app.survey_attachments attachment
  where attachment.sandbox_id = p_sandbox_id
    and attachment.task_id = p_task_id;
end
$$;

create function app.remove_survey_attachment(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_attachment_id uuid,
  p_draft_session_id uuid
)
returns table (payload jsonb, error_code text)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity_key text;
  v_attachment app.survey_attachments%rowtype;
  v_payload jsonb;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  select session.current_identity_key into v_identity_key
  from app.sandbox_sessions session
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
  select attachment.* into v_attachment
  from app.survey_attachments attachment
  where attachment.sandbox_id = p_sandbox_id
    and attachment.id = p_attachment_id;
  if not found then
    return query select null::jsonb, 'WEILU_SURVEY_ATTACHMENT_NOT_FOUND'::text;
    return;
  end if;
  if v_attachment.survey_version_id is not null then
    return query select app.survey_attachment_json(p_sandbox_id, p_attachment_id), 'WEILU_SURVEY_ATTACHMENT_LOCKED'::text;
    return;
  end if;
  if v_attachment.draft_session_id <> p_draft_session_id
    or v_identity_key <> 'engineer'
    or not exists (
      select 1
      from app.survey_assignments assignment
      join app.survey_engineers engineer
        on engineer.sandbox_id = assignment.sandbox_id
       and engineer.engineer_key = assignment.engineer_key
      where assignment.sandbox_id = p_sandbox_id
        and assignment.task_id = v_attachment.task_id
        and assignment.is_current
        and engineer.identity_key = v_identity_key
    ) then
    return query select null::jsonb, 'WEILU_SURVEY_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  v_payload := app.survey_attachment_json(p_sandbox_id, p_attachment_id);
  delete from app.survey_attachments attachment
  where attachment.sandbox_id = p_sandbox_id and attachment.id = p_attachment_id;
  return query select v_payload, null::text;
end
$$;

revoke all on function app.upload_survey_attachment(uuid, text, integer, uuid, uuid, uuid, text, text, integer, text, text, text, boolean, boolean) from public;
revoke all on function app.get_survey_attachment(uuid, text, uuid) from public;
revoke all on function app.list_survey_attachments(uuid, text, uuid) from public;
revoke all on function app.remove_survey_attachment(uuid, text, integer, uuid, uuid) from public;

grant select, insert, update, delete on app.survey_attachments to weilu_app;
grant execute on function app.upload_survey_attachment(uuid, text, integer, uuid, uuid, uuid, text, text, integer, text, text, text, boolean, boolean) to weilu_app;
grant execute on function app.get_survey_attachment(uuid, text, uuid) to weilu_app;
grant execute on function app.list_survey_attachments(uuid, text, uuid) to weilu_app;
grant execute on function app.remove_survey_attachment(uuid, text, integer, uuid, uuid) to weilu_app;
