import React, { useEffect, useMemo, useRef, useState } from 'react';
import DishGallery from '../components/DishGallery';
import DishImage from '../components/DishImage';
import { getMenuDescription, getMenuImages, getMenuThumb } from '../utils/menuImages';
import {
  MAX_LINE_QTY, addToCart, cartCount, cartSubtotal, filterMenu, menuCategories, popularItems, qtyInCart, setLineQty, variantsOf
} from '../app/appLogic';
import { kioskMoney, kt } from './kioskText';
import { BigButton, DishFallback, Icon, KioskDishCard, KioskModal, LangSwitch, QtyStepper, SIZE, sizeOfLayout } from './KioskUi';

// Kiosk menyusi uch uslubda (src/kiosk/kioskLogic.ts -> pickLayout):
//  landscape - gorizontal monitor: chapda toifalar, o'rtada taomlar, o'ngda savat (doim ko'rinadi);
//  portrait  - vertikal kiosk: tepada toifalar (katta), taomlar 3 ustun, pastda savat paneli;
//  tablet    - planshet / kichik ekran: ixcham, pastda savat paneli.

const POPULAR = '__popular';

export default function KioskMenu({ layout, lang, langs, setLang, data, cart, setCart, place, onCheckout, onCancel, notify }) {
  const size = sizeOfLayout(layout);
  const s = SIZE[size];
  const menu = Array.isArray(data?.menu) ? data.menu : [];
  const cats = useMemo(() => menuCategories(data?.categories, menu), [data?.categories, menu]);
  const popular = useMemo(() => popularItems(menu, data?.popular, 8), [menu, data?.popular]);
  const [category, setCategory] = useState(() => (popular.length > 0 && cats.length > 1 ? POPULAR : cats[0] || ''));
  const [dish, setDish] = useState(null);
  const gridRef = useRef(null);

  useEffect(() => {
    if (category !== POPULAR && category && !cats.includes(category)) setCategory(cats[0] || '');
  }, [cats, category]);

  const items = category === POPULAR ? popular : filterMenu(menu, { category });
  const count = cartCount(cart);
  const total = cartSubtotal(cart);
  const cafeName = data?.cafe_name ? String(data.cafe_name) : 'Kafe';

  const pickCategory = (c) => {
    setCategory(c);
    gridRef.current?.scrollTo?.({ top: 0, behavior: 'smooth' });
  };

  const quickAdd = (item) => {
    const before = qtyInCart(cart, item.id);
    const next = addToCart(cart, item, 0, 1);
    if (qtyInCart(next, item.id) === before) {
      notify(kt(lang, 'maxQty', { n: MAX_LINE_QTY }));
      return;
    }
    setCart(next);
  };

  const catList = [
    ...(popular.length > 0 && cats.length > 1 ? [{ id: POPULAR, label: `⭐ ${kt(lang, 'popular')}` }] : []),
    ...cats.map(c => ({ id: c, label: c }))
  ];

  const placeTag = place === 'away' ? `🛍️ ${kt(lang, 'awayTag')}` : `🍽️ ${kt(lang, 'hereTag')}`;

  const header = (
    <header className={`flex items-center gap-3 ${size === 'lg' ? 'px-8 py-6' : 'px-4 sm:px-6 py-4'} border-b border-zinc-800/70 bg-zinc-950/90`}>
      <div className="min-w-0 flex-1">
        <p className={`font-extrabold text-zinc-100 truncate ${s.title}`}>{cafeName}</p>
        <p className={`font-semibold text-zinc-500 ${s.small}`}>{placeTag}</p>
      </div>
      <LangSwitch langs={langs} lang={lang} onChange={setLang} size={size === 'lg' ? 'lg' : 'md'} />
      <button
        type="button"
        onClick={onCancel}
        data-testid="kiosk-cancel"
        className={`shrink-0 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-300 font-bold hover:bg-zinc-800 transition ${size === 'lg' ? 'px-6 py-4 text-lg' : 'px-4 py-2.5 text-sm'}`}
      >
        ✕<span className={size === 'sm' ? 'hidden sm:inline' : ''}> {kt(lang, 'cancelOrder')}</span>
      </button>
    </header>
  );

  const grid = (
    <div ref={gridRef} className={`flex-1 min-h-0 overflow-y-auto overscroll-contain ${size === 'lg' ? 'p-8' : 'p-4 sm:p-6'}`}>
      {menu.length === 0 ? (
        <p className={`text-center text-zinc-500 font-bold mt-20 ${s.text}`}>{kt(lang, 'menuEmpty')}</p>
      ) : (
        <div className={`grid gap-4 ${
          layout === 'landscape' ? 'grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4' : layout === 'portrait' ? 'grid-cols-3 gap-6' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4'
        }`}
        >
          {items.map(item => (
            <KioskDishCard
              key={item.id}
              item={item}
              lang={lang}
              size={size}
              inCart={qtyInCart(cart, item.id)}
              onOpen={setDish}
              onQuickAdd={quickAdd}
            />
          ))}
        </div>
      )}
    </div>
  );

  const modal = dish && (
    <DishModal
      item={dish}
      lang={lang}
      size={size}
      onClose={() => setDish(null)}
      onAdd={(variantIdx, qty) => {
        setCart(prev => addToCart(prev, dish, variantIdx, qty));
        setDish(null);
      }}
    />
  );

  if (layout === 'landscape') {
    return (
      <div className="h-full grid grid-cols-[220px_minmax(0,1fr)_360px] xl:grid-cols-[260px_minmax(0,1fr)_400px]" data-testid="kiosk-menu" data-layout="landscape">
        <aside className="min-h-0 flex flex-col border-r border-zinc-800/70 bg-zinc-950">
          <p className="px-5 pt-6 pb-3 text-xs font-bold uppercase tracking-wider text-zinc-500">{kt(lang, 'categories')}</p>
          <nav className="flex-1 min-h-0 overflow-y-auto px-3 pb-4 space-y-1.5">
            {catList.map(c => (
              <button
                key={c.id}
                type="button"
                onClick={() => pickCategory(c.id)}
                aria-current={category === c.id ? 'true' : undefined}
                className={`w-full text-left px-4 py-3.5 rounded-2xl font-bold text-base transition ${
                  category === c.id ? 'bg-brand-600 text-white shadow-lg shadow-brand-900/40' : 'text-zinc-300 hover:bg-zinc-900'
                }`}
              >
                {c.label}
              </button>
            ))}
          </nav>
        </aside>
        <section className="min-h-0 flex flex-col">
          {header}
          {grid}
        </section>
        <aside className="min-h-0 flex flex-col border-l border-zinc-800/70 bg-zinc-950">
          <CartPanel lang={lang} cart={cart} setCart={setCart} total={total} count={count} onCheckout={onCheckout} size="md" />
        </aside>
        {modal}
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col" data-testid="kiosk-menu" data-layout={layout}>
      {header}
      <nav className={`flex gap-2 overflow-x-auto hide-scrollbar border-b border-zinc-800/70 ${size === 'lg' ? 'px-8 py-5 gap-3' : 'px-4 sm:px-6 py-3'}`}>
        {catList.map(c => (
          <button
            key={c.id}
            type="button"
            onClick={() => pickCategory(c.id)}
            aria-current={category === c.id ? 'true' : undefined}
            className={`shrink-0 rounded-full font-bold whitespace-nowrap border transition ${s.chip} ${
              category === c.id ? 'bg-brand-600 border-brand-600 text-white' : 'bg-zinc-900 border-zinc-800 text-zinc-300'
            }`}
          >
            {c.label}
          </button>
        ))}
      </nav>
      {grid}
      <CartBar lang={lang} count={count} total={total} onCheckout={onCheckout} size={size} />
      {modal}
    </div>
  );
}

/** Pastki savat paneli (vertikal kiosk, planshet) */
function CartBar({ lang, count, total, onCheckout, size }) {
  const s = SIZE[size];
  return (
    <div className={`border-t border-zinc-800/70 bg-zinc-950/95 ${size === 'lg' ? 'px-8 py-6' : 'px-4 sm:px-6 py-4'} pb-[max(1rem,env(safe-area-inset-bottom))]`}>
      <div className="flex items-center gap-4">
        <div className="min-w-0">
          <p className={`font-semibold text-zinc-500 ${s.small}`}>{kt(lang, 'cart')} · {kt(lang, 'pcs', { n: count })}</p>
          <p className={`font-extrabold text-zinc-100 tabular-nums ${s.title}`}>{kioskMoney(total, lang)}</p>
        </div>
        <BigButton size={size} onClick={onCheckout} disabled={count === 0} className="flex-1 max-w-xl ml-auto" data-testid="kiosk-checkout">
          {kt(lang, 'checkout')} →
        </BigButton>
      </div>
    </div>
  );
}

/** O'ng tomondagi savat (gorizontal monitor) */
function CartPanel({ lang, cart, setCart, total, count, onCheckout, size }) {
  return (
    <div className="h-full flex flex-col">
      <div className="px-5 pt-6 pb-3 flex items-center justify-between">
        <p className="text-xl font-extrabold text-zinc-100">🛒 {kt(lang, 'cart')}</p>
        {count > 0 && <span className="px-3 py-1 rounded-full bg-brand-600 text-white text-sm font-bold">{kt(lang, 'pcs', { n: count })}</span>}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto px-4 space-y-2.5">
        {cart.length === 0 ? (
          <div className="mt-16 text-center px-4">
            <div className="w-16 h-16 mx-auto mb-3 rounded-full bg-zinc-900 border border-zinc-800 flex items-center justify-center text-brand-500">
              <Icon name="bag" className="w-7 h-7" />
            </div>
            <p className="font-bold text-zinc-200">{kt(lang, 'cartEmpty')}</p>
            <p className="text-sm text-zinc-500 mt-1">{kt(lang, 'cartEmptyHint')}</p>
          </div>
        ) : (
          cart.map(l => <CartLine key={l.key} line={l} lang={lang} size={size} onQty={(q) => setCart(prev => setLineQty(prev, l.key, q))} />)
        )}
      </div>
      <div className="p-5 border-t border-zinc-800/70 space-y-4">
        <div className="flex items-end justify-between gap-3">
          <span className="text-base font-semibold text-zinc-400">{kt(lang, 'total')}</span>
          <span className="text-3xl font-extrabold text-zinc-100 tabular-nums">{kioskMoney(total, lang)}</span>
        </div>
        <BigButton size="md" onClick={onCheckout} disabled={count === 0} data-testid="kiosk-checkout">
          {kt(lang, 'checkout')} →
        </BigButton>
      </div>
    </div>
  );
}

export function CartLine({ line, lang, size = 'md', onQty }) {
  const s = SIZE[size];
  return (
    <div className="bg-zinc-900 border border-zinc-800/70 rounded-2xl p-3 flex items-center gap-3" data-testid="kiosk-cart-line">
      <div className="min-w-0 flex-1">
        <p className={`font-bold text-zinc-100 leading-snug ${s.text}`}>{line.name}</p>
        <p className={`font-semibold text-brand-500 tabular-nums ${s.small}`}>{kioskMoney(line.price * line.quantity, lang)}</p>
      </div>
      <QtyStepper value={line.quantity} onChange={onQty} min={0} max={MAX_LINE_QTY} size={size === 'lg' ? 'md' : 'sm'} />
    </div>
  );
}

/** Taom oynasi: rasmlar, tavsif, porsiya, soni, "Savatga qo'shish" */
function DishModal({ item, lang, size, onClose, onAdd }) {
  const variants = variantsOf(item);
  const [variantIdx, setVariantIdx] = useState(0);
  const [qty, setQty] = useState(1);
  const v = variants[variantIdx] || variants[0];
  const images = getMenuImages(item);
  const description = getMenuDescription(item);
  const s = SIZE[size];
  return (
    <KioskModal onClose={onClose} labelledBy="kiosk-dish-title" className={size === 'lg' ? 'sm:max-w-3xl' : ''}>
      <div className="relative bg-zinc-800">
        {images.length > 0 ? (
          <DishGallery images={images} alt={item.name} />
        ) : (
          <DishImage
            src={getMenuThumb(item)}
            alt={item.name}
            className="w-full aspect-[16/10] object-cover bg-zinc-800"
            fallback={<DishFallback item={item} className="w-full aspect-[16/10] text-8xl" />}
          />
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label={kt(lang, 'close')}
          className="absolute top-4 right-4 w-14 h-14 rounded-full bg-black/60 text-white flex items-center justify-center backdrop-blur-md z-10"
        >
          <Icon name="x" className="w-7 h-7" />
        </button>
      </div>
      <div className={`${s.pad} space-y-6`}>
        <div>
          {item.category && <p className={`font-semibold uppercase tracking-wider text-zinc-500 ${s.small}`}>{item.category}</p>}
          <h2 id="kiosk-dish-title" className={`font-extrabold text-zinc-100 mt-1 ${s.title}`}>{item.name}</h2>
          {description && <p className={`text-zinc-400 leading-relaxed mt-3 ${s.text}`}>{description}</p>}
        </div>
        {variants.length > 1 && (
          <div>
            <p className={`font-semibold uppercase tracking-wider text-zinc-500 mb-3 ${s.small}`}>{kt(lang, 'size')}</p>
            <div className="grid grid-cols-2 gap-3">
              {variants.map((vr, idx) => (
                <button
                  key={vr.name}
                  type="button"
                  onClick={() => setVariantIdx(idx)}
                  aria-pressed={variantIdx === idx}
                  className={`p-4 rounded-2xl border-2 text-left transition active:scale-95 ${
                    variantIdx === idx ? 'border-brand-500 bg-brand-500/10 text-brand-300' : 'border-zinc-800 text-zinc-300'
                  }`}
                >
                  <div className={`font-bold ${s.text}`}>{vr.name}</div>
                  <div className={`font-semibold opacity-80 mt-0.5 ${s.small}`}>{kioskMoney(vr.price, lang)}</div>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="flex items-center justify-between gap-4">
          <p className={`font-semibold uppercase tracking-wider text-zinc-500 ${s.small}`}>{kt(lang, 'quantity')}</p>
          <QtyStepper value={qty} onChange={setQty} min={1} max={MAX_LINE_QTY} size={size === 'lg' ? 'lg' : 'md'} />
        </div>
        <BigButton size={size} onClick={() => onAdd(variantIdx, qty)} className="flex items-center justify-between px-8" data-testid="kiosk-dish-confirm">
          <span>{kt(lang, 'addToCart')}</span>
          <span className="tabular-nums">{kioskMoney(v.price * qty, lang)}</span>
        </BigButton>
      </div>
    </KioskModal>
  );
}
