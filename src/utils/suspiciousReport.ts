// "Shubhali amallar" hisoboti (6-bosqich, 2-qadam): Statistika bo'limi va Telegramga (smena yopilganda + tugma bilan).
//
// Manbalar:
//  1. Server jurnali (supabase/security.sql -> pos_security_events, pos_security_report): xato PIN/kod va blok,
//     Telegram ulanmagan xodim, passkey o'rniga zaxira kod, yangi/bloklangan qurilma, ruxsatsiz o'zgartirish urinishi,
//     chegirma chegarasidan oshish, Ega/xavfsizlik sozlamasi o'zgarishi, boshqa xodimga yangi PIN, 2-bosqich o'chirilishi,
//     xodim/jurnal/cheklar o'chirilishi. Faqat Ega va "Jurnal" huquqli admin ko'radi.
//  2. Cheklar (har qurilmada bor): pre-chekdan keyin chegirma, chegaradan oshib tasdiqlangan chegirma, tayyor taomni chekdan
//     olib tashlash, bekor qilingan chek (pre-chek yoki tayyor taom bilan), mijozga pul qaytarish.
//  3. Smenalar: kassada kamomad. 4. Audit jurnali (shu qurilmada): PIN himoyasi o'chiq amal, zaxiradan tiklash va h.k.
// Server jurnali bo'lmasa (huquq yo'q / internet yo'q) - faqat 2-4 (server ham yozadigan hodisalar audit jurnalidan olinadi).

export type SuspiciousLevel = 'info' | 'warn' | 'alert';
export type SuspiciousCategory = 'login' | 'discount' | 'cancel' | 'money' | 'staff' | 'history' | 'device' | 'access';

export interface SuspiciousItem {
  id: string;
  at: number;
  level: SuspiciousLevel;
  category: SuspiciousCategory;
  title: string;
  who: string;
  device: string;
  amount: number;
  source: 'server' | 'order' | 'shift' | 'audit';
  /** Bir xil hodisalar yig'indisi (xato PIN) */
  count: number;
}

export interface ServerEventLike {
  id?: unknown;
  at?: unknown;
  kind?: unknown;
  level?: unknown;
  device?: unknown;
  staff?: unknown;
  subject?: unknown;
  details?: unknown;
}

export const CATEGORY_LABEL: Record<SuspiciousCategory, string> = {
  login: '🔐 Kirish',
  discount: '🏷 Chegirma',
  cancel: '🚫 Bekor qilish',
  money: '💸 Pul',
  staff: '👥 Xodim va huquqlar',
  history: '🗑 Tarix va jurnal',
  device: '📱 Qurilmalar',
  access: '⛔ Ruxsatsiz urinish'
};

export const LEVEL_ICON: Record<SuspiciousLevel, string> = { alert: '🚨', warn: '⚠️', info: 'ℹ️' };

type Dict = Record<string, unknown>;
const isObj = (x: unknown): x is Dict => x !== null && typeof x === 'object' && !Array.isArray(x);
const num = (x: unknown): number => {
  const n = Number(x);
  return Number.isFinite(n) ? n : 0;
};
const str = (x: unknown): string => (x === undefined || x === null ? '' : String(x));
const list = (x: unknown): Dict[] => (Array.isArray(x) ? x.filter(isObj) : []);
const money = (x: number): string => `${Math.round(x).toLocaleString('ru-RU').replace(/\s/g, ' ')} so'm`;

const CANCELLED_STATUS = 'Bekor qilindi'; // ORDER_STATUS.CANCELLED

// Server hodisalari: tur -> bo'lim (jurnalda faqat yozilib, hisobotga kirmaydiganlari - null)
const SERVER_KIND: Record<string, SuspiciousCategory | null> = {
  auth_fail: 'login',
  auth_locked: 'login',
  tg_unlinked_login: 'login',
  passkey_backup: 'login',
  tg_code_sent: null,
  device_pending: 'device',
  device_approved: 'device',
  device_revoked: 'device',
  kiosk_paired: 'device',
  write_rejected: 'access',
  discount_limit: 'discount',
  security_settings: 'staff',
  owner_changed: 'staff',
  pin_reset: 'staff',
  twofactor_off: 'staff',
  staff_deleted: 'staff',
  passkey_added: 'staff',
  passkey_removed: 'staff',
  tg_linked: 'staff',
  tg_unlinked: 'staff',
  audit_deleted: 'history',
  orders_deleted: 'history'
};

