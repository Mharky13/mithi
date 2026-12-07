import { formatPhilippineTime } from '../../utils/philippineTime';
import { resolveMithiMediaUrl } from '../../api/mithiMediaUrl';
import { useEffect, useState } from 'react';
import SellerShell from '../components/SellerShell';
import { peso } from '../hooks/sellerData';
import { sellerApi } from '../../api/auth';

export default function ReportsPage() {
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    sellerApi.reports().then(({ data }) => {
      if (!cancelled) setReport(data);
    }).catch((error) => {
      if (!cancelled) setError(error.message || 'Could not load reports.');
    });
    return () => { cancelled = true; };
  }, []);

  const reviews = Array.isArray(report?.reviews) ? report.reviews : [];

  return (
    <SellerShell>
      <section className="page-banner">
        <div>
          <h1>Reports</h1>
          <p>Manage your shop in Mithi Seller Center.</p>
        </div>
        <span data-banner-mark></span>
      </section>
      <section className="panel">
        <h2>Reports</h2>
        <p className="panel-desc" role="status">
          {error || (report
            ? [
              `Delivered Merchandise Sales (Gross): ${peso(Number(report.sales_total))}`,
              `Orders: ${Number(report.order_count) || 0}`,
              `Products: ${Number(report.product_count) || 0}`,
              `Items in stock: ${Number(report.stock_count) || 0}`,
            ].join(' · ')
            : 'Loading your sales and inventory report…')}
        </p>
        {report && <p className="panel-desc">Gross sales count delivered merchandise before discounts and exclude shipping. Net seller earnings, COD collections, and payouts are separate figures.</p>}
      </section>

      <section className="panel">
        <h2>Customer reviews</h2>
        {!report ? (
          <p className="panel-desc" role="status">{error || 'Loading reviews…'}</p>
        ) : reviews.length === 0 ? (
          <p className="panel-desc">No reviews have been posted for your products yet.</p>
        ) : (
          <div style={{ display: 'grid', gap: 14, marginTop: 16 }}>
            {reviews.map((review) => (
              <article
                key={review.id}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '64px minmax(0, 1fr)',
                  gap: 14,
                  padding: 14,
                  border: '1px solid #f0eade',
                  borderRadius: 12,
                  background: '#fff',
                }}
              >
                {resolveMithiMediaUrl(review.product_image) ? (
                  <img
                    src={resolveMithiMediaUrl(review.product_image)}
                    alt=""
                    style={{ width: 64, height: 64, borderRadius: 10, objectFit: 'cover', background: '#faf7ee' }}
                  />
                ) : (
                  <div aria-hidden="true" style={{ width: 64, height: 64, borderRadius: 10, background: '#faf7ee' }} />
                )}
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 12, flexWrap: 'wrap' }}>
                    <strong style={{ color: 'var(--slate-d)', fontSize: 14 }}>{review.product_name}</strong>
                    <span style={{ color: 'var(--orange)', whiteSpace: 'nowrap' }} aria-label={`${review.rating} out of 5 stars`}>
                      {'★'.repeat(Math.max(0, Math.min(5, Number(review.rating) || 0)))}
                    </span>
                  </div>
                  <p style={{ margin: '7px 0 12px', color: 'var(--slate)', fontSize: 13, lineHeight: 1.55, overflowWrap: 'anywhere' }}>
                    {review.comment}
                  </p>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', color: 'var(--muted)', fontSize: 12 }}>
                    {resolveMithiMediaUrl(review.reviewer_photo) ? (
                      <img src={resolveMithiMediaUrl(review.reviewer_photo)} alt="" style={{ width: 24, height: 24, borderRadius: '50%', objectFit: 'cover' }} />
                    ) : (
                      <span aria-hidden="true" style={{ width: 24, height: 24, borderRadius: '50%', background: 'var(--orange-l)', color: 'var(--orange-d)', display: 'grid', placeItems: 'center', fontWeight: 700 }}>
                        {String(review.reviewer || '?').charAt(0).toUpperCase()}
                      </span>
                    )}
                    <span>Reviewed by {review.reviewer}</span>
                    <span aria-hidden="true">·</span>
                    {resolveMithiMediaUrl(review.seller_profile) ? (
                      <img src={resolveMithiMediaUrl(review.seller_profile)} alt="" style={{ width: 24, height: 24, borderRadius: '50%', objectFit: 'cover' }} />
                    ) : null}
                    <span>Seller: {review.seller_name}</span>
                    <span aria-hidden="true">·</span>
                    <time dateTime={review.created_at}>{formatPhilippineTime(review.created_at, { dateStyle: 'medium' })}</time>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </SellerShell>
  );
}
