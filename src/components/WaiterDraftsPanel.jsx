import React from 'react';
import { draftStats } from '../utils/drafts';
import { orderTypeInfo } from '../utils/orderType';

// Qoralamalar ro'yxati (6-bosqich, 1-qadam): oshxonaga hali yuborilmagan savatchalar (faqat shu qurilmada).
// Mantiq: src/utils/drafts.ts

const agoText = (ms, now) => {
  const min = Math.max(0, Math.round((now - (Number(ms) || 0)) / 60000));
  if (min < 1) return 'hozirgina';
  if (min < 60) return `${min} daq oldin`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} soat oldin`;
  return `${Math.floor(h / 24)} kun oldin`;
};

export default function WaiterDraftsPanel({ drafts = [], onOpen, onDelete, nowMs = Date.now() }) {
  const list = Array.isArray(drafts) ? drafts : [];

  if (list.length === 0) {
    return (
      <div className="rounded-3xl p-6 sm:p-8 bg-white dark:bg-gray-800 border border-gray-100 dark:border-gray-700 text-center space-y-2 animate-fade-in" data-testid="drafts-empty">
        <p className="text-3xl" aria-hidden="true">💾</p>
        <p className="font-black text-gray-900 dark:text-white">Qoralama yo'q</p>
        <p className="text-xs font-bold text-gray-500 max-w-md mx-auto">
          Savatchada "💾 Qoralama" ni bossangiz yoki oshxonaga yubormasdan stoldan chiqsangiz, taomlar shu yerda
          saqlanadi. Qoralama faqat shu qurilmada turadi va 3 kundan keyin o'chadi.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 animate-fade-in" data-testid="drafts-list">
      {list.map(d => {
        const info = orderTypeInfo(d.orderType);
        const st = draftStats(d);
        const names = (Array.isArray(d.items) ? d.items : [])
          .slice(0, 4)
          .map(it => `${Number(it?.quantity) || 1}× ${it?.name || 'Taom'}`)
          .join(', ');
        const who = d.delivery?.customerName || d.delivery?.phone || '';
        return (
          <div
            key={d.id}
            data-testid="draft-card"
            className="rounded-3xl p-4 border-2 border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-xs flex flex-col gap-3"
          >
            <div className="flex justify-between items-start gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-11 h-11 shrink-0 rounded-2xl bg-gray-100 dark:bg-gray-700 flex items-center justify-center text-xl">
                  {info.icon}
                </span>
                <div className="min-w-0">
                  <h3 className="font-black text-base text-gray-900 dark:text-white leading-tight truncate">
                    {d.label || d.table}
                  </h3>
                  <span className="text-[11px] font-bold text-gray-400 block truncate">
                    {[
                      String(d.label || d.table).startsWith(info.label) ? null : info.label,
                      d.orderId ? 'dozakaz' : 'yangi chek',
                      agoText(d.updatedAt, nowMs)
                    ].filter(Boolean).join(' • ')}
                  </span>
                </div>
              </div>
              <span className="shrink-0 px-2.5 py-1 rounded-xl bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 text-[10px] font-black uppercase">
                {st.portions} pors
              </span>
            </div>

            <p className="text-xs font-bold text-gray-600 dark:text-gray-300 break-words">
              {names}{d.items.length > 4 ? ` va yana ${d.items.length - 4} xil` : ''}
            </p>
            {(who || d.waiter) && (
              <p className="text-[11px] font-bold text-gray-400 truncate">
                {d.waiter ? `👤 ${d.waiter}` : ''}{who ? `${d.waiter ? ' • ' : ''}🛵 ${who}` : ''}
              </p>
            )}

            <div className="flex items-center gap-2 pt-2 border-t border-gray-100 dark:border-gray-700">
              <span className="flex-1 font-black text-sm text-amber-600 dark:text-amber-400">
                {st.subTotal.toLocaleString()} so'm
              </span>
              <button
                type="button"
                onClick={() => onDelete(d)}
                className="w-10 h-10 rounded-xl bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-300 hover:bg-red-100 font-black text-sm transition active:scale-95"
                title="Qoralamani o'chirish"
              >
                🗑
              </button>
              <button
                type="button"
                onClick={() => onOpen(d)}
                data-testid="draft-open"
                className="px-4 h-10 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-black text-xs transition active:scale-95"
              >
                ▶ Davom ettirish
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
