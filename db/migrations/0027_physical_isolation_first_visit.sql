create table app.service_visit_physical_isolation_records (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  visit_id uuid not null,
  work_order_id uuid not null,
  request_id uuid not null,
  device_id uuid not null,
  version integer not null check (version > 0),
  corrects_record_id uuid,
  correction_reason text,
  checklist jsonb not null,
  method text not null check (
    method in ('upstream_breaker_loto', 'local_isolator_loto')
  ),
  method_detail text not null check (length(btrim(method_detail)) between 5 and 600),
  confirmed_by_identity_key text not null,
  confirmed_by_snapshot jsonb not null,
  confirmed_at timestamptz not null,
  submitted_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_visit_physical_isolation_records_visit_version_unique
    unique (sandbox_id, visit_id, version),
  constraint service_visit_physical_isolation_records_visit_fk
    foreign key (sandbox_id, visit_id)
    references app.service_visits (sandbox_id, id) on delete cascade,
  constraint service_visit_physical_isolation_records_work_order_fk
    foreign key (sandbox_id, work_order_id)
    references app.service_work_orders (sandbox_id, id) on delete cascade,
  constraint service_visit_physical_isolation_records_request_fk
    foreign key (sandbox_id, request_id)
    references app.service_requests (sandbox_id, id) on delete cascade,
  constraint service_visit_physical_isolation_records_device_fk
    foreign key (sandbox_id, device_id)
    references app.installation_devices (sandbox_id, id),
  constraint service_visit_physical_isolation_records_confirmer_fk
    foreign key (sandbox_id, confirmed_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key),
  constraint service_visit_physical_isolation_records_corrects_fk
    foreign key (sandbox_id, corrects_record_id)
    references app.service_visit_physical_isolation_records (sandbox_id, id),
  constraint service_visit_physical_isolation_records_correction_shape check (
    (corrects_record_id is null and correction_reason is null)
    or (
      corrects_record_id is not null
      and length(btrim(correction_reason)) between 5 and 600
    )
  )
);

create index service_visit_physical_isolation_records_visit_idx
  on app.service_visit_physical_isolation_records (
    sandbox_id, visit_id, version desc
  );

create unique index service_visit_physical_isolation_records_work_order_initial_unique
  on app.service_visit_physical_isolation_records (sandbox_id, work_order_id)
  where corrects_record_id is null;

-- 向前兼容：本迁移上线前已经实际到场的安全访问不可能追溯生成一份
-- “第一次访问”的隔离事实。为避免这些既有访问因新的离场和转派边界
-- 卡死，逐次记录它们的升级基线。基线只豁免该历史访问；上线后新增的
-- 到场不写入本表，仍严格要求在离场或转派前完成物理隔离。
create table app.service_visit_physical_isolation_rollout_exemptions (
  sandbox_id uuid not null,
  visit_id uuid not null,
  work_order_id uuid not null,
  legacy_arrived_at timestamptz not null,
  recorded_at timestamptz not null default transaction_timestamp(),
  primary key (sandbox_id, visit_id),
  constraint service_visit_physical_isolation_rollout_exemptions_visit_fk
    foreign key (sandbox_id, visit_id)
    references app.service_visits (sandbox_id, id) on delete cascade,
  constraint service_visit_physical_isolation_rollout_exemptions_work_order_fk
    foreign key (sandbox_id, work_order_id)
    references app.service_work_orders (sandbox_id, id) on delete cascade
);

create index service_visit_physical_isolation_rollout_exemptions_work_order_idx
  on app.service_visit_physical_isolation_rollout_exemptions (
    sandbox_id, work_order_id
  );

alter table app.service_visit_physical_isolation_rollout_exemptions
  enable row level security;
alter table app.service_visit_physical_isolation_rollout_exemptions
  force row level security;

create policy service_visit_physical_isolation_rollout_exemptions_current_sandbox
  on app.service_visit_physical_isolation_rollout_exemptions
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

insert into app.service_visit_physical_isolation_rollout_exemptions (
  sandbox_id, visit_id, work_order_id, legacy_arrived_at
)
select
  visit.sandbox_id,
  visit.id,
  visit.work_order_id,
  visit.arrived_at
from app.service_work_orders work_order
join app.service_requests request
  on request.sandbox_id = work_order.sandbox_id
 and request.id = work_order.request_id
join app.service_visits visit
  on visit.sandbox_id = work_order.sandbox_id
 and visit.work_order_id = work_order.id
where request.severity = 'safety_hazard'
  and visit.arrived_at is not null
on conflict (sandbox_id, visit_id) do nothing;

-- 安全资格在到场后失效时，不能让不再具备资格的工程师继续完成隔离，
-- 也不能把主管转派变成对资格要求的豁免。这个事实只在主管受控交接时
-- 写入：它保留未完成访问、当时资格截止时间和交接原因，让继任合格
-- 工程师在新的现场访问中完成首份隔离，而不是修改或伪造旧访问的事实。
create table app.service_visit_physical_isolation_qualification_handoffs (
  sandbox_id uuid not null,
  visit_id uuid not null,
  work_order_id uuid not null,
  responsibility_id uuid not null,
  candidate_id uuid not null,
  qualification_expires_at timestamptz not null,
  authorized_by_identity_key text not null check (
    authorized_by_identity_key = 'supervisor'
  ),
  reason text not null check (length(btrim(reason)) between 5 and 600),
  recorded_at timestamptz not null,
  primary key (sandbox_id, visit_id),
  constraint service_visit_physical_isolation_qualification_handoffs_visit_fk
    foreign key (sandbox_id, visit_id)
    references app.service_visits (sandbox_id, id) on delete cascade,
  constraint service_visit_physical_isolation_qualification_handoffs_work_order_fk
    foreign key (sandbox_id, work_order_id)
    references app.service_work_orders (sandbox_id, id) on delete cascade,
  constraint service_visit_physical_isolation_qualification_handoffs_responsibility_fk
    foreign key (sandbox_id, responsibility_id)
    references app.current_work_order_responsibilities (sandbox_id, id),
  constraint service_visit_physical_isolation_qualification_handoffs_candidate_fk
    foreign key (sandbox_id, candidate_id)
    references app.dispatch_engineer_candidates (sandbox_id, id),
  constraint service_visit_physical_isolation_qualification_handoffs_authorizer_fk
    foreign key (sandbox_id, authorized_by_identity_key)
    references app.sandbox_role_presets (sandbox_id, identity_key)
);

create index service_visit_physical_isolation_qualification_handoffs_work_order_idx
  on app.service_visit_physical_isolation_qualification_handoffs (
    sandbox_id, work_order_id
  );

alter table app.service_visit_physical_isolation_qualification_handoffs
  enable row level security;
alter table app.service_visit_physical_isolation_qualification_handoffs
  force row level security;

create policy service_visit_physical_isolation_qualification_handoffs_current_sandbox
  on app.service_visit_physical_isolation_qualification_handoffs
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create table app.service_visit_physical_isolation_attachments (
  sandbox_id uuid not null,
  id uuid not null default gen_random_uuid(),
  record_id uuid not null,
  ordinal integer not null check (ordinal between 1 and 5),
  file_name text not null check (length(btrim(file_name)) between 1 and 180),
  content_type text not null check (
    content_type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')
  ),
  size_bytes integer not null check (size_bytes between 1 and 10485760),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  file_bytes bytea not null,
  state text not null default 'submitted' check (state = 'submitted'),
  sanitized boolean not null,
  metadata_removed boolean not null,
  submitted_at timestamptz not null,
  primary key (sandbox_id, id),
  constraint service_visit_physical_isolation_attachments_record_ordinal_unique
    unique (sandbox_id, record_id, ordinal),
  constraint service_visit_physical_isolation_attachments_record_fk
    foreign key (sandbox_id, record_id)
    references app.service_visit_physical_isolation_records (sandbox_id, id)
    on delete cascade,
  constraint service_visit_physical_isolation_attachments_size_matches_bytes
    check (octet_length(file_bytes) = size_bytes),
  constraint service_visit_physical_isolation_attachments_processing_check check (
    (content_type like 'image/%' and sanitized and metadata_removed)
    or (
      content_type = 'application/pdf'
      and not sanitized
      and not metadata_removed
    )
  )
);

