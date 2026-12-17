import { Download, Gauge } from 'lucide-react';
import { getTuketimRaporu } from '../services/api';
import useApi from '../hooks/useApi';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/PageState';
import ParcelSelect from '../components/FirmSwitcher';
import { formatNumber, formatPeriod } from '../utils/format';

// Yıllık Tüketim Raporu: eski portaldeki tablo (Ahmet Bey, 16 Aralık). Seçili parselin son 12 ayı,
// tesisat başına; her tüketim türü için miktar ve bedel. Bedel KDV dahil; ödenmemiş faturanın kalem
// tutarı servisten gelmediği için o ayda "—" görünür ve toplama girmez.

const UNPAID_HINT = 'Fatura ödenmediği için kalem tutarı henüz alınamıyor.';

const sum = (values) => values.reduce((t, v) => t + v, 0);

// Kalemin ay ay değerleri, raporun 12 ayına hizalı: [{ ay, miktar, bedel, fatura }]
const byMonth = (kalem, aylar) => {
  const map = new Map(kalem.aylar.map((a) => [a.ay, a]));
  return aylar.map((ay) => ({ ay, ...map.get(ay), fatura: map.has(ay) }));
};

const totals = (kalem) => {
  const miktarlar = kalem.aylar.map((a) => a.miktar).filter((v) => v != null);
  const bedeller = kalem.aylar.map((a) => a.bedel).filter((v) => v != null);
  return {
    miktar: miktarlar.length ? sum(miktarlar) : null,
    bedel: bedeller.length ? sum(bedeller) : null,
    eksik: kalem.aylar.some((a) => a.bedel == null),
  };
};

const money = (v) => formatNumber(v, 2);

// Excel'in Türkçe ayarında doğrudan açılan CSV: noktalı virgül ayraç, ondalık virgül, UTF-8 BOM.
const csvNumber = (v, digits) =>
  v == null ? '' : v.toFixed(digits).replace('.', ',').replace(/,?0+$/, '');
const csvCell = (v) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

