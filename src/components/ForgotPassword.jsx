import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  KeyRound,
  Loader2,
  Mail,
  Phone,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { tenantConfig } from '../config';
import { forgotPassword, resetPassword } from '../services/api';
import { isMockFor } from '../services/http';

// Şifremi unuttum (7 Aralık): 1) vergi no -> kayıtlı e-postaya ve SMS ile kod gider, şifre değişmez;
// 2) kod -> kod doğruysa ERP yeni şifreyi üretip e-postayla gönderir, o şifre geçerli olur;
// 3) "Şifreniz yenilendi" ekranı, Girişe Dön ile vergi no ve (ERP döndürdüyse) yeni şifre dolu gelir.
// Böylece vergi numarasını bilen biri firmanın şifresini bozamaz, en fazla e-posta gönderebilir
// (ara katmanda sınırlı). Kullanıcı şifresini girişten sonra profil menüsündeki "Şifre Değiştir"
// ile değiştirir (7 Aralık).

const RESEND_WAIT_SEC = 180; // ERP yeni kod için 3 dakika bekletiyor

const inputClass =
  'block w-full rounded-lg border border-gray-300 bg-gray-50 p-3 text-gray-900 focus:border-brand focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/20';

export default function ForgotPassword({ initialVergiNo = '', onDone, onCancel, onError }) {
  const [step, setStep] = useState(1); // 1: vergi no, 2: kod, 3: şifre yenilendi
  const [yeniSifre, setYeniSifre] = useState(null);
  const [vergiNo, setVergiNo] = useState(initialVergiNo);
  const [kod, setKod] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (step !== 2) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [step]);
  const resendIn = Math.max(0, Math.ceil((resendAt - now) / 1000));
  // Dakika:saniye; "180 sn" e-postadaki "5 dakika geçerlidir" ile karışıyordu (8 Aralık)
  const resendLabel = `${Math.floor(resendIn / 60)}:${String(resendIn % 60).padStart(2, '0')}`;

  const run = async (action) => {
    onError('');
    setSubmitting(true);
    try {
      await action();
    } catch (err) {
      onError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const requestCode = () =>
    run(async () => {
      await forgotPassword(vergiNo);
      const sentAt = Date.now();
      setNow(sentAt);
      setResendAt(sentAt + RESEND_WAIT_SEC * 1000);
      setKod('');
      setStep(2);
    });

  const canReset = kod.length >= 4 && !submitting;

  const submitReset = (e) => {
    e.preventDefault();
    if (!canReset) return;
    run(async () => {
      const result = await resetPassword(vergiNo, kod);
      setYeniSifre(result?.yeniSifre || null);
      setStep(3);
    });
  };

  const contact = (
    <div className='space-y-1.5 rounded-lg border border-gray-100 bg-gray-50 p-3 text-xs text-gray-600'>
      <p>
        Kayıtlı e-posta adresinize erişiminiz yoksa Bölge Müdürlüğü ile iletişime geçiniz:
      </p>
      <p className='flex items-center gap-2'>
        <Phone className='h-3.5 w-3.5 text-brand' /> {tenantConfig.contact.telefon}
      </p>
      <p className='flex items-center gap-2'>
        <Mail className='h-3.5 w-3.5 text-brand' /> {tenantConfig.contact.eposta}
      </p>
    </div>
  );

  const backButton = (
    <button
      type='button'
      onClick={step === 1 ? onCancel : () => setStep(1)}
      className='inline-flex items-center text-sm font-medium text-gray-500 transition-colors hover:text-brand'
    >
      <ArrowLeft className='mr-1.5 h-4 w-4' /> {step === 1 ? 'Girişe dön' : 'Geri'}
    </button>
  );

  if (step === 3) {
    return (
      <div className='space-y-6 text-center'>
        <div className='mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50 ring-8 ring-emerald-50/50'>
          <ShieldCheck className='h-9 w-9 text-emerald-600' />
        </div>
        <div>
          <h2 className='text-lg font-semibold text-gray-800'>Şifreniz Yenilendi</h2>
          <p className='mt-1 text-sm text-gray-600'>
            Yeni şifreniz kayıtlı e-posta adresinize de gönderildi.{' '}
            {yeniSifre
              ? 'Giriş ekranında bilgileriniz hazır, Giriş Yap ile devam edebilirsiniz.'
              : 'E-postadaki şifreyle giriş yapabilirsiniz.'}
          </p>
        </div>
        <button
          type='button'
          onClick={() => onDone(vergiNo, yeniSifre)}
          className='group flex w-full items-center justify-center rounded-lg bg-brand p-3 font-semibold text-white transition-all hover:bg-brand-dark'
        >
          Girişe Dön
          <ArrowRight className='ml-2 h-5 w-5 transition-transform group-hover:translate-x-1' />
        </button>
      </div>
    );
  }

  if (step === 1) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          requestCode();
        }}
        className='space-y-6'
      >
        <div className='text-center'>
          <KeyRound className='mx-auto mb-2 h-12 w-12 text-brand' />
          <h2 className='text-lg font-semibold text-gray-800'>Şifremi Unuttum</h2>
          <p className='mt-1 text-sm text-gray-600'>
            Vergi numaranızı giriniz. Başvurunuz sırasında iletmiş olduğunuz e-posta adresine şifre
            yenileme kodu gönderilecek. Kodu girene kadar mevcut şifreniz geçerli kalır.
          </p>
        </div>

        <div>
          <label htmlFor='forgotVergiNo' className='mb-1 block text-sm font-medium text-gray-700'>
            Vergi Numarası
          </label>
          <input
            id='forgotVergiNo'
            type='text'
            inputMode='numeric'
            autoComplete='username'
            required
            maxLength='11'
            minLength='10'
            autoFocus
            value={vergiNo}
            onChange={(e) => setVergiNo(e.target.value.replace(/[^0-9]/g, ''))}
            placeholder='10 haneli vergi numaranız'
            className={inputClass}
          />
        </div>

        <button
          type='submit'
          disabled={submitting || vergiNo.length < 10}
          className='flex w-full items-center justify-center rounded-lg bg-brand p-3 font-semibold text-white transition-all hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50'
        >
          {submitting ? <Loader2 className='h-5 w-5 animate-spin' /> : 'Kod Gönder'}
        </button>

        {contact}
        {backButton}
      </form>
    );
  }

  return (
    <form onSubmit={submitReset} className='space-y-5'>
      <div className='text-center'>
        <KeyRound className='mx-auto mb-2 h-12 w-12 text-brand' />
        <h2 className='text-lg font-semibold text-gray-800'>Kodu Giriniz</h2>
        <p className='mt-1 text-sm text-gray-600'>
          {/* Metin Ahmet Bey'den (8 Aralık) */}
          Yazmış olduğunuz vergi no {tenantConfig.name} Bölge Müdürlüğü&apos;nde kayıtlı ise,
          başvurunuz sırasında iletmiş olduğunuz e-mail adresine kod gelecektir. Kodu lütfen ilgili
          alana giriniz.
        </p>
      </div>

      <div>
        <label htmlFor='resetKod' className='sr-only'>
          Kod
        </label>
        <input
          id='resetKod'
          type='text'
          autoComplete='one-time-code'
          required
          maxLength='12'
          autoFocus
          value={kod}
          onChange={(e) => setKod(e.target.value.replace(/[^0-9A-Za-z]/g, ''))}
          className={`${inputClass} text-center text-xl tracking-[0.3em]`}
        />
      </div>

      <button
        type='submit'
        disabled={!canReset}
        className='flex w-full items-center justify-center rounded-lg bg-brand p-3 font-semibold text-white transition-all hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50'
      >
        {submitting ? <Loader2 className='h-5 w-5 animate-spin' /> : 'Şifremi Yenile'}
      </button>

      <div className='flex items-center justify-between'>
        {backButton}
        <button
          type='button'
          onClick={requestCode}
          disabled={submitting || resendIn > 0}
          className='inline-flex items-center text-sm font-medium text-gray-500 transition-colors hover:text-brand disabled:opacity-50 disabled:hover:text-gray-500'
        >
          <RefreshCw className='mr-2 h-4 w-4' />
          {resendIn > 0 ? `Tekrar gönder (${resendLabel})` : 'Kodu Tekrar Gönder'}
        </button>
      </div>

      {isMockFor('auth') && (
        <p className='rounded-lg bg-amber-50 p-3 text-center text-xs text-amber-800'>
          Demo modu: herhangi bir kod geçerlidir. 000000 hatalı kod örneğidir.
        </p>
      )}
    </form>
  );
}
