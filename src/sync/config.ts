// Bulutda sinxronlash: qaysi ma'lumot serverga chiqadi.
//
// RECORD_COLLECTIONS - har bir element alohida yozuv (id bo'yicha). Qiymat: boshqa qurilmadan
//   kelgan yangi yozuv ro'yxatning boshiga ('prepend') yoki oxiriga ('append') qo'shiladi.
// KV_KEYS - butun qiymat bitta yozuv (sozlamalar).
// Qolgan barcha kalitlar (tungi rejim, PIN bloki, oshxona ekrani sozlamalari, savatchalar)
// faqat shu qurilmada qoladi.

export const SAME_TAB_EVENT = 'local-storage-update';

/** Boshqa qurilmadan kelgan yangi yozuv ro'yxatning qayeriga qo'shiladi */
export type RecordPlacement = 'prepend' | 'append';

export const RECORD_COLLECTIONS: Readonly<Record<string, RecordPlacement>> = Object.freeze({
  pos_orders: 'prepend',
  pos_menu: 'append',
  pos_users: 'append',
  pos_inventory: 'append',
  pos_inv_logs: 'prepend',
  pos_customers: 'prepend',
  pos_expenses: 'prepend',
  pos_audit_logs: 'prepend',
  pos_calls: 'append',
  pos_qr_requests: 'prepend', // mijoz telefonidan QR-buyurtma so'rovlari (supabase/qr.sql)
  pos_shifts: 'prepend', // kassa smenalari va Z-hisobotlar
  pos_promos: 'prepend', // promo-kodlar va kuponlar (src/utils/promo.ts; yozish - "Tizim sozlamalari" huquqi)
  pos_bookings: 'prepend' // mijoz ilovasidan stol bron so'rovlari (supabase/app.sql, src/utils/bookings.ts)
});

export const KV_KEYS: readonly string[] = Object.freeze([
  'pos_cafe_name',
  'pos_service_fee',
  'pos_tables',
  'pos_categories',
  'pos_override_enabled', // eski umumiy PIN himoyasi tugmasi (eski versiyadagi qurilmalar uchun)
  'pos_pin_rules', // PIN himoyasi har amal uchun alohida (src/utils/pinRules.ts)
  'pos_owner', // Ega (kafe egasi): { id, at, by } (src/utils/adminRights.ts)
  'pos_kds_stations', // oshxona sexlari (bar, issiq sex): [{ id, name, icon, categories }] (src/utils/kitchenStations.ts)
  'pos_telegram_config',
  'pos_reservations',
  'pos_table_timers',
  'pos_waiter_payroll_rules',
  'pos_revenue_target_limit',
  'pos_delivery_fee', // yetkazish narxi (standart)
  'pos_qr_base_url', // stol QR kodi ochadigan sayt manzili (src/qr/tableQrUrl.js)
  'pos_qr_secret', // stol QR kalitlari siri (src/qr/tableKey.js); mijozga ko'rinmaydi
  'pos_qr_geofence', // "faqat kafe ichidan" buyurtma: kafe joylashuvi va radius (src/qr/tableKey.js)
  'pos_app_settings', // mijoz ilovasi: buyurtma/bron yoqilganmi, radius, bron kunlari (supabase/app.sql -> app_settings)
  'pos_cafe_info', // kafe manzili, telefoni, ish vaqti, joylashuvi (mijoz ilovasi, supabase/app.sql -> app_info)
  'pos_kiosk_settings', // kiosk: "Kassada to'layman" oshxonaga qachon, 60+15 s, tillar (supabase/kiosk.sql -> kiosk_settings)
  'pos_staff_tg', // xodimga smena boshida Telegram kodi: { enabled, roles, hours, strict } (src/utils/staffSecurity.ts)
  'pos_discount_limits' // chegirma chegarasi rol bo'yicha, faqat Ega: { enabled, roles } (src/utils/discountLimits.ts)
]);

export const isRecordCollection = (key: string): boolean => Object.prototype.hasOwnProperty.call(RECORD_COLLECTIONS, key);
export const isKvKey = (key: string): boolean => KV_KEYS.includes(key);
export const isSyncedKey = (key: string): boolean => isRecordCollection(key) || isKvKey(key);

// Sinxronlashning o'z xizmat kalitlari (faqat qurilmada)
export const OUTBOX_KEY = 'pos_sync_outbox';
export const DEVICE_ID_KEY = 'pos_device_id';
export const INIT_IDENTITY_KEY = 'pos_sync_identity';
export const LAST_SERVER_TS_KEY = 'pos_sync_last_ts';
/** Oxirgi to'liq (butun baza) sinxron vaqti, ms. Qolgan paytda faqat o'zgarishlar olinadi */
export const LAST_FULL_SYNC_KEY = 'pos_sync_last_full';
