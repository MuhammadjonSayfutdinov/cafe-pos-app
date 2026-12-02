import React, { useState, useEffect } from 'react';
import { CLOSED_ORDER_STATUSES, ORDER_STATUS } from '../constants/orderStatus';
import { detectTelegramChatId, sendTelegramMessage, escapeHtml, getTelegramConfig, DEFAULT_TELEGRAM_CONFIG } from '../utils/telegramNotifier';
import { notify, confirmAsync } from '../utils/notify';
import { localWrite } from '../sync/engine';
import AdminSyncSection from './AdminSyncSection';
import QrStickerSheet from './QrStickerSheet';
import QrSecuritySection from './QrSecuritySection';
import CustomerBotSection from './CustomerBotSection';
import CustomerAppSection from './CustomerAppSection';
import KioskSection from './KioskSection';
import StaffSecuritySection from './StaffSecuritySection';
import { VALID_ROLES } from '../constants/roles';
import { copyPinFrom, migrateUserPins, stripPin } from '../utils/pinHash';
import { keepTwoFactorFrom, stripTwoFactor } from '../utils/twoFactor';
import { userIdOf } from '../utils/adminRights';
import useSticky from '../hooks/useSticky';
import { PROMOS_KEY, archiveUsesBeforeClear } from '../utils/promo';

// Telegram sozlamalari: yagona joy - src/utils/telegramNotifier.js (B12)
const readTelegramConfig = getTelegramConfig;

// ==========================================
// ZAXIRA FAYLINI TEKSHIRISH (B5)
// ==========================================
const isPlainObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

const validateBackup = (data) => {
  const errors = [];
  if (!isPlainObject(data)) return ["Fayl JSON obyekt emas"];

  const arrayKeys = ['tables', 'menuCategories', 'menuItems', 'users', 'inventory', 'inventoryLogs', 'orders'];
  arrayKeys.forEach(k => {
    if (data[k] !== undefined && !Array.isArray(data[k])) errors.push(`"${k}" ro'yxat bo'lishi kerak`);
  });
  if (errors.length) return errors;

  if (data.serviceFee !== undefined) {
    const fee = Number(data.serviceFee);
    if (!Number.isFinite(fee) || fee < 0 || fee > 100) errors.push("Xizmat haqi 0-100 oralig'ida bo'lishi kerak");
  }
  if ((data.menuItems || []).some(m => !isPlainObject(m) || !String(m.name || '').trim())) {
    errors.push("Menyuda nomsiz yoki buzilgan taom bor");
  }
  if ((data.orders || []).some(o => !isPlainObject(o) || o.id === undefined || !Array.isArray(o.items))) {
    errors.push("Buyurtmalar ro'yxatida buzilgan yozuv bor");
  }
  if ((data.inventory || []).some(i => !isPlainObject(i) || i.id === undefined || !String(i.name || '').trim())) {
    errors.push("Omborda buzilgan yozuv bor");
  }

  if (Array.isArray(data.users)) {
    const users = data.users;
    if (users.some(u => !isPlainObject(u) || !String(u.name || '').trim() || !VALID_ROLES.includes(u.role))) {
      errors.push("Xodimlar ro'yxatida noto'g'ri yozuv yoki rol bor");
    }
    const withPins = users.filter(u => isPlainObject(u) && u.pin !== undefined);
    if (withPins.length > 0) {
      // Eski fayllar: admin/omborchi - 6 xonali, qolganlar - 4 yoki (yangi) 6 xonali
      const badPin = withPins.some(u => {
        const pattern = ['admin', 'warehouse'].includes(u.role) ? /^\d{6}$/ : /^(\d{4}|\d{6})$/;
        return !pattern.test(String(u.pin));
      });
      if (badPin) errors.push("Xodim PIN kodi formati noto'g'ri (admin/ombor 6, qolganlar 4 yoki 6 xonali)");
      const pins = withPins.map(u => String(u.pin));
      if (new Set(pins).size !== pins.length) errors.push("Ikki xodimda bir xil PIN kod bor");
    }
    if (!users.some(u => isPlainObject(u) && u.role === 'admin')) errors.push("Faylda birorta admin yo'q");
  }

  return errors;
};

