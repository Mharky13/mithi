import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Navbar from "../components/shared/Navbar";
import Toast from "../components/shared/Toast";
import { cartApi, authApi } from "../api/auth";

const API_BASE = (
  import.meta.env.VITE_API_BASE_URL ||
  import.meta.env.VITE_API_URL ||
  "https://mithi-kgae.onrender.com"
).replace(/\/+$/, "");

async function fetchActiveFlashSalesMap() {
  try {
    const res = await fetch(`${API_BASE}/flash_sales.php`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "list" }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false || !Array.isArray(data.flash_sales)) {
      return new Map();
    }
    const map = new Map();
    for (const sale of data.flash_sales) {
      const pid = Number(sale.product_id);
      const flashPrice = Number(sale.flash_price);
      if (Number.isSafeInteger(pid) && pid > 0 && flashPrice > 0) {
        map.set(pid, {
          flashPrice,
          originalPrice: Number(sale.original_price) || 0,
          flashStock: Number(sale.flash_stock) || 0,
          endsAt: sale.ends_at || null,
        });
      }
    }
    return map;
  } catch {
    return new Map();
  }
}

function resolveItemPricing(item, flashMap) {
  const pid = Number(item.product_id ?? item.id);
  const flash = flashMap?.get(pid);
  const qty = Math.max(1, Number(item.quantity || 1));
  const backendSubtotal = Number(item.subtotal);
  const backendUnit =
    Number(item.unit_price ?? item.price) ||
    (Number.isFinite(backendSubtotal) && backendSubtotal > 0
      ? backendSubtotal / qty
      : 0);

  const flashActive =
    flash &&
    Number(flash.flashPrice) > 0 &&
    (!flash.endsAt ||
      new Date(String(flash.endsAt).replace(" ", "T")).getTime() > Date.now());

  if (flashActive) {
    const unit =
      backendUnit > 0
        ? Math.min(backendUnit, Number(flash.flashPrice))
        : Number(flash.flashPrice);
    const originalUnit =
      Number(item.original_price) > unit
        ? Number(item.original_price)
        : Number(flash.originalPrice) > unit
          ? Number(flash.originalPrice)
          : backendUnit > unit
            ? backendUnit
            : 0;
    return {
      unitPrice: unit,
      originalUnitPrice: originalUnit,
      subtotal: Math.round(unit * qty * 100) / 100,
      isFlashSale: true,
    };
  }

  return {
    unitPrice: backendUnit,
    originalUnitPrice:
      Number(item.original_price) > backendUnit
        ? Number(item.original_price)
        : 0,
    subtotal: Number.isFinite(backendSubtotal)
      ? backendSubtotal
      : backendUnit * qty,
    isFlashSale: false,
  };
}

