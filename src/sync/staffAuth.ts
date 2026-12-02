// Xodim PIN'ini tekshirish: qurilmada (internetsiz ham) va serverda (supabase/security.sql).
//
// Tartib (kirish oynasi, rahbar tasdig'i, avto-qulf, ofitsiant ekranidagi admin PIN):
//  1. Avval shu qurilmada: xodim yozuvida xesh (yoki shu qurilmada avval serverda kirgan xodimning
//     keshi, src/utils/verifierCache.ts) - darhol, internet kerak emas.
//  2. Topilmasa va server xavfsizligi o'rnatilgan bo'lsa - serverda (pos_pin_check). To'g'ri bo'lsa
//     xodimning tekshiruv ma'lumoti shu qurilmaga keshlanadi (keyingi safar internetsiz ham kiradi).
//  3. Kirish (mode 'login'): server shu qurilmaga xodimning rolini yozadi - u ruxsat bergan ma'lumotni
//     (mijozlar, xarajatlar, hisobotlar) faqat shu paytda yuboradi. Qurilmada kirgan bo'lsa ham orqa
//     fonda serverga bildiriladi (ensureServerLogin); internet yo'q bo'lsa - internet qaytganda.
//  4. Qo'shimcha bosqichlar (security.sql 10-bo'lim): admin passkey'i (barmoq izi) va xodimga smena boshida
//     Telegram kodi. Kerak bo'lsa kirish server orqali o'tadi: server chipta (AuthStep) beradi, qurilma
//     continueAuthStep bilan davom etadi (LoginStepModal.jsx). Internetsiz: passkey - qurilmadagi ochiq kalit bilan,
//     Telegram kodi - internet qaytganda so'raladi (App: ensureServerLogin -> 'step').

import {
  applyDeviceState, callRpc, isServerSecurityActive, refreshUserVerifiers, syncNow
} from './engine';
import { cleanPin, findUserByPin, type PinFields } from '../utils/pinHash';
import { hasLocalTwoFactor, hasTwoFactor } from '../utils/twoFactor';
import {
  forgetVerifier, readVerifierCache, rememberVerifier, touchVerifier, writeVerifierCache
} from '../utils/verifierCache';
import { passkeyNeeded, readStaffTgSettings, telegramNeeded } from '../utils/staffSecurity';
import {
  createPasskey, currentRpId, getPasskeyAssertion, normalizePasskeys, passkeyErrorText, passkeySupported, rpMatchesHost,
  verifyAssertionLocally, type AssertionPayload, type PasskeyPublicKey, type RegistrationPayload
} from '../utils/webauthn';
import { pingTelegramOutbox } from './tgOutbox';

export type PinMode = 'login' | 'verify' | 'approve';
export type PinGroup = 'management' | 'staff' | null;
export type CodeKind = 'totp' | 'backup';

/** Kirishning keyingi bosqichi (server chiptasi, security.sql -> pos_auth_step) */
export interface AuthStep {
  kind: 'passkey' | 'telegram';
  ticket: string;
  userId: string;
  name: string;
  passkey?: {
    challenge: string;
    credentials: { id: string; rpId: string; label?: string }[];
    backupLeft: number;
  };
  telegram?: {
    sent: boolean;
    /** 'rate' - 15 daqiqada 5 tadan ko'p kod, 'unlinked' */
    reason?: string;
    to?: string;
    resendS: number;
  };
}

export interface ServerPinResult {
  ok: boolean;
  reason?: string;
  user_id?: string;
  name?: string;
  role?: string;
  verifier?: unknown;
  device?: unknown;
  attempts_left?: number;
  wait_s?: number;
  message?: string;
  ticket?: string;
  passkey?: unknown;
  telegram?: unknown;
  tries_left?: number;
  resend_s?: number;
  detail?: string;
}

export interface UserLike {
  id?: unknown;
  [key: string]: unknown;
}

type PinUser = PinFields & UserLike;

export type CodeOutcome =
  | { ok: true; step?: AuthStep }
  | { ok: false; reason: 'invalid' | 'reused' | 'locked' | 'offline'; message: string; waitS?: number };

export type StaffPinOutcome<U> =
  | {
    ok: true;
    user: U;
    /** 'local' - qurilmada tekshirildi (serverga hali bildirilmagan), 'server' - serverda */
    source: 'local' | 'server';
    /** Ikkinchi bosqich kodi kerak */
    needCode: boolean;
    /** Kod serverda tekshiriladi (shu qurilmada sir yo'q). Berilmasa - qurilmada */
    checkCode?: (code: string, kind: CodeKind) => Promise<CodeOutcome>;
    /** Server keyingi bosqichni so'radi (passkey yoki Telegram kodi): LoginStepModal */
    step?: AuthStep;
    /** Internetsiz: admin passkey'i shu qurilmada (ochiq kalit keshda) tekshiriladi */
    localPasskeys?: PasskeyPublicKey[];
    /** Internetsiz kirdi, Telegram kodi internet qaytganda so'raladi */
    telegramDeferred?: boolean;
  }
  | {
    ok: false;
    reason: 'wrong' | 'locked' | 'offline' | 'not_allowed' | 'device' | 'error';
    message: string;
    attemptsLeft?: number;
    waitS?: number;
  };

const isObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object';
const idOf = (u: UserLike | null | undefined): string =>
  u && u.id !== undefined && u.id !== null && u.id !== '' ? String(u.id) : '';
const isOnline = (): boolean => typeof navigator === 'undefined' || navigator.onLine !== false;

/** Server PIN tekshiruvi hozir ishlatilishi mumkinmi */
export const serverAuthAvailable = (): boolean => isServerSecurityActive() && isOnline();

function saveVerifier(userId: unknown, verifier: unknown): void {
  const cache = readVerifierCache();
  const next = rememberVerifier(cache, userId, verifier);
  if (next !== cache) {
    writeVerifierCache(next);
    refreshUserVerifiers();
  }
}

/** Server so'rovi (pos_pin_check). Tarmoq xatosi - { ok: false, reason: 'offline' } */
export async function serverPinCheck(opts: {
  pin: string;
  code?: string | null;
  mode: PinMode;
  group?: PinGroup;
  codeKind?: CodeKind;
  label?: string | null;
}): Promise<ServerPinResult> {
  let res: unknown;
  try {
    res = await callRpc('pos_pin_check', {
      p_pin: cleanPin(opts.pin),
      p_code: opts.code ? String(opts.code) : null,
      p_mode: opts.mode,
      p_group: opts.group ?? null,
      p_code_kind: opts.codeKind ?? 'totp',
      p_label: opts.label ?? null
    });
  } catch (e) {
    return { ok: false, reason: 'offline', message: String((e as Error)?.message || e) };
  }
  if (!isObject(res)) return { ok: false, reason: 'error' };
  const out = res as unknown as ServerPinResult;
  if (out.device) applyDeviceState(out.device);
  if (out.ok && out.user_id !== undefined && out.verifier) saveVerifier(out.user_id, out.verifier);
  if (out.reason === 'need_tg_code') pingTelegramOutbox();
  return out;
}

const STEP_REASONS = ['need_passkey', 'need_tg_code'];

/** Server javobidagi keyingi bosqich (bo'lmasa null) */
export function stepFromServer(res: ServerPinResult | null | undefined): AuthStep | null {
  if (!res || !STEP_REASONS.includes(String(res.reason)) || typeof res.ticket !== 'string' || !res.ticket) return null;
  const base = { ticket: res.ticket, userId: String(res.user_id ?? ''), name: String(res.name || '') };
  if (res.reason === 'need_passkey') {
    const p = isObject(res.passkey) ? res.passkey : {};
    const creds = Array.isArray(p.credentials) ? p.credentials.filter(isObject) : [];
    return {
      ...base,
      kind: 'passkey',
      passkey: {
        challenge: String(p.challenge || ''),
        credentials: creds
          .filter(c => typeof c.id === 'string' && typeof c.rpId === 'string')
          .map(c => ({ id: String(c.id), rpId: String(c.rpId), label: typeof c.label === 'string' ? c.label : undefined })),
        backupLeft: Number(p.backup_left) || 0
      }
    };
  }
  const t = isObject(res.telegram) ? res.telegram : {};
  return {
    ...base,
    kind: 'telegram',
    telegram: {
      sent: t.sent === true,
      reason: typeof t.reason === 'string' ? t.reason : undefined,
      to: typeof t.to === 'string' ? t.to : undefined,
      resendS: Math.max(0, Number(t.resend_s) || 60)
    }
  };
}

const waitText = (s: number | undefined): string => `${Math.max(1, Math.ceil(Number(s) || 0))} soniya`;

function failure(res: ServerPinResult): StaffPinOutcome<never> {
  switch (res.reason) {
    case 'locked':
      return { ok: false, reason: 'locked', waitS: res.wait_s, message: `⛔️ Juda ko'p xato urinish! ${waitText(res.wait_s)} kuting.` };
    case 'offline':
      return { ok: false, reason: 'offline', message: "📴 Server bilan aloqa yo'q. Bu xodim shu qurilmada avval kirmagan: internet kerak." };
    case 'device':
    case 'revoked':
    case 'no_device':
      return { ok: false, reason: 'device', message: '⛔️ Qurilma tasdiqlanmagan.' };
    case 'tg_unlinked':
      return {
        ok: false,
        reason: 'not_allowed',
        message: `⛔️ ${res.name || 'Xodim'}: Telegram ulanmagan. Smena kodi Telegram orqali keladi - admin "Xodimlar" bo'limida "✈️ Telegram ulash" ni bossin.`
      };
    case 'wrong':
    case 'bad_code':
      return {
        ok: false,
        reason: 'wrong',
        attemptsLeft: res.attempts_left,
        waitS: res.wait_s,
        message: Number(res.wait_s) > 0
          ? `⛔️ Juda ko'p xato urinish! ${waitText(res.wait_s)} kuting.`
          : `❌ PIN-kod noto'g'ri!${res.attempts_left !== undefined ? ` Yana ${res.attempts_left} ta urinish qoldi.` : ''}`
      };
    default:
      return { ok: false, reason: 'error', message: '❌ Tekshirib bo\'lmadi. Qayta urinib ko\'ring.' };
  }
}

