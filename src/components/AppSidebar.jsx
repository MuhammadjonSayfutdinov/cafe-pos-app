import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';

// ==========================================================================
// CHAP MENYU (admin va kassa uchun). Faqat ko'rinish: qaysi ekran ochiqligi App.jsx da qoladi.
//   - kompyuter (xl, 1280 px+): to'liq menyu, belgi + nom
//   - planshet (md-xl, 768-1279 px): ixcham ustun, belgi ostida qisqa nom
//   - telefon (<768 px): sarlavhadagi ☰ tugmasi bilan ochiladigan yon oyna
// Ekran o'z bo'limlarini (AdminPanel tablari, kassa bo'limlari) faol menyu bandi ostiga
// <SidebarSection> bilan qo'shadi (portal): tab holati komponentning o'zida qoladi.
// ==========================================================================

const SidebarContext = createContext(null);

// null - chap menyu yo'q (ofitsiant, oshxona...): komponent o'z tugmalarini avvalgidek ko'rsatadi
export const useSidebar = () => useContext(SidebarContext);

// Faol menyu bandi ostidagi joyga chiziladi (menyu bo'lmasa - hech narsa)
export function SidebarSection({ children }) {
  const ctx = useContext(SidebarContext);
  if (!ctx?.slot) return null;
  return createPortal(children, ctx.slot);
}

const hasBadge = (badge) => badge !== undefined && badge !== null && badge !== '' && badge !== 0;

const badgeClass = (tone, active) => {
  if (tone === 'alert') return 'bg-red-500 text-white';
  if (active) return 'bg-white/25 text-white';
  return 'bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400';
};

// Ichki band (ekran bo'limi yoki amal): to'liq menyuda qator, planshetda kichik belgi + qisqa nom
export function SidebarSubItem({ icon, label, short, badge, tone, active = false, onClick, title }) {
  const ctx = useContext(SidebarContext);
  return (
    <button
      type="button"
      title={title || label}
      aria-current={active ? 'page' : undefined}
      onClick={() => {
        if (typeof onClick === 'function') onClick();
        ctx?.close();
      }}
      className={`relative w-full flex items-center gap-2.5 rounded-xl font-semibold transition active:scale-[0.98]
        pl-2.5 pr-2 py-2 text-[13px]
        md:flex-col md:gap-0.5 md:px-1 md:py-1.5
        xl:flex-row xl:gap-2.5 xl:pl-2.5 xl:pr-2 xl:py-2 ${
        active
          ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300'
          : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-gray-900 dark:hover:text-white'
      }`}
    >
      <span className="w-6 shrink-0 text-center text-base leading-none" aria-hidden="true">{icon}</span>
      <span className="flex-1 min-w-0 text-left truncate md:hidden xl:block">{label}</span>
      <span className="hidden md:block xl:hidden w-full text-center truncate text-[9px] leading-tight">
        {short || label}
      </span>
      {hasBadge(badge) && (
        <span className={`shrink-0 min-w-5 px-1.5 py-0.5 rounded-full text-[10px] font-bold text-center leading-none
          md:absolute md:top-0.5 md:right-0.5 md:min-w-4 md:px-1 md:text-[9px]
          xl:static xl:min-w-5 xl:px-1.5 xl:text-[10px] ${
          tone === 'alert'
            ? 'bg-red-500 text-white'
            : active
              ? 'bg-brand-100 text-brand-700 dark:bg-brand-500/25 dark:text-brand-200'
              : 'bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400'
        }`}>
          {badge}
        </span>
      )}
    </button>
  );
}

// Telefonda menyuni ochadigan ☰ tugmasi (sarlavhada)
export function SidebarMenuButton() {
  const ctx = useContext(SidebarContext);
  if (!ctx) return null;
  return (
    <button
      type="button"
      onClick={ctx.open}
      className="md:hidden w-10 h-10 shrink-0 rounded-2xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 flex items-center justify-center transition active:scale-90"
      aria-label="Menyuni ochish"
      title="Menyu"
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
        <path d="M4 7h16M4 12h16M4 17h10" />
      </svg>
    </button>
  );
}

