import { createPublicRpc, wrapPublic } from '../qr/qrApi';

// Kiosk va raqamli chek uchun API (kafe hisobisiz, kiosk kaliti bilan). Server: supabase/security.sql (9-bo'lim)
// va supabase/kiosk.sql.
//   hello(token, agent) -> { status: 'pending' | 'kiosk' | 'revoked', id, code, code_s, name, layout }
//   menu(token) -> { ok, kiosk: { id, name, layout }, cafe_name, categories, menu, popular, settings } | { ok: false, reason: 'device' }
//   submitOrder(token, items, ctx) -> { ok, id, number, receiptKey, hold, items, subTotal, total, createdAt, time, place }
//   receipt(id, key) -> { ok, number, items, total, paid, stage, ... } | { ok: false, reason: 'not_found' }
// Xato: error.message - tushunarli matn, error.hint - 'device' | 'rate' | 'token' | 'old' (SQL ishga tushirilmagan),
//   error.network - internet yo'q

const isMissingFunction = (e) => /could not find the function|schema cache|PGRST202|Funksiya topilmadi/i.test(String(e?.message || ''));
const isNetwork = (e) => /failed to fetch|network|load failed|internet aloqasi/i.test(String(e?.message || ''));

export async function createKioskApi() {
  const call = await createPublicRpc();
  if (!call) return null;

  const kioskCall = async (fn, args) => {
    try {
      return await call(fn, args);
    } catch (e) {
      if (isMissingFunction(e)) {
        const err = new Error('Kiosk serverda sozlanmagan: supabase/security.sql va supabase/kiosk.sql ni ishga tushiring');
        err.hint = 'old';
        throw err;
      }
      if (isNetwork(e)) e.network = true;
      throw e;
    }
  };
  const wrap = (fn) => async (...a) => {
    try {
      return await wrapPublic(fn)(...a);
    } catch (e) {
      if (isNetwork(e)) e.network = true;
      throw e;
    }
  };

  return {
    hello: wrap((token, agent = '') => kioskCall('kiosk_hello', { p_token: token, p_agent: String(agent || '').slice(0, 300) })),
    menu: wrap((token) => kioskCall('kiosk_menu', { p_token: token })),
    submitOrder: wrap((token, items, ctx = {}) => kioskCall('kiosk_submit_order', { p_token: token, p_items: items, p_ctx: ctx })),
    receipt: wrap((id, key) => kioskCall('kiosk_receipt', { p_id: id, p_key: key }))
  };
}
