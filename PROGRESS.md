# PROGRESS — cafe-pos-app

Oxirgi yangilanish: 2026-12-06
Joriy bosqich: **pilot**. 3-bosqich (Supabase) va 4-bosqichning asosiy funksiyalari `tortinchi-bosqich` branch'ida. Sozlash: `SUPABASE.md`.

> Bu fayl Claude uchun yozilgan. Barcha kodni faqat Claude yozadi (Gemini ishlatilmaydi).
> Yangi chatda birinchi navbatda shu faylni va `ai-context.txt` ni o'qi.

## Claude uchun ko'rsatmalar

**Foydalanuvchi:** o'zbek tilida, qisqa va sodda javob yoz. Doimiy qoidalar: `CLAUDE.md` (hamma ishni o'zing qil,
foydalanuvchi qilishi kerak bo'lganini alohida ajrat, har bir buyruq uchun kutilgan javobni yoz).

**Commit va push (foydalanuvchi qarori, 2026-11-25):** GitHub'ga yoza oladigan sessiyada Claude o'zgarishni
o'zi `master` ga commit va push qiladi (so'ramasdan). Oldin `npm run build` o'tishi shart. Foydalanuvchi
kodni VS Code'ga `git pull` bilan oladi.

**Cheklovlar (GitHub'ga yoza olmaydigan sessiyada):** foydalanuvchi kodni VS Code'ga ko'chiradi, sinaydi, xato bo'lsa konsol matnini (5–10 qator) yuboradi.

**Sessiya boshida:**
1. Bu fayl va `ai-context.txt` ni o'qi.
2. "Joriy vazifa" dagi fayllarni so'ra yoki GitHub'dan o'qi. Butun repoga, zipga va `node_modules` ga tegma.
3. Katta fayllarda (`CashierMode`, `StatsMode`, `WaiterMode`) faqat kerakli funksiyani so'ra yoki qatorlar oralig'ini o'qi.

**Javob formati (har vazifa):**
1. Nima o'zgaradi: 1–2 jumla.
2. Har fayl uchun: fayl nomi, funksiya nomi, to'liq yangi funksiya (yoki "eski → yangi" bloki).
3. "Sinab ko'rish": 2–3 qadam.
4. "PROGRESS.md da yangila": qaysi qatorni `[x]` qilish va commit xabari.

**Token tejash:** bitta vazifa = bitta chat. Tahlilni uzaytirma, tuzatishni ber. Kod yozish qoidalari: `ai-context.txt` 2-bo'lim.

## Ish tartibi

1. Foydalanuvchi yangi chat ochadi va "Joriy vazifa" ni yozadi (pastdagi andoza).
2. Claude kerakli fayllarni o'qiydi va tuzatishni beradi.
3. Claude `master` ga commit va push qiladi ("<bosqich>: <vazifa>"); foydalanuvchi `git pull` qilib sinaydi.
4. Xato chiqsa, shu chatda konsol matnini yuboradi, Claude tuzatadi.
5. Qabul qilingach, jadvaldagi `[ ]` → `[x]` va commit hash yoziladi.

Ixtiyoriy tekshiruv: commit havolasini `.diff` bilan yuborsa, Claude faqat o'zgarishni o'qiydi:
`https://github.com/MuhammadjonSayfutdinov/cafe-pos-app/commit/<hash>.diff`

## Joriy vazifa

**Pul va ombor hisobi tekshiruvlari (5-bosqich, 2026-12-06):** bajarildi (kod `master` da). Summa, chegirma, bonus va ombor
hisobi uchun Vitest: `tests/order-totals.test.js` (15 ta, shu jumladan 500 ta tasodifiy chekda "jami = taomlar + xizmat haqi -
chegirma - bonus"), yangi `tests/bonus.test.js` (15) va `tests/inventory-calc.test.js` (27); `npm run test:money` (yoki
`test:totals`, `test:bonus`, `test:inventory`), jami 22 to'plam, 281. `inventoryCalc.js` -> `inventoryCalc.ts` (TypeScript).
Bonus hisobi kassadan `customerTier.ts` ga chiqarildi (`bonusToUse`, `cashbackFor`, `applyPaymentToCustomer`,
`canOpenBonusCard`), ombordan ayirish - `inventoryCalc.ts` (`orderUsage`, `deductStock`). Tuzatilgan xatolar: B41-B47
(narx o'zgarsa masalliq noto'g'ri ayirilardi, taom id bo'yicha emas nom bo'yicha topilardi, `rawQty` bo'sh retsept qatori
ayirilmasdi, kassada tarix/ogohlantirish eski nusxadan, bonus balansi eski nusxadan, 4 belgili "raqam" bilan bonus kartasi,
manfiy/cheksiz narx). Brauzerda (1440 px) sinaldi: narx 40 000 -> 45 000 bo'lgan ochiq chek to'landi - go'sht to'g'ri
(0.405 kg), guruch yetmagani "kamomad"; bonus MAX + shu orada boshqa kassa ishlatgan bonus - balans eng so'nggi yozuvdan;
qisqa raqamda "to'liq raqamni kiriting" maslahati. **Foydalanuvchi qilishi kerak:** hech narsa (SQL o'zgarmadi).
Topilgan, lekin tuzatilmagan: Statistika tannarxi (`StatsMode` -> `getDishUnitCost`) `inventoryCalc` ni nusxalagan (o'z birlik
funksiyasi, porsiya narx nisbatidan) - `itemUsage` ga o'tkazish kerak; ombor/menyu ekranlarida birlik funksiyalari 4 joyda
nusxa (`WarehouseMode`: karobka, `WarehouseStockTab`: quti); oshxona rad etish yozuvida `variantName` yo'q - qaytarishda
masalliq narx nisbatidan; kassada mijoz oxirgi 4 raqam yoki ism bo'yicha birinchi mos bilan topiladi (kassir ekrandagi
ismni tekshiradi). Navbatdagi ish: foydalanuvchi tanlaydi (Click/Payme; 3-qadamning qolgani - Telegram'siz mijoz, push xabar).

**Xavfsizlik poydevori qolgani (6-bosqich, 2-qadam, 2026-12-02):** bajarildi (kod `master` da). To'rt qism, server
`supabase/security.sql` 10-bo'lim (yangi jadvallar: `pos_auth_tickets`, `pos_staff_tg*`, `pos_tg_outbox`,
`pos_security_events`; `pos_pin_check` endi PIN/TOTP dan keyin keyingi bosqichni so'raydi - `pos_auth_step`).
1) **✈️ Smena boshida Telegram kodi:** admin "🔐 Xodimlar kirishi va chegirma" da yoqadi (rollar, 4-24 soat, qat'iy rejim),
xodimni kartasidagi "✈️ Telegram ulash" QR kodi bilan kafe botiga ulaydi (`/start st_<token>`). Kirishda kod Telegram'ga
keladi (navbat `pos_tg_outbox`, Edge Function `?flush=1` yuboradi, qurilma turtadi), shu qurilmada smena davomida qayta
so'ralmaydi; 5 xato - chipta yopiladi, qurilma bloklanadi; internetsiz - kod internet qaytganda so'raladi (kiritmasa - chiqadi).
2) **🔑 Admin passkey (3-bosqich):** o'z kartasida qo'shadi (avval Authenticator), kirish va qurilma tasdig'ida
PIN → kod → barmoq izi. Imzo SERVERDA tekshiriladi (PL/pgSQL: ES256 - P-256 egri chizig'i, RS256; ~10 ms), hisoblagich,
sayt, UV; internetsiz - qurilmadagi ochiq kalit bilan (WebCrypto). Qurilma yo'q - zaxira kod (Egaga xabar).
3) **🚨 Shubhali amallar:** server jurnali (xato PIN/blok, qurilmalar, ruxsatsiz urinish, chegirma chegarasi, Ega/xavfsizlik
sozlamasi, boshqa xodimga PIN, 2-bosqichni o'chirish, xodim/jurnal/chek o'chirish), xavflilari darhol Egaga kafe boti orqali.
Statistika → "🚨 Shubhali amallar" (server + cheklar: pre-chekdan keyin chegirma, tayyor taomni bekor qilish, pul qaytarish,
kamomad + audit) → "📤 Telegramga yuborish"; smena yopilganda o'zi. 4) **🏷️ Chegirma chegarasi rol bo'yicha** (faqat Ega):
kassir/admin foiz va so'm; oshsa chegarasi yetadigan rahbar tasdiqlaydi, chekka `discountBy`/`discountApprovedBy`, server
tekshirib jurnalga yozadi (chekni rad etmaydi - internetsiz navbat). Tekshiruvlar: `npm run test:staff` (jami 20 to'plam,
233), SQL `scripts/sql-test/staff-auth-test.sql` (118 ta, Node imzolari bilan; jami 378, ikki marta ishga tushirish ham),
bot - `tests/telegram-bot.test.js`. Soxta server xavfsiz rejimi (`VITE_FAKE_SECURE=1`) bilan brauzerda: Telegram ulash va
kod (xato/to'g'ri/qayta kirish), 2FA + passkey (virtual autentifikator) bilan kirish, zaxira kod, kassada 20% → rahbar
tasdig'i, hisobot; 390 px, yorug'/tungi. **Foydalanuvchi qilishi kerak:** Supabase'da yangilangan `security.sql`, Edge Function
`telegram-bot` ni yangi kod bilan qayta deploy, keyin sozlamada yoqish va xodimlarni ulash (SUPABASE.md, 10-bo'lim).
Navbatdagi ish: foydalanuvchi tanlaydi (Click/Payme; 3-qadamning qolgani - Telegram'siz mijoz, push xabar).

**Kiosk (6-bosqich, 4-qadam, 2026-12-01):** bajarildi (kod `master` da). Sahifa `<sayt>/?kiosk=1` - kafe ichidagi sensorli
ekran (sichqoncha bilan ham). Oqim: **kutish ekrani** (kafe nomi, "Xush kelibsiz!", til tugmalari: o'zbek / rus / ingliz) →
**joy** (🍽️ Shu yerda / 🛍️ Olib ketaman) → **menyu va savat** (toifalar, "⭐ Ommabop", taom oynasi: rasm, porsiya, soni) →
**to'lov** ("💵 Kassada to'layman"; Click/Payme keyin) → **chek**: katta buyurtma raqami, "kassaga boring, raqamni ayting",
**raqamli chek QR kodi** (`?receipt=<id>&k=<kalit>`: telefonda holat - kassada to'lang → tayyorlanmoqda → tayyor → berildi,
8 s da yangilanadi, uch tilda). Harakatsizlik: **60 s** - "Hali shu yerdamisiz?" (katta sanoq), yana **15 s** - ekran o'zi
tozalanadi (savat, til, joy); chek ekrani 30 s da yopiladi. **Uch uslub** (`pickLayout`): vertikal kiosk (1080x1920, katta
tugmalar, pastda savat), gorizontal monitor (chapda toifalar, o'rtada taomlar, o'ngda savat doim ko'rinadi), planshet
(ixcham, telefon kengligida ham) - o'lcham/yo'nalishdan o'zi, admin majburan belgilaydi. Boshlaganda to'liq ekran, ekran
o'chmaydi (Wake Lock), yangi versiya faqat kutish ekranida o'rnatiladi. **Qurilma tasdig'i** (`security.sql`, 9-bo'lim):
kiosk kafe hisobiga ulanmaydi, o'zida 64 belgili kalit yaratadi, ekranida **6 raqamli ulash kodi** (15 daqiqa); Ega yoki
"Tizim sozlamalari" huquqli admin **Tizim sozlamalari → "🖥️ Kiosklar" → "➕ Kiosk ulash"** da kodni kiritadi. Kiosk holati
`'kiosk'` (hech qachon `'trusted'` emas): jadvallarni o'qiy olmaydi, `pos_push_*` ga yoza olmaydi, PIN tekshira olmaydi -
**faqat menyu va yangi buyurtma** (`supabase/kiosk.sql`: `kiosk_menu`, `kiosk_submit_order`, narx serverda). Bloklash,
qayta tasdiqlash, nom, uslub - "🖥️ Kiosklar" ro'yxatida (🟢 ishlayapti / ⚪️ aloqa yo'q). Buyurtma "Olib ketish #N" (kunlik
raqam, xizmat haqisiz) bo'lib kassaga **🖥️ belgisi** bilan tushadi. **"Kassada to'layman" sozlamasi**: standart
**"To'lovdan keyin"** - chekda `kitchenHold`, oshxona ko'rmaydi, kassir to'lovni olganda oshxonaga o'tadi (taymer to'lov
vaqtidan; `keepInKitchenOnPayment`), yoki **"Darhol"**. Boshqa sozlamalar: harakatsizlik (30-180 s) va oyna (10-30 s),
tillar, "Shu yerda?" savoli, kutish ekrani matni. Tekshiruvlar: `npm run test:kiosk` (22 ta; jami 18 to'plam, 205),
SQL `scripts/sql-test/kiosk-test.sql` (76 ta; jami 260, ikki marta ishga tushirish ham). Soxta server bilan brauzerda:
1080x1920, 1920x1080, 820x1180, 360 px; ulash → buyurtma → oshxona ko'rmaydi → kassa to'ladi → oshxonada; "Darhol"; 30+5 s
taymer; uslubni admin o'zgartirdi; bloklandi. **Foydalanuvchi qilishi kerak:** Supabase'da yangilangan `security.sql`,
keyin `kiosk.sql` (SUPABASE.md, 9-bo'lim), kiosk kompyuterida Chrome kiosk rejimi va ulash. Topilgan, lekin tuzatilmagan:
to'lanmagan kiosk cheki kassada o'zi bekor bo'lmaydi (mijoz kelmasa kassir bekor qiladi). Navbatdagi ish: foydalanuvchi
tanlaydi (Click/Payme - kioskda karta bilan to'lov; 3-qadamning qolgani; push xabar).

**Mijoz ilovasi (6-bosqich, 3-qadam, 2-qism, 2026-11-30):** bajarildi (kod `master` da). Alohida sahifa
`<sayt>/?app=1` (stolga bog'lanmagan; stoldagi QR-menyu `PublicQrApp`/`CustomerQRView` va `qr.sql` himoyasi o'zgarmadi).
Sahifalar: **bosh sahifa** (ish vaqti "● Hozir ochiq", tezkor tugmalar, faol buyurtma, bonus, ommabop taomlar, toifalar),
**menyu** (qidiruv, toifa), **taom sahifasi** (rasmlar, porsiya, soni, oshpazga izoh), **savat** (olib ketish vaqti:
"imkon qadar tez" yoki 15 daqiqalik vaqtlar, izoh, taxminiy bonus), **buyurtmalar** (holat: tasdiqlanmoqda →
tayyorlanmoqda → tayyor → olib ketildi, 8 s da yangilanadi; tarix: ilova, stoldagi QR va kassada shu raqam bilan
to'langan cheklar, bonusi bilan), **profil va bonus** (kassadagi karta: balans, daraja, keyingi darajagacha, tashriflar),
**stol bron** (sana, vaqt, mehmonlar, izoh; mening bronlarim, bekor qilish), **joylashuv** (manzil, mo'ljal, ish vaqti,
telefon, Google/Yandex xarita, "Yo'l ko'rsatish", kafegacha masofa - ruxsat bermasa ham ilova ishlaydi). Buyurtma va bron
**faqat Telegram orqali tasdiqlangan raqam bilan**, admin yoqmaguncha o'chiq. Xodim tomoni: ilova buyurtmasi QR-so'rovlar
ro'yxatida "📲 Ilova: olib ketish • 🕒 18:30" → qabul qilinsa "Olib ketish #N"; ekran tepasida **"📲 Ilovadan yangi bron"**
(stol tanlab tasdiqlash / rad etish sababi bilan; bugungisi ofitsiant stollar xaritasiga ham), bugungi bronlar ("Keldi",
"Kelmadi"). Kassada chek tanlansa tasdiqlangan mijozning raqami serverdan o'zi yoziladi → bonus shu mijozga.
Admin: Tizim sozlamalari → **"📲 Mijoz ilovasi"** (yoqish, tayyorlash vaqti, masofa, bron kunlari, mehmonlar, manzil,
telefon, ish vaqti, joylashuv, havola + QR kod). Server: `supabase/app.sql` (yangi), `phone.sql` (mijozga tasodifiy `ref`),
`qr.sql` (ilova so'rovlari stol cheklovlariga kirmaydi). Tekshiruvlar: `npm run test:app` (24 ta; jami 17 to'plam, 183),
SQL `scripts/sql-test/app-test.sql` (61 ta; jami 184). Soxta server bilan brauzerda 360/390/1280 px sinaldi (buyurtma,
tasdiq, holat, profil, bron, joylashuv, xodim paneli, kassa bonusi, admin bo'limi, stoldagi QR-menyu buzilmagani).
**Foydalanuvchi qilishi kerak:** Supabase'da `phone.sql`, `qr.sql`, keyin `app.sql` (SUPABASE.md, 8-bo'lim), admin
"📲 Mijoz ilovasi" da yoqish va manzil/ish vaqtini kiritish. Navbatdagi ish: foydalanuvchi tanlaydi (3-qadamning qolgani:
Telegram'i yo'q mijozni ofitsiant tasdiqlashi; push xabar; 4-qadam - kiosk).

**Mijoz telefonini Telegram bot orqali tasdiqlash (6-bosqich, 3-qadam, 1-qism, 2026-11-30):** bajarildi (kod `master` da).
QR-menyuda (mijoz telefoni) sarlavhada 📱 tugmasi va savatchada "Tasdiqlash": oyna ochilganda server bir martalik token
va maxfiy kalit beradi, "✈️ Telegram'ni ochish" `t.me/<bot>?start=<token>` ni ochadi (kompyuterda - QR kod), botda Start →
"📱 Raqamimni yuborish" → sahifa o'zi "✅ tasdiqlangan" bo'ladi (holatni so'rab turadi, brauzerga qaytganda darhol).
Tasdiqlangan raqam telefonda 180 kun, keyingi QR-buyurtmalarga qo'shiladi: ofitsiant kartasida "✅ Tasdiqlangan mijoz:
Ism, +998 90 *** ** 67 (Telegram)" (to'liq raqam xodimga bormaydi). Bot - Supabase Edge Function
(`supabase/functions/telegram-bot/index.ts`, tashqi kutubxonasiz), token faqat uning sirida (`TELEGRAM_BOT_TOKEN`).
Server: `supabase/phone.sql` (yangi), `supabase/qr.sql` (buyurtmaga belgi). Admin: Tizim sozlamalari → "📱 Mijoz telefonini
tasdiqlash" (holat va "🔗 Botni ulash / tekshirish": webhook, JWT o'chirilganmi, SQL bormi). Bot ulanmaguncha mijozga tugma
ko'rinmaydi. Tekshiruvlar: `npm run test:phone` (27 ta; jami 16 to'plam, 159), SQL `scripts/sql-test/phone-test.sql` (36 ta).
Soxta server bilan brauzerda 390/1280 px sinaldi (tasdiq, buyurtma, xodim kartasi, admin bo'limi). **Foydalanuvchi qilishi
kerak:** BotFather'da yangi bot, Supabase'da `phone.sql` va `qr.sql`, Edge Function `telegram-bot` (JWT o'chiq, sir
`TELEGRAM_BOT_TOKEN`), keyin "🔗 Botni ulash / tekshirish" - `SUPABASE.md`, 7-bo'lim. Navbatdagi ish: 3-qadamning 2-qismi
(Telegram'i yo'q mijozni ofitsiant tasdiqlaydi) yoki foydalanuvchi tanlovi.

**Buyurtma turi, qoralamalar, promo-kod va kupon (6-bosqich, 1-qadam qolgani, 2026-11-30):** bajarildi (kod `master` da).
Ofitsiant ekranining tepasida bitta tanlov: "🪑 Zalda | 🛍️ Olib ketish | 🛵 Yetkazish | 💾 Qoralamalar" (soni va
oshxona xabari belgisi bilan). Olib ketish va yetkazish cheklari o'z bo'limida karta bo'lib turadi ("➕ Yangi ..." kartasi
bilan), stollar xaritasida endi faqat zal. Tur qoidasi bitta joyda: `src/utils/orderType.ts` (yangi chekka `orderType`
yoziladi). Kassada ochiq cheklar tur bo'yicha filtrlanadi. Qoralama: yuborilmagan taom bilan stoldan chiqilsa yoki
"💾 Qoralama" bosilsa saqlanadi, shu stol/chek qayta ochilsa o'zi tiklanadi, ro'yxatdan "▶ Davom ettirish" (faqat shu
qurilmada, 3 kun). Promo-kod va kupon: Boshqaruv → "🎟️ Promo-kodlar" (foiz yoki so'm, eng ko'p summa, eng kam buyurtma,
muddat, hafta kunlari, soat oralig'i, buyurtma turi, ishlatish soni; kuponlar - bir martalik, bir nechtasi birdan,
nusxalash va chop etish). Kassir to'lov oynasida "🎟️ Promo-kod / kupon" ga kiritadi. Summa faqat `calcOrderTotals`
da (promo-kod, qo'lda foiz chegirma ham), cheklar ham (`receiptTotals`). Tekshiruvlar: `npm run test:promo` va
boshqalar (jami 14 to'plam, 132 tekshiruv), SQL sinovi `scripts/sql-test` (87 tekshiruv). Brauzerda 390/820/1280 px,
yorug' va tungi rejimda sinaldi. **Foydalanuvchi qilishi kerak:** yangi versiya qurilmalarga yetgach, Supabase'da
`supabase/security.sql` ni yana bir marta ishga tushirish (promo-kodni faqat sozlama huquqli admin yaratadi, ofitsiant
kupon kodlarini ko'rmaydi). Topilgan, lekin bu vazifada tuzatilmagan: kassada chek tanlanganda kompyuterda (1280 px,
chap menyu bilan) sahifa ~90 px yonga suriladi - avvalgi versiyada ham bor (chap menyu + 3 ustun sig'maydi).
Navbatdagi ish: foydalanuvchi tanlaydi (kassa 1280 px tuzatish; 2-qadamning qolgani; 5-bosqich `inventoryCalc` tekshiruvlari).

**Yorug' rejim va chap menyu (6-bosqich, 1-qadam, 2026-11-30):** bajarildi (kod `master` da). Faqat ko'rinish,
mantiq o'zgarmadi. Admin va kassir uchun chap menyu (`src/components/AppSidebar.jsx`): kompyuterda (1280 px+) to'liq,
planshetda ixcham ustun (belgi + qisqa nom), telefonda sarlavhadagi ☰ tugmasi bilan ochiladi. Ochiq ekranning
bo'limlari menyuda shu ekran ostida: Boshqaruv (Taomlar, Kategoriyalar, Xodimlar, Tarix, PIN, Sozlamalar, Ega va PIN
holati), Kassa (Ochiq cheklar, Qarzlar, Mijozlar va bonus, Xarajat qo'shish, Smena chiqimlari). Yorug' rejim:
iliq oq-krem fon, oq kartalar, yumshoq soya (`src/index.css`, tungi rejim o'zgarmadi). Ofitsiant, oshxona, ombor,
kuryer ekranlari avvalgidek (chap menyusiz). Telefon (360/390 px), planshet (768/820/1024/1180 px) va kompyuterda
(1280/1440 px) yorug' va tungi rejimda tekshirildi. **Foydalanuvchi qilishi kerak:** hech narsa (yangi versiya
qurilmalarga o'zi keladi). Navbatdagi ish: foydalanuvchi tanlaydi (1-qadamning qolgani: buyurtma turi bitta joyda,
qoralamalar, promo-kod; yoki 2-qadamning qolgani).

**Server xavfsizligi (6-bosqich, 2-qadam, foydalanuvchi tanlovi "B", 2026-11-28):** bajarildi (kod `master` da).
Yangi fayl `supabase/security.sql`: ishonchli qurilmalar (yangi qurilma Ega/admin PIN'i yoki "📱 Qurilmalar"
ro'yxati bilan tasdiqlanadi, bloklash mumkin), PIN va Authenticator siri faqat serverda (`pos_staff_secrets`),
PIN serverda tekshiriladi (5 xato - blok), rol bo'yicha o'qish (RLS) va yozish (`pos_push_records/kv`) qoidalari,
rasm yuklash faqat "Taomlar" huquqli adminga, yangi PIN - 6 xonali. Batafsil: pastda "6-bosqich", 2-qadam va
"Qarorlar". **Foydalanuvchi qilishi kerak:** yangi versiya barcha qurilmalarga yetgach (versiya bir xil),
Supabase'da `supabase/security.sql` ni ishga tushirish; har qurilmada xodimlar bir marta chiqib qayta kirishi;
"📱 Qurilmalar" ga nom berish (SUPABASE.md, 6-bo'lim). Navbatdagi ish: foydalanuvchi tanlaydi (A: yorug' rejim,
chap menyu, buyurtma turi, promo-kod; C: pul/chegirma/bonus/ombor hisobi tekshiruvlari; 2-qadamning qolgani:
xodimga smena boshida Telegram kodi, admin passkey, shubhali amallar hisoboti, chegirma chegarasi rol bo'yicha).

**Ega va admin huquqlari (foydalanuvchi so'rovi, 2026-11-27, 7-bosqich rejasidan oldin):** admin tayinlagan ikkinchi
admin asosiy adminni o'chira olardi (B34). Endi Telegram guruhidagi kabi 👑 Ega: uni hech kim o'zgartira olmaydi, Ega
admin va xodimlarni tayinlaydi, har bir adminga bo'limlarni tugmalar bilan ochadi/yopadi ("🛡️ Huquqlar"). Admin PIN
himoyasi endi har amal uchun alohida tugma (Boshqaruv → "🔐 PIN himoyasi"), uni Ega yoki u ruxsat bergan admin
o'zgartiradi (B35-B40). Batafsil: pastda "Ega va admin huquqlari". Hozirgi ma'lumotda Ega - eng birinchi qo'shilgan
(o'chirilmagan) admin; boshqasi bo'lishi kerak bo'lsa, Ega uning kartasida "👑 Egalikni topshirish" ni bosadi.
Navbatdagi ish: 7-bosqichning "Keyingi qadamlar" ro'yxati (7 ta) tartib bilan. 1-qadam (mijoz telefonida rad
etilgan taom) tayyor: foydalanuvchi `supabase/qr.sql` ni Supabase'da yana bir marta ishga tushirishi kerak.
2-qadam (rad etilgan va bekor qilingan taomlar hisoboti) va 3-qadam (ikki qurilma bir chekni bir vaqtda
o'zgartirsa birlashtirish), 4-qadam (taom taymeri, sexlar, oshxona cheki), 5-qadam (kassada qaytarish) va
6-qadam (olib ketish uchun bir nechta ochiq chek) va 7-qadam (Vitest, foydalanuvchi ruxsati bilan) tayyor:
7-bosqichning "Keyingi qadamlar" ro'yxati to'liq bajarildi. Navbatdagi ish: foydalanuvchi tanlaydi (6-bosqich
qolgan qadamlari yoki pilot natijalari).

**Oshxona va buyurtma oqimi (7-bosqich, foydalanuvchi so'rovi, 2026-11-27):** oshpaz bir nechta taomni
belgilab "Tayyor" bossa butun chek tayyor bo'lib ketardi (B19) - tuzatildi; oshxonaga "Rad etish" oynasi
qo'shildi (B22); shunga o'xshash xatolar (B20-B33) tuzatildi. Reja va qolgan qadamlar: pastda
"7-bosqich". Foydalanuvchi `supabase/qr.sql` ni Supabase'da yana bir marta ishga tushirishi kerak
(bekor qilingan chekning stoli telefon QR uchun ham bo'shaydi). Navbatdagi ish: 7-bosqichning qolgan
qadamlari yoki 6-bosqich (foydalanuvchi tanlaydi).

**Kafe POS 2.0 (foydalanuvchi qarori, 2026-11-27):** foydalanuvchi "boshla" dedi. Reja va bosqichlar
pastda: "6-bosqich. Kafe POS 2.0". Admin uchun ikki bosqichli kirish (PIN + Authenticator) tayyor.
Navbatdagi ish: 1-qadamning qolgan qismi (yorug' rejim, chap menyu, buyurtma turi, promo-kod), keyin
2-qadamning qolgani (server hisoblari, PIN serverda, RLS, xodimga Telegram kodi, passkey).
Taom rasmlari tayyor; foydalanuvchi Supabase'da `supabase/storage.sql` va `supabase/qr.sql` ni
ishga tushirishi kerak (aks holda admin rasm qo'shganda "Rasm ombori yo'q" xabari chiqadi,
mijoz QR-menyusida rasm ko'rinmaydi).

**Pilot:** foydalanuvchi `supabase/qr.sql` ni ishga tushiradi, saytni Vercel'ga joylaydi, kafeda sinaydi.
**QR himoyasi (B15–B18) dan keyin:** `supabase/qr.sql` ni Supabase'da yana bir marta to'liq ishga tushirish,
QR stikerlarni qayta chop etish (yangi stikerda stol kaliti bor), xohlasa Admin → Tizim Sozlamalari →
"🛡️ QR-buyurtma himoyasi" da "Faqat kafe ichidan" ni yoqish. Shu bo'limda yashil "✅ Server tayyor"
chiqishi kerak (qizil "⛔ supabase/qr.sql yangilanmagan!" = SQL ishga tushirilmagan; telefon sahifasi
baribir eski usulda ishlaydi: `qrApi.js` -> `callCompat`).
Stollar uchun QR stikerlar tayyor: Admin → Tizim Sozlamalari → Stollar → "🖨️ QR stikerlar".
Pilotda: sayt manzilini (Vercel) yozib stikerlarni chop etish, bittasini telefon bilan skaner qilib tekshirish.
Yangi kod qurilmalarga faqat `master` ga push qilingach (Vercel joylagach) yetib boradi, keyin o'zi yangilanadi.
**Mahalliy server (1-versiya tayyor, 2026-11-26 dan VAQTINCHA TO'XTATILGAN - foydalanuvchi qarori):**
kod `master` da, lekin kafeda o'rnatilmagan; foydalanuvchi o'zi "davom ettiramiz" demaguncha bu ishni taklif
qilma va eslatma. Davom ettirilganda: kafeda sinash - kassa kompyuterida `MAHALLIY-SERVER.md` bo'yicha
`npm run hub`, planshetlarni `http://<IP>:8080` orqali ulash, Wi-Fi'ni internetdan uzib buyurtma → oshxona → kassa.
Keyin pilot natijasiga qarab: Click/Payme, fiskal chek, Vitest, TypeScript'ga o'tishni davom ettirish
(navbatdagi: `src/sync/engine.js`, `src/utils/dates.js`, keyin komponentlar `.tsx`; `inventoryCalc` - tayyor).
Mahalliy server uchun keyingi qadamlar: server o'chsa ham sahifa ochilishi (https yoki o'rnatiladigan ilova),
serverni avtomatik yangilash. `security.sql` dan keyin server bulutga to'g'ridan-to'g'ri yoza olmaydi va xodim
yozuvlari PIN xeshisiz keladi: davom ettirilganda `server/upstream-adapters.mjs` ni `pos_push_records/kv` ga o'tkazish,
server sessiyasini "📱 Qurilmalar" da tasdiqlash va `pos_devices.full_access = true` qilish (hamma ma'lumot), hub
qurilmalari uchun PIN tekshiruvini serverga (hub orqali) ulash kerak.
Kichik ishlar (istalgan vaqtda): `barcha-kodlar.txt` (eskirgan kod nusxasi) va `preview.html` kerakmi, ko'rib chiqish.

## Vazifa → kerakli fayllar

Qator raqamlari 2026-10-26 holatiga ko'ra, kod o'zgargach siljiydi.

| Vazifa | Fayl va funksiyalar |
|--------|---------------------|
| 0 Tozalash | `.gitignore`, `package.json`, `index.html`, `src/index.css`, `.vscode/*`, `autosync.cjs` |
| 1 Ombor (B1) | `App.jsx`: `deductInventoryForItems` (214), `handleOrderSubmit` (265). `CashierMode.jsx`: `deductOrderIngredientsFromStock` (647, chaqiruv 874), `handleDeleteOrder` (1009) |
| 2 Jami summa (B10) | `App.jsx`: `handleOrderSubmit`, `handleSplitOrder` (403). `CashierMode.jsx`: jami hisob (~325–400) |
| 3 Sana va qarz (B4, B7, B8) | `AdminDashboard.jsx` (~52), `WaiterMode.jsx` (~688), `CashierMode.jsx`: `handlePaymentSubmit` (766), `handlePayOffDebt` (983) |
| 4 Xavfsizlik (B5, B6) | `LockScreen.jsx`, `ManagerOverrideModal.jsx`, `AdminSettingsTab.jsx`: `handleExportBackup` (254), `handleImportBackup` (284), `handleClearOrdersOnly` (318) |
| 5 Dozakaz va bo'lish (B3, B9) | `App.jsx`: `handleOrderSubmit`, `handleUpdateStatus` (366), `handleSplitOrder`. `KitchenMode.jsx`, `WaiterTableGrid.jsx` |
| Buyurtma turi, qoralamalar, promo-kod (6-bosqich, 1-qadam) | Mantiq: `src/utils/orderType.ts`, `src/utils/drafts.ts`, `src/utils/promo.ts`, `src/utils/orderTotals.ts` (`calcOrderTotals`: promo, discountPercent; `receiptTotals`). Tekshiruv: `npm run test:promo`, `test:type`, `test:drafts`. Ekran: `OrderTypeBoard.jsx` (`OrderTypeTabs`), `WaiterDraftsPanel.jsx`, `WaiterMode.jsx` (`handleSelectTable`, `persistDraft`, `closeSelectedTable`, `handleOpenDraft`), `WaiterCart.jsx`, `WaiterTableGrid.jsx` (`includeTakeaway`), `AdminPromoTab.jsx`, `AdminPanel.jsx`, `CashierMode.jsx` (`totals`, `handleApplyPromo`, `handlePaymentSubmit`), `CashierPaymentControls.jsx`, `CashierOrderList.jsx` (tur filtri), `CashierReceipt.jsx`, `PrintReceiptModal.jsx`, `Modals.jsx`, `AdminSettingsTab.jsx` (`handleClearOrdersOnly`). SQL: `security.sql` (`pos_promos`) |
| Mijoz ilovasi (6-bosqich, 3-qadam, 2-qism) | Sahifa: `src/app/CustomerApp.jsx` (ildiz, hash sahifalar), `HomeScreen`, `MenuScreen`, `DishScreen`, `CartScreen`, `OrdersScreen`, `ProfileScreen`, `BookingScreen`, `LocationScreen`, `AppUi.jsx`. Mantiq: `src/app/appLogic.ts`, `appSettings.ts`, `src/utils/cafeTime.ts`, `bookings.ts`, `customerTier.ts` (tekshiruv: `npm run test:app`). API: `src/app/appApi.js` (`qrApi.createPublicRpc`). Xodim: `App.jsx` (`handleQrRequest` -> `appOrder`/`qrCustomer`, `handleBookingAction`, `placeBookingOnMap`), `QrRequestsPanel.jsx`, `BookingsPanel.jsx`, `CashierMode.jsx` (`prefillVerifiedCustomer`), `CustomerAppSection.jsx` (admin). Server: `supabase/app.sql` (+ `phone.sql` ref, `qr.sql` cheklov). Sinov: `scripts/sql-test/app-test.sql`, `scripts/fake-sync-server.mjs` (app_*) |
| Kiosk (6-bosqich, 4-qadam) | Sahifa: `src/kiosk/KioskApp.jsx` (ildiz: ulash kodi, kutish, joy, taymer, holat), `KioskMenu.jsx` (uch uslub, taom oynasi, savat), `KioskCheckout.jsx` (to'lov, chek), `KioskUi.jsx`, `KioskReceiptPage.jsx` (raqamli chek), `src/main.jsx` (`?kiosk=1`, `?receipt=`). Mantiq: `src/kiosk/kioskLogic.ts` (sozlamalar, `pickLayout`, `idleState`, havolalar), `kioskText.ts` (uch til, `kt`, `kioskMoney`), savat - `src/app/appLogic.ts` (tekshiruv: `npm run test:kiosk`). API: `src/kiosk/kioskApi.js`. Xodim: `src/utils/kitchenFlow.ts` (`isKitchenHeld`, `isKitchenVisible`, `keepInKitchenOnPayment`), `src/utils/kioskOrder.ts`, `CashierMode.jsx` (`handlePaymentSubmit`), `CashierOrderList.jsx`, `KitchenMode.jsx`, `OrderTypeBoard.jsx`. Admin: `KioskSection.jsx`, `src/sync/staffAuth.ts` (`listKiosks`, `pairKiosk`, `updateKiosk`), `src/sync/config.ts` (`pos_kiosk_settings`). Server: `supabase/security.sql` (9-bo'lim: `kiosk_hello`, `pos_kiosk_*`), `supabase/kiosk.sql`. Sinov: `scripts/sql-test/kiosk-test.sql`, `scripts/fake-sync-server.mjs` (kiosk_*) |
| Mijoz telefoni - Telegram bot (6-bosqich, 3-qadam) | Mantiq: `src/qr/phoneVerify.ts` (tekshiruv: `npm run test:phone`), `src/qr/usePhoneVerification.js`. Ekran: `src/qr/PhoneVerifyModal.jsx`, `src/qr/PublicQrApp.jsx` (`baseCtx` -> `phoneCtx`), `CustomerQRView.jsx` (`customerPhone`, `onOpenPhone`), `QrRequestsPanel.jsx` (`req.customer`), `CustomerBotSection.jsx` (admin). API: `src/qr/qrApi.js` (`phone*`). Server: `supabase/phone.sql`, `supabase/qr.sql` (`qr_submit_order`), bot `supabase/functions/telegram-bot/index.ts` (`tsc -p supabase/functions`). Sinov: `scripts/sql-test/phone-test.sql`, `scripts/fake-sync-server.mjs` (`/__tg`) |
| Chap menyu va yorug' rejim (6-bosqich, 1-qadam) | `src/components/AppSidebar.jsx` (`SidebarLayout`, `SidebarSection`, `SidebarSubItem`, `SidebarMenuButton`, `useSidebar`), `App.jsx` (`sidebarItems`, sarlavha), `AdminPanel.jsx`, `CashierMode.jsx` (menyudagi bo'limlar), `src/index.css` (yorug' rejim ranglari) |
| Ega va huquqlar (B34-B40) | Mantiq: `src/utils/adminRights.ts`, `src/utils/pinRules.ts` (tekshiruv: `npm run test:access`). `App.jsx` (`requireAdminOverride`, `requireOwnerConfirm`, `handleChangePinRules`, menyu va ekranlar), `AdminUsersTab.jsx`, `AdminRightsModal.jsx`, `PinRulesPanel.jsx`, `ManagerOverrideModal.jsx`. PIN qoidasi kalitlari: `WaiterMode`, `CashierMode`, `KitchenMode`, `WarehouseStockTab`, `WarehouseHistoryTab`, `AdminSettingsTab` |
| Xodim kirishi: Telegram kodi, passkey, shubhali amallar, chegirma chegarasi (6-bosqich, 2-qadam qolgani) | SQL: `supabase/security.sql` 10-bo'lim (`pos_auth_next`, `pos_auth_ticket`, `pos_auth_step`, `pos_auth_finish`, `pos_tg_send_code`, `pos_staff_tg_*`, `tg_staff_link`, `tg_outbox_*`, `pos_passkey_*`, `pos_p256_verify`, `pos_rsa_verify`, `pos_sec_event`, `pos_security_report`, `pos_check_order_discount`). Bot: `supabase/functions/telegram-bot/index.ts` (`st_` token, `?flush=1`). Mantiq: `src/sync/staffAuth.ts` (bosqichlar), `src/utils/webauthn.ts`, `staffSecurity.ts`, `discountLimits.ts`, `suspiciousReport.ts`, `src/sync/tgOutbox.ts`, `verifierCache.ts` (passkeys, tgUntil). Ekran: `LoginStepModal.jsx`, `LockScreen.jsx`, `AutoLockControl.jsx`, `DeviceApprovalScreen.jsx`, `App.jsx` (`requireAdminOverride` approverFilter, `serverStep`), `StaffSecurityControls.jsx`, `StaffSecuritySection.jsx`, `AdminUsersTab.jsx`, `CashierMode.jsx` (chegara), `StatsSuspiciousReport.jsx`, `ShiftPanel.jsx`. Sinov: `npm run test:staff`, `scripts/sql-test/staff-auth-test.sql`, `scripts/fake-sync-server.mjs` (`VITE_FAKE_SECURE=1`) |
| Server xavfsizligi (6-bosqich, 2-qadam) | SQL: `supabase/security.sql` (sinov: `npm run test:sql`, `scripts/sql-test/`). Ilova: `src/sync/engine.js` (8-band: `deviceHello`, `applyDeviceState`, `purgeHidden`, `loadIncomplete`, `holdOps`/`retryHeld`), `src/sync/staffAuth.ts` (`verifyStaffPin`, `ensureServerLogin`, `serverLogout`, qurilmalar), `src/utils/verifierCache.ts`, `supabaseTransport.js` (`pushRecordsSecure`, `fetchSome`). Ekran: `DeviceApprovalScreen.jsx`, `AdminDevicesSection.jsx`, `ServerSessionHint.jsx`, `LockScreen.jsx`, `TwoFactorCodeModal.jsx` (`checkCode`), `ManagerOverrideModal.jsx`, `AutoLockControl.jsx`, `WaiterMode.jsx` (admin PIN), `AdminUsersTab.jsx`. Tekshiruv: `npm run test:security` |
| Pul va ombor hisobi (5-bosqich, B41-B47) | Summa: `src/utils/orderTotals.ts` (`calcOrderTotals`, `getItemPrice`, `receiptTotals`). Bonus: `src/utils/customerTier.ts` (`bonusToUse`, `cashbackFor`, `applyPaymentToCustomer`, `canOpenBonusCard`). Ombor: `src/utils/inventoryCalc.ts` (`findMenuItem`, `portionFactorOf`, `itemUsage`, `orderUsage`, `deductStock`, `reservedByOpenOrders`, `stockStatus`). Ekran: `CashierMode.jsx` (`totals`, `deductOrderIngredientsFromStock`, `executeCloseOrder` ichida mijoz kartasi), `CashierPaymentControls.jsx` (yangi mijoz), `WaiterMode.jsx` (`reservedStock`, `getStock`). Tekshiruv: `npm run test:money` (`tests/order-totals.test.js`, `bonus.test.js`, `inventory-calc.test.js`) |
| 7 Oshxona oqimi (B19-B33) | Mantiq: `src/utils/kitchenFlow.ts` (tekshiruv: `npm run test:kitchen`). Ekran: `KitchenMode.jsx`, `KitchenRejectModal.jsx`, `KitchenNoticesPanel.jsx`. Ofitsiant: `WaiterMode.jsx` (`applyToCurrentOrder`, `handleSubmitOrder`, `handleMarkAsDelivered`, `handleConfirmSplit`), `WaiterCart.jsx`, `WaiterTableGrid.jsx`. Kassa: `CashierMode.jsx` (`handlePaymentSubmit`, `handleDeleteOrder`) |

## Ma'lum xatolar

| ID | Xato | Fayl | Bosqich | Holat |
|----|------|------|---------|-------|
| B1 | Ombor ikki marta ayiriladi (buyurtma yuborilganda va to'lovda); bekor qilinsa qaytmaydi | `App.jsx`, `CashierMode.jsx` (~647) | 1 | [x] |
| B2 | Tailwind CDN ga bog'liq, versiyalar aralash (3 va 4), `index.css` da import yo'q | `index.html`, `package.json`, `index.css` | 0 | [x] |
| B3 | Dozakaz butun buyurtmani `'Yangi'` ga qaytaradi | `App.jsx` (`handleOrderSubmit`) | 1 | [x] |
| B4 | Sana `toLocaleDateString()` bilan solishtiriladi; `date` yo'q buyurtma "bugungi" | `AdminDashboard.jsx:52`, `WaiterMode.jsx:688` | 1 | [x] |
| B5 | Zaxira faylida PIN va Telegram tokeni ochiq; import tekshiruvsiz | `AdminSettingsTab.jsx` | 1 | [x] |
| B6 | `LockScreen` da urinishlar cheklanmagan; standart `777777` zaxirasi | `LockScreen.jsx`, `ManagerOverrideModal.jsx` | 1 | [x] |
| B7 | Qarz yopilganda to'lov turi `'Naqd'` ga almashadi, sana siljiydi | `CashierMode.jsx` (`handlePayOffDebt`) | 1 | [x] |
| B8 | Qarzga yozishda telefon tekshirilmaydi (faqat ism) | `CashierMode.jsx` | 1 | [x] |
| B9 | Chekni bo'lishda chegirma yo'qoladi, qisman miqdor ko'chirilmaydi | `App.jsx` (`handleSplitOrder`) | 1 | [x] |
| B10 | Jami summa formulasi 4+ joyda nusxalangan; takroriy maydonlar | `App.jsx`, `CashierMode.jsx` | 1 | [x] |
| B11 | `useSticky`: oxirgi yozuv g'olib; to'lib qolsa xato faqat konsolga | `useSticky.js` | 2 | [x] |
| B12 | Telegram yuborish kodi 3 joyda nusxalangan, `telegramNotifier.js` ishlatilmaydi | `CashierMode`, `WaiterMode`, `StatsMode` | 2 | [x] |
| B13 | Taxminan 70 ta `alert/confirm` | ko'p fayllar | 2 | [x] |
| B14 | Chekni bo'lishda `movTotals` aniqlanmagan: bo'lingandan keyin xato chiqib, oyna yopilmasdi (qayta bosilsa ikki marta bo'linardi) | `WaiterMode.jsx` (`handleConfirmSplit`) | 4 | [x] |
| B15 | Telefondan ofitsiant chaqiruvi xodim ekraniga chiqmasdi: `pos_calls` ni hech bir ekran o'qimasdi (faqat buyurtmadagi `hasCall`); javobsiz qolgan chaqiruv serverda yangisini to'sardi | `App.jsx`, `WaiterMode.jsx`, `WaiterTableGrid.jsx`, `WaiterCallsPanel.jsx`, `qr.sql` | pilot | [x] |
| B16 | Chek to'langach taom mijoz "Buyurtmalarim" da sariq "tayyorlanmoqda" bo'lib qolardi: telefon chek holatini bilmasdi; mijoz ekranida ro'yxat bo'shasa lokal nusxa qayta chiqardi | `CustomerQRView.jsx`, `PublicQrApp.jsx`, `App.jsx` (`handleQrRequest`), `qr.sql` (`qr_request_status`) | pilot | [x] |
| B17 | Mijoz ekranida (kirish oynasi → "Mijoz uchun QR-Menyu") band stolni tanlab, boshqa mijozning chekiga buyurtma berish mumkin edi | `LockScreen.jsx`, `App.jsx` | pilot | [x] |
| B18 | QR havolani qo'lda yozib (stolda o'tirmasdan, uzoqdan) istalgan stolga buyurtma va chaqiruv yuborish mumkin edi | `qr.sql` (`qr_access`), `src/qr/tableKey.js`, `QrSecuritySection.jsx`, `PublicQrApp.jsx` | pilot | [x] |
| B19 | Oshpaz chekdagi bir nechta taomni belgilab "Tayyor" bossa, chekdagi HAMMA taom tayyor bo'lib ketardi (belgilanmaganlari ham oshxonadan yo'qolardi) | `KitchenMode.jsx` (`handleAdvanceOrderStatus`) | 7 | [x] |
| B20 | Oshxonadagi belgilar ekrandagi tartib raqami bo'yicha va faqat shu qurilmada saqlanardi: sex filtri yoki dozakazdan keyin boshqa taom belgilangan bo'lib qolardi, ikkinchi oshxona ekrani ko'rmasdi | `KitchenMode.jsx` (`checkedSubItems`) | 7 | [x] |
| B21 | Sex (kategoriya) filtrida "Tayyor" bosilsa, boshqa sexning taomlari ham tayyor bo'lib ketardi | `KitchenMode.jsx` | 7 | [x] |
| B22 | Oshxonada taomni yoki chekni rad etish (otkaz) imkoni yo'q edi: mahsulot tugasa ofitsiantga og'zaki aytilib, chekdan admin PIN bilan olinardi | yangi: `KitchenRejectModal.jsx`, `KitchenNoticesPanel.jsx`, `kitchenFlow.ts` | 7 | [x] |
| B23 | Ofitsiant savatchasi chekni eski nusxadan butunlay qayta yozardi: oshxona "tayyor" belgilari nolga tushib eski taomlar oshxonaga qayta chiqardi, boshqa qurilmada qo'shilgan taom (QR-buyurtma) o'chardi, rad etilgan taom chekka qaytardi; chek boshqa qurilmada yopilsa, eski taomlar yangi chek bo'lib ochilardi | `WaiterMode.jsx` (`handleSubmitOrder`, `syncOrderInDatabase`) | 7 | [x] |
| B24 | Chekning bir qismi tayyor bo'lganini ofitsiant bilmasdi (signal faqat butun chek tayyor bo'lganda), "Yetkazildi" esa butun chekni yopardi | `WaiterMode.jsx`, `WaiterCart.jsx`, `WaiterTableGrid.jsx` | 7 | [x] |
| B25 | Kassada to'langan, lekin oshxona hali tayyorlayotgan chek ("Olib ketish"da oldindan to'lov) oshxona ekranidan darhol yo'qolardi: taom tayyorlanmay qolardi | `CashierMode.jsx`, `KitchenMode.jsx` | 7 | [x] |
| B26 | Chek yoki oshxonadagi taom bekor qilinsa (ofitsiant PIN bilan, kassa "o'chirish"), oshxonaga xabar bormasdi va chek jim o'chirilardi: oshpaz bekorga tayyorlardi | `WaiterMode.jsx`, `CashierMode.jsx`, `KitchenMode.jsx` | 7 | [x] |
| B27 | Oshxonadagi chekka dozakaz tushsa ovoz chiqmasdi va qaysi taom yangi qo'shilgani ko'rinmasdi | `KitchenMode.jsx` | 7 | [x] |
| B28 | Oshxonaning "Bugun: N ta chek" SLA hisobi hech qachon nolga tushmasdi (butun vaqt yig'indisi) | `KitchenMode.jsx` | 7 | [x] |
| B29 | Ofitsiant menyusidan qo'shilgan taom chek qatoriga taom rasmlari va tavsifini ko'chirardi (har qator 5-50 KB): qurilma xotirasi va bulut sinxroni tez to'lardi | `WaiterMode.jsx` (`handleAddToCart`) | 7 | [x] |
| B30 | Bir stolda ikki ochiq chek paydo bo'lishi mumkin edi (shu orada boshqa qurilma chek ochganda yangi chek yuborish yoki stolni ko'chirish), biri ekranlarda ko'rinmay qolardi; chekni bo'lish ro'yxat tartibi bo'yicha va eski nusxadan edi | `WaiterMode.jsx` (`handleSubmitOrder`, `handleConfirmTransfer`, `handleConfirmSplit`), `WaiterActionModals.jsx` | 7 | [x] |
| B31 | Admin bosh sahifasidagi "Hozir zalda faol" smena yopilgach arxivdagi cheklarni ham sanardi (stollar soni va summa noto'g'ri) | `AdminDashboard.jsx` | 7 | [x] |
| B32 | Ofitsiant menyusida bitta porsiyali taomning savatchadagi soni ikki barobar ("✓ 2 ta") ko'rinardi | `WaiterMenu.jsx` | 7 | [x] |
| B33 | Ofitsiant savatchasida xizmat haqi joriy sozlamadan hisoblanardi (chekda saqlangan foiz emas): sozlama o'zgarsa ofitsiant va kassa jami summasi farq qilardi | `WaiterMode.jsx` -> `WaiterCart.jsx` | 7 | [x] |
| B34 | Admin tayinlagan ikkinchi admin asosiy adminni o'chira (PIN'ini, ikki bosqichli kirishini o'zgartira) olardi: "Ega" tushunchasi yo'q, har qanday admin har qanday adminni boshqarardi | `AdminUsersTab.jsx`, yangi `adminRights.ts` | Ega | [x] |
| B35 | Admin PIN himoyasi bitta umumiy tugma edi (yoqilsa hamma joyda, o'chirilsa hech qayerda) va uni istalgan admin chap menyudan bir bosishda o'chirardi | `AdminPanel.jsx`, `App.jsx`, yangi `pinRules.ts`, `PinRulesPanel.jsx` | Ega | [x] |
| B36 | Har qanday admin barcha bo'limlarni ko'rardi: adminga bo'lim yopib bo'lmasdi; kassa/ombor admin uchun PIN'ni o'zi chetlab o'tardi (`role !== 'admin'`) | `App.jsx`, `AdminPanel.jsx`, `CashierMode.jsx`, `WarehouseHistoryTab.jsx` | Ega | [x] |
| B37 | Xodim boshqa qurilmada o'chirilsa yoki roli o'zgarsa ham, tizimdan chiqmaguncha eski huquq bilan ishlayverardi | `App.jsx` | Ega | [x] |
| B38 | Xodimga PIN berishda "bu PIN-kod X da bor" deyilardi va urinish cheklanmagan: admin PIN'larni terib, Ega PIN'ini bilib olishi mumkin edi | `AdminUsersTab.jsx` | Ega | [x] |
| B39 | Audit jurnalini tozalash, zaxiradan tiklash (eski PIN'li fayl bilan adminlarni qaytarish), zavod holati, Telegram sozlamasi (Ega xabarlarini boshqa chatga burish) - istalgan adminda edi | `AdminAuditLogsTab.jsx`, `AdminSettingsTab.jsx` | Ega | [x] |
| B40 | Ombordan mahsulot o'chirish, chiqim (spisanie), chekni qarzga yozish, oshxonada rad etishni PIN bilan himoyalab bo'lmasdi | `WarehouseStockTab.jsx`, `CashierMode.jsx`, `KitchenMode.jsx` | Ega | [x] |
| B41 | Admin taom narxini o'zgartirsa, ochiq chekdagi taom masallig'i noto'g'ri ayirilardi: porsiya = sotilgan narx / joriy narx (40 000 -> 45 000 bo'lsa 1 porsiya 0.89 bo'lib ayirilardi). Endi variant nomi bo'yicha (`variantName`) | `inventoryCalc.ts` (`portionFactorOf`) | 5 | [x] |
| B42 | Chek qatori menyudagi taomga bitta shartda (id YOKI nom) bog'lanardi: id si boshqa, nomi bir xil taom ro'yxatda oldin tursa uning retsepti olinardi; id si ham, nomi ham yo'q yozuvlar bir-biriga "mos" chiqardi | `inventoryCalc.ts` (`findMenuItem`) | 5 | [x] |
| B43 | Retsept qatorida `rawQty` bo'sh (null, '') bo'lsa miqdor 0 bo'lib, masalliq umuman ayirilmasdi (saqlangan `qty` bor bo'lsa ham) | `inventoryCalc.ts` (`itemUsage`) | 5 | [x] |
| B44 | Kassada ombordan ayirishda tarix va "kam qoldi" ogohlantirishi eski nusxadan, qoldiq esa eng so'nggi qiymatdan hisoblanardi (farq qilishi mumkin edi); manfiy qoldiqda tarixga "--2" yozilardi | `CashierMode.jsx` (`deductOrderIngredientsFromStock`) -> `inventoryCalc.ts` (`orderUsage`, `deductStock`) | 5 | [x] |
| B45 | Mijozning bonus balansi to'lov oynasidagi eski nusxadan yozilardi: shu orada boshqa kassada ishlatilgan yoki yozilgan bonus yo'qolardi (ishlatilgan bonus "qaytib kelardi") | `CashierMode.jsx` (`executeCloseOrder`) -> `customerTier.ts` (`applyPaymentToCustomer`) | 5 | [x] |
| B46 | Telefon maydoniga istalgan 4 belgi ("1234" yoki qidiruv uchun yozilgan ism) yozilsa ham yangi bonus kartasi ochilib, keshbek o'sha "raqamga" yozilardi. Endi kamida 9 ta raqam, kam bo'lsa maslahat chiqadi | `CashierMode.jsx`, `CashierPaymentControls.jsx` -> `customerTier.ts` (`canOpenBonusCard`) | 5 | [x] |
| B47 | Manfiy narxli qator jami chegirmani manfiy qilardi, cheksiz (Infinity) narx yoki xizmat foizi jami summani NaN qilardi; kasr bonus balansdan oshib ketishi mumkin edi (1234.56 -> 1235) | `orderTotals.ts` (`getItemPrice`, xizmat haqi), `customerTier.ts` (`bonusToUse`) | 5 | [x] |

## Bosqichlar

### 0-bosqich. Tozalash (~1 kun)
- [x] `.gitignore` (node_modules, dist, .env) va `git rm -r --cached node_modules`
- [x] `autosync.cjs`, `tasks.json` dagi task va `gitdoc` sozlamalarini o'chirish
- [x] Tailwind 4 ga to'liq o'tish, CDN ni olib tashlash (B2)
- [x] `index.html` da `lang="uz"`
- [x] README
- [x] `ai-context.txt` va `PROGRESS.md` ni repoga qo'shish

### 1-bosqich. Mantiq xatolari (2–3 kun)
- [x] B1 ombor bitta joyda (to'lovda); bekor qilingan to'lanmagan chekda ayirish yo'q
- [x] B10 `calcOrderTotals()` (yangi `src/utils/orderTotals.ts`)
- [x] B4 + B7 + B8 sana (`src/utils/dates.js`), qarz
- [x] B3 + B9 taom darajasida `kitchenDoneQty`, chekni bo'lish
- [x] B5 + B6 zaxira va PIN xavfsizligi (`src/utils/pinGuard.ts`)

### 2-bosqich. Ma'lumot qatlami va interfeys (2–3 kun)
- [x] Statuslar uchun `src/constants/orderStatus.js` (kalitlar kod uchun; saqlanadigan qiymatlar eski ma'lumot bilan mos bo'lishi uchun o'zgartirilmadi)
- [x] Migratsiya `src/utils/migrate.js` (sxema v2): eski maydonlardan yangilarini to'ldiradi, eskilarini o'chirmaydi
- [x] `ErrorBoundary`; sxema tekshiruvi `migrate.js` da (buzilgan kalit zaxiraga olinadi). `zod` qo'shilmadi: yangi kutubxona uchun ruxsat so'ralmagan
- [x] B11 (`useSticky`), B12 (`telegramNotifier.js`), B13 (`src/utils/notify.js`: toast va tasdiqlash oynasi)

### 3-bosqich. Backend (1–2 hafta)
- [x] Variant tanlash: Supabase (pilot uchun)
- [x] Sinxronlash qatlami `src/sync/` (useSticky o'zgarmadi: localStorage + yozuv darajasida bulut sinxroni, oflayn navbat, realtime)
- [x] QR-menyu: mijoz telefonidan buyurtma (`supabase/qr.sql`, `src/qr/`), ofitsiant tasdig'i bilan, narx serverda
- [x] PIN xeshi (`src/utils/pinHash.ts`): ochiq PIN saqlanmaydi, eski ma'lumot o'zi ko'chiriladi.
  Tekshiruv qurilmada qoldi (oflayn kirish uchun), qarang: "Qarorlar" → "PIN saqlash"
- [x] Sekin internet: so'rov vaqt cheklovi, navbat qismlarda, qayta ochilganda faqat o'zgarishlar,
  service worker sahifani 3,5 s da keshdan beradi (`src/sync/timeouts.ts`, `engine.js`, `sw-template.js`)

### 4-bosqich. Kafe uchun funksiyalar
- [x] Smena ochish/yopish, haqiqiy Z-hisobot (`ShiftPanel.jsx`, `src/shift/shiftReport.js`, `pos_shifts`)
- [x] Oflayn rejim (PWA): manifest, service worker (`src/pwa/`, `vite.config.js` plagini), `vercel.json`
- [x] Avtomatik yangilanish: `/version.json` va build versiyasi (`vite.config.js`), `src/pwa/update.js`,
  `UpdateBanner.jsx`; kirish oynasida versiya yozuvi
- [x] Kafe mahalliy serveri (`server/`, `src/sync/hubTransport.ts`, `MAHALLIY-SERVER.md`): internetsiz
  kafe ichida almashish, server bulut bilan sinxronlanadi, qurilmalar server paroli bilan ulanadi
- [ ] Click/Payme integratsiyasi
- [ ] Onlayn-kassa va fiskal chek talablarini tekshirish (O'zbekiston)
- [x] Texnologik karta bo'yicha ayirish, qoldiq ogohlantirishi, kamomad yozuvi (`src/utils/inventoryCalc.ts`)
- [x] Kuryer bo'limi: yetkazib berish buyurtmasi (ofitsiant ekranida "🛵 Yangi yetkazish"), kuryer roli va ekrani
  (`CourierMode.jsx`, `DeliveryOrderModal.jsx`, `src/utils/delivery.js`), kassada kuryer ma'lumoti, kunlik hisobot
- [x] Xodim qo'shishda lavozim nomi qo'lda yoziladi (`user.title`), rollar bitta joyda (`src/constants/roles.js`)
- [x] Stollar uchun QR stikerlar: A4 varaq (3 o'lcham, stollarni tanlash, nusxa soni), QR kod qurilmada chiziladi
  (`QrStickerSheet.jsx`, `src/qr/qrEncode.js`, `src/qr/tableQrUrl.js`); ofitsiantning bitta stol QR oynasi ham shunga o'tdi

### Ega va admin huquqlari (tuzatish, foydalanuvchi so'rovi, 2026-11-27)
Manba: foydalanuvchi xabari (admin tayinlagan ikkinchi admin asosiy adminni o'chirib tashladi) va Telegram guruhining
"Admin huquqlari" hamda "Ruxsatlar" oynalari (rasmlar). Tamoyil: Ega - Telegramdagi guruh egasi kabi; admin faqat Ega
(yoki uni tayinlagan admin) ochib bergan bo'limlarni ko'radi; xavfli amal uchun PIN har biri alohida yoqiladi.
- [x] 👑 Ega (`pos_owner`, yo'q bo'lsa eng birinchi qo'shilgan admin): tahrirlab, o'chirib, 2-bosqichini o'chirib bo'lmaydi;
  o'z ismi va PIN'ini o'zi o'zgartiradi. Egalikni topshirish (Ega PIN'i bilan), oldingi Ega barcha huquqli admin bo'ladi (B34)
- [x] Admin huquqlari (Telegram uslubidagi ro'yxat): 6 ta ekran, 5 ta Boshqaruv bo'limi, maxsus: "Xavfli amalni tasdiqlash",
  "PIN himoyasini boshqarish", "Yangi admin tayinlash". Admin faqat o'zida bor huquqni bera oladi (qolgani 🔒) va faqat
  o'zi tayinlagan adminni o'zgartiradi. Yopilgan bo'lim menyudan yo'qoladi, ochiq turgan ekran darhol yopiladi (B36)
- [x] PIN himoyasi har amal uchun alohida (B35): Ofitsiant (taomni kamaytirish, chekni bekor qilish), Kassa (katta chegirma,
  qarzga yozish, chekni bekor qilish, xarajatni o'chirish), Oshxona (rad etish), Ombor (chiqim, mahsulotni o'chirish,
  tarixni tozalash), Boshqaruv (cheklar tarixini tozalash). Soha "n/m ˅" bilan ochiladi, soha tugmasi hammasini o'zgartiradi.
  Faqat Ega yoki "PIN himoyasini boshqarish" huquqli admin o'zgartiradi; har o'zgarish audit va Telegramga boradi
- [x] Faqat Ega (Ega PIN'i bilan): zaxiradan tiklash, zavod holati, audit jurnalini tozalash, Telegram sozlamasi (B39)
- [x] O'chirilgan xodim boshqa qurilmada ham darhol chiqariladi, huquq o'zgarsa darhol kuchga kiradi (B37);
  band PIN javobi kimniki ekanini aytmaydi va urinishlar cheklangan (B38)
- [x] Serverda tekshirish (RLS): `supabase/security.sql` - xodim yozuvini kim o'zgartirishi (Ega, tayinlagan admin,
  huquqlar), sozlamalar, menyu narxi, audit jurnali serverda tekshiriladi (6-bosqich, 2-qadam)

### 7-bosqich. Oshxona va buyurtma oqimi (foydalanuvchi so'rovi, 2026-11-27)
Manba: foydalanuvchi xabari (oshxonada belgilanganlar emas, hamma taom tayyor bo'lib ketadi; oshxona uchun
rad etish oynasi) va namunalar (RestroBit POS, iiko, Dribbble POS). Tamoyil: holat BUTUN CHEK emas, TAOM
(chek qatori) darajasida; chek har doim eng so'nggi holatidan o'zgartiriladi; hech narsa jim o'chmaydi.
1. Oshxona to'g'ri ishlashi (bajarildi)
   - [x] Faqat belgilangan taomlar "tayyor" (B19, B21), belgilar qator kaliti bo'yicha (B20), chek statusi
     taomlardan hisoblanadi (`kitchenFlow.ts`: `markLinesReady`, `deriveStatus`); `npm run test:kitchen`
   - [x] "❌ Rad etish" oynasi: taom va porsiya soni, sabab (masalliq tugadi, taom qolmadi, uskuna, uzoq
     kutiladi, noto'g'ri buyurtma, boshqa + izoh), ixtiyoriy stop-list; audit va Telegram (B22)
   - [x] Dozakaz ovozi va "🆕 Qo'shimcha" belgisi (B27), kunlik SLA hisobi (B28)
2. Ofitsiant va kassa (bajarildi)
   - [x] Savatcha chekni eski nusxadan yozmaydi (B23): `applyWaiterCart`, `rebaseCart`, `reduceLine`
   - [x] Qisman tayyor: stol kartasida "🔔 N tayyor", savatchada "Oshxonada / Tayyor / Berildi",
     "✅ Mijozga berildi (N porsiya)" (B24)
   - [x] Ofitsiant/kassa/admin ekranida oshxona xabarlari: rad etilgan taom (chek to'langan bo'lsa qaytariladigan
     pul bilan), oldindan to'langan chek tayyor (B22, B25). Oshxonada "🚫 Bekor qilindi" xabari (B26)
   - [x] To'langan, lekin tayyorlanmagan chek oshxonada qoladi (B25); bekor qilingan chek o'chirilmaydi,
     "Bekor qilindi" statusi (B26); bir stolda ikki ochiq chek bo'lmaydi (B30)
   - [x] Rasm chekka ko'chmaydi (B29), admin bosh sahifasi (B31), menyu soni (B32), xizmat haqi (B33)
3. Keyingi qadamlar (foydalanuvchi so'rovi: tartib bilan bajariladi)
   - [x] Mijoz telefonida (QR) rad etilgan taomni alohida ko'rsatish: so'rov qabul qilinganda taomlarning chekdagi
     qator kalitlari yoziladi (`lineIds`), `qr_request_status` shu qatorlarni va oshxona rad etgan porsiyalarni
     qaytaradi (sabab faqat standart ro'yxatdan). Telefonda har taom: tayyorlanmoqda / tayyor / berildi /
     rad etildi (sabab) / bekor qilindi, rad etilgani hisobga kirmaydi (`src/qr/customerLines.ts`,
     `npm run test:qr`). Kafe ichidagi mijoz ekrani ham shunday. SQL ni qayta ishga tushirish kerak
   - [x] Statistika: "Rad etilgan va bekor qilingan taomlar" hisoboti: oshxona rad etgani va xodim olib tashlagani,
     sabab / taom / oshpaz / bekor qilgan / ofitsiant bo'yicha, tayyor bo'lib bekor qilingani (isrof), qaytariladigan
     pul; davr - Statistika filtri (filtrsiz - joriy smena). Xodim olib tashlagan porsiya endi chekda narxi bilan
     saqlanadi (`order.voids`). Telegramga: smena yopilganda (Z-hisobotdan keyin, bo'lsa) va "📤 Telegramga
     yuborish" tugmasi bilan (`StatsLossReport.jsx`, `src/utils/lossReport.ts`, `npm run test:loss`)
   - [x] Ikki qurilma bir chekni bir vaqtda o'zgartirsa ikkala o'zgarish saqlanadi: har bir chek versiyasida
     kelib chiqish belgisi (`_rev`, `_revs`), qurilma eskirgan versiyani e'tiborsiz qoldiradi, bir vaqtdagi
     o'zgarishni umumiy ota bo'yicha taom darajasida birlashtirib qayta yuboradi (`src/sync/mergeOrder.ts`,
     `engine.js`; `npm run test:merge`). Ikki brauzer + soxta server bilan sinaldi: internet uzilganda oshpaz
     "tayyor", ofitsiant dozakaz - ulangach ikkalasi ham saqlandi. SQL o'zgarmadi
   - [x] Har taom uchun alohida taymer (dozakaz o'z vaqtidan, rangli), karta taymeri shu sexdagi eng uzoq kutgan
     taomdan. Sexlar: "⚙️ Sexlar" da bir nechta kategoriyani birlashtirish ("🍹 Bar" = Ichimlik...), ro'yxat bulut
     orqali, planshet qaysi sexni ko'rsatishi - qurilmada (qayta ochilsa ham saqlanadi). Oshxona cheki (KOT):
     kartadagi "🖨 Chek" va ixtiyoriy avtomatik chop etish (faqat yangi porsiyalar, dozakaz "QO'SHIMCHA" belgisi bilan)
     (`src/utils/kitchenStations.ts`, `KitchenStationsModal.jsx`, `npm run test:stations`)
   - [x] To'langan chekdan rad etilgan taom: kassada "💸 Mijozga qaytarilishi kerak" paneli va "Qaytarish" oynasi
     (summa, usul: naqd/plastik/Click/Payme, masalliqni omborga qaytarish). Chekka `refunds` yoziladi (chek summasi
     o'zgarmaydi), kassa xarajati "Qaytarish" (naqd - smena hisobotida chiqim), masalliq "Kirim (Qaytarish)" bilan
     omborga, audit va Telegram. PIN: "Mijozga pul qaytarish" (standart yoqiq). `src/utils/refunds.ts`,
     `CashierRefundsPanel.jsx`, `npm run test:refund`
   - [x] "Olib ketish" uchun bir vaqtda bir nechta ochiq chek: har chek kunlik raqam oladi (#1, #2...), ofitsiant
     stollar xaritasida har biri alohida karta + "➕ Yangi mijoz uchun chek" kartasi, chek id si bo'yicha tanlanadi
     (dozakaz to'g'ri chekka tushadi). Oshxona va kassada "Olib ketish #3". Stol nomi o'zgarmadi: xizmat haqi,
     QR server, statistika avvalgidek (`src/utils/takeaway.ts`, `npm run test:takeaway`)
   - [x] Vitest (foydalanuvchi ruxsati, 2026-11-28): `vitest` 4.1 (devDependency, faqat dasturchi kompyuterida),
     `vitest.config.js`, tekshiruvlar `tests/*.test.js` (8 to'plam, 74 tekshiruv, ~1 s). `npm test`, `npm run test:watch`,
     har to'plam alohida: `npm run test:kitchen` ... Eski kutubxonasiz `scripts/test-*.mjs` olib tashlandi

### 6-bosqich. Kafe POS 2.0 (foydalanuvchi qarori, 2026-11-27)
Manba: foydalanuvchi bilan kelishilgan taklif (Dribbble'dagi RestroBit POS tahlili + uch eshik).
Tartib: xavfsizlik yangi eshiklardan (mijoz ilovasi, kiosk) OLDIN.
1. Yangi ko'rinish va taom rasmlari
   - [x] Taomga 5 tagacha rasm (fayl yoki planshet kamerasi), birinchisi asosiy, ◀ ▶ bilan tartib;
     ixtiyoriy qisqacha ma'lumot (200 belgi). Admin ro'yxati, ofitsiant menyusi, mijoz QR-menyusi
     (karta + galereya). `src/utils/menuImages.ts`, `DishImage.jsx`, `DishGallery.jsx`, `supabase/storage.sql`
   - [x] Yorug' rejimni Dribbble uslubida pardozlash, admin/kassa uchun chap menyu (2026-11-30): `AppSidebar.jsx`
     (kompyuter - to'liq, planshet - ixcham ustun, telefon - ☰ oyna), ekran bo'limlari menyuda (portal orqali,
     tab holati komponentda qoladi), yorug' rejim ranglari `index.css` da
   - [x] Buyurtma turi bitta joyda (2026-11-30): ofitsiant ekranida "Zalda / Olib ketish / Yetkazish / Qoralamalar"
     tanlovi (`OrderTypeBoard.jsx`), qoida `src/utils/orderType.ts` (stol nomidan; yangi chekda `orderType`), kassada
     tur filtri. Qoralamalar: `src/utils/drafts.ts`, `WaiterDraftsPanel.jsx` (faqat yuborilmagan porsiya, qurilmada).
     Promo-kod va kupon: `src/utils/promo.ts`, `AdminPromoTab.jsx`, kassada qo'llash; summa `calcOrderTotals` da.
     `npm run test:promo` (+ `test:type`, `test:drafts`), SQL: `pos_promos` yozish/ko'rish qoidalari
2. Xavfsizlik poydevori
   - [x] Ishonchli qurilmalar (2026-11-28, `supabase/security.sql`): har bir ulangan brauzer sessiyasi alohida
     qurilma (`pos_devices`, JWT `session_id`). Yangi qurilma "tasdiqlanmagan": Ega yoki "Tizim sozlamalari" huquqli
     admin shu qurilmada PIN'ini kiritadi (ulash kodi o'rniga) yoki "📱 Qurilmalar" ro'yxatida tasdiqlaydi; bloklash
     (qurilmadagi maxfiy ma'lumot va PIN keshi o'chadi), nom berish. Fayl birinchi ishga tushganda ulangan qurilmalar
     ishonchli; yangi kafe - birinchi qurilma 1 soat to'liq huquqli. Xodimning server hisobi = qurilmadagi server
     sessiyasi (PIN bilan kirganda yoziladi, 12 soat, faol bo'lsa uzayadi), alohida Supabase hisoblari ochilmadi
   - [x] PIN serverda tekshiriladi (`pos_pin_check`: 5 xato - 30 s, keyin 2 baravar, 15 daqiqagacha; tasdiqlanmagan
     qurilmalardan umumiy cheklov), Authenticator kodi va zaxira kod ham serverda. Xesh va sir xodimlar ro'yxatidan
     olindi (`pos_staff_secrets`). Internetsiz: faqat shu qurilmada avval kirgan xodim (`src/utils/verifierCache.ts`).
     Yangi PIN - 6 xonali (hamma rol), eski 4 xonali ishlaydi ("✓ Kirish"). Rol bo'yicha RLS: mijozlar, xarajatlar,
     smenalar, ombor tarixi, audit - faqat ruxsati borlarga (ofitsiant/oshpaz/kuryer ko'rmaydi)
   - [x] Admin: PIN + Authenticator (TOTP), 10 ta zaxira kod; kod kirishda, avto-qulfda va xavfli amalda
     (rahbar tasdig'i, ofitsiant ekranidagi admin tasdig'i) so'raladi. `src/utils/totp.ts`, `twoFactor.ts`,
     `TwoFactorCodeModal.jsx`, `TwoFactorSetupModal.jsx`; yoqish: Admin → Xodimlar va Parollar
   - [x] Xodim: PIN + smena boshida Telegram bot kodi (2026-12-02): rollar, soat, qat'iy rejim; xodim "✈️ Telegram ulash"
     QR kodi bilan kafe botiga ulanadi, kod `pos_tg_outbox` orqali, shu qurilmada smena davomida qayta so'ralmaydi.
     Admin uchun 3-bosqich: passkey (barmoq izi) - imzo serverda (ES256/RS256), internetsiz qurilmada, zaxira kod
   - [x] Shubhali amallar hisoboti Telegramga (2026-12-02): server jurnali `pos_security_events`, Statistika va smena
     yopilganda Telegram, xavflisi darhol Egaga. Chegirma chegarasi rol bo'yicha (faqat Ega): kassada rahbar tasdig'i,
     server tekshiradi va jurnalga yozadi (jurnalga faqat qo'shiladi: o'zgartirish/o'chirish - faqat Ega, serverda)
   - [x] Rasm yuklashni faqat adminga cheklash: ishonchli qurilmada "Taomlar" huquqli admin (`pos_storage_write_ok`)
3. Mijoz ilovasi (mijoz eshigi)
   - [x] Telefonni tasdiqlash (1-qism, 2026-11-30): kafening o'z Telegram boti (bepul), "📱 Raqamimni yuborish" tugmasi
     (request_contact; contact.user_id == from.id tekshiriladi). Ilova bir martalik token bilan
     t.me/<bot>?start=<token> ni ochadi, bot raqamni serverga (Supabase Edge Function, webhook) yozadi,
     ilova o'zi davom etadi. Bot tokeni faqat serverda (Edge Function secret), qurilmada emas.
     `supabase/phone.sql`, `supabase/functions/telegram-bot/index.ts`, `src/qr/phoneVerify.ts`, `PhoneVerifyModal.jsx`;
     QR-buyurtmada "✅ Tasdiqlangan mijoz" (yashirin raqam), admin "🔗 Botni ulash / tekshirish"
   - [x] Mijoz ilovasi (2-qism, 2026-11-30, foydalanuvchi tanlovi): `<sayt>/?app=1`, `src/app/`, `supabase/app.sql`.
     Bosh sahifa, taom sahifasi, savatcha (olib ketish vaqti), buyurtma holati (jonli), profil va bonus (kassadagi karta,
     daraja), tarix (ilova + QR + kassada shu raqam), stol bron (xodim tasdiqlaydi, stollar xaritasiga), joylashuv
     (manzil, xarita, masofa; rad etsa ilova ishlaydi, radius yoqilsa buyurtmada qayta so'raladi). Buyurtma va bron faqat
     tasdiqlangan raqam bilan; kassada bonus shu mijozga (`app_customer_phone`, faqat kassir)
   - [ ] Telegram'i yo'q mijoz (3-qism): ofitsiant o'z ekranida raqamni tasdiqlaydi (bepul). SMS (Eskiz va b.) keyin,
     kerak bo'lsa (pullik, shartnoma). Telegram Gateway (har kod ~0,01 $) - zaxira variant.
     Ixtiyoriy sozlama: QR-buyurtma faqat tasdiqlangan raqam bilan (hazil buyurtmadan himoya)
   - [ ] Ilova uchun push xabar ("buyurtmangiz tayyor" telefon yopiq bo'lsa ham), bonusni ilovada ishlatish
4. Kiosk (uchinchi eshik): kafe ichidagi sensorli ekran, doim tayyor
   - [x] Kutish ekrani, til (uz/ru/en), joy, menyu, savat, to'lov ("Kassada to'layman"), raqamli chek (QR, telefonda
     jonli holat), 60+15 s da o'zi tozalanadi (2026-12-01): `src/kiosk/`, `?kiosk=1`, `?receipt=`
   - [x] Bir nechta ekran uslubi: vertikal kiosk, gorizontal monitor (kompyuter monitori kattaligida:
     chapda toifalar, o'rtada taomlar, o'ngda savat), planshet. Ekran o'lchami/yo'nalishiga qarab o'zi
     tanlanadi, admin "Kiosklar" da majburan belgilashi mumkin. Sensorli va sichqoncha bilan ham ishlaydi
   - [x] Admin → Sozlamalar → "Kiosklar": ulash kodi, nomi, holati, ekran uslubi; kiosk faqat menyu + yangi buyurtma
     (`security.sql` 9-bo'lim - qurilma tasdig'i, `kiosk.sql` - huquqlar)
   - [x] "Kassada to'layman" buyurtmasi oshxonaga qachon tushishi - admin sozlamasi: "To'lovdan keyin"
     (standart) yoki "Darhol" (`kitchenHold`, `keepInKitchenOnPayment`)
   - [ ] Kioskda karta bilan to'lov (Click/Payme, 4-bosqich), to'lanmagan kiosk chekini N daqiqadan keyin o'zi bekor qilish
5. Kengaytirish: Google Play, push xabar, Click/Payme, sharh va baho, bonus darajalari, uch til, navbat ekrani

Foydalanuvchi javoblari (2026-11-27): 5 ta rasm yetarli; telefon tasdig'i - eng arzon va qulay
(Telegram bot tavsiya qilindi); kiosk ekrani kompyuter monitori kattaligida, bir nechta uslubda;
"Kassada to'layman" - admin sozlamasi (standart: to'lovdan keyin).
Admin 2-bosqichi - Authenticator ilovasi; taom ma'lumoti uchun 200 belgi yetarli.
Ochiq savollar: kiosk qurilmasi (Windows tavsiya), videolardan skrinshot.

### 5-bosqich. Sifat
- [x] TypeScript boshlandi: `tsconfig.json` (strict, allowJs), `npm run typecheck`, build avval tekshiradi.
  `.ts`: `sync/config`, `sync/timeouts`, `utils/ids`, `utils/pinGuard`, `utils/orderTotals`, `utils/pinHash`, `utils/sha256`,
  `utils/inventoryCalc` (2026-12-06)
- [x] Saytning xavfsizlik sarlavhalari (`vercel.json`: CSP, X-Frame-Options, nosniff, Referrer/Permissions-Policy)
- [x] `Vitest` o'rnatildi (7-bosqich, 3-qism, 7-qadam)
- [x] `Vitest`: summa, chegirma, bonus, ombor hisobi uchun tekshiruvlar (2026-12-06): `tests/order-totals.test.js`,
  `tests/bonus.test.js`, `tests/inventory-calc.test.js` (`npm run test:money`); topilgan xatolar B41-B47 tuzatildi
- [ ] Joylashtirish (Vercel/Netlify + backend)

## Qarorlar

| Masala | Qaror | Holat |
|--------|-------|-------|
| Ombor qachon ayiriladi | To'lovda (`CashierMode.deductOrderIngredientsFromStock`; hisob `inventoryCalc.ts` -> `orderUsage`, `deductStock` - eng so'nggi ombor ro'yxatidan, `updateInventory(prev => ...)` ichida). Sabab: ofitsiant buyurtmasi `App.jsx` dan o'tmaydi, kassadagi kod birlik va porsiyani hisoblaydi, bekor qilingan chekni qaytarish shart emas | qabul qilindi |
| Taom statusi | Taomda `kitchenDoneQty`; dozakazda oshxona faqat qolgan porsiyani ko'radi | qabul qilindi |
| Oshxona holati taom darajasida (7-bosqich) | Qatorda `kitchenDoneQty` (oshxona tayyor degan), `servedQty` (mijozga berilgan), `kitchenSentAt`, `kitchenReadyAt`; eski yozuvda yo'q bo'lsa statusdan taxmin qilinadi va birinchi yozishda qotiriladi. Ochiq chek statusi qatorlardan: oshxonada porsiya bor - 'Yangi'/'Tayyorlanmoqda', hammasi tayyor - 'Tayyor', hammasi berilgan - 'Yetkazildi'. Chekni faqat `src/utils/kitchenFlow.ts` funksiyalari bilan va `setOrders(prev => ...)` ichida (eng so'nggi holatdan) o'zgartirish. Oshpazning tanlovi faqat shu qurilmada (`pos_kds_selected`), holat chekka yoziladi | qabul qilindi |
| Mijoz telefonida taom holati | So'rov qabul qilinganda `pos_qr_requests.lineIds` (so'rov taomlari tartibida chekdagi `cartItemId`). `qr_request_status` faqat shu qatorlarni qaytaradi (boshqa mijoz/ofitsiant taomi ko'rinmaydi): porsiya, tayyor, berilgan va rad etilgan porsiya. Rad etish sababi serverda standart ro'yxatga keltiriladi (oshpazning erkin izohi mijozga chiqmaydi). Qatordagi porsiya kamaygan, lekin rad etilmagan bo'lsa - "bekor qilindi" (ofitsiant olib tashlagan). SQL yangilanmagan yoki eski so'rov - telefon avvalgidek umumiy holatni ko'rsatadi | qabul qilindi |
| Bir vaqtdagi o'zgarish (chek) | `pos_kds_marks` (alohida yozuv) o'rniga chekning o'zida versiya belgisi + qurilmada birlashtirish: barcha ekranlar chekni avvalgidek o'qiydi, SQL va server o'zgarmaydi. Qurilma bilgan server versiyasi (`serverCopy`) va so'nggi 400 versiya xotirada; yuborilmagan o'zgarishda asos navbatda saqlanadi (qayta ochilsa ham). Birlashtirish: porsiya hisoblagichlari farq bilan qo'shiladi (oshpaz +2 tayyor, ofitsiant +1 porsiya), qo'shilgan qator ikkalasidan, o'chirilgani o'chadi, rad etish/bekor yozuvlari id bo'yicha, "ko'rildi" yo'qolmaydi. Bir tomon chekni yopsa (to'lov) - uning qatorlari va summasi (to'lanmagan dozakaz to'langan chekka kirmaydi). Natija simmetrik; daqiqasiga 6 tadan ko'p birlashtirish bo'lmaydi (cheksiz aylanish yo'q). Asos topilmasa yoki eski (kalitsiz) qator - eski usul (oxirgi yozuv) | qabul qilindi |
| Mijozga qaytarish | To'langan chek summasi va holati o'zgarmaydi (tushum to'lov paytidagidek), qaytarish alohida: chekda `refunds`, kassa xarajati "Qaytarish" (shu bilan Z-hisobotdagi kutilgan naqd to'g'ri kamayadi, sof foyda ham). Faqat ochiq smenada. Summa qolgan qarzdan oshmaydi va chekning eng so'nggi holatidan hisoblanadi (ikki kassa bir vaqtda ikki marta qaytara olmaydi). Masalliq faqat bir marta qaytadi (rad etish yozuvida `restockedAt`). PIN qoidasi yangi bo'lsa ham standart yoqiq (pul chiqimi) | qabul qilindi |
| Oshxona sexlari va KOT | Sex = bir nechta kategoriya (`pos_kds_stations`, bulut). Planshet sexi, avtomatik chek va chop etilgan porsiyalar - faqat qurilmada (har planshet o'z sexini chiqaradi). Chop etish yashirin iframe orqali (qalqib chiquvchi oyna kerak emas); brauzer baribir chop etish oynasini so'raydi - so'ramasligi uchun Chrome `--kiosk-printing`. Avtomatik chek faqat yangi porsiyani chiqaradi: chop etilgan jami porsiya qator bo'yicha eslab qolinadi, tayyor bo'lgani qayta chiqmaydi, yoqilganda oshxonadagi eski taomlar chiqmaydi | qabul qilindi |
| Yo'qotish hisoboti | Manba - chekning o'zi: `kitchenRejections` (oshxona) va `voids` (xodim, narx bilan; `reduceLine`, `cancelWholeOrder` yozadi). Eski bekor qilingan chek (voids yo'q) - qatorlaridan. Vaqt - hodisa vaqti. Filtrsiz Statistika - ochiq smena boshidan (smena yo'q - bugun). "Kunlik" Telegram xulosasi smena yopilganda (Z-hisobotdan keyin) yuboriladi: dastur qurilmada ishlaydi, server jadvali yo'q; smena = ish kuni | qabul qilindi |
| Oshxona rad etishi (otkaz) | Faqat hali tayyor bo'lmagan porsiya. Rad etilgan porsiya qatordan ayiriladi (summa, ombor, statistika o'zgarishsiz to'g'ri), yozuv `order.kitchenRejections` da (sabab, oshpaz, vaqt, ko'rildi). PIN so'ralmaydi (oshpaz tez ishlashi kerak), lekin audit + Telegram (xavfsizlik). Chekda taom qolmasa - 'Bekor qilindi'. To'langan chekda summa o'zgarmaydi, `refundDue` (qaytariladigan pul) xabarda chiqadi | qabul qilindi |
| Bekor qilingan chek | Yangi status 'Bekor qilindi' (`ORDER_STATUS.CANCELLED`, yopilganlar ro'yxatida): ofitsiantning "Chekni o'chirish", oxirgi taomni o'chirish va kassadagi "bekor qilish" endi chekni O'CHIRMAYDI. Oshxonada turgan porsiyalar `order.kitchenCancellations` ga yoziladi (oshxonada qizil xabar). Statistika hisoblamaydi, "Cheklar tarixini tozalash" o'chiradi. `qr.sql`: stol bo'sh hisoblanadi, telefonda "❌ Bekor qilindi" ko'rinadi | qabul qilindi |
| Oldindan to'langan chek | Kassa oshxonadagi chekni to'lasa ogohlantiradi, chek `kitchenOpen: true` bilan oshxonada qoladi (24 soatgacha). Tayyor bo'lgach `readyNotice` - ofitsiant/kassa/admin ekranida "🔔 buyurtma tayyor, mijozga bering" | qabul qilindi |
| Backend | Supabase (pilot). Haqiqiy ishga o'tishda shaxsiy ma'lumotlar qonuni sababli mahalliy serverga ko'chish (`supabaseTransport.js` almashtiriladi) | qabul qilindi |
| Id lar | `src/utils/ids.ts` (`newId`): bir nechta qurilmada `Date.now()` to'qnashardi | qabul qilindi |
| Telegram jonli jurnali | Har bir audit yozuvi Telegramga boradi (`src/utils/telegramFeed.js`, `useSticky` orqali). Faqat amal bajarilgan qurilma yuboradi (bulutdan kelgan yozuv yuborilmaydi), amallar 2,5 soniyada bitta xabarga yig'iladi, oflayn navbat qurilmada saqlanadi | qabul qilindi |
| Yangi qurilmani ulash | Qurilma shu kafe hisobi bilan birinchi sinxronni tugatmaguncha ilova ochilmaydi (`SyncGate`, `isFirstSyncPending`). Komponentlarning standart qiymati (`useSticky` seed) birinchi sinxrondan oldin navbatga qo'yilmaydi. Sabab: sekin internetda yangi qurilma namuna xodimlar (777777, 2222) va menyuni bulutga yozib, admin PIN'ini qaytarardi va o'chirilgan xodimlarni tiklardi | qabul qilindi |
| Yetkazib berish | Yetkazish buyurtmasi oddiy buyurtma: stol nomi `Yetkazish #N`, `orderType: 'delivery'`, `delivery: {...}` (sxema: `orderStatus.js`). Oshxona va kassadan o'tadi. Kuryer faqat holatni belgilaydi (oldi, yo'lda, yetkazildi + mijoz qanday to'lagani), chekni kassir yopadi: ombor ayirish va smena hisobi yagona joyda qoladi. Xizmat haqi (%) olinmaydi, yetkazish narxi chekda alohida qator (`isDeliveryFee`, oshxonaga chiqmaydi). Kuryer buyurtmaga ismi bilan biriktiriladi (ismlar takrorlanmaydi) | qabul qilindi |
| Lavozim nomi | `user.title` faqat ko'rsatish uchun (admin o'zi yozadi: "Barmen", "Bosh oshpaz"). Kirish huquqi har doim `role` bo'yicha | qabul qilindi |
| QR kod yaratish | Qurilmaning o'zida (`src/qr/qrEncode.js`, kutubxonasiz). Oldin `api.qrserver.com` ishlatilardi: internetsiz rasm chiqmasdi (o'rniga skanerlanmaydigan soxta rasm), stol havolasi begona serverga ketardi. Sayt manzili `pos_qr_base_url` (bulut orqali barcha qurilmalarga), bo'sh bo'lsa joriy manzil; localhost/192.168.x da ogohlantirish. Stikerda xato tuzatish darajasi Q (25%): stol ustida kir bo'lsa ham o'qiladi | qabul qilindi |
| Yangi versiyaga o'tish | Qurilma `/version.json` ni tekshiradi (ochilganda, 5 daqiqada, fondan qaytganda, internet qaytganda). Versiya = kod fayllari mazmunidan hash: kod o'zgarmasa qayta deploy yangilanish chaqirmaydi. Yangilash xavfsiz paytda: PIN oynasida 20 s harakatsiz, ishlayotgan xodimda 3 daqiqa harakatsiz (xodim o'sha ekranga PIN'siz qaytadi: sessionStorage, 1 daqiqa, bir marta; avto-qulf yopiq bo'lsa PIN so'raladi), savatcha/yetkazish formasi ochiq bo'lsa kutadi. Mijoz QR sahifasi faqat fonga o'tganda. Qayta yuklashdan oldin yangi service worker ishga tushishi kutiladi (20 s gacha) va sahifa `?_upd=` belgisi bilan ochiladi: service worker uni faqat internetdan oladi (sekin internetda keshdagi eski sahifa berilib, telefon eski versiyada qolib ketardi, 2026-11-30); belgi ochilgach manzildan olinadi. Oldingi "Yangilansinmi?" oynasi olib tashlandi: rad etilsa, qurilma eski versiyada qolib ketardi. Sayt `master` dan joylanadi (README: "Yangi versiyani chiqarish") | qabul qilindi |
| QR-buyurtma himoyasi | Band stolga (to'lanmagan cheki bor) telefondan faqat stoldagi QR bilan: havolada stol kaliti `k` = sha256(`pos_qr_secret` + '\|' + stol) ning 12 belgisi (`src/qr/tableKey.js`, kutubxonasiz, http da ham ishlaydi). Server tekshiradi (`qr.sql` → `qr_access`), sir mijozga ko'rinmaydi. Kalitsiz: faqat bo'sh stol yoki shu telefon o'zi ochgan chek (qabul qilingan so'rovdagi `orderId`). "Faqat kafe ichidan" (`pos_qr_geofence`, ixtiyoriy): buyurtma va chaqiruv telefon GPS kafe radiusida bo'lsa (aniqlik 150 m gacha hisobga olinadi). Mijoz ekrani (kiosk) faqat bo'sh stolni ochadi. Ofitsiant tasdig'i saqlanadi, so'rov kartasida "QR skaner qilingan / kalitsiz havola" ko'rinadi. Telefon so'rov holatini chek bo'yicha kuzatadi: to'langach ro'yxatdan o'chadi | qabul qilindi |
| Dizayn uslubi | Zamonaviy restoran ko'rinishi (namuna: kafe-demo.vercel.app): to'q zinc fon, amber urg'u, Geist shrifti, yumaloq (pill) tugmalar. Ranglar faqat `src/index.css` `@theme` da: `brand-*` = asosiy rang, `gray-*` = neytral zinc. `indigo` faqat amber bilan adashmasligi kerak bo'lgan holat/toifa ranglarida qoldi. Mijoz QR-menyusi doim to'q, kafe rasmi bilan (`public/images/cafe-hero.webp`, Unsplash litsenziyasi). Yangi qurilmada xodimlar ekrani ham to'q rejimda ochiladi (eski qurilmada tanlangan rejim saqlanadi). Mantiq va tuzilma o'zgarmadi: faqat `className` va ko'rinish | qabul qilindi |
| PIN saqlash | `user.pinHash` = `s1$2000$<tuz>$<xesh>` (tuzli, 2000 marta takrorlangan SHA-256, `src/utils/pinHash.ts`) va `user.pinLength`; ochiq `pin`/`password` saqlanmaydi. App ochilganda eski ochiq PIN'lar xeshga o'tadi (bulutdan kelganlari ham). Tekshiruv qurilmada: internetsiz ham kirish kerak. 4-6 xonali PIN'ni xeshdan terib topish mumkin, shuning uchun asosiy himoya - RLS va yopiq ro'yxatdan o'tish. Admin PIN'ni ko'ra olmaydi, faqat yangisini beradi. SHA-256 kutubxonasiz (`src/utils/sha256.ts`): crypto.subtle http (192.168.x.x) da yo'q | qabul qilindi |
| Sekin internet | Supabase so'rovlari 45 s (`createTimeoutFetch`), sessiya tekshiruvi 10 s, QR tasdiqlash 20 s. Navbat 100 tadan yuboriladi, yuborilgan qism darhol navbatdan o'chadi. Ilova ochilganda: oxirgi to'liq sinxrondan 6 soat o'tmagan bo'lsa faqat o'zgarishlar (`since`), aks holda butun baza. Sessiya tokeni tarmoq xatosi sababli yangilanmasa, saqlangan sessiya bilan ishlaydi (qayta kirish so'ralmaydi). Service worker: sahifa 3,5 s da kelmasa keshdan. Javob 4 s dan uzoq - `🐢 Sekin internet` belgisi | qabul qilindi |
| Mahalliy server | Kassa kompyuterida Node server (`npm run hub`, kutubxonasiz; bulut uchun supabase-js). Dasturni ham server beradi (`dist`), sahifa `http://<IP>:8080` dan ochiladi: https sahifadan http LAN manzilga so'rov brauzerda taqiqlangan (mixed content). Server `index.html` ga `<meta name="cafe-hub">` qo'yadi, dastur shundan mahalliy server transportini tanlaydi (`src/sync/index.js`). Qurilma API'si fake server bilan bir xil (`/api/all?since`, `/records`, `/kv`, SSE `/events`, `/rpc/qr_claim_request`), qo'shimcha: server paroli → token (`/api/auth`, 10 xato → 5 daqiqa blok, parol o'zgarsa tokenlar bekor, 401 → ulash oynasi). Ma'lumot: `hub-data/` (snapshot + jurnal, elektr o'chsa ham). Bulut bilan: server bitta "qurilma" (`updated_by = hub_<id>`), har 3 s so'raydi (realtime yo'q: Node 20 da WebSocket yo'q), navbat diskda, qoidalar `engine.js` bilan bir xil (oxirgi yozuv g'olib, yuborilmagan mahalliy ustun). QR tasdiqlash faqat bulut orqali (atomik). http da service worker yo'q: server o'chsa sahifani qayta yuklab bo'lmaydi | qabul qilindi |
| Taom rasmlari | Menyu yozuvida `images: [{id, src, path?}]` (5 tagacha, birinchisi asosiy), `thumb` (asosiy rasmning 160 px nusxasi, data:, yozuvning o'zida: internetsiz ham kartada ko'rinadi), `description` (200 belgi). Rasm qurilmada kvadrat qilib qayta chiziladi (EXIF va yashirin ma'lumot o'chadi). Bulut bo'lsa: 800 px webp, saqlash bosilganda Supabase Storage `menu-images` ga yuklanadi (ochiq o'qish, yozish faqat ulangan qurilma), yozuvda faqat havola; yuklanmasa taom saqlanmaydi, oyna ochiq qoladi. Bulut yo'q (yoki mahalliy server): 480 px rasm yozuvning o'zida. Service worker rasmlarni `menu-images-v1` keshida saqlaydi (400 tagacha). Mijozga `qr_menu` faqat `id, src` va `thumb` beradi. O'chirilgan rasm/taom ombordan ham o'chiriladi (xato bo'lsa jim) | qabul qilindi |
| Admin ikki bosqichli kirish | PIN + Authenticator ilovasi kodi (TOTP: HMAC-SHA1, 6 raqam, 30 s, ±30 s soat farqi; kutubxonasiz, http da ham ishlaydi). Yozuv: `user.twoFactor = {type:'totp', secret, enabledAt, backupCodes}`; 10 ta zaxira kod (10 raqam, bir martalik) faqat xeshi bilan. Kod kirish oynasida, avto-qulfda, rahbar tasdig'ida (ManagerOverrideModal, ofitsiant ekranidagi admin PIN) so'raladi. Faqat xodimning o'zi yoqadi (o'z telefoni), o'zi o'chirishda kod so'raladi; boshqa admin faqat o'chira oladi (telefon yo'qolsa). 5 xato kod - blok (pinGuard) va audit (Telegramga ham boradi). Ishlatilgan kod shu qurilmada qayta qabul qilinmaydi. Zaxira faylga sir yozilmaydi, tiklashda fayldagisi olinmaydi. Tekshiruv hozircha qurilmada (oflayn kirish): PIN'ni bilgan xodimdan himoya qiladi, bazani o'qiy olgandan emas - serverda tekshirish 2-qadamning "PIN serverda" ishi bilan | qabul qilindi |
| Mijoz telefonini tasdiqlash | Kafening o'z Telegram boti, "Raqamimni yuborish" tugmasi: bepul (Bot API pulsiz), kod yozish shart emas, raqam Telegram tomonidan tasdiqlangan. Oddiy SMS pullik (shartnoma, matn tasdig'i), Telegram Gateway ~0,01 $/kod. Telegram'siz mijozni ofitsiant tasdiqlaydi | qabul qilindi (6-bosqich, 3-qadamda) |
| Telefon tasdig'i qanday qurilgan (2026-11-30) | Ikki qiymat: token (32 hex, havolada - Telegram va bot ko'radi) va maxfiy kalit (64 hex, faqat telefonda, serverda sha256). Holatni faqat kalit bilan ko'rish mumkin: token tarqalsa ham raqam ko'rinmaydi. Bot `/start <token>` ni Telegram foydalanuvchisiga bog'laydi (birinchi bog'lagan oladi), kontakt faqat `contact.user_id = from.id` bo'lsa va shu foydalanuvchiga bog'langan eng so'nggi tokenni tasdiqlaydi. Webhook maxfiy sarlavhasi tokendan hosil qilinadi (`sha256('cafe-pos-webhook\|'+token)`, alohida sir yaratish shart emas). Bot nomi `pos_tg_bot` jadvalida (Edge Function `?setup=1` yozadi, `getMe` dan): qurilmalarga sinxronlanmaydi, admin hech narsa kiritmaydi. Jadvallar (`pos_phone_sessions`, `pos_customer_phones`, `pos_tg_bot`) RLS bilan yopiq, faqat funksiyalar; `tg_*` - faqat `service_role`. Xodim qurilmasiga (QR so'rovi `customer`) faqat ism va yashirin raqam: security.sql da mijoz telefonlari ofitsiantga ko'rinmaydi, shu qoida saqlandi. Cheklov: umumiy 60/daqiqa, tarmoq manzilidan 10/10 daqiqa (`request.headers`), Telegram foydalanuvchisidan 10/10 daqiqa. Token 15 daqiqa, tasdiq 180 kun (ishlatilsa uzayadi). Telegram'ga har doim 200 (aks holda qayta yuboradi). Edge Function bitta fayl, kutubxonasiz (Dashboard muharririga joylanadi), Deno'da `Deno.serve`, sinovda funksiyalar import qilinadi | qabul qilindi |
| Mijoz ilovasi (2026-11-30) | Alohida sahifa `?app=1` (stol QR-menyusi o'zgarmaydi), kirishsiz; buyurtma, bron, profil va tarix - Telegram orqali tasdiqlangan raqam bilan (QR-menyu bilan umumiy: shu telefonda bir marta tasdiqlansa yetadi). Olib ketish buyurtmasi QR so'rovi bo'lib boradi (`pos_qr_requests`, `source: 'app'`, stol 'Olib ketish'): xodim qabul qilish oqimi, narx serverda, oshxona va kassa avvalgidek. To'lov kassada (Click/Payme keyin). Ish vaqti va (ixtiyoriy) masofa serverda tekshiriladi, kafe vaqti - Toshkent (UTC+5). Bron - yangi to'plam `pos_bookings` (server yozadi, xodim tasdiqlaydi; mijoz stol tanlamaydi - xodim tanlaydi), bugungi tasdiqlangan bron stol bilan ofitsiantning eski `pos_reservations` xaritasiga ham yoziladi. Xodim qurilmasiga to'liq raqam bormaydi: so'rov va bronda `customer.ref` (tasodifiy, `pos_customer_phones.ref`); to'liq raqamni `app_customer_phone` faqat kassir / "Kassa" huquqli admin / Ega ga beradi (mijozlar ro'yxati ham faqat ularga ko'rinadi). Kassada chek tanlansa raqam o'zi yoziladi va kassadagi karta oxirgi 9 raqam bo'yicha topiladi (bonus). Profil bonusi - kassadagi `pos_customers` kartasidan (oxirgi 9 raqam). Tarix: so'rovlar `ref` bo'yicha (90 kun), kassada shu raqam bilan yopilgan cheklar (180 kun); stoldagi QR-buyurtmada chekning umumiy summasi berilmaydi (stoldagi boshqalar). Cheklov: bitta raqamdan tasdiqlanmagan buyurtma 2 ta, 10 daqiqada 5 ta; faol bron 3 ta, sutkada 5 ta. Xarita ilova ichiga joylanmaydi (CSP): tugma Google/Yandex ni ochadi; mijoz joylashuvi faqat telefonda (masofa uchun) yoki radius yoqilsa buyurtma bilan serverga | qabul qilindi |
| Kiosk "Kassada to'layman" | Admin sozlamasi (KV `pos_kiosk_settings.kitchen`): oshxonaga "To'lovdan keyin" (standart, hazil buyurtmadan himoya) yoki "Darhol". "To'lovdan keyin": chekda `kitchenHold: true`, `isKitchenVisible` uni yashiradi (KOT, ovoz, bekor qilish xabari ham yo'q), kassada to'lov (naqd, karta, qarz) `keepInKitchenOnPayment` orqali `kitchenHold: false`, `kitchenOpen: true`, qatorlarda `kitchenSentAt` = to'lov vaqti (taymer shundan) | bajarildi (2026-12-01) |
| Kiosk qurilmasi (2026-12-01) | `pos_devices` jadvalida (`security.sql`, 9-bo'lim), `kind = 'kiosk'`: kafe hisobiga ulanmaydi (kioskda parol bo'lmasin), o'zi yaratgan 64 hex kalit (`kiosk_token`, faqat shu kioskda; serverda sha256), id - server bergan tasodifiy uuid. Holat `pending` → `kiosk` → `revoked`; `'trusted'` bo'lmaydi, shuning uchun xodim qurilmasi tekshiruvlari (o'qish RLS, `pos_push_*`, PIN, rasm ombori) uni o'tkazmaydi. Ulash - kiosk ekranidagi 6 raqamli kod (15 daqiqa, kutayotganlar orasida takrorlanmaydi; bir vaqtda 20 tadan ko'p kutayotgan kiosk yo'q, 30 daqiqa ko'rinmagani o'chadi), tasdiqlaydi Ega / "Tizim sozlamalari" huquqli admin (`pos_kiosk_pair`). "📱 Qurilmalar" ro'yxatida kiosk yo'q (alohida "🖥️ Kiosklar"). Kioskning huquqi - `kiosk.sql`: `kiosk_menu` (menyu, toifa, ommabop, sozlama) va `kiosk_submit_order` (yangi chek, narx `app_price_items` bilan serverda, kunlik raqam advisory lock bilan, bir kioskdan 10 daqiqada 30 ta, to'lanmagan kiosk cheklari 40 tagacha). Chek "Olib ketish" stolida (`orderType: 'takeaway'`, xizmat haqisiz, kassa/oshxona/statistika o'zgarishsiz), `kiosk: { id, name, place, pay, lang, number, receiptKey }`, `waiter: 'Kiosk: <nom>'`. "Shu yerda" ham "Olib ketish" stolida (joy chekda va oshxonada ko'rinadi). Raqamli chek - `kiosk_receipt(id, kalit)` (24 hex, faqat shu chek, xizmat maydonlarisiz). Kioskda internet kerak (buyurtma serverda yaratiladi); menyu keshi bilan ochiladi, buyurtmada "internet yo'q" xabari. Mahalliy server (hub) bilan ishlamaydi | qabul qilindi |
| Ega (kafe egasi) | Telegram guruhidagi Ega kabi. Saqlash: KV `pos_owner = {id, at, by}` (bulut orqali). Ega - shu yozuvdagi admin, bo'lmasa (yoki u admin bo'lmasa) eng birinchi qo'shilgan admin: id dan (1, 2... yoki "user_<vaqt>"), ro'yxat tartibidan emas - barcha qurilmada bir xil, ilova ochilganda hech narsa yozilmaydi (qurilmalar bir-birini bosib ketmaydi). Asosiy admin eski versiyadagi qurilmada o'chirilgan bo'lsa ham Ega o'zi keyingi eng eski adminga o'tadi. Egani hech kim tahrirlay/o'chira olmaydi, o'z rolini o'zi ham o'zgartirmaydi (avval egalikni topshiradi) | qabul qilindi |
| Admin huquqlari | `user.adminRights` (14 ta boolean) va `user.appointedBy`. Yangi admin: Telegram kabi ko'pi ochiq, "Yangi admin tayinlash" va "PIN himoyasini boshqarish" yopiq. Huquqi yozilmagan eski admin: avvalgidek barcha bo'limlar + tasdiqlash (yangilanishda hech kim ishsiz qolmasin). Admin o'zida yo'q huquqni bera olmaydi, faqat o'zi tayinlagan adminni o'zgartiradi. "Boshqaruv" ekrani har adminga ochiq: u yerda o'z PIN'i, ikki bosqichli kirishi va PIN himoyasi ro'yxati (o'qish) | qabul qilindi |
| PIN himoyasi har amal uchun | KV `pos_pin_rules` (11 ta amal). Yozilmagan amal: avval umumiy tugma bilan himoyalangan bo'lsa - eski `pos_override_enabled` qiymati, yangi amal (qarz, rad etish, ombor chiqimi, mahsulotni o'chirish) - o'chiq: yangilanishdan keyin ish o'zgarmaydi. `pos_override_enabled` eski versiyadagi qurilmalar uchun "kamida bitta amal himoyalangan" deb yoziladi. Tasdiqlaydi: Ega va "tasdiqlash" huquqli admin (o'zlari bajarganda PIN so'ralmaydi). Faqat Ega amallari Ega PIN'i (+ Authenticator) bilan | qabul qilindi |
| Tekshiruvlar (Vitest) | Foydalanuvchi ruxsati bilan (2026-11-28). Vitest 4.1 (5-versiya Node 22.12+ talab qiladi, 4.1 Node 20 da ham ishlaydi). Alohida `vitest.config.js`: asosiy vite.config.js dagi PWA/versiya plaginlari tekshiruvga aralashmaydi. Faqat mantiq (src/utils, src/sync, src/qr), node muhitida. O'rnatishda npm ichki xatosi (`edgesOut`) - bir marta `--legacy-peer-deps` bilan o'rnatildi; lockfile bilan oddiy `npm install` / `npm ci` flagsiz ishlaydi (tekshirildi) | qabul qilindi |
| Server xavfsizligi (security.sql) | Qurilma = Supabase sessiyasi (JWT `session_id`): kafe hisobi bitta qoladi, qurilmalar ro'yxati va tasdiq serverda. Xodim ruxsati = qurilma yozuvidagi `staff_*` (PIN serverda to'g'ri bo'lganda yoziladi), RLS va yozish qoidalari shundan. Alohida xodim hisoblari (Supabase Auth) ochilmadi: oflayn ishlash va bitta qurilmada ko'p xodim uchun. Yozish faqat `pos_push_records/kv` (security definer, har qator: rad etilgani javobda, navbat to'xtamaydi); jadvalga to'g'ridan-to'g'ri yozish yopiq. Ish jarayoni yozuvlari (chek, chaqiruv, ombor, xarajat, mijoz, smena) har qanday ishonchli qurilmadan qabul qilinadi (oflayn navbat boshqa xodim kirgandan keyin yuborilishi mumkin); xodimlar - huquq bo'yicha (`pos_user_write_reason`, adminRights.ts bilan bir xil), menyu - "Taomlar"/"Ombor" (boshqalar faqat `is_available`), audit - faqat qo'shish, chekni o'chirish - "Tizim sozlamalari", KV - kalit bo'yicha (`pos_kv_write_reason`). Yangi qurilma tashqi kalitni ham ko'rmaydi (`'*'`). Eski versiyadagi qurilma fayldan keyin yoza olmaydi (avval versiya, keyin SQL) | qabul qilindi |
| PIN va sir serverda | Server push paytida xodim yozuvidan `pinHash`/`pin`/`twoFactor` ni `pos_staff_secrets` ga oladi va belgilar qo'yadi (`pinOn`, `pinLength`, `pinSetAt`, `pinSample`, `twoFactorOn`, `twoFactorAt`, `backupCodesLeft`), qurilmaga o'zgartirilgan yozuv `changed` bilan qaytadi. PIN faqat `pinSetAt` serverdagidan katta bo'lsa (yoki PIN yo'q bo'lsa) almashadi: keshdagi eski xesh PIN'ni qaytara olmaydi (`withPin` -> `nextPinSetAt`). 2FA ham `twoFactorAt` bilan (o'chirish: `twoFactor: null` + yangi vaqt). PIN bandligi - `pos_pin_available` (10 urinish / 10 daqiqa) | qabul qilindi |
| Internetsiz kirish (PIN keshi) | Qurilma faqat o'zida serverda kirgan xodimning tekshiruv ma'lumotini saqlaydi (`cafe_pin_cache`, `pos_` emas - favqulodda nusxaga tushmaydi), dvigatel uni xodim yozuviga qo'shadi (yuborilmaydi), shuning uchun eski `checkPin/findUserByPin` o'zgarmadi. Kesh eskiradi: yozuvdagi `pinSetAt`/`twoFactorAt` farq qilsa yoki 30 kun shu qurilmada kirilmasa. Yangilanishdan oldingi qurilmada xeshlar bir marta keshga ko'chiriladi (`cafe_pin_cache_seeded`). Qurilmada tekshirilgan kirish orqa fonda serverga bildiriladi (`ensureServerLogin`); server "noto'g'ri" desa - xodim chiqariladi | qabul qilindi |
| Ruxsat o'zgarganda qurilmadagi ma'lumot | Yashirin bo'lgan to'plam qurilmadan o'chadi (yuborilmagan/rad etilgan yozuvlar qoladi) va `incomplete` deb belgilanadi; ochilganda to'liq yuklanadi (`fetchSome`). Chiqishda `pos_staff_logout`. Bloklangan qurilma: barcha to'plamlar, Telegram/QR siri va PIN keshi o'chadi | qabul qilindi |
| Chap menyu (admin, kassa) | `src/components/AppSidebar.jsx` (`SidebarLayout`): qaysi ekran ochiqligi avvalgidek `App.jsx` da (`adminActiveView`, huquqlar `canOpenAdminView`). Ekran o'z bo'limlarini menyuga `<SidebarSection>` + `<SidebarSubItem>` bilan qo'shadi (React portal, faol band ostiga): tab holati komponentning o'zida, mantiq ko'chirilmadi. `useSidebar()` null bo'lsa (menyu yo'q) komponent o'z tugmalarini hamma o'lchamda ko'rsatadi. O'lchamlar: telefon (<768) - ☰ oyna, planshet (768-1279) - 88 px ustun, kompyuter (1280+) - 256 px. Ofitsiant, oshxona, ombor, kuryer - menyusiz (bitta ekran) | qabul qilindi |
| Yorug' rejim ranglari | Faqat `src/index.css`: `:root:not(.dark)` da `gray-*` ga juda oz iliq tus (yorqinligi o'zgarmadi - kontrast bir xil), `.dark` ichida asl zinc qiymatlari qaytadi. Karta soyasi `--shadow-xs` yumshoq va keng. Komponentlardagi `className` lar o'zgarmadi | qabul qilindi |
| Buyurtma turi | Haqiqat manbai - stol nomi (`orderTypeOfTable`): "Olib ketish" - takeaway, "Yetkazish #N" (yoki eski `orderType: 'delivery'`) - delivery, qolgani - dine_in. Sabab: eski cheklar va chekni boshqa stolga ko'chirish ham to'g'ri ishlaydi, xizmat haqi qoidasi (`isNoServiceFeeTable`) bilan bir xil. Yangi chekka `orderType` ham yoziladi (hisobot, kelajakdagi kiosk/mijoz ilovasi). Ofitsiant ekranidagi tanlov - faqat ko'rinish (qurilmada saqlanmaydi) | qabul qilindi |
| Qoralamalar | Faqat shu qurilmada (`pos_cart_drafts`, bulutga chiqmaydi, SQL kerak emas): yuborilmagan savatcha - shu planshetdagi ofitsiantning ishi. Faqat yuborilmagan porsiyalar saqlanadi (sentQty 0), tiklashda chekning ENG SO'NGGI holatiga qo'shiladi (`rebaseCart`), yopilgan chekning qator kaliti yangi chekka o'tmaydi. Kalit: ochiq chek id si, zaldagi bo'sh stol nomi yoki alohida (yangi olib ketish/yetkazish). Stoldan chiqqanda, "💾 Qoralama" da va ekran yopilganda (avto-qulf) avtomatik saqlanadi; yuborilganda o'chadi. 3 kun, 30 tagacha | qabul qilindi |
| Promo-kod va kupon | `pos_promos` (har biri alohida yozuv, bulut orqali). Kupon - `kind: 'coupon'`, bir martalik, noyob kod `K-XXXX-XXXX` (0/O, 1/I/L yo'q). Chegirma faqat taomlarga (xizmat haqi va yetkazish narxiga emas); xizmat haqi chegirmadan oldingi summadan. Qo'lda chegirma bilan birga ishlamaydi (bitta chekka bitta chegirma), bonus bilan ishlaydi. Promo-kod admin tasdiqlagan, shuning uchun kassada PIN so'ralmaydi (PIN qoidasi faqat qo'lda chegirmaga). Chekka `promo: {id, code, kind, title, type, value, amount}` va `manualDiscount`; `discountAmount` = jami chegirma (hisobotlar o'zgarmadi). Ishlatilgan soni cheklardan hisoblanadi (ikki kassa bir vaqtda yozsa ham yo'qolmaydi) + `archivedUses` (cheklar tarixi tozalanganda o'tadi). Ikki kassa internetsiz bir kuponni bir vaqtda ishlatsa - ikkalasi o'tadi (admin ro'yxatida ko'rinadi). Yozish - "Tizim sozlamalari" huquqi, ko'rish - kassir va "Kassa"/"Tizim sozlamalari" huquqli admin | qabul qilindi |
| TypeScript | Bosqichma-bosqich: `allowJs`, faqat `.ts` fayllar strict tekshiriladi. Yangi util/modul `.ts` da. Komponentlar keyinroq (`@types/react` kerak bo'ladi) | qabul qilindi |
| Xodimga smena kodi (Telegram) | Kafening o'sha boti (mijoz telefoni uchun, Edge Function `telegram-bot`, token faqat sirda): xodim admin ekranidagi QR bilan `/start st_<token>` (bir martalik, 15 daqiqa, xeshi serverda) - `pos_staff_tg`. Kodni server yaratadi va navbatga yozadi (`pos_tg_outbox`), SQL HTTP chaqira olmaydi, shuning uchun Edge Function `?flush=1` yuboradi: kod so'ralganda va `pos_device_hello` navbat borligini aytganda qurilma turtadi (begona chaqirsa ham faqat navbat bo'shaydi). Kod 6 raqam, 10 daqiqa, 5 xato - chipta yopiladi (+ qurilma bloki), 15 daqiqada 5 ta kod. Kod kiritilgach `pos_staff_tg_pass` (shu qurilma + xodim, N soat): "smena boshida". Faqat `login` (rahbar tasdig'ida emas). Server buni o'zi talab qiladi (xodimning server sessiyasi kodsiz ochilmaydi); qurilma internetsiz kiritadi, kodni internet qaytganda so'raydi, kiritilmasa xodim chiqariladi. Bot ulanmagan bo'lsa kod so'ralmaydi. Ulanmagan xodim: odatiy - kodsiz, "qat'iy" - kira olmaydi | qabul qilindi |
| Admin passkey (3-bosqich) | WebAuthn, platforma autentifikatori (barmoq izi/yuz/qurilma PIN'i, UV majburiy), ES256 va RS256. Imzo serverda: PL/pgSQL `numeric` bilan P-256 (Yakobi koordinatalari, Shamir usuli) va RSA - pgcrypto ECDSA qilmaydi, Edge Function qo'shilmasin (foydalanuvchiga ortiqcha ish) deb. Sinov - Node imzolari (`staff-auth-vectors.mjs`). Ochiq kalitni qurilma attestationObject (CBOR) dan oladi, server uni authenticatorData ichida borligini tekshiradi (attestatsiya 'none'). Faqat Authenticator yoqilgan admin qo'shadi: passkey qurilmasi yo'qolsa - zaxira kod (Egaga xabar). `login` va `approve` da (har safar), `verify` (rahbar tasdig'i) da emas. Kalit domenga bog'liq (https, IP emas). Internetsiz: ochiq kalitlar qurilma keshida (`cafe_pin_cache`), imzo WebCrypto bilan | qabul qilindi |
| Shubhali amallar | Server o'zi yozadi (`pos_security_events`, 120 kun, o'zgartirib bo'lmaydi): xato PIN/kod (har biri, hisobotda qurilma bo'yicha yig'iladi), blok, yangi/bloklangan qurilma, kirgan xodimning rad etilgan yozuvi (kirmagan - internetsiz navbat, yozilmaydi), chegirma chegarasi, Ega va xavfsizlik sozlamasi, boshqa xodimga PIN, 2-bosqichni o'chirish, xodim/jurnal/chek o'chirish, passkey, Telegram ulash. 'alert' - darhol Egaga va "Jurnal" huquqli adminga kafe boti orqali (10 daqiqada bir tur bir marta). Hisobot qurilmada: server + cheklar + smenalar + shu qurilma audit jurnali (server ham yozadiganlari takrorlanmaydi); Telegram - "Telegram xabarnomasi" boti (smena yopilganda, Z-hisobotdan keyin, faqat xavfli/e'tibor bo'lsa) | qabul qilindi |
| Chegirma chegarasi | KV `pos_discount_limits`, faqat Ega (admin o'z chegarasini ko'tara olmasin). Faqat qo'lda chegirma (promo-kodni admin tasdiqlagan), chek summasidan (taomlar + xizmat haqi), foiz va so'm. Ega cheklovsiz, ro'yxatda yo'q rol - chegirma bera olmaydi. Oshsa - `requireAdminOverride` (force, approverFilter: chegarasi yetadigan rahbar). Server chekni rad etmaydi (ish jarayoni, internetsiz navbat), `discountBy`/`discountApprovedBy` bo'yicha tekshirib jurnalga va Egaga yozadi. Sozlama o'chiq - avvalgidek ("katta chegirma" PIN qoidasi alohida qoladi) | qabul qilindi |
| Ombor: porsiya koeffitsienti (2026-12-06) | Masalliq = retsept x porsiya koeffitsienti x soni. Koeffitsient = chek qatoridagi variant (`variantName`) narxi / taomning birinchi varianti narxi (joriy menyudan), 0.25..2 oralig'ida: admin narxni o'zgartirsa ochiq chek uchun masalliq o'zgarmaydi. Variant topilmasa (eski qator, nomi o'zgargan, qaytarish qatori) - sotilgan narx / joriy asosiy narx (eski usul). Taom avval id, keyin `baseName`, keyin to'liq nom bo'yicha topiladi. Retseptda `rawQty` + `recipeUnit` ustun (ombor birligi o'zgarsa ham to'g'ri), bo'sh bo'lsa `qty`. Manfiy qoldiq 0 deb olinadi, yetmagani - kamomad | qabul qilindi |
| Bonus (keshbek) kassada (2026-12-06) | Yagona joy `customerTier.ts`. Ishlatish: balansdan va chegirmadan keyingi summadan oshmaydi, butun so'm (pastga), qarzga - yo'q. Keshbek: daraja foizi (5/7/10%) bonusdan keyingi yakuniy summadan, qarzga - yo'q; daraja to'lovgacha bo'lgan jami xariddan. Mijoz kartasi `applyPaymentToCustomer` bilan bazadagi ENG SO'NGGI yozuvga qo'llanadi (balans 0 dan pastga tushmaydi). Yangi karta - faqat kamida 9 ta raqamli telefon bilan (`canOpenBonusCard`); bazadagi mijozni qidirish avvalgidek (oxirgi 4 raqam yoki ism) | qabul qilindi |
| Autosync / GitDoc | O'chirilgan: ish jarayonida avtomatik commit va push qilib, `git am` ni buzdi | qabul qilindi |

## Commit jurnali

| # | Vazifa | Commit hash | Holat |
|---|--------|-------------|-------|
| 0 | Repo tozalash va Tailwind 4 | c638460 | [x] |
| 1 | Ombor bitta joyda | 65b1dd6 | [x] |
| 2 | calcOrderTotals | 65b1dd6 | [x] |
| 3 | Sana va qarz | da57106 | [x] |
| 4 | PIN va zaxira xavfsizligi | 68b7dcf | [x] |
| 5 | Taom darajasidagi status | 65b1dd6 | [x] |
| 6 | useSticky, konstantalar, migratsiya, ErrorBoundary | 4f520b7 | [x] |
| 7 | Telegram kodi bitta joyda | dbcf7fc | [x] |
| 8 | alert/confirm o'rniga toast va oyna | ef25712 | [x] |
| 9 | Supabase bilan bulutda sinxronlash | 78fa71f | [x] |
| 10 | PWA (oflayn, o'rnatish) | cdfe026 | [x] |
| 11 | Mijoz telefonidan QR-buyurtma | a3ea5a4 | [x] |
| 12 | Kassa smenasi va Z-hisobot | 7338932 | [x] |
| 13 | Ombor nazorati va kamomad | 285e607 | [x] |
| 14 | Kuryer bo'limi va xodim lavozim nomi | "4: kuryer bo'limi..." commiti | [x] |
| 15 | Stollar uchun QR stikerlar | "4: stollar uchun QR stikerlar..." commiti | [x] |
| 16 | Avtomatik yangilanish (telefon va kompyuter) | "pilot: yangi versiya qurilmalarga o'zi keladi..." commiti | [x] |
| 17 | Chaqiruv xodimga yetadi, to'langan QR-buyurtma yo'qoladi, band stol va uzoqdan buyurtma himoyasi (B15–B18) | "pilot: ofitsiant chaqiruvi, to'langan QR-buyurtma va QR himoyasi" commiti | [x] |
| 18 | Zamonaviy restoran dizayni (mijoz QR-menyusi va xodimlar ekranlari) | "dizayn: zamonaviy restoran ko'rinishi..." commiti | [x] |
| 19 | Taomga rasmlar va qisqacha ma'lumot (6-bosqich, 1-qadam) | "6: taomga rasmlar va qisqacha ma'lumot" commiti | [x] |
| 19 | PIN xeshi, xavfsizlik sarlavhalari, sekin/oflayn internet, TypeScript boshlandi | "xavfsizlik: PIN xeshi..." commiti | [x] |
| 20 | Kafe mahalliy serveri (internetsiz ishlash) | "4: kafe mahalliy serveri..." commiti | [x] |
| 21 | Admin uchun ikki bosqichli kirish: PIN + Authenticator (6-bosqich, 2-qadam) | "6: admin uchun ikki bosqichli kirish..." commiti | [x] |
| 22 | Oshxona: faqat belgilangan taom tayyor, rad etish oynasi, taom darajasidagi holat va o'xshash xatolar (B19-B33) | "7: oshxona - taom darajasida tayyor, rad etish..." commiti | [x] |
| 23 | Ega va admin huquqlari, PIN himoyasi har amal uchun (B34-B40) | "tuzatish: Ega va admin huquqlari..." commiti | [x] |
| 24 | Mijoz telefonida har taom holati va oshxona rad etgan taom (7-bosqich, 3-qism, 1-qadam) | "7: mijoz telefonida rad etilgan taom..." commiti | [x] |
| 25 | Rad etilgan va bekor qilingan taomlar hisoboti, Telegram xulosasi (7-bosqich, 3-qism, 2-qadam) | "7: rad etilgan va bekor qilingan taomlar hisoboti..." commiti | [x] |
| 26 | Ikki qurilma bir chekni bir vaqtda o'zgartirsa birlashtirish (7-bosqich, 3-qism, 3-qadam) | "7: bir chekni ikki qurilma bir vaqtda..." commiti | [x] |
| 27 | Har taom taymeri, oshxona sexlari, oshxona cheki KOT (7-bosqich, 3-qism, 4-qadam) | "7: har taom taymeri, sexlar va oshxona cheki..." commiti | [x] |
| 28 | Kassada mijozga qaytarish: pul, xarajat, ombor (7-bosqich, 3-qism, 5-qadam) | "7: kassada mijozga pul qaytarish..." commiti | [x] |
| 29 | Olib ketish: bir vaqtda bir nechta ochiq chek (7-bosqich, 3-qism, 6-qadam) | "7: olib ketish uchun bir nechta ochiq chek..." commiti | [x] |
| 30 | Vitest: tekshiruvlar tests/ papkasida (7-bosqich, 3-qism, 7-qadam) | "7: Vitest..." commiti | [x] |
| 31 | Server xavfsizligi: ishonchli qurilmalar, PIN serverda, rol bo'yicha RLS, 6 xonali PIN (6-bosqich, 2-qadam) | "6: server xavfsizligi..." commiti | [x] |
| 32 | Yorug' rejim (Dribbble uslubi) va admin/kassa uchun chap menyu (6-bosqich, 1-qadam) | "6: yorug' rejim va chap menyu..." commiti | [x] |
| 33 | Buyurtma turi bitta joyda, qoralamalar, promo-kod va kupon (6-bosqich, 1-qadam) | "6: buyurtma turi bitta joyda, qoralamalar, promo-kod va kupon..." commiti | [x] |
| 34 | Mijoz telefonini Telegram bot orqali tasdiqlash: Edge Function, phone.sql (6-bosqich, 3-qadam, 1-qism) | "6: mijoz telefonini Telegram bot orqali tasdiqlash..." commiti | [x] |
| 35 | Mijoz ilovasi: bosh sahifa, taom, savat, buyurtma holati, profil va bonus, tarix, stol bron, joylashuv (6-bosqich, 3-qadam, 2-qism) | "6: mijoz ilovasi..." commiti | [x] |
| 36 | Kiosk: kutish ekrani, til, menyu, savat, to'lov, raqamli chek, 60+15 s, uch uslub, "Kiosklar", "Kassada to'layman" (6-bosqich, 4-qadam) | "6: kiosk..." commiti | [x] |
| 37 | Xodimga smena boshida Telegram kodi, admin passkey, shubhali amallar hisoboti, chegirma chegarasi rol bo'yicha (6-bosqich, 2-qadam) | "6: xodimga Telegram kodi, admin passkey..." commiti | [x] |
| 38 | Summa, chegirma, bonus va ombor hisobi tekshiruvlari (Vitest), B41-B47 tuzatildi, `inventoryCalc.ts` (5-bosqich) | "5: summa, chegirma, bonus va ombor hisobi tekshiruvlari..." commiti | [x] |

## Yangi chatning birinchi xabari

```text
Loyiha: https://github.com/MuhammadjonSayfutdinov/cafe-pos-app
PROGRESS.md va ai-context.txt ni o'qi (Claude uchun ko'rsatmalar bor).
Vazifa: PROGRESS.md dagi "Joriy vazifa". Kodni sen yoz.
```