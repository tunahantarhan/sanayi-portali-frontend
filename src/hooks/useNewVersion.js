import { useEffect, useState } from 'react';
import { APP_BUILD } from '../version';

const CHECK_INTERVAL_MS = 10 * 60 * 1000;

// Güncellemeden sonra açık kalan sekme eski sürümle çalışmaya devam eder (9 Aralık, OSB'de herkeste
// eski sayfa açıldı). Sekme görünür olduğunda ve 10 dakikada bir yayındaki version.json okunur;
// derleme zamanı farklıysa true döner. Geliştirmede version.json üretilmediği için kontrol yapılmaz.
export default function useNewVersion() {
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    if (import.meta.env.DEV || available) return undefined;
    let stopped = false;

    const check = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const res = await fetch(`${import.meta.env.BASE_URL}version.json`, { cache: 'no-store' });
        if (!res.ok) return;
        const { build } = await res.json();
        if (!stopped && build && build !== APP_BUILD) setAvailable(true);
      } catch {
        // Ağ hatası: bir sonraki kontrolde yeniden denenir.
      }
    };

    const timer = setInterval(check, CHECK_INTERVAL_MS);
    document.addEventListener('visibilitychange', check);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [available]);

  return available;
}
