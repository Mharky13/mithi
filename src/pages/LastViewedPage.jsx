import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Navbar from '../components/shared/Navbar';
import Footer from '../components/shared/Footer';
import Toast from '../components/shared/Toast';
import { cartApi, stagePendingCart } from '../api/auth';

const LAST_VIEWED_KEY = 'mithi_last_viewed';
const peso = n => '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2 });

function readViewed() {
  try {
    return JSON.parse(localStorage.getItem(LAST_VIEWED_KEY) || '[]');
  } catch {
    return [];
  }
}

function CardThumb({ item }) {
  const [failed, setFailed] = useState(false);
  if (!item.image || failed) return <span style={{ fontSize: 11, color: '#8b969f', padding: '0 8px', textAlign: 'center' }}>{item.name}</span>;
  return <img src={item.image} alt={item.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} onError={() => setFailed(true)} />;
}

export default function LastViewedPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState(readViewed);
  const [toast, setToast] = useState({ message: '', type: 'info' });

  function clearAll() {
    localStorage.removeItem(LAST_VIEWED_KEY);
    setItems([]);
  }

  async function addToCart(item) {
    try {
      const res = await cartApi.add(item.id, 1);
      const itemCount = res.data?.item_count;
      if (typeof itemCount === 'number') {
        window.dispatchEvent(new CustomEvent('mithi:cart', { detail: { count: itemCount } }));
      }
      setToast({ message: `${item.name} added to cart.`, type: 'success' });
    } catch (err) {
      if (err.status === 401) {
        stagePendingCart(item);
        setToast({ message: `Log in and we'll drop ${item.name} straight into your cart.`, type: 'info' });
        setTimeout(() => navigate('/login'), 700);
      } else {
        setToast({ message: err.message, type: 'info' });
      }
    }
  }

  return (
    <>
      <Navbar />
      <Toast message={toast.message} type={toast.type} onClose={() => setToast({ message: '', type: 'info' })} />
      <main style={{ maxWidth: 1100, margin: '40px auto', padding: '0 clamp(14px,3vw,40px) 60px' }}>
        <nav aria-label="Breadcrumb" style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 18 }}>
          <Link to="/" style={{ color: 'var(--slate)', textDecoration: 'none' }}>Home</Link>
          <span style={{ margin: '0 8px' }}>&gt;</span>
          <span style={{ color: 'var(--slate-d)', fontWeight: 600 }}>Last viewed</span>
        </nav>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 24, flexWrap: 'wrap' }}>
          <h1 style={{ fontFamily: "'Montserrat Alternates', sans-serif", fontSize: 'clamp(26px,4vw,34px)', fontWeight: 900, color: 'var(--slate)', margin: 0 }}>
            Last Viewed
          </h1>
          {items.length > 0 && (
            <button type="button" onClick={clearAll} className="buy" style={{ fontSize: 13, background: 'var(--slate)' }}>
              Clear history
            </button>
          )}
        </div>

        {items.length === 0 ? (
          <div style={{ background: '#fff', border: '1px solid #f0eade', borderRadius: 16, padding: 32, textAlign: 'center' }}>
            <p style={{ color: 'var(--muted)' }}>Products you open will show up here.</p>
            <Link to="/" className="buy" style={{ display: 'inline-block', textDecoration: 'none', marginTop: 12 }}>Discover products</Link>
          </div>
        ) : (
          <section className="discover-grid" style={{ padding: 0 }}>
            {items.map(item => (
              <div
                key={item.id}
                className="discover-card"
                style={{ cursor: 'pointer' }}
                onClick={() => navigate(`/product/${item.id}`)}
                role="link"
                tabIndex={0}
                onKeyDown={e => { if (e.key === 'Enter') navigate(`/product/${item.id}`); }}
              >
                <div className="img-wrap"><CardThumb item={item} /></div>
                <div className="info">
                  <div className="prod-name">{item.name}</div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span className="prod-price">{peso(item.price)}</span>
                    <button
                      type="button"
                      onClick={e => { e.stopPropagation(); addToCart(item); }}
                      style={{ fontSize: 11, fontWeight: 700, color: 'var(--orange-d)', background: 'var(--orange-l)', borderRadius: 999, padding: '4px 10px' }}
                    >
                      Add to cart
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </section>
        )}
      </main>
      <Footer />
    </>
  );
}
