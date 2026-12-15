-- Supabase > SQL Editor içinde bir kez çalıştır.
-- Her görev ve rutin bir satırdır; herkes yalnızca kendi satırlarını görür ve değiştirir.

create table public.items (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         text not null check (char_length(id) between 1 and 64),
  kind       text not null check (kind in ('todo', 'routine', 'settings')),
  data       jsonb not null default '{}'::jsonb check (pg_column_size(data) < 65536),
  deleted    boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.items enable row level security;

revoke all on public.items from anon, authenticated;
grant select, insert, update on public.items to authenticated;

create policy "kendi satırlarını gör" on public.items
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "kendi satırını ekle" on public.items
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "kendi satırını değiştir" on public.items
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create function public.items_touch() returns trigger
  language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger items_touch before update on public.items
  for each row execute function public.items_touch();
