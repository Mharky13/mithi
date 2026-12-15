import { useCallback, useEffect, useMemo, useState } from 'react';
import SellerShell from '../components/SellerShell';
import Icon from '../components/Icon';
import { peso } from '../hooks/sellerData';
import { sellerApi } from '../../api/auth';

const FILTERS = ['All orders', 'Pending', 'Preparing', 'In delivery', 'Complete', 'Cancelled'];

function orderCategory(status) {
  const value = String(status || '').toLowerCase().replaceAll(' ', '_');
  if (['cancelled', 'canceled', 'not_approved', 'rejected'].includes(value)) return 'Cancelled';
  if (['delivered', 'complete', 'completed'].includes(value)) return 'Complete';
  if (['shipped', 'in_transit', 'out_for_delivery'].includes(value)) return 'In delivery';
  if (['to_ship', 'preparing', 'approved', 'confirmed', 'processing'].includes(value)) return 'Preparing';
  return 'Pending';
}

function orderLabel(status) {
  const value = String(status || '').toLowerCase().replaceAll(' ', '_');
  if (['not_approved', 'rejected'].includes(value)) return 'Not approved';
  if (['cancelled', 'canceled'].includes(value)) return 'Cancelled';
  return orderCategory(value);
}

function pillClass(category) {
  if (category === 'Complete') return 'complete';
  if (category === 'Cancelled') return 'cancelled';
  if (category === 'Pending') return 'pending';
  return 'active';
}

function formatDate(value) {
  if (!value) return '—';
  const raw = String(value);
  const date = new Date(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw) ? raw : `${raw.replace(' ', 'T')}+08:00`);
  return Number.isNaN(date.getTime())
    ? raw
    : new Intl.DateTimeFormat('en-PH', {
      timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short',
    }).format(date);
}

function canSellerDecide(order) {
  const status = String(order.status || '').toLowerCase();
  const deliveryStatus = String(order.delivery_status || '').toLowerCase();
  const inProgress = ['preparing', 'shipped', 'in_transit', 'out_for_delivery', 'delivered'].includes(deliveryStatus)
    || ['to_ship', 'shipped', 'out_for_delivery', 'delivered'].includes(status);
  return !inProgress && status === 'pending';
}

export default function OrdersPage() {
  const [orders, setOrders] = useState([]);
  const [filter, setFilter] = useState('All orders');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyOrder, setBusyOrder] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const loadOrders = useCallback(async () => {
    const { data } = await sellerApi.orders();
    setOrders(Array.isArray(data?.items) ? data.items : []);
  }, []);

  useEffect(() => {
    let cancelled = false;
    sellerApi.orders()
      .then(({ data }) => {
        if (!cancelled) setOrders(Array.isArray(data?.items) ? data.items : []);
      })
      .catch((loadError) => {
        if (!cancelled) setError(loadError.message || 'Could not load orders.');
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const filteredOrders = useMemo(() => {
    const query = search.trim().toLowerCase();
    return orders.filter((order) => {
      const category = orderCategory(order.status);
      const matchesFilter = filter === 'All orders' || category === filter;
      const searchable = `${order.id || ''} ${order.buyer || ''} ${order.destination || ''}`.toLowerCase();
      return matchesFilter && (!query || searchable.includes(query));
    });
  }, [orders, filter, search]);

  const validOrders = orders.filter((order) => orderCategory(order.status) !== 'Cancelled');
  const validTotal = validOrders.reduce((sum, order) => sum + Number(order.total || 0), 0);

  const decideOrder = async (order, decision) => {
    const orderRef = String(order.order_no || order.id || '').trim();
    if (!orderRef || busyOrder) return;
    const approving = decision === 'approve';
    if (!approving && !window.confirm(`Decline order ${orderRef}? This will cancel the order.`)) return;

    setBusyOrder(orderRef);
    setError('');
    setMessage('');
    try {
      const response = await sellerApi.decideOrder(orderRef, decision);
      await loadOrders();
      const tracking = response.data?.tracking_no ? ` Tracking: ${response.data.tracking_no}.` : '';
      setMessage(approving
        ? `Order ${orderRef} approved and sent to deliveries.${tracking}`
        : `Order ${orderRef} declined.`);
    } catch (decisionError) {
      setError(decisionError.message || `Could not ${approving ? 'approve' : 'decline'} this order.`);
    } finally {
      setBusyOrder('');
    }
  };

  return (
    <SellerShell>
      <section className="page-banner">
        <div>
          <h1>Orders mo, Sis</h1>
          <p>Review customer orders that include products from your shop.</p>
        </div>
        <div className="banner-total">
          <p className="label">Total amount of orders ({validOrders.length} valid)</p>
          <p className="value">{peso(validTotal)}</p>
        </div>
      </section>

      {(message || error) && (
        <p role={error ? 'alert' : 'status'} style={{ marginBottom: 16, color: error ? 'var(--destructive)' : 'var(--success)' }}>
          {error || message}
        </p>
      )}

      <section className="panel flex-col min-480">
        <div className="toolbar">
          <div className="filter-tabs" role="group" aria-label="Filter orders">
            {FILTERS.map((name) => (
              <button
                key={name}
                type="button"
                className="filter-tab"
                aria-pressed={filter === name}
                onClick={() => setFilter(name)}
              >
                {name}
              </button>
            ))}
          </div>
          <label className="search-box">
            <Icon name="search" />
            <span className="sr-only">Search orders</span>
            <input
              type="search"
              placeholder="Search orders"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
        </div>

        <div className="table-scroll mt-20">
          <table className="data-table min-820">
            <thead>
              <tr>
                <th>Order</th><th>Date</th><th>Buyer</th><th>Items</th><th>Shop total</th><th>Status</th><th>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredOrders.map((order) => {
                const orderRef = String(order.order_no || order.id || '');
                const category = orderCategory(order.status);
                const canDecide = canSellerDecide(order);
                const rowBusy = busyOrder === orderRef;
                return (
                  <tr key={orderRef}>
                    <td><strong>{orderRef}</strong></td>
                    <td>{formatDate(order.date)}</td>
                    <td>{order.buyer || '—'}{order.destination ? <small style={{ display: 'block', color: 'var(--muted-foreground)' }}>{order.destination}</small> : null}</td>
                    <td>{Number(order.items) || 0}</td>
                    <td>{peso(Number(order.total) || 0)}</td>
                    <td><span className={`pill ${pillClass(category)}`}>{orderLabel(order.status)}</span></td>
                    <td>
                      {canDecide ? (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <button type="button" className="edit-btn" disabled={Boolean(busyOrder)} onClick={() => decideOrder(order, 'approve')}>
                            {rowBusy ? 'Updating…' : 'Approve'}
                          </button>
                          <button
                            type="button"
                            className="edit-btn"
                            disabled={Boolean(busyOrder)}
                            onClick={() => decideOrder(order, 'decline')}
                            style={{ width: 88, borderColor: 'var(--error-line)', color: 'var(--destructive)' }}
                          >
                            {rowBusy ? 'Updating…' : 'Decline'}
                          </button>
                        </div>
                      ) : <span style={{ color: 'var(--muted-foreground)' }}>—</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!loading && filteredOrders.length === 0 && <p className="table-empty">{error || 'No orders match this filter.'}</p>}
          {loading && <p className="table-empty" role="status">Loading your shop orders…</p>}
        </div>
        <p className="table-count">{filteredOrders.length} orders</p>
      </section>
    </SellerShell>
  );
}
