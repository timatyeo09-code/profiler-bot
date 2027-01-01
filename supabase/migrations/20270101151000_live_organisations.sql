-- No implicit owner access to services. The server verifies the access token
-- and its owner allowlist. Only the server role can call this management RPC.
-- Nothing here enables a service, creates an account or imports training data.
create table safeguarding.management_audit (
  id bigint generated always as identity primary key,
  at timestamptz not null default clock_timestamp(),
  actor uuid not null references auth.users(id) on delete restrict,
  org_id uuid not null references safeguarding.live_organisations(org_id) on delete restrict,
  action text not null check (action in ('grant','organisationStatus','createService','serviceStatus','setStaff','removeStaff')),
  service_id uuid,
  target_id uuid references auth.users(id) on delete restrict,
  assigned_role text check (assigned_role in ('lead','practitioner','auditor')),
  enabled boolean not null,
  foreign key(org_id,service_id) references safeguarding.services(org_id,id) on delete restrict
);
alter table safeguarding.management_audit enable row level security;
revoke all on safeguarding.management_audit from public,anon,authenticated,service_role;
revoke all on sequence safeguarding.management_audit_id_seq from public,anon,authenticated,service_role;
create trigger keep_management_audit before update or delete or truncate on safeguarding.management_audit
for each statement execute function safeguarding.append_only();

create function public.bil_live_admin(p_actor uuid,p_session uuid,p_owner boolean,p jsonb) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare
  cmd text:=p->>'action'; fields text[]; k text; v text;
  oid_client uuid; sid uuid; target uuid; previous_org uuid; actor_org uuid;
  admin safeguarding.live_organisations; service_row safeguarding.services;
  label text:=btrim(p->>'name'); org_label text:=btrim(p->>'organisation');
  staff_role text:=p->>'role'; on_flag boolean; overview jsonb;
