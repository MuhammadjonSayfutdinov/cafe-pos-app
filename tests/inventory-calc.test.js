// Ombor hisobi: src/utils/inventoryCalc.ts (retsept bo'yicha sarf, porsiya, kassada ayirish, band qilingan masalliq).
// Ishga tushirish: npm test (yoki npm run test:inventory)
import assert from 'node:assert/strict';
import { describe, test } from 'vitest';
import {
  normalizeUnit,
  convertRecipeToInventoryUnit,
  findMenuItem,
  portionFactorOf,
  itemUsage,
  orderUsage,
  deductStock,
  reservedByOpenOrders,
  stockStatus,
  portionsAvailable
} from '../src/utils/inventoryCalc';

const inventory = [
  { id: 'meat', name: "Go'sht", unit: 'kg', quantity: 10, minLimit: 2 },
  { id: 'rice', name: 'Guruch', unit: 'kg', quantity: 5, minLimit: 1 },
  { id: 'oil', name: "Yog'", unit: 'litr', quantity: 3, minLimit: 0.5 },
  { id: 'egg', name: 'Tuxum', unit: 'dona', qty: 30 } // eski nom: qty
];

// Retsept admin kiritgandek: rawQty + recipeUnit, qty - ombor birligida
const osh = {
  id: 1,
  name: 'Osh',
  variants: [{ name: '1 porsiya', price: 40000 }, { name: '0.7 porsiya', price: 28000 }],
  recipe: [
    { inventoryId: 'meat', qty: 0.15, rawQty: 150, recipeUnit: 'gr' },
    { inventoryId: 'rice', qty: 0.2, rawQty: 200, recipeUnit: 'gr' },
    { inventoryId: 'oil', qty: 0.05, rawQty: 50, recipeUnit: 'ml' }
  ]
};
const choy = { id: 2, name: 'Choy', variants: [{ name: '1 choynak', price: 5000 }], recipe: [] };
const barak = { id: 3, name: 'Barak', price: 20000, recipe: [{ productId: 'egg', amount: 2 }] }; // eski nomlar
const menu = [osh, choy, barak];

const line = (dish, variant, quantity = 1, extra = {}) => ({
  id: dish.id,
  baseName: dish.name,
  name: variant && dish.variants?.length > 1 ? `${dish.name} (${variant.name})` : dish.name,
  variantName: variant?.name || '1 porsiya',
  price: variant?.price ?? dish.price,
  quantity,
  ...extra
});

const asObj = (map) => Object.fromEntries(map);

describe("O'lchov birliklari", () => {
  test('Birlik nomi standart shaklga keladi', () => {
    assert.equal(normalizeUnit('Gramm'), 'gr');
    assert.equal(normalizeUnit(' KG '), 'kg');
    assert.equal(normalizeUnit('L'), 'litr');
    assert.equal(normalizeUnit('tn'), 'tonna');
    assert.equal(normalizeUnit('dona'), 'dona');
    assert.equal(normalizeUnit(''), 'kg'); // bo'sh - kg
    assert.equal(normalizeUnit(undefined), 'kg');
  });

  test("Retsept birligidan ombor birligiga (bir turdagi birliklar), har xil tur - o'zgarishsiz", () => {
    assert.equal(convertRecipeToInventoryUnit(250, 'gr', 'kg'), 0.25);
    assert.equal(convertRecipeToInventoryUnit(1.5, 'litr', 'ml'), 1500);
    assert.equal(convertRecipeToInventoryUnit(2, 'kg', 'tonna'), 0.002);
    assert.equal(convertRecipeToInventoryUnit(0.3, 'kg', 'gr'), 300); // 0.30000000000000004 emas
    assert.equal(convertRecipeToInventoryUnit(3, 'dona', 'kg'), 3);
    assert.equal(convertRecipeToInventoryUnit(500, 'ml', 'gr'), 500);
    assert.equal(convertRecipeToInventoryUnit(7, '', 'kg'), 7); // retsept birligi yo'q - ombor birligi
    assert.equal(convertRecipeToInventoryUnit('abc', 'gr', 'kg'), 0);
  });
});

describe('Menyudagi taomni topish', () => {
  test("Avval id bo'yicha: nomi bir xil boshqa taom ro'yxatda oldin tursa ham", () => {
    const twin = { id: 9, name: 'Osh', recipe: [] }; // masalan, eski nusxa
    assert.equal(findMenuItem([twin, osh], line(osh, osh.variants[0])).id, 1);
    assert.equal(findMenuItem([osh, twin], line(twin, null)).id, 9);
  });

  test("id topilmasa - nomi bo'yicha (baseName, keyin to'liq nom)", () => {
    assert.equal(findMenuItem(menu, { id: 'eski', baseName: 'Osh', name: 'Osh (0.7 porsiya)' }), osh);
    assert.equal(findMenuItem(menu, { name: 'Choy' }), choy);
  });

  test("id si ham, nomi ham yo'q yozuvlar bir-biriga mos chiqmaydi", () => {
    assert.equal(findMenuItem([{ recipe: [] }], { price: 1000 }), null);
    assert.equal(findMenuItem([null, undefined, osh], { id: 404, name: 'Yo\'q taom' }), null);
    assert.equal(findMenuItem(null, line(osh, osh.variants[0])), null);
    assert.equal(findMenuItem(menu, null), null);
  });
});

