// Kafe POS: mijoz telefonini tasdiqlaydigan Telegram bot (Supabase Edge Function, nomi: telegram-bot).
// 6-bosqich, 3-qadam, 1-qism. SQL: supabase/phone.sql. Sozlash: SUPABASE.md, 7-bo'lim.
//
// Joylash (CLI'siz): Supabase -> Edge Functions -> Deploy a new function -> Via Editor, nomi "telegram-bot",
// shu faylni to'liq joylab Deploy. Keyin funksiya sozlamasida JWT tekshiruvini O'CHIRING (Telegram token
// yubormaydi) va Edge Functions -> Secrets ga TELEGRAM_BOT_TOKEN (BotFather bergan token) ni qo'shing.
// Oxirida bir marta: https://<loyiha>.supabase.co/functions/v1/telegram-bot?setup=1 (yoki Admin -> Tizim
// sozlamalari -> "📱 Mijoz telefonini tasdiqlash" -> "Botni ulash / tekshirish").
//
// Ish tartibi:
//  - ?setup=1 (GET/POST): token to'g'rimi (getMe), webhook o'rnatiladi (maxfiy sarlavha bilan), bot nomi
//    bazaga yoziladi (tg_bot_save), JWT tekshiruvi o'chirilganmi - o'zini sinab ko'radi. Qayta chaqirish xavfsiz.
//  - Telegram webhook (POST, "X-Telegram-Bot-Api-Secret-Token" sarlavhasi bilan):
//      "/start <token>" -> tokenni shu Telegram foydalanuvchisiga bog'laydi, "📱 Raqamimni yuborish" tugmasi;
//      kontakt -> raqam aynan yuborgan odamniki bo'lsa (contact.user_id = from.id) tasdiqlanadi.
//      "/start st_<token>" -> xodimni shu Telegram hisobiga ulaydi (admin "✈️ Telegram ulash" QR kodi, security.sql 10-bo'lim).
//    Sarlavha noto'g'ri bo'lsa - 401 (boshqa odam soxta "tasdiq" yubora olmaydi).
//  - ?flush=1 (GET/POST, ishonchli qurilmalar turtadi): navbatdagi xabarlarni yuboradi - xodimga smena kodi,
//    Egaga xavfli hodisa xabari (security.sql: tg_outbox_take / tg_outbox_done). Xabarni faqat server yozadi,
//    bu manzil faqat navbatni bo'shatadi: begona odam chaqirsa ham yangi xabar paydo bo'lmaydi.
//
// Bot tokeni faqat shu funksiya sirida (TELEGRAM_BOT_TOKEN): qurilmalarda ham, bazada ham yo'q.
// Bazaga server kaliti bilan faqat phone.sql dagi tg_* funksiyalari orqali yoziladi.
// Fayl tashqi kutubxonasiz (Dashboard muharririga to'liq joylanadi). Tekshiruv: npm run test:phone

export const FUNCTION_NAME = 'telegram-bot';
const TG_API = 'https://api.telegram.org';
const START_RE = /^\/start(?:@\w+)?(?:\s+(\S+))?\s*$/;
const TOKEN_RE = /^[0-9a-f]{32}$/;
const STAFF_TOKEN_RE = /^st_([0-9a-f]{32})$/;
const BOT_TOKEN_RE = /^\d{5,15}:[A-Za-z0-9_-]{30,64}$/;

export interface Deps {
  env: (name: string) => string | undefined;
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
}

type Json = Record<string, unknown>;

interface TgUser { id: number; is_bot?: boolean; first_name?: string; username?: string }
interface TgContact { phone_number?: string; first_name?: string; user_id?: number }
interface TgMessage {
  chat?: { id: number; type?: string };
  from?: TgUser;
  text?: string;
  contact?: TgContact;
}
export interface TgUpdate { update_id?: number; message?: TgMessage; ping?: boolean }

export const CONTACT_BUTTON = '📱 Raqamimni yuborish';

const askKeyboard = {
  keyboard: [[{ text: CONTACT_BUTTON, request_contact: true }]],
  resize_keyboard: true,
  one_time_keyboard: true
};
const removeKeyboard = { remove_keyboard: true };

