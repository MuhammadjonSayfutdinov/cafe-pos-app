import React, { useState, useMemo, useRef } from 'react';
import useSticky from '../hooks/useSticky';
import CashierOrderList from './CashierOrderList';
import CashierReceipt from './CashierReceipt';
import CashierPaymentControls from './CashierPaymentControls';
import { calcOrderTotals } from '../utils/orderTotals';
import { getCustomerTierInfo } from '../utils/customerTier';
import { callRpc } from '../sync/engine';
import { PROMOS_KEY, applyPromoCode, checkPromo, orderPromoRecord, promoList, promoSummary } from '../utils/promo';
import { getOrderType } from '../utils/orderType';
import { CLOSED_ORDER_STATUSES, KITCHEN_ORDER_STATUSES, ORDER_STATUS, PAYMENT_METHOD, isDeliveryOrder } from '../constants/orderStatus';
import { sendTelegramLines, escapeHtml } from '../utils/telegramNotifier';
import { notify, confirmAsync } from '../utils/notify';
import { newId } from '../utils/ids';
import ShiftPanel from './ShiftPanel';
import { getOpenShift } from '../shift/shiftReport';
import { itemUsage, normalizeUnit } from '../utils/inventoryCalc';
import { cancelWholeOrder, isKitchenHeld, keepInKitchenOnPayment, kitchenSummary } from '../utils/kitchenFlow';
import { applyRefund, refundExpense, restockLinesOf } from '../utils/refunds';
import CashierRefundsPanel from './CashierRefundsPanel';
import { SidebarSection, SidebarSubItem, useSidebar } from './AppSidebar';
import useStoredValue from '../hooks/useStoredValue';
import {
  DISCOUNT_LIMITS_KEY, checkDiscount, discountByRecord, discountLimitFor, limitText, normalizeDiscountLimits, withinLimit
} from '../utils/discountLimits';

// ==========================================
// 1. STANDART DOIMIY MIJOZLAR VA VIP DARAJALAR
// ==========================================
const DEFAULT_CUSTOMERS = [
  {
    id: 'cust_1',
    name: 'Sardor aka (Doimiy mijoz)',
    phone: '998901234567',
    bonusBalance: 25000,
    totalSpent: 1450000,
    visitsCount: 12,
    lastVisit: new Date().toLocaleDateString()
  },
  {
    id: 'cust_2',
    name: 'Dilshod bek (VIP)',
    phone: '998977777777',
    bonusBalance: 85000,
    totalSpent: 4200000,
    visitsCount: 28,
    lastVisit: new Date().toLocaleDateString()
  }
];

// Mijoz darajasi va keshbek foizi: src/utils/customerTier.ts (mijoz ilovasi profili ham shundan)

const cleanPhoneDigits = (str) => String(str || '').replace(/\D/g, '');

// ==========================================
// 2. XARAJAT TOIFALARI RO'YXATI
// ==========================================
const EXPENSE_CATEGORIES = [
  { id: 'Bozorlik', label: '🍅 Bozorlik va mahsulot xaridi', isInkassatsiya: false },
  { id: 'Avans', label: '👨‍🍳 Xodim avansi / Kunlik ish haqi', isInkassatsiya: false },
  { id: 'Kuryer', label: "🚕 Kuryer, Taksi va Yo'l kira", isInkassatsiya: false },
  { id: 'Xojalik', label: "🧹 Xo'jalik mollari va Ta'mir", isInkassatsiya: false },
  { id: 'Kommunal', label: "💡 Kommunal va Ijara to'lovi", isInkassatsiya: false },
  { id: 'Inkassatsiya', label: '🏦 Inkassatsiya (Rahbarga pul topshirish)', isInkassatsiya: true },
  { id: 'Boshqa', label: '📌 Boshqa xarajatlar', isInkassatsiya: false }
];

// O'lchov birliklari va retsept hisobi: src/utils/inventoryCalc.js

// ==========================================
// 4. ICHKI XAVFSIZ TELEGRAM XABAR YUBORGICH
// ==========================================
// Telegram: yagona joy - src/utils/telegramNotifier.js (B12)
const TG_EVENT_BY_FLAG = {
  notifyOnSecurity: 'security',
  notifyOnDebt: 'debt',
  notifyOnDiscount: 'discount',
  notifyOnEverySale: 'sale',
  notifyOnLowStock: 'low_stock'
};
const sendCashierTelegramAlert = (linesArray, flagKey = null) =>
  sendTelegramLines(linesArray, TG_EVENT_BY_FLAG[flagKey] || 'general');

