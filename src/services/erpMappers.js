// ERP yanıtlarını portalin API sözleşmesine çeviren saf fonksiyonlar.
//
// Şu an yalnızca yerel ERP ara katmanı (dev-tools/erpDevProxy.js) kullanıyor. ERP ileride
// giriş token'ını kabul eder ve frontend servisleri doğrudan çağırırsa api.js de bunları kullanır;
// böylece sayfalar ve sözleşme değişmez. Bu dosyada anahtar, adres veya gizli bilgi bulunmaz.

export const num = (v) => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));

// "FATURALANDI" -> "faturalandi": durumlar sözleşmede küçük harf ASCII anahtardır.
export const statusKey = (text) =>
  (text || '')
    .toLocaleLowerCase('tr')
    .replace(/ı/g, 'i')
    .replace(/ş/g, 's')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/\s+/g, '_');

const titleTr = (text) =>
  (text || '').toLocaleLowerCase('tr').replace(/^\p{L}/u, (c) => c.toLocaleUpperCase('tr'));

// ---- Uyarı dosyaları ----
// Dosya kimliği "<kaynak>-<kayıtId>-<index|slot>" biçimindedir, ör. isg-507-0, et-22-0.
// Kaynaklar: isg (işgaliye), et (eksik teminat), borc (vadesi geçmiş borç), dbs (eksik DBS).

export const ALERT_FILE_KEYS = { isg: 'index', et: 'slot', borc: 'slot', dbs: 'slot' };

export const alertFileIdPattern = /^(isg|et|borc|dbs)-(\d+)-(\d+)$/;

// Takip yazılarının adı ERP'de çoğu zaman rastgele bir koddur (ör. 8f59c432….pdf, 30 Kasım);
// o durumda evrak takibindeki gibi sıradan ad verilir: "EK-1.pdf".
const CODE_NAME = /^[0-9a-f]{16,}(\.\w+)?$/i;
const alertFileName = (adi, i) => {
  if (adi && !CODE_NAME.test(adi)) return adi;
  const ext = /\.(\w+)$/.exec(adi || '')?.[1];
  return `EK-${i + 1}${ext ? `.${ext.toLowerCase()}` : ''}`;
};

const toFiles = (source, kayit) =>
  (kayit.dosyalar || [])
    .filter((d) => !d.bulunamadi)
    .map((d, i) => ({
      id: `${source}-${kayit.id}-${d[ALERT_FILE_KEYS[source]]}`,
      ad: alertFileName(d.adi, i),
    }));

// ---- Başvuru türleri ----

// ERP: { data: [{ id, isim, aciklama }] } -> { data: [{ id, ad, aciklama }] }
export const mapApplicationTypes = (erp) => ({
  data: (erp.data || []).map((t) => ({
    id: t.id,
    ad: t.isim,
    aciklama: t.aciklama || '',
  })),
});

// ---- Firma profili ----

// ERP detay servisi bir vergi no için birden fazla kayıt dönebiliyor; her biri "yerler" altında.
// Teminat ve kanal izni bu serviste yok, alan gönderilmez (ekran ilgili kartları gizler).
// ERP parsel adlarının başında "p:" öneki geliyor ("p:G-2"); ekranda "Parsel G-2" yazılır (8 Aralık).
const parselAdi = (isim) =>
  String(isim ?? '')
    .replace(/^\s*p\s*:\s*/i, '')
    .trim() || null;

export const mapFirmProfile = (erp, vergiNo) => {
  const kayitlar = erp.data || [];
  const ilk = kayitlar[0] || {};
  const yetkili =
    ilk.k_isimsoyisim || ilk.k_tel || ilk.k_email
      ? {
          adSoyad: ilk.k_isimsoyisim || null,
          telefon: ilk.k_tel || null,
          eposta: ilk.k_email || null,
        }
      : null;
  return {
    unvan: ilk.isim || '',
    vergiNo,
    nace: ilk.nace_kodu ? { kod: ilk.nace_kodu.kodu, aciklama: ilk.nace_kodu.aciklama } : null,
    yetkili,
    yerler: kayitlar.map((k) => ({
      unvan: k.isim,
      adres: k.adres || null,
      parseller: uniq((k.parseller || []).map((p) => parselAdi(p.isim))),
      tesisatlar: (k.tesisatlar || []).map((t) => t.isim),
    })),
  };
};

// ---- İşgaliye ----
// Firmanın tüm kayıtları (faturalanan/onaylanan) Firmam'da liste olarak gösterilir.

export const mapIsgaliye = (k) => ({
  id: k.id,
  durum: statusKey(k.durum_text),
  durumText: titleTr(k.durum_text),
  tur: k.turu_text || null,
  parsel: k.parsel_adi || null,
  miktar: num(k.miktar),
  birim: k.birim || null,
  baslangic: k.baslangic_t || null,
  bitis: k.bitis_t || null,
  gun: num(k.gun),
  tutar: num(k.fatura_tutar),
  faturaNo: k.fatura_no || null,
  faturaTarihi: k.fatura_t || null,
  aciklama: k.aciklama || '',
  dosyalar: (k.dosyalar || [])
    .filter((d) => !d.bulunamadi)
    .map((d) => ({ id: String(d.index), ad: d.adi, boyut: num(d.boyut) })),
});

// ---- Uyarılar ----

const yaziSayisi = (k) => (k.evrak_sayi ? ` Yazı sayısı: ${k.evrak_sayi}.` : '');

// Üç uyarı kaynağında ortak alanlar: kayıt (yazı) tarihi, cari hesap, parsel ve yazı sayısı.
// Firma Bilgilendirme tablolarında gösterilir; ana sayfadaki uyarı kartı yalnızca tutar ve dosyayı kullanır.
const alertCommon = (k) => ({
  tarih: k.tarih || null,
  cariKod: k.cari_no || k.veri?.CARIKOD || null,
  parsel: k.veri?.PARSEL || null,
  yaziSayisi: k.evrak_sayi || null,
});

// Vadesi geçmiş borç: tutar ERP'nin vadesi geçmiş bakiyesi (bakiye = finans.vadesi_gecmis).
export const mapGecmisBorc = (k) => ({
  id: `borc-${k.id}`,
  tur: 'vadesi_gecmis_borc',
  baslik: 'Vadesi geçmiş borç',
  aciklama: `Vadesi geçmiş ödenmemiş borcunuz bulunmaktadır.${yaziSayisi(k)}`,
  tutar: num(k.bakiye) ?? num(k.finans?.vadesi_gecmis),
  sonTarih: null,
  ...alertCommon(k),
  bakiye: num(k.finans?.bakiye),
  vadesiGelmemis: num(k.finans?.vadesi_gelmemis),
  dosyalar: toFiles('borc', k),
});

// Teminat eksikliği: eksik teminat ve eksik DBS kayıtları ERP'deki "Teminat Eksikliği" ekranındaki
// gibi tek satırda gösterilir (DBS, eksik DBS, kalan DBS, teminat, talep edilen, eksik teminat,
// karşılama oranı). DBS ve teminat eksikliği aynı konudur; bir firmada ikisi birden olmaz
// (Ahmet Bey, 27 Kasım). Kayıt hangi servisten geldiyse (et/dbs) dosyası oradan indirilir.
const firstNum = (...values) => values.map(num).find((v) => v != null) ?? null;

// DBS değerleri DBS servisinde `dbs` nesnesinde, eksik teminat servisinde Logo verisinde (`veri`)
// gelir: DBSLIMITI, EKSIKDBSLIMITI, KALANDBSLIMITI (28 Kasım, sunucudaki örnek yanıt).
// Karşılama oranı ERP'nin hesapladığı `oran_yuzde`; yoksa teminat / talep edilen.
export const mapTeminatEksikligi = (k, kaynak) => {
  const dbs = firstNum(k.dbs?.dbs_limit, k.veri?.DBSLIMITI);
  const eksikDbs = firstNum(k.dbs?.dbs_eksik, k.veri?.EKSIKDBSLIMITI);
  const kalanDbs =
    firstNum(k.veri?.KALANDBSLIMITI) ?? (dbs != null && eksikDbs != null ? dbs - eksikDbs : null);
  const teminat = num(k.teminat);
  const istenen = num(k.teminat_talep);
  const eksik =
    firstNum(k.teminat_eksik, k.dbs?.eksik_kalan_erp, k.dbs?.eksik_kalan, k.teminat_eksik_kolon) ??
    (istenen != null && teminat != null ? istenen - teminat : null);
  return {
    id: `${kaynak}-${k.id}`,
    tur: 'eksik_teminat',
    baslik: 'Teminat eksikliği',
    aciklama: `Teminatınızın tamamlanması gerekmektedir.${yaziSayisi(k)}`,
    tutar: eksik != null ? Math.max(eksik, 0) : null,
    sonTarih: null,
    ...alertCommon(k),
    dbs,
    eksikDbs,
    kalanDbs,
    teminat,
    istenen,
    karsilama:
      firstNum(k.oran_yuzde) ?? (teminat != null && istenen ? (teminat / istenen) * 100 : null),
    dosyalar: toFiles(kaynak, k),
  };
};

// "Her zaman en son tarihli takip kaydına bakılır" (Ahmet Bey, 27 Kasım): tarihe, eşitse id'ye göre.
const byLatest = (a, b) =>
  String(b.k.tarih || '').localeCompare(String(a.k.tarih || '')) || Number(b.k.id) - Number(a.k.id);
