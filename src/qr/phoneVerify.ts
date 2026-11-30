// Mijoz telefonini kafening Telegram boti orqali tasdiqlash (6-bosqich, 3-qadam, 1-qism) - telefon tomoni.
// Server: supabase/phone.sql (cust_phone_*), bot: supabase/functions/telegram-bot/index.ts.
//
// Oqim: cust_phone_start -> { id, secret, bot } -> telefon t.me/<bot>?start=<id> ni ochadi -> botda
// "📱 Raqamimni yuborish" -> sahifa cust_phone_status(id, secret) ni so'rab turadi -> 'verified'.
// Telefonda saqlanadi (localStorage, faqat shu telefonda): id va maxfiy kalit. Keyingi QR-buyurtmalarga
// { cs: id, cst: secret } qo'shiladi: xodim "✅ Tasdiqlangan mijoz" belgisini ko'radi.
// Tekshiruv: npm run test:phone

export const PHONE_SESSION_KEY = 'qr_customer_phone';
/** Tasdiqlanmagan token serverda 15 daqiqa yashaydi */
export const PENDING_TTL_MS = 15 * 60 * 1000;
/** Tasdiqlangan raqam telefonda shuncha saqlanadi (server ham shuncha, ishlatilsa uzayadi) */
export const VERIFIED_TTL_MS = 180 * 24 * 60 * 60 * 1000;

export type PhoneStatus = 'pending' | 'bound' | 'verified';

export interface PhoneSession {
  id: string;
  secret: string;
  status: PhoneStatus;
  bot: string;
  /** Tasdiq boshlangan vaqt (ms) */
  startedAt: number;
  /** Server oxirgi marta "verified" degan vaqt (ms) */
  checkedAt?: number;
  phone?: string;
  name?: string;
  verifiedAt?: number;
}

const ID_RE = /^[0-9a-f]{32}$/;
const SECRET_RE = /^[0-9a-f]{64}$/;
const BOT_RE = /^[A-Za-z][A-Za-z0-9_]{3,31}$/;

export const isValidBotName = (bot: unknown): bot is string => typeof bot === 'string' && BOT_RE.test(bot);

/** Botni ochadigan havola. Noto'g'ri qiymatda null (boshqa saytga yo'naltirilmasin) */
export function telegramStartLink(bot: unknown, id: unknown): string | null {
  if (!isValidBotName(bot) || typeof id !== 'string' || !ID_RE.test(id)) return null;
  return `https://t.me/${bot}?start=${id}`;
}

/** Faqat raqamlar, boshida "+" : "998 90 123-45-67" -> "+998901234567". Noto'g'ri bo'lsa '' */
export function normalizePhone(raw: unknown): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15 ? `+${digits}` : '';
}

