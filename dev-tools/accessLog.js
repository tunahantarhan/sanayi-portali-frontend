// Giriş kaydı (10 Aralık): kim, ne zaman giriş yaptı. Ayda bir CSV dosyası:
// logs\girisler-2026-12.csv (Excel'de doğrudan açılır: UTF-8 BOM, ";" ayraç, Türkiye saati).
// Vergi numarasının yalnızca son 4 hanesi yazılır (kullanıcı kararı); kod, şifre ve token hiçbir
// zaman yazılmaz. Dosyalar `logs` içinde durduğu için web'den açılamaz ve güncellemede silinmez.

import { existsSync } from 'node:fs';
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const COLUMNS = ['Tarih', 'Olay', 'Vergi no', 'Firma', 'Kayıt sayısı', 'IP'];
// Başarılı girişin olay adı (erpDevProxy.js'teki verify ucu yazar)
export const GIRIS = 'Giriş';

// "2026-12-10 17:45:03" (sunucunun saat diliminden bağımsız)
const istanbulTime = (date) => date.toLocaleString('sv-SE', { timeZone: 'Europe/Istanbul' });

// Excel'de formül olarak çalışmasın diye =, +, -, @ ile başlayan değerlerin önüne ' eklenir.
const csvField = (value) => {
  let s = String(value ?? '').replace(/[\r\n]+/g, ' ');
  if (/^[=+\-@]/.test(s)) s = `'${s}`;
  return /[;"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const maskVergiNo = (vergiNo) => (vergiNo ? `...${String(vergiNo).slice(-4)}` : '');

// dir verilmezse (npm run dev) satır yalnızca terminale yazılır.
// -> (olay, { vergiNo?, firma?, kayit?, ip? }) => void
export function createAccessLog(dir, onLog) {
  let queue = Promise.resolve();
  return (olay, { vergiNo, firma, kayit, ip } = {}) => {
    const stamp = istanbulTime(new Date());
    const fields = [stamp, olay, maskVergiNo(vergiNo), firma, kayit, ip];
    if (!dir) {
      onLog(`giriş kaydı: ${fields.filter((f) => f != null && f !== '').join(' | ')}`);
      return;
    }
    const file = join(dir, `girisler-${stamp.slice(0, 7)}.csv`);
    const row = `${fields.map(csvField).join(';')}\r\n`;
    // Sırayla yazılır; yazılamazsa giriş engellenmez, yalnızca loga not düşülür.
    queue = queue
      .then(async () => {
        if (!existsSync(file)) {
          await mkdir(dir, { recursive: true });
          await appendFile(file, `\uFEFF${COLUMNS.join(';')}\r\n`);
        }
        await appendFile(file, row);
      })
      .catch((err) => onLog(`giriş kaydı yazılamadı (${file}): ${err.message}`));
  };
}

// ---- Okuma (ERP'nin giriş raporu için, 11 Aralık) ----

// csvField'in tersi: ";" ile ayrılmış satırı alanlara böler, formül korumasındaki ' işaretini atar.
const parseRow = (line) => {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c !== '"') cur += c;
      else if (line[i + 1] === '"') {
        cur += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && cur === '') quoted = true;
    else if (c === ';') {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out.map((f) => (/^'[=+\-@]/.test(f) ? f.slice(1) : f));
};

// '2026-12-15', '2027-01-31' -> ['2026-12', '2027-01']
const monthsBetween = (from, to) => {
  const months = [];
  let [y, m] = from.split('-').map(Number);
  for (;;) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    if (key > to.slice(0, 7)) return months;
    months.push(key);
    if (++m > 12) [y, m] = [y + 1, 1];
  }
};

// Başlangıç ve bitiş günü dahil (YYYY-AA-GG, Türkiye saati). Tarih ISO biçiminde döner;
// Türkiye 2016'dan beri sürekli UTC+3.
// -> [{ tarih, olay, vergiNo ('...1234'), firma, kayitSayisi, ip }]
export async function readAccessLog(dir, baslangic, bitis) {
  const rows = [];
  for (const month of monthsBetween(baslangic, bitis)) {
    let text;
    try {
      text = await readFile(join(dir, `girisler-${month}.csv`), 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') continue;
      throw err;
    }
    for (const line of text
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)
      .slice(1)) {
      const [tarih = '', olay, vergiNo, firma, kayit, ip] = parseRow(line);
      const gun = tarih.slice(0, 10);
      // Boş ya da yarım yazılmış satırlar atlanır.
      if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(tarih) || gun < baslangic || gun > bitis) {
        continue;
      }
      rows.push({
        tarih: `${tarih.replace(' ', 'T')}+03:00`,
        olay,
        vergiNo: vergiNo || null,
        firma: firma || null,
        kayitSayisi: kayit ? Number(kayit) : null,
        ip: ip || null,
      });
    }
  }
  return rows;
}

// Firma bazında başarılı giriş özeti (vergi no son 4 hane + firma adı).
// -> [{ firma, vergiNo, girisSayisi, ilkGiris, sonGiris }], en çok girişten aza
export const summarizeLogins = (rows) => {
  const byFirm = new Map();
  for (const r of rows) {
    if (r.olay !== GIRIS) continue;
    const key = `${r.vergiNo}|${r.firma}`;
    const s = byFirm.get(key);
    if (s) {
      s.girisSayisi += 1;
      s.sonGiris = r.tarih;
    } else {
      byFirm.set(key, {
        firma: r.firma,
        vergiNo: r.vergiNo,
        girisSayisi: 1,
        ilkGiris: r.tarih,
        sonGiris: r.tarih,
      });
    }
  }
  return [...byFirm.values()].sort(
    (a, b) => b.girisSayisi - a.girisSayisi || String(a.firma).localeCompare(String(b.firma), 'tr')
  );
};
