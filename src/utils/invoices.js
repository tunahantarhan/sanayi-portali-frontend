// Fatura listesi yardımcıları (Faturalar sayfası).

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

// Fatura tipinden (ELK, GAZ...) config'teki grubu bulur; listede olmayan tip `digerleri` grubuna düşer.
const fallbackGroup = tenantConfig.invoiceGroups.find((g) => g.digerleri);
export const invoiceGroup = (tip) =>
  tenantConfig.invoiceGroups.find((g) => g.tipler.includes(tip)) || fallbackGroup || null;

export const groupOfType = (tip) => invoiceGroup(tip)?.key;
