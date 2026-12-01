// Kiosk (6-bosqich, 4-qadam): src/kiosk/kioskLogic.ts, kioskText.ts, kitchenFlow (kitchenHold), utils/kioskOrder.ts
import { describe, it, expect } from 'vitest';
import {
  normalizeKioskSettings, DEFAULT_KIOSK_SETTINGS, pickLayout, normalizeLayout, idleState, receiptScreenSeconds,
  newKioskToken, isKioskToken, kioskPageUrl, kioskReceiptUrl, parseReceiptParams, kioskOrderPayload,
  receiptStageOf, isLiveReceiptStage, isKioskOnline, cleanPairCode, formatPairCode, KIOSK_LANGS
} from '../src/kiosk/kioskLogic';
import { KIOSK_TEXT, kt, kioskMoney } from '../src/kiosk/kioskText';
import { addToCart } from '../src/app/appLogic';
import {
  isKitchenHeld, isKitchenVisible, keepInKitchenOnPayment, kitchenSummary, cancelWholeOrder, markLinesReady
} from '../src/utils/kitchenFlow';
import { kioskInfoOf, kioskPlaceLabel } from '../src/utils/kioskOrder';
import { KV_KEYS } from '../src/sync/config';

describe('kiosk sozlamalari', () => {
  it('standart: to\'lovdan keyin oshxonaga, 60 + 15 s, uch til', () => {
    expect(normalizeKioskSettings(undefined)).toEqual(DEFAULT_KIOSK_SETTINGS);
    expect(normalizeKioskSettings({})).toMatchObject({ kitchen: 'after_payment', idleSec: 60, warnSec: 15, langs: ['uz', 'ru', 'en'], askPlace: true });
  });
  it('chegaralar server bilan bir xil (kiosk.sql -> kiosk_settings)', () => {
    const s = normalizeKioskSettings({ kitchen: 'immediate', idleSec: 5, warnSec: 500, langs: ['en', 'xx', 'ru', 'en'], askPlace: false, welcome: '  Salom  ' });
    expect(s).toEqual({ kitchen: 'immediate', idleSec: 30, warnSec: 60, langs: ['ru', 'en'], askPlace: false, welcome: 'Salom' });
    expect(normalizeKioskSettings({ kitchen: 'boshqa', idleSec: '90', langs: [] })).toMatchObject({ kitchen: 'after_payment', idleSec: 60, langs: ['uz', 'ru', 'en'] });
    expect(normalizeKioskSettings({ welcome: 'x'.repeat(200) }).welcome).toHaveLength(80);
  });
  it('sozlama bulut orqali (KV)', () => {
    expect(KV_KEYS).toContain('pos_kiosk_settings');
  });
});

describe('ekran uslubi', () => {
  it('o\'lcham va yo\'nalishdan', () => {
    expect(pickLayout(1920, 1080)).toBe('landscape');
    expect(pickLayout(1366, 768)).toBe('landscape');
    expect(pickLayout(1080, 1920)).toBe('portrait');
    expect(pickLayout(1024, 768)).toBe('tablet');
    expect(pickLayout(820, 1180)).toBe('tablet');
    expect(pickLayout(390, 844)).toBe('tablet');
  });
  it('admin majburan belgilasa - o\'sha', () => {
    expect(pickLayout(1920, 1080, 'portrait')).toBe('portrait');
    expect(pickLayout(390, 844, 'landscape')).toBe('landscape');
    expect(pickLayout(1920, 1080, 'nimadir')).toBe('landscape');
    expect(normalizeLayout('tablet')).toBe('tablet');
    expect(normalizeLayout(null)).toBe('auto');
  });
});

describe('harakatsizlik taymeri (60 + 15 s)', () => {
  const t0 = 1_000_000;
  it('bosqichlar', () => {
    expect(idleState(t0, t0, 60, 15)).toEqual({ phase: 'active', secondsLeft: 60 });
    expect(idleState(t0, t0 + 59_500, 60, 15)).toEqual({ phase: 'active', secondsLeft: 1 });
    expect(idleState(t0, t0 + 60_000, 60, 15)).toEqual({ phase: 'warn', secondsLeft: 15 });
    expect(idleState(t0, t0 + 74_100, 60, 15)).toEqual({ phase: 'warn', secondsLeft: 1 });
    expect(idleState(t0, t0 + 75_000, 60, 15)).toEqual({ phase: 'reset', secondsLeft: 0 });
  });
  it('soat orqaga ketsa ham buzilmaydi', () => {
    expect(idleState(t0, t0 - 5000, 60, 15).phase).toBe('active');
  });
  it('chek ekrani ko\'pi bilan 30 s', () => {
    expect(receiptScreenSeconds(60)).toBe(30);
    expect(receiptScreenSeconds(300)).toBe(30);
    expect(receiptScreenSeconds(30)).toBe(15);
  });
});

