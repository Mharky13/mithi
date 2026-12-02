import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Navbar from '../components/shared/Navbar';
import Footer from '../components/shared/Footer';
import Toast from '../components/shared/Toast';
import { cartApi } from '../api/auth';

function CartItem({ item, onUpdateQty, onRemove, onVariant, onToggleSelection, selected, busy }) {
  const [failed, setFailed] = useState(false);
  const variantLabel = [item.size, item.color].filter(Boolean).join(' · ');
  const options = Array.isArray(item.variants) ? item.variants : [];
  const peso = n => '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2 });
  return (
    <div
      className="cart-item"
      style={{
        padding: 16,
        background: '#fff',
        borderRadius: 12,
        border: '1px solid #f0eade',
      }}
    >
      {/* Image */}
      <div className="cart-item-img" style={{ background: '#f0eade', borderRadius: 10, display: 'grid', placeItems: 'center', overflow: 'hidden', fontSize: 11, color: '#8b969f', textAlign: 'center' }}>
        {item.image_url && !failed
          ? <img src={item.image_url} alt={item.product_name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} onError={() => setFailed(true)} />
          : item.product_name}
      </div>

      {/* Details */}
      <div className="cart-item-info">
        <div className="cart-item-title">
          <label className="cart-item-select">
            <input
              type="checkbox"
              checked={selected}
              onChange={() => onToggleSelection(item.cart_item_id)}
              aria-label={`Select ${item.product_name} for checkout`}
            />
          </label>
          <div className="cart-item-name" style={{ fontWeight: 600, fontSize: 15, color: 'var(--slate-d)', marginBottom: 4 }}>
            {item.product_name}
          </div>
        </div>
        {variantLabel && (
          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--orange-d)', marginBottom: 4 }}>
            {variantLabel}
          </div>
        )}
        {options.length > 0 && (
          <label style={{ display: 'block', marginBottom: 4 }}>
            <span style={{ display: 'block', fontSize: 10, letterSpacing: '.04em', textTransform: 'uppercase', color: 'var(--muted)', marginBottom: 2 }}>
              Variant
            </span>
            <select
              className="custom-input"
              value={item.variant_id ?? ''}
              onChange={e => onVariant(item.cart_item_id, Number(e.target.value), item.quantity)}
              disabled={busy}
              style={{ fontSize: 12, padding: '5px 8px', maxWidth: 230, cursor: 'pointer' }}
            >
              {item.variant_id == null && <option value="" disabled>Choose option</option>}
              {options.map(v => {
                const label = [v.size, v.color].filter(Boolean).join(' · ') || v.sku || 'Option';
                const soldOut = v.stock <= 0 && v.id !== item.variant_id;
                return (
                  <option key={v.id} value={v.id} disabled={soldOut}>
                    {label} — {peso(v.price)}{soldOut ? ' (out of stock)' : ''}
                  </option>
                );
              })}
            </select>
          </label>
        )}
        <div style={{ fontSize: 13, color: 'var(--muted)' }}>
          Stock: {item.stock} left
        </div>
      </div>

      {/* Qty */}
      <div className="cart-item-qty" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <button
          type="button"
          onClick={() => onUpdateQty(item.cart_item_id, item.quantity - 1)}
          disabled={item.quantity <= 1 || busy}
          style={{ width: 28, height: 28, border: '1px solid #d0d5dd', borderRadius: 6, background: '#fff', cursor: 'pointer', fontSize: 16, fontWeight: 600, color: 'var(--slate)' }}
        >
          −
        </button>
        <span style={{ minWidth: 32, textAlign: 'center', fontWeight: 600 }}>{item.quantity}</span>
        <button
          type="button"
          onClick={() => onUpdateQty(item.cart_item_id, item.quantity + 1)}
          disabled={item.quantity >= item.stock || busy}
          style={{ width: 28, height: 28, border: '1px solid #d0d5dd', borderRadius: 6, background: '#fff', cursor: 'pointer', fontSize: 16, fontWeight: 600, color: 'var(--slate)' }}
        >
          +
        </button>
      </div>

      {/* Price + Remove */}
      <div className="cart-item-price" style={{ textAlign: 'right' }}>
        <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--orange)', marginBottom: 4 }}>
          ₱{item.subtotal.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
        </div>
        <button
          type="button"
          onClick={() => onRemove(item.cart_item_id)}
          disabled={busy}
          style={{ background: 'none', border: 0, color: '#E5484D', fontSize: 12, fontWeight: 600, cursor: 'pointer', textDecoration: 'underline' }}
        >
          Remove
        </button>
      </div>
    </div>
  );
}

