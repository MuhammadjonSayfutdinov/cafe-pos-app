// Ombor (masalliq) hisobi: retsept bo'yicha qancha xomashyo ketadi, nechta porsiya qoldi, to'lovda ayirish.
// Kassadagi ayirish va qaytarish (CashierMode) va ofitsiant menyusidagi qoldiq ogohlantirishi shu yerdan hisoblaydi.
// Tekshiruv: npm run test:inventory (tests/inventory-calc.test.js)
import { CLOSED_ORDER_STATUSES } from '../constants/orderStatus';

type Dict = Record<string, unknown>;

/** Ombordagi mahsulot (eski yozuvlarda qty) */
export interface InventoryItemLike {
  id?: unknown;
  name?: unknown;
  unit?: unknown;
  quantity?: unknown;
  qty?: unknown;
  minLimit?: unknown;
  [key: string]: unknown;
}

/** Retsept qatori: qty - ombor birligida (saqlanganda hisoblangan), rawQty + recipeUnit - admin kiritgani */
export interface RecipeRowLike {
  inventoryId?: unknown;
  productId?: unknown;
  id?: unknown;
  qty?: unknown;
  amount?: unknown;
  rawQty?: unknown;
  recipeUnit?: unknown;
}

export interface MenuItemLike {
  id?: unknown;
  name?: unknown;
  price?: unknown;
  variants?: ReadonlyArray<{ name?: unknown; price?: unknown } | null | undefined> | null;
  recipe?: ReadonlyArray<RecipeRowLike | null | undefined> | null;
  [key: string]: unknown;
}

/** Chek qatori (yoki ombor uchun "taom + porsiya" so'rovi) */
export interface StockLineLike {
  id?: unknown;
  name?: unknown;
  baseName?: unknown;
  variantName?: unknown;
  price?: unknown;
  quantity?: unknown;
  qty?: unknown;
  recipe?: MenuItemLike['recipe'];
  [key: string]: unknown;
}

/** Masalliq sarfi: inventoryId -> miqdor (ombor birligida) */
export type StockUsage = Map<string, number>;

const UNIT_FACTORS: Readonly<Record<string, { family: 'weight' | 'volume'; factor: number }>> = {
  gr: { family: 'weight', factor: 1 },
  kg: { family: 'weight', factor: 1000 },
  tonna: { family: 'weight', factor: 1000000 },
  ml: { family: 'volume', factor: 1 },
  litr: { family: 'volume', factor: 1000 }
};

const isObj = (x: unknown): x is Dict => x !== null && typeof x === 'object' && !Array.isArray(x);
const list = <T = unknown>(x: unknown): T[] => (Array.isArray(x) ? (x as T[]) : []);
const str = (v: unknown): string => (v === undefined || v === null ? '' : String(v));
/** Chekli son (NaN, Infinity, matn - 0) */
const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const round6 = (x: unknown): number => Number(num(x).toFixed(6));
/** Ombordagi qoldiq (eski yozuvlarda qty) */
const stockQtyOf = (item: unknown): number => (isObj(item) ? num(item.quantity ?? item.qty ?? 0) : 0);

export const normalizeUnit = (unitStr: unknown): string => {
  const u = String(unitStr || 'kg').trim().toLowerCase();
  if (['g', 'gr', 'gram', 'gramm'].includes(u)) return 'gr';
  if (['kg', 'kilogram', 'kilogramm', 'kilo'].includes(u)) return 'kg';
  if (['t', 'ton', 'tonna', 'tn'].includes(u)) return 'tonna';
  if (['ml', 'millilitr'].includes(u)) return 'ml';
  if (['l', 'lt', 'litr', 'liter'].includes(u)) return 'litr';
  return u;
};

/** Retseptdagi miqdorni ombor birligiga (250 gr -> 0.25 kg). Har xil turdagi birlik (dona va kg) - o'zgarishsiz */
export const convertRecipeToInventoryUnit = (amount: unknown, fromUnit: unknown, toInvUnit: unknown): number => {
  const n = num(amount);
  const fromNorm = normalizeUnit(fromUnit || toInvUnit);
  const toNorm = normalizeUnit(toInvUnit);
  if (fromNorm === toNorm) return n;
  const fromMeta = UNIT_FACTORS[fromNorm];
  const toMeta = UNIT_FACTORS[toNorm];
  if (fromMeta && toMeta && fromMeta.family === toMeta.family) {
    return Number(((n * fromMeta.factor) / toMeta.factor).toFixed(6));
  }
  return n;
};

