/**
 * API client for the PHP backend in backend-php/.
 * Vite proxies /api/* to the PHP server on port 8000.
 */

import { resolveMithiApiUrl } from './mithiApiUrl.js';
const PENDING_CART_KEY = 'mithi_pending_cart';
const TOKEN_KEY = 'mithi_auth_token';

export function getAuthToken() {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}

export function setAuthToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch { /* storage unavailable */ }
}

export function fetchMithiApi(path, { method = 'GET', body, formData, headers } = {}) {
  const url = resolveMithiApiUrl(path, import.meta.env);
  const token = getAuthToken();
  const opts = {
    method,
    credentials: 'include',
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
  };
  if (formData) opts.body = formData;
  else if (body) opts.body = JSON.stringify(body);

  return fetch(url, opts);
}

function safeMessage(value) {
  if (typeof value !== 'string') return '';
  const message = value.trim();
  if (message.length > 300 ||
      /[\r\n<>]|SQLSTATE|stack trace|fatal error|uncaught|Bearer\s+\S+|(?:[\w-]*password|[\w-]*secret|[\w-]*token|authorization|api[_ -]?key)\s*[:=]|https?:\/\/[^/\s]+@|(?:[A-Z]:[\\/]|\/(?:var\/www|home|Users)\/)/i.test(message)) {
    return '';
  }
  return message;
}

function validationErrors(errors) {
  if (Array.isArray(errors)) return errors.map(safeMessage).filter(Boolean);
  if (!errors || typeof errors !== 'object') return [];
  return Object.fromEntries(
    Object.entries(errors)
      .filter(([field]) => /^[a-z][a-z0-9_.-]{0,63}$/i.test(field) && !/token|secret|password|authorization|api[_-]?key/i.test(field))
      .map(([field, value]) => [
        field,
        Array.isArray(value) ? value.map(safeMessage).filter(Boolean) : safeMessage(value),
      ])
      .filter(([, value]) => value.length > 0)
  );
}

function responseError(status, payload, fallback) {
  const publicPayload = status < 500 ? payload : null;
  const errors = validationErrors(publicPayload?.errors);
  const detail = Object.values(errors).flat()[0];
  const message = safeMessage(publicPayload?.message) || detail || fallback;
  const error = new Error(message);
  error.status = status;
  error.data = { message, errors };
  const stockDetails = {};
  for (const key of ['available_stock', 'product_id']) {
    const value = publicPayload?.data?.[key];
    if (Number.isSafeInteger(value) && value >= 0) stockDetails[key] = value;
  }
  if (Object.keys(stockDetails).length) error.data.data = stockDetails;
  return error;
}

function validCartCount(count) {
  return Number.isSafeInteger(count) && count >= 0;
}

export async function requestMithiApi(path, options = {}) {
  const res = await fetchMithiApi(path, options).catch(() => {
    throw new Error('Could not reach the server. Please try again.');
  });
  if (res.ok && (res.status === 204 || res.status === 205)) return null;

  let data;
  try {
    data = JSON.parse((await res.text()).replace(/^\uFEFF/, '').trim());
  } catch {
    throw responseError(res.status, null, 'The server returned an invalid response. Please try again.');
  }

  if (!res.ok || data?.success === false) {
    throw responseError(res.status, data, 'The request could not be completed. Please try again.');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data) || data.success !== true) {
    throw responseError(res.status, null, 'The server returned an unexpected response. Please try again.');
  }

  if (data.token && options.body?.action !== 'logout') {
    setAuthToken(data.token);
  }

  if (typeof window !== 'undefined' && validCartCount(data.data?.item_count)) {
    const { carts, item_count: activeCount } = data.data;
    const count = Array.isArray(carts) && carts.length > 0 && carts.every(cart => validCartCount(cart?.item_count))
      ? carts.reduce((total, cart) => total + cart.item_count, 0)
      : activeCount;
    window.dispatchEvent(new CustomEvent('mithi:cart', { detail: { count } }));
  }
  return data;
}

