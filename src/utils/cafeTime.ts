// Kafe vaqti (Toshkent, UTC+5, yozgi vaqt yo'q): server (supabase/app.sql, 'Asia/Tashkent') bilan bir xil.
// Mijoz telefoni boshqa vaqt mintaqasida bo'lsa ham sana va soat kafe vaqtida hisoblanadi.

export const CAFE_TZ_OFFSET_MIN = 300;

export interface CafeParts {
  /** 'YYYY-MM-DD' */
  date: string;
  /** kun boshidan daqiqa (0-1439) */
  minutes: number;
  /** 'HH:MM' */
  hhmm: string;
  /** 0 - yakshanba */
  weekday: number;
  day: number;
  /** 0 - yanvar */
  month: number;
  year: number;
}

export interface CafeHours {
  hoursFrom?: string | null;
  hoursTo?: string | null;
}

const pad = (n: number): string => String(n).padStart(2, '0');

const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export const isHHMM = (x: unknown): x is string => typeof x === 'string' && HHMM_RE.test(x);

/** 'HH:MM' -> daqiqa; noto'g'ri bo'lsa -1 */
export function hhmmToMin(x: unknown): number {
  const m = typeof x === 'string' ? HHMM_RE.exec(x) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
}

/** daqiqa -> 'HH:MM' (sutkadan oshsa aylanadi) */
export function minToHHMM(min: number): string {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

export function cafeParts(ms: number): CafeParts {
  const d = new Date(Number(ms) + CAFE_TZ_OFFSET_MIN * 60000);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  const day = d.getUTCDate();
  const minutes = d.getUTCHours() * 60 + d.getUTCMinutes();
  return {
    date: `${year}-${pad(month + 1)}-${pad(day)}`,
    minutes,
    hhmm: minToHHMM(minutes),
    weekday: d.getUTCDay(),
    day,
    month,
    year
  };
}

/** Kafe vaqtidagi sana va soat -> ms. Noto'g'ri qiymat (yoki mavjud bo'lmagan sana) - NaN */
export function cafeMs(date: unknown, hhmm: unknown): number {
  const dm = typeof date === 'string' ? DATE_RE.exec(date) : null;
  const min = hhmmToMin(hhmm);
  if (!dm || min < 0) return NaN;
  const y = Number(dm[1]);
  const mo = Number(dm[2]) - 1;
  const d = Number(dm[3]);
  const utc = Date.UTC(y, mo, d);
  const check = new Date(utc);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo || check.getUTCDate() !== d) return NaN;
  return utc + (min - CAFE_TZ_OFFSET_MIN) * 60000;
}

/** 'YYYY-MM-DD' ga n kun qo'shish */
export function addDays(date: string, n: number): string {
  const ms = cafeMs(date, '12:00');
  return Number.isFinite(ms) ? cafeParts(ms + n * 86400000).date : date;
}

/**
 * Ish vaqti ichidami (supabase/app.sql -> app_time_open bilan bir xil): ish vaqti yozilmagan yoki boshi = oxiri -
 * kun bo'yi ochiq; tungi ish vaqti (18:00-02:00) ham to'g'ri
 */
export function isOpenAtMinutes(minutes: number, hours: CafeHours | null | undefined): boolean {
  const from = hhmmToMin(hours?.hoursFrom);
  const to = hhmmToMin(hours?.hoursTo);
  if (from < 0 || to < 0 || from === to) return true;
  return from < to ? minutes >= from && minutes < to : minutes >= from || minutes < to;
}

export const hasHours = (hours: CafeHours | null | undefined): boolean =>
  hhmmToMin(hours?.hoursFrom) >= 0 && hhmmToMin(hours?.hoursTo) >= 0 && hours?.hoursFrom !== hours?.hoursTo;

/** "09:00 – 23:00" yoki '' (yozilmagan) */
export const hoursLabel = (hours: CafeHours | null | undefined): string =>
  hasHours(hours) ? `${hours?.hoursFrom} – ${hours?.hoursTo}` : '';

const WEEKDAYS = ['Yak', 'Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh'];
const MONTHS = ['yan', 'fev', 'mar', 'apr', 'may', 'iyun', 'iyul', 'avg', 'sen', 'okt', 'noy', 'dek'];

/** 'YYYY-MM-DD' -> "Bugun" | "Ertaga" | "Pa, 4-dek" */
export function dayLabel(date: string, nowMs: number): string {
  const today = cafeParts(nowMs).date;
  if (date === today) return 'Bugun';
  if (date === addDays(today, 1)) return 'Ertaga';
  const ms = cafeMs(date, '12:00');
  if (!Number.isFinite(ms)) return date;
  const p = cafeParts(ms);
  return `${WEEKDAYS[p.weekday]}, ${p.day}-${MONTHS[p.month]}`;
}

/** ms -> "Bugun 14:30" | "Ertaga 09:00" | "Pa, 4-dek 19:00" */
export const whenLabel = (ms: number, nowMs: number): string => {
  if (!Number.isFinite(Number(ms)) || Number(ms) <= 0) return '';
  const p = cafeParts(ms);
  return `${dayLabel(p.date, nowMs)} ${p.hhmm}`;
};
