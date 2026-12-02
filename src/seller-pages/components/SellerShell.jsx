import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import AppHeader from './AppHeader';
import SellerSidebar from './SellerSidebar';
import SellerFooter from './SellerFooter';
import { authApi, sellerApi } from '../../api/auth';

export default function SellerShell({ children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [authError, setAuthError] = useState('');
  const [storeName, setStoreName] = useState('');
  const isAddProductPage = location.pathname.startsWith('/seller/products/add');
  const page = isAddProductPage
    ? 'product-new'
    : location.pathname.split('/').pop() || 'dashboard';

  useEffect(() => {
    let cancelled = false;
    authApi.profile()
      .then(async (response) => {
        if (cancelled) return;
        if (response.user?.role !== 'seller') {
          navigate('/seller/login', { replace: true });
          return;
        }
        const storeResponse = await sellerApi.store();
        if (cancelled) return;
        if (!storeResponse.data?.store) {
          navigate('/seller/onboarding/shop', { replace: true });
          return;
        }
        setStoreName(storeResponse.data.store.name);
        setReady(true);
      })
      .catch((error) => {
        if (cancelled) return;
        if (error.status === 401) {
          navigate('/seller/login', { replace: true });
          return;
        }
        setAuthError(error.message || 'Seller Center is temporarily unavailable.');
      });
    return () => { cancelled = true; };
  }, [navigate]);

  return (
    <>
      <div
        className="seller-root"
        data-page={page}
        data-group="seller"
        aria-hidden={!ready}
        style={{ visibility: ready ? 'visible' : 'hidden' }}
      >
        <AppHeader center={`${storeName} Dashboard`} home="/seller/dashboard" fixed />
        <SellerSidebar active={isAddProductPage ? 'products' : page} />
        <div className="seller-content">
          <main className="seller-main">
            {children}
          </main>
          <SellerFooter />
        </div>
      </div>
      {!ready && (
        <main
          className="seller-root"
          data-group="seller"
          role={authError ? 'alert' : 'status'}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1000,
            display: 'grid',
            placeItems: 'center',
            padding: 24,
            background: 'var(--cream, #f8f6f1)',
          }}
        >
          <p className="panel">{authError || 'Loading Seller Center…'}</p>
        </main>
      )}
    </>
  );
}
