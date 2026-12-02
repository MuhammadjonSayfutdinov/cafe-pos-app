-- Cafe POS: server xavfsizligi (6-bosqich, 2-qadam).
-- schema.sql, qr.sql va storage.sql dan KEYIN, SQL Editor'da ishga tushiring.
-- Qayta ishga tushirish xavfsiz: ma'lumot o'chmaydi, funksiyalar yangilanadi.
-- Dastur yangilanganda shu faylni yana bir marta TO'LIQ ishga tushiring.
--
-- Nima o'zgaradi:
--  1. Ishonchli qurilmalar. Kafe hisobiga (email + parol) ulangan har bir qurilma (brauzer sessiyasi)
--     alohida yoziladi. Yangi qurilma "tasdiqlanmagan": Ega yoki admin shu qurilmaning o'zida PIN'ini
--     kiritadi yoki boshqa qurilmada "📱 Qurilmalar" ro'yxatida tasdiqlaydi. Tasdiqlanmagan qurilma hech
--     narsa o'qiy olmaydi va yoza olmaydi. Kafe paroli tarqalib ketsa ham ma'lumot himoyalangan.
--     Shu fayl birinchi marta ishga tushganda ulangan barcha qurilmalar avtomatik ishonchli bo'ladi.
--  2. PIN va Authenticator siri serverda. Xodimlar ro'yxatida (pos_users) endi PIN xeshi va ikki
--     bosqichli kirish siri yo'q: ular faqat pos_staff_secrets da, uni hech kim to'g'ridan-to'g'ri
--     o'qiy olmaydi. PIN serverda tekshiriladi (pos_pin_check), 5 xatodan keyin qurilma bloklanadi.
--  3. Kim nimani ko'radi (RLS). Xodim PIN bilan kirganda server qurilmaga uning rolini yozadi.
--     Mijozlar, xarajatlar, smenalar, ombor tarixi va audit jurnali faqat ruxsati borlarga ko'rinadi
--     (ofitsiant, oshpaz, kuryer ko'rmaydi; kassir - mijoz, xarajat, smena; admin - huquqlariga qarab).
--  4. Yozish faqat server funksiyalari orqali (pos_push_records, pos_push_kv): xodimlar, menyu narxi
--     va sozlamalarni faqat huquqi bor admin o'zgartiradi; audit jurnaliga faqat qo'shiladi.
--  5. Kiosk (kafe ichidagi mijoz ekrani, 9-bo'lim): kafe hisobiga ulanmaydi, ekranidagi 6 raqamli ulash kodini
--     Ega yoki "Tizim sozlamalari" huquqli admin "🖥️ Kiosklar" da kiritadi. Kiosk hech narsa o'qiy olmaydi va
--     yoza olmaydi: faqat menyu va yangi buyurtma (supabase/kiosk.sql). Bloklansa darhol to'xtaydi.
--  6. Kirishning qo'shimcha bosqichlari (10-bo'lim): xodimga smena boshida kafe Telegram boti orqali kod
--     (admin yoqadi, rollar bo'yicha), admin uchun passkey (barmoq izi / yuz / qurilma PIN'i) - imzo serverda
--     tekshiriladi. Shubhali amallar jurnali (pos_security_events) va xavfli hodisa haqida Egaga Telegram xabari.
--     Chegirma chegarasi rol bo'yicha (pos_discount_limits, faqat Ega o'zgartiradi): oshgani jurnalga tushadi.
--     Telegram uchun supabase/phone.sql va Edge Function "telegram-bot" kerak (SUPABASE.md, 7 va 10-bo'lim).
--
-- Diqqat: avval dasturning yangi versiyasi barcha qurilmalarga yetib borsin (sarlavhadagi versiya),
-- keyin shu faylni ishga tushiring. Eski versiyadagi qurilma yangilanmaguncha yoza olmaydi.

create extension if not exists pgcrypto with schema extensions;

-- ============================================================
-- 1) Jadvallar (faqat server funksiyalari ishlatadi)
-- ============================================================
create table if not exists public.pos_devices (
  session_id      uuid        primary key,       -- Supabase sessiyasi (JWT dagi session_id)
  auth_uid        uuid,
  device_key      text,                          -- qurilmadagi pos_device_id (faqat ko'rsatish uchun)
  label           text        not null default '',
  status          text        not null default 'pending',  -- pending | trusted | revoked
  user_agent      text,
  created_at      timestamptz not null default now(),
  approved_at     timestamptz,
  approved_by     text,
  last_seen_at    timestamptz not null default now(),
  bootstrap_until timestamptz,                   -- yangi kafe: birinchi qurilma 1 soat to'liq yoza oladi
  full_access     boolean     not null default false,
  staff_id        text,                          -- shu qurilmada PIN bilan (serverda) kirgan xodim
  staff_name      text,
  staff_until     timestamptz,
  fail_count      integer     not null default 0,
  locked_until    timestamptz,
  probe_count     integer     not null default 0,
  probe_window    timestamptz
);

-- Kiosk (6-bosqich, 4-qadam): kafe ichidagi mijoz ekrani ham shu jadvalda, lekin kafe hisobiga ulanmaydi.
--  kind = 'kiosk', session_id - server bergan tasodifiy id (Supabase sessiyasi emas), kiosk_token_hash - kioskdagi
--  maxfiy kalitning xeshi. Holat: pending (ulash kodi ekranda) -> kiosk (admin tasdiqladi) -> revoked.
--  Kiosk holati hech qachon 'trusted' bo'lmaydi: xodim qurilmasi tekshiruvlari (status = 'trusted') uni o'tkazmaydi
alter table public.pos_devices add column if not exists kind text not null default 'staff';
alter table public.pos_devices add column if not exists kiosk_token_hash text;
alter table public.pos_devices add column if not exists pair_code text;
alter table public.pos_devices add column if not exists pair_until timestamptz;
alter table public.pos_devices add column if not exists kiosk_layout text not null default 'auto';
create unique index if not exists pos_devices_kiosk_token_idx on public.pos_devices (kiosk_token_hash)
  where kiosk_token_hash is not null;

create table if not exists public.pos_staff_secrets (
  user_id        text        primary key,
  pin_hash       text,                           -- s1$<takror>$<tuz>$<xesh> (src/utils/pinHash.ts)
  pin_length     integer,
  pin_set_at     bigint      not null default 0,  -- ms; 0 - shu fayldan oldin o'rnatilgan PIN
  pin_sample     boolean     not null default false,
  two_factor     jsonb,                          -- { type, secret, enabledAt, backupCodes }
  two_factor_at  bigint      not null default 0,
  last_step      bigint      not null default 0,  -- oxirgi qabul qilingan Authenticator qadami
  updated_at     timestamptz not null default now()
);

create table if not exists public.pos_auth_failures (
  id          bigserial   primary key,
  at          timestamptz not null default now(),
  session_id  uuid,
  trusted     boolean     not null default false
);
create index if not exists pos_auth_failures_at_idx on public.pos_auth_failures (at);

create table if not exists public.pos_security_meta (
  key   text primary key,
  value jsonb
);

-- 10-bo'lim jadvallari (kirish bosqichlari, Telegram, shubhali amallar)
-- Admin passkey'lari (ochiq kalitlar): [{ id, alg, x, y | n, e, rpId, label, createdAt, signCount, lastUsedAt }]
alter table public.pos_staff_secrets add column if not exists passkeys jsonb not null default '[]'::jsonb;

-- Kirishning keyingi bosqichi: PIN (va Authenticator) to'g'ri, endi passkey yoki Telegram kodi kutilmoqda.
-- Chipta (id) faqat shu qurilma sessiyasida ishlaydi, 10 daqiqa, 5 ta xato urinish
create table if not exists public.pos_auth_tickets (
  id          uuid        primary key default gen_random_uuid(),
  session_id  uuid        not null,
  user_id     text        not null,
  mode        text        not null,           -- login | approve | register (passkey qo'shish)
  label       text,
  stage       text        not null,           -- passkey | telegram | register
  challenge   text,                           -- passkey: 32 bayt (hex)
  rp_id       text,                           -- passkey qo'shishda: sayt domeni
  code_hash   text,                           -- Telegram kodi: sha256(id|kod)
  sent_at     timestamptz,
  sends       integer     not null default 0,
  tries       integer     not null default 0,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  done        boolean     not null default false
);
create index if not exists pos_auth_tickets_exp_idx on public.pos_auth_tickets (expires_at);

-- Xodimning Telegram'i (kafe boti orqali ulangan): smena kodi va xavfsizlik xabarlari shu chatga
create table if not exists public.pos_staff_tg (
  user_id     text        primary key,
  tg_user_id  bigint      not null,
  chat_id     bigint      not null,
  tg_name     text,
  linked_at   timestamptz not null default now(),
  linked_by   text
);
create unique index if not exists pos_staff_tg_user_idx on public.pos_staff_tg (tg_user_id);

-- Ulash havolasi (t.me/<bot>?start=st_<token>): bir martalik, 15 daqiqa, serverda faqat xeshi
create table if not exists public.pos_staff_tg_links (
  token_hash  text        primary key,
  user_id     text        not null,
  created_by  text,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  used_at     timestamptz
);

-- Telegram kodi kiritildi: shu qurilmada shu xodim smena davomida (sozlamadagi soat) qayta kod so'ralmaydi
create table if not exists public.pos_staff_tg_pass (
  session_id  uuid        not null,
  user_id     text        not null,
  until       timestamptz not null,
  primary key (session_id, user_id)
);

-- Telegram xabarlari navbati: Edge Function "telegram-bot" (?flush=1) yuboradi (bot tokeni faqat o'sha yerda)
create table if not exists public.pos_tg_outbox (
  id          bigserial   primary key,
  chat_id     bigint      not null,
  text        text        not null,
  kind        text        not null default 'info',   -- code | alert | info
  ref         text,                                   -- code: xodim id, alert: hodisa turi
  created_at  timestamptz not null default now(),
  locked_at   timestamptz,
  sent_at     timestamptz,
  tries       integer     not null default 0,
  error       text
);
create index if not exists pos_tg_outbox_pending_idx on public.pos_tg_outbox (id) where sent_at is null;

-- Shubhali amallar jurnali (server yozadi; o'zgartirib ham, o'chirib ham bo'lmaydi, 120 kun saqlanadi)
create table if not exists public.pos_security_events (
  id          bigserial   primary key,
  at          timestamptz not null default now(),
  kind        text        not null,
  level       text        not null default 'info',   -- info | warn | alert
  session_id  uuid,
  device      text,
  staff_id    text,
  staff_name  text,
  subject     text,
  details     jsonb       not null default '{}'::jsonb
);
create index if not exists pos_security_events_at_idx on public.pos_security_events (at);

alter table public.pos_devices enable row level security;
alter table public.pos_staff_secrets enable row level security;
alter table public.pos_auth_failures enable row level security;
alter table public.pos_security_meta enable row level security;
alter table public.pos_auth_tickets enable row level security;
alter table public.pos_staff_tg enable row level security;
alter table public.pos_staff_tg_links enable row level security;
alter table public.pos_staff_tg_pass enable row level security;
alter table public.pos_tg_outbox enable row level security;
alter table public.pos_security_events enable row level security;
revoke all on public.pos_devices, public.pos_staff_secrets, public.pos_auth_failures, public.pos_security_meta,
  public.pos_auth_tickets, public.pos_staff_tg, public.pos_staff_tg_links, public.pos_staff_tg_pass,
  public.pos_tg_outbox, public.pos_security_events
  from public, anon, authenticated;
revoke all on sequence public.pos_auth_failures_id_seq, public.pos_tg_outbox_id_seq, public.pos_security_events_id_seq
  from public, anon, authenticated;

-- ============================================================
-- 2) Yordamchi funksiyalar
-- ============================================================
-- Joriy so'rovning Supabase sessiyasi (har bir ulangan brauzer - alohida sessiya)
create or replace function public.pos_session_id()
returns uuid
language plpgsql stable
as $$
declare
  v text := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id';
begin
  if v is null or v !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return null;
  end if;
  return v::uuid;
end;
$$;

-- Xodim qachon qo'shilgani (id dan), src/utils/adminRights.ts -> createdOrderOf bilan bir xil
create or replace function public.pos_created_order(p_id text)
returns numeric
language sql immutable
as $$
  select case
    when p_id ~ '^\d+$' then p_id::numeric
    when p_id ~ '\d{10,}' then substring(p_id from '(\d{10,})')::numeric
    else 9007199254740991
  end
$$;

-- Ega: pos_owner dagi admin, bo'lmasa eng birinchi qo'shilgan admin (resolveOwnerId bilan bir xil)
create or replace function public.pos_owner_id()
returns text
language sql stable security definer set search_path = public
as $$
  with admins as (
    select r.id from pos_records r
     where r.collection = 'pos_users' and not r.deleted
       and lower(coalesce(r.data ->> 'role', '')) = 'admin'
  )
  select coalesce(
    (select a.id from admins a
      where a.id = (select k.value ->> 'id' from pos_kv k
                     where k.key = 'pos_owner' and jsonb_typeof(k.value) = 'object')),
    (select a.id from admins a order by pos_created_order(a.id), a.id limit 1)
  )
$$;

-- Admin huquqi (src/utils/adminRights.ts -> hasRight). Ega - hammasi; admin - adminRights dagi,
-- yozilmagani: "PIN himoyasini boshqarish" va "Yangi admin tayinlash" yopiq, qolgani ochiq
create or replace function public.pos_has_right(p_user jsonb, p_user_id text, p_owner text, p_right text)
returns boolean
language plpgsql immutable
as $$
declare
  v jsonb;
begin
  if p_user is null or lower(coalesce(p_user ->> 'role', '')) <> 'admin' then
    return false;
  end if;
  if p_owner is not null and p_user_id = p_owner then
    return true;
  end if;
  v := p_user -> 'adminRights';
  if jsonb_typeof(v) = 'object' and jsonb_typeof(v -> p_right) = 'boolean' then
    return (v ->> p_right)::boolean;
  end if;
  return p_right not in ('pinRules', 'addAdmins');
end;
$$;

-- Shu qurilmada serverda PIN bilan kirgan xodim: { id, name, role, data, owner } yoki null
create or replace function public.pos_actor()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  d      pos_devices;
  v_data jsonb;
  v_own  text;
  v_role text;
begin
  select * into d from pos_devices where session_id = pos_session_id();
  if d.session_id is null or d.status <> 'trusted' or d.staff_id is null
     or d.staff_until is null or d.staff_until < now() then
    return null;
  end if;
  select data into v_data from pos_records
   where collection = 'pos_users' and id = d.staff_id and not deleted;
  if v_data is null then
    return null;
  end if;
  v_own := pos_owner_id();
  v_role := lower(coalesce(v_data ->> 'role', ''));
  return jsonb_build_object(
    'id', d.staff_id,
    'name', coalesce(v_data ->> 'name', ''),
    'role', v_role,
    'data', v_data,
    'owner', v_role = 'admin' and v_own is not null and v_own = d.staff_id
  );
end;
$$;

create or replace function public.pos_actor_right(p_actor jsonb, p_right text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select p_actor is not null and (
    coalesce((p_actor ->> 'owner')::boolean, false)
    or pos_has_right(p_actor -> 'data', p_actor ->> 'id', pos_owner_id(), p_right)
  )
$$;

-- Qurilma ishonchlimi
create or replace function public.pos_device_ok()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from pos_devices where session_id = pos_session_id() and status = 'trusted')
$$;

-- Shu qurilmaga ko'rinmaydigan to'plamlar. '*' - hech narsa ko'rinmaydi (tasdiqlanmagan qurilma).
-- Mijozlar (telefon raqamlari), xarajatlar, smenalar, ombor tarixi va audit jurnali - faqat ruxsati borlarga.
-- Promo-kodlar va kuponlar (pos_promos) - faqat kassir va "Kassa" / "Tizim sozlamalari" huquqli admin
-- (ofitsiant, oshpaz, kuryer, omborchi kupon kodlarini ko'rmaydi)
create or replace function public.pos_hidden_collections()
returns text[]
language plpgsql stable security definer set search_path = public
as $$
declare
  d   pos_devices;
  a   jsonb;
  v_role text;
  v_hidden text[] := array['pos_customers', 'pos_expenses', 'pos_shifts', 'pos_inv_logs', 'pos_audit_logs', 'pos_promos'];
begin
  select * into d from pos_devices where session_id = pos_session_id();
  if d.session_id is null or d.status <> 'trusted' then
    return array['*'];
  end if;
  if d.full_access or coalesce(d.bootstrap_until > now(), false) then
    return '{}';
  end if;
  a := pos_actor();
  if a is null then
    return v_hidden;
  end if;
  v_role := a ->> 'role';
  if v_role = 'cashier' then
    return array['pos_inv_logs', 'pos_audit_logs'];
  elsif v_role = 'warehouse' then
    return array['pos_customers', 'pos_shifts', 'pos_audit_logs', 'pos_promos'];
  elsif v_role = 'admin' then
    if coalesce((a ->> 'owner')::boolean, false) then
      return '{}';
    end if;
    if pos_actor_right(a, 'logs') then
      v_hidden := array_remove(v_hidden, 'pos_audit_logs');
    end if;
    if pos_actor_right(a, 'cashier') or pos_actor_right(a, 'stats') then
      v_hidden := array_remove(array_remove(array_remove(v_hidden, 'pos_customers'), 'pos_expenses'), 'pos_shifts');
    end if;
    if pos_actor_right(a, 'warehouse') or pos_actor_right(a, 'stats') then
      v_hidden := array_remove(array_remove(v_hidden, 'pos_inv_logs'), 'pos_expenses');
    end if;
    if pos_actor_right(a, 'cashier') or pos_actor_right(a, 'settings') then
      v_hidden := array_remove(v_hidden, 'pos_promos');
    end if;
    return v_hidden;
  end if;
  return v_hidden;
end;
$$;

-- ---------- PIN xeshi (src/utils/pinHash.ts bilan bir xil) ----------
create or replace function public.pos_pin_digest(p_pin text, p_salt text, p_iter integer)
returns text
language plpgsql immutable strict
as $$
declare
  s bytea := decode(p_salt, 'hex');
  d bytea := sha256(convert_to(p_salt || '|' || p_pin, 'UTF8'));
  i integer;
begin
  for i in 2..p_iter loop
    d := sha256(d || s);
  end loop;
  return encode(d, 'hex');
end;
$$;

create or replace function public.pos_valid_pin_hash(p_hash text)
returns boolean
language sql immutable
as $$
  select coalesce(p_hash ~ '^s1\$[0-9]{1,6}\$([0-9a-f]{2}){1,32}\$[0-9a-f]{64}$'
    and split_part(p_hash, '$', 2)::integer between 1 and 200000, false)
$$;

create or replace function public.pos_pin_matches(p_hash text, p_pin text)
returns boolean
language plpgsql immutable
as $$
begin
  if not pos_valid_pin_hash(p_hash) or coalesce(p_pin, '') = '' then
    return false;
  end if;
  return pos_pin_digest(p_pin, split_part(p_hash, '$', 3), split_part(p_hash, '$', 2)::integer)
         = split_part(p_hash, '$', 4);
end;
$$;

create or replace function public.pos_make_pin_hash(p_pin text)
returns text
language plpgsql volatile
set search_path = public, extensions
as $$
declare
  v_salt text := encode(gen_random_bytes(16), 'hex');
begin
  return 's1$2000$' || v_salt || '$' || pos_pin_digest(p_pin, v_salt, 2000);
end;
$$;

-- README'da ochiq yozilgan namuna PIN'lar (admin ogohlantiriladi)
create or replace function public.pos_is_sample_pin(p_hash text, p_len integer)
returns boolean
language sql immutable
as $$
  select exists (
    select 1 from unnest(array['777777', '1111', '2222', '3333', '444444']) s(pin)
     where length(s.pin) = coalesce(p_len, length(s.pin)) and pos_pin_matches(p_hash, s.pin)
  )
$$;

-- ---------- Authenticator (TOTP, src/utils/totp.ts bilan bir xil) ----------
create or replace function public.pos_base32_decode(p_text text)
returns bytea
language plpgsql immutable
as $$
declare
  v_clean text := upper(regexp_replace(coalesce(p_text, ''), '[\s=-]', '', 'g'));
  v_out   bytea := ''::bytea;
  v_bits  integer := 0;
  v_value integer := 0;
  v_idx   integer;
  i       integer;
begin
  if v_clean = '' then
    return null;
  end if;
  for i in 1..length(v_clean) loop
    v_idx := strpos('ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', substr(v_clean, i, 1)) - 1;
    if v_idx < 0 then
      return null;
    end if;
    v_value := ((v_value << 5) | v_idx) & 65535;
    v_bits := v_bits + 5;
    if v_bits >= 8 then
      v_out := v_out || set_byte('\x00'::bytea, 0, (v_value >> (v_bits - 8)) & 255);
      v_bits := v_bits - 8;
    end if;
  end loop;
  return v_out;
end;
$$;

create or replace function public.pos_hotp(p_key bytea, p_counter bigint)
returns text
language plpgsql immutable
set search_path = public, extensions
as $$
declare
  v_msg bytea := '\x0000000000000000'::bytea;
  v_mac bytea;
  v_off integer;
  v_bin bigint;
  i     integer;
begin
  for i in 0..7 loop
    v_msg := set_byte(v_msg, 7 - i, ((p_counter >> (8 * i)) & 255)::integer);
  end loop;
  v_mac := hmac(v_msg, p_key, 'sha1');
  v_off := get_byte(v_mac, 19) & 15;
  v_bin := ((get_byte(v_mac, v_off) & 127)::bigint << 24)
         | (get_byte(v_mac, v_off + 1)::bigint << 16)
         | (get_byte(v_mac, v_off + 2)::bigint << 8)
         | get_byte(v_mac, v_off + 3)::bigint;
  return lpad((v_bin % 1000000)::text, 6, '0');
end;
$$;

-- To'g'ri kod qaysi qadamga tegishli (±1 qadam, 30 soniya). Noto'g'ri bo'lsa null
create or replace function public.pos_totp_step(p_secret text, p_code text)
returns bigint
language plpgsql stable
as $$
declare
  v_key  bytea := pos_base32_decode(p_secret);
  v_now  bigint := floor(extract(epoch from clock_timestamp()) / 30)::bigint;
  v_code text := regexp_replace(coalesce(p_code, ''), '\D', '', 'g');
  v_step bigint;
begin
  if v_key is null or length(v_key) < 10 or length(v_code) <> 6 then
    return null;
  end if;
  for v_step in v_now - 1 .. v_now + 1 loop
    if pos_hotp(v_key, v_step) = v_code then
      return v_step;
    end if;
  end loop;
  return null;
end;
$$;

-- Zaxira kod ro'yxatdagi qaysi o'rinda (0 dan), topilmasa -1. Kod: "b1$<tuz>$<sha256(tuz|kod)>"
create or replace function public.pos_backup_code_index(p_codes jsonb, p_code text)
returns integer
language plpgsql immutable
as $$
declare
  v_code text := regexp_replace(coalesce(p_code, ''), '\D', '', 'g');
  v_item text;
  i      integer := 0;
begin
  if length(v_code) <> 10 or jsonb_typeof(p_codes) <> 'array' then
    return -1;
  end if;
  for v_item in select jsonb_array_elements_text(p_codes) loop
    if split_part(v_item, '$', 1) = 'b1' and split_part(v_item, '$', 2) <> ''
       and encode(sha256(convert_to(split_part(v_item, '$', 2) || '|' || v_code, 'UTF8')), 'hex') = split_part(v_item, '$', 3) then
      return i;
    end if;
    i := i + 1;
  end loop;
  return -1;
end;
$$;

-- ---------- Xodim yozuvi: sirlarsiz ko'rinish ----------
-- Qurilmalarga boradigan xodim yozuvi: PIN xeshi va Authenticator siri yo'q, o'rniga belgilar
create or replace function public.pos_public_user(p_id text, p_data jsonb)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  s pos_staff_secrets;
  v jsonb := coalesce(p_data, '{}'::jsonb) - array['pin', 'password', 'pinHash', 'twoFactor',
    'pinOn', 'pinSample', 'pinSetAt', 'twoFactorOn', 'twoFactorAt', 'backupCodesLeft', 'passkeyCount', 'telegramOn'];
begin
  -- 10-bo'lim: passkey soni (admin, barmoq izi) va Telegram ulanganmi (smena kodi) - faqat server qo'yadi
  if exists (select 1 from pos_staff_tg where user_id = p_id) then
    v := v || jsonb_build_object('telegramOn', true);
  end if;
  select * into s from pos_staff_secrets where user_id = p_id;
  if s.user_id is not null and s.pin_hash is not null then
    v := v || jsonb_build_object('pinOn', true, 'pinLength', s.pin_length, 'pinSetAt', s.pin_set_at,
                                 'pinSample', s.pin_sample);
  else
    v := v - 'pinLength';
  end if;
  if s.user_id is not null and s.two_factor is not null then
    v := v || jsonb_build_object('twoFactorOn', true, 'twoFactorAt', s.two_factor_at,
      'backupCodesLeft', coalesce(jsonb_array_length(s.two_factor -> 'backupCodes'), 0));
  elsif s.user_id is not null and s.two_factor_at > 0 then
    v := v || jsonb_build_object('twoFactorAt', s.two_factor_at);
  end if;
  if s.user_id is not null and jsonb_typeof(s.passkeys) = 'array' and jsonb_array_length(s.passkeys) > 0 then
    v := v || jsonb_build_object('passkeyCount', jsonb_array_length(s.passkeys));
  end if;
  return v;
end;
$$;

-- Qurilmadan kelgan xodim yozuvidagi PIN/Authenticator sirini serverga olish.
-- PIN faqat yangi bo'lsa qabul qilinadi: pinSetAt serverdagidan katta (yoki serverda PIN yo'q).
-- Qurilmadagi eski nusxa (keshdagi xesh) PIN'ni orqaga qaytara olmaydi.
create or replace function public.pos_absorb_user_secrets(p_id text, p_data jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  s        pos_staff_secrets;
  v_hash   text;
  v_plain  text := coalesce(nullif(p_data ->> 'pin', ''), nullif(p_data ->> 'password', ''));
  v_len    integer;
  v_set    bigint := 0;
  v_tf_at  bigint := 0;
  v_tf     jsonb := p_data -> 'twoFactor';
begin
  select * into s from pos_staff_secrets where user_id = p_id for update;
  if s.user_id is null then
    insert into pos_staff_secrets (user_id) values (p_id) returning * into s;
  end if;

  if coalesce(p_data ->> 'pinSetAt', '') ~ '^\d{1,15}$' then
    v_set := (p_data ->> 'pinSetAt')::bigint;
  end if;
  if pos_valid_pin_hash(p_data ->> 'pinHash') then
    v_hash := p_data ->> 'pinHash';
    v_len := case when coalesce(p_data ->> 'pinLength', '') ~ '^[4-8]$' then (p_data ->> 'pinLength')::integer end;
  elsif v_plain ~ '^\d{4,8}$' then
    v_hash := pos_make_pin_hash(v_plain);
    v_len := length(v_plain);
  end if;
  if v_hash is not null and (s.pin_hash is null or v_set > s.pin_set_at) then
    s.pin_hash := v_hash;
    s.pin_length := coalesce(v_len, s.pin_length, 4);
    s.pin_set_at := case when v_set > 0 then v_set else greatest(s.pin_set_at, 0) end;
    s.pin_sample := pos_is_sample_pin(v_hash, s.pin_length);
  end if;

  if coalesce(p_data ->> 'twoFactorAt', '') ~ '^\d{1,15}$' then
    v_tf_at := (p_data ->> 'twoFactorAt')::bigint;
  end if;
  if p_data ? 'twoFactor' and (v_tf_at > s.two_factor_at or (s.two_factor is null and s.two_factor_at = 0)) then
    if jsonb_typeof(v_tf) = 'object' and coalesce(v_tf ->> 'type', '') = 'totp'
       and pos_base32_decode(v_tf ->> 'secret') is not null then
      s.two_factor := v_tf;
      s.two_factor_at := v_tf_at;   -- 0: shu fayldan oldin yoqilgan
    elsif v_tf_at > s.two_factor_at then
      s.two_factor := null;           -- o'chirildi (twoFactor: null, yangi twoFactorAt)
      s.two_factor_at := v_tf_at;
    end if;
  end if;

  update pos_staff_secrets
     set pin_hash = s.pin_hash, pin_length = s.pin_length, pin_set_at = s.pin_set_at,
         pin_sample = s.pin_sample, two_factor = s.two_factor, two_factor_at = s.two_factor_at,
         updated_at = now()
   where user_id = p_id;
  return pos_public_user(p_id, p_data);
end;
$$;

-- ============================================================
-- 3) Birinchi o'rnatish: sirlarni xodim yozuvlaridan ko'chirish, ulangan qurilmalarni ishonchli qilish
-- ============================================================
do $$
declare
  r record;
begin
  -- Xodimlar: PIN xeshi va Authenticator siri pos_staff_secrets ga, yozuvda faqat belgilar
  for r in
    select id, data from pos_records
     where collection = 'pos_users'
       and (data ? 'pinHash' or data ? 'pin' or data ? 'password' or data ? 'twoFactor')
  loop
    perform pos_absorb_user_secrets(r.id, r.data);
    update pos_records
       set data = pos_public_user(r.id, r.data), updated_by = 'security.sql'
     where collection = 'pos_users' and id = r.id;
  end loop;

  -- Faqat BIRINCHI marta: hozir ulangan qurilmalar (kafe hisobining sessiyalari) ishonchli.
  -- Keyin qayta ishga tushirilsa, tasdiqlanmagan qurilmalar tasdiqlanmagan qoladi
  if not exists (select 1 from pos_security_meta where key = 'installed_at') then
    insert into pos_devices (session_id, auth_uid, label, status, approved_at, approved_by)
    select s.id, s.user_id, '', 'trusted', now(), 'security.sql'
      from auth.sessions s
    on conflict (session_id) do nothing;
    insert into pos_security_meta (key, value) values ('installed_at', to_jsonb(now()::text));
  end if;
  insert into pos_security_meta (key, value) values ('version', '1'::jsonb)
  on conflict (key) do update set value = excluded.value;
end;
$$;

-- ============================================================
-- 4) RLS: o'qish - qurilma va xodim ruxsati bo'yicha; yozish - faqat server funksiyalari orqali
-- ============================================================
drop policy if exists "pos_records_authenticated" on public.pos_records;
drop policy if exists "pos_kv_authenticated" on public.pos_kv;
drop policy if exists "pos_records_read" on public.pos_records;
drop policy if exists "pos_kv_read" on public.pos_kv;

create policy "pos_records_read" on public.pos_records
  for select to authenticated
  using (not ((select public.pos_hidden_collections()) && array['*', collection]));

create policy "pos_kv_read" on public.pos_kv
  for select to authenticated
  using ((select public.pos_device_ok()));

revoke insert, update, delete, truncate on public.pos_records, public.pos_kv from public, anon, authenticated;
grant select on public.pos_records, public.pos_kv to authenticated;

-- ============================================================
-- 5) Yozish qoidalari
-- ============================================================
-- Xodim yozuvini kim o'zgartira oladi (src/utils/adminRights.ts -> canManageUser, clampRights).
-- Natija: null - ruxsat, aks holda sabab
create or replace function public.pos_user_write_reason(
  p_id text, p_old jsonb, p_new jsonb, p_deleted boolean, p_actor jsonb
)
returns text
language plpgsql stable security definer set search_path = public
as $$
declare
  v_aid      text := p_actor ->> 'id';
  v_owner    text := pos_owner_id();
  v_is_owner boolean := coalesce((p_actor ->> 'owner')::boolean, false);
  v_self_keys text[] := array['name', 'title', 'pin', 'password', 'pinHash', 'pinLength', 'pinSetAt', 'pinOn',
    'pinSample', 'twoFactor', 'twoFactorAt', 'twoFactorOn', 'backupCodesLeft', 'passkeyCount', 'telegramOn'];
  v_server_keys text[] := array['pinOn', 'pinSample', 'twoFactorOn', 'backupCodesLeft', 'passkeyCount', 'telegramOn'];
  v_old_admin boolean := p_old is not null and lower(coalesce(p_old ->> 'role', '')) = 'admin';
  v_new_admin boolean := not p_deleted and lower(coalesce(p_new ->> 'role', '')) = 'admin';
  v_key      text;
  v_before   boolean;
  v_after    boolean;
begin
  if p_actor is null then
    return 'staff_login';
  end if;
  -- O'z yozuvi: ism, lavozim, PIN va ikki bosqichli kirish (rol va huquqlar emas)
  if v_aid = p_id then
    if p_deleted then
      return 'self_delete';
    end if;
    if v_is_owner then
      return case when lower(coalesce(p_new ->> 'role', '')) = 'admin' then null else 'owner_role' end;
    end if;
    if p_old is not null and (p_old - v_self_keys) is distinct from (p_new - v_self_keys) then
      return 'self_fields';
    end if;
    return null;
  end if;
  if p_actor ->> 'role' <> 'admin' then
    return 'admin_only';
  end if;
  if p_old is not null and v_owner is not null and p_id = v_owner then
    return 'owner_locked';
  end if;
  if v_is_owner then
    return null;
  end if;
  -- Faqat belgilar o'zgargan (server qo'yadigan maydonlar) - zararsiz
  if p_old is not null and not p_deleted and (p_old - v_server_keys) = (p_new - v_server_keys) then
    return null;
  end if;
  if v_old_admin or v_new_admin then
    if not pos_actor_right(p_actor, 'addAdmins') then
      return 'add_admins';
    end if;
    if v_old_admin and coalesce(p_old ->> 'appointedBy', '') <> v_aid then
      return 'not_appointer';
    end if;
    if v_new_admin then
      if not v_old_admin and coalesce(p_new ->> 'appointedBy', '') <> v_aid then
        return 'appointed_by';
      end if;
      -- Admin o'zida yo'q huquqni bera olmaydi va o'zgartira olmaydi
      foreach v_key in array array['stats', 'warehouse', 'waiter', 'cashier', 'kitchen', 'courier', 'menu',
                                   'categories', 'staff', 'logs', 'settings', 'approve', 'pinRules', 'addAdmins']
      loop
        v_before := v_old_admin and pos_has_right(p_old, p_id, v_owner, v_key);
        v_after := pos_has_right(p_new, p_id, v_owner, v_key);
        if v_before <> v_after and not pos_actor_right(p_actor, v_key) then
          return 'grant_right';
        end if;
      end loop;
    end if;
    return null;
  end if;
  if not pos_actor_right(p_actor, 'staff') then
    return 'staff_right';
  end if;
  return null;
