-- Cafe POS: mijoz ilovasi (6-bosqich, 3-qadam, 2-qism). Ilova manzili: <sayt>/?app=1 (src/app/CustomerApp.jsx).
-- Bosh sahifa, menyu, olib ketish buyurtmasi, buyurtma holati va tarixi, profil va bonus, stol bron qilish, joylashuv.
-- schema.sql, qr.sql, phone.sql va security.sql dan KEYIN, SQL Editor'da ishga tushiring.
-- Qayta ishga tushirish xavfsiz (ma'lumot o'chmaydi). Sozlash: SUPABASE.md, 8-bo'lim.
--
-- Xavfsizlik:
--  * Mijoz jadvallarni to'g'ridan-to'g'ri o'qiy olmaydi (RLS): faqat shu app_* funksiyalar ochiq.
--  * Menyu: qr_menu bilan bir xil maydonlar (nom, toifa, narx, tavsif, rasm). Tannarx, retsept, xodim, chek yo'q.
--  * Buyurtma va bron FAQAT Telegram orqali tasdiqlangan raqam bilan (phone.sql): hazil buyurtma va boshqa odam
--    nomiga bron qilishdan himoya. Admin yoqmaguncha (pos_app_settings: orders, bookings) ikkalasi ham o'chiq.
--  * Narx SERVERDA menyudan olinadi (qr.sql -> qr_submit_order bilan bir xil qoida). Olib ketish buyurtmasi ham
--    darhol oshxonaga tushmaydi: xodim QR so'rovlari ro'yxatida "Qabul qilish" ni bosadi.
--  * Profil, bonus, tarix va bronlar - faqat shu raqam egasiga (telefondagi maxfiy kalit bilan).
--  * Xodim qurilmasiga to'liq raqam bormaydi: so'rov va bronda faqat ism, yashirin raqam va ref (tasodifiy belgi).
--    Bonus yozish yoki qo'ng'iroq qilish uchun to'liq raqamni faqat kassir yoki "Kassa" huquqli admin oladi
--    (app_customer_phone; mijozlar ro'yxati - pos_customers - ham faqat ularga ko'rinadi, security.sql).
--  * Cheklovlar: bitta raqamdan tasdiqlanmagan buyurtma ko'pi bilan 2 ta, 10 daqiqada 5 ta; faol bron 3 ta,
--    sutkada 5 ta; umumiy: daqiqasiga 60 ta so'rov va 30 ta bron. Ish vaqti va (ixtiyoriy) masofa serverda.

do $$
begin
  if to_regprocedure('public.cust_secret_hash(text)') is null
     or not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'pos_customer_phones' and column_name = 'ref') then
    raise exception 'Avval supabase/phone.sql ning yangi versiyasini ishga tushiring (keyin app.sql)';
  end if;
  if to_regprocedure('public.pos_actor()') is null then
    raise exception 'Avval supabase/security.sql ni ishga tushiring (keyin app.sql)';
  end if;
end;
$$;

-- ---------- Yordamchilar (mijozga yopiq) ----------

-- Ilova sozlamalari (KV pos_app_settings, Admin -> Tizim sozlamalari -> "📲 Mijoz ilovasi")
create or replace function public.app_settings()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'orders', coalesce(s ->> 'orders', '') = 'true',
    'bookings', coalesce(s ->> 'bookings', '') = 'true',
    -- Olib ketish buyurtmasi faqat kafedan shu radiusda (km). 0 - cheklanmagan
    'radiusKm', case when jsonb_typeof(s -> 'radiusKm') = 'number'
                     then least(greatest((s ->> 'radiusKm')::numeric, 0), 200) else 0 end,
    'bookingDays', case when jsonb_typeof(s -> 'bookingDays') = 'number'
                        then least(greatest(round((s ->> 'bookingDays')::numeric)::int, 1), 60) else 14 end,
    'maxGuests', case when jsonb_typeof(s -> 'maxGuests') = 'number'
                      then least(greatest(round((s ->> 'maxGuests')::numeric)::int, 1), 100) else 20 end,
    -- Taom tayyorlanishiga taxminiy vaqt (olib ketish vaqti shundan erta bo'lmaydi), daqiqa
    'prepMinutes', case when jsonb_typeof(s -> 'prepMinutes') = 'number'
                        then least(greatest(round((s ->> 'prepMinutes')::numeric)::int, 5), 120) else 20 end
  )
  from (select coalesce((select value from pos_kv where key = 'pos_app_settings' and jsonb_typeof(value) = 'object'),
                        '{}'::jsonb) as s) x
$$;