const latestOf = (...sources) =>
  sources.flatMap(([kaynak, list]) => (list || []).map((k) => ({ kaynak, k }))).sort(byLatest)[0] ||
  null;

// Tamamlanacak bir tutar yoksa uyarı gösterilmez: ERP takip listesinde olup eksiği 0 olan kayıt
// (ör. teminatı talep edileni aşan firma) "tamamlanması gerekmektedir, ₺0" diye görünüyordu (28 Kasım).
// Eksik DBS tek başına uyarı sayılmaz: DBS teminatın parçasıdır, teminat karşılanıyorsa eksik yoktur.
// Tutar bilinmiyorsa (null) kayıt gösterilir.
const hasShortfall = (alert) => alert.tutar == null || alert.tutar > 0;

// Üç uyarı kaynağının ERP listelerinden sözleşmedeki { data: [...] } yanıtı: en son vadesi geçmiş
// borç kaydı ve eksik teminat ile eksik DBS kayıtlarından en son tarihli olan; eksiği olmayan atlanır.
export const mapAlerts = ({ borc = [], et = [], dbs = [] }) => {
  const sonBorc = latestOf(['borc', borc]);
  const sonTeminat = latestOf(['et', et], ['dbs', dbs]);
  return {
    data: [
      sonBorc && mapGecmisBorc(sonBorc.k),
      sonTeminat && mapTeminatEksikligi(sonTeminat.k, sonTeminat.kaynak),
    ].filter((alert) => alert && hasShortfall(alert)),
  };
};

// ---- Başvurular (evrak) ----
// ERP: GET /api/v1/evrak/{firmaId} -> { data: [{ id, evrak_no, evrak_konusu, evrak_detayi, evrak_tipi,
//   evrak_tipi_isim, durum, durum_text, gun, gelen_t, evrak_gd_t, created_at, sportal_gelen,
//   dosyalar: [{ detay_id, gg_id, evrak_tipi, evrak_tipi_text, gonderme_turu, gonderme_turu_text,
//   imzali, boyut, mime, bulunamadi, indir_url }] }] }
// 27 Kasım'dan beri firmaya ait tüm evraklar gelir (Saed Bey); hepsi listelenir (Ahmet Bey).
// Dosya: GET /api/v1/evrak-dosya/{evrakId}/{detay_id}. Listede dosya adı yok.

// Dosya türü: 1 Gelen Evrak (firmanın talebi), 2 Giden Evrak (OSB'nin cevabı).
const GIDEN_EVRAK = 2;
const isGiden = (d) => Number(d.evrak_tipi) === GIDEN_EVRAK;

// OSB'nin (ERP'nin) giden dosyası yalnızca gönderme türü doluysa gösterilir; hangisi olduğu
// önemli değil (kargo/kurye, ıslak imza, e-imza/KEP, elden, e-mail). Gönderme türü boş giden dosya
// listelenmez. Firmanın verdiği gelen dosyalarda gönderme türüne bakılmaz (10 Aralık, kullanıcı).
const hasGondermeTuru = (d) =>
  String(d.gonderme_turu_text ?? '').trim() !== '' ||
  (d.gonderme_turu != null && d.gonderme_turu !== '' && Number(d.gonderme_turu) !== 0);
// Giden dosya ayrıca imzalı olmalı: ERP `imzali` alanını giden dosya Evrak Yönetim departmanınca
// eklendiyse true gönderir (11 Aralık, Saed Bey). Amaç imza yerleri boş belgenin firmaya gitmemesi
// (Ahmet Bey). Alan gelmezse ya da false ise dosya gizlenir.
const isImzali = (d) => d.imzali === true || d.imzali === 1 || d.imzali === '1';
const isSharedGiden = (d) => hasGondermeTuru(d) && isImzali(d);
// Word ve Excel dosyaları düzenlenebilir taslaktır, imza taşımaz; firmaya gösterilmez (10 Aralık,
// sunucuda bir evrakta üzerinde hiçbir işlem olmayan .docx görüldü). PDF ve görseller kalır.
const OFFICE_MIMES = new Set([
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
]);
const isAvailable = (d) => !d.bulunamadi && d.detay_id != null && !OFFICE_MIMES.has(d.mime);
const isVisibleFile = (d) => isAvailable(d) && (!isGiden(d) || isSharedGiden(d));

// Durum ERP'deki durumdur: KAPANDI/KAPALI ise "kapali", diğer her durumda "islemde" (ekranda Açık).
// Kapanan evrakın gün sayısı her zaman 0 (Ahmet Bey, 27 Kasım). Gideni olan evrak ERP'de açık
// olabildiği için "gideni varsa kapandı" kuralı 27 Kasım 17:20'de kaldırıldı (Saed Bey, Ahmet Bey).
const CLOSED_STATUSES = new Set(['kapandi', 'kapali']);
const isClosed = (k) => CLOSED_STATUSES.has(statusKey(k.durum_text));

const MIME_EXT = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/msword': 'doc',
};

// Firmaya gösterilen dosyalar: firmanın kendi verdiği (gelen) dosyalar ve OSB'nin gönderme türü dolu,
// imzalı giden dosyaları (10-11 Aralık; kanal izni de aynı listeyi kullanır). İndirme yalnızca bunlara
// izinlidir.
// Sözleşmedeki dosya id'si ERP'nin detay id'sidir. Gönderme türü ekranda yazılmaz (Ahmet Bey, 27 Kasım).
export const applicationFiles = (k) =>
  (k.dosyalar || []).filter(isVisibleFile).map((d) => ({
    id: String(d.detay_id),
    mime: d.mime,
    boyut: num(d.boyut),
    cevap: isGiden(d),
  }));

// Dosya adı gelmediği için kaydın içindeki sıradan ad üretilir: "EK-1.pdf" (ekranda da EK-1, EK-2).
const toApplicationFile = ({ id, mime, boyut }, i) => {
  const ext = MIME_EXT[mime];
  return { id, ad: `EK-${i + 1}${ext ? `.${ext}` : ''}`, boyut };
};

// Evrakın geliş kanalı (Saed Bey, 27 Kasım 17:29): `sportal_gelen` yalnızca 1 ya da 0/null gelir.
// 1 = portaldan (POST) açılan evrak; 0/null = ERP'de eklenen evrak, etiketsiz kalır ve
// "Başvurularım"da görünür. ERP'dekilerin ayrıca ayrılıp ayrılmayacağına Ahmet Bey karar verecek.
const ERP_CHANNELS = { 1: 'portal' };
const applicationChannel = (k) => ERP_CHANNELS[Number(k.sportal_gelen)] || null;

export const mapApplication = (k) => {
  // Ekrandaki sırayla (önce talep, sonra cevap) numaralanır: EK-1, EK-2...
  const all = applicationFiles(k);
  const files = [...all.filter((f) => !f.cevap), ...all.filter((f) => f.cevap)];
  const named = files.map(toApplicationFile);
  const closed = isClosed(k);
  return {
    id: k.id,
    evrakNo: String(k.evrak_no ?? k.id),
    evrakTipi: k.evrak_tipi_isim || 'Başvuru',
    konu: k.evrak_konusu || '',
    tarih: k.gelen_t || k.created_at || null,
    durum: closed ? 'kapali' : 'islemde',
    gun: closed ? 0 : num(k.gun),
    kanal: applicationChannel(k),
    talepDosyalari: named.filter((_, i) => !files[i].cevap),
    cevapDosyalari: named.filter((_, i) => files[i].cevap),
  };
};

export const mapApplications = (erp) => ({ data: (erp.data || []).map(mapApplication) });

// ---- Kazı formları ----
// ERP: GET /api/v1/kazi-formlari/{firmaId} -> { data: [{ id, id_firmalar, id_c_evrakyonetim, durum,
//   toplam_tutar, has_form, indir_url, flags: { altyapi, elektrik, ... }, created_at }] }  (27 Kasım)
// Dosya: GET /api/v1/kazi-formlari-dosya/{id}?firma_id={firmaId}
// Kazı formu açılınca ERP'de evrak da açılır; portal ayrı ekran göstermez, formun bölüm onaylarını
// ilgili evrakın satırında gösterir (Ahmet Bey, 27 Kasım). Bölüm işini bitirince 1, bekleyen 0;
// hepsi 1 olunca form indirilebilir (Saed Bey).

const KAZI_BOLUMLERI = {
  altyapi: 'Altyapı',
  elektrik: 'Elektrik',
  su: 'Su',
  dogalgaz: 'Doğalgaz',
  peyzaj: 'Peyzaj',
  fiber: 'Fiber',
  muhasebe: 'Muhasebe',
  imarveruhsat: 'İmar ve Ruhsat',
  aritma: 'Arıtma',
  idari: 'İdari',
};

const kaziOnaylari = (k) =>
  Object.entries(k.flags || {}).map(([key, v]) => ({
    bolum: KAZI_BOLUMLERI[key] || key,
    tamam: Number(v) === 1,
  }));

// Form, bütün bölümler onayladıysa ve ERP'de dosyası varsa indirilebilir.
export const isKaziFormReady = (k) => {
  const onaylar = kaziOnaylari(k);
  return Number(k.has_form) === 1 && onaylar.length > 0 && onaylar.every((o) => o.tamam);
};

