import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.jsx';
import { applyTheme } from './theme';
import { APP_BUILD } from './version';

applyTheme();

// Güncellemeden sonra açık kalan sekme, sunucuda artık olmayan eski bir sayfa paketini isteyebilir
// (yeni kurulumda assets/ yenilenir). O zaman sayfa bir kez yenilenip güncel sürüm yüklenir.
// Aynı sürümde yine yüklenemezse döngüye girmemek için tekrar yenilenmez, hata gösterilir.
window.addEventListener('vite:preloadError', (event) => {
  const key = 'portal-preload-reload';
  if (sessionStorage.getItem(key) === APP_BUILD) return;
  sessionStorage.setItem(key, APP_BUILD);
  event.preventDefault();
  window.location.reload();
});

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
);
