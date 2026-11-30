// Qoralamalar (6-bosqich, 1-qadam): oshxonaga hali yuborilmagan savatcha.
//
// Ofitsiant stoldan (olib ketish, yetkazish chekidan) yuborilmagan taom bilan chiqsa yoki "💾 Qoralama"
// bossa, savatcha shu yerga saqlanadi va "💾 Qoralamalar" ro'yxatidan davom ettiriladi. Shu stolni
// (chekni) qayta ochsa - o'zi tiklanadi. Faqat shu qurilmada (pos_cart_drafts, bulutga chiqmaydi):
// yuborilmagan savatcha shu planshetdagi ofitsiantning ishi, boshqa qurilmaga kerak emas.
// Faqat yuborilmagan porsiyalar saqlanadi (sentQty: 0): chekdagi taom boshqa qurilmada o'zgarsa ham
// qoralama uni bosib ketmaydi (tiklashda rebaseCart chekning eng so'nggi holatiga qo'shadi).

import { calcOrderTotals, getItemQty, type OrderItemLike } from './orderTotals';
import { orderLines, rebaseCart, stripHeavyFields } from './kitchenFlow';
import { newId } from './ids';
import { isOrderTypeId, type OrderTypeId } from './orderType';

export const DRAFTS_KEY = 'pos_cart_drafts';
/** Shundan eski qoralama o'chadi */
export const DRAFT_TTL_MS = 3 * 24 * 3600000;
export const MAX_DRAFTS = 30;

type Dict = Record<string, unknown>;
const isObj = (x: unknown): x is Dict => x !== null && typeof x === 'object' && !Array.isArray(x);
const num = (x: unknown): number => {
  const n = Number(x);
  return Number.isFinite(n) ? n : 0;
};
const str = (x: unknown): string => (x === undefined || x === null ? '' : String(x));

export interface DraftDelivery {
  customerName?: string;
  phone?: string;
  address?: string;
  landmark?: string;
  note?: string;
  fee?: number;
}

export interface CartDraft {
  id: string;
  orderType: OrderTypeId;
  /** stol nomi ("5-Stol", "Olib ketish", saqlangandagi "Yetkazish #N") */
  table: string;
  /** dozakaz bo'lsa: ochiq chek id si */
  orderId: string | null;
  /** chek nomi (saqlangan paytdagi, ro'yxatda ko'rsatish uchun) */
  label: string;
  delivery: DraftDelivery | null;
  /** faqat yuborilmagan porsiyalar */
  items: Dict[];
  waiter: string;
  createdAt: number;
  updatedAt: number;
}

export interface DraftInput {
  orderType: OrderTypeId;
  table: string;
  orderId?: unknown;
  label?: string;
  delivery?: DraftDelivery | null;
  cart: unknown;
  waiter?: string;
}

const KITCHEN_FIELDS = ['kitchenDoneQty', 'servedQty', 'kitchenSentAt', 'kitchenReadyAt', 'mergeKey', 'qty'];

/** Savatchadagi yuborilmagan porsiyalar (qator kaliti saqlanadi: dozakaz o'sha qatorga tushadi) */
export function unsentItems(cart: unknown): Dict[] {
  const out: Dict[] = [];
  (Array.isArray(cart) ? cart : []).forEach(c => {
    if (!isObj(c)) return;
    const unsent = Math.max(0, getItemQty(c as OrderItemLike) - Math.max(0, num(c.sentQty)));
    if (unsent <= 0) return;
    const line: Dict = { ...stripHeavyFields(c), quantity: unsent, sentQty: 0 };
    KITCHEN_FIELDS.forEach(k => {
      delete line[k];
    });
    out.push(line);
  });
  return out;
}

/** Qoralama qaysi chekka tegishli: ochiq chek, zaldagi stol yoki alohida (yangi olib ketish/yetkazish) */
export function draftKey(d: Pick<CartDraft, 'id' | 'orderType' | 'table' | 'orderId'>): string {
  if (d.orderId) return `o:${d.orderId}`;
  if (d.orderType === 'dine_in') return `t:${d.table}`;
  return `d:${d.id}`;
}

