import { formatPhilippineTime } from '../utils/philippineTime';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Navbar from '../components/shared/Navbar';
import Footer from '../components/shared/Footer';
import Toast from '../components/shared/Toast';
import { notificationsApi } from '../api/auth';

const dateFmt = v => v ? formatPhilippineTime(v, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';

const KIND_ICON = {
  order: '📦',
  promo: '🏷️',
  product: '🛍️',
  system: '🔔',
};

const KIND_FILTERS = [
  { key: 'all', label: 'All notifications', icon: 'ⓘ' },
  { key: 'order', label: 'Orders', icon: KIND_ICON.order },
  { key: 'promo', label: 'Promotions', icon: KIND_ICON.promo },
  { key: 'product', label: 'Shop updates', icon: KIND_ICON.product },
  { key: 'system', label: 'Account & system', icon: KIND_ICON.system },
  { key: 'other', label: 'Other', icon: '✦' },
];

const READ_FILTERS = [
  { key: 'all', label: 'All', count: 'total' },
  { key: 'unread', label: 'Unread', count: 'unread' },
  { key: 'read', label: 'Read', count: 'read' },
];

const KNOWN_KINDS = ['order', 'promo', 'product', 'system'];

export default function NotificationsPage() {
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [authRequired, setAuthRequired] = useState(false);
  const [toast, setToast] = useState({ message: '', type: 'info' });
  const [kindFilter, setKindFilter] = useState('all');
  const [readFilter, setReadFilter] = useState('all');

  useEffect(() => {
    let cancelled = false;
    notificationsApi.list()
      .then(res => {
        if (cancelled) return;
        setItems(res.data || []);
        setUnread(res.unread || 0);
      })
      .catch(err => {
        if (cancelled) return;
        if (err.status === 401) setAuthRequired(true);
        else setToast({ message: err.message, type: 'error' });
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  async function markRead(id) {
    try {
      await notificationsApi.read(id);
      setItems(list => list.map(n => (n.id === id ? { ...n, is_read: true } : n)));
      setUnread(u => Math.max(0, u - 1));
    } catch (err) {
      setToast({ message: err.message, type: 'error' });
    }
  }

  async function markAll() {
    try {
      await notificationsApi.readAll();
      setItems(list => list.map(n => ({ ...n, is_read: true })));
      setUnread(0);
      setToast({ message: 'All notifications marked as read.', type: 'success' });
    } catch (err) {
      setToast({ message: err.message, type: 'error' });
    }
  }

  const kindCount = key => {
    if (key === 'all') return items.length;
    return items.filter(item => key === 'other'
      ? !KNOWN_KINDS.includes(item.kind)
      : item.kind === key).length;
  };
  const filteredItems = items.filter(item => {
    const matchesKind = kindFilter === 'all'
      || (kindFilter === 'other'
        ? !KNOWN_KINDS.includes(item.kind)
        : item.kind === kindFilter);
    const matchesRead = readFilter === 'all'
      || (readFilter === 'unread' ? !item.is_read : item.is_read);
    return matchesKind && matchesRead;
  });
  const activeKind = KIND_FILTERS.find(filter => filter.key === kindFilter);

  return (
    <>
      <Navbar />
      <Toast message={toast.message} type={toast.type} onClose={() => setToast({ message: '', type: 'info' })} />
      <main className="customer-notifications">
        <section className="notifications-hero">
          <div className="notifications-hero-top">
            <Link to="/home" className="notifications-back">‹ <span>Back</span></Link>
            <nav className="notifications-top-nav" aria-label="Quick links">
              <Link to="/home">Home</Link>
              <Link to="/purchase-history">Purchase History</Link>
              <Link to="/profile">Profile</Link>
              <Link to="/terms">Help</Link>
            </nav>
          </div>
          <h1>Notifications {unread > 0 && <span>({unread} new)</span>}</h1>
          <p>Stay up to date with orders, shop activity, and your account.</p>
          <div className="notifications-status-tabs" role="group" aria-label="Filter by read status">
            {READ_FILTERS.map(filter => {
              const count = filter.count === 'total'
                ? items.length
                : filter.count === 'unread'
                  ? unread
                  : Math.max(0, items.length - unread);
              return (
                <button
                  key={filter.key}
                  type="button"
                  className={readFilter === filter.key ? 'active' : ''}
                  aria-pressed={readFilter === filter.key}
                  onClick={() => setReadFilter(filter.key)}
                >
                  {filter.label} <span>{count}</span>
                </button>
              );
            })}
          </div>
        </section>

        <div className="notifications-layout">
          <aside className="notifications-sidebar">
            <h2>Table of contents</h2>
            <p>Browse by notification type</p>
            <nav aria-label="Notification categories">
              {KIND_FILTERS.map(filter => (
                <button
                  key={filter.key}
                  type="button"
                  className={kindFilter === filter.key ? 'active' : ''}
                  aria-pressed={kindFilter === filter.key}
                  onClick={() => setKindFilter(filter.key)}
                >
                  <span className="notifications-filter-icon" aria-hidden="true">{filter.icon}</span>
                  <span>{filter.label}</span>
                  <span className="notifications-filter-count">{kindCount(filter.key)}</span>
                </button>
              ))}
            </nav>
          </aside>

          <section className="notifications-feed" aria-label="Your notifications">
            <header className="notifications-feed-header">
              <div>
                <span className="notifications-eyebrow">YOUR ACTIVITY</span>
                <h2>{activeKind?.label || 'Notifications'}</h2>
              </div>
              {!authRequired && unread > 0 && (
                <button type="button" onClick={markAll} className="notifications-mark-all">
                  Mark all as read
                </button>
              )}
            </header>

            <div className="notifications-feed-scroll" aria-live="polite">
              {loading && <p className="notifications-state">Loading notifications…</p>}

              {authRequired && (
                <div className="notifications-state">
                  <p>Please log in to see your notifications.</p>
                  <Link to="/login" className="buy">Go to Login</Link>
                </div>
              )}

              {!loading && !authRequired && filteredItems.length === 0 && (
                <div className="notifications-state">
                  <span aria-hidden="true">✦</span>
                  <p>{items.length === 0 ? 'You are all caught up — no notifications.' : 'No notifications match these filters.'}</p>
                </div>
              )}

              {filteredItems.map(n => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => !n.is_read && markRead(n.id)}
                  className={`customer-notification-item${n.is_read ? '' : ' unread'}`}
                  aria-label={`${n.is_read ? '' : 'Unread: '}${n.title}. ${n.message}`}
                >
                  <span className="customer-notification-icon" aria-hidden="true">
                    {KIND_ICON[n.kind] || '🔔'}
                  </span>
                  <span className="customer-notification-copy">
                    <span className="customer-notification-title">
                      <strong>{n.title}</strong>
                      {!n.is_read && <span className="notifications-unread-dot" aria-label="Unread" />}
                    </span>
                    <span className="customer-notification-message">{n.message}</span>
                    <span className="customer-notification-meta">
                      {KIND_FILTERS.find(filter => filter.key === n.kind)?.label || 'Other'} · {dateFmt(n.created_at)}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        </div>
      </main>
      <Footer />
    </>
  );
}