alter table app.service_visit_physical_isolation_records enable row level security;
alter table app.service_visit_physical_isolation_records force row level security;
alter table app.service_visit_physical_isolation_attachments enable row level security;
alter table app.service_visit_physical_isolation_attachments force row level security;

create policy service_visit_physical_isolation_records_current_sandbox
  on app.service_visit_physical_isolation_records
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create policy service_visit_physical_isolation_attachments_current_sandbox
  on app.service_visit_physical_isolation_attachments
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

-- 勘察、报修和隔离证据共享同一私有附件配额。把检查放在三个附件表的
-- 写入边界，避免任一旧命令只统计自身表而绕过每沙箱 20 个文件 / 25 MB。
create function app.enforce_private_attachment_sandbox_quota()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_file_count integer;
  v_total_bytes bigint;
  v_new_size_bytes integer;
begin
  -- NEW 是可复用触发器函数中的 record；从 JSON 投影读取列，避免不同表
  -- 的行类型在编译期互相要求不存在的字段。
  v_new_size_bytes := case tg_table_name
    when 'survey_attachments' then (to_jsonb(new) ->> 'quota_size_bytes')::integer
    when 'service_request_attachments' then (to_jsonb(new) ->> 'size_bytes')::integer
    when 'service_visit_physical_isolation_attachments' then (to_jsonb(new) ->> 'size_bytes')::integer
    else null
  end;
  if v_new_size_bytes is null then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_PRIVATE_ATTACHMENT_QUOTA_TRIGGER_INVALID';
  end if;

  -- 序列化同一沙箱的跨表写入；同一批多文件写入会逐行看到已插入的前项。
  perform 1
  from app.demo_sandboxes sandbox
  where sandbox.id = new.sandbox_id
  for update;
  if not found then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_SANDBOX_NOT_FOUND';
  end if;

  select
    count(*)::integer,
    coalesce(sum(attachment.size_bytes), 0)::bigint
  into v_file_count, v_total_bytes
  from (
    select survey.quota_size_bytes::bigint as size_bytes
    from app.survey_attachments survey
    where survey.sandbox_id = new.sandbox_id
    union all
    select request_attachment.size_bytes::bigint
    from app.service_request_attachments request_attachment
    where request_attachment.sandbox_id = new.sandbox_id
    union all
    select physical_attachment.size_bytes::bigint
    from app.service_visit_physical_isolation_attachments physical_attachment
    where physical_attachment.sandbox_id = new.sandbox_id
  ) attachment;
  if v_file_count + 1 > 20
    or v_total_bytes + v_new_size_bytes > 26214400 then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_PRIVATE_ATTACHMENT_QUOTA';
  end if;
  return new;
end
$$;

create trigger survey_attachments_private_quota
before insert on app.survey_attachments
for each row execute function app.enforce_private_attachment_sandbox_quota();

create trigger service_request_attachments_private_quota
before insert on app.service_request_attachments
for each row execute function app.enforce_private_attachment_sandbox_quota();

create trigger service_visit_physical_isolation_attachments_private_quota
before insert on app.service_visit_physical_isolation_attachments
for each row execute function app.enforce_private_attachment_sandbox_quota();

create function app.prevent_physical_isolation_record_update()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  if tg_op = 'DELETE' and (
    not exists (
      select 1
      from app.demo_sandboxes sandbox
      where sandbox.id = old.sandbox_id
    )
    or exists (
      -- 生命周期清理先删除授权对象，再删除沙箱；此时由已租赁的清理命令
      -- 驱动级联删除，仍允许销毁已锁定事实而不向普通业务写入开放删除。
      select 1
      from app.sandbox_cleanup_jobs cleanup
      where cleanup.sandbox_id = old.sandbox_id
        and cleanup.state = 'leased'
        and cleanup.lease_token is not null
    )
  ) then
    return old;
  end if;
  raise exception using
    errcode = 'P0001',
    message = 'WEILU_PHYSICAL_ISOLATION_RECORD_IMMUTABLE';
end
$$;

create trigger service_visit_physical_isolation_records_immutable
  before update or delete on app.service_visit_physical_isolation_records
  for each row execute function app.prevent_physical_isolation_record_update();

create trigger service_visit_physical_isolation_attachments_immutable
  before update or delete on app.service_visit_physical_isolation_attachments
  for each row execute function app.prevent_physical_isolation_record_update();

create trigger service_visit_physical_isolation_qualification_handoffs_immutable
  before update or delete
  on app.service_visit_physical_isolation_qualification_handoffs
  for each row execute function app.prevent_physical_isolation_record_update();

alter table app.service_visit_command_records
  drop constraint service_visit_command_records_command_key_check,
  add constraint service_visit_command_records_command_key_check check (
    command_key in (
      'schedule', 'arrive', 'depart', 'transfer', 'transfer_request',
      'physical_isolation'
    )
  );

create function app.physical_isolation_record_json(
  p_sandbox_id uuid,
  p_record_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'id', record.id,
    'version', record.version,
    'visitId', record.visit_id,
    'workOrderId', record.work_order_id,
    'requestId', record.request_id,
    'deviceId', record.device_id,
    'correctsRecordId', record.corrects_record_id,
    'correctionReason', record.correction_reason,
    'checklist', record.checklist,
    'method', record.method,
    'methodDetail', record.method_detail,
    'confirmedBy', record.confirmed_by_snapshot,
    'confirmedAt', record.confirmed_at,
    'submittedAt', record.submitted_at,
    'immutable', true,
    'attachments', coalesce(
      (
        select jsonb_agg(jsonb_build_object(
          'id', attachment.id,
          'fileName', attachment.file_name,
          'contentType', attachment.content_type,
          'sizeBytes', attachment.size_bytes,
          'sha256', attachment.sha256,
          'state', attachment.state,
          'sanitized', attachment.sanitized,
          'metadataRemoved', attachment.metadata_removed,
          'submittedAt', attachment.submitted_at
        ) order by attachment.ordinal)
        from app.service_visit_physical_isolation_attachments attachment
        where attachment.sandbox_id = record.sandbox_id
          and attachment.record_id = record.id
      ),
      '[]'::jsonb
    )
  )
  from app.service_visit_physical_isolation_records record
  where record.sandbox_id = p_sandbox_id
    and record.id = p_record_id
$$;

-- “第一次需要隔离的现场访问”并不等同于工单历史上的第一次到场。
-- 普通工单后来因客户补报升级为安全危险时，升级前已经结束的普通访问
-- 不能阻断新的首次隔离；仍在现场的访问则继续受当前安全边界约束。
create function app.service_work_order_physical_isolation_required_since(
  p_sandbox_id uuid,
  p_work_order_id uuid
)
returns timestamptz
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select case when request.severity = 'safety_hazard' then coalesce(
    safety_supplement.reported_at,
    supersession.superseded_at,
    request.accepted_at
  ) else null end
  from app.service_work_orders work_order
  join app.service_requests request
    on request.sandbox_id = work_order.sandbox_id
   and request.id = work_order.request_id
  left join app.service_request_safety_supplements safety_supplement
    on safety_supplement.sandbox_id = request.sandbox_id
   and safety_supplement.request_id = request.id
  left join app.service_request_triage_supersessions supersession
    on supersession.sandbox_id = request.sandbox_id
   and supersession.request_id = request.id
  where work_order.sandbox_id = p_sandbox_id
    and work_order.id = p_work_order_id
$$;

alter function app.service_visit_json(uuid, uuid)
  rename to service_visit_json_v26;

