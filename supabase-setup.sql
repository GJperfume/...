-- Run this once in Supabase Dashboard > SQL Editor.
-- Before using the admin dashboard, create the admin user
-- gjperfume@gmail.com in Authentication > Users with your chosen password.

create table if not exists public.store_content (
  id integer primary key check (id = 1),
  products jsonb not null default '{}'::jsonb,
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

insert into public.store_content (id) values (1) on conflict (id) do nothing;

alter table public.store_content enable row level security;
revoke all on public.store_content from anon, authenticated;
grant select on public.store_content to anon, authenticated;
grant update on public.store_content to authenticated;

drop policy if exists "Everyone can read storefront content" on public.store_content;
create policy "Everyone can read storefront content"
  on public.store_content for select using (true);

drop policy if exists "Only the store admin can update storefront content" on public.store_content;
create policy "Only the store admin can update storefront content"
  on public.store_content for update to authenticated
  using ((auth.jwt() ->> 'email') = 'gjperfume@gmail.com')
  with check ((auth.jwt() ->> 'email') = 'gjperfume@gmail.com');

-- Let browser clients receive updates immediately.
alter publication supabase_realtime add table public.store_content;

-- Product photos are stored outside the database so they stay fast and scalable.
insert into storage.buckets (id, name, public)
values ('product-images', 'product-images', true)
on conflict (id) do update set public = true;

drop policy if exists "Anyone can view product photos" on storage.objects;
create policy "Anyone can view product photos"
  on storage.objects for select using (bucket_id = 'product-images');

drop policy if exists "Only the store admin can add product photos" on storage.objects;
create policy "Only the store admin can add product photos"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'product-images' and (auth.jwt() ->> 'email') = 'gjperfume@gmail.com');
