-- NaviSpace PSG (PSG Hospitals A-Block) — database schema.
-- Run on a fresh Supabase project, then supabase/hospital_seed.sql, then add the admin email:
--   insert into public.admins(email) values ('you@example.com');
-- Everyone can read; only signed-in users whose email is in public.admins can write.

create table public.admins (email text primary key);
alter table public.admins enable row level security;

create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = '' as $f$
  select exists (select 1 from public.admins a where lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$f$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

create or replace function public.touch_updated_at() returns trigger language plpgsql set search_path = '' as $f$
  begin new.updated_at = now(); return new; end;
$f$;

create table public.nav_settings (
  id int primary key default 1 check (id = 1),
  hospital_name text not null,
  hospital_name_ta text not null default '',
  updated_at timestamptz not null default now()
);
create table public.nav_floors (id text primary key, level int not null unique, name_en text not null, name_ta text not null);

-- A block on the map (room, counter, waiting hall, stairs, lift …). Rectangle: x/z = top-left corner, w/d = size (1 unit = 2.5 m).
create table public.nav_rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  floor_id text not null references public.nav_floors(id) on delete cascade,
  name_en text not null check (length(trim(name_en)) > 0),
  name_ta text not null default '',
  category text not null check (category in ('opd','diagnostics','emergency','services','inpatient','amenities','pharmacy','restroom','lift','stairs','garden','service')),
  x double precision not null, z double precision not null,
  w double precision not null check (w >= 0.6), d double precision not null check (d >= 0.6),
  door_side text not null default 'S' check (door_side in ('N','S','E','W')),
  door_pos double precision not null default 0.5 check (door_pos between 0 and 1),
  door_width double precision not null default 1.4 check (door_width between 0.6 and 6),
  link_group text, keywords text not null default '', searchable boolean not null default true,
  room_no text,
  updated_at timestamptz not null default now()
);
create index nav_rooms_floor_idx on public.nav_rooms(floor_id);

-- Corridors: routes follow their centre lines.
create table public.nav_walkways (
  id uuid primary key default gen_random_uuid(),
  floor_id text not null references public.nav_floors(id) on delete cascade,
  name text not null default 'Corridor',
  x double precision not null, z double precision not null,
  w double precision not null check (w >= 0.6), d double precision not null check (d >= 0.6),
  updated_at timestamptz not null default now()
);
create index nav_walkways_floor_idx on public.nav_walkways(floor_id);

create table public.nav_start_points (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  floor_id text not null references public.nav_floors(id) on delete cascade,
  kind text not null default 'kiosk' check (kind in ('entrance','kiosk')),
  name_en text not null check (length(trim(name_en)) > 0),
  name_ta text not null default '',
  x double precision not null, z double precision not null
);

-- Floor plates (where the building slab is drawn) and outdoor features round it (porticos, ramp, drive, lawns, courtyard, ducts). Not routed.
create table public.nav_outdoor (
  id uuid primary key default gen_random_uuid(),
  floor_id text not null references public.nav_floors(id) on delete cascade,
  kind text not null check (kind in ('plate','portico','driveway','ramp','lawn','courtyard','shaft','parking','path')),
  name text not null default '',
  x double precision not null, z double precision not null,
  w double precision not null check (w > 0), d double precision not null check (d > 0),
  updated_at timestamptz not null default now()
);

-- Events announced by the admin (medical camps, blood donation drives …), pinned to a block.
create table public.nav_events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) > 0),
  kind text not null default 'camp' check (kind in ('camp','blood_donation','vaccination','awareness','screening','other')),
  room_code text references public.nav_rooms(code) on update cascade on delete set null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  description text not null default '',
  active boolean not null default true,
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index nav_events_time_idx on public.nav_events(ends_at);
create index nav_events_room_idx on public.nav_events(room_code);
create index nav_outdoor_floor_idx on public.nav_outdoor(floor_id);
create index nav_start_points_floor_idx on public.nav_start_points(floor_id);

create trigger nav_rooms_touch before update on public.nav_rooms for each row execute function public.touch_updated_at();
create trigger nav_walkways_touch before update on public.nav_walkways for each row execute function public.touch_updated_at();
create trigger nav_settings_touch before update on public.nav_settings for each row execute function public.touch_updated_at();
create trigger nav_outdoor_touch before update on public.nav_outdoor for each row execute function public.touch_updated_at();
create trigger nav_events_touch before update on public.nav_events for each row execute function public.touch_updated_at();

do $$
declare t text;
begin
  foreach t in array array['nav_settings','nav_floors','nav_rooms','nav_walkways','nav_start_points','nav_outdoor','nav_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "public read" on public.%I for select to anon, authenticated using (true)', t);
    execute format('create policy "admin insert" on public.%I for insert to authenticated with check ((select public.is_admin()))', t);
    execute format('create policy "admin update" on public.%I for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()))', t);
    execute format('create policy "admin delete" on public.%I for delete to authenticated using ((select public.is_admin()))', t);
  end loop;
end $$;
