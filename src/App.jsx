import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';

// MAXSUS HOOK
import useSticky from './hooks/useSticky';
import { orderTotalsFields, getItemQty } from './utils/orderTotals';
import { ackNotices, appendKitchenItems, newKitchenLine, serveReadyLines } from './utils/kitchenFlow';

// KOMPONENTLAR
import LockScreen from './components/LockScreen';
import WaiterMode from './components/WaiterMode';
import CashierMode from './components/CashierMode';
import CustomerQRView from './components/CustomerQRView';
import KitchenMode from './components/KitchenMode';
import CourierMode from './components/CourierMode';
import AdminPanel from './components/AdminPanel';
import WarehouseMode from './components/WarehouseMode';
import ManagerOverrideModal from './components/ManagerOverrideModal';
import LoginStepModal from './components/LoginStepModal';
import StatsMode from './components/StatsMode';
import PrintReceiptModal from './components/PrintReceiptModal';
import CustomerMode from './components/CustomerMode';
import AutoLockControl from './components/AutoLockControl';
import SyncStatusBadge from './components/SyncStatusBadge';
import ServerSessionHint from './components/ServerSessionHint';
import QrRequestsPanel from './components/QrRequestsPanel';
import BookingsPanel from './components/BookingsPanel';
import WaiterCallsPanel from './components/WaiterCallsPanel';
import KitchenNoticesPanel from './components/KitchenNoticesPanel';
import SidebarLayout, { SidebarMenuButton } from './components/AppSidebar';
import { callRpc } from './sync/engine';
import { ensureServerLogin, onDeferredServerLogin, serverLogout } from './sync/staffAuth';
import { notify } from './utils/notify';
import { CLOSED_ORDER_STATUSES, DELIVERY_STATUS, ORDER_STATUS, TAKEAWAY_TABLE, isDeliveryOrder } from './constants/orderStatus';
import { getRoleMeta, getUserTitle } from './constants/roles';
import { newId } from './utils/ids';
import { nextTakeawayNo } from './utils/takeaway';
import { BOOKINGS_KEY, applyBookingAction, reservationFromBooking } from './utils/bookings';
import { cafeParts } from './utils/cafeTime';
import { getUpdateResume, setUpdateSession } from './pwa/update';
import { checkPin, migrateUserPins, pinLengthOf } from './utils/pinHash';
import { isNetworkError } from './sync/timeouts';
import {
  OWNER_KEY, canApproveOverride, canOpenAdminView, hasRight, isOwnerUser, resolveOwnerId, userIdOf
} from './utils/adminRights';
import {
  LEGACY_OVERRIDE_KEY, PIN_RULES, PIN_RULES_KEY, isPinRuleOn, resolvePinRules, withPinRules
} from './utils/pinRules';

const initialMenuItems = [
  { 
    id: 1, 
    name: "Osh (To'y oshi)", 
    category: 'Asosiy', 
    is_available: true, 
    variants: [
      { id: 'v1', name: '1 pors', price: 35000 },
      { id: 'v2', name: '0.7 pors', price: 28000 }
    ] 
  },
  { 
    id: 2, 
    name: 'Choy', 
    category: 'Ichimlik', 
    is_available: true, 
    variants: [
      { id: 'v3', name: 'Qora choy', price: 5000 },
      { id: 'v4', name: "Ko'k choy", price: 5000 },
      { id: 'v5', name: 'Limon choy', price: 12000 }
    ] 
  }
];

const initialCategories = ['Asosiy', 'Ichimlik', 'Shirinlik', 'Boshqalar'];
const initialTables = ['1-Stol', '2-Stol', '3-Stol', '4-Stol', '5-Stol', 'VIP-1', 'VIP-2', 'Olib ketish'];

// Birinchi ishga tushirish uchun. Admin kirgach almashtirishi kerak (ogohlantirish chiqadi).
const DEFAULT_ADMIN_PIN = '777777';

const initialUsers = [
  { id: 1, name: 'Admin', role: 'admin', pin: DEFAULT_ADMIN_PIN },
  { id: 2, name: 'Sardor', role: 'cashier', pin: '1111' },
  { id: 3, name: 'Ali', role: 'waiter', pin: '2222', canSeeSales: true },
  { id: 4, name: 'Oshpaz', role: 'kitchen', pin: '3333' },
  { id: 5, name: 'Omborchi', role: 'warehouse', pin: '444444' }
];

// Namuna PIN kodlar README'da ochiq yozilgan: ular bilan qolgan xodim haqida admin ogohlantiriladi.
// initialUsers dagi ochiq PIN'lar faqat birinchi ishga tushirish uchun: App ochilganda xeshga o'tadi.
const SAMPLE_PINS = [...new Set(initialUsers.map(u => u.pin))];

/** Namuna PIN bilan qolgan xodimlar (PIN xeshlangan: har bir xodim faqat o'z uzunligidagi namunalar bilan tekshiriladi) */
const findStaffWithSamplePin = (users) =>
  (Array.isArray(users) ? users : []).filter(u => {
    if (!u) return false;
    const len = pinLengthOf(u, 0);
    // pinSample - server belgisi (PIN xeshi faqat serverda bo'lsa)
    return u.pinSample === true || SAMPLE_PINS.some(p => (!len || p.length === len) && checkPin(u, p));
  });

