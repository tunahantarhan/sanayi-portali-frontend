import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { defineConfig, loadEnv } from 'vite';
import { erpDevProxy } from './dev-tools/erpDevProxy.js';

// Sürüm package.json'dan gelir ve her yayında elle artırılır (server/README.md, Güncelleme).
// Derleme zamanı her build'de değişir; sürüm artırılmasa da yeni paket ondan ayırt edilir.
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const build = new Date().toISOString();

// Yayındaki sürümü bildiren dosya. Açık sekmeler bunu okuyup yeni sürüm çıktığını fark eder
// (src/hooks/useNewVersion.js). Sunucu kök dizindeki dosyaları önbelleksiz (no-cache) verir.
const versionFile = () => ({
  name: 'portal-version-file',
  apply: 'build',
  generateBundle() {
    this.emitFile({
      type: 'asset',
      fileName: 'version.json',
      source: JSON.stringify({ version, build }),
    });
  },
});

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  return {
    // erpDevProxy yalnızca dev server'da ve ERP_DEV_* tanımlıysa çalışır (dev-tools/erpDevProxy.js)
    plugins: [react(), erpDevProxy(env), versionFile()],
    define: {
      __APP_VERSION__: JSON.stringify(version),
      __APP_BUILD__: JSON.stringify(build),
    },
    // GitHub Pages demosu alt dizinde yayınlanır. Portal sunucusunda kök dizinden
    // yayınlanacaksa build sırasında VITE_BASE_PATH=/ verilir.
    base: env.VITE_BASE_PATH || '/sanayi-portali-frontend/',
    server: {
      // Geliştirmede /api isteklerini yerel backend'e yönlendirir (VITE_USE_MOCK=false iken)
      proxy: env.API_PROXY_TARGET
        ? { '/api': { target: env.API_PROXY_TARGET, changeOrigin: true } }
        : undefined,
    },
  };
});
