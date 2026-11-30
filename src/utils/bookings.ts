// Stol bron qilish (6-bosqich, 3-qadam, 2-qism). Mijoz ilovasidan keladi (supabase/app.sql -> app_book), yozuvlar
// to'plami pos_bookings (bulut orqali xodim qurilmalariga). Xodim tomoni: BookingsPanel.jsx (tasdiqlash, stol,
// keldi/kelmadi). Yozuvda mijozning faqat ismi va yashirin raqami bor (to'liq raqam - app_customer_phone, kassir).
// Tekshiruv: npm run test:app

import { cafeMs, cafeParts } from './cafeTime';

export const BOOKINGS_KEY = 'pos_bookings';

export type BookingStatus = 'pending' | 'confirmed' | 'rejected' | 'cancelled' | 'arrived' | 'no_show';

export interface BookingCustomer {
  name?: string;
  phoneMasked?: string;
  verified?: string;
  ref?: string;
}

export interface Booking {
  id: string;
  date: string;
  time: string;
  at: number;
  guests: number;
  note?: string;
  status: BookingStatus;
  createdAt?: number;
  source?: string;
  customer?: BookingCustomer;
  table?: string;
  reply?: string;
  handledBy?: string;
  handledAt?: number;
  cancelledBy?: string;
  cancelledAt?: number;
  placedAt?: number;
}

export const BOOKING_STATUS: Readonly<Record<BookingStatus, { text: string; tone: 'gray' | 'green' | 'red' | 'sky' | 'amber' }>> =
  Object.freeze({
    pending: { text: '⏳ Tasdiqlanishini kutmoqda', tone: 'amber' },
    confirmed: { text: '✅ Tasdiqlandi', tone: 'green' },
    rejected: { text: '❌ Rad etildi', tone: 'red' },
    cancelled: { text: '🚫 Bekor qilindi', tone: 'gray' },
    arrived: { text: '🪑 Mehmon keldi', tone: 'sky' },
    no_show: { text: '⌛ Kelmadi', tone: 'gray' }
  });

const STATUSES = Object.keys(BOOKING_STATUS) as BookingStatus[];

type Dict = Record<string, unknown>;
const isObj = (x: unknown): x is Dict => x !== null && typeof x === 'object' && !Array.isArray(x);

/** Bron vaqti (ms): yozuvdagi at, bo'lmasa sana + soat (kafe vaqti) */
export function bookingAt(b: unknown): number {
  if (!isObj(b)) return NaN;
  const at = Number(b.at);
  if (Number.isFinite(at) && at > 0) return at;
  return cafeMs(b.date, b.time);
}

export const bookingStatusOf = (b: unknown): BookingStatus => {
  const s = isObj(b) ? String(b.status || '') : '';
  return (STATUSES as string[]).includes(s) ? (s as BookingStatus) : 'pending';
};

/** Hali kuchda: kutilayotgan yoki tasdiqlangan va vaqti 3 soatdan ko'p o'tmagan */
export function isActiveBooking(b: unknown, nowMs: number): boolean {
  const s = bookingStatusOf(b);
  const at = bookingAt(b);
  return (s === 'pending' || s === 'confirmed') && Number.isFinite(at) && at > nowMs - 3 * 3600000;
}

export interface StaffBookings {
  /** tasdiqlanishi kerak (vaqti o'tmagan) */
  pending: Booking[];
  /** bugungi tasdiqlanganlar (mehmon kelishi kutilmoqda) */
  today: Booking[];
  /** keyingi kunlar uchun tasdiqlanganlar */
  upcoming: Booking[];
}

/** Xodim paneli uchun: kutilayotgan, bugungi va keyingi bronlar (vaqt bo'yicha) */
export function splitBookingsForStaff(list: unknown, nowMs: number): StaffBookings {
  const today = cafeParts(nowMs).date;
  const all = (Array.isArray(list) ? list : [])
    .filter((b): b is Booking => isObj(b) && typeof b.id === 'string' && isActiveBooking(b, nowMs))
    .sort((a, b) => bookingAt(a) - bookingAt(b));
  return {
    pending: all.filter(b => bookingStatusOf(b) === 'pending'),
    today: all.filter(b => bookingStatusOf(b) === 'confirmed' && cafeParts(bookingAt(b)).date <= today),
    upcoming: all.filter(b => bookingStatusOf(b) === 'confirmed' && cafeParts(bookingAt(b)).date > today)
  };
}

export type BookingAction = 'confirm' | 'reject' | 'arrived' | 'no_show' | 'cancel';

const ALLOWED: Readonly<Record<BookingAction, readonly BookingStatus[]>> = Object.freeze({
  confirm: ['pending', 'confirmed'],
  reject: ['pending'],
  arrived: ['confirmed', 'pending'],
  no_show: ['confirmed'],
  cancel: ['pending', 'confirmed']
});

const NEXT: Readonly<Record<BookingAction, BookingStatus>> = Object.freeze({
  confirm: 'confirmed',
  reject: 'rejected',
  arrived: 'arrived',
  no_show: 'no_show',
  cancel: 'cancelled'
});

/**
 * Xodim amali (bronning ENG SO'NGGI holatiga qo'llang: setBookings(prev => ...)). Mijoz shu orada bekor qilgan
 * bo'lsa yoki amal bu holatda mumkin bo'lmasa - null (yozilmaydi).
 */
export function applyBookingAction(
  b: unknown,
  action: BookingAction,
  opts: { by?: string; table?: string; reply?: string; nowMs?: number } = {}
): Booking | null {
  if (!isObj(b) || typeof b.id !== 'string') return null;
  const status = bookingStatusOf(b);
  if (!ALLOWED[action]?.includes(status)) return null;
  const now = Number(opts.nowMs) || Date.now();
  const next: Booking = { ...(b as unknown as Booking), status: NEXT[action], handledBy: String(opts.by || '').slice(0, 100), handledAt: now };
  if (action === 'confirm' && typeof opts.table === 'string') {
    const t = opts.table.trim().slice(0, 60);
    if (t) next.table = t;
    else delete next.table;
  }
  if (action === 'reject' || action === 'cancel') {
    const reply = String(opts.reply || '').trim().slice(0, 200);
    if (reply) next.reply = reply;
  }
  if (action === 'cancel') {
    next.cancelledBy = 'staff';
    next.cancelledAt = now;
  }
  return next;
}

/** Bron -> ofitsiant stollar xaritasidagi bron (KV pos_reservations[stol], WaiterTableGrid ko'rsatadi) */
export function reservationFromBooking(b: Booking): Dict | null {
  if (!b || !b.table) return null;
  return {
    table: b.table,
    customerName: String(b.customer?.name || 'Mijoz (ilova)').slice(0, 64),
    customerPhone: String(b.customer?.phoneMasked || ''),
    time: b.time,
    guestsCount: Math.max(1, Number(b.guests) || 1),
    depositAmount: 0,
    note: String(b.note || '').slice(0, 200),
    source: 'app',
    bookingId: b.id
  };
}

/** Ekranda: "Vali, +998 93 *** ** 33" */
export const bookingCustomerLabel = (b: unknown): string => {
  const c = isObj(b) && isObj(b.customer) ? b.customer : {};
  return [String(c.name || '').trim() || 'Mijoz', String(c.phoneMasked || '').trim()].filter(Boolean).join(', ');
};
