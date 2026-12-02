# Bulutda sinxronlash (Supabase) — sozlash qo'llanmasi

Bu qo'llanma kafeda bir nechta qurilmani (ofitsiant planshetlari, oshxona ekrani, kassa)
bitta bazaga ulashni tushuntiradi. Sozlanmasa ham dastur avvalgidek bitta qurilmada ishlaydi.

## Qanday ishlaydi

- Har bir qurilma o'z xotirasida ishlaydi, shuning uchun **internet uzilsa ham dastur to'xtamaydi**.
  O'zgarishlar navbatda turadi va internet qaytganda yuboriladi (sarlavhada `📴 Oflayn (n)` belgisi).
- Bir qurilmadagi o'zgarish boshqalariga 1–2 soniyada yetib boradi: ofitsiant buyurtma beradi,
  oshxona ekranida darhol chiqadi.
- Har bir buyurtma, taom va xodim alohida saqlanadi. Ikki ofitsiant bir vaqtda turli stollarga
  buyurtma bersa, ikkalasi ham saqlanadi. **Bitta** buyurtmani ikki qurilmada bir vaqtda
  o'zgartirsangiz, oxirgisi qoladi.
- Qurilma kafe hisobiga **bir marta** email va parol bilan ulanadi. Keyin xodimlar odatdagidek
  PIN bilan kiradi.

## 1. Supabase loyihasini yarating

1. https://supabase.com saytida ro'yxatdan o'ting va **New project** bosing.
2. Nom bering (masalan, `cafe-pos`), ma'lumotlar bazasi parolini o'ylab topib, xavfsiz joyga yozib qo'ying.
3. Region: O'zbekistonga eng yaqini (masalan, Frankfurt — `eu-central-1`).
4. Bepul (Free) tarif pilot uchun yetarli. E'tibor bering: bepul loyiha **7 kun ishlatilmasa uxlab qoladi**.
   Dashboard'dan bir bosish bilan qayta yoqiladi.

## 2. Jadvallarni yarating

1. Chap menyudan **SQL Editor** → **New query**.
2. Loyihadagi [`supabase/schema.sql`](supabase/schema.sql) faylini to'liq nusxalab joylang va **Run** bosing.
3. "Success" chiqishi kerak. Faylni qayta ishga tushirish xavfsiz: mavjud ma'lumot o'chmaydi.
4. Mijoz telefonidan QR-buyurtma uchun: yana **New query** oching, [`supabase/qr.sql`](supabase/qr.sql)
   faylini joylab, **Run** bosing ("Success. No rows returned" chiqishi kerak).
5. Taom rasmlari uchun: yana **New query** oching, [`supabase/storage.sql`](supabase/storage.sql) faylini
   joylab, **Run** bosing ("Success. No rows returned"). Rasm ombori (`menu-images`) yaratiladi:
   rasmlarni hamma ko'ra oladi (mijoz menyusi uchun), yuklash va o'chirish faqat ulangan qurilmadan.
   Tekshirish: chap menyu **Storage** → `menu-images` papkasi ko'rinadi. Ishga tushirilmasa, admin
   rasm qo'shganda "Rasm ombori yo'q: supabase/storage.sql ni ishga tushiring" xabari chiqadi.
6. Server xavfsizligi uchun: yana **New query**, [`supabase/security.sql`](supabase/security.sql) → **Run**
   ("Success. No rows returned"). Nima qilishi va tartibi: pastda "6. Server xavfsizligi".
7. Mijoz telefonini Telegram orqali tasdiqlash uchun (ixtiyoriy): [`supabase/phone.sql`](supabase/phone.sql) va
   Telegram bot - pastda "7. Mijoz telefonini tasdiqlash".
8. Mijoz ilovasi uchun (ixtiyoriy, 7-banddan keyin): [`supabase/app.sql`](supabase/app.sql) - pastda "8. Mijoz ilovasi".

## 3. Kafe hisobini yarating va ro'yxatdan o'tishni yoping (MUHIM)

1. **Authentication → Users → Add user → Create new user**.
   Email (masalan, `kafe@sizningkafe.uz`) va kuchli parol kiriting, **Auto Confirm User** ni belgilang.
   Barcha qurilmalar shu bitta hisob bilan ulanadi.
2. **Authentication → Sign In / Providers** (yoki Settings) bo'limida
   **"Allow new users to sign up"** ni **o'chiring**.

   > ⚠️ Buni o'chirmasangiz, saytingizni ochgan istalgan odam o'zi hisob ochib, barcha
   > ma'lumotlarni (mijozlar telefonlari, xodimlar PIN kodlari) o'qiy oladi.

## 4. Dasturga ulang

1. **Project Settings → API** (yoki **API Keys**) sahifasidan ikki qiymatni oling:
   - **Project URL** (masalan, `https://abcdefgh.supabase.co`)
   - **anon public** yoki **publishable** kalit.
     `service_role` yoki `secret` kalitni **hech qachon** ishlatmang: u barcha himoyani chetlab o'tadi.
2. Loyiha papkasida `.env.example` faylini `.env.local` nomi bilan nusxalang va qiymatlarni yozing:

   ```
   VITE_SUPABASE_URL=https://abcdefgh.supabase.co
   VITE_SUPABASE_ANON_KEY=eyJhbGciOi...
   ```

   `.env.local` GitHub'ga yuklanmaydi (`.gitignore` da).
3. Dasturni qayta ishga tushiring:

   ```bash
   npm install
   npm run dev
   ```

4. Brauzerda **"Qurilmani ulash"** ekrani chiqadi. 3-qadamdagi email va parolni kiriting.
   - **Birinchi** ulangan qurilma o'z ma'lumotlarini (menyu, xodimlar, sozlamalar) bulutga yuklaydi.
     Shuning uchun menyu va xodimlar to'g'ri kiritilgan qurilmani birinchi ulang.
   - Keyingi qurilmalar bulutdagi ma'lumotni oladi, o'zining boshlang'ich ma'lumotini yuklamaydi.

## 5. Internetga joylash (Vercel, bepul)

Planshet va telefonlar dasturni oddiy havola orqali ochishi uchun:

1. https://vercel.com ga GitHub orqali kiring → **Add New → Project** → `cafe-pos-app` repozitoriyasini tanlang.
2. Framework avtomatik **Vite** deb aniqlanadi. **Environment Variables** bo'limiga
   `VITE_SUPABASE_URL` va `VITE_SUPABASE_ANON_KEY` ni qo'shing.
3. **Deploy** bosing. Bir necha daqiqada `https://cafe-pos-app-xxxx.vercel.app` kabi havola beriladi.
4. Har bir qurilmada shu havolani oching. Brauzer menyusidan **"Bosh ekranga qo'shish"** ni tanlang:
   dastur ilovaga o'xshab ochiladi.
   - **iPhone/iPad:** bosh ekrandagi belgi Safari'dan alohida xotiraga ega. Avval bosh ekranga qo'shing,
     keyin **belgidan** ochib qurilmani ulang. Safari'da ulangan bo'lsa ham, belgidan ochilganda yana bir marta ulash kerak.
   - Yangi qurilma bulutdan menyu va xodimlarni olmaguncha ochilmaydi (namuna xodimlar bulutdagi
     ma'lumotni buzmasligi uchun). Internet sekin bo'lsa, "yuklanmoqda" ekrani biroz turadi.

GitHub'ga yangi commit push qilinganda Vercel saytni avtomatik yangilaydi.

## 6. Server xavfsizligi (`security.sql`)

Shu fayl ishga tushirilgach:

- **Yangi qurilma tasdiqlanadi.** Kafe hisobiga (email + parol) ulangan yangi qurilmada "🔐 Qurilma tasdiqlanmagan"
  oynasi chiqadi: Ega yoki "Tizim sozlamalari" huquqli admin shu yerda PIN'ini kiritadi (qurilmaga nom beradi) yoki
  boshqa qurilmada Boshqaruv → Tizim sozlamalari → **📱 Qurilmalar** → ✅ Tasdiqlash. Tasdiqlanmagan qurilma hech
  narsa o'qiy olmaydi va yoza olmaydi: kafe paroli tarqalib ketsa ham ma'lumot himoyalangan. Yo'qolgan planshetni
  shu ro'yxatda **⛔️ Bloklash** mumkin (undagi maxfiy ma'lumot o'chadi).
- **PIN va Authenticator siri faqat serverda.** Xodimlar ro'yxatida endi PIN xeshi yo'q, PIN serverda tekshiriladi:
  5 marta xato - qurilma 30 soniya, keyin har safar 2 baravar ko'proq (15 daqiqagacha) bloklanadi. Internetsiz kirish:
  qurilma faqat o'zida (internet bor paytda) kirgan xodimlarning PIN'ini eslab qoladi (30 kun).
- **Har bir xodim faqat o'ziga ruxsat berilgan ma'lumotni ko'radi.** Mijozlar (telefon raqamlari), xarajatlar,
  smenalar, ombor tarixi va audit jurnali ofitsiant, oshpaz va kuryer qurilmasiga umuman kelmaydi; kassirga - mijoz,
  xarajat va smena; adminga - huquqlariga qarab (Ega - hammasi). Xodim chiqqach bu ma'lumot qurilmadan o'chadi.
- **O'zgartirish huquq bo'yicha.** Xodimlar, taom narxi va sozlamalarni faqat huquqi bor admin o'zgartiradi (oshxona
  faqat "tugadi" belgisini qo'yadi), audit jurnaliga faqat yoziladi (tozalash - faqat Ega), taom rasmini faqat
  "Taomlar" huquqli admin yuklaydi. Ruxsat yo'q o'zgarish sarlavhada `⏸ Kutmoqda` bo'lib turadi: huquqi bor xodim
  shu qurilmada internet bilan kirsa, o'zi qayta yuboriladi (yoki Tizim sozlamalarida "Voz kechish").
- **Promo-kodlar va kuponlar** (`pos_promos`): yaratish, o'zgartirish, o'chirish - faqat "Tizim sozlamalari" huquqli
  admin; ko'rish - kassir va "Kassa" yoki "Tizim sozlamalari" huquqli admin (ofitsiant, oshpaz, kuryer, omborchi
  kupon kodlarini ko'rmaydi). Fayl yangilangach (2026-11-30, promo-kod) uni yana bir marta ishga tushiring.
- **Yangi PIN - 6 xonali** (hamma uchun). Eski 4 xonali PIN'lar ishlayveradi: kirish oynasida 4 raqamni terib
  "✓ Kirish" bosiladi.

**Tartib (muhim):**

1. Avval dasturning yangi versiyasi barcha qurilmalarga yetib borsin: `master` ga push → Vercel joylaydi →
   qurilmalar 5 daqiqa ichida o'zi yangilanadi (kirish oynasining pastidagi versiya hamma qurilmada bir xil bo'lsin).
2. Keyin `security.sql` ni ishga tushiring. Shu paytda ulangan barcha qurilmalar avtomatik **ishonchli** bo'ladi.
3. Har bir qurilmada xodimlar bir marta chiqib, PIN bilan qayta kirsin (sarlavhada `🔑 Qayta kiring` chiqsa - bosing):
   server ularning rolini shunda biladi.
4. Tekshirish: Boshqaruv → Tizim sozlamalari → "☁️ Bulut sinxronlash" da yashil
   **"🔐 Server xavfsizligi yoqilgan"** va pastda "📱 Qurilmalar" ro'yxati.

Eski versiyadagi qurilma (yangilanmagan) `security.sql` dan keyin yoza olmaydi (sarlavhada `📴 Oflayn`): sahifani
yangilang. `schema.sql`, `qr.sql`, `storage.sql` ni keyin qayta ishga tushirish xavfsizlikni bekor qilmaydi.

## Mijoz telefonidan QR-buyurtma

1. Admin → Tizim Sozlamalari → "🖨️ QR stikerlar" (yoki ofitsiant ekranidagi 📱) → chop eting va stolga yopishtiring.
   QR kod `https://sizning-sayt/?table=3-Stol&k=<stol kaliti>` manzilini ochadi.