function codeFailure(res: ServerPinResult): CodeOutcome {
  if (res.reason === 'reused') {
    return { ok: false, reason: 'reused', message: '⏳ Bu kod hozirgina ishlatilgan. Ilovada yangi kod chiqishini kuting.' };
  }
  if (res.reason === 'locked' || Number(res.wait_s) > 0) {
    return { ok: false, reason: 'locked', waitS: res.wait_s, message: `⛔️ Juda ko'p xato! ${waitText(res.wait_s)} kuting.` };
  }
  if (res.reason === 'offline') {
    return { ok: false, reason: 'offline', message: "📴 Server bilan aloqa yo'q: kodni tekshirib bo'lmadi." };
  }
  return {
    ok: false,
    reason: 'invalid',
    message: `❌ Kod noto'g'ri.${res.attempts_left !== undefined ? ` Yana ${res.attempts_left} ta urinish qoldi.` : ''}`
  };
}

/**
 * PIN'ni tekshirish. users - qurilmadagi xodimlar (bulut yozuvi + kesh), filter - kim bo'lishi mumkin
 * (masalan, faqat tasdiqlay oladigan adminlar), group - kirish oynasidagi guruh.
 */
export async function verifyStaffPin<U extends UserLike>(opts: {
  users: readonly U[] | null | undefined;
  pin: string;
  filter?: (u: U) => boolean;
  mode: 'login' | 'verify';
  group?: PinGroup;
}): Promise<StaffPinOutcome<U>> {
  const list = Array.isArray(opts.users) ? opts.users : [];
  const pin = cleanPin(opts.pin);
  const local = findUserByPin(list as unknown as PinUser[], pin, opts.filter as ((u: PinUser) => boolean) | undefined) as U | undefined;
  const extra = local && opts.mode === 'login' ? extraLoginSteps(local) : null;
  // Qurilmadagi xodim: internetsiz yoki qo'shimcha bosqich kerak emas
  const localOutcome = (user: U): StaffPinOutcome<U> => {
    const needCode = hasTwoFactor(user as never);
    const localCode = hasLocalTwoFactor(user as never);
    if (extra?.passkey) {
      const keys = localPasskeysFor(user);
      if (keys.length === 0 || !passkeySupported()) {
        return {
          ok: false,
          reason: 'offline',
          message: "📴 Internet yo'q: passkey (barmoq izi) shu qurilmada tekshirilmaydi. Internetni ulang."
        };
      }
      return { ok: true, user, source: 'local', needCode, localPasskeys: keys, telegramDeferred: extra.telegram };
    }
    return {
      ok: true,
      user,
      source: 'local',
      needCode,
      checkCode: needCode && !localCode && serverAuthAvailable()
        ? makeServerCodeCheck(pin, opts.mode, opts.group ?? null)
        : undefined,
      telegramDeferred: Boolean(extra?.telegram)
    };
  };
  // Passkey yoki Telegram kodi kerak va internet bor: kirish server orqali (u bosqichlarni so'raydi)
  if (local && !(extra && (extra.passkey || extra.telegram) && serverAuthAvailable())) {
    return localOutcome(local);
  }
  if (!serverAuthAvailable()) {
    return { ok: false, reason: 'wrong', message: "❌ PIN-kod noto'g'ri!" };
  }

  const res = await serverPinCheck({ pin, mode: opts.mode, group: opts.group ?? null });
  // Server javob bermadi (tarmoq): qurilmadagi xodim internetsiz kiradi (kod/passkey - yuqoridagi qoida bo'yicha)
  if (local && res.reason === 'offline') return localOutcome(local);
  const findUser = (id: unknown): U | undefined => {
    const want = String(id ?? '');
    // Kesh yangilangach yozuv qayta bezalgan bo'lishi mumkin: localStorage dan ham qaraymiz
    return list.find(u => idOf(u) === want) || readUsersFromStorage<U>().find(u => idOf(u) === want);
  };
  const step = stepFromServer(res);
  if (res.ok || res.reason === 'need_code' || step) {
    const user = findUser(res.user_id);
    if (!user || (opts.filter && !opts.filter(user))) {
      return { ok: false, reason: 'not_allowed', message: '⛔️ Bu xodim bu amalni tasdiqlay olmaydi.' };
    }
    if (res.ok) return { ok: true, user, source: 'server', needCode: false };
    if (step) return { ok: true, user, source: 'server', needCode: false, step };
    return { ok: true, user, source: 'server', needCode: true, checkCode: makeServerCodeCheck(pin, opts.mode, opts.group ?? null) };
  }
  return failure(res);
}

/** Kirishda (login) qo'shimcha bosqich kerakmi: passkey (admin), Telegram kodi (smena boshida) */
export function extraLoginSteps(user: UserLike | null | undefined, now: number = Date.now()): { passkey: boolean; telegram: boolean } {
  const entry = user ? readVerifierCache()[idOf(user)] : undefined;
  return {
    passkey: passkeyNeeded(user as never),
    telegram: telegramNeeded(user as never, readStaffTgSettings(), Number(entry?.tgUntil) || 0, now)
  };
}

