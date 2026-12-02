import React, { useCallback, useEffect, useMemo, useState } from 'react';
import useStoredValue from '../hooks/useStoredValue';
import { getOpenShift } from '../shift/shiftReport';
import { fetchSecurityEvents } from '../sync/staffAuth';
import {
  CATEGORY_LABEL, LEVEL_ICON, collectSuspicious, summarizeSuspicious, suspiciousTelegramLines
} from '../utils/suspiciousReport';
import { sendTelegramLines } from '../utils/telegramNotifier';
import { notify } from '../utils/notify';

// Statistika: "🚨 Shubhali amallar" (6-bosqich, 2-qadam). Hisob: src/utils/suspiciousReport.ts.
// Server jurnali (xato PIN, qurilmalar, ruxsatsiz urinish, chegirma chegarasi...) - supabase/security.sql -> pos_security_report,
// faqat Ega va "Jurnal" huquqli admin uchun; qolganlar - cheklar, smenalar va shu qurilmadagi audit jurnalidan.
// Davr - Statistika filtri (filtr yo'q - ochiq smena boshidan, smena yo'q - bugun). Smena yopilganda xulosa Telegramga o'zi boradi.

const timeOf = (ms) => (ms ? new Date(ms).toLocaleString([], { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
const fmt = (x) => `${Math.round(Number(x) || 0).toLocaleString()} so'm`;

const LEVEL_CLS = {
  alert: 'bg-red-50 dark:bg-red-500/10 border-red-200 dark:border-red-500/30',
  warn: 'bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/30',
  info: 'bg-gray-50 dark:bg-gray-900/50 border-gray-100 dark:border-gray-700'
};

const SERVER_NOTE = {
  logs_right: "ℹ️ Server jurnali (xato PIN, qurilmalar, ruxsatsiz urinishlar) faqat Ega va \"Jurnal\" huquqli adminga ko'rinadi.",
  offline: "📴 Server jurnalini olib bo'lmadi (internet). Faqat cheklar va shu qurilmadagi jurnal ko'rsatilmoqda.",
  missing: "⛔ Server jurnali yo'q: Supabase'da supabase/security.sql yangilanmagan (10-bo'lim).",
  error: "⚠️ Server jurnalini olib bo'lmadi."
};

export default function StatsSuspiciousReport({ orders = [], activeDateRange, cafeName = '' }) {
  const shifts = useStoredValue('pos_shifts');
  const auditLogs = useStoredValue('pos_audit_logs');
  const [server, setServer] = useState({ state: 'loading', events: null, reason: '' });
  const [category, setCategory] = useState('all');
  const [onlyImportant, setOnlyImportant] = useState(true);
  const [showAll, setShowAll] = useState(false);
  const [sending, setSending] = useState(false);

  const period = useMemo(() => {
    if (activeDateRange?.isFiltered) {
      return { startMs: activeDateRange.startMs, endMs: activeDateRange.endMs, label: activeDateRange.label || 'Tanlangan davr' };
    }
    const now = Date.now();
    const open = getOpenShift(Array.isArray(shifts) ? shifts : []);
    if (open?.openedAt) return { startMs: Number(open.openedAt), endMs: now, label: `Joriy smena (${timeOf(open.openedAt)} dan)` };
    const d = new Date();
    return { startMs: new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), endMs: now, label: 'Bugun' };
  }, [activeDateRange, shifts]);

  const load = useCallback(async () => {
    setServer(s => ({ ...s, state: 'loading' }));
    const res = await fetchSecurityEvents(period.startMs, Math.max(period.endMs, Date.now()));
    setServer(res.ok ? { state: 'ok', events: res.events, reason: '' } : { state: 'none', events: null, reason: res.reason });
  }, [period.startMs, period.endMs]);

  useEffect(() => {
    load();
  }, [load]);

  const items = useMemo(() => collectSuspicious({
    orders,
    auditLogs: Array.isArray(auditLogs) ? auditLogs : [],
    shifts: Array.isArray(shifts) ? shifts : [],
    serverEvents: server.events,
    range: { startMs: period.startMs, endMs: Math.max(period.endMs, Date.now()) }
  }), [orders, auditLogs, shifts, server.events, period]);
  const summary = useMemo(() => summarizeSuspicious(items), [items]);

  const filtered = items.filter(i => (category === 'all' || i.category === category) && (!onlyImportant || i.level !== 'info'));
  const visible = showAll ? filtered : filtered.slice(0, 10);

  const handleSend = async () => {
    setSending(true);
    const res = await sendTelegramLines(
      suspiciousTelegramLines(items, period.label, cafeName, { serverIncluded: server.state === 'ok' }),
      'manual'
    );
    setSending(false);
    notify(res?.ok
      ? '✅ Telegramga yuborildi'
      : `⚠️ Yuborilmadi: ${res?.error || res?.reason || "Telegram sozlanmagan yoki o'chiq"}`);
  };

  return (
    <div className="bg-white dark:bg-gray-800 p-5 md:p-7 rounded-3xl shadow-xs border border-gray-100 dark:border-gray-700 space-y-5" data-testid="suspicious-report">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div>
          <h3 className="text-lg md:text-xl font-black text-gray-900 dark:text-white">🚨 Shubhali amallar</h3>
          <p className="text-xs font-bold text-gray-500 mt-1">
            {period.label} • xato PIN, chegirma, bekor qilish, pul qaytarish, xavfsizlik sozlamalari
          </p>
        </div>
        <div className="flex gap-2 shrink-0">
          <button
            type="button"
            onClick={load}
            disabled={server.state === 'loading'}
            className="px-3 py-2.5 rounded-xl bg-gray-100 dark:bg-gray-900 text-gray-700 dark:text-gray-200 text-xs font-black transition active:scale-95 disabled:opacity-50"
          >
            🔄
          </button>
          <button
            type="button"
            onClick={handleSend}
            disabled={sending}
            className="px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-xs font-black transition active:scale-95 disabled:opacity-50"
          >
            {sending ? 'Yuborilmoqda...' : '📤 Telegramga yuborish'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div className={`p-4 rounded-2xl border ${LEVEL_CLS.alert}`}>
          <p className="text-[11px] font-black uppercase tracking-wider text-red-600 dark:text-red-400">🚨 Xavfli</p>
          <p className="text-2xl font-black text-gray-900 dark:text-white mt-1" data-testid="suspicious-alerts">{summary.alerts}</p>
        </div>
        <div className={`p-4 rounded-2xl border ${LEVEL_CLS.warn}`}>
          <p className="text-[11px] font-black uppercase tracking-wider text-amber-600 dark:text-amber-400">⚠️ E'tibor</p>
          <p className="text-2xl font-black text-gray-900 dark:text-white mt-1">{summary.warns}</p>
        </div>
        <div className={`p-4 rounded-2xl border ${LEVEL_CLS.info}`}>
          <p className="text-[11px] font-black uppercase tracking-wider text-gray-500">ℹ️ Ma'lumot</p>
          <p className="text-2xl font-black text-gray-900 dark:text-white mt-1">{summary.infos}</p>
        </div>
      </div>

      {server.state === 'loading' ? (
        <p className="text-[11px] font-bold text-gray-400">⏳ Server jurnali yuklanmoqda...</p>
      ) : server.state === 'none' ? (
        <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300">{SERVER_NOTE[server.reason] || SERVER_NOTE.error}</p>
      ) : null}

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setCategory('all')}
          className={`px-3 py-1.5 rounded-full text-[11px] font-black transition ${category === 'all' ? 'bg-brand-600 text-white' : 'bg-gray-100 dark:bg-gray-900 text-gray-600 dark:text-gray-300'}`}
        >
          Hammasi ({summary.total})
        </button>
        {summary.byCategory.map(c => (
          <button
            key={c.key}
            type="button"
            onClick={() => setCategory(c.key)}
            className={`px-3 py-1.5 rounded-full text-[11px] font-black transition ${category === c.key ? 'bg-brand-600 text-white' : 'bg-gray-100 dark:bg-gray-900 text-gray-600 dark:text-gray-300'}`}
          >
            {c.label} {c.count}{c.alerts ? ` 🚨${c.alerts}` : ''}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-1.5 text-[11px] font-black text-gray-500 dark:text-gray-400 cursor-pointer">
          <input type="checkbox" checked={onlyImportant} onChange={e => setOnlyImportant(e.target.checked)} />
          Faqat xavfli va e'tibor
        </label>
      </div>

      {summary.byStaff.length > 0 && (
        <p className="text-[11px] font-bold text-gray-500 dark:text-gray-400">
          👤 Xodimlar: {summary.byStaff.slice(0, 6).map(s => `${s.key} - ${s.count}${s.alerts ? ` (🚨${s.alerts})` : ''}`).join(' • ')}
        </p>
      )}

      {filtered.length === 0 ? (
        <p className="text-center text-sm font-bold text-gray-400 py-6">✅ Bu davrda shubhali amal yo'q</p>
      ) : (
        <ul className="space-y-2">
          {visible.map(i => (
            <li key={i.id} className={`p-3 rounded-2xl border ${LEVEL_CLS[i.level]}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-black text-gray-900 dark:text-white break-words">
                    {LEVEL_ICON[i.level]} {i.title}
                  </p>
                  <p className="text-[10px] font-bold text-gray-500 mt-0.5">
                    {timeOf(i.at)} • {CATEGORY_LABEL[i.category]}{i.who ? ` • 👤 ${i.who}` : ''}{i.device ? ` • 📱 ${i.device}` : ''}
                  </p>
                </div>
                {i.amount > 0 && <span className="shrink-0 text-xs font-black text-red-600 dark:text-red-400">{fmt(i.amount)}</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {filtered.length > 10 && (
        <button
          type="button"
          onClick={() => setShowAll(v => !v)}
          className="w-full py-2 rounded-xl text-xs font-black text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-900 hover:bg-gray-200 dark:hover:bg-gray-700 transition"
        >
          {showAll ? 'Qisqartirish' : `Hammasini ko'rish (${filtered.length})`}
        </button>
      )}
    </div>
  );
}
