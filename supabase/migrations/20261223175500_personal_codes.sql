-- Retire the unused shared-code configuration before launch. Only individual,
-- email-bound invitations can enable a member's profiling workspace.
drop table public.bil_command_settings;
create table public.bil_command_invites (
  id uuid primary key default gen_random_uuid(),
  email_digest text not null unique check (length(email_digest)=64),
  email text not null,
  code_digest text unique check (length(code_digest)=64),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  issued_by uuid not null references public.profiles(id) on delete cascade,
  redeemed_by uuid references public.profiles(id) on delete set null,
  redeemed_at timestamptz,
  revoked_at timestamptz
);
create index bil_command_issuer on public.bil_command_invites(issued_by,created_at desc);
create unique index bil_command_single_grant on public.bil_command_invites(redeemed_by)
 where redeemed_by is not null and revoked_at is null;
alter table public.bil_command_invites enable row level security;
revoke all on public.bil_command_invites from public,anon,authenticated,service_role;
grant select,insert,update on public.bil_command_invites to service_role;
create policy "Server invitation management only" on public.bil_command_invites to service_role using (true) with check (true);

create function public.bil_command_issue(p_owner uuid,p_email_digest text,p_email text,p_code_digest text)
returns timestamptz language plpgsql security invoker set search_path='' as $$
declare expiry timestamptz;
begin
  insert into public.bil_command_invites as i(issued_by,email_digest,email,code_digest)
  values (p_owner,p_email_digest,p_email,p_code_digest)
  on conflict (email_digest) do update set id=excluded.id, issued_by=excluded.issued_by,
    code_digest=excluded.code_digest, created_at=excluded.created_at,expires_at=excluded.expires_at,
    redeemed_by=null,redeemed_at=null,revoked_at=null
  where i.redeemed_by is null or i.revoked_at is not null
  returning expires_at into expiry;
  return expiry;
end;
$$;
create function public.bil_command_activate(p_user uuid,p_email_digest text,p_code_digest text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
  update public.bil_command_invites set redeemed_by=p_user, redeemed_at=now(),code_digest=null
  where email_digest=p_email_digest and code_digest=p_code_digest and expires_at>now()
    and revoked_at is null and redeemed_at is null;
  if not found then return false; end if;
  insert into public.bil_command_members(user_id) values(p_user)
    on conflict (user_id) do update set active=true,activated_at=now();
  return true;
exception when unique_violation then return false;
end;
$$;
create function public.bil_command_revoke(p_owner uuid,p_id uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare target uuid;
begin
  update public.bil_command_invites set revoked_at=now(),code_digest=null
  where id=p_id and issued_by=p_owner and revoked_at is null returning redeemed_by into target;
  if not found then return false; end if;
  if target is not null then
    update public.bil_command_members set active=false where user_id=target;
  end if;
  return true;
end;
$$;
revoke execute on function public.bil_command_issue(uuid,text,text,text),
 public.bil_command_activate(uuid,text,text),public.bil_command_revoke(uuid,uuid) from public,anon,authenticated;
grant execute on function public.bil_command_issue(uuid,text,text,text),
 public.bil_command_activate(uuid,text,text),public.bil_command_revoke(uuid,uuid) to service_role;
