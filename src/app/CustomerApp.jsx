import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createAppApi } from './appApi';
import usePhoneVerification from '../qr/usePhoneVerification';
import PhoneVerifyModal from '../qr/PhoneVerifyModal';
import { phoneCtx } from '../qr/phoneVerify';
import { APP_CART_KEY, cartCount, cartToRequestItems, liveRequestIds, mergeHistory, parseCart, reconcileCart } from './appLogic';
import { Icon } from './AppUi';
import HomeScreen from './HomeScreen';
import MenuScreen from './MenuScreen';
import DishScreen from './DishScreen';
import CartScreen from './CartScreen';
import OrdersScreen from './OrdersScreen';
import ProfileScreen from './ProfileScreen';
import BookingScreen from './BookingScreen';
import LocationScreen from './LocationScreen';

// Mijoz ilovasi (6-bosqich, 3-qadam, 2-qism): <sayt>/?app=1. Kirishsiz; buyurtma, bron, profil va tarix -
// Telegram orqali tasdiqlangan raqam bilan (src/qr/phoneVerify.ts, QR-menyu bilan umumiy). Server: supabase/app.sql.
// Sahifalar hash orqali (#/menu, #/dish/<id>, #/cart, #/orders, #/profile, #/booking, #/location): telefondagi
// "orqaga" tugmasi ishlaydi. Stoldagi QR-menyu (PublicQrApp) alohida: bu ilova unga tegmaydi.

const POLL_MS = 8000;
const HISTORY_REFRESH_MS = 30000;
const PROFILE_REFRESH_MS = 60000;
const HOME_REFRESH_MS = 5 * 60000;
const POSITION_MAX_AGE_MS = 2 * 60000;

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
    // xotira to'lgan yoki yopiq: savat faqat shu sahifada
  }
};

const ROUTES = ['home', 'menu', 'dish', 'cart', 'orders', 'profile', 'booking', 'location'];

const parseHash = () => {
  const raw = (typeof window !== 'undefined' ? window.location.hash : '').replace(/^#\/?/, '');
  const [path, query = ''] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  const name = ROUTES.includes(parts[0]) ? parts[0] : 'home';
  let id = '';
  try {
    id = parts[1] ? decodeURIComponent(parts[1]) : '';
  } catch {
    id = '';
  }
  return { name, id, params: new URLSearchParams(query) };
};

const NAV = [
  { name: 'home', label: 'Bosh sahifa', short: 'Asosiy', icon: 'home' },
  { name: 'menu', label: 'Menyu', short: 'Menyu', icon: 'book' },
  { name: 'cart', label: 'Savat', short: 'Savat', icon: 'bag' },
  { name: 'orders', label: 'Buyurtmalar', short: 'Buyurtma', icon: 'receipt' },
  { name: 'profile', label: 'Profil', short: 'Profil', icon: 'user' }
];

const readPosition = () => new Promise((resolve, reject) => {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    reject(Object.assign(new Error("Telefoningiz joylashuvni aniqlay olmaydi"), { code: 'unsupported' }));
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (p) => resolve({ lat: Number(p.coords.latitude), lng: Number(p.coords.longitude), acc: Math.round(Number(p.coords.accuracy) || 0) }),
    (err) => reject(Object.assign(new Error(err?.code === 1
      ? "Joylashuvga ruxsat berilmadi. Brauzer sozlamasida shu sayt uchun joylashuvga ruxsat bering."
      : "Joylashuvni aniqlab bo'lmadi. Telefonda GPS (joylashuv) ni yoqib, qayta urinib ko'ring."), { code: err?.code === 1 ? 'denied' : 'error' })),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: POSITION_MAX_AGE_MS }
  );
});

