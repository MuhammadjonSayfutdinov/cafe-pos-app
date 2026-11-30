import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BOOKING_STATUS, bookingCustomerLabel, bookingStatusOf, splitBookingsForStaff } from '../utils/bookings';
import { dayLabel } from '../utils/cafeTime';
import { callRpc } from '../sync/engine';
import { formatPhone } from '../qr/phoneVerify';

// Mijoz ilovasidan kelgan stol bronlari (pos_bookings, supabase/app.sql). Ofitsiant/kassir/admin ekranining tepasida:
//  - kutilayotgan bron: stol tanlab "✅ Tasdiqlash" yoki "Rad etish" (sabab mijozga ko'rinadi);
//  - bugungi tasdiqlanganlar: "🪑 Keldi", "Kelmadi", "📌 Xaritaga" (ofitsiant stollar xaritasida bron belgisi);
//  - keyingi kunlar - yig'ma ro'yxat.
// Mijoz raqami yozuvda yashirin; to'liq raqamni faqat kassir yoki "Kassa" huquqli admin oladi (app_customer_phone).

const TONE_CLS = {
  amber: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
  green: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300',
  red: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300',
  sky: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300',
  gray: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300'
};

const REJECT_REASONS = ["Bu vaqtga joy yo'q", 'Kafe yopiq', 'Tadbir (zal band)', 'Boshqa'];

const tableNameOf = (t) => (t && typeof t === 'object' ? String(t.name || '') : String(t || ''));

const beep = () => {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.setValueAtTime(990, ctx.currentTime + 0.18);
    gain.gain.setValueAtTime(0.2, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.5);
  } catch {
    // ovoz bloklangan
  }
};

