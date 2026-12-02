// Sinov uchun soxta sinxron server (Supabase o'rniga). Faqat avtomatik sinovlar uchun!
//
//   node scripts/fake-sync-server.mjs            # http://localhost:8787
//   VITE_FAKE_SYNC_URL=http://localhost:8787 npx vite build --mode e2e --outDir dist-e2e
//
// Kirish: istalgan email, parol "parol123".
// Sinov boshqaruvi: POST /__offline {"on": true|false}, GET /__state, POST /__reset,
//   POST /__slow {"ms": 6000} - har bir javobni kechiktirish (sekin internet), 0 - o'chirish,
//   GET /__stats - /all so'rovlari soni (to'liq va faqat o'zgarishlar)
// FAKE_OLD_QR_SQL=1: yangilanmagan supabase/qr.sql ni taqlid qiladi (p_ctx parametri yo'q)
// Telefon tasdig'i (supabase/phone.sql): bot nomi FAKE_TG_BOT (standart: kafe_test_bot, '' - ulanmagan).
//   Telegram botini taqlid qilish: POST /__tg {"action":"bind"|"confirm","token","phone","name"}
//   Admin "Botni ulash": GET /functions/v1/telegram-bot?setup=1
// Mijoz ilovasi (supabase/app.sql): app_home, app_submit_order, app_profile, app_history, app_book, app_bookings,
//   app_cancel_booking, app_customer_phone (soddalashtirilgan; vaqt - Toshkent, UTC+5)
// Kiosk (supabase/security.sql 9-bo'lim, supabase/kiosk.sql): kiosk_hello, kiosk_menu, kiosk_submit_order, kiosk_receipt,
//   pos_kiosk_list, pos_kiosk_pair, pos_kiosk_update (xodim huquqi tekshirilmaydi). Kiosk kodini olish: GET /__state -> kiosks
// Server xavfsizligi (supabase/security.sql, soddalashtirilgan; ilova VITE_FAKE_SECURE=1 bilan build qilinadi):
//   pos_device_hello (qurilma doim ishonchli), pos_push_records/kv, pos_pin_check (PIN xeshi yozuvdan), kirish bosqichlari -
//   pos_auth_step (Telegram kodi, passkey imzosi Node crypto bilan), pos_staff_tg_*, pos_passkey_*, pos_security_report,
//   chegirma chegarasi (pos_discount_limits). Xodimni botga ulash: POST /__tg {"action":"staff","token":"<st_ dan keyingi>"},
//   yuborilgan kodlar: GET /__state -> tgOutbox. Telegram'ga yuborish o'rniga: /functions/v1/telegram-bot?flush=1
import http from 'node:http';
import { createHash, createHmac, createPublicKey, randomBytes, randomUUID, verify as cryptoVerify } from 'node:crypto';

const PORT = Number(process.env.PORT || 8787);
const PASSWORD = 'parol123';

let records = new Map();
let kv = new Map();
// supabase/phone.sql -> pos_phone_sessions (id -> { secretHash, status, phone, name, createdAt, expiresAt })
let phoneSessions = new Map();
const tgBot = process.env.FAKE_TG_BOT ?? 'kafe_test_bot';
const sha = (v) => createHash('sha256').update(String(v)).digest('hex');
const rnd = (n) => [...Array(n)].map(() => Math.floor(Math.random() * 16).toString(16)).join('');
const maskPhone = (p) => (/^\+998\d{9}$/.test(p) ? `+998 ${p.slice(4, 6)} *** ** ${p.slice(-2)}` : `${p.slice(0, 4)} *** ${p.slice(-2)}`);
// supabase/phone.sql -> pos_customer_phones.ref: raqamga bog'liq tasodifiy belgi
const phoneRefs = new Map();
const refOf = (phone) => {
  if (!phoneRefs.has(phone)) phoneRefs.set(phone, rnd(32));
  return phoneRefs.get(phone);
};
const phoneSession = (id, secret) => {
  const s = phoneSessions.get(String(id || ''));
  return s && s.secretHash === sha(secret || '') && s.expiresAt > Date.now() ? s : null;
};
let offline = false;
let slowMs = 0;
let stats = { allFull: 0, allSince: 0 };
let lastTs = 0;
const clients = new Set();

const nowIso = () => {
  // qat'iy o'suvchi server vaqti (bir millisekundda bir nechta yozuv bo'lsa ham)
  lastTs = Math.max(Date.now(), lastTs + 1);
  return new Date(lastTs).toISOString();
};

const send = (res, code, body) => {
  res.writeHead(code, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(JSON.stringify(body));
};

const broadcast = (ev) => {
  const line = `data: ${JSON.stringify(ev)}\n\n`;
  clients.forEach(c => c.write(line));
};

const readBody = (req) => new Promise((resolve, reject) => {
  let data = '';
  req.on('data', c => { data += c; });
  req.on('end', () => {
    try { resolve(data ? JSON.parse(data) : null); } catch (e) { reject(e); }
  });
});

// --- supabase/qr.sql dagi funksiyalarning soddalashtirilgan nusxasi ---
const putRecord = (collection, id, data, updatedBy) => {
  const k = `${collection}\u0000${id}`;
  const prev = records.get(k);
  const ts = nowIso();
  const row = { collection, id: String(id), data, deleted: false, created_at: prev?.created_at || ts, updated_at: ts, updated_by: updatedBy };
  records.set(k, row);
  broadcast({ type: 'record', ...row });
  return row;
};
const live = (collection) => [...records.values()].filter(r => r.collection === collection && !r.deleted);
const tableExists = (t) => {
  const tables = kv.get('pos_tables')?.value;
  return Array.isArray(tables) && tables.some(x => (typeof x === 'string' ? x === t : x?.name === t));
};
const hhmm = () => new Date().toTimeString().slice(0, 5);
const recentQr = (t) => live('pos_qr_requests').filter(r => (!t || (r.data.table === t && r.data.source !== 'app')) && Date.now() - Date.parse(r.created_at) < 60000).length;

// supabase/qr.sql -> qr_table_busy, qr_access
const CLOSED = ["To'langan", 'Qarz', 'Arxiv', 'Bekor qilindi'];
// qr_request_status: bekor qilingan chek telefonda "❌ Bekor qilindi" bo'lib ko'rinsin (yopilgan deb olinmaydi)
const PAID_CLOSED = ["To'langan", 'Qarz', 'Arxiv'];
const hintError = (message, hint) => Object.assign(new Error(message), { hint });
const tableBusy = (t) => t !== 'Olib ketish' && live('pos_orders').some(o => o.data.table === t && !CLOSED.includes(o.data.status || ''));
const access = (table, ctxRaw) => {
  const ctx = ctxRaw && typeof ctxRaw === 'object' && !Array.isArray(ctxRaw) ? ctxRaw : {};
  const secret = kv.get('pos_qr_secret')?.value;
  const keyOk = typeof secret === 'string' && secret.length >= 16 && Boolean(ctx.k) &&
    ctx.k === createHash('sha256').update(`${secret}|${table}`, 'utf8').digest('hex').slice(0, 12);
  const busy = tableBusy(table);
  const ids = Array.isArray(ctx.r) ? ctx.r.slice(0, 20).map(String) : [];
  const owner = busy && !keyOk && live('pos_qr_requests').some(q => ids.includes(q.id) && q.data.table === table &&
    q.data.status === 'accepted' && live('pos_orders').some(o => o.id === String(q.data.orderId) && o.data.table === table && !CLOSED.includes(o.data.status || '')));
  const g = kv.get('pos_qr_geofence')?.value;
  const geoOn = Boolean(g && g.enabled === true && typeof g.lat === 'number' && typeof g.lng === 'number');
  const res = { busy, key_ok: keyOk, owner, geo_required: geoOn };
  if (busy && !keyOk && !owner) {
    return { ...res, hint: 'busy', error: "Bu stol band. Shu stolda o'tirgan bo'lsangiz, stoldagi QR kodni telefon kamerasi bilan qayta skaner qiling yoki ofitsiantni chaqiring." };
  }
  if (geoOn) {
    if (typeof ctx.lat !== 'number' || typeof ctx.lng !== 'number') {
      return { ...res, hint: 'geo', error: 'Buyurtma va chaqiruv faqat kafe ichidan qabul qilinadi. Telefon joylashuviga (GPS) ruxsat bering.' };
    }
    const rad = (x) => (x * Math.PI) / 180;
    const a = Math.sin(rad(ctx.lat - g.lat) / 2) ** 2 + Math.cos(rad(g.lat)) * Math.cos(rad(ctx.lat)) * Math.sin(rad(ctx.lng - g.lng) / 2) ** 2;
    const dist = 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(a)));
    const acc = typeof ctx.acc === 'number' ? Math.min(Math.max(ctx.acc, 0), 150) : 0;
    const radius = typeof g.radius === 'number' ? Math.min(Math.max(g.radius, 50), 2000) : 200;
    if (dist - acc > radius) {
      const txt = dist >= 1000 ? `${(dist / 1000).toFixed(1)} km` : `${Math.round(dist)} m`;
      return { ...res, hint: 'far', error: `Siz kafedan taxminan ${txt} uzoqdasiz. Buyurtma va chaqiruv faqat kafe ichidan qabul qilinadi.` };
    }
  }
  return res;
};
const requireAccess = (table, ctx) => {
  const a = access(table, ctx);
  if (a.error) throw hintError(a.error, a.hint);
  return a;
};

