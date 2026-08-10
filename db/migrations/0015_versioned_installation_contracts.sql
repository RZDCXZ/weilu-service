create table app.installation_contracts (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  id uuid not null,
  reference text not null,
  customer_key text not null,
  site_id uuid not null,
  status text not null default 'proposal' check (status in ('proposal', 'active')),
  current_version_id uuid,
  active_version_id uuid,
  created_by_identity_key text not null,
  created_at timestamptz not null default transaction_timestamp(),
  activated_at timestamptz,
  primary key (sandbox_id, id),
  constraint installation_contracts_reference_unique unique (sandbox_id, reference),
  constraint installation_contracts_site_fk
    foreign key (sandbox_id, customer_key, site_id)
    references app.crm_customer_sites (sandbox_id, customer_key, id)
    on delete cascade,
  constraint installation_contracts_creator_fk
    foreign key (sandbox_id, created_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
    on delete cascade,
  constraint installation_contracts_activation_consistent check (
    (status = 'proposal' and active_version_id is null and activated_at is null)
    or (status = 'active' and active_version_id is not null and activated_at is not null)
  )
);

create table app.installation_contract_versions (
  sandbox_id uuid not null,
  id uuid not null,
  contract_id uuid not null,
  version_number integer not null check (version_number > 0),
  state_version integer not null default 1 check (state_version > 0),
  status text not null default 'draft' check (
    status in ('draft', 'sent', 'withdrawn', 'rejected', 'expired', 'confirmed')
  ),
  survey_version_id uuid not null,
  currency text not null default 'CNY' check (currency = 'CNY'),
  total_amount_minor integer not null check (total_amount_minor >= 0),
  created_by_identity_key text not null,
  created_at timestamptz not null default transaction_timestamp(),
  sent_at timestamptz,
  expires_at timestamptz,
  customer_decision text check (
    customer_decision is null or customer_decision in ('confirmed', 'rejected')
  ),
  decided_by_identity_key text,
  decided_at timestamptz,
  primary key (sandbox_id, id),
  constraint installation_contract_versions_number_unique
    unique (sandbox_id, contract_id, version_number),
  constraint installation_contract_versions_contract_identity_unique
    unique (sandbox_id, contract_id, id),
  constraint installation_contract_versions_contract_fk
    foreign key (sandbox_id, contract_id)
    references app.installation_contracts (sandbox_id, id)
    on delete cascade,
  constraint installation_contract_versions_survey_fk
    foreign key (sandbox_id, survey_version_id)
    references app.survey_versions (sandbox_id, id),
  constraint installation_contract_versions_creator_fk
    foreign key (sandbox_id, created_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
    on delete cascade,
  constraint installation_contract_versions_decider_fk
    foreign key (sandbox_id, decided_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
    on delete cascade,
  constraint installation_contract_versions_lifecycle check (
    (status = 'draft' and sent_at is null and expires_at is null and customer_decision is null and decided_by_identity_key is null and decided_at is null)
    or
    (status in ('sent', 'withdrawn', 'expired') and sent_at is not null and expires_at = sent_at + interval '7 days' and customer_decision is null and decided_by_identity_key is null and decided_at is null)
    or
    (status = 'rejected' and sent_at is not null and expires_at = sent_at + interval '7 days' and customer_decision = 'rejected' and decided_by_identity_key is not null and decided_at is not null)
    or
    (status = 'confirmed' and sent_at is not null and expires_at = sent_at + interval '7 days' and customer_decision = 'confirmed' and decided_by_identity_key is not null and decided_at is not null)
  )
);

alter table app.installation_contracts
  add constraint installation_contracts_current_version_fk
  foreign key (sandbox_id, id, current_version_id)
  references app.installation_contract_versions (sandbox_id, contract_id, id),
  add constraint installation_contracts_active_version_fk
  foreign key (sandbox_id, id, active_version_id)
  references app.installation_contract_versions (sandbox_id, contract_id, id);

create table app.installation_contract_items (
  sandbox_id uuid not null,
  id uuid not null,
  contract_version_id uuid not null,
  sort_order integer not null check (sort_order > 0),
  item_type text not null check (
    item_type in ('product', 'installation_service', 'extra_construction')
  ),
  product_model text,
  description text not null check (nullif(btrim(description), '') is not null),
  quantity integer not null check (quantity > 0),
  unit_price_minor integer not null check (unit_price_minor >= 0),
  line_total_minor integer generated always as (quantity * unit_price_minor) stored,
  primary key (sandbox_id, id),
  constraint installation_contract_items_order_unique
    unique (sandbox_id, contract_version_id, sort_order),
  constraint installation_contract_items_version_fk
    foreign key (sandbox_id, contract_version_id)
    references app.installation_contract_versions (sandbox_id, id)
    on delete cascade,
  constraint installation_contract_items_product_model check (
    (item_type = 'product' and nullif(btrim(product_model), '') is not null)
    or (item_type <> 'product' and product_model is null)
  )
);

create table app.installation_contract_timeline_events (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  contract_id uuid not null,
  contract_version_id uuid,
  event_key text not null,
  summary text not null,
  actor_key text,
  visibility text not null check (visibility in ('internal', 'customer')),
  occurred_at timestamptz not null default transaction_timestamp(),
  primary key (sandbox_id, id),
  constraint installation_contract_timeline_contract_fk
    foreign key (sandbox_id, contract_id)
    references app.installation_contracts (sandbox_id, id)
    on delete cascade,
  constraint installation_contract_timeline_version_fk
    foreign key (sandbox_id, contract_version_id)
    references app.installation_contract_versions (sandbox_id, id),
  constraint installation_contract_timeline_actor_fk
    foreign key (sandbox_id, actor_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
    on delete cascade
);

alter table app.installation_contracts enable row level security;
alter table app.installation_contracts force row level security;
alter table app.installation_contract_versions enable row level security;
alter table app.installation_contract_versions force row level security;
alter table app.installation_contract_items enable row level security;
alter table app.installation_contract_items force row level security;
alter table app.installation_contract_timeline_events enable row level security;
alter table app.installation_contract_timeline_events force row level security;

create policy installation_contracts_current_sandbox on app.installation_contracts
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy installation_contract_versions_current_sandbox on app.installation_contract_versions
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy installation_contract_items_current_sandbox on app.installation_contract_items
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy installation_contract_timeline_current_sandbox on app.installation_contract_timeline_events
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create function app.reject_frozen_installation_contract_item_mutation()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  if tg_op = 'INSERT' and exists (
    select 1
    from app.installation_contract_items item
    where item.sandbox_id = new.sandbox_id and item.id = new.id
  ) then
    return new;
  end if;
  if exists (
    select 1
    from app.installation_contract_versions version
    where version.status <> 'draft'
      and (
        (version.sandbox_id = old.sandbox_id and version.id = old.contract_version_id)
        or (version.sandbox_id = new.sandbox_id and version.id = new.contract_version_id)
      )
  ) then
    raise exception using errcode = 'P0001', message = 'WEILU_INSTALLATION_CONTRACT_VERSION_FROZEN';
  end if;
  return coalesce(new, old);
end
$$;

create trigger installation_contract_items_frozen_update
before update on app.installation_contract_items
for each row execute function app.reject_frozen_installation_contract_item_mutation();
create trigger installation_contract_items_frozen_delete
before delete on app.installation_contract_items
for each row execute function app.reject_frozen_installation_contract_item_mutation();
create trigger installation_contract_items_frozen_insert
before insert on app.installation_contract_items
for each row execute function app.reject_frozen_installation_contract_item_mutation();

create function app.reject_frozen_installation_contract_version_commercial_mutation()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  if old.status is distinct from new.status and not (
    (old.status = 'draft' and new.status = 'sent')
    or (old.status = 'sent' and new.status in ('withdrawn', 'rejected', 'expired', 'confirmed'))
  ) then
    raise exception using errcode = 'P0001', message = 'WEILU_INSTALLATION_CONTRACT_VERSION_FROZEN';
  end if;
  if old.status <> 'draft' and (
    new.contract_id is distinct from old.contract_id
    or new.version_number is distinct from old.version_number
    or new.survey_version_id is distinct from old.survey_version_id
    or new.currency is distinct from old.currency
    or new.total_amount_minor is distinct from old.total_amount_minor
  ) then
    raise exception using errcode = 'P0001', message = 'WEILU_INSTALLATION_CONTRACT_VERSION_FROZEN';
  end if;
  return new;
end
$$;

create trigger installation_contract_versions_frozen_commercial_update
before update on app.installation_contract_versions
for each row execute function app.reject_frozen_installation_contract_version_commercial_mutation();

create function app.installation_contract_version_json(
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
    'contractId', version.contract_id,
    'versionNumber', version.version_number,
    'stateVersion', version.state_version,
    'status', version.status,
    'frozen', version.status <> 'draft',
    'validForDays', 7,
    'surveyVersion', app.survey_version_json(version.sandbox_id, version.survey_version_id),
    'items', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id', item.id,
            'itemType', item.item_type,
            'productModel', item.product_model,
            'description', item.description,
            'quantity', item.quantity,
            'unitPriceMinor', item.unit_price_minor,
            'lineTotalMinor', item.line_total_minor
          ) order by item.sort_order
        ),
        '[]'::jsonb
      )
      from app.installation_contract_items item
      where item.sandbox_id = version.sandbox_id
        and item.contract_version_id = version.id
    ),
    'currency', version.currency,
    'totalAmountMinor', version.total_amount_minor,
    'createdAt', version.created_at,
    'sentAt', version.sent_at,
    'expiresAt', version.expires_at,
    'customerDecision', version.customer_decision,
    'decidedAt', version.decided_at,
    'decidedBy', case when decider.identity_key is null then null else jsonb_build_object(
      'identityKey', decider.identity_key,
      'displayName', decider.display_name,
      'role', decider.role_key
    ) end
  )
  from app.installation_contract_versions version
  left join app.sandbox_role_presets decider
    on decider.sandbox_id = version.sandbox_id
   and decider.identity_key = version.decided_by_identity_key
  where version.sandbox_id = p_sandbox_id and version.id = p_version_id