end;
$$;

create or replace function public.pos_record_write_reason(
  p_collection text, p_id text, p_old jsonb, p_old_deleted boolean, p_new jsonb, p_deleted boolean,
  p_actor jsonb
)
returns text
language plpgsql stable security definer set search_path = public
as $$
declare
  v_old jsonb := case when p_old_deleted then null else p_old end;
begin
  if p_collection = 'pos_users' then
    return pos_user_write_reason(p_id, v_old, p_new, p_deleted, p_actor);
  end if;

  if p_collection = 'pos_menu' then
    -- Narx, tarkib, rasm - admin (Taomlar yoki Ombor huquqi) yoki omborchi.
    -- Boshqalar (oshxona stop-listi) faqat "sotuvda / tugadi" belgisini o'zgartiradi
    if pos_actor_right(p_actor, 'menu') or pos_actor_right(p_actor, 'warehouse')
       or coalesce(p_actor ->> 'role', '') = 'warehouse' then
      return null;
    end if;
    if v_old is not null and not p_deleted
       and (v_old - array['is_available', 'available']) = (p_new - array['is_available', 'available']) then
      return null;
    end if;
    return 'menu_right';
  end if;

  if p_collection = 'pos_audit_logs' then
    -- Jurnalga faqat qo'shiladi: o'zgartirish va o'chirish - faqat Ega ("Tarixni tozalash")
    if p_old is null or coalesce((p_actor ->> 'owner')::boolean, false) then
      return null;
    end if;
    if not p_deleted and not p_old_deleted and p_old = p_new then
      return null; -- takroriy yuborish (internet uzilib, qayta urinish)
    end if;
    return 'audit_append_only';
  end if;

  if p_collection = 'pos_promos' then
    -- Promo-kod va kuponni yaratish, o'zgartirish, o'chirish - "Tizim sozlamalari" huquqi bor admin.
    -- Kassir kodni faqat qo'llaydi: ishlatilgani chekka yoziladi (pos_orders), bu yozuvga emas
    return case when pos_actor_right(p_actor, 'settings') then null else 'promo_right' end;
  end if;

  if p_collection = 'pos_orders' and p_deleted and v_old is not null then
    -- Chek o'chirilmaydi (bekor qilinadi); tarixni tozalash - "Tizim sozlamalari" huquqi bor admin
    return case when pos_actor_right(p_actor, 'settings') then null else 'orders_delete' end;
  end if;

  return null; -- ish jarayoni: buyurtma, chaqiruv, ombor, xarajat, mijoz, smena (oflayn navbat ham)
end;
$$;

create or replace function public.pos_kv_write_reason(p_key text, p_old jsonb, p_exists boolean, p_new jsonb, p_actor jsonb)
returns text
language plpgsql stable security definer set search_path = public
as $$
begin
  if p_exists and p_old is not distinct from p_new then
    return null;
  end if;
  if p_key in ('pos_reservations', 'pos_table_timers', 'pos_kds_stations') then
    return null;
  end if;
  -- Chegirma chegarasi ham faqat Ega: admin o'z chegarasini o'zi ko'tara olmasin (10-bo'lim)
  if p_key in ('pos_owner', 'pos_telegram_config', 'pos_discount_limits') then
    return case when coalesce((p_actor ->> 'owner')::boolean, false) then null else 'owner_only' end;
  end if;
  if p_key in ('pos_pin_rules', 'pos_override_enabled') then
    return case when pos_actor_right(p_actor, 'pinRules') then null else 'pin_rules_right' end;
  end if;
  if p_key = 'pos_categories' then
    return case when pos_actor_right(p_actor, 'categories') or pos_actor_right(p_actor, 'menu') then null else 'categories_right' end;
  end if;
  if p_key in ('pos_revenue_target_limit', 'pos_waiter_payroll_rules') then
    return case when pos_actor_right(p_actor, 'stats') then null else 'stats_right' end;
  end if;
  return case when pos_actor_right(p_actor, 'settings') then null else 'settings_right' end;
