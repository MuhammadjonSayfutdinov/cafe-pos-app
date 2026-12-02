// Telegram xabarlari navbatini turtish (supabase/security.sql 10-bo'lim, Edge Function "telegram-bot" ?flush=1).
// Xabarni (smena kodi, Egaga xavfli hodisa) faqat server yozadi; bu so'rov navbatni bo'shatishni so'raydi, xolos.
// Bot tokeni faqat Edge Function sirida: qurilma Telegram'ga o'zi yubormaydi.

const FLUSH_GAP_MS = 4000;
let lastPing = 0;
let timer: ReturnType<typeof setTimeout> | null = null;

/** https://<loyiha>.supabase.co -> .../functions/v1/telegram-bot?flush=1 (sinovda soxta server manzili) */
export function outboxFlushUrl(base: unknown): string | null {
  const b = typeof base === 'string' ? base.trim().replace(/\/+$/, '') : '';
  if (!/^https?:\/\/[^\s/]+$/.test(b)) return null;
  return `${b}/functions/v1/telegram-bot?flush=1`;
}

function functionsBase(): string {
  try {
    const env = import.meta.env;
    if (env.MODE === 'e2e' && env.VITE_FAKE_SYNC_URL) return String(env.VITE_FAKE_SYNC_URL);
    return String(env.VITE_SUPABASE_URL || '');
  } catch {
    return '';
  }
}

async function send(): Promise<void> {
  const url = outboxFlushUrl(functionsBase());
  if (!url || typeof fetch !== 'function') return;
  lastPing = Date.now();
  try {
    // Javob kerak emas: oddiy so'rov (CORS oldindan so'rovisiz), internet yo'q bo'lsa jim
    await fetch(url, { method: 'POST', mode: 'no-cors', cache: 'no-store', keepalive: true });
  } catch {
    // keyingi qurilma yoki keyingi holat so'rovi qayta turtadi
  }
}

/** Navbatni bo'shatishni so'rash (bir necha soniyada bir marta) */
export function pingTelegramOutbox(): void {
  if (timer) return;
  const wait = Math.max(0, FLUSH_GAP_MS - (Date.now() - lastPing));
  timer = setTimeout(() => {
    timer = null;
    send();
  }, wait);
}
