create table app.customer_portal_users (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  user_key text not null,
  display_name text not null,
  email text not null,
  identity_key text,
  created_at timestamptz not null default transaction_timestamp(),
  primary key (sandbox_id, id),
  constraint customer_portal_users_key_unique unique (sandbox_id, user_key),
  constraint customer_portal_users_identity_fk
    foreign key (sandbox_id, identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
    on delete cascade
);

create unique index customer_portal_users_email_unique
  on app.customer_portal_users (sandbox_id, lower(email));

create unique index customer_portal_users_identity_unique
  on app.customer_portal_users (sandbox_id, identity_key)
  where identity_key is not null;

create table app.customer_portal_memberships (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  portal_user_id uuid not null,
  customer_key text not null,
  membership_role text not null check (
    membership_role in ('customer_admin', 'customer_operator')
  ),
  status text not null default 'active' check (status in ('active', 'inactive')),
  version integer not null default 1 check (version > 0),
  activated_at timestamptz not null default transaction_timestamp(),
  deactivated_at timestamptz,
  deactivation_reason text,
  primary key (sandbox_id, id),
  constraint customer_portal_memberships_user_unique
    unique (sandbox_id, portal_user_id),
  constraint customer_portal_memberships_user_fk
    foreign key (sandbox_id, portal_user_id)
    references app.customer_portal_users (sandbox_id, id)
    on delete cascade,
  constraint customer_portal_memberships_customer_fk
    foreign key (sandbox_id, customer_key)
    references app.demo_customers (sandbox_id, customer_key)
    on delete cascade,
  constraint customer_portal_memberships_deactivation_check check (
    (status = 'active' and deactivated_at is null and deactivation_reason is null)
    or
    (status = 'inactive' and deactivated_at is not null and deactivation_reason is not null)
  )
);

create table app.customer_portal_invitations (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  customer_key text not null,
  invitee_name text not null,
  invitee_email text not null,
  membership_role text not null check (
    membership_role in ('customer_admin', 'customer_operator')
  ),
  invitation_kind text not null check (
    invitation_kind in ('initial_admin', 'member', 'recovery')
  ),
  status text not null default 'pending' check (
    status in ('pending', 'accepted', 'expired', 'revoked')
  ),
  token_hash text not null check (token_hash ~ '^[0-9a-f]{64}$'),
  invited_by_identity_key text not null,
  reason text,
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default transaction_timestamp(),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  revoked_at timestamptz,
  primary key (sandbox_id, id),
  constraint customer_portal_invitations_customer_fk
    foreign key (sandbox_id, customer_key)
    references app.demo_customers (sandbox_id, customer_key)
    on delete cascade,
  constraint customer_portal_invitations_inviter_fk
    foreign key (sandbox_id, invited_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint customer_portal_invitations_expiry_check check (
    expires_at = created_at + interval '24 hours'
  ),
  constraint customer_portal_invitations_terminal_check check (
    (status = 'pending' and accepted_at is null and revoked_at is null)
    or (status = 'accepted' and accepted_at is not null and revoked_at is null)
    or (status = 'expired' and accepted_at is null and revoked_at is null)
    or (status = 'revoked' and accepted_at is null and revoked_at is not null)
  )
);

create unique index customer_portal_invitations_pending_email_unique
  on app.customer_portal_invitations (sandbox_id, lower(invitee_email))
  where status = 'pending';

create unique index customer_portal_invitations_token_unique
  on app.customer_portal_invitations (sandbox_id, token_hash);

create table app.customer_portal_command_records (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  idempotency_key uuid not null,
  command_key text not null,
  payload_snapshot jsonb not null,
  result_snapshot jsonb not null,
  completed_at timestamptz not null default transaction_timestamp(),
  primary key (sandbox_id, idempotency_key)
);

create table app.customer_portal_invitation_accept_rate_limits (
  sandbox_id uuid primary key references app.demo_sandboxes (id) on delete cascade,
  window_started_at timestamptz not null,
  request_count integer not null check (request_count >= 0)
);

create table app.customer_portal_timeline_events (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  customer_key text not null,
  object_type text not null check (object_type in ('invitation', 'membership')),
  object_id uuid not null,
  event_key text not null,
  summary text not null,
  actor_key text not null,
  occurred_at timestamptz not null default transaction_timestamp(),
  primary key (sandbox_id, id),
  constraint customer_portal_timeline_customer_fk
    foreign key (sandbox_id, customer_key)
    references app.demo_customers (sandbox_id, customer_key)
    on delete cascade
);

create table app.customer_portal_audit_events (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  object_type text not null check (object_type in ('invitation', 'membership')),
  object_id uuid not null,
  identity_key text,
  actor_label text not null,
  role_snapshot text not null,
  action_key text not null,
  outcome text not null check (outcome in ('allowed', 'denied')),
  reason text,
  safe_metadata jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default transaction_timestamp(),
  primary key (sandbox_id, id),
  constraint customer_portal_audit_identity_fk
    foreign key (sandbox_id, identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
);

alter table app.customer_portal_users enable row level security;
alter table app.customer_portal_users force row level security;
alter table app.customer_portal_memberships enable row level security;
alter table app.customer_portal_memberships force row level security;
alter table app.customer_portal_invitations enable row level security;
alter table app.customer_portal_invitations force row level security;
alter table app.customer_portal_command_records enable row level security;
alter table app.customer_portal_command_records force row level security;
alter table app.customer_portal_invitation_accept_rate_limits enable row level security;
alter table app.customer_portal_invitation_accept_rate_limits force row level security;
alter table app.customer_portal_timeline_events enable row level security;
alter table app.customer_portal_timeline_events force row level security;
alter table app.customer_portal_audit_events enable row level security;
alter table app.customer_portal_audit_events force row level security;

create policy customer_portal_users_current_sandbox on app.customer_portal_users
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create policy customer_portal_memberships_current_sandbox on app.customer_portal_memberships
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create policy customer_portal_invitations_current_sandbox on app.customer_portal_invitations
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create policy customer_portal_command_records_current_sandbox on app.customer_portal_command_records
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create policy customer_portal_invitation_accept_rate_limits_current_sandbox
  on app.customer_portal_invitation_accept_rate_limits
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create policy customer_portal_timeline_events_current_sandbox on app.customer_portal_timeline_events
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create policy customer_portal_audit_events_current_sandbox on app.customer_portal_audit_events
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create function app.seed_customer_portal_memberships(p_sandbox_id uuid)
returns void
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);

  insert into app.customer_portal_users (
    sandbox_id, id, user_key, display_name, email, identity_key
  ) values
    (
      p_sandbox_id,
      app.demo_seed_uuid(p_sandbox_id, 'portal-user-zhou-lan'),
      'zhou-lan',
      '周岚',
      'zhou.lan@example.invalid',
      'customer_admin'
    ),
    (
      p_sandbox_id,
      app.demo_seed_uuid(p_sandbox_id, 'portal-user-tang-wei'),
      'tang-wei',
      '唐唯',
      'tang.wei@example.invalid',
      'customer_operator'
    )
  on conflict on constraint customer_portal_users_key_unique do nothing;

  insert into app.customer_portal_memberships (
    sandbox_id, id, portal_user_id, customer_key, membership_role, status
  ) values
    (
      p_sandbox_id,
      app.demo_seed_uuid(p_sandbox_id, 'portal-membership-zhou-lan'),
      app.demo_seed_uuid(p_sandbox_id, 'portal-user-zhou-lan'),
      'qingcheng-yunqili',
      'customer_admin',
      'active'
    ),
    (
      p_sandbox_id,
      app.demo_seed_uuid(p_sandbox_id, 'portal-membership-tang-wei'),
      app.demo_seed_uuid(p_sandbox_id, 'portal-user-tang-wei'),
      'qingcheng-yunqili',
      'customer_operator',
      'active'
    )
  on conflict on constraint customer_portal_memberships_user_unique do nothing;

  insert into app.customer_portal_invitations (
    sandbox_id,
    id,
    customer_key,
    invitee_name,
    invitee_email,
    membership_role,
    invitation_kind,
    status,
    token_hash,
    invited_by_identity_key,
    created_at,
    expires_at,
    accepted_at,
    revoked_at,
    version
  )
  select
    p_sandbox_id,
    seeded.id,
    'qingcheng-yunqili',
    seeded.invitee_name,
    seeded.invitee_email,
    'customer_operator',
    'member',
    seeded.status,
    md5(p_sandbox_id::text || seeded.token_seed) ||
      md5(p_sandbox_id::text || seeded.token_seed || ':second-half'),
    'customer_admin',
    sandbox.created_at + seeded.created_offset,
    sandbox.created_at + seeded.expiry_offset,
    case
      when seeded.status = 'accepted' then sandbox.created_at + interval '3 hours'
      else null
    end,
    case
      when seeded.status = 'revoked' then sandbox.created_at - interval '23 hours'
      else null
    end,
    case when seeded.status = 'accepted' then 2 else 1 end
  from app.demo_sandboxes sandbox
  cross join (
    values
      (
        app.demo_seed_uuid(p_sandbox_id, 'portal-invitation-tang-wei'),
        '唐唯',
        'tang.wei@example.invalid',
        'accepted',
        ':accepted-portal-invitation',
        interval '2 hours',
        interval '26 hours'
      ),
      (
        app.demo_seed_uuid(p_sandbox_id, 'portal-invitation-expired'),
        '陆舟',
        'lu.zhou@example.invalid',
        'expired',
        ':expired-portal-invitation',
        interval '-50 hours',
        interval '-26 hours'
      ),
      (
        app.demo_seed_uuid(p_sandbox_id, 'portal-invitation-revoked'),
        '顾遥',
        'gu.yao@example.invalid',
        'revoked',
        ':revoked-portal-invitation',
        interval '-24 hours',
        interval '0 hours'
      )
  ) as seeded(
    id,
    invitee_name,
    invitee_email,
    status,
    token_seed,
    created_offset,
    expiry_offset
  )
  where sandbox.id = p_sandbox_id
  on conflict (sandbox_id, id) do nothing;
end
$$;

create function app.seed_customer_portal_memberships_after_customer()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  if new.customer_key = 'qingcheng-yunqili' then
    perform app.seed_customer_portal_memberships(new.sandbox_id);
  end if;
  return new;
end
$$;

create trigger seed_customer_portal_memberships_after_customer
after insert on app.demo_customers
for each row
execute function app.seed_customer_portal_memberships_after_customer();

create function app.provision_demo_sandbox_v7(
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
  from app.provision_demo_sandbox_v6(
    p_sandbox_id,
    p_request_id,
    p_session_token_hash,
    p_mode
  );

  perform app.seed_customer_portal_memberships(p_sandbox_id);

  return query select
    v_base.sandbox_id,
    v_base.generation,
    v_base.created_at,
    v_base.expires_at,
    v_base.tour_entry,
    v_base.replayed,
    v_base.identity_key,
    v_base.display_name,
    v_base.role_key,
    v_base.scope_label,
    v_base.responsibility,
    v_base.default_screen,
    v_base.identity_revision,
    v_base.available_identities,
    v_base.seed_snapshot,
    v_base.journey_snapshot;
end
$$;

create function app.customer_portal_invitation_json(
  p_sandbox_id uuid,
  p_invitation_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'id', invitation.id,
    'customerKey', invitation.customer_key,
    'inviteeName', invitation.invitee_name,
    'inviteeEmail', invitation.invitee_email,
    'membershipRole', invitation.membership_role,
    'invitationKind', invitation.invitation_kind,
    'status', case
      when invitation.status = 'pending' and invitation.expires_at <= transaction_timestamp()
        then 'expired'
      else invitation.status
    end,
    'version', invitation.version,
    'reason', invitation.reason,
    'createdAt', invitation.created_at,
    'expiresAt', invitation.expires_at,
    'acceptedAt', invitation.accepted_at,
    'revokedAt', invitation.revoked_at,
    'tokenVisible', false,
    'invitedBy', jsonb_build_object(
      'identityKey', inviter.identity_key,
      'displayName', inviter.display_name,
      'role', inviter.role_key
    )
  )
  from app.customer_portal_invitations invitation
  join app.sandbox_role_presets inviter
    on inviter.sandbox_id = invitation.sandbox_id
   and inviter.identity_key = invitation.invited_by_identity_key
  where invitation.sandbox_id = p_sandbox_id
    and invitation.id = p_invitation_id
$$;

create function app.record_customer_portal_denial(
  p_sandbox_id uuid,
  p_object_type text,
  p_object_id uuid,
  p_identity_key text,
  p_actor_label text,
  p_role_snapshot text,
  p_action_key text,
  p_reason text,
  p_safe_metadata jsonb
)
returns void
language sql
volatile
security invoker
set search_path = app, pg_temp
as $$
  insert into app.customer_portal_audit_events (
    sandbox_id,
    object_type,
    object_id,
    identity_key,
    actor_label,
    role_snapshot,
    action_key,
    outcome,
    reason,
    safe_metadata
  ) values (
    p_sandbox_id,
    p_object_type,
    p_object_id,
    p_identity_key,
    p_actor_label,
    p_role_snapshot,
    p_action_key,
    'denied',
    p_reason,
    p_safe_metadata
  )
$$;

create function app.consume_customer_portal_invitation_accept_permit(
  p_sandbox_id uuid,
  p_max_requests integer,
  p_window_ms integer
)
returns table (
  allowed boolean,
  retry_after_seconds integer
)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_limit app.customer_portal_invitation_accept_rate_limits%rowtype;
  v_now timestamptz := clock_timestamp();
  v_window interval;
begin
  if p_max_requests < 1 or p_window_ms < 1 then
    raise exception using errcode = '22023', message = 'WEILU_INVALID_RATE_LIMIT_CONFIG';
  end if;

  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  if not exists (
    select 1
    from app.demo_sandboxes sandbox
    where sandbox.id = p_sandbox_id
      and sandbox.superseded_at is null
      and sandbox.expires_at > transaction_timestamp()
  ) then
    raise exception using errcode = 'P0001', message = 'WEILU_SANDBOX_NOT_FOUND';
  end if;

  v_window := p_window_ms * interval '1 millisecond';
  insert into app.customer_portal_invitation_accept_rate_limits (
    sandbox_id,
    window_started_at,
    request_count
  ) values (
    p_sandbox_id,
    v_now,
    0
  ) on conflict on constraint customer_portal_invitation_accept_rate_limits_pkey do nothing;

  select rate_limit.* into strict v_limit
  from app.customer_portal_invitation_accept_rate_limits rate_limit
  where rate_limit.sandbox_id = p_sandbox_id
  for update;

  if v_now >= v_limit.window_started_at + v_window then
    update app.customer_portal_invitation_accept_rate_limits rate_limit
    set window_started_at = v_now, request_count = 1
    where rate_limit.sandbox_id = p_sandbox_id;
    return query select true, 0;
    return;
  end if;

  if v_limit.request_count < p_max_requests then
    update app.customer_portal_invitation_accept_rate_limits rate_limit
    set request_count = rate_limit.request_count + 1
    where rate_limit.sandbox_id = p_sandbox_id;
    return query select true, 0;
    return;
  end if;

  return query
  select
    false,
    greatest(
      1,
      ceil(extract(epoch from (v_limit.window_started_at + v_window - v_now)))::integer
    );
end
$$;

create function app.record_customer_portal_invitation_acceptance_denial(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_customer_key text,
  p_token_hash text
)
returns void
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_invitation app.customer_portal_invitations%rowtype;
  v_object_id uuid := gen_random_uuid();
  v_invitation_matched boolean := false;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);

  select identity.* into v_identity
  from app.sandbox_sessions session
  join app.sandbox_role_presets identity
    on identity.sandbox_id = session.sandbox_id
   and identity.identity_key = session.current_identity_key
  where session.sandbox_id = p_sandbox_id
    and session.token_hash = p_session_token_hash
    and session.expires_at > transaction_timestamp();

  if not found then
    raise exception using errcode = 'P0001', message = 'WEILU_SANDBOX_SESSION_INVALID';
  end if;

  select invitation.* into v_invitation
  from app.customer_portal_invitations invitation
  where invitation.sandbox_id = p_sandbox_id
    and invitation.customer_key = p_customer_key
    and invitation.token_hash = p_token_hash;

  if found then
    v_object_id := v_invitation.id;
    v_invitation_matched := true;
  end if;

  perform app.record_customer_portal_denial(
    p_sandbox_id,
    'invitation',
    v_object_id,
    v_identity.identity_key,
    v_identity.display_name,
    v_identity.role_key,
    'accept-portal-invitation',
    'service_identity_cannot_accept_invitation',
    jsonb_build_object(
      'customerKey', p_customer_key,
      'invitationMatched', v_invitation_matched,
      'tokenVisible', false
    )
  );
end
$$;

create function app.expire_customer_portal_invitations(
  p_sandbox_id uuid,
  p_customer_key text,
  p_occurred_at timestamptz
)
returns integer
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_invitation app.customer_portal_invitations%rowtype;
  v_expired_count integer := 0;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);

  for v_invitation in
    update app.customer_portal_invitations invitation
    set status = 'expired', version = invitation.version + 1
    where invitation.sandbox_id = p_sandbox_id
      and invitation.customer_key = p_customer_key
      and invitation.status = 'pending'
      and invitation.expires_at <= p_occurred_at
    returning invitation.*
  loop
    insert into app.customer_portal_timeline_events (
      sandbox_id,
      customer_key,
      object_type,
      object_id,
      event_key,
      summary,
      actor_key,
      occurred_at
    ) values (
      p_sandbox_id,
      p_customer_key,
      'invitation',
      v_invitation.id,
      'portal-invitation-expired',
      format('%s的门户邀请已过期', v_invitation.invitee_name),
      'system',
      p_occurred_at
    );

    insert into app.customer_portal_audit_events (
      sandbox_id,
      object_type,
      object_id,
      identity_key,
      actor_label,
      role_snapshot,
      action_key,
      outcome,
      safe_metadata,
      occurred_at
    ) values (
      p_sandbox_id,
      'invitation',
      v_invitation.id,
      null,
      '服务端规则',
      '系统规则',
      'expire-portal-invitation',
      'allowed',
      jsonb_build_object(
        'customerKey', p_customer_key,
        'invitationKind', v_invitation.invitation_kind,
        'tokenVisible', false
      ),
      p_occurred_at
    );

    v_expired_count := v_expired_count + 1;
  end loop;

  return v_expired_count;
end
$$;

create function app.advance_due_customer_portal_invitations(
  p_as_of timestamptz
)
returns integer
language plpgsql
security definer
set search_path = app, pg_temp
set row_security = off
as $$
declare
  v_customer record;
  v_expired_count integer := 0;
  v_as_of timestamptz := least(p_as_of, clock_timestamp());
begin
  for v_customer in
    select invitation.sandbox_id, invitation.customer_key
    from app.customer_portal_invitations invitation
    where invitation.status = 'pending'
      and invitation.expires_at <= v_as_of
    group by invitation.sandbox_id, invitation.customer_key
    order by min(invitation.expires_at), invitation.sandbox_id, invitation.customer_key
    limit 100
  loop
    v_expired_count := v_expired_count + app.expire_customer_portal_invitations(
      v_customer.sandbox_id,
      v_customer.customer_key,
      v_as_of
    );
  end loop;

  return v_expired_count;
end
$$;

create function app.create_customer_portal_invitation(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_customer_key text,
  p_idempotency_key uuid,
  p_invitee_name text,
  p_invitee_email text,
  p_reason text,
  p_token_hash text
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
  v_existing app.customer_portal_command_records%rowtype;
  v_payload jsonb;
  v_invitation_id uuid := gen_random_uuid();
  v_invitation_kind text;
  v_membership_role text;
  v_reason text := nullif(btrim(p_reason), '');
  v_result jsonb;
  v_completed_at timestamptz := transaction_timestamp();
  v_active_admins integer;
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

  v_payload := jsonb_build_object(
    'customerKey', p_customer_key,
    'inviteeName', btrim(p_invitee_name),
    'inviteeEmail', lower(btrim(p_invitee_email)),
    'reason', v_reason
  );

  select command.* into v_existing
  from app.customer_portal_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;

  if found then
    if v_existing.command_key <> 'create-portal-invitation'
      or v_existing.payload_snapshot <> v_payload then
      perform app.record_customer_portal_denial(
        p_sandbox_id,
        'invitation',
        v_invitation_id,
        v_identity.identity_key,
        v_identity.display_name,
        v_identity.role_key,
        'create-portal-invitation',
        'idempotency_payload_mismatch',
        jsonb_build_object('customerKey', p_customer_key, 'tokenVisible', false)
      );
      return query select null::jsonb, false, v_completed_at, 'WEILU_PORTAL_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true, v_existing.completed_at, null::text;
    return;
  end if;

  if not exists (
    select 1 from app.crm_customer_profiles profile
    where profile.sandbox_id = p_sandbox_id
      and profile.customer_key = p_customer_key
  ) then
    raise exception using errcode = 'P0001', message = 'WEILU_PORTAL_CUSTOMER_NOT_FOUND';
  end if;

  perform app.expire_customer_portal_invitations(
    p_sandbox_id,
    p_customer_key,
    v_completed_at
  );

  select count(*)::integer into v_active_admins
  from app.customer_portal_memberships membership
  where membership.sandbox_id = p_sandbox_id
    and membership.customer_key = p_customer_key
    and membership.membership_role = 'customer_admin'
    and membership.status = 'active';

  if v_identity.identity_key = 'sales' then
    if v_active_admins > 0 then
      perform app.record_customer_portal_denial(
        p_sandbox_id,
        'invitation',
        v_invitation_id,
        v_identity.identity_key,
        v_identity.display_name,
        v_identity.role_key,
        'create-portal-invitation',
        'initial_administrator_exists',
        jsonb_build_object('customerKey', p_customer_key, 'tokenVisible', false)
      );
      return query select null::jsonb, false, v_completed_at, 'WEILU_INITIAL_ADMIN_EXISTS'::text;
      return;
    end if;
    v_invitation_kind := 'initial_admin';
    v_membership_role := 'customer_admin';
    v_reason := null;
  elsif v_identity.identity_key = 'customer_admin' then
    if not exists (
      select 1
      from app.customer_portal_memberships membership
      join app.customer_portal_users portal_user
        on portal_user.sandbox_id = membership.sandbox_id
       and portal_user.id = membership.portal_user_id
      where membership.sandbox_id = p_sandbox_id
        and membership.customer_key = p_customer_key
        and membership.membership_role = 'customer_admin'
        and membership.status = 'active'
        and portal_user.identity_key = v_identity.identity_key
    ) then
      perform app.record_customer_portal_denial(
        p_sandbox_id,
        'invitation',
        v_invitation_id,
        v_identity.identity_key,
        v_identity.display_name,
        v_identity.role_key,
        'create-portal-invitation',
        'portal_access_forbidden',
        jsonb_build_object('customerKey', p_customer_key, 'tokenVisible', false)
      );
      return query select null::jsonb, false, v_completed_at, 'WEILU_PORTAL_ACCESS_FORBIDDEN'::text;
      return;
    end if;
    v_invitation_kind := 'member';
    v_membership_role := 'customer_operator';
    v_reason := null;
  elsif v_identity.identity_key = 'supervisor' then
    if v_active_admins <> 1 or v_reason is null then
      perform app.record_customer_portal_denial(
        p_sandbox_id,
        'invitation',
        v_invitation_id,
        v_identity.identity_key,
        v_identity.display_name,
        v_identity.role_key,
        'create-portal-invitation',
        'recovery_invitation_invalid',
        jsonb_build_object('customerKey', p_customer_key, 'tokenVisible', false)
      );
      return query select null::jsonb, false, v_completed_at, 'WEILU_RECOVERY_INVITATION_INVALID'::text;
      return;
    end if;
    v_invitation_kind := 'recovery';
    v_membership_role := 'customer_admin';
  else
    perform app.record_customer_portal_denial(
      p_sandbox_id,
      'invitation',
      v_invitation_id,
      v_identity.identity_key,
      v_identity.display_name,
      v_identity.role_key,
      'create-portal-invitation',
      'portal_access_forbidden',
      jsonb_build_object('customerKey', p_customer_key, 'tokenVisible', false)
    );
    return query select null::jsonb, false, v_completed_at, 'WEILU_PORTAL_ACCESS_FORBIDDEN'::text;
    return;
  end if;

  if exists (
    select 1
    from app.customer_portal_users portal_user
    join app.customer_portal_memberships membership
      on membership.sandbox_id = portal_user.sandbox_id
     and membership.portal_user_id = portal_user.id
    where portal_user.sandbox_id = p_sandbox_id
      and lower(portal_user.email) = lower(btrim(p_invitee_email))
  ) then
    perform app.record_customer_portal_denial(
      p_sandbox_id,
      'invitation',
      v_invitation_id,
      v_identity.identity_key,
      v_identity.display_name,
      v_identity.role_key,
      'create-portal-invitation',
      'portal_user_already_assigned',
      jsonb_build_object('customerKey', p_customer_key, 'tokenVisible', false)
    );
    return query select null::jsonb, false, v_completed_at, 'WEILU_PORTAL_USER_ALREADY_ASSIGNED'::text;
    return;
  end if;

  insert into app.customer_portal_invitations (
    sandbox_id,
    id,
    customer_key,
    invitee_name,
    invitee_email,
    membership_role,
    invitation_kind,
    token_hash,
    invited_by_identity_key,
    reason,
    created_at,
    expires_at
  ) values (
    p_sandbox_id,
    v_invitation_id,
    p_customer_key,
    btrim(p_invitee_name),
    lower(btrim(p_invitee_email)),
    v_membership_role,
    v_invitation_kind,
    p_token_hash,
    v_identity.identity_key,
    v_reason,
    v_completed_at,
    v_completed_at + interval '24 hours'
  );

  v_result := app.customer_portal_invitation_json(p_sandbox_id, v_invitation_id);

  insert into app.customer_portal_timeline_events (
    sandbox_id, customer_key, object_type, object_id, event_key, summary, actor_key, occurred_at
  ) values (
    p_sandbox_id,
    p_customer_key,
    'invitation',
    v_invitation_id,
    'portal-invitation-created',
    format('%s门户邀请已发出，二十四小时内有效', btrim(p_invitee_name)),
    v_identity.identity_key,
    v_completed_at
  );

  insert into app.customer_portal_audit_events (
    sandbox_id,
    object_type,
    object_id,
    identity_key,
    actor_label,
    role_snapshot,
    action_key,
    outcome,
    reason,
    safe_metadata,
    occurred_at
  ) values (
    p_sandbox_id,
    'invitation',
    v_invitation_id,
    v_identity.identity_key,
    v_identity.display_name,
    v_identity.role_key,
    'create-portal-invitation',
    'allowed',
    v_reason,
    jsonb_build_object(
      'customerKey', p_customer_key,
      'invitationKind', v_invitation_kind,
      'membershipRole', v_membership_role,
      'expiresAt', v_completed_at + interval '24 hours',
      'tokenVisible', false
    ),
    v_completed_at
  );

  insert into app.customer_portal_command_records (
    sandbox_id,
    idempotency_key,
    command_key,
    payload_snapshot,
    result_snapshot,
    completed_at
  ) values (
    p_sandbox_id,
    p_idempotency_key,
    'create-portal-invitation',
    v_payload,
    v_result,
    v_completed_at
  );

  return query select v_result, false, v_completed_at, null::text;
end
$$;

create function app.customer_portal_membership_json(
  p_sandbox_id uuid,
  p_membership_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'id', membership.id,
    'customerKey', membership.customer_key,
    'displayName', portal_user.display_name,
    'email', portal_user.email,
    'membershipRole', membership.membership_role,
    'status', membership.status,
    'version', membership.version,
    'activatedAt', membership.activated_at,
    'deactivatedAt', membership.deactivated_at,
    'deactivationReason', membership.deactivation_reason
  )
  from app.customer_portal_memberships membership
  join app.customer_portal_users portal_user
    on portal_user.sandbox_id = membership.sandbox_id
   and portal_user.id = membership.portal_user_id
  where membership.sandbox_id = p_sandbox_id
    and membership.id = p_membership_id
$$;

create function app.accept_customer_portal_invitation(
  p_sandbox_id uuid,
  p_customer_key text,
  p_idempotency_key uuid,
  p_token_hash text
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
  v_invitation app.customer_portal_invitations%rowtype;
  v_existing app.customer_portal_command_records%rowtype;
  v_portal_user app.customer_portal_users%rowtype;
  v_existing_membership app.customer_portal_memberships%rowtype;
  v_membership_id uuid := gen_random_uuid();
  v_payload jsonb;
  v_result jsonb;
  v_completed_at timestamptz := transaction_timestamp();
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  perform app.expire_customer_portal_invitations(
    p_sandbox_id,
    p_customer_key,
    v_completed_at
  );

  select invitation.* into v_invitation
  from app.customer_portal_invitations invitation
  where invitation.sandbox_id = p_sandbox_id
    and invitation.customer_key = p_customer_key
    and invitation.token_hash = p_token_hash
  for update;

  if not found then
    return query select null::jsonb, false, v_completed_at, 'WEILU_PORTAL_INVITATION_NOT_FOUND'::text;
    return;
  end if;

  v_payload := jsonb_build_object(
    'customerKey', p_customer_key,
    'invitationId', v_invitation.id
  );

  select command.* into v_existing
  from app.customer_portal_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;

  if found then
    if v_existing.command_key <> 'accept-portal-invitation'
      or v_existing.payload_snapshot <> v_payload then
      return query select null::jsonb, false, v_completed_at, 'WEILU_PORTAL_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true, v_existing.completed_at, null::text;
    return;
  end if;

  if v_invitation.status = 'expired' then
    return query select null::jsonb, false, v_completed_at, 'WEILU_PORTAL_INVITATION_EXPIRED'::text;
    return;
  end if;
  if v_invitation.status = 'revoked' then
    return query select null::jsonb, false, v_completed_at, 'WEILU_PORTAL_INVITATION_REVOKED'::text;
    return;
  end if;
  if v_invitation.status = 'accepted' then
    return query select null::jsonb, false, v_completed_at, 'WEILU_PORTAL_INVITATION_ACCEPTED'::text;
    return;
  end if;

  select portal_user.* into v_portal_user
  from app.customer_portal_users portal_user
  where portal_user.sandbox_id = p_sandbox_id
    and lower(portal_user.email) = lower(v_invitation.invitee_email)
  for update;

  if found then
    select membership.* into v_existing_membership
    from app.customer_portal_memberships membership
    where membership.sandbox_id = p_sandbox_id
      and membership.portal_user_id = v_portal_user.id;
    if found then
      return query select null::jsonb, false, v_completed_at, 'WEILU_PORTAL_USER_ALREADY_ASSIGNED'::text;
      return;
    end if;
  else
    insert into app.customer_portal_users (
      sandbox_id, id, user_key, display_name, email, identity_key, created_at
    ) values (
      p_sandbox_id,
      gen_random_uuid(),
      'invited-' || replace(v_invitation.id::text, '-', ''),
      v_invitation.invitee_name,
      lower(v_invitation.invitee_email),
      null,
      v_completed_at
    )
    returning * into v_portal_user;
  end if;

  insert into app.customer_portal_memberships (
    sandbox_id,
    id,
    portal_user_id,
    customer_key,
    membership_role,
    status,
    activated_at
  ) values (
    p_sandbox_id,
    v_membership_id,
    v_portal_user.id,
    p_customer_key,
    v_invitation.membership_role,
    'active',
    v_completed_at
  );

  update app.customer_portal_invitations invitation
  set
    status = 'accepted',
    version = invitation.version + 1,
    accepted_at = v_completed_at
  where invitation.sandbox_id = p_sandbox_id
    and invitation.id = v_invitation.id;

  v_result := jsonb_build_object(
    'invitation', app.customer_portal_invitation_json(p_sandbox_id, v_invitation.id),
    'membership', app.customer_portal_membership_json(p_sandbox_id, v_membership_id)
  );

  insert into app.customer_portal_timeline_events (
    sandbox_id, customer_key, object_type, object_id, event_key, summary, actor_key, occurred_at
  ) values (
    p_sandbox_id,
    p_customer_key,
    'membership',
    v_membership_id,
    'portal-invitation-accepted',
    format('%s已接受门户邀请并成为客户成员', v_invitation.invitee_name),
    'invited:' || v_portal_user.user_key,
    v_completed_at
  );

  insert into app.customer_portal_audit_events (
    sandbox_id,
    object_type,
    object_id,
    identity_key,
    actor_label,
    role_snapshot,
    action_key,
    outcome,
    safe_metadata,
    occurred_at
  ) values (
    p_sandbox_id,
    'membership',
    v_membership_id,
    null,
    v_invitation.invitee_name,
    case v_invitation.membership_role
      when 'customer_admin' then '受邀客户管理员'
      else '受邀客户操作员'
    end,
    'accept-portal-invitation',
    'allowed',
    jsonb_build_object(
      'customerKey', p_customer_key,
      'invitationId', v_invitation.id,
      'membershipRole', v_invitation.membership_role,
      'tokenVisible', false
    ),
    v_completed_at
  );

  insert into app.customer_portal_command_records (
    sandbox_id, idempotency_key, command_key, payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id,
    p_idempotency_key,
    'accept-portal-invitation',
    v_payload,
    v_result,
    v_completed_at
  );

  return query select v_result, false, v_completed_at, null::text;
end
$$;

create function app.revoke_customer_portal_invitation(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_customer_key text,
  p_invitation_id uuid,
  p_expected_version integer,
  p_idempotency_key uuid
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
  v_invitation app.customer_portal_invitations%rowtype;
  v_existing app.customer_portal_command_records%rowtype;
  v_payload jsonb;
  v_result jsonb;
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

  v_payload := jsonb_build_object(
    'customerKey', p_customer_key,
    'invitationId', p_invitation_id,
    'expectedVersion', p_expected_version
  );

  select command.* into v_existing
  from app.customer_portal_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;

  if found then
    if v_existing.command_key <> 'revoke-portal-invitation'
      or v_existing.payload_snapshot <> v_payload then
      perform app.record_customer_portal_denial(
        p_sandbox_id,
        'invitation',
        p_invitation_id,
        v_identity.identity_key,
        v_identity.display_name,
        v_identity.role_key,
        'revoke-portal-invitation',
        'idempotency_payload_mismatch',
        jsonb_build_object('customerKey', p_customer_key, 'tokenVisible', false)
      );
      return query select null::jsonb, false, v_completed_at, 'WEILU_PORTAL_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true, v_existing.completed_at, null::text;
    return;
  end if;

  perform app.expire_customer_portal_invitations(
    p_sandbox_id,
    p_customer_key,
    v_completed_at
  );

  select invitation.* into v_invitation
  from app.customer_portal_invitations invitation
  where invitation.sandbox_id = p_sandbox_id
    and invitation.customer_key = p_customer_key
    and invitation.id = p_invitation_id
  for update;

  if not found then
    return query select null::jsonb, false, v_completed_at, 'WEILU_PORTAL_INVITATION_NOT_FOUND'::text;
    return;
  end if;

  if not (
    (v_identity.identity_key = 'sales' and v_invitation.invitation_kind = 'initial_admin')
    or (v_identity.identity_key = 'supervisor' and v_invitation.invitation_kind = 'recovery')
    or (
      v_identity.identity_key = 'customer_admin'
      and v_invitation.invitation_kind = 'member'
      and exists (
        select 1
        from app.customer_portal_memberships membership
        join app.customer_portal_users portal_user
          on portal_user.sandbox_id = membership.sandbox_id
         and portal_user.id = membership.portal_user_id
        where membership.sandbox_id = p_sandbox_id
          and membership.customer_key = p_customer_key
          and membership.membership_role = 'customer_admin'
          and membership.status = 'active'
          and portal_user.identity_key = v_identity.identity_key
      )
    )
  ) then
    perform app.record_customer_portal_denial(
      p_sandbox_id,
      'invitation',
      p_invitation_id,
      v_identity.identity_key,
      v_identity.display_name,
      v_identity.role_key,
      'revoke-portal-invitation',
      'portal_access_forbidden',
      jsonb_build_object('customerKey', p_customer_key, 'tokenVisible', false)
    );
    return query select null::jsonb, false, v_completed_at, 'WEILU_PORTAL_ACCESS_FORBIDDEN'::text;
    return;
  end if;

  if v_invitation.status <> 'pending' then
    return query select null::jsonb, false, v_completed_at,
      case v_invitation.status
        when 'expired' then 'WEILU_PORTAL_INVITATION_EXPIRED'
        when 'accepted' then 'WEILU_PORTAL_INVITATION_ACCEPTED'
        else 'WEILU_PORTAL_INVITATION_REVOKED'
      end::text;
    return;
  end if;
  if v_invitation.version <> p_expected_version then
    perform app.record_customer_portal_denial(
      p_sandbox_id,
      'invitation',
      p_invitation_id,
      v_identity.identity_key,
      v_identity.display_name,
      v_identity.role_key,
      'revoke-portal-invitation',
      'version_conflict',
      jsonb_build_object('customerKey', p_customer_key, 'tokenVisible', false)
    );
    return query select null::jsonb, false, v_completed_at, 'WEILU_OBJECT_VERSION_MISMATCH'::text;
    return;
  end if;

  update app.customer_portal_invitations invitation
  set
    status = 'revoked',
    version = invitation.version + 1,
    revoked_at = v_completed_at
  where invitation.sandbox_id = p_sandbox_id and invitation.id = p_invitation_id;

  v_result := app.customer_portal_invitation_json(p_sandbox_id, p_invitation_id);

  insert into app.customer_portal_timeline_events (
    sandbox_id, customer_key, object_type, object_id, event_key, summary, actor_key, occurred_at
  ) values (
    p_sandbox_id,
    p_customer_key,
    'invitation',
    p_invitation_id,
    'portal-invitation-revoked',
    format('%s的待接受门户邀请已撤销', v_invitation.invitee_name),
    v_identity.identity_key,
    v_completed_at
  );

  insert into app.customer_portal_audit_events (
    sandbox_id, object_type, object_id, identity_key, actor_label,
    role_snapshot, action_key, outcome, safe_metadata, occurred_at
  ) values (
    p_sandbox_id,
    'invitation',
    p_invitation_id,
    v_identity.identity_key,
    v_identity.display_name,
    v_identity.role_key,
    'revoke-portal-invitation',
    'allowed',
    jsonb_build_object(
      'customerKey', p_customer_key,
      'invitationKind', v_invitation.invitation_kind,
      'tokenVisible', false
    ),
    v_completed_at
  );

  insert into app.customer_portal_command_records (
    sandbox_id, idempotency_key, command_key, payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id,
    p_idempotency_key,
    'revoke-portal-invitation',
    v_payload,
    v_result,
    v_completed_at
  );

  return query select v_result, false, v_completed_at, null::text;
end
$$;

create function app.get_customer_portal_access(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_customer_key text
)
returns table (access jsonb)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_customer app.demo_customers%rowtype;
  v_active_admins integer;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);

  select identity.* into v_identity
  from app.sandbox_sessions session
  join app.sandbox_role_presets identity
    on identity.sandbox_id = session.sandbox_id
   and identity.identity_key = session.current_identity_key
  where session.sandbox_id = p_sandbox_id
    and session.token_hash = p_session_token_hash
    and session.expires_at > transaction_timestamp();

  if not found then
    raise exception using errcode = 'P0001', message = 'WEILU_SANDBOX_SESSION_INVALID';
  end if;

  select customer.* into v_customer
  from app.demo_customers customer
  join app.crm_customer_profiles profile
    on profile.sandbox_id = customer.sandbox_id
   and profile.customer_key = customer.customer_key
  where customer.sandbox_id = p_sandbox_id
    and customer.customer_key = p_customer_key;

  if not found then
    raise exception using errcode = 'P0001', message = 'WEILU_PORTAL_CUSTOMER_NOT_FOUND';
  end if;

  perform app.expire_customer_portal_invitations(
    p_sandbox_id,
    p_customer_key,
    transaction_timestamp()
  );

  select count(*)::integer into v_active_admins
  from app.customer_portal_memberships membership
  where membership.sandbox_id = p_sandbox_id
    and membership.customer_key = p_customer_key
    and membership.membership_role = 'customer_admin'
    and membership.status = 'active';

  if v_identity.identity_key not in ('sales', 'supervisor', 'customer_admin') then
    raise exception using errcode = 'P0001', message = 'WEILU_PORTAL_ACCESS_FORBIDDEN';
  end if;
  if v_identity.identity_key = 'customer_admin' and not exists (
    select 1
    from app.customer_portal_memberships membership
    join app.customer_portal_users portal_user
      on portal_user.sandbox_id = membership.sandbox_id
     and portal_user.id = membership.portal_user_id
    where membership.sandbox_id = p_sandbox_id
      and membership.customer_key = p_customer_key
      and membership.membership_role = 'customer_admin'
      and membership.status = 'active'
      and portal_user.identity_key = v_identity.identity_key
  ) then
    raise exception using errcode = 'P0001', message = 'WEILU_PORTAL_ACCESS_FORBIDDEN';
  end if;

  return query
  select jsonb_build_object(
    'customer', jsonb_build_object(
      'key', v_customer.customer_key,
      'displayName', v_customer.display_name
    ),
    'identity', jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ),
    'capabilities', jsonb_build_object(
      'canInviteFirstAdmin', v_identity.identity_key = 'sales' and v_active_admins = 0,
      'canInviteOperator', v_identity.identity_key = 'customer_admin',
      'canDeactivateMember', v_identity.identity_key = 'customer_admin',
      'canRecoverAdministrator', v_identity.identity_key = 'supervisor' and v_active_admins = 1,
      'lastAdministratorProtected', true,
      'plainTokenVisible', false
    ),
    'members', (
      select coalesce(
        jsonb_agg(
          app.customer_portal_membership_json(membership.sandbox_id, membership.id)
          order by
            case membership.membership_role when 'customer_admin' then 1 else 2 end,
            membership.activated_at
        ),
        '[]'::jsonb
      )
      from app.customer_portal_memberships membership
      where membership.sandbox_id = p_sandbox_id
        and membership.customer_key = p_customer_key
    ),
    'invitations', (
      select coalesce(
        jsonb_agg(
          app.customer_portal_invitation_json(invitation.sandbox_id, invitation.id)
          order by invitation.created_at desc
        ),
        '[]'::jsonb
      )
      from app.customer_portal_invitations invitation
      where invitation.sandbox_id = p_sandbox_id
        and invitation.customer_key = p_customer_key
    )
  );
end
$$;

create function app.deactivate_customer_portal_membership(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_customer_key text,
  p_membership_id uuid,
  p_expected_version integer,
  p_idempotency_key uuid,
  p_reason text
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
  v_membership app.customer_portal_memberships%rowtype;
  v_portal_user app.customer_portal_users%rowtype;
  v_existing app.customer_portal_command_records%rowtype;
  v_payload jsonb;
  v_result jsonb;
  v_completed_at timestamptz := transaction_timestamp();
  v_active_admins integer;
  v_reason text := nullif(btrim(p_reason), '');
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

  if v_identity.identity_key <> 'customer_admin' then
    perform app.record_customer_portal_denial(
      p_sandbox_id,
      'membership',
      p_membership_id,
      v_identity.identity_key,
      v_identity.display_name,
      v_identity.role_key,
      'deactivate-portal-membership',
      'portal_access_forbidden',
      jsonb_build_object('customerKey', p_customer_key)
    );
    return query select null::jsonb, false, v_completed_at, 'WEILU_PORTAL_ACCESS_FORBIDDEN'::text;
    return;
  end if;

  if not exists (
    select 1
    from app.customer_portal_memberships membership
    join app.customer_portal_users portal_user
      on portal_user.sandbox_id = membership.sandbox_id
     and portal_user.id = membership.portal_user_id
    where membership.sandbox_id = p_sandbox_id
      and membership.customer_key = p_customer_key
      and membership.membership_role = 'customer_admin'
      and membership.status = 'active'
      and portal_user.identity_key = v_identity.identity_key
  ) then
    perform pg_advisory_xact_lock(
      hashtextextended(
        'weilu:customer-portal-admin:' || p_sandbox_id::text || ':' || p_customer_key,
        0
      )
    );
    select count(*)::integer into v_active_admins
    from app.customer_portal_memberships membership
    where membership.sandbox_id = p_sandbox_id
      and membership.customer_key = p_customer_key
      and membership.membership_role = 'customer_admin'
      and membership.status = 'active';
    if v_active_admins <= 1 and exists (
      select 1 from app.customer_portal_memberships membership
      where membership.sandbox_id = p_sandbox_id
        and membership.customer_key = p_customer_key
        and membership.id = p_membership_id
        and membership.membership_role = 'customer_admin'
        and membership.status = 'active'
    ) then
      perform app.record_customer_portal_denial(
        p_sandbox_id,
        'membership',
        p_membership_id,
        v_identity.identity_key,
        v_identity.display_name,
        v_identity.role_key,
        'deactivate-portal-membership',
        'last_administrator_required',
        jsonb_build_object('customerKey', p_customer_key)
      );
      return query select null::jsonb, false, v_completed_at, 'WEILU_LAST_ADMINISTRATOR'::text;
      return;
    end if;
    perform app.record_customer_portal_denial(
      p_sandbox_id,
      'membership',
      p_membership_id,
      v_identity.identity_key,
      v_identity.display_name,
      v_identity.role_key,
      'deactivate-portal-membership',
      'portal_access_forbidden',
      jsonb_build_object('customerKey', p_customer_key)
    );
    return query select null::jsonb, false, v_completed_at, 'WEILU_PORTAL_ACCESS_FORBIDDEN'::text;
    return;
  end if;

  v_payload := jsonb_build_object(
    'customerKey', p_customer_key,
    'membershipId', p_membership_id,
    'expectedVersion', p_expected_version,
    'reason', v_reason
  );

  select command.* into v_existing
  from app.customer_portal_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;

  if found then
    if v_existing.command_key <> 'deactivate-portal-membership'
      or v_existing.payload_snapshot <> v_payload then
      perform app.record_customer_portal_denial(
        p_sandbox_id,
        'membership',
        p_membership_id,
        v_identity.identity_key,
        v_identity.display_name,
        v_identity.role_key,
        'deactivate-portal-membership',
        'idempotency_payload_mismatch',
        jsonb_build_object('customerKey', p_customer_key)
      );
      return query select null::jsonb, false, v_completed_at, 'WEILU_PORTAL_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true, v_existing.completed_at, null::text;
    return;
  end if;

  select membership.* into v_membership
  from app.customer_portal_memberships membership
  where membership.sandbox_id = p_sandbox_id
    and membership.customer_key = p_customer_key
    and membership.id = p_membership_id
  for update;

  if not found then
    return query select null::jsonb, false, v_completed_at, 'WEILU_PORTAL_MEMBERSHIP_NOT_FOUND'::text;
    return;
  end if;
  if v_membership.status <> 'active' then
    return query select null::jsonb, false, v_completed_at, 'WEILU_PORTAL_MEMBERSHIP_INACTIVE'::text;
    return;
  end if;
  if v_membership.version <> p_expected_version then
    perform app.record_customer_portal_denial(
      p_sandbox_id,
      'membership',
      p_membership_id,
      v_identity.identity_key,
      v_identity.display_name,
      v_identity.role_key,
      'deactivate-portal-membership',
      'version_conflict',
      jsonb_build_object('customerKey', p_customer_key)
    );
    return query select null::jsonb, false, v_completed_at, 'WEILU_OBJECT_VERSION_MISMATCH'::text;
    return;
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(
      'weilu:customer-portal-admin:' || p_sandbox_id::text || ':' || p_customer_key,
      0
    )
  );

  if v_membership.membership_role = 'customer_admin' then
    select count(*)::integer into v_active_admins
    from app.customer_portal_memberships membership
    where membership.sandbox_id = p_sandbox_id
      and membership.customer_key = p_customer_key
      and membership.membership_role = 'customer_admin'
      and membership.status = 'active';
    if v_active_admins <= 1 then
      perform app.record_customer_portal_denial(
        p_sandbox_id,
        'membership',
        p_membership_id,
        v_identity.identity_key,
        v_identity.display_name,
        v_identity.role_key,
        'deactivate-portal-membership',
        'last_administrator_required',
        jsonb_build_object('customerKey', p_customer_key)
      );
      return query select null::jsonb, false, v_completed_at, 'WEILU_LAST_ADMINISTRATOR'::text;
      return;
    end if;
  end if;

  update app.customer_portal_memberships membership
  set
    status = 'inactive',
    version = membership.version + 1,
    deactivated_at = v_completed_at,
    deactivation_reason = v_reason
  where membership.sandbox_id = p_sandbox_id
    and membership.id = p_membership_id;

  select portal_user.* into v_portal_user
  from app.customer_portal_users portal_user
  where portal_user.sandbox_id = p_sandbox_id
    and portal_user.id = v_membership.portal_user_id;

  if v_portal_user.identity_key is not null then
    delete from app.demo_customer_memberships legacy_membership
    where legacy_membership.sandbox_id = p_sandbox_id
      and legacy_membership.identity_key = v_portal_user.identity_key
      and legacy_membership.customer_key = p_customer_key;
  end if;

  v_result := app.customer_portal_membership_json(p_sandbox_id, p_membership_id);

  insert into app.customer_portal_timeline_events (
    sandbox_id, customer_key, object_type, object_id, event_key, summary, actor_key, occurred_at
  ) values (
    p_sandbox_id,
    p_customer_key,
    'membership',
    p_membership_id,
    'portal-membership-deactivated',
    format('%s的客户成员关系已停用', v_portal_user.display_name),
    v_identity.identity_key,
    v_completed_at
  );

  insert into app.customer_portal_audit_events (
    sandbox_id, object_type, object_id, identity_key, actor_label,
    role_snapshot, action_key, outcome, reason, safe_metadata, occurred_at
  ) values (
    p_sandbox_id,
    'membership',
    p_membership_id,
    v_identity.identity_key,
    v_identity.display_name,
    v_identity.role_key,
    'deactivate-portal-membership',
    'allowed',
    v_reason,
    jsonb_build_object(
      'customerKey', p_customer_key,
      'membershipRole', v_membership.membership_role
    ),
    v_completed_at
  );

  insert into app.customer_portal_command_records (
    sandbox_id, idempotency_key, command_key, payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id,
    p_idempotency_key,
    'deactivate-portal-membership',
    v_payload,
    v_result,
    v_completed_at
  );

  return query select v_result, false, v_completed_at, null::text;
end
$$;

do $$
declare
  v_sandbox_id uuid;
begin
  for v_sandbox_id in select id from app.demo_sandboxes loop
    perform app.seed_customer_portal_memberships(v_sandbox_id);
  end loop;
end
$$;

revoke all on app.customer_portal_users from public;
revoke all on app.customer_portal_memberships from public;
revoke all on app.customer_portal_invitations from public;
revoke all on app.customer_portal_command_records from public;
revoke all on app.customer_portal_invitation_accept_rate_limits from public;
revoke all on app.customer_portal_timeline_events from public;
revoke all on app.customer_portal_audit_events from public;
revoke all on function app.seed_customer_portal_memberships(uuid) from public;
revoke all on function app.seed_customer_portal_memberships_after_customer() from public;
revoke all on function app.provision_demo_sandbox_v7(uuid, uuid, text, text) from public;
revoke all on function app.customer_portal_invitation_json(uuid, uuid) from public;
revoke all on function app.record_customer_portal_denial(uuid, text, uuid, text, text, text, text, text, jsonb) from public;
revoke all on function app.consume_customer_portal_invitation_accept_permit(uuid, integer, integer) from public;
revoke all on function app.record_customer_portal_invitation_acceptance_denial(uuid, text, text, text) from public;
revoke all on function app.expire_customer_portal_invitations(uuid, text, timestamptz) from public;
revoke all on function app.advance_due_customer_portal_invitations(timestamptz) from public;
revoke all on function app.create_customer_portal_invitation(uuid, text, integer, text, uuid, text, text, text, text) from public;
revoke all on function app.customer_portal_membership_json(uuid, uuid) from public;
revoke all on function app.accept_customer_portal_invitation(uuid, text, uuid, text) from public;
revoke all on function app.revoke_customer_portal_invitation(uuid, text, integer, text, uuid, integer, uuid) from public;
revoke all on function app.get_customer_portal_access(uuid, text, text) from public;
revoke all on function app.deactivate_customer_portal_membership(uuid, text, integer, text, uuid, integer, uuid, text) from public;

grant select, insert, update on app.customer_portal_users to weilu_app;
grant select, insert, update on app.customer_portal_memberships to weilu_app;
grant select, insert, update on app.customer_portal_invitations to weilu_app;
grant select, insert on app.customer_portal_command_records to weilu_app;
grant select, insert, update on app.customer_portal_invitation_accept_rate_limits to weilu_app;
grant select, insert on app.customer_portal_timeline_events to weilu_app;
grant select, insert on app.customer_portal_audit_events to weilu_app;
grant delete on app.demo_customer_memberships to weilu_app;
grant execute on function app.seed_customer_portal_memberships(uuid) to weilu_app;
grant execute on function app.provision_demo_sandbox_v7(uuid, uuid, text, text) to weilu_app;
grant execute on function app.customer_portal_invitation_json(uuid, uuid) to weilu_app;
grant execute on function app.record_customer_portal_denial(uuid, text, uuid, text, text, text, text, text, jsonb) to weilu_app;
grant execute on function app.consume_customer_portal_invitation_accept_permit(uuid, integer, integer) to weilu_app;
grant execute on function app.record_customer_portal_invitation_acceptance_denial(uuid, text, text, text) to weilu_app;
grant execute on function app.expire_customer_portal_invitations(uuid, text, timestamptz) to weilu_app;
grant execute on function app.create_customer_portal_invitation(uuid, text, integer, text, uuid, text, text, text, text) to weilu_app;
grant execute on function app.customer_portal_membership_json(uuid, uuid) to weilu_app;
grant execute on function app.accept_customer_portal_invitation(uuid, text, uuid, text) to weilu_app;
grant execute on function app.revoke_customer_portal_invitation(uuid, text, integer, text, uuid, integer, uuid) to weilu_app;
grant execute on function app.get_customer_portal_access(uuid, text, text) to weilu_app;
grant execute on function app.deactivate_customer_portal_membership(uuid, text, integer, text, uuid, integer, uuid, text) to weilu_app;
grant execute on function app.advance_due_customer_portal_invitations(timestamptz) to weilu_cleanup;
