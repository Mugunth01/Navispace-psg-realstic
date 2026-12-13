-- Photo points (admin-placed photos of landmarks) + public storage bucket for their images.
create table if not exists public.nav_photo_points (
  id uuid primary key default gen_random_uuid(),
  floor_id text not null references public.nav_floors(id) on update cascade on delete cascade,
  title text not null default '',
  x double precision not null,
  z double precision not null,
  rot double precision not null default 0,          -- degrees; 0 = picture faces down the plan (+z)
  w double precision not null default 1.2 check (w >= 0.3 and w <= 6),
  style text not null default 'frame' check (style in ('frame','wall','shrine')),
  image_url text not null default '',
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.nav_photo_points enable row level security;
drop policy if exists "photo points public read" on public.nav_photo_points;
create policy "photo points public read" on public.nav_photo_points for select using (true);
drop policy if exists "photo points admin write" on public.nav_photo_points;
create policy "photo points admin write" on public.nav_photo_points for all using (public.is_admin()) with check (public.is_admin());
drop trigger if exists nav_photo_points_touch on public.nav_photo_points;
create trigger nav_photo_points_touch before update on public.nav_photo_points for each row execute function public.touch_updated_at();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('nav-photos', 'nav-photos', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg','image/png','image/webp'];
drop policy if exists "nav photos admin insert" on storage.objects;
create policy "nav photos admin insert" on storage.objects for insert to authenticated with check (bucket_id = 'nav-photos' and public.is_admin());
drop policy if exists "nav photos admin update" on storage.objects;
create policy "nav photos admin update" on storage.objects for update to authenticated using (bucket_id = 'nav-photos' and public.is_admin());
drop policy if exists "nav photos admin delete" on storage.objects;
create policy "nav photos admin delete" on storage.objects for delete to authenticated using (bucket_id = 'nav-photos' and public.is_admin());
