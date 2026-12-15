import { useCallback, useEffect, useState } from 'react';
import SellerShell from '../components/SellerShell';
import { peso } from '../hooks/sellerData';
import { sellerApi } from '../../api/auth';

function manilaDate(offsetDays = 0) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const date = new Date(Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day) + offsetDays));
  return date.toISOString().slice(0, 10);
}

function displayDate(value) {
  if (!value) return '—';
  const date = new Date(`${String(value).replace(' ', 'T')}+08:00`);
  return Number.isNaN(date.getTime())
    ? String(value)
    : new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium' }).format(date);
}

function initialForm() {
  return {
    code: '', type: 'percent', value: '', min_subtotal: '0',
    start_date: manilaDate(), end_date: manilaDate(7), usage_limit: '',
  };
}

const statusLabel = (status) => ({
  active: 'Active', scheduled: 'Scheduled', paused: 'Paused', ended: 'Ended', used_up: 'Used up',
}[status] || 'Unavailable');

const statusClass = (status) => ({
  active: 'active', scheduled: 'pending', paused: 'cancelled', ended: 'cancelled', used_up: 'cancelled',
}[status] || 'pending');

function discountLabel(coupon) {
  const value = Number(coupon.value) || 0;
  return coupon.type === 'percent'
    ? `${value}% off`
    : `${peso(value)} off`;
}

