import { useEffect, useRef, useState } from 'react';
import SellerShell from '../components/SellerShell';
import Icon from '../components/Icon';
import { peso } from '../hooks/sellerData';
import { pill } from '../hooks/useSeller';
import { sellerApi } from '../../api/auth';

export default function OrdersPage() {
  const validLabelRef = useRef(null);
  const validTotalRef = useRef(null);
  const bodyRef = useRef(null);
  const emptyRef = useRef(null);
  const countRef = useRef(null);
  const searchRef = useRef(null);
  const tabsRef = useRef(null);
  const [filter, setFilter] = useState('All');

  useEffect(() => {
    const body = bodyRef.current;
    const empty = emptyRef.current;
    const count = countRef.current;
    const search = searchRef.current;
    const tabs = tabsRef.current;

    let orders = [];
    let cancelled = false;
    const render = (loadError = '') => {
      const q = search?.value.trim().toLowerCase() || '';
      const rows = orders.filter((o) =>
        (filter === 'All' || o.status === filter) && (!q || (o.id + ' ' + o.buyer).toLowerCase().indexOf(q) >= 0)
      );
      const valid = orders.filter((order) => order.status !== 'Cancelled');
      if (validLabelRef.current) validLabelRef.current.textContent = `Total amount of orders (${valid.length} valid)`;
      if (validTotalRef.current) validTotalRef.current.textContent = peso(valid.reduce((sum, order) => sum + order.total, 0));
      if (body) {
        body.innerHTML = rows.map((o) => (
          `<tr><td>${escapeHtml(o.id)}</td><td>${escapeHtml(o.date)}</td><td>${escapeHtml(o.buyer)}</td><td>${o.items}</td><td>${peso(o.total)}</td><td>${pill(o.status)}</td></tr>`
        )).join('');
      }
      if (empty) empty.hidden = rows.length > 0;
      if (count) count.textContent = loadError || `${rows.length} orders`;
    };

    const onTabClick = (event) => {
      const button = event.target.closest('button[data-value]');
      if (!button) return;
      tabs.querySelectorAll('button').forEach((item) => {
        item.setAttribute('aria-pressed', String(item === button));
      });
      setFilter(button.dataset.value);
    };
    tabs.addEventListener('click', onTabClick);
    search.addEventListener('input', render);
    sellerApi.orders().then(({ data }) => {
      if (cancelled) return;
      orders = data.items.map((item) => ({
        ...item,
        date: new Date(item.date).toLocaleDateString(),
        status: orderStatus(item.status),
      }));
      render();
    }).catch((error) => {
      if (!cancelled) render(error.message || 'Could not load orders.');
    });

    return () => {
      cancelled = true;
      tabs.removeEventListener('click', onTabClick);
      search.removeEventListener('input', render);
    };
  }, [filter]);

  return (
    <SellerShell>
      <section className="page-banner">
        <div>
          <h1>Orders mo, Sis</h1>
          <p>Keep every order moving, from your shop to their doorstep.</p>
        </div>
        <div className="banner-total">
          <p className="label" id="valid-label" ref={validLabelRef}></p>
          <p className="value" id="valid-total" ref={validTotalRef}></p>
        </div>
      </section>
      <section className="panel flex-col min-480">
        <div className="toolbar">
          <div className="filter-tabs" id="orders-tabs" role="group" aria-label="Filter orders" ref={tabsRef}>
            <button type="button" className="filter-tab" data-value="All" aria-pressed="true">All orders</button>
            <button type="button" className="filter-tab" data-value="Pending" aria-pressed="false">Pending</button>
            <button type="button" className="filter-tab" data-value="Complete" aria-pressed="false">Complete</button>
            <button type="button" className="filter-tab" data-value="Cancelled" aria-pressed="false">Cancelled</button>
          </div>
          <label className="search-box">
            <Icon name="search" />
            <span className="sr-only">Search orders</span>
            <input type="search" id="orders-search" placeholder="Search orders" ref={searchRef} />
          </label>
        </div>
        <div className="table-scroll mt-20">
          <table className="data-table min-640">
            <thead>
              <tr><th>Orders</th><th>Date</th><th>Buyer</th><th>Item</th><th>Total</th><th>Status</th></tr>
            </thead>
            <tbody id="orders-body" ref={bodyRef}></tbody>
          </table>
          <p className="table-empty" id="orders-empty" hidden>No orders here yet.</p>
        </div>
        <p className="table-count" id="orders-count" ref={countRef}></p>
      </section>
    </SellerShell>
  );
}

function orderStatus(status) {
  const value = String(status).toLowerCase();
  if (value === 'cancelled' || value === 'canceled') return 'Cancelled';
  if (value === 'delivered' || value === 'complete' || value === 'completed') return 'Complete';
  return 'Pending';
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
