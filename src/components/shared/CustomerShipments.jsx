import { Link } from 'react-router-dom';
import { shipmentStatus } from './customerShipmentData';

const money = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });

export function CustomerShipment({ shipment, discount, onCopy, children }) {
  const tracking = shipment.tracking_no?.trim();
  return (
    <section className="customer-shipment">
      <header className="customer-shipment-header">
        <strong>{shipment.store_name || 'Mithi Seller'}</strong>
        <span className="customer-shipment-status">{shipmentStatus(shipment.status)}</span>
      </header>
      <p className="customer-shipment-tracking">
        {tracking ? <>Tracking number <strong>{tracking}</strong></> : 'Tracking number pending'}
        {tracking && onCopy && (
          <button type="button" onClick={() => onCopy(tracking)} aria-label={`Copy tracking number ${tracking}`}>
            Copy
          </button>
        )}
      </p>
      <ul className="customer-shipment-items">
        {(shipment.items ?? []).map((item, index) => (
          <li key={item.id ?? item.order_item_id ?? index}>
            {item.name} × {item.quantity}
            {[item.size, item.color].filter(Boolean).length > 0 && (
              <small>{[item.size, item.color].filter(Boolean).join(' · ')}</small>
            )}
            {shipment.status === 'delivered' && item.product_id > 0 && (
              <Link to={`/product/${item.product_id}`}>Buy again</Link>
            )}
          </li>
        ))}
      </ul>
      <div className="customer-shipment-amounts">
        {shipment.shipping_fee != null && <span>Shipment shipping <strong>{money.format(shipment.shipping_fee)}</strong></span>}
        {discount > 0 && <span>Allocated discount <strong>{money.format(discount)}</strong></span>}
        {shipment.cod_amount != null && <span>Shipment COD <strong>{money.format(shipment.cod_amount)}</strong></span>}
      </div>
      {children}
    </section>
  );
}
