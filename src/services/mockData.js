// Backend hazır olana kadar arayüzü besleyen mock veriler.
// Şekiller Backend Rehberi'ndeki API sözleşmesiyle aynıdır.
// Tüm veriler uydurmadır; gerçek firma verisi kullanılmaz (repo herkese açık).

const pad = (n) => String(n).padStart(2, '0');

// Bugünden n gün sonrası/öncesi, "YYYY-MM-DD"
const day = (offset) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

// Şu andan n dakika önce, ISO 8601
const minutesAgo = (n) => new Date(Date.now() - n * 60000).toISOString();

// Bu aydan n ay önce, "YYYY-MM"
const month = (offset) => {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - offset);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};

export const mockFirm = {
  unvan: 'Örnek Deri Sanayi ve Tic. A.Ş.',
  vergiNo: '1234567890',
  firmaId: 101,
  // Vergi numarasına bağlı firma kayıtları. Birden fazlaysa ana sayfada parsel seçimi çıkar.
  firmalar: [{ id: 101, isim: 'Örnek Deri Sanayi ve Tic. A.Ş.', parseller: ['A-12'] }],
};

// Tüketim: son 12 ay, tür başına tesisat (suda tesisat ve kalite) serileri. Uydurma veri.
// Doğalgaz aboneliği olmayan firmalarda `dogalgaz` gelmez ve grafiği gösterilmez.
const monthly = (values) => values.map((miktar, i) => ({ ay: month(11 - i), miktar }));
export const mockConsumption = {
  turler: {
    elektrik: {
      birim: 'kWh',
      seriler: [
        {
          id: 'X-101',
          ad: 'Tesisat X-101',
          aylar: monthly([41, 43, 40, 38, 45, 50, 53, 52, 46, 44, 42, 46].map((v) => v * 1000)),
        },
        {
          id: 'X-102',
          ad: 'Tesisat X-102',
          aylar: monthly([12, 12, 11, 10, 13, 15, 16, 16, 14, 13, 12, 13].map((v) => v * 1000)),
        },
      ],
    },
    su: {
      birim: 'm³',
      seriler: [
        {
          id: 'X-101-1',
          ad: 'X-101 · 1. Kalite',
          aylar: monthly([62, 65, 60, 58, 70, 74, 80, 78, 69, 66, 64, 67]),
        },
        {
          id: 'X-101-2',
          ad: 'X-101 · 2. Kalite',
          aylar: monthly([1500, 1580, 1490, 1420, 1700, 1810, 1900, 1880, 1690, 1620, 1580, 1660]),
        },
        {
          id: 'X-101-atik',
          ad: 'X-101 · Atık Su',
          toplamaGirmez: true,
          aylar: monthly([1480, 1560, 1470, 1400, 1680, 1790, 1880, 1850, 1670, 1600, 1560, 1640]),
        },
      ],
    },
    dogalgaz: {
      birim: 'kWh',
      seriler: [
        {
          id: 'X-101',
          ad: 'Tesisat X-101',
          aylar: monthly(
            [170, 160, 140, 110, 80, 60, 50, 55, 75, 110, 150, 165].map((v) => v * 1000)
          ),
        },
      ],
    },
  },
};

