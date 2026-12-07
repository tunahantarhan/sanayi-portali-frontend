import { useState } from 'react';
import { AlertCircle, CheckCircle2, KeyRound, Loader2 } from 'lucide-react';
import { changePassword } from '../services/api';
import Modal from './ui/Modal';

// Profil menüsündeki "Şifre Değiştir" (7 Aralık): giriş yapmış firma mevcut şifresiyle yeni şifre
// belirler. Şifremi unuttum ile e-postayla gelen şifre de buradan değiştirilir.

const MIN_PASSWORD = 8; // giriş formu da en az 8 karakter istiyor

const inputClass =
  'block w-full rounded-lg border border-gray-300 bg-gray-50 p-2.5 text-sm text-gray-900 focus:border-brand focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/20';

export default function ChangePasswordModal({ onClose }) {
  const [mevcut, setMevcut] = useState('');
  const [yeni, setYeni] = useState('');
  const [tekrar, setTekrar] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const mismatch = tekrar.length > 0 && yeni !== tekrar;
  const canSubmit =
    mevcut.length > 0 && yeni.length >= MIN_PASSWORD && yeni === tekrar && !submitting;

  const submit = async (e) => {
    e.preventDefault();
    if (!canSubmit) return;
    setError('');
    setSubmitting(true);
    try {
      await changePassword(mevcut, yeni);
      setDone(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const footer = done ? (
    <button
      onClick={onClose}
      className='rounded-xl bg-brand px-5 py-2 text-xs font-semibold text-white hover:bg-brand-dark'
    >
      Tamam
    </button>
  ) : (
    <>
      <button
        type='button'
        onClick={onClose}
        className='rounded-xl px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100'
      >
        Vazgeç
      </button>
      <button
        type='submit'
        form='change-password-form'
        disabled={!canSubmit}
        className='flex items-center rounded-xl bg-brand px-5 py-2 text-xs font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50'
      >
        {submitting ? <Loader2 className='h-4 w-4 animate-spin' /> : 'Şifreyi Değiştir'}
      </button>
    </>
  );

  return (
    <Modal
      title='Şifre Değiştir'
      subtitle='Portal giriş şifreniz'
      icon={<KeyRound className='h-5 w-5 text-brand' />}
      onClose={onClose}
      footer={footer}
      size='max-w-md'
    >
      {done ? (
        <div className='flex items-start gap-2 p-6 text-sm text-emerald-800'>
          <CheckCircle2 className='mt-0.5 h-4 w-4 shrink-0' />
          <span>Şifreniz değiştirildi. Sonraki girişlerinizde yeni şifrenizi kullanınız.</span>
        </div>
      ) : (
        <form id='change-password-form' onSubmit={submit} className='space-y-4 p-6'>
          {error && (
            <div
              role='alert'
              className='flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700'
            >
              <AlertCircle className='mt-0.5 h-4 w-4 shrink-0' />
              <span>{error}</span>
            </div>
          )}
          <div>
            <label htmlFor='mevcutSifre' className='mb-1 block text-sm font-medium text-gray-700'>
              Mevcut Şifre
            </label>
            <input
              id='mevcutSifre'
              type='password'
              autoComplete='current-password'
              required
              autoFocus
              value={mevcut}
              onChange={(e) => setMevcut(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor='yeniSifre' className='mb-1 block text-sm font-medium text-gray-700'>
              Yeni Şifre
            </label>
            <input
              id='yeniSifre'
              type='password'
              autoComplete='new-password'
              required
              minLength={MIN_PASSWORD}
              value={yeni}
              onChange={(e) => setYeni(e.target.value)}
              className={inputClass}
            />
            <p className='mt-1 text-xs text-gray-500'>En az {MIN_PASSWORD} karakter.</p>
          </div>
          <div>
            <label
              htmlFor='yeniSifreTekrar'
              className='mb-1 block text-sm font-medium text-gray-700'
            >
              Yeni Şifre (Tekrar)
            </label>
            <input
              id='yeniSifreTekrar'
              type='password'
              autoComplete='new-password'
              required
              value={tekrar}
              onChange={(e) => setTekrar(e.target.value)}
              className={inputClass}
            />
            {mismatch && <p className='mt-1 text-xs text-red-600'>Şifreler eşleşmiyor.</p>}
          </div>
        </form>
      )}
    </Modal>
  );
}
