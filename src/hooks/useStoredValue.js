import { useEffect, useState } from 'react';
import { SAME_TAB_EVENT } from '../sync/config';

// Faqat O'QISH uchun: localStorage'dagi (bulutdan kelgan) qiymat va uning o'zgarishlari.
// useSticky dan farqi - standart qiymatni saqlamaydi va bulutga yubormaydi. Yozish huquqi faqat ba'zi xodimlarda bo'lgan
// sozlamalar uchun (masalan, pos_discount_limits - faqat Ega): boshqa xodimning qurilmasi bo'sh qiymatni serverga
// yubormasin (server rad etadi va "shubhali amal" deb yozadi).

const read = (key) => {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? undefined : JSON.parse(raw);
  } catch {
    return undefined;
  }
};

export default function useStoredValue(key) {
  const [value, setValue] = useState(() => read(key));
  useEffect(() => {
    setValue(read(key));
    const onStorage = (e) => {
      if (e.key === key) setValue(read(key));
    };
    const onSameTab = (e) => {
      if (e.detail?.key === key) setValue(e.detail.newValue);
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener(SAME_TAB_EVENT, onSameTab);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(SAME_TAB_EVENT, onSameTab);
    };
  }, [key]);
  return value;
}
