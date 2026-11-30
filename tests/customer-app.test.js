// Mijoz ilovasi (6-bosqich, 3-qadam, 2-qism): src/app/appLogic.ts, src/utils/bookings.ts, cafeTime.ts, customerTier.ts
import { describe, it, expect } from 'vitest';
import {
  addToCart, setLineQty, cartCount, cartSubtotal, parseCart, reconcileCart, cartToRequestItems, qtyInCart,
  popularItems, filterMenu, menuCategories, pickupSlots, bookingDays, bookingTimes, validateBooking,
  distanceMeters, formatDistance, travelHint, mapLinks, telHref, requestStage, mergeHistory, liveRequestIds,
  MAX_LINE_QTY
} from '../src/app/appLogic';
import { cafeParts, cafeMs, isOpenAtMinutes, dayLabel, hoursLabel, addDays } from '../src/utils/cafeTime';
import {
  applyBookingAction, splitBookingsForStaff, reservationFromBooking, isActiveBooking, bookingCustomerLabel
} from '../src/utils/bookings';
import { getCustomerTierInfo, nextCustomerTier, estimateCashback } from '../src/utils/customerTier';

const osh = { id: 'm1', name: 'Osh', category: 'Issiq', price: 35000 };
const choy = { id: 'm2', name: 'Choy', category: 'Ichimlik', variants: [{ name: 'Kichik', price: 3000 }, { name: 'Katta', price: 5000 }] };
const somsa = { id: 'm3', name: 'Somsa', category: 'Issiq', variants: [{ name: '1 dona', price: 8000 }] };
// 2026-12-01 12:00 Toshkent = 07:00 UTC
const NOON = Date.UTC(2026, 11, 1, 7, 0);