/** Shu saytda ishlaydigan, qurilmada saqlangan passkey ochiq kalitlari (internetsiz kirish uchun) */
export function localPasskeysFor(user: UserLike | null | undefined): PasskeyPublicKey[] {
  const entry = user ? readVerifierCache()[idOf(user)] : undefined;
  return normalizePasskeys(entry?.passkeys).filter(k => rpMatchesHost(k.rpId));
}

function readUsersFromStorage<U>(): U[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem('pos_users') || '[]');
    return Array.isArray(parsed) ? (parsed as U[]) : [];
  } catch {
    return [];
  }
}

function makeServerCodeCheck(pin: string, mode: 'login' | 'verify', group: PinGroup) {
  return async (code: string, kind: CodeKind): Promise<CodeOutcome> => {
    const res = await serverPinCheck({ pin, code, codeKind: kind, mode, group });
    if (res.ok) return { ok: true };
    const step = stepFromServer(res);
    if (step) return { ok: true, step };
    if (res.reason === 'tg_unlinked') {
      const f = failure(res);
      return { ok: false, reason: 'invalid', message: f.ok ? '' : f.message };
    }
    return codeFailure(res);
  };
}

// ---------- keyingi bosqich (passkey, Telegram kodi) ----------
export type StepOutcome =
  | { ok: true; done: true; userId: string; name: string }
  | { ok: true; done: false; step: AuthStep }
  | {
    ok: false;
    reason: 'invalid' | 'expired' | 'locked' | 'wait' | 'offline' | 'error';
    message: string;
    waitS?: number;
    triesLeft?: number;
    resendS?: number;
  };

const PASSKEY_DETAIL: Record<string, string> = {
  signature: "imzo to'g'ri kelmadi",
  counter: 'kalit nusxalangan bo\'lishi mumkin (hisoblagich)',
  origin: 'boshqa saytdan',
  rp: 'boshqa sayt uchun yaratilgan',
  challenge: "so'rov eskirgan",
  user_verification: "barmoq izi / PIN tasdiqlanmadi",
  unknown_key: "bu kalit ro'yxatda yo'q (o'chirilgan bo'lishi mumkin)",
  bad_answer: "javob buzilgan"
};

/**
 * Chiptani davom ettirish. kind: 'passkey' (answer - imzo), 'backup' (zaxira kod), 'telegram' (kod), 'resend'.
 * Server keyingi bosqichni so'rasa - { done: false, step }, hammasi o'tsa - { done: true } (qurilma holati qo'llanadi).
 */
export async function continueAuthStep(step: AuthStep, kind: 'passkey' | 'backup' | 'telegram' | 'resend', answer?: string | AssertionPayload | null): Promise<StepOutcome> {
  let res: unknown;
  try {
    res = await callRpc('pos_auth_step', {
      p_ticket: step.ticket,
      p_kind: kind,
      p_answer: answer === undefined || answer === null ? null : typeof answer === 'string' ? answer : JSON.stringify(answer)
    });
  } catch {
    return { ok: false, reason: 'offline', message: "📴 Server bilan aloqa yo'q. Internetni tekshirib qayta urinib ko'ring." };
  }
  if (!isObject(res)) return { ok: false, reason: 'error', message: "❌ Tekshirib bo'lmadi. Qayta urinib ko'ring." };
  const out = res as unknown as ServerPinResult;
  if (out.device) applyDeviceState(out.device);
  if (out.ok) {
    if (out.user_id !== undefined && out.verifier) saveVerifier(out.user_id, out.verifier);
    return { ok: true, done: true, userId: String(out.user_id ?? step.userId), name: String(out.name || step.name) };
  }
  const next = stepFromServer(out);
  if (next) {
    if (next.kind === 'telegram' && next.telegram?.sent) pingTelegramOutbox();
    return { ok: true, done: false, step: next };
  }
  const left = Number(out.tries_left);
  switch (out.reason) {
    case 'wait':
      return { ok: false, reason: 'wait', resendS: Number(out.resend_s) || 60, message: `⏳ Qayta yuborish ${Number(out.resend_s) || 60} soniyadan keyin.` };
    case 'locked':
      return { ok: false, reason: 'locked', waitS: out.wait_s, message: `⛔️ Juda ko'p xato urinish! ${waitText(out.wait_s)} kuting.` };
    case 'expired':
      return { ok: false, reason: 'expired', message: "⌛ Muddat o'tdi yoki urinishlar tugadi: PIN'ni qayta kiriting." };
    case 'bad_code':
      return {
        ok: false, reason: 'invalid', triesLeft: left, waitS: out.wait_s,
        message: `❌ Kod noto'g'ri.${Number.isFinite(left) ? ` Yana ${left} ta urinish qoldi.` : ''}`
      };
    case 'bad_passkey':
      return {
        ok: false, reason: 'invalid', triesLeft: left, waitS: out.wait_s,
        message: `❌ Passkey tasdiqlanmadi: ${PASSKEY_DETAIL[String(out.detail)] || String(out.detail || 'xato')}.${Number.isFinite(left) ? ` Yana ${left} ta urinish.` : ''}`
      };
    case 'device':
    case 'revoked':
    case 'no_device':
      return { ok: false, reason: 'error', message: '⛔️ Qurilma tasdiqlanmagan yoki bloklangan.' };
    default:
      return { ok: false, reason: 'error', message: "❌ Tekshirib bo'lmadi. Qayta urinib ko'ring." };
  }
}