create function app.service_visit_json(
  p_sandbox_id uuid,
  p_visit_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select app.service_visit_json_v26(p_sandbox_id, p_visit_id)
    || jsonb_build_object(
      'physicalIsolation', (
        select app.physical_isolation_record_json(record.sandbox_id, record.id)
        from app.service_visit_physical_isolation_records record
        where record.sandbox_id = p_sandbox_id
          and record.visit_id = p_visit_id
        order by record.version desc
        limit 1
      ),
      'physicalIsolationQualificationHandoff', (
        select jsonb_build_object(
          'qualificationExpiresAt', handoff.qualification_expires_at,
          'authorizedByIdentityKey', handoff.authorized_by_identity_key,
          'reason', handoff.reason,
          'recordedAt', handoff.recorded_at,
          'immutable', true
        )
        from app.service_visit_physical_isolation_qualification_handoffs handoff
        where handoff.sandbox_id = p_sandbox_id
          and handoff.visit_id = p_visit_id
      ),
      -- 供调度工作台使用的受控状态：只把安全义务生效后的到场（或
      -- 升级时仍在现场的访问）标为待首次隔离。升级前已经结束的普通
      -- 访问、上线前豁免访问和资格失效交接访问都不会永久锁住后续转派。
      'physicalIsolationRequired', exists (
        select 1
        from app.service_visits visit
        join app.service_work_orders work_order
          on work_order.sandbox_id = visit.sandbox_id
         and work_order.id = visit.work_order_id
        join app.service_requests request
          on request.sandbox_id = work_order.sandbox_id
         and request.id = work_order.request_id
        left join app.service_visit_physical_isolation_rollout_exemptions exemption
          on exemption.sandbox_id = visit.sandbox_id
         and exemption.visit_id = visit.id
        left join app.service_visit_physical_isolation_qualification_handoffs handoff
          on handoff.sandbox_id = visit.sandbox_id
         and handoff.visit_id = visit.id
        where visit.sandbox_id = p_sandbox_id
          and visit.id = p_visit_id
          and request.severity = 'safety_hazard'
          and visit.arrived_at is not null
          and exemption.visit_id is null
          and handoff.visit_id is null
          and (
            visit.status = 'in_service'
            or visit.arrived_at >= app.service_work_order_physical_isolation_required_since(
              p_sandbox_id, visit.work_order_id
            )
          )
          and not exists (
            select 1
            from app.service_visit_physical_isolation_records record
            where record.sandbox_id = visit.sandbox_id
              and record.work_order_id = visit.work_order_id
              and record.corrects_record_id is null
          )
      )
    )
$$;

-- 调度与主管需要看见当前工程师的安全资格截至时间，才能在到场后资格
-- 失效这一受控异常中选择合格继任者；该字段不授权任何人豁免资格。
create or replace function app.dispatch_work_order_context_json(
  p_sandbox_id uuid,
  p_work_order_id uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = app, pg_temp
as $$
  select jsonb_build_object(
    'id', work_order.id,
    'reference', work_order.reference,
    'stateVersion', work_order.state_version,
    'status', work_order.status,
    'emergency', work_order.emergency,
    'plannedVisit', jsonb_build_object(
      'startsAt', coalesce(next_visit.scheduled_starts_at,
        work_order.planned_visit_starts_at),
      'endsAt', coalesce(next_visit.scheduled_ends_at,
        work_order.planned_visit_ends_at),
      'timezone', 'Asia/Shanghai'
    ),
    'nextVisit', case when next_visit.id is null then null else
      jsonb_build_object(
        'id', next_visit.id,
        'status', next_visit.status,
        'startsAt', next_visit.scheduled_starts_at,
        'endsAt', next_visit.scheduled_ends_at,
        'engineer', jsonb_build_object('displayName', next_candidate.display_name)
      )
    end,
    'visitCount', (
      select count(*)::integer
      from app.service_visits visit
      where visit.sandbox_id = work_order.sandbox_id
        and visit.work_order_id = work_order.id
    ),
    'fulfillment', jsonb_build_object(
      'result', request_detail.payload -> 'fulfillmentResult',
      'customerConfirmation', request_detail.payload -> 'customerConfirmation'
    ),
    'risk', jsonb_build_object(
      'severity', request.severity,
      'priority', request.priority,
      'safetyHazard', request.severity = 'safety_hazard'
    ),
    'device', jsonb_build_object(
      'id', device.id,
      'productModel', device.product_model,
      'serialNumber', device.serial_number,
      'location', device.location,
      'status', device.status
    ),
    'site', jsonb_build_object(
      'id', site.id,
      'name', site.name,
      'address', coalesce(site.current_address, site.address)
    ),
    'accessIntent', case when request.severity = 'safety_hazard'
      then '安全检查、物理隔离与电气测试'
      else '现场诊断与功能测试'
    end,
    'currentResponsibility', case when responsibility.id is null then null else
      jsonb_build_object(
        'id', responsibility.id,
        'workOrderId', responsibility.work_order_id,
        'engineer', jsonb_build_object(
          'id', candidate.id,
          'displayName', candidate.display_name,
          'safetyQualificationExpiresAt', candidate.safety_qualification_expires_at
        ),
        'acceptedAt', responsibility.accepted_at
      )
    end
  )
  from app.service_work_orders work_order
  join app.service_requests request
    on request.sandbox_id = work_order.sandbox_id
   and request.id = work_order.request_id
  join app.installation_devices device
    on device.sandbox_id = request.sandbox_id
   and device.id = request.device_id
  join app.crm_customer_sites site
    on site.sandbox_id = request.sandbox_id
   and site.id = request.site_id
  cross join lateral (
    select app.service_request_detail_json(
      work_order.sandbox_id, work_order.request_id
    ) as payload
  ) request_detail
  left join app.current_work_order_responsibilities responsibility
    on responsibility.sandbox_id = work_order.sandbox_id
   and responsibility.work_order_id = work_order.id
   and responsibility.ended_at is null
  left join app.dispatch_engineer_candidates candidate
    on candidate.sandbox_id = responsibility.sandbox_id
   and candidate.id = responsibility.candidate_id
  left join lateral (
    select visit.*
    from app.service_visits visit
    where visit.sandbox_id = work_order.sandbox_id
      and visit.work_order_id = work_order.id
      and visit.status in ('scheduled', 'in_service')
    order by case when visit.status = 'in_service' then 0 else 1 end,
      visit.scheduled_starts_at, visit.id
    limit 1
  ) next_visit on true
  left join app.dispatch_engineer_candidates next_candidate
    on next_candidate.sandbox_id = next_visit.sandbox_id
   and next_candidate.id = next_visit.candidate_id
  where work_order.sandbox_id = p_sandbox_id
    and work_order.id = p_work_order_id
$$;

alter function app.get_engineer_current_service_visit_workspace(
  uuid, text, timestamptz
) rename to get_engineer_current_service_visit_workspace_v26;

-- “当前访问”中的服务中访问按实际到场时间排序。这样后排期访问先到场时，
-- 它既是第一次实际现场访问，也仍是工程师可操作的当前访问。
create function app.get_engineer_current_service_visit_workspace(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_as_of timestamptz
)
returns jsonb
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_current_visit_id uuid;
  v_work_order_id uuid;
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
      message = 'WEILU_SERVICE_VISIT_ACCESS_FORBIDDEN';
  end if;

  select visit.id, visit.work_order_id
    into v_current_visit_id, v_work_order_id
  from app.service_visits visit
  join app.current_work_order_responsibilities responsibility
    on responsibility.sandbox_id = visit.sandbox_id
   and responsibility.id = visit.responsibility_id
   and responsibility.ended_at is null
  where visit.sandbox_id = p_sandbox_id
    and visit.engineer_identity_key = v_identity.identity_key
    and visit.status in ('scheduled', 'in_service')
  order by case when visit.status = 'in_service' then 0 else 1 end,
    case when visit.status = 'in_service'
      then visit.arrived_at else visit.scheduled_starts_at end,
    visit.id
  limit 1;

  return jsonb_build_object(
    'asOf', p_as_of,
    'identity', jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ),
    'currentVisit', case when v_current_visit_id is null then null else
      app.service_visit_json(p_sandbox_id, v_current_visit_id)
    end,
    'existingVisits', case when v_work_order_id is null then '[]'::jsonb else
      coalesce((
        select jsonb_agg(
          app.service_visit_json(visit.sandbox_id, visit.id)
          order by visit.scheduled_starts_at, visit.id
        )
        from app.service_visits visit
        where visit.sandbox_id = p_sandbox_id
          and visit.work_order_id = v_work_order_id
          and visit.id <> v_current_visit_id
      ), '[]'::jsonb)
    end
  );
end
$$;

create function app.submit_service_visit_physical_isolation(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_visit_id uuid,
  p_expected_version integer,
  p_checklist jsonb,
  p_method text,
  p_method_detail text,
  p_attachments jsonb,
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
security definer
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_visit app.service_visits%rowtype;
  v_work_order app.service_work_orders%rowtype;
  v_responsibility app.current_work_order_responsibilities%rowtype;
  v_candidate app.dispatch_engineer_candidates%rowtype;
  v_existing app.service_visit_command_records%rowtype;
  v_previous app.service_visit_physical_isolation_records%rowtype;
  v_record app.service_visit_physical_isolation_records%rowtype;
  v_record_visit_id uuid;
  v_safety_required_since timestamptz;
  v_payload jsonb;
  v_result jsonb;
  v_next_version integer;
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
    return query select null::jsonb, false, p_now,
      'WEILU_SANDBOX_SESSION_INVALID'::text;
    return;
  end if;
  if v_identity.identity_key <> 'engineer' then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  if p_expected_version < 1
    or jsonb_typeof(p_checklist) <> 'object'
    or p_checklist <> jsonb_build_object(
      'siteSafetyConfirmed', true,
      'inputPowerDisconnected', true,
      'lockedAndTagged', true,
      'isolationVerified', true
    )
    or p_method not in ('upstream_breaker_loto', 'local_isolator_loto')
    or length(btrim(p_method_detail)) < 5
    or length(btrim(p_method_detail)) > 600
    or jsonb_typeof(p_attachments) <> 'array'
    or jsonb_array_length(p_attachments) not between 1 and 5
    or exists (
      select 1
      from jsonb_array_elements(p_attachments) as source(attachment)
      where jsonb_typeof(source.attachment) <> 'object'
        or not (source.attachment ?& array[
          'fileName', 'contentType', 'sizeBytes', 'sha256', 'fileBase64',
          'sanitized', 'metadataRemoved'
        ])
        or length(btrim(source.attachment ->> 'fileName')) not between 1 and 180
        or source.attachment ->> 'contentType' not in (
          'image/jpeg', 'image/png', 'image/webp', 'application/pdf'
        )
        or coalesce((source.attachment ->> 'sizeBytes')::integer, 0)
          not between 1 and 10485760
        or coalesce(source.attachment ->> 'sha256', '') !~ '^[0-9a-f]{64}$'
        or coalesce(source.attachment ->> 'fileBase64', '') = ''
        or jsonb_typeof(source.attachment -> 'sanitized') <> 'boolean'
        or jsonb_typeof(source.attachment -> 'metadataRemoved') <> 'boolean'
    )
    or (
      (p_correction_of_record_id is null) <> (p_correction_reason is null)
    )
    or (
      p_correction_reason is not null
      and length(btrim(p_correction_reason)) not between 5 and 600
    ) then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_INPUT_INVALID'::text;
    return;
  end if;

  -- 幂等命令记录可以用于重放比较，但不是私有附件的第二个存储位置。
  -- 只保留能够证明同一上传意图的不可逆元数据；原始字节仅在本事务中
  -- 解码并写入受对象授权的附件表，绝不复制到通用命令快照。
  v_payload := jsonb_build_object(
    'visitId', p_visit_id,
    'expectedVersion', p_expected_version,
    'checklist', p_checklist,
    'method', p_method,
    'methodDetail', btrim(p_method_detail),
    'attachments', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'fileName', source.attachment ->> 'fileName',
          'contentType', source.attachment ->> 'contentType',
          'sizeBytes', (source.attachment ->> 'sizeBytes')::integer,
          'sha256', source.attachment ->> 'sha256',
          'sanitized', (source.attachment ->> 'sanitized')::boolean,
          'metadataRemoved', (source.attachment ->> 'metadataRemoved')::boolean
        )
        order by source.ordinality
      )
      from jsonb_array_elements(p_attachments) with ordinality
        as source(attachment, ordinality)
    ), '[]'::jsonb),
    'correctionOfRecordId', p_correction_of_record_id,
    'correctionReason', nullif(btrim(p_correction_reason), '')
  );
  perform pg_advisory_xact_lock(hashtextextended(
    p_sandbox_id::text || ':service-visit-command:' || p_idempotency_key::text,
    0
  ));
  select command.* into v_existing
  from app.service_visit_command_records command
  where command.sandbox_id = p_sandbox_id
    and command.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.identity_key <> v_identity.identity_key
      or v_existing.command_key <> 'physical_isolation'
      or v_existing.payload_snapshot <> v_payload then
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_VISIT_IDEMPOTENCY_MISMATCH'::text;
      return;
    end if;
    return query select v_existing.result_snapshot, true,
      v_existing.completed_at, null::text;
    return;
  end if;

  select visit.* into v_visit
  from app.service_visits visit
  where visit.sandbox_id = p_sandbox_id
    and visit.id = p_visit_id
  for update;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_NOT_FOUND'::text;
    return;
  end if;
  if v_visit.state_version <> p_expected_version then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_VERSION_MISMATCH'::text;
    return;
  end if;
  select responsibility.* into v_responsibility
  from app.current_work_order_responsibilities responsibility
  where responsibility.sandbox_id = p_sandbox_id
    and responsibility.id = v_visit.responsibility_id
  for update;
  if not found
    or v_responsibility.ended_at is not null
    or v_responsibility.engineer_identity_key <> v_identity.identity_key
    or v_visit.engineer_identity_key <> v_identity.identity_key then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  -- 排期时资格必须覆盖预约结束；正式写入现场安全事实时还必须确认
  -- 当前实际时间仍在资格有效期内。不能因为到场晚于原计划而让已过期
  -- 的资格继续完成物理隔离。
  select candidate.* into v_candidate
  from app.dispatch_engineer_candidates candidate
  where candidate.sandbox_id = p_sandbox_id
    and candidate.id = v_responsibility.candidate_id
    and candidate.safety_qualification_expires_at >= p_now
  for share;
  if not found then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_STATE_INVALID'::text;
    return;
  end if;
  -- 与工程师工作台的“当前访问”选择完全一致：服务中的访问优先，
  -- 服务中按实际到场时间、其余按预约开始时间与访问 ID 排序。直接调用
  -- 接口不能绕开此边界。
  if exists (
    select 1
    from app.service_visits current_visit
    join app.current_work_order_responsibilities current_responsibility
      on current_responsibility.sandbox_id = current_visit.sandbox_id
     and current_responsibility.id = current_visit.responsibility_id
     and current_responsibility.ended_at is null
    where current_visit.sandbox_id = p_sandbox_id
      and current_visit.engineer_identity_key = v_identity.identity_key
      and current_visit.status in ('scheduled', 'in_service')
      and current_visit.id <> v_visit.id
      and (
        case when current_visit.status = 'in_service' then 0 else 1 end,
        case when current_visit.status = 'in_service'
          then current_visit.arrived_at else current_visit.scheduled_starts_at end,
        current_visit.id
      ) < (
        case when v_visit.status = 'in_service' then 0 else 1 end,
        case when v_visit.status = 'in_service'
          then v_visit.arrived_at else v_visit.scheduled_starts_at end,
        v_visit.id
      )
  ) then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  select work_order.* into v_work_order
  from app.service_work_orders work_order
  join app.service_requests request
    on request.sandbox_id = work_order.sandbox_id
   and request.id = work_order.request_id
  join app.installation_devices device
    on device.sandbox_id = request.sandbox_id
   and device.id = request.device_id
  where work_order.sandbox_id = p_sandbox_id
    and work_order.id = v_visit.work_order_id
    and request.severity = 'safety_hazard'
    and device.status = 'inactive_pending_inspection'
  for update of work_order;
  if not found
    or v_visit.status <> 'in_service'
    or v_visit.arrived_at is null
    or v_work_order.status <> 'in_service' then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_STATE_INVALID'::text;
    return;
  end if;
  v_safety_required_since := app.service_work_order_physical_isolation_required_since(
    p_sandbox_id, v_work_order.id
  );
  if v_safety_required_since is null then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_STATE_INVALID'::text;
    return;
  end if;

  if p_correction_of_record_id is null then
    -- 首次记录只属于安全义务生效后的第一次实际现场访问。排期不是
    -- 现场事实；如果后排期先到场，它就是第一次实际访问。普通工单
    -- 后来升级为安全危险时，升级前已经结束的普通访问不构成隔离前序；
    -- 仍在现场的访问、已到场后转派的历史仍必须计入，不能让继任访问
    -- 伪装成第一次。
    if exists (
      select 1
      from app.service_visits earlier_visit
      left join app.service_visit_physical_isolation_rollout_exemptions exemption
        on exemption.sandbox_id = earlier_visit.sandbox_id
       and exemption.visit_id = earlier_visit.id
      left join app.service_visit_physical_isolation_qualification_handoffs handoff
        on handoff.sandbox_id = earlier_visit.sandbox_id
       and handoff.visit_id = earlier_visit.id
      where earlier_visit.sandbox_id = p_sandbox_id
        and earlier_visit.work_order_id = v_work_order.id
        and earlier_visit.id <> v_visit.id
        and earlier_visit.arrived_at is not null
        and exemption.visit_id is null
        and handoff.visit_id is null
        and (
          earlier_visit.status = 'in_service'
          or earlier_visit.arrived_at >= v_safety_required_since
        )
        and (
          earlier_visit.arrived_at < v_visit.arrived_at
          or (
            earlier_visit.arrived_at = v_visit.arrived_at
            and earlier_visit.id < v_visit.id
          )
        )
    ) then
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_VISIT_STATE_INVALID'::text;
      return;
    end if;
    if exists (
      select 1
      from app.service_visit_physical_isolation_records record
      where record.sandbox_id = p_sandbox_id
        and record.work_order_id = v_work_order.id
    ) then
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_VISIT_STATE_INVALID'::text;
      return;
    end if;
    v_next_version := 1;
    v_record_visit_id := v_visit.id;
  else
    -- 更正从当前负责工程师的当前到场访问提交，但版本链始终挂在原始
    -- 首次隔离访问上。这样原事实、其访问归属和附件均保持可追溯，且
    -- 首次访问离场/转派后仍可在受控复访中追加更正，而非修改原件。
    select record.* into v_previous
    from app.service_visit_physical_isolation_records record
    where record.sandbox_id = p_sandbox_id
      and record.id = p_correction_of_record_id
      and record.work_order_id = v_work_order.id;
    if not found
      or exists (
        select 1
        from app.service_visit_physical_isolation_records newer_record
        where newer_record.sandbox_id = p_sandbox_id
          and newer_record.visit_id = v_previous.visit_id
          and newer_record.version > v_previous.version
      ) then
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_VISIT_STATE_INVALID'::text;
      return;
    end if;
    v_next_version := v_previous.version + 1;
    v_record_visit_id := v_previous.visit_id;
  end if;

  insert into app.service_visit_physical_isolation_records (
    sandbox_id, visit_id, work_order_id, request_id, device_id, version,
    corrects_record_id, correction_reason, checklist, method, method_detail,
    confirmed_by_identity_key, confirmed_by_snapshot, confirmed_at, submitted_at
  )
  select
    p_sandbox_id, v_record_visit_id, v_work_order.id, v_work_order.request_id,
    request.device_id, v_next_version, p_correction_of_record_id,
    nullif(btrim(p_correction_reason), ''), p_checklist, p_method,
    btrim(p_method_detail), v_identity.identity_key,
    jsonb_build_object(
      'identityKey', v_identity.identity_key,
      'displayName', v_identity.display_name,
      'role', v_identity.role_key
    ), p_now, p_now
  from app.service_requests request
  where request.sandbox_id = p_sandbox_id
    and request.id = v_work_order.request_id
  returning * into v_record;

  insert into app.service_visit_physical_isolation_attachments (
    sandbox_id, record_id, ordinal, file_name, content_type, size_bytes,
    sha256, file_bytes, sanitized, metadata_removed, submitted_at
  )
  select
    p_sandbox_id, v_record.id, source.ordinality::integer,
    source.attachment ->> 'fileName', source.attachment ->> 'contentType',
    (source.attachment ->> 'sizeBytes')::integer,
    source.attachment ->> 'sha256',
    decode(source.attachment ->> 'fileBase64', 'base64'),
    (source.attachment ->> 'sanitized')::boolean,
    (source.attachment ->> 'metadataRemoved')::boolean,
    p_now
  from jsonb_array_elements(p_attachments) with ordinality
    as source(attachment, ordinality);

  update app.service_visits visit
  set state_version = visit.state_version + 1
  where visit.sandbox_id = p_sandbox_id
    and visit.id = v_visit.id
  returning * into v_visit;

  insert into app.service_request_timeline_events (
    sandbox_id, request_id, event_key, summary, customer_visible,
    actor_key, occurred_at
  ) values (
    p_sandbox_id, v_work_order.request_id, 'physical-isolation-recorded',
    '现场已记录物理隔离事实；设备继续停用待检，不代表远程断电或永久恢复。',
    true, v_identity.identity_key, p_now
  );
  insert into app.service_request_audit_events (
    sandbox_id, request_id, identity_key, role_snapshot, action_key,
    outcome, after_snapshot, correlation_number, occurred_at
  ) values (
    p_sandbox_id, v_work_order.request_id, v_identity.identity_key,
    v_identity.role_key, 'physical-isolation-record', 'allowed',
    jsonb_build_object(
      'visitId', v_visit.id,
      'recordId', v_record.id,
      'version', v_record.version,
      'method', v_record.method,
      'confirmedAt', v_record.confirmed_at,
      'correctionOfRecordId', v_record.corrects_record_id
    ),
    'ENG-' || upper(substr(replace(p_idempotency_key::text, '-', ''), 1, 12)),
    p_now
  );
  v_result := jsonb_build_object(
    'visit', app.service_visit_json(p_sandbox_id, v_visit.id),
    'workOrder', app.dispatch_work_order_context_json(p_sandbox_id, v_work_order.id),
    'isolation', app.physical_isolation_record_json(p_sandbox_id, v_record.id)
  );
  insert into app.service_visit_command_records (
    sandbox_id, idempotency_key, identity_key, command_key, work_order_id,
    visit_id, payload_snapshot, result_snapshot, completed_at
  ) values (
    p_sandbox_id, p_idempotency_key, v_identity.identity_key,
    'physical_isolation', v_work_order.id, v_visit.id, v_payload, v_result,
    p_now
  );
  return query select v_result, false, p_now, null::text;
