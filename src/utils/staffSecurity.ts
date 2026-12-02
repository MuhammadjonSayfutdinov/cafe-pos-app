// Xodim kirishining qo'shimcha bosqichlari (6-bosqich, 2-qadam): smena boshida Telegram kodi va admin passkey'i.
// Qoida serverda (supabase/security.sql, 10-bo'lim: pos_auth_next) - bu yerda qurilma oldindan biladi: qachon
// server orqali kirish kerak (kod/barmoq izi so'raladi) va internetsiz nima qilish mumkin.
//
// KV pos_staff_tg ("Tizim sozlamalari" huquqi): { enabled, roles: [...], hours: 1-24, strict }.
// Xodim yozuvidagi server belgilari: telegramOn (kafe botiga ulangan), passkeyCount (admin passkey'lari soni).

export const STAFF_TG_KEY = 'pos_staff_tg';

export const STAFF_TG_ROLES = ['cashier', 'waiter', 'kitchen', 'warehouse', 'courier', 'admin'] as const;
export type StaffTgRole = typeof STAFF_TG_ROLES[number];

export interface StaffTgSettings {
  enabled: boolean;
  roles: StaffTgRole[];
  hours: number;
  strict: boolean;
}

export const DEFAULT_STAFF_TG: StaffTgSettings = Object.freeze({
  enabled: false,
  roles: ['cashier', 'waiter', 'kitchen', 'warehouse', 'courier'],
  hours: 12,
  strict: false
}) as StaffTgSettings;

export const STAFF_TG_HOURS = [4, 8, 12, 16, 24] as const;

const isObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** security.sql -> pos_staff_tg_settings bilan bir xil */
export function normalizeStaffTgSettings(raw: unknown): StaffTgSettings {
  const v = isObject(raw) ? raw : {};
  const roles = Array.isArray(v.roles)
    ? STAFF_TG_ROLES.filter(r => (v.roles as unknown[]).includes(r))
    : [...DEFAULT_STAFF_TG.roles];
  const h = Number(v.hours);
  return {
    enabled: v.enabled === true,
    roles,
    hours: Number.isInteger(h) && h >= 1 && h <= 24 ? h : 12,
    strict: v.strict === true
  };
}

export function readStaffTgSettings(): StaffTgSettings {
  try {
    return normalizeStaffTgSettings(JSON.parse(window.localStorage.getItem(STAFF_TG_KEY) || 'null'));
  } catch {
    return normalizeStaffTgSettings(null);
  }
}

interface UserLike {
  role?: unknown;
  telegramOn?: unknown;
  passkeyCount?: unknown;
  [key: string]: unknown;
}

const roleOf = (u: UserLike | null | undefined): string => String(u?.role || '').toLowerCase();

/** Xodimning roli uchun Telegram kodi yoqilganmi (ulangan-ulanmaganidan qat'i nazar) */
export const telegramAppliesTo = (user: UserLike | null | undefined, settings: StaffTgSettings): boolean =>
  settings.enabled && (settings.roles as string[]).includes(roleOf(user));

/**
 * Kirishda Telegram kodi kerakmi: rol ro'yxatda, xodim botga ulangan (yoki qat'iy rejim) va shu qurilmada
 * smena muddati (tgUntil, server bergan) o'tgan.
 */
export function telegramNeeded(user: UserLike | null | undefined, settings: StaffTgSettings, tgUntil: number, now: number = Date.now()): boolean {
  if (!telegramAppliesTo(user, settings)) return false;
  if (user?.telegramOn !== true && !settings.strict) return false;
  return !(Number(tgUntil) > now);
}

export const passkeyCountOf = (user: UserLike | null | undefined): number => {
  const n = Number(user?.passkeyCount);
  return Number.isInteger(n) && n > 0 ? n : 0;
};

/** Admin kirishida passkey kerakmi (server: pos_auth_next) */
export const passkeyNeeded = (user: UserLike | null | undefined): boolean =>
  roleOf(user) === 'admin' && passkeyCountOf(user) > 0;