const request = requestMithiApi;

/* Remember a product a logged-out shopper tried to add, so login can finish the job. */
export function stagePendingCart(product) {
  try {
    localStorage.setItem(PENDING_CART_KEY, JSON.stringify({
      id: product.id,
      name: product.name,
      image: product.image || null,
      qty: 1,
    }));
  } catch { /* storage unavailable */ }
}

export function takePendingCart() {
  try {
    const raw = localStorage.getItem(PENDING_CART_KEY);
    if (!raw) return null;
    localStorage.removeItem(PENDING_CART_KEY);
    const item = JSON.parse(raw);
    return item && item.id != null ? item : null;
  } catch {
    return null;
  }
}


/* ── Auth (login.php, mithi.php) ─────────────────────────────────────── */
export const authApi = {
  login: (email, password) =>
    request('/login.php', { method: 'POST', body: { action: 'login', identifier: email, email, password } }),

  signup: (firstName, lastName, email, password, phone, role = 'customer') =>
    request('/mithi.php', {
      method: 'POST',
      body: { action: 'signup', firstName, lastName, email, password, role, ...(phone == null ? {} : { phone }) },
    }),

  logout: async () => {
    try {
      return await request('/login.php', { method: 'POST', body: { action: 'logout' } });
    } finally {
      setAuthToken(null);
    }
  },

  profile: () =>
    request('/login.php', { method: 'POST', body: { action: 'profile' } }),

  verifyProfile: (fields) =>
    request('/login.php', { method: 'POST', body: { action: 'verify_profile', ...fields } }),

  updateName: (name) =>
    request('/login.php', { method: 'POST', body: { action: 'update_profile', name } }),

  updateProfilePhoto: (photo) => {
    const formData = new FormData();
    formData.append('action', 'profile_photo');
    formData.append('photo', photo);
    return request('/login.php', { method: 'POST', formData });
  },

  changePassword: (currentPassword, newPassword) =>
    request('/login.php', {
      method: 'POST',
      body: { action: 'change_password', current_password: currentPassword, new_password: newPassword },
    }),

  deleteAccount: (password) =>
    request('/login.php', { method: 'POST', body: { action: 'delete_account', password } }),

  review: (productId, rating, comment) =>
    request('/login.php', { method: 'POST', body: { action: 'review', product_id: productId, rating, comment } }),

  addWishlist: (productId) =>
    request('/login.php', { method: 'POST', body: { action: 'wishlist_add', product_id: productId } }),

  removeWishlist: (productId) =>
    request('/login.php', { method: 'POST', body: { action: 'wishlist_remove', product_id: productId } }),

  storeFollowStatus: (storeId) =>
    request('/login.php', { method: 'POST', body: { action: 'store_follow_status', store_id: storeId } }),

  setStoreFollow: (storeId, following) =>
    request('/login.php', { method: 'POST', body: { action: 'store_follow', store_id: storeId, following } }),

  messageStore: (storeId, message) =>
    request('/login.php', { method: 'POST', body: { action: 'store_message', store_id: storeId, message } }),
};