// ---------- serverdagi xodim sessiyasi ----------
interface PendingLogin {
  userId: string;
  pin: string;
  group: PinGroup;
  code?: string | null;
  codeKind?: CodeKind;
}

let pendingLogin: PendingLogin | null = null;
let onlineHooked = false;

export type ServerLoginResult = 'ok' | 'skipped' | 'offline' | 'wrong' | 'code' | 'locked' | 'error' | 'step' | 'denied';

export interface ServerLoginOutcome {
  result: ServerLoginResult;
  /** result 'step': server passkey yoki Telegram kodini so'radi (App LoginStepModal ko'rsatadi) */
  step?: AuthStep;
  message?: string;
}

/**
 * Qurilmada kirgan xodimni serverga bildirish (orqa fonda). 'wrong' - serverda PIN boshqa
 * (boshqa qurilmada o'zgartirilgan): xodim chiqarilishi kerak, keshi o'chiriladi. 'step' - internetsiz kirgan
 * xodimdan endi Telegram kodi (yoki passkey) so'raladi; 'denied' - qat'iy rejim, Telegram ulanmagan.
 */
export async function ensureServerLogin(args: PendingLogin): Promise<ServerLoginOutcome> {
  if (!isServerSecurityActive()) return { result: 'skipped' };
  hookOnline();
  if (!isOnline()) {
    pendingLogin = args;
    return { result: 'offline' };
  }
  const res = await serverPinCheck({ pin: args.pin, code: args.code, codeKind: args.codeKind, mode: 'login', group: args.group });
  if (res.ok && String(res.user_id) === args.userId) {
    pendingLogin = null;
    const cache = readVerifierCache();
    const next = touchVerifier(cache, args.userId);
    if (next !== cache) writeVerifierCache(next);
    return { result: 'ok' };
  }
  if (res.reason === 'offline') {
    pendingLogin = args;
    return { result: 'offline' };
  }
  pendingLogin = null;
  const step = stepFromServer(res);
  if (step && step.userId === args.userId) return { result: 'step', step };
  if (res.reason === 'tg_unlinked') {
    const f = failure(res);
    return { result: 'denied', message: f.ok ? '' : f.message };
  }
  if (res.ok || res.reason === 'wrong') {
    // Serverda bu PIN boshqa xodimniki yoki noto'g'ri: shu qurilmadagi eski kesh ishlatilmasin
    const cache = readVerifierCache();
    const next = forgetVerifier(cache, args.userId);
    if (next !== cache) {
      writeVerifierCache(next);
      refreshUserVerifiers();
    }
    if (res.ok) await serverLogout();
    return { result: 'wrong' };
  }
  if (res.reason === 'need_code' || res.reason === 'bad_code' || res.reason === 'reused') return { result: 'code' };
  if (res.reason === 'locked') return { result: 'locked' };
  return { result: 'error' };
}

let loginListener: ((outcome: ServerLoginOutcome, args: PendingLogin) => void) | null = null;

/** Internet qaytgach bildirilgan kirish natijasi (App 'wrong' bo'lsa xodimni chiqaradi, 'step' - kod so'raydi) */
export function onDeferredServerLogin(fn: ((outcome: ServerLoginOutcome, args: PendingLogin) => void) | null): void {
  loginListener = fn;
}

function hookOnline(): void {
  if (onlineHooked || typeof window === 'undefined') return;
  onlineHooked = true;
  window.addEventListener('online', () => {
    setTimeout(() => {
      const args = pendingLogin;
      if (!args) return;
      ensureServerLogin(args).then(outcome => {
        if (loginListener) loginListener(outcome, args);
      }).catch(() => {});
    }, 2500);
  });
}

/** Xodim chiqdi: server qurilmani umumiy ruxsatga qaytaradi (maxfiy ma'lumot qurilmadan o'chadi) */
export async function serverLogout(): Promise<void> {
  pendingLogin = null;
  if (!isServerSecurityActive()) return;
  try {
    const res = await callRpc('pos_staff_logout', {});
    if (isObject(res) && res.device) applyDeviceState(res.device);
  } catch {
    // internet yo'q: server sessiyasi 12 soatda o'zi tugaydi, keyingi kirish uni almashtiradi
  }
}

// ---------- qurilma tasdig'i va ro'yxati ----------
/** Tasdiqlanmagan qurilmani Ega yoki admin PIN'i bilan tasdiqlash (shu qurilmaning o'zida) */
export async function approveThisDevice(opts: {
  pin: string;
  code?: string | null;
  codeKind?: CodeKind;
  label?: string;
}): Promise<ServerPinResult> {
  const res = await serverPinCheck({ pin: opts.pin, code: opts.code, codeKind: opts.codeKind, mode: 'approve', label: opts.label || null });
  if (res.ok) syncNow();
  return res;
}

