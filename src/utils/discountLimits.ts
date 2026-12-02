// Chegirma chegarasi rol bo'yicha (6-bosqich, 2-qadam). KV pos_discount_limits - faqat Ega o'zgartiradi
// (supabase/security.sql: pos_kv_write_reason, pos_check_order_discount - server oshgan chegirmani jurnalga yozadi).
//
// { enabled, roles: { cashier: { percent, sum }, admin: { percent, sum } } }
//  percent - chek summasining (taomlar + xizmat haqi) necha foizigacha, sum - necha so'mgacha. null - shu bo'yicha
//  cheklov yo'q. Ro'yxatda yo'q rol qo'lda chegirma bera olmaydi. Ega - cheklovsiz.
// Faqat qo'lda berilgan chegirma (manualDiscount) hisoblanadi: promo-kodni admin oldindan tasdiqlagan.
// Chegaradan oshsa kassada chegarasi yetadigan rahbar (yoki Ega) PIN bilan tasdiqlaydi.

export const DISCOUNT_LIMITS_KEY = 'pos_discount_limits';

export const DISCOUNT_ROLES = ['cashier', 'admin'] as const;
export type DiscountRole = typeof DISCOUNT_ROLES[number];

export interface DiscountLimit {
  /** null - foiz bo'yicha cheklov yo'q */
  percent: number | null;
  /** null - so'm bo'yicha cheklov yo'q */
  sum: number | null;
}

export interface DiscountLimits {
  enabled: boolean;
  roles: Partial<Record<DiscountRole, DiscountLimit>>;
}

export const DEFAULT_DISCOUNT_LIMITS: DiscountLimits = Object.freeze({
  enabled: false,
  roles: { cashier: { percent: 10, sum: null }, admin: { percent: 30, sum: null } }
}) as DiscountLimits;

const isObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

const numOrNull = (v: unknown, max: number): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.min(max, Math.round(n * 100) / 100) : null;
};

export function normalizeDiscountLimits(raw: unknown): DiscountLimits {
  const v = isObject(raw) ? raw : {};
  const rolesRaw = isObject(v.roles) ? v.roles : null;
  const roles: Partial<Record<DiscountRole, DiscountLimit>> = {};
  DISCOUNT_ROLES.forEach(role => {
    const r = rolesRaw ? rolesRaw[role] : (DEFAULT_DISCOUNT_LIMITS.roles[role] as unknown);
    if (isObject(r)) roles[role] = { percent: numOrNull(r.percent, 100), sum: numOrNull(r.sum, 1e12) };
  });
  return { enabled: v.enabled === true, roles };
}

/** Saqlash uchun (server JSON son kutadi: null - cheklov yo'q) */
export function serializeDiscountLimits(cfg: DiscountLimits): Record<string, unknown> {
  const roles: Record<string, unknown> = {};
  DISCOUNT_ROLES.forEach(role => {
    const r = cfg.roles[role];
    if (r) roles[role] = { percent: r.percent, sum: r.sum };
  });
  return { enabled: cfg.enabled, roles };
}

interface UserLike {
  id?: unknown;
  role?: unknown;
  [key: string]: unknown;
}

const idOf = (u: UserLike | null | undefined): string =>
  u && u.id !== undefined && u.id !== null ? String(u.id) : '';

/** Xodimning chegarasi. null - cheklovsiz (sozlama o'chiq yoki Ega) */
export function discountLimitFor(user: UserLike | null | undefined, ownerId: unknown, cfg: DiscountLimits): DiscountLimit | null {
  if (!cfg.enabled) return null;
  if (user && ownerId !== null && ownerId !== undefined && idOf(user) === String(ownerId)) return null;
  const role = String(user?.role || '').toLowerCase() as DiscountRole;
  return cfg.roles[role] || { percent: 0, sum: 0 };
}

/** Chegirma foizi (chek summasidan: taomlar + xizmat haqi), 2 xonagacha */
export function discountPercent(amount: number, base: number): number {
  const a = Math.max(0, Number(amount) || 0);
  const b = Math.max(0, Number(base) || 0);
  if (a <= 0) return 0;
  if (b <= 0) return 100;
  return Math.round((a * 10000) / b) / 100;
}

/** Chegirma chegara ichidami. Server bilan bir xil: foiz +0.01 gacha, so'm - aniq */
export function withinLimit(limit: DiscountLimit | null, amount: number, base: number): boolean {
  if (!limit) return true;
  const a = Math.round(Math.max(0, Number(amount) || 0));
  if (a <= 0) return true;
  if (limit.percent !== null && discountPercent(a, base) > limit.percent + 0.01) return false;
  if (limit.sum !== null && a > limit.sum) return false;
  return true;
}

/** "10% va 50 000 so'mgacha" */
export function limitText(limit: DiscountLimit | null): string {
  if (!limit) return 'cheklovsiz';
  if (limit.percent === 0 || limit.sum === 0) return 'chegirma bera olmaydi';
  const parts: string[] = [];
  if (limit.percent !== null) parts.push(`${limit.percent}%`);
  if (limit.sum !== null) parts.push(`${Math.round(limit.sum).toLocaleString('ru-RU').replace(/\s/g, ' ')} so'm`);
  return parts.length === 0 ? 'cheklovsiz' : `${parts.join(' va ')}gacha`;
}

export interface DiscountCheck {
  ok: boolean;
  percent: number;
  limit: DiscountLimit | null;
}

/** Kassada: shu xodim o'zi bera oladimi */
export function checkDiscount(user: UserLike | null | undefined, ownerId: unknown, cfg: DiscountLimits, amount: number, base: number): DiscountCheck {
  const limit = discountLimitFor(user, ownerId, cfg);
  return { ok: withinLimit(limit, amount, base), percent: discountPercent(amount, base), limit };
}

/** Chekka yoziladigan belgi: kim bergan (server shuni tekshiradi) */
export const discountByRecord = (user: UserLike | null | undefined): { id: string; name: string; role: string } | null =>
  user ? { id: idOf(user), name: String(user.name || ''), role: String(user.role || '') } : null;