export const draftList = (drafts: unknown): CartDraft[] =>
  (Array.isArray(drafts) ? drafts : []).filter((d): d is CartDraft =>
    isObj(d) && typeof d.id === 'string' && Array.isArray(d.items) && isOrderTypeId(d.orderType));

/** Eskilarini tashlash (3 kundan eski, 30 tadan ortig'i) */
export function pruneDrafts(drafts: unknown, now: number): CartDraft[] {
  return draftList(drafts)
    .filter(d => now - num(d.updatedAt) <= DRAFT_TTL_MS && d.items.length > 0)
    .sort((a, b) => num(b.updatedAt) - num(a.updatedAt))
    .slice(0, MAX_DRAFTS);
}

/**
 * Savatchani qoralamaga yozish. Shu chek (stol) uchun avvalgi qoralama yangilanadi.
 * draftId - ro'yxatdan ochilgan qoralama (yangi olib ketish/yetkazish uchun ham o'sha yozuv yangilanadi).
 * Yuborilmagan porsiya qolmasa - qoralama o'chadi.
 */
export function saveDraft(drafts: unknown, input: DraftInput, now: number, draftId: string | null = null): { drafts: CartDraft[]; draft: CartDraft | null } {
  const list = pruneDrafts(drafts, now);
  const orderId = str(input.orderId) || null;
  const probe = { id: draftId || '', orderType: input.orderType, table: str(input.table), orderId };
  const key = draftKey(probe);
  const prev = list.find(d => (draftId && d.id === draftId) || draftKey(d) === key) || null;
  const rest = list.filter(d => d !== prev);
  const items = unsentItems(input.cart);
  if (items.length === 0) return { drafts: rest, draft: null };
  const draft: CartDraft = {
    id: prev?.id || draftId || newId('draft_'),
    orderType: input.orderType,
    table: str(input.table),
    orderId,
    label: str(input.label) || str(input.table),
    delivery: input.delivery ? { ...input.delivery } : null,
    items,
    waiter: str(input.waiter) || prev?.waiter || '',
    createdAt: prev?.createdAt || now,
    updatedAt: now
  };
  return { drafts: [draft, ...rest].slice(0, MAX_DRAFTS), draft };
}

export const removeDraft = (drafts: unknown, id: unknown): CartDraft[] =>
  draftList(drafts).filter(d => d.id !== str(id));

/** Shu chek (stol) uchun qoralama: ochiq chek id si yoki zaldagi bo'sh stol bo'yicha */
export function findDraftFor(drafts: unknown, target: { orderType: OrderTypeId; table: string; orderId?: unknown }): CartDraft | null {
  const orderId = str(target.orderId) || null;
  if (!orderId && target.orderType !== 'dine_in') return null;
  const key = draftKey({ id: '', orderType: target.orderType, table: target.table, orderId });
  return draftList(drafts).find(d => draftKey(d) === key) || null;
}

/**
 * Qoralamadan savatcha: chekning eng so'nggi holati + yuborilmagan porsiyalar.
 * Chekda yo'q qator yangi kalit oladi (yopilgan chekning qator kaliti yangi chekka o'tmasin:
 * oshxona belgilari va KOT kaliti bo'yicha ishlaydi).
 */
export function restoreDraftCart(draft: Pick<CartDraft, 'items'>, order: unknown): Dict[] {
  const inOrder = new Set(orderLines(order).map(l => l.lineId));
  const items = (Array.isArray(draft.items) ? draft.items : []).filter(isObj).map(it =>
    inOrder.has(str(it.cartItemId)) ? it : { ...it, cartItemId: newId('ci_') });
  return rebaseCart(items, order);
}

/** Ro'yxat uchun: porsiya soni va summa (calcOrderTotals) */
export function draftStats(draft: Pick<CartDraft, 'items' | 'table'>): { portions: number; kinds: number; subTotal: number } {
  const items = Array.isArray(draft.items) ? draft.items : [];
  return {
    portions: items.reduce((s, it) => s + getItemQty(it as OrderItemLike), 0),
    kinds: items.length,
    subTotal: calcOrderTotals({ items: items as OrderItemLike[], table: draft.table }).subTotal
  };
}
