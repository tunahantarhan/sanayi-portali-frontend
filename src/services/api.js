// Sayfaların ve Layout'un veri aldığı tek katman.
// Her fonksiyon, portal backend'indeki (Fastify) bir uç noktaya karşılık gelir.
// Uç noktaların ayrıntılı sözleşmesi: Backend Rehberi (notlar/, git dışında).
//
// USE_MOCK açıkken (varsayılan) veriler mockApi'den gelir; VITE_USE_MOCK=false ile gerçek backend kullanılır.

import { http, buildApiUrl, isMockFor } from './http';
import { mockApi } from './mockApi';

const get = (url) => http.get(url).then((r) => r.data);
const post = (url, body, config) => http.post(url, body, config).then((r) => r.data);

// Kod isteyen uçlarda ERP kodu gönderene kadar bekler (ara katman 60 sn'ye kadar bekliyor).
const CODE_REQUEST = { timeout: 75000 };

// ---- Giriş ----

// POST /api/auth/login  { vergiNo, sifre } -> { kanal, hedef, gecerlilikSn, yeniKodSn }
// gecerlilikSn: kodun geçerliliği, yeniKodSn: yeni kod istemek için bekleme. Şu an ikisi aynı:
// her kod 300 sn.
// 429: TOO_MANY_ATTEMPTS (kısa sürede çok fazla deneme; mesaj bekleme süresini yazar).
export const login = (vergiNo, sifre) =>
  isMockFor('auth')
    ? mockApi.login({ vergiNo, sifre })
    : post('/auth/login', { vergiNo, sifre }, CODE_REQUEST);

// POST /api/auth/verify  { kod } -> { firma }  (+ oturum cookie'si)
// 429: OTP_LOCKED (kod çok fazla hatalı girildi, yeni kod gerekir) veya TOO_MANY_ATTEMPTS
export const verifyCode = (kod) =>
  isMockFor('auth') ? mockApi.verify({ kod }) : post('/auth/verify', { kod });

// POST /api/auth/resend -> { kanal, hedef, gecerlilikSn, yeniKodSn }
export const resendCode = () =>
  isMockFor('auth') ? mockApi.resend() : post('/auth/resend', undefined, CODE_REQUEST);

// Şifremi unuttum, 1. adım: POST /api/auth/forgot { vergiNo } -> { gecerlilikSn }
// Kayıtlı e-postaya kod gider; şifre bu adımda değişmez. Vergi numarası kayıtlı değilse de aynı
// yanıt döner. 429: TOO_MANY_ATTEMPTS veya OTP_TOO_EARLY.
export const forgotPassword = (vergiNo) =>
  isMockFor('auth')
    ? mockApi.forgotPassword({ vergiNo })
    : post('/auth/forgot', { vergiNo }, CODE_REQUEST);

// Şifremi unuttum, 2. adım: POST /api/auth/reset { vergiNo, kod } -> { yeniSifre | null }
// Kod doğruysa ERP yeni şifreyi üretip kayıtlı e-postaya gönderir. ERP yeni şifreyi yanıtta da
// döndürürse giriş formu onunla doldurulur.
// 401: RESET_CODE_INVALID, 429: TOO_MANY_ATTEMPTS.
export const resetPassword = (vergiNo, kod) =>
  isMockFor('auth')
    ? mockApi.resetPassword({ vergiNo, kod })
    : post('/auth/reset', { vergiNo, kod }, CODE_REQUEST);

// Şifre değiştirme (giriş yapmış firma): POST /api/auth/change-password { mevcutSifre, yeniSifre } -> 204
// 400: CURRENT_PASSWORD_INVALID veya WEAK_PASSWORD (mesaj kuralı yazar), 429: TOO_MANY_ATTEMPTS.
export const changePassword = (mevcutSifre, yeniSifre) =>
  isMockFor('auth')
    ? mockApi.changePassword({ mevcutSifre, yeniSifre })
    : post('/auth/change-password', { mevcutSifre, yeniSifre });

// POST /api/auth/logout -> 204
export const logout = () => (isMockFor('auth') ? mockApi.logout() : post('/auth/logout'));

// GET /api/auth/me -> { firma } | 401
// firma: { unvan, vergiNo, firmaId, firmalar: [{ id, isim, parseller }] }. Vergi numarasına bağlı
// birden fazla firma kaydı varsa firmalar listesinde hepsi gelir, firmaId seçili olanıdır.
export const getSession = () => (isMockFor('auth') ? mockApi.me() : get('/auth/me'));

