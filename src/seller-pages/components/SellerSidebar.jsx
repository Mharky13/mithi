import { Link } from 'react-router-dom';
import Icon from './Icon';

const NAV = [
  { key: 'dashboard', to: '/seller/dashboard', label: 'Dashboard', icon: 'layout-grid' },
  { key: 'store', to: '/seller/store', label: 'Store Setting', icon: 'store' },
  { key: 'products', to: '/seller/products', label: 'Inventory', icon: 'box' },
  { key: 'orders', to: '/seller/orders', label: 'Orders', icon: 'receipt-text' },
  { key: 'vouchers', to: '/seller/vouchers', label: 'Vouchers', icon: 'ticket' },
  { key: 'notifications', to: '/seller/notifications', label: 'Notifications', icon: 'circle' },
  { key: 'reports', to: '/seller/reports', label: 'Reports', icon: 'layout-grid' },
];

export default function SellerSidebar({ active }) {
  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <p className="sidebar-title">Your seller<br />corner</p>
        <p className="sidebar-sub">SELLER CENTER</p>
      </div>
      <nav className="sidebar-nav" aria-label="Seller Center">
        <ul>
          {NAV.map((n) => {
            const isActive = n.key === active;
            return (
              <li key={n.key}>
                <Link
                  to={n.to}
                  className={`nav-link${isActive ? ' is-active' : ''}`}
                  aria-current={isActive ? 'page' : undefined}
                >
                  <Icon name={n.icon} /> {n.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="sidebar-help">
        <p className="help-title">A little help?</p>
        <p className="help-text">Support is here when you need a hand.</p>
        <a className="help-btn" href="mailto:sellers@mithi.ph">
          Help center
        </a>
      </div>
    </aside>
  );
}
