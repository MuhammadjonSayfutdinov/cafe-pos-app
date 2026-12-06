// Kassada bonus: src/utils/customerTier.ts (bonusToUse, cashbackFor, applyPaymentToCustomer, canOpenBonusCard)
// va chek summasi bilan birga (calcOrderTotals) - kassadagi hisob (CashierMode -> totals) tartibida.
// Ishga tushirish: npm test (yoki npm run test:bonus)
import assert from 'node:assert/strict';
import { describe, test } from 'vitest';
import {
  bonusToUse,
  cashbackFor,
  applyPaymentToCustomer,
  canOpenBonusCard,
  BONUS_CARD_MIN_DIGITS
} from '../src/utils/customerTier';
import { calcOrderTotals } from '../src/utils/orderTotals';

describe('Yangi bonus kartasi', () => {
  test("Faqat to'liq raqam bilan (kamida 9 ta raqam)", () => {
    assert.equal(BONUS_CARD_MIN_DIGITS, 9);
    assert.equal(canOpenBonusCard('90 123 45 67'), true);
    assert.equal(canOpenBonusCard('+998 (90) 123-45-67'), true);
    assert.equal(canOpenBonusCard('1234'), false); // oldin 4 belgi yetardi
    assert.equal(canOpenBonusCard('90 123 45'), false);
    assert.equal(canOpenBonusCard('Alisher aka'), false); // qidiruv uchun yozilgan ism
    assert.equal(canOpenBonusCard(''), false);
    assert.equal(canOpenBonusCard(null), false);
  });
});

describe('Bonusdan ishlatish', () => {
  test("Balansdan ham, to'lanadigan summadan ham oshmaydi", () => {
    assert.deepEqual(bonusToUse({ balance: 25000, payable: 18000, requested: 30000 }), { max: 18000, used: 18000 });
    assert.deepEqual(bonusToUse({ balance: 25000, payable: 90000, requested: '5000' }), { max: 25000, used: 5000 });
    assert.deepEqual(bonusToUse({ balance: 25000, payable: 90000, requested: '' }), { max: 25000, used: 0 });
  });

  test("Qarzga yozilsa bonus ishlatilmaydi", () => {
    assert.deepEqual(bonusToUse({ balance: 25000, payable: 18000, requested: 5000, isDebt: true }), { max: 0, used: 0 });
  });

  test("Noto'g'ri qiymatlar: manfiy, matn, NaN - 0; kasr - pastga (balansdan oshmaydi)", () => {
    assert.deepEqual(bonusToUse({ balance: -500, payable: 10000, requested: 100 }), { max: 0, used: 0 });
    assert.deepEqual(bonusToUse({ balance: 5000, payable: 0, requested: 100 }), { max: 0, used: 0 });
    assert.deepEqual(bonusToUse({ balance: 5000, payable: 10000, requested: 'abc' }), { max: 5000, used: 0 });
    assert.deepEqual(bonusToUse({ balance: 5000, payable: 10000, requested: -100 }), { max: 5000, used: 0 });
    assert.deepEqual(bonusToUse({ balance: 1234.56, payable: 10000, requested: 1234.56 }), { max: 1234, used: 1234 });
    assert.deepEqual(bonusToUse({ balance: undefined, payable: 10000, requested: 100 }), { max: 0, used: 0 });
  });
});

describe('Keshbek', () => {
  test("Daraja bo'yicha foiz: 5% / 7% (1 mln dan) / 10% (3 mln dan)", () => {
    assert.deepEqual(cashbackFor({ total: 100000, totalSpent: 0, hasCustomer: true }), { percent: 5, amount: 5000 });
    assert.deepEqual(cashbackFor({ total: 100000, totalSpent: 1200000, hasCustomer: true }), { percent: 7, amount: 7000 });
    assert.deepEqual(cashbackFor({ total: 100000, totalSpent: 3000000, hasCustomer: true }), { percent: 10, amount: 10000 });
  });

  test("Mijoz yo'q yoki qarzga - keshbek yo'q; summa 0 yoki manfiy - 0; butun so'm", () => {
    assert.deepEqual(cashbackFor({ total: 100000, hasCustomer: false }), { percent: 5, amount: 0 });
    assert.equal(cashbackFor({ total: 100000, hasCustomer: true, isDebt: true }).amount, 0);
    assert.equal(cashbackFor({ total: 0, hasCustomer: true }).amount, 0);
    assert.equal(cashbackFor({ total: -5000, hasCustomer: true }).amount, 0);
    assert.equal(cashbackFor({ total: 33333, hasCustomer: true }).amount, 1667); // 1666.65
  });
});