// Yıllık Tüketim Raporu: tüketim grafiğindeki serilerden, uydurma birim fiyatlarla (KDV dahil).
// Son ayın faturası ödenmemiş sayılır: bedeli null (servis ödenmemiş faturanın kalem tutarını vermiyor).
const RAPOR_FIYAT = { su1: 62.5, su2: 25.25, atiksu: 60, dogalgaz: 2.1, elektrik: 4.72 };
const RAPOR_SERILERI = [
  { tesisatNo: 'X-101', tur: 'su1', seri: mockConsumption.turler.su.seriler[0] },
  { tesisatNo: 'X-101', tur: 'su2', seri: mockConsumption.turler.su.seriler[1] },
  { tesisatNo: 'X-101', tur: 'atiksu', seri: mockConsumption.turler.su.seriler[2] },
  { tesisatNo: 'X-101', tur: 'dogalgaz', seri: mockConsumption.turler.dogalgaz.seriler[0] },
  { tesisatNo: 'X-101', tur: 'elektrik', seri: mockConsumption.turler.elektrik.seriler[0] },
  { tesisatNo: 'X-102', tur: 'elektrik', seri: mockConsumption.turler.elektrik.seriler[1] },
];
const RAPOR_KALEMLERI = {
  su1: { ad: '1. Kalite Su', birim: 'm³' },
  su2: { ad: '2. Kalite Su', birim: 'm³' },
  atiksu: { ad: 'Atık Su', birim: 'm³' },
  dogalgaz: { ad: 'Doğalgaz', birim: 'kWh' },
  elektrik: { ad: 'Elektrik', birim: 'kWh' },
};
export const mockTuketimRaporu = {
  cariKod: 'K.X-1.101',
  aylar: Array.from({ length: 12 }, (_, i) => month(11 - i)),
  tesisatlar: ['X-101', 'X-102'].map((tesisatNo) => ({
    tesisatNo,
    kalemler: RAPOR_SERILERI.filter((r) => r.tesisatNo === tesisatNo).map(({ tur, seri }) => ({
      tur,
      ...RAPOR_KALEMLERI[tur],
      aylar: seri.aylar.map(({ ay, miktar }, i) => ({
        ay,
        miktar,
        bedel:
          i === seri.aylar.length - 1 ? null : Math.round(miktar * RAPOR_FIYAT[tur] * 100) / 100,
      })),
    })),
  })),
};

export const mockDashboard = {
  duyurular: [
    {
      id: 1,
      tur: 'kritik',
      baslik: 'Yaklaşan Fatura Son Ödeme Tarihi',
      ozet: 'Elektrik faturalarının son ödeme tarihi yaklaşmaktadır. Gecikme faizi uygulanmaması için ödemelerinizi vadesinde tamamlayınız.',
      icerik:
        'Bölgemiz genelinde enerji tedarik sürekliliğini korumak adına tüm abonelerimizin vadesi geçmiş elektrik faturalarını en geç ay sonuna kadar kapatmaları önemle rica olunur.',
      tarih: minutesAgo(60 * 20),
      dosya: true,
    },
    {
      id: 2,
      tur: 'bilgi',
      baslik: 'Tarife Güncellemesi',
      ozet: 'Yönetim kurulu kararıyla su birim fiyatlarında ve atık su bedellerinde güncelleme yapılmıştır.',
      icerik:
        'Yeni tarife ayrıntılarına ve arıtma tesisi deşarj parametre katsayılarına resmi web sitemizden veya Bölge Müdürlüğü ilan panosundan ulaşabilirsiniz.',
      tarih: minutesAgo(60 * 50),
    },
    {
      id: 3,
      tur: 'uyari',
      baslik: 'Planlı Trafo Bakımı',
      ozet: '3. Cadde trafo merkezindeki revizyon çalışması nedeniyle kısa süreli kesinti yaşanacaktır.',
      icerik:
        'Hafta sonu 09:00 - 13:00 saatleri arasında jeneratör devreye alma testleri yapılacaktır. Hassas üretim hatlarınız için gerekli önlemleri alınız.',
      tarih: minutesAgo(60 * 24 * 4),
    },
    {
      id: 4,
      tur: 'bilgi',
      baslik: 'Portal Yenilendi',
      ozet: 'Sanayici portalımız yeni arayüzüyle hizmetinizde.',
      icerik:
        'Faturalarınıza, başvurularınıza ve teminat bilgilerinize artık tek ekrandan ulaşabilirsiniz. Görüş ve önerilerinizi Bölge Müdürlüğü ile paylaşabilirsiniz.',
      tarih: minutesAgo(60 * 24 * 9),
    },
  ],
};

