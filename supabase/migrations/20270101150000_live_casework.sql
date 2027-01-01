-- Add a separate purpose to each approved service. Existing services retain
-- their purpose and references. No organisation, access or record is created.
alter table safeguarding.services
  add column purpose text not null default 'safeguarding'
  check (purpose in ('safeguarding','casework'));

create function safeguarding.keep_purpose() returns trigger
language plpgsql set search_path='' as $$
begin
  raise exception using errcode='42501',message='A different purpose requires a separate service.';
end $$;
revoke all on function safeguarding.keep_purpose() from public,anon,authenticated,service_role;
create trigger fixed_purpose before update on safeguarding.services
for each row when (old.purpose is distinct from new.purpose)
execute function safeguarding.keep_purpose();

-- No payloads or subjects in the watch query. This covering index also
-- supports a staff member's own assignments within a large service.
create index casework_watch on safeguarding.records (service_id,owner)
  include (id,kind,version,review);

create function safeguarding.change_stamp(v jsonb) returns text
language sql immutable strict set search_path='' as $$
  select encode(sha256(convert_to(v::text,'UTF8')),'hex')
$$;
revoke all on function safeguarding.change_stamp(jsonb) from public,anon,authenticated,service_role;

-- This private registry is empty at migration. Only the separate management
-- gateway can grant a new organisation. An existing organisation is not moved
-- into this scheme. The lead can manage their own services, not the platform.
create table safeguarding.live_organisations (
  org_id uuid primary key references public.organisations(id) on delete restrict,
  lead_id uuid not null unique references auth.users(id) on delete restrict,
  lead_name text not null check(length(btrim(lead_name)) between 1 and 140),
  issued_by uuid not null references auth.users(id) on delete restrict,
  granted_at timestamptz not null default now(),
  enabled boolean not null default true,
  check(issued_by<>lead_id)
);
alter table safeguarding.live_organisations enable row level security;
revoke all on safeguarding.live_organisations from public,anon,authenticated,service_role;

