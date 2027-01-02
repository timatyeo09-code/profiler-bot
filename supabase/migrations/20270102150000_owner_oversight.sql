-- Maintain the existing register gate (services.enabled), including for
-- direct reads and notifications. Existing services retain their status.
alter table safeguarding.services
  add column owner_held boolean not null default false,
  add constraint owner_hold_disables_service check (not (owner_held and enabled));

-- Distinguish a hold (true), a release (false) and ordinary local changes
-- (null) in the existing append-only management history.
alter table safeguarding.management_audit
  add column owner_held boolean
  check (owner_held is null or (action='serviceStatus' and owner_held<>enabled));

-- Refuse stale local requests, including another pause that would otherwise
-- look successful and then disappear when the platform hold was released.
create function safeguarding.check_owner_hold() returns trigger
language plpgsql set search_path='' as $$
begin
  raise exception using errcode='PT409',message='Service on hold. Contact the platform owner.';
end $$;
revoke all on function safeguarding.check_owner_hold() from public,anon,authenticated,service_role;
create trigger protect_owner_hold before update of enabled on safeguarding.services
  for each row when (old.owner_held and new.owner_held)
  execute function safeguarding.check_owner_hold();

-- The server must verify the owner allowlist and bearer identity before this
-- call. As with bil_live_admin, service_role has no direct private table
-- privileges. This narrow entry point never joins case or case audit tables.
create function public.bil_live_owner(p_actor uuid,p_session uuid,p jsonb) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare
  change_hold boolean:=p->>'action'='ownerServiceHold';
  client uuid; sid uuid; wanted boolean; service_row safeguarding.services;
  keys_required constant text[]:=array['op','action','orgId','service','held'];
  id_pattern constant text:='^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  directory jsonb;
begin
  perform 1 from public.profiles b
    where b.id=p_actor and b.subscription_tier='admin' for share;
  if not found then raise exception using errcode='PT403',message='Authorisation required.';end if;

  -- Recheck the current session, verified authenticator, user and profile.
  -- Delegate existing grants and organisation changes, including all their
  -- validation and auditing, within this same transaction.
  perform public.bil_live_admin(p_actor,p_session,true,
    case when change_hold then '{"op":"admin","action":"overview"}'::jsonb else p end);

  if change_hold then
    if jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>16384
        or p->>'op' is distinct from 'admin' or not (p ?& keys_required)
        or p-keys_required<>'{}'::jsonb or jsonb_typeof(p->'held') is distinct from 'boolean'
        or jsonb_typeof(p->'orgId') is distinct from 'string' or p->>'orgId' !~* id_pattern
        or jsonb_typeof(p->'service') is distinct from 'string' or p->>'service' !~* id_pattern then
      raise exception using errcode='PT400',message='Check the service and status.';
    end if;
    client:=(p->>'orgId')::uuid;
    sid:=(p->>'service')::uuid;
    wanted:=(p->>'held')::boolean;

    -- Use the same lock order as client administration and the register.
    perform 1 from safeguarding.live_organisations a
      where a.org_id=client and a.enabled for update;
    if not found then raise exception using errcode='PT403',message='Organisation unavailable.';end if;
    select * into service_row from safeguarding.services s
      where s.org_id=client and s.id=sid for update;
    if not found then raise exception using errcode='PT403',message='Service unavailable.';end if;
    if service_row.owner_held=wanted or (wanted and not service_row.enabled) then
      raise exception using errcode='PT409',message='Service status changed. Refresh the directory.';
    end if;
    if not wanted and (service_row.approved_at is null or service_row.approved_at>now()
        or coalesce(btrim(service_row.approval_ref),'')='' or coalesce(btrim(service_row.route),'')='') then
      raise exception using errcode='PT409',message='Approval required.';
    end if;
    update safeguarding.services set owner_held=wanted,enabled=not wanted
      where org_id=client and id=sid;
    insert into safeguarding.management_audit(actor,org_id,service_id,action,enabled,owner_held)
      values(p_actor,client,sid,'serviceStatus',not wanted,wanted);
  end if;

  -- Build an explicit projection in a single snapshot. Count assignments,
  -- including the nominated lead, without returning individual staff lists.
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',a.org_id,'name',o.name,'leadName',a.lead_name,'enabled',a.enabled,
    'serviceCount',jsonb_array_length(d.services),'services',d.services)
    order by o.name,a.org_id),'[]'::jsonb) into directory
  from safeguarding.live_organisations a join public.organisations o on o.id=a.org_id
  cross join lateral (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',s.id,'name',s.name,'nation',s.nation,'purpose',s.purpose,'scope',s.scope,
      'enabled',s.enabled,'held',s.owner_held,'staffCount',(
        select count(*) from safeguarding.staff b
        where b.service_id=s.id and b.org_id=a.org_id and b.active
      )) order by s.name,s.id),'[]'::jsonb) as services
    from safeguarding.services s where s.org_id=a.org_id
  ) d;
  return jsonb_build_object('owner',true,'organisations',directory);
end $$;
revoke all on function public.bil_live_owner(uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.bil_live_owner(uuid,uuid,jsonb) to service_role;
