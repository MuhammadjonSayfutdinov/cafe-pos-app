// Chek summasi: yagona joy src/utils/orderTotals.ts -> calcOrderTotals (B10, promo-kod - 6-bosqich).
// Ishga tushirish: npm test (yoki npm run test:totals)
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { calcOrderTotals, lineTotalOf, orderTotalsFields, promoDiscountOf } from '../src/utils/orderTotals';

const items = [
  { name: 'Osh', price: 35000, quantity: 2 },
  { name: 'Choy', price: 5000, qty: 1 }, // eski nom
  { name: 'Somsa', variants: [{ price: 8000 }], quantity: 3 } // narx variantdan
];

test('Taomlar, xizmat haqi va jami', () => {
  const t = calcOrderTotals({ items, serviceFeePercent: 10, table: '3-Stol' });
  assert.equal(t.subTotal, 99000);
  assert.equal(t.goodsTotal, 99000);
  assert.equal(t.serviceFeeAmount, 9900);
  assert.equal(t.total, 108900);
  assert.equal(t.discountAmount, 0);
});

test('Olib ketish va yetkazishda xizmat haqi yo\'q', () => {
  assert.equal(calcOrderTotals({ items, serviceFeePercent: 10, table: 'Olib ketish' }).serviceFeeAmount, 0);
  assert.equal(calcOrderTotals({ items, serviceFeePercent: 10, table: 'Yetkazish #4' }).serviceFeeAmount, 0);
});

test("Qo'lda chegirma: so'm va foiz, jamidan oshmaydi", () => {
  const sum = calcOrderTotals({ items, serviceFeePercent: 10, table: '1-Stol', discountAmount: 8900 });
  assert.equal(sum.manualDiscount, 8900);
  assert.equal(sum.total, 100000);
  const pct = calcOrderTotals({ items, serviceFeePercent: 10, table: '1-Stol', discountPercent: 10 });
  assert.equal(pct.manualDiscount, 10890); // 108 900 ning 10%
  assert.equal(pct.total, 98010);
  const huge = calcOrderTotals({ items, discountAmount: 10_000_000 });
  assert.equal(huge.total, 0);
  assert.equal(calcOrderTotals({ items, discountPercent: 250 }).total, 0); // 100% dan oshmaydi
  assert.equal(calcOrderTotals({ items, discountAmount: -500 }).total, 99000);
});

test('Bonus chegirmadan keyin qolgan summadan oshmaydi', () => {
  const t = calcOrderTotals({ items, discountAmount: 90000, usedBonus: 50000 });
  assert.equal(t.usedBonus, 9000);
  assert.equal(t.total, 0);
});

test('Promo-kod foizi taomlardan, xizmat haqi va yetkazish narxi chegirmaga kirmaydi', () => {
  const withFee = [...items, { name: 'Yetkazish', price: 15000, quantity: 1, isDeliveryFee: true }];
  const t = calcOrderTotals({ items: withFee, table: 'Yetkazish #1', promo: { type: 'percent', value: 10 } });
  assert.equal(t.subTotal, 114000);
  assert.equal(t.goodsTotal, 99000);
  assert.equal(t.promoDiscount, 9900);
  assert.equal(t.discountAmount, 9900);
  assert.equal(t.total, 104100);

  const hall = calcOrderTotals({ items, serviceFeePercent: 10, table: '2-Stol', promo: { type: 'percent', value: 50 } });
  assert.equal(hall.serviceFeeAmount, 9900); // xizmat haqi chegirmadan oldingi summadan
  assert.equal(hall.promoDiscount, 49500);
  assert.equal(hall.total, 59400);
});

test("Promo-kod: eng ko'p summa, qat'iy summa taomlardan oshmaydi", () => {
  assert.equal(promoDiscountOf({ type: 'percent', value: 20, maxDiscount: 15000 }, 99000), 15000);
  assert.equal(promoDiscountOf({ type: 'percent', value: 20, maxDiscount: 0 }, 99000), 19800);
  assert.equal(promoDiscountOf({ type: 'sum', value: 20000 }, 99000), 20000);
  assert.equal(promoDiscountOf({ type: 'sum', value: 200000 }, 99000), 99000);
  assert.equal(promoDiscountOf({ type: 'percent', value: 150 }, 1000), 1000);
  assert.equal(promoDiscountOf(null, 99000), 0);
  assert.equal(promoDiscountOf({ type: 'sum', value: 5000 }, 0), 0);
});

