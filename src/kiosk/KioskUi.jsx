import React from 'react';
import DishImage from '../components/DishImage';
import { getMenuThumb } from '../utils/menuImages';
import { Icon } from '../app/AppUi';
import { variantsOf } from '../app/appLogic';
import { kioskMoney, kt, KIOSK_LANG_LABEL } from './kioskText';

// Kioskning umumiy ko'rinish qismlari (doim to'q, mijoz ilovasi bilan bir xil ranglar, katta sensorli tugmalar).
// size: 'lg' - vertikal kiosk (1080 px kenglik), 'md' - monitor, 'sm' - planshet

export { Icon };

export const SIZE = {
  lg: { title: 'text-4xl', text: 'text-xl', small: 'text-base', btn: 'py-7 text-3xl', pad: 'p-8', chip: 'px-7 py-4 text-xl' },
  md: { title: 'text-3xl', text: 'text-lg', small: 'text-sm', btn: 'py-5 text-xl', pad: 'p-6', chip: 'px-5 py-3 text-base' },
  sm: { title: 'text-2xl', text: 'text-base', small: 'text-xs', btn: 'py-4 text-lg', pad: 'p-4', chip: 'px-4 py-2.5 text-sm' }
};

export const sizeOfLayout = (layout) => (layout === 'portrait' ? 'lg' : layout === 'landscape' ? 'md' : 'sm');

export const BigButton = ({ children, className = '', tone = 'brand', size = 'md', ...rest }) => (
  <button
    type="button"
    className={`w-full rounded-full font-extrabold transition active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed ${SIZE[size].btn} ${
      tone === 'brand'
        ? 'bg-brand-600 hover:bg-brand-500 text-white shadow-xl shadow-brand-900/40'
        : tone === 'danger'
        ? 'bg-red-500/15 hover:bg-red-500/25 text-red-300 border border-red-500/30'
        : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700'
    } ${className}`}
    {...rest}
  >
    {children}
  </button>
);

export const DishFallback = ({ item, className }) => (
  <div className={`${className} bg-gradient-to-br from-brand-500/25 to-brand-700/5 border border-brand-500/20 flex items-center justify-center font-extrabold text-brand-500`}>
    {String(item?.name || '?').trim().charAt(0).toUpperCase()}
  </div>
);

/** Taom kartasi: rasm, nom, narx, "+" (bitta porsiyali taom darhol savatga, ko'p porsiyali - oyna) */
export function KioskDishCard({ item, lang, inCart = 0, size = 'md', onOpen, onQuickAdd }) {
  const variants = variantsOf(item);
  const price = Math.min(...variants.map(v => v.price));
  const s = SIZE[size];
  return (
    <div
      className={`relative bg-zinc-900 rounded-3xl border flex flex-col overflow-hidden transition ${
        inCart > 0 ? 'border-brand-500/80 ring-2 ring-brand-500/30' : 'border-zinc-800/70'
      }`}
      data-testid="kiosk-dish"
    >
      <button type="button" onClick={() => onOpen(item)} className="text-left flex-1 flex flex-col active:scale-[0.99] transition">
        <DishImage
          src={getMenuThumb(item)}
          alt={item.name}
          className="w-full aspect-[4/3] object-cover bg-zinc-800"
          fallback={<DishFallback item={item} className={`w-full aspect-[4/3] ${size === 'lg' ? 'text-7xl' : 'text-5xl'}`} />}
        />
        <div className={`${size === 'sm' ? 'p-3 pr-14' : size === 'md' ? 'p-4 pr-16' : 'p-4 pr-20'} flex-1 flex flex-col gap-1`}>
          <h3 className={`font-bold text-zinc-100 leading-snug line-clamp-2 ${s.text}`}>{item.name}</h3>
          <p className={`mt-auto pt-1 font-extrabold text-brand-500 ${s.text}`}>
            {variants.length > 1 ? `${kt(lang, 'from')} ` : ''}{kioskMoney(price, lang)}
          </p>
        </div>
      </button>
      {inCart > 0 && (
        <span className={`absolute top-3 left-3 bg-brand-600 text-white font-bold px-3 py-1 rounded-full shadow-lg ${s.small}`}>
          {kt(lang, 'inCart', { n: inCart })}
        </span>
      )}
      <button
        type="button"
        onClick={() => (variants.length > 1 ? onOpen(item) : onQuickAdd(item))}
        aria-label={kt(lang, 'addToCart')}
        data-testid="kiosk-dish-add"
        className={`absolute right-3 ${size === 'lg' ? 'w-16 h-16 bottom-4' : size === 'md' ? 'w-12 h-12 bottom-3' : 'w-11 h-11 bottom-3'} rounded-full bg-brand-600 hover:bg-brand-500 text-white flex items-center justify-center shadow-xl shadow-brand-900/50 active:scale-90 transition`}
      >
        <Icon name="plus" className={size === 'lg' ? 'w-8 h-8' : 'w-6 h-6'} />
      </button>
    </div>
  );
}

