export const API_BASE = (import.meta.env.VITE_API_URL || 'https://mithi-kgae.onrender.com').replace(/\/+$/, '');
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

async function getCsrfToken() {
  const res = await sellerApi.csrf();
  return res?.data?.csrf_token || res?.csrf_token || '';
}

async function request(path, { method = 'GET', body, formData, headers } = {}) {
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

  let res;
  let rawText = '';
  try {
    res = await fetch(`${API_BASE}${path}`, opts);
    rawText = await res.text();
  } catch (err) {
    return {
      success: false,
      message: err instanceof Error && err.message ? err.message : 'Network request failed.',
    };
  }

  let data = {};
  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = { success: false, message: rawText.slice(0, 200) };
    }
  }

  if (!res.ok && typeof data.success === 'undefined') {
    data.success = false;
  }

  if (data?.token) {
    setAuthToken(data.token);
  }
  if (body?.action === 'logout') {
    setAuthToken(null);
  }

  return data;
}

function requireSellerSuccess(result) {
  if (!result?.success) {
    const error = new Error(result?.message || 'Seller Center request failed.');
    error.status = result?.status;
    throw error;
  }
  return result;
}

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

  logout: () =>
    request('/login.php', { method: 'POST', body: { action: 'logout' } }),

  profile: () =>
    request('/login.php', { method: 'POST', body: { action: 'profile' } }),

  verifyProfile: (fields) =>
    request('/login.php', { method: 'POST', body: { action: 'verify_profile', ...fields } }),

  updateName: (name) =>
    request('/login.php', { method: 'POST', body: { action: 'update_profile', name } }),

  updateProfilePhoto: (photoOrUrl) => {
    if (typeof photoOrUrl === 'string') {
      return request('/login.php', {
        method: 'POST',
        body: { action: 'profile_photo', profile_image_url: photoOrUrl },
      });
    }
    const formData = new FormData();
    formData.append('action', 'profile_photo');
    formData.append('photo', photoOrUrl);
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
    const csrfToken = await getCsrfToken();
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
    const csrfToken = await getCsrfToken();
    return request('/Seller/seller_inventory.php', {
      method: 'POST',
      body: { action: 'update', csrf_token: csrfToken, ...details },
    });
  },
  createProduct: async (details, images) => {
    const csrfToken = await getCsrfToken();
    const formData = new FormData();
    Object.entries({ action: 'create', csrf_token: csrfToken, ...details }).forEach(([key, value]) => {
      formData.append(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
    });
    images.forEach((image) => formData.append('images[]', image));
    return request('/Seller/seller_inventory.php', { method: 'POST', formData });
  },
  orders: async (params = {}) => {
    const qs = new URLSearchParams({ action: 'orders', ...params }).toString();
    return requireSellerSuccess(await request(`/Seller/seller_inventory.php?${qs}`, { method: 'GET' }));
  },
  decideOrder: async (orderNo, decision) => {
    const isApproval = decision === 'approve';
    return requireSellerSuccess(await request('/Seller/seller_dashboard.php', {
      method: 'POST',
      body: {
        action: isApproval ? 'approve_order' : 'reject_order',
        order_no: orderNo,
        note: isApproval
          ? 'Seller approved order and sent to deliveries'
          : 'Seller marked order as not approved',
      },
    }));
  },
  coupons: async () => requireSellerSuccess(await request('/Seller/seller_inventory.php?action=coupons', { method: 'GET' })),
  createCoupon: async (details) => {
    const csrfToken = await getCsrfToken();
    return requireSellerSuccess(await request('/Seller/seller_inventory.php', {
      method: 'POST',
      body: { action: 'create_coupon', csrf_token: csrfToken, ...details },
    }));
  },
  setCouponActive: async (id, isActive) => {
    const csrfToken = await getCsrfToken();
    return requireSellerSuccess(await request('/Seller/seller_inventory.php', {
      method: 'POST',
      body: { action: 'set_coupon_active', id, is_active: isActive ? 1 : 0, csrf_token: csrfToken },
    }));
  },
  reports: () => request('/Seller/seller_inventory.php?action=reports', { method: 'GET' }),
  notifications: () => request('/Seller/seller_inventory.php?action=notifications', { method: 'GET' }),
  readNotification: async (id) => {
    const csrfToken = await getCsrfToken();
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
  info: () => request('/checkout.php', { method: 'GET' }),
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
};

export const notificationsApi = {
  list: () => request('/notifications.php', { method: 'GET' }),
  read: (id) => request('/notifications.php', { method: 'POST', body: { action: 'read', id } }),
  readAll: () => request('/notifications.php', { method: 'POST', body: { action: 'read_all' } }),
};