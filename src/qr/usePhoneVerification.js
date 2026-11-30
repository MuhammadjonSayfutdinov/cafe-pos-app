import { useCallback, useEffect, useRef, useState } from 'react';
import {
  PENDING_TTL_MS,
  applyPhoneStatus,
  isValidBotName,
  readPhoneSession,
  sessionFromStart,
  writePhoneSession
} from './phoneVerify';

// QR sahifa: mijoz telefonini Telegram bot orqali tasdiqlash holati (src/qr/phoneVerify.ts).
//  bot       - kafe boti nomi; null bo'lsa tasdiq o'chiq (bot ulanmagan yoki supabase/phone.sql yo'q) - tugma ko'rinmaydi
//  session   - { status: 'pending' | 'bound' | 'verified', phone, name, ... } yoki null
//  start()   - yangi tasdiq (token) olish, forget() - raqamni shu telefondan o'chirish, cancel() - tasdiqdan voz kechish
// Tasdiq kutilayotganda holat so'rab turiladi (oyna ochiq: 2,5 s, yopiq: 10 s, sahifaga qaytilganda darhol):
// mijoz Telegram'dan brauzerga qaytganda sahifa o'zi davom etadi.
const POLL_OPEN_MS = 2500;
const POLL_BACKGROUND_MS = 10000;

export default function usePhoneVerification(api, { watching = false, onVerified } = {}) {
  const [bot, setBot] = useState(null);
  const [session, setSessionState] = useState(() => readPhoneSession());
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const [expired, setExpired] = useState(false);

  const sessionRef = useRef(session);
  const onVerifiedRef = useRef(onVerified);
  onVerifiedRef.current = onVerified;

  const setSession = useCallback((next) => {
    sessionRef.current = next;
    setSessionState(next);
    writePhoneSession(next);
  }, []);

  useEffect(() => {
    if (!api || typeof api.phoneConfig !== 'function') return undefined;
    let stopped = false;
    api.phoneConfig()
      .then(c => { if (!stopped) setBot(isValidBotName(c?.bot) ? c.bot : null); })
      .catch(() => { if (!stopped) setBot(null); }); // supabase/phone.sql hali yo'q - tasdiq ko'rinmaydi
    return () => { stopped = true; };
  }, [api]);

  const check = useCallback(async () => {
    const s = sessionRef.current;
    if (!api || !s) return;
    if (s.status !== 'verified' && Date.now() - s.startedAt > PENDING_TTL_MS) {
      setSession(null);
      setExpired(true);
      return;
    }
    let res;
    try {
      res = await api.phoneStatus(s.id, s.secret);
    } catch {
      return; // internet yo'q: keyingi safar
    }
    if (sessionRef.current !== s) return; // shu orada boshqa tasdiq boshlangan yoki o'chirilgan
    const next = applyPhoneStatus(s, res);
    if (next === s) return;
    if (!next) {
      setSession(null);
      if (s.status !== 'verified') setExpired(true);
      return;
    }
    setSession(next);
    if (next.status === 'verified' && s.status !== 'verified' && typeof onVerifiedRef.current === 'function') {
      onVerifiedRef.current(next);
    }
  }, [api, setSession]);

  // Saqlangan tasdiq hali kuchdami (server o'chirgan bo'lishi mumkin): sahifa ochilganda bir marta
  const verifiedOnce = useRef(false);
  useEffect(() => {
    if (!api || verifiedOnce.current || sessionRef.current?.status !== 'verified') return;
    verifiedOnce.current = true;
    check();
  }, [api, check]);

  const waiting = Boolean(session && session.status !== 'verified');
  useEffect(() => {
    if (!api || !waiting) return undefined;
    check();
    const t = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState !== 'hidden') check();
    }, watching ? POLL_OPEN_MS : POLL_BACKGROUND_MS);
    const onBack = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onBack);
    window.addEventListener('focus', onBack);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onBack);
      window.removeEventListener('focus', onBack);
    };
  }, [api, waiting, watching, check]);

  const start = useCallback(async () => {
    if (!api) return null;
    setStarting(true);
    setError('');
    setExpired(false);
    try {
      const s = sessionFromStart(await api.phoneStart());
      if (!s) throw new Error("Serverdan noto'g'ri javob keldi. Qayta urinib ko'ring.");
      setSession(s);
      return s;
    } catch (e) {
      setError(e?.message || 'Xatolik yuz berdi');
      return null;
    } finally {
      setStarting(false);
    }
  }, [api, setSession]);

  const forget = useCallback(async () => {
    const s = sessionRef.current;
    setSession(null);
    setExpired(false);
    if (api && s) {
      try {
        await api.phoneForget(s.id, s.secret);
      } catch {
        // serverda 180 kundan keyin o'zi o'chadi
      }
    }
  }, [api, setSession]);

  const cancel = useCallback(() => {
    if (sessionRef.current && sessionRef.current.status !== 'verified') setSession(null);
    setError('');
    setExpired(false);
  }, [setSession]);

  return { bot, session, starting, error, expired, start, forget, cancel, check };
}