// Vadesi geçmiş borç ve teminat eksikliği (her biri en son kayıt). Yoksa boş dizi gelir ve ekranda hiç görünmez.
// tarih, cariKod, parsel, yaziSayisi ve türe özel tutarlar yalnızca Firma Bilgilendirme tablolarında kullanılır.
export const mockAlerts = [
  {
    id: 'borc-1',
    tur: 'vadesi_gecmis_borc',
    baslik: 'Vadesi geçmiş borç',
    aciklama: 'Vadesi geçmiş ödenmemiş borcunuz bulunmaktadır.',
    tutar: 2150,
    sonTarih: null,
    tarih: day(-12),
    cariKod: 'O.DEMO.1.1001',
    parsel: 'A-1',
    yaziSayisi: 'DEMO-2026-101',
    bakiye: 3400,
    vadesiGelmemis: 1250,
    dosyalar: [{ id: 'borc-1-0', ad: 'borc-bildirimi.pdf' }],
  },
  {
    // Eksik teminat ve eksik DBS tek kayıt (ERP'deki "Teminat Eksikliği" satırı gibi)
    id: 'et-1',
    tur: 'eksik_teminat',
    baslik: 'Teminat eksikliği',
    aciklama: 'Teminatınızın tamamlanması gerekmektedir.',
    tutar: 150000,
    sonTarih: null,
    tarih: day(-5),
    cariKod: 'O.DEMO.1.1001',
    parsel: 'A-1',
    yaziSayisi: null,
    dbs: 300000,
    eksikDbs: 50000,
    kalanDbs: 250000,
    teminat: 250000,
    istenen: 400000,
    karsilama: 62.5,
    dosyalar: [{ id: 'et-1-0', ad: 'teminat-yazisi.pdf' }],
  },
];

// Hesap hareketleri: son 13 ayın cari hareketleri, eskiden yeniye. Devir satırı ve bakiye
// mockApi'de seçilen aralığa göre hesaplanır. Uydurma veri.
export const mockCariKod = 'K.X-1.101';
// İlk hareketten önceki bakiye (borç)
export const mockCariAcilis = 18450;

// Bu aydan n ay önce, ayın gün. günü ("YYYY-MM-DD"); bugünden sonrası gelmez.
const monthDay = (offset, gun) => {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - offset);
  d.setDate(gun);
  return d <= new Date() ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : null;
};

const ELEKTRIK_TL = [
  48210, 51340, 46120, 42980, 50110, 55870, 61240, 60450, 53300, 49870, 47620, 51980, 50240,
];
const SU_TL = [3120, 3260, 2980, 2870, 3410, 3650, 3980, 3890, 3420, 3290, 3150, 3330, 3270];
const AIDAT_TL = 4250;

export const mockCariHareketler = ELEKTRIK_TL.flatMap((elektrik, i) => {
  const offset = ELEKTRIK_TL.length - 1 - i;
  const no = String(i + 1).padStart(4, '0');
  const fatura = (gun, ek, aciklama, borc) => ({
    tarih: monthDay(offset, gun),
    fisNo: `OSB-${no}-${ek}`,
    fisTuru: 'Satış Faturası',
    aciklama,
    borc,
    alacak: 0,
  });
  return [
    fatura(3, 'E', 'Elektrik ve doğalgaz faturası', elektrik),
    fatura(4, 'S', 'Su ve atık su faturası', SU_TL[i]),
    fatura(4, 'Y', 'Yönetim aidatı', AIDAT_TL),
    {
      tarih: monthDay(offset, 18),
      fisNo: `HVL-${no}`,
      fisTuru: 'Gelen Havale',
      aciklama: 'Fatura ödemesi',
      borc: 0,
      // Son aylardan birinde eksik ödeme: bakiye borçta kalır
      alacak: elektrik + SU_TL[i] + AIDAT_TL - (offset === 2 ? 6000 : 0),
    },
  ].filter((h) => h.tarih);
});