test("Promo-kod + qo'lda chegirma + bonus: tartib va jami chegirma", () => {
  const t = calcOrderTotals({
    items, serviceFeePercent: 10, table: '1-Stol',
    promo: { type: 'sum', value: 9000 }, discountPercent: 10, usedBonus: 5000
  });
  // 108 900 - 9 000 (promo) = 99 900; 10% = 9 990; bonus 5 000
  assert.equal(t.promoDiscount, 9000);
  assert.equal(t.manualDiscount, 9990);
  assert.equal(t.discountAmount, 18990);
  assert.equal(t.usedBonus, 5000);
  assert.equal(t.total, 84910);
  assert.equal(t.total, t.subTotal + t.serviceFeeAmount - t.discountAmount - t.usedBonus);
});

test('Chekka yoziladigan maydonlar va qator summasi', () => {
  const f = orderTotalsFields({ table: '1-Stol', serviceFee: 10, discountAmount: 900 }, items);
  assert.equal(f.total, 108000);
  assert.equal(f.finalTotal, 108000);
  assert.equal(lineTotalOf(items[2]), 24000);
  assert.equal(lineTotalOf({ price: 1000, quantity: 0 }), 0);
});

test("Chek uchun summa: saqlangani ustun, yo'q bo'lsa calcOrderTotals; promo-kod alohida qator", async () => {
  const { receiptTotals } = await import('../src/utils/orderTotals');
  // To'langan chek: keyin taom rad etilsa ham chekdagi summa o'zgarmaydi
  const paidOrder = {
    table: '1-Stol', items: [{ price: 10000, quantity: 1 }], subTotal: 20000, serviceFee: 10, serviceFeeAmount: 2000,
    discountAmount: 5000, total: 17000, promo: { code: 'YANGI10', amount: 2000 }
  };
  const p = receiptTotals(paidOrder);
  assert.deepEqual(
    [p.subTotal, p.serviceFeeAmount, p.discountAmount, p.promoDiscount, p.manualDiscount, p.promoCode, p.finalTotal],
    [20000, 2000, 5000, 2000, 3000, 'YANGI10', 17000]
  );
  // Ochiq chek (summa yozilmagan): calcOrderTotals, olib ketishda xizmat haqi 0
  const open = receiptTotals({ table: 'Olib ketish', items: [{ price: 12000, quantity: 2 }], serviceFee: 10 }, null, 10);
  assert.deepEqual([open.subTotal, open.serviceFeePercent, open.serviceFeeAmount, open.finalTotal], [24000, 0, 0, 24000]);
  // Kassadan kelgan hisob ustun
  const raw = receiptTotals(paidOrder, { finalTotal: 15000, promoDiscount: 4000, promoCode: 'X', discountAmount: 5000 });
  assert.deepEqual([raw.finalTotal, raw.promoDiscount, raw.manualDiscount, raw.promoCode], [15000, 4000, 1000, 'X']);
});

test("Manfiy yoki son bo'lmagan narx - 0: chegirma manfiy, jami NaN bo'lmaydi", () => {
  const t = calcOrderTotals({
    items: [{ price: -5000, quantity: 1 }, { price: 3000, quantity: 1 }],
    serviceFeePercent: 10,
    promo: { type: 'sum', value: 1000 }
  });
  // Oldin: subTotal -2000, promoDiscount -2200 (manfiy chegirma)
  assert.deepEqual(
    [t.subTotal, t.serviceFeeAmount, t.promoDiscount, t.discountAmount, t.total],
    [3000, 300, 1000, 1000, 2300]
  );
  assert.equal(calcOrderTotals({ items: [{ price: Infinity, quantity: 1 }, { price: 1000, quantity: 1 }] }).total, 1000);
  assert.equal(calcOrderTotals({ items: [{ price: 'abc', quantity: 2 }] }).total, 0);
  assert.equal(lineTotalOf({ price: -1000, quantity: 2 }), 0);
});

