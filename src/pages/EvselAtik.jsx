import { useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { getEvselAtikList, fileUrls } from '../services/api';
import useApi from '../hooks/useApi';
import usePagination from '../hooks/usePagination';
import SortableTh from '../components/ui/SortableTh';
import Pagination from '../components/ui/Pagination';
import FileLink from '../components/ui/FileLink';
import { ErrorState } from '../components/ui/PageState';
import { formatDate, formatNumber, toTimestamp } from '../utils/format';
import { sortList, nextSort } from '../utils/sort';
import ParselLabel from '../components/ui/ParselLabel';

const SORTERS = {
  tarih: (k) => toTimestamp(k.tarih),
  atikTuru: (k) => k.atikTuru,
  tasimaSekli: (k) => k.tasimaSekli,
  parsel: (k) => k.parsel,
  adet: (k) => k.adet,
};

const COLUMN_COUNT = 6;

export default function EvselAtik() {
  const { data, loading, error, reload } = useApi(getEvselAtikList);
  const [sortConfig, setSortConfig] = useState({ key: 'tarih', direction: 'desc' });

  const sortedData = useMemo(() => sortList(data || [], SORTERS, sortConfig), [data, sortConfig]);
  const pages = usePagination(sortedData, `${sortConfig.key}|${sortConfig.direction}`);
  const onSort = (key) => setSortConfig(nextSort(sortConfig, key));

  return (
    <div className='mx-auto max-w-7xl'>
      <div className='mb-6'>
        <h1 className='text-2xl font-bold text-gray-800'>Evsel Atık</h1>
        <p className='mt-1 text-sm text-gray-500'>Evsel atık kayıtları.</p>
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
                  <SortableTh k='atikTuru' sortConfig={sortConfig} onSort={onSort}>
                    Atık Türü
                  </SortableTh>
                  <SortableTh k='tasimaSekli' sortConfig={sortConfig} onSort={onSort}>
                    Taşıma Şekli
                  </SortableTh>
                  <SortableTh k='parsel' sortConfig={sortConfig} onSort={onSort}>
                    Parsel
                  </SortableTh>
                  <SortableTh k='adet' sortConfig={sortConfig} onSort={onSort} align='right'>
                    Adet
                  </SortableTh>
                  <th
                    scope='col'
                    className='px-6 py-4 text-right text-sm font-semibold text-gray-900'
                  >
                    İrsaliye
                  </th>
                </tr>
              </thead>
              <tbody className='divide-y divide-gray-100 bg-white'>
                {loading ? (
                  <tr>
                    <td colSpan={COLUMN_COUNT} className='py-12 text-center text-sm text-gray-500'>
                      <div className='flex items-center justify-center gap-2'>
                        <Loader2 className='h-5 w-5 animate-spin text-brand' />
                        <span>Evsel atık kayıtları yükleniyor...</span>
                      </div>
                    </td>
                  </tr>
                ) : sortedData.length === 0 ? (
                  <tr>
                    <td colSpan={COLUMN_COUNT} className='py-12 text-center text-sm text-gray-500'>
                      Son 12 ayda evsel atık kaydı bulunmamaktadır.
                    </td>
                  </tr>
                ) : (
                  pages.pageItems.map((k) => (
                    <tr key={k.id} className='transition-colors hover:bg-gray-50/50'>
                      <td className='whitespace-nowrap px-6 py-4 text-sm font-semibold text-gray-900'>
                        {formatDate(k.tarih)}
                        <ParselLabel parsel={k.kayitParsel} />
                      </td>
                      <td className='whitespace-nowrap px-6 py-4 text-sm text-gray-700'>
                        {k.atikTuru || '—'}
                      </td>
                      <td className='whitespace-nowrap px-6 py-4 text-sm text-gray-500'>
                        {k.tasimaSekli || '—'}
                      </td>
                      <td className='whitespace-nowrap px-6 py-4 text-sm text-gray-500'>
                        {k.parsel || '—'}
                      </td>
                      <td className='whitespace-nowrap px-6 py-4 text-right text-sm font-bold text-gray-900'>
                        {k.adet == null ? '—' : formatNumber(k.adet)}
                      </td>
                      <td className='whitespace-nowrap px-6 py-4 text-right text-sm'>
                        <div className='flex items-center justify-end gap-4'>
                          {k.form && (
                            <FileLink url={fileUrls.evselAtikForm(k.id)} label='İrsaliye' />
                          )}
                          {k.dosya && <FileLink url={fileUrls.evselAtikDosya(k.id)} label='EK' />}
                          {!k.form && !k.dosya && (
                            <span className='text-xs text-gray-400'>Belge yok</span>
                          )}
                        </div>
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