describe('kafe vaqti (Toshkent)', () => {
  it('UTC+5 bo\'yicha sana va soat', () => {
    expect(cafeParts(NOON)).toMatchObject({ date: '2026-12-01', hhmm: '12:00', minutes: 720 });
    expect(cafeParts(Date.UTC(2026, 11, 1, 20, 30)).date).toBe('2026-12-02'); // 01:30 keyingi kun
    expect(cafeMs('2026-12-01', '12:00')).toBe(NOON);
    expect(Number.isNaN(cafeMs('2026-02-31', '12:00'))).toBe(true);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
  it('ish vaqti, tungi ish vaqti', () => {
    const day = { hoursFrom: '09:00', hoursTo: '23:00' };
    expect(isOpenAtMinutes(8 * 60 + 59, day)).toBe(false);
    expect(isOpenAtMinutes(9 * 60, day)).toBe(true);
    expect(isOpenAtMinutes(23 * 60, day)).toBe(false);
    const night = { hoursFrom: '18:00', hoursTo: '02:00' };
    expect(isOpenAtMinutes(23 * 60, night)).toBe(true);
    expect(isOpenAtMinutes(60, night)).toBe(true);
    expect(isOpenAtMinutes(12 * 60, night)).toBe(false);
    expect(isOpenAtMinutes(3 * 60, {})).toBe(true);
    expect(hoursLabel(day)).toBe('09:00 – 23:00');
    expect(hoursLabel({ hoursFrom: '10:00' })).toBe('');
  });
  it('kun nomi', () => {
    expect(dayLabel('2026-12-01', NOON)).toBe('Bugun');
    expect(dayLabel('2026-12-02', NOON)).toBe('Ertaga');
    expect(dayLabel('2026-12-04', NOON)).toBe('Ju, 4-dek');
  });
});

describe('savatcha', () => {
  it('qo\'shish: bir xil taom, porsiya va izoh birlashadi', () => {
    let cart = addToCart([], osh, 0, 2);
    cart = addToCart(cart, osh, 0, 1);
    cart = addToCart(cart, osh, 0, 1, 'Piyozsiz');
    cart = addToCart(cart, choy, 1, 1);
    expect(cart).toHaveLength(3);
    expect(cart[0]).toMatchObject({ menuId: 'm1', quantity: 3, variantName: '', price: 35000, name: 'Osh' });
    expect(cart[2]).toMatchObject({ name: 'Choy (Katta)', variantName: 'Katta', price: 5000 });
    expect(cartCount(cart)).toBe(5);
    expect(cartSubtotal(cart)).toBe(4 * 35000 + 5000);
    expect(qtyInCart(cart, 'm1')).toBe(4);
  });
  it('porsiya chegarasi va o\'chirish', () => {
    let cart = addToCart([], osh, 0, 50);
    expect(cart[0].quantity).toBe(MAX_LINE_QTY);
    cart = setLineQty(cart, cart[0].key, 0);
    expect(cart).toEqual([]);
  });
  it('bitta porsiyali taom: porsiya nomi serverga boradi, narx bormaydi', () => {
    const cart = addToCart([], somsa, 0, 1);
    expect(cart[0].name).toBe('Somsa');
    expect(cartToRequestItems(cart)).toEqual([{ menu_id: 'm3', variant_name: '1 dona', quantity: 1, note: '' }]);
  });
  it('menyuga moslash: narx yangilanadi, sotuvdan olingan taom chiqadi', () => {
    const cart = addToCart(addToCart([], osh, 0, 1), choy, 0, 1);
    const menu = [{ ...osh, price: 40000 }, { ...choy, is_available: false }];
    const res = reconcileCart(cart, menu);
    expect(res.changed).toBe(true);
    expect(res.removed).toEqual(['Choy (Kichik)']);
    expect(res.cart).toHaveLength(1);
    expect(res.cart[0].price).toBe(40000);
    expect(reconcileCart(res.cart, menu).changed).toBe(false);
  });
  it('buzilgan saqlangan savat', () => {
    expect(parseCart('x')).toEqual([]);
    expect(parseCart([{ key: 'a', menuId: 'm1', price: -5, quantity: 99 }, { foo: 1 }, null])).toEqual([
      { key: 'a', menuId: 'm1', name: 'Taom', baseName: 'Taom', variantName: '', price: 0, quantity: MAX_LINE_QTY, note: '' }
    ]);
  });
});

describe('menyu', () => {
  const menu = [osh, choy, somsa, { id: 'm4', name: 'Tugagan', is_available: false, category: 'Issiq' }];
  it('ommabop: server tartibi, kam bo\'lsa menyudan', () => {
    expect(popularItems(menu, ['m3', 'm4', 'xx'], 3).map(m => m.id)).toEqual(['m3', 'm1', 'm2']);
  });
  it('qidiruv va toifa', () => {
    expect(filterMenu(menu, { category: 'Issiq' }).map(m => m.id)).toEqual(['m1', 'm3']);
    expect(filterMenu(menu, { query: 'cho' }).map(m => m.id)).toEqual(['m2']);
    expect(menuCategories(['Ichimlik', { name: 'Salat' }], menu)).toEqual(['Ichimlik', 'Issiq']);
  });
});

describe('olib ketish vaqti va bron', () => {
  it('olib ketish: tayyorlanish vaqtidan keyin, 15 daqiqa qadam, ish vaqti ichida', () => {
    const slots = pickupSlots(NOON, 20, { hoursFrom: '09:00', hoursTo: '13:00' });
    expect(slots).toEqual(['12:30', '12:45']);
    expect(pickupSlots(NOON, 20, null).length).toBe(24);
  });
  it('bron kunlari va soatlari', () => {
    expect(bookingDays(NOON, 3)).toEqual([
      { date: '2026-12-01', label: 'Bugun' }, { date: '2026-12-02', label: 'Ertaga' }, { date: '2026-12-03', label: 'Pa, 3-dek' }
    ]);
    const today = bookingTimes('2026-12-01', NOON, { hoursFrom: '09:00', hoursTo: '14:00' });
    expect(today).toEqual(['12:30', '13:00', '13:30']);
    expect(bookingTimes('2026-12-02', NOON, null)[0]).toBe('08:00');
  });
  it('bron tekshiruvi', () => {
    const s = { bookingDays: 7, maxGuests: 10 };
    expect(validateBooking({ date: '2026-12-02', time: '19:00', guests: 4 }, NOON, s)).toBe('');
    expect(validateBooking({ date: '2026-12-01', time: '12:10', guests: 4 }, NOON, s)).toMatch(/30 daqiqa/);
    expect(validateBooking({ date: '2026-12-20', time: '19:00', guests: 4 }, NOON, s)).toMatch(/7 kun/);
    expect(validateBooking({ date: '2026-12-02', time: '19:00', guests: 11 }, NOON, s)).toMatch(/10 gacha/);
    expect(validateBooking({ date: '2026-12-02', time: '08:00', guests: 2 }, NOON, s, { hoursFrom: '09:00', hoursTo: '23:00' })).toMatch(/yopiq/);
    expect(validateBooking({ date: '', time: '19:00', guests: 2 }, NOON, s)).toMatch(/tanlang/);
  });
});

describe('joylashuv', () => {
  it('masofa va yo\'l vaqti', () => {
    const d = distanceMeters({ lat: 41.3111, lng: 69.2797 }, { lat: 41.3111, lng: 69.2917 });
    expect(Math.round(d / 10)).toBe(100); // ~1 km
    expect(formatDistance(347)).toBe('350 m');
    expect(formatDistance(2430)).toBe('2,4 km');
    expect(formatDistance(23400)).toBe('23 km');
    expect(travelHint(800)).toMatch(/piyoda ~10/);
    expect(travelHint(5000)).toMatch(/mashinada/);
  });
  it('xarita va telefon havolalari faqat raqamdan', () => {
    expect(mapLinks({ lat: 41.3, lng: 69.24 }).google).toBe('https://www.google.com/maps/search/?api=1&query=41.300000,69.240000');
    expect(mapLinks({ lat: 'javascript:alert(1)', lng: 1 })).toBeNull();
    expect(mapLinks({ lat: 100, lng: 1 })).toBeNull();
    expect(telHref('+998 71 200-00-00')).toBe('tel:+998712000000');
    expect(telHref('javascript:alert(1)')).toBe('');
  });
});

describe('buyurtma holati va tarix', () => {
  it('bosqichlar', () => {
    expect(requestStage({ status: 'pending' })).toBe('pending');
    expect(requestStage({ status: 'rejected' })).toBe('rejected');
    expect(requestStage({ status: 'accepted', orderStatus: 'Yangi' })).toBe('cooking');
    expect(requestStage({ status: 'accepted', orderStatus: 'Tayyor' })).toBe('ready');
    expect(requestStage({ status: 'accepted', orderStatus: 'Yetkazildi' })).toBe('served');
    expect(requestStage({ status: 'accepted', orderStatus: "To'langan", closed: true })).toBe('done');
    expect(requestStage({ status: 'accepted', orderStatus: 'Bekor qilindi' })).toBe('cancelled');
  });
  it('tarix: so\'rov va unga bog\'langan chek bir marta, bonus bilan; jonli holat ustun', () => {
    const history = {
      requests: [
        { id: 'app_1', source: 'app', createdAt: 300, items: [{ name: 'Osh', quantity: 2, price: 35000 }], subTotal: 70000, status: 'accepted',
          pickup: { asap: false, time: '13:30' }, order: { id: 'o1', status: "To'langan", closed: true, takeawayNo: 4, total: 70000 } },
        { id: 'app_2', source: 'app', createdAt: 500, items: [{ name: 'Choy', quantity: 1, price: 5000 }], subTotal: 5000, status: 'pending' },
        { id: 'qr_1', source: 'qr', table: '5-Stol', createdAt: 200, items: [{ name: 'Somsa', quantity: 1, price: 8000 }], subTotal: 8000, status: 'accepted',
          order: { id: 'o2', status: 'Yangi', closed: false } }
      ],
      orders: [
        { id: 'o1', closedAt: 400, total: 70000, earnedBonus: 3500, items: [] },
        { id: 'o9', table: '2-Stol', closedAt: 100, total: 120000, earnedBonus: 6000, items: [{ name: 'Kabob', quantity: 3, price: 40000 }] }
      ]
    };
    const list = mergeHistory(history, { app_2: { status: 'accepted', orderStatus: 'Tayyor', closed: false } });
    expect(list.map(e => e.id)).toEqual(['app_2', 'app_1', 'qr_1', 'o:o9']);
    expect(list[0]).toMatchObject({ stage: 'ready', live: true, kind: 'app' });
    expect(list[1]).toMatchObject({ title: '🛍️ Olib ketish #4', bonus: 3500, stage: 'done', pickupTime: '13:30', live: false, total: 70000 });
    expect(list[2]).toMatchObject({ kind: 'qr', title: '🪑 5-Stol (QR-menyu)', total: 8000, stage: 'cooking' });
    expect(list[3]).toMatchObject({ kind: 'visit', title: '🍽️ 2-Stol', total: 120000, bonus: 6000 });
    expect(liveRequestIds(list)).toEqual(['app_2', 'qr_1']);
    expect(mergeHistory(null)).toEqual([]);
  });
});

describe('bron (xodim tomoni)', () => {
  const base = {
    id: 'bk1', date: '2026-12-01', time: '19:00', at: cafeMs('2026-12-01', '19:00'), guests: 4, status: 'pending',
    customer: { name: 'Vali', phoneMasked: '+998 93 *** ** 33', ref: 'abc' }
  };
  it('tasdiqlash, stol, rad etish', () => {
    const c = applyBookingAction(base, 'confirm', { by: 'Kassir', table: '5-Stol', nowMs: NOON });
    expect(c).toMatchObject({ status: 'confirmed', table: '5-Stol', handledBy: 'Kassir', handledAt: NOON });
    expect(applyBookingAction(c, 'reject')).toBeNull(); // tasdiqlangan bron rad etilmaydi (bekor qilinadi)
    expect(applyBookingAction(c, 'cancel', { reply: 'Kafe yopiq', nowMs: NOON })).toMatchObject({ status: 'cancelled', cancelledBy: 'staff', reply: 'Kafe yopiq' });
    expect(applyBookingAction({ ...base, status: 'cancelled' }, 'confirm')).toBeNull(); // mijoz bekor qilgan
    expect(applyBookingAction(base, 'reject', { reply: 'Joy yo\'q' })).toMatchObject({ status: 'rejected', reply: "Joy yo'q" });
  });
  it('panel: kutilayotgan, bugungi, keyingi', () => {
    const list = [
      base,
      { ...base, id: 'bk2', status: 'confirmed' },
      { ...base, id: 'bk3', status: 'confirmed', date: '2026-12-03', at: cafeMs('2026-12-03', '12:00') },
      { ...base, id: 'bk4', status: 'confirmed', at: NOON - 5 * 3600000 }, // eskirgan
      { ...base, id: 'bk5', status: 'cancelled' }
    ];
    const s = splitBookingsForStaff(list, NOON);
    expect(s.pending.map(b => b.id)).toEqual(['bk1']);
    expect(s.today.map(b => b.id)).toEqual(['bk2']);
    expect(s.upcoming.map(b => b.id)).toEqual(['bk3']);
    expect(isActiveBooking(list[3], NOON)).toBe(false);
  });
  it('stollar xaritasiga: yashirin raqam bilan', () => {
    expect(reservationFromBooking({ ...base, status: 'confirmed', table: '5-Stol' })).toMatchObject({
      table: '5-Stol', customerName: 'Vali', customerPhone: '+998 93 *** ** 33', time: '19:00', guestsCount: 4, source: 'app', bookingId: 'bk1'
    });
    expect(reservationFromBooking(base)).toBeNull();
    expect(bookingCustomerLabel(base)).toBe('Vali, +998 93 *** ** 33');
  });
});

describe('mijoz darajasi (bonus)', () => {
  it('kassa bilan bir xil chegaralar', () => {
    expect(getCustomerTierInfo(0).percent).toBe(5);
    expect(getCustomerTierInfo(1000000).percent).toBe(7);
    expect(getCustomerTierInfo(3000000).tierName).toBe('🥇 Oltin VIP');
    expect(nextCustomerTier(640000)).toEqual({ tierName: '🥈 Kumush', percent: 7, need: 360000 });
    expect(nextCustomerTier(5000000)).toBeNull();
    expect(estimateCashback(70000, 1200000)).toBe(4900);
  });
});

describe('ilova sozlamalari (admin)', async () => {
  const { normalizeAppSettings, normalizeCafeInfo, customerAppUrl, DEFAULT_APP_SETTINGS } = await import('../src/app/appSettings');
  it('standart: buyurtma va bron o\'chiq; chegaralar', () => {
    expect(normalizeAppSettings(null)).toEqual({ ...DEFAULT_APP_SETTINGS });
    expect(normalizeAppSettings({ orders: 'true', bookings: true, radiusKm: -5, maxGuests: 500, bookingDays: 3.6, prepMinutes: 1 }))
      .toEqual({ orders: false, bookings: true, radiusKm: 0, bookingDays: 4, maxGuests: 100, prepMinutes: 5 });
  });
  it('kafe ma\'lumoti: begona belgi va noto\'g\'ri joylashuv tashlanadi', () => {
    const i = normalizeCafeInfo({ address: '  Chilonzor  ', phone: '+998 71 200-00-00<b>', hoursFrom: '9:00', hoursTo: '23:00', lat: 41.3111234567, lng: 'x' });
    expect(i).toMatchObject({ address: 'Chilonzor', phone: '+998 71 200-00-00', hoursFrom: null, hoursTo: '23:00', lat: null, lng: null });
    expect(normalizeCafeInfo({ lat: 41.3111234567, lng: 69.2405 })).toMatchObject({ lat: 41.311123, lng: 69.2405 });
  });
  it('ilova havolasi', () => {
    expect(customerAppUrl('https://kafe.vercel.app/')).toBe('https://kafe.vercel.app/?app=1');
  });
});
