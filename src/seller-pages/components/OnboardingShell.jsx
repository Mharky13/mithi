import { Link } from 'react-router-dom';
import Icon from './Icon';
import logoMark from '../../seller/images/mithi-circle-logo.png';

const STEPS = [
  {
    key: 'shop',
    to: '/seller/onboarding/shop',
    title: 'Shop information',
    detail: 'Name & pickup address',
  },
  {
    key: 'business',
    to: '/seller/onboarding/business',
    title: 'Business information',
    detail: 'Registration & tax details',
  },
];

export default function OnboardingShell({ page, step, children }) {
  const isShop = step === 'shop';
  return (
    <div className="seller-root" data-page={page} data-group="onboarding">
      <header className="app-header">
        <div className="app-header-inner">
          <Link to="/seller/login" className="app-header-home" aria-label="Mithi Seller Center home">
            <span className="logo">
              <span className="logo-brand">
                <img className="logo-mark" src={logoMark} alt="" aria-hidden="true" width="64" height="64" />
                <span className="logo-name">Mithi</span>
              </span>
              <span className="logo-divider" aria-hidden="true"></span>
              <span className="logo-label">Seller Center</span>
            </span>
          </Link>
          <p className="app-header-center">SET UP YOUR SHOP</p>
        </div>
      </header>
      <div className="onboarding-inner">
        <aside className="onboarding-aside">
          <p className="aside-eyebrow">Seller onboarding</p>
          <p className="aside-title">Your next chapter<br />starts here.</p>
          <p className="aside-sub">A few details today.<br />A world of customers tomorrow.</p>
          <nav className="steps" aria-label="Onboarding steps">
            <ol>
              {STEPS.map((s) => {
                const done = s.key === 'shop' && !isShop;
                const active = s.key === step;
                return (
                  <li key={s.key}>
                    <Link
                      to={s.to}
                      className={`step-link${active ? ' is-active' : ''}${done ? ' is-done' : ''}`}
                      aria-current={active ? 'step' : undefined}
                    >
                      <span className="step-num" aria-hidden="true">
                        {done ? <Icon name="check" /> : s.key === 'shop' ? '1' : '2'}
                      </span>
                      <span>
                        <span className="step-title">{s.title}</span>
                        <span className="step-detail">{done ? 'Completed' : s.detail}</span>
                        {(done || active) && <span className="sr-only"> ({done ? 'completed' : 'current step'})</span>}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          </nav>
          <div className="aside-extra">
            <p className="know-title">Good to know</p>
            <p className="know-text">
              {isShop
                ? 'Use an address where couriers can reliably collect your orders.'
                : "Keep your registration documents and a valid government ID ready."}
            </p>
            <p className="know-privacy">Your information stays private<br />and is used for seller verification.</p>
          </div>
        </aside>
        <main className="onboarding-main">{children}</main>
      </div>
    </div>
  );
}
