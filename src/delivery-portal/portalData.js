import { createContext, useContext, useEffect, useState } from 'react';
import { formatPhilippineTime } from '../utils/philippineTime';
export const PortalContext = createContext(null);
export function usePortal() { return useContext(PortalContext); }

export function useData(load) {
  const { revision, handleError } = usePortal();
  const [state, setState] = useState({ loading: true });
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    Promise.resolve().then(load).then(data => {
      if (active) setState({ data, load, revision, reload });
    }).catch(error => {
      if (!active) return;
      if (error.status === 401) handleError(error);
      setState({ error: error.message, load, revision, reload });
    });
    return () => { active = false; };
  }, [load, revision, reload, handleError]);
  const current = state.load === load && state.revision === revision && state.reload === reload;
  return { ...(current ? state : { loading: true }), refresh: () => setReload(n => n + 1) };
}

export const words = value => value ? String(value).replaceAll('_', ' ') : '—';
export const money = value => value == null ? '—' : new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(Number(value));
export const when = formatPhilippineTime;
