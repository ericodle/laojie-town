-- One admin per town, named in town.config.ts and applied by `npm run deploy`.
-- Hosts are helpers the admin appoints: they build places, but can't change roles.

alter table public.profiles add column is_admin boolean not null default false;
alter table public.profiles add constraint admin_is_host check (not is_admin or (is_host and not is_banned));
create unique index one_admin on public.profiles (is_admin) where is_admin;

-- Readable by nobody but the functions below: no grants and no policies.
create table public.town (
  only_row boolean primary key default true check (only_row),
  admin_email text not null
);
alter table public.town enable row level security;
revoke all on public.town from public, anon, authenticated;

-- Gives the role to the configured address once its owner has confirmed it.
-- Does nothing while there is an admin, so the role can't be taken from someone.
create function public.claim_admin() returns void
language sql security definer set search_path = '' as $$
  update public.profiles p set is_admin = true, is_host = true, is_banned = false
  from auth.users u, public.town t
  where u.id = p.id and lower(u.email) = lower(t.admin_email) and u.email_confirmed_at is not null
    and not exists (select 1 from public.profiles where is_admin)
$$;

create or replace function public.on_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, name) values (
    new.id,
    coalesce(nullif(btrim(left(btrim(new.raw_user_meta_data ->> 'name'), 20)), ''), 'Traveler ' || (1000 + floor(random() * 9000))::int)
  );
  perform public.claim_admin();
  return new;
end $$;

create function public.on_confirmed() returns trigger
language plpgsql security definer set search_path = '' as
$$ begin perform public.claim_admin(); return new; end $$;
create trigger on_confirmed after update of email, email_confirmed_at on auth.users for each row execute function public.on_confirmed();

-- Run by the deploy script with the project owner's own database access.
create function public.set_admin(email text) returns text
language plpgsql security definer set search_path = '' as $$
declare who text;
begin
  insert into public.town (admin_email) values (btrim(set_admin.email))
    on conflict (only_row) do update set admin_email = excluded.admin_email;
  -- A former admin becomes an ordinary player, so handing over is complete.
  update public.profiles p set is_admin = false, is_host = false from auth.users u
    where u.id = p.id and p.is_admin and lower(u.email) is distinct from lower(btrim(set_admin.email));
  perform public.claim_admin();
  select name into who from public.profiles where is_admin;
  return coalesce('The admin is ' || who || '.', 'No confirmed account uses the admin email yet. Whoever signs up with it becomes the admin.');
end $$;

drop function public.make_host(text);

create or replace function public.moderate(person uuid, host boolean, banned boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  boss boolean := exists (select 1 from public.profiles where id = auth.uid() and is_admin);
  target public.profiles;
begin
  if not public.is_host() then raise exception 'Hosts only'; end if;
  if person = auth.uid() then raise exception 'You cannot change your own role'; end if;
  select * into target from public.profiles where id = person for update;
  if target.is_admin then raise exception 'The admin is set in the town''s configuration'; end if;
  if not boss and (target.is_host or moderate.host) then raise exception 'Only the admin can manage hosts'; end if;
  update public.profiles set is_host = moderate.host and not moderate.banned, is_banned = moderate.banned where id = person;
end $$;

revoke execute on function public.claim_admin(), public.on_signup(), public.on_confirmed(), public.set_admin(text) from public, anon, authenticated;
