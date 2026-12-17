// ERP ara katmanı. Build'e ve tarayıcıya girmez; iki yerde çalışır:
// - npm run dev: Vite eklentisi olarak (erpDevProxy).
// - Portal sunucusu (IIS): server/portal-server.js içinden (createErpHandler). Fastify backend
//   hazır olana kadar geçici çözümdür (Saed Bey, 26 Kasım: 8080'deki dev sunucusu IIS'e taşınsın).
//
// Amaç: ERP servislerini portal ekranlarıyla kullanmak ve yanıtları API sözleşmesine çevirmek.
// Buradaki eşlemeler ve oturum akışı, backend'i yazacak kişi için örnektir.
//
// Güvenlik:
// - Anahtar ve ERP adresi yalnızca .env.development.local (dev) veya portal.env (sunucu) içinde durur
//   (VITE_ öneki yok, git dışı).
// - ERP token'ı tarayıcıya verilmez; ara katmanın belleğinde durur, tarayıcıya yalnızca HttpOnly cookie gider.
// - Firma, istekten değil oturumdan alınır (oturum yoksa ve giriş canlı değilse .env'deki deneme firmasından).
// - Yalnızca aşağıda tanımlı uçlar çağrılabilir (dosyalar dahil); SMS/e-posta gönderen servisler çağrılamaz.
// - Dev'de yalnızca aynı bilgisayardan gelen isteklere yanıt verir (ERP_DEV_SHARE=true değilse).
//   Ham /__erp uçları yalnızca dev'de ve yalnızca yerelden açıktır.

import { Buffer } from 'node:buffer';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  ALERT_FILE_KEYS,
  alertFileIdPattern,
  applicationFiles,
  atikSuCodes,
  electricityMismatches,
  findLogoInvoice,
  hasAnnouncementFile,
  hasEvselAtikFile,
  kanalIzinBelgeEvrakId,
  hasKatiAtikFile,
  isApprovedKatiAtik,
  hasNoticeFile,
  isKaziFormReady,
  KATI_ATIK_FIELDS,
  kaziFormOf,
  logoInvoices,
  mapAlerts,
  mapAnnouncements,
  mapApplications,
  mapApplicationTypes,
  mapConsumption,
  erpQueryDay,
  mapEvselAtik,
  mapHesapHareketleri,
  mapTuketimRaporu,
  mapKanalIzinleri,
  mapFirmProfile,
  mapIsgaliye,
  mapKatiAtik,
  mapKep,
  mapMessages,
  mapSanayiciProfile,
  sanayiciRecords,
  unmappedConsumptionCodes,
  withKaziForms,
  withLogoInvoices,
  mergeLogoBodies,
} from '../src/services/erpMappers.js';
import { loadInvoices, loadKavaleto, sendInvoicePdf, sendKavaletoPdf } from './invoiceFolder.js';
import { GIRIS, createAccessLog, readAccessLog, summarizeLogins } from './accessLog.js';
import { rangeError } from '../src/utils/dateRange.js';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const COOKIE = 'portal_dev_sid';

// Doğrulama kodunun geçerlilik süresi; dizi kademeli süreye izin verir (n. kod n. değer, sonrakiler
// son değer). Her kod 5 dk: e-posta geç gelince 3 dk'lık ilk kodun süresi doluyordu (9 Aralık,
// Saed Bey "en az 5 dk"). Yeni kod ancak geçerli kodun süresi dolunca istenebilir.
// Önceki kurallar: ilk kod 3 dk + sonrakiler 5 dk (2 Aralık); bekleme 1/3/5 dk, kod 5 dk.
const OTP_STEPS_SEC = [300];
const otpSec = (sendCount) => OTP_STEPS_SEC[Math.min(sendCount - 1, OTP_STEPS_SEC.length - 1)];
const PENDING_TTL_MS = 15 * 60 * 1000;

// Deneme sınırları. Bir kod en fazla 5 kez denenir, sonra yeni kod istenir. Giriş (şifre) ve kod
// denemeleri vergi numarasına göre de sayılır; yeniden giriş yapmak sayacı sıfırlamaz, başarılı giriş
// sıfırlar. Vergi numarasını bilen biri firmayı uzun süre kilitleyemesin diye süre kısadır.
// Sayaçlar bellektedir, sunucu yeniden başlayınca sıfırlanır.
//
// IP sınırı: tek bir adresten çok sayıda vergi numarası/şifre denenmesini engeller. Yalnızca
// başarısız girişler (yanlış vergi no veya şifre) sayılır: OSB'nin firmalara verdiği internet tek dış
// IP'den çıkıyorsa yüzlerce firma aynı adresten girer, doğru girişler sayılsaydı birbirlerini
// kilitlerlerdi (6 Aralık). Sınır dolunca o adresten bütün girişler süre bitene kadar durur. Yanlış
// şifrede ERP kod göndermediği için sayılmayan doğru girişler SMS/e-posta yağdırmaya da yaramaz.
// Varsayılan kapalıdır, PORTAL_IP_LIMIT=true ile açılır (6 Aralık: canlıya almadan önce karar verilecek).
// OSB'nin ortak dış IP'leri PORTAL_IP_LIMIT_EXEMPT ile muaf tutulur (canlıya alma günü herkes ilk kez
// girerken yanlış şifreler o adresi kilitlemesin); vergi numarası sınırı onlar için de geçerlidir.
// Kod doğrulamaya IP sınırı konmadı; o adıma yalnızca doğru şifreyle geçilir.
const MAX_CODE_ATTEMPTS = 5;
const ATTEMPT_LIMITS = {
  login: { max: 10, windowMs: 5 * 60 * 1000 },
  code: { max: 10, windowMs: 5 * 60 * 1000 },
  ipLoginFail: { max: 20, windowMs: 15 * 60 * 1000 },
  // Şifremi unuttum: aynı firmaya 15 dakikada en fazla 3 kod e-postası, 5 yenileme denemesi.
  // IP sınırı açıksa bir adres 15 dakikada en fazla 10 kod isteyebilir (farklı vergi numaraları).
  forgot: { max: 3, windowMs: 15 * 60 * 1000 },
  reset: { max: 5, windowMs: 15 * 60 * 1000 },
  ipForgot: { max: 10, windowMs: 15 * 60 * 1000 },
  // Şifre değiştirme: oturum başına değil firma başına 15 dakikada 5 deneme (mevcut şifre tahmini).
  changePassword: { max: 5, windowMs: 15 * 60 * 1000 },
};

// "<tür>:<vergiNo veya IP>" -> { count, until, logged }
const attempts = new Map();

// Sayacın bu penceredeki kaydı (süresi dolduysa yenisi açılır).
function attemptEntry(kind, id) {
  const key = `${kind}:${id}`;
  const { windowMs } = ATTEMPT_LIMITS[kind];
  const now = Date.now();
  const entry = attempts.get(key);
  if (entry && now < entry.until) return entry;
  const created = { count: 0, until: now + windowMs, logged: false };
  attempts.set(key, created);
  setTimeout(() => {
    if (attempts.get(key) === created) attempts.delete(key);
  }, windowMs).unref();
  return created;
}

// Sınır dolduysa kalan süreyi (sn), dolmadıysa 0 döner; saymaz. label yalnızca log içindir.
function blockedFor(ctx, kind, id, label) {
  const entry = attemptEntry(kind, id);
  if (entry.count < ATTEMPT_LIMITS[kind].max) return 0;
  if (!entry.logged) ctx.log(`deneme sınırı doldu (${kind}): ${label}`);
  entry.logged = true;
  return Math.ceil((entry.until - Date.now()) / 1000);
}

// Denemeyi sayar. Sınır dolduysa kalan süreyi (sn), dolmadıysa 0 döner. ERP çağrısından önce
// çağrılır; aynı anda gönderilen istekler de sayılır.
function takeAttempt(ctx, kind, id, label) {
  const waitSec = blockedFor(ctx, kind, id, label);
  if (!waitSec) attemptEntry(kind, id).count += 1;
  return waitSec;
}

// Sonucu belli olan başarısız denemeyi sayar (IP sınırı).
const countFailure = (kind, id) => {
  attemptEntry(kind, id).count += 1;
};

const clearAttempts = (vergiNo, kinds = ['login', 'code']) => {
  for (const kind of kinds) attempts.delete(`${kind}:${vergiNo}`);
};

// "1.2.3.4:51234", "[2001:db8::1]:51234", "2001:db8::1" -> port ve IPv4-mapped öneki olmadan adres
const stripPort = (value) => {
  const v = value.trim();
  const bracketed = /^\[([^\]]+)\]/.exec(v);
  const ip = bracketed ? bracketed[1] : (v.match(/:/g) || []).length === 1 ? v.split(':')[0] : v;
  return ip.replace(/^::ffff:/i, '');
};

let ipSourceLogged = false;

// İstemcinin IP adresi. Sunucuda Node yalnızca 127.0.0.1'i dinler ve istekleri IIS
// (HttpPlatformHandler) iletir; IIS bağlanan adresi X-Forwarded-For'un sonuna ekler. Sondaki değer
// IIS'indir; istemcinin kendi yazdığı değerler öndedir ve kullanılmaz. Başlık hiç yoksa null döner
// ve IP sınırı uygulanmaz (herkes 127.0.0.1 görünür, tek sayaçta toplanıp herkesi kilitlerdi).
function clientIp(ctx, req) {
  const remote = req.socket.remoteAddress || '';
  if (!ctx.behindIis || !LOOPBACK.has(remote)) return stripPort(remote);
  const forwarded = String(req.headers['x-forwarded-for'] || '')
    .split(',')
    .pop()
    .trim();
  // İlk girişte bir kez loglanır: sunucuda gerçek istemci adresinin geldiği buradan doğrulanır.
  // Hep aynı adres görünürse önde bir ters proxy vardır ve sınır herkesi birlikte kilitler.
  if (!ipSourceLogged) {
    ctx.log(
      forwarded
        ? `giriş IP sınırı etkin (ilk adres: ${stripPort(forwarded)})`
        : 'X-Forwarded-For yok, giriş için IP sınırı uygulanamıyor'
    );
  }
  ipSourceLogged = true;
  return forwarded ? stripPort(forwarded) : null;
}

// Giriş kaydı için istemci adresi: IP sınırı kapalıyken de okunur, ilk adres loglanmaz.
function requestIp(ctx, req) {
  const remote = req.socket.remoteAddress || '';
  if (!ctx.behindIis || !LOOPBACK.has(remote)) return stripPort(remote);
  const forwarded = String(req.headers['x-forwarded-for'] || '')
    .split(',')
    .pop()
    .trim();
  return forwarded ? stripPort(forwarded) : null;
}

// Giriş kaydına (accessLog.js) bir satır: olay, vergi no (son 4 hane yazılır), firma, kayıt sayısı, IP.
const audit = (ctx, req, olay, info = {}) => ctx.audit(olay, { ...info, ip: requestIp(ctx, req) });

// ---- Giriş raporu ucu (ERP için, 11 Aralık) ----
// ERP'deki rapor ekranı (başlangıç/bitiş tarihi) ve ayın ilk günü OSB'ye giden e-posta veriyi
// buradan alır (Ahmet Bey: "sen datayı verirsen kalanı Saed halleder").
//   GET /api/rapor/girisler?baslangic=2026-12-15&bitis=2026-12-31
//   Authorization: Bearer <PORTAL_REPORT_KEY>
//   -> { baslangic, bitis, ozet: [{ firma, vergiNo, girisSayisi, ilkGiris, sonGiris }],
//        kayitlar: [{ tarih, olay, vergiNo, firma, kayitSayisi, ip }] }
// Anahtar portal.env'de tanımlı değilse uç kapalıdır (404). PORTAL_REPORT_IPS (virgülle) verilirse
// yalnızca o adreslerden açılır. Vergi no yalnızca son 4 hane (giriş kaydındaki gibi).
const REPORT_PATH = '/api/rapor/girisler';
const REPORT_MAX_DAYS = 366;
const sha256 = (value) => createHash('sha256').update(String(value)).digest();
const isIsoDay = (s) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s || '') &&
  !Number.isNaN(Date.parse(s)) &&
  new Date(s).toISOString().startsWith(s);

function createReportConfig(env, dir, warn) {
  const key = (env.PORTAL_REPORT_KEY || '').trim();
  if (!key || !dir) return null;
  if (key.length < 32) {
    warn('PORTAL_REPORT_KEY en az 32 karakter olmalı; giriş raporu ucu kapalı.');
    return null;
  }
  const ips = new Set(
    (env.PORTAL_REPORT_IPS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  return { dir, keyHash: sha256(key), ips };
}

async function sendAccessReport(ctx, req, res) {
  const { report } = ctx;
  const ip = requestIp(ctx, req);
  if (req.method !== 'GET') {
    return sendError(res, 405, 'METHOD_NOT_ALLOWED', 'Yalnızca GET desteklenir.');
  }
  if (report.ips.size && !report.ips.has(ip)) {
    ctx.log(`giriş raporu: izin verilmeyen adres (${ip})`);
    return sendError(res, 403, 'FORBIDDEN', 'Bu adrese kapalıdır.');
  }
  const token = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '')?.[1];
  if (!token || !timingSafeEqual(sha256(token), report.keyHash)) {
    ctx.log(`giriş raporu: geçersiz anahtar (${ip})`);
    return sendError(res, 401, 'UNAUTHENTICATED', 'Geçersiz anahtar.');
  }
  const params = new URL(req.url, 'http://localhost').searchParams;
  const baslangic = params.get('baslangic');
  const bitis = params.get('bitis');
  if (!isIsoDay(baslangic) || !isIsoDay(bitis) || baslangic > bitis) {
    return sendError(
      res,
      400,
      'BAD_RANGE',
      'baslangic ve bitis YYYY-AA-GG biçiminde olmalı; baslangic bitişten sonra olamaz.'
    );
  }
  if ((Date.parse(bitis) - Date.parse(baslangic)) / 86400000 >= REPORT_MAX_DAYS) {
    return sendError(res, 400, 'BAD_RANGE', `Aralık en çok ${REPORT_MAX_DAYS} gün olabilir.`);
  }
  const kayitlar = await readAccessLog(report.dir, baslangic, bitis);
  ctx.log(`giriş raporu verildi: ${baslangic}..${bitis}, ${kayitlar.length} satır (${ip})`);
  return sendJson(res, 200, { baslangic, bitis, ozet: summarizeLogins(kayitlar), kayitlar });
}

// sid -> { vergiNo, password?, sendCount, codeSentAt, codeAttempts?, token?, firmaId?, firmaIds?,
//          firmalar?: [{ id, isim, parseller? }], isim?, girisIsim?, expiresAt? }
// Not: Şifre yalnızca "kodu tekrar gönder" için, doğrulamaya kadar bellekte tutulur (yalnızca dev).
const sessions = new Map();

// ---- Yardımcılar ----

const sendJson = (res, status, body, headers = {}) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(body === undefined ? '' : JSON.stringify(body, null, 2));
};

const sendError = (res, status, code, message, headers) =>
  sendJson(res, status, { error: { code, message } }, headers);

const readCookie = (req, name) =>
  (req.headers.cookie || '')
    .split(';')
    .map((c) => c.trim().split('='))
    .find(([k]) => k === name)?.[1];

// PORTAL_COOKIE_SECURE=true: cookie yalnızca HTTPS ile gönderilir (http üzerinde giriş çalışmaz).
const setCookie = (ctx, sid, maxAgeSec) =>
  `${COOKIE}=${sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSec}${ctx.secureCookie ? '; Secure' : ''}`;