// -> { id, onaylar: [{ bolum, tamam }], indirilebilir }
const mapKaziFormu = (k) => ({
  id: k.id,
  onaylar: kaziOnaylari(k),
  indirilebilir: isKaziFormReady(k),
});

// Evrak no'ya göre kazı formu (bir evrakta birden çok form varsa en yenisi).
export const kaziFormOf = (forms, evrakId) =>
  (forms || [])
    .filter((k) => String(k.id_c_evrakyonetim) === String(evrakId))
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))[0] ||
  null;

// Evrak listesine kazı formu bilgisini ekler (formu olmayan evrak değişmez).
export const withKaziForms = (applications, kaziErp) => {
  const forms = kaziErp?.data || [];
  if (!forms.length) return applications;
  return {
    ...applications,
    data: applications.data.map((app) => {
      const form = kaziFormOf(forms, app.id);
      return form ? { ...app, kaziFormu: mapKaziFormu(form) } : app;
    }),
  };
};

// ---- Bilgilendirmeler (KEP, SMS, e-posta) ----
// ERP: GET /api/v1/kep-sms-email/{firmaId} -> { data: [{ id, konu, tarih, g_turu, g_turu_text,
//   a_turu, a_turu_text, durum, durum_text, auto_send, created_at, metin (HTML), metin_text,
//   dosyalar: [{ index, adi, indir_url }] }] }  (27 Kasım, Saed Bey)
// Dosya: GET /api/v1/kep-sms-email-dosya/{id}/{index}?firma_id={firmaId}
// Tek servis üç kanalı birlikte döner; portal KEP'i ve SMS/e-postayı ayrı sekmelerde gösterir.
// Metin olarak `metin_text` kullanılır: HTML firmaya olduğu gibi basılmaz (güvenlik).

// g_turu_text: MAIL, SMS (örneklerde görülen), KEP (kodu henüz görülmedi).
const NOTICE_CHANNELS = {
  mail: 'eposta',
  'e-posta': 'eposta',
  eposta: 'eposta',
  sms: 'sms',
  kep: 'kep',
};
// KEP'in kodu 1 (Saed Bey, 27 Kasım); metin gelmezse koda bakılır.
const KEP_KODU = 1;
const noticeChannel = (k) =>
  NOTICE_CHANNELS[statusKey(k.g_turu_text)] || (Number(k.g_turu) === KEP_KODU ? 'kep' : null);

// HTML'den üretilen metindeki boş satırlar (boş paragraflar, &nbsp;) ekranda büyük boşluk bırakıyordu
// (Ahmet Bey, 27 Kasım): satırlar kırpılır, boş satırlar atılır.
const noticeText = (k) =>
  String(k.metin_text || '')
    .split(/\r?\n/)
    .map((line) => line.replace(/\u00a0/g, ' ').trim())
    .filter(Boolean)
    .join('\n');

// Yalnızca gönderilmiş kayıtlar gösterilir (taslak veya bekleyen kayıt firmaya görünmez).
const isSentNotice = (k) => statusKey(k.durum_text) === 'gonderildi';

// "2026-11-05 09:59:56" -> "2026-11-05T09:59:56" (saat yoksa yalnızca tarih).
const noticeDate = (k) => (k.created_at ? String(k.created_at).replace(' ', 'T') : k.tarih || null);

// ERP dosya adının başındaki sayısal ön ek ("351793863655_yazi.pdf") gösterilmez.
const noticeFiles = (k) =>
  (k.dosyalar || [])
    .filter((d) => d.index != null)
    .map((d) => ({
      id: String(d.index),
      ad: String(d.adi || `Ek ${Number(d.index) + 1}`).replace(/^\d+_/, ''),
    }));

const sentNotices = (erp) => (erp.data || []).filter(isSentNotice);

// Borç, teminat ve DBS takip yazılarının KEP gönderimi kep-sms-email'de yoktur; takip kaydının
// kendisinde gelir (30 Kasım): kep: { adresi, tarih, durum, durum_text, not, gonderildi }.
// Gönderim günlüğü (not) ve adres portale aktarılmaz. ERP yalnızca son takip listesini döner.
const TAKIP_KEP_KONULARI = {
  borc: 'Vadesi geçmiş borç yazısı',
  et: 'Teminat eksikliği yazısı',
  dbs: 'Teminat eksikliği yazısı',
};

// Kayıt id'leri servisler arasında çakışabileceği için id kaynakla birlikte verilir ("borc-507");
// ekin id'si slot'tur, dosya uyarı dosyalarıyla aynı kontrolden geçerek indirilir.
const takipKep = (source, list) =>
  (list || [])
    .filter((k) => Number(k.kep?.gonderildi) === 1)
    .map((k) => ({
      id: `${source}-${k.id}`,
      konu: TAKIP_KEP_KONULARI[source],
      gonderen: null,
      tarih: k.kep.tarih || k.tarih || null,
      ozet: yaziSayisi(k).trim() || null,
      ekler: toFiles(source, k).map((f) => ({ ...f, id: f.id.split('-').pop() })),
    }));

// takip: { borc, et, dbs } kayıt listeleri. En yeni yazı üstte.
// -> { data: [{ id, konu, gonderen, tarih, ozet, ekler: [{ id, ad }] }] }
export const mapKep = (erp, takip = {}) => ({
  data: [
    ...sentNotices(erp)
      .filter((k) => noticeChannel(k) === 'kep')
      .map((k) => ({
        id: k.id,
        konu: k.konu || '',
        gonderen: null,
        tarih: noticeDate(k),
        ozet: noticeText(k) || null,
        ekler: noticeFiles(k),
      })),
    ...Object.keys(TAKIP_KEP_KONULARI).flatMap((source) => takipKep(source, takip[source])),
  ].sort((a, b) => String(b.tarih || '').localeCompare(String(a.tarih || ''))),
});

// -> { data: [{ id, kanal, hedef, konu, icerik, tarih, durum, ekler }] }
// Tanınmayan kanal da listelenir (kanal null), kayıt kaybolmasın.
export const mapMessages = (erp) => ({
  data: sentNotices(erp)
    .filter((k) => noticeChannel(k) !== 'kep')
    .map((k) => ({
      id: k.id,
      kanal: noticeChannel(k),
      hedef: null,
      konu: k.konu || null,
      icerik: noticeText(k),
      tarih: noticeDate(k),
      durum: 'iletildi',
      ekler: noticeFiles(k),
    })),
});

// Dosyanın, firmanın kayıtlarından birine ait olup olmadığı (indirme öncesi kontrol).
export const hasNoticeFile = (erp, id, index) =>
  sentNotices(erp).some(
    (k) => String(k.id) === String(id) && noticeFiles(k).some((f) => f.id === String(index))
  );

// ---- Duyurular ----
// ERP: GET /api/v1/duyurular/{firmaId} -> { success, data: [{ duyuru_no, duyuru (düz yazı ya da
//   HTML), konu, created_at: { date: "YYYY-MM-DD HH:mm:ss.uuuuuu", timezone }, has_dosya,
//   dosya_indir_url }] }  (28 Kasım, Saed Bey)
// Dosya: GET /api/v1/duyurular-dosya/{duyuru_no}?firma_id={firmaId}
// HTML firmaya olduğu gibi basılmaz: etiketler atılır, yaygın karakter kodları çözülür.

