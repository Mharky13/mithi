export function shipmentStatusGroup(status) {
  if (['cancelled', 'canceled'].includes(status)) return 'Cancelled';
  if (['delivered', 'complete', 'completed'].includes(status)) return 'Complete';
  return 'Pending';
}

export function shipmentStatusLabel(status) {
  const label = String(status ?? '').replaceAll('_', ' ').trim();
  return label ? label[0].toUpperCase() + label.slice(1) : 'Unavailable';
}
