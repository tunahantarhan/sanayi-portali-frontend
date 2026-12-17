import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { getHesapHareketleri } from '../services/api';
import { tenantConfig } from '../config';
import useApi from '../hooks/useApi';
import usePagination from '../hooks/usePagination';
import Pagination from '../components/ui/Pagination';
import { ErrorState } from '../components/ui/PageState';
import ParcelSelect from '../components/FirmSwitcher';
import { formatCurrency, formatDate } from '../utils/format';
import { addMonths, lastMonths, rangeError, todayIso } from '../utils/dateRange';

// Cari ekstre: seçili parselin borç, alacak ve bakiye hareketleri (Ahmet Bey, 15 Aralık).
// Açılışta son 1 ay; kullanıcı hazır aralıklardan birini ya da en çok 12 aylık tarih aralığı seçer.
// Üstteki Güncel Bakiye seçilen aralıktan bağımsızdır: bugüne kadarki son bakiye (16 Aralık: aralığa
// göre değişen özet kartları, ör. dönem başında borç görünürken bugün borç olmaması, karışıyordu).
// Dönem toplamları tablonun altındadır.

const { defaultMonths, maxMonths, presets } = tenantConfig.accountStatement;

const sameRange = (a, b) => a.baslangic === b.baslangic && a.bitis === b.bitis;

// Servisin eklediği özet satırı ("CARİ HESAP ÖZETİ") hareket değildir, tabloda gösterilmez.
const movementsOf = (data) => (data?.satirlar || []).filter((s) => !s.ozet);
const lastBalance = (data) => movementsOf(data).at(-1)?.bakiye ?? null;

// Bakiye pozitifse firmanın borcu, negatifse alacağı (borç - alacak).
function Bakiye({ value, className = '' }) {
  if (value == null) return <span className={className}>—</span>;
  const yon = value > 0 ? 'Borç' : value < 0 ? 'Alacak' : null;
  return (
    <span className={`whitespace-nowrap ${className}`}>
      {formatCurrency(Math.abs(value))}
      {yon && (
        <span
          className={`ml-1.5 text-[11px] font-semibold ${value > 0 ? 'text-red-600' : 'text-green-700'}`}
        >
          {yon}
        </span>
      )}
    </span>
  );
}

const amount = (v) => (v ? formatCurrency(v) : '—');

const balanceText = (v) =>
  v > 0
    ? 'Ödenecek borç bakiyeniz bulunmaktadır.'
    : v < 0
      ? 'Alacaklı durumdasınız.'
      : 'Borcunuz bulunmamaktadır.';

function CurrentBalance({ state, tarih }) {
  const value = lastBalance(state.data);
  return (
    <div className='mb-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-2xl border border-gray-200 bg-white px-5 py-4 shadow-sm'>
      <div>
        <p className='text-xs font-medium text-gray-500'>Güncel Bakiye</p>
        <p className='text-[11px] text-gray-400'>{formatDate(tarih)} itibarıyla</p>
      </div>
      {state.loading ? (
        <Loader2 className='h-5 w-5 animate-spin text-brand' />
      ) : state.error || value == null ? (
        <p className='text-sm text-gray-500'>Güncel bakiye şu an alınamadı.</p>
      ) : (
        <div className='sm:text-right'>
          <Bakiye value={value} className='text-xl font-bold text-gray-900' />
          <p className={`text-xs ${value > 0 ? 'text-gray-500' : 'text-green-700'}`}>
            {balanceText(value)}
          </p>
        </div>
      )}
    </div>
  );
}

