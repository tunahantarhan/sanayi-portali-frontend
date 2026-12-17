// Tarih aralığı yardımcıları ("YYYY-MM-DD"). Hesap Hareketleri'nde hem ekran hem ara katman
// (dev-tools/erpDevProxy.js) aynı kuralı kullanır.

const pad = (n) => String(n).padStart(2, '0');

const toIso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// Geçerli bir takvim günü mü ("2026-02-30" değil)
export const isIsoDay = (s) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
  const [y, m, d] = s.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
};

// Bugün, yerel saatle
export const todayIso = () => toIso(new Date());

// n ay sonrası/öncesi; ayın son günü taşarsa ayın son gününe çekilir (31 Mart - 1 ay = 28 Şubat)
export const addMonths = (iso, n) => {
  const [y, m, d] = iso.split('-').map(Number);
  const first = new Date(y, m - 1 + n, 1);
  const lastDay = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return toIso(new Date(first.getFullYear(), first.getMonth(), Math.min(d, lastDay)));
};

// Bugünle biten son n ay
export const lastMonths = (n) => {
  const bitis = todayIso();
  return { baslangic: addMonths(bitis, -n), bitis };
};

// Aralık geçersizse kullanıcıya gösterilecek mesaj, geçerliyse null.
export const rangeError = (baslangic, bitis, maxMonths) => {
  if (!isIsoDay(baslangic) || !isIsoDay(bitis)) return 'Başlangıç ve bitiş tarihi seçiniz.';
  if (baslangic > bitis) return 'Başlangıç tarihi bitiş tarihinden sonra olamaz.';
  if (baslangic < addMonths(bitis, -maxMonths)) {
    return `Tarih aralığı en fazla ${maxMonths} ay olabilir.`;
  }
  return null;
};