// Narx serverda (qr.sql / app.sql bilan bir xil qoida)
const priceItems = (p_items, prefix) => {
  if (!Array.isArray(p_items) || p_items.length === 0 || p_items.length > 30) throw new Error("Savat noto'g'ri (1 dan 30 tagacha taom)");
  let sub = 0;
  const items = p_items.map((it, i) => {
    const m = live('pos_menu').find(r => r.id === String(it.menu_id) && r.data.is_available !== false)?.data;
    if (!m) throw new Error('Taom topilmadi yoki tugagan. Menyuni yangilang');
    const vs = Array.isArray(m.variants) ? m.variants : [];
    let v = null;
    if (vs.length) {
      v = vs.length === 1 && !it.variant_name ? vs[0] : vs.find(x => x.name === it.variant_name);
      if (!v) throw new Error("Menyu o'zgargan. Sahifani yangilang");
    }
    const price = Number(v ? v.price : m.price) || 0;
    const q = Math.min(Math.max(parseInt(it.quantity, 10) || 1, 1), 20);
    sub += price * q;
    return { cartItemId: `${prefix}_${i + 1}`, id: m.id, name: vs.length > 1 ? `${m.name} (${v.name})` : m.name, baseName: m.name,
      variantName: v?.name || '1 porsiya', price, quantity: q, note: String(it.note || '').slice(0, 200), category: m.category };
  });
  return { items, sub };
};
const verifiedOf = (ctx) => {
  const ps = ctx && typeof ctx === 'object' ? phoneSession(ctx.cs, ctx.cst) : null;
  return ps && ps.status === 'verified' ? ps : null;
};

// --- supabase/app.sql (mijoz ilovasi) ---
const TZ_MS = 5 * 3600000;
const localMin = (ms = Date.now()) => { const d = new Date(ms + TZ_MS); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const hm = (x) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(x || '')) ? Number(x.slice(0, 2)) * 60 + Number(x.slice(3)) : -1);
const appSettings = () => {
  const s = kv.get('pos_app_settings')?.value || {};
  const n = (x, d, lo, hi) => (typeof x === 'number' ? Math.min(Math.max(Math.round(x), lo), hi) : d);
  return { orders: s.orders === true, bookings: s.bookings === true, radiusKm: typeof s.radiusKm === 'number' ? Math.min(Math.max(s.radiusKm, 0), 200) : 0,
    bookingDays: n(s.bookingDays, 14, 1, 60), maxGuests: n(s.maxGuests, 20, 1, 100), prepMinutes: n(s.prepMinutes, 20, 5, 120) };
};
const appInfo = () => {
  const i = kv.get('pos_cafe_info')?.value || {};
  const ok = typeof i.lat === 'number' && typeof i.lng === 'number';
  return { address: String(i.address || '').slice(0, 200), landmark: String(i.landmark || '').slice(0, 200),
    phone: String(i.phone || '').replace(/[^0-9+ ()-]/g, '').slice(0, 30), about: String(i.about || '').slice(0, 300),
    hoursFrom: hm(i.hoursFrom) >= 0 ? i.hoursFrom : null, hoursTo: hm(i.hoursTo) >= 0 ? i.hoursTo : null,
    lat: ok ? i.lat : null, lng: ok ? i.lng : null };
};
const openAt = (min, info) => {
  const f = hm(info.hoursFrom); const t = hm(info.hoursTo);
  if (f < 0 || t < 0 || f === t) return true;
  return f < t ? min >= f && min < t : min >= f || min < t;
};
const appCustomer = (ctx) => {
  const ps = verifiedOf(ctx);
  return ps ? { phone: ps.phone, name: ps.name || '', ref: refOf(ps.phone), masked: maskPhone(ps.phone) } : null;
};
const digits9 = (p) => String(p || '').replace(/\D/g, '').slice(-9);
const publicItems = (items) => (Array.isArray(items) ? items : []).filter(it => it && typeof it === 'object')
  .map(it => ({ name: String(it.name || '').slice(0, 120), quantity: Number(it.quantity ?? it.qty ?? 1), price: Number(it.price) || 0, note: String(it.note || '') }));
const hhmmOf = (ms) => { const d = new Date(ms + TZ_MS); return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };
const dateOf = (ms) => new Date(ms + TZ_MS).toISOString().slice(0, 10);
const atOf = (date, time) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ''));
  const t = hm(time);
  if (!m || t < 0) return NaN;
  const utc = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  if (dateOf(utc - TZ_MS + 12 * 3600000) !== date) return NaN;
  return utc + t * 60000 - TZ_MS;
};

// --- supabase/security.sql 9-bo'lim va supabase/kiosk.sql (kiosk) ---
let kiosks = new Map(); // id -> { id, tokenHash, status: pending|kiosk|revoked, code, codeUntil, name, layout, ua, lastSeen, approvedBy }
const kioskHash = (t) => sha(`cafe-kiosk|${t}`);
const isToken = (t) => /^[0-9a-f]{64}$/.test(String(t || ''));
const kioskLayout = (x) => (['auto', 'portrait', 'landscape', 'tablet'].includes(x) ? x : 'auto');
const kioskState = (k) => {
  const codeLive = k.status === 'pending' && k.codeUntil > Date.now();
  return { installed: true, version: 1, id: k.id, status: k.status, code: codeLive ? k.code : null,
    code_s: codeLive ? Math.ceil((k.codeUntil - Date.now()) / 1000) : null, name: k.name, layout: kioskLayout(k.layout) };
};
const activeKiosk = (t) => {
  const k = isToken(t) ? [...kiosks.values()].find(x => x.tokenHash === kioskHash(t)) : null;
  if (!k || k.status !== 'kiosk') return null;
  k.lastSeen = Date.now();
  return k;
};
const kioskSettings = () => {
  const s = kv.get('pos_kiosk_settings')?.value || {};
  const n = (x, d, lo, hi) => (typeof x === 'number' ? Math.min(Math.max(Math.round(x), lo), hi) : d);
  const langs = ['uz', 'ru', 'en'].filter(l => Array.isArray(s.langs) && s.langs.includes(l));
  return { kitchen: s.kitchen === 'immediate' ? 'immediate' : 'after_payment', idleSec: n(s.idleSec, 60, 30, 300), warnSec: n(s.warnSec, 15, 5, 60),
    langs: langs.length ? langs : ['uz', 'ru', 'en'], askPlace: s.askPlace !== false, welcome: String(s.welcome || '').slice(0, 80) };
};

