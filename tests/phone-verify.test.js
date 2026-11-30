// Mijoz telefonini tasdiqlash - telefon tomoni (src/qr/phoneVerify.ts)
import { describe, expect, it } from 'vitest';
import {
  PENDING_TTL_MS,
  PHONE_SESSION_KEY,
  VERIFIED_TTL_MS,
  applyPhoneStatus,
  botSetupUrl,
  explainBotSetup,
  formatPhone,
  maskPhone,
  normalizePhone,
  parsePhoneSession,
  phoneCtx,
  readPhoneSession,
  sessionFromStart,
  telegramStartLink,
  writePhoneSession
} from '../src/qr/phoneVerify.ts';

const ID = '0123456789abcdef0123456789abcdef';
const SECRET = 'ab'.repeat(32);
const NOW = 1_800_000_000_000;

const memoryStorage = () => {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m };
};

describe('raqam', () => {
  it("normallashtirish, ko'rinish va yashirish", () => {
    expect(normalizePhone('998 90 123-45-67')).toBe('+998901234567');
    expect(normalizePhone('+998901234567')).toBe('+998901234567');
    expect(normalizePhone('12')).toBe('');
    expect(formatPhone('998901234567')).toBe('+998 90 123 45 67');
    expect(maskPhone('+998901234567')).toBe('+998 90 *** ** 67');
    expect(maskPhone('+79120001122')).toBe('+791 *** 22');
    expect(maskPhone('')).toBe('');
  });
});

describe('Telegram havolasi', () => {
  it('faqat to\'g\'ri bot nomi va token bilan', () => {
    expect(telegramStartLink('kafe_test_bot', ID)).toBe(`https://t.me/kafe_test_bot?start=${ID}`);
    expect(telegramStartLink('evil.com/x', ID)).toBeNull();
    expect(telegramStartLink('kafe_test_bot', 'abc')).toBeNull();
    expect(telegramStartLink(null, ID)).toBeNull();
  });
});

describe('sessiya', () => {
  it('start javobidan pending sessiya, QR kontekstida hali yo\'q', () => {
    const s = sessionFromStart({ ok: true, id: ID, secret: SECRET, bot: 'kafe_test_bot' }, NOW);
    expect(s).toEqual({ id: ID, secret: SECRET, status: 'pending', bot: 'kafe_test_bot', startedAt: NOW });
    expect(phoneCtx(s)).toEqual({});
    expect(sessionFromStart({ id: 'x', secret: SECRET, bot: 'kafe_test_bot' }, NOW)).toBeNull();
  });

  it("holat: pending -> bound -> verified; o'zgarmasa o'sha obyekt", () => {
    const s = sessionFromStart({ id: ID, secret: SECRET, bot: 'kafe_test_bot' }, NOW);
    expect(applyPhoneStatus(s, { status: 'pending', expiresIn: 800 }, NOW)).toBe(s);
    const bound = applyPhoneStatus(s, { status: 'bound' }, NOW);
    expect(bound.status).toBe('bound');
    const v = applyPhoneStatus(bound, { status: 'verified', phone: '+998901234567', name: 'Ali', verifiedAt: NOW + 5 }, NOW + 10);
    expect(v).toMatchObject({ status: 'verified', phone: '+998901234567', name: 'Ali', verifiedAt: NOW + 5, checkedAt: NOW + 10 });
    expect(phoneCtx(v)).toEqual({ cs: ID, cst: SECRET });
  });

  it("eskirgan yoki tushunarsiz javob - sessiya o'chadi", () => {
    const s = sessionFromStart({ id: ID, secret: SECRET, bot: 'kafe_test_bot' }, NOW);
    expect(applyPhoneStatus(s, { status: 'expired' }, NOW)).toBeNull();
    expect(applyPhoneStatus(s, null, NOW)).toBeNull();
    const v = applyPhoneStatus(s, { status: 'verified', phone: '998901234567' }, NOW);
    expect(applyPhoneStatus(v, { status: 'pending' }, NOW)).toBeNull();
    expect(applyPhoneStatus(s, { status: 'verified', phone: 'x' }, NOW)).toBeNull();
  });

  it('saqlash va o\'qish: pending 15 daqiqa, tasdiqlangan 180 kun', () => {
    const st = memoryStorage();
    const s = sessionFromStart({ id: ID, secret: SECRET, bot: 'kafe_test_bot' }, NOW);
    writePhoneSession(s, st);
    expect(readPhoneSession(st, NOW + 1000)).toEqual(s);
    expect(readPhoneSession(st, NOW + PENDING_TTL_MS + 1)).toBeNull();

    const v = applyPhoneStatus(s, { status: 'verified', phone: '+998901234567', name: 'Ali' }, NOW);
    writePhoneSession(v, st);
    expect(readPhoneSession(st, NOW + 30 * 86400000)).toMatchObject({ status: 'verified', phone: '+998901234567' });
    expect(readPhoneSession(st, NOW + VERIFIED_TTL_MS + 1)).toBeNull();

    writePhoneSession(null, st);
    expect(st.m.has(PHONE_SESSION_KEY)).toBe(false);
  });

  it("buzilgan yozuv o'qilmaydi", () => {
    expect(parsePhoneSession({ id: ID, secret: 'short', status: 'verified', phone: '+998901234567' }, NOW)).toBeNull();
    expect(parsePhoneSession({ id: ID, secret: SECRET, status: 'hacked', bot: 'kafe_test_bot', startedAt: NOW }, NOW)).toBeNull();
    expect(parsePhoneSession({ id: ID, secret: SECRET, status: 'verified', startedAt: NOW }, NOW)).toBeNull();
    const st = memoryStorage();
    st.setItem(PHONE_SESSION_KEY, '{oops');
    expect(readPhoneSession(st, NOW)).toBeNull();
    expect(readPhoneSession(null, NOW)).toBeNull();
  });
});

describe('admin: botni tekshirish', () => {
  it('setup manzili', () => {
    expect(botSetupUrl('https://abc.supabase.co/')).toBe('https://abc.supabase.co/functions/v1/telegram-bot?setup=1');
    expect(botSetupUrl('')).toBeNull();
    expect(botSetupUrl('javascript:alert(1)')).toBeNull();
  });

  it('javob matni', () => {
    expect(explainBotSetup(200, { ok: true, bot: 'kafe_test_bot', message: '✅ Bot ulandi: @kafe_test_bot.' }))
      .toMatchObject({ ok: true, tone: 'green', bot: 'kafe_test_bot' });
    expect(explainBotSetup(200, { ok: true, bot: 'kafe_test_bot', message: '✅ Bot ulandi. ⚠️ sinab bo\'lmadi' }).tone).toBe('amber');
    expect(explainBotSetup(200, { ok: false, error: 'jwt_on', message: '⚠️ JWT' }).tone).toBe('amber');
    expect(explainBotSetup(200, { ok: false, error: 'no_token', message: '⛔ token' })).toMatchObject({ ok: false, tone: 'red' });
    expect(explainBotSetup(404, null).text).toContain('topilmadi');
    expect(explainBotSetup(401, null).text).toContain('JWT');
    expect(explainBotSetup(500, 'x').ok).toBe(false);
  });
});