export default function CashierMode({
  orders,
  setOrders,
  menuItems,
  inventory,
  setInventory,
  inventoryLogs,
  setInventoryLogs,
  expenses,
  setExpenses,
  customers: customersProp,
  setCustomers: setCustomersProp,
  serviceFee = 10,
  cafeName,
  currentUser,
  onPrintReceipt,
  setReceiptToPrint,
  requireAdminOverride,
  addAuditLog,
  // Ega: chegirma chegarasi unga qo'llanmaydi (src/utils/discountLimits.ts)
  ownerId = null
}) {
  // Chegirma chegarasi rol bo'yicha (faqat o'qiladi: sozlamani faqat Ega yozadi)
  const discountLimitsRaw = useStoredValue(DISCOUNT_LIMITS_KEY);
  const discountLimits = useMemo(() => normalizeDiscountLimits(discountLimitsRaw), [discountLimitsRaw]);

  // ==========================================
  // 1. ZAXIRA XOTIRA (FALLBACK SYNC)
  // ==========================================
  const [stickyOrders, setStickyOrders] = useSticky('pos_orders', []);
  const [stickyMenu] = useSticky('pos_menu', []);
  const [stickyInventory, setStickyInventory] = useSticky('pos_inventory', []);
  const [, setStickyInventoryLogs] = useSticky('pos_inventory_logs', []);
  const [stickyExpenses, setStickyExpenses] = useSticky('pos_expenses', []);
  const [stickyCustomers, setStickyCustomers] = useSticky('pos_customers', DEFAULT_CUSTOMERS);
  const [stickyCafeName] = useSticky('pos_cafe_name', 'Premium Cafe');

  const safeOrders = useMemo(() => {
    if (Array.isArray(orders)) return orders;
    return Array.isArray(stickyOrders) ? stickyOrders : [];
  }, [orders, stickyOrders]);

  const safeMenu = useMemo(() => {
    if (Array.isArray(menuItems) && menuItems.length > 0) return menuItems;
    return Array.isArray(stickyMenu) ? stickyMenu : [];
  }, [menuItems, stickyMenu]);

  const safeInventory = useMemo(() => {
    if (Array.isArray(inventory) && inventory.length > 0) return inventory;
    return Array.isArray(stickyInventory) ? stickyInventory : [];
  }, [inventory, stickyInventory]);

  const safeExpenses = useMemo(() => {
    if (Array.isArray(expenses)) return expenses;
    return Array.isArray(stickyExpenses) ? stickyExpenses : [];
  }, [expenses, stickyExpenses]);

  const safeCustomers = useMemo(() => {
    if (Array.isArray(customersProp)) return customersProp;
    return Array.isArray(stickyCustomers) ? stickyCustomers : DEFAULT_CUSTOMERS;
  }, [customersProp, stickyCustomers]);

  const resolvedCafeName = cafeName || stickyCafeName || 'Premium Cafe';
  const updateOrders = typeof setOrders === 'function' ? setOrders : setStickyOrders;
  const updateInventory = typeof setInventory === 'function' ? setInventory : setStickyInventory;
  const updateInventoryLogs = typeof setInventoryLogs === 'function' ? setInventoryLogs : setStickyInventoryLogs;
  const updateExpenses = typeof setExpenses === 'function' ? setExpenses : setStickyExpenses;
  const updateCustomers = typeof setCustomersProp === 'function' ? setCustomersProp : setStickyCustomers;
  const triggerPrintModal = onPrintReceipt || setReceiptToPrint;

  // ==========================================
  // 2. KASSA, XARAJAT VA CRM STATE'LARI
  // ==========================================
  const [activeTab, setActiveTab] = useState('active'); // 'active' | 'debt'
  const [selectedOrderId, setSelectedOrderId] = useState(null);

  // To'lov va Chegirma statelari
  const [discountType, setDiscountType] = useState('none');
  const [discountValue, setDiscountValue] = useState('');
  // Promo-kod / kupon (src/utils/promo.ts): kiritilgan matn, qo'llangan yozuv id si va xato matni
  const [promos] = useSticky(PROMOS_KEY, []);
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromoId, setAppliedPromoId] = useState(null);
  const [promoError, setPromoError] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Naqd');
  const [mixedCash, setMixedCash] = useState('');
  const [mixedCard, setMixedCard] = useState('');
  const [debtorName, setDebtorName] = useState('');
  const [debtorPhone, setDebtorPhone] = useState('');

  // CRM (Mijoz va Bonus) statelari
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [useBonusAmount, setUseBonusAmount] = useState('');
  const [isCrmModalOpen, setIsCrmModalOpen] = useState(false);
  const [crmSearch, setCrmSearch] = useState('');
  const [newCrmCustomer, setNewCrmCustomer] = useState({ name: '', phone: '', initialBonus: '' });

  // Xarajat va Inkassatsiya Modallari statelari
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [isExpenseListModalOpen, setIsExpenseListModalOpen] = useState(false);
  const [expenseForm, setExpenseForm] = useState({
    category: EXPENSE_CATEGORIES[0].id,
    amount: '',
    paymentSource: 'Naqd',
    recipient: '',
    note: ''
  });

  // ==========================================
  // 3. MIJOZNI TELEFON YOKI ISM ORQALI TOPISH
  // ==========================================
  const matchedCustomer = useMemo(() => {
    const rawQuery = customerPhone.trim();
    if (!rawQuery || rawQuery.length < 3) return null;

    const queryDigits = cleanPhoneDigits(rawQuery);
    const queryLower = rawQuery.toLowerCase();

    return (
      safeCustomers.find(c => {
        if (!c) return false;
        const cDigits = cleanPhoneDigits(c.phone);
        if (queryDigits.length >= 4 && cDigits.endsWith(queryDigits)) return true;
        if (queryDigits.length >= 7 && cDigits.includes(queryDigits)) return true;
        if (String(c.name || '').toLowerCase().includes(queryLower)) return true;
        return false;
      }) || null
    );
  }, [safeCustomers, customerPhone]);

  // ==========================================
  // 4. CHEKLAR VA KASSA SEYFI BALANSI
  // ==========================================
  const activeOrders = useMemo(() => {
    return safeOrders.filter(
      o => o && !CLOSED_ORDER_STATUSES.includes(o.status)
    );
  }, [safeOrders]);

  const debtOrders = useMemo(() => {
    return safeOrders.filter(o => o && o.status === ORDER_STATUS.DEBT);
  }, [safeOrders]);

  // Kassa smenasi (src/components/ShiftPanel.jsx)
  const [shifts] = useSticky('pos_shifts', []);
  const openShift = getOpenShift(shifts);

  const currentShiftPaidOrders = useMemo(() => {
    return safeOrders.filter(o => o && o.status === ORDER_STATUS.PAID);
  }, [safeOrders]);

  const currentShiftExpenses = useMemo(() => {
    return safeExpenses.filter(e => e && e.status !== ORDER_STATUS.ARCHIVED);
  }, [safeExpenses]);

  const cashDrawerSummary = useMemo(() => {
    let cashSalesIn = 0;
    let cardSalesIn = 0;

    currentShiftPaidOrders.forEach(order => {
      const finalAmt = Number(order.finalTotal ?? order.total ?? 0) || 0;
      if (order.paymentMethod === PAYMENT_METHOD.CASH) {
        cashSalesIn += finalAmt;
      } else if (order.paymentMethod === PAYMENT_METHOD.MIXED) {
        const cPart = Number(order.paymentDetails?.cashAmount ?? order.mixedDetails?.cash ?? 0) || 0;
        const kPart = Number(order.paymentDetails?.cardAmount ?? order.mixedDetails?.card ?? 0) || 0;
        cashSalesIn += cPart;
        cardSalesIn += kPart;
      } else if (['Plastik', 'Payme', 'Click'].includes(order.paymentMethod)) {
        cardSalesIn += finalAmt;
      }
    });

    let cashExpensesOut = 0;
    let cardExpensesOut = 0;

    currentShiftExpenses.forEach(exp => {
      const amt = Number(exp.amount) || 0;
      if (exp.paymentSource === 'Plastik') {
        cardExpensesOut += amt;
      } else {
        cashExpensesOut += amt;
      }
    });

    // Smena boshidagi naqd pul ham kassada bo'ladi
    const expectedCashInDrawer = (Number(openShift?.openingCash) || 0) + cashSalesIn - cashExpensesOut;

    return {
      cashSalesIn,
      cardSalesIn,
      cashExpensesOut,
      cardExpensesOut,
      totalOutflow: cashExpensesOut + cardExpensesOut,
      expectedCashInDrawer
    };
  }, [currentShiftPaidOrders, currentShiftExpenses, openShift]);

  const selectedOrder = useMemo(() => {
    if (!selectedOrderId) return null;
    return activeOrders.find(o => String(o.id) === String(selectedOrderId)) || null;
  }, [activeOrders, selectedOrderId]);

  // ==========================================
  // 5. CHEK SUMMASI, BONUS VA CASHBACK MATEMATIKASI
  // ==========================================
  const totals = useMemo(() => {
    if (!selectedOrder) {
      return {
        subTotal: 0,
        serviceFeePercent: 0,
        serviceFeeAmount: 0,
        discountAmount: 0,
        promoDiscount: 0,
        manualDiscount: 0,
        promoCode: '',
        promoCheck: null,
        maxUsableBonus: 0,
        usedBonusAmount: 0,
        finalTotal: 0,
        cashbackPercent: 5,
        earnedCashback: 0
      };
    }

    // Barcha summa - calcOrderTotals (taomlar -> xizmat haqi -> promo-kod -> qo'lda chegirma -> bonus)
    const input = {
      items: selectedOrder.items,
      serviceFeePercent: selectedOrder.serviceFee ?? serviceFee,
      table: selectedOrder.table
    };
    const base = calcOrderTotals(input);

    // Promo-kod har safar qayta tekshiriladi (summa o'zgarsa, muddat tugasa, boshqa kassada ishlatilsa)
    const appliedPromo = appliedPromoId ? promoList(promos).find(p => p.id === appliedPromoId) || null : null;
    const promoCheck = appliedPromoId
      ? checkPromo(appliedPromo, {
        now: Date.now(),
        orderType: getOrderType(selectedOrder),
        goodsTotal: base.goodsTotal,
        orders: safeOrders,
        orderId: selectedOrder.id
      })
      : null;
    const promoRuleOk = promoCheck && promoCheck.ok ? promoCheck.rule : null;

    const rawDiscVal = Math.max(0, Number(discountValue) || 0);
    const manual = discountType === 'percent'
      ? { discountPercent: rawDiscVal }
      : discountType === 'sum'
      ? { discountAmount: rawDiscVal }
      : {};
    const afterDiscount = calcOrderTotals({ ...input, promo: promoRuleOk, ...manual });

    const customerAvailableBonus = Number(matchedCustomer?.bonusBalance || 0);
    const maxUsableBonus = paymentMethod === PAYMENT_METHOD.DEBT
      ? 0
      : Math.min(customerAvailableBonus, afterDiscount.total);

    const rawRequestedBonus = Math.max(0, Number(useBonusAmount) || 0);
    const usedBonusAmount = Math.min(maxUsableBonus, rawRequestedBonus);

    const final = calcOrderTotals({ ...input, promo: promoRuleOk, ...manual, usedBonus: usedBonusAmount });
    const finalTotal = final.total;

    const tierInfo = getCustomerTierInfo(matchedCustomer?.totalSpent || 0);
    const hasCustomer = Boolean(matchedCustomer || customerPhone.trim().length >= 4);
    const earnedCashback = (hasCustomer && paymentMethod !== PAYMENT_METHOD.DEBT && finalTotal > 0)
      ? Math.round((finalTotal * tierInfo.percent) / 100)
      : 0;

    return {
      subTotal: final.subTotal,
      serviceFeePercent: final.serviceFee,
      serviceFeeAmount: final.serviceFeeAmount,
      discountAmount: final.discountAmount,
      promoDiscount: final.promoDiscount,
      manualDiscount: final.manualDiscount,
      promoCode: promoRuleOk ? appliedPromo.code : '',
      promoCheck,
      appliedPromo: promoRuleOk ? appliedPromo : null,
      maxUsableBonus,
      usedBonusAmount: final.usedBonus,
      finalTotal,
      cashbackPercent: tierInfo.percent,
      earnedCashback
    };
  }, [selectedOrder, serviceFee, discountType, discountValue, matchedCustomer, useBonusAmount, paymentMethod, customerPhone,
    appliedPromoId, promos, safeOrders]);

  // Chegirma chegarasi haqida qisqa yozuv (chegirma maydoni ostida)
  const discountLimitInfo = useMemo(() => {
    if (!discountLimits.enabled) return null;
    const limit = discountLimitFor(currentUser, ownerId, discountLimits);
    if (!limit) return { text: '👑 Ega: chegirma cheklovsiz', over: false };
    const check = checkDiscount(currentUser, ownerId, discountLimits, totals.manualDiscount, totals.subTotal + totals.serviceFeeAmount);
    return check.ok
      ? { text: `🏷️ Sizning chegarangiz: ${limitText(limit)}`, over: false }
      : { text: `⚠️ ${check.percent}% - chegaradan oshdi (${limitText(limit)}): to'lovda rahbar tasdiqlaydi`, over: true };
  }, [discountLimits, currentUser, ownerId, totals.manualDiscount, totals.subTotal, totals.serviceFeeAmount]);

  // Promo-kodni qo'llash: qo'lda chegirma bilan birga ishlamaydi (bitta chekka bitta chegirma)
  const handleApplyPromo = () => {
    if (!selectedOrder) return;
    const base = calcOrderTotals({
      items: selectedOrder.items,
      serviceFeePercent: selectedOrder.serviceFee ?? serviceFee,
      table: selectedOrder.table
    });
    const res = applyPromoCode(promos, promoInput, {
      now: Date.now(),
      orderType: getOrderType(selectedOrder),
      goodsTotal: base.goodsTotal,
      orders: safeOrders,
      orderId: selectedOrder.id
    });
    if (!res.ok) {
      setAppliedPromoId(null);
      setPromoError(res.message);
      return;
    }
    setAppliedPromoId(res.promo.id);
    setPromoInput(res.promo.code);
    setPromoError('');
    if (discountType !== 'none') {
      setDiscountType('none');
      setDiscountValue('');
      notify("ℹ️ Qo'lda chegirma olib tashlandi: promo-kod bilan birga ishlamaydi");
    }
  };

  const handleRemovePromo = () => {
    setAppliedPromoId(null);
    setPromoInput('');
    setPromoError('');
  };

  // Qo'lda chegirma tanlansa - promo-kod olib tashlanadi
  const handleSetDiscountType = (type) => {
    setDiscountType(type);
    if (type !== 'none' && appliedPromoId) {
      setAppliedPromoId(null);
      setPromoError('');
      notify("ℹ️ Promo-kod olib tashlandi: qo'lda chegirma bilan birga ishlamaydi");
    }
  };

  // ==========================================
  // 6. FORMALARNI TOZALASH VA CHEK TANLASH
  // ==========================================
  const resetPaymentControls = () => {
    setDiscountType('none');
    setDiscountValue('');
    setPromoInput('');
    setAppliedPromoId(null);
    setPromoError('');
    setPaymentMethod('Naqd');
    setMixedCash('');
    setMixedCard('');
    setDebtorName('');
    setDebtorPhone('');
    setCustomerPhone('');
    setCustomerName('');
    setUseBonusAmount('');
  };

  // Mijoz ilovasi / QR-menyu: raqami Telegram orqali tasdiqlangan mijoz (chekda qrCustomer: ism, yashirin raqam, ref).
  // To'liq raqam serverdan (supabase/app.sql -> app_customer_phone: faqat kassir yoki "Kassa" huquqli admin):
  // bonus shu mijozning kartasiga yoziladi. Kassadagi kartaning raqami boshqacha yozilgan bo'lsa ham (oxirgi 9 raqam)
  const selectingRef = useRef(null);
  const prefillVerifiedCustomer = (order) => {
    const ref = order?.qrCustomer?.ref;
    if (!ref || typeof ref !== 'string') return;
    const orderId = String(order.id);
    selectingRef.current = orderId;
    callRpc('app_customer_phone', { p_ref: ref })
      .then(res => {
        if (!res?.ok || !res.phone || selectingRef.current !== orderId) return;
        const last9 = cleanPhoneDigits(res.phone).slice(-9);
        const known = last9.length === 9 ? safeCustomers.find(c => cleanPhoneDigits(c?.phone).slice(-9) === last9) : null;
        setCustomerPhone(prev => (prev.trim() ? prev : String(known?.phone || res.phone)));
        setCustomerName(prev => (prev.trim() ? prev : String(known?.name || order.qrCustomer.name || res.name || '')));
        notify(`✅ Tasdiqlangan mijoz: ${known?.name || order.qrCustomer.name || 'mijoz'} (${order.qrCustomer.phoneMasked || ''}) - bonus shu mijozga yoziladi`);
      })
      .catch(() => {
        // internet yo'q yoki huquq yo'q: kassir raqamni o'zi yozadi
      });
  };

  const handleSelectOrder = (order) => {
    selectingRef.current = null;
    if (!order) {
      setSelectedOrderId(null);
      resetPaymentControls();
      return;
    }
    setSelectedOrderId(order.id);
    resetPaymentControls();
    const phone = order.customerPhone || order.delivery?.phone;
    if (phone) {
      setCustomerPhone(phone);
    } else if (order.qrCustomer?.ref) {
      prefillVerifiedCustomer(order);
    }
    if (order.delivery?.customerName) {
      setCustomerName(order.delivery.customerName);
    }
    // Yetkazish: kuryer mijozdan qanday pul olganini belgilagan bo'lsa, shu usul tanlanadi
    if (isDeliveryOrder(order) && order.delivery?.collectedMethod) {
      setPaymentMethod(order.delivery.collectedMethod);
    }
  };

  const handleMixedCashChange = (val) => {
    setMixedCash(val);
    const numCash = Math.max(0, Number(val) || 0);
    if (val !== '' && numCash <= totals.finalTotal) {
      setMixedCard(String(totals.finalTotal - numCash));
    }
  };

  const handleMixedCardChange = (val) => {
    setMixedCard(val);
    const numCard = Math.max(0, Number(val) || 0);
    if (val !== '' && numCard <= totals.finalTotal) {
      setMixedCash(String(totals.finalTotal - numCard));
    }
  };

  // ==========================================
  // 7. 🔒 PRE-CHEK CHIQARISH VA CHEKNI QULFLASH FUNKSIYASI
  // ==========================================
  const handlePrintPreCheck = () => {
    if (!selectedOrder) return;

    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const nextPreCheckCount = (Number(selectedOrder.preCheckCount) || 0) + 1;

    const lockedOrder = {
      ...selectedOrder,
      isPreCheckPrinted: true,
      preCheckTime: nowTime,
      preCheckCount: nextPreCheckCount,
      preCheckTotalSnapshot: totals.finalTotal,
      paymentMethod: 'PRE-CHEK (HISOB)'
    };

    // Buyurtmani bazada "Qulflangan (isPreCheckPrinted: true)" qilib belgilaymiz
    updateOrders(prev =>
      (Array.isArray(prev) ? prev : []).map(o =>
        o && String(o.id) === String(selectedOrder.id)
          ? {
              ...o,
              isPreCheckPrinted: true,
              preCheckTime: nowTime,
              preCheckCount: nextPreCheckCount,
              preCheckTotalSnapshot: totals.finalTotal
            }
          : o
      )
    );

    if (typeof addAuditLog === 'function') {
      addAuditLog(
        'Pre-chek chiqarildi (Qulflandi)',
        `${selectedOrder.table}: ${totals.finalTotal.toLocaleString()} so'm (${nextPreCheckCount}-marta)`
      );
    }

    // Agar Pre-chek 2 yoki undan ko'p marta qayta chiqarilsa, Rahbar Telegramiga ogohlantirish boradi
    if (nextPreCheckCount > 1) {
      sendCashierTelegramAlert(
        [
          `⚠️ <b>PRE-CHEK QAYTA CHIQARILDI (${escapeHtml(resolvedCafeName)})</b>`,
          `🪑 <b>Joy:</b> ${escapeHtml(selectedOrder.table)}`,
          `🔢 <b>Nechanchi marta:</b> ${nextPreCheckCount}-marta`,
          `💰 <b>Hisob summasi:</b> ${totals.finalTotal.toLocaleString()} so'm`,
          `💻 <b>Kassir:</b> ${escapeHtml(currentUser?.name || 'Kassir')}`
        ],
        'notifyOnSecurity'
      );
    }

    // Printer oynasini ochish (Stol yopilmaydi, faqat hisob qog'ozi chiqadi)
    if (typeof triggerPrintModal === 'function') {
      triggerPrintModal({
        order: lockedOrder,
        totals
      });
    }
  };

  // ==========================================
  // 8. CRM MIJOZLAR BAZASINI BOSHQARISH FUNKSIYALARI
  // ==========================================
  const handleCreateCrmCustomer = (e) => {
    e.preventDefault();
    const cleanName = newCrmCustomer.name.trim();
    const cleanPhone = cleanPhoneDigits(newCrmCustomer.phone);
    const initBonus = Math.max(0, Number(newCrmCustomer.initialBonus) || 0);

    if (!cleanName || cleanPhone.length < 7) {
      notify("Iltimos, mijoz ismini va to'g'ri telefon raqamini kiriting!");
      return;
    }

    const exists = safeCustomers.some(c => cleanPhoneDigits(c?.phone) === cleanPhone);
    if (exists) {
      notify("⛔️ Ushbu telefon raqamli mijoz bazada allaqachon mavjud!");
      return;
    }

    const created = {
      id: newId('cust_'),
      name: cleanName,
      phone: newCrmCustomer.phone.trim(),
      bonusBalance: initBonus,
      totalSpent: 0,
      visitsCount: 0,
      lastVisit: new Date().toLocaleDateString()
    };

    updateCustomers(prev => [created, ...(Array.isArray(prev) ? prev : [])]);
    setNewCrmCustomer({ name: '', phone: '', initialBonus: '' });

    if (typeof addAuditLog === 'function') {
      addAuditLog('CRM: Yangi mijoz', `${cleanName} (${created.phone}) • Bonus: ${initBonus.toLocaleString()} s`);
    }
  };

  const handleDeleteCustomer = async (cust) => {
    if (!cust) return;
    if (!await confirmAsync(`Rostdan ham "${cust.name}" ni mijozlar bazasidan o'chirmoqchimisiz?`)) return;
    updateCustomers(prev => (Array.isArray(prev) ? prev : []).filter(c => c.id !== cust.id));
  };

  // ==========================================
  // 9. KASSADAN XARAJAT / CHIQIM QO'SHISH
  // ==========================================
  const handleSaveExpense = async (e) => {
    e.preventDefault();
    const amountNum = Number(expenseForm.amount);
    const cleanNote = (expenseForm.note || '').trim();
    const cleanRecipient = (expenseForm.recipient || '').trim();

    if (isNaN(amountNum) || amountNum <= 0) {
      notify("Iltimos, xarajat summasini to'g'ri kiriting!");
      return;
    }
    if (!openShift) {
      notify('⚠️ Avval smenani oching: xarajat smena hisobotiga kiradi');
      return;
    }
    if (!cleanNote) {
      notify("Iltimos, xarajat sababini (izohni) kiriting!");
      return;
    }

    if (
      expenseForm.paymentSource === 'Naqd' &&
      amountNum > cashDrawerSummary.expectedCashInDrawer
    ) {
      const proceed = await confirmAsync(
        `⚠️ Diqqat! Hozir seyfda ${cashDrawerSummary.expectedCashInDrawer.toLocaleString()} so'm naqd pul bor.\n` +
        `Siz ${amountNum.toLocaleString()} so'm chiqim kiritmoqdasiz. Davom etamizmi?`
      );
      if (!proceed) return;
    }

    const catObj = EXPENSE_CATEGORIES.find(c => c.id === expenseForm.category) || EXPENSE_CATEGORIES[0];
    const nowStr = new Date().toLocaleString();

    const newExpense = {
      id: `exp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      date: nowStr,
      category: catObj.id,
      categoryLabel: catObj.label,
      isInkassatsiya: Boolean(catObj.isInkassatsiya),
      amount: Math.round(amountNum),
      paymentSource: expenseForm.paymentSource,
      recipient: cleanRecipient || '-',
      note: cleanNote,
      cashierName: currentUser?.name || 'Kassir',
      shiftId: openShift.id,
      status: 'Faol'
    };

    updateExpenses(prev => [newExpense, ...(Array.isArray(prev) ? prev : [])]);

    if (typeof addAuditLog === 'function') {
      addAuditLog(
        newExpense.isInkassatsiya ? 'Kassa: Inkassatsiya' : 'Kassa: Kunlik Xarajat',
        `${newExpense.category}: -${newExpense.amount.toLocaleString()} s (${newExpense.paymentSource}) • ${newExpense.note}`
      );
    }

    sendCashierTelegramAlert(
      [
        newExpense.isInkassatsiya
          ? `🏦 <b>INKASSATSIYA — PUL TOPSHIRILDI</b>`
          : `💸 <b>KASSADAN XARAJAT KIRITILDI</b>`,
        `🏪 <b>Kafe:</b> ${escapeHtml(resolvedCafeName)}`,
        `📂 <b>Toifa:</b> ${escapeHtml(catObj.label)}`,
        `💰 <b>Summa:</b> <b>-${newExpense.amount.toLocaleString()} so'm</b> (${escapeHtml(newExpense.paymentSource)})`,
        `📝 <b>Sababi:</b> ${escapeHtml(cleanNote)}`,
        `💻 <b>Kassir:</b> ${escapeHtml(newExpense.cashierName)}`
      ],
      'notifyOnSecurity'
    );

    setExpenseForm({
      category: EXPENSE_CATEGORIES[0].id,
      amount: '',
      paymentSource: 'Naqd',
      recipient: '',
      note: ''
    });
    setIsExpenseModalOpen(false);
  };

  const handleDeleteExpense = (expItem) => {
    if (!expItem) return;
    const performDelete = async () => {
      if (!await confirmAsync(`"${expItem.note}" (-${Number(expItem.amount).toLocaleString()} s) xarajat yozuvini o'chirasizmi?`)) return;
      updateExpenses(prev => (Array.isArray(prev) ? prev : []).filter(e => e && String(e.id) !== String(expItem.id)));
    };

    // PIN kerakmi va kim tasdiqlaydi - App hal qiladi (Admin -> PIN himoyasi)
    if (typeof requireAdminOverride === 'function') {
      requireAdminOverride(`Kassa xarajatini o'chirish`, performDelete, 'cashierDeleteExpense');
    } else {
      performDelete();
    }
  };

  // ==========================================
  // 10. OMBORDAN MASALLIQLARNI AVTOMATIK AYIRISH
  // ==========================================
  // Ombordan ayirish (yagona joy, B1). Hisob: src/utils/inventoryCalc.js
  // Masalliq yetmasa qoldiq 0 ga tushadi va "kamomad" yozuvi qoldiriladi (jim yo'qolmaydi).
  const deductOrderIngredientsFromStock = (orderToDeduct) => {
    if (!orderToDeduct || orderToDeduct.inventoryDeducted) return [];
    if (!Array.isArray(orderToDeduct.items) || safeInventory.length === 0) return [];

    const deductions = {};
    orderToDeduct.items.forEach(cartItem => {
      if (!cartItem) return;
      const qty = Number(cartItem.quantity ?? cartItem.qty ?? 1) || 0;
      itemUsage(cartItem, safeMenu, safeInventory).forEach((amount, id) => {
        if (!deductions[id]) deductions[id] = { total: 0, dishes: [] };
        deductions[id].total = Number((deductions[id].total + amount).toFixed(6));
        deductions[id].dishes.push(`${cartItem.name} (x${qty})`);
      });
    });
    if (Object.keys(deductions).length === 0) return [];

    const nowStr = new Date().toLocaleString();
    const lowStockAlerts = [];
    const newLogs = [];

    safeInventory.forEach(inv => {
      const d = inv && deductions[String(inv.id)];
      if (!d) return;
      const currentQty = Number(inv.quantity ?? inv.qty ?? 0) || 0;
      const nextQty = Math.max(0, Number((currentQty - d.total).toFixed(6)));
      const shortage = Number((d.total - currentQty).toFixed(6));
      const minLim = Number(inv.minLimit ?? 0) || 0;
      const unit = normalizeUnit(inv.unit || 'kg');
      const note = `${orderToDeduct.table}: ${d.dishes.join(', ')}`;

      if (nextQty <= minLim || shortage > 0) {
        lowStockAlerts.push({
          id: inv.id, name: inv.name, quantity: nextQty, minLimit: minLim, unit: inv.unit,
          shortage: shortage > 0 ? shortage : 0
        });
      }
      // Haqiqatda ayirilgan miqdor (yetmagan qism alohida "kamomad" yozuvida)
      const deducted = Number((currentQty - nextQty).toFixed(6));
      newLogs.push({
        id: newId('invlog_'), date: nowStr, type: 'Sotuv (Avto)', itemName: inv.name, productName: inv.name,
        diffAmount: `-${deducted}`, amount: deducted, unit, note, reason: note, user: currentUser?.name || 'Kassir'
      });
      if (shortage > 0) {
        newLogs.push({
          id: newId('invlog_'), date: nowStr, type: 'kamomad', itemName: inv.name, productName: inv.name,
          // Qoldiqni o'zgartirmaydi: faqat yetmagan miqdor qayd etiladi
          diffAmount: `0 (${shortage} yetmadi)`, amount: shortage, unit,
          note: `Kamomad: retsept bo'yicha ${d.total} ${unit} kerak edi, omborda ${currentQty} ${unit} bor edi (${note})`,
          reason: 'Omborda yetmadi', user: currentUser?.name || 'Kassir'
        });
      }
    });

    // Eng so'nggi saqlangan ombor qiymatidan hisoblaymiz (boshqa qurilma o'zgarishi o'chib ketmasin)
    updateInventory(prev => (Array.isArray(prev) ? prev : safeInventory).map(inv => {
      const d = inv && deductions[String(inv.id)];
      if (!d) return inv;
      const currentQty = Number(inv.quantity ?? inv.qty ?? 0) || 0;
      const nextQty = Math.max(0, Number((currentQty - d.total).toFixed(6)));
      return { ...inv, quantity: nextQty, qty: nextQty, lastUpdated: nowStr };
    }));
    if (newLogs.length > 0) {
      updateInventoryLogs(prev => [...newLogs, ...(Array.isArray(prev) ? prev : [])]);
    }

    return lowStockAlerts;
  };

  // ==========================================
  // 11. TO'LOVNI TASDIQLASH VA PRE-CHEK HIMOYASI
  // ==========================================
  const handlePaymentSubmit = async () => {
    if (!selectedOrder) return;
    if (!openShift) {
      notify('⚠️ Avval smenani oching (yuqoridagi "Smenani ochish" tugmasi)');
      return;
    }
    // Qo'llangan promo-kod endi ishlamaydi (muddati tugadi, summa kamaydi, boshqa kassada ishlatildi)
    if (appliedPromoId && !(totals.promoCheck && totals.promoCheck.ok)) {
      notify(`${totals.promoCheck?.message || "Promo-kod endi ishlamaydi"}. Promo-kodni olib tashlang yoki boshqasini kiriting.`, 'error');
      return;
    }
    if (!appliedPromoId && promoInput.trim()) {
      notify('⚠️ Promo-kod kiritildi, lekin qo\'llanmadi: "Qo\'llash" ni bosing yoki maydonni tozalang');
      return;
    }

    let cashAmount = 0;
    let cardAmount = 0;

    if (paymentMethod === PAYMENT_METHOD.MIXED) {
      cashAmount = Math.max(0, Number(mixedCash) || 0);
      cardAmount = Math.max(0, Number(mixedCard) || 0);

      if (Math.round(cashAmount + cardAmount) !== Math.round(totals.finalTotal)) {
        notify(
          `⛔️ Diqqat! Aralash to'lovda Naqd (${cashAmount.toLocaleString()} s) va Plastik (${cardAmount.toLocaleString()} s) yig'indisi jami to'lanadigan summaga (${totals.finalTotal.toLocaleString()} s) teng bo'lishi shart!`
        );
        return;
      }
    }

    const cleanDebtor = debtorName.trim();
    const cleanDebtorPhone = debtorPhone.trim();
    // Qarz uchun ism VA telefon majburiy (B8): kamida 9 ta raqam
    if (paymentMethod === PAYMENT_METHOD.DEBT && (!cleanDebtor || cleanPhoneDigits(cleanDebtorPhone).length < 9)) {
      notify("⛔️ Qarzga yozish uchun mijozning ismi va to'liq telefon raqamini (kamida 9 ta raqam) kiriting!");
      return;
    }

    // Oshxona hali tayyorlayotgan chek (masalan, "Olib ketish"da oldindan to'lov). Oldin to'lov
    // qilinishi bilan chek oshxona ekranidan yo'qolib, taom tayyorlanmay qolardi.
    // Kiosk "Kassada to'layman" buyurtmasi (kitchenHold) esa aynan to'lov bilan oshxonaga o'tadi - so'ralmaydi
    const kitchenLeft = KITCHEN_ORDER_STATUSES.includes(selectedOrder.status) && !isKitchenHeld(selectedOrder)
      ? kitchenSummary(selectedOrder).pending
      : 0;
    if (kitchenLeft > 0) {
      const ok = await confirmAsync(
        `⚠️ ${selectedOrder.table}: oshxonada hali ${kitchenLeft} porsiya tayyorlanmoqda.\nTo'lov qabul qilinsa ham oshxona tayyorlashni davom ettiradi, tayyor bo'lgach ofitsiant va kassaga xabar chiqadi. Davom etamizmi?`,
        { confirmText: "Ha, to'lovni qabul qilish", danger: false }
      );
      if (!ok) return;
    }

    // Chegirma chegarasi (rol bo'yicha): oshsa chegarasi yetadigan rahbar (yoki Ega) tasdiqlaydi
    const discountBase = totals.subTotal + totals.serviceFeeAmount;
    const limitCheck = checkDiscount(currentUser, ownerId, discountLimits, totals.manualDiscount, discountBase);

    const executeCloseOrder = (approver) => {
      const limitApprover = !limitCheck.ok && approver ? approver : null;
      const closeTimeStr = new Date().toLocaleString();
      const nextStatus = paymentMethod === PAYMENT_METHOD.DEBT ? ORDER_STATUS.DEBT : ORDER_STATUS.PAID;

      // CRM: Mijozning yangi bonus balansini yangilash yoki yangi mijoz yaratish
      let finalCustomerName = '';
      let finalCustomerPhone = '';
      let updatedCustomerBalance = 0;

      if (matchedCustomer) {
        finalCustomerName = matchedCustomer.name;
        finalCustomerPhone = matchedCustomer.phone;
        const prevBalance = Number(matchedCustomer.bonusBalance || 0);
        updatedCustomerBalance = Math.max(0, prevBalance - totals.usedBonusAmount + totals.earnedCashback);

        updateCustomers(prev =>
          (Array.isArray(prev) ? prev : []).map(c =>
            c && c.id === matchedCustomer.id
              ? {
                  ...c,
                  bonusBalance: updatedCustomerBalance,
                  totalSpent: (Number(c.totalSpent) || 0) + (paymentMethod === PAYMENT_METHOD.DEBT ? 0 : totals.finalTotal),
                  visitsCount: (Number(c.visitsCount) || 0) + 1,
                  lastVisit: new Date().toLocaleDateString()
                }
              : c
          )
        );
      } else if (customerPhone.trim().length >= 4) {
        finalCustomerPhone = customerPhone.trim();
        finalCustomerName = customerName.trim() || `Mijoz (${finalCustomerPhone})`;
        updatedCustomerBalance = totals.earnedCashback;

        const newCustomerRecord = {
          id: newId('cust_'),
          name: finalCustomerName,
          phone: finalCustomerPhone,
          bonusBalance: updatedCustomerBalance,
          totalSpent: paymentMethod === PAYMENT_METHOD.DEBT ? 0 : totals.finalTotal,
          visitsCount: 1,
          lastVisit: new Date().toLocaleDateString()
        };

        updateCustomers(prev => [newCustomerRecord, ...(Array.isArray(prev) ? prev : [])]);
      }

      const paymentDetails = {
        cashAmount: paymentMethod === PAYMENT_METHOD.CASH ? totals.finalTotal : paymentMethod === PAYMENT_METHOD.MIXED ? cashAmount : 0,
        cardAmount: paymentMethod === PAYMENT_METHOD.CARD ? totals.finalTotal : paymentMethod === PAYMENT_METHOD.MIXED ? cardAmount : 0,
        paymeAmount: paymentMethod === PAYMENT_METHOD.PAYME ? totals.finalTotal : 0,
        clickAmount: paymentMethod === PAYMENT_METHOD.CLICK ? totals.finalTotal : 0,
        debtorName: paymentMethod === PAYMENT_METHOD.DEBT ? cleanDebtor : '',
        debtorPhone: paymentMethod === PAYMENT_METHOD.DEBT ? cleanDebtorPhone : ''
      };

      const closedOrderObject = {
        ...selectedOrder,
        // Oshxona tugatmagan bo'lsa: chek oshxona ekranida qoladi (kitchenOpen); kiosk buyurtmasi oshxonaga o'tadi
        ...keepInKitchenOnPayment(selectedOrder, Date.now()),
        status: nextStatus,
        paymentMethod,
        subTotal: totals.subTotal,
        subtotal: totals.subTotal,
        serviceFee: totals.serviceFeePercent,
        serviceFeePercent: totals.serviceFeePercent,
        serviceFeeAmount: totals.serviceFeeAmount,
        discountType,
        discountValue: Number(discountValue) || 0,
        // Jami chegirma (promo-kod + qo'lda): hisobotlar shuni o'qiydi; promo-kod ulushi - promo.amount
        discountAmount: totals.discountAmount,
        discount: totals.discountAmount,
        manualDiscount: totals.manualDiscount,
        // Kim bergan va (chegaradan oshsa) kim tasdiqlagan: server shu bo'yicha chegarani tekshiradi (security.sql)
        discountBy: totals.manualDiscount > 0 ? discountByRecord(currentUser) : null,
        discountApprovedBy: totals.manualDiscount > 0 && limitApprover
          ? { id: String(limitApprover.id), name: String(limitApprover.name || '') }
          : null,
        ...(totals.appliedPromo ? { promo: orderPromoRecord(totals.appliedPromo, totals.promoDiscount) } : {}),
        usedBonus: totals.usedBonusAmount,
        earnedBonus: totals.earnedCashback,
        customerName: finalCustomerName,
        customerPhone: finalCustomerPhone,
        customerBonusBalance: updatedCustomerBalance,
        finalTotal: totals.finalTotal,
        total: totals.finalTotal,
        debtorName: paymentMethod === PAYMENT_METHOD.DEBT ? cleanDebtor : (selectedOrder.debtorName || ''),
        debtorPhone: paymentMethod === PAYMENT_METHOD.DEBT ? cleanDebtorPhone : (selectedOrder.debtorPhone || ''),
        paymentDetails,
        cashierName: currentUser?.name || 'Kassir',
        closeTime: closeTimeStr,
        closedAtMs: Date.now(),
        shiftId: openShift?.id || null,
        inventoryDeducted: true,
        hasCall: false
      };

      // 1) Ombordan masalliqlarni yechish
      const lowStockAlerts = deductOrderIngredientsFromStock(selectedOrder);

      // 2) Buyurtmalar ro'yxatini yangilash
      updateOrders(prev =>
        (Array.isArray(prev) ? prev : []).map(o =>
          o && String(o.id) === String(selectedOrder.id) ? closedOrderObject : o
        )
      );

      // 3) Audit Log
      if (typeof addAuditLog === 'function') {
        addAuditLog(
          paymentMethod === PAYMENT_METHOD.DEBT ? 'Chek qarzga yopildi' : "Chek to'landi",
          `${closedOrderObject.table}: ${totals.finalTotal.toLocaleString()} s (${paymentMethod})${
            totals.promoDiscount > 0 ? ` • ${totals.appliedPromo?.kind === 'coupon' ? 'Kupon' : 'Promo-kod'} ${totals.promoCode}: -${totals.promoDiscount.toLocaleString()} s` : ''
          }${
            totals.manualDiscount > 0 ? ` • Chegirma: -${totals.manualDiscount.toLocaleString()} s` : ''
          }`
        );
      }

      // 4) Agar Pre-chek chiqarilgandan keyin chegirma berilgan bo'lsa — MAXSUS XAVFSIZLIK TREVOGASI
      if (selectedOrder.isPreCheckPrinted && totals.manualDiscount > 0) {
        sendCashierTelegramAlert(
          [
            `🚨 <b>XAVFSIZLIK OGOHLANTIRISHI (${escapeHtml(resolvedCafeName)})</b>`,
            `Mijozga Pre-chek chiqarilgandan keyin chekka chegirma kiritildi!`,
            `━━━━━━━━━━━━━━━━━━`,
            `🪑 <b>Joy:</b> ${escapeHtml(closedOrderObject.table)}`,
            `📋 <b>Pre-chek summasi edi:</b> ${Number(selectedOrder.preCheckTotalSnapshot || (totals.subTotal + totals.serviceFeeAmount)).toLocaleString()} so'm`,
            `🎁 <b>Kiritilgan chegirma:</b> <b>-${totals.manualDiscount.toLocaleString()} so'm</b>`,
            `💰 <b>Yopilgan summa:</b> ${totals.finalTotal.toLocaleString()} so'm`,
            `💻 <b>Kassir:</b> ${escapeHtml(currentUser?.name || 'Kassir')}`
          ],
          'notifyOnSecurity'
        );
      }

      // 5) Oddiy Telegram xabari
      const isDebt = paymentMethod === PAYMENT_METHOD.DEBT;
      const hasDiscount = totals.discountAmount > 0 || totals.usedBonusAmount > 0;
      const tgFlagKey = isDebt ? 'notifyOnDebt' : hasDiscount ? 'notifyOnDiscount' : 'notifyOnEverySale';

      sendCashierTelegramAlert(
        [
          isDebt
            ? `📝 <b>YANGI NASIYA (QARZ) CHEKI!</b>`
            : hasDiscount
            ? `🎁 <b>CHEGIRMALI / BONUSLI CHEK YOPILDI</b>`
            : `🧾 <b>YANGI CHEK YOPILDI</b>`,
          `🏪 <b>Kafe:</b> ${escapeHtml(resolvedCafeName)}`,
          `🪑 <b>Joy:</b> ${escapeHtml(closedOrderObject.table)}`,
          finalCustomerName ? `👤 <b>Mijoz:</b> ${escapeHtml(finalCustomerName)}` : null,
          totals.promoDiscount > 0 ? `🎟 <b>${totals.appliedPromo?.kind === 'coupon' ? 'Kupon' : 'Promo-kod'} ${escapeHtml(totals.promoCode)}:</b> -${totals.promoDiscount.toLocaleString()} s` : null,
          totals.manualDiscount > 0 ? `🏷 <b>Chegirma:</b> -${totals.manualDiscount.toLocaleString()} s` : null,
          limitApprover ? `✅ <b>Chegaradan oshgan chegirmani tasdiqladi:</b> ${escapeHtml(limitApprover.name || 'Rahbar')}` : null,
          totals.usedBonusAmount > 0 ? `🎁 <b>Ishlatilgan bonus:</b> -${totals.usedBonusAmount.toLocaleString()} s` : null,
          totals.earnedCashback > 0 ? `✨ <b>Yangi Cashback:</b> +${totals.earnedCashback.toLocaleString()} s` : null,
          `💰 <b>JAMI TO'LOV:</b> <b>${totals.finalTotal.toLocaleString()} so'm</b> (${escapeHtml(paymentMethod)})`
        ],
        tgFlagKey
      );

      if (lowStockAlerts.length > 0) {
        sendCashierTelegramAlert(
          [
            `⚠️ <b>OMBOR OGOHLANTIRISHI (${escapeHtml(resolvedCafeName)})</b>`,
            ...lowStockAlerts.map(
              it => it.shortage > 0
                ? `⛔ <b>${escapeHtml(it.name)}:</b> ${it.shortage} ${escapeHtml(it.unit)} YETMADI (kamomad)`
                : `🔻 <b>${escapeHtml(it.name)}:</b> ${it.quantity} ${escapeHtml(it.unit)} qoldi`
            )
          ],
          'notifyOnLowStock'
        );
      }

      // 6) Chek chiqarish oynasini ochish
      if (typeof triggerPrintModal === 'function') {
        triggerPrintModal({
          order: closedOrderObject,
          totals
        });
      }

      // 7) Formani tozalash
      setSelectedOrderId(null);
      resetPaymentControls();
    };

    // 🔒 PRE-CHEK QULFI: Agar Pre-chek chiqarilgan chekka chegirma kiritilsa YOKI chegirma >= 20% bo'lsa,
    // yoki chek qarzga yozilsa - Admin PIN (har biri Admin -> PIN himoyasida alohida yoqiladi)
    // Promo-kod admin tomonidan oldindan tasdiqlangan: PIN faqat kassir qo'lda bergan chegirmaga
    const isDiscountAfterPreCheck = Boolean(selectedOrder.isPreCheckPrinted && totals.manualDiscount > 0);
    const isHighDiscount =
      totals.manualDiscount > 0 &&
      totals.subTotal > 0 &&
      totals.manualDiscount / (totals.subTotal + totals.serviceFeeAmount) >= 0.2;
    const reasons = [];
    if (isDiscountAfterPreCheck || isHighDiscount) {
      reasons.push({
        key: 'cashierDiscount',
        text: isDiscountAfterPreCheck
          ? `🔒 Pre-chek chiqarilgan ${selectedOrder.table} ga chegirma (-${totals.manualDiscount.toLocaleString()} s) kiritish`
          : `${selectedOrder.table} uchun katta chegirma (-${totals.manualDiscount.toLocaleString()} s)`
      });
    }
    if (!limitCheck.ok) {
      reasons.push({
        key: 'discountLimit',
        force: true,
        text: `${selectedOrder.table}: chegirma -${totals.manualDiscount.toLocaleString()} s (${limitCheck.percent}%) - ` +
          `${currentUser?.name || 'Kassir'} chegarasi: ${limitText(limitCheck.limit)}`
      });
    }
    if (paymentMethod === PAYMENT_METHOD.DEBT) {
      reasons.push({
        key: 'cashierDebt',
        text: `${selectedOrder.table}: ${totals.finalTotal.toLocaleString()} so'm qarzga (${cleanDebtor})`
      });
    }

    if (reasons.length > 0 && typeof requireAdminOverride === 'function') {
      // Chegaradan oshgan chegirmani faqat chegarasi yetadigan rahbar tasdiqlaydi (Ega - har doim)
      const amount = totals.manualDiscount;
      requireAdminOverride(reasons, executeCloseOrder, undefined, limitCheck.ok ? undefined : {
        approverFilter: (u) => withinLimit(discountLimitFor(u, ownerId, discountLimits), amount, discountBase)
      });
    } else if (!limitCheck.ok) {
      notify(`⛔️ Chegirma chegaradan oshdi (${limitText(limitCheck.limit)}): rahbar tasdig'i kerak.`, 'error');
    } else {
      executeCloseOrder(null);
    }
  };

  // ==========================================
  // 12. QARZNI SO'NDIRISH VA CHEKNI O'CHIRISH
  // ==========================================
  // Qarz yopilganda (B7): haqiqiy to'lov turi yoziladi, sotuv sanasi (closeTime, closedAtMs) o'zgarmaydi
  const handlePayOffDebt = (debtOrder, method = 'Naqd') => {
    if (!debtOrder) return;
    if (!openShift) {
      notify('⚠️ Avval smenani oching: qarz puli kassaga tushadi');
      return;
    }
    const payMethod = ['Naqd', 'Plastik', 'Click', 'Payme'].includes(method) ? method : 'Naqd';
    const debtAmount = Number(debtOrder.total ?? debtOrder.finalTotal ?? 0) || 0;
    const debtor = debtOrder.debtorName || debtOrder.paymentDetails?.debtorName || "Noma'lum mijoz";
    const paidAtMs = Date.now();

    updateOrders(prev =>
      (Array.isArray(prev) ? prev : []).map(o =>
        o && String(o.id) === String(debtOrder.id)
          ? {
              ...o,
              status: ORDER_STATUS.PAID,
              paymentMethod: payMethod,
              wasDebt: true,
              debtPaidMethod: payMethod,
              debtPaidAt: new Date(paidAtMs).toLocaleString(),
              debtPaidAtMs: paidAtMs,
              debtPaidBy: currentUser?.name || 'Kassir',
              debtPaidShiftId: openShift.id,
              paymentDetails: {
                ...(o.paymentDetails || {}),
                cashAmount: payMethod === PAYMENT_METHOD.CASH ? debtAmount : 0,
                cardAmount: payMethod === PAYMENT_METHOD.CARD ? debtAmount : 0,
                clickAmount: payMethod === PAYMENT_METHOD.CLICK ? debtAmount : 0,
                paymeAmount: payMethod === PAYMENT_METHOD.PAYME ? debtAmount : 0
              }
            }
          : o
      )
    );

    if (typeof addAuditLog === 'function') {
      addAuditLog("Qarz to'landi", `${debtor}: +${debtAmount.toLocaleString()} so'm (${payMethod})`);
    }
  };

  const handleDeleteOrder = (orderId, tableName = 'Stol') => {
    if (!orderId) return;

    const performDelete = async () => {
      const targetOrder = safeOrders.find(o => o && String(o.id) === String(orderId));
      if (!await confirmAsync(`⚠️ Rostdan ham "${tableName}" buyurtmasini bekor qilmoqchimisiz?\nStol bo'shaydi, chek "Bekor qilindi" bo'lib jurnalda qoladi, oshxonaga xabar boradi.`)) return;

      // Chek o'chirilmaydi: "Bekor qilindi" (statistika hisoblamaydi). Oshxonada turgan taomlar
      // haqida oshxonaga xabar boradi (oldin chek jim o'chib, oshpaz tayyorlashda davom etardi)
      updateOrders(prev =>
        (Array.isArray(prev) ? prev : []).map(o =>
          o && String(o.id) === String(orderId)
            ? cancelWholeOrder(o, { by: currentUser?.name || 'Kassir', reason: 'Kassada bekor qilindi', now: Date.now() })
            : o
        )
      );

      if (String(selectedOrderId) === String(orderId)) {
        setSelectedOrderId(null);
        resetPaymentControls();
      }

      if (typeof addAuditLog === 'function') {
        addAuditLog("Chek bekor qilindi (O'chirildi)", `${tableName} buyurtmasi kassadan o'chirildi`);
      }

      if (targetOrder) {
        sendCashierTelegramAlert(
          [
            `🚨 <b>CHEK BEKOR QILINDI (${escapeHtml(resolvedCafeName)})</b>`,
            `🪑 <b>Joy:</b> ${escapeHtml(targetOrder.table || tableName)}`,
            targetOrder.isPreCheckPrinted ? `🔒 <b>Holati:</b> PRE-CHEK CHIQARILGAN EDI!` : null,
            `💻 <b>O'chirdi:</b> ${escapeHtml(currentUser?.name || 'Kassir')}`
          ],
          'notifyOnSecurity'
        );
      }
    };

    if (typeof requireAdminOverride === 'function') {
      requireAdminOverride(`${tableName} chekini o'chirish`, performDelete, 'cashierCancelOrder');
    } else {
      performDelete();
    }
  };

  // ==========================================
  // 12.1 TO'LANGAN CHEKDAN RAD ETILGAN TAOM: MIJOZGA PUL QAYTARISH (src/utils/refunds.ts)
  // ==========================================
  // Masalliqlar omborga qaytadi (to'lovda ayirilgan edi, taom tayyorlanmadi)
  const restockIngredients = (lines, tableName) => {
    const additions = {};
    lines.forEach(l => {
      itemUsage({ id: l.id, name: l.name, price: l.price, quantity: l.quantity }, safeMenu, safeInventory).forEach((amount, id) => {
        additions[id] = Number(((additions[id] || 0) + amount).toFixed(6));
      });
    });
    if (Object.keys(additions).length === 0) return 0;
    const nowStr = new Date().toLocaleString();
    const what = lines.map(l => `${l.name} (x${l.quantity})`).join(', ');
    const logs = [];
    updateInventory(prev => (Array.isArray(prev) ? prev : safeInventory).map(inv => {
      const add = inv && additions[String(inv.id)];
      if (!add) return inv;
      const currentQty = Number(inv.quantity ?? inv.qty ?? 0) || 0;
      const nextQty = Number((currentQty + add).toFixed(6));
      logs.push({
        id: newId('invlog_'), date: nowStr, type: 'Kirim (Qaytarish)', itemName: inv.name, productName: inv.name,
        diffAmount: `+${add}`, amount: add, unit: normalizeUnit(inv.unit || 'kg'),
        note: `${tableName}: oshxona rad etgan taom - ${what}`, reason: 'Rad etilgan taom qaytdi',
        user: currentUser?.name || 'Kassir'
      });
      return { ...inv, quantity: nextQty, qty: nextQty, lastUpdated: nowStr };
    }));
    if (logs.length > 0) updateInventoryLogs(prev => [...logs, ...(Array.isArray(prev) ? prev : [])]);
    return logs.length;
  };

  const handleRefund = ({ orderId, amount, method, restock }) => {
    if (!openShift) {
      notify("⚠️ Avval smenani oching: qaytarilgan pul smena hisobotiga kiradi");
      return;
    }
    const target = safeOrders.find(o => o && String(o.id) === String(orderId));
    if (!target) return;
    const perform = () => {
      const at = Date.now();
      const latest = safeOrders.find(o => o && String(o.id) === String(orderId)) || target;
      const lines = restock ? restockLinesOf(latest) : [];
      const refund = {
        id: newId('ref_'),
        amount,
        method,
        by: currentUser?.name || 'Kassir',
        at,
        shiftId: openShift.id,
        restocked: lines.length > 0,
        rejectionIds: (Array.isArray(latest.kitchenRejections) ? latest.kitchenRejections : [])
          .filter(r => r && Number(r.refundDue) > 0)
          .map(r => String(r.id))
      };
      // Chekning eng so'nggi holatiga (boshqa kassada shu payt qaytarilgan bo'lsa ikki marta bo'lmasin)
      let applied = 0;
      updateOrders(prev => (Array.isArray(prev) ? prev : []).map(o => {
        if (!o || String(o.id) !== String(orderId)) return o;
        const r = applyRefund(o, refund, lines.map(l => l.rejectionId));
        applied = r.amount;
        return r.order;
      }));
      if (applied <= 0) {
        notify("⚠️ Qaytariladigan summa qolmagan (boshqa qurilmada qaytarilgan bo'lishi mumkin)");
        return;
      }
      const finalRefund = { ...refund, amount: applied };
      updateExpenses(prev => [refundExpense(latest, finalRefund, currentUser?.name || 'Kassir'), ...(Array.isArray(prev) ? prev : [])]);
      const restocked = lines.length > 0 ? restockIngredients(lines, latest.table || '') : 0;
      if (typeof addAuditLog === 'function') {
        addAuditLog(
          'Kassa: mijozga pul qaytarildi',
          `${latest.table}: ${applied.toLocaleString()} so'm (${method})${restocked > 0 ? ` • ${restocked} xil masalliq omborga qaytdi` : ''}`
        );
      }
      sendCashierTelegramAlert(
        [
          `💸 <b>MIJOZGA PUL QAYTARILDI (${escapeHtml(resolvedCafeName)})</b>`,
          `🪑 <b>Joy:</b> ${escapeHtml(latest.table || '')}`,
          `💰 <b>Summa:</b> ${applied.toLocaleString()} so'm (${escapeHtml(method)})`,
          `👤 <b>Kassir:</b> ${escapeHtml(currentUser?.name || 'Kassir')}`,
          restocked > 0 ? `📦 Masalliqlar omborga qaytdi (${restocked} xil)` : null
        ],
        'notifyOnSecurity'
      );
      notify(`✅ ${latest.table}: ${applied.toLocaleString()} so'm qaytarildi`);
    };
    if (typeof requireAdminOverride === 'function') {
      requireAdminOverride(`${target.table}: mijozga ${Number(amount).toLocaleString()} so'm qaytarish (${method})`, perform, 'cashierRefund');
    } else {
      perform();
    }
  };

  const filteredCrmCustomers = useMemo(() => {
    const q = crmSearch.trim().toLowerCase();
    if (!q) return safeCustomers;
    return safeCustomers.filter(
      c =>
        c &&
        (String(c.name || '').toLowerCase().includes(q) ||
          String(c.phone || '').toLowerCase().includes(q))
    );
  }, [safeCustomers, crmSearch]);

  // Chap menyu bo'lsa (admin va kassir, AppSidebar) kassa bo'limlari va amallari menyuda:
  // planshet va kompyuterda tepadagi tugmalar yashiriladi (telefonda qoladi)
  const hasSidebar = Boolean(useSidebar());

  // ==========================================
  // 13. RENDER (UI DIZAYN)
  // ==========================================
  return (
    <div className="max-w-7xl mx-auto flex flex-col gap-4 pb-6 animate-fade-in">
      {/* CHAP MENYUDA: kassa bo'limlari (faol "Kassa" bandi ostida) */}
      <SidebarSection>
        <SidebarSubItem
          icon="🧾"
          label="Ochiq cheklar"
          short="Ochiq"
          badge={activeOrders.length}
          active={activeTab === 'active'}
          onClick={() => setActiveTab('active')}
        />
        <SidebarSubItem
          icon="📝"
          label="Qarzlar"
          badge={debtOrders.length}
          active={activeTab === 'debt'}
          onClick={() => setActiveTab('debt')}
        />
        <SidebarSubItem
          icon="🎁"
          label="Mijozlar va bonus"
          short="Mijozlar"
          badge={safeCustomers.length}
          onClick={() => setIsCrmModalOpen(true)}
        />
        <SidebarSubItem
          icon="💸"
          label="Xarajat qo'shish"
          short="Xarajat"
          onClick={() => setIsExpenseModalOpen(true)}
        />
        <SidebarSubItem
          icon="📋"
          label="Smena chiqimlari"
          short="Chiqimlar"
          badge={currentShiftExpenses.length}
          onClick={() => setIsExpenseListModalOpen(true)}
        />
      </SidebarSection>

      {/* To'langan chekdan oshxona rad etgan taom: mijozga qaytariladigan pul */}
      <CashierRefundsPanel orders={safeOrders} onRefund={handleRefund} />


      {/* KASSA SMENASI: ochish / yopish / Z-hisobot */}
      <ShiftPanel
        orders={safeOrders}
        expenses={safeExpenses}
        setOrders={updateOrders}
        setExpenses={updateExpenses}
        currentUser={currentUser}
        cafeName={resolvedCafeName}
        addAuditLog={addAuditLog}
      />
      
      {/* TEPADAGI JONLI KASSA SEYFI, XARAJAT VA CRM PANELI */}
      <div className="bg-white dark:bg-gray-800 p-4 rounded-3xl shadow-xs border border-gray-100 dark:border-gray-700 flex flex-col xl:flex-row justify-between items-stretch xl:items-center gap-4">
        
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
          <div className="bg-emerald-50/70 dark:bg-emerald-900/20 px-4 py-2.5 rounded-2xl border border-emerald-200/70 dark:border-emerald-800/50 flex justify-between items-center">
            <div>
              <span className="text-[10px] font-black uppercase text-emerald-700 dark:text-emerald-400 block">
                💵 Smena Naqd Kirimi
              </span>
              <span className="text-base sm:text-lg font-black text-gray-900 dark:text-white">
                +{cashDrawerSummary.cashSalesIn.toLocaleString()} s
              </span>
            </div>
            <span className="text-xl">📥</span>
          </div>

          <div className="bg-red-50/70 dark:bg-red-900/20 px-4 py-2.5 rounded-2xl border border-red-200/70 dark:border-red-800/50 flex justify-between items-center">
            <div>
              <span className="text-[10px] font-black uppercase text-red-700 dark:text-red-400 block">
                📤 Kassadan Chiqim ({currentShiftExpenses.length} ta)
              </span>
              <span className="text-base sm:text-lg font-black text-red-600 dark:text-red-400">
                -{cashDrawerSummary.totalOutflow.toLocaleString()} s
              </span>
            </div>
            <span className="text-xl">💸</span>
          </div>

          <div className="bg-brand-50/80 dark:bg-brand-900/30 px-4 py-2.5 rounded-2xl border-2 border-brand-300 dark:border-brand-700 flex justify-between items-center">
            <div>
              <span className="text-[10px] font-black uppercase text-brand-700 dark:text-brand-300 block">
                🗄️ Seyfdagi Sof Naqd Pul
              </span>
              <span className={`text-base sm:text-lg font-black ${
                cashDrawerSummary.expectedCashInDrawer >= 0
                  ? 'text-brand-700 dark:text-brand-300'
                  : 'text-red-600'
              }`}>
                {cashDrawerSummary.expectedCashInDrawer.toLocaleString()} s
              </span>
            </div>
            <span className="text-xl">🔒</span>
          </div>
        </div>

        <div className={`flex flex-wrap gap-2 shrink-0 ${hasSidebar ? 'md:hidden' : ''}`}>
          <button
            type="button"
            onClick={() => setIsCrmModalOpen(true)}
            className="flex-1 sm:flex-initial px-4 py-3.5 rounded-2xl bg-amber-500 hover:bg-amber-600 text-white font-black text-xs sm:text-sm shadow-lg shadow-amber-500/25 transition active:scale-95 flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <span>🎁</span>
            <span>Mijozlar & Bonus ({safeCustomers.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setIsExpenseModalOpen(true)}
            className="flex-1 sm:flex-initial px-4 py-3.5 rounded-2xl bg-red-600 hover:bg-red-700 text-white font-black text-xs sm:text-sm shadow-lg shadow-red-600/25 transition active:scale-95 flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <span>💸</span>
            <span>+ Xarajat</span>
          </button>

          <button
            type="button"
            onClick={() => setIsExpenseListModalOpen(true)}
            className="px-4 py-3.5 rounded-2xl bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-800 dark:text-white font-black text-xs sm:text-sm transition active:scale-95 flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <span>📋</span>
            <span>Chiqimlar ({currentShiftExpenses.length})</span>
          </button>
        </div>
      </div>

      {/* ASOSIY KASSA ISHCHI MAYDONI (3 USTUNLI) */}
      <div className="h-[calc(100vh-195px)] min-h-[560px] flex flex-col lg:flex-row gap-6">
        
        <CashierOrderList
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          activeOrders={activeOrders}
          debtOrders={debtOrders}
          selectedOrder={selectedOrder}
          onSelectOrder={handleSelectOrder}
          onPayOffDebt={handlePayOffDebt}
          onDeleteOrder={handleDeleteOrder}
        />

        {selectedOrder ? (
          <div className="flex-1 flex flex-col lg:flex-row gap-6 min-h-0">
            
            <CashierReceipt
              selectedOrder={selectedOrder}
              totals={totals}
              serviceFee={serviceFee}
              matchedCustomer={matchedCustomer}
              earnedCashback={totals.earnedCashback}
              cashbackPercent={totals.cashbackPercent}
              onPrintPreCheck={handlePrintPreCheck}
            />

            <CashierPaymentControls
              discountType={discountType}
              setDiscountType={handleSetDiscountType}
              promoInput={promoInput}
              setPromoInput={(v) => { setPromoInput(v); if (promoError) setPromoError(''); }}
              onApplyPromo={handleApplyPromo}
              onRemovePromo={handleRemovePromo}
              promoError={appliedPromoId && totals.promoCheck && !totals.promoCheck.ok ? totals.promoCheck.message : promoError}
              appliedPromo={totals.appliedPromo ? {
                code: totals.appliedPromo.code,
                kind: totals.appliedPromo.kind,
                title: totals.appliedPromo.title,
                summary: promoSummary(totals.appliedPromo),
                amount: totals.promoDiscount
              } : null}
              hasPromos={promoList(promos).some(p => p.active !== false)}
              discountLimitInfo={discountLimitInfo}
              discountValue={discountValue}
              setDiscountValue={setDiscountValue}
              paymentMethod={paymentMethod}
              setPaymentMethod={setPaymentMethod}
              mixedCash={mixedCash}
              setMixedCash={handleMixedCashChange}
              mixedCard={mixedCard}
              setMixedCard={handleMixedCardChange}
              debtorName={debtorName}
              setDebtorName={setDebtorName}
              debtorPhone={debtorPhone}
              setDebtorPhone={setDebtorPhone}
              customers={safeCustomers}
              customerPhone={customerPhone}
              setCustomerPhone={setCustomerPhone}
              customerName={customerName}
              setCustomerName={setCustomerName}
              matchedCustomer={matchedCustomer}
              useBonusAmount={useBonusAmount}
              setUseBonusAmount={setUseBonusAmount}
              maxUsableBonus={totals.maxUsableBonus}
              earnedCashback={totals.earnedCashback}
              cashbackPercent={totals.cashbackPercent}
              onOpenCrmModal={() => setIsCrmModalOpen(true)}
              onPaymentSubmit={handlePaymentSubmit}
            />

          </div>
        ) : (
          <div className="flex-1 bg-white dark:bg-gray-800 rounded-3xl border-2 border-dashed border-gray-200 dark:border-gray-700 flex flex-col items-center justify-center p-8 text-center">
            <div className="w-24 h-24 rounded-full bg-brand-50 dark:bg-brand-900/30 flex items-center justify-center text-5xl mb-4 shadow-inner">
              🧾
            </div>
            <h3 className="text-xl font-black text-gray-800 dark:text-white mb-2">
              Hisob-kitob uchun chekni tanlang
            </h3>
            <p className="text-xs sm:text-sm font-bold text-gray-400 max-w-sm leading-relaxed">
              Chap tomondagi ro'yxatdan ochiq stolni tanlang. Mijozga Pre-chek chiqarib chekni qulflashingiz yoki to'lovni qabul qilishingiz mumkin.
            </p>
          </div>
        )}
      </div>

      {/* MODAL 1: 🎁 CRM MIJOZLAR BAZASI VA BONUS MARKAZI */}
      {isCrmModalOpen && (
        <div
          onClick={() => setIsCrmModalOpen(false)}
          className="fixed inset-0 bg-black/65 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-fade-in"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="bg-white dark:bg-gray-800 w-full max-w-4xl rounded-3xl p-6 shadow-2xl space-y-5 max-h-[90vh] flex flex-col border border-gray-100 dark:border-gray-700"
          >
            <div className="flex justify-between items-center border-b pb-3 dark:border-gray-700">
              <div>
                <h3 className="font-black text-xl text-gray-900 dark:text-white flex items-center gap-2">
                  <span>🎁</span> Doimiy Mijozlar Bazasi va Cashback Tizimi (CRM)
                </h3>
                <p className="text-xs font-bold text-gray-400 mt-0.5">
                  🥉 Standart: 5% Cashback • 🥈 Kumush (1 mln+): 7% • 🥇 Oltin VIP (3 mln+): 10%
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsCrmModalOpen(false)}
                className="w-9 h-9 rounded-full bg-gray-100 dark:bg-gray-700 text-gray-500 hover:text-red-500 font-black flex items-center justify-center"
              >
                ✕
              </button>
            </div>

            <form
              onSubmit={handleCreateCrmCustomer}
              className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 bg-amber-50/70 dark:bg-gray-900/60 p-3.5 rounded-2xl border border-amber-200 dark:border-gray-700"
            >
              <input
                type="text"
                required
                value={newCrmCustomer.name}
                onChange={e => setNewCrmCustomer(prev => ({ ...prev, name: e.target.value }))}
                placeholder="👤 Mijoz ismi *"
                className="p-3 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs font-black text-gray-900 dark:text-white outline-hidden focus:border-amber-500"
              />
              <input
                type="tel"
                required
                value={newCrmCustomer.phone}
                onChange={e => setNewCrmCustomer(prev => ({ ...prev, phone: e.target.value }))}
                placeholder="📞 Tel: 90 123 45 67 *"
                className="p-3 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs font-black text-gray-900 dark:text-white outline-hidden focus:border-amber-500"
              />
              <input
                type="number"
                min="0"
                value={newCrmCustomer.initialBonus}
                onChange={e => setNewCrmCustomer(prev => ({ ...prev, initialBonus: e.target.value }))}
                placeholder="🎁 Boshlang'ich bonus (s)"
                className="p-3 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs font-black text-gray-900 dark:text-white outline-hidden focus:border-amber-500"
              />
              <button
                type="submit"
                className="py-3 px-4 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-black text-xs uppercase tracking-wider shadow-md transition active:scale-95"
              >
                + Mijoz Qo'shish
              </button>
            </form>

            <input
              type="text"
              value={crmSearch}
              onChange={e => setCrmSearch(e.target.value)}
              placeholder="🔍 Mijoz ismi yoki telefon raqami bo'yicha qidirish..."
              className="w-full p-3 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs sm:text-sm font-bold text-gray-900 dark:text-white outline-hidden focus:border-brand-500"
            />

            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
              {filteredCrmCustomers.length === 0 ? (
                <div className="text-center py-10 text-gray-400 font-bold">
                  Mijozlar topilmadi.
                </div>
              ) : (
                filteredCrmCustomers.map(cust => {
                  const tier = getCustomerTierInfo(cust.totalSpent);
                  return (
                    <div
                      key={cust.id}
                      className="p-4 rounded-2xl bg-gray-50 dark:bg-gray-900/60 border border-gray-200 dark:border-gray-700 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-black text-base text-gray-900 dark:text-white">
                            {cust.name}
                          </span>
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border ${tier.badgeClass}`}>
                            {tier.tierName} ({tier.percent}%)
                          </span>
                        </div>
                        <p className="text-xs font-bold text-gray-500">
                          📞 {cust.phone} • Tashrif: {cust.visitsCount || 0} marta • Jami xarid: {Number(cust.totalSpent || 0).toLocaleString()} so'm
                        </p>
                      </div>

                      <div className="flex items-center gap-3 w-full sm:w-auto justify-between sm:justify-end">
                        <div className="text-right">
                          <span className="text-[10px] font-bold text-gray-400 uppercase block">Bonus Balansi</span>
                          <span className="font-black text-lg text-amber-600 dark:text-amber-400">
                            {Number(cust.bonusBalance || 0).toLocaleString()} s
                          </span>
                        </div>

                        {selectedOrder && (
                          <button
                            type="button"
                            onClick={() => {
                              setCustomerPhone(cust.phone);
                              setIsCrmModalOpen(false);
                            }}
                            className="px-3.5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white font-black text-xs transition active:scale-95"
                          >
                            Chekka Tanlash ✓
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleDeleteCustomer(cust)}
                          className="w-8 h-8 rounded-lg bg-red-50 dark:bg-red-900/30 text-red-500 font-black text-xs flex items-center justify-center"
                          title="O'chirish"
                        >
                          🗑
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: YANGI XARAJAT YOKI INKASSATSIYA KIRITISH */}
      {isExpenseModalOpen && (
        <div
          onClick={() => setIsExpenseModalOpen(false)}
          className="fixed inset-0 bg-black/65 backdrop-blur-xs z-50 flex items-end md:items-center justify-center md:p-4 animate-fade-in"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="bg-white dark:bg-gray-800 w-full md:max-w-lg rounded-t-3xl md:rounded-3xl p-6 shadow-2xl space-y-4 border border-gray-100 dark:border-gray-700"
          >
            <div className="flex justify-between items-center border-b pb-3 dark:border-gray-700">
              <h3 className="font-black text-lg text-gray-900 dark:text-white flex items-center gap-2">
                <span>💸</span> Kassadan Chiqim / Xarajat Kiritish
              </h3>
              <button
                type="button"
                onClick={() => setIsExpenseModalOpen(false)}
                className="w-8 h-8 rounded-full bg-gray-100 dark:bg-gray-700 text-gray-500 hover:text-red-500 font-black flex items-center justify-center"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveExpense} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                  Chiqim Toifasi *
                </label>
                <select
                  value={expenseForm.category}
                  onChange={e => setExpenseForm(prev => ({ ...prev, category: e.target.value }))}
                  className="w-full p-3.5 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 font-black text-sm text-gray-900 dark:text-white outline-hidden focus:border-red-500 cursor-pointer"
                >
                  {EXPENSE_CATEGORIES.map(c => (
                    <option key={c.id} value={c.id}>{c.label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                  Qaysi hisobdan berildi? *
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  {[
                    { id: 'Naqd', label: `💵 Naqd puldan (${cashDrawerSummary.expectedCashInDrawer.toLocaleString()} s)` },
                    { id: 'Plastik', label: '💳 Karta / Perechisleniye' }
                  ].map(src => (
                    <button
                      key={src.id}
                      type="button"
                      onClick={() => setExpenseForm(prev => ({ ...prev, paymentSource: src.id }))}
                      className={`py-3 px-3 rounded-xl font-black text-xs border-2 transition ${
                        expenseForm.paymentSource === src.id
                          ? 'bg-red-600 text-white border-red-600 shadow-xs'
                          : 'bg-gray-50 dark:bg-gray-900 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700'
                      }`}
                    >
                      {src.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                    Summa (so'mda) *
                  </label>
                  <input
                    type="number"
                    required
                    min="100"
                    step="any"
                    autoFocus
                    value={expenseForm.amount}
                    onChange={e => setExpenseForm(prev => ({ ...prev, amount: e.target.value }))}
                    placeholder="Masalan: 50000"
                    className="w-full p-3.5 rounded-xl bg-gray-50 dark:bg-gray-900 border-2 border-red-300 dark:border-red-700 font-black text-lg text-gray-900 dark:text-white outline-hidden focus:border-red-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                    Kimga berildi? (Ixtiyoriy)
                  </label>
                  <input
                    type="text"
                    value={expenseForm.recipient}
                    onChange={e => setExpenseForm(prev => ({ ...prev, recipient: e.target.value }))}
                    placeholder="Masalan: Oshpaz Ali"
                    className="w-full p-3.5 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 font-bold text-sm text-gray-900 dark:text-white outline-hidden focus:border-red-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                  Aniq sababi / Izoh *
                </label>
                <input
                  type="text"
                  required
                  value={expenseForm.note}
                  onChange={e => setExpenseForm(prev => ({ ...prev, note: e.target.value }))}
                  placeholder="Masalan: Bozordan ko'kat va 30 ta non olindi"
                  className="w-full p-3.5 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 font-bold text-sm text-gray-900 dark:text-white outline-hidden focus:border-red-500"
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsExpenseModalOpen(false)}
                  className="flex-1 py-4 rounded-xl bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-white font-bold text-sm"
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  className="flex-1 py-4 rounded-xl bg-red-600 hover:bg-red-700 text-white font-black text-sm shadow-lg shadow-red-600/30 transition active:scale-95"
                >
                  Chiqimni Tasdiqlash ✓
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: JORIY SMENA XARAJATLARI JURNALI */}
      {isExpenseListModalOpen && (
        <div
          onClick={() => setIsExpenseListModalOpen(false)}
          className="fixed inset-0 bg-black/65 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-fade-in"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="bg-white dark:bg-gray-800 w-full max-w-2xl rounded-3xl p-6 shadow-2xl space-y-4 max-h-[88vh] flex flex-col border border-gray-100 dark:border-gray-700"
          >
            <div className="flex justify-between items-center border-b pb-3 dark:border-gray-700">
              <div>
                <h3 className="font-black text-lg text-gray-900 dark:text-white">
                  📋 Joriy Smena Chiqimlari Jurnali
                </h3>
                <p className="text-xs font-bold text-gray-400">
                  Jami chiqim: -{cashDrawerSummary.totalOutflow.toLocaleString()} so'm ({currentShiftExpenses.length} ta)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsExpenseListModalOpen(false)}
                className="w-8 h-8 rounded-full bg-gray-100 dark:bg-gray-700 text-gray-500 hover:text-red-500 font-black flex items-center justify-center"
              >
                ✕
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
              {currentShiftExpenses.length === 0 ? (
                <div className="text-center py-12 text-gray-400 font-bold">
                  Hozirgi smenada hali xarajat kiritilmagan.
                </div>
              ) : (
                currentShiftExpenses.map(exp => (
                  <div
                    key={exp.id}
                    className="p-4 rounded-2xl bg-gray-50 dark:bg-gray-900/60 border border-gray-200 dark:border-gray-700 flex justify-between items-start gap-3"
                  >
                    <div className="space-y-1">
                      <span className="px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300">
                        {exp.categoryLabel || exp.category}
                      </span>
                      <p className="font-black text-sm text-gray-900 dark:text-white">{exp.note}</p>
                      <p className="text-xs font-bold text-gray-500">
                        Olgan: {exp.recipient || '-'} • Kassir: {exp.cashierName} ({exp.paymentSource})
                      </p>
                    </div>
                    <div className="text-right shrink-0 space-y-2">
                      <span className="font-black text-base text-red-600 block">
                        -{Number(exp.amount || 0).toLocaleString()} s
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteExpense(exp)}
                        className="text-xs font-black text-gray-400 hover:text-red-600"
                      >
                        🗑 O'chirish
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  );
}