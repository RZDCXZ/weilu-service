create table app.demo_write_rate_limits (
  sandbox_id uuid not null,
  session_token_hash text not null,
  window_started_at timestamptz not null,
  request_count integer not null check (request_count >= 0),
  primary key (sandbox_id, session_token_hash),
  constraint demo_write_rate_limits_session_fk
    foreign key (sandbox_id, session_token_hash)
    references app.sandbox_sessions (sandbox_id, token_hash)
    on delete cascade
);

alter table app.demo_write_rate_limits enable row level security;
alter table app.demo_write_rate_limits force row level security;

create policy demo_write_rate_limits_current_sandbox on app.demo_write_rate_limits
  using (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid)
  with check (sandbox_id = nullif(current_setting('app.current_sandbox_id', true), '')::uuid);

create or replace function app.consume_demo_write_permit(
  p_sandbox_id uuid,
  p_session_token_hash text,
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
  v_limit app.demo_write_rate_limits%rowtype;
  v_now timestamptz := clock_timestamp();
  v_window interval;
begin
  if p_max_requests < 1 or p_window_ms < 1 then
    raise exception using
      errcode = '22023',
      message = 'WEILU_INVALID_RATE_LIMIT_CONFIG';
  end if;

  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);

  if not exists (
    select 1
    from app.sandbox_sessions ss
    where ss.sandbox_id = p_sandbox_id
      and ss.token_hash = p_session_token_hash
      and ss.expires_at > transaction_timestamp()
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_SANDBOX_SESSION_INVALID';
  end if;

  v_window := p_window_ms * interval '1 millisecond';

  insert into app.demo_write_rate_limits (
    sandbox_id,
    session_token_hash,
    window_started_at,
    request_count
  )
  values (p_sandbox_id, p_session_token_hash, v_now, 0)
  on conflict on constraint demo_write_rate_limits_pkey do nothing;

  select rate_limit.* into strict v_limit
  from app.demo_write_rate_limits rate_limit
  where rate_limit.sandbox_id = p_sandbox_id
    and rate_limit.session_token_hash = p_session_token_hash
  for update;

  if v_now >= v_limit.window_started_at + v_window then
    update app.demo_write_rate_limits rate_limit
    set
      window_started_at = v_now,
      request_count = 1
    where rate_limit.sandbox_id = p_sandbox_id
      and rate_limit.session_token_hash = p_session_token_hash;
    return query select true, 0;
    return;
  end if;

  if v_limit.request_count < p_max_requests then
    update app.demo_write_rate_limits rate_limit
    set request_count = rate_limit.request_count + 1
    where rate_limit.sandbox_id = p_sandbox_id
      and rate_limit.session_token_hash = p_session_token_hash;
    return query select true, 0;
    return;
  end if;

  return query
  select
    false,
    greatest(
      1,
      ceil(
        extract(epoch from (v_limit.window_started_at + v_window - v_now))
      )::integer
    );
end
$$;

revoke all on app.demo_write_rate_limits from public;
revoke all on function app.consume_demo_write_permit(uuid, text, integer, integer) from public;

grant select, insert, update on app.demo_write_rate_limits to weilu_app;
grant execute on function app.consume_demo_write_permit(uuid, text, integer, integer) to weilu_app;
