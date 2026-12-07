export const PH_TIME_ZONE = 'Asia/Manila';

export function parseDatabaseTime(value) {
  if (!value) return null;
  const normalized = String(value).trim().replace(' ', 'T');
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(normalized) ? normalized + 'Z' : normalized;
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) ? date : null;
}

export function formatPhilippineTime(value, options = { dateStyle: 'medium', timeStyle: 'short' }) {
  const date = parseDatabaseTime(value);
  return date ? new Intl.DateTimeFormat('en-PH', { ...options, timeZone: PH_TIME_ZONE }).format(date) : '—';
}

const inputFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: PH_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function nextPhilippineMinute(now = Date.now()) {
  const next = new Date((Math.floor(now / 60000) + 1) * 60000);
  const parts = Object.fromEntries(inputFormat.formatToParts(next).map(({ type, value }) => [type, value]));
  return parts.year + '-' + parts.month + '-' + parts.day + 'T' + parts.hour + ':' + parts.minute;
}

export function retryUtcTimestamp(local, now = Date.now()) {
  if (!local) return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local) || local < nextPhilippineMinute(now)) {
    throw new Error('Choose a future date and time in Philippine time.');
  }
  const utc = new Date(local + ':00+08:00');
  if (!Number.isFinite(utc.getTime())) throw new Error('Choose a valid date and time.');
  const parts = Object.fromEntries(inputFormat.formatToParts(utc).map(({ type, value }) => [type, value]));
  if (parts.year + '-' + parts.month + '-' + parts.day + 'T' + parts.hour + ':' + parts.minute !== local) {
    throw new Error('Choose a valid date and time.');
  }
  return utc.toISOString().slice(0, 19).replace('T', ' ');
}
