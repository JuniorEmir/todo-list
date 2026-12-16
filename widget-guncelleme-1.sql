-- widget.sql'i 16 Aralık 2026'dan önce çalıştırdıysan bunu bir kez çalıştır.
-- Önceki günlerde biten görevler widget'larda görünmez. Hiçbir veriyi silmez, tekrar çalıştırmak zararsızdır.

create or replace function public.widget_today(p_secret text, p_offset int) returns jsonb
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

create or replace function public.widget_check(p_secret text, p_offset int, p_id text, p_done boolean, p_day date) returns jsonb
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
