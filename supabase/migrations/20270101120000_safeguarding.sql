-- Additive and deliberately empty. No training, member or existing case is imported.
-- Services and staff are provisioned out of band by an authorised database operator.
create schema safeguarding;
revoke all on schema safeguarding from public,anon,authenticated,service_role;

create table safeguarding.services (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 160),
  nation text not null check (nation in ('England','Wales','Scotland','Northern Ireland')),
  scope text not null check (scope in ('adult','child','both')),
  route text check (length(route)<=2000),
  enabled boolean not null default false,
  approval_ref text, approved_at timestamptz,
  unique (org_id,id),
  check (not enabled or (approved_at is not null and coalesce(btrim(approval_ref),'')<>''
                 and coalesce(btrim(route),'')<>''))
);
create table safeguarding.staff (
  user_id uuid not null references auth.users(id) on delete restrict,
  service_id uuid not null,
  org_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 140),
  role text not null check (role in ('lead','practitioner','auditor')),
  active boolean not null default false,
  foreign key (org_id,service_id) references safeguarding.services(org_id,id) on delete restrict,
  primary key(service_id,user_id)
);
create index staff_by_user on safeguarding.staff(user_id) where active;

create table safeguarding.records (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references safeguarding.services(id) on delete restrict,
  ref text not null unique default ('SG-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,14))),
  subject text not null check (length(subject) between 1 and 80),
  kind text not null check (kind in ('adult','child')),
  priority text not null check (priority in ('routine','urgent','immediate')),
  state text not null default 'open' check(state in ('open','referred','closed')),
  owner uuid not null,
  review timestamptz,
  version integer not null default 1 check (version>0),
  updated timestamptz not null default now(),
  foreign key (service_id,owner) references safeguarding.staff(service_id,user_id),
  unique (service_id,id),
  check ((state='closed')=(review is null))
);
create index service_reviews on safeguarding.records(service_id,review,id);
create index case_assignment on safeguarding.records(service_id,owner,review);

create table safeguarding.events (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null,
  record_id uuid not null,
  version integer not null,
  actor uuid not null,
  author text not null,
  at timestamptz not null default now(),
  type text not null check(type in ('create','note','review','referral','correction','assign','close','reopen')),
  data jsonb not null,
  request_key uuid not null,
  unique(record_id,version),
  unique(service_id,actor,request_key),
  foreign key (service_id,actor) references safeguarding.staff(service_id,user_id),
  foreign key (service_id,record_id) references safeguarding.records(service_id,id)
);
create table safeguarding.audit (
  id bigint generated always as identity primary key,
  service_id uuid not null,
  record_id uuid,
  actor uuid not null,
  author text not null,
  at timestamptz not null default clock_timestamp(),
  action text not null,
  version integer,
  foreign key (service_id,actor) references safeguarding.staff(service_id,user_id),
  foreign key (service_id,record_id) references safeguarding.records(service_id,id)
);
create index access_history on safeguarding.audit(service_id,record_id,id desc);

-- Only the fixed RPC owner has access. All five tables deny direct Data API access.
alter table safeguarding.services enable row level security;
alter table safeguarding.staff enable row level security;
alter table safeguarding.records enable row level security;
alter table safeguarding.events enable row level security;
alter table safeguarding.audit enable row level security;
revoke all on all tables in schema safeguarding from public,anon,authenticated,service_role;
revoke all on all sequences in schema safeguarding from public,anon,authenticated,service_role;
create function safeguarding.append_only() returns trigger language plpgsql set search_path='' as $$
begin
  raise exception using errcode='42501',message='Append a correction instead.';
end $$;
create trigger preserve_history before update or delete or truncate on safeguarding.events
for each statement execute function safeguarding.append_only();
create trigger preserve_audit before update or delete or truncate on safeguarding.audit
for each statement execute function safeguarding.append_only();

create function safeguarding.summary(r safeguarding.records) returns jsonb
language sql stable set search_path='' as $$
  select to_jsonb(r) - 'service_id'
$$;
create function safeguarding.valid_time(t text) returns timestamptz
language plpgsql stable set search_path='' as $$
begin
  if t is null or t !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}([.][0-9]{1,6})?)?(Z|[+-][0-9]{2}:[0-9]{2})$' then
    raise exception using errcode='PT400',message='An ISO date and time with time zone is required.';
  end if;
  return t::timestamptz;
