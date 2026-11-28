// Faturalar: Logo'nun eski portal için ürettiği PDF'ler bir klasörden okunur (Saed Bey, 26 Kasım).
// Düzen: {klasör}\{vergiNo}\{YYYY-MM-DD}\{TİP}_{YYYY-MM-DD}_{vergiNo}_{tesisatNo}_({tutar}).PDF
// Örnek ad: ELK_2026-09-30_1234567890_2-153_(77969.41).PDF
// Dosya adında son ödeme tarihi ve ödeme durumu yok; bu alanlar boş döner.
//
// Kavaleto: aynı klasördeki KAV dosyaları fatura değil, kavaleto (deri atığı) sevk kayıtlarıdır
// ve Kavaleto sayfasında gösterilir (28 Kasım). Ad: KAV_{YYYY-MM-DD}_{sevkNo}_{malzemeKodu}_({ton}).pdf
// Örnek: KAV_2025-11-17_55219_200-087_(1.55).pdf. Adda vergi no yok; dosya firmanın klasöründe durur.
// Parantezdeki değer tutar değil, ton cinsinden miktardır (ERP'deki Kavaleto Raporu ile aynı alanlar).
//
// Güvenlik: Klasör yalnızca oturumdaki firmanın vergi numarasıyla açılır. İndirmede dosya yolu
// istekten alınmaz; firmanın listesi yeniden okunur ve id bu listede varsa dosya verilir.

import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

const VERGI_NO = /^\d{10,11}$/;
const DATE_DIR = /^\d{4}-\d{2}-\d{2}$/;
const FILE_NAME = /^([A-Z]{3})_(\d{4}-\d{2}-\d{2})_(\d{10,11})_(.+)_\((-?[\d.,]+)\)\.pdf$/i;
const KAV_NAME = /^KAV_(\d{4}-\d{2}-\d{2})_(\d+)_([^_]+)_\((-?[\d.,]+)\)\.pdf$/i;

// "77969.41", "77969,41", "1.234,56" -> sayı
export function parseAmount(text) {
  let s = text;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

// Dosya adını sözleşmedeki fatura kaydına çevirir; biçime uymayan veya başka firmaya ait ad için null.
export function parseInvoiceFile(fileName, vergiNo) {
  const m = FILE_NAME.exec(fileName);
  if (!m) return null;
  const [, tip, tarih, dosyaVergiNo, tesisatNo, tutar] = m;
  if (dosyaVergiNo !== vergiNo) return null;
  return {
    tip: tip.toUpperCase(),
    donem: tarih.slice(0, 7),
    tarih,
    sonOdeme: null,
    tesisatNo,
    tutar: parseAmount(tutar),
    durum: null,
  };
}

// KAV dosya adını Kavaleto sözleşmesindeki kayda çevirir; biçime uymayan ad için null.
export function parseKavaletoFile(fileName) {
  const m = KAV_NAME.exec(fileName);
  if (!m) return null;
  const [, tarih, sevkNo, malzemeKodu, miktar] = m;
  return { sevkNo, sevkTarihi: tarih, malzemeKodu, miktarTon: parseAmount(miktar), aracPlaka: null };
}

const invoiceId = (relPath) => createHash('sha256').update(relPath).digest('hex').slice(0, 20);

const listDir = async (dir) => {
  try {
    return await readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
};

// Firmanın klasöründeki kayıtlar (varsayılan: faturalar); her kayıtta dosyanın tam yolu (_path)
// da döner, yanıta eklenmez. `parse` dosya adını kayda çevirir, uymayan dosyayı atlar (null).
async function scanFirm(rootDir, vergiNo, parse = (name) => parseInvoiceFile(name, vergiNo)) {
  if (!rootDir || !VERGI_NO.test(vergiNo || '')) return [];
  const firmDir = join(rootDir, vergiNo);
  const items = [];
  for (const dateDir of await listDir(firmDir)) {
    if (!dateDir.isDirectory() || !DATE_DIR.test(dateDir.name)) continue;
    for (const file of await listDir(join(firmDir, dateDir.name))) {
      if (!file.isFile()) continue;
      const invoice = parse(file.name);
      if (!invoice) continue;
      const rel = `${dateDir.name}/${file.name}`;
      items.push({ id: invoiceId(rel), ...invoice, _path: join(firmDir, dateDir.name, file.name) });
    }
  }
  return items;
}

const scanInvoices = async (rootDir, vergiNo) =>
  (await scanFirm(rootDir, vergiNo)).sort(
    (a, b) => b.tarih.localeCompare(a.tarih) || a.tip.localeCompare(b.tip)
  );

const scanKavaleto = async (rootDir, vergiNo) =>
  (await scanFirm(rootDir, vergiNo, parseKavaletoFile)).sort((a, b) =>
    b.sevkTarihi.localeCompare(a.sevkTarihi)
  );

const sendPdf = async (path, fileName, res) => {
  const { size } = await stat(path);
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Length', size);
  res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
  res.setHeader('Cache-Control', 'no-store');
  createReadStream(path).pipe(res);
};

// GET /api/invoices -> { odemeAktif, data: [...] }
export async function loadInvoices(rootDir, vergiNo) {
  const items = await scanInvoices(rootDir, vergiNo);
  // eslint-disable-next-line no-unused-vars
  return { odemeAktif: false, data: items.map(({ _path, ...invoice }) => invoice) };
}

// GET /api/invoices/{id}/pdf: yalnızca firmanın listesinde olan dosya.
export async function sendInvoicePdf(rootDir, vergiNo, id, res) {
  const invoice = (await scanInvoices(rootDir, vergiNo)).find((inv) => inv.id === id);
  if (!invoice) return false;
  const tesisat = invoice.tesisatNo.replace(/[^\w-]/g, '');
  await sendPdf(invoice._path, `${invoice.tip}_${invoice.tarih}_${tesisat}.pdf`, res);
  return true;
}

// GET /api/kavaleto -> { data: [{ id, sevkNo, sevkTarihi, miktarTon, malzemeKodu, aracPlaka, dosyaId }] }
export async function loadKavaleto(rootDir, vergiNo) {
  const items = await scanKavaleto(rootDir, vergiNo);
  // eslint-disable-next-line no-unused-vars
  return { data: items.map(({ _path, ...k }) => ({ ...k, dosyaId: k.id })) };
}

// GET /api/kavaleto/{id}/pdf: yalnızca firmanın klasöründeki kayıt.
export async function sendKavaletoPdf(rootDir, vergiNo, id, res) {
  const item = (await scanKavaleto(rootDir, vergiNo)).find((k) => k.id === id);
  if (!item) return false;
  await sendPdf(item._path, `KAV_${item.sevkTarihi}_${item.sevkNo.replace(/\D/g, '')}.pdf`, res);
  return true;
}