const readBody = (req) =>
  new Promise((resolve) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1e5) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        resolve({});
      }
    });
  });

// ---- ERP çağrısı ----

// ctx.authHeader verilmişse (ör. "Bearer <token>") anahtar yerine o gönderilir; null ise hiç gönderilmez.
const authHeaderOf = (ctx) =>
  ctx.authHeader === undefined ? `Colab-Api-Key ${ctx.env.ERP_DEV_KEY}` : ctx.authHeader;

async function callErp(ctx, path, { method = 'GET', body, timeoutMs = 15000 } = {}) {
  const { env } = ctx;
  const auth = authHeaderOf(ctx);
  const response = await fetch(new URL(path, env.ERP_DEV_URL), {
    method,
    headers: {
      ...(auth ? { Authorization: auth } : {}),
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await response.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = { yanitMetni: text.slice(0, 2000) };
  }
  return { status: response.status, body: parsed };
}

const fetchErpFile = (ctx, path) =>
  fetch(new URL(path, ctx.env.ERP_DEV_URL), {
    headers: authHeaderOf(ctx) ? { Authorization: authHeaderOf(ctx) } : {},
    signal: AbortSignal.timeout(30000),
  });

async function sendErpFileResponse(res, response) {
  res.statusCode = 200;
  for (const h of ['content-type', 'content-disposition', 'content-length']) {
    const v = response.headers.get(h);
    if (v) res.setHeader(h, v);
  }
  res.setHeader('Cache-Control', 'no-store');
  res.end(Buffer.from(await response.arrayBuffer()));
}

// ERP'den dosya (PDF, görsel) alıp tarayıcıya aynen aktarır.
async function pipeErpFile(ctx, path, res) {
  const response = await fetchErpFile(ctx, path);
  if (!response.ok) {
    ctx.log(`${path} -> ERP ${response.status}`);
    return sendError(res, 502, 'ERP_ERROR', `ERP ${response.status} döndü.`);
  }
  return sendErpFileResponse(res, response);
}

class ErpStatusError extends Error {
  constructor(path, status) {
    super(`${path} -> ERP ${status}`);
    this.status = status;
  }
}

// Veri uçlarında istemciye doğrudan dönülecek hata (ör. geçersiz tarih aralığı).
class RequestError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// JSON döndüren ERP ucu; 4xx/5xx'te hata fırlatır.
async function getErpJson(ctx, path) {
  const { status, body } = await callErp(ctx, path);
  if (status >= 400) throw new ErpStatusError(path, status);
  return body;
}

// Sayfalı ERP listesini ({ total, limit, offset, data }) bütün kayıtlarıyla, aynı yanıt biçiminde döner.
// İlk istek parametresizdir. Yalnızca ilk sayfa doluysa ve `total` daha fazlasını gösteriyorsa kalanlar
// limit/offset ile alınır; sayfalı olmayan serviste ek istek yapılmaz. Servis offset'i yok sayıp aynı
// kayıtları dönerse durulur ve eksik sayı loga yazılır.
// Takip servislerinde (borç, teminat, DBS) kullanılmaz: onlarda yalnızca en son liste geçerlidir.
const MAX_LIST_PAGES = 20;
const recordKey = (k) => k.id ?? k.duyuru_no ?? JSON.stringify(k);

async function getErpList(ctx, path) {
  const first = await getErpJson(ctx, path);
  const data = [...(first.data || [])];
  const total = Number(first.total) || 0;
  const limit = Number(first.limit) || data.length;
  if (!total && data.length && data.length % 50 === 0) {
    ctx.log(`${path}: tam ${data.length} kayıt geldi, total yok; liste kesilmiş olabilir`);
  }
  if (!data.length || data.length < limit || data.length >= total) return first;

  const seen = new Set(data.map(recordKey));
  let offset = data.length;
  for (let page = 1; data.length < total && page < MAX_LIST_PAGES; page++) {
    const next = (await getErpJson(ctx, `${path}?limit=${limit}&offset=${offset}`)).data || [];
    const fresh = next.filter((k) => !seen.has(recordKey(k)));
    if (!fresh.length) break;
    for (const k of fresh) seen.add(recordKey(k));
    data.push(...fresh);
    offset += next.length;
  }
  if (data.length < total) ctx.log(`${path}: ${total} kaydın ${data.length} tanesi alınabildi`);
  return { ...first, data };
}

// ---- Uyarılar ve işgaliye ----
// ERP yanıtlarının sözleşmeye çevrilmesi src/services/erpMappers.js içindedir.

const ALERT_SOURCES = {
  isg: {
    list: (firmaId) => `/api/v1/isgaliye/${firmaId}`,
    file: (id, n) => `/api/v1/isgaliye-dosya/${id}/${n}`,
  },
  et: {
    list: (firmaId) => `/api/v1/eksik-teminat/${firmaId}`,
    file: (id, n) => `/api/v1/eksik-teminat-dosya/${id}/${n}`,
  },
  // Dosya adresi servisin verdiği indir_url ile aynıdır (30 Kasım: ?slot= eklendi).
  borc: {
    list: (firmaId) => `/api/v1/gecmis-borc/${firmaId}`,
    file: (id, n) => `/api/v1/gecmis-borc-dosya/${id}?slot=${n}`,
  },
  dbs: {
    list: (firmaId) => `/api/v1/eksik-dbs/${firmaId}`,
    file: (id, n) => `/api/v1/eksik-dbs-dosya/${id}/${n}`,
  },
};

// Başvurular (Başvuru & Evrak Takip). Evrak ekleme (POST) 28 Kasım'da hazır (Saed Bey).
const EVRAK = {
  list: (firmaId) => `/api/v1/evrak/${firmaId}`,
  file: (evrakId, detayId) => `/api/v1/evrak-dosya/${evrakId}/${detayId}`,
  create: '/api/v1/evrak',
};

// ---- Evrak gönderimi: POST /api/applications ----
// Tarayıcıdan multipart (turId, konu, detay, files[]) gelir; kurallar yeniden denetlenir ve
// ERP'ye firma oturumdan alınarak iletilir. Kurallar ön yüzdekiyle aynıdır (Basvurular.jsx).
// ERP'de gerçek kayıt açtığı için yalnızca ERP_SUBMIT_FIRMS'teki vergi numaralarına açıktır
// (portal.env, virgülle ayrılmış; "*" herkese açar). Tanımlı değilse gönderim kapalıdır.
const SUBMIT = {
  maxFiles: 10,
  maxFileSize: 5 * 1024 * 1024,
  konu: [3, 200],
  detay: [10, 4000],
};
const MAX_SUBMIT_BODY = SUBMIT.maxFiles * SUBMIT.maxFileSize + 1024 * 1024;

// Uzantıyla birlikte dosyanın ilk baytları da kontrol edilir (adı değiştirilmiş dosyalar için).
const PDF = [0x25, 0x50, 0x44, 0x46];
const JPEG = [0xff, 0xd8, 0xff];
const PNG = [0x89, 0x50, 0x4e, 0x47];
const FILE_SIGNATURES = { pdf: PDF, jpg: JPEG, jpeg: JPEG, png: PNG };

const submitAllowed = (env, vergiNo) => {
  const list = (env.ERP_SUBMIT_FIRMS || '').split(',').map((s) => s.trim());
  return list.includes('*') || (Boolean(vergiNo) && list.includes(vergiNo));
};

const readRawBody = (req, limit) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        req.destroy();
        reject(new Error('BODY_TOO_LARGE'));
      } else {
        chunks.push(chunk);
      }
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });

const istanbulToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date());

// Hata varsa kullanıcıya gösterilecek mesajı, yoksa null döner.
async function checkSubmitFile(file) {
  if (typeof file === 'string') return 'Dosya okunamadı.';
  const ext = file.name.split('.').pop().toLowerCase();
  const signature = FILE_SIGNATURES[ext];
  if (!signature) return `${file.name}: Yalnızca PDF, JPEG ve PNG dosyaları yüklenebilir.`;
  if (file.size === 0) return `${file.name}: Dosya boş.`;
  if (file.size > SUBMIT.maxFileSize) return `${file.name}: Dosya boyutu 5 MB'ı aşamaz.`;
  const head = new Uint8Array(await file.slice(0, signature.length).arrayBuffer());
  if (!signature.every((b, i) => head[i] === b)) {
    return `${file.name}: Dosya içeriği uzantısıyla uyuşmuyor.`;
  }
  return null;
}

async function submitApplication(ctx, firm, req, res) {
  if (!submitAllowed(ctx.env, firm.vergiNo)) {
    return sendError(res, 403, 'SUBMIT_CLOSED', 'Başvuru gönderimi henüz açılmadı.');
  }
  if (!firmaIdFor(ctx, firm, 'evrak')) {
    return sendError(res, 401, 'UNAUTHENTICATED', 'Oturum bulunamadı.');
  }
  const contentType = req.headers['content-type'] || '';
  if (!contentType.startsWith('multipart/form-data')) {
    return sendError(res, 415, 'BAD_FORM', 'Form biçimi geçersiz.');
  }
  if (Number(req.headers['content-length'] || 0) > MAX_SUBMIT_BODY) {
    return sendError(res, 413, 'TOO_LARGE', 'Dosyaların toplam boyutu çok büyük.');
  }

  let form;
  try {
    const body = await readRawBody(req, MAX_SUBMIT_BODY);
    form = await new Response(body, { headers: { 'content-type': contentType } }).formData();
  } catch (err) {
    if (err.message === 'BODY_TOO_LARGE') {
      return sendError(res, 413, 'TOO_LARGE', 'Dosyaların toplam boyutu çok büyük.');
    }
    return sendError(res, 400, 'BAD_FORM', 'Form okunamadı.');
  }

  // Birden fazla parsel varsa başvuru formda seçilen parselin kaydına açılır; yalnızca oturumdaki
  // kayıtlardan biri kabul edilir (10 Aralık). Seçilmezse seçili kayıt.
  const istenen = String(form.get('firmaId') || '');
  const kayit = istenen ? recordsOf(ctx, firm).find(({ firm: f }) => String(f.firmaId) === istenen) : null;
  if (istenen && !kayit) return sendError(res, 403, 'FORBIDDEN', 'Bu parsel için başvuru yapılamaz.');
  const firmaId = firmaIdFor(ctx, kayit ? kayit.firm : firm, 'evrak');
  const turId = String(form.get('turId') || '');
  const konu = String(form.get('konu') || '').trim();
  const detay = String(form.get('detay') || '').trim();
  const files = form.getAll('files[]');
  const errors = [];
  const inRange = (text, [min, max]) => text.length >= min && text.length <= max;
  if (!inRange(konu, SUBMIT.konu)) errors.push('Konu 3-200 karakter olmalıdır.');
  if (!inRange(detay, SUBMIT.detay)) errors.push('Açıklama 10-4000 karakter olmalıdır.');
  if (!files.length) errors.push('En az bir dosya ekleyiniz.');
  if (files.length > SUBMIT.maxFiles)
    errors.push(`En fazla ${SUBMIT.maxFiles} dosya yüklenebilir.`);
  for (const file of files.slice(0, SUBMIT.maxFiles)) {
    const fileError = await checkSubmitFile(file);
    if (fileError) errors.push(fileError);
  }
  // Tür, portalde gösterilen evrak tiplerinden biri olmalı.
  const types = mapApplicationTypes(await getErpJson(ctx, '/api/v1/evrak-tipler')).data;
  if (!types.some((t) => String(t.id) === turId)) errors.push('Başvuru türü geçersiz.');
  if (errors.length) return sendError(res, 400, 'VALIDATION', errors.join(' '));

  const out = new FormData();
  out.append('firma_id', String(firmaId));
  out.append('id_evrak_tipi', turId);
  out.append('evrak_tarihi', istanbulToday());
  out.append('konu', konu);
  out.append('detay', detay);
  for (const file of files) out.append('files[]', file, file.name);

  const auth = authHeaderOf(ctx);
  const response = await fetch(new URL(EVRAK.create, ctx.env.ERP_DEV_URL), {
    method: 'POST',
    headers: { ...(auth ? { Authorization: auth } : {}), Accept: 'application/json' },
    body: out,
    signal: AbortSignal.timeout(60000),
  });
  const text = await response.text();
  let result;
  try {
    result = JSON.parse(text) || {};
  } catch {
    result = {};
  }
  if (!response.ok || !result.id) {
    const detail = result.message || result.error?.message || text.slice(0, 300);
    ctx.log(`evrak POST (firma ${firmaId}) -> ERP ${response.status}: ${detail}`);
    return sendError(res, 502, 'ERP_ERROR', "Başvuru ERP'ye iletilemedi. Lütfen tekrar deneyiniz.");
  }
  ctx.log(`evrak POST (firma ${firmaId}) -> evrak ${result.id}, ${files.length} dosya`);
  return sendJson(res, 201, { id: result.id, evrakNo: String(result.evrak_no ?? result.id) });
}

// Duyurular: ana sayfadaki "Duyurular ve Uyarılar" paneli (28 Kasım).
const DUYURU = {
  list: (firmaId) => `/api/v1/duyurular/${firmaId}`,
  file: (id, firmaId) => `/api/v1/duyurular-dosya/${id}?firma_id=${encodeURIComponent(firmaId)}`,
};

// Duyurular bütün parsellerden toplanır; aynı duyuru birden fazla kayda gelirse bir kez gösterilir.
async function loadDashboard(ctx, firm) {
  const lists = await Promise.all(
    recordsOf(ctx, firm).map(async ({ firm: f }) => {
      const firmaId = firmaIdFor(ctx, f, 'evrak');
      return firmaId ? (await getErpList(ctx, DUYURU.list(firmaId))).data || [] : [];
    })
  );
  const tekil = [...new Map(lists.flat().map((d) => [String(d.duyuru_no), d])).values()];
  return mapAnnouncements({ data: tekil });
}

// Duyuru eki, yalnızca firmanın (herhangi bir parselinin) duyuru listesinde varsa indirilir.
async function sendAnnouncementFile(ctx, firm, id, res) {
  const firmaId = await recordWith(ctx, firm, 'evrak', async (fid) =>
    hasAnnouncementFile(await getErpList(ctx, DUYURU.list(fid)), id)
  );
  if (!firmaId) return sendError(res, 404, 'NOT_FOUND', 'Dosya bulunamadı.');
  return pipeErpFile(ctx, DUYURU.file(id, firmaId), res);
}

// Evsel atık toplama kayıtları ve irsaliyeleri (1 Aralık).
const EVSEL_ATIK = {
  list: (firmaId) => `/api/v1/evsel-atik-toplama/${firmaId}`,
  form: (id, firmaId) =>
    `/api/v1/evsel-atik-toplama-form/${id}?firma_id=${encodeURIComponent(firmaId)}`,
  dosya: (id, firmaId) =>
    `/api/v1/evsel-atik-toplama-dosya/${id}?firma_id=${encodeURIComponent(firmaId)}`,
};

async function loadEvselAtik(ctx, firm) {
  return eachRecord(ctx, firm, 'evrak', async (firmaId) =>
    mapEvselAtik((await getErpList(ctx, EVSEL_ATIK.list(firmaId))).data).data
  );
}