function downloadCsv(data) {
  const lines = [];
  for (const t of data.tesisatlar) {
    lines.push([
      `Tesisat No: ${t.tesisatNo || '-'}`,
      data.cariKod ? `Cari No: ${data.cariKod}` : '',
    ]);
    lines.push([
      'Dönem',
      ...t.kalemler.flatMap((k) => [`${k.ad} (${k.birim})`, `${k.ad} Bedel (TL)`]),
    ]);
    const rows = t.kalemler.map((k) => byMonth(k, data.aylar));
    data.aylar.forEach((ay, i) =>
      lines.push([
        formatPeriod(ay),
        ...rows.flatMap((r) => [csvNumber(r[i].miktar, 3), csvNumber(r[i].bedel, 2)]),
      ])
    );
    lines.push([
      'Toplam',
      ...t.kalemler.flatMap((k) => {
        const top = totals(k);
        return [csvNumber(top.miktar, 3), csvNumber(top.bedel, 2)];
      }),
    ]);
    lines.push([]);
  }
  const text = lines.map((l) => l.map((c) => csvCell(String(c))).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['﻿', text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `yillik-tuketim-raporu-${data.aylar[data.aylar.length - 1] || ''}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

const groupBg = (i) => (i % 2 === 0 ? 'bg-gray-50/70' : '');

function TesisatTable({ tesisat, aylar, cariKod }) {
  const { kalemler } = tesisat;
  const rows = kalemler.map((k) => byMonth(k, aylar));
  const toplamlar = kalemler.map(totals);
  const eksikVar = toplamlar.some((t) => t.eksik);

  return (
    <div className='overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm'>
      <div className='flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 bg-gray-50/70 px-6 py-4'>
        <h3 className='font-bold text-gray-800'>Tesisat No: {tesisat.tesisatNo || '—'}</h3>
        {cariKod && <span className='text-xs font-medium text-gray-500'>Cari No: {cariKod}</span>}
      </div>
      <div className='overflow-x-auto'>
        <table className='min-w-full text-sm'>
          <thead>
            <tr className='border-b border-gray-200 text-gray-900'>
              <th
                scope='col'
                rowSpan={2}
                className='sticky left-0 z-10 bg-white px-4 py-3 text-left font-semibold'
              >
                Dönem
              </th>
              {kalemler.map((k, i) => (
                <th
                  key={k.tur}
                  scope='colgroup'
                  colSpan={2}
                  className={`whitespace-nowrap px-3 pt-3 text-center font-semibold ${groupBg(i)}`}
                >
                  {k.ad}
                </th>
              ))}
            </tr>
            <tr className='border-b border-gray-200 text-xs font-medium text-gray-500'>
              {kalemler.map((k, i) => [
                <th
                  key={`${k.tur}-m`}
                  scope='col'
                  className={`whitespace-nowrap px-3 pb-3 pt-1 text-right ${groupBg(i)}`}
                >
                  Miktar ({k.birim})
                </th>,
                <th
                  key={`${k.tur}-b`}
                  scope='col'
                  className={`whitespace-nowrap px-3 pb-3 pt-1 text-right ${groupBg(i)}`}
                >
                  Bedel (TL)
                </th>,
              ])}
            </tr>
          </thead>
          <tbody className='divide-y divide-gray-100'>
            {aylar.map((ay, r) => (
              <tr key={ay} className='hover:bg-brand/5'>
                <th
                  scope='row'
                  className='sticky left-0 z-10 whitespace-nowrap bg-white px-3 py-2.5 text-left font-semibold text-gray-800'
                >
                  {formatPeriod(ay)}
                </th>
                {rows.map((row, i) => {
                  const h = row[r];
                  const unpaid = h.fatura && h.bedel == null;
                  return [
                    <td
                      key={`${kalemler[i].tur}-m`}
                      className={`whitespace-nowrap px-3 py-2.5 text-right text-gray-900 ${groupBg(i)}`}
                    >
                      {formatNumber(h.miktar)}
                    </td>,
                    <td
                      key={`${kalemler[i].tur}-b`}
                      title={unpaid ? UNPAID_HINT : undefined}
                      className={`whitespace-nowrap px-3 py-2.5 text-right ${
                        unpaid ? 'text-gray-400' : 'text-gray-900'
                      } ${groupBg(i)}`}
                    >
                      {money(h.bedel)}
                      {unpaid && <sup className='ml-0.5'>*</sup>}
                    </td>,
                  ];
                })}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className='border-t-2 border-gray-200 font-bold text-gray-900'>
              <th scope='row' className='sticky left-0 z-10 bg-white px-4 py-3 text-left font-bold'>
                Toplam
              </th>
              {toplamlar.map((t, i) => [
                <td
                  key={`${kalemler[i].tur}-m`}
                  className={`whitespace-nowrap px-3 py-3 text-right ${groupBg(i)}`}
                >
                  {formatNumber(t.miktar)}
                </td>,
                <td
                  key={`${kalemler[i].tur}-b`}
                  className={`whitespace-nowrap px-3 py-3 text-right ${groupBg(i)}`}
                >
                  {money(t.bedel)}
                  {t.eksik && <sup className='ml-0.5'>*</sup>}
                </td>,
              ])}
            </tr>
          </tfoot>
        </table>
      </div>
      {eksikVar && (
        <p className='border-t border-gray-100 px-6 py-3 text-xs text-gray-500'>
          * {UNPAID_HINT} Bu aylar bedel toplamına dahil değildir.
        </p>
      )}
    </div>
  );
}

export default function TuketimRaporu() {
  const { data, loading, error, reload } = useApi(getTuketimRaporu);
  const tesisatlar = data?.tesisatlar || [];

  return (
    <div className='mx-auto max-w-7xl'>
      <div className='mb-6 flex flex-wrap items-end justify-between gap-4'>
        <div>
          <h1 className='text-2xl font-bold text-gray-800'>Yıllık Tüketim Raporu</h1>
          <p className='mt-1 text-sm text-gray-500'>
            Son 12 ayın tüketim miktarları ve fatura bedelleri, tesisat bazında. Bedeller KDV
            dahildir.
          </p>
        </div>
        {tesisatlar.length > 0 && (
          <button
            type='button'
            onClick={() => downloadCsv(data)}
            className='flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 shadow-sm hover:bg-brand/5 hover:text-brand'
          >
            <Download className='h-4 w-4' />
            Excel'e Aktar
          </button>
        )}
      </div>

      <ParcelSelect label='Parsel:' className='mb-4' />

      {loading ? (
        <LoadingState text='Tüketim raporu yükleniyor...' />
      ) : error ? (
        <div className='rounded-2xl border border-gray-200 bg-white shadow-sm'>
          <ErrorState error={error} onRetry={reload} />
        </div>
      ) : tesisatlar.length === 0 ? (
        <div className='rounded-2xl border border-gray-200 bg-white shadow-sm'>
          <EmptyState icon={Gauge} text='Son 12 ayda tüketim faturası bulunmamaktadır.' />
        </div>
      ) : (
        <div className='space-y-6'>
          {tesisatlar.map((t) => (
            <TesisatTable
              key={t.tesisatNo || '-'}
              tesisat={t}
              aylar={data.aylar}
              cariKod={data.cariKod}
            />
          ))}
        </div>
      )}
    </div>
  );
}
