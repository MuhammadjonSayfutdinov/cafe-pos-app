import React, { useMemo, useState } from 'react';
import { Card, ChipButton, Empty, Notice, Pill, PrimaryButton, Stepper } from './AppUi';
import { bookingDays, bookingTimes, telHref, validateBooking } from './appLogic';
import { BOOKING_STATUS, bookingAt, bookingStatusOf } from '../utils/bookings';
import { dayLabel, hoursLabel } from '../utils/cafeTime';
import { maskPhone } from '../qr/phoneVerify';

// Stol bron qilish: sana, soat, mehmonlar soni, izoh. Faqat tasdiqlangan raqam bilan; kafe tasdiqlaydi
// (supabase/app.sql -> app_book, xodim tomoni BookingsPanel.jsx). Pastda - mening bronlarim (bekor qilish bilan)
export default function BookingScreen({ app }) {
  const { data, now, verified, phone, phoneEnabled, openPhone, book, bookings, bookingsError, cancelBooking } = app;
  const settings = data.settings || {};
  const info = data.info || {};
  const nowMs = now();
  const days = useMemo(() => bookingDays(nowMs, settings.bookingDays), [settings.bookingDays]); // eslint-disable-line react-hooks/exhaustive-deps
  const [date, setDate] = useState(() => {
    const first = days.find(d => bookingTimes(d.date, nowMs, info).length > 0);
    return first ? first.date : days[0]?.date || '';
  });
  const times = useMemo(() => bookingTimes(date, nowMs, info), [date, info]); // eslint-disable-line react-hooks/exhaustive-deps
  const [time, setTime] = useState('');
  const [guests, setGuests] = useState(2);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [cancelling, setCancelling] = useState('');
  const maxGuests = Number(settings.maxGuests) || 20;
  const cafeTel = telHref(info.phone);

  if (!settings.bookings) {
    return (
      <div className="max-w-xl mx-auto px-4 pt-6 animate-fade-in">
        <Empty icon="calendar" title="Ilova orqali bron hozircha yoqilmagan" text="Stol bron qilish uchun kafega qo'ng'iroq qiling">
          {cafeTel && (
            <a href={cafeTel} className="inline-block px-7 py-3 rounded-full bg-brand-600 hover:bg-brand-700 text-white font-semibold text-sm">
              📞 {info.phone}
            </a>
          )}
        </Empty>
      </div>
    );
  }

  const chosenTime = times.includes(time) ? time : '';
  const formError = validateBooking({ date, time: chosenTime, guests }, nowMs, settings, info);

  const handleSubmit = async () => {
    if (sending) return;
    setError('');
    if (!verified) {
      openPhone();
      return;
    }
    if (formError) {
      setError(formError);
      return;
    }
    setSending(true);
    try {
      const res = await book({ date, time: chosenTime, guests, note: note.trim() });
      if (res.ok) {
        setDone(true);
        setNote('');
        setTime('');
      } else if (res.error) {
        setError(res.error);
      }
    } finally {
      setSending(false);
    }
  };

  const handleCancel = async (id) => {
    if (cancelling) return;
    setCancelling(id);
    try {
      await cancelBooking(id);
    } finally {
      setCancelling('');
    }
  };

  const list = (Array.isArray(bookings) ? bookings : []).slice().sort((a, b) => bookingAt(b) - bookingAt(a));

  return (
    <div className="max-w-3xl mx-auto px-4 pt-4 space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-zinc-100">Stol bron qilish</h1>
        <p className="text-sm text-zinc-400 mt-1">
          Kafe bronni tasdiqlaydi va stol tayyorlaydi{hoursLabel(info) ? ` • ish vaqti ${hoursLabel(info)}` : ''}
        </p>
      </div>

      {done && (
        <Notice tone="green" data-testid="booking-done">
          📅 Bron so'rovi yuborildi. Kafe tasdiqlagach holati pastda "✅ Tasdiqlandi" bo'ladi.
          <button type="button" onClick={() => setDone(false)} className="block mt-2 underline text-xs">Yana bron qilish</button>
        </Notice>
      )}

      {!done && (
        <Card className="p-5 space-y-5">
          <div>
            <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wider mb-2">Sana</p>
            <div className="flex overflow-x-auto hide-scrollbar gap-2 -mx-1 px-1 pb-1">
              {days.map(d => (
                <ChipButton key={d.date} active={date === d.date} onClick={() => { setDate(d.date); setError(''); }}>{d.label}</ChipButton>
              ))}
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wider mb-2">Vaqt</p>
            {times.length === 0 ? (
              <p className="text-sm text-zinc-500">Bu kunga bo'sh vaqt qolmadi. Boshqa kunni tanlang.</p>
            ) : (
              <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                {times.map(t => (
                  <ChipButton key={t} active={chosenTime === t} onClick={() => { setTime(t); setError(''); }} className="px-2">{t}</ChipButton>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-4">
            <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">Mehmonlar soni</p>
            <Stepper value={guests} onChange={setGuests} min={1} max={maxGuests} />
          </div>

          <div>
            <label htmlFor="app-booking-note" className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">Izoh (ixtiyoriy)</label>
            <input
              id="app-booking-note"
              type="text"
              value={note}
              maxLength={200}
              onChange={e => setNote(e.target.value)}
              placeholder="Masalan: deraza yonida, tug'ilgan kun"
              className="mt-2 w-full px-4 py-3 rounded-2xl bg-zinc-950 border border-zinc-800 outline-hidden focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30 text-zinc-100 placeholder:text-zinc-600 text-sm transition"
            />
          </div>

          {verified ? (
            <p className="text-xs font-semibold text-emerald-400">✅ Bron raqami: {maskPhone(phone.session?.phone)} (kafe shu raqamga qo'ng'iroq qilishi mumkin)</p>
          ) : phoneEnabled ? (
            <Notice tone="sky">📱 Bron faqat tasdiqlangan raqam bilan qilinadi (Telegram orqali, bepul).</Notice>
          ) : (
            <Notice tone="gray">ℹ️ Raqam tasdig'i hozircha yoqilmagan: bron uchun kafega qo'ng'iroq qiling.</Notice>
          )}

          {error && <Notice tone="red" data-testid="booking-error">❌ {error}</Notice>}

          <PrimaryButton onClick={handleSubmit} disabled={sending || (!verified && !phoneEnabled) || (verified && Boolean(formError))} data-testid="booking-submit">
            {sending ? 'Yuborilmoqda...' : !verified ? '📱 Raqamni tasdiqlash'
              : chosenTime ? `Bron qilish: ${dayLabel(date, nowMs)}, ${chosenTime}, ${guests} kishi` : 'Vaqtni tanlang'}
          </PrimaryButton>
        </Card>
      )}

      {verified && (
        <section className="space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-500">Mening bronlarim</h2>
          {bookingsError && <Notice tone="red">⚠️ {bookingsError}</Notice>}
          {!bookings && !bookingsError && <p className="text-sm text-zinc-500">Yuklanmoqda...</p>}
          {bookings && list.length === 0 && <p className="text-sm text-zinc-500">Hali bron yo'q</p>}
          {list.map(b => {
            const status = bookingStatusOf(b);
            const st = BOOKING_STATUS[status];
            const canCancel = (status === 'pending' || status === 'confirmed') && bookingAt(b) > nowMs;
            return (
              <Card key={b.id} className="p-4 space-y-2" data-testid="my-booking">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-zinc-100">{dayLabel(b.date, nowMs)}, {b.time} • {b.guests} kishi</p>
                  <Pill tone={st.tone}>{st.text}</Pill>
                </div>
                {b.table && <p className="text-sm text-zinc-300">🪑 Stol: {b.table}</p>}
                {b.note && <p className="text-xs text-zinc-500">💬 {b.note}</p>}
                {b.reply && <p className="text-xs text-amber-300">Kafe javobi: {b.reply}</p>}
                {canCancel && (
                  <button
                    type="button"
                    onClick={() => handleCancel(b.id)}
                    disabled={cancelling === b.id}
                    className="text-xs font-semibold text-red-400 bg-red-500/10 hover:bg-red-500/20 px-3.5 py-2 rounded-full transition disabled:opacity-50"
                  >
                    {cancelling === b.id ? '...' : 'Bronni bekor qilish'}
                  </button>
                )}
              </Card>
            );
          })}
        </section>
      )}
    </div>
  );
}