-- Retain the same authenticated entry point and all server-side authorisation.
create or replace function public.bil_safeguarding(p jsonb) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare
  j jsonb:=auth.jwt(); uid uuid:=auth.uid(); org uuid; sid uuid;
  who safeguarding.staff; svc safeguarding.services; r safeguarding.records; prev safeguarding.events;
  op text:=p->>'op'; d jsonb:=p->'data'; t text:=p->>'type'; request_id uuid;
  context_stamp text; stamp text;
  tier text; managed boolean; provision safeguarding.live_organisations;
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
  select organisation_id,subscription_tier into org,tier from public.profiles
    where id=uid and account_status='active' and subscription_tier in ('demo','pilot','professional','enterprise','admin')
    and (access_expires_at is null or access_expires_at>now()) for share;
  if org is null then raise exception using errcode='PT403',message='Access unavailable.';end if;
  -- A client grant is independent of training subscriptions. It applies only
  -- to this organisation and never replaces the active per-service staff check.
  select * into provision from safeguarding.live_organisations where org_id=org for share;
  managed:=found;
  if (not managed and tier='demo') or (managed and
      (not provision.enabled or uid=provision.issued_by or not exists
       (select 1 from auth.users where id=uid and email_confirmed_at is not null))) then
    raise exception using errcode='PT403',message='Access unavailable.';
  end if;
  permitted:=string_to_array(case op when 'list' then 'op service page filter q' when 'audit' then 'op service page id snapshot'
    when 'watch' then 'op service id'
    when 'read' then 'op service id before' when 'create' then 'op service key data'
    when 'change' then 'op service key id version type data' end,' ');
  if permitted is null or p-permitted<>'{}'::jsonb or octet_length(p::text)>120000 then
    raise exception using errcode='PT400',message='Invalid request.';
  end if;
  sid:=(p->>'service')::uuid;
  if sid is null then
    select jsonb_agg(jsonb_build_object('id',v.id,'name',v.name,'nation',v.nation,'purpose',v.purpose) order by v.name,v.id)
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
  -- A poll must pass the same current session, service, profile, assignment
  -- and two-step checks as a read. It never returns a list, names or notes.
  if op<>'audit' then
    select coalesce(jsonb_agg(jsonb_build_object('id',s.user_id,'name',s.name,'role',s.role) order by s.name,s.user_id),'[]')
      into people from safeguarding.staff s join public.profiles b on b.id=s.user_id and b.organisation_id=s.org_id
      join auth.users au on au.id=s.user_id
      where au.deleted_at is null and (au.banned_until is null or au.banned_until<=now())
       and s.service_id=sid and s.active and (who.role<>'practitioner' or s.user_id=uid)
       and b.account_status='active' and (b.access_expires_at is null or b.access_expires_at>now())
       and (b.subscription_tier in ('pilot','professional','enterprise','admin') or (managed and b.subscription_tier='demo'))
       and (not managed or (s.user_id<>provision.issued_by and au.email_confirmed_at is not null
        and exists(select 1 from auth.mfa_factors f where f.user_id=au.id and f.status='verified' and f.factor_type='totp')));
    details:=jsonb_build_object('id',uid,'name',who.name,'role',who.role,'organisation',
      (select name from public.organisations where id=org),'serviceId',sid,'serviceName',svc.name,
      'purpose',svc.purpose,'scope',svc.scope,'nation',svc.nation,'route',svc.route);
    context_stamp:=safeguarding.change_stamp(jsonb_build_array(details,people));
  end if;

  if op='watch' and p?'id' then
    rec_id:=(p->>'id')::uuid;
    if rec_id is null then raise exception using errcode='PT400',message='Record required.';end if;
    select c.version into ver from safeguarding.records c
      where c.id=rec_id and c.service_id=sid and (who.role<>'practitioner' or c.owner=uid)
        and (svc.scope='both' or svc.scope=c.kind);
    if not found then raise exception using errcode='PT404',message='Record unavailable.';end if;
    return jsonb_build_object('stamp',safeguarding.change_stamp(jsonb_build_array(context_stamp,rec_id,ver)));
  end if;

  -- Compute BEFORE selecting a list page. Concurrent commits can at most
  -- cause one extra refresh. Hash only visible IDs and revision numbers.
  -- The aggregate uses constant space across all pages and filters. Include
  -- transitions into the due and overdue windows even without a new edit.
  if op in ('list','watch') then
    select safeguarding.change_stamp(jsonb_build_array(context_stamp,
      count(*),sum(c.version),bit_xor(hash_record_extended(row(c.id,c.version),0)),
      count(*) filter (where c.review<=now()+interval '24 hours'),
      count(*) filter (where c.review<=now())))
    into stamp from safeguarding.records c
    where c.service_id=sid and (who.role<>'practitioner' or c.owner=uid)
       and (svc.scope='both' or svc.scope=c.kind);
    if op='watch' then return jsonb_build_object('stamp',stamp);end if;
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
    insert into safeguarding.audit(service_id,actor,author,action) values(sid,uid,who.name,'list');
    insert into safeguarding.audit(service_id,record_id,actor,author,action,version)
      select sid,(a->>'id')::uuid,uid,who.name,'summary',(a->>'version')::integer from jsonb_array_elements(items) a;
    return jsonb_build_object('stamp',stamp,'identity',details,'staff',people,'cases',items,'total',total);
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
    insert into safeguarding.records(service_id,subject,kind,priority,owner,review,ref)
    values(sid,btrim(d->>'subject'),d->>'kind',d->>'priority',uid,(d->>'review')::timestamptz,
      (case svc.purpose when 'casework' then 'CASE-' else 'SG-' end)
      ||upper(substr(replace(gen_random_uuid()::text,'-',''),1,14)))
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
          and (b.subscription_tier in ('pilot','professional','enterprise','admin') or (managed and b.subscription_tier='demo'))
          and (not managed or (s.user_id<>provision.issued_by and u.email_confirmed_at is not null
            and exists(select 1 from auth.mfa_factors f where f.user_id=u.id and f.status='verified' and f.factor_type='totp')))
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
  -- r is the locked revision actually returned, including successful retries.
  stamp:=safeguarding.change_stamp(jsonb_build_array(context_stamp,r.id,r.version));
  return jsonb_build_object('stamp',stamp,'record',safeguarding.summary(r)||jsonb_build_object(
    'events',items,'before',case when first_version>1 then first_version end));
exception when data_exception or check_violation then
  raise exception using errcode='PT400',message='Check the request fields.';
end $$;
revoke all on function public.bil_safeguarding(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.bil_safeguarding(jsonb) to authenticated;
