// Xodim kirishi (Telegram kodi, passkey), chegirma chegarasi rol bo'yicha va shubhali amallar hisoboti
// (src/utils/staffSecurity.ts, discountLimits.ts, suspiciousReport.ts; server - supabase/security.sql 10-bo'lim).
import { describe, expect, it } from 'vitest';
import {
  normalizeStaffTgSettings, passkeyNeeded, telegramAppliesTo, telegramNeeded
} from '../src/utils/staffSecurity.ts';
import {
  checkDiscount, discountLimitFor, discountPercent, limitText, normalizeDiscountLimits, serializeDiscountLimits, withinLimit
} from '../src/utils/discountLimits.ts';
import {
  auditTime, collectSuspicious, summarizeSuspicious, suspiciousTelegramLines
} from '../src/utils/suspiciousReport.ts';

const NOW = 1_800_000_000_000;

describe('smena boshida Telegram kodi', () => {
  it('sozlama: standart va server bilan bir xil tozalash', () => {
    expect(normalizeStaffTgSettings(null)).toEqual({ enabled: false, roles: ['cashier', 'waiter', 'kitchen', 'warehouse', 'courier'], hours: 12, strict: false });
    expect(normalizeStaffTgSettings({ enabled: true, roles: ['waiter', 'boss', 'admin'], hours: 99, strict: true }))
      .toEqual({ enabled: true, roles: ['waiter', 'admin'], hours: 12, strict: true });
    expect(normalizeStaffTgSettings({ enabled: 'true', hours: 8 })).toMatchObject({ enabled: false, hours: 8 });
  });

  it('kod qachon kerak: rol, Telegram ulangan, smena muddati', () => {
    const s = normalizeStaffTgSettings({ enabled: true, roles: ['waiter'] });
    const ali = { role: 'waiter', telegramOn: true };
    expect(telegramAppliesTo(ali, s)).toBe(true);
    expect(telegramNeeded(ali, s, 0, NOW)).toBe(true);
    expect(telegramNeeded(ali, s, NOW + 1000, NOW)).toBe(false);
    expect(telegramNeeded({ role: 'waiter' }, s, 0, NOW)).toBe(false);
    expect(telegramNeeded({ role: 'waiter' }, { ...s, strict: true }, 0, NOW)).toBe(true);
    expect(telegramNeeded({ role: 'cashier', telegramOn: true }, s, 0, NOW)).toBe(false);
    expect(telegramNeeded(ali, { ...s, enabled: false }, 0, NOW)).toBe(false);
  });

  it('passkey: faqat admin va passkeyCount > 0', () => {
    expect(passkeyNeeded({ role: 'admin', passkeyCount: 1 })).toBe(true);
    expect(passkeyNeeded({ role: 'admin' })).toBe(false);
    expect(passkeyNeeded({ role: 'cashier', passkeyCount: 2 })).toBe(false);
  });
});

describe("chegirma chegarasi rol bo'yicha", () => {
  const cfg = normalizeDiscountLimits({ enabled: true, roles: { cashier: { percent: 10, sum: null }, admin: { percent: 30, sum: 200000 } } });

  it('sozlama: tozalash va saqlash ko\'rinishi', () => {
    expect(normalizeDiscountLimits(null)).toMatchObject({ enabled: false, roles: { cashier: { percent: 10, sum: null } } });
    expect(normalizeDiscountLimits({ enabled: true, roles: { cashier: { percent: 150, sum: -5 } } }).roles)
      .toEqual({ cashier: { percent: 100, sum: null } });
    expect(serializeDiscountLimits(cfg)).toEqual({ enabled: true, roles: { cashier: { percent: 10, sum: null }, admin: { percent: 30, sum: 200000 } } });
  });

  it('kimning chegarasi: Ega cheklovsiz, ro\'yxatda yo\'q rol - bera olmaydi, o\'chiq - cheklovsiz', () => {
    expect(discountLimitFor({ id: 1, role: 'admin' }, '1', cfg)).toBeNull();
    expect(discountLimitFor({ id: 2, role: 'admin' }, '1', cfg)).toEqual({ percent: 30, sum: 200000 });
    expect(discountLimitFor({ id: 3, role: 'waiter' }, '1', cfg)).toEqual({ percent: 0, sum: 0 });
    expect(discountLimitFor({ id: 3, role: 'cashier' }, '1', { ...cfg, enabled: false })).toBeNull();
  });

  it('server bilan bir xil: foiz (+0.01) va so\'m', () => {
    expect(discountPercent(10000, 100000)).toBe(10);
    expect(discountPercent(1, 0)).toBe(100);
    expect(withinLimit({ percent: 10, sum: null }, 10000, 100000)).toBe(true);
    expect(withinLimit({ percent: 10, sum: null }, 10010, 100000)).toBe(true);
    expect(withinLimit({ percent: 10, sum: null }, 10100, 100000)).toBe(false);
    expect(withinLimit({ percent: 30, sum: 200000 }, 250000, 1000000)).toBe(false);
    expect(withinLimit({ percent: 0, sum: 0 }, 0, 100)).toBe(true);
    expect(withinLimit(null, 999999, 1)).toBe(true);
  });

  it('kassir tekshiruvi va matn', () => {
    expect(checkDiscount({ id: 2, role: 'cashier' }, '1', cfg, 20000, 100000)).toEqual({ ok: false, percent: 20, limit: { percent: 10, sum: null } });
    expect(limitText({ percent: 10, sum: null })).toBe('10%gacha');
    expect(limitText({ percent: 30, sum: 200000 })).toBe("30% va 200 000 so'mgacha");
    expect(limitText({ percent: 0, sum: 0 })).toBe('chegirma bera olmaydi');
    expect(limitText(null)).toBe('cheklovsiz');
  });
});

