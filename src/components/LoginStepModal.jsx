import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { checkPasskeyLocally, continueAuthStep, signPasskeyStep } from '../sync/staffAuth';
import { BACKUP_CODE_DIGITS, formatBackupCode } from '../utils/twoFactor';

// Kirishning keyingi bosqichi (6-bosqich, 2-qadam; supabase/security.sql 10-bo'lim):
//  - 🔑 passkey (admin, 3-bosqich): barmoq izi / yuz / qurilma PIN'i. Imzo serverda tekshiriladi; internetsiz -
//    qurilmadagi ochiq kalit bilan (localPasskeys). Passkey qurilmasi yo'q bo'lsa - Authenticator zaxira kodi.
//  - ✈️ Telegram kodi (xodim, smena boshida): kafe boti yuborgan 6 raqamli kod, "Qayta yuborish" (60 s).
// Server bosqichdan keyin yana bosqich so'rashi mumkin (passkey -> Telegram): oyna o'zi davom etadi.
//
// Props: step (src/sync/staffAuth.ts -> AuthStep) yoki localPasskeys (internetsiz), userName, title,
// onDone({ serverVerified }), onCancel. Oyna doim to'q, body'ga chiqariladi (TwoFactorCodeModal kabi).

const TG_DIGITS = 6;

