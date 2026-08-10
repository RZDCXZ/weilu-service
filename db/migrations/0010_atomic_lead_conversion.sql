create table app.crm_customer_profiles (
  sandbox_id uuid not null,
  customer_key text not null,
  customer_type text not null check (customer_type in ('business', 'personal')),
  registration_number text,
  created_from_lead_id uuid,
  created_at timestamptz not null,
  primary key (sandbox_id, customer_key),
  constraint crm_customer_profiles_customer_fk
    foreign key (sandbox_id, customer_key)
    references app.demo_customers (sandbox_id, customer_key) on delete cascade,
  constraint crm_customer_profiles_lead_fk
    foreign key (sandbox_id, created_from_lead_id)
    references app.crm_leads (sandbox_id, id) on delete cascade,
  constraint crm_customer_profiles_required_fields check (
    (customer_type = 'business' and nullif(btrim(registration_number), '') is not null)
    or (customer_type = 'personal' and registration_number is null)
  )
);

create table app.crm_customer_contacts (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  customer_key text not null,
  display_name text not null,
  phone text not null,
  email text,
  title text,
  created_from_lead_id uuid,
  created_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint crm_customer_contacts_customer_identity_unique
    unique (sandbox_id, customer_key, id),
  constraint crm_customer_contacts_customer_fk
    foreign key (sandbox_id, customer_key)
    references app.crm_customer_profiles (sandbox_id, customer_key) on delete cascade,
  constraint crm_customer_contacts_lead_fk
    foreign key (sandbox_id, created_from_lead_id)
    references app.crm_leads (sandbox_id, id) on delete cascade,
  constraint crm_customer_contacts_required_fields check (
    nullif(btrim(display_name), '') is not null
    and nullif(btrim(phone), '') is not null
  )
);

create table app.crm_customer_sites (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  customer_key text not null,
  name text not null,
  region text not null,
  address text not null,
  created_from_lead_id uuid,
  created_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint crm_customer_sites_customer_identity_unique
    unique (sandbox_id, customer_key, id),
  constraint crm_customer_sites_customer_fk
    foreign key (sandbox_id, customer_key)
    references app.crm_customer_profiles (sandbox_id, customer_key) on delete cascade,
  constraint crm_customer_sites_lead_fk
    foreign key (sandbox_id, created_from_lead_id)
    references app.crm_leads (sandbox_id, id) on delete cascade,
  constraint crm_customer_sites_required_fields check (
    nullif(btrim(name), '') is not null
    and nullif(btrim(region), '') is not null
    and nullif(btrim(address), '') is not null
  )
);

create table app.crm_lead_conversions (
  sandbox_id uuid not null,
  lead_id uuid not null,
  customer_key text not null,
  contact_id uuid not null,
  site_id uuid not null,
  converted_by_identity_key text not null,
  converted_at timestamptz not null,
  primary key (sandbox_id, lead_id),
  constraint crm_lead_conversions_customer_fk
    foreign key (sandbox_id, customer_key)
    references app.crm_customer_profiles (sandbox_id, customer_key) on delete cascade,
  constraint crm_lead_conversions_contact_fk
    foreign key (sandbox_id, customer_key, contact_id)
    references app.crm_customer_contacts (sandbox_id, customer_key, id),
  constraint crm_lead_conversions_site_fk
    foreign key (sandbox_id, customer_key, site_id)
    references app.crm_customer_sites (sandbox_id, customer_key, id),
  constraint crm_lead_conversions_lead_fk
    foreign key (sandbox_id, lead_id)
    references app.crm_leads (sandbox_id, id) on delete cascade,
  constraint crm_lead_conversions_identity_fk
    foreign key (sandbox_id, converted_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key) on delete cascade
);

alter table app.crm_customer_profiles enable row level security;
alter table app.crm_customer_profiles force row level security;
alter table app.crm_customer_contacts enable row level security;
alter table app.crm_customer_contacts force row level security;
alter table app.crm_customer_sites enable row level security;
alter table app.crm_customer_sites force row level security;
alter table app.crm_lead_conversions enable row level security;
alter table app.crm_lead_conversions force row level security;

