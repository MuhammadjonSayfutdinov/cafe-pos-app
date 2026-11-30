// Promo-kod va kupon (6-bosqich, 1-qadam).
//
// Promo-kod - hammaga e'lon qilinadigan kod ("NAVRUZ20"), cheklovlari bilan (muddat, kun va soat, eng kam
// summa, buyurtma turi, umumiy ishlatish soni). Kupon - bir martalik noyob kod ("K-7F3K-2QX9"), odatda
// sovg'a yoki keyingi tashrif uchun; bir nechtasi birdan yaratiladi.
//
// Saqlash: pos_promos (har biri alohida yozuv, bulut orqali). Yozish - faqat "Tizim sozlamalari" huquqli
// admin (supabase/security.sql). Kod kassada qo'llanadi; chegirma summasi faqat calcOrderTotals da
// (promoRule -> calcOrderTotals({ promo })). Ishlatilgan soni cheklardan hisoblanadi (har chek alohida
// yozuv: ikki kassa bir vaqtda yozsa ham yo'qolmaydi) + archivedUses (cheklar tarixi tozalanganda).

import { CLOSED_ORDER_STATUSES, ORDER_STATUS } from '../constants/orderStatus';
import type { PromoDiscountRule } from './orderTotals';
import { ORDER_TYPES, type OrderTypeId } from './orderType';

export const PROMOS_KEY = 'pos_promos';

export type PromoKind = 'promo' | 'coupon';
export type PromoType = 'percent' | 'sum';

export interface Promo {
  id: string;
  kind: PromoKind;
  /** ekranda va chekda ko'rinadigan kod (katta harf) */
  code: string;
  title?: string;
  type: PromoType;
  /** foiz (1-100) yoki summa (so'm) */
  value: number;
  /** foizli chegirmaning eng ko'p summasi (so'm), 0 - cheklanmagan */
  maxDiscount?: number;
  /** eng kam taomlar summasi (so'm) */
  minSubTotal?: number;
  /** amal qilish boshlanishi va oxiri (ms) */
  startsAt?: number | null;
  endsAt?: number | null;
  /** hafta kunlari (0 - yakshanba ... 6 - shanba), bo'sh - har kuni */
  days?: number[];
  /** soat oralig'i "HH:MM" (tunda o'tsa ham bo'ladi: 22:00-02:00), bo'sh - kun bo'yi */
  timeFrom?: string;
  timeTo?: string;
  /** qaysi buyurtma turida ishlaydi, bo'sh - hammasida */
  orderTypes?: OrderTypeId[];
  /** umumiy ishlatish soni chegarasi (kupon - 1), 0 / null - cheklanmagan */
  maxUses?: number | null;
  /** cheklar tarixi tozalanganda o'chgan cheklardagi ishlatishlar */
  archivedUses?: number;
  active: boolean;
  batchId?: string;
  createdAt?: number;
  createdBy?: string;
  updatedAt?: number;
  updatedBy?: string;
}

/** Chekka yoziladigan qisqa ma'lumot (order.promo) */
export interface OrderPromo {
  id: string;
  code: string;
  kind: PromoKind;
  title: string;
  type: PromoType;
  value: number;
  /** shu chekda berilgan chegirma (so'm) */
  amount: number;
}

export type PromoReason =
  | 'empty'
  | 'not_found'
  | 'inactive'
  | 'not_started'
  | 'expired'
  | 'wrong_day'
  | 'wrong_time'
  | 'order_type'
  | 'min_sum'
  | 'used_up';

export interface PromoContext {
  /** hozirgi vaqt (ms) */
  now: number;
  orderType: OrderTypeId;
  /** taomlar summasi (calcOrderTotals -> goodsTotal) */
  goodsTotal: number;
  /** barcha cheklar (ishlatilgan sonini hisoblash uchun) */
  orders?: unknown;
  /** to'lanayotgan chek (o'zi hisobga olinmaydi) */
  orderId?: unknown;
}

export type PromoCheck =
  | { ok: true; promo: Promo; rule: PromoDiscountRule; used: number }
  | { ok: false; reason: PromoReason; message: string; promo?: Promo };