const HTML_ENTITIES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export const htmlToText = (html) =>
  String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h\d)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#\d+|[a-z]+);/gi, (m, code) =>
      code[0] === '#' ? String.fromCharCode(Number(code.slice(1))) : (HTML_ENTITIES[code] ?? m)
    )
    .split('\n')
    .map((line) => line.replace(/[\s\u00a0]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');

// "2026-10-02 15:51:39.000000" -> "2026-10-02T15:51:39"
const erpDateTime = (v) =>
  v
    ? String(v)
        .replace(' ', 'T')
        .replace(/\.\d+$/, '')
    : null;

// -> { duyurular: [{ id, tur, baslik, ozet, tarih, dosya }] }  (en yeni önce)
export const mapAnnouncements = (erp) => ({
  duyurular: (erp.data || [])
    .map((d) => {
      const metin = htmlToText(d.duyuru);
      return {
        id: d.duyuru_no,
        tur: 'bilgi',
        baslik: d.konu || metin || 'Duyuru',
        ozet: metin || d.konu || '',
        tarih: erpDateTime(d.created_at?.date ?? d.created_at),
        dosya: Number(d.has_dosya) === 1,
      };
    })
    .sort((a, b) => String(b.tarih || '').localeCompare(String(a.tarih || ''))),
});

export const hasAnnouncementFile = (erp, id) =>
  (erp.data || []).some((d) => String(d.duyuru_no) === String(id) && Number(d.has_dosya) === 1);

// ---- Evsel atık ----
// ERP: GET /api/v1/evsel-atik-toplama/{firmaId} -> { total, limit, offset, from, to, data } (1 Aralık)
// Servis varsayılan olarak son 12 ayı döner. Kavaletodaki gibi yalnızca onaylı kayıtlar gösterilir.
// Notlar, kaydı açan kullanıcı ve atık sahibi bilgisi portale aktarılmaz.

const approvedWaste = (records) => (records || []).filter((k) => Number(k.durum) === 1);

const hasWasteFile = {
  form: (k) => Boolean(k.form_indir_url),
  dosya: (k) => Number(k.has_dosya) === 1,
};

// -> { data: [{ id, tarih, atikTuru, tasimaSekli, parsel, adet, form, dosya }] }
export const mapEvselAtik = (records) => ({
  data: approvedWaste(records).map((k) => ({
    id: k.id,
    tarih: k.duzen_t || null,
    atikTuru: k.atik_turu || null,
    tasimaSekli: k.tasima_sekli || null,
    parsel: k.parsel || null,
    adet: num(k.adet),
    form: hasWasteFile.form(k),
    dosya: hasWasteFile.dosya(k),
  })),
});

// Dosya (tur: 'form' | 'dosya') portalde gösterilen bir kayda mı ait?
export const hasEvselAtikFile = (records, id, tur) =>
  approvedWaste(records).some((k) => String(k.id) === String(id) && hasWasteFile[tur](k));

// ---- Katı atık (çöp toplama) ----
// ERP: GET /api/v1/cop-takipleri/{firmaId} -> { total, limit, offset, from, to, data } (1 Aralık)
//   Kayıt: id, durum (2 = ONAYLANDI), durum_text, sevk_t, irsaliye_sevk_t, duzenleme_t,
//   sevk_irsaliye_no, fatura_no, tasima_sekli, atik_cinsi, atik_sahibi_detay ("Parsel: X, Firma: ..."),
//   kalemler: [{ aciklama, birim (ADET | TON), miktar, fiyat, tutar }], ucret_tl,
//   dosyalar: [{ slot, slug (tarti_irsaliye...), adi, boyut, mime, bulunamadi, indir_url }]  (2 Aralık)
// Dosya: GET /api/v1/cop-takipleri-dosya/{id}/{slot}?firma_id=
// Evsel atıktaki gibi yalnızca onaylı kayıtlar gösterilir; başka durumların anlamı bilinmiyor.
// Tutar gösterilmez: TON kaleminde `fiyat` zaten miktarla çarpılmış, `tutar` bir kez daha çarpıyor
// (kalem_toplam_tutar, ucret_tl'den büyük çıkıyor). Firma adı, notlar ve kullanıcı gönderilmez.

export const KATI_ATIK_FIELDS = ['id', 'durum_text', 'sevk_t', 'sevk_irsaliye_no', 'dosyalar'];

export const isApprovedKatiAtik = (k) => statusKey(k.durum_text) === 'onaylandi';

const KATI_ATIK_FILE_NAMES = {
  tarti_irsaliye: 'Tartı İrsaliyesi',
  tasima_irsaliye: 'Taşıma İrsaliyesi',
};

const katiAtikFiles = (k) =>
  (Array.isArray(k.dosyalar) ? k.dosyalar : [])
    .filter((d) => d.slot != null && !d.bulunamadi)
    .map((d, i) => ({
      id: String(d.slot),
      ad: KATI_ATIK_FILE_NAMES[d.slug] || alertFileName(d.adi, i),
    }));

// Tartılan miktar: birimi TON olan kalemlerin toplamı (kayıttaki `miktar` alanı 0 geliyor).
const katiAtikTon = (k) => {
  const ton = (Array.isArray(k.kalemler) ? k.kalemler : []).filter(
    (c) => String(c.birim).toUpperCase() === 'TON' && num(c.miktar) != null
  );
  return ton.length ? ton.reduce((sum, c) => sum + num(c.miktar), 0) : null;
};

// "Parsel: C-12, Firma: ..." -> "C-12"
const katiAtikParsel = (k) =>
  /Parsel:\s*([^,]+)/.exec(k.atik_sahibi_detay || '')?.[1].trim() || null;

// "TUZLA DERİ OSB GERİ DÖNÜŞÜM  KATI ATIK ..." -> "Tuzla Deri OSB Geri Dönüşüm Katı Atık ..."
const wasteKind = (text) =>
  (text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('tr')
    .replace(/(^|\s)(\p{L})/gu, (_, sp, c) => sp + c.toLocaleUpperCase('tr'))
    .replace(/\bOsb\b/g, 'OSB') || null;

// -> { data: [{ id, tarih, irsaliyeNo, atikCinsi, tasimaSekli, parsel, miktarTon, faturaNo,
//      dosyalar: [{ id, ad }] }] }
export const mapKatiAtik = (records) => ({
  data: (records || []).filter(isApprovedKatiAtik).map((k) => ({
    id: k.id,
    tarih: k.sevk_t || k.irsaliye_sevk_t || k.duzenleme_t || null,
    irsaliyeNo: k.sevk_irsaliye_no ? String(k.sevk_irsaliye_no) : null,
    atikCinsi: wasteKind(k.atik_cinsi),
    tasimaSekli: titleTr(k.tasima_sekli) || null,
    parsel: katiAtikParsel(k),
    miktarTon: katiAtikTon(k),
    faturaNo: k.fatura_no || k.f_fatura_no || null,
    dosyalar: katiAtikFiles(k),
  })),
});

export const hasKatiAtikFile = (records, id, slot) =>
  (records || []).some(
    (k) =>
      isApprovedKatiAtik(k) &&
      String(k.id) === String(id) &&
      katiAtikFiles(k).some((f) => f.id === String(slot))
  );

// ---- Alan adı büyük/küçük harf farkı ----
// Logo yanıtı büyük harfli (FATURALAR, SATIRLAR); ERP aktarırken küçük harfe çevirebilir.
const field = (obj, name) => {
  if (!obj || typeof obj !== 'object') return undefined;
  if (name in obj) return obj[name];
  const key = Object.keys(obj).find((k) => k.toLowerCase() === name.toLowerCase());
  return key === undefined ? undefined : obj[key];
};

// ---- Firma bilgisi (sanayici-bilgileri/{firmaId}, Saed Bey 2 Aralık) ----
// Firma id ile çalışır; eski detay servisi vergi no ile arayıp aynı vergi no'lu inaktif kayıtları da
// döndürüyordu. Kayıt biçimi (18 Kasım, tüm firmalar listesi): { firma: { isim, adres,
// kontak_isimsoyisim, kontak_telefon, kontak_mail, parsel_isim }, parsel: { isim, ada_parsel },
// nace: { isim (kod), aciklama } }. Tek kayıt nesne olarak da gelebilir.
export const sanayiciRecords = (erp) => {
  const data = erp?.data ?? erp;
  const list = Array.isArray(data) ? data : data && typeof data === 'object' ? [data] : [];
  return list.filter((r) => r && typeof r === 'object' && (r.firma || r.isim));
};

const uniq = (items) => [...new Set(items.filter(Boolean))];

export const mapSanayiciProfile = (erp, vergiNo) => {
  const kayitlar = sanayiciRecords(erp);
  const firmaOf = (r) => r.firma || r;
  const ilk = firmaOf(kayitlar[0] || {});
  const nace = kayitlar.map((r) => r.nace).find((n) => n?.isim || n?.kod);
  const yetkili =
    ilk.kontak_isimsoyisim || ilk.kontak_telefon || ilk.kontak_mail
      ? {
          adSoyad: ilk.kontak_isimsoyisim || null,
          telefon: ilk.kontak_telefon || null,
          eposta: ilk.kontak_mail || null,
        }
      : null;
  // Aynı firmanın parselleri tek kartta toplanır; adres farklıysa ayrı kart olur.
  const yerler = new Map();
  for (const r of kayitlar) {
    const f = firmaOf(r);
    const key = `${f.isim || ''}|${f.adres || ''}`;
    const yer = yerler.get(key) || {
      unvan: f.isim || ilk.isim || '',
      adres: f.adres || null,
      parseller: [],
      tesisatlar: [],
    };
    yer.parseller = uniq([...yer.parseller, parselAdi(r.parsel?.isim || f.parsel_isim)]);
    yerler.set(key, yer);
  }
  return {
    unvan: ilk.isim || '',
    vergiNo,
    nace: nace ? { kod: nace.isim || nace.kod, aciklama: nace.aciklama || null } : null,
    yetkili,
    yerler: [...yerler.values()],
  };
};

// ---- Tüketim (fatura-rapor/{firmaId}: Logo fatura servisi ERP üzerinden, Saed Bey 2 Aralık) ----
// Yanıt Logo'nun FaturaRaporKontrol biçimindedir: { Data: { CARIKOD, FATURALAR: [{ FATURANO,
// ISLEMTARIHI, SATIRLAR: [{ HIZMETKOD, TUKETIMMIKTAR, BIRIM, HAREKETTURU, TESISATNO }] }] } }.
// ERP bunu kendi zarfına koyabilir veya birden fazla cari kod için dizi dönebilir; FATURALAR nerede
// olursa bulunur. Son 2 yıl gelir, ekranda son 12 ay gösterilir.

// Sayaç tüketimi olan hizmet kodları (İDOSB Logo kodları, 2 Aralık örnek raporu). Aynı faturadaki
// diğer kalemler (yönetim, çöp, analiz) tüketim grafiğine girmez. Atık su, hizmet kodundan değil
// hareket türünden (ATIKSU) tanınır ve su grafiğinde ayrı çizgi olur (Ahmet Bey, 3 Aralık).
export const CONSUMPTION_CODES = {
  'ELK-001-B': { tur: 'elektrik' },
  'DGT-001': { tur: 'dogalgaz' },
  'SU-001': { tur: 'su', kalite: '1. Kalite' },
  'SU-002': { tur: 'su', kalite: '2. Kalite' },
};

// Elektrik tüketimi TEİAŞ iletim bedeli kaleminin (ELK-006-A) kWh miktarından alınır (7 Aralık).
// İletim bedeli çekilen kWh üzerinden kesilir ve faturadaki "Toplam Enerji Tüketim Miktarı" ile
// aynıdır (OSB2026000001227: 596.023 kWh). Aktif enerji kalemi (ELK-001-B) bazı faturalarda aynı
// kWh'ı 2-3 satırda tekrar ediyor (toplamı tam 2 veya 3 katı çıkıyordu); enerjisini kendisi üreten
// firmalarda ise hiç yok (güneş enerjisi, Ağustos'tan beri). Faturada o tesisatın iletim kalemi
// yoksa aktif kalem sayılır, aynı miktarı tekrar eden satırlar bir kez.
// Geri dönüş: ELECTRICITY_LINE boş yapılırsa yalnızca aktif kalem sayılır (eski hesap).
const ELECTRICITY_LINE = 'ELK-006-A';

const lineCode = (s) =>
  String(field(s, 'HIZMETKOD') || '')
    .trim()
    .toUpperCase();
const lineTesisat = (s) => String(field(s, 'TESISATNO') ?? '').trim();
const isIletimLine = (s) =>
  Boolean(ELECTRICITY_LINE) &&
  lineCode(s) === ELECTRICITY_LINE &&
  unitName(field(s, 'BIRIM')) === 'kWh';

const ATIK_SU = { tur: 'su', kalite: 'Atık Su' };
const ELEKTRIK = CONSUMPTION_CODES['ELK-001-B'];
const isAtikSu = (s) => /^ATIKSU$/i.test(String(field(s, 'HAREKETTURU') || '').trim());

const DEFAULT_UNITS = { elektrik: 'kWh', dogalgaz: 'kWh', su: 'm³' };
const UNIT_NAMES = { kwh: 'kWh', m3: 'm³', 'm³': 'm³', sm3: 'Sm³' };
const unitName = (b) => {
  const text = String(b ?? '').trim();
  return UNIT_NAMES[text.toLowerCase()] || text || null;
};

// Servis, ödemesi parça parça kapanan kalemi her ödeme için ayrı satır olarak döndürüyor: miktar
// her satırda aynı, ODEMETUTARI parçaları toplamı kalemin tutarı. Logo'nun satır bazlı raporunda
// (Ahmet Bey, 10 Aralık, iki firma Excel'i) aynı kalem tek satır. Bu satırlar birleştirilir; yoksa
// kalem listesinde aynı kalem iki kez görünür ve doğalgaz/su tüketimi iki kat sayılır.
const SPLIT_KEY_FIELDS = [
  'HIZMETKOD',
  'HIZMETACIKLAMA',
  'TESISATNO',
  'TUKETIMMIKTAR',
  'BIRIM',
  'HAREKETTURU',
  'VADETARIHI',
];
const AMOUNT_FIELDS = ['ODEMETUTARI', 'SATIRTOPLAM'];
const keyOf = (obj, name) =>
  name in obj ? name : Object.keys(obj).find((k) => k.toLowerCase() === name.toLowerCase());

const mergeSplitLines = (fatura) => {
  const satirKey = fatura && typeof fatura === 'object' ? keyOf(fatura, 'SATIRLAR') : undefined;
  const satirlar = satirKey ? fatura[satirKey] : null;
  if (!Array.isArray(satirlar) || satirlar.length < 2) return fatura;
  const byKey = new Map();
  for (const s of satirlar) {
    if (!s || typeof s !== 'object') continue;
    const key = SPLIT_KEY_FIELDS.map((n) => String(field(s, n) ?? '').trim()).join('|');
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, { ...s });
      continue;
    }
    for (const n of AMOUNT_FIELDS) {
      const k = keyOf(s, n);
      if (k === undefined) continue;
      const pk = keyOf(prev, n) ?? k;
      prev[pk] = Math.round(((Number(prev[pk]) || 0) + (Number(s[k]) || 0)) * 100) / 100;
    }
    // Son ödeme tarihi en geç ödeme olur (Logo raporundaki gibi)
    const sonKey = keyOf(s, 'SONODEMETARIHI');
    if (
      sonKey !== undefined &&
      String(s[sonKey] ?? '') > String(field(prev, 'SONODEMETARIHI') ?? '')
    ) {
      prev[keyOf(prev, 'SONODEMETARIHI') ?? sonKey] = s[sonKey];
    }
  }
  if (byKey.size === satirlar.length) return fatura;
  return { ...fatura, [satirKey]: [...byKey.values()] };
};

const rawLogoInvoices = (body, depth) => {
  if (!body || typeof body !== 'object' || depth > 5) return [];
  if (Array.isArray(body)) {
    return body.flatMap((x) =>
      Array.isArray(field(x, 'SATIRLAR')) ? [x] : rawLogoInvoices(x, depth + 1)
    );
  }
  const list = field(body, 'FATURALAR');
  if (Array.isArray(list)) return list;
  return rawLogoInvoices(field(body, 'Data'), depth + 1);
};

export const logoInvoices = (body) => rawLogoInvoices(body, 0).map(mergeSplitLines);

// Birden fazla firma kaydının fatura-rapor yanıtları tek listeye toplanır (10 Aralık: her parsel ayrı
// kayıt ve ayrı cari; klasördeki PDF'ler vergi no'ya göre hepsini içeriyor). Sonuç bir body gibi
// logoInvoices/withLogoInvoices'a verilebilir.
export const mergeLogoBodies = (bodies) => bodies.flatMap((b) => rawLogoInvoices(b, 0));

const monthKey = (date) => {
  const ay = String(date ?? '').slice(0, 7);
  return /^\d{4}-\d{2}$/.test(ay) ? ay : null;
};
export const addMonths = (ay, n) => {
  const [y, m] = ay.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
const istanbulMonth = (now) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
  })
    .format(now)
    .slice(0, 7);