export default function SellerVouchersPage() {
  const [form, setForm] = useState(initialForm);
  const [coupons, setCoupons] = useState([]);
  const [storeName, setStoreName] = useState('your shop');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadCoupons = useCallback(async () => {
    const { data } = await sellerApi.coupons();
    setCoupons(Array.isArray(data?.coupons) ? data.coupons : []);
    if (data?.store?.name) setStoreName(data.store.name);
  }, []);

  useEffect(() => {
    let cancelled = false;
    sellerApi.coupons()
      .then(({ data }) => {
        if (cancelled) return;
        setCoupons(Array.isArray(data?.coupons) ? data.coupons : []);
        if (data?.store?.name) setStoreName(data.store.name);
      })
      .catch((loadError) => { if (!cancelled) setError(loadError.message || 'Could not load your shop vouchers.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const updateField = (key, value) => {
    setError('');
    setNotice('');
    setForm((current) => ({ ...current, [key]: value }));
  };

  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await sellerApi.createCoupon({
        ...form,
        code: form.code.trim().toUpperCase(),
        value: Number(form.value),
        min_subtotal: Number(form.min_subtotal || 0),
      });
      await loadCoupons();
      setForm(initialForm());
      setNotice('Voucher created for your shop. Customers can now claim it from the vouchers page.');
    } catch (saveError) {
      setError(saveError.message || 'Could not create the voucher.');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (coupon) => {
    const activate = Number(coupon.is_active) !== 1;
    setBusyId(coupon.id);
    setError('');
    setNotice('');
    try {
      await sellerApi.setCouponActive(coupon.id, activate);
      await loadCoupons();
      setNotice(activate ? 'Voucher activated.' : 'Voucher paused. Customers can no longer use it.');
    } catch (updateError) {
      setError(updateError.message || 'Could not update this voucher.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <SellerShell>
      <section className="page-banner">
        <div>
          <h1>Shop Vouchers</h1>
          <p>Create discount codes for customers shopping at {storeName}.</p>
        </div>
        <span data-banner-mark></span>
      </section>

      <section className="panel" style={{ marginBottom: 20 }}>
        <h2>Create a voucher</h2>
        <p className="panel-desc">Each voucher is linked to {storeName}. It only discounts this shop’s items at checkout.</p>
        <form onSubmit={submit} style={{ display: 'grid', gap: 16, marginTop: 18 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))', gap: 14 }}>
            <label>
              <span style={fieldLabel}>Voucher code</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  className="control"
                  required
                  minLength={3}
                  maxLength={40}
                  pattern="[A-Za-z0-9][A-Za-z0-9_-]{2,39}"
                  value={form.code}
                  onChange={(event) => updateField('code', event.target.value.toUpperCase())}
                  placeholder="e.g. SHOP10"
                  autoComplete="off"
                />
                <button type="button" className="filter-tab" style={{ minWidth: 96, marginBottom: 0 }} onClick={() => updateField('code', `SHOP${Math.random().toString(36).slice(2, 8).toUpperCase()}`)}>
                  Generate
                </button>
              </div>
            </label>
            <label>
              <span style={fieldLabel}>Discount type</span>
              <select className="control" value={form.type} onChange={(event) => updateField('type', event.target.value)}>
                <option value="percent">Percentage</option>
                <option value="fixed">Fixed amount</option>
              </select>
            </label>
            <label>
              <span style={fieldLabel}>{form.type === 'percent' ? 'Discount (%)' : 'Discount (₱)'}</span>
              <input className="control" type="number" required min="0.01" max={form.type === 'percent' ? 100 : undefined} step="0.01" value={form.value} onChange={(event) => updateField('value', event.target.value)} placeholder={form.type === 'percent' ? '10' : '100'} />
            </label>
            <label>
              <span style={fieldLabel}>Minimum spend (₱)</span>
              <input className="control" type="number" min="0" step="0.01" value={form.min_subtotal} onChange={(event) => updateField('min_subtotal', event.target.value)} />
            </label>
            <label>
              <span style={fieldLabel}>Starts (Philippine time)</span>
              <input className="control" type="date" required value={form.start_date} onChange={(event) => updateField('start_date', event.target.value)} />
            </label>
            <label>
              <span style={fieldLabel}>Ends (Philippine time)</span>
              <input className="control" type="date" required min={form.start_date} value={form.end_date} onChange={(event) => updateField('end_date', event.target.value)} />
            </label>
            <label>
              <span style={fieldLabel}>Total uses (optional)</span>
              <input className="control" type="number" min="1" step="1" value={form.usage_limit} onChange={(event) => updateField('usage_limit', event.target.value)} placeholder="No limit" />
            </label>
          </div>
          {error && <p role="alert" style={messageStyle.error}>{error}</p>}
          {notice && <p role="status" style={messageStyle.success}>{notice}</p>}
          <div>
            <button type="submit" className="btn-pill" disabled={saving}>
              {saving ? 'Creating…' : 'Create shop voucher'}
            </button>
          </div>
        </form>
      </section>

      <section className="panel flex-col">
        <div style={{ marginBottom: 14 }}>
          <h2>Your vouchers</h2>
          <p className="panel-desc">Only vouchers belonging to {storeName} appear here.</p>
        </div>
        {loading ? (
          <p className="panel-desc" role="status">Loading your vouchers…</p>
        ) : coupons.length === 0 ? (
          <p className="table-empty">No shop vouchers yet. Create one above to offer a discount.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table min-820 compact">
              <thead>
                <tr><th>Code</th><th>Discount</th><th>Minimum spend</th><th>Uses</th><th>Valid dates</th><th>Status</th><th>Action</th></tr>
              </thead>
              <tbody>
                {coupons.map((coupon) => {
                  const canPause = Number(coupon.is_active) === 1 && !['ended', 'used_up'].includes(coupon.status);
                  const canActivate = Number(coupon.is_active) !== 1 && !['ended', 'used_up'].includes(coupon.status);
                  return (
                    <tr key={coupon.id}>
                      <td><strong>{coupon.code}</strong></td>
                      <td>{discountLabel(coupon)}</td>
                      <td>{peso(Number(coupon.min_subtotal) || 0)}</td>
                      <td>{Number(coupon.used_count) || 0}{coupon.usage_limit == null ? ' / ∞' : ` / ${coupon.usage_limit}`}</td>
                      <td>{displayDate(coupon.starts_at)} – {displayDate(coupon.ends_at)}</td>
                      <td><span className={`pill ${statusClass(coupon.status)}`}>{statusLabel(coupon.status)}</span></td>
                      <td>
                        {canPause || canActivate ? (
                          <button type="button" className="edit-btn" style={{ width: 90 }} disabled={busyId === coupon.id} onClick={() => toggleActive(coupon)}>
                            {busyId === coupon.id ? 'Saving…' : canPause ? 'Pause' : 'Activate'}
                          </button>
                        ) : <span style={{ color: 'var(--muted-foreground)' }}>—</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </SellerShell>
  );
}

const fieldLabel = { display: 'block', marginBottom: 6, color: 'var(--navy)', fontSize: 12, fontWeight: 700 };
const messageStyle = {
  error: { padding: '10px 12px', borderRadius: 8, background: 'var(--error-soft)', color: 'var(--destructive)', fontSize: 13 },
  success: { padding: '10px 12px', borderRadius: 8, background: 'var(--success-soft)', color: 'var(--success)', fontSize: 13 },
};