end
$$;

create function app.get_service_visit_physical_isolation_attachment(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_attachment_id uuid,
  p_as_of timestamptz
)
returns table (
  payload jsonb,
  file_base64 text
)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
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
    return;
  end if;
  return query
  select
    jsonb_build_object(
      'fileName', attachment.file_name,
      'contentType', attachment.content_type,
      'sizeBytes', attachment.size_bytes
    ),
    encode(attachment.file_bytes, 'base64')
  from app.service_visit_physical_isolation_attachments attachment
  join app.service_visit_physical_isolation_records record
    on record.sandbox_id = attachment.sandbox_id
   and record.id = attachment.record_id
  left join app.current_work_order_responsibilities responsibility
    on responsibility.sandbox_id = record.sandbox_id
   and responsibility.work_order_id = record.work_order_id
  where attachment.sandbox_id = p_sandbox_id
    and attachment.id = p_attachment_id
    and (
      v_identity.identity_key in ('dispatch', 'supervisor')
      or (
        v_identity.identity_key = 'engineer'
        and responsibility.ended_at is null
        and responsibility.engineer_identity_key = v_identity.identity_key
      )
    );
end
$$;

alter function app.record_service_visit_departure(
  uuid, text, integer, uuid, uuid, integer, timestamptz
) rename to record_service_visit_departure_v26;

