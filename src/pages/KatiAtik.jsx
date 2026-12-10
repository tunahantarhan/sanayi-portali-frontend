import { useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { getKatiAtikList, fileUrls } from '../services/api';
import useApi from '../hooks/useApi';
import usePagination from '../hooks/usePagination';
import SortableTh from '../components/ui/SortableTh';
import Pagination from '../components/ui/Pagination';
import FileLink from '../components/ui/FileLink';
import { ErrorState } from '../components/ui/PageState';
import { formatDate, formatNumber, toTimestamp } from '../utils/format';
import { sortList, nextSort } from '../utils/sort';
import ParselLabel from '../components/ui/ParselLabel';

// Tarih ve belgeler dışındaki sütunlar, hiçbir kayıtta değeri yoksa gizlenir.
// wrap: uzun metin alt satıra geçer; align right: sayı.
const OPTIONAL_COLUMNS = [
  { key: 'irsaliyeNo', label: 'İrsaliye No' },
  { key: 'atikCinsi', label: 'Atık Cinsi', wrap: true },
  { key: 'tasimaSekli', label: 'Taşıma Şekli' },
  { key: 'parsel', label: 'Parsel' },
  { key: 'faturaNo', label: 'Fatura No' },
  {
    key: 'miktarTon',
    label: 'Miktar',
    align: 'right',
    format: (v) => `${formatNumber(v, 2)} Ton`,
  },
];

const SORTERS = {
  tarih: (k) => toTimestamp(k.tarih),
  ...Object.fromEntries(OPTIONAL_COLUMNS.map(({ key }) => [key, (k) => k[key]])),
};

const hasValue = (v) => v != null && v !== '';

export default function KatiAtik() {
  const { data, loading, error, reload } = useApi(getKatiAtikList);
  const [sortConfig, setSortConfig] = useState({ key: 'tarih', direction: 'desc' });

  const sortedData = useMemo(() => sortList(data || [], SORTERS, sortConfig), [data, sortConfig]);
  const pages = usePagination(sortedData, `${sortConfig.key}|${sortConfig.direction}`);
  const onSort = (key) => setSortConfig(nextSort(sortConfig, key));

  const columns = OPTIONAL_COLUMNS.filter((c) => (data || []).some((k) => hasValue(k[c.key])));
  const columnCount = columns.length + 2;

  return (
    <div className='mx-auto max-w-7xl'>
      <div className='mb-6'>
        <h1 className='text-2xl font-bold text-gray-800'>Katı Atık</h1>
        <p className='mt-1 text-sm text-gray-500'>Katı atık kayıtları.</p>
      </div>

      <div className='overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm'>
        {error ? (
          <ErrorState error={error} onRetry={reload} />
        ) : (
          <div className='overflow-x-auto'>
            <table className='min-w-full divide-y divide-gray-200'>
              <thead className='select-none bg-gray-50/50'>
                <tr>
                  <SortableTh k='tarih' sortConfig={sortConfig} onSort={onSort}>
                    Tarih
                  </SortableTh>
                  {columns.map((c) => (
                    <SortableTh
                      key={c.key}
                      k={c.key}
                      sortConfig={sortConfig}
                      onSort={onSort}
                      align={c.align}
                    >
                      {c.label}
                    </SortableTh>
                  ))}
                  <th
                    scope='col'
                    className='px-6 py-4 text-right text-sm font-semibold text-gray-900'
                  >
                    Belgeler
                  </th>
                </tr>
              </thead>
              <tbody className='divide-y divide-gray-100 bg-white'>
                {loading ? (
                  <tr>
                    <td colSpan={columnCount} className='py-12 text-center text-sm text-gray-500'>
                      <div className='flex items-center justify-center gap-2'>
                        <Loader2 className='h-5 w-5 animate-spin text-brand' />
                        <span>Katı atık kayıtları yükleniyor...</span>
                      </div>
                    </td>
                  </tr>
                ) : sortedData.length === 0 ? (
                  <tr>
                    <td colSpan={columnCount} className='py-12 text-center text-sm text-gray-500'>
                      Son 12 ayda katı atık kaydı bulunmamaktadır.
                    </td>
                  </tr>
                ) : (
                  pages.pageItems.map((k) => (
                    <tr key={k.id} className='transition-colors hover:bg-gray-50/50'>
                      <td className='whitespace-nowrap px-6 py-4 text-sm font-semibold text-gray-900'>
                        {formatDate(k.tarih)}
                        <ParselLabel parsel={k.kayitParsel} />
                      </td>
                      {columns.map((c) => (
                        <td
                          key={c.key}
                          className={`px-6 py-4 text-sm ${
                            c.wrap
                              ? 'min-w-[12rem] max-w-xs text-gray-500'
                              : 'whitespace-nowrap text-gray-700'
                          } ${c.align === 'right' ? 'text-right font-bold text-gray-900' : ''}`}
                        >
                          {!hasValue(k[c.key]) ? '—' : c.format ? c.format(k[c.key]) : k[c.key]}
                        </td>
                      ))}
                      <td className='px-6 py-4 text-right text-sm'>
                        {k.dosyalar?.length ? (
                          <div className='flex flex-wrap items-center justify-end gap-x-4 gap-y-1'>
                            {k.dosyalar.map((d) => (
                              <FileLink
                                key={d.id}
                                url={fileUrls.katiAtikFile(k.id, d.id)}
                                label={d.ad}
                                fileName={d.ad}
                                className='max-w-[200px]'
                              />
                            ))}
                          </div>
                        ) : (
                          <span className='text-xs text-gray-400'>Belge yok</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
        <Pagination pagination={pages} />
      </div>
    </div>
  );
}
