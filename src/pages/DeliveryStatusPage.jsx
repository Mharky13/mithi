import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import Navbar from '../components/shared/Navbar';
import Footer from '../components/shared/Footer';
import Toast from '../components/shared/Toast';
import { deliveryApi } from '../api/auth';

const STEPS = [
  { key: 'pending', label: 'Order Placed' },
  { key: 'to_ship', label: 'Preparing Order' },
  { key: 'shipped', label: 'Handed to Rider' },
  { key: 'out_for_delivery', label: 'Arriving Soon' },
  { key: 'delivered', label: 'Completed' },
];

const CANCELABLE = ['pending', 'processing', 'to_ship', 'approved'];
const TRACKABLE = ['processing', 'to_ship', 'approved', 'shipped', 'out_for_delivery'];
const GEO_CACHE_KEY = 'mithi_geo_cache_v1';

function normalizeCustomerStatus(rawStatus) {
  const s = String(rawStatus || '').toLowerCase().trim();
  if (s === 'processing' || s === 'approved' || s === 'preparing') return 'to_ship';
  if (s === 'in_transit') return 'shipped';
  if (s === 'not_approved' || s === 'rejected' || s === 'canceled') return 'cancelled';
  return s || 'pending';
}

function readAuthToken() {
  try {
    return (
      localStorage.getItem('mithi_auth_token') ||
      localStorage.getItem('mithi_token') ||
      localStorage.getItem('token') ||
      ''
    );
  } catch {
    return '';
  }
}

