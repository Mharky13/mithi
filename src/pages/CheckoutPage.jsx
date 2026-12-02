import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import Navbar from '../components/shared/Navbar';
import Footer from '../components/shared/Footer';
import Toast from '../components/shared/Toast';
import { cartApi, checkoutApi } from '../api/auth';
import { REGIONS } from '../seller-pages/hooks/sellerData';

const PAYMENTS = [
  { key: 'gcash', label: 'GCash', hint: 'Pay now via GCash' },
  { key: 'card', label: 'Card', hint: 'Credit or debit card' },
  { key: 'cod', label: 'Cash on Delivery', hint: 'Pay when it arrives' },
];

const peso = n => '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2 });
const digitsOnly = value => String(value ?? '').replace(/\D/g, '').slice(0, 13);

const CLAIM_KEY = 'mithi_claimed_vouchers';
const REGION_NAMES = REGIONS.map(region => region.name);
const CENTRAL_LUZON = 'Region III (Central Luzon)';
const CENTRAL_LUZON_PROVINCES = ['Zambales', 'Bataan', 'Pampanga', 'Tarlac'];
const PROVINCES_BY_REGION = Object.fromEntries(
  REGIONS.map(region => [region.name, region.provinces.map(province => province.name)])
);
PROVINCES_BY_REGION[CENTRAL_LUZON] = [
  ...new Set([...(PROVINCES_BY_REGION[CENTRAL_LUZON] || []), ...CENTRAL_LUZON_PROVINCES]),
];

