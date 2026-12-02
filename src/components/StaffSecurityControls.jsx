import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { getSyncStatus, isServerSecurityActive, subscribeSyncStatus } from '../sync/engine';
import {
  listPasskeys, registerPasskey, removePasskey, staffTelegramLink, staffTelegramStatus, staffTelegramUnlink
} from '../sync/staffAuth';
import { passkeyCountOf } from '../utils/staffSecurity';
import { passkeySupported } from '../utils/webauthn';
import { hasTwoFactor } from '../utils/twoFactor';
import { confirmAsync, notify } from '../utils/notify';
import QrCodeSvg from '../qr/QrCodeSvg';

// Admin -> Xodimlar va Parollar: xodim kartasidagi xavfsizlik tugmalari (6-bosqich, 2-qadam; security.sql 10-bo'lim).
//  - ✈️ Telegram: xodimni kafe botiga ulash (QR kod -> xodim o'z telefonida Start bosadi). Smena boshida kod shu
//    chatga keladi; Ega va "Jurnal" huquqli adminga - xavfli hodisa xabarlari.
//  - 🔑 Passkey (faqat admin, ikki bosqichli kirish yoqilgan): barmoq izi / yuz / qurilma PIN'i - 3-bosqich.
// Tugmalar faqat server xavfsizligi o'rnatilgan va qurilma ishonchli bo'lsa ko'rinadi (bulutsiz rejimda ishlamaydi).

export function useServerSecurity() {
  const [, setStatus] = useState(getSyncStatus());
  useEffect(() => subscribeSyncStatus(setStatus), []);
  return isServerSecurityActive();
}

