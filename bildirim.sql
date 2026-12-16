-- Günlük bildirim. Supabase > SQL Editor içinde bir kez çalıştır (supabase.sql ve widget.sql'den sonra).
-- Önce Edge Functions bölümünde "bildirim" adlı işlevi bildirim-sunucu.js ile kur.

create table public.push_subs (
  endpoint text primary key check (char_length(endpoint) < 1000
    and endpoint ~ '^https://([a-z0-9-]+\.)*(push\.apple\.com|googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)/'),
  user_id  uuid not null references auth.users (id) on delete cascade,
  p256dh   text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}=?$'),
  auth     text not null check (auth ~ '^[A-Za-z0-9_-]{22}(==)?$'),
  hour     int  not null check (hour between 0 and 23),
  tz       text not null,
  sent_on  date,
  test     boolean not null default false
);
create index push_subs_user on public.push_subs (user_id);
-- Sunucunun imza anahtarı; işlev ilk çalıştığında kendi oluşturur
create table public.push_keys (
  id          int primary key default 1 check (id = 1),
  public_key  text not null,
  private_key jsonb not null
);
alter table public.push_subs enable row level security;
alter table public.push_keys enable row level security;
revoke all on public.push_subs, public.push_keys from anon, authenticated;
grant select, insert, update, delete on public.push_subs, public.push_keys to service_role;

-- Site: bu cihaza her gün seçilen saatte bildirim gönder
create function public.push_save(p_endpoint text, p_p256dh text, p_auth text, p_hour int, p_tz text) returns void
  language plpgsql security definer set search_path = '' as $$
declare zone text := (select name from pg_catalog.pg_timezone_names where name = p_tz limit 1);
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if (select count(*) from public.push_subs where user_id = auth.uid() and endpoint <> p_endpoint) >= 10 then
    raise exception 'too many devices';
  end if;
  insert into public.push_subs (endpoint, user_id, p256dh, auth, hour, tz)
    values (p_endpoint, auth.uid(), p_p256dh, p_auth, p_hour, coalesce(zone, 'Europe/Istanbul'))
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
    hour = excluded.hour, tz = excluded.tz,
    sent_on = case when push_subs.hour = excluded.hour and push_subs.user_id = excluded.user_id then push_subs.sent_on end;
end $$;

create function public.push_remove(p_endpoint text) returns void
  language sql security definer set search_path = '' as $$
  delete from public.push_subs where endpoint = p_endpoint and user_id = auth.uid();
$$;
create function public.push_test(p_endpoint text) returns void
  language sql security definer set search_path = '' as $$
  update public.push_subs set test = true where endpoint = p_endpoint and user_id = auth.uid();
$$;

-- Bugünden kalan işlerin adları
create function public.push_left(p_user uuid, p_tz text) returns text[]
  language plpgsql stable security definer set search_path = '' as $$
declare d date := public.widget_day(p_user,
  (extract(epoch from (now() at time zone p_tz) - (now() at time zone 'utc')) / 60)::int);
begin
  return coalesce((select array_agg(x.text order by x.grp, x.pos, x.id) from (
    select i.id, i.data->>'text' as text, 0 as grp, (i.data->>'pos')::numeric as pos from public.items i
      where i.user_id = p_user and i.kind = 'todo' and not i.deleted
        and not coalesce((i.data->>'done')::boolean, false)
        and (i.data->>'due' is null or i.data->>'due' <= d::text)
    union all
    select i.id, i.data->>'text', 1, (i.data->>'pos')::numeric from public.items i
      where i.user_id = p_user and i.kind = 'routine' and not i.deleted
        and i.data->'days' @> to_jsonb(extract(dow from d)::int)
        and (i.data->>'start' is null or i.data->>'start' <= d::text)
        and coalesce((i.data->'log'->>d::text)::numeric, 0) < coalesce((i.data->>'target')::numeric, 1)
  ) x), '{}');
end $$;

-- Sunucu: saati gelenleri al ve aynı anda "bugün gönderildi" diye işaretle; böylece kimseye iki kez gitmez
create function public.push_claim() returns table (endpoint text, p256dh text, auth text, test boolean, items text[])
  language sql security definer set search_path = '' as $$
  with due as (
    select s.endpoint, s.test from public.push_subs s
      where s.test or (extract(hour from now() at time zone s.tz) = s.hour
        and s.sent_on is distinct from (now() at time zone s.tz)::date)
      for update skip locked
  )
  update public.push_subs s set test = false,
      sent_on = case when due.test then s.sent_on else (now() at time zone s.tz)::date end
    from due where s.endpoint = due.endpoint
    returning s.endpoint, s.p256dh, s.auth, due.test, public.push_left(s.user_id, s.tz);
$$;

revoke all on function public.push_save(text, text, text, int, text), public.push_remove(text), public.push_test(text),
  public.push_left(uuid, text), public.push_claim() from public, anon, authenticated;
grant execute on function public.push_save(text, text, text, int, text), public.push_remove(text), public.push_test(text) to authenticated;
grant execute on function public.push_claim() to service_role;

-- Zamanlayıcı: 10 dakikada bir saati gelen var mı diye bak
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('bildirim', '*/10 * * * *', $$
  select net.http_post(url := 'https://fgznmpebtxgoglruzufx.supabase.co/functions/v1/bildirim', body := '{}'::jsonb)
$$);