export default function BookingsPanel({ bookings, tables = [], reservations = {}, canSeePhone = false, onAction, onPlace }) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);
  const groups = useMemo(() => splitBookingsForStaff(bookings, nowMs), [bookings, nowMs]);
  const tableNames = useMemo(() => (Array.isArray(tables) ? tables : []).map(tableNameOf).filter(n => n && n !== 'Olib ketish'), [tables]);
  const [showUpcoming, setShowUpcoming] = useState(false);
  const [tableFor, setTableFor] = useState({});
  const [rejecting, setRejecting] = useState(null);
  const [phones, setPhones] = useState({});

  const prevPending = useRef(groups.pending.length);
  useEffect(() => {
    if (groups.pending.length > prevPending.current) beep();
    prevPending.current = groups.pending.length;
  }, [groups.pending.length]);

  if (groups.pending.length === 0 && groups.today.length === 0 && groups.upcoming.length === 0) return null;

  const revealPhone = async (b) => {
    const ref = b?.customer?.ref;
    if (!ref) return;
    setPhones(p => ({ ...p, [b.id]: { loading: true } }));
    try {
      const res = await callRpc('app_customer_phone', { p_ref: ref });
      setPhones(p => ({
        ...p,
        [b.id]: res?.ok ? { phone: String(res.phone || '') } : { error: res?.reason === 'right' ? "Faqat kassir ko'radi" : 'Topilmadi' }
      }));
    } catch {
      setPhones(p => ({ ...p, [b.id]: { error: "Internet yo'q" } }));
    }
  };

  const phoneLine = (b) => {
    const ph = phones[b.id];
    if (!canSeePhone || !b?.customer?.ref) return null;
    if (ph?.phone) {
      return (
        <a href={`tel:${ph.phone}`} className="text-xs font-black text-sky-700 dark:text-sky-300 underline" data-testid="booking-phone">
          📞 {formatPhone(ph.phone)}
        </a>
      );
    }
    return (
      <button type="button" onClick={() => revealPhone(b)} disabled={ph?.loading} className="text-xs font-black text-sky-700 dark:text-sky-300 underline disabled:opacity-50">
        {ph?.loading ? '...' : ph?.error ? `📞 ${ph.error}` : "📞 Raqamni ko'rish"}
      </button>
    );
  };

  const info = (b) => (
    <div className="flex-1 min-w-0">
      <p className="font-black text-gray-900 dark:text-white">
        📅 {dayLabel(b.date, nowMs)}, {b.time} • {Number(b.guests) || 1} kishi
        {b.table && <span className="ml-2 text-xs font-bold text-emerald-700 dark:text-emerald-300">🪑 {b.table}</span>}
      </p>
      <p className="text-sm font-bold text-gray-700 dark:text-gray-200 break-words">
        {bookingCustomerLabel(b)}
        {b.customer?.verified === 'telegram' && <span className="ml-1 text-[11px] text-emerald-700 dark:text-emerald-300">✅ Telegram</span>}
      </p>
      {b.note && <p className="text-xs font-bold text-sky-700 dark:text-sky-300 break-words">💬 {b.note}</p>}
      {phoneLine(b)}
    </div>
  );

  return (
    <div className="mb-4 space-y-3" data-testid="bookings-panel">
      {groups.pending.map(b => (
        <div key={b.id} className="p-4 rounded-2xl bg-violet-50 dark:bg-violet-900/25 border-2 border-violet-300 dark:border-violet-700 space-y-3" data-testid="booking-pending">
          <div className="flex flex-col md:flex-row md:items-center gap-3">
            <div className="flex-1 min-w-0">
              <p className="text-[11px] font-black uppercase tracking-wider text-violet-700 dark:text-violet-300">📲 Ilovadan yangi bron</p>
              {info(b)}
            </div>
            {rejecting?.id !== b.id && (
              <div className="flex flex-wrap gap-2 shrink-0 items-center">
                <select
                  value={tableFor[b.id] ?? b.table ?? ''}
                  onChange={e => setTableFor(p => ({ ...p, [b.id]: e.target.value }))}
                  aria-label="Stol"
                  className="px-3 py-2.5 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm font-bold text-gray-800 dark:text-gray-100"
                >
                  <option value="">Stol keyin</option>
                  {tableNames.map(n => <option key={n} value={n}>{n}</option>)}
                </select>
                <button
                  type="button"
                  onClick={() => setRejecting({ id: b.id, reason: REJECT_REASONS[0], text: '' })}
                  className="px-4 py-2.5 rounded-xl bg-white dark:bg-gray-800 border border-red-200 dark:border-red-800 text-red-600 dark:text-red-300 font-black text-sm"
                >
                  Rad etish
                </button>
                <button
                  type="button"
                  onClick={() => onAction(b, 'confirm', { table: tableFor[b.id] ?? b.table ?? '' })}
                  data-testid="booking-confirm"
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm"
                >
                  ✅ Tasdiqlash
                </button>
              </div>
            )}
          </div>
          {rejecting?.id === b.id && (
            <div className="flex flex-col sm:flex-row gap-2">
              <select
                value={rejecting.reason}
                onChange={e => setRejecting(r => ({ ...r, reason: e.target.value }))}
                className="px-3 py-2.5 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm font-bold text-gray-800 dark:text-gray-100"
              >
                {REJECT_REASONS.map(r => <option key={r} value={r}>{r}</option>)}
              </select>
              {rejecting.reason === 'Boshqa' && (
                <input
                  type="text"
                  value={rejecting.text}
                  maxLength={150}
                  onChange={e => setRejecting(r => ({ ...r, text: e.target.value }))}
                  placeholder="Mijozga sabab"
                  className="flex-1 px-3 py-2.5 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm font-bold text-gray-800 dark:text-gray-100"
                />
              )}
              <button type="button" onClick={() => setRejecting(null)} className="px-4 py-2.5 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 font-black text-sm">
                Orqaga
              </button>
              <button
                type="button"
                onClick={() => {
                  onAction(b, 'reject', { reply: rejecting.reason === 'Boshqa' ? rejecting.text.trim() || 'Boshqa sabab' : rejecting.reason });
                  setRejecting(null);
                }}
                className="px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-black text-sm"
              >
                Rad etish
              </button>
            </div>
          )}
        </div>
      ))}

      {groups.today.length > 0 && (
        <div className="p-4 rounded-2xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 space-y-3" data-testid="bookings-today">
          <p className="text-xs font-black uppercase tracking-wider text-gray-500 dark:text-gray-400">📅 Bugungi bronlar ({groups.today.length})</p>
          {groups.today.map(b => {
            const onMap = b.table && reservations && reservations[b.table]?.bookingId === b.id;
            const late = Number(b.at) < nowMs - 15 * 60000;
            return (
              <div key={b.id} className="flex flex-col md:flex-row md:items-center gap-2 border-t border-gray-100 dark:border-gray-700 pt-3 first:border-0 first:pt-0">
                {info(b)}
                <div className="flex flex-wrap gap-2 shrink-0">
                  {late && <span className={`px-2.5 py-1 rounded-full text-[11px] font-black ${TONE_CLS.amber}`}>⏰ Kechikmoqda</span>}
                  {b.table && !onMap && (
                    <button type="button" onClick={() => onPlace(b)} className="px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-black text-xs">
                      📌 Xaritaga
                    </button>
                  )}
                  <button type="button" onClick={() => onAction(b, 'no_show')} className="px-3 py-2 rounded-xl bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 font-black text-xs">
                    Kelmadi
                  </button>
                  <button type="button" onClick={() => onAction(b, 'arrived')} className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs">
                    🪑 Keldi
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {groups.upcoming.length > 0 && (
        <div className="px-4 py-3 rounded-2xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700">
          <button type="button" onClick={() => setShowUpcoming(s => !s)} className="w-full text-left text-xs font-black uppercase tracking-wider text-gray-500 dark:text-gray-400">
            🗓️ Keyingi kunlar: {groups.upcoming.length} ta tasdiqlangan bron {showUpcoming ? '▲' : '▼'}
          </button>
          {showUpcoming && (
            <div className="mt-3 space-y-3">
              {groups.upcoming.map(b => {
                const st = BOOKING_STATUS[bookingStatusOf(b)];
                return (
                  <div key={b.id} className="flex flex-col md:flex-row md:items-center gap-2 border-t border-gray-100 dark:border-gray-700 pt-3 first:border-0 first:pt-0">
                    {info(b)}
                    <div className="flex gap-2 shrink-0 items-center">
                      <span className={`px-2.5 py-1 rounded-full text-[11px] font-black ${TONE_CLS[st.tone]}`}>{st.text}</span>
                      <button type="button" onClick={() => onAction(b, 'cancel', { reply: "Kafe bronni bekor qildi" })} className="px-3 py-2 rounded-xl bg-gray-100 dark:bg-gray-700 text-red-600 dark:text-red-300 font-black text-xs">
                        Bekor qilish
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
