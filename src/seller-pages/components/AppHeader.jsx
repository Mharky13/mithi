import { Link } from 'react-router-dom';
import Icon from './Icon';
import logoMark from '../../seller/images/mithi-circle-logo.png';

export default function AppHeader({ center, home, fixed }) {
  return (
    <header className={`app-header${fixed ? ' is-fixed' : ''}`}>
      <div className="app-header-inner">
        <Link to={home} className="app-header-home" aria-label="Mithi Seller Center home">
          <span className="logo">
            <span className="logo-brand">
              <img className="logo-mark" src={logoMark} alt="" aria-hidden="true" width="64" height="64" />
              <span className="logo-name">Mithi</span>
            </span>
            <span className="logo-divider" aria-hidden="true"></span>
            <span className="logo-label">Seller Center</span>
          </span>
        </Link>
        {center && <p className="app-header-center">{center}</p>}
        <a className="app-header-help" href="mailto:sellers@mithi.ph">
          Need help?<Icon name="arrow-up-right" />
        </a>
      </div>
    </header>
  );
}