const rpc = {
  kiosk_hello({ p_token, p_agent = '' }) {
    if (!isToken(p_token)) throw hintError("Kiosk kaliti noto'g'ri", 'token');
    let k = [...kiosks.values()].find(x => x.tokenHash === kioskHash(p_token));
    if (!k) {
      k = { id: randomUUID(), tokenHash: kioskHash(p_token), status: 'pending', name: '', layout: 'auto', ua: String(p_agent).slice(0, 300), createdAt: Date.now() };
      kiosks.set(k.id, k);
    }
    if (k.status === 'pending' && (!k.code || k.codeUntil < Date.now() + 60000)) {
      k.code = String(Math.floor(Math.random() * 1e6)).padStart(6, '0');
      k.codeUntil = Date.now() + 15 * 60000;
    }
    k.lastSeen = Date.now();
    if (p_agent) k.ua = String(p_agent).slice(0, 300);
    return kioskState(k);
  },
  kiosk_menu({ p_token }) {
    const k = activeKiosk(p_token);
    if (!k) return { ok: false, reason: 'device' };
    const home = rpc.app_home();
    return { ok: true, version: 1, now: Date.now(), kiosk: { id: k.id, name: k.name, layout: kioskLayout(k.layout) }, cafe_name: home.cafe_name,
      categories: home.categories, menu: home.menu, popular: [], settings: kioskSettings() };
  },
  kiosk_submit_order({ p_token, p_items, p_ctx = {} }) {
    const k = activeKiosk(p_token);
    if (!k) throw hintError('Kiosk ulanmagan yoki bloklangan', 'device');
    if (!Array.isArray(p_items) || p_items.length === 0 || p_items.length > 30) throw new Error("Savat noto'g'ri (1 dan 30 tagacha taom)");
    const now = Date.now();
    const { items, sub } = priceItems(p_items, `k${now}`);
    const hold = kioskSettings().kitchen !== 'immediate';
    const dayStart = Date.parse(`${dateOf(now)}T00:00:00Z`) - TZ_MS;
    const no = live('pos_orders').filter(r => r.data.table === 'Olib ketish' && Number(r.data.createdAt) >= dayStart)
      .reduce((m, r) => Math.max(m, Number(r.data.takeawayNo) || 0), 0) + 1;
    const id = `kiosk_${now}_${rnd(6)}`;
    const key = rnd(24);
    const place = p_ctx.place === 'away' ? 'away' : 'here';
    const lang = ['uz', 'ru', 'en'].includes(p_ctx.lang) ? p_ctx.lang : 'uz';
    const name = k.name || 'Kiosk';
    putRecord('pos_orders', id, {
      id, createdAt: now, table: 'Olib ketish', orderType: 'takeaway', takeawayNo: no, waiter: `Kiosk: ${name}`,
      items: items.map(it => ({ ...it, sentQty: it.quantity, kitchenDoneQty: 0, servedQty: 0, kitchenSentAt: now })),
      status: 'Yangi', time: hhmmOf(now), date: dateOf(now).split('-').reverse().join('.'),
      subTotal: sub, subtotal: sub, serviceFee: 0, serviceFeePercent: 0, serviceFeeAmount: 0, total: sub, finalTotal: sub,
      kiosk: { id: k.id, name, place, pay: 'cashier', lang, number: no, receiptKey: key },
      ...(hold ? { kitchenHold: true } : {})
    }, 'kiosk');
    return { ok: true, id, number: no, receiptKey: key, hold, items: publicItems(items), subTotal: sub, total: sub, createdAt: now, time: hhmmOf(now), place };
  },
  kiosk_receipt({ p_id, p_key }) {
    const r = live('pos_orders').find(x => x.id === String(p_id || ''));
    if (!r || !/^[0-9a-f]{24}$/.test(String(p_key || '')) || r.data.kiosk?.receiptKey !== p_key) return { ok: false, reason: 'not_found' };
    const o = r.data;
    const paid = ["To'langan", 'Qarz', 'Arxiv'].includes(o.status);
    let pend = 0; let ready = 0;
    (o.items || []).filter(it => it && !it.isDeliveryFee && !it.noKitchen).forEach(it => {
      const q = Number(it.quantity) || 0; const dn = Math.min(Number(it.kitchenDoneQty) || 0, q); const sv = Math.min(Number(it.servedQty) || 0, dn);
      pend += Math.max(q - dn, 0); ready += Math.max(dn - sv, 0);
    });
    const stage = o.status === 'Bekor qilindi' ? 'cancelled' : !paid && o.kitchenHold === true ? 'pay' : pend > 0 ? 'cooking' : ready > 0 ? 'ready' : 'done';
    return { ok: true, id: o.id, number: o.kiosk?.number, cafe_name: kv.get('pos_cafe_name')?.value, kiosk: o.kiosk?.name, place: o.kiosk?.place,
      items: publicItems(o.items), subTotal: Number(o.subTotal) || 0, discount: Number(o.discountAmount) || 0, total: Number(o.total) || 0,
      paid, paymentMethod: paid ? String(o.paymentMethod || '') : null, stage, createdAt: o.createdAt, time: o.time, date: o.date };
  },
  pos_kiosk_list() {
    const list = [...kiosks.values()].filter(k => k.status !== 'pending').map(k => ({
      id: k.id, name: k.name, status: k.status, layout: kioskLayout(k.layout), user_agent: k.ua, created_at: new Date(k.createdAt).toISOString(),
      approved_at: k.approvedAt ? new Date(k.approvedAt).toISOString() : null, approved_by: k.approvedBy || null,
      last_seen_at: new Date(k.lastSeen || k.createdAt).toISOString(), online: Date.now() - (k.lastSeen || 0) < 120000
    }));
    return { ok: true, pending: [...kiosks.values()].filter(k => k.status === 'pending' && k.codeUntil > Date.now()).length, kiosks: list };
  },
  pos_kiosk_pair({ p_code, p_label = '', p_layout = 'auto' }) {
    const code = String(p_code || '').replace(/\D/g, '');
    if (code.length !== 6) return { ok: false, reason: 'code' };
    const k = [...kiosks.values()].find(x => x.status === 'pending' && x.code === code && x.codeUntil > Date.now());
    if (!k) return { ok: false, reason: 'not_found' };
    Object.assign(k, { status: 'kiosk', name: String(p_label || '').trim().slice(0, 60) || 'Kiosk', layout: kioskLayout(p_layout),
      approvedAt: Date.now(), approvedBy: 'Admin', code: null, codeUntil: 0 });
    return { ok: true, id: k.id, name: k.name };
  },
  pos_kiosk_update({ p_id, p_action, p_label = null, p_layout = null }) {
    const k = kiosks.get(String(p_id || ''));
    if (!k || k.status === 'pending') return { ok: false, reason: 'not_found' };
    if (p_action === 'rename') k.name = String(p_label || '').trim().slice(0, 60) || 'Kiosk';
    else if (p_action === 'layout') k.layout = kioskLayout(p_layout);
    else if (p_action === 'revoke' && k.status === 'kiosk') k.status = 'revoked';
    else if (p_action === 'restore' && k.status === 'revoked') k.status = 'kiosk';
    else if (p_action === 'forget' && k.status === 'revoked') kiosks.delete(k.id);
    else return { ok: false, reason: 'not_found' };
    return { ok: true };
  },
  qr_menu({ p_table, p_ctx }) {
    if (!tableExists(p_table)) throw new Error(`Stol topilmadi: ${p_table}`);
    const menu = live('pos_menu').filter(r => r.data.is_available !== false).map(r => ({
      id: r.data.id, name: r.data.name, category: r.data.category, variants: r.data.variants || [], price: r.data.price, is_available: true
    }));
    const a = access(p_table, p_ctx);
    return {
      table: p_table,
      access: { busy: a.busy, key_ok: a.key_ok, geo_required: a.geo_required, blocked: a.hint === 'busy', message: a.hint === 'busy' ? a.error : null },
      cafe_name: kv.get('pos_cafe_name')?.value, service_fee: kv.get('pos_service_fee')?.value, categories: kv.get('pos_categories')?.value, menu
    };
  },
  qr_submit_order({ p_table, p_items, p_note = '', p_ctx }) {
    if (!tableExists(p_table)) throw new Error(`Stol topilmadi: ${p_table}`);
    const acc = requireAccess(p_table, p_ctx);
    if (!Array.isArray(p_items) || p_items.length === 0 || p_items.length > 30) throw new Error("Savat noto'g'ri (1 dan 30 tagacha taom)");
    if (recentQr(p_table) >= 3) throw new Error("Juda ko'p so'rov. Bir daqiqadan keyin qayta urinib ko'ring");
    if (live('pos_qr_requests').filter(r => r.data.table === p_table && r.data.source !== 'app' && r.data.status === 'pending').length >= 3) {
      throw new Error("Oldingi buyurtmalaringiz hali tasdiqlanmadi. Ofitsiant ko'rib chiqishini kuting");
    }
    const now = Date.now();
    const { items, sub } = priceItems(p_items, `qr_${now}`);
    const id = `qr_${now}_${Math.random().toString(16).slice(2, 10)}`;
    const ps = verifiedOf(p_ctx);
    const customer = ps ? { name: ps.name || '', phoneMasked: maskPhone(ps.phone), verified: 'telegram', ref: refOf(ps.phone) } : null;
    putRecord('pos_qr_requests', id, { id, table: p_table, items, subTotal: sub, note: String(p_note).slice(0, 300), status: 'pending', createdAt: now, time: hhmm(),
      keyOk: acc.key_ok, geoChecked: acc.geo_required, ...(customer ? { customer } : {}) }, 'qr');
    return { ok: true, id, items, subTotal: sub, customer: Boolean(customer) };
  },
  qr_call_waiter({ p_table, p_ctx }) {
    if (!tableExists(p_table)) throw new Error(`Stol topilmadi: ${p_table}`);
    const acc = requireAccess(p_table, p_ctx);
    live('pos_calls').filter(r => r.data.table === p_table && Date.now() - Date.parse(r.created_at) > 15 * 60000).forEach(r => {
      const row = { ...r, data: {}, deleted: true, updated_at: nowIso(), updated_by: 'qr' };
      records.set(`pos_calls\u0000${r.id}`, row);
      broadcast({ type: 'record', ...row });
    });
    if (live('pos_calls').some(r => r.data.table === p_table)) return { ok: true, already: true };
    const id = `call_qr_${Date.now()}`;
    putRecord('pos_calls', id, { id, table: p_table, time: hhmm(), createdAt: Date.now(), source: 'qr', keyOk: acc.key_ok }, 'qr');
    return { ok: true, id };
  },
  qr_request_status({ p_ids }) {
    const ids = (p_ids || []).slice(0, 20);
    // supabase/qr.sql bilan bir xil: so'rov taomlarining qatorlari va oshxona rad etgani (standart sabab)
    const REASON = /^(Masalliq tugadi|Taom qolmadi|Uskuna ishlamayapti|Juda uzoq kutiladi|Noto'g'ri buyurtma)/;
    return [...records.values()].filter(r => r.collection === 'pos_qr_requests' && ids.includes(r.id)).map(r => {
      const status = r.data.status || null;
      const lineIds = Array.isArray(r.data.lineIds) ? r.data.lineIds.map(String) : [];
      const empty = { lineIds: status === 'accepted' ? lineIds : [], lines: [], rejected: [] };
      if (status !== 'accepted') return { id: r.id, status, orderStatus: null, closed: false, ...empty };
      const orders = [...records.values()].filter(x => x.collection === 'pos_orders');
      const o = r.data.orderId
        ? orders.find(x => x.id === String(r.data.orderId))
        : orders.find(x => !x.deleted && x.data.table === r.data.table && !CLOSED.includes(x.data.status || ''));
      if (o) {
        const items = Array.isArray(o.data.items) ? o.data.items : [];
        const rej = Array.isArray(o.data.kitchenRejections) ? o.data.kitchenRejections : [];
        return {
          id: r.id,
          status,
          orderStatus: o.data.status || null,
          closed: o.deleted || PAID_CLOSED.includes(o.data.status || ''),
          lineIds,
          lines: items.filter(it => it && lineIds.includes(String(it.cartItemId))).map(it => ({
            lineId: String(it.cartItemId), qty: it.quantity ?? it.qty, done: it.kitchenDoneQty, served: it.servedQty
          })),
          rejected: rej.filter(x => x && lineIds.includes(String(x.lineId))).map(x => ({
            lineId: String(x.lineId), qty: x.qty, reason: (String(x.reason || '').match(REASON) || [])[1] || null
          }))
        };
      }
      return { id: r.id, status, orderStatus: null, closed: Number(r.data.handledAt || 0) < Date.now() - 60000, ...empty };
    });
  },
  // supabase/phone.sql
  cust_phone_config() {
    return { ok: true, bot: tgBot || null };
  },
  cust_phone_start() {
    if (!tgBot) throw hintError('Telefonni tasdiqlash hozircha yoqilmagan', 'off');
    const id = rnd(32);
    const secret = rnd(64);
    phoneSessions.set(id, { secretHash: sha(secret), status: 'pending', createdAt: Date.now(), expiresAt: Date.now() + 15 * 60000 });
    return { ok: true, id, secret, bot: tgBot, expires_in: 900 };
  },
  cust_phone_status({ p_id, p_secret }) {
    const s = phoneSession(p_id, p_secret);
    if (!s) return { status: 'expired' };
    if (s.status === 'verified') return { status: 'verified', phone: s.phone, name: s.name || '', verifiedAt: s.verifiedAt };
    return { status: s.status, expiresIn: Math.round((s.expiresAt - Date.now()) / 1000) };
  },
  cust_phone_forget({ p_id, p_secret }) {
    if (phoneSession(p_id, p_secret)) phoneSessions.delete(String(p_id));
    return { ok: true };
  },

  // supabase/app.sql
  app_home() {
    const menu = live('pos_menu').filter(r => r.data.is_available !== false).map(r => ({
      id: r.data.id, name: r.data.name, category: r.data.category, variants: r.data.variants || [], price: r.data.price,
      description: r.data.description, thumb: r.data.thumb, images: Array.isArray(r.data.images) ? r.data.images.map(x => ({ id: x.id, src: x.src })) : [],
      is_available: true
    }));
    const info = appInfo();
    const st = appSettings();
    return { ok: true, version: 1, now: Date.now(), cafe_name: kv.get('pos_cafe_name')?.value, info, openNow: openAt(localMin(), info),
      settings: st, categories: kv.get('pos_categories')?.value, menu, popular: [] };
  },
  app_submit_order({ p_items, p_note = '', p_ctx = {} }) {
    const st = appSettings();
    const info = appInfo();
    if (!st.orders) throw hintError("Ilova orqali buyurtma hozircha o'chiq. Kafega keling yoki qo'ng'iroq qiling", 'off');
    const c = appCustomer(p_ctx);
    if (!c) throw hintError('Buyurtma uchun telefon raqamingizni Telegram orqali tasdiqlang', 'phone');
    if (!openAt(localMin(), info)) throw hintError(`Kafe hozir yopiq. Ish vaqti: ${info.hoursFrom} - ${info.hoursTo}`, 'closed');
    if (st.radiusKm > 0 && info.lat !== null) {
      if (typeof p_ctx.lat !== 'number' || typeof p_ctx.lng !== 'number') throw hintError('Buyurtma uchun telefon joylashuviga (GPS) ruxsat bering', 'geo');
      const rad = (x) => (x * Math.PI) / 180;
      const a = Math.sin(rad(p_ctx.lat - info.lat) / 2) ** 2 + Math.cos(rad(info.lat)) * Math.cos(rad(p_ctx.lat)) * Math.sin(rad(p_ctx.lng - info.lng) / 2) ** 2;
      const dist = 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(a)));
      if (dist - Math.min(Math.max(Number(p_ctx.acc) || 0, 0), 500) > st.radiusKm * 1000) {
        throw hintError(`Siz kafedan taxminan ${(dist / 1000).toFixed(1)} km uzoqdasiz. Ilova orqali buyurtma kafedan ${st.radiusKm} km ichida qabul qilinadi`, 'far');
      }
    }
    const pick = p_ctx.pickup || 'asap';
    let at = Date.now() + st.prepMinutes * 60000;
    let asap = true;
    if (pick !== 'asap') {
      if (hm(pick) < 0) throw hintError('Olib ketish vaqtini qayta tanlang', 'pickup');
      asap = false;
      at = atOf(dateOf(Date.now()), pick);
      if (at < Date.now() - 60000) at += 86400000;
      if (at < Date.now() + Math.min(st.prepMinutes, 15) * 60000 || at > Date.now() + 12 * 3600000) throw hintError('Olib ketish vaqtini qayta tanlang', 'pickup');
      if (!openAt(hm(pick), info)) throw hintError(`Bu vaqtda kafe yopiq. Ish vaqti: ${info.hoursFrom} - ${info.hoursTo}`, 'pickup');
    }
    const mine = live('pos_qr_requests').filter(r => r.data.source === 'app' && r.data.customer?.ref === c.ref);
    if (mine.filter(r => r.data.status === 'pending').length >= 2) throw hintError("Oldingi buyurtmangiz hali tasdiqlanmadi. Kafe ko'rib chiqishini kuting", 'rate');
    if (mine.filter(r => Date.now() - Date.parse(r.created_at) < 600000).length >= 5) throw hintError("Juda ko'p buyurtma. 10 daqiqadan keyin qayta urinib ko'ring", 'rate');
    const now = Date.now();
    const { items, sub } = priceItems(p_items, `app_${now}`);
    const id = `app_${now}_${rnd(8)}`;
    const pickup = { asap, at, time: hhmmOf(at) };
    putRecord('pos_qr_requests', id, { id, source: 'app', orderType: 'takeaway', table: 'Olib ketish', items, subTotal: sub, note: String(p_note).slice(0, 300),
      status: 'pending', createdAt: now, time: hhmm(), pickup, customer: { name: c.name, phoneMasked: c.masked, verified: 'telegram', ref: c.ref } }, 'app');
    return { ok: true, id, items, subTotal: sub, pickup };
  },
  app_profile({ p_ctx = {} }) {
    const c = appCustomer(p_ctx);
    if (!c) return { ok: false, reason: 'phone' };
    const d9 = digits9(c.phone);
    const cust = live('pos_customers').filter(r => digits9(r.data.phone) === d9 && d9.length === 9).sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0]?.data;
    return { ok: true, phone: c.phone, name: c.name, customer: cust ? { name: cust.name || '', bonusBalance: Number(cust.bonusBalance) || 0,
      totalSpent: Number(cust.totalSpent) || 0, visitsCount: Number(cust.visitsCount) || 0, lastVisit: cust.lastVisit || '' } : null };
  },
  app_history({ p_ctx = {} }) {
    const c = appCustomer(p_ctx);
    if (!c) throw hintError("Tarixni ko'rish uchun telefon raqamingizni tasdiqlang", 'phone');
    const orders = live('pos_orders');
    const requests = live('pos_qr_requests').filter(r => r.data.customer?.ref === c.ref)
      .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 50).map(r => {
        const o = r.data.orderId ? [...records.values()].find(x => x.collection === 'pos_orders' && x.id === String(r.data.orderId)) : null;
        const isApp = r.data.source === 'app';
        return { id: r.id, source: r.data.source || 'qr', table: r.data.table, createdAt: r.data.createdAt, time: r.data.time, items: publicItems(r.data.items),
          subTotal: r.data.subTotal, status: r.data.status, pickup: r.data.pickup || null,
          order: o ? { id: o.id, status: o.data.status, closed: o.deleted || PAID_CLOSED.includes(o.data.status || ''), takeawayNo: o.data.takeawayNo ?? null,
            total: isApp ? (o.data.total ?? o.data.finalTotal ?? null) : null, earnedBonus: isApp ? (o.data.earnedBonus ?? null) : null } : null };
      });
    const d9 = digits9(c.phone);
    const paid = orders.filter(o => ["To'langan", 'Qarz'].includes(o.data.status) && d9.length === 9 && digits9(o.data.customerPhone) === d9)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 50).map(o => ({
        id: o.id, table: o.data.table, takeawayNo: o.data.takeawayNo ?? null, createdAt: o.data.createdAt, closedAt: o.data.closedAtMs ?? o.data.createdAt,
        status: o.data.status, total: o.data.total ?? o.data.finalTotal, earnedBonus: o.data.earnedBonus ?? null, usedBonus: o.data.usedBonus ?? null, items: publicItems(o.data.items)
      }));
    return { ok: true, requests, orders: paid };
  },
  app_book({ p_date, p_time, p_guests, p_note = '', p_ctx = {} }) {
    const st = appSettings();
    const info = appInfo();
    if (!st.bookings) throw hintError("Ilova orqali bron qilish hozircha o'chiq. Kafega qo'ng'iroq qiling", 'off');
    const c = appCustomer(p_ctx);
    if (!c) throw hintError('Bron qilish uchun telefon raqamingizni Telegram orqali tasdiqlang', 'phone');
    const at = atOf(p_date, p_time);
    if (!Number.isFinite(at)) throw hintError("Sana yoki vaqt noto'g'ri", 'date');
    if (at < Date.now() + 30 * 60000) throw hintError('Bron kamida 30 daqiqa oldin qilinadi. Boshqa vaqtni tanlang', 'date');
    if (at > Date.now() + st.bookingDays * 86400000) throw hintError(`Bron ko'pi bilan ${st.bookingDays} kun oldin qilinadi`, 'date');
    if (!openAt(hm(p_time), info)) throw hintError(`Bu vaqtda kafe yopiq. Ish vaqti: ${info.hoursFrom} - ${info.hoursTo}`, 'date');
    const g = Number(p_guests);
    if (!Number.isInteger(g) || g < 1 || g > st.maxGuests) throw hintError(`Mehmonlar soni 1 dan ${st.maxGuests} gacha. Katta tadbir uchun kafega qo'ng'iroq qiling`, 'guests');
    const mine = live('pos_bookings').filter(r => r.data.customer?.ref === c.ref);
    if (mine.filter(r => ['pending', 'confirmed'].includes(r.data.status) && r.data.at > Date.now()).length >= 3) {
      throw hintError("Sizda 3 ta faol bron bor. Keraksizini bekor qilib, qayta urinib ko'ring", 'rate');
    }
    const now = Date.now();
    const id = `bk_${now}_${rnd(8)}`;
    const rec = { id, source: 'app', date: p_date, time: p_time, at, guests: g, note: String(p_note).slice(0, 200), status: 'pending', createdAt: now,
      customer: { name: c.name, phoneMasked: c.masked, verified: 'telegram', ref: c.ref } };
    putRecord('pos_bookings', id, rec, 'app');
    const { customer: _c, ...pub } = rec;
    return { ok: true, booking: pub };
  },
  app_bookings({ p_ctx = {} }) {
    const c = appCustomer(p_ctx);
    if (!c) throw hintError("Bronlarni ko'rish uchun telefon raqamingizni tasdiqlang", 'phone');
    const bookings = live('pos_bookings').filter(r => r.data.customer?.ref === c.ref).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 30)
      .map(r => ({ id: r.id, date: r.data.date, time: r.data.time, at: r.data.at, guests: r.data.guests, note: r.data.note, status: r.data.status,
        table: r.data.table ?? null, reply: String(r.data.reply || ''), createdAt: r.data.createdAt }));
    return { ok: true, bookings };
  },
  app_cancel_booking({ p_id, p_ctx = {} }) {
    const c = appCustomer(p_ctx);
    if (!c) throw hintError('Telefon raqamingizni tasdiqlang', 'phone');
    const r = live('pos_bookings').find(x => x.id === String(p_id) && x.data.customer?.ref === c.ref && ['pending', 'confirmed'].includes(x.data.status) && x.data.at > Date.now());
    if (!r) return { ok: false };
    putRecord('pos_bookings', r.id, { ...r.data, status: 'cancelled', cancelledBy: 'customer', cancelledAt: Date.now() }, 'app');
    return { ok: true };
  },
  // Soxta serverda xodim huquqi tekshirilmaydi (haqiqiysi: faqat kassir / "Kassa" huquqli admin)
  app_customer_phone({ p_ref }) {
    const phone = [...phoneRefs.entries()].find(([, ref]) => ref === String(p_ref || ''))?.[0];
    if (!phone) return { ok: false, reason: 'not_found' };
    const s = [...phoneSessions.values()].find(x => x.phone === phone);
    return { ok: true, phone, name: s?.name || '' };
  },
  qr_claim_request({ p_id, p_status, p_by = '' }) {
    if (!['accepted', 'rejected'].includes(p_status)) throw new Error(`Noto'g'ri holat: ${p_status}`);
    const r = live('pos_qr_requests').find(x => x.id === p_id);
    if (!r || r.data.status !== 'pending') return { ok: false };
    const data = { ...r.data, status: p_status, handledBy: p_by, handledAt: Date.now() };
    putRecord('pos_qr_requests', p_id, data, 'claim');
    return { ok: true, request: data };
  }
};

