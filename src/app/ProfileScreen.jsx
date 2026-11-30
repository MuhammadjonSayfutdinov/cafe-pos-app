import React from 'react';
import { Card, Empty, Icon, Pill, money } from './AppUi';
import { BOOKING_STATUS, bookingStatusOf } from '../utils/bookings';
import { getCustomerTierInfo, nextCustomerTier } from '../utils/customerTier';
import { formatPhone } from '../qr/phoneVerify';
import { dayLabel } from '../utils/cafeTime';

// Profil va bonus: tasdiqlangan raqam, bonus balansi (kassadagi mijoz kartasi), daraja, bronlar, havolalar
export default function ProfileScreen({ app }) {
  const { verified, phone, phoneEnabled, openPhone, profile, navigate, bookings, entries, now } = app;

  if (!verified) {
    return (
      <div className="max-w-xl mx-auto px-4 pt-6 animate-fade-in">
        <Empty
          icon="user"
          title="Profil"
          text={phoneEnabled
            ? "Raqamingizni Telegram orqali tasdiqlang: bonus balansi, buyurtmalar tarixi va bronlaringiz shu yerda ko'rinadi. Parol kerak emas."
            : "Raqam tasdig'i hozircha yoqilmagan. Bonus haqida kassirdan so'rang."}
        >
          {phoneEnabled && (
            <button type="button" onClick={openPhone} data-testid="profile-verify" className="px-7 py-3 rounded-full bg-sky-500 hover:bg-sky-600 text-white font-semibold text-sm transition active:scale-95">
              📱 Telegram orqali tasdiqlash
            </button>
          )}
        </Empty>
      </div>
    );
  }

  const customer = profile?.customer || null;
  const tier = getCustomerTierInfo(customer?.totalSpent || 0);
  const next = nextCustomerTier(customer?.totalSpent || 0);
  const name = (customer?.name || profile?.name || phone.session?.name || '').trim();
  const activeBookings = (Array.isArray(bookings) ? bookings : []).filter(b => ['pending', 'confirmed'].includes(bookingStatusOf(b)));
  const nowMs = now();
  const progress = next ? Math.min(100, Math.round(((Number(customer?.totalSpent) || 0) / ((Number(customer?.totalSpent) || 0) + next.need)) * 100)) : 100;

  return (
    <div className="max-w-3xl mx-auto px-4 pt-4 space-y-5 animate-fade-in">
      <Card className="p-5 flex items-center gap-4">
        <span className="w-14 h-14 rounded-full bg-brand-500/15 text-brand-500 flex items-center justify-center text-2xl font-extrabold shrink-0">
          {(name || '?').charAt(0).toUpperCase()}
        </span>
        <div className="flex-1 min-w-0">
          <p className="font-bold text-lg text-zinc-100 truncate">{name || 'Mijoz'}</p>
          <p className="text-sm text-zinc-400" data-testid="profile-phone">{formatPhone(phone.session?.phone)}</p>
          <p className="text-xs font-semibold text-emerald-400 mt-0.5">✅ Telegram orqali tasdiqlangan</p>
        </div>
        <button type="button" onClick={openPhone} className="shrink-0 text-xs font-semibold text-zinc-400 hover:text-zinc-100 px-3 py-2 rounded-full bg-zinc-800 transition">
          Boshqarish
        </button>
      </Card>

      {/* Bonus kartasi */}
      <Card className="p-5 sm:p-6 relative overflow-hidden" data-testid="profile-bonus">
        <div className="absolute -right-10 -top-10 w-40 h-40 rounded-full bg-brand-500/10" aria-hidden="true" />
        <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">Bonus balansi</p>
        {!profile ? (
          <p className="text-sm text-zinc-500 mt-2">Yuklanmoqda...</p>
        ) : customer ? (
          <>
            <p className="text-4xl font-extrabold text-zinc-100 mt-1">{money(customer.bonusBalance)}</p>
            <div className="flex flex-wrap items-center gap-2 mt-3">
              <Pill tone="amber">{tier.tierName}</Pill>
              <Pill tone="green">Har xariddan {tier.percent}% qaytadi</Pill>
            </div>
            {next && (
              <div className="mt-4">
                <div className="h-2 rounded-full bg-zinc-800 overflow-hidden">
                  <div className="h-full bg-brand-500 rounded-full" style={{ width: `${progress}%` }} />
                </div>
                <p className="text-xs text-zinc-400 mt-1.5">{next.tierName} ({next.percent}%) gacha yana {money(next.need)} xarid</p>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3 mt-4 text-sm">
              <div className="bg-zinc-950 rounded-2xl p-3 border border-zinc-800">
                <p className="text-xs text-zinc-500">Tashriflar</p>
                <p className="font-bold text-zinc-100">{Number(customer.visitsCount) || 0} marta</p>
              </div>
              <div className="bg-zinc-950 rounded-2xl p-3 border border-zinc-800">
                <p className="text-xs text-zinc-500">Jami xarid</p>
                <p className="font-bold text-zinc-100">{money(customer.totalSpent)}</p>
              </div>
            </div>
            <p className="text-xs text-zinc-500 mt-3">Bonusni kassada to'lovda ishlatishingiz mumkin: kassirga raqamingizni ayting.</p>
          </>
        ) : (
          <>
            <p className="text-2xl font-extrabold text-zinc-100 mt-1">{money(0)}</p>
            <p className="text-sm text-zinc-400 mt-2">
              Bonus kartangiz birinchi xariddan ochiladi: ilova orqali buyurtma bering yoki kassada raqamingizni ayting.
              Har xariddan {tier.percent}% bonus qaytadi.
            </p>
          </>
        )}
      </Card>

      {/* Bronlar */}
      <Card className="p-5">
        <div className="flex items-center justify-between gap-3">
          <p className="font-bold text-zinc-100">📅 Bronlarim</p>
          <button type="button" onClick={() => navigate('#/booking')} className="text-xs font-semibold text-brand-500">Yangi bron →</button>
        </div>
        {activeBookings.length === 0 ? (
          <p className="text-sm text-zinc-500 mt-2">Faol bron yo'q</p>
        ) : (
          <div className="mt-3 space-y-2">
            {activeBookings.map(b => {
              const st = BOOKING_STATUS[bookingStatusOf(b)];
              return (
                <button key={b.id} type="button" onClick={() => navigate('#/booking')} className="w-full text-left flex items-center justify-between gap-3 bg-zinc-950 rounded-2xl p-3 border border-zinc-800">
                  <span className="text-sm text-zinc-200">{dayLabel(b.date, nowMs)}, {b.time} • {b.guests} kishi{b.table ? ` • ${b.table}` : ''}</span>
                  <Pill tone={st.tone}>{st.text}</Pill>
                </button>
              );
            })}
          </div>
        )}
      </Card>

      <div className="grid sm:grid-cols-2 gap-3">
        <LinkCard icon="receipt" title="Buyurtmalar tarixi" text={`${entries.length} ta buyurtma`} onClick={() => navigate('#/orders')} />
        <LinkCard icon="pin" title="Kafe manzili" text="Xarita, ish vaqti, telefon" onClick={() => navigate('#/location')} />
      </div>
    </div>
  );
}

function LinkCard({ icon, title, text, onClick }) {
  return (
    <button type="button" onClick={onClick} className="text-left bg-zinc-900 border border-zinc-800/70 hover:border-zinc-600 rounded-3xl p-4 flex items-center gap-3 transition">
      <span className="w-10 h-10 rounded-2xl bg-brand-500/15 text-brand-500 flex items-center justify-center shrink-0"><Icon name={icon} className="w-5 h-5" /></span>
      <span className="flex-1 min-w-0">
        <span className="block font-bold text-sm text-zinc-100">{title}</span>
        <span className="block text-xs text-zinc-500 truncate">{text}</span>
      </span>
      <Icon name="chevron" className="w-4 h-4 text-zinc-600" />
    </button>
  );
}
