-- Mijoz telefonini Telegram bot orqali tasdiqlash sinovi (supabase/phone.sql). Ishga tushirish: scripts/sql-test/run.sh
\set ON_ERROR_STOP 1
create or replace function pg_temp.check(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAIL: %', p_msg; end if;
  raise notice 'ok: %', p_msg;
end $$;
create temp table t (k text primary key, v jsonb);
grant all on t to anon, service_role;
reset role;

-- ---------- 1. Bot ulanmagan ----------
delete from pos_tg_bot;
set role anon;
select pg_temp.check(cust_phone_config() -> 'bot' = 'null'::jsonb, 'bot ulanmagan - config bot null');
do $$ begin
  perform cust_phone_start();
  raise exception 'FAIL: bot yo''q, lekin start o''tdi';
exception when raise_exception then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'ok: bot ulanmagan - start rad etiladi';
end $$;
do $$ begin
  perform tg_bot_save('kafe_test_bot');
  raise exception 'FAIL: anon tg_bot_save';
exception when insufficient_privilege then raise notice 'ok: anon botni yoza olmaydi';
end $$;
reset role;

set role service_role;
select pg_temp.check((tg_bot_save('kafe_test_bot') ->> 'changed')::boolean, 'server bot nomini yozadi');
select pg_temp.check(not (tg_bot_save('kafe_test_bot') ->> 'changed')::boolean, 'bir xil nom qayta yozilmaydi');
reset role;

-- ---------- 2. Mijoz tasdiqni boshlaydi ----------
set role anon;
select pg_temp.check(cust_phone_config() ->> 'bot' = 'kafe_test_bot', 'config bot nomini beradi');
insert into t values ('s1', cust_phone_start());
select pg_temp.check((select v ->> 'id' ~ '^[0-9a-f]{32}$' and v ->> 'secret' ~ '^[0-9a-f]{64}$' and v ->> 'bot' = 'kafe_test_bot' from t where k = 's1'), 'start: token, kalit va bot');
select pg_temp.check((select cust_phone_status(v ->> 'id', v ->> 'secret') ->> 'status' from t where k = 's1') = 'pending', 'holat: pending');
select pg_temp.check((select cust_phone_status(v ->> 'id', repeat('0', 64)) ->> 'status' from t where k = 's1') = 'expired', 'noto''g''ri kalit - holat ko''rinmaydi');
do $$ begin
  perform 1 from pos_phone_sessions;
  raise exception 'FAIL: anon sessiyalarni o''qidi';
exception when insufficient_privilege then raise notice 'ok: sessiyalar jadvali yopiq';
end $$;
do $$ begin
  perform tg_phone_bind('x', 1, 1, 'x');
  raise exception 'FAIL: anon tg_phone_bind';
exception when insufficient_privilege then raise notice 'ok: anon botning funksiyasini chaqira olmaydi';
end $$;
reset role;
select pg_temp.check((select secret_hash <> (select v ->> 'secret' from t where k = 's1') from pos_phone_sessions where id = (select v ->> 'id' from t where k = 's1')), 'serverda kalitning faqat xeshi');

-- ---------- 3. Bot: /start va kontakt ----------
set role service_role;
select pg_temp.check(tg_phone_bind('0123456789abcdef0123456789abcdef', 777, 777, 'Ali') ->> 'reason' = 'expired', 'mavjud bo''lmagan token');
select pg_temp.check(tg_phone_confirm(777, '998901234567', 'Ali', 'ali') ->> 'reason' = 'no_session', 'bog''lanmagan kontakt qabul qilinmaydi');
select pg_temp.check((select (tg_phone_bind(v ->> 'id', 777, 777, 'Ali') ->> 'ok')::boolean from t where k = 's1'), '/start token bog''landi');
select pg_temp.check((select tg_phone_bind(v ->> 'id', 888, 888, 'Boshqa') ->> 'reason' from t where k = 's1') = 'taken', 'boshqa Telegram foydalanuvchisi tokenni ololmaydi');
select pg_temp.check((select (tg_phone_bind(v ->> 'id', 777, 777, 'Ali') ->> 'ok')::boolean from t where k = 's1'), 'o''sha foydalanuvchi qayta Start bossa bo''ladi');
select pg_temp.check(tg_phone_confirm(888, '998907777777', 'Boshqa', '') ->> 'reason' = 'no_session', 'boshqa odamning kontakti bu tokenni tasdiqlamaydi');
select pg_temp.check(tg_phone_confirm(777, 'abc', 'Ali', '') ->> 'reason' = 'bad_phone', 'noto''g''ri raqam');
reset role;
set role anon;
select pg_temp.check((select cust_phone_status(v ->> 'id', v ->> 'secret') ->> 'status' from t where k = 's1') = 'bound', 'holat: bound (botda Start bosildi)');
reset role;
set role service_role;
select pg_temp.check(tg_phone_confirm(777, '998901234567', 'Ali', 'ali') ->> 'phone' = '+998901234567', 'kontakt: raqam tasdiqlandi (+ bilan)');
select pg_temp.check((select tg_phone_bind(v ->> 'id', 777, 777, 'Ali') ->> 'reason' from t where k = 's1') = 'done', 'tasdiqlangan tokenni qayta Start: done');
reset role;
set role anon;
select pg_temp.check((select cust_phone_status(v ->> 'id', v ->> 'secret') ->> 'phone' from t where k = 's1') = '+998901234567', 'telefon tasdiqlangan raqamni ko''radi');
select pg_temp.check((select cust_phone_status(v ->> 'id', v ->> 'secret') ->> 'name' from t where k = 's1') = 'Ali', 'ism Telegramdan');
reset role;
select pg_temp.check((select verify_count = 1 and tg_user_id = 777 from pos_customer_phones where phone = '+998901234567'), 'tasdiqlangan mijozlar ro''yxatida');
select pg_temp.check(cust_phone_mask('+998901234567') = '+998 90 *** ** 67', 'yashirin raqam');

-- ---------- 4. QR-buyurtmada tasdiqlangan mijoz belgisi ----------
insert into pos_kv (key, value) values ('pos_tables', '["5-Stol"]') on conflict (key) do update set value = excluded.value;
insert into pos_records (collection, id, data) values ('pos_menu', 'pm1', '{"id":"pm1","name":"Choy","price":5000,"is_available":true}')
  on conflict do nothing;
set role anon;
insert into t select 'o1', qr_submit_order('5-Stol', '[{"menu_id":"pm1","quantity":1}]', '',
  jsonb_build_object('cs', v ->> 'id', 'cst', v ->> 'secret')) from t where k = 's1';
insert into t select 'o2', qr_submit_order('5-Stol', '[{"menu_id":"pm1","quantity":1}]', '',
  jsonb_build_object('cs', v ->> 'id', 'cst', repeat('1', 64))) from t where k = 's1';
select pg_temp.check((select (v ->> 'customer')::boolean from t where k = 'o1'), 'buyurtma tasdiqlangan mijoz bilan');
select pg_temp.check(not (select (v ->> 'customer')::boolean from t where k = 'o2'), 'soxta kalit - belgi yo''q');
reset role;
select pg_temp.check((select data -> 'customer' ->> 'phoneMasked' = '+998 90 *** ** 67' and data -> 'customer' ->> 'verified' = 'telegram'
                        and data::text not like '%901234567%'
                        from pos_records where collection = 'pos_qr_requests' and id = (select v ->> 'id' from t where k = 'o1')),
  'so''rovda faqat yashirin raqam');
select pg_temp.check((select not (data ? 'customer') from pos_records where collection = 'pos_qr_requests' and id = (select v ->> 'id' from t where k = 'o2')), 'belgisiz so''rov');

-- ---------- 5. Muddat, o'chirish, cheklov ----------
update pos_phone_sessions set expires_at = now() - interval '1 second' where id = (select v ->> 'id' from t where k = 's1');
set role anon;
select pg_temp.check((select cust_phone_status(v ->> 'id', v ->> 'secret') ->> 'status' from t where k = 's1') = 'expired', 'muddati o''tgan kirish');
insert into t values ('s2', cust_phone_start());
reset role;
select pg_temp.check((select count(*) from pos_phone_sessions where id = (select v ->> 'id' from t where k = 's1')) = 0, 'eskirgan sessiya tozalandi');
set role anon;
select pg_temp.check((select (cust_phone_forget(v ->> 'id', v ->> 'secret') ->> 'ok')::boolean from t where k = 's2'), 'raqamni o''chirish');
select pg_temp.check((select cust_phone_status(v ->> 'id', v ->> 'secret') ->> 'status' from t where k = 's2') = 'expired', 'o''chirilgan kirish ishlamaydi');
reset role;
-- Bitta tarmoq manzilidan 10 daqiqada 10 tadan ko'p emas
select set_config('request.headers', '{"x-forwarded-for":"10.1.2.3, 172.16.0.1"}', false);
set role anon;
do $$
declare i int;
begin
  for i in 1..10 loop perform cust_phone_start(); end loop;
  begin
    perform cust_phone_start();
    raise exception 'FAIL: 11-urinish o''tdi';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
    raise notice 'ok: bitta manzildan cheklov (10 ta)';
  end;
end $$;
reset role;
select set_config('request.headers', '{"x-forwarded-for":"10.9.9.9"}', false);
set role anon;
select pg_temp.check(cust_phone_start() ? 'id', 'boshqa manzil - o''tadi');
reset role;
select set_config('request.headers', '', false);
select 'TELEFON SINOVI O''TDI' as natija;