async function parseJsonSafely(res) {
  const text = await res.text();
  if (!text || !text.trim()) {
    throw new Error(`Server returned an empty response (HTTP ${res.status}).`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Invalid server response (HTTP ${res.status}): ${text.slice(0, 120)}`);
  }
}

function readGeoCache() {
  try {
    return JSON.parse(localStorage.getItem(GEO_CACHE_KEY) || '{}');
  } catch {
    return {};
  }
}

async function geocodePlace(placeQuery) {
  const clean = String(placeQuery || '').trim();
  if (!clean) return null;
  const cache = readGeoCache();
  const key = clean.toLowerCase();
  if (cache[key]) return cache[key];

  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=ph&q=${encodeURIComponent(clean)}`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const data = await res.json();
    if (!Array.isArray(data) || data.length === 0) return null;

    const coords = { lat: Number(data[0].lat), lon: Number(data[0].lon) };
    if (!Number.isFinite(coords.lat) || !Number.isFinite(coords.lon)) return null;
    try {
      cache[key] = coords;
      localStorage.setItem(GEO_CACHE_KEY, JSON.stringify(cache));
    } catch { /* ignore storage quota */ }
    return coords;
  } catch {
    return null;
  }
}

function createPinIcon(emoji, bgColor, pulse = false) {
  return L.divIcon({
    className: '',
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    popupAnchor: [0, -18],
    html: `
      <div style="
        width:34px;height:34px;border-radius:50%;
        background:${bgColor};color:#fff;
        display:grid;place-items:center;font-size:16px;
        border:3px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,0.25);
        ${pulse ? 'outline:4px solid rgba(234,88,12,0.28);' : ''}
      ">${emoji}</div>
    `,
  });
}

async function fetchRoadRoute(start, end) {
  if (!start || !end) return null;
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${start.lon},${start.lat};${end.lon},${end.lat}?overview=full&geometries=geojson`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    const coords = data?.routes?.[0]?.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length === 0) return null;
    return {
      latLngs: coords.map(([lon, lat]) => [lat, lon]),
      distanceKm: Math.round((data.routes[0].distance / 1000) * 10) / 10,
      durationMin: Math.round(data.routes[0].duration / 60),
    };
  } catch {
    return null;
  }
}

function LiveRouteMap({ order }) {
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const [statusText, setStatusText] = useState('Locating route coordinates…');
  const [routeMeta, setRouteMeta] = useState(null);

  const normalizedStatus = normalizeCustomerStatus(order.status);
  const originLabel = [order.origin?.city, order.origin?.province].filter(Boolean).join(', ') || 'Seller Origin';
  const destLabel = [order.ship_to?.barangay, order.ship_to?.city, order.ship_to?.province].filter(Boolean).join(', ') || 'Destination';

  const originQuery = [order.origin?.city, order.origin?.province, order.origin?.region, 'Philippines'].filter(Boolean).join(', ');
  const destQuery = [order.ship_to?.barangay, order.ship_to?.city, order.ship_to?.province, 'Philippines'].filter(Boolean).join(', ');

  const liveCoords =
    order.delivery?.lat != null && order.delivery?.lng != null
      ? { lat: Number(order.delivery.lat), lon: Number(order.delivery.lng) }
      : null;

  useEffect(() => {
    let cancelled = false;

    async function renderLeafletMap() {
      const [oCoords, dCoords] = await Promise.all([
        geocodePlace(originQuery || [order.origin?.province, 'Philippines'].filter(Boolean).join(', ')),
        geocodePlace(destQuery || [order.ship_to?.city, order.ship_to?.province, 'Philippines'].filter(Boolean).join(', ')),
      ]);

      if (cancelled || !mapContainerRef.current) return;

      const validLive =
        liveCoords && Number.isFinite(liveCoords.lat) && Number.isFinite(liveCoords.lon)
          ? liveCoords
          : null;
      const start = oCoords || dCoords || validLive;
      const end = dCoords || oCoords || validLive;
      if (!start || !end) {
        setStatusText('Map coordinates unavailable for this address.');
        return;
      }

      const road = oCoords && dCoords ? await fetchRoadRoute(oCoords, dCoords) : null;
      if (cancelled || !mapContainerRef.current) return;

      if (road) {
        setRouteMeta({ distanceKm: road.distanceKm, durationMin: road.durationMin });
      }
      setStatusText('');

      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }

      const map = L.map(mapContainerRef.current, {
        zoomControl: true,
        scrollWheelZoom: false,
      });
      mapInstanceRef.current = map;

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
      }).addTo(map);

      const linePoints = (road?.latLngs || [
        [start.lat, start.lon],
        [end.lat, end.lon],
      ]).filter(([lat, lon]) => Number.isFinite(lat) && Number.isFinite(lon));

      if (linePoints.length === 0) {
        setStatusText('Map coordinates unavailable for this address.');
        return;
      }

      const routeLine = L.polyline(linePoints, {
        color: '#ea580c',
        weight: 4,
        opacity: 0.85,
        dashArray: road ? undefined : '6, 8',
      }).addTo(map);

      if (oCoords) {
        L.marker([oCoords.lat, oCoords.lon], { icon: createPinIcon('🏪', '#334155') })
          .addTo(map)
          .bindPopup(`<strong>Seller Origin</strong><br/>${originLabel}`);
      }

      if (dCoords) {
        L.marker([dCoords.lat, dCoords.lon], { icon: createPinIcon('🏠', '#2f8a68') })
          .addTo(map)
          .bindPopup(`<strong>Delivery Address</strong><br/>${destLabel}`);
      }

      let riderPos;
      if (validLive) {
        riderPos = [validLive.lat, validLive.lon];
      } else {
        const progress = normalizedStatus === 'out_for_delivery' ? 0.85 : normalizedStatus === 'shipped' ? 0.5 : 0.1;
        const pointIdx = Math.min(linePoints.length - 1, Math.floor((linePoints.length - 1) * progress));
        riderPos = linePoints[pointIdx];
      }

      L.marker(riderPos, { icon: createPinIcon('🛵', '#ea580c', true) })
        .addTo(map)
        .bindPopup(
          `<strong>${order.delivery?.carrier || 'Assigned Courier'}</strong><br/>` +
          `${normalizedStatus === 'out_for_delivery' ? 'Arriving soon' : normalizedStatus === 'shipped' ? 'In transit' : 'Preparing at seller'}`
        );

      try {
        map.fitBounds(routeLine.getBounds(), { padding: [36, 36] });
      } catch {
        map.setView(riderPos, 13);
      }
    }

    renderLeafletMap();

    return () => {
      cancelled = true;
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [originQuery, destQuery, normalizedStatus, order.delivery?.lat, order.delivery?.lng, order.delivery?.carrier]);

  return (
    <div style={{ marginBottom: 16, borderRadius: 12, overflow: 'hidden', border: '1px solid #f0eade', background: '#fbf9f4' }}>
      <div style={{ padding: '10px 14px', fontSize: 12, fontWeight: 600, color: 'var(--slate-d)', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
        <span>
          🚚 <strong>{originLabel}</strong> → <strong>{destLabel}</strong>
          {routeMeta ? ` · ~${routeMeta.distanceKm} km` : ''}
        </span>
        <span style={{ color: 'var(--orange-d)', fontWeight: 700 }}>
          {liveCoords
            ? '● Live GPS Rider Pin'
            : normalizedStatus === 'out_for_delivery'
              ? 'Rider nearby — arriving soon'
              : normalizedStatus === 'shipped'
                ? 'In transit along route'
                : 'Seller preparing parcel'}
        </span>
      </div>
      <div style={{ position: 'relative', width: '100%', height: 260 }}>
        <div ref={mapContainerRef} style={{ width: '100%', height: '100%' }} />
        {statusText && (
          <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', background: '#fbf9f4', fontSize: 12.5, color: 'var(--muted)', zIndex: 500 }}>
            {statusText}
          </div>
        )}
      </div>
    </div>
  );
}

const peso = n => '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2 });
const dateFmt = v => (v ? new Date(v.replace(' ', 'T')).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : '—');
const dateTimeFmt = v => (v ? new Date(v.replace(' ', 'T')).toLocaleString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');

export default function DeliveryStatusPage() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [authRequired, setAuthRequired] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState({ message: '', type: 'info' });
  const [cancelOpenId, setCancelOpenId] = useState(null);
  const [cancellingId, setCancellingId] = useState(null);
  const [confirmingId, setConfirmingId] = useState(null);
  const [refundOpenId, setRefundOpenId] = useState(null);
  const [refundReason, setRefundReason] = useState('');
  const [refundFile, setRefundFile] = useState(null);
  const [refundPreviewUrl, setRefundPreviewUrl] = useState('');
  const [requestingRefundId, setRequestingRefundId] = useState(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [openMapIds, setOpenMapIds] = useState({});
  const prevStatusRef = useRef({});

  useEffect(() => {
    if (!refundFile) {
      setRefundPreviewUrl('');
      return undefined;
    }
    const objectUrl = URL.createObjectURL(refundFile);
    setRefundPreviewUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [refundFile]);

  function resetRefundForm() {
    setRefundOpenId(null);
    setRefundReason('');
    setRefundFile(null);
    setRefundPreviewUrl('');
  }

  function loadOrders(isBackground = false) {
    return deliveryApi.list()
      .then(res => {
        const list = res.data || [];

        if (isBackground) {
          for (const ord of list) {
            const curNorm = normalizeCustomerStatus(ord.status);
            const prevNorm = prevStatusRef.current[ord.order_no];
            if (prevNorm && prevNorm !== curNorm) {
              if (curNorm === 'out_for_delivery') {
                setToast({ message: `Rider is arriving soon with order ${ord.order_no}!`, type: 'info' });
              } else if (curNorm === 'delivered') {
                setToast({ message: `Order ${ord.order_no} has been delivered!`, type: 'success' });
              } else if (curNorm === 'cancelled') {
                setToast({ message: `Order ${ord.order_no} status updated to cancelled / not approved.`, type: 'info' });
              } else {
                setToast({ message: `Order ${ord.order_no} updated to ${curNorm.replace(/_/g, ' ')}.`, type: 'info' });
              }
            }
          }
        }

        const nextStatuses = {};
        for (const ord of list) nextStatuses[ord.order_no] = normalizeCustomerStatus(ord.status);
        prevStatusRef.current = nextStatuses;

        setOrders(list);
      })
      .catch(err => {
        if (!isBackground) {
          if (err.status === 401) setAuthRequired(true);
          else setError(err.message);
        }
      });
  }

  useEffect(() => {
    loadOrders(false).finally(() => setLoading(false));

    const timer = setInterval(() => {
      loadOrders(true);
    }, 3000);

    return () => clearInterval(timer);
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

  async function handleConfirmReceived(order) {
    setConfirmingId(order.id);
    try {
      const token = readAuthToken();
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch('/api/delivery_status.php', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          action: 'confirm_received',
          order_no: order.order_no,
          ...(token ? { auth_token: token } : {}),
        }),
      });
      const json = await parseJsonSafely(res);
      if (!res.ok || !json.success) {
        throw new Error(json.message || 'Could not confirm order receipt.');
      }
      await loadOrders();
      setToast({ message: json.message || 'Order marked as delivered!', type: 'success' });
    } catch (err) {
      setToast({ message: err.message, type: 'error' });
    } finally {
      setConfirmingId(null);
    }
  }

  async function handleRequestRefund(order) {
    const cleanReason = refundReason.trim();
    if (!cleanReason) {
      setToast({ message: 'Please enter a reason for your refund request.', type: 'error' });
      return;
    }

    setRequestingRefundId(order.id);
    try {
      const token = readAuthToken();
      const headers = {};
      if (token) headers.Authorization = `Bearer ${token}`;

      const formData = new FormData();
      formData.append('action', 'request_refund');
      formData.append('order_no', order.order_no);
      formData.append('reason', cleanReason);
      if (token) formData.append('auth_token', token);
      if (refundFile) formData.append('image', refundFile);

      const res = await fetch('/api/delivery_status.php', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: formData,
      });
      const json = await parseJsonSafely(res);
      if (!res.ok || !json.success) {
        if (res.status === 401) {
          setAuthRequired(true);
          return;
        }
        throw new Error(json.message || 'Could not submit refund request.');
      }
      await loadOrders();
      resetRefundForm();
      setToast({
        message: json.message || 'Refund request sent to the seller for approval.',
        type: 'success',
      });
    } catch (err) {
      setToast({ message: err.message, type: 'error' });
    } finally {
      setRequestingRefundId(null);
    }
  }

  function handleCopy(text, label) {
    if (!text) return;
    navigator.clipboard?.writeText(text)
      .then(() => setToast({ message: `${label} (${text}) copied!`, type: 'success' }))
      .catch(() => { });
  }

  const currentIndex = normStatus => {
    if (normStatus === 'delivered') return 4;
    if (normStatus === 'cancelled') return -1;
    const i = STEPS.findIndex(s => s.key === normStatus);
    return i === -1 ? 0 : i;
  };

  const activeCount = orders.filter(o => !['delivered', 'cancelled'].includes(normalizeCustomerStatus(o.status))).length;
  const deliveredCount = orders.filter(o => normalizeCustomerStatus(o.status) === 'delivered').length;
  const cancelledCount = orders.filter(o => normalizeCustomerStatus(o.status) === 'cancelled').length;

  const q = searchQuery.trim().toLowerCase();
  const visibleOrders = orders.filter(order => {
    const normStatus = normalizeCustomerStatus(order.status);
    if (statusFilter === 'active' && ['delivered', 'cancelled'].includes(normStatus)) return false;
    if (statusFilter === 'delivered' && normStatus !== 'delivered') return false;
    if (statusFilter === 'cancelled' && normStatus !== 'cancelled') return false;

    if (!q) return true;
    const matchOrderNo = order.order_no?.toLowerCase().includes(q);
    const matchTrack = order.delivery?.tracking_no?.toLowerCase().includes(q);
    const matchItem = (order.items || []).some(it => it.name?.toLowerCase().includes(q));
    return matchOrderNo || matchTrack || matchItem;
  });

  return (
    <>
      <Navbar />
      <Toast message={toast.message} type={toast.type} onClose={() => setToast({ message: '', type: 'info' })} />
      <main className="delivery-page">
        <nav aria-label="Breadcrumb" style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 14 }}>
          <Link to="/" style={{ color: 'var(--slate)', textDecoration: 'none' }}>Home</Link>
          <span style={{ margin: '0 8px' }}>&gt;</span>
          <span style={{ color: 'var(--slate-d)', fontWeight: 600 }}>Delivery Status</span>
        </nav>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 18 }}>
          <h1 style={{ fontFamily: "'Montserrat Alternates', sans-serif", fontSize: 'clamp(24px,4vw,34px)', fontWeight: 900, color: 'var(--slate)', margin: 0 }}>
            Delivery Status
          </h1>
          {orders.length > 0 && (
            <span style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>
              ● Live updates active
            </span>
          )}
        </div>

        {/* Status Filter Tabs & Search */}
        {!loading && !error && !authRequired && orders.length > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 20 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {[
                { key: 'all', label: `All (${orders.length})` },
                { key: 'active', label: `Active (${activeCount})` },
                { key: 'delivered', label: `Completed (${deliveredCount})` },
                { key: 'cancelled', label: `Cancelled (${cancelledCount})` },
              ].map(tab => {
                const active = statusFilter === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setStatusFilter(tab.key)}
                    style={{
                      padding: '7px 14px',
                      borderRadius: 999,
                      border: active ? '1.5px solid var(--orange)' : '1px solid #eadfc9',
                      background: active ? 'var(--orange-l)' : '#fff',
                      color: active ? 'var(--orange-d)' : 'var(--slate-d)',
                      fontSize: 12.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <input
              type="search"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search order #, tracking, or item…"
              className="custom-input"
              style={{ fontSize: 13, padding: '8px 14px', minWidth: 230, maxWidth: 300 }}
            />
          </div>
        )}

        {loading && <p style={{ color: 'var(--muted)' }}>Loading deliveries…</p>}
        {error && <p style={{ color: '#E5484D' }}>{error}</p>}

        {authRequired && (
          <div style={{ background: '#fff', border: '1px solid #f0eade', borderRadius: 16, padding: 32, textAlign: 'center' }}>
            <p style={{ color: 'var(--slate-d)', marginBottom: 14 }}>Please log in to see your deliveries.</p>
            <Link to="/login" style={{ fontWeight: 700, color: 'var(--orange-d)' }}>Go to Login</Link>
          </div>
        )}

        {!loading && !error && !authRequired && orders.length === 0 && (
          <div style={{ background: '#fff', border: '1px solid #f0eade', borderRadius: 16, padding: 32, textAlign: 'center' }}>
            <p style={{ color: 'var(--slate-d)', marginBottom: 14 }}>You have no deliveries yet.</p>
            <Link to="/" style={{ fontWeight: 700, color: 'var(--orange-d)' }}>Start shopping</Link>
          </div>
        )}

        {!loading && !error && !authRequired && orders.length > 0 && visibleOrders.length === 0 && (
          <div style={{ background: '#fff', border: '1px solid #f0eade', borderRadius: 16, padding: 28, textAlign: 'center' }}>
            <p style={{ color: 'var(--muted)', margin: 0 }}>No orders match the current filter.</p>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {visibleOrders.map(order => {
            const normStatus = normalizeCustomerStatus(order.status);
            const idx = currentIndex(normStatus);
            const cancelled = normStatus === 'cancelled';
            const mapOpen = !!openMapIds[order.id];
            const canTrackMap = TRACKABLE.includes(normStatus);
            const rawLower = String(order.status || '').toLowerCase();
            const badgeLabel = cancelled
              ? (['not_approved', 'rejected'].includes(rawLower) ? 'Not Approved' : 'Cancelled')
              : STEPS[idx]?.label || order.status;

            return (
              <div
                key={order.id}
                style={{
                  background: '#fff',
                  border: '1px solid #f0eade',
                  borderRadius: 16,
                  padding: 20,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 18 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontFamily: "'Montserrat', sans-serif", fontWeight: 800, fontSize: 17, color: 'var(--slate)' }}>
                        {order.order_no}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy(order.order_no, 'Order number')}
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: 6,
                          border: '1px solid #eadfc9',
                          background: '#fff',
                          color: 'var(--slate)',
                          cursor: 'pointer',
                        }}
                      >
                        Copy
                      </button>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                      Placed {dateFmt(order.created_at)} · {peso(order.total)} · Payment {order.payment_status}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    {canTrackMap && (
                      <button
                        type="button"
                        onClick={() => setOpenMapIds(prev => ({ ...prev, [order.id]: !prev[order.id] }))}
                        style={{
                          padding: '5px 12px',
                          borderRadius: 999,
                          fontSize: 12,
                          fontWeight: 700,
                          border: '1px solid var(--orange)',
                          background: mapOpen ? 'var(--orange)' : '#fff',
                          color: mapOpen ? '#fff' : 'var(--orange-d)',
                          cursor: 'pointer',
                        }}
                      >
                        {mapOpen ? 'Hide Route Map' : '📍 Track Route'}
                      </button>
                    )}
                    <span
                      style={{
                        alignSelf: 'flex-start',
                        padding: '5px 14px',
                        borderRadius: 999,
                        fontSize: 12,
                        fontWeight: 700,
                        background: cancelled ? '#fde8e8' : normStatus === 'delivered' ? '#e6f6ec' : 'var(--orange-l)',
                        color: cancelled ? '#c23b3b' : normStatus === 'delivered' ? '#2f8a68' : 'var(--orange-d)',
                      }}
                    >
                      {badgeLabel}
                    </span>
                  </div>
                </div>

                {!cancelled && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
                    {STEPS.map((step, i) => {
                      const done = i <= idx;
                      return (
                        <div
                          key={step.key}
                          style={{
                            flex: '1 1 110px',
                            fontSize: 12,
                            fontWeight: done ? 700 : 500,
                            color: done ? 'var(--orange-d)' : 'var(--muted)',
                            borderBottom: `3px solid ${done ? 'var(--orange)' : '#f0eade'}`,
                            paddingBottom: 6,
                          }}
                        >
                          {i + 1}. {step.label}
                        </div>
                      );
                    })}
                  </div>
                )}

                {mapOpen && canTrackMap && <LiveRouteMap order={order} />}

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 16, marginBottom: 16 }}>
                  <div style={{ background: 'var(--cream)', borderRadius: 12, padding: 14 }}>
                    <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', marginBottom: 6 }}>Courier</div>
                    <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--slate-d)' }}>{order.delivery?.carrier || 'Awaiting pickup'}</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
                      <span style={{ fontSize: 12, color: 'var(--muted)' }}>{order.delivery?.tracking_no || 'Tracking number pending'}</span>
                      {order.delivery?.tracking_no && (
                        <button
                          type="button"
                          onClick={() => handleCopy(order.delivery.tracking_no, 'Tracking number')}
                          style={{
                            fontSize: 10.5,
                            fontWeight: 700,
                            padding: '1px 6px',
                            borderRadius: 5,
                            border: '1px solid #e2d5be',
                            background: '#fff',
                            color: 'var(--slate)',
                            cursor: 'pointer',
                          }}
                        >
                          Copy
                        </button>
                      )}
                    </div>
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
                  {(order.items || []).map((it, i) => {
                    const variantText = [it.size, it.color].filter(Boolean).join(' · ');
                    return (
                      <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: i ? '1px dashed #f0eade' : 0 }}>
                        <div
                          style={{
                            width: 42,
                            height: 42,
                            borderRadius: 10,
                            background: '#f0eade',
                            overflow: 'hidden',
                            flex: 'none',
                            display: 'grid',
                            placeItems: 'center',
                            fontSize: 10,
                            color: 'var(--muted)',
                          }}
                        >
                          {it.image_url ? (
                            <img src={it.image_url} alt={it.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          ) : (
                            'Mithi'
                          )}
                        </div>

                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 600, color: 'var(--slate-d)', overflowWrap: 'anywhere' }}>
                            {it.name} <span style={{ color: 'var(--muted)', fontWeight: 500 }}>× {it.quantity}</span>
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                            {variantText ? `${variantText} · ` : ''}{it.store_name || 'Mithi Seller'}
                            {normStatus === 'delivered' && it.product_id > 0 && (
                              <>
                                {' · '}
                                <Link to={`/product/${it.product_id}`} style={{ color: 'var(--orange-d)', fontWeight: 600 }}>
                                  Buy again
                                </Link>
                              </>
                            )}
                          </div>
                        </div>

                        <strong style={{ whiteSpace: 'nowrap' }}>{peso(it.subtotal)}</strong>
                      </div>
                    );
                  })}
                </div>

                {/* Fee Breakdown */}
                <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid #f0eade', display: 'flex', justifyContent: 'flex-end', gap: 16, flexWrap: 'wrap', fontSize: 12, color: 'var(--muted)' }}>
                  <span>Subtotal: <strong style={{ color: 'var(--slate)' }}>{peso(order.subtotal ?? order.total)}</strong></span>
                  {Number(order.discount) > 0 && (
                    <span>Discount: <strong style={{ color: '#2f8a68' }}>−{peso(order.discount)}</strong></span>
                  )}
                  <span>Shipping: <strong style={{ color: 'var(--slate)' }}>{Number(order.shipping_fee) > 0 ? peso(order.shipping_fee) : 'Free'}</strong></span>
                  <span>Total: <strong style={{ color: 'var(--orange-d)' }}>{peso(order.total)}</strong></span>
                </div>

                {order.timeline?.length > 0 && (
                  <div style={{ marginTop: 14, fontSize: 12, color: 'var(--muted)' }}>
                    {order.timeline.map((t, i) => (
                      <div key={i} style={{ padding: '3px 0' }}>
                        <strong style={{ color: 'var(--slate)', textTransform: 'capitalize' }}>{t.status.replace(/_/g, ' ')}</strong>
                        {t.note ? ` — ${t.note}` : ''} · {dateTimeFmt(t.created_at)}
                      </div>
                    ))}
                  </div>
                )}

                {normStatus === 'out_for_delivery' && (
                  <div style={{ marginTop: 16, display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      disabled={confirmingId === order.id}
                      onClick={() => handleConfirmReceived(order)}
                      style={{
                        background: '#2f8a68',
                        color: '#fff',
                        border: 0,
                        fontWeight: 700,
                        fontSize: 13,
                        padding: '8px 18px',
                        borderRadius: 999,
                        cursor: 'pointer',
                      }}
                    >
                      {confirmingId === order.id ? 'Confirming…' : '✓ Order Received'}
                    </button>
                  </div>
                )}

                {normStatus === 'delivered' && (
                  <div style={{ marginTop: 16 }}>
                    {refundOpenId === order.id ? (
                      <div style={{ background: '#fbf9f4', border: '1px solid #f0eade', borderRadius: 12, padding: 14 }}>
                        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--slate-d)', marginBottom: 8 }}>
                          Request a refund ({peso(order.total)})
                        </div>
                        <input
                          type="text"
                          value={refundReason}
                          onChange={e => setRefundReason(e.target.value)}
                          placeholder="Reason for refund (e.g., damaged item, wrong variation)…"
                          maxLength={500}
                          className="custom-input"
                          style={{ width: '100%', fontSize: 13, padding: '8px 12px', marginBottom: 10 }}
                        />

                        <div style={{ marginBottom: 10 }}>
                          <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--slate-d)', marginBottom: 6 }}>
                            Attach photo proof (optional, max 5 MB)
                          </label>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp,image/gif"
                            onChange={e => setRefundFile(e.target.files?.[0] || null)}
                            style={{ fontSize: 12.5, color: 'var(--slate-d)' }}
                          />
                          {refundPreviewUrl && (
                            <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 10 }}>
                              <img
                                src={refundPreviewUrl}
                                alt="Refund proof preview"
                                style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 8, border: '1px solid #e2d5be' }}
                              />
                              <button
                                type="button"
                                onClick={() => setRefundFile(null)}
                                style={{
                                  fontSize: 11.5,
                                  fontWeight: 600,
                                  padding: '4px 10px',
                                  borderRadius: 999,
                                  border: '1px solid #e2d5be',
                                  background: '#fff',
                                  color: 'var(--slate)',
                                  cursor: 'pointer',
                                }}
                              >
                                Remove photo
                              </button>
                            </div>
                          )}
                        </div>

                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            disabled={requestingRefundId === order.id}
                            onClick={() => handleRequestRefund(order)}
                            style={{
                              background: 'var(--orange)',
                              color: '#fff',
                              border: 0,
                              fontWeight: 700,
                              fontSize: 13,
                              padding: '8px 18px',
                              borderRadius: 999,
                              cursor: 'pointer',
                            }}
                          >
                            {requestingRefundId === order.id ? 'Submitting…' : 'Submit Refund Request'}
                          </button>
                          <button
                            type="button"
                            onClick={resetRefundForm}
                            style={{
                              padding: '8px 18px',
                              background: '#f0eade',
                              border: 0,
                              borderRadius: 999,
                              fontSize: 13,
                              fontWeight: 600,
                              color: 'var(--slate)',
                              cursor: 'pointer',
                            }}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          onClick={() => {
                            setRefundOpenId(order.id);
                            setRefundReason('');
                            setRefundFile(null);
                            setRefundPreviewUrl('');
                          }}
                          style={{
                            background: '#fff',
                            border: '1px solid var(--orange)',
                            color: 'var(--orange-d)',
                            fontWeight: 700,
                            fontSize: 13,
                            padding: '8px 18px',
                            borderRadius: 999,
                            cursor: 'pointer',
                          }}
                        >
                          Request Refund
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {CANCELABLE.includes(rawLower) && (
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
              </div>
            );
          })}
        </div>
      </main>
      <Footer />
    </>
  );
}