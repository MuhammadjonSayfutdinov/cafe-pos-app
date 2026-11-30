// Mijoz ilovasi (6-bosqich, 3-qadam, 2-qism) - ekranlardan mustaqil mantiq: savatcha, olib ketish vaqti,
// bron sanasi va soati, masofa va xarita havolalari, buyurtma holati, tarix. Server: supabase/app.sql.
// Tekshiruv: npm run test:app

import { calcOrderTotals } from '../utils/orderTotals';
import { cafeMs, cafeParts, hhmmToMin, isOpenAtMinutes, minToHHMM, addDays, dayLabel } from '../utils/cafeTime';
import type { CafeHours } from '../utils/cafeTime';

type Dict = Record<string, unknown>;
const isObj = (x: unknown): x is Dict => x !== null && typeof x === 'object' && !Array.isArray(x);
const num = (x: unknown): number => {
  const n = Number(x);
  return Number.isFinite(n) ? n : 0;
};
const str = (x: unknown): string => (x === undefined || x === null ? '' : String(x));

export const APP_CART_KEY = 'app_cart';
/** Server qabul qiladigan eng ko'p porsiya (qr.sql / app.sql bilan bir xil) */
export const MAX_LINE_QTY = 20;
export const MAX_CART_LINES = 30;

// ---------------------------------------------------------------------------
// Menyu va savatcha
// ---------------------------------------------------------------------------

export interface MenuVariant {
  name: string;
  price: number;
}

/** Taom porsiyalari (variantsiz taom - bitta "Standart") */
export function variantsOf(item: unknown): MenuVariant[] {
  const it = isObj(item) ? item : {};
  if (Array.isArray(it.variants) && it.variants.length > 0) {
    return it.variants.map(v => ({ name: str(isObj(v) ? v.name : '') || 'Standart', price: num(isObj(v) ? v.price : 0) }));
  }
  return [{ name: 'Standart', price: num(it.price) }];
}

const hasVariants = (item: unknown): boolean => isObj(item) && Array.isArray(item.variants) && item.variants.length > 0;

export interface AppCartLine {
  key: string;
  menuId: string;
  name: string;
  baseName: string;
  /** serverga ketadigan porsiya nomi ('' - porsiyasiz taom) */
  variantName: string;
  price: number;
  quantity: number;
  note: string;
}

const lineKey = (menuId: string, variant: string, note: string): string =>
  `${menuId}|${variant}|${note.trim().toLowerCase()}`;

/** Savatga qo'shish: bir xil taom, porsiya va izoh bitta qatorga qo'shiladi (20 porsiyagacha) */
export function addToCart(cart: readonly AppCartLine[], item: unknown, variantIdx = 0, qty = 1, note = ''): AppCartLine[] {
  if (!isObj(item) || item.id === undefined || item.id === null) return [...cart];
  const variants = variantsOf(item);
  const v = variants[Math.max(0, Math.min(variants.length - 1, Math.floor(num(variantIdx))))] || variants[0];
  const menuId = str(item.id);
  const variantName = hasVariants(item) ? v.name : '';
  const cleanNote = str(note).trim().slice(0, 200);
  const key = lineKey(menuId, variantName, cleanNote);
  const add = Math.max(1, Math.floor(num(qty)) || 1);
  const existing = cart.find(l => l.key === key);
  if (existing) {
    return cart.map(l => (l.key === key ? { ...l, quantity: Math.min(MAX_LINE_QTY, l.quantity + add) } : l));
  }
  if (cart.length >= MAX_CART_LINES) return [...cart];
  const baseName = str(item.name) || 'Taom';
  return [...cart, {
    key,
    menuId,
    name: variants.length > 1 ? `${baseName} (${v.name})` : baseName,
    baseName,
    variantName,
    price: v.price,
    quantity: Math.min(MAX_LINE_QTY, add),
    note: cleanNote
  }];
}

/** Porsiya sonini o'zgartirish (0 - o'chadi) */
export function setLineQty(cart: readonly AppCartLine[], key: string, qty: number): AppCartLine[] {
  const q = Math.min(MAX_LINE_QTY, Math.floor(num(qty)));
  return q <= 0 ? cart.filter(l => l.key !== key) : cart.map(l => (l.key === key ? { ...l, quantity: q } : l));
}