2. Mijoz skanerlaydi → menyu ochiladi (kirish talab qilinmaydi) → savatga qo'shib "Buyurtmani tasdiqlash".
3. Xodim ekranida "📱 QR-buyurtma: 3-Stol" chiqadi (ovozli signal bilan) → **Qabul qilish** yoki **Rad etish**.
4. Mijoz "Buyurtmalarim" bo'limida holatni ko'radi: kutilmoqda → qabul qilindi / rad etildi.
5. Mijoz "🔔 Ofitsiant" tugmasini bossa, ofitsiant, kassa va admin ekranining tepasida qizil
   "🔔 3-Stol: mijoz ofitsiantni chaqiryapti" chiqadi (ovoz bilan) → **✓ Bordim**.
6. Chek kassada to'langach, mijoz telefonidagi "Buyurtmalarim" bo'shaydi.

**Uzoqdan "o'yin" buyurtmasidan himoya** (Admin → Tizim Sozlamalari → "🛡️ QR-buyurtma himoyasi"):

- Band stolga (to'lanmagan cheki bor) faqat o'sha stoldagi QR kodni skaner qilgan mijoz buyurtma beradi:
  stikerda stolning maxfiy kaliti bor. Havolani qo'lda yozgan odam faqat bo'sh stolga so'rov yubora oladi,
  ofitsiant ekranida "⚠️ kalitsiz havola" deb ko'rinadi.
- **Faqat kafe ichidan** (ixtiyoriy): kafe joylashuvini kiriting (Google Maps'dan nusxa yoki "📍 Shu qurilma
  turgan joy") va radiusni tanlang (200 m tavsiya). Shunda buyurtma va chaqiruv faqat telefon joylashuvi
  shu radiusda bo'lsa qabul qilinadi.
- Stiker surati tarqalib ketsa: "🔄 QR kalitlarini yangilash" → stikerlarni qayta chop eting.
- Dastur yangilanganda `supabase/qr.sql` ni **yana bir marta to'liq** ishga tushiring, keyin
  **QR stikerlarni qayta chop eting** (eski stikerda kalit yo'q: band stolga buyurtma o'tmaydi).
  2026-11-27 dan: SQL yangilangach mijoz telefonida har bir taomning holati ko'rinadi (tayyor, berildi)
  va oshxona rad etgan taom alohida, sababi bilan chiqadi (hisobga kirmaydi). SQL yangilanmasa telefon
  avvalgidek ishlaydi (faqat umumiy holat).
- Tekshirish: Admin → Tizim Sozlamalari → "🛡️ QR-buyurtma himoyasi" da yashil
  **"✅ Server tayyor: supabase/qr.sql yangi versiyada"** yozuvi chiqishi kerak. Qizil
  "⛔ supabase/qr.sql yangilanmagan!" chiqsa, SQL ishga tushirilmagan (QR sahifa baribir ishlaydi,
  lekin band stol va joylashuv himoyasi ishlamaydi).

Mijozga faqat sotuvdagi taomlar nomi va narxi ko'rinadi. Xodimlar, PIN kodlar, mijozlar ro'yxati va boshqa
stollarning buyurtmalari ko'rinmaydi.

## 7. Mijoz telefonini tasdiqlash (Telegram bot)

Mijoz stoldagi QR-menyuda **📱** tugmasini bosadi → kafening Telegram boti ochiladi → **Start** → **📱 Raqamimni
yuborish** → brauzerga qaytadi, sahifa o'zi "✅ Raqamingiz tasdiqlangan" deydi. Bepul (SMS yo'q, kod yozilmaydi),
raqamni Telegram o'zi tasdiqlaydi. Keyingi QR-buyurtmalar ofitsiant ekranida **"✅ Tasdiqlangan mijoz: Ism,
+998 90 \*\*\* \*\* 67 (Telegram)"** belgisi bilan chiqadi (to'liq raqam xodimlarga ko'rinmaydi). Tasdiq ixtiyoriy:
Telegram'i yo'q mijoz avvalgidek buyurtma beradi. Bot ulanmaguncha mijoz sahifasida 📱 tugmasi ko'rinmaydi.

Bot tokeni **faqat Supabase'da** (Edge Function siri) turadi: dasturda, planshetlarda va bazada yo'q.

### 7.1. Telegram'da bot yarating (BotFather)

1. Telegram'da qidiruvga `@BotFather` yozing (ko'k ✓ belgili rasmiy bot) → **Start**.
2. `/newbot` yuboring.
3. Bot nomini yozing (mijozlar shuni ko'radi), masalan: `Choyxona Navro'z`.
4. Foydalanuvchi nomini yozing: lotincha, oxiri `bot` bilan, masalan `choyxona_navroz_bot`.
   "Sorry, this username is already taken" chiqsa - boshqa nom yozing.
5. BotFather `1234567890:AAH...` ko'rinishidagi **tokenni** beradi. Nusxalab oling.
   **Tokenni hech kimga yubormang, dasturga va chatga yozmang** - faqat 7.3-qadamda Supabase'ga.
6. (Ixtiyoriy) `/setuserpic` - kafe logotipi, `/setdescription` - "Kafe mijozlari telefon raqamini tasdiqlash".

> ⚠️ Xodimlarga xabar yuboradigan (Tizim sozlamalari → Telegram) botni ishlatmang: uning tokeni planshetlarda
> turadi. Mijozlar uchun **yangi** bot oching.

### 7.2. SQL

1. **SQL Editor → New query** → [`supabase/phone.sql`](supabase/phone.sql) ni to'liq joylang → **Run**
   ("Success. No rows returned").
2. Yana **New query** → [`supabase/qr.sql`](supabase/qr.sql) (yangilangan) → **Run** ("Success. No rows returned").
   Bu QR-buyurtmaga "✅ Tasdiqlangan mijoz" belgisini qo'shadi.

### 7.3. Edge Function (bot dasturi)

1. Chap menyu **Edge Functions** → **Deploy a new function** → **Via Editor**.
2. Funksiya nomi: `telegram-bot` (aynan shunday, aks holda dastur uni topmaydi).
3. Muharrirdagi namuna kodni to'liq o'chiring, o'rniga [`supabase/functions/telegram-bot/index.ts`](supabase/functions/telegram-bot/index.ts)
   faylining hammasini joylang → **Deploy function**.
4. Funksiya sahifasida (**Details** yoki **Settings**) **JWT tekshiruvini o'chiring** ("Verify JWT" /
   "Enforce JWT Verification" tugmasi) → **Save**. Sabab: Telegram kalit yubormaydi; funksiya o'zini boshqa yo'l
   bilan himoya qiladi (Telegram'dan maxfiy sarlavha, tokendan hosil qilinadi).
5. **Edge Functions → Secrets** → **Add new secret**: Name `TELEGRAM_BOT_TOKEN`, Value - BotFather bergan token →
   **Save**. Qayta deploy shart emas.

### 7.4. Botni ulash va tekshirish

1. Dasturda: **Boshqaruv → Tizim Sozlamalari → "📱 Mijoz telefonini tasdiqlash (Telegram bot)"** →
   **🔗 Botni ulash / tekshirish**.
2. Kutilgan javob: yashil **"✅ Bot ulandi: @choyxona_navroz_bot..."**, yuqorida esa "✅ Ulangan: @...".
   Xuddi shuni brauzerda ham qilsa bo'ladi: `https://<loyiha>.supabase.co/functions/v1/telegram-bot?setup=1`
   (javobda `"ok": true`).

| Javob | Nima qilish kerak |
|-------|-------------------|
| "TELEGRAM_BOT_TOKEN siri qo'shilmagan" | 7.3, 5-qadam (nomi aynan `TELEGRAM_BOT_TOKEN`) |
| "Telegram tokenni qabul qilmadi" / "noto'g'ri ko'rinishda" | Tokenni BotFather'dan qayta nusxalang (`/mybots` → bot → API Token) |
| "supabase/phone.sql ishga tushirilmagan" | 7.2, 1-qadam, keyin qayta tekshiring |
| "JWT tekshiruvi yoqiq" | 7.3, 4-qadam, keyin qayta tekshiring |
| "funksiyasi topilmadi" / "Funksiyaga ulanib bo'lmadi" | Funksiya nomi `telegram-bot` ekanini va JWT o'chirilganini tekshiring. Brauzerda yuqoridagi `?setup=1` havolasini oching |

Tugmani istalgan vaqtda qayta bosish xavfsiz (token almashtirilsa - albatta qayta bosing).

### 7.5. Sinab ko'rish

1. Telefonda stol QR kodini skaner qiling → menyu ochiladi → yuqorida **📱** tugmasi.
2. **📱** → **"✈️ Telegram'ni ochish"** → botda **Start** → **📱 Raqamimni yuborish** → "Share / Ulashish".
3. Bot "✅ Raqamingiz tasdiqlandi" deydi. Brauzerga qayting: 2-3 soniyada "✅ Raqamingiz tasdiqlangan".
4. Buyurtma bering: ofitsiant ekranidagi QR-buyurtma kartasida "✅ Tasdiqlangan mijoz: ..." chiqadi.

**Himoya:** havoladagi token bir martalik (15 daqiqa), raqamni faqat uning egasi yubora oladi (bot
`contact.user_id = from.id` ni tekshiradi; boshqa odamning kontaktini ulashib bo'lmaydi), sahifa natijani faqat o'zidagi
maxfiy kalit bilan ko'radi, Telegram'dan kelmagan (maxfiy sarlavhasiz) so'rov rad etiladi. Tasdiqlangan raqam telefonda
180 kun saqlanadi; mijoz 📱 → "Raqamni shu telefondan o'chirish" bilan o'chiradi. Tasdiqlangan mijozlar ro'yxati
serverda (`pos_customer_phones`) - mijoz ilovasida (profil, bonus, tarix) ishlatiladi; xodim qurilmalariga kelmaydi.

## 8. Mijoz ilovasi (`app.sql`)

Mijoz telefonidagi alohida ilova: **`<sayt manzili>/?app=1`** (stolga bog'lanmagan). Unda: bosh sahifa (ish vaqti,
ommabop taomlar), menyu va taom sahifasi, savat, **olib ketish buyurtmasi** (olib ketish vaqti bilan), buyurtma holati
(tasdiqlanmoqda → tayyorlanmoqda → tayyor), **profil va bonus**, buyurtmalar tarixi, **stol bron qilish**, joylashuv
(manzil, xarita, kafegacha masofa). Stoldagi QR-menyu (`?table=...`) avvalgidek ishlaydi, unga tegilmagan.

**Himoya:** buyurtma va bron **faqat Telegram orqali tasdiqlangan raqam bilan** (7-bo'lim: bot ulangan bo'lishi
kerak) va admin yoqmaguncha o'chiq. Narx serverda hisoblanadi. Har bir buyurtma va bronni xodim tasdiqlaydi.
Xodim ekranida mijozning faqat ismi va yashirin raqami (`+998 90 *** ** 67`); to'liq raqamni faqat kassir yoki
"Kassa" huquqli admin oladi (bonus yozish va bron uchun qo'ng'iroq). Cheklov: bitta raqamdan tasdiqlanmagan
buyurtma 2 ta, faol bron 3 ta.

### 8.1. SQL

1. Avval **yangilangan** [`supabase/phone.sql`](supabase/phone.sql) → **Run** (mijozga tasodifiy belgi `ref`
   qo'shiladi; ma'lumot o'chmaydi).
2. Yangilangan [`supabase/qr.sql`](supabase/qr.sql) → **Run** (ilova buyurtmalari stol cheklovlariga kirmaydi).
3. [`supabase/app.sql`](supabase/app.sql) → **Run** ("Success. No rows returned").
   "Avval supabase/phone.sql..." yoki "Avval supabase/security.sql..." xatosi chiqsa - o'sha faylni ishga tushirib,
   `app.sql` ni qayta **Run** qiling.

### 8.2. Yoqish va kafe ma'lumoti

1. Dasturda: **Boshqaruv → Tizim Sozlamalari → "📲 Mijoz ilovasi"**. Yuqorida yashil
   **"✅ Server tayyor: supabase/app.sql ishga tushirilgan"** chiqishi kerak.
2. **🛍️ Ilova orqali olib ketish buyurtmasi** va **📅 Stol bron qilish** ni yoqing (✓ yashil).
3. Manzil, mo'ljal, kafe telefoni, ish vaqti (ochiladi / yopiladi) va xaritadagi joylashuvni kiriting (kafe ichida
   **📍 Hozirgi joylashuv**). Ixtiyoriy: "Buyurtma masofasi" - masalan, faqat kafedan 10 km ichidan.
4. **💾 Saqlash**. Ilova havolasini **📋 Nusxalash** yoki **🔳 QR kod** bilan Instagram / Telegram kanalga, vitrinaga
   joylang.

### 8.3. Sinab ko'rish

1. Telefonda havolani oching → "Bosh sahifa": kafe nomi, "● Hozir ochiq", ommabop taomlar.
2. Menyu → taom → **Savatga qo'shish** → Savat → **📱 Raqamni tasdiqlash** (Telegram) → **Buyurtma berish**.
3. Ofitsiant/kassa ekranida **"📲 Ilova: olib ketish • 🕒 olib ketadi: 18:30"** kartasi chiqadi → **✅ Qabul qilish**:
   "Olib ketish #N" cheki oshxonaga tushadi. Telefonda "Buyurtmalar" bo'limida holat o'zgaradi.
4. Kassada shu chek tanlansa: "✅ Tasdiqlangan mijoz ... - bonus shu mijozga yoziladi" (raqam o'zi yoziladi).
5. Ilovada **📅 Stol bron qilish** → sana, vaqt, mehmonlar → yuboring. Xodim ekranida **"📲 Ilovadan yangi bron"**
   → stol tanlab **✅ Tasdiqlash**. Bugungi bron ofitsiantning stollar xaritasida ham ko'rinadi.

## 9. Kiosk (`kiosk.sql`)

Kafe ichidagi sensorli ekran (yoki oddiy monitor va sichqoncha): **`<sayt manzili>/?kiosk=1`**. Mijoz o'zi: tilni
tanlaydi (o'zbek, rus, ingliz), "Shu yerda" yoki "Olib ketaman", menyudan taom, savat, to'lov ("Kassada to'layman"),
so'ng **buyurtma raqami** va **raqamli chek** (QR kod: mijoz telefoni bilan skaner qilib, holatni kuzatadi). Mijoz
ketib qolsa - 60 soniyadan keyin "Hali shu yerdamisiz?", yana 15 soniyada ekran o'zi tozalanadi. Uch xil ko'rinish:
vertikal kiosk, gorizontal monitor (chapda toifalar, o'rtada taomlar, o'ngda savat), planshet - ekran o'lchamiga
qarab o'zi tanlanadi, admin majburan belgilashi mumkin.

**Himoya:** kiosk kafe hisobiga (email + parol) **ulanmaydi**. Ekranida 6 raqamli ulash kodi chiqadi, uni Ega yoki
"Tizim sozlamalari" huquqli admin kiritadi (`security.sql`, 9-bo'lim: qurilma tasdig'i). Kioskning huquqi - faqat
menyuni ko'rish va yangi buyurtma: boshqa cheklarni, xodimlarni, mijozlarni ko'ra olmaydi. Narx serverda hisoblanadi.
Buyurtma kassaga "Olib ketish #N" bo'lib 🖥️ belgisi bilan tushadi. Standart: **oshxonaga to'lovdan keyin** tushadi
(kassir to'lovni olgach); admin "Darhol" ni tanlashi mumkin.

### 9.1. SQL

1. **Yangilangan** [`supabase/security.sql`](supabase/security.sql) → **Run** (kiosk qurilmalari qo'shiladi;
   ma'lumot o'chmaydi, qurilmalar tasdig'i saqlanadi).
2. [`supabase/kiosk.sql`](supabase/kiosk.sql) → **Run** ("Success. No rows returned").
   "Avval supabase/security.sql..." yoki "Avval supabase/app.sql..." xatosi chiqsa - o'sha faylni (8-bo'lim)
   ishga tushirib, `kiosk.sql` ni qayta **Run** qiling.

### 9.2. Kioskni ulash

1. Kiosk kompyuterida (Windows tavsiya) Chrome'ni kiosk rejimida oching - butun ekran, manzil satrisiz:
   `chrome.exe --kiosk https://<sayt manzili>/?kiosk=1` (ixtiyoriy: `--kiosk-printing`). Planshetda - brauzerda
   havolani ochib, "Bosh ekranga qo'shish".
2. Kiosk ekranida katta **6 raqamli kod** chiqadi (15 daqiqa amal qiladi, keyin o'zi yangilanadi).
3. Boshqa qurilmada: **Boshqaruv → Tizim Sozlamalari → "🖥️ Kiosklar"**. Yuqorida yashil
   **"✅ Server tayyor"** chiqishi kerak. **➕ Kiosk ulash** → kod, nomi, ekran uslubi → **✅ Ulash**.
   Bir necha soniyada kiosk o'zi ochiladi ("Xush kelibsiz!").
4. Shu bo'limda: **"Kassada to'layman" buyurtmasi oshxonaga qachon tushadi** (standart "To'lovdan keyin"),
   harakatsizlik vaqti, tillar, "Shu yerda yoki olib ketasizmi?" savoli, kutish ekranidagi matn → **💾 Saqlash**.
   Kiosk ro'yxatida: 🟢 Ishlayapti / ⚪️ Aloqa yo'q, ekran uslubini o'zgartirish, nom, **⛔️ Bloklash**.

### 9.3. Sinab ko'rish

1. Kioskda til → "Olib ketaman" → 2 ta taom → **Buyurtma berish** → **Buyurtmani tasdiqlash** → katta raqam (#N).
2. Kassa ekranida "Olib ketish #N" kartasida **🖥️ Kiosk · 💳 To'lov kutilmoqda**. Oshxona ekranida bu chek **yo'q**.
3. Kassada to'lov qabul qilinsa - chek oshxonada chiqadi (taymer to'lov vaqtidan).
4. Telefon bilan kiosk ekranidagi QR kodni skaner qiling: "Kassada to'lang" → to'lovdan keyin "Tayyorlanmoqda" →
   oshxona tayyor desa "Tayyor! Olib keting".
5. Kioskda taom tanlab, ekranga tegmasdan kuting: 60 s - "Hali shu yerdamisiz?", yana 15 s - kutish ekrani.

## 10. Xodimlar kirishi: Telegram kodi, passkey, shubhali amallar, chegirma chegarasi

`security.sql` ning 10-bo'limi (2026-12-02). To'rt narsa:

- **✈️ Smena boshida Telegram kodi (xodimlar).** Xodim PIN'ni tergach, kafe botidan (7-bo'limdagi bot) uning
  Telegram'iga 6 raqamli kod keladi. Kod kiritilgach shu qurilmada smena davomida (standart 12 soat) qayta
  so'ralmaydi. PIN'ni bilib olgan begona odam xodim telefonisiz kira olmaydi. Qaysi rollardan so'rash, necha soatda
  bir marta va "qat'iy" rejim (Telegram ulanmagan xodim kira olmaydi) - admin tanlaydi. Internet bo'lmasa xodim
  avvalgidek kiradi, kod internet qaytganda so'raladi (kiritmasa - tizimdan chiqadi).
- **🔑 Passkey (adminlar uchun 3-bosqich).** PIN va Authenticator kodidan keyin barmoq izi, yuz yoki qurilma PIN'i.
  Passkey qaysi qurilmada qo'shilgan bo'lsa, o'sha qurilmada ishlaydi (Chrome'da telefon bilan QR orqali ham).
  Imzo serverda tekshiriladi. Qurilma yo'qolsa - Authenticator zaxira kodi bilan kiriladi (Egaga Telegram xabari
  boradi), keyin eski passkey o'chiriladi. Passkey faqat **https** sayt manzilida ishlaydi (Vercel manzili), IP
  manzil (192.168...) va mahalliy serverda emas. Rahbar tasdig'ida (PIN himoyasi) passkey so'ralmaydi.
- **🚨 Shubhali amallar hisoboti.** Server o'zi jurnal yuritadi: xato PIN/kod va blok, yangi/bloklangan qurilma,
  ruxsatsiz o'zgartirish urinishi, chegirma chegarasidan oshish, Ega va xavfsizlik sozlamasi o'zgarishi, boshqa
  xodimga yangi PIN, ikki bosqichli kirishni o'chirish, xodim/jurnal/cheklarni o'chirish. Ko'rish: **Statistika →
  "🚨 Shubhali amallar"** (+ cheklardan: pre-chekdan keyin chegirma, tayyor taomni bekor qilish, pul qaytarish,
  kamomad) → **📤 Telegramga yuborish**. Smena yopilganda xulosa Telegram xabarnomasiga o'zi boradi. Eng xavflilari
  (blok, chegaradan oshgan chegirma, Ega almashishi, jurnal o'chirilishi...) darhol Egaga kafe boti orqali keladi
  (Ega o'z kartasida "✈️ Telegram ulash" qilgan bo'lsa).
- **🏷️ Chegirma chegarasi rol bo'yicha.** Kassir va admin qo'lda necha foiz / so'mgacha chegirma bera oladi -
  faqat Ega belgilaydi. Oshsa, kassada chegarasi yetadigan rahbar (yoki Ega) PIN bilan tasdiqlaydi; kim bergani va
  kim tasdiqlagani chekka yoziladi, server buni tekshiradi va oshganini jurnalga yozadi.

### 10.1. SQL va bot

1. **Yangilangan** [`supabase/security.sql`](supabase/security.sql) → SQL Editor → **Run** ("Success. No rows
   returned"). Ma'lumot o'chmaydi, qurilmalar tasdig'i saqlanadi. `phone.sql` (7.2) avval ishga tushirilgan bo'lsin.
2. **Edge Function'ni yangilang:** Edge Functions → `telegram-bot` → **Code** → eski kodni to'liq o'chirib,
   yangi [`supabase/functions/telegram-bot/index.ts`](supabase/functions/telegram-bot/index.ts) ni joylang →
   **Deploy**. JWT o'chiq va `TELEGRAM_BOT_TOKEN` siri o'zgarmaydi.
3. Tekshirish: brauzerda `https://<loyiha>.supabase.co/functions/v1/telegram-bot?flush=1` → javobda
   `"ok": true` (navbatda xabar bo'lmasa `"sent": 0`). `"error": "no_sql"` - 1-qadam bajarilmagan.

### 10.2. Yoqish

1. **Boshqaruv → Tizim Sozlamalari → "🔐 Xodimlar kirishi va chegirma"**: "✈️ Smena boshida Telegram kodi" ni
   yoqing, rollarni va soatni tanlang ("✅ Bot: @..." yozuvi chiqishi kerak).
2. **Xodimlar va Parollar** → har bir xodim kartasida **"✈️ Telegram ulash (smena kodi)"** → QR kod chiqadi →
   xodim o'z telefonida kamerani ochib skaner qiladi → Telegram'da **Start** → oyna o'zi "✅ Ulandi" bo'ladi.
   Ega ham o'z kartasida ulasin (xavfli hodisa xabarlari uchun).
3. Passkey: har bir admin **o'z kartasida** (avval "🔐 Ikki bosqichli kirish" yoqilgan bo'lsin) **"🔑 Passkey
   (barmoq izi) qo'shish"** → nom → **➕ Shu qurilmada passkey qo'shish** → barmoq izi.
4. Chegirma chegarasi (faqat Ega): shu bo'limda "🏷️ Chegirma chegarasi" ni yoqing, kassir va admin uchun foiz /
   so'm → **💾 Chegarani saqlash**.

### 10.3. Sinab ko'rish

1. Telegram ulangan xodim chiqib qayta kirsin: PIN'dan keyin "✈️ Smena kodi" oynasi, Telegram'ga kod keladi →
   kodni tering → ekran ochiladi. Qayta kirsa (12 soat ichida, shu qurilmada) kod so'ralmaydi.
2. Passkey qo'shgan admin chiqib qayta kirsin: PIN → Authenticator kodi → "👆 Barmoq izi bilan tasdiqlash".
3. Kassada kassir 20% chegirma (chegara 10%) bersin → "⚠️ chegaradan oshdi" → "To'lovni Yakunlash" → rahbar PIN'i
   so'raladi (faqat chegarasi yetadigan admin yoki Ega).
4. Statistika → "🚨 Shubhali amallar": ro'yxat va "📤 Telegramga yuborish".

| Belgi | Sabab va yechim |
|-------|-----------------|
| Kod kelmayapti | Xodim botda Start bosganmi ("✈️ Telegram ulangan" kartada). 10.1, 3-qadamdagi havolani oching. Bot ulanmagan bo'lsa (7-bo'lim) kod so'ralmaydi |
| "Telegram ulanmagan" xatosi bilan xodim kira olmaydi | "Qat'iy" rejim yoqilgan: xodimni ulang yoki rejimni o'chiring |
| "Bu saytda passkey yo'q" | Passkey boshqa manzilda qo'shilgan (masalan, boshqa domen). Shu saytda qayta qo'shing, kirish uchun zaxira kod |
| Admin passkey qurilmasini ham, zaxira kodlarni ham yo'qotdi | Ega uning kartasida "🔑 Passkey" → O'chirish. Ega o'zi bo'lsa: SQL Editor → `update public.pos_staff_secrets set passkeys = '[]' where user_id = '1'; update public.pos_records set data = public.pos_public_user(id, data), updated_by = 'sql' where collection = 'pos_users';` (`'1'` - Ega id si) |
| Hisobotda "Server jurnali faqat Ega va Jurnal huquqli adminga" | To'g'ri: boshqalar faqat cheklardan olingan qismini ko'radi |

## 11. Pilot oldidan tekshiruv ro'yxati

- [ ] Admin va barcha xodimlarning PIN kodlari almashtirilgan ("Xodimlar va Parollar")
- [ ] Menyu, narxlar, stollar va kategoriyalar kiritilgan
- [ ] Supabase'da ochiq ro'yxatdan o'tish o'chirilgan (3-qadam)
- [ ] `supabase/qr.sql` ishga tushirilgan, QR stikerlar chop etilgan, telefondan sinov buyurtmasi berilgan
- [ ] `supabase/storage.sql` ishga tushirilgan, bitta taomga rasm qo'shildi va telefondagi QR-menyuda ko'rindi
- [ ] Telefondan "🔔 Ofitsiant" bosildi → kassa/ofitsiant ekranida qizil chaqiruv chiqdi
- [ ] "🛡️ QR-buyurtma himoyasi": kafe joylashuvi kiritilgan, "Faqat kafe ichidan" yoqilgan (ixtiyoriy)
- [ ] Har bir qurilma ulangan, sarlavhada `☁️ Bulut` belgisi ko'rinadi
- [ ] (Ixtiyoriy) Mijoz telefoni tasdig'i: 7-bo'lim bo'yicha bot ulangan, telefondan raqam tasdiqlandi
- [ ] (Ixtiyoriy) Mijoz ilovasi: 8-bo'lim bo'yicha `app.sql` ishga tushirilgan, telefondan sinov buyurtmasi va bron qilindi
- [ ] (Ixtiyoriy) Kiosk: 9-bo'lim bo'yicha `kiosk.sql` ishga tushirilgan, kiosk ulangan, sinov buyurtmasi kassada to'landi
- [ ] `supabase/security.sql` ishga tushirilgan; "📱 Qurilmalar" da barcha qurilmalar 🟢 va nomlangan; yangi
  qurilma (masalan, boshqa brauzer) ulanganda tasdiqlash oynasi chiqdi
- [ ] (Ixtiyoriy) 10-bo'lim: xodimlar Telegram'ga ulangan, smena kodi keldi; admin passkey qo'shdi; chegirma
  chegarasi belgilangan; Statistika → "🚨 Shubhali amallar" ochiladi
- [ ] Sinov: ofitsiant planshetidan buyurtma → oshxona ekranida chiqdi → kassada to'landi
- [ ] Sinov: Wi-Fi o'chirildi → buyurtma berildi (`📴 Oflayn`) → Wi-Fi yoqildi → boshqa qurilmaga yetib keldi
- [ ] Har kuni ish oxirida zaxira nusxa: Boshqaruv → Tizim Sozlamalari → zaxira nusxani yuklab olish

## Cheklovlar (pilot versiyasi)

- **QR-buyurtma ofitsiant tasdig'idan o'tadi.** Mijoz telefonidan kelgan buyurtma ofitsiant/kassir/admin
  ekranida "📱 QR-buyurtma" bo'lib chiqadi va "Qabul qilish" bosilgandan keyingina oshxonaga tushadi.
  Bitta stoldan daqiqasiga 3 tadan ortiq so'rov qabul qilinmaydi. Narx telefondan emas, serverdagi menyudan olinadi.
- **PIN tekshiruvi** (`security.sql` dan keyin): serverda; internetsiz - qurilmada, faqat shu qurilmada avval
  (internet bilan) kirgan xodimlar uchun. Qurilmadagi PIN keshini terib topish mumkin (6 xonali PIN'da 1 000 000
  variant), shuning uchun planshetlarni qulflang va yo'qolganini "📱 Qurilmalar" da bloklang. `security.sql`
  bo'lmasa - PIN avvalgidek faqat qurilmada tekshiriladi va xeshlar bulutdagi xodimlar ro'yxatida turadi.
- **Ikki bosqichli kirish (admin):** Admin → "Xodimlar va Parollar" → "🔐 Ikki bosqichli kirishni yoqish".
  Shundan keyin PIN'dan keyin telefondagi Authenticator kodi so'raladi (kirish, avto-qulf, rahbar tasdig'i).
  `security.sql` dan keyin sir faqat serverda (va admin o'zi kirgan qurilmada) turadi, kod serverda tekshiriladi.
  Zaxira faylga sir yozilmaydi.
- **Bir xil qurilmada bir nechta xodim:** server qurilmaga oxirgi kirgan xodimning ruxsatini beradi. Internetsiz
  kirgan xodim serverga internet qaytganda bildiriladi; shu orada uning "faqat admin" o'zgarishlari `⏸ Kutmoqda`
  bo'lib turadi.
- **PIN xeshiga o'tish:** yangi versiya ochilganda eski ochiq PIN'lar o'zi xeshga o'tadi. Shundan keyin
  eski versiyada qolgan qurilmada xodimlar kira olmaydi. Qurilmalar yangi versiyaga o'zi o'tadi (avtomatik
  yangilanish); o'tmagan bo'lsa, sahifani yangilang.
- **Internet butunlay uzilsa** (qurilmalar to'g'ridan-to'g'ri bulutga ulangan bo'lsa) har bir qurilma alohida
  ishlashda davom etadi, lekin bir-biriga ma'lumot uzata olmaydi. Yechim - kafe mahalliy serveri:
  [MAHALLIY-SERVER.md](MAHALLIY-SERVER.md) (qurilmalar Wi-Fi orqali serverga, server bulutga ulanadi).
- **Telefon tasdig'i** faqat Telegram bilan (bepul). Telegram'i yo'q mijozni ofitsiant tasdiqlashi va SMS - keyingi
  qadamlarda. Bepul Supabase loyihasi uxlab qolsa (7 kun ishlatilmasa), bot ham javob bermaydi.
- **Saytning xavfsizlik sarlavhalari** (`vercel.json`, CSP): brauzer faqat shu sayt, `*.supabase.co` va
  `api.telegram.org` ga ulanadi. Supabase uchun o'z domeningizni ishlatsangiz, `vercel.json` dagi
  `connect-src` ga uni qo'shing (aks holda sinxronlash ishlamaydi).
- **Shaxsiy ma'lumotlar:** O'zbekiston qonunchiligiga ko'ra fuqarolarning shaxsiy ma'lumotlari
  mamlakat ichidagi serverlarda saqlanishi talab qilinadi. Pilotdan haqiqiy ishga o'tishda mahalliy
  serverga ko'chish rejalashtirilgan. Kod shunga tayyor: faqat transport qatlami
  (`src/sync/supabaseTransport.js`) almashtiriladi.

## Muammolar

| Belgi | Sabab va yechim |
|-------|-----------------|
| "Email yoki parol noto'g'ri" | 3-qadamdagi hisobni tekshiring, foydalanuvchi "Confirmed" bo'lishi kerak |
| Yangi qurilmada "Bulutdan ma'lumot olib bo'lmadi" | Internetni tekshiring va "Qayta urinish" ni bosing. Supabase loyihasi uxlab qolgan bo'lishi mumkin (Dashboard → Restore) |
| Doim `📴 Oflayn` | Internetni tekshiring. Supabase loyihasi uxlab qolgan bo'lishi mumkin (Dashboard → Restore) |
| Boshqa qurilmaga o'zgarish kelmayapti | SQL'dagi 5-qism (Realtime) bajarilganini tekshiring. Belgini bosing: "Hozir sinxronlash" |
| Qurilmani boshqa kafe hisobiga ulash kerak | Tizim Sozlamalari → "Qurilmani bulutdan uzish" |
| Admin telefoni ham, zaxira kodlari ham yo'qoldi | Boshqa admin: "Xodimlar va Parollar" → shu admin kartasida "O'chirish (tiklash)". Yagona admin bo'lsa: Supabase → SQL Editor → `update public.pos_staff_secrets set two_factor = null, two_factor_at = (extract(epoch from now()) * 1000)::bigint where two_factor is not null; update public.pos_records set data = public.pos_public_user(id, data), updated_by = 'sql' where collection = 'pos_users';` → Run. Bir daqiqadan keyin admin faqat PIN bilan kiradi va telefonni qayta ulaydi. (`security.sql` o'rnatilmagan bo'lsa: `update public.pos_records set data = data - 'twoFactor', updated_by = 'sql' where collection = 'pos_users' and data ? 'twoFactor';`) |
| "🔐 Qurilma tasdiqlanmagan" | Ega yoki admin shu oynada PIN'ini kiritadi, yoki boshqa qurilmada Tizim sozlamalari → 📱 Qurilmalar → ✅ Tasdiqlash. Oyna 15 soniyada o'zi yangilanadi |
| Barcha qurilmalar bloklandi / Ega PIN'ini unutdi | Supabase → SQL Editor. Qurilmalarni ochish: `update public.pos_devices set status = 'trusted' where status = 'revoked';`. Ega PIN'ini almashtirish (`'1'` - Ega id si, `'123456'` - yangi PIN): `update public.pos_staff_secrets set pin_hash = public.pos_make_pin_hash('123456'), pin_length = 6, pin_set_at = (extract(epoch from now()) * 1000)::bigint where user_id = '1'; update public.pos_records set data = public.pos_public_user(id, data), updated_by = 'sql' where collection = 'pos_users';` → Run, keyin darhol yangi PIN'ni dasturda o'zgartiring |
| Sarlavhada `⏸ Kutmoqda (n)` | Server bu o'zgarishni qabul qilmadi (ruxsat yo'q). Huquqi bor xodim shu qurilmada internet bilan kirsa, o'zi yuboriladi. Ro'yxat va "Voz kechish": Tizim sozlamalari → Bulut sinxronlash |

## Dasturchilar uchun: avtomatik sinov

Supabase'siz, soxta server bilan:

```bash
node scripts/fake-sync-server.mjs
VITE_FAKE_SYNC_URL=http://localhost:8787 npx vite build --mode e2e --outDir dist-e2e
npx vite preview --outDir dist-e2e --port 4174
```

Kirish: istalgan email, parol `parol123`. Ikki xil brauzer profilida oching: ular ikki qurilma bo'lib ishlaydi.
Server xavfsizligi taqlidi (PIN serverda, Telegram kodi, passkey, shubhali amallar): build'ga `VITE_FAKE_SECURE=1`
qo'shing. Xodimni botga ulash - `POST /__tg {"action":"staff","token":"<st_ dan keyingi qism>"}`, yuborilgan kodlar -
`GET /__state` → `tgOutbox`, passkey o'rniga zaxira kod - `1234512345`.
