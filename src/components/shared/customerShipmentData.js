const cents = value => Math.round(Number(value) * 100);

export function independentShipments(order) {
  return (order.shipments ?? []).filter(shipment => shipment.store_id != null);
}

export function shipmentStatus(status) {
  return status ? status.replaceAll('_', ' ') : 'Unavailable';
}

export function allocatedDiscounts(order, shipments) {
  if (!shipments.length || shipments.length !== order.shipments.length ||
      order.tax == null || cents(order.tax) !== 0 || cents(order.discount) <= 0 ||
      shipments.some(shipment => shipment.shipping_fee == null || shipment.cod_amount == null ||
        !shipment.items?.length || shipment.items.some(item => item.subtotal == null))) {
    return {};
  }

  const amounts = shipments.map(shipment => ({
    id: shipment.id,
    subtotal: shipment.items.reduce((sum, item) => sum + cents(item.subtotal), 0),
    shipping: cents(shipment.shipping_fee),
    cod: cents(shipment.cod_amount),
  }));
  const sum = field => amounts.reduce((total, amount) => total + amount[field], 0);
  if (sum('subtotal') !== cents(order.subtotal) || sum('shipping') !== cents(order.shipping_fee) ||
      sum('cod') !== cents(order.total) ||
      sum('subtotal') + sum('shipping') - sum('cod') !== cents(order.discount) ||
      amounts.some(({ subtotal, shipping, cod }) => cod > subtotal + shipping || cod < shipping)) {
    return {};
  }
  return Object.fromEntries(amounts.map(({ id, subtotal, shipping, cod }) => [id, (subtotal + shipping - cod) / 100]));
}
