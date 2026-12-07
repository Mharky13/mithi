import { formatPhilippineTime } from '../../utils/philippineTime';
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import SellerShell from '../components/SellerShell';
import Icon from '../components/Icon';
import { peso } from '../hooks/sellerData';
import { shipmentStatusGroup, shipmentStatusLabel } from '../hooks/sellerShipmentStatus';
import { sellerApi } from '../../api/auth';

const FILTERS = ['All', 'Pending', 'Complete', 'Cancelled'];

export default function OrdersPage() {
  const { search: locationSearch } = useLocation();
  const [query, setQuery] = useState(() => new URLSearchParams(locationSearch).get('order') ?? '');
  const [filter, setFilter] = useState('All');
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [feedback, setFeedback] = useState(null);
  const [pendingDeliveryId, setPendingDeliveryId] = useState(null);
  const readinessPending = useRef(false);

  useEffect(() => {
    let active = true;
    sellerApi.orders()
      .then(({ data }) => { if (active) setOrders(data.items); })
      .catch(error => { if (active) setLoadError(error.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function copyTracking(tracking) {
    try {
      await navigator.clipboard.writeText(tracking);
      setFeedback({ message: 'Tracking number copied.' });
    } catch {
      setFeedback({ error: true, message: 'Could not copy. Select the tracking number to copy it manually.' });
    }
  }

  async function markReady(order) {
    if (readinessPending.current || !canMarkReady(order)) return;
    if (!window.confirm('Mark shipment #' + order.delivery_id + ' ready for pickup?')) return;

    readinessPending.current = true;
    setPendingDeliveryId(order.delivery_id);
    setFeedback(null);
    try {
      const { data } = await sellerApi.markShipmentReady(order.delivery_id);
      if (data?.delivery_id !== order.delivery_id || data.status !== 'ready_for_pickup') {
        throw new Error('The server did not confirm this shipment is ready. Refresh the page before retrying.');
      }
      setOrders(current => current.map(row => row.delivery_id === data.delivery_id && !row.is_legacy
        ? { ...row, status: data.status, delivery_status: data.status, can_mark_ready: false }
        : row));
      setFeedback({ message: 'Shipment #' + order.delivery_id + ' is ready for pickup.' });
      try {
        const { data: refreshed } = await sellerApi.orders();
        setOrders(refreshed.items);
      } catch {
        setFeedback({ message: 'Shipment #' + order.delivery_id + ' is ready. Reload the page to refresh the orders list.' });
      }
    } catch (error) {
      setFeedback({ error: true, message: error.message || 'Could not update shipment readiness.' });
    } finally {
      readinessPending.current = false;
      setPendingDeliveryId(null);
    }
  }

  const search = query.trim().toLowerCase();
  const rows = orders.filter(order =>
    (filter === 'All' || shipmentStatusGroup(order.status) === filter) &&
    [order.id, order.buyer, order.tracking_no, ...order.products.map(product => product.product_name)]
      .some(value => String(value ?? '').toLowerCase().includes(search))
  );
  const valid = orders.filter(order =>
    shipmentStatusGroup(order.status) !== 'Cancelled' && shipmentStatusGroup(order.order_status) !== 'Cancelled'
  );
  const orderCount = new Set(valid.map(order => order.order_id)).size;
  const merchandiseSubtotal = valid.reduce((sum, order) => sum + Math.round(Number(order.total) * 100), 0) / 100;

  return (
    <SellerShell>
      <section className="page-banner">
        <div>
          <h1>Orders mo, Sis</h1>
          <p>Keep every order moving, from your shop to their doorstep.</p>
        </div>
        <div className="banner-total">
          <p className="label">Merchandise subtotal ({orderCount} valid orders)</p>
          <p className="value">{peso(merchandiseSubtotal)}</p>
        </div>
      </section>
      <section className="panel flex-col min-480">
        <div className="toolbar">
          <div className="filter-tabs" role="group" aria-label="Filter orders">
            {FILTERS.map(option => (
              <button type="button" className="filter-tab" key={option} aria-pressed={filter === option} onClick={() => setFilter(option)}>
                {option === 'All' ? 'All orders' : option}
              </button>
            ))}
          </div>
          <label className="search-box">
            <Icon name="search" />
            <span className="sr-only">Search orders</span>
            <input type="search" placeholder="Search orders" value={query} onChange={event => setQuery(event.target.value)} />
          </label>
        </div>
        {feedback && <p className="panel-desc" role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
        {loadError && <p className="panel-desc" role="alert">{loadError}</p>}
        <div className="table-scroll mt-20">
          <table className="data-table min-820 seller-shipment-table">
            <thead>
              <tr><th>Order</th><th>Products</th><th>Tracking</th><th>Merchandise subtotal</th><th>Status</th></tr>
            </thead>
            <tbody>
              {rows.map(order => {
                const tracking = order.tracking_no?.trim();
                const independent = !order.is_legacy && order.delivery_id != null;
                return (
                  <tr key={order.order_id + ':' + order.delivery_id}>
                    <td>
                      <strong>{order.id}</strong>
                      {independent && <small>Delivery #{order.delivery_id}</small>}
                      <small>{order.buyer}</small>
                      <small>{formatPhilippineTime(order.date, { dateStyle: 'medium' })}</small>
                    </td>
                    <td>
                      <ul className="seller-shipment-products">
                        {order.products.map(product => {
                          const variant = [product.size, product.color].filter(Boolean).join(' / ');
                          return (
                            <li key={product.id}>
                              <strong>{product.product_name}</strong>
                              {variant && <small>{variant}</small>}
                              <small>{product.quantity} &times; {peso(Number(product.unit_price))} = {peso(Number(product.subtotal))}</small>
                            </li>
                          );
                        })}
                      </ul>
                    </td>
                    <td>
                      {tracking ? (
                        <>
                          <span>{tracking}</span>
                          <button type="button" className="edit-btn" aria-label={'Copy tracking number ' + tracking} onClick={() => copyTracking(tracking)}>
                            Copy
                          </button>
                        </>
                      ) : <small>Tracking unavailable</small>}
                    </td>
                    <td>
                      <strong>{peso(order.total)}</strong>
                      {independent && order.shipping_fee != null && <small>Shipping {peso(Number(order.shipping_fee))}</small>}
                      {independent && Number(order.allocated_discount) > 0 && <small>Allocated discount {peso(Number(order.allocated_discount))}</small>}
                      {independent && order.cod_amount != null && <small>Shipment COD {peso(Number(order.cod_amount))}</small>}
                    </td>
                    <td>
                      <span className={'pill ' + shipmentStatusGroup(order.status).toLowerCase()}>{shipmentStatusLabel(order.status)}</span>
                      {canMarkReady(order) && (
                        <button type="button" className="edit-btn" disabled={pendingDeliveryId !== null} onClick={() => markReady(order)}>
                          {pendingDeliveryId === order.delivery_id ? 'Marking ready...' : 'Mark ready for pickup'}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!loading && !loadError && !rows.length && <p className="table-empty">No orders here yet.</p>}
        </div>
        <p className="table-count" role="status">{loading ? 'Loading orders...' : rows.length + ' orders'}</p>
      </section>
    </SellerShell>
  );
}

function canMarkReady(order) {
  return order.is_legacy === false && Number.isInteger(order.delivery_id) && order.delivery_id > 0 &&
    order.status === 'preparing' && order.can_mark_ready === true;
}
