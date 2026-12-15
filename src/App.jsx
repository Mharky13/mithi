import { useEffect, useRef, useState } from 'react';
import { Routes, Route, Navigate, Link, useLocation, useParams, useNavigate } from 'react-router-dom';
import Navbar from './components/shared/Navbar';
import Footer from './components/shared/Footer';
import Toast from './components/shared/Toast';
import { catalogApi, cartApi, authApi, stagePendingCart, getAuthToken } from './api/auth';
import mithiLogo from './assets/shared/mithi-circlelogo.png';
import LoginPage from './pages/LoginPage';
import HomePage from './pages/HomePage';
import VouchersPage from './pages/VouchersPage';
import RegionalFindsPage from './pages/RegionalFindsPage';
import CartPage from './pages/CartPage';
import CustomerProfilePage, { WishlistPage } from './pages/CustomerProfilePage';
import CheckoutPage from './pages/CheckoutPage';
import DeliveryStatusPage from './pages/DeliveryStatusPage';
import PurchaseHistoryPage from './pages/PurchaseHistoryPage';
import NotificationsPage from './pages/NotificationsPage';
import LastViewedPage from './pages/LastViewedPage';
import './seller/seller.css';
import SellerLoginPage from './seller-pages/pages/LoginPage';
import SignupPage from './seller-pages/pages/SignupPage';
import ShopSetupPage from './seller-pages/pages/ShopSetupPage';
import BusinessInfoPage from './seller-pages/pages/BusinessInfoPage';
import DashboardPage from './seller-pages/pages/DashboardPage';
import StoreSettingsPage from './seller-pages/pages/StoreSettingsPage';
import InventoryPage from './seller-pages/pages/InventoryPage';
import AddProductPage from './seller-pages/pages/AddProductPage';
import OrdersPage from './seller-pages/pages/OrdersPage';
import SellerNotificationsPage from './seller-pages/pages/NotificationsPage';
import SellerVouchersPage from './seller-pages/pages/VouchersPage';
import ReportsPage from './seller-pages/pages/ReportsPage';

const POLICIES = [
  {
    id: 'terms',
    label: 'Terms of Service',
    heading: 'Welcome to our Terms of Service',
    sections: [
      { id: 'introduction', title: 'Introduction', body: 'By creating an account and shopping on Mithi, you agree to use the marketplace lawfully.' },
      { id: 'accounts', title: 'User Accounts', body: 'Keep your login credentials private.' },
      { id: 'delivery-details', title: 'Delivery Details', body: 'Provide accurate delivery details.' },
      { id: 'products', title: 'Products and Availability', body: 'Prices, vouchers, and stock levels are updated regularly.' },
      { id: 'pricing', title: 'Pricing, Billing, and Payment', body: 'We may cancel orders affected by pricing errors, and any payment already made is refunded to the original method.' },
    ],
  },
  {
    id: 'privacy',
    label: 'Privacy Policy',
    title: 'Privacy Policy',
    heading: 'Your Privacy at Mithi',
    sections: [
      { id: 'information', title: 'Information We Collect', body: 'We collect only the details needed to run your account and orders: name, email, delivery address, and order history.' },
      { id: 'account-security', title: 'User Accounts', body: 'Passwords are stored as one-way hashes.' },
      { id: 'sharing', title: 'How We Use and Share Information', body: 'Your data is never sold. It is shared only with delivery partners and payment providers to complete an order.' },
      { id: 'choices', title: 'Your Privacy Choices', body: 'You can ask us to delete your account at any time.' },
    ],
  },
  {
    id: 'shipping',
    label: 'Shipping Policy',
    title: 'Shipping & Delivery',
    heading: 'Shipping and Delivery',
    sections: [
      { id: 'delivery-estimates', title: 'Delivery Estimates', body: 'Orders within Zambales and nearby provinces arrive in 2–4 working days. Remote regional finds may take up to 7 working days.' },
      { id: 'shipping-fees', title: 'Shipping Fees', body: 'Shipping is computed at checkout.' },
      { id: 'tracking', title: 'Order Tracking', body: 'You can follow every order from Delivery Status.' },
      { id: 'cash-on-delivery', title: 'Cash-on-Delivery', body: 'Cash-on-delivery orders are paid to the courier upon arrival.' },
    ],
  },
  {
    id: 'return',
    label: 'Return Policy',
    title: 'Returns & Refunds',
    heading: 'Returns and Refunds',
    sections: [
      { id: 'eligibility', title: 'Return Eligibility', body: 'You may request a return within 7 days of delivery if an item arrives damaged, defective, or noticeably different from its listing.' },
      { id: 'refunds', title: 'Refund Processing', body: 'Approved refunds go back to your original payment method within 5–10 working days.' },
      { id: 'requests', title: 'Requesting Help', body: 'Open a request from Purchase History or message us through Notifications.' },
    ],
  },
];