type Dict = Record<string, unknown>;
const isObj = (x: unknown): x is Dict => x !== null && typeof x === 'object' && !Array.isArray(x);
const num = (x: unknown): number => {
  const n = Number(x);
  return Number.isFinite(n) ? n : 0;
};
const money = (x: unknown): number => Math.max(0, Math.round(num(x)));
const fmt = (n: number): string => Math.round(n).toLocaleString('ru-RU').replace(/ /g, ' ');

export const DAY_LABELS: readonly string[] = Object.freeze(['Ya', 'Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh']);

// ==========================================
// KOD
// ==========================================

/** Kodni solishtirish kaliti: katta harf, faqat harf va raqam ("navruz 20", "NAVRUZ-20" -> "NAVRUZ20") */
export const codeKey = (code: unknown): string =>
  String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Saqlanadigan ko'rinish: katta harf, bo'sh joysiz */
export const normalizeCode = (code: unknown): string =>
  String(code ?? '').toUpperCase().replace(/\s+/g, '').replace(/[^A-Z0-9_-]/g, '');

const CODE_RE = /^[A-Z0-9][A-Z0-9_-]{2,19}$/;
export const isValidCode = (code: string): boolean => CODE_RE.test(code) && codeKey(code).length >= 3;

// Adashtiradigan belgilar yo'q (0/O, 1/I/L)
const COUPON_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const randomInts = (n: number, max: number): number[] => {
  const out: number[] = [];
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint32Array) => Uint32Array } }).crypto;
  if (c && typeof c.getRandomValues === 'function') {
    const buf = new Uint32Array(n);
    c.getRandomValues(buf);
    buf.forEach(v => out.push(v % max));
  } else {
    for (let i = 0; i < n; i += 1) out.push(Math.floor(Math.random() * max));
  }
  return out;
};

/** Noyob kupon kodi "K-XXXX-XXXX" (mavjud kodlar bilan to'qnashmaydi) */
export function generateCouponCode(existing: Iterable<string> = [], rand: (n: number, max: number) => number[] = randomInts): string {
  const taken = new Set(Array.from(existing, codeKey));
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const chars = rand(8, COUPON_ALPHABET.length).map(i => COUPON_ALPHABET[i % COUPON_ALPHABET.length]).join('');
    const code = `K-${chars.slice(0, 4)}-${chars.slice(4)}`;
    if (!taken.has(codeKey(code))) return code;
  }
  throw new Error('coupon_code_exhausted');
}

// ==========================================
// RO'YXAT VA ISHLATILISH
// ==========================================

export const promoList = (promos: unknown): Promo[] =>
  (Array.isArray(promos) ? promos : []).filter((p): p is Promo => isObj(p) && typeof p.id === 'string' && Boolean(p.code));

/** Kod bo'yicha topish (bir xil kodlilardan yoqilgani ustun) */
export function findPromo(promos: unknown, code: unknown): Promo | null {
  const key = codeKey(code);
  if (!key) return null;
  const found = promoList(promos).filter(p => codeKey(p.code) === key);
  return found.find(p => p.active !== false) || found[0] || null;
}

const COUNTED: readonly string[] = CLOSED_ORDER_STATUSES.filter(s => s !== ORDER_STATUS.CANCELLED);

/** Shu promo-kod qo'llangan yopilgan cheklar (bekor qilingani hisobga olinmaydi) */
export function promoOrders(promo: Pick<Promo, 'id'>, orders: unknown, exceptOrderId?: unknown): Dict[] {
  const except = exceptOrderId === undefined || exceptOrderId === null ? null : String(exceptOrderId);
  return (Array.isArray(orders) ? orders : []).filter((o): o is Dict =>
    isObj(o)
    && isObj(o.promo)
    && String(o.promo.id) === String(promo.id)
    && COUNTED.includes(String(o.status ?? ''))
    && (except === null || String(o.id) !== except));
}

/** Necha marta ishlatilgan */
export const promoUsage = (promo: Promo, orders: unknown, exceptOrderId?: unknown): number =>
  money(promo.archivedUses) + promoOrders(promo, orders, exceptOrderId).length;

/** Jami berilgan chegirma (so'm) */
export const promoDiscountTotal = (promo: Promo, orders: unknown): number =>
  promoOrders(promo, orders).reduce((s, o) => s + money(isObj(o.promo) ? o.promo.amount : 0), 0);

/** Umumiy ishlatish chegarasi (kupon - doim 1) */
export const usageLimitOf = (promo: Pick<Promo, 'kind' | 'maxUses'>): number =>
  promo.kind === 'coupon' ? 1 : money(promo.maxUses);