begin
  -- Recheck the stored session and factor even when the server has validated
  -- the bearer token. No identity, owner flag or session is taken from p.
  if p_owner is null or not exists (
    select 1 from auth.sessions x
    join auth.mfa_factors m on m.id=x.factor_id and m.user_id=x.user_id
    join auth.users u on u.id=x.user_id
    where x.id=p_session and x.user_id=p_actor and x.aal='aal2'
      and x.created_at>now()-interval '1 hour' and (x.not_after is null or x.not_after>now())
      and m.status='verified' and m.factor_type='totp' and u.email_confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
  ) then raise exception using errcode='PT403',message='Authorisation required.';end if;
  select b.organisation_id into actor_org from public.profiles b
    where b.id=p_actor and b.account_status='active'
      and (b.access_expires_at is null or b.access_expires_at>now())
      and b.subscription_tier in ('demo','pilot','professional','enterprise','admin') for share;
  if not found then raise exception using errcode='PT403',message='Authorisation required.';end if;

  if p_owner then
    if cmd not in ('overview','grant','organisationStatus') then
      raise exception using errcode='PT403',message='Action unavailable.';
    end if;
  else
    if cmd not in ('overview','createService','serviceStatus','setStaff','removeStaff') then
      raise exception using errcode='PT403',message='Action unavailable.';
    end if;
    -- Serialise changes with owner suspension. A service lead who was added
    -- later cannot promote themselves to organisation administrator.
    select * into admin from safeguarding.live_organisations a
      where a.org_id=actor_org and a.lead_id=p_actor and a.enabled for update;
    if not found then raise exception using errcode='PT403',message='Action unavailable.';end if;
    oid_client:=admin.org_id;
  end if;

  fields:=string_to_array(case cmd
    when 'overview' then 'op action'
    when 'grant' then 'op action organisation userId email name'
    when 'organisationStatus' then 'op action orgId enabled'
    when 'createService' then 'op action name nation scope purpose route approvalRef'
    when 'serviceStatus' then 'op action service enabled'
    when 'setStaff' then 'op action service userId name email role'
    when 'removeStaff' then 'op action service userId'
  end,' ');
  if fields is null or jsonb_typeof(p) is distinct from 'object' or p->>'op' is distinct from 'admin'
      or octet_length(p::text)>16384 or not (p ?& fields) or p-fields<>'{}'::jsonb then
    raise exception using errcode='PT400',message='Invalid request.';
  end if;
  foreach k in array fields loop
    if k='enabled' then
      if jsonb_typeof(p->k) is distinct from 'boolean' then
        raise exception using errcode='PT400',message='Check the status.';
      end if;
      on_flag:=(p->>k)::boolean;
    else
      v:=p->>k;
      if jsonb_typeof(p->k) is distinct from 'string' or v !~ '[^[:space:]]'
          or (case when k='route' then translate(v,E'\r\n','') else v end) ~ '[[:cntrl:]]'
          or length(v)>(case k when 'organisation' then 160 when 'email' then 254
               when 'name' then case when cmd='createService' then 160 else 140 end
               when 'route' then 2000 when 'approvalRef' then 240 else 50 end)
          or (k in ('service','orgId','userId') and v !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
          or (k='email' and btrim(v) !~ '^[^[:space:]@]+@[^[:space:]@]+$') then
        raise exception using errcode='PT400',message='Check the details.';
      end if;
    end if;
  end loop;
  if (cmd='setStaff' and staff_role not in ('lead','practitioner','auditor'))
      or (cmd='createService' and (p->>'nation' not in ('England','Wales','Scotland','Northern Ireland')
        or p->>'scope' not in ('adult','child','both') or p->>'purpose' not in ('casework','safeguarding'))) then
    raise exception using errcode='PT400',message='Check the service or role.';
  end if;
  if p?'service' then
    sid:=(p->>'service')::uuid;
    select * into service_row from safeguarding.services s where s.org_id=oid_client and s.id=sid for update;
    if not found then raise exception using errcode='PT403',message='Service unavailable.';end if;
  end if;
  if p?'userId' then
    target:=(p->>'userId')::uuid;
    if target=p_actor or target=admin.issued_by then
      raise exception using errcode='PT403',message='This account cannot be assigned or changed.';
    end if;
  end if;
  if cmd in ('grant','setStaff') then
    -- No account search: both details must match. Never bind an account on
    -- the basis of an email alone. No automatic transfer or paid-tier change.
    perform pg_advisory_xact_lock(hashtextextended('bil-live-user-'||target::text,0));
    select b.organisation_id into previous_org from public.profiles b join auth.users u on u.id=b.id
      where u.id=target and lower(u.email)=lower(btrim(p->>'email')) and u.email_confirmed_at is not null
        and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
        and b.account_status='active' and (b.access_expires_at is null or b.access_expires_at>now())
        and b.subscription_tier in ('demo','pilot','professional','enterprise','admin')
        and exists(select 1 from auth.mfa_factors m where m.user_id=target and m.status='verified' and m.factor_type='totp')
      for share of b;
    if not found or (previous_org is not null and previous_org is distinct from oid_client)
      or exists(select 1 from safeguarding.live_organisations a
           where a.issued_by=target or (a.lead_id=target and a.org_id is distinct from oid_client))
      or exists(select 1 from safeguarding.staff s where s.user_id=target and s.org_id is distinct from oid_client) then
      raise exception using errcode='PT409',message='Account unavailable for this assignment.';
    end if;
  end if;

  case cmd
    when 'grant' then
      perform pg_advisory_xact_lock(hashtextextended('bil-live-name-'||lower(org_label),0));
      if exists(select 1 from public.organisations o where lower(btrim(o.name))=lower(org_label)) then
        raise exception using errcode='PT409',message='Organisation unavailable.';
      end if;
      oid_client:=gen_random_uuid();
      insert into public.organisations(id,name) values(oid_client,org_label);
      insert into safeguarding.live_organisations(org_id,lead_id,lead_name,issued_by)
        values(oid_client,target,label,p_actor);
      on_flag:=true;
    when 'organisationStatus' then
      oid_client:=(p->>'orgId')::uuid;
      update safeguarding.live_organisations set enabled=on_flag where org_id=oid_client;
      if not found then raise exception using errcode='PT403',message='Organisation unavailable.';end if;
    when 'createService' then
      if exists(select 1 from safeguarding.services s where s.org_id=oid_client and lower(btrim(s.name))=lower(label)) then
        raise exception using errcode='PT409',message='Service name unavailable.';
      end if;
      insert into safeguarding.services(org_id,name,nation,scope,purpose,route,approval_ref,approved_at,enabled)
        values(oid_client,label,p->>'nation',p->>'scope',p->>'purpose',btrim(p->>'route'),btrim(p->>'approvalRef'),now(),true)
        returning id into sid;
      insert into safeguarding.staff(org_id,service_id,user_id,name,role,active)
        values(oid_client,sid,p_actor,admin.lead_name,'lead',true);
      target:=p_actor; staff_role:='lead'; on_flag:=true;
    when 'serviceStatus' then
      if on_flag and (service_row.approved_at is null or service_row.approved_at>now()
          or coalesce(btrim(service_row.approval_ref),'')='' or coalesce(btrim(service_row.route),'')='') then
        raise exception using errcode='PT409',message='Approval required.';
      end if;
      update safeguarding.services set enabled=on_flag where id=sid and org_id=oid_client;
    when 'setStaff' then
      insert into safeguarding.staff(org_id,service_id,user_id,name,role,active)
        values(oid_client,sid,target,label,staff_role,true)
        on conflict (service_id,user_id) do update set name=excluded.name,role=excluded.role,active=true;
      on_flag:=true;
    when 'removeStaff' then
      -- Keep history and the organisation binding. A revoked user cannot
      -- automatically move to a different client or regain their old records.
      update safeguarding.staff set active=false
        where service_id=sid and org_id=oid_client and user_id=target
        returning role into staff_role;
      if not found then raise exception using errcode='PT403',message='Staff unavailable.';end if;
      on_flag:=false;
    when 'overview' then null;
  end case;
  if cmd in ('grant','setStaff') and previous_org is null then
    update public.profiles set organisation_id=oid_client where id=target and organisation_id is null;
    if not found then raise exception using errcode='PT409',message='Account unavailable for this assignment.';end if;
  end if;
  if cmd<>'overview' then
    insert into safeguarding.management_audit(actor,org_id,service_id,action,target_id,assigned_role,enabled)
      values(p_actor,oid_client,sid,cmd,target,staff_role,on_flag);
  end if;

  if p_owner then
    select coalesce(jsonb_agg(jsonb_build_object('id',a.org_id,'name',o.name,'leadName',a.lead_name,
        'enabled',a.enabled,'serviceCount',(select count(*) from safeguarding.services s where s.org_id=a.org_id))
        order by o.name,a.org_id),'[]'::jsonb) into overview
      from safeguarding.live_organisations a join public.organisations o on o.id=a.org_id;
    return jsonb_build_object('owner',true,'organisations',overview);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'nation',s.nation,
      'scope',s.scope,'purpose',s.purpose,'route',s.route,'enabled',s.enabled,
      'staff',(select coalesce(jsonb_agg(jsonb_build_object('id',b.user_id,'name',b.name,
        'role',b.role,'active',b.active,'admin',b.user_id=p_actor) order by b.name,b.user_id),'[]'::jsonb)
        from safeguarding.staff b where b.org_id=oid_client and b.service_id=s.id))
      order by s.name,s.id),'[]'::jsonb) into overview from safeguarding.services s where s.org_id=oid_client;
  return jsonb_build_object('owner',false,'organisation',
    (select o.name from public.organisations o where o.id=oid_client),'services',overview);
exception
  when unique_violation then raise exception using errcode='PT409',message='This change conflicts with an existing assignment.';
  when data_exception or check_violation then raise exception using errcode='PT400',message='Check the request fields.';
end $$;
revoke all on function public.bil_live_admin(uuid,uuid,boolean,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.bil_live_admin(uuid,uuid,boolean,jsonb) to service_role;
