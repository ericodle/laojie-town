-- One host per town, named in the town's settings, and nobody else gets in without an invitation.

drop trigger on_confirmed on auth.users;
drop function public.on_confirmed(), public.claim_admin(), public.set_admin(text), public.moderate(uuid, boolean, boolean);

alter table public.profiles drop constraint admin_is_host;
update public.profiles set is_host = is_admin where is_host <> is_admin;
alter table public.profiles drop column is_admin;
alter table public.profiles add constraint host_not_banned check (not (is_host and is_banned));
create unique index one_host on public.profiles (is_host) where is_host;
alter table public.town rename column admin_email to host_email;

create or replace function public.enter_place(place uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'name', p.name, 'host', p.is_host, 'look', p.look)
  from public.profiles p
  where p.id = (select auth.uid()) and not p.is_banned
    and exists (select 1 from public.places where id = enter_place.place)
$$;

-- Only a hash of each code is kept, so reading this table lets nobody in.
create table public.invites (
  email text primary key check (email = lower(btrim(email)) and char_length(email) <= 254 and email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  code_hash bytea not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  accepted_at timestamptz
);
alter table public.invites enable row level security;
revoke all on public.invites from public, anon, authenticated;
grant select (email, created_at, expires_at, accepted_at), delete on public.invites to authenticated;
create policy "host reads invites" on public.invites for select to authenticated using ((select public.is_host()));
create policy "host cancels invites" on public.invites for delete to authenticated using ((select public.is_host()) and accepted_at is null);

-- Codes are read aloud and typed on phones: case, dashes, and spaces don't matter, and 0/O and 1/I never appear.
create function public.hash_code(code text) returns bytea
language sql immutable set search_path = '' as
$$ select sha256(convert_to(upper(regexp_replace(coalesce(code, ''), '[^A-Za-z0-9]', '', 'g')), 'UTF8')) $$;

create function public.issue_invite(email text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  noise bytea := sha256(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()));
  code text;
begin
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', get_byte(noise, i) % 32 + 1, 1), '' order by i) into code from generate_series(0, 9) i;
  insert into public.invites (email, code_hash) values (lower(btrim(issue_invite.email)), public.hash_code(code))
    on conflict on constraint invites_pkey do update set code_hash = excluded.code_hash, created_at = now(), expires_at = now() + interval '14 days', accepted_at = null;
  return left(code, 5) || '-' || right(code, 5);
end $$;

create function public.invite(email text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_host() then raise exception 'Only the host can invite people'; end if;
  if exists (select 1 from auth.users u where lower(u.email) = lower(btrim(invite.email))) then raise exception 'That person already has an account here'; end if;
  if (select count(*) from public.invites where accepted_at is null) >= 200 then raise exception 'Too many open invitations. Cancel some first.'; end if;
  return public.issue_invite(invite.email);
end $$;

-- Every way of creating an account ends in this insert, so this is the only door.
create function public.check_invite() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.invites i set accepted_at = now()
    where i.email = lower(new.email) and i.accepted_at is null and i.expires_at > now()
      and i.code_hash = public.hash_code(new.raw_user_meta_data ->> 'invite');
  if not found then raise exception 'An invitation is required'; end if;
  new.raw_user_meta_data := new.raw_user_meta_data - 'invite';
  return new;
end $$;
create trigger check_invite before insert on auth.users for each row execute function public.check_invite();

create or replace function public.on_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, name, is_host) values (
    new.id,
    coalesce(nullif(btrim(left(btrim(new.raw_user_meta_data ->> 'name'), 20)), ''), 'Traveler ' || (1000 + floor(random() * 9000))::int),
    not exists (select 1 from public.profiles where is_host) and exists (select 1 from public.town t where lower(t.host_email) = lower(new.email))
  );
  return new;
end $$;

-- An invitation is for one address, and so is the host role; neither can be moved to another.
create function public.keep_email() returns trigger
language plpgsql set search_path = '' as
$$ begin raise exception 'Email addresses cannot be changed here'; end $$;
create trigger keep_email before update of email on auth.users for each row
  when (old.email is distinct from new.email) execute function public.keep_email();

-- Run by the deploy script with the project owner's own database access.
create function public.set_host(email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  address text := lower(btrim(set_host.email));
  who text;
begin
  insert into public.town (host_email) values (address) on conflict (only_row) do update set host_email = excluded.host_email;
  update public.profiles p set is_host = false from auth.users u where u.id = p.id and p.is_host and lower(u.email) is distinct from address;
  update public.profiles p set is_host = true, is_banned = false from auth.users u where u.id = p.id and lower(u.email) = address returning p.name into who;
  if who is not null then return jsonb_build_object('host', who); end if;
  return jsonb_build_object('code', public.issue_invite(address));
end $$;

create function public.ban(person uuid, banned boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_host() then raise exception 'Only the host can do that'; end if;
  if person = auth.uid() then raise exception 'You cannot ban yourself'; end if;
  update public.profiles set is_banned = ban.banned where id = person;
end $$;

revoke execute on function public.hash_code(text), public.issue_invite(text), public.invite(text), public.check_invite(), public.on_signup(), public.keep_email(), public.set_host(text), public.ban(uuid, boolean) from public, anon, authenticated;
grant execute on function public.invite(text), public.ban(uuid, boolean) to authenticated;