// Form veya ek (tur: 'form' | 'dosya'), yalnızca firmanın portalde gösterilen kaydına aitse indirilir.
async function sendEvselAtikFile(ctx, firm, id, tur, res) {
  const firmaId = await recordWith(ctx, firm, 'evrak', async (fid) =>
    hasEvselAtikFile((await getErpList(ctx, EVSEL_ATIK.list(fid))).data, id, tur)
  );
  if (!firmaId) return sendError(res, 404, 'NOT_FOUND', 'Dosya bulunamadı.');
  return pipeErpFile(ctx, EVSEL_ATIK[tur](id, firmaId), res);
}

// Kanal bağlantı ve deşarj izin formları (5 Aralık, Saed Bey; alanlar erpMappers.js'te).
const KANAL_IZIN = {
  list: (firmaId) => `/api/v1/desarj-formlari/${encodeURIComponent(firmaId)}`,
  // ERP'nin imzasız formu; portalde kullanılmıyor (imzalı belge evrak dosyasından gelir)
  form: (id, firmaId) => `/api/v1/desarj-formu/${encodeURIComponent(firmaId)}/${id}`,
};

// Belgeler, izin kaydının bağlı olduğu evrakın evrak takipte görünen dosyalarıdır (erpMappers.js);
// bu yüzden firmanın evrak listesi de okunur ve dosya evrak dosyası ucundan verilir.
async function loadKanalIzinData(ctx, firmaId) {
  const [{ data: records = [] }, { data: evraklar = [] }] = await Promise.all([
    getErpList(ctx, KANAL_IZIN.list(firmaId)),
    getErpList(ctx, EVRAK.list(firmaId)),
  ]);
  return { records, evraklar };
}

async function loadKanalIzinleri(ctx, firm) {
  return eachRecord(ctx, firm, 'evrak', async (firmaId) => {
    const { records, evraklar } = await loadKanalIzinData(ctx, firmaId);
    return mapKanalIzinleri(records, evraklar).data;
  });
}

// Ana sayfa uyarıları için aynı liste, belgesiz: evrak listeleri okunmaz (her parsel için bir istek
// az). Kayıtlardan biri okunamazsa hata döner; eksik listeyle "uyarı yok" denmez.
async function loadKanalIzinUyarilari(ctx, firm) {
  return eachRecord(ctx, firm, 'evrak', async (firmaId) => {
    const { data: records = [] } = await getErpList(ctx, KANAL_IZIN.list(firmaId));
    // eslint-disable-next-line no-unused-vars
    return mapKanalIzinleri(records).data.map(({ belgeler, ...k }) => k);
  });
}

async function sendKanalIzinBelge(ctx, firm, id, detayId, res) {
  let evrakId = null;
  await recordWith(ctx, firm, 'evrak', async (firmaId) => {
    const { records, evraklar } = await loadKanalIzinData(ctx, firmaId);
    evrakId = kanalIzinBelgeEvrakId(records, evraklar, id, detayId);
    return evrakId != null;
  });
  if (evrakId == null) return sendError(res, 404, 'NOT_FOUND', 'Dosya bulunamadı.');
  return pipeErpFile(ctx, EVRAK.file(evrakId, detayId), res);
}

// Katı atık (çöp toplama) kayıtları (1 Aralık; alanlar 2 Aralık'ta görüldü, bkz. erpMappers.js).
const KATI_ATIK = {
  list: (firmaId) => `/api/v1/cop-takipleri/${firmaId}`,
  file: (id, slot, firmaId) =>
    `/api/v1/cop-takipleri-dosya/${id}/${slot}?firma_id=${encodeURIComponent(firmaId)}`,
};

async function loadKatiAtik(ctx, firm) {
  return eachRecord(ctx, firm, 'evrak', async (firmaId) =>
    loadKatiAtikOf(ctx, (await getErpList(ctx, KATI_ATIK.list(firmaId))).data || [])
  );
}

function loadKatiAtikOf(ctx, records) {
  // Servis değişirse fark edilsin diye: yalnızca alan adları ve durum metinleri yazılır.
  const [first] = records;
  const missing = first ? KATI_ATIK_FIELDS.filter((f) => !(f in first)) : [];
  if (missing.length) {
    ctx.log(
      `cop-takipleri: beklenen alanlar yok: ${missing.join(', ')} | gelen alanlar: ${Object.keys(first).join(', ')}`
    );
  }
  const hidden = records.filter((k) => !isApprovedKatiAtik(k));
  if (hidden.length) {
    const counts = {};
    for (const k of hidden) counts[k.durum_text] = (counts[k.durum_text] || 0) + 1;
    ctx.log(`cop-takipleri: onaysız kayıtlar gösterilmedi: ${JSON.stringify(counts)}`);
  }
  return mapKatiAtik(records).data;
}

// Dosya, yalnızca oturumdaki firmanın kaydına aitse indirilir.
async function sendKatiAtikFile(ctx, firm, id, slot, res) {
  const firmaId = await recordWith(ctx, firm, 'evrak', async (fid) =>
    hasKatiAtikFile((await getErpList(ctx, KATI_ATIK.list(fid))).data, id, slot)
  );
  if (!firmaId) return sendError(res, 404, 'NOT_FOUND', 'Dosya bulunamadı.');
  return pipeErpFile(ctx, KATI_ATIK.file(id, slot, firmaId), res);
}

// ---- Tüketim: Logo fatura verisi ERP üzerinden (Saed Bey, 2 Aralık) ----
// Portal Logo'yu doğrudan çağırmaz, Logo anahtarı portalde yoktur. ERP son 2 yılı verir; eşleme
// son 12 ayı alır (src/services/erpMappers.js, mapConsumption).
const FATURA_RAPOR = (firmaId) => `/api/v1/fatura-rapor/${firmaId}`;
const loggedConsumptionCodes = new Set();

// Tüketim grafiği ve Yıllık Tüketim Raporu aynı yanıtı kullanır.
async function loadFaturaRapor(ctx, firmaId) {
  const body = await getErpJson(ctx, FATURA_RAPOR(firmaId));
  // Servis biçimi değişirse fark edilsin diye yalnızca alan adları ve hizmet kodları yazılır.
  const [first] = logoInvoices(body);
  if (!first && body && typeof body === 'object' && !Array.isArray(body)) {
    ctx.log(
      `fatura-rapor: fatura listesi bulunamadı | gelen alanlar: ${Object.keys(body).join(', ')}`
    );
  }
  const logNew = (codes, text) => {
    const yeni = codes.filter((k) => !loggedConsumptionCodes.has(`${text}:${k}`));
    if (!yeni.length) return;
    yeni.forEach((k) => loggedConsumptionCodes.add(`${text}:${k}`));
    ctx.log(`fatura-rapor: ${text}: ${yeni.join(', ')}`);
  };
  logNew(unmappedConsumptionCodes(body), 'tüketime sayılmayan hizmet kodları');
  logNew(atikSuCodes(body), 'atık su kalemleri (kod, birim)');
  logNew(electricityMismatches(body), 'aktif enerji ile iletim miktarı farklı faturalar');
  return body;
}

async function loadConsumption(ctx, firm) {
  const firmaId = firmaIdFor(ctx, firm, 'evrak');
  if (!firmaId) return { turler: {} };
  return mapConsumption(await loadFaturaRapor(ctx, firmaId));
}

// Yıllık Tüketim Raporu: seçili parselin son 12 ayı, tesisat başına miktar ve bedel (16 Aralık).
async function loadTuketimRaporu(ctx, firm) {
  const firmaId = firmaIdFor(ctx, firm, 'evrak');
  if (!firmaId) return { cariKod: null, aylar: [], tesisatlar: [] };
  return mapTuketimRaporu(await loadFaturaRapor(ctx, firmaId));
}

// ---- Hesap Hareketleri: cari ekstre (Gökhan Bey'in servisi, ERP üzerinden; 15 Aralık) ----
// Seçili firma kaydının (parsel) carisi; tarihler ekrandan YYYY-AA-GG gelir, servise GG.AA.YYYY gider.
// Aralık en çok 12 ay (Ahmet Bey, 15 Aralık); ekran da aynı kuralı uygular (utils/dateRange.js).
const CARI_EKSTRE = (firmaId, baslangic, bitis) =>
  `/api/v1/cari-ekstre/${firmaId}?baslangic=${erpQueryDay(baslangic)}&bitis=${erpQueryDay(bitis)}`;
const HESAP_MAX_MONTHS = 12;
let loggedEkstreFields = false;

async function loadHesapHareketleri(ctx, firm, params) {
  const baslangic = params.get('baslangic');
  const bitis = params.get('bitis');
  const error = rangeError(baslangic, bitis, HESAP_MAX_MONTHS);
  if (error) throw new RequestError(400, 'BAD_RANGE', error);
  const firmaId = firmaIdFor(ctx, firm, 'evrak');
  if (!firmaId) return { baslangic, bitis, cariKod: null, satirlar: [] };
  const path = CARI_EKSTRE(firmaId, baslangic, bitis);
  const body = await getErpJson(ctx, path);
  if (body?.success === false) {
    ctx.log(`${path}: success false (${body.message || 'mesaj yok'})`);
    throw new RequestError(502, 'ERP_ERROR', 'Hesap hareketleri şu an alınamadı.');
  }
  // Servis biçimi değişirse fark edilsin diye yalnızca alan adları bir kez yazılır.
  const satirlar = body?.data?.satirlar;
  if (!Array.isArray(satirlar)) {
    const alanlar = Object.keys(body?.data || body || {}).join(', ');
    ctx.log(`cari-ekstre: satırlar bulunamadı | gelen alanlar: ${alanlar}`);
  } else if (!loggedEkstreFields && satirlar[0]) {
    loggedEkstreFields = true;
    ctx.log(`cari-ekstre alanları: ${Object.keys(satirlar[0]).join(', ')}`);
  }
  return { baslangic, bitis, ...mapHesapHareketleri(body) };
}

// ---- Fatura belgesi: Logo e-belgesi ERP üzerinden (Saed Bey, 3 Aralık) ----
// Klasördeki faturalar fatura-rapor ile eşleştirilir (erpMappers.matchLogoInvoices); eşleşen
// faturaya fatura no, son ödeme tarihi ve belge eklenir. Belge HTML'dir (PDF'te Türkçe karakter
// sorunu var). firma_no şimdilik hep 535 (Saed Bey, Ahmet Bey 3 Aralık); servis yanıtında gelirse o kullanılır.
const LOGO_FIRMA_NO = '535';
const EBELGE = (firmaId, faturaNo, firmaNo) =>
  `/api/v1/fatura-ebelge/${firmaId}/${encodeURIComponent(faturaNo)}?firma_no=${encodeURIComponent(firmaNo)}&format=html`;
const MAX_EBELGE_BYTES = 10 * 1024 * 1024;