export const sellerApi = {
  store: () => request('/Seller/seller_inventory.php?action=store', { method: 'GET' }),
  csrf: () => request('/Seller/seller_inventory.php?action=csrf', { method: 'GET' }),
  saveStore: async (details, logoFile = null) => {
    const { data: { csrf_token: csrfToken } } = await sellerApi.csrf();
    if (logoFile) {
      const formData = new FormData();
      formData.append('action', 'save_store');
      formData.append('csrf_token', csrfToken);
      Object.entries(details).forEach(([key, value]) => formData.append(key, String(value)));
      formData.append('logo', logoFile);
      return request('/Seller/seller_inventory.php', { method: 'POST', formData });
    }
    return request('/Seller/seller_inventory.php', {
      method: 'POST',
      body: { action: 'save_store', csrf_token: csrfToken, ...details },
    });
  },
  categories: () => request('/Seller/seller_inventory.php?action=categories', { method: 'GET' }),
  products: (params = {}) => {
    const qs = new URLSearchParams(
      Object.fromEntries(Object.entries({ action: 'list', ...params }).filter(([, value]) => value !== '' && value != null))
    ).toString();
    return request(`/Seller/seller_inventory.php?${qs}`, { method: 'GET' });
  },
  product: (id) =>
    request(`/Seller/seller_inventory.php?action=details&id=${encodeURIComponent(id)}`, { method: 'GET' }),
  updateProduct: async (details) => {
    const { data: { csrf_token: csrfToken } } = await sellerApi.csrf();
    return request('/Seller/seller_inventory.php', {
      method: 'POST',
      body: { action: 'update', csrf_token: csrfToken, ...details },
    });
  },
  createProduct: async (details, images) => {
    const { data: { csrf_token: csrfToken } } = await sellerApi.csrf();
    const formData = new FormData();
    Object.entries({ action: 'create', csrf_token: csrfToken, ...details }).forEach(([key, value]) => {
      formData.append(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
    });
    images.forEach((image) => formData.append('images[]', image));
    return request('/Seller/seller_inventory.php', { method: 'POST', formData });
  },
  orders: (params = {}) => {
    const qs = new URLSearchParams({ action: 'orders', ...params }).toString();
    return request(`/Seller/seller_inventory.php?${qs}`, { method: 'GET' });
  },
  markShipmentReady: async (deliveryId) => {
    const { data: { csrf_token: csrfToken } } = await sellerApi.csrf();
    return request('/Seller/seller_inventory.php', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfToken },
      body: { action: 'update_order_status', delivery_id: deliveryId, status: 'ready_for_pickup' },
    });
  },
  reports: () => request('/Seller/seller_inventory.php?action=reports', { method: 'GET' }),
  notifications: () => request('/Seller/seller_inventory.php?action=notifications', { method: 'GET' }),
  readNotification: async (id) => {
    const { data: { csrf_token: csrfToken } } = await sellerApi.csrf();
    return request('/Seller/seller_inventory.php', {
      method: 'POST',
      body: { action: 'read_notification', id, csrf_token: csrfToken },
    });
  },
};

/* ── Catalog (product_listing.php) ───────────────────────────────────── */
export const catalogApi = {
  products: (params = {}) => {
    const qs = new URLSearchParams(
      Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v != null))
    ).toString();
    return request(`/product_listing.php${qs ? `?${qs}` : ''}`);
  },
  product: (id) => request(`/product_listing.php?id=${encodeURIComponent(id)}`),
  store: (id) => request(`/product_listing.php?store_id=${encodeURIComponent(id)}`),
};