export const mockInvoices = {
  odemeAktif: false,
  data: [
    {
      id: 'f1',
      tip: 'ELK',
      faturaNo: 'OSB2026000000101',
      belge: true,
      // Logo fatura kalemleri (akordeonda gösterilir)
      kalemler: [
        {
          kod: 'ELK-001',
          aciklama: 'Elektrik Tüketim Bedeli',
          tesisatNo: '1000001',
          miktar: 4200,
          birim: 'kWh',
          tutar: 9870.5,
        },
        {
          kod: 'ELK-002',
          aciklama: 'TEİAŞ İletim Bedeli',
          tesisatNo: '1000001',
          miktar: 4200,
          birim: 'kWh',
          tutar: 512.4,
        },
        {
          kod: 'ELK-003',
          aciklama: 'Belediye Tüketim Vergisi',
          tesisatNo: '1000001',
          miktar: null,
          birim: null,
          tutar: 98.7,
        },
      ],
      donem: month(1),
      tarih: day(-20),
      sonOdeme: day(10),
      tesisatNo: '1000001',
      tutar: 12450.0,
      durum: 'bekliyor',
    },
    {
      id: 'f2',
      tip: 'GAZ',
      donem: month(1),
      tarih: day(-20),
      sonOdeme: day(10),
      tesisatNo: '1000002',
      tutar: 980.0,
      durum: 'bekliyor',
    },
    {
      id: 'f3',
      tip: 'SUK',
      faturaNo: 'OSB2026000000102',
      belge: true,
      donem: month(1),
      tarih: day(-20),
      sonOdeme: day(10),
      tesisatNo: '1000003',
      tutar: 320.5,
      durum: 'bekliyor',
    },
    {
      id: 'f4',
      tip: 'ART',
      donem: month(1),
      tarih: day(-20),
      sonOdeme: day(10),
      tesisatNo: '1000003',
      tutar: 410.75,
      durum: 'bekliyor',
    },
    {
      id: 'f5',
      tip: 'YON',
      donem: month(1),
      tarih: day(-20),
      sonOdeme: day(15),
      tesisatNo: null,
      tutar: 2150.0,
      durum: 'bekliyor',
    },
    {
      id: 'f6',
      tip: 'COP',
      donem: month(1),
      tarih: day(-20),
      sonOdeme: day(15),
      tesisatNo: null,
      tutar: 640.0,
      durum: 'bekliyor',
    },
    {
      id: 'f7',
      tip: 'ELK',
      donem: month(2),
      tarih: day(-50),
      sonOdeme: day(-20),
      tesisatNo: '1000001',
      tutar: 11800.0,
      durum: 'odendi',
    },
    {
      id: 'f8',
      tip: 'SUK',
      donem: month(2),
      tarih: day(-50),
      sonOdeme: day(-20),
      tesisatNo: '1000003',
      tutar: 300.0,
      durum: 'odendi',
    },
    {
      id: 'f9',
      tip: 'YON',
      donem: month(2),
      tarih: day(-50),
      sonOdeme: day(-12),
      tesisatNo: null,
      tutar: 2150.0,
      durum: 'gecikmis',
    },
    {
      id: 'f10',
      tip: 'ELK',
      donem: month(3),
      tarih: day(-80),
      sonOdeme: day(-50),
      tesisatNo: '1000001',
      tutar: 14200.0,
      durum: 'odendi',
    },
    // Daha eski aylar (4-13 ay önce); 13 ay öncesi Faturalar listesindeki son 12 ayın dışında kalır.
    ...[4, 5, 6, 7, 8, 9, 10, 11, 12, 13].flatMap((n, i) => [
      {
        id: `f-elk-${n}`,
        tip: 'ELK',
        donem: month(n),
        tarih: day(-20 - n * 30),
        sonOdeme: day(10 - n * 30),
        tesisatNo: '1000001',
        tutar: [13500, 12100, 10200, 10800, 11500, 11000, 12800, 13900, 14600, 15100][i],
        durum: 'odendi',
      },
      {
        id: `f-gaz-${n}`,
        tip: 'GAZ',
        donem: month(n),
        tarih: day(-20 - n * 30),
        sonOdeme: day(10 - n * 30),
        tesisatNo: '1000002',
        tutar: [600, 400, 350, 380, 520, 760, 900, 1150, 1400, 1250][i],
        durum: 'odendi',
      },
      {
        id: `f-suk-${n}`,
        tip: 'SUK',
        donem: month(n),
        tarih: day(-20 - n * 30),
        sonOdeme: day(10 - n * 30),
        tesisatNo: '1000003',
        tutar: [340.2, 365.8, 390.1, 402.5, 371.3, 333.9, 318.4, 305.6, 296.7, 310.2][i],
        durum: 'odendi',
      },
    ]),
    {
      id: 'f-kav-1',
      tip: 'KAV',
      donem: month(1),
      tarih: day(-25),
      sonOdeme: day(5),
      tesisatNo: '200-001',
      tutar: 4.5,
      durum: 'bekliyor',
    },
    // Klasörde PDF'i olmayan Logo faturası (İlave Faturalar sekmesi)
    {
      id: 'L-OSB2026000000103',
      tip: 'ILAVE',
      faturaNo: 'OSB2026000000103',
      aciklama: 'Analiz Bedeli',
      donem: month(1),
      tarih: day(-15),
      sonOdeme: day(12),
      tesisatNo: null,
      tutar: 3600,
      durum: null,
      belge: true,
      pdf: false,
      kalemler: [
        {
          kod: 'ANZ-001',
          aciklama: 'Analiz Bedeli',
          tesisatNo: null,
          miktar: 1,
          birim: 'ADET',
          tutar: 3600,
        },
      ],
    },
  ],
};

