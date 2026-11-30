import { createPublicRpc, wrapPublic } from '../qr/qrApi';

// Mijoz ilovasi uchun API (kirishsiz). Server tomoni: supabase/app.sql (va telefon tasdig'i - phone.sql).
//   home() -> { cafe_name, info, openNow, settings, categories, menu, popular, now }
//   submitOrder(items, note, ctx) -> { ok, id, items, subTotal, pickup }   (ctx: { cs, cst, pickup, lat, lng, acc })
//   profile(ctx) -> { ok, phone, name, customer: { bonusBalance, totalSpent, visitsCount } | null }
//   history(ctx) -> { requests, orders }, requestStatus(ids) -> qr_request_status
//   book(date, time, guests, note, ctx), bookings(ctx), cancelBooking(id, ctx)
//   phone* - usePhoneVerification uchun (QR sahifa bilan bir xil, raqam shu telefonda umumiy)
// Xato: error.message - mijozga ko'rsatiladigan matn, error.hint - 'off' | 'phone' | 'closed' | 'geo' | 'far' |
//   'pickup' | 'rate' | 'date' | 'guests' | 'old' (supabase/app.sql ishga tushirilmagan)

const isMissingFunction = (e) => /could not find the function|schema cache|PGRST202|Funksiya topilmadi/i.test(String(e?.message || ''));

export async function createAppApi() {
  const call = await createPublicRpc();
  if (!call) return null;

  // app.sql hali ishga tushirilmagan: tushunarli xato (hint 'old')
  const appCall = async (fn, args) => {
    try {
      return await call(fn, args);
    } catch (e) {
      if (isMissingFunction(e)) {
        const err = new Error('Mijoz ilovasi hali sozlanmagan. Kafega xabar bering.');
        err.hint = 'old';
        throw err;
      }
      throw e;
    }
  };
  const wrap = wrapPublic;

  return {
    home: wrap(() => appCall('app_home', {})),
    submitOrder: wrap((items, note = '', ctx = {}) => appCall('app_submit_order', { p_items: items, p_note: note, p_ctx: ctx })),
    profile: wrap((ctx = {}) => appCall('app_profile', { p_ctx: ctx })),
    history: wrap((ctx = {}) => appCall('app_history', { p_ctx: ctx })),
    book: wrap((date, time, guests, note = '', ctx = {}) =>
      appCall('app_book', { p_date: date, p_time: time, p_guests: guests, p_note: note, p_ctx: ctx })),
    bookings: wrap((ctx = {}) => appCall('app_bookings', { p_ctx: ctx })),
    cancelBooking: wrap((id, ctx = {}) => appCall('app_cancel_booking', { p_id: id, p_ctx: ctx })),
    requestStatus: wrap((ids) => call('qr_request_status', { p_ids: ids })),
    phoneConfig: wrap(() => call('cust_phone_config', {})),
    phoneStart: wrap(() => call('cust_phone_start', {})),
    phoneStatus: wrap((id, secret) => call('cust_phone_status', { p_id: id, p_secret: secret })),
    phoneForget: wrap((id, secret) => call('cust_phone_forget', { p_id: id, p_secret: secret }))
  };
}
