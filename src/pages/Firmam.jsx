import { useState } from 'react';
import { Building2, Phone, Mail, MapPin, MessageSquare, Landmark } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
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

const Adres = ({ children }) => (
  <p className='mt-1 flex items-start gap-1.5 text-xs text-gray-500'>
    <MapPin className='mt-0.5 h-3.5 w-3.5 shrink-0' />
    {children}
  </p>
);

// Parseller. ERP her parseli ayrı firma kaydı olarak tutar; vergi numarasına bağlı birden fazla kayıt
// varsa (giriş servisinin listesi, 9 Aralık) hepsi burada parsel olarak listelenir ve başka parsele
// buradan da geçilir (10 Aralık: "Firma Kayıtlarınız" kartı bununla birleşti). Adres yalnızca seçili
// kaydın bilgisinden gelir; diğer kayıtlar için ayrıca ERP'ye gidilmez.
function Parcels({ firm }) {
  const { firma, switchFirm } = useAuth();
  const [pendingId, setPendingId] = useState(null);
  const [error, setError] = useState('');
  const firmalar = firma?.firmalar || [];
  const parseller = firmParselleri(firm.yerler);

  const choose = async (id) => {
    setError('');
    setPendingId(id);
    try {
      await switchFirm(id);
    } catch (err) {
      setError(err.message || 'Parsele geçilemedi.');
      setPendingId(null);
    }
  };

  const multi = firmalar.length > 1;
  if (!multi && !parseller.length) return null;

  return (
    <div className='rounded-2xl border border-gray-200 bg-white p-6 shadow-sm'>
      <h3 className='flex items-center gap-2 text-lg font-bold text-gray-900'>
        <Landmark className='h-5 w-5 text-brand' /> Parseller
      </h3>
      {multi && (
        <p className='mt-1 text-sm text-gray-500'>
          Vergi numaranıza bağlı {firmalar.length} parsel var. Listeler bütün parsellerinizi
          birlikte gösterir; bu sayfadaki firma bilgileri ve ana sayfadaki tüketim grafikleri seçili
          parsele aittir. Diğer parsele buradan geçebilirsiniz.
        </p>
      )}
      <div className='mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3'>
        {multi
          ? firmalar.map((f) => {
              const active = String(f.id) === String(firma.firmaId);
              const adresler = active
                ? [...new Set(parseller.map((p) => p.adres).filter(Boolean))]
                : [];
              return (
                <div
                  key={f.id}
                  className={`flex flex-col rounded-xl border p-4 ${
                    active ? 'border-brand/40 bg-brand/5' : 'border-gray-100 bg-gray-50'
                  }`}
                >
                  <p className='text-sm font-semibold text-gray-800'>
                    {f.parseller?.length
                      ? `Parsel ${f.parseller.join(', ')}`
                      : 'Parsel bilgisi yok'}
                  </p>
                  <p className='mt-0.5 text-xs text-gray-500'>{f.isim}</p>
                  {adresler.map((a) => (
                    <Adres key={a}>{a}</Adres>
                  ))}
                  <div className='mt-3'>
                    {active ? (
                      <span className='rounded-full bg-brand/10 px-2.5 py-1 text-xs font-semibold text-brand'>
                        Görüntülenen parsel
                      </span>
                    ) : (
                      <button
                        type='button'
                        onClick={() => choose(f.id)}
                        disabled={pendingId != null}
                        className='rounded-lg border border-brand/30 px-3 py-1.5 text-xs font-semibold text-brand hover:bg-brand/5 disabled:cursor-wait disabled:opacity-60'
                      >
                        {String(pendingId) === String(f.id) ? 'Geçiliyor...' : 'Bu parsele geç'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          : parseller.map((p) => (
              <div key={p.ad} className='rounded-xl border border-gray-100 bg-gray-50 p-4'>
                <p className='text-sm font-semibold text-gray-800'>Parsel {p.ad}</p>
                {p.unvan && p.unvan !== firm.unvan && (
                  <p className='mt-0.5 text-xs text-gray-500'>{p.unvan}</p>
                )}
                {p.adres && <Adres>{p.adres}</Adres>}
              </div>
            ))}
      </div>
      {error && <p className='mt-3 text-xs text-red-600'>{error}</p>}
    </div>
  );
}

export default function Firmam() {
  const profile = useApi(getFirmProfile);
  const { contact } = tenantConfig;

  if (profile.loading) return <LoadingState text='Firma bilgileri yükleniyor...' />;
  if (profile.error) return <ErrorState error={profile.error} onRetry={profile.reload} />;

  const firm = profile.data;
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

      <Parcels firm={firm} />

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