/**
 * Chek qatorining menyudagi taomi. Avval id bo'yicha, topilmasa nomi bo'yicha (baseName, keyin to'liq nom).
 * Oldin uchalasi bitta shartda edi: id si boshqa, lekin nomi bir xil taom ro'yxatda oldinroq tursa, o'shaning
 * retsepti olinardi; id si ham, nomi ham yo'q yozuvlar bir-biriga "mos" chiqardi.
 */
export function findMenuItem<T extends MenuItemLike>(
  menuItems: ReadonlyArray<T | null | undefined> | null | undefined,
  cartItem: StockLineLike | null | undefined
): T | null {
  if (!cartItem) return null;
  const menu = list<T | null | undefined>(menuItems).filter((m): m is T => isObj(m));
  const id = str(cartItem.id);
  if (id) {
    const byId = menu.find(m => str(m.id) === id);
    if (byId) return byId;
  }
  for (const name of [str(cartItem.baseName), str(cartItem.name)]) {
    if (!name) continue;
    const byName = menu.find(m => str(m.name) === name);
    if (byName) return byName;
  }
  return null;
}

const clampFactor = (x: number): number => Math.min(2, Math.max(0.25, x));

/**
 * Porsiya koeffitsienti (0.7 porsiya = 0.7 baravar masalliq), 0.25..2 oralig'ida.
 * Qator varianti (variantName) menyuda bo'lsa - variant narxi / asosiy (birinchi) variant narxi: admin narxni
 * o'zgartirsa ham ochiq chekdagi taom uchun masalliq o'zgarmaydi (oldin sotilgan narx joriy narxga bo'linardi:
 * narx 35 000 dan 40 000 ga ko'tarilsa, 1 porsiya 0.875 porsiya bo'lib ayirilardi).
 * Variant topilmasa - sotilgan narx / joriy asosiy narx (eski usul).
 */
export function portionFactorOf(cartItem: StockLineLike | null | undefined, menu: MenuItemLike | null | undefined): number {
  if (!cartItem || !menu) return 1;
  const variants = list<{ name?: unknown; price?: unknown } | null | undefined>(menu.variants).filter(isObj);
  const mainPrice = num(variants[0]?.price ?? menu.price ?? 0);
  if (mainPrice <= 0) return 1;
  const soldPrice = num(cartItem.price ?? mainPrice);
  const vName = str(cartItem.variantName);
  if (vName) {
    const same = variants.filter(v => str(v.name) === vName);
    const v = same.find(x => num(x.price) === soldPrice) || same[0];
    const vPrice = num(v?.price);
    if (vPrice > 0) return clampFactor(vPrice / mainPrice);
  }
  return soldPrice > 0 ? clampFactor(soldPrice / mainPrice) : 1;
}

/** Retsept qatorining bir porsiyadagi miqdori ombor birligida */
function perPortionOf(r: RecipeRowLike, invUnit: string): number {
  // rawQty + recipeUnit ustun: ombor birligi keyin o'zgargan bo'lsa ham (kg -> gr) to'g'ri chiqadi.
  // rawQty bo'sh (null, '') bo'lsa saqlangan qty olinadi (oldin bunday qator 0 bo'lib, umuman ayirilmasdi)
  const raw = r.rawQty;
  if (raw !== undefined && raw !== null && raw !== '' && r.recipeUnit && Number.isFinite(Number(raw))) {
    return convertRecipeToInventoryUnit(raw, r.recipeUnit, invUnit);
  }
  return num(r.qty ?? r.amount ?? 0);
}

/**
 * Bitta taom qatori uchun masalliq sarfi: Map(inventoryId -> miqdor ombor birligida).
 * qtyOverride - porsiya soni (berilmasa qatordagi quantity).
 */
