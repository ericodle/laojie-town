-- Private streets: only people the host has chosen can visit, or even see that the
-- street is there. Its buildings go with it. The home street is always open.

alter table public.places add column is_private boolean not null default false;
alter table public.places add constraint private_is_street check (not (is_private and street is not null));
alter table public.places add constraint home_not_private check (not (is_private and is_home));

create table public.street_guests (
  street uuid not null references public.places (id) on delete cascade,
  person uuid not null references public.profiles (id) on delete cascade,
  primary key (street, person)
);
create index street_guests_person on public.street_guests (person);

-- The same choice for someone who has been invited but hasn't signed up yet.
create table public.street_invites (
  street uuid not null references public.places (id) on delete cascade,
  email text not null references public.invites (email) on delete cascade,
  primary key (street, email)
);
create index street_invites_email on public.street_invites (email);

alter table public.street_guests enable row level security;
alter table public.street_invites enable row level security;
revoke all on public.street_guests, public.street_invites from public, anon, authenticated;
grant select, insert, delete on public.street_guests, public.street_invites to authenticated;
create policy "host manages guests" on public.street_guests for all to authenticated
  using ((select public.is_host())) with check ((select public.is_host()));
create policy "host manages invited guests" on public.street_invites for all to authenticated
  using ((select public.is_host())) with check ((select public.is_host()));

-- Whether the street that a place is, or stands on, is open to the person asking.
create function public.may_visit(place uuid, street uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.places s
    where s.id = coalesce(may_visit.street, may_visit.place) and s.is_published
      and (not s.is_private or exists (select 1 from public.street_guests g where g.street = s.id and g.person = (select auth.uid())))
  )
$$;
revoke execute on function public.may_visit(uuid, uuid) from public, anon;
grant execute on function public.may_visit(uuid, uuid) to authenticated;

alter policy "read published places" on public.places
  using ((is_published and (select public.is_member()) and public.may_visit(id, street)) or (select public.is_host()));
drop function public.street_open(uuid);

-- As before, and whatever the host chose for the invitation now belongs to the person.
create or replace function public.on_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, name, is_host) values (
    new.id,
    coalesce(nullif(btrim(left(btrim(new.raw_user_meta_data ->> 'name'), 20)), ''), 'Traveler ' || (1000 + floor(random() * 9000))::int),
    not exists (select 1 from public.profiles where is_host) and exists (select 1 from public.town t where lower(t.host_email) = lower(new.email))
  );
  insert into public.street_guests (street, person) select i.street, new.id from public.street_invites i where i.email = lower(new.email);
  delete from public.street_invites i where i.email = lower(new.email);
  return new;
end $$;