// POST /api/auth/firma { firmaId } -> { firma }. Seçili firma kaydını değiştirir; backend yalnızca
// oturumdaki vergi numarasına bağlı kayıtları kabul eder (403).
export const selectFirm = (firmaId) =>
  isMockFor('auth') ? mockApi.selectFirm(firmaId) : post('/auth/firma', { firmaId });

// ---- Ana sayfa ----

// GET /api/dashboard -> { duyurular: [{ id, tur, baslik, ozet, icerik?, tarih, dosya? }] }
//   Kaynak: ERP duyuru servisi. dosya true ise ek fileUrls.announcementFile ile indirilir.
export const getDashboardData = () =>
  isMockFor('dashboard') ? mockApi.getDashboard() : get('/dashboard');

// GET /api/consumption -> { turler: { elektrik?, su?, dogalgaz? } }
//   her tür: { birim, seriler: [{ id, ad, aylar: [{ ay: 'YYYY-MM', miktar }] }] }  (son 12 ay)
//   Seri: firmanın bir tesisatı (suda tesisat + kalite; atık su ayrı seri). Aboneliği olmayan tür
//   gönderilmez. toplamaGirmez: true olan seri (atık su) kartın üstündeki toplama eklenmez.
// Kaynak: ERP fatura-rapor servisi (Logo fatura kalemleri, son 2 yıl; Saed Bey 2 Aralık). Sayılan
//   kalemler: ELK-001-B, DGT-001 (kWh); SU-001, SU-002 ve ATIKSU kalemleri (m³). Eşleme: erpMappers.mapConsumption.
export const getConsumption = () =>
  isMockFor('consumption') ? mockApi.getConsumption() : get('/consumption');

// GET /api/alerts -> { data: [{ id, tur, baslik, aciklama, tutar, sonTarih, dosyalar, kayitParsel? }] }
//   Vergi numarasına bağlı bütün firma kayıtlarının uyarıları gelir; birden fazla kayıt varsa her
//   uyarıda kaydın parselleri `kayitParsel` olarak bulunur (işgaliye kayıtlarında da).
export const getAlerts = () =>
  (isMockFor('alerts') ? mockApi.getAlerts() : get('/alerts')).then((r) => r.data);

// ---- Faturalar ----

// GET /api/invoices -> { odemeAktif, data: [{ id, tip, donem, tarih, sonOdeme, tesisatNo, tutar, durum,
//   faturaNo?, belge?, kalemler?, aciklama?, pdf? }] }
//   kalemler: [{ kod, aciklama, tesisatNo, miktar, birim, tutar }] (Logo fatura kalemleri)
//   Sunucuda liste klasördeki PDF'lerden okunur (tutar KDV dahil). Fatura, ERP fatura-rapor'daki
//   Logo faturasıyla eşleşirse faturaNo, sonOdeme, kalemler ve belge: true eklenir; belge (HTML)
//   fileUrls.invoiceDocument(faturaNo) ile açılır. Eşleşmeyen Logo faturaları da satır olur
//   (pdf: false: klasörde PDF'i yok): tüketim faturası kendi tipiyle (ELK, GAZ, SUK), diğerleri
//   tip: 'ILAVE' (aciklama = kalem adları). tutar = Logo toplamı (KDV dahil). Kalem tutarı KDV dahil.
export const getInvoices = () => (isMockFor('invoices') ? mockApi.getInvoices() : get('/invoices'));

// ---- Hesap Hareketleri ----

// GET /api/hesap-hareketleri?baslangic=YYYY-MM-DD&bitis=YYYY-MM-DD -> { baslangic, bitis, cariKod,
//   satirlar: [{ tarih, fisNo, fisTuru, aciklama, borc, alacak, bakiye, devir, ozet }] }
//   Seçili firma kaydının (parsel) cari ekstresi, tarih sırasıyla. İlk satır genelde dönem başı
//   devri (devir: true, fisTuru "Devreden Durum"). Sonda servisin özet satırı olabilir (ozet: true,
//   fisTuru "CARİ HESAP ÖZETİ"; hareket değil). bakiye = borç - alacak; pozitifse firmanın borcu.
//   Aralık en çok 12 ay; aşarsa ya da tarih geçersizse 400 BAD_RANGE.
// Kaynak: ERP cari-ekstre servisi (Logo cari hareketleri; Gökhan Bey, 15 Aralık).
export const getHesapHareketleri = ({ baslangic, bitis }) =>
  isMockFor('hesapHareketleri')
    ? mockApi.getHesapHareketleri({ baslangic, bitis })
    : get(`/hesap-hareketleri?${new URLSearchParams({ baslangic, bitis })}`);

