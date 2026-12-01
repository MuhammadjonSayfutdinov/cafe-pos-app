import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { reconcileCart } from '../app/appLogic';
import { markUnsavedWork } from '../pwa/update';
import { resolveQrBaseUrl } from '../qr/tableQrUrl';
import { createKioskApi } from './kioskApi';
import {
  KIOSK_MENU_CACHE_KEY, KIOSK_TOKEN_KEY, idleState, isKioskToken, kioskOrderPayload, kioskReceiptUrl, newKioskToken,
  normalizeKioskSettings, pickLayout, receiptScreenSeconds, formatPairCode
} from './kioskLogic';
import { KIOSK_LANG_LABEL, kt } from './kioskText';
import { BigButton, KioskModal, SIZE, sizeOfLayout } from './KioskUi';
import KioskMenu from './KioskMenu';
import { KioskCheckout, KioskReceipt } from './KioskCheckout';

// Kiosk (6-bosqich, 4-qadam): <sayt>/?kiosk=1 - kafe ichidagi sensorli ekran (sichqoncha bilan ham ishlaydi).
// Qurilma: ochilganda 64 belgili maxfiy kalit yaratadi (faqat shu kioskda) va serverdan 6 raqamli ulash kodini oladi.
// Ega yoki "Tizim sozlamalari" huquqli admin: Tizim sozlamalari -> "🖥️ Kiosklar" -> "Kiosk ulash" ga kodni kiritadi
// (supabase/security.sql, 9-bo'lim). Kiosk kafe hisobiga ulanmaydi: faqat menyu va yangi buyurtma (supabase/kiosk.sql).
// Oqim: kutish ekrani (til) -> joy (shu yerda / olib ketish) -> menyu va savat -> to'lov -> chek (raqam, QR).
// Harakatsizlik: idleSec (60) soniya - "Hali shu yerdamisiz?", yana warnSec (15) - ekran tozalanadi.

const HELLO_PENDING_MS = 5000;
const HELLO_ACTIVE_MS = 30000;
const MENU_REFRESH_MS = 2 * 60000;
const TICK_MS = 500;

const readJson = (key, fallback) => {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null');
    return v ?? fallback;
  } catch {
    return fallback;
  }
};
const writeJson = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // xotira to'lgan: menyu keshsiz ishlaydi
  }
};

function readToken() {
  try {
    const t = localStorage.getItem(KIOSK_TOKEN_KEY);
    if (isKioskToken(t)) return t;
    const fresh = newKioskToken();
    localStorage.setItem(KIOSK_TOKEN_KEY, fresh);
    return fresh;
  } catch {
    return null; // localStorage yopiq (maxfiy oyna): kiosk ulanib bo'lmaydi
  }
}

function useWindowSize() {
  const get = () => ({ w: window.innerWidth, h: window.innerHeight });
  const [size, setSize] = useState(get);
  useEffect(() => {
    const on = () => setSize(get());
    window.addEventListener('resize', on);
    window.addEventListener('orientationchange', on);
    return () => {
      window.removeEventListener('resize', on);
      window.removeEventListener('orientationchange', on);
    };
  }, []);
  return size;
}

// Ekran yoqiq tursin (brauzer qo'llasa)
function useWakeLock(active) {
  useEffect(() => {
    if (!active || typeof navigator === 'undefined' || !navigator.wakeLock) return undefined;
    let lock = null;
    let stopped = false;
    const request = async () => {
      try {
        lock = await navigator.wakeLock.request('screen');
      } catch {
        lock = null;
      }
    };
    const onVisible = () => {
      if (!stopped && document.visibilityState === 'visible') request();
    };
    request();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisible);
      lock?.release?.().catch(() => {});
    };
  }, [active]);
}

const enterFullscreen = () => {
  try {
    const el = document.documentElement;
    if (!document.fullscreenElement && el.requestFullscreen) el.requestFullscreen().catch(() => {});
  } catch {
    // to'liq ekran qo'llanmaydi (iPad Safari) - kiosk rejimidagi brauzer yetarli
  }
};

