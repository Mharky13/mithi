import { formatPhilippineTime } from '../../utils/philippineTime';
import { useEffect, useRef } from 'react';
import SellerShell from '../components/SellerShell';
import { sellerApi } from '../../api/auth';

export default function NotificationsPage() {
  const listRef = useRef(null);
  const statusRef = useRef(null);

  useEffect(() => {
    const list = listRef.current;
    let cancelled = false;
    const load = () => sellerApi.notifications().then(({ data }) => {
      if (cancelled || !list) return;
      list.innerHTML = data.items.length
        ? data.items.map((item) => {
          const unread = Number(item.is_read) === 0;
          return `<li class="notification-card${unread ? ' is-unread' : ''}"><strong class="notification-title">${escapeHtml(item.title)}</strong><p class="notification-message">${escapeHtml(item.message)}</p><small class="notification-date">${escapeHtml(formatPhilippineTime(item.created_at))}</small>${unread ? `<button type="button" class="notification-read" data-read="${Number(item.id)}">Mark as read</button>` : ''}</li>`;
        }).join('')
        : '<li class="notification-empty">No notifications yet.</li>';
    }).catch((error) => {
      if (!cancelled && statusRef.current) statusRef.current.textContent = error.message || 'Could not load notifications.';
    });
    const onRead = async (event) => {
      const button = event.target.closest('button[data-read]');
      if (!button) return;
      button.disabled = true;
      try {
        await sellerApi.readNotification(Number(button.dataset.read));
        button.parentElement.querySelector('strong')?.classList.add('is-read');
        button.remove();
      } catch (error) {
        button.disabled = false;
        if (statusRef.current) statusRef.current.textContent = error.message || 'Could not update notification.';
      }
    };
    list.addEventListener('click', onRead);
    load();
    return () => {
      cancelled = true;
      list.removeEventListener('click', onRead);
    };
  }, []);

  return (
    <SellerShell>
      <section className="page-banner notifications-banner">
        <div>
          <h1>Notifications</h1>
          <p>Manage your shop in Mithi Seller Center.</p>
        </div>
        <span data-banner-mark></span>
      </section>
      <section className="panel notifications-panel">
        <h2>Notifications</h2>
        <p className="panel-desc notifications-status" ref={statusRef} role="status"></p>
        <ul className="notifications-list" ref={listRef} aria-live="polite"></ul>
      </section>
    </SellerShell>
  );
}

function escapeHtml(value) {
  return String(value || '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character]));
}