// Seçilen aralığın ekstresi. state: useApi sonucu ({ data, loading, error, reload }).
function StatementView({ range, state }) {
  const { data, loading, error, reload } = state;
  const satirlar = movementsOf(data);
  const pages = usePagination(satirlar);

  const hareketler = satirlar.filter((s) => !s.devir);
  const toplamBorc = hareketler.reduce((t, s) => t + (s.borc || 0), 0);
  const toplamAlacak = hareketler.reduce((t, s) => t + (s.alacak || 0), 0);

  return (
    <div className='overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm'>
      <div className='flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 bg-gray-50/70 px-6 py-4'>
        <h3 className='font-bold text-gray-800'>
          {formatDate(range.baslangic)} – {formatDate(range.bitis)}
        </h3>
        {data?.cariKod && (
          <span className='text-xs font-medium text-gray-500'>Cari No: {data.cariKod}</span>
        )}
      </div>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : (
        <div className='overflow-x-auto'>
          <table className='min-w-full divide-y divide-gray-200'>
            <thead className='bg-gray-50/50'>
              <tr className='text-sm font-semibold text-gray-900'>
                <th scope='col' className='px-6 py-4 text-left'>
                  Tarih
                </th>
                <th scope='col' className='px-6 py-4 text-left'>
                  Fiş No
                </th>
                <th scope='col' className='px-6 py-4 text-left'>
                  Fiş Türü
                </th>
                <th scope='col' className='px-6 py-4 text-left'>
                  Açıklama
                </th>
                <th scope='col' className='px-6 py-4 text-right'>
                  Borç
                </th>
                <th scope='col' className='px-6 py-4 text-right'>
                  Alacak
                </th>
                <th scope='col' className='px-6 py-4 text-right'>
                  Bakiye
                </th>
              </tr>
            </thead>
            <tbody className='divide-y divide-gray-100 bg-white'>
              {loading ? (
                <tr>
                  <td colSpan={7} className='py-12 text-center text-sm text-gray-500'>
                    <div className='flex items-center justify-center gap-2'>
                      <Loader2 className='h-5 w-5 animate-spin text-brand' />
                      <span>Hesap hareketleri yükleniyor...</span>
                    </div>
                  </td>
                </tr>
              ) : (
                <>
                  {pages.pageItems.map((s, i) => (
                    <tr
                      key={`${pages.start + i}-${s.fisNo || ''}`}
                      className={
                        s.devir ? 'bg-gray-50/70' : 'transition-colors hover:bg-gray-50/50'
                      }
                    >
                      <td className='whitespace-nowrap px-6 py-4 text-sm font-semibold text-gray-900'>
                        {formatDate(s.tarih)}
                      </td>
                      <td className='whitespace-nowrap px-6 py-4 text-sm text-gray-700'>
                        {s.fisNo || '—'}
                      </td>
                      <td
                        className={`whitespace-nowrap px-6 py-4 text-sm ${
                          s.devir ? 'font-semibold text-gray-800' : 'text-gray-700'
                        }`}
                      >
                        {s.fisTuru || '—'}
                      </td>
                      <td className='min-w-[12rem] max-w-xs px-6 py-4 text-sm text-gray-500'>
                        {s.aciklama || '—'}
                      </td>
                      <td className='whitespace-nowrap px-6 py-4 text-right text-sm text-gray-900'>
                        {amount(s.borc)}
                      </td>
                      <td className='whitespace-nowrap px-6 py-4 text-right text-sm text-gray-900'>
                        {amount(s.alacak)}
                      </td>
                      <td className='px-6 py-4 text-right text-sm font-bold text-gray-900'>
                        <Bakiye value={s.bakiye} />
                      </td>
                    </tr>
                  ))}
                  {hareketler.length === 0 && (
                    <tr>
                      <td colSpan={7} className='py-12 text-center text-sm text-gray-500'>
                        Seçilen tarih aralığında hesap hareketi bulunmamaktadır.
                      </td>
                    </tr>
                  )}
                </>
              )}
            </tbody>
            {!loading && hareketler.length > 0 && (
              <tfoot className='border-t-2 border-gray-200 bg-gray-50/70'>
                <tr className='text-sm font-bold text-gray-900'>
                  <th scope='row' colSpan={4} className='px-6 py-4 text-left'>
                    Dönem Toplamı
                    <span className='ml-2 text-xs font-medium text-gray-500'>(devreden hariç)</span>
                  </th>
                  <td className='whitespace-nowrap px-6 py-4 text-right'>
                    {formatCurrency(toplamBorc)}
                  </td>
                  <td className='whitespace-nowrap px-6 py-4 text-right'>
                    {formatCurrency(toplamAlacak)}
                  </td>
                  <td className='px-6 py-4 text-right'>
                    <Bakiye value={lastBalance(data)} />
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      <Pagination pagination={pages} />
    </div>
  );
}

// Varsayılan aralık dışındaki aralıklar kendi isteğini yapar; aralık değişince yeniden kurulur (key).
function StatementLoader({ range }) {
  const state = useApi(() => getHesapHareketleri(range));
  return <StatementView range={range} state={state} />;
}

const inputClass =
  'rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-800 shadow-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15';

export default function HesapHareketleri() {
  // Varsayılan aralık bugünde biter; güncel bakiye ondan alınır ve aynı aralık seçiliyken tablo da
  // aynı yanıtı kullanır (servise ikinci istek gitmez).
  const [defaultRange] = useState(() => lastMonths(defaultMonths));
  const current = useApi(() => getHesapHareketleri(defaultRange));
  const [range, setRange] = useState(defaultRange);
  const [draft, setDraft] = useState(range);
  const draftError = rangeError(draft.baslangic, draft.bitis, maxMonths);
  const today = todayIso();

  const applyPreset = (n) => {
    const next = lastMonths(n);
    setDraft(next);
    setRange(next);
  };

  const onSubmit = (e) => {
    e.preventDefault();
    if (!draftError) setRange(draft);
  };

  return (
    <div className='mx-auto max-w-7xl'>
      <div className='mb-6'>
        <h1 className='text-2xl font-bold text-gray-800'>Hesap Hareketleri</h1>
        <p className='mt-1 text-sm text-gray-500'>
          Cari hesabınızdaki borç, alacak ve ödeme hareketleri. En fazla {maxMonths} aylık aralık
          seçilebilir.
        </p>
      </div>

      <ParcelSelect label='Parsel:' className='mb-4' />

      <CurrentBalance state={current} tarih={defaultRange.bitis} />

      <form
        onSubmit={onSubmit}
        className='mb-6 flex flex-wrap items-end gap-x-6 gap-y-4 rounded-2xl border border-gray-200 bg-white px-5 py-4 shadow-sm'
      >
        <div>
          <p className='mb-1.5 text-xs font-medium text-gray-500'>Hızlı seçim</p>
          <div className='flex flex-wrap gap-2'>
            {presets.map((n) => {
              const active = sameRange(range, lastMonths(n));
              return (
                <button
                  key={n}
                  type='button'
                  onClick={() => applyPreset(n)}
                  aria-pressed={active}
                  className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors ${
                    active
                      ? 'bg-brand text-white shadow-sm'
                      : 'border border-gray-200 text-gray-600 hover:bg-brand/5 hover:text-brand'
                  }`}
                >
                  Son {n} ay
                </button>
              );
            })}
          </div>
        </div>

        <div className='flex flex-wrap items-end gap-3'>
          <label className='text-xs font-medium text-gray-500'>
            Başlangıç
            <input
              type='date'
              value={draft.baslangic}
              min={draft.bitis ? addMonths(draft.bitis, -maxMonths) : undefined}
              max={draft.bitis || today}
              onChange={(e) => setDraft((d) => ({ ...d, baslangic: e.target.value }))}
              className={`mt-1.5 block ${inputClass}`}
            />
          </label>
          <label className='text-xs font-medium text-gray-500'>
            Bitiş
            <input
              type='date'
              value={draft.bitis}
              min={draft.baslangic || undefined}
              max={today}
              onChange={(e) => setDraft((d) => ({ ...d, bitis: e.target.value }))}
              className={`mt-1.5 block ${inputClass}`}
            />
          </label>
          <button
            type='submit'
            disabled={Boolean(draftError) || sameRange(draft, range)}
            className='rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand/90 disabled:cursor-not-allowed disabled:opacity-50'
          >
            Göster
          </button>
        </div>
        {draftError && <p className='w-full text-xs text-red-600'>{draftError}</p>}
      </form>

      {sameRange(range, defaultRange) ? (
        <StatementView range={range} state={current} />
      ) : (
        <StatementLoader key={`${range.baslangic}|${range.bitis}`} range={range} />
      )}
    </div>
  );
}
