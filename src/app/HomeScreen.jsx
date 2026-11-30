import React, { useMemo } from 'react';
import { Card, ChipButton, DishTile, Icon, Notice, Pill, SectionTitle, money } from './AppUi';
import { STAGE_INFO, STAGE_STEPS, distanceMeters, formatDistance, isLatLng, menuCategories, popularItems, travelHint } from './appLogic';
import { hoursLabel } from '../utils/cafeTime';
import { getCustomerTierInfo } from '../utils/customerTier';

// Bosh sahifa: kafe, ish vaqti, tezkor tugmalar, faol buyurtma, bonus, ommabop taomlar, toifalar
export default function HomeScreen({ app }) {
  const { data, navigate, openDish, entries, verified, profile, phoneEnabled, openPhone, position, geo, requestPosition } = app;
  const info = data.info || {};
  const settings = data.settings || {};
  const cafeName = data.cafe_name ? String(data.cafe_name) : 'Kafe';
  const hours = hoursLabel(info);
  const popular = useMemo(() => popularItems(data.menu, data.popular, 8), [data.menu, data.popular]);
  const cats = useMemo(() => menuCategories(data.categories, data.menu), [data.categories, data.menu]);
  const active = entries.filter(e => e.live).slice(0, 2);
  const cafePoint = isLatLng(info) ? { lat: info.lat, lng: info.lng } : null;
  const dist = cafePoint && position ? distanceMeters(position, cafePoint) : null;
  const customer = profile?.customer || null;
  const tier = customer ? getCustomerTierInfo(customer.totalSpent) : null;

  const actions = [
    { key: 'menu', icon: 'book', title: 'Menyu', text: `${(data.menu || []).length} ta taom`, to: '#/menu' },
    settings.orders && { key: 'takeaway', icon: 'bag', title: 'Olib ketish', text: 'Oldindan buyurtma', to: '#/menu' },
    settings.bookings && { key: 'booking', icon: 'calendar', title: 'Stol bron qilish', text: 'Sana va vaqt', to: '#/booking' },
    { key: 'location', icon: 'pin', title: 'Joylashuv', text: dist !== null ? formatDistance(dist) : 'Manzil va xarita', to: '#/location' }
  ].filter(Boolean);

  return (
    <div className="animate-fade-in">
      {/* Kafe rasmi, nomi va ish vaqti */}
      <section className="relative isolate overflow-hidden">
        <img src="/images/cafe-hero.webp" alt="" aria-hidden="true" className="absolute inset-0 -z-20 w-full h-full object-cover" />
        <div className="absolute inset-0 -z-10 bg-gradient-to-b from-black/80 via-black/65 via-75% to-zinc-950" />
        <div className="max-w-5xl mx-auto px-5 pt-8 pb-10 sm:pt-14 sm:pb-14">
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone={data.openNow ? 'green' : 'red'} className="backdrop-blur-md">
              {data.openNow ? '● Hozir ochiq' : '● Hozir yopiq'}{hours ? ` • ${hours}` : ''}
            </Pill>
            {dist !== null && <Pill tone="gray" className="backdrop-blur-md">📍 {formatDistance(dist)}</Pill>}
          </div>
          <h1 className="mt-4 text-4xl sm:text-5xl md:text-6xl font-extrabold tracking-tight text-white leading-tight">
            {cafeName}
          </h1>
          {info.address && <p className="mt-2 text-sm sm:text-base text-zinc-300">{info.address}</p>}
          {info.about && <p className="mt-2 text-sm text-zinc-400 max-w-xl">{info.about}</p>}
          <div className="mt-6 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => navigate('#/menu')}
              data-testid="home-menu"
              className="px-6 py-3 rounded-full bg-brand-600 hover:bg-brand-700 text-white font-semibold text-sm shadow-lg shadow-brand-900/40 transition active:scale-95"
            >
              Menyuni ko'rish
            </button>
            {settings.bookings && (
              <button
                type="button"
                onClick={() => navigate('#/booking')}
                className="px-6 py-3 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 backdrop-blur-md text-zinc-100 font-semibold text-sm transition active:scale-95"
              >
                📅 Stol bron qilish
              </button>
            )}
          </div>
        </div>
      </section>

      <div className="max-w-5xl mx-auto px-4 space-y-7">
        {/* Tezkor tugmalar */}
        <div className={`grid grid-cols-2 ${actions.length > 3 ? 'md:grid-cols-4' : 'md:grid-cols-3'} gap-3`}>
          {actions.map(a => (
            <button
              key={a.key}
              type="button"
              onClick={() => navigate(a.to)}
              data-testid={`home-${a.key}`}
              className="text-left bg-zinc-900 border border-zinc-800/70 hover:border-zinc-600 rounded-3xl p-4 transition active:scale-[0.98]"
            >
              <span className="w-10 h-10 rounded-2xl bg-brand-500/15 text-brand-500 flex items-center justify-center">
                <Icon name={a.icon} className="w-5 h-5" />
              </span>
              <p className="mt-3 font-bold text-sm text-zinc-100">{a.title}</p>
              <p className="text-xs text-zinc-500 truncate">{a.text}</p>
            </button>
          ))}
        </div>

        {!settings.orders && (
          <Notice tone="gray">
            ℹ️ Ilova orqali buyurtma hozircha yoqilmagan: menyuni ko'rishingiz mumkin. Kafeda stoldagi QR kod orqali buyurtma bering.
          </Notice>
        )}

        {/* Faol buyurtma holati */}
        {active.length > 0 && (
          <div className="space-y-3">
            {active.map(e => {
              const st = STAGE_INFO[e.stage];
              return (
                <Card key={e.id} className="p-4 cursor-pointer hover:border-zinc-600 transition" onClick={() => navigate('#/orders')} data-testid="home-active-order">
                  <div className="flex items-center justify-between gap-3">
                    <p className="font-bold text-zinc-100 text-sm">{e.title}</p>
                    <Pill tone={st.tone}>{st.text}</Pill>
                  </div>
                  <div className="mt-3 grid grid-cols-4 gap-1.5" aria-hidden="true">
                    {STAGE_STEPS.map((s, i) => (
                      <div key={s} className={`h-1.5 rounded-full ${st.step >= i ? 'bg-brand-500' : 'bg-zinc-800'}`} />
                    ))}
                  </div>
                </Card>
              );
            })}
          </div>
        )}

        {/* Bonus */}
        {verified ? (
          <Card className="p-4 sm:p-5 flex items-center gap-4 cursor-pointer hover:border-zinc-600 transition" onClick={() => navigate('#/profile')}>
            <span className="w-12 h-12 rounded-2xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
              <Icon name="gift" className="w-6 h-6" />
            </span>
            <div className="flex-1 min-w-0">
              {customer ? (
                <>
                  <p className="text-xs text-zinc-500">Bonusingiz</p>
                  <p className="text-xl font-extrabold text-zinc-100">{money(customer.bonusBalance)}</p>
                  <p className="text-xs text-zinc-400">{tier.tierName} • har xariddan {tier.percent}% qaytadi</p>
                </>
              ) : (
                <>
                  <p className="font-bold text-sm text-zinc-100">Bonus kartangiz birinchi xariddan ochiladi</p>
                  <p className="text-xs text-zinc-400">Kassada raqamingizni ayting yoki ilova orqali buyurtma bering</p>
                </>
              )}
            </div>
            <Icon name="chevron" className="w-5 h-5 text-zinc-600" />
          </Card>
        ) : phoneEnabled ? (
          <Card className="p-4 sm:p-5 flex items-center gap-4">
            <span className="w-12 h-12 rounded-2xl bg-sky-500/15 text-sky-400 flex items-center justify-center shrink-0">
              <Icon name="phone" className="w-6 h-6" />
            </span>
            <div className="flex-1 min-w-0">
              <p className="font-bold text-sm text-zinc-100">Raqamingizni tasdiqlang</p>
              <p className="text-xs text-zinc-400">Bonus, buyurtmalar tarixi va bron uchun (Telegram orqali, bepul)</p>
            </div>
            <button
              type="button"
              onClick={openPhone}
              data-testid="home-verify"
              className="shrink-0 px-4 py-2 rounded-full bg-sky-500 hover:bg-sky-600 text-white text-xs font-bold transition active:scale-95"
            >
              Tasdiqlash
            </button>
          </Card>
        ) : null}

        {/* Kafegacha masofa (ixtiyoriy: rad etilsa ham ilova ishlayveradi) */}
        {cafePoint && !position && geo.state !== 'denied' && (
          <Card className="p-4 flex items-center gap-4">
            <span className="w-12 h-12 rounded-2xl bg-brand-500/15 text-brand-500 flex items-center justify-center shrink-0">
              <Icon name="pin" className="w-6 h-6" />
            </span>
            <div className="flex-1 min-w-0">
              <p className="font-bold text-sm text-zinc-100">Kafegacha qancha yo'l?</p>
              <p className="text-xs text-zinc-400">Joylashuvingizga ruxsat bersangiz, masofani ko'rsatamiz</p>
            </div>
            <button
              type="button"
              onClick={() => requestPosition().catch(() => {})}
              disabled={geo.state === 'asking'}
              className="shrink-0 px-4 py-2 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-bold transition active:scale-95 disabled:opacity-50"
            >
              {geo.state === 'asking' ? '...' : "Ko'rsatish"}
            </button>
          </Card>
        )}
        {dist !== null && (
          <p className="text-xs text-zinc-500 -mt-4 px-1">📍 Kafegacha {formatDistance(dist)} • {travelHint(dist)}</p>
        )}

        {/* Ommabop taomlar */}
        {popular.length > 0 && (
          <section>
            <SectionTitle
              action={<button type="button" onClick={() => navigate('#/menu')} className="text-xs font-semibold text-brand-500">Hammasi →</button>}
            >
              🔥 Ommabop taomlar
            </SectionTitle>
            <div className="flex gap-3 overflow-x-auto hide-scrollbar -mx-4 px-4 pb-1">
              {popular.map(item => <DishTile key={item.id} item={item} onOpen={openDish} />)}
            </div>
          </section>
        )}

        {/* Toifalar */}
        {cats.length > 0 && (
          <section>
            <SectionTitle>Toifalar</SectionTitle>
            <div className="flex flex-wrap gap-2">
              {cats.map(c => (
                <ChipButton key={c} onClick={() => navigate(`#/menu?c=${encodeURIComponent(c)}`)}>{c}</ChipButton>
              ))}
            </div>
          </section>
        )}

        <p className="text-center text-xs text-zinc-600 pt-2">
          Kafedagi stolda o'tirgan bo'lsangiz, stoldagi QR kodni skaner qilib buyurtma bering.
        </p>
      </div>
    </div>
  );
}
