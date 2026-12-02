import React, { useEffect, useMemo, useState } from 'react';
import useSticky from '../hooks/useSticky';
import useStoredValue from '../hooks/useStoredValue';
import { callRpc } from '../sync/engine';
import { isValidBotName } from '../qr/phoneVerify';
import { getRoleMeta } from '../constants/roles';
import {
  DEFAULT_STAFF_TG, STAFF_TG_HOURS, STAFF_TG_KEY, STAFF_TG_ROLES, normalizeStaffTgSettings
} from '../utils/staffSecurity';
import {
  DEFAULT_DISCOUNT_LIMITS, DISCOUNT_LIMITS_KEY, DISCOUNT_ROLES, limitText, normalizeDiscountLimits, serializeDiscountLimits
} from '../utils/discountLimits';
import ToggleSwitch from './ToggleSwitch';
import { notify } from '../utils/notify';

// Admin -> Tizim Sozlamalari -> "🔐 Xodimlar kirishi va chegirma" (6-bosqich, 2-qadam; supabase/security.sql 10-bo'lim).
//  1. Smena boshida Telegram kodi (KV pos_staff_tg, "Tizim sozlamalari" huquqi): qaysi rollar, necha soatda bir marta,
//     qat'iy rejim (Telegram ulanmagan xodim kira olmaydi). Xodimni ulash - "Xodimlar" kartasida "✈️ Telegram ulash".
//  2. Chegirma chegarasi rol bo'yicha (KV pos_discount_limits, faqat Ega): kassir va admin necha foiz / so'mgacha
//     o'zi bera oladi. Oshsa kassada chegarasi yetadigan rahbar tasdiqlaydi; server oshganini jurnalga yozadi.

const inputCls = 'w-full px-3 py-2.5 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-sm font-bold text-gray-900 dark:text-white outline-hidden focus:border-brand-500 disabled:opacity-60';
const labelCls = 'block text-[11px] font-black text-gray-500 dark:text-gray-400 mb-1';

const toInput = (v) => (v === null || v === undefined ? '' : String(v));
const fromInput = (v) => (String(v).trim() === '' ? null : Math.max(0, Number(String(v).replace(/[^\d.]/g, '')) || 0));

// Faqat Ega yozadi: boshqa adminning qurilmasida useSticky bo'sh qiymatni serverga yubormasin
function OwnerLimitsWriter({ value, onReady }) {
  const [, setSaved] = useSticky(DISCOUNT_LIMITS_KEY, value);
  useEffect(() => {
    onReady(() => setSaved);
  }, [onReady, setSaved]);
  return null;
}