describe('Porsiya koeffitsienti', () => {
  test("Variant narxi / asosiy variant narxi, 0.25..2 oralig'ida", () => {
    assert.equal(portionFactorOf(line(osh, osh.variants[0]), osh), 1);
    assert.equal(portionFactorOf(line(osh, osh.variants[1]), osh), 0.7);
    assert.equal(portionFactorOf({ price: 200000 }, osh), 2);
    assert.equal(portionFactorOf({ price: 1000 }, osh), 0.25);
    assert.equal(portionFactorOf({ price: 0 }, osh), 1); // tekin (sovg'a) taom - to'liq porsiya
    assert.equal(portionFactorOf(line(barak, null), barak), 1); // variantsiz taom (eski price maydoni)
    assert.equal(portionFactorOf(line(osh, osh.variants[0]), null), 1);
  });

  test("Admin narxni o'zgartirsa ochiq chekdagi taom masallig'i o'zgarmaydi", () => {
    // Chek 40 000 so'mlik paytda ochilgan, to'lovgacha narx 45 000 ga ko'tarildi.
    // Oldin: 40 000 / 45 000 = 0.89 porsiya bo'lib ayirilardi
    const newPrices = { ...osh, variants: [{ name: '1 porsiya', price: 45000 }, { name: '0.7 porsiya', price: 31500 }] };
    assert.equal(portionFactorOf(line(osh, osh.variants[0]), newPrices), 1);
    assert.equal(portionFactorOf(line(osh, osh.variants[1]), newPrices), 0.7);
    assert.equal(itemUsage(line(osh, osh.variants[0]), [newPrices], inventory).get('meat'), 0.15);
  });

  test('Variant menyuda topilmasa - sotilgan narx nisbati (eski usul)', () => {
    assert.equal(portionFactorOf({ variantName: 'Katta', price: 60000 }, osh), 1.5);
    // Bir xil nomli ikki variant: sotilgan narxga mosi olinadi
    const dup = { variants: [{ name: '1 porsiya', price: 10000 }, { name: 'Katta', price: 15000 }, { name: 'Katta', price: 18000 }] };
    assert.equal(portionFactorOf({ variantName: 'Katta', price: 18000 }, dup), 1.8);
  });
});

