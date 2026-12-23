-- Only the server may look up the eligibility of a confirmed Suite identity.
-- The private seed list is maintained separately from application source.
alter table public.bil_command_requests add column source text not null default 'manual'
  check(source in ('manual','existing','paid'));
create table public.bil_command_eligibility (
  email_hash text primary key check(email_hash ~ '^[0-9a-f]{64}$'),
  source text not null check(source in ('existing','paid')),
  created_at timestamptz not null default now(),
  claimed_by uuid unique references public.profiles(id) on delete set null,
  claimed_at timestamptz,
  disabled_at timestamptz
);
alter table public.bil_command_eligibility enable row level security;
revoke all on public.bil_command_eligibility from public,anon,authenticated,service_role;
grant select,insert on public.bil_command_eligibility to service_role;
grant update(claimed_at,claimed_by,disabled_at) on public.bil_command_eligibility to service_role;
create policy "Backend only eligibility" on public.bil_command_eligibility for all to service_role
  using(true) with check(true);

create function public.bil_command_match(p_user uuid,p_email text,p_name text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare
  key_hash text := encode(sha256(convert_to('bil:ai-profiling:roster:1:'||lower(btrim(p_email)), 'UTF8')), 'hex');
  origin text;
begin
  select source into origin from public.bil_command_eligibility
    where email_hash=key_hash and disabled_at is null and claimed_at is null for update;
  if not found then return false; end if;
  if exists(select from public.bil_command_members where user_id=p_user)
    or exists(select from public.bil_command_eligibility where claimed_by=p_user) then return false; end if;
  insert into public.bil_command_requests as r(user_id,email,name,status,source,decided_at)
    values(p_user,lower(btrim(p_email)),p_name,'active',origin,now())
    on conflict(user_id) do update set email=excluded.email,name=excluded.name,
      status='active',source=excluded.source,decided_at=now(),id=excluded.id
      where r.status='pending' and r.email=excluded.email and r.source='manual';
  if not found then return false; end if;
  insert into public.bil_command_members(user_id) values(p_user);
  update public.bil_command_eligibility set claimed_at=now(),claimed_by=p_user where email_hash=key_hash;
  return true;
end;
$$;
revoke execute on function public.bil_command_match(uuid,text,text) from public,anon,authenticated;
grant execute on function public.bil_command_match(uuid,text,text) to service_role;
-- An owner decision always takes precedence over a roster match, including
-- when someone asks again with the same email after a refusal or revocation.
create function public.bil_command_block_match() returns trigger language plpgsql security invoker set search_path='' as $$
begin
  update public.bil_command_eligibility set disabled_at=now()
    where claimed_by=new.user_id
       or email_hash=encode(sha256(convert_to('bil:ai-profiling:roster:1:'||lower(btrim(new.email)), 'UTF8')), 'hex');
  return new;
end;
$$;
revoke execute on function public.bil_command_block_match() from public,anon,authenticated;
create trigger block_repeat_membership after update of status on public.bil_command_requests
  for each row when (new.status in ('revoked','declined')) execute function public.bil_command_block_match();