function CartItem({
  item,
  carts,
  activeCartId,
  onUpdateQty,
  onRemove,
  onSaveToWishlist,
  onVariant,
  onMoveItem,
  onMoveToNextCart,
  onToggleSelection,
  onOutOfStock,
  selected,
  busy,
}) {
  const [failed, setFailed] = useState(false);
  const variantLabel = [item.size, item.color].filter(Boolean).join(" · ");
  const options = Array.isArray(item.variants) ? item.variants : [];
  const otherCarts = carts.filter((c) => Number(c.id) !== Number(activeCartId));
  const peso = (n) =>
    "₱" + Number(n).toLocaleString("en-PH", { minimumFractionDigits: 2 });
  const stockCount = Number(item.stock ?? 0);
  const isOutOfStock = stockCount <= 0;
  const reachedMaxStock = item.quantity >= stockCount;
  const displaySubtotal = Number(item.effective_subtotal ?? item.subtotal ?? 0);
  const originalSubtotal =
    Number(item.original_unit_price || 0) > Number(item.unit_price || 0)
      ? Number(item.original_unit_price) * Math.max(1, Number(item.quantity || 1))
      : 0;

  function handleIncrementClick() {
    if (busy) return;
    if (isOutOfStock) {
      onOutOfStock?.(`${item.product_name} is out of stock.`);
      return;
    }
    if (reachedMaxStock) {
      onOutOfStock?.(`Only ${stockCount} in stock for ${item.product_name}.`);
      return;
    }
    onUpdateQty(item.cart_item_id, item.quantity + 1);
  }

  return (
    <div
      className="cart-item"
      style={{
        padding: 16,
        background: "#fff",
        borderRadius: 12,
        border: "1px solid #f0eade",
      }}
    >
      {/* Image */}
      <div
        className="cart-item-img"
        style={{
          background: "#f0eade",
          borderRadius: 10,
          display: "grid",
          placeItems: "center",
          overflow: "hidden",
          fontSize: 11,
          color: "#8b969f",
          textAlign: "center",
        }}
      >
        {item.image_url && !failed ? (
          <img
            src={item.image_url}
            alt={item.product_name}
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
            onError={() => setFailed(true)}
          />
        ) : (
          item.product_name
        )}
      </div>

      {/* Details */}
      <div className="cart-item-info">
        <div className="cart-item-title">
          <label className="cart-item-select">
            <input
              type="checkbox"
              checked={selected}
              onChange={() => onToggleSelection(item.cart_item_id)}
              aria-label={"Select " + item.product_name + " for checkout"}
            />
          </label>
          <div
            className="cart-item-name"
            style={{
              fontWeight: 600,
              fontSize: 15,
              color: "var(--slate-d)",
              marginBottom: 4,
            }}
          >
            {item.product_name}
          </div>
        </div>
        {variantLabel && (
          <div
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: "var(--orange-d)",
              marginBottom: 4,
            }}
          >
            {variantLabel}
          </div>
        )}
        {options.length > 0 && (
          <label style={{ display: "block", marginBottom: 4 }}>
            <span
              style={{
                display: "block",
                fontSize: 10,
                letterSpacing: ".04em",
                textTransform: "uppercase",
                color: "var(--muted)",
                marginBottom: 2,
              }}
            >
              Variant
            </span>
            <select
              className="custom-input"
              value={item.variant_id ?? ""}
              onChange={(e) =>
                onVariant(
                  item.cart_item_id,
                  Number(e.target.value),
                  item.quantity,
                )
              }
              disabled={busy}
              style={{
                fontSize: 12,
                padding: "5px 8px",
                maxWidth: 230,
                cursor: "pointer",
              }}
            >
              {item.variant_id == null && (
                <option value="" disabled>
                  Choose option
                </option>
              )}
              {options.map((v) => {
                const label =
                  [v.size, v.color].filter(Boolean).join(" · ") ||
                  v.sku ||
                  "Option";
                const soldOut = v.stock <= 0 && v.id !== item.variant_id;
                return (
                  <option key={v.id} value={v.id} disabled={soldOut}>
                    {label} — {peso(v.price)}
                    {soldOut ? " (out of stock)" : ""}
                  </option>
                );
              })}
            </select>
          </label>
        )}
        <div
          style={{
            fontSize: 13,
            fontWeight: isOutOfStock ? 700 : 400,
            color: isOutOfStock ? "#E5484D" : "var(--muted)",
          }}
        >
          {isOutOfStock ? "Out of stock" : `Stock: ${stockCount} left`}
        </div>

        {item.category && (
          <div style={{ marginBottom: 4 }}>
            <span
              style={{
                display: "inline-block",
                fontSize: 10,
                fontWeight: 700,
                padding: "2px 8px",
                borderRadius: 999,
                background: "var(--orange-l)",
                color: "var(--orange-d)",
              }}
            >
              {item.category}
            </span>
          </div>
        )}

        {/* Move Actions */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            flexWrap: "wrap",
            marginTop: 8,
          }}
        >
          <button
            type="button"
            onClick={() => onMoveToNextCart(item.cart_item_id)}
            disabled={busy}
            style={{
              fontSize: 11,
              fontWeight: 700,
              padding: "4px 10px",
              borderRadius: 6,
              border: "1px solid #f0eade",
              background: "#fff8f3",
              color: "var(--orange-d)",
              cursor: "pointer",
            }}
          >
            Move to Next Cart →
          </button>

          {otherCarts.length > 1 && (
            <select
              className="custom-input"
              value=""
              disabled={busy}
              onChange={(e) => {
                if (e.target.value)
                  onMoveItem(item.cart_item_id, Number(e.target.value));
              }}
              style={{
                fontSize: 11,
                padding: "3px 8px",
                maxWidth: 165,
                cursor: "pointer",
              }}
            >
              <option value="" disabled>
                Or pick cart…
              </option>
              {otherCarts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.item_count})
                </option>
              ))}
            </select>
          )}
        </div>
      </div>
      <button
        type="button"
        onClick={() => onSaveToWishlist(item)}
        disabled={busy}
        style={{
          fontSize: 11,
          fontWeight: 600,
          padding: "4px 10px",
          borderRadius: 6,
          border: "1px solid #e4e7ec",
          background: "#fff",
          color: "var(--slate)",
          cursor: "pointer",
        }}
      >
        ♡ Save to Wishlist
      </button>

      {/* Qty */}
      <div
        className="cart-item-qty"
        style={{ display: "flex", alignItems: "center", gap: 8 }}
      >
        <button
          type="button"
          onClick={() => onUpdateQty(item.cart_item_id, item.quantity - 1)}
          disabled={item.quantity <= 1 || busy}
          style={{
            width: 28,
            height: 28,
            border: "1px solid #d0d5dd",
            borderRadius: 6,
            background: "#fff",
            cursor: item.quantity <= 1 || busy ? "not-allowed" : "pointer",
            opacity: item.quantity <= 1 || busy ? 0.5 : 1,
            fontSize: 16,
            fontWeight: 600,
            color: "var(--slate)",
          }}
        >
          −
        </button>
        <span style={{ minWidth: 32, textAlign: "center", fontWeight: 600 }}>
          {item.quantity}
        </span>
        <button
          type="button"
          onClick={handleIncrementClick}
          disabled={busy}
          aria-label={`Increase quantity for ${item.product_name}`}
          style={{
            width: 28,
            height: 28,
            border: "1px solid #d0d5dd",
            borderRadius: 6,
            background: "#fff",
            cursor: busy ? "not-allowed" : "pointer",
            opacity: isOutOfStock || reachedMaxStock ? 0.55 : 1,
            fontSize: 16,
            fontWeight: 600,
            color: "var(--slate)",
          }}
        >
          +
        </button>
      </div>

      {/* Price + Remove */}
      <div className="cart-item-price" style={{ textAlign: "right" }}>
        <div
          style={{
            display: "inline-flex",
            alignItems: "baseline",
            justifyContent: "flex-end",
            gap: 6,
            flexWrap: "wrap",
            marginBottom: 4,
          }}
        >
          <span
            style={{
              fontSize: 18,
              fontWeight: 700,
              color: "var(--orange)",
            }}
          >
            {peso(displaySubtotal)}
          </span>
          {originalSubtotal > displaySubtotal && (
            <span
              style={{
                fontSize: 12,
                color: "var(--muted)",
                textDecoration: "line-through",
              }}
            >
              {peso(originalSubtotal)}
            </span>
          )}
        </div>
        <div>
          <button
            type="button"
            onClick={() => onRemove(item.cart_item_id)}
            disabled={busy}
            style={{
              background: "none",
              border: 0,
              color: "#E5484D",
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
              textDecoration: "underline",
            }}
          >
            Remove
          </button>
        </div>
      </div>
    </div>
  );
}

function LoginRequired({ message }) {
  return (
    <main
      style={{
        maxWidth: 900,
        margin: "60px auto",
        padding: "0 clamp(14px,3vw,40px)",
        textAlign: "center",
      }}
    >
      <div style={{ fontSize: 48, marginBottom: 16 }}>🔒</div>
      <h1
        style={{
          fontFamily: "'Montserrat', sans-serif",
          fontSize: 24,
          fontWeight: 700,
          color: "var(--slate)",
          marginBottom: 8,
        }}
      >
        {message}
      </h1>
      <Link
        to="/login"
        className="buy"
        style={{
          display: "inline-block",
          textDecoration: "none",
          marginTop: 12,
        }}
      >
        Go to Login
      </Link>
    </main>
  );
}