create policy crm_customer_profiles_current_sandbox on app.crm_customer_profiles
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy crm_customer_contacts_current_sandbox on app.crm_customer_contacts
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy crm_customer_sites_current_sandbox on app.crm_customer_sites
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy crm_lead_conversions_current_sandbox on app.crm_lead_conversions
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create function app.seed_crm_customers(p_sandbox_id uuid)
returns void
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_anchor_at timestamptz;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);

  select sandbox.created_at into strict v_anchor_at
  from app.demo_sandboxes sandbox
  where sandbox.id = p_sandbox_id;

  insert into app.crm_customer_profiles (
    sandbox_id, customer_key, customer_type, registration_number, created_at
  ) values
    (p_sandbox_id, 'qingcheng-yunqili', 'business', 'SYNTH-CD-2026-5101', v_anchor_at - interval '175 days'),
    (p_sandbox_id, 'hidden-customer', 'business', 'SYNTH-CD-2026-5102', v_anchor_at - interval '210 days')
  on conflict on constraint crm_customer_profiles_pkey do nothing;

  insert into app.crm_customer_contacts (
    sandbox_id, id, customer_key, display_name, phone, email, title, created_at
  ) values
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'crm-contact-zhou-lan'), 'qingcheng-yunqili', '周岚', '13800005101', 'zhou.lan@example.invalid', '经营负责人', v_anchor_at - interval '175 days'),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'crm-contact-hidden'), 'hidden-customer', '锦官里联系人', '13800005102', 'hidden@example.invalid', '现场联系人', v_anchor_at - interval '210 days')
  on conflict on constraint crm_customer_contacts_pkey do nothing;

  insert into app.crm_customer_sites (
    sandbox_id, id, customer_key, name, region, address, created_at
  ) values
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'crm-site-qingcheng'), 'qingcheng-yunqili', '青城云栖里民宿停车区', '成都 · 都江堰', '合成地址 · 都江堰市青城示范路 23 号', v_anchor_at - interval '175 days'),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'crm-site-hidden'), 'hidden-customer', '锦官里服务站点', '成都 · 锦江', '合成地址 · 锦江区示范路 9 号', v_anchor_at - interval '210 days')
  on conflict on constraint crm_customer_sites_pkey do nothing;
end
$$;

