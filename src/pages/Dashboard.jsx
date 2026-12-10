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
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import {
  getDashboardData,
  getAlerts,
  getFirmProfile,
  getKanalIzinUyarilari,
  getConsumption,
  getRecentNotices,
  fileUrls,
} from '../services/api';
import { isUnavailable } from '../services/http';
import useApi from '../hooks/useApi';
import AlertsPanel from '../components/AlertsPanel';
import ParcelSelect from '../components/FirmSwitcher';
import Modal from '../components/ui/Modal';
import FileLink from '../components/ui/FileLink';
import { LoadingState, ErrorState, EmptyState } from '../components/ui/PageState';
import { buildExpiryWarnings } from '../utils/warnings';
import {
  formatDate,
  formatDaysLeft,
  formatMonthShort,
  formatNumber,
  formatPeriod,
  formatRelative,
} from '../utils/format';

// Servisi bağlanmadan gerçek veriyle çalışan sürümde ilgili bölüm gösterilmez (canlıda örnek veri yok).
// Duyurular /dashboard, tüketim /consumption ucundan gelir (tüketim: Logo fatura servisi, 27 Kasım).
// Duyuru servisi yokken panel, firmaya gönderilen son KEP/SMS/e-postaları gösterir.
const ANNOUNCEMENTS = !isUnavailable('dashboard')
  ? { load: getDashboardData, title: 'Duyurular ve Uyarılar', notices: false }
  : !isUnavailable('messages')
    ? { load: getRecentNotices, title: 'Son Bilgilendirmeler', notices: true }
    : null;
const SHOW_ANNOUNCEMENTS = Boolean(ANNOUNCEMENTS);
const SHOW_CONSUMPTION = !isUnavailable('consumption');
const SHOW_KANAL = !isUnavailable('kanalIzinleri');
const noData = (value) => () => Promise.resolve(value);
const noDashboard = noData({ duyurular: [] });
const noConsumption = noData(null);
const noKanal = noData([]);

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

// Tüketim grafikleri: her tür ayrı grafik, firmanın her tesisatı (suda kalite) ayrı çizgi.
// Verisi gelmeyen türün grafiği gösterilmez (Ahmet Bey, 2 Aralık).
const CONSUMPTION_TYPES = [
  {
    key: 'elektrik',
    label: 'Elektrik',
    icon: Zap,
    iconClass: 'bg-amber-50 text-amber-500 ring-amber-500/20',
    fillClass: 'fill-amber-500/20',
  },
  {
    key: 'su',
    label: 'Su',
    icon: Droplets,
    iconClass: 'bg-sky-50 text-sky-600 ring-sky-600/20',
    fillClass: 'fill-sky-600/20',
  },
  {
    key: 'dogalgaz',
    label: 'Doğalgaz',
    icon: Flame,
    iconClass: 'bg-orange-50 text-orange-600 ring-orange-600/20',
    fillClass: 'fill-orange-600/20',
  },
];

// Çizgi renkleri sabit sırayla (renk körlüğüne göre denetlenmiş kategorik palet); renk, serinin
// listedeki sırasına göre değil kimliğine göre verilir (seriler id'ye göre sıralanır).
const SERIES_COLORS = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#6250d6'];

const CONSUMPTION_GRID = {
  1: 'grid-cols-1',
  2: 'grid-cols-1 md:grid-cols-2',
  3: 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3',
};

// { birim, seriler: [{ id, ad, aylar: [{ ay, miktar }] }] } -> grafik satırları (ay başına bir satır)
const toChartRows = (seriler) => {
  const months = [...new Set(seriler.flatMap((s) => s.aylar.map((a) => a.ay)))].sort();
  return months.map((ay) => {
    const row = { ay, name: formatMonthShort(ay) };
    seriler.forEach((s) => {
      row[s.id] = s.aylar.find((a) => a.ay === ay)?.miktar ?? null;
    });
    return row;
  });
};

// Eksende büyük sayılar kısaltılır (1.800.000 -> "1,8 Mn"); tam değer ipucunda görünür.
// Uzun etiketler eksen genişliğine sığmayıp baştan kesiliyordu (7 Aralık).
const compactNumber = new Intl.NumberFormat('tr-TR', {
  notation: 'compact',
  maximumFractionDigits: 1,
});
const axisNumber = (v) => (Math.abs(v) >= 10000 ? compactNumber.format(v) : formatNumber(v));