export interface DeviceInfo {
  session: string;
  label: string;
  status: 'pending' | 'trusted' | 'revoked' | string;
  device_key: string | null;
  user_agent: string | null;
  created_at: string | null;
  approved_at: string | null;
  approved_by: string | null;
  last_seen_at: string | null;
  staff: string | null;
  locked: boolean;
  current: boolean;
}

export async function listDevices(): Promise<{ ok: true; devices: DeviceInfo[] } | { ok: false; reason: string }> {
  try {
    const res = await callRpc('pos_device_list', {});
    if (isObject(res) && res.ok === true && Array.isArray(res.devices)) return { ok: true, devices: res.devices as DeviceInfo[] };
    return { ok: false, reason: String((isObject(res) && res.reason) || 'error') };
  } catch {
    return { ok: false, reason: 'offline' };
  }
}

export async function updateDevice(session: string, action: 'approve' | 'revoke' | 'rename' | 'forget', label?: string): Promise<{ ok: boolean; reason?: string }> {
  try {
    const res = await callRpc('pos_device_update', { p_session: session, p_action: action, p_label: label ?? null });
    return isObject(res) ? { ok: res.ok === true, reason: res.reason ? String(res.reason) : undefined } : { ok: false, reason: 'error' };
  } catch {
    return { ok: false, reason: 'offline' };
  }
}

// ---------- kiosklar (supabase/security.sql, 9-bo'lim) ----------
export interface KioskInfo {
  id: string;
  name: string;
  status: 'kiosk' | 'revoked' | string;
  layout: string;
  user_agent: string | null;
  created_at: string | null;
  approved_at: string | null;
  approved_by: string | null;
  last_seen_at: string | null;
  online: boolean;
}

/** "🖥️ Kiosklar" ro'yxati. reason: 'offline' | 'settings_right' | 'missing' (SQL yangilanmagan) */
export async function listKiosks(): Promise<{ ok: true; kiosks: KioskInfo[]; pending: number } | { ok: false; reason: string }> {
  try {
    const res = await callRpc('pos_kiosk_list', {});
    if (isObject(res) && res.ok === true && Array.isArray(res.kiosks)) {
      return { ok: true, kiosks: res.kiosks as KioskInfo[], pending: Number(res.pending) || 0 };
    }
    return { ok: false, reason: String((isObject(res) && res.reason) || 'error') };
  } catch (e) {
    return { ok: false, reason: /could not find the function|schema cache|PGRST202/i.test(String((e as Error)?.message || e)) ? 'missing' : 'offline' };
  }
}

/** Kiosk ekranidagi 6 raqamli kod bilan ulash. reason: 'code' | 'not_found' | 'settings_right' | 'offline' */
export async function pairKiosk(code: string, name: string, layout: string): Promise<{ ok: boolean; reason?: string; name?: string }> {
  try {
    const res = await callRpc('pos_kiosk_pair', { p_code: code, p_label: name, p_layout: layout });
    if (!isObject(res)) return { ok: false, reason: 'error' };
    return { ok: res.ok === true, reason: res.reason ? String(res.reason) : undefined, name: res.name ? String(res.name) : undefined };
  } catch {
    return { ok: false, reason: 'offline' };
  }
}

export async function updateKiosk(
  id: string,
  action: 'rename' | 'layout' | 'revoke' | 'restore' | 'forget',
  opts: { name?: string; layout?: string } = {}
): Promise<{ ok: boolean; reason?: string }> {
  try {
    const res = await callRpc('pos_kiosk_update', { p_id: id, p_action: action, p_label: opts.name ?? null, p_layout: opts.layout ?? null });
    return isObject(res) ? { ok: res.ok === true, reason: res.reason ? String(res.reason) : undefined } : { ok: false, reason: 'error' };
  } catch {
    return { ok: false, reason: 'offline' };
  }
}

/** Yangi PIN bo'shmi (serverdagi barcha xodimlar orasida). null - tekshirib bo'lmadi */
export async function isPinFreeOnServer(pin: string, userId: unknown): Promise<{ available: boolean } | { error: string; waitS?: number } | null> {
  if (!serverAuthAvailable()) return null;
  try {
    const res = await callRpc('pos_pin_available', { p_pin: cleanPin(pin), p_user_id: userId === undefined || userId === null ? null : String(userId) });
    if (!isObject(res)) return null;
    if (res.ok === true) return { available: res.available === true };
    if (res.reason === 'locked') return { error: 'locked', waitS: Number(res.wait_s) || 0 };
    return null;
  } catch {
    return null;
  }
}