export const cartCount = (cart: readonly AppCartLine[]): number => cart.reduce((s, l) => s + Math.max(0, num(l.quantity)), 0);

/** Savat summasi - yagona hisob calcOrderTotals (olib ketish: xizmat haqi yo'q) */
export const cartSubtotal = (cart: readonly AppCartLine[]): number =>
  calcOrderTotals({ items: cart.map(l => ({ price: l.price, quantity: l.quantity })), table: 'Olib ketish' }).total;

/** Taom savatda necha porsiya (menyu kartasidagi belgi uchun) */
export const qtyInCart = (cart: readonly AppCartLine[], menuId: unknown): number =>
  cart.filter(l => l.menuId === str(menuId)).reduce((s, l) => s + l.quantity, 0);

/** localStorage dagi savat: buzilgan qatorlar tashlanadi */
export function parseCart(raw: unknown): AppCartLine[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(isObj)
    .map(l => ({
      key: str(l.key),
      menuId: str(l.menuId),
      name: str(l.name) || 'Taom',
      baseName: str(l.baseName) || str(l.name) || 'Taom',
      variantName: str(l.variantName),
      price: Math.max(0, num(l.price)),
      quantity: Math.min(MAX_LINE_QTY, Math.max(1, Math.floor(num(l.quantity)) || 1)),
      note: str(l.note).slice(0, 200)
    }))
    .filter(l => l.key && l.menuId)
    .slice(0, MAX_CART_LINES);
}

/**
 * Savatni hozirgi menyuga moslash: narx va nom yangilanadi, sotuvdan olingan (yoki porsiyasi o'zgargan) taom
 * savatdan chiqadi. removed - chiqarilgan taom nomlari (mijozga xabar uchun)
 */
export function reconcileCart(cart: readonly AppCartLine[], menu: unknown): { cart: AppCartLine[]; removed: string[]; changed: boolean } {
  const byId = new Map((Array.isArray(menu) ? menu : []).filter(isObj).filter(m => m.is_available !== false).map(m => [str(m.id), m]));
  const removed: string[] = [];
  let changed = false;
  const next: AppCartLine[] = [];
  cart.forEach(l => {
    const m = byId.get(l.menuId);
    if (!m) {
      removed.push(l.name);
      changed = true;
      return;
    }
    const variants = variantsOf(m);
    const v = hasVariants(m) ? variants.find(x => x.name === l.variantName) : variants[0];
    if (!v) {
      removed.push(l.name);
      changed = true;
      return;
    }
    const baseName = str(m.name) || l.baseName;
    const name = variants.length > 1 ? `${baseName} (${v.name})` : baseName;
    if (v.price !== l.price || name !== l.name) changed = true;
    next.push({ ...l, price: v.price, name, baseName });
  });
  return { cart: changed ? next : [...cart], removed, changed };
}

/** Serverga (app_submit_order): faqat id, porsiya, soni va izoh - narx serverda */
export const cartToRequestItems = (cart: readonly AppCartLine[]): Dict[] =>
  cart.map(l => ({ menu_id: l.menuId, variant_name: l.variantName, quantity: l.quantity, note: l.note }));

/** Ommabop taomlar: server bergan id lar tartibida, sotuvdagilari; kam bo'lsa menyuning boshidan */
export function popularItems(menu: unknown, ids: unknown, limit = 8): Dict[] {
  const list = (Array.isArray(menu) ? menu : []).filter(isObj).filter(m => m.is_available !== false);
  const byId = new Map(list.map(m => [str(m.id), m]));
  const picked: Dict[] = [];
  (Array.isArray(ids) ? ids : []).forEach(id => {
    const m = byId.get(str(id));
    if (m && !picked.includes(m)) picked.push(m);
  });
  list.forEach(m => {
    if (picked.length < limit && !picked.includes(m)) picked.push(m);
  });
  return picked.slice(0, limit);
}

/** Qidiruv va toifa bo'yicha menyu */
export function filterMenu(menu: unknown, { category = '', query = '' }: { category?: string; query?: string } = {}): Dict[] {
  const q = query.trim().toLowerCase();
  return (Array.isArray(menu) ? menu : []).filter(isObj).filter(m => {
    if (m.is_available === false) return false;
    if (q) return str(m.name).toLowerCase().includes(q) || str(m.description).toLowerCase().includes(q);
    return !category || str(m.category) === category;
  });
}