end;
$$;

-- Qurilma ishonchli bo'lmasa: xato (dastur yozuvni navbatda saqlaydi)
create or replace function public.pos_require_device()
returns pos_devices
language plpgsql volatile security definer set search_path = public
as $$
declare
  d pos_devices;
begin
  update pos_devices set last_seen_at = now() where session_id = pos_session_id() returning * into d;
  if d.session_id is null or d.status <> 'trusted' then
    raise exception 'pos_device_not_trusted' using errcode = '42501',
      hint = 'Qurilma tasdiqlanmagan: Ega yoki admin tasdiqlashi kerak';
  end if;
  return d;
end;
$$;

-- Yozuvlarni yuborish (dastur: src/sync/supabaseTransport.js). Har bir qator alohida tekshiriladi:
-- ruxsat yo'q qator rad etiladi, qolganlari saqlanadi (bitta qator butun navbatni to'xtatmaydi)
create or replace function public.pos_push_records(p_rows jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  d         pos_devices := pos_require_device();
  v_actor   jsonb := pos_actor();
  v_full    boolean := d.full_access or coalesce(d.bootstrap_until > now(), false);
  r         jsonb;
  v_col     text;
  v_id      text;
  v_data    jsonb;
  v_del     boolean;
  v_old     pos_records;
  v_reason  text;
  v_store   jsonb;
  v_ok      integer := 0;
  v_rej     jsonb := '[]'::jsonb;
  v_changed jsonb := '[]'::jsonb;
  v_sec_old pos_staff_secrets;
  v_sec_new pos_staff_secrets;
  v_audit_del integer := 0;
  v_orders_del integer := 0;
begin
  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'p_rows massiv bo''lishi kerak';
  end if;
  for r in select value from jsonb_array_elements(p_rows) loop
    v_col := r ->> 'collection';
    v_id := r ->> 'id';
    v_data := case when jsonb_typeof(r -> 'data') = 'object' then r -> 'data' else '{}'::jsonb end;
    v_del := coalesce((r ->> 'deleted')::boolean, false);
    if v_col is null or v_col !~ '^pos_[a-z_]{1,40}$' or coalesce(v_id, '') = '' or length(v_id) > 200 then
      v_rej := v_rej || jsonb_build_object('collection', v_col, 'id', v_id, 'reason', 'bad_row');
      continue;
    end if;
    select * into v_old from pos_records where collection = v_col and id = v_id for update;
    v_reason := case when v_full then null else
      pos_record_write_reason(v_col, v_id, v_old.data, coalesce(v_old.deleted, false), v_data, v_del, v_actor) end;
    if v_reason is not null then
      v_rej := v_rej || jsonb_build_object('collection', v_col, 'id', v_id, 'reason', v_reason);
      continue;
    end if;
    v_store := v_data;
    if v_col = 'pos_users' and not v_del then
      select * into v_sec_old from pos_staff_secrets where user_id = v_id;
      v_store := pos_absorb_user_secrets(v_id, v_data);
      if v_store is distinct from v_data then
        v_changed := v_changed || jsonb_build_object('collection', v_col, 'id', v_id, 'data', v_store);
      end if;
      -- Shubhali amallar jurnali (10-bo'lim): boshqa xodimning PIN'i yoki ikki bosqichli kirishi o'zgardi
      select * into v_sec_new from pos_staff_secrets where user_id = v_id;
      perform pos_sec_user_change(v_id, v_store, v_sec_old, v_sec_new, v_actor);
    end if;
    if v_col = 'pos_users' and v_del and v_old.collection is not null and not coalesce(v_old.deleted, false) then
      perform pos_sec_event('staff_deleted', 'warn',
        format('Xodim o''chirildi: %s (%s)', coalesce(v_old.data ->> 'name', v_id), coalesce(v_old.data ->> 'role', '')),
        jsonb_build_object('user_id', v_id));
    end if;
    if v_col = 'pos_audit_logs' and v_del and v_old.collection is not null and not coalesce(v_old.deleted, false) then
      v_audit_del := v_audit_del + 1;
    end if;
    if v_col = 'pos_orders' and v_del and v_old.collection is not null and not coalesce(v_old.deleted, false) then
      v_orders_del := v_orders_del + 1;
    end if;
    if v_col = 'pos_orders' and not v_del then
      perform pos_check_order_discount(v_id, case when coalesce(v_old.deleted, false) then null else v_old.data end,
                                       v_store, v_actor);
    end if;
    insert into pos_records (collection, id, data, deleted, updated_by)
    values (v_col, v_id, v_store, v_del, left(r ->> 'updated_by', 100))
    on conflict (collection, id) do update
      set data = excluded.data, deleted = excluded.deleted, updated_by = excluded.updated_by;
    v_ok := v_ok + 1;
  end loop;
  if v_audit_del > 0 then
    perform pos_sec_event('audit_deleted', 'alert', format('Audit jurnalidan %s ta yozuv o''chirildi', v_audit_del),
      jsonb_build_object('count', v_audit_del));
  end if;
  if v_orders_del > 0 then
    perform pos_sec_event('orders_deleted', 'warn', format('Cheklar tarixidan %s ta chek o''chirildi', v_orders_del),
      jsonb_build_object('count', v_orders_del));
  end if;
  perform pos_sec_rejected(v_rej, v_actor);
  return jsonb_build_object('ok', v_ok, 'rejected', v_rej, 'changed', v_changed);
end;
$$;

create or replace function public.pos_push_kv(p_rows jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  d        pos_devices := pos_require_device();
  v_actor  jsonb := pos_actor();
  v_full   boolean := d.full_access or coalesce(d.bootstrap_until > now(), false);
  r        jsonb;
  v_key    text;
  v_old    pos_kv;
  v_reason text;
  v_ok     integer := 0;
  v_rej    jsonb := '[]'::jsonb;
begin
  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'p_rows massiv bo''lishi kerak';
  end if;
  for r in select value from jsonb_array_elements(p_rows) loop
    v_key := r ->> 'key';
    if v_key is null or v_key !~ '^pos_[a-z_]{1,40}$' then
      v_rej := v_rej || jsonb_build_object('key', v_key, 'reason', 'bad_row');
      continue;
    end if;
    select * into v_old from pos_kv where key = v_key for update;
    v_reason := case when v_full then null else
      pos_kv_write_reason(v_key, v_old.value, v_old.key is not null, r -> 'value', v_actor) end;
    if v_reason is not null then
      v_rej := v_rej || jsonb_build_object('key', v_key, 'reason', v_reason);
      continue;
    end if;
    -- Shubhali amallar jurnali (10-bo'lim): Ega va xavfsizlik sozlamalari o'zgardi
    if v_old.key is not null and v_old.value is distinct from (r -> 'value') then
      if v_key = 'pos_owner' then
        perform pos_sec_event('owner_changed', 'alert', 'Kafe egasi (Ega) almashtirildi',
          jsonb_build_object('from', v_old.value ->> 'id', 'to', r -> 'value' ->> 'id'));
      elsif v_key in ('pos_staff_tg', 'pos_discount_limits', 'pos_pin_rules', 'pos_telegram_config') then
        perform pos_sec_event('security_settings', 'warn', format('Xavfsizlik sozlamasi o''zgardi: %s', case v_key
          when 'pos_staff_tg' then 'xodimga Telegram kodi'
          when 'pos_discount_limits' then 'chegirma chegarasi'
          when 'pos_pin_rules' then 'PIN himoyasi'
          else 'Telegram xabarnomasi' end), jsonb_build_object('key', v_key));
      end if;
    end if;
    insert into pos_kv (key, value, updated_by)
    values (v_key, r -> 'value', left(r ->> 'updated_by', 100))
    on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by;
    v_ok := v_ok + 1;
  end loop;
  perform pos_sec_rejected(v_rej, v_actor);
  return jsonb_build_object('ok', v_ok, 'rejected', v_rej);
end;
$$;

-- ============================================================
-- 6) Qurilma va xodimning kirishi
-- ============================================================
create or replace function public.pos_device_state(d pos_devices)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'installed', true,
    'version', 1,
    'status', d.status,
    'label', d.label,
    'session', d.session_id,
    'staff', case when d.staff_id is not null and d.staff_until > now()
      then jsonb_build_object('id', d.staff_id, 'name', d.staff_name, 'until', d.staff_until) end,
    'hidden', to_jsonb(pos_hidden_collections()),
    'locked_s', greatest(0, ceil(extract(epoch from (d.locked_until - now()))))::integer,
    -- Yuborilmagan Telegram xabarlari bor: ishonchli qurilma Edge Function'ni (?flush=1) turtib qo'yadi
    'tg_outbox', case when d.status = 'trusted' then (select count(*) from pos_tg_outbox o
                       where o.sent_at is null and o.tries < 5 and o.created_at > now() - interval '1 day')::integer
                      else 0 end
  )
$$;

-- Dastur ochilganda va har bir necha daqiqada: qurilmani yozadi (yangisi - tasdiqlanmagan),
-- holatini va nimani ko'ra olishini qaytaradi
create or replace function public.pos_device_hello(p_device_key text default '', p_label text default '', p_user_agent text default '')
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_sid   uuid := pos_session_id();
  v_sub   text := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub';
  v_uid   uuid := case when v_sub ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then v_sub::uuid end;
  v_first boolean;
  v_new   boolean;
  d       pos_devices;
begin
  if v_sid is null or exists (select 1 from pos_devices where session_id = v_sid and kind = 'kiosk') then
    return jsonb_build_object('installed', true, 'status', 'no_session');
  end if;
  v_new := not exists (select 1 from pos_devices where session_id = v_sid);
  -- Yangi kafe (hali ishonchli qurilma ham, PIN ham yo'q): birinchi qurilma o'zi ishonchli
  v_first := not exists (select 1 from pos_devices where status = 'trusted')
         and not exists (select 1 from pos_staff_secrets where pin_hash is not null);
  insert into pos_devices (session_id, auth_uid, device_key, label, user_agent, status, approved_at, approved_by, bootstrap_until)
  values (v_sid, v_uid,
          left(p_device_key, 80), left(coalesce(p_label, ''), 60), left(p_user_agent, 300),
          case when v_first then 'trusted' else 'pending' end,
          case when v_first then now() end, case when v_first then 'birinchi qurilma' end,
          case when v_first then now() + interval '1 hour' end)
  on conflict (session_id) do update
    set last_seen_at = now(),
        device_key = coalesce(nullif(excluded.device_key, ''), pos_devices.device_key),
        user_agent = coalesce(nullif(excluded.user_agent, ''), pos_devices.user_agent),
        label = case when pos_devices.label = '' then excluded.label else pos_devices.label end,
        staff_until = case when pos_devices.staff_until > now() then now() + interval '12 hours'
                           else pos_devices.staff_until end
  returning * into d;
  if v_new and d.status = 'pending' then
    perform pos_sec_event('device_pending', 'warn',
      'Yangi qurilma kafe hisobiga ulandi (tasdiqlanmagan): ' || coalesce(nullif(left(p_user_agent, 80), ''), 'noma''lum brauzer'),
      '{}'::jsonb);
  end if;
  return pos_device_state(d);
end;
$$;

-- Xato urinish: 5 tadan keyin qurilma 30 s, keyin har safar 2 baravar (15 daqiqagacha) bloklanadi
create or replace function public.pos_register_failure(p_sid uuid, p_trusted boolean)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  d pos_devices;
begin
  insert into pos_auth_failures (session_id, trusted) values (p_sid, p_trusted);
  delete from pos_auth_failures where at < now() - interval '1 day';
  update pos_devices
     set fail_count = fail_count + 1,
         locked_until = case when fail_count + 1 >= 5
           then now() + make_interval(secs => least(900, 30 * power(2, least(fail_count + 1 - 5, 10))))
           else locked_until end
   where session_id = p_sid
  returning * into d;
  -- Shubhali amallar jurnali (10-bo'lim): har xato urinish, blok boshlansa - Egaga Telegram xabari
  perform pos_sec_event('auth_fail', 'info', 'Xato PIN yoki kod', jsonb_build_object('fails', d.fail_count));
  if d.fail_count >= 5 then
    perform pos_sec_event('auth_locked', 'alert',
      format('%s marta xato PIN/kod: qurilma %s soniya bloklandi', d.fail_count,
             greatest(0, ceil(extract(epoch from (d.locked_until - now()))))::integer),
      jsonb_build_object('fails', d.fail_count));
  end if;
  return jsonb_build_object('ok', false, 'reason', 'wrong',
    'attempts_left', greatest(0, 5 - coalesce(d.fail_count, 5)),
    'wait_s', greatest(0, ceil(extract(epoch from (d.locked_until - now()))))::integer);
end;
$$;

-- PIN (va Authenticator kodi) ni serverda tekshirish.
--  p_mode: 'login'   - xodim shu qurilmada kirdi (server unga rol bo'yicha ma'lumot beradi)
--          'verify'  - faqat tekshirish (rahbar tasdig'i, avto-qulf)
--          'approve' - tasdiqlanmagan qurilmani Ega yoki "Tizim sozlamalari" huquqli admin tasdiqlaydi
--  p_group: 'management' (admin, omborchi) | 'staff' | null (hamma)
--  p_code_kind: 'totp' | 'backup'
create or replace function public.pos_pin_check(
  p_pin text, p_code text default null, p_mode text default 'login', p_group text default null,
  p_code_kind text default 'totp', p_label text default null
)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_sid   uuid := pos_session_id();
  d       pos_devices;
  v_pin   text := regexp_replace(coalesce(p_pin, ''), '\D', '', 'g');
  m       record;
  v_found boolean := false;
  v_uid   text;
  v_data  jsonb;
  v_sec   pos_staff_secrets;
  v_role  text;
  v_step  bigint;
  v_idx   integer;
  v_owner text;
  v_next  text;
begin
  if p_mode not in ('login', 'verify', 'approve') then
    raise exception 'p_mode noto''g''ri';
  end if;
  select * into d from pos_devices where session_id = v_sid for update;
  if d.session_id is null then
    return jsonb_build_object('ok', false, 'reason', 'no_device');
  end if;
  if d.status = 'revoked' then
    return jsonb_build_object('ok', false, 'reason', 'revoked');
  end if;
  if p_mode <> 'approve' and d.status <> 'trusted' then
    return jsonb_build_object('ok', false, 'reason', 'device');
  end if;
  if d.locked_until > now() then
    return jsonb_build_object('ok', false, 'reason', 'locked',
      'wait_s', ceil(extract(epoch from (d.locked_until - now())))::integer);
  end if;
  -- Tasdiqlanmagan qurilmalardan umumiy cheklov: kafe paroli bilan ko'p sessiya ochib PIN terib bo'lmasin
  if d.status <> 'trusted' and (select count(*) from pos_auth_failures
                                  where not trusted and at > now() - interval '15 minutes') >= 20 then
    return jsonb_build_object('ok', false, 'reason', 'locked', 'wait_s', 900);
  end if;
  if length(v_pin) < 4 or length(v_pin) > 8 then
    return pos_register_failure(v_sid, d.status = 'trusted');
  end if;

  for m in
    select s.user_id, r.data
      from pos_staff_secrets s
      join pos_records r on r.collection = 'pos_users' and r.id = s.user_id and not r.deleted
     where s.pin_hash is not null and s.pin_length = length(v_pin)
       and (p_group is null
            or (p_group = 'management') = (lower(coalesce(r.data ->> 'role', '')) in ('admin', 'warehouse', 'omborchi')))
       and (p_mode <> 'approve' or lower(coalesce(r.data ->> 'role', '')) = 'admin')
     order by s.pin_set_at desc
  loop
    select * into v_sec from pos_staff_secrets where user_id = m.user_id;
    if pos_pin_matches(v_sec.pin_hash, v_pin) then
      v_found := true;
      v_uid := m.user_id;
      v_data := m.data;
      exit;
    end if;
  end loop;
  if not v_found then
    return pos_register_failure(v_sid, d.status = 'trusted');
  end if;
  v_role := lower(coalesce(v_data ->> 'role', ''));

  -- Ikkinchi bosqich (Authenticator yoki zaxira kod)
  if v_sec.two_factor is not null then
    if coalesce(p_code, '') = '' then
      return jsonb_build_object('ok', false, 'reason', 'need_code', 'user_id', v_uid,
        'name', coalesce(v_data ->> 'name', ''));
    end if;
    if p_code_kind = 'backup' then
      v_idx := pos_backup_code_index(v_sec.two_factor -> 'backupCodes', p_code);
      if v_idx < 0 then
        return pos_register_failure(v_sid, d.status = 'trusted') || jsonb_build_object('reason', 'bad_code');
      end if;
      update pos_staff_secrets
         set two_factor = jsonb_set(two_factor, '{backupCodes}', (two_factor -> 'backupCodes') - v_idx),
             updated_at = now()
       where user_id = v_uid
      returning * into v_sec;
      -- Qolgan zaxira kodlar soni boshqa qurilmalarda ham ko'rinsin
      update pos_records set data = pos_public_user(v_uid, data), updated_by = 'server'
       where collection = 'pos_users' and id = v_uid;
    else
      v_step := pos_totp_step(v_sec.two_factor ->> 'secret', p_code);
      if v_step is null then
        return pos_register_failure(v_sid, d.status = 'trusted') || jsonb_build_object('reason', 'bad_code');
      end if;
      if v_step <= v_sec.last_step then
        return jsonb_build_object('ok', false, 'reason', 'reused');
      end if;
      update pos_staff_secrets set last_step = v_step where user_id = v_uid;
    end if;
  end if;

  update pos_devices set fail_count = 0, locked_until = null, last_seen_at = now() where session_id = v_sid;

  if p_mode = 'approve' then
    v_owner := pos_owner_id();
    if not (v_owner = v_uid or pos_has_right(v_data, v_uid, v_owner, 'settings')) then
      return jsonb_build_object('ok', false, 'reason', 'not_allowed', 'name', coalesce(v_data ->> 'name', ''));
    end if;
  end if;

  -- Keyingi bosqichlar (10-bo'lim): admin passkey'i (barmoq izi), xodimga smena boshida Telegram kodi.
  -- Kerak bo'lsa chipta qaytadi: qurilma pos_auth_step bilan davom etadi (PIN qayta so'ralmaydi)
  v_next := pos_auth_next(v_sid, v_uid, v_data, p_mode, null);
  if v_next is not null then
    return pos_auth_ticket(v_sid, v_uid, v_data, p_mode, p_label, v_next, null);
  end if;
  return pos_auth_finish(v_sid, v_uid, v_data, p_mode, p_label);
end;
$$;

-- Xodim chiqdi: qurilma yana oddiy (umumiy) ruxsatga qaytadi
create or replace function public.pos_staff_logout()
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  d pos_devices;
begin
  update pos_devices set staff_id = null, staff_name = null, staff_until = null, last_seen_at = now()
   where session_id = pos_session_id()
  returning * into d;
  if d.session_id is null then
    return jsonb_build_object('ok', false, 'reason', 'no_device');
  end if;
  return jsonb_build_object('ok', true, 'device', pos_device_state(d));
end;
$$;

-- Yangi PIN bo'shmi (boshqa xodimda yo'qmi). Kimniki ekani aytilmaydi, urinish cheklangan (10 ta / 10 daqiqa)
create or replace function public.pos_pin_available(p_pin text, p_user_id text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  d       pos_devices := pos_require_device();
  v_actor jsonb := pos_actor();
  v_pin   text := regexp_replace(coalesce(p_pin, ''), '\D', '', 'g');
  v_taken boolean;
begin
  if v_actor is null or (v_actor ->> 'role' <> 'admin' and v_actor ->> 'id' is distinct from p_user_id) then
    return jsonb_build_object('ok', false, 'reason', 'staff_login');
  end if;
  if d.probe_window is null or d.probe_window < now() - interval '10 minutes' then
    update pos_devices set probe_count = 0, probe_window = now() where session_id = d.session_id;
    d.probe_count := 0;
  end if;
  if d.probe_count >= 10 then
    return jsonb_build_object('ok', false, 'reason', 'locked',
      'wait_s', ceil(extract(epoch from (d.probe_window + interval '10 minutes' - now())))::integer);
  end if;
  update pos_devices set probe_count = probe_count + 1 where session_id = d.session_id;
  select exists (
    select 1 from pos_staff_secrets s
      join pos_records r on r.collection = 'pos_users' and r.id = s.user_id and not r.deleted
     where s.pin_hash is not null and s.pin_length = length(v_pin)
       and s.user_id is distinct from p_user_id
       and pos_pin_matches(s.pin_hash, v_pin)
  ) into v_taken;
  return jsonb_build_object('ok', true, 'available', not v_taken);
end;
$$;

-- "📱 Qurilmalar" ro'yxati: Ega yoki "Tizim sozlamalari" huquqli admin (shu qurilmada kirgan bo'lishi kerak)
create or replace function public.pos_device_list()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_actor jsonb := pos_actor();
begin
  if not pos_device_ok() or not pos_actor_right(v_actor, 'settings') then
    return jsonb_build_object('ok', false, 'reason', 'settings_right');
  end if;
  return jsonb_build_object('ok', true, 'devices', coalesce((
    select jsonb_agg(jsonb_build_object(
      'session', d.session_id, 'label', d.label, 'status', d.status, 'device_key', d.device_key,
      'user_agent', d.user_agent, 'created_at', d.created_at, 'approved_at', d.approved_at,
      'approved_by', d.approved_by, 'last_seen_at', d.last_seen_at,
      'staff', case when d.staff_until > now() then d.staff_name end,
      'locked', d.locked_until > now(),
      'current', d.session_id = pos_session_id()
    ) order by (d.status = 'pending') desc, d.last_seen_at desc)
    from pos_devices d
   where d.kind = 'staff'  -- kiosklar alohida: pos_kiosk_list
  ), '[]'::jsonb));
end;
$$;

-- p_action: 'approve' | 'revoke' | 'rename' | 'forget' (bekor qilingan qurilmani ro'yxatdan olib tashlash)
create or replace function public.pos_device_update(p_session uuid, p_action text, p_label text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_actor jsonb := pos_actor();
  d       pos_devices;
begin
  if not pos_device_ok() or not pos_actor_right(v_actor, 'settings') then
    return jsonb_build_object('ok', false, 'reason', 'settings_right');
  end if;
  if p_action in ('revoke', 'forget') and p_session = pos_session_id() then
    return jsonb_build_object('ok', false, 'reason', 'self');
  end if;
  if exists (select 1 from pos_devices where session_id = p_session and kind = 'kiosk') then
    return jsonb_build_object('ok', false, 'reason', 'kiosk'); -- kiosk: pos_kiosk_update
  end if;
  if p_action = 'approve' then
    update pos_devices set status = 'trusted', approved_at = now(), approved_by = v_actor ->> 'name',
           fail_count = 0, locked_until = null,
           label = coalesce(nullif(left(p_label, 60), ''), label)
     where session_id = p_session returning * into d;
  elsif p_action = 'revoke' then
    update pos_devices set status = 'revoked', staff_id = null, staff_name = null, staff_until = null
     where session_id = p_session returning * into d;
  elsif p_action = 'rename' then
    update pos_devices set label = left(coalesce(p_label, ''), 60)
     where session_id = p_session returning * into d;
  elsif p_action = 'forget' then
    delete from pos_devices where session_id = p_session and status <> 'trusted' returning * into d;
  else
    raise exception 'p_action noto''g''ri';
  end if;
  if d.session_id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if p_action in ('approve', 'revoke') then
    perform pos_sec_event(case when p_action = 'approve' then 'device_approved' else 'device_revoked' end,
      case when p_action = 'approve' then 'info' else 'warn' end,
      format('Qurilma %s: %s', case when p_action = 'approve' then 'tasdiqlandi' else 'bloklandi' end,
             coalesce(nullif(d.label, ''), left(coalesce(d.user_agent, ''), 60), d.session_id::text)),
      jsonb_build_object('device_id', d.session_id));
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- ============================================================
-- 7) Rasm ombori va QR so'rovini qabul qilish (storage.sql, qr.sql shu funksiyalarni chaqiradi)
-- ============================================================
-- Taom rasmini yuklash/o'chirish: ishonchli qurilmada "Taomlar" huquqli admin (yoki yangi kafe)
create or replace function public.pos_storage_write_ok()
returns boolean
language plpgsql stable security definer set search_path = public
as $$
declare
  d pos_devices;
begin
  select * into d from pos_devices where session_id = pos_session_id();
  if d.session_id is null or d.status <> 'trusted' then
    return false;
  end if;
  if d.full_access or coalesce(d.bootstrap_until > now(), false) then
    return true;
  end if;
  return pos_actor_right(pos_actor(), 'menu');
end;
$$;

create or replace function public.pos_staff_device_ok()
returns boolean
language sql stable security definer set search_path = public
as $$ select public.pos_device_ok() $$;

-- Rasm ombori qoidalari (storage.sql bilan bir xil): avval storage.sql eski versiyada ishga tushirilgan
-- bo'lsa ham yozish shu yerda yopiladi
do $$
begin
  if to_regclass('storage.objects') is not null then
    drop policy if exists "menu_images_insert" on storage.objects;
    create policy "menu_images_insert" on storage.objects
      for insert to authenticated with check (bucket_id = 'menu-images' and public.pos_storage_write_ok());
    drop policy if exists "menu_images_update" on storage.objects;
    create policy "menu_images_update" on storage.objects
      for update to authenticated using (bucket_id = 'menu-images' and public.pos_storage_write_ok())
      with check (bucket_id = 'menu-images' and public.pos_storage_write_ok());
    drop policy if exists "menu_images_delete" on storage.objects;
    create policy "menu_images_delete" on storage.objects
      for delete to authenticated using (bucket_id = 'menu-images' and public.pos_storage_write_ok());
  end if;
end;
$$;

-- ============================================================
-- 8) Ruxsatlar: jadvallar emas, faqat shu funksiyalar ochiq
-- ============================================================
revoke all on function public.pos_session_id() from public, anon;
revoke all on function public.pos_created_order(text) from public, anon, authenticated;
revoke all on function public.pos_owner_id() from public, anon, authenticated;
revoke all on function public.pos_has_right(jsonb, text, text, text) from public, anon, authenticated;
revoke all on function public.pos_actor() from public, anon, authenticated;
revoke all on function public.pos_actor_right(jsonb, text) from public, anon, authenticated;
revoke all on function public.pos_device_ok() from public, anon;
revoke all on function public.pos_hidden_collections() from public, anon;
revoke all on function public.pos_pin_digest(text, text, integer) from public, anon, authenticated;
revoke all on function public.pos_valid_pin_hash(text) from public, anon, authenticated;
revoke all on function public.pos_pin_matches(text, text) from public, anon, authenticated;
revoke all on function public.pos_make_pin_hash(text) from public, anon, authenticated;
revoke all on function public.pos_is_sample_pin(text, integer) from public, anon, authenticated;
revoke all on function public.pos_base32_decode(text) from public, anon, authenticated;
revoke all on function public.pos_hotp(bytea, bigint) from public, anon, authenticated;
revoke all on function public.pos_totp_step(text, text) from public, anon, authenticated;
revoke all on function public.pos_backup_code_index(jsonb, text) from public, anon, authenticated;
revoke all on function public.pos_public_user(text, jsonb) from public, anon, authenticated;
revoke all on function public.pos_absorb_user_secrets(text, jsonb) from public, anon, authenticated;
revoke all on function public.pos_user_write_reason(text, jsonb, jsonb, boolean, jsonb) from public, anon, authenticated;
revoke all on function public.pos_record_write_reason(text, text, jsonb, boolean, jsonb, boolean, jsonb) from public, anon, authenticated;
revoke all on function public.pos_kv_write_reason(text, jsonb, boolean, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.pos_require_device() from public, anon, authenticated;
revoke all on function public.pos_device_state(public.pos_devices) from public, anon, authenticated;
revoke all on function public.pos_register_failure(uuid, boolean) from public, anon, authenticated;
revoke all on function public.pos_storage_write_ok() from public, anon;
revoke all on function public.pos_staff_device_ok() from public, anon;

revoke all on function public.pos_push_records(jsonb) from public, anon;
revoke all on function public.pos_push_kv(jsonb) from public, anon;
revoke all on function public.pos_device_hello(text, text, text) from public, anon;
revoke all on function public.pos_pin_check(text, text, text, text, text, text) from public, anon;
revoke all on function public.pos_staff_logout() from public, anon;
revoke all on function public.pos_pin_available(text, text) from public, anon;
revoke all on function public.pos_device_list() from public, anon;
revoke all on function public.pos_device_update(uuid, text, text) from public, anon;

-- RLS siyosatlari shu funksiyalarni chaqiradi (authenticated rolida)
grant execute on function public.pos_session_id() to authenticated;
grant execute on function public.pos_device_ok() to authenticated;
grant execute on function public.pos_hidden_collections() to authenticated;
grant execute on function public.pos_storage_write_ok() to authenticated;
grant execute on function public.pos_staff_device_ok() to authenticated;

grant execute on function public.pos_push_records(jsonb) to authenticated;
grant execute on function public.pos_push_kv(jsonb) to authenticated;
grant execute on function public.pos_device_hello(text, text, text) to authenticated;
grant execute on function public.pos_pin_check(text, text, text, text, text, text) to authenticated;
grant execute on function public.pos_staff_logout() to authenticated;
grant execute on function public.pos_pin_available(text, text) to authenticated;
grant execute on function public.pos_device_list() to authenticated;
grant execute on function public.pos_device_update(uuid, text, text) to authenticated;

-- ============================================================
-- 9) Kiosklar (6-bosqich, 4-qadam): qurilma tasdig'i. Menyu va buyurtma - supabase/kiosk.sql
-- ============================================================
-- Kiosk kafe hisobiga (email + parol) ulanmaydi: kioskda o'zi yaratgan 64 belgili maxfiy kalit bor, serverda
-- faqat uning xeshi. Yangi kiosk 'pending' va ekranida 6 raqamli ulash kodi (15 daqiqa). Ega yoki "Tizim sozlamalari"
-- huquqli admin ishonchli qurilmada shu kodni kiritadi (pos_kiosk_pair) - kiosk 'kiosk' holatiga o'tadi.
-- Kioskning holati hech qachon 'trusted' emas: u pos_records/pos_kv ni o'qiy olmaydi, pos_push_* ga yoza olmaydi,
-- xodim PIN'ini tekshira olmaydi. Uning huquqi - faqat kiosk.sql dagi kiosk_menu va kiosk_submit_order.

create or replace function public.pos_kiosk_token_hash(p_token text)
returns text
language sql immutable
as $$ select encode(sha256(convert_to('cafe-kiosk|' || coalesce(p_token, ''), 'UTF8')), 'hex') $$;

-- Ekran uslubi: auto (o'lchamga qarab), portrait (vertikal kiosk), landscape (gorizontal monitor), tablet
create or replace function public.pos_kiosk_layout(p_layout text)
returns text
language sql immutable
as $$ select case when p_layout in ('auto', 'portrait', 'landscape', 'tablet') then p_layout else 'auto' end $$;

-- Kioskning o'ziga ko'rinadigan holati
create or replace function public.pos_kiosk_state(d pos_devices)
returns jsonb
language sql stable
as $$
  select jsonb_build_object(
    'installed', true,
    'version', 1,
    'id', d.session_id,
    'status', d.status,
    'code', case when d.status = 'pending' and d.pair_until > now() then d.pair_code end,
    'code_s', case when d.status = 'pending' and d.pair_until > now()
                   then ceil(extract(epoch from (d.pair_until - now())))::integer end,
    'name', d.label,
    'layout', pos_kiosk_layout(d.kiosk_layout)
  )
$$;

-- Tasdiqlangan kiosk (holati 'kiosk') yoki bo'sh yozuv (session_id null). kiosk.sql chaqiradi
create or replace function public.pos_kiosk_device(p_token text)
returns pos_devices
language plpgsql volatile security definer set search_path = public
as $$
declare
  d pos_devices;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{64}$' then
    return d;
  end if;
  update pos_devices set last_seen_at = now()
   where kind = 'kiosk' and status = 'kiosk' and kiosk_token_hash = pos_kiosk_token_hash(p_token)
  returning * into d;
  return d;
end;
$$;

-- Kiosk ochilganda va har bir necha soniyada (kirishsiz): yangi kiosk yoziladi va ulash kodi beriladi,
-- tasdiqlangani o'z nomi va ekran uslubini oladi, bloklangani - 'revoked'
create or replace function public.kiosk_hello(p_token text, p_agent text default '')
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions
as $$
declare
  v_hash text;
  v_code text;
  v_n    integer;
  i      integer;
  d      pos_devices;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{64}$' then
    raise exception using message = 'Kiosk kaliti noto''g''ri', hint = 'token';
  end if;
  v_hash := pos_kiosk_token_hash(p_token);
  select * into d from pos_devices where kind = 'kiosk' and kiosk_token_hash = v_hash for update;
  if d.session_id is null then
    -- 30 daqiqadan beri ko'rinmagan tasdiqlanmagan kiosklar tozalanadi (haqiqiy kiosk har 5 s da so'raydi);
    -- bir vaqtda 20 tadan ko'p kutib turmaydi
    delete from pos_devices where kind = 'kiosk' and status = 'pending' and last_seen_at < now() - interval '30 minutes';
    select count(*) into v_n from pos_devices where kind = 'kiosk' and status = 'pending';
    if v_n >= 20 then
      raise exception using message = 'Ulanishni kutayotgan kiosklar juda ko''p. Birozdan keyin qayta urinib ko''ring', hint = 'rate';
    end if;
    insert into pos_devices (session_id, kind, status, kiosk_token_hash, user_agent)
    values (gen_random_uuid(), 'kiosk', 'pending', v_hash, left(coalesce(p_agent, ''), 300))
    returning * into d;
  end if;
  if d.status = 'pending' and (d.pair_code is null or d.pair_until is null or d.pair_until < now() + interval '1 minute') then
    -- Yangi kod: kutayotgan kiosklar orasida takrorlanmaydi
    for i in 1..30 loop
      v_code := lpad(((('x' || encode(gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0');
      exit when not exists (select 1 from pos_devices
                             where kind = 'kiosk' and status = 'pending' and pair_code = v_code and pair_until > now());
    end loop;
    d.pair_code := v_code;
    d.pair_until := now() + interval '15 minutes';
  end if;
  update pos_devices
     set last_seen_at = now(), pair_code = d.pair_code, pair_until = d.pair_until,
         user_agent = coalesce(nullif(left(coalesce(p_agent, ''), 300), ''), user_agent)
   where session_id = d.session_id
  returning * into d;
  return pos_kiosk_state(d);
end;
$$;

-- "🖥️ Kiosklar" ro'yxati (tasdiqlangan va bloklangan). Ega yoki "Tizim sozlamalari" huquqli admin
create or replace function public.pos_kiosk_list()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if not pos_device_ok() or not pos_actor_right(pos_actor(), 'settings') then
    return jsonb_build_object('ok', false, 'reason', 'settings_right');
  end if;
  return jsonb_build_object('ok', true,
    'pending', (select count(*) from pos_devices where kind = 'kiosk' and status = 'pending' and pair_until > now()),
    'kiosks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.session_id, 'name', d.label, 'status', d.status, 'layout', pos_kiosk_layout(d.kiosk_layout),
        'user_agent', d.user_agent, 'created_at', d.created_at, 'approved_at', d.approved_at,
        'approved_by', d.approved_by, 'last_seen_at', d.last_seen_at,
        'online', d.last_seen_at > now() - interval '2 minutes'
      ) order by (d.status = 'kiosk') desc, d.label, d.created_at)
      from pos_devices d
     where d.kind = 'kiosk' and d.status in ('kiosk', 'revoked')
    ), '[]'::jsonb));
end;
$$;

-- Kioskni ulash: admin kiosk ekranidagi 6 raqamli kodni kiritadi
create or replace function public.pos_kiosk_pair(p_code text, p_label text default '', p_layout text default 'auto')
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_actor jsonb := pos_actor();
  v_code  text := regexp_replace(coalesce(p_code, ''), '\D', '', 'g');
  d       pos_devices;
begin
  if not pos_device_ok() or not pos_actor_right(v_actor, 'settings') then
    return jsonb_build_object('ok', false, 'reason', 'settings_right');
  end if;
  if length(v_code) <> 6 then
    return jsonb_build_object('ok', false, 'reason', 'code');
  end if;
  update pos_devices
     set status = 'kiosk', approved_at = now(), approved_by = v_actor ->> 'name',
         label = coalesce(nullif(left(btrim(coalesce(p_label, '')), 60), ''), 'Kiosk'),
         kiosk_layout = pos_kiosk_layout(p_layout), pair_code = null, pair_until = null
   where kind = 'kiosk' and status = 'pending' and pair_code = v_code and pair_until > now()
  returning * into d;
  if d.session_id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  perform pos_sec_event('kiosk_paired', 'info', 'Kiosk ulandi: ' || d.label, jsonb_build_object('kiosk_id', d.session_id));
  return jsonb_build_object('ok', true, 'id', d.session_id, 'name', d.label);
end;
$$;

-- p_action: 'rename' | 'layout' | 'revoke' (bloklash) | 'restore' (qayta tasdiqlash) | 'forget' (bloklanganini o'chirish)
create or replace function public.pos_kiosk_update(p_id uuid, p_action text, p_label text default null, p_layout text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_actor jsonb := pos_actor();
  d       pos_devices;
begin
  if not pos_device_ok() or not pos_actor_right(v_actor, 'settings') then
    return jsonb_build_object('ok', false, 'reason', 'settings_right');
  end if;
  if p_action = 'rename' then
    update pos_devices set label = coalesce(nullif(left(btrim(coalesce(p_label, '')), 60), ''), 'Kiosk')
     where session_id = p_id and kind = 'kiosk' and status <> 'pending' returning * into d;
  elsif p_action = 'layout' then
    update pos_devices set kiosk_layout = pos_kiosk_layout(p_layout)
     where session_id = p_id and kind = 'kiosk' and status <> 'pending' returning * into d;
  elsif p_action = 'revoke' then
    update pos_devices set status = 'revoked'
     where session_id = p_id and kind = 'kiosk' and status = 'kiosk' returning * into d;
  elsif p_action = 'restore' then
    update pos_devices set status = 'kiosk', approved_at = now(), approved_by = v_actor ->> 'name'
     where session_id = p_id and kind = 'kiosk' and status = 'revoked' returning * into d;
  elsif p_action = 'forget' then
    delete from pos_devices where session_id = p_id and kind = 'kiosk' and status = 'revoked' returning * into d;
  else
    raise exception 'p_action noto''g''ri';
  end if;
  if d.session_id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.pos_kiosk_token_hash(text) from public, anon, authenticated;
revoke all on function public.pos_kiosk_layout(text) from public, anon, authenticated;
revoke all on function public.pos_kiosk_state(public.pos_devices) from public, anon, authenticated;
revoke all on function public.pos_kiosk_device(text) from public, anon, authenticated;
revoke all on function public.kiosk_hello(text, text) from public;
revoke all on function public.pos_kiosk_list() from public, anon;
revoke all on function public.pos_kiosk_pair(text, text, text) from public, anon;
revoke all on function public.pos_kiosk_update(uuid, text, text, text) from public, anon;
grant execute on function public.kiosk_hello(text, text) to anon, authenticated;
grant execute on function public.pos_kiosk_list() to authenticated;
grant execute on function public.pos_kiosk_pair(text, text, text) to authenticated;
grant execute on function public.pos_kiosk_update(uuid, text, text, text) to authenticated;

-- ============================================================
-- 10) Kirishning qo'shimcha bosqichlari, Telegram, shubhali amallar, chegirma chegarasi (6-bosqich, 2-qadam)
-- ============================================================
-- Tartib (pos_pin_check -> pos_auth_step):
--  1. PIN (va yoqilgan bo'lsa Authenticator kodi) - avvalgidek.
--  2. Admin passkey qo'shgan bo'lsa (Boshqaruv -> Xodimlar va Parollar -> "🔑 Passkey"): kirishda (login) va yangi
--     qurilmani tasdiqlashda (approve) barmoq izi / yuz / qurilma PIN'i bilan imzo. Imzo shu yerda tekshiriladi
--     (ES256 - P-256, RS256). Passkey qurilmasi yo'q bo'lsa - Authenticator zaxira kodi (Egaga xabar boradi).
--  3. Xodimga smena boshida Telegram kodi (KV pos_staff_tg: { enabled, roles, hours, strict }): xodim kafe botiga
--     ulangan bo'lsa (Xodimlar -> "✈️ Telegram"), kirishda 6 raqamli kod Telegram'ga boradi. Kod kiritilgach shu
--     qurilmada shu xodim `hours` soat davomida qayta kod so'ralmaydi. strict - ulanmagan xodim kira olmaydi.
--  Bosqich kerak bo'lsa server chipta (ticket) beradi: u faqat shu qurilmada, 10 daqiqa, 5 ta xato urinish.
-- Telegram xabarlari navbatga yoziladi (pos_tg_outbox), Edge Function "telegram-bot" (?flush=1) yuboradi.
-- Shubhali amallar - pos_security_events (server o'zi yozadi), hisobot - pos_security_report (Ega / "Jurnal").
-- Chegirma chegarasi (KV pos_discount_limits, faqat Ega): kassada oshsa yuqori chegarali rahbar tasdiqlaydi;
-- server chekni rad etmaydi (internetsiz navbat buzilmasin), lekin oshgan chegirmani jurnalga va Egaga yozadi.

-- ---------- 10.1 Yordamchilar ----------
create or replace function public.pos_b64url(p bytea)
returns text
language sql immutable strict
as $$ select rtrim(translate(replace(replace(encode(p, 'base64'), E'\n', ''), E'\r', ''), '+/', '-_'), '=') $$;

create or replace function public.pos_b64url_decode(p text)
returns bytea
language plpgsql immutable
as $$
declare
  v text;
begin
  if p is null or p !~ '^[A-Za-z0-9_-]*$' or length(p) > 20000 then
    return null;
  end if;
  v := translate(p, '-_', '+/');
  v := v || repeat('=', (4 - length(v) % 4) % 4);
  return decode(v, 'base64');
exception when others then
  return null;
end;
$$;

create or replace function public.pos_jsonb_try(p text)
returns jsonb
language plpgsql immutable
as $$
begin
  return p::jsonb;
exception when others then
  return null;
end;
$$;

create or replace function public.pos_utf8_jsonb(p bytea)
returns jsonb
language plpgsql immutable
as $$
begin
  return convert_from(p, 'UTF8')::jsonb;
exception when others then
  return null;
end;
$$;

-- JSON qiymatdan son (son yoki raqamli matn), aks holda 0
create or replace function public.pos_num(p jsonb)
returns numeric
language sql immutable
as $$
  select case
    when jsonb_typeof(p) = 'number' then (p #>> '{}')::numeric
    when jsonb_typeof(p) = 'string' and (p #>> '{}') ~ '^-?\d{1,15}(\.\d{1,6})?$' then (p #>> '{}')::numeric
    else 0
  end
$$;

create or replace function public.pos_ms(p timestamptz)
returns bigint
language sql immutable
as $$ select (extract(epoch from p) * 1000)::bigint $$;

create or replace function public.pos_html(p text)
returns text
language sql immutable
as $$ select replace(replace(replace(coalesce(p, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;') $$;

-- 1250000 -> '1 250 000'
create or replace function public.pos_money(p numeric)
returns text
language sql immutable
as $$ select replace(to_char(round(coalesce(p, 0)), 'FM999,999,999,999,990'), ',', ' ') $$;

create or replace function public.pos_cafe_title()
returns text
language sql stable security definer set search_path = public
as $$
  select coalesce((select nullif(btrim(value #>> '{}'), '') from pos_kv
                    where key = 'pos_cafe_name' and jsonb_typeof(value) = 'string'), 'Kafe')
$$;

-- Kafe botining nomi (supabase/phone.sql, Edge Function "?setup=1" yozadi). phone.sql ishga tushmagan bo'lsa - null
create or replace function public.pos_tg_bot_name()
returns text
language plpgsql stable security definer set search_path = public
as $$
declare
  v text;
begin
  if to_regclass('public.pos_tg_bot') is null then
    return null;
  end if;
  execute 'select nullif(username, '''') from public.pos_tg_bot where id = 1' into v;
  return v;
end;
$$;

-- Admin xodimni boshqara oladimi (src/utils/adminRights.ts -> canManageUser bilan bir xil):
-- o'zi; Ega - hammani (Egani faqat o'zi); tayinlagan admin ("Yangi admin tayinlash") - o'zi tayinlagan adminni;
-- "Xodimlar" huquqli admin - oddiy xodimlarni
create or replace function public.pos_can_manage_user(p_actor jsonb, p_id text)
returns boolean
language plpgsql stable security definer set search_path = public
as $$
declare
  v_owner  text;
  v_target jsonb;
begin
  if p_actor is null or coalesce(p_id, '') = '' then
    return false;
  end if;
  if p_actor ->> 'id' = p_id then
    return true;
  end if;
  if p_actor ->> 'role' <> 'admin' then
    return false;
  end if;
  v_owner := pos_owner_id();
  if v_owner is not null and p_id = v_owner then
    return false;
  end if;
  select data into v_target from pos_records where collection = 'pos_users' and id = p_id and not deleted;
  if v_target is null then
    return false;
  end if;
  if coalesce((p_actor ->> 'owner')::boolean, false) then
    return true;
  end if;
  if lower(coalesce(v_target ->> 'role', '')) = 'admin' then
    return pos_actor_right(p_actor, 'addAdmins') and coalesce(v_target ->> 'appointedBy', '') = p_actor ->> 'id';
  end if;
  return pos_actor_right(p_actor, 'staff');
end;
$$;

-- ---------- 10.2 Shubhali amallar jurnali ----------
-- Xavfli hodisa (alert): Ega va "Jurnal" huquqli adminlarga (Telegram'i ulangan bo'lsa) xabar, bir xil hodisa
-- 10 daqiqada bir marta
create or replace function public.pos_sec_alert(p_kind text, p_subject text, p_device text, p_staff text)
returns void
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_owner text := pos_owner_id();
  v_text  text;
  r       record;
begin
  if exists (select 1 from pos_tg_outbox where kind = 'alert' and ref = p_kind and created_at > now() - interval '10 minutes') then
    return;
  end if;
  v_text := format(E'🚨 <b>%s: shubhali amal</b>\n%s', pos_html(pos_cafe_title()), pos_html(p_subject))
    || case when p_device is not null then E'\n📱 ' || pos_html(p_device) else '' end
    || case when p_staff is not null then E'\n👤 ' || pos_html(p_staff) else '' end
    || E'\n🕒 ' || to_char(now() at time zone 'Asia/Tashkent', 'DD.MM HH24:MI');
  for r in
    select t.chat_id
      from pos_staff_tg t
      join pos_records u on u.collection = 'pos_users' and u.id = t.user_id and not u.deleted
     where lower(coalesce(u.data ->> 'role', '')) = 'admin'
       and (t.user_id = v_owner or pos_has_right(u.data, t.user_id, v_owner, 'logs'))
  loop
    insert into pos_tg_outbox (chat_id, text, kind, ref) values (r.chat_id, v_text, 'alert', p_kind);
  end loop;
end;
$$;

-- Hodisani yozish. Qurilma va undagi xodim joriy sessiyadan olinadi
create or replace function public.pos_sec_event(p_kind text, p_level text, p_subject text, p_details jsonb default '{}'::jsonb)
returns void
language plpgsql volatile security definer set search_path = public
as $$
declare
  d          pos_devices;
  v_dev      text;
  v_staff    text;
  v_staff_id text;
begin
  select * into d from pos_devices where session_id = pos_session_id();
  v_dev := coalesce(nullif(d.label, ''), case when d.session_id is not null then nullif(left(coalesce(d.user_agent, ''), 60), '') end);
  v_staff_id := case when d.staff_until > now() then d.staff_id end;
  v_staff := case when d.staff_until > now() then d.staff_name end;
  -- Kirish paytidagi hodisa: qurilmada hali oldingi xodim turibdi - hodisa kirayotgan xodimniki
  if p_kind in ('passkey_backup', 'tg_unlinked_login', 'tg_code_sent', 'tg_linked') and coalesce(p_details ->> 'user_id', '') <> '' then
    v_staff_id := p_details ->> 'user_id';
    v_staff := (select data ->> 'name' from pos_records where collection = 'pos_users' and id = v_staff_id);
  end if;
  insert into pos_security_events (kind, level, session_id, device, staff_id, staff_name, subject, details)
  values (left(coalesce(p_kind, 'event'), 40),
          case when p_level in ('info', 'warn', 'alert') then p_level else 'info' end,
          d.session_id, v_dev, v_staff_id, v_staff,
          left(coalesce(p_subject, ''), 300), coalesce(p_details, '{}'::jsonb));
  delete from pos_security_events where id in (
    select id from pos_security_events where at < now() - interval '120 days' order by id limit 200);
  if p_level = 'alert' then
    perform pos_sec_alert(p_kind, p_subject, v_dev, v_staff);
  end if;
end;
$$;

-- Kirgan xodim ruxsati yo'q narsani yozmoqchi bo'ldi (pos_push_records / pos_push_kv rad etgan qatorlar).
-- Xodim kirmagan (internetsiz navbat, keyin qayta yuboriladi) - jurnalga yozilmaydi
create or replace function public.pos_sec_rejected(p_rej jsonb, p_actor jsonb)
returns void
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_n       integer;
  v_reasons text;
begin
  if p_actor is null or jsonb_typeof(p_rej) <> 'array' then
    return;
  end if;
  select count(*), string_agg(distinct x ->> 'reason', ', ') into v_n, v_reasons
    from jsonb_array_elements(p_rej) x
   where coalesce(x ->> 'reason', '') not in ('staff_login', 'bad_row');
  if v_n > 0 then
    perform pos_sec_event('write_rejected', 'warn',
      format('Ruxsatsiz o''zgartirish rad etildi: %s ta (%s)', v_n, v_reasons),
      jsonb_build_object('count', v_n, 'rows', (select jsonb_agg(e) from (
        select e from jsonb_array_elements(p_rej) e where coalesce(e ->> 'reason', '') not in ('staff_login', 'bad_row') limit 10) s)));
  end if;
end;
$$;

-- Xodim yozuvi saqlandi: boshqa xodimning PIN'i yoki ikki bosqichli kirishi o'zgarganmi
create or replace function public.pos_sec_user_change(p_id text, p_data jsonb, p_old pos_staff_secrets, p_new pos_staff_secrets, p_actor jsonb)
returns void
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_name text := coalesce(p_data ->> 'name', p_id);
  v_self boolean := coalesce(p_actor ->> 'id' = p_id, false);
begin
  if p_old.pin_hash is not null and p_new.pin_hash is distinct from p_old.pin_hash and not v_self then
    perform pos_sec_event('pin_reset', 'warn', format('%s ga yangi PIN berildi', v_name), jsonb_build_object('user_id', p_id));
  end if;
  if p_old.two_factor is not null and p_new.two_factor is null then
    perform pos_sec_event('twofactor_off', case when v_self then 'warn' else 'alert' end,
      format('%s: ikki bosqichli kirish o''chirildi', v_name), jsonb_build_object('user_id', p_id));
  end if;
end;
$$;

-- Hisobot: Ega yoki "Jurnal" huquqli admin (shu qurilmada kirgan). Davr - ms (null: oxirgi 24 soat)
create or replace function public.pos_security_report(p_from_ms bigint default null, p_to_ms bigint default null, p_limit integer default 300)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_actor jsonb := pos_actor();
  v_from  timestamptz := coalesce(to_timestamp(p_from_ms / 1000.0), now() - interval '1 day');
  v_to    timestamptz := coalesce(to_timestamp(p_to_ms / 1000.0), now());
begin
  if not pos_device_ok() or not pos_actor_right(v_actor, 'logs') then
    return jsonb_build_object('ok', false, 'reason', 'logs_right');
  end if;
  return jsonb_build_object('ok', true, 'events', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', e.id, 'at', pos_ms(e.at), 'kind', e.kind, 'level', e.level, 'device', e.device,
      'staff', e.staff_name, 'subject', e.subject, 'details', e.details) order by e.id desc)
      from (select * from pos_security_events
             where at >= v_from and at <= v_to
             order by id desc
             limit least(greatest(coalesce(p_limit, 300), 1), 1000)) e
  ), '[]'::jsonb));
end;
$$;

-- ---------- 10.3 Chegirma chegarasi (rol bo'yicha) ----------
-- KV pos_discount_limits (faqat Ega): { enabled, roles: { cashier: { percent, sum }, admin: { percent, sum } } }.
-- Qaytaradi: null - cheklov yo'q (o'chiq); { percent, sum } (null - shu bo'yicha cheklov yo'q).
-- Ro'yxatda yo'q rol chegirma bera olmaydi (0 %). Ega - cheklovsiz (chaqiruvchi tekshiradi)
create or replace function public.pos_discount_limit_of(p_cfg jsonb, p_role text)
returns jsonb
language sql immutable
as $$
  select case
    when jsonb_typeof(p_cfg) is distinct from 'object' or coalesce(p_cfg ->> 'enabled', 'false') <> 'true' then null
    when jsonb_typeof(p_cfg -> 'roles' -> p_role) = 'object' then jsonb_build_object(
      'percent', case when jsonb_typeof(p_cfg -> 'roles' -> p_role -> 'percent') = 'number'
                      then p_cfg -> 'roles' -> p_role -> 'percent' end,
      'sum', case when jsonb_typeof(p_cfg -> 'roles' -> p_role -> 'sum') = 'number'
                  then p_cfg -> 'roles' -> p_role -> 'sum' end)
    else jsonb_build_object('percent', 0, 'sum', null)
  end
$$;

-- Chekdagi qo'lda chegirma (manualDiscount) kim bergan yoki tasdiqlagan rahbarning chegarasidan oshmaganmi.
-- Chek rad etilmaydi (ish jarayoni, internetsiz navbat): oshgan bo'lsa jurnal va Egaga xabar
create or replace function public.pos_check_order_discount(p_id text, p_old jsonb, p_new jsonb, p_actor jsonb)
returns void
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_cfg   jsonb := (select value from pos_kv where key = 'pos_discount_limits');
  v_amt   numeric := round(pos_num(p_new -> 'manualDiscount'));
  v_base  numeric;
  v_pct   numeric;
  v_who   text;
  v_owner text;
  v_user  jsonb;
  v_lim   jsonb;
  v_name  text;
  v_limit text;
begin
  if v_amt <= 0 or jsonb_typeof(v_cfg) is distinct from 'object' or coalesce(v_cfg ->> 'enabled', 'false') <> 'true' then
    return;
  end if;
  -- Avval tekshirilgan chegirma (chek boshqa sabab bilan yangilandi)
  if p_old is not null and round(pos_num(p_old -> 'manualDiscount')) = v_amt
     and (p_old -> 'discountApprovedBy') is not distinct from (p_new -> 'discountApprovedBy') then
    return;
  end if;
  v_base := pos_num(p_new -> 'subTotal') + pos_num(p_new -> 'serviceFeeAmount');
  v_pct := case when v_base > 0 then round(v_amt * 100 / v_base, 2) else 100 end;
  v_who := coalesce(nullif(p_new #>> '{discountApprovedBy,id}', ''), nullif(p_new #>> '{discountBy,id}', ''), p_actor ->> 'id');
  v_owner := pos_owner_id();
  if v_who is not null and v_who = v_owner then
    return;
  end if;
  if v_who is not null then
    select data into v_user from pos_records where collection = 'pos_users' and id = v_who and not deleted;
  end if;
  v_lim := pos_discount_limit_of(v_cfg, lower(coalesce(v_user ->> 'role', '')));
  if v_lim is null then
    return;
  end if;
  if (jsonb_typeof(v_lim -> 'percent') = 'number' and v_pct > (v_lim ->> 'percent')::numeric + 0.01)
     or (jsonb_typeof(v_lim -> 'sum') = 'number' and v_amt > (v_lim ->> 'sum')::numeric) then
    v_name := coalesce(v_user ->> 'name', p_new #>> '{discountBy,name}', 'noma''lum xodim');
    v_limit := concat_ws(', ',
      case when jsonb_typeof(v_lim -> 'percent') = 'number' then (v_lim ->> 'percent') || '%' end,
      case when jsonb_typeof(v_lim -> 'sum') = 'number' then pos_money((v_lim ->> 'sum')::numeric) || ' so''m' end);
    perform pos_sec_event('discount_limit', 'alert',
      format('Chegirma chegaradan oshdi: %s, -%s so''m (%s%%). %s chegarasi: %s',
             coalesce(nullif(p_new ->> 'table', ''), 'chek'), pos_money(v_amt), v_pct, v_name, v_limit),
      jsonb_build_object('order_id', p_id, 'table', p_new ->> 'table', 'amount', v_amt, 'percent', v_pct,
                         'by', coalesce(p_new #>> '{discountBy,name}', v_name), 'approved_by', p_new #>> '{discountApprovedBy,name}',
                         'limit', v_lim));
  end if;
end;
$$;

-- ---------- 10.4 Imzo tekshiruvi (passkey): ECDSA P-256 (ES256) va RSA PKCS#1 v1.5 (RS256), kutubxonasiz ----------
-- Katta sonlar - numeric (aniq butun son arifmetikasi). Tekshiruv: scripts/sql-test/staff-auth-test.sql (Node imzolari)
create or replace function public.pos_bytes_num(p bytea)
returns numeric
language plpgsql immutable strict
as $$
declare
  v numeric := 0;
  i integer;
begin
  for i in 0 .. length(p) - 1 loop
    v := v * 256 + get_byte(p, i);
  end loop;
  return v;
end;
$$;

-- 256 bit (32 bayt) - ikkilik matn ('0101...'), yuqori bitdan
create or replace function public.pos_num_bits(p numeric)
returns text
language plpgsql immutable strict
as $$
declare
  v text := '';
  k numeric := p;
  i integer;
begin
  for i in 1 .. 32 loop
    v := (mod(k, 256)::integer::bit(8))::text || v;
    k := div(k, 256);
  end loop;
  return v;
end;
$$;

create or replace function public.pos_modinv(p_a numeric, p_m numeric)
returns numeric
language plpgsql immutable strict
as $$
declare
  t   numeric := 0;
  nt  numeric := 1;
  r   numeric := p_m;
  nr  numeric := mod(p_a, p_m);
  q   numeric;
  tmp numeric;
begin
  if nr < 0 then
    nr := nr + p_m;
  end if;
  while nr <> 0 loop
    q := div(r, nr);
    tmp := t - q * nt; t := nt; nt := tmp;
    tmp := r - q * nr; r := nr; nr := tmp;
  end loop;
  if r <> 1 then
    return null;
  end if;
  if t < 0 then
    t := t + p_m;
  end if;
  return t;
end;
$$;

create or replace function public.pos_modpow(p_b numeric, p_e numeric, p_m numeric)
returns numeric
language plpgsql immutable strict
as $$
declare
  r numeric := 1;
  x numeric := mod(p_b, p_m);
  k numeric := p_e;
begin
  while k > 0 loop
    if mod(k, 2) = 1 then
      r := mod(r * x, p_m);
    end if;
    k := div(k, 2);
    if k > 0 then
      x := mod(x * x, p_m);
    end if;
  end loop;
  return r;
end;
$$;

-- P-256 nuqtasi Yakobi koordinatalarida [X, Y, Z]; Z = 0 - cheksizlik. Ikkilantirish (a = -3, dbl-2001-b)
create or replace function public.pos_p256_dbl(q numeric[])
returns numeric[]
language plpgsql immutable
as $$
declare
  p constant numeric := 115792089210356248762697446949407573530086143415290314195533631308867097853951;
  x numeric := q[1];
  y numeric := q[2];
  z numeric := q[3];
  delta numeric;
  gamma numeric;
  beta  numeric;
  alpha numeric;
  x3 numeric;
  y3 numeric;
  z3 numeric;
begin
  if z = 0 or y = 0 then
    return array[0, 1, 0]::numeric[];
  end if;
  delta := mod(z * z, p);
  gamma := mod(y * y, p);
  beta := mod(x * gamma, p);
  alpha := mod(3 * (x - delta) * (x + delta), p);
  if alpha < 0 then alpha := alpha + p; end if;
  x3 := mod(alpha * alpha - 8 * beta, p);
  if x3 < 0 then x3 := x3 + p; end if;
  z3 := mod((y + z) * (y + z) - gamma - delta, p);
  if z3 < 0 then z3 := z3 + p; end if;
  y3 := mod(alpha * (4 * beta - x3) - 8 * gamma * gamma, p);
  if y3 < 0 then y3 := y3 + p; end if;
  return array[x3, y3, z3];
end;
$$;

-- Yakobi nuqta + oddiy (affin) nuqta (madd-2007-bl)
create or replace function public.pos_p256_add(q numeric[], x2 numeric, y2 numeric)
returns numeric[]
language plpgsql immutable
as $$
declare
  p constant numeric := 115792089210356248762697446949407573530086143415290314195533631308867097853951;
  x1 numeric := q[1];
  y1 numeric := q[2];
  z1 numeric := q[3];
  z1z1 numeric;
  u2 numeric;
  s2 numeric;
  h  numeric;
  hh numeric;
  i4 numeric;
  j  numeric;
  rr numeric;
  v  numeric;
  x3 numeric;
  y3 numeric;
  z3 numeric;
begin
  if z1 = 0 then
    return array[x2, y2, 1]::numeric[];
  end if;
  z1z1 := mod(z1 * z1, p);
  u2 := mod(x2 * z1z1, p);
  s2 := mod(y2 * z1 * z1z1, p);
  h := mod(u2 - x1, p);
  if h < 0 then h := h + p; end if;
  rr := mod(2 * (s2 - y1), p);
  if rr < 0 then rr := rr + p; end if;
  if h = 0 then
    if rr = 0 then
      return pos_p256_dbl(q);
    end if;
    return array[0, 1, 0]::numeric[];
  end if;
  hh := mod(h * h, p);
  i4 := mod(4 * hh, p);
  j := mod(h * i4, p);
  v := mod(x1 * i4, p);
  x3 := mod(rr * rr - j - 2 * v, p);
  if x3 < 0 then x3 := x3 + p; end if;
  y3 := mod(rr * (v - x3) - 2 * y1 * j, p);
  if y3 < 0 then y3 := y3 + p; end if;
  z3 := mod((z1 + h) * (z1 + h) - z1z1 - hh, p);
  if z3 < 0 then z3 := z3 + p; end if;
  return array[x3, y3, z3];
end;
$$;

create or replace function public.pos_p256_on_curve(p_x numeric, p_y numeric)
returns boolean
language sql immutable
as $$
  select p_x is not null and p_y is not null
     and p_x >= 0 and p_y >= 0
     and p_x < 115792089210356248762697446949407573530086143415290314195533631308867097853951
     and p_y < 115792089210356248762697446949407573530086143415290314195533631308867097853951
     and mod(p_y * p_y - (p_x * p_x * p_x - 3 * p_x + 41058363725152142129326129780047268409114441015993725554835256314039467401291),
             115792089210356248762697446949407573530086143415290314195533631308867097853951) = 0
$$;

-- ECDSA imzosi: 64 bayt (r || s) yoki DER (WebAuthn shunday beradi) -> [r, s]
create or replace function public.pos_ecdsa_sig(p_sig bytea)
returns numeric[]
language plpgsql immutable
as $$
declare
  v_rl integer;
  v_sl integer;
begin
  if p_sig is null then
    return null;
  end if;
  if length(p_sig) = 64 then
    return array[pos_bytes_num(substring(p_sig from 1 for 32)), pos_bytes_num(substring(p_sig from 33 for 32))];
  end if;
  if length(p_sig) < 8 or length(p_sig) > 72 or get_byte(p_sig, 0) <> 48 or get_byte(p_sig, 1) <> length(p_sig) - 2
     or get_byte(p_sig, 2) <> 2 then
    return null;
  end if;
  v_rl := get_byte(p_sig, 3);
  if v_rl < 1 or v_rl > 33 or 6 + v_rl > length(p_sig) or get_byte(p_sig, 4 + v_rl) <> 2 then
    return null;
  end if;
  v_sl := get_byte(p_sig, 5 + v_rl);
  if v_sl < 1 or v_sl > 33 or 6 + v_rl + v_sl <> length(p_sig) then
    return null;
  end if;
  return array[pos_bytes_num(substring(p_sig from 5 for v_rl)), pos_bytes_num(substring(p_sig from 7 + v_rl for v_sl))];
end;
$$;

-- ES256: ochiq kalit (x, y - 32 baytdan), xabar xeshi (SHA-256), imzo. To'g'ri bo'lsa true
create or replace function public.pos_p256_verify(p_x bytea, p_y bytea, p_hash bytea, p_sig bytea)
returns boolean
language plpgsql immutable
as $$
declare
  p  constant numeric := 115792089210356248762697446949407573530086143415290314195533631308867097853951;
  n  constant numeric := 115792089210356248762697446949407573529996955224135760342422259061068512044369;
  gx constant numeric := 48439561293906451759052585252797914202762949526041747995844080717082404635286;
  gy constant numeric := 36134250956749795798585127919587881956611106672985015071877198253568414405109;
  qx numeric;
  qy numeric;
  rs numeric[];
  r  numeric;
  s  numeric;
  w  numeric;
  u1 numeric;
  u2 numeric;
  gq numeric[];
  gqx numeric;
  gqy numeric;
  gq_inf boolean := false;
  zi numeric;
  acc numeric[] := array[0, 1, 0]::numeric[];
  b1 text;
  b2 text;
  c1 boolean;
  c2 boolean;
  i  integer;
begin
  if p_x is null or p_y is null or p_hash is null or length(p_x) <> 32 or length(p_y) <> 32 or length(p_hash) < 32 then
    return false;
  end if;
  qx := pos_bytes_num(p_x);
  qy := pos_bytes_num(p_y);
  if not pos_p256_on_curve(qx, qy) then
    return false;
  end if;
  rs := pos_ecdsa_sig(p_sig);
  if rs is null then
    return false;
  end if;
  r := rs[1];
  s := rs[2];
  if r < 1 or r >= n or s < 1 or s >= n then
    return false;
  end if;
  w := pos_modinv(s, n);
  u1 := mod(pos_bytes_num(substring(p_hash from 1 for 32)) * w, n);
  u2 := mod(r * w, n);
  -- Shamir usuli: u1*G + u2*Q bitta aylanishda (G + Q oldindan)
  gq := pos_p256_add(array[gx, gy, 1]::numeric[], qx, qy);
  if gq[3] = 0 then
    gq_inf := true;
  else
    zi := pos_modinv(gq[3], p);
    gqx := mod(gq[1] * zi * zi, p);
    gqy := mod(gq[2] * zi * zi * zi, p);
  end if;
  b1 := pos_num_bits(u1);
  b2 := pos_num_bits(u2);
  for i in 1 .. 256 loop
    acc := pos_p256_dbl(acc);
    c1 := substr(b1, i, 1) = '1';
    c2 := substr(b2, i, 1) = '1';
    if c1 and c2 then
      if not gq_inf then
        acc := pos_p256_add(acc, gqx, gqy);
      end if;
    elsif c1 then
      acc := pos_p256_add(acc, gx, gy);
    elsif c2 then
      acc := pos_p256_add(acc, qx, qy);
    end if;
  end loop;
  if acc[3] = 0 then
    return false;
  end if;
  zi := pos_modinv(acc[3], p);
  return mod(mod(acc[1] * zi * zi, p), n) = r;
end;
$$;

-- RS256: modul (n), daraja (e), SHA-256 xeshi, imzo
create or replace function public.pos_rsa_verify(p_n bytea, p_e bytea, p_hash bytea, p_sig bytea)
returns boolean
language plpgsql immutable
as $$
declare
  v_n bytea := p_n;
  k   integer;
  n   numeric;
  e   numeric;
  s   numeric;
  em  bytea;
begin
  if v_n is null or p_e is null or p_sig is null or p_hash is null or length(p_hash) <> 32
     or length(p_e) < 1 or length(p_e) > 8 then
    return false;
  end if;
  while length(v_n) > 1 and get_byte(v_n, 0) = 0 loop
    v_n := substring(v_n from 2);
  end loop;
  k := length(v_n);
  if k < 128 or k > 512 or length(p_sig) > k then
    return false;
  end if;
  n := pos_bytes_num(v_n);
  e := pos_bytes_num(p_e);
  s := pos_bytes_num(p_sig);
  if e < 3 or mod(e, 2) = 0 or s >= n then
    return false;
  end if;
  -- EMSA-PKCS1-v1_5: 00 01 FF..FF 00 || DigestInfo(SHA-256) || xesh
  em := '\x0001'::bytea || decode(repeat('ff', k - 54), 'hex')
        || '\x003031300d060960864801650304020105000420'::bytea || p_hash;
  return pos_modpow(s, e, n) = pos_bytes_num(em);
end;
$$;

-- ---------- 10.5 Passkey (admin uchun 3-bosqich: barmoq izi / yuz / qurilma PIN'i) ----------
-- Sayt domeni (rpId) va brauzer manzili (origin): https://<domen> yoki uning ichki domeni; localhost - sinov uchun
create or replace function public.pos_rp_ok(p_rp text)
returns boolean
language sql immutable
as $$ select coalesce(p_rp ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$' and length(p_rp) <= 253, false) $$;

create or replace function public.pos_origin_ok(p_origin text, p_rp text)
returns boolean
language plpgsql immutable
as $$
declare
  v_host text;
begin
  if not pos_rp_ok(p_rp) or p_origin is null then
    return false;
  end if;
  if p_rp = 'localhost' then
    return p_origin ~ '^https?://localhost(:\d{1,5})?$';
  end if;
  v_host := substring(p_origin from '^https://([a-z0-9.-]+)(:\d{1,5})?$');
  return v_host is not null and (v_host = p_rp or right(v_host, length(p_rp) + 1) = '.' || p_rp);
end;
$$;

-- Qurilmaga beriladigan ro'yxat (ochiq kalitlar sir emas: internetsiz kirishda imzo qurilmada tekshiriladi)
create or replace function public.pos_passkey_public(p_keys jsonb)
returns jsonb
language sql immutable
as $$
  select coalesce((
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id', k ->> 'id', 'alg', (k ->> 'alg')::integer, 'rpId', k ->> 'rpId', 'label', k ->> 'label',
      'x', k ->> 'x', 'y', k ->> 'y', 'n', k ->> 'n', 'e', k ->> 'e',
      'createdAt', k -> 'createdAt', 'lastUsedAt', k -> 'lastUsedAt')))
      from jsonb_array_elements(case when jsonb_typeof(p_keys) = 'array' then p_keys else '[]'::jsonb end) k
  ), '[]'::jsonb)
$$;

-- Kirishdagi imzo (navigator.credentials.get): { ok, count } yoki { ok: false, reason }
create or replace function public.pos_passkey_check(p_key jsonb, p_answer jsonb, p_challenge text)
returns jsonb
language plpgsql immutable
as $$
declare
  v_cd_raw bytea := pos_b64url_decode(p_answer ->> 'clientDataJSON');
  v_ad     bytea := pos_b64url_decode(p_answer ->> 'authenticatorData');
  v_sig    bytea := pos_b64url_decode(p_answer ->> 'signature');
  v_rp     text := p_key ->> 'rpId';
  v_cd     jsonb;
  v_flags  integer;
  v_count  bigint;
  v_prev   bigint := case when coalesce(p_key ->> 'signCount', '') ~ '^\d{1,12}$' then (p_key ->> 'signCount')::bigint else 0 end;
  v_hash   bytea;
  v_ok     boolean := false;
begin
  if v_cd_raw is null or v_ad is null or v_sig is null or length(v_ad) < 37 or p_challenge is null then
    return jsonb_build_object('ok', false, 'reason', 'bad_answer');
  end if;
  v_cd := pos_utf8_jsonb(v_cd_raw);
  if v_cd is null or v_cd ->> 'type' is distinct from 'webauthn.get' then
    return jsonb_build_object('ok', false, 'reason', 'bad_answer');
  end if;
  if v_cd ->> 'challenge' is distinct from pos_b64url(decode(p_challenge, 'hex')) then
    return jsonb_build_object('ok', false, 'reason', 'challenge');
  end if;
  if not pos_origin_ok(v_cd ->> 'origin', v_rp) then
    return jsonb_build_object('ok', false, 'reason', 'origin');
  end if;
  if substring(v_ad from 1 for 32) <> sha256(convert_to(v_rp, 'UTF8')) then
    return jsonb_build_object('ok', false, 'reason', 'rp');
  end if;
  v_flags := get_byte(v_ad, 32);
  if (v_flags & 1) = 0 or (v_flags & 4) = 0 then
    return jsonb_build_object('ok', false, 'reason', 'user_verification');
  end if;
  v_count := (get_byte(v_ad, 33)::bigint << 24) | (get_byte(v_ad, 34)::bigint << 16)
           | (get_byte(v_ad, 35)::bigint << 8) | get_byte(v_ad, 36)::bigint;
  -- Hisoblagich kamaysa yoki o'zgarmasa - kalit nusxalangan bo'lishi mumkin (0 - hisoblagichsiz passkey)
  if (v_count > 0 or v_prev > 0) and v_count <= v_prev then
    return jsonb_build_object('ok', false, 'reason', 'counter');
  end if;
  v_hash := sha256(v_ad || sha256(v_cd_raw));
  if p_key ->> 'alg' = '-7' then
    v_ok := pos_p256_verify(pos_b64url_decode(p_key ->> 'x'), pos_b64url_decode(p_key ->> 'y'), v_hash, v_sig);
  elsif p_key ->> 'alg' = '-257' then
    v_ok := pos_rsa_verify(pos_b64url_decode(p_key ->> 'n'), pos_b64url_decode(p_key ->> 'e'), v_hash, v_sig);
  end if;
  if not coalesce(v_ok, false) then
    return jsonb_build_object('ok', false, 'reason', 'signature');
  end if;
  return jsonb_build_object('ok', true, 'count', v_count);
end;
$$;

-- Passkey qo'shish, 1-qadam: admin o'zi (shu qurilmada kirgan). Ikki bosqichli kirish (Authenticator) avval yoqilgan
-- bo'lishi kerak: passkey qurilmasi yo'qolsa zaxira kod bilan kiriladi
create or replace function public.pos_passkey_begin(p_rp_id text, p_label text default '')
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions
as $$
declare
  d       pos_devices := pos_require_device();
  v_actor jsonb := pos_actor();
  v_uid   text := v_actor ->> 'id';
  v_rp    text := lower(btrim(coalesce(p_rp_id, '')));
  s       pos_staff_secrets;
  t       pos_auth_tickets;
begin
  if v_actor is null or v_actor ->> 'role' <> 'admin' then
    return jsonb_build_object('ok', false, 'reason', 'admin_only');
  end if;
  if not pos_rp_ok(v_rp) then
    return jsonb_build_object('ok', false, 'reason', 'bad_rp');
  end if;
  select * into s from pos_staff_secrets where user_id = v_uid;
  if s.two_factor is null then
    return jsonb_build_object('ok', false, 'reason', 'need_2fa');
  end if;
  if jsonb_array_length(coalesce(s.passkeys, '[]'::jsonb)) >= 10 then
    return jsonb_build_object('ok', false, 'reason', 'too_many');
  end if;
  delete from pos_auth_tickets where expires_at < now() - interval '1 hour';
  insert into pos_auth_tickets (session_id, user_id, mode, label, stage, challenge, rp_id, expires_at)
  values (d.session_id, v_uid, 'register', left(btrim(coalesce(p_label, '')), 40), 'register',
          encode(gen_random_bytes(32), 'hex'), v_rp, now() + interval '5 minutes')
  returning * into t;
  return jsonb_build_object(
    'ok', true,
    'ticket', t.id,
    'challenge', pos_b64url(decode(t.challenge, 'hex')),
    'rpId', v_rp,
    'userId', pos_b64url(convert_to('cafe-pos|' || v_uid, 'UTF8')),
    'name', v_actor ->> 'name',
    'exclude', coalesce((select jsonb_agg(k ->> 'id') from jsonb_array_elements(coalesce(s.passkeys, '[]'::jsonb)) k
                          where k ->> 'rpId' = v_rp), '[]'::jsonb)
  );
end;
$$;

-- Passkey qo'shish, 2-qadam: navigator.credentials.create javobi. p_cred: { id, clientDataJSON, authenticatorData,
-- alg (-7 | -257), x, y | n, e } (base64url; ochiq kalitni qurilma attestationObject'dan oladi, server uni
-- authenticatorData ichida borligini tekshiradi)
create or replace function public.pos_passkey_finish(p_ticket uuid, p_cred jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  d       pos_devices := pos_require_device();
  v_actor jsonb := pos_actor();
  t       pos_auth_tickets;
  s       pos_staff_secrets;
  v_cd_raw bytea;
  v_cd    jsonb;
  v_ad    bytea;
  v_id    bytea;
  v_len   integer;
  v_flags integer;
  v_alg   integer;
  v_x     bytea;
  v_y     bytea;
  v_n     bytea;
  v_e     bytea;
  v_count bigint;
  v_key   jsonb;
begin
  if v_actor is null then
    return jsonb_build_object('ok', false, 'reason', 'staff_login');
  end if;
  select * into t from pos_auth_tickets
   where id = p_ticket and session_id = d.session_id and stage = 'register' and not done
     and expires_at > now() and user_id = v_actor ->> 'id'
  for update;
  if t.id is null then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;
  update pos_auth_tickets set done = true where id = t.id;  -- bir martalik

  v_cd_raw := pos_b64url_decode(p_cred ->> 'clientDataJSON');
  v_cd := pos_utf8_jsonb(v_cd_raw);
  if v_cd is null or v_cd ->> 'type' is distinct from 'webauthn.create' then
    return jsonb_build_object('ok', false, 'reason', 'bad_answer');
  end if;
  if v_cd ->> 'challenge' is distinct from pos_b64url(decode(t.challenge, 'hex')) then
    return jsonb_build_object('ok', false, 'reason', 'challenge');
  end if;
  if not pos_origin_ok(v_cd ->> 'origin', t.rp_id) then
    return jsonb_build_object('ok', false, 'reason', 'origin');
  end if;
  v_ad := pos_b64url_decode(p_cred ->> 'authenticatorData');
  if v_ad is null or length(v_ad) < 55 or substring(v_ad from 1 for 32) <> sha256(convert_to(t.rp_id, 'UTF8')) then
    return jsonb_build_object('ok', false, 'reason', 'rp');
  end if;
  v_flags := get_byte(v_ad, 32);
  if (v_flags & 1) = 0 or (v_flags & 4) = 0 or (v_flags & 64) = 0 then
    return jsonb_build_object('ok', false, 'reason', 'user_verification');
  end if;
  v_count := (get_byte(v_ad, 33)::bigint << 24) | (get_byte(v_ad, 34)::bigint << 16)
           | (get_byte(v_ad, 35)::bigint << 8) | get_byte(v_ad, 36)::bigint;
  v_len := get_byte(v_ad, 53) * 256 + get_byte(v_ad, 54);
  v_id := pos_b64url_decode(p_cred ->> 'id');
  if v_id is null or v_len < 16 or v_len > 1023 or length(v_ad) < 55 + v_len
     or substring(v_ad from 56 for v_len) <> v_id then
    return jsonb_build_object('ok', false, 'reason', 'bad_answer');
  end if;
  select * into s from pos_staff_secrets where user_id = t.user_id for update;
  if exists (select 1 from jsonb_array_elements(coalesce(s.passkeys, '[]'::jsonb)) k where k ->> 'id' = p_cred ->> 'id') then
    return jsonb_build_object('ok', false, 'reason', 'exists');
  end if;
  v_alg := case when p_cred ->> 'alg' in ('-7', '-257') then (p_cred ->> 'alg')::integer end;
  if v_alg = -7 then
    v_x := pos_b64url_decode(p_cred ->> 'x');
    v_y := pos_b64url_decode(p_cred ->> 'y');
    if v_x is null or v_y is null or length(v_x) <> 32 or length(v_y) <> 32
       or not pos_p256_on_curve(pos_bytes_num(v_x), pos_bytes_num(v_y))
       or position(v_x in substring(v_ad from 56 + v_len)) = 0 or position(v_y in substring(v_ad from 56 + v_len)) = 0 then
      return jsonb_build_object('ok', false, 'reason', 'bad_key');
    end if;
    v_key := jsonb_build_object('x', pos_b64url(v_x), 'y', pos_b64url(v_y));
  elsif v_alg = -257 then
    v_n := pos_b64url_decode(p_cred ->> 'n');
    v_e := pos_b64url_decode(p_cred ->> 'e');
    if v_n is null or v_e is null or length(v_n) < 128 or length(v_n) > 513 or length(v_e) < 1 or length(v_e) > 8
       or position(v_n in substring(v_ad from 56 + v_len)) = 0 then
      return jsonb_build_object('ok', false, 'reason', 'bad_key');
    end if;
    v_key := jsonb_build_object('n', pos_b64url(v_n), 'e', pos_b64url(v_e));
  else
    return jsonb_build_object('ok', false, 'reason', 'alg');
  end if;
  v_key := v_key || jsonb_build_object(
    'id', p_cred ->> 'id', 'alg', v_alg, 'rpId', t.rp_id,
    'label', coalesce(nullif(t.label, ''), 'Passkey'),
    'createdAt', pos_ms(now()), 'signCount', v_count);
  update pos_staff_secrets
     set passkeys = coalesce(passkeys, '[]'::jsonb) || jsonb_build_array(v_key), updated_at = now()
   where user_id = t.user_id
  returning * into s;
  update pos_records set data = pos_public_user(id, data), updated_by = 'server'
   where collection = 'pos_users' and id = t.user_id;
  perform pos_sec_event('passkey_added', 'info',
    format('%s: passkey qo''shildi (%s, %s)', v_actor ->> 'name', v_key ->> 'label', t.rp_id),
    jsonb_build_object('user_id', t.user_id));
  return jsonb_build_object('ok', true, 'passkeys', pos_passkey_public(s.passkeys));
end;
$$;

-- Xodimning passkey'lari: o'zi yoki uni boshqara oladigan admin
create or replace function public.pos_passkey_list(p_user_id text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_actor jsonb := pos_actor();
begin
  if not pos_device_ok() or not pos_can_manage_user(v_actor, p_user_id) then
    return jsonb_build_object('ok', false, 'reason', 'staff_right');
  end if;
  return jsonb_build_object('ok', true, 'passkeys',
    pos_passkey_public((select passkeys from pos_staff_secrets where user_id = p_user_id)));
end;
$$;

-- Passkey'ni o'chirish (yo'qolgan telefon): o'zi yoki uni boshqara oladigan admin (Egani - faqat o'zi)
create or replace function public.pos_passkey_remove(p_user_id text, p_id text)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  d       pos_devices := pos_require_device();
  v_actor jsonb := pos_actor();
  s       pos_staff_secrets;
  v_name  text;
begin
  if not pos_can_manage_user(v_actor, p_user_id) then
    return jsonb_build_object('ok', false, 'reason', 'staff_right');
  end if;
  select * into s from pos_staff_secrets where user_id = p_user_id for update;
  if s.user_id is null or not exists (select 1 from jsonb_array_elements(coalesce(s.passkeys, '[]'::jsonb)) k
                                       where k ->> 'id' = p_id) then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  update pos_staff_secrets
     set passkeys = coalesce((select jsonb_agg(k) from jsonb_array_elements(s.passkeys) k where k ->> 'id' <> p_id), '[]'::jsonb),
         updated_at = now()
   where user_id = p_user_id
  returning * into s;
  update pos_records set data = pos_public_user(id, data), updated_by = 'server'
   where collection = 'pos_users' and id = p_user_id;
  select data ->> 'name' into v_name from pos_records where collection = 'pos_users' and id = p_user_id;
  perform pos_sec_event('passkey_removed', 'warn',
    format('%s: passkey o''chirildi (%s)', coalesce(v_name, p_user_id), v_actor ->> 'name'),
    jsonb_build_object('user_id', p_user_id));
  return jsonb_build_object('ok', true, 'passkeys', pos_passkey_public(s.passkeys));
end;
$$;

-- ---------- 10.6 Xodim Telegram'i: ulash, sozlama, xabarlar navbati ----------
-- Sozlama (KV pos_staff_tg, "Tizim sozlamalari" huquqi): { enabled, roles: [...], hours: 1-24, strict }
create or replace function public.pos_staff_tg_settings()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v       jsonb := (select value from pos_kv where key = 'pos_staff_tg');
  v_roles jsonb;
  v_hours integer;
begin
  if jsonb_typeof(v) is distinct from 'object' then
    v := '{}'::jsonb;
  end if;
  v_roles := case when jsonb_typeof(v -> 'roles') = 'array'
    then (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements_text(v -> 'roles') x
           where x in ('admin', 'cashier', 'waiter', 'kitchen', 'warehouse', 'courier'))
    else '["cashier", "waiter", "kitchen", "warehouse", "courier"]'::jsonb end;
  v_hours := case when coalesce(v ->> 'hours', '') ~ '^\d{1,2}$' then least(24, greatest(1, (v ->> 'hours')::integer)) else 12 end;
  return jsonb_build_object(
    'enabled', coalesce(v ->> 'enabled', 'false') = 'true',
    'roles', v_roles,
    'hours', v_hours,
    'strict', coalesce(v ->> 'strict', 'false') = 'true',
    'bot', pos_tg_bot_name());
end;
$$;

-- Ulash havolasi: admin xodim kartasida "✈️ Telegram ulash" -> QR, xodim o'z telefonida skaner qilib Start bosadi
create or replace function public.pos_staff_tg_link(p_user_id text)
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions
as $$
declare
  d       pos_devices := pos_require_device();
  v_actor jsonb := pos_actor();
  v_bot   text := pos_tg_bot_name();
  v_token text;
begin
  if not pos_can_manage_user(v_actor, p_user_id) then
    return jsonb_build_object('ok', false, 'reason', 'staff_right');
  end if;
  if v_bot is null then
    return jsonb_build_object('ok', false, 'reason', 'no_bot');
  end if;
  delete from pos_staff_tg_links where expires_at < now() or user_id = p_user_id;
  v_token := encode(gen_random_bytes(16), 'hex');
  insert into pos_staff_tg_links (token_hash, user_id, created_by, expires_at)
  values (encode(sha256(convert_to('cafe-staff-tg|' || v_token, 'UTF8')), 'hex'), p_user_id,
          v_actor ->> 'name', now() + interval '15 minutes');
  return jsonb_build_object('ok', true, 'bot', v_bot, 'url', 'https://t.me/' || v_bot || '?start=st_' || v_token,
                            'expires_s', 900);
end;
$$;

create or replace function public.pos_staff_tg_status(p_user_id text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  g pos_staff_tg;
begin
  if not pos_device_ok() or not pos_can_manage_user(pos_actor(), p_user_id) then
    return jsonb_build_object('ok', false, 'reason', 'staff_right');
  end if;
  select * into g from pos_staff_tg where user_id = p_user_id;
  return jsonb_build_object('ok', true, 'linked', g.user_id is not null, 'tg_name', g.tg_name,
                            'linked_at', case when g.user_id is not null then pos_ms(g.linked_at) end,
                            'bot', pos_tg_bot_name());
end;
$$;

create or replace function public.pos_staff_tg_unlink(p_user_id text)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  d       pos_devices := pos_require_device();
  v_actor jsonb := pos_actor();
  g       pos_staff_tg;
begin
  if not pos_can_manage_user(v_actor, p_user_id) then
    return jsonb_build_object('ok', false, 'reason', 'staff_right');
  end if;
  delete from pos_staff_tg where user_id = p_user_id returning * into g;
  delete from pos_staff_tg_pass where user_id = p_user_id;
  if g.user_id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  update pos_records set data = pos_public_user(id, data), updated_by = 'server'
   where collection = 'pos_users' and id = p_user_id;
  perform pos_sec_event('tg_unlinked', 'warn',
    format('%s: Telegram uzildi (%s)', coalesce((select data ->> 'name' from pos_records
                                                 where collection = 'pos_users' and id = p_user_id), p_user_id),
           v_actor ->> 'name'),
    jsonb_build_object('user_id', p_user_id));
  return jsonb_build_object('ok', true);
end;
$$;

-- Bot (Edge Function, server kaliti): "/start st_<token>" -> xodim shu Telegram hisobiga ulanadi
create or replace function public.tg_staff_link(p_token text, p_tg_user bigint, p_chat bigint,
                                                p_first_name text default '', p_username text default '')
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  l       pos_staff_tg_links;
  v_data  jsonb;
  v_other text;
  v_tg    text := coalesce(nullif('@' || nullif(btrim(coalesce(p_username, '')), ''), '@'),
                           nullif(left(btrim(coalesce(p_first_name, '')), 60), ''), 'Telegram');
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{32}$' or p_tg_user is null or p_chat is null then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;
  select * into l from pos_staff_tg_links
   where token_hash = encode(sha256(convert_to('cafe-staff-tg|' || p_token, 'UTF8')), 'hex')
  for update;
  if l.token_hash is null or l.used_at is not null or l.expires_at < now() then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;
  select data into v_data from pos_records where collection = 'pos_users' and id = l.user_id and not deleted;
  if v_data is null then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;
  select user_id into v_other from pos_staff_tg where tg_user_id = p_tg_user and user_id <> l.user_id;
  if v_other is not null then
    return jsonb_build_object('ok', false, 'reason', 'taken');
  end if;
  update pos_staff_tg_links set used_at = now() where token_hash = l.token_hash;
  insert into pos_staff_tg (user_id, tg_user_id, chat_id, tg_name, linked_by)
  values (l.user_id, p_tg_user, p_chat, v_tg, l.created_by)
  on conflict (user_id) do update
    set tg_user_id = excluded.tg_user_id, chat_id = excluded.chat_id, tg_name = excluded.tg_name,
        linked_at = now(), linked_by = excluded.linked_by;
  update pos_records set data = pos_public_user(id, data), updated_by = 'server'
   where collection = 'pos_users' and id = l.user_id;
  perform pos_sec_event('tg_linked', 'info',
    format('%s Telegram''ga ulandi (%s)', coalesce(v_data ->> 'name', l.user_id), v_tg),
    jsonb_build_object('user_id', l.user_id));
  return jsonb_build_object('ok', true, 'name', coalesce(v_data ->> 'name', ''), 'role', v_data ->> 'role',
                            'cafe', pos_cafe_title());
end;
$$;

-- Navbatdagi xabarlarni olish (Edge Function ?flush=1): bir vaqtda ikki chaqiruv bir xabarni ikki marta olmaydi
create or replace function public.tg_outbox_take(p_limit integer default 20)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  v jsonb;
begin
  delete from pos_tg_outbox where created_at < now() - interval '7 days';
  with picked as (
    select id from pos_tg_outbox
     where sent_at is null and tries < 5 and created_at > now() - interval '1 day'
       and (kind <> 'code' or created_at > now() - interval '10 minutes')
       and (locked_at is null or locked_at < now() - interval '1 minute')
     order by id
     limit least(greatest(coalesce(p_limit, 20), 1), 50)
     for update skip locked
  ), upd as (
    update pos_tg_outbox o set locked_at = now(), tries = o.tries + 1
      from picked where o.id = picked.id
    returning o.id, o.chat_id, o.text
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'chat_id', chat_id, 'text', text) order by id), '[]'::jsonb)
    into v from upd;
  return v;
end;
$$;

-- Yuborish natijasi: [{ id, ok, error }]
create or replace function public.tg_outbox_done(p_results jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  r    jsonb;
  v_n  integer := 0;
begin
  if jsonb_typeof(p_results) <> 'array' then
    return jsonb_build_object('ok', false);
  end if;
  for r in select value from jsonb_array_elements(p_results) loop
    if coalesce(r ->> 'id', '') !~ '^\d{1,18}$' then
      continue;
    end if;
    update pos_tg_outbox
       set sent_at = case when coalesce(r ->> 'ok', 'false') = 'true' then now() end,
           error = case when coalesce(r ->> 'ok', 'false') = 'true' then null else left(coalesce(r ->> 'error', 'xato'), 300) end,
           locked_at = null
     where id = (r ->> 'id')::bigint;
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'updated', v_n);
end;
$$;

-- ---------- 10.7 Kirish bosqichlari ----------
-- PIN (va Authenticator) dan keyin yana nima kerak: 'passkey' | 'telegram' | 'tg_unlinked' (kira olmaydi) | null.
-- p_after - tugagan bosqich (null - PIN dan keyin)
create or replace function public.pos_auth_next(p_sid uuid, p_uid text, p_data jsonb, p_mode text, p_after text)
returns text
language plpgsql stable security definer set search_path = public
as $$
declare
  v_role text := lower(coalesce(p_data ->> 'role', ''));
  v_cfg  jsonb;
  v_pk   jsonb;
begin
  if p_after is null and p_mode in ('login', 'approve') and v_role = 'admin' then
    select passkeys into v_pk from pos_staff_secrets where user_id = p_uid;
    if jsonb_typeof(v_pk) = 'array' and jsonb_array_length(v_pk) > 0 then
      return 'passkey';
    end if;
  end if;
  if (p_after is null or p_after = 'passkey') and p_mode = 'login' then
    v_cfg := pos_staff_tg_settings();
    if (v_cfg ->> 'enabled')::boolean and v_cfg -> 'roles' ? v_role and (v_cfg ->> 'bot') is not null then
      if exists (select 1 from pos_staff_tg_pass where session_id = p_sid and user_id = p_uid and until > now()) then
        return null;
      end if;
      if exists (select 1 from pos_staff_tg where user_id = p_uid) then
        return 'telegram';
      end if;
      if (v_cfg ->> 'strict')::boolean then
        return 'tg_unlinked';
      end if;
    end if;
  end if;
  return null;
end;
$$;

-- Telegram'ga yangi kod (15 daqiqada 5 tagacha). Natija qurilmaga: { sent, to, resend_s, expires_s } yoki sabab
create or replace function public.pos_tg_send_code(p_ticket uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions
as $$
declare
  t      pos_auth_tickets;
  g      pos_staff_tg;
  d      pos_devices;
  v_data jsonb;
  v_code text;
  v_sent integer;
begin
  select * into t from pos_auth_tickets where id = p_ticket for update;
  select * into g from pos_staff_tg where user_id = t.user_id;
  if t.id is null or g.user_id is null then
    return jsonb_build_object('sent', false, 'reason', 'unlinked');
  end if;
  select count(*) into v_sent from pos_tg_outbox
   where kind = 'code' and ref = t.user_id and created_at > now() - interval '15 minutes';
  if v_sent >= 5 then
    update pos_auth_tickets set code_hash = null, sent_at = now() where id = t.id;
    return jsonb_build_object('sent', false, 'reason', 'rate', 'to', g.tg_name, 'resend_s', 300);
  end if;
  select data into v_data from pos_records where collection = 'pos_users' and id = t.user_id;
  select * into d from pos_devices where session_id = t.session_id;
  v_code := lpad(((('x' || encode(gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0');
  update pos_auth_tickets
     set code_hash = encode(sha256(convert_to(t.id::text || '|' || v_code, 'UTF8')), 'hex'),
         sent_at = now(), sends = sends + 1, tries = 0, expires_at = now() + interval '10 minutes'
   where id = t.id;
  insert into pos_tg_outbox (chat_id, text, kind, ref)
  values (g.chat_id, format(E'🔐 <b>%s</b>\nSmena kodi: <b>%s</b>\n👤 %s • 📱 %s • 🕒 %s\n' ||
                            E'Kod 10 daqiqa amal qiladi. Kirayotgan siz bo''lmasangiz, kodni hech kimga aytmang va rahbarga xabar bering.',
                            pos_html(pos_cafe_title()), v_code, pos_html(coalesce(v_data ->> 'name', '')),
                            pos_html(coalesce(nullif(d.label, ''), 'qurilma')),
                            to_char(now() at time zone 'Asia/Tashkent', 'HH24:MI')),
          'code', t.user_id);
  perform pos_sec_event('tg_code_sent', 'info',
    format('%s: smena kodi Telegram''ga yuborildi', coalesce(v_data ->> 'name', t.user_id)),
    jsonb_build_object('user_id', t.user_id));
  return jsonb_build_object('sent', true, 'to', g.tg_name, 'resend_s', 60, 'expires_s', 600);
end;
$$;

-- Bosqich chiptasi (yangi yoki mavjudini keyingi bosqichga o'tkazish) va qurilmaga javob
create or replace function public.pos_auth_ticket(p_sid uuid, p_uid text, p_data jsonb, p_mode text, p_label text,
                                                  p_stage text, p_ticket uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions
as $$
declare
  t      pos_auth_tickets;
  s      pos_staff_secrets;
  v_name text := coalesce(p_data ->> 'name', '');
begin
  if p_stage = 'tg_unlinked' then
    if p_ticket is not null then
      update pos_auth_tickets set done = true where id = p_ticket;
    end if;
    perform pos_sec_event('tg_unlinked_login', 'warn',
      format('%s: Telegram ulanmagan - kirish rad etildi', v_name), jsonb_build_object('user_id', p_uid));
    return jsonb_build_object('ok', false, 'reason', 'tg_unlinked', 'user_id', p_uid, 'name', v_name);
  end if;
  delete from pos_auth_tickets where expires_at < now() - interval '1 hour';
  if p_ticket is null then
    insert into pos_auth_tickets (session_id, user_id, mode, label, stage, expires_at)
    values (p_sid, p_uid, p_mode, left(p_label, 60), p_stage, now() + interval '10 minutes')
    returning * into t;
  else
    update pos_auth_tickets set stage = p_stage, tries = 0, expires_at = now() + interval '10 minutes'
     where id = p_ticket
    returning * into t;
  end if;
  if p_stage = 'passkey' then
    update pos_auth_tickets set challenge = encode(gen_random_bytes(32), 'hex'), expires_at = now() + interval '5 minutes'
     where id = t.id
    returning * into t;
    select * into s from pos_staff_secrets where user_id = p_uid;
    return jsonb_build_object('ok', false, 'reason', 'need_passkey', 'ticket', t.id, 'user_id', p_uid, 'name', v_name,
      'passkey', jsonb_build_object(
        'challenge', pos_b64url(decode(t.challenge, 'hex')),
        'credentials', coalesce((select jsonb_agg(jsonb_build_object('id', k ->> 'id', 'rpId', k ->> 'rpId', 'label', k ->> 'label'))
                                   from jsonb_array_elements(coalesce(s.passkeys, '[]'::jsonb)) k), '[]'::jsonb),
        'backup_left', coalesce(jsonb_array_length(s.two_factor -> 'backupCodes'), 0),
        'expires_s', 300));
  end if;
  return jsonb_build_object('ok', false, 'reason', 'need_tg_code', 'ticket', t.id, 'user_id', p_uid, 'name', v_name,
    'telegram', pos_tg_send_code(t.id));
end;
$$;

-- Barcha bosqichlar o'tdi: qurilmani tasdiqlash yoki xodim kirishi (avval pos_pin_check oxiri edi)
create or replace function public.pos_auth_finish(p_sid uuid, p_uid text, p_data jsonb, p_mode text, p_label text)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  d      pos_devices;
  v_sec  pos_staff_secrets;
  v_pass timestamptz;
  v_name text := coalesce(p_data ->> 'name', '');
begin
  if p_mode = 'approve' then
    update pos_devices
       set status = 'trusted', approved_at = now(), approved_by = v_name,
           label = coalesce(nullif(left(p_label, 60), ''), label)
     where session_id = p_sid
    returning * into d;
    perform pos_sec_event('device_approved', 'info',
      format('Qurilma tasdiqlandi: %s (%s PIN''i bilan)', coalesce(nullif(d.label, ''), 'nomsiz'), v_name),
      jsonb_build_object('device_id', p_sid));
    return jsonb_build_object('ok', true, 'user_id', p_uid, 'name', v_name)
           || jsonb_build_object('device', pos_device_state(d));
  end if;

  if p_mode = 'login' then
    update pos_devices
       set staff_id = p_uid, staff_name = v_name, staff_until = now() + interval '12 hours'
     where session_id = p_sid
    returning * into d;
  else
    select * into d from pos_devices where session_id = p_sid;
  end if;

  select * into v_sec from pos_staff_secrets where user_id = p_uid;
  select until into v_pass from pos_staff_tg_pass where session_id = p_sid and user_id = p_uid and until > now();
  return jsonb_build_object(
    'ok', true,
    'user_id', p_uid,
    'name', v_name,
    'role', lower(coalesce(p_data ->> 'role', '')),
    -- Shu qurilmada internetsiz ham kira olishi uchun (faqat shu xodimniki)
    'verifier', jsonb_build_object(
      'pinHash', v_sec.pin_hash, 'pinLength', v_sec.pin_length, 'pinSetAt', v_sec.pin_set_at,
      'twoFactor', v_sec.two_factor, 'twoFactorAt', v_sec.two_factor_at,
      'passkeys', pos_passkey_public(v_sec.passkeys),
      'tgUntil', case when v_pass is not null then pos_ms(v_pass) else 0 end),
    'device', pos_device_state(d)
  );
end;
$$;

-- Keyingi bosqich javobi. p_kind: 'passkey' (p_answer - navigator.credentials.get javobi, JSON),
-- 'backup' (passkey o'rniga Authenticator zaxira kodi), 'telegram' (6 raqamli kod), 'resend' (kodni qayta yuborish)
create or replace function public.pos_auth_step(p_ticket uuid, p_kind text, p_answer text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_sid   uuid := pos_session_id();
  d       pos_devices;
  t       pos_auth_tickets;
  s       pos_staff_secrets;
  v_data  jsonb;
  v_name  text;
  v_ans   jsonb;
  v_key   jsonb;
  v_res   jsonb;
  v_idx   integer;
  v_next  text;
  v_left  integer;
begin
  if p_kind not in ('passkey', 'backup', 'telegram', 'resend') then
    raise exception 'p_kind noto''g''ri';
  end if;
  select * into d from pos_devices where session_id = v_sid for update;
  if d.session_id is null or d.kind <> 'staff' then
    return jsonb_build_object('ok', false, 'reason', 'no_device');
  end if;
  if d.status = 'revoked' then
    return jsonb_build_object('ok', false, 'reason', 'revoked');
  end if;
  if d.locked_until > now() then
    return jsonb_build_object('ok', false, 'reason', 'locked',
      'wait_s', ceil(extract(epoch from (d.locked_until - now())))::integer);
  end if;
  select * into t from pos_auth_tickets where id = p_ticket and session_id = v_sid for update;
  if t.id is null or t.done or t.expires_at < now() or t.stage not in ('passkey', 'telegram') then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;
  if t.mode <> 'approve' and d.status <> 'trusted' then
    return jsonb_build_object('ok', false, 'reason', 'device');
  end if;
  select data into v_data from pos_records where collection = 'pos_users' and id = t.user_id and not deleted;
  if v_data is null then
    update pos_auth_tickets set done = true where id = t.id;
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;
  v_name := coalesce(v_data ->> 'name', '');
  select * into s from pos_staff_secrets where user_id = t.user_id for update;
  v_left := greatest(0, 4 - t.tries);

  if t.stage = 'telegram' then
    if p_kind = 'resend' then
      if t.sent_at > now() - interval '60 seconds' then
        return jsonb_build_object('ok', false, 'reason', 'wait',
          'resend_s', greatest(1, ceil(60 - extract(epoch from (now() - t.sent_at))))::integer);
      end if;
      return jsonb_build_object('ok', false, 'reason', 'need_tg_code', 'ticket', t.id, 'user_id', t.user_id,
                                'name', v_name, 'telegram', pos_tg_send_code(t.id));
    end if;
    if p_kind <> 'telegram' then
      return jsonb_build_object('ok', false, 'reason', 'bad_kind');
    end if;
    if t.code_hash is null or encode(sha256(convert_to(t.id::text || '|' || regexp_replace(coalesce(p_answer, ''), '\D', '', 'g'),
                                                       'UTF8')), 'hex') <> t.code_hash then
      update pos_auth_tickets set tries = tries + 1, done = (tries + 1 >= 5) where id = t.id;
      return pos_register_failure(v_sid, d.status = 'trusted')
             || jsonb_build_object('reason', case when v_left = 0 then 'expired' else 'bad_code' end, 'tries_left', v_left);
    end if;
    insert into pos_staff_tg_pass (session_id, user_id, until)
    values (v_sid, t.user_id, now() + make_interval(hours => (pos_staff_tg_settings() ->> 'hours')::integer))
    on conflict (session_id, user_id) do update set until = excluded.until;
    delete from pos_staff_tg_pass where until < now() - interval '1 day';
  else
    if p_kind = 'backup' then
      v_idx := pos_backup_code_index(s.two_factor -> 'backupCodes', p_answer);
      if v_idx < 0 then
        update pos_auth_tickets set tries = tries + 1, done = (tries + 1 >= 5) where id = t.id;
        return pos_register_failure(v_sid, d.status = 'trusted')
               || jsonb_build_object('reason', case when v_left = 0 then 'expired' else 'bad_code' end, 'tries_left', v_left);
      end if;
      update pos_staff_secrets
         set two_factor = jsonb_set(two_factor, '{backupCodes}', (two_factor -> 'backupCodes') - v_idx), updated_at = now()
       where user_id = t.user_id;
      update pos_records set data = pos_public_user(id, data), updated_by = 'server'
       where collection = 'pos_users' and id = t.user_id;
      perform pos_sec_event('passkey_backup', 'alert',
        format('%s: passkey o''rniga zaxira kod bilan kirildi', v_name), jsonb_build_object('user_id', t.user_id));
    elsif p_kind = 'passkey' then
      v_ans := pos_jsonb_try(p_answer);
      select k.value into v_key from jsonb_array_elements(coalesce(s.passkeys, '[]'::jsonb)) k
       where k.value ->> 'id' = v_ans ->> 'id' limit 1;
      v_res := case when v_key is null then jsonb_build_object('ok', false, 'reason', 'unknown_key')
                    else pos_passkey_check(v_key, v_ans, t.challenge) end;
      if not coalesce((v_res ->> 'ok')::boolean, false) then
        update pos_auth_tickets set tries = tries + 1, done = (tries + 1 >= 5) where id = t.id;
        return pos_register_failure(v_sid, d.status = 'trusted')
               || jsonb_build_object('reason', case when v_left = 0 then 'expired' else 'bad_passkey' end,
                                     'detail', v_res ->> 'reason', 'tries_left', v_left);
      end if;
      update pos_staff_secrets
         set passkeys = (select jsonb_agg(case when k ->> 'id' = v_key ->> 'id'
                                               then k || jsonb_build_object('signCount', (v_res ->> 'count')::bigint,
                                                                            'lastUsedAt', pos_ms(now()))
                                               else k end)
                           from jsonb_array_elements(passkeys) k),
             updated_at = now()
       where user_id = t.user_id;
    else
      return jsonb_build_object('ok', false, 'reason', 'bad_kind');
    end if;
  end if;

  update pos_devices set fail_count = 0, locked_until = null, last_seen_at = now() where session_id = v_sid;
  v_next := pos_auth_next(v_sid, t.user_id, v_data, t.mode, t.stage);
  if v_next is not null then
    return pos_auth_ticket(v_sid, t.user_id, v_data, t.mode, t.label, v_next, t.id);
  end if;
  update pos_auth_tickets set done = true where id = t.id;
  return pos_auth_finish(v_sid, t.user_id, v_data, t.mode, t.label);
end;
$$;

-- ---------- 10.8 Ruxsatlar ----------
revoke all on function public.pos_b64url(bytea) from public, anon, authenticated;
revoke all on function public.pos_b64url_decode(text) from public, anon, authenticated;
revoke all on function public.pos_jsonb_try(text) from public, anon, authenticated;
revoke all on function public.pos_utf8_jsonb(bytea) from public, anon, authenticated;
revoke all on function public.pos_num(jsonb) from public, anon, authenticated;
revoke all on function public.pos_ms(timestamptz) from public, anon, authenticated;
revoke all on function public.pos_html(text) from public, anon, authenticated;
revoke all on function public.pos_money(numeric) from public, anon, authenticated;
revoke all on function public.pos_cafe_title() from public, anon, authenticated;
revoke all on function public.pos_tg_bot_name() from public, anon, authenticated;
revoke all on function public.pos_can_manage_user(jsonb, text) from public, anon, authenticated;
revoke all on function public.pos_sec_alert(text, text, text, text) from public, anon, authenticated;
revoke all on function public.pos_sec_event(text, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.pos_sec_rejected(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.pos_sec_user_change(text, jsonb, public.pos_staff_secrets, public.pos_staff_secrets, jsonb) from public, anon, authenticated;
revoke all on function public.pos_discount_limit_of(jsonb, text) from public, anon, authenticated;
revoke all on function public.pos_check_order_discount(text, jsonb, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.pos_bytes_num(bytea) from public, anon, authenticated;
revoke all on function public.pos_num_bits(numeric) from public, anon, authenticated;
revoke all on function public.pos_modinv(numeric, numeric) from public, anon, authenticated;
revoke all on function public.pos_modpow(numeric, numeric, numeric) from public, anon, authenticated;
revoke all on function public.pos_p256_dbl(numeric[]) from public, anon, authenticated;
revoke all on function public.pos_p256_add(numeric[], numeric, numeric) from public, anon, authenticated;
revoke all on function public.pos_p256_on_curve(numeric, numeric) from public, anon, authenticated;
revoke all on function public.pos_ecdsa_sig(bytea) from public, anon, authenticated;
revoke all on function public.pos_p256_verify(bytea, bytea, bytea, bytea) from public, anon, authenticated;
revoke all on function public.pos_rsa_verify(bytea, bytea, bytea, bytea) from public, anon, authenticated;
revoke all on function public.pos_rp_ok(text) from public, anon, authenticated;
revoke all on function public.pos_origin_ok(text, text) from public, anon, authenticated;
revoke all on function public.pos_passkey_public(jsonb) from public, anon, authenticated;
revoke all on function public.pos_passkey_check(jsonb, jsonb, text) from public, anon, authenticated;
revoke all on function public.pos_staff_tg_settings() from public, anon, authenticated;
revoke all on function public.pos_auth_next(uuid, text, jsonb, text, text) from public, anon, authenticated;
revoke all on function public.pos_tg_send_code(uuid) from public, anon, authenticated;
revoke all on function public.pos_auth_ticket(uuid, text, jsonb, text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.pos_auth_finish(uuid, text, jsonb, text, text) from public, anon, authenticated;

revoke all on function public.pos_security_report(bigint, bigint, integer) from public, anon;
revoke all on function public.pos_passkey_begin(text, text) from public, anon;
revoke all on function public.pos_passkey_finish(uuid, jsonb) from public, anon;
revoke all on function public.pos_passkey_list(text) from public, anon;
revoke all on function public.pos_passkey_remove(text, text) from public, anon;
revoke all on function public.pos_staff_tg_link(text) from public, anon;
revoke all on function public.pos_staff_tg_status(text) from public, anon;
revoke all on function public.pos_staff_tg_unlink(text) from public, anon;
revoke all on function public.pos_auth_step(uuid, text, text) from public, anon;
revoke all on function public.tg_staff_link(text, bigint, bigint, text, text) from public, anon, authenticated;
revoke all on function public.tg_outbox_take(integer) from public, anon, authenticated;
revoke all on function public.tg_outbox_done(jsonb) from public, anon, authenticated;

grant execute on function public.pos_security_report(bigint, bigint, integer) to authenticated;
grant execute on function public.pos_passkey_begin(text, text) to authenticated;
grant execute on function public.pos_passkey_finish(uuid, jsonb) to authenticated;
grant execute on function public.pos_passkey_list(text) to authenticated;
grant execute on function public.pos_passkey_remove(text, text) to authenticated;
grant execute on function public.pos_staff_tg_link(text) to authenticated;
grant execute on function public.pos_staff_tg_status(text) to authenticated;
grant execute on function public.pos_staff_tg_unlink(text) to authenticated;
grant execute on function public.pos_auth_step(uuid, text, text) to authenticated;
grant execute on function public.tg_staff_link(text, bigint, bigint, text, text) to service_role;
grant execute on function public.tg_outbox_take(integer) to service_role;
grant execute on function public.tg_outbox_done(jsonb) to service_role;

-- Supabase API (PostgREST) yangi funksiyalarni darhol ko'rsin
notify pgrst, 'reload schema';
