-- Only the Suite backend can submit or decide requests. Every decision is
-- bound to an immutable request ID, never to free-form email input.
create table public.bil_command_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  email text not null check(char_length(email) between 3 and 254),
  name text not null default '' check(char_length(name)<=120),
  status text not null default 'pending' check(status in ('pending','active','declined','revoked')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references public.profiles(id) on delete set null,
  check((status='pending')=(decided_at is null))
);
create index bil_command_queue on public.bil_command_requests(status,created_at desc);
create index bil_command_decisions on public.bil_command_requests(decided_by);
alter table public.bil_command_requests enable row level security;
revoke all on public.bil_command_requests from public,anon,authenticated,service_role;
grant select,insert,update on public.bil_command_requests to service_role;
create policy "Application server manages the request queue" on public.bil_command_requests
 for all to service_role using(true) with check(true);

-- Retain prior grants and case ownership. Do not turn an outstanding invitation
-- into membership. Old servers may no longer issue, redeem or revoke codes.
insert into public.bil_command_requests(user_id,email,name,status,created_at,decided_at,decided_by)
select i.redeemed_by,i.email,'',case when m.active then 'active' else 'revoked' end,
 i.created_at,coalesce(i.revoked_at,i.redeemed_at),i.issued_by
from public.bil_command_invites i join public.bil_command_members m on i.redeemed_by=m.user_id
where i.redeemed_at is not null order by i.redeemed_at desc on conflict(user_id) do nothing;
revoke execute on function public.bil_command_issue(uuid,text,text,text),
 public.bil_command_activate(uuid,text,text),public.bil_command_revoke(uuid,uuid) from service_role;
revoke all on public.bil_command_invites from service_role;

create function public.bil_command_request(p_user uuid,p_email text,p_name text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
  if exists(select from public.bil_command_members where user_id=p_user and active) then return true; end if;
  insert into public.bil_command_requests as q (user_id,email,name)
    values (p_user,p_email,p_name)
    on conflict(user_id) do update set id=excluded.id, email=excluded.email, name=excluded.name,
      created_at=excluded.created_at,status='pending',decided_at=null,decided_by=null
    where q.status in ('declined','revoked');
  return true;
end;
$$;

create function public.bil_command_decide(p_owner uuid,p_id uuid,p_op text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare target uuid;
begin
  update public.bil_command_requests set
    status=case p_op when 'approve' then 'active' when 'decline' then 'declined' when 'revoke' then 'revoked' end,
    decided_at=now(),decided_by=p_owner
  where id=p_id and user_id<>p_owner and
    ((status='pending' and p_op in ('approve','decline')) or (status='active' and p_op='revoke'))
  returning user_id into target;
  if not found then return false; end if;
  if p_op='approve' then
    insert into public.bil_command_members(user_id) values(target)
      on conflict(user_id) do update set active=true,activated_at=now();
  elsif p_op='revoke' then
    update public.bil_command_members set active=false where user_id=target;
  end if;
  return true;
end;
$$;
revoke execute on function public.bil_command_request(uuid,text,text), public.bil_command_decide(uuid,uuid,text)
  from public,anon,authenticated;
grant execute on function public.bil_command_request(uuid,text,text), public.bil_command_decide(uuid,uuid,text)
  to service_role;