-- Kafe ma'lumoti (KV pos_cafe_info): manzil, mo'ljal, telefon, ish vaqti, joylashuv. Faqat tekshirilgan qiymatlar
create or replace function public.app_info()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'address', left(coalesce(i ->> 'address', ''), 200),
    'landmark', left(coalesce(i ->> 'landmark', ''), 200),
    'phone', left(regexp_replace(coalesce(i ->> 'phone', ''), '[^0-9+ ()-]', '', 'g'), 30),
    'about', left(coalesce(i ->> 'about', ''), 300),
    'hoursFrom', case when coalesce(i ->> 'hoursFrom', '') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then i ->> 'hoursFrom' end,
    'hoursTo', case when coalesce(i ->> 'hoursTo', '') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then i ->> 'hoursTo' end,
    'lat', case when jsonb_typeof(i -> 'lat') = 'number' and abs((i ->> 'lat')::double precision) <= 90
                     and jsonb_typeof(i -> 'lng') = 'number' and abs((i ->> 'lng')::double precision) <= 180
                then i -> 'lat' end,
    'lng', case when jsonb_typeof(i -> 'lat') = 'number' and abs((i ->> 'lat')::double precision) <= 90
                     and jsonb_typeof(i -> 'lng') = 'number' and abs((i ->> 'lng')::double precision) <= 180
                then i -> 'lng' end
  )
  from (select coalesce((select value from pos_kv where key = 'pos_cafe_info' and jsonb_typeof(value) = 'object'),
                        '{}'::jsonb) as i) x
$$;

-- Kafe vaqti (Toshkent): ish vaqti ichidami. Ish vaqti yozilmagan yoki boshi = oxiri - kun bo'yi ochiq.
-- Tungi ish vaqti (masalan 18:00-02:00) ham to'g'ri
create or replace function public.app_time_open(p_t time, p_info jsonb)
returns boolean
language sql immutable
as $$
  select case
    when p_info ->> 'hoursFrom' is null or p_info ->> 'hoursTo' is null then true
    when (p_info ->> 'hoursFrom')::time = (p_info ->> 'hoursTo')::time then true
    when (p_info ->> 'hoursFrom')::time < (p_info ->> 'hoursTo')::time
      then p_t >= (p_info ->> 'hoursFrom')::time and p_t < (p_info ->> 'hoursTo')::time
    else p_t >= (p_info ->> 'hoursFrom')::time or p_t < (p_info ->> 'hoursTo')::time
  end
$$;

create or replace function public.app_local_now()
returns timestamp
language sql stable
as $$ select now() at time zone 'Asia/Tashkent' $$;

-- Ikki nuqta orasidagi masofa, metr (haversine; qr.sql -> qr_access bilan bir xil)
create or replace function public.app_distance_m(p_lat1 double precision, p_lng1 double precision,
                                                 p_lat2 double precision, p_lng2 double precision)
returns double precision
language sql immutable
as $$
  select 2 * 6371000 * asin(least(1, sqrt(
    power(sin(radians(p_lat2 - p_lat1) / 2), 2) +
    cos(radians(p_lat1)) * cos(radians(p_lat2)) * power(sin(radians(p_lng2 - p_lng1) / 2), 2)
  )))
$$;

-- Telefon raqamining oxirgi 9 raqami (kassada "90 123 45 67", "+998901234567" - bir xil mijoz)
create or replace function public.app_phone9(p_phone text)
returns text
language sql immutable
as $$ select right(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), 9) $$;

-- Mijozga ko'rsatiladigan taom qatorlari (chekdagi xizmat maydonlari, oshxona belgilari berilmaydi)
create or replace function public.app_public_items(p_items jsonb)
returns jsonb
language sql immutable
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'name', left(coalesce(it ->> 'name', ''), 120),
           'quantity', case when jsonb_typeof(coalesce(it -> 'quantity', it -> 'qty')) = 'number'
                            then coalesce(it -> 'quantity', it -> 'qty') else '1'::jsonb end,
           'price', case when jsonb_typeof(it -> 'price') = 'number' then it -> 'price' else '0'::jsonb end,
           'note', left(coalesce(it ->> 'note', ''), 200)
         )), '[]'::jsonb)
    from jsonb_array_elements(case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end) it
   where jsonb_typeof(it) = 'object'
$$;