// +998901234567 -> +998 90 123 45 67
export const formatPhone = (raw: string): string => {
  const d = String(raw || '').replace(/\D/g, '');
  if (/^998\d{9}$/.test(d)) return `+998 ${d.slice(3, 5)} ${d.slice(5, 8)} ${d.slice(8, 10)} ${d.slice(10)}`;
  return d ? `+${d}` : '';
};

const cafeLine = (cafe: unknown): string => (typeof cafe === 'string' && cafe.trim() ? `☕ ${cafe.trim()}\n\n` : '');

export const TEXT = {
  ask: (cafe: unknown) => `${cafeLine(cafe)}Telefon raqamingizni tasdiqlash uchun pastdagi «${CONTACT_BUTTON}» tugmasini bosing.\n\n` +
    'Raqam faqat kafe uchun ishlatiladi. Kod yozish shart emas.',
  verified: (phone: string) => `✅ Raqamingiz tasdiqlandi: ${formatPhone(phone)}\n\n` +
    'Endi kafe sahifasiga (brauzerga) qayting - u o\'zi davom etadi.',
  notOwn: 'Faqat o\'zingizning raqamingizni pastdagi tugma orqali yuboring.',
  noSession: 'Avval kafe sahifasida «📱 Raqamni tasdiqlash» ni bosing va Telegram\'ni o\'sha yerdan oching.',
  expired: 'Bu havola eskirgan. Kafe sahifasida «📱 Raqamni tasdiqlash» ni qayta bosing.',
  taken: 'Bu havola boshqa Telegram hisobi bilan ochilgan. Kafe sahifasida qaytadan boshlang.',
  done: 'Raqamingiz allaqachon tasdiqlangan. Kafe sahifasiga qayting.',
  rate: 'Juda ko\'p urinish. 10 daqiqadan keyin qayta urinib ko\'ring.',
  badPhone: 'Raqamni o\'qib bo\'lmadi. Pastdagi tugma orqali qayta yuboring.',
  welcome: 'Assalomu alaykum! Bu bot kafe mijozlarining telefon raqamini tasdiqlaydi.\n\n' +
    'Kafe sahifasida (stoldagi QR kod) «📱 Raqamni tasdiqlash» ni bosing - shu yerga qaytib kelasiz.\n\n' +
    'Kafe xodimisiz? Admin ekranidagi «✈️ Telegram ulash» QR kodini telefoningiz bilan skaner qiling.',
  staffLinked: (name: string, cafe: unknown) => `✅ ${cafeLine(cafe)}Siz «${name}» sifatida ulandingiz.\n\n` +
    'Smena boshida kirish kodi shu yerga keladi. Kodni hech kimga aytmang: kirayotgan siz bo\'lmasangiz, rahbarga xabar bering.',
  staffExpired: 'Bu havola eskirgan yoki ishlatilgan. Admin «✈️ Telegram ulash» ni qayta bossin va yangi QR kodni skaner qiling.',
  staffTaken: 'Bu Telegram hisobi boshqa xodimga ulangan. Avval admin o\'sha xodimning Telegram\'ini uzsin.',
  error: 'Hozir server javob bermadi. Birozdan keyin qayta urinib ko\'ring.'
};

const hex = (buf: ArrayBuffer): string => Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');

// Webhook maxfiy sarlavhasi: bot tokenidan hosil qilinadi (alohida sir yaratish shart emas)
export async function webhookSecret(botToken: string): Promise<string> {
  const data = new TextEncoder().encode(`cafe-pos-webhook|${botToken}`);
  return hex(await crypto.subtle.digest('SHA-256', data)).slice(0, 48);
}

const sameText = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};

// Server kaliti: eski (service_role JWT) yoki yangi (SUPABASE_SECRET_KEYS -> default)
export function serviceKey(env: Deps['env']): string {
  const legacy = String(env('SUPABASE_SERVICE_ROLE_KEY') || '').trim();
  if (legacy) return legacy;
  try {
    const keys = JSON.parse(String(env('SUPABASE_SECRET_KEYS') || '{}')) as Record<string, unknown>;
    return typeof keys.default === 'string' ? keys.default : '';
  } catch {
    return '';
  }
}

export const functionUrl = (env: Deps['env']): string =>
  `${String(env('SUPABASE_URL') || '').replace(/\/+$/, '')}/functions/v1/${FUNCTION_NAME}`;

