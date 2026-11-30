// Promo-kod va kupon qoidalari (src/utils/promo.ts), summa - calcOrderTotals.
// Ishga tushirish: npm test (yoki npm run test:promo)
import assert from 'node:assert/strict';
import { test } from 'vitest';
import * as pr from '../src/utils/promo';
import { calcOrderTotals } from '../src/utils/orderTotals';

// 2026-12-02, chorshanba, 13:30 (mahalliy vaqt)
const NOW = new Date(2026, 11, 2, 13, 30).getTime();
const day = (y, m, d, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime();

const base = (over = {}) => ({
  id: 'p1', kind: 'promo', code: 'NAVRUZ20', type: 'percent', value: 20, active: true, ...over
});
const ctx = (over = {}) => ({ now: NOW, orderType: 'dine_in', goodsTotal: 100000, orders: [], ...over });
const paid = (promoId, id, status = "To'langan", amount = 10000) => ({ id, status, promo: { id: promoId, amount } });

test('Kod katta-kichik harf, bo\'sh joy va chiziqchadan qat\'i nazar topiladi', () => {
  const list = [base(), base({ id: 'c1', kind: 'coupon', code: 'K-ABCD-EFGH' })];
  assert.equal(pr.findPromo(list, ' navruz20 ').id, 'p1');
  assert.equal(pr.findPromo(list, 'Navruz-20').id, 'p1');
  assert.equal(pr.findPromo(list, 'kabcdefgh').id, 'c1');
  assert.equal(pr.findPromo(list, 'YOQ'), null);
  assert.equal(pr.normalizeCode(' yangi yil-10 '), 'YANGIYIL-10');
  // Bir xil kodli ikki yozuv: yoqilgani ustun
  assert.equal(pr.findPromo([base({ id: 'old', active: false }), base({ id: 'new' })], 'NAVRUZ20').id, 'new');
});

test("Bo'sh kod, topilmagan va o'chirilgan kod", () => {
  assert.equal(pr.applyPromoCode([base()], '  ', ctx()).reason, 'empty');
  assert.equal(pr.applyPromoCode([base()], 'BOSHQA', ctx()).reason, 'not_found');
  assert.equal(pr.applyPromoCode([base({ active: false })], 'NAVRUZ20', ctx()).reason, 'inactive');
  const ok = pr.applyPromoCode([base()], 'navruz20', ctx());
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.rule, { type: 'percent', value: 20, maxDiscount: 0 });
});

test('Muddat: boshlanishidan oldin va tugash kunidan keyin ishlamaydi (tugash kuni oxirigacha ishlaydi)', () => {
  const form = { ...pr.emptyPromoForm(), code: 'DEK', value: 10, startDate: '2026-12-03', endDate: '2026-12-05' };
  const r = pr.validatePromoForm(form, []);
  assert.equal(r.ok, true);
  const p = base({ ...r.fields, id: 'd1' });
  assert.equal(pr.checkPromo(p, ctx()).reason, 'not_started');
  assert.equal(pr.checkPromo(p, ctx({ now: day(2026, 12, 3, 0, 0) })).ok, true);
  assert.equal(pr.checkPromo(p, ctx({ now: day(2026, 12, 5, 23, 59) })).ok, true);
  assert.equal(pr.checkPromo(p, ctx({ now: day(2026, 12, 6, 0, 0) })).reason, 'expired');
});

test('Hafta kunlari va soat oralig\'i (tunda o\'tadigan oraliq ham)', () => {
  // Chorshanba = 3
  assert.equal(pr.checkPromo(base({ days: [1, 2] }), ctx()).reason, 'wrong_day');
  assert.equal(pr.checkPromo(base({ days: [3] }), ctx()).ok, true);
  const lunch = base({ timeFrom: '12:00', timeTo: '15:00' });
  assert.equal(pr.checkPromo(lunch, ctx()).ok, true);
  assert.equal(pr.checkPromo(lunch, ctx({ now: day(2026, 12, 2, 15, 0) })).reason, 'wrong_time');
  assert.equal(pr.checkPromo(lunch, ctx({ now: day(2026, 12, 2, 11, 59) })).reason, 'wrong_time');
  const night = base({ timeFrom: '22:00', timeTo: '02:00' });
  assert.equal(pr.checkPromo(night, ctx({ now: day(2026, 12, 2, 23, 10) })).ok, true);
  assert.equal(pr.checkPromo(night, ctx({ now: day(2026, 12, 3, 1, 59) })).ok, true);
  assert.equal(pr.checkPromo(night, ctx()).reason, 'wrong_time');
  // Bir xil yoki noto'g'ri soat - kun bo'yi
  assert.equal(pr.inTimeWindow({ timeFrom: '10:00', timeTo: '10:00' }, NOW), true);
  assert.equal(pr.inTimeWindow({ timeFrom: '25:00', timeTo: '10:00' }, NOW), true);
});