const formatDate = (ms) => (ms ? new Date(ms).toLocaleString([], { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');

function ModalShell({ title, onClose, children, testId }) {
  return createPortal(
    <div
      onClick={onClose}
      className="fixed inset-0 z-[200] bg-black/70 backdrop-blur-sm overflow-y-auto p-4 flex items-center justify-center animate-fade-in"
      data-testid={testId}
    >
      <div
        onClick={e => e.stopPropagation()}
        className="w-full max-w-md bg-white dark:bg-gray-800 rounded-3xl p-6 shadow-2xl border border-gray-100 dark:border-gray-700 space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-lg font-black text-gray-900 dark:text-white">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 shrink-0 rounded-full bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-300 font-black"
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body
  );
}

// ---------- Telegram (smena kodi) ----------
function TelegramLinkModal({ user, onClose }) {
  const [link, setLink] = useState(null);
  const [error, setError] = useState('');
  const [linked, setLinked] = useState(null);

  const createLink = useCallback(async () => {
    setError('');
    setLink(null);
    const res = await staffTelegramLink(user.id);
    if (res.ok) setLink(res);
    else setError(res.message);
  }, [user.id]);

  useEffect(() => {
    createLink();
  }, [createLink]);

  // Xodim botda Start bosganini kutamiz (har 3 s)
  useEffect(() => {
    if (!link || linked) return undefined;
    const t = setInterval(async () => {
      const res = await staffTelegramStatus(user.id);
      if (res.ok && res.linked) setLinked(res);
    }, 3000);
    return () => clearInterval(t);
  }, [link, linked, user.id]);

  return (
    <ModalShell title={`✈️ ${user.name}: Telegram ulash`} onClose={onClose} testId="staff-tg-modal">
      {linked ? (
        <div className="text-center space-y-3">
          <div className="text-5xl">✅</div>
          <p className="text-sm font-black text-emerald-700 dark:text-emerald-300">
            Ulandi: {linked.tgName || 'Telegram'}
          </p>
          <p className="text-xs font-bold text-gray-500 dark:text-gray-400">
            Smena boshida kirish kodi shu Telegram'ga keladi (sozlama yoqilgan bo'lsa).
          </p>
          <button type="button" onClick={onClose} className="w-full py-3 rounded-2xl bg-emerald-600 text-white font-black">Tayyor</button>
        </div>
      ) : error ? (
        <div className="space-y-3">
          <p className="text-sm font-bold text-red-600 dark:text-red-400 break-words">{error}</p>
          <button type="button" onClick={createLink} className="w-full py-3 rounded-2xl bg-gray-100 dark:bg-gray-700 font-black text-sm">
            🔄 Qayta urinish
          </button>
        </div>
      ) : !link ? (
        <p className="text-sm font-bold text-gray-500 text-center py-8">⏳ Havola tayyorlanmoqda...</p>
      ) : (
        <div className="space-y-3">
          <ol className="text-xs font-bold text-gray-600 dark:text-gray-300 space-y-1 list-decimal list-inside">
            <li><b>{user.name}</b> o'z telefonida kamerani ochib shu QR kodni skaner qilsin</li>
            <li>Telegram'da kafe boti (@{link.bot}) ochiladi: <b>Start</b> ni bossin</li>
            <li>Bu oyna o'zi "✅ Ulandi" bo'ladi</li>
          </ol>
          <div className="flex justify-center">
            <div className="p-3 bg-white rounded-2xl">
              <QrCodeSvg value={link.url} ecc="M" className="w-52 h-52" title="Telegram ulash QR kodi" />
            </div>
          </div>
          <a
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            className="block text-center text-xs font-black text-sky-700 dark:text-sky-300 underline break-all"
          >
            {link.url}
          </a>
          <p className="text-[11px] font-bold text-gray-400 text-center">
            Havola bir martalik, 15 daqiqa amal qiladi. Uni faqat xodimning o'ziga bering. ⏳ Kutilmoqda...
          </p>
        </div>
      )}
    </ModalShell>
  );
}

/** Xodim kartasidagi Telegram qatori. canManage - kartani boshqara oladi, isSelf - o'z kartasi */
export function StaffTelegramControl({ user, canManage, isSelf, addAuditLog }) {
  const active = useServerSecurity();
  const [open, setOpen] = useState(false);
  if (!active || !user || (!canManage && !isSelf)) {
    return user?.telegramOn ? (
      <p className="mt-2 text-[11px] font-black text-sky-700 dark:text-sky-300">✈️ Telegram ulangan</p>
    ) : null;
  }
  const handleUnlink = async () => {
    const ok = await confirmAsync(`${user.name}: Telegram uzilsinmi? Smena kodi kelmay qoladi (sozlama yoqilgan bo'lsa kira olmasligi mumkin).`, { confirmText: 'Uzish', danger: true });
    if (!ok) return;
    const res = await staffTelegramUnlink(user.id);
    if (res.ok) {
      notify('✈️ Telegram uzildi');
      if (typeof addAuditLog === 'function') addAuditLog('Telegram uzildi', `${user.name}: smena kodi Telegram'i uzildi`);
    } else {
      notify(res.message || "Uzib bo'lmadi", 'error');
    }
  };
  return (
    <div className="mt-2">
      {open && <TelegramLinkModal user={user} onClose={() => setOpen(false)} />}
      {user.telegramOn ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 bg-sky-50 dark:bg-sky-900/20 border border-sky-200 dark:border-sky-800/50 rounded-xl px-3 py-2">
          <span className="text-[11px] font-black text-sky-700 dark:text-sky-300">✈️ Telegram ulangan</span>
          <button type="button" onClick={() => setOpen(true)} className="text-[10px] font-black text-sky-700 dark:text-sky-300 underline underline-offset-2">
            Almashtirish
          </button>
          <button type="button" onClick={handleUnlink} className="ml-auto text-[10px] font-black text-red-500 underline underline-offset-2">
            Uzish
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="text-[11px] font-black px-3 py-1.5 rounded-xl border border-sky-500/40 bg-sky-50 dark:bg-sky-500/10 text-sky-700 dark:text-sky-300 transition active:scale-95"
          data-testid="staff-tg-link"
        >
          ✈️ Telegram ulash (smena kodi)
        </button>
      )}
    </div>
  );
}

// ---------- Passkey (admin, 3-bosqich) ----------
function PasskeyModal({ user, isSelf, cafeName, onClose, addAuditLog }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [label, setLabel] = useState('');
  const supported = passkeySupported();

  const load = useCallback(async () => {
    const res = await listPasskeys(user.id);
    if (res.ok) setList(res.passkeys);
    else setError(res.message);
  }, [user.id]);

  useEffect(() => {
    load();
  }, [load]);

  const handleAdd = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    const res = await registerPasskey(label.trim() || 'Passkey', cafeName || 'Kafe POS');
    setBusy(false);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setList(res.passkeys);
    setLabel('');
    notify("✅ Passkey qo'shildi: endi kirishda barmoq izi so'raladi");
    if (typeof addAuditLog === 'function') addAuditLog("Passkey qo'shildi", `${user.name}: ${label.trim() || 'Passkey'}`);
  };

  const handleRemove = async (key) => {
    const ok = await confirmAsync(`"${key.label || 'Passkey'}" o'chirilsinmi? Shu qurilma bilan endi kirib bo'lmaydi.`, { confirmText: "O'chirish", danger: true });
    if (!ok) return;
    setBusy(true);
    const res = await removePasskey(user.id, key.id);
    setBusy(false);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setList(res.passkeys);
    notify("🔑 Passkey o'chirildi");
    if (typeof addAuditLog === 'function') addAuditLog("Passkey o'chirildi", `${user.name}: ${key.label || 'Passkey'}`);
  };

  return (
    <ModalShell title={`🔑 ${user.name}: passkey (barmoq izi)`} onClose={onClose} testId="passkey-modal">
      <p className="text-xs font-bold text-gray-500 dark:text-gray-400">
        Passkey qo'shilsa, admin kirishida (va yangi qurilmani tasdiqlashda) PIN va Authenticator kodidan keyin barmoq izi,
        yuz yoki qurilma PIN'i so'raladi. Passkey qaysi qurilmada qo'shilgan bo'lsa, o'sha qurilmada (yoki telefon QR orqali)
        ishlaydi. Qurilma yo'qolsa - zaxira kod bilan kirib, eskisini o'chiring.
      </p>
      {error && <p className="text-xs font-black text-red-600 dark:text-red-400 break-words">{error}</p>}
      {list === null && !error ? (
        <p className="text-sm font-bold text-gray-400 text-center py-4">⏳ Yuklanmoqda...</p>
      ) : (
        <ul className="space-y-2">
          {(list || []).length === 0 && <li className="text-xs font-bold text-gray-400">Hali passkey yo'q.</li>}
          {(list || []).map(k => (
            <li key={k.id} className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-gray-50 dark:bg-gray-900/60 border border-gray-100 dark:border-gray-700">
              <div className="min-w-0">
                <p className="text-sm font-black text-gray-900 dark:text-white truncate">🔑 {k.label || 'Passkey'}</p>
                <p className="text-[10px] font-bold text-gray-400 break-all">
                  {k.rpId} • qo'shilgan: {formatDate(k.createdAt)} • oxirgi: {formatDate(k.lastUsedAt)}
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleRemove(k)}
                className="shrink-0 text-[11px] font-black text-red-600 dark:text-red-400 underline disabled:opacity-50"
              >
                O'chirish
              </button>
            </li>
          ))}
        </ul>
      )}
      {isSelf && (
        hasTwoFactor(user) ? (
          supported ? (
            <div className="space-y-2 pt-2 border-t border-gray-100 dark:border-gray-700">
              <input
                type="text"
                value={label}
                maxLength={40}
                onChange={e => setLabel(e.target.value)}
                placeholder="Nomi: masalan, iPhone yoki Kassa kompyuteri"
                className="w-full p-3 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-sm font-bold text-gray-900 dark:text-white outline-hidden focus:border-brand-500"
              />
              <button
                type="button"
                disabled={busy}
                onClick={handleAdd}
                className="w-full py-3 rounded-2xl bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white font-black text-sm transition active:scale-95"
              >
                {busy ? '⏳ Barmoq izini kutyapmiz...' : "➕ Shu qurilmada passkey qo'shish"}
              </button>
            </div>
          ) : (
            <p className="text-xs font-black text-amber-600 dark:text-amber-400">
              ⚠️ Bu manzil yoki brauzerda passkey ishlamaydi: sayt https domeni (masalan, Vercel manzili) orqali oching.
            </p>
          )
        ) : (
          <p className="text-xs font-black text-amber-600 dark:text-amber-400">
            🔐 Avval ikki bosqichli kirishni (Authenticator) yoqing: passkey 3-bosqich, qurilma yo'qolsa zaxira kod kerak bo'ladi.
          </p>
        )
      )}
    </ModalShell>
  );
}