async function rpc(deps: Deps, fn: string, args: Json): Promise<Json> {
  const body = await rpcRaw(deps, fn, args);
  return body && typeof body === 'object' && !Array.isArray(body) ? (body as Json) : {};
}

async function rpcRaw(deps: Deps, fn: string, args: Json): Promise<unknown> {
  const base = String(deps.env('SUPABASE_URL') || '').replace(/\/+$/, '');
  const key = serviceKey(deps.env);
  if (!base || !key) throw new Error('SUPABASE_URL yoki server kaliti yo\'q');
  const headers: Record<string, string> = { 'Content-Type': 'application/json', apikey: key };
  // Eski kalit - JWT (Authorization bilan), yangi sb_secret_... - faqat apikey sarlavhasida
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
  const res = await deps.fetch(`${base}/rest/v1/rpc/${fn}`, { method: 'POST', headers, body: JSON.stringify(args) });
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!res.ok) {
    const msg = body && typeof body === 'object' && 'message' in body ? String((body as Json).message) : text;
    throw new Error(`${fn}: ${res.status} ${msg}`.slice(0, 300));
  }
  return body;
}

async function tg(deps: Deps, token: string, method: string, payload: Json): Promise<Json> {
  const res = await deps.fetch(`${TG_API}/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  try {
    return (await res.json()) as Json;
  } catch {
    return { ok: false, description: `HTTP ${res.status}` };
  }
}

const send = (deps: Deps, token: string, chatId: number, text: string, markup?: Json) =>
  tg(deps, token, 'sendMessage', { chat_id: chatId, text, ...(markup ? { reply_markup: markup } : {}) });

// Telegram'dan kelgan bitta xabar
export async function handleUpdate(update: TgUpdate, deps: Deps, token: string): Promise<void> {
  const msg = update?.message;
  const chatId = msg?.chat?.id;
  const from = msg?.from;
  if (!msg || typeof chatId !== 'number' || msg.chat?.type !== 'private' || !from || from.is_bot) return;

  try {
    if (msg.contact) {
      // Faqat o'z raqami: boshqa odamning kontaktini ulashib yuborgan bo'lsa user_id farq qiladi yoki yo'q
      if (msg.contact.user_id !== from.id) {
        await send(deps, token, chatId, TEXT.notOwn, askKeyboard);
        return;
      }
      const res = await rpc(deps, 'tg_phone_confirm', {
        p_tg_user: from.id,
        p_phone: String(msg.contact.phone_number || ''),
        p_first_name: String(from.first_name || msg.contact.first_name || ''),
        p_username: String(from.username || '')
      });
      if (res.ok === true) await send(deps, token, chatId, TEXT.verified(String(res.phone || '')), removeKeyboard);
      else if (res.reason === 'bad_phone') await send(deps, token, chatId, TEXT.badPhone, askKeyboard);
      else await send(deps, token, chatId, TEXT.noSession, removeKeyboard);
      return;
    }

    const text = typeof msg.text === 'string' ? msg.text.trim() : '';
    const start = START_RE.exec(text);
    if (start) {
      const param = start[1] || '';
      if (!param) {
        await send(deps, token, chatId, TEXT.welcome);
        return;
      }
      const staff = STAFF_TOKEN_RE.exec(param);
      if (staff) {
        // Xodimni ulash (security.sql -> tg_staff_link): smena kodi va xavfsizlik xabarlari shu chatga
        const res = await rpc(deps, 'tg_staff_link', {
          p_token: staff[1],
          p_tg_user: from.id,
          p_chat: chatId,
          p_first_name: String(from.first_name || ''),
          p_username: String(from.username || '')
        });
        if (res.ok === true) await send(deps, token, chatId, TEXT.staffLinked(String(res.name || 'xodim'), res.cafe), removeKeyboard);
        else if (res.reason === 'taken') await send(deps, token, chatId, TEXT.staffTaken);
        else await send(deps, token, chatId, TEXT.staffExpired);
        return;
      }
      if (!TOKEN_RE.test(param)) {
        await send(deps, token, chatId, TEXT.expired);
        return;
      }
      const res = await rpc(deps, 'tg_phone_bind', {
        p_id: param,
        p_tg_user: from.id,
        p_chat: chatId,
        p_first_name: String(from.first_name || '')
      });
      if (res.ok === true) await send(deps, token, chatId, TEXT.ask(res.cafe), askKeyboard);
      else if (res.reason === 'done') await send(deps, token, chatId, TEXT.done, removeKeyboard);
      else if (res.reason === 'taken') await send(deps, token, chatId, TEXT.taken);
      else if (res.reason === 'rate') await send(deps, token, chatId, TEXT.rate);
      else await send(deps, token, chatId, TEXT.expired);
      return;
    }

    await send(deps, token, chatId, TEXT.welcome);
  } catch (e) {
    console.error('telegram-bot:', e instanceof Error ? e.message : e);
    await send(deps, token, chatId, TEXT.error).catch(() => undefined);
  }
}

// ?flush=1: navbatdagi xabarlar (smena kodi, xavfli hodisa) - security.sql 10-bo'lim
export interface FlushResult extends Json {
  ok: boolean;
  sent: number;
  failed: number;
  error?: string;
}

export async function flushOutbox(deps: Deps, token: string, limit = 20): Promise<FlushResult> {
  let items: unknown;
  try {
    items = await rpcRaw(deps, 'tg_outbox_take', { p_limit: limit });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const noSql = /could not find the function|schema cache|PGRST202|404/i.test(msg);
    return { ok: false, sent: 0, failed: 0, error: noSql ? 'no_sql' : 'db' };
  }
  const list = Array.isArray(items) ? items as Json[] : [];
  const results: Json[] = [];
  let sent = 0;
  for (const item of list) {
    const chatId = Number(item.chat_id);
    const text = typeof item.text === 'string' ? item.text : '';
    if (!Number.isFinite(chatId) || !text) {
      results.push({ id: item.id, ok: false, error: 'bad_item' });
      continue;
    }
    let res: Json;
    try {
      res = await tg(deps, token, 'sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true });
    } catch (e) {
      res = { ok: false, description: e instanceof Error ? e.message : String(e) };
    }
    if (res.ok === true) sent += 1;
    results.push({ id: item.id, ok: res.ok === true, error: res.ok === true ? null : String(res.description || 'xato').slice(0, 200) });
  }
  if (results.length > 0) {
    try {
      await rpc(deps, 'tg_outbox_done', { p_results: results });
    } catch (e) {
      console.error('telegram-bot flush:', e instanceof Error ? e.message : e);
    }
  }
  return { ok: true, sent, failed: results.length - sent };
}

export interface SetupResult extends Json {
  ok: boolean;
  error?: string;
  message: string;
}

// ?setup=1: botni ulash yoki tekshirish (admin tugmasi yoki brauzer)
export async function setupBot(deps: Deps): Promise<SetupResult> {
  const token = String(deps.env('TELEGRAM_BOT_TOKEN') || '').trim();
  if (!token) {
    return { ok: false, error: 'no_token', message: "⛔ TELEGRAM_BOT_TOKEN siri qo'shilmagan: Edge Functions -> Secrets" };
  }
  if (!BOT_TOKEN_RE.test(token)) {
    return { ok: false, error: 'bad_token', message: "⛔ TELEGRAM_BOT_TOKEN noto'g'ri ko'rinishda (BotFather bergan tokenni to'liq nusxalang)" };
  }
  const me = await tg(deps, token, 'getMe', {});
  const meResult = (me.result || {}) as Json;
  const bot = typeof meResult.username === 'string' ? meResult.username : '';
  if (me.ok !== true || !bot) {
    return { ok: false, error: 'bad_token', message: `⛔ Telegram tokenni qabul qilmadi: ${String(me.description || 'noma\'lum xato')}` };
  }

  const url = functionUrl(deps.env);
  const secret = await webhookSecret(token);
  const hook = await tg(deps, token, 'setWebhook', {
    url,
    secret_token: secret,
    allowed_updates: ['message'],
    max_connections: 10
  });
  if (hook.ok !== true) {
    return { ok: false, error: 'webhook', bot, message: `⛔ Webhook o'rnatilmadi: ${String(hook.description || 'noma\'lum xato')}` };
  }

  // JWT tekshiruvi o'chirilganmi: o'zimizga Telegram kabi (tokensiz) so'rov yuboramiz.
  // 401 - JWT tekshiruvi yoqiq; boshqa xato - aniqlab bo'lmadi (ogohlantirish bilan davom etamiz)
  let jwtOff = false;
  let pingStatus = 0;
  try {
    const ping = await deps.fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret },
      body: JSON.stringify({ update_id: 0, ping: true })
    });
    pingStatus = ping.status;
    const body = (await ping.json().catch(() => ({}))) as Json;
    jwtOff = ping.ok && body.pong === true;
  } catch {
    pingStatus = -1;
  }

  try {
    await rpc(deps, 'tg_bot_save', { p_username: bot });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const noSql = /could not find the function|schema cache|PGRST202|404/i.test(msg);
    return {
      ok: false,
      error: noSql ? 'no_sql' : 'db',
      bot,
      jwtOff,
      message: noSql
        ? "⛔ supabase/phone.sql ishga tushirilmagan: SQL Editor'da faylni joylab Run bosing, keyin qayta tekshiring"
        : `⛔ Bazaga yozib bo'lmadi: ${msg}`
    };
  }

  const info = await tg(deps, token, 'getWebhookInfo', {});
  const infoResult = (info.result || {}) as Json;
  const lastError = typeof infoResult.last_error_message === 'string' ? infoResult.last_error_message : '';

  if (pingStatus === 401 || (!jwtOff && /401/.test(lastError))) {
    return {
      ok: false,
      error: 'jwt_on',
      bot,
      jwtOff: false,
      message: "⚠️ Bot ulandi, lekin funksiyada JWT tekshiruvi yoqiq: Telegram xabarlari yetib bormaydi. " +
        "Edge Functions -> telegram-bot -> sozlamalar: JWT tekshiruvini o'chiring, keyin qayta tekshiring"
    };
  }

  return {
    ok: true,
    bot,
    jwtOff,
    webhook: url,
    pending: Number(infoResult.pending_update_count || 0),
    lastError,
    message: jwtOff
      ? `✅ Bot ulandi: @${bot}. Mijoz telefoni Telegram orqali tasdiqlanadi.`
      : `✅ Bot ulandi: @${bot}. ⚠️ Funksiya o'zini sinab ko'ra olmadi (javob: ${pingStatus}): bot javob bermasa, ` +
        "funksiya sozlamasida JWT tekshiruvi o'chirilganini tekshiring."
  };
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type'
};

