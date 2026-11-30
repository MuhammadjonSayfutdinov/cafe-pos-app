import React, { useEffect, useRef, useState } from 'react';
import QrCodeSvg from './QrCodeSvg';
import { formatPhone, telegramStartLink } from './phoneVerify';

// QR sahifa: "📱 Raqamni tasdiqlash" oynasi (mijoz uslubi: doim to'q). Holat - usePhoneVerification.
// Telegram havolasi oddiy <a> tugma: bosilganda brauzer uni darhol ochadi (oldindan token olinadi,
// aks holda telefon "qalqib chiquvchi oyna" deb to'sib qo'yadi). Kompyuterda - QR kod (telefon bilan skaner).
// noTelegramHint - Telegram'i yo'q mijozga matn (mijoz ilovasida buyurtma faqat tasdiqlangan raqam bilan)
export default function PhoneVerifyModal({ verification, onClose, noTelegramHint = "Telegram yo'q bo'lsa - tasdiqsiz ham buyurtma bera olasiz." }) {
  const { session, starting, error, expired, start, forget, cancel } = verification;
  const [confirmForget, setConfirmForget] = useState(false);

  // Oyna ochilganda tasdiq tayyorlanadi (eski, hali kuchdagi tasdiq bo'lsa - o'sha)
  const autoStarted = useRef(false);
  useEffect(() => {
    if (autoStarted.current) return;
    autoStarted.current = true;
    if (!session && !starting) start();
  }, [session, starting, start]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const link = session && session.status !== 'verified' ? telegramStartLink(session.bot, session.id) : null;

  const handleCancel = () => {
    cancel();
    onClose();
  };

  const handleForget = async () => {
    if (!confirmForget) {
      setConfirmForget(true);
      return;
    }
    await forget();
    onClose();
  };

  return (
    <div
      className="dark fixed inset-0 bg-black/70 backdrop-blur-sm z-[60] flex items-end sm:items-center justify-center sm:p-4 animate-fade-in font-sans antialiased"
      role="dialog"
      aria-modal="true"
      aria-labelledby="phone-verify-title"
      data-testid="phone-verify"
    >
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[92vh]">
        <div className="p-5 border-b border-zinc-200 dark:border-zinc-800 flex justify-between items-center gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 shrink-0 rounded-full bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center text-xl" aria-hidden="true">
              📱
            </div>
            <div className="min-w-0">
              <h3 id="phone-verify-title" className="font-bold text-lg sm:text-xl tracking-tight text-zinc-900 dark:text-zinc-100">
                Telefon raqamingiz
              </h3>
              <p className="text-xs font-medium text-zinc-500">Telegram orqali tasdiqlash · bepul</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Yopish"
            className="w-9 h-9 shrink-0 rounded-full flex items-center justify-center text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 bg-zinc-100 dark:bg-zinc-800 transition"
          >
            ✕
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {session?.status === 'verified' ? (
            <>
              <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-center space-y-1">
                <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">✅ Raqamingiz tasdiqlangan</p>
                <p className="text-2xl font-extrabold tracking-tight text-zinc-900 dark:text-zinc-100 tabular-nums" data-testid="phone-verified">
                  {formatPhone(session.phone)}
                </p>
                {session.name && <p className="text-xs font-medium text-zinc-500">{session.name}</p>}
              </div>
              <p className="text-sm text-zinc-600 dark:text-zinc-400">
                Buyurtmalaringiz ofitsiantga «✅ Tasdiqlangan mijoz» belgisi bilan boradi. Raqam faqat shu kafe uchun.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="w-full bg-brand-600 hover:bg-brand-700 text-white py-3.5 rounded-full font-bold text-base shadow-lg shadow-brand-900/40 active:scale-95 transition"
              >
                Menyuga qaytish
              </button>
              <button
                type="button"
                onClick={handleForget}
                className="w-full py-2.5 rounded-full text-sm font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/10 transition"
              >
                {confirmForget ? "Ha, shu telefondan o'chirish" : "Raqamni shu telefondan o'chirish"}
              </button>
            </>
          ) : error ? (
            <div className="text-center space-y-4 py-2">
              <p className="text-sm font-semibold text-red-600 dark:text-red-400 break-words">❌ {error}</p>
              <button
                type="button"
                onClick={start}
                disabled={starting}
                className="px-7 py-3 rounded-full bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white font-semibold shadow-lg shadow-brand-900/40 transition active:scale-95"
              >
                🔄 Qayta urinish
              </button>
            </div>
          ) : !session && expired ? (
            <div className="text-center space-y-4 py-2">
              <p className="text-sm font-semibold text-amber-600 dark:text-amber-400">⌛ Tasdiqlash vaqti tugadi (15 daqiqa).</p>
              <button
                type="button"
                onClick={start}
                disabled={starting}
                className="px-7 py-3 rounded-full bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white font-semibold shadow-lg shadow-brand-900/40 transition active:scale-95"
              >
                🔄 Qaytadan boshlash
              </button>
            </div>
          ) : !link ? (
            <div className="flex flex-col items-center gap-3 py-6 text-sm text-zinc-500">
              <div className="w-10 h-10 rounded-full border-4 border-zinc-200 dark:border-zinc-800 border-t-brand-500 animate-spin" />
              Tayyorlanmoqda...
            </div>
          ) : (
            <>
              <ol className="space-y-2.5 text-sm text-zinc-700 dark:text-zinc-300">
                {[
                  'Pastdagi tugmani bosing - Telegram ochiladi.',
                  'Botda «Start» (Boshlash), keyin «📱 Raqamimni yuborish» ni bosing.',
                  "Shu sahifaga qayting - o'zi davom etadi."
                ].map((step, i) => (
                  <li key={step} className="flex gap-3">
                    <span className="w-6 h-6 shrink-0 rounded-full bg-brand-500/15 text-brand-600 dark:text-brand-500 text-xs font-bold flex items-center justify-center">
                      {i + 1}
                    </span>
                    <span className="pt-0.5">{step}</span>
                  </li>
                ))}
              </ol>

              <p
                className={`px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-semibold ${
                  session.status === 'bound'
                    ? 'bg-sky-50 dark:bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-500/30'
                    : 'bg-zinc-50 dark:bg-zinc-950/60 text-zinc-600 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-800'
                }`}
                data-testid="phone-status"
                aria-live="polite"
              >
                {session.status === 'bound'
                  ? '📲 Bot ochildi. Endi Telegram\'da «📱 Raqamimni yuborish» tugmasini bosing.'
                  : "⏳ Telegram'dan tasdiq kutilmoqda..."}
              </p>

              <a
                href={link}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full flex items-center justify-center gap-2 bg-sky-500 hover:bg-sky-600 text-white py-4 rounded-full font-bold text-base sm:text-lg shadow-lg shadow-sky-900/30 active:scale-95 transition"
                data-testid="phone-telegram-link"
              >
                <span aria-hidden="true">✈️</span> Telegram'ni ochish
              </a>

              {/* Kompyuterda: telefon kamerasi bilan skaner qilinadi */}
              <div className="hidden sm:flex items-center gap-4 p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-200 dark:border-zinc-800">
                <QrCodeSvg value={link} className="w-28 h-28 rounded-xl shrink-0" title="Telegram bot havolasi" />
                <p className="text-xs text-zinc-500">
                  Kompyuterdan ochgan bo'lsangiz, shu QR kodni telefon kamerasi bilan skaner qiling.
                </p>
              </div>

              <p className="text-[11px] text-zinc-500 leading-relaxed">
                Raqamni Telegram o'zi tasdiqlaydi, kod yozish shart emas. Raqamingiz faqat shu kafe uchun saqlanadi.
                {noTelegramHint ? ` ${noTelegramHint}` : ''}
              </p>

              <button
                type="button"
                onClick={handleCancel}
                className="w-full py-2.5 rounded-full text-sm font-semibold text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 transition"
              >
                Bekor qilish
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