$$;

create function app.installation_contract_summary_json(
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
    'customer', jsonb_build_object(
      'key', customer.customer_key,
      'displayName', customer.display_name
    ),
    'site', jsonb_build_object(
      'id', site.id,
      'name', site.name,
      'address', site.address
    ),
    'currentVersion', app.installation_contract_version_json(contract.sandbox_id, contract.current_version_id),
    'activeVersionId', contract.active_version_id,
    'activatedAt', contract.activated_at
  )
  from app.installation_contracts contract
  join app.demo_customers customer
    on customer.sandbox_id = contract.sandbox_id
   and customer.customer_key = contract.customer_key
  join app.crm_customer_sites site
    on site.sandbox_id = contract.sandbox_id
   and site.customer_key = contract.customer_key
   and site.id = contract.site_id
  where contract.sandbox_id = p_sandbox_id and contract.id = p_contract_id
$$;

create function app.installation_contract_session_identity(
  p_sandbox_id uuid,
  p_session_token_hash text
)
returns text
language plpgsql
stable
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity_key text;
begin
  select session.current_identity_key into v_identity_key
  from app.sandbox_sessions session
  where session.sandbox_id = p_sandbox_id
    and session.token_hash = p_session_token_hash
    and session.expires_at > transaction_timestamp();
  if not found then
    raise exception using errcode = 'P0001', message = 'WEILU_SANDBOX_SESSION_INVALID';
  end if;
  return v_identity_key;
end
$$;