/** Toifalar: admin tartibi (pos_categories), bo'lmasa menyudan; faqat taomi borlari */
export function menuCategories(categories: unknown, menu: unknown): string[] {
  const items = (Array.isArray(menu) ? menu : []).filter(isObj);
  const used = new Set(items.map(m => str(m.category)).filter(Boolean));
  const fromAdmin = (Array.isArray(categories) ? categories : [])
    .map(c => (isObj(c) ? str(c.name) : str(c)))
    .filter(c => c && used.has(c));
  const rest = [...used].filter(c => !fromAdmin.includes(c));
  return [...new Set([...fromAdmin, ...rest])];
}

// ---------------------------------------------------------------------------
// Olib ketish vaqti va bron (kafe vaqti, src/utils/cafeTime.ts)
// ---------------------------------------------------------------------------

/**
 * Olib ketish vaqtlari: tayyorlanish vaqtidan keyin 15 daqiqalik qadam bilan, 12 soatgacha, ish vaqti ichida.
 * Natija 'HH:MM' ro'yxati (serverga shunday boradi)
 */
export function pickupSlots(nowMs: number, prepMinutes: number, hours: CafeHours | null, step = 15, max = 24): string[] {
  const now = cafeParts(nowMs).minutes;
  const first = Math.ceil((now + Math.max(5, num(prepMinutes) || 20) + 5) / step) * step;
  const out: string[] = [];
  for (let m = first; m <= now + 12 * 60 && out.length < max; m += step) {
    if (isOpenAtMinutes(((m % 1440) + 1440) % 1440, hours)) out.push(minToHHMM(m));
  }
  return out;
}

export interface BookingDay {
  date: string;
  label: string;
}

/** Bron uchun kunlar: bugundan boshlab daysAhead kun */
export function bookingDays(nowMs: number, daysAhead: number): BookingDay[] {
  const today = cafeParts(nowMs).date;
  const n = Math.min(60, Math.max(1, Math.floor(num(daysAhead)) || 14));
  return Array.from({ length: n }, (_, i) => {
    const date = addDays(today, i);
    return { date, label: dayLabel(date, nowMs) };
  });
}

/**
 * Bron soatlari (30 daqiqa qadam): ish vaqti ichida (yozilmagan bo'lsa 08:00-23:30), kamida 30 daqiqa keyin
 * (server ham shuni tekshiradi)
 */
export function bookingTimes(date: string, nowMs: number, hours: CafeHours | null, step = 30): string[] {
  const out: string[] = [];
  const from = hhmmToMin(hours?.hoursFrom);
  const to = hhmmToMin(hours?.hoursTo);
  const hasRange = from >= 0 && to >= 0 && from !== to;
  for (let m = 0; m < 1440; m += step) {
    const hhmm = minToHHMM(m);
    if (hasRange ? !isOpenAtMinutes(m, hours) : m < 8 * 60) continue;
    const at = cafeMs(date, hhmm);
    if (!Number.isFinite(at) || at < nowMs + 30 * 60000) continue;
    out.push(hhmm);
  }
  return out;
}

/** Bron formasi: xato matni yoki '' (server ham tekshiradi) */
export function validateBooking(
  form: { date?: string; time?: string; guests?: unknown },
  nowMs: number,
  settings: { bookingDays?: unknown; maxGuests?: unknown } = {},
  hours: CafeHours | null = null
): string {
  const at = cafeMs(form.date, form.time);
  if (!Number.isFinite(at)) return 'Sana va vaqtni tanlang';
  if (at < nowMs + 30 * 60000) return 'Bron kamida 30 daqiqa oldin qilinadi';
  const days = Math.min(60, Math.max(1, num(settings.bookingDays) || 14));
  if (at > nowMs + days * 86400000) return `Bron ko'pi bilan ${days} kun oldin qilinadi`;
  if (!isOpenAtMinutes(hhmmToMin(form.time), hours)) return 'Bu vaqtda kafe yopiq';
  const maxGuests = Math.max(1, num(settings.maxGuests) || 20);
  const g = Math.floor(num(form.guests));
  if (g < 1 || g > maxGuests) return `Mehmonlar soni 1 dan ${maxGuests} gacha`;
  return '';
}

