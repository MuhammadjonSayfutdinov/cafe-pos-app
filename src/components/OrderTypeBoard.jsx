import React from 'react';
import { DELIVERY_STATUS } from '../constants/orderStatus';
import { isKitchenHeld, kitchenSummary, unackedRejections } from '../utils/kitchenFlow';
import { calcOrderTotals } from '../utils/orderTotals';
import { ORDER_TYPES, openOrdersOfType } from '../utils/orderType';
import { getDeliveryStatus } from '../utils/delivery';
import { orderLabel } from '../utils/takeaway';

// Buyurtma turi bitta joyda (6-bosqich, 1-qadam): ofitsiant ekranining tepasidagi tanlov
// "🪑 Zalda | 🛍️ Olib ketish | 🛵 Yetkazish | 💾 Qoralamalar" va olib ketish / yetkazish cheklari ro'yxati.
// Tur qoidasi: src/utils/orderType.ts. Summa: calcOrderTotals.

const orderTotal = (o) => calcOrderTotals({
  items: o?.items,
  serviceFeePercent: o?.serviceFee ?? o?.serviceFeePercent ?? 0,
  table: o?.table
}).total;

/** Shu turdagi ochiq cheklarda oshxona xabari bormi (tayyor porsiya yoki rad etilgan taom) */
export function typeAlerts(orders) {
  const out = { dine_in: 0, takeaway: 0, delivery: 0 };
  ORDER_TYPES.forEach(t => {
    openOrdersOfType(orders, t.id).forEach(o => {
      if (kitchenSummary(o).ready > 0 || unackedRejections(o) > 0) out[t.id] += 1;
    });
  });
  return out;
}

