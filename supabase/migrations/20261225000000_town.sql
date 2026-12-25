-- Laojie Town schema. Every table has row-level security; the browser talks to
-- these tables directly, so the policies below are the only gatekeepers.

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 20),
  look jsonb not null default '{}' check (jsonb_typeof(look) = 'object' and octet_length(look::text) < 4096),
  is_host boolean not null default false,
  is_banned boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.places (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  description text not null default '' check (char_length(description) <= 200),
  data jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) < 262144),
  is_published boolean not null default false,
  is_home boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index one_home on public.places (is_home) where is_home;

create table public.gestures (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  data jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) < 8192),
  is_shared boolean not null default false,
  updated_at timestamptz not null default now()
);
create index gestures_owner on public.gestures (owner);
create index gestures_shared on public.gestures (updated_at desc) where is_shared;

-- Helpers. Security definer lets policies read profiles without recursing into its own policy.
create function public.is_host() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.profiles where id = (select auth.uid()) and is_host and not is_banned) $$;

create function public.is_member() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.profiles where id = (select auth.uid()) and not is_banned) $$;

create function public.on_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, name) values (
    new.id,
    coalesce(nullif(btrim(left(btrim(new.raw_user_meta_data ->> 'name'), 20)), ''), 'Traveler ' || (1000 + floor(random() * 9000))::int)
  );
  return new;
end $$;
create trigger on_signup after insert on auth.users for each row execute function public.on_signup();

create function public.touch() returns trigger
language plpgsql set search_path = '' as
$$ begin new.updated_at = now(); return new; end $$;
create trigger touch before update on public.places for each row execute function public.touch();
create trigger touch before update on public.gestures for each row execute function public.touch();

create function public.limit_gestures() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.gestures where owner = new.owner) >= 60 then
    raise exception 'You can keep up to 60 gestures';
  end if;
  return new;
end $$;
create trigger limit_gestures before insert on public.gestures for each row execute function public.limit_gestures();

alter table public.profiles enable row level security;
alter table public.places enable row level security;
alter table public.gestures enable row level security;

create policy "read own profile, hosts read all" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_host()));
create policy "edit own profile" on public.profiles for update to authenticated
  using (id = (select auth.uid()) and not is_banned) with check (id = (select auth.uid()));

create policy "read published places" on public.places for select to authenticated
  using ((is_published and (select public.is_member())) or (select public.is_host()));
create policy "hosts add places" on public.places for insert to authenticated with check ((select public.is_host()));
create policy "hosts edit places" on public.places for update to authenticated
  using ((select public.is_host())) with check ((select public.is_host()));
create policy "hosts delete places" on public.places for delete to authenticated using ((select public.is_host()));

create policy "read own and shared gestures" on public.gestures for select to authenticated
  using (owner = (select auth.uid()) or (is_shared and (select public.is_member())));
create policy "add own gestures" on public.gestures for insert to authenticated
  with check (owner = (select auth.uid()) and (select public.is_member()));
create policy "edit own gestures" on public.gestures for update to authenticated
  using (owner = (select auth.uid()) and (select public.is_member())) with check (owner = (select auth.uid()));
create policy "delete own gestures, hosts delete shared" on public.gestures for delete to authenticated
  using (owner = (select auth.uid()) or (is_shared and (select public.is_host())));

-- Column grants keep is_host and is_banned out of reach of a plain update.
revoke all on public.profiles, public.places, public.gestures from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (name, look) on public.profiles to authenticated;
grant select, insert, update, delete on public.places to authenticated;
grant select, delete on public.gestures to authenticated;
grant insert (data, is_shared), update (data, is_shared) on public.gestures to authenticated;

-- Called by the Worker with the player's own token when they walk into a place.
create function public.enter_place(place uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'name', p.name, 'host', p.is_host, 'look', p.look)
  from public.profiles p
  where p.id = (select auth.uid()) and not p.is_banned
    and exists (select 1 from public.places where id = enter_place.place)
$$;

create function public.set_home(place uuid) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if not public.is_host() then raise exception 'Hosts only'; end if;
  update public.places set is_home = false where is_home and id <> set_home.place;
  update public.places set is_home = true, is_published = true where id = set_home.place;
end $$;

create function public.moderate(person uuid, host boolean, banned boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_host() then raise exception 'Hosts only'; end if;
  if person = auth.uid() then raise exception 'You cannot change your own role'; end if;
  update public.profiles set is_host = moderate.host and not moderate.banned, is_banned = moderate.banned where id = person;
end $$;

-- Run once from the Supabase SQL editor to appoint the first host:
--   select make_host('you@example.com');
create function public.make_host(email text) returns text
language plpgsql security definer set search_path = '' as $$
declare who text;
begin
  update public.profiles p set is_host = true, is_banned = false from auth.users u
    where u.id = p.id and lower(u.email) = lower(make_host.email) returning p.name into who;
  if who is null then raise exception 'No account with that email. Sign up in the app first.'; end if;
  return who || ' is now a host';
end $$;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.is_host(), public.is_member(), public.enter_place(uuid), public.set_home(uuid), public.moderate(uuid, boolean, boolean) to authenticated;