export function itemUsage(
  cartItem: StockLineLike | null | undefined,
  menuItems: ReadonlyArray<MenuItemLike | null | undefined> | null | undefined,
  inventory: ReadonlyArray<InventoryItemLike | null | undefined> | null | undefined,
  qtyOverride?: unknown
): StockUsage {
  const usage: StockUsage = new Map();
  if (!isObj(cartItem)) return usage;
  const qty = qtyOverride !== undefined && qtyOverride !== null
    ? num(qtyOverride)
    : num(cartItem.quantity ?? cartItem.qty ?? 1);
  if (qty <= 0) return usage;

  const menu = findMenuItem(menuItems, cartItem);
  const portionFactor = portionFactorOf(cartItem, menu);
  // Menyudan o'chirilgan taom: qatordagi retsept nusxasi (ofitsiant menyusidan qo'shilganda ko'chadi)
  const recipe = menu?.recipe || cartItem.recipe;
  if (!Array.isArray(recipe)) return usage;
  const inv = list<InventoryItemLike | null | undefined>(inventory);

  recipe.forEach(r => {
    if (!isObj(r)) return;
    const id = str(r.inventoryId ?? r.productId ?? r.id ?? '');
    if (!id) return;
    const invItem = inv.find(i => isObj(i) && str(i.id) === id);
    if (!invItem) return;
    const perPortion = perPortionOf(r, normalizeUnit(invItem.unit || 'kg'));
    const total = round6(perPortion * portionFactor * qty);
    if (total > 0) usage.set(id, round6((usage.get(id) || 0) + total));
  });
  return usage;
}

/** Bir nechta qator (butun chek) sarfi: masalliq -> jami miqdor va qaysi taomlar uchun */
export interface OrderUsageEntry {
  amount: number;
  /** "Osh (x2)" - ombor tarixidagi izoh uchun */
  dishes: string[];
}

export function orderUsage(
  items: unknown,
  menuItems: ReadonlyArray<MenuItemLike | null | undefined> | null | undefined,
  inventory: ReadonlyArray<InventoryItemLike | null | undefined> | null | undefined
): Map<string, OrderUsageEntry> {
  const out = new Map<string, OrderUsageEntry>();
  list(items).forEach(it => {
    if (!isObj(it)) return;
    const qty = num(it.quantity ?? it.qty ?? 1);
    itemUsage(it, menuItems, inventory).forEach((amount, id) => {
      const entry = out.get(id) || { amount: 0, dishes: [] };
      entry.amount = round6(entry.amount + amount);
      entry.dishes.push(`${str(it.name) || 'Taom'} (x${qty})`);
      out.set(id, entry);
    });
  });
  return out;
}

/** Bitta mahsulot bo'yicha ayirish natijasi */
export interface StockMove {
  id: string;
  name: string;
  unit: string;
  /** omborda bor edi */
  before: number;
  /** retsept bo'yicha kerak */
  need: number;
  /** haqiqatda ayirildi (qoldiqdan oshmaydi) */
  deducted: number;
  /** yetmadi (kamomad), 0 - yetdi */
  shortage: number;
  after: number;
  minLimit: number;
  /** qoldiq chegaradan past yoki yetmadi - ogohlantirish */
  low: boolean;
  dishes: string[];
}

/**
 * Ombordan ayirish (to'lovda, yagona joy - CashierMode). Qoldiq 0 dan pastga tushmaydi, yetmagan qismi shortage.
 * inventory - ENG SO'NGGI ombor ro'yxati (updateInventory(prev => ...) ichida chaqiring).
 * Manfiy qoldiq (eski xato yozuv) 0 deb olinadi: ayirilgan miqdor manfiy chiqmaydi.
 */
export function deductStock<T extends InventoryItemLike>(
  inventory: ReadonlyArray<T | null | undefined> | null | undefined,
  usage: Map<string, OrderUsageEntry | number>,
  patch: Partial<T> = {}
): { inventory: Array<T | null | undefined>; moves: StockMove[] } {
  const moves: StockMove[] = [];
  const next = list<T | null | undefined>(inventory).map(inv => {
    if (!isObj(inv)) return inv;
    const entry = usage.get(str(inv.id));
    if (entry === undefined) return inv;
    const need = round6(typeof entry === 'number' ? entry : entry.amount);
    if (need <= 0) return inv;
    const before = round6(stockQtyOf(inv));
    const available = Math.max(0, before);
    const after = round6(Math.max(0, available - need));
    const deducted = round6(available - after);
    const shortage = round6(Math.max(0, need - available));
    const minLimit = num(inv.minLimit ?? 0);
    moves.push({
      id: str(inv.id),
      name: str(inv.name),
      unit: normalizeUnit(inv.unit || 'kg'),
      before,
      need,
      deducted,
      shortage,
      after,
      minLimit,
      low: after <= minLimit || shortage > 0,
      dishes: typeof entry === 'number' ? [] : [...entry.dishes]
    });
    return { ...inv, ...patch, quantity: after, qty: after };
  });
  return { inventory: next, moves };
}