export default function KioskApp() {
  const [token] = useState(readToken);
  const [api, setApi] = useState(undefined);
  const [device, setDevice] = useState(() => (readJson(KIOSK_MENU_CACHE_KEY, null) ? { status: 'kiosk', cached: true } : { status: 'loading' }));
  const [data, setData] = useState(() => readJson(KIOSK_MENU_CACHE_KEY, null));
  const [screen, setScreen] = useState('attract'); // attract | place | menu | checkout | receipt
  const [lang, setLang] = useState('uz');
  const [place, setPlace] = useState('here');
  const [cart, setCart] = useState([]);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [orderError, setOrderError] = useState('');
  const [toast, setToast] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [now, setNow] = useState(Date.now());
  const lastActivity = useRef(Date.now());
  const receiptAt = useRef(0);
  const toastTimer = useRef(null);

  const settings = useMemo(() => normalizeKioskSettings(data?.settings), [data?.settings]);
  const win = useWindowSize();
  const layout = pickLayout(win.w, win.h, device.layout || data?.kiosk?.layout);
  const size = sizeOfLayout(layout);

  const notify = useCallback((msg) => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 3500);
  }, []);

  useEffect(() => {
    let alive = true;
    createKioskApi().then(a => alive && setApi(a)).catch(() => alive && setApi(null));
    return () => {
      alive = false;
    };
  }, []);

  // ---------- Qurilma holati (ulash kodi, tasdiq, bloklash) ----------
  const hello = useCallback(async () => {
    if (!api || !token) return null;
    try {
      const res = await api.hello(token, navigator.userAgent);
      setDevice(prev => ({ ...res, offline: false, error: '', cached: false, layout: res?.layout || prev.layout }));
      return res;
    } catch (e) {
      setDevice(prev => (prev.status === 'kiosk' || prev.status === 'pending'
        ? { ...prev, offline: Boolean(e.network) }
        : { status: e.hint === 'old' ? 'missing' : 'error', error: e.message, offline: Boolean(e.network) }));
      return null;
    }
  }, [api, token]);

  const loadMenu = useCallback(async () => {
    if (!api || !token) return;
    try {
      const res = await api.menu(token);
      if (res?.ok) {
        setData(res);
        writeJson(KIOSK_MENU_CACHE_KEY, res);
      } else if (res?.reason === 'device') {
        hello();
      }
    } catch {
      // internet yo'q: keshdagi menyu bilan ishlaydi, buyurtmada xabar chiqadi
    }
  }, [api, token, hello]);

  useEffect(() => {
    if (!api) return undefined;
    let timer = null;
    let stopped = false;
    const loop = async () => {
      const res = await hello();
      if (stopped) return;
      timer = setTimeout(loop, res?.status === 'kiosk' ? HELLO_ACTIVE_MS : HELLO_PENDING_MS);
    };
    loop();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [api, hello]);

  // Tasdiqlangach menyu yuklanadi; bloklansa - kesh o'chadi
  useEffect(() => {
    if (device.status === 'kiosk' && !device.cached) loadMenu();
    if (device.status === 'revoked' || device.status === 'pending') {
      try {
        localStorage.removeItem(KIOSK_MENU_CACHE_KEY);
      } catch {
        // yopiq
      }
      setData(null);
    }
  }, [device.status, device.cached, loadMenu]);

  // Menyu faqat kutish ekranida yangilanadi (mijoz tanlayotganda taomlar o'zgarib ketmasin)
  useEffect(() => {
    if (device.status !== 'kiosk' || screen !== 'attract') return undefined;
    const t = setInterval(loadMenu, MENU_REFRESH_MS);
    return () => clearInterval(t);
  }, [device.status, screen, loadMenu]);

  // ---------- Harakatsizlik ----------
  useEffect(() => {
    const on = () => {
      lastActivity.current = Date.now();
    };
    const evs = ['pointerdown', 'keydown', 'touchstart', 'wheel', 'scroll'];
    evs.forEach(ev => window.addEventListener(ev, on, { passive: true, capture: true }));
    return () => evs.forEach(ev => window.removeEventListener(ev, on, { capture: true }));
  }, []);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(t);
  }, []);

  const resetSession = useCallback(() => {
    setScreen('attract');
    setCart([]);
    setResult(null);
    setOrderError('');
    setConfirmCancel(false);
    setPlace('here');
    setLang(settings.langs[0] || 'uz');
    lastActivity.current = Date.now();
    window.scrollTo(0, 0);
  }, [settings.langs]);

  const ordering = screen === 'place' || screen === 'menu' || screen === 'checkout';
  const idle = ordering ? idleState(lastActivity.current, now, settings.idleSec, settings.warnSec) : null;
  const receiptLeft = screen === 'receipt'
    ? Math.max(0, receiptScreenSeconds(settings.idleSec) - Math.floor((now - Math.max(receiptAt.current, lastActivity.current)) / 1000))
    : 0;

  useEffect(() => {
    if ((idle && idle.phase === 'reset' && !busy) || (screen === 'receipt' && receiptLeft <= 0)) resetSession();
  }, [idle?.phase, busy, screen, receiptLeft, resetSession]); // eslint-disable-line react-hooks/exhaustive-deps

  // To'lov ekranida savat bo'shatilsa - menyuga qaytadi
  useEffect(() => {
    if (screen === 'checkout' && cart.length === 0 && !busy) setScreen('menu');
  }, [screen, cart.length, busy]);

  // Yangi versiya: faqat kutish ekranida qayta yuklanadi (mijoz buyurtmasi o'chib ketmasin)
  useEffect(() => {
    markUnsavedWork('kiosk', screen !== 'attract');
  }, [screen]);

  useWakeLock(device.status === 'kiosk');

  // ---------- Amallar ----------
  const start = (l) => {
    enterFullscreen();
    setLang(l);
    setCart([]);
    setResult(null);
    lastActivity.current = Date.now();
    setScreen(settings.askPlace ? 'place' : 'menu');
  };

  const goCheckout = () => {
    if (cart.length === 0) return;
    setOrderError('');
    setScreen('checkout');
  };

  const handleConfirm = async () => {
    if (busy || cart.length === 0 || !api) return;
    setBusy(true);
    setOrderError('');
    const { items, ctx } = kioskOrderPayload(cart, place, lang);
    try {
      const res = await api.submitOrder(token, items, ctx);
      if (!res?.ok) throw new Error(kt(lang, 'errorOrder'));
      receiptAt.current = Date.now();
      lastActivity.current = Date.now();
      setResult(res);
      setCart([]);
      setScreen('receipt');
    } catch (e) {
      if (e.network) {
        setOrderError(kt(lang, 'errorNetwork'));
      } else if (e.hint === 'device') {
        hello();
        setOrderError(kt(lang, 'outOfOrder'));
      } else if (e.hint === 'rate') {
        setOrderError(kt(lang, 'errorBusy'));
      } else if (/topilmadi|tugagan|o'zgargan|yangilang/i.test(String(e.message))) {
        // Menyu o'zgargan: savat yangi menyuga moslanadi, mijoz tekshirib qayta bosadi
        try {
          const fresh = await api.menu(token);
          if (fresh?.ok) {
            setData(fresh);
            writeJson(KIOSK_MENU_CACHE_KEY, fresh);
            const r = reconcileCart(cart, fresh.menu);
            setCart(r.cart);
            setOrderError(r.removed.length > 0 ? kt(lang, 'removed', { list: r.removed.join(', ') }) : kt(lang, 'priceChanged'));
          } else {
            setOrderError(kt(lang, 'errorOrder'));
          }
        } catch {
          setOrderError(kt(lang, 'errorNetwork'));
        }
      } else {
        setOrderError(`${kt(lang, 'errorOrder')}: ${e.message}`);
      }
    } finally {
      setBusy(false);
    }
  };

  const receiptUrl = result?.id && result?.receiptKey
    ? kioskReceiptUrl(resolveQrBaseUrl(''), result.id, result.receiptKey, lang)
    : '';

  // ---------- Ko'rinish ----------
  let body;
  if (!token) {
    body = <StatusScreen icon="⚠️" title="Brauzer xotirasi yopiq" text="Kiosk oddiy (maxfiy bo'lmagan) oynada ochilishi kerak: Chrome'ni kiosk rejimida ishga tushiring." />;
  } else if (api === null) {
    body = <StatusScreen icon="☁️" title="Bulut sozlanmagan" text="Kiosk Supabase bilan ishlaydi: saytda VITE_SUPABASE_URL va VITE_SUPABASE_ANON_KEY bo'lishi kerak." />;
  } else if (device.status === 'loading' || api === undefined) {
    body = <StatusScreen spinner title="Yuklanmoqda..." />;
  } else if (device.status === 'missing') {
    body = <StatusScreen icon="🛠️" title="Kiosk serverda sozlanmagan" text="Supabase → SQL Editor: supabase/security.sql, keyin supabase/kiosk.sql ni ishga tushiring (SUPABASE.md, 9-bo'lim)." onRetry={hello} />;
  } else if (device.status === 'error') {
    body = <StatusScreen icon="📴" title="Server bilan aloqa yo'q" text={device.offline ? "Internetni tekshiring. Kiosk o'zi qayta urinib turadi." : device.error} onRetry={hello} />;
  } else if (device.status === 'pending') {
    body = <PairScreen device={device} />;
  } else if (device.status === 'revoked') {
    body = <StatusScreen icon="⛔️" title={kt(lang, 'outOfOrder')} text={kt(lang, 'outOfOrderSub')} small="Kiosk bloklangan: admin Tizim sozlamalari → 🖥️ Kiosklar da qayta tasdiqlaydi." />;
  } else if (!data) {
    body = <StatusScreen spinner title="Menyu yuklanmoqda..." />;
  } else if (screen === 'attract') {
    body = <AttractScreen data={data} settings={settings} layout={layout} onStart={start} offline={device.offline} />;
  } else if (screen === 'place') {
    body = <PlaceScreen lang={lang} layout={layout} onPick={(p) => { setPlace(p); setScreen('menu'); }} onBack={resetSession} />;
  } else if (screen === 'menu') {
    body = (
      <KioskMenu
        layout={layout}
        lang={lang}
        langs={settings.langs}
        setLang={setLang}
        data={data}
        cart={cart}
        setCart={setCart}
        place={place}
        onCheckout={goCheckout}
        onCancel={() => (cart.length > 0 ? setConfirmCancel(true) : resetSession())}
        notify={notify}
      />
    );
  } else if (screen === 'checkout') {
    body = (
      <KioskCheckout
        layout={layout}
        lang={lang}
        cart={cart}
        setCart={setCart}
        place={place}
        setPlace={setPlace}
        askPlace={settings.askPlace}
        kitchenMode={settings.kitchen}
        busy={busy}
        error={orderError}
        onBack={() => setScreen('menu')}
        onConfirm={handleConfirm}
      />
    );
  } else {
    body = <KioskReceipt layout={layout} lang={lang} result={result} receiptUrl={receiptUrl} secondsLeft={receiptLeft} onNew={resetSession} />;
  }

  return (
    <div
      className="dark fixed inset-0 bg-zinc-950 text-zinc-300 font-sans antialiased overflow-hidden select-none touch-manipulation"
      data-testid="kiosk-app"
      data-layout={layout}
      onContextMenu={e => e.preventDefault()}
    >
      {body}

      {toast && (
        <div role="status" className={`fixed top-6 left-1/2 -translate-x-1/2 z-[100] w-max max-w-[92vw] bg-zinc-900/95 text-zinc-100 border border-zinc-700/60 px-6 py-4 rounded-2xl shadow-2xl font-semibold animate-fade-in-up ${SIZE[size].text}`}>
          {toast}
        </div>
      )}

      {idle?.phase === 'warn' && (
        <KioskModal onClose={() => { lastActivity.current = Date.now(); }} labelledBy="kiosk-idle-title">
          <div className={`text-center space-y-6 ${SIZE[size].pad}`} data-testid="kiosk-idle">
            <p className={`font-black text-brand-500 tabular-nums ${size === 'lg' ? 'text-9xl' : 'text-7xl'}`}>{idle.secondsLeft}</p>
            <h2 id="kiosk-idle-title" className={`font-extrabold text-zinc-100 ${SIZE[size].title}`}>{kt(lang, 'stillHere')}</h2>
            <p className={`text-zinc-400 ${SIZE[size].text}`}>{kt(lang, 'stillHereSub', { n: idle.secondsLeft })}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <BigButton size={size} tone="gray" onClick={resetSession}>{kt(lang, 'startOver')}</BigButton>
              <BigButton size={size} onClick={() => { lastActivity.current = Date.now(); setNow(Date.now()); }} data-testid="kiosk-idle-continue">
                {kt(lang, 'continue')}
              </BigButton>
            </div>
          </div>
        </KioskModal>
      )}

      {confirmCancel && idle?.phase !== 'warn' && (
        <KioskModal onClose={() => setConfirmCancel(false)} labelledBy="kiosk-cancel-title">
          <div className={`text-center space-y-6 ${SIZE[size].pad}`}>
            <h2 id="kiosk-cancel-title" className={`font-extrabold text-zinc-100 ${SIZE[size].title}`}>{kt(lang, 'cancelConfirm')}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <BigButton size={size} tone="danger" onClick={resetSession} data-testid="kiosk-cancel-yes">{kt(lang, 'yesCancel')}</BigButton>
              <BigButton size={size} onClick={() => setConfirmCancel(false)}>{kt(lang, 'noContinue')}</BigButton>
            </div>
          </div>
        </KioskModal>
      )}
    </div>
  );
}

