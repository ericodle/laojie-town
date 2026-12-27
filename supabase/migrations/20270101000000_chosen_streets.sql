-- The host can keep someone to chosen streets only. For them every street, the home
-- street included, works like a private one: without a place on its guest list, it isn't there.

alter table public.profiles add column is_limited boolean not null default false;
-- The same choice for someone who has been invited but hasn't signed up yet.
alter table public.invites add column is_limited boolean not null default false;
grant select (is_limited) on public.invites to authenticated;

create or replace function public.may_visit(place uuid, street uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.places s
    where s.id = coalesce(may_visit.street, may_visit.place) and s.is_published
      and (exists (select 1 from public.street_guests g where g.street = s.id and g.person = (select auth.uid()))
        or (not s.is_private and not exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_limited)))
  )
$$;

-- Give a resident's id, or the address of an open invitation.
create function public.limit_streets(person uuid, email text, limited boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_host() then raise exception 'Only the host can do that'; end if;
  update public.profiles p set is_limited = limit_streets.limited where p.id = limit_streets.person and not p.is_host;
  update public.invites i set is_limited = limit_streets.limited where i.email = lower(btrim(limit_streets.email)) and i.accepted_at is null;
  if not limit_streets.limited then
    -- Open streets need no guest list. Left there, these would quietly count again if the street became private.
    delete from public.street_guests g using public.places s where s.id = g.street and not s.is_private and g.person = limit_streets.person;
    delete from public.street_invites g using public.places s where s.id = g.street and not s.is_private and g.email = lower(btrim(limit_streets.email));
  end if;
end $$;
revoke execute on function public.limit_streets(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.limit_streets(uuid, text, boolean) to authenticated;

-- As before, and the invitation's limit comes along too.
create or replace function public.on_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, name, is_host, is_limited) values (
    new.id,
    coalesce(nullif(btrim(left(btrim(new.raw_user_meta_data ->> 'name'), 20)), ''), 'Traveler ' || (1000 + floor(random() * 9000))::int),
    not exists (select 1 from public.profiles where is_host) and exists (select 1 from public.town t where lower(t.host_email) = lower(new.email)),
    coalesce((select i.is_limited from public.invites i where i.email = lower(new.email)), false)
  );
  update public.invites i set is_limited = false where i.email = lower(new.email);
  insert into public.street_guests (street, person) select i.street, new.id from public.street_invites i where i.email = lower(new.email);
  delete from public.street_invites i where i.email = lower(new.email);
  return new;
end $$;