// ERP `evrak-tipler` servisinden gelir.
export const mockApplicationTypes = [
  {
    id: 1,
    ad: 'Kanal Bağlantı İzni',
    aciklama: 'Kanal bağlantı izni alma veya yenileme başvurusu.',
  },
  {
    id: 2,
    ad: 'Sayaç ve Okuma Hata Bildirimi',
    aciklama: 'Yanlış veya eksik okunduğunu düşündüğünüz sayaçlar için.',
  },
  {
    id: 3,
    ad: 'Altyapı ve Arıza Talebi',
    aciklama: 'Elektrik, su ve doğalgaz altyapısındaki arızalar.',
  },
  {
    id: 4,
    ad: 'Genel Dilekçe',
    aciklama: 'Diğer istek ve şikayetleriniz için standart dilekçe.',
  },
  {
    id: 5,
    ad: 'Abonelik Başvurusu',
    aciklama: 'Yeni elektrik, su veya doğalgaz aboneliği.',
  },
  { id: 6, ad: 'Abonelik İptali', aciklama: 'Mevcut aboneliğin sonlandırılması.' },
  { id: 7, ad: 'Yapı Ruhsatı', aciklama: 'Yeni yapı veya ek bina ruhsat başvurusu.' },
  { id: 8, ad: 'İskan Başvurusu', aciklama: 'Yapı kullanma izin belgesi başvurusu.' },
  { id: 9, ad: 'Tadilat İzni', aciklama: 'Mevcut yapıda değişiklik izni.' },
  {
    id: 10,
    ad: 'Bölgeye Araç Giriş İzni',
    aciklama: 'Lojistik araçların bölgeye giriş kayıtları.',
  },
  {
    id: 11,
    ad: 'Teminat İadesi',
    aciklama: 'Teminat mektubu veya nakit teminat iadesi.',
  },
  {
    id: 12,
    ad: 'Unvan Değişikliği',
    aciklama: 'Firma unvanı değişikliğinin bildirilmesi.',
  },
  {
    id: 13,
    ad: 'Kiracı Bildirimi',
    aciklama: 'Parselde faaliyet gösteren kiracının bildirilmesi.',
  },
  { id: 14, ad: 'Arıtma Numune Talebi', aciklama: 'Atık su numune alma talebi.' },
  { id: 15, ad: 'İşgaliye Başvurusu', aciklama: 'Ortak alan kullanım izni.' },
  { id: 16, ad: 'Fatura İtirazı', aciklama: 'Fatura tutarına itiraz.' },
];