create function app.provision_demo_sandbox_v6(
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
  from app.provision_demo_sandbox_v5(
    p_sandbox_id,
    p_request_id,
    p_session_token_hash,
    p_mode
  );

  perform app.seed_crm_customers(p_sandbox_id);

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

create or replace function app.reset_demo_sandbox(
  p_source_sandbox_id uuid,
  p_source_session_token_hash text,
  p_request_id uuid,
  p_target_sandbox_id uuid,
  p_target_session_token_hash text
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
  v_source app.demo_sandboxes%rowtype;
  v_existing app.sandbox_reset_requests%rowtype;
  v_target record;
  v_mode text;
begin
  perform pg_advisory_xact_lock(
    hashtextextended('weilu:reset:' || p_source_sandbox_id::text, 0)
  );
  perform set_config('app.current_sandbox_id', p_source_sandbox_id::text, true);

  select reset.* into v_existing
  from app.sandbox_reset_requests reset
  where reset.request_id = p_request_id
    and (
      (
        reset.source_sandbox_id = p_source_sandbox_id
        and reset.source_token_hash = p_source_session_token_hash
      )
      or (
        reset.target_sandbox_id = p_source_sandbox_id
        and reset.target_token_hash = p_source_session_token_hash
      )
    );

  if found then
    perform set_config(
      'app.current_sandbox_id',
      v_existing.target_sandbox_id::text,
      true
    );
    select * into v_target
    from app.read_current_sandbox_v3(
      v_existing.target_sandbox_id,
      v_existing.target_token_hash
    );
    if not found then
      raise exception using
        errcode = 'P0001',
        message = 'WEILU_SANDBOX_NOT_FOUND';
    end if;

    return query select
      v_target.sandbox_id,
      v_target.generation,
      v_target.created_at,
      v_target.expires_at,
      v_target.tour_entry,
      true,
      v_target.identity_key,
      v_target.display_name,
      v_target.role_key,
      v_target.scope_label,
      v_target.responsibility,
      v_target.default_screen,
      v_target.identity_revision,
      v_target.available_identities,
      v_target.seed_snapshot,
      v_target.journey_snapshot;
    return;
  end if;

  select sandbox.* into v_source
  from app.demo_sandboxes sandbox
  join app.sandbox_sessions session
    on session.sandbox_id = sandbox.id
   and session.token_hash = p_source_session_token_hash
   and session.expires_at > transaction_timestamp()
  where sandbox.id = p_source_sandbox_id
    and sandbox.superseded_at is null
    and sandbox.expires_at > transaction_timestamp()
  for update of sandbox;

  if not found then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_SANDBOX_NOT_FOUND';
  end if;

  if p_target_sandbox_id = p_source_sandbox_id then
    raise exception using
      errcode = '22023',
      message = 'WEILU_INVALID_RESET_TARGET';
  end if;

  v_mode := case
    when v_source.tour_entry = 'WL-SAL03' then 'full'
    else 'quick'
  end;

  perform set_config('app.current_sandbox_id', p_target_sandbox_id::text, true);
  perform app.provision_demo_sandbox_v6(
    p_target_sandbox_id,
    p_request_id,
    p_target_session_token_hash,
    v_mode
  );

  update app.demo_sandboxes sandbox
  set
    lineage_id = v_source.lineage_id,
    previous_sandbox_id = v_source.id,
    generation = v_source.generation + 1
  where sandbox.id = p_target_sandbox_id;

  perform set_config('app.current_sandbox_id', p_source_sandbox_id::text, true);
  update app.demo_sandboxes sandbox
  set superseded_at = transaction_timestamp()
  where sandbox.id = p_source_sandbox_id;

  update app.sandbox_sessions session
  set expires_at = greatest(
    session.created_at + interval '1 microsecond',
    transaction_timestamp()
  )
  where session.sandbox_id = p_source_sandbox_id;

  insert into app.sandbox_cleanup_jobs (
    sandbox_id,
    lineage_id,
    reason,
    file_prefix,
    state,
    due_at,
    created_at,
    updated_at
  )
  values (
    p_source_sandbox_id,
    v_source.lineage_id,
    'reset',
    'sandboxes/' || p_source_sandbox_id::text || '/',
    'pending',
    transaction_timestamp(),
    transaction_timestamp(),
    transaction_timestamp()
  );

  begin
    insert into app.sandbox_reset_requests (
      lineage_id,
      request_id,
      source_sandbox_id,
      target_sandbox_id,
      source_token_hash,
      target_token_hash,
      created_at
    )
    values (
      v_source.lineage_id,
      p_request_id,
      p_source_sandbox_id,
      p_target_sandbox_id,
      p_source_session_token_hash,
      p_target_session_token_hash,
      transaction_timestamp()
    );
  exception when unique_violation then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_RESET_IDEMPOTENCY_MISMATCH';
  end;

  perform set_config('app.current_sandbox_id', p_target_sandbox_id::text, true);
  select * into strict v_target
  from app.read_current_sandbox_v3(
    p_target_sandbox_id,
    p_target_session_token_hash
  );

  return query select
    v_target.sandbox_id,
    v_target.generation,
    v_target.created_at,
    v_target.expires_at,
    v_target.tour_entry,
    false,
    v_target.identity_key,
    v_target.display_name,
    v_target.role_key,
    v_target.scope_label,
    v_target.responsibility,
    v_target.default_screen,
    v_target.identity_revision,
    v_target.available_identities,
    v_target.seed_snapshot,
    v_target.journey_snapshot;
end
$$;

create function app.crm_customer_json(
  p_sandbox_id uuid,
  p_customer_key text
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'key', profile.customer_key,
    'customerType', profile.customer_type,
    'displayName', customer.display_name,
    'registrationNumber', profile.registration_number,
    'createdAt', profile.created_at
  )
  from app.crm_customer_profiles profile
  join app.demo_customers customer
    on customer.sandbox_id = profile.sandbox_id
   and customer.customer_key = profile.customer_key
  where profile.sandbox_id = p_sandbox_id
    and profile.customer_key = p_customer_key
$$;

create function app.crm_contact_json(
  p_sandbox_id uuid,
  p_contact_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'id', contact.id,
    'customerKey', contact.customer_key,
    'displayName', contact.display_name,
    'phone', contact.phone,
    'email', contact.email,
    'title', contact.title,
    'portalAccess', false,
    'createdAt', contact.created_at
  )
  from app.crm_customer_contacts contact
  where contact.sandbox_id = p_sandbox_id and contact.id = p_contact_id
$$;

create function app.crm_site_json(
  p_sandbox_id uuid,
  p_site_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'id', site.id,
    'customerKey', site.customer_key,
    'name', site.name,
    'region', site.region,
    'address', site.address,
    'createdAt', site.created_at
  )
  from app.crm_customer_sites site
  where site.sandbox_id = p_sandbox_id and site.id = p_site_id
$$;

create function app.crm_conversion_relationship_json(
  p_sandbox_id uuid,
  p_lead_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'customer', app.crm_customer_json(conversion.sandbox_id, conversion.customer_key),
    'contact', app.crm_contact_json(conversion.sandbox_id, conversion.contact_id),
    'site', app.crm_site_json(conversion.sandbox_id, conversion.site_id),
    'leadSource', lead.source,
    'convertedBy', identity.display_name,
    'convertedAt', conversion.converted_at
  )
  from app.crm_lead_conversions conversion
  join app.crm_leads lead
    on lead.sandbox_id = conversion.sandbox_id and lead.id = conversion.lead_id
  join app.sandbox_role_presets identity
    on identity.sandbox_id = conversion.sandbox_id
   and identity.identity_key = conversion.converted_by_identity_key
  where conversion.sandbox_id = p_sandbox_id and conversion.lead_id = p_lead_id
$$;

create function app.convert_crm_lead(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_lead_id uuid,
  p_expected_version integer,
  p_idempotency_key uuid,
  p_payload jsonb
)
returns table (
  result_snapshot jsonb,
  replayed boolean,
  completed_at timestamptz
)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_existing app.crm_lead_command_records%rowtype;
  v_lead app.crm_leads%rowtype;
  v_customer_key text;
  v_contact_id uuid;
  v_site_id uuid;
  v_payload_hash text := md5(p_payload::text);
  v_completed_at timestamptz := transaction_timestamp();
  v_snapshot jsonb;
  v_correlation text := 'CRM-' || upper(substring(replace(p_idempotency_key::text, '-', '') from 1 for 12));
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
    raise exception using errcode = 'P0001', message = 'WEILU_IDENTITY_REVISION_MISMATCH';
  end if;
  if v_identity.identity_key <> 'sales' then
    raise exception using errcode = 'P0001', message = 'WEILU_LEAD_ACCESS_FORBIDDEN';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(p_sandbox_id::text || ':' || p_idempotency_key::text, 0)
  );

  select command.* into v_existing
  from app.crm_lead_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;

  if found then
    if v_existing.lead_id <> p_lead_id
      or v_existing.identity_key <> v_identity.identity_key
      or v_existing.command_key <> 'convert'
      or v_existing.expected_version <> p_expected_version
      or v_existing.payload_hash <> v_payload_hash then
      raise exception using errcode = 'P0001', message = 'WEILU_LEAD_IDEMPOTENCY_MISMATCH';
    end if;
    return query select v_existing.result_snapshot, true, v_existing.completed_at;
    return;
  end if;

  select lead.* into v_lead
  from app.crm_leads lead
  where lead.sandbox_id = p_sandbox_id and lead.id = p_lead_id
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'WEILU_LEAD_NOT_FOUND';
  end if;
  if v_lead.version <> p_expected_version then
    raise exception using errcode = 'P0001', message = 'WEILU_OBJECT_VERSION_MISMATCH';
  end if;
  if v_lead.stage <> 'qualified' then
    raise exception using errcode = 'P0001', message = 'WEILU_LEAD_TRANSITION_INVALID';
  end if;

  if p_payload #>> '{customer,mode}' = 'new' then
    if p_payload #>> '{contact,mode}' <> 'new'
      or p_payload #>> '{site,mode}' <> 'new' then
      raise exception using errcode = 'P0001', message = 'WEILU_CUSTOMER_ASSOCIATION_INVALID';
    end if;
    v_customer_key := 'crm-' || replace(gen_random_uuid()::text, '-', '');
    insert into app.demo_customers (sandbox_id, customer_key, display_name)
    values (p_sandbox_id, v_customer_key, p_payload #>> '{customer,displayName}');
    insert into app.crm_customer_profiles (
      sandbox_id, customer_key, customer_type, registration_number,
      created_from_lead_id, created_at
    ) values (
      p_sandbox_id,
      v_customer_key,
      p_payload #>> '{customer,customerType}',
      p_payload #>> '{customer,registrationNumber}',
      p_lead_id,
      v_completed_at
    );
  elsif p_payload #>> '{customer,mode}' = 'existing' then
    v_customer_key := p_payload #>> '{customer,customerKey}';
    if not exists (
      select 1 from app.crm_customer_profiles profile
      where profile.sandbox_id = p_sandbox_id
        and profile.customer_key = v_customer_key
    ) then
      raise exception using errcode = 'P0001', message = 'WEILU_CUSTOMER_ASSOCIATION_INVALID';
    end if;
  else
    raise exception using errcode = 'P0001', message = 'WEILU_CUSTOMER_ASSOCIATION_INVALID';
  end if;

  if p_payload #>> '{contact,mode}' = 'new' then
    v_contact_id := gen_random_uuid();
    insert into app.crm_customer_contacts (
      sandbox_id, id, customer_key, display_name, phone, email, title,
      created_from_lead_id, created_at
    ) values (
      p_sandbox_id,
      v_contact_id,
      v_customer_key,
      p_payload #>> '{contact,displayName}',
      p_payload #>> '{contact,phone}',
      nullif(p_payload #>> '{contact,email}', ''),
      nullif(p_payload #>> '{contact,title}', ''),
      p_lead_id,
      v_completed_at
    );
  elsif p_payload #>> '{contact,mode}' = 'existing' then
    v_contact_id := (p_payload #>> '{contact,contactId}')::uuid;
    if not exists (
      select 1 from app.crm_customer_contacts contact
      where contact.sandbox_id = p_sandbox_id
        and contact.customer_key = v_customer_key
        and contact.id = v_contact_id
    ) then
      raise exception using errcode = 'P0001', message = 'WEILU_CUSTOMER_ASSOCIATION_INVALID';
    end if;
  else
    raise exception using errcode = 'P0001', message = 'WEILU_CUSTOMER_ASSOCIATION_INVALID';
  end if;

  if p_payload #>> '{site,mode}' = 'new' then
    v_site_id := gen_random_uuid();
    insert into app.crm_customer_sites (
      sandbox_id, id, customer_key, name, region, address,
      created_from_lead_id, created_at
    ) values (
      p_sandbox_id,
      v_site_id,
      v_customer_key,
      p_payload #>> '{site,name}',
      p_payload #>> '{site,region}',
      p_payload #>> '{site,address}',
      p_lead_id,
      v_completed_at
    );
  elsif p_payload #>> '{site,mode}' = 'existing' then
    v_site_id := (p_payload #>> '{site,siteId}')::uuid;
    if not exists (
      select 1 from app.crm_customer_sites site
      where site.sandbox_id = p_sandbox_id
        and site.customer_key = v_customer_key
        and site.id = v_site_id
    ) then
      raise exception using errcode = 'P0001', message = 'WEILU_CUSTOMER_ASSOCIATION_INVALID';
    end if;
  else
    raise exception using errcode = 'P0001', message = 'WEILU_CUSTOMER_ASSOCIATION_INVALID';
  end if;

  insert into app.crm_lead_conversions (
    sandbox_id, lead_id, customer_key, contact_id, site_id,
    converted_by_identity_key, converted_at
  ) values (
    p_sandbox_id, p_lead_id, v_customer_key, v_contact_id, v_site_id,
    v_identity.identity_key, v_completed_at
  );

  insert into app.crm_lead_stage_events (
    sandbox_id, lead_id, from_stage, to_stage, reason,
    changed_by_identity_key, occurred_at
  ) values (
    p_sandbox_id, p_lead_id, 'qualified', 'converted',
    '原子关联客户、联系人和站点', v_identity.identity_key, v_completed_at
  );

  update app.crm_leads lead
  set stage = 'converted', next_step = null, next_step_at = null,
      version = lead.version + 1, updated_at = v_completed_at
  where lead.sandbox_id = p_sandbox_id and lead.id = p_lead_id
  returning lead.* into v_lead;

  insert into app.crm_lead_timeline_events (
    sandbox_id, lead_id, event_key, summary, safe_metadata,
    identity_key, correlation_number, occurred_at
  ) values (
    p_sandbox_id,
    p_lead_id,
    'convert',
    '原子转化并建立客户、联系人和首个站点关系',
    jsonb_build_object(
      'customerKey', v_customer_key,
      'contactId', v_contact_id,
      'siteId', v_site_id,
      'expectedVersion', p_expected_version,
      'resultVersion', v_lead.version
    ),
    v_identity.identity_key,
    v_correlation,
    v_completed_at
  );

  insert into app.crm_lead_audit_events (
    sandbox_id, lead_id, identity_key, role_snapshot, action_key, outcome,
    allowed_diff, reason, correlation_number, idempotency_key,
    safe_metadata, occurred_at
  ) values (
    p_sandbox_id,
    p_lead_id,
    v_identity.identity_key,
    v_identity.role_key,
    'convert',
    'allowed',
    jsonb_build_object(
      'stage', jsonb_build_object('from', 'qualified', 'to', 'converted'),
      'customerKey', jsonb_build_object('from', null, 'to', v_customer_key),
      'contactId', jsonb_build_object('from', null, 'to', v_contact_id),
      'siteId', jsonb_build_object('from', null, 'to', v_site_id)
    ),
    '原子关联客户、联系人和站点',
    v_correlation,
    p_idempotency_key,
    jsonb_build_object(
      'identityRevision', p_identity_revision,
      'expectedVersion', p_expected_version,
      'resultVersion', v_lead.version
    ),
    v_completed_at
  );

  v_snapshot := jsonb_build_object(
    'lead', app.crm_lead_snapshot_json(p_sandbox_id, p_lead_id),
    'relationship', app.crm_conversion_relationship_json(p_sandbox_id, p_lead_id)
  );

  insert into app.crm_lead_command_records (
    sandbox_id, idempotency_key, lead_id, identity_key, command_key,
    expected_version, payload_hash, result_version, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, p_lead_id, v_identity.identity_key,
    'convert', p_expected_version, v_payload_hash, v_lead.version,
    v_snapshot, v_completed_at
  );

  return query select v_snapshot, false, v_completed_at;
end
$$;

create function app.get_crm_customer(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_customer_key text
)
returns table (detail jsonb)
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
  if v_identity_key not in ('sales', 'supervisor') then
    raise exception using errcode = 'P0001', message = 'WEILU_CUSTOMER_ACCESS_FORBIDDEN';
  end if;

  return query
  select jsonb_build_object(
    'customer', app.crm_customer_json(profile.sandbox_id, profile.customer_key),
    'contacts', (
      select coalesce(
        jsonb_agg(app.crm_contact_json(contact.sandbox_id, contact.id) order by contact.created_at, contact.id),
        '[]'::jsonb
      )
      from app.crm_customer_contacts contact
      where contact.sandbox_id = profile.sandbox_id
        and contact.customer_key = profile.customer_key
    ),
    'sites', (
      select coalesce(
        jsonb_agg(app.crm_site_json(site.sandbox_id, site.id) order by site.created_at, site.id),
        '[]'::jsonb
      )
      from app.crm_customer_sites site
      where site.sandbox_id = profile.sandbox_id
        and site.customer_key = profile.customer_key
    ),
    'originatingLead', (
      select jsonb_build_object(
        'id', lead.id,
        'reference', lead.reference,
        'source', lead.source,
        'organizationName', lead.organization_name
      )
      from app.crm_lead_conversions conversion
      join app.crm_leads lead
        on lead.sandbox_id = conversion.sandbox_id and lead.id = conversion.lead_id
      where conversion.sandbox_id = profile.sandbox_id
        and conversion.customer_key = profile.customer_key
      order by conversion.converted_at
      limit 1
    ),
    'contractSummary', jsonb_build_object(
      'installationContracts', (
        select count(*)
        from app.demo_authorization_objects object
        where object.sandbox_id = profile.sandbox_id
          and object.customer_key = profile.customer_key
          and object.object_type = 'installation_contract'
      )
    ),
    'serviceSummary', jsonb_build_object(
      'activeRequests', (
        select count(*)
        from app.demo_authorization_objects object
        where object.sandbox_id = profile.sandbox_id
          and object.customer_key = profile.customer_key
          and object.object_type = 'service_request'
      )
    ),
    'timeline', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'eventKey', 'lead-converted',
            'summary', '由线索转化建立客户关系',
            'occurredAt', conversion.converted_at,
            'leadReference', lead.reference
          ) order by conversion.converted_at desc
        ),
        '[]'::jsonb
      )
      from app.crm_lead_conversions conversion
      join app.crm_leads lead
        on lead.sandbox_id = conversion.sandbox_id and lead.id = conversion.lead_id
      where conversion.sandbox_id = profile.sandbox_id
        and conversion.customer_key = profile.customer_key
    ),
    'contractEntry', jsonb_build_object('screen', 'WL-SAL07', 'enabled', true)
  )
  from app.crm_customer_profiles profile
  where profile.sandbox_id = p_sandbox_id
    and profile.customer_key = p_customer_key;
end
$$;

do $$
declare
  v_sandbox_id uuid;
begin
  for v_sandbox_id in select id from app.demo_sandboxes loop
    perform app.seed_crm_customers(v_sandbox_id);
  end loop;
end
$$;

revoke all on app.crm_customer_profiles from public;
revoke all on app.crm_customer_contacts from public;
revoke all on app.crm_customer_sites from public;
revoke all on app.crm_lead_conversions from public;
revoke all on function app.seed_crm_customers(uuid) from public;
revoke all on function app.provision_demo_sandbox_v6(uuid, uuid, text, text) from public;
revoke all on function app.crm_customer_json(uuid, text) from public;
revoke all on function app.crm_contact_json(uuid, uuid) from public;
revoke all on function app.crm_site_json(uuid, uuid) from public;
revoke all on function app.crm_conversion_relationship_json(uuid, uuid) from public;
revoke all on function app.convert_crm_lead(uuid, text, integer, uuid, integer, uuid, jsonb) from public;
revoke all on function app.get_crm_customer(uuid, text, text) from public;

grant select, insert on app.crm_customer_profiles to weilu_app;
grant select, insert on app.crm_customer_contacts to weilu_app;
grant select, insert on app.crm_customer_sites to weilu_app;
grant select, insert on app.crm_lead_conversions to weilu_app;
grant execute on function app.seed_crm_customers(uuid) to weilu_app;
grant execute on function app.provision_demo_sandbox_v6(uuid, uuid, text, text) to weilu_app;
grant execute on function app.crm_customer_json(uuid, text) to weilu_app;
grant execute on function app.crm_contact_json(uuid, uuid) to weilu_app;
grant execute on function app.crm_site_json(uuid, uuid) to weilu_app;
grant execute on function app.crm_conversion_relationship_json(uuid, uuid) to weilu_app;
grant execute on function app.convert_crm_lead(uuid, text, integer, uuid, integer, uuid, jsonb) to weilu_app;
grant execute on function app.get_crm_customer(uuid, text, text) to weilu_app;

create function app.get_crm_lead_conversion_options(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_lead_id uuid,
  p_customer_name text,
  p_contact_name text,
  p_site_name text
)
returns table (options jsonb)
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
  if v_identity_key not in ('sales', 'supervisor') then
    raise exception using errcode = 'P0001', message = 'WEILU_LEAD_ACCESS_FORBIDDEN';
  end if;

  return query
  select jsonb_build_object(
    'lead', app.crm_lead_snapshot_json(p_sandbox_id, lead.id),
    'customers', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'customer', app.crm_customer_json(profile.sandbox_id, profile.customer_key),
            'contacts', (
              select coalesce(
                jsonb_agg(app.crm_contact_json(contact.sandbox_id, contact.id) order by contact.display_name),
                '[]'::jsonb
              )
              from app.crm_customer_contacts contact
              where contact.sandbox_id = profile.sandbox_id
                and contact.customer_key = profile.customer_key
            ),
            'sites', (
              select coalesce(
                jsonb_agg(app.crm_site_json(site.sandbox_id, site.id) order by site.name),
                '[]'::jsonb
              )
              from app.crm_customer_sites site
              where site.sandbox_id = profile.sandbox_id
                and site.customer_key = profile.customer_key
            )
          ) order by customer.display_name
        ),
        '[]'::jsonb
      )
      from app.crm_customer_profiles profile
      join app.demo_customers customer
        on customer.sandbox_id = profile.sandbox_id
       and customer.customer_key = profile.customer_key
      where profile.sandbox_id = p_sandbox_id
    ),
    'suggestions', jsonb_build_object(
      'customers', (
        select coalesce(
          jsonb_agg(
            app.crm_customer_json(profile.sandbox_id, profile.customer_key)
              || jsonb_build_object('reason', '名称相似')
            order by customer.display_name
          ),
          '[]'::jsonb
        )
        from app.crm_customer_profiles profile
        join app.demo_customers customer
          on customer.sandbox_id = profile.sandbox_id
         and customer.customer_key = profile.customer_key
        where profile.sandbox_id = p_sandbox_id
          and nullif(btrim(p_customer_name), '') is not null
          and length(btrim(p_customer_name)) >= 2
          and (
            lower(customer.display_name) like '%' || lower(btrim(p_customer_name)) || '%'
            or lower(btrim(p_customer_name)) like '%' || lower(customer.display_name) || '%'
          )
      ),
      'contacts', (
        select coalesce(
          jsonb_agg(
            app.crm_contact_json(contact.sandbox_id, contact.id)
              || jsonb_build_object('reason', '联系人相似')
            order by contact.display_name
          ),
          '[]'::jsonb
        )
        from app.crm_customer_contacts contact
        where contact.sandbox_id = p_sandbox_id
          and nullif(btrim(p_contact_name), '') is not null
          and length(btrim(p_contact_name)) >= 2
          and (
            lower(contact.display_name) like '%' || lower(btrim(p_contact_name)) || '%'
            or lower(btrim(p_contact_name)) like '%' || lower(contact.display_name) || '%'
          )
      ),
      'sites', (
        select coalesce(
          jsonb_agg(
            app.crm_site_json(site.sandbox_id, site.id)
              || jsonb_build_object('reason', '站点相似')
            order by site.name
          ),
          '[]'::jsonb
        )
        from app.crm_customer_sites site
        where site.sandbox_id = p_sandbox_id
          and nullif(btrim(p_site_name), '') is not null
          and length(btrim(p_site_name)) >= 2
          and (
            lower(site.name) like '%' || lower(btrim(p_site_name)) || '%'
            or lower(btrim(p_site_name)) like '%' || lower(site.name) || '%'
          )
      )
    )
  )
  from app.crm_leads lead
  where lead.sandbox_id = p_sandbox_id and lead.id = p_lead_id;
