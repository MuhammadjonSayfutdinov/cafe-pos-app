import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import ErrorBoundary from "./components/ErrorBoundary.jsx";
import NotificationHost from "./components/NotificationHost.jsx";
import SyncGate from "./components/SyncGate.jsx";
import PublicQrApp from "./qr/PublicQrApp.jsx";
import CustomerApp from "./app/CustomerApp.jsx";
import KioskApp from "./kiosk/KioskApp.jsx";
import KioskReceiptPage from "./kiosk/KioskReceiptPage.jsx";
import { setupSync } from "./sync/index.js";
import { runMigrations } from "./utils/migrate.js";
import { registerServiceWorker } from "./pwa/register.js";
import { startUpdateChecks } from "./pwa/update.js";
import UpdateBanner from "./components/UpdateBanner.jsx";
import "./index.css";

const pageParams = new URLSearchParams(window.location.search);
const isQrPage = pageParams.has("table");
// Mijoz ilovasi: ?app=1 (src/app/CustomerApp.jsx, supabase/app.sql). Stol QR havolasi (?table=) ustun
const isAppPage = !isQrPage && pageParams.has("app");
// Kiosk: ?kiosk=1 (src/kiosk/KioskApp.jsx, supabase/kiosk.sql); raqamli chek: ?receipt=<id>&k=<kalit> (kiosk QR kodi)
const isKioskPage = !isQrPage && !isAppPage && pageParams.has("kiosk");
const isReceiptPage = !isQrPage && !isAppPage && !isKioskPage && pageParams.has("receipt");
const isCustomerPage = isQrPage || isAppPage || isKioskPage || isReceiptPage;

if (isAppPage) {
  // Telefon ekraniga o'rnatilsa ilova o'zi ochilsin (xodimlar dasturi emas)
  document.querySelector('link[rel="manifest"]')?.setAttribute("href", "/manifest-app.webmanifest");
}

if (!isCustomerPage) {
  // Eski ma'lumotlarni yangi sxemaga keltirish (ilova chizilishidan oldin)
  runMigrations();
  // Bulut sinxronlash (.env.local da Supabase sozlangan bo'lsa)
  setupSync();
}

// Oflayn ishlash, planshetga o'rnatish va yangi versiyaga avtomatik o'tish (faqat production build'da)
if (import.meta.env.PROD) {
  registerServiceWorker();
  // Kiosk telefon kabi fonga o'tmaydi: kutish ekranida 20 s harakatsiz bo'lsa yangilanadi (KioskApp -> markUnsavedWork)
  startUpdateChecks({ mode: isCustomerPage && !isKioskPage ? "customer" : "staff" });
}

// Mijoz telefonidagi QR-menyu: ?table=3-Stol&k=<stol kaliti> (kirishsiz, alohida kichik ilova)
const qrParams = new URLSearchParams(window.location.search);
const qrTable = qrParams.get("table");
const qrKey = qrParams.get("k") || "";
const root = createRoot(document.getElementById("root"));

if (qrTable) {
  root.render(
    <StrictMode>
      <ErrorBoundary>
        <PublicQrApp table={qrTable} tableKey={qrKey} />
      </ErrorBoundary>
      <NotificationHost />
    </StrictMode>
  );
} else if (isKioskPage || isReceiptPage) {
  root.render(
    <StrictMode>
      <ErrorBoundary>
        {isKioskPage ? <KioskApp /> : <KioskReceiptPage />}
      </ErrorBoundary>
    </StrictMode>
  );
} else if (isAppPage) {
  root.render(
    <StrictMode>
      <ErrorBoundary>
        <CustomerApp />
      </ErrorBoundary>
      <NotificationHost />
    </StrictMode>
  );
} else {
  root.render(
    <StrictMode>
      <ErrorBoundary>
        <SyncGate>
          <App />
        </SyncGate>
      </ErrorBoundary>
      <NotificationHost />
      <UpdateBanner />
    </StrictMode>
  );
}
