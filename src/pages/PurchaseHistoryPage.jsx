import { formatPhilippineTime } from '../utils/philippineTime';
import { resolveMithiMediaUrl } from '../api/mithiMediaUrl';
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Navbar from "../components/shared/Navbar";
import Footer from "../components/shared/Footer";
import Toast from "../components/shared/Toast";
import { CustomerShipment } from "../components/shared/CustomerShipments";
import { allocatedDiscounts, independentShipments } from "../components/shared/customerShipmentData";
import { ordersApi, deliveryApi } from "../api/auth";

const peso = (n) =>
  "₱" + Number(n).toLocaleString("en-PH", { minimumFractionDigits: 2 });
const dateFmt = formatPhilippineTime;

const CANCELABLE = ["pending", "to_ship"];

const STATUS_STYLE = {
  pending: { bg: "var(--orange-l)", fg: "var(--orange-d)", label: "Pending" },
  to_ship: { bg: "#e8eefc", fg: "#4a60b8", label: "To ship" },
  shipped: { bg: "#e8eefc", fg: "#4a60b8", label: "Shipped" },
  out_for_delivery: { bg: "#fdf1e0", fg: "#c66f00", label: "Out for delivery" },
  delivered: { bg: "#e6f6ec", fg: "#2f8a68", label: "Delivered" },
  cancelled: { bg: "#fde8e8", fg: "#c23b3b", label: "Cancelled" },
};

function normalizeOrders(rawList) {
  if (!Array.isArray(rawList)) return [];
  const seen = new Map();

  for (const raw of rawList) {
    if (!raw || typeof raw !== "object") continue;
    const key = String(raw.id ?? raw.order_no ?? "").trim();
    if (!key) continue;

    if (!seen.has(key)) {
      seen.set(key, {
        ...raw,
        items: Array.isArray(raw.items) ? [...raw.items] : [],
      });
    } else if (Array.isArray(raw.items) && raw.items.length > 0) {
      const existing = seen.get(key);
      const itemKeys = new Set(
        existing.items.map(
          (it, idx) =>
            `${it.id ?? it.order_item_id ?? ""}|${it.name ?? ""}|${it.size ?? ""}|${it.color ?? ""}|${it.quantity ?? idx}`,
        ),
      );
      for (let idx = 0; idx < raw.items.length; idx += 1) {
        const it = raw.items[idx];
        const ik = `${it.id ?? it.order_item_id ?? ""}|${it.name ?? ""}|${it.size ?? ""}|${it.color ?? ""}|${it.quantity ?? idx}`;
        if (!itemKeys.has(ik)) {
          itemKeys.add(ik);
          existing.items.push(it);
        }
      }
    }
  }

  return Array.from(seen.values());
}

function ItemThumb({ item }) {
  const [failed, setFailed] = useState(false);
  const image = resolveMithiMediaUrl(item.image);
  if (!image || failed)
    return (
      <span style={{ fontSize: 11, color: "var(--muted)" }}>{item.name}</span>
    );
  return (
    <img
      src={image}
      alt={item.name}
      style={{ width: "100%", height: "100%", objectFit: "cover" }}
      onError={() => setFailed(true)}
    />
  );
}