end $$;
create function safeguarding.validate_entry(t text,d jsonb) returns void
language plpgsql set search_path='' as $$
declare fields text[]; k text;
begin
  fields:=string_to_array(case t
    when 'create' then 'subject kind priority occurred source facts words wishes safety action review'
    when 'note' then 'text'
    when 'correction' then 'entry text reason'
    when 'referral' then 'destination contacted reference reason text review'
    when 'review' then 'priority text action review'
    when 'assign' then 'owner reason'
    when 'close' then 'text reason'
    when 'reopen' then 'reason priority review'
  end,' ');
  if fields is null or jsonb_typeof(d) is distinct from 'object' or d-fields<>'{}'::jsonb then
    raise exception using errcode='PT400',message='Invalid entry.';
  end if;
  foreach k in array fields loop
    if jsonb_typeof(d->k) is distinct from 'string' or (d->>k) !~ '[^[:space:]]'
       or length(d->>k) > (case k when 'subject' then 80 when 'source' then 160 else 4000 end) then
      raise exception using errcode='PT400',message='Missing or invalid entry field.';
    end if;
  end loop;
  if (d?'kind' and d->>'kind' not in ('adult','child')) or
     (d?'priority' and d->>'priority' not in ('routine','urgent','immediate')) or
     (d?'review' and safeguarding.valid_time(d->>'review')<=now()) or
     (d?'occurred' and safeguarding.valid_time(d->>'occurred')>now()) or
     (d?'contacted' and safeguarding.valid_time(d->>'contacted')>now()) then
    raise exception using errcode='PT400',message='Check priorities and dates.';
  end if;
end $$;
revoke execute on all functions in schema safeguarding from public,anon,authenticated,service_role;

-- The caller cannot supply actor, role, timestamps, version increments or tenancy.
create function public.bil_safeguarding(p jsonb) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare
  j jsonb:=auth.jwt(); uid uuid:=auth.uid(); org uuid; sid uuid;
  who safeguarding.staff; svc safeguarding.services; r safeguarding.records; prev safeguarding.events;
  op text:=p->>'op'; d jsonb:=p->'data'; t text:=p->>'type'; request_id uuid;
  choices jsonb; people jsonb; details jsonb; items jsonb; total bigint; rec_id uuid;
  flt text:=coalesce(p->>'filter','open'); q text:=btrim(coalesce(p->>'q','')); pg integer;
  permitted text[]; action_name text; target uuid; ver integer; first_version integer; audit_limit bigint;
