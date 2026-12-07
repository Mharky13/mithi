import { formatPhilippineTime } from '../utils/philippineTime';
import { resolveMithiMediaUrl } from '../api/mithiMediaUrl';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import Navbar from '../components/shared/Navbar';
import Footer from '../components/shared/Footer';
import Toast from '../components/shared/Toast';
import { CustomerShipment } from '../components/shared/CustomerShipments';
import { independentShipments, shipmentStatus } from '../components/shared/customerShipmentData';
import { deliveryApi } from '../api/auth';

const STEPS = [
  { key: 'pending', label: 'Order Placed' },
  { key: 'to_ship', label: 'Preparing Order' },
  { key: 'shipped', label: 'Handed to Rider' },
  { key: 'out_for_delivery', label: 'Arriving Soon' },
  { key: 'delivered', label: 'Completed' },
];

const CANCELABLE = ['pending', 'to_ship'];
const TRACKABLE = ['to_ship', 'shipped', 'out_for_delivery'];
const GEO_CACHE_KEY = 'mithi_geo_cache_v1';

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

function shipmentCoordinates(delivery) {
  if (delivery?.lat == null || delivery?.lng == null) return null;
  const lat = Number(delivery.lat);
  const lon = Number(delivery.lng);
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180
    ? { lat, lon }
    : null;
}