const json = (status: number, body: Json): Response =>
  new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' }
  });

export function createHandler(deps: Deps): (req: Request) => Promise<Response> {
  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const url = new URL(req.url);

    if (url.searchParams.has('setup')) {
      try {
        const res = await setupBot(deps);
        return json(200, res);
      } catch (e) {
        return json(200, { ok: false, error: 'network', message: `⛔ Telegram bilan bog'lanib bo'lmadi: ${e instanceof Error ? e.message : e}` });
      }
    }

    if (url.searchParams.has('flush')) {
      const botToken = String(deps.env('TELEGRAM_BOT_TOKEN') || '').trim();
      if (!botToken) return json(200, { ok: false, sent: 0, failed: 0, error: 'no_token' });
      return json(200, await flushOutbox(deps, botToken));
    }

    if (req.method !== 'POST') return json(404, { ok: false, message: 'Bu manzil Telegram bot uchun' });

    const token = String(deps.env('TELEGRAM_BOT_TOKEN') || '').trim();
    const given = req.headers.get('x-telegram-bot-api-secret-token') || '';
    if (!token || !given || !sameText(given, await webhookSecret(token))) {
      return json(401, { ok: false });
    }

    let update: TgUpdate | null = null;
    try {
      update = (await req.json()) as TgUpdate;
    } catch {
      update = null;
    }
    if (update?.ping === true) return json(200, { ok: true, pong: true });
    // Telegram'ga har doim 200: aks holda u bir xabarni qayta-qayta yuboradi
    if (update) await handleUpdate(update, deps, token);
    return json(200, { ok: true });
  };
}

// Supabase Edge Runtime (Deno) da ishga tushadi; sinovda (Node, Vitest) faqat funksiyalar import qilinadi
const denoNs = (globalThis as unknown as {
  Deno?: { serve: (h: (req: Request) => Promise<Response>) => unknown; env: { get: (k: string) => string | undefined } };
}).Deno;
if (denoNs) {
  denoNs.serve(createHandler({
    env: (k) => denoNs.env.get(k),
    fetch: (input, init) => fetch(input, init)
  }));
}