// ERP'den gelen HTML portal adresinde açılır: script çalışmaz, form gönderemez, başka adrese
// bağlanamaz (CSP sandbox); yalnızca portalin kendi sayfasındaki çerçevede gösterilebilir.
// Bazı faturaların HTML'i asıl belgeyi e-fatura sunucusundan iç çerçeveyle açıyor (4 Aralık:
// "BU E-FATURAYI GÖRÜNTÜLEYEMİYORSANIZ TIKLAYINIZ" + boş çerçeve). Belgedeki https çerçeve
// adreslerinin kökenine izin verilir; o çerçeve de sandbox altında, script çalıştırmadan açılır.
const frameOrigins = (html) => {
  const origins = new Set();
  for (const [, src] of html.matchAll(/<iframe\b[^>]*?\bsrc\s*=\s*["']?(https:\/\/[^"'\s>]+)/gi)) {
    try {
      origins.add(new URL(src).origin);
    } catch {
      // geçersiz adres: izin verilmez
    }
  }
  return [...origins];
};

// printNonce: yazdırma sürümünde yalnızca portalın eklediği tek script (window.print) çalışır;
// belgenin kendi scriptleri yine engellenir.
const ebelgeHeaders = (html, printNonce) => {
  const frames = frameOrigins(html);
  return {
    'Content-Security-Policy': [
      printNonce ? 'sandbox allow-scripts allow-modals' : 'sandbox',
      "default-src 'none'",
      ...(printNonce ? [`script-src 'nonce-${printNonce}'`] : []),
      "style-src 'unsafe-inline'",
      'img-src data: https:',
      'font-src data:',
      ...(frames.length ? [`frame-src ${frames.join(' ')}`] : []),
      "frame-ancestors 'self'",
    ].join('; '),
    'X-Frame-Options': 'SAMEORIGIN',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  };
};

// GET /api/invoices: klasör listesi + eşleşen faturalarda faturaNo, sonOdeme, belge ve kalemler;
// eşleşmeyen Logo faturaları tip ILAVE satırı (İlave Faturalar sekmesi). erpMappers.withLogoInvoices
// fatura-rapor yanıt vermezse liste klasördeki haliyle döner.
// Klasördeki PDF'ler vergi numarasına göre okunduğu için bütün kayıtların faturalarını içerir; Logo
// faturaları da bütün kayıtlardan alınır, yoksa başka parselin PDF'i seçili kaydın faturasına
// bağlanıyordu (10 Aralık, 8 kayıtlı bir firma). Her fatura, belgesini almak için kendi kaydını bilir.
async function loadLogoBodies(ctx, firm) {
  const results = await Promise.all(
    recordsOf(ctx, firm).map(async ({ firm: f }) => {
      const firmaId = firmaIdFor(ctx, f, 'evrak');
      if (!firmaId) return null;
      try {
        return { firmaId, body: await getErpJson(ctx, FATURA_RAPOR(firmaId)) };
      } catch (err) {
        ctx.log(`faturalar: fatura-rapor alınamadı (firma ${firmaId}: ${err.message})`);
        return null;
      }
    })
  );
  return results.filter(Boolean);
}

async function loadInvoicesWithLogo(ctx, firm, invoiceDir) {
  const list = await loadInvoices(invoiceDir, firm.vergiNo);
  const bodies = await loadLogoBodies(ctx, firm);
  if (!bodies.length) return list;
  const { matched, data } = withLogoInvoices(
    list.data,
    mergeLogoBodies(bodies.map((b) => b.body))
  );
  if (list.data.length && !matched) ctx.log('faturalar: fatura-rapor ile eşleşen fatura yok');
  return { ...list, data };
}

// GET /api/invoices/logo/{faturaNo}/belge: yalnızca oturumdaki firmanın fatura-rapor'unda olan fatura.
// Belge alınamazsa hata da çerçevede okunabilsin diye küçük bir HTML sayfası döner. JSON hata,
// portalın genel "çerçevede gösterilmez" başlığıyla gittiği için Chrome yalnızca "refused to
// connect" gösteriyordu (4 Aralık, iç ağdan deneme). Mesajlar sabit metindir.
const sendDocError = (res, status, message) => {
  res.statusCode = status;
  for (const [name, value] of Object.entries(ebelgeHeaders(''))) res.setHeader(name, value);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(
    `<!doctype html><meta charset="utf-8"><body style="margin:0;height:90vh;display:flex;align-items:center;justify-content:center;text-align:center;font:14px system-ui,sans-serif;color:#4b5563"><p>${message}<br><small>Lütfen daha sonra tekrar deneyiniz.</small></p></body>`
  );
};

// print: ?yazdir=1, belge yeni sekmede açılınca yazdırma penceresi açılır (Saed Bey, 4 Aralık).
async function sendInvoiceDocument(ctx, firm, faturaNo, res, print = false) {
  if (!firmaIdFor(ctx, firm, 'evrak')) {
    return sendError(res, 401, 'UNAUTHENTICATED', 'Oturum bulunamadı.');
  }
  let m;
  let firmaId;
  let response;
  try {
    // Fatura, oturumdaki kayıtlardan hangisinin fatura-rapor'undaysa belge o kayıttan istenir.
    for (const b of await loadLogoBodies(ctx, firm)) {
      m = findLogoInvoice(b.body, faturaNo);
      if (m) {
        firmaId = b.firmaId;
        break;
      }
    }
    if (!m) return sendDocError(res, 404, 'Faturanın belgesi bulunamadı.');
    response = await fetchErpFile(ctx, EBELGE(firmaId, m.faturaNo, m.firmaNo || LOGO_FIRMA_NO));
  } catch (err) {
    const reason = err.name === 'TimeoutError' ? 'zaman aşımı' : err.cause?.code || err.message;
    ctx.log(`fatura-ebelge: belge alınamadı (${reason})`);
    return sendDocError(res, 502, 'Fatura belgesi şu an alınamadı.');
  }
  if (!response.ok) {
    ctx.log(`fatura-ebelge -> ERP ${response.status}`);
    return sendDocError(res, 502, 'Fatura belgesi şu an alınamadı.');
  }
  const type = response.headers.get('content-type') || '';
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > MAX_EBELGE_BYTES) return sendDocError(res, 502, 'Fatura belgesi çok büyük.');
  let html = bytes;
  let contentType = /^text\/html/i.test(type) ? type : 'text/html; charset=utf-8';
  // Servis HTML'i JSON içinde de dönebilir ({ data: "<html>..." } gibi).
  if (/json/i.test(type)) {
    const found = findHtml(JSON.parse(bytes.toString('utf8')));
    if (!found) {
      ctx.log('fatura-ebelge: JSON yanıtta HTML bulunamadı');
      return sendDocError(res, 502, 'Fatura belgesi şu an alınamadı.');
    }
    html = Buffer.from(found, 'utf8');
    contentType = 'text/html; charset=utf-8';
  }
  const nonce = print ? randomUUID().replace(/-/g, '') : null;
  if (nonce) {
    const script = `<script nonce="${nonce}">addEventListener('load',()=>setTimeout(()=>print(),300))</script>`;
    html = Buffer.concat([html, Buffer.from(script, 'utf8')]);
  }
  res.statusCode = 200;
  for (const [name, value] of Object.entries(ebelgeHeaders(html.toString('utf8'), nonce))) {
    res.setHeader(name, value);
  }
  res.setHeader('Content-Type', contentType);
  res.end(html);
}

const findHtml = (value, depth = 0) => {
  if (typeof value === 'string') return /<\s*(html|body|div|table)\b/i.test(value) ? value : null;
  if (!value || typeof value !== 'object' || depth > 4) return null;
  for (const v of Object.values(value)) {
    const found = findHtml(v, depth + 1);
    if (found) return found;
  }
  return null;
};

// ---- Firma bilgisi ----
// Yeni servis firma id ile çalışır (Saed Bey, 2 Aralık: detay servisi eski portale ait ve aynı vergi
// no'lu inaktif firmaları da döndürüyor). Yeni servis yanıt vermezse veya boşsa eski servis kullanılır.
const SANAYICI = (firmaId) => `/api/v1/sanayici-bilgileri/${firmaId}`;
const FIRMA_DETAY = (vergiNo) => `/api/v1/sanayici-panel/sanayici/${vergiNo}/detay`;

async function loadFirmProfile(ctx, firm) {
  const firmaId = firmaIdFor(ctx, firm, 'evrak');
  if (firmaId) {
    const { status, body } = await callErp(ctx, SANAYICI(firmaId));
    if (status < 400 && sanayiciRecords(body).length) return mapSanayiciProfile(body, firm.vergiNo);
    const alanlar = body && typeof body === 'object' ? Object.keys(body).join(', ') : '';
    ctx.log(
      `sanayici-bilgileri: ${status}, kayıt yok (alanlar: ${alanlar}); eski detay servisi kullanıldı`
    );
  }
  return mapFirmProfile(await getErpJson(ctx, FIRMA_DETAY(firm.vergiNo)), firm.vergiNo);
}

// Kazı formları ilgili evrakın satırında gösterilir (ayrı ekran yok, Ahmet Bey 27 Kasım).
const KAZI = {
  list: (firmaId) => `/api/v1/kazi-formlari/${firmaId}`,
  file: (id, firmaId) =>
    `/api/v1/kazi-formlari-dosya/${id}?firma_id=${encodeURIComponent(firmaId)}`,
};

async function loadApplications(ctx, firm) {
  return eachRecord(ctx, firm, 'evrak', async (id) => {
    // Kazı servisi yanıt vermezse evrak listesi yine gösterilir, yalnızca onay bilgisi eksik kalır.
    const [body, kazi] = await Promise.all([
      getErpList(ctx, EVRAK.list(id)),
      getErpList(ctx, KAZI.list(id)).catch((err) => {
        ctx.log(`kazı formları alınamadı: ${err.message}`);
        return null;
      }),
    ]);
    return withKaziForms(mapApplications(body), kazi).data;
  });
}

// Kazı formu, yalnızca oturumdaki firmanın evrakına bağlıysa ve bütün bölümler onayladıysa indirilir.
async function sendKaziForm(ctx, firm, evrakId, res) {
  let form = null;
  const firmaId = await recordWith(ctx, firm, 'evrak', async (fid) => {
    form = kaziFormOf((await getErpList(ctx, KAZI.list(fid))).data, evrakId);
    return Boolean(form && isKaziFormReady(form));
  });
  if (!firmaId) return sendError(res, 404, 'NOT_FOUND', 'Form bulunamadı.');
  return pipeErpFile(ctx, KAZI.file(form.id, firmaId), res);
}

// Dosya, yalnızca oturumdaki firmanın evrakına aitse indirilir.
async function sendApplicationFile(ctx, firm, evrakId, detayId, res) {
  let evrak = null;
  await recordWith(ctx, firm, 'evrak', async (fid) => {
    evrak = ((await getErpList(ctx, EVRAK.list(fid))).data || []).find(
      (k) => String(k.id) === evrakId
    );
    return Boolean(evrak && applicationFiles(evrak).some((f) => f.id === detayId));
  });
  if (!evrak || !applicationFiles(evrak).some((f) => f.id === detayId)) {
    return sendError(res, 404, 'NOT_FOUND', 'Dosya bulunamadı.');
  }
  const dosya = evrak.dosyalar.find((d) => String(d.detay_id) === detayId);
  // Sırayla denenir: ERP'nin verdiği indir_url, evrak id'siyle kurulan adres, gg_id ile kurulan adres.
  // Cevap (giden) dosyalarında ilk ikisi 404 döndü (26 Kasım); doğru adres netleşince sadeleşecek.
  const paths = [
    evrakFilePath(dosya.indir_url),
    EVRAK.file(evrakId, detayId),
    /^\d+$/.test(String(dosya.gg_id ?? '')) ? EVRAK.file(dosya.gg_id, detayId) : null,
  ].filter((p, i, all) => p && all.indexOf(p) === i);
  const tried = [];
  for (const path of paths) {
    const response = await fetchErpFile(ctx, path);
    if (response.ok) return sendErpFileResponse(res, response);
    tried.push(`${path} -> ${response.status}`);
  }
  // Teşhis için dosya kaydının alanları (dosya içeriği ve kişisel veri yok).
  const { detay_id, gg_id, evrak_tipi, gonderme_turu, imzali, mime, bulunamadi, indir_url } =
    dosya;
  ctx.log(
    `evrak dosyası alınamadı (evrak ${evrakId}): ${tried.join(', ')} | ${JSON.stringify({ detay_id, gg_id, evrak_tipi, gonderme_turu, imzali, mime, bulunamadi, indir_url })}`
  );
  return sendError(res, 502, 'ERP_ERROR', "Dosya ERP'den alınamadı.");
}

// ERP her dosya için indir_url verir. Cevap (giden) dosyaları başka bir evrak kaydına bağlı
// olabildiği için adres evrak id'sinden kurulamıyor (26 Kasım: kurulan adres 404 döndü).
// Yalnızca ERP'deki evrak-dosya ucunu gösteren adres kabul edilir; host yok sayılır.
// Bilgilendirmeler: KEP, SMS ve e-posta tek ERP servisinden gelir (27 Kasım).
const NOTICES = {
  list: (firmaId) => `/api/v1/kep-sms-email/${firmaId}`,
  file: (id, index, firmaId) =>
    `/api/v1/kep-sms-email-dosya/${id}/${index}?firma_id=${encodeURIComponent(firmaId)}`,
};

// Parsellerden toplanan bildirimler yine en yeni üstte.
const newestFirst = ({ data }) => ({
  data: data.sort((a, b) => String(b.tarih || '').localeCompare(String(a.tarih || ''))),
});

const loadNotices = (map) => async (ctx, firm) =>
  newestFirst(
    await eachRecord(ctx, firm, 'kep', async (id) => map(await getErpList(ctx, NOTICES.list(id))).data)
  );

// Ek, yalnızca oturumdaki firmanın gönderilmiş bir kaydına aitse indirilir.
async function sendNoticeFile(ctx, firm, id, index, res) {
  const firmaId = await recordWith(ctx, firm, 'kep', async (fid) =>
    hasNoticeFile(await getErpList(ctx, NOTICES.list(fid)), id, index)
  );
  if (!firmaId) return sendError(res, 404, 'NOT_FOUND', 'Dosya bulunamadı.');
  return pipeErpFile(ctx, NOTICES.file(id, index, firmaId), res);
}

const EVRAK_FILE_PATH = /^\/api\/v1\/evrak-dosya\/\d+\/\d+$/;
function evrakFilePath(indirUrl) {
  if (!indirUrl) return null;
  try {
    const { pathname } = new URL(indirUrl, 'http://erp.local');
    return EVRAK_FILE_PATH.test(pathname) ? pathname : null;
  } catch {
    return null;
  }
}

async function loadIsgaliye(ctx, firm) {
  const lists = await Promise.all(
    recordsOf(ctx, firm).map(async ({ firm: f, parsel }) => {
      const id = firmaIdFor(ctx, f, 'isg');
      const list = id ? (await getErpList(ctx, ALERT_SOURCES.isg.list(id))).data || [] : [];
      return list.map((k) => withRecord(mapIsgaliye(k), parsel));
    })
  );
  return { data: uniqueById(lists.flat()) };
}

// Yalnızca deneme için: ERP_DEV_TEST_FIRMA="isg=1078,et=2900" ile her kaynak ayrı bir test
// firmasından okunabilir (Saed Bey'in verdiği test id'leri). Tanımlı değilse oturumdaki firma kullanılır.
const parseTestFirms = (value) =>
  Object.fromEntries(
    (value || '')
      .split(',')
      .map((pair) => pair.split('=').map((x) => x.trim()))
      .filter(
        ([k, v]) => (ALERT_SOURCES[k] || k === 'evrak' || k === 'kep') && /^\d+$/.test(v || '')
      )
  );

const firmaIdFor = (ctx, firm, source) => ctx.testFirms[source] || firm?.firmaId || null;

const hasAlertFirm = (ctx, firm) => Boolean(firm?.firmaId || Object.keys(ctx.testFirms).length);

// Firmanın borç, teminat ve DBS takip kayıtları (uyarılar ve KEP yazıları bunlardan üretilir).
async function loadTakip(ctx, firm) {
  const listOf = async (source) => {
    const id = firmaIdFor(ctx, firm, source);
    return id ? (await getErpJson(ctx, ALERT_SOURCES[source].list(id))).data || [] : [];
  };
  const [borc, et, dbs] = await Promise.all([listOf('borc'), listOf('et'), listOf('dbs')]);
  return { borc, et, dbs };
}

// Uyarılar ve işgaliye, vergi numarasına bağlı bütün firma kayıtlarından toplanır: firma hangi kaydı
// seçmiş olursa olsun diğer kayıttaki borç ve teminat eksikliği de ana sayfada görünür (9 Aralık).
// Birden fazla kayıt varsa her uyarıya kaydın parselleri `kayitParsel` olarak eklenir.
// Kayıtlardan biri okunamazsa hata döner; eksik listeyle "uyarı yok" denmez.
const recordsOf = (ctx, firm) => {
  const firmalar = firm?.firmalar || [];
  if (firmalar.length < 2 || Object.keys(ctx.testFirms).length) return [{ firm, parsel: null }];
  return firmalar.map((f) => ({
    firm: { ...firm, firmaId: f.id },
    parsel: f.parseller?.length ? f.parseller.join(', ') : null,
  }));
};

const withRecord = (item, parsel) => (parsel ? { ...item, kayitParsel: parsel } : item);

const uniqueById = (items) => [...new Map(items.map((x) => [String(x.id), x])).values()];

// Listeler bütün parsellerden (vergi numarasına bağlı firma kayıtlarından) toplanır; seçili parsel
// yalnızca tüketim grafiklerini ve Firmam'ı belirler (10 Aralık, kullanıcı kararı:
// "bir var bir yok olmasın"). load(firmaId, kayıtFirm) kaydın listesini dizi olarak döndürür; birden
// fazla parsel varsa her öğeye `kayitParsel` eklenir. Bir kayıt okunamazsa hata döner, eksik liste
// gösterilmez.
async function eachRecord(ctx, firm, source, load) {
  const lists = await Promise.all(
    recordsOf(ctx, firm).map(async ({ firm: f, parsel }) => {
      const firmaId = firmaIdFor(ctx, f, source);
      if (!firmaId) return [];
      return (await load(firmaId, f)).map((item) => withRecord(item, parsel));
    })
  );
  return { data: uniqueById(lists.flat()) };
}

// Dosya indirmede: dosyanın ait olduğu kaydın firma id'si (test(firmaId) true dönen ilk kayıt) ya
// da null. Dosya ancak oturumdaki kayıtlardan birinin listesindeyse verilir.
async function recordWith(ctx, firm, source, test) {
  for (const { firm: f } of recordsOf(ctx, firm)) {
    const firmaId = firmaIdFor(ctx, f, source);
    if (firmaId && (await test(firmaId))) return firmaId;
  }
  return null;
}

async function loadAlerts(ctx, firm) {
  const lists = await Promise.all(
    recordsOf(ctx, firm).map(async ({ firm: f, parsel }) =>
      mapAlerts(await loadTakip(ctx, f)).data.map((alert) => withRecord(alert, parsel))
    )
  );
  return { data: uniqueById(lists.flat()) };
}

// KEP yazıları iki yerden gelir: kep-sms-email ve takip servisleri. Biri yanıt vermezse hata
// gösterilir; eksik listeyle "KEP yazısı yok" denmez.
async function loadKep(ctx, firm) {
  return newestFirst(await eachRecord(ctx, firm, 'kep', async (id, f) => {
    const [notices, takip] = await Promise.all([
      getErpList(ctx, NOTICES.list(id)),
      loadTakip(ctx, f),
    ]);
    return mapKep(notices, takip).data;
  }));
}

// Dosya, yalnızca oturumdaki vergi numarasına bağlı firma kayıtlarından birine aitse indirilir
// (uyarılar bütün kayıtlardan toplandığı için; gerçek backend'de de böyle olmalı).
async function sendAlertFile(ctx, firm, fileId, res) {
  const m = alertFileIdPattern.exec(fileId);
  if (!m) return sendError(res, 404, 'NOT_FOUND', 'Dosya bulunamadı.');
  const [, source, kayitId, n] = m;
  const src = ALERT_SOURCES[source];
  // İşgaliye listesi ekranda da bütün sayfalarıyla okunur; takip servislerinde tek istek yapılır.
  const getList = source === 'isg' ? getErpList : getErpJson;
  for (const { firm: f } of recordsOf(ctx, firm)) {
    const firmaId = firmaIdFor(ctx, f, source);
    if (!firmaId) continue;
    const list = await getList(ctx, src.list(firmaId));
    const kayit = (list.data || []).find((k) => String(k.id) === kayitId);
    const exists = kayit?.dosyalar?.some(
      (d) => String(d[ALERT_FILE_KEYS[source]]) === n && !d.bulunamadi
    );
    if (exists) return pipeErpFile(ctx, src.file(kayitId, n), res);
  }
  return sendError(res, 404, 'NOT_FOUND', 'Dosya bulunamadı.');
}

// ---- Oturum ----

const getSession = (req) => {
  const sid = readCookie(req, COOKIE);
  const session = sid && sessions.get(sid);
  if (!session) return null;
  if (session.expiresAt && Date.now() > session.expiresAt) {
    sessions.delete(sid);
    return null;
  }
  return { sid, ...session };
};

// Veri uçlarının hangi firma için çağrılacağı. Giriş canlıysa yalnızca oturumdan;
// değilse (giriş mock) .env'deki deneme firması kullanılır.
const resolveFirm = (ctx, req) => {
  const session = getSession(req);
  if (session?.token) {
    return { vergiNo: session.vergiNo, firmaId: session.firmaId, firmalar: session.firmalar || [] };
  }
  if (ctx.authLive) return null;
  return { vergiNo: ctx.env.ERP_DEV_VERGI_NO, firmaId: ctx.env.ERP_DEV_FIRMA_ID };
};

// firmalar: vergi numarasına bağlı bütün firma kayıtları (birden fazlaysa ana sayfada ve Firmam'da parsel seçimi çıkar).
const firmPayload = (s) => ({
  unvan: s.isim,
  vergiNo: s.vergiNo,
  firmaId: s.firmaId ?? null,
  firmalar: (s.firmalar || []).map((f) => ({
    id: f.id,
    isim: f.isim || s.isim,
    parseller: f.parseller || [],
  })),
});

// Birden fazla firma kaydı varsa seçicide ayırt edilebilsinler diye parseller gerekir (aynı unvanlı
// kayıtlar var). ERP listesinde `parsel` gelmeyen kayıtlar için firma bilgisi servisinden okunur;
// okunamazsa parselsiz kalır, giriş engellenmez.
async function withParcels(ctx, vergiNo, firmalar) {
  return Promise.all(
    firmalar.map(async (f) => {
      if (f.parseller?.length) return f;
      try {
        const profile = await loadFirmProfile(ctx, { vergiNo, firmaId: f.id });
        const parseller = [...new Set((profile.yerler || []).flatMap((y) => y.parseller || []))];
        return { ...f, isim: f.isim || profile.unvan || '', parseller };
      } catch (err) {
        ctx.log(`firma ${f.id} parselleri okunamadı: ${err.message}`);
        return f;
      }
    })
  );
}

// ---- Giriş uçları (/api/auth/*) ----

// ERP kodu e-postayla gönderip öyle yanıt veriyor; bazı firmalarda 15 sn'yi aştı ve kod geldiği halde
// ekranda "ERP'ye ulaşılamadı" çıktı, yeniden denemede de ERP 429 döndü (5-6 Aralık). Bu yüzden kod
// isteğinde daha uzun beklenir; süre aşılırsa null döner (kod gitmiş olabilir).
const REQUEST_CODE_TIMEOUT_MS = 60000;

// Bir vergi numarasına birden fazla firma kaydı bağlı olabilir (farklı parsel, farklı cari; 9 Aralık).
// ERP request-code yanıtında hepsini `firma_ids` ve `firmalar: [{ id, isim, parsel_ids, parsel }]`
// olarak döndürür (`parsel`: "23-4, 23-5", 9 Aralık 20:15'ten beri).
const parcelsOf = (value) =>
  [
    ...new Set(
      String(value ?? '')
        .split(',')
        .map((p) => p.replace(/^\s*p\s*:\s*/i, '').trim())
    ),
  ].filter(Boolean);

const firmsOf = (data) => {
  const named = Array.isArray(data?.firmalar)
    ? data.firmalar
        .filter((f) => f?.id != null)
        .map((f) => ({ id: f.id, isim: f.isim || '', parseller: parcelsOf(f.parsel) }))
    : [];
  const ids = [data?.firma_id, ...(Array.isArray(data?.firma_ids) ? data.firma_ids : [])];
  const extra = ids
    .filter((id) => id != null && !named.some((f) => String(f.id) === String(id)))
    .map((id) => ({ id, isim: data?.isim || '', parseller: [] }));
  return mergeFirms(named, extra);
};

// İki listeyi id'ye göre birleştirir; hiçbir kayıt düşmez (Ahmet Bey, 9 Aralık: "bir var bir yok
// olmasın"). Aynı kayıt ikisinde de varsa dolu olan ad ve parseller alınır.
function mergeFirms(...lists) {
  const byId = new Map();
  for (const f of lists.flat()) {
    const key = String(f.id);
    const prev = byId.get(key);
    byId.set(key, {
      id: prev?.id ?? f.id,
      isim: prev?.isim || f.isim || '',
      parseller: prev?.parseller?.length ? prev.parseller : f.parseller || [],
    });
  }
  return [...byId.values()];
}

// -> { status, firmalar } (status null: zaman aşımı)
async function requestCode(ctx, vergiNo, password) {
  let result;
  try {
    result = await callErp(ctx, '/api/v1/portal-auth/request-code', {
      method: 'POST',
      body: { vergi_no: vergiNo, password },
      timeoutMs: REQUEST_CODE_TIMEOUT_MS,
    });
  } catch (err) {
    if (err.name !== 'TimeoutError') throw err;
    ctx.log(
      `request-code -> ${REQUEST_CODE_TIMEOUT_MS / 1000} sn içinde yanıt yok (vergi no ...${vergiNo.slice(-4)})`
    );
    return { status: null, firmalar: [] };
  }
  const { status, body } = result;
  // Teşhis için ERP'nin durum kodu ve mesajı terminale yazılır (şifre yazılmaz).
  if (!isOk(status)) {
    const detail = body?.message || body?.error?.message || body?.data?.message || body?.yanitMetni;
    ctx.log(`request-code -> ERP ${status}${detail ? `: ${String(detail).slice(0, 300)}` : ''}`);
  }
  return { status, firmalar: isOk(status) ? firmsOf(body?.data) : [] };
}

// ERP kodu gönderemediyse uygun hatayı döner. 429: ERP aynı vergi numarasına kısa sürede yeni kod
// göndermiyor ("Yeni kod istemek için lütfen biraz bekleyin.", 26 Kasım).
const codeNotSent = (res, status) =>
  status === null
    ? sendError(
        res,
        504,
        'ERP_TIMEOUT',
        'Doğrulama kodu gönderimi gecikti. Kod e-postanıza ulaştıysa birkaç dakika sonra tekrar giriş yapınız.'
      )
    : status === 429
      ? sendError(
          res,
          429,
          'OTP_TOO_EARLY',
          'Yeni kod istemek için lütfen biraz bekleyip tekrar deneyiniz.'
        )
      : sendError(res, 502, 'ERP_ERROR', 'Kod gönderilemedi. Lütfen tekrar deneyiniz.');
const isOk = (status) => status >= 200 && status < 300;
// Yanlış şifre 401/422, kayıtsız vergi no başka bir 4xx dönebiliyor (4 Aralık). Hepsi aynı mesajı
// alır; böylece portal üzerinden hangi vergi numarasının kayıtlı olduğu anlaşılmaz.
const WRONG_CREDENTIALS = [400, 401, 403, 404, 422];

const noPending = (res) =>
  sendError(res, 401, 'NO_PENDING_LOGIN', 'Oturum süresi doldu, lütfen tekrar giriş yapınız.');

const tooManyAttempts = (res, waitSec) =>
  sendError(
    res,
    429,
    'TOO_MANY_ATTEMPTS',
    `Çok fazla deneme yapıldı. Lütfen ${Math.ceil(waitSec / 60)} dakika sonra tekrar deneyiniz.`,
    { 'Retry-After': String(waitSec) }
  );

const codeLocked = (res) =>
  sendError(
    res,
    429,
    'OTP_LOCKED',
    'Kod çok fazla kez hatalı girildi. Süre dolunca yeni kod isteyiniz.'
  );

// Şifremi unuttum (Saed Bey, 7 Aralık): POST /api/v1/portal-auth/forgot-password { vergi_no } kayıtlı
// e-postaya ve SMS ile kod gönderir, şifre değişmez; yeni kod için ERP 3 dakika bekletir (429).
// POST /api/v1/portal-auth/reset-password { vergi_no, code } kod doğruysa 200 { data: { password,
// mail_ok } } döner ve yeni şifreyi e-postayla gönderir; kod yanlışsa 422 "Doğrulama kodu geçersiz".
// Şifre değiştirme: POST /api/v1/portal-auth/change-password (giriş token'ıyla, Bearer) { current_password,
// new_password, new_password_confirmation }.
// ERP'nin durum kodu, mesajı ve yanıt alan adları loga yazılır (değerler ve şifre yazılmaz). Kod
// süresi bilinmiyor, ekranda 15 dk varsayılır.
const RESET_CODE_SEC = 15 * 60;
const MIN_PASSWORD_LENGTH = 8; // giriş formu da en az 8 karakter istiyor

async function callPasswordErp(ctx, action, body, { withBody = false } = {}) {
  let result;
  try {
    result = await callErp(ctx, `/api/v1/portal-auth/${action}`, {
      method: 'POST',
      body,
      timeoutMs: REQUEST_CODE_TIMEOUT_MS,
    });
  } catch (err) {
    if (err.name !== 'TimeoutError') throw err;
    ctx.log(`${action} -> ${REQUEST_CODE_TIMEOUT_MS / 1000} sn içinde yanıt yok`);
    return null;
  }
  const { status, body: resBody } = result;
  const detail =
    resBody?.message || resBody?.error?.message || resBody?.data?.message || resBody?.yanitMetni;
  const fields =
    resBody?.errors && typeof resBody.errors === 'object' ? Object.keys(resBody.errors) : [];
  // Yanıtın alan adları (değerleri değil) da yazılır; yeni şifrenin hangi alanda döndüğü buradan
  // anlaşılır. Şifre değerleri hiçbir zaman loga yazılmaz.
  const keysOf = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? Object.keys(o) : []);
  const shape = [...keysOf(resBody), ...keysOf(resBody?.data).map((k) => `data.${k}`)];
  ctx.log(
    `${action} -> ERP ${status}${detail ? `: ${String(detail).slice(0, 300)}` : ''}${
      fields.length ? ` (hatalı alanlar: ${fields.join(', ')})` : ''
    }${shape.length ? ` [yanıt: ${shape.join(', ')}]` : ''}`
  );
  return withBody ? result : status;
}

