-- Stalls, walls, balconies, entrance arches, parking vehicle mix, photo objects above doorways, backups.
alter table public.nav_rooms drop constraint if exists nav_rooms_category_check;
alter table public.nav_rooms add constraint nav_rooms_category_check check (category = any (array[
  'opd','diagnostics','emergency','services','inpatient','amenities','pharmacy','restroom','lift','stairs','garden','service','stall']));

alter table public.nav_outdoor add column if not exists meta jsonb;
alter table public.nav_outdoor drop constraint if exists nav_outdoor_kind_check;
alter table public.nav_outdoor add constraint nav_outdoor_kind_check check (kind = any (array[
  'plate','portico','driveway','ramp','lawn','courtyard','shaft','parking','path','site','road','gate','wall','balcony','arch']));

alter table public.nav_photo_points add column if not exists elev double precision not null default 0;
alter table public.nav_photo_points drop constraint if exists nav_photo_points_style_check;
alter table public.nav_photo_points add constraint nav_photo_points_style_check check (style = any (array['frame','wall','shrine','ledge']));

alter table public.nav_settings add column if not exists backup_keep integer not null default 1 check (backup_keep between 0 and 50);

-- One row per Save: the whole layout as it was saved (numbered 1, 2, 3 …). Only the newest
-- backup_keep rows are kept. Admins only.
create table if not exists public.nav_backups (
  id bigserial primary key,
  n integer not null,
  created_at timestamptz not null default now(),
  created_by text,
  note text,
  snapshot jsonb not null
);
alter table public.nav_backups enable row level security;
drop policy if exists "backups admin read" on public.nav_backups;
drop policy if exists "backups admin write" on public.nav_backups;
create policy "backups admin read" on public.nav_backups for select using (public.is_admin());
create policy "backups admin write" on public.nav_backups for all using (public.is_admin()) with check (public.is_admin());

-- Facing of an entrance / exit gate set by hand in the admin (degrees; null = automatic).
alter table public.nav_start_points add column if not exists rot double precision;
