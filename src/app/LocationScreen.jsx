import React from 'react';
import { Card, Empty, Icon, Notice, Pill } from './AppUi';
import { distanceMeters, formatDistance, isLatLng, mapLinks, telHref, travelHint } from './appLogic';
import { hoursLabel } from '../utils/cafeTime';

// Joylashuv: manzil, mo'ljal, ish vaqti, telefon, xarita (Google / Yandex), kafegacha masofa.
// Xarita ilova ichiga joylanmaydi (sayt xavfsizlik qoidasi: begona sahifa yo'q) - tugma xarita ilovasini ochadi.
// Mijoz joylashuvi faqat masofa uchun, telefonda hisoblanadi (serverga yuborilmaydi)
export default function LocationScreen({ app }) {
  const { data, position, geo, requestPosition } = app;
  const info = data.info || {};
  const point = isLatLng(info) ? { lat: info.lat, lng: info.lng } : null;
  const links = mapLinks(point);
  const tel = telHref(info.phone);
  const hours = hoursLabel(info);
  const dist = point && position ? distanceMeters(position, point) : null;

  if (!point && !info.address && !tel) {
    return (
      <div className="max-w-xl mx-auto px-4 pt-6 animate-fade-in">
        <Empty icon="pin" title="Manzil hali kiritilmagan" text="Kafe ma'lumotlari tez orada qo'shiladi" />
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto px-4 pt-4 space-y-4 animate-fade-in">
      <h1 className="text-2xl font-extrabold tracking-tight text-zinc-100">Joylashuv</h1>

      <Card className="p-5 space-y-4">
        {info.address && (
          <div className="flex gap-3">
            <Icon name="pin" className="w-5 h-5 text-brand-500 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-zinc-100" data-testid="location-address">{info.address}</p>
              {info.landmark && <p className="text-sm text-zinc-400 mt-0.5">Mo'ljal: {info.landmark}</p>}
            </div>
          </div>
        )}
        <div className="flex gap-3 items-center">
          <Icon name="clock" className="w-5 h-5 text-brand-500 shrink-0" />
          <p className="text-sm text-zinc-200 flex-1">{hours ? `Har kuni ${hours}` : 'Ish vaqti kiritilmagan'}</p>
          <Pill tone={data.openNow ? 'green' : 'red'}>{data.openNow ? 'Hozir ochiq' : 'Hozir yopiq'}</Pill>
        </div>
        {tel && (
          <a href={tel} className="flex gap-3 items-center group">
            <Icon name="phone" className="w-5 h-5 text-brand-500 shrink-0" />
            <span className="text-sm text-zinc-200 group-hover:text-white underline-offset-4 group-hover:underline">{info.phone}</span>
          </a>
        )}
      </Card>

      {links && (
        <Card className="p-5 space-y-3">
          <p className="font-bold text-zinc-100">🗺️ Xaritada</p>
          <div className="grid sm:grid-cols-3 gap-2">
            <a href={links.route} target="_blank" rel="noopener noreferrer" data-testid="map-route" className="text-center px-4 py-3 rounded-full bg-brand-600 hover:bg-brand-700 text-white font-semibold text-sm transition">
              🧭 Yo'l ko'rsatish
            </a>
            <a href={links.google} target="_blank" rel="noopener noreferrer" className="text-center px-4 py-3 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-100 font-semibold text-sm transition">
              Google Maps
            </a>
            <a href={links.yandex} target="_blank" rel="noopener noreferrer" className="text-center px-4 py-3 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-100 font-semibold text-sm transition">
              Yandex Xarita
            </a>
          </div>

          {dist !== null ? (
            <p className="text-sm text-zinc-300 pt-1" data-testid="location-distance">
              📍 Kafegacha {formatDistance(dist)} • {travelHint(dist)}
            </p>
          ) : (
            <div className="pt-1 space-y-2">
              <button
                type="button"
                onClick={() => requestPosition().catch(() => {})}
                disabled={geo.state === 'asking'}
                className="px-5 py-2.5 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-sm font-semibold transition disabled:opacity-50"
              >
                {geo.state === 'asking' ? 'Aniqlanmoqda...' : '📍 Kafegacha masofani ko\'rish'}
              </button>
              {geo.error && <Notice tone="gray">{geo.error}</Notice>}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
