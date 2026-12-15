import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import Navbar from '../components/shared/Navbar';
import { authApi } from '../api/auth';

function formatSince(value) {
  if (!value) return '';
  const date = new Date(String(value).replace(' ', 'T') + 'Z');
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
}

function cloudinaryUrl(url, transformation = 'w_400,h_400,c_fill,g_face,q_auto,f_auto') {
  if (!url || typeof url !== 'string') return '';
  const marker = '/image/upload/';
  const idx = url.indexOf(marker);
  if (idx === -1 || !url.includes('res.cloudinary.com')) return url;
  return `${url.slice(0, idx + marker.length)}${transformation}/${url.slice(idx + marker.length)}`;
}

const TABS = [
  { key: 'home', label: 'Home', icon: 'home.svg' },
  { key: 'delivery', label: 'Delivery Status', icon: 'truck.svg', to: '/delivery-status' },
  { key: 'viewed', label: 'Last viewed', icon: 'view.svg', to: '/last-viewed' },
  { key: 'orders', label: 'Purchase History', icon: 'cart.svg', to: '/purchase-history' },
  { key: 'notifications', label: 'Notification', icon: 'notif.svg', to: '/notifications' },
  { key: 'settings', label: 'Settings', icon: 'settings.svg' },
];

function storedUser() {
  try {
    const saved = JSON.parse(localStorage.getItem('mithi_user') || '{}');
    return {
      id: saved.id ?? null,
      name: saved.name || 'My Account',
      email: saved.email || '',
      role: String(saved.role || 'customer').toLowerCase(),
      profile_image_url: saved.profile_image_url || '',
      phone: '',
      since: '',
    };
  } catch {
    return { id: null, name: 'My Account', email: '', role: 'customer', phone: '', since: '' };
  }
}

const PREFS_KEY = 'mithi_prefs';
const CENTRAL_LUZON = 'Region III (Central Luzon)';
const LEGACY_PROVINCE_REGIONS = ['Zambales', 'Bataan', 'Pampanga', 'Tarlac'];
const PREF_ITEMS = [
  { key: 'orderUpdates', label: 'Order & delivery updates', hint: 'Status changes, shipping, and delivery reminders.' },
  { key: 'deals', label: 'Deals & promos', hint: 'Flash sales and voucher drops from sellers.' },
  { key: 'reviewReplies', label: 'Review replies', hint: 'When a seller replies to your product review.' },
];

function normalizedAddressRegion(region) {
  return LEGACY_PROVINCE_REGIONS.includes(region) ? CENTRAL_LUZON : region;
}

function addressProvince(address) {
  return address?.province || (LEGACY_PROVINCE_REGIONS.includes(address?.region) ? address.region : '');
}

function readPrefs() {
  const defaults = { orderUpdates: true, deals: true, reviewReplies: false };
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    return saved && typeof saved === 'object' ? { ...defaults, ...saved } : defaults;
  } catch {
    return defaults;
  }
}

function Toggle({ on, onToggle, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onToggle}
      style={{
        width: 42, height: 24, borderRadius: 999, border: 0, padding: 0,
        background: on ? 'var(--orange)' : '#d0d5dd', position: 'relative',
        cursor: 'pointer', flex: '0 0 auto', transition: 'background .18s',
      }}
    >
      <span
        style={{
          position: 'absolute', top: 3, left: on ? 21 : 3, width: 18, height: 18,
          borderRadius: '50%', background: '#fff', transition: 'left .18s',
          boxShadow: '0 1px 2px rgba(0,0,0,.2)',
        }}
      />
    </button>
  );
}

