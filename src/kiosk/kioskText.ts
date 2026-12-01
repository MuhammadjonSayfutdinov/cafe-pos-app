// Kiosk va raqamli chek matnlari: o'zbek (lotin), rus, ingliz. Taom va toifa nomlari menyudagidek (admin yozgan).
// Yangi matn qo'shsangiz uch tilda ham yozing (tests/kiosk.test.js tekshiradi).

import type { KioskLang } from './kioskLogic';

type Entry = Readonly<Record<KioskLang, string>>;

export const KIOSK_LANG_LABEL: Readonly<Record<KioskLang, string>> = Object.freeze({
  uz: "O'zbekcha",
  ru: 'Русский',
  en: 'English'
});

export const KIOSK_TEXT = Object.freeze({
  welcome: { uz: 'Xush kelibsiz!', ru: 'Добро пожаловать!', en: 'Welcome!' },
  tapToStart: { uz: 'Buyurtma berish uchun tilni tanlang', ru: 'Выберите язык, чтобы сделать заказ', en: 'Choose a language to start your order' },
  whereEat: { uz: 'Qayerda tanovul qilasiz?', ru: 'Где будете есть?', en: 'Where will you eat?' },
  eatHere: { uz: 'Shu yerda', ru: 'Здесь', en: 'Eat here' },
  eatHereSub: { uz: 'Kafe ichida', ru: 'В кафе', en: 'In the cafe' },
  takeAway: { uz: 'Olib ketaman', ru: 'С собой', en: 'Take away' },
  takeAwaySub: { uz: 'Paketga solib beramiz', ru: 'Упакуем для вас', en: 'Packed to go' },
  all: { uz: 'Hammasi', ru: 'Все', en: 'All' },
  popular: { uz: 'Ommabop', ru: 'Популярное', en: 'Popular' },
  categories: { uz: 'Toifalar', ru: 'Категории', en: 'Categories' },
  cart: { uz: 'Savat', ru: 'Корзина', en: 'Cart' },
  cartEmpty: { uz: "Savat bo'sh", ru: 'Корзина пуста', en: 'Your cart is empty' },
  cartEmptyHint: { uz: 'Taomni tanlang va «+» ni bosing', ru: 'Выберите блюдо и нажмите «+»', en: 'Pick a dish and tap «+»' },
  addToCart: { uz: "Savatga qo'shish", ru: 'В корзину', en: 'Add to cart' },
  inCart: { uz: 'Savatda: {n}', ru: 'В корзине: {n}', en: 'In cart: {n}' },
  pcs: { uz: '{n} ta', ru: '{n} шт.', en: '{n} pcs' },
  from: { uz: 'dan', ru: 'от', en: 'from' },
  total: { uz: 'Jami', ru: 'Итого', en: 'Total' },
  subtotal: { uz: 'Taomlar', ru: 'Блюда', en: 'Items' },
  discount: { uz: 'Chegirma', ru: 'Скидка', en: 'Discount' },
  checkout: { uz: 'Buyurtma berish', ru: 'Оформить заказ', en: 'Checkout' },
  back: { uz: 'Orqaga', ru: 'Назад', en: 'Back' },
  close: { uz: 'Yopish', ru: 'Закрыть', en: 'Close' },
  cancelOrder: { uz: 'Bekor qilish', ru: 'Отменить', en: 'Cancel' },
  cancelConfirm: { uz: 'Buyurtma bekor qilinsinmi? Savat tozalanadi.', ru: 'Отменить заказ? Корзина будет очищена.', en: 'Cancel the order? Your cart will be cleared.' },
  yesCancel: { uz: 'Ha, bekor qilish', ru: 'Да, отменить', en: 'Yes, cancel' },
  noContinue: { uz: "Yo'q, davom etaman", ru: 'Нет, продолжить', en: 'No, continue' },
  yourOrder: { uz: 'Buyurtmangiz', ru: 'Ваш заказ', en: 'Your order' },
  payment: { uz: "To'lov usuli", ru: 'Способ оплаты', en: 'Payment method' },
  payAtCashier: { uz: "Kassada to'layman", ru: 'Оплачу на кассе', en: 'Pay at the counter' },
  payAtCashierSub: { uz: 'Naqd pul yoki karta bilan', ru: 'Наличными или картой', en: 'Cash or card' },
  payNoteHold: {
    uz: "Kassada raqamingizni ayting va to'lang - taomingiz to'lovdan keyin tayyorlana boshlaydi.",
    ru: 'Назовите номер на кассе и оплатите - блюда начнут готовить сразу после оплаты.',
    en: 'Tell your number at the counter and pay - we start cooking right after payment.'
  },
  payNoteNow: {
    uz: "Taomingiz hozir tayyorlana boshlaydi. To'lovni kassada qiling.",
    ru: 'Блюда начнут готовить прямо сейчас. Оплатите на кассе.',
    en: 'We start cooking right away. Please pay at the counter.'
  },
  confirmOrder: { uz: 'Buyurtmani tasdiqlash', ru: 'Подтвердить заказ', en: 'Place order' },
  sending: { uz: 'Yuborilmoqda...', ru: 'Отправляем...', en: 'Sending...' },
  orderNumber: { uz: 'Buyurtma raqami', ru: 'Номер заказа', en: 'Order number' },
  thanks: { uz: 'Rahmat! Buyurtmangiz qabul qilindi', ru: 'Спасибо! Заказ принят', en: 'Thank you! Your order is placed' },
  goToCashier: { uz: "Kassaga boring, raqamni ayting va to'lang", ru: 'Подойдите к кассе, назовите номер и оплатите', en: 'Go to the counter, tell your number and pay' },
  waitNumber: { uz: 'Raqamingiz chaqirilganda taomni oling', ru: 'Заберите заказ, когда назовут ваш номер', en: 'Pick up your food when your number is called' },
  scanReceipt: { uz: 'Raqamli chek: telefon kamerasi bilan skaner qiling', ru: 'Электронный чек: отсканируйте камерой телефона', en: 'Digital receipt: scan with your phone camera' },
  newOrder: { uz: 'Yangi buyurtma', ru: 'Новый заказ', en: 'New order' },
  closesIn: { uz: 'Ekran {n} soniyada yopiladi', ru: 'Экран закроется через {n} с', en: 'This screen closes in {n} s' },
  stillHere: { uz: 'Hali shu yerdamisiz?', ru: 'Вы ещё здесь?', en: 'Are you still there?' },
  stillHereSub: { uz: '{n} soniyadan keyin buyurtma bekor qilinadi', ru: 'Через {n} с заказ будет отменён', en: 'Your order will be cleared in {n} s' },
  continue: { uz: 'Davom etaman', ru: 'Продолжить', en: 'Continue' },
  startOver: { uz: 'Boshidan boshlash', ru: 'Начать заново', en: 'Start over' },
  size: { uz: 'Porsiya', ru: 'Порция', en: 'Size' },
  quantity: { uz: 'Soni', ru: 'Количество', en: 'Quantity' },
  removed: { uz: 'Tugagan taomlar savatdan olindi: {list}', ru: 'Закончились и убраны из корзины: {list}', en: 'Sold out and removed from cart: {list}' },
  priceChanged: { uz: "Narxlar yangilandi, jami summani tekshiring", ru: 'Цены обновились, проверьте сумму', en: 'Prices were updated, please check the total' },
  errorNetwork: {
    uz: "Internet aloqasi yo'q. Qayta urinib ko'ring yoki kassaga murojaat qiling.",
    ru: 'Нет связи. Попробуйте ещё раз или обратитесь на кассу.',
    en: 'No connection. Please try again or ask at the counter.'
  },
  errorOrder: { uz: "Buyurtmani yuborib bo'lmadi", ru: 'Не удалось отправить заказ', en: 'Could not place the order' },
  errorBusy: {
    uz: "Hozir buyurtmalar juda ko'p. Iltimos, kassaga murojaat qiling.",
    ru: 'Сейчас слишком много заказов. Пожалуйста, обратитесь на кассу.',
    en: 'Too many orders right now. Please ask at the counter.'
  },
  retry: { uz: 'Qayta urinish', ru: 'Повторить', en: 'Try again' },
  outOfOrder: { uz: 'Kiosk vaqtincha ishlamayapti', ru: 'Киоск временно не работает', en: 'This kiosk is temporarily unavailable' },
  outOfOrderSub: { uz: 'Iltimos, buyurtmani kassada bering', ru: 'Пожалуйста, сделайте заказ на кассе', en: 'Please order at the counter' },
  menuEmpty: { uz: "Menyu hozircha bo'sh", ru: 'Меню пока пусто', en: 'The menu is empty for now' },
  maxQty: { uz: "Bitta taomdan ko'pi bilan {n} ta", ru: 'Не больше {n} шт. одного блюда', en: 'Up to {n} of one item' },
  hereTag: { uz: 'Shu yerda', ru: 'Здесь', en: 'Eat here' },
  awayTag: { uz: 'Olib ketish', ru: 'С собой', en: 'Take away' },
  language: { uz: 'Til', ru: 'Язык', en: 'Language' },
  // Raqamli chek sahifasi
  receipt: { uz: 'Chek', ru: 'Чек', en: 'Receipt' },
  receiptNotFound: { uz: 'Chek topilmadi', ru: 'Чек не найден', en: 'Receipt not found' },
  receiptNotFoundSub: {
    uz: "Havola noto'g'ri yoki chek o'chirilgan. Kassaga murojaat qiling.",
    ru: 'Ссылка неверна или чек удалён. Обратитесь на кассу.',
    en: 'The link is invalid or the receipt was removed. Please ask at the counter.'
  },
  paid: { uz: "To'langan", ru: 'Оплачен', en: 'Paid' },
  notPaid: { uz: "To'lanmagan", ru: 'Не оплачен', en: 'Not paid' },
  stagePay: { uz: "Kassada to'lang", ru: 'Оплатите на кассе', en: 'Please pay at the counter' },
  stageCooking: { uz: 'Tayyorlanmoqda', ru: 'Готовится', en: 'Being prepared' },
  stageReady: { uz: 'Tayyor! Olib keting', ru: 'Готово! Заберите заказ', en: 'Ready! Please pick it up' },
  stageDone: { uz: 'Berildi. Yoqimli ishtaha!', ru: 'Выдан. Приятного аппетита!', en: 'Served. Enjoy your meal!' },
  stageCancelled: { uz: 'Bekor qilindi', ru: 'Отменён', en: 'Cancelled' },
  autoRefresh: { uz: "Holat o'zi yangilanadi", ru: 'Статус обновляется автоматически', en: 'Status updates automatically' },
  currency: { uz: "so'm", ru: 'сум', en: 'sum' }
} satisfies Record<string, Entry>);

export type KioskTextKey = keyof typeof KIOSK_TEXT;

/** Matn: kt('ru', 'pcs', { n: 3 }) -> "3 шт." */
export function kt(lang: KioskLang, key: KioskTextKey, vars: Record<string, string | number> = {}): string {
  const entry: Entry = KIOSK_TEXT[key];
  const raw = (entry && (entry[lang] || entry.uz)) || String(key);
  return raw.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

/** Pul: "25 000 so'm" / "25 000 сум" / "25 000 sum" */
export function kioskMoney(n: unknown, lang: KioskLang = 'uz'): string {
  const v = Math.round(Number(n) || 0);
  const s = Math.abs(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${v < 0 ? '-' : ''}${s} ${kt(lang, 'currency')}`;
}