// Atık su kalemlerinin kodları (hangi kodların sayıldığını görmek için loga yazılır).
export const atikSuCodes = (body) =>
  uniq(
    logoInvoices(body).flatMap((f) =>
      (field(f, 'SATIRLAR') || [])
        .filter(isAtikSu)
        .map(
          (s) =>
            `${String(field(s, 'HIZMETKOD') || '?').trim()} (${unitName(field(s, 'BIRIM')) || '?'})`
        )
    )
  );

// Hem aktif hem iletim kalemi olan faturalarda, aktifin tekrar eden satırları bir kez sayıldığı
// halde iki miktar farklıysa fatura no'ları (en fazla 5). İletimin doğru ölçü olduğu logdan izlenir.
export const electricityMismatches = (body) => {
  const out = [];
  for (const f of logoInvoices(body)) {
    const toplam = {};
    for (const s of field(f, 'SATIRLAR') || []) {
      const aktif = CONSUMPTION_CODES[lineCode(s)]?.tur === 'elektrik';
      if (!aktif && !isIletimLine(s)) continue;
      const t = (toplam[lineTesisat(s)] ||= { aktif: new Set(), iletim: new Set() });
      t[aktif ? 'aktif' : 'iletim'].add(num(field(s, 'TUKETIMMIKTAR')) || 0);
    }
    const sum = (set) => [...set].reduce((a, b) => a + b, 0);
    for (const t of Object.values(toplam)) {
      if (t.aktif.size && t.iletim.size && Math.abs(sum(t.aktif) - sum(t.iletim)) > 1) {
        out.push(`${field(f, 'FATURANO') || '?'} (aktif ${sum(t.aktif)}, iletim ${sum(t.iletim)})`);
      }
    }
  }
  return out.slice(0, 5);
};

// Tüketimi sayılmayan ama tüketim türünde olan kalem kodları (eşleme eksik mi, görmek için).
// Kodun ne olduğu anlaşılsın diye açıklaması, birimi ve görüldüğü son ay da yazılır (7 Aralık).
// -> ['ELK-004 "İletim Bedeli" (kWh, son 2026-11)', ...]
export const unmappedConsumptionCodes = (body) => {
  const codes = new Map();
  for (const f of logoInvoices(body)) {
    const ay = monthKey(field(f, 'ISLEMTARIHI')) || '?';
    for (const s of field(f, 'SATIRLAR') || []) {
      if (!/^(ELEKTRIK|DOGALGAZ|SU)$/i.test(String(field(s, 'HAREKETTURU') || ''))) continue;
      const kod = String(field(s, 'HIZMETKOD') || '')
        .trim()
        .toUpperCase();
      if (!kod || CONSUMPTION_CODES[kod] || kod === ELECTRICITY_LINE) continue;
      const prev = codes.get(kod);
      if (prev && prev.ay >= ay) continue;
      codes.set(kod, {
        ay,
        aciklama: String(field(s, 'HIZMETACIKLAMA') || '').trim(),
        birim: unitName(field(s, 'BIRIM')) || '?',
      });
    }
  }
  return [...codes].map(
    ([kod, c]) => `${kod}${c.aciklama ? ` "${c.aciklama}"` : ''} (${c.birim}, son ${c.ay})`
  );
};

