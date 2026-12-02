import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Navbar from '../components/shared/Navbar';
import Footer from '../components/shared/Footer';
import Toast from '../components/shared/Toast';
import { deliveryApi } from '../api/auth';

const STEPS = [
  { key: 'pending', label: 'Order placed' },
  { key: 'to_ship', label: 'To ship' },
  { key: 'shipped', label: 'Shipped' },
  { key: 'out_for_delivery', label: 'Out for delivery' },
  { key: 'delivered', label: 'Delivered' },
];

const CANCELABLE = ['pending', 'to_ship'];

const peso = n => '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2 });
const dateFmt = v => (v ? new Date(v.replace(' ', 'T')).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : '—');

export default function DeliveryStatusPage() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [authRequired, setAuthRequired] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState({ message: '', type: 'info' });
  const [cancelOpenId, setCancelOpenId] = useState(null);
  const [cancellingId, setCancellingId] = useState(null);

  function loadOrders() {
    return deliveryApi.list()
      .then(res => setOrders(res.data || []))
      .catch(err => {
        if (err.status === 401) setAuthRequired(true);
        else setError(err.message);
      });
  }

  useEffect(() => {
    loadOrders().finally(() => setLoading(false));
  }, []);

  async function handleCancel(order) {
    setCancellingId(order.id);
    try {
      await deliveryApi.cancel(order.order_no);
      await loadOrders();
      setCancelOpenId(null);
      setToast({ message: 'Order cancelled. Any amount paid will be refunded.', type: 'success' });
    } catch (err) {
      if (err.status === 401) setAuthRequired(true);
      else setToast({ message: err.message, type: 'error' });
    } finally {
      setCancellingId(null);
    }
  }

  const currentIndex = status => {
    if (status === 'delivered') return 4;
    if (status === 'cancelled') return -1;
    const i = STEPS.findIndex(s => s.key === status);
    return i === -1 ? 0 : i;
  };

  return (
    <>
      <Navbar />
      <Toast message={toast.message} type={toast.type} onClose={() => setToast({ message: '', type: 'info' })} />
      <main style={{ maxWidth: 1100, margin: '40px auto', padding: '0 clamp(14px,3vw,40px) 60px' }}>
        <nav aria-label="Breadcrumb" style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 18 }}>
          <Link to="/" style={{ color: 'var(--slate)', textDecoration: 'none' }}>Home</Link>
          <span style={{ margin: '0 8px' }}>&gt;</span>
          <span style={{ color: 'var(--slate-d)', fontWeight: 600 }}>Delivery Status</span>
        </nav>

        <h1 style={{ fontFamily: "'Montserrat Alternates', sans-serif", fontSize: 'clamp(26px,4vw,34px)', fontWeight: 900, color: 'var(--slate)', marginBottom: 24 }}>
          Delivery Status
        </h1>

        {loading && <p style={{ color: 'var(--muted)' }}>Loading deliveries…</p>}
        {error && <p style={{ color: '#E5484D' }}>{error}</p>}

        {authRequired && (
          <div style={{ background: '#fff', border: '1px solid #f0eade', borderRadius: 16, padding: 32, textAlign: 'center' }}>
            <p style={{ color: 'var(--slate)', marginBottom: 16 }}>Please log in to see your deliveries.</p>
            <Link to="/login" className="buy" style={{ display: 'inline-block', textDecoration: 'none' }}>Go to Login</Link>
          </div>
        )}

        {!loading && !error && !authRequired && orders.length === 0 && (
          <div style={{ background: '#fff', border: '1px solid #f0eade', borderRadius: 16, padding: 32, textAlign: 'center' }}>
            <p style={{ color: 'var(--muted)' }}>You have no deliveries yet.</p>
            <Link to="/" className="buy" style={{ display: 'inline-block', textDecoration: 'none', marginTop: 12 }}>Start shopping</Link>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {orders.map(order => {
            const idx = currentIndex(order.status);
            const cancelled = order.status === 'cancelled';
            return (
              <section key={order.id} style={{ background: '#fff', border: '1px solid #f0eade', borderRadius: 16, padding: 24 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 18 }}>
                  <div>
                    <div style={{ fontFamily: "'Montserrat', sans-serif", fontWeight: 800, fontSize: 17, color: 'var(--slate)' }}>
                      {order.order_no}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                      Placed {dateFmt(order.created_at)} · {peso(order.total)} · Payment {order.payment_status}
                    </div>
                  </div>
                  <span style={{
                    alignSelf: 'flex-start', padding: '5px 14px', borderRadius: 999, fontSize: 12, fontWeight: 700,
                    background: cancelled ? '#fde8e8' : order.status === 'delivered' ? '#e6f6ec' : 'var(--orange-l)',
                    color: cancelled ? '#c23b3b' : order.status === 'delivered' ? '#2f8a68' : 'var(--orange-d)',
                  }}>
                    {cancelled ? 'Cancelled' : STEPS[idx]?.label || order.status}
                  </span>
                </div>

                {!cancelled && (
                  <ol style={{ display: 'flex', gap: 6, margin: '0 0 18px', padding: 0, listStyle: 'none', flexWrap: 'wrap' }}>
                    {STEPS.map((step, i) => (
                      <li key={step.key} style={{ flex: '1 1 120px', minWidth: 110 }}>
                        <div style={{ height: 6, borderRadius: 999, background: i <= idx ? 'var(--orange)' : '#efe6d6' }} />
                        <div style={{ fontSize: 11, fontWeight: i <= idx ? 700 : 500, color: i <= idx ? 'var(--slate)' : 'var(--muted)', marginTop: 6 }}>
                          {step.label}
                        </div>
                      </li>
                    ))}
                  </ol>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 16, marginBottom: 16 }}>
                  <div style={{ background: 'var(--cream)', borderRadius: 12, padding: 14 }}>
                    <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', marginBottom: 6 }}>Courier</div>
                    <div style={{ fontSize: 14, color: 'var(--slate-d)' }}>{order.delivery?.carrier || 'Awaiting pickup'}</div>
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>{order.delivery?.tracking_no || 'Tracking number pending'}</div>
                  </div>
                  <div style={{ background: 'var(--cream)', borderRadius: 12, padding: 14 }}>
                    <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', marginBottom: 6 }}>Ship to</div>
                    <div style={{ fontSize: 13, color: 'var(--slate-d)' }}>
                      {[order.ship_to?.street, order.ship_to?.barangay, order.ship_to?.city, order.ship_to?.province, order.ship_to?.postal]
                        .filter(Boolean).join(', ')}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>{order.ship_to?.name} · {order.ship_to?.phone}</div>
                  </div>
                </div>

                <div style={{ fontSize: 13, color: 'var(--slate-d)' }}>
                  {order.items.map((it, i) => (
                    <div key={i} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', gap: 10, alignItems: 'start', padding: '6px 0', borderTop: i ? '1px dashed #f0eade' : 0 }}>
                      <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{it.name} × {it.quantity}</span>
                      <strong style={{ whiteSpace: 'nowrap' }}>{peso(it.subtotal)}</strong>
                    </div>
                  ))}
                </div>

                {order.timeline?.length > 0 && (
                  <div style={{ marginTop: 14, fontSize: 12, color: 'var(--muted)' }}>
                    {order.timeline.map((t, i) => (
                      <div key={i} style={{ padding: '3px 0' }}>
                        <strong style={{ color: 'var(--slate)' }}>{t.status.replace(/_/g, ' ')}</strong>
                        {t.note ? ` — ${t.note}` : ''} · {dateFmt(t.created_at)}
                      </div>
                    ))}
                  </div>
                )}

                {CANCELABLE.includes(order.status) && (
                  <div style={{ marginTop: 16 }}>
                    {cancelOpenId === order.id ? (
                      <div style={{ background: '#fbf9f4', border: '1px solid #f0eade', borderRadius: 12, padding: 14 }}>
                        <div style={{ fontSize: 13, color: 'var(--slate-d)', marginBottom: 10 }}>
                          Cancel this order? Reserved stock goes back to the seller and any amount paid is marked for refund.
                        </div>
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            disabled={cancellingId === order.id}
                            onClick={() => handleCancel(order)}
                            style={{
                              background: '#E5484D', color: '#fff', border: 0, fontWeight: 700,
                              fontSize: 13, padding: '8px 18px', borderRadius: 999, cursor: 'pointer',
                            }}
                          >
                            {cancellingId === order.id ? 'Cancelling…' : 'Yes, cancel order'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setCancelOpenId(null)}
                            style={{
                              padding: '8px 18px', background: '#f0eade', border: 0, borderRadius: 999,
                              fontSize: 13, fontWeight: 600, color: 'var(--slate)', cursor: 'pointer',
                            }}
                          >
                            Keep order
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          onClick={() => setCancelOpenId(order.id)}
                          style={{
                            background: '#fff', border: '1px solid #E5484D', color: '#E5484D',
                            fontWeight: 700, fontSize: 13, padding: '8px 18px',
                            borderRadius: 999, cursor: 'pointer',
                          }}
                        >
                          Cancel order
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </main>
      <Footer />
    </>
  );
}
