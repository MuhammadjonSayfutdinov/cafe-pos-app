import React, { useMemo, useState } from 'react';
import { Card, ChipButton, Empty, Icon, Notice, PrimaryButton, Stepper, money } from './AppUi';
import { MAX_LINE_QTY, cartCount, cartSubtotal, pickupSlots, setLineQty } from './appLogic';
import { hoursLabel } from '../utils/cafeTime';
import { estimateCashback } from '../utils/customerTier';
import { maskPhone } from '../qr/phoneVerify';

// Savat: taomlar, olib ketish vaqti, izoh, tasdiqlangan raqam, "Buyurtma berish" (supabase/app.sql -> app_submit_order)
export default function CartScreen({ app }) {
  const { data, cart, setCart, navigate, now, verified, phone, phoneEnabled, openPhone, profile, submitOrder } = app;
  const settings = data.settings || {};
  const info = data.info || {};
  const prep = Number(settings.prepMinutes) || 20;
  const slots = useMemo(() => pickupSlots(now(), prep, info), [now, prep, info]);
  const [pickup, setPickup] = useState('asap');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  const total = cartSubtotal(cart);
  const count = cartCount(cart);
  const ordersOn = Boolean(settings.orders);
  const open = Boolean(data.openNow);
  const cashback = verified && profile ? estimateCashback(total, profile.customer?.totalSpent || 0) : 0;

  if (cart.length === 0) {
    return (
      <div className="max-w-xl mx-auto px-4 pt-6 animate-fade-in">
        <Empty icon="bag" title="Savat bo'sh" text="Menyudan taom tanlang: olib ketish uchun oldindan buyurtma bering">
          <button type="button" onClick={() => navigate('#/menu')} className="px-7 py-3 rounded-full bg-brand-600 hover:bg-brand-700 text-white font-semibold text-sm shadow-lg shadow-brand-900/40 transition active:scale-95">
            Menyuga o'tish
          </button>
        </Empty>
      </div>
    );
  }

  const handleSubmit = async () => {
    if (sending) return;
    setError('');
    setSending(true);
    try {
      const res = await submitOrder({ pickup, note: note.trim() });
      if (!res.ok && res.error) setError(res.error);
    } finally {
      setSending(false);
    }
  };

  const blockText = !ordersOn
    ? "Ilova orqali buyurtma hozircha yoqilmagan. Kafeda stoldagi QR kod orqali buyurtma bering."
    : !open
      ? `Kafe hozir yopiq${hoursLabel(info) ? ` (ish vaqti: ${hoursLabel(info)})` : ''}. Ochilganda buyurtma bera olasiz.`
      : !verified && !phoneEnabled
        ? "Ilova orqali buyurtma uchun raqam tasdig'i kerak, lekin u hozircha o'chiq. Kafega qo'ng'iroq qiling."
        : '';

  return (
    <div className="max-w-5xl mx-auto px-4 pt-4 animate-fade-in">
      <div className="flex items-center justify-between gap-3 mb-4">
        <h1 className="text-2xl font-extrabold tracking-tight text-zinc-100">Savat</h1>
        <button type="button" onClick={() => setCart([])} className="text-xs font-semibold text-red-400 bg-red-500/10 hover:bg-red-500/20 px-3.5 py-2 rounded-full transition">
          Tozalash
        </button>
      </div>

      {/* min-w-0: gorizontal suriladigan vaqtlar qatori ustunni kengaytirib yubormasin */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] gap-5 items-start">
        <div className="space-y-3 min-w-0">
          {cart.map(line => (
            <Card key={line.key} className="p-4 flex items-start gap-3" data-testid="cart-line">
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-zinc-100 leading-snug">{line.name}</p>
                <p className="text-sm font-bold text-brand-500 mt-1">{money(line.price * line.quantity)}</p>
                {line.note && (
                  <p className="text-xs font-medium text-sky-300 mt-1.5 bg-sky-500/10 px-2.5 py-1 rounded-full inline-block">💬 {line.note}</p>
                )}
              </div>
              <Stepper value={line.quantity} min={0} max={MAX_LINE_QTY} onChange={q => setCart(prev => setLineQty(prev, line.key, q))} />
            </Card>
          ))}
          <button type="button" onClick={() => navigate('#/menu')} className="w-full py-3 rounded-full border border-dashed border-zinc-700 text-zinc-400 hover:text-zinc-100 hover:border-zinc-500 text-sm font-semibold transition">
            + Yana taom qo'shish
          </button>
        </div>

        <Card className="p-5 space-y-5 lg:sticky lg:top-20 min-w-0">
          <div>
            <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wider mb-2">🛍️ Olib ketish vaqti</p>
            <div className="flex flex-wrap gap-2">
              <ChipButton active={pickup === 'asap'} onClick={() => setPickup('asap')}>Imkon qadar tez (~{prep} daq)</ChipButton>
            </div>
            {slots.length > 0 && (
              <div className="flex overflow-x-auto hide-scrollbar gap-2 mt-2 -mx-1 px-1 pb-1">
                {slots.map(t => <ChipButton key={t} active={pickup === t} onClick={() => setPickup(t)}>{t}</ChipButton>)}
              </div>
            )}
          </div>

          <div>
            <label htmlFor="app-order-note" className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">Izoh (ixtiyoriy)</label>
            <textarea
              id="app-order-note"
              value={note}
              maxLength={300}
              rows={2}
              onChange={e => setNote(e.target.value)}
              placeholder="Masalan: paketga alohida soling"
              className="mt-2 w-full px-4 py-3 rounded-2xl bg-zinc-950 border border-zinc-800 outline-hidden focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30 text-zinc-100 placeholder:text-zinc-600 text-sm transition resize-none"
            />
          </div>

          <div className="space-y-1.5 text-sm border-t border-zinc-800 pt-4">
            <div className="flex justify-between text-zinc-400"><span>Taomlar ({count} ta)</span><span>{money(total)}</span></div>
            <div className="flex justify-between text-zinc-500 text-xs"><span>Xizmat haqi</span><span>olinmaydi</span></div>
            <div className="flex justify-between items-center pt-2">
              <span className="font-bold text-zinc-200">Jami</span>
              <span className="text-2xl font-extrabold text-brand-500" data-testid="cart-total">{money(total)}</span>
            </div>
            <p className="text-xs text-zinc-500">💳 To'lov kafeda, buyurtmani olayotganda. Narx kafeda yana tekshiriladi.</p>
            {cashback > 0 && <p className="text-xs font-semibold text-emerald-400">🎁 Bu buyurtmadan taxminan +{money(cashback)} bonus</p>}
          </div>

          {verified ? (
            <p className="text-xs font-semibold text-emerald-400 flex items-center gap-1.5" data-testid="cart-phone-ok">
              <Icon name="phone" className="w-4 h-4" /> ✅ {maskPhone(phone.session?.phone)} (Telegram orqali tasdiqlangan)
            </p>
          ) : phoneEnabled ? (
            <Notice tone="sky">
              📱 Ilova orqali buyurtma faqat tasdiqlangan raqam bilan (hazil buyurtmadan himoya). Telegram orqali 1 daqiqada, bepul.
            </Notice>
          ) : null}

          {blockText && <Notice tone="gray">ℹ️ {blockText}</Notice>}
          {error && <Notice tone="red" data-testid="cart-error">❌ {error}</Notice>}

          <PrimaryButton onClick={verified ? handleSubmit : openPhone} disabled={sending || Boolean(blockText)} data-testid="cart-submit">
            {sending ? 'Yuborilmoqda...' : verified ? 'Buyurtma berish' : '📱 Raqamni tasdiqlash'}
          </PrimaryButton>
        </Card>
      </div>
    </div>
  );
}
