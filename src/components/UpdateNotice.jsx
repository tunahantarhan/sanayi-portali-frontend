import { RefreshCw } from 'lucide-react';
import useNewVersion from '../hooks/useNewVersion';

// Yeni sürüm yayınlandığında açık sekmede alttan çıkan bildirim. Sayfayı kendiliğinden yenilemez,
// kullanıcı form doldururken veri kaybetmesin.
export default function UpdateNotice() {
  const available = useNewVersion();
  if (!available) return null;

  return (
    <div
      role='status'
      className='fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-lg items-center gap-3 rounded-xl bg-gray-900 p-4 text-sm text-white shadow-xl'
    >
      <RefreshCw className='h-5 w-5 shrink-0 text-white/70' />
      <p className='flex-1'>Portalın yeni sürümü yayınlandı. Güncel hali için sayfayı yenileyiniz.</p>
      <button
        type='button'
        onClick={() => window.location.reload()}
        className='shrink-0 rounded-lg bg-brand px-4 py-2 font-semibold text-white hover:bg-brand-dark'
      >
        Yenile
      </button>
    </div>
  );
}
