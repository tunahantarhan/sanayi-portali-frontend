import { Fragment, useState, useMemo } from 'react';
import {
  Filter,
  CreditCard,
  CheckCircle2,
  Clock,
  AlertCircle,
  Loader2,
  X,
  Info,
  FileText,
  ExternalLink,
  ChevronRight,
  Printer,
} from 'lucide-react';
import { getInvoices, fileUrls } from '../services/api';
import { useAuth } from '../auth/AuthContext';
import { tenantConfig } from '../config';
import useApi from '../hooks/useApi';
import FileLink from '../components/ui/FileLink';
import Modal from '../components/ui/Modal';
import SortableTh from '../components/ui/SortableTh';
import SegmentedTabs from '../components/ui/SegmentedTabs';
import { ErrorState } from '../components/ui/PageState';
import {
  formatCurrency,
  formatDate,
  formatNumber,
  formatPeriod,
  toTimestamp,
} from '../utils/format';
import Pagination from '../components/ui/Pagination';
import usePagination from '../hooks/usePagination';
import { groupOfType, invoiceGroup, recentInvoices } from '../utils/invoices';

const ALL = 'tumu';

const STATUS = {
  odendi: {
    label: 'Ödendi',
    icon: CheckCircle2,
    className: 'bg-green-50 text-green-700 ring-green-600/20',
  },
  bekliyor: {
    label: 'Ödeme Bekliyor',
    icon: Clock,
    className: 'bg-amber-50 text-amber-700 ring-amber-600/20',
  },
  gecikmis: {
    label: 'Gecikmiş',
    icon: AlertCircle,
    className: 'bg-red-50 text-red-700 ring-red-600/10',
  },
};

// İlave kalemlerde türün yerine kalemin adı yazar
const invoiceName = (inv) => inv.aciklama || invoiceGroup(inv.tip)?.label || inv.tip;

const SORTERS = {
  tip: invoiceName,
  donem: (inv) => inv.donem || '',
  tesisatNo: (inv) => inv.tesisatNo || '',
  sonOdeme: (inv) => toTimestamp(inv.sonOdeme),
  durum: (inv) => inv.durum || '',
  tutar: (inv) => inv.tutar ?? 0,
};