// Tüketim miktarı sayılan kalemler: [{ tur, kalite?, tesisat, ay, miktar, birim }].
// Ay, faturanın işlem tarihinin ayıdır. Tüketim grafiği ve Yıllık Tüketim Raporu aynı hesabı kullanır.
const consumptionLines = (body) => {
  const satirlar = [];
  const seen = new Set();
  for (const f of logoInvoices(body)) {
    const no = field(f, 'FATURANO');
    if (no) {
      if (seen.has(no)) continue;
      seen.add(no);
    }
    const ay = monthKey(field(f, 'ISLEMTARIHI'));
    if (!ay) continue;
    // Aynı faturada aynı tesisatın atık su miktarı birden fazla kalemde (ör. bedel ve kirlilik payı)
    // tekrar edebilir; aynı miktar bir kez sayılır. m³ dışındaki atık su kalemleri sayılmaz.
    // Elektrikte de aynı miktarı tekrar eden satırlar bir kez sayılır (yukarıda, ELECTRICITY_LINE).
    const gorulen = new Set();
    const faturaSatirlari = field(f, 'SATIRLAR') || [];
    const iletimVar = new Set(faturaSatirlari.filter(isIletimLine).map(lineTesisat));
    for (const s of faturaSatirlari) {
      const atikSu = isAtikSu(s);
      const iletim = !atikSu && isIletimLine(s);
      const kod = atikSu ? ATIK_SU : iletim ? ELEKTRIK : CONSUMPTION_CODES[lineCode(s)];
      const miktar = num(field(s, 'TUKETIMMIKTAR'));
      if (!kod || miktar === null) continue;
      const elektrik = kod.tur === 'elektrik';
      // İletim kalemi olan tesisatın aktif kalemleri sayılmaz (aynı tüketim).
      if (elektrik && !iletim && iletimVar.has(lineTesisat(s))) continue;
      if (atikSu || elektrik) {
        const birim = unitName(field(s, 'BIRIM'));
        if (atikSu && ((birim && birim !== 'm³') || !miktar)) continue;
        const anahtar = `${kod.tur}|${kod.kalite || ''}|${lineTesisat(s)}|${miktar}`;
        if (gorulen.has(anahtar)) continue;
        gorulen.add(anahtar);
      }
      satirlar.push({
        ...kod,
        tesisat: String(field(s, 'TESISATNO') ?? '').trim(),
        ay,
        miktar,
        birim: unitName(field(s, 'BIRIM')),
      });
    }
  }
  return satirlar;
};

// Son 12 ay: en son faturalı aydan geriye (bu aydan ileri tarih sayılmaz). Son fatura bir yıldan
// eskiyse null. -> { baslangic, bitis } ("YYYY-MM")
const lastTwelveMonths = (aylar, now) => {
  if (!aylar.length) return null;
  const buAy = istanbulMonth(now);
  const sonAy = aylar.reduce((max, ay) => (ay > max ? ay : max), '');
  const bitis = sonAy > buAy ? buAy : sonAy;
  if (bitis < addMonths(buAy, -12)) return null;
  return { baslangic: addMonths(bitis, -11), bitis };
};

// -> { turler: { elektrik?, su?, dogalgaz? } }; her tür { birim, seriler: [{ id, ad, aylar }] }.
// Aynı tesisatın aynı aydaki kalemleri toplanır.
export const mapConsumption = (body, now = new Date()) => {
  const satirlar = consumptionLines(body);
  const pencere = lastTwelveMonths(
    satirlar.map((s) => s.ay),
    now
  );
  if (!pencere) return { turler: {} };
  const { baslangic, bitis } = pencere;

  const turler = {};
  for (const s of satirlar) {
    if (s.ay < baslangic || s.ay > bitis) continue;
    const tur = (turler[s.tur] ||= { birim: s.birim || DEFAULT_UNITS[s.tur], seriler: new Map() });
    const id = [s.tesisat || '-', s.kalite || ''].join('|');
    const seri = tur.seriler.get(id) || {
      id,
      ad:
        s.tur === 'su'
          ? [s.tesisat, s.kalite].filter(Boolean).join(' · ')
          : s.tesisat
            ? `Tesisat ${s.tesisat}`
            : 'Tüketim',
      // Atık su kullanılan sudan hesaplanır; kartın üstündeki toplama eklenmez.
      ...(s.kalite === ATIK_SU.kalite ? { toplamaGirmez: true } : {}),
      aylar: new Map(),
    };
    seri.aylar.set(s.ay, (seri.aylar.get(s.ay) || 0) + s.miktar);
    tur.seriler.set(id, seri);
  }
  for (const tur of Object.values(turler)) {
    tur.seriler = [...tur.seriler.values()].map((seri) => ({
      ...seri,
      aylar: [...seri.aylar]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([ay, miktar]) => ({ ay, miktar: Math.round(miktar * 1000) / 1000 })),
    }));
  }
  return { turler };
};

// ---- Yıllık Tüketim Raporu (Ahmet Bey, 16 Aralık) ----
// Eski portaldeki tablo: tesisat başına son 12 ay, her tüketim türü için miktar ve bedel (TL).
// Miktar tüketim grafiğiyle aynı hesaptır (consumptionLines). Bedel, o türün faturadaki bütün
// kalemlerinin tutarıdır (ör. elektrikte aktif enerji, iletim, dağıtım ve reaktif birlikte; atık suda
// atık su bedeli ve kirlilik payı birlikte). Tutarlar KDV dahildir: ödenmiş faturada kalemlerin
// ODEMETUTARI toplamı FATURATOPLAMI'na eşit (10 Aralık örnekleri).
// Ödenmemiş ya da kısmen ödenmiş faturada ODEMETUTARI kalemin tutarı değildir (0 ya da ödenen kısım);
// servis SATIRTOPLAM göndermedikçe o ayın bedeli null döner ve ekranda "—" görünür.
export const TUKETIM_RAPORU_KALEMLERI = [
  { tur: 'su1', ad: '1. Kalite Su', birim: 'm³' },
  { tur: 'su2', ad: '2. Kalite Su', birim: 'm³' },
  { tur: 'atiksu', ad: 'Atık Su', birim: 'm³' },
  { tur: 'dogalgaz', ad: 'Doğalgaz', birim: 'kWh' },
  { tur: 'elektrik', ad: 'Elektrik', birim: 'kWh' },
];
const SU_KALITE_TURU = { '1. Kalite': 'su1', '2. Kalite': 'su2', [ATIK_SU.kalite]: 'atiksu' };
const raporTuru = (line) => (line.tur === 'su' ? SU_KALITE_TURU[line.kalite] : line.tur);

// Kalemin bedel türü: hareket türünden; su kalemleri hizmet kodundan (1. / 2. kalite). Eşlemesi
// olmayan su kodları sayılmaz (logda "tüketime sayılmayan hizmet kodları" olarak görünür).
const bedelTuru = (s) => {
  const hareket = String(field(s, 'HAREKETTURU') || '')
    .trim()
    .toUpperCase();
  if (hareket === 'ATIKSU') return 'atiksu';
  if (hareket === 'ELEKTRIK') return 'elektrik';
  if (hareket === 'DOGALGAZ') return 'dogalgaz';
  if (hareket !== 'SU') return null;
  const kod = CONSUMPTION_CODES[lineCode(s)];
  return kod?.tur === 'su' ? SU_KALITE_TURU[kod.kalite] : null;
};

// Faturanın kalem tutarları kalemin kendi tutarı mı: SATIRTOPLAM geliyorsa evet; gelmiyorsa ödenen
// tutarlar fatura toplamını tutuyorsa (fatura tamamen ödenmiş).
const kalemTutarlariTam = (f, satirlar) => {
  if (satirlar.some((s) => num(field(s, 'SATIRTOPLAM')) !== null)) return true;
  const odenen = satirlar.reduce((t, s) => t + (num(field(s, 'ODEMETUTARI')) || 0), 0);
  const toplam = num(field(f, 'FATURATOPLAMI'));
  return toplam === null ? odenen > 0 : Math.abs(odenen - toplam) < 1;
};

const findCariKod = (body, depth = 0) => {
  if (!body || typeof body !== 'object' || depth > 5) return null;
  if (Array.isArray(body)) return body.map((x) => findCariKod(x, depth + 1)).find(Boolean) || null;
  const kod = field(body, 'CARIKOD');
  if (kod) return String(kod).trim();
  return findCariKod(field(body, 'Data'), depth + 1);
};

const round = (v, digits) => Math.round(v * 10 ** digits) / 10 ** digits;

