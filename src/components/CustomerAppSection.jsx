import React, { useCallback, useEffect, useRef, useState } from 'react';
import useSticky from '../hooks/useSticky';
import { callRpc } from '../sync/engine';
import QrCodeSvg from '../qr/QrCodeSvg';
import { QR_BASE_URL_KEY, isLocalOnlyUrl, resolveQrBaseUrl } from '../qr/tableQrUrl';
import { DEFAULT_GEOFENCE, QR_GEOFENCE_KEY, normalizeGeofence, parseLatLng } from '../qr/tableKey';
import {
  APP_SETTINGS_KEY, CAFE_INFO_KEY, DEFAULT_APP_SETTINGS, customerAppUrl, normalizeAppSettings, normalizeCafeInfo
} from '../app/appSettings';
import ToggleSwitch from './ToggleSwitch';
import { notify } from '../utils/notify';

// Admin -> Tizim Sozlamalari: "📲 Mijoz ilovasi" (6-bosqich, 3-qadam, 2-qism). Ilova: <sayt>/?app=1 (src/app/).
// Buyurtma va bron yoqilmaguncha ilova faqat menyu va manzilni ko'rsatadi. Ikkalasi ham faqat Telegram orqali
// tasdiqlangan raqam bilan (supabase/phone.sql) va xodim tasdig'i bilan. Server: supabase/app.sql.

const RADIUS_OPTIONS = [0, 3, 5, 10, 20, 50];
const PREP_OPTIONS = [10, 15, 20, 30, 45, 60];
const DAYS_OPTIONS = [3, 7, 14, 30];

const SERVER_TEXT = {
  checking: { cls: 'bg-gray-50 dark:bg-gray-900/60 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300', text: '⏳ Server tekshirilmoqda...' },
  ok: { cls: 'bg-emerald-50 dark:bg-emerald-900/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200', text: '✅ Server tayyor: supabase/app.sql ishga tushirilgan' },
  missing: { cls: 'bg-red-50 dark:bg-red-900/30 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300', text: "⛔ supabase/app.sql ishga tushirilmagan: ilova ochilmaydi (Supabase → SQL Editor → faylni joylab Run)" },
  nosync: { cls: 'bg-red-50 dark:bg-red-900/30 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300', text: '⛔ Bulut (Supabase) ulanmagan: mijoz ilovasi ishlamaydi' }
};

const inputCls = 'w-full px-4 py-3 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-sm font-bold text-gray-900 dark:text-white outline-hidden focus:border-brand-500';
const labelCls = 'block text-xs font-black text-gray-500 dark:text-gray-400 mb-1.5';

