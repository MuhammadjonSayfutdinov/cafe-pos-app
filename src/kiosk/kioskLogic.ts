// Kiosk (6-bosqich, 4-qadam) - ekranlardan mustaqil mantiq: sozlamalar, ekran uslubi, harakatsizlik taymeri
// (60 + 15 s), kiosk kaliti, raqamli chek havolasi, buyurtma holati. Savatcha - mijoz ilovasi bilan umumiy
// (src/app/appLogic.ts). Server: supabase/security.sql (9-bo'lim, qurilma tasdig'i) va supabase/kiosk.sql.
// Tekshiruv: npm run test:kiosk

import { cartToRequestItems } from '../app/appLogic';
import type { AppCartLine } from '../app/appLogic';

type Dict = Record<string, unknown>;
const isObj = (x: unknown): x is Dict => x !== null && typeof x === 'object' && !Array.isArray(x);
const num = (x: unknown): number => {
  const n = Number(x);
  return Number.isFinite(n) ? n : 0;
};

/** Admin sozlamasi (KV, bulut orqali; server kiosk_settings() bilan bir xil tekshiradi) */
export const KIOSK_SETTINGS_KEY = 'pos_kiosk_settings';
/** Kioskning maxfiy kaliti - faqat shu kioskda (pos_ emas: zaxira fayliga va bulutga tushmaydi) */
export const KIOSK_TOKEN_KEY = 'kiosk_token';
/** Oxirgi olingan menyu (internet bir zum uzilsa ham kiosk ochiladi) */
export const KIOSK_MENU_CACHE_KEY = 'kiosk_menu_cache';

export type KioskLang = 'uz' | 'ru' | 'en';
export type KioskLayout = 'portrait' | 'landscape' | 'tablet';
export type KioskLayoutSetting = 'auto' | KioskLayout;
export type KioskKitchenMode = 'after_payment' | 'immediate';
export type KioskPlace = 'here' | 'away';

export const KIOSK_LANGS: readonly KioskLang[] = Object.freeze(['uz', 'ru', 'en']);
export const KIOSK_LAYOUTS: readonly KioskLayoutSetting[] = Object.freeze(['auto', 'portrait', 'landscape', 'tablet']);

export interface KioskSettings {
  /** "Kassada to'layman" buyurtmasi oshxonaga qachon tushadi */
  kitchen: KioskKitchenMode;
  /** shuncha soniya harakatsizlikdan keyin "Hali shu yerdamisiz?" */
  idleSec: number;
  /** ogohlantirishdan keyin shuncha soniyada ekran tozalanadi */
  warnSec: number;
  /** kutish ekranidagi tillar (tartib: uz, ru, en) */
  langs: KioskLang[];
  /** "Shu yerda / Olib ketaman" so'raladimi */
  askPlace: boolean;
  /** kutish ekranidagi qo'shimcha matn (80 belgi) */
  welcome: string;
}

export const DEFAULT_KIOSK_SETTINGS: Readonly<KioskSettings> = Object.freeze({
  kitchen: 'after_payment',
  idleSec: 60,
  warnSec: 15,
  langs: ['uz', 'ru', 'en'] as KioskLang[],
  askPlace: true,
  welcome: ''
});

const clampInt = (x: unknown, def: number, lo: number, hi: number): number =>
  typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, Math.round(x))) : def;

export const isKioskLang = (x: unknown): x is KioskLang => typeof x === 'string' && (KIOSK_LANGS as readonly string[]).includes(x);

/** supabase/kiosk.sql -> kiosk_settings() bilan bir xil qoida */
export function normalizeKioskSettings(raw: unknown): KioskSettings {
  const s = isObj(raw) ? raw : {};
  const langs = Array.isArray(s.langs) ? KIOSK_LANGS.filter(l => (s.langs as unknown[]).includes(l)) : [];
  return {
    kitchen: s.kitchen === 'immediate' ? 'immediate' : 'after_payment',
    idleSec: clampInt(s.idleSec, 60, 30, 300),
    warnSec: clampInt(s.warnSec, 15, 5, 60),
    langs: langs.length > 0 ? langs : [...KIOSK_LANGS],
    askPlace: s.askPlace !== false,
    welcome: typeof s.welcome === 'string' ? s.welcome.trim().slice(0, 80) : ''
  };
}

export const normalizeLayout = (x: unknown): KioskLayoutSetting =>
  typeof x === 'string' && (KIOSK_LAYOUTS as readonly string[]).includes(x) ? (x as KioskLayoutSetting) : 'auto';

/**
 * Ekran uslubi. Admin majburan belgilagan bo'lsa - o'sha; aks holda ekran o'lchami va yo'nalishidan:
 *  - gorizontal, kengligi 1280 px dan katta (kompyuter monitori) - landscape: chapda toifalar, o'rtada taomlar, o'ngda savat;
 *  - vertikal, kengligi 900 px dan katta (kiosk ustuni, 1080x1920) - portrait: tepada toifalar, pastda savat;
 *  - qolgani (planshet, kichik ekran) - tablet: ixcham, savat pastki tugma orqali.
 */
export function pickLayout(width: number, height: number, forced: unknown = 'auto'): KioskLayout {
  const f = normalizeLayout(forced);
  if (f !== 'auto') return f;
  const w = Math.max(0, num(width));
  const h = Math.max(0, num(height));
  if (w > h) return w >= 1280 ? 'landscape' : 'tablet';
  return w >= 900 ? 'portrait' : 'tablet';
}

export const KIOSK_LAYOUT_LABEL: Readonly<Record<KioskLayoutSetting, string>> = Object.freeze({
  auto: "Avtomatik (ekran o'lchamiga qarab)",
  portrait: 'Vertikal kiosk (tik ekran)',
  landscape: 'Gorizontal monitor (kompyuter ekrani)',
  tablet: 'Planshet'
});