// Audit jurnali (shu qurilma): amal nomi -> bo'lim va daraja. server: true - server ham yozadi (jurnali bo'lsa takrorlanmaydi)
const AUDIT_RULES: { test: RegExp; category: SuspiciousCategory; level: SuspiciousLevel; server?: boolean }[] = [
  { test: /^⚠️ Ikkinchi bosqich: ko'p xato/u, category: 'login', level: 'alert' },
  { test: /^Zaxira kod ishlatildi/u, category: 'login', level: 'warn' },
  { test: /^Avtomat Ruxsat \(Himoya O'chiq\)/u, category: 'access', level: 'info' },
  { test: /^Zaxira tiklandi/u, category: 'history', level: 'alert' },
  { test: /^Ombor tarixi tozalandi/u, category: 'history', level: 'warn' },
  { test: /^Cheklar tarixi tozalandi/u, category: 'history', level: 'warn', server: true },
  { test: /^Egalik topshirildi/u, category: 'staff', level: 'alert', server: true },
  { test: /^Ikki bosqichli kirish o'chirildi/u, category: 'staff', level: 'warn', server: true },
  { test: /^Xodim o'chirildi/u, category: 'staff', level: 'warn', server: true },
  { test: /^Admin huquqlari o'zgardi/u, category: 'staff', level: 'info' },
  { test: /^PIN himoyasi o'zgardi/u, category: 'staff', level: 'info', server: true },
  { test: /^Ombordan mahsulot o'chirildi/u, category: 'history', level: 'info' },
  { test: /^Taom o'chirildi/u, category: 'history', level: 'info' }
];

/** Audit yozuvining vaqti: id boshidagi ms (App.addAuditLog: `${Date.now()}_...`), bo'lmasa sana matni */
export function auditTime(log: unknown): number {
  if (!isObj(log)) return 0;
  const m = /^(\d{12,14})(?:_|$)/.exec(str(log.id));
  if (m) return Number(m[1]);
  const t = Date.parse(str(log.date));
  return Number.isFinite(t) ? t : 0;
}

export interface CollectOptions {
  orders?: unknown;
  auditLogs?: unknown;
  shifts?: unknown;
  /** null - server jurnali yo'q (huquq yo'q yoki internet yo'q) */
  serverEvents?: readonly ServerEventLike[] | null;
  range?: { startMs: number; endMs: number } | null;
}

/** Davrdagi shubhali amallar (eng yangisi birinchi). Xato PIN/kod qurilma bo'yicha bitta qatorga yig'iladi */
export function collectSuspicious(opts: CollectOptions): SuspiciousItem[] {
  const range = opts.range || null;
  const inRange = (at: number) => at > 0 && (!range || (at >= range.startMs && at <= range.endMs));
  const out: SuspiciousItem[] = [];
  const hasServer = Array.isArray(opts.serverEvents);

  // 1. Server jurnali
  const failsByDevice = new Map<string, SuspiciousItem>();
  (opts.serverEvents || []).forEach(raw => {
    const kind = str(raw.kind);
    const category = SERVER_KIND[kind];
    const at = num(raw.at);
    if (!category || !inRange(at)) return;
    const level: SuspiciousLevel = raw.level === 'alert' || raw.level === 'warn' ? raw.level : 'info';
    const device = str(raw.device);
    const who = str(raw.staff);
    if (kind === 'auth_fail') {
      const key = device || '—';
      const g = failsByDevice.get(key);
      if (g) {
        g.count += 1;
        g.at = Math.max(g.at, at);
        g.title = `Xato PIN yoki kod: ${g.count} marta`;
        if (g.count >= 3) g.level = 'warn';
      } else {
        failsByDevice.set(key, {
          id: `srv_fail_${key}`, at, level: 'info', category, title: 'Xato PIN yoki kod: 1 marta',
          who: '', device, amount: 0, source: 'server', count: 1
        });
      }
      return;
    }
    const details = isObj(raw.details) ? raw.details : {};
    out.push({
      id: `srv_${str(raw.id) || at}`,
      at,
      level,
      category,
      title: str(raw.subject) || kind,
      who,
      device,
      amount: kind === 'discount_limit' ? num(details.amount) : 0,
      source: 'server',
      count: 1
    });
  });
  out.push(...failsByDevice.values());

  // 2. Cheklar
  (Array.isArray(opts.orders) ? opts.orders : []).filter(isObj).forEach(order => {
    const table = str(order.table) || 'Chek';
    const oid = str(order.id);
    const manual = Math.round(num(order.manualDiscount));
    const closedAt = num(order.closedAtMs);
    const base = num(order.subTotal) + num(order.serviceFeeAmount);
    const pct = base > 0 ? Math.round((manual * 1000) / base) / 10 : 0;
    const discountBy = isObj(order.discountBy) ? str(order.discountBy.name) : '';
    const cashier = discountBy || str(order.cashierName);
    if (manual > 0 && inRange(closedAt)) {
      if (order.isPreCheckPrinted) {
        out.push({
          id: `ord_pre_${oid}`, at: closedAt, level: 'warn', category: 'discount',
          title: `Pre-chekdan keyin chegirma: ${table}, -${money(manual)} (${pct}%)`,
          who: cashier, device: '', amount: manual, source: 'order', count: 1
        });
      }
      if (isObj(order.discountApprovedBy)) {
        out.push({
          id: `ord_appr_${oid}`, at: closedAt, level: 'info', category: 'discount',
          title: `Chegaradan oshgan chegirma tasdiqlandi: ${table}, -${money(manual)} (${pct}%), tasdiqladi: ${str(order.discountApprovedBy.name) || 'rahbar'}`,
          who: cashier, device: '', amount: manual, source: 'order', count: 1
        });
      }
    }

    const cancelled = str(order.status) === CANCELLED_STATUS;
    const cancelAt = num(order.cancelledAt);
    const voids = list(order.voids);
    if (cancelled && inRange(cancelAt)) {
      const cooked = voids.reduce((s, v) => s + Math.max(0, num(v.cookedQty)), 0);
      const amount = voids.reduce((s, v) => s + Math.max(0, num(v.qty)) * num(v.price), 0);
      if (order.isPreCheckPrinted || cooked > 0) {
        out.push({
          id: `ord_cancel_${oid}`, at: cancelAt, level: 'warn', category: 'cancel',
          title: `Chek bekor qilindi${order.isPreCheckPrinted ? ' (pre-chek chiqarilgan edi)' : ''}: ${table}` +
            `${cooked > 0 ? `, tayyor taom: ${cooked} pors` : ''}${str(order.cancelReason) ? `. Sabab: ${str(order.cancelReason)}` : ''}`,
          who: str(order.cancelledBy), device: '', amount: Math.round(amount), source: 'order', count: 1
        });
      }
    } else {
      voids.forEach((v, i) => {
        const at = num(v.at);
        const cooked = Math.max(0, num(v.cookedQty));
        if (cooked <= 0 || !inRange(at)) return;
        out.push({
          id: `ord_void_${oid}_${str(v.id) || i}`, at, level: 'warn', category: 'cancel',
          title: `Tayyor taom chekdan olib tashlandi: ${str(v.name) || 'Taom'} x${num(v.qty)} (${table})` +
            `${str(v.reason) ? `. Sabab: ${str(v.reason)}` : ''}`,
          who: str(v.by), device: '', amount: Math.round(num(v.qty) * num(v.price)), source: 'order', count: 1
        });
      });
    }

    list(order.refunds).forEach((r, i) => {
      const at = num(r.at);
      if (!inRange(at)) return;
      out.push({
        id: `ord_ref_${oid}_${str(r.id) || i}`, at, level: 'info', category: 'money',
        title: `Mijozga pul qaytarildi: ${money(num(r.amount))} (${str(r.method) || 'naqd'}), ${table}`,
        who: str(r.by), device: '', amount: Math.round(num(r.amount)), source: 'order', count: 1
      });
    });
  });

  // 3. Smenalar: kamomad
  list(opts.shifts).forEach(sh => {
    const at = num(sh.closedAt);
    const diff = num(sh.difference);
    if (diff >= 0 || !inRange(at)) return;
    out.push({
      id: `shift_${str(sh.id) || at}`, at, level: 'alert', category: 'money',
      title: `Kassada kamomad: ${money(Math.abs(diff))}`,
      who: str(sh.closedBy), device: '', amount: Math.abs(diff), source: 'shift', count: 1
    });
  });

  // 4. Audit jurnali (shu qurilmada)
  list(opts.auditLogs).forEach((log, i) => {
    const action = str(log.action);
    const rule = AUDIT_RULES.find(r => r.test.test(action));
    if (!rule || (rule.server && hasServer)) return;
    const at = auditTime(log);
    if (!inRange(at)) return;
    out.push({
      id: `aud_${str(log.id) || i}`, at, level: rule.level, category: rule.category,
      title: `${action}${str(log.details) ? `: ${str(log.details)}` : ''}`.slice(0, 240),
      who: str(log.userName), device: '', amount: 0, source: 'audit', count: 1
    });
  });

  return out.sort((a, b) => b.at - a.at);
}

export interface SuspiciousSummary {
  total: number;
  alerts: number;
  warns: number;
  infos: number;
  byCategory: { key: SuspiciousCategory; label: string; count: number; alerts: number }[];
  byStaff: { key: string; count: number; alerts: number }[];
}

export function summarizeSuspicious(items: readonly SuspiciousItem[]): SuspiciousSummary {
  const cat = new Map<SuspiciousCategory, { key: SuspiciousCategory; label: string; count: number; alerts: number }>();
  const staff = new Map<string, { key: string; count: number; alerts: number }>();
  items.forEach(it => {
    const c = cat.get(it.category) || { key: it.category, label: CATEGORY_LABEL[it.category], count: 0, alerts: 0 };
    c.count += it.count;
    if (it.level === 'alert') c.alerts += 1;
    cat.set(it.category, c);
    if (it.who && it.level !== 'info') {
      const s = staff.get(it.who) || { key: it.who, count: 0, alerts: 0 };
      s.count += it.count;
      if (it.level === 'alert') s.alerts += 1;
      staff.set(it.who, s);
    }
  });
  return {
    total: items.length,
    alerts: items.filter(i => i.level === 'alert').length,
    warns: items.filter(i => i.level === 'warn').length,
    infos: items.filter(i => i.level === 'info').length,
    byCategory: [...cat.values()].sort((a, b) => b.alerts - a.alerts || b.count - a.count),
    byStaff: [...staff.values()].sort((a, b) => b.alerts - a.alerts || b.count - a.count)
  };
}

const esc = (s: unknown): string => str(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const hhmm = (ms: number): string => {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

/** Telegram xabari (HTML qatorlari). Faqat xavfli va e'tibor talab qiladiganlar ro'yxati (15 tagacha), qolgani - soni */
export function suspiciousTelegramLines(items: readonly SuspiciousItem[], periodLabel: string, cafeName: string, opts: { serverIncluded?: boolean } = {}): string[] {
  const summary = summarizeSuspicious(items);
  const important = items.filter(i => i.level !== 'info');
  const head = [
    `${summary.alerts > 0 ? '🚨' : important.length > 0 ? '⚠️' : '✅'} <b>SHUBHALI AMALLAR</b> (${esc(cafeName)})`,
    `🗓 ${esc(periodLabel)}`
  ];
  if (important.length === 0) {
    return [...head, "Xavfli yoki e'tibor talab qiladigan amal yo'q" + (summary.infos ? ` (ma'lumot uchun: ${summary.infos})` : '') +
      (opts.serverIncluded === false ? '. ⚠️ Server jurnali qo\'shilmadi (Ega yoki "Jurnal" huquqi kerak).' : '')];
  }
  const shown = important.slice(0, 15);
  return [
    ...head,
    '━━━━━━━━━━━━━━━━━━',
    `🚨 Xavfli: <b>${summary.alerts}</b> • ⚠️ E'tibor: <b>${summary.warns}</b> • ℹ️ Ma'lumot: ${summary.infos}`,
    ...summary.byCategory.filter(c => c.count > 0).map(c => `${esc(c.label)}: ${c.count}${c.alerts ? ` (🚨 ${c.alerts})` : ''}`),
    summary.byStaff.length ? `<b>Xodimlar:</b> ${summary.byStaff.slice(0, 5).map(s => `${esc(s.key)} - ${s.count}`).join(', ')}` : '',
    '━━━━━━━━━━━━━━━━━━',
    ...shown.map(i => `${LEVEL_ICON[i.level]} ${hhmm(i.at)} ${esc(i.title.slice(0, 160))}` +
      `${i.who ? ` 👤 ${esc(i.who)}` : ''}${i.device ? ` 📱 ${esc(i.device)}` : ''}`),
    important.length > shown.length ? `... yana ${important.length - shown.length} ta (Statistika → "Shubhali amallar")` : '',
    opts.serverIncluded === false ? '⚠️ Server jurnali (xato PIN, qurilmalar) qo\'shilmadi: Ega yoki "Jurnal" huquqli admin yuborsin.' : ''
  ].filter(Boolean);
}
