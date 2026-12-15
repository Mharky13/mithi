import { useCallback, useEffect, useMemo, useState } from 'react';
import SellerShell from '../components/SellerShell';
import Icon from '../components/Icon';
import { peso } from '../hooks/sellerData';
import { sellerApi } from '../../api/auth';

const FILTERS = ['All', 'Pending', 'In progress', 'Complete', 'Cancelled'];

export default function OrdersPage() {
  const [orders, setOrders] = useState([]);
  const [filter, setFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [actionError, setActionError] = useState(false);
  const [busyOrderNo, setBusyOrderNo] = useState('');

  const loadOrders = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const response = await sellerApi.orders();
      setOrders(Array.isArray(response?.data?.items) ? response.data.items : []);
      setLoadError('');
    } catch (error) {
      setLoadError(error?.message || 'Could not load orders.');
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOrders();
    const pollTimer = window.setInterval(() => loadOrders(true), 15000);
    return () => window.clearInterval(pollTimer);
  }, [loadOrders]);

  const visibleOrders = useMemo(() => {
    const query = search.trim().toLowerCase();
    return orders.filter((order) => {
      const category = orderCategory(order);
      const matchesFilter = filter === 'All' || category === filter;
      const searchable = [order.order_no, order.id, order.buyer, order.destination]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return matchesFilter && (!query || searchable.includes(query));
    });
  }, [orders, filter, search]);

  const validOrders = orders.filter((order) => orderCategory(order) !== 'Cancelled');
  const totalAmount = validOrders.reduce((sum, order) => sum + Number(order.total || 0), 0);

  const decideOrder = async (order, decision) => {
    const orderNo = String(order.order_no || order.id || '').trim();
    if (!orderNo || busyOrderNo) return;
    if (decision === 'reject' && !window.confirm(`Decline order ${orderNo}? This will cancel the order.`)) return;

    setBusyOrderNo(orderNo);
    setActionMessage('');
    setActionError(false);
    try {
      const response = await sellerApi.decideOrder(orderNo, decision);
      setActionMessage(response?.message || (decision === 'approve' ? 'Order approved.' : 'Order declined.'));
      await loadOrders(true);
    } catch (error) {
      setActionError(true);
      setActionMessage(error?.message || 'Could not update this order. Please try again.');
    } finally {
      setBusyOrderNo('');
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
          <p className="value">{peso(totalAmount)}</p>
        </div>
      </section>

      <section className="panel flex-col min-480">
        <div className="toolbar">
          <div className="filter-tabs" role="group" aria-label="Filter orders">
            {FILTERS.map((value) => (
              <button
                key={value}
                type="button"
                className="filter-tab"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
              >
                {value === 'All' ? 'All orders' : value}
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

        {actionMessage && (
          <p
            role="status"
            style={{
              marginTop: 14,
              padding: '10px 14px',
              borderRadius: 8,
              background: actionError ? '#fef2f2' : '#e6f6ec',
              color: actionError ? '#b91c1c' : '#226b4f',
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            {actionMessage}
          </p>
        )}

        <div className="table-scroll mt-20">
          <table className="data-table min-820">
            <thead>
              <tr>
                <th>Order</th><th>Date</th><th>Buyer</th><th>Items</th><th>Total</th><th>Status</th><th>Action</th>
              </tr>
            </thead>
            <tbody>
              {visibleOrders.map((order) => {
                const orderNo = String(order.order_no || order.id || '');
                const canDecide = isPending(order);
                const isBusy = busyOrderNo === orderNo;
                const status = statusLabel(order);
                return (
                  <tr key={orderNo}>
                    <td><strong>{orderNo}</strong></td>
                    <td>{formatDate(order.date)}</td>
                    <td>{order.buyer || '—'}</td>
                    <td>{Number(order.items || 0)}</td>
                    <td>{peso(Number(order.total || 0))}</td>
                    <td><span className={`pill ${statusClass(status)}`}>{status}</span></td>
                    <td>
                      {canDecide ? (
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="edit-btn"
                            disabled={Boolean(busyOrderNo)}
                            onClick={() => decideOrder(order, 'approve')}
                          >
                            {isBusy ? 'Saving…' : 'Approve'}
                          </button>
                          <button
                            type="button"
                            className="edit-btn"
                            disabled={Boolean(busyOrderNo)}
                            onClick={() => decideOrder(order, 'reject')}
                            title="Decline and cancel this order"
                          >
                            {isBusy ? 'Saving…' : 'Not Approve'}
                          </button>
                        </div>
                      ) : <span style={{ color: 'var(--muted-foreground)' }}>—</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {loading && <p className="table-empty" role="status">Loading orders…</p>}
          {!loading && loadError && (
            <p className="table-empty" role="alert">
              {loadError}{' '}
              <button type="button" className="edit-btn" onClick={() => loadOrders()}>Retry</button>
            </p>
          )}
          {!loading && !loadError && visibleOrders.length === 0 && (
            <p className="table-empty">No orders match this filter.</p>
          )}
        </div>
        <p className="table-count">
          {loading ? 'Loading…' : `${visibleOrders.length} orders${orders.length ? ` · Updated automatically` : ''}`}
        </p>
      </section>
    </SellerShell>
  );
}

function orderCategory(order) {
  const status = String(order.status || '').toLowerCase();
  const deliveryStatus = String(order.delivery_status || '').toLowerCase();
  if (['cancelled', 'canceled', 'rejected', 'not_approved'].includes(status) || deliveryStatus === 'cancelled') return 'Cancelled';
  if (['delivered', 'complete', 'completed'].includes(status) || deliveryStatus === 'delivered') return 'Complete';
  if (isPending(order)) return 'Pending';
  return 'In progress';
}

function isPending(order) {
  // Checkout creates a placeholder delivery row with status "preparing" before
  // the seller reviews the order, so the order status is the source of truth.
  return String(order.status || '').toLowerCase() === 'pending';
}

function statusLabel(order) {
  const status = String(order.status || '').toLowerCase();
  const deliveryStatus = String(order.delivery_status || '').toLowerCase();
  if (['cancelled', 'canceled'].includes(status) || deliveryStatus === 'cancelled') return 'Cancelled';
  if (['rejected', 'not_approved'].includes(status)) return 'Not approved';
  if (status === 'pending') return 'Pending';
  if (['delivered', 'complete', 'completed'].includes(status) || deliveryStatus === 'delivered') return 'Complete';
  if (deliveryStatus === 'preparing') return 'Preparing';
  if (['shipped', 'in_transit', 'out_for_delivery'].includes(deliveryStatus || status)) return 'In delivery';
  if (['to_ship', 'approved'].includes(status)) return 'Preparing';
  return status ? status.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()) : 'Pending';
}

function statusClass(status) {
  if (status === 'Cancelled' || status === 'Not approved') return 'cancelled';
  if (status === 'Complete') return 'complete';
  return 'pending';
}

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}