/* ── Cart (shopping_cart.php) ────────────────────────────────────────── */
/* ── Cart (shopping_cart.php) ────────────────────────────────────────── */
export const cartApi = {
    get: (cartId = null) =>
    request(
      cartId
        ? `/shopping_cart.php?action=get&cart_id=${encodeURIComponent(cartId)}`
        : '/shopping_cart.php?action=get',
      { method: 'GET' }
    ),

  add: (productId, qty = 1, variantId = null, cartId = null) =>
    request('/shopping_cart.php', {
      method: 'POST',
      body: {
        action: 'add',
        product_id: productId,
        qty,
        ...(variantId == null ? {} : { variant_id: variantId }),
        ...(cartId == null ? {} : { cart_id: cartId }),
      },
    }),
  update: (cartItemId, qty, variantId = null, cartId = null) =>
    request('/shopping_cart.php', {
      method: 'POST',
      body: {
        action: 'update',
        cart_item_id: cartItemId,
        qty,
        ...(variantId == null ? {} : { variant_id: variantId }),
        ...(cartId == null ? {} : { cart_id: cartId }),
      },
    }),
  remove: (cartItemId, cartId = null) =>
    request('/shopping_cart.php', {
      method: 'POST',
      body: {
        action: 'remove',
        cart_item_id: cartItemId,
        ...(cartId == null ? {} : { cart_id: cartId }),
      },
    }),
  createCart: (name) =>
    request('/shopping_cart.php', {
      method: 'POST',
      body: { action: 'create_cart', name },
    }),
  renameCart: (cartId, name) =>
    request('/shopping_cart.php', {
      method: 'POST',
      body: { action: 'rename_cart', cart_id: cartId, name },
    }),
      setBudget: (cartId, budgetLimit) =>
    request('/shopping_cart.php', {
      method: 'POST',
      body: { action: 'set_budget', cart_id: cartId, budget_limit: budgetLimit },
    }),

  deleteCart: (cartId) =>
    request('/shopping_cart.php', {
      method: 'POST',
      body: { action: 'delete_cart', cart_id: cartId },
    }),
  moveItem: (cartId, cartItemId, targetCartId) =>
    request('/shopping_cart.php', {
      method: 'POST',
      body: {
        action: 'move_item',
        cart_id: cartId,
        cart_item_id: cartItemId,
        target_cart_id: targetCartId,
      },
    }),
};


/* ── Checkout (checkout.php) ─────────────────────────────────────────── */
export const checkoutApi = {
  vouchers: () => request('/checkout.php?action=vouchers', { method: 'GET' }),
  info: (cartId = null) => request(`/checkout.php${cartId == null ? '' : `?cart_id=${encodeURIComponent(cartId)}`}`, { method: 'GET' }),
  quote: (details) => request('/checkout.php', { method: 'POST', body: { ...details, action: 'quote' } }),
  place: (details) => request('/checkout.php', { method: 'POST', body: details }),
};

/* ── Orders + delivery + notifications ───────────────────────────────── */
export const ordersApi = {
  list: () => request('/order_page.php', { method: 'GET' }),
};

export const deliveryApi = {
  list: () => request('/delivery_tracking.php', { method: 'GET' }),
  cancel: (orderNo) =>
    request('/delivery_tracking.php', { method: 'POST', body: { action: 'cancel', order_no: orderNo } }),
  confirmReceived: async (orderNo, deliveryId) => {
    if (deliveryId == null) {
      return request('/delivery_tracking.php', { method: 'POST', body: { action: 'confirm_received', order_no: orderNo } });
    }
    const { data } = await request('/delivery_tracking.php?action=receipt_csrf', { method: 'GET' });
    return request('/delivery_tracking.php', {
      method: 'POST',
      headers: { 'X-CSRF-Token': data.csrf_token },
      body: { action: 'confirm_received', order_no: orderNo, delivery_id: deliveryId },
    });
  },
};

export const notificationsApi = {
  list: () => request('/notifications.php', { method: 'GET' }),
  read: (id) => request('/notifications.php', { method: 'POST', body: { action: 'read', id } }),
  readAll: () => request('/notifications.php', { method: 'POST', body: { action: 'read_all' } }),
};


const logisticsPath = '/logistics.php';

function logisticsGet(action, params = {}) {
  const query = new URLSearchParams({ action });
  for (const [key, value] of Object.entries(params)) {
    if (value != null && value !== '') query.set(key, value);
  }
  return request(logisticsPath + '?' + query.toString());
}

async function logisticsPost(action, data = {}, photo) {
  const { data: { csrf_token: csrfToken } } = await logisticsGet('csrf');
  const headers = { 'X-CSRF-Token': csrfToken };
  if (photo != null) {
    const formData = new FormData();
    for (const [key, value] of Object.entries({ ...data, action })) {
      if (value != null) formData.set(key, String(value));
    }
    formData.set('photo', photo);
    return request(logisticsPath, { method: 'POST', formData, headers });
  }
  return request(logisticsPath, { method: 'POST', body: { ...data, action }, headers });
}

