-- Cafe POS: mijoz telefonini kafening Telegram boti orqali tasdiqlash (6-bosqich, 3-qadam, 1-qism).
-- schema.sql dan KEYIN, SQL Editor'da ishga tushiring. Qayta ishga tushirish xavfsiz (ma'lumot o'chmaydi).
-- Bot: supabase/functions/telegram-bot/index.ts (Supabase Edge Function). Sozlash: SUPABASE.md, 7-bo'lim.
--
-- Qanday ishlaydi:
--  1) Mijoz QR sahifada "📱 Raqamni tasdiqlash" ni bosadi: cust_phone_start bir martalik token (id) va
--     maxfiy kalit (secret) beradi. Kalit faqat telefonda qoladi, serverda faqat xeshi.
--  2) Telefon t.me/<bot>?start=<id> ni ochadi. Bot "/start <id>" ni oladi va tokenni shu Telegram
--     foydalanuvchisiga bog'laydi (tg_phone_bind), "📱 Raqamimni yuborish" tugmasini ko'rsatadi.
--  3) Mijoz tugmani bosadi: Telegram raqamni yuboradi. Bot raqam aynan yuborgan odamniki ekanini
--     tekshiradi (contact.user_id = from.id) va serverga yozadi (tg_phone_confirm).
--  4) QR sahifa holatni so'rab turadi (cust_phone_status) va o'zi davom etadi: raqam tasdiqlandi.
--     Keyingi QR-buyurtmalarda xodim "✅ Tasdiqlangan mijoz" belgisini ko'radi (qr.sql -> qr_submit_order).
--
-- Xavfsizlik:
--  * Bot tokeni faqat Edge Function sirida (TELEGRAM_BOT_TOKEN): qurilmalarda va bazada yo'q.
--  * tg_* funksiyalarni faqat server kaliti (service_role, Edge Function) chaqira oladi.
--  * Jadvallar mijozga va xodim qurilmalariga yopiq (RLS, siyosat yo'q): faqat shu funksiyalar orqali.
--  * Holatni faqat maxfiy kaliti bor telefon ko'radi. Token tarqalsa ham raqam ko'rinmaydi.
--  * Cheklov: umumiy daqiqasiga 60 ta, bitta tarmoq manzilidan 10 daqiqada 10 ta yangi tasdiq;
--    bitta Telegram foydalanuvchisi 10 daqiqada 10 ta. Tasdiqlanmagan token 15 daqiqada eskiradi,
--    tasdiqlangan raqam telefonda 180 kun saqlanadi (ishlatilsa uzayadi).

-- 1) Tasdiqlash sessiyalari (har urinish - alohida qator; tasdiqlangach shu telefonning "kirishi")
create table if not exists public.pos_phone_sessions (
  id           text        primary key,            -- bir martalik token: t.me/<bot>?start=<id>
  secret_hash  text        not null,               -- telefondagi maxfiy kalitning sha256 xeshi
  status       text        not null default 'pending'
                           check (status in ('pending', 'bound', 'verified')),
  client_hash  text        not null default '',    -- tarmoq manzili xeshi (cheklov uchun)
  tg_user_id   bigint,
  tg_chat_id   bigint,
  phone        text,                               -- +998901234567
  first_name   text,
  created_at   timestamptz not null default now(),
  bound_at     timestamptz,
  verified_at  timestamptz,
  last_seen_at timestamptz,
  expires_at   timestamptz not null default now() + interval '15 minutes'
);
create index if not exists pos_phone_sessions_expires_idx on public.pos_phone_sessions (expires_at);
create index if not exists pos_phone_sessions_created_idx on public.pos_phone_sessions (created_at);
create index if not exists pos_phone_sessions_tg_idx on public.pos_phone_sessions (tg_user_id, bound_at);

-- 2) Tasdiqlangan mijozlar ro'yxati (mijoz ilovasi: profil, bonus, tarix - supabase/app.sql)
create table if not exists public.pos_customer_phones (
  phone             text        primary key,
  tg_user_id        bigint,
  first_name        text,
  username          text,
  first_verified_at timestamptz not null default now(),
  last_verified_at  timestamptz not null default now(),
  verify_count      int         not null default 1,
  -- Tasodifiy belgi (raqamdan hosil qilinmaydi): QR so'rovi va bronda xodimga raqam o'rniga shu boradi.
  -- Mijoz tarixini topish va kassada bonus uchun raqamni olish (faqat kassir) shu orqali (app.sql)
  ref               text        default replace(gen_random_uuid()::text, '-', '')
);
-- Eski bazada ustun yo'q bo'lsa qo'shiladi va to'ldiriladi
alter table public.pos_customer_phones add column if not exists ref text;
alter table public.pos_customer_phones alter column ref set default replace(gen_random_uuid()::text, '-', '');
update public.pos_customer_phones set ref = default where ref is null;
create unique index if not exists pos_customer_phones_ref_idx on public.pos_customer_phones (ref);