create function app.list_installation_contracts(
  p_sandbox_id uuid,
  p_session_token_hash text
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
  v_identity_key := app.installation_contract_session_identity(p_sandbox_id, p_session_token_hash);
  if v_identity_key not in ('sales', 'supervisor', 'customer_admin', 'customer_operator') then
    raise exception using errcode = 'P0001', message = 'WEILU_INSTALLATION_CONTRACT_ACCESS_FORBIDDEN';
  end if;
  v_customer_scope := v_identity_key in ('customer_admin', 'customer_operator');
  return query select jsonb_build_object(
    'contracts', coalesce(
      jsonb_agg(
        app.installation_contract_summary_json(contract.sandbox_id, contract.id)
        || jsonb_build_object(
          'currentVersion', app.installation_contract_version_json(
            contract.sandbox_id,
            case when v_customer_scope then (
              select version.id
              from app.installation_contract_versions version
              where version.sandbox_id = contract.sandbox_id
                and version.contract_id = contract.id
                and version.status <> 'draft'
              order by version.version_number desc
              limit 1
            ) else contract.current_version_id end
          )
        )
        order by contract.created_at desc
      ),
      '[]'::jsonb
    )
  )
  from app.installation_contracts contract
  where contract.sandbox_id = p_sandbox_id
    and (
      v_identity_key in ('sales', 'supervisor')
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
    and (
      not v_customer_scope
      or exists (
        select 1
        from app.installation_contract_versions version
        where version.sandbox_id = contract.sandbox_id
          and version.contract_id = contract.id
          and version.status <> 'draft'
      )
    );
end
$$;

create function app.get_installation_contract(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_contract_id uuid
)
returns table (payload jsonb)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity_key text;
  v_contract app.installation_contracts%rowtype;
  v_customer_scope boolean := false;
  v_visible_version_id uuid;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  v_identity_key := app.installation_contract_session_identity(p_sandbox_id, p_session_token_hash);
  select contract.* into v_contract
  from app.installation_contracts contract
  where contract.sandbox_id = p_sandbox_id and contract.id = p_contract_id;
  if not found then return; end if;
  if v_identity_key in ('sales', 'supervisor') then
    null;
  elsif v_identity_key in ('customer_admin', 'customer_operator') and exists (
    select 1
    from app.customer_portal_memberships membership
    join app.customer_portal_users portal_user
      on portal_user.sandbox_id = membership.sandbox_id
     and portal_user.id = membership.portal_user_id
    where membership.sandbox_id = p_sandbox_id
      and membership.customer_key = v_contract.customer_key
      and membership.status = 'active'
      and portal_user.identity_key = v_identity_key
  ) then
    v_customer_scope := true;
  else
    return;
  end if;
  if v_customer_scope then
    select version.id into v_visible_version_id
    from app.installation_contract_versions version
    where version.sandbox_id = v_contract.sandbox_id
      and version.contract_id = v_contract.id
      and version.status <> 'draft'
    order by version.version_number desc
    limit 1;
    if v_visible_version_id is null then return; end if;
  else
    v_visible_version_id := v_contract.current_version_id;
  end if;
  return query select app.installation_contract_summary_json(v_contract.sandbox_id, v_contract.id)
  || jsonb_build_object(
    'currentVersion', app.installation_contract_version_json(v_contract.sandbox_id, v_visible_version_id),
    'history', (
      select coalesce(
        jsonb_agg(app.installation_contract_version_json(version.sandbox_id, version.id) order by version.version_number desc),
        '[]'::jsonb
      )
      from app.installation_contract_versions version
      where version.sandbox_id = v_contract.sandbox_id
        and version.contract_id = v_contract.id
        and (not v_customer_scope or version.status <> 'draft')
    ),
    'timeline', (
      select coalesce(
        jsonb_agg(jsonb_build_object(
          'id', event.id,
          'eventKey', event.event_key,
          'summary', event.summary,
          'occurredAt', event.occurred_at
        ) order by event.occurred_at desc),
        '[]'::jsonb
      )
      from app.installation_contract_timeline_events event
      where event.sandbox_id = v_contract.sandbox_id
        and event.contract_id = v_contract.id
        and (not v_customer_scope or event.visibility = 'customer')
    )
  );
end
$$;

create function app.seed_versioned_installation_contracts(p_sandbox_id uuid)
returns void
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_anchor_at timestamptz;
  v_contract_id uuid := app.demo_seed_uuid(p_sandbox_id, 'versioned-installation-contract-primary');
  v_site_id uuid;
  v_survey_task_id uuid := app.demo_seed_uuid(p_sandbox_id, 'contract-installable-survey-task');
  v_survey_version_id uuid := app.demo_seed_uuid(p_sandbox_id, 'contract-installable-survey-version');
  v_v1 uuid := app.demo_seed_uuid(p_sandbox_id, 'installation-contract-version-1');
  v_v2 uuid := app.demo_seed_uuid(p_sandbox_id, 'installation-contract-version-2');
  v_v3 uuid := app.demo_seed_uuid(p_sandbox_id, 'installation-contract-version-3');
  v_contract_date text;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);
  select sandbox.created_at into strict v_anchor_at
  from app.demo_sandboxes sandbox where sandbox.id = p_sandbox_id;
  select site.id into v_site_id
  from app.crm_customer_sites site
  where site.sandbox_id = p_sandbox_id
    and site.customer_key = 'qingcheng-yunqili'
  order by site.created_at
  limit 1;
  if v_site_id is null then return; end if;
  v_contract_date := to_char((v_anchor_at - interval '173 days') at time zone 'Asia/Shanghai', 'YYYYMMDD');

  insert into app.survey_tasks (
    sandbox_id, id, reference, customer_key, site_id, required_skills,
    required_qualification, access_starts_at, access_ends_at,
    proposed_starts_at, proposed_ends_at, status, version, created_at
  ) values (
    p_sandbox_id, v_survey_task_id, 'SV-CONTRACT-003', 'qingcheng-yunqili', v_site_id,
    array['site-survey', 'ac-7kw']::text[], 'low-voltage-field',
    v_anchor_at - interval '180 days', v_anchor_at - interval '179 days',
    v_anchor_at - interval '180 days', v_anchor_at - interval '180 days' + interval '2 hours',
    'submitted', 2, v_anchor_at - interval '181 days'
  ) on conflict on constraint survey_tasks_pkey do nothing;

  insert into app.survey_versions (
    sandbox_id, id, task_id, source_draft_session_id, version_number, revision_kind,
    corrects_version_id, correction_reason, checklist, result, conclusion,
    submitted_by_identity_key, submitted_at
  ) values (
    p_sandbox_id, v_survey_version_id, v_survey_task_id,
    app.demo_seed_uuid(p_sandbox_id, 'contract-installable-survey-draft'),
    1, 'initial', null, null,
    jsonb_build_object(
      'siteAuthorization', '已核验合成站点授权',
      'propertyStatus', '合成物业条件满足安装',
      'powerSupplyStatus', '单相 220V 供电状态稳定',
      'capacityAssessment', '容量满足四台 7kW 设备方案',
      'protectionAssessment', '独立保护配置可按方案实施',
      'routeAssessment', '线路路径可施工',
      'locationAssessment', '安装位置满足维护间距',
      'environmentAssessment', '遮雨、通风与防撞条件满足',
      'fireRiskAssessment', '未见即时消防危险'
    ),
    'installable', '工程师结论为可安装，供安装合同引用。',
    'engineer', v_anchor_at - interval '179 days'
  ) on conflict on constraint survey_versions_pkey do nothing;

  insert into app.installation_contracts (
    sandbox_id, id, reference, customer_key, site_id, status,
    current_version_id, created_by_identity_key, created_at
  ) values (
    p_sandbox_id, v_contract_id, 'ICV-' || v_contract_date || '-003',
    'qingcheng-yunqili', v_site_id, 'proposal', null, 'sales',
    v_anchor_at - interval '176 days'
  ) on conflict on constraint installation_contracts_pkey do nothing;

  insert into app.installation_contract_versions (
    sandbox_id, id, contract_id, version_number, state_version, status,
    survey_version_id, total_amount_minor, created_by_identity_key, created_at,
    sent_at, expires_at, customer_decision, decided_by_identity_key, decided_at
  ) values
    (p_sandbox_id, v_v1, v_contract_id, 1, 1, 'draft', v_survey_version_id, 3060000, 'sales', v_anchor_at - interval '176 days', null, null, null, null, null),
    (p_sandbox_id, v_v2, v_contract_id, 2, 1, 'draft', v_survey_version_id, 3160000, 'sales', v_anchor_at - interval '12 days', null, null, null, null, null),
    (p_sandbox_id, v_v3, v_contract_id, 3, 1, 'draft', v_survey_version_id, 3280000, 'sales', v_anchor_at - interval '2 days', null, null, null, null, null)
  on conflict on constraint installation_contract_versions_pkey do nothing;

  update app.installation_contracts contract
  set current_version_id = v_v3
  where contract.sandbox_id = p_sandbox_id
    and contract.id = v_contract_id
    and contract.current_version_id is null;

  insert into app.installation_contract_items (
    sandbox_id, id, contract_version_id, sort_order, item_type,
    product_model, description, quantity, unit_price_minor
  ) values
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'contract-v1-product'), v_v1, 1, 'product', 'MC-AC7', '7kW 壁挂式交流充电设备', 4, 580000),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'contract-v1-install'), v_v1, 2, 'installation_service', null, '标准安装服务', 4, 150000),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'contract-v1-extra'), v_v1, 3, 'extra_construction', null, '停车区基础额外施工', 1, 140000),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'contract-v2-product'), v_v2, 1, 'product', 'MC-AC7', '7kW 壁挂式交流充电设备', 4, 590000),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'contract-v2-install'), v_v2, 2, 'installation_service', null, '标准安装服务', 4, 150000),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'contract-v2-extra'), v_v2, 3, 'extra_construction', null, '停车区防撞额外施工', 1, 200000),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'contract-v3-product'), v_v3, 1, 'product', 'MC-AC7', '7kW 壁挂式交流充电设备', 4, 600000),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'contract-v3-install'), v_v3, 2, 'installation_service', null, '标准安装服务', 4, 150000),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'contract-v3-extra'), v_v3, 3, 'extra_construction', null, '停车区防撞与线路额外施工', 1, 280000)
  on conflict on constraint installation_contract_items_pkey do nothing;

  update app.installation_contract_versions version
  set status = 'sent',
      sent_at = v_anchor_at - interval '175 days',
      expires_at = v_anchor_at - interval '168 days'
  where version.sandbox_id = p_sandbox_id and version.id = v_v1;
  update app.installation_contract_versions version
  set state_version = 2, status = 'withdrawn'
  where version.sandbox_id = p_sandbox_id and version.id = v_v1;
  update app.installation_contract_versions version
  set status = 'sent',
      sent_at = v_anchor_at - interval '10 days',
      expires_at = v_anchor_at - interval '3 days'
  where version.sandbox_id = p_sandbox_id and version.id = v_v2;
  update app.installation_contract_versions version
  set state_version = 2,
      status = 'rejected',
      customer_decision = 'rejected',
      decided_by_identity_key = 'customer_admin',
      decided_at = v_anchor_at - interval '9 days'
  where version.sandbox_id = p_sandbox_id and version.id = v_v2;
  update app.installation_contract_versions version
  set state_version = 2,
      status = 'sent',
      sent_at = v_anchor_at - interval '1 day',
      expires_at = v_anchor_at + interval '6 days'
  where version.sandbox_id = p_sandbox_id and version.id = v_v3;

  insert into app.installation_contract_timeline_events (
    sandbox_id, id, contract_id, contract_version_id, event_key, summary,
    actor_key, visibility, occurred_at
  ) values
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'contract-v1-withdrawn-event'), v_contract_id, v_v1, 'contract-version-withdrawn', '销售撤回安装合同 V1。', 'sales', 'customer', v_anchor_at - interval '174 days'),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'contract-v2-rejected-event'), v_contract_id, v_v2, 'contract-version-rejected', '客户管理员拒绝安装合同 V2。', 'customer_admin', 'customer', v_anchor_at - interval '9 days'),
    (p_sandbox_id, app.demo_seed_uuid(p_sandbox_id, 'contract-v3-sent-event'), v_contract_id, v_v3, 'contract-version-sent', '安装合同 V3 已冻结发送，七个自然日内有效。', 'sales', 'customer', v_anchor_at - interval '1 day')
  on conflict on constraint installation_contract_timeline_events_pkey do nothing;