test('Buyurtma turi va eng kam summa', () => {
  const delivery = base({ orderTypes: ['delivery'] });
  assert.equal(pr.checkPromo(delivery, ctx()).reason, 'order_type');
  assert.equal(pr.checkPromo(delivery, ctx({ orderType: 'delivery' })).ok, true);
  const min = base({ minSubTotal: 150000 });
  const r = pr.checkPromo(min, ctx());
  assert.equal(r.reason, 'min_sum');
  assert.match(r.message, /150/);
  assert.equal(pr.checkPromo(min, ctx({ goodsTotal: 150000 })).ok, true);
});

test('Ishlatish chegarasi: bekor qilingan chek va to\'lanayotgan chekning o\'zi hisoblanmaydi', () => {
  const p = base({ maxUses: 2 });
  const orders = [paid('p1', 'a'), paid('p1', 'b', 'Bekor qilindi'), paid('p2', 'c'), { id: 'd', status: 'Yangi' }];
  assert.equal(pr.promoUsage(p, orders), 1);
  assert.equal(pr.checkPromo(p, ctx({ orders })).ok, true);
  const more = [...orders, paid('p1', 'e', 'Qarz')];
  assert.equal(pr.checkPromo(p, ctx({ orders: more })).reason, 'used_up');
  // Shu chekni qayta tekshirish (o'zi sanalmaydi)
  assert.equal(pr.checkPromo(p, ctx({ orders: more, orderId: 'e' })).ok, true);
  // Cheklanmagan
  assert.equal(pr.checkPromo(base({ maxUses: null }), ctx({ orders: more })).ok, true);
});

test('Kupon bir martalik: tarix tozalangandan keyin ham qayta ishlamaydi', () => {
  const coupon = { id: 'c1', kind: 'coupon', code: 'K-AAAA-BBBB', type: 'sum', value: 20000, active: true, maxUses: 5 };
  assert.equal(pr.usageLimitOf(coupon), 1); // kupon har doim 1 marta
  assert.equal(pr.checkPromo(coupon, ctx()).ok, true);
  const orders = [paid('c1', 'x', "To'langan", 20000)];
  const used = pr.checkPromo(coupon, ctx({ orders }));
  assert.equal(used.reason, 'used_up');
  assert.match(used.message, /Kupon/);
  // Cheklar tarixi tozalanadi: ishlatish soni kupon yozuviga o'tadi
  const changed = pr.archiveUsesBeforeClear([coupon, base()], orders, NOW, 'Admin');
  assert.equal(changed.length, 1);
  assert.equal(changed[0].archivedUses, 1);
  assert.equal(pr.checkPromo(changed[0], ctx({ orders: [] })).reason, 'used_up');
  assert.equal(pr.promoState(changed[0], [], NOW), 'used_up');
});

test('Chegirma summasi faqat calcOrderTotals da (promoRule orqali)', () => {
  const items = [{ price: 60000, quantity: 2 }, { price: 15000, quantity: 1, isDeliveryFee: true }];
  const capped = pr.checkPromo(base({ value: 50, maxDiscount: 25000 }), ctx({ orderType: 'delivery' }));
  const t = calcOrderTotals({ items, table: 'Yetkazish #2', promo: capped.rule });
  assert.equal(t.promoDiscount, 25000);
  assert.equal(t.total, 110000);
  const fixed = pr.checkPromo(base({ type: 'sum', value: 30000 }), ctx());
  const t2 = calcOrderTotals({ items: [{ price: 20000, quantity: 1 }], serviceFeePercent: 10, table: '1-Stol', promo: fixed.rule });
  assert.equal(t2.promoDiscount, 20000); // taomlardan oshmaydi
  assert.equal(t2.total, 2000); // xizmat haqi qoladi
  const rec = pr.orderPromoRecord(base(), t.promoDiscount);
  assert.deepEqual(rec, { id: 'p1', code: 'NAVRUZ20', kind: 'promo', title: '', type: 'percent', value: 20, amount: 25000 });
  assert.equal(pr.promoDiscountTotal(base(), [{ id: 1, status: "To'langan", promo: rec }]), 25000);
});

