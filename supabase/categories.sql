-- Room categories the admin can add, each with its own colour. Built-in ones stay in code.
create table if not exists public.nav_categories (
  id text primary key check (id ~ '^[a-z0-9_]{2,32}$'),
  label text not null,
  color text not null unique check (color ~ '^#[0-9a-f]{6}$'),
  sort int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.nav_categories enable row level security;
drop policy if exists "categories public read" on public.nav_categories;
drop policy if exists "categories admin write" on public.nav_categories;
create policy "categories public read" on public.nav_categories for select using (true);
create policy "categories admin write" on public.nav_categories for all using (public.is_admin()) with check (public.is_admin());
-- Rooms may use any built-in or added category.
alter table public.nav_rooms drop constraint if exists nav_rooms_category_check;