export const mockApplications = [
  {
    id: 4530,
    evrakNo: '4530',
    evrakTipi: 'Kazı Formu',
    konu: 'Parsel önü fiber altyapı kazısı',
    tarih: day(-6),
    durum: 'islemde',
    gun: 6,
    kanal: 'portal',
    talepDosyalari: [{ id: '4530-1', ad: 'kazi-basvurusu.pdf' }],
    cevapDosyalari: [],
    // Kazı formunun bölüm onayları (ERP: kazi-formlari, flags)
    kaziFormu: {
      id: 51,
      onaylar: [
        ['Altyapı', true],
        ['Elektrik', true],
        ['Su', true],
        ['Doğalgaz', true],
        ['Peyzaj', true],
        ['Fiber', false],
        ['Muhasebe', true],
        ['İmar ve Ruhsat', true],
        ['Arıtma', false],
        ['İdari', true],
      ].map(([bolum, tamam]) => ({ bolum, tamam })),
      indirilebilir: false,
    },
  },
  {
    id: 4512,
    evrakNo: '4512',
    evrakTipi: 'Sayaç ve Okuma Hata Bildirimi',
    konu: 'Elektrik sayacı okuma farkı',
    tarih: day(-11),
    durum: 'islemde',
    gun: 3,
    kanal: 'portal',
    talepDosyalari: [
      { id: '4512-1', ad: 'dilekce.pdf' },
      { id: '4512-2', ad: 'sayac-fotografi.jpg' },
    ],
    cevapDosyalari: [],
  },
  {
    id: 4470,
    evrakNo: '4470',
    evrakTipi: 'Kanal Bağlantı İzni',
    konu: 'Kanal bağlantı izni yenileme',
    tarih: day(-17),
    durum: 'kapali',
    gun: 0,
    kanal: 'portal',
    talepDosyalari: [{ id: '4470-1', ad: 'basvuru.pdf' }],
    cevapDosyalari: [{ id: '4470-9', ad: 'izin-belgesi.pdf' }],
  },
  {
    id: 4391,
    evrakNo: '4391',
    evrakTipi: 'Genel Dilekçe',
    konu: 'Parsel önü yol bakımı talebi',
    tarih: day(-30),
    durum: 'islemde',
    gun: 12,
    kanal: 'dilekce',
    talepDosyalari: [{ id: '4391-1', ad: 'dilekce.pdf' }],
    cevapDosyalari: [],
  },
  {
    id: 4202,
    evrakNo: '4202',
    evrakTipi: 'Genel Dilekçe',
    konu: 'Otopark düzenlemesi talebi',
    tarih: day(-53),
    durum: 'kapali',
    gun: 0,
    kanal: 'dilekce',
    talepDosyalari: [{ id: '4202-1', ad: 'dilekce.pdf' }],
    cevapDosyalari: [{ id: '4202-9', ad: 'cevap-yazisi.pdf' }],
  },
  // OSB'nin firmanın başvurusu olmadan gönderdiği yazılar: yalnızca giden (cevap) dosyası olur.
  {
    id: 4433,
    evrakNo: '4433',
    evrakTipi: 'Eksik Teminat Bildirimi',
    konu: 'Teminat güncelleme bildirimi',
    tarih: day(-9),
    durum: 'kapali',
    gun: 0,
    kanal: 'osb',
    talepDosyalari: [],
    cevapDosyalari: [{ id: '4433-9', ad: 'bildirim.pdf' }],
  },
  {
    id: 4356,
    evrakNo: '4356',
    evrakTipi: 'Vadesi Geçmiş Borç Bildirimi',
    konu: 'Ödenmemiş fatura hatırlatması',
    tarih: day(-38),
    durum: 'kapali',
    gun: 0,
    kanal: 'osb',
    talepDosyalari: [],
    cevapDosyalari: [{ id: '4356-9', ad: 'bildirim.pdf' }],
  },
];

// Yalnızca onaylanan kavaleto kayıtları gelir.
export const mockKavaleto = [
  {
    id: 41,
    sevkNo: 'KVT-0041',
    sevkTarihi: day(-13),
    miktarTon: 14.25,
    aracPlaka: '34 XX 0001',
    malzemeKodu: '200-087',
    dosyaId: 'k41',
  },
  {
    id: 38,
    sevkNo: 'KVT-0038',
    sevkTarihi: day(-20),
    miktarTon: 22.8,
    aracPlaka: '34 XX 0002',
    malzemeKodu: '200-087',
    dosyaId: 'k38',
  },
  {
    id: 31,
    sevkNo: 'KVT-0031',
    sevkTarihi: day(-31),
    miktarTon: 18.1,
    aracPlaka: '34 XX 0003',
    malzemeKodu: '200-087',
    dosyaId: 'k31',
  },
  {
    id: 27,
    sevkNo: 'KVT-0027',
    sevkTarihi: day(-37),
    miktarTon: 9.6,
    aracPlaka: '34 XX 0004',
    malzemeKodu: '200-087',
    dosyaId: null,
  },
];

