// Buyurtma summasini hisoblashning YAGONA joyi (B10).
// Pul butun so'mda hisoblanadi.

import { isNoServiceFeeTable } from '../constants/orderStatus';

/** Chekdagi taom (eski yozuvlarda qty yoki variants[0].price bo'lishi mumkin) */
export interface OrderItemLike {
  quantity?: unknown;
  qty?: unknown;
  price?: unknown;
  variants?: ReadonlyArray<{ price?: unknown }> | null;
  /** yetkazish narxi qatori (promo-kod unga qo'llanmaydi) */
  isDeliveryFee?: unknown;
}

/** Buyurtma (faqat summa uchun kerakli maydonlar; eski nomlar ham) */
export interface OrderLike {
  items?: ReadonlyArray<OrderItemLike | null | undefined>;
  table?: string;
  serviceFee?: number;
  serviceFeePercent?: number;
  discountAmount?: number;
  discount?: number;
  usedBonus?: number;
}

/**
 * Promo-kod yoki kupon chegirmasi (src/utils/promo.ts -> promoRule). Faqat taomlarga qo'llanadi:
 * xizmat haqi va yetkazish narxi (isDeliveryFee qatori) chegirmaga kirmaydi.
 */
export interface PromoDiscountRule {
  /** 'percent' - foiz, 'sum' - qat'iy summa (so'm) */
  type: 'percent' | 'sum';
  value: unknown;
  /** foizli chegirmaning eng ko'p summasi (so'm); 0 yoki yo'q - cheklanmagan */
  maxDiscount?: unknown;
}

export interface OrderTotalsInput {
  items?: ReadonlyArray<OrderItemLike | null | undefined> | null;
  serviceFeePercent?: unknown;
  table?: string;
  /** qo'lda chegirma (so'm) */
  discountAmount?: unknown;
  /** qo'lda chegirma (foiz, 0-100): berilsa discountAmount o'rniga ishlatiladi */
  discountPercent?: unknown;
  /** promo-kod / kupon */
  promo?: PromoDiscountRule | null;
  usedBonus?: unknown;
}

export interface OrderTotals {
  subTotal: number;
  /** taomlar summasi (yetkazish narxisiz): promo-kod va uning eng kam summasi shundan */
  goodsTotal: number;
  serviceFee: number;
  serviceFeeAmount: number;
  /** promo-kod / kupon chegirmasi (so'm) */
  promoDiscount: number;
  /** kassir qo'lda bergan chegirma (so'm) */
  manualDiscount: number;
  /** jami chegirma = promoDiscount + manualDiscount (chekka va hisobotlarga shu yoziladi) */
  discountAmount: number;
  usedBonus: number;
  total: number;
}

export interface OrderTotalsFields {
  subTotal: number;
  serviceFee: number;
  serviceFeeAmount: number;
  total: number;
  subtotal: number;
  serviceFeePercent: number;
  finalTotal: number;
}

export const getItemQty = (item: OrderItemLike | null | undefined): number => {
  const q = Number(item?.quantity ?? item?.qty ?? 1);
  return Number.isFinite(q) && q > 0 ? q : 0;
};

/**
 * Qator narxi. Manfiy yoki son bo'lmagan narx (NaN, Infinity) - 0: oldin manfiy narxli qator jami chegirmani
 * manfiy qilardi (chekda "-2 200 chegirma"), Infinity esa jami summani NaN qilardi.
 */
export const getItemPrice = (item: OrderItemLike | null | undefined): number => {
  const p = Number(item?.price ?? item?.variants?.[0]?.price ?? 0);
  return Number.isFinite(p) && p > 0 ? p : 0;
};

const money = (x: unknown): number => Math.max(0, Math.round(Number(x) || 0));

/** Promo-kod chegirmasi (so'm): taomlar summasidan, undan oshmaydi */
export function promoDiscountOf(rule: PromoDiscountRule | null | undefined, goodsTotal: number): number {
  if (!rule || goodsTotal <= 0) return 0;
  const value = Math.max(0, Number(rule.value) || 0);
  let amount = 0;
  if (rule.type === 'percent') {
    amount = Math.round((goodsTotal * Math.min(100, value)) / 100);
    const cap = money(rule.maxDiscount);
    if (cap > 0) amount = Math.min(amount, cap);
  } else if (rule.type === 'sum') {
    amount = Math.round(value);
  }
  return Math.min(goodsTotal, Math.max(0, amount));
}

/**
 * Chek summasini hisoblashning YAGONA joyi. Tartib:
 * taomlar -> xizmat haqi -> promo-kod -> qo'lda chegirma -> bonus -> jami.
 *
 * items - buyurtmadagi taomlar; serviceFeePercent - xizmat haqi foizi;
 * table - 'Olib ketish' yoki 'Yetkazish #N' bo'lsa xizmat haqi 0;
 * discountAmount / discountPercent - qo'lda chegirma; promo - promo-kod yoki kupon;
 * usedBonus - ishlatilgan bonus (so'm). Hech biri jami summadan oshmaydi.
 */