-- Tasdiqlangan mijoz: { phone, name, ref, masked } yoki null (p_ctx: { cs: id, cst: maxfiy kalit } - phone.sql)
create or replace function public.app_customer(p_ctx jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_id     text;
  v_secret text;
  v_phone  text;
  v_name   text;
  v_ref    text;
begin
  if p_ctx is null or jsonb_typeof(p_ctx) <> 'object' then
    return null;
  end if;
  v_id := p_ctx ->> 'cs';
  v_secret := p_ctx ->> 'cst';
  if coalesce(v_id, '') !~ '^[0-9a-f]{32}$' or coalesce(v_secret, '') !~ '^[0-9a-f]{64}$' then
    return null;
  end if;
  select phone, first_name into v_phone, v_name from pos_phone_sessions
   where id = v_id and secret_hash = cust_secret_hash(v_secret) and status = 'verified' and expires_at > now();
  if v_phone is null then
    return null;
  end if;
  select ref into v_ref from pos_customer_phones where phone = v_phone;
  if v_ref is null then
    insert into pos_customer_phones (phone, first_name) values (v_phone, v_name)
    on conflict (phone) do update set ref = coalesce(pos_customer_phones.ref, excluded.ref)
    returning ref into v_ref;
  end if;
  return jsonb_build_object('phone', v_phone, 'name', left(coalesce(v_name, ''), 64), 'ref', v_ref,
                            'masked', cust_phone_mask(v_phone));
end;
$$;

-- Menyu (qr.sql -> qr_menu bilan bir xil maydonlar: faqat sotuvdagi taomlar)
create or replace function public.app_menu_json()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', r.data -> 'id',
           'name', r.data -> 'name',
           'category', r.data -> 'category',
           'variants', coalesce(r.data -> 'variants', '[]'::jsonb),
           'price', r.data -> 'price',
           'description', r.data -> 'description',
           'images', coalesce((
             select jsonb_agg(jsonb_build_object('id', e -> 'id', 'src', e -> 'src'))
               from jsonb_array_elements(
                      case when jsonb_typeof(r.data -> 'images') = 'array' then r.data -> 'images' else '[]'::jsonb end
                    ) e
              where jsonb_typeof(e) = 'object'
           ), '[]'::jsonb),
           'thumb', r.data -> 'thumb',
           'is_available', true
         ) order by r.created_at), '[]'::jsonb)
    from pos_records r
   where r.collection = 'pos_menu'
     and not r.deleted
     and coalesce(r.data ->> 'is_available', 'true') <> 'false'
$$;

-- Ommabop taomlar: oxirgi 30 kunda eng ko'p sotilgan 8 ta taom id si (summa va kim olgani berilmaydi)
create or replace function public.app_popular_ids()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(id), '[]'::jsonb)
    from (
      select it ->> 'id' as id,
             sum(case when (coalesce(it ->> 'quantity', it ->> 'qty', '1')) ~ '^[0-9]{1,4}(\.[0-9]+)?$'
                      then (coalesce(it ->> 'quantity', it ->> 'qty', '1'))::numeric else 1 end) as n
        from pos_records o,
             jsonb_array_elements(case when jsonb_typeof(o.data -> 'items') = 'array' then o.data -> 'items' else '[]'::jsonb end) it
       where o.collection = 'pos_orders' and not o.deleted
         and o.updated_at > now() - interval '30 days'
         and coalesce(o.data ->> 'status', '') in ('To''langan', 'Qarz')
         and jsonb_typeof(it) = 'object' and coalesce(it ->> 'id', '') <> ''
         and coalesce(it ->> 'isDeliveryFee', '') <> 'true'
       group by 1
       order by 2 desc
       limit 8
    ) s
$$;

-- Savatdagi taomlar narxi SERVERDA (qr.sql -> qr_submit_order bilan bir xil qoida). Natija: { items, subTotal }
create or replace function public.app_price_items(p_items jsonb, p_prefix text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_item     jsonb;
  v_menu     jsonb;
  v_variants jsonb;
  v_variant  jsonb;
  v_qty      int;
  v_price    numeric;
  v_name     text;
  v_items    jsonb := '[]'::jsonb;
  v_sub      numeric := 0;
  v_idx      int := 0;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 30 then
    raise exception 'Savat noto''g''ri (1 dan 30 tagacha taom)';
  end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_idx := v_idx + 1;
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Savat noto''g''ri';
    end if;
    v_qty := case when (v_item ->> 'quantity') ~ '^[0-9]{1,3}$'
                  then least(greatest((v_item ->> 'quantity')::int, 1), 20) else 1 end;
    v_menu := null;
    select r.data into v_menu from pos_records r
     where r.collection = 'pos_menu' and not r.deleted
       and r.id = v_item ->> 'menu_id'
       and coalesce(r.data ->> 'is_available', 'true') <> 'false';
    if v_menu is null then
      raise exception 'Taom topilmadi yoki tugagan. Menyuni yangilang';
    end if;
    v_variants := coalesce(v_menu -> 'variants', '[]'::jsonb);
    v_variant := null;
    if jsonb_typeof(v_variants) = 'array' and jsonb_array_length(v_variants) > 0 then
      if jsonb_array_length(v_variants) = 1 and coalesce(v_item ->> 'variant_name', '') = '' then
        v_variant := v_variants -> 0;
      else
        select v into v_variant from jsonb_array_elements(v_variants) v
         where v ->> 'name' = v_item ->> 'variant_name' limit 1;
      end if;
      if v_variant is null then
        raise exception 'Menyu o''zgargan. Sahifani yangilang';
      end if;
      v_price := coalesce((v_variant ->> 'price')::numeric, 0);
      v_name := case when jsonb_array_length(v_variants) > 1
                     then (v_menu ->> 'name') || ' (' || (v_variant ->> 'name') || ')'
                     else v_menu ->> 'name' end;
    else
      v_price := coalesce((v_menu ->> 'price')::numeric, 0);
      v_name := v_menu ->> 'name';
    end if;
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'cartItemId', p_prefix || '_' || v_idx,
      'id', v_menu -> 'id',
      'name', v_name,
      'baseName', v_menu ->> 'name',
      'variantName', coalesce(v_variant ->> 'name', '1 porsiya'),
      'price', v_price,
      'quantity', v_qty,
      'note', left(coalesce(v_item ->> 'note', ''), 200),
      'category', v_menu ->> 'category'
    ));
    v_sub := v_sub + v_price * v_qty;
  end loop;
  return jsonb_build_object('items', v_items, 'subTotal', v_sub);
