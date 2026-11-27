// Fatura listesi yardımcıları: Faturalar sayfası ve ana sayfadaki kartlar/grafik aynı kuralları kullanır.

import { tenantConfig } from '../config';

const pad = (n) => String(n).padStart(2, '0');
const monthKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;

// Bu ay dahil son `count` ayın "YYYY-MM" anahtarları, eskiden yeniye.
export const lastMonths = (count = tenantConfig.invoiceMonths) => {
  const now = new Date();
  return Array.from({ length: count }, (_, i) =>
    monthKey(new Date(now.getFullYear(), now.getMonth() - (count - 1 - i), 1))
  );
};

// Yalnızca son `invoiceMonths` ayın faturaları (dönemi bilinmeyen fatura dışarıda kalmaz).
export const recentInvoices = (invoices = []) => {
  const [first] = lastMonths();
  return invoices.filter((inv) => !inv.donem || inv.donem >= first);
};

// Fatura tipinden (ELK, GAZ...) config'teki grubu bulur; listede olmayan tip `tipler: null` grubuna düşer.
const fallbackGroup = tenantConfig.invoiceGroups.find((g) => !g.tipler);
export const groupOfType = (tip) =>
  (tenantConfig.invoiceGroups.find((g) => g.tipler?.includes(tip)) || fallbackGroup)?.key;

const seriesOfType = (tip) =>
  tenantConfig.dashboardInvoiceSeries.find((s) => s.tipler.includes(tip))?.key;

// Ana sayfa: her seri (elektrik, su, doğalgaz) için en son dönemin faturaları ve aylık toplamlar.
// son: { donem, tutar, tarih, durumlar[] } | null. Aynı dönemde birden çok tesisat varsa toplanır.
export const summarizeInvoices = (invoices = []) => {
  const months = lastMonths();
  const totals = Object.fromEntries(months.map((ay) => [ay, {}]));
  const latest = {};

  for (const inv of invoices) {
    const key = seriesOfType(inv.tip);
    if (!key || !inv.donem || inv.tutar == null) continue;
    if (totals[inv.donem]) totals[inv.donem][key] = (totals[inv.donem][key] || 0) + inv.tutar;

    const cur = latest[key];
    if (!cur || inv.donem > cur.donem) {
      latest[key] = { donem: inv.donem, tutar: inv.tutar, tarih: inv.tarih, durumlar: [inv.durum] };
    } else if (inv.donem === cur.donem) {
      cur.tutar += inv.tutar;
      cur.durumlar.push(inv.durum);
      if ((inv.tarih || '') > (cur.tarih || '')) cur.tarih = inv.tarih;
    }
  }

  return {
    son: latest,
    aylik: months.map((ay) => ({ ay, ...totals[ay] })),
  };
};
