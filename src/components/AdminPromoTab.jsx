import React, { useMemo, useState } from 'react';
import useSticky from '../hooks/useSticky';
import ToggleSwitch from './ToggleSwitch';
import { notify, confirmAsync } from '../utils/notify';
import { newId } from '../utils/ids';
import { escapeHtml } from '../utils/telegramNotifier';
import { printHtml } from '../utils/kitchenStations';
import { ORDER_TYPES } from '../utils/orderType';
import {
  DAY_LABELS,
  PROMOS_KEY,
  codeKey,
  emptyPromoForm,
  generateCouponCode,
  promoDiscountTotal,
  promoList,
  promoState,
  promoSummary,
  promoToForm,
  promoUsage,
  usageLimitOf,
  validatePromoForm
} from '../utils/promo';

// Boshqaruv -> "🎟️ Promo-kodlar" (6-bosqich, 1-qadam). Promo-kod (hammaga e'lon qilinadi, cheklovlari bilan)
// va bir martalik kuponlar. Qoidalar va tekshiruv: src/utils/promo.ts (npm run test:promo).
// Yozish faqat "Tizim sozlamalari" huquqli admin (supabase/security.sql: pos_promos).

const STATE_BADGE = {
  active: { text: 'Faol', cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' },
  off: { text: "O'chiq", cls: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300' },
  scheduled: { text: 'Kutilmoqda', cls: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300' },
  expired: { text: 'Muddati tugagan', cls: 'bg-red-100 text-red-600 dark:bg-red-900/40 dark:text-red-300' },
  used_up: { text: 'Ishlatib bo\'lingan', cls: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300' }
};

const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

const fmtDate = (ms) => {
  const n = Number(ms) || 0;
  if (n <= 0) return '';
  const d = new Date(n);
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
};

/** Cheklovlar (kartadagi kichik yozuvlar) */
function conditionChips(p) {
  const out = [];
  if (Number(p.minSubTotal) > 0) out.push(`🧾 ${Number(p.minSubTotal).toLocaleString()} so'mdan`);
  if (p.startsAt || p.endsAt) {
    out.push(`📅 ${p.startsAt ? fmtDate(p.startsAt) : '...'} - ${p.endsAt ? fmtDate(p.endsAt) : '...'}`);
  }
  if (Array.isArray(p.days) && p.days.length > 0) {
    out.push(`🗓 ${WEEK_ORDER.filter(d => p.days.includes(d)).map(d => DAY_LABELS[d]).join(', ')}`);
  }
  if (p.timeFrom && p.timeTo) out.push(`🕒 ${p.timeFrom}-${p.timeTo}`);
  if (Array.isArray(p.orderTypes) && p.orderTypes.length > 0) {
    out.push(ORDER_TYPES.filter(t => p.orderTypes.includes(t.id)).map(t => `${t.icon} ${t.label}`).join(', '));
  }
  return out;
}

const inputCls = 'w-full p-3 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 font-bold text-sm text-gray-900 dark:text-white outline-hidden focus:border-brand-500';
const labelCls = 'block text-[11px] font-black uppercase tracking-wider text-gray-500 mb-1';

function ChipToggle({ active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`px-3 py-2 rounded-xl text-xs font-black transition active:scale-95 ${
        active
          ? 'bg-brand-600 text-white shadow-xs'
          : 'bg-gray-100 dark:bg-gray-900 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
      }`}
    >
      {children}
    </button>
  );
}

export default function AdminPromoTab({ orders = [], currentUser, cafeName = '', addAuditLog, canEdit = true }) {
  const [storedPromos, setPromos] = useSticky(PROMOS_KEY, []);
  const promos = useMemo(() => promoList(storedPromos), [storedPromos]);
  const safeOrders = Array.isArray(orders) ? orders : [];
  const [view, setView] = useState('promo'); // 'promo' | 'coupon'
  const [search, setSearch] = useState('');
  const [editor, setEditor] = useState(null); // { id: string|null, form }
  const [formError, setFormError] = useState('');
  const [openBatch, setOpenBatch] = useState(null);
  const nowMs = Date.now();
  const actorName = currentUser?.name || 'Admin';

  const audit = (action, details) => {
    if (typeof addAuditLog === 'function') addAuditLog(action, details);
  };

  const q = codeKey(search);
  const promoCodes = promos.filter(p => p.kind !== 'coupon');
  const coupons = promos.filter(p => p.kind === 'coupon');

  const visiblePromos = promoCodes
    .filter(p => !q || codeKey(p.code).includes(q) || codeKey(p.title).includes(q))
    .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));

  // Kuponlar to'plam (bir marta yaratilganlar) bo'yicha
  const batches = useMemo(() => {
    const map = new Map();
    coupons.forEach(c => {
      const key = c.batchId || c.id;
      if (!map.has(key)) map.set(key, { id: key, items: [] });
      map.get(key).items.push(c);
    });
    return Array.from(map.values())
      .map(b => {
        const used = b.items.filter(c => promoUsage(c, safeOrders) >= usageLimitOf(c)).length;
        return { ...b, first: b.items[0], used, free: b.items.length - used };
      })
      .filter(b => !q || b.items.some(c => codeKey(c.code).includes(q)) || codeKey(b.first.title).includes(q))
      .sort((a, b) => (Number(b.first.createdAt) || 0) - (Number(a.first.createdAt) || 0));
  }, [coupons, safeOrders, q]);

  const openCreate = (kind) => {
    setFormError('');
    setEditor({ id: null, form: emptyPromoForm(kind) });
  };

  const openEdit = (p) => {
    setFormError('');
    setEditor({ id: p.id, form: promoToForm(p) });
  };

  const setField = (key, value) => setEditor(prev => (prev ? { ...prev, form: { ...prev.form, [key]: value } } : prev));
  const toggleIn = (key, value) => setEditor(prev => {
    if (!prev) return prev;
    const list = Array.isArray(prev.form[key]) ? prev.form[key] : [];
    const next = list.includes(value) ? list.filter(x => x !== value) : [...list, value];
    return { ...prev, form: { ...prev.form, [key]: next } };
  });

  const handleSave = (e) => {
    e.preventDefault();
    if (!editor || !canEdit) return;
    const res = validatePromoForm(editor.form, promos, editor.id);
    if (!res.ok) {
      setFormError(res.error);
      return;
    }
    const now = Date.now();
    const { fields, count } = res;
    if (editor.id) {
      setPromos(prev => (Array.isArray(prev) ? prev : []).map(p => (p && p.id === editor.id
        ? { ...p, ...fields, code: fields.code || p.code, updatedAt: now, updatedBy: actorName }
        : p)));
      audit('Promo-kod tahrirlandi', `${fields.code} • ${promoSummary(fields)}`);
      notify(`✅ ${fields.code} saqlandi`);
    } else if (fields.kind === 'coupon') {
      const batchId = newId('batch_');
      const taken = promos.map(p => p.code);
      const created = [];
      for (let i = 0; i < count; i += 1) {
        const code = count === 1 && fields.code ? fields.code : generateCouponCode([...taken, ...created.map(c => c.code)]);
        created.push({ ...fields, id: newId('coupon_'), code, batchId, createdAt: now + i, createdBy: actorName });
      }
      setPromos(prev => [...created, ...(Array.isArray(prev) ? prev : [])]);
      audit('Kuponlar yaratildi', `${count} ta • ${promoSummary(fields)}${fields.title ? ` • ${fields.title}` : ''}`);
      notify(`✅ ${count} ta kupon yaratildi`);
      setView('coupon');
      setOpenBatch(batchId);
    } else {
      const record = { ...fields, id: newId('promo_'), createdAt: now, createdBy: actorName };
      setPromos(prev => [record, ...(Array.isArray(prev) ? prev : [])]);
      audit('Promo-kod yaratildi', `${fields.code} • ${promoSummary(fields)}`);
      notify(`✅ ${fields.code} promo-kodi yaratildi`);
      setView('promo');
    }
    setEditor(null);
  };

  const setActive = (ids, active) => {
    if (!canEdit) return;
    const set = new Set(ids);
    const now = Date.now();
    setPromos(prev => (Array.isArray(prev) ? prev : []).map(p => (p && set.has(p.id) ? { ...p, active, updatedAt: now, updatedBy: actorName } : p)));
  };

  const handleToggle = (p, active) => {
    setActive([p.id], active);
    audit(active ? 'Promo-kod yoqildi' : "Promo-kod o'chirildi", p.code);
  };

  const handleDelete = async (items, label) => {
    if (!canEdit || items.length === 0) return;
    const used = items.some(p => promoUsage(p, safeOrders) > 0);
    const ok = await confirmAsync(
      `${label} o'chirilsinmi?${used ? "\nIshlatilgan cheklar o'zgarmaydi (chekda kod va chegirma qoladi). Faqat to'xtatish kerak bo'lsa - tugmani o'chiring." : ''}`,
      { confirmText: "O'chirish", danger: true }
    );
    if (!ok) return;
    const set = new Set(items.map(p => p.id));
    setPromos(prev => (Array.isArray(prev) ? prev : []).filter(p => !(p && set.has(p.id))));
    audit("Promo-kod o'chirildi (butunlay)", label);
  };

  const copyCodes = async (items) => {
    const text = items.map(c => c.code).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      notify(`📋 ${items.length} ta kod nusxalandi`);
    } catch {
      notify("Nusxalab bo'lmadi: kodlarni ro'yxatdan qo'lda yozib oling", 'error');
    }
  };

  const printCoupons = (batch) => {
    const free = batch.items.filter(c => promoUsage(c, safeOrders) < usageLimitOf(c) && c.active !== false);
    if (free.length === 0) {
      notify("Chop etish uchun bo'sh kupon yo'q");
      return;
    }
    const f = batch.first;
    const cards = free.map(c => `
      <div class="c">
        <div class="n">${escapeHtml(cafeName || 'Kafe')}</div>
        ${f.title ? `<div class="t">${escapeHtml(f.title)}</div>` : ''}
        <div class="v">${escapeHtml(promoSummary(f))} chegirma</div>
        <div class="code">${escapeHtml(c.code)}</div>
        <div class="s">Bir martalik${f.endsAt ? ` • ${escapeHtml(fmtDate(f.endsAt))} gacha` : ''}${Number(f.minSubTotal) > 0 ? ` • ${Number(f.minSubTotal).toLocaleString()} so'mdan` : ''}</div>
      </div>`).join('');
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Kuponlar</title><style>
      @page { size: A4; margin: 10mm; }
      body { font-family: Arial, sans-serif; margin: 0; }
      .g { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm; }
      .c { border: 1.5px dashed #000; border-radius: 4mm; padding: 5mm; text-align: center; break-inside: avoid; }
      .n { font-weight: bold; font-size: 14pt; }
      .t { font-size: 11pt; margin-top: 1mm; }
      .v { font-size: 16pt; font-weight: bold; margin: 2mm 0; }
      .code { font-family: monospace; font-size: 18pt; letter-spacing: 1px; border: 1px solid #000; display: inline-block; padding: 1mm 3mm; }
      .s { font-size: 9pt; margin-top: 2mm; }
    </style></head><body><div class="g">${cards}</div></body></html>`;
    if (!printHtml(html)) notify("Chop etib bo'lmadi", 'error');
  };

  const form = editor?.form;
  const isCouponForm = form?.kind === 'coupon';

  return (
    <div className="space-y-4 animate-fade-in" data-testid="admin-promo-tab">
      {/* SARLAVHA */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-gray-900 dark:text-white">🎟️ Promo-kodlar va kuponlar</h2>
          <p className="text-xs font-bold text-gray-500 mt-1 max-w-xl">
            Kassir kodni to'lov oynasida kiritadi. Chegirma faqat taomlarga (xizmat haqi va yetkazish narxiga emas),
            qo'lda chegirma bilan birga ishlamaydi. Har ishlatish jurnal va Telegramga yoziladi.
          </p>
        </div>
        {canEdit && (
          <div className="flex gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openCreate('promo')}
              data-testid="promo-create"
              className="px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white font-black text-xs sm:text-sm shadow-md shadow-brand-600/25 transition active:scale-95"
            >
              ➕ Promo-kod
            </button>
            <button
              type="button"
              onClick={() => openCreate('coupon')}
              data-testid="coupon-create"
              className="px-4 py-2.5 rounded-xl bg-white dark:bg-gray-900 border border-brand-300 dark:border-brand-800 text-brand-700 dark:text-brand-300 font-black text-xs sm:text-sm transition active:scale-95"
            >
              🎟 Kuponlar
            </button>
          </div>
        )}
      </div>

      {/* FILTR */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="grid grid-cols-2 gap-1 p-1 bg-gray-100 dark:bg-gray-900 rounded-2xl sm:w-80">
          {[
            { id: 'promo', label: `Promo-kodlar (${promoCodes.length})` },
            { id: 'coupon', label: `Kuponlar (${coupons.length})` }
          ].map(t => (
            <button
              key={t.id}
              type="button"
              onClick={() => setView(t.id)}
              className={`py-2 rounded-xl font-black text-xs transition ${
                view === t.id ? 'bg-white dark:bg-gray-700 text-brand-600 dark:text-white shadow-xs' : 'text-gray-500 dark:text-gray-400'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <input
          type="text"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="🔍 Kod yoki nom bo'yicha qidirish"
          className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs font-bold text-gray-900 dark:text-white outline-hidden focus:border-brand-500"
        />
      </div>

      {/* PROMO-KODLAR */}
      {view === 'promo' && (
        visiblePromos.length === 0 ? (
          <div className="p-6 rounded-3xl border border-dashed border-gray-200 dark:border-gray-700 text-center text-sm font-bold text-gray-400">
            {search ? 'Topilmadi' : "Hali promo-kod yo'q. \"➕ Promo-kod\" bilan yarating (masalan NAVRUZ20 - 20%)."}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {visiblePromos.map(p => {
              const state = promoState(p, safeOrders, nowMs);
              const badge = STATE_BADGE[state];
              const used = promoUsage(p, safeOrders);
              const limit = usageLimitOf(p);
              const given = promoDiscountTotal(p, safeOrders);
              return (
                <div key={p.id} data-testid="promo-card" className="p-4 rounded-3xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-xs flex flex-col gap-2.5">
                  <div className="flex justify-between items-start gap-2">
                    <div className="min-w-0">
                      <p className="font-mono font-black text-lg text-gray-900 dark:text-white tracking-wider truncate">{p.code}</p>
                      <p className="text-xs font-bold text-gray-500 truncate">{p.title || 'Promo-kod'}</p>
                    </div>
                    <ToggleSwitch checked={p.active !== false} onChange={v => handleToggle(p, v)} locked={!canEdit} label={`${p.code} faol`} />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="px-2.5 py-1 rounded-lg bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300 text-xs font-black">
                      -{promoSummary(p)}
                    </span>
                    <span className={`px-2 py-1 rounded-lg text-[10px] font-black uppercase ${badge.cls}`}>{badge.text}</span>
                  </div>
                  {conditionChips(p).length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {conditionChips(p).map(c => (
                        <span key={c} className="px-2 py-0.5 rounded-md bg-gray-100 dark:bg-gray-900 text-[11px] font-bold text-gray-600 dark:text-gray-300">{c}</span>
                      ))}
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-gray-100 dark:border-gray-700">
                    <span className="text-[11px] font-black text-gray-500">
                      {used}{limit > 0 ? `/${limit}` : ''} marta{given > 0 ? ` • -${given.toLocaleString()} so'm` : ''}
                    </span>
                    {canEdit && (
                      <span className="flex gap-1.5">
                        <button type="button" onClick={() => openEdit(p)} className="px-3 py-1.5 rounded-lg bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 text-xs font-black hover:bg-gray-200">✏️</button>
                        <button type="button" onClick={() => handleDelete([p], p.code)} className="px-3 py-1.5 rounded-lg bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-300 text-xs font-black hover:bg-red-100">🗑</button>
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {/* KUPONLAR (to'plam bo'yicha) */}
      {view === 'coupon' && (
        batches.length === 0 ? (
          <div className="p-6 rounded-3xl border border-dashed border-gray-200 dark:border-gray-700 text-center text-sm font-bold text-gray-400">
            {search ? 'Topilmadi' : "Hali kupon yo'q. \"🎟 Kuponlar\" bilan bir nechta bir martalik kupon yarating (sovg'a, keyingi tashrif uchun)."}
          </div>
        ) : (
          <div className="space-y-3">
            {batches.map(b => {
              const f = b.first;
              const isOpen = openBatch === b.id;
              const allActive = b.items.every(c => c.active !== false);
              return (
                <div key={b.id} data-testid="coupon-batch" className="rounded-3xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-xs">
                  <div className="p-4 flex flex-col lg:flex-row lg:items-center gap-3">
                    <button type="button" onClick={() => setOpenBatch(isOpen ? null : b.id)} className="flex-1 min-w-0 text-left">
                      <p className="font-black text-base text-gray-900 dark:text-white truncate">
                        🎟 {f.title || 'Kuponlar'} <span className="text-brand-600 dark:text-brand-400">-{promoSummary(f)}</span>
                      </p>
                      <p className="text-[11px] font-bold text-gray-500 mt-0.5">
                        {b.items.length} ta • ✅ {b.used} ishlatilgan • ⏳ {b.free} bo'sh
                        {f.endsAt ? ` • ${fmtDate(f.endsAt)} gacha` : ''} • {isOpen ? '▲ yopish' : '▼ kodlar'}
                      </p>
                      {conditionChips(f).length > 0 && (
                        <p className="text-[11px] font-bold text-gray-400 mt-0.5 truncate">{conditionChips(f).join(' • ')}</p>
                      )}
                    </button>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button type="button" onClick={() => copyCodes(b.items.filter(c => promoUsage(c, safeOrders) < 1))} className="px-3 py-2 rounded-xl bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 text-xs font-black hover:bg-gray-200">📋 Nusxalash</button>
                      <button type="button" onClick={() => printCoupons(b)} className="px-3 py-2 rounded-xl bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 text-xs font-black hover:bg-gray-200">🖨 Chop etish</button>
                      {canEdit && (
                        <>
                          <ToggleSwitch
                            checked={allActive}
                            onChange={v => {
                              setActive(b.items.map(c => c.id), v);
                              audit(v ? 'Kuponlar yoqildi' : "Kuponlar o'chirildi", `${b.items.length} ta • ${f.title || promoSummary(f)}`);
                            }}
                            label="Kuponlar faol"
                          />
                          <button type="button" onClick={() => handleDelete(b.items, `${b.items.length} ta kupon (${f.title || promoSummary(f)})`)} className="px-3 py-2 rounded-xl bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-300 text-xs font-black hover:bg-red-100">🗑</button>
                        </>
                      )}
                    </div>
                  </div>
                  {isOpen && (
                    <div className="px-4 pb-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
                      {b.items.map(c => {
                        const st = promoState(c, safeOrders, nowMs);
                        return (
                          <div key={c.id} className="px-3 py-2 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-100 dark:border-gray-700 flex items-center justify-between gap-2">
                            <span className="font-mono font-black text-sm text-gray-900 dark:text-white tracking-wider">{c.code}</span>
                            <span className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${STATE_BADGE[st].cls}`}>
                              {st === 'used_up' ? 'Ishlatildi' : STATE_BADGE[st].text}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      )}

      {/* YARATISH / TAHRIRLASH OYNASI */}
      {editor && form && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => setEditor(null)}>
          <form
            onSubmit={handleSave}
            onClick={e => e.stopPropagation()}
            data-testid="promo-form"
            className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto bg-white dark:bg-gray-800 rounded-t-3xl sm:rounded-3xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex justify-between items-center gap-2">
              <h3 className="text-lg font-black text-gray-900 dark:text-white">
                {editor.id ? '✏️ Tahrirlash' : isCouponForm ? '🎟 Yangi kuponlar' : '➕ Yangi promo-kod'}
              </h3>
              <button type="button" onClick={() => setEditor(null)} className="w-9 h-9 rounded-xl bg-gray-100 dark:bg-gray-700 font-black text-gray-500">✕</button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {isCouponForm && !editor.id ? (
                <div>
                  <label className={labelCls} htmlFor="promo-count">Nechta kupon</label>
                  <input id="promo-count" type="number" min="1" max="200" value={form.count} onChange={e => setField('count', e.target.value)} className={inputCls} />
                </div>
              ) : (
                <div>
                  <label className={labelCls} htmlFor="promo-code">Kod</label>
                  <input
                    id="promo-code"
                    type="text"
                    value={form.code}
                    onChange={e => setField('code', e.target.value.toUpperCase())}
                    placeholder="NAVRUZ20"
                    autoCapitalize="characters"
                    autoComplete="off"
                    spellCheck={false}
                    className={`${inputCls} font-mono uppercase tracking-wider`}
                  />
                </div>
              )}
              <div>
                <label className={labelCls} htmlFor="promo-title">Nomi (ixtiyoriy)</label>
                <input id="promo-title" type="text" maxLength={60} value={form.title} onChange={e => setField('title', e.target.value)} placeholder={isCouponForm ? "Sovg'a kuponi" : 'Navro\'z aksiyasi'} className={inputCls} />
              </div>
            </div>
            {isCouponForm && !editor.id && (
              <p className="text-[11px] font-bold text-gray-500 -mt-2">Har bir kupon noyob kod oladi (K-XXXX-XXXX) va faqat bir marta ishlaydi.</p>
            )}

            <div>
              <span className={labelCls}>Chegirma</span>
              <div className="grid grid-cols-2 gap-1 p-1 bg-gray-100 dark:bg-gray-900 rounded-2xl mb-2">
                {[{ id: 'percent', label: 'Foiz (%)' }, { id: 'sum', label: "So'mda" }].map(t => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setField('type', t.id)}
                    className={`py-2 rounded-xl font-black text-xs transition ${form.type === t.id ? 'bg-white dark:bg-gray-700 text-brand-600 dark:text-white shadow-xs' : 'text-gray-500'}`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="number"
                  min="1"
                  aria-label="Chegirma qiymati"
                  value={form.value}
                  onChange={e => setField('value', e.target.value)}
                  placeholder={form.type === 'percent' ? '10 (%)' : "20000 (so'm)"}
                  className={inputCls}
                />
                {form.type === 'percent' && (
                  <input
                    type="number"
                    min="0"
                    aria-label="Eng ko'p chegirma"
                    value={form.maxDiscount}
                    onChange={e => setField('maxDiscount', e.target.value)}
                    placeholder="Eng ko'pi, so'm (ixt.)"
                    className={inputCls}
                  />
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls} htmlFor="promo-min">Eng kam buyurtma</label>
                <input id="promo-min" type="number" min="0" value={form.minSubTotal} onChange={e => setField('minSubTotal', e.target.value)} placeholder="so'm (ixtiyoriy)" className={inputCls} />
              </div>
              {!isCouponForm && (
                <div>
                  <label className={labelCls} htmlFor="promo-max-uses">Necha marta ishlaydi</label>
                  <input id="promo-max-uses" type="number" min="0" value={form.maxUses} onChange={e => setField('maxUses', e.target.value)} placeholder="cheklanmagan" className={inputCls} />
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls} htmlFor="promo-start">Boshlanadi</label>
                <input id="promo-start" type="date" value={form.startDate} onChange={e => setField('startDate', e.target.value)} className={inputCls} />
              </div>
              <div>
                <label className={labelCls} htmlFor="promo-end">Tugaydi (shu kun oxirigacha)</label>
                <input id="promo-end" type="date" value={form.endDate} onChange={e => setField('endDate', e.target.value)} className={inputCls} />
              </div>
            </div>

            <div>
              <span className={labelCls}>Hafta kunlari (hech biri - har kuni)</span>
              <div className="flex flex-wrap gap-1.5">
                {WEEK_ORDER.map(d => (
                  <ChipToggle key={d} active={form.days.includes(d)} onClick={() => toggleIn('days', d)}>{DAY_LABELS[d]}</ChipToggle>
                ))}
              </div>
            </div>

            <div>
              <span className={labelCls}>Soat oralig'i (ixtiyoriy, masalan 12:00 - 15:00)</span>
              <div className="grid grid-cols-2 gap-3">
                <input type="time" aria-label="Soat boshlanishi" value={form.timeFrom} onChange={e => setField('timeFrom', e.target.value)} className={inputCls} />
                <input type="time" aria-label="Soat tugashi" value={form.timeTo} onChange={e => setField('timeTo', e.target.value)} className={inputCls} />
              </div>
            </div>

            <div>
              <span className={labelCls}>Buyurtma turi (hech biri - hammasi)</span>
              <div className="flex flex-wrap gap-1.5">
                {ORDER_TYPES.map(t => (
                  <ChipToggle key={t.id} active={form.orderTypes.includes(t.id)} onClick={() => toggleIn('orderTypes', t.id)}>{t.icon} {t.label}</ChipToggle>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-gray-50 dark:bg-gray-900">
              <span className="text-sm font-black text-gray-800 dark:text-gray-100">Faol (kassada ishlaydi)</span>
              <ToggleSwitch checked={form.active} onChange={v => setField('active', v)} label="Faol" />
            </div>

            {formError && (
              <p className="text-xs font-black text-red-600 dark:text-red-400" role="alert" data-testid="promo-form-error">{formError}</p>
            )}

            <div className="flex gap-2 pt-1">
              <button type="button" onClick={() => setEditor(null)} className="flex-1 py-3 rounded-2xl bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 font-black text-sm">Bekor qilish</button>
              <button type="submit" data-testid="promo-save" className="flex-1 py-3 rounded-2xl bg-brand-600 hover:bg-brand-700 text-white font-black text-sm shadow-md shadow-brand-600/25">Saqlash</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
