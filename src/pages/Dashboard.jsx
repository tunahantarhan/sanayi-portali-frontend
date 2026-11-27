import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Zap,
  Droplets,
  Flame,
  AlertCircle,
  Info,
  CalendarClock,
  ShieldAlert,
  ArrowRight,
  Megaphone,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { getDashboardData, getAlerts, getFirmProfile, getInvoices } from '../services/api';
import { isUnavailable } from '../services/http';
import { tenantConfig } from '../config';
import { recentInvoices, summarizeInvoices } from '../utils/invoices';
import useApi from '../hooks/useApi';
import AlertsPanel from '../components/AlertsPanel';
import Modal from '../components/ui/Modal';
import { LoadingState, ErrorState, EmptyState } from '../components/ui/PageState';
import { buildExpiryWarnings } from '../utils/warnings';
import {
  formatCurrency,
  formatDate,
  formatDaysLeft,
  formatMonthShort,
  formatNumber,
  formatPeriod,
  formatRelative,
} from '../utils/format';

// Duyuru servisi bağlanmadan gerçek veriyle çalışan sürümde duyuru paneli gösterilmez.
const SHOW_ANNOUNCEMENTS = !isUnavailable('dashboard');
const noDashboard = () => Promise.resolve({ duyurular: [] });

// Uyarı pop-up'ı oturum başına bir kez gösterilir ("Daha sonra hatırlat" ile kapatılınca tekrar açılmaz)
const WARNING_DISMISS_KEY = 'warning-modal-dismissed';
const isWarningDismissed = () => {
  try {
    return sessionStorage.getItem(WARNING_DISMISS_KEY) === '1';
  } catch {
    return false;
  }
};

const ANNOUNCEMENT_STYLES = {
  kritik: { icon: AlertCircle, color: 'text-red-500', bgColor: 'bg-red-50' },
  uyari: { icon: CalendarClock, color: 'text-amber-500', bgColor: 'bg-amber-50' },
  bilgi: { icon: Info, color: 'text-blue-500', bgColor: 'bg-blue-50' },
};
const announcementStyle = (tur) => ANNOUNCEMENT_STYLES[tur] || ANNOUNCEMENT_STYLES.bilgi;

// Son fatura kartları; seriler (hangi tipler hangi kartta) config.dashboardInvoiceSeries içinde.
const CARD_STYLES = {
  elektrik: {
    icon: Zap,
    iconClass: 'bg-amber-50 text-amber-500 ring-amber-500/20',
    fillClass: 'fill-amber-500/20',
    color: '#f59e0b',
  },
  su: {
    icon: Droplets,
    iconClass: 'bg-sky-50 text-sky-600 ring-sky-600/20',
    fillClass: 'fill-sky-600/20',
    color: '#0284c7',
  },
  dogalgaz: {
    icon: Flame,
    iconClass: 'bg-orange-50 text-orange-600 ring-orange-600/20',
    fillClass: 'fill-orange-600/20',
    color: '#ea580c',
  },
};
const cardStyle = (key) => CARD_STYLES[key] || CARD_STYLES.elektrik;

// Kartta tek ödeme durumu: biri gecikmişse gecikmiş, biri bekliyorsa bekliyor, hepsi ödendiyse ödendi.
const PAYMENT_BADGES = {
  gecikmis: { label: 'Gecikmiş', className: 'bg-red-50 text-red-700' },
  bekliyor: { label: 'Ödeme bekliyor', className: 'bg-amber-50 text-amber-700' },
  odendi: { label: 'Ödendi', className: 'bg-green-50 text-green-700' },
};
const paymentStatus = (durumlar = []) => {
  if (durumlar.includes('gecikmis')) return 'gecikmis';
  if (durumlar.includes('bekliyor')) return 'bekliyor';
  if (durumlar.length > 0 && durumlar.every((d) => d === 'odendi')) return 'odendi';
  return null;
};

