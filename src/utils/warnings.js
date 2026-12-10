import { tenantConfig } from '../config';
import { daysUntil } from './format';

export const ALERT_TYPE_LABELS = {
  vadesi_gecmis_borc: 'Vadesi Geçmiş Borç',
  eksik_teminat: 'Teminat Eksikliği',
};

// Kalan güne göre renk: geçmiş/7 gün içinde kırmızı, eşik içinde sarı, değilse yeşil
export const expiryTone = (days, threshold) => {
  if (days === null)
    return {
      text: 'text-emerald-600',
      badge: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
    };
  if (days <= 7) return { text: 'text-red-600', badge: 'bg-red-50 text-red-700 ring-red-600/20' };
  if (days <= threshold)
    return { text: 'text-amber-600', badge: 'bg-amber-50 text-amber-700 ring-amber-600/20' };
  return { text: 'text-emerald-600', badge: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20' };
};

export const TEMINAT_TYPE_LABELS = {
  teminat_mektubu: 'Teminat Mektubu',
  dbs: 'DBS (Doğrudan Borçlandırma Sistemi)',
  nakit: 'Nakit Teminat',
};

// Her izin türünün güncel kaydı: aynı türden birden fazla kayıt varsa (yenilenmiş izin) bitişi en
// geç olan. Türü boş eski kayıtlar ayrı sayılır. Firmam kartı ve süre uyarısı bunu kullanır.
const toTime = (iso) => (iso ? new Date(iso).getTime() : -Infinity);
export const currentKanalIzinleri = (izinler) => {
  const byTur = new Map();
  (izinler || []).forEach((k) => {
    const key = k.tur || `kayit-${k.id}`;
    const prev = byTur.get(key);
    const newer =
      !prev ||
      toTime(k.bitisTarihi) > toTime(prev.bitisTarihi) ||
      (toTime(k.bitisTarihi) === toTime(prev.bitisTarihi) &&
        toTime(k.basvuruTarihi) > toTime(prev.basvuruTarihi));
    if (newer) byTur.set(key, k);
  });
  return [...byTur.values()];
};

// Süresi geçmemiş bir kanal izni var mı? Varsa eski izinlerin "süresi doldu" uyarısı çıkmaz
// (8 Aralık): yeni izin alınmış demektir. Geçerli izin yoksa en son dolanın uyarısı çıkar.
export const hasValidKanalIzni = (izinler) =>
  (izinler || []).some((k) => {
    const days = daysUntil(k.bitisTarihi);
    return days !== null && days >= 0;
  });

// Firma profilindeki teminatlardan ve kanal izinlerinden süresi yaklaşan/geçen uyarıları üretir.
// Eşikler config'tedir (warningThresholdDays). Uyarı yoksa boş dizi döner.
export const buildExpiryWarnings = (profile, kanalIzinleri) => {
  const { teminat: teminatDays, kanalIzni: kanalDays } = tenantConfig.warningThresholdDays;
  const warnings = [];

  (profile?.teminatlar || []).forEach((t) => {
    const days = daysUntil(t.bitisTarihi);
    if (days !== null && days <= teminatDays) {
      warnings.push({
        id: `teminat-${t.id}`,
        kind: 'teminat',
        title: `${TEMINAT_TYPE_LABELS[t.tur] || 'Teminat'} süresi ${days < 0 ? 'doldu' : 'doluyor'}`,
        text: `${t.banka ? `${t.banka} ` : ''}${TEMINAT_TYPE_LABELS[t.tur]?.toLowerCase() || 'teminat'} süresi`,
        date: t.bitisTarihi,
        days,
      });
    }
  });

  // Birden fazla parsel varsa geçerli izin kuralı her parselde ayrı uygulanır (10 Aralık): bir
  // parseldeki yeni izin, başka parseldeki süresi dolmuş izni gizlemez.
  const byParsel = new Map();
  (kanalIzinleri || []).forEach((k) => {
    const key = k.kayitParsel || '';
    byParsel.set(key, [...(byParsel.get(key) || []), k]);
  });
  byParsel.forEach((izinler) => {
    const kanalGecerli = hasValidKanalIzni(izinler);
    currentKanalIzinleri(izinler).forEach((k) => {
      const days = daysUntil(k.bitisTarihi);
      if (days !== null && days < 0 && kanalGecerli) return;
      if (days !== null && days <= kanalDays) {
        warnings.push({
          id: `kanal-${k.id}`,
          kind: 'kanal',
          title: `${k.turAd || 'Kanal bağlantı izni'} ${days < 0 ? 'süresi doldu' : 'yenileme'}`,
          text: `${k.evrakNo ? `${k.evrakNo} no'lu ` : ''}izin belgenizin süresi`,
          date: k.bitisTarihi,
          days,
          parsel: k.kayitParsel || null,
        });
      }
    });
  });

  return warnings.sort((a, b) => a.days - b.days);
};