function TermsPage() {
  const { hash } = useLocation();
  const navigate = useNavigate();
  const readingRef = useRef(null);
  const [activePolicyId, setActivePolicyId] = useState(() => {
    const hashId = hash.slice(1);
    return POLICIES.some(policy => policy.id === hashId) ? hashId : POLICIES[0].id;
  });
  const activePolicy = POLICIES.find(policy => policy.id === activePolicyId) || POLICIES[0];
  const [activeSectionId, setActiveSectionId] = useState(() => activePolicy.sections[0]?.id || '');
  const policyIndex = POLICIES.findIndex(policy => policy.id === activePolicy.id);

  useEffect(() => {
    const hashId = hash.slice(1);
    const policy = POLICIES.find(item => item.id === hashId);
    if (policy) {
      setActivePolicyId(policy.id);
      setActiveSectionId(policy.sections[0]?.id || '');
      readingRef.current?.scrollTo({ top: 0 });
    }
  }, [hash]);

  function selectPolicy(policyId) {
    const policy = POLICIES.find(item => item.id === policyId);
    if (!policy) return;
    setActivePolicyId(policy.id);
    setActiveSectionId(policy.sections[0]?.id || '');
    readingRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    navigate(`/terms#${policy.id}`);
  }

  function selectSection(sectionId) {
    setActiveSectionId(sectionId);
    document.getElementById(`policy-${activePolicy.id}-${sectionId}`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  return (
    <>
      <main className="policy-page">
        <section className="policy-hero">
          <div className="policy-hero-top">
            <div className="policy-back-group">
              <Link to="/home" className="policy-brand" aria-label="Mithi home">
                <img src={mithiLogo} alt="" />
              </Link>
              <Link to="/home" className="policy-back">‹ <span>Back</span></Link>
            </div>
            <nav className="policy-quick-links" aria-label="Quick links">
              <Link to="/home">Home</Link>
              <Link to="/regional-finds">Shop</Link>
              <Link to="/purchase-history">Orders</Link>
              <Link to="/profile">Profile</Link>
            </nav>
          </div>
          <h1>Terms of Service</h1>
          <p>Clear information about shopping, payments, privacy, and returns on Mithi.</p>
          <nav className="policy-tabs" aria-label="Policies">
            {POLICIES.map(policy => (
              <button
                key={policy.id}
                type="button"
                className={activePolicy.id === policy.id ? 'active' : ''}
                aria-current={activePolicy.id === policy.id ? 'page' : undefined}
                onClick={() => selectPolicy(policy.id)}
              >
                {policy.label || policy.title}
              </button>
            ))}
          </nav>
        </section>

        <div className="policy-layout">
          <aside className="policy-toc">
            <h2>Table of Contents</h2>
            <nav aria-label={`${activePolicy.label || activePolicy.title} sections`}>
              {activePolicy.sections.map((section, index) => (
                <button
                  key={section.id}
                  type="button"
                  className={activeSectionId === section.id ? 'active' : ''}
                  aria-current={activeSectionId === section.id ? 'location' : undefined}
                  onClick={() => selectSection(section.id)}
                >
                  <span className="policy-toc-icon" aria-hidden="true">{index === 0 ? 'ⓘ' : '▣'}</span>
                  <span>{section.title}</span>
                </button>
              ))}
            </nav>
          </aside>

          <article className="policy-reading-pane" ref={readingRef} aria-label={activePolicy.label || activePolicy.title}>
            <div className="policy-reading-content">
              <p className="policy-count">Policy {policyIndex + 1} of {POLICIES.length}: {activePolicy.label || activePolicy.title}</p>
              <p className="policy-updated">Last updated: October 2026</p>
              <h2>{activePolicy.heading || activePolicy.title}</h2>
              <p className="policy-welcome">Welcome to Mithi ("we," "us," or "our").</p>
              {activePolicy.sections.map(section => (
                <section
                  key={section.id}
                  id={`policy-${activePolicy.id}-${section.id}`}
                  className="policy-section"
                  onMouseEnter={() => setActiveSectionId(section.id)}
                >
                  <h3>{section.title}</h3>
                  <p>{section.body}</p>
                </section>
              ))}
            </div>
          </article>
        </div>
      </main>
      <Footer />
    </>
  );
}

const peso = n => '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2 });

const reviewDate = iso => {
  const parsed = new Date(String(iso).replace(' ', 'T') + 'Z');
  return Number.isNaN(parsed.getTime())
    ? String(iso)
    : parsed.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
};

const initials = name => String(name || '?').split(' ').filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase();

const FIELD_LABEL = {
  font: "700 11px/1 'Montserrat', sans-serif",
  letterSpacing: '.08em',
  textTransform: 'uppercase',
  color: 'var(--muted)',
  marginBottom: 8,
};

const MAX_REVIEW_IMAGE_BYTES = 5 * 1024 * 1024;
const API_BASE = (import.meta.env.VITE_API_URL || 'https://mithi-kgae.onrender.com').replace(/\/+$/, '');

function resolveMediaUrl(url) {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:')
  ) {
    return trimmed;
  }
  return `${API_BASE}${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
}

async function fetchFlashSaleForProduct(productId) {
  const numId = Number(productId);
  if (!Number.isSafeInteger(numId) || numId <= 0) return null;
  try {
    const res = await fetch(`${API_BASE}/flash_sales.php`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'list' }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false || !Array.isArray(data.flash_sales)) return null;
    return data.flash_sales.find(sale => Number(sale.product_id) === numId) || null;
  } catch {
    return null;
  }
}

async function postAuthReview(payload, file = null) {
  const token = (getAuthToken() || '').trim();
  const headers = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let body;
  if (file instanceof File) {
    const formData = new FormData();
    Object.entries(payload).forEach(([key, value]) => {
      if (value !== undefined && value !== null) {
        formData.append(key, String(value));
      }
    });
    formData.append('photo', file);
    body = formData;
  } else {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(payload);
  }

  const response = await fetch(`${API_BASE}/login.php`, {
    method: 'POST',
    credentials: 'include',
    headers,
    body,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success === false) {
    const err = new Error(data.message || 'Review request failed.');
    err.status = response.status;
    throw err;
  }
  return data;
}

function ProductDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const reviewFileInputRef = useRef(null);
  const [product, setProduct] = useState(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [variantId, setVariantId] = useState(null);
  const [qty, setQty] = useState(1);
  const [activeImage, setActiveImage] = useState(0);
  const [brokenImages, setBrokenImages] = useState({});
  const [logoBroken, setLogoBroken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [wishlistBusy, setWishlistBusy] = useState(false);
  const [wishlistState, setWishlistState] = useState({ productId: null, saved: false });
  const [toast, setToast] = useState({ message: '', type: 'info' });
  const [related, setRelated] = useState([]);
  const [reviewRating, setReviewRating] = useState(0);
  const [reviewText, setReviewText] = useState('');
  const [reviewImagePreview, setReviewImagePreview] = useState('');
  const [reviewImageFile, setReviewImageFile] = useState(null);
  const [editingReviewId, setEditingReviewId] = useState(null);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [userCarts, setUserCarts] = useState([]);
  const [cartModalOpen, setCartModalOpen] = useState(false);
  const [newCartName, setNewCartName] = useState('');
  const [creatingCart, setCreatingCart] = useState(false);

  async function refreshProductAndReviews(productId) {
    const [res, flashSale] = await Promise.all([
      catalogApi.product(productId),
      fetchFlashSaleForProduct(productId),
    ]);
    const found = res.data?.[0];
    if (!found) return null;

    let mergedReviews = (found.reviews || []).map(r => {
      const rawName = r.reviewer || r.author_name || [r.first_name, r.last_name].filter(Boolean).join(' ') || 'Customer';
      const rawImg = r.image_url || r.image || r.photo_url || null;
      return {
        ...r,
        reviewer: rawName,
        image_url: resolveMediaUrl(rawImg) || null,
      };
    });

    let summary = found.review_summary || {
      count: found.review_count ?? mergedReviews.length,
      average: found.rating ?? 0,
    };

    try {
      const listRes = await postAuthReview({ action: 'review_list', product_id: Number(found.id) });
      const payload = listRes.summary && Array.isArray(listRes.summary.reviews) ? listRes.summary : listRes;
      if (Array.isArray(payload.reviews)) {
        const listById = new Map(payload.reviews.map(r => [Number(r.id), r]));
        const baseList = payload.reviews.length > 0 ? payload.reviews : mergedReviews;
        mergedReviews = baseList.map(r => {
          const fromList = listById.get(Number(r.id)) || r;
          const rawName =
            fromList.reviewer ||
            fromList.author_name ||
            [fromList.first_name, fromList.last_name].filter(Boolean).join(' ') ||
            r.reviewer ||
            'Customer';
          const rawImg = fromList.image_url || fromList.image || fromList.photo_url || r.image_url || null;
          return {
            ...r,
            ...fromList,
            reviewer: rawName,
            image_url: resolveMediaUrl(rawImg) || null,
            is_owner: Boolean(fromList.is_owner ?? r.is_owner),
          };
        });
      }
      if (typeof payload.total_reviews === 'number') {
        summary = {
          count: payload.total_reviews,
          average: Number(payload.average_rating ?? summary.average ?? 0),
        };
      }
    } catch {
      // Keep product endpoint reviews if review_list is unavailable
    }

    const activeFlashSale =
      flashSale ||
      (found.flash_price != null && Number(found.flash_price) > 0
        ? {
            flash_sale_id: Number(found.flash_sale_id) || null,
            flash_price: Number(found.flash_price),
            original_price: Number(found.original_price ?? found.base_price ?? found.price) || 0,
            flash_stock: Number(found.flash_stock) || 0,
            ends_at: found.ends_at || null,
          }
        : null);

    const updatedProduct = {
      ...found,
      rating: summary.average,
      review_count: summary.count,
      reviews: mergedReviews,
      review_summary: summary,
      active_flash_sale: activeFlashSale,
      flash_price: activeFlashSale ? Number(activeFlashSale.flash_price) : null,
      flash_stock: activeFlashSale ? Number(activeFlashSale.flash_stock) : null,
      ends_at: activeFlashSale ? activeFlashSale.ends_at : null,
    };
    setProduct(updatedProduct);
    setRelated(res.related || []);
    return updatedProduct;
  }

  useEffect(() => {
    let cancelled = false;
    window.scrollTo({ top: 0 });
    setLoading(true);
    setNotFound(false);
    setProduct(null);
    setRelated([]);
    setBrokenImages({});
    setLogoBroken(false);
    setReviewRating(0);
    setReviewText('');
    setReviewImagePreview('');
    setReviewImageFile(null);
    if (reviewFileInputRef.current) reviewFileInputRef.current.value = '';
    setEditingReviewId(null);

    refreshProductAndReviews(id)
      .then(found => {
        if (cancelled) return;
        if (!found) {
          setNotFound(true);
          return;
        }
        authApi.profile()
          .then(profile => {
            if (!cancelled) {
              setWishlistState({
                productId: Number(found.id),
                saved: (profile.wishlist || []).some(item => Number(item.product_id) === Number(found.id)),
              });
            }
          })
          .catch(error => {
            if (!cancelled && error.status !== 401) {
              setToast({ message: error.message || 'Could not load your wishlist.', type: 'error' });
            }
          });
        setActiveImage(0);
        setQty(1);
        const list = found.variants || [];
        const firstAvailable = list.find(v => v.stock > 0) || list[0];
        setVariantId(firstAvailable ? firstAvailable.id : null);
      })
      .catch(() => {
        if (!cancelled) setNotFound(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [id]);

  const variants = product?.variants || [];
  const selectedVariant = variants.find(v => v.id === variantId) || null;
  const activeFlash =
    product?.active_flash_sale ||
    (product?.flash_price != null && Number(product.flash_price) > 0
      ? {
          flash_price: Number(product.flash_price),
          original_price: Number(product.original_price ?? product.base_price ?? product.price) || 0,
          flash_stock: Number(product.flash_stock) || 0,
          ends_at: product.ends_at || null,
        }
      : null);
  const hasFlashSale =
    activeFlash &&
    Number(activeFlash.flash_price) > 0 &&
    (!activeFlash.ends_at || new Date(String(activeFlash.ends_at).replace(' ', 'T')).getTime() > Date.now());

  const baseUnitPrice = selectedVariant
    ? Number(selectedVariant.price)
    : Number(product?.price ?? 0);
  const unitPrice = hasFlashSale
    ? Math.min(baseUnitPrice > 0 ? baseUnitPrice : Number(activeFlash.flash_price), Number(activeFlash.flash_price))
    : baseUnitPrice;

  const baseAvailable = selectedVariant ? Number(selectedVariant.stock) : Number(product?.stock ?? 0);
  const available =
    hasFlashSale && Number(activeFlash.flash_stock) > 0
      ? Math.min(baseAvailable > 0 ? baseAvailable : Number(activeFlash.flash_stock), Number(activeFlash.flash_stock))
      : baseAvailable;

  const rawComparePrice = hasFlashSale
    ? Number(
        activeFlash.original_price ||
          product?.original_price ||
          product?.base_price ||
          baseUnitPrice,
      )
    : !selectedVariant
      ? (product?.sale_price && product.sale_price < product.base_price
          ? product.base_price
          : (product?.base_price && unitPrice < Number(product.base_price) ? Number(product.base_price) : 0))
      : (selectedVariant.price < (product?.price ?? 0)
          ? (product?.price ?? 0)
          : (product?.base_price && unitPrice < Number(product.base_price) ? Number(product.base_price) : 0));
  const comparePrice = rawComparePrice > unitPrice ? rawComparePrice : 0;
  const discount = comparePrice > 0 && unitPrice < comparePrice
    ? Math.round((1 - unitPrice / comparePrice) * 100)
    : 0;
  const gallery = product
    ? (product.images?.length ? product.images : (product.image ? [{ url: product.image, alt: product.name }] : []))
    : [];
  const currentImage = gallery[Math.min(activeImage, Math.max(0, gallery.length - 1))];
  const wishlisted = wishlistState.productId === Number(product?.id) && wishlistState.saved;

  async function executeAddToCart(buyNow, targetCartId = null) {
    setBusy(true);
    try {
      const cart = await cartApi.add(
        product.id,
        qty,
        selectedVariant ? selectedVariant.id : null,
        targetCartId
      );
      if (Array.isArray(cart?.data?.carts)) {
        setUserCarts(cart.data.carts);
        const totalBadge = cart.data.carts.reduce((sum, c) => sum + Number(c.item_count || 0), 0);
        window.dispatchEvent(new CustomEvent('mithi:cart', { detail: { count: totalBadge } }));
      }
      if (buyNow) {
        const cartItem = (cart.data?.items || []).find(item =>
          Number(item.product_id) === Number(product.id)
          && (item.variant_id == null ? null : Number(item.variant_id)) === (selectedVariant ? Number(selectedVariant.id) : null)
        );
        if (!cartItem) {
          throw new Error('The product was added, but could not be found in your cart. Please check out from your cart.');
        }
        navigate('/checkout', { state: { cartItemIds: [Number(cartItem.cart_item_id)], cartId: targetCartId } });
        return;
      }
      const chosenCart = (cart?.data?.carts || userCarts).find(c => Number(c.id) === Number(targetCartId));
      setCartModalOpen(false);
      setToast({
        message: chosenCart ? `${product.name} added to ${chosenCart.name}.` : `${product.name} added to cart.`,
        type: 'success',
      });
    } catch (err) {
      if (err.status === 401) {
        stagePendingCart(product);
        setToast({ message: `Log in and we'll drop ${product.name} straight into your cart.`, type: 'info' });
        setTimeout(() => navigate('/login'), 700);
      } else {
        setToast({ message: err.message, type: 'error' });
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleCart(buyNow) {
    if (!product || busy) return;
    if (variants.length > 0 && !selectedVariant) {
      setToast({ message: 'Choose an option first.', type: 'info' });
      return;
    }
    if (available <= 0) {
      setToast({ message: 'This item is out of stock.', type: 'info' });
      return;
    }
    if (buyNow) {
      await executeAddToCart(true, null);
      return;
    }
    setBusy(true);
    try {
      const res = await cartApi.get();
      setUserCarts(res?.data?.carts || []);
      setNewCartName('');
      setCartModalOpen(true);
    } catch (err) {
      if (err.status === 401) {
        stagePendingCart(product);
        setToast({ message: `Log in and we'll drop ${product.name} straight into your cart.`, type: 'info' });
        setTimeout(() => navigate('/login'), 700);
      } else {
        setToast({ message: err.message, type: 'error' });
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateCartAndAdd(e) {
    e.preventDefault();
    if (!newCartName.trim() || creatingCart) return;
    setCreatingCart(true);
    try {
      const created = await cartApi.createCart(newCartName.trim());
      const createdId = created?.data?.active_cart_id;
      if (Array.isArray(created?.data?.carts)) setUserCarts(created.data.carts);
      await executeAddToCart(false, createdId);
    } catch (err) {
      setToast({ message: err.message || 'Could not create cart.', type: 'error' });
    } finally {
      setCreatingCart(false);
    }
  }

  async function handleWishlist() {
    if (!product || wishlistBusy) return;
    const wasSaved = wishlisted;
    setWishlistBusy(true);
    try {
      if (wasSaved) await authApi.removeWishlist(product.id);
      else await authApi.addWishlist(product.id);
      setWishlistState({ productId: Number(product.id), saved: !wasSaved });
      window.dispatchEvent(new CustomEvent('mithi:wishlist', {
        detail: { productId: product.id, saved: !wasSaved },
      }));
      setToast({
        message: wasSaved ? 'Removed from your wishlist.' : 'Added to your wishlist.',
        type: 'success',
      });
    } catch (error) {
      if (error.status === 401) {
        setToast({ message: 'Log in to save products to your wishlist.', type: 'info' });
        setTimeout(() => navigate('/login'), 700);
      } else {
        setToast({ message: error.message || 'Could not update your wishlist.', type: 'error' });
      }
    } finally {
      setWishlistBusy(false);
    }
  }

  function handleReviewImageChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
      setToast({ message: 'Please select a JPG, PNG, or WebP photo.', type: 'info' });
      e.target.value = '';
      return;
    }
    if (file.size > MAX_REVIEW_IMAGE_BYTES) {
      setToast({ message: 'Review photo must be 5 MB or smaller.', type: 'info' });
      e.target.value = '';
      return;
    }
    setReviewImageFile(file);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setReviewImagePreview(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  function clearReviewImage() {
    setReviewImagePreview('');
    setReviewImageFile(null);
    if (reviewFileInputRef.current) reviewFileInputRef.current.value = '';
  }

  function startEditReview(rv) {
    setEditingReviewId(Number(rv.id));
    setReviewRating(Number(rv.rating) || 5);
    setReviewText(rv.comment || '');
    setReviewImagePreview(rv.image_url || '');
    setReviewImageFile(null);
    if (reviewFileInputRef.current) reviewFileInputRef.current.value = '';
  }

  function cancelEditReview() {
    setEditingReviewId(null);
    setReviewRating(0);
    setReviewText('');
    setReviewImagePreview('');
    setReviewImageFile(null);
    if (reviewFileInputRef.current) reviewFileInputRef.current.value = '';
  }

  async function submitReview() {
    if (!product || reviewBusy) return;
    if (reviewRating < 1) {
      setToast({ message: 'Pick a star rating first.', type: 'info' });
      return;
    }
    const comment = reviewText.trim();
    if (comment.length < 4) {
      setToast({ message: 'Write at least a few words about the product.', type: 'info' });
      return;
    }
    setReviewBusy(true);
    try {
      if (editingReviewId) {
        await postAuthReview(
          {
            action: 'review_update',
            review_id: editingReviewId,
            rating: reviewRating,
            comment,
          },
          reviewImageFile
        );
        await refreshProductAndReviews(id);
        cancelEditReview();
        setToast({ message: 'Review updated.', type: 'success' });
      } else {
        await postAuthReview(
          {
            action: 'review',
            product_id: Number(product.id),
            rating: reviewRating,
            comment,
          },
          reviewImageFile
        );
        await refreshProductAndReviews(id);
        cancelEditReview();
        setToast({ message: 'Thanks! Your review is now live.', type: 'success' });
      }
    } catch (err) {
      if (err.status === 401) {
        setToast({ message: 'Log in to write a review.', type: 'info' });
        setTimeout(() => navigate('/login'), 700);
      } else {
        setToast({ message: err.message, type: 'error' });
      }
    } finally {
      setReviewBusy(false);
    }
  }

  async function deleteReview(reviewId) {
    if (!product || reviewBusy) return;
    setReviewBusy(true);
    try {
      await postAuthReview({ action: 'review_delete', review_id: Number(reviewId) });
      await refreshProductAndReviews(id);
      if (Number(editingReviewId) === Number(reviewId)) {
        cancelEditReview();
      }
      setToast({ message: 'Review deleted.', type: 'info' });
    } catch (err) {
      if (err.status === 401) {
        setToast({ message: 'Log in to delete a review.', type: 'info' });
        setTimeout(() => navigate('/login'), 700);
      } else {
        setToast({ message: err.message, type: 'error' });
      }
    } finally {
      setReviewBusy(false);
    }
  }

  let body;
  if (loading) {
    body = (
      <div style={{ background: '#fff', border: '1px solid #f0eade', borderRadius: 20, padding: 48, textAlign: 'center', color: 'var(--muted)' }}>
        Loading product…
      </div>
    );
  } else if (notFound || !product) {
    body = (
      <div style={{ background: '#fff', border: '1px solid #f0eade', borderRadius: 20, padding: 48, textAlign: 'center' }}>
        <h1 style={{ fontFamily: "'Montserrat Alternates', sans-serif", fontSize: 24, fontWeight: 900, color: 'var(--slate)', marginBottom: 8 }}>
          Product not found
        </h1>
        <p style={{ color: 'var(--muted)', fontSize: 14, marginBottom: 18 }}>
          This listing may have sold out or been removed.
        </p>
        <button type="button" className="buy" onClick={() => navigate('/home')}>Browse products</button>
      </div>
    );
  } else {
    const store = product.store_info || {};
    body = (
      <>
        <nav aria-label="Breadcrumb" style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 18 }}>
          <Link to="/" style={{ color: 'var(--slate)', textDecoration: 'none' }}>Home</Link>
          <span style={{ margin: '0 8px' }}>&gt;</span>
          <span style={{ color: 'var(--muted)' }}>{product.category}</span>
          <span style={{ margin: '0 8px' }}>&gt;</span>
          <span style={{ color: 'var(--slate-d)', fontWeight: 600 }}>{product.name}</span>
        </nav>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', gap: 22, alignItems: 'start' }}>
          <section style={{ background: '#fff', border: '1px solid #f0eade', borderRadius: 20, padding: 14, boxShadow: 'var(--shadow-sm)' }}>
            <div style={{ position: 'relative', aspectRatio: '1 / 1', borderRadius: 14, overflow: 'hidden', background: '#f0eade', display: 'grid', placeItems: 'center' }}>
              {currentImage && !brokenImages[currentImage.url] ? (
                <img
                  src={resolveMediaUrl(currentImage.url)}
                  alt={currentImage.alt || product.name}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                  onError={() => setBrokenImages(prev => ({ ...prev, [currentImage.url]: true }))}
                />
              ) : (
                <span style={{ fontSize: 15, color: '#8b969f', padding: '0 24px', textAlign: 'center' }}>{product.name}</span>
              )}
              {discount > 0 && (
                <span style={{ position: 'absolute', top: 12, left: 12, background: 'var(--orange)', color: '#fff', font: "700 12px/1 'Montserrat', sans-serif", padding: '6px 10px', borderRadius: 999 }}>
                  -{discount}%
                </span>
              )}
              <span style={{ position: 'absolute', top: 12, right: 12, background: 'rgba(255,255,255,.92)', color: 'var(--slate-d)', font: "600 11px/1 'Montserrat', sans-serif", padding: '6px 10px', borderRadius: 999 }}>
                {product.region}
              </span>
            </div>
            {gallery.length > 1 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
                {gallery.map((img, index) => (
                  <button
                    key={img.url + index}
                    type="button"
                    onClick={() => setActiveImage(index)}
                    aria-label={`View image ${index + 1}`}
                    style={{
                      width: 62, height: 62, borderRadius: 10, overflow: 'hidden', padding: 0,
                      border: index === activeImage ? '2px solid var(--orange)' : '1px solid #eadfc9',
                      background: '#f0eade', cursor: 'pointer',
                    }}
                  >
                    {brokenImages[img.url] ? (
                      <span style={{ fontSize: 9, color: '#8b969f' }}>{index + 1}</span>
                    ) : (
                      <img src={resolveMediaUrl(img.url)} alt={img.alt || product.name} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} onError={() => setBrokenImages(prev => ({ ...prev, [img.url]: true }))} />
                    )}
                  </button>
                ))}
              </div>
            )}
          </section>

          <section style={{ background: '#fff', border: '1px solid #f0eade', borderRadius: 20, padding: 'clamp(18px,2.4vw,28px)', boxShadow: 'var(--shadow-sm)' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--orange-d)', background: 'var(--orange-l)', padding: '5px 10px', borderRadius: 999 }}>{product.category}</span>
              {product.brand && <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--slate-d)', background: '#f6f1e6', padding: '5px 10px', borderRadius: 999 }}>{product.brand}</span>}
            </div>
            <h1 style={{ fontFamily: "'Montserrat Alternates', sans-serif", fontSize: 'clamp(22px,3vw,30px)', fontWeight: 900, lineHeight: 1.25, color: 'var(--slate)', margin: '0 0 10px' }}>
              {product.name}
            </h1>
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10, fontSize: 13, color: 'var(--muted)', marginBottom: 16 }}>
              {product.review_count > 0 && (
                <span style={{ color: 'var(--orange)', fontWeight: 700 }}>
                  ★ {Number(product.rating).toFixed(1)}
                </span>
              )}
              <span>
                {product.review_count > 0
                  ? `${product.review_count} review${product.review_count === 1 ? '' : 's'}`
                  : 'No reviews yet'}
              </span>
              <span>{product.sold_count} sold</span>
            </div>

            <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: 10, paddingBottom: 16, borderBottom: '1px solid #f0eade' }}>
              <strong style={{ font: "800 clamp(26px,3.4vw,34px)/1 'Montserrat', sans-serif", color: 'var(--orange)' }}>{peso(unitPrice)}</strong>
              {comparePrice > 0 && (
                <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--muted)', textDecoration: 'line-through' }}>{peso(comparePrice)}</span>
              )}
              {discount > 0 && (
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--orange-d)', background: 'var(--orange-l)', padding: '4px 9px', borderRadius: 999 }}>Save {discount}%</span>
              )}
            </div>

            {variants.length > 0 && (
              <div style={{ marginTop: 18 }}>
                <div style={FIELD_LABEL}>Choose an option</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {variants.map(v => {
                    const label = [v.size, v.color].filter(Boolean).join(' · ') || v.sku || 'Option';
                    const active = v.id === variantId;
                    const disabled = v.stock <= 0;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => { setVariantId(v.id); setQty(1); }}
                        style={{
                          padding: '9px 14px',
                          borderRadius: 12,
                          border: active ? '1.5px solid var(--orange)' : '1.5px solid #eadfc9',
                          background: active ? 'var(--orange-l)' : '#fff',
                          color: active ? 'var(--orange-d)' : 'var(--slate-d)',
                          font: "600 13px/1.2 'Montserrat', sans-serif",
                          textDecoration: disabled ? 'line-through' : 'none',
                          cursor: disabled ? 'not-allowed' : 'pointer',
                          opacity: disabled ? 0.5 : 1,
                        }}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div style={{ marginTop: 18 }}>
              <div style={FIELD_LABEL}>Quantity</div>
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <button
                    type="button"
                    onClick={() => setQty(q => Math.max(1, q - 1))}
                    disabled={qty <= 1}
                    aria-label="Decrease quantity"
                    style={{ width: 36, height: 36, borderRadius: 10, border: '1px solid #eadfc9', background: '#fff', color: 'var(--slate-d)', fontSize: 18, fontWeight: 700, cursor: qty <= 1 ? 'not-allowed' : 'pointer', opacity: qty <= 1 ? 0.45 : 1 }}
                  >
                    −
                  </button>
                  <span style={{ minWidth: 34, textAlign: 'center', fontWeight: 700, color: 'var(--slate)' }}>{qty}</span>
                  <button
                    type="button"
                    onClick={() => setQty(q => Math.min(Math.max(1, available), q + 1))}
                    disabled={qty >= available}
                    aria-label="Increase quantity"
                    style={{ width: 36, height: 36, borderRadius: 10, border: '1px solid #eadfc9', background: '#fff', color: 'var(--slate-d)', fontSize: 18, fontWeight: 700, cursor: qty >= available ? 'not-allowed' : 'pointer', opacity: qty >= available ? 0.45 : 1 }}
                  >
                    +
                  </button>
                </div>
                <span style={{ fontSize: 12, fontWeight: 600, color: available > 0 ? (available <= 5 ? 'var(--orange-d)' : 'var(--muted)') : '#c0392b' }}>
                  {available > 0 ? (available <= 5 ? `Only ${available} left` : `${available} in stock`) : 'Out of stock'}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleWishlist}
              disabled={wishlistBusy}
              aria-pressed={wishlisted}
              style={{
                marginTop: 18,
                padding: '9px 16px',
                border: '1px solid #eadfc9',
                borderRadius: 999,
                background: '#fff',
                color: wishlisted ? '#d83b48' : 'var(--slate-d)',
                font: "600 13px/1 'Montserrat', sans-serif",
                cursor: wishlistBusy ? 'wait' : 'pointer',
                opacity: wishlistBusy ? 0.7 : 1,
              }}
            >
              {wishlistBusy ? 'Saving…' : wishlisted ? '♥ Saved to Wishlist' : '♡ Add to Wishlist'}
            </button>

            <div className="product-actions" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 22 }}>
              <button
                type="button"
                onClick={() => handleCart(false)}
                disabled={busy || available <= 0}
                style={{
                  flex: '1 1 160px', padding: '13px 26px', borderRadius: 999, cursor: busy || available <= 0 ? 'not-allowed' : 'pointer',
                  background: '#fff', color: 'var(--orange-d)', border: '1.5px solid rgba(223,141,22,.55)',
                  font: "700 14px/1 'Montserrat', sans-serif", opacity: busy || available <= 0 ? 0.6 : 1,
                }}
              >
                Add to Cart
              </button>
              <button type="button" className="buy" onClick={() => handleCart(true)} disabled={busy || available <= 0} style={{ flex: '1 1 160px', padding: '13px 26px', opacity: busy || available <= 0 ? 0.6 : 1 }}>
                Buy Now
              </button>
            </div>
          </section>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 22, alignItems: 'start', marginTop: 22 }}>
          <section style={{ background: '#fff', border: '1px solid #f0eade', borderRadius: 20, padding: 'clamp(16px,2.2vw,24px)', boxShadow: 'var(--shadow-sm)' }}>
            <div style={FIELD_LABEL}>Sold by</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              {store.logo_url && !logoBroken ? (
                <img
                  src={resolveMediaUrl(store.logo_url)}
                  alt={store.name}
                  onError={() => setLogoBroken(true)}
                  style={{ width: 52, height: 52, borderRadius: 14, objectFit: 'cover', background: 'var(--orange-l)', flex: 'none' }}
                />
              ) : (
                <span style={{ width: 52, height: 52, borderRadius: 14, background: 'var(--orange-l)', color: 'var(--orange-d)', display: 'grid', placeItems: 'center', font: "800 22px/1 'Montserrat Alternates', sans-serif", flex: 'none' }}>
                  {(store.name || product.store || '?').charAt(0)}
                </span>
              )}
              <div style={{ minWidth: 0 }}>
                <div style={{ font: "700 15px/1.3 'Montserrat', sans-serif", color: 'var(--slate)' }}>{store.name || product.store}</div>
                <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 3 }}>
                  {store.region || product.region} · <span style={{ color: 'var(--orange)', fontWeight: 700 }}>★ {Number(store.rating ?? product.rating).toFixed(1)}</span>
                </div>
              </div>
            </div>
            {store.description && (
              <p style={{ fontSize: 13, color: 'var(--slate-d)', lineHeight: 1.7, margin: '14px 0 0' }}>{store.description}</p>
            )}
            <button
              type="button"
              onClick={() => store.id
                ? navigate(`/shop/${store.id}`)
                : navigate(`/home?q=${encodeURIComponent(store.name || product.store)}`)}
              style={{ marginTop: 16, padding: '10px 18px', borderRadius: 999, border: '1px solid rgba(223,141,22,.45)', background: 'var(--orange-l)', color: 'var(--orange-d)', font: "700 13px/1 'Montserrat', sans-serif", cursor: 'pointer' }}
            >
              Visit shop
            </button>
          </section>

          <section style={{ background: '#fff', border: '1px solid #f0eade', borderRadius: 20, padding: 'clamp(16px,2.2vw,24px)', boxShadow: 'var(--shadow-sm)' }}>
            <h2 style={{ fontFamily: "'Montserrat', sans-serif", fontSize: 17, fontWeight: 700, color: 'var(--slate)', margin: '0 0 10px' }}>Product description</h2>
            <p style={{ fontSize: 14, color: 'var(--slate-d)', lineHeight: 1.8, whiteSpace: 'pre-line', margin: 0 }}>
              {product.description || 'The seller has not added a description for this item yet.'}
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 28px', marginTop: 18, paddingTop: 14, borderTop: '1px solid #f0eade', fontSize: 12, color: 'var(--muted)' }}>
              <span>Category: <strong style={{ color: 'var(--slate-d)' }}>{product.category}</strong></span>
              <span>Ships from: <strong style={{ color: 'var(--slate-d)' }}>{product.region}</strong></span>
              {product.brand && <span>Brand: <strong style={{ color: 'var(--slate-d)' }}>{product.brand}</strong></span>}
            </div>
          </section>
        </div>

        <section style={{ background: '#fff', border: '1px solid #f0eade', borderRadius: 20, padding: 'clamp(16px,2.2vw,24px)', boxShadow: 'var(--shadow-sm)', marginTop: 22 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
            <h2 style={{ fontFamily: "'Montserrat', sans-serif", fontSize: 17, fontWeight: 700, color: 'var(--slate)', margin: 0 }}>
              Ratings &amp; comments
            </h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <strong style={{ font: "800 24px/1 'Montserrat', sans-serif", color: 'var(--orange)' }}>
                {Number(product.review_summary?.average ?? 0).toFixed(1)}
              </strong>
              <span style={{ color: 'var(--orange)', fontSize: 15, letterSpacing: 1 }}>
                {[1, 2, 3, 4, 5].map(star => (
                  <span key={star} style={{ opacity: star <= Math.round(product.review_summary?.average ?? 0) ? 1 : 0.25 }}>★</span>
                ))}
              </span>
              <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                {product.review_summary?.count ?? 0} review{(product.review_summary?.count ?? 0) === 1 ? '' : 's'}
              </span>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 290px), 1fr))', gap: 20, alignItems: 'start' }}>
            <div style={{ minWidth: 0, background: '#faf7ee', border: '1px solid #efe6d4', borderRadius: 14, padding: 16 }}>
              <div style={FIELD_LABEL}>{editingReviewId ? 'Edit your review' : 'Write a review'}</div>
              <div style={{ display: 'flex', gap: 4, marginBottom: 10 }}>
                {[1, 2, 3, 4, 5].map(star => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setReviewRating(star)}
                    aria-label={`${star} star${star > 1 ? 's' : ''}`}
                    style={{ fontSize: 26, lineHeight: 1, color: star <= reviewRating ? 'var(--orange)' : '#ddd2bb', padding: 2, cursor: 'pointer', background: 'none', border: 0 }}
                  >
                    ★
                  </button>
                ))}
              </div>
              <textarea
                value={reviewText}
                onChange={e => setReviewText(e.target.value)}
                maxLength={1000}
                rows={4}
                placeholder="Share what you liked about this product…"
                className="custom-input"
                style={{ resize: 'vertical', marginBottom: 6, width: '100%', boxSizing: 'border-box' }}
              />
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '6px 12px',
                    borderRadius: 999,
                    border: '1px solid #eadfc9',
                    background: '#fff',
                    color: 'var(--slate-d)',
                    font: "600 12px/1 'Montserrat', sans-serif",
                    cursor: reviewBusy ? 'not-allowed' : 'pointer',
                  }}
                >
                  <span>+ Add picture</span>
                  <input
                    ref={reviewFileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={reviewBusy}
                    onChange={handleReviewImageChange}
                    style={{ display: 'none' }}
                  />
                </label>
                <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                  {reviewText.trim().length}/1000
                </span>
              </div>

              {reviewImagePreview && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, padding: 8, background: '#fff', borderRadius: 12, border: '1px solid #eadfc9' }}>
                  <img
                    src={reviewImagePreview}
                    alt="Selected review preview"
                    style={{ width: 56, height: 56, borderRadius: 8, objectFit: 'cover', flex: 'none' }}
                  />
                  <div style={{ flex: 1, minWidth: 0, fontSize: 11, color: 'var(--muted)' }}>
                    {reviewImageFile ? `${reviewImageFile.name} (max 5 MB)` : 'Current review photo'}
                  </div>
                  <button
                    type="button"
                    onClick={clearReviewImage}
                    disabled={reviewBusy}
                    style={{ background: 'none', border: 0, color: '#c0392b', fontSize: 11, fontWeight: 700, cursor: 'pointer', textDecoration: 'underline' }}
                  >
                    Remove
                  </button>
                </div>
              )}

              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <button type="button" className="buy" onClick={submitReview} disabled={reviewBusy} style={{ opacity: reviewBusy ? 0.6 : 1 }}>
                  {editingReviewId ? 'Update review' : 'Post review'}
                </button>
                {editingReviewId && (
                  <button
                    type="button"
                    onClick={cancelEditReview}
                    disabled={reviewBusy}
                    style={{ background: 'none', border: 0, color: 'var(--muted)', fontSize: 12, fontWeight: 600, cursor: 'pointer', textDecoration: 'underline' }}
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>

            <div style={{ minWidth: 0 }}>
              {(product.reviews || []).length === 0 ? (
                <div style={{ border: '1px dashed #e3d8c2', borderRadius: 14, padding: '28px 18px', textAlign: 'center', color: 'var(--muted)', fontSize: 13 }}>
                  No comments yet — be the first to share your experience with this product.
                </div>
              ) : (
                product.reviews.map(rv => (
                  <article key={rv.id} style={{ padding: '12px 0', borderBottom: '1px solid #f5efe2', minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                      <span style={{ width: 34, height: 34, borderRadius: '50%', background: 'var(--orange-l)', color: 'var(--orange-d)', display: 'grid', placeItems: 'center', font: "700 12px/1 'Montserrat', sans-serif", flex: 'none' }}>
                        {initials(rv.reviewer)}
                      </span>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ font: "600 13px/1.3 'Montserrat', sans-serif", color: 'var(--slate-d)' }}>{rv.reviewer}</div>
                        <div style={{ fontSize: 11, color: 'var(--muted)' }}>{reviewDate(rv.created_at)}</div>
                      </div>
                      <span style={{ color: 'var(--orange)', fontSize: 13, letterSpacing: 1, flex: 'none' }}>
                        {[1, 2, 3, 4, 5].map(star => (
                          <span key={star} style={{ opacity: star <= rv.rating ? 1 : 0.25 }}>★</span>
                        ))}
                      </span>
                    </div>
                    <p style={{ fontSize: 13, color: 'var(--slate-d)', lineHeight: 1.7, margin: 0, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                      {rv.comment}
                    </p>
                    {rv.image_url && (
                      <img
                        src={rv.image_url}
                        alt={`Review photo by ${rv.reviewer}`}
                        loading="lazy"
                        style={{ marginTop: 8, maxHeight: 150, borderRadius: 10, objectFit: 'cover', border: '1px solid #f0eade' }}
                      />
                    )}
                    {rv.is_owner && (
                      <div style={{ display: 'flex', gap: 12, marginTop: 6 }}>
                        <button
                          type="button"
                          onClick={() => startEditReview(rv)}
                          disabled={reviewBusy}
                          style={{ background: 'none', border: 0, padding: 0, fontSize: 11, fontWeight: 700, color: 'var(--orange-d)', cursor: 'pointer', textDecoration: 'underline' }}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteReview(rv.id)}
                          disabled={reviewBusy}
                          style={{ background: 'none', border: 0, padding: 0, fontSize: 11, fontWeight: 700, color: '#c0392b', cursor: 'pointer', textDecoration: 'underline' }}
                        >
                          Delete
                        </button>
                      </div>
                    )}
                  </article>
                ))
              )}
            </div>
          </div>
        </section>

        {related.length > 0 && (
          <section style={{ marginTop: 26 }}>
            <h2 style={{ fontFamily: "'Montserrat Alternates', sans-serif", fontSize: 20, fontWeight: 900, color: 'var(--slate)', margin: '0 0 14px' }}>
              You may also like
            </h2>
            <div className="related-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 12 }}>
              {related.map(item => (
                <button key={item.id} type="button" className="discover-card" onClick={() => navigate(`/product/${item.id}`)} style={{ textAlign: 'left', padding: 0 }}>
                  <div className="img-wrap">
                    {item.image ? (
                      <img src={resolveMediaUrl(item.image)} alt={item.name} loading="lazy" onError={e => { e.currentTarget.style.display = 'none'; }} />
                    ) : (
                      <span style={{ fontSize: 11, color: '#8b969f', padding: '0 8px', textAlign: 'center' }}>{item.name}</span>
                    )}
                  </div>
                  <div className="info">
                    <div className="prod-name">{item.name}</div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                      <span className="prod-price">{peso(item.price)}</span>
                      {item.review_count > 0 ? (
                        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--orange)' }}>★ {Number(item.rating).toFixed(1)}</span>
                      ) : (
                        <span style={{ fontSize: 11, color: 'var(--muted)' }}>No reviews</span>
                      )}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}
      </>
    );
  }

  return (
    <>
      <Navbar />
      <Toast message={toast.message} type={toast.type} onClose={() => setToast({ message: '', type: 'info' })} />
      <main className="product-detail-page" style={{ maxWidth: 1200, margin: '32px auto', padding: '0 clamp(14px,3vw,40px) 60px' }}>
        {body}
      </main>
      {cartModalOpen && product && (
        <div
          onClick={() => !busy && setCartModalOpen(false)}
          style={{
            position: 'fixed', inset: 0, background: 'rgba(16, 24, 40, 0.55)',
            display: 'grid', placeItems: 'center', padding: 16, zIndex: 1000,
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              width: '100%', maxWidth: 420, background: '#fff', borderRadius: 20,
              border: '1px solid #f0eade', padding: 24, boxShadow: '0 20px 40px rgba(0,0,0,0.18)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <h3 style={{ fontFamily: "'Montserrat', sans-serif", fontSize: 18, fontWeight: 800, color: 'var(--slate)', margin: 0 }}>
                Choose a Cart
              </h3>
              <button
                type="button"
                onClick={() => setCartModalOpen(false)}
                disabled={busy}
                style={{ background: 'none', border: 0, fontSize: 18, color: 'var(--muted)', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>
            <p style={{ fontSize: 13, color: 'var(--muted)', margin: '0 0 16px' }}>
              Select where to add <strong style={{ color: 'var(--slate-d)' }}>{product.name}</strong> ({qty}×):
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
              {userCarts.map(c => (
                <button
                  key={c.id}
                  type="button"
                  disabled={busy}
                  onClick={() => executeAddToCart(false, c.id)}
                  style={{
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                    padding: '12px 14px', borderRadius: 12, border: '1px solid #eadfc9',
                    background: '#fffaf5', cursor: 'pointer', textAlign: 'left',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--slate)' }}>{c.name}</div>
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                      {c.item_count} item{Number(c.item_count) === 1 ? '' : 's'} · {peso(c.total || 0)}
                    </div>
                  </div>
                  <span style={{ color: 'var(--orange-d)', fontWeight: 700, fontSize: 13 }}>Add ›</span>
                </button>
              ))}
            </div>
            {userCarts.length < 6 && (
              <form onSubmit={handleCreateCartAndAdd} style={{ borderTop: '1px solid #f0eade', paddingTop: 14 }}>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--slate)', marginBottom: 6 }}>
                  Or create a new cart &amp; add:
                </label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    type="text"
                    placeholder="e.g. Next Payday, Gifts"
                    value={newCartName}
                    onChange={e => setNewCartName(e.target.value)}
                    disabled={busy || creatingCart}
                    className="custom-input"
                    style={{ flex: 1, padding: '8px 12px', fontSize: 13 }}
                  />
                  <button
                    type="submit"
                    disabled={busy || creatingCart || !newCartName.trim()}
                    className="buy"
                    style={{ padding: '8px 14px', fontSize: 13 }}
                  >
                    {creatingCart ? 'Adding…' : 'Create'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      <Footer />
    </>
  );
}

function ShopPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [shopResult, setShopResult] = useState({ id: null, data: null, error: null });
  const [following, setFollowing] = useState(false);
  const [isShopOwner, setIsShopOwner] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [messageOpen, setMessageOpen] = useState(false);
  const [messageText, setMessageText] = useState('');
  const [messageBusy, setMessageBusy] = useState(false);
  const [toast, setToast] = useState({ message: '', type: 'info' });

  useEffect(() => {
    let cancelled = false;
    catalogApi.store(id)
      .then(response => {
        if (cancelled) return;
        const data = response.data || null;
        setShopResult({ id, data, error: null });
        setFollowing(false);
        setIsShopOwner(false);
        if (data?.store) {
          authApi.storeFollowStatus(id)
            .then(status => {
              if (!cancelled) {
                setFollowing(Boolean(status.following));
                setIsShopOwner(Boolean(status.is_owner));
              }
            })
            .catch(error => {
              if (!cancelled && error.status !== 401) {
                setToast({ message: error.message, type: 'error' });
              }
            });
        }
      })
      .catch(error => {
        if (cancelled) return;
        setShopResult({ id, data: null, error });
        if (error.status !== 404) setToast({ message: error.message, type: 'error' });
      });

    return () => { cancelled = true; };
  }, [id]);

  const loading = shopResult.id !== id;
  const shopData = loading ? null : shopResult.data;
  const notFound = !loading && shopResult.error?.status === 404;
  const store = shopData?.store;
  const products = shopData?.products || [];
  const reviews = shopData?.reviews || [];

  const toggleFollow = async () => {
    if (followBusy || !store) return;
    setFollowBusy(true);
    try {
      const response = await authApi.setStoreFollow(id, !following);
      setFollowing(Boolean(response.following));
      setToast({
        message: response.following ? 'You are now following this shop.' : 'You unfollowed this shop.',
        type: 'success',
      });
    } catch (error) {
      setToast({
        message: error.status === 401 ? 'Log in to follow this shop.' : error.message,
        type: 'error',
      });
    } finally {
      setFollowBusy(false);
    }
  };

  const sendMessage = async (event) => {
    event.preventDefault();
    const message = messageText.trim();
    if (!message || messageBusy) return;
    setMessageBusy(true);
    try {
      await authApi.messageStore(id, message);
      setMessageText('');
      setMessageOpen(false);
      setToast({ message: 'Your message was sent to the shop.', type: 'success' });
    } catch (error) {
      setToast({
        message: error.status === 401 ? 'Log in to message this shop.' : error.message,
        type: 'error',
      });
    } finally {
      setMessageBusy(false);
    }
  };

  let content;
  if (loading) {
    content = (
      <div style={{ background: '#fff', border: '1px solid #f0eade', borderRadius: 18, padding: 32, textAlign: 'center', color: 'var(--muted)' }}>
        Loading shop…
      </div>
    );
  } else if (notFound || !store) {
    content = (
      <div style={{ background: '#fff', border: '1px solid #f0eade', borderRadius: 18, padding: 32, textAlign: 'center' }}>
        <h1 style={{ font: "800 22px/1.3 'Montserrat', sans-serif", color: 'var(--slate)' }}>{notFound ? 'Shop not found' : 'Shop unavailable'}</h1>
        <button type="button" className="buy" onClick={() => navigate('/home')}>Back to home</button>
      </div>
    );
  } else {
    const average = Number(store.rating) || 0;
    content = (
      <>
        <section style={{ background: '#fff', border: '1px solid #f0eade', borderRadius: 20, padding: 'clamp(18px,3vw,30px)', boxShadow: 'var(--shadow-sm)' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 18 }}>
            {store.logo_url ? (
              <img src={resolveMediaUrl(store.logo_url)} alt="" style={{ width: 76, height: 76, borderRadius: 20, objectFit: 'cover', background: 'var(--orange-l)', flex: 'none' }} />
            ) : (
              <span style={{ width: 76, height: 76, borderRadius: 20, background: 'var(--orange-l)', color: 'var(--orange-d)', display: 'grid', placeItems: 'center', font: "800 30px/1 'Montserrat Alternates', sans-serif", flex: 'none' }}>
                {store.name?.charAt(0) || '?'}
              </span>
            )}
            <div style={{ flex: '1 1 220px', minWidth: 0 }}>
              <h1 style={{ font: "800 clamp(22px,3vw,30px)/1.2 'Montserrat Alternates', sans-serif", color: 'var(--slate)', margin: 0 }}>{store.name}</h1>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px', marginTop: 8, color: 'var(--muted)', fontSize: 13 }}>
                {store.region && <span>{store.region}</span>}
                <span style={{ color: 'var(--orange)', fontWeight: 700 }}>★ {average.toFixed(1)} ({Number(store.review_count) || 0} reviews)</span>
                <span>{Number(store.product_count) || 0} products</span>
              </div>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              {isShopOwner ? (
                <span style={{ alignSelf: 'center', color: 'var(--muted)', fontSize: 13, fontWeight: 700 }}>Your shop</span>
              ) : (
                <>
                  <button type="button" className="buy" onClick={() => setMessageOpen(true)}>Message</button>
                  <button
                    type="button"
                    onClick={toggleFollow}
                    disabled={followBusy}
                    aria-pressed={following}
                    style={{ padding: '11px 18px', borderRadius: 999, border: '1px solid rgba(223,141,22,.5)', background: following ? 'var(--orange-l)' : '#fff', color: 'var(--orange-d)', font: "700 13px/1 'Montserrat', sans-serif", cursor: followBusy ? 'wait' : 'pointer', opacity: followBusy ? 0.65 : 1 }}
                  >
                    {following ? 'Following ✓' : 'Follow shop'}
                  </button>
                </>
              )}
            </div>
          </div>
          {store.description && <p style={{ fontSize: 14, color: 'var(--slate-d)', lineHeight: 1.7, margin: '18px 0 0' }}>{store.description}</p>}
        </section>

        <section style={{ marginTop: 28 }}>
          <h2 style={{ fontFamily: "'Montserrat Alternates', sans-serif", fontSize: 21, fontWeight: 900, color: 'var(--slate)', margin: '0 0 14px' }}>Shop products</h2>
          {products.length === 0 ? (
            <div style={{ background: '#fff', border: '1px dashed #e3d8c2', borderRadius: 16, padding: 28, textAlign: 'center', color: 'var(--muted)', fontSize: 13 }}>
              This shop has no products available right now.
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(155px, 1fr))', gap: 14 }}>
              {products.map(item => (
                <button key={item.id} type="button" className="discover-card" onClick={() => navigate(`/product/${item.id}`)} style={{ textAlign: 'left', padding: 0 }}>
                  <div className="img-wrap">
                    {item.image ? (
                      <img src={resolveMediaUrl(item.image)} alt={item.name} loading="lazy" onError={event => { event.currentTarget.style.display = 'none'; }} />
                    ) : (
                      <span style={{ fontSize: 11, color: '#8b969f', padding: '0 8px', textAlign: 'center' }}>{item.name}</span>
                    )}
                  </div>
                  <div className="info">
                    <div className="prod-name">{item.name}</div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                      <span className="prod-price">{peso(item.price)}</span>
                      {item.review_count > 0
                        ? <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--orange)' }}>★ {Number(item.rating).toFixed(1)}</span>
                        : <span style={{ fontSize: 11, color: 'var(--muted)' }}>No reviews</span>}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        <section style={{ marginTop: 28, background: '#fff', border: '1px solid #f0eade', borderRadius: 18, padding: 'clamp(16px,2.2vw,24px)' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
            <h2 style={{ fontFamily: "'Montserrat', sans-serif", fontSize: 19, fontWeight: 800, color: 'var(--slate)', margin: 0 }}>Shop ratings &amp; reviews</h2>
            <span style={{ color: 'var(--orange)', fontWeight: 700, fontSize: 13 }}>★ {average.toFixed(1)} · {Number(store.review_count) || 0} total</span>
          </div>
          {reviews.length === 0 ? (
            <p style={{ color: 'var(--muted)', fontSize: 13, margin: '16px 0 0' }}>No shop reviews yet.</p>
          ) : reviews.map(review => (
            <article key={review.id} style={{ padding: '14px 0', borderBottom: '1px solid #f5efe2' }}>
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px 12px', marginBottom: 5 }}>
                <strong style={{ font: "600 13px/1.3 'Montserrat', sans-serif", color: 'var(--slate-d)' }}>{review.reviewer}</strong>
                <span style={{ color: 'var(--orange)', fontSize: 12, letterSpacing: 1 }}>{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}</span>
                <span style={{ color: 'var(--muted)', fontSize: 11 }}>{reviewDate(review.created_at)}</span>
                <button type="button" onClick={() => navigate(`/product/${review.product_id}`)} style={{ border: 0, background: 'transparent', padding: 0, color: 'var(--orange-d)', fontSize: 11, cursor: 'pointer' }}>
                  {review.product_name}
                </button>
              </div>
              <p style={{ fontSize: 13, color: 'var(--slate-d)', lineHeight: 1.65, margin: 0, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>{review.comment}</p>
            </article>
          ))}
        </section>
      </>
    );
  }

  return (
    <>
      <Navbar />
      <Toast message={toast.message} type={toast.type} onClose={() => setToast({ message: '', type: 'info' })} />
      <main style={{ maxWidth: 1200, margin: '32px auto', padding: '0 clamp(14px,3vw,40px) 60px' }}>
        {content}
      </main>
      {messageOpen && store && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 1100, background: 'rgba(24,33,40,.45)', display: 'grid', placeItems: 'center', padding: 16 }}>
          <form onSubmit={sendMessage} role="dialog" aria-modal="true" aria-labelledby="shop-message-title" style={{ width: 'min(100%, 480px)', background: '#fff', borderRadius: 18, padding: 'clamp(18px,4vw,28px)', boxShadow: '0 18px 60px rgba(0,0,0,.2)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 14 }}>
              <h2 id="shop-message-title" style={{ font: "700 18px/1.3 'Montserrat', sans-serif", color: 'var(--slate)', margin: 0 }}>Message {store.name}</h2>
              <button type="button" aria-label="Close message form" onClick={() => setMessageOpen(false)} style={{ border: 0, background: 'transparent', color: 'var(--muted)', fontSize: 24, cursor: 'pointer' }}>×</button>
            </div>
            <textarea
              value={messageText}
              onChange={event => setMessageText(event.target.value)}
              maxLength={1000}
              rows={5}
              required
              placeholder="Write a message to the shop…"
              className="custom-input"
              style={{ resize: 'vertical', marginBottom: 8 }}
            />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <span style={{ fontSize: 11, color: 'var(--muted)' }}>{messageText.length}/1000</span>
              <button type="submit" className="buy" disabled={messageBusy || !messageText.trim()} style={{ opacity: messageBusy || !messageText.trim() ? 0.65 : 1 }}>
                {messageBusy ? 'Sending…' : 'Send message'}
              </button>
            </div>
          </form>
        </div>
      )}

      <Footer />
    </>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/home" element={<HomePage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/product/:id" element={<ProductDetailPage />} />
      <Route path="/shop/:id" element={<ShopPage />} />
      <Route path="/terms" element={<TermsPage />} />
      <Route path="/vouchers" element={<VouchersPage />} />
      <Route path="/regional-finds" element={<RegionalFindsPage />} />
      <Route path="/cart" element={<CartPage />} />
      <Route path="/checkout" element={<CheckoutPage />} />
      <Route path="/profile" element={<CustomerProfilePage />} />
      <Route path="/wishlist" element={<WishlistPage />} />
      <Route path="/delivery-status" element={<DeliveryStatusPage />} />
      <Route path="/purchase-history" element={<PurchaseHistoryPage />} />
      <Route path="/notifications" element={<NotificationsPage />} />
      <Route path="/last-viewed" element={<LastViewedPage />} />
      <Route path="/seller/login" element={<SellerLoginPage />} />
      <Route path="/seller/signup" element={<SignupPage />} />
      <Route path="/seller/onboarding/shop" element={<ShopSetupPage />} />
      <Route path="/seller/onboarding/business" element={<BusinessInfoPage />} />
      <Route path="/seller/dashboard" element={<DashboardPage />} />
      <Route path="/seller/store" element={<StoreSettingsPage />} />
      <Route path="/seller/products" element={<InventoryPage />} />
      <Route path="/seller/products/add" element={<AddProductPage />} />
      <Route path="/seller/orders" element={<OrdersPage />} />
      <Route path="/seller/vouchers" element={<SellerVouchersPage />} />
      <Route path="/seller/notifications" element={<SellerNotificationsPage />} />
      <Route path="/seller/reports" element={<ReportsPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
