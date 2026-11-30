// Buyurtma turi bitta joyda (6-bosqich, 1-qadam): zalda / olib ketish / yetkazish.
//
// Haqiqat manbai - stol nomi (eski yozuvlar ham shunday ishlaydi, chekni boshqa stolga ko'chirsa ham to'g'ri):
//   "Olib ketish" -> takeaway, "Yetkazish #N" (yoki orderType 'delivery') -> delivery, qolgani -> dine_in.
// Yangi chekka orderType ham yoziladi (hisobot va kelajakdagi kiosk/mijoz ilovasi uchun).
// Xizmat haqi faqat zalda (calcOrderTotals -> isNoServiceFeeTable bilan bir xil qoida).

import { CLOSED_ORDER_STATUSES, ORDER_TYPE, TAKEAWAY_TABLE, isDeliveryTable } from '../constants/orderStatus';

export type OrderTypeId = 'dine_in' | 'takeaway' | 'delivery';

export interface OrderTypeInfo {
  id: OrderTypeId;
  label: string;
  short: string;
  icon: string;
}

export const ORDER_TYPES: readonly OrderTypeInfo[] = Object.freeze([
  { id: 'dine_in', label: 'Zalda', short: 'Zal', icon: '🪑' },
  { id: 'takeaway', label: 'Olib ketish', short: 'Olib ketish', icon: '🛍️' },
  { id: 'delivery', label: 'Yetkazish', short: 'Yetkazish', icon: '🛵' }
]);

type Dict = Record<string, unknown>;
const isObj = (x: unknown): x is Dict => x !== null && typeof x === 'object' && !Array.isArray(x);
const CLOSED: readonly string[] = CLOSED_ORDER_STATUSES;

export const isOrderTypeId = (x: unknown): x is OrderTypeId =>
  x === ORDER_TYPE.DINE_IN || x === ORDER_TYPE.TAKEAWAY || x === ORDER_TYPE.DELIVERY;

/** Stol nomidan buyurtma turi */
export function orderTypeOfTable(table: unknown): OrderTypeId {
  const t = String(table ?? '');
  if (t === TAKEAWAY_TABLE) return 'takeaway';
  if (isDeliveryTable(t)) return 'delivery';
  return 'dine_in';
}

/** Buyurtma turi (eski yozuvda orderType bo'lmasa ham) */
export function getOrderType(order: unknown): OrderTypeId {
  if (!isObj(order)) return 'dine_in';
  const byTable = orderTypeOfTable(order.table);
  if (byTable !== 'dine_in') return byTable;
  return order.orderType === ORDER_TYPE.DELIVERY ? 'delivery' : 'dine_in';
}

export const orderTypeInfo = (type: unknown): OrderTypeInfo =>
  ORDER_TYPES.find(t => t.id === type) || ORDER_TYPES[0];

/** Xizmat haqi (ofitsiant foizi) olinadimi */
export const hasServiceFee = (type: OrderTypeId): boolean => type === 'dine_in';

const isOpen = (o: Dict): boolean => !CLOSED.includes(String(o.status ?? ''));

/** Shu turdagi ochiq cheklar (eng eskisi birinchi) */
export function openOrdersOfType(orders: unknown, type: OrderTypeId): Dict[] {
  return (Array.isArray(orders) ? orders : [])
    .filter((o): o is Dict => isObj(o) && isOpen(o) && getOrderType(o) === type)
    .sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));
}

/** Har tur bo'yicha ochiq cheklar soni */
export function countOpenByType(orders: unknown): Record<OrderTypeId, number> {
  const out: Record<OrderTypeId, number> = { dine_in: 0, takeaway: 0, delivery: 0 };
  (Array.isArray(orders) ? orders : []).forEach(o => {
    if (isObj(o) && isOpen(o)) out[getOrderType(o)] += 1;
  });
  return out;
}
