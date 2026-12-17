import { lazy } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import AuthProvider from './auth/AuthProvider';
import RequireAuth from './auth/RequireAuth';
import Login from './pages/Login';
import NotFound from './pages/NotFound';
import Layout from './components/Layout';
import UpdateNotice from './components/UpdateNotice';
import { useAuth } from './auth/AuthContext';

// Uygulama VITE_BASE_PATH altında yayınlanır (ör. /sanayi-portali-frontend/ veya /).
// Sunucu, bilinmeyen adreslerde index.html döndürür (IIS: public/web.config, Pages: 404.html).
const basename = import.meta.env.BASE_URL.replace(/\/$/, '') || '/';

// Panel sayfaları ayrı paketlere bölünür; giriş ekranı grafik kütüphanesini yüklemez.
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Faturalar = lazy(() => import('./pages/Faturalar'));
const HesapHareketleri = lazy(() => import('./pages/HesapHareketleri'));
const TuketimRaporu = lazy(() => import('./pages/TuketimRaporu'));
const FirmaBilgilendirme = lazy(() => import('./pages/FirmaBilgilendirme'));
const KanalIzinleri = lazy(() => import('./pages/KanalIzinleri'));
const Basvurular = lazy(() => import('./pages/Basvurular'));
const EvselAtik = lazy(() => import('./pages/EvselAtik'));
const KatiAtik = lazy(() => import('./pages/KatiAtik'));
const Firmam = lazy(() => import('./pages/Firmam'));
const Bilgilendirmeler = lazy(() => import('./pages/Bilgilendirmeler'));

// Seçili firma kaydı değişince (FirmSwitcher) panel baştan kurulur; sayfalar ve bildirimler
// yeni kaydın verisiyle yeniden yüklenir, adres aynı kalır.
function FirmScopedLayout() {
  const { firma } = useAuth();
  return <Layout key={firma?.firmaId ?? 'firma'} />;
}

// Eski "Hesap Durumu" adresi (5 Aralık'ta Firma Bilgilendirme oldu); sekme bilgisi korunur.
function OldAccountRedirect() {
  const { search } = useLocation();
  return <Navigate to={{ pathname: '/panel/firma-bilgilendirme', search }} replace />;
}

function App() {
  return (
    <AuthProvider>
      <Router basename={basename}>
        <Routes>
          <Route path='/' element={<Navigate to='/login' replace />} />
          <Route path='/login' element={<Login />} />
          <Route
            path='/panel'
            element={
              <RequireAuth>
                <FirmScopedLayout />
              </RequireAuth>
            }
          >
            <Route index element={<Dashboard />} />
            <Route path='faturalar' element={<Faturalar />} />
            <Route path='hesap-hareketleri' element={<HesapHareketleri />} />
            <Route path='tuketim-raporu' element={<TuketimRaporu />} />
            <Route path='firma-bilgilendirme' element={<FirmaBilgilendirme />} />
            <Route path='hesap-durumu' element={<OldAccountRedirect />} />
            <Route path='kanal-baglanti' element={<KanalIzinleri />} />
            <Route path='basvurular' element={<Basvurular />} />
            <Route path='evsel-atik' element={<EvselAtik />} />
            <Route path='kati-atik' element={<KatiAtik />} />
            <Route path='bilgilendirmeler' element={<Bilgilendirmeler />} />
            <Route path='firmam' element={<Firmam />} />
          </Route>
          <Route path='*' element={<NotFound />} />
        </Routes>
      </Router>
      <UpdateNotice />
    </AuthProvider>
  );
}

export default App;