test('Admin formasi: noto\'g\'ri qiymatlar rad etiladi', () => {
  const f = (over) => ({ ...pr.emptyPromoForm(), code: 'YANGI10', value: 10, ...over });
  assert.equal(pr.validatePromoForm(f({}), []).ok, true);
  assert.equal(pr.validatePromoForm(f({ code: 'AB' }), []).ok, false);
  assert.equal(pr.validatePromoForm(f({ code: 'yangi 10' }), [base({ code: 'YANGI10' })]).ok, false); // takror
  assert.equal(pr.validatePromoForm(f({ code: 'YANGI10' }), [base({ code: 'YANGI10' })], 'p1').ok, true); // o'zini tahrirlash
  assert.equal(pr.validatePromoForm(f({ value: 0 }), []).ok, false);
  assert.equal(pr.validatePromoForm(f({ value: 101 }), []).ok, false);
  assert.equal(pr.validatePromoForm(f({ value: 12.5 }), []).ok, false);
  assert.equal(pr.validatePromoForm(f({ type: 'sum', value: 50 }), []).ok, false);
  assert.equal(pr.validatePromoForm(f({ startDate: '2026-12-10', endDate: '2026-12-01' }), []).ok, false);
  assert.equal(pr.validatePromoForm(f({ timeFrom: '12:00', timeTo: '' }), []).ok, false);
  const all = pr.validatePromoForm(f({ days: [0, 1, 2, 3, 4, 5, 6], orderTypes: ['dine_in', 'takeaway', 'delivery'] }), []);
  assert.deepEqual([all.fields.days, all.fields.orderTypes], [[], []]); // hammasi = cheklovsiz
  const sum = pr.validatePromoForm(f({ type: 'sum', value: 15000, maxDiscount: 9999 }), []);
  assert.equal(sum.fields.maxDiscount, 0); // qat'iy summada "eng ko'pi" yo'q
});

test('Kupon yaratish: avtomatik noyob kod, bir martalik, bir nechtasi birdan', () => {
  const r = pr.validatePromoForm({ ...pr.emptyPromoForm('coupon'), type: 'sum', value: 50000, count: 20, maxUses: 9 }, []);
  assert.equal(r.ok, true);
  assert.equal(r.count, 20);
  assert.equal(r.fields.maxUses, 1);
  assert.equal(pr.validatePromoForm({ ...pr.emptyPromoForm('coupon'), value: 10, count: 0 }, []).ok, false);
  assert.equal(pr.validatePromoForm({ ...pr.emptyPromoForm('coupon'), value: 10, count: 3, code: 'SOVGA' }, []).ok, false);
  const codes = new Set();
  for (let i = 0; i < 300; i += 1) {
    const code = pr.generateCouponCode(codes);
    assert.match(code, /^K-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
    codes.add(code);
  }
  assert.equal(codes.size, 300);
  // To'qnashuv bo'lsa boshqasi tanlanadi
  let calls = 0;
  const rand = (n) => { calls += 1; return Array.from({ length: n }, () => (calls === 1 ? 0 : 1)); };
  assert.equal(pr.generateCouponCode(['K-AAAA-AAAA'], rand), 'K-BBBB-BBBB');
});

test("Admin ro'yxati holati va qisqa ta'rif", () => {
  assert.equal(pr.promoState(base(), [], NOW), 'active');
  assert.equal(pr.promoState(base({ active: false }), [], NOW), 'off');
  assert.equal(pr.promoState(base({ startsAt: NOW + 1000 }), [], NOW), 'scheduled');
  assert.equal(pr.promoState(base({ endsAt: NOW - 1000 }), [], NOW), 'expired');
  assert.equal(pr.promoSummary(base({ maxDiscount: 30000 })), "20% (eng ko'pi 30 000 so'm)");
  assert.equal(pr.promoSummary(base({ type: 'sum', value: 15000 })), "15 000 so'm");
});