function StatusBadge({ status }) {
  const s = STATUS[status];
  if (!s) return <span className='text-sm text-gray-400'>—</span>;
  const Icon = s.icon;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${s.className}`}
    >
      <Icon className='h-3 w-3' /> {s.label}
    </span>
  );
}

// Logo'dan gelen tutar: 0 gelen kalemlerin anlamı netleşmedi (ödenmiş olabilir), "—" gösterilir.
const logoAmount = (v) => (v ? formatCurrency(v) : '—');

// Faturanın Logo e-belgesi (HTML). Belge ayrı, kısıtlı bir çerçevede açılır: içindeki script
// çalışmaz (sunucu da aynı kısıtlamayla gönderir). PDF düzelince buraya indirme düğmesi eklenecek.
function InvoiceDocumentModal({ invoice, onClose }) {
  const url = fileUrls.invoiceDocument(invoice.faturaNo);
  const [loaded, setLoaded] = useState(false);
  const title = invoice.tip === 'ILAVE' ? 'Fatura' : `${invoiceName(invoice)} Faturası`;
  return (
    <Modal
      title={title}
      subtitle={[invoice.faturaNo, formatPeriod(invoice.donem)].filter(Boolean).join(' · ')}
      icon={
        <div className='flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand/10'>
          <FileText className='h-5 w-5 text-brand' />
        </div>
      }
      size='max-w-5xl'
      onClose={onClose}
      footer={
        <>
          {url && (
            <a
              href={url}
              target='_blank'
              rel='noopener'
              className='inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-medium text-brand transition-colors hover:bg-brand/10'
            >
              <ExternalLink className='h-4 w-4' /> Yeni sekmede aç
            </a>
          )}
          {url && (
            // Belge kısıtlı çerçevede olduğundan içinden yazdırılamaz; yazdırma sürümü yeni sekmede açılır
            <a
              href={`${url}?yazdir=1`}
              target='_blank'
              rel='noopener'
              className='inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-medium text-brand transition-colors hover:bg-brand/10'
            >
              <Printer className='h-4 w-4' /> Yazdır
            </a>
          )}
          <button
            type='button'
            onClick={onClose}
            className='rounded-xl bg-gray-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-gray-800'
          >
            Kapat
          </button>
        </>
      }
    >
      {url ? (
        <div className='relative h-[70vh]'>
          {/* Belge ERP'den alınırken bekleme göstergesi (iframe ilerleme bilgisi vermez) */}
          {!loaded && (
            <div className='absolute inset-0 flex flex-col items-center justify-center gap-3 bg-white text-sm text-gray-500'>
              <Loader2 className='h-8 w-8 animate-spin text-brand' />
              Fatura yükleniyor...
            </div>
          )}
          <iframe
            src={url}
            title={title}
            sandbox=''
            referrerPolicy='no-referrer'
            onLoad={() => setLoaded(true)}
            className='h-full w-full border-0 bg-white'
          />
        </div>
      ) : (
        <p className='p-8 text-center text-sm text-gray-500'>
          Demo modunda fatura belgesi gösterilmez. Canlıda faturanın e-belgesi burada açılır.
        </p>
      )}
    </Modal>
  );
}

// Faturanın Logo kalemleri: akordeon açılınca ana tablonun sütunlarına hizalı satırlar (Ahmet Bey,
// 4 Aralık: ayrı tablo sütunları kaydırıyordu). Miktar, kalem adının altında yazar.
function InvoiceItemRows({ items, cols }) {
  return items.map((k, i) => (
    <tr key={i} className={`bg-gray-50/70 text-sm ${i === items.length - 1 ? 'border-b border-gray-200' : ''}`}>
      {cols.payment && <td />}
      <td className='py-2.5 pl-14 pr-6 text-gray-700'>
        {k.aciklama}
        {k.miktar != null && k.birim && (
          <span className='block text-xs text-gray-400'>
            {formatNumber(k.miktar, Number.isInteger(k.miktar) ? 0 : 2)} {k.birim}
          </span>
        )}
      </td>
      <td />
      {cols.tesisat && <td className='px-6 py-2.5 text-gray-500'>{k.tesisatNo || ''}</td>}
      {cols.dueDate && <td />}
      {cols.status && <td />}
      <td className='whitespace-nowrap px-6 py-2.5 text-right text-gray-700'>{logoAmount(k.tutar)}</td>
      <td />
    </tr>
  ));
}

export default function Faturalar() {
  const { firma } = useAuth();
  const firmRecords = firma?.firmalar || [];
  const { data, loading, error, reload } = useApi(getInvoices);
  const invoices = useMemo(
    () => recentInvoices(data?.data).filter((inv) => groupOfType(inv.tip)),
    [data]
  );
  const paymentEnabled = data?.odemeAktif ?? tenantConfig.features.payment;

  const [activeTab, setActiveTab] = useState(tenantConfig.invoiceGroups[0]?.key ?? ALL);
  const [selectedInvoices, setSelectedInvoices] = useState([]);
  const [sortConfig, setSortConfig] = useState({ key: 'donem', direction: 'desc' });

  const [documentInvoice, setDocumentInvoice] = useState(null);
  const [openRows, setOpenRows] = useState([]);
  const toggleRow = (id) =>
    setOpenRows((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState(ALL);
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');

  const hasStatus = invoices.some((inv) => inv.durum);
  const hasTesisat = invoices.some((inv) => inv.tesisatNo);
  // Klasörden okunan faturalarda son ödeme tarihi yok (dosya adında bulunmuyor)
  const hasDueDate = invoices.some((inv) => inv.sonOdeme);

  const handleSort = (key) => {
    const direction = sortConfig.key === key && sortConfig.direction === 'asc' ? 'desc' : 'asc';
    setSortConfig({ key, direction });
  };

  const clearFilters = () => {
    setStatusFilter(ALL);
    setMinAmount('');
    setMaxAmount('');
  };

  const hasActiveFilters = statusFilter !== ALL || minAmount !== '' || maxAmount !== '';

  const processedInvoices = useMemo(() => {
    let list = activeTab === ALL ? [...invoices] : invoices.filter((inv) => groupOfType(inv.tip) === activeTab);

    if (statusFilter !== ALL) list = list.filter((inv) => inv.durum === statusFilter);
    if (minAmount !== '') list = list.filter((inv) => inv.tutar >= parseFloat(minAmount));
    if (maxAmount !== '') list = list.filter((inv) => inv.tutar <= parseFloat(maxAmount));

    const getValue = SORTERS[sortConfig.key];
    if (getValue) {
      const dir = sortConfig.direction === 'asc' ? 1 : -1;
      list.sort((a, b) => {
        const av = getValue(a);
        const bv = getValue(b);
        if (typeof av === 'string') return av.localeCompare(bv, 'tr') * dir;
        return (av - bv) * dir;
      });
    }
    return list;
  }, [invoices, activeTab, statusFilter, minAmount, maxAmount, sortConfig]);

  const invoicePages = usePagination(
    processedInvoices,
    [activeTab, statusFilter, minAmount, maxAmount, sortConfig.key, sortConfig.direction].join('|')
  );

  const payable = processedInvoices.filter((inv) => inv.durum !== 'odendi');

  const handleSelectAll = (e) => {
    setSelectedInvoices(e.target.checked ? payable.map((inv) => inv.id) : []);
  };

  const handleSelectOne = (id) => {
    setSelectedInvoices((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const selectedTotal = invoices
    .filter((inv) => selectedInvoices.includes(inv.id))
    .reduce((sum, inv) => sum + (inv.tutar || 0), 0);

  const columnCount =
    4 +
    (paymentEnabled ? 1 : 0) +
    (hasStatus ? 1 : 0) +
    (hasTesisat ? 1 : 0) +
    (hasDueDate ? 1 : 0);

  return (
    <div className='relative mx-auto max-w-7xl pb-24'>
      <style>{`
        @keyframes rowFadeIn {
          0% { opacity: 0; transform: translateY(6px); }
          100% { opacity: 1; transform: translateY(0); }
        }
        .animate-cascade-row {
          animation: rowFadeIn 0.28s cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }
      `}</style>

      <div className='mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between'>
        <div>
          <h1 className='text-2xl font-bold text-gray-800'>Faturalar</h1>
          <p className='mt-1 text-sm text-gray-500'>
            Son {tenantConfig.invoiceMonths} ayın faturalarını inceleyin, başlığa tıklayarak sıralayın
            ve PDF olarak indirin.
          </p>
        </div>

        <button
          onClick={() => setIsFilterOpen(!isFilterOpen)}
          className={`flex items-center gap-2 self-start rounded-xl border px-4 py-2 text-sm font-medium transition-all duration-200 active:scale-95 sm:self-auto ${
            isFilterOpen || hasActiveFilters
              ? 'border-brand bg-brand/10 text-brand shadow-sm'
              : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
          }`}
        >
          <Filter
            className={`h-4 w-4 transition-transform duration-300 ${isFilterOpen ? 'rotate-180 text-brand' : ''}`}
          />
          Filtrele
          {hasActiveFilters && <span className='flex h-2 w-2 animate-pulse rounded-full bg-brand' />}
        </button>
      </div>

      {!paymentEnabled && (
        <div className='mb-6 flex items-start gap-2 rounded-xl border border-blue-100 bg-blue-50/60 p-3 text-xs text-blue-800'>
          <Info className='mt-0.5 h-4 w-4 shrink-0' />
          <p>
            Portal üzerinden online ödeme henüz aktif değildir. Faturalarınızı banka kanalları
            üzerinden ödeyebilirsiniz.
          </p>
        </div>
      )}

      {firmRecords.length > 1 && (
        <div className='mb-6 flex items-start gap-2 rounded-xl border border-blue-100 bg-blue-50/60 p-3 text-xs text-blue-800'>
          <Info className='mt-0.5 h-4 w-4 shrink-0' />
          <p>
            Vergi numaranıza bağlı {firmRecords.length} parsel var. Bu listede bütün
            parsellerinizin faturaları birlikte yer alır; tesisat numarasından ayırt
            edebilirsiniz. Ana sayfadaki tüketim grafikleri seçili parsele aittir.
          </p>
        </div>
      )}

      {/* Filtre paneli */}
      <div
        className={`overflow-hidden transition-all duration-300 ease-in-out ${
          isFilterOpen ? 'mb-6 max-h-96 opacity-100' : 'pointer-events-none mb-0 max-h-0 opacity-0'
        }`}
      >
        <div className='rounded-2xl border border-gray-200 bg-white p-5 shadow-sm'>
          <div className='mb-4 flex items-center justify-between border-b border-gray-100 pb-3'>
            <span className='text-sm font-bold text-gray-800'>Gelişmiş Filtreler</span>
            {hasActiveFilters && (
              <button
                onClick={clearFilters}
                className='flex items-center gap-1 text-xs text-red-500 transition-transform hover:underline active:scale-95'
              >
                <X className='h-3.5 w-3.5' /> Filtreleri Temizle
              </button>
            )}
          </div>

          <div className='grid grid-cols-1 gap-4 sm:grid-cols-3'>
            {hasStatus && (
              <div>
                <label className='mb-1.5 block text-xs font-semibold text-gray-600'>Ödeme Durumu</label>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className='w-full rounded-xl border border-gray-200 bg-gray-50 p-2.5 text-xs text-gray-700 outline-none transition-all focus:border-brand focus:bg-white'
                >
                  <option value={ALL}>Tüm Durumlar</option>
                  {Object.entries(STATUS).map(([key, s]) => (
                    <option key={key} value={key}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className='mb-1.5 block text-xs font-semibold text-gray-600'>Min Tutar (₺)</label>
              <input
                type='number'
                placeholder='Örn: 500'
                value={minAmount}
                onChange={(e) => setMinAmount(e.target.value)}
                className='w-full rounded-xl border border-gray-200 bg-gray-50 p-2.5 text-xs text-gray-700 outline-none transition-all focus:border-brand focus:bg-white'
              />
            </div>

            <div>
              <label className='mb-1.5 block text-xs font-semibold text-gray-600'>Max Tutar (₺)</label>
              <input
                type='number'
                placeholder='Örn: 15000'
                value={maxAmount}
                onChange={(e) => setMaxAmount(e.target.value)}
                className='w-full rounded-xl border border-gray-200 bg-gray-50 p-2.5 text-xs text-gray-700 outline-none transition-all focus:border-brand focus:bg-white'
              />
            </div>
          </div>
        </div>
      </div>

      {invoices.some((inv) => inv.kalemler?.length) && (
        <div className='mb-6 flex items-start gap-2 rounded-xl border border-gray-200 bg-white p-3 text-xs text-gray-600'>
          <Info className='mt-0.5 h-4 w-4 shrink-0 text-brand' />
          <p>
            Faturanın kalemlerini (yönetim aidatı, taşıma bedeli, vergiler vb.) görmek için satıra,
            faturanın tamamını görmek için fatura numarasına tıklayın. Kalem tutarları KDV dahildir.
            {activeTab === 'ilave' &&
              ' Bu sekmede tüketim faturaları dışında kesilen faturalar (analiz, hizmet bedelleri vb.) listelenir.'}
          </p>
        </div>
      )}

      {/* Fatura grupları */}
      <SegmentedTabs
        label='Fatura grupları'
        className='mb-6'
        tabs={[...tenantConfig.invoiceGroups, { key: ALL, label: 'Tümü' }]}
        value={activeTab}
        onChange={(key) => {
          setActiveTab(key);
          setSelectedInvoices([]);
        }}
      />

      <div className='overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm'>
        {error ? (
          <ErrorState error={error} onRetry={reload} />
        ) : (
          <div className='overflow-x-auto'>
            <table className='min-w-full divide-y divide-gray-200'>
              <thead className='select-none bg-gray-50/50'>
                <tr>
                  {paymentEnabled && (
                    <th scope='col' className='w-12 px-6 py-4 text-left'>
                      <input
                        type='checkbox'
                        aria-label='Tümünü seç'
                        className='h-4 w-4 rounded border-gray-300 text-brand focus:ring-brand'
                        onChange={handleSelectAll}
                        checked={payable.length > 0 && selectedInvoices.length === payable.length}
                      />
                    </th>
                  )}
                  <SortableTh sortConfig={sortConfig} onSort={handleSort} k='tip'>Fatura Türü</SortableTh>
                  <SortableTh sortConfig={sortConfig} onSort={handleSort} k='donem'>Dönem</SortableTh>
                  {hasTesisat && <SortableTh sortConfig={sortConfig} onSort={handleSort} k='tesisatNo'>Tesisat No</SortableTh>}
                  {hasDueDate && <SortableTh sortConfig={sortConfig} onSort={handleSort} k='sonOdeme'>Son Ödeme</SortableTh>}
                  {hasStatus && <SortableTh sortConfig={sortConfig} onSort={handleSort} k='durum'>Durum</SortableTh>}
                  <SortableTh sortConfig={sortConfig} onSort={handleSort} k='tutar' align='right'>
                    Tutar
                  </SortableTh>
                  <th scope='col' className='px-6 py-4 text-right text-sm font-semibold text-gray-900'>
                    Fatura
                  </th>
                </tr>
              </thead>
              <tbody className='divide-y divide-gray-100 bg-white'>
                {loading ? (
                  <tr>
                    <td colSpan={columnCount} className='py-12 text-center text-sm text-gray-500'>
                      <div className='flex items-center justify-center gap-2'>
                        <Loader2 className='h-5 w-5 animate-spin text-brand' />
                        <span>Faturalar yükleniyor...</span>
                      </div>
                    </td>
                  </tr>
                ) : processedInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={columnCount} className='py-12 text-center text-sm text-gray-500'>
                      Kriterlerinize uygun fatura kaydı bulunmamaktadır.
                    </td>
                  </tr>
                ) : (
                  invoicePages.pageItems.map((invoice, index) => {
                    const isPayable = invoice.durum !== 'odendi';
                    const isSelected = selectedInvoices.includes(invoice.id);
                    const hasDetail = invoice.kalemler?.length > 0;
                    const isOpen = hasDetail && openRows.includes(invoice.id);
                    const fromLogo = invoice.pdf === false;
                    return (
                      <Fragment key={`${invoice.id}-${sortConfig.key}-${sortConfig.direction}-${activeTab}`}>
                        <tr
                          style={{ animationDelay: `${Math.min(index * 30, 240)}ms` }}
                          onClick={hasDetail ? () => toggleRow(invoice.id) : undefined}
                          className={`animate-cascade-row transition-all duration-200 hover:bg-gray-50/70 ${
                            hasDetail ? 'cursor-pointer' : ''
                          } ${isSelected || isOpen ? 'bg-brand/5 hover:bg-brand/10' : ''}`}
                        >
                          {paymentEnabled && (
                            <td className='whitespace-nowrap px-6 py-4' onClick={(e) => e.stopPropagation()}>
                              <input
                                type='checkbox'
                                aria-label='Faturayı seç'
                                disabled={!isPayable}
                                checked={isSelected}
                                onChange={() => handleSelectOne(invoice.id)}
                                className='h-4 w-4 rounded border-gray-300 text-brand focus:ring-brand disabled:cursor-not-allowed disabled:opacity-30'
                              />
                            </td>
                          )}
                          <td className='px-6 py-4 text-sm font-medium text-gray-900'>
                            <div className='flex items-center gap-2'>
                              {hasDetail ? (
                                <button
                                  type='button'
                                  aria-expanded={isOpen}
                                  aria-label={isOpen ? 'Kalemleri gizle' : 'Kalemleri göster'}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleRow(invoice.id);
                                  }}
                                  className='-ml-1 rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700'
                                >
                                  <ChevronRight
                                    className={`h-4 w-4 transition-transform duration-200 ${isOpen ? 'rotate-90' : ''}`}
                                  />
                                </button>
                              ) : (
                                <span className='w-5' />
                              )}
                              <span className='max-w-xs truncate' title={invoiceName(invoice)}>
                                {invoiceName(invoice)}
                              </span>
                            </div>
                          </td>
                          <td className='whitespace-nowrap px-6 py-4 text-sm text-gray-500'>
                            {formatPeriod(invoice.donem)}
                          </td>
                          {hasTesisat && (
                            <td className='whitespace-nowrap px-6 py-4 text-sm text-gray-500'>
                              {invoice.tesisatNo || '—'}
                            </td>
                          )}
                          {hasDueDate && (
                            <td className='whitespace-nowrap px-6 py-4 text-sm text-gray-500'>
                              {formatDate(invoice.sonOdeme)}
                            </td>
                          )}
                          {hasStatus && (
                            <td className='whitespace-nowrap px-6 py-4'>
                              <StatusBadge status={invoice.durum} />
                            </td>
                          )}
                          <td className='whitespace-nowrap px-6 py-4 text-right text-sm font-semibold text-gray-900'>
                            {fromLogo ? logoAmount(invoice.tutar) : formatCurrency(invoice.tutar)}
                          </td>
                          <td
                            className='whitespace-nowrap px-6 py-4 text-right text-sm'
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className='inline-flex items-center gap-4'>
                              {invoice.belge && invoice.faturaNo && (
                                <button
                                  type='button'
                                  onClick={() => setDocumentInvoice(invoice)}
                                  title='Faturayı görüntüle'
                                  className='inline-flex items-center gap-1 text-xs font-medium tabular-nums text-brand transition-colors hover:text-brand-dark hover:underline'
                                >
                                  <FileText className='h-3.5 w-3.5 shrink-0' />
                                  {invoice.faturaNo}
                                </button>
                              )}
                              {invoice.pdf !== false && (
                                <FileLink
                                  url={fileUrls.invoicePdf(invoice.id)}
                                  label='EK'
                                  fileName={`${invoice.tip}_${invoice.donem}${invoice.tesisatNo ? `_${invoice.tesisatNo}` : ''}.pdf`}
                                />
                              )}
                            </div>
                          </td>
                        </tr>
                        {isOpen && (
                          <InvoiceItemRows
                            items={invoice.kalemler}
                            cols={{
                              payment: paymentEnabled,
                              tesisat: hasTesisat,
                              dueDate: hasDueDate,
                              status: hasStatus,
                            }}
                          />
                        )}
                      </Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
        <Pagination pagination={invoicePages} />
      </div>

      {documentInvoice && (
        <InvoiceDocumentModal invoice={documentInvoice} onClose={() => setDocumentInvoice(null)} />
      )}

      {/* Toplu ödeme çubuğu (yalnızca ödeme açıkken) */}
      {paymentEnabled && (
        <div
          className={`fixed bottom-0 left-0 right-0 z-30 transform transition-all duration-300 ease-out lg:left-64 ${
            selectedInvoices.length > 0
              ? 'translate-y-0 opacity-100'
              : 'pointer-events-none translate-y-full opacity-0'
          }`}
        >
          <div className='mx-auto max-w-7xl px-4 pb-6 md:px-8'>
            <div className='flex flex-col items-center justify-between gap-4 rounded-2xl bg-gray-900 px-6 py-4 shadow-2xl ring-1 ring-white/10 sm:flex-row'>
              <div className='flex items-center gap-4'>
                <div className='flex h-10 w-10 items-center justify-center rounded-full bg-white/10 font-semibold text-white'>
                  {selectedInvoices.length}
                </div>
                <div>
                  <p className='text-sm font-medium text-gray-400'>Seçili Fatura Toplamı</p>
                  <p className='text-xl font-bold text-white'>{formatCurrency(selectedTotal)}</p>
                </div>
              </div>

              {/* TODO: Sanal POS anlaşması sonrası ödeme akışı (POST /api/payments) bağlanacak */}
              <button className='flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-6 py-3 font-medium text-white shadow-lg shadow-brand/20 transition-all hover:bg-brand/90 active:scale-95 sm:w-auto'>
                <CreditCard className='h-5 w-5' />
                Seçilenleri Öde
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