// ==========================================
// QOIDALAR
// ==========================================

const toMinutes = (hhmm: unknown): number | null => {
  const m = String(hhmm ?? '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
};

/** Soat oralig'idami ([from, to), tunda o'tsa: 22:00-02:00) */
export function inTimeWindow(promo: Pick<Promo, 'timeFrom' | 'timeTo'>, now: number): boolean {
  const from = toMinutes(promo.timeFrom);
  const to = toMinutes(promo.timeTo);
  if (from === null || to === null || from === to) return true;
  const d = new Date(now);
  const cur = d.getHours() * 60 + d.getMinutes();
  return from < to ? cur >= from && cur < to : cur >= from || cur < to;
}

/** calcOrderTotals uchun chegirma qoidasi */
export const promoRule = (promo: Pick<Promo, 'type' | 'value' | 'maxDiscount'>): PromoDiscountRule => ({
  type: promo.type === 'sum' ? 'sum' : 'percent',
  value: num(promo.value),
  maxDiscount: promo.type === 'percent' ? money(promo.maxDiscount) : 0
});

const fail = (reason: PromoReason, message: string, promo?: Promo): PromoCheck =>
  ({ ok: false, reason, message, ...(promo ? { promo } : {}) });

const dateText = (ms: number): string => {
  const d = new Date(ms);
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
};

/** Promo-kodni shu chekka qo'llash mumkinmi (summani calcOrderTotals hisoblaydi) */
export function checkPromo(promo: Promo | null | undefined, ctx: PromoContext): PromoCheck {
  if (!promo) return fail('not_found', '❌ Bunday promo-kod yoki kupon topilmadi');
  if (promo.active === false) return fail('inactive', "⛔ Bu kod o'chirilgan", promo);
  const now = num(ctx.now);
  const startsAt = num(promo.startsAt);
  const endsAt = num(promo.endsAt);
  if (startsAt > 0 && now < startsAt) return fail('not_started', `⏳ Kod ${dateText(startsAt)} dan amal qiladi`, promo);
  if (endsAt > 0 && now > endsAt) return fail('expired', `⌛ Kod muddati tugagan (${dateText(endsAt)})`, promo);
  const days = Array.isArray(promo.days) ? promo.days.filter(d => Number.isInteger(d) && d >= 0 && d <= 6) : [];
  if (days.length > 0 && days.length < 7 && !days.includes(new Date(now).getDay())) {
    const names = [1, 2, 3, 4, 5, 6, 0].filter(d => days.includes(d)).map(d => DAY_LABELS[d]).join(', ');
    return fail('wrong_day', `📅 Kod faqat shu kunlarda: ${names}`, promo);
  }
  if (!inTimeWindow(promo, now)) {
    return fail('wrong_time', `🕒 Kod faqat ${promo.timeFrom}-${promo.timeTo} oralig'ida`, promo);
  }
  const types = Array.isArray(promo.orderTypes) ? promo.orderTypes : [];
  if (types.length > 0 && !types.includes(ctx.orderType)) {
    const names = ORDER_TYPES.filter(t => types.includes(t.id)).map(t => t.label.toLowerCase()).join(', ');
    return fail('order_type', `🚫 Kod faqat: ${names}`, promo);
  }
  const min = money(promo.minSubTotal);
  if (min > 0 && money(ctx.goodsTotal) < min) {
    return fail('min_sum', `🧾 Kod ${fmt(min)} so'mdan ortiq buyurtmaga (hozir ${fmt(money(ctx.goodsTotal))} so'm)`, promo);
  }
  const used = promoUsage(promo, ctx.orders, ctx.orderId);
  const limit = usageLimitOf(promo);
  if (limit > 0 && used >= limit) {
    return fail('used_up', promo.kind === 'coupon' ? '🎟 Kupon allaqachon ishlatilgan' : `🔚 Kod ${limit} marta ishlatib bo'lingan`, promo);
  }
  return { ok: true, promo, rule: promoRule(promo), used };
}

/** Kassada kiritilgan kod: topish + tekshirish */
export function applyPromoCode(promos: unknown, code: unknown, ctx: PromoContext): PromoCheck {
  if (!codeKey(code)) return fail('empty', 'Promo-kod yoki kupon raqamini kiriting');
  return checkPromo(findPromo(promos, code), ctx);
}

/** Chekka yoziladigan yozuv */
export const orderPromoRecord = (promo: Promo, amount: number): OrderPromo => ({
  id: promo.id,
  code: promo.code,
  kind: promo.kind === 'coupon' ? 'coupon' : 'promo',
  title: String(promo.title || ''),
  type: promo.type === 'sum' ? 'sum' : 'percent',
  value: num(promo.value),
  amount: money(amount)
});

/** Qisqa ta'rif: "10% (eng ko'pi 30 000 so'm)" yoki "20 000 so'm" */
export function promoSummary(promo: Pick<Promo, 'type' | 'value' | 'maxDiscount'>): string {
  if (promo.type === 'sum') return `${fmt(money(promo.value))} so'm`;
  const cap = money(promo.maxDiscount);
  return `${num(promo.value)}%${cap > 0 ? ` (eng ko'pi ${fmt(cap)} so'm)` : ''}`;
}

export type PromoState = 'active' | 'off' | 'scheduled' | 'expired' | 'used_up';

/** Admin ro'yxati uchun holat */
export function promoState(promo: Promo, orders: unknown, now: number): PromoState {
  if (promo.active === false) return 'off';
  const limit = usageLimitOf(promo);
  if (limit > 0 && promoUsage(promo, orders) >= limit) return 'used_up';
  if (num(promo.endsAt) > 0 && now > num(promo.endsAt)) return 'expired';
  if (num(promo.startsAt) > 0 && now < num(promo.startsAt)) return 'scheduled';
  return 'active';
}

// ==========================================
// ADMIN FORMASI
// ==========================================

export interface PromoForm {
  kind: PromoKind;
  code: string;
  title: string;
  type: PromoType;
  value: string | number;
  maxDiscount: string | number;
  minSubTotal: string | number;
  /** "YYYY-MM-DD" */
  startDate: string;
  endDate: string;
  days: number[];
  timeFrom: string;
  timeTo: string;
  orderTypes: OrderTypeId[];
  maxUses: string | number;
  /** kupon: nechta yaratiladi */
  count: string | number;
  active: boolean;
}

export const emptyPromoForm = (kind: PromoKind = 'promo'): PromoForm => ({
  kind,
  code: '',
  title: '',
  type: 'percent',
  value: '',
  maxDiscount: '',
  minSubTotal: '',
  startDate: '',
  endDate: '',
  days: [],
  timeFrom: '',
  timeTo: '',
  orderTypes: [],
  maxUses: '',
  count: kind === 'coupon' ? 10 : 1,
  active: true
});

const dayStartMs = (ymd: string): number | null => {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d.getTime();
};

const ymdOf = (ms: unknown): string => {
  const n = num(ms);
  if (n <= 0) return '';
  const d = new Date(n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Mavjud yozuvdan forma (tahrirlash) */
export const promoToForm = (p: Promo): PromoForm => ({
  kind: p.kind === 'coupon' ? 'coupon' : 'promo',
  code: p.code,
  title: String(p.title || ''),
  type: p.type === 'sum' ? 'sum' : 'percent',
  value: num(p.value) || '',
  maxDiscount: money(p.maxDiscount) || '',
  minSubTotal: money(p.minSubTotal) || '',
  startDate: ymdOf(p.startsAt),
  endDate: ymdOf(p.endsAt),
  days: Array.isArray(p.days) ? [...p.days] : [],
  timeFrom: String(p.timeFrom || ''),
  timeTo: String(p.timeTo || ''),
  orderTypes: Array.isArray(p.orderTypes) ? [...p.orderTypes] : [],
  maxUses: money(p.maxUses) || '',
  count: 1,
  active: p.active !== false
});

export type PromoFormResult =
  | { ok: true; fields: Omit<Promo, 'id' | 'code' | 'kind'> & { code: string; kind: PromoKind }; count: number }
  | { ok: false; error: string };

/**
 * Formani tekshirish. promos - mavjud kodlar (takrorlanmasin), editingId - tahrirlanayotgan yozuv.
 * Kuponda kod bo'sh bo'lishi mumkin (avtomatik yaratiladi).
 */
export function validatePromoForm(form: PromoForm, promos: unknown, editingId: string | null = null): PromoFormResult {
  const kind: PromoKind = form.kind === 'coupon' ? 'coupon' : 'promo';
  const code = normalizeCode(form.code);
  const count = kind === 'coupon' && !editingId ? Math.floor(num(form.count)) : 1;
  if (kind === 'coupon' && !editingId && (count < 1 || count > 200)) {
    return { ok: false, error: 'Kuponlar soni 1 dan 200 gacha bo\'lishi kerak' };
  }
  const needCode = kind === 'promo' || Boolean(editingId) || (count === 1 && code !== '');
  if (needCode && !isValidCode(code)) {
    return { ok: false, error: "Kod 3-20 belgi: lotin harfi, raqam, '-' yoki '_' (masalan NAVRUZ20)" };
  }
  if (kind === 'coupon' && count > 1 && code !== '') {
    return { ok: false, error: "Bir nechta kupon yaratilsa kod avtomatik beriladi (kod maydonini bo'sh qoldiring)" };
  }
  if (code && promoList(promos).some(p => p.id !== editingId && codeKey(p.code) === codeKey(code))) {
    return { ok: false, error: `"${code}" kodi allaqachon bor` };
  }
  const type: PromoType = form.type === 'sum' ? 'sum' : 'percent';
  const value = num(form.value);
  if (type === 'percent' && (value < 1 || value > 100 || !Number.isInteger(value))) {
    return { ok: false, error: 'Foiz 1 dan 100 gacha butun son bo\'lishi kerak' };
  }
  if (type === 'sum' && (value < 100 || !Number.isInteger(value))) {
    return { ok: false, error: "Chegirma summasini so'mda kiriting (kamida 100)" };
  }
  const maxDiscount = type === 'percent' ? money(form.maxDiscount) : 0;
  const minSubTotal = money(form.minSubTotal);
  const startsAt = form.startDate ? dayStartMs(form.startDate) : null;
  const endDay = form.endDate ? dayStartMs(form.endDate) : null;
  if ((form.startDate && startsAt === null) || (form.endDate && endDay === null)) {
    return { ok: false, error: "Sana noto'g'ri" };
  }
  const endsAt = endDay === null ? null : endDay + 24 * 3600000 - 1;
  if (startsAt !== null && endsAt !== null && endsAt < startsAt) {
    return { ok: false, error: 'Tugash sanasi boshlanishidan oldin bo\'lmasin' };
  }
  const timeFrom = String(form.timeFrom || '').trim();
  const timeTo = String(form.timeTo || '').trim();
  if ((timeFrom || timeTo) && (toMinutes(timeFrom) === null || toMinutes(timeTo) === null)) {
    return { ok: false, error: "Soat oralig'ini to'liq kiriting (masalan 12:00 - 15:00)" };
  }
  const days = Array.from(new Set((Array.isArray(form.days) ? form.days : [])
    .map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6))).sort();
  const orderTypes = ORDER_TYPES.map(t => t.id).filter(id => (Array.isArray(form.orderTypes) ? form.orderTypes : []).includes(id));
  const maxUses = kind === 'coupon' ? 1 : money(form.maxUses);
  return {
    ok: true,
    count,
    fields: {
      kind,
      code,
      title: String(form.title || '').trim().slice(0, 60),
      type,
      value,
      maxDiscount,
      minSubTotal,
      startsAt,
      endsAt,
      days: days.length === 7 ? [] : days,
      timeFrom: timeFrom && timeTo && timeFrom !== timeTo ? timeFrom : '',
      timeTo: timeFrom && timeTo && timeFrom !== timeTo ? timeTo : '',
      orderTypes: orderTypes.length === ORDER_TYPES.length ? [] : orderTypes,
      maxUses: maxUses || null,
      active: form.active !== false
    }
  };
}

/**
 * Cheklar tarixini tozalashdan oldin: o'chadigan cheklardagi ishlatishlar promo-kod yozuviga o'tadi
 * (aks holda ishlatilgan kupon yana ishlab qolardi). O'zgargan yozuvlargina qaytariladi.
 */
export function archiveUsesBeforeClear(promos: unknown, removedOrders: unknown, now: number, by: string): Promo[] {
  const changed: Promo[] = [];
  promoList(promos).forEach(p => {
    const n = promoOrders(p, removedOrders).length;
    if (n > 0) changed.push({ ...p, archivedUses: money(p.archivedUses) + n, updatedAt: now, updatedBy: by });
  });
  return changed;
}