// ---- Yıllık Tüketim Raporu ----

// GET /api/tuketim-raporu -> { cariKod, aylar: ['YYYY-MM' x12, eskiden yeniye], tesisatlar: [{
//   tesisatNo, kalemler: [{ tur: 'su1'|'su2'|'atiksu'|'dogalgaz'|'elektrik', ad, birim,
//   aylar: [{ ay, miktar, bedel }] }] }] }
//   Seçili firma kaydının (parsel) son 12 ayı, tesisat başına. Kalemin aylar dizisinde yalnızca
//   faturası olan aylar bulunur. miktar tüketim grafiğiyle aynı; bedel o türün faturadaki bütün
//   kalemlerinin tutarı (KDV dahil), bilinmiyorsa null (ödenmemiş faturada kalem tutarı gelmiyor).
// Kaynak: ERP fatura-rapor (Logo faturaları).
export const getTuketimRaporu = () =>
  isMockFor('tuketimRaporu') ? mockApi.getTuketimRaporu() : get('/tuketim-raporu');

// ---- Başvuru & Evrak Takip ----

// GET /api/applications/types -> { data: [{ id, ad, aciklama }] } (ekran alfabetik sıralar)
export const getApplicationTypes = () =>
  (isMockFor('applicationTypes') ? mockApi.getApplicationTypes() : get('/applications/types')).then(
    (r) => r.data
  );

// GET /api/applications -> { data: [{ id, evrakNo, evrakTipi, konu, tarih, durum, gun, kanal,
//   talepDosyalari: [{ id, ad }], cevapDosyalari: [...] }] }
//   durum: 'islemde' (Açık) | 'kapali' (Kapandı); gun: açık kalınan gün, kapanan evrakta 0
//   kanal: 'portal' | 'dilekce' | 'osb' | null (osb: firmanın başvurusu olmadan OSB'nin gönderdiği evrak)
//   kaziFormu?: { id, onaylar: [{ bolum, tamam }], indirilebilir }  (evrak bir kazı formuna aitse;
//   bölüm onayları, hepsi tamamlanınca form fileUrls.kaziForm ile indirilir)
export const getApplications = () =>
  (isMockFor('applications') ? mockApi.getApplications() : get('/applications')).then(
    (r) => r.data
  );

// POST /api/applications (multipart/form-data: turId, konu, detay, files[]) -> { id, evrakNo }
// firmaId: birden fazla parseli olan firmada başvurunun açılacağı kayıt; ara katman yalnızca
// oturumdaki kayıtlardan birini kabul eder (403). Tek parselde gönderilmez.
export const submitApplication = ({ turId, firmaId, konu, detay, files }) => {
  if (isMockFor('applicationSubmit'))
    return mockApi.createApplication({ turId, firmaId, konu, detay, files });
  const form = new FormData();
  form.append('turId', String(turId));
  if (firmaId != null) form.append('firmaId', String(firmaId));
  form.append('konu', konu);
  form.append('detay', detay);
  files.forEach((file) => form.append('files[]', file));
  return http.post('/applications', form).then((r) => r.data);
};

// ---- Kavaleto ----

// GET /api/kavaleto -> { data: [{ id, sevkNo, sevkTarihi, miktarTon, malzemeKodu?, aracPlaka?, dosyaId }] }
// Sunucuda fatura klasöründeki KAV dosyalarından okunur (kavaleto sevk kayıtları, miktar ton).
export const getKavaletoList = () =>
  (isMockFor('kavaleto') ? mockApi.getKavaleto() : get('/kavaleto')).then((r) => r.data);

// ---- Evsel Atık ----

// GET /api/evsel-atik -> { data: [{ id, tarih, atikTuru, tasimaSekli, parsel, adet, form, dosya }] }
//   Son 12 ayın onaylı kayıtları. form ve dosya true ise fileUrls.evselAtikForm / evselAtikDosya ile iner.
export const getEvselAtikList = () =>
  (isMockFor('evselAtik') ? mockApi.getEvselAtik() : get('/evsel-atik')).then((r) => r.data);