// -> { cariKod, aylar: ['YYYY-MM' x12, eskiden yeniye], tesisatlar: [{ tesisatNo, kalemler: [{ tur,
//   ad, birim, aylar: [{ ay, miktar, bedel }] }] }] }. Kalemin aylar dizisinde yalnızca faturası olan
//   aylar bulunur; miktar ya da bedel bilinmiyorsa null. Faturası olmayan tesisat/tür gelmez.
export const mapTuketimRaporu = (body, now = new Date()) => {
  const cariKod = findCariKod(body);
  const miktarlar = consumptionLines(body);

  const bedeller = [];
  const seen = new Set();
  for (const f of logoInvoices(body)) {
    const no = field(f, 'FATURANO');
    if (no) {
      if (seen.has(no)) continue;
      seen.add(no);
    }
    const ay = monthKey(field(f, 'ISLEMTARIHI'));
    const satirlar = field(f, 'SATIRLAR') || [];
    if (!ay) continue;
    const tam = kalemTutarlariTam(f, satirlar);
    for (const s of satirlar) {
      const tur = bedelTuru(s);
      if (!tur) continue;
      const tutar = num(field(s, 'SATIRTOPLAM')) ?? num(field(s, 'ODEMETUTARI')) ?? 0;
      bedeller.push({ tur, tesisat: lineTesisat(s), ay, tutar: tam ? tutar : null });
    }
  }

  const pencere = lastTwelveMonths(
    [...miktarlar, ...bedeller].map((s) => s.ay),
    now
  );
  if (!pencere) return { cariKod, aylar: [], tesisatlar: [] };
  const aylar = Array.from({ length: 12 }, (_, i) => addMonths(pencere.baslangic, i));

  // tesisat -> tür -> ay -> { miktar, bedel }
  const tesisatlar = new Map();
  const hucre = (tesisat, tur, ay) => {
    const turler = tesisatlar.get(tesisat) || new Map();
    tesisatlar.set(tesisat, turler);
    const aylarMap = turler.get(tur) || new Map();
    turler.set(tur, aylarMap);
    const h = aylarMap.get(ay) || { miktar: null, bedel: 0, bedelVar: false, bedelEksik: false };
    aylarMap.set(ay, h);
    return h;
  };
  for (const s of miktarlar) {
    const tur = raporTuru(s);
    if (!tur || !aylar.includes(s.ay)) continue;
    const h = hucre(s.tesisat, tur, s.ay);
    h.miktar = (h.miktar || 0) + s.miktar;
  }
  for (const b of bedeller) {
    if (!aylar.includes(b.ay)) continue;
    const h = hucre(b.tesisat, b.tur, b.ay);
    h.bedelVar = true;
    if (b.tutar === null) h.bedelEksik = true;
    else h.bedel += b.tutar;
  }

  return {
    cariKod,
    aylar,
    tesisatlar: [...tesisatlar]
      .sort(([a], [b]) => a.localeCompare(b, 'tr'))
      .map(([tesisat, turler]) => ({
        tesisatNo: tesisat || null,
        kalemler: TUKETIM_RAPORU_KALEMLERI.filter((k) => turler.has(k.tur)).map((k) => ({
          ...k,
          aylar: [...turler.get(k.tur)]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([ay, h]) => ({
              ay,
              miktar: h.miktar === null ? null : round(h.miktar, 3),
              bedel: h.bedelVar && !h.bedelEksik ? round(h.bedel, 2) : null,
            })),
        })),
      })),
  };
};

// ---- Logo faturaları: klasördeki faturalarla eşleşme, kalemler ve İlave Faturalar ----
// Klasördeki PDF adında fatura no yok; fatura-rapor'da var. Eşleşme: aynı fatura tarihi ve aynı
// tesisat no. Birden fazla aday kalırsa fatura tipinin hareket türüyle ayrılır; yine de tek fatura
// bulunamazsa eşleşme yapılmaz (yanlış faturanın belgesi açılmasın). Tutar klasörden (KDV dahil) kalır.
// Eşleşmeyen Logo faturaları (analiz, kira, elle kesilen hizmet faturaları...) İlave Faturalar olur.
const TIP_MOVES = {
  ELK: ['ELEKTRIK'],
  GAZ: ['DOGALGAZ'],
  SUK: ['SU'],
  ART: ['ATIKSU'],
  YON: ['YONETIM'],
  COP: ['COP', 'KATIATIK'],
};
const normTesisat = (v) =>
  String(v ?? '')
    .replace(/\s+/g, '')
    .toUpperCase();

const isoDay = (v) => {
  const d = String(v ?? '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null;
};

// Fatura kalemi. ODEMETUTARI kalemin ödenmiş kısmı: ödenmemiş faturada bütün kalemler 0 gelir
// (10 Aralık, Logo raporuyla karşılaştırma). Kalemin kendi tutarı Logo raporundaki SATIRTOPLAM;
// servis bu alanı gönderirse o kullanılır. Ekranda 0 tutar "—" gösterilir.
// FATURATOPLAMI faturanın KDV dahil toplamı (klasördeki PDF tutarıyla aynı).
const mapKalem = (s) => {
  const birim = unitName(field(s, 'BIRIM'));
  return {
    kod: String(field(s, 'HIZMETKOD') || '').trim() || null,
    aciklama: String(field(s, 'HIZMETACIKLAMA') || '').trim() || 'Hizmet',
    tesisatNo: String(field(s, 'TESISATNO') ?? '').trim() || null,
    // Birimi olmayan miktar (ör. yönetim aidatında) neyin miktarı olduğu belli olmadığı için gösterilmez
    miktar: birim ? num(field(s, 'TUKETIMMIKTAR')) : null,
    birim,
    tutar: num(field(s, 'SATIRTOPLAM')) ?? num(field(s, 'ODEMETUTARI')),
  };
};

const logoSummary = (f) => {
  const satirlar = field(f, 'SATIRLAR') || [];
  const ilk = (name) => satirlar.map((s) => field(s, name)).find(Boolean) || null;
  const firmaNo = field(f, 'FIRMANO') ?? field(f, 'FIRMA_NO');
  const kalemler = satirlar.map(mapKalem);
  const toplam = num(field(f, 'FATURATOPLAMI'));
  return {
    faturaNo: String(field(f, 'FATURANO') || '').trim(),
    tarih: isoDay(field(f, 'ISLEMTARIHI')),
    tesisatlar: new Set(satirlar.map((s) => normTesisat(field(s, 'TESISATNO'))).filter(Boolean)),
    hareketler: new Set(
      satirlar.map((s) =>
        String(field(s, 'HAREKETTURU') || '')
          .trim()
          .toUpperCase()
      )
    ),
    sonOdeme: isoDay(ilk('SONODEMETARIHI') || ilk('VADETARIHI')),
    firmaNo: firmaNo == null || firmaNo === '' ? null : String(firmaNo).trim(),
    toplam: toplam ?? kalemler.reduce((sum, k) => sum + (k.tutar || 0), 0),
    kalemler,
  };
};

// Servis aynı faturayı birden fazla yılın yanıtında döndürebiliyor (Saed Bey, 3 Aralık); fatura no
// başına bir kayıt kalır. Tekrar kalırsa eşleşme "iki aday" görüp hiçbir faturayı eşleştirmiyordu.
const uniqueLogoInvoices = (body) => {
  const byNo = new Map();
  for (const f of logoInvoices(body).map(logoSummary)) {
    if (f.faturaNo && !byNo.has(f.faturaNo)) byNo.set(f.faturaNo, f);
  }
  return [...byNo.values()];
};

const sameAmount = (a, b) => a != null && b != null && a > 0 && Math.abs(a - b) < 0.05;

// folderInvoices: [{ id, tip, tarih, tesisatNo, tutar }] -> Map(id -> logoSummary)
// Önce tutar: klasördeki tutar (KDV dahil) Logo fatura toplamıyla aynıysa o fatura (4 Aralık: aynı
// gün aynı tesisatta iki fatura olan ayda tesisat/tür yetmiyordu); tutarla eşleşen Logo faturası
// başka bir klasör faturasına tutarla verilmez. Sonra tesisat ve tür: elektrik ve doğalgaz tek
// faturada olduğundan ELK ve GAZ PDF'leri aynı Logo faturasına bağlanabilir. Tesisat hiçbir faturada
// yoksa yalnızca tutarla eşleşmemiş faturalar aday olur (10 Aralık: başka parselin 1.053,96'lık
// PDF'i, bu kaydın tutarla eşleşmiş 138.384,82'lik faturasına bağlanıyordu).
export const matchLogoInvoices = (folderInvoices, body) => {
  const byDate = new Map();
  for (const f of uniqueLogoInvoices(body)) {
    if (f.tarih) byDate.set(f.tarih, [...(byDate.get(f.tarih) || []), f]);
  }
  const result = new Map();
  const used = new Set();
  const list = folderInvoices || [];
  for (const inv of list) {
    const ayniTutar = (byDate.get(inv.tarih) || []).filter(
      (f) => !used.has(f.faturaNo) && sameAmount(f.toplam, inv.tutar)
    );
    if (ayniTutar.length !== 1) continue;
    result.set(inv.id, ayniTutar[0]);
    used.add(ayniTutar[0].faturaNo);
  }
  for (const inv of list) {
    if (result.has(inv.id)) continue;
    const ayniGun = byDate.get(inv.tarih) || [];
    const moves = TIP_MOVES[inv.tip] || [];
    const tipUyar = (items) => items.filter((f) => moves.some((m) => f.hareketler.has(m)));
    const tesisat = normTesisat(inv.tesisatNo);
    let adaylar = tesisat ? ayniGun.filter((f) => f.tesisatlar.has(tesisat)) : [];
    if (adaylar.length > 1) adaylar = tipUyar(adaylar);
    if (!adaylar.length) adaylar = tipUyar(ayniGun.filter((f) => !used.has(f.faturaNo)));
    if (adaylar.length === 1) result.set(inv.id, adaylar[0]);
  }
  return result;
};

// Klasörde PDF'i olmayan Logo faturasının sekmesi: tüketim faturası kendi grubuna (ör. klasörde Mart
// elektrik PDF'i yok, 4 Aralık), diğerleri (analiz, kira...) İlave Faturalar'a.
const logoTip = (f) => {
  if (f.hareketler.has('ELEKTRIK')) return 'ELK';
  if (f.hareketler.has('DOGALGAZ')) return 'GAZ';
  if (f.hareketler.has('SU') || f.hareketler.has('ATIKSU')) return 'SUK';
  return 'ILAVE';
};

// Klasör listesi + Logo: eşleşen faturaya faturaNo, sonOdeme, belge ve kalemler eklenir; eşleşmeyen
// Logo faturaları ayrı satır olur (pdf: false, klasörde PDF'i yok; tip logoTip ile).
export const withLogoInvoices = (folderInvoices, body) => {
  const matches = matchLogoInvoices(folderInvoices, body);
  const matchedNos = new Set([...matches.values()].map((m) => m.faturaNo));
  const folder = folderInvoices.map((inv) => {
    const m = matches.get(inv.id);
    return m
      ? {
          ...inv,
          faturaNo: m.faturaNo,
          sonOdeme: inv.sonOdeme || m.sonOdeme,
          belge: true,
          kalemler: m.kalemler,
        }
      : inv;
  });
  const ilave = uniqueLogoInvoices(body)
    .filter((f) => !matchedNos.has(f.faturaNo))
    .map((f) => {
      const tip = logoTip(f);
      const adlar = uniq(f.kalemler.map((k) => k.aciklama));
      return {
        id: `L-${f.faturaNo}`,
        tip,
        faturaNo: f.faturaNo,
        // İlave faturada türün yerine kalem adları yazar; tüketim faturasında grubun adı
        aciklama:
          tip === 'ILAVE'
            ? adlar.slice(0, 2).join(', ') + (adlar.length > 2 ? ` +${adlar.length - 2}` : '')
            : null,
        donem: f.tarih ? f.tarih.slice(0, 7) : null,
        tarih: f.tarih,
        sonOdeme: f.sonOdeme,
        tesisatNo: uniq(f.kalemler.map((k) => k.tesisatNo)).join(', ') || null,
        tutar: f.toplam,
        durum: null,
        belge: true,
        pdf: false,
        kalemler: f.kalemler,
      };
    });
  return { matched: matches.size, data: [...folder, ...ilave] };
};

// Firmanın fatura-rapor'unda bu fatura no var mı; varsa Logo firma no'su ile döner (belge için).
export const findLogoInvoice = (body, faturaNo) =>
  uniqueLogoInvoices(body).find((f) => f.faturaNo === faturaNo) || null;

// ---- Kanal bağlantı / deşarj izin formları ----
// ERP: GET /api/v1/desarj-formlari/{firmaId} (5 Aralık, Saed Bey). Kayıt: id, id_c_evrakyonetim,
//   konu (ör. kalite_kontrol), konu_label, durum, durum_label ("Açık"), created_at, bitis_tarihi
//   (YYYY-MM-DD), kalan_gun, kalan_gun_label, onay_1, onay_2, onay_3, aciklama (sanayici ünvanı),
//   has_form, pdf_url. PDF: GET /api/v1/desarj-formu/{firmaId}/{id}
// bitis_tarihi ve kalan_gun 6 Aralık'ta eklendi; kalan gün portalde bitiş tarihinden hesaplanır.
// Eski kayıtlarda konu null, konu_label boş gelebiliyor.
// Form ancak üç onay tamamlanınca oluşur; üç onayı olmayan kayıt portalde gösterilmez (Ahmet Bey,
// 6 Aralık). Servis 6 Aralık'tan beri yalnızca bunları döndürüyor; filtre burada da güvence olarak
// durur. Onaylar sırayla dolmadığından onay tarihi üçünün en sonuncusudur. aciklama ve pdf_url
// (ERP adresi) portale aktarılmaz.

const kanalOnaylari = (k) => [k.onay_1, k.onay_2, k.onay_3].map(isoDay).filter(Boolean).sort();

// İzin onaydan itibaren 3 yıl geçerlidir (8 Aralık). ERP bitiş tarihi göndermezse onay tarihinden
// hesaplanır; ERP'deki eski kayıtlar gibi bir gün eksiğiyle (18.02.2024 onay -> 17.02.2027).
const KANAL_IZNI_GECERLILIK_YIL = 3;
const kanalBitis = (onay) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(onay || '');
  if (!m) return null;
  const d = new Date(
    Date.UTC(Number(m[1]) + KANAL_IZNI_GECERLILIK_YIL, Number(m[2]) - 1, Number(m[3]) - 1)
  );
  return d.toISOString().slice(0, 10);
};

