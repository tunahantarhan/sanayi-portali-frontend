// Kurum (tenant) yapılandırması.
// Müşteriye göre değişen her şey burada durur; bileşenlere müşteri özel değer yazılmaz.
// Yeni bir OSB için bu dosya ve logo değiştirilerek aynı uygulama kullanılır.

import firmaLogo from './assets/firma-logo.png';
import firmaLogoAcik from './assets/firma-logo-acik.png';
import favicon from './assets/favicon.png';

export const tenantConfig = {
  name: 'İDOSB',
  fullName: 'İstanbul Deri Organize Sanayi Bölgesi',
  logo: firmaLogo,
  // Koyu (brand) zeminde kullanılan beyaz logo: giriş ve 404 başlığı. Verilmezse `logo` CSS ile
  // beyaza çevrilir. İDOSB'de düz beyaza çevirince deri şeklindeki "O" kayboluyordu; bu sürümde
  // deri yarı saydam, harfler beyaz (8 Aralık, Ahmet Bey "O harfini neden yuttuk").
  // Ortalanınca göz deri şeklini merkez alıyor; "SB" "İD"den geniş olduğu için deri 4 px solda
  // kalıyordu. Görselin solunda 8 px boşluk var, deri tam ortada (9 Aralık).
  logoLight: firmaLogoAcik,
  // Tarayıcı sekmesindeki ikon: logodaki deri şekli, kare kesilmiş hali.
  favicon,

  // Ana tema rengi. Tailwind'deki `brand` rengi bu değerden CSS değişkeni olarak üretilir
  // (bkz. src/theme.js), ayrıca elle eşitlemeye gerek yoktur.
  colors: {
    primary: '#83472F',
    primaryLight: '#A06148',
    primaryDark: '#663521',
  },

  // OSB iletişim bilgileri (Firmam ekranı ve "Şifremi unuttum" bilgisi).
  // Adres ideriosb.org.tr iletişim sayfasından. KEP sitede yok, OSB'den gelene kadar boş
  // kalır ve Firmam'da gösterilmez.
  contact: {
    adres: 'Kumpas Cad. No:19 Tuzla / İSTANBUL',
    telefon: '(0216) 394 14 80',
    eposta: 'info@ideriosb.org.tr',
    kep: '',
  },

  // Özellik anahtarları
  features: {
    // Sanal POS anlaşması gelene kadar kapalı. Açılınca faturalarda seçim ve toplu ödeme görünür.
    // Backend `odemeAktif` gönderirse o değer önceliklidir.
    payment: false,
    // Şifremi unuttum: kod e-postaya gider, kod doğruysa ERP yeni şifreyi e-postalar. 7 Aralık'taki
    // yanlış kodla şifre yenileme hatasını Saed Bey düzeltti. Kapalıyken "Şifremi Unuttum" OSB
    // iletişim bilgisini gösterir. Ara katmanda da PORTAL_PASSWORD_RESET=true gerekir.
    passwordReset: true,
    // Profil menüsünde "Şifre Değiştir" (ERP change-password). Yayın Ahmet Bey'in onayıyla (7 Aralık).
    passwordChange: true,
  },

  // Uyarı eşikleri (gün). Bitişine bu kadar gün kalan teminat ve izinler uyarı olarak gösterilir.
  warningThresholdDays: {
    teminat: 30,
    kanalIzni: 30,
  },

  // Doğrulama kodunun geçerlilik süresi (sn). Dizi kademeli süreye izin verir (n. kod n. değer,
  // sonrakiler son değer); şu an her kod 5 dk (9 Aralık, e-posta gecikmesi). Yeni kod, geçerli
  // kodun süresi dolunca istenebilir. Backend `gecerlilikSn` ve `yeniKodSn` gönderirse onlar önceliklidir.
  otpStepsSec: [300],

  // Yan menü. `to` iç sayfa, `href` dış bağlantıdır. `icon` değerleri Layout.jsx'teki ikon listesindedir.
  // `keywords`: üst bardaki aramada sayfayı bulduran ek kelimeler.
  // `requires`: sayfanın veri aldığı uçlar (api.js). Gerçek veriyle çalışan sürümde bunların hiçbiri
  // bağlı değilse sayfa menüden ve aramadan kalkar, adresi açılırsa "henüz açılmadı" bilgisi görünür.
  menu: [
    {
      to: '/panel',
      label: 'Ana Sayfa',
      icon: 'home',
      end: true,
      keywords: ['duyuru', 'tüketim', 'grafik', 'uyarı'],
    },
    {
      to: '/panel/faturalar',
      label: 'Faturalar',
      icon: 'invoice',
      keywords: ['elektrik', 'doğalgaz', 'su', 'atık su', 'yönetim gideri', 'çöp', 'ödeme', 'vade'],
    },
    {
      // Cari ekstre, Faturalar'ın altında ayrı başlık (Ahmet Bey, 15 Aralık)
      to: '/panel/hesap-hareketleri',
      label: 'Hesap Hareketleri',
      icon: 'ledger',
      requires: ['hesapHareketleri'],
      keywords: ['cari', 'ekstre', 'borç', 'alacak', 'bakiye', 'havale', 'ödeme', 'hesap'],
    },
    {
      // Eski portaldeki 12 aylık tüketim tablosu, solda ayrı başlık (Ahmet Bey, 16 Aralık)
      to: '/panel/tuketim-raporu',
      label: 'Yıllık Tüketim Raporu',
      icon: 'report',
      requires: ['tuketimRaporu'],
      keywords: [
        'tüketim',
        'rapor',
        'yıllık',
        'su',
        'atık su',
        'doğalgaz',
        'elektrik',
        'bedel',
        'kaynak',
      ],
    },
    {
      // 5 Aralık'a kadar "Hesap Durumu"; o ad borç/alacak dengesine ayrıldı (Ahmet Bey).
      to: '/panel/firma-bilgilendirme',
      label: 'Firma Bilgilendirme',
      icon: 'wallet',
      keywords: [
        'hesap durumu',
        'işgaliye',
        'borç',
        'vadesi geçmiş',
        'teminat',
        'eksik teminat',
        'dbs',
        'cari',
        'yazı',
      ],
    },
    {
      to: '/panel/kanal-baglanti',
      label: 'Kanal Bağlantı İzni',
      icon: 'permit',
      requires: ['kanalIzinleri'],
      keywords: ['kanal bağlantı izni', 'deşarj', 'kalite kontrol', 'izin belgesi', 'kalan gün'],
    },
    // Kavaleto menüden kaldırıldı, katı atıkla aynı iş (8 Aralık). Sayfa duruyor; geri açmak için:
    // { to: '/panel/kavaleto', label: 'Kavaleto İşlemleri', icon: 'truck', requires: ['kavaleto'] }
    {
      to: '/panel/evsel-atik',
      label: 'Evsel Atık',
      icon: 'trash',
      requires: ['evselAtik'],
      keywords: ['atık', 'konteyner', 'irsaliye'],
    },
    {
      to: '/panel/kati-atik',
      label: 'Katı Atık',
      icon: 'recycle',
      requires: ['katiAtik'],
      keywords: ['atık', 'çöp', 'çöp toplama'],
    },
    {
      to: '/panel/basvurular',
      label: 'Başvuru & Evrak Takip',
      icon: 'send',
      keywords: ['başvuru', 'evrak', 'talep', 'dilekçe', 'takip', 'osb', 'yazı'],
    },
    {
      to: '/panel/bilgilendirmeler',
      label: 'Bilgilendirmeler',
      icon: 'mail',
      requires: ['kep', 'messages'],
      keywords: ['kep', 'sms', 'e-posta', 'mesaj', 'tebligat'],
    },
    {
      to: '/panel/firmam',
      label: 'Firmam',
      icon: 'building',
      keywords: ['firma', 'parsel', 'nace', 'yetkili', 'iletişim'],
    },
  ],

  // Fatura grupları (sekmeler), bu sırayla; ilki açılışta seçilidir, "Tümü" sekmesi en sonda.
  // `tipler`, Logo dosya adındaki fatura tipi kodlarıdır. `digerleri: true` olan grup, başka gruba
  // girmeyen bütün tipleri de toplar (KAV dahil). Listede faturanın türü olarak grubun adı yazar.
  // ILAVE: klasörde PDF'i olmayan Logo faturaları (analiz, kira, elle kesilen hizmet faturaları...);
  // listede kalemlerinin adı yazar.
  invoiceGroups: [
    { key: 'elektrik_dogalgaz', label: 'Elektrik & Doğalgaz', tipler: ['ELK', 'GAZ'] },
    { key: 'su_diger', label: 'Su ve Diğer', tipler: ['SUK', 'ART'], digerleri: true },
    { key: 'ilave', label: 'İlave Faturalar', tipler: ['YON', 'COP', 'ILAVE'] },
  ],

  // Faturalarda gösterilecek son ay sayısı (Ahmet Bey: "son 12 ay yeterli").
  invoiceMonths: 12,

  // Hesap Hareketleri: açılışta son defaultMonths ay, kullanıcı en çok maxMonths aylık aralık
  // seçebilir (Ahmet Bey, 15 Aralık: "1 ay olsun, isterse değiştirsin, max 12 ay"). Ara katman
  // da 12 aydan uzun aralığı reddeder. presets: hızlı seçim düğmeleri (ay).
  accountStatement: {
    defaultMonths: 1,
    maxMonths: 12,
    presets: [1, 3, 6, 12],
  },

  // Listelerde bir sayfada gösterilecek kayıt sayısı (fazlası sonraki sayfalara geçer)
  pageSize: 10,

  // Firma Bilgilendirme sekmeleri ve sırası. `isgaliye` dışındakiler /alerts kayıtlarının `tur` değeridir.
  // Kaydı olmayan sekme gösterilmez; bir müşteride olmayan kaynak listeden çıkarılabilir.
  accountTabs: [
    { key: 'isgaliye', label: 'İşgaliye' },
    { key: 'vadesi_gecmis_borc', label: 'Vadesi Geçmiş Borç' },
    // Eksik teminat ve eksik DBS tek sekmede, ERP'deki "Teminat Eksikliği" ekranı gibi (27 Kasım)
    { key: 'eksik_teminat', label: 'Teminat Eksikliği' },
  ],

  // Başvuru & Evrak Takip'te bu yıldan eski kapanmış evraklar gösterilmez (Ahmet Bey, 8 Aralık:
  // "2023 yılına gerek yok"). Açık evraklar yılına bakılmadan görünür. null: hepsi gösterilir.
  applicationsFromYear: 2024,

  // Her sayfanın altında gösterilen not (Ahmet Bey, 27 Kasım). Boş bırakılırsa gösterilmez.
  footerNote: 'İDOSB Bölge Müdürlüğü kayıtları esastır.',

  // Giriş ekranının ve panelin altındaki bağlantılar, yeni sekmede açılır. `href` boş olanlar
  // gösterilmez. KVKK: İDOSB sitesindeki politika (Ahmet Bey, 17 Aralık: "Bunu ekleyelim sadece").
  footerLinks: [
    {
      label: 'Kişisel Verilerin Korunması ve İşlenmesi Politikası',
      href: 'https://www.ideriosb.org.tr/index.php?do=yasal-uyarilar/kisisel-verilerin-korunmasi-ve-islenmesi-politikasi',
    },
    { label: 'Gizlilik Politikası', href: null },
  ],
};
