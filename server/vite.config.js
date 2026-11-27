import { defineConfig } from 'vite';

// Portal sunucusunu tek dosyaya derler (portal-server.mjs). Bağımlılık yoktur, yalnızca Node
// yerleşik modülleri kullanılır; sunucuda npm install gerekmez.
export default defineConfig({
  publicDir: false,
  build: {
    ssr: 'server/portal-server.js',
    outDir: 'dist-server',
    emptyOutDir: true,
    target: 'node20',
    rollupOptions: { output: { entryFileNames: 'portal-server.mjs' } },
  },
});
