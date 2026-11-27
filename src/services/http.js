import axios from 'axios';

// Frontend yalnızca portal backend'ini (Fastify) çağırır. ERP'ye, Logo'ya veya veritabanına
// tarayıcıdan hiçbir zaman doğrudan bağlanılmaz; ERP anahtarı yalnızca backend'de durur.
//
// VITE_USE_MOCK=false olmadıkça uygulama mock veriyle çalışır (GitHub Pages demosu bu modda).
// VITE_API_BASE_URL backend'in adresidir; aynı sunucuda çalışılıyorsa varsayılan "/api" yeterli.

export const USE_MOCK = import.meta.env.VITE_USE_MOCK !== 'false';

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';

// Mock moddayken bile burada listelenen uçlar /api'ye gider ve ERP ara katmanından
// (dev-tools/erpDevProxy.js) gerçek veri alır: geliştirmede .env.development.local, portal
// sunucusunda .env.server ile verilir. GitHub Pages demosunda boştur.
const LIVE_ENDPOINTS = new Set(
  (import.meta.env.VITE_LIVE_ENDPOINTS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
);

// Verilen uç için mock mu kullanılacak?
export const isMockFor = (endpoint) => USE_MOCK && !LIVE_ENDPOINTS.has(endpoint);

// Bazı uçlar gerçek ERP'den, diğerleri mock'tan geliyorsa true.
export const HAS_LIVE = USE_MOCK && LIVE_ENDPOINTS.size > 0;

// Gerçek veriyle çalışan sürümde (portal sunucusu) servisi henüz bağlanmamış uç için true.
// Bu uçlara bağlı bölümler gizlenir; canlıda örnek veri gösterilmez (Ahmet Bey, 26 Kasım).
// Tamamen mock çalışan demoda (GitHub Pages) her şey görünür.
export const isUnavailable = (endpoint) => HAS_LIVE && isMockFor(endpoint);

export const http = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true, // Oturum HttpOnly cookie ile taşınır
  headers: { Accept: 'application/json' },
  timeout: 30000,
});

// Backend hata biçimi: { error: { code, message } }
export class ApiError extends Error {
  constructor(message, { status, code, details } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

// Oturum düştüğünde (401) AuthContext'e haber verilir, kullanıcı giriş ekranına yönlendirilir.
let unauthorizedHandler = null;
export const setUnauthorizedHandler = (handler) => {
  unauthorizedHandler = handler;
};

http.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const body = error.response?.data?.error;
    const isAuthCall = error.config?.url?.startsWith('/auth/');

    if (status === 401 && !isAuthCall && unauthorizedHandler) {
      unauthorizedHandler();
    }

    const message =
      body?.message ||
      (status
        ? 'İşlem sırasında bir hata oluştu. Lütfen tekrar deneyiniz.'
        : 'Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol ediniz.');

    return Promise.reject(new ApiError(message, { status, code: body?.code, details: body }));
  }
);

// Dosya indirme bağlantıları cookie ile yetkilendirilen düz GET istekleridir.
export const buildApiUrl = (path) => `${API_BASE_URL}${path}`;