-- 3) Bot ma'lumoti (Edge Function "?setup=1" yozadi): faqat foydalanuvchi nomi, token emas
create table if not exists public.pos_tg_bot (
  id        int         primary key default 1 check (id = 1),
  username  text,
  linked_at timestamptz
);

alter table public.pos_phone_sessions enable row level security;
alter table public.pos_customer_phones enable row level security;
alter table public.pos_tg_bot enable row level security;
revoke all on table public.pos_phone_sessions from anon, authenticated;
revoke all on table public.pos_customer_phones from anon, authenticated;
revoke all on table public.pos_tg_bot from anon, authenticated;

-- Yordamchi: maxfiy kalit xeshi
create or replace function public.cust_secret_hash(p_secret text)
returns text
language sql immutable
as $$ select encode(sha256(convert_to(coalesce(p_secret, ''), 'UTF8')), 'hex') $$;

-- Yordamchi: so'rov yuborgan tarmoq manzili (Supabase API sarlavhasidan) xeshi. Bo'lmasa ''
create or replace function public.cust_client_hash()
returns text
language plpgsql stable
as $$
declare
  v_h  jsonb;
  v_ip text;
begin
  begin
    v_h := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb;
  exception when others then
    v_h := '{}'::jsonb;
  end;
  v_ip := trim(split_part(coalesce(v_h ->> 'cf-connecting-ip', v_h ->> 'x-real-ip', v_h ->> 'x-forwarded-for', ''), ',', 1));
  if v_ip = '' then
    return '';
  end if;
  return left(encode(sha256(convert_to(v_ip, 'UTF8')), 'hex'), 16);
end;
$$;

-- Yordamchi: xodim ekrani uchun yashirin raqam: +998 90 *** ** 67
create or replace function public.cust_phone_mask(p_phone text)
returns text
language sql immutable
as $$
  select case
    when p_phone is null or p_phone = '' then ''
    when p_phone ~ '^\+998[0-9]{9}$' then '+998 ' || substr(p_phone, 5, 2) || ' *** ** ' || right(p_phone, 2)
    else left(p_phone, 4) || ' *** ' || right(p_phone, 2)
  end
$$;

-- 4) Mijoz sahifasi: tasdiqlash yoqilganmi (bot ulanganmi)
create or replace function public.cust_phone_config()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'ok', true,
    'bot', (select nullif(username, '') from pos_tg_bot where id = 1)
  );
$$;

-- 5) Yangi tasdiqlash: token (havolaga) va maxfiy kalit (faqat telefonda)
create or replace function public.cust_phone_start()
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_bot    text;
  v_client text := cust_client_hash();
  v_n      int;
  v_id     text;
  v_secret text;
begin
  select nullif(username, '') into v_bot from pos_tg_bot where id = 1;
  if v_bot is null then
    raise exception using message = 'Telefonni tasdiqlash hozircha yoqilmagan', hint = 'off';
  end if;

  -- Eskirgan tokenlar va muddati o'tgan kirishlar tozalanadi
  delete from pos_phone_sessions where expires_at < now();

  select count(*) into v_n from pos_phone_sessions where created_at > now() - interval '1 minute';
  if v_n >= 60 then
    raise exception using message = 'Hozir so''rovlar juda ko''p. Bir daqiqadan keyin qayta urinib ko''ring', hint = 'rate';
  end if;
  if v_client <> '' then
    select count(*) into v_n from pos_phone_sessions
     where client_hash = v_client and created_at > now() - interval '10 minutes';
    if v_n >= 10 then
      raise exception using message = 'Juda ko''p urinish. 10 daqiqadan keyin qayta urinib ko''ring', hint = 'rate';
    end if;
  end if;

  v_id := replace(gen_random_uuid()::text, '-', '');
  v_secret := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into pos_phone_sessions (id, secret_hash, client_hash)
  values (v_id, cust_secret_hash(v_secret), v_client);

  return jsonb_build_object('ok', true, 'id', v_id, 'secret', v_secret, 'bot', v_bot, 'expires_in', 900);