export function OrderTypeTabs({ value, onChange, counts = {}, alerts = {}, draftsCount = 0 }) {
  const tabs = [
    ...ORDER_TYPES.map(t => ({ id: t.id, icon: t.icon, label: t.label, short: t.label, count: counts[t.id] || 0, alert: alerts[t.id] || 0 })),
    { id: 'drafts', icon: '💾', label: 'Qoralamalar', short: 'Qoralama', count: draftsCount, alert: 0 }
  ];
  return (
    <div
      role="tablist"
      aria-label="Buyurtma turi"
      className="mb-4 grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1.5 bg-white dark:bg-gray-800 rounded-3xl shadow-xs border border-gray-100 dark:border-gray-700"
    >
      {tabs.map(tab => {
        const active = value === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            data-testid={`order-type-${tab.id}`}
            onClick={() => onChange(tab.id)}
            className={`relative min-w-0 px-3 py-3 rounded-2xl font-black text-sm flex items-center justify-center gap-2 transition active:scale-95 ${
              active
                ? 'bg-amber-500 text-white shadow-md shadow-amber-500/25'
                : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
            }`}
          >
            <span aria-hidden="true">{tab.icon}</span>
            {/* Planshetda (4 ustun, chap menyu bilan) qisqa nom */}
            <span className="truncate sm:hidden lg:inline">{tab.label}</span>
            <span className="truncate hidden sm:inline lg:hidden">{tab.short}</span>
            <span className={`min-w-6 px-1.5 py-0.5 rounded-full text-[11px] ${
              active ? 'bg-white/25 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-300'
            }`}>
              {tab.count}
            </span>
            {tab.alert > 0 && !active && (
              <span
                className="absolute top-1.5 right-2 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-gray-800 animate-pulse"
                title="Oshxona xabari bor"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

const DELIVERY_LABEL = {
  [DELIVERY_STATUS.ON_WAY]: "🛵 yo'lda",
  [DELIVERY_STATUS.DELIVERED]: '✅ yetkazildi'
};

/** Olib ketish yoki yetkazish cheklari: har biri karta + "➕ Yangi" karta */
export default function OrderTypeBoard({ type, orders = [], onSelect, onNew, newLabel, newHint }) {
  const list = openOrdersOfType(orders, type);
  const isDelivery = type === 'delivery';

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-3 gap-4 animate-fade-in" data-testid={`order-board-${type}`}>
      <button
        type="button"
        onClick={onNew}
        data-testid={`order-new-${type}`}
        className={`rounded-3xl p-4 border-2 border-dashed text-left transition active:scale-95 flex flex-col justify-center gap-1.5 min-h-[132px] ${
          isDelivery
            ? 'border-orange-300 dark:border-orange-800 bg-orange-50/60 dark:bg-orange-950/20 hover:border-orange-500'
            : 'border-indigo-300 dark:border-indigo-800 bg-indigo-50/60 dark:bg-indigo-950/20 hover:border-indigo-500'
        }`}
      >
        <span className={`w-11 h-11 rounded-2xl flex items-center justify-center text-xl font-black text-white shadow-xs ${
          isDelivery ? 'bg-orange-500' : 'bg-indigo-600'
        }`}>
          ➕
        </span>
        <span className="font-black text-base text-gray-900 dark:text-white">{newLabel}</span>
        {newHint && <span className="text-[11px] font-bold text-gray-500 dark:text-gray-400">{newHint}</span>}
      </button>

      {list.map(o => {
        const k = kitchenSummary(o);
        const rejected = unackedRejections(o);
        const portions = (Array.isArray(o.items) ? o.items : []).reduce(
          (s, it) => s + (it && !it.isDeliveryFee ? Math.max(0, Number(it.quantity ?? it.qty ?? 0) || 0) : 0), 0
        );
        const dStatus = isDelivery ? getDeliveryStatus(o) : null;
        const courierText = isDelivery
          ? (DELIVERY_LABEL[dStatus] || (o.delivery?.courier ? `👤 ${o.delivery.courier}` : '⏳ kuryer kutmoqda'))
          : null;
        return (
          <div
            key={o.id}
            role="button"
            tabIndex={0}
            data-testid={`order-card-${type}`}
            onClick={() => onSelect(o)}
            onKeyDown={e => { if (e.key === 'Enter') onSelect(o); }}
            className={`rounded-3xl p-4 border-2 cursor-pointer transition-all bg-white dark:bg-gray-800 shadow-xs hover:shadow-md flex flex-col gap-2.5 ${
              rejected > 0
                ? 'border-red-400 dark:border-red-700'
                : k.ready > 0
                ? 'border-emerald-400 dark:border-emerald-600'
                : isDelivery
                ? 'border-orange-200 dark:border-orange-900/60'
                : 'border-indigo-200 dark:border-indigo-900/60'
            }`}
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <span className={`w-11 h-11 shrink-0 rounded-2xl flex items-center justify-center text-xl text-white shadow-xs ${
                isDelivery ? 'bg-orange-500' : 'bg-indigo-600'
              }`}>
                {isDelivery ? '🛵' : '🛍️'}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-black text-base sm:text-lg text-gray-900 dark:text-white leading-tight break-words min-w-0">
                    {orderLabel(o)}
                  </h3>
                  <span className={`shrink-0 px-2.5 py-1 rounded-xl text-[10px] font-black uppercase whitespace-nowrap ${
                    k.ready > 0
                      ? 'bg-emerald-500 text-white'
                      : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200'
                  }`}>
                    {k.ready > 0 ? `🔔 ${k.ready} tayyor` : isKitchenHeld(o) ? "💳 To'lov kutilmoqda" : o.status}
                  </span>
                </div>
                <span className="text-[11px] font-bold text-gray-400 block truncate mt-0.5">
                  {o.time ? `🕒 ${o.time} • ` : ''}👤 {o.waiterName || o.waiter || 'Ofitsiant'}
                </span>
              </div>
            </div>

            {rejected > 0 && (
              <div className="px-3 py-2 rounded-2xl bg-red-600 text-white text-[11px] font-black">
                ❌ Oshxona taomni rad etdi: chekni oching
              </div>
            )}

            {isDelivery && (
              <div className="text-[11px] font-bold text-gray-600 dark:text-gray-300 space-y-0.5 min-w-0">
                <p className="truncate">👤 {o.delivery?.customerName || 'Mijoz'} • 📞 {o.delivery?.phone || '—'}</p>
                {o.delivery?.address && <p className="truncate">📍 {o.delivery.address}</p>}
                <p className="font-black text-orange-600 dark:text-orange-400">{courierText}</p>
              </div>
            )}

            <div className="flex flex-wrap justify-between items-center gap-x-3 gap-y-1 pt-2 mt-auto border-t border-gray-100 dark:border-gray-700 text-xs font-black">
              <span className="text-gray-500">
                {portions} porsiya{k.pending > 0 ? ` • 👨‍🍳 ${k.pending} oshxonada` : ''}
              </span>
              <span className="text-amber-600 dark:text-amber-400 whitespace-nowrap">{orderTotal(o).toLocaleString()} so'm</span>
            </div>
          </div>
        );
      })}

      {list.length === 0 && (
        <div className="2xl:col-span-2 rounded-3xl p-5 border border-gray-100 dark:border-gray-700 bg-white dark:bg-gray-800 text-sm font-bold text-gray-400 flex items-center">
          {isDelivery ? "Ochiq yetkazish buyurtmasi yo'q" : "Ochiq olib ketish cheki yo'q"}
        </div>
      )}
    </div>
  );
}
