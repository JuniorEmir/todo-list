-- Supabase > SQL Editor içinde bir kez çalıştır (supabase.sql'den sonra).
-- Widget'lar şifre istemez: kısa bir kod gösterir, kullanıcı o kodu sitede onaylar.
-- Bağlı widget yalnızca bugünün listesini görür ve işaretler; başka hiçbir şeyi değiştiremez.

create table public.widget_codes (
  code        text primary key,
  secret_hash bytea not null unique,
  expires_at  timestamptz not null default now() + interval '15 minutes'
);

create table public.widget_links (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  secret_hash bytea not null unique,
  created_at  timestamptz not null default now()
);
create index widget_links_user on public.widget_links (user_id);

alter table public.widget_codes enable row level security;
alter table public.widget_links enable row level security;
revoke all on public.widget_codes, public.widget_links from anon, authenticated;
grant select (id, created_at), delete on public.widget_links to authenticated;
create policy "kendi widget'larını gör" on public.widget_links
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "kendi widget'ını kaldır" on public.widget_links
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Widget: yeni kod ve gizli anahtar al (anahtarın yalnızca özeti saklanır)
create function public.widget_start() returns jsonb
  language plpgsql security definer set search_path = '' as $$
declare
  letters constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  secret text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  bytes bytea := uuid_send(gen_random_uuid());
  new_code text := '';
begin
  delete from public.widget_codes where expires_at < now();
  if (select count(*) from public.widget_codes) >= 1000 then raise exception 'busy'; end if;
  for i in 0..5 loop
    new_code := new_code || substr(letters, 1 + get_byte(bytes, i) % 31, 1);
  end loop;
  insert into public.widget_codes (code, secret_hash) values (new_code, sha256(convert_to(secret, 'UTF8')));
  return jsonb_build_object('code', new_code, 'secret', secret);
end $$;

-- Site: giriş yapmış kullanıcı widget'taki kodu onaylar
create function public.widget_approve(p_code text) returns boolean
  language plpgsql security definer set search_path = '' as $$
declare h bytea;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  delete from public.widget_codes
    where code = upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g')) and expires_at >= now()
    returning secret_hash into h;
  if h is null then return false; end if;
  insert into public.widget_links (user_id, secret_hash) values (auth.uid(), h);
  return true;
end $$;

-- Ortak yardımcılar (dışarıdan çağrılamaz)
create function public.widget_user(p_secret text) returns uuid
  language sql stable security definer set search_path = '' as $$
  select user_id from public.widget_links where secret_hash = sha256(convert_to(p_secret, 'UTF8'));
$$;

-- Kullanıcının şu anki günü: saat farkı (dakika) ve sitedeki "gün başlangıcı" ayarıyla
create function public.widget_day(p_user uuid, p_offset int) returns date
  language sql stable security definer set search_path = '' as $$
  select ((now() at time zone 'utc')
    + make_interval(mins => greatest(-840, least(840, coalesce(p_offset, 0))))
    - make_interval(hours => coalesce((select (data->>'dayStart')::int from public.items
        where user_id = p_user and id = 'settings' and not deleted), 2)))::date;
$$;

-- Widget: bugünün listesi
create function public.widget_today(p_secret text, p_offset int) returns jsonb
  language plpgsql stable security definer set search_path = '' as $$
declare u uuid := public.widget_user(p_secret); d date;
begin
  if u is null then return jsonb_build_object('linked', false); end if;
  d := public.widget_day(u, p_offset);
  return jsonb_build_object('linked', true, 'day', d, 'items', coalesce((
    select jsonb_agg(jsonb_build_object('id', x.id, 'text', x.text, 'done', x.done, 'note', x.note) order by x.grp, x.pos, x.id)
    from (
      select i.id, i.data->>'text' as text, 0 as grp, (i.data->>'pos')::numeric as pos,
        coalesce((i.data->>'done')::boolean, false) as done, '' as note
      from public.items i
      where i.user_id = u and i.kind = 'todo' and not i.deleted
        and (i.data->>'due' is null or i.data->>'due' <= d::text)
        -- önceki günlerde bitenler artık görünmez
        and not (coalesce((i.data->>'done')::boolean, false) and coalesce(i.data->>'doneOn', d::text) < d::text)
      union all
      select i.id, i.data->>'text', 1, (i.data->>'pos')::numeric,
        coalesce((i.data->'log'->>d::text)::numeric, 0) >= coalesce((i.data->>'target')::numeric, 1),
        case when i.data->>'target' is null then '' else
          concat(coalesce(i.data->'log'->>d::text, '0'), '/', i.data->>'target', ' ' || nullif(i.data->>'unit', '')) end
      from public.items i
      where i.user_id = u and i.kind = 'routine' and not i.deleted
        and i.data->'days' @> to_jsonb(extract(dow from d)::int)
        and (i.data->>'start' is null or i.data->>'start' <= d::text)
    ) x), '[]'::jsonb));
end $$;

-- Widget: bir işi işaretle ya da işareti kaldır, yeni listeyi döndür
create function public.widget_check(p_secret text, p_offset int, p_id text, p_done boolean, p_day date) returns jsonb
  language plpgsql security definer set search_path = '' as $$
declare u uuid := public.widget_user(p_secret); d date;
begin
  if u is null then return jsonb_build_object('linked', false); end if;
  d := public.widget_day(u, p_offset);
  update public.items set data = case
      when p_done then data || jsonb_build_object('done', true, 'doneOn', d)
      else (data || '{"done": false}'::jsonb) - 'doneOn' end
    where user_id = u and id = p_id and kind = 'todo' and not deleted
      and coalesce((data->>'done')::boolean, false) <> p_done;
  -- Ekrandaki liste dünden kaldıysa rutini yanlış güne yazma
  if p_day = d then
    update public.items set data = jsonb_set(data, '{log}', case
        when p_done then coalesce(data->'log', '{}'::jsonb) || jsonb_build_object(d::text, coalesce((data->>'target')::numeric, 1))
        else coalesce(data->'log', '{}'::jsonb) - d::text end)
      where user_id = u and id = p_id and kind = 'routine' and not deleted
        and (coalesce((data->'log'->>d::text)::numeric, 0) >= coalesce((data->>'target')::numeric, 1)) <> p_done;
  end if;
  return public.widget_today(p_secret, p_offset);
end $$;

revoke all on function public.widget_start(), public.widget_approve(text), public.widget_user(text),
  public.widget_day(uuid, int), public.widget_today(text, int), public.widget_check(text, int, text, boolean, date)
  from public, anon, authenticated;
grant execute on function public.widget_start(), public.widget_today(text, int),
  public.widget_check(text, int, text, boolean, date) to anon, authenticated;
grant execute on function public.widget_approve(text) to authenticated;