export default function PurchaseHistoryPage() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [authRequired, setAuthRequired] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState({ message: "", type: "info" });
  const [cancelOpenId, setCancelOpenId] = useState(null);
  const [cancellingId, setCancellingId] = useState(null);

  function loadOrders() {
    return ordersApi
      .list()
      .then((res) => setOrders(normalizeOrders(res.data || [])))
      .catch((err) => {
        if (err.status === 401) setAuthRequired(true);
        else setError(err.message);
      });
  }

  useEffect(() => {
    loadOrders().finally(() => setLoading(false));
  }, []);

  async function handleCancel(order) {
    setCancellingId(order.id);
    try {
      await deliveryApi.cancel(order.order_no);
      await loadOrders();
      setCancelOpenId(null);
      setToast({
        message: "Order cancelled. Any amount paid will be refunded.",
        type: "success",
      });
    } catch (err) {
      if (err.status === 401) setAuthRequired(true);
      else setToast({ message: err.message, type: "error" });
    } finally {
      setCancellingId(null);
    }
  }

  return (
    <>
      <Navbar />
      <Toast
        message={toast.message}
        type={toast.type}
        onClose={() => setToast({ message: "", type: "info" })}
      />
      <main
        style={{
          maxWidth: 1100,
          margin: "40px auto",
          padding: "0 clamp(14px,3vw,40px) 60px",
        }}
      >
        <nav
          aria-label="Breadcrumb"
          style={{ fontSize: 13, color: "var(--muted)", marginBottom: 18 }}
        >
          <Link
            to="/"
            style={{ color: "var(--slate)", textDecoration: "none" }}
          >
            Home
          </Link>
          <span style={{ margin: "0 8px" }}>&gt;</span>
          <span style={{ color: "var(--slate-d)", fontWeight: 600 }}>
            Purchase History
          </span>
        </nav>

        <h1
          style={{
            fontSize: "clamp(26px,4vw,34px)",
            fontWeight: 900,
            color: "var(--slate)",
            marginBottom: 24,
          }}
        >
          Purchase History
        </h1>

        {loading && (
          <p style={{ color: "var(--muted)" }}>Loading your orders…</p>
        )}
        {error && <p style={{ color: "#E5484D" }}>{error}</p>}

        {authRequired && (
          <div
            style={{
              background: "#fff",
              border: "1px solid #f0eade",
              borderRadius: 16,
              padding: 32,
              textAlign: "center",
            }}
          >
            <p style={{ color: "var(--slate)", marginBottom: 16 }}>
              Please log in to see your orders.
            </p>
            <Link
              to="/login"
              className="buy"
              style={{ display: "inline-block", textDecoration: "none" }}
            >
              Go to Login
            </Link>
          </div>
        )}

        {!loading && !error && !authRequired && orders.length === 0 && (
          <div
            style={{
              background: "#fff",
              border: "1px solid #f0eade",
              borderRadius: 16,
              padding: 32,
              textAlign: "center",
            }}
          >
            <p style={{ color: "var(--muted)" }}>
              You have not placed any orders yet.
            </p>
            <Link
              to="/"
              className="buy"
              style={{
                display: "inline-block",
                textDecoration: "none",
                marginTop: 12,
              }}
            >
              Start shopping
            </Link>
          </div>
        )}

        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          {orders.map((order) => {
            const style = STATUS_STYLE[order.status] || STATUS_STYLE.pending;
            const shipments = independentShipments(order);
            const discounts = allocatedDiscounts(order, shipments);
            const canCancel = !shipments.length && (order.shipment_count ?? 0) < 2 && CANCELABLE.includes(order.status);
            return (
              <section
                key={order.id ?? order.order_no}
                style={{
                  background: "#fff",
                  border: "1px solid #f0eade",
                  borderRadius: 16,
                  overflow: "hidden",
                }}
              >
                <header
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 10,
                    padding: "16px 24px",
                    background: "var(--cream)",
                    borderBottom: "1px solid #f0eade",
                  }}
                >
                  <div>
                    <div
                      style={{
                        fontWeight: 800,
                        fontSize: 16,
                        color: "var(--slate)",
                      }}
                    >
                      {order.order_no}
                    </div>
                    <div style={{ fontSize: 12, color: "var(--muted)" }}>
                      {dateFmt(order.created_at)}
                    </div>
                  </div>
                  <span
                    style={{
                      padding: "5px 14px",
                      borderRadius: 999,
                      fontSize: 12,
                      fontWeight: 700,
                      background: style.bg,
                      color: style.fg,
                    }}
                  >
                    {style.label}
                  </span>
                </header>

                <div style={{ padding: 24 }}>
                  {shipments.length > 0 && (
                    <div className="customer-shipments">
                      <h3>{shipments.length} {shipments.length === 1 ? "shipment" : "shipments"}</h3>
                      {shipments.map(shipment => (
                        <CustomerShipment key={shipment.id} shipment={shipment} discount={discounts[shipment.id]} />
                      ))}
                    </div>
                  )}
                  {!shipments.length && order.items.map((it, i) => (
                    <div
                      key={
                        it.id ??
                        it.order_item_id ??
                        `${order.id ?? order.order_no}-${it.name}-${i}`
                      }
                      style={{
                        display: "grid",
                        gridTemplateColumns: "56px minmax(0,1fr) auto",
                        gap: 14,
                        alignItems: "center",
                        padding: "10px 0",
                        borderTop: i ? "1px dashed #f0eade" : 0,
                      }}
                    >
                      <div
                        style={{
                          width: 56,
                          height: 56,
                          borderRadius: 10,
                          background: "#f0eade",
                          overflow: "hidden",
                          display: "grid",
                          placeItems: "center",
                        }}
                      >
                        <ItemThumb item={it} />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            fontWeight: 600,
                            fontSize: 14,
                            color: "var(--slate-d)",
                            overflowWrap: "anywhere",
                          }}
                        >
                          {it.name}
                        </div>
                        <div style={{ fontSize: 12, color: "var(--muted)" }}>
                          {[it.size, it.color].filter(Boolean).join(" · ")}{" "}
                          {it.quantity ? `× ${it.quantity}` : ""}
                        </div>
                      </div>
                      <div
                        style={{
                          fontWeight: 700,
                          color: "var(--slate)",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {peso(it.subtotal)}
                      </div>
                    </div>
                  ))}

                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))",
                      gap: 12,
                      marginTop: 16,
                      paddingTop: 16,
                      borderTop: "1px solid #f0eade",
                      fontSize: 13,
                    }}
                  >
                    <div>
                      <span style={{ color: "var(--muted)" }}>Payment: </span>
                      <strong style={{ textTransform: "capitalize" }}>
                        {order.payment_method || "—"}
                      </strong>{" "}
                      ({order.payment_status})
                    </div>
                    <div>
                      <span style={{ color: "var(--muted)" }}>Delivery: </span>
                      <strong style={{ textTransform: "capitalize" }}>
                        {(order.delivery_status || "preparing").replace(
                          /_/g,
                          " ",
                        )}
                      </strong>
                    </div>
                    <div>
                      <span style={{ color: "var(--muted)" }}>Order shipping: </span>
                      <strong>
                        {order.shipping_fee > 0
                          ? peso(order.shipping_fee)
                          : "Free"}
                      </strong>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <span style={{ color: "var(--muted)" }}>Order total: </span>
                      <strong style={{ color: "var(--orange)" }}>
                        {peso(order.total)}
                      </strong>
                    </div>
                  </div>

                  {canCancel &&
                    cancelOpenId === order.id && (
                      <div
                        style={{
                          marginTop: 16,
                          background: "#fbf9f4",
                          border: "1px solid #f0eade",
                          borderRadius: 12,
                          padding: 14,
                        }}
                      >
                        <div
                          style={{
                            fontSize: 13,
                            color: "var(--slate-d)",
                            marginBottom: 10,
                          }}
                        >
                          Cancel this order? Reserved stock goes back to the
                          seller and any amount paid is marked for refund.
                        </div>
                        <div
                          style={{ display: "flex", gap: 8, flexWrap: "wrap" }}
                        >
                          <button
                            type="button"
                            disabled={cancellingId === order.id}
                            onClick={() => handleCancel(order)}
                            style={{
                              background: "#E5484D",
                              color: "#fff",
                              border: 0,
                              fontWeight: 700,
                              fontSize: 13,
                              padding: "8px 18px",
                              borderRadius: 999,
                              cursor: "pointer",
                            }}
                          >
                            {cancellingId === order.id
                              ? "Cancelling…"
                              : "Yes, cancel order"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setCancelOpenId(null)}
                            style={{
                              padding: "8px 18px",
                              background: "#f0eade",
                              border: 0,
                              borderRadius: 999,
                              fontSize: 13,
                              fontWeight: 600,
                              color: "var(--slate)",
                              cursor: "pointer",
                            }}
                          >
                            Keep order
                          </button>
                        </div>
                      </div>
                    )}

                  <div
                    style={{
                      display: "flex",
                      gap: 10,
                      justifyContent: "flex-end",
                      flexWrap: "wrap",
                      alignItems: "center",
                      marginTop: 16,
                    }}
                  >
                    {canCancel &&
                      cancelOpenId !== order.id && (
                        <button
                          type="button"
                          onClick={() => setCancelOpenId(order.id)}
                          style={{
                            background: "#fff",
                            border: "1px solid #E5484D",
                            color: "#E5484D",
                            fontWeight: 700,
                            fontSize: 13,
                            padding: "8px 18px",
                            borderRadius: 999,
                            cursor: "pointer",
                            marginRight: "auto",
                          }}
                        >
                          Cancel order
                        </button>
                      )}
                    <Link
                      to="/delivery-status"
                      className="buy"
                      style={{
                        textDecoration: "none",
                        background: "var(--slate)",
                      }}
                    >
                      Track delivery
                    </Link>
                    <Link
                      to="/"
                      className="buy"
                      style={{ textDecoration: "none" }}
                    >
                      Buy again
                    </Link>
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      </main>
      <Footer />
    </>
  );
}