-- 到场继续是受控公开入口；底层“到场/离场”通用实现不对应用角色开放，
-- 否则可直接传 depart 绕过下面的安全隔离离场边界。
alter function app.record_service_visit_arrival(
  uuid, text, integer, uuid, uuid, integer, timestamptz
) rename to record_service_visit_arrival_v26;

create function app.record_service_visit_arrival(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_visit_id uuid,
  p_expected_version integer,
  p_now timestamptz
)
returns table (
  result_snapshot jsonb,
  replayed boolean,
  completed_at timestamptz,
  error_code text
)
language sql
security definer
set search_path = app, pg_temp
as $$
  select * from app.record_service_visit_arrival_v26(
    p_sandbox_id, p_session_token_hash, p_identity_revision,
    p_idempotency_key, p_visit_id, p_expected_version, p_now
  )
$$;

create function app.record_service_visit_departure(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_visit_id uuid,
  p_expected_version integer,
  p_now timestamptz
)
returns table (
  result_snapshot jsonb,
  replayed boolean,
  completed_at timestamptz,
  error_code text
)
language plpgsql
security definer
set search_path = app, pg_temp
as $$
declare
  v_visit app.service_visits%rowtype;
  v_identity app.sandbox_role_presets%rowtype;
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
  select visit.* into v_visit
  from app.service_visits visit
  where visit.sandbox_id = p_sandbox_id
    and visit.id = p_visit_id
  for update;
  if found
    and v_identity.identity_key = 'engineer'
    and v_visit.engineer_identity_key = v_identity.identity_key
    and v_visit.state_version = p_expected_version
    and v_visit.status = 'in_service'
    and exists (
      select 1
      from app.service_work_orders work_order
      join app.service_requests request
        on request.sandbox_id = work_order.sandbox_id
       and request.id = work_order.request_id
      where work_order.sandbox_id = p_sandbox_id
        and work_order.id = v_visit.work_order_id
        and request.severity = 'safety_hazard'
    )
    and not exists (
      select 1
      from app.service_visit_physical_isolation_records record
      where record.sandbox_id = p_sandbox_id
        and record.work_order_id = v_visit.work_order_id
    )
    and not exists (
      select 1
      from app.service_visit_physical_isolation_rollout_exemptions exemption
      where exemption.sandbox_id = p_sandbox_id
        and exemption.visit_id = v_visit.id
    ) then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_STATE_INVALID'::text;
    return;
  end if;
  return query select * from app.record_service_visit_departure_v26(
    p_sandbox_id, p_session_token_hash, p_identity_revision, p_idempotency_key,
    p_visit_id, p_expected_version, p_now
  );
