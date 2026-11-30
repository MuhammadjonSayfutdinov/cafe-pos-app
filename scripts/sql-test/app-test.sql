-- Mijoz ilovasi sinovi (supabase/app.sql). Ishga tushirish: scripts/sql-test/run.sh (phone-test dan keyin)
\set ON_ERROR_STOP 1
create or replace function pg_temp.check(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAIL: %', p_msg; end if;
  raise notice 'ok: %', p_msg;
end $$;
-- Xato kutiladi: hint qaytadi (xato bo'lmasa FAIL)
create or replace function pg_temp.hint_of(p_sql text) returns text language plpgsql as $$
declare v_hint text;
begin
  execute p_sql;
  return 'NO_ERROR';
exception when others then
  get stacked diagnostics v_hint = pg_exception_hint;
  return coalesce(nullif(v_hint, ''), 'ERR:' || sqlerrm);
end $$;
grant execute on function pg_temp.hint_of(text) to anon, authenticated;
create temp table a (k text primary key, v jsonb);
grant all on a to anon, authenticated, service_role;
reset role;
select set_config('request.headers', '', false);
select set_config('request.jwt.claims', '', false);

-- Tayyorlov: menyu, stol, tasdiqlangan ikki mijoz (phone.sql orqali)
insert into pos_records (collection, id, data) values
  ('pos_menu', 'am1', '{"id":"am1","name":"Lag''mon","category":"Issiq","price":30000,"is_available":true}'),
  ('pos_menu', 'am2', '{"id":"am2","name":"Choy","category":"Ichimlik","variants":[{"name":"Kichik","price":3000},{"name":"Katta","price":5000}]}'),
  ('pos_menu', 'am3', '{"id":"am3","name":"Tugagan","price":1000,"is_available":false,"recipe":[{"inventoryId":"x","qty":1}],"costPrice":500}')
on conflict do nothing;
insert into pos_kv (key, value) values ('pos_tables', '["5-Stol","Olib ketish"]') on conflict (key) do update set value = excluded.value;
delete from pos_kv where key in ('pos_app_settings', 'pos_cafe_info');
set role service_role;
select tg_bot_save('kafe_test_bot');
reset role;
set role anon;
insert into a values ('s1', cust_phone_start()), ('s2', cust_phone_start());
reset role;
set role service_role;
select tg_phone_bind((select v ->> 'id' from a where k = 's1'), 501, 501, 'Vali');
select tg_phone_confirm(501, '998935554433', 'Vali', 'vali');
select tg_phone_bind((select v ->> 'id' from a where k = 's2'), 502, 502, 'Gani');
select tg_phone_confirm(502, '998946667788', 'Gani', '');
reset role;
insert into a select 'c1', jsonb_build_object('cs', v ->> 'id', 'cst', v ->> 'secret') from a where k = 's1';
insert into a select 'c2', jsonb_build_object('cs', v ->> 'id', 'cst', v ->> 'secret') from a where k = 's2';
insert into a values ('bad', jsonb_build_object('cs', repeat('a', 32), 'cst', repeat('b', 64)));
select pg_temp.check((select ref ~ '^[0-9a-f]{32}$' from pos_customer_phones where phone = '+998935554433'), 'tasdiqlangan mijozda tasodifiy ref');

-- ---------- 1. Yopiq yordamchilar ----------
set role anon;
do $$ begin
  perform app_customer('{}'::jsonb);
  raise exception 'FAIL: anon app_customer';
exception when insufficient_privilege then raise notice 'ok: app_customer yopiq';
end $$;
do $$ begin
  perform app_price_items('[]'::jsonb, 'x');
  raise exception 'FAIL: anon app_price_items';
exception when insufficient_privilege then raise notice 'ok: app_price_items yopiq';
end $$;
do $$ begin
  perform app_customer_phone(repeat('a', 32));
  raise exception 'FAIL: anon app_customer_phone';
exception when insufficient_privilege then raise notice 'ok: anon mijoz raqamini ololmaydi';
end $$;
do $$ begin
  perform 1 from pos_customer_phones;
  raise exception 'FAIL: anon pos_customer_phones o''qidi';
exception when insufficient_privilege then raise notice 'ok: mijoz raqamlari jadvali yopiq';
end $$;

-- ---------- 2. Bosh sahifa ----------
insert into a values ('home', app_home());
select pg_temp.check((select (v ->> 'ok')::boolean and v -> 'settings' ->> 'orders' = 'false' and v -> 'settings' ->> 'bookings' = 'false' from a where k = 'home'),
  'standart: buyurtma va bron o''chiq');
select pg_temp.check((select jsonb_array_length(v -> 'menu') >= 2 and v::text not like '%Tugagan%' from a where k = 'home'), 'menyuda faqat sotuvdagi taom');
select pg_temp.check((select v::text not like '%recipe%' and v::text not like '%costPrice%' and v::text not like '%pinHash%' from a where k = 'home'), 'menyuda retsept, tannarx, sir yo''q');
select pg_temp.check((select (v ->> 'openNow')::boolean from a where k = 'home'), 'ish vaqti yozilmagan - ochiq');

-- ---------- 3. Olib ketish buyurtmasi ----------
select pg_temp.check(pg_temp.hint_of($q$select app_submit_order('[{"menu_id":"am1","quantity":1}]', '', '{}')$q$) = 'off', 'o''chiq bo''lsa buyurtma yo''q');
reset role;
insert into pos_kv (key, value) values ('pos_app_settings', '{"orders":true,"bookings":true,"radiusKm":0,"maxGuests":10,"bookingDays":7}');
set role anon;
select pg_temp.check(pg_temp.hint_of($q$select app_submit_order('[{"menu_id":"am1","quantity":1}]', '', '{}')$q$) = 'phone', 'raqamsiz buyurtma yo''q');
select pg_temp.check(pg_temp.hint_of(format($q$select app_submit_order('[{"menu_id":"am1","quantity":1}]', '', %L)$q$, (select v from a where k = 'bad'))) = 'phone',
  'soxta kalit bilan buyurtma yo''q');
insert into a select 'o1', app_submit_order('[{"menu_id":"am1","quantity":2,"price":1},{"menu_id":"am2","variant_name":"Katta","quantity":1}]', 'Tezroq', v)
  from a where k = 'c1';
select pg_temp.check((select (v ->> 'subTotal')::numeric = 65000 from a where k = 'o1'), 'narx serverda: 2x30000 + 5000 (telefon narxi e''tiborsiz)');
select pg_temp.check(pg_temp.hint_of(format($q$select app_submit_order('[{"menu_id":"am3","quantity":1}]', '', %L)$q$, (select v from a where k = 'c1'))) like 'ERR:Taom topilmadi%',
  'tugagan taom buyurtma qilinmaydi');
select pg_temp.check(pg_temp.hint_of(format($q$select app_submit_order('[{"menu_id":"am1","quantity":1}]', '', %L)$q$, (select v || '{"pickup":"25:00"}' from a where k = 'c1'))) = 'pickup',
  'noto''g''ri olib ketish vaqti');
reset role;
select pg_temp.check((select data ->> 'source' = 'app' and data ->> 'table' = 'Olib ketish' and data ->> 'status' = 'pending'
                             and data -> 'customer' ->> 'phoneMasked' = '+998 93 *** ** 33'
                             and data -> 'customer' ->> 'ref' = (select ref from pos_customer_phones where phone = '+998935554433')
                             and data::text not like '%5554433%'
                             and (data -> 'pickup' ->> 'asap')::boolean
                        from pos_records where collection = 'pos_qr_requests' and id = (select v ->> 'id' from a where k = 'o1')),
  'so''rov: olib ketish, yashirin raqam va ref (to''liq raqam yo''q)');
set role anon;
insert into a select 'o2', app_submit_order('[{"menu_id":"am1","quantity":1}]', '', v) from a where k = 'c1';
select pg_temp.check(pg_temp.hint_of(format($q$select app_submit_order('[{"menu_id":"am1","quantity":1}]', '', %L)$q$, (select v from a where k = 'c1'))) = 'rate',
  'tasdiqlanmagan 2 ta buyurtmadan keyin cheklov');
-- Boshqa mijoz cheklovga tushmaydi
insert into a select 'o3', app_submit_order('[{"menu_id":"am1","quantity":1}]', '', v) from a where k = 'c2';
select pg_temp.check((select (v ->> 'ok')::boolean from a where k = 'o3'), 'boshqa mijoz buyurtma bera oladi');
-- QR-menyuning "Olib ketish" stoli ilova so'rovlari bilan to'lib qolmaydi (qr.sql cheklovi faqat QR so'rovlarini sanaydi)
reset role;
insert into pos_records (collection, id, data) select 'pos_qr_requests', 'app_fake_' || g,
  jsonb_build_object('id', 'app_fake_' || g, 'source', 'app', 'table', 'Olib ketish', 'status', 'pending') from generate_series(1, 4) g;
set role anon;
select pg_temp.check((qr_submit_order('Olib ketish', '[{"menu_id":"am1","quantity":1}]', '', '{}') ->> 'ok')::boolean,
  'QR "Olib ketish" stoli ilova so''rovlari bilan to''lmaydi');
reset role;
delete from pos_records where collection = 'pos_qr_requests' and id like 'app_fake_%';

-- Ish vaqti: hozir yopiq (2-3 soatdan keyin ochiladi)
update pos_records set data = data || '{"status":"accepted"}' where collection = 'pos_qr_requests' and data ->> 'source' = 'app';
insert into pos_kv (key, value) values ('pos_cafe_info', jsonb_build_object(
  'address', 'Toshkent, Chilonzor 1', 'phone', '+998 71 200-00-00 <script>',
  'hoursFrom', to_char(app_local_now() + interval '2 hours', 'HH24:MI'),
  'hoursTo', to_char(app_local_now() + interval '3 hours', 'HH24:MI'),
  'lat', 41.3, 'lng', 69.24))
on conflict (key) do update set value = excluded.value;
set role anon;
select pg_temp.check(not (app_home() ->> 'openNow')::boolean, 'ish vaqtidan tashqari - yopiq');
select pg_temp.check(app_home() -> 'info' ->> 'phone' = '+998 71 200-00-00 ', 'kafe telefonidan begona belgilar olib tashlanadi');
select pg_temp.check(pg_temp.hint_of(format($q$select app_submit_order('[{"menu_id":"am1","quantity":1}]', '', %L)$q$, (select v from a where k = 'c1'))) = 'closed',
  'yopiq paytda buyurtma yo''q');
reset role;
-- Tungi ish vaqti (hozir ichida): 1 soat oldin ochilgan, 1 soatdan keyin yopiladi
update pos_kv set value = value || jsonb_build_object(
  'hoursFrom', to_char(app_local_now() - interval '1 hour', 'HH24:MI'),
  'hoursTo', to_char(app_local_now() + interval '1 hour', 'HH24:MI')) where key = 'pos_cafe_info';
select pg_temp.check(app_time_open('23:30', '{"hoursFrom":"18:00","hoursTo":"02:00"}') and app_time_open('01:00', '{"hoursFrom":"18:00","hoursTo":"02:00"}')
  and not app_time_open('12:00', '{"hoursFrom":"18:00","hoursTo":"02:00"}'), 'tungi ish vaqti (18:00-02:00)');

-- Masofa: 5 km ichida
update pos_kv set value = value || '{"radiusKm":5}' where key = 'pos_app_settings';
set role anon;
select pg_temp.check(pg_temp.hint_of(format($q$select app_submit_order('[{"menu_id":"am1","quantity":1}]', '', %L)$q$, (select v from a where k = 'c1'))) = 'geo',
  'radius yoqilgan: joylashuvsiz buyurtma yo''q');
select pg_temp.check(pg_temp.hint_of(format($q$select app_submit_order('[{"menu_id":"am1","quantity":1}]', '', %L)$q$, (select v || '{"lat":39.65,"lng":66.96,"acc":20}' from a where k = 'c1'))) = 'far',
  'uzoqdan (Samarqand) buyurtma yo''q');
insert into a select 'o4', app_submit_order('[{"menu_id":"am1","quantity":1}]', '', v || '{"lat":41.31,"lng":69.25,"acc":30}') from a where k = 'c1';
select pg_temp.check((select (v ->> 'ok')::boolean from a where k = 'o4'), 'kafe yaqinidan buyurtma o''tadi');
reset role;
update pos_kv set value = value || '{"radiusKm":0}' where key = 'pos_app_settings';

-- ---------- 4. Profil va bonus ----------
set role anon;
select pg_temp.check((select app_profile(v) -> 'customer' = 'null'::jsonb and app_profile(v) ->> 'phone' = '+998935554433' from a where k = 'c1'),
  'profil: kassada kartasi yo''q');
select pg_temp.check(app_profile((select v from a where k = 'bad')) ->> 'reason' = 'phone', 'soxta kalit - profil yo''q');
reset role;
insert into pos_records (collection, id, data) values
  ('pos_customers', 'ac1', '{"id":"ac1","name":"Vali aka","phone":"93 555 44 33","bonusBalance":12500,"totalSpent":640000,"visitsCount":7}'),
  ('pos_customers', 'ac2', '{"id":"ac2","name":"Boshqa","phone":"+998901110000","bonusBalance":99999}');
set role anon;
select pg_temp.check((select (app_profile(v) -> 'customer' ->> 'bonusBalance')::numeric = 12500 from a where k = 'c1'), 'profil: bonus kassadagi kartadan (raqam boshqacha yozilgan)');
select pg_temp.check((select app_profile(v)::text not like '%99999%' from a where k = 'c1'), 'boshqa mijozning bonusi ko''rinmaydi');

-- ---------- 5. Tarix ----------
reset role;
insert into pos_records (collection, id, data) values
  ('pos_orders', 'ao1', jsonb_build_object('id', 'ao1', 'table', '5-Stol', 'status', 'To''langan', 'total', 70000, 'earnedBonus', 3500,
     'customerPhone', '+998935554433', 'closedAtMs', 1, 'items', '[{"name":"Osh","quantity":2,"price":35000,"kitchenDoneQty":2}]'::jsonb)),
  ('pos_orders', 'ao2', jsonb_build_object('id', 'ao2', 'table', '5-Stol', 'status', 'To''langan', 'total', 50000, 'customerPhone', '+998901110000', 'items', '[]'::jsonb)),
  ('pos_orders', 'ao3', jsonb_build_object('id', 'ao3', 'table', '5-Stol', 'status', 'Yangi', 'total', 999000,
     'items', '[{"name":"Osh","quantity":1,"price":35000},{"name":"Boshqaning taomi","quantity":1,"price":964000}]'::jsonb));
-- Stoldagi QR-buyurtma (tasdiqlangan raqam bilan) qabul qilingan: chek ao3
insert into pos_records (collection, id, data) values ('pos_qr_requests', 'qr_hist_1', jsonb_build_object(
  'id', 'qr_hist_1', 'table', '5-Stol', 'status', 'accepted', 'orderId', 'ao3', 'createdAt', 2, 'subTotal', 35000,
  'items', '[{"name":"Osh","quantity":1,"price":35000}]'::jsonb,
  'customer', jsonb_build_object('name', 'Vali', 'phoneMasked', '+998 93 *** ** 33', 'verified', 'telegram',
                                 'ref', (select ref from pos_customer_phones where phone = '+998935554433'))));
update pos_records set data = data || '{"orderId":"ao1"}' where collection = 'pos_qr_requests' and id = (select v ->> 'id' from a where k = 'o1');
set role anon;
insert into a select 'h1', app_history(v) from a where k = 'c1';
select pg_temp.check((select jsonb_array_length(v -> 'requests') = 4 from a where k = 'h1'), 'tarix: shu raqamning 4 ta so''rovi (ilova 3 + QR 1)');
select pg_temp.check((select jsonb_array_length(v -> 'orders') = 1 and v -> 'orders' -> 0 ->> 'id' = 'ao1' and (v -> 'orders' -> 0 ->> 'earnedBonus')::int = 3500 from a where k = 'h1'),
  'tarix: kassada shu raqam bilan yopilgan chek va bonusi');
select pg_temp.check((select v::text not like '%Boshqaning taomi%' and v::text not like '%999000%' and v::text not like '%kitchenDoneQty%' from a where k = 'h1'),
  'stoldagi chekning boshqa taomlari va summasi ko''rinmaydi');
select pg_temp.check((select (r -> 'order' ->> 'total')::int = 70000 from a, jsonb_array_elements(v -> 'requests') r where k = 'h1' and r ->> 'id' = (select v ->> 'id' from a where k = 'o1')),
  'ilova buyurtmasida chek summasi bor');
select pg_temp.check((select jsonb_array_length(app_history(v) -> 'requests') = 1 and jsonb_array_length(app_history(v) -> 'orders') = 0 from a where k = 'c2'),
  'boshqa mijoz faqat o''zinikini ko''radi');
select pg_temp.check(pg_temp.hint_of(format($q$select app_history(%L)$q$, (select v from a where k = 'bad'))) = 'phone', 'soxta kalit - tarix yo''q');

-- ---------- 6. Bron ----------
reset role;
update pos_kv set value = value - 'hoursFrom' - 'hoursTo' where key = 'pos_cafe_info';
insert into a values ('tomorrow', to_jsonb(to_char(app_local_now() + interval '1 day', 'YYYY-MM-DD'))),
                     ('far_day', to_jsonb(to_char(app_local_now() + interval '30 days', 'YYYY-MM-DD')));
set role anon;
select pg_temp.check(pg_temp.hint_of(format($q$select app_book(%L, '19:00', 4, '', '{}')$q$, (select v #>> '{}' from a where k = 'tomorrow'))) = 'phone', 'raqamsiz bron yo''q');
select pg_temp.check(pg_temp.hint_of(format($q$select app_book(%L, '19:00', 11, '', %L)$q$, (select v #>> '{}' from a where k = 'tomorrow'), (select v from a where k = 'c1'))) = 'guests',
  'mehmonlar soni chegarasi (10)');
select pg_temp.check(pg_temp.hint_of(format($q$select app_book('2020-01-01', '19:00', 2, '', %L)$q$, (select v from a where k = 'c1'))) = 'date', 'o''tgan sana');
select pg_temp.check(pg_temp.hint_of(format($q$select app_book(%L, '19:00', 2, '', %L)$q$, (select v #>> '{}' from a where k = 'far_day'), (select v from a where k = 'c1'))) = 'date',
  'juda uzoq sana (7 kun)');
select pg_temp.check(pg_temp.hint_of(format($q$select app_book('2026-02-31', '19:00', 2, '', %L)$q$, (select v from a where k = 'c1'))) = 'date', 'mavjud bo''lmagan sana');
insert into a select 'b1', app_book((select v #>> '{}' from a where k = 'tomorrow'), '19:00', 4, 'Deraza yonida', v) from a where k = 'c1';
select pg_temp.check((select (v ->> 'ok')::boolean and v -> 'booking' ->> 'status' = 'pending' and not (v -> 'booking' ? 'customer') from a where k = 'b1'), 'bron yaratildi');
reset role;
select pg_temp.check((select data -> 'customer' ->> 'phoneMasked' = '+998 93 *** ** 33' and data::text not like '%5554433%' and (data ->> 'guests')::int = 4
                        from pos_records where collection = 'pos_bookings' and id = (select v -> 'booking' ->> 'id' from a where k = 'b1')),
  'bronda faqat yashirin raqam');
set role anon;
select app_book((select v #>> '{}' from a where k = 'tomorrow'), '20:00', 2, '', v) from a where k = 'c1';
select app_book((select v #>> '{}' from a where k = 'tomorrow'), '21:00', 2, '', v) from a where k = 'c1';
select pg_temp.check(pg_temp.hint_of(format($q$select app_book(%L, '22:00', 2, '', %L)$q$, (select v #>> '{}' from a where k = 'tomorrow'), (select v from a where k = 'c1'))) = 'rate',
  '3 ta faol brondan keyin cheklov');
select pg_temp.check((select jsonb_array_length(app_bookings(v) -> 'bookings') = 3 from a where k = 'c1'), 'mening bronlarim: 3 ta');
select pg_temp.check((select jsonb_array_length(app_bookings(v) -> 'bookings') = 0 from a where k = 'c2'), 'boshqa mijoz bronlarni ko''rmaydi');
select pg_temp.check((select not (app_cancel_booking((select v -> 'booking' ->> 'id' from a where k = 'b1'), v) ->> 'ok')::boolean from a where k = 'c2'),
  'boshqa mijoz bronni bekor qila olmaydi');
select pg_temp.check((select (app_cancel_booking((select v -> 'booking' ->> 'id' from a where k = 'b1'), v) ->> 'ok')::boolean from a where k = 'c1'),
  'o''z bronini bekor qiladi');
select pg_temp.check((select not (app_cancel_booking((select v -> 'booking' ->> 'id' from a where k = 'b1'), v) ->> 'ok')::boolean from a where k = 'c1'),
  'bekor qilingan bron qayta bekor bo''lmaydi');
do $$
declare n int;
begin
  select count(*) into n from pos_records where collection in ('pos_bookings', 'pos_qr_requests', 'pos_customers');
  if n > 0 then raise exception 'FAIL: anon bronlarni o''qidi'; end if;
  raise notice 'ok: bronlar mijozga ko''rinmaydi (RLS)';
exception when insufficient_privilege then raise notice 'ok: bronlar jadvali mijozga yopiq';
end $$;
reset role;
update pos_kv set value = value || '{"bookings":false}' where key = 'pos_app_settings';
set role anon;
select pg_temp.check(pg_temp.hint_of(format($q$select app_book(%L, '19:00', 2, '', %L)$q$, (select v #>> '{}' from a where k = 'tomorrow'), (select v from a where k = 'c2'))) = 'off',
  'bron o''chirilsa - yo''q');
reset role;

-- ---------- 7. Kassada mijoz raqami (bonus uchun) ----------
insert into a select 'ref', to_jsonb(ref) from pos_customer_phones where phone = '+998935554433';
-- Ishonchli qurilma: hech kim kirmagan / ofitsiant / kassir
insert into pos_devices (session_id, status, staff_id, staff_until) values
  ('dddddddd-0000-0000-0000-000000000001', 'trusted', null, null),
  ('dddddddd-0000-0000-0000-000000000002', 'trusted', '3', now() + interval '1 hour'),
  ('dddddddd-0000-0000-0000-000000000003', 'trusted', '2', now() + interval '1 hour')
on conflict (session_id) do update set status = excluded.status, staff_id = excluded.staff_id, staff_until = excluded.staff_until;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","session_id":"dddddddd-0000-0000-0000-000000000001","role":"authenticated"}', false);
set role authenticated;
select pg_temp.check(app_customer_phone((select v #>> '{}' from a where k = 'ref')) ->> 'reason' = 'right', 'kirmagan qurilma raqamni ololmaydi');
reset role;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","session_id":"dddddddd-0000-0000-0000-000000000002","role":"authenticated"}', false);
set role authenticated;
select pg_temp.check(app_customer_phone((select v #>> '{}' from a where k = 'ref')) ->> 'reason' = 'right', 'ofitsiant raqamni ololmaydi');
select pg_temp.check((select count(*) from pos_records where collection = 'pos_bookings') >= 3, 'ofitsiant bronlarni ko''radi (yashirin raqam bilan)');
select pg_temp.check((select count(*) from pos_records where collection = 'pos_bookings' and data::text like '%5554433%') = 0, 'bronlarda to''liq raqam yo''q');
select pg_temp.check(pos_push_kv('[{"key":"pos_app_settings","value":{"orders":false}}]') -> 'rejected' -> 0 ->> 'reason' = 'settings_right',
  'ofitsiant ilova sozlamasini o''zgartira olmaydi');
select pg_temp.check(pos_push_kv('[{"key":"pos_cafe_info","value":{"address":"x"}}]') -> 'rejected' -> 0 ->> 'reason' = 'settings_right',
  'ofitsiant kafe ma''lumotini o''zgartira olmaydi');
select pg_temp.check(jsonb_array_length(pos_push_records(jsonb_build_array(jsonb_build_object('collection', 'pos_bookings', 'id', 'bk_staff',
  'data', '{"id":"bk_staff","status":"confirmed"}'::jsonb))) -> 'rejected') = 0, 'xodim bron holatini yozadi');
reset role;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","session_id":"dddddddd-0000-0000-0000-000000000003","role":"authenticated"}', false);
set role authenticated;
select pg_temp.check(app_customer_phone((select v #>> '{}' from a where k = 'ref')) ->> 'phone' = '+998935554433', 'kassir bonus uchun raqamni oladi');
select pg_temp.check(app_customer_phone('ffffffffffffffffffffffffffffffff') ->> 'reason' = 'not_found', 'noma''lum ref');
select pg_temp.check(app_customer_phone('x'' or 1=1 --') ->> 'reason' = 'not_found', 'noto''g''ri ref');
reset role;
select set_config('request.jwt.claims', '', false);
select 'ILOVA SINOVI O''TDI' as natija;
