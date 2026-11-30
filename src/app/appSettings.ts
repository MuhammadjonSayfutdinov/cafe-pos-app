// Mijoz ilovasi sozlamalari (admin: CustomerAppSection.jsx). Bulut orqali (KV), server shu qiymatlarni o'zi ham
// tekshiradi (supabase/app.sql -> app_settings, app_info). Tekshiruv: npm run test:app

import { isHHMM } from '../utils/cafeTime';

export const APP_SETTINGS_KEY = 'pos_app_settings';
export const CAFE_INFO_KEY = 'pos_cafe_info';

export interface AppSettings {
  /** ilova orqali olib ketish buyurtmasi */
  orders: boolean;
  /** ilova orqali stol bron qilish */
  bookings: boolean;
  /** buyurtma faqat kafedan shu km ichida (0 - cheklanmagan) */
  radiusKm: number;
  /** bron necha kun oldin qilinadi */
  bookingDays: number;
  maxGuests: number;
  /** taom tayyorlanishiga taxminiy vaqt (daqiqa) */
  prepMinutes: number;
}

export interface CafeInfo {
  address: string;
  landmark: string;
  phone: string;
  about: string;
  hoursFrom: string | null;
  hoursTo: string | null;
  lat: number | null;
  lng: number | null;
}

export const DEFAULT_APP_SETTINGS: Readonly<AppSettings> = Object.freeze({
  orders: false,
  bookings: false,
  radiusKm: 0,
  bookingDays: 14,
  maxGuests: 20,
  prepMinutes: 20
});

type Dict = Record<string, unknown>;
const isObj = (x: unknown): x is Dict => x !== null && typeof x === 'object' && !Array.isArray(x);
const clampInt = (x: unknown, def: number, lo: number, hi: number): number =>
  typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, Math.round(x))) : def;

export function normalizeAppSettings(raw: unknown): AppSettings {
  const s = isObj(raw) ? raw : {};
  return {
    orders: s.orders === true,
    bookings: s.bookings === true,
    radiusKm: typeof s.radiusKm === 'number' && Number.isFinite(s.radiusKm) ? Math.min(200, Math.max(0, s.radiusKm)) : 0,
    bookingDays: clampInt(s.bookingDays, 14, 1, 60),
    maxGuests: clampInt(s.maxGuests, 20, 1, 100),
    prepMinutes: clampInt(s.prepMinutes, 20, 5, 120)
  };
}

const text = (x: unknown, max: number): string => (typeof x === 'string' ? x.trim().slice(0, max) : '');

export function normalizeCafeInfo(raw: unknown): CafeInfo {
  const i = isObj(raw) ? raw : {};
  const lat = typeof i.lat === 'number' && Number.isFinite(i.lat) && Math.abs(i.lat) <= 90 ? i.lat : null;
  const lng = typeof i.lng === 'number' && Number.isFinite(i.lng) && Math.abs(i.lng) <= 180 ? i.lng : null;
  const both = lat !== null && lng !== null;
  return {
    address: text(i.address, 200),
    landmark: text(i.landmark, 200),
    phone: text(i.phone, 30).replace(/[^0-9+ ()-]/g, ''),
    about: text(i.about, 300),
    hoursFrom: isHHMM(i.hoursFrom) ? i.hoursFrom : null,
    hoursTo: isHHMM(i.hoursTo) ? i.hoursTo : null,
    lat: both ? Math.round(lat * 1e6) / 1e6 : null,
    lng: both ? Math.round(lng * 1e6) / 1e6 : null
  };
}

/** Sayt manzilidan (pos_qr_base_url yoki joriy) mijoz ilovasi havolasi: https://kafe.uz/?app=1 */
export const customerAppUrl = (base: string): string => `${String(base || '').replace(/\?.*$/, '')}?app=1`;