end
$$;

alter function app.transfer_service_work_order(
  uuid, text, integer, uuid, uuid, integer, text, timestamptz
) rename to transfer_service_work_order_v26;

create function app.transfer_service_work_order(
  p_sandbox_id uuid,
  p_session_token_hash text,
  p_identity_revision integer,
  p_idempotency_key uuid,
  p_work_order_id uuid,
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
security definer
set search_path = app, pg_temp
as $$
declare
  v_identity app.sandbox_role_presets%rowtype;
  v_work_order app.service_work_orders%rowtype;
  v_safety_required_since timestamptz;
  v_all_unresolved_arrivals_unqualified boolean;
  v_requires_qualification_handoff boolean := false;
  v_handoff_responsibility_id uuid;
  v_handoff_candidate_id uuid;
  v_handoff_qualification_expires_at timestamptz;
  v_handoff_snapshot jsonb;
  v_transfer_result record;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);

  -- 先复用原命令的会话与角色边界，不能让没有转派权限的身份通过
  -- 不同错误码探测安全工单是否已经到场且尚未隔离。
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
    return query select null::jsonb, false, p_now,
      'WEILU_SANDBOX_SESSION_INVALID'::text;
    return;
  end if;
  if v_identity.identity_key not in ('dispatch', 'supervisor') then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_ACCESS_FORBIDDEN'::text;
    return;
  end if;
  if p_reason is null
    or length(btrim(p_reason)) < 5
    or length(btrim(p_reason)) > 600 then
    return query select null::jsonb, false, p_now,
      'WEILU_SERVICE_VISIT_INPUT_INVALID'::text;
    return;
  end if;

  -- 与 0026 命令使用完全相同的幂等锁。后续可能写入不可变交接事实，
  -- 所以必须在检查既有命令之前取得锁；不同工单复用同一键时也不能让
  -- 一个失败的转派遗留可被读取为已交接的事实。
  perform pg_advisory_xact_lock(hashtextextended(
    p_sandbox_id::text || ':service-visit-command:' || p_idempotency_key::text,
    0
  ));

  -- 先保持原命令的重放与载荷不匹配语义，再为新转派应用安全边界。
  if exists (
    select 1
    from app.service_visit_command_records command
    where command.sandbox_id = p_sandbox_id
      and command.idempotency_key = p_idempotency_key
  ) then
    return query select * from app.transfer_service_work_order_v26(
      p_sandbox_id, p_session_token_hash, p_identity_revision, p_idempotency_key,
      p_work_order_id, p_expected_version, p_reason, p_now
    );
    return;
  end if;

  select work_order.* into v_work_order
  from app.service_work_orders work_order
  where work_order.sandbox_id = p_sandbox_id
    and work_order.id = p_work_order_id
  for update;

  if found then
    v_safety_required_since :=
      app.service_work_order_physical_isolation_required_since(
        p_sandbox_id, v_work_order.id
      );
  end if;

  if found
    and v_work_order.state_version = p_expected_version
    and v_safety_required_since is not null
    and exists (
      select 1
      from app.service_requests request
      where request.sandbox_id = p_sandbox_id
        and request.id = v_work_order.request_id
        and request.severity = 'safety_hazard'
    )
    and exists (
      select 1
      from app.service_visits visit
      left join app.service_visit_physical_isolation_rollout_exemptions exemption
        on exemption.sandbox_id = visit.sandbox_id
       and exemption.visit_id = visit.id
      left join app.service_visit_physical_isolation_qualification_handoffs handoff
        on handoff.sandbox_id = visit.sandbox_id
       and handoff.visit_id = visit.id
      where visit.sandbox_id = p_sandbox_id
        and visit.work_order_id = v_work_order.id
        and visit.arrived_at is not null
        and exemption.visit_id is null
        and handoff.visit_id is null
        and (
          visit.status = 'in_service'
          or visit.arrived_at >= v_safety_required_since
        )
    )
    and not exists (
      select 1
      from app.service_visit_physical_isolation_records record
      where record.sandbox_id = p_sandbox_id
        and record.work_order_id = v_work_order.id
  ) then
    -- 常规情形下这是对“主管可在安全或现场开始后转派”的窄安全例外：
    -- 转派会结束当前责任并把已到场访问变为历史；若此时放行，会留下
    -- 无人能作为当前工程师为第一次实际访问提交隔离确认。
    --
    -- 唯一例外是当前未隔离的每一次现场访问都归属于同一位、资格已在
    -- 本次操作时失效的当前工程师。此时禁止转派会逼迫无资格人员继续
    -- 执行安全程序，反而违反 ADR 0007 与“安全资格不能豁免”的不变量。
    --
    -- 受控例外本身只能使用一次。首个不可变交接事实已经让继任者拿到
    -- 新的现场访问；如果仍允许资格到期的继任者再次交接，就能形成无穷
    -- 转派链并无限推迟 V1，等同绕开“离场/再次转派前必须隔离”的边界。
    if exists (
      select 1
      from app.service_visit_physical_isolation_qualification_handoffs handoff
      where handoff.sandbox_id = p_sandbox_id
        and handoff.work_order_id = v_work_order.id
    ) then
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_VISIT_STATE_INVALID'::text;
      return;
    end if;

    select not exists (
      select 1
      from app.service_visits visit
      left join app.service_visit_physical_isolation_rollout_exemptions exemption
        on exemption.sandbox_id = visit.sandbox_id
       and exemption.visit_id = visit.id
      left join app.service_visit_physical_isolation_qualification_handoffs handoff
        on handoff.sandbox_id = visit.sandbox_id
       and handoff.visit_id = visit.id
      left join app.current_work_order_responsibilities responsibility
        on responsibility.sandbox_id = visit.sandbox_id
       and responsibility.id = visit.responsibility_id
      left join app.dispatch_engineer_candidates candidate
        on candidate.sandbox_id = responsibility.sandbox_id
       and candidate.id = responsibility.candidate_id
      where visit.sandbox_id = p_sandbox_id
        and visit.work_order_id = v_work_order.id
        and visit.arrived_at is not null
        and exemption.visit_id is null
        and handoff.visit_id is null
        and (
          visit.status = 'in_service'
          or visit.arrived_at >= v_safety_required_since
        )
        and (
          responsibility.id is null
          or responsibility.ended_at is not null
          or candidate.id is null
          or candidate.safety_qualification_expires_at >= p_now
        )
    ) into v_all_unresolved_arrivals_unqualified;

    if v_identity.identity_key <> 'supervisor'
      or not v_all_unresolved_arrivals_unqualified then
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_VISIT_STATE_INVALID'::text;
      return;
    end if;
    select responsibility.id, candidate.id, candidate.safety_qualification_expires_at
      into v_handoff_responsibility_id, v_handoff_candidate_id,
        v_handoff_qualification_expires_at
    from app.current_work_order_responsibilities responsibility
    join app.dispatch_engineer_candidates candidate
      on candidate.sandbox_id = responsibility.sandbox_id
     and candidate.id = responsibility.candidate_id
    where responsibility.sandbox_id = p_sandbox_id
      and responsibility.work_order_id = v_work_order.id
      and responsibility.ended_at is null
      and candidate.safety_qualification_expires_at < p_now
    for share of responsibility, candidate;
    if not found then
      return query select null::jsonb, false, p_now,
        'WEILU_SERVICE_VISIT_STATE_INVALID'::text;
      return;
    end if;
    v_requires_qualification_handoff := true;
  end if;

  -- 先让既有转派命令成功写入并完成其幂等记录，再持久化例外事实。这样
  -- 版本冲突、状态不合法或同键载荷不匹配都不会留下孤立 handoff。
  select * into v_transfer_result
  from app.transfer_service_work_order_v26(
    p_sandbox_id, p_session_token_hash, p_identity_revision, p_idempotency_key,
    p_work_order_id, p_expected_version, p_reason, p_now
  );
  if v_transfer_result.error_code is not null or v_transfer_result.replayed then
    return query select v_transfer_result.result_snapshot,
      v_transfer_result.replayed, v_transfer_result.completed_at,
      v_transfer_result.error_code;
    return;
  end if;

  if v_requires_qualification_handoff then
    insert into app.service_visit_physical_isolation_qualification_handoffs (
      sandbox_id, visit_id, work_order_id, responsibility_id, candidate_id,
      qualification_expires_at, authorized_by_identity_key, reason, recorded_at
    )
    select
      p_sandbox_id, visit.id, v_work_order.id, v_handoff_responsibility_id,
      v_handoff_candidate_id, v_handoff_qualification_expires_at,
      v_identity.identity_key, btrim(p_reason), p_now
    from app.service_visits visit
    left join app.service_visit_physical_isolation_rollout_exemptions exemption
      on exemption.sandbox_id = visit.sandbox_id
     and exemption.visit_id = visit.id
    left join app.service_visit_physical_isolation_qualification_handoffs handoff
      on handoff.sandbox_id = visit.sandbox_id
     and handoff.visit_id = visit.id
    where visit.sandbox_id = p_sandbox_id
      and visit.work_order_id = v_work_order.id
      and visit.responsibility_id = v_handoff_responsibility_id
      and visit.arrived_at is not null
      and exemption.visit_id is null
      and handoff.visit_id is null
      and (
        visit.status = 'reassigned'
        or visit.arrived_at >= v_safety_required_since
      );

    select coalesce(jsonb_agg(jsonb_build_object(
      'visitId', handoff.visit_id,
      'qualificationExpiresAt', handoff.qualification_expires_at,
      'reason', handoff.reason,
      'recordedAt', handoff.recorded_at
    ) order by handoff.visit_id), '[]'::jsonb)
      into v_handoff_snapshot
    from app.service_visit_physical_isolation_qualification_handoffs handoff
    where handoff.sandbox_id = p_sandbox_id
      and handoff.work_order_id = v_work_order.id
      and handoff.responsibility_id = v_handoff_responsibility_id
      and handoff.authorized_by_identity_key = v_identity.identity_key
      and handoff.recorded_at = p_now;

    insert into app.service_request_timeline_events (
      sandbox_id, request_id, event_key, summary, customer_visible,
      actor_key, occurred_at
    ) values (
      p_sandbox_id, v_work_order.request_id,
      'physical-isolation-qualification-handoff-recorded',
      '主管已记录当前工程师安全资格到期与未完成到场交接；继任合格工程师必须在新的现场访问完成首次物理隔离。',
      false, v_identity.identity_key, p_now
    );
    insert into app.service_request_audit_events (
      sandbox_id, request_id, identity_key, role_snapshot, action_key,
      outcome, after_snapshot, correlation_number, occurred_at
    ) values (
      p_sandbox_id, v_work_order.request_id, v_identity.identity_key,
      v_identity.role_key, 'physical-isolation-qualification-handoff', 'allowed',
      jsonb_build_object(
        'workOrderId', v_work_order.id,
        'qualificationHandoffs', v_handoff_snapshot,
        'transferCompletedAt', v_transfer_result.completed_at
      ),
      'ENG-' || upper(substr(replace(p_idempotency_key::text, '-', ''), 1, 12)),
      p_now
    );
  end if;

  return query select v_transfer_result.result_snapshot,
    v_transfer_result.replayed, v_transfer_result.completed_at,
    v_transfer_result.error_code;
