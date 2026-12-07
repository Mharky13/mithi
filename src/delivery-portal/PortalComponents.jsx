import { useEffect, useState } from 'react';
import { nextPhilippineMinute } from '../utils/philippineTime';
import { words, when } from './portalData';

export function RetryDateTimeInput({ label, required = false }) {
  const [minimum, setMinimum] = useState(nextPhilippineMinute);
  useEffect(() => {
    const timer = window.setInterval(() => setMinimum(nextPhilippineMinute()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return <label>{label}<input type="datetime-local" name="retry" min={minimum} step={60} required={required} /></label>;
}
export function Badge({ status }) {
  return <span className={'mp-badge mp-status-' + (status ?? 'unknown')}>{words(status)}</span>;
}
export function Panel({ title, children, className = '' }) {
  return <section className={'mp-panel ' + className}>{title && <h2>{title}</h2>}{children}</section>;
}
export function Heading({ title, children }) {
  return <header className="mp-heading"><h1>{title}</h1>{children}</header>;
}
export function Result({ result, children }) {
  if (result.loading) return <p role="status">Loading…</p>;
  if (result.error) return <div className="mp-error" role="alert">{result.error} <button className="mp-secondary" onClick={result.refresh}>Try again</button></div>;
  return children(result.data);
}
export function Table({ headings, rows, empty = 'No records found.' }) {
  if (!rows.length) return <p className="mp-empty">{empty}</p>;
  return <div className="mp-table-wrap"><table className="mp-table"><thead><tr>{headings.map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
    <tbody>{rows.map(({ key, cells }) => <tr key={key}>{cells.map((cell, index) => <td key={index}>{cell}</td>)}</tr>)}</tbody>
  </table></div>;
}
export function Pager({ page, total, limit, change }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  return <div className="mp-actions"><button className="mp-secondary" disabled={page <= 1} onClick={() => change(page - 1)}>Previous</button><span>Page {page} of {pages}</span><button className="mp-secondary" disabled={page >= pages} onClick={() => change(page + 1)}>Next</button></div>;
}
export function StatusSelect({ value, onChange }) {
  return <label>Status<select value={value} onChange={event => onChange(event.target.value)}>
    <option value="">All statuses</option>
    {['pending','preparing','ready_for_pickup','picked_up','shipped','out_for_delivery','delivered','failed','cancelled'].map(status => <option key={status} value={status}>{words(status)}</option>)}
  </select></label>;
}
export function History({ history }) {
  return <div className="mp-grid mp-history">
    <div><h3>Shipment timeline</h3><ol className="mp-timeline">{history.statuses.map((step, i) => <li key={i}><Badge status={step.new_status} /> <span>{when(step.created_at)}</span></li>)}</ol>{!history.statuses.length && <p className="mp-empty">No status history.</p>}</div>
    <div><h3>Assignments</h3>{history.assignments.length > 0 ? <ul className="mp-list">{history.assignments.map(row => <li key={row.id}>Rider #{row.rider_id} <Badge status={row.status} /> <small>{when(row.assigned_at)}</small>{row.remarks && <p>{row.remarks}</p>}</li>)}</ul> : <p className="mp-empty">No assignments.</p>}</div>
    <div><h3>Delivery attempts</h3>{history.attempts.length > 0 ? <ul className="mp-list">{history.attempts.map(row => <li key={row.attempt_number}>#{row.attempt_number} <Badge status={row.result} /> <small>{when(row.attempted_at)}</small>{row.failure_reason && <p>{words(row.failure_reason)}</p>}{row.remarks && <p>{row.remarks}</p>}{row.rescheduled_at && <p>Retry {when(row.rescheduled_at)}</p>}</li>)}</ul> : <p className="mp-empty">No attempts.</p>}</div>
  </div>;
}
