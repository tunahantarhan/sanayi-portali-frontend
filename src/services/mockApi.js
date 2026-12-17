// Backend olmadan çalışan sahte API. Gerçek uç noktalarla aynı imza ve yanıt şeklini döndürür.
// Yalnızca VITE_USE_MOCK=false verilmediğinde (demo, geliştirme) kullanılır.

import { ApiError } from './http';
import { tenantConfig } from '../config';
import { rangeError } from '../utils/dateRange';
import {
  mockFirm,
  mockDashboard,
  mockConsumption,
  mockTuketimRaporu,
  mockAlerts,
  mockInvoices,
  mockCariKod,
  mockCariAcilis,
  mockCariHareketler,
  mockApplicationTypes,
  mockApplications,
  mockKavaleto,
  mockEvselAtik,
  mockKatiAtik,
  mockKanalIzinleri,
  mockFirmProfile,
  mockIsgaliye,
  mockNotifications,
  mockKep,
  mockMessages,
} from './mockData';

const delay = (data, ms = 250) =>
  new Promise((resolve) => setTimeout(() => resolve(structuredClone(data)), ms));

const fail = (message, status, code, ms = 400) =>
  new Promise((_, reject) => setTimeout(() => reject(new ApiError(message, { status, code })), ms));

// Demo oturumu sayfa yenilenince kaybolmasın diye sessionStorage'da tutulur.
const SESSION_KEY = 'mock-session';
const storage = {
  get() {
    try {
      return JSON.parse(sessionStorage.getItem(SESSION_KEY));
    } catch {
      return null;
    }
  },
  set(value) {
    try {
      if (value) sessionStorage.setItem(SESSION_KEY, JSON.stringify(value));
      else sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // Depolama kapalıysa oturum yalnızca bellekte kalır
    }
  },
};

let pendingLogin = null; // { vergiNo, sendCount }
let lastCodeSentAt = 0;

// Kodun geçerliliği ve yeni kod beklemesi config.otpStepsSec'ten gelir (şu an her kod 300 sn).
const otpSec = () => {
  const steps = tenantConfig.otpStepsSec;
  return steps[Math.min((pendingLogin?.sendCount || 1) - 1, steps.length - 1)];
};
const otpTimes = () => ({ gecerlilikSn: otpSec(), yeniKodSn: otpSec() });

let applications = structuredClone(mockApplications);
let notifications = structuredClone(mockNotifications);

