import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { parselAdi } from '../utils/format';

// Aynı vergi numarasına bağlı birden fazla firma kaydı (parsel) varsa seçili kaydı değiştirir.
// Listeler bütün parsellerden birlikte gelir (10 Aralık); seçim yalnızca tüketim grafiklerini ve
// Firmam'daki firma bilgilerini belirler. Seçim değişince panel yeniden yüklenir (App.jsx'te
// Layout firma id'sine göre yeniden kurulur). Tek kayıt varsa hiçbir şey göstermez.

// Ana sayfada tüketim grafiklerinin, Hesap Hareketleri ve Yıllık Tüketim Raporu'nda tablonun
// üstünde parsel seçimi.
export default function ParcelSelect({ label = 'Tüketim grafikleri:', className = '' }) {
  const { firma, switchFirm } = useAuth();
  const [pendingId, setPendingId] = useState(null);
  const [error, setError] = useState('');
  const firmalar = firma?.firmalar || [];
  if (firmalar.length < 2) return null;

  const choose = async (id) => {
    if (String(id) === String(firma.firmaId)) return;
    setError('');
    setPendingId(id);
    try {
      await switchFirm(id);
    } catch (err) {
      setError(err.message || 'Parsele geçilemedi.');
      setPendingId(null);
    }
  };

  return (
    <div className={`flex flex-wrap items-center gap-2 text-sm ${className}`}>
      <label htmlFor='parsel-secimi' className='font-medium text-gray-600'>
        {label}
      </label>
      <select
        id='parsel-secimi'
        value={String(pendingId ?? firma.firmaId)}
        disabled={pendingId != null}
        onChange={(e) => choose(e.target.value)}
        className='rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-800 shadow-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15 disabled:cursor-wait'
      >
        {firmalar.map((f) => (
          <option key={f.id} value={String(f.id)}>
            {parselAdi(f)}
          </option>
        ))}
      </select>
      {pendingId != null && <Loader2 className='h-4 w-4 animate-spin text-brand' />}
      {error && <span className='text-xs text-red-600'>{error}</span>}
    </div>
  );
}