// ---------------------------------------------------------------------------
// Joylashuv
// ---------------------------------------------------------------------------

export interface LatLng {
  lat: number;
  lng: number;
}

export const isLatLng = (p: unknown): p is LatLng =>
  isObj(p) && typeof p.lat === 'number' && typeof p.lng === 'number' &&
  Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;

/** Ikki nuqta orasidagi masofa, metr (haversine; server bilan bir xil) */
export function distanceMeters(a: LatLng, b: LatLng): number {
  const rad = (x: number) => (x * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** 350 -> "350 m", 2430 -> "2,4 km" */
export function formatDistance(m: number): string {
  if (!Number.isFinite(m) || m < 0) return '';
  if (m < 1000) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
  return `${(m / 1000).toFixed(m < 10000 ? 1 : 0).replace('.', ',')} km`;
}

/** Yo'l vaqti (taxminiy): 1,5 km gacha piyoda (80 m/daq), undan uzoq - mashinada (shaharda ~25 km/soat) */
export function travelHint(m: number): string {
  if (!Number.isFinite(m) || m < 0) return '';
  if (m <= 1500) return `🚶 piyoda ~${Math.max(1, Math.round(m / 80))} daqiqa`;
  return `🚗 mashinada ~${Math.max(3, Math.round(m / 420))} daqiqa`;
}

/** Xarita havolalari (faqat raqamlardan tuziladi: begona manzilga yo'naltirilmaydi) */
export function mapLinks(p: unknown): { google: string; yandex: string; route: string } | null {
  if (!isLatLng(p)) return null;
  const lat = p.lat.toFixed(6);
  const lng = p.lng.toFixed(6);
  return {
    google: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
    yandex: `https://yandex.uz/maps/?pt=${lng},${lat}&z=17&l=map`,
    route: `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`
  };
}

/** Kafe telefoni -> tel: havola ('' - noto'g'ri) */
export function telHref(phone: unknown): string {
  const raw = str(phone).trim();
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 5 || digits.length > 15) return '';
  return `tel:${raw.startsWith('+') ? '+' : ''}${digits}`;
}

// ---------------------------------------------------------------------------
// Buyurtma holati va tarix
// ---------------------------------------------------------------------------

export type OrderStage = 'pending' | 'rejected' | 'cooking' | 'ready' | 'served' | 'done' | 'cancelled';

export const STAGE_INFO: Readonly<Record<OrderStage, { text: string; tone: 'gray' | 'amber' | 'green' | 'sky' | 'red'; step: number }>> =
  Object.freeze({
    pending: { text: '⏳ Kafe tasdiqlashini kutmoqda', tone: 'gray', step: 0 },
    cooking: { text: '🍳 Tayyorlanmoqda', tone: 'amber', step: 1 },
    ready: { text: '🥡 Tayyor! Olib ketishingiz mumkin', tone: 'green', step: 2 },
    served: { text: '✅ Berildi', tone: 'sky', step: 3 },
    done: { text: '✅ Yakunlandi', tone: 'sky', step: 3 },
    rejected: { text: '❌ Kafe rad etdi', tone: 'red', step: -1 },
    cancelled: { text: '🚫 Bekor qilindi', tone: 'red', step: -1 }
  });

export const STAGE_STEPS: readonly string[] = Object.freeze(['Yuborildi', 'Tayyorlanmoqda', 'Tayyor', 'Olib ketildi']);

/**
 * So'rov (pos_qr_requests) holatidan mijozga ko'rinadigan bosqich. status - 'pending' | 'accepted' | 'rejected',
 * orderStatus - chek statusi ('Yangi', 'Tayyor', ...), closed - chek to'langan/yopilgan
 */
export function requestStage(req: unknown): OrderStage {
  const r = isObj(req) ? req : {};
  const status = str(r.status);
  if (status === 'rejected') return 'rejected';
  if (status !== 'accepted') return 'pending';
  const orderStatus = str(r.orderStatus);
  if (orderStatus === 'Bekor qilindi') return 'cancelled';
  if (r.closed === true) return 'done';
  if (orderStatus === 'Tayyor') return 'ready';
  if (orderStatus === 'Yetkazildi') return 'served';
  return 'cooking';
}

/** Hali kuzatiladigan (holati o'zgarishi mumkin) */
export const isLiveStage = (stage: OrderStage): boolean => stage === 'pending' || stage === 'cooking' || stage === 'ready' || stage === 'served';

export interface HistoryEntry {
  id: string;
  kind: 'app' | 'qr' | 'visit';
  at: number;
  title: string;
  items: { name: string; quantity: number; price: number }[];
  total: number;
  stage: OrderStage;
  bonus: number;
  pickupTime: string;
  live: boolean;
}

const itemsOf = (x: unknown) =>
  (Array.isArray(x) ? x : []).filter(isObj).map(it => ({ name: str(it.name) || 'Taom', quantity: Math.max(0, num(it.quantity ?? it.qty ?? 1)), price: num(it.price) }));

/**
 * app_history javobi (+ jonli holat) -> bitta ro'yxat (yangisi tepada). Ilova/QR so'rovi bilan bog'langan chek
 * ikki marta chiqmaydi: bonus so'rov qatoriga qo'shiladi. live - qr_request_status natijasi (id -> holat)
 */
export function mergeHistory(history: unknown, live: Record<string, unknown> = {}): HistoryEntry[] {
  const h = isObj(history) ? history : {};
  const orders = (Array.isArray(h.orders) ? h.orders : []).filter(isObj);
  const orderById = new Map(orders.map(o => [str(o.id), o]));
  const used = new Set<string>();
  const out: HistoryEntry[] = [];

  (Array.isArray(h.requests) ? h.requests : []).filter(isObj).forEach(r => {
    const id = str(r.id);
    if (!id) return;
    const order = isObj(r.order) ? r.order : null;
    const liveRow = isObj(live[id]) ? (live[id] as Dict) : null;
    const stage = requestStage({
      status: liveRow?.status ?? r.status,
      orderStatus: liveRow ? liveRow.orderStatus : order?.status,
      closed: liveRow ? liveRow.closed : order?.closed
    });
    const paid = order ? orderById.get(str(order.id)) : undefined;
    if (paid) used.add(str(paid.id));
    const isApp = str(r.source) === 'app';
    const pickup = isObj(r.pickup) ? r.pickup : {};
    const items = itemsOf(r.items);
    out.push({
      id,
      kind: isApp ? 'app' : 'qr',
      at: num(r.createdAt),
      title: isApp
        ? `🛍️ Olib ketish${order && num(order.takeawayNo) > 0 ? ` #${num(order.takeawayNo)}` : ''}`
        : `🪑 ${str(r.table) || 'Stol'} (QR-menyu)`,
      items,
      total: isApp && order && num(order.total) > 0 ? num(order.total) : num(r.subTotal) || items.reduce((s, i) => s + i.price * i.quantity, 0),
      stage,
      bonus: num(paid?.earnedBonus ?? (isApp ? order?.earnedBonus : 0)),
      pickupTime: isApp ? (pickup.asap === true ? '' : str(pickup.time)) : '',
      live: isLiveStage(stage)
    });
  });

  orders.forEach(o => {
    const id = str(o.id);
    if (!id || used.has(id)) return;
    const table = str(o.table);
    out.push({
      id: `o:${id}`,
      kind: 'visit',
      at: num(o.closedAt) || num(o.createdAt),
      title: table === 'Olib ketish' ? `🛍️ Olib ketish${num(o.takeawayNo) > 0 ? ` #${num(o.takeawayNo)}` : ''}` : `🍽️ ${table || 'Kafe'}`,
      items: itemsOf(o.items),
      total: num(o.total),
      stage: 'done',
      bonus: num(o.earnedBonus),
      pickupTime: '',
      live: false
    });
  });

  return out.sort((a, b) => b.at - a.at);
}

/** Jonli holatini so'rash kerak bo'lgan so'rov id lari (qr_request_status: 20 tagacha) */
export const liveRequestIds = (entries: readonly HistoryEntry[]): string[] =>
  entries.filter(e => e.live && e.kind !== 'visit').map(e => e.id).slice(0, 20);