end
$$;

revoke all on app.service_visit_physical_isolation_records from public;
revoke all on app.service_visit_physical_isolation_attachments from public;
revoke all on app.service_visit_physical_isolation_rollout_exemptions
  from public, weilu_app;
revoke all on app.service_visit_physical_isolation_qualification_handoffs
  from public, weilu_app;

-- 0026 / 0025 曾为 SECURITY INVOKER 命令留下这些表的通用写权限。
-- 物理隔离把离场和转派升级为不可绕过的安全边界后，应用连接不应还能
-- 直接改写访问状态或当前责任。排期和接受邀请改为受 RLS 约束的
-- SECURITY DEFINER 命令；它们仍在函数内复核会话、角色与版本，且以
-- app.current_sandbox_id 限定数据代次。
alter function app.schedule_service_visit(
  uuid, text, integer, uuid, uuid, integer, timestamptz, timestamptz,
  timestamptz, timestamptz, text, timestamptz
) security definer;
alter function app.accept_dispatch_invitation(
  uuid, text, integer, uuid, uuid, integer, timestamptz
) security definer;
-- 建邀与拒绝都会以 FOR SHARE 锁住候选人；候选人资格不能再留给
-- weilu_app 直写后，这两个已有正式命令也必须在受控边界内运行。
-- 它们的函数体仍会先校验会话、身份、角色、乐观版本和幂等键。
alter function app.create_dispatch_invitation(
  uuid, text, integer, uuid, uuid, integer, uuid, timestamptz
) security definer;
alter function app.reject_dispatch_invitation(
  uuid, text, integer, uuid, uuid, integer, text, timestamptz
) security definer;
alter function app.request_service_work_order_transfer(
  uuid, text, integer, uuid, uuid, integer, text, timestamptz
) security definer;
-- 候选人能力与安全资格是后续受控运营事实，不是应用连接可以临时改写
-- 的派工参数。当前 RC 仅需要确定性种子；将该写入 helper 设为受 RLS
-- 限定的 SECURITY DEFINER，后续 WL-SUP09 可在独立、带审计的命令中维护。
alter function app.seed_dispatch_engineer_candidates(uuid, uuid) security definer;