function readClaimedCodes() {
  try {
    const raw = JSON.parse(localStorage.getItem(CLAIM_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function couponLabel(c) {
  const min = Number(c.min_subtotal) || 0;
  const amount = c.type === 'percent'
    ? `${Number(c.value)}% off`
    : `₱${Number(c.value).toLocaleString('en-PH')} off`;
  return min > 0 ? `${amount} orders over ₱${min.toLocaleString('en-PH')}` : `${amount} your order`;
}

export default function CheckoutPage() {
  const [items, setItems] = useState([]);
  const [subtotal, setSubtotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [authRequired, setAuthRequired] = useState(false);
  const [selectionError, setSelectionError] = useState('');
  const [hasSavedAddress, setHasSavedAddress] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [placed, setPlaced] = useState(null);
  const [toast, setToast] = useState({ message: '', type: 'info' });
  const [meta, setMeta] = useState({ regions: [], coupons: [] });
  const [claimedCodes, setClaimedCodes] = useState(readClaimedCodes);
  const [voucherSearch, setVoucherSearch] = useState('');
  const [selectedCoupon, setSelectedCoupon] = useState(null);
  const [form, setForm] = useState(() => {
    let user = {};
    try { user = JSON.parse(localStorage.getItem('mithi_user') || '{}'); } catch { /* ignore */ }
    return {
      name: user.name || '',
      phone: '',
      region: CENTRAL_LUZON,
      province: '',
      city: '',
      barangay: '',
      houseNo: '',
      address: '',
      subdivision: '',
      landmark: '',
      postalCode: '',
      paymentMethod: 'gcash',
    };
  });
  const location = useLocation();
  const requestedCartItemIds = Array.isArray(location.state?.cartItemIds)
    ? location.state.cartItemIds
    : null;
  const navigate = useNavigate();

  useEffect(() => {
    let cancelled = false;
    cartApi.get()
      .then(res => {
        if (cancelled) return;
        const cartItems = res.data.items || [];
        const selectedIds = requestedCartItemIds === null
          ? null
          : new Set(requestedCartItemIds.map(Number));
        const checkoutItems = selectedIds === null
          ? cartItems
          : cartItems.filter(item => selectedIds.has(Number(item.cart_item_id)));
        if (selectedIds !== null && (selectedIds.size === 0 || checkoutItems.length !== selectedIds.size)) {
          setSelectionError('Some selected items are no longer in your cart. Please choose your items again.');
          setItems([]);
          setSubtotal(0);
          return;
        }
        setItems(checkoutItems);
        setSubtotal(checkoutItems.reduce((sum, item) => sum + Number(item.subtotal || 0), 0));
      })
      .catch(err => {
        if (cancelled) return;
        if (err.status === 401) setAuthRequired(true);
        else setToast({ message: err.message, type: 'error' });
      })
      .finally(() => { if (!cancelled) setLoading(false); });

    checkoutApi.info()
      .then(res => {
        if (cancelled) return;
        const data = res.data || {};
        const coupons = data.coupons || [];
        setMeta({ regions: data.regions || [], coupons });

        const saved = data.address;
        if (saved) {
          setHasSavedAddress(true);
          const use = (value, fallback) => (value && String(value).trim() ? value : fallback);
          const legacyProvince = CENTRAL_LUZON_PROVINCES.includes(saved.region) ? saved.region : '';
          const savedRegion = REGION_NAMES.includes(saved.region)
            ? saved.region
            : legacyProvince
              ? CENTRAL_LUZON
              : '';
          const savedProvince = use(saved.province, legacyProvince || '');
          setForm(f => {
            const region = savedRegion || f.region;
            const provinces = PROVINCES_BY_REGION[region] || [];
            return {
              ...f,
              phone: digitsOnly(use(saved.phone, f.phone)),
              region,
              province: provinces.includes(savedProvince) ? savedProvince : '',
              city: use(saved.city, f.city),
              barangay: use(saved.barangay, f.barangay),
              houseNo: use(saved.house_no, f.houseNo),
              address: use(saved.street, f.address),
              subdivision: use(saved.subdivision, f.subdivision),
              landmark: use(saved.landmark, f.landmark),
              postalCode: use(saved.postal_code, f.postalCode),
            };
          });
        }
      })
      .catch(() => { /* cart call already reports auth or server errors */ });

    return () => { cancelled = true; };
  }, [requestedCartItemIds]);

  function setField(key, value) {
    setForm(f => ({ ...f, [key]: value }));
  }

  function setRegion(region) {
    setForm(f => ({
      ...f,
      region,
      province: f.region === region ? f.province : '',
    }));
  }

  function handleSubmit(e) {
    e.preventDefault();
    if (!submitting) setConfirmOpen(true);
  }

  async function confirmCheckout() {
    if (submitting) return;
    setConfirmOpen(false);
    setSubmitting(true);
    try {
      const address = [form.houseNo, form.address, form.subdivision, form.landmark]
        .map(s => s.trim())
        .filter(Boolean)
        .join(', ');
      const res = await checkoutApi.place({
        ...form,
        address,
        street: form.address,
        couponCode: selectedCoupon?.code,
        cartItemIds: items.map(item => Number(item.cart_item_id)),
      });
      if (res.coupon_code) {
        setClaimedCodes(prev => {
          const next = prev.filter(c => c !== res.coupon_code);
          try { localStorage.setItem(CLAIM_KEY, JSON.stringify(next)); } catch { /* private mode */ }
          return next;
        });
        setSelectedCoupon(null);
      }
      setPlaced(res);
      setToast({ message: res.message, type: 'success' });
    } catch (err) {
      setToast({ message: err.message, type: 'error' });
    } finally {
      setSubmitting(false);
    }
  }

  const input = {
    width: '100%', minHeight: '2.75rem', padding: '.6rem .9rem',
    fontFamily: "'Montserrat', sans-serif", fontSize: 14, color: '#475467',
    background: '#fff', border: '1px solid #D0D5DD', borderRadius: 10,
  };
  const label = { display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--slate)', marginBottom: 6 };

  const rate = meta.regions.find(r => r.region.toLowerCase() === form.province.trim().toLowerCase())
    || meta.regions.find(r => r.region === 'Default')
    || null;
  const availableProvinces = PROVINCES_BY_REGION[form.region] || [];
  const baseShippingFee = rate ? Number(rate.base_fee) || 0 : 0;
  const nearbyFee = rate?.nearby ? baseShippingFee * (1 - Number(rate.discount || 0)) : baseShippingFee;
  const shippingFee = !rate || rate.near
    ? 0
    : rate.free_over !== null && subtotal >= Number(rate.free_over)
      ? 0
      : Math.round(nearbyFee * 100) / 100;
  const shippingNote = !rate
    ? ''
    : rate.near
      ? 'Nearby area — free delivery'
      : shippingFee === 0 && rate.free_over !== null
        ? 'Free shipping unlocked'
        : rate.nearby
          ? `${Math.round(Number(rate.discount) * 100)}% nearby discount applied`
          : rate.free_over !== null
            ? `Free over ${peso(rate.free_over)}`
            : '';
  const couponUsable = selectedCoupon && subtotal >= Number(selectedCoupon.min_subtotal);
  const discount = couponUsable
    ? (selectedCoupon.type === 'percent'
      ? Math.round(subtotal * Number(selectedCoupon.value)) / 100
      : Math.min(Number(selectedCoupon.value), subtotal))
    : 0;
  const orderTotal = Math.max(0, subtotal - discount + shippingFee);

  const search = voucherSearch.trim().toLowerCase();
  const claimedCoupons = meta.coupons.filter(c => claimedCodes.includes(c.code));
  const voucherList = claimedCoupons.filter(c =>
    search === '' || c.code.toLowerCase().includes(search) || couponLabel(c).toLowerCase().includes(search)
  );

  if (loading) {
    return (
      <>
        <Navbar />
        <main className="checkout-page">
          <h1 style={{ fontFamily: "'Montserrat Alternates', sans-serif", fontSize: 'clamp(28px,4vw,36px)', fontWeight: 900, color: 'var(--slate)', marginBottom: 32 }}>
            Checkout
          </h1>
        </main>
        <Footer />
      </>
    );
  }

  if (authRequired) {
    return (
      <>
        <Navbar />
        <main style={{ maxWidth: 900, margin: '60px auto', padding: '0 20px', textAlign: 'center' }}>
          <h1 style={{ fontFamily: "'Montserrat', sans-serif", fontSize: 24, fontWeight: 700, color: 'var(--slate)' }}>
            Please log in to check out
          </h1>
          <Link to="/login" className="buy" style={{ display: 'inline-block', textDecoration: 'none', marginTop: 16 }}>
            Go to Login
          </Link>
        </main>
        <Footer />
      </>
    );
  }

  if (placed) {
    return (
      <>
        <Navbar />
        <main style={{ maxWidth: 700, margin: '60px auto', padding: '0 20px', textAlign: 'center' }}>
          <div style={{ fontSize: 54, marginBottom: 12 }}>🎉</div>
          <p style={{ color: '#2f8a68', fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Success</p>
          <h1 style={{ fontFamily: "'Montserrat', sans-serif", fontSize: 26, fontWeight: 800, color: 'var(--slate)', marginBottom: 8 }}>
            Order Done
          </h1>
          <p style={{ color: 'var(--muted)', marginBottom: 6 }}>
            Your order <strong>{placed.order_no}</strong> totals <strong>{peso(placed.total)}</strong>.
          </p>
          {Number(placed.discount) > 0 && (
            <p style={{ color: '#2f8a68', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
              Voucher {placed.coupon_code} applied — you saved {peso(placed.discount)}.
            </p>
          )}
          <p style={{ color: 'var(--muted)', marginBottom: 24 }}>
            You can follow it from Delivery Status or review it in Purchase History.
          </p>
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button type="button" className="buy" onClick={() => navigate('/delivery-status')}>Track order</button>
            <button type="button" className="buy" style={{ background: 'var(--slate)' }} onClick={() => navigate('/purchase-history')}>
              Purchase history
            </button>
          </div>
        </main>
        <Footer />
      </>
    );
  }

  if (items.length === 0) {
    return (
      <>
        <Navbar cartCount={0} />
        <main style={{ maxWidth: 900, margin: '60px auto', padding: '0 20px', textAlign: 'center' }}>
          <h1 style={{ fontFamily: "'Montserrat', sans-serif", fontSize: 24, fontWeight: 700, color: 'var(--slate)' }}>
            {selectionError || 'Your cart is empty'}
          </h1>
          <Link to={selectionError ? '/cart' : '/'} className="buy" style={{ display: 'inline-block', textDecoration: 'none', marginTop: 16 }}>
            {selectionError ? 'Return to cart' : 'Continue shopping'}
          </Link>
        </main>
        <Footer />
      </>
    );
  }

  return (
    <>
      <Navbar cartCount={items.length} />
      <Toast message={toast.message} type={toast.type} onClose={() => setToast({ message: '', type: 'info' })} />

      <main className="checkout-page">
        <Link to="/cart" className="checkout-back-link">
          <span aria-hidden="true">←</span> Back to cart
        </Link>
        <h1 style={{ fontFamily: "'Montserrat Alternates', sans-serif", fontSize: 'clamp(28px,4vw,36px)', fontWeight: 900, color: 'var(--slate)', marginBottom: 32 }}>
          Checkout
        </h1>

        <form onSubmit={handleSubmit} className="checkout-layout">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <section className="checkout-section" style={{ background: '#fff', border: '1px solid #f0eade', borderRadius: 16 }}>
              <h2 style={{ fontFamily: "'Montserrat', sans-serif", fontSize: 18, fontWeight: 700, color: 'var(--slate)', marginBottom: 16 }}>
                Shipping details
              </h2>
              <div className="co-grid">
                <div style={{ gridColumn: '1/-1' }}>
                  <label style={label} htmlFor="co-name">Full name</label>
                  <input id="co-name" style={input} value={form.name} required onChange={e => setField('name', e.target.value)} />
                </div>
                <div>
                  <label style={label} htmlFor="co-phone">Phone</label>
                  <input
                    id="co-phone"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel"
                    maxLength={13}
                    style={input}
                    value={form.phone}
                    onChange={e => setField('phone', digitsOnly(e.target.value))}
                    placeholder="09 1234 5678"
                  />
                </div>
                <div>
                  <label style={label} htmlFor="co-region">Region</label>
                  <select id="co-region" style={input} value={form.region} required onChange={e => setRegion(e.target.value)}>
                    <option value="">Select region</option>
                    {REGION_NAMES.map(region => <option key={region} value={region}>{region}</option>)}
                  </select>
                  <small style={{ display: 'block', marginTop: 6, color: 'var(--muted)', fontSize: 11, lineHeight: 1.5 }}>
                    {hasSavedAddress
                      ? `Saved delivery address: ${form.region}${form.province ? ` / ${form.province}` : ''}. Confirm these details for this order.`
                      : 'Choose the region where this order will be delivered.'}
                  </small>
                </div>
                <div>
                  <label style={label} htmlFor="co-province">Province</label>
                  <select id="co-province" style={input} value={form.province} required onChange={e => setField('province', e.target.value)}>
                    <option value="">Select province</option>
                    {availableProvinces.map(province => <option key={province} value={province}>{province}</option>)}
                  </select>
                  <small style={{ display: 'block', marginTop: 6, color: 'var(--muted)', fontSize: 11, lineHeight: 1.5 }}>
                    Province choices depend on the region selected above.
                  </small>
                </div>
                <div>
                  <label style={label} htmlFor="co-city">City / Municipality</label>
                  <input id="co-city" style={input} value={form.city} required onChange={e => setField('city', e.target.value)} />
                </div>
                <div>
                  <label style={label} htmlFor="co-brgy">Barangay</label>
                  <input id="co-brgy" style={input} value={form.barangay} onChange={e => setField('barangay', e.target.value)} />
                </div>
                <div>
                  <label style={label} htmlFor="co-postal">Postal code</label>
                  <input id="co-postal" style={input} value={form.postalCode} required onChange={e => setField('postalCode', e.target.value)} />
                </div>
                <div>
                  <label style={label} htmlFor="co-house">House / Unit no.</label>
                  <input id="co-house" style={input} value={form.houseNo} maxLength={20} onChange={e => setField('houseNo', e.target.value)} placeholder="e.g. 12A, Unit 4" />
                </div>
                <div>
                  <label style={label} htmlFor="co-address">Street address</label>
                  <input id="co-address" style={input} value={form.address} required maxLength={110} onChange={e => setField('address', e.target.value)} placeholder="Street / road name" />
                </div>
                <div>
                  <label style={label} htmlFor="co-subdivision">Subdivision / Village</label>
                  <input id="co-subdivision" style={input} value={form.subdivision} maxLength={50} onChange={e => setField('subdivision', e.target.value)} placeholder="Optional" />
                </div>
                <div>
                  <label style={label} htmlFor="co-landmark">Landmark</label>
                  <input id="co-landmark" style={input} value={form.landmark} maxLength={50} onChange={e => setField('landmark', e.target.value)} placeholder="e.g. near barangay hall" />
                </div>
              </div>
            </section>

            <section className="checkout-section" style={{ background: '#fff', border: '1px solid #f0eade', borderRadius: 16 }}>
              <h2 style={{ fontFamily: "'Montserrat', sans-serif", fontSize: 18, fontWeight: 700, color: 'var(--slate)', marginBottom: 16 }}>
                Payment method
              </h2>
              <div style={{ display: 'grid', gap: 10 }}>
                {PAYMENTS.map(p => (
                  <label
                    key={p.key}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px',
                      border: form.paymentMethod === p.key ? '2px solid var(--orange)' : '1px solid #f0eade',
                      background: form.paymentMethod === p.key ? 'var(--orange-l)' : '#fff',
                      borderRadius: 12, cursor: 'pointer',
                    }}
                  >
                    <input
                      type="radio"
                      name="payment"
                      value={p.key}
                      checked={form.paymentMethod === p.key}
                      onChange={() => setField('paymentMethod', p.key)}
                    />
                    <span>
                      <span style={{ fontWeight: 700, color: 'var(--slate)', display: 'block' }}>{p.label}</span>
                      <span style={{ fontSize: 12, color: 'var(--muted)' }}>{p.hint}</span>
                    </span>
                  </label>
                ))}
              </div>
            </section>
          </div>

          <aside className="checkout-aside checkout-section" style={{ background: '#fff', border: '1px solid #f0eade', borderRadius: 16 }}>
            <h2 style={{ fontFamily: "'Montserrat', sans-serif", fontSize: 20, fontWeight: 700, color: 'var(--slate)', marginBottom: 16 }}>
              Order Summary
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16, maxHeight: 260, overflow: 'auto' }}>
              {items.map(item => (
                <div key={item.cart_item_id} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 13 }}>
                  <span style={{ color: 'var(--slate-d)' }}>{item.product_name} × {item.quantity}</span>
                  <span style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{peso(item.subtotal)}</span>
                </div>
              ))}
            </div>
            <div style={{ borderTop: '1px solid #f0eade', paddingTop: 14, marginBottom: 14 }}>
              <label htmlFor="co-voucher" style={label}>Voucher</label>
              <input
                id="co-voucher"
                type="search"
                style={{ ...input, minHeight: '2.4rem', padding: '.5rem .8rem', fontSize: 13 }}
                placeholder="Search your claimed vouchers"
                value={voucherSearch}
                onChange={e => setVoucherSearch(e.target.value)}
              />
              <div style={{ display: 'grid', gap: 8, marginTop: 10, maxHeight: 210, overflow: 'auto' }}>
                {claimedCoupons.length === 0 ? (
                  <p style={{ fontSize: 12, color: 'var(--muted)', margin: 0 }}>
                    No claimed vouchers yet.{' '}
                    <Link to="/vouchers" style={{ color: 'var(--orange)', fontWeight: 700, textDecoration: 'none' }}>Claim one</Link>{' '}
                    first.
                  </p>
                ) : voucherList.length === 0 ? (
                  <p style={{ fontSize: 12, color: 'var(--muted)', margin: 0 }}>
                    No claimed voucher matches “{voucherSearch.trim()}”.
                  </p>
                ) : voucherList.map(c => {
                  const eligible = subtotal >= Number(c.min_subtotal);
                  const active = selectedCoupon?.code === c.code;
                  return (
                    <button
                      key={c.code}
                      type="button"
                      disabled={!eligible}
                      onClick={() => setSelectedCoupon(active ? null : c)}
                      style={{
                        textAlign: 'left', padding: '10px 12px', borderRadius: 12,
                        border: active ? '2px solid var(--orange)' : '1px solid #f0eade',
                        background: active ? 'var(--orange-l)' : '#fff',
                        cursor: eligible ? 'pointer' : 'not-allowed',
                        opacity: eligible ? 1 : 0.6,
                        fontFamily: "'Montserrat', sans-serif",
                      }}
                    >
                      <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                        <strong style={{ fontSize: 13, color: 'var(--slate)' }}>{c.code}</strong>
                        <span style={{ fontSize: 11, fontWeight: 700, color: active ? 'var(--orange-d)' : 'var(--muted)' }}>
                          {active ? 'Applied' : eligible ? 'Apply' : `Spend ${peso(Number(c.min_subtotal) - subtotal)} more`}
                        </span>
                      </span>
                      <span style={{ display: 'block', fontSize: 11.5, color: 'var(--muted)', marginTop: 2 }}>
                        {couponLabel(c)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ borderTop: '1px solid #f0eade', paddingTop: 12, display: 'grid', gap: 8, fontSize: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--muted)' }}>Subtotal</span>
                <span style={{ fontWeight: 600, color: 'var(--slate)' }}>{peso(subtotal)}</span>
              </div>
              {discount > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--muted)' }}>Voucher {selectedCoupon.code}</span>
                  <span style={{ fontWeight: 600, color: '#2f8a68' }}>−{peso(discount)}</span>
                </div>
              )}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--muted)' }}>Shipping</span>
                  <span style={{ fontWeight: 600, color: 'var(--slate)' }}>
                    {!rate ? '—' : shippingFee > 0 ? peso(shippingFee) : 'Free'}
                  </span>
                </div>
                {shippingNote && (
                  <div style={{ fontSize: 11.5, color: 'var(--muted)', textAlign: 'right' }}>
                    {shippingNote}
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 10, marginBottom: 8, borderTop: '1px dashed #f0eade', fontSize: 16 }}>
                <span style={{ fontWeight: 700, color: 'var(--slate)' }}>Total</span>
                <span style={{ fontWeight: 800, color: 'var(--orange)' }}>{peso(orderTotal)}</span>
              </div>
            </div>
            <button type="submit" className="btn-primary" style={{ width: '100%' }} disabled={submitting}>
              {submitting ? 'Placing order…' : 'Place order'}
            </button>
          </aside>
        </form>
      </main>

      {submitting && (
        <div className="checkout-loading-overlay" role="status" aria-live="polite">
          <div className="checkout-loading-card">
            <span className="checkout-loading-spinner" aria-hidden="true" />
            <span>Processing your order…</span>
          </div>
        </div>
      )}

      {confirmOpen && (
        <div
          className="checkout-confirm-overlay"
          onClick={event => {
            if (event.target === event.currentTarget && !submitting) setConfirmOpen(false);
          }}
        >
          <section
            className="checkout-confirm-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="checkout-confirm-title"
            aria-describedby="checkout-confirm-description"
          >
            <span aria-hidden="true" className="checkout-confirm-icon">?</span>
            <h2 id="checkout-confirm-title">Confirm your checkout</h2>
            <p id="checkout-confirm-description">
              Are you sure you want to place this order for <strong>{peso(orderTotal)}</strong>?
            </p>
            <div className="checkout-confirm-actions">
              <button type="button" className="checkout-confirm-cancel" onClick={() => setConfirmOpen(false)} disabled={submitting}>
                Review order
              </button>
              <button type="button" className="btn-primary" onClick={confirmCheckout} disabled={submitting}>
                {submitting ? 'Placing order…' : 'Yes, place order'}
              </button>
            </div>
          </section>
        </div>
      )}

      <Footer />
    </>
  );
}
