// Qoralamalar: yuborilmagan savatcha (src/utils/drafts.ts). Ishga tushirish: npm run test:drafts
import assert from 'node:assert/strict';
import { test } from 'vitest';
import * as dr from '../src/utils/drafts';

const NOW = new Date(2026, 11, 2, 13, 0).getTime();
const order = {
  id: 'o1', table: '5-Stol', status: 'Yangi',
  items: [{ cartItemId: 'L1', name: 'Osh', price: 35000, quantity: 2, sentQty: 2, kitchenDoneQty: 1 }]
};
// Savatcha: Osh 2 ta chekda + 1 ta yangi, Choy 2 ta yangi (rasm bilan - qoralamaga tushmasin)
const cart = [
  { cartItemId: 'L1', name: 'Osh', price: 35000, quantity: 3, sentQty: 2, kitchenDoneQty: 1 },
  { cartItemId: 'L2', name: 'Choy', price: 5000, quantity: 2, sentQty: 0, images: [{ src: 'data:x' }], thumb: 'data:y' }
];

test('Faqat yuborilmagan porsiyalar, rasmlarsiz', () => {
  const items = dr.unsentItems(cart);
  assert.deepEqual(items.map(i => [i.cartItemId, i.quantity, i.sentQty]), [['L1', 1, 0], ['L2', 2, 0]]);
  assert.equal(items[0].kitchenDoneQty, undefined);
  assert.equal(items[1].images, undefined);
  assert.equal(items[1].thumb, undefined);
  assert.deepEqual(dr.unsentItems([{ cartItemId: 'L1', quantity: 2, sentQty: 2 }]), []);
});

test('Saqlash: shu chek uchun bitta qoralama, yangilanadi; savatcha bo\'shasa o\'chadi', () => {
  const input = { orderType: 'dine_in', table: '5-Stol', orderId: 'o1', cart, waiter: 'Ali' };
  const a = dr.saveDraft([], input, NOW);
  assert.equal(a.drafts.length, 1);
  const b = dr.saveDraft(a.drafts, { ...input, cart: [cart[1]] }, NOW + 1000);
  assert.equal(b.drafts.length, 1);
  assert.equal(b.draft.id, a.draft.id);
  assert.equal(b.draft.createdAt, NOW);
  assert.equal(b.draft.updatedAt, NOW + 1000);
  const c = dr.saveDraft(b.drafts, { ...input, cart: [] }, NOW + 2000);
  assert.equal(c.drafts.length, 0);
  assert.equal(c.draft, null);
});

test('Yangi olib ketish / yetkazish: har biri alohida qoralama, ro\'yxatdan ochilgani yangilanadi', () => {
  const t = { orderType: 'takeaway', table: 'Olib ketish', cart: [cart[1]] };
  const a = dr.saveDraft([], t, NOW);
  const b = dr.saveDraft(a.drafts, t, NOW + 1);
  assert.equal(b.drafts.length, 2);
  const c = dr.saveDraft(b.drafts, { ...t, cart: cart }, NOW + 2, a.draft.id);
  assert.equal(c.drafts.length, 2);
  assert.equal(c.drafts[0].id, a.draft.id);
  assert.equal(c.drafts[0].items.length, 2);
  const del = dr.saveDraft(c.drafts, {
    orderType: 'delivery', table: 'Yetkazish #3', cart: [cart[1]],
    delivery: { customerName: 'Vali', phone: '901234567', address: 'Chilonzor', fee: 10000 }
  }, NOW + 3);
  assert.equal(del.draft.delivery.address, 'Chilonzor');
  assert.equal(dr.findDraftFor(del.drafts, { orderType: 'delivery', table: 'Yetkazish #3' }), null);
});

test('Stolni qayta ochganda topiladi: ochiq chek id si yoki bo\'sh stol bo\'yicha', () => {
  const s1 = dr.saveDraft([], { orderType: 'dine_in', table: '5-Stol', orderId: 'o1', cart }, NOW).drafts;
  assert.ok(dr.findDraftFor(s1, { orderType: 'dine_in', table: '5-Stol', orderId: 'o1' }));
  // Chek yopilib stol bo'shagan: eski chekning dozakazi yangi mijozga tushmaydi
  assert.equal(dr.findDraftFor(s1, { orderType: 'dine_in', table: '5-Stol' }), null);
  const s2 = dr.saveDraft([], { orderType: 'dine_in', table: '7-Stol', cart }, NOW).drafts;
  assert.ok(dr.findDraftFor(s2, { orderType: 'dine_in', table: '7-Stol' }));
  assert.equal(dr.findDraftFor(s2, { orderType: 'dine_in', table: '7-Stol', orderId: 'x' }), null);
});

test('Tiklash: chekning eng so\'nggi holati + yuborilmagan porsiyalar', () => {
  const draft = dr.saveDraft([], { orderType: 'dine_in', table: '5-Stol', orderId: 'o1', cart }, NOW).draft;
  // Shu orada boshqa qurilmada Osh 3 ta bo'lgan (oshxona belgisi bilan)
  const latest = { ...order, items: [{ ...order.items[0], quantity: 3, sentQty: 3, kitchenDoneQty: 2 }] };
  const restored = dr.restoreDraftCart(draft, latest);
  assert.deepEqual(restored.map(c => [c.cartItemId, c.quantity, c.sentQty]), [['L1', 4, 3], [restored[1].cartItemId, 2, 0]]);
  assert.equal(restored[0].kitchenDoneQty, 2);
  assert.notEqual(restored[1].cartItemId, 'L2'); // chekda yo'q qator yangi kalit oladi
  // Chek yopilgan: hammasi yangi chek uchun
  const fresh = dr.restoreDraftCart(draft, null);
  assert.deepEqual(fresh.map(c => [c.quantity, c.sentQty]), [[1, 0], [2, 0]]);
  assert.ok(fresh.every(c => c.cartItemId !== 'L1' && c.cartItemId !== 'L2'));
});

test('Eskirgan qoralamalar o\'chadi, 30 tadan oshmaydi; summa calcOrderTotals bilan', () => {
  let list = [];
  for (let i = 0; i < 35; i += 1) {
    list = dr.saveDraft(list, { orderType: 'takeaway', table: 'Olib ketish', cart: [cart[1]] }, NOW + i).drafts;
  }
  assert.equal(list.length, 30);
  assert.equal(dr.pruneDrafts(list, NOW + dr.DRAFT_TTL_MS + 100).length, 0);
  assert.deepEqual(dr.draftStats(list[0]), { portions: 2, kinds: 1, subTotal: 10000 });
  assert.deepEqual(dr.draftList([null, { id: 'x' }, { id: 'y', items: [], orderType: 'zal' }]), []);
});
