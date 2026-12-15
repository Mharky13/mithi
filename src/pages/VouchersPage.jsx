import { useEffect, useState } from 'react';
import Navbar from '../components/shared/Navbar';
import Footer from '../components/shared/Footer';
import { checkoutApi } from '../api/auth';

// Fresh claims key: entries under the old "mithi_vouchers" key were leftover
// mock vouchers migrated to real coupon codes, so they are dropped once.
const CLAIM_KEY = 'mithi_claimed_vouchers';
const LEGACY_CLAIM_KEY = 'mithi_vouchers';

function readClaims() {
  try {
    localStorage.removeItem(LEGACY_CLAIM_KEY);
    const raw = JSON.parse(localStorage.getItem(CLAIM_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function saveClaims(codes) {
  try {
    localStorage.setItem(CLAIM_KEY, JSON.stringify(codes));
  } catch { /* private mode — keep it in memory */ }
}

const expFmt = v => (v ? new Date(String(v).replace(' ', 'T')).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : '—');

function couponDesc(c) {
  const min = Number(c.min_subtotal ?? c.min_spend ?? 0) || 0;
  const rawType = String(c.type ?? c.discount_type ?? 'fixed').toLowerCase();
  const val = Number(c.value ?? c.discount_value ?? c.amount ?? 0);
  const amount = rawType === 'percent' || rawType === 'percentage'
    ? `${val}% off`
    : `₱${val.toLocaleString('en-PH')} off`;
  return min > 0 ? `${amount} on orders over ₱${min.toLocaleString('en-PH')}` : `${amount} your order`;
}

function normalizeCoupon(c, idx = 0) {
  const code = String(c.code ?? c.coupon_code ?? '').trim();
  const minSubtotal = Number(c.min_subtotal ?? c.min_spend ?? 0) || 0;
  return {
    ...c,
    id: Number(c.id) || idx + 1,
    code,
    min_subtotal: minSubtotal,
    ends_at: c.ends_at ?? c.expires_at ?? c.valid_until ?? null,
  };
}

function toVoucher(c) {
  return {
    id: Number(c.id),
    code: c.code,
    desc: couponDesc(c),
    exp: expFmt(c.ends_at),
    min: Number(c.min_subtotal) > 0 ? Number(c.min_subtotal) : null,
    store_name: c.store_name || null,
  };
}

function VoucherCard({ voucher, onClaim }) {
  return (
    <div
      className="bg-white rounded-2xl p-6 shadow-sm hover:shadow-md transition-shadow"
      style={{ border: '1px solid #f0eade', minWidth: 0 }}
    >
      <div className="flex items-start justify-between gap-3 mb-3">
        <div
          className="text-xl sm:text-2xl font-bold font-montserrat min-w-0 flex-1 break-words"
          style={{ color: 'var(--orange)', overflowWrap: 'anywhere' }}
        >
          {voucher.code}
        </div>
        {!voucher.claimed && (
          <button
            type="button"
            onClick={() => onClaim(voucher.id)}
            className="btn-outline text-sm px-4 py-1.5 shrink-0"
            style={{ borderColor: 'var(--orange)', color: 'var(--orange)' }}
          >
            Claim
          </button>
        )}
      </div>
      <p className="text-sm mb-2" style={{ color: 'var(--slate-d)' }}>
        {voucher.desc}
      </p>
      {voucher.store_name && (
        <p className="text-xs mb-2" style={{ color: 'var(--orange)', fontWeight: 600 }}>
          Shop: {voucher.store_name}
        </p>
      )}
      <p className="text-xs" style={{ color: 'var(--muted)' }}>
        {voucher.spent ? `Used ${voucher.usedAt}` : `Valid until ${voucher.exp}`}
      </p>
      {voucher.spent && (
        <p className="text-xs mt-1" style={{ color: '#2f8a68', fontWeight: 600 }}>
          Saved ₱{voucher.saved.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
        </p>
      )}
      {!voucher.spent && voucher.min && (
        <p className="text-xs mt-1" style={{ color: 'var(--muted)' }}>
          Min. spend: ₱{voucher.min}
        </p>
      )}
    </div>
  );
}

export default function VouchersPage() {
  const [activeTab, setActiveTab] = useState('available');
  const [catalog, setCatalog] = useState([]);
  const [claims, setClaims] = useState(readClaims);
  const [redeemed, setRedeemed] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    checkoutApi.vouchers()
      .then(res => {
        if (cancelled) return;
        const payload = res?.data ?? res ?? {};
        const rawCoupons = Array.isArray(payload.coupons)
          ? payload.coupons
          : Array.isArray(payload.vouchers)
            ? payload.vouchers
            : [];
        const normalized = rawCoupons
          .map((c, i) => normalizeCoupon(c, i))
          .filter(c => c.code !== '');
        setCatalog(normalized);
        setRedeemed(Array.isArray(payload.redeemed) ? payload.redeemed : []);
      })
      .catch(err => { if (!cancelled) setError(err.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  function handleClaim(id) {
    const coupon = catalog.find(c => Number(c.id) === id);
    if (!coupon || claims.includes(coupon.code)) return;
    const next = [...claims, coupon.code];
    setClaims(next);
    saveClaims(next);
  }

  const usedCodes = new Set(redeemed.map(r => r.code));
  const vouchers = {
    available: catalog.filter(c => !claims.includes(c.code) && !usedCodes.has(c.code)).map(toVoucher),
    claimed: catalog.filter(c => claims.includes(c.code) && !usedCodes.has(c.code)).map(c => ({ ...toVoucher(c), claimed: true })),
    spent: redeemed.map(r => ({
      id: `used-${r.code}-${r.used_at}`,
      code: r.code,
      desc: couponDesc(r),
      exp: expFmt(r.ends_at),
      min: Number(r.min_subtotal) > 0 ? Number(r.min_subtotal) : null,
      store_name: r.store_name || null,
      claimed: true,
      spent: true,
      usedAt: expFmt(r.used_at),
      saved: Number(r.discount_amount) || 0,
    })),
  };
  const current = vouchers[activeTab] || [];

  return (
    <>
      <Navbar />
      <main className="voucher-page" style={{ maxWidth: 1600, margin: '0 auto', padding: '40px clamp(14px,3vw,40px) 60px' }}>
        {/* Hero */}
        <section style={{ textAlign: 'center', marginBottom: 40 }}>
          <h1 style={{ fontFamily: "'Montserrat Alternates', sans-serif", fontSize: 'clamp(28px,4vw,40px)', fontWeight: 900, color: 'var(--slate)', marginBottom: 12 }}>
            Vouchers mo, Sis
          </h1>
          <p style={{ fontSize: 15, color: 'var(--muted)' }}>
            Claim discount coupons and enter promo codes to save big on your next order!
          </p>
        </section>

        {/* Tabs */}
        <div
          role="tablist"
          className="voucher-tabs"
          style={{ display: 'flex', gap: 8, marginBottom: 32, borderBottom: '2px solid #f0eade', paddingBottom: 0 }}
        >
          {['available', 'claimed', 'spent'].map(tab => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={activeTab === tab}
              onClick={() => setActiveTab(tab)}
              style={{
                padding: '10px 20px',
                border: 0,
                background: 'none',
                fontFamily: "'Montserrat', sans-serif",
                fontWeight: 600,
                fontSize: 14,
                color: activeTab === tab ? 'var(--orange)' : 'var(--muted)',
                borderBottom: activeTab === tab ? '3px solid var(--orange)' : '3px solid transparent',
                marginBottom: -2,
                cursor: 'pointer',
                transition: 'color .2s',
              }}
            >
              {tab.charAt(0).toUpperCase() + tab.slice(1)} ({vouchers[tab].length})
            </button>
          ))}
        </div>

        {loading && <p style={{ color: 'var(--muted)', marginBottom: 16 }}>Loading vouchers…</p>}
        {error && <p style={{ color: '#E5484D', marginBottom: 16 }}>{error}</p>}

        {/* Grid */}
        <section
          aria-live="polite"
          style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 16 }}
        >
          {!loading && current.length === 0 ? (
            <p style={{ gridColumn: '1/-1', textAlign: 'center', padding: 40, color: 'var(--muted)' }}>
              No vouchers in this category yet.
            </p>
          ) : (
            current.map(v => <VoucherCard key={v.id} voucher={v} onClaim={handleClaim} />)
          )}
        </section>
      </main>
      <Footer />
    </>
  );
}