function StatusScreen({ icon, title, text, small, spinner, onRetry }) {
  return (
    <div className="h-full flex flex-col items-center justify-center gap-4 p-8 text-center" data-testid="kiosk-status">
      {spinner ? (
        <div className="w-16 h-16 rounded-full border-4 border-zinc-800 border-t-brand-500 animate-spin" />
      ) : (
        <div className="text-7xl" aria-hidden="true">{icon}</div>
      )}
      <h1 className="text-2xl sm:text-4xl font-extrabold text-zinc-100">{title}</h1>
      {text && <p className="text-base sm:text-xl text-zinc-400 max-w-2xl">{text}</p>}
      {small && <p className="text-xs sm:text-sm text-zinc-600 max-w-xl">{small}</p>}
      {onRetry && (
        <button type="button" onClick={onRetry} className="mt-2 px-8 py-4 rounded-full bg-zinc-800 text-zinc-100 font-bold text-lg">
          🔄 Qayta urinish
        </button>
      )}
    </div>
  );
}

/** Tasdiqlanmagan kiosk: ulash kodi (xodim uchun, faqat o'zbekcha) */
function PairScreen({ device }) {
  const [left, setLeft] = useState(Number(device.code_s) || 0);
  useEffect(() => setLeft(Number(device.code_s) || 0), [device.code, device.code_s]);
  useEffect(() => {
    const t = setInterval(() => setLeft(s => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, []);
  const mm = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  return (
    <div className="h-full flex flex-col items-center justify-center gap-6 p-6 sm:p-10 text-center" data-testid="kiosk-pair">
      <div className="text-6xl" aria-hidden="true">🖥️</div>
      <h1 className="text-3xl sm:text-5xl font-extrabold text-zinc-100">Kioskni ulash</h1>
      <p className="text-base sm:text-xl text-zinc-400 max-w-2xl">
        Ega yoki admin boshqa qurilmada: <b className="text-zinc-200">Boshqaruv → Tizim sozlamalari → 🖥️ Kiosklar → "➕ Kiosk ulash"</b> ga shu kodni kiritsin.
      </p>
      <div className="rounded-[2rem] bg-zinc-900 border border-zinc-800 px-8 sm:px-14 py-8">
        <p className="text-sm font-semibold uppercase tracking-wider text-zinc-500">Ulash kodi</p>
        <p className="text-6xl sm:text-8xl font-black text-brand-500 tabular-nums tracking-wider mt-2" data-testid="kiosk-pair-code">
          {device.code ? formatPairCode(device.code) : '··· ···'}
        </p>
        {device.code && <p className="text-sm text-zinc-500 mt-3">Kod {mm} dan keyin o'zi yangilanadi</p>}
      </div>
      <p className="text-sm text-zinc-500 max-w-xl">
        Tasdiqlangach kiosk o'zi ochiladi. Kiosk kafe hisobiga ulanmaydi: faqat menyuni ko'radi va yangi buyurtma yuboradi.
      </p>
      {device.offline && <p className="text-sm font-bold text-amber-400">📴 Internet yo'q: qayta urinilmoqda...</p>}
    </div>
  );
}

/** Kutish ekrani: kafe nomi, til tanlash (bosilsa buyurtma boshlanadi) */
function AttractScreen({ data, settings, layout, onStart, offline }) {
  const size = sizeOfLayout(layout);
  const cafeName = data?.cafe_name ? String(data.cafe_name) : 'Kafe';
  const first = settings.langs[0] || 'uz';
  return (
    <div className="h-full relative flex flex-col items-center justify-center gap-10 p-8 text-center overflow-hidden" data-testid="kiosk-attract">
      <div
        className="absolute inset-0 opacity-40 bg-cover bg-center"
        style={{ backgroundImage: "url('/images/cafe-hero.webp')" }}
        aria-hidden="true"
      />
      <div className="absolute inset-0 bg-gradient-to-b from-zinc-950/70 via-zinc-950/80 to-zinc-950" aria-hidden="true" />
      <div className="relative space-y-4">
        <p className={`font-extrabold text-brand-500 tracking-tight ${size === 'lg' ? 'text-4xl' : 'text-2xl sm:text-3xl'}`}>{cafeName}</p>
        <h1 className={`font-black text-white tracking-tight ${size === 'lg' ? 'text-8xl' : 'text-5xl sm:text-7xl'}`}>{kt(first, 'welcome')}</h1>
        {settings.welcome && <p className={`text-zinc-300 ${size === 'lg' ? 'text-3xl' : 'text-lg sm:text-2xl'}`}>{settings.welcome}</p>}
      </div>
      <div className="relative w-full max-w-3xl space-y-4">
        {settings.langs.length > 1 && (
          <p className={`text-zinc-400 font-semibold ${size === 'lg' ? 'text-2xl' : 'text-base sm:text-lg'}`}>
            {settings.langs.map(l => kt(l, 'tapToStart')).join(' · ')}
          </p>
        )}
        <div className={`grid gap-4 ${settings.langs.length === 3 && layout !== 'tablet' ? 'grid-cols-3' : settings.langs.length >= 2 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
          {settings.langs.map(l => (
            <BigButton key={l} size={size} onClick={() => onStart(l)} data-testid={`kiosk-start-${l}`} className={settings.langs.length === 1 ? 'animate-pulse' : ''}>
              {settings.langs.length === 1 ? `👆 ${kt(l, 'checkout')}` : KIOSK_LANG_LABEL[l]}
            </BigButton>
          ))}
        </div>
      </div>
      {offline && <p className="relative text-sm font-bold text-amber-400">📴 Internet yo'q</p>}
    </div>
  );
}

/** Shu yerda yoki olib ketish */
function PlaceScreen({ lang, layout, onPick, onBack }) {
  const size = sizeOfLayout(layout);
  return (
    <div className="h-full flex flex-col items-center justify-center gap-10 p-8 text-center" data-testid="kiosk-place">
      <h1 className={`font-extrabold text-zinc-100 ${size === 'lg' ? 'text-6xl' : 'text-3xl sm:text-5xl'}`}>{kt(lang, 'whereEat')}</h1>
      <div className={`grid gap-6 w-full max-w-4xl ${layout === 'tablet' && window.innerWidth < 640 ? 'grid-cols-1' : 'grid-cols-2'}`}>
        {[['here', '🍽️', 'eatHere', 'eatHereSub'], ['away', '🛍️', 'takeAway', 'takeAwaySub']].map(([id, icon, title, sub]) => (
          <button
            key={id}
            type="button"
            onClick={() => onPick(id)}
            data-testid={`kiosk-place-${id}`}
            className={`rounded-[2rem] bg-zinc-900 border-2 border-zinc-800 hover:border-brand-500 active:scale-[0.98] transition flex flex-col items-center gap-4 ${size === 'lg' ? 'p-14' : 'p-8 sm:p-10'}`}
          >
            <span className={size === 'lg' ? 'text-9xl' : 'text-7xl'} aria-hidden="true">{icon}</span>
            <span className={`font-extrabold text-zinc-100 ${size === 'lg' ? 'text-4xl' : 'text-2xl sm:text-3xl'}`}>{kt(lang, title)}</span>
            <span className={`text-zinc-400 ${size === 'lg' ? 'text-2xl' : 'text-base sm:text-lg'}`}>{kt(lang, sub)}</span>
          </button>
        ))}
      </div>
      <button type="button" onClick={onBack} className={`rounded-full bg-zinc-900 border border-zinc-800 text-zinc-300 font-bold ${size === 'lg' ? 'px-10 py-5 text-2xl' : 'px-6 py-3 text-base'}`}>
        ← {kt(lang, 'back')}
      </button>
    </div>
  );
}