export default function AdminSettingsTab({ 
  cafeName = 'Premium Cafe', 
  setCafeName, 
  serviceFee = 10, 
  setServiceFee,
  tables = [],
  setTables,
  orders = [],
  setOrders,
  menuItems = [],
  setMenuItems,
  menuCategories = [],
  setMenuCategories,
  users = [],
  setUsers,
  inventory = [],
  setInventory,
  inventoryLogs = [],
  setInventoryLogs,
  auditLogs = [],
  setAuditLogs,
  currentUser,
  // Ega (src/utils/adminRights.ts): zaxiradan tiklash, zavod holati va Telegram sozlamasi - faqat Ega
  isOwner = false,
  ownerId = null,
  requireAdminOverride,
  requireOwnerConfirm,
  addAuditLog 
}) {
  // Promo-kodlar: cheklar tarixi tozalanganda ishlatilgan soni saqlanadi (src/utils/promo.ts)
  const [promos, setPromos] = useSticky(PROMOS_KEY, []);
  const [tempCafeName, setTempCafeName] = useState(cafeName || '');
  const [tempServiceFee, setTempServiceFee] = useState(
    serviceFee !== undefined ? String(serviceFee) : '10'
  );
  const [newTableName, setNewTableName] = useState('');
  const [showQrSheet, setShowQrSheet] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  // Telegram Bot sozlamalari (Bevoista localStorage bilan ishlaydi)
  const [telegramConfig, setTelegramConfig] = useState(readTelegramConfig);
  const [showBotToken, setShowBotToken] = useState(false);
  const [tgStatus, setTgStatus] = useState({ loading: false, message: '', isError: false });

  useEffect(() => {
    try {
      window.localStorage.setItem('pos_telegram_config', JSON.stringify(telegramConfig));
      localWrite('pos_telegram_config', telegramConfig);
    } catch {
      // ignore storage error
    }
  }, [telegramConfig]);

  const safeTables = Array.isArray(tables) ? tables : [];
  const safeOrders = Array.isArray(orders) ? orders : [];

  const activeTableNames = safeOrders
    .filter(o => o && !CLOSED_ORDER_STATUSES.includes(o.status))
    .map(o => o.table);

  const handleSaveSettings = (e) => {
    e.preventDefault();
    const cleanedName = tempCafeName.trim();
    const feeNumber = Number(tempServiceFee);

    if (!cleanedName) {
      notify("Iltimos, Kafe nomini kiriting!");
      return;
    }

    if (isNaN(feeNumber) || feeNumber < 0 || feeNumber > 100) {
      notify("Xizmat haqi 0% va 100% oralig'ida bo'lishi kerak!");
      return;
    }

    if (typeof setCafeName === 'function') setCafeName(cleanedName);
    if (typeof setServiceFee === 'function') setServiceFee(feeNumber);

    if (typeof addAuditLog === 'function') {
      addAuditLog(
        "Sozlamalar yangilandi", 
        `Kafe nomi: "${cleanedName}", Xizmat haqi: ${feeNumber}%`
      );
    }

    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 2500);
  };

  // ==========================================
  // TELEGRAM ICHKI FUNKSIYALARI
  // ==========================================
  // Telegram - Eganing nazorat kanali: boshqa admin xabarlarni o'ziga burib qo'ya olmasin
  const updateTgField = (field, value) => {
    if (!isOwner) {
      notify("🔒 Telegram sozlamalarini faqat Ega o'zgartiradi.");
      return;
    }
    setTelegramConfig(prev => ({
      ...DEFAULT_TELEGRAM_CONFIG,
      ...(prev || {}),
      [field]: value
    }));
  };

  const handleAutoDetectChatId = async () => {
    const cleanToken = String(telegramConfig?.botToken || '').trim();
    if (!cleanToken) {
      setTgStatus({ loading: false, message: '❌ Avval Bot Tokenni kiriting!', isError: true });
      return;
    }

    setTgStatus({ loading: true, message: 'Telegram bot tekshirilmoqda...', isError: false });

    // Yagona joy: src/utils/telegramNotifier.js (B12)
    const res = await detectTelegramChatId(cleanToken);
    if (res.ok) {
      updateTgField('chatId', res.chatId);
      updateTgField('enabled', true);
      setTgStatus({
        loading: false,
        message: `✅ Topildi! "${res.chatName}" (ID: ${res.chatId}) avtomatik ulandi.`,
        isError: false
      });
    } else {
      setTgStatus({ loading: false, message: `❌ ${res.error}`, isError: true });
    }
  };

  const handleSendTestTelegram = async () => {
    const cleanToken = String(telegramConfig?.botToken || '').trim();
    const rawChatIds = String(telegramConfig?.chatId || '').trim();

    if (!cleanToken || !rawChatIds) {
      setTgStatus({ loading: false, message: '❌ Bot Token va Chat ID ni kiriting!', isError: true });
      return;
    }

    setTgStatus({ loading: true, message: 'Sinov xabari yuborilmoqda...', isError: false });

    const testHtml = [
      `🚀 <b>TELEGRAM BOT MUVAFFAQIYATLI ULANDI!</b>`,
      `━━━━━━━━━━━━━━━━━━`,
      `🏪 <b>Kafe:</b> ${escapeHtml(cafeName)}`,
      `👤 <b>Tekshiruvchi:</b> ${escapeHtml(currentUser?.name || 'Admin')}`,
      `🕒 <b>Vaqt:</b> ${new Date().toLocaleString()}`,
      `━━━━━━━━━━━━━━━━━━`,
      `✅ Endi xodimlarning har bir amali (jonli jurnal), smena hisobotlari (Z-Otchyot), qarzlar, chegirmalar va ombor ogohlantirishlari shu yerga kelib tushadi!`
    ].join('\n');

    const res = await sendTelegramMessage(testHtml, 'test', telegramConfig);
    if (res.ok) {
      setTgStatus({ loading: false, message: '✅ Sinov xabari Telegramingizga muvaffaqiyatli yuborildi!', isError: false });
    } else {
      setTgStatus({ loading: false, message: `❌ Xatolik: ${res.error}`, isError: true });
    }
  };

  // ==========================================
  // STOLLAR VA ZAXIRA BOSHQARUVI
  // ==========================================
  const handleAddTable = (e) => {
    e.preventDefault();
    const trimmed = newTableName.trim();
    if (!trimmed) return;

    if (safeTables.some(t => t.toLowerCase() === trimmed.toLowerCase())) {
      notify(`"${trimmed}" nomli stol allaqachon mavjud!`);
      return;
    }

    if (typeof setTables === 'function') {
      setTables(prev => [...(Array.isArray(prev) ? prev : []), trimmed]);
    }
    if (typeof addAuditLog === 'function') {
      addAuditLog("Yangi stol qo'shildi", `"${trimmed}" zalga qo'shildi`);
    }
    setNewTableName('');
  };

  const handleDeleteTable = async (tableName) => {
    if (activeTableNames.includes(tableName)) {
      notify(`⛔️ "${tableName}" da hozir yopilmagan faol buyurtma bor! Avval stol hisobini yoping.`);
      return;
    }

    if (await confirmAsync(`Rostdan ham "${tableName}" ni zal ro'yxatidan o'chirmoqchimisiz?`)) {
      if (typeof setTables === 'function') {
        setTables(prev => (Array.isArray(prev) ? prev : []).filter(t => t !== tableName));
      }
      if (typeof addAuditLog === 'function') {
        addAuditLog("Stol o'chirildi", `"${tableName}" zal ro'yxatidan o'chirildi`);
      }
    }
  };

  const handleExportBackup = () => {
    // PIN kodlar (xeshi ham), ikki bosqichli kirish siri va Telegram tokeni faylga yozilmaydi (B5)
    const safeUsersForExport = (Array.isArray(users) ? users : []).map(u =>
      u && typeof u === 'object' ? stripTwoFactor(stripPin(u)) : u
    );
    const { botToken: _botToken, ...safeTelegramConfig } = telegramConfig || {};

    const backupPayload = {
      version: '3.0',
      exportedAt: new Date().toISOString(),
      cafeName,
      serviceFee,
      tables: safeTables,
      menuCategories,
      menuItems,
      users: safeUsersForExport,
      inventory,
      inventoryLogs,
      orders: safeOrders,
      auditLogs,
      telegramConfig: safeTelegramConfig
    };

    const blob = new Blob([JSON.stringify(backupPayload, null, 2)], {
      type: 'application/json;charset=utf-8'
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${(cafeName || 'cafe').toLowerCase().replace(/\s+/g, '-')}-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleImportBackup = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!isOwner) {
      e.target.value = '';
      notify("⛔️ Zaxiradan tiklashni faqat Ega bajaradi.");
      return;
    }

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const parsed = JSON.parse(event.target?.result);
        const problems = validateBackup(parsed);
        if (problems.length > 0) {
          notify(`❌ Zaxira fayli rad etildi:\n\n• ${problems.slice(0, 6).join('\n• ')}`);
          return;
        }

        if (!await confirmAsync("⚠️ Diqqat! Tanlangan zaxira faylidagi ma'lumotlar hozirgi baza ustiga yoziladi. Tasdiqlaysizmi?")) {
          return;
        }

        const applyRestore = () => {
          if (parsed.cafeName && typeof setCafeName === 'function') setCafeName(String(parsed.cafeName));
          if (parsed.serviceFee !== undefined && typeof setServiceFee === 'function') setServiceFee(Number(parsed.serviceFee));
          if (Array.isArray(parsed.tables) && typeof setTables === 'function') setTables(parsed.tables);
          if (Array.isArray(parsed.menuCategories) && typeof setMenuCategories === 'function') setMenuCategories(parsed.menuCategories);
          if (Array.isArray(parsed.menuItems) && typeof setMenuItems === 'function') setMenuItems(parsed.menuItems);
          if (Array.isArray(parsed.users) && typeof setUsers === 'function') {
            const fileHasPins = parsed.users.some(u => u && u.pin !== undefined);
            // Ega (tiklayotgan odam) har doim qoladi: fayldagi ro'yxatda bo'lmasa ham, admin bo'lib
            const keepOwner = (list, prev) => {
              const owner = (Array.isArray(prev) ? prev : []).find(c => c && ownerId && userIdOf(c) === ownerId);
              if (!owner) return list;
              const rest = list.filter(u => !(u && userIdOf(u) === ownerId));
              return [...rest, owner];
            };
            // Ikki bosqichli kirish fayldan hech qachon olinmaydi: qurilmadagi hozirgisi saqlanadi
            const findCurrent = (list, u) =>
              (Array.isArray(list) ? list : []).find(c => c && u && String(c.id) === String(u.id));
            if (fileHasPins) {
              // Eski formatdagi fayl: ochiq PIN'lar darhol xeshga o'tkaziladi
              setUsers(prev => keepOwner(migrateUserPins(parsed.users).map(u =>
                u && typeof u === 'object' ? keepTwoFactorFrom(u, findCurrent(prev, u)) : u
              ), prev));
            } else {
              // Yangi formatda PIN yo'q: hozirgi PIN kodlar saqlanadi, PIN-siz yangi xodim qo'shilmaydi
              setUsers(prev => {
                const current = Array.isArray(prev) ? prev : [];
                return keepOwner(parsed.users
                  .map(u => {
                    const existing = findCurrent(current, u);
                    return existing ? keepTwoFactorFrom(copyPinFrom(u, existing), existing) : null;
                  })
                  .filter(Boolean)
                  .concat(current.filter(c => c && !parsed.users.some(u => String(u.id) === String(c.id)))), current);
              });
            }
          }
          if (Array.isArray(parsed.inventory) && typeof setInventory === 'function') setInventory(parsed.inventory);
          if (Array.isArray(parsed.inventoryLogs) && typeof setInventoryLogs === 'function') setInventoryLogs(parsed.inventoryLogs);
          if (Array.isArray(parsed.orders) && typeof setOrders === 'function') setOrders(parsed.orders);
          if (isPlainObject(parsed.telegramConfig)) {
            // Fayldagi token bo'lmasa, hozirgi token saqlanadi
            setTelegramConfig(prev => ({
              ...prev,
              ...parsed.telegramConfig,
              botToken: parsed.telegramConfig.botToken || prev?.botToken || ''
            }));
          }
          if (typeof addAuditLog === 'function') {
            addAuditLog('Zaxira tiklandi', `Fayl: ${file.name} (${parsed.exportedAt || "sana noma'lum"})`);
          }
          notify("✅ Zaxira nusxa muvaffaqiyatli tiklandi!");
        };

        if (typeof requireOwnerConfirm === 'function') {
          requireOwnerConfirm('Zaxira nusxadan bazani tiklash', applyRestore);
        } else {
          notify("⛔️ Zaxiradan tiklashni faqat Ega bajaradi.");
        }
      } catch {
        notify("❌ Xatolik! Tanlangan fayl yaroqsiz yoki buzilgan.");
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleClearOrdersOnly = () => {
    const performClear = async () => {
      // Ochiq cheklar va qarzlar saqlanadi: faqat yopilgan (to'langan/arxiv) cheklar o'chiriladi
      if (await confirmAsync("⚠️ To'langan, arxivdagi va bekor qilingan cheklar tarixi o'chiriladi. Ochiq cheklar va qarzlar saqlanadi. Tasdiqlaysizmi?")) {
        if (typeof setOrders === 'function') {
          let removed = [];
          setOrders(prev => {
            const list = Array.isArray(prev) ? prev : [];
            removed = list.filter(o => o && [ORDER_STATUS.PAID, ORDER_STATUS.ARCHIVED, ORDER_STATUS.CANCELLED].includes(o.status));
            return list.filter(
              o => o && ![ORDER_STATUS.PAID, ORDER_STATUS.ARCHIVED, ORDER_STATUS.CANCELLED].includes(o.status)
            );
          });
          // Ishlatilgan kupon o'chgan chek bilan qayta ishlab qolmasin: ishlatish soni promo-kod yozuviga o'tadi
          const changed = archiveUsesBeforeClear(promos, removed, Date.now(), currentUser?.name || 'Admin');
          if (changed.length > 0) {
            const byId = new Map(changed.map(p => [p.id, p]));
            setPromos(prev => (Array.isArray(prev) ? prev : []).map(p => (p && byId.has(p.id) ? byId.get(p.id) : p)));
          }
        }
        if (typeof addAuditLog === 'function') {
          addAuditLog('Cheklar tarixi tozalandi', "To'langan va arxivdagi cheklar o'chirildi");
        }
        notify("✅ Cheklar tarixi tozalandi!");
      }
    };

    if (typeof requireAdminOverride === 'function') {
      requireAdminOverride("Barcha cheklar tarixini o'chirish", performClear, 'adminClearOrders');
    } else {
      performClear();
    }
  };

  const handleFactoryReset = () => {
    if (!isOwner) {
      notify("⛔️ Tizimni zavod holatiga faqat Ega qaytaradi.");
      return;
    }
    const performReset = async () => {
      if (await confirmAsync("🛑 Barcha ma'lumotlar o'chirilib, dastur zavod holatiga qaytadi. Davom etamizmi?")) {
        window.localStorage.clear();
        window.location.reload();
      }
    };

    if (typeof requireOwnerConfirm === 'function') {
      requireOwnerConfirm("Tizimni zavod holatiga qaytarish", performReset);
    } else {
      notify("⛔️ Tizimni zavod holatiga faqat Ega qaytaradi.");
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 animate-fade-in">
      
      {/* 1-BLOK: ASOSIY SOZLAMALAR */}
      <div className="bg-white dark:bg-gray-800 rounded-3xl p-6 md:p-8 shadow-xs border border-gray-100 dark:border-gray-700">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 mb-6">
          <div>
            <h2 className="text-xl font-black text-gray-900 dark:text-white">
              ⚙️ Umumiy Tizim Sozlamalari
            </h2>
            <p className="text-xs font-bold text-gray-500 mt-1">
              Chekda chiqadigan kafe nomi va xizmat ko'rsatish foizi
            </p>
          </div>
          {saveSuccess && (
            <span className="px-4 py-2 rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300 font-black text-xs animate-bounce">
              ✅ Sozlamalar saqlandi!
            </span>
          )}
        </div>
        
        <form onSubmit={handleSaveSettings} className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">
                Kafe / Restoran Nomi (Chek uchun) *
              </label>
              <input 
                type="text" 
                required
                value={tempCafeName}
                onChange={(e) => setTempCafeName(e.target.value)}
                className="w-full p-4 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 font-black text-gray-900 dark:text-white outline-hidden focus:border-brand-500 transition"
                placeholder="Masalan: Rayhon Milliy Taomlar"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">
                Ofitsiant Xizmat Haqi Foizi (%) *
              </label>
              <div className="space-y-2">
                <input 
                  type="number" 
                  min="0" 
                  max="100"
                  step="any"
                  required
                  value={tempServiceFee}
                  onChange={(e) => setTempServiceFee(e.target.value)}
                  className="w-full p-4 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 font-black text-gray-900 dark:text-white outline-hidden focus:border-brand-500 transition text-lg"
                />
                <div className="flex gap-2">
                  {[0, 5, 10, 12, 15, 20].map(pct => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => setTempServiceFee(String(pct))}
                      className={`flex-1 py-1.5 rounded-lg font-black text-xs border transition ${
                        Number(tempServiceFee) === pct
                          ? 'bg-brand-600 text-white border-brand-600'
                          : 'bg-gray-50 dark:bg-gray-900 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700'
                      }`}
                    >
                      {pct}%
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <button 
            type="submit" 
            className="w-full sm:w-auto px-8 bg-brand-600 hover:bg-brand-700 text-white font-black py-4 rounded-xl shadow-lg shadow-brand-600/30 transition active:scale-95 uppercase tracking-wider text-sm"
          >
            💾 O'zgarishlarni Saqlash
          </button>
        </form>
      </div>

      {/* 2-BLOK: TELEGRAM BOT XABARNOMA MARKAZI */}
      <div className="bg-white dark:bg-gray-800 rounded-3xl p-6 md:p-8 shadow-xs border-2 border-sky-100 dark:border-sky-900/40 space-y-6">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-gray-100 dark:border-gray-700 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-sky-500 text-white flex items-center justify-center text-2xl shadow-md shadow-sky-500/30">
              ✈️
            </div>
            <div>
              <h3 className="text-xl font-black text-gray-900 dark:text-white">
                Telegram Bot Xabarnoma Tizimi
              </h3>
              <p className="text-xs font-bold text-gray-500 mt-0.5">
                Har bir amal, Z-Otchyot, nasiya qarzlar, chegirmalar va ombor qoldig'i haqida rahbar Telegramiga jonli hisobot
              </p>
              {!isOwner && (
                <p className="text-[11px] font-black text-amber-600 dark:text-amber-400 mt-1">
                  🔒 Faqat Ega o'zgartiradi (bu - Eganing nazorat kanali). Siz faqat ko'rasiz.
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => updateTgField('enabled', !telegramConfig?.enabled)}
            className={`px-5 py-2.5 rounded-2xl font-black text-xs uppercase tracking-wider transition active:scale-95 flex items-center gap-2 ${
              telegramConfig?.enabled
                ? 'bg-emerald-500 text-white shadow-md shadow-emerald-500/30'
                : 'bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300'
            }`}
          >
            <span>{telegramConfig?.enabled ? '🟢 Yoqilgan (Faol)' : "⚪️ O'chirilgan"}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
              1. Telegram Bot Token (@BotFather dan olinadi)
            </label>
            <div className="relative">
              <input
                type={showBotToken && isOwner ? 'text' : 'password'}
                value={isOwner ? (telegramConfig?.botToken || '') : (telegramConfig?.botToken ? '••••••••••••' : '')}
                onChange={e => updateTgField('botToken', e.target.value)}
                readOnly={!isOwner}
                placeholder="Masalan: 7123456789:AAH..."
                className="w-full pl-4 pr-11 py-3.5 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 font-bold text-xs sm:text-sm text-gray-900 dark:text-white outline-hidden focus:border-sky-500 read-only:opacity-70"
              />
              {isOwner && (
                <button
                  type="button"
                  onClick={() => setShowBotToken(prev => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 dark:hover:text-white text-sm"
                >
                  {showBotToken ? '🙈' : '👁'}
                </button>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
              2. Rahbar Chat ID (Yoki Guruh ID)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={telegramConfig?.chatId || ''}
                onChange={e => updateTgField('chatId', e.target.value)}
                readOnly={!isOwner}
                placeholder="Masalan: 123456789"
                className="flex-1 min-w-0 p-3.5 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 font-black text-xs sm:text-sm text-gray-900 dark:text-white outline-hidden focus:border-sky-500"
              />
              <button
                type="button"
                onClick={handleAutoDetectChatId}
                disabled={tgStatus.loading || !isOwner}
                className="px-4 py-3.5 rounded-xl bg-sky-100 dark:bg-sky-900/40 hover:bg-sky-200 text-sky-700 dark:text-sky-300 font-black text-xs whitespace-nowrap transition active:scale-95 disabled:opacity-50"
              >
                🔍 ID ni topish
              </button>
            </div>
          </div>
        </div>

        <div>
          <p className="text-xs font-black uppercase tracking-wider text-gray-400 mb-3">
            Qaysi holatlarda Telegramga xabar yuborilsin?
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {[
              { key: 'notifyOnActivity', icon: '📡', title: 'Har bir amal (jonli jurnal)', desc: "Kirish-chiqish, buyurtma, dozakaz, oshxona, to'lov, ombor, xodim, menyu va sozlamalar" },
              { key: 'notifyOnZReport', icon: '📊', title: 'Z-Otchyot (Smena yopilganda)', desc: 'Kunlik tushum, tannarx va sof foyda' },
              { key: 'notifyOnDebt', icon: '📝', title: 'Nasiya (Qarz) cheklari', desc: 'Mijoz qarzga yozdirganda darhol xabar' },
              { key: 'notifyOnDiscount', icon: '🎁', title: 'Chegirma (Skidka) berilganda', desc: 'Kassir chegirma qilgan cheklar nazorati' },
              { key: 'notifyOnLowStock', icon: '⚠️', title: 'Ombor kam qolganda', desc: 'Masalliq qizil chegaradan tushganda' },
              { key: 'notifyOnEverySale', icon: '🧾', title: 'Har bir yopilgan chekda', desc: "Har bir chek taomlari bilan batafsil (jurnalda qisqa qatori bor)" },
              { key: 'notifyOnSecurity', icon: '🛡️', title: 'Xavfsizlik amallarida', desc: "Muhim o'chirish va Admin tasdiqlari" }
            ].map(opt => {
              const isChecked = Boolean(telegramConfig?.[opt.key]);
              return (
                <label
                  key={opt.key}
                  onClick={() => updateTgField(opt.key, !isChecked)}
                  className={`p-3.5 rounded-2xl border-2 cursor-pointer transition flex items-start gap-3 select-none ${
                    isChecked
                      ? 'border-sky-500 bg-sky-50/50 dark:bg-sky-900/20'
                      : 'border-gray-100 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/40 opacity-75'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => {}}
                    className="mt-1 w-4 h-4 accent-sky-600"
                  />
                  <div>
                    <p className="font-black text-xs text-gray-900 dark:text-white flex items-center gap-1.5">
                      <span>{opt.icon}</span> {opt.title}
                    </p>
                    <p className="text-[11px] font-bold text-gray-400 mt-0.5">
                      {opt.desc}
                    </p>
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        {tgStatus.message && (
          <div className={`p-3.5 rounded-2xl text-xs font-black ${
            tgStatus.isError
              ? 'bg-red-50 text-red-600 dark:bg-red-900/30 dark:text-red-300 border border-red-200 dark:border-red-800'
              : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
          }`}>
            {tgStatus.message}
          </div>
        )}

        <div className="flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3 pt-2 border-t border-gray-100 dark:border-gray-700">
          <div className="text-[11px] font-bold text-gray-400 leading-relaxed">
            💡 1) <b>@BotFather</b> dan Token oling. 2) Botingizga kirib <b>Start</b> bosing (guruh uchun: botni guruhga qo'shing). 3) <b>"🔍 ID ni topish"</b> tugmasini bosing. Bir nechta ID ni vergul bilan yozish mumkin.
          </div>

          <button
            type="button"
            onClick={handleSendTestTelegram}
            disabled={tgStatus.loading}
            className="px-6 py-3.5 rounded-xl bg-sky-500 hover:bg-sky-600 text-white font-black text-xs uppercase tracking-wider shadow-lg shadow-sky-500/30 transition active:scale-95 whitespace-nowrap disabled:opacity-50"
          >
            🚀 Sinov Xabarini Yuborish
          </button>
        </div>
      </div>

      {/* 3-BLOK: ZAL STOLLARINI BOSHQARISH */}
      {safeTables.length > 0 && (
        <div className="bg-white dark:bg-gray-800 rounded-3xl p-6 md:p-8 shadow-xs border border-gray-100 dark:border-gray-700 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <h3 className="text-lg font-black text-gray-900 dark:text-white">
              🪑 Zal Stollari va Kabinalar Boshqaruvi ({safeTables.length} ta)
            </h3>
            <button
              type="button"
              onClick={() => setShowQrSheet(true)}
              className="px-4 py-2.5 rounded-xl bg-gray-900 dark:bg-white hover:bg-gray-700 dark:hover:bg-gray-200 text-white dark:text-gray-900 font-black text-xs uppercase tracking-wider shadow-md transition active:scale-95 whitespace-nowrap"
            >
              🖨️ QR stikerlar
            </button>
          </div>

          <form onSubmit={handleAddTable} className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={newTableName}
              onChange={e => setNewTableName(e.target.value)}
              placeholder="Yangi stol yoki xona nomi (Masalan: 16-Stol yoki VIP-1)"
              className="flex-1 p-3.5 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 font-bold text-sm text-gray-900 dark:text-white outline-hidden focus:border-amber-500"
            />
            <button
              type="submit"
              className="px-6 py-3.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-black text-sm shadow-md transition active:scale-95 whitespace-nowrap"
            >
              + Stol Qo'shish
            </button>
          </form>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
            {safeTables.map(tName => {
              const isBusy = activeTableNames.includes(tName);
              return (
                <div
                  key={tName}
                  className={`p-3 rounded-xl border flex justify-between items-center gap-2 ${
                    isBusy
                      ? 'bg-amber-50 dark:bg-amber-900/20 border-amber-300 dark:border-amber-700'
                      : 'bg-gray-50 dark:bg-gray-900/60 border-gray-200 dark:border-gray-700'
                  }`}
                >
                  <div className="truncate">
                    <span className="font-black text-xs sm:text-sm text-gray-800 dark:text-gray-200 block truncate">
                      {tName}
                    </span>
                    <span className="text-[10px] font-bold text-gray-400">
                      {isBusy ? '🔴 Band' : "🟢 Bo'sh"}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteTable(tName)}
                    className="w-7 h-7 rounded-lg bg-red-50 dark:bg-red-900/30 hover:bg-red-100 text-red-500 font-black text-xs flex items-center justify-center shrink-0 transition"
                  >
                    ✕
                  </button>
                </div>
              );
            })}
          </div>

          {showQrSheet && (
            <QrStickerSheet
              tables={safeTables}
              cafeName={cafeName}
              addAuditLog={addAuditLog}
              onClose={() => setShowQrSheet(false)}
            />
          )}
        </div>
      )}

      {/* QR-BUYURTMA HIMOYASI: band stol va "faqat kafe ichidan" */}
      <QrSecuritySection addAuditLog={addAuditLog} tables={safeTables} />

      {/* MIJOZ TELEFONI: kafening Telegram boti orqali tasdiqlash (supabase/phone.sql, Edge Function) */}
      <CustomerBotSection />

      {/* XODIMLAR KIRISHI: smena boshida Telegram kodi, chegirma chegarasi (supabase/security.sql 10-bo'lim) */}
      <StaffSecuritySection users={users} isOwner={isOwner} addAuditLog={addAuditLog} />

      {/* MIJOZ ILOVASI: menyu, olib ketish, stol bron, bonus (supabase/app.sql, src/app/) */}
      <CustomerAppSection addAuditLog={addAuditLog} />

      {/* KIOSKLAR: kafe ichidagi sensorli ekran (supabase/security.sql 9-bo'lim, supabase/kiosk.sql, src/kiosk/) */}
      <KioskSection addAuditLog={addAuditLog} />

      {/* BULUT SINXRONLASH */}
      <AdminSyncSection />

      {/* 4-BLOK: BACKUP & RESTORE */}
      <div className="bg-white dark:bg-gray-800 rounded-3xl p-6 md:p-8 shadow-xs border border-gray-100 dark:border-gray-700 space-y-5">
        <h3 className="text-lg font-black text-gray-900 dark:text-white">
          💾 Ma'lumotlar Bazasini Zaxiralash (Backup & Restore)
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <button
            type="button"
            onClick={handleExportBackup}
            className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-900/30 hover:bg-emerald-100 border-2 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 font-black text-sm flex items-center justify-center gap-3 transition active:scale-95"
          >
            <span className="text-2xl">📥</span>
            <span>Zaxira Nusxa Yuklab Olish (.json)</span>
          </button>

          {isOwner ? (
            <label className="p-4 rounded-2xl bg-brand-50 dark:bg-brand-900/30 hover:bg-brand-100 border-2 border-brand-200 dark:border-brand-800 text-brand-700 dark:text-brand-300 font-black text-sm flex items-center justify-center gap-3 cursor-pointer transition active:scale-95">
              <span className="text-2xl">📤</span>
              <span>Zaxiradan Tiklash (.json)</span>
              <input type="file" accept=".json" onChange={handleImportBackup} className="hidden" />
            </label>
          ) : (
            <div className="p-4 rounded-2xl bg-gray-50 dark:bg-gray-900/40 border-2 border-dashed border-gray-200 dark:border-gray-700 text-gray-400 font-black text-xs flex items-center justify-center gap-2 text-center">
              🔒 Zaxiradan tiklash - faqat Ega
            </div>
          )}
        </div>
      </div>

      {/* 5-BLOK: XAVFLI HUDUD */}
      <div className="bg-red-50/60 dark:bg-red-900/10 rounded-3xl p-6 md:p-8 border-2 border-red-200 dark:border-red-900/40 space-y-4">
        <h3 className="text-lg font-black text-red-700 dark:text-red-400">
          ⚠️ Xavfli Hudud (Tizimni Tozalash)
        </h3>
        <div className="flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            onClick={handleClearOrdersOnly}
            className="flex-1 py-3.5 px-5 rounded-xl bg-white dark:bg-gray-800 hover:bg-red-100 text-red-600 border border-red-300 dark:border-red-800 font-black text-xs uppercase tracking-wider transition active:scale-95"
          >
            🧹 Faqat Cheklar Tarixini Tozalash
          </button>

          <button
            type="button"
            onClick={handleFactoryReset}
            disabled={!isOwner}
            title={isOwner ? undefined : 'Faqat Ega'}
            className="flex-1 py-3.5 px-5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-black text-xs uppercase tracking-wider shadow-lg shadow-red-600/20 transition active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {isOwner ? '🧨 Tizimni Zavod Holatiga Qaytarish' : '🔒 Zavod holati - faqat Ega'}
          </button>
        </div>
      </div>

    </div>
  );
}