begin
  if uid is null or j->>'role' is distinct from 'authenticated' or j->>'aal' is distinct from 'aal2'
     or not exists (select 1 from auth.sessions x join auth.mfa_factors m on m.id=x.factor_id and m.user_id=x.user_id
        join auth.users u on u.id=x.user_id
        where x.id=(j->>'session_id')::uuid and x.user_id=uid and x.aal='aal2'
          and x.created_at > now()-interval '1 hour' and (x.not_after is null or x.not_after>now())
          and m.status='verified' and m.factor_type='totp' and u.deleted_at is null
          and (u.banned_until is null or u.banned_until<=now())) then
    raise exception using errcode='PT403',message='Sign in again with two steps.';
  end if;
  select organisation_id into org from public.profiles
    where id=uid and account_status='active' and subscription_tier in ('pilot','professional','enterprise','admin')
    and (access_expires_at is null or access_expires_at>now()) for share;
  if org is null then raise exception using errcode='PT403',message='Access unavailable.';end if;
  permitted:=string_to_array(case op when 'list' then 'op service page filter q' when 'audit' then 'op service page id snapshot'
    when 'read' then 'op service id before' when 'create' then 'op service key data'
    when 'change' then 'op service key id version type data' end,' ');
  if permitted is null or p-permitted<>'{}'::jsonb or octet_length(p::text)>120000 then
    raise exception using errcode='PT400',message='Invalid request.';
  end if;
  sid:=(p->>'service')::uuid;
  if sid is null then
    select jsonb_agg(jsonb_build_object('id',v.id,'name',v.name,'nation',v.nation) order by v.name,v.id)
      into choices from safeguarding.staff s join safeguarding.services v on v.id=s.service_id
      where s.org_id=org and s.user_id=uid and s.active and v.enabled and v.approved_at<=now();
    if jsonb_array_length(choices)>1 and op='list' then return jsonb_build_object('services',choices);end if;
    if jsonb_array_length(choices)=1 then sid:=(choices->0->>'id')::uuid;end if;
  end if;
  select * into svc from safeguarding.services where id=sid and org_id=org and enabled and approved_at<=now() for share;
  if not found then raise exception using errcode='PT403',message='Service unavailable.';end if;
  select * into who from safeguarding.staff where service_id=sid and user_id=uid and org_id=org and active for share;
  if not found then raise exception using errcode='PT403',message='Access unavailable.';end if;
  pg:=coalesce((p->>'page')::integer,0);
  if pg not between 0 and 1000000 or length(q)>80 or flt not in ('open','all','due','closed') then
    raise exception using errcode='PT400',message='Check the filters.';
  end if;
  if op='list' then
    with matching as materialized (
      select c.* from safeguarding.records c
      where c.service_id=sid and (who.role<>'practitioner' or c.owner=uid)
       and (svc.scope='both' or svc.scope=c.kind)
       and (flt='all' or (flt='open' and c.state<>'closed') or (flt='closed' and c.state='closed')
          or (flt='due' and c.review<=now()+interval '24 hours'))
       and (q='' or strpos(lower(c.ref),lower(q))>0 or strpos(lower(c.subject),lower(q))>0)
    ), page_rows as (
      select * from matching order by review nulls last,id limit 30 offset pg*30
    )
    select (select count(*) from matching),
      coalesce((select jsonb_agg(to_jsonb(a)-'service_id' order by a.review nulls last,a.id) from page_rows a),'[]')
      into total,items;
    select coalesce(jsonb_agg(jsonb_build_object('id',s.user_id,'name',s.name,'role',s.role) order by s.name,s.user_id),'[]')
      into people from safeguarding.staff s join public.profiles b on b.id=s.user_id and b.organisation_id=s.org_id
      join auth.users au on au.id=s.user_id
      where au.deleted_at is null and (au.banned_until is null or au.banned_until<=now())
       and s.service_id=sid and s.active and (who.role<>'practitioner' or s.user_id=uid)
       and b.account_status='active' and (b.access_expires_at is null or b.access_expires_at>now())
       and b.subscription_tier in ('pilot','professional','enterprise','admin');
    details:=jsonb_build_object('id',uid,'name',who.name,'role',who.role,'organisation',
      (select name from public.organisations where id=org),'serviceId',sid,'serviceName',svc.name,
      'scope',svc.scope,'nation',svc.nation,'route',svc.route);
    insert into safeguarding.audit(service_id,actor,author,action) values(sid,uid,who.name,'list');
    insert into safeguarding.audit(service_id,record_id,actor,author,action,version)
      select sid,(a->>'id')::uuid,uid,who.name,'summary',(a->>'version')::integer from jsonb_array_elements(items) a;
    return jsonb_build_object('identity',details,'staff',people,'cases',items,'total',total);
  end if;

  if op in ('create','change') then
    if who.role='auditor' or (op='change' and t in ('assign','close','reopen') and who.role<>'lead') then
      raise exception using errcode='PT403',message='Action unavailable.';
    end if;
    if op='create' then t:='create';
    elsif t is null or t='create' or jsonb_typeof(p->'version') is distinct from 'number'
       or (p->>'version') !~ '^[1-9][0-9]{0,8}$' then
      raise exception using errcode='PT400',message='Invalid change.';
    end if;
    request_id:=(p->>'key')::uuid;
    if request_id is null then raise exception using errcode='PT400',message='Missing request key.'; end if;
    -- Serialise uncertain retries, then re-check record access before returning anything.
    perform pg_advisory_xact_lock(hashtextextended(uid::text||request_id::text,0));
    select * into prev from safeguarding.events where service_id=sid and actor=uid and request_key=request_id;
    if found then
      if prev.type is distinct from t or prev.data is distinct from d
        or (op='change' and (prev.record_id is distinct from (p->>'id')::uuid
             or prev.version-1 is distinct from (p->>'version')::int)) then
        raise exception using errcode='PT409',message='This request has already been used.';
      end if;
      op:='read'; rec_id:=prev.record_id;
    else
      perform safeguarding.validate_entry(t,d);
    end if;
  end if;

  if op='create' then
    if svc.scope<>'both' and svc.scope<>d->>'kind' then
      raise exception using errcode='PT403',message='Outside service scope.';
    end if;
    insert into safeguarding.records(service_id,subject,kind,priority,owner,review)
    values(sid,btrim(d->>'subject'),d->>'kind',d->>'priority',uid,(d->>'review')::timestamptz)
    returning * into r;
  else
    rec_id:=coalesce(rec_id,(p->>'id')::uuid);
    if rec_id is null then raise exception using errcode='PT400',message='Record required.';end if;
    select * into r from safeguarding.records c where c.id=rec_id and c.service_id=sid
      and (who.role<>'practitioner' or c.owner=uid)
      and (svc.scope='both' or c.kind=svc.scope) for update;
    if not found then raise exception using errcode='PT404',message='Record unavailable.'; end if;
    if op='change' then
      if r.version<>(p->>'version')::int then
        raise exception using errcode='PT409',message='A newer entry exists.';
      end if;
      if (r.state='closed' and t not in ('correction','reopen')) or (r.state<>'closed' and t='reopen') then
        raise exception using errcode='PT409',message='Check the record status.';
      end if;
      if t='correction' and not exists(select 1 from safeguarding.events e
          where e.record_id=r.id and e.id=(d->>'entry')::uuid) then
        raise exception using errcode='PT400',message='Choose an entry in this record.';
      end if;
      if t='assign' then
        target:=(d->>'owner')::uuid;
        perform 1 from safeguarding.staff s join public.profiles b on b.id=s.user_id and b.organisation_id=s.org_id
          join auth.users u on u.id=b.id where s.service_id=sid and s.user_id=target and s.active
          and s.role in ('lead','practitioner') and b.account_status='active'
          and b.subscription_tier in ('pilot','professional','enterprise','admin')
          and (b.access_expires_at is null or b.access_expires_at>now())
          and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()) for share of s,b;
        if not found or target=r.owner then
          raise exception using errcode='PT400',message='Choose another active member of staff.';
        end if;
      end if;
      update safeguarding.records set
        version=r.version+1,updated=clock_timestamp(),owner=coalesce(target,r.owner),
        priority=coalesce(d->>'priority',r.priority),
        state=case t when 'close' then 'closed' when 'reopen' then 'open' when 'referral' then 'referred' else r.state end,
        review=case when t='close' then null else coalesce((d->>'review')::timestamptz,r.review) end
        where id=r.id returning * into r;
    end if;
  end if;
  if op in ('create','change') then
    insert into safeguarding.events(service_id,record_id,version,actor,author,at,type,data,request_key)
      values(sid,r.id,r.version,uid,who.name,r.updated,t,d,request_id);
    action_name:=t;
  else action_name:=op;
  end if;
  if op='audit' and who.role='practitioner' then
    raise exception using errcode='PT403',message='Oversight role required.';
  end if;
  insert into safeguarding.audit(service_id,record_id,actor,author,action,version)
    values(sid,r.id,uid,who.name,action_name,r.version);
  if op='audit' then
    -- Keep the same upper bound when paging. Each view also writes its own log entry.
    select coalesce((p->>'snapshot')::bigint,max(a.id)) into audit_limit
      from safeguarding.audit a where a.record_id=r.id;
    select count(*) into total from safeguarding.audit a where a.record_id=r.id and a.id<=audit_limit;
    select coalesce(jsonb_agg(to_jsonb(a)-'id' order by a.id desc),'[]') into items
      from (select x.id,x.at,x.author,x.action,x.version from safeguarding.audit x
        where x.record_id=r.id and x.id<=audit_limit order by x.id desc limit 30 offset pg*30) a;
    return jsonb_build_object('entries',items,'total',total,'snapshot',audit_limit::text);
  end if;
  -- Bound the response even on long-running cases. A page is at most 30 events.
  ver:=coalesce((p->>'before')::int,r.version+1);
  if ver<2 or ver>r.version+1 then raise exception using errcode='PT400',message='Invalid chronology page.';end if;
  select jsonb_agg(to_jsonb(a) order by version),min(version) into items,first_version
    from (select e.id,e.version,e.at,e.author,e.type,e.data from safeguarding.events e
      where e.record_id=r.id and e.version<ver order by e.version desc limit 30) a;
  return jsonb_build_object('record',safeguarding.summary(r)||jsonb_build_object(
    'events',items,'before',case when first_version>1 then first_version end));
exception when data_exception or check_violation then
  raise exception using errcode='PT400',message='Check the request fields.';
end $$;
revoke all on function public.bil_safeguarding(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.bil_safeguarding(jsonb) to authenticated;