function ConsumptionChart({ type, data }) {
  const Icon = type.icon;
  const seriler = [...data.seriler].sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const rows = toChartRows(seriler);
  const last = rows[rows.length - 1];
  // Atık su gibi toplamaGirmez serileri grafikte görünür, üstteki toplama girmez
  const lastTotal = last
    ? seriler.filter((s) => !s.toplamaGirmez).reduce((sum, s) => sum + (last[s.id] ?? 0), 0)
    : null;
  const unit = (v) => (v === null || v === undefined ? '—' : `${formatNumber(v)} ${data.birim}`);

  return (
    <div className='flex h-[380px] flex-col rounded-2xl border border-gray-100 bg-white p-6 shadow-sm'>
      <div className='mb-4 flex items-start justify-between gap-3'>
        <div>
          <h3 className='text-xs font-semibold tracking-wider text-gray-400'>
            {type.label.toLocaleUpperCase('tr')} TÜKETİMİ
          </h3>
          {last && (
            <p className='mt-1 text-2xl font-extrabold tracking-tight text-gray-900'>
              {formatNumber(lastTotal)}{' '}
              <span className='text-sm font-semibold text-gray-400'>{data.birim}</span>
            </p>
          )}
          {last && <p className='text-xs text-gray-400'>{formatPeriod(last.ay)}</p>}
        </div>
        <div
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ring-1 ${type.iconClass}`}
        >
          <Icon className={`h-5 w-5 ${type.fillClass}`} />
        </div>
      </div>

      <div className='min-h-0 w-full flex-1'>
        <ResponsiveContainer width='100%' height='100%'>
          <LineChart data={rows} margin={{ top: 5, right: 10, bottom: 0, left: 0 }}>
            <CartesianGrid strokeDasharray='3 3' vertical={false} stroke='#f3f4f6' />
            <XAxis
              dataKey='name'
              axisLine={false}
              tickLine={false}
              tick={{ fill: '#9ca3af', fontSize: 11 }}
              interval='preserveStartEnd'
              minTickGap={16}
            />
            <YAxis
              width={56}
              axisLine={false}
              tickLine={false}
              tick={{ fill: '#9ca3af', fontSize: 11 }}
              tickFormatter={axisNumber}
            />
            <Tooltip
              formatter={(v, name) => [unit(v), name]}
              labelFormatter={(_, payload) => formatPeriod(payload?.[0]?.payload?.ay)}
              itemStyle={{ color: '#374151' }}
              contentStyle={{
                borderRadius: '12px',
                border: '1px solid #f3f4f6',
                boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.08)',
                fontSize: 12,
              }}
            />
            {seriler.length > 1 && (
              <Legend
                iconType='circle'
                wrapperStyle={{ fontSize: 12, paddingTop: 8 }}
                formatter={(value) => <span className='text-gray-600'>{value}</span>}
              />
            )}
            {seriler.map((s, i) => (
              <Line
                key={s.id}
                type='monotone'
                dataKey={s.id}
                name={s.ad}
                stroke={SERIES_COLORS[i % SERIES_COLORS.length]}
                strokeWidth={2}
                dot={{
                  r: 4,
                  fill: SERIES_COLORS[i % SERIES_COLORS.length],
                  strokeWidth: 2,
                  stroke: '#fff',
                }}
                activeDot={{ r: 6 }}
                connectNulls={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

// Duyurunun eki (ERP'de dosyası varsa)
function AnnouncementFile({ item }) {
  if (!item.dosya) return null;
  return (
    <FileLink
      url={fileUrls.announcementFile(item.id)}
      label='EK'
      fileName={`duyuru-${item.id}.pdf`}
      className='mt-2 text-xs'
    />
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
  const dashboard = useApi(ANNOUNCEMENTS?.load || noDashboard);
  const consumption = useApi(SHOW_CONSUMPTION ? getConsumption : noConsumption);
  const alerts = useApi(getAlerts);
  const profile = useApi(getFirmProfile);
  const kanal = useApi(SHOW_KANAL ? getKanalIzinUyarilari : noKanal);

  const [selectedAnnouncement, setSelectedAnnouncement] = useState(null);
  const [showAllAnnouncements, setShowAllAnnouncements] = useState(false);
  const [warningDismissed, setWarningDismissed] = useState(isWarningDismissed);

  const navigate = useNavigate();

  const expiryWarnings = useMemo(
    () => buildExpiryWarnings(profile.data, kanal.data),
    [profile.data, kanal.data]
  );
  const showWarningModal = !warningDismissed && expiryWarnings.length > 0;

  const dismissWarnings = () => {
    try {
      sessionStorage.setItem(WARNING_DISMISS_KEY, '1');
    } catch {
      // Depolama kapalıysa yalnızca bu sayfa için kapanır
    }
    setWarningDismissed(true);
  };

  if (dashboard.loading || consumption.loading)
    return <LoadingState text='Panel verileri yükleniyor...' />;
  if (dashboard.error) return <ErrorState error={dashboard.error} onRetry={dashboard.reload} />;

  const { duyurular = [] } = dashboard.data;
  // Verisi olan tüketim türleri (aboneliği olmayan türün grafiği çıkmaz)
  const consumptionTypes = CONSUMPTION_TYPES.filter(
    (t) => consumption.data?.turler?.[t.key]?.seriler?.length
  );

  return (
    <div className='mx-auto max-w-7xl'>
      <h1 className='mb-8 text-2xl font-bold text-gray-800'>Ana Sayfa</h1>

      <AlertsPanel alerts={alerts.data} expiryWarnings={expiryWarnings} className='mb-8' />

      {/* Tüketim alınamazsa ana sayfanın geri kalanı yine açılır */}
      {consumption.error && (
        <div className='mb-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white px-5 py-4 text-sm text-gray-600 shadow-sm'>
          <span>Tüketim grafikleri şu an yüklenemedi.</span>
          <button
            type='button'
            onClick={consumption.reload}
            className='rounded-lg px-3 py-1.5 font-semibold text-brand hover:bg-brand/10'
          >
            Tekrar dene
          </button>
        </div>
      )}

      {/* Birden fazla parselde grafikler seçili parsele aittir; listeler bütün parselleri gösterir */}
      <ParcelSelect className='mb-3' />

      {consumptionTypes.length > 0 && (
        <div className={`mb-8 grid gap-6 ${CONSUMPTION_GRID[consumptionTypes.length]}`}>
          {consumptionTypes.map((type) => (
            <ConsumptionChart key={type.key} type={type} data={consumption.data.turler[type.key]} />
          ))}
        </div>
      )}

      <div className='grid grid-cols-1 gap-6'>
        {/* Duyurular içeriği kadar uzar (az duyuruda altta boşluk kalmaz, çok duyuruda 420px'ten
            sonra liste kayar). Tüketim grafikleri üstte ayrı satırdadır. */}
        {SHOW_ANNOUNCEMENTS && (
          <div className='flex max-h-[420px] flex-col overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm'>
            <div className='flex items-center justify-between border-b border-gray-100 bg-gray-50/70 p-5'>
              <h3 className='font-bold text-gray-800'>{ANNOUNCEMENTS.title}</h3>
              <span className='text-[11px] font-medium text-gray-400'>Detay için tıklayın</span>
            </div>

            <div className='flex-1 space-y-2.5 overflow-y-auto p-3'>
              {duyurular.length === 0 ? (
                <EmptyState
                  text={
                    ANNOUNCEMENTS.notices
                      ? 'Size gönderilmiş bilgilendirme bulunmamaktadır.'
                      : 'Güncel duyuru bulunmamaktadır.'
                  }
                  icon={Megaphone}
                />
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
                {ANNOUNCEMENTS.notices ? (
                  <button
                    onClick={() => navigate('/panel/bilgilendirmeler')}
                    className='text-xs font-semibold text-brand hover:underline'
                  >
                    Tüm Bilgilendirmeler
                  </button>
                ) : (
                  <button
                    onClick={() => setShowAllAnnouncements(true)}
                    className='text-xs font-semibold text-brand hover:underline'
                  >
                    Tüm Duyuruları Listele ({duyurular.length})
                  </button>
                )}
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
                  <p className='mt-1 whitespace-pre-line text-sm text-gray-700'>{item.ozet}</p>
                  {item.icerik && (
                    <p className='mt-2 text-xs leading-relaxed text-gray-500'>{item.icerik}</p>
                  )}
                  <AnnouncementFile item={item} />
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
            <p className='whitespace-pre-line text-sm font-medium leading-relaxed text-gray-800'>
              {selectedAnnouncement.ozet}
            </p>
            {selectedAnnouncement.icerik && (
              <div className='rounded-xl border border-gray-100 bg-gray-50 p-4 text-xs leading-relaxed text-gray-600'>
                {selectedAnnouncement.icerik}
              </div>
            )}
            <AnnouncementFile item={selectedAnnouncement} />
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
                  // Kanal izni uyarısı varsa izin sayfasına, yoksa Firma Bilgilendirme'ye gidilir
                  // (Firmam artık uyarı göstermiyor, 8 Aralık)
                  navigate(
                    expiryWarnings.some((w) => w.kind === 'kanal')
                      ? '/panel/kanal-baglanti'
                      : '/panel/firma-bilgilendirme'
                  );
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
                  {w.parsel && (
                    <p className='mt-1 text-xs font-medium opacity-80'>Parsel {w.parsel}</p>
                  )}
                </div>
              );
            })}
          </div>
        </Modal>
      )}
    </div>
  );
}
