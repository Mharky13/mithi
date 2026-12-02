import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import SellerShell from '../components/SellerShell';
import { peso } from '../hooks/sellerData';
import { pill } from '../hooks/useSeller';
import { sellerApi } from '../../api/auth';

export default function DashboardPage() {
  const statsRef = useRef(null);
  const ordersBodyRef = useRef(null);
  const stockListRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([sellerApi.reports(), sellerApi.orders(), sellerApi.products({ page_size: 50 })])
      .then(([reports, orderResponse, productResponse]) => {
        if (cancelled) return;
        const orders = orderResponse.data.items;
        const lowStock = productResponse.data.items.filter((product) => product.quantity <= product.reorderLevel);
        const stats = [
          { label: 'Total sale', value: peso(Number(reports.data.sales_total)), icon: 'wallet' },
          { label: 'Total orders', value: reports.data.order_count, icon: 'receipt-text' },
          { label: 'Pending Orders', value: orders.filter((order) => !['delivered', 'complete', 'completed', 'cancelled', 'canceled'].includes(String(order.status).toLowerCase())).length, icon: 'box' },
          { label: 'Low/ Out of stock', value: lowStock.length, icon: 'triangle-alert' },
        ];
        if (statsRef.current) {
          statsRef.current.innerHTML = stats.map((stat) => (
            `<section class="panel p-4"><div class="stat-head"><span class="stat-icon">${iconHtml(stat.icon)}</span><p class="stat-label">${stat.label}</p></div><p class="stat-value">${escapeHtml(stat.value)}</p></section>`
          )).join('');
        }
        if (ordersBodyRef.current) {
          ordersBodyRef.current.innerHTML = orders.slice(0, 5).map((order) => (
            `<tr><td>${escapeHtml(order.id)}</td><td>${escapeHtml(order.buyer || '')}</td><td>${peso(Number(order.total))}</td><td>${pill(order.status)}</td></tr>`
          )).join('');
        }
        if (stockListRef.current) {
          stockListRef.current.innerHTML = lowStock.map((product) => (
            `<li>${escapeHtml(product.name)}<span class="stock-badge">${product.quantity === 0 ? 'Out of stock' : product.quantity + ' left'}</span></li>`
          )).join('');
        }
      })
      .catch((error) => {
        if (!cancelled && statsRef.current) {
          statsRef.current.textContent = error.message || 'Could not load seller data.';
        }
      });
    return () => { cancelled = true; };
  }, []);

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
      <div className="stats-grid" id="stats" ref={statsRef}></div>
      <div className="dash-grid">
        <section className="panel flex-col">
          <h2>Recent Order</h2>
          <p className="panel-desc">Your latest purchases at a glance.</p>
          <div className="table-scroll mt-20">
            <table className="data-table compact">
              <thead>
                <tr><th>Order</th><th>Buyer</th><th>Total</th><th>Status</th></tr>
              </thead>
              <tbody id="recent-orders" ref={ordersBodyRef}></tbody>
            </table>
          </div>
          <a className="btn-outline btn-view-all" href="/seller/orders">View all orders</a>
        </section>
        <div className="dash-side">
          <section className="panel">
            <h2>Stock Alert</h2>
            <p className="panel-desc">A little attention goes a long way.</p>
            <ul className="stock-list" id="stock-list" ref={stockListRef}></ul>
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

function iconHtml(name) {
  const paths = {
    wallet: '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
    'receipt-text': '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M14 8H8"/><path d="M16 12H8"/><path d="M13 16H8"/>',
    box: '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
    'triangle-alert': '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  };
  const d = paths[name];
  if (!d) return '';
  return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