describe('kiosk kaliti va havolalar', () => {
  it('kalit 64 hex', () => {
    const t = newKioskToken();
    expect(isKioskToken(t)).toBe(true);
    expect(newKioskToken()).not.toBe(t);
    expect(newKioskToken(b => b.fill(255))).toBe('f'.repeat(64));
    expect(isKioskToken('abc')).toBe(false);
    expect(isKioskToken('A'.repeat(64))).toBe(false);
  });
  it('sahifa va raqamli chek havolasi', () => {
    expect(kioskPageUrl('https://kafe.uz/')).toBe('https://kafe.uz/?kiosk=1');
    expect(kioskPageUrl('https://kafe.uz/?app=1#x')).toBe('https://kafe.uz/?kiosk=1');
    const url = kioskReceiptUrl('https://kafe.uz/', 'kiosk_1764572400000_a1b2c3', 'f'.repeat(24), 'ru');
    expect(url).toBe(`https://kafe.uz/?receipt=kiosk_1764572400000_a1b2c3&k=${'f'.repeat(24)}&l=ru`);
    expect(parseReceiptParams(new URL(url).search)).toEqual({ id: 'kiosk_1764572400000_a1b2c3', key: 'f'.repeat(24), lang: 'ru' });
    expect(parseReceiptParams(`?receipt=kiosk_1764572400000_a1b2c3&k=${'0'.repeat(24)}`).lang).toBe('uz');
    expect(parseReceiptParams('?receipt=o1&k=x')).toBeNull();
    expect(parseReceiptParams(`?receipt=kiosk_1_a1b2c3&k=${'0'.repeat(24)}`)).toBeNull();
  });
  it('ulash kodi', () => {
    expect(cleanPairCode(' 123-456 7')).toBe('123456');
    expect(formatPairCode('123456')).toBe('123 456');
    expect(formatPairCode('12')).toBe('12');
  });
  it('onlayn: oxirgi 2 daqiqa', () => {
    const now = Date.UTC(2026, 11, 1, 7, 0);
    expect(isKioskOnline(new Date(now - 60_000).toISOString(), now)).toBe(true);
    expect(isKioskOnline(new Date(now - 180_000).toISOString(), now)).toBe(false);
    expect(isKioskOnline(null, now)).toBe(false);
  });
});

describe('buyurtma', () => {
  const burger = { id: 'km1', name: 'Burger', price: 25000 };
  const kola = { id: 'km2', name: 'Kola', variants: [{ name: '0.5 l', price: 8000 }, { name: '1 l', price: 12000 }] };
  it('serverga faqat id, porsiya, soni (narx va izoh yo\'q)', () => {
    let cart = addToCart([], burger, 0, 2);
    cart = addToCart(cart, kola, 1, 1);
    const { items, ctx } = kioskOrderPayload(cart, 'away', 'ru');
    expect(items).toEqual([
      { menu_id: 'km1', variant_name: '', quantity: 2 },
      { menu_id: 'km2', variant_name: '1 l', quantity: 1 }
    ]);
    expect(ctx).toEqual({ place: 'away', lang: 'ru' });
    expect(kioskOrderPayload(cart, 'boshqa', 'xx').ctx).toEqual({ place: 'here', lang: 'uz' });
  });
  it('chek holati', () => {
    expect(receiptStageOf('pay')).toBe('pay');
    expect(receiptStageOf('x')).toBe('cooking');
    expect(isLiveReceiptStage('ready')).toBe(true);
    expect(isLiveReceiptStage('done')).toBe(false);
  });
});

describe('matnlar (uch til)', () => {
  it('har bir matn uch tilda', () => {
    Object.entries(KIOSK_TEXT).forEach(([key, entry]) => {
      KIOSK_LANGS.forEach(l => {
        expect(typeof entry[l] === 'string' && entry[l].trim().length > 0, `${key}.${l}`).toBe(true);
      });
      const vars = (s) => (s.match(/\{\w+\}/g) || []).sort().join(',');
      expect(vars(entry.ru), `${key} ru o'zgaruvchilari`).toBe(vars(entry.uz));
      expect(vars(entry.en), `${key} en o'zgaruvchilari`).toBe(vars(entry.uz));
    });
  });
  it('o\'zgaruvchi va pul', () => {
    expect(kt('ru', 'pcs', { n: 3 })).toBe('3 шт.');
    expect(kt('uz', 'closesIn', { n: 20 })).toBe('Ekran 20 soniyada yopiladi');
    expect(kioskMoney(1234567, 'uz')).toBe("1 234 567 so'm");
    expect(kioskMoney(25000, 'ru')).toBe('25 000 сум');
    expect(kioskMoney(-500, 'en')).toBe('-500 sum');
  });
});

