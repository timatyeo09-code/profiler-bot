-- Separate from operational cases, organisation roles and owner reporting.
begin;
create table public.bil_command_settings (
  singleton boolean primary key default true check (singleton),
  classroom_digest text not null check (classroom_digest ~ '^[a-f0-9]{64}$')
);
create table public.bil_command_members (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  active boolean not null default true,
  activated_at timestamptz not null default now(),
  review_day date,
  runs uuid[] not null default '{}' check (cardinality(runs) <= 10)
);
create table public.bil_command_cases (
  user_id uuid not null references public.bil_command_members(user_id) on delete cascade,
  id uuid not null,
  updated bigint not null check (updated > 0),
  summary jsonb not null,
  body jsonb not null,
  primary key (user_id, id),
  check (body->>'id'=id::text and summary->>'id'=id::text and
    body->>'updated'=updated::text and summary->>'updated'=updated::text)
);
create index bil_command_recent on public.bil_command_cases (user_id, updated desc);
alter table public.bil_command_settings enable row level security;
alter table public.bil_command_members enable row level security;
alter table public.bil_command_cases enable row level security;
revoke all on public.bil_command_settings, public.bil_command_members, public.bil_command_cases from public, anon, authenticated, service_role;
grant select on public.bil_command_settings to service_role;
grant select, insert, update on public.bil_command_members to service_role;
grant select, insert, update, delete on public.bil_command_cases to service_role;
grant select on public.bil_command_members, public.bil_command_cases to authenticated;
create policy "Read own practice access" on public.bil_command_members
 for select to authenticated using (user_id = (select auth.uid()));
create policy "Read own practice cases while active" on public.bil_command_cases
 for select to authenticated using (user_id = (select auth.uid()) and exists (
    select 1 from public.bil_command_members m join public.profiles p on p.id=m.user_id
    where m.user_id = (select auth.uid()) and m.active and p.account_status='active'
    and (p.access_expires_at is null or p.access_expires_at > now())
 ));
-- The browser cannot write grants, spoof AI history or change account quotas.
-- A single row update serialises simultaneous requests, including duplicate run IDs.
create function public.bil_command_claim(p_user uuid, p_run uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare today_utc date := (now() at time zone 'utc')::date;
begin
  update public.bil_command_members
    set review_day = today_utc,
        runs = case when review_day = today_utc then array_append(runs,p_run) else array[p_run] end
    where user_id=p_user and active and p_run is not null and
      (review_day is distinct from today_utc or
        (cardinality(runs)<10 and not(p_run=any(runs))));
  return found;
end;
$$;
revoke execute on function public.bil_command_claim(uuid,uuid) from public,anon,authenticated;
grant execute on function public.bil_command_claim(uuid,uuid) to service_role;
commit;
