// Uygulama sürümü ve derleme zamanı build sırasında yazılır (vite.config.js `define`).
// Kullanıcı sayfanın yenilenip yenilenmediğini giriş ekranındaki ve alt bilgideki sürümden görür.
export const APP_VERSION = __APP_VERSION__;
export const APP_BUILD = __APP_BUILD__;

const buildTime = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
}).format(new Date(APP_BUILD));

// "Sürüm 1.0.1 · 09.12.2026 14:33"
export const VERSION_LABEL = `Sürüm ${APP_VERSION} · ${buildTime}`;
