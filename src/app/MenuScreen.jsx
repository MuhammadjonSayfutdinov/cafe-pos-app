import React, { useMemo, useState } from 'react';
import { ChipButton, DishCard, Empty, Icon, Notice, money } from './AppUi';
import { cartCount, cartSubtotal, filterMenu, menuCategories, qtyInCart } from './appLogic';

// Menyu: qidiruv, toifalar, taomlar. Taom bosilsa - taom sahifasi (#/dish/<id>)
export default function MenuScreen({ app }) {
  const { data, cart, openDish, navigate, route } = app;
  const cats = useMemo(() => menuCategories(data.categories, data.menu), [data.categories, data.menu]);
  const initialCat = route.params.get('c') || '';
  const [category, setCategory] = useState(cats.includes(initialCat) ? initialCat : '');
  const [query, setQuery] = useState('');
  const items = useMemo(() => filterMenu(data.menu, { category, query }), [data.menu, category, query]);
  const count = cartCount(cart);

  const pickCategory = (c) => {
    setCategory(c);
    setQuery('');
    // Toifa tanlovi tarixga yozilmaydi ("orqaga" toifalar bo'ylab yurmasin), sahifa yangilansa saqlanadi
    try {
      window.history.replaceState(window.history.state, '', c ? `#/menu?c=${encodeURIComponent(c)}` : '#/menu');
    } catch {
      // eski brauzer
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 pt-4 animate-fade-in">
      <div className="sticky top-14 z-30 -mx-4 px-4 pt-1 pb-2 bg-zinc-950/90 backdrop-blur-md">
        <div className="relative">
          <Icon name="search" className="w-5 h-5 absolute left-4 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Taom qidirish..."
            aria-label="Taom qidirish"
            className="w-full pl-12 pr-4 py-3 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-100 placeholder:text-zinc-500 text-sm font-medium outline-hidden focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30 transition"
          />
        </div>
        <div className="flex overflow-x-auto hide-scrollbar gap-2 pt-3 -mx-4 px-4">
          <ChipButton active={!category && !query} onClick={() => pickCategory('')}>Barchasi</ChipButton>
          {cats.map(c => (
            <ChipButton key={c} active={category === c && !query} onClick={() => pickCategory(c)}>{c}</ChipButton>
          ))}
        </div>
      </div>

      {!data.settings?.orders && (
        <Notice tone="gray" className="mt-3">ℹ️ Ilova orqali buyurtma hozircha yoqilmagan: faqat menyuni ko'rish mumkin.</Notice>
      )}

      <div className="pt-4">
        {items.length === 0 ? (
          <Empty icon="coffee" title={query ? `"${query}" topilmadi` : "Bu toifada taom yo'q"} text="Boshqa so'z bilan qidirib ko'ring" />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
            {items.map(item => <DishCard key={item.id} item={item} inCart={qtyInCart(cart, item.id)} onOpen={openDish} />)}
          </div>
        )}
      </div>

      {count > 0 && (
        <div className="fixed bottom-[72px] lg:bottom-6 inset-x-0 z-30 px-4 pointer-events-none">
          <div className="max-w-lg mx-auto pointer-events-auto">
            <button
              type="button"
              onClick={() => navigate('#/cart')}
              data-testid="menu-cart-bar"
              className="w-full bg-brand-600 hover:bg-brand-700 text-white py-3.5 rounded-full font-semibold text-sm sm:text-base shadow-xl shadow-black/50 transition active:scale-[0.98] flex justify-between items-center px-5"
            >
              <span className="flex items-center gap-2">
                <Icon name="bag" className="w-5 h-5" /> Savat
                <span className="bg-white/20 px-2 py-0.5 rounded-full text-xs font-bold">{count} ta</span>
              </span>
              <span className="font-bold">{money(cartSubtotal(cart))}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
