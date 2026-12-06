// Mijoz darajasi va keshbek foizi (bonus). Yagona joy: kassa (CashierMode) va mijoz ilovasi (profil) shundan oladi.
// Daraja jami xariddan (totalSpent, so'm): 1 mln dan - Kumush, 3 mln dan - Oltin VIP.

export interface CustomerTierInfo {
  tierName: string;
  /** keshbek foizi: to'lovdan shuncha foiz bonus bo'lib qaytadi */
  percent: number;
  badgeClass: string;
}

export interface NextTierInfo {
  tierName: string;
  percent: number;
  /** keyingi darajagacha qolgan xarid (so'm) */
  need: number;
}

const TIERS: ReadonlyArray<CustomerTierInfo & { from: number }> = Object.freeze([
  { from: 3000000, tierName: '🥇 Oltin VIP', percent: 10, badgeClass: 'bg-amber-100 text-amber-800 border-amber-300' },
  { from: 1000000, tierName: '🥈 Kumush', percent: 7, badgeClass: 'bg-slate-200 text-slate-800 border-slate-300' },
  { from: 0, tierName: '🥉 Standart', percent: 5, badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300' }
]);

const spentOf = (totalSpent: unknown): number => Math.max(0, Number(totalSpent) || 0);

export function getCustomerTierInfo(totalSpent: unknown = 0): CustomerTierInfo {
  const spent = spentOf(totalSpent);
  const t = TIERS.find(x => spent >= x.from) || TIERS[TIERS.length - 1];
  return { tierName: t.tierName, percent: t.percent, badgeClass: t.badgeClass };
}

/** Keyingi daraja (eng yuqorisida - null) */
export function nextCustomerTier(totalSpent: unknown = 0): NextTierInfo | null {
  const spent = spentOf(totalSpent);
  const higher = [...TIERS].reverse().find(x => x.from > spent);
  return higher ? { tierName: higher.tierName, percent: higher.percent, need: higher.from - spent } : null;
}

/** Shu summadan taxminiy keshbek (kassa to'lovda aniq hisoblaydi) */
export const estimateCashback = (total: unknown, totalSpent: unknown = 0): number =>
  Math.round((Math.max(0, Number(total) || 0) * getCustomerTierInfo(totalSpent).percent) / 100);

// ---------------------------------------------------------------------------------------------
// Kassada bonus: ishlatish, keshbek va mijoz kartasini yangilash (CashierMode shu funksiyalardan).
// Tekshiruv: npm run test:bonus (tests/bonus.test.js)
// ---------------------------------------------------------------------------------------------

/** Musbat chekli son (manfiy, NaN, Infinity - 0) */
const positive = (x: unknown): number => {
  const n = Number(x);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** Yangi bonus kartasi uchun telefon raqamidagi eng kam raqamlar soni (90 123 45 67) */
export const BONUS_CARD_MIN_DIGITS = 9;

/**
 * Bazada topilmagan mijozga yangi bonus kartasi ochish mumkinmi: to'liq raqam (kamida 9 ta raqam).
 * Oldin maydonga istalgan 4 belgi (masalan, "1234" yoki qidiruv uchun yozilgan ism) yozilsa ham yangi mijoz
 * ochilib, keshbek o'sha "raqamga" yozilardi - keyin uni hech kim topa olmasdi.
 */
export const canOpenBonusCard = (phone: unknown): boolean =>
  String(phone ?? '').replace(/\D/g, '').length >= BONUS_CARD_MIN_DIGITS;

export interface BonusUseInput {
  /** mijozning bonus balansi (so'm) */
  balance: unknown;
  /** promo-kod va chegirmadan keyin to'lanadigan summa (bonusdan oldin) */
  payable: unknown;
  /** kassir kiritgan summa */
  requested: unknown;
  /** qarzga yozilsa bonus ishlatilmaydi */
  isDebt?: boolean;
}

/** Ishlatiladigan bonus: balansdan ham, to'lanadigan summadan ham oshmaydi, butun so'm (pastga) */
export function bonusToUse({ balance, payable, requested, isDebt = false }: BonusUseInput): { max: number; used: number } {
  const max = isDebt ? 0 : Math.floor(Math.min(positive(balance), positive(payable)));
  return { max, used: Math.min(max, Math.floor(positive(requested))) };
}

export interface CashbackInput {
  /** mijoz to'laydigan yakuniy summa (bonus ayirilgandan keyin): bonus bilan to'langan qismga keshbek yo'q */
  total: unknown;
  /** mijozning shu to'lovgacha jami xaridi (daraja shundan) */
  totalSpent?: unknown;
  /** bazada topilgan mijoz yoki yangi karta uchun to'liq raqam (canOpenBonusCard) */
  hasCustomer: boolean;
  isDebt?: boolean;
}

/** Shu chekdan mijozga yoziladigan keshbek (qarzga - yo'q) */
export function cashbackFor({ total, totalSpent = 0, hasCustomer, isDebt = false }: CashbackInput): { percent: number; amount: number } {
  const percent = getCustomerTierInfo(totalSpent).percent;
  const amount = hasCustomer && !isDebt ? estimateCashback(positive(total), totalSpent) : 0;
  return { percent, amount };
}

export interface CustomerPayment {
  /** ishlatilgan bonus */
  used: unknown;
  /** yozilgan keshbek */
  earned: unknown;
  /** jami xaridga qo'shiladigan summa (qarzga - 0) */
  paid: unknown;
  /** oxirgi tashrif (ko'rsatish uchun matn) */
  at?: string;
}

export interface CustomerBonusFields {
  bonusBalance: number;
  totalSpent: number;
  visitsCount: number;
}

/**
 * To'lovdan keyingi mijoz kartasi. customer - bazadagi ENG SO'NGGI yozuv (updateCustomers(prev => ...) ichida
 * chaqiring): oldin balans to'lov oynasi ochilgandagi nusxadan yozilardi va shu orada boshqa kassada
 * ishlatilgan yoki yozilgan bonus yo'qolardi. Balans 0 dan pastga tushmaydi.
 */
export function applyPaymentToCustomer<T extends object>(customer: T, { used, earned, paid, at }: CustomerPayment): T & CustomerBonusFields {
  const c = customer as Record<string, unknown>;
  return {
    ...customer,
    bonusBalance: Math.max(0, Math.round(positive(c.bonusBalance) - positive(used) + positive(earned))),
    totalSpent: Math.round(positive(c.totalSpent) + positive(paid)),
    visitsCount: Math.floor(positive(c.visitsCount)) + 1,
    ...(at !== undefined ? { lastVisit: at } : {})
  };
}