/** Soni: [-] 2 [+] (katta) */
export function QtyStepper({ value, onChange, min = 0, max = 20, size = 'md' }) {
  const btn = size === 'lg' ? 'w-16 h-16' : size === 'md' ? 'w-12 h-12' : 'w-10 h-10';
  const remove = min <= 0 && value <= 1;
  return (
    <div className="inline-flex items-center gap-2 bg-zinc-950 border border-zinc-800 p-1 rounded-full">
      <button
        type="button"
        aria-label={remove ? "O'chirish" : 'Kamaytirish'}
        onClick={() => onChange(Math.max(min, value - 1))}
        disabled={value <= min}
        className={`${btn} rounded-full bg-zinc-800 text-zinc-200 flex items-center justify-center active:scale-90 transition disabled:opacity-40`}
      >
        <Icon name={remove ? 'trash' : 'minus'} className="w-5 h-5" />
      </button>
      <span className={`${size === 'lg' ? 'text-3xl w-12' : 'text-xl w-8'} font-extrabold text-zinc-100 text-center tabular-nums`}>{value}</span>
      <button
        type="button"
        aria-label="Ko'paytirish"
        onClick={() => onChange(Math.min(max, value + 1))}
        disabled={value >= max}
        className={`${btn} rounded-full bg-brand-600 text-white flex items-center justify-center active:scale-90 transition disabled:opacity-40`}
      >
        <Icon name="plus" className="w-5 h-5" />
      </button>
    </div>
  );
}

/** Til almashtirish (tepada): faqat admin yoqqan tillar */
export function LangSwitch({ langs, lang, onChange, size = 'md' }) {
  if (!Array.isArray(langs) || langs.length < 2) return null;
  return (
    <div className="inline-flex bg-zinc-900 border border-zinc-800 rounded-full p-1" role="group" aria-label={kt(lang, 'language')}>
      {langs.map(l => (
        <button
          key={l}
          type="button"
          onClick={() => onChange(l)}
          aria-pressed={l === lang}
          className={`rounded-full font-bold uppercase transition ${size === 'lg' ? 'px-5 py-3 text-lg' : 'px-3.5 py-2 text-sm'} ${
            l === lang ? 'bg-brand-600 text-white' : 'text-zinc-400 hover:text-zinc-100'
          }`}
          title={KIOSK_LANG_LABEL[l]}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

/** Oyna (markazda, qorong'i fon) */
export function KioskModal({ children, onClose, className = '', labelledBy }) {
  return (
    <div
      className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-6 animate-fade-in"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
    >
      <div
        className={`w-full sm:max-w-2xl max-h-[94vh] overflow-y-auto bg-zinc-900 border border-zinc-800 rounded-t-[2rem] sm:rounded-[2rem] shadow-2xl ${className}`}
        onClick={e => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}
