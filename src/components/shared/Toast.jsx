import { useEffect } from 'react';

/**
 * Toast notification.
 *
 * Props:
 *   message  – string to display
 *   type     – 'success' | 'error' | 'info'
 *   onClose  – called after duration ms (or when user clicks ✕)
 *   duration – ms before auto-dismiss (default 3500)
 */
export default function Toast({ message, type = 'success', onClose, duration = 3500 }) {
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(onClose, duration);
    return () => clearTimeout(t);
  }, [message, duration, onClose]);

  if (!message) return null;

  const bg = type === 'error'   ? '#E5484D'
           : type === 'success' ? '#FFAE46'
           : '#3A4D5C';

  return (
    <div
      className="toast-bar"
      role={type === 'error' ? 'alert' : 'status'}
      style={{ background: bg }}
    >
      <span>{message}</span>
      <button
        type="button"
        onClick={onClose}
        aria-label="Dismiss"
        style={{ marginLeft: 12, background: 'none', border: 0, color: '#fff', cursor: 'pointer', fontSize: 14 }}
      >
        ✕
      </button>
    </div>
  );
}