/** +998901234567 -> "+998 90 123 45 67" */
export function formatPhone(raw: unknown): string {
  const p = normalizePhone(raw);
  const m = /^\+998(\d{2})(\d{3})(\d{2})(\d{2})$/.exec(p);
  return m ? `+998 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : p;
}

/** Xodim ekrani uchun: "+998 90 *** ** 67" (supabase/phone.sql -> cust_phone_mask bilan bir xil) */
export function maskPhone(raw: unknown): string {
  const p = normalizePhone(raw);
  if (!p) return '';
  const m = /^\+998(\d{2})\d{5}(\d{2})$/.exec(p);
  return m ? `+998 ${m[1]} *** ** ${m[2]}` : `${p.slice(0, 4)} *** ${p.slice(-2)}`;
}

const STATUSES: readonly PhoneStatus[] = ['pending', 'bound', 'verified'];

/** Saqlangan yozuvni tekshirish: buzilgan, eskirgan yoki begona qiymat - null */
export function parsePhoneSession(raw: unknown, now: number = Date.now()): PhoneSession | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' ? r.id : '';
  const secret = typeof r.secret === 'string' ? r.secret : '';
  const status = STATUSES.find(s => s === r.status);
  if (!ID_RE.test(id) || !SECRET_RE.test(secret) || !status) return null;
  const startedAt = Number(r.startedAt) || 0;
  const bot = isValidBotName(r.bot) ? r.bot : '';
  if (status === 'verified') {
    const phone = normalizePhone(r.phone);
    const checkedAt = Number(r.checkedAt) || Number(r.verifiedAt) || startedAt;
    if (!phone || now - checkedAt > VERIFIED_TTL_MS) return null;
    return {
      id, secret, status, bot, startedAt, checkedAt, phone,
      name: typeof r.name === 'string' ? r.name.slice(0, 64) : '',
      verifiedAt: Number(r.verifiedAt) || checkedAt
    };
  }
  if (!bot || now - startedAt > PENDING_TTL_MS) return null;
  return { id, secret, status, bot, startedAt };
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const defaultStorage = (): StorageLike | null => {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
};

export function readPhoneSession(storage: StorageLike | null = defaultStorage(), now: number = Date.now()): PhoneSession | null {
  if (!storage) return null;
  try {
    return parsePhoneSession(JSON.parse(storage.getItem(PHONE_SESSION_KEY) || 'null'), now);
  } catch {
    return null;
  }
}

export function writePhoneSession(session: PhoneSession | null, storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  try {
    if (session) storage.setItem(PHONE_SESSION_KEY, JSON.stringify(session));
    else storage.removeItem(PHONE_SESSION_KEY);
  } catch {
    // xotira to'lgan yoki yopiq (yashirin oyna): tasdiq faqat shu sahifa ochiq turganda ishlaydi
  }
}

/** cust_phone_start javobidan yangi sessiya */
export function sessionFromStart(res: unknown, now: number = Date.now()): PhoneSession | null {
  if (!res || typeof res !== 'object') return null;
  const r = res as Record<string, unknown>;
  return parsePhoneSession({ id: r.id, secret: r.secret, bot: r.bot, status: 'pending', startedAt: now }, now);
}

/**
 * cust_phone_status javobini sessiyaga qo'llash. 'expired' yoki tushunarsiz javob - null (sessiya o'chadi).
 * Javob o'zgarmagan bo'lsa - o'sha obyekt (React keraksiz qayta chizmasin).
 */
export function applyPhoneStatus(session: PhoneSession, res: unknown, now: number = Date.now()): PhoneSession | null {
  const r = res && typeof res === 'object' ? (res as Record<string, unknown>) : {};
  if (r.status === 'verified') {
    const phone = normalizePhone(r.phone);
    if (!phone) return null;
    const name = typeof r.name === 'string' ? r.name.slice(0, 64) : '';
    const verifiedAt = Number(r.verifiedAt) || session.verifiedAt || now;
    return {
      id: session.id, secret: session.secret, status: 'verified', bot: session.bot,
      startedAt: session.startedAt, checkedAt: now, phone, name, verifiedAt
    };
  }
  if (r.status === 'pending' || r.status === 'bound') {
    // Tasdiqlangan raqam qaytib "pending" bo'lmaydi: server shunday desa - sessiya yaroqsiz
    if (session.status === 'verified') return null;
    return r.status === session.status ? session : { ...session, status: r.status };
  }
  return null;
}

/** QR-buyurtma kontekstiga (qr.sql -> qr_submit_order) qo'shiladigan maydonlar */
export function phoneCtx(session: PhoneSession | null): { cs?: string; cst?: string } {
  return session && session.status === 'verified' ? { cs: session.id, cst: session.secret } : {};
}

// ---------------------------------------------------------------------------
// Admin: botni ulash / tekshirish (Edge Function "?setup=1")
// ---------------------------------------------------------------------------

export const BOT_FUNCTION_NAME = 'telegram-bot';

/** https://<loyiha>.supabase.co -> https://<loyiha>.supabase.co/functions/v1/telegram-bot?setup=1 */
export function botSetupUrl(supabaseUrl: unknown): string | null {
  const base = typeof supabaseUrl === 'string' ? supabaseUrl.trim().replace(/\/+$/, '') : '';
  if (!/^https?:\/\/[^\s/]+$/.test(base)) return null;
  return `${base}/functions/v1/${BOT_FUNCTION_NAME}?setup=1`;
}

export interface BotCheck {
  ok: boolean;
  tone: 'green' | 'amber' | 'red';
  text: string;
  bot?: string;
}

/** Edge Function javobi (yoki HTTP holati) -> admin ekranidagi matn */
export function explainBotSetup(httpStatus: number, body: unknown): BotCheck {
  const b = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const bot = isValidBotName(b.bot) ? b.bot : undefined;
  const message = typeof b.message === 'string' ? b.message : '';
  if (httpStatus === 404 && !message) {
    return { ok: false, tone: 'red', text: `⛔ "${BOT_FUNCTION_NAME}" funksiyasi topilmadi: Supabase -> Edge Functions da shu nom bilan joylang` };
  }
  if (httpStatus === 401) {
    return { ok: false, tone: 'red', text: "⛔ Funksiyada JWT tekshiruvi yoqiq: Edge Functions -> telegram-bot sozlamasida o'chiring" };
  }
  if (httpStatus < 200 || httpStatus >= 300 || !message) {
    return { ok: false, tone: 'red', text: `⛔ Funksiya javobi tushunarsiz (HTTP ${httpStatus || '—'})` };
  }
  if (b.ok === true) return { ok: true, tone: message.includes('⚠️') ? 'amber' : 'green', text: message, bot };
  return { ok: false, tone: b.error === 'jwt_on' ? 'amber' : 'red', text: message, bot };
}