end;
$$;

-- ---------- Mijozga ochiq funksiyalar ----------

-- 1) Bosh sahifa va menyu: kafe ma'lumoti, sozlamalar (faqat kerakli qismi), menyu, ommabop taomlar
create or replace function public.app_home()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_info jsonb := app_info();
  v_set  jsonb := app_settings();
begin
  return jsonb_build_object(
    'ok', true,
    'version', 1,
    'now', floor(extract(epoch from now()) * 1000),
    'cafe_name', (select value from pos_kv where key = 'pos_cafe_name'),
    'info', v_info,
    'openNow', app_time_open(app_local_now()::time, v_info),
    'settings', jsonb_build_object(
      'orders', v_set -> 'orders',
      'bookings', v_set -> 'bookings',
      'radiusKm', v_set -> 'radiusKm',
      'bookingDays', v_set -> 'bookingDays',
      'maxGuests', v_set -> 'maxGuests',
      'prepMinutes', v_set -> 'prepMinutes'
    ),
    'categories', (select value from pos_kv where key = 'pos_categories'),
    'menu', app_menu_json(),
    'popular', app_popular_ids()
  );
end;
$$;

-- 2) Olib ketish buyurtmasi (faqat tasdiqlangan raqam bilan). Xodim QR so'rovlari ro'yxatida qabul qiladi.
--    p_ctx: { cs, cst: telefon tasdig'i, pickup: 'asap' | 'HH:MM', lat, lng, acc: joylashuv (radius yoqilgan bo'lsa) }
create or replace function public.app_submit_order(p_items jsonb, p_note text default '', p_ctx jsonb default '{}'::jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_ctx    jsonb := case when jsonb_typeof(p_ctx) = 'object' then p_ctx else '{}'::jsonb end;
  v_set    jsonb := app_settings();
  v_info   jsonb := app_info();
  v_cust   jsonb;
  v_ref    text;
  v_n      int;
  v_radius double precision;
  v_lat    double precision;
  v_lng    double precision;
  v_acc    double precision := 0;
  v_dist   double precision;
  v_pick   text := coalesce(v_ctx ->> 'pickup', 'asap');
  v_prep   int := (v_set ->> 'prepMinutes')::int;
  v_at     timestamptz;
  v_asap   boolean := true;
  v_now_ms bigint := floor(extract(epoch from clock_timestamp()) * 1000);
  v_id     text;
  v_priced jsonb;
begin
  if not coalesce((v_set ->> 'orders')::boolean, false) then
    raise exception using message = 'Ilova orqali buyurtma hozircha o''chiq. Kafega keling yoki qo''ng''iroq qiling', hint = 'off';
  end if;
  v_cust := app_customer(v_ctx);
  if v_cust is null then
    raise exception using message = 'Buyurtma uchun telefon raqamingizni Telegram orqali tasdiqlang', hint = 'phone';
  end if;
  v_ref := v_cust ->> 'ref';

  if not app_time_open(app_local_now()::time, v_info) then
    raise exception using message = format('Kafe hozir yopiq. Ish vaqti: %s - %s', v_info ->> 'hoursFrom', v_info ->> 'hoursTo'),
                          hint = 'closed';
  end if;

  -- Ixtiyoriy: buyurtma faqat kafedan N km ichida (hazil buyurtmadan qo'shimcha himoya)
  v_radius := (v_set ->> 'radiusKm')::double precision * 1000;
  if v_radius > 0 and v_info ->> 'lat' is not null then
    if coalesce(jsonb_typeof(v_ctx -> 'lat'), '') <> 'number' or coalesce(jsonb_typeof(v_ctx -> 'lng'), '') <> 'number' then
      raise exception using message = 'Buyurtma uchun telefon joylashuviga (GPS) ruxsat bering', hint = 'geo';
    end if;
    v_lat := (v_ctx ->> 'lat')::double precision;
    v_lng := (v_ctx ->> 'lng')::double precision;
    if coalesce(jsonb_typeof(v_ctx -> 'acc'), '') = 'number' then
      v_acc := least(greatest((v_ctx ->> 'acc')::double precision, 0), 500);
    end if;
    v_dist := app_distance_m((v_info ->> 'lat')::double precision, (v_info ->> 'lng')::double precision, v_lat, v_lng);
    if coalesce(v_dist - v_acc > v_radius, true) then
      raise exception using hint = 'far', message = format(
        'Siz kafedan taxminan %s km uzoqdasiz. Ilova orqali buyurtma kafedan %s km ichida qabul qilinadi',
        round((v_dist / 1000)::numeric, 1), round((v_radius / 1000)::numeric, 1));
    end if;
  end if;

  -- Olib ketish vaqti: 'asap' (taxminan prepMinutes daqiqada) yoki bugun/tunda 'HH:MM'
  if v_pick = 'asap' or v_pick = '' then
    v_at := now() + make_interval(mins => v_prep);
  elsif v_pick ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
    v_asap := false;
    v_at := (app_local_now()::date + v_pick::time) at time zone 'Asia/Tashkent';
    if v_at < now() - interval '1 minute' then
      v_at := v_at + interval '1 day'; -- yarim tundan keyingi vaqt
    end if;
    if v_at < now() + make_interval(mins => least(v_prep, 15)) or v_at > now() + interval '12 hours' then
      raise exception using message = 'Olib ketish vaqtini qayta tanlang', hint = 'pickup';
    end if;
    if not app_time_open(v_pick::time, v_info) then
      raise exception using message = format('Bu vaqtda kafe yopiq. Ish vaqti: %s - %s', v_info ->> 'hoursFrom', v_info ->> 'hoursTo'),
                            hint = 'pickup';
    end if;
  else
    raise exception using message = 'Olib ketish vaqtini qayta tanlang', hint = 'pickup';
  end if;

  -- Cheklovlar
  select count(*) into v_n from pos_records
   where collection = 'pos_qr_requests' and not deleted and data ->> 'source' = 'app'
     and data -> 'customer' ->> 'ref' = v_ref and data ->> 'status' = 'pending'
     and created_at > now() - interval '3 hours';
  if v_n >= 2 then
    raise exception using message = 'Oldingi buyurtmangiz hali tasdiqlanmadi. Kafe ko''rib chiqishini kuting', hint = 'rate';
  end if;
  select count(*) into v_n from pos_records
   where collection = 'pos_qr_requests' and data ->> 'source' = 'app'
     and data -> 'customer' ->> 'ref' = v_ref and created_at > now() - interval '10 minutes';
  if v_n >= 5 then
    raise exception using message = 'Juda ko''p buyurtma. 10 daqiqadan keyin qayta urinib ko''ring', hint = 'rate';
  end if;
  select count(*) into v_n from pos_records
   where collection = 'pos_qr_requests' and created_at > now() - interval '1 minute';
  if v_n >= 60 then
    raise exception using message = 'Hozir buyurtmalar juda ko''p. Birozdan keyin qayta urinib ko''ring', hint = 'rate';
  end if;

  v_priced := app_price_items(p_items, 'app_' || v_now_ms);
  v_id := 'app_' || v_now_ms || '_' || substr(md5(random()::text), 1, 8);
  insert into pos_records (collection, id, data, updated_by)
  values ('pos_qr_requests', v_id, jsonb_build_object(
    'id', v_id,
    'source', 'app',
    'orderType', 'takeaway',
    'table', 'Olib ketish',
    'items', v_priced -> 'items',
    'subTotal', v_priced -> 'subTotal',
    'note', left(coalesce(p_note, ''), 300),
    'status', 'pending',
    'createdAt', v_now_ms,
    'time', to_char(now() at time zone 'Asia/Tashkent', 'HH24:MI'),
    'pickup', jsonb_build_object('asap', v_asap, 'at', floor(extract(epoch from v_at) * 1000),
                                 'time', to_char(v_at at time zone 'Asia/Tashkent', 'HH24:MI')),
    'customer', jsonb_build_object('name', v_cust ->> 'name', 'phoneMasked', v_cust ->> 'masked',
                                   'verified', 'telegram', 'ref', v_ref)
  ), 'app');

  return jsonb_build_object('ok', true, 'id', v_id, 'items', v_priced -> 'items', 'subTotal', v_priced -> 'subTotal',
                            'pickup', jsonb_build_object('asap', v_asap, 'at', floor(extract(epoch from v_at) * 1000),
                                                         'time', to_char(v_at at time zone 'Asia/Tashkent', 'HH24:MI')));
end;
$$;

-- 3) Profil va bonus: tasdiqlangan raqam, kassadagi mijoz kartasi (bonus, jami xarid, tashriflar)
create or replace function public.app_profile(p_ctx jsonb default '{}'::jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_cust jsonb := app_customer(p_ctx);
  v_9    text;
  v_c    jsonb;
begin
  if v_cust is null then
    return jsonb_build_object('ok', false, 'reason', 'phone');
  end if;
  v_9 := app_phone9(v_cust ->> 'phone');
  if length(v_9) = 9 then
    select data into v_c from pos_records
     where collection = 'pos_customers' and not deleted and app_phone9(data ->> 'phone') = v_9
     order by updated_at desc
     limit 1;
  end if;
  return jsonb_build_object(
    'ok', true,
    'phone', v_cust ->> 'phone',
    'name', v_cust ->> 'name',
    'customer', case when v_c is null then null else jsonb_build_object(
      'name', left(coalesce(v_c ->> 'name', ''), 64),
      'bonusBalance', case when jsonb_typeof(v_c -> 'bonusBalance') = 'number' then v_c -> 'bonusBalance' else '0'::jsonb end,
      'totalSpent', case when jsonb_typeof(v_c -> 'totalSpent') = 'number' then v_c -> 'totalSpent' else '0'::jsonb end,
      'visitsCount', case when jsonb_typeof(v_c -> 'visitsCount') = 'number' then v_c -> 'visitsCount' else '0'::jsonb end,
      'lastVisit', left(coalesce(v_c ->> 'lastVisit', ''), 40)
    ) end
  );
end;
$$;

-- 4) Buyurtmalar tarixi: ilova va QR-menyudan berilgan so'rovlar (90 kun) va kassada shu raqam bilan
--    yopilgan cheklar (180 kun, bonus bilan). Stoldagi QR-buyurtmada chekning umumiy summasi berilmaydi
--    (stolda boshqalar ham buyurtma bergan bo'lishi mumkin) - faqat o'z taomlari
create or replace function public.app_history(p_ctx jsonb default '{}'::jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_cust jsonb := app_customer(p_ctx);
  v_ref  text;
  v_9    text;
  v_req  jsonb := '[]'::jsonb;
  v_ord  jsonb := '[]'::jsonb;
begin
  if v_cust is null then
    raise exception using message = 'Tarixni ko''rish uchun telefon raqamingizni tasdiqlang', hint = 'phone';
  end if;
  v_ref := v_cust ->> 'ref';
  v_9 := app_phone9(v_cust ->> 'phone');

  select coalesce(jsonb_agg(x), '[]'::jsonb) into v_req from (
    select jsonb_build_object(
             'id', r.id,
             'source', coalesce(r.data ->> 'source', 'qr'),
             'table', r.data -> 'table',
             'createdAt', r.data -> 'createdAt',
             'time', r.data -> 'time',
             'items', app_public_items(r.data -> 'items'),
             'subTotal', r.data -> 'subTotal',
             'status', r.data -> 'status',
             'pickup', r.data -> 'pickup',
             'order', o.info
           ) as x
      from pos_records r
      left join lateral (
        select jsonb_build_object(
                 'id', z.id,
                 'status', z.data ->> 'status',
                 'closed', z.deleted or coalesce(z.data ->> 'status', '') in ('To''langan', 'Qarz', 'Arxiv'),
                 'takeawayNo', z.data -> 'takeawayNo',
                 'total', case when r.data ->> 'source' = 'app' then coalesce(z.data -> 'total', z.data -> 'finalTotal') end,
                 'earnedBonus', case when r.data ->> 'source' = 'app' then z.data -> 'earnedBonus' end
               ) as info
          from pos_records z
         where coalesce(r.data ->> 'orderId', '') <> ''
           and z.collection = 'pos_orders' and z.id = r.data ->> 'orderId'
         limit 1
      ) o on true
     where r.collection = 'pos_qr_requests' and not r.deleted
       and r.data -> 'customer' ->> 'ref' = v_ref
       and r.created_at > now() - interval '90 days'
     order by r.created_at desc
     limit 50
  ) s;

  if length(v_9) = 9 then
    select coalesce(jsonb_agg(x), '[]'::jsonb) into v_ord from (
      select jsonb_build_object(
               'id', o.id,
               'table', o.data -> 'table',
               'takeawayNo', o.data -> 'takeawayNo',
               'createdAt', o.data -> 'createdAt',
               'closedAt', coalesce(o.data -> 'closedAtMs', o.data -> 'createdAt'),
               'status', o.data -> 'status',
               'total', coalesce(o.data -> 'total', o.data -> 'finalTotal'),
               'earnedBonus', o.data -> 'earnedBonus',
               'usedBonus', o.data -> 'usedBonus',
               'items', app_public_items(o.data -> 'items')
             ) as x
        from pos_records o
       where o.collection = 'pos_orders' and not o.deleted
         and coalesce(o.data ->> 'status', '') in ('To''langan', 'Qarz')
         and o.updated_at > now() - interval '180 days'
         and app_phone9(o.data ->> 'customerPhone') = v_9
       order by o.updated_at desc
       limit 50
    ) s;
  end if;

  return jsonb_build_object('ok', true, 'requests', v_req, 'orders', v_ord);
end;
$$;

-- 5) Stol bron qilish (faqat tasdiqlangan raqam bilan). Xodim tasdiqlaydi (pos_bookings, BookingsPanel.jsx).
--    p_date: 'YYYY-MM-DD', p_time: 'HH:MM' (kafe vaqti), p_guests: mehmonlar soni
create or replace function public.app_book(p_date text, p_time text, p_guests int, p_note text default '',
                                           p_ctx jsonb default '{}'::jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_set    jsonb := app_settings();
  v_info   jsonb := app_info();
  v_cust   jsonb;
  v_ref    text;
  v_at     timestamptz;
  v_n      int;
  v_now_ms bigint := floor(extract(epoch from clock_timestamp()) * 1000);
  v_id     text;
  v_rec    jsonb;
begin
  if not coalesce((v_set ->> 'bookings')::boolean, false) then
    raise exception using message = 'Ilova orqali bron qilish hozircha o''chiq. Kafega qo''ng''iroq qiling', hint = 'off';
  end if;
  v_cust := app_customer(p_ctx);
  if v_cust is null then
    raise exception using message = 'Bron qilish uchun telefon raqamingizni Telegram orqali tasdiqlang', hint = 'phone';
  end if;
  v_ref := v_cust ->> 'ref';

  if coalesce(p_date, '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
     or coalesce(p_time, '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
    raise exception using message = 'Sana yoki vaqt noto''g''ri', hint = 'date';
  end if;
  begin
    v_at := (p_date::date + p_time::time) at time zone 'Asia/Tashkent';
  exception when others then
    raise exception using message = 'Sana yoki vaqt noto''g''ri', hint = 'date';
  end;
  if v_at < now() + interval '30 minutes' then
    raise exception using message = 'Bron kamida 30 daqiqa oldin qilinadi. Boshqa vaqtni tanlang', hint = 'date';
  end if;
  if v_at > now() + make_interval(days => (v_set ->> 'bookingDays')::int) then
    raise exception using message = format('Bron ko''pi bilan %s kun oldin qilinadi', v_set ->> 'bookingDays'), hint = 'date';
  end if;
  if not app_time_open(p_time::time, v_info) then
    raise exception using message = format('Bu vaqtda kafe yopiq. Ish vaqti: %s - %s', v_info ->> 'hoursFrom', v_info ->> 'hoursTo'),
                          hint = 'date';
  end if;
  if p_guests is null or p_guests < 1 or p_guests > (v_set ->> 'maxGuests')::int then
    raise exception using message = format('Mehmonlar soni 1 dan %s gacha. Katta tadbir uchun kafega qo''ng''iroq qiling',
                                           v_set ->> 'maxGuests'), hint = 'guests';
  end if;

  select count(*) into v_n from pos_records
   where collection = 'pos_bookings' and not deleted and data -> 'customer' ->> 'ref' = v_ref
     and data ->> 'status' in ('pending', 'confirmed')
     and case when jsonb_typeof(data -> 'at') = 'number' then (data ->> 'at')::numeric else 0 end
         > floor(extract(epoch from now()) * 1000);
  if v_n >= 3 then
    raise exception using message = 'Sizda 3 ta faol bron bor. Keraksizini bekor qilib, qayta urinib ko''ring', hint = 'rate';
  end if;
  select count(*) into v_n from pos_records
   where collection = 'pos_bookings' and data -> 'customer' ->> 'ref' = v_ref
     and created_at > now() - interval '1 day';
  if v_n >= 5 then
    raise exception using message = 'Bugun juda ko''p bron qildingiz. Ertaga qayta urinib ko''ring', hint = 'rate';
  end if;
  select count(*) into v_n from pos_records
   where collection = 'pos_bookings' and created_at > now() - interval '1 minute';
  if v_n >= 30 then
    raise exception using message = 'Hozir so''rovlar juda ko''p. Birozdan keyin qayta urinib ko''ring', hint = 'rate';
  end if;

  v_id := 'bk_' || v_now_ms || '_' || substr(md5(random()::text), 1, 8);
  v_rec := jsonb_build_object(
    'id', v_id,
    'source', 'app',
    'date', p_date,
    'time', p_time,
    'at', floor(extract(epoch from v_at) * 1000),
    'guests', p_guests,
    'note', left(coalesce(p_note, ''), 200),
    'status', 'pending',
    'createdAt', v_now_ms,
    'customer', jsonb_build_object('name', v_cust ->> 'name', 'phoneMasked', v_cust ->> 'masked',
                                   'verified', 'telegram', 'ref', v_ref)
  );
  insert into pos_records (collection, id, data, updated_by) values ('pos_bookings', v_id, v_rec, 'app');
  return jsonb_build_object('ok', true, 'booking', v_rec - 'customer');
end;
$$;

-- 6) Mening bronlarim (oxirgi 30 kun va kelgusi)
create or replace function public.app_bookings(p_ctx jsonb default '{}'::jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_cust jsonb := app_customer(p_ctx);
  v_list jsonb;
begin
  if v_cust is null then
    raise exception using message = 'Bronlarni ko''rish uchun telefon raqamingizni tasdiqlang', hint = 'phone';
  end if;
  select coalesce(jsonb_agg(x), '[]'::jsonb) into v_list from (
    select jsonb_build_object(
             'id', b.id,
             'date', b.data -> 'date',
             'time', b.data -> 'time',
             'at', b.data -> 'at',
             'guests', b.data -> 'guests',
             'note', b.data -> 'note',
             'status', b.data -> 'status',
             'table', b.data -> 'table',
             'reply', left(coalesce(b.data ->> 'reply', ''), 200),
             'createdAt', b.data -> 'createdAt'
           ) as x
      from pos_records b
     where b.collection = 'pos_bookings' and not b.deleted
       and b.data -> 'customer' ->> 'ref' = v_cust ->> 'ref'
       and b.created_at > now() - interval '60 days'
     order by b.created_at desc
     limit 30
  ) s;
  return jsonb_build_object('ok', true, 'bookings', v_list);
end;
$$;

-- 7) Mijoz o'z bronini bekor qiladi (kutilayotgan yoki tasdiqlangan, vaqti o'tmagan)
create or replace function public.app_cancel_booking(p_id text, p_ctx jsonb default '{}'::jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_cust jsonb := app_customer(p_ctx);
  v_data jsonb;
begin
  if v_cust is null then
    raise exception using message = 'Telefon raqamingizni tasdiqlang', hint = 'phone';
  end if;
  update pos_records
     set data = data || jsonb_build_object('status', 'cancelled', 'cancelledBy', 'customer',
                                           'cancelledAt', floor(extract(epoch from clock_timestamp()) * 1000)),
         updated_by = 'app'
   where collection = 'pos_bookings' and id = p_id and not deleted
     and data -> 'customer' ->> 'ref' = v_cust ->> 'ref'
     and data ->> 'status' in ('pending', 'confirmed')
     and case when jsonb_typeof(data -> 'at') = 'number' then (data ->> 'at')::numeric else 0 end
         > floor(extract(epoch from now()) * 1000)
  returning data into v_data;
  return jsonb_build_object('ok', v_data is not null);
end;
$$;

-- ---------- Xodim uchun ----------

-- 8) Mijozning to'liq raqami (ref bo'yicha): kassada bonus yozish va bron uchun qo'ng'iroq.
--    Faqat ishonchli qurilmada PIN bilan kirgan kassir, "Kassa" huquqli admin yoki Ega (security.sql -> pos_actor)
create or replace function public.app_customer_phone(p_ref text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_actor jsonb := pos_actor();
  v_phone text;
  v_name  text;
begin
  if v_actor is null or not (coalesce(v_actor ->> 'role', '') = 'cashier' or pos_actor_right(v_actor, 'cashier')) then
    return jsonb_build_object('ok', false, 'reason', 'right');
  end if;
  if coalesce(p_ref, '') !~ '^[0-9a-f]{16,40}$' then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  select phone, first_name into v_phone, v_name from pos_customer_phones where ref = p_ref;
  if v_phone is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  return jsonb_build_object('ok', true, 'phone', v_phone, 'name', coalesce(v_name, ''));
end;
$$;

-- ---------- Ruxsatlar ----------
-- Supabase yangi funksiyaga anon ruxsatini o'zi beradi: yordamchilardan hammasidan olinadi
revoke all on function public.app_settings() from public, anon, authenticated;
revoke all on function public.app_info() from public, anon, authenticated;
revoke all on function public.app_time_open(time, jsonb) from public, anon, authenticated;
revoke all on function public.app_local_now() from public, anon, authenticated;
revoke all on function public.app_distance_m(double precision, double precision, double precision, double precision) from public, anon, authenticated;
revoke all on function public.app_phone9(text) from public, anon, authenticated;
revoke all on function public.app_public_items(jsonb) from public, anon, authenticated;
revoke all on function public.app_customer(jsonb) from public, anon, authenticated;
revoke all on function public.app_menu_json() from public, anon, authenticated;
revoke all on function public.app_popular_ids() from public, anon, authenticated;
revoke all on function public.app_price_items(jsonb, text) from public, anon, authenticated;
revoke all on function public.app_home() from public;
revoke all on function public.app_submit_order(jsonb, text, jsonb) from public;
revoke all on function public.app_profile(jsonb) from public;
revoke all on function public.app_history(jsonb) from public;
revoke all on function public.app_book(text, text, int, text, jsonb) from public;
revoke all on function public.app_bookings(jsonb) from public;
revoke all on function public.app_cancel_booking(text, jsonb) from public;
revoke all on function public.app_customer_phone(text) from public, anon;

grant execute on function public.app_home() to anon, authenticated;
grant execute on function public.app_submit_order(jsonb, text, jsonb) to anon, authenticated;
grant execute on function public.app_profile(jsonb) to anon, authenticated;
grant execute on function public.app_history(jsonb) to anon, authenticated;
grant execute on function public.app_book(text, text, int, text, jsonb) to anon, authenticated;
grant execute on function public.app_bookings(jsonb) to anon, authenticated;
grant execute on function public.app_cancel_booking(text, jsonb) to anon, authenticated;
grant execute on function public.app_customer_phone(text) to authenticated;

-- Supabase API (PostgREST) yangi funksiyalarni darhol ko'rsin
notify pgrst, 'reload schema';