-- 安全危险一旦成立，服务端命令与 SLA / 设备停用事实都会以它为前提；
-- 不能让应用连接直接降级严重度后规避首次隔离。正式分诊函数本来就
-- 拒绝该降级，这个触发器把同一不变量延伸到任何表写入路径。
create function app.prevent_service_request_safety_downgrade()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  if old.severity = 'safety_hazard'
    and (
      new.severity <> 'safety_hazard'
      or new.priority <> 'emergency'
    ) then
    raise exception using errcode = 'P0001',
      message = 'WEILU_SERVICE_REQUEST_SAFETY_DOWNGRADE_FORBIDDEN';
  end if;
  return new;
end
$$;

create trigger service_requests_prevent_safety_downgrade
before update of severity, priority on app.service_requests
for each row execute function app.prevent_service_request_safety_downgrade();

-- 服务请求从创建起绑定同一客户、站点与设备。安全危险、设备停用和首次
-- 隔离均以这个目标为前提；允许应用连接把 request 改指向另一台设备会让
-- 已隔离的事实与实际危险对象脱钩。
create function app.prevent_service_request_target_rewrite()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  if new.object_id is distinct from old.object_id
    or new.device_id is distinct from old.device_id
    or new.customer_key is distinct from old.customer_key
    or new.site_id is distinct from old.site_id then
    raise exception using errcode = 'P0001',
      message = 'WEILU_SERVICE_REQUEST_TARGET_IMMUTABLE';
  end if;
  return new;
end
$$;

create trigger service_requests_prevent_target_rewrite
before update of object_id, device_id, customer_key, site_id
on app.service_requests
for each row execute function app.prevent_service_request_target_rewrite();

-- 安全危险未清除时，`inactive_pending_inspection` 不能由应用连接改回
-- `active`。物理隔离只是现场安全事实，绝不是恢复在用的授权；设备恢复
-- 必须由后续的安全与功能测试流程先清除危险再完成。限定到应用角色，
-- 保留迁移、种子和受控恢复命令在其各自事务中的管理路径。
create function app.prevent_unsafe_device_reactivation()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  if current_user = 'weilu_app'
    and new.status = 'active'
    and old.status is distinct from 'active'
    and exists (
      select 1
      from app.service_safety_hazards hazard
      where hazard.sandbox_id = new.sandbox_id
        and hazard.device_id = new.id
        and hazard.status <> 'cleared'
    ) then
    raise exception using errcode = 'P0001',
      message = 'WEILU_DEVICE_SAFETY_REACTIVATION_FORBIDDEN';
  end if;
  return new;
end
$$;

create trigger installation_devices_prevent_unsafe_reactivation
before update of status on app.installation_devices
for each row execute function app.prevent_unsafe_device_reactivation();

-- 工单从创建起始终绑定同一服务请求。否则直接重连到同一沙箱中的
-- 非安全请求同样会把离场 / 转派守卫错误地看作普通流程。
create function app.prevent_service_work_order_request_relink()
returns trigger
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
begin
  if new.request_id is distinct from old.request_id then
    raise exception using errcode = 'P0001',
      message = 'WEILU_SERVICE_WORK_ORDER_REQUEST_IMMUTABLE';
  end if;
  return new;
end
$$;

create trigger service_work_orders_prevent_request_relink
before update of request_id on app.service_work_orders
for each row execute function app.prevent_service_work_order_request_relink();

revoke insert, update, delete on app.service_visits from weilu_app;
revoke insert, update, delete on app.service_visit_command_records from weilu_app;
revoke insert, update, delete on app.current_work_order_responsibilities
  from weilu_app;
revoke insert, update, delete on app.dispatch_engineer_candidates from weilu_app;

revoke all on function app.enforce_private_attachment_sandbox_quota() from public;
revoke all on function app.prevent_physical_isolation_record_update() from public;
revoke all on function app.physical_isolation_record_json(uuid, uuid) from public;
revoke all on function app.service_work_order_physical_isolation_required_since(
  uuid, uuid
) from public;
revoke all on function app.service_visit_json(uuid, uuid) from public;
revoke all on function app.get_engineer_current_service_visit_workspace_v26(
  uuid, text, timestamptz
) from public, weilu_app;
revoke all on function app.update_service_visit_presence(
  uuid, text, integer, uuid, uuid, integer, text, timestamptz
) from public, weilu_app;
revoke all on function app.record_service_visit_arrival_v26(
  uuid, text, integer, uuid, uuid, integer, timestamptz
) from public, weilu_app;
revoke all on function app.record_service_visit_departure_v26(
  uuid, text, integer, uuid, uuid, integer, timestamptz
) from public, weilu_app;
revoke all on function app.transfer_service_work_order_v26(
  uuid, text, integer, uuid, uuid, integer, text, timestamptz
) from public, weilu_app;
revoke all on function app.get_engineer_current_service_visit_workspace(
  uuid, text, timestamptz
) from public;
revoke all on function app.submit_service_visit_physical_isolation(
  uuid, text, integer, uuid, uuid, integer, jsonb, text, text, jsonb, uuid, text,
  timestamptz
) from public;
revoke all on function app.get_service_visit_physical_isolation_attachment(
  uuid, text, uuid, timestamptz
) from public;
revoke all on function app.record_service_visit_departure(
  uuid, text, integer, uuid, uuid, integer, timestamptz
) from public;
revoke all on function app.transfer_service_work_order(
  uuid, text, integer, uuid, uuid, integer, text, timestamptz
) from public;

-- 已提交的隔离事实及其证据只允许由上方受控的 SECURITY DEFINER 命令
-- 一次性写入；应用角色保留读取工作台 JSON 所需的 SELECT，但不能绕过
-- 更正链、审计和附件处理直接追加记录或证据。
grant select on app.service_visit_physical_isolation_records to weilu_app;
grant select on app.service_visit_physical_isolation_attachments to weilu_app;
grant select on app.service_visit_physical_isolation_rollout_exemptions to weilu_app;
grant select on app.service_visit_physical_isolation_qualification_handoffs
  to weilu_app;
grant execute on function app.physical_isolation_record_json(uuid, uuid) to weilu_app;
grant execute on function app.service_work_order_physical_isolation_required_since(
  uuid, uuid
) to weilu_app;
grant execute on function app.service_visit_json(uuid, uuid) to weilu_app;
grant execute on function app.submit_service_visit_physical_isolation(
  uuid, text, integer, uuid, uuid, integer, jsonb, text, text, jsonb, uuid, text,
  timestamptz
) to weilu_app;
grant execute on function app.get_engineer_current_service_visit_workspace(
  uuid, text, timestamptz
) to weilu_app;
grant execute on function app.record_service_visit_arrival(
  uuid, text, integer, uuid, uuid, integer, timestamptz
) to weilu_app;
grant execute on function app.get_service_visit_physical_isolation_attachment(
  uuid, text, uuid, timestamptz
) to weilu_app;
grant execute on function app.record_service_visit_departure(
  uuid, text, integer, uuid, uuid, integer, timestamptz
) to weilu_app;
grant execute on function app.transfer_service_work_order(
  uuid, text, integer, uuid, uuid, integer, text, timestamptz
) to weilu_app;
