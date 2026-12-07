import { signedInDestination } from '../utils/portalDestination';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { authApi } from '../api/auth';
import logo from '../assets/shared/mithi-circlelogo.png';
import { StaffDashboard, Personnel, Shipments, Assignments, FailedDeliveries, Reports } from './StaffPages';
import { RiderDashboard, RiderAssignments, RiderDeliveries, RiderHistory, RiderProfile } from './RiderPages';
import './portal.css';

import { PortalContext } from './portalData';

const staffPages = [
  ['dashboard', 'Dashboard', StaffDashboard], ['personnel', 'Personnel', Personnel],
  ['shipments', 'Shipments', Shipments], ['assignments', 'Assignments', Assignments],
  ['failed-deliveries', 'Failed deliveries', FailedDeliveries], ['reports', 'Reports', Reports],
];
function AdministrationDashboard() {
  return <StaffDashboard title="Administration dashboard" />;
}

const adminPages = [['dashboard', 'Overview', AdministrationDashboard]];
const riderPages = [
  ['dashboard', 'Dashboard', RiderDashboard], ['assignments', 'Assignments', RiderAssignments],
  ['deliveries', 'Active deliveries', RiderDeliveries], ['history', 'History', RiderHistory],
  ['profile', 'Profile', RiderProfile],
];

const allowed = (portal, role) => portal === 'rider' ? role === 'rider'
  : portal === 'admin' ? role === 'admin' : ['admin', 'logistics_staff'].includes(role);

function PortalLogin({ portal, title }) {
  const navigate = useNavigate();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function signIn(event) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    const form = new FormData(event.currentTarget);
    try {
      const { user } = await authApi.login(String(form.get('email')).trim(), String(form.get('password')));
      navigate(await signedInDestination(user?.role), { replace: true });
    } catch (e) { setError(e.message); }
    finally { pending.current = false; setBusy(false); }
  }
  return <main className="m-portal m-portal-login" data-portal={portal}>
    <form className="mp-panel" onSubmit={signIn}>
      <img className="mp-logo" src={logo} alt="Mithi" />
      <h1>{title} sign in</h1>
      <label>Email<input type="email" name="email" autoComplete="username" required /></label>
      <label>Password<input type="password" name="password" autoComplete="current-password" required /></label>
      {error && <p className="mp-error" role="alert">{error}</p>}
      <button disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      <Link to={portal === 'rider' ? '/logistics/login' : '/rider/login'}>
        {portal === 'rider' ? 'Logistics staff sign in' : 'Rider sign in'}
      </Link>
    </form>
  </main>;
}

function PortalShell({ portal, title, pages }) {
  const { key: pageKey } = useLocation();
  const navigate = useNavigate();
  const [session, setSession] = useState(null);
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState(null);
  if (notice && notice.pageKey !== pageKey) setNotice(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const handleError = useCallback(error => {
    if (error.status === 401) navigate('/' + portal + '/login', { replace: true });
    else setNotice({ text: error.message, error: true, pageKey });
  }, [navigate, portal, pageKey]);
  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(current => current === notice ? null : current), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    let active = true;
    authApi.profile().then(({ user }) => {
      if (active) setSession(allowed(portal, user?.role) ? { user } : { denied: true });
    }).catch(error => {
      if (active) setSession(error.status === 401 || error.status === 403 ? { denied: true } : { error: error.message });
    });
    return () => { active = false; };
  }, [portal]);
  async function run(operation, success, question) {
    if (pending.current || (question && !window.confirm(question))) return false;
    pending.current = true;
    setBusy(true);
    setNotice(null);
    try {
      await operation();
      setNotice({ text: success, pageKey });
      setRevision(n => n + 1);
      return true;
    } catch (error) {
      handleError(error);
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function logout() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      await authApi.logout();
      navigate('/' + portal + '/login', { replace: true });
    } catch (error) {
      handleError(error);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  if (!session) return <main className="m-portal mp-message" data-portal={portal} role="status">Checking your session…</main>;
  if (session.denied) return <Navigate to={'/' + portal + '/login'} replace />;
  if (session.error) return <main className="m-portal mp-message" data-portal={portal}><p role="alert">{session.error}</p><Link to={'/' + portal + '/login'}>Sign in</Link></main>;
  return <PortalContext.Provider value={{ revision, run, busy, handleError }}>
    <div className={'m-portal mp-shell mp-' + portal} data-portal={portal}>
      <aside className="mp-sidebar">
        <Link className="mp-brand" to={'/' + portal + '/dashboard'}><img className="mp-logo" src={logo} alt="Mithi" /><span>{title}</span></Link>
        <nav aria-label={title + ' navigation'}>
          {pages.map(([path, label]) => <NavLink key={path} to={'/' + portal + '/' + path}>{label}</NavLink>)}
        </nav>
        <div className="mp-account"><span>{session.user.first_name} {session.user.last_name}</span><button className="mp-secondary" disabled={busy} onClick={logout}>Log out</button></div>
      </aside>
      <main className="mp-main">
        {notice?.pageKey === pageKey && notice.text && <p className={notice.error ? 'mp-error' : 'mp-success'} role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
        <Routes>
          {pages.map(([path, , Page]) => <Route key={path} path={path} element={<Page />} />)}
          <Route path="*" element={<Navigate to={'/' + portal + '/dashboard'} replace />} />
        </Routes>
      </main>
    </div>
  </PortalContext.Provider>;
}

export default function DeliveryPortal({ portal }) {
  const rider = portal === 'rider';
  const title = rider ? 'Rider portal' : portal === 'admin' ? 'Administration' : 'Logistics staff';
  return <Routes>
    <Route path="login" element={<PortalLogin portal={portal} title={title} />} />
    <Route path="*" element={<PortalShell portal={portal} title={title} pages={rider ? riderPages : portal === 'admin' ? adminPages : staffPages} />} />
  </Routes>;
}