function NewCartModal({ open, onClose, onSubmit, busy }) {
  const [name, setName] = useState("");
  const presets = ["Next Payday", "Gifts", "Groceries", "Buy Later"];

  if (!open) return null;

  function handleFormSubmit(e) {
    e.preventDefault();
    if (!name.trim() || busy) return;
    onSubmit(name.trim(), () => setName(""));
  }

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(15, 23, 42, 0.5)",
        display: "grid",
        placeItems: "center",
        zIndex: 1000,
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "#fff",
          borderRadius: 16,
          padding: 24,
          width: "100%",
          maxWidth: 420,
          border: "1px solid #f0eade",
          boxShadow: "0 20px 40px rgba(0,0,0,0.18)",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 12,
          }}
        >
          <h3
            style={{
              fontFamily: "'Montserrat', sans-serif",
              fontSize: 18,
              fontWeight: 800,
              color: "var(--slate)",
              margin: 0,
            }}
          >
            Create New Cart
          </h3>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: "none",
              border: 0,
              fontSize: 18,
              color: "var(--muted)",
              cursor: "pointer",
              fontWeight: 700,
            }}
          >
            ✕
          </button>
        </div>

        <p
          style={{
            fontSize: 13,
            color: "var(--muted)",
            marginTop: 0,
            marginBottom: 14,
          }}
        >
          Organize your items by budget, payday, or occasion.
        </p>

        <div
          style={{
            display: "flex",
            gap: 6,
            flexWrap: "wrap",
            marginBottom: 14,
          }}
        >
          {presets.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setName(preset)}
              style={{
                padding: "5px 10px",
                borderRadius: 999,
                border:
                  name === preset
                    ? "1px solid var(--orange)"
                    : "1px solid #e4e7ec",
                background: name === preset ? "#fff8f3" : "#f9fafb",
                color: name === preset ? "var(--orange-d)" : "var(--slate)",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {preset}
            </button>
          ))}
        </div>

        <form onSubmit={handleFormSubmit}>
          <input
            type="text"
            autoFocus
            maxLength={60}
            placeholder="Enter cart name..."
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="custom-input"
            style={{
              width: "100%",
              padding: "10px 12px",
              fontSize: 14,
              marginBottom: 16,
            }}
          />
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              style={{
                padding: "9px 16px",
                borderRadius: 10,
                border: "1px solid #d0d5dd",
                background: "#fff",
                color: "var(--slate)",
                fontWeight: 600,
                fontSize: 13,
                cursor: "pointer",
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || !name.trim()}
              className="btn-primary"
              style={{ padding: "9px 18px", fontSize: 13 }}
            >
              {busy ? "Creating…" : "Create Cart"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function DeleteCartModal({ cart, onClose, onConfirm, busy }) {
  if (!cart) return null;

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(15, 23, 42, 0.5)",
        display: "grid",
        placeItems: "center",
        zIndex: 1000,
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "#fff",
          borderRadius: 16,
          padding: 24,
          width: "100%",
          maxWidth: 400,
          border: "1px solid #f0eade",
          boxShadow: "0 20px 40px rgba(0,0,0,0.18)",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 10,
          }}
        >
          <h3
            style={{
              fontFamily: "'Montserrat', sans-serif",
              fontSize: 18,
              fontWeight: 800,
              color: "var(--slate)",
              margin: 0,
            }}
          >
            Delete Cart?
          </h3>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: "none",
              border: 0,
              fontSize: 18,
              color: "var(--muted)",
              cursor: "pointer",
              fontWeight: 700,
            }}
          >
            ✕
          </button>
        </div>

        <p
          style={{
            fontSize: 14,
            color: "var(--muted)",
            marginTop: 0,
            marginBottom: 20,
            lineHeight: 1.5,
          }}
        >
          Are you sure you want to delete{" "}
          <strong style={{ color: "var(--slate)" }}>"{cart.name}"</strong>
          {Number(cart.item_count) > 0
            ? " and remove the " +
              cart.item_count +
              " item" +
              (Number(cart.item_count) === 1 ? "" : "s") +
              " inside it?"
            : "?"}
        </p>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            style={{
              padding: "9px 16px",
              borderRadius: 10,
              border: "1px solid #d0d5dd",
              background: "#fff",
              color: "var(--slate)",
              fontWeight: 600,
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onConfirm(cart.id)}
            disabled={busy}
            style={{
              padding: "9px 18px",
              borderRadius: 10,
              border: 0,
              background: "#E5484D",
              color: "#fff",
              fontWeight: 700,
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            {busy ? "Deleting…" : "Delete Cart"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function CartPage() {
  const [carts, setCarts] = useState([]);
  const [activeCartId, setActiveCartId] = useState(null);
  const [items, setItems] = useState([]);
  const [flashMap, setFlashMap] = useState(() => new Map());
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [budgetLimit, setBudgetLimit] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [showNewCartModal, setShowNewCartModal] = useState(false);
  const [cartToDelete, setCartToDelete] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authRequired, setAuthRequired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState({ message: "", type: "info" });
  const navigate = useNavigate();

  function applyCart(data, selectAll = false, overrideFlashMap = null) {
    const mapToUse = overrideFlashMap || flashMap;
    const safeData = data || {};
    const rawItems = Array.isArray(safeData.items) ? safeData.items : [];
    const cartItems = rawItems.map((item) => {
      const pricing = resolveItemPricing(item, mapToUse);
      return {
        ...item,
        unit_price: pricing.unitPrice,
        original_unit_price: pricing.originalUnitPrice,
        effective_subtotal: pricing.subtotal,
        is_flash_sale: pricing.isFlashSale,
      };
    });
    const userCarts = Array.isArray(safeData.carts) ? safeData.carts : [];
    const currentId =
      safeData.active_cart_id != null
        ? Number(safeData.active_cart_id)
        : activeCartId;

    setCarts(userCarts);
    if (safeData.active_cart_id != null) {
      setActiveCartId(Number(safeData.active_cart_id));
    }
    setItems(cartItems);

    const activeObj = userCarts.find((c) => Number(c.id) === Number(currentId));
    if (activeObj) {
      setBudgetLimit(
        activeObj.budget_limit != null ? String(activeObj.budget_limit) : "",
      );
    }
    if (selectAll) {
      setSelectedCategory("All");
    }

    const badgeTotal =
      userCarts.length > 0
        ? userCarts.reduce((sum, c) => sum + Number(c.item_count || 0), 0)
        : cartItems.length;
    window.dispatchEvent(
      new CustomEvent("mithi:cart", { detail: { count: badgeTotal } }),
    );

    if (selectAll) {
      setSelectedIds(
        new Set(cartItems.map((item) => Number(item.cart_item_id))),
      );
    } else {
      setSelectedIds(
        (current) =>
          new Set(
            [...current].filter((id) =>
              cartItems.some((item) => Number(item.cart_item_id) === id),
            ),
          ),
      );
    }
  }

  async function callCartEndpoint(action, payload = {}) {
    if (action === "get" && typeof cartApi?.get === "function") {
      return await cartApi.get(payload.cart_id || null);
    }
    if (action === "create_cart" && typeof cartApi?.createCart === "function") {
      return await cartApi.createCart(payload.name);
    }
    if (action === "delete_cart" && typeof cartApi?.deleteCart === "function") {
      return await cartApi.deleteCart(payload.cart_id);
    }
    if (action === "move_item" && typeof cartApi?.moveItem === "function") {
      return await cartApi.moveItem(
        payload.cart_id,
        payload.cart_item_id,
        payload.target_cart_id,
      );
    }
    if (action === "update" && typeof cartApi?.update === "function") {
      return await cartApi.update(
        payload.cart_item_id,
        payload.qty,
        payload.variant_id ?? null,
        payload.cart_id ?? null,
      );
    }
    if (action === "remove" && typeof cartApi?.remove === "function") {
      return await cartApi.remove(
        payload.cart_item_id,
        payload.cart_id ?? null,
      );
    }

    const endpoint = "/api/shopping_cart.php";
    const isGet = action === "get";
    const url =
      isGet && payload.cart_id
        ? endpoint +
          "?action=get&cart_id=" +
          encodeURIComponent(payload.cart_id)
        : isGet
          ? endpoint + "?action=get"
          : endpoint;

    const response = await fetch(url, {
      method: isGet ? "GET" : "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: isGet ? undefined : JSON.stringify({ action, ...payload }),
    });

    const text = await response.text();
    let json;
    try {
      json = JSON.parse(text.replace(/^\uFEFF/, "").trim());
    } catch {
      throw new Error(
        "Server returned an invalid response for /api/shopping_cart.php.",
      );
    }

    if (!response.ok || json.success === false) {
      const err = new Error(json.message || "Cart request failed.");
      err.status = response.status;
      throw err;
    }
    return json;
  }

  useEffect(() => {
    let cancelled = false;
    Promise.all([callCartEndpoint("get"), fetchActiveFlashSalesMap()])
      .then(([res, salesMap]) => {
        if (cancelled) return;
        setFlashMap(salesMap);
        applyCart(res.data, true, salesMap);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err.status === 401) setAuthRequired(true);
        else setToast({ message: err.message, type: "error" });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedItems = items.filter((item) =>
    selectedIds.has(Number(item.cart_item_id)),
  );
  const parsedBudget = Number(budgetLimit);
  const hasBudget = budgetLimit !== "" && parsedBudget > 0;

  async function handleSwitchCart(targetCartId) {
    if (Number(targetCartId) === Number(activeCartId) || busy) return;
    setBusy(true);
    try {
      const res = await callCartEndpoint("get", { cart_id: targetCartId });
      applyCart(res.data, true);
    } catch (err) {
      setToast({ message: err.message, type: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateCartSubmit(trimmedName, resetInput) {
    setBusy(true);
    try {
      const res = await callCartEndpoint("create_cart", { name: trimmedName });
      applyCart(res.data, true);
      resetInput();
      setShowNewCartModal(false);
      setToast({ message: 'Created "' + trimmedName + '"', type: "success" });
    } catch (err) {
      setToast({ message: err.message, type: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteCartConfirm(cartId) {
    setBusy(true);
    try {
      const res = await callCartEndpoint("delete_cart", { cart_id: cartId });
      applyCart(res.data, true);
      setCartToDelete(null);
      setToast({ message: "Cart deleted", type: "info" });
    } catch (err) {
      setToast({ message: err.message, type: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function handleMoveItem(cartItemId, targetCartId) {
    setBusy(true);
    try {
      const res = await callCartEndpoint("move_item", {
        cart_id: activeCartId,
        cart_item_id: cartItemId,
        target_cart_id: targetCartId,
      });
      applyCart(res.data, false);
      const targetName =
        (res.data?.carts || carts).find(
          (c) => Number(c.id) === Number(targetCartId),
        )?.name || "next cart";
      setToast({
        message: 'Moved item to "' + targetName + '"',
        type: "success",
      });
    } catch (err) {
      setToast({ message: err.message, type: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function handleMoveToNextCart(cartItemId) {
    setBusy(true);
    try {
      let targetCartId = null;
      let targetCartName = "Next Payday";

      if (carts.length > 1) {
        const currentIndex = carts.findIndex(
          (c) => Number(c.id) === Number(activeCartId),
        );
        const nextCart = carts[(currentIndex + 1) % carts.length];
        targetCartId = Number(nextCart.id);
        targetCartName = nextCart.name;
      } else {
        const created = await callCartEndpoint("create_cart", {
          name: "Next Payday",
        });
        targetCartId = Number(created.data.active_cart_id);
        targetCartName = "Next Payday";
      }

      const moved = await callCartEndpoint("move_item", {
        cart_id: activeCartId,
        cart_item_id: cartItemId,
        target_cart_id: targetCartId,
      });
      applyCart(moved.data, false);
      setToast({
        message: 'Moved item to "' + targetCartName + '"',
        type: "success",
      });
    } catch (err) {
      setToast({ message: err.message, type: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveBudget() {
    if (!activeCartId || busy) return;
    setBusy(true);
    try {
      const val = budgetLimit.trim() === "" ? null : Number(budgetLimit);
      const res = await cartApi.setBudget(activeCartId, val);
      applyCart(res.data, false);
      setToast({
        message: val ? "Cart budget saved." : "Cart budget cleared.",
        type: "success",
      });
    } catch (err) {
      setToast({ message: err.message, type: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function handleMoveCategoryToNextCart(categoryName) {
    if (!categoryName || categoryName === "All" || busy) return;
    const targetItems = items.filter(
      (it) => (it.category || "").toLowerCase() === categoryName.toLowerCase(),
    );

    if (targetItems.length === 0) return;

    setBusy(true);
    try {
      let targetCartId = null;
      let targetCartName = "Next Payday";

      if (carts.length > 1) {
        const currentIndex = carts.findIndex(
          (c) => Number(c.id) === Number(activeCartId),
        );
        const nextCart = carts[(currentIndex + 1) % carts.length];
        targetCartId = Number(nextCart.id);
        targetCartName = nextCart.name;
      } else {
        const created = await callCartEndpoint("create_cart", {
          name: "Next Payday",
        });
        targetCartId = Number(created.data.active_cart_id);
        targetCartName = "Next Payday";
      }

      let latestData = null;
      for (const it of targetItems) {
        const res = await callCartEndpoint("move_item", {
          cart_id: activeCartId,
          cart_item_id: it.cart_item_id,
          target_cart_id: targetCartId,
        });
        latestData = res.data;
      }

      if (latestData) applyCart(latestData, false);
      setSelectedCategory("All");
      setToast({
        message: `Moved ${targetItems.length} "${categoryName}" item${targetItems.length === 1 ? "" : "s"} to "${targetCartName}".`,
        type: "success",
      });
    } catch (err) {
      setToast({ message: err.message, type: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function handleSmartSplitToNextCart() {
    if (!hasBudget || selectedItems.length === 0 || busy) return;

    const sorted = [...selectedItems].sort(
      (a, b) =>
        Number(a.effective_subtotal ?? a.subtotal) -
        Number(b.effective_subtotal ?? b.subtotal),
    );
    let running = 0;
    const overflowIds = [];

    for (const item of sorted) {
      const sub = Number(item.effective_subtotal ?? item.subtotal ?? 0);
      if (running + sub <= parsedBudget) {
        running += sub;
      } else {
        overflowIds.push(Number(item.cart_item_id));
      }
    }

    if (overflowIds.length === 0) return;

    setBusy(true);
    try {
      let targetCartId = null;
      let targetCartName = "Next Payday";

      if (carts.length > 1) {
        const currentIndex = carts.findIndex(
          (c) => Number(c.id) === Number(activeCartId),
        );
        const nextCart = carts[(currentIndex + 1) % carts.length];
        targetCartId = Number(nextCart.id);
        targetCartName = nextCart.name;
      } else {
        const created = await callCartEndpoint("create_cart", {
          name: "Next Payday",
        });
        targetCartId = Number(created.data.active_cart_id);
        targetCartName = "Next Payday";
      }

      let latestData = null;
      for (const id of overflowIds) {
        const res = await callCartEndpoint("move_item", {
          cart_id: activeCartId,
          cart_item_id: id,
          target_cart_id: targetCartId,
        });
        latestData = res.data;
      }

      if (latestData) applyCart(latestData, false);
      setToast({
        message: `Moved ${overflowIds.length} overflow item${overflowIds.length === 1 ? "" : "s"} to "${targetCartName}" so your cart fits your budget!`,
        type: "success",
      });
    } catch (err) {
      setToast({ message: err.message, type: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveToWishlist(item) {
    if (busy) return;
    setBusy(true);
    try {
      await authApi.addWishlist(item.product_id);
      window.dispatchEvent(
        new CustomEvent("mithi:wishlist", {
          detail: { productId: item.product_id, saved: true },
        }),
      );
      const res = await callCartEndpoint("remove", {
        cart_id: activeCartId,
        cart_item_id: item.cart_item_id,
      });
      applyCart(res.data, false);
      setToast({
        message: `Saved "${item.product_name}" to your wishlist.`,
        type: "success",
      });
    } catch (err) {
      setToast({
        message: err.message || "Could not save to wishlist.",
        type: "error",
      });
    } finally {
      setBusy(false);
    }
  }

  function toggleStoreSelection(storeItems) {
    const storeItemIds = storeItems.map((i) => Number(i.cart_item_id));
    const allStoreSelected = storeItemIds.every((id) => selectedIds.has(id));
    setSelectedIds((current) => {
      const next = new Set(current);
      if (allStoreSelected) storeItemIds.forEach((id) => next.delete(id));
      else storeItemIds.forEach((id) => next.add(id));
      return next;
    });
  }

  function toggleSelection(cartItemId) {
    const id = Number(cartItemId);
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    setSelectedIds((current) =>
      items.every((item) => current.has(Number(item.cart_item_id)))
        ? new Set()
        : new Set(items.map((item) => Number(item.cart_item_id))),
    );
  }

  async function handleRemoveSelected() {
    const idsToRemove = [...selectedIds];
    if (idsToRemove.length === 0 || busy) return;
    setBusy(true);
    try {
      let latestData = null;
      for (const id of idsToRemove) {
        const res = await callCartEndpoint("remove", {
          cart_id: activeCartId,
          cart_item_id: id,
        });
        latestData = res.data;
      }
      if (latestData) applyCart(latestData, false);
      setToast({
        message: "Removed " + idsToRemove.length + " selected item(s)",
        type: "info",
      });
    } catch (err) {
      setToast({ message: err.message, type: "error" });
    } finally {
      setBusy(false);
    }
  }

  const outOfStockSelected = selectedItems.filter(
    (item) => Number(item.stock ?? 0) <= 0,
  );
  const exceedsStockSelected = selectedItems.filter(
    (item) =>
      Number(item.stock ?? 0) > 0 &&
      Number(item.quantity || 0) > Number(item.stock ?? 0),
  );
  const hasStockIssue =
    outOfStockSelected.length > 0 || exceedsStockSelected.length > 0;

  function proceedToCheckout() {
    const cartItemIds = selectedItems.map((item) => Number(item.cart_item_id));
    if (cartItemIds.length === 0) {
      setToast({
        message: "Select at least one product to check out.",
        type: "error",
      });
      return;
    }
    if (outOfStockSelected.length > 0) {
      const names = outOfStockSelected.map((it) => it.product_name).join(", ");
      setToast({
        message: `${names} ${outOfStockSelected.length === 1 ? "is" : "are"} out of stock. Remove or uncheck ${outOfStockSelected.length === 1 ? "it" : "them"} before placing an order.`,
        type: "error",
      });
      return;
    }
    if (exceedsStockSelected.length > 0) {
      const first = exceedsStockSelected[0];
      setToast({
        message: `Only ${Number(first.stock ?? 0)} left in stock for ${first.product_name}. Lower the quantity before placing an order.`,
        type: "error",
      });
      return;
    }
    if (overBudget) {
      setToast({
        message:
          "Your selection exceeds your cart budget cap. Reduce items or increase your budget.",
        type: "error",
      });
      return;
    }
    navigate("/checkout", {
      state: {
        cartItemIds,
        cartId: activeCartId,
      },
    });
  }

  async function handleUpdateQty(cartItemId, newQty) {
    if (newQty < 1) return;
    setBusy(true);
    try {
      const res = await callCartEndpoint("update", {
        cart_id: activeCartId,
        cart_item_id: cartItemId,
        qty: newQty,
      });
      applyCart(res.data, false);
    } catch (err) {
      setToast({ message: err.message, type: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function handleVariant(cartItemId, variantId, qty) {
    setBusy(true);
    try {
      const res = await callCartEndpoint("update", {
        cart_id: activeCartId,
        cart_item_id: cartItemId,
        variant_id: variantId,
        qty,
      });
      applyCart(res.data, false);
      setToast({ message: "Variant updated", type: "success" });
    } catch (err) {
      setToast({ message: err.message, type: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove(cartItemId) {
    setBusy(true);
    try {
      const res = await callCartEndpoint("remove", {
        cart_id: activeCartId,
        cart_item_id: cartItemId,
      });
      applyCart(res.data, false);
      setToast({ message: "Item removed from cart", type: "info" });
    } catch (err) {
      setToast({ message: err.message, type: "error" });
    } finally {
      setBusy(false);
    }
  }

  const selectedTotal = selectedItems.reduce(
    (sum, item) => sum + Number(item.effective_subtotal ?? item.subtotal ?? 0),
    0,
  );
  const allSelected = items.length > 0 && selectedItems.length === items.length;
  const totalCartBadge =
    carts.length > 0
      ? carts.reduce((sum, c) => sum + Number(c.item_count || 0), 0)
      : items.length;

  const activeCart = carts.find((c) => Number(c.id) === Number(activeCartId));
  const overBudget = hasBudget && selectedTotal > parsedBudget;
  const budgetPct = hasBudget
    ? Math.min(100, Math.round((selectedTotal / parsedBudget) * 100))
    : 0;
  const categories = [
    ...new Set(items.map((it) => it.category).filter(Boolean)),
  ];
  const visibleItems =
    selectedCategory === "All"
      ? items
      : items.filter((it) => it.category === selectedCategory);

  const storeGroups = visibleItems.reduce((acc, item) => {
    const key = String(item.store_id || 0);
    if (!acc[key]) {
      acc[key] = {
        storeId: Number(item.store_id || 0),
        storeName: item.store_name || "Mithi Seller",
        items: [],
      };
    }
    acc[key].items.push(item);
    return acc;
  }, {});

  if (loading) {
    return (
      <>
        <Navbar />
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast({ message: "", type: "info" })}
        />
        <main
          style={{ padding: 60, textAlign: "center", color: "var(--muted)" }}
        >
          Loading your cart…
        </main>
      </>
    );
  }

  if (authRequired) {
    return (
      <>
        <Navbar />
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast({ message: "", type: "info" })}
        />
        <LoginRequired message="Please log in to view your cart" />
      </>
    );
  }

  if (items.length === 0 && carts.length <= 1) {
    return (
      <>
        <Navbar cartCount={0} />
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast({ message: "", type: "info" })}
        />
        <NewCartModal
          open={showNewCartModal}
          onClose={() => setShowNewCartModal(false)}
          onSubmit={handleCreateCartSubmit}
          busy={busy}
        />
        <main
          style={{
            maxWidth: 900,
            margin: "60px auto",
            padding: "0 clamp(14px,3vw,40px)",
            textAlign: "center",
          }}
        >
          <div style={{ fontSize: 48, marginBottom: 16 }}>🛒</div>
          <h1
            style={{
              fontFamily: "'Montserrat', sans-serif",
              fontSize: 24,
              fontWeight: 700,
              color: "var(--slate)",
              marginBottom: 8,
            }}
          >
            Your cart is empty
          </h1>
          <p style={{ color: "var(--muted)", marginBottom: 24 }}>
            Add some items to get started!
          </p>
          <div
            style={{
              display: "flex",
              justifyContent: "center",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            <Link
              to="/"
              className="buy"
              style={{ display: "inline-block", textDecoration: "none" }}
            >
              Continue Shopping
            </Link>
            <button
              type="button"
              onClick={() => setShowNewCartModal(true)}
              disabled={busy}
              style={{
                padding: "10px 18px",
                borderRadius: 10,
                border: "1px solid var(--orange)",
                background: "#fff",
                color: "var(--orange)",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              + New Cart
            </button>
          </div>
        </main>
      </>
    );
  }

  return (
    <>
      <Navbar cartCount={totalCartBadge} />
      <Toast
        message={toast.message}
        type={toast.type}
        onClose={() => setToast({ message: "", type: "info" })}
      />
      <NewCartModal
        open={showNewCartModal}
        onClose={() => setShowNewCartModal(false)}
        onSubmit={handleCreateCartSubmit}
        busy={busy}
      />
      <DeleteCartModal
        cart={cartToDelete}
        onClose={() => setCartToDelete(null)}
        onConfirm={handleDeleteCartConfirm}
        busy={busy}
      />

      <main
        className="cart-page"
        style={{
          maxWidth: 1200,
          margin: "40px auto",
          padding: "0 clamp(14px,3vw,40px)",
        }}
      >
        {/* Header Bar */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 12,
            marginBottom: 20,
          }}
        >
          <h1
            style={{
              fontFamily: "'Montserrat Alternates', sans-serif",
              fontSize: "clamp(28px,4vw,36px)",
              fontWeight: 900,
              color: "var(--slate)",
              margin: 0,
            }}
          >
            Shopping Cart ({items.length})
          </h1>
          <button
            type="button"
            onClick={() => setShowNewCartModal(true)}
            disabled={busy || carts.length >= 6}
            style={{
              padding: "9px 16px",
              borderRadius: 10,
              border: "1px solid var(--orange)",
              background: "#fff",
              color: "var(--orange)",
              fontSize: 13,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            + New Cart
          </button>
        </div>

        {/* Multi-Cart Switcher Bar */}
        {carts.length > 0 && (
          <div
            style={{
              display: "flex",
              gap: 10,
              overflowX: "auto",
              paddingBottom: 12,
              marginBottom: 20,
            }}
          >
            {carts.map((c) => {
              const isActive = Number(c.id) === Number(activeCartId);
              return (
                <div
                  key={c.id}
                  onClick={() => handleSwitchCart(c.id)}
                  style={{
                    padding: "10px 14px",
                    borderRadius: 12,
                    border: isActive
                      ? "2px solid var(--orange)"
                      : "1px solid #f0eade",
                    background: isActive ? "#fff8f3" : "#fff",
                    cursor: isActive ? "default" : "pointer",
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    minWidth: 145,
                  }}
                >
                  <div>
                    <div
                      style={{
                        fontWeight: 700,
                        fontSize: 13,
                        color: isActive ? "var(--orange-d)" : "var(--slate)",
                      }}
                    >
                      {c.name}
                    </div>
                    <div style={{ fontSize: 11, color: "var(--muted)" }}>
                      {c.item_count} item{c.item_count === 1 ? "" : "s"} · ₱
                      {Number(c.total || 0).toLocaleString("en-PH", {
                        minimumFractionDigits: 2,
                      })}
                    </div>
                  </div>
                  {carts.length > 1 && (
                    <button
                      type="button"
                      title="Delete cart"
                      onClick={(e) => {
                        e.stopPropagation();
                        setCartToDelete(c);
                      }}
                      style={{
                        background: "none",
                        border: 0,
                        color: "#8b969f",
                        cursor: "pointer",
                        fontSize: 13,
                        fontWeight: 700,
                        marginLeft: "auto",
                      }}
                    >
                      ✕
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {items.length === 0 ? (
          <div
            style={{
              textAlign: "center",
              padding: "48px 20px",
              background: "#fff",
              borderRadius: 16,
              border: "1px solid #f0eade",
            }}
          >
            <div style={{ fontSize: 40, marginBottom: 12 }}>🛒</div>
            <h2
              style={{
                fontFamily: "'Montserrat', sans-serif",
                fontSize: 20,
                fontWeight: 700,
                color: "var(--slate)",
                marginBottom: 8,
              }}
            >
              "{activeCart?.name || "This cart"}" is empty
            </h2>
            <p style={{ color: "var(--muted)", marginBottom: 20 }}>
              Switch to another cart above or add items from the store.
            </p>
            <Link
              to="/"
              className="buy"
              style={{ display: "inline-block", textDecoration: "none" }}
            >
              Continue Shopping
            </Link>
          </div>
        ) : (
          <>
            {/* Category Filter Dropdown & Bulk Defer */}
            {categories.length > 0 && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: 10,
                  marginBottom: 14,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <label
                    htmlFor="cart-category-filter"
                    style={{
                      fontSize: 12,
                      fontWeight: 700,
                      color: "var(--slate)",
                    }}
                  >
                    Filter by Category:
                  </label>
                  <select
                    id="cart-category-filter"
                    className="custom-input"
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                    style={{
                      fontSize: 13,
                      padding: "6px 12px",
                      minWidth: 190,
                      cursor: "pointer",
                    }}
                  >
                    <option value="All">All Categories ({items.length})</option>
                    {categories.map((cat) => {
                      const count = items.filter(
                        (it) => it.category === cat,
                      ).length;
                      return (
                        <option key={cat} value={cat}>
                          {cat} ({count})
                        </option>
                      );
                    })}
                  </select>
                </div>

                {selectedCategory !== "All" && visibleItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      handleMoveCategoryToNextCart(selectedCategory)
                    }
                    disabled={busy}
                    style={{
                      padding: "8px 14px",
                      borderRadius: 10,
                      border: 0,
                      background: "var(--orange)",
                      color: "#fff",
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    Move All {selectedCategory} ({visibleItems.length}) to Next
                    Cart →
                  </button>
                )}
              </div>
            )}

            <div className="cart-select-all-row">
              <label className="cart-select-all">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={toggleSelectAll}
                />
                <span>Select all products</span>
              </label>
              <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                {selectedItems.length > 0 && (
                  <button
                    type="button"
                    onClick={handleRemoveSelected}
                    disabled={busy}
                    style={{
                      background: "none",
                      border: 0,
                      color: "#E5484D",
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: "pointer",
                      textDecoration: "underline",
                    }}
                  >
                    Remove Selected ({selectedItems.length})
                  </button>
                )}
                <span>
                  {selectedItems.length} of {items.length} selected
                </span>
              </div>
            </div>

            <div className="cart-layout">
              {/* Items Grouped by Shop */}
              <div
                style={{ display: "flex", flexDirection: "column", gap: 16 }}
              >
                {Object.values(storeGroups).map((group) => {
                  const allGroupSelected = group.items.every((i) =>
                    selectedIds.has(Number(i.cart_item_id)),
                  );
                  return (
                    <div
                      key={group.storeId || group.storeName}
                      style={{
                        background: "#faf7ee",
                        border: "1px solid #efe6d4",
                        borderRadius: 16,
                        padding: 12,
                        display: "flex",
                        flexDirection: "column",
                        gap: 10,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          padding: "4px 6px",
                        }}
                      >
                        <label
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 8,
                            cursor: "pointer",
                            fontWeight: 700,
                            fontSize: 13,
                            color: "var(--slate)",
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={allGroupSelected}
                            onChange={() => toggleStoreSelection(group.items)}
                          />
                          <span>🏪 {group.storeName}</span>
                        </label>
                        {group.storeId > 0 && (
                          <Link
                            to={`/shop/${group.storeId}`}
                            style={{
                              fontSize: 11,
                              fontWeight: 700,
                              color: "var(--orange-d)",
                              textDecoration: "none",
                            }}
                          >
                            Visit Shop ›
                          </Link>
                        )}
                      </div>

                      {group.items.map((item) => (
                        <CartItem
                          key={item.cart_item_id}
                          item={item}
                          carts={carts}
                          activeCartId={activeCartId}
                          onUpdateQty={handleUpdateQty}
                          onRemove={handleRemove}
                          onSaveToWishlist={handleSaveToWishlist}
                          onVariant={handleVariant}
                          onMoveItem={handleMoveItem}
                          onMoveToNextCart={handleMoveToNextCart}
                          onToggleSelection={toggleSelection}
                          onOutOfStock={(msg) =>
                            setToast({ message: msg, type: "error" })
                          }
                          selected={selectedIds.has(Number(item.cart_item_id))}
                          busy={busy}
                        />
                      ))}
                    </div>
                  );
                })}
              </div>

              {/* Summary */}
              <div
                className="cart-summary"
                style={{
                  background: "#fff",
                  border: "1px solid #f0eade",
                  borderRadius: 16,
                  padding: 24,
                }}
              >
                <h2
                  style={{
                    fontFamily: "'Montserrat', sans-serif",
                    fontSize: 20,
                    fontWeight: 700,
                    color: "var(--slate)",
                    marginBottom: 16,
                  }}
                >
                  Order Summary
                </h2>

                {/* Budget Cap & Auto-Split Helper */}
                <div style={{ marginBottom: 16 }}>
                  <label
                    style={{
                      display: "block",
                      fontSize: 12,
                      fontWeight: 600,
                      color: "var(--muted)",
                      marginBottom: 4,
                    }}
                  >
                    Budget Cap (Optional)
                  </label>
                  <div style={{ display: "flex", gap: 6 }}>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={7}
                      placeholder="e.g. 2000"
                      value={budgetLimit}
                      onChange={(e) => {
                        const digits = e.target.value
                          .replace(/\D/g, "")
                          .slice(0, 7);
                        if (!digits) {
                          setBudgetLimit("");
                          return;
                        }
                        const capped = Math.min(1000000, Number(digits));
                        setBudgetLimit(capped > 0 ? String(capped) : "");
                      }}
                      className="custom-input"
                      style={{
                        flex: 1,
                        minWidth: 0,
                        padding: "8px 10px",
                        fontSize: 13,
                      }}
                    />

                    <button
                      type="button"
                      onClick={handleSaveBudget}
                      disabled={busy}
                      style={{
                        padding: "8px 12px",
                        borderRadius: 10,
                        border: "1px solid #d0d5dd",
                        background: "#fff",
                        color: "var(--slate)",
                        fontWeight: 700,
                        fontSize: 12,
                        cursor: "pointer",
                      }}
                    >
                      Save
                    </button>
                  </div>
                  {overBudget && (
                    <div
                      style={{
                        marginTop: 8,
                        padding: "10px 12px",
                        borderRadius: 10,
                        background: "#fef2f2",
                        border: "1px solid #fecaca",
                        color: "#E5484D",
                        fontSize: 12,
                      }}
                    >
                      <div style={{ fontWeight: 700, marginBottom: 8 }}>
                        Over budget by ₱
                        {(selectedTotal - parsedBudget).toLocaleString(
                          "en-PH",
                          { minimumFractionDigits: 2 },
                        )}
                        .
                      </div>
                      <button
                        type="button"
                        onClick={handleSmartSplitToNextCart}
                        disabled={busy}
                        style={{
                          width: "100%",
                          padding: "8px 10px",
                          borderRadius: 8,
                          border: 0,
                          background: "var(--orange)",
                          color: "#fff",
                          fontWeight: 700,
                          fontSize: 12,
                          cursor: "pointer",
                        }}
                      >
                        ⚡ Smart-Split Overflow to Next Cart →
                      </button>
                    </div>
                  )}

                  {hasBudget && (
                    <div style={{ marginTop: 8 }}>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          flexWrap: "wrap",
                          gap: 4,
                          fontSize: 11,
                          fontWeight: 600,
                          color: overBudget ? "#E5484D" : "var(--muted)",
                          marginBottom: 4,
                        }}
                      >
                        <span>
                          ₱
                          {selectedTotal.toLocaleString("en-PH", {
                            minimumFractionDigits: 2,
                          })}{" "}
                          spent
                        </span>
                        <span style={{ overflowWrap: "anywhere" }}>
                          ₱
                          {parsedBudget.toLocaleString("en-PH", {
                            minimumFractionDigits: 2,
                          })}{" "}
                          limit
                        </span>
                      </div>
                      <div
                        style={{
                          height: 6,
                          borderRadius: 999,
                          background: "#f0eade",
                          overflow: "hidden",
                        }}
                      >
                        <div
                          style={{
                            height: "100%",
                            width: `${budgetPct}%`,
                            background: overBudget ? "#E5484D" : "#2f8a68",
                            transition: "width 0.25s ease",
                          }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div
                  className="cart-summary-breakdown"
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 12,
                    marginBottom: 16,
                    paddingBottom: 16,
                    borderBottom: "1px solid #f0eade",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: 14,
                    }}
                  >
                    <span style={{ color: "var(--muted)" }}>Subtotal</span>
                    <span style={{ fontWeight: 600, color: "var(--slate)" }}>
                      ₱
                      {selectedTotal.toLocaleString("en-PH", {
                        minimumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: 14,
                    }}
                  >
                    <span style={{ color: "var(--muted)" }}>Shipping</span>
                    <span style={{ fontWeight: 600, color: "var(--slate)" }}>
                      Calculated at checkout
                    </span>
                  </div>
                </div>
                <div
                  className="cart-summary-total"
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: 18,
                    fontWeight: 700,
                    marginBottom: 20,
                  }}
                >
                  <span style={{ color: "var(--slate)" }}>Total</span>
                  <span style={{ color: "var(--orange)" }}>
                    ₱
                    {selectedTotal.toLocaleString("en-PH", {
                      minimumFractionDigits: 2,
                    })}
                  </span>
                </div>
                {outOfStockSelected.length > 0 && (
                  <div
                    style={{
                      marginBottom: 10,
                      padding: "8px 12px",
                      borderRadius: 8,
                      background: "#fef2f2",
                      border: "1px solid #fecaca",
                      color: "#E5484D",
                      fontSize: 12,
                      fontWeight: 600,
                    }}
                  >
                    Out of stock:{" "}
                    {outOfStockSelected
                      .map((it) => it.product_name)
                      .join(", ")}
                  </div>
                )}
                <button
                  type="button"
                  className="btn-primary"
                  style={{
                    width: "100%",
                    opacity: overBudget || hasStockIssue ? 0.55 : 1,
                    cursor:
                      overBudget || hasStockIssue ? "not-allowed" : "pointer",
                  }}
                  onClick={proceedToCheckout}
                  disabled={
                    selectedItems.length === 0 || overBudget || hasStockIssue
                  }
                >
                  {outOfStockSelected.length > 0
                    ? "Product Out of Stock"
                    : overBudget
                      ? "Over Budget Limit"
                      : "Proceed to Checkout"}
                </button>
              </div>
            </div>
          </>
        )}
      </main>
    </>
  );
}