describe('shubhali amallar hisoboti', () => {
  const range = { startMs: NOW - 3600_000, endMs: NOW + 3600_000 };
  const serverEvents = [
    { id: 1, at: NOW - 100, kind: 'auth_fail', level: 'info', device: 'Kassa' },
    { id: 2, at: NOW - 90, kind: 'auth_fail', level: 'info', device: 'Kassa' },
    { id: 3, at: NOW - 80, kind: 'auth_fail', level: 'info', device: 'Kassa' },
    { id: 4, at: NOW - 70, kind: 'auth_locked', level: 'alert', device: 'Kassa', subject: '5 marta xato PIN/kod: qurilma 30 soniya bloklandi' },
    { id: 5, at: NOW - 60, kind: 'discount_limit', level: 'alert', staff: 'Sardor', subject: 'Chegirma chegaradan oshdi: 6-Stol', details: { amount: 20000 } },
    { id: 6, at: NOW - 50, kind: 'tg_code_sent', level: 'info', subject: 'Ali: smena kodi' },
    { id: 7, at: NOW - 40, kind: 'staff_deleted', level: 'warn', subject: "Xodim o'chirildi: Vali" },
    { id: 8, at: NOW - 10 * 3600_000, kind: 'owner_changed', level: 'alert', subject: 'eski' }
  ];
  const orders = [
    { id: 'o1', table: '1-Stol', manualDiscount: 15000, subTotal: 100000, serviceFeeAmount: 0, closedAtMs: NOW - 500, isPreCheckPrinted: true, cashierName: 'Sardor' },
    { id: 'o2', table: '2-Stol', manualDiscount: 30000, subTotal: 90000, serviceFeeAmount: 10000, closedAtMs: NOW - 400, discountBy: { id: '2', name: 'Sardor' }, discountApprovedBy: { id: '5', name: 'Admin2' } },
    { id: 'o3', table: '3-Stol', status: 'Bekor qilindi', cancelledAt: NOW - 300, cancelledBy: 'Ali', cancelReason: 'Mijoz ketdi', voids: [{ qty: 2, price: 30000, cookedQty: 1 }] },
    { id: 'o4', table: '4-Stol', voids: [{ id: 'v1', name: 'Osh', qty: 1, price: 30000, cookedQty: 1, at: NOW - 200, by: 'Ali', reason: 'Xato' }, { id: 'v2', name: 'Choy', qty: 1, price: 5000, cookedQty: 0, at: NOW - 200, by: 'Ali' }],
      refunds: [{ id: 'r1', amount: 30000, method: 'Naqd', by: 'Sardor', at: NOW - 150 }] }
  ];
  const shifts = [{ id: 's1', closedAt: NOW - 50, difference: -12000, closedBy: 'Sardor' }, { id: 's2', closedAt: NOW - 40, difference: 500 }];
  const auditLogs = [
    { id: `${NOW - 30}_0.1`, action: "Avtomat Ruxsat (Himoya O'chiq)", details: 'Chekni bekor qilish', userName: 'Ali' },
    { id: `${NOW - 20}_0.2`, action: "Xodim o'chirildi", details: 'Vali (waiter)', userName: 'Admin' },
    { id: `${NOW - 10}_0.3`, action: 'Tizimga kirish', details: 'Ali', userName: 'Ali' }
  ];

  it('audit vaqti: id boshidagi ms yoki sana matni', () => {
    expect(auditTime({ id: `${NOW}_0.5` })).toBe(NOW);
    expect(auditTime({ id: 'x', date: '2027-01-15T10:00:00Z' })).toBe(Date.parse('2027-01-15T10:00:00Z'));
    expect(auditTime(null)).toBe(0);
  });

  it("server + cheklar + smena + jurnal: davr bo'yicha, xato PIN yig'iladi, takrorlanmaydi", () => {
    const items = collectSuspicious({ orders, auditLogs, shifts, serverEvents, range });
    const titles = items.map(i => i.title);
    expect(items.find(i => i.id === 'srv_fail_Kassa')).toMatchObject({ count: 3, level: 'warn', title: 'Xato PIN yoki kod: 3 marta' });
    expect(titles).toContain('5 marta xato PIN/kod: qurilma 30 soniya bloklandi');
    expect(items.find(i => i.title.startsWith('Chegirma chegaradan'))).toMatchObject({ level: 'alert', amount: 20000, who: 'Sardor' });
    expect(titles.some(t => t.includes('smena kodi'))).toBe(false);
    expect(titles).not.toContain('eski');
    expect(items.find(i => i.id === 'ord_pre_o1')).toMatchObject({ level: 'warn', title: "Pre-chekdan keyin chegirma: 1-Stol, -15 000 so'm (15%)" });
    expect(items.find(i => i.id === 'ord_appr_o2').title).toContain('tasdiqladi: Admin2');
    expect(items.find(i => i.id === 'ord_cancel_o3').title).toContain('tayyor taom: 1 pors');
    expect(items.filter(i => i.id.startsWith('ord_void_o4'))).toHaveLength(1);
    expect(items.find(i => i.id === 'ord_ref_o4_r1')).toMatchObject({ category: 'money', amount: 30000 });
    expect(items.find(i => i.id === 'shift_s1')).toMatchObject({ level: 'alert', amount: 12000 });
    expect(items.some(i => i.id === 'shift_s2')).toBe(false);
    // "Xodim o'chirildi" serverda ham bor: jurnal nusxasi qo'shilmaydi; "Tizimga kirish" - shubhali emas
    expect(items.filter(i => i.title.includes("o'chirildi: Vali"))).toHaveLength(1);
    expect(items.some(i => i.title.startsWith('Tizimga kirish'))).toBe(false);
    expect(items.some(i => i.title.startsWith('Avtomat Ruxsat'))).toBe(true);
    expect(items[0].at).toBeGreaterThanOrEqual(items[items.length - 1].at);
  });

  it("server jurnali yo'q - xodim o'chirilishi audit jurnalidan olinadi", () => {
    const items = collectSuspicious({ orders: [], auditLogs, shifts: [], serverEvents: null, range });
    expect(items.map(i => i.source)).toEqual(['audit', 'audit']);
  });

  it('xulosa va Telegram xabari', () => {
    const items = collectSuspicious({ orders, auditLogs, shifts, serverEvents, range });
    const sum = summarizeSuspicious(items);
    expect(sum.alerts).toBe(3);
    expect(sum.byStaff[0]).toMatchObject({ key: 'Sardor' });
    const lines = suspiciousTelegramLines(items, 'Smena', 'Kafe <1>');
    expect(lines[0]).toBe('🚨 <b>SHUBHALI AMALLAR</b> (Kafe &lt;1&gt;)');
    expect(lines.join('\n')).toContain("Kassada kamomad: 12 000 so'm");
    expect(lines.join('\n')).not.toContain('Mijozga pul qaytarildi');
    expect(lines.join('\n').length).toBeLessThan(4000);
    const quiet = suspiciousTelegramLines([], 'Bugun', 'Kafe', { serverIncluded: false });
    expect(quiet[0].startsWith('✅')).toBe(true);
    expect(quiet[2]).toContain('Server jurnali');
  });
});
