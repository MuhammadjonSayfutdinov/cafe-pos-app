import React, { useMemo, useState } from 'react';
import DishGallery from '../components/DishGallery';
import DishImage from '../components/DishImage';
import { getMenuImages, getMenuDescription, getMenuThumb } from '../utils/menuImages';
import { DishCard, Empty, Notice, PrimaryButton, Stepper, money } from './AppUi';
import { MAX_LINE_QTY, addToCart, qtyInCart, variantsOf } from './appLogic';

const QUICK_NOTES = ['Piyozsiz', "Achchiq bo'lmasin", 'Sous alohida', 'Muzsiz', "Issiqroq bo'lsin", 'Tuzi kamroq'];

// Taom sahifasi: rasmlar, tavsif, porsiya, soni, oshpazga izoh, "Savatga qo'shish"
export default function DishScreen({ app, id }) {
  const { data, cart, setCart, showToast, openDish, navigate, goBack } = app;
  const item = useMemo(() => (data.menu || []).find(m => String(m.id) === String(id)), [data.menu, id]);
  const [variantIdx, setVariantIdx] = useState(0);
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState('');
  const related = useMemo(
    () => (item ? (data.menu || []).filter(m => m.category === item.category && String(m.id) !== String(item.id)).slice(0, 4) : []),
    [data.menu, item]
  );

  if (!item) {
    return (
      <div className="max-w-xl mx-auto px-4 pt-6">
        <Empty icon="coffee" title="Taom topilmadi" text="Bu taom hozir sotuvda emas yoki menyudan olingan">
          <button type="button" onClick={() => navigate('#/menu')} className="px-6 py-3 rounded-full bg-brand-600 text-white font-semibold text-sm">
            Menyuga qaytish
          </button>
        </Empty>
      </div>
    );
  }

  const variants = variantsOf(item);
  const v = variants[variantIdx] || variants[0];
  const images = getMenuImages(item);
  const description = getMenuDescription(item);
  const ordersOn = Boolean(data.settings?.orders);
  const inCart = qtyInCart(cart, item.id);

  const toggleNote = (tag) => {
    setNote(prev => {
      const parts = prev.split(',').map(s => s.trim()).filter(Boolean);
      const has = parts.some(p => p.toLowerCase() === tag.toLowerCase());
      return (has ? parts.filter(p => p.toLowerCase() !== tag.toLowerCase()) : [...parts, tag]).join(', ');
    });
  };

  const handleAdd = () => {
    setCart(prev => addToCart(prev, item, variantIdx, qty, note));
    showToast(`✅ "${variants.length > 1 ? `${item.name} (${v.name})` : item.name}" savatga qo'shildi`);
    goBack('#/menu');
  };

  return (
    <div className="max-w-5xl mx-auto px-4 pt-4 animate-fade-in">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-10">
        <div className="min-w-0">
          {images.length > 0 ? (
            <DishGallery images={images} alt={item.name} />
          ) : (
            <DishImage
              src={getMenuThumb(item)}
              alt={item.name}
              className="w-full aspect-square max-h-[420px] rounded-3xl object-cover bg-zinc-900"
              fallback={
                <div className="w-full aspect-[4/3] rounded-3xl bg-gradient-to-br from-brand-500/25 to-brand-700/5 border border-brand-500/20 flex items-center justify-center text-7xl font-extrabold text-brand-500">
                  {String(item.name || '?').trim().charAt(0).toUpperCase()}
                </div>
              }
            />
          )}
        </div>

        <div className="space-y-5 min-w-0">
          <div>
            {item.category && <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">{item.category}</p>}
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-zinc-100 mt-1">{item.name}</h1>
            <p className="text-xl font-bold text-brand-500 mt-1">{money(v.price)}</p>
            {description && <p className="text-sm text-zinc-400 leading-relaxed mt-3">{description}</p>}
            {inCart > 0 && <p className="text-xs font-semibold text-emerald-400 mt-2">🛍️ Savatda: {inCart} porsiya</p>}
          </div>

          {variants.length > 1 && (
            <div>
              <p className="text-xs font-semibold text-zinc-500 mb-2 uppercase tracking-wider">Porsiya</p>
              <div className="grid grid-cols-2 gap-2.5">
                {variants.map((vr, idx) => (
                  <button
                    key={vr.name}
                    type="button"
                    onClick={() => setVariantIdx(idx)}
                    className={`p-3 rounded-2xl border-2 text-left transition active:scale-95 ${
                      variantIdx === idx ? 'border-brand-500 bg-brand-500/10 text-brand-400' : 'border-zinc-800 text-zinc-300 hover:border-zinc-600'
                    }`}
                  >
                    <div className="font-bold text-sm">{vr.name}</div>
                    <div className="text-xs font-medium opacity-80 mt-0.5">{money(vr.price)}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {ordersOn ? (
            <>
              <div className="flex items-center justify-between gap-4">
                <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">Soni</p>
                <Stepper value={qty} onChange={setQty} min={1} max={MAX_LINE_QTY} size="lg" />
              </div>

              <div className="space-y-2.5">
                <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">Oshpazga izoh (ixtiyoriy)</p>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_NOTES.map(tag => {
                    const on = note.toLowerCase().split(',').map(s => s.trim()).includes(tag.toLowerCase());
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleNote(tag)}
                        className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition ${
                          on ? 'bg-brand-600 border-brand-600 text-white' : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-600'
                        }`}
                      >
                        {on ? `✓ ${tag}` : `+ ${tag}`}
                      </button>
                    );
                  })}
                </div>
                <input
                  type="text"
                  value={note}
                  maxLength={200}
                  onChange={e => setNote(e.target.value)}
                  placeholder="Yoki o'zingiz yozing..."
                  className="w-full px-4 py-3.5 rounded-2xl bg-zinc-900 border border-zinc-800 outline-hidden focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30 text-zinc-100 placeholder:text-zinc-600 text-sm font-medium transition"
                />
              </div>

              <div className="sticky bottom-[76px] lg:bottom-4 z-20 pt-2">
                <PrimaryButton onClick={handleAdd} data-testid="dish-add" className="flex justify-between items-center px-6">
                  <span>Savatga qo'shish</span>
                  <span>{money(v.price * qty)}</span>
                </PrimaryButton>
              </div>
            </>
          ) : (
            <Notice tone="gray">ℹ️ Ilova orqali buyurtma hozircha yoqilmagan. Kafeda stoldagi QR kod orqali buyurtma bering.</Notice>
          )}
        </div>
      </div>

      {related.length > 0 && (
        <section className="mt-10">
          <h2 className="text-lg font-bold text-zinc-100 mb-3">Shu toifadan</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {related.map(r => <DishCard key={r.id} item={r} inCart={qtyInCart(cart, r.id)} onOpen={openDish} />)}
          </div>
        </section>
      )}
    </div>
  );
}
