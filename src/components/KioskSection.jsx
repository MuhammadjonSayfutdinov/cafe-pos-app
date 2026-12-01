import React, { useCallback, useEffect, useRef, useState } from 'react';
import useSticky from '../hooks/useSticky';
import { callRpc } from '../sync/engine';
import { listKiosks, pairKiosk, updateKiosk } from '../sync/staffAuth';
import { QR_BASE_URL_KEY, isLocalOnlyUrl, resolveQrBaseUrl } from '../qr/tableQrUrl';
import {
  DEFAULT_KIOSK_SETTINGS, KIOSK_LANGS, KIOSK_LAYOUTS, KIOSK_LAYOUT_LABEL, KIOSK_SETTINGS_KEY, cleanPairCode,
  isKioskOnline, kioskPageUrl, normalizeKioskSettings
} from '../kiosk/kioskLogic';
import { KIOSK_LANG_LABEL } from '../kiosk/kioskText';
import { describeAgent } from './AdminDevicesSection';
import ToggleSwitch from './ToggleSwitch';
import { confirmAsync, notify } from '../utils/notify';

// Admin -> Tizim Sozlamalari -> "🖥️ Kiosklar" (6-bosqich, 4-qadam). Kiosk: <sayt>/?kiosk=1 (src/kiosk/).
// Kiosk qurilmasi security.sql dagi tasdiqdan o'tadi (9-bo'lim): kiosk ekranidagi 6 raqamli kodni shu yerda kiritish.
// Ro'yxat va ulash - Ega yoki "Tizim sozlamalari" huquqli admin (shu qurilmada internet bilan kirgan bo'lishi kerak).
// Sozlamalar (pos_kiosk_settings) bulut orqali kioskka boradi: "Kassada to'layman" oshxonaga qachon, 60+15 s, tillar.

const IDLE_OPTIONS = [30, 45, 60, 90, 120, 180];
const WARN_OPTIONS = [10, 15, 20, 30];

const inputCls = 'w-full px-4 py-3 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-sm font-bold text-gray-900 dark:text-white outline-hidden focus:border-brand-500';
const labelCls = 'block text-xs font-black text-gray-500 dark:text-gray-400 mb-1.5';
const smallBtn = 'px-3 py-1.5 rounded-xl text-xs font-black disabled:opacity-60';

const SERVER_TEXT = {
  checking: { cls: 'bg-gray-50 dark:bg-gray-900/60 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300', text: '⏳ Server tekshirilmoqda...' },
  ok: { cls: 'bg-emerald-50 dark:bg-emerald-900/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200', text: '✅ Server tayyor: security.sql va kiosk.sql ishga tushirilgan' },
  missing: { cls: 'bg-red-50 dark:bg-red-900/30 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300', text: "⛔ supabase/kiosk.sql (yoki security.sql ning yangi versiyasi) ishga tushirilmagan: kiosk ishlamaydi" },
  nosync: { cls: 'bg-red-50 dark:bg-red-900/30 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300', text: '⛔ Bulut (Supabase) ulanmagan: kiosk ishlamaydi' }
};

const formatTime = (iso) => {
  const d = new Date(iso);
  return iso && !Number.isNaN(d.getTime()) ? d.toLocaleString() : '—';
};

