import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import SellerShell from '../components/SellerShell';
import Icon from '../components/Icon';
import { peso } from '../hooks/sellerData';
import { shipmentStatusGroup, shipmentStatusLabel } from '../hooks/sellerShipmentStatus';
import { sellerApi } from '../../api/auth';

export default function DashboardPage() {
  const [dashboard, setDashboard] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    function load(background = false) {
      Promise.all([sellerApi.reports(), sellerApi.orders(), sellerApi.products({ page_size: 50 })])
        .then(([reports, orders, products]) => {
          if (!active) return;
          setDashboard({
            report: reports.data,
            orders: orders.data.items,
            lowStock: products.data.items.filter(product =>
              Number(product.quantity ?? 0) <= Number(product.reorderLevel ?? 5)
            ),
          });
          setError('');
        })
        .catch(error => {
          if (active && !background) setError(error.message || 'Could not load seller data.');
        });
    }

    load();
    const poll = setInterval(() => load(true), 5000);
    return () => {
      active = false;
      clearInterval(poll);
    };
  }, []);

  const stats = dashboard ? [
    { label: 'Delivered merchandise sales (gross)', value: peso(Number(dashboard.report.sales_total ?? 0)), icon: 'wallet' },
    { label: 'Total orders', value: Number(dashboard.report.order_count ?? 0), icon: 'receipt-text' },
    { label: 'Pending Orders', value: dashboard.orders.filter(order => shipmentStatusGroup(order.status) === 'Pending').length, icon: 'box' },
    { label: 'Low/ Out of stock', value: dashboard.lowStock.length, icon: 'triangle-alert' },
  ] : [];

  return (
    <SellerShell>
      <section className="page-banner">
        <div>
          <h1>Kamusta, Sis</h1>
          <p>A little overview of your shop today.</p>
        </div>
        <Link to="/home" className="btn-outline" style={{ minWidth: 140, padding: '0 14px' }}>
          Go to Homepage
        </Link>
        <span data-banner-mark></span>
      </section>
      {error && <p role="alert">{error}</p>}
      <div className="stats-grid" id="stats">
        {stats.map(stat => (
          <section key={stat.label} className="panel p-4">
            <div className="stat-head"><span className="stat-icon"><Icon name={stat.icon} /></span><p className="stat-label">{stat.label}</p></div>
            <p className="stat-value">{stat.value}</p>
          </section>
        ))}
      </div>
      <div className="dash-grid">
        <section className="panel flex-col">
          <h2>Recent Order</h2>
          <p className="panel-desc">Open an order to review shipment details or mark it ready for pickup.</p>
          <div className="table-scroll mt-20">
            <table className="data-table compact">
              <thead>
                <tr><th>Order</th><th>Buyer</th><th>Merchandise subtotal</th><th>Status</th><th>Details</th></tr>
              </thead>
              <tbody id="recent-orders">
                {dashboard?.orders.slice(0, 8).map(order => (
                  <tr key={order.order_id + ':' + order.delivery_id}>
                    <td><strong>{order.id}</strong></td>
                    <td>{order.buyer}</td>
                    <td>{peso(Number(order.total ?? 0))}</td>
                    <td><span className={'pill ' + shipmentStatusGroup(order.status).toLowerCase()}>{shipmentStatusLabel(order.status)}</span></td>
                    <td>
                      <Link className="edit-btn" to={'/seller/orders?order=' + encodeURIComponent(order.id)}>
                        {order.can_mark_ready && !order.is_legacy ? 'Review for pickup' : 'View order'}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Link className="btn-outline btn-view-all" to="/seller/orders">View all orders</Link>
        </section>
        <div className="dash-side">
          <section className="panel">
            <h2>Stock Alert</h2>
            <p className="panel-desc">A little attention goes a long way.</p>
            <ul className="stock-list" id="stock-list">
              {dashboard?.lowStock.map(product => (
                <li key={product.id}>{product.name}<span className="stock-badge">{Number(product.quantity ?? 0) === 0 ? 'Out of stock' : product.quantity + ' left'}</span></li>
              ))}
            </ul>
          </section>
          <section className="promo">
            <h2>Your next great day starts here.</h2>
            <p>Keep your products up to date so shoppers can find their next favorite.</p>
          </section>
        </div>
      </div>
    </SellerShell>
  );
}