export function calcOrderTotals({
  items,
  serviceFeePercent = 0,
  table,
  discountAmount = 0,
  discountPercent,
  promo = null,
  usedBonus = 0
}: OrderTotalsInput = {}): OrderTotals {
  const list = Array.isArray(items) ? items : [];
  let rawSub = 0;
  let rawFees = 0;
  list.forEach(it => {
    if (!it) return;
    const line = getItemPrice(it) * getItemQty(it);
    rawSub += line;
    if (it.isDeliveryFee) rawFees += line;
  });
  const subTotal = Math.round(rawSub);
  const goodsTotal = Math.max(0, Math.round(rawSub - rawFees));
  const feeRaw = Number(serviceFeePercent);
  const feePct = isNoServiceFeeTable(table) || !Number.isFinite(feeRaw) ? 0 : Math.max(0, feeRaw);
  const serviceFeeAmount = Math.round((subTotal * feePct) / 100);
  const gross = subTotal + serviceFeeAmount;

  const promoDiscount = Math.min(gross, promoDiscountOf(promo, goodsTotal));
  const afterPromo = gross - promoDiscount;
  const pct = Math.min(100, Math.max(0, Number(discountPercent) || 0));
  const manualRaw = pct > 0 ? Math.round((afterPromo * pct) / 100) : money(discountAmount);
  const manualDiscount = Math.min(afterPromo, manualRaw);
  const discount = promoDiscount + manualDiscount;
  const bonus = Math.min(gross - discount, money(usedBonus));
  const total = gross - discount - bonus;

  return {
    subTotal,
    goodsTotal,
    serviceFee: feePct,
    serviceFeeAmount,
    promoDiscount,
    manualDiscount,
    discountAmount: discount,
    usedBonus: bonus,
    total
  };
}

/** Chek qatorining summasi (ekranda ko'rsatish uchun) */
export const lineTotalOf = (item: OrderItemLike | null | undefined): number =>
  Math.round(getItemPrice(item) * getItemQty(item));

/**
 * Buyurtma obyektiga yoziladigan summa maydonlari.
 * Eski nomlar (subtotal, finalTotal, serviceFeePercent) hozircha bir xil qiymat bilan
 * yoziladi: ko'p komponentlar avval eski nomni o'qiydi va eskirgan qiymat qolib ketmasin.
 * 2-bosqichdagi migratsiyadan keyin olib tashlanadi.
 */
export function orderTotalsFields(
  order: OrderLike | null | undefined,
  items: OrderTotalsInput['items'] = order?.items,
  serviceFeePercent?: unknown
): OrderTotalsFields {
  const pct = serviceFeePercent ?? order?.serviceFee ?? order?.serviceFeePercent ?? 0;
  const t = calcOrderTotals({
    items,
    serviceFeePercent: pct,
    table: order?.table,
    discountAmount: order?.discountAmount ?? order?.discount ?? 0,
    usedBonus: order?.usedBonus ?? 0
  });

  return {
    subTotal: t.subTotal,
    serviceFee: t.serviceFee,
    serviceFeeAmount: t.serviceFeeAmount,
    total: t.total,
    // eski maydonlar (faqat moslik uchun)
    subtotal: t.subTotal,
    serviceFeePercent: t.serviceFee,
    finalTotal: t.total
  };
}

export interface ReceiptTotals {
  subTotal: number;
  serviceFeePercent: number;
  serviceFeeAmount: number;
  /** jami chegirma (promo-kod + qo'lda) */
  discountAmount: number;
  promoDiscount: number;
  promoCode: string;
  manualDiscount: number;
  usedBonusAmount: number;
  earnedCashback: number;
  finalTotal: number;
}

type AnyDict = Record<string, unknown>;
const pick = (...vals: unknown[]): number => {
  for (const v of vals) {
    if (v === undefined || v === null || v === '') continue;
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return 0;
};

/**
 * Chek (pre-chek, to'lov cheki) uchun summalar. Kassadan kelgan hisob (raw) yoki chekda saqlangani
 * ustun: to'langan chekning summasi keyin o'zgarmaydi (oshxona rad etsa ham - qaytarish alohida).
 * Ikkalasi ham bo'lmasa - calcOrderTotals.
 */
export function receiptTotals(order: unknown, raw?: unknown, defaultFeePercent: unknown = 0): ReceiptTotals {
  const o = (order && typeof order === 'object' ? order : {}) as AnyDict;
  const r = (raw && typeof raw === 'object' ? raw : {}) as AnyDict;
  const promo = (o.promo && typeof o.promo === 'object' ? o.promo : {}) as AnyDict;
  const table = typeof o.table === 'string' ? o.table : undefined;
  const items = Array.isArray(o.items) ? (o.items as OrderItemLike[]) : [];
  const calc = calcOrderTotals({
    items,
    serviceFeePercent: pick(r.serviceFeePercent, o.serviceFee, o.serviceFeePercent, defaultFeePercent),
    table,
    discountAmount: pick(r.discountAmount, o.discountAmount, o.discount),
    usedBonus: pick(r.usedBonusAmount, r.usedBonus, o.usedBonus)
  });
  const discountAmount = Math.max(0, Math.round(pick(r.discountAmount, o.discountAmount, o.discount)));
  const promoDiscount = Math.min(discountAmount, Math.max(0, Math.round(pick(r.promoDiscount, promo.amount))));
  return {
    subTotal: Math.round(pick(r.subTotal, o.subTotal, o.subtotal, calc.subTotal)),
    serviceFeePercent: isNoServiceFeeTable(table) ? 0 : pick(r.serviceFeePercent, o.serviceFee, o.serviceFeePercent, calc.serviceFee),
    serviceFeeAmount: Math.round(pick(r.serviceFeeAmount, o.serviceFeeAmount, calc.serviceFeeAmount)),
    discountAmount,
    promoDiscount,
    promoCode: String(r.promoCode ?? promo.code ?? ''),
    manualDiscount: discountAmount - promoDiscount,
    usedBonusAmount: Math.round(pick(r.usedBonusAmount, o.usedBonus)),
    earnedCashback: Math.round(pick(r.earnedCashback, o.earnedBonus)),
    finalTotal: Math.round(pick(r.finalTotal, o.finalTotal, o.total, calc.total))
  };
}