// Firmaya ERP'nin formu (has_form, imzasız çıktı) gösterilmez (yönetici kararı, 10 Aralık). Belgeler,
// izin kaydının bağlı olduğu evrakın (id_c_evrakyonetim = evrak id'si; eski kayıtlar için evrak no da
// denenir) Başvuru & Evrak Takip'te görünen dosyalarıdır; iki sayfa aynı kuralı ve aynı EK
// numaralarını kullanır (10 Aralık, kullanıcı). Dosyası olmayan kayıtta "Belge yok" yazar.
const linkedEvrak = (k, evraklar) => {
  const bag = k.id_c_evrakyonetim;
  if (bag == null || bag === '') return null;
  const list = Array.isArray(evraklar) ? evraklar : [];
  return (
    list.find((e) => String(e.id) === String(bag)) ||
    list.find((e) => String(e.evrak_no) === String(bag)) ||
    null
  );
};
const evrakFiles = (evrak) => {
  if (!evrak) return [];
  const { talepDosyalari, cevapDosyalari } = mapApplication(evrak);
  return [...talepDosyalari, ...cevapDosyalari];
};

// records: desarj-formlari kayıtları, evraklar: aynı firmanın evrak listesi (evrak/{firmaId}).
// -> { data: [{ id, evrakNo, tur, turAd, durum, durumText, basvuruTarihi, onayTarihi, bitisTarihi,
//      belgeler: [{ id, ad }] }] }  (belge id'si evrak dosyasının detay id'si)
export const mapKanalIzinleri = (records, evraklar = []) => ({
  data: (Array.isArray(records) ? records : [])
    .filter((k) => kanalOnaylari(k).length === 3)
    .map((k) => {
      const belgeler = evrakFiles(linkedEvrak(k, evraklar));
      return {
        id: k.id,
        evrakNo: k.id_c_evrakyonetim == null ? null : String(k.id_c_evrakyonetim),
        tur: k.konu || null,
        turAd: k.konu_label || titleTr(String(k.konu || '').replace(/_/g, ' ')) || null,
        durum: k.durum_label ? statusKey(k.durum_label) : null,
        durumText: k.durum_label || null,
        basvuruTarihi: isoDay(k.created_at),
        onayTarihi: kanalOnaylari(k)[2],
        bitisTarihi: isoDay(k.bitis_tarihi) || kanalBitis(kanalOnaylari(k)[2]),
        belgeler: belgeler.map(({ id, ad }) => ({ id, ad })),
      };
    }),
});

// Belge yalnızca firmanın listesindeki bir izin kaydının bağlı evrakında görünen dosyaysa indirilir.
// -> ERP evrak id'si (dosya bu evrakın altından istenir) ya da null.
export const kanalIzinBelgeEvrakId = (records, evraklar, id, detayId) => {
  const kayit = (Array.isArray(records) ? records : []).find(
    (k) => String(k.id) === String(id) && kanalOnaylari(k).length === 3
  );
  const evrak = kayit && linkedEvrak(kayit, evraklar);
  if (!evrak) return null;
  return evrakFiles(evrak).some((f) => f.id === String(detayId)) ? evrak.id : null;
};

// ---- Hesap Hareketleri: cari ekstre (Gökhan Bey'in servisi, ERP üzerinden; 15 Aralık) ----

// "2026-01-06" -> "06.01.2026" (servisin sorgu biçimi)
export const erpQueryDay = (iso) => iso.split('-').reverse().join('.');

// "06/01/2026" veya "06.01.2026" -> "2026-01-06" (yanıttaki tarih); tanınmazsa null
const erpDay = (v) => {
  const m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})/.exec(String(v ?? '').trim());
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : isoDay(v);
};

const DEVIR = 'devreden durum';
// Servis aralığın sonuna hareket olmayan bir özet satırı ekliyor (16 Aralık, canlı veri: fiş türü
// "CARİ HESAP ÖZETİ", açıklama "Bu carinin borcu yoktur.", tutarlar 0). Ekran bu satırı göstermez.
const OZET = 'cari hesap özeti';

// bakiye: borç - alacak; pozitifse firmanın borcu (örnekte devreden borç 3.248.251,53, alacak
// 3.141.106,66, bakiye 107.144,87; gelen havale bakiyeyi düşürüyor).
// -> { cariKod, satirlar: [{ tarih, fisNo, fisTuru, aciklama, borc, alacak, bakiye, devir, ozet }] }
export const mapHesapHareketleri = (erp) => {
  const data = erp?.data || {};
  return {
    cariKod: data.cari_kod || null,
    satirlar: (Array.isArray(data.satirlar) ? data.satirlar : []).map((s) => ({
      tarih: erpDay(s.tarih),
      fisNo: s.fis_no || null,
      fisTuru: s.fis_turu || null,
      aciklama: s.aciklama || null,
      borc: num(s.borc) ?? 0,
      alacak: num(s.alacak) ?? 0,
      bakiye: num(s.bakiye),
      devir: statusKey(s.fis_turu) === statusKey(DEVIR),
      ozet: statusKey(s.fis_turu) === statusKey(OZET),
    })),
  };
};