// ---------- server xavfsizligi (security.sql, soddalashtirilgan) ----------
const sec = {
  staff: null, staffUntil: 0, fails: 0, lockedUntil: 0,
  tickets: new Map(), staffTg: new Map(), tgLinks: new Map(), tgPass: new Map(), passkeys: new Map(),
  outbox: [], events: []
};
const resetSecurity = () => {
  Object.assign(sec, { staff: null, staffUntil: 0, fails: 0, lockedUntil: 0, tickets: new Map(), staffTg: new Map(),
    tgLinks: new Map(), tgPass: new Map(), passkeys: new Map(), outbox: [], events: [] });
};
const b64u = (b) => Buffer.from(b).toString('base64url');
const userRec = (id) => live('pos_users').find(r => r.id === String(id)) || null;
const pinDigest = (pin, salt, iter) => {
  const sb = Buffer.from(salt, 'hex');
  let d = createHash('sha256').update(`${salt}|${pin}`, 'utf8').digest();
  for (let i = 1; i < iter; i++) d = createHash('sha256').update(Buffer.concat([d, sb])).digest();
  return d.toString('hex');
};
const pinMatches = (hash, pin) => {
  const m = /^s1\$(\d+)\$([0-9a-f]+)\$([0-9a-f]{64})$/.exec(String(hash || ''));
  return Boolean(m) && pinDigest(pin, m[2], Number(m[1])) === m[3];
};
const base32 = (s) => {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0; let val = 0; const out = [];
  for (const ch of String(s || '').toUpperCase().replace(/[\s=-]/g, '')) {
    val = (val << 5) | A.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
};
const hotp = (key, counter) => {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac('sha1', key).update(msg).digest();
  const off = mac[19] & 15;
  return String(((mac.readUInt32BE(off) & 0x7fffffff) % 1000000)).padStart(6, '0');
};
const totpOk = (secret, code) => {
  const now = Math.floor(Date.now() / 30000);
  return [now - 1, now, now + 1].some(st => hotp(base32(secret), st) === String(code || '').replace(/\D/g, ''));
};
const ownerIdOf = () => {
  const admins = live('pos_users').filter(r => String(r.data.role || '').toLowerCase() === 'admin');
  const o = kv.get('pos_owner')?.value?.id;
  return (admins.find(a => a.id === String(o)) || admins.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }))[0])?.id || null;
};
// whoId: kirish paytidagi hodisa kirayotgan xodimniki (security.sql -> pos_sec_event bilan bir xil)
const secEvent = (kind, level, subject, details = {}, whoId = null) => {
  sec.events.unshift({ id: sec.events.length + 1, at: Date.now(), kind, level, device: 'Sinov qurilma', staff: userRec(whoId ?? sec.staff)?.data.name || '', subject, details });
  if (level === 'alert') {
    const owner = ownerIdOf();
    const g = owner && sec.staffTg.get(owner);
    if (g) sec.outbox.push({ id: sec.outbox.length + 1, chat_id: g.chat, kind: 'alert', text: `🚨 shubhali amal\n${subject}`, sent: false });
  }
};
const deviceState = () => ({
  installed: true, version: 1, status: 'trusted', label: 'Sinov qurilma', session: 'fake',
  staff: sec.staff && sec.staffUntil > Date.now() ? { id: sec.staff, name: userRec(sec.staff)?.data.name || '', until: new Date(sec.staffUntil).toISOString() } : null,
  hidden: [], locked_s: Math.max(0, Math.ceil((sec.lockedUntil - Date.now()) / 1000)),
  tg_outbox: sec.outbox.filter(m => !m.sent).length
});
const publicUser = (id, data) => {
  const v = { ...data };
  ['passkeyCount', 'telegramOn'].forEach(k => delete v[k]);
  if (sec.staffTg.has(String(id))) v.telegramOn = true;
  const pk = sec.passkeys.get(String(id)) || [];
  if (pk.length) v.passkeyCount = pk.length;
  return v;
};
const refreshUser = (id) => {
  const r = userRec(id);
  if (r) putRecord('pos_users', r.id, publicUser(r.id, r.data), 'server');
};
const tgSettings = () => {
  const v = kv.get('pos_staff_tg')?.value || {};
  const roles = Array.isArray(v.roles) ? v.roles : ['cashier', 'waiter', 'kitchen', 'warehouse', 'courier'];
  return { enabled: v.enabled === true, roles, hours: Number(v.hours) || 12, strict: v.strict === true };
};
const authNext = (uid, data, mode, after) => {
  const role = String(data.role || '').toLowerCase();
  if (!after && ['login', 'approve'].includes(mode) && role === 'admin' && (sec.passkeys.get(uid) || []).length) return 'passkey';
  if ((!after || after === 'passkey') && mode === 'login') {
    const t = tgSettings();
    if (t.enabled && t.roles.includes(role) && tgBot) {
      if ((sec.tgPass.get(uid) || 0) > Date.now()) return null;
      if (sec.staffTg.has(uid)) return 'telegram';
      if (t.strict) return 'tg_unlinked';
    }
  }
  return null;
};
const sendCode = (t) => {
  const g = sec.staffTg.get(t.userId);
  const code = String(Math.floor(Math.random() * 1000000)).padStart(6, '0');
  Object.assign(t, { code, sentAt: Date.now(), tries: 0 });
  sec.outbox.push({ id: sec.outbox.length + 1, chat_id: g.chat, kind: 'code', ref: t.userId, code, text: `🔐 Smena kodi: <b>${code}</b>`, sent: false });
  secEvent('tg_code_sent', 'info', `${userRec(t.userId)?.data.name}: smena kodi Telegram'ga yuborildi`, {}, t.userId);
  return { sent: true, to: g.name, resend_s: 60, expires_s: 600 };
};
const authTicket = (uid, data, mode, label, stage, ticket) => {
  const name = data.name || '';
  if (stage === 'tg_unlinked') return { ok: false, reason: 'tg_unlinked', user_id: uid, name };
  const t = ticket || { id: randomUUID(), userId: uid, mode, label };
  t.stage = stage;
  t.tries = 0;
  sec.tickets.set(t.id, t);
  if (stage === 'passkey') {
    t.challenge = randomBytes(32);
    return { ok: false, reason: 'need_passkey', ticket: t.id, user_id: uid, name,
      passkey: { challenge: b64u(t.challenge), credentials: (sec.passkeys.get(uid) || []).map(k => ({ id: k.id, rpId: k.rpId, label: k.label })), backup_left: 1, expires_s: 300 } };
  }
  return { ok: false, reason: 'need_tg_code', ticket: t.id, user_id: uid, name, telegram: sendCode(t) };
};
const authFinish = (uid, data, mode) => {
  if (mode === 'login') { sec.staff = uid; sec.staffUntil = Date.now() + 12 * 3600000; }
  sec.fails = 0;
  return {
    ok: true, user_id: uid, name: data.name || '', role: String(data.role || '').toLowerCase(),
    verifier: { pinHash: data.pinHash, pinLength: data.pinLength || 6, pinSetAt: data.pinSetAt || 0, twoFactor: data.twoFactor || null,
      twoFactorAt: data.twoFactorAt || 0, passkeys: sec.passkeys.get(uid) || [], tgUntil: sec.tgPass.get(uid) || 0 },
    device: deviceState()
  };
};
const failure = () => {
  sec.fails += 1;
  secEvent('auth_fail', 'info', 'Xato PIN yoki kod');
  if (sec.fails >= 5) {
    sec.lockedUntil = Date.now() + 30000;
    secEvent('auth_locked', 'alert', `${sec.fails} marta xato PIN/kod: qurilma 30 soniya bloklandi`);
  }
  return { ok: false, reason: 'wrong', attempts_left: Math.max(0, 5 - sec.fails), wait_s: sec.lockedUntil > Date.now() ? 30 : 0 };
};
const verifyPasskey = (key, ans, challenge) => {
  try {
    const cd = Buffer.from(ans.clientDataJSON, 'base64url');
    const ad = Buffer.from(ans.authenticatorData, 'base64url');
    const c = JSON.parse(cd.toString('utf8'));
    if (c.type !== 'webauthn.get' || c.challenge !== b64u(challenge)) return 'challenge';
    if (!createHash('sha256').update(key.rpId).digest().equals(ad.subarray(0, 32))) return 'rp';
    if ((ad[32] & 5) !== 5) return 'user_verification';
    const jwk = key.alg === -7 ? { kty: 'EC', crv: 'P-256', x: key.x, y: key.y } : { kty: 'RSA', n: key.n, e: key.e };
    const data = Buffer.concat([ad, createHash('sha256').update(cd).digest()]);
    return cryptoVerify('sha256', data, createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(ans.signature, 'base64url')) ? null : 'signature';
  } catch {
    return 'bad_answer';
  }
};
const discountCheck = (id, prev, data) => {
  const cfg = kv.get('pos_discount_limits')?.value;
  const amt = Math.round(Number(data.manualDiscount) || 0);
  if (!cfg || cfg.enabled !== true || amt <= 0) return;
  if (prev && Math.round(Number(prev.manualDiscount) || 0) === amt && JSON.stringify(prev.discountApprovedBy || null) === JSON.stringify(data.discountApprovedBy || null)) return;
  const base = (Number(data.subTotal) || 0) + (Number(data.serviceFeeAmount) || 0);
  const pct = base > 0 ? Math.round(amt * 10000 / base) / 100 : 100;
  const who = data.discountApprovedBy?.id || data.discountBy?.id || sec.staff;
  if (who && String(who) === ownerIdOf()) return;
  const u = who ? userRec(who) : null;
  const lim = cfg.roles?.[String(u?.data.role || '').toLowerCase()] || { percent: 0, sum: 0 };
  if ((typeof lim.percent === 'number' && pct > lim.percent + 0.01) || (typeof lim.sum === 'number' && amt > lim.sum)) {
    secEvent('discount_limit', 'alert', `Chegirma chegaradan oshdi: ${data.table || 'chek'}, -${amt.toLocaleString('ru-RU').replace(/\s/g, ' ')} so'm (${pct}%). ${u?.data.name || "noma'lum"}`,
      { order_id: id, amount: amt, percent: pct });
  }
};
Object.assign(rpc, {
  pos_device_hello: () => deviceState(),
  pos_push_records({ p_rows = [] }) {
    const changed = [];
    (Array.isArray(p_rows) ? p_rows : []).forEach(r => {
      const k = `${r.collection}\u0000${r.id}`;
      const prev = records.get(k);
      let data = r.data || {};
      if (r.collection === 'pos_users' && !r.deleted) {
        const pub = publicUser(r.id, data);
        if (JSON.stringify(pub) !== JSON.stringify(data)) changed.push({ collection: r.collection, id: r.id, data: pub });
        data = pub;
      }
      if (r.collection === 'pos_orders' && !r.deleted) discountCheck(String(r.id), prev && !prev.deleted ? prev.data : null, data);
      const ts = nowIso();
      const row = { ...r, id: String(r.id), data, created_at: prev?.created_at || ts, updated_at: ts };
      records.set(k, row);
      broadcast({ type: 'record', ...row });
    });
    return { ok: p_rows.length, rejected: [], changed };
  },
  pos_push_kv({ p_rows = [] }) {
    (Array.isArray(p_rows) ? p_rows : []).forEach(r => {
      const row = { ...r, updated_at: nowIso() };
      kv.set(r.key, row);
      broadcast({ type: 'kv', ...row });
    });
    return { ok: p_rows.length, rejected: [] };
  },
  pos_pin_check({ p_pin, p_code = null, p_mode = 'login', p_group = null, p_code_kind = 'totp', p_label = null }) {
    if (sec.lockedUntil > Date.now()) return { ok: false, reason: 'locked', wait_s: Math.ceil((sec.lockedUntil - Date.now()) / 1000) };
    const pin = String(p_pin || '').replace(/\D/g, '');
    const mgmt = (r) => ['admin', 'warehouse'].includes(String(r.data.role || '').toLowerCase());
    const u = live('pos_users').find(r => (!p_group || (p_group === 'management') === mgmt(r)) && pinMatches(r.data.pinHash, pin));
    if (!u) return failure();
    if (u.data.twoFactor?.secret) {
      if (!p_code) return { ok: false, reason: 'need_code', user_id: u.id, name: u.data.name };
      if (p_code_kind !== 'totp' || !totpOk(u.data.twoFactor.secret, p_code)) return { ...failure(), reason: 'bad_code' };
    }
    sec.fails = 0;
    const next = authNext(u.id, u.data, p_mode, null);
    if (next) return authTicket(u.id, u.data, p_mode, p_label, next, null);
    return authFinish(u.id, u.data, p_mode);
  },
  pos_auth_step({ p_ticket, p_kind, p_answer = null }) {
    if (sec.lockedUntil > Date.now()) return { ok: false, reason: 'locked', wait_s: Math.ceil((sec.lockedUntil - Date.now()) / 1000) };
    const t = sec.tickets.get(String(p_ticket));
    const u = t && userRec(t.userId);
    if (!t || !u || t.done) return { ok: false, reason: 'expired' };
    const left = Math.max(0, 4 - t.tries);
    const fail = (reason, detail) => {
      t.tries += 1;
      if (t.tries >= 5) t.done = true;
      return { ...failure(), reason: left === 0 ? 'expired' : reason, detail, tries_left: left };
    };
    if (t.stage === 'telegram') {
      if (p_kind === 'resend') {
        if (Date.now() - t.sentAt < 60000) return { ok: false, reason: 'wait', resend_s: Math.ceil((60000 - (Date.now() - t.sentAt)) / 1000) };
        return { ok: false, reason: 'need_tg_code', ticket: t.id, user_id: t.userId, name: u.data.name, telegram: sendCode(t) };
      }
      if (String(p_answer || '').replace(/\D/g, '') !== t.code) return fail('bad_code');
      sec.tgPass.set(t.userId, Date.now() + tgSettings().hours * 3600000);
    } else if (p_kind === 'backup') {
      if (String(p_answer || '').replace(/\D/g, '') !== '1234512345') return fail('bad_code');
      secEvent('passkey_backup', 'alert', `${u.data.name}: passkey o'rniga zaxira kod bilan kirildi`, {}, t.userId);
    } else {
      let ans = null;
      try { ans = JSON.parse(String(p_answer || '')); } catch { ans = null; }
      const key = (sec.passkeys.get(t.userId) || []).find(k => k.id === ans?.id);
      const err = key ? verifyPasskey(key, ans, t.challenge) : 'unknown_key';
      if (err) return fail('bad_passkey', err);
      key.lastUsedAt = Date.now();
    }
    sec.fails = 0;
    const next = authNext(t.userId, u.data, t.mode, t.stage);
    if (next) return authTicket(t.userId, u.data, t.mode, t.label, next, t);
    t.done = true;
    return authFinish(t.userId, u.data, t.mode);
  },
  pos_staff_logout() { sec.staff = null; return { ok: true, device: deviceState() }; },
  pos_pin_available: () => ({ ok: true, available: true }),
  pos_device_list: () => ({ ok: true, devices: [] }),
  pos_staff_tg_link({ p_user_id }) {
    if (!tgBot) return { ok: false, reason: 'no_bot' };
    const token = randomBytes(16).toString('hex');
    sec.tgLinks.set(token, String(p_user_id));
    return { ok: true, bot: tgBot, url: `https://t.me/${tgBot}?start=st_${token}`, expires_s: 900 };
  },
  pos_staff_tg_status({ p_user_id }) {
    const g = sec.staffTg.get(String(p_user_id));
    return { ok: true, linked: Boolean(g), tg_name: g?.name || null, linked_at: g?.at || null, bot: tgBot || null };
  },
  pos_staff_tg_unlink({ p_user_id }) {
    if (!sec.staffTg.delete(String(p_user_id))) return { ok: false, reason: 'not_found' };
    sec.tgPass.delete(String(p_user_id));
    refreshUser(p_user_id);
    secEvent('tg_unlinked', 'warn', `${userRec(p_user_id)?.data.name}: Telegram uzildi`);
    return { ok: true };
  },
  pos_passkey_begin({ p_rp_id, p_label = '' }) {
    const u = userRec(sec.staff);
    if (!u || String(u.data.role).toLowerCase() !== 'admin') return { ok: false, reason: 'admin_only' };
    const t = { id: randomUUID(), userId: u.id, stage: 'register', rpId: String(p_rp_id), label: String(p_label || ''), challenge: randomBytes(32) };
    sec.tickets.set(t.id, t);
    return { ok: true, ticket: t.id, challenge: b64u(t.challenge), rpId: t.rpId, userId: b64u(Buffer.from(`cafe-pos|${u.id}`)), name: u.data.name,
      exclude: (sec.passkeys.get(u.id) || []).map(k => k.id) };
  },
  pos_passkey_finish({ p_ticket, p_cred = {} }) {
    const t = sec.tickets.get(String(p_ticket));
    if (!t || t.stage !== 'register' || t.done) return { ok: false, reason: 'expired' };
    t.done = true;
    const cd = JSON.parse(Buffer.from(String(p_cred.clientDataJSON || ''), 'base64url').toString('utf8') || '{}');
    if (cd.type !== 'webauthn.create' || cd.challenge !== b64u(t.challenge)) return { ok: false, reason: 'challenge' };
    const list = sec.passkeys.get(t.userId) || [];
    const key = { id: p_cred.id, alg: p_cred.alg, rpId: t.rpId, label: t.label || 'Passkey', x: p_cred.x, y: p_cred.y, n: p_cred.n, e: p_cred.e, createdAt: Date.now(), lastUsedAt: null };
    sec.passkeys.set(t.userId, [...list, key]);
    refreshUser(t.userId);
    secEvent('passkey_added', 'info', `${userRec(t.userId)?.data.name}: passkey qo'shildi (${key.label})`);
    return { ok: true, passkeys: sec.passkeys.get(t.userId) };
  },
  pos_passkey_list: ({ p_user_id }) => ({ ok: true, passkeys: sec.passkeys.get(String(p_user_id)) || [] }),
  pos_passkey_remove({ p_user_id, p_id }) {
    const list = (sec.passkeys.get(String(p_user_id)) || []).filter(k => k.id !== p_id);
    sec.passkeys.set(String(p_user_id), list);
    refreshUser(p_user_id);
    secEvent('passkey_removed', 'warn', `${userRec(p_user_id)?.data.name}: passkey o'chirildi`);
    return { ok: true, passkeys: list };
  },
  pos_security_report({ p_from_ms = null, p_to_ms = null }) {
    const u = userRec(sec.staff);
    if (!u || String(u.id) !== ownerIdOf()) return { ok: false, reason: 'logs_right' };
    return { ok: true, events: sec.events.filter(e => (!p_from_ms || e.at >= p_from_ms) && (!p_to_ms || e.at <= p_to_ms)) };
  }
});
const linkStaffTelegram = (token, name) => {
  const uid = sec.tgLinks.get(String(token || ''));
  if (!uid) return { ok: false, reason: 'expired' };
  sec.tgLinks.delete(String(token));
  sec.staffTg.set(uid, { chat: 5000 + sec.staffTg.size, name: name || '@xodim', at: Date.now() });
  refreshUser(uid);
  secEvent('tg_linked', 'info', `${userRec(uid)?.data.name} Telegram'ga ulandi`, {}, uid);
  return { ok: true, user_id: uid };
};

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (req.method === 'OPTIONS') return send(res, 204, {});

  // --- sinov boshqaruvi ---
  if (url.pathname === '/__offline') {
    offline = Boolean((await readBody(req))?.on);
    if (offline) clients.forEach(c => c.destroy());
    return send(res, 200, { offline });
  }
  if (url.pathname === '/__state') {
    return send(res, 200, { records: [...records.values()], kv: [...kv.values()], offline, kiosks: [...kiosks.values()].map(kioskState),
      tgOutbox: sec.outbox, tgLinks: [...sec.tgLinks.keys()], events: sec.events });
  }
  if (url.pathname === '/__tg') {
    // Telegram bot taqlidi: bind - mijoz botda Start bosdi, confirm - "📱 Raqamimni yuborish" bosdi
    const b = (await readBody(req)) || {};
    if (b.action === 'staff') return send(res, 200, linkStaffTelegram(b.token, b.name));
    const s = phoneSessions.get(String(b.token || ''));
    if (!s || s.expiresAt <= Date.now()) return send(res, 200, { ok: false, reason: 'expired' });
    if (b.action === 'bind') s.status = s.status === 'verified' ? s.status : 'bound';
    if (b.action === 'confirm') {
      Object.assign(s, { status: 'verified', phone: `+${String(b.phone || '998901234567').replace(/\D/g, '')}`, name: String(b.name || ''),
        verifiedAt: Date.now(), expiresAt: Date.now() + 180 * 86400000 });
    }
    return send(res, 200, { ok: true, status: s.status });
  }
  if (url.pathname === '/functions/v1/telegram-bot') {
    if (url.searchParams.has('flush')) {
      const pending = sec.outbox.filter(m => !m.sent);
      pending.forEach(m => { m.sent = true; });
      return send(res, 200, { ok: true, sent: pending.length, failed: 0 });
    }
    if (!url.searchParams.has('setup')) return send(res, 404, { ok: false, message: 'Bu manzil Telegram bot uchun' });
    return send(res, 200, tgBot
      ? { ok: true, bot: tgBot, jwtOff: true, message: `✅ Bot ulandi: @${tgBot}. Mijoz telefoni Telegram orqali tasdiqlanadi.` }
      : { ok: false, error: 'no_token', message: "⛔ TELEGRAM_BOT_TOKEN siri qo'shilmagan: Edge Functions -> Secrets" });
  }
  if (url.pathname === '/__reset') {
    records = new Map(); kv = new Map(); offline = false; slowMs = 0; phoneSessions = new Map(); phoneRefs.clear(); kiosks = new Map(); resetSecurity();
    stats = { allFull: 0, allSince: 0 };
    return send(res, 200, { ok: true });
  }
  if (url.pathname === '/__slow') {
    slowMs = Math.max(0, Number((await readBody(req))?.ms) || 0);
    return send(res, 200, { slowMs });
  }
  if (url.pathname === '/__stats') {
    return send(res, 200, stats);
  }

  if (offline) return send(res, 503, { error: 'server offline' });
  if (slowMs && url.pathname !== '/events') await new Promise(r => setTimeout(r, slowMs));

  if (url.pathname === '/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*'
    });
    res.write(': ok\n\n');
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (url.pathname.startsWith('/rpc/') && req.method === 'POST') {
    const name = url.pathname.slice(5);
    const fn = rpc[name];
    if (!fn) return send(res, 404, { message: 'Funksiya topilmadi' });
    try {
      const body = (await readBody(req)) || {};
      if (process.env.FAKE_OLD_QR_SQL === '1' && 'p_ctx' in body) {
        const params = Object.keys(body).sort().join(', ');
        return send(res, 404, { code: 'PGRST202', message: `Could not find the function public.${name}(${params}) in the schema cache` });
      }
      return send(res, 200, fn(body));
    } catch (e) {
      return send(res, 400, { message: e.message, hint: e.hint || '' });
    }
  }
  if (url.pathname === '/auth' && req.method === 'POST') {
    const body = await readBody(req);
    return send(res, 200, { ok: body?.password === PASSWORD });
  }
  if (url.pathname === '/all') {
    const since = url.searchParams.get('since');
    if (since) stats.allSince += 1; else stats.allFull += 1;
    const f = r => !since || r.updated_at >= since;
    return send(res, 200, { records: [...records.values()].filter(f), kv: [...kv.values()].filter(f) });
  }
  if (url.pathname === '/records' && req.method === 'POST') {
    const rows = (await readBody(req)) || [];
    rows.forEach(r => {
      const k = `${r.collection}\u0000${r.id}`;
      const prev = records.get(k);
      const ts = nowIso();
      const row = { ...r, id: String(r.id), created_at: prev?.created_at || ts, updated_at: ts };
      records.set(k, row);
      broadcast({ type: 'record', ...row });
    });
    return send(res, 200, { ok: true });
  }
  if (url.pathname === '/kv' && req.method === 'POST') {
    const rows = (await readBody(req)) || [];
    rows.forEach(r => {
      const row = { ...r, updated_at: nowIso() };
      kv.set(r.key, row);
      broadcast({ type: 'kv', ...row });
    });
    return send(res, 200, { ok: true });
  }
  send(res, 404, { error: 'not found' });
}).listen(PORT, () => console.log(`Soxta sinxron server: http://localhost:${PORT}`));