export default function CustomerAppSection({ addAuditLog }) {
  const [savedSettings, setSavedSettings] = useSticky(APP_SETTINGS_KEY, DEFAULT_APP_SETTINGS);
  const [savedInfo, setSavedInfo] = useSticky(CAFE_INFO_KEY, {});
  const [baseUrl] = useSticky(QR_BASE_URL_KEY, '');
  const [savedGeo] = useSticky(QR_GEOFENCE_KEY, DEFAULT_GEOFENCE);
  const settings = normalizeAppSettings(savedSettings);
  const info = normalizeCafeInfo(savedInfo);

  const formFrom = (st, inf) => ({ ...st, ...inf, point: inf.lat !== null ? `${inf.lat}, ${inf.lng}` : '' });
  const [form, setForm] = useState(() => formFrom(settings, info));
  // Sozlama bulutdan keyinroq kelsa (yoki boshqa qurilmada o'zgarsa) - forma yangilanadi, agar admin hali yozmagan bo'lsa
  const dirtyRef = useRef(false);
  const savedKey = JSON.stringify([settings, info]);
  useEffect(() => {
    if (!dirtyRef.current) setForm(formFrom(normalizeAppSettings(savedSettings), normalizeCafeInfo(savedInfo)));
  }, [savedKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [server, setServer] = useState({ state: 'checking', text: '' });
  const [locating, setLocating] = useState(false);
  const [showQr, setShowQr] = useState(false);

  const link = customerAppUrl(resolveQrBaseUrl(baseUrl));
  const localOnly = isLocalOnlyUrl(baseUrl);

  const checkServer = useCallback(async () => {
    setServer({ state: 'checking', text: '' });
    try {
      const res = await callRpc('app_home', {});
      setServer({ state: res?.ok ? 'ok' : 'missing', text: '' });
    } catch (e) {
      const msg = String(e?.message || e || '');
      if (/could not find the function|schema cache|PGRST202|topilmadi/i.test(msg)) setServer({ state: 'missing', text: '' });
      else if (/ulanmagan/i.test(msg)) setServer({ state: 'nosync', text: '' });
      else setServer({ state: 'error', text: msg });
    }
  }, []);

  useEffect(() => {
    checkServer();
  }, [checkServer]);

  const set = (key) => (value) => {
    dirtyRef.current = true;
    setForm(f => ({ ...f, [key]: value }));
  };
  const point = parseLatLng(form.point);
  const geo = normalizeGeofence(savedGeo);

  const handleLocate = () => {
    if (!navigator.geolocation) {
      notify("Bu qurilma joylashuvni aniqlay olmaydi. Koordinatani Google Maps'dan nusxalab yozing.", 'error');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLocating(false);
        set('point')(`${p.coords.latitude.toFixed(6)}, ${p.coords.longitude.toFixed(6)}`);
      },
      () => {
        setLocating(false);
        notify("Joylashuvni aniqlab bo'lmadi. Koordinatani Google Maps'dan nusxalab yozing.", 'error');
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
  };

  const handleSave = () => {
    if (form.point.trim() && !point) {
      notify("Joylashuv noto'g'ri. Masalan: 41.311081, 69.240562", 'error');
      return;
    }
    if (Boolean(form.hoursFrom) !== Boolean(form.hoursTo)) {
      notify('Ish vaqtining boshi va oxirini ikkalasini ham kiriting (yoki ikkalasini ham bo\'sh qoldiring)', 'error');
      return;
    }
    if (Number(form.radiusKm) > 0 && !point) {
      notify('Masofa cheklovi uchun kafe joylashuvini kiriting', 'error');
      return;
    }
    const nextSettings = normalizeAppSettings({
      orders: Boolean(form.orders),
      bookings: Boolean(form.bookings),
      radiusKm: Number(form.radiusKm) || 0,
      bookingDays: Number(form.bookingDays) || 14,
      maxGuests: Number(form.maxGuests) || 20,
      prepMinutes: Number(form.prepMinutes) || 20
    });
    const nextInfo = normalizeCafeInfo({
      address: form.address,
      landmark: form.landmark,
      phone: form.phone,
      about: form.about,
      hoursFrom: form.hoursFrom || null,
      hoursTo: form.hoursTo || null,
      lat: point ? point.lat : null,
      lng: point ? point.lng : null
    });
    dirtyRef.current = false;
    setSavedSettings(nextSettings);
    setSavedInfo(nextInfo);
    if (typeof addAuditLog === 'function') {
      addAuditLog('Mijoz ilovasi sozlandi',
        `Buyurtma: ${nextSettings.orders ? 'yoqiq' : "o'chiq"}, bron: ${nextSettings.bookings ? 'yoqiq' : "o'chiq"}` +
        `${nextSettings.radiusKm > 0 ? `, ${nextSettings.radiusKm} km ichida` : ''}${nextInfo.hoursFrom ? `, ish vaqti ${nextInfo.hoursFrom}-${nextInfo.hoursTo}` : ''}`);
    }
    notify('✅ Mijoz ilovasi sozlamalari saqlandi', 'success');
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
    <div className="bg-white dark:bg-gray-800 rounded-3xl p-6 md:p-8 shadow-xs border border-gray-100 dark:border-gray-700 space-y-5" data-testid="customer-app-section">
      <div>
        <h3 className="text-lg font-black text-gray-900 dark:text-white">📲 Mijoz ilovasi (menyu, olib ketish, stol bron)</h3>
        <ul className="mt-2 space-y-1 text-xs font-bold text-gray-500 dark:text-gray-400">
          <li>📖 Mijoz telefonida: bosh sahifa, menyu, savat, buyurtma holati, profil va bonus, tarix, stol bron, manzil.</li>
          <li>🔐 Buyurtma va bron faqat Telegram orqali tasdiqlangan raqam bilan ("📱 Mijoz telefonini tasdiqlash" - bot ulangan bo'lishi kerak).</li>
          <li>✅ Har bir buyurtmani va bronni xodim tasdiqlaydi (QR-so'rovlar va bronlar ro'yxati - ofitsiant, kassa ekranida).</li>
          <li>💰 Kassada to'lovda bonus avtomatik shu mijozga yoziladi (to'liq raqamni faqat kassir ko'radi).</li>
        </ul>
      </div>

      <div className={`px-4 py-3 rounded-2xl border text-xs font-black flex flex-wrap items-center justify-between gap-2 ${check.cls}`}>
        <span>{check.text}</span>
        <button type="button" onClick={checkServer} className="underline">Qayta tekshirish</button>
      </div>

      {/* Havola va QR */}
      <div className="p-4 rounded-2xl bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 space-y-3">
        <p className="text-xs font-black text-gray-500 dark:text-gray-400">Ilova havolasi (Instagram, Telegram kanal, stol stikeri, vitrina uchun)</p>
        <p className="font-mono text-sm font-bold text-gray-900 dark:text-white break-all" data-testid="customer-app-link">{link}</p>
        {localOnly && (
          <p className="text-xs font-bold text-amber-700 dark:text-amber-300">
            ⚠️ Bu manzil faqat kafe ichidagi tarmoqda ochiladi. Stollar bo'limida sayt manzilini (Vercel) yozing.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={handleCopy} className="px-4 py-2.5 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm font-black text-gray-700 dark:text-gray-200">
            📋 Nusxalash
          </button>
          <a href={link} target="_blank" rel="noopener noreferrer" className="px-4 py-2.5 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm font-black text-gray-700 dark:text-gray-200">
            🔗 Ochib ko'rish
          </a>
          <button type="button" onClick={() => setShowQr(s => !s)} className="px-4 py-2.5 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm font-black text-gray-700 dark:text-gray-200">
            {showQr ? 'QR ni yopish' : '🔳 QR kod'}
          </button>
        </div>
        {showQr && (
          <div className="flex flex-col items-center gap-2 py-2">
            <QrCodeSvg value={link} ecc="Q" className="w-48 h-48 rounded-xl" title="Mijoz ilovasi QR kodi" />
            <p className="text-[11px] font-bold text-gray-500">Telefon kamerasi bilan skaner qilinsa ilova ochiladi (stol QR kodidan farqli: stolga bog'lanmagan)</p>
          </div>
        )}
      </div>

      {/* Yoqish / o'chirish */}
      <div className="divide-y divide-gray-100 dark:divide-gray-700 rounded-2xl border border-gray-200 dark:border-gray-700">
        <div className="flex items-center gap-3 p-4">
          <div className="flex-1">
            <p className="font-black text-sm text-gray-900 dark:text-white">🛍️ Ilova orqali olib ketish buyurtmasi</p>
            <p className="text-xs font-bold text-gray-500">Mijoz oldindan buyurtma beradi, kafega kelib oladi va kassada to'laydi</p>
          </div>
          <ToggleSwitch checked={form.orders} onChange={set('orders')} label="Olib ketish buyurtmasi" />
        </div>
        <div className="flex items-center gap-3 p-4">
          <div className="flex-1">
            <p className="font-black text-sm text-gray-900 dark:text-white">📅 Ilova orqali stol bron qilish</p>
            <p className="text-xs font-bold text-gray-500">Sana, vaqt va mehmonlar soni; xodim tasdiqlaydi va stol tanlaydi</p>
          </div>
          <ToggleSwitch checked={form.bookings} onChange={set('bookings')} label="Stol bron qilish" />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div>
          <label className={labelCls} htmlFor="app-prep">Tayyorlash vaqti</label>
          <select id="app-prep" value={form.prepMinutes} onChange={e => set('prepMinutes')(Number(e.target.value))} className={inputCls}>
            {PREP_OPTIONS.map(n => <option key={n} value={n}>~{n} daqiqa</option>)}
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor="app-radius">Buyurtma masofasi</label>
          <select id="app-radius" value={form.radiusKm} onChange={e => set('radiusKm')(Number(e.target.value))} className={inputCls}>
            {RADIUS_OPTIONS.map(n => <option key={n} value={n}>{n === 0 ? 'Cheklanmagan' : `Kafedan ${n} km ichida`}</option>)}
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor="app-days">Bron necha kun oldin</label>
          <select id="app-days" value={form.bookingDays} onChange={e => set('bookingDays')(Number(e.target.value))} className={inputCls}>
            {DAYS_OPTIONS.map(n => <option key={n} value={n}>{n} kungacha</option>)}
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor="app-guests">Bronda eng ko'p mehmon</label>
          <input id="app-guests" type="number" min={1} max={100} value={form.maxGuests} onChange={e => set('maxGuests')(e.target.value)} className={inputCls} />
        </div>
      </div>

      {/* Kafe ma'lumoti */}
      <div className="space-y-4">
        <p className="text-sm font-black text-gray-900 dark:text-white">📍 Kafe ma'lumoti (ilovadagi "Joylashuv" sahifasi)</p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className={labelCls} htmlFor="app-address">Manzil</label>
            <input id="app-address" type="text" maxLength={200} value={form.address} onChange={e => set('address')(e.target.value)} placeholder="Toshkent, Chilonzor 9-kvartal, 12-uy" className={inputCls} />
          </div>
          <div>
            <label className={labelCls} htmlFor="app-landmark">Mo'ljal</label>
            <input id="app-landmark" type="text" maxLength={200} value={form.landmark} onChange={e => set('landmark')(e.target.value)} placeholder="Metro yonida, 2-qavat" className={inputCls} />
          </div>
          <div>
            <label className={labelCls} htmlFor="app-phone">Kafe telefoni</label>
            <input id="app-phone" type="tel" maxLength={30} value={form.phone} onChange={e => set('phone')(e.target.value)} placeholder="+998 71 200 00 00" className={inputCls} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls} htmlFor="app-from">Ochiladi</label>
              <input id="app-from" type="time" value={form.hoursFrom || ''} onChange={e => set('hoursFrom')(e.target.value || null)} className={inputCls} />
            </div>
            <div>
              <label className={labelCls} htmlFor="app-to">Yopiladi</label>
              <input id="app-to" type="time" value={form.hoursTo || ''} onChange={e => set('hoursTo')(e.target.value || null)} className={inputCls} />
            </div>
          </div>
        </div>
        <div>
          <label className={labelCls} htmlFor="app-about">Qisqacha (ixtiyoriy)</label>
          <textarea id="app-about" maxLength={300} rows={2} value={form.about} onChange={e => set('about')(e.target.value)} placeholder="Milliy taomlar, oilaviy muhit, Wi-Fi bor" className={`${inputCls} resize-none`} />
        </div>
        <div>
          <label className={labelCls} htmlFor="app-point">Xaritadagi joylashuv (kenglik, uzunlik)</label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input id="app-point" type="text" value={form.point} onChange={e => set('point')(e.target.value)} placeholder="41.311081, 69.240562" className={inputCls} />
            <button type="button" onClick={handleLocate} disabled={locating} className="shrink-0 px-4 py-3 rounded-xl bg-sky-50 dark:bg-sky-900/30 border border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 text-sm font-black disabled:opacity-50">
              {locating ? '...' : '📍 Hozirgi joylashuv'}
            </button>
            {geo.lat !== null && (
              <button type="button" onClick={() => set('point')(`${geo.lat}, ${geo.lng}`)} className="shrink-0 px-4 py-3 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 text-sm font-black">
                QR himoyasidagidan
              </button>
            )}
          </div>
          <p className="text-[11px] font-bold text-gray-500 mt-1">Kafe ichida turib "📍 Hozirgi joylashuv" ni bosing yoki Google Maps'dan nusxalang. Mijozga "Yo'l ko'rsatish" tugmasi chiqadi.</p>
        </div>
      </div>

      <button type="button" onClick={handleSave} data-testid="customer-app-save" className="w-full sm:w-auto px-8 py-3.5 rounded-2xl bg-brand-600 hover:bg-brand-700 text-white font-black text-sm shadow-lg transition active:scale-95">
        💾 Saqlash
      </button>
    </div>
  );
}