// Haftalık konteyner alımları (uydurma). Ek dosya çoğu kayıtta yoktur.
export const mockEvselAtik = [3, 2, 4, 3, 1, 2, 3, 2, 4, 2, 3, 1].map((adet, i) => ({
  id: 901 - i,
  tarih: day(-4 - i * 7),
  atikTuru: 'Evsel Atık',
  tasimaSekli: 'Konteyner',
  parsel: 'X-1',
  adet,
  form: true,
  dosya: i === 2,
}));

// Çöp toplama kayıtları (uydurma).
export const mockKatiAtik = [1.15, 0.9, 1.4, 0.75, 1.05].map((ton, i) => ({
  id: 701 - i,
  tarih: day(-2 - i * 7),
  irsaliyeNo: String(9100 - i * 13),
  atikCinsi: 'Örnek Geri Dönüşüm Katı Atık Konteyner Girişi',
  tasimaSekli: 'Konteyner',
  parsel: 'X-1',
  miktarTon: ton,
  faturaNo: null,
  dosyalar: i === 4 ? [] : [{ id: '1', ad: 'Tartı İrsaliyesi' }],
}));

// Kanal bağlantı ve deşarj izin belgeleri (uydurma).
export const mockKanalIzinleri = [
  {
    id: 41,
    evrakNo: '2026000141',
    tur: 'kanal_baglanti',
    turAd: 'Kanal Bağlantı İzin Belgesi',
    durum: 'acik',
    durumText: 'Açık',
    basvuruTarihi: day(-340),
    onayTarihi: day(-335),
    bitisTarihi: day(24),
    belgeler: [
      { id: '1', ad: 'EK-1.pdf' },
      { id: '2', ad: 'EK-2.pdf' },
    ],
  },
  {
    id: 40,
    evrakNo: '2026000140',
    tur: 'kalite_kontrol',
    turAd: 'Kalite Kontrol İzin Belgesi',
    durum: 'acik',
    durumText: 'Açık',
    basvuruTarihi: day(-410),
    onayTarihi: day(-400),
    bitisTarihi: day(-45),
    belgeler: [],
  },
];

export const mockFirmProfile = {
  unvan: mockFirm.unvan,
  vergiNo: mockFirm.vergiNo,
  vergiDairesi: 'Örnek V.D.',
  aboneNo: 'ABN-000123',
  smsTebligat: { aktif: true, telefon: '+90 5** *** ** 12' },
  nace: { kod: '15.11.01', aciklama: 'Derinin tabaklanması ve işlenmesi' },
  yetkili: { adSoyad: 'Ayşe Örnek', telefon: null, eposta: 'iletisim@ornekderi.example' },
  yerler: [
    {
      unvan: mockFirm.unvan,
      adres: 'Örnek OSB, 1. Cadde No:1 / Tuzla',
      parseller: ['A-1'],
      tesisatlar: ['Elektrik 100001', 'Su 200001'],
    },
    {
      unvan: 'Örnek Deri Sanayi A.Ş. 2. Tesis',
      adres: 'Örnek OSB, 2. Cadde No:5 / Tuzla',
      parseller: ['B-7'],
      tesisatlar: ['Elektrik 100002'],
    },
  ],
  teminatlar: [
    {
      id: 1,
      tur: 'teminat_mektubu',
      banka: 'Örnek Bankası',
      belgeNo: 'TM-000001',
      tutar: 1500000,
      bitisTarihi: day(5),
    },
    {
      id: 2,
      tur: 'dbs',
      banka: 'Deneme Bankası',
      belgeNo: null,
      tutar: 750000,
      bitisTarihi: null,
    },
  ],
};