// ---- Katı Atık (çöp toplama) ----

// GET /api/kati-atik -> { data: [{ id, tarih, irsaliyeNo, atikCinsi, tasimaSekli, parsel,
//   miktarTon, faturaNo, dosyalar: [{ id, ad }] }] }
//   Son 12 ayın onaylı kayıtları; değeri gelmeyen alanın sütunu gizlenir.
export const getKatiAtikList = () =>
  (isMockFor('katiAtik') ? mockApi.getKatiAtik() : get('/kati-atik')).then((r) => r.data);

// ---- Kanal bağlantı izni ----

// GET /api/kanal-izinleri -> { data: [{ id, evrakNo, tur, turAd, durum, durumText, basvuruTarihi,
//   onayTarihi, bitisTarihi, belgeler: [{ id, ad }] }] }
//   Kanal bağlantı ve deşarj (kalite kontrol vb.) izin belgeleri; yalnızca üç onayı tamamlanmış
//   kayıtlar gelir. belgeler, izne bağlı evrakın Başvuru & Evrak Takip'te görünen dosyalarıdır
//   (imzasız ERP formu gönderilmez), her biri fileUrls.kanalIzinBelge ile iner; yoksa liste boştur.
//   Kalan gün ve süre uyarısı bitisTarihi'nden hesaplanır (utils/warnings.js).
export const getKanalIzinleri = () =>
  (isMockFor('kanalIzinleri') ? mockApi.getKanalIzinleri() : get('/kanal-izinleri')).then(
    (r) => r.data
  );

// GET /api/kanal-izinleri/uyarilar -> { data: [...] }  aynı kayıtlar, ama vergi numarasına bağlı
//   bütün parsellerden, belgeler olmadan; birden fazla parsel varsa her kayıtta kayitParsel.
//   Ana sayfadaki süre uyarıları bundan üretilir (seçili parsel değişse de aynı uyarılar görünür).
export const getKanalIzinUyarilari = () =>
  (isMockFor('kanalIzinleri') ? mockApi.getKanalIzinleri() : get('/kanal-izinleri/uyarilar')).then(
    (r) => r.data
  );

// ---- Firmam ----

// GET /api/firm/profile -> { unvan, vergiNo, nace, yetkili, yerler, teminatlar? }
// teminatlar gönderilmezse kartı gösterilmez. Kanal izni kartı /kanal-izinleri'nden gelir.
export const getFirmProfile = () =>
  isMockFor('firmProfile') ? mockApi.getFirmProfile() : get('/firm/profile');

// GET /api/firm/isgaliye -> { data: [{ id, durum, durumText, tur, parsel, miktar, birim,
//   baslangic, bitis, gun, tutar, faturaNo, faturaTarihi, aciklama, dosyalar: [{ id, ad, boyut }] }] }
export const getIsgaliye = () =>
  (isMockFor('isgaliye') ? mockApi.getIsgaliye() : get('/firm/isgaliye')).then((r) => r.data);

// ---- Bildirimler ----

// GET /api/notifications -> { data: [...] }
export const getNotifications = () =>
  (isMockFor('notifications') ? mockApi.getNotifications() : get('/notifications')).then(
    (r) => r.data
  );

// POST /api/notifications/mark-read -> 204
export const markAllNotificationsAsRead = () =>
  isMockFor('notifications')
    ? mockApi.markAllNotificationsRead()
    : post('/notifications/mark-read');

// ---- Bilgilendirmeler ----

// KEP, SMS ve e-posta ERP'de tek servisten gelir (kep-sms-email); ara katman kanala göre ayırır.
// Yalnızca gönderilmiş kayıtlar döner. Metin düz yazıdır (HTML değil).

// GET /api/kep -> { data: [{ id, konu, gonderen, tarih, ozet, ekler: [{ id, ad }] }] }
export const getKepMessages = () =>
  (isMockFor('kep') ? mockApi.getKep() : get('/kep')).then((r) => r.data);

