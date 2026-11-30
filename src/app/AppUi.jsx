import React from 'react';
import DishImage from '../components/DishImage';
import { getMenuThumb, getMenuDescription } from '../utils/menuImages';
import { variantsOf } from './appLogic';

// Mijoz ilovasining umumiy ko'rinish qismlari (doim to'q uslub, QR-menyu bilan bir xil ranglar).

const ICON_PATHS = {
  home: ['M3 10.5 12 3l9 7.5', 'M5 9.5V21h14V9.5', 'M10 21v-6h4v6'],
  book: ['M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z', 'M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z'],
  bag: ['M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z', 'M3 6h18', 'M16 10a4 4 0 0 1-8 0'],
  receipt: ['M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z', 'M8 7h8', 'M8 11h8', 'M8 15h5'],
  user: ['M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2', 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z'],
  calendar: ['M8 2v4', 'M16 2v4', 'M3 10h18', 'M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z'],
  pin: ['M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z', 'M12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'],
  search: ['M21 21l-4.3-4.3', 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z'],
  back: ['M15 18l-6-6 6-6'],
  plus: ['M12 5v14', 'M5 12h14'],
  minus: ['M5 12h14'],
  x: ['M18 6 6 18', 'm6 6 12 12'],
  trash: ['M3 6h18', 'M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6', 'M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2'],
  phone: ['M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z', 'M12 18h.01'],
  clock: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z', 'M12 6v6l4 2'],
  gift: ['M20 12v10H4V12', 'M2 7h20v5H2z', 'M12 22V7', 'M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z', 'M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z'],
  refresh: ['M21 12a9 9 0 1 1-3-6.7L21 8', 'M21 3v5h-5'],
  chevron: ['M9 18l6-6-6-6'],
  coffee: ['M10 2v2', 'M14 2v2', 'M6 2v2', 'M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1']
};

export const Icon = ({ name, className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    {(ICON_PATHS[name] || []).map(d => <path key={d} d={d} />)}
  </svg>
);

export const money = (n) => `${Math.round(Number(n) || 0).toLocaleString('ru-RU').replace(/ /g, ' ')} so'm`;

const TONE = {
  gray: 'bg-zinc-800 text-zinc-300 border-zinc-700',
  amber: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  green: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  sky: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  red: 'bg-red-500/15 text-red-300 border-red-500/30'
};

export const Pill = ({ tone = 'gray', children, className = '' }) => (
  <span className={`inline-flex items-center gap-1 px-3 py-1 rounded-full border text-[11px] font-bold ${TONE[tone] || TONE.gray} ${className}`}>
    {children}
  </span>
);

export const Card = ({ children, className = '', ...rest }) => (
  <div className={`bg-zinc-900 border border-zinc-800/70 rounded-3xl ${className}`} {...rest}>{children}</div>
);

export const Notice = ({ tone = 'sky', children, className = '', ...rest }) => (
  <div className={`px-4 py-3 rounded-2xl border text-xs sm:text-sm font-semibold break-words ${TONE[tone] || TONE.sky} ${className}`} {...rest}>
    {children}
  </div>
);

export const PrimaryButton = ({ children, className = '', ...rest }) => (
  <button
    type="button"
    className={`w-full bg-brand-600 hover:bg-brand-700 disabled:opacity-50 disabled:cursor-not-allowed text-white py-4 rounded-full font-bold text-base shadow-lg shadow-brand-900/40 transition active:scale-[0.98] ${className}`}
    {...rest}
  >
    {children}
  </button>
);

export const ChipButton = ({ active, children, className = '', ...rest }) => (
  <button
    type="button"
    className={`px-4 py-2.5 rounded-full font-semibold text-xs sm:text-sm whitespace-nowrap border transition active:scale-95 ${
      active
        ? 'bg-brand-600 border-brand-600 text-white shadow-lg shadow-brand-900/30'
        : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-600'
    } ${className}`}
    {...rest}
  >
    {children}
  </button>
);

export const SectionTitle = ({ children, action }) => (
  <div className="flex items-center justify-between gap-3 mb-3">
    <h2 className="text-lg sm:text-xl font-bold tracking-tight text-zinc-100">{children}</h2>
    {action}
  </div>
);

export const Empty = ({ icon = 'coffee', title, text, children }) => (
  <Card className="p-8 text-center">
    <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-zinc-950 border-2 border-zinc-800 flex items-center justify-center text-brand-500">
      <Icon name={icon} className="w-7 h-7" />
    </div>
    <h3 className="text-base sm:text-lg font-bold text-zinc-100">{title}</h3>
    {text && <p className="text-xs sm:text-sm text-zinc-400 mt-1.5">{text}</p>}
    {children && <div className="mt-5">{children}</div>}
  </Card>
);

export const Stepper = ({ value, onChange, min = 1, max = 20, size = 'md' }) => {
  const btn = size === 'lg' ? 'w-12 h-12' : 'w-9 h-9';
  return (
    <div className="inline-flex items-center gap-3 bg-zinc-950 border border-zinc-800 p-1 rounded-full">
      <button
        type="button"
        aria-label={min <= 0 && value <= 1 ? "O'chirish" : 'Kamaytirish'}
        onClick={() => onChange(Math.max(min, value - 1))}
        disabled={value <= min}
        className={`${btn} rounded-full bg-zinc-800 text-zinc-200 flex items-center justify-center active:scale-90 transition disabled:opacity-40`}
      >
        <Icon name={min <= 0 && value <= 1 ? 'trash' : 'minus'} className="w-4 h-4" />
      </button>
      <span className={`${size === 'lg' ? 'text-2xl w-10' : 'text-base w-6'} font-extrabold text-zinc-100 text-center tabular-nums`}>{value}</span>
      <button
        type="button"
        aria-label="Ko'paytirish"
        onClick={() => onChange(Math.min(max, value + 1))}
        disabled={value >= max}
        className={`${btn} rounded-full bg-brand-600 text-white flex items-center justify-center active:scale-90 transition disabled:opacity-40`}
      >
        <Icon name="plus" className="w-4 h-4" />
      </button>
    </div>
  );
};

const DishFallback = ({ item, className }) => (
  <div className={`${className} bg-gradient-to-br from-brand-500/25 to-brand-700/5 border border-brand-500/20 flex items-center justify-center font-extrabold text-brand-500`}>
    {String(item?.name || '?').trim().charAt(0).toUpperCase()}
  </div>
);

/** Taom kartasi (menyu ro'yxati) */
export function DishCard({ item, inCart = 0, onOpen }) {
  const variants = variantsOf(item);
  const price = Math.min(...variants.map(v => v.price));
  return (
    <button
      type="button"
      onClick={() => onOpen(item)}
      data-testid="dish-card"
      className={`group text-left w-full bg-zinc-900 p-3.5 sm:p-4 rounded-3xl border flex items-center gap-4 relative transition active:scale-[0.98] hover:border-zinc-600 ${
        inCart > 0 ? 'border-brand-500/70 ring-1 ring-brand-500/30' : 'border-zinc-800/70'
      }`}
    >
      {inCart > 0 && (
        <span className="absolute -top-2.5 right-5 bg-brand-600 text-white text-[11px] font-bold px-2.5 py-0.5 rounded-full shadow-lg shadow-brand-900/40">
          Savatda: {inCart}
        </span>
      )}
      <DishImage
        src={getMenuThumb(item)}
        alt={item.name}
        className="w-20 h-20 sm:w-24 sm:h-24 shrink-0 rounded-2xl object-cover bg-zinc-800"
        fallback={<DishFallback item={item} className="w-20 h-20 sm:w-24 sm:h-24 shrink-0 rounded-2xl text-2xl" />}
      />
      <div className="flex-1 min-w-0">
        <h3 className="font-bold text-zinc-100 text-base leading-snug">{item.name}</h3>
        {getMenuDescription(item) && <p className="text-xs text-zinc-400 mt-0.5 line-clamp-2">{getMenuDescription(item)}</p>}
        <p className="font-bold text-brand-500 text-base mt-1.5">
          {variants.length > 1 ? 'dan ' : ''}{money(price)}
        </p>
      </div>
      <span className="w-10 h-10 shrink-0 bg-brand-600 group-hover:bg-brand-500 rounded-full flex items-center justify-center text-white shadow-lg shadow-brand-900/30 transition">
        <Icon name="plus" className="w-5 h-5" />
      </span>
    </button>
  );
}

/** Kichik vertikal taom kartasi (bosh sahifadagi "Ommabop") */
export function DishTile({ item, onOpen }) {
  const variants = variantsOf(item);
  const price = Math.min(...variants.map(v => v.price));
  return (
    <button
      type="button"
      onClick={() => onOpen(item)}
      className="w-40 sm:w-48 shrink-0 text-left bg-zinc-900 border border-zinc-800/70 rounded-3xl p-2.5 transition active:scale-[0.98] hover:border-zinc-600"
    >
      <DishImage
        src={getMenuThumb(item)}
        alt={item.name}
        className="w-full aspect-square rounded-2xl object-cover bg-zinc-800"
        fallback={<DishFallback item={item} className="w-full aspect-square rounded-2xl text-4xl" />}
      />
      <p className="mt-2 px-1 font-bold text-sm text-zinc-100 truncate">{item.name}</p>
      <p className="px-1 pb-1 font-bold text-sm text-brand-500">{money(price)}</p>
    </button>
  );
}