/** Ochiq (hali to'lanmagan) buyurtmalar band qilgan masalliq. Ombordan to'lovda ayiriladi. */
export function reservedByOpenOrders(
  orders: unknown,
  menuItems: ReadonlyArray<MenuItemLike | null | undefined> | null | undefined,
  inventory: ReadonlyArray<InventoryItemLike | null | undefined> | null | undefined,
  extraItems: ReadonlyArray<{ item: StockLineLike | null | undefined; qty?: unknown } | null | undefined> = []
): StockUsage {
  const reserved: StockUsage = new Map();
  const closed: readonly unknown[] = CLOSED_ORDER_STATUSES;
  const add = (map: StockUsage) => map.forEach((v, k) => reserved.set(k, round6((reserved.get(k) || 0) + v)));
  list(orders)
    .filter((o): o is Dict => isObj(o) && !closed.includes(o.status) && !o.inventoryDeducted)
    .forEach(o => list<StockLineLike>(o.items).forEach(it => add(itemUsage(it, menuItems, inventory))));
  list<{ item?: StockLineLike | null; qty?: unknown } | null | undefined>(extraItems).forEach(x => {
    if (isObj(x)) add(itemUsage(x.item, menuItems, inventory, x.qty));
  });
  return reserved;
}

/** Taomning berilgan porsiyasi ombor uchun "chek qatori" ko'rinishida */
const probeOf = (menuItem: MenuItemLike | null | undefined, variant: { name?: unknown; price?: unknown } | null | undefined): StockLineLike => ({
  id: menuItem?.id,
  name: menuItem?.name,
  baseName: menuItem?.name,
  variantName: variant?.name,
  price: num(variant?.price ?? menuItem?.variants?.[0]?.price ?? menuItem?.price ?? 0)
});

/**
 * Taomning berilgan porsiyasidan yana nechtasini tayyorlash mumkin + qaysi masalliq cheklayapti
 * (ogohlantirish matni uchun). Retsept yoki omborda bog'langan masalliq bo'lmasa: Infinity (nazorat qilinmaydi).
 */
export function stockStatus(
  menuItem: MenuItemLike | null | undefined,
  variant: { name?: unknown; price?: unknown } | null | undefined,
  inventory: ReadonlyArray<InventoryItemLike | null | undefined> | null | undefined,
  reserved?: StockUsage | null
): { portions: number; limitingName: string | null } {
  const perPortion = itemUsage(probeOf(menuItem, variant), [menuItem], inventory, 1);
  if (perPortion.size === 0) return { portions: Infinity, limitingName: null };
  const inv = list<InventoryItemLike | null | undefined>(inventory);
  let best: { portions: number; limitingName: string | null } = { portions: Infinity, limitingName: null };
  perPortion.forEach((need, id) => {
    const item = inv.find(i => isObj(i) && str(i.id) === id);
    const left = stockQtyOf(item) - (reserved?.get(id) || 0);
    const p = Math.max(0, Math.floor(round6(left / need)));
    if (p < best.portions) best = { portions: p, limitingName: str(item?.name) || null };
  });
  return best;
}

/** Taomning berilgan porsiyasidan yana nechtasini tayyorlash mumkin (Infinity - nazorat qilinmaydi) */
export const portionsAvailable = (
  menuItem: MenuItemLike | null | undefined,
  variant: { name?: unknown; price?: unknown } | null | undefined,
  inventory: ReadonlyArray<InventoryItemLike | null | undefined> | null | undefined,
  reserved?: StockUsage | null
): number => stockStatus(menuItem, variant, inventory, reserved).portions;