// Uydurma işgaliye kayıtları (ERP isgaliye servisinin sözleşmeye çevrilmiş hali)
export const mockIsgaliye = [
  {
    id: 2,
    durum: 'onaylandi',
    durumText: 'Onaylandı',
    tur: 'Araç',
    parsel: 'A-1',
    miktar: 2,
    birim: 'Adet',
    baslangic: day(-20),
    bitis: day(-6),
    gun: 15,
    tutar: 1800,
    faturaNo: null,
    faturaTarihi: null,
    aciklama: 'Ortak yol kenarına araç park edilmesi.',
    dosyalar: [{ id: '0', ad: 'tutanak.pdf', boyut: 120000 }],
  },
  {
    id: 1,
    durum: 'faturalandi',
    durumText: 'Faturalandı',
    tur: 'Alan',
    parsel: 'A-1',
    miktar: 12.5,
    birim: 'm2',
    baslangic: day(-75),
    bitis: day(-72),
    gun: 4,
    tutar: 2250,
    faturaNo: 'OSB-DEMO-0001',
    faturaTarihi: day(-60),
    aciklama: 'Ortak alana malzeme konulması.',
    dosyalar: [
      { id: '0', ad: 'tutanak.pdf', boyut: 98000 },
      // Çok fotoğraflı kayıt: dosyalar satırın altında açılır.
      ...Array.from({ length: 18 }, (_, i) => ({
        id: String(i + 1),
        ad: `ornek-saha-fotografi-${pad(i + 1)}.jpg`,
        boyut: 240000 + i * 27000,
      })),
    ],
  },
];

export const mockNotifications = [
  {
    id: 1,
    tur: 'uyari',
    baslik: 'Teminat Süresi',
    aciklama: 'Teminat mektubunuzun bitimine 5 gün kaldı.',
    zaman: minutesAgo(10),
    okundu: false,
  },
  {
    id: 2,
    tur: 'fatura',
    baslik: 'Yeni Fatura',
    aciklama: 'Elektrik faturanız sisteme yansıdı.',
    zaman: minutesAgo(120),
    okundu: false,
  },
  {
    id: 3,
    tur: 'bilgi',
    baslik: 'Başvuru Güncellendi',
    aciklama: '4470 numaralı başvurunuz sonuçlandı.',
    zaman: minutesAgo(60 * 26),
    okundu: true,
  },
];

// OSB'nin firmaya gönderdiği KEP yazıları
export const mockKep = [
  {
    id: 301,
    konu: 'Teminat tamamlama hakkında',
    gonderen: 'Bölge Müdürlüğü',
    tarih: minutesAgo(60 * 24 * 3),
    ozet: 'Elektrik tüketim artışı nedeniyle teminat tutarınızın güncellenmesi gerekmektedir.',
    ekler: [{ id: '301-1', ad: 'yazi.pdf' }],
  },
  {
    id: 287,
    konu: 'Planlı bakım çalışması',
    gonderen: 'Teknik İşler Müdürlüğü',
    tarih: minutesAgo(60 * 24 * 12),
    ozet: 'Arıtma tesisinde yapılacak planlı bakım çalışmasına ilişkin bilgilendirme.',
    ekler: [],
  },
];

// Firmaya gönderilen SMS ve e-postalar (gönderim kaydı)
export const mockMessages = [
  {
    id: 9001,
    kanal: 'sms',
    hedef: '+90 5** *** ** 12',
    konu: null,
    icerik: 'Sayın üyemiz, elektrik faturanız düzenlenmiştir. Son ödeme tarihi ay sonudur.',
    tarih: minutesAgo(60 * 2),
    durum: 'iletildi',
  },
  {
    id: 9000,
    kanal: 'eposta',
    hedef: 'f***@ornek.com.tr',
    konu: 'Teminat tamamlama hakkında',
    icerik:
      'Elektrik tüketim artışı nedeniyle teminat tutarınızın güncellenmesi gerekmektedir. Ayrıntılar KEP ile iletilmiştir.',
    tarih: minutesAgo(60 * 24 * 3),
    durum: 'iletildi',
  },
  {
    id: 8990,
    kanal: 'sms',
    hedef: '+90 5** *** ** 12',
    konu: null,
    icerik: 'Planlı trafo bakımı nedeniyle hafta sonu kısa süreli kesinti yaşanacaktır.',
    tarih: minutesAgo(60 * 24 * 4),
    durum: 'basarisiz',
  },
];
