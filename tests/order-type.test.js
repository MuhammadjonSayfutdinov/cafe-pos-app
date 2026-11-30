// Buyurtma turi bitta joyda (src/utils/orderType.ts). Ishga tushirish: npm run test:type
import assert from 'node:assert/strict';
import { test } from 'vitest';
import * as ot from '../src/utils/orderType';

test('Tur stol nomidan (eski yozuvlar ham)', () => {
  assert.equal(ot.getOrderType({ table: '5-Stol' }), 'dine_in');
  assert.equal(ot.getOrderType({ table: 'Olib ketish' }), 'takeaway');
  assert.equal(ot.getOrderType({ table: 'Yetkazish #3' }), 'delivery');
  assert.equal(ot.getOrderType({ table: 'Eski', orderType: 'delivery' }), 'delivery');
  // Olib ketish cheki stolga ko'chirilgan: stol nomi ustun
  assert.equal(ot.getOrderType({ table: '2-Stol', orderType: 'takeaway' }), 'dine_in');
  assert.equal(ot.getOrderType(null), 'dine_in');
});

test('Xizmat haqi faqat zalda', () => {
  assert.equal(ot.hasServiceFee('dine_in'), true);
  assert.equal(ot.hasServiceFee('takeaway'), false);
  assert.equal(ot.hasServiceFee('delivery'), false);
});

test('Ochiq cheklar tur bo\'yicha', () => {
  const orders = [
    { id: 1, table: '1-Stol', status: 'Yangi', createdAt: 3 },
    { id: 2, table: 'Olib ketish', status: 'Tayyor', createdAt: 2 },
    { id: 3, table: 'Olib ketish', status: 'Yangi', createdAt: 1 },
    { id: 4, table: 'Yetkazish #1', status: "To'langan", createdAt: 1 },
    { id: 5, table: 'Yetkazish #2', status: 'Yangi', orderType: 'delivery', createdAt: 5 },
    { id: 6, table: '4-Stol', status: 'Bekor qilindi', createdAt: 5 }
  ];
  assert.deepEqual(ot.countOpenByType(orders), { dine_in: 1, takeaway: 2, delivery: 1 });
  assert.deepEqual(ot.openOrdersOfType(orders, 'takeaway').map(o => o.id), [3, 2]);
  assert.equal(ot.orderTypeInfo('delivery').icon, '🛵');
  assert.equal(ot.orderTypeInfo('nimadir').id, 'dine_in');
});
