// Kiosk buyurtmasi xodim ekranlarida (kassa, oshxona, ofitsiant): chekdagi kiosk belgisi (supabase/kiosk.sql yozadi).
//   order.kiosk = { id, name, place: 'here' | 'away', pay: 'cashier', lang, number, receiptKey }
//   order.kitchenHold = true - "Kassada to'layman", to'lov kutilmoqda (src/utils/kitchenFlow.ts -> isKitchenHeld)

type Dict = Record<string, unknown>;
const isObj = (x: unknown): x is Dict => x !== null && typeof x === 'object' && !Array.isArray(x);

export interface KioskOrderInfo {
  name: string;
  place: 'here' | 'away';
  number: number;
}

export function kioskInfoOf(order: unknown): KioskOrderInfo | null {
  if (!isObj(order) || !isObj(order.kiosk)) return null;
  const k = order.kiosk;
  const n = Number(k.number);
  return {
    name: typeof k.name === 'string' && k.name.trim() ? k.name.trim().slice(0, 60) : 'Kiosk',
    place: k.place === 'away' ? 'away' : 'here',
    number: Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
  };
}

/** Xodimga: mijoz qayerda yeydi */
export const kioskPlaceLabel = (place: 'here' | 'away'): string =>
  place === 'away' ? '🛍️ Olib ketadi (paketga)' : '🍽️ Shu yerda yeydi';