function SettingsPanel({ user, nameInput, onNameChange, onSaveName, savingName, onLogout, onDelete, onNotify }) {
  const labelStyle = { display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--slate)', marginBottom: 6 };
  const inputStyle = {
    flex: '1 1 220px', minWidth: 0, minHeight: '2.75rem', padding: '.6rem .9rem',
    fontFamily: "'Montserrat', sans-serif", fontSize: 14, color: '#475467',
    background: '#fff', border: '1px solid #D0D5DD', borderRadius: 10,
    boxSizing: 'border-box',
  };
  const sectionTitle = {
    fontFamily: "'Montserrat', sans-serif", fontSize: 16, fontWeight: 700,
    color: 'var(--slate)', marginBottom: 4,
  };
  const [pwForm, setPwForm] = useState({ current: '', next: '', confirm: '' });
  const [pwSaving, setPwSaving] = useState(false);
  const [prefs, setPrefs] = useState(readPrefs);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [delPassword, setDelPassword] = useState('');
  const [delSaving, setDelSaving] = useState(false);

  function closeDelete() {
    setDeleteOpen(false);
    setDelPassword('');
  }

  async function handleDelete(e) {
    e.preventDefault();
    if (!delPassword) { onNotify('Enter your password to confirm.', 'error'); return; }
    setDelSaving(true);
    try {
      await onDelete(delPassword);
    } catch (err) {
      onNotify(err.message, 'error');
      setDelSaving(false);
    }
  }

  async function handlePassword(e) {
    e.preventDefault();
    if (!pwForm.current) { onNotify('Enter your current password.', 'error'); return; }
    if (pwForm.next.length < 8) { onNotify('New password must be at least 8 characters.', 'error'); return; }
    if (pwForm.next !== pwForm.confirm) { onNotify('New passwords do not match.', 'error'); return; }
    setPwSaving(true);
    try {
      await authApi.changePassword(pwForm.current, pwForm.next);
      setPwForm({ current: '', next: '', confirm: '' });
      onNotify('Password updated successfully', 'success');
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setPwSaving(false);
    }
  }

  function togglePref(key) {
    setPrefs(prev => {
      const next = { ...prev, [key]: !prev[key] };
      try { localStorage.setItem(PREFS_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
      return next;
    });
  }

  return (
    <section style={{ background: '#fff', borderRadius: 20, border: '1px solid #f0eade', padding: 'clamp(18px,4vw,32px)' }}>
      <h2 style={{ fontFamily: "'Montserrat', sans-serif", fontSize: 20, fontWeight: 700, color: 'var(--slate)', marginBottom: 16 }}>
        Account settings
      </h2>

      <form onSubmit={onSaveName} style={{ marginBottom: 22 }}>
        <label htmlFor="settings-name" style={labelStyle}>Display name</label>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input
            id="settings-name"
            type="text"
            value={nameInput}
            onChange={e => onNameChange(e.target.value)}
            style={inputStyle}
          />
          <button type="submit" className="buy" disabled={savingName} style={{ padding: '10px 20px' }}>
            {savingName ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>

      <div style={{ marginBottom: 6 }}>
        <label htmlFor="settings-email" style={labelStyle}>Email</label>
        <input id="settings-email" type="email" value={user.email} readOnly style={{ ...inputStyle, width: '100%', background: '#faf7ee' }} />
      </div>

      <hr style={{ border: 0, borderTop: '1px solid #f0eade', margin: '24px 0' }} />

      <form onSubmit={handlePassword}>
        <h3 style={sectionTitle}>Change password</h3>
        <p style={{ fontSize: 12, color: 'var(--muted)', margin: '0 0 14px' }}>
          Use at least 8 characters. You will stay logged in on this browser.
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(11rem,1fr))', gap: 12 }}>
          <div style={{ gridColumn: '1/-1' }}>
            <label htmlFor="pw-current" style={labelStyle}>Current password</label>
            <input
              id="pw-current"
              type="password"
              autoComplete="current-password"
              value={pwForm.current}
              onChange={e => setPwForm(f => ({ ...f, current: e.target.value }))}
              style={{ ...inputStyle, width: '100%' }}
            />
          </div>
          <div>
            <label htmlFor="pw-next" style={labelStyle}>New password</label>
            <input
              id="pw-next"
              type="password"
              autoComplete="new-password"
              value={pwForm.next}
              onChange={e => setPwForm(f => ({ ...f, next: e.target.value }))}
              style={{ ...inputStyle, width: '100%' }}
            />
          </div>
          <div>
            <label htmlFor="pw-confirm" style={labelStyle}>Confirm new password</label>
            <input
              id="pw-confirm"
              type="password"
              autoComplete="new-password"
              value={pwForm.confirm}
              onChange={e => setPwForm(f => ({ ...f, confirm: e.target.value }))}
              style={{ ...inputStyle, width: '100%' }}
            />
          </div>
        </div>
        <button type="submit" className="buy" disabled={pwSaving} style={{ padding: '10px 20px', marginTop: 14 }}>
          {pwSaving ? 'Updating…' : 'Update password'}
        </button>
      </form>

      <hr style={{ border: 0, borderTop: '1px solid #f0eade', margin: '24px 0' }} />

      <h3 style={sectionTitle}>Notifications</h3>
      <p style={{ fontSize: 12, color: 'var(--muted)', margin: '0 0 12px' }}>
        Choose which updates you want to hear about. Applies to this browser.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 6 }}>
        {PREF_ITEMS.map(item => (
          <div
            key={item.key}
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              gap: 12, padding: '10px 14px', background: '#fbf9f4',
              border: '1px solid #f0eade', borderRadius: 12,
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--slate-d)' }}>{item.label}</div>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>{item.hint}</div>
            </div>
            <Toggle on={prefs[item.key]} onToggle={() => togglePref(item.key)} label={item.label} />
          </div>
        ))}
      </div>

      <hr style={{ border: 0, borderTop: '1px solid #f0eade', margin: '24px 0' }} />

      <button
        type="button"
        onClick={onLogout}
        style={{ background: 'var(--slate)', color: '#fff', fontWeight: 700, fontSize: 14, padding: '10px 24px', borderRadius: 999 }}
      >
        Log out
      </button>
      <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 10 }}>
        Logging out clears the session on this browser. Your cart and orders stay saved to your account.
      </p>

      <hr style={{ border: 0, borderTop: '1px solid #f0eade', margin: '24px 0' }} />

      <h3 style={{ ...sectionTitle, color: '#B42318' }}>Delete account</h3>
      <p style={{ fontSize: 12, color: 'var(--muted)', margin: '0 0 12px' }}>
        Permanently removes your profile, cart, wishlist, saved addresses, and reviews. Past orders are
        kept anonymously for seller and tax records. This cannot be undone.
      </p>
      {!deleteOpen ? (
        <button
          type="button"
          onClick={() => setDeleteOpen(true)}
          style={{
            background: '#fff', border: '1px solid #E5484D', color: '#E5484D',
            fontWeight: 700, fontSize: 14, padding: '10px 24px',
            borderRadius: 999, cursor: 'pointer',
          }}
        >
          Delete account
        </button>
      ) : (
        <form
          onSubmit={handleDelete}
          style={{
            padding: 'clamp(14px,3vw,20px)', background: '#fbf9f4',
            border: '1px solid #f0eade', borderRadius: 14,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <span style={{ fontFamily: "'Montserrat', sans-serif", fontSize: 15, fontWeight: 700, color: '#B42318' }}>
              Confirm account deletion
            </span>
            <button
              type="button"
              onClick={closeDelete}
              aria-label="Cancel account deletion"
              style={{ background: 'none', border: 0, fontSize: 20, lineHeight: 1, color: 'var(--muted)', cursor: 'pointer' }}
            >
              ×
            </button>
          </div>
          <p style={{ fontSize: 12, color: 'var(--muted)', margin: '4px 0 14px' }}>
            Enter your password to permanently delete this account.
          </p>
          <label htmlFor="delete-password" style={labelStyle}>Password</label>
          <input
            id="delete-password"
            type="password"
            autoComplete="current-password"
            value={delPassword}
            onChange={e => setDelPassword(e.target.value)}
            style={{ ...inputStyle, width: '100%', maxWidth: 360 }}
          />
          <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
            <button
              type="submit"
              disabled={delSaving}
              style={{
                background: '#E5484D', color: '#fff', border: 0, fontWeight: 700,
                fontSize: 14, padding: '10px 24px', borderRadius: 999, cursor: 'pointer',
              }}
            >
              {delSaving ? 'Deleting…' : 'Yes, delete my account'}
            </button>
            <button
              type="button"
              onClick={closeDelete}
              style={{
                padding: '10px 20px', background: '#f0eade', border: 0, borderRadius: 999,
                fontSize: 14, fontWeight: 600, color: 'var(--slate)', cursor: 'pointer',
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

function VerifyProfilePanel({ form, onChange, onSubmit, onCancel, saving }) {
  const labelStyle = { display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--slate)', marginBottom: 6 };
  const inputStyle = {
    width: '100%', boxSizing: 'border-box', minHeight: '2.75rem', padding: '.6rem .9rem',
    fontFamily: "'Montserrat', sans-serif", fontSize: 14, color: '#475467',
    background: '#fff', border: '1px solid #D0D5DD', borderRadius: 10,
  };
  const fields = [
    { key: 'phone', label: 'Mobile number', placeholder: '09XXXXXXXXX', type: 'tel', full: true },
    { key: 'street', label: 'Street address', placeholder: 'House no., street', full: true },
    { key: 'barangay', label: 'Barangay' },
    { key: 'city', label: 'City / Municipality' },
    { key: 'province', label: 'Province' },
    { key: 'region', label: 'Region' },
    { key: 'postal_code', label: 'ZIP code' },
  ];
  return (
    <form
      onSubmit={onSubmit}
      style={{
        margin: '4px 0 24px',
        padding: 'clamp(14px,3vw,20px)',
        background: '#fbf9f4',
        border: '1px solid #f0eade',
        borderRadius: 14,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <h2 style={{ fontFamily: "'Montserrat', sans-serif", fontSize: 16, fontWeight: 700, color: 'var(--slate)' }}>
          Verify your profile
        </h2>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Close verification form"
          style={{ background: 'none', border: 0, fontSize: 20, lineHeight: 1, color: 'var(--muted)', cursor: 'pointer' }}
        >
          ×
        </button>
      </div>
      <p style={{ fontSize: 12, color: 'var(--muted)', margin: '4px 0 14px' }}>
        Confirm your mobile number and delivery address to get the ✓ Verified Profile badge.
      </p>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(9.5rem,1fr))', gap: 12 }}>
        {fields.map(f => (
          <div key={f.key} style={f.full ? { gridColumn: '1/-1' } : undefined}>
            <label htmlFor={`verify-${f.key}`} style={labelStyle}>{f.label}</label>
            <input
              id={`verify-${f.key}`}
              type={f.type || 'text'}
              inputMode={f.key === 'phone' || f.key === 'postal_code' ? 'numeric' : undefined}
              maxLength={f.key === 'phone' ? 13 : undefined}
              placeholder={f.placeholder}
              value={form[f.key]}
              onChange={e => onChange(f.key, f.key === 'phone' ? e.target.value.replace(/\D/g, '').slice(0, 13) : e.target.value)}
              style={inputStyle}
            />
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
        <button type="submit" className="buy" disabled={saving} style={{ padding: '10px 24px' }}>
          {saving ? 'Verifying…' : 'Verify Profile'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          style={{ padding: '10px 20px', background: '#f0eade', border: 0, borderRadius: 999, fontSize: 14, fontWeight: 600, color: 'var(--slate)', cursor: 'pointer' }}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

async function uploadPhotoToCloudinary(file) {
  const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME;
  const uploadPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET;
  const folder = import.meta.env.VITE_CLOUDINARY_PROFILE_FOLDER || 'mithi/customer-profile';

  if (!cloudName || !uploadPreset) {
    throw new Error('Missing VITE_CLOUDINARY_CLOUD_NAME or VITE_CLOUDINARY_UPLOAD_PRESET.');
  }

  const formData = new FormData();
  formData.append('file', file);
  formData.append('upload_preset', uploadPreset);
  if (folder) formData.append('folder', folder);

  const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
    method: 'POST',
    body: formData,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.secure_url) {
    throw new Error(data.error?.message || 'Could not upload photo to Cloudinary.');
  }

  return data.secure_url;
}

export default function CustomerProfilePage() {
  const navigate = useNavigate();
  const [user, setUser] = useState(storedUser);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const photoInputRef = useRef(null);
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState(user.name);
  const [savingName, setSavingName] = useState(false);
  const [activeTab, setActiveTab] = useState('home');
  const [toast, setToast] = useState({ message: '', type: 'info' });
  const [wishlist, setWishlist] = useState([]);
  const [removingWishlistId, setRemovingWishlistId] = useState(null);
  const [address, setAddress] = useState(null);
  const [verified, setVerified] = useState(false);
  const [profileReady, setProfileReady] = useState(false);
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [verifySaving, setVerifySaving] = useState(false);
  const [verifyForm, setVerifyForm] = useState({
    phone: '', street: '', barangay: '', city: '', province: '', region: '', postal_code: '',
  });

  useEffect(() => {
    let cancelled = false;
    authApi.profile()
      .then(res => {
        if (cancelled) return;
        const u = res.user || {};
        const savedAddress = res.address || null;
        setUser(prev => ({
          ...prev,
          id: u.id ?? prev.id,
          name: u.name || prev.name,
          email: u.email || prev.email,
          role: String(u.role || prev.role || 'customer').toLowerCase(),
          phone: u.phone || '',
          profile_image_url: u.profile_image_url || '',
          since: formatSince(u.created_at),
        }));
        if (u.name) setNameInput(u.name);
        setWishlist(Array.isArray(res.wishlist) ? res.wishlist : []);
        setAddress(savedAddress);
        setVerified(Boolean(res.verified));
        setVerifyForm({
          phone: (u.phone || '').replace(/\D/g, '').slice(0, 13),
          street: savedAddress?.street || '',
          barangay: savedAddress?.barangay || '',
          city: savedAddress?.city || '',
          province: addressProvince(savedAddress),
          region: normalizedAddressRegion(savedAddress?.region) || '',
          postal_code: savedAddress?.postal_code || '',
        });
        setProfileReady(true);
      })
      .catch(err => {
        if (!cancelled && err.status === 401) navigate('/login');
      });
    return () => { cancelled = true; };
  }, [navigate]);

  async function handlePhotoChange(event) {
    const photo = event.target.files?.[0];
    event.target.value = '';
    if (!photo || uploadingPhoto) return;

    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowedTypes.includes(photo.type)) {
      setToast({ message: 'Use a valid JPEG, PNG, or WebP photo.', type: 'error' });
      return;
    }
    if (photo.size <= 0 || photo.size > 5 * 1024 * 1024) {
      setToast({ message: 'The photo must be 5 MB or smaller.', type: 'error' });
      return;
    }

    setUploadingPhoto(true);
    try {
      const cloudUrl = await uploadPhotoToCloudinary(photo);

      let savedUrl = cloudUrl;
      if (typeof authApi.updateProfilePhoto === 'function') {
        const res = await authApi.updateProfilePhoto(cloudUrl);
        savedUrl = res?.user?.profile_image_url || res?.profile_image_url || cloudUrl;
      }

      const nextUser = { ...user, profile_image_url: savedUrl };
      setUser(nextUser);
      try {
        const saved = JSON.parse(localStorage.getItem('mithi_user') || '{}');
        localStorage.setItem('mithi_user', JSON.stringify({ ...saved, profile_image_url: savedUrl }));
      } catch { /* storage unavailable */ }
      window.dispatchEvent(new CustomEvent('mithi:profile', { detail: nextUser }));
      setToast({ message: 'Profile photo updated successfully.', type: 'success' });
    } catch (err) {
      setToast({ message: err.message || 'Could not upload the profile photo.', type: 'error' });
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function handleVerify(e) {
    e.preventDefault();
    setVerifySaving(true);
    try {
      const res = await authApi.verifyProfile(verifyForm);
      const u = res.user || {};
      setUser(prev => ({ ...prev, phone: u.phone || prev.phone }));
      setAddress(res.address || null);
      setVerified(Boolean(res.verified));
      setVerifyOpen(false);
      setToast({ message: 'Profile verified successfully', type: 'success' });
    } catch (err) {
      setToast({ message: err.message, type: 'error' });
    } finally {
      setVerifySaving(false);
    }
  }

  const handle = user.email ? `@${user.email.split('@')[0]}` : '';

  async function handleSaveName(e) {
    e.preventDefault();
    const name = nameInput.trim();
    if (!name || savingName) return;
    setSavingName(true);
    try {
      const res = await authApi.updateName(name);
      if (!res?.success) {
        if (res?.status === 401) navigate('/login');
        else setToast({ message: res?.message || 'Could not update name.', type: 'error' });
        return;
      }
      const savedName = res.user?.name || name;
      const nextUser = { ...user, name: savedName };
      setUser(nextUser);
      setNameInput(savedName);
      setEditingName(false);
      setToast({ message: 'Name updated successfully', type: 'success' });
      try {
        const saved = JSON.parse(localStorage.getItem('mithi_user') || '{}');
        localStorage.setItem('mithi_user', JSON.stringify({ ...saved, name: savedName }));
      } catch { /* storage unavailable */ }
      window.dispatchEvent(new CustomEvent('mithi:profile', { detail: nextUser }));
    } catch (err) {
      if (err.status === 401) navigate('/login');
      else setToast({ message: err.message || 'Could not update name.', type: 'error' });
    } finally {
      setSavingName(false);
    }
  }

  async function handleRemoveWishlist(item) {
    const productId = Number(item.product_id);
    if (!Number.isSafeInteger(productId) || productId <= 0 || removingWishlistId === productId) return;
    setRemovingWishlistId(productId);
    try {
      const res = await authApi.removeWishlist(productId);
      setWishlist(Array.isArray(res.wishlist)
        ? res.wishlist
        : current => current.filter(saved => Number(saved.product_id) !== productId));
      window.dispatchEvent(new CustomEvent('mithi:wishlist', {
        detail: { productId, saved: false },
      }));
      setToast({ message: 'Removed from your wishlist.', type: 'success' });
    } catch (error) {
      if (error.status === 401) navigate('/login');
      else setToast({ message: error.message || 'Could not remove this product.', type: 'error' });
    } finally {
      setRemovingWishlistId(null);
    }
  }

  async function handleLogout() {
    try { await authApi.logout(); } catch { /* clear the local session regardless */ }
    try { localStorage.removeItem('mithi_user'); } catch { /* ignore */ }
    navigate('/login');
  }

  async function handleDeleteAccount(password) {
    await authApi.deleteAccount(password);
    try { localStorage.removeItem('mithi_user'); } catch { /* ignore */ }
    try { localStorage.removeItem('mithi_pending_cart'); } catch { /* ignore */ }
    navigate('/login', { replace: true });
  }

  const avatarSrc = cloudinaryUrl(user.profile_image_url);

  return (
    <>
      <Navbar username={user.name} />

      <main className="profile-page">
        {toast.message && (
          <div
            role="status"
            style={{
              marginBottom: 14,
              padding: '10px 16px',
              borderRadius: 12,
              fontSize: 13,
              fontWeight: 600,
              background: toast.type === 'error' ? '#fef3f2' : toast.type === 'success' ? '#ecfdf3' : '#f8f5ed',
              color: toast.type === 'error' ? '#b42318' : toast.type === 'success' ? '#067647' : 'var(--slate-d)',
              border: `1px solid ${toast.type === 'error' ? '#fecdca' : toast.type === 'success' ? '#abefc6' : '#f0eade'}`,
            }}
          >
            {toast.message}
          </div>
        )}

        {/* Breadcrumbs */}
        <nav aria-label="Breadcrumb" style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 16 }}>
          <a href="/home" style={{ color: 'var(--slate)', textDecoration: 'none' }}>Home</a>
          <span style={{ margin: '0 8px' }}>&gt;</span>
          <span style={{ color: 'var(--slate-d)', fontWeight: 600 }}>My Account</span>
        </nav>

        <div className="profile-layout">
          {/* Main profile card */}
          {activeTab === 'settings' ? (
            <SettingsPanel
              user={user}
              nameInput={nameInput}
              onNameChange={setNameInput}
              onSaveName={handleSaveName}
              savingName={savingName}
              onLogout={handleLogout}
              onDelete={handleDeleteAccount}
              onNotify={(message, type = 'info') => setToast({ message, type })}
            />
          ) : (
          <section
            style={{
              background: '#fff',
              borderRadius: 20,
              overflow: 'hidden',
              border: '1px solid #f0eade',
            }}
          >
            {/* Cover */}
            <div className="profile-cover" />

            {/* Profile info */}
            <div style={{ padding: '0 clamp(16px,4vw,32px) 32px', marginTop: -40, position: 'relative' }}>
              {/* Avatar */}
              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                disabled={uploadingPhoto}
                aria-label={uploadingPhoto ? 'Uploading profile photo' : 'Change profile photo'}
                title={uploadingPhoto ? 'Uploading photo…' : 'Change profile photo'}
                style={{
                  width: 100,
                  height: 100,
                  borderRadius: '50%',
                  border: '4px solid #fff',
                  background: '#e9dfcc',
                  overflow: 'hidden',
                  display: 'grid',
                  placeItems: 'center',
                  fontSize: 36,
                  fontWeight: 700,
                  color: 'var(--orange)',
                  cursor: 'pointer',
                  marginBottom: 16,
                }}
              >
                {avatarSrc
                  ? <img src={avatarSrc} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  : user.name.charAt(0)}
              </button>
              <span style={{ display: 'block', color: 'var(--muted)', fontSize: 12, marginTop: -10, marginBottom: 16 }}>
                {uploadingPhoto ? 'Uploading photo…' : 'Click your photo to change it'}
              </span>
              <input
                ref={photoInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handlePhotoChange}
                aria-label="Upload a profile photo"
                style={{ display: 'none' }}
              />

              {/* Name + Edit */}
              <div style={{ marginBottom: 24 }}>
                {!editingName ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <h1 style={{ fontFamily: "'Montserrat', sans-serif", fontSize: 24, fontWeight: 700, color: 'var(--slate)' }}>
                      {user.name}
                    </h1>
                    <button
                      type="button"
                      onClick={() => setEditingName(true)}
                      style={{
                        background: 'var(--orange-l)',
                        color: 'var(--orange-d)',
                        border: 0,
                        padding: '4px 12px',
                        borderRadius: 999,
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      ✎ Edit
                    </button>
                  </div>
                ) : (
                  <form className="profile-name-form" onSubmit={handleSaveName} style={{ display: 'flex', gap: 8, maxWidth: 400 }}>
                    <input
                      type="text"
                      value={nameInput}
                      onChange={e => setNameInput(e.target.value)}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        padding: '8px 12px',
                        border: '1px solid #d0d5dd',
                        borderRadius: 8,
                        fontSize: 14,
                      }}
                      autoFocus
                    />
                    <button type="submit" className="buy" disabled={savingName} style={{ padding: '8px 16px', fontSize: 14 }}>
                      {savingName ? 'Saving…' : 'Save'}
                    </button>
                    <button
                      type="button"
                      onClick={() => { setEditingName(false); setNameInput(user.name); }}
                      style={{
                        padding: '8px 16px',
                        background: '#f0eade',
                        border: 0,
                        borderRadius: 999,
                        fontSize: 14,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Cancel
                    </button>
                  </form>
                )}

                {handle && <p style={{ color: 'var(--muted)', fontSize: 14, marginTop: 4 }}>{handle}</p>}
                {user.id != null && (
                  <p style={{ color: 'var(--muted)', fontSize: 13, marginTop: 2 }}>ID: {user.id}</p>
                )}

                {profileReady && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                    {verified ? (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          background: 'linear-gradient(135deg, #2FA36B, #1F7A4D)',
                          color: '#fff',
                          padding: '4px 12px',
                          borderRadius: 999,
                          fontSize: 12,
                          fontWeight: 700,
                        }}
                      >
                        ✓ Verified Profile
                      </span>
                    ) : (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          background: '#fdf0e2',
                          color: '#b45309',
                          padding: '4px 12px',
                          borderRadius: 999,
                          fontSize: 12,
                          fontWeight: 600,
                        }}
                      >
                        Unverified profile
                      </span>
                    )}
                    {!verifyOpen && (
                      <button
                        type="button"
                        onClick={() => setVerifyOpen(true)}
                        style={{
                          background: verified ? 'none' : 'var(--orange)',
                          border: verified ? '1px solid var(--orange)' : 0,
                          color: verified ? 'var(--orange)' : '#fff',
                          padding: '4px 12px',
                          borderRadius: 999,
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        {verified ? 'Update details' : 'Verify Profile'}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {verifyOpen && (
                <VerifyProfilePanel
                  form={verifyForm}
                  onChange={(key, value) => setVerifyForm(f => ({ ...f, [key]: value }))}
                  onSubmit={handleVerify}
                  onCancel={() => setVerifyOpen(false)}
                  saving={verifySaving}
                />
              )}

              {/* Info sections */}
              <div className="profile-cols">
                {/* Personal Info */}
                <div>
                  <h2 style={{ fontFamily: "'Montserrat', sans-serif", fontSize: 16, fontWeight: 700, color: 'var(--slate)', marginBottom: 12 }}>
                    Personal Information
                  </h2>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 14 }}>
                    <div>
                      <small style={{ display: 'block', color: 'var(--muted)', fontSize: 11, marginBottom: 2 }}>Customer since</small>
                      {user.since || '—'}
                    </div>
                    <div>
                      <small style={{ display: 'block', color: 'var(--muted)', fontSize: 11, marginBottom: 2 }}>Phone</small>
                      {user.phone || 'Not set'}
                    </div>
                    <div>
                      <small style={{ display: 'block', color: 'var(--muted)', fontSize: 11, marginBottom: 2 }}>Email</small>
                      {user.email || '—'}
                    </div>
                    {address && (
                      <div>
                        <small style={{ display: 'block', color: 'var(--muted)', fontSize: 11, marginBottom: 2 }}>Address</small>
                        {[address.house_no, address.street, address.subdivision, address.landmark, address.barangay, address.city, addressProvince(address)].filter(Boolean).join(', ')}
                        {address.postal_code ? ` ${address.postal_code}` : ''}
                      </div>
                    )}
                    {address && (
                      <div className="profile-mini">
                        <div>
                          <small style={{ display: 'block', color: 'var(--muted)', fontSize: 11, marginBottom: 2 }}>Region / Province</small>
                          {normalizedAddressRegion(address.region) || '—'}
                          {addressProvince(address) ? ` / ${addressProvince(address)}` : ''}
                        </div>
                        <div>
                          <small style={{ display: 'block', color: 'var(--muted)', fontSize: 11, marginBottom: 2 }}>City</small>
                          {address.city}
                        </div>
                        <div>
                          <small style={{ display: 'block', color: 'var(--muted)', fontSize: 11, marginBottom: 2 }}>Zip</small>
                          {address.postal_code || '—'}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Wishlist */}
                <div>
                  <h2 style={{ fontFamily: "'Montserrat', sans-serif", fontSize: 16, fontWeight: 700, color: 'var(--slate)', marginBottom: 12 }}>
                    ❤️ Wishlist ({wishlist.length})
                  </h2>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {wishlist.length === 0 ? (
                      <div style={{ padding: 10, background: '#f8f5ed', borderRadius: 10, fontSize: 13, color: 'var(--muted)' }}>
                        Nothing here yet — tap the ❤️ on a product to save it for later.
                      </div>
                    ) : wishlist.map(item => (
                      <div
                        key={item.id}
                        style={{
                          padding: 10,
                          background: '#f8f5ed',
                          borderRadius: 10,
                          fontSize: 13,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          flexWrap: 'wrap',
                          gap: 10,
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 600, color: 'var(--slate-d)' }}>{item.name}</div>
                          <div style={{ color: 'var(--orange)', fontWeight: 700, fontSize: 14, marginTop: 2 }}>
                            ₱{Number(item.price).toLocaleString('en-PH')}
                          </div>
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                          <button
                            type="button"
                            onClick={() => navigate(`/product/${item.product_id}`)}
                            style={{
                              border: '1px solid #eadfc9',
                              borderRadius: 999,
                              background: '#fff',
                              color: 'var(--slate-d)',
                              padding: '7px 12px',
                              fontSize: 12,
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            View product
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveWishlist(item)}
                            disabled={removingWishlistId === Number(item.product_id)}
                            style={{
                              border: '1px solid #f1c7c7',
                              borderRadius: 999,
                              background: '#fff',
                              color: '#b42318',
                              padding: '7px 12px',
                              fontSize: 12,
                              fontWeight: 600,
                              cursor: removingWishlistId === Number(item.product_id) ? 'wait' : 'pointer',
                            }}
                          >
                            {removingWishlistId === Number(item.product_id) ? 'Removing…' : 'Remove'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </section>
          )}

          {/* Sidebar */}
          <aside
            className="profile-aside"
            style={{
              background: '#fff',
              borderRadius: 16,
              border: '1px solid #f0eade',
              padding: 20,
            }}
          >
            <div
              role="tablist"
              style={{
                borderBottom: '2px solid #f0eade',
                display: 'flex',
                marginBottom: 16,
              }}
            >
              <button
                type="button"
                role="tab"
                aria-selected="true"
                style={{
                  flex: 1,
                  padding: '10px 0',
                  border: 0,
                  background: 'none',
                  fontFamily: "'Montserrat', sans-serif",
                  fontWeight: 600,
                  fontSize: 14,
                  color: 'var(--orange)',
                  borderBottom: '3px solid var(--orange)',
                  marginBottom: -2,
                  cursor: 'pointer',
                }}
              >
                My Account
              </button>
            </div>

            <nav style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {TABS.map(tab => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => {
                    if (tab.to) navigate(tab.to);
                    else setActiveTab(tab.key);
                  }}
                  style={{
                    padding: '10px 12px',
                    border: 0,
                    background: activeTab === tab.key ? 'var(--orange-l)' : 'none',
                    color: activeTab === tab.key ? 'var(--orange-d)' : 'var(--slate)',
                    borderRadius: 8,
                    textAlign: 'left',
                    fontFamily: "'Montserrat', sans-serif",
                    fontWeight: 500,
                    fontSize: 14,
                    cursor: 'pointer',
                    transition: 'background .2s',
                  }}
                >
                  {tab.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => navigate(user.role === 'seller' ? '/seller/dashboard' : '/seller/onboarding/shop')}
                style={{
                  marginTop: 8,
                  padding: '11px 12px',
                  border: 0,
                  background: 'var(--orange)',
                  color: '#fff',
                  borderRadius: 8,
                  textAlign: 'left',
                  fontFamily: "'Montserrat', sans-serif",
                  fontWeight: 600,
                  fontSize: 14,
                  cursor: 'pointer',
                  transition: 'background .2s',
                }}
              >
                {user.role === 'seller' ? 'Seller Dashboard' : 'Apply as Seller'}
              </button>
            </nav>
          </aside>
        </div>
      </main>
    </>
  );
}

export function WishlistPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [removingId, setRemovingId] = useState(null);
  const [toast, setToast] = useState({ message: '', type: 'info' });

  useEffect(() => {
    let cancelled = false;
    authApi.profile()
      .then(res => {
        if (!cancelled) setItems(Array.isArray(res.wishlist) ? res.wishlist : []);
      })
      .catch(error => {
        if (cancelled) return;
        if (error.status === 401) navigate('/login');
        else setToast({ message: error.message || 'Could not load your wishlist.', type: 'error' });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [navigate]);

  async function removeItem(item) {
    const productId = Number(item.product_id);
    if (!Number.isSafeInteger(productId) || productId <= 0 || removingId === productId) return;
    setRemovingId(productId);
    try {
      const res = await authApi.removeWishlist(productId);
      setItems(Array.isArray(res.wishlist)
        ? res.wishlist
        : current => current.filter(saved => Number(saved.product_id) !== productId));
      window.dispatchEvent(new CustomEvent('mithi:wishlist', {
        detail: { productId, saved: false },
      }));
      setToast({ message: 'Removed from your wishlist.', type: 'success' });
    } catch (error) {
      if (error.status === 401) navigate('/login');
      else setToast({ message: error.message || 'Could not remove this product.', type: 'error' });
    } finally {
      setRemovingId(null);
    }
  }

  return (
    <>
      <Navbar />
      <main style={{ maxWidth: 1200, margin: '40px auto', padding: '0 clamp(14px,3vw,40px) 48px' }}>
        <nav aria-label="Breadcrumb" style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 18 }}>
          <button type="button" onClick={() => navigate('/home')} style={{ border: 0, padding: 0, background: 'none', color: 'var(--slate)', cursor: 'pointer' }}>
            Home
          </button>
          <span style={{ margin: '0 8px' }}>&gt;</span>
          <span style={{ color: 'var(--slate-d)', fontWeight: 600 }}>Wishlist</span>
        </nav>

        <h1 style={{ fontFamily: "'Montserrat Alternates', sans-serif", fontSize: 'clamp(26px,4vw,36px)', fontWeight: 900, color: 'var(--slate)', marginBottom: 6 }}>
          ❤️ My Wishlist
        </h1>
        <p style={{ color: 'var(--muted)', fontSize: 14, marginBottom: 24 }}>
          Products you have saved to come back to later.
        </p>

        {loading ? (
          <div role="status" style={{ padding: 36, borderRadius: 16, background: '#fff', color: 'var(--muted)', textAlign: 'center' }}>
            Loading your wishlist…
          </div>
        ) : items.length === 0 ? (
          <section style={{ padding: '48px 24px', border: '1px solid #f0eade', borderRadius: 18, background: '#fff', textAlign: 'center' }}>
            <div style={{ fontSize: 42, marginBottom: 10 }}>♡</div>
            <h2 style={{ fontFamily: "'Montserrat', sans-serif", fontSize: 19, color: 'var(--slate)', marginBottom: 8 }}>
              Your wishlist is empty
            </h2>
            <p style={{ color: 'var(--muted)', fontSize: 13, marginBottom: 18 }}>
              Tap the heart on a product to save it here.
            </p>
            <button type="button" className="buy" onClick={() => navigate('/home')}>Browse products</button>
          </section>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 250px), 1fr))', gap: 14 }}>
            {items.map(item => (
              <article
                key={item.id}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  minWidth: 0,
                  padding: 18,
                  border: '1px solid #f0eade',
                  borderRadius: 16,
                  background: '#fff',
                  boxShadow: 'var(--shadow-sm)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 18 }}>
                  <span aria-hidden="true" style={{ display: 'grid', width: 42, height: 42, flex: '0 0 42px', placeItems: 'center', borderRadius: 12, background: 'var(--orange-l)', color: '#d83b48', fontSize: 22 }}>
                    ♥
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <h2 style={{ color: 'var(--slate-d)', font: "600 14px/1.4 'Montserrat', sans-serif", overflowWrap: 'anywhere' }}>
                      {item.name}
                    </h2>
                    <p style={{ color: 'var(--orange)', fontWeight: 800, marginTop: 6 }}>
                      ₱{Number(item.price).toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                    </p>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 'auto' }}>
                  <button
                    type="button"
                    onClick={() => navigate(`/product/${item.product_id}`)}
                    style={{
                      flex: 1, minHeight: 42, border: '1px solid #eadfc9', borderRadius: 999,
                      background: '#fff', color: 'var(--slate-d)', fontWeight: 600, cursor: 'pointer',
                    }}
                  >
                    View product
                  </button>
                  <button
                    type="button"
                    onClick={() => removeItem(item)}
                    disabled={removingId === Number(item.product_id)}
                    aria-label={`Remove ${item.name} from wishlist`}
                    style={{
                      minHeight: 42, padding: '0 14px', border: '1px solid #f1c7c7', borderRadius: 999,
                      background: '#fff', color: '#b42318', fontWeight: 600, cursor: 'pointer',
                    }}
                  >
                    {removingId === Number(item.product_id) ? 'Removing…' : 'Remove'}
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </main>
    </>
  );
}