// ---------- passkey: internetsiz tekshirish, qo'shish, ro'yxat (security.sql 10-bo'lim) ----------
const PASSKEY_REASON: Record<string, string> = {
  admin_only: "⛔️ Passkey faqat admin uchun.",
  need_2fa: "🔐 Avval ikki bosqichli kirishni (Authenticator) yoqing: passkey qurilmasi yo'qolsa zaxira kod bilan kirasiz.",
  bad_rp: "⛔️ Bu manzilda passkey ishlamaydi (sayt domeni kerak, IP emas).",
  too_many: "⛔️ 10 tadan ko'p passkey qo'shib bo'lmaydi: keraksizini o'chiring.",
  staff_login: "🔑 Server sizni tanimayapti: chiqib, qayta kiring.",
  staff_right: "⛔️ Bu xodimning passkey'larini boshqara olmaysiz.",
  expired: "⌛ Vaqt tugadi: qayta bosing.",
  challenge: "⌛ So'rov eskirdi: qayta bosing.",
  origin: '⛔️ Sayt manzili mos kelmadi.',
  rp: '⛔️ Sayt manzili mos kelmadi.',
  user_verification: "⛔️ Barmoq izi / yuz / qurilma PIN'i tasdiqlanmadi.",
  exists: "ℹ️ Bu passkey allaqachon qo'shilgan.",
  bad_key: "⛔️ Kalit buzilgan yoki qo'llab-quvvatlanmaydi.",
  alg: "⛔️ Bu qurilmaning kalit turi qo'llab-quvvatlanmaydi.",
  bad_answer: "⛔️ Javob buzilgan: qayta urinib ko'ring.",
  not_found: "Passkey topilmadi (allaqachon o'chirilgan).",
  offline: "📴 Server bilan aloqa yo'q. Internetni tekshiring.",
  missing: "⛔️ Supabase'da supabase/security.sql yangilanmagan (10-bo'lim)."
};

export const passkeyReasonText = (reason: unknown): string =>
  PASSKEY_REASON[String(reason)] || "❌ Bajarib bo'lmadi. Qayta urinib ko'ring.";

const rpcFailure = (e: unknown): string =>
  /could not find the function|schema cache|PGRST202/i.test(String((e as Error)?.message || e)) ? 'missing' : 'offline';

async function rpcObject(fn: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  try {
    const res = await callRpc(fn, args);
    return isObject(res) ? res : { ok: false, reason: 'error' };
  } catch (e) {
    return { ok: false, reason: rpcFailure(e) };
  }
}

/** Internetsiz kirish: shu qurilmada yaratilgan challenge bilan barmoq izi va qurilmadagi ochiq kalit */
export async function checkPasskeyLocally(keys: PasskeyPublicKey[]): Promise<{ ok: true } | { ok: false; message: string }> {
  const rpId = currentRpId();
  const allow = keys.filter(k => rpMatchesHost(k.rpId, rpId));
  if (allow.length === 0 || !passkeySupported()) {
    return { ok: false, message: "📴 Bu qurilmada passkey yo'q: internetni ulang." };
  }
  const challenge = new Uint8Array(32);
  globalThis.crypto.getRandomValues(challenge);
  let assertion: AssertionPayload;
  try {
    assertion = await getPasskeyAssertion({ challenge, rpId: allow[0].rpId, allow: allow.filter(k => k.rpId === allow[0].rpId).map(k => k.id) });
  } catch (e) {
    return { ok: false, message: passkeyErrorText(e) };
  }
  const key = allow.find(k => k.id === assertion.id);
  const ok = key ? await verifyAssertionLocally(assertion, key, challenge, window.location.origin) : false;
  return ok ? { ok: true } : { ok: false, message: '❌ Passkey tasdiqlanmadi: imzo to\'g\'ri kelmadi.' };
}

/** Server so'ragan passkey bosqichi: shu saytdagi kalitlar bilan imzo */
export async function signPasskeyStep(step: AuthStep): Promise<{ ok: true; assertion: AssertionPayload } | { ok: false; message: string }> {
  const creds = (step.passkey?.credentials || []).filter(c => rpMatchesHost(c.rpId));
  if (!passkeySupported()) {
    return { ok: false, message: "⛔️ Bu brauzer yoki manzil passkey'ni qo'llamaydi (https sayt kerak). Zaxira kod bilan kiring." };
  }
  if (creds.length === 0) {
    return { ok: false, message: "ℹ️ Bu saytda passkey qo'shilmagan (boshqa manzilda qo'shilgan). Zaxira kod bilan kiring." };
  }
  const rpId = creds[0].rpId;
  try {
    const assertion = await getPasskeyAssertion({
      challenge: step.passkey?.challenge || '',
      rpId,
      allow: creds.filter(c => c.rpId === rpId).map(c => c.id)
    });
    return { ok: true, assertion };
  } catch (e) {
    return { ok: false, message: passkeyErrorText(e) };
  }
}

/** Yangi passkey (admin o'zi, shu qurilmada kirgan): barmoq izi so'raladi */
export async function registerPasskey(label: string, rpName: string): Promise<{ ok: true; passkeys: PasskeyPublicKey[] } | { ok: false; message: string }> {
  if (!passkeySupported()) return { ok: false, message: passkeyReasonText('bad_rp') };
  const begin = await rpcObject('pos_passkey_begin', { p_rp_id: currentRpId(), p_label: label });
  if (begin.ok !== true) return { ok: false, message: passkeyReasonText(begin.reason) };
  let payload: RegistrationPayload;
  try {
    payload = await createPasskey({
      challenge: String(begin.challenge || ''),
      rpId: String(begin.rpId || currentRpId()),
      rpName,
      userId: String(begin.userId || ''),
      userName: String(begin.name || 'admin'),
      exclude: Array.isArray(begin.exclude) ? begin.exclude.map(String) : []
    });
  } catch (e) {
    return { ok: false, message: passkeyErrorText(e) };
  }
  const fin = await rpcObject('pos_passkey_finish', { p_ticket: begin.ticket, p_cred: payload });
  if (fin.ok !== true) return { ok: false, message: passkeyReasonText(fin.reason) };
  return { ok: true, passkeys: normalizePasskeys(fin.passkeys) };
}