// reset-password yanıtındaki yeni şifre (data.password) giriş formunu doldurmak için alınır. Dönmezse
// kullanıcı şifreyi e-postadan girer.
const NEW_PASSWORD_FIELDS = ['new_password', 'yeni_sifre', 'password', 'sifre'];
const newPasswordOf = (body) =>
  [body?.data, body]
    .flatMap((o) => NEW_PASSWORD_FIELDS.map((f) => o?.[f]))
    .find((v) => typeof v === 'string' && v.length > 0) || null;

const authRoutes = {
  // { vergiNo, sifre } -> { kanal, hedef, gecerlilikSn, yeniKodSn }
  async 'POST /api/auth/login'(ctx, req, res) {
    const { vergiNo: rawVergiNo, sifre } = await readBody(req);
    const vergiNo = String(rawVergiNo ?? '');
    if (!/^\d{10,11}$/.test(vergiNo) || !sifre) {
      return sendError(res, 401, 'INVALID_CREDENTIALS', 'Vergi numarası veya şifre hatalı.');
    }
    const clientAddress = ctx.ipLimit ? clientIp(ctx, req) : null;
    const ip = clientAddress && !ctx.ipLimitExempt.has(clientAddress) ? clientAddress : null;
    const waitSec =
      (ip && blockedFor(ctx, 'ipLoginFail', ip, `IP ${ip}`)) ||
      takeAttempt(ctx, 'login', vergiNo, `vergi no ...${vergiNo.slice(-4)}`);
    if (waitSec) {
      audit(ctx, req, 'Giriş sınırı doldu', { vergiNo });
      return tooManyAttempts(res, waitSec);
    }
    const { status, firmalar } = await requestCode(ctx, vergiNo, sifre);
    // ERP yanlış vergi no veya şifrede hata döner (4 Aralık); kullanıcı doğrulama ekranına geçmez.
    // Kayıtsız vergi no ile yanlış şifre aynı hatayı almalı, hesap var/yok sızdırılmaz.
    if (WRONG_CREDENTIALS.includes(status)) {
      if (ip) countFailure('ipLoginFail', ip);
      audit(ctx, req, 'Hatalı vergi no veya şifre', { vergiNo });
      return sendError(res, 401, 'INVALID_CREDENTIALS', 'Vergi numarası veya şifre hatalı.');
    }
    if (!isOk(status)) return codeNotSent(res, status);
    const sid = randomUUID();
    sessions.set(sid, { vergiNo, password: sifre, sendCount: 1, codeSentAt: Date.now(), firmalar });
    setTimeout(() => {
      if (!sessions.get(sid)?.token) sessions.delete(sid);
    }, PENDING_TTL_MS).unref();
    // ERP kodun nereye gittiğini söylemiyor (hesap var/yok sızdırmamak için); hedef boş kalır.
    return sendJson(
      res,
      200,
      { kanal: null, hedef: null, gecerlilikSn: otpSec(1), yeniKodSn: otpSec(1) },
      { 'Set-Cookie': setCookie(ctx, sid, PENDING_TTL_MS / 1000) }
    );
  },

  // -> { kanal, hedef, gecerlilikSn, yeniKodSn } | 429 süre dolmadıysa
  async 'POST /api/auth/resend'(ctx, req, res) {
    const s = getSession(req);
    if (!s || s.token || !s.password) return noPending(res);
    if (Date.now() - s.codeSentAt < otpSec(s.sendCount) * 1000) {
      return sendError(res, 429, 'OTP_TOO_EARLY', 'Yeni kod için süre dolmadı.');
    }
    const { status, firmalar } = await requestCode(ctx, s.vergiNo, s.password);
    if (!isOk(status)) return codeNotSent(res, status);
    const sendCount = s.sendCount + 1;
    sessions.set(s.sid, {
      ...sessions.get(s.sid),
      sendCount,
      codeSentAt: Date.now(),
      codeAttempts: 0,
      ...(firmalar.length ? { firmalar } : {}),
    });
    return sendJson(res, 200, {
      kanal: null,
      hedef: null,
      gecerlilikSn: otpSec(sendCount),
      yeniKodSn: otpSec(sendCount),
    });
  },

  // { kod } -> { firma }
  async 'POST /api/auth/verify'(ctx, req, res) {
    const { kod } = await readBody(req);
    const s = getSession(req);
    if (!s || s.token) return noPending(res);
    if (Date.now() - s.codeSentAt > otpSec(s.sendCount) * 1000) {
      return sendError(res, 401, 'OTP_EXPIRED', 'Kodun süresi doldu. Lütfen yeni kod isteyiniz.');
    }
    const code = String(kod ?? '');
    if (!/^\d{6}$/.test(code)) {
      return sendError(res, 401, 'OTP_INVALID', 'Doğrulama kodu hatalı.');
    }
    const pending = sessions.get(s.sid);
    const firmaOf = () => ({ vergiNo: s.vergiNo, firma: pending.firmalar?.[0]?.isim });
    if ((pending.codeAttempts || 0) >= MAX_CODE_ATTEMPTS) return codeLocked(res);
    const waitSec = takeAttempt(ctx, 'code', s.vergiNo, `vergi no ...${s.vergiNo.slice(-4)}`);
    if (waitSec) {
      audit(ctx, req, 'Kod deneme sınırı doldu', firmaOf());
      return tooManyAttempts(res, waitSec);
    }
    pending.codeAttempts = (pending.codeAttempts || 0) + 1;

    const { status, body } = await callErp(ctx, '/api/v1/portal-auth/verify-code', {
      method: 'POST',
      body: { vergi_no: s.vergiNo, code },
    });
    const data = body?.data;
    if (status < 200 || status >= 300 || !data?.token) {
      // Teşhis: ERP'nin durumu, mesajı ve yanıttaki alan adları (kod ve token değerleri yazılmaz).
      const detail = body?.message || body?.error?.message || data?.message;
      const keys = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? Object.keys(o) : []);
      const shape = [...keys(body), ...keys(data).map((k) => `data.${k}`)];
      ctx.log(
        `verify-code reddedildi (vergi no ...${s.vergiNo.slice(-4)}, ${pending.codeAttempts}. deneme, kod ${
          s.sendCount
        }. gönderim) -> ERP ${status}${detail ? `: ${String(detail).slice(0, 200)}` : ''}${
          shape.length ? ` [yanıt: ${shape.join(', ')}]` : ''
        }`
      );
      const locked = pending.codeAttempts >= MAX_CODE_ATTEMPTS;
      audit(ctx, req, locked ? 'Hatalı kod, kod kilitlendi' : 'Hatalı kod', firmaOf());
      if (locked) return codeLocked(res);
      return sendError(res, 401, 'OTP_INVALID', 'Doğrulama kodu hatalı.');
    }
    clearAttempts(s.vergiNo);
    // Vergi numarasına bağlı bütün firma kayıtları oturuma alınır; açılışta ilki seçilidir, kullanıcı
    // ana sayfadaki veya Firmam'daki parsel seçimiyle değiştirir (POST /api/auth/firma). Listeler bütün
    // kayıtlardan toplanır; seçili kayıt tüketim grafiklerini ve Firmam'ı belirler.
    const expiresIn = data.expires_in || 3600;
    // request-code (kod isteği) ve verify-code yanıtlarındaki listeler birleştirilir: verify-code tek id
    // dönse de kod isteğinde gelen bütün kayıtlar oturuma girer (9 Aralık, 3 kayıtlı firmada tek geliyordu).
    let firmalar = mergeFirms(pending.firmalar || [], firmsOf(data));
    const firstId = data.firma_id ?? firmalar[0]?.id;
    if (firmalar.length > 1) firmalar = await withParcels(ctx, s.vergiNo, firmalar);
    const active = firmalar.find((f) => String(f.id) === String(firstId)) || firmalar[0];
    const session = {
      vergiNo: s.vergiNo,
      token: data.token,
      firmaId: active?.id,
      firmaIds: firmalar.map((f) => f.id),
      firmalar,
      isim: active?.isim || data.isim || '',
      // Giriş kaydında firma adı oturum boyunca aynı kalır (parsel değişince `isim` değişir;
      // ERP'nin raporu firmaları vergi no + ad ile gruplar).
      girisIsim: active?.isim || data.isim || '',
      expiresAt: Date.now() + expiresIn * 1000,
    };
    if (firmalar.length > 1) {
      // Kaynak sayıları: servislerden biri eksik dönerse logdan anlaşılır.
      ctx.log(
        `giriş: vergi no ...${s.vergiNo.slice(-4)} için ${firmalar.length} firma kaydı (kod isteği ${
          (pending.firmalar || []).length
        }, doğrulama ${firmsOf(data).length})`
      );
    }
    sessions.set(s.sid, session); // şifre burada bellekten silinir
    audit(ctx, req, GIRIS, { vergiNo: s.vergiNo, firma: session.isim, kayit: firmalar.length });
    return sendJson(
      res,
      200,
      { firma: firmPayload(session) },
      { 'Set-Cookie': setCookie(ctx, s.sid, expiresIn) }
    );
  },

  // Şifremi unuttum, 1. adım: { vergiNo } -> 200 { gecerlilikSn }
  // ERP kayıtlı e-postaya kod gönderir; şifre bu adımda değişmez, eski şifre çalışmaya devam eder.
  // Vergi numarası kayıtlı olsun olmasın aynı yanıt döner (hesap var/yok sızdırılmaz).
  async 'POST /api/auth/forgot'(ctx, req, res) {
    if (!ctx.passwordReset) return sendError(res, 404, 'NOT_FOUND', 'Bulunamadı.');
    const { vergiNo: rawVergiNo } = await readBody(req);
    const vergiNo = String(rawVergiNo ?? '');
    if (!/^\d{10,11}$/.test(vergiNo)) {
      return sendError(res, 400, 'INVALID_VERGI_NO', 'Geçerli bir vergi numarası giriniz.');
    }
    const clientAddress = ctx.ipLimit ? clientIp(ctx, req) : null;
    const ip = clientAddress && !ctx.ipLimitExempt.has(clientAddress) ? clientAddress : null;
    const waitSec =
      (ip && takeAttempt(ctx, 'ipForgot', ip, `IP ${ip}`)) ||
      takeAttempt(ctx, 'forgot', vergiNo, `vergi no ...${vergiNo.slice(-4)}`);
    if (waitSec) return tooManyAttempts(res, waitSec);
    const status = await callPasswordErp(ctx, 'forgot-password', { vergi_no: vergiNo });
    // ERP yeni kod için 3 dakika bekletiyor (7 Aralık).
    if (status === 429) {
      return sendError(
        res,
        429,
        'OTP_TOO_EARLY',
        'Yeni kod istemek için lütfen 3 dakika bekleyiniz. Son gelen kodu kullanabilirsiniz.'
      );
    }
    // Zaman aşımında kod gitmiş olabilir; kayıtsız vergi numarası (4xx) da başarılı görünür.
    if (status !== null && status >= 500) {
      return sendError(res, 502, 'ERP_ERROR', 'Kod gönderilemedi. Lütfen tekrar deneyiniz.');
    }
    return sendJson(res, 200, { gecerlilikSn: RESET_CODE_SEC });
  },

  // Şifremi unuttum, 2. adım: { vergiNo, kod } -> 200 { yeniSifre | null }
  // Şifre ancak e-postadaki kod doğru girilince değişir; yeni şifreyi ERP e-postayla gönderir.
  // Başarılı olunca firmanın açık portal oturumları kapatılır.
  async 'POST /api/auth/reset'(ctx, req, res) {
    if (!ctx.passwordReset) return sendError(res, 404, 'NOT_FOUND', 'Bulunamadı.');
    const { vergiNo: rawVergiNo, kod } = await readBody(req);
    const vergiNo = String(rawVergiNo ?? '');
    const code = String(kod ?? '').trim();
    if (!/^\d{10,11}$/.test(vergiNo) || !/^[0-9A-Za-z]{4,12}$/.test(code)) {
      return sendError(res, 401, 'RESET_CODE_INVALID', 'Kod hatalı veya süresi dolmuş.');
    }
    const waitSec = takeAttempt(ctx, 'reset', vergiNo, `vergi no ...${vergiNo.slice(-4)}`);
    if (waitSec) return tooManyAttempts(res, waitSec);
    const result = await callPasswordErp(
      ctx,
      'reset-password',
      { vergi_no: vergiNo, code },
      { withBody: true }
    );
    const status = result?.status ?? null;
    if (status === null || status >= 500) {
      return sendError(res, 502, 'ERP_ERROR', 'Şifre yenilenemedi. Lütfen tekrar deneyiniz.');
    }
    if (status === 429) return tooManyAttempts(res, 60);
    if (!isOk(status)) {
      return sendError(res, 401, 'RESET_CODE_INVALID', 'Kod hatalı veya süresi dolmuş.');
    }
    clearAttempts(vergiNo, ['login', 'code', 'forgot', 'reset']);
    for (const [sid, session] of sessions) {
      if (session.vergiNo === vergiNo) sessions.delete(sid);
    }
    ctx.log(`şifre yenilendi (vergi no ...${vergiNo.slice(-4)})`);
    audit(ctx, req, 'Şifre yenilendi (şifremi unuttum)', { vergiNo });
    return sendJson(res, 200, { yeniSifre: newPasswordOf(result.body) });
  },

  // Şifre değiştirme: { mevcutSifre, yeniSifre } -> 204. Yalnızca giriş yapmış firma; ERP'ye oturumun
  // token'ıyla gidilir, firma token'dan belirlenir. Hatalar 401 dönmez (401 portalden çıkış yaptırır).
  async 'POST /api/auth/change-password'(ctx, req, res) {
    const s = getSession(req);
    if (!s?.token) return sendError(res, 401, 'UNAUTHENTICATED', 'Oturum bulunamadı.');
    const { mevcutSifre, yeniSifre } = await readBody(req);
    const current = String(mevcutSifre ?? '');
    const password = String(yeniSifre ?? '');
    if (!current) {
      return sendError(res, 400, 'CURRENT_PASSWORD_INVALID', 'Mevcut şifrenizi giriniz.');
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      return sendError(
        res,
        400,
        'WEAK_PASSWORD',
        `Yeni şifre en az ${MIN_PASSWORD_LENGTH} karakter olmalıdır.`
      );
    }
    const label = `vergi no ...${s.vergiNo.slice(-4)}`;
    const waitSec = takeAttempt(ctx, 'changePassword', s.vergiNo, label);
    if (waitSec) return tooManyAttempts(res, waitSec);
    const result = await callPasswordErp(
      { ...ctx, authHeader: `Bearer ${s.token}` },
      'change-password',
      { current_password: current, new_password: password, new_password_confirmation: password },
      { withBody: true }
    );
    const status = result?.status ?? null;
    if (status === null || status >= 500) {
      return sendError(res, 502, 'ERP_ERROR', 'Şifre değiştirilemedi. Lütfen tekrar deneyiniz.');
    }
    if (status === 429) return tooManyAttempts(res, 60);
    if (!isOk(status)) {
      // Doğrulama hatası yeni şifre alanındaysa kural mesajı gösterilir, diğerleri mevcut şifre hatasıdır.
      const passwordError = [result.body?.errors?.new_password].flat().find(Boolean);
      if (status === 422 && passwordError) {
        return sendError(res, 400, 'WEAK_PASSWORD', `Yeni şifre kabul edilmedi: ${passwordError}`);
      }
      return sendError(res, 400, 'CURRENT_PASSWORD_INVALID', 'Mevcut şifreniz hatalı.');
    }
    clearAttempts(s.vergiNo, ['changePassword']);
    ctx.log(`şifre değiştirildi (${label})`);
    audit(ctx, req, 'Şifre değiştirildi', { vergiNo: s.vergiNo, firma: s.girisIsim || s.isim });
    res.statusCode = 204;
    res.end();
  },

  async 'GET /api/auth/me'(ctx, req, res) {
    const s = getSession(req);
    if (!s?.token) return sendError(res, 401, 'UNAUTHENTICATED', 'Oturum bulunamadı.');
    return sendJson(res, 200, { firma: firmPayload(s) });
  },

  // { firmaId } -> { firma }. Yalnızca oturumdaki vergi numarasına bağlı firma kayıtlarından biri
  // seçilebilir; id tarayıcıdan gelse de listede yoksa reddedilir.
  async 'POST /api/auth/firma'(ctx, req, res) {
    const s = getSession(req);
    if (!s?.token) return sendError(res, 401, 'UNAUTHENTICATED', 'Oturum bulunamadı.');
    const { firmaId } = await readBody(req);
    const target = (s.firmalar || []).find((f) => String(f.id) === String(firmaId ?? ''));
    if (!target) return sendError(res, 403, 'FORBIDDEN', 'Bu firma kaydına erişim yetkiniz yok.');
    const session = sessions.get(s.sid);
    session.firmaId = target.id;
    session.isim = target.isim || session.isim;
    return sendJson(res, 200, { firma: firmPayload(session) });
  },

  async 'POST /api/auth/logout'(ctx, req, res) {
    const s = getSession(req);
    if (s) sessions.delete(s.sid);
    if (s?.token) audit(ctx, req, 'Çıkış', { vergiNo: s.vergiNo, firma: s.girisIsim || s.isim });
    res.statusCode = 204;
    res.setHeader('Set-Cookie', setCookie(ctx, '', 0));
    res.end();
  },
};