describe("Taom qatori bo'yicha masalliq sarfi (itemUsage)", () => {
  test('2 porsiya osh: retsept grammda, ombor kg va litrda', () => {
    assert.deepEqual(asObj(itemUsage(line(osh, osh.variants[0], 2), menu, inventory)), { meat: 0.3, rice: 0.4, oil: 0.1 });
  });

  test('0.7 porsiya - 0.7 baravar masalliq', () => {
    assert.deepEqual(asObj(itemUsage(line(osh, osh.variants[1], 3), menu, inventory)), { meat: 0.315, rice: 0.42, oil: 0.105 });
  });

  test('Eski nomlar: productId, amount, qty (porsiya), ombor qty', () => {
    assert.deepEqual(asObj(itemUsage({ id: 3, name: 'Barak', price: 20000, qty: 4 }, menu, inventory)), { egg: 8 });
  });

  test("Ombor birligi keyin o'zgarsa (kg -> gr): rawQty dan qayta hisoblanadi", () => {
    const inGrams = inventory.map(i => (i.id === 'meat' ? { ...i, unit: 'gr', quantity: 10000 } : i));
    assert.equal(itemUsage(line(osh, osh.variants[0]), menu, inGrams).get('meat'), 150);
  });

  test("rawQty bo'sh (null, '') bo'lsa saqlangan qty olinadi", () => {
    const dish = {
      id: 7, name: 'Sho\'rva',
      recipe: [
        { inventoryId: 'meat', qty: 0.1, rawQty: null, recipeUnit: 'gr' },
        { inventoryId: 'rice', qty: 0.05, rawQty: '', recipeUnit: 'gr' }
      ]
    };
    // Oldin rawQty null bo'lsa miqdor 0 bo'lib, masalliq umuman ayirilmasdi
    assert.deepEqual(asObj(itemUsage({ id: 7, quantity: 2 }, [dish], inventory)), { meat: 0.2, rice: 0.1 });
  });

  test("Porsiya yo'q yoki noto'g'ri: sarf yo'q; qtyOverride ustun", () => {
    const l = line(osh, osh.variants[0], 2);
    assert.equal(itemUsage({ ...l, quantity: 0 }, menu, inventory).size, 0);
    assert.equal(itemUsage({ ...l, quantity: -3 }, menu, inventory).size, 0);
    assert.equal(itemUsage({ ...l, quantity: 'abc' }, menu, inventory).size, 0);
    assert.equal(itemUsage(l, menu, inventory, 0).size, 0);
    assert.equal(itemUsage(l, menu, inventory, 5).get('rice'), 1);
    assert.equal(itemUsage(null, menu, inventory).size, 0);
  });

  test("Retseptsiz taom, omborda yo'q masalliq, buzilgan retsept qatori - e'tiborsiz", () => {
    assert.equal(itemUsage(line(choy, choy.variants[0]), menu, inventory).size, 0);
    const dish = { id: 8, name: 'Salat', recipe: [null, { inventoryId: 'yoq', qty: 1 }, { qty: 1 }, { inventoryId: 'egg', qty: -1 }, { inventoryId: 'egg', qty: 1 }] };
    assert.deepEqual(asObj(itemUsage({ id: 8, quantity: 1 }, [dish], inventory)), { egg: 1 });
    assert.equal(itemUsage(line(osh, osh.variants[0]), menu, null).size, 0);
  });

  test("Bir masalliq retseptda ikki marta - qo'shiladi", () => {
    const dish = { id: 10, name: 'Kotlet', recipe: [{ inventoryId: 'meat', qty: 0.1 }, { inventoryId: 'meat', qty: 0.2 }] };
    assert.equal(itemUsage({ id: 10, quantity: 1 }, [dish], inventory).get('meat'), 0.3);
  });

  test("Menyudan o'chirilgan taom: qatordagi retsept nusxasi", () => {
    const deleted = { id: 99, name: 'Lag\'mon', price: 30000, quantity: 2, recipe: [{ inventoryId: 'meat', qty: 0.12 }] };
    assert.deepEqual(asObj(itemUsage(deleted, menu, inventory)), { meat: 0.24 });
  });
});

describe("Butun chek sarfi va ombordan ayirish (kassa, to'lovda)", () => {
  const order = {
    table: '3-Stol',
    items: [
      line(osh, osh.variants[0], 2),
      line(osh, osh.variants[1], 1),
      line(choy, choy.variants[0], 3),
      { id: 'delivery_fee', name: 'Yetkazish', price: 15000, quantity: 1, isDeliveryFee: true },
      null
    ]
  };

  test("Chek bo'yicha jami sarf va qaysi taomlar uchun", () => {
    const usage = orderUsage(order.items, menu, inventory);
    assert.deepEqual([...usage.keys()].sort(), ['meat', 'oil', 'rice']);
    assert.equal(usage.get('meat').amount, 0.405); // 0.3 + 0.105
    assert.equal(usage.get('rice').amount, 0.54);
    assert.equal(usage.get('oil').amount, 0.135);
    assert.deepEqual(usage.get('meat').dishes, ['Osh (1 porsiya) (x2)', 'Osh (0.7 porsiya) (x1)']);
    assert.equal(orderUsage(null, menu, inventory).size, 0);
  });

  test('Yetarli: qoldiq kamayadi, boshqa mahsulot o\'zgarmaydi, tarix uchun ma\'lumot', () => {
    const usage = orderUsage(order.items, menu, inventory);
    const { inventory: next, moves } = deductStock(inventory, usage, { lastUpdated: 'vaqt' });
    assert.equal(next.find(i => i.id === 'meat').quantity, 9.595);
    assert.equal(next.find(i => i.id === 'meat').qty, 9.595);
    assert.equal(next.find(i => i.id === 'meat').lastUpdated, 'vaqt');
    assert.equal(next.find(i => i.id === 'egg'), inventory.find(i => i.id === 'egg')); // tegilmadi
    assert.equal(inventory[0].quantity, 10); // asl ro'yxat o'zgarmaydi
    const meat = moves.find(m => m.id === 'meat');
    assert.deepEqual(
      [meat.before, meat.need, meat.deducted, meat.shortage, meat.after, meat.low, meat.unit],
      [10, 0.405, 0.405, 0, 9.595, false, 'kg']
    );
  });

  test("Yetmasa: qoldiq 0, yetmagan qismi kamomad; chegaradan past - ogohlantirish", () => {
    const usage = new Map([['rice', { amount: 6, dishes: ['Osh (x30)'] }], ['oil', 2.6]]);
    const { inventory: next, moves } = deductStock(inventory, usage);
    const rice = moves.find(m => m.id === 'rice');
    assert.deepEqual([rice.deducted, rice.shortage, rice.after, rice.low], [5, 1, 0, true]);
    assert.equal(next.find(i => i.id === 'rice').quantity, 0);
    const oil = moves.find(m => m.id === 'oil');
    assert.deepEqual([oil.deducted, oil.shortage, oil.after, oil.low], [2.6, 0, 0.4, true]); // 0.4 <= 0.5
  });

  test("Manfiy qoldiq (eski xato yozuv): ayirilgan miqdor manfiy chiqmaydi, hammasi kamomad", () => {
    const broken = [{ id: 'meat', name: "Go'sht", unit: 'kg', quantity: -2 }];
    const { inventory: next, moves } = deductStock(broken, new Map([['meat', 1]]));
    assert.deepEqual([moves[0].deducted, moves[0].shortage, moves[0].after], [0, 1, 0]);
    assert.equal(next[0].quantity, 0);
  });

  test("Kasr sonlar to'g'ri: 0.3 - 0.1 = 0.2 (0.19999999999999998 emas)", () => {
    const { moves } = deductStock([{ id: 'x', name: 'X', unit: 'kg', quantity: 0.3 }], new Map([['x', 0.1]]));
    assert.equal(moves[0].after, 0.2);
    assert.equal(moves[0].deducted, 0.1);
  });

  test("Sarf yo'q yoki ombor bo'sh - hech narsa o'zgarmaydi", () => {
    const { inventory: next, moves } = deductStock(inventory, new Map([['meat', 0]]));
    assert.equal(moves.length, 0);
    assert.equal(next[0], inventory[0]);
    assert.deepEqual(deductStock(null, new Map([['meat', 1]])), { inventory: [], moves: [] });
  });
});