export default function KioskSection({ addAuditLog }) {
  const [saved, setSaved] = useSticky(KIOSK_SETTINGS_KEY, DEFAULT_KIOSK_SETTINGS);
  const [baseUrl] = useSticky(QR_BASE_URL_KEY, '');
  const settings = normalizeKioskSettings(saved);
  const [form, setForm] = useState(settings);
  const dirtyRef = useRef(false);
  const savedKey = JSON.stringify(settings);
  useEffect(() => {
    if (!dirtyRef.current) setForm(normalizeKioskSettings(saved));
  }, [savedKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const [server, setServer] = useState({ state: 'checking', text: '' });
  const [kiosks, setKiosks] = useState(null);
  const [pending, setPending] = useState(0);
  const [listError, setListError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pair, setPair] = useState({ open: false, code: '', name: '', layout: 'auto' });
  const [editing, setEditing] = useState(null); // { id, name }

  const link = kioskPageUrl(resolveQrBaseUrl(baseUrl));
  const localOnly = isLocalOnlyUrl(baseUrl);

  const load = useCallback(async () => {
    setBusy(true);
    // kiosk.sql bormi: noto'g'ri kalit bilan so'rov "device" deb qaytadi, fayl yo'q bo'lsa - "funksiya topilmadi"
    try {
      await callRpc('kiosk_menu', { p_token: '' });
      setServer({ state: 'ok', text: '' });
    } catch (e) {
      const msg = String(e?.message || e || '');
      if (/could not find the function|schema cache|PGRST202|topilmadi/i.test(msg)) setServer({ state: 'missing', text: '' });
      else if (/ulanmagan/i.test(msg)) setServer({ state: 'nosync', text: '' });
      else setServer({ state: 'error', text: msg });
    }
    const res = await listKiosks();
    setBusy(false);
    if (res.ok) {
      setKiosks(res.kiosks);
      setPending(res.pending);
      setListError('');
    } else {
      setKiosks(null);
      if (res.reason === 'missing') setServer({ state: 'missing', text: '' });
      setListError(res.reason === 'offline'
        ? "📴 Server bilan aloqa yo'q: kiosklar ro'yxati uchun internet kerak."
        : res.reason === 'missing'
        ? ''
        : "🔒 Kiosklarni faqat Ega yoki \"Tizim sozlamalari\" huquqli admin ko'radi va ulaydi. Shu qurilmada internet bor paytda PIN bilan qayta kiring.");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const set = (key) => (value) => {
    dirtyRef.current = true;
    setForm(f => ({ ...f, [key]: value }));
  };

  const toggleLang = (l) => {
    dirtyRef.current = true;
    setForm(f => {
      const has = f.langs.includes(l);
      const next = has ? f.langs.filter(x => x !== l) : [...f.langs, l];
      return { ...f, langs: next.length > 0 ? KIOSK_LANGS.filter(x => next.includes(x)) : f.langs };
    });
  };

  const handleSave = () => {
    const next = normalizeKioskSettings(form);
    dirtyRef.current = false;
    setSaved(next);
    setForm(next);
    if (typeof addAuditLog === 'function') {
      addAuditLog('Kiosk sozlandi',
        `"Kassada to'layman": ${next.kitchen === 'immediate' ? 'darhol oshxonaga' : "to'lovdan keyin oshxonaga"}, ` +
        `harakatsizlik ${next.idleSec}+${next.warnSec} s, tillar: ${next.langs.join(', ')}`);
    }
    notify('✅ Kiosk sozlamalari saqlandi (kiosk 2 daqiqa ichida oladi)', 'success');
  };

  const handlePair = async (e) => {
    e.preventDefault();
    const code = cleanPairCode(pair.code);
    if (code.length !== 6) {
      notify("Kiosk ekranidagi 6 raqamli kodni kiriting", 'error');
      return;
    }
    setBusy(true);
    const res = await pairKiosk(code, pair.name.trim(), pair.layout);
    setBusy(false);
    if (!res.ok) {
      notify(res.reason === 'not_found'
        ? "❌ Bunday kod yo'q yoki muddati o'tgan. Kiosk ekranidagi kodni qayta tekshiring."
        : res.reason === 'settings_right'
        ? '⛔️ Faqat Ega yoki "Tizim sozlamalari" huquqli admin ulay oladi'
        : res.reason === 'offline'
        ? "📴 Internet yo'q"
        : "❌ Ulab bo'lmadi", 'error');
      return;
    }
    if (typeof addAuditLog === 'function') addAuditLog('Kiosk ulandi', `"${res.name || 'Kiosk'}" (${KIOSK_LAYOUT_LABEL[pair.layout] || pair.layout})`);
    notify(`✅ "${res.name || 'Kiosk'}" ulandi: kiosk bir necha soniyada o'zi ochiladi`, 'success');
    setPair({ open: false, code: '', name: '', layout: 'auto' });
    load();
  };

  const act = async (k, action, opts = {}) => {
    if (action === 'revoke') {
      const ok = await confirmAsync(
        `⛔️ "${k.name || 'Kiosk'}" bloklansinmi?\n\nKiosk darhol "vaqtincha ishlamayapti" ekraniga o'tadi va buyurtma qabul qilmaydi. Keyin qayta tasdiqlash mumkin.`,
        { confirmText: 'Bloklash', danger: true }
      );
      if (!ok) return;
    }
    if (action === 'forget') {
      const ok = await confirmAsync(`🗑 "${k.name || 'Kiosk'}" ro'yxatdan o'chirilsinmi? Qayta ishlatish uchun yangi kod bilan ulanadi.`, { confirmText: "O'chirish", danger: true });
      if (!ok) return;
    }
    setBusy(true);
    const res = await updateKiosk(k.id, action, opts);
    setBusy(false);
    if (!res.ok) {
      notify(res.reason === 'offline' ? "📴 Internet yo'q" : "❌ Bajarib bo'lmadi", 'error');
      return;
    }
    const label = { revoke: 'Kiosk bloklandi', restore: 'Kiosk qayta tasdiqlandi', forget: "Kiosk o'chirildi", rename: 'Kiosk nomi', layout: 'Kiosk ekran uslubi' }[action];
    if (typeof addAuditLog === 'function' && label) {
      addAuditLog(label, `"${k.name || 'Kiosk'}"${opts.name ? ` → "${opts.name}"` : ''}${opts.layout ? ` → ${KIOSK_LAYOUT_LABEL[opts.layout] || opts.layout}` : ''}`);
    }
    notify(`✅ ${label}`, 'success');
    setEditing(null);
    load();
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      notify('📋 Havola nusxalandi', 'success');
    } catch {
      notify(link, 'info');
    }
  };

  const check = SERVER_TEXT[server.state] || {
    cls: 'bg-amber-50 dark:bg-amber-900/30 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200',
    text: `⚠️ Serverni tekshirib bo'lmadi: ${server.text || "noma'lum xato"} (internetni tekshiring)`
  };

  return (
    <div className="bg-white dark:bg-gray-800 rounded-3xl p-6 md:p-8 shadow-xs border border-gray-100 dark:border-gray-700 space-y-5" data-testid="kiosk-section">
      <div>
        <h3 className="text-lg font-black text-gray-900 dark:text-white">🖥️ Kiosklar (kafe ichidagi sensorli ekran)</h3>
        <ul className="mt-2 space-y-1 text-xs font-bold text-gray-500 dark:text-gray-400">
          <li>👆 Mijoz o'zi: til, shu yerda / olib ketish, menyu, savat, to'lov ("Kassada to'layman"), raqamli chek (QR).</li>
          <li>🔐 Kiosk kafe hisobiga ulanmaydi: faqat menyuni ko'radi va yangi buyurtma beradi. Ulash - shu yerda, kiosk ekranidagi kod bilan.</li>
          <li>🧾 Buyurtma "Olib ketish #N" bo'lib kassaga tushadi (🖥️ belgisi bilan), narx serverda hisoblanadi.</li>
          <li>⏱ Mijoz ketib qolsa: {form.idleSec} soniyadan keyin "Hali shu yerdamisiz?", yana {form.warnSec} soniyada ekran tozalanadi.</li>
        </ul>
      </div>

      <div className={`px-4 py-3 rounded-2xl border text-xs font-black flex flex-wrap items-center justify-between gap-2 ${check.cls}`}>
        <span>{check.text}</span>
        <button type="button" onClick={load} className="underline">Qayta tekshirish</button>
      </div>

      {/* Havola */}
      <div className="p-4 rounded-2xl bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 space-y-3">
        <p className="text-xs font-black text-gray-500 dark:text-gray-400">Kiosk qurilmasida (Chrome, kiosk rejimi) shu manzilni oching</p>
        <p className="font-mono text-sm font-bold text-gray-900 dark:text-white break-all" data-testid="kiosk-link">{link}</p>
        {localOnly && (
          <p className="text-xs font-bold text-amber-700 dark:text-amber-300">
            ⚠️ Bu manzil faqat kafe ichidagi tarmoqda ochiladi. Stollar bo'limida sayt manzilini (Vercel) yozing: raqamli chek QR kodi ham shu manzildan.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={handleCopy} className="px-4 py-2.5 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm font-black text-gray-700 dark:text-gray-200">
            📋 Nusxalash
          </button>
          <a href={link} target="_blank" rel="noopener noreferrer" className="px-4 py-2.5 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm font-black text-gray-700 dark:text-gray-200">
            🔗 Ochib ko'rish
          </a>
        </div>
      </div>

      {/* Kiosk ulash */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-black text-gray-900 dark:text-white">
            Ulangan kiosklar {pending > 0 && <span className="ml-1 text-xs text-amber-600 dark:text-amber-400">• {pending} ta kiosk ulanishni kutmoqda</span>}
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={load} disabled={busy} className="px-3 py-2 rounded-xl bg-gray-100 dark:bg-gray-700 text-xs font-black text-gray-700 dark:text-gray-200 disabled:opacity-60">
              {busy ? '...' : '🔄'}
            </button>
            <button
              type="button"
              onClick={() => setPair(p => ({ ...p, open: !p.open }))}
              data-testid="kiosk-pair-open"
              className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-black"
            >
              ➕ Kiosk ulash
            </button>
          </div>
        </div>

        {pair.open && (
          <form onSubmit={handlePair} className="p-4 rounded-2xl border-2 border-brand-200 dark:border-brand-800 bg-brand-50/50 dark:bg-brand-900/10 space-y-3">
            <p className="text-xs font-bold text-gray-600 dark:text-gray-300">
              Kiosk qurilmasida havolani oching: ekranda 6 raqamli ulash kodi chiqadi (15 daqiqa amal qiladi). Kodni shu yerga yozing.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={labelCls} htmlFor="kiosk-code">Ulash kodi</label>
                <input
                  id="kiosk-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={7}
                  value={pair.code}
                  onChange={e => setPair(p => ({ ...p, code: e.target.value.replace(/[^\d ]/g, '') }))}
                  placeholder="123 456"
                  className={`${inputCls} tracking-[0.3em] text-center text-lg`}
                />
              </div>
              <div>
                <label className={labelCls} htmlFor="kiosk-name">Nomi</label>
                <input id="kiosk-name" type="text" maxLength={60} value={pair.name} onChange={e => setPair(p => ({ ...p, name: e.target.value }))} placeholder="Masalan: Kirish yonidagi kiosk" className={inputCls} />
              </div>
              <div>
                <label className={labelCls} htmlFor="kiosk-layout">Ekran uslubi</label>
                <select id="kiosk-layout" value={pair.layout} onChange={e => setPair(p => ({ ...p, layout: e.target.value }))} className={inputCls}>
                  {KIOSK_LAYOUTS.map(l => <option key={l} value={l}>{KIOSK_LAYOUT_LABEL[l]}</option>)}
                </select>
              </div>
            </div>
            <button type="submit" disabled={busy} data-testid="kiosk-pair-submit" className="w-full sm:w-auto px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-black disabled:opacity-60">
              ✅ Ulash
            </button>
          </form>
        )}

        {listError && <p className="text-xs font-bold text-amber-700 dark:text-amber-300">{listError}</p>}

        {Array.isArray(kiosks) && (
          <div className="space-y-2" data-testid="kiosk-list">
            {kiosks.length === 0 && <p className="text-xs font-bold text-gray-400">Hali kiosk ulanmagan</p>}
            {kiosks.map(k => {
              const revoked = k.status === 'revoked';
              const online = !revoked && (k.online || isKioskOnline(k.last_seen_at));
              const isEditing = editing?.id === k.id;
              return (
                <div key={k.id} className={`p-3 rounded-2xl border ${revoked ? 'border-red-200 dark:border-red-900/60' : 'border-gray-100 dark:border-gray-700'} bg-gray-50 dark:bg-gray-900/60 space-y-2`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-black text-sm text-gray-900 dark:text-white">🖥️ {k.name || 'Kiosk'}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                      revoked ? 'bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300'
                        : online ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                        : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300'
                    }`}
                    >
                      {revoked ? '⛔️ Bloklangan' : online ? '🟢 Ishlayapti' : '⚪️ Aloqa yo\'q'}
                    </span>
                  </div>
                  <p className="text-[11px] font-bold text-gray-500 dark:text-gray-400">
                    {describeAgent(k.user_agent) || "Brauzer noma'lum"} · oxirgi faollik: {formatTime(k.last_seen_at)}
                    {k.approved_by ? ` · ulagan: ${k.approved_by}` : ''}
                  </p>
                  {isEditing ? (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={editing.name}
                        maxLength={60}
                        autoFocus
                        onChange={e => setEditing({ id: k.id, name: e.target.value })}
                        className="flex-1 min-w-0 p-2 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm font-bold text-gray-900 dark:text-white"
                      />
                      <button type="button" onClick={() => act(k, 'rename', { name: editing.name.trim() })} className="px-3 rounded-xl bg-brand-600 text-white text-xs font-black">Saqlash</button>
                      <button type="button" onClick={() => setEditing(null)} className="px-3 rounded-xl bg-gray-200 dark:bg-gray-700 text-xs font-black">✕</button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      {!revoked && (
                        <select
                          value={k.layout || 'auto'}
                          disabled={busy}
                          onChange={e => act(k, 'layout', { layout: e.target.value })}
                          aria-label="Ekran uslubi"
                          className="px-2 py-1.5 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs font-black text-gray-700 dark:text-gray-200"
                        >
                          {KIOSK_LAYOUTS.map(l => <option key={l} value={l}>{KIOSK_LAYOUT_LABEL[l]}</option>)}
                        </select>
                      )}
                      <button type="button" disabled={busy} onClick={() => setEditing({ id: k.id, name: k.name || '' })} className={`${smallBtn} bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-100`}>
                        ✏️ Nomi
                      </button>
                      {revoked ? (
                        <>
                          <button type="button" disabled={busy} onClick={() => act(k, 'restore')} className={`${smallBtn} bg-emerald-600 hover:bg-emerald-700 text-white`}>✅ Qayta tasdiqlash</button>
                          <button type="button" disabled={busy} onClick={() => act(k, 'forget')} className={`${smallBtn} bg-gray-100 dark:bg-gray-800 text-gray-500`}>🗑 O'chirish</button>
                        </>
                      ) : (
                        <button type="button" disabled={busy} onClick={() => act(k, 'revoke')} className={`${smallBtn} bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-300`}>⛔️ Bloklash</button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Sozlamalar */}
      <div className="space-y-4 border-t border-gray-100 dark:border-gray-700 pt-4">
        <p className="text-sm font-black text-gray-900 dark:text-white">⚙️ Kiosk sozlamalari (barcha kiosklar uchun)</p>
        <div>
          <p className={labelCls}>"Kassada to'layman" buyurtmasi oshxonaga qachon tushadi</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              ['after_payment', "💳 To'lovdan keyin (tavsiya)", "Kassir to'lovni olgach oshxonaga o'tadi. Hazil buyurtma va to'lanmagan taomdan himoya."],
              ['immediate', '⚡ Darhol', "Buyurtma darhol oshxonaga tushadi, mijoz keyin kassada to'laydi. Tezroq, lekin to'lanmay qolishi mumkin."]
            ].map(([id, title, text]) => (
              <button
                key={id}
                type="button"
                onClick={() => set('kitchen')(id)}
                aria-pressed={form.kitchen === id}
                data-testid={`kiosk-kitchen-${id}`}
                className={`text-left p-4 rounded-2xl border-2 transition ${
                  form.kitchen === id ? 'border-brand-500 bg-brand-50 dark:bg-brand-900/20' : 'border-gray-200 dark:border-gray-700'
                }`}
              >
                <p className="font-black text-sm text-gray-900 dark:text-white">{title}</p>
                <p className="text-xs font-bold text-gray-500 dark:text-gray-400 mt-1">{text}</p>
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={labelCls} htmlFor="kiosk-idle">Harakatsizlik (ogohlantirishgacha)</label>
            <select id="kiosk-idle" value={form.idleSec} onChange={e => set('idleSec')(Number(e.target.value))} className={inputCls}>
              {IDLE_OPTIONS.map(n => <option key={n} value={n}>{n} soniya</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls} htmlFor="kiosk-warn">"Hali shu yerdamisiz?" oynasi</label>
            <select id="kiosk-warn" value={form.warnSec} onChange={e => set('warnSec')(Number(e.target.value))} className={inputCls}>
              {WARN_OPTIONS.map(n => <option key={n} value={n}>{n} soniya, keyin ekran tozalanadi</option>)}
            </select>
          </div>
        </div>
        <div>
          <p className={labelCls}>Tillar (kutish ekranida)</p>
          <div className="flex flex-wrap gap-2">
            {KIOSK_LANGS.map(l => (
              <button
                key={l}
                type="button"
                onClick={() => toggleLang(l)}
                aria-pressed={form.langs.includes(l)}
                className={`px-4 py-2 rounded-xl border-2 text-sm font-black ${
                  form.langs.includes(l) ? 'border-brand-500 bg-brand-50 dark:bg-brand-900/20 text-brand-700 dark:text-brand-300' : 'border-gray-200 dark:border-gray-700 text-gray-500'
                }`}
              >
                {form.langs.includes(l) ? '✓ ' : ''}{KIOSK_LANG_LABEL[l]}
              </button>
            ))}
          </div>
          <p className="text-[11px] font-bold text-gray-500 mt-1">Taom nomlari menyudagidek qoladi, tugma va yozuvlar tanlangan tilda.</p>
        </div>
        <div className="flex items-center gap-3 p-4 rounded-2xl border border-gray-200 dark:border-gray-700">
          <div className="flex-1">
            <p className="font-black text-sm text-gray-900 dark:text-white">🍽️ "Shu yerda yoki olib ketasizmi?" deb so'rash</p>
            <p className="text-xs font-bold text-gray-500">O'chirilsa hamma buyurtma "Shu yerda" bo'ladi</p>
          </div>
          <ToggleSwitch checked={form.askPlace} onChange={set('askPlace')} label="Joyni so'rash" />
        </div>
        <div>
          <label className={labelCls} htmlFor="kiosk-welcome">Kutish ekranidagi matn (ixtiyoriy)</label>
          <input id="kiosk-welcome" type="text" maxLength={80} value={form.welcome} onChange={e => set('welcome')(e.target.value)} placeholder="Masalan: Bugun barcha ichimliklarga -10%" className={inputCls} />
        </div>
        <button type="button" onClick={handleSave} data-testid="kiosk-settings-save" className="w-full sm:w-auto px-8 py-3.5 rounded-2xl bg-brand-600 hover:bg-brand-700 text-white font-black text-sm shadow-lg transition active:scale-95">
          💾 Saqlash
        </button>
      </div>
    </div>
  );
}