// ---- Veri uçları (GET): ERP yanıtını frontend'in beklediği şekle çevirir ----

const dataRoutes = {
  // -> { data: [{ id, ad, aciklama, sik }] }
  '/api/applications/types': {
    erpPath: () => '/api/v1/evrak-tipler',
    map: mapApplicationTypes,
  },

  // -> { data: [{ id, tur, baslik, aciklama, tutar, sonTarih, dosyalar: [{ id, ad }] }] }
  '/api/alerts': {
    needsFirmaId: true,
    load: loadAlerts,
  },

  // -> { data: [{ id, durum, durumText, tur, parsel, miktar, birim, baslangic, bitis, gun,
  //      tutar, faturaNo, faturaTarihi, aciklama, dosyalar: [{ id, ad, boyut }] }] }
  '/api/firm/isgaliye': {
    needsFirmaId: true,
    load: loadIsgaliye,
  },

  // -> { data: [{ id, evrakNo, evrakTipi, konu, tarih, durum, gun, kanal, talepDosyalari, cevapDosyalari }] }
  '/api/applications': {
    needsFirmaId: true,
    load: loadApplications,
  },

  // -> { data: [{ id, konu, gonderen, tarih, ozet, ekler: [{ id, ad }] }] }
  '/api/kep': {
    needsFirmaId: true,
    load: loadKep,
  },

  // -> { data: [{ id, kanal, hedef, konu, icerik, tarih, durum, ekler: [{ id, ad }] }] }
  '/api/messages': {
    needsFirmaId: true,
    load: loadNotices(mapMessages),
  },

  // -> { duyurular: [{ id, tur, baslik, ozet, tarih, dosya }] }
  '/api/dashboard': {
    needsFirmaId: true,
    load: loadDashboard,
  },

  // -> { data: [{ id, tarih, atikTuru, tasimaSekli, parsel, adet, form, dosya }] }
  '/api/evsel-atik': {
    needsFirmaId: true,
    load: loadEvselAtik,
  },

  // -> { data: [{ id, evrakNo, tur, turAd, durum, durumText, basvuruTarihi, onayTarihi, bitisTarihi, form }] }
  '/api/kanal-izinleri': {
    needsFirmaId: true,
    load: loadKanalIzinleri,
  },

  // -> { data: [{ ...kanal izni, belgeler hariç, kayitParsel? }] }  bütün parseller, ana sayfa uyarıları
  '/api/kanal-izinleri/uyarilar': {
    needsFirmaId: true,
    load: loadKanalIzinUyarilari,
  },

  // -> { data: [{ id, tarih, atikTuru, tasimaSekli, parsel, adet, durumText, dosyalar: [{ id, ad }] }] }
  '/api/kati-atik': {
    needsFirmaId: true,
    load: loadKatiAtik,
  },

  // -> { unvan, vergiNo, nace, yetkili, yerler }
  '/api/firm/profile': {
    needsFirm: true,
    load: loadFirmProfile,
  },

  // -> { turler: { elektrik?, su?, dogalgaz? } }  (her tür: { birim, seriler: [{ id, ad, aylar }] })
  '/api/consumption': {
    needsFirmaId: true,
    load: loadConsumption,
  },

  // ?baslangic=YYYY-AA-GG&bitis=YYYY-AA-GG (en çok 12 ay) -> { baslangic, bitis, cariKod,
  //   satirlar: [{ tarih, fisNo, fisTuru, aciklama, borc, alacak, bakiye, devir, ozet }] }
  //   seçili parsel
  '/api/hesap-hareketleri': {
    needsFirmaId: true,
    load: loadHesapHareketleri,
  },

  // -> { cariKod, aylar: ['YYYY-MM' x12], tesisatlar: [{ tesisatNo, kalemler: [{ tur, ad, birim,
  //   aylar: [{ ay, miktar, bedel }] }] }] }  seçili parsel; bedel KDV dahil, bilinmiyorsa null
  '/api/tuketim-raporu': {
    needsFirmaId: true,
    load: loadTuketimRaporu,
  },
};