export default function LoginStepModal({ step: initialStep = null, localPasskeys = null, userName = '', title = '', onDone, onCancel }) {
  const [step, setStep] = useState(initialStep);
  const [mode, setMode] = useState('main'); // 'main' | 'backup' (passkey o'rniga zaxira kod)
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [resendAt, setResendAt] = useState(() => Date.now() + 1000 * Number(initialStep?.telegram?.resendS || 60));
  const [now, setNow] = useState(() => Date.now());
  const submittingRef = useRef(false);

  const kind = step ? step.kind : 'passkey';
  const isTelegram = kind === 'telegram';
  const isBackup = !isTelegram && mode === 'backup';
  const codeLength = isTelegram ? TG_DIGITS : BACKUP_CODE_DIGITS;
  const name = String(step?.name || userName || 'Xodim');
  const resendIn = Math.max(0, Math.ceil((resendAt - now) / 1000));

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const finish = useCallback((serverVerified) => {
    if (typeof onDone === 'function') onDone({ serverVerified });
  }, [onDone]);

  // Server javobi: keyingi bosqich, tugadi yoki xato
  const applyOutcome = useCallback((res) => {
    if (res.ok && res.done) {
      finish(true);
      return;
    }
    if (res.ok && !res.done) {
      setStep(res.step);
      setMode('main');
      setCode('');
      setError('');
      if (res.step.kind === 'telegram') {
        setResendAt(Date.now() + 1000 * Number(res.step.telegram?.resendS || 60));
        setInfo('');
      }
      return;
    }
    setCode('');
    if (res.reason === 'wait') {
      setResendAt(Date.now() + 1000 * Number(res.resendS || 60));
      setInfo(res.message);
      return;
    }
    setError(res.message);
  }, [finish]);

  const handlePasskey = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (!step) {
        // Internetsiz: qurilmadagi ochiq kalit bilan
        const res = await checkPasskeyLocally(Array.isArray(localPasskeys) ? localPasskeys : []);
        if (res.ok) finish(false);
        else setError(res.message);
        return;
      }
      const signed = await signPasskeyStep(step);
      if (!signed.ok) {
        setError(signed.message);
        return;
      }
      applyOutcome(await continueAuthStep(step, 'passkey', signed.assertion));
    } finally {
      setBusy(false);
    }
  };

  const submitCode = useCallback(async (value) => {
    if (!step || busy) return;
    setBusy(true);
    setError('');
    try {
      applyOutcome(await continueAuthStep(step, isTelegram ? 'telegram' : 'backup', value));
    } finally {
      setBusy(false);
    }
  }, [applyOutcome, busy, isTelegram, step]);

  const pressDigit = useCallback((digit) => {
    if (busy || submittingRef.current || (!isTelegram && !isBackup)) return;
    if (code.length >= codeLength) return;
    const next = code + String(digit);
    setError('');
    setCode(next);
    if (next.length === codeLength) {
      submittingRef.current = true;
      setTimeout(() => {
        submittingRef.current = false;
        submitCode(next);
      }, 60);
    }
  }, [busy, code, codeLength, isBackup, isTelegram, submitCode]);

  const backspace = useCallback(() => {
    setError('');
    setCode(prev => prev.slice(0, -1));
  }, []);

  const handleResend = async () => {
    if (!step || busy || resendIn > 0) return;
    setBusy(true);
    setError('');
    try {
      const res = await continueAuthStep(step, 'resend');
      applyOutcome(res);
      if (res.ok && !res.done) {
        if (res.step.telegram?.sent) setInfo('✅ Yangi kod yuborildi');
        else setError("⏳ Juda ko'p kod so'raldi: bir necha daqiqadan keyin qayta urinib ko'ring.");
      }
    } finally {
      setBusy(false);
    }
  };

  const cancel = useCallback(() => {
    if (typeof onCancel === 'function') onCancel();
  }, [onCancel]);

  // Kompyuter klaviaturasi (ostidagi PIN oynasi raqamni olmasin)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        cancel();
      } else if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        pressDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        e.stopPropagation();
        backspace();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [backspace, cancel, pressDigit]);

  const tg = step?.telegram;
  const showPad = isTelegram || isBackup;
  const backupLeft = Number(step?.passkey?.backupLeft || 0);

  return createPortal(
    <div
      onClick={e => e.stopPropagation()}
      className="fixed inset-0 z-[310] bg-black/80 backdrop-blur-md overflow-y-auto overscroll-contain select-none animate-fade-in"
      data-testid="login-step-modal"
    >
      <div className="min-h-full flex items-center justify-center p-4">
        <div className="w-full max-w-sm bg-gray-900 text-white rounded-[32px] p-6 sm:p-7 shadow-2xl shadow-black/60 border border-gray-700/70 text-center">
          <div className={`w-14 h-14 rounded-2xl text-3xl flex items-center justify-center mx-auto mb-3 ${isTelegram ? 'bg-sky-500/15' : 'bg-brand-500/15'}`}>
            {isTelegram ? '✈️' : isBackup ? '🗝️' : '👆'}
          </div>
          <h3 className="text-lg font-bold tracking-tight">
            {title || (isTelegram ? '✈️ Smena kodi (Telegram)' : '🔑 Passkey: barmoq izi')}
          </h3>

          {isTelegram ? (
            <p className="text-xs font-medium text-gray-400 mt-1">
              👤 <strong className="text-sky-300">{name}</strong>:{' '}
              {tg?.sent === false && tg?.reason === 'rate'
                ? "juda ko'p kod so'raldi. Bir necha daqiqadan keyin \"Qayta yuborish\" ni bosing."
                : <>kafe Telegram botidan {tg?.to ? <strong className="text-gray-200">{tg.to}</strong> : 'sizga'} 6 raqamli kod yuborildi. Telegram'ni ochib kodni tering.</>}
            </p>
          ) : isBackup ? (
            <p className="text-xs font-medium text-gray-400 mt-1">
              👤 <strong className="text-brand-400">{name}</strong>: passkey qurilmasi yo'q bo'lsa - Authenticator zaxira kodi
              ({BACKUP_CODE_DIGITS} raqam, bir martalik). Egaga xabar boradi.
            </p>
          ) : (
            <p className="text-xs font-medium text-gray-400 mt-1">
              👤 <strong className="text-brand-400">{name}</strong>: 3-bosqich. Pastdagi tugmani bosing va barmoq izi, yuz yoki
              qurilma PIN'i bilan tasdiqlang.
              {!step && <span className="block mt-1 text-amber-300">📴 Internet yo'q: shu qurilmada tekshiriladi.</span>}
            </p>
          )}

          {showPad ? (
            <>
              {isTelegram ? (
                <div className="flex justify-center gap-2 my-5">
                  {Array.from({ length: TG_DIGITS }).map((_, idx) => (
                    <div
                      key={idx}
                      className={`w-10 h-12 rounded-xl flex items-center justify-center text-2xl font-bold border transition ${
                        error ? 'border-red-500/70 bg-red-500/10' : idx < code.length ? 'border-sky-500 bg-sky-500/10' : 'border-gray-700 bg-gray-800'
                      }`}
                    >
                      {code[idx] || ''}
                    </div>
                  ))}
                </div>
              ) : (
                <div className={`my-5 mx-auto max-w-[15rem] h-12 rounded-xl border flex items-center justify-center text-xl font-bold tracking-[0.2em] ${
                  error ? 'border-red-500/70 bg-red-500/10' : 'border-gray-700 bg-gray-800'
                }`}>
                  {code ? formatBackupCode(code) : <span className="text-sm tracking-normal text-gray-500">12345-67890</span>}
                </div>
              )}

              {busy ? (
                <p className="text-xs font-bold text-gray-400 mb-3">🔄 Server tekshirmoqda...</p>
              ) : error ? (
                <p className="text-xs font-bold text-red-400 mb-3" data-testid="login-step-error">{error}</p>
              ) : info ? (
                <p className="text-xs font-bold text-emerald-400 mb-3">{info}</p>
              ) : null}

              <div className="grid grid-cols-3 gap-2.5">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(num => (
                  <button
                    key={num}
                    type="button"
                    disabled={busy}
                    onClick={() => pressDigit(num)}
                    className="h-14 rounded-2xl bg-gray-800 hover:bg-brand-500/10 border border-gray-700/70 hover:border-brand-500/60 text-2xl font-semibold transition active:scale-90 disabled:opacity-40"
                  >
                    {num}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => { setCode(''); setError(''); }}
                  className="h-14 rounded-2xl bg-red-500/10 text-red-400 font-bold text-xs uppercase transition active:scale-90"
                >
                  Tozalash
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => pressDigit('0')}
                  className="h-14 rounded-2xl bg-gray-800 hover:bg-brand-500/10 border border-gray-700/70 hover:border-brand-500/60 text-2xl font-semibold transition active:scale-90 disabled:opacity-40"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={backspace}
                  className="h-14 rounded-2xl bg-gray-800/60 text-gray-300 font-bold text-xl transition active:scale-90"
                >
                  ⌫
                </button>
              </div>

              {isTelegram ? (
                <button
                  type="button"
                  onClick={handleResend}
                  disabled={busy || resendIn > 0}
                  className="mt-4 text-xs font-semibold text-sky-400 hover:text-sky-300 underline underline-offset-4 disabled:no-underline disabled:text-gray-500"
                >
                  {resendIn > 0 ? `Kod kelmadimi? Qayta yuborish (${resendIn} s)` : '🔁 Kodni qayta yuborish'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => { setMode('main'); setCode(''); setError(''); }}
                  className="mt-4 text-xs font-semibold text-brand-400 hover:text-brand-300 underline underline-offset-4"
                >
                  ← Passkey (barmoq izi) bilan
                </button>
              )}
              {isTelegram && (
                <p className="mt-3 text-[11px] text-gray-500">
                  Telegram ulanmagan yoki kod kelmasa - admin "Xodimlar" bo'limida "✈️ Telegram ulash" ni bossin.
                </p>
              )}
            </>
          ) : (
            <>
              {error && <p className="mt-4 text-xs font-bold text-red-400" data-testid="login-step-error">{error}</p>}
              <button
                type="button"
                onClick={handlePasskey}
                disabled={busy}
                className="mt-5 w-full py-4 rounded-2xl bg-brand-600 hover:bg-brand-500 disabled:opacity-60 text-white font-black text-base transition active:scale-95"
              >
                {busy ? '⏳ Kutilmoqda...' : '👆 Barmoq izi bilan tasdiqlash'}
              </button>
              {step && (
                <button
                  type="button"
                  onClick={() => { setMode('backup'); setCode(''); setError(''); }}
                  disabled={backupLeft === 0}
                  className="mt-4 text-xs font-semibold text-brand-400 hover:text-brand-300 underline underline-offset-4 disabled:no-underline disabled:text-gray-500"
                >
                  {backupLeft > 0 ? `Passkey qurilmasi yo'qmi? Zaxira kod bilan (${backupLeft} ta qolgan)` : "Zaxira kod qolmagan"}
                </button>
              )}
              <p className="mt-3 text-[11px] text-gray-500">
                Passkey boshqa qurilmada (telefonda) bo'lsa, brauzer oynasida "boshqa qurilma / QR" ni tanlab telefon bilan tasdiqlang.
              </p>
            </>
          )}

          <button
            type="button"
            onClick={cancel}
            className="mt-4 w-full py-3 rounded-full bg-gray-800 hover:bg-gray-700 text-gray-200 font-semibold text-sm transition active:scale-95"
          >
            Bekor qilish
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
