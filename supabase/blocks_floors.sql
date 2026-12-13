-- Blocks (buildings), floors per block, entrance/exit kinds, entrance photos, ramps.
-- Ground floor 'G' is the whole site (every block's ground floor); a block's upper floors are '<block><level>' (e.g. B1).
create table if not exists public.nav_blocks (
  id text primary key check (id ~ '^[A-Za-z0-9]{1,6}$'),
  name_en text not null unique check (length(trim(name_en)) > 0),
  name_ta text not null default '',
  storeys int not null default 1 check (storeys between 1 and 40),
  x double precision not null, z double precision not null,
  w double precision not null check (w >= 2), d double precision not null check (d >= 2),
  sort int not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.nav_blocks enable row level security;
drop policy if exists "public read" on public.nav_blocks;
drop policy if exists "admin insert" on public.nav_blocks;
drop policy if exists "admin update" on public.nav_blocks;
drop policy if exists "admin delete" on public.nav_blocks;
create policy "public read" on public.nav_blocks for select to anon, authenticated using (true);
create policy "admin insert" on public.nav_blocks for insert to authenticated with check ((select public.is_admin()));
create policy "admin update" on public.nav_blocks for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admin delete" on public.nav_blocks for delete to authenticated using ((select public.is_admin()));
drop trigger if exists nav_blocks_touch on public.nav_blocks;
create trigger nav_blocks_touch before update on public.nav_blocks for each row execute function public.touch_updated_at();

alter table public.nav_floors add column if not exists block_id text references public.nav_blocks(id) on delete cascade;
alter table public.nav_floors drop constraint if exists nav_floors_level_key;
create unique index if not exists nav_floors_block_level on public.nav_floors ((coalesce(block_id, '')), level);
create index if not exists nav_floors_block_idx on public.nav_floors (block_id);

alter table public.nav_start_points drop constraint if exists nav_start_points_kind_check;
alter table public.nav_start_points add constraint nav_start_points_kind_check check (kind in ('entrance', 'kiosk', 'exit'));
alter table public.nav_start_points add column if not exists direction text not null default 'both' check (direction in ('in', 'out', 'both'));
alter table public.nav_start_points add column if not exists is_main boolean not null default false;
alter table public.nav_start_points add column if not exists photo_url text not null default '';

alter table public.nav_walkways add column if not exists kind text not null default 'corridor' check (kind in ('corridor', 'ramp'));

-- Site boundary, roads and gates drawn by the admin; outdoor footpaths that routes use.
alter table public.nav_outdoor drop constraint if exists nav_outdoor_kind_check;
alter table public.nav_outdoor add constraint nav_outdoor_kind_check check (kind in ('plate','portico','driveway','ramp','lawn','courtyard','shaft','parking','path','site','road','gate'));
alter table public.nav_walkways drop constraint if exists nav_walkways_kind_check;
alter table public.nav_walkways add constraint nav_walkways_kind_check check (kind in ('corridor','ramp','outdoor'));

-- Curved roads: centre-line joints ("bones") [[x, z], ...] and the road width (units). x/z/w/d stay the bounding box.
alter table public.nav_outdoor add column if not exists points jsonb;
alter table public.nav_outdoor add column if not exists width double precision check (width is null or width between 0.6 and 20);