export default function StaffSecuritySection({ users = [], isOwner = false, addAuditLog }) {
  const [savedTg, setSavedTg] = useSticky(STAFF_TG_KEY, DEFAULT_STAFF_TG);
  const savedLimits = useStoredValue(DISCOUNT_LIMITS_KEY);
  const [setSavedLimits, setLimitsWriter] = useState(null);
  const tg = normalizeStaffTgSettings(savedTg);
  const limits = normalizeDiscountLimits(savedLimits ?? DEFAULT_DISCOUNT_LIMITS);

  const [limitForm, setLimitForm] = useState(() => limits);
  const limitsKey = JSON.stringify(limits);
  useEffect(() => {
    setLimitForm(normalizeDiscountLimits(savedLimits ?? DEFAULT_DISCOUNT_LIMITS));
  }, [limitsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const [bot, setBot] = useState(undefined);
  useEffect(() => {
    let alive = true;
    callRpc('cust_phone_config', {})
      .then(res => { if (alive) setBot(isValidBotName(res?.bot) ? res.bot : ''); })
      .catch(() => { if (alive) setBot(null); });
    return () => { alive = false; };
  }, []);

  const staff = useMemo(() => (Array.isArray(users) ? users : []).filter(u => u && tg.roles.includes(String(u.role || '').toLowerCase())), [users, tg.roles]);
  const linked = staff.filter(u => u.telegramOn === true);
  const unlinked = staff.filter(u => u.telegramOn !== true);

  const saveTg = (patch, auditText) => {
    const next = { ...tg, ...patch };
    setSavedTg(next);
    if (typeof addAuditLog === 'function' && auditText) addAuditLog('Xavfsizlik sozlamasi', auditText);
  };

  const toggleRole = (role) => {
    const roles = tg.roles.includes(role) ? tg.roles.filter(r => r !== role) : [...tg.roles, role];
    saveTg({ roles }, `Telegram kodi rollari: ${roles.map(r => getRoleMeta(r).label).join(', ') || "yo'q"}`);
  };

  const setLimit = (role, field, value) => {
    setLimitForm(f => ({ ...f, roles: { ...f.roles, [role]: { percent: null, sum: null, ...(f.roles[role] || {}), [field]: fromInput(value) } } }));
  };

  const limitsDirty = JSON.stringify(limitForm) !== limitsKey;
  const saveLimits = () => {
    if (!isOwner || typeof setSavedLimits !== 'function') return;
    const clean = normalizeDiscountLimits(serializeDiscountLimits(limitForm));
    setSavedLimits(serializeDiscountLimits(clean));
    notify('✅ Chegirma chegarasi saqlandi');
    if (typeof addAuditLog === 'function') {
      addAuditLog('Chegirma chegarasi', clean.enabled
        ? DISCOUNT_ROLES.map(r => `${getRoleMeta(r).label}: ${limitText(clean.roles[r] || { percent: 0, sum: 0 })}`).join(' • ')
        : "o'chirildi");
    }
  };

  return (
    <div className="bg-white dark:bg-gray-800 rounded-3xl p-6 md:p-8 shadow-xs border border-gray-100 dark:border-gray-700 space-y-6" data-testid="staff-security-section">
      {isOwner && <OwnerLimitsWriter value={serializeDiscountLimits(limits)} onReady={setLimitsWriter} />}
      <div>
        <h3 className="text-lg font-black text-gray-900 dark:text-white">🔐 Xodimlar kirishi va chegirma</h3>
        <p className="mt-1 text-xs font-bold text-gray-500 dark:text-gray-400">
          Admin uchun 3-bosqich (passkey - barmoq izi) har bir admin o'z kartasida qo'shadi: Xodimlar va Parollar → "🔑 Passkey".
        </p>
      </div>

      {/* 1. Smena boshida Telegram kodi */}
      <div className="space-y-4 p-4 rounded-2xl bg-gray-50 dark:bg-gray-900/50 border border-gray-100 dark:border-gray-700">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-black text-gray-900 dark:text-white">✈️ Smena boshida Telegram kodi</p>
            <p className="mt-1 text-[11px] font-bold text-gray-500 dark:text-gray-400">
              Xodim PIN'ni tergach, kafe botidan uning Telegram'iga 6 raqamli kod keladi. Kod kiritilgach shu qurilmada
              {` ${tg.hours} `}soat qayta so'ralmaydi. PIN'ni bilib olgan begona odam xodim telefonisiz kira olmaydi.
            </p>
          </div>
          <ToggleSwitch
            checked={tg.enabled}
            onChange={v => saveTg({ enabled: v }, v ? 'Smena boshida Telegram kodi yoqildi' : "Smena boshida Telegram kodi o'chirildi")}
            label="Telegram kodi"
          />
        </div>

        {bot === '' && (
          <p className="text-xs font-black text-red-600 dark:text-red-400">
            ⛔ Kafe Telegram boti ulanmagan: pastdagi "📱 Mijoz telefonini tasdiqlash" bo'limida "🔗 Botni ulash" ni bosing
            (SUPABASE.md, 7-bo'lim). Bot ulanmaguncha kod so'ralmaydi.
          </p>
        )}
        {bot === null && (
          <p className="text-xs font-black text-amber-600 dark:text-amber-400">⚠️ Bot holatini tekshirib bo'lmadi (internet yoki SQL).</p>
        )}
        {bot && <p className="text-xs font-black text-emerald-700 dark:text-emerald-300">✅ Bot: @{bot}</p>}

        <div>
          <span className={labelCls}>Qaysi xodimlardan so'raladi</span>
          <div className="flex flex-wrap gap-1.5">
            {STAFF_TG_ROLES.map(role => {
              const meta = getRoleMeta(role);
              const on = tg.roles.includes(role);
              return (
                <button
                  key={role}
                  type="button"
                  onClick={() => toggleRole(role)}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-black transition ${on
                    ? 'bg-sky-600 text-white'
                    : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-700'}`}
                >
                  {meta.icon} {meta.label}
                </button>
              );
            })}
          </div>
          {tg.roles.includes('admin') && (
            <p className="mt-1 text-[10px] font-bold text-gray-400">Adminlar uchun Authenticator va passkey ham bor: Telegram kodi qo'shimcha bo'ladi.</p>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block">
            <span className={labelCls}>Kod necha soatda bir marta so'raladi</span>
            <select
              value={tg.hours}
              onChange={e => saveTg({ hours: Number(e.target.value) }, `Telegram kodi: ${e.target.value} soatda bir marta`)}
              className={inputCls}
            >
              {STAFF_TG_HOURS.map(h => <option key={h} value={h}>{h} soat (smena)</option>)}
            </select>
          </label>
          <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700">
            <span className="text-[11px] font-black text-gray-600 dark:text-gray-300">
              Qat'iy: Telegram ulanmagan xodim kira olmaydi
            </span>
            <ToggleSwitch
              checked={tg.strict}
              onChange={v => saveTg({ strict: v }, v ? "Telegram kodi: qat'iy rejim yoqildi" : "Telegram kodi: qat'iy rejim o'chirildi")}
              label="Qat'iy rejim"
            />
          </div>
        </div>

        <div className="text-xs font-bold text-gray-600 dark:text-gray-300">
          ✈️ Ulangan: <b>{linked.length}</b> / {staff.length}
          {unlinked.length > 0 && (
            <span className="block mt-1 text-[11px] text-amber-700 dark:text-amber-300">
              Ulanmagan: {unlinked.map(u => u.name).join(', ')} - Xodimlar kartasida "✈️ Telegram ulash".
              {!tg.strict && ' Ulanmaguncha ular kodsiz kiradi.'}
            </span>
          )}
        </div>
        <p className="text-[10px] font-bold text-gray-400">
          Internet bo'lmasa xodim avvalgidek kiradi, kod internet qaytganda so'raladi. Kod kelmasa yoki xato terilsa -
          "Shubhali amallar" hisobotida ko'rinadi.
        </p>
      </div>

      {/* 2. Chegirma chegarasi */}
      <div className="space-y-4 p-4 rounded-2xl bg-gray-50 dark:bg-gray-900/50 border border-gray-100 dark:border-gray-700">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-black text-gray-900 dark:text-white">🏷️ Chegirma chegarasi (rol bo'yicha)</p>
            <p className="mt-1 text-[11px] font-bold text-gray-500 dark:text-gray-400">
              Kassada qo'lda beriladigan chegirma (chek summasidan). Chegaradan oshsa - chegarasi yetadigan rahbar (yoki Ega)
              PIN bilan tasdiqlaydi. Ega - cheklovsiz. Bo'sh qoldirilgan maydon - shu bo'yicha cheklov yo'q, 0 - chegirma bera olmaydi.
              {!isOwner && ' Faqat Ega o\'zgartiradi.'}
            </p>
          </div>
          <ToggleSwitch
            checked={limitForm.enabled}
            locked={!isOwner}
            onChange={v => setLimitForm(f => ({ ...f, enabled: v }))}
            label="Chegirma chegarasi"
          />
        </div>
        <div className="space-y-2">
          {DISCOUNT_ROLES.map(role => {
            const meta = getRoleMeta(role);
            const r = limitForm.roles[role] || { percent: null, sum: null };
            return (
              <div key={role} className="grid grid-cols-1 sm:grid-cols-[8rem_1fr_1fr] gap-2 items-end">
                <p className="text-xs font-black text-gray-700 dark:text-gray-200 pb-2.5">{meta.icon} {role === 'admin' ? 'Admin (Egadan boshqa)' : meta.label}</p>
                <label className="block">
                  <span className={labelCls}>Foizgacha (%)</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    max="100"
                    value={toInput(r.percent)}
                    disabled={!isOwner}
                    onChange={e => setLimit(role, 'percent', e.target.value)}
                    className={inputCls}
                    placeholder="cheklovsiz"
                  />
                </label>
                <label className="block">
                  <span className={labelCls}>So'mgacha</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min="0"
                    value={toInput(r.sum)}
                    disabled={!isOwner}
                    onChange={e => setLimit(role, 'sum', e.target.value)}
                    className={inputCls}
                    placeholder="cheklovsiz"
                  />
                </label>
              </div>
            );
          })}
        </div>
        {isOwner && (
          <button
            type="button"
            onClick={saveLimits}
            disabled={!limitsDirty}
            className="w-full sm:w-auto px-5 py-3 rounded-2xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white font-black text-sm transition active:scale-95"
          >
            💾 Chegarani saqlash
          </button>
        )}
        <p className="text-[10px] font-bold text-gray-400">
          Hozir: {limits.enabled
            ? DISCOUNT_ROLES.map(r => `${getRoleMeta(r).label} - ${limitText(limits.roles[r] || { percent: 0, sum: 0 })}`).join(', ')
            : "o'chiq (avvalgidek: katta chegirma uchun PIN himoyasi qoidasi)"}
        </p>
      </div>
    </div>
  );
}
