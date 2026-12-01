-- Kiosk sinovi (supabase/security.sql 9-bo'lim va supabase/kiosk.sql). Ishga tushirish: scripts/sql-test/run.sh (app-test dan keyin)
\set ON_ERROR_STOP 1
create or replace function pg_temp.check(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAIL: %', p_msg; end if;
  raise notice 'ok: %', p_msg;
end $$;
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
create or replace function pg_temp.as_session(p_sid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'session_id', p_sid, 'role', 'authenticated')::text, false);
end $$;
create temp table k (k text primary key, v jsonb);
grant all on k to anon, authenticated, service_role;
reset role;
select set_config('request.jwt.claims', '', false);

-- Tayyorlov: menyu, kiosk kalitlari, ishonchli qurilmalar (admin = Ega, ofitsiant)
insert into pos_records (collection, id, data) values
  ('pos_menu', 'km1', '{"id":"km1","name":"Burger","category":"Fast-food","price":25000,"is_available":true,"recipe":[{"inventoryId":"x","qty":1}],"costPrice":9000}'),
  ('pos_menu', 'km2', '{"id":"km2","name":"Kola","category":"Ichimlik","variants":[{"name":"0.5 l","price":8000},{"name":"1 l","price":12000}]}'),
  ('pos_menu', 'km3', '{"id":"km3","name":"Tugagan","price":1000,"is_available":false}')
on conflict do nothing;
delete from pos_kv where key = 'pos_kiosk_settings';
insert into k values
  ('t1', to_jsonb(repeat('a1', 32))),
  ('t2', to_jsonb(repeat('b2', 32)));
insert into pos_devices (session_id, status, staff_id, staff_until) values
  ('eeeeeeee-0000-0000-0000-000000000001', 'trusted', '1', now() + interval '1 hour'),
  ('eeeeeeee-0000-0000-0000-000000000002', 'trusted', '3', now() + interval '1 hour')
on conflict (session_id) do update set status = excluded.status, staff_id = excluded.staff_id, staff_until = excluded.staff_until;

-- ---------- 1. Yangi kiosk: ulash kodi, hech narsa qila olmaydi ----------
set role anon;
select pg_temp.check(pg_temp.hint_of('select kiosk_hello(''abc'')') = 'token', 'noto''g''ri kalit rad etiladi');
insert into k select 'h1', kiosk_hello((select v #>> '{}' from k where k = 't1'), 'Mozilla/5.0 Windows Chrome/131');
select pg_temp.check((select v ->> 'status' = 'pending' and v ->> 'code' ~ '^[0-9]{6}$' and (v ->> 'code_s')::int > 800 from k where k = 'h1'),
  'yangi kiosk: pending va 6 raqamli kod');
select pg_temp.check((select v ->> 'id' ~ '^[0-9a-f-]{36}$' from k where k = 'h1'), 'kioskka server id beradi');
select pg_temp.check(kiosk_hello((select v #>> '{}' from k where k = 't1')) ->> 'code' = (select v ->> 'code' from k where k = 'h1'),
  'qayta so''raganda kod o''zgarmaydi');
select pg_temp.check(kiosk_menu((select v #>> '{}' from k where k = 't1')) ->> 'reason' = 'device', 'tasdiqlanmagan kiosk menyuni olmaydi');
select pg_temp.check(pg_temp.hint_of(format('select kiosk_submit_order(%L, %L::jsonb)', (select v #>> '{}' from k where k = 't1'),
  '[{"menu_id":"km1","quantity":1}]')) = 'device', 'tasdiqlanmagan kiosk buyurtma bera olmaydi');
select pg_temp.check((select count(*) from pos_records) = 0, 'kiosk (anon) jadvalni o''qiy olmaydi');
do $$ begin
  perform pos_kiosk_device(repeat('a1', 32));
  raise exception 'FAIL: anon pos_kiosk_device';
exception when insufficient_privilege then raise notice 'ok: pos_kiosk_device yopiq';
end $$;
do $$ begin
  perform kiosk_settings();
  raise exception 'FAIL: anon kiosk_settings';
exception when insufficient_privilege then raise notice 'ok: kiosk_settings yopiq';
end $$;
do $$ begin
  perform pos_kiosk_pair('000000');
  raise exception 'FAIL: anon pos_kiosk_pair';
exception when insufficient_privilege then raise notice 'ok: kiosk o''zini tasdiqlay olmaydi';
end $$;
do $$ begin
  perform pos_push_records('[{"collection":"pos_orders","id":"x","data":{"id":"x"}}]');
  raise exception 'FAIL: anon push';
exception when insufficient_privilege then raise notice 'ok: kiosk pos_push_records ga yoza olmaydi';
end $$;
reset role;
select pg_temp.check((select kind = 'kiosk' and status = 'pending' and kiosk_token_hash ~ '^[0-9a-f]{64}$'
                        and kiosk_token_hash <> repeat('a1', 32) from pos_devices where session_id = (select (v ->> 'id')::uuid from k where k = 'h1')),
  'serverda kalitning faqat xeshi');

-- ---------- 2. Tasdiqlash: faqat Ega yoki "Tizim sozlamalari" huquqli admin, kod bilan ----------
select pg_temp.as_session('eeeeeeee-0000-0000-0000-000000000002');
set role authenticated;
select pg_temp.check(pos_kiosk_pair((select v ->> 'code' from k where k = 'h1'), 'Kirish') ->> 'reason' = 'settings_right', 'ofitsiant kioskni ulay olmaydi');
select pg_temp.check(pos_kiosk_list() ->> 'reason' = 'settings_right', 'ofitsiant kiosklar ro''yxatini ko''rmaydi');
reset role;
select pg_temp.as_session('eeeeeeee-0000-0000-0000-000000000001');
set role authenticated;
select pg_temp.check(pos_kiosk_pair('12', 'X') ->> 'reason' = 'code', 'qisqa kod');
select pg_temp.check(pos_kiosk_pair(case when (select v ->> 'code' from k where k = 'h1') = '000000' then '000001' else '000000' end, 'X') ->> 'reason' = 'not_found',
  'noto''g''ri kod');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(pos_device_list() -> 'devices') x
                                  where x ->> 'session' = (select v ->> 'id' from k where k = 'h1')),
  '"Qurilmalar" ro''yxatida kiosk yo''q');
insert into k select 'pair', pos_kiosk_pair(regexp_replace((select v ->> 'code' from k where k = 'h1'), '(...)', '\1 '), '  Kirish eshigi  ', 'portrait');
select pg_temp.check((select (v ->> 'ok')::boolean and v ->> 'name' = 'Kirish eshigi' from k where k = 'pair'), 'admin kod bilan uladi (bo''sh joy bilan ham)');
select pg_temp.check(pos_kiosk_pair((select v ->> 'code' from k where k = 'h1'), 'Yana') ->> 'reason' = 'not_found', 'kod bir martalik');
insert into k select 'list', pos_kiosk_list();
select pg_temp.check((select jsonb_array_length(v -> 'kiosks') = 1 and v -> 'kiosks' -> 0 ->> 'status' = 'kiosk'
                        and (v -> 'kiosks' -> 0 ->> 'online')::boolean and v -> 'kiosks' -> 0 ->> 'layout' = 'portrait' from k where k = 'list'),
  'kiosklar ro''yxati (onlayn, uslub)');
select pg_temp.check(pos_device_update((select (v ->> 'id')::uuid from k where k = 'h1'), 'approve') ->> 'reason' = 'kiosk',
  'kioskni oddiy qurilma qilib bo''lmaydi');
reset role;
select pg_temp.check((select status from pos_devices where session_id = (select (v ->> 'id')::uuid from k where k = 'h1')) = 'kiosk',
  'kiosk holati ''trusted'' emas');

-- ---------- 3. Kiosk sessiya id si bilan xodim bo'lib bo'lmaydi (himoya) ----------
select pg_temp.as_session((select v ->> 'id' from k where k = 'h1'));
set role authenticated;
select pg_temp.check(pos_device_hello('x', 'x', 'x') ->> 'status' = 'no_session', 'kiosk id si bilan qurilma ro''yxatdan o''tmaydi');
select pg_temp.check(not pos_device_ok(), 'kiosk ishonchli qurilma emas');
select pg_temp.check(pos_hidden_collections() = array['*'], 'kiosk hech narsa ko''rmaydi');
select pg_temp.check((select count(*) from pos_records) = 0 and (select count(*) from pos_kv) = 0, 'kiosk jadvallarni o''qimaydi');
select pg_temp.check(pos_pin_check('123456') ->> 'reason' = 'device', 'kioskda xodim PIN''i tekshirilmaydi');
do $$ begin
  perform pos_push_records('[{"collection":"pos_orders","id":"x","data":{"id":"x"}}]');
  raise exception 'FAIL: kiosk push';
exception when insufficient_privilege then raise notice 'ok: kiosk yoza olmaydi';
end $$;
reset role;
select set_config('request.jwt.claims', '', false);

-- ---------- 4. Menyu ----------
set role anon;
insert into k select 'hello2', kiosk_hello((select v #>> '{}' from k where k = 't1'));
select pg_temp.check((select v ->> 'status' = 'kiosk' and v ->> 'name' = 'Kirish eshigi' and v ->> 'layout' = 'portrait' and v ->> 'code' is null from k where k = 'hello2'),
  'tasdiqlangan kiosk: nomi va uslubi, kod yo''q');
insert into k select 'menu', kiosk_menu((select v #>> '{}' from k where k = 't1'));
select pg_temp.check((select (v ->> 'ok')::boolean and v -> 'kiosk' ->> 'name' = 'Kirish eshigi' from k where k = 'menu'), 'kiosk menyuni oladi');
select pg_temp.check((select v::text like '%Burger%' and v::text not like '%Tugagan%' from k where k = 'menu'), 'faqat sotuvdagi taom');
select pg_temp.check((select v::text not like '%recipe%' and v::text not like '%costPrice%' and v::text not like '%pinHash%' from k where k = 'menu'),
  'menyuda retsept, tannarx, sir yo''q');
select pg_temp.check((select v -> 'settings' ->> 'kitchen' = 'after_payment' and (v -> 'settings' ->> 'idleSec')::int = 60
                        and (v -> 'settings' ->> 'warnSec')::int = 15 and v -> 'settings' -> 'langs' = '["uz","ru","en"]'::jsonb
                        and (v -> 'settings' ->> 'askPlace')::boolean from k where k = 'menu'),
  'standart: to''lovdan keyin, 60+15 s, uch til');
reset role;

-- ---------- 5. Buyurtma (standart: to'lovdan keyin oshxonaga) ----------
set role anon;
insert into k select 'o1', kiosk_submit_order((select v #>> '{}' from k where k = 't1'),
  '[{"menu_id":"km1","quantity":2,"price":1},{"menu_id":"km2","variant_name":"1 l","quantity":1}]', '{"place":"away","lang":"ru"}');
select pg_temp.check((select (v ->> 'ok')::boolean and (v ->> 'total')::numeric = 62000 and (v ->> 'hold')::boolean from k where k = 'o1'),
  'narx serverda (mijoz narxi e''tiborsiz), to''lov kutiladi');
select pg_temp.check((select (v ->> 'number')::int >= 1 and v ->> 'receiptKey' ~ '^[0-9a-f]{24}$' from k where k = 'o1'), 'raqam va chek kaliti');
insert into k select 'o2', kiosk_submit_order((select v #>> '{}' from k where k = 't1'), '[{"menu_id":"km1","quantity":1}]', '{}');
select pg_temp.check((select (v ->> 'number')::int from k where k = 'o2') = (select (v ->> 'number')::int + 1 from k where k = 'o1'), 'keyingi raqam');
select pg_temp.check(pg_temp.hint_of(format('select kiosk_submit_order(%L, %L::jsonb)', (select v #>> '{}' from k where k = 't1'), '[]')) like 'ERR:Savat%',
  'bo''sh savat rad etiladi');
select pg_temp.check(pg_temp.hint_of(format('select kiosk_submit_order(%L, %L::jsonb)', (select v #>> '{}' from k where k = 't1'),
  '[{"menu_id":"km3","quantity":1}]')) like 'ERR:Taom topilmadi%', 'tugagan taom rad etiladi');
select pg_temp.check(pg_temp.hint_of(format('select kiosk_submit_order(%L, %L::jsonb)', (select v #>> '{}' from k where k = 't1'),
  '[{"menu_id":"km2","variant_name":"2 l","quantity":1}]')) like 'ERR:Menyu o%', 'noto''g''ri porsiya rad etiladi');
select pg_temp.check(pg_temp.hint_of(format('select kiosk_submit_order(%L, %L::jsonb)', (select v #>> '{}' from k where k = 't2'),
  '[{"menu_id":"km1","quantity":1}]')) = 'device', 'ulanmagan kalit bilan buyurtma yo''q');
reset role;
insert into k select 'rec1', data from pos_records where collection = 'pos_orders' and id = (select v ->> 'id' from k where k = 'o1');
select pg_temp.check((select v ->> 'table' = 'Olib ketish' and v ->> 'orderType' = 'takeaway' and v ->> 'status' = 'Yangi'
                        and (v ->> 'kitchenHold')::boolean and (v ->> 'takeawayNo')::int = (select (v ->> 'number')::int from k where k = 'o1')
                        and (v ->> 'serviceFeeAmount')::numeric = 0 and (v ->> 'total')::numeric = 62000 from k where k = 'rec1'),
  'chek: olib ketish, kunlik raqam, xizmat haqisiz, oshxonada kutadi');
select pg_temp.check((select v -> 'kiosk' ->> 'place' = 'away' and v -> 'kiosk' ->> 'lang' = 'ru' and v -> 'kiosk' ->> 'name' = 'Kirish eshigi'
                        and v ->> 'waiter' = 'Kiosk: Kirish eshigi' from k where k = 'rec1'), 'chekda kiosk, joy va til');
select pg_temp.check((select bool_and((it ->> 'sentQty')::int = (it ->> 'quantity')::int and (it ->> 'kitchenDoneQty')::int = 0
                                      and it ->> 'cartItemId' <> '' and (it ->> 'kitchenSentAt')::bigint > 0)
                        from k, jsonb_array_elements(v -> 'items') it where k = 'rec1'), 'qatorlar oshxona maydonlari bilan');
select pg_temp.check((select (it ->> 'price')::numeric = 25000 from k, jsonb_array_elements(v -> 'items') it where k = 'rec1' and it ->> 'id' = 'km1'),
  'qatorda menyu narxi');
select pg_temp.check((select v::text not like '%recipe%' and v::text not like '%costPrice%' from k where k = 'rec1'), 'chekka retsept/tannarx ko''chmaydi');

-- ---------- 6. Raqamli chek ----------
set role anon;
insert into k select 'r1', kiosk_receipt((select v ->> 'id' from k where k = 'o1'), (select v ->> 'receiptKey' from k where k = 'o1'));
select pg_temp.check((select (v ->> 'ok')::boolean and v ->> 'stage' = 'pay' and not (v ->> 'paid')::boolean and (v ->> 'total')::numeric = 62000
                        and jsonb_array_length(v -> 'items') = 2 and v ->> 'place' = 'away' from k where k = 'r1'), 'chek: kassada to''lang');
select pg_temp.check((select v::text not like '%receiptKey%' and v::text not like '%kitchenDoneQty%' and v::text not like '%cartItemId%' from k where k = 'r1'),
  'chekda kalit va xizmat maydonlari yo''q');
select pg_temp.check(kiosk_receipt((select v ->> 'id' from k where k = 'o1'), repeat('0', 24)) ->> 'reason' = 'not_found', 'noto''g''ri kalit');
select pg_temp.check(kiosk_receipt('o1', repeat('0', 24)) ->> 'reason' = 'not_found', 'kiosk bo''lmagan chek ko''rinmaydi');
select pg_temp.check(kiosk_receipt('x'' or 1=1 --', 'y') ->> 'reason' = 'not_found', 'noto''g''ri id');
reset role;
-- Kassa to'lovni oldi: oshxonaga o'tdi (src/utils/kitchenFlow.ts -> keepInKitchenOnPayment)
update pos_records set data = data || '{"status":"To''langan","kitchenHold":false,"kitchenOpen":true,"paymentMethod":"Naqd"}'
 where collection = 'pos_orders' and id = (select v ->> 'id' from k where k = 'o1');
select pg_temp.check((select r ->> 'stage' = 'cooking' and (r ->> 'paid')::boolean and r ->> 'paymentMethod' = 'Naqd'
                        from (select kiosk_receipt((select v ->> 'id' from k where k = 'o1'), (select v ->> 'receiptKey' from k where k = 'o1')) r) x),
  'to''langach: tayyorlanmoqda');
update pos_records set data = jsonb_set(data, '{items}', (select jsonb_agg(it || jsonb_build_object('kitchenDoneQty', it -> 'quantity')) from jsonb_array_elements(data -> 'items') it))
 where collection = 'pos_orders' and id = (select v ->> 'id' from k where k = 'o1');
select pg_temp.check(kiosk_receipt((select v ->> 'id' from k where k = 'o1'), (select v ->> 'receiptKey' from k where k = 'o1')) ->> 'stage' = 'ready', 'oshxona tayyor dedi');
update pos_records set data = jsonb_set(data, '{items}', (select jsonb_agg(it || jsonb_build_object('servedQty', it -> 'quantity')) from jsonb_array_elements(data -> 'items') it))
 where collection = 'pos_orders' and id = (select v ->> 'id' from k where k = 'o1');
select pg_temp.check(kiosk_receipt((select v ->> 'id' from k where k = 'o1'), (select v ->> 'receiptKey' from k where k = 'o1')) ->> 'stage' = 'done', 'mijozga berildi');
update pos_records set data = data || '{"status":"Bekor qilindi"}' where collection = 'pos_orders' and id = (select v ->> 'id' from k where k = 'o2');
select pg_temp.check(kiosk_receipt((select v ->> 'id' from k where k = 'o2'), (select v ->> 'receiptKey' from k where k = 'o2')) ->> 'stage' = 'cancelled', 'bekor qilingan chek');

-- ---------- 7. Sozlama: "Darhol" oshxonaga ----------
insert into pos_kv (key, value) values ('pos_kiosk_settings', '{"kitchen":"immediate","idleSec":5,"warnSec":500,"langs":["ru","xx","ru"],"askPlace":false}')
on conflict (key) do update set value = excluded.value;
set role anon;
insert into k select 'o3', kiosk_submit_order((select v #>> '{}' from k where k = 't1'), '[{"menu_id":"km1","quantity":1}]', '{"place":"here"}');
select pg_temp.check((select not (v ->> 'hold')::boolean from k where k = 'o3'), 'darhol: to''lovni kutmaydi');
select pg_temp.check(kiosk_receipt((select v ->> 'id' from k where k = 'o3'), (select v ->> 'receiptKey' from k where k = 'o3')) ->> 'stage' = 'cooking',
  'darhol: chek tayyorlanmoqda (to''lanmagan bo''lsa ham)');
insert into k select 'menu2', kiosk_menu((select v #>> '{}' from k where k = 't1'));
select pg_temp.check((select (v -> 'settings' ->> 'idleSec')::int = 30 and (v -> 'settings' ->> 'warnSec')::int = 60
                        and v -> 'settings' -> 'langs' = '["ru"]'::jsonb and not (v -> 'settings' ->> 'askPlace')::boolean from k where k = 'menu2'),
  'sozlama chegaralari va tillar tekshiriladi');
reset role;
select pg_temp.check((select not (data ? 'kitchenHold') from pos_records where collection = 'pos_orders' and id = (select v ->> 'id' from k where k = 'o3')),
  'darhol: chekda kitchenHold yo''q');
-- ofitsiant kiosk sozlamasini o'zgartira olmaydi
select pg_temp.as_session('eeeeeeee-0000-0000-0000-000000000002');
set role authenticated;
select pg_temp.check(pos_push_kv('[{"key":"pos_kiosk_settings","value":{"kitchen":"immediate"}}]') -> 'rejected' -> 0 ->> 'reason' = 'settings_right',
  'ofitsiant kiosk sozlamasini o''zgartira olmaydi');
select pg_temp.check((select count(*) from pos_records where collection = 'pos_orders' and id like 'kiosk_%') >= 3, 'xodim kiosk cheklarini ko''radi');
reset role;
delete from pos_kv where key = 'pos_kiosk_settings';

-- ---------- 8. Nom, uslub, bloklash, qayta tasdiqlash ----------
select pg_temp.as_session('eeeeeeee-0000-0000-0000-000000000001');
set role authenticated;
select pg_temp.check((pos_kiosk_update((select (v ->> 'id')::uuid from k where k = 'h1'), 'rename', 'Zal') ->> 'ok')::boolean, 'nomini o''zgartirish');
select pg_temp.check((pos_kiosk_update((select (v ->> 'id')::uuid from k where k = 'h1'), 'layout', null, 'nimadir') ->> 'ok')::boolean, 'uslub');
select pg_temp.check(pos_kiosk_update((select (v ->> 'id')::uuid from k where k = 'h1'), 'forget') ->> 'reason' = 'not_found', 'ishlayotgan kioskni o''chirib bo''lmaydi');
select pg_temp.check((pos_kiosk_update((select (v ->> 'id')::uuid from k where k = 'h1'), 'revoke') ->> 'ok')::boolean, 'bloklash');
reset role;
set role anon;
select pg_temp.check(kiosk_hello((select v #>> '{}' from k where k = 't1')) ->> 'status' = 'revoked', 'bloklangan kiosk holati');
select pg_temp.check(kiosk_menu((select v #>> '{}' from k where k = 't1')) ->> 'reason' = 'device', 'bloklangan kiosk menyuni olmaydi');
select pg_temp.check(pg_temp.hint_of(format('select kiosk_submit_order(%L, %L::jsonb)', (select v #>> '{}' from k where k = 't1'),
  '[{"menu_id":"km1","quantity":1}]')) = 'device', 'bloklangan kiosk buyurtma bera olmaydi');
select pg_temp.check(kiosk_receipt((select v ->> 'id' from k where k = 'o1'), (select v ->> 'receiptKey' from k where k = 'o1')) ->> 'ok' = 'true',
  'bloklangandan keyin ham mijoz chekini ko''radi');
reset role;
select pg_temp.as_session('eeeeeeee-0000-0000-0000-000000000001');
set role authenticated;
select pg_temp.check((pos_kiosk_update((select (v ->> 'id')::uuid from k where k = 'h1'), 'restore') ->> 'ok')::boolean, 'qayta tasdiqlash');
reset role;
set role anon;
insert into k select 'hello3', kiosk_hello((select v #>> '{}' from k where k = 't1'));
select pg_temp.check((select v ->> 'status' = 'kiosk' and v ->> 'name' = 'Zal' and v ->> 'layout' = 'auto' from k where k = 'hello3'), 'yana ishlaydi, yangi nom va uslub');
reset role;
select pg_temp.as_session('eeeeeeee-0000-0000-0000-000000000001');
set role authenticated;
select pg_temp.check((pos_kiosk_update((select (v ->> 'id')::uuid from k where k = 'h1'), 'revoke') ->> 'ok')::boolean
                     and (pos_kiosk_update((select (v ->> 'id')::uuid from k where k = 'h1'), 'forget') ->> 'ok')::boolean, 'bloklanganini o''chirish');
reset role;
set role anon;
select pg_temp.check(kiosk_hello((select v #>> '{}' from k where k = 't1')) ->> 'status' = 'pending', 'o''chirilgan kiosk qaytadan kod oladi');
reset role;

-- ---------- 9. Ko'p kutayotgan kiosk (spam) ----------
set role anon;
do $$
declare i int;
begin
  for i in 1..25 loop
    begin
      perform kiosk_hello(lpad(to_hex(i), 64, 'c'));
    exception when others then
      if i <= 19 then raise exception 'FAIL: % - kiosk rad etildi', i; end if;
    end;
  end loop;
end $$;
reset role;
select pg_temp.check((select count(*) from pos_devices where kind = 'kiosk' and status = 'pending') = 20, 'bir vaqtda 20 tadan ko''p kutayotgan kiosk yo''q');
update pos_devices set last_seen_at = now() - interval '2 days' where kind = 'kiosk' and status = 'pending';
set role anon;
select pg_temp.check(kiosk_hello(repeat('d4', 32)) ->> 'status' = 'pending', 'eski kutayotganlar tozalanadi');
reset role;
select pg_temp.check((select count(*) from pos_devices where kind = 'kiosk' and status = 'pending') = 1, 'faqat yangisi qoldi');
select pg_temp.check((select count(*) from pos_devices where kind = 'kiosk' and pair_code is not null
                        group by pair_code order by count(*) desc limit 1) = 1, 'kodlar takrorlanmaydi');

delete from pos_devices where kind = 'kiosk';
delete from pos_records where collection = 'pos_orders' and id like 'kiosk_%';
select set_config('request.jwt.claims', '', false);
select 'KIOSK SINOVI O''TDI' as natija;
