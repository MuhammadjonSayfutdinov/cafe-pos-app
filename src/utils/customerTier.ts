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
