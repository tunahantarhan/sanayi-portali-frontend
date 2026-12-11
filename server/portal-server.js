// Portal sunucusu: IIS (HttpPlatformHandler) bu dosyayı node ile başlatır ve gelen istekleri
// buraya aktarır. Frontend build'ini (app/) sunar, /api isteklerini ERP ara katmanına verir.
// Fastify backend hazır olana kadar geçici çözümdür. Kurulum: server/README.md
//
// Paket düzeni (npm run pack:server):
//   web.config          IIS ayarı (HttpPlatformHandler)
//   portal-server.mjs   bu dosyanın derlenmiş hali
//   app/                frontend build'i
//   portal.env          ERP adresi ve anahtarı; pakette yoktur, sunucuda bir kez oluşturulur

import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize, sep } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { createErpHandler } from '../dev-tools/erpDevProxy.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const APP_DIR = join(ROOT, 'app');
const ENV_FILE = process.env.PORTAL_ENV_FILE || join(ROOT, 'portal.env');

const log = (level, msg) => console[level](`${new Date().toISOString()} ${msg}`);

if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
const { env } = process;
if (!env.ERP_DEV_URL || !env.ERP_DEV_KEY) {
  log(
    'error',
    `ERP_DEV_URL ve ERP_DEV_KEY tanımlı değil (${ENV_FILE}). Giriş ve veri uçları çalışmaz.`
  );
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

// Yalnızca app/ altındaki bilinen türde dosyalar sunulur; yol app/ dışına çıkamaz.
function resolveStatic(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const file = normalize(join(APP_DIR, decoded));
  if (!file.startsWith(APP_DIR + sep) || !MIME[extname(file).toLowerCase()]) return null;
  try {
    return statSync(file).isFile() ? file : null;
  } catch {
    return null;
  }
}

function sendFile(req, res, file, status = 200) {
  res.statusCode = status;
  res.setHeader('Content-Type', MIME[extname(file).toLowerCase()]);
  // assets/ altındaki dosyaların adı her build'de değişir; diğerleri her seferinde kontrol edilir.
  res.setHeader(
    'Cache-Control',
    file.startsWith(join(APP_DIR, 'assets') + sep)
      ? 'public, max-age=31536000, immutable'
      : 'no-cache'
  );
  if (req.method === 'HEAD') return res.end();
  // Dosya okunamazsa (ör. güncelleme yarıda kaldı ve app klasörü eksik) süreç çökmez, 503 döner.
  // Hata yakalanmazsa Node kapanıyor ve IIS her istekte 502 veriyordu (7 Aralık).
  createReadStream(file)
    .on('error', (err) => {
      log('error', `dosya okunamadı: ${file} (${err.code || err.message})`);
      if (!res.headersSent) {
        res.statusCode = 503;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
      }
      res.end('Portal güncelleniyor, lütfen birkaç dakika sonra tekrar deneyiniz.');
    })
    .pipe(res);
}

function serveApp(req, res) {
  const pathname = (req.url || '/').split('?')[0];
  if (pathname.startsWith('/api/')) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Bilinmeyen uç.' } }));
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405;
    return res.end();
  }
  const file = resolveStatic(pathname);
  if (file) return sendFile(req, res, file);
  // Temiz adresler (/panel/faturalar): sayfayı React Router açar. Dosya isteğiyse 404.
  if (extname(pathname)) {
    res.statusCode = 404;
    return res.end();
  }
  return sendFile(req, res, join(APP_DIR, 'index.html'));
}

// Fatura PDF'leri (Saed Bey'in aktarımı): varsayılan site klasöründeki Faturalar\pathPDF.
const INVOICE_DIR = env.PORTAL_INVOICE_DIR || join(ROOT, 'Faturalar', 'pathPDF');

const erp = createErpHandler(env, {
  server: true,
  invoiceDir: INVOICE_DIR,
  // Giriş kaydı (girisler-YYYY-AA.csv) Node loglarının yanında
  accessLogDir: join(ROOT, 'logs'),
  logger: { warn: (msg) => log('warn', msg) },
});

// Bütün yanıtlara eklenir: portal başka bir sitenin içinde (iframe) açılamaz, tarayıcı dosya türünü
// tahmin etmez, portal adresleri başka sitelere gönderilmez. HSTS, HTTPS açılınca eklenmelidir.
const SECURITY_HEADERS = {
  'Content-Security-Policy': "frame-ancestors 'none'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
};

const server = createServer((req, res) => {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
  erp(req, res, () => serveApp(req, res)).catch((err) => {
    log('error', `${req.url}: ${err.message}`);
    if (!res.headersSent) res.statusCode = 500;
    res.end();
  });
});

// IIS, dinlenecek portu HTTP_PLATFORM_PORT ile verir; elle çalıştırırken PORT veya 3000.
const port = Number(env.HTTP_PLATFORM_PORT || env.PORT || 3000);
server.listen(port, '127.0.0.1', () => log('info', `Portal sunucusu açık: 127.0.0.1:${port}`));
