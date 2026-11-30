import React, { useEffect, useMemo, useRef } from 'react';
import { CLOSED_ORDER_STATUSES, TAKEAWAY_TABLE } from '../constants/orderStatus';

// Mijoz telefonidan kelgan QR-buyurtma so'rovlari (supabase/qr.sql -> pos_qr_requests) va mijoz ilovasidan
// olib ketish buyurtmalari (supabase/app.sql, source 'app'). Ofitsiant/kassir/admin ekranida chiqadi:
// "Qabul qilish" -> buyurtma oshxonaga tushadi.

const beep = () => {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1175, ctx.currentTime + 0.15);
    gain.gain.setValueAtTime(0.25, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.5);
  } catch {
    // ovoz bloklangan
  }
};

export default function QrRequestsPanel({ requests, orders, onAccept, onReject }) {
  const pending = useMemo(
    () => (Array.isArray(requests) ? requests : []).filter(r => r && r.status === 'pending'),
    [requests]
  );
  // Ochiq cheki bor stollar: so'rov shu chekka qo'shiladi (dozakaz)
  const busyTables = useMemo(() => new Set(
    (Array.isArray(orders) ? orders : [])
      .filter(o => o && o.table !== TAKEAWAY_TABLE && !CLOSED_ORDER_STATUSES.includes(o.status))
      .map(o => String(o.table))
  ), [orders]);

  const prevCount = useRef(pending.length);
  useEffect(() => {
    if (pending.length > prevCount.current) beep();
    prevCount.current = pending.length;
  }, [pending.length]);

  if (pending.length === 0) return null;

  return (
    <div className="mb-4 space-y-3" data-testid="qr-requests">
      {pending.map(req => {
        const items = Array.isArray(req.items) ? req.items : [];
        const total = Number(req.subTotal || 0);
        // Mijoz ilovasidan (supabase/app.sql): olib ketish, raqam doim tasdiqlangan, olib ketish vaqti bilan
        const isApp = req.source === 'app';
        const pickup = req.pickup && typeof req.pickup === 'object' ? req.pickup : {};
        const isTakeaway = req.table === TAKEAWAY_TABLE;
        return (
          <div
            key={req.id}
            className="p-4 rounded-2xl bg-sky-50 dark:bg-sky-900/30 border-2 border-sky-300 dark:border-sky-700 flex flex-col md:flex-row md:items-center gap-3"
          >
            <div className="flex-1 min-w-0">
              {isApp ? (
                <p className="font-black text-sky-900 dark:text-sky-100" data-testid="qr-request-app">
                  📲 Ilova: olib ketish
                  <span className="ml-2 text-xs font-bold text-sky-700 dark:text-sky-300">{req.time}</span>
                  <span className="ml-2 text-xs font-black text-violet-700 dark:text-violet-300">
                    🕒 {pickup.asap !== false ? 'imkon qadar tez' : `olib ketadi: ${String(pickup.time || '')}`}
                  </span>
                </p>
              ) : (
                <p className="font-black text-sky-900 dark:text-sky-100">
                  📱 QR-buyurtma: {req.table}
                  <span className="ml-2 text-xs font-bold text-sky-700 dark:text-sky-300">{req.time}</span>
                </p>
              )}
              <p className="text-sm font-bold text-gray-700 dark:text-gray-200 break-words">
                {items.map(it => `${it.name} ×${it.quantity}`).join(', ')}
              </p>
              {req.note && <p className="text-xs font-bold text-red-600 dark:text-red-300">Izoh: {req.note}</p>}
              <p className="text-xs font-black text-sky-700 dark:text-sky-300 mt-0.5">
                {total.toLocaleString()} so'm (xizmat haqisiz)
              </p>
              {/* Ofitsiant qaror qilishi uchun: stol bandmi, mijoz QR stikerni skaner qilganmi */}
              <p className="text-[11px] font-black mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                {isTakeaway ? (
                  <span className="text-emerald-700 dark:text-emerald-300">🛍️ Olib ketish: yangi chek ochiladi</span>
                ) : (
                  <span className={busyTables.has(String(req.table)) ? 'text-amber-700 dark:text-amber-300' : 'text-emerald-700 dark:text-emerald-300'}>
                    {busyTables.has(String(req.table)) ? "🍽️ Stol band: ochiq chekka qo'shiladi" : "🪑 Stol bo'sh: yangi chek ochiladi"}
                  </span>
                )}
                {req.keyOk === true && <span className="text-emerald-700 dark:text-emerald-300">🔐 Stoldagi QR skaner qilingan</span>}
                {req.keyOk === false && <span className="text-red-600 dark:text-red-300">⚠️ Eski yoki qo'lda yozilgan havola: stolda mijoz borligini tekshiring</span>}
                {req.geoChecked && <span className="text-emerald-700 dark:text-emerald-300">📍 Kafe ichidan</span>}
                {/* Mijoz raqami Telegram bot orqali tasdiqlangan (supabase/phone.sql): xodimga faqat yashirin raqam */}
                {req.customer && typeof req.customer === 'object' && req.customer.verified === 'telegram' && (
                  <span className="text-emerald-700 dark:text-emerald-300" data-testid="qr-request-customer">
                    ✅ Tasdiqlangan mijoz{req.customer.name ? `: ${String(req.customer.name)}` : ''}
                    {req.customer.phoneMasked ? `, ${String(req.customer.phoneMasked)}` : ''} (Telegram)
                  </span>
                )}
              </p>
            </div>
            <div className="flex gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onReject(req)}
                className="px-4 py-2.5 rounded-xl bg-white dark:bg-gray-800 border border-red-200 dark:border-red-800 text-red-600 dark:text-red-300 font-black text-sm"
              >
                Rad etish
              </button>
              <button
                type="button"
                onClick={() => onAccept(req)}
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm"
              >
                ✅ Qabul qilish
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