// GET /api/messages -> { data: [{ id, kanal, hedef, konu, icerik, tarih, durum, ekler? }] }
//   (firmaya gönderilen SMS ve e-postalar; kanal: 'sms' | 'eposta'; hedef ve gonderen gelmeyebilir)
export const getSentMessages = () =>
  (isMockFor('messages') ? mockApi.getMessages() : get('/messages')).then((r) => r.data);

// Ana sayfa için son bilgilendirmeler (KEP + SMS/e-posta), duyuru listesi biçiminde:
// -> { duyurular: [{ id, tur, baslik, ozet, tarih }] }  (duyuru servisi yokken ana sayfada gösterilir)
export const getRecentNotices = async (limit = 8) => {
  const [kep, messages] = await Promise.all([getKepMessages(), getSentMessages()]);
  const items = [
    ...kep.map((k) => ({
      id: `kep-${k.id}`,
      tur: 'bilgi',
      baslik: k.konu || 'KEP yazısı',
      ozet: k.ozet || '',
      tarih: k.tarih,
    })),
    ...messages.map((m) => ({
      id: `mesaj-${m.id}`,
      tur: 'bilgi',
      baslik: m.konu || 'Bilgilendirme',
      ozet: m.icerik || '',
      tarih: m.tarih,
    })),
  ];
  items.sort((a, b) => String(b.tarih || '').localeCompare(String(a.tarih || '')));
  return { duyurular: items.slice(0, limit) };
};

// ---- Dosya indirme ----
// İndirmeler cookie ile yetkilendirilen düz GET isteğidir. Mock modda gerçek dosya yoktur (null döner).
// Backend her istekte dosyanın oturumdaki firmaya ait olduğunu kontrol eder.

const fileUrl = (endpoint, path) => (isMockFor(endpoint) ? null : buildApiUrl(path));

export const fileUrls = {
  invoicePdf: (invoiceId) =>
    isMockFor('invoices') ? null : buildApiUrl(`/invoices/${encodeURIComponent(invoiceId)}/pdf`),
  invoiceDocument: (faturaNo) =>
    fileUrl('invoices', `/invoices/logo/${encodeURIComponent(faturaNo)}/belge`),
  applicationFile: (applicationId, fileId) =>
    isMockFor('applications')
      ? null
      : buildApiUrl(
          `/applications/${encodeURIComponent(applicationId)}/files/${encodeURIComponent(fileId)}`
        ),
  kaziForm: (applicationId) =>
    isMockFor('applications')
      ? null
      : buildApiUrl(`/applications/${encodeURIComponent(applicationId)}/kazi-formu`),
  kavaletoPdf: (kavaletoId) =>
    fileUrl('kavaleto', `/kavaleto/${encodeURIComponent(kavaletoId)}/pdf`),
  evselAtikForm: (kayitId) =>
    fileUrl('evselAtik', `/evsel-atik/${encodeURIComponent(kayitId)}/form`),
  evselAtikDosya: (kayitId) =>
    fileUrl('evselAtik', `/evsel-atik/${encodeURIComponent(kayitId)}/dosya`),
  kanalIzinBelge: (kayitId, belgeId) =>
    fileUrl(
      'kanalIzinleri',
      `/kanal-izinleri/${encodeURIComponent(kayitId)}/belgeler/${encodeURIComponent(belgeId)}`
    ),
  katiAtikFile: (kayitId, fileId) =>
    fileUrl(
      'katiAtik',
      `/kati-atik/${encodeURIComponent(kayitId)}/files/${encodeURIComponent(fileId)}`
    ),
  isgaliyeFile: (kayitId, fileId) =>
    isMockFor('isgaliye')
      ? null
      : buildApiUrl(
          `/firm/isgaliye/${encodeURIComponent(kayitId)}/files/${encodeURIComponent(fileId)}`
        ),
  alertFile: (fileId) =>
    isMockFor('alerts') ? null : buildApiUrl(`/alerts/files/${encodeURIComponent(fileId)}`),
  announcementFile: (duyuruId) =>
    fileUrl('dashboard', `/dashboard/duyurular/${encodeURIComponent(duyuruId)}/dosya`),
  kepAttachment: (kepId, fileId) =>
    fileUrl('kep', `/kep/${encodeURIComponent(kepId)}/files/${encodeURIComponent(fileId)}`),
  messageAttachment: (messageId, fileId) =>
    fileUrl(
      'messages',
      `/messages/${encodeURIComponent(messageId)}/files/${encodeURIComponent(fileId)}`
    ),
};
