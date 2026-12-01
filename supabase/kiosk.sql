-- Cafe POS: kiosk (6-bosqich, 4-qadam) - kafe ichidagi sensorli ekran. Sahifa: <sayt>/?kiosk=1 (src/kiosk/).
-- schema.sql, qr.sql, phone.sql, security.sql va app.sql dan KEYIN, SQL Editor'da ishga tushiring.
-- Qayta ishga tushirish xavfsiz (ma'lumot o'chmaydi). Sozlash: SUPABASE.md, 9-bo'lim.
--
-- Xavfsizlik:
--  * Kiosk qurilmasi security.sql dagi tasdiqdan o'tadi (9-bo'lim: ulash kodi, Ega yoki "Tizim sozlamalari" huquqli
--    admin tasdiqlaydi, bloklash). Kiosk kafe hisobiga ulanmaydi: jadvallarni o'qiy olmaydi, pos_push_* ga yoza olmaydi.
--  * Kioskning huquqi - faqat shu fayldagi ikki amal: menyuni olish (kiosk_menu) va YANGI buyurtma (kiosk_submit_order).
--    Mavjud chekni o'zgartira, ko'ra yoki o'chira olmaydi.
--  * Narx SERVERDA menyudan olinadi (app.sql -> app_price_items, mijoz ilovasi bilan bir xil qoida).
--  * "Kassada to'layman" buyurtmasi oshxonaga qachon tushadi - admin sozlamasi (KV pos_kiosk_settings.kitchen):
--    'after_payment' (standart) - chekda kitchenHold: oshxona ko'rmaydi, kassir to'lovni olgach oshxonaga o'tadi;
--    'immediate' - darhol oshxonaga.
--  * Raqamli chek (kiosk_receipt): chek id si + 24 belgili tasodifiy kalit bilan (QR kodda), faqat shu chek.
--  * Cheklovlar: bitta kioskdan 10 daqiqada 30 ta buyurtma; to'lanmagan kiosk buyurtmalari 40 tadan oshmaydi.

do $$
begin
  if to_regprocedure('public.pos_kiosk_device(text)') is null then
    raise exception 'Avval supabase/security.sql ning yangi versiyasini ishga tushiring (keyin kiosk.sql)';
  end if;
  if to_regprocedure('public.app_price_items(jsonb, text)') is null then
    raise exception 'Avval supabase/app.sql ni ishga tushiring (keyin kiosk.sql)';
  end if;
end;
$$;

-- ---------- Yordamchilar (kioskka yopiq) ----------

-- Kiosk sozlamalari (KV pos_kiosk_settings, Admin -> Tizim sozlamalari -> "🖥️ Kiosklar").
-- src/kiosk/kioskLogic.ts -> normalizeKioskSettings bilan bir xil
create or replace function public.kiosk_settings()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'kitchen', case when s ->> 'kitchen' = 'immediate' then 'immediate' else 'after_payment' end,
    -- Harakatsizlik: shuncha soniyadan keyin "Hali shu yerdamisiz?" (30-300), keyin yana warnSec (5-60) - ekran tozalanadi
    'idleSec', case when jsonb_typeof(s -> 'idleSec') = 'number'
                    then least(greatest(round((s ->> 'idleSec')::numeric)::int, 30), 300) else 60 end,
    'warnSec', case when jsonb_typeof(s -> 'warnSec') = 'number'
                    then least(greatest(round((s ->> 'warnSec')::numeric)::int, 5), 60) else 15 end,
    'langs', coalesce((
      select jsonb_agg(l order by array_position(array['uz', 'ru', 'en'], l))
        from (select distinct jsonb_array_elements_text(s -> 'langs') l
               where jsonb_typeof(s -> 'langs') = 'array') x
       where l in ('uz', 'ru', 'en')
    ), '["uz", "ru", "en"]'::jsonb),
    'askPlace', coalesce(s ->> 'askPlace', '') <> 'false',
    'welcome', left(coalesce(s ->> 'welcome', ''), 80)
  )
  from (select coalesce((select value from pos_kv where key = 'pos_kiosk_settings' and jsonb_typeof(value) = 'object'),
                        '{}'::jsonb) as s) x
$$;

-- ---------- Kioskka ochiq funksiyalar (kiosk kaliti bilan) ----------

-- 1) Menyu: kafe nomi, toifalar, sotuvdagi taomlar (app.sql dagi maydonlar), ommabop taomlar, kiosk sozlamalari.
--    Kiosk tasdiqlanmagan yoki bloklangan bo'lsa: { ok: false, reason: 'device' } (holat - kiosk_hello)
create or replace function public.kiosk_menu(p_token text)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  d pos_devices := pos_kiosk_device(p_token);
begin
  if d.session_id is null then
    return jsonb_build_object('ok', false, 'reason', 'device');
  end if;
  return jsonb_build_object(
    'ok', true,
    'version', 1,
    'now', floor(extract(epoch from now()) * 1000),
    'kiosk', jsonb_build_object('id', d.session_id, 'name', d.label, 'layout', pos_kiosk_layout(d.kiosk_layout)),
    'cafe_name', (select value from pos_kv where key = 'pos_cafe_name'),
    'categories', (select value from pos_kv where key = 'pos_categories'),
    'menu', app_menu_json(),
    'popular', app_popular_ids(),
    'settings', kiosk_settings()
  );