end
$$;

create function app.provision_demo_sandbox_v9(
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
  from app.provision_demo_sandbox_v8(
    p_sandbox_id, p_request_id, p_session_token_hash, p_mode
  );
  if not v_base.replayed then
    perform app.seed_versioned_installation_contracts(p_sandbox_id);
  end if;
  return query select
    v_base.sandbox_id, v_base.generation, v_base.created_at, v_base.expires_at,
    v_base.tour_entry, v_base.replayed, v_base.identity_key,
    v_base.display_name, v_base.role_key, v_base.scope_label,
    v_base.responsibility, v_base.default_screen, v_base.identity_revision,
    v_base.available_identities, v_base.seed_snapshot, v_base.journey_snapshot;
end
$$;

select app.seed_versioned_installation_contracts(sandbox.id)
from app.demo_sandboxes sandbox;

revoke all on app.installation_contracts from public;
revoke all on app.installation_contract_versions from public;
revoke all on app.installation_contract_items from public;
revoke all on app.installation_contract_timeline_events from public;
revoke all on function app.installation_contract_version_json(uuid, uuid) from public;
revoke all on function app.installation_contract_summary_json(uuid, uuid) from public;
revoke all on function app.installation_contract_session_identity(uuid, text) from public;
revoke all on function app.list_installation_contracts(uuid, text) from public;
revoke all on function app.get_installation_contract(uuid, text, uuid) from public;
revoke all on function app.seed_versioned_installation_contracts(uuid) from public;
revoke all on function app.provision_demo_sandbox_v9(uuid, uuid, text, text) from public;

grant select, insert, update on app.installation_contracts to weilu_app;
grant select, insert, update on app.installation_contract_versions to weilu_app;
grant select, insert, update, delete on app.installation_contract_items to weilu_app;
grant select, insert on app.installation_contract_timeline_events to weilu_app;
grant execute on function app.installation_contract_version_json(uuid, uuid) to weilu_app;
grant execute on function app.installation_contract_summary_json(uuid, uuid) to weilu_app;
grant execute on function app.installation_contract_session_identity(uuid, text) to weilu_app;
grant execute on function app.list_installation_contracts(uuid, text) to weilu_app;
grant execute on function app.get_installation_contract(uuid, text, uuid) to weilu_app;
grant execute on function app.seed_versioned_installation_contracts(uuid) to weilu_app;
grant execute on function app.provision_demo_sandbox_v9(uuid, uuid, text, text) to weilu_app;

create table app.installation_contract_command_records (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  idempotency_key uuid not null,
  contract_id uuid not null,
  contract_version_id uuid not null,
  identity_key text not null,
  command_key text not null,
  payload_snapshot jsonb not null,
  result_snapshot jsonb not null,
  completed_at timestamptz not null,
  primary key (sandbox_id, idempotency_key),
  constraint installation_contract_commands_contract_fk
    foreign key (sandbox_id, contract_id)
    references app.installation_contracts (sandbox_id, id)
    on delete cascade,
  constraint installation_contract_commands_version_fk
    foreign key (sandbox_id, contract_version_id)
    references app.installation_contract_versions (sandbox_id, id),
  constraint installation_contract_commands_identity_fk
    foreign key (sandbox_id, identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
    on delete cascade
);

create table app.installation_contract_audit_events (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  contract_id uuid not null,
  contract_version_id uuid,
  identity_key text,
  role_snapshot text not null,
  action_key text not null,
  outcome text not null check (outcome in ('allowed', 'denied')),
  reason_code text,
  before_snapshot jsonb not null default '{}'::jsonb,
  after_snapshot jsonb not null default '{}'::jsonb,
  correlation_number text not null,
  idempotency_key uuid,
  occurred_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint installation_contract_audit_contract_fk
    foreign key (sandbox_id, contract_id)
    references app.installation_contracts (sandbox_id, id)
    on delete cascade,
  constraint installation_contract_audit_version_fk
    foreign key (sandbox_id, contract_version_id)
    references app.installation_contract_versions (sandbox_id, id),
  constraint installation_contract_audit_identity_fk
    foreign key (sandbox_id, identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
    on delete cascade
);

create table app.installation_projects (
  sandbox_id uuid not null references app.demo_sandboxes (id) on delete cascade,
  id uuid not null,
  reference text not null,
  contract_id uuid not null,
  contract_version_id uuid not null,
  customer_key text not null,
  site_id uuid not null,
  status text not null default 'pending_schedule' check (
    status in ('pending_schedule', 'scheduled', 'installing', 'pending_customer_acceptance', 'completed', 'remediation', 'suspended', 'cancelled')
  ),
  created_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint installation_projects_reference_unique unique (sandbox_id, reference),
  constraint installation_projects_contract_unique unique (sandbox_id, contract_id),
  constraint installation_projects_contract_fk
    foreign key (sandbox_id, contract_id)
    references app.installation_contracts (sandbox_id, id),
  constraint installation_projects_contract_version_fk
    foreign key (sandbox_id, contract_id, contract_version_id)
    references app.installation_contract_versions (sandbox_id, contract_id, id),
  constraint installation_projects_site_fk
    foreign key (sandbox_id, customer_key, site_id)
    references app.crm_customer_sites (sandbox_id, customer_key, id)
);

alter table app.installation_contract_command_records enable row level security;
alter table app.installation_contract_command_records force row level security;
alter table app.installation_contract_audit_events enable row level security;
alter table app.installation_contract_audit_events force row level security;
alter table app.installation_projects enable row level security;
alter table app.installation_projects force row level security;

create policy installation_contract_commands_current_sandbox on app.installation_contract_command_records
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy installation_contract_audit_current_sandbox on app.installation_contract_audit_events
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);
create policy installation_projects_current_sandbox on app.installation_projects
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create function app.save_installation_contract_draft(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_contract_id uuid,
  p_expected_version integer,
  p_survey_version_id uuid,
  p_items jsonb,
  p_now timestamptz
)
returns table (result_snapshot jsonb, error_code text)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_contract app.installation_contracts%rowtype;
  v_version app.installation_contract_versions%rowtype;
  v_total bigint;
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
  from app.installation_contracts contract
  where contract.sandbox_id = p_sandbox_id and contract.id = p_contract_id
  for update;
  if not found then
    return query select null::jsonb, 'WEILU_INSTALLATION_CONTRACT_NOT_FOUND'::text;
    return;
  end if;
  select version.* into strict v_version
  from app.installation_contract_versions version
  where version.sandbox_id = p_sandbox_id and version.id = v_contract.current_version_id
  for update;
  if v_identity.identity_key <> 'sales' then
    return query select null::jsonb, 'WEILU_INSTALLATION_CONTRACT_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  if v_version.status <> 'draft' then
    return query select null::jsonb, 'WEILU_INSTALLATION_CONTRACT_STATE_INVALID'::text;
    return;
  end if;
  if v_version.state_version <> p_expected_version then
    return query select null::jsonb, 'WEILU_OBJECT_VERSION_MISMATCH'::text;
    return;
  end if;
  if not exists (
    select 1
    from app.survey_versions survey_version
    join app.survey_tasks task
      on task.sandbox_id = survey_version.sandbox_id
     and task.id = survey_version.task_id
    where survey_version.sandbox_id = p_sandbox_id
      and survey_version.id = p_survey_version_id
      and survey_version.result = 'installable'
      and task.customer_key = v_contract.customer_key
      and task.site_id = v_contract.site_id
  ) then
    return query select null::jsonb, 'WEILU_INSTALLATION_CONTRACT_SURVEY_INVALID'::text;
    return;
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    return query select null::jsonb, 'WEILU_INSTALLATION_CONTRACT_ITEMS_INVALID'::text;
    return;
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_items) as item(
      "itemType" text,
      "productModel" text,
      description text,
      quantity integer,
      "unitPriceMinor" integer
    )
    where item."itemType" not in ('product', 'installation_service', 'extra_construction')
      or nullif(btrim(item.description), '') is null
      or item.quantity is null or item.quantity <= 0
      or item."unitPriceMinor" is null or item."unitPriceMinor" < 0
      or (item."itemType" = 'product' and nullif(btrim(item."productModel"), '') is null)
      or (item."itemType" <> 'product' and item."productModel" is not null)
  ) then
    return query select null::jsonb, 'WEILU_INSTALLATION_CONTRACT_ITEMS_INVALID'::text;
    return;
  end if;
  select sum(item.quantity::bigint * item."unitPriceMinor"::bigint) into v_total
  from jsonb_to_recordset(p_items) as item(quantity integer, "unitPriceMinor" integer);
  if v_total is null or v_total > 2147483647 then
    return query select null::jsonb, 'WEILU_INSTALLATION_CONTRACT_ITEMS_INVALID'::text;
    return;
  end if;

  delete from app.installation_contract_items item
  where item.sandbox_id = p_sandbox_id
    and item.contract_version_id = v_version.id;
  insert into app.installation_contract_items (
    sandbox_id, id, contract_version_id, sort_order, item_type,
    product_model, description, quantity, unit_price_minor
  )
  select
    p_sandbox_id,
    gen_random_uuid(),
    v_version.id,
    item.ordinality::integer,
    item.value ->> 'itemType',
    item.value ->> 'productModel',
    item.value ->> 'description',
    (item.value ->> 'quantity')::integer,
    (item.value ->> 'unitPriceMinor')::integer
  from jsonb_array_elements(p_items) with ordinality as item(value, ordinality);
  update app.installation_contract_versions version
  set survey_version_id = p_survey_version_id,
      total_amount_minor = v_total::integer,
      state_version = version.state_version + 1
  where version.sandbox_id = p_sandbox_id and version.id = v_version.id;
  insert into app.installation_contract_audit_events (
    sandbox_id, contract_id, contract_version_id, identity_key, role_snapshot,
    action_key, outcome, before_snapshot, after_snapshot, correlation_number,
    occurred_at
  ) values (
    p_sandbox_id, v_contract.id, v_version.id, v_identity.identity_key,
    v_identity.role_key, 'save-contract-draft', 'allowed',
    jsonb_build_object('stateVersion', v_version.state_version, 'totalAmountMinor', v_version.total_amount_minor),
    jsonb_build_object('stateVersion', v_version.state_version + 1, 'totalAmountMinor', v_total),
    'ICA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)), p_now
  );
  return query select app.installation_contract_version_json(p_sandbox_id, v_version.id), null::text;