test("Porsiya soni: matn, nol, manfiy, eski qty; yo'q bo'lsa 1", () => {
  const sub = (it) => calcOrderTotals({ items: [{ price: 1000, ...it }] }).subTotal;
  assert.equal(sub({ quantity: '3' }), 3000);
  assert.equal(sub({ quantity: 0, qty: 5 }), 0); // quantity asosiy
  assert.equal(sub({ quantity: -2 }), 0);
  assert.equal(sub({ qty: 2 }), 2000);
  assert.equal(sub({}), 1000);
  assert.equal(calcOrderTotals({ items: null }).total, 0);
  assert.equal(calcOrderTotals().total, 0);
  assert.equal(calcOrderTotals({ items: [null, undefined, { price: 500, quantity: 1 }] }).total, 500);
});

test("Xizmat haqi: noto'g'ri qiymat - 0, kasr foiz yaxlitlanadi", () => {
  const fee = (p) => calcOrderTotals({ items, serviceFeePercent: p, table: '1-Stol' }).serviceFeeAmount;
  assert.equal(fee(Infinity), 0); // oldin jami NaN bo'lardi
  assert.equal(fee(NaN), 0);
  assert.equal(fee(-10), 0);
  assert.equal(fee('abc'), 0);
  assert.equal(fee('12.5'), 12375); // 99 000 ning 12.5%
  assert.equal(fee(7), 6930);
});

test("Promo-kod qat'iy summasi taomlardan katta: yetkazish narxi baribir to'lanadi", () => {
  const withFee = [...items, { name: 'Yetkazish', price: 15000, quantity: 1, isDeliveryFee: true }];
  const t = calcOrderTotals({ items: withFee, table: 'Yetkazish #2', promo: { type: 'sum', value: 500000 } });
  assert.deepEqual([t.promoDiscount, t.total], [99000, 15000]);
});

test("Tasodifiy 500 chek: jami = taomlar + xizmat haqi - chegirma - bonus, hammasi butun va manfiy emas", () => {
  // Takrorlanadigan tasodifiy sonlar (har safar bir xil): xato chiqsa qayta tekshirish oson
  let seed = 20261206;
  const rnd = (n) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % n;
  };
  const tables = ['1-Stol', 'Olib ketish', 'Yetkazish #1', 'VIP'];
  for (let i = 0; i < 500; i += 1) {
    const list = Array.from({ length: 1 + rnd(5) }, () => ({
      price: rnd(10) === 0 ? 0 : 500 * (1 + rnd(120)),
      quantity: rnd(8) === 0 ? 0.5 : 1 + rnd(4),
      ...(rnd(6) === 0 ? { isDeliveryFee: true } : {})
    }));
    const promo = [null, { type: 'percent', value: rnd(101), maxDiscount: rnd(3) * 10000 }, { type: 'sum', value: rnd(80000) }][rnd(3)];
    const t = calcOrderTotals({
      items: list,
      serviceFeePercent: [0, 5, 10, 12.5][rnd(4)],
      table: tables[rnd(4)],
      promo,
      ...(rnd(2) ? { discountPercent: rnd(60) } : { discountAmount: rnd(50000) }),
      usedBonus: rnd(3) ? rnd(60000) : 0
    });
    const parts = [t.subTotal, t.goodsTotal, t.serviceFeeAmount, t.promoDiscount, t.manualDiscount, t.discountAmount, t.usedBonus, t.total];
    parts.forEach(v => assert.ok(Number.isInteger(v) && v >= 0, `chek ${i}: ${parts.join(', ')}`));
    assert.equal(t.total, t.subTotal + t.serviceFeeAmount - t.discountAmount - t.usedBonus, `chek ${i}`);
    assert.equal(t.discountAmount, t.promoDiscount + t.manualDiscount);
    assert.ok(t.goodsTotal <= t.subTotal && t.promoDiscount <= t.goodsTotal, `chek ${i}`);
  }
});

test("Chek uchun summa: faqat eski maydon nomlari bo'lgan chek", async () => {
  const { receiptTotals } = await import('../src/utils/orderTotals');
  const old = { table: '2-Stol', items: [{ price: 10000, qty: 2 }], subtotal: 20000, serviceFeePercent: 10, discount: 1000, finalTotal: 21000 };
  const r = receiptTotals(old);
  assert.deepEqual([r.subTotal, r.serviceFeePercent, r.serviceFeeAmount, r.discountAmount, r.finalTotal], [20000, 10, 2000, 1000, 21000]);
});
