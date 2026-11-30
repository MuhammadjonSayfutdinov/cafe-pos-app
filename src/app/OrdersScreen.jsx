import React, { useState } from 'react';
import { Card, Empty, Icon, Notice, Pill, money } from './AppUi';
import { STAGE_INFO, STAGE_STEPS } from './appLogic';
import { whenLabel } from '../utils/cafeTime';

// Buyurtmalar: faol buyurtma holati (jonli, 8 s da yangilanadi) va tarix (ilova, QR-menyu, kassada shu raqam bilan)
export default function OrdersScreen({ app }) {
  const { verified, phoneEnabled, openPhone, entries, history, historyError, loadHistory, navigate, now } = app;
  const [refreshing, setRefreshing] = useState(false);

  if (!verified) {
    return (
      <div className="max-w-xl mx-auto px-4 pt-6 animate-fade-in">
        <Empty icon="receipt" title="Buyurtmalaringiz shu yerda" text="Ilova orqali buyurtma bering yoki raqamingizni tasdiqlang: buyurtmalar holati va tarixi ko'rinadi">
          {phoneEnabled ? (
            <button type="button" onClick={openPhone} data-testid="orders-verify" className="px-7 py-3 rounded-full bg-sky-500 hover:bg-sky-600 text-white font-semibold text-sm transition active:scale-95">
              📱 Raqamni tasdiqlash
            </button>
          ) : (
            <button type="button" onClick={() => navigate('#/menu')} className="px-7 py-3 rounded-full bg-brand-600 text-white font-semibold text-sm">
              Menyuga o'tish
            </button>
          )}
        </Empty>
      </div>
    );
  }

  const refresh = async () => {
    setRefreshing(true);
    try {
      await loadHistory();
    } finally {
      setRefreshing(false);
    }
  };

  const liveList = entries.filter(e => e.live);
  const past = entries.filter(e => !e.live);
  const nowMs = now();

  return (
    <div className="max-w-3xl mx-auto px-4 pt-4 space-y-6 animate-fade-in">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold tracking-tight text-zinc-100">Buyurtmalar</h1>
        <button
          type="button"
          onClick={refresh}
          disabled={refreshing}
          aria-label="Yangilash"
          className="w-10 h-10 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white flex items-center justify-center transition disabled:opacity-50"
        >
          <Icon name="refresh" className={`w-5 h-5 ${refreshing ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {historyError && <Notice tone="red">⚠️ {historyError}</Notice>}
      {!history && !historyError && <p className="text-sm text-zinc-500">Yuklanmoqda...</p>}

      {liveList.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-500">Faol</h2>
          {liveList.map(e => <LiveOrder key={e.id} entry={e} nowMs={nowMs} />)}
        </section>
      )}

      {history && entries.length === 0 && (
        <Empty icon="receipt" title="Hali buyurtma yo'q" text="Menyudan taom tanlang va olib ketish uchun buyurtma bering">
          <button type="button" onClick={() => navigate('#/menu')} className="px-7 py-3 rounded-full bg-brand-600 hover:bg-brand-700 text-white font-semibold text-sm transition active:scale-95">
            Menyuga o'tish
          </button>
        </Empty>
      )}

      {past.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-500">Tarix</h2>
          {past.map(e => <PastOrder key={e.id} entry={e} nowMs={nowMs} />)}
        </section>
      )}
    </div>
  );
}

function ItemsList({ items }) {
  return (
    <div className="space-y-1.5">
      {items.map((it, i) => (
        <div key={`${it.name}-${i}`} className="flex justify-between gap-3 text-sm">
          <span className="text-zinc-300 min-w-0 truncate">{it.name} <span className="text-brand-500 font-bold text-xs">×{it.quantity}</span></span>
          <span className="text-zinc-400 whitespace-nowrap">{money(it.price * it.quantity)}</span>
        </div>
      ))}
    </div>
  );
}

function LiveOrder({ entry, nowMs }) {
  const st = STAGE_INFO[entry.stage];
  return (
    <Card className="p-5 space-y-4" data-testid="live-order">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-bold text-zinc-100">{entry.title}</p>
          <p className="text-xs text-zinc-500">{whenLabel(entry.at, nowMs)}{entry.pickupTime ? ` • olib ketish ${entry.pickupTime}` : ''}</p>
        </div>
        <Pill tone={st.tone}>{st.text}</Pill>
      </div>
      {st.step >= 0 && (
        <ol className="grid grid-cols-4 gap-2" aria-label="Buyurtma bosqichlari">
          {STAGE_STEPS.map((s, i) => (
            <li key={s} className="space-y-1.5">
              <div className={`h-1.5 rounded-full ${st.step >= i ? 'bg-brand-500' : 'bg-zinc-800'}`} />
              <p className={`text-[10px] sm:text-xs font-semibold ${st.step >= i ? 'text-zinc-200' : 'text-zinc-600'}`}>{s}</p>
            </li>
          ))}
        </ol>
      )}
      {entry.stage === 'pending' && <p className="text-xs text-zinc-400">Kafe buyurtmani ko'rib chiqmoqda. Qabul qilingach oshxonaga tushadi.</p>}
      {entry.stage === 'ready' && <Notice tone="green">🥡 Buyurtmangiz tayyor! Kafega kelib oling, to'lov kassada.</Notice>}
      <ItemsList items={entry.items} />
      <div className="flex justify-between items-center border-t border-zinc-800 pt-3">
        <span className="font-bold text-zinc-200 text-sm">Jami</span>
        <span className="font-extrabold text-brand-500">{money(entry.total)}</span>
      </div>
    </Card>
  );
}

function PastOrder({ entry, nowMs }) {
  const [open, setOpen] = useState(false);
  const st = STAGE_INFO[entry.stage];
  return (
    <Card className="p-4" data-testid="past-order">
      <button type="button" onClick={() => setOpen(o => !o)} className="w-full text-left flex items-center gap-3" aria-expanded={open}>
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-zinc-100 text-sm truncate">{entry.title}</p>
          <p className="text-xs text-zinc-500">
            {whenLabel(entry.at, nowMs)} • {entry.items.length} xil taom
            {entry.stage === 'rejected' || entry.stage === 'cancelled' ? ` • ${st.text}` : ''}
          </p>
        </div>
        <div className="text-right shrink-0">
          <p className={`font-bold text-sm ${entry.stage === 'rejected' || entry.stage === 'cancelled' ? 'text-zinc-500 line-through' : 'text-zinc-100'}`}>{money(entry.total)}</p>
          {entry.bonus > 0 && <p className="text-[11px] font-semibold text-emerald-400">+{money(entry.bonus)} bonus</p>}
        </div>
        <Icon name="chevron" className={`w-4 h-4 text-zinc-600 transition ${open ? 'rotate-90' : ''}`} />
      </button>
      {open && <div className="mt-3 pt-3 border-t border-zinc-800"><ItemsList items={entry.items} /></div>}
    </Card>
  );
}