export default function App() {
  // ==========================================
  // 1. ASOSIY STATE'LAR (Baza - LocalStorage Sync)
  // ==========================================
  const [cafeName, setCafeName] = useSticky('pos_cafe_name', 'Premium Cafe');
  const [serviceFee, setServiceFee] = useSticky('pos_service_fee', 10);
  const [isDarkMode, setIsDarkMode] = useSticky('pos_theme', true); // yangi qurilmada to'q (restoran uslubi)
  const [tables, setTables] = useSticky('pos_tables', initialTables);
  const [orders, setOrders] = useSticky('pos_orders', []);
  const [waiterCalls, setWaiterCalls] = useSticky('pos_calls', []);
  const [menuItems, setMenuItems] = useSticky('pos_menu', initialMenuItems);
  const [menuCategories, setMenuCategories] = useSticky('pos_categories', initialCategories);
  const [users, setUsers] = useSticky('pos_users', initialUsers);
  const [inventory, setInventory] = useSticky('pos_inventory', []);
  const [inventoryLogs, setInventoryLogs] = useSticky('pos_inv_logs', []);
  const [expenses, setExpenses] = useSticky('pos_expenses', []);
  const [customers, setCustomers] = useSticky('pos_customers', []);
  const [qrRequests, setQrRequests] = useSticky('pos_qr_requests', []);
  // Mijoz ilovasidan stol bronlari (supabase/app.sql) va ofitsiant stollar xaritasidagi bronlar (WaiterMode ham ishlatadi)
  const [bookings, setBookings] = useSticky(BOOKINGS_KEY, []);
  const [tableReservations, setTableReservations] = useSticky('pos_reservations', {});
  
  // Xavfsizlik va Nazorat Statelari
  const [auditLogs, setAuditLogs] = useSticky('pos_audit_logs', []);
  // Eski umumiy "Admin PIN himoyasi" tugmasi: endi har amal alohida (pos_pin_rules), bu kalit eski
  // versiyadagi qurilmalar uchun yangilanib turadi (src/utils/pinRules.ts)
  const [isOverrideEnabled, setIsOverrideEnabled] = useSticky(LEGACY_OVERRIDE_KEY, true);
  const [storedPinRules, setStoredPinRules] = useSticky(PIN_RULES_KEY, null);
  const pinRules = useMemo(() => resolvePinRules(storedPinRules, isOverrideEnabled), [storedPinRules, isOverrideEnabled]);
  // Ega (kafe egasi): uni hech kim o'zgartira olmaydi, adminlarga bo'limlarni u ochadi (src/utils/adminRights.ts)
  const [ownerRecord, setOwnerRecord] = useSticky(OWNER_KEY, null);
  const ownerId = useMemo(() => resolveOwnerId(users, ownerRecord), [users, ownerRecord]);

  // Routing va Sessiya Statelari
  // Dastur yangilangach (sahifa o'zi qayta yuklanganda) xodim o'sha ekranga PIN'siz qaytadi: src/pwa/update.js
  const [updateResume] = useState(() => getUpdateResume(users));
  const [currentUser, setCurrentUser] = useState(updateResume ? updateResume.user : null);
  const [view, setView] = useState(updateResume ? 'app' : 'login'); // 'login' | 'app' | 'guest_qr'
  const [guestTable, setGuestTable] = useState('1-Stol'); 
  // Mijoz ekrani qachon ochildi: shundan oldin ochilgan chek - boshqa mijozniki (band stol)
  const [guestStartedAt, setGuestStartedAt] = useState(0);
  const [adminActiveView, setAdminActiveView] = useState(updateResume?.adminView || 'admin'); // 'admin' | 'stats' | 'warehouse' | 'waiter' | 'cashier' | 'kitchen' | 'courier'
  
  const [overrideRequest, setOverrideRequest] = useState(null); 
  // Namuna PIN tekshiruvi xeshlash bilan sekinroq: faqat admin uchun va ekranni to'xtatmasdan
  const [samplePinStaff, setSamplePinStaff] = useState([]);
  const isAdminSession = currentUser?.role === 'admin' && view === 'app';
  useEffect(() => {
    if (!isAdminSession) return undefined;
    const t = setTimeout(() => setSamplePinStaff(findStaffWithSamplePin(users)), 50);
    return () => clearTimeout(t);
  }, [isAdminSession, users]);
  const [receiptToPrint, setReceiptToPrint] = useState(null);

  // Kirgan xodimning bazadagi eng so'nggi yozuvi: Ega boshqa qurilmada huquqini, rolini o'zgartirsa
  // yoki o'chirsa, shu ekranda darhol kuchga kiradi (oldin xodim chiqib ketguncha eski huquq qolardi)
  const liveUser = useMemo(() => {
    if (!currentUser) return null;
    const id = userIdOf(currentUser);
    return (Array.isArray(users) ? users : []).find(u => u && userIdOf(u) === id) || null;
  }, [users, currentUser]);
  const sessionUser = liveUser || currentUser;
  // Rahbar tasdig'ini bera oladiganlar: Ega va "tasdiqlash" huquqi bor adminlar
  const approverUsers = useMemo(
    () => (Array.isArray(users) ? users : []).filter(u => u && canApproveOverride(u, ownerId)),
    [users, ownerId]
  );

  // ==========================================
  // 2. AVTOMATIK XOTIRANI TUZATISH (SELF-HEALING)
  // ==========================================
  useEffect(() => {
    setUsers(prevUsers => {
      const safeUsers = Array.isArray(prevUsers) ? [...prevUsers] : [...initialUsers];
      let isUpdated = false;

      // 1. Agar xotirada Admin paroli 4 xonali (7777) bo'lib qolgan bo'lsa, 6 xonaliga (777777) o'zgartiramiz
      const adminIndex = safeUsers.findIndex(u => u.role === 'admin');
      if (adminIndex !== -1 && safeUsers[adminIndex].pin === '7777') {
        safeUsers[adminIndex] = { ...safeUsers[adminIndex], pin: DEFAULT_ADMIN_PIN };
        isUpdated = true;
      }

      // Omborchi o'chirilsa qayta qo'shilmaydi: avval u standart 444444 PIN bilan qaytib,
      // bulut orqali barcha qurilmalarga tarqalardi. Omborni admin ham ocha oladi.

      return isUpdated ? safeUsers : prevUsers;
    });
  }, [setUsers]);

  // PIN ochiq matnda saqlanmasin: eski ma'lumot (yoki eski versiyadagi qurilmadan kelgan xodim)
  // darhol xeshga o'tkaziladi va bulut orqali boshqa qurilmalarga ham tarqaladi (src/utils/pinHash.ts)
  useEffect(() => {
    const hasPlainPin = Array.isArray(users) &&
      users.some(u => u && (u.pin !== undefined || u.password !== undefined));
    if (hasPlainPin) setUsers(prev => migrateUserPins(Array.isArray(prev) ? prev : []));
  }, [users, setUsers]);

  // Yangi versiya chiqsa, kim ishlayotganini bilish uchun (yangilangach shu xodim o'z ekraniga qaytadi)
  useEffect(() => {
    setUpdateSession(currentUser && view === 'app'
      ? { userId: currentUser.id, role: currentUser.role, adminView: adminActiveView }
      : null);
  }, [currentUser, view, adminActiveView]);

  // Tungi rejim (Dark Mode) klassini HTML body'ga ulash
  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDarkMode]);

  // ==========================================
  // 3. GLOBAL XAVFSIZLIK VA AUDIT FUNKSIYALARI
  // ==========================================
  const addAuditLog = useCallback((action, details, specificUser = null) => {
    setAuditLogs(prev => {
      const safePrev = Array.isArray(prev) ? prev : [];
      const userToLog = specificUser || currentUser;
      return [
        {
          id: `${Date.now()}_${Math.random()}`,
          date: new Date().toLocaleString(),
          action,
          details,
          userName: userToLog?.name || "Noma'lum",
          role: userToLog?.role || 'guest'
        },
        ...safePrev
      ];
    });
  }, [currentUser, setAuditLogs]);

  // Rahbar (admin) tasdig'i. ruleKey - qaysi amal (src/utils/pinRules.ts): shu amal uchun PIN himoyasi
  // o'chiq bo'lsa so'ralmaydi. Bir amalda bir nechta sabab bo'lsa (chegirma + qarz) birinchi argument
  // [{ key, text }] ro'yxati. Tasdiqlash huquqi bor admin (va Ega) o'zi bajarganda PIN so'ralmaydi.
  // options.approverFilter(user) - kim tasdiqlay oladi (masalan, chegirma chegarasi yetadigan rahbar). Sababda
  // force: true bo'lsa PIN himoyasi qoidasidan qat'i nazar so'raladi (chegirma chegarasi - src/utils/discountLimits.ts).
  // Tasdiqlagan xodim callback ga beriladi (o'zi bajargan admin - sessionUser).
  const requireAdminOverride = (actionName, onSuccessCallback, ruleKey, options = {}) => {
    const isFnFirst = typeof actionName === 'function';
    const callback = isFnFirst ? actionName : onSuccessCallback;
    const run = (approver) => {
      if (typeof callback === 'function') callback(approver || null);
    };
    const approverFilter = typeof options?.approverFilter === 'function' ? options.approverFilter : null;
    const reasons = Array.isArray(actionName)
      ? actionName.filter(r => r && r.text).map(r => ({ key: r.key, text: String(r.text), force: r.force === true }))
      : [{ key: ruleKey, text: isFnFirst ? 'Tasdiqlangan amal' : String(actionName || 'Tasdiqlangan amal') }];
    const active = reasons.filter(r => r.force || isPinRuleOn(pinRules, r.key));

    if (active.length === 0) {
      // Avval umumiy tugma bilan himoyalangan amal: jurnalda qoladi (yangi amallar o'z yozuvini qiladi)
      const wasProtected = reasons.some(r => PIN_RULES.find(rule => rule.key === r.key)?.legacy ?? true);
      if (wasProtected) addAuditLog("Avtomat Ruxsat (Himoya O'chiq)", reasons.map(r => r.text).join(' • '));
      run();
      return;
    }

    const label = active.map(r => r.text).join(' • ');
    if (canApproveOverride(sessionUser, ownerId) && (!approverFilter || approverFilter(sessionUser))) {
      addAuditLog("Admin Ruxsati Avtomat", label);
      run(sessionUser);
      return;
    }

    setOverrideRequest({
      actionName: label,
      approverFilter,
      onSuccess: (adminUser) => {
        addAuditLog(
          "Admin Ruxsat Berdi",
          `${label} (Ruxsat beruvchi: ${adminUser?.name || 'Admin'})`,
          adminUser
        );
        setOverrideRequest(null);
        run(adminUser);
      }
    });
  };

  // Faqat Ega bajaradigan amal (egalikni topshirish, zaxiradan tiklash, zavod holati, jurnalni tozalash):
  // kirgan xodim Ega bo'lishi va Ega PIN'ini (2-bosqich yoqilgan bo'lsa kodni ham) qayta kiritishi kerak
  const requireOwnerConfirm = (actionName, onSuccessCallback) => {
    const label = String(actionName || "Ega tasdig'i");
    if (!isOwnerUser(sessionUser, ownerId)) {
      notify('⛔️ Bu amalni faqat Ega bajara oladi.', 'error');
      return;
    }
    setOverrideRequest({
      actionName: label,
      ownerOnly: true,
      onSuccess: (confirmedUser) => {
        setOverrideRequest(null);
        if (!isOwnerUser(confirmedUser, ownerId)) return;
        addAuditLog('Ega tasdiqladi', label, confirmedUser);
        if (typeof onSuccessCallback === 'function') onSuccessCallback();
      }
    });
  };

  // PIN himoyasi qoidalarini o'zgartirish: faqat Ega yoki "PIN himoyasini boshqarish" huquqi bor admin
  const handleChangePinRules = (changes) => {
    if (!hasRight(sessionUser, ownerId, 'pinRules')) {
      notify("⛔️ PIN himoyasini faqat Ega yoki u ruxsat bergan admin o'zgartiradi.", 'error');
      return;
    }
    const next = withPinRules(pinRules, changes || {});
    const changed = PIN_RULES.filter(r => next[r.key] !== pinRules[r.key]);
    if (changed.length === 0) return;
    setStoredPinRules(next);
    // Eski versiyadagi qurilmalar umumiy tugmani o'qiydi: kamida bitta amal himoyalangan bo'lsa - yoqiq
    setIsOverrideEnabled(PIN_RULES.some(r => next[r.key]));
    addAuditLog(
      "PIN himoyasi o'zgardi",
      changed.map(r => `${r.label}: ${next[r.key] ? "PIN so'raladi" : "PIN so'ralmaydi"}`).join(' • ')
    );
  };

  // ==========================================
  // 4. KIRISH VA CHIQISH (AUTH & QR MENU)
  // ==========================================
  // Serverda PIN boshqa (boshqa qurilmada o'zgartirilgan): shu qurilmadagi eski PIN bilan ishlanmasin
  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;
  // Internetsiz kirgan xodimdan internet qaytgach smena kodi (Telegram) yoki passkey so'raladi: { step, userName }
  const [serverStep, setServerStep] = useState(null);
  const handleServerLoginResult = useCallback((outcome, userId) => {
    const result = outcome?.result;
    const active = currentUserRef.current;
    const isActive = Boolean(active) && String(active.id) === String(userId);
    if (result === 'wrong') {
      if (!isActive) return;
      notify("⛔️ PIN-kodingiz boshqa qurilmada o'zgartirilgan: yangi PIN bilan qayta kiring.", 'error');
      setCurrentUser(null);
      setView('login');
    } else if (result === 'denied') {
      if (!isActive) return;
      notify(outcome.message || "⛔️ Server kirishni rad etdi: qayta kiring.", 'error');
      setCurrentUser(null);
      setView('login');
    } else if (result === 'step' && outcome.step) {
      if (isActive) setServerStep({ step: outcome.step, userName: active.name });
    } else if (result === 'code') {
      notify("🔐 Server ikki bosqichli kodni qabul qilmadi: to'liq ma'lumot uchun chiqib, qayta kiring.", 'warning');
    }
  }, []);

  // Internet qaytgach serverga bildirilgan kirish natijasi (src/sync/staffAuth.ts)
  useEffect(() => {
    onDeferredServerLogin((outcome, args) => handleServerLoginResult(outcome, args.userId));
    return () => onDeferredServerLogin(null);
  }, [handleServerLoginResult]);

  // auth: { pin, group, code, codeKind, serverVerified } - kirish oynasi, avto-qulf (src/sync/staffAuth.ts).
  // Qurilmada tekshirilgan kirish serverga orqa fonda bildiriladi: server xodimning ruxsatiga mos
  // ma'lumotni beradi va o'zgarishlarini qabul qiladi
  const handleLogin = (user, auth) => {
    setCurrentUser(user);
    if (user.role === 'admin') {
      setAdminActiveView('admin');
    }
    setView('app');
    addAuditLog("Tizimga kirish", `${user.name} (${user.role}) tizimga kirdi`, user);
    if (auth?.pin && !auth.serverVerified) {
      ensureServerLogin({
        userId: String(user.id),
        pin: auth.pin,
        group: auth.group ?? null,
        code: auth.code || null,
        codeKind: auth.codeKind || 'totp'
      }).then(outcome => handleServerLoginResult(outcome, user.id)).catch(() => {});
    }
  };

  const handleLogout = () => {
    if (currentUser) {
      addAuditLog("Tizimdan chiqish", `${currentUser.name} tizimdan chiqdi`);
    }
    // Server qurilmani umumiy ruxsatga qaytaradi: xodimning maxfiy ma'lumoti qurilmadan o'chadi
    serverLogout();
    setCurrentUser(null);
    setView('login');
  };

  // Xodim boshqa qurilmada o'chirilsa - shu ekrandan ham chiqadi (oldin chiqib ketguncha ishlayverardi);
  // roli, ismi yoki huquqlari o'zgarsa - darhol yangisi bilan ishlaydi
  useEffect(() => {
    if (view !== 'app' || !currentUser) return undefined;
    if (liveUser) {
      if (liveUser !== currentUser && JSON.stringify(liveUser) !== JSON.stringify(currentUser)) {
        setCurrentUser(liveUser);
      }
      return undefined;
    }
    if (!Array.isArray(users) || users.length === 0) return undefined;
    const t = setTimeout(() => {
      addAuditLog('Tizimdan chiqarildi', `${currentUser.name || 'Xodim'}: profili o'chirilgan`, currentUser);
      notify("⛔️ Profilingiz o'chirildi: tizimdan chiqdingiz.", 'error');
      setCurrentUser(null);
      setView('login');
    }, 1500);
    return () => clearTimeout(t);
  }, [view, currentUser, liveUser, users, addAuditLog]);

  // Ega admindan bo'limni yopsa, u o'sha ekranda qolmaydi
  useEffect(() => {
    if (view === 'app' && currentUser?.role === 'admin' && !canOpenAdminView(sessionUser, ownerId, adminActiveView)) {
      setAdminActiveView('admin');
    }
  }, [view, currentUser, sessionUser, ownerId, adminActiveView]);

  // Stolda to'lanmagan chek bormi (stol band). "Olib ketish" band bo'lmaydi: har buyurtma alohida chek
  const findOpenTableOrder = (tableName) =>
    tableName === TAKEAWAY_TABLE
      ? null
      : (Array.isArray(orders) ? orders : []).find(
        o => o && o.table === tableName && !CLOSED_ORDER_STATUSES.includes(o.status)
      ) || null;

  // LockScreen dagi "Bo'sh stollar ro'yxati" modalidan tanlangan stolni ochish.
  // Mijoz ekranida faqat BO'SH stol ochiladi: band stolga (boshqa mijozning chekiga) faqat
  // o'sha stoldagi QR kodni telefon bilan skaner qilib buyurtma beriladi.
  const handleGuestLogin = (selectedTableName) => {
    const targetTable = typeof selectedTableName === 'string' && selectedTableName.trim() !== ''
      ? selectedTableName
      : '1-Stol';
    if (findOpenTableOrder(targetTable)) {
      notify(`🔒 ${targetTable} band. Shu stolda o'tirgan bo'lsangiz, stoldagi QR kodni telefoningiz bilan skaner qiling.`, 'error');
      return;
    }
    setGuestTable(targetTable);
    setGuestStartedAt(Date.now());
    setView('guest_qr');
  };

  // Ofitsiant ekranidan QR kod tugmasi bosilganda
  const handleShowQrTable = (tableName) => {
    setGuestTable(tableName || '1-Stol');
    setGuestStartedAt(Date.now());
    setView('guest_qr');
  };

  // Mijoz ekranidan buyurtma: stol shu ekran ochilgandan keyin boshqa mijozga band bo'lib qolgan
  // bo'lsa, buyurtma o'tmaydi (o'zi ochgan chekka qo'shimcha buyurtma bera oladi)
  const handleGuestOrderSubmit = (cartItems, tbl) => {
    const targetTable = tbl || guestTable;
    const openOrder = findOpenTableOrder(targetTable);
    if (openOrder && Number(openOrder.createdAt || 0) < guestStartedAt) {
      return {
        ok: false,
        error: `${targetTable} band. Shu stolda o'tirgan bo'lsangiz, stoldagi QR kodni telefoningiz bilan skaner qiling yoki ofitsiantni chaqiring.`
      };
    }
    handleOrderSubmit(targetTable, cartItems);
    return { ok: true };
  };

  // ==========================================
  // 5. BUYURTMALAR (QR-menyu uchun)
  // ==========================================
  // Ombor bu yerda AYIRILMAYDI: yagona joy - kassada to'lov (CashierMode). (B1)
  // Ofitsiant buyurtmalari WaiterMode.handleSubmitOrder orqali yoziladi.
  // Qaytaradi: taom qo'shilgan chekning id si (yangi yoki dozakaz), bo'sh savatda null.
  // extra (QR/ilova so'rovi): yangi chekka qo'shimcha maydonlar (orderType, qrCustomer, appOrder);
  // dozakazda faqat qrCustomer (chekda hali bo'lmasa)
  const handleOrderSubmit = (arg1, arg2, extra = null) => {
    let targetTable = guestTable || '1-Stol';
    let incomingItems = [];

    if (Array.isArray(arg1)) {
      incomingItems = arg1;
      if (typeof arg2 === 'string' && arg2.trim() !== '') {
        targetTable = arg2;
      }
    } else if (typeof arg1 === 'string') {
      targetTable = arg1;
      incomingItems = Array.isArray(arg2) ? arg2 : [];
    } else if (arg1 && typeof arg1 === 'object' && Array.isArray(arg1.items)) {
      targetTable = arg1.table || targetTable;
      incomingItems = arg1.items;
    }

    const nowMs = Date.now();
    // Oshxonaga ketadigan qatorlar (taom darajasidagi holat bilan: src/utils/kitchenFlow.ts)
    const normalizedItems = incomingItems
      .filter(item => item && typeof item === 'object')
      .map(item => newKitchenLine(item, getItemQty(item) || 1, nowMs));
    if (normalizedItems.length === 0) return null;

    const nowTime = new Date(nowMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    let targetOrderId = null; // useSticky yangilanishni darhol (sinxron) bajaradi

    setOrders(prevOrders => {
      const safeOrders = Array.isArray(prevOrders) ? prevOrders : [];

      const existingOrderIndex = safeOrders.findIndex(
        o => o && o.table === targetTable && !CLOSED_ORDER_STATUSES.includes(o.status)
      );

      if (existingOrderIndex !== -1 && targetTable !== 'Olib ketish') {
        const updatedOrders = [...safeOrders];
        const existingOrder = updatedOrders[existingOrderIndex];
        targetOrderId = existingOrder.id;
        // Dozakaz (B3): eski taomlar qayta pishirilmaydi, oshxona faqat yangi porsiyalarni ko'radi;
        // tayyor/berilgan belgilar saqlanadi, chek oshxonadan o'tgan bo'lsa yana 'Yangi' bo'ladi
        updatedOrders[existingOrderIndex] = {
          ...appendKitchenItems(
            { ...existingOrder, serviceFee: existingOrder.serviceFee ?? serviceFee },
            normalizedItems,
            nowMs
          ),
          ...(extra?.qrCustomer && !existingOrder.qrCustomer ? { qrCustomer: extra.qrCustomer } : {}),
          updatedAt: nowTime
        };

        return updatedOrders;
      }

      const newOrder = {
        id: newId(),
        createdAt: nowMs,
        table: targetTable,
        waiter: currentUser?.name || 'QR-Menyu (Mijoz)',
        items: normalizedItems,
        status: ORDER_STATUS.NEW,
        time: nowTime,
        date: new Date(nowMs).toLocaleDateString(),
        // Olib ketish: kunlik raqam ("Olib ketish #3"), bir vaqtda bir nechta ochiq chek
        ...(targetTable === TAKEAWAY_TABLE ? { takeawayNo: nextTakeawayNo(safeOrders, nowMs) } : {}),
        ...(extra && typeof extra === 'object' ? extra : {})
      };
      targetOrderId = newOrder.id;

      return [{ ...newOrder, ...orderTotalsFields(newOrder, normalizedItems, serviceFee) }, ...safeOrders];
    });

    addAuditLog(
      "Buyurtma yaratildi",
      `${targetTable}: ${normalizedItems.map(it => `${it.quantity}× ${it.name || 'Taom'}`).join(', ')}`
    );
    return targetOrderId;
  };

  // ==========================================
  // 6. MIJOZ TELEFONIDAN QR-BUYURTMA SO'ROVLARI (supabase/qr.sql)
  // ==========================================
  // So'rov serverda atomik tarzda "olinadi": ikki xodim bir vaqtda bossa, buyurtma ikki marta tushmaydi
  const handleQrRequest = async (req, status) => {
    if (!req || req.status !== 'pending') return;
    let res;
    try {
      res = await callRpc('qr_claim_request', { p_id: req.id, p_status: status, p_by: currentUser?.name || '' });
    } catch (e) {
      notify(isNetworkError(e)
        ? "📴 Internet yo'q yoki juda sekin: QR-buyurtmani qabul qilish uchun internet kerak. Birozdan keyin qayta bosing."
        : `❌ So'rovni qayta ishlab bo'lmadi: ${e.message}`);
      return;
    }
    if (!res?.ok) {
      notify("⚠️ Bu so'rovni boshqa xodim allaqachon ko'rib chiqqan");
      return;
    }
    const handledAt = Date.now();
    // Qabul qilinsa, so'rovga chek id si yoziladi: mijoz telefoni chek holatini (tayyor, to'landi)
    // shu bo'yicha ko'radi (supabase/qr.sql -> qr_request_status). Chek to'langach telefondagi
    // "Buyurtmalarim" dan o'chadi. Har taomning chekdagi qator kaliti (lineIds, so'rov tartibida) ham
    // yoziladi: telefon har bir taomni alohida ko'radi (tayyor, berildi, oshxona rad etdi)
    const reqItems = (Array.isArray(req.items) ? req.items : [])
      .filter(it => it && typeof it === 'object')
      .map(it => ({ ...it, cartItemId: newId('ci_') }));
    // Raqami Telegram orqali tasdiqlangan mijoz (phone.sql): chekka ism, yashirin raqam va ref yoziladi -
    // kassa to'lovda bonusni shu mijozga yozadi (to'liq raqamni kassir serverdan oladi: app_customer_phone).
    // Mijoz ilovasidan (source 'app') - olib ketish buyurtmasi: olib ketish vaqti va izoh chekda
    const cust = req.customer && typeof req.customer === 'object' && req.customer.verified === 'telegram' ? req.customer : null;
    const isAppOrder = req.source === 'app';
    const extra = {
      ...(cust ? { qrCustomer: {
        name: String(cust.name || '').slice(0, 64),
        phoneMasked: String(cust.phoneMasked || '').slice(0, 30),
        ref: typeof cust.ref === 'string' ? cust.ref.slice(0, 64) : ''
      } } : {}),
      ...(isAppOrder ? {
        orderType: 'takeaway',
        appOrder: {
          requestId: String(req.id),
          pickupAsap: req.pickup?.asap !== false,
          pickupAt: Number(req.pickup?.at) || null,
          pickupTime: typeof req.pickup?.time === 'string' ? req.pickup.time.slice(0, 5) : '',
          note: String(req.note || '').slice(0, 300)
        }
      } : {})
    };
    const orderId = status === 'accepted' ? handleOrderSubmit(req.table, reqItems, extra) : null;
    const lineIds = orderId ? reqItems.map(it => it.cartItemId) : [];

    // Bajarilgan eski so'rovlarni ro'yxatdan tozalaymiz (1 kundan eski)
    setQrRequests(prev => (Array.isArray(prev) ? prev : [])
      .map(r => (r && r.id === req.id
        ? { ...r, status, handledBy: currentUser?.name || '', handledAt, ...(orderId ? { orderId: String(orderId), lineIds } : {}) }
        : r))
      .filter(r => r && (r.status === 'pending' || handledAt - Number(r.createdAt || handledAt) < 86400000)));

    if (status === 'accepted') {
      notify(isAppOrder
        ? `✅ Ilova buyurtmasi (olib ketish${extra.appOrder.pickupTime && !extra.appOrder.pickupAsap ? `, ${extra.appOrder.pickupTime}` : ''}) oshxonaga yuborildi`
        : `✅ ${req.table}: QR-buyurtma oshxonaga yuborildi`);
    } else {
      addAuditLog(isAppOrder ? 'Ilova buyurtmasi rad etildi' : "QR-buyurtma rad etildi", `${req.table}: ${(req.items || []).length} xil taom`);
    }
  };

  // ==========================================
  // 6b. MIJOZ ILOVASIDAN STOL BRONLARI (pos_bookings, supabase/app.sql)
  // ==========================================
  // Bron eng so'nggi holatidan o'zgartiriladi (mijoz shu orada bekor qilgan bo'lsa - yozilmaydi).
  // Bugungi tasdiqlangan bron stol bilan - ofitsiant stollar xaritasiga ham (pos_reservations)
  const placeBookingOnMap = (b) => {
    const rec = reservationFromBooking(b);
    if (!rec) return false;
    let placed = false;
    setTableReservations(prev => {
      const cur = prev && typeof prev === 'object' ? prev : {};
      const existing = cur[b.table];
      if (existing && existing.bookingId !== b.id) return cur; // stolda boshqa bron bor
      placed = true;
      return { ...cur, [b.table]: rec };
    });
    if (!placed) notify(`⚠️ ${b.table} da boshqa bron bor: xaritaga qo'yilmadi`);
    return placed;
  };
  const removeBookingFromMap = (b) => {
    setTableReservations(prev => {
      const cur = prev && typeof prev === 'object' ? prev : {};
      const key = Object.keys(cur).find(k => cur[k]?.bookingId === b.id);
      if (!key) return cur;
      const next = { ...cur };
      delete next[key];
      return next;
    });
  };
  const handleBookingAction = (booking, action, opts = {}) => {
    if (!booking?.id) return;
    let applied = null;
    setBookings(prev => (Array.isArray(prev) ? prev : []).map(b => {
      if (!b || b.id !== booking.id) return b;
      const next = applyBookingAction(b, action, { by: currentUser?.name || '', ...opts });
      if (next) applied = next;
      return next || b;
    }));
    if (!applied) {
      notify("⚠️ Bron holati o'zgargan (mijoz bekor qilgan bo'lishi mumkin)");
      return;
    }
    removeBookingFromMap(booking);
    const today = cafeParts(Date.now()).date;
    if (applied.status === 'confirmed' && applied.table && cafeParts(Number(applied.at)).date === today) placeBookingOnMap(applied);
    const label = { confirm: 'Bron tasdiqlandi', reject: 'Bron rad etildi', arrived: 'Bron: mehmon keldi', no_show: 'Bron: mehmon kelmadi', cancel: 'Bron bekor qilindi' }[action] || 'Bron';
    addAuditLog(label, `${applied.date} ${applied.time}, ${applied.guests} kishi${applied.table ? `, ${applied.table}` : ''} • ${applied.customer?.name || 'Mijoz'} ${applied.customer?.phoneMasked || ''}${applied.reply ? ` • ${applied.reply}` : ''}`);
  };

  // ==========================================
  // 7. OFITSIANT CHAQIRUVI (BELL / QO'NG'IROQCHA)
  // ==========================================
  const handleCallWaiter = (tableNameFromChild) => {
    const targetTable = typeof tableNameFromChild === 'string' && tableNameFromChild.trim() !== ''
      ? tableNameFromChild
      : (guestTable || '1-Stol');

    setWaiterCalls(prev => {
      const safePrev = Array.isArray(prev) ? prev : [];
      const alreadyExists = safePrev.some(
        c => (typeof c === 'object' ? c.table === targetTable : c === targetTable)
      );
      if (alreadyExists) return safePrev;

      return [
        ...safePrev,
        {
          id: newId('call_'),
          table: targetTable,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          createdAt: Date.now()
        }
      ];
    });
  };

  // Chaqiruvga javob berildi: shu stolning barcha chaqiruvlari (telefondan va eski usuldagi
  // buyurtma belgisi hasCall) o'chadi, bulut orqali boshqa xodimlar ekranidan ham
  const handleClearCall = (callIdOrTable) => {
    const safeCalls = Array.isArray(waiterCalls) ? waiterCalls : [];
    const matched = safeCalls.find(c => c?.id === callIdOrTable);
    const tableName = matched ? matched.table : callIdOrTable;

    setWaiterCalls(prev => {
      const safePrev = Array.isArray(prev) ? prev : [];
      const next = safePrev.filter(
        c => c?.id !== callIdOrTable && c?.table !== tableName && c !== tableName
      );
      return next.length === safePrev.length ? safePrev : next;
    });

    if ((Array.isArray(orders) ? orders : []).some(o => o && o.table === tableName && o.hasCall)) {
      setOrders(prev => (Array.isArray(prev) ? prev : []).map(o =>
        o && o.table === tableName && o.hasCall ? { ...o, hasCall: false } : o
      ));
    }
  };

  // Oshxona xabari (rad etilgan taom yoki to'langan chek tayyor) ko'rildi: barcha qurilmalarda yopiladi
  const handleAckKitchenNotice = (notice) => {
    if (!notice?.orderId) return;
    const by = currentUser?.name || '';
    const now = Date.now();
    setOrders(prev => (Array.isArray(prev) ? prev : []).map(o => {
      if (!o || String(o.id) !== String(notice.orderId)) return o;
      if (notice.kind === 'ready') return ackNotices(serveReadyLines(o, now).order, 'ready', by, now);
      return ackNotices(o, 'rejections', by, now);
    }));
  };

  // ==========================================
  // 8. EKRANLARNI YO'NALTIRISH (ROUTING)
  // ==========================================

  // A) MIJOZ QR-MENYU REJIMI
  if (view === 'guest_qr') {
    return (
      <CustomerQRView
        cafeName={cafeName}
        table={guestTable}
        menuItems={menuItems}
        menuCategories={menuCategories}
        orders={orders}
        serviceFee={serviceFee}
        isDarkMode={isDarkMode}
        onSubmitOrder={handleGuestOrderSubmit}
        onCallWaiter={(tbl) => handleCallWaiter(tbl || guestTable)}
        onExitGuest={() => setView('login')}
      />
    );
  }

  // B) QULF EKRANI (LOGIN REJIMI)
  if (view === 'login' || !currentUser) {
    return (
      <LockScreen
        cafeName={cafeName}
        users={users}
        tables={tables}
        orders={orders}
        isDarkMode={isDarkMode}
        setIsDarkMode={setIsDarkMode}
        onLogin={handleLogin}
        onAudit={addAuditLog}
        onGuestLogin={handleGuestLogin}
        onOpenQrMenu={handleGuestLogin}
      />
    );
  }

  // C) ASOSIY ISHCHI DASTUR REJIMI
  // Admin faqat Ega ochib bergan ekranlarni ko'radi (Boshqaruv doim ochiq: u yerda o'z profili bor)
  const isAdmin = currentUser.role === 'admin';
  const isOwner = isOwnerUser(sessionUser, ownerId);
  const currentActiveView = isAdmin
    ? (canOpenAdminView(sessionUser, ownerId, adminActiveView) ? adminActiveView : 'admin')
    : currentUser.role;
  const staffWithSamplePin = isAdmin && hasRight(sessionUser, ownerId, 'staff') ? samplePinStaff : [];
  // Mijoz chaqiruvi, oshxona xabari, QR-so'rov: ofitsiant, kassir va shu ekranlari ochiq admin
  const showFloorPanels = isAdmin
    ? hasRight(sessionUser, ownerId, 'waiter') || hasRight(sessionUser, ownerId, 'cashier')
    : ['waiter', 'cashier'].includes(currentUser.role);
  // Kuryer biriktirilmagan yetkazish buyurtmalari (admin menyusidagi belgi)
  const unassignedDeliveries = (Array.isArray(orders) ? orders : []).filter(
    o => o && isDeliveryOrder(o) && !CLOSED_ORDER_STATUSES.includes(o.status) &&
      !o.delivery?.courier && (o.delivery?.status || DELIVERY_STATUS.WAITING) === DELIVERY_STATUS.WAITING
  ).length;
  const roleLabel = isOwner
    ? `👑 ${String(currentUser.title || '').trim() || 'Ega'}`
    : `${getRoleMeta(currentUser.role).icon} ${getUserTitle(currentUser)}`;

  // Chap menyu (admin va kassa, src/components/AppSidebar.jsx). Admin uchun ekranlar: faqat Ega ochib
  // bergan bo'limlar (src/utils/adminRights.ts). Ochiq ekranning ichki bo'limlari menyuga o'zi qo'shiladi
  const sidebarItems = isAdmin
    ? [
      { id: 'admin', icon: '⚙️', label: 'Boshqaruv' },
      { id: 'stats', icon: '📊', label: 'Statistika' },
      { id: 'warehouse', icon: '📦', label: 'Ombor' },
      { id: 'waiter', icon: '📝', label: 'Ofitsiant', badge: waiterCalls.length, badgeTone: 'alert' },
      { id: 'cashier', icon: '💰', label: 'Kassa' },
      { id: 'kitchen', icon: '👨‍🍳', label: 'Oshxona' },
      { id: 'courier', icon: '🛵', label: 'Kuryer', badge: unassignedDeliveries, badgeTone: 'alert' }
    ].filter(tab => canOpenAdminView(sessionUser, ownerId, tab.id))
    : currentUser.role === 'cashier'
      ? [{ id: 'cashier', icon: '💰', label: 'Kassa' }]
      : [];
  const sidebarNav = sidebarItems.length > 0
    ? {
      items: sidebarItems,
      activeId: currentActiveView,
      onSelect: (id) => { if (isAdmin) setAdminActiveView(id); },
      title: cafeName,
      subtitle: isAdmin ? 'Boshqaruv paneli' : 'Kassa terminali',
      user: { name: currentUser.name, role: roleLabel }
    }
    : null;
  const activeScreen = sidebarItems.find(item => item.id === currentActiveView) || null;

  return (
    <div className={`min-h-screen transition-colors duration-300 ${
      isDarkMode ? 'dark bg-gray-900 text-white' : 'bg-gray-100 text-gray-900'
    }`}>
      <SidebarLayout nav={sidebarNav}>

      {/* --- GLOBAL TOP NAVBAR --- */}
      <header className="bg-white/80 dark:bg-gray-900/80 backdrop-blur-md border-b border-gray-200/70 dark:border-gray-700/70 px-3 sm:px-4 md:px-6 py-3 flex flex-wrap justify-between items-center gap-3 sticky top-0 z-40">
        <div className="flex items-center gap-3 min-w-0">
          {/* Telefonda chap menyuni ochish (admin va kassa) */}
          <SidebarMenuButton />
          <div className={`w-11 h-11 shrink-0 rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 text-white flex items-center justify-center text-xl font-black shadow-lg shadow-brand-600/30 ${
            sidebarNav ? 'md:hidden' : ''
          }`}>
            🍽️
          </div>
          <div className="min-w-0">
            {/* Chap menyu bor bo'lsa, planshet va kompyuterda kafe nomi menyuda: sarlavhada ochiq ekran nomi */}
            <h1 className="font-bold tracking-tight text-lg sm:text-xl text-gray-900 dark:text-white leading-tight truncate">
              {activeScreen ? (
                <>
                  <span className="md:hidden">{cafeName}</span>
                  <span className="hidden md:inline">{activeScreen.label}</span>
                </>
              ) : cafeName}
            </h1>
            <p className="text-xs font-medium text-gray-500 dark:text-gray-400 truncate">
              {currentUser.name} • <span className="uppercase font-bold tracking-wide text-brand-600 dark:text-brand-500">
                {roleLabel}
              </span>
            </p>
          </div>
        </div>

        {/* O'ng taraf: Avto-Qulf sozlamasi (Telefon/Kompyuter uslubida), Tungi rejim va Chiqish */}
        <div className="flex items-center gap-2">
          <SyncStatusBadge />
          <ServerSessionHint currentUser={currentUser} onRelogin={handleLogout} />

          <AutoLockControl
            currentUser={currentUser}
            users={users}
            cafeName={cafeName}
            onSwitchUser={handleLogin}
            onLogout={handleLogout}
            onAudit={addAuditLog}
          />

          <button
            onClick={() => setIsDarkMode(!isDarkMode)}
            className="w-10 h-10 rounded-full bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 hover:border-brand-500 flex items-center justify-center text-lg transition active:scale-90"
            title="Tungi / Kunduzgi rejim"
          >
            {isDarkMode ? '☀️' : '🌙'}
          </button>

          <button
            onClick={handleLogout}
            className="bg-red-50 dark:bg-red-500/10 hover:bg-red-100 dark:hover:bg-red-500/20 border border-red-200 dark:border-red-500/30 text-red-600 dark:text-red-400 font-semibold px-4 py-2 rounded-full text-xs sm:text-sm transition active:scale-95"
          >
            Chiqish 🔒
          </button>
        </div>
      </header>

      {/* --- ASOSIY ISHCHI MODULLAR --- */}
      <main className="p-3 md:p-5 max-w-[1600px] mx-auto">

        {/* Mijoz chaqiruvlari va telefondan kelgan QR-buyurtmalar (ofitsiant, kassir, admin) */}
        {showFloorPanels && (
          <>
            <WaiterCallsPanel
              waiterCalls={waiterCalls}
              orders={orders}
              onClear={handleClearCall}
            />
            <KitchenNoticesPanel
              orders={orders}
              onAck={handleAckKitchenNotice}
            />
            <QrRequestsPanel
              requests={qrRequests}
              orders={orders}
              onAccept={(req) => handleQrRequest(req, 'accepted')}
              onReject={(req) => handleQrRequest(req, 'rejected')}
            />
            <BookingsPanel
              bookings={bookings}
              tables={tables}
              reservations={tableReservations}
              canSeePhone={isAdmin ? hasRight(sessionUser, ownerId, 'cashier') : currentUser.role === 'cashier'}
              onAction={handleBookingAction}
              onPlace={placeBookingOnMap}
            />
          </>
        )}

        {/* Namuna PIN (777777, 1111, ...) hali almashtirilmagan bo'lsa ogohlantirish (B6) */}
        {staffWithSamplePin.length > 0 && (
          <div className="mb-4 px-4 py-3 rounded-2xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-300 text-xs sm:text-sm font-semibold break-words">
            ⚠️ Namuna PIN kod bilan qolgan xodimlar: {staffWithSamplePin.map(u => String(u.name || '—')).join(', ')}.
            {' '}Boshqaruv → "Xodimlar va Parollar" bo'limida PIN kodlarni almashtiring yoki keraksiz xodimni o'chiring.
          </div>
        )}
        
        {/* 1. OFITSIANT TERMINALI */}
        {currentActiveView === 'waiter' && (
          <WaiterMode
            menuItems={menuItems}
            menuCategories={menuCategories}
            tables={tables}
            orders={orders}
            setOrders={setOrders}
            cafeName={cafeName}
            onShowQrTable={handleShowQrTable}
            onPrintReceipt={(orderObj) => setReceiptToPrint(orderObj)}
            waiterCalls={waiterCalls}
            onClearCall={handleClearCall}
            currentUser={currentUser}
            waiterCanSeeSales={currentUser.role === 'admin' || currentUser.canSeeSales}
            serviceFee={serviceFee}
            inventory={inventory}
            requireAdminOverride={requireAdminOverride}
            addAuditLog={addAuditLog}
          />
        )}

        {/* 2. KASSA TERMINALI */}
        {currentActiveView === 'cashier' && (
          <CashierMode
            orders={orders}
            setOrders={setOrders}
            tables={tables}
            menuItems={menuItems}
            inventory={inventory}
            setInventory={setInventory}
            inventoryLogs={inventoryLogs}
            setInventoryLogs={setInventoryLogs}
            expenses={expenses}
            setExpenses={setExpenses}
            customers={customers}
            setCustomers={setCustomers}
            cafeName={cafeName}
            serviceFee={serviceFee}
            currentUser={currentUser}
            onPrintReceipt={(orderObj) => setReceiptToPrint(orderObj)}
            setReceiptToPrint={setReceiptToPrint}
            requireAdminOverride={requireAdminOverride}
            addAuditLog={addAuditLog}
            ownerId={ownerId}
          />
        )}

        {/* 3. OSHXONA EKRANI (KDS) */}
        {currentActiveView === 'kitchen' && (
          <KitchenMode
            orders={orders}
            setOrders={setOrders}
            menuItems={menuItems}
            setMenuItems={setMenuItems}
            menuCategories={menuCategories}
            currentUser={currentUser}
            requireAdminOverride={requireAdminOverride}
            addAuditLog={addAuditLog}
          />
        )}

        {/* 3.1 YETKAZIB BERISH (KURYER) */}
        {currentActiveView === 'courier' && (
          <CourierMode
            orders={orders}
            setOrders={setOrders}
            users={users}
            currentUser={currentUser}
            addAuditLog={addAuditLog}
          />
        )}

        {/* 4. OMBORXONA BO'LIMI */}
        {currentActiveView === 'warehouse' && (
          <WarehouseMode
            inventory={inventory}
            setInventory={setInventory}
            inventoryLogs={inventoryLogs}
            setInventoryLogs={setInventoryLogs}
            menuItems={menuItems}
            setMenuItems={setMenuItems}
            currentUser={currentUser}
            requireAdminOverride={requireAdminOverride}
            addAuditLog={addAuditLog}
          />
        )}

        {/* 5. STATISTIKA VA ANALITIKA */}
        {currentActiveView === 'stats' && (
          <StatsMode
            orders={orders}
            setOrders={setOrders}
            menuItems={menuItems}
            users={users}
            inventory={inventory}
            inventoryLogs={inventoryLogs}
            expenses={expenses}
            setExpenses={setExpenses}
            serviceFee={serviceFee}
            currentUser={currentUser}
            auditLogs={auditLogs}
            setAuditLogs={setAuditLogs}
            addAuditLog={addAuditLog}
          />
        )}

        {/* 6. ADMIN BOSHQARUV PANELI */}
        {currentActiveView === 'admin' && (
          <AdminPanel
            cafeName={cafeName}
            setCafeName={setCafeName}
            serviceFee={serviceFee}
            setServiceFee={setServiceFee}
            menuItems={menuItems}
            setMenuItems={setMenuItems}
            menuCategories={menuCategories}
            setMenuCategories={setMenuCategories}
            users={users}
            setUsers={setUsers}
            orders={orders}
            setOrders={setOrders}
            tables={tables}
            setTables={setTables}
            inventory={inventory}
            setInventory={setInventory}
            inventoryLogs={inventoryLogs}
            setInventoryLogs={setInventoryLogs}
            auditLogs={auditLogs}
            setAuditLogs={setAuditLogs}
            pinRules={pinRules}
            onChangePinRules={handleChangePinRules}
            ownerId={ownerId}
            setOwnerRecord={setOwnerRecord}
            currentUser={sessionUser}
            requireAdminOverride={requireAdminOverride}
            requireOwnerConfirm={requireOwnerConfirm}
            addAuditLog={addAuditLog}
          />
        )}

        {/* Zaxira: CustomerMode */}
        {currentActiveView === 'customer' && (
          <CustomerMode
            cafeName={cafeName}
            table={guestTable}
            tableNumber={guestTable}
            menuItems={menuItems}
            menuCategories={menuCategories}
            orders={orders}
            serviceFee={serviceFee}
            isDarkMode={isDarkMode}
            onSubmitOrder={(cartItems, tbl) => handleOrderSubmit(tbl || guestTable, cartItems)}
            onCallWaiter={(tbl) => handleCallWaiter(tbl || guestTable)}
            onExitGuest={() => setView('login')}
          />
        )}

      </main>
      </SidebarLayout>

      {/* --- GLOBAL MODALLAR --- */}
      {serverStep && view === 'app' && (
        <LoginStepModal
          step={serverStep.step}
          userName={serverStep.userName}
          title={serverStep.step.kind === 'telegram' ? '✈️ Internet qaytdi: smena kodi' : '🔑 Internet qaytdi: passkey'}
          onDone={() => {
            setServerStep(null);
            notify('✅ Tasdiqlandi: server sizni tanidi');
          }}
          onCancel={() => {
            setServerStep(null);
            notify("⛔️ Tasdiqlanmadi: tizimdan chiqdingiz. Qayta kiring.", 'error');
            handleLogout();
          }}
        />
      )}
      {overrideRequest && (
        <ManagerOverrideModal
          request={overrideRequest}
          actionName={overrideRequest.actionName}
          users={users}
          approvers={overrideRequest.ownerOnly
            ? (Array.isArray(users) ? users : []).filter(u => u && userIdOf(u) === ownerId)
            : overrideRequest.approverFilter
              ? approverUsers.filter(u => overrideRequest.approverFilter(u))
              : approverUsers}
          ownerOnly={Boolean(overrideRequest.ownerOnly)}
          onSuccess={overrideRequest.onSuccess}
          onCancel={() => setOverrideRequest(null)}
          onClose={() => setOverrideRequest(null)}
          onAudit={addAuditLog}
        />
      )}

      {receiptToPrint && (
        <PrintReceiptModal
          order={receiptToPrint}
          receipt={receiptToPrint}
          receiptData={receiptToPrint}
          cafeName={cafeName}
          serviceFee={serviceFee}
          onClose={() => setReceiptToPrint(null)}
        />
      )}

    </div>
  );
}