export async function listPasskeys(userId: unknown): Promise<{ ok: true; passkeys: PasskeyPublicKey[] } | { ok: false; message: string }> {
  const res = await rpcObject('pos_passkey_list', { p_user_id: String(userId ?? '') });
  return res.ok === true ? { ok: true, passkeys: normalizePasskeys(res.passkeys) } : { ok: false, message: passkeyReasonText(res.reason) };
}

export async function removePasskey(userId: unknown, id: string): Promise<{ ok: true; passkeys: PasskeyPublicKey[] } | { ok: false; message: string }> {
  const res = await rpcObject('pos_passkey_remove', { p_user_id: String(userId ?? ''), p_id: id });
  if (res.ok !== true) return { ok: false, message: passkeyReasonText(res.reason) };
  // Qurilmadagi keshdan ham (internetsiz kirishda o'chirilgan kalit ishlamasin)
  const cache = readVerifierCache();
  const key = String(userId ?? '');
  const entry = cache[key];
  if (entry && Array.isArray(entry.passkeys)) {
    writeVerifierCache({ ...cache, [key]: { ...entry, passkeys: entry.passkeys.filter(k => !(isObject(k) && k.id === id)) } });
  }
  return { ok: true, passkeys: normalizePasskeys(res.passkeys) };
}

// ---------- xodimning Telegram'i (smena kodi) ----------
const TG_REASON: Record<string, string> = {
  staff_right: "⛔️ Bu xodimni boshqarish huquqingiz yo'q.",
  no_bot: "⛔️ Kafe Telegram boti ulanmagan: Tizim sozlamalari → \"📱 Mijoz telefonini tasdiqlash\" → \"🔗 Botni ulash\".",
  not_found: "Telegram ulanmagan edi.",
  offline: "📴 Server bilan aloqa yo'q. Internetni tekshiring.",
  missing: "⛔️ Supabase'da supabase/security.sql yangilanmagan (10-bo'lim)."
};
export const telegramReasonText = (reason: unknown): string => TG_REASON[String(reason)] || "❌ Bajarib bo'lmadi. Qayta urinib ko'ring.";

export async function staffTelegramLink(userId: unknown): Promise<{ ok: true; url: string; bot: string; expiresS: number } | { ok: false; message: string }> {
  const res = await rpcObject('pos_staff_tg_link', { p_user_id: String(userId ?? '') });
  if (res.ok !== true || typeof res.url !== 'string') return { ok: false, message: telegramReasonText(res.reason) };
  return { ok: true, url: res.url, bot: String(res.bot || ''), expiresS: Number(res.expires_s) || 900 };
}

export async function staffTelegramStatus(userId: unknown): Promise<{ ok: true; linked: boolean; tgName: string; linkedAt: number } | { ok: false; message: string }> {
  const res = await rpcObject('pos_staff_tg_status', { p_user_id: String(userId ?? '') });
  if (res.ok !== true) return { ok: false, message: telegramReasonText(res.reason) };
  return { ok: true, linked: res.linked === true, tgName: String(res.tg_name || ''), linkedAt: Number(res.linked_at) || 0 };
}

export async function staffTelegramUnlink(userId: unknown): Promise<{ ok: boolean; message?: string }> {
  const res = await rpcObject('pos_staff_tg_unlink', { p_user_id: String(userId ?? '') });
  return res.ok === true ? { ok: true } : { ok: false, message: telegramReasonText(res.reason) };
}

// ---------- shubhali amallar (server jurnali) ----------
export interface SecurityEvent {
  id: number;
  at: number;
  kind: string;
  level: 'info' | 'warn' | 'alert';
  device: string;
  staff: string;
  subject: string;
  details: Record<string, unknown>;
}

/** Server jurnali (Ega yoki "Jurnal" huquqli admin). reason: 'logs_right' | 'offline' | 'missing' */
export async function fetchSecurityEvents(fromMs: number | null, toMs: number | null): Promise<{ ok: true; events: SecurityEvent[] } | { ok: false; reason: string }> {
  const res = await rpcObject('pos_security_report', { p_from_ms: fromMs, p_to_ms: toMs, p_limit: 500 });
  if (res.ok !== true || !Array.isArray(res.events)) return { ok: false, reason: String(res.reason || 'error') };
  const events = res.events.filter(isObject).map(e => ({
    id: Number(e.id) || 0,
    at: Number(e.at) || 0,
    kind: String(e.kind || ''),
    level: (e.level === 'alert' || e.level === 'warn' ? e.level : 'info') as SecurityEvent['level'],
    device: String(e.device || ''),
    staff: String(e.staff || ''),
    subject: String(e.subject || ''),
    details: isObject(e.details) ? e.details : {}
  }));
  return { ok: true, events };
}