export default function CustomerApp() {
  const [api, setApi] = useState(undefined);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [route, setRoute] = useState(parseHash);
  const [cart, setCartState] = useState(() => parseCart(readJson(APP_CART_KEY, [])));
  const [toast, setToast] = useState('');
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [history, setHistory] = useState(null);
  const [historyError, setHistoryError] = useState('');
  const [live, setLive] = useState({});
  const [profile, setProfile] = useState(null);
  const [bookings, setBookings] = useState(null);
  const [bookingsError, setBookingsError] = useState('');
  const [position, setPosition] = useState(null);
  const [geo, setGeo] = useState({ state: 'idle', error: '' });

  const clockOffset = useRef(0);
  const now = useCallback(() => Date.now() + clockOffset.current, []);
  const toastTimer = useRef(null);
  const showToast = useCallback((msg) => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 3800);
  }, []);

  const phone = usePhoneVerification(api, {
    watching: phoneOpen,
    onVerified: () => showToast('✅ Raqamingiz tasdiqlandi')
  });
  const verified = phone.session?.status === 'verified';
  const sessionRef = useRef(phone.session);
  sessionRef.current = phone.session;
  const ctx = useCallback((extra = {}) => ({ ...phoneCtx(sessionRef.current), ...extra }), []);
  // Server "raqam yaroqsiz" desa - tasdiq qayta tekshiriladi (o'chirilgan bo'lsa sessiya o'chadi)
  const phoneCheckRef = useRef(phone.check);
  phoneCheckRef.current = phone.check;
  const recheckPhone = useCallback(() => phoneCheckRef.current?.(), []);

  // ---------- Sahifalar (hash) ----------
  const navDepth = useRef(0);
  useEffect(() => {
    const onHash = () => {
      navDepth.current += 1;
      setRoute(parseHash());
      window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const navigate = useCallback((to) => {
    const target = to.startsWith('#') ? to : `#/${to}`;
    if (window.location.hash === target) return;
    window.location.hash = target;
  }, []);
  const goBack = useCallback((fallback = '#/') => {
    if (navDepth.current > 0) {
      navDepth.current -= 2; // orqaga qaytish ham hashchange chaqiradi
      window.history.back();
    } else {
      navigate(fallback);
    }
  }, [navigate]);
  const openDish = useCallback((item) => navigate(`#/dish/${encodeURIComponent(String(item?.id ?? ''))}`), [navigate]);

  // ---------- Savat ----------
  const setCart = useCallback((updater) => {
    setCartState(prev => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      writeJson(APP_CART_KEY, next);
      return next;
    });
  }, []);

  // ---------- Bosh ma'lumot (menyu, kafe, sozlamalar) ----------
  const lastHomeAt = useRef(0);
  const loadHome = useCallback(async (a, { quiet = false } = {}) => {
    if (!a) return;
    if (!quiet) setError(null);
    try {
      const res = await a.home();
      lastHomeAt.current = Date.now();
      if (Number(res?.now) > 0) clockOffset.current = Number(res.now) - Date.now();
      setData(res);
    } catch (e) {
      if (!quiet) setError({ text: e.message, hint: e.hint || '' });
    }
  }, []);

  useEffect(() => {
    createAppApi().then(a => {
      setApi(a);
      if (a) loadHome(a);
    });
  }, [loadHome]);

  // Sahifaga qaytganda (5 daqiqadan keyin) menyu va sozlama yangilanadi
  useEffect(() => {
    if (!api) return undefined;
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastHomeAt.current > HOME_REFRESH_MS) loadHome(api, { quiet: true });
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [api, loadHome]);

  // Menyu o'zgarsa savatdagi narx yangilanadi, sotuvdan olingan taom chiqadi
  const cartRef = useRef(cart);
  cartRef.current = cart;
  useEffect(() => {
    if (!data) return;
    const r = reconcileCart(cartRef.current, data.menu);
    if (!r.changed) return;
    setCart(r.cart);
    if (r.removed.length > 0) showToast(`ℹ️ Savatdan olindi (sotuvda yo'q): ${r.removed.join(', ')}`);
  }, [data, setCart, showToast]);

  useEffect(() => {
    const name = data?.cafe_name ? String(data.cafe_name) : 'Kafe';
    document.title = `${name} — menyu va buyurtma`;
  }, [data]);

  // ---------- Tarix va jonli holat ----------
  const loadHistory = useCallback(async () => {
    if (!api || sessionRef.current?.status !== 'verified') return;
    try {
      const res = await api.history(ctx());
      setHistory(res);
      setHistoryError('');
    } catch (e) {
      if (e.hint === 'phone') recheckPhone();
      setHistoryError(e.message);
    }
  }, [api, ctx, recheckPhone]);

  const loadProfile = useCallback(async () => {
    if (!api || sessionRef.current?.status !== 'verified') return;
    try {
      const res = await api.profile(ctx());
      if (res?.ok) setProfile({ ...res, loadedAt: Date.now() });
      else if (res?.reason === 'phone') recheckPhone();
    } catch {
      // keyingi safar
    }
  }, [api, ctx, recheckPhone]);

  const loadBookings = useCallback(async () => {
    if (!api || sessionRef.current?.status !== 'verified') return;
    try {
      const res = await api.bookings(ctx());
      setBookings(Array.isArray(res?.bookings) ? res.bookings : []);
      setBookingsError('');
    } catch (e) {
      if (e.hint === 'phone') recheckPhone();
      setBookingsError(e.message);
    }
  }, [api, ctx, recheckPhone]);

  // Raqam tasdiqlansa yoki o'chirilsa
  const sessionKey = verified ? phone.session.id : '';
  useEffect(() => {
    setHistory(null);
    setProfile(null);
    setBookings(null);
    setLive({});
    if (sessionKey) {
      loadHistory();
      loadProfile();
    }
  }, [sessionKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sahifa ochilganda kerakli ma'lumot
  useEffect(() => {
    if (!sessionKey) return;
    if (route.name === 'orders' || route.name === 'home') loadHistory();
    if ((route.name === 'profile' || route.name === 'cart' || route.name === 'home') &&
        (!profile || Date.now() - (profile.loadedAt || 0) > PROFILE_REFRESH_MS)) loadProfile();
    if (route.name === 'booking' || route.name === 'profile') loadBookings();
  }, [route.name, sessionKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const entries = useMemo(() => mergeHistory(history, live), [history, live]);
  const liveIds = useMemo(() => liveRequestIds(entries).join(','), [entries]);

  useEffect(() => {
    if (!api || !liveIds) return undefined;
    const ids = liveIds.split(',');
    let stopped = false;
    const check = async () => {
      if (document.visibilityState === 'hidden') return;
      try {
        const list = await api.requestStatus(ids);
        if (stopped) return;
        setLive(prev => {
          const next = { ...prev };
          let changed = false;
          (Array.isArray(list) ? list : []).forEach(row => {
            if (!row?.id) return;
            const before = prev[row.id];
            if (!before || before.status !== row.status || before.orderStatus !== row.orderStatus || before.closed !== row.closed) {
              next[row.id] = { status: row.status, orderStatus: row.orderStatus, closed: Boolean(row.closed) || !row.status };
              changed = true;
            }
          });
          return changed ? next : prev;
        });
      } catch {
        // keyingi safar
      }
    };
    check();
    const t = setInterval(check, POLL_MS);
    const h = setInterval(() => {
      if (document.visibilityState !== 'hidden') loadHistory();
    }, HISTORY_REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearInterval(t);
      clearInterval(h);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [api, liveIds, loadHistory]);

  // Buyurtma tayyor bo'lsa - xabar
  const readyIds = useRef(new Set());
  useEffect(() => {
    entries.filter(e => e.stage === 'ready').forEach(e => {
      if (readyIds.current.has(e.id)) return;
      readyIds.current.add(e.id);
      if (history) showToast('🥡 Buyurtmangiz tayyor! Kafega kelib oling');
      try {
        navigator.vibrate?.([120, 60, 120]);
      } catch {
        // tebranish yo'q
      }
    });
  }, [entries, history, showToast]);

  // ---------- Joylashuv ----------
  // Ruxsat oldin berilgan bo'lsa - jim olinadi. Rad etilsa ilova ishlayveradi (menyu ochiq), buyurtmada qayta so'raladi
  const positionRef = useRef(null);
  const requestPosition = useCallback(async () => {
    const cached = positionRef.current;
    if (cached && Date.now() - cached.at < POSITION_MAX_AGE_MS) return cached;
    setGeo({ state: 'asking', error: '' });
    try {
      const p = await readPosition();
      const withAt = { ...p, at: Date.now() };
      positionRef.current = withAt;
      setPosition(withAt);
      setGeo({ state: 'ok', error: '' });
      return withAt;
    } catch (e) {
      setGeo({ state: e.code === 'denied' ? 'denied' : 'error', error: e.message });
      throw e;
    }
  }, []);

  useEffect(() => {
    let stopped = false;
    try {
      navigator.permissions?.query({ name: 'geolocation' }).then(st => {
        if (!stopped && st?.state === 'granted') requestPosition().catch(() => {});
      }).catch(() => {});
    } catch {
      // eski brauzer
    }
    return () => { stopped = true; };
  }, [requestPosition]);

  // ---------- Amallar ----------
  const openPhone = useCallback(() => setPhoneOpen(true), []);

  const submitOrder = useCallback(async ({ pickup = 'asap', note = '' } = {}) => {
    if (!api || !data) return { ok: false, error: 'Ilova hali yuklanmadi' };
    if (sessionRef.current?.status !== 'verified') {
      setPhoneOpen(true);
      return { ok: false, error: '', needPhone: true };
    }
    const items = cartToRequestItems(cartRef.current);
    if (items.length === 0) return { ok: false, error: "Savat bo'sh" };
    const extra = { pickup };
    const needGeo = Number(data.settings?.radiusKm) > 0 && data.info?.lat !== null && data.info?.lat !== undefined;
    if (needGeo) {
      try {
        const p = await requestPosition();
        Object.assign(extra, { lat: p.lat, lng: p.lng, acc: p.acc });
      } catch (e) {
        return { ok: false, error: `📍 ${e.message} Ilova orqali buyurtma faqat kafedan ${data.settings.radiusKm} km ichida qabul qilinadi.` };
      }
    }
    try {
      await api.submitOrder(items, note, ctx(extra));
      setCart([]);
      showToast('📨 Buyurtma yuborildi. Kafe tasdiqlashini kuting');
      await loadHistory();
      navigate('#/orders');
      return { ok: true };
    } catch (e) {
      if (e.hint === 'phone') recheckPhone();
      if (e.hint === 'far') positionRef.current = null;
      if (/Taom topilmadi|Menyu o'zgargan/i.test(e.message)) loadHome(api, { quiet: true });
      if (e.hint === 'off' || e.hint === 'closed') loadHome(api, { quiet: true });
      return { ok: false, error: e.message, hint: e.hint };
    }
  }, [api, data, ctx, requestPosition, setCart, showToast, loadHistory, navigate, recheckPhone, loadHome]);

  const book = useCallback(async ({ date, time, guests, note }) => {
    if (!api) return { ok: false, error: 'Ilova hali yuklanmadi' };
    if (sessionRef.current?.status !== 'verified') {
      setPhoneOpen(true);
      return { ok: false, error: '', needPhone: true };
    }
    try {
      await api.book(date, time, guests, note, ctx());
      showToast('📅 Bron so\'rovi yuborildi. Kafe tasdiqlashini kuting');
      await loadBookings();
      return { ok: true };
    } catch (e) {
      if (e.hint === 'phone') recheckPhone();
      if (e.hint === 'off') loadHome(api, { quiet: true });
      return { ok: false, error: e.message, hint: e.hint };
    }
  }, [api, ctx, showToast, loadBookings, recheckPhone, loadHome]);

  const cancelBooking = useCallback(async (id) => {
    if (!api) return false;
    try {
      const res = await api.cancelBooking(id, ctx());
      await loadBookings();
      showToast(res?.ok ? '🚫 Bron bekor qilindi' : "⚠️ Bu bronni bekor qilib bo'lmaydi (vaqti o'tgan yoki allaqachon yopilgan)");
      return Boolean(res?.ok);
    } catch (e) {
      showToast(`❌ ${e.message}`);
      return false;
    }
  }, [api, ctx, loadBookings, showToast]);

  // ---------- Chizish ----------
  if (api === null) {
    return <Message title="Ilova hozircha ishlamaydi" text="Kafe hali bulutga ulanmagan. Buyurtma uchun kafega keling yoki qo'ng'iroq qiling." />;
  }
  if (error && !data) {
    return (
      <Message
        title={error.hint === 'old' ? 'Ilova hali sozlanmagan' : "Ma'lumotni yuklab bo'lmadi"}
        text={error.text}
      >
        <button
          type="button"
          onClick={() => api && loadHome(api)}
          className="mt-4 px-7 py-3 rounded-full bg-brand-600 hover:bg-brand-700 text-white font-semibold shadow-lg shadow-brand-900/40 transition active:scale-95"
        >
          🔄 Qayta urinish
        </button>
      </Message>
    );
  }
  if (!data) return <Message title="Yuklanmoqda..." spinner />;

  const app = {
    api, data, now, cart, setCart, navigate, goBack, openDish, showToast,
    phone, verified, openPhone, phoneEnabled: Boolean(phone.bot || verified),
    history, historyError, entries, loadHistory,
    profile, loadProfile,
    bookings, bookingsError, loadBookings, book, cancelBooking,
    position, geo, requestPosition,
    submitOrder, route
  };

  const count = cartCount(cart);
  const liveCount = entries.filter(e => e.live).length;
  const cafeName = data.cafe_name ? String(data.cafe_name) : 'Kafe';
  const isSub = route.name === 'dish' || route.name === 'booking' || route.name === 'location';

  let screen;
  switch (route.name) {
    case 'menu': screen = <MenuScreen app={app} />; break;
    case 'dish': screen = <DishScreen key={route.id} app={app} id={route.id} />; break;
    case 'cart': screen = <CartScreen app={app} />; break;
    case 'orders': screen = <OrdersScreen app={app} />; break;
    case 'profile': screen = <ProfileScreen app={app} />; break;
    case 'booking': screen = <BookingScreen app={app} />; break;
    case 'location': screen = <LocationScreen app={app} />; break;
    default: screen = <HomeScreen app={app} />;
  }

  const badgeOf = (name) => (name === 'cart' ? count : name === 'orders' ? liveCount : 0);

  return (
    <div className="dark min-h-screen bg-zinc-950 text-zinc-300 font-sans antialiased overflow-x-hidden" data-testid="customer-app">
      {toast && (
        <div role="status" className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] w-max max-w-[92vw] bg-zinc-900/95 text-zinc-100 border border-zinc-700/60 px-5 py-3 rounded-2xl shadow-2xl shadow-black/40 backdrop-blur-md font-semibold text-xs sm:text-sm animate-fade-in-up">
          {toast}
        </div>
      )}

      {route.name !== 'home' && (
        <header className="sticky top-0 z-40 bg-zinc-950/85 backdrop-blur-md border-b border-zinc-800/60">
          <div className="max-w-5xl mx-auto px-4 h-14 flex items-center gap-3">
            {isSub ? (
              <button
                type="button"
                onClick={() => goBack(route.name === 'dish' ? '#/menu' : '#/')}
                aria-label="Orqaga"
                className="w-10 h-10 -ml-2 rounded-full flex items-center justify-center text-zinc-200 hover:bg-zinc-800 transition"
              >
                <Icon name="back" className="w-6 h-6" />
              </button>
            ) : null}
            <button type="button" onClick={() => navigate('#/')} className="font-bold text-zinc-100 truncate text-base sm:text-lg">
              {cafeName}
            </button>
            <nav className="hidden lg:flex items-center gap-1 ml-auto">
              {NAV.map(n => (
                <TopNavLink key={n.name} item={n} active={route.name === n.name} badge={badgeOf(n.name)} onClick={() => navigate(`#/${n.name === 'home' ? '' : n.name}`)} />
              ))}
            </nav>
          </div>
        </header>
      )}

      {route.name === 'home' && (
        <nav className="hidden lg:flex absolute top-4 right-6 z-40 items-center gap-1 bg-black/40 backdrop-blur-md rounded-full p-1 border border-white/10">
          {NAV.map(n => (
            <TopNavLink key={n.name} item={n} active={route.name === n.name} badge={badgeOf(n.name)} onClick={() => navigate(`#/${n.name === 'home' ? '' : n.name}`)} />
          ))}
        </nav>
      )}

      <main className="pb-28 lg:pb-12">{screen}</main>

      {/* Pastki menyu (telefon va planshet) */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-zinc-950/95 backdrop-blur-md border-t border-zinc-800/70 pb-[env(safe-area-inset-bottom)]" aria-label="Asosiy menyu">
        <div className="max-w-lg mx-auto grid grid-cols-5">
          {NAV.map(n => {
            const active = route.name === n.name || (n.name === 'menu' && route.name === 'dish');
            const badge = badgeOf(n.name);
            return (
              <button
                key={n.name}
                type="button"
                onClick={() => navigate(`#/${n.name === 'home' ? '' : n.name}`)}
                data-testid={`nav-${n.name}`}
                aria-current={active ? 'page' : undefined}
                className={`relative flex flex-col items-center gap-1 py-2.5 text-[10px] sm:text-xs font-semibold transition ${active ? 'text-brand-500' : 'text-zinc-500 hover:text-zinc-200'}`}
              >
                <Icon name={n.icon} className="w-6 h-6" />
                <span>{n.short}</span>
                {badge > 0 && (
                  <span className="absolute top-1.5 left-1/2 ml-2 min-w-[18px] h-[18px] px-1 rounded-full bg-brand-600 text-white text-[10px] font-bold flex items-center justify-center">
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {phoneOpen && (
        <PhoneVerifyModal
          verification={phone}
          onClose={() => setPhoneOpen(false)}
          noTelegramHint="Ilova orqali buyurtma va bron faqat tasdiqlangan raqam bilan: Telegram yo'q bo'lsa, kafega qo'ng'iroq qiling."
        />
      )}
    </div>
  );
}

function TopNavLink({ item, active, badge, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`relative px-4 py-2 rounded-full text-sm font-semibold flex items-center gap-2 transition ${
        active ? 'bg-brand-600 text-white' : 'text-zinc-300 hover:text-white hover:bg-white/10'
      }`}
    >
      <Icon name={item.icon} className="w-4 h-4" />
      {item.label}
      {badge > 0 && <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-white/20 text-[10px] font-bold flex items-center justify-center">{badge}</span>}
    </button>
  );
}

function Message({ title, text, spinner, children }) {
  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-300 font-sans antialiased flex flex-col items-center justify-center gap-3 p-6 text-center">
      {spinner && <div className="w-12 h-12 rounded-full border-4 border-zinc-800 border-t-brand-500 animate-spin mb-3" />}
      <h1 className="text-xl sm:text-2xl font-bold text-zinc-100">{title}</h1>
      {text && <p className="text-sm text-zinc-400 max-w-sm">{text}</p>}
      {children}
    </div>
  );
}
