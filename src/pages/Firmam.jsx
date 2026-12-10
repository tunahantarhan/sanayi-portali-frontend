import { Building2, Phone, Mail, MapPin, MessageSquare, Landmark } from 'lucide-react';
import { tenantConfig } from '../config';
import { getFirmProfile } from '../services/api';
import useApi from '../hooks/useApi';
import { LoadingState, ErrorState } from '../components/ui/PageState';

// Firmam yalnızca firma bilgilerini gösterir; uyarı kartları (Firma Bilgilendirme kayıtları, teminat,
// kanal bağlantı izni) kendi sayfalarında ve ana sayfadadır (8 Aralık).

// Firmanın parselleri: aynı vergi no altında birden fazla parsel olabilir. Tesisatlar gösterilmez
// (Ahmet Bey, 8 Aralık). Aynı parsel birden fazla kayıtta geçerse bir kez yazılır.
const firmParselleri = (yerler) => {
  const seen = new Map();
  (yerler || []).forEach((yer) =>
    (yer.parseller || []).forEach((ad) => {
      if (!seen.has(ad)) seen.set(ad, { ad, adres: yer.adres, unvan: yer.unvan });
    })
  );
  return [...seen.values()];
};

export default function Firmam() {
  const profile = useApi(getFirmProfile);
  const { contact } = tenantConfig;

  if (profile.loading) return <LoadingState text='Firma bilgileri yükleniyor...' />;
  if (profile.error) return <ErrorState error={profile.error} onRetry={profile.reload} />;

  const firm = profile.data;
  const parseller = firmParselleri(firm.yerler);

  return (
    <div className='mx-auto max-w-7xl space-y-8'>
      <div>
        <h1 className='text-2xl font-bold text-gray-800'>Firma Profili ve Bilgileri</h1>
        <p className='mt-1 text-sm text-gray-500'>Firmanızın sicil ve parsel bilgileri.</p>
      </div>

      {/* Firma genel bilgileri */}
      <div className='rounded-2xl border border-gray-200 bg-white p-6 shadow-sm'>
        <h3 className='mb-4 flex items-center gap-2 text-lg font-bold text-gray-900'>
          <Building2 className='h-5 w-5 text-brand' /> Firma Genel Bilgileri
        </h3>
        <div className='grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-4'>
          <InfoItem label='Firma Unvanı'>{firm.unvan}</InfoItem>
          <InfoItem label={firm.vergiDairesi ? 'Vergi No / Dairesi' : 'Vergi No'}>
            {firm.vergiNo}
            {firm.vergiDairesi && ` (${firm.vergiDairesi})`}
          </InfoItem>
          {firm.nace && (
            <InfoItem label='NACE Kodu'>
              {firm.nace.kod}
              {firm.nace.aciklama && (
                <span className='mt-0.5 block text-xs font-normal text-gray-500'>
                  {firm.nace.aciklama}
                </span>
              )}
            </InfoItem>
          )}
          {firm.yetkili && (
            <InfoItem label='Yetkili Kişi'>
              {firm.yetkili.adSoyad || '—'}
              {[firm.yetkili.telefon, firm.yetkili.eposta].filter(Boolean).map((v) => (
                <span key={v} className='mt-0.5 block break-all text-xs font-normal text-gray-500'>
                  {v}
                </span>
              ))}
            </InfoItem>
          )}
          {firm.aboneNo && <InfoItem label='Abone No'>{firm.aboneNo}</InfoItem>}
          {firm.smsTebligat && (
            <InfoItem label='SMS Bilgilendirme'>
              <span
                className={`flex items-center gap-1 ${
                  firm.smsTebligat.aktif ? 'text-emerald-600' : 'text-gray-500'
                }`}
              >
                <MessageSquare className='h-3.5 w-3.5' />
                {firm.smsTebligat.aktif ? 'Aktif' : 'Pasif'}
                {firm.smsTebligat.telefon && ` (${firm.smsTebligat.telefon})`}
              </span>
            </InfoItem>
          )}
        </div>
      </div>

      {parseller.length > 0 && (
        <div className='rounded-2xl border border-gray-200 bg-white p-6 shadow-sm'>
          <h3 className='mb-4 flex items-center gap-2 text-lg font-bold text-gray-900'>
            <Landmark className='h-5 w-5 text-brand' /> Parseller
          </h3>
          <div className='grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3'>
            {parseller.map((p) => (
              <div key={p.ad} className='rounded-xl border border-gray-100 bg-gray-50 p-4'>
                <p className='text-sm font-semibold text-gray-800'>Parsel {p.ad}</p>
                {p.unvan && p.unvan !== firm.unvan && (
                  <p className='mt-0.5 text-xs text-gray-500'>{p.unvan}</p>
                )}
                {p.adres && (
                  <p className='mt-1 flex items-start gap-1.5 text-xs text-gray-500'>
                    <MapPin className='mt-0.5 h-3.5 w-3.5 shrink-0' />
                    {p.adres}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* OSB iletişim (config'ten) */}
      <div className='rounded-2xl border border-gray-200 bg-white p-6 shadow-sm'>
        <h3 className='mb-4 text-lg font-bold text-gray-900'>
          {tenantConfig.fullName} Bölge Müdürlüğü
        </h3>
        <div className='grid grid-cols-1 gap-6 text-sm md:grid-cols-3'>
          <div className='flex items-start gap-3'>
            <MapPin className='mt-0.5 h-5 w-5 shrink-0 text-brand' />
            <div>
              <p className='font-semibold text-gray-800'>Adres</p>
              <p className='mt-1 text-xs text-gray-500'>{contact.adres}</p>
            </div>
          </div>
          <div className='flex items-start gap-3'>
            <Phone className='mt-0.5 h-5 w-5 shrink-0 text-brand' />
            <div>
              <p className='font-semibold text-gray-800'>Santral / Telefon</p>
              <a
                href={`tel:${contact.telefon.replace(/[^\d+]/g, '')}`}
                className='mt-1 block text-xs text-gray-500 hover:text-brand'
              >
                {contact.telefon}
              </a>
            </div>
          </div>
          <div className='flex items-start gap-3'>
            <Mail className='mt-0.5 h-5 w-5 shrink-0 text-brand' />
            <div>
              <p className='font-semibold text-gray-800'>
                {contact.kep ? 'E-Posta & KEP' : 'E-Posta'}
              </p>
              <p className='mt-1 text-xs text-gray-500'>
                <a href={`mailto:${contact.eposta}`} className='hover:text-brand'>
                  {contact.eposta}
                </a>
                {contact.kep && (
                  <>
                    <br />
                    {contact.kep}
                  </>
                )}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function InfoItem({ label, children }) {
  return (
    <div className='min-w-0'>
      <span className='text-xs font-medium text-gray-400'>{label}</span>
      <div className='mt-1 text-sm font-semibold text-gray-800'>{children}</div>
    </div>
  );
}
