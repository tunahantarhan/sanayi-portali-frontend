import { useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { tenantConfig } from '../config';
import { getKanalIzinleri, fileUrls } from '../services/api';
import useApi from '../hooks/useApi';
import usePagination from '../hooks/usePagination';
import SortableTh from '../components/ui/SortableTh';
import Pagination from '../components/ui/Pagination';
import FileLink from '../components/ui/FileLink';
import { ErrorState } from '../components/ui/PageState';
import { daysUntil, formatDate, formatDaysLeft, toTimestamp } from '../utils/format';
import { expiryTone, hasValidKanalIzni } from '../utils/warnings';
import { sortList, nextSort } from '../utils/sort';
import ParselLabel from '../components/ui/ParselLabel';

// Kanal Bağlantı İzni (5 Aralık, Ahmet Bey): kanal bağlantı ve deşarj (kalite kontrol vb.) izin
// belgeleri. Yalnızca üç onayı tamamlanmış kayıtlar listelenir. Kalan gün, Firmam'daki izin kartıyla
// aynı eşikle renklenir.

const SORTERS = {
  turAd: (k) => k.turAd,
  evrakNo: (k) => k.evrakNo,
  basvuruTarihi: (k) => toTimestamp(k.basvuruTarihi),
  onayTarihi: (k) => toTimestamp(k.onayTarihi),
  bitisTarihi: (k) => toTimestamp(k.bitisTarihi),
  durumText: (k) => k.durumText,
};

export default function KanalIzinleri() {
  const { data, loading, error, reload } = useApi(getKanalIzinleri);
  const [sortConfig, setSortConfig] = useState({ key: 'basvuruTarihi', direction: 'desc' });

  const sortedData = useMemo(() => sortList(data || [], SORTERS, sortConfig), [data, sortConfig]);
  const pages = usePagination(sortedData, `${sortConfig.key}|${sortConfig.direction}`);
  const onSort = (key) => setSortConfig(nextSort(sortConfig, key));
  const hasBitis = (data || []).some((k) => k.bitisTarihi);
  // Geçerli bir izin varsa süresi dolmuş eski izinler uyarı rengiyle değil gri gösterilir.
  const hasValid = hasValidKanalIzni(data);
  // Bağlı evrakın Başvuru & Evrak Takip'te görünen dosyaları (10 Aralık); hiçbir kayıtta yoksa
  // sütun gizlenir.
  const hasForm = (data || []).some((k) => k.belgeler?.length);
  const columnCount = 5 + (hasBitis ? 1 : 0) + (hasForm ? 1 : 0);

  return (
    <div className='mx-auto max-w-7xl'>
      <div className='mb-6'>
        <h1 className='text-2xl font-bold text-gray-800'>Kanal Bağlantı İzni</h1>
        <p className='mt-1 text-sm text-gray-500'>Kanal bağlantı ve deşarj izin belgeleriniz.</p>
      </div>

      <div className='overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm'>
        {error ? (
          <ErrorState error={error} onRetry={reload} />
        ) : (
          <div className='overflow-x-auto'>
            <table className='min-w-full divide-y divide-gray-200'>
              <thead className='select-none bg-gray-50/50'>
                <tr>
                  <SortableTh k='turAd' sortConfig={sortConfig} onSort={onSort}>
                    Belge Türü
                  </SortableTh>
                  <SortableTh k='evrakNo' sortConfig={sortConfig} onSort={onSort}>
                    Evrak No
                  </SortableTh>
                  <SortableTh k='basvuruTarihi' sortConfig={sortConfig} onSort={onSort}>
                    Başvuru Tarihi
                  </SortableTh>
                  <SortableTh k='onayTarihi' sortConfig={sortConfig} onSort={onSort}>
                    Onay Tarihi
                  </SortableTh>
                  {hasBitis && (
                    <SortableTh k='bitisTarihi' sortConfig={sortConfig} onSort={onSort}>
                      Geçerlilik
                    </SortableTh>
                  )}
                  <SortableTh k='durumText' sortConfig={sortConfig} onSort={onSort}>
                    Durum
                  </SortableTh>
                  {hasForm && (
                    <th
                      scope='col'
                      className='px-6 py-4 text-right text-sm font-semibold text-gray-900'
                    >
                      Belgeler
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className='divide-y divide-gray-100 bg-white'>
                {loading ? (
                  <tr>
                    <td colSpan={columnCount} className='py-12 text-center text-sm text-gray-500'>
                      <div className='flex items-center justify-center gap-2'>
                        <Loader2 className='h-5 w-5 animate-spin text-brand' />
                        <span>İzin belgeleri yükleniyor...</span>
                      </div>
                    </td>
                  </tr>
                ) : sortedData.length === 0 ? (
                  <tr>
                    <td colSpan={columnCount} className='py-12 text-center text-sm text-gray-500'>
                      Kanal bağlantı izniniz bulunmamaktadır.
                    </td>
                  </tr>
                ) : (
                  pages.pageItems.map((k) => {
                    const days = daysUntil(k.bitisTarihi);
                    const tone =
                      hasValid && days !== null && days < 0
                        ? {
                            text: 'text-gray-500',
                            badge: 'bg-gray-100 text-gray-600 ring-gray-500/20',
                          }
                        : expiryTone(days, tenantConfig.warningThresholdDays.kanalIzni);
                    return (
                      <tr key={k.id} className='transition-colors hover:bg-gray-50/50'>
                        <td className='px-6 py-4 text-sm font-semibold text-gray-900'>
                          {/* Eski kayıtlarda tür boş gelebiliyor (5 Aralık, gerçek yanıt) */}
                          {k.turAd || (
                            <span className='font-normal text-gray-400'>Türü belirtilmemiş</span>
                          )}
                          <ParselLabel parsel={k.kayitParsel} />
                        </td>
                        <td className='whitespace-nowrap px-6 py-4 text-sm text-gray-500'>
                          {k.evrakNo || '—'}
                        </td>
                        <td className='whitespace-nowrap px-6 py-4 text-sm text-gray-700'>
                          {formatDate(k.basvuruTarihi)}
                        </td>
                        <td className='whitespace-nowrap px-6 py-4 text-sm text-gray-700'>
                          {formatDate(k.onayTarihi)}
                        </td>
                        {hasBitis && (
                          <td className='whitespace-nowrap px-6 py-4 text-sm'>
                            {k.bitisTarihi ? (
                              <div className='flex flex-col items-start gap-1'>
                                <span className={`font-semibold ${tone.text}`}>
                                  {formatDate(k.bitisTarihi)}
                                </span>
                                <span
                                  className={`rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${tone.badge}`}
                                >
                                  {formatDaysLeft(days)}
                                </span>
                              </div>
                            ) : (
                              <span className='text-gray-400'>—</span>
                            )}
                          </td>
                        )}
                        <td className='whitespace-nowrap px-6 py-4 text-sm'>
                          {k.durumText ? (
                            <span className='rounded-full bg-gray-100 px-2.5 py-1 text-xs font-semibold text-gray-700 ring-1 ring-gray-500/20'>
                              {k.durumText}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        {hasForm && (
                          <td className='whitespace-nowrap px-6 py-4 text-right text-sm'>
                            {k.belgeler?.length ? (
                              <div className='flex flex-col items-end gap-1'>
                                {k.belgeler.map((b) => (
                                  <FileLink
                                    key={b.id}
                                    url={fileUrls.kanalIzinBelge(k.id, b.id)}
                                    label={
                                      k.belgeler.length > 1 ? b.ad.replace(/\.\w+$/, '') : 'Belge'
                                    }
                                    fileName={b.ad}
                                  />
                                ))}
                              </div>
                            ) : (
                              <span className='text-xs text-gray-400'>Belge yok</span>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })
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
