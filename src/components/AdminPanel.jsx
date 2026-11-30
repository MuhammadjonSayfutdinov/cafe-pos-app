import React, { useState, useMemo } from 'react';
import useSticky from '../hooks/useSticky';
import AdminMenuTab from './AdminMenuTab';
import AdminCategoriesTab from './AdminCategoriesTab';
import AdminUsersTab from './AdminUsersTab';
import AdminAuditLogsTab from './AdminAuditLogsTab';
import AdminSettingsTab from './AdminSettingsTab';
import PinRulesPanel from './PinRulesPanel';
import AdminPromoTab from './AdminPromoTab';
import { SidebarSection, SidebarSubItem, useSidebar } from './AppSidebar';
import { OWNER_KEY, hasRight, isOwnerUser, resolveOwnerId, userIdOf } from '../utils/adminRights';
import { LEGACY_OVERRIDE_KEY, PIN_RULES_KEY, countPinRules, resolvePinRules } from '../utils/pinRules';

// Boshqaruv bo'limi -> kerakli huquq (null - har bir adminga ochiq: o'z profili va PIN himoyasini ko'rish)
const TAB_RIGHT = { menu: 'menu', categories: 'categories', users: null, pin: null, logs: 'logs', promo: 'settings', settings: 'settings' };

export default function AdminPanel({ 
  menuItems, 
  setMenuItems, 
  menuCategories, 
  setMenuCategories, 
  users, 
  setUsers,
  orders,
  setOrders,
  tables,
  setTables,
  inventory,
  setInventory,
  inventoryLogs,
  setInventoryLogs,
  auditLogs,
  setAuditLogs,
  // Admin PIN himoyasi (har amal alohida) va Ega: App.jsx dan (src/utils/pinRules.ts, adminRights.ts)
  pinRules,
  onChangePinRules,
  ownerId,
  setOwnerRecord,
  cafeName,
  setCafeName,
  serviceFee,
  setServiceFee,
  currentUser,
  requireAdminOverride,
  requireOwnerConfirm,
  addAuditLog
}) {
  // Boshlang'ich oyna sifatida 'Taomlar' bo'limi ochiladi (yopiq bo'lsa - birinchi ochiq bo'lim)
  const [activeTab, setActiveTab] = useState('menu');

  // ==========================================
  // 1. ZAXIRA XOTIRA (AGAR APP.JSX DAN PROP UZILGAN BO'LSA)
  // ==========================================
  const [stickyMenu, setStickyMenu] = useSticky('pos_menu', []);
  const [stickyCategories, setStickyCategories] = useSticky('pos_categories', ['Asosiy', 'Ichimlik', 'Shirinlik']);
  const [stickyUsers, setStickyUsers] = useSticky('pos_users', []);
  const [stickyOrders, setStickyOrders] = useSticky('pos_orders', []);
  const [stickyTables, setStickyTables] = useSticky('pos_tables', []);
  const [stickyInventory, setStickyInventory] = useSticky('pos_inventory', []);
  const [stickyInventoryLogs, setStickyInventoryLogs] = useSticky('pos_inventory_logs', []);
  const [stickyAuditLogs, setStickyAuditLogs] = useSticky('pos_audit_logs', []);
  const [stickyCafeName, setStickyCafeName] = useSticky('pos_cafe_name', 'Premium Cafe');
  const [stickyServiceFee, setStickyServiceFee] = useSticky('pos_service_fee', 10);
  const [stickyOverride] = useSticky(LEGACY_OVERRIDE_KEY, true);
  const [stickyPinRules] = useSticky(PIN_RULES_KEY, null);
  const [stickyOwner, setStickyOwner] = useSticky(OWNER_KEY, null);

  // Xavfsiz massivlar va funksiyalar
  const safeMenuItems = Array.isArray(menuItems) ? menuItems : (Array.isArray(stickyMenu) ? stickyMenu : []);
  const safeCategories = Array.isArray(menuCategories) && menuCategories.length > 0 
    ? menuCategories 
    : (Array.isArray(stickyCategories) && stickyCategories.length > 0 ? stickyCategories : ['Asosiy']);
  const safeUsers = Array.isArray(users) ? users : (Array.isArray(stickyUsers) ? stickyUsers : []);
  const safeOrders = Array.isArray(orders) ? orders : (Array.isArray(stickyOrders) ? stickyOrders : []);
  const safeTables = Array.isArray(tables) ? tables : (Array.isArray(stickyTables) ? stickyTables : []);
  const safeInventory = Array.isArray(inventory) ? inventory : (Array.isArray(stickyInventory) ? stickyInventory : []);
  const safeInventoryLogs = Array.isArray(inventoryLogs) ? inventoryLogs : (Array.isArray(stickyInventoryLogs) ? stickyInventoryLogs : []);
  const safeAuditLogs = Array.isArray(auditLogs) ? auditLogs : (Array.isArray(stickyAuditLogs) ? stickyAuditLogs : []);

  const resolvedCafeName = cafeName !== undefined ? cafeName : stickyCafeName;
  const resolvedServiceFee = serviceFee !== undefined ? serviceFee : stickyServiceFee;
  const resolvedPinRules = pinRules || resolvePinRules(stickyPinRules, stickyOverride);
  const resolvedOwnerId = ownerId !== undefined ? ownerId : resolveOwnerId(safeUsers, stickyOwner);
  const updateOwnerRecord = typeof setOwnerRecord === 'function' ? setOwnerRecord : setStickyOwner;
  // Huquqlar bazadagi eng so'nggi yozuvdan (Ega boshqa qurilmada o'zgartirgan bo'lishi mumkin)
  const actor = (currentUser && safeUsers.find(u => u && userIdOf(u) === userIdOf(currentUser))) || currentUser;
  const isOwner = isOwnerUser(actor, resolvedOwnerId);
  const ownerUser = safeUsers.find(u => u && userIdOf(u) === resolvedOwnerId) || null;
  const pinCount = countPinRules(resolvedPinRules);

  const updateMenuItems = typeof setMenuItems === 'function' ? setMenuItems : setStickyMenu;
  const updateCategories = typeof setMenuCategories === 'function' ? setMenuCategories : setStickyCategories;
  const updateUsers = typeof setUsers === 'function' ? setUsers : setStickyUsers;
  const updateOrders = typeof setOrders === 'function' ? setOrders : setStickyOrders;
  const updateTables = typeof setTables === 'function' ? setTables : setStickyTables;
  const updateInventory = typeof setInventory === 'function' ? setInventory : setStickyInventory;
  const updateInventoryLogs = typeof setInventoryLogs === 'function' ? setInventoryLogs : setStickyInventoryLogs;
  const updateAuditLogs = typeof setAuditLogs === 'function' ? setAuditLogs : setStickyAuditLogs;
  const updateCafeName = typeof setCafeName === 'function' ? setCafeName : setStickyCafeName;
  const updateServiceFee = typeof setServiceFee === 'function' ? setServiceFee : setStickyServiceFee;

  const handleAddAuditLog = (action, details) => {
    if (typeof addAuditLog === 'function') {
      addAuditLog(action, details);
    } else {
      updateAuditLogs(prev => [
        {
          id: `${Date.now()}_${Math.random()}`,
          date: new Date().toLocaleString(),
          action,
          details,
          userName: currentUser?.name || 'Admin',
          role: currentUser?.role || 'admin'
        },
        ...(Array.isArray(prev) ? prev : [])
      ]);
    }
  };

  // Stop-listdagi taomlar soni
  const stopListCount = useMemo(() => {
    return safeMenuItems.filter(item => item?.is_available === false).length;
  }, [safeMenuItems]);

  // Admin Panel bo'limlari
  const tabs = [
    { 
      id: 'menu', 
      label: 'Taomlar (Menyu)', 
      short: 'Taomlar',
      icon: '🍽️',
      badge: safeMenuItems.length,
      subBadge: stopListCount > 0 ? `${stopListCount} stop` : null
    },
    { 
      id: 'categories', 
      label: 'Kategoriyalar', 
      short: 'Toifalar',
      icon: '📁',
      badge: safeCategories.length
    },
    { 
      id: 'users', 
      // Xodim qo'shish huquqi yo'q admin bu yerda faqat o'z PIN'i va ikki bosqichli kirishini o'zgartiradi
      label: hasRight(actor, resolvedOwnerId, 'staff') || hasRight(actor, resolvedOwnerId, 'addAdmins')
        ? 'Xodimlar va Parollar'
        : 'Mening profilim',
      short: hasRight(actor, resolvedOwnerId, 'staff') || hasRight(actor, resolvedOwnerId, 'addAdmins') ? 'Xodimlar' : 'Profil',
      icon: '👥',
      badge: safeUsers.length
    },
    { 
      id: 'logs', 
      label: 'Tarix (Audit Logs)', 
      short: 'Tarix',
      icon: '🕵️‍♂️',
      badge: safeAuditLogs.length
    },
    {
      id: 'promo',
      label: 'Promo-kodlar',
      short: 'Promo',
      icon: '🎟️'
    },
    {
      id: 'pin',
      label: 'PIN himoyasi',
      short: 'PIN',
      icon: '🔐',
      badge: `${pinCount.on}/${pinCount.total}`
    },
    { 
      id: 'settings', 
      label: 'Tizim Sozlamalari', 
      short: 'Sozlamalar',
      icon: '⚙️'
    }
  ].filter(tab => !TAB_RIGHT[tab.id] || hasRight(actor, resolvedOwnerId, TAB_RIGHT[tab.id]));

  // Ega bo'limni yopsa (yoki bu admin uchun 'Taomlar' yopiq bo'lsa) - birinchi ochiq bo'lim
  const currentTab = tabs.some(t => t.id === activeTab) ? activeTab : (tabs[0]?.id || 'users');

  // Chap menyu bo'lsa (App.jsx -> AppSidebar), bo'limlar menyuda: telefonda esa tepadagi tugmalar qatori ham
  const sidebar = useSidebar();
  const hasSidebar = Boolean(sidebar);

  // Ega va PIN himoyasi holati (bosilsa - PIN himoyasi ro'yxati)
  const statusChips = (
    <>
      <div className="px-3 py-2 rounded-2xl border bg-brand-50 dark:bg-brand-500/10 border-brand-200/70 dark:border-brand-500/30 min-w-0">
        <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
          👑 Ega
        </p>
        <p className="text-xs font-bold mt-0.5 text-brand-700 dark:text-brand-300 truncate">
          {ownerUser ? String(ownerUser.name || 'Admin') : '—'}{isOwner ? ' (siz)' : ''}
        </p>
      </div>
      <button
        type="button"
        onClick={() => { setActiveTab('pin'); sidebar?.close(); }}
        className={`w-full text-left px-3 py-2 rounded-2xl border transition active:scale-95 min-w-0 ${
          pinCount.on > 0
            ? 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200/70 dark:border-emerald-800/50'
            : 'bg-red-50 dark:bg-red-900/20 border-red-200/70 dark:border-red-800/50'
        }`}
        title="Qaysi amalda PIN so'ralishini ko'rish"
      >
        <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
          Admin PIN himoyasi
        </p>
        <p className={`text-xs font-bold mt-0.5 truncate ${
          pinCount.on > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
        }`}>
          {pinCount.on > 0 ? `🔒 ${pinCount.on}/${pinCount.total} amal himoyalangan` : "🔓 Himoya o'chiq"}
        </p>
      </button>
    </>
  );

  return (
    <div className="bg-white dark:bg-gray-800 rounded-3xl shadow-xs border border-gray-100 dark:border-gray-700 min-h-[calc(100vh-140px)] flex flex-col overflow-hidden animate-fade-in">

      {/* CHAP MENYUDA: Boshqaruv bo'limlari (faol "Boshqaruv" bandi ostida) */}
      <SidebarSection>
        {tabs.map(tab => (
          <SidebarSubItem
            key={tab.id}
            icon={tab.icon}
            label={tab.label}
            short={tab.short}
            badge={tab.subBadge || tab.badge}
            tone={tab.subBadge ? 'alert' : undefined}
            active={currentTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
          />
        ))}
        <div className="md:hidden xl:block pt-2 space-y-1.5">
          {statusChips}
        </div>
      </SidebarSection>

      {/* ========================================== */}
      {/* TEPADA: BO'LIMLAR (telefonda; chap menyu bo'lmasa - hamma o'lchamda) */}
      {/* ========================================== */}
      <div className={`border-b border-gray-100 dark:border-gray-700 bg-gray-50/70 dark:bg-gray-900/40 p-2.5 sm:p-3 ${hasSidebar ? 'md:hidden' : ''}`}>
        <div className="flex gap-1.5 overflow-x-auto hide-scrollbar">
          {tabs.map(tab => {
            const isActive = currentTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 pl-3 pr-2.5 py-2 rounded-full text-xs sm:text-sm font-semibold whitespace-nowrap transition active:scale-95 ${
                  isActive
                    ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25'
                    : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-700 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                <span aria-hidden="true">{tab.icon}</span>
                <span>{tab.label}</span>
                {tab.subBadge && (
                  <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                    isActive ? 'bg-red-600 text-white' : 'bg-red-100 dark:bg-red-900/40 text-red-600 dark:text-red-400'
                  }`}>
                    {tab.subBadge}
                  </span>
                )}
                {tab.badge !== undefined && tab.badge !== null && (
                  <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                    isActive ? 'bg-white/25 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-300'
                  }`}>
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {!hasSidebar && (
          <div className="hidden md:grid grid-cols-2 gap-2 mt-2.5 max-w-xl">
            {statusChips}
          </div>
        )}
      </div>

      {/* ========================================== */}
      {/* ASOSIY KONTENT (TANLANGAN TAB) */}
      {/* ========================================== */}
      <div className="flex-1 min-w-0 p-3 md:p-6 bg-white dark:bg-gray-800 overflow-y-auto">
        
        {/* 1. TAOMLAR (MENU) BO'LIMI */}
        {currentTab === 'menu' && (
          <AdminMenuTab 
            menuItems={safeMenuItems} 
            setMenuItems={updateMenuItems} 
            menuCategories={safeCategories}
            inventory={safeInventory}
            addAuditLog={handleAddAuditLog}
          />
        )}
        
        {/* 2. KATEGORIYALAR BO'LIMI */}
        {currentTab === 'categories' && (
          <AdminCategoriesTab 
            menuCategories={safeCategories}
            setMenuCategories={updateCategories}
            menuItems={safeMenuItems}
            setMenuItems={updateMenuItems}
            addAuditLog={handleAddAuditLog}
          />
        )}
        
        {/* 3. XODIMLAR BO'LIMI */}
        {currentTab === 'users' && (
          <AdminUsersTab 
            users={safeUsers} 
            setUsers={updateUsers}
            orders={safeOrders}
            currentUser={actor}
            ownerId={resolvedOwnerId}
            setOwnerRecord={updateOwnerRecord}
            requireOwnerConfirm={requireOwnerConfirm}
            cafeName={resolvedCafeName}
            addAuditLog={handleAddAuditLog}
          />
        )}

        {/* 3.0 PROMO-KODLAR VA KUPONLAR (src/utils/promo.ts) */}
        {currentTab === 'promo' && (
          <AdminPromoTab
            orders={safeOrders}
            currentUser={actor}
            cafeName={resolvedCafeName}
            addAuditLog={handleAddAuditLog}
            canEdit={hasRight(actor, resolvedOwnerId, 'settings')}
          />
        )}

        {/* 3.1 ADMIN PIN HIMOYASI (har amal alohida, Telegram uslubidagi ro'yxat) */}
        {currentTab === 'pin' && (
          <PinRulesPanel
            rules={resolvedPinRules}
            canEdit={hasRight(actor, resolvedOwnerId, 'pinRules') && typeof onChangePinRules === 'function'}
            ownerName={ownerUser ? String(ownerUser.name || '') : ''}
            onChange={onChangePinRules}
          />
        )}

        {/* 4. TARIX (AUDIT LOGS) BO'LIMI */}
        {currentTab === 'logs' && (
          <AdminAuditLogsTab 
            auditLogs={safeAuditLogs}
            setAuditLogs={updateAuditLogs}
            currentUser={actor}
            isOwner={isOwner}
            requireOwnerConfirm={requireOwnerConfirm}
            requireAdminOverride={requireAdminOverride}
            addAuditLog={handleAddAuditLog}
          />
        )}

        {/* 5. SOZLAMALAR BO'LIMI */}
        {currentTab === 'settings' && (
          <AdminSettingsTab 
            cafeName={resolvedCafeName}
            setCafeName={updateCafeName}
            serviceFee={resolvedServiceFee}
            setServiceFee={updateServiceFee}
            tables={safeTables}
            setTables={updateTables}
            orders={safeOrders}
            setOrders={updateOrders}
            menuItems={safeMenuItems}
            setMenuItems={updateMenuItems}
            menuCategories={safeCategories}
            setMenuCategories={updateCategories}
            users={safeUsers}
            setUsers={updateUsers}
            inventory={safeInventory}
            setInventory={updateInventory}
            inventoryLogs={safeInventoryLogs}
            setInventoryLogs={updateInventoryLogs}
            auditLogs={safeAuditLogs}
            setAuditLogs={updateAuditLogs}
            currentUser={actor}
            isOwner={isOwner}
            ownerId={resolvedOwnerId}
            requireAdminOverride={requireAdminOverride}
            requireOwnerConfirm={requireOwnerConfirm}
            addAuditLog={handleAddAuditLog}
          />
        )}
        
      </div>
      
    </div>
  );
}