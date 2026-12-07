import { useEffect, useRef, useState } from 'react';
import SellerShell from '../components/SellerShell';
import Icon from '../components/Icon';
import { peso } from '../hooks/sellerData';
import { pill } from '../hooks/useSeller';
import { sellerApi } from '../../api/auth';

const labelStyle = { display: 'block', marginBottom: 6, color: 'var(--muted-foreground)', fontSize: 12, fontWeight: 600 };
const overlayStyle = {
  position: 'fixed', inset: 0, zIndex: 2000, display: 'grid', placeItems: 'center',
  padding: 16, background: 'rgba(17, 24, 39, 0.55)',
};
const modalStyle = {
  width: 'min(100%, 860px)', maxHeight: '90vh', overflowY: 'auto',
  border: '1px solid var(--border)', borderRadius: 14, background: '#fff',
  padding: 'clamp(18px, 3vw, 28px)', boxShadow: '0 20px 60px rgba(17, 24, 39, 0.2)',
};

export default function InventoryPage() {
  const bodyRef = useRef(null);
  const emptyRef = useRef(null);
  const countRef = useRef(null);
  const searchRef = useRef(null);
  const tabsRef = useRef(null);
  const [filter, setFilter] = useState('All');
  const [refreshKey, setRefreshKey] = useState(0);
  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState(null);
  const [editCategories, setEditCategories] = useState([]);
  const [editLoading, setEditLoading] = useState(false);
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState('');

  useEffect(() => {
    const body = bodyRef.current;
    const empty = emptyRef.current;
    const count = countRef.current;
    const search = searchRef.current;
    const tabs = tabsRef.current;
    let products = [];
    let cancelled = false;

    const render = (loadError = '') => {
      const q = search?.value.trim().toLowerCase() || '';
      const rows = products.filter((p) =>
        (filter === 'All' || p.status === filter) && (!q || (p.sku + ' ' + p.name).toLowerCase().indexOf(q) >= 0)
      );
      const allBtn = tabs?.querySelector('[data-value="All"]');
      const activeBtn = tabs?.querySelector('[data-value="Active"]');
      const draftBtn = tabs?.querySelector('[data-value="Draft"]');
      if (allBtn) allBtn.textContent = `All products (${products.length})`;
      if (activeBtn) activeBtn.textContent = `Active (${products.filter((p) => p.status === 'Active').length})`;
      if (draftBtn) draftBtn.textContent = `Draft (${products.filter((p) => p.status === 'Draft').length})`;
      if (body) {
        body.innerHTML = rows.map((p) => (
          `<tr><td>${escapeHtml(p.sku)}</td><td>${escapeHtml(p.name)}</td><td>${escapeHtml(p.description)}</td><td>${escapeHtml(p.category || '')}</td><td>${peso(p.price)}</td><td>${p.quantity}</td><td>${p.reorderLevel}</td><td>${p.reorderQty}</td><td>${pill(p.status)}</td><td><button type="button" class="edit-btn" data-edit-id="${Number(p.id)}">Edit<span class="sr-only"> ${escapeHtml(p.name)}</span></button></td></tr>`
        )).join('');
      }
      if (empty) empty.hidden = rows.length > 0;
      if (count) count.textContent = loadError || `${rows.length} products in your catalog`;
    };

    const onTabClick = (event) => {
      const button = event.target.closest('button[data-value]');
      if (!button) return;
      tabs.querySelectorAll('button').forEach((item) => {
        item.setAttribute('aria-pressed', String(item === button));
      });
      setFilter(button.dataset.value);
    };
    const onBodyClick = (event) => {
      const button = event.target.closest('button[data-edit-id]');
      if (!button || !body.contains(button)) return;
      const id = Number(button.dataset.editId);
      if (!Number.isInteger(id) || id <= 0) return;
      setEditingId(id);
      setEditForm(null);
      setEditError('');
      setEditLoading(true);
      Promise.all([sellerApi.product(id), sellerApi.categories()])
        .then(([productResponse, categoryResponse]) => {
          if (cancelled) return;
          const product = productResponse.data?.product;
          if (!product) throw new Error('Could not load this product.');
          const savedVariants = Array.isArray(productResponse.data.variants) ? productResponse.data.variants : [];
          const salePrice = Number(product.sale_price);
          const currentPrice = Number.isFinite(salePrice) && salePrice > 0 && salePrice < product.price
            ? salePrice
            : product.price;
          const variants = savedVariants.length
            ? savedVariants.map((variant) => ({
              id: variant.id,
              name: variant.size || '',
              desc: variant.color || '',
              price: String(variant.price),
              stock: String(variant.stock),
            }))
            : [{
              id: null,
              name: 'Single item',
              desc: '',
              price: String(currentPrice),
              stock: String(product.quantity),
            }];
          setEditCategories(Array.isArray(categoryResponse.data) ? categoryResponse.data : []);
          setEditForm({
            name: product.name || '',
            description: product.description || '',
            categoryId: String(product.category_id || ''),
            status: product.status || 'draft',
            variants,
          });
        })
        .catch((error) => {
          if (!cancelled) setEditError(error.message || 'Could not load product details.');
        })
        .finally(() => {
          if (!cancelled) setEditLoading(false);
        });
    };

    tabs.addEventListener('click', onTabClick);
    body.addEventListener('click', onBodyClick);
    search.addEventListener('input', render);
    sellerApi.products({ page_size: 50 }).then(({ data }) => {
      if (cancelled) return;
      products = data.items.map((item) => ({
        ...item,
        status: item.status.charAt(0).toUpperCase() + item.status.slice(1),
      }));
      render();
    }).catch((error) => {
      if (!cancelled) render(error.message || 'Could not load products.');
    });

    return () => {
      cancelled = true;
      tabs.removeEventListener('click', onTabClick);
      body.removeEventListener('click', onBodyClick);
      search.removeEventListener('input', render);
    };
  }, [filter, refreshKey]);

  function updateVariant(index, key, value) {
    setEditForm((current) => ({
      ...current,
      variants: current.variants.map((variant, variantIndex) =>
        variantIndex === index ? { ...variant, [key]: value } : variant
      ),
    }));
  }

  async function saveProduct(event) {
    event.preventDefault();
    if (!editForm || editBusy) return;
    setEditError('');

    const variants = editForm.variants.map((variant) => ({
      id: variant.id,
      name: variant.name.trim(),
      desc: variant.desc.trim(),
      price: Number(variant.price),
      stock: Number(variant.stock),
    }));

    const invalidVariant = variants.some(
      (v) =>
        !v.name ||
        !Number.isFinite(v.price) ||
        v.price <= 0 ||
        !Number.isInteger(v.stock) ||
        v.stock < 0
    );
    if (invalidVariant) {
      setEditError(
        'Each option needs a name, a price greater than 0, and a whole-number stock of 0 or more.'
      );
      return;
    }

    setEditBusy(true);
    try {
      await sellerApi.updateProduct({
        id: editingId,
        name: editForm.name.trim(),
        description: editForm.description.trim(),
        category_id: Number(editForm.categoryId),
        price: Math.min(...variants.map((variant) => variant.price)),
        quantity: variants.reduce((total, variant) => total + variant.stock, 0),
        status: editForm.status,
        variants,
      });
      setEditingId(null);
      setEditForm(null);
      setRefreshKey((current) => current + 1);
    } catch (error) {
      setEditError(error.message || 'Could not update the product.');
    } finally {
      setEditBusy(false);
    }
  }

  function closeEditor() {
    if (editBusy) return;
    setEditingId(null);
    setEditForm(null);
    setEditError('');
  }

  return (
    <SellerShell>
      <section className="page-banner">
        <div>
          <h1>Product mo, Sis</h1>
          <p>Your catalog, stock and product details in one place.</p>
        </div>
        <a className="btn-pill" href="/seller/products/add">Add product</a>
      </section>
      <section className="panel p-3 toolbar">
        <div className="filter-tabs" id="products-tabs" role="group" aria-label="Filter products" ref={tabsRef}>
          <button type="button" className="filter-tab" data-value="All" aria-pressed="true">All products</button>
          <button type="button" className="filter-tab" data-value="Active" aria-pressed="false">Active</button>
          <button type="button" className="filter-tab" data-value="Draft" aria-pressed="false">Draft</button>
        </div>
        <label className="search-box">
          <Icon name="search" />
          <span className="sr-only">Search product</span>
          <input type="search" id="products-search" placeholder="Search product" ref={searchRef} />
        </label>
      </section>
      <section className="panel flex-col min-420">
        <div className="table-scroll">
          <table className="data-table min-820">
            <thead>
              <tr>
                <th>SKU#</th><th>Product</th><th>Product description</th><th>Category</th><th>Price</th><th>Stock</th><th>Reorder Level</th><th>Reorder quantity</th><th>Status</th><th>Action</th>
              </tr>
            </thead>
            <tbody id="products-body" ref={bodyRef}></tbody>
          </table>
          <p className="table-empty" id="products-empty" ref={emptyRef} hidden>No products match your search.</p>
        </div>
        <p className="table-count" id="products-count" ref={countRef}></p>
      </section>

      {editingId != null && (
        <div
          style={overlayStyle}
          onMouseDown={(event) => { if (event.target === event.currentTarget) closeEditor(); }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-product-title"
            style={modalStyle}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, marginBottom: 18 }}>
              <div>
                <h2 id="edit-product-title" style={{ color: 'var(--navy)', fontSize: 20, fontWeight: 700 }}>Edit product</h2>
                <p style={{ marginTop: 4, color: 'var(--muted-foreground)', fontSize: 12 }}>Update your product details, options, and stock.</p>
              </div>
              <button type="button" className="edit-btn" onClick={closeEditor} disabled={editBusy} aria-label="Close editor">×</button>
            </div>

            {editLoading ? (
              <p role="status" style={{ padding: 20, color: 'var(--muted-foreground)' }}>Loading product details…</p>
            ) : editForm ? (
              <form onSubmit={saveProduct}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: 14 }}>
                  <label>
                    <span style={labelStyle}>Product name</span>
                    <input className="control" required maxLength={180} value={editForm.name} onChange={(event) => setEditForm({ ...editForm, name: event.target.value })} />
                  </label>
                  <label>
                    <span style={labelStyle}>Category</span>
                    <select className="control" required value={editForm.categoryId} onChange={(event) => setEditForm({ ...editForm, categoryId: event.target.value })}>
                      <option value="" disabled>Choose a category</option>
                      {editCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                    </select>
                  </label>
                  <label style={{ gridColumn: '1 / -1' }}>
                    <span style={labelStyle}>Description</span>
                    <textarea className="control" maxLength={5000} value={editForm.description} onChange={(event) => setEditForm({ ...editForm, description: event.target.value })} />
                  </label>
                  <label>
                    <span style={labelStyle}>Product status</span>
                    <select className="control" value={editForm.status} onChange={(event) => setEditForm({ ...editForm, status: event.target.value })}>
                      <option value="active">Active</option>
                      <option value="draft">Draft</option>
                      <option value="inactive">Inactive</option>
                    </select>
                  </label>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, margin: '22px 0 10px' }}>
                  <div>
                    <h3 style={{ color: 'var(--navy)', fontSize: 15, fontWeight: 700 }}>Product options</h3>
                    <p style={{ marginTop: 3, color: 'var(--muted-foreground)', fontSize: 12 }}>Each option has its own price and stock.</p>
                  </div>
                  <button
                    type="button"
                    className="filter-tab"
                    disabled={editForm.variants.length >= 4}
                    onClick={() => setEditForm((current) => ({
                      ...current,
                      variants: [...current.variants, { id: null, name: '', desc: '', price: '', stock: '0' }],
                    }))}
                  >
                    Add option
                  </button>
                </div>
                <div style={{ display: 'grid', gap: 10 }}>
                  {editForm.variants.map((variant, index) => (
                    <div key={variant.id || `new-${index}`} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: 10, padding: 12, border: '1px solid var(--border)', borderRadius: 10 }}>
                      <label>
                        <span style={labelStyle}>Option name</span>
                        <input className="control" required maxLength={30} value={variant.name} onChange={(event) => updateVariant(index, 'name', event.target.value)} />
                      </label>
                      <label>
                        <span style={labelStyle}>Description</span>
                        <input className="control" maxLength={50} value={variant.desc} onChange={(event) => updateVariant(index, 'desc', event.target.value)} />
                      </label>
                      <label>
                        <span style={labelStyle}>Price</span>
                        <input className="control" required type="number" min="0.01" step="0.01" value={variant.price} onChange={(event) => updateVariant(index, 'price', event.target.value)} />
                      </label>
                      <label>
                        <span style={labelStyle}>Stock</span>
                        <input className="control" required type="number" min="0" max="1000000" step="1" value={variant.stock} onChange={(event) => updateVariant(index, 'stock', event.target.value)} />
                      </label>
                      {editForm.variants.length > 1 && (
                        <button
                          type="button"
                          className="edit-btn"
                          style={{ alignSelf: 'end', height: 44 }}
                          onClick={() => setEditForm((current) => ({
                            ...current,
                            variants: current.variants.filter((_, variantIndex) => variantIndex !== index),
                          }))}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                {editError && <p role="alert" style={{ marginTop: 14, color: 'var(--destructive)', fontSize: 13 }}>{editError}</p>}
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 22 }}>
                  <button type="button" className="filter-tab" onClick={closeEditor} disabled={editBusy}>Cancel</button>
                  <button type="submit" className="btn-pill" disabled={editBusy}>
                    {editBusy ? 'Saving…' : 'Save changes'}
                  </button>
                </div>
              </form>
            ) : (
              <div>
                {editError && <p role="alert" style={{ color: 'var(--destructive)', fontSize: 13 }}>{editError}</p>}
                <button type="button" className="filter-tab" onClick={closeEditor}>Close</button>
              </div>
            )}
          </section>
        </div>
      )}
    </SellerShell>
  );
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character]));
}