export const mockApi = {
  // ---- Giriş ----
  async login({ vergiNo, sifre }) {
    if (!/^\d{10,11}$/.test(vergiNo) || !sifre || sifre.length < 8) {
      return fail('Vergi numarası veya şifre hatalı.', 401, 'INVALID_CREDENTIALS');
    }
    pendingLogin = { vergiNo, sendCount: 1 };
    lastCodeSentAt = Date.now();
    return delay({ kanal: 'sms', hedef: '+90 5** *** ** 12', ...otpTimes() }, 600);
  },

  async verify({ kod }) {
    if (!pendingLogin)
      return fail('Oturum süresi doldu, lütfen tekrar giriş yapınız.', 401, 'NO_PENDING_LOGIN');
    if ((Date.now() - lastCodeSentAt) / 1000 > otpSec()) {
      return fail('Kodun süresi doldu. Lütfen yeni kod isteyiniz.', 401, 'OTP_EXPIRED');
    }
    // Demo: "000000" hatalı kod senaryosunu gösterir, diğer 6 haneli kodlar kabul edilir.
    if (!/^\d{6}$/.test(kod) || kod === '000000') {
      return fail('Doğrulama kodu hatalı.', 401, 'OTP_INVALID');
    }
    const firma = { ...mockFirm, vergiNo: pendingLogin.vergiNo };
    pendingLogin = null;
    storage.set(firma);
    return delay({ firma }, 500);
  },

  async resend() {
    if (!pendingLogin)
      return fail('Oturum süresi doldu, lütfen tekrar giriş yapınız.', 401, 'NO_PENDING_LOGIN');
    const elapsed = (Date.now() - lastCodeSentAt) / 1000;
    if (elapsed < otpSec()) {
      return fail('Yeni kod için süre dolmadı.', 429, 'OTP_TOO_EARLY');
    }
    pendingLogin = { ...pendingLogin, sendCount: pendingLogin.sendCount + 1 };
    lastCodeSentAt = Date.now();
    return delay({ kanal: 'sms', hedef: '+90 5** *** ** 12', ...otpTimes() }, 500);
  },

  async forgotPassword({ vergiNo }) {
    if (!/^\d{10,11}$/.test(vergiNo)) {
      return fail('Geçerli bir vergi numarası giriniz.', 400, 'INVALID_VERGI_NO');
    }
    return delay({ gecerlilikSn: 15 * 60 }, 600);
  },

  // Demo: "000000" hatalı kod senaryosunu gösterir.
  async resetPassword({ kod }) {
    if (!kod || kod === '000000') {
      return fail('Kod hatalı veya süresi dolmuş.', 401, 'RESET_CODE_INVALID');
    }
    return delay({ yeniSifre: 'Demo1234' }, 500);
  },

  // Demo: "00000000" hatalı mevcut şifre senaryosunu gösterir.
  async changePassword({ mevcutSifre, yeniSifre }) {
    if (!mevcutSifre || mevcutSifre === '00000000') {
      return fail('Mevcut şifreniz hatalı.', 400, 'CURRENT_PASSWORD_INVALID');
    }
    if (!yeniSifre || yeniSifre.length < 8) {
      return fail('Yeni şifre en az 8 karakter olmalıdır.', 400, 'WEAK_PASSWORD');
    }
    return delay(null, 500);
  },

  async logout() {
    storage.set(null);
    return delay(null, 100);
  },

  async me() {
    const firma = storage.get();
    if (!firma) return fail('Oturum bulunamadı.', 401, 'UNAUTHENTICATED', 50);
    return delay({ firma }, 50);
  },

  async selectFirm(firmaId) {
    const firma = storage.get();
    if (!firma) return fail('Oturum bulunamadı.', 401, 'UNAUTHENTICATED', 50);
    const target = (firma.firmalar || []).find((f) => String(f.id) === String(firmaId));
    if (!target) return fail('Bu firma kaydına erişim yetkiniz yok.', 403, 'FORBIDDEN');
    const next = { ...firma, firmaId: target.id, unvan: target.isim };
    storage.set(next);
    return delay({ firma: next }, 300);
  },

  // ---- Panel ----
  getDashboard: () => delay(mockDashboard),
  getConsumption: () => delay(mockConsumption),
  getTuketimRaporu: () => delay(mockTuketimRaporu),
  getAlerts: () => delay({ data: mockAlerts }),
  getInvoices: () => delay(mockInvoices),

  // Ara katman gibi: aralık kontrolü, dönem başı devri ve her satırda yürüyen bakiye.
  getHesapHareketleri({ baslangic, bitis }) {
    const error = rangeError(baslangic, bitis, tenantConfig.accountStatement.maxMonths);
    if (error) return fail(error, 400, 'BAD_RANGE');
    let bakiye = mockCariAcilis;
    mockCariHareketler
      .filter((h) => h.tarih < baslangic)
      .forEach((h) => (bakiye += h.borc - h.alacak));
    const devirBorc = Math.max(bakiye, 0);
    const satirlar = [
      {
        tarih: baslangic,
        fisNo: null,
        fisTuru: 'Devreden Durum',
        aciklama: null,
        borc: devirBorc,
        alacak: devirBorc - bakiye,
        bakiye,
        devir: true,
        ozet: false,
      },
    ];
    mockCariHareketler
      .filter((h) => h.tarih >= baslangic && h.tarih <= bitis)
      .forEach((h) => {
        bakiye = Math.round((bakiye + h.borc - h.alacak) * 100) / 100;
        satirlar.push({ ...h, bakiye, devir: false, ozet: false });
      });
    // Servis gibi sona hareket olmayan özet satırı
    satirlar.push({
      tarih: bitis,
      fisNo: null,
      fisTuru: 'CARİ HESAP ÖZETİ',
      aciklama: bakiye > 0 ? 'Bu carinin borcu vardır.' : 'Bu carinin borcu yoktur.',
      borc: 0,
      alacak: 0,
      bakiye,
      devir: false,
      ozet: true,
    });
    return delay({ baslangic, bitis, cariKod: mockCariKod, satirlar });
  },
  getApplicationTypes: () => delay({ data: mockApplicationTypes }),
  getApplications: () => delay({ data: applications }),

  async createApplication({ turId, firmaId, konu, detay, files }) {
    const tur = mockApplicationTypes.find((t) => t.id === turId);
    // Birden fazla parselde başvuru seçilen parselin kaydına açılır.
    const kayit = firmaId
      ? (storage.get()?.firmalar || []).find((f) => String(f.id) === String(firmaId))
      : null;
    const id = Math.max(...applications.map((a) => a.id)) + 1;
    const today = new Date();
    const yyyyMmDd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    applications = [
      {
        id,
        evrakNo: String(id),
        evrakTipi: tur?.ad || 'Başvuru',
        konu,
        detay,
        tarih: yyyyMmDd,
        durum: 'islemde',
        gun: 0,
        kanal: 'portal',
        ...(kayit?.parseller?.length && { kayitParsel: kayit.parseller.join(', ') }),
        talepDosyalari: files.map((f, i) => ({ id: `${id}-${i + 1}`, ad: f.name })),
        cevapDosyalari: [],
      },
      ...applications,
    ];
    return delay({ id, evrakNo: String(id) }, 900);
  },

  getKavaleto: () => delay({ data: mockKavaleto }),
  getEvselAtik: () => delay({ data: mockEvselAtik }),
  getKatiAtik: () => delay({ data: mockKatiAtik }),
  getKanalIzinleri: () => delay({ data: mockKanalIzinleri }),
  getFirmProfile: () => delay(mockFirmProfile),
  getIsgaliye: () => delay({ data: mockIsgaliye }),
  getNotifications: () => delay({ data: notifications }),

  async markAllNotificationsRead() {
    notifications = notifications.map((n) => ({ ...n, okundu: true }));
    return delay(null, 150);
  },

  getKep: () => delay({ data: mockKep }),
  getMessages: () => delay({ data: mockMessages }),
};
