-- Kirishning qo'shimcha bosqichlari, Telegram, shubhali amallar va chegirma chegarasi sinovi (supabase/security.sql, 10-bo'lim).
-- Ishga tushirish: scripts/sql-test/run.sh (oldidan staff-auth-vectors.mjs passkey imzolarini \set bilan beradi)
\set ON_ERROR_STOP 1
create or replace function pg_temp.as_session(p_sid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'session_id', p_sid, 'role', 'authenticated')::text, false);
end $$;
create or replace function pg_temp.check(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAIL: %', p_msg; end if;
  raise notice 'ok: %', p_msg;
end $$;
-- Telegram'ga yuborilgan oxirgi kod (sinovda xabar matnidan olinadi)
create or replace function pg_temp.last_code(p_chat bigint) returns text language sql as $$
  select substring(text from 'Smena kodi: <b>(\d{6})</b>') from pos_tg_outbox where chat_id = p_chat and kind = 'code' order by id desc limit 1
$$;
create or replace function pg_temp.wrong(p_code text) returns text language sql as $$
  select lpad(((p_code::integer + 1) % 1000000)::text, 6, '0')
$$;
create or replace function pg_temp.totp() returns text language sql as $$
  select pos_hotp(pos_base32_decode('JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'), floor(extract(epoch from now()) / 30)::bigint)
$$;
create or replace function pg_temp.events(p_kind text) returns bigint language sql as $$
  select count(*) from pos_security_events where kind = p_kind
$$;
create or replace function pg_temp.verify_ms(p_x bytea, p_y bytea, p_h bytea, p_s bytea) returns integer language plpgsql as $$
declare t0 timestamptz := clock_timestamp();
begin
  if not pos_p256_verify(p_x, p_y, p_h, p_s) then return -1; end if;
  return round(extract(epoch from clock_timestamp() - t0) * 1000)::integer;
end $$;

-- ---------- 0. Imzo tekshiruvi (Node imzolari) ----------
select pg_temp.check(pos_b64url_decode(pos_b64url('\x00ff10fb'::bytea)) = '\x00ff10fb'::bytea, 'base64url ikki tomonga');
select pg_temp.check(pos_b64url_decode('a+b') is null, 'base64url: noto''g''ri belgi');
select pg_temp.check(pos_p256_verify(pos_b64url_decode(:'es_x'), pos_b64url_decode(:'es_y'), decode(:'msg_hash', 'hex'), decode(:'es_sig_raw', 'hex')), 'ES256 imzo (r||s)');
select pg_temp.check(pos_p256_verify(pos_b64url_decode(:'es_x'), pos_b64url_decode(:'es_y'), decode(:'msg_hash', 'hex'), decode(:'es_sig_der', 'hex')), 'ES256 imzo (DER)');
select pg_temp.check(not pos_p256_verify(pos_b64url_decode(:'es_x'), pos_b64url_decode(:'es_y'), sha256('boshqa'::bytea), decode(:'es_sig_raw', 'hex')), 'ES256: boshqa xabar - rad');
select pg_temp.check(not pos_p256_verify(pos_b64url_decode(:'es_y'), pos_b64url_decode(:'es_x'), decode(:'msg_hash', 'hex'), decode(:'es_sig_raw', 'hex')), 'ES256: egri chiziqda yo''q kalit - rad');
select pg_temp.check(not pos_p256_verify(pos_b64url_decode(:'es_x'), pos_b64url_decode(:'es_y'), decode(:'msg_hash', 'hex'), '\x0000'::bytea), 'ES256: buzilgan imzo - rad');
select pg_temp.check(pos_rsa_verify(pos_b64url_decode(:'rs_n'), pos_b64url_decode(:'rs_e'), decode(:'msg_hash', 'hex'), decode(:'rs_sig', 'hex')), 'RS256 imzo');
select pg_temp.check(not pos_rsa_verify(pos_b64url_decode(:'rs_n'), pos_b64url_decode(:'rs_e'), sha256('boshqa'::bytea), decode(:'rs_sig', 'hex')), 'RS256: boshqa xabar - rad');
select pg_temp.verify_ms(pos_b64url_decode(:'es_x'), pos_b64url_decode(:'es_y'), decode(:'msg_hash', 'hex'), decode(:'es_sig_raw', 'hex')) as es_ms \gset
select pg_temp.check(:es_ms between 0 and 3000, format('ES256 tekshiruvi tez (%s ms)', :es_ms));
select pg_temp.check(pos_origin_ok('https://kafe.example.uz', 'kafe.example.uz') and pos_origin_ok('https://pos.kafe.example.uz', 'kafe.example.uz')
  and not pos_origin_ok('https://kafe.example.uz.evil.com', 'kafe.example.uz') and not pos_origin_ok('http://kafe.example.uz', 'kafe.example.uz')
  and pos_origin_ok('http://localhost:5173', 'localhost'), 'sayt manzili (origin) tekshiruvi');

-- ---------- Tayyorlov: ikki ishonchli qurilma, bot nomi, toza navbat ----------
reset role;
insert into pos_devices (session_id, status, approved_at, label) values
  ('cccccccc-0000-0000-0000-000000000003', 'trusted', now(), 'Kassa'),
  ('dddddddd-0000-0000-0000-000000000004', 'trusted', now(), 'Oshxona')
on conflict (session_id) do update set status = 'trusted';
update pos_devices set fail_count = 0, locked_until = null;
insert into pos_tg_bot (id, username, linked_at) values (1, 'KafeTestBot', now())
on conflict (id) do update set username = excluded.username;
delete from pos_tg_outbox;
delete from pos_security_events;
delete from pos_kv where key in ('pos_staff_tg', 'pos_discount_limits');

-- ---------- 1. Xodimni Telegram'ga ulash ----------
select pg_temp.as_session('cccccccc-0000-0000-0000-000000000003');
set role authenticated;
select pos_staff_logout();
select pg_temp.check(pos_staff_tg_link('3') ->> 'reason' = 'staff_right', 'kirmagan qurilma ulash havolasini ololmaydi');
select pg_temp.check(pos_pin_check('123456', null, 'login', 'management') ->> 'ok' = 'true', 'Ega kirdi');
select pos_staff_tg_link('3') ->> 'url' as ali_url \gset
select pos_staff_tg_link('1') ->> 'url' as owner_url \gset
select pg_temp.check(:'ali_url' ~ '^https://t\.me/KafeTestBot\?start=st_[0-9a-f]{32}$', 'havola: kafe boti, bir martalik token');
select pg_temp.check(pos_staff_tg_status('3') ->> 'linked' = 'false', 'hali ulanmagan');
do $$ begin
  perform tg_staff_link('00000000000000000000000000000000', 1, 1, '', '');
  raise exception 'FAIL: qurilma tg_staff_link chaqirdi';
exception when insufficient_privilege then raise notice 'ok: tg_staff_link faqat bot (server kaliti)';
end $$;
reset role;
set role service_role;
select pg_temp.check(tg_staff_link(substring(:'ali_url' from 'st_([0-9a-f]{32})'), 5001, 5001, 'Ali', 'ali_tg') ->> 'name' like 'Ali%', 'ofitsiant Telegram''ga ulandi');
select pg_temp.check(tg_staff_link(substring(:'ali_url' from 'st_([0-9a-f]{32})'), 5001, 5001, 'Ali', '') ->> 'reason' = 'expired', 'havola bir martalik');
select pg_temp.check(tg_staff_link(substring(:'owner_url' from 'st_([0-9a-f]{32})'), 5001, 5001, 'Ali', '') ->> 'reason' = 'taken', 'bitta Telegram ikki xodimga ulanmaydi');
select pg_temp.check(tg_staff_link(substring(:'owner_url' from 'st_([0-9a-f]{32})'), 9001, 9001, 'Ega', 'ega_tg') ->> 'ok' = 'true', 'Ega ham ulandi (xavfli hodisa xabarlari)');
reset role;
select pg_temp.check((select data ->> 'telegramOn' from pos_records where collection = 'pos_users' and id = '3') = 'true', 'xodim yozuvida telegramOn (qurilmalarga)');
select pg_temp.check((select tg_name from pos_staff_tg where user_id = '3') = '@ali_tg', 'Telegram nomi saqlandi');
select pg_temp.as_session('cccccccc-0000-0000-0000-000000000003');
set role authenticated;
select pg_temp.check(pos_staff_tg_status('3') ->> 'linked' = 'true', 'holat: ulangan');
-- O'z yozuvidagi belgini qurilma o'zgartira olmaydi (server qaytadan qo'yadi)
select pg_temp.check(pos_push_records('[{"collection":"pos_users","id":"2","data":{"id":2,"name":"Sardor K","role":"cashier","telegramOn":true}}]') -> 'changed' -> 0 -> 'data' ->> 'telegramOn' is null, 'telegramOn belgisini qurilma qo''ya olmaydi');

-- ---------- 2. Smena boshida Telegram kodi ----------
select pg_temp.check(pos_pin_check('246810', null, 'login', 'staff') ->> 'ok' = 'true', 'sozlama o''chiq - kod so''ralmaydi');
select pg_temp.check(pos_pin_check('123456', null, 'login', 'management') ->> 'ok' = 'true', 'Ega qayta kirdi');
select pg_temp.check(jsonb_array_length(pos_push_kv('[{"key":"pos_staff_tg","value":{"enabled":true,"roles":["waiter","cashier"],"hours":12}}]') -> 'rejected') = 0, 'Ega Telegram kodini yoqdi');
select pos_pin_check('246810', null, 'login', 'staff') as r1 \gset
select pg_temp.check((:'r1'::jsonb) ->> 'reason' = 'need_tg_code' and (:'r1'::jsonb) ->> 'name' like 'Ali%', 'ofitsiantdan Telegram kodi so''raldi');
select pg_temp.check((:'r1'::jsonb) #>> '{telegram,sent}' = 'true' and (:'r1'::jsonb) #>> '{telegram,to}' = '@ali_tg', 'kod Telegram navbatiga yozildi');
select (:'r1'::jsonb) ->> 'ticket' as t1 \gset
reset role;
select pg_temp.last_code(5001) as code1 \gset
select pg_temp.check(:'code1' ~ '^\d{6}$', 'xabarda 6 raqamli kod');
select pg_temp.check((select text from pos_tg_outbox where chat_id = 5001 order by id desc limit 1) like '%Kassa%', 'xabarda qurilma nomi');
select pg_temp.check((select staff_id from pos_devices where session_id = 'cccccccc-0000-0000-0000-000000000003') is distinct from '3', 'kod kiritilmaguncha server ofitsiantni tanimaydi');
select pg_temp.as_session('cccccccc-0000-0000-0000-000000000003');
set role authenticated;
select pg_temp.check((pos_device_hello('dev_c', '', '') ->> 'tg_outbox')::int >= 1, 'qurilma navbatda xabar borligini biladi');
select pg_temp.check(pos_auth_step(:'t1', 'telegram', pg_temp.wrong(:'code1')) ->> 'reason' = 'bad_code', 'noto''g''ri kod');
select pg_temp.check(pos_auth_step(:'t1', 'resend') ->> 'reason' = 'wait', 'qayta yuborish 60 soniyadan keyin');
select pos_auth_step(:'t1', 'telegram', :'code1') as r2 \gset
select pg_temp.check((:'r2'::jsonb) ->> 'user_id' = '3' and (:'r2'::jsonb) #>> '{device,staff,id}' = '3', 'to''g''ri kod - ofitsiant kirdi');
select pg_temp.check(((:'r2'::jsonb) #>> '{verifier,tgUntil}')::bigint > 0, 'smena muddati qurilmaga (internetsiz kirish uchun)');
select pg_temp.check(pos_auth_step(:'t1', 'telegram', :'code1') ->> 'reason' = 'expired', 'chipta bir martalik');
select pos_staff_logout();
select pg_temp.check(pos_pin_check('246810', null, 'login', 'staff') ->> 'ok' = 'true', 'smena davomida shu qurilmada qayta kod so''ralmaydi');
reset role;
select pg_temp.as_session('dddddddd-0000-0000-0000-000000000004');
set role authenticated;
select pos_pin_check('246810', null, 'login', 'staff') ->> 'ticket' as t2 \gset
select pg_temp.check(length(:'t2') = 36, 'boshqa qurilmada yana kod so''raladi');
reset role;
select pg_temp.last_code(5001) as code2 \gset
select pg_temp.as_session('cccccccc-0000-0000-0000-000000000003');
set role authenticated;
select pg_temp.check(pos_auth_step(:'t2', 'telegram', :'code2') ->> 'reason' = 'expired', 'chipta faqat o''z qurilmasida ishlaydi');
reset role;
select pg_temp.as_session('dddddddd-0000-0000-0000-000000000004');
set role authenticated;
select pos_auth_step(:'t2', 'telegram', pg_temp.wrong(:'code2'));
select pos_auth_step(:'t2', 'telegram', pg_temp.wrong(:'code2'));
select pos_auth_step(:'t2', 'telegram', pg_temp.wrong(:'code2'));
select pos_auth_step(:'t2', 'telegram', pg_temp.wrong(:'code2'));
select pg_temp.check(pos_auth_step(:'t2', 'telegram', pg_temp.wrong(:'code2')) ->> 'reason' = 'expired', '5 xatodan keyin chipta yopiladi');
select pg_temp.check(pos_auth_step(:'t2', 'telegram', :'code2') ->> 'reason' = 'locked', 'xatolardan keyin qurilma bloklandi');
reset role;
select pg_temp.check(pg_temp.events('auth_locked') >= 1, 'jurnal: qurilma bloklandi');
select pg_temp.check((select count(*) from pos_tg_outbox where chat_id = 9001 and kind = 'alert' and ref = 'auth_locked') = 1, 'Egaga Telegram xabari (blok)');
select pg_temp.check((select count(*) from pos_tg_outbox where chat_id = 5001 and kind = 'alert') = 0, 'ofitsiantga xavfsizlik xabari bormaydi');
update pos_devices set fail_count = 0, locked_until = null;

-- Ulanmagan kassir: oddiy rejimda kiradi, qat'iy rejimda kira olmaydi
select pg_temp.as_session('cccccccc-0000-0000-0000-000000000003');
set role authenticated;
select pg_temp.check(pos_pin_check('1111', null, 'login', 'staff') ->> 'ok' = 'true', 'Telegram ulanmagan kassir kiradi (qat''iy emas)');
select pos_pin_check('123456', null, 'login', 'management');
select pos_push_kv('[{"key":"pos_staff_tg","value":{"enabled":true,"roles":["waiter","cashier"],"hours":12,"strict":true}}]');
select pg_temp.check(pos_pin_check('1111', null, 'login', 'staff') ->> 'reason' = 'tg_unlinked', 'qat''iy rejim: ulanmagan kassir kira olmaydi');
select pg_temp.check(pos_pin_check('123456', null, 'login', 'management') ->> 'ok' = 'true', 'admin roli ro''yxatda yo''q - Egadan kod so''ralmaydi');
select pos_push_kv('[{"key":"pos_staff_tg","value":{"enabled":true,"roles":["waiter","cashier"],"hours":12,"strict":false}}]');

-- Xabarlar navbati (Edge Function ?flush=1)
reset role;
set role service_role;
select tg_outbox_take(50) as ob \gset
select pg_temp.check(jsonb_array_length(:'ob'::jsonb) >= 3, 'navbatdagi xabarlar olindi');
select pg_temp.check(jsonb_array_length(tg_outbox_take(50)) = 0, 'olingan xabar 1 daqiqa qayta berilmaydi');
select tg_outbox_done((select jsonb_agg(jsonb_build_object('id', x -> 'id', 'ok', true)) from jsonb_array_elements(:'ob'::jsonb) x));
reset role;
select pg_temp.check((select count(*) from pos_tg_outbox where sent_at is null) = 0, 'yuborilganlar belgilandi');
set role anon;
do $$ begin
  perform tg_outbox_take(1);
  raise exception 'FAIL: anon navbatni oldi';
exception when insufficient_privilege then raise notice 'ok: navbat faqat bot (server kaliti) uchun';
end $$;
do $$ begin
  perform pos_auth_step(gen_random_uuid(), 'telegram', '1');
  raise exception 'FAIL: anon pos_auth_step';
exception when insufficient_privilege then raise notice 'ok: anon bosqich funksiyasini chaqira olmaydi';
end $$;
reset role;

-- ---------- 3. Passkey (admin, 3-bosqich) ----------
select pg_temp.as_session('cccccccc-0000-0000-0000-000000000003');
set role authenticated;
select pg_temp.check(pos_passkey_begin('kafe.example.uz') ->> 'reason' = 'need_2fa', 'passkey uchun avval Authenticator kerak');
reset role;
update pos_staff_secrets set last_step = 0 where user_id = 'user_1732000000001_cd';
select pg_temp.totp() as code \gset
set role authenticated;
select pg_temp.check(pos_pin_check('111222', :'code', 'login', 'management') ->> 'ok' = 'true', 'TwoFA admin kirdi (hali passkeysiz)');
select pg_temp.check(pos_passkey_begin('https://kafe') ->> 'reason' = 'bad_rp', 'domen noto''g''ri');
select pos_passkey_begin('kafe.example.uz', 'Telefonim') as pk1 \gset
select pg_temp.check((:'pk1'::jsonb) ->> 'rpId' = 'kafe.example.uz' and length((:'pk1'::jsonb) ->> 'challenge') = 43, 'passkey qo''shish boshlandi');
select pg_temp.check(pos_passkey_finish(((:'pk1'::jsonb) ->> 'ticket')::uuid, :'es_reg'::jsonb) ->> 'reason' = 'challenge', 'boshqa challenge bilan imzo rad');
select pg_temp.check(pos_passkey_finish(((:'pk1'::jsonb) ->> 'ticket')::uuid, :'es_reg'::jsonb) ->> 'reason' = 'expired', 'qo''shish chiptasi bir martalik');
select pos_passkey_begin('kafe.example.uz', 'Telefonim') ->> 'ticket' as pk2 \gset
reset role;
update pos_auth_tickets set challenge = :'c1' where id = :'pk2';
set role authenticated;
select pos_passkey_finish(:'pk2', :'es_reg'::jsonb) as pkr \gset
select pg_temp.check((:'pkr'::jsonb) ->> 'ok' = 'true' and (:'pkr'::jsonb) #>> '{passkeys,0,id}' = :'es_id', 'ES256 passkey qo''shildi');
select pos_passkey_begin('kafe.example.uz') ->> 'ticket' as pk3 \gset
reset role;
update pos_auth_tickets set challenge = :'c1' where id = :'pk3';
set role authenticated;
select pg_temp.check(pos_passkey_finish(:'pk3', :'es_reg'::jsonb) ->> 'reason' = 'exists', 'bir passkey ikki marta qo''shilmaydi');
select pos_passkey_begin('kafe.example.uz', 'Kompyuter') ->> 'ticket' as pk4 \gset
reset role;
update pos_auth_tickets set challenge = :'c4' where id = :'pk4';
set role authenticated;
select pg_temp.check(pos_passkey_finish(:'pk4', :'rs_reg'::jsonb) ->> 'ok' = 'true', 'RS256 passkey qo''shildi');
reset role;
select pg_temp.check((select (data ->> 'passkeyCount')::int from pos_records where collection = 'pos_users' and id = 'user_1732000000001_cd') = 2, 'xodim yozuvida passkeyCount');
select pg_temp.check(pg_temp.events('passkey_added') = 2, 'jurnal: passkey qo''shildi');

-- Kirish: PIN + Authenticator + passkey
update pos_staff_secrets set last_step = 0 where user_id = 'user_1732000000001_cd';
select pg_temp.totp() as code \gset
select pg_temp.as_session('cccccccc-0000-0000-0000-000000000003');
set role authenticated;
select pos_pin_check('111222', :'code', 'login', 'management') as r3 \gset
select pg_temp.check((:'r3'::jsonb) ->> 'reason' = 'need_passkey', 'kirishda passkey so''raladi');
select pg_temp.check(jsonb_array_length((:'r3'::jsonb) #> '{passkey,credentials}') = 2 and (:'r3'::jsonb) #>> '{passkey,credentials,0,rpId}' = 'kafe.example.uz', 'passkey ro''yxati va domeni');
select pg_temp.check(((:'r3'::jsonb) #>> '{passkey,backup_left}')::int = 1, 'zaxira kodlar soni');
select (:'r3'::jsonb) ->> 'ticket' as t3 \gset
reset role;
update pos_auth_tickets set challenge = :'c2' where id = :'t3';
set role authenticated;
select pg_temp.check(pos_auth_step(:'t3', 'passkey', :'es_get_bad') ->> 'detail' = 'signature', 'buzilgan imzo rad');
select pg_temp.check(pos_auth_step(:'t3', 'passkey', :'es_get_origin') ->> 'detail' = 'origin', 'boshqa saytdan imzo rad');
select pg_temp.check(pos_auth_step(:'t3', 'passkey', :'es_get_nouv') ->> 'detail' = 'user_verification', 'barmoq izisiz (UV yo''q) rad');
select pos_auth_step(:'t3', 'passkey', :'es_get1') as r4 \gset
select pg_temp.check((:'r4'::jsonb) ->> 'ok' = 'true' and (:'r4'::jsonb) #>> '{device,staff,id}' = 'user_1732000000001_cd', 'passkey bilan kirdi');
select pg_temp.check(jsonb_array_length((:'r4'::jsonb) #> '{verifier,passkeys}') = 2 and (:'r4'::jsonb) #>> '{verifier,passkeys,0,x}' = :'es_x', 'ochiq kalitlar qurilmaga (internetsiz kirish)');
reset role;
update pos_devices set fail_count = 0, locked_until = null;
update pos_staff_secrets set last_step = 0 where user_id = 'user_1732000000001_cd';
select pg_temp.totp() as code \gset
set role authenticated;
select pos_pin_check('111222', :'code', 'login', 'management') ->> 'ticket' as t4 \gset
reset role;
update pos_auth_tickets set challenge = :'c3' where id = :'t4';
set role authenticated;
select pg_temp.check(pos_auth_step(:'t4', 'passkey', :'es_get_replay') ->> 'detail' = 'counter', 'hisoblagich oshmagan imzo (nusxa kalit) rad');
select pg_temp.check(pos_auth_step(:'t4', 'passkey', :'es_get2') ->> 'ok' = 'true', 'keyingi imzo (hisoblagich 2) o''tdi');
-- RS256 bilan kirish
reset role;
update pos_devices set fail_count = 0, locked_until = null;
update pos_staff_secrets set last_step = 0 where user_id = 'user_1732000000001_cd';
select pg_temp.totp() as code \gset
set role authenticated;
select pos_pin_check('111222', :'code', 'login', 'management') ->> 'ticket' as t5 \gset
reset role;
update pos_auth_tickets set challenge = :'c5' where id = :'t5';
set role authenticated;
select pg_temp.check(pos_auth_step(:'t5', 'passkey', :'rs_get1') ->> 'ok' = 'true', 'RS256 passkey bilan kirdi');
-- Rahbar tasdig'ida (verify) passkey so'ralmaydi
reset role;
update pos_staff_secrets set last_step = 0 where user_id = 'user_1732000000001_cd';
select pg_temp.totp() as code \gset
set role authenticated;
select pg_temp.check(pos_pin_check('111222', :'code', 'verify', 'management') ->> 'ok' = 'true', 'rahbar tasdig''ida passkey so''ralmaydi');
-- Passkey qurilmasi yo'q: zaxira kod (Egaga xabar)
reset role;
update pos_staff_secrets set last_step = 0 where user_id = 'user_1732000000001_cd';
select pg_temp.totp() as code \gset
set role authenticated;
select pos_pin_check('111222', :'code', 'login', 'management') ->> 'ticket' as t6 \gset
select pg_temp.check(pos_auth_step(:'t6', 'backup', '1111111111') ->> 'reason' = 'bad_code', 'noto''g''ri zaxira kod');
select pg_temp.check(pos_auth_step(:'t6', 'backup', '09876-54321') ->> 'ok' = 'true', 'zaxira kod bilan kirdi');
reset role;
select pg_temp.check((select (data ->> 'backupCodesLeft') from pos_records where collection = 'pos_users' and id = 'user_1732000000001_cd') = '0', 'zaxira kod ishlatildi (qolmadi)');
select pg_temp.check((select count(*) from pos_tg_outbox where chat_id = 9001 and ref = 'passkey_backup') = 1, 'Egaga xabar: passkey o''rniga zaxira kod');
-- Yangi qurilmani tasdiqlash ham passkey bilan
update pos_devices set fail_count = 0, locked_until = null;
update pos_staff_secrets set last_step = 0 where user_id = 'user_1732000000001_cd';
select pg_temp.totp() as code \gset
select pg_temp.as_session('eeeeeeee-0000-0000-0000-000000000005');
set role authenticated;
select pg_temp.check(pos_device_hello('dev_e', '', 'Planshet UA') ->> 'status' = 'pending', 'yangi qurilma kutmoqda');
select pos_pin_check('111222', :'code', 'approve', null, 'totp', 'Yangi planshet') as r5 \gset
select pg_temp.check((:'r5'::jsonb) ->> 'reason' = 'need_passkey', 'qurilmani tasdiqlashda passkey so''raladi');
reset role;
update pos_auth_tickets set challenge = :'c6' where id = ((:'r5'::jsonb) ->> 'ticket')::uuid;
set role authenticated;
select pg_temp.check(pos_auth_step(((:'r5'::jsonb) ->> 'ticket')::uuid, 'passkey', :'rs_get2') #>> '{device,status}' = 'trusted', 'qurilma passkey bilan tasdiqlandi');
reset role;
select pg_temp.check(pg_temp.events('device_pending') >= 1 and pg_temp.events('device_approved') >= 1, 'jurnal: yangi qurilma va tasdiq');
-- O'chirish: Admin2 (tayinlamagan) ololmaydi, Ega o'chiradi
select pg_temp.as_session('dddddddd-0000-0000-0000-000000000004');
set role authenticated;
select pg_temp.check(pos_pin_check('654321', null, 'login', 'management') ->> 'ok' = 'true', 'Admin2 kirdi');
select pg_temp.check(pos_passkey_remove('user_1732000000001_cd', :'es_id') ->> 'reason' = 'staff_right', 'boshqa adminning passkey''ini o''chira olmaydi');
select pg_temp.check(pos_passkey_list('user_1732000000001_cd') ->> 'reason' = 'staff_right', 'boshqa adminning passkey ro''yxatini ko''rmaydi');
select pg_temp.check(pos_pin_check('123456', null, 'login', 'management') ->> 'ok' = 'true', 'Ega kirdi');
select pg_temp.check(jsonb_array_length(pos_passkey_list('user_1732000000001_cd') -> 'passkeys') = 2, 'Ega ro''yxatni ko''radi');
select pg_temp.check(jsonb_array_length(pos_passkey_remove('user_1732000000001_cd', :'es_id') -> 'passkeys') = 1, 'Ega passkey''ni o''chirdi (telefon yo''qoldi)');
reset role;
select pg_temp.check((select (data ->> 'passkeyCount')::int from pos_records where collection = 'pos_users' and id = 'user_1732000000001_cd') = 1, 'passkeyCount kamaydi');

-- ---------- 4. Chegirma chegarasi rol bo'yicha ----------
select pg_temp.as_session('dddddddd-0000-0000-0000-000000000004');
set role authenticated;
select pg_temp.check(jsonb_array_length(pos_push_kv('[{"key":"pos_discount_limits","value":{"enabled":true,"roles":{"cashier":{"percent":10},"admin":{"percent":30,"sum":200000}}}}]') -> 'rejected') = 0, 'Ega chegirma chegarasini o''rnatdi');
select pos_pin_check('654321', null, 'login', 'management');
select pg_temp.check(pos_push_kv('[{"key":"pos_discount_limits","value":{"enabled":false}}]') -> 'rejected' -> 0 ->> 'reason' = 'owner_only', 'admin chegarani o''zgartira olmaydi (faqat Ega)');
select pg_temp.check(pos_pin_check('1111', null, 'login', 'staff') ->> 'ok' = 'true', 'kassir kirdi');
select pos_push_records('[{"collection":"pos_orders","id":"d1","data":{"id":"d1","table":"5-Stol","subTotal":100000,"serviceFeeAmount":0,"manualDiscount":5000,"discountBy":{"id":"2","name":"Sardor"}}}]');
reset role;
select pg_temp.check(pg_temp.events('discount_limit') = 0, '5% - kassir chegarasi ichida');
set role authenticated;
select pos_push_records('[{"collection":"pos_orders","id":"d2","data":{"id":"d2","table":"6-Stol","subTotal":100000,"serviceFeeAmount":0,"manualDiscount":20000,"discountBy":{"id":"2","name":"Sardor"}}}]');
reset role;
select pg_temp.check(pg_temp.events('discount_limit') = 1, '20% tasdiqsiz - jurnalga tushdi');
set role authenticated;
select pos_push_records('[{"collection":"pos_orders","id":"d2","data":{"id":"d2","table":"6-Stol","status":"To''langan","subTotal":100000,"serviceFeeAmount":0,"manualDiscount":20000,"discountBy":{"id":"2","name":"Sardor"}}}]');
reset role;
select pg_temp.check(pg_temp.events('discount_limit') = 1, 'o''sha chegirma qayta yozilsa takrorlanmaydi');
set role authenticated;
select pos_push_records('[{"collection":"pos_orders","id":"d3","data":{"id":"d3","table":"7-Stol","subTotal":90000,"serviceFeeAmount":10000,"manualDiscount":20000,"discountBy":{"id":"2"},"discountApprovedBy":{"id":"user_1732000000000_ab","name":"Admin2"}}}]');
reset role;
select pg_temp.check(pg_temp.events('discount_limit') = 1, '20% admin tasdig''i bilan (chegarasi 30%)');
set role authenticated;
select pos_push_records('[{"collection":"pos_orders","id":"d4","data":{"id":"d4","table":"8-Stol","subTotal":100000,"serviceFeeAmount":0,"manualDiscount":50000,"discountBy":{"id":"2"},"discountApprovedBy":{"id":"user_1732000000000_ab","name":"Admin2"}}}]');
reset role;
select pg_temp.check(pg_temp.events('discount_limit') = 2, '50% - admin chegarasidan ham oshdi');
set role authenticated;
select pos_push_records('[{"collection":"pos_orders","id":"d5","data":{"id":"d5","table":"9-Stol","subTotal":100000,"serviceFeeAmount":0,"manualDiscount":50000,"discountBy":{"id":"2"},"discountApprovedBy":{"id":"1","name":"Admin"}}}]');
reset role;
select pg_temp.check(pg_temp.events('discount_limit') = 2, 'Ega tasdig''i - cheklovsiz');
set role authenticated;
select pos_push_records('[{"collection":"pos_orders","id":"d6","data":{"id":"d6","table":"Olib ketish","subTotal":1000000,"serviceFeeAmount":0,"manualDiscount":250000,"discountBy":{"id":"2"},"discountApprovedBy":{"id":"user_1732000000000_ab","name":"Admin2"}}}]');
reset role;
select pg_temp.check(pg_temp.events('discount_limit') = 3, '25%, lekin 200 000 so''mdan ko''p - so''m chegarasi');
set role authenticated;
reset role;
select pg_temp.check((select details ->> 'percent' from pos_security_events where kind = 'discount_limit' order by id limit 1) = '20.00', 'jurnalda foiz');
select pg_temp.check((select subject from pos_security_events where kind = 'discount_limit' order by id desc limit 1) like '%-250 000 so''m (25.00%). Admin%chegarasi: 30%, 200 000 so''m', 'jurnal matni: summa va chegara');
select pg_temp.check((select staff_name from pos_security_events where kind = 'passkey_backup' limit 1) = 'TwoFA', 'kirish hodisasi kirayotgan xodimniki');
select pg_temp.check((select count(*) from pos_tg_outbox where chat_id = 9001 and ref = 'discount_limit') = 1, 'Egaga xabar (10 daqiqada bir marta)');

-- ---------- 5. Shubhali amallar hisoboti ----------
select pg_temp.as_session('dddddddd-0000-0000-0000-000000000004');
set role authenticated;
select pg_temp.check(pos_security_report() ->> 'reason' = 'logs_right', 'kassir hisobotni ko''rmaydi');
select pos_pin_check('654321', null, 'login', 'management');
select pg_temp.check(pos_security_report() ->> 'reason' = 'logs_right', '"Jurnal" huquqisiz admin ko''rmaydi');
select pg_temp.check(pos_push_kv('[{"key":"pos_cafe_name","value":"Boshqa nom"}]') -> 'rejected' -> 0 ->> 'reason' = 'settings_right', 'Admin2 sozlamani o''zgartira olmaydi');
reset role;
select pos_make_pin_hash('135790') as newpin \gset
set role authenticated;
select pos_pin_check('123456', null, 'login', 'management');
select pg_temp.check(jsonb_array_length(pos_push_records((select jsonb_build_array(jsonb_build_object('collection', 'pos_users', 'id', '2', 'data', data || jsonb_build_object('pinHash', :'newpin'::text, 'pinLength', 6, 'pinSetAt', 1900000000000))) from pos_records where collection = 'pos_users' and id = '2')) -> 'rejected') = 0, 'Ega kassirga yangi PIN berdi');
select pos_security_report(null, null, 500) as rep \gset
select pg_temp.check((:'rep'::jsonb) ->> 'ok' = 'true', 'Ega hisobotni ko''radi');
select pg_temp.check((select count(distinct e ->> 'kind') from jsonb_array_elements((:'rep'::jsonb) -> 'events') e
  where e ->> 'kind' in ('tg_linked', 'tg_code_sent', 'auth_fail', 'auth_locked', 'passkey_added', 'passkey_backup', 'passkey_removed',
                         'discount_limit', 'security_settings', 'device_pending', 'device_approved', 'write_rejected', 'pin_reset', 'tg_unlinked_login')) = 14,
  'hisobotda barcha turdagi hodisalar');
select pg_temp.check((select e ->> 'device' from jsonb_array_elements((:'rep'::jsonb) -> 'events') e where e ->> 'kind' = 'write_rejected' limit 1) = 'Oshxona'
  and (select e ->> 'staff' from jsonb_array_elements((:'rep'::jsonb) -> 'events') e where e ->> 'kind' = 'write_rejected' limit 1) like 'Admin%', 'hodisada qurilma va xodim');
select pg_temp.check(jsonb_array_length(pos_security_report(extract(epoch from now() + interval '1 hour')::bigint * 1000, null) -> 'events') = 0, 'davr bo''yicha filtr');
do $$ begin
  perform 1 from pos_security_events;
  raise exception 'FAIL: jurnal jadvali o''qildi';
exception when insufficient_privilege then raise notice 'ok: jurnal jadvali to''g''ridan-to''g''ri yopiq';
end $$;

-- ---------- 6. Telegram'ni uzish ----------
select pg_temp.check(pos_staff_tg_unlink('3') ->> 'ok' = 'true', 'Ega ofitsiantning Telegram''ini uzdi');
reset role;
select pg_temp.check((select data ->> 'telegramOn' from pos_records where collection = 'pos_users' and id = '3') is null, 'telegramOn olib tashlandi');
select pg_temp.as_session('eeeeeeee-0000-0000-0000-000000000005');
set role authenticated;
select pg_temp.check(pos_pin_check('246810', null, 'login', 'staff') ->> 'ok' = 'true', 'uzilgan xodim (qat''iy emas) kodsiz kiradi');
reset role;
delete from pos_kv where key in ('pos_staff_tg', 'pos_discount_limits');
select 'XODIM KIRISHI SINOVI O''TDI' as natija;