describe('Band qilingan masalliq va qolgan porsiyalar (ofitsiant menyusi)', () => {
  const orders = [
    { id: 'a', status: 'Yangi', items: [line(osh, osh.variants[0], 2)] },
    { id: 'b', status: 'Tayyor', items: [line(osh, osh.variants[1], 1)] },
    { id: 'c', status: "To'langan", items: [line(osh, osh.variants[0], 10)] },
    { id: 'd', status: 'Qarz', items: [line(osh, osh.variants[0], 10)] },
    { id: 'e', status: 'Bekor qilindi', items: [line(osh, osh.variants[0], 10)] },
    { id: 'f', status: 'Arxiv', items: [line(osh, osh.variants[0], 10)] },
    { id: 'g', status: 'Yangi', inventoryDeducted: true, items: [line(osh, osh.variants[0], 10)] },
    null
  ];

  test("Faqat ochiq va hali ayirilmagan cheklar + savatchadagi yuborilmagan porsiyalar", () => {
    const reserved = reservedByOpenOrders(orders, menu, inventory, [
      { item: line(osh, osh.variants[0], 5, { sentQty: 2 }), qty: 3 },
      null
    ]);
    // 2 + 0.7 + 3 = 5.7 porsiya
    assert.deepEqual(asObj(reserved), { meat: 0.855, rice: 1.14, oil: 0.285 });
    assert.equal(reservedByOpenOrders(null, menu, inventory).size, 0);
  });

  test('Nechta porsiya qoldi va qaysi masalliq cheklayapti', () => {
    // go'sht 10/0.15 = 66, guruch 5/0.2 = 25, yog' 3/0.05 = 60
    assert.deepEqual(stockStatus(osh, osh.variants[0], inventory), { portions: 25, limitingName: 'Guruch' });
    assert.equal(portionsAvailable(osh, osh.variants[1], inventory), 35); // 5 / 0.14 = 35.7
    // band qilingani ayiriladi: 5 - 4.9 = 0.1 guruch
    assert.deepEqual(stockStatus(osh, osh.variants[0], inventory, new Map([['rice', 4.9]])), { portions: 0, limitingName: 'Guruch' });
    assert.equal(portionsAvailable(osh, osh.variants[0], inventory, new Map([['rice', 9]])), 0); // manfiy emas
  });

  test("Kasr bo'linma: 0.6 / 0.2 = 3 porsiya (2.9999 emas)", () => {
    const dish = { id: 11, name: 'Somsa', variants: [{ name: '1 dona', price: 8000 }], recipe: [{ inventoryId: 'm', qty: 0.2 }] };
    assert.equal(portionsAvailable(dish, dish.variants[0], [{ id: 'm', name: 'Un', unit: 'kg', quantity: 0.6 }]), 3);
  });

  test("Retsepti yo'q taom nazorat qilinmaydi (Infinity)", () => {
    assert.deepEqual(stockStatus(choy, choy.variants[0], inventory), { portions: Infinity, limitingName: null });
    assert.equal(portionsAvailable(null, null, inventory), Infinity);
  });
});