describe("To'lovdan keyin mijoz kartasi", () => {
  const customer = { id: 'c1', name: 'Jasur', phone: '+998901234567', bonusBalance: 10000, totalSpent: 500000, visitsCount: 3, note: 'VIP' };

  test("Balans: oldingi - ishlatilgan + yozilgan; xarid va tashrif oshadi; boshqa maydonlar saqlanadi", () => {
    const next = applyPaymentToCustomer(customer, { used: 4000, earned: 500, paid: 96000, at: '06.12.2026' });
    assert.deepEqual(
      [next.bonusBalance, next.totalSpent, next.visitsCount, next.lastVisit, next.note, next.phone],
      [6500, 596000, 4, '06.12.2026', 'VIP', '+998901234567']
    );
    assert.equal(customer.bonusBalance, 10000); // asl yozuv o'zgarmaydi
  });

  test("Balans manfiy bo'lmaydi; matn ko'rinishidagi sonlar; qarzga - xarid qo'shilmaydi", () => {
    const next = applyPaymentToCustomer({ bonusBalance: '1000', totalSpent: '2000', visitsCount: '1' }, { used: 4000, earned: 500, paid: 0 });
    assert.deepEqual([next.bonusBalance, next.totalSpent, next.visitsCount, 'lastVisit' in next], [0, 2000, 2, false]);
  });

  test('Yangi mijoz: balans = keshbek, 1-tashrif', () => {
    const next = applyPaymentToCustomer({ id: 'n', bonusBalance: 0, totalSpent: 0, visitsCount: 0 }, { used: 0, earned: 2500, paid: 50000 });
    assert.deepEqual([next.bonusBalance, next.totalSpent, next.visitsCount], [2500, 50000, 1]);
  });

  test("Ikki kassa bir mijozga: har biri ENG SO'NGGI yozuvga qo'llanadi - hech narsa yo'qolmaydi", () => {
    // Ikkala kassa ham mijozni 20 000 bonus bilan ko'rgan. A: 5 000 ishlatdi (+750), B: 10 000 ishlatdi (+0).
    // Oldin har kassa o'z nusxasidan yozardi: B ning yozuvi A ni bosib ketib, balans 10 000 qolardi (A ning 5 000 i qaytib kelardi)
    let saved = { id: 'c2', bonusBalance: 20000, totalSpent: 0, visitsCount: 0 };
    saved = applyPaymentToCustomer(saved, { used: 5000, earned: 750, paid: 15000 });
    saved = applyPaymentToCustomer(saved, { used: 10000, earned: 0, paid: 0 });
    assert.equal(saved.bonusBalance, 5750);
    assert.equal(saved.visitsCount, 2);
  });
});

// Kassadagi hisob tartibi (CashierMode -> totals): chegirmalar -> bonus -> yakuniy summa -> keshbek
function cashierTotals({ items, serviceFeePercent = 10, table = '1-Stol', promo = null, discountPercent, discountAmount, customer = null, requested = 0, isDebt = false, phone = '' }) {
  const input = { items, serviceFeePercent, table };
  const afterDiscount = calcOrderTotals({ ...input, promo, discountPercent, discountAmount });
  const bonus = bonusToUse({ balance: customer?.bonusBalance, payable: afterDiscount.total, requested, isDebt });
  const final = calcOrderTotals({ ...input, promo, discountPercent, discountAmount, usedBonus: bonus.used });
  const cashback = cashbackFor({ total: final.total, totalSpent: customer?.totalSpent, hasCustomer: Boolean(customer || canOpenBonusCard(phone)), isDebt });
  return { ...final, maxUsableBonus: bonus.max, cashback };
}

describe("Chek summasi bilan birga (kassa tartibi)", () => {
  const items = [
    { name: 'Osh', price: 35000, quantity: 2 },
    { name: 'Choy', price: 5000, quantity: 1 },
    { name: 'Somsa', price: 8000, quantity: 3 }
  ]; // 99 000, xizmat haqi 10% = 9 900, jami 108 900

  test("Promo-kod + qo'lda chegirma + bonus: keshbek bonusdan keyingi summadan", () => {
    const t = cashierTotals({
      items, promo: { type: 'sum', value: 9000 }, discountPercent: 10,
      customer: { bonusBalance: 50000, totalSpent: 1500000 }, requested: 20000
    });
    // 108 900 - 9 000 = 99 900; 10% = 9 990 -> 89 910; bonus 20 000 -> 69 910; keshbek 7% = 4 893.7
    assert.deepEqual([t.discountAmount, t.maxUsableBonus, t.usedBonus, t.total], [18990, 50000, 20000, 69910]);
    assert.deepEqual(t.cashback, { percent: 7, amount: 4894 });
    assert.equal(t.subTotal + t.serviceFeeAmount - t.discountAmount - t.usedBonus, t.total);
  });

  test("Bonus butun chekni yopsa: to'lov 0, keshbek 0", () => {
    const t = cashierTotals({ items, customer: { bonusBalance: 500000, totalSpent: 0 }, requested: 500000 });
    assert.deepEqual([t.maxUsableBonus, t.usedBonus, t.total, t.cashback.amount], [108900, 108900, 0, 0]);
  });

  test("Qarzga: bonus ishlatilmaydi, keshbek yozilmaydi", () => {
    const t = cashierTotals({ items, customer: { bonusBalance: 50000, totalSpent: 0 }, requested: 20000, isDebt: true });
    assert.deepEqual([t.usedBonus, t.total, t.cashback.amount], [0, 108900, 0]);
  });

  test("Yangi mijoz: to'liq raqam bo'lsa keshbek 5%, qisqa raqam bo'lsa - yo'q", () => {
    assert.equal(cashierTotals({ items, phone: '90 123 45 67' }).cashback.amount, 5445);
    assert.equal(cashierTotals({ items, phone: '4567' }).cashback.amount, 0);
  });

  test('Olib ketish: xizmat haqisiz, bonus va keshbek shu summadan', () => {
    const t = cashierTotals({ items, table: 'Olib ketish', customer: { bonusBalance: 9000, totalSpent: 0 }, requested: 9000 });
    assert.deepEqual([t.serviceFeeAmount, t.usedBonus, t.total, t.cashback.amount], [0, 9000, 90000, 4500]);
  });
});
