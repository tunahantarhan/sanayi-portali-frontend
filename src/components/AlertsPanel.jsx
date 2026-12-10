import { Link } from 'react-router-dom';
import { AlertOctagon, Banknote, ShieldAlert, ChevronRight, FileCheck } from 'lucide-react';
import FileLink from './ui/FileLink';
import { fileUrls } from '../services/api';
import { ALERT_TYPE_LABELS } from '../utils/warnings';
import { formatCurrency, formatDate, formatDaysLeft } from '../utils/format';

const ICONS = {
  vadesi_gecmis_borc: Banknote,
  eksik_teminat: ShieldAlert,
};

// Vadesi geçmiş borç ve teminat eksikliği (eksik teminat/DBS) uyarıları; her türde yalnızca en son kayıt.
// Uyarı yoksa hiçbir şey çizmez (Ahmet Bey'in isteği: yoksa hiç görünmesin).
// Ayrıntılar Firma Bilgilendirme sayfasında, uyarının türüne ait sekmede tablo olarak gösterilir.
// Ana sayfada süresi dolan/yaklaşan kanal izni ve teminat uyarıları (buildExpiryWarnings) da aynı
// panelde kart olarak durur; açılır pencere kapatılınca kaybolmasın diye (8 Aralık).
export default function AlertsPanel({ alerts, expiryWarnings = [], className = '' }) {
  const list = alerts || [];
  if (list.length === 0 && expiryWarnings.length === 0) return null;

  return (
    <div className={`rounded-2xl border border-red-200 bg-red-50/40 p-5 shadow-sm ${className}`}>
      <h3 className='mb-3 flex items-center gap-2 text-sm font-bold text-red-900'>
        <AlertOctagon className='h-5 w-5 text-red-600' />
        Dikkat Gerektiren Konular
      </h3>
      <div className='grid grid-cols-1 gap-3 md:grid-cols-2'>
        {expiryWarnings.map((w) => (
          <ExpiryCard key={w.id} warning={w} />
        ))}
        {list.map((alert) => {
          const Icon = ICONS[alert.tur] || AlertOctagon;
          return (
            <div key={alert.id} className='rounded-xl border border-red-100 bg-white p-4'>
              <div className='flex items-start justify-between gap-3'>
                <div className='flex min-w-0 items-start gap-3'>
                  <div className='flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-50'>
                    <Icon className='h-5 w-5 text-red-600' />
                  </div>
                  <div className='min-w-0'>
                    <p className='text-xs font-semibold uppercase tracking-wide text-red-600'>
                      {ALERT_TYPE_LABELS[alert.tur] || alert.baslik}
                    </p>
                    <p className='mt-0.5 text-sm text-gray-700'>{alert.aciklama}</p>
                    {alert.kayitParsel && (
                      <p className='mt-0.5 text-xs font-medium text-gray-500'>
                        Parsel {alert.kayitParsel}
                      </p>
                    )}
                  </div>
                </div>
                {alert.tutar != null && (
                  <p className='shrink-0 text-sm font-bold text-gray-900'>
                    {formatCurrency(alert.tutar)}
                  </p>
                )}
              </div>
              <div className='mt-3 flex flex-wrap items-center justify-between gap-2 pl-12 text-xs'>
                {alert.sonTarih && (
                  <span className='text-gray-500'>
                    Son tarih:{' '}
                    <strong className='text-gray-700'>{formatDate(alert.sonTarih)}</strong>
                  </span>
                )}
                <div className='flex flex-wrap items-center gap-3'>
                  <Link
                    to={`/panel/firma-bilgilendirme?sekme=${alert.tur}`}
                    className='inline-flex items-center font-semibold text-red-700 hover:underline'
                  >
                    Detaylar <ChevronRight className='h-3.5 w-3.5' />
                  </Link>
                  {(alert.dosyalar || []).map((f) => (
                    <FileLink
                      key={f.id}
                      url={fileUrls.alertFile(f.id)}
                      label={f.ad}
                      fileName={f.ad}
                      className='max-w-[180px] text-xs'
                    />
                  ))}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Kanal izni / teminat süresi kartı; görünüşü yukarıdaki uyarı kartlarıyla aynı.
function ExpiryCard({ warning: w }) {
  const kanal = w.kind === 'kanal';
  const Icon = kanal ? FileCheck : ShieldAlert;
  return (
    <div className='rounded-xl border border-red-100 bg-white p-4'>
      <div className='flex items-start justify-between gap-3'>
        <div className='flex min-w-0 items-start gap-3'>
          <div className='flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-50'>
            <Icon className='h-5 w-5 text-red-600' />
          </div>
          <div className='min-w-0'>
            <p className='text-xs font-semibold uppercase tracking-wide text-red-600'>{w.title}</p>
            <p className='mt-0.5 text-sm text-gray-700'>
              {w.text} <strong>{formatDate(w.date)}</strong> tarihinde{' '}
              {w.days < 0 ? 'sona erdi' : 'sona erecek'}.{' '}
              {kanal
                ? 'Başvuru & Evrak Takip ekranından yenileme başvurusu yapabilirsiniz.'
                : 'Cezai duruma düşmemek için teminatınızı yenileyiniz.'}
            </p>
            {w.parsel && (
              <p className='mt-0.5 text-xs font-medium text-gray-500'>Parsel {w.parsel}</p>
            )}
          </div>
        </div>
        <span className='shrink-0 rounded-md bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700'>
          {formatDaysLeft(w.days)}
        </span>
      </div>
      <div className='mt-3 pl-12 text-xs'>
        <Link
          to={kanal ? '/panel/kanal-baglanti' : '/panel/firma-bilgilendirme?sekme=eksik_teminat'}
          className='inline-flex items-center font-semibold text-red-700 hover:underline'
        >
          Detaylar <ChevronRight className='h-3.5 w-3.5' />
        </Link>
      </div>
    </div>
  );
}