end;
$$;

-- 6) Holat (faqat maxfiy kalit bilan): pending -> bound (botda Start bosildi) -> verified | expired
create or replace function public.cust_phone_status(p_id text, p_secret text)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  r pos_phone_sessions;
begin
  if coalesce(p_id, '') !~ '^[0-9a-f]{32}$' or coalesce(p_secret, '') !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('status', 'expired');
  end if;
  select * into r from pos_phone_sessions
   where id = p_id and secret_hash = cust_secret_hash(p_secret) and expires_at > now();
  if not found then
    return jsonb_build_object('status', 'expired');
  end if;
  if r.status = 'verified' then
    -- Ishlatilayotgan kirish uzayadi (soatiga bir marta yoziladi)
    if r.last_seen_at is null or r.last_seen_at < now() - interval '1 hour' then
      update pos_phone_sessions set last_seen_at = now(), expires_at = now() + interval '180 days' where id = r.id;
    end if;
    return jsonb_build_object(
      'status', 'verified',
      'phone', r.phone,
      'name', coalesce(r.first_name, ''),
      'verifiedAt', floor(extract(epoch from r.verified_at) * 1000)
    );
  end if;
  return jsonb_build_object('status', r.status,
                            'expiresIn', greatest(0, floor(extract(epoch from (r.expires_at - now())))));
end;
$$;

-- 7) Mijoz "Raqamni o'chirish" ni bosdi (shu telefondagi kirish bekor bo'ladi)
create or replace function public.cust_phone_forget(p_id text, p_secret text)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
begin
  delete from pos_phone_sessions where id = p_id and secret_hash = cust_secret_hash(p_secret);
  return jsonb_build_object('ok', true);
end;
$$;

-- 8) QR-buyurtmaga mijoz belgisi (qr.sql -> qr_submit_order chaqiradi). p_ctx: { cs: id, cst: secret }.
--    Xodim qurilmalariga faqat ism, yashirin raqam va ref (tasodifiy belgi) boradi (to'liq raqam emas).
create or replace function public.cust_phone_of_ctx(p_ctx jsonb)
returns jsonb
language plpgsql stable security definer set search_path = public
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
  select s.phone, s.first_name, c.ref into v_phone, v_name, v_ref
    from pos_phone_sessions s
    left join pos_customer_phones c on c.phone = s.phone
   where s.id = v_id and s.secret_hash = cust_secret_hash(v_secret) and s.status = 'verified' and s.expires_at > now();
  if v_phone is null then
    return null;
  end if;
  return jsonb_build_object('name', left(coalesce(v_name, ''), 64), 'phoneMasked', cust_phone_mask(v_phone), 'verified', 'telegram')
         || case when coalesce(v_ref, '') <> '' then jsonb_build_object('ref', v_ref) else '{}'::jsonb end;
end;
$$;

-- 9) Bot (Edge Function): "/start <token>" - tokenni Telegram foydalanuvchisiga bog'lash
create or replace function public.tg_phone_bind(p_id text, p_tg_user bigint, p_chat bigint, p_first_name text default '')
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  r      pos_phone_sessions;
  v_n    int;
  v_cafe text := (select value #>> '{}' from pos_kv where key = 'pos_cafe_name');
begin
  if coalesce(p_id, '') !~ '^[0-9a-f]{32}$' or p_tg_user is null then
    return jsonb_build_object('ok', false, 'reason', 'expired', 'cafe', v_cafe);
  end if;
  select count(*) into v_n from pos_phone_sessions
   where tg_user_id = p_tg_user and bound_at > now() - interval '10 minutes';
  if v_n >= 10 then
    return jsonb_build_object('ok', false, 'reason', 'rate', 'cafe', v_cafe);
  end if;

  select * into r from pos_phone_sessions where id = p_id for update;
  if not found or r.expires_at <= now() then
    return jsonb_build_object('ok', false, 'reason', 'expired', 'cafe', v_cafe);
  end if;
  if r.status = 'verified' then
    return jsonb_build_object('ok', false, 'reason', case when r.tg_user_id = p_tg_user then 'done' else 'taken' end,
                              'cafe', v_cafe);
  end if;
  if r.status = 'bound' and r.tg_user_id is distinct from p_tg_user then
    return jsonb_build_object('ok', false, 'reason', 'taken', 'cafe', v_cafe);
  end if;

  update pos_phone_sessions
     set status = 'bound', tg_user_id = p_tg_user, tg_chat_id = p_chat,
         first_name = left(coalesce(p_first_name, ''), 64), bound_at = now()
   where id = p_id;
  return jsonb_build_object('ok', true, 'cafe', v_cafe);
end;
$$;

-- 10) Bot (Edge Function): mijoz "📱 Raqamimni yuborish" ni bosdi. Raqam o'ziniki ekanini bot tekshirgan
--     (contact.user_id = from.id). Shu foydalanuvchiga bog'langan eng so'nggi token tasdiqlanadi.
create or replace function public.tg_phone_confirm(p_tg_user bigint, p_phone text,
                                                   p_first_name text default '', p_username text default '')
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_phone text := '+' || regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_id    text;
  v_name  text := nullif(left(trim(coalesce(p_first_name, '')), 64), '');
