import React from 'react';
import QrCodeSvg from '../qr/QrCodeSvg';
import { cartCount, cartSubtotal, setLineQty } from '../app/appLogic';
import { kioskMoney, kt } from './kioskText';
import { BigButton, Icon, SIZE, sizeOfLayout } from './KioskUi';
import { CartLine } from './KioskMenu';

// Buyurtmani tekshirish va to'lov (hozircha "Kassada to'layman"; Click/Payme keyin - PROGRESS.md 4-bosqich),
// so'ng chek: buyurtma raqami, nima qilish kerak, raqamli chek QR kodi, "Yangi buyurtma".

export function KioskCheckout({ layout, lang, cart, setCart, place, setPlace, askPlace, kitchenMode, busy, error, onBack, onConfirm }) {
  const size = sizeOfLayout(layout);
  const s = SIZE[size];
  const total = cartSubtotal(cart);
  const count = cartCount(cart);
  const wide = layout === 'landscape';
  return (
    <div className="h-full overflow-y-auto flex flex-col" data-testid="kiosk-checkout-screen">
      <div className={`my-auto w-full mx-auto ${size === 'lg' ? 'max-w-4xl p-10' : 'max-w-5xl p-4 sm:p-8'} ${wide ? 'grid grid-cols-[minmax(0,1fr)_420px] gap-8 items-start' : 'space-y-8'}`}>
        <section className="space-y-4 min-w-0">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              aria-label={kt(lang, 'back')}
              className={`${size === 'lg' ? 'w-16 h-16' : 'w-12 h-12'} shrink-0 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-200 flex items-center justify-center`}
            >
              <Icon name="back" className="w-7 h-7" />
            </button>
            <h1 className={`font-extrabold text-zinc-100 ${s.title}`}>{kt(lang, 'yourOrder')}</h1>
            <span className={`ml-auto font-semibold text-zinc-500 ${s.small}`}>{kt(lang, 'pcs', { n: count })}</span>
          </div>
          <div className="space-y-2.5">
            {cart.map(l => (
              <CartLine key={l.key} line={l} lang={lang} size={size} onQty={(q) => setCart(prev => setLineQty(prev, l.key, q))} />
            ))}
          </div>
          {askPlace && (
            <div className="grid grid-cols-2 gap-3 pt-2">
              {['here', 'away'].map(p => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPlace(p)}
                  aria-pressed={place === p}
                  className={`rounded-2xl border-2 font-bold transition ${size === 'lg' ? 'p-6 text-2xl' : 'p-4 text-base'} ${
                    place === p ? 'border-brand-500 bg-brand-500/10 text-brand-300' : 'border-zinc-800 text-zinc-400'
                  }`}
                >
                  {p === 'here' ? '🍽️' : '🛍️'} {kt(lang, p === 'here' ? 'hereTag' : 'awayTag')}
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="space-y-5">
          <p className={`font-semibold uppercase tracking-wider text-zinc-500 ${s.small}`}>{kt(lang, 'payment')}</p>
          <div className={`rounded-3xl border-2 border-brand-500 bg-brand-500/10 flex items-center gap-4 ${s.pad}`} aria-pressed="true">
            <span className={size === 'lg' ? 'text-6xl' : 'text-4xl'} aria-hidden="true">💵</span>
            <div className="min-w-0">
              <p className={`font-extrabold text-zinc-100 ${s.text}`}>{kt(lang, 'payAtCashier')}</p>
              <p className={`text-zinc-400 ${s.small}`}>{kt(lang, 'payAtCashierSub')}</p>
            </div>
            <span className="ml-auto w-8 h-8 shrink-0 rounded-full bg-brand-600 text-white flex items-center justify-center font-bold">✓</span>
          </div>
          <p className={`text-zinc-400 ${s.small}`}>
            ℹ️ {kt(lang, kitchenMode === 'immediate' ? 'payNoteNow' : 'payNoteHold')}
          </p>
          <div className="flex items-end justify-between gap-3 pt-2 border-t border-zinc-800/70">
            <span className={`font-semibold text-zinc-400 ${s.text}`}>{kt(lang, 'total')}</span>
            <span className={`font-extrabold text-zinc-100 tabular-nums ${size === 'lg' ? 'text-5xl' : 'text-4xl'}`} data-testid="kiosk-total">
              {kioskMoney(total, lang)}
            </span>
          </div>
          {error && (
            <div role="alert" className={`px-4 py-3 rounded-2xl bg-red-500/15 border border-red-500/30 text-red-300 font-semibold ${s.small}`}>
              {error}
            </div>
          )}
          <BigButton size={size} onClick={onConfirm} disabled={busy || count === 0} data-testid="kiosk-confirm">
            {busy ? kt(lang, 'sending') : `✅ ${kt(lang, 'confirmOrder')}`}
          </BigButton>
        </section>
      </div>
    </div>
  );
}

export function KioskReceipt({ layout, lang, result, receiptUrl, secondsLeft, onNew }) {
  const size = sizeOfLayout(layout);
  const s = SIZE[size];
  const items = Array.isArray(result?.items) ? result.items : [];
  const hold = result?.hold !== false;
  return (
    <div className="h-full overflow-y-auto flex flex-col" data-testid="kiosk-receipt">
      <div className={`my-auto w-full mx-auto text-center ${size === 'lg' ? 'max-w-3xl p-12 space-y-10' : 'max-w-4xl p-6 sm:p-10 space-y-8'}`}>
        <div className="space-y-3">
          <div className={`mx-auto rounded-full bg-emerald-500/15 border-2 border-emerald-500/40 text-emerald-400 flex items-center justify-center ${size === 'lg' ? 'w-28 h-28 text-6xl' : 'w-20 h-20 text-4xl'}`}>
            ✓
          </div>
          <h1 className={`font-extrabold text-zinc-100 ${s.title}`}>{kt(lang, 'thanks')}</h1>
        </div>
        <div className="rounded-[2rem] bg-zinc-900 border border-zinc-800 p-6 sm:p-8">
          <p className={`font-semibold uppercase tracking-wider text-zinc-500 ${s.small}`}>{kt(lang, 'orderNumber')}</p>
          <p className={`font-black text-brand-500 tabular-nums leading-none mt-2 ${size === 'lg' ? 'text-[10rem]' : 'text-8xl'}`} data-testid="kiosk-number">
            {result?.number ?? '—'}
          </p>
          <p className={`font-bold text-zinc-100 mt-4 ${s.text}`}>
            {hold ? kt(lang, 'goToCashier') : kt(lang, 'payNoteNow')}
          </p>
          <p className={`text-zinc-400 mt-1 ${s.small}`}>{kt(lang, 'waitNumber')}</p>
          <p className={`mt-3 inline-block px-4 py-1.5 rounded-full bg-zinc-800 text-zinc-300 font-bold ${s.small}`}>
            {result?.place === 'away' ? `🛍️ ${kt(lang, 'awayTag')}` : `🍽️ ${kt(lang, 'hereTag')}`}
          </p>
        </div>
        <div className={`grid gap-6 items-center text-left ${layout === 'tablet' ? 'grid-cols-1' : 'grid-cols-[minmax(0,1fr)_auto]'}`}>
          <div className="space-y-1.5 min-w-0">
            {items.map((it, idx) => (
              <div key={idx} className={`flex justify-between gap-3 ${s.small}`}>
                <span className="text-zinc-300 truncate">{Number(it.quantity) || 1} × {it.name}</span>
                <span className="text-zinc-400 tabular-nums shrink-0">{kioskMoney((Number(it.price) || 0) * (Number(it.quantity) || 1), lang)}</span>
              </div>
            ))}
            <div className={`flex justify-between gap-3 pt-2 mt-1 border-t border-zinc-800 font-extrabold text-zinc-100 ${s.text}`}>
              <span>{kt(lang, 'total')}</span>
              <span className="tabular-nums">{kioskMoney(result?.total, lang)}</span>
            </div>
          </div>
          {receiptUrl && (
            <div className="flex flex-col items-center gap-2">
              <div className="bg-white p-2 rounded-2xl">
                <QrCodeSvg value={receiptUrl} ecc="M" className={size === 'lg' ? 'w-56 h-56' : 'w-40 h-40'} title={kt(lang, 'receipt')} />
              </div>
              <p className={`text-zinc-400 text-center max-w-[16rem] ${s.small}`}>📱 {kt(lang, 'scanReceipt')}</p>
            </div>
          )}
        </div>
        <div className="space-y-3">
          <BigButton size={size} onClick={onNew} data-testid="kiosk-new-order">{kt(lang, 'newOrder')}</BigButton>
          <p className={`text-zinc-500 font-semibold ${s.small}`}>{kt(lang, 'closesIn', { n: secondsLeft })}</p>
        </div>
      </div>
    </div>
  );
}
