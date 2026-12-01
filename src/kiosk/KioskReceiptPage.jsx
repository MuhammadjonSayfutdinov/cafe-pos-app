import React, { useCallback, useEffect, useState } from 'react';
import { createKioskApi } from './kioskApi';
import { KIOSK_LANGS, isLiveReceiptStage, parseReceiptParams, receiptStageOf } from './kioskLogic';
import { KIOSK_LANG_LABEL, kioskMoney, kt } from './kioskText';

// Raqamli chek (kiosk ekranidagi QR kod): <sayt>/?receipt=<chek id>&k=<kalit>&l=ru. Kirishsiz, faqat shu chek
// (supabase/kiosk.sql -> kiosk_receipt). Holat o'zi yangilanadi: kassada to'lang -> tayyorlanmoqda -> tayyor -> berildi.

const POLL_MS = 8000;

const STAGE_VIEW = {
  pay: { key: 'stagePay', icon: '💳', cls: 'bg-amber-500/15 border-amber-500/30 text-amber-300' },
  cooking: { key: 'stageCooking', icon: '👨‍🍳', cls: 'bg-sky-500/15 border-sky-500/30 text-sky-300' },
  ready: { key: 'stageReady', icon: '🔔', cls: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300' },
  done: { key: 'stageDone', icon: '✅', cls: 'bg-zinc-800 border-zinc-700 text-zinc-300' },
  cancelled: { key: 'stageCancelled', icon: '❌', cls: 'bg-red-500/15 border-red-500/30 text-red-300' }
};

export default function KioskReceiptPage() {
  const [params] = useState(() => parseReceiptParams(window.location.search));
  const [lang, setLang] = useState(params?.lang || 'uz');
  const [api, setApi] = useState(undefined);
  const [receipt, setReceipt] = useState(null);
  const [state, setState] = useState(params ? 'loading' : 'not_found'); // loading | ok | not_found | error

  useEffect(() => {
    createKioskApi().then(setApi).catch(() => setApi(null));
  }, []);

  const load = useCallback(async () => {
    if (!api || !params) return;
    try {
      const res = await api.receipt(params.id, params.key);
      if (res?.ok) {
        setReceipt(res);
        setState('ok');
      } else {
        setState('not_found');
      }
    } catch {
      setState(prev => (prev === 'ok' ? 'ok' : 'error'));
    }
  }, [api, params]);

  useEffect(() => {
    if (api === null) setState(params ? 'error' : 'not_found');
    load();
  }, [api, load, params]);

  const stage = receipt ? receiptStageOf(receipt.stage) : null;
  useEffect(() => {
    if (!stage || !isLiveReceiptStage(stage)) return undefined;
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, POLL_MS);
    const onVisible = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [stage, load]);

  const view = stage ? STAGE_VIEW[stage] : null;
  const items = Array.isArray(receipt?.items) ? receipt.items : [];

  return (
    <div className="dark min-h-screen bg-zinc-950 text-zinc-300 font-sans antialiased" data-testid="kiosk-receipt-page">
      <div className="max-w-md mx-auto px-4 py-6 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <p className="font-bold text-zinc-100 text-lg truncate">{receipt?.cafe_name ? String(receipt.cafe_name) : kt(lang, 'receipt')}</p>
          <div className="inline-flex bg-zinc-900 border border-zinc-800 rounded-full p-1 shrink-0">
            {KIOSK_LANGS.map(l => (
              <button
                key={l}
                type="button"
                onClick={() => setLang(l)}
                aria-pressed={l === lang}
                title={KIOSK_LANG_LABEL[l]}
                className={`px-3 py-1.5 rounded-full text-xs font-bold uppercase ${l === lang ? 'bg-brand-600 text-white' : 'text-zinc-400'}`}
              >
                {l}
              </button>
            ))}
          </div>
        </div>

        {state === 'loading' && (
          <div className="py-24 flex justify-center">
            <div className="w-12 h-12 rounded-full border-4 border-zinc-800 border-t-brand-500 animate-spin" />
          </div>
        )}

        {(state === 'not_found' || state === 'error') && (
          <div className="py-16 text-center space-y-3">
            <div className="text-6xl" aria-hidden="true">{state === 'error' ? '📴' : '🧾'}</div>
            <h1 className="text-xl font-bold text-zinc-100">{state === 'error' ? kt(lang, 'errorNetwork') : kt(lang, 'receiptNotFound')}</h1>
            {state === 'not_found' && <p className="text-sm text-zinc-400">{kt(lang, 'receiptNotFoundSub')}</p>}
            {state === 'error' && (
              <button type="button" onClick={load} className="px-6 py-3 rounded-full bg-zinc-800 text-zinc-100 font-semibold text-sm">
                {kt(lang, 'retry')}
              </button>
            )}
          </div>
        )}

        {state === 'ok' && receipt && (
          <>
            <div className="rounded-3xl bg-zinc-900 border border-zinc-800 p-6 text-center">
              <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">{kt(lang, 'orderNumber')}</p>
              <p className="text-7xl font-black text-brand-500 tabular-nums mt-1" data-testid="receipt-number">{receipt.number ?? '—'}</p>
              <p className="text-xs text-zinc-500 mt-2">
                {[receipt.date, receipt.time, receipt.place === 'away' ? `🛍️ ${kt(lang, 'awayTag')}` : `🍽️ ${kt(lang, 'hereTag')}`].filter(Boolean).join(' · ')}
              </p>
            </div>

            {view && (
              <div className={`rounded-2xl border px-4 py-4 flex items-center gap-3 font-bold ${view.cls}`} data-testid="receipt-stage" data-stage={stage}>
                <span className="text-3xl" aria-hidden="true">{view.icon}</span>
                <div className="min-w-0">
                  <p className="text-base">{kt(lang, view.key)}</p>
                  {isLiveReceiptStage(stage) && <p className="text-[11px] font-semibold opacity-70">{kt(lang, 'autoRefresh')}</p>}
                </div>
              </div>
            )}

            <div className="rounded-3xl bg-zinc-900 border border-zinc-800 p-5 space-y-2">
              {items.map((it, idx) => (
                <div key={idx} className="flex justify-between gap-3 text-sm">
                  <span className="text-zinc-300">{Number(it.quantity) || 1} × {it.name}</span>
                  <span className="text-zinc-400 tabular-nums shrink-0">{kioskMoney((Number(it.price) || 0) * (Number(it.quantity) || 1), lang)}</span>
                </div>
              ))}
              {Number(receipt.discount) > 0 && (
                <div className="flex justify-between gap-3 text-sm text-emerald-400">
                  <span>{kt(lang, 'discount')}</span>
                  <span className="tabular-nums">-{kioskMoney(receipt.discount, lang)}</span>
                </div>
              )}
              <div className="flex justify-between gap-3 pt-3 mt-1 border-t border-zinc-800 font-extrabold text-zinc-100 text-lg">
                <span>{kt(lang, 'total')}</span>
                <span className="tabular-nums">{kioskMoney(receipt.total, lang)}</span>
              </div>
              <p className={`text-xs font-bold ${receipt.paid ? 'text-emerald-400' : 'text-amber-400'}`}>
                {receipt.paid ? `✓ ${kt(lang, 'paid')}${receipt.paymentMethod ? ` (${receipt.paymentMethod})` : ''}` : kt(lang, 'notPaid')}
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