// Ham ERP yanıtını görmek için: http://localhost:5173/__erp/<ad>
// Uyarı servislerinde sona firma id'si eklenebilir: /__erp/isgaliye/1078 (yalnızca bu deneme
// görüntüleyicisinde; ekranlara giden uçlar firmayı her zaman oturumdan/.env'den alır).
// Dosyalar: /__erp/isgaliye-dosya/<kayıtId>/<index>, /__erp/gecmis-borc-dosya/<kayıtId> ...
const sourceRaw = (source) => (firm, ctx, id) => {
  const firmaId = id || firmaIdFor(ctx, firm, source);
  return firmaId && ALERT_SOURCES[source].list(firmaId);
};
const sourceFileRaw = (source) => (firm, ctx, id, n) =>
  id && ALERT_SOURCES[source].file(id, n ?? 0);

const rawRoutes = {
  'evrak-tipler': () => '/api/v1/evrak-tipler',
  // /__erp/detay/<vergiNo>: başka bir firmanın id'sini bulmak için (ör. evrak denemesi).
  detay: (firm, ctx, vergiNo) => (vergiNo || firm?.vergiNo) && FIRMA_DETAY(vergiNo || firm.vergiNo),
  'sanayici-bilgileri': (firm, ctx, id) => {
    const firmaId = id || firmaIdFor(ctx, firm, 'evrak');
    return firmaId && SANAYICI(firmaId);
  },
  'fatura-rapor': (firm, ctx, id) => {
    const firmaId = id || firmaIdFor(ctx, firm, 'evrak');
    return firmaId && FATURA_RAPOR(firmaId);
  },
  // /__erp/cari-ekstre[/<firmaId>]: bu yılın başından bugüne
  'cari-ekstre': (firm, ctx, id) => {
    const firmaId = id || firmaIdFor(ctx, firm, 'evrak');
    const bugun = new Date().toISOString().slice(0, 10);
    return firmaId && CARI_EKSTRE(firmaId, `${bugun.slice(0, 4)}-01-01`, bugun);
  },
  isgaliye: sourceRaw('isg'),
  'isgaliye-dosya': sourceFileRaw('isg'),
  'eksik-teminat': sourceRaw('et'),
  'eksik-teminat-dosya': sourceFileRaw('et'),
  'gecmis-borc': sourceRaw('borc'),
  'gecmis-borc-dosya': sourceFileRaw('borc'),
  'eksik-dbs': sourceRaw('dbs'),
  'eksik-dbs-dosya': sourceFileRaw('dbs'),
  evrak: (firm, ctx, id) => {
    const firmaId = id || firmaIdFor(ctx, firm, 'evrak');
    return firmaId && EVRAK.list(firmaId);
  },
  'evrak-dosya': (firm, ctx, evrakId, detayId) =>
    evrakId && detayId && EVRAK.file(evrakId, detayId),
  duyurular: (firm, ctx, id) => {
    const firmaId = id || firmaIdFor(ctx, firm, 'evrak');
    return firmaId && DUYURU.list(firmaId);
  },
  'evsel-atik-toplama': (firm, ctx, id) => {
    const firmaId = id || firmaIdFor(ctx, firm, 'evrak');
    return firmaId && EVSEL_ATIK.list(firmaId);
  },
  'desarj-formlari': (firm, ctx, id) => {
    const firmaId = id || firmaIdFor(ctx, firm, 'evrak');
    return firmaId && KANAL_IZIN.list(firmaId);
  },
  'cop-takipleri': (firm, ctx, id) => {
    const firmaId = id || firmaIdFor(ctx, firm, 'evrak');
    return firmaId && KATI_ATIK.list(firmaId);
  },
  'kazi-formlari': (firm, ctx, id) => {
    const firmaId = id || firmaIdFor(ctx, firm, 'evrak');
    return firmaId && KAZI.list(firmaId);
  },
  'kep-sms-email': (firm, ctx, id) => {
    const firmaId = id || firmaIdFor(ctx, firm, 'kep');
    return firmaId && NOTICES.list(firmaId);
  },
};

// ---- Servis durumu: /__erp/durum ----
// Bilinen GET servislerini sırayla dener: HTTP durumu, kayıt sayısı, eşlemenin beklediği alanlar
// ve ilk dosyanın indirilip indirilemediği. Oturum açıksa her servis giriş token'ıyla da denenir
// (ERP token'ı kabul etmeye başladı mı, görmek için). Yalnızca durum ve alan adlarını döner.

// Eşlemelerin ERP kaydında okuduğu alanlar. Eksik alan, ekranda boş kalan bilgi demektir.
const EXPECTED_FIELDS = {
  'evrak-tipler': ['id', 'isim', 'aciklama'],
  detay: [
    'isim',
    'adres',
    'k_isimsoyisim',
    'k_tel',
    'k_email',
    'nace_kodu',
    'parseller',
    'tesisatlar',
  ],
  isg: [
    'id',
    'durum_text',
    'turu_text',
    'parsel_adi',
    'miktar',
    'birim',
    'baslangic_t',
    'bitis_t',
    'gun',
    'fatura_tutar',
    'fatura_no',
    'fatura_t',
    'aciklama',
    'dosyalar',
  ],
  et: [
    'id',
    'tarih',
    'cari_no',
    'veri',
    'teminat_talep',
    'teminat',
    'teminat_eksik',
    'evrak_sayi',
    'dosyalar',
  ],
  borc: ['id', 'tarih', 'cari_no', 'veri', 'bakiye', 'finans', 'evrak_sayi', 'dosyalar'],
  dbs: ['id', 'tarih', 'cari_no', 'veri', 'dbs', 'evrak_sayi', 'dosyalar'],
  evrak: [
    'id',
    'evrak_no',
    'evrak_konusu',
    'evrak_tipi_isim',
    'durum_text',
    'gun',
    'gelen_t',
    'sportal_gelen',
    'dosyalar',
  ],
  kep: ['id', 'konu', 'tarih', 'g_turu_text', 'durum_text', 'created_at', 'metin_text', 'dosyalar'],
  kazi: ['id', 'id_c_evrakyonetim', 'has_form', 'flags', 'created_at'],
};

const SOURCE_NAMES = {
  isg: 'isgaliye',
  et: 'eksik-teminat',
  borc: 'gecmis-borc',
  dbs: 'eksik-dbs',
};

const MAPPERS = {
  'evrak-tipler': (body) => mapApplicationTypes(body),
  detay: (body) => mapFirmProfile(body, ''),
  isg: (body) => (body.data || []).map(mapIsgaliye),
  et: (body) => mapAlerts({ et: body.data || [] }),
  borc: (body) => mapAlerts({ borc: body.data || [] }),
  dbs: (body) => mapAlerts({ dbs: body.data || [] }),
  evrak: (body) => mapApplications(body),
  kep: (body) => [mapKep(body), mapMessages(body)],
  kazi: (body) => (body.data || []).map(isKaziFormReady),
};

const elapsed = (start) => `${Date.now() - start} ms`;

async function probeFile(ctx, path) {
  const start = Date.now();
  try {
    const r = await fetch(new URL(path, ctx.env.ERP_DEV_URL), {
      headers: authHeaderOf(ctx) ? { Authorization: authHeaderOf(ctx) } : {},
      signal: AbortSignal.timeout(30000),
    });
    const size = (await r.arrayBuffer()).byteLength;
    return `${r.status} ${r.headers.get('content-type') || '?'} ${Math.round(size / 1024)} KB (${elapsed(start)})`;
  } catch (err) {
    return `hata: ${err.name === 'TimeoutError' ? 'zaman aşımı' : err.cause?.code || err.message}`;
  }
}

async function probeService(ctx, key, path, tokenCtx) {
  const sonuc = { yol: path };
  const start = Date.now();
  try {
    const { status, body } = await callErp(ctx, path);
    sonuc.http = `${status} (${elapsed(start)})`;
    if (status >= 400) {
      sonuc.durum = 'HATA';
      sonuc.mesaj = String(body?.message || body?.error || body?.yanitMetni || '').slice(0, 200);
      return sonuc;
    }
    const list = Array.isArray(body?.data) ? body.data : [];
    sonuc.kayit = list.length;
    const first = list[0];
    if (!first) {
      sonuc.durum = 'KAYIT YOK';
      sonuc.not = 'Alanlar kontrol edilemedi; kaydı olan bir test id ile deneyin.';
    } else {
      const eksik = EXPECTED_FIELDS[key].filter((f) => !(f in first));
      const fazla = Object.keys(first).filter((f) => !EXPECTED_FIELDS[key].includes(f));
      sonuc.eksikAlanlar = eksik;
      sonuc.kullanilmayanAlanlar = fazla;
      try {
        MAPPERS[key](body);
        sonuc.durum = eksik.length ? 'UYUMSUZ ALAN' : 'OK';
      } catch (err) {
        sonuc.durum = 'EŞLEME HATASI';
        sonuc.mesaj = err.message;
      }
      // İlk bulunan dosyayı dene (uyarı/işgaliye kaynakları ve evrak).
      if (key === 'evrak') {
        const kayit = list.find((k) => applicationFiles(k).length);
        const dosya = kayit && applicationFiles(kayit)[0];
        sonuc.dosya = dosya
          ? {
              yol: EVRAK.file(kayit.id, dosya.id),
              sonuc: await probeFile(ctx, EVRAK.file(kayit.id, dosya.id)),
            }
          : 'Dosyası olan evrak yok';
      } else if (ALERT_SOURCES[key]) {
        const kayit = list.find((k) => (k.dosyalar || []).some((d) => !d.bulunamadi));
        const dosya = kayit?.dosyalar.find((d) => !d.bulunamadi);
        if (dosya) {
          const n = dosya[ALERT_FILE_KEYS[key]];
          sonuc.dosya = {
            yol: ALERT_SOURCES[key].file(kayit.id, n),
            sonuc: await probeFile(ctx, ALERT_SOURCES[key].file(kayit.id, n)),
          };
        } else {
          sonuc.dosya = 'Bulunabilir dosyası olan kayıt yok';
        }
      }
    }
  } catch (err) {
    sonuc.durum = 'ULAŞILAMADI';
    sonuc.mesaj = err.name === 'TimeoutError' ? 'zaman aşımı' : err.cause?.code || err.message;
  }
  if (tokenCtx) {
    const r = await callErp(tokenCtx, path).catch(() => ({ status: 'hata' }));
    sonuc.tokenIle = String(r.status);
  }
  return sonuc;
}

async function runStatusCheck(ctx, firm, session) {
  const tokenCtx = session?.token ? { ...ctx, authHeader: `Bearer ${session.token}` } : null;
  const services = [['evrak-tipler', 'evrak-tipler', '/api/v1/evrak-tipler']];
  if (firm?.vergiNo) {
    services.push(['detay', 'detay', FIRMA_DETAY(firm.vergiNo)]);
  }
  for (const source of Object.keys(SOURCE_NAMES)) {
    const id = firmaIdFor(ctx, firm, source);
    if (id)
      services.push([source, `${SOURCE_NAMES[source]} (${id})`, ALERT_SOURCES[source].list(id)]);
  }
  const evrakId = firmaIdFor(ctx, firm, 'evrak');
  if (evrakId) {
    services.push(['evrak', `evrak (${evrakId})`, EVRAK.list(evrakId)]);
    services.push(['kazi', `kazi-formlari (${evrakId})`, KAZI.list(evrakId)]);
  }
  const kepId = firmaIdFor(ctx, firm, 'kep');
  if (kepId) services.push(['kep', `kep-sms-email (${kepId})`, NOTICES.list(kepId)]);

  const servisler = {};
  for (const [key, name, path] of services) {
    servisler[name] = await probeService(ctx, key, path, tokenCtx);
  }

  const ozet = Object.entries(servisler).map(([name, s]) => {
    const parts = [s.durum, s.http];
    if (s.kayit != null) parts.push(`${s.kayit} kayıt`);
    if (s.eksikAlanlar?.length) parts.push(`eksik alan: ${s.eksikAlanlar.join(', ')}`);
    if (s.dosya?.sonuc) parts.push(`dosya: ${s.dosya.sonuc}`);
    if (s.tokenIle) parts.push(`token ile: ${s.tokenIle}`);
    if (s.mesaj) parts.push(s.mesaj);
    return `${name}: ${parts.filter(Boolean).join(' · ')}`;
  });

  return {
    erp: ctx.env.ERP_DEV_URL,
    tarih: new Date().toISOString(),
    giris: session?.token
      ? `OK (portal-auth, firma_id ${session.firmaId ?? '?'})`
      : 'denenmedi: gerçek girişle oturum açılmamış',
    ozet,
    denenmeyenler: [
      'evrak (POST): kayıt oluşturduğu için otomatik denenmez',
      'sanayici-bilgileri ve fatura-rapor: liste biçiminde değil; /__erp/sanayici-bilgileri ve /__erp/fatura-rapor ile bakılır',
    ],
    servisler,
  };
}

// ---- İstek işleyici ----