function LiveRouteMap({ order, shipment }) {
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const [statusText, setStatusText] = useState('Locating route coordinates…');
  const [routeMeta, setRouteMeta] = useState(null);

  const originLabel = [order.origin?.city, order.origin?.province].filter(Boolean).join(', ') || 'Seller Origin';
  const destLabel = [order.ship_to?.barangay, order.ship_to?.city, order.ship_to?.province].filter(Boolean).join(', ') || 'Destination';

  const originQuery = [order.origin?.city, order.origin?.province, order.origin?.region].filter(Boolean).join(', ');
  const destQuery = [order.ship_to?.barangay, order.ship_to?.city, order.ship_to?.province].filter(Boolean).join(', ');
  const { lat, lng } = (shipment ?? order.delivery) ?? {};
  const shipmentId = shipment?.id;
  const hasGps = Boolean(shipmentCoordinates({ lat, lng }));

  useEffect(() => {
    let cancelled = false;

    async function renderLeafletMap() {
      setRouteMeta(null);
      const liveCoords = shipmentCoordinates({ lat, lng });
      const [oCoords, dCoords] = shipmentId != null ? [null, null] : await Promise.all([
        geocodePlace(originQuery && `${originQuery}, Philippines`),
        geocodePlace(destQuery && `${destQuery}, Philippines`),
      ]);

      if (cancelled || !mapContainerRef.current) return;

      if (!oCoords && !dCoords && !liveCoords) {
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

      const bounds = L.latLngBounds([]);
      if (road) {
        const line = L.polyline(road.latLngs, { color: '#ea580c', weight: 4, opacity: 0.85 }).addTo(map);
        bounds.extend(line.getBounds());
      }

      if (oCoords) {
        L.marker([oCoords.lat, oCoords.lon], { icon: createPinIcon('🏪', '#334155') })
          .addTo(map)
          .bindPopup('Seller origin');
        bounds.extend([oCoords.lat, oCoords.lon]);
      }

      if (dCoords) {
        L.marker([dCoords.lat, dCoords.lon], { icon: createPinIcon('🏠', '#2f8a68') })
          .addTo(map)
          .bindPopup('Delivery address');
        bounds.extend([dCoords.lat, dCoords.lon]);
      }

      if (liveCoords) {
        const riderPosition = [liveCoords.lat, liveCoords.lon];
        L.marker(riderPosition, { icon: createPinIcon('&#9679;', '#ea580c') })
          .addTo(map).bindPopup('Last reported rider location');
        bounds.extend(riderPosition);
      }
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
    }

    renderLeafletMap();

    return () => {
      cancelled = true;
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [originQuery, destQuery, shipmentId, lat, lng]);

  return (
    <div style={{ marginBottom: 16, borderRadius: 12, overflow: 'hidden', border: '1px solid #f0eade', background: '#fbf9f4' }}>
      <div style={{ padding: '10px 14px', fontSize: 12, fontWeight: 600, color: 'var(--slate-d)', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
        <span>
          {shipment ? shipment.store_name || "Shipment location" : (
            <><strong>{originLabel}</strong> &rarr; <strong>{destLabel}</strong></>
          )}
          {routeMeta && <span> &middot; ~{routeMeta.distanceKm} km</span>}
        </span>
        <span style={{ color: "var(--orange-d)", fontWeight: 700 }}>
          {hasGps ? "Last reported GPS location" : "Rider GPS unavailable"}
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
const dateFmt = v => formatPhilippineTime(v, { dateStyle: 'medium' });
const dateTimeFmt = v => formatPhilippineTime(v);

export default function DeliveryStatusPage() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [authRequired, setAuthRequired] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState({ message: '', type: 'info' });
  const [cancelOpenId, setCancelOpenId] = useState(null);
  const [cancellingId, setCancellingId] = useState(null);
  const [confirmingId, setConfirmingId] = useState(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [openMapIds, setOpenMapIds] = useState({});
  const prevStatusRef = useRef({});

  function loadOrders(isBackground = false) {
    return deliveryApi.list()
      .then(res => {
        const list = res.data || [];

        if (isBackground) {
          for (const ord of list) {
            const prev = prevStatusRef.current[ord.order_no];
            if (prev && prev !== ord.status) {
              if (ord.status === 'out_for_delivery') {
                setToast({ message: `Rider is arriving soon with order ${ord.order_no}!`, type: 'info' });
              } else if (ord.status === 'delivered') {
                setToast({ message: `Order ${ord.order_no} has been delivered!`, type: 'success' });
              } else {
                setToast({ message: `Order ${ord.order_no} updated to ${ord.status.replace(/_/g, ' ')}.`, type: 'info' });
              }
            }
          }
        }

        const nextStatuses = {};
        for (const ord of list) nextStatuses[ord.order_no] = ord.status;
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

  async function handleConfirmReceived(order, shipment) {
    setConfirmingId(shipment ? 'shipment-' + shipment.id : order.id);
    try {
      const json = await deliveryApi.confirmReceived(order.order_no, shipment?.id);
      await loadOrders();
      setToast({ message: json.message || 'Order marked as delivered!', type: 'success' });
    } catch (err) {
      if (err.status === 401) setAuthRequired(true);
      else setToast({ message: err.message, type: 'error' });
    } finally {
      setConfirmingId(null);
    }
  }

  async function handleCopy(text, label) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setToast({ message: label + ' copied!', type: 'success' });
    } catch {
      setToast({ message: 'Could not copy. You can select and copy the number manually.', type: 'error' });
    }
  }

  const currentIndex = status => {
    if (status === 'delivered') return 4;
    if (status === 'cancelled') return -1;
    const i = STEPS.findIndex(s => s.key === status);
    return i === -1 ? 0 : i;
  };

  const activeCount = orders.filter(o => !['delivered', 'cancelled'].includes(o.status)).length;
  const deliveredCount = orders.filter(o => o.status === 'delivered').length;
  const cancelledCount = orders.filter(o => o.status === 'cancelled').length;

  const q = searchQuery.trim().toLowerCase();
  const visibleOrders = orders.filter(order => {
    if (statusFilter === 'active' && ['delivered', 'cancelled'].includes(order.status)) return false;
    if (statusFilter === 'delivered' && order.status !== 'delivered') return false;
    if (statusFilter === 'cancelled' && order.status !== 'cancelled') return false;

    if (!q) return true;
    const matchOrderNo = order.order_no?.toLowerCase().includes(q);
    const matchTrack = order.delivery?.tracking_no?.toLowerCase().includes(q) ||
      independentShipments(order).some(shipment => shipment.tracking_no?.toLowerCase().includes(q));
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
          <h1 style={{ fontSize: 'clamp(24px,4vw,34px)', fontWeight: 900, color: 'var(--slate)', margin: 0 }}>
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
            const idx = currentIndex(order.status);
            const cancelled = order.status === 'cancelled';
            const mapOpen = !!openMapIds[order.id];
            const shipments = independentShipments(order);
            const hasShipments = shipments.length > 0;
            const supportsOrderActions = !hasShipments && (order.shipment_count ?? 0) < 2;
            const canTrackMap = !hasShipments && TRACKABLE.includes(order.status);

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
                      <span style={{ fontWeight: 800, fontSize: 17, color: 'var(--slate)' }}>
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
                        background: cancelled ? '#fde8e8' : order.status === 'delivered' ? '#e6f6ec' : 'var(--orange-l)',
                        color: cancelled ? '#c23b3b' : order.status === 'delivered' ? '#2f8a68' : 'var(--orange-d)',
                      }}
                    >
                      {cancelled ? 'Cancelled' : STEPS[idx]?.label || order.status}
                    </span>
                  </div>
                </div>

                {!hasShipments && !cancelled && (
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
                  {!hasShipments && (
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
                  )}

                  <div style={{ background: 'var(--cream)', borderRadius: 12, padding: 14 }}>
                    <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', marginBottom: 6 }}>Ship to</div>
                    <div style={{ fontSize: 13, color: 'var(--slate-d)' }}>
                      {[order.ship_to?.street, order.ship_to?.barangay, order.ship_to?.city, order.ship_to?.province, order.ship_to?.postal]
                        .filter(Boolean).join(', ')}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>{order.ship_to?.name} · {order.ship_to?.phone}</div>
                  </div>
                </div>

                {hasShipments && (
                  <div className="customer-shipments">
                    <h3>{shipments.length} {shipments.length === 1 ? 'shipment' : 'shipments'}</h3>
                    {shipments.map(shipment => {
                      const expanded = openMapIds[order.id] === shipment.id;
                      const detailsId = `tracking-${order.id}-${shipment.id}`;
                      return (
                        <CustomerShipment
                          key={shipment.id}
                          shipment={shipment}
                          onCopy={tracking => handleCopy(tracking, 'Tracking number')}
                        >
                          <button
                            type="button"
                            className="customer-shipment-details-button"
                            aria-expanded={expanded}
                            aria-controls={detailsId}
                            onClick={() => setOpenMapIds(current => ({ ...current, [order.id]: expanded ? null : shipment.id }))}
                          >
                            {expanded ? 'Hide tracking details' : 'View tracking details'}
                          </button>
                          {shipment.confirmed_at && <p>Receipt confirmed.</p>}
                          {shipment.status === 'delivered' && !shipment.confirmed_at && (
                            <button
                              type="button"
                              className="customer-shipment-details-button"
                              disabled={confirmingId != null}
                              onClick={() => handleConfirmReceived(order, shipment)}
                            >
                              {confirmingId === 'shipment-' + shipment.id ? 'Confirming…' : 'Confirm receipt'}
                            </button>
                          )}
                          <div id={detailsId} hidden={!expanded}>
                            {expanded && (
                              <>
                                {shipment.carrier && <p>Courier <strong>{shipment.carrier}</strong></p>}
                                <p>Pickup <strong>{shipment.pickup_address || 'Pickup address unavailable'}</strong></p>
                                <h4>Shipment history</h4>
                                {shipment.timeline?.length ? (
                                  <ol className="customer-shipment-history">
                                    {shipment.timeline.map((event, index) => (
                                      <li key={event.id ?? index}>
                                        <strong className="customer-shipment-status">{shipmentStatus(event.status)}</strong>
                                        {event.note && <span> &middot; {event.note}</span>}
                                        {event.created_at && <span> &middot; {dateTimeFmt(event.created_at)}</span>}
                                      </li>
                                    ))}
                                  </ol>
                                ) : <p>No shipment updates yet.</p>}
                                {shipmentCoordinates(shipment) ? (
                                  <>
                                    {shipment.location_updated_at && <p>GPS updated {dateTimeFmt(shipment.location_updated_at)}</p>}
                                    <LiveRouteMap key={shipment.id} order={order} shipment={shipment} />
                                  </>
                                ) : <p>Rider GPS is unavailable for this shipment.</p>}
                              </>
                            )}
                          </div>
                        </CustomerShipment>
                      );
                    })}
                  </div>
                )}

                <div style={{ fontSize: 13, color: 'var(--slate-d)' }}>
                  {!hasShipments && (order.items || []).map((it, i) => {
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
                          {resolveMithiMediaUrl(it.image_url) ? (
                            <img src={resolveMithiMediaUrl(it.image_url)} alt={it.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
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
                            {order.status === 'delivered' && it.product_id > 0 && (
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
                  <span>Order shipping: <strong style={{ color: 'var(--slate)' }}>{Number(order.shipping_fee) > 0 ? peso(order.shipping_fee) : 'Free'}</strong></span>
                  <span>Order total: <strong style={{ color: 'var(--orange-d)' }}>{peso(order.total)}</strong></span>
                </div>

                {!hasShipments && order.timeline?.length > 0 && (
                  <div style={{ marginTop: 14, fontSize: 12, color: 'var(--muted)' }}>
                    {order.timeline.map((t, i) => (
                      <div key={i} style={{ padding: '3px 0' }}>
                        <strong style={{ color: 'var(--slate)', textTransform: 'capitalize' }}>{t.status.replace(/_/g, ' ')}</strong>
                        {t.note ? ` — ${t.note}` : ''} · {dateTimeFmt(t.created_at)}
                      </div>
                    ))}
                  </div>
                )}

                {supportsOrderActions && order.status === 'out_for_delivery' && (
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

                {supportsOrderActions && CANCELABLE.includes(order.status) && (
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