begin
  if v_phone !~ '^\+[0-9]{7,15}$' or p_tg_user is null then
    return jsonb_build_object('ok', false, 'reason', 'bad_phone');
  end if;
  select id into v_id from pos_phone_sessions
   where tg_user_id = p_tg_user and status = 'bound' and expires_at > now()
   order by bound_at desc
   limit 1
   for update;
  if v_id is null then
    return jsonb_build_object('ok', false, 'reason', 'no_session');
  end if;

  update pos_phone_sessions
     set status = 'verified', phone = v_phone, first_name = coalesce(v_name, first_name),
         verified_at = now(), last_seen_at = now(), expires_at = now() + interval '180 days'
   where id = v_id;

  insert into pos_customer_phones (phone, tg_user_id, first_name, username)
  values (v_phone, p_tg_user, v_name, nullif(left(coalesce(p_username, ''), 64), ''))
  on conflict (phone) do update
    set tg_user_id = excluded.tg_user_id,
        first_name = coalesce(excluded.first_name, pos_customer_phones.first_name),
        username = coalesce(excluded.username, pos_customer_phones.username),
        last_verified_at = now(),
        verify_count = pos_customer_phones.verify_count + 1;

  return jsonb_build_object('ok', true, 'phone', v_phone);
end;
$$;

-- 11) Bot (Edge Function "?setup=1"): botning foydalanuvchi nomi (havola uchun)
create or replace function public.tg_bot_save(p_username text)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_old text;
begin
  if coalesce(p_username, '') !~ '^[A-Za-z][A-Za-z0-9_]{3,31}$' then
    raise exception 'Bot nomi noto''g''ri: %', p_username;
  end if;
  select username into v_old from pos_tg_bot where id = 1;
  if v_old is not distinct from p_username then
    return jsonb_build_object('ok', true, 'changed', false);
  end if;
  insert into pos_tg_bot (id, username, linked_at) values (1, p_username, now())
  on conflict (id) do update set username = excluded.username, linked_at = now();
  return jsonb_build_object('ok', true, 'changed', true);
end;
$$;

-- Ruxsatlar. Supabase yangi funksiyaga anon ruxsatini o'zi beradi, shuning uchun avval hammasidan olinadi.
revoke all on function public.cust_secret_hash(text) from public, anon, authenticated;
revoke all on function public.cust_client_hash() from public, anon, authenticated;
revoke all on function public.cust_phone_mask(text) from public, anon, authenticated;
revoke all on function public.cust_phone_of_ctx(jsonb) from public, anon, authenticated;
revoke all on function public.cust_phone_config() from public;
revoke all on function public.cust_phone_start() from public;
revoke all on function public.cust_phone_status(text, text) from public;
revoke all on function public.cust_phone_forget(text, text) from public;
revoke all on function public.tg_phone_bind(text, bigint, bigint, text) from public, anon, authenticated;
revoke all on function public.tg_phone_confirm(bigint, text, text, text) from public, anon, authenticated;
revoke all on function public.tg_bot_save(text) from public, anon, authenticated;

grant execute on function public.cust_phone_config() to anon, authenticated;
grant execute on function public.cust_phone_start() to anon, authenticated;
grant execute on function public.cust_phone_status(text, text) to anon, authenticated;
grant execute on function public.cust_phone_forget(text, text) to anon, authenticated;
grant execute on function public.tg_phone_bind(text, bigint, bigint, text) to service_role;
grant execute on function public.tg_phone_confirm(bigint, text, text, text) to service_role;
grant execute on function public.tg_bot_save(text) to service_role;

-- Supabase API (PostgREST) yangi funksiyalarni darhol ko'rsin
notify pgrst, 'reload schema';
