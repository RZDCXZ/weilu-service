drop function app.list_demo_objects(uuid, text);

create function app.list_demo_objects(
  p_sandbox_id uuid,
  p_session_token_hash text
)
returns table (
  identity_key text,
  display_name text,
  identity_revision integer,
  objects jsonb
)
language plpgsql
security invoker
set search_path = app, pg_temp
as $$
declare
  v_identity_key text;
  v_display_name text;
  v_identity_revision integer;
begin
  perform set_config('app.current_sandbox_id', p_sandbox_id::text, true);

  select identity.identity_key, identity.display_name, ss.identity_revision
  into v_identity_key, v_display_name, v_identity_revision
  from app.sandbox_sessions ss
  join app.sandbox_role_presets identity
    on identity.sandbox_id = ss.sandbox_id
   and identity.identity_key = ss.current_identity_key
  where ss.sandbox_id = p_sandbox_id
    and ss.token_hash = p_session_token_hash
    and ss.expires_at > transaction_timestamp();

  if not found then
    raise exception using
      errcode = 'P0001',
      message = 'WEILU_SANDBOX_SESSION_INVALID';
  end if;

  return query
  select
    v_identity_key,
    v_display_name,
    v_identity_revision,
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', object.id,
          'objectKey', object.object_key,
          'objectType', object.object_type,
          'title', object.title,
          'customerName', customer.display_name,
          'version', object.version
        )
        order by object.sort_order
      ) filter (where object.id is not null),
      '[]'::jsonb
    )
  from app.demo_authorization_objects object
  join app.demo_customers customer
    on customer.sandbox_id = object.sandbox_id
   and customer.customer_key = object.customer_key
  where object.sandbox_id = p_sandbox_id
    and (
      (v_identity_key = 'sales' and object.object_type in ('lead', 'installation_contract'))
      or (v_identity_key = 'dispatch' and object.object_type in ('service_request', 'work_order'))
      or (v_identity_key = 'engineer' and object.assigned_identity_key = 'engineer')
      or (v_identity_key = 'warehouse' and object.object_type = 'parts_request')
      or v_identity_key = 'supervisor'
      or (v_identity_key = 'reviewer' and object.object_type = 'warranty_review')
      or (
        v_identity_key in ('customer_admin', 'customer_operator')
        and object.customer_visible
        and exists (
          select 1
          from app.demo_customer_memberships membership
          where membership.sandbox_id = object.sandbox_id
            and membership.identity_key = v_identity_key
            and membership.customer_key = object.customer_key
        )
      )
    );
end
$$;

revoke all on function app.list_demo_objects(uuid, text) from public;
grant execute on function app.list_demo_objects(uuid, text) to weilu_app;