export const logisticsApi = {
  dashboard: (filters) => logisticsGet('dashboard', filters),
  listPersonnel: (filters) => logisticsGet('personnel', filters),
  personnel: (riderId) => logisticsGet('personnel_detail', { rider_id: riderId }),
  registerPersonnel: (details) => logisticsPost('register', details),
  updatePersonnel: (riderId, details) => logisticsPost('update_personnel', { ...details, rider_id: riderId }),
  setEmployment: (riderId, status) => logisticsPost('employment', { rider_id: riderId, employment_status: status }),
  availableRiders: () => logisticsGet('available_riders'),
  readyShipments: () => logisticsGet('ready_shipments'),
  shipments: (filters) => logisticsGet('shipments', filters),
  shipment: (deliveryId) => logisticsGet('shipment', { delivery_id: deliveryId }),
  assign: (deliveryId, riderId) => logisticsPost('assign', { delivery_id: deliveryId, rider_id: riderId }),
  cancelAssignment: (assignmentId, remarks) => logisticsPost('cancel_assignment', { assignment_id: assignmentId, remarks }),
  reassign: (assignmentId, riderId, remarks) => logisticsPost('reassign', { assignment_id: assignmentId, rider_id: riderId, remarks }),
  reports: (filters) => logisticsGet('reports', filters),
  attempts: (filters) => logisticsGet('attempts', filters),
  scheduleRetry: (deliveryId, retryAt) => logisticsPost('schedule_retry', { delivery_id: deliveryId, retry_at: retryAt }),
  retry: (deliveryId) => logisticsPost('retry', { delivery_id: deliveryId }),
  history: (deliveryId) => logisticsGet('history', { delivery_id: deliveryId }),
  proof: (deliveryId) => logisticsGet('proof', { delivery_id: deliveryId }),
  async proofPhoto(deliveryId) {
    const query = new URLSearchParams({ action: 'proof_photo', delivery_id: deliveryId });
    const result = await fetchMithiApi(logisticsPath + '?' + query).catch(() => {
      throw responseError(0, null, 'Could not reach the server. Please try again.');
    });
    if (!result.ok) {
      const payload = await result.json().catch(() => null);
      throw responseError(result.status, payload, 'Delivery proof is unavailable.');
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(result.headers.get('Content-Type'))) {
      throw responseError(result.status, null, 'The server returned an invalid proof photo.');
    }
    return result.blob();
  },
};

export const riderApi = {
  profile: () => logisticsGet('rider_profile'),
  shipments: () => logisticsGet('rider_shipments'),
  attempts: () => logisticsGet('rider_attempts'),
  availability: (availability) => logisticsPost('availability', { availability }),
  accept: (assignmentId) => logisticsPost('accept', { assignment_id: assignmentId }),
  reject: (assignmentId, remarks) => logisticsPost('reject', { assignment_id: assignmentId, remarks }),
  pickup: (deliveryId) => logisticsPost('pickup', { delivery_id: deliveryId }),
  outForDelivery: (deliveryId) => logisticsPost('out_for_delivery', { delivery_id: deliveryId }),
  location: (deliveryId, latitude, longitude) => logisticsPost('location', { delivery_id: deliveryId, latitude, longitude }),
  complete: (deliveryId, { recipient, photo, collectedCentavos, remarks }) =>
    logisticsPost('complete', { delivery_id: deliveryId, recipient, collected_centavos: collectedCentavos, remarks }, photo),
  fail: (deliveryId, { reason, remarks, retryAt } = {}) =>
    logisticsPost('fail', { delivery_id: deliveryId, reason, remarks, retry_at: retryAt }),
  history: logisticsApi.history,
  proof: logisticsApi.proof,
  proofPhoto: logisticsApi.proofPhoto,
};