end
$$;

revoke all on function app.get_crm_lead_conversion_options(uuid, text, uuid, text, text, text) from public;
grant execute on function app.get_crm_lead_conversion_options(uuid, text, uuid, text, text, text) to weilu_app;

create function app.list_crm_customers(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_query text,
  p_customer_type text
)
returns table (
  filters jsonb,
  summary jsonb,
  customers jsonb
)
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
  if v_identity_key not in ('sales', 'supervisor') then
    raise exception using errcode = 'P0001', message = 'WEILU_CUSTOMER_ACCESS_FORBIDDEN';
  end if;

  return query
  with filtered as (
    select profile.*, customer.display_name
    from app.crm_customer_profiles profile
    join app.demo_customers customer
      on customer.sandbox_id = profile.sandbox_id
     and customer.customer_key = profile.customer_key
    where profile.sandbox_id = p_sandbox_id
      and (
        nullif(btrim(p_query), '') is null
        or lower(customer.display_name) like '%' || lower(btrim(p_query)) || '%'
        or exists (
          select 1 from app.crm_customer_contacts contact
          where contact.sandbox_id = profile.sandbox_id
            and contact.customer_key = profile.customer_key
            and lower(contact.display_name) like '%' || lower(btrim(p_query)) || '%'
        )
        or exists (
          select 1 from app.crm_customer_sites site
          where site.sandbox_id = profile.sandbox_id
            and site.customer_key = profile.customer_key
            and lower(site.name) like '%' || lower(btrim(p_query)) || '%'
        )
      )
      and (p_customer_type is null or profile.customer_type = p_customer_type)
  )
  select
    jsonb_build_object('query', p_query, 'type', p_customer_type),
    jsonb_build_object(
      'all', (
        select count(*) from app.crm_customer_profiles profile
        where profile.sandbox_id = p_sandbox_id
      ),
      'matching', count(filtered.customer_key)
    ),
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'key', filtered.customer_key,
          'customerType', filtered.customer_type,
          'displayName', filtered.display_name,
          'registrationNumber', filtered.registration_number,
          'createdAt', filtered.created_at,
          'primaryContact', (
            select contact.display_name
            from app.crm_customer_contacts contact
            where contact.sandbox_id = filtered.sandbox_id
              and contact.customer_key = filtered.customer_key
            order by contact.created_at, contact.id
            limit 1
          ),
          'contactCount', (
            select count(*) from app.crm_customer_contacts contact
            where contact.sandbox_id = filtered.sandbox_id
              and contact.customer_key = filtered.customer_key
          ),
          'siteCount', (
            select count(*) from app.crm_customer_sites site
            where site.sandbox_id = filtered.sandbox_id
              and site.customer_key = filtered.customer_key
          ),
          'leadSource', (
            select lead.source
            from app.crm_lead_conversions conversion
            join app.crm_leads lead
              on lead.sandbox_id = conversion.sandbox_id
             and lead.id = conversion.lead_id
            where conversion.sandbox_id = filtered.sandbox_id
              and conversion.customer_key = filtered.customer_key
            order by conversion.converted_at
            limit 1
          ),
          'installationContractCount', (
            select count(*) from app.demo_authorization_objects object
            where object.sandbox_id = filtered.sandbox_id
              and object.customer_key = filtered.customer_key
              and object.object_type = 'installation_contract'
          ),
          'activeServiceCount', (
            select count(*) from app.demo_authorization_objects object
            where object.sandbox_id = filtered.sandbox_id
              and object.customer_key = filtered.customer_key
              and object.object_type = 'service_request'
          )
        ) order by filtered.display_name
      ) filter (where filtered.customer_key is not null),
      '[]'::jsonb
    )
  from filtered;
end
$$;

revoke all on function app.list_crm_customers(uuid, text, text, text) from public;
grant execute on function app.list_crm_customers(uuid, text, text, text) to weilu_app;