/** Admin kartasidagi passkey qatori */
export function PasskeyControl({ user, canManage, isSelf, cafeName, addAuditLog }) {
  const active = useServerSecurity();
  const [open, setOpen] = useState(false);
  if (!user || String(user.role || '').toLowerCase() !== 'admin') return null;
  const count = passkeyCountOf(user);
  if (!active || (!isSelf && !canManage)) {
    return count > 0 ? <p className="mt-2 text-[11px] font-black text-brand-700 dark:text-brand-400">🔑 Passkey: {count} ta</p> : null;
  }
  if (!isSelf && count === 0) return null;
  return (
    <div className="mt-2">
      {open && <PasskeyModal user={user} isSelf={isSelf} cafeName={cafeName} onClose={() => setOpen(false)} addAuditLog={addAuditLog} />}
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`text-[11px] font-black px-3 py-1.5 rounded-xl border transition active:scale-95 ${
          count > 0
            ? 'border-emerald-300 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400'
            : 'border-brand-500/40 bg-brand-50 dark:bg-brand-500/10 text-brand-700 dark:text-brand-400'
        }`}
        data-testid="passkey-open"
      >
        {count > 0 ? `🔑 Passkey: ${count} ta (3-bosqich)` : "🔑 Passkey (barmoq izi) qo'shish"}
      </button>
    </div>
  );
}
