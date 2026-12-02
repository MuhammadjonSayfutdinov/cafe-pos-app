import React, { useCallback, useEffect, useState } from 'react';
import { callRpc } from '../sync/engine';
import { botSetupUrl, explainBotSetup, isValidBotName } from '../qr/phoneVerify';
import { withTimeout } from '../sync/timeouts';

// Admin -> Tizim Sozlamalari: mijoz telefonini kafening Telegram boti orqali tasdiqlash (6-bosqich, 3-qadam, 1-qism).
// Bot tokeni bu yerda YO'Q: u faqat Supabase Edge Function sirida (TELEGRAM_BOT_TOKEN). Bu bo'lim faqat holatni
// ko'rsatadi va funksiyaga "?setup=1" yuboradi (webhook o'rnatiladi, bot nomi bazaga yoziladi). Qo'llanma: SUPABASE.md, 7.
// Server: supabase/phone.sql, supabase/functions/telegram-bot/index.ts.

const SETUP_TIMEOUT_MS = 30000;

const functionsBase = () => {
  const env = import.meta.env;
  if (env.MODE === 'e2e' && env.VITE_FAKE_SYNC_URL) return env.VITE_FAKE_SYNC_URL;
  return env.VITE_SUPABASE_URL || '';
};

const TONE_CLS = {
  green: 'bg-emerald-50 dark:bg-emerald-900/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200',
  amber: 'bg-amber-50 dark:bg-amber-900/30 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200',
  red: 'bg-red-50 dark:bg-red-900/30 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300',
  gray: 'bg-gray-50 dark:bg-gray-900/60 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300'
};

export default function CustomerBotSection() {
  const setupUrl = botSetupUrl(functionsBase());
  const [status, setStatus] = useState({ tone: 'gray', text: '⏳ Tekshirilmoqda...' });
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState(null);

  const loadStatus = useCallback(async () => {
    try {
      const res = await callRpc('cust_phone_config', {});
      const bot = isValidBotName(res?.bot) ? res.bot : '';
      setStatus(bot
        ? { tone: 'green', text: `✅ Ulangan: @${bot}. Mijoz QR-menyusida "📱 Raqamni tasdiqlash" tugmasi ko'rinadi.` }
        : { tone: 'amber', text: "⚪ Bot hali ulanmagan: mijoz sahifasida tasdiq tugmasi ko'rinmaydi. Qo'llanma: SUPABASE.md, 7-bo'lim." });
    } catch (e) {
      const msg = String(e?.message || e || '');
      if (/could not find the function|schema cache|PGRST202/i.test(msg)) {
        setStatus({ tone: 'red', text: "⛔ supabase/phone.sql ishga tushirilmagan (Supabase → SQL Editor → faylni joylab Run)." });
      } else if (/ulanmagan/i.test(msg)) {
        setStatus({ tone: 'red', text: '⛔ Bulut (Supabase) ulanmagan: telefon tasdig\'i ishlamaydi.' });
      } else {
        setStatus({ tone: 'amber', text: `⚠️ Tekshirib bo'lmadi: ${msg || "noma'lum xato"} (internetni tekshiring)` });
      }
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const handleCheck = async () => {
    if (!setupUrl || checking) return;
    setChecking(true);
    setResult(null);
    try {
      // Sarlavhasiz oddiy so'rov: Telegram ham funksiyaga xuddi shunday (tokensiz) murojaat qiladi
      const res = await withTimeout(fetch(setupUrl, { method: 'GET', cache: 'no-store' }), SETUP_TIMEOUT_MS, 'Telegram bot');
      let body = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      setResult(explainBotSetup(res.status, body));
    } catch (e) {
      setResult({
        ok: false,
        tone: 'red',
        text: e?.name === 'TimeoutError'
          ? "⛔ Funksiya javob bermadi (30 s). Internetni tekshirib qayta bosing."
          : "⛔ Funksiyaga ulanib bo'lmadi. Tekshiring: 1) funksiya \"telegram-bot\" nomi bilan joylanganmi; 2) uning " +
            "sozlamasida JWT tekshiruvi o'chirilganmi; 3) internet. Pastdagi havolani brauzerda ochib ham ko'rishingiz mumkin."
      });
    } finally {
      setChecking(false);
      loadStatus();
    }
  };

  return (
    <div className="bg-white dark:bg-gray-800 rounded-3xl p-6 md:p-8 shadow-xs border border-gray-100 dark:border-gray-700 space-y-5" data-testid="customer-bot-section">
      <div>
        <h3 className="text-lg font-black text-gray-900 dark:text-white">
          📱 Mijoz telefonini tasdiqlash (Telegram bot)
        </h3>
        <ul className="mt-2 space-y-1 text-xs font-bold text-gray-500 dark:text-gray-400">
          <li>✈️ Mijoz QR-menyuda "📱 Raqamni tasdiqlash" ni bosadi va kafening Telegram botida "📱 Raqamimni yuborish"
            tugmasini bosadi. Bepul, SMS kod kerak emas, raqamni Telegram o'zi tasdiqlaydi.</li>
          <li>🔐 Bot faqat raqam egasining o'zi yuborgan raqamini qabul qiladi. Bot tokeni faqat serverda (Supabase
            Edge Function siri), bu dasturga va qurilmalarga yozilmaydi.</li>
          <li>✅ Ofitsiant QR-buyurtmada "Tasdiqlangan mijoz" belgisini ko'radi (ism va yashirin raqam: +998 90 *** ** 67).</li>
          <li>⚠️ Mijozlar uchun ALOHIDA bot oching: "Telegram xabarnomasi" (jonli jurnal) boti bilan aralashtirmang. Shu bot
            xodimlarga smena kodini va Egaga xavfli hodisa xabarini ham yuboradi ("🔐 Xodimlar kirishi").</li>
        </ul>
      </div>

      <div className={`p-3 rounded-2xl border text-xs sm:text-sm font-black break-words ${TONE_CLS[status.tone] || TONE_CLS.gray}`} data-testid="customer-bot-status">
        {status.text}
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <button
          type="button"
          onClick={handleCheck}
          disabled={!setupUrl || checking}
          className="px-5 py-3 rounded-2xl bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white font-black text-sm transition active:scale-95"
        >
          {checking ? '⏳ Tekshirilmoqda...' : '🔗 Botni ulash / tekshirish'}
        </button>
        {setupUrl && (
          <a
            href={setupUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs font-bold text-sky-700 dark:text-sky-300 underline break-all"
          >
            Brauzerda ochish
          </a>
        )}
      </div>

      {result && (
        <div className={`p-3 rounded-2xl border text-xs sm:text-sm font-black break-words ${TONE_CLS[result.tone] || TONE_CLS.gray}`} data-testid="customer-bot-result">
          {result.text}
        </div>
      )}
      {!setupUrl && (
        <p className="text-xs font-bold text-gray-500 dark:text-gray-400">Bulut (Supabase) sozlanmagan: bot faqat Supabase bilan ishlaydi.</p>
      )}
    </div>
  );
}