end;
$$;

-- 2) Yangi buyurtma. To'lov - kassada. p_items: [{ menu_id, variant_name, quantity }],
--    p_ctx: { place: 'here' (shu yerda) | 'away' (olib ketish), lang: 'uz' | 'ru' | 'en' }.
--    Chek "Olib ketish" stolida kunlik raqam bilan (src/utils/takeaway.ts), xizmat haqisiz, kassada ko'rinadi
create or replace function public.kiosk_submit_order(p_token text, p_items jsonb, p_ctx jsonb default '{}'::jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions
as $$
declare
  d         pos_devices := pos_kiosk_device(p_token);
  v_ctx     jsonb := case when jsonb_typeof(p_ctx) = 'object' then p_ctx else '{}'::jsonb end;
  v_set     jsonb := kiosk_settings();
  v_place   text := case when v_ctx ->> 'place' = 'away' then 'away' else 'here' end;
  v_lang    text := case when v_ctx ->> 'lang' in ('uz', 'ru', 'en') then v_ctx ->> 'lang' else 'uz' end;
  v_now_ms  bigint := floor(extract(epoch from clock_timestamp()) * 1000);
  v_local   timestamp := now() at time zone 'Asia/Tashkent';
  v_day_ms  bigint;
  v_hold    boolean;
  v_priced  jsonb;
  v_items   jsonb;
  v_sub     numeric;
  v_no      integer;
  v_n       integer;
  v_id      text;
  v_key     text;
  v_name    text;
  v_order   jsonb;
begin
  if d.session_id is null then
    raise exception using message = 'Kiosk ulanmagan yoki bloklangan', hint = 'device';
  end if;
  v_name := coalesce(nullif(d.label, ''), 'Kiosk');

  select count(*) into v_n from pos_records
   where collection = 'pos_orders' and created_at > now() - interval '10 minutes'
     and data -> 'kiosk' ->> 'id' = d.session_id::text;
  if v_n >= 30 then
    raise exception using message = 'Juda ko''p buyurtma. Birozdan keyin qayta urinib ko''ring', hint = 'rate';
  end if;
  select count(*) into v_n from pos_records
   where collection = 'pos_orders' and not deleted and created_at > now() - interval '1 day'
     and data ? 'kiosk' and coalesce(data ->> 'kitchenHold', '') = 'true'
     and coalesce(data ->> 'status', '') in ('Yangi', 'Tayyorlanmoqda', 'Tayyor', 'Yetkazildi');
  if v_n >= 40 then
    raise exception using message = 'Kassada to''lanmagan buyurtmalar juda ko''p. Kassaga murojaat qiling', hint = 'rate';
  end if;

  v_priced := app_price_items(p_items, 'k' || v_now_ms);
  v_sub := round((v_priced ->> 'subTotal')::numeric);
  v_hold := v_set ->> 'kitchen' <> 'immediate';
  -- Oshxona qatorlari (src/utils/kitchenFlow.ts -> newKitchenLine bilan bir xil maydonlar)
  select coalesce(jsonb_agg(it || jsonb_build_object('sentQty', it -> 'quantity', 'kitchenDoneQty', 0, 'servedQty', 0,
                                                     'kitchenSentAt', v_now_ms)), '[]'::jsonb)
    into v_items
    from jsonb_array_elements(v_priced -> 'items') it;

  -- Kunlik raqam ("Olib ketish #N"): ikki kiosk bir vaqtda bir xil raqam olmasin
  perform pg_advisory_xact_lock(hashtext('pos_kiosk_order_no'));
  v_day_ms := floor(extract(epoch from (date_trunc('day', v_local) at time zone 'Asia/Tashkent')) * 1000);
  select coalesce(max(case when (data ->> 'takeawayNo') ~ '^[0-9]{1,6}$' then (data ->> 'takeawayNo')::int end), 0) + 1
    into v_no
    from pos_records
   where collection = 'pos_orders' and not deleted and created_at > now() - interval '2 days'
     and data ->> 'table' = 'Olib ketish'
     and (data ->> 'createdAt') ~ '^[0-9]{10,15}$' and (data ->> 'createdAt')::bigint >= v_day_ms;

  v_id := 'kiosk_' || v_now_ms || '_' || encode(gen_random_bytes(3), 'hex');
  v_key := encode(gen_random_bytes(12), 'hex');
  v_order := jsonb_build_object(
    'id', v_id,
    'createdAt', v_now_ms,
    'table', 'Olib ketish',
    'orderType', 'takeaway',
    'takeawayNo', v_no,
    'waiter', 'Kiosk: ' || v_name,
    'items', v_items,
    'status', 'Yangi',
    'time', to_char(v_local, 'HH24:MI'),
    'date', to_char(v_local, 'DD.MM.YYYY'),
    'subTotal', v_sub, 'subtotal', v_sub,
    'serviceFee', 0, 'serviceFeePercent', 0, 'serviceFeeAmount', 0,
    'total', v_sub, 'finalTotal', v_sub,
    'kiosk', jsonb_build_object('id', d.session_id, 'name', v_name, 'place', v_place, 'pay', 'cashier',
                                'lang', v_lang, 'number', v_no, 'receiptKey', v_key)
  ) || case when v_hold then jsonb_build_object('kitchenHold', true) else '{}'::jsonb end;

  insert into pos_records (collection, id, data, updated_by) values ('pos_orders', v_id, v_order, 'kiosk');

  return jsonb_build_object('ok', true, 'id', v_id, 'number', v_no, 'receiptKey', v_key, 'hold', v_hold,
                            'items', app_public_items(v_items), 'subTotal', v_sub, 'total', v_sub,
                            'createdAt', v_now_ms, 'time', to_char(v_local, 'HH24:MI'), 'place', v_place);
end;
$$;

-- ---------- Hammaga ochiq: raqamli chek (kiosk ekranidagi QR kod) ----------

-- 3) Chek va holat: id + kalit. stage: pay (kassada to'lang) | cooking | ready | done | cancelled
create or replace function public.kiosk_receipt(p_id text, p_key text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v        jsonb;
  v_status text;
  v_paid   boolean;
  v_pend   numeric := 0;
  v_ready  numeric := 0;
  v_stage  text;
begin
  if coalesce(p_id, '') !~ '^kiosk_[0-9]{10,15}_[0-9a-f]{6}$' or coalesce(p_key, '') !~ '^[0-9a-f]{24}$' then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  select data into v from pos_records where collection = 'pos_orders' and id = p_id and not deleted;
  if v is null or v -> 'kiosk' ->> 'receiptKey' is distinct from p_key then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  v_status := coalesce(v ->> 'status', '');
  v_paid := v_status in ('To''langan', 'Qarz', 'Arxiv');
  -- Oshxona qatorlari (yetkazish narxi, VIP vaqt chiqmaydi): oshxonada / tayyor, berilmagan
  select coalesce(sum(greatest(q - dn, 0)), 0), coalesce(sum(greatest(dn - least(sv, dn), 0)), 0)
    into v_pend, v_ready
    from (
      select q, least(coalesce(dn0, 0), q) as dn, coalesce(sv0, 0) as sv
        from (
          select case when coalesce(it ->> 'quantity', '') ~ '^[0-9]{1,4}$' then (it ->> 'quantity')::numeric else 0 end as q,
                 case when coalesce(it ->> 'kitchenDoneQty', '') ~ '^[0-9]{1,4}$' then (it ->> 'kitchenDoneQty')::numeric end as dn0,
                 case when coalesce(it ->> 'servedQty', '') ~ '^[0-9]{1,4}$' then (it ->> 'servedQty')::numeric end as sv0
            from jsonb_array_elements(case when jsonb_typeof(v -> 'items') = 'array' then v -> 'items' else '[]'::jsonb end) it
           where jsonb_typeof(it) = 'object' and coalesce(it ->> 'isDeliveryFee', '') <> 'true'
             and coalesce(it ->> 'noKitchen', '') <> 'true'
        ) a
    ) b;
  v_stage := case
    when v_status = 'Bekor qilindi' then 'cancelled'
    when not v_paid and coalesce(v ->> 'kitchenHold', '') = 'true' then 'pay'
    when v_pend > 0 then 'cooking'
    when v_ready > 0 then 'ready'
    else 'done'
  end;
  return jsonb_build_object(
    'ok', true,
    'id', p_id,
    'number', v -> 'kiosk' -> 'number',
    'cafe_name', (select value from pos_kv where key = 'pos_cafe_name'),
    'kiosk', v -> 'kiosk' ->> 'name',
    'place', v -> 'kiosk' ->> 'place',
    'items', app_public_items(v -> 'items'),
    'subTotal', case when jsonb_typeof(v -> 'subTotal') = 'number' then v -> 'subTotal' else '0'::jsonb end,
    'discount', case when jsonb_typeof(v -> 'discountAmount') = 'number' then v -> 'discountAmount' else '0'::jsonb end,
    'total', case when jsonb_typeof(v -> 'total') = 'number' then v -> 'total' else '0'::jsonb end,
    'paid', v_paid,
    'paymentMethod', case when v_paid then left(coalesce(v ->> 'paymentMethod', ''), 30) end,
    'stage', v_stage,
    'createdAt', v -> 'createdAt',
    'time', v ->> 'time',
    'date', v ->> 'date'
  );
end;
$$;

revoke all on function public.kiosk_settings() from public, anon, authenticated;
revoke all on function public.kiosk_menu(text) from public;
revoke all on function public.kiosk_submit_order(text, jsonb, jsonb) from public;
revoke all on function public.kiosk_receipt(text, text) from public;

grant execute on function public.kiosk_menu(text) to anon, authenticated;
grant execute on function public.kiosk_submit_order(text, jsonb, jsonb) to anon, authenticated;
grant execute on function public.kiosk_receipt(text, text) to anon, authenticated;

notify pgrst, 'reload schema';