function SidebarPanel({ items, activeId, onSelect, title, subtitle, user, isOpen, onClose, setSlot }) {
  const safeItems = Array.isArray(items) ? items : [];
  return (
    <>
      {/* Telefonda menyu ochiq bo'lsa - orqa fon (bosilsa yopiladi) */}
      <div
        onClick={onClose}
        aria-hidden="true"
        className={`md:hidden fixed inset-0 z-[45] bg-gray-900/40 backdrop-blur-[2px] transition-opacity duration-300 print:hidden ${
          isOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      />

      <aside
        className={`fixed inset-y-0 left-0 z-[46] flex flex-col w-72 max-w-[85vw] md:w-[88px] md:max-w-none xl:w-64
          bg-white dark:bg-gray-900 border-r border-gray-200/80 dark:border-gray-700/70
          transition-transform duration-300 ease-out md:translate-x-0 print:hidden ${
          isOpen ? 'translate-x-0 shadow-2xl shadow-gray-900/20' : '-translate-x-full'
        }`}
        aria-label="Asosiy menyu"
      >
        {/* Logotip va kafe nomi */}
        <div className="h-[68px] shrink-0 flex items-center gap-3 px-4 md:px-0 md:justify-center xl:justify-start xl:px-5">
          <div className="w-10 h-10 shrink-0 rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 text-white flex items-center justify-center text-lg shadow-lg shadow-brand-600/30">
            🍽️
          </div>
          <div className="min-w-0 flex-1 md:hidden xl:block">
            <p className="font-bold tracking-tight text-gray-900 dark:text-white leading-tight truncate">{title}</p>
            <p className="text-[11px] font-medium text-gray-500 dark:text-gray-400 truncate">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="md:hidden w-9 h-9 shrink-0 rounded-full bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400 flex items-center justify-center font-bold transition active:scale-90"
            aria-label="Menyuni yopish"
          >
            ✕
          </button>
        </div>

        <nav className="flex-1 min-h-0 overflow-y-auto overscroll-contain hide-scrollbar px-3 md:px-2 xl:px-3 pt-2 pb-4">
          <p className="px-3 md:hidden xl:block mb-2 text-[10px] font-bold uppercase tracking-[0.16em] text-gray-400 dark:text-gray-500">
            Menyu
          </p>
          <ul className="space-y-1 md:space-y-1.5 xl:space-y-1">
            {safeItems.map(item => {
              const active = item.id === activeId;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    title={item.label}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => {
                      if (typeof onSelect === 'function') onSelect(item.id);
                      onClose();
                    }}
                    className={`relative w-full flex items-center gap-3 rounded-2xl font-semibold transition-all duration-200 active:scale-[0.98]
                      px-2 py-1.5 text-sm
                      md:flex-col md:gap-1 md:px-1 md:py-1.5 md:text-[10px]
                      xl:flex-row xl:gap-3 xl:px-2 xl:py-1.5 xl:text-sm ${
                      active
                        ? 'bg-brand-600 text-white shadow-lg shadow-brand-600/25'
                        : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-gray-900 dark:hover:text-white'
                    }`}
                  >
                    <span
                      className={`w-8 h-8 shrink-0 rounded-xl flex items-center justify-center text-base leading-none ${
                        active ? 'bg-white/20' : 'bg-gray-100 dark:bg-gray-800'
                      }`}
                      aria-hidden="true"
                    >
                      {item.icon}
                    </span>
                    <span className="flex-1 min-w-0 text-left truncate md:hidden xl:block">{item.label}</span>
                    <span className="hidden md:block xl:hidden w-full text-center truncate leading-tight">
                      {item.short || item.label}
                    </span>
                    {hasBadge(item.badge) && (
                      <span className={`shrink-0 min-w-5 px-1.5 py-0.5 rounded-full text-[10px] font-bold text-center leading-none
                        md:absolute md:top-1 md:right-2 md:ring-2 md:ring-white md:dark:ring-gray-900
                        xl:static xl:ring-0 ${badgeClass(item.badgeTone, active)}`}>
                        {item.badge}
                      </span>
                    )}
                  </button>

                  {/* Ochiq ekranning bo'limlari shu yerga chiziladi (SidebarSection) */}
                  {active && (
                    <div
                      ref={setSlot}
                      className="empty:hidden mt-1 mb-2 space-y-0.5 ml-5 pl-2 border-l-2 border-brand-100 dark:border-brand-500/20
                        md:ml-0 md:pl-0 md:border-l-0 md:p-1 md:rounded-2xl md:bg-gray-50 md:dark:bg-gray-800/60
                        xl:ml-5 xl:p-0 xl:pl-2 xl:border-l-2 xl:rounded-none xl:bg-transparent xl:dark:bg-transparent"
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </nav>

        {/* Pastda: kim ishlayapti */}
        {user && (
          <div className="shrink-0 p-3 md:p-2 xl:p-3 border-t border-gray-100 dark:border-gray-800">
            <div className="flex items-center gap-3 p-2 md:p-1 md:justify-center xl:justify-start xl:p-2 rounded-2xl bg-gray-50 dark:bg-gray-800/60 md:bg-transparent md:dark:bg-transparent xl:bg-gray-50 xl:dark:bg-gray-800/60">
              <div
                className="w-9 h-9 shrink-0 rounded-full bg-brand-100 dark:bg-brand-500/20 text-brand-700 dark:text-brand-300 flex items-center justify-center text-sm font-bold"
                title={`${user.name}${user.role ? ` • ${user.role}` : ''}`}
              >
                {String(user.name || '?').trim().charAt(0).toUpperCase() || '?'}
              </div>
              <div className="min-w-0 md:hidden xl:block">
                <p className="text-sm font-semibold text-gray-900 dark:text-white truncate leading-tight">{user.name}</p>
                <p className="text-[11px] font-medium text-gray-500 dark:text-gray-400 truncate">{user.role}</p>
              </div>
            </div>
          </div>
        )}
      </aside>
    </>
  );
}

// nav = null bo'lsa chap menyu chizilmaydi (boshqa rollar): faqat children
export default function SidebarLayout({ nav, children }) {
  const [slot, setSlot] = useState(null);
  const [isOpen, setIsOpen] = useState(false);
  const close = useCallback(() => setIsOpen(false), []);
  const open = useCallback(() => setIsOpen(true), []);

  // Telefonda menyu Esc bilan ham yopiladi
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setIsOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen]);

  const ctx = useMemo(() => ({ slot, close, open }), [slot, close, open]);

  if (!nav) return children;

  return (
    <SidebarContext.Provider value={ctx}>
      <SidebarPanel {...nav} isOpen={isOpen} onClose={close} setSlot={setSlot} />
      <div className="md:pl-[88px] xl:pl-64 print:pl-0">
        {children}
      </div>
    </SidebarContext.Provider>
  );
}