describe('oshxona: "Kassada to\'layman" (kitchenHold)', () => {
  const NOW = 1_764_572_400_000;
  const held = {
    id: 'kiosk_1764572400000_a1b2c3',
    table: 'Olib ketish',
    status: 'Yangi',
    createdAt: NOW,
    kitchenHold: true,
    kiosk: { id: 'u1', name: 'Kirish', place: 'away', number: 7, receiptKey: 'x' },
    items: [
      { cartItemId: 'k1_1', id: 'km1', name: 'Burger', price: 25000, quantity: 2, sentQty: 2, kitchenDoneQty: 0, servedQty: 0, kitchenSentAt: NOW },
      { cartItemId: 'k1_2', id: 'km2', name: 'Kola', price: 8000, quantity: 1, sentQty: 1, kitchenDoneQty: 0, servedQty: 0, kitchenSentAt: NOW }
    ]
  };
  it('to\'lanmaguncha oshxona ko\'rmaydi', () => {
    expect(isKitchenHeld(held)).toBe(true);
    expect(isKitchenVisible(held, NOW)).toBe(false);
    expect(isKitchenVisible({ ...held, kitchenHold: false }, NOW)).toBe(true);
    // to'langan (eski versiyadagi kassa belgini olib tashlamagan bo'lsa ham) - oshxonada
    expect(isKitchenHeld({ ...held, status: "To'langan", kitchenOpen: true })).toBe(false);
    expect(isKitchenVisible({ ...held, status: "To'langan", kitchenOpen: true }, NOW)).toBe(true);
  });
  it('kassa to\'lovni olsa - oshxonaga o\'tadi, taymer to\'lov vaqtidan', () => {
    const pay = keepInKitchenOnPayment(held, NOW + 300_000);
    expect(pay).toMatchObject({ kitchenOpen: true, kitchenHold: false, kitchenReleasedAt: NOW + 300_000, kitchenRoundAt: NOW + 300_000 });
    expect(pay.items.every(it => it.kitchenSentAt === NOW + 300_000)).toBe(true);
    const paid = { ...held, ...pay, status: "To'langan" };
    expect(isKitchenVisible(paid, NOW + 300_000)).toBe(true);
    expect(kitchenSummary(paid).pending).toBe(3);
  });
  it('oddiy chek avvalgidek', () => {
    const normal = { ...held, kitchenHold: undefined };
    const pay = keepInKitchenOnPayment(normal, NOW);
    expect(pay.kitchenOpen).toBe(true);
    expect('kitchenHold' in pay).toBe(false);
    expect(pay.items[0].kitchenSentAt).toBe(NOW);
    expect(keepInKitchenOnPayment({ ...normal, status: 'Tayyor' }, NOW)).toEqual({});
  });
  it('to\'lanmagan kiosk chekini bekor qilsa oshxonaga xabar bormaydi', () => {
    const c = cancelWholeOrder(held, { by: 'Kassir', reason: 'Mijoz kelmadi', now: NOW });
    expect(c.status).toBe('Bekor qilindi');
    expect(c.kitchenCancellations || []).toHaveLength(0);
    expect(isKitchenVisible(c, NOW)).toBe(false);
  });
  it('"Darhol" rejimi: oshxona darhol ko\'radi va tayyor qiladi', () => {
    const now = { ...held, kitchenHold: undefined };
    expect(isKitchenVisible(now, NOW)).toBe(true);
    expect(markLinesReady(now, null, NOW).completed).toBe(true);
  });
  it('xodim ekrani uchun kiosk belgisi', () => {
    expect(kioskInfoOf(held)).toEqual({ name: 'Kirish', place: 'away', number: 7 });
    expect(kioskInfoOf({ id: 'o1' })).toBeNull();
    expect(kioskInfoOf({ kiosk: { place: 'x' } })).toEqual({ name: 'Kiosk', place: 'here', number: 0 });
    expect(kioskPlaceLabel('away')).toContain('Olib ketadi');
  });
});