function LoginRequired({ message }) {
  return (
    <main style={{ maxWidth: 900, margin: '60px auto', padding: '0 clamp(14px,3vw,40px)', textAlign: 'center' }}>
      <div style={{ fontSize: 48, marginBottom: 16 }}>🔒</div>
      <h1 style={{ fontFamily: "'Montserrat', sans-serif", fontSize: 24, fontWeight: 700, color: 'var(--slate)', marginBottom: 8 }}>
        {message}
      </h1>
      <Link to="/login" className="buy" style={{ display: 'inline-block', textDecoration: 'none', marginTop: 12 }}>
        Go to Login
      </Link>
    </main>
  );
}

export default function CartPage() {
  const [items, setItems] = useState([]);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [authRequired, setAuthRequired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState({ message: '', type: 'info' });
  const navigate = useNavigate();

  useEffect(() => {
    let cancelled = false;
    cartApi.get()
      .then(res => {
        if (cancelled) return;
        const cartItems = res.data.items || [];
        setItems(cartItems);
        setSelectedIds(new Set(cartItems.map(item => Number(item.cart_item_id))));
      })
      .catch(err => {
        if (cancelled) return;
        if (err.status === 401) setAuthRequired(true);
        else setToast({ message: err.message, type: 'error' });
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  function applyCart(data) {
    const cartItems = data.items || [];
    setItems(cartItems);
    setSelectedIds(current => new Set(
      [...current].filter(id => cartItems.some(item => Number(item.cart_item_id) === id))
    ));
  }

  function toggleSelection(cartItemId) {
    const id = Number(cartItemId);
    setSelectedIds(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    setSelectedIds(current => items.every(item => current.has(Number(item.cart_item_id)))
      ? new Set()
      : new Set(items.map(item => Number(item.cart_item_id))));
  }

  function proceedToCheckout() {
    const cartItemIds = items
      .filter(item => selectedIds.has(Number(item.cart_item_id)))
      .map(item => Number(item.cart_item_id));
    if (cartItemIds.length === 0) {
      setToast({ message: 'Select at least one product to check out.', type: 'error' });
      return;
    }
    navigate('/checkout', { state: { cartItemIds } });
  }

  async function handleUpdateQty(cartItemId, newQty) {
    if (newQty < 1) return;
    setBusy(true);
    try {
      const res = await cartApi.update(cartItemId, newQty);
      applyCart(res.data);
    } catch (err) {
      setToast({ message: err.message, type: 'error' });
    } finally {
      setBusy(false);
    }
  }

  async function handleVariant(cartItemId, variantId, qty) {
    setBusy(true);
    try {
      const res = await cartApi.update(cartItemId, qty, variantId);
      applyCart(res.data);
      setToast({ message: 'Variant updated', type: 'success' });
    } catch (err) {
      setToast({ message: err.message, type: 'error' });
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove(cartItemId) {
    setBusy(true);
    try {
      const res = await cartApi.remove(cartItemId);
      applyCart(res.data);
      setToast({ message: 'Item removed from cart', type: 'info' });
    } catch (err) {
      setToast({ message: err.message, type: 'error' });
    } finally {
      setBusy(false);
    }
  }

  const selectedItems = items.filter(item => selectedIds.has(Number(item.cart_item_id)));
  const selectedTotal = selectedItems.reduce((sum, item) => sum + Number(item.subtotal || 0), 0);
  const allSelected = items.length > 0 && selectedItems.length === items.length;

  if (loading) {
    return (
      <>
        <Navbar />
        <main style={{ padding: 60, textAlign: 'center', color: 'var(--muted)' }}>Loading your cart…</main>
        <Footer />
      </>
    );
  }

  if (authRequired) {
    return (
      <>
        <Navbar />
        <LoginRequired message="Please log in to view your cart" />
        <Footer />
      </>
    );
  }

  if (items.length === 0) {
    return (
      <>
        <Navbar cartCount={0} />
        <main style={{ maxWidth: 900, margin: '60px auto', padding: '0 clamp(14px,3vw,40px)', textAlign: 'center' }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>🛒</div>
          <h1 style={{ fontFamily: "'Montserrat', sans-serif", fontSize: 24, fontWeight: 700, color: 'var(--slate)', marginBottom: 8 }}>
            Your cart is empty
          </h1>
          <p style={{ color: 'var(--muted)', marginBottom: 24 }}>Add some items to get started!</p>
          <Link to="/" className="buy" style={{ display: 'inline-block', textDecoration: 'none' }}>
            Continue Shopping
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

      <main className="cart-page" style={{ maxWidth: 1200, margin: '40px auto', padding: '0 clamp(14px,3vw,40px)' }}>
        <h1 style={{ fontFamily: "'Montserrat Alternates', sans-serif", fontSize: 'clamp(28px,4vw,36px)', fontWeight: 900, color: 'var(--slate)', marginBottom: 32 }}>
          Shopping Cart ({items.length})
        </h1>
        <div className="cart-select-all-row">
          <label className="cart-select-all">
            <input type="checkbox" checked={allSelected} onChange={toggleSelectAll} />
            <span>Select all products</span>
          </label>
          <span>{selectedItems.length} of {items.length} selected</span>
        </div>

        <div className="cart-layout">
          {/* Items */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {items.map(item => (
              <CartItem
                key={item.cart_item_id}
                item={item}
                onUpdateQty={handleUpdateQty}
                onRemove={handleRemove}
                onVariant={handleVariant}
                onToggleSelection={toggleSelection}
                selected={selectedIds.has(Number(item.cart_item_id))}
                busy={busy}
              />
            ))}
          </div>

          {/* Summary */}
          <div className="cart-summary" style={{ background: '#fff', border: '1px solid #f0eade', borderRadius: 16, padding: 24 }}>
            <h2 style={{ fontFamily: "'Montserrat', sans-serif", fontSize: 20, fontWeight: 700, color: 'var(--slate)', marginBottom: 16 }}>
              Order Summary
            </h2>
            <div className="cart-summary-breakdown" style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 16, paddingBottom: 16, borderBottom: '1px solid #f0eade' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}>
                <span style={{ color: 'var(--muted)' }}>Subtotal</span>
                <span style={{ fontWeight: 600, color: 'var(--slate)' }}>
                  ₱{selectedTotal.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}>
                <span style={{ color: 'var(--muted)' }}>Shipping</span>
                <span style={{ fontWeight: 600, color: 'var(--slate)' }}>Calculated at checkout</span>
              </div>
            </div>
            <div className="cart-summary-total" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 18, fontWeight: 700, marginBottom: 20 }}>
              <span style={{ color: 'var(--slate)' }}>Total</span>
              <span style={{ color: 'var(--orange)' }}>
                ₱{selectedTotal.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
              </span>
            </div>
            <button type="button" className="btn-primary" style={{ width: '100%' }} onClick={proceedToCheckout} disabled={selectedItems.length === 0}>
              Proceed to Checkout
            </button>
          </div>
        </div>
      </main>

      <Footer />
    </>
  );
}