// ---------------------------------------------------------------------------
// Kiosk kaliti va havolalar
// ---------------------------------------------------------------------------

export const isKioskToken = (x: unknown): x is string => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);

/** Yangi maxfiy kalit (64 hex). random - sinov uchun (standart: crypto.getRandomValues) */
export function newKioskToken(random?: (bytes: Uint8Array) => Uint8Array): string {
  const bytes = new Uint8Array(32);
  const fill = random || ((b: Uint8Array) => globalThis.crypto.getRandomValues(b));
  const out = fill(bytes);
  return Array.from(out, b => b.toString(16).padStart(2, '0')).join('');
}

const baseOf = (base: string): string => String(base || '').replace(/[?#].*$/, '');

/** Kiosk sahifasi: https://kafe.uz/?kiosk=1 */
export const kioskPageUrl = (base: string): string => `${baseOf(base)}?kiosk=1`;

/** Raqamli chek (kiosk ekranidagi QR): https://kafe.uz/?receipt=<id>&k=<kalit>&l=ru */
export function kioskReceiptUrl(base: string, id: string, key: string, lang: KioskLang = 'uz'): string {
  return `${baseOf(base)}?receipt=${encodeURIComponent(id)}&k=${encodeURIComponent(key)}${lang !== 'uz' ? `&l=${lang}` : ''}`;
}

export interface ReceiptParams {
  id: string;
  key: string;
  lang: KioskLang;
}

/** ?receipt=...&k=... (noto'g'ri bo'lsa null) */
export function parseReceiptParams(search: string): ReceiptParams | null {
  const p = new URLSearchParams(search || '');
  const id = p.get('receipt') || '';
  const key = p.get('k') || '';
  if (!/^kiosk_\d{10,15}_[0-9a-f]{6}$/.test(id) || !/^[0-9a-f]{24}$/.test(key)) return null;
  const l = p.get('l');
  return { id, key, lang: isKioskLang(l) ? l : 'uz' };
}

// ---------------------------------------------------------------------------
// Harakatsizlik: idleSec soniya - "Hali shu yerdamisiz?", yana warnSec soniya - ekran tozalanadi
// ---------------------------------------------------------------------------

export type IdlePhase = 'active' | 'warn' | 'reset';

export interface IdleState {
  phase: IdlePhase;
  /** shu bosqich tugashiga qolgan soniya */
  secondsLeft: number;
}

export function idleState(lastActivityMs: number, nowMs: number, idleSec: number, warnSec: number): IdleState {
  const idle = Math.max(1, num(idleSec)) * 1000;
  const warn = Math.max(1, num(warnSec)) * 1000;
  const elapsed = Math.max(0, num(nowMs) - num(lastActivityMs));
  if (elapsed < idle) return { phase: 'active', secondsLeft: Math.ceil((idle - elapsed) / 1000) };
  if (elapsed < idle + warn) return { phase: 'warn', secondsLeft: Math.ceil((idle + warn - elapsed) / 1000) };
  return { phase: 'reset', secondsLeft: 0 };
}

/** Chek ekrani shuncha soniyadan keyin o'zi yopiladi (keyingi mijoz kutmasin): ko'pi bilan 30 s */
export const receiptScreenSeconds = (idleSec: number): number => Math.min(30, Math.max(10, Math.round(num(idleSec) / 2)));

// ---------------------------------------------------------------------------
// Buyurtma
// ---------------------------------------------------------------------------

/** Serverga (kiosk_submit_order): taom id si, porsiya va soni - narx serverda. Kioskda izoh yo'q */
export function kioskOrderPayload(cart: readonly AppCartLine[], place: KioskPlace, lang: KioskLang): { items: Dict[]; ctx: Dict } {
  return {
    items: cartToRequestItems(cart).map(it => ({ menu_id: it.menu_id, variant_name: it.variant_name, quantity: it.quantity })),
    ctx: { place: place === 'away' ? 'away' : 'here', lang: isKioskLang(lang) ? lang : 'uz' }
  };
}

export type ReceiptStage = 'pay' | 'cooking' | 'ready' | 'done' | 'cancelled';

export const RECEIPT_STAGES: readonly ReceiptStage[] = Object.freeze(['pay', 'cooking', 'ready', 'done', 'cancelled']);

export const receiptStageOf = (x: unknown): ReceiptStage =>
  typeof x === 'string' && (RECEIPT_STAGES as readonly string[]).includes(x) ? (x as ReceiptStage) : 'cooking';

/** Holat o'zgarishi mumkinmi (chek sahifasi so'rab turadi) */
export const isLiveReceiptStage = (s: ReceiptStage): boolean => s === 'pay' || s === 'cooking' || s === 'ready';

// ---------------------------------------------------------------------------
// Admin ro'yxati
// ---------------------------------------------------------------------------

/** Kiosk oxirgi 2 daqiqada serverga murojaat qilganmi (kiosk har 30 s da "salom" yuboradi) */
export function isKioskOnline(lastSeen: unknown, nowMs: number = Date.now()): boolean {
  const t = typeof lastSeen === 'string' || typeof lastSeen === 'number' ? new Date(lastSeen).getTime() : NaN;
  return Number.isFinite(t) && nowMs - t < 2 * 60 * 1000;
}

/** Ulash kodi: faqat raqamlar, 6 ta ("123 456" ham bo'ladi) */
export const cleanPairCode = (x: unknown): string => String(x ?? '').replace(/\D/g, '').slice(0, 6);

/** Ekranda: "123 456" */
export const formatPairCode = (code: unknown): string => {
  const c = cleanPairCode(code);
  return c.length === 6 ? `${c.slice(0, 3)} ${c.slice(3)}` : c;
};