function InvoiceCard({ series, last }) {
  const style = cardStyle(series.key);
  const Icon = style.icon;
  const badge = last && PAYMENT_BADGES[paymentStatus(last.durumlar)];
  return (
    <div className='flex items-center justify-between rounded-2xl border border-gray-100 bg-white p-6 shadow-sm transition-all hover:shadow-md'>
      <div className='min-w-0 flex-1 pr-3'>
        <h3 className='text-xs font-semibold uppercase tracking-wider text-gray-400'>
          Son {series.label} Faturası
        </h3>
        {last ? (
          <>
            <p className='mt-2 text-2xl font-extrabold tracking-tight text-gray-900'>
              {formatCurrency(last.tutar)}
            </p>
            <div className='mt-1 flex flex-wrap items-center gap-2 text-xs text-gray-500'>
              <span>{formatPeriod(last.donem)}</span>
              {badge && (
                <span className={`rounded-md px-1.5 py-0.5 font-semibold ${badge.className}`}>
                  {badge.label}
                </span>
              )}
            </div>
          </>
        ) : (
          <div className='mt-2'>
            <span className='text-2xl font-bold text-gray-400'>--</span>
            <p className='mt-1 text-xs font-medium text-gray-500'>
              Son {tenantConfig.invoiceMonths} ayda {series.label.toLocaleLowerCase('tr')} faturanız
              bulunmamaktadır
            </p>
          </div>
        )}
      </div>
      <div
        className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ring-1 ${style.iconClass}`}
      >
        <Icon className={`h-6 w-6 ${style.fillClass}`} />
      </div>
    </div>
  );
}

function AnnouncementIcon({ tur, size = 'h-9 w-9' }) {
  const style = announcementStyle(tur);
  const Icon = style.icon;
  return (
    <div
      className={`flex ${size} shrink-0 items-center justify-center rounded-xl ${style.bgColor}`}
    >
      <Icon className={`h-5 w-5 ${style.color}`} />
    </div>
  );
}

export default function Dashboard() {
  const dashboard = useApi(SHOW_ANNOUNCEMENTS ? getDashboardData : noDashboard);
  const invoices = useApi(getInvoices);
  const alerts = useApi(getAlerts);
  const profile = useApi(getFirmProfile);

  const [selectedAnnouncement, setSelectedAnnouncement] = useState(null);
  const [showAllAnnouncements, setShowAllAnnouncements] = useState(false);
  const [warningDismissed, setWarningDismissed] = useState(isWarningDismissed);

  const navigate = useNavigate();

  const expiryWarnings = useMemo(() => buildExpiryWarnings(profile.data), [profile.data]);
  const showWarningModal = !warningDismissed && expiryWarnings.length > 0;

  const dismissWarnings = () => {
    try {
      sessionStorage.setItem(WARNING_DISMISS_KEY, '1');
    } catch {
      // Depolama kapalıysa yalnızca bu sayfa için kapanır
    }
    setWarningDismissed(true);
  };

  if (dashboard.loading || invoices.loading)
    return <LoadingState text='Panel verileri yükleniyor...' />;
  if (dashboard.error) return <ErrorState error={dashboard.error} onRetry={dashboard.reload} />;
  if (invoices.error) return <ErrorState error={invoices.error} onRetry={invoices.reload} />;

  const { duyurular = [] } = dashboard.data;
  const summary = summarizeInvoices(recentInvoices(invoices.data?.data));
  const series = tenantConfig.dashboardInvoiceSeries;
  // Grafikte yalnızca faturası olan seriler; hiç faturası olmayan ay da boş sütun olarak kalır.
  const chartSeries = series.filter((s) => summary.son[s.key]);
  const chartData = summary.aylik.map((row) => ({ ...row, name: formatMonthShort(row.ay) }));

  return (
    <div className='mx-auto max-w-7xl'>
      <h1 className='mb-8 text-2xl font-bold text-gray-800'>Ana Sayfa</h1>

      <AlertsPanel alerts={alerts.data} className='mb-8' />

      <div className='mb-8 grid grid-cols-1 gap-6 md:grid-cols-3'>
        {series.map((item) => (
          <InvoiceCard key={item.key} series={item} last={summary.son[item.key]} />
        ))}
      </div>

      <div className='grid grid-cols-1 gap-6 lg:grid-cols-3'>
        {/* Aylık fatura tutarları (tüketim servisi gelene kadar faturalardan) */}
        <div
          className={`flex h-[420px] flex-col rounded-2xl border border-gray-100 bg-white p-6 shadow-sm ${
            SHOW_ANNOUNCEMENTS ? 'lg:col-span-2' : 'lg:col-span-3'
          }`}
        >
          <div className='mb-4 flex items-center justify-between gap-2'>
            <h3 className='font-bold text-gray-800'>Aylık Fatura Tutarları</h3>
            <span className='text-xs text-gray-400'>Son {tenantConfig.invoiceMonths} ay (₺)</span>
          </div>

          <div className='w-full flex-1'>
            {chartSeries.length === 0 ? (
              <EmptyState text='Fatura verisi bulunmamaktadır.' className='h-full' />
            ) : (
              <ResponsiveContainer width='100%' height='100%'>
                <BarChart data={chartData} margin={{ top: 10, right: 10, bottom: 5, left: 0 }}>
                  <CartesianGrid strokeDasharray='3 3' vertical={false} stroke='#f3f4f6' />
                  <XAxis
                    dataKey='name'
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: '#9ca3af', fontSize: 12 }}
                    dy={10}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: '#9ca3af', fontSize: 12 }}
                    tickFormatter={(v) => formatNumber(v)}
                    width={70}
                  />
                  <Tooltip
                    formatter={(v) => (v == null ? '—' : formatCurrency(v))}
                    cursor={{ fill: '#f9fafb' }}
                    contentStyle={{
                      borderRadius: '16px',
                      border: '1px solid #f3f4f6',
                      boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.08)',
                    }}
                  />
                  <Legend iconType='circle' wrapperStyle={{ paddingTop: '20px' }} />
                  {chartSeries.map((item) => (
                    <Bar
                      key={item.key}
                      dataKey={item.key}
                      name={item.label}
                      fill={cardStyle(item.key).color}
                      radius={[4, 4, 0, 0]}
                      maxBarSize={28}
                    />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Duyurular */}
        {SHOW_ANNOUNCEMENTS && (
          <div className='flex h-[420px] flex-col overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm'>
            <div className='flex items-center justify-between border-b border-gray-100 bg-gray-50/70 p-5'>
              <h3 className='font-bold text-gray-800'>Duyurular ve Uyarılar</h3>
              <span className='text-[11px] font-medium text-gray-400'>Detay için tıklayın</span>
            </div>

            <div className='flex-1 space-y-2.5 overflow-y-auto p-3'>
              {duyurular.length === 0 ? (
                <EmptyState text='Güncel duyuru bulunmamaktadır.' icon={Megaphone} />
              ) : (
                duyurular.map((item) => (
                  <button
                    type='button'
                    key={item.id}
                    onClick={() => setSelectedAnnouncement(item)}
                    className='group flex w-full gap-3.5 rounded-xl border border-transparent p-3 text-left transition-all hover:border-gray-200 hover:bg-gray-50/80 active:scale-[0.99]'
                  >
                    <AnnouncementIcon tur={item.tur} />
                    <div className='min-w-0 flex-1'>
                      <div className='flex items-center justify-between gap-2'>
                        <h4 className='truncate text-xs font-bold text-gray-900 transition-colors group-hover:text-brand'>
                          {item.baslik}
                        </h4>
                        <span className='shrink-0 text-[10px] font-medium text-gray-400'>
                          {formatRelative(item.tarih)}
                        </span>
                      </div>
                      <p className='mt-1 line-clamp-2 text-xs leading-relaxed text-gray-500'>
                        {item.ozet}
                      </p>
                    </div>
                  </button>
                ))
              )}
            </div>

            {duyurular.length > 0 && (
              <div className='border-t border-gray-100 bg-gray-50/50 p-3 text-center'>
                <button
                  onClick={() => setShowAllAnnouncements(true)}
                  className='text-xs font-semibold text-brand hover:underline'
                >
                  Tüm Duyuruları Listele ({duyurular.length})
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Tüm duyurular */}
      {showAllAnnouncements && (
        <Modal
          title='Tüm Duyurular'
          subtitle={`${duyurular.length} duyuru`}
          size='max-w-2xl'
          onClose={() => setShowAllAnnouncements(false)}
        >
          <div className='divide-y divide-gray-100'>
            {duyurular.map((item) => (
              <div key={item.id} className='flex gap-4 px-6 py-5'>
                <AnnouncementIcon tur={item.tur} size='h-10 w-10' />
                <div className='min-w-0 flex-1'>
                  <div className='flex flex-wrap items-baseline justify-between gap-2'>
                    <h4 className='text-sm font-bold text-gray-900'>{item.baslik}</h4>
                    <span className='text-xs text-gray-400'>{formatDate(item.tarih)}</span>
                  </div>
                  <p className='mt-1 text-sm text-gray-700'>{item.ozet}</p>
                  {item.icerik && (
                    <p className='mt-2 text-xs leading-relaxed text-gray-500'>{item.icerik}</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Modal>
      )}

      {/* Tek duyuru */}
      {selectedAnnouncement && (
        <Modal
          title={selectedAnnouncement.baslik}
          subtitle={formatDate(selectedAnnouncement.tarih)}
          icon={<AnnouncementIcon tur={selectedAnnouncement.tur} size='h-10 w-10' />}
          onClose={() => setSelectedAnnouncement(null)}
          footer={
            <button
              onClick={() => setSelectedAnnouncement(null)}
              className='rounded-xl bg-brand px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-brand-dark'
            >
              Kapat
            </button>
          }
        >
          <div className='space-y-3 p-6'>
            <p className='text-sm font-medium leading-relaxed text-gray-800'>
              {selectedAnnouncement.ozet}
            </p>
            {selectedAnnouncement.icerik && (
              <div className='rounded-xl border border-gray-100 bg-gray-50 p-4 text-xs leading-relaxed text-gray-600'>
                {selectedAnnouncement.icerik}
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* Süresi yaklaşan teminat ve izinler (veriden üretilir, yoksa açılmaz) */}
      {showWarningModal && (
        <Modal
          title='Süresi Yaklaşan İzin ve Teminatlar'
          subtitle='Lütfen işlemlerinizi tamamlayınız'
          headerClassName='bg-amber-500/10'
          icon={
            <div className='flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500 text-white'>
              <ShieldAlert className='h-6 w-6' />
            </div>
          }
          onClose={dismissWarnings}
          footer={
            <>
              <button
                onClick={dismissWarnings}
                className='rounded-xl px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100'
              >
                Daha Sonra Hatırlat
              </button>
              <button
                onClick={() => {
                  dismissWarnings();
                  navigate('/panel/firmam');
                }}
                className='flex items-center gap-2 rounded-xl bg-brand px-5 py-2 text-sm font-medium text-white shadow-sm hover:bg-brand-dark'
              >
                Detayları Gör <ArrowRight className='h-4 w-4' />
              </button>
            </>
          }
        >
          <div className='space-y-3 p-6'>
            {expiryWarnings.map((w) => {
              const urgent = w.days <= 7;
              const tone =
                w.kind === 'kanal' && !urgent
                  ? 'border-blue-200 bg-blue-50/60 text-blue-900'
                  : 'border-amber-200 bg-amber-50/60 text-amber-900';
              return (
                <div key={w.id} className={`rounded-xl border p-4 ${tone}`}>
                  <div className='flex items-start justify-between gap-3'>
                    <h4 className='text-sm font-bold'>{w.title}</h4>
                    <span
                      className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold ${
                        w.days < 0 ? 'bg-red-100 text-red-700' : 'bg-white/80'
                      }`}
                    >
                      {formatDaysLeft(w.days)}
                    </span>
                  </div>
                  <p className='mt-1 text-xs opacity-90'>
                    {w.text} <strong>{formatDate(w.date)}</strong> tarihinde{' '}
                    {w.days < 0 ? 'sona erdi' : 'sona erecektir'}.{' '}
                    {w.kind === 'kanal'
                      ? 'Başvuru & Evrak Takip ekranından yenileme başvurusu yapabilirsiniz.'
                      : 'Cezai duruma düşmemek için teminatınızı yenileyiniz.'}
                  </p>
                </div>
              );
            })}
          </div>
        </Modal>
      )}
    </div>
  );
}