end
$$;

create function app.execute_installation_contract_command(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_contract_id uuid,
  p_expected_version integer,
  p_idempotency_key uuid,
  p_command_key text,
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
  v_contract app.installation_contracts%rowtype;
  v_version app.installation_contract_versions%rowtype;
  v_existing app.installation_contract_command_records%rowtype;
  v_payload jsonb;
  v_result jsonb;
  v_new_version_id uuid;
  v_new_version_number integer;
  v_event_key text;
  v_summary text;
  v_visibility text := 'customer';
  v_before jsonb;
  v_project_id uuid;
  v_project jsonb;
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
  from app.installation_contracts contract
  where contract.sandbox_id = p_sandbox_id and contract.id = p_contract_id
  for update;
  if not found then
    return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_CONTRACT_NOT_FOUND'::text;
    return;
  end if;
  select version.* into strict v_version
  from app.installation_contract_versions version
  where version.sandbox_id = p_sandbox_id and version.id = v_contract.current_version_id
  for update;
  v_payload := jsonb_build_object(
    'contractId', p_contract_id,
    'expectedVersion', p_expected_version,
    'commandKey', p_command_key
  );
  select command.* into v_existing
  from app.installation_contract_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.identity_key <> v_identity.identity_key
      or v_existing.payload_snapshot <> v_payload then
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_CONTRACT_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true, v_existing.completed_at, null::text;
    return;
  end if;
  if p_command_key not in ('withdraw', 'create-version', 'send', 'reject', 'confirm') then
    return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_CONTRACT_STATE_INVALID'::text;
    return;
  end if;
  if p_command_key in ('withdraw', 'create-version', 'send')
    and v_identity.identity_key <> 'sales' then
    insert into app.installation_contract_audit_events (
      sandbox_id, contract_id, contract_version_id, identity_key, role_snapshot,
      action_key, outcome, reason_code, correlation_number, idempotency_key, occurred_at
    ) values (
      p_sandbox_id, v_contract.id, v_version.id, v_identity.identity_key,
      v_identity.role_key, p_command_key, 'denied', 'sales_required',
      'ICA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
      p_idempotency_key, p_now
    );
    return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_CONTRACT_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  if p_command_key in ('reject', 'confirm') and (
    v_identity.identity_key <> 'customer_admin'
    or not exists (
      select 1
      from app.customer_portal_memberships membership
      join app.customer_portal_users portal_user
        on portal_user.sandbox_id = membership.sandbox_id
       and portal_user.id = membership.portal_user_id
      where membership.sandbox_id = p_sandbox_id
        and membership.customer_key = v_contract.customer_key
        and membership.status = 'active'
        and membership.membership_role = 'customer_admin'
        and portal_user.identity_key = v_identity.identity_key
    )
  ) then
    insert into app.installation_contract_audit_events (
      sandbox_id, contract_id, contract_version_id, identity_key, role_snapshot,
      action_key, outcome, reason_code, correlation_number, idempotency_key, occurred_at
    ) values (
      p_sandbox_id, v_contract.id, v_version.id, v_identity.identity_key,
      v_identity.role_key, p_command_key, 'denied', 'customer_admin_required',
      'ICA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
      p_idempotency_key, p_now
    );
    return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_CONTRACT_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  if v_version.state_version <> p_expected_version then
    return query select null::jsonb, false, p_now, 'WEILU_OBJECT_VERSION_MISMATCH'::text;
    return;
  end if;
  v_before := jsonb_build_object(
    'versionNumber', v_version.version_number,
    'status', v_version.status,
    'stateVersion', v_version.state_version
  );

  if p_command_key = 'withdraw' then
    if v_version.status <> 'sent' or v_version.expires_at <= p_now then
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_CONTRACT_STATE_INVALID'::text;
      return;
    end if;
    update app.installation_contract_versions version
    set status = 'withdrawn', state_version = version.state_version + 1
    where version.sandbox_id = p_sandbox_id and version.id = v_version.id;
    v_event_key := 'contract-version-withdrawn';
    v_summary := format('销售撤回安装合同 V%s。', v_version.version_number);
  elsif p_command_key = 'create-version' then
    if v_version.status not in ('withdrawn', 'rejected', 'expired')
      or v_contract.status <> 'proposal' then
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_CONTRACT_STATE_INVALID'::text;
      return;
    end if;
    select max(version.version_number) + 1 into v_new_version_number
    from app.installation_contract_versions version
    where version.sandbox_id = p_sandbox_id and version.contract_id = v_contract.id;
    v_new_version_id := gen_random_uuid();
    insert into app.installation_contract_versions (
      sandbox_id, id, contract_id, version_number, survey_version_id,
      total_amount_minor, created_by_identity_key, created_at
    ) values (
      p_sandbox_id, v_new_version_id, v_contract.id, v_new_version_number,
      v_version.survey_version_id, v_version.total_amount_minor,
      v_identity.identity_key, p_now
    );
    insert into app.installation_contract_items (
      sandbox_id, id, contract_version_id, sort_order, item_type,
      product_model, description, quantity, unit_price_minor
    )
    select p_sandbox_id, gen_random_uuid(), v_new_version_id, item.sort_order,
      item.item_type, item.product_model, item.description, item.quantity,
      item.unit_price_minor
    from app.installation_contract_items item
    where item.sandbox_id = p_sandbox_id
      and item.contract_version_id = v_version.id
    order by item.sort_order;
    update app.installation_contracts contract
    set current_version_id = v_new_version_id
    where contract.sandbox_id = p_sandbox_id and contract.id = v_contract.id;
    v_version.id := v_new_version_id;
    v_event_key := 'contract-version-created';
    v_summary := format('销售创建安装合同 V%s 草稿，旧版本保持不变。', v_new_version_number);
    v_visibility := 'internal';
  elsif p_command_key = 'send' then
    if v_version.status <> 'draft'
      or not exists (
        select 1 from app.installation_contract_items item
        where item.sandbox_id = p_sandbox_id
          and item.contract_version_id = v_version.id
      ) then
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_CONTRACT_STATE_INVALID'::text;
      return;
    end if;
    update app.installation_contract_versions version
    set status = 'sent', state_version = version.state_version + 1,
        sent_at = p_now, expires_at = p_now + interval '7 days'
    where version.sandbox_id = p_sandbox_id and version.id = v_version.id;
    v_event_key := 'contract-version-sent';
    v_summary := format('安装合同 V%s 已冻结发送，七个自然日内有效。', v_version.version_number);
  elsif p_command_key = 'reject' then
    if v_version.status <> 'sent' or v_version.expires_at <= p_now then
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_CONTRACT_STATE_INVALID'::text;
      return;
    end if;
    update app.installation_contract_versions version
    set status = 'rejected', state_version = version.state_version + 1,
        customer_decision = 'rejected',
        decided_by_identity_key = v_identity.identity_key,
        decided_at = p_now
    where version.sandbox_id = p_sandbox_id and version.id = v_version.id;
    v_event_key := 'contract-version-rejected';
    v_summary := format('客户管理员拒绝安装合同 V%s。', v_version.version_number);
  elsif p_command_key = 'confirm' then
    if v_version.status <> 'sent' or v_version.expires_at <= p_now
      or v_contract.status <> 'proposal' then
      return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_CONTRACT_STATE_INVALID'::text;
      return;
    end if;
    update app.installation_contract_versions version
    set status = 'confirmed', state_version = version.state_version + 1,
        customer_decision = 'confirmed',
        decided_by_identity_key = v_identity.identity_key,
        decided_at = p_now
    where version.sandbox_id = p_sandbox_id and version.id = v_version.id;
    update app.installation_contracts contract
    set status = 'active', active_version_id = v_version.id, activated_at = p_now
    where contract.sandbox_id = p_sandbox_id and contract.id = v_contract.id;
    v_project_id := gen_random_uuid();
    insert into app.installation_projects (
      sandbox_id, id, reference, contract_id, contract_version_id,
      customer_key, site_id, status, created_at
    ) values (
      p_sandbox_id, v_project_id,
      'IP-' || to_char(p_now at time zone 'Asia/Shanghai', 'YYYYMMDD') || '-003',
      v_contract.id, v_version.id, v_contract.customer_key, v_contract.site_id,
      'pending_schedule', p_now
    );
    v_project := jsonb_build_object(
      'id', v_project_id,
      'reference', 'IP-' || to_char(p_now at time zone 'Asia/Shanghai', 'YYYYMMDD') || '-003',
      'contractId', v_contract.id,
      'contractVersionId', v_version.id,
      'customerKey', v_contract.customer_key,
      'siteId', v_contract.site_id,
      'status', 'pending_schedule',
      'createdAt', p_now
    );
    v_event_key := 'contract-version-confirmed';
    v_summary := format('客户管理员完成安装合同 V%s 演示业务确认，安装项目已创建。', v_version.version_number);
  else
    return query select null::jsonb, false, p_now, 'WEILU_INSTALLATION_CONTRACT_STATE_INVALID'::text;
    return;
  end if;

  select version.* into strict v_version
  from app.installation_contract_versions version
  where version.sandbox_id = p_sandbox_id and version.id = v_version.id;

  insert into app.installation_contract_timeline_events (
    sandbox_id, contract_id, contract_version_id, event_key, summary,
    actor_key, visibility, occurred_at
  ) values (
    p_sandbox_id, v_contract.id, v_version.id, v_event_key, v_summary,
    v_identity.identity_key, v_visibility, p_now
  );
  v_result := jsonb_build_object(
    'contract', app.installation_contract_summary_json(p_sandbox_id, v_contract.id),
    'version', app.installation_contract_version_json(p_sandbox_id, v_version.id)
  ) || case when v_project is null then '{}'::jsonb else jsonb_build_object('project', v_project) end;
  insert into app.installation_contract_audit_events (
    sandbox_id, contract_id, contract_version_id, identity_key, role_snapshot,
    action_key, outcome, before_snapshot, after_snapshot, correlation_number,
    idempotency_key, occurred_at
  ) values (
    p_sandbox_id, v_contract.id, v_version.id, v_identity.identity_key,
    v_identity.role_key, p_command_key, 'allowed',
    v_before,
    jsonb_build_object('version', v_result -> 'version'),
    'ICA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
    p_idempotency_key, p_now
  );
  insert into app.installation_contract_command_records (
    sandbox_id, idempotency_key, contract_id, contract_version_id,
    identity_key, command_key, payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_contract.id, v_version.id,
    v_identity.identity_key, p_command_key, v_payload, v_result, p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

revoke all on app.installation_contract_command_records from public;
revoke all on app.installation_contract_audit_events from public;
revoke all on app.installation_projects from public;
revoke all on function app.save_installation_contract_draft(uuid, text, integer, uuid, integer, uuid, jsonb, timestamptz) from public;
revoke all on function app.execute_installation_contract_command(uuid, text, integer, uuid, integer, uuid, text, timestamptz) from public;

grant select, insert on app.installation_contract_command_records to weilu_app;
grant select, insert on app.installation_contract_audit_events to weilu_app;
grant select, insert on app.installation_projects to weilu_app;
grant execute on function app.save_installation_contract_draft(uuid, text, integer, uuid, integer, uuid, jsonb, timestamptz) to weilu_app;
grant execute on function app.execute_installation_contract_command(uuid, text, integer, uuid, integer, uuid, text, timestamptz) to weilu_app;

create function app.advance_due_installation_contract_versions(p_as_of timestamptz)
returns integer
language plpgsql
security definer
set search_path = app, pg_temp
as $$
declare
  v_record record;
  v_count integer := 0;
begin
  for v_record in
    select contract.sandbox_id, contract.id as contract_id,
      version.id as version_id, version.version_number, version.state_version
    from app.installation_contracts contract
    join app.installation_contract_versions version
      on version.sandbox_id = contract.sandbox_id
     and version.id = contract.current_version_id
    where contract.status = 'proposal'
      and version.status = 'sent'
      and version.expires_at <= p_as_of
    order by version.expires_at, version.id
    for update of version skip locked
  loop
    update app.installation_contract_versions version
    set status = 'expired', state_version = version.state_version + 1
    where version.sandbox_id = v_record.sandbox_id
      and version.id = v_record.version_id
      and version.status = 'sent';
    if not found then continue; end if;
    insert into app.installation_contract_timeline_events (
      sandbox_id, contract_id, contract_version_id, event_key, summary,
      actor_key, visibility, occurred_at
    ) values (
      v_record.sandbox_id, v_record.contract_id, v_record.version_id,
      'contract-version-expired',
      format('安装合同 V%s 已超过七个自然日有效期。', v_record.version_number),
      null, 'customer', p_as_of
    );
    insert into app.installation_contract_audit_events (
      sandbox_id, contract_id, contract_version_id, identity_key, role_snapshot,
      action_key, outcome, before_snapshot, after_snapshot, correlation_number,
      occurred_at
    ) values (
      v_record.sandbox_id, v_record.contract_id, v_record.version_id, null,
      '后台任务', 'expire', 'allowed',
      jsonb_build_object('status', 'sent', 'stateVersion', v_record.state_version),
      jsonb_build_object('status', 'expired', 'stateVersion', v_record.state_version + 1),
      'ICA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
      p_as_of
    );
    v_count := v_count + 1;
  end loop;
  return v_count;
end
$$;

revoke all on function app.advance_due_installation_contract_versions(timestamptz) from public;
grant execute on function app.advance_due_installation_contract_versions(timestamptz) to weilu_cleanup;
