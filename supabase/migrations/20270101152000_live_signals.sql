-- Advisory invalidation only. The client must still read through the normal
-- authenticated register. No publication of service, staff or case tables.
create policy bil_live_private_refresh on realtime.messages
  for select to authenticated
  using (
    extension='broadcast'
    and (select auth.jwt()->>'aal')='aal2'
    and (select realtime.topic())='bil-live:'||(select auth.uid())::text
    and topic=(select realtime.topic())
  );

create function safeguarding.signal_change() returns trigger
language plpgsql security definer set search_path='' as $$
declare recipient uuid; previous_owner uuid;
begin
  -- The original author owns the case until the first assignment. Include
  -- the former assignee only for the handover, so their stale view clears.
  if new.type='assign' then
    select case when e.type='create' then e.actor else (e.data->>'owner')::uuid end
      into previous_owner from safeguarding.events e
      where e.record_id=new.record_id and e.service_id=new.service_id
        and e.version<new.version and e.type in ('create','assign')
      order by e.version desc limit 1;
  end if;

  for recipient in
    select s.user_id from safeguarding.records r
    join safeguarding.services v on v.id=r.service_id
    join safeguarding.staff s on s.service_id=v.id and s.org_id=v.org_id
    join public.profiles b on b.id=s.user_id and b.organisation_id=v.org_id
    join auth.users u on u.id=s.user_id
    left join safeguarding.live_organisations a on a.org_id=v.org_id
    where r.id=new.record_id and r.service_id=new.service_id and r.version=new.version
      and v.enabled and v.approved_at<=now() and (v.scope='both' or v.scope=r.kind)
      and s.active and (s.role in ('lead','auditor') or s.user_id in (r.owner,previous_owner))
      and b.account_status='active' and (b.access_expires_at is null or b.access_expires_at>now())
      and (b.subscription_tier in ('pilot','professional','enterprise','admin')
        or (a.org_id is not null and b.subscription_tier='demo'))
      and (a.org_id is null or (a.enabled and s.user_id<>a.issued_by and u.email_confirmed_at is not null))
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
      and exists (
        select 1 from auth.sessions x join auth.mfa_factors m on m.id=x.factor_id and m.user_id=x.user_id
        where x.user_id=s.user_id and x.aal='aal2' and x.created_at>now()-interval '1 hour'
          and (x.not_after is null or x.not_after>now()) and m.status='verified' and m.factor_type='totp'
      )
  loop
    begin
      perform realtime.send('{}'::jsonb,'refresh','bil-live:'||recipient::text,true);
    exception when others then
      -- Keep notifying other eligible recipients. Their next poll is also
      -- independent of this best-effort hint. Never log the row or errors.
      null;
    end;
  end loop;
  return new;
exception when others then
  -- A signalling outage must not undo the record or its audit trail.
  return new;
end $$;
revoke all on function safeguarding.signal_change() from public,anon,authenticated,service_role;
create trigger live_refresh after insert on safeguarding.events
for each row execute function safeguarding.signal_change();