// Vite eklentisi (npm run dev) ve IIS altındaki portal sunucusu (server/portal-server.js) aynı
// işleyiciyi kullanır. Dönen fonksiyon connect middleware'i gibidir: (req, res, next).
//
// options.server=true (portal sunucusu): IIS istekleri yerelden aktardığı için "yerel mi" kontrolü
// işe yaramaz; bu yüzden ham /__erp uçları tamamen kapatılır, giriş her zaman canlıdır ve
// test firmaları kullanılmaz. Herkes yalnızca giriş yaptığı firmanın verisini görür.
// options.invoiceDir: fatura PDF klasörü (dev-tools/invoiceFolder.js). Verilmezse /api/invoices bu
// katmana gelmez (mock kullanılır).
export function createErpHandler(
  env,
  { base = '', logger = console, server = false, invoiceDir = null, accessLogDir = null } = {}
) {
  const live = (env.VITE_LIVE_ENDPOINTS || '').split(',').map((s) => s.trim());
  const share = server || (env.ERP_DEV_SHARE || '').trim() === 'true';
  const warn = (msg) => logger.warn(`[erp] ${msg}`);
  const baseCtx = {
    env,
    authLive: server || live.includes('auth'),
    dataAuth: (env.ERP_DEV_DATA_AUTH || 'key').trim(),
    secureCookie: (env.PORTAL_COOKIE_SECURE || '').trim() === 'true',
    // Sunucuda istekler IIS üzerinden gelir; istemci adresi X-Forwarded-For'dan okunur.
    behindIis: server,
    // Şifremi unuttum uçları (varsayılan kapalı).
    passwordReset: (env.PORTAL_PASSWORD_RESET || '').trim() === 'true',
    // Giriş IP sınırı (varsayılan kapalı)
    ipLimit: (env.PORTAL_IP_LIMIT || '').trim() === 'true',
    // IP sınırından muaf adresler (virgülle; OSB'nin firmalara verdiği internetin dış IP'leri).
    ipLimitExempt: new Set(
      (env.PORTAL_IP_LIMIT_EXEMPT || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    ),
    // ERP_DEV_SHARE=true: giriş, veri ve dosya uçları ağdaki diğer bilgisayarlara da açılır
    // (geçici deneme paylaşımı). Ham /__erp uçları her durumda yalnızca sunucunun kendisinden açılır.
    share,
    // Paylaşımda test firmaları kullanılmaz: herkes yalnızca giriş yaptığı firmanın verisini görür.
    testFirms: share ? {} : parseTestFirms(env.ERP_DEV_TEST_FIRMA),
    log: warn,
    // Giriş kaydı: sunucuda logs\girisler-YYYY-AA.csv, dev'de terminal (accessLog.js)
    audit: createAccessLog(accessLogDir, warn),
    // ERP'nin giriş raporu ucu (PORTAL_REPORT_KEY yoksa kapalı)
    report: createReportConfig(env, accessLogDir, warn),
  };
  const prefix = base.replace(/\/$/, '');

  return async (req, res, next) => {
    let ctx = baseCtx;
    // /__erp hem kökte hem de uygulamanın base path'i altında açılabilir.
    let pathname = (req.url || '').split('?')[0];
    if (server && (pathname === '/__erp' || pathname.startsWith('/__erp/'))) return next();
    if (prefix && pathname.startsWith(`${prefix}/__erp`)) pathname = pathname.slice(prefix.length);

    const isAuthPath = ctx.authLive && pathname.startsWith('/api/auth/');
    const dataRoute = dataRoutes[pathname];
    const isRaw = pathname === '/__erp' || pathname.startsWith('/__erp/');
    // Dosya uçları aynı kontrolden geçer: isg-<kayıt>-<index>, et-<kayıt>-<slot>
    const isgFile = /^\/api\/firm\/isgaliye\/(\d+)\/files\/(\d+)$/.exec(pathname);
    const evrakFile = /^\/api\/applications\/(\d+)\/files\/(\d+)$/.exec(pathname);
    const kaziForm = /^\/api\/applications\/(\d+)\/kazi-formu$/.exec(pathname);
    const noticeFile = /^\/api\/(?:kep|messages)\/(\d+)\/files\/(\d+)$/.exec(pathname);
    // Takip yazısının KEP eki, uyarı dosyasıyla aynı dosyadır (borc-<kayıt>-<slot>).
    const takipKepFile = /^\/api\/kep\/((?:borc|et|dbs)-\d+)\/files\/(\d+)$/.exec(pathname);
    const announcementFile = /^\/api\/dashboard\/duyurular\/(\d+)\/dosya$/.exec(pathname);
    const evselAtikFile = /^\/api\/evsel-atik\/(\d+)\/(form|dosya)$/.exec(pathname);
    const katiAtikFile = /^\/api\/kati-atik\/(\d+)\/files\/([\w-]+)$/.exec(pathname);
    const kanalIzinBelge = /^\/api\/kanal-izinleri\/(\d+)\/belgeler\/(\d+)$/.exec(pathname);
    const isSubmit = req.method === 'POST' && pathname === '/api/applications';
    const accessReport = Boolean(ctx.report) && pathname === REPORT_PATH;
    const invoiceList = Boolean(invoiceDir) && pathname === '/api/invoices';
    const invoicePdf = invoiceDir && /^\/api\/invoices\/([a-f0-9]{20})\/pdf$/.exec(pathname);
    const invoiceDoc =
      invoiceDir && /^\/api\/invoices\/logo\/([A-Za-z0-9]{1,40})\/belge$/.exec(pathname);
    // Kavaleto kayıtları aynı klasördeki KAV dosyalarından (invoiceFolder.js)
    const kavaletoList = Boolean(invoiceDir) && pathname === '/api/kavaleto';
    const kavaletoPdf = invoiceDir && /^\/api\/kavaleto\/([a-f0-9]{20})\/pdf$/.exec(pathname);
    const alertFileId = isgFile
      ? `isg-${isgFile[1]}-${isgFile[2]}`
      : takipKepFile
        ? `${takipKepFile[1]}-${takipKepFile[2]}`
        : /^\/api\/alerts\/files\/([^/]+)$/.exec(pathname)?.[1];
    if (
      !isAuthPath &&
      !dataRoute &&
      !isRaw &&
      !alertFileId &&
      !evrakFile &&
      !kaziForm &&
      !noticeFile &&
      !announcementFile &&
      !evselAtikFile &&
      !katiAtikFile &&
      !kanalIzinBelge &&
      !invoiceList &&
      !invoicePdf &&
      !invoiceDoc &&
      !kavaletoList &&
      !kavaletoPdf &&
      !accessReport
    ) {
      return next();
    }

    if (!LOOPBACK.has(req.socket.remoteAddress) && (isRaw || !ctx.share)) {
      return sendError(res, 403, 'FORBIDDEN', 'Yalnızca yerel erişime açıktır.');
    }

    try {
      if (accessReport) return await sendAccessReport(ctx, req, res);

      if (isAuthPath) {
        const handler = authRoutes[`${req.method} ${pathname}`];
        if (!handler) return sendError(res, 405, 'METHOD_NOT_ALLOWED', 'Desteklenmiyor.');
        return await handler(ctx, req, res);
      }

      if (isSubmit) {
        const submitFirm = resolveFirm(ctx, req);
        if (!submitFirm) return sendError(res, 401, 'UNAUTHENTICATED', 'Oturum bulunamadı.');
        return await submitApplication(ctx, submitFirm, req, res);
      }

      if (req.method !== 'GET') {
        return sendError(res, 405, 'METHOD_NOT_ALLOWED', 'Yalnızca GET desteklenir.');
      }

      const firm = resolveFirm(ctx, req);
      const session = getSession(req);

      // Teşhis: evrak-tipler'i farklı yetki biçimleriyle dener, yalnızca durum kodlarını döner.
      if (pathname.replace(/\/$/, '') === '/__erp/tani') {
        const tries = [
          ['anahtar (Colab-Api-Key)', undefined],
          ["giriş token'ı (Bearer)", session?.token ? `Bearer ${session.token}` : false],
          ['yetkisiz', null],
        ];
        const sonuc = {};
        for (const [ad, authHeader] of tries) {
          if (authHeader === false) {
            sonuc[ad] = 'denenmedi: önce gerçek girişle oturum açın';
            continue;
          }
          const r = await callErp({ ...ctx, authHeader }, '/api/v1/evrak-tipler');
          sonuc[ad] =
            `${r.status} ${String(r.body?.message || r.body?.error || (r.status < 300 ? 'OK' : '')).slice(0, 120)}`;
        }
        return sendJson(res, 200, { erp: ctx.env.ERP_DEV_URL, sonuc });
      }

      // ERP_DEV_DATA_AUTH=bearer: veri uçları anahtar yerine giriş token'ıyla çağrılır.
      if (ctx.dataAuth === 'bearer' && session?.token) {
        ctx = { ...ctx, authHeader: `Bearer ${session.token}` };
      }

      if (pathname.replace(/\/$/, '') === '/__erp/durum') {
        return sendJson(res, 200, await runStatusCheck(ctx, firm, session));
      }

      if (isRaw) {
        const name = pathname.replace(/^\/__erp\/?/, '');
        if (!name) {
          return sendJson(res, 200, {
            firma: firm ? { vergiNo: firm.vergiNo, firmaId: firm.firmaId || null } : null,
            uclar: ['durum', 'tani', ...Object.keys(rawRoutes)].map((n) => `/__erp/${n}`),
          });
        }
        const [routeName, ...args] = name.split('/').filter(Boolean);
        if (args.some((a) => !/^\d+$/.test(a)) || args.length > 2) {
          return sendError(res, 400, 'BAD_ID', 'Id yalnızca rakam olabilir.');
        }
        const build = rawRoutes[routeName];
        if (!build) return sendError(res, 404, 'NOT_FOUND', 'Bilinmeyen uç.');
        const erpPath = build(firm, ctx, ...args);
        if (!erpPath) {
          return sendError(
            res,
            400,
            'NO_FIRM',
            'Firma bilgisi yok: giriş yapın veya .env değerlerini doldurun.'
          );
        }
        if (routeName.endsWith('-dosya')) return await pipeErpFile(ctx, erpPath, res);
        const { status, body } = await callErp(ctx, erpPath);
        return sendJson(res, status, body);
      }

      if (evrakFile) {
        if (!firm) return sendError(res, 401, 'UNAUTHENTICATED', 'Oturum bulunamadı.');
        return await sendApplicationFile(ctx, firm, evrakFile[1], evrakFile[2], res);
      }
      if (announcementFile) {
        if (!firm) return sendError(res, 401, 'UNAUTHENTICATED', 'Oturum bulunamadı.');
        return await sendAnnouncementFile(ctx, firm, announcementFile[1], res);
      }
      if (evselAtikFile) {
        if (!firm) return sendError(res, 401, 'UNAUTHENTICATED', 'Oturum bulunamadı.');
        return await sendEvselAtikFile(ctx, firm, evselAtikFile[1], evselAtikFile[2], res);
      }
      if (kanalIzinBelge) {
        if (!firm) return sendError(res, 401, 'UNAUTHENTICATED', 'Oturum bulunamadı.');
        return await sendKanalIzinBelge(ctx, firm, kanalIzinBelge[1], kanalIzinBelge[2], res);
      }
      if (katiAtikFile) {
        if (!firm) return sendError(res, 401, 'UNAUTHENTICATED', 'Oturum bulunamadı.');
        return await sendKatiAtikFile(ctx, firm, katiAtikFile[1], katiAtikFile[2], res);
      }
      if (kaziForm) {
        if (!firm) return sendError(res, 401, 'UNAUTHENTICATED', 'Oturum bulunamadı.');
        return await sendKaziForm(ctx, firm, kaziForm[1], res);
      }
      if (noticeFile) {
        if (!firm) return sendError(res, 401, 'UNAUTHENTICATED', 'Oturum bulunamadı.');
        return await sendNoticeFile(ctx, firm, noticeFile[1], noticeFile[2], res);
      }
      // Faturalar klasörden, oturumdaki firmanın vergi numarasıyla okunur.
      if (kavaletoList || kavaletoPdf) {
        if (!firm?.vergiNo) return sendError(res, 401, 'UNAUTHENTICATED', 'Oturum bulunamadı.');
        if (kavaletoList) return sendJson(res, 200, await loadKavaleto(invoiceDir, firm.vergiNo));
        if (await sendKavaletoPdf(invoiceDir, firm.vergiNo, kavaletoPdf[1], res)) return;
        return sendError(res, 404, 'NOT_FOUND', 'Kayıt bulunamadı.');
      }
      if (invoiceList || invoicePdf || invoiceDoc) {
        if (!firm?.vergiNo) return sendError(res, 401, 'UNAUTHENTICATED', 'Oturum bulunamadı.');
        if (invoiceList)
          return sendJson(res, 200, await loadInvoicesWithLogo(ctx, firm, invoiceDir));
        if (invoiceDoc) {
          const print = new URLSearchParams((req.url || '').split('?')[1]).get('yazdir') === '1';
          return await sendInvoiceDocument(ctx, firm, invoiceDoc[1], res, print);
        }
        if (await sendInvoicePdf(invoiceDir, firm.vergiNo, invoicePdf[1], res)) return;
        return sendError(res, 404, 'NOT_FOUND', 'Fatura bulunamadı.');
      }
      if (alertFileId || dataRoute.needsFirmaId) {
        if (!firm) return sendError(res, 401, 'UNAUTHENTICATED', 'Oturum bulunamadı.');
        if (!hasAlertFirm(ctx, firm)) {
          return sendError(
            res,
            400,
            'NO_FIRMA_ID',
            'Firma id yok: .env içinde ERP_DEV_FIRMA_ID doldurun.'
          );
        }
      }
      if (alertFileId) {
        return await sendAlertFile(ctx, firm, decodeURIComponent(alertFileId), res);
      }
      if (dataRoute.needsFirm && !firm?.vergiNo) {
        return sendError(res, 401, 'UNAUTHENTICATED', 'Oturum bulunamadı.');
      }
      if (dataRoute.load) {
        const params = new URL(req.url || '', 'http://localhost').searchParams;
        return sendJson(res, 200, await dataRoute.load(ctx, firm, params));
      }
      const { status, body } = await callErp(ctx, dataRoute.erpPath(firm));
      if (status >= 400) {
        warn(`${pathname} -> ERP ${status}`);
        return sendError(res, 502, 'ERP_ERROR', `ERP ${status} döndü. Ayrıntı terminalde.`);
      }
      return sendJson(res, 200, dataRoute.map(body, firm));
    } catch (err) {
      if (err instanceof RequestError) return sendError(res, err.status, err.code, err.message);
      if (err instanceof ErpStatusError) {
        ctx.log(err.message);
        return sendError(res, 502, 'ERP_ERROR', `ERP ${err.status} döndü. Ayrıntı terminalde.`);
      }
      // Gerçek nedeni terminale yaz (ör. ETIMEDOUT, ENOTFOUND, ECONNREFUSED).
      const reason = err.name === 'TimeoutError' ? 'zaman aşımı' : err.cause?.code || err.message;
      warn(`${pathname} başarısız: ${reason}`);
      return sendError(res, 502, 'ERP_UNREACHABLE', "ERP'ye ulaşılamadı. Ayrıntı terminalde.");
    }
  };
}

// ---- Vite eklentisi (npm run dev) ----

export function erpDevProxy(env) {
  return {
    name: 'erp-dev-proxy',
    apply: 'serve',
    configureServer(server) {
      if (!env.ERP_DEV_URL || !env.ERP_DEV_KEY) return;
      const { logger } = server.config;
      const handler = createErpHandler(env, {
        base: server.config.base,
        invoiceDir: env.ERP_DEV_INVOICE_DIR || null,
        logger: { warn: (msg) => logger.warn(msg, { timestamp: true }) },
      });
      logger.info('  ERP dev ara katmanı açık. Ham yanıtlar: /__erp/');
      if ((env.ERP_DEV_SHARE || '').trim() === 'true') {
        logger.warn(
          '  ERP_DEV_SHARE açık: giriş ve veri uçları ağdaki diğer bilgisayarlara da açık (/__erp hariç), test firmaları kapalı.'
        );
      }
      server.middlewares.use(handler);
    },
  };
}
