import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import SellerShell from "../components/SellerShell";
import { peso } from "../hooks/sellerData";
import { pill } from "../hooks/useSeller";
import { sellerApi } from "../../api/auth";

const VERIFICATION_STORAGE_KEY = "mithi_seller_verification";

function resolveDashboardEndpoint() {
  const apiBase = (
    import.meta?.env?.VITE_API_BASE_URL ||
    import.meta?.env?.VITE_API_URL ||
    sellerApi?.baseUrl ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");

  return `${apiBase}/backend-php/Seller/seller_dashboard.php`;
}

const DASHBOARD_ENDPOINT = resolveDashboardEndpoint();

const RANGE_PRESETS = [
  { id: "7d", label: "Last 7 days", days: 7 },
  { id: "30d", label: "Last 30 days", days: 30 },
  { id: "90d", label: "Last 90 days", days: 90 },
  { id: "all", label: "All time", days: null },
  { id: "custom", label: "Custom range", days: null },
];

function readVerificationState() {
  try {
    const raw = localStorage.getItem(VERIFICATION_STORAGE_KEY);
    if (!raw) return { status: "approved", message: "" };
    const parsed = JSON.parse(raw);
    return {
      status: String(parsed?.status || "approved").toLowerCase(),
      message: String(parsed?.message || ""),
    };
  } catch {
    return { status: "approved", message: "" };
  }
}

function readAuthHeader() {
  try {
    const token =
      localStorage.getItem("mithi_auth_token") ||
      localStorage.getItem("mithi_token") ||
      localStorage.getItem("token") ||
      "";
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

function parseOrderDate(order) {
  const raw =
    order?.created_at ||
    order?.createdAt ||
    order?.date ||
    order?.order_date ||
    order?.updated_at ||
    "";
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

function toDateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatShortDate(dateKey) {
  const [y, m, d] = String(dateKey).split("-").map(Number);
  if (!y || !m || !d) return dateKey;
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString("en-PH", { month: "short", day: "numeric" });
}

function isCancelledOrRejected(status) {
  return [
    "cancelled",
    "canceled",
    "rejected",
    "refunded",
    "not_approved",
  ].includes(String(status || "").toLowerCase());
}

export default function DashboardPage() {
  const location = useLocation();
  const statsRef = useRef(null);
  const stockListRef = useRef(null);
  const busyOrderRef = useRef(null);

  const [pushBanner, setPushBanner] = useState("");
  const [bannerError, setBannerError] = useState(false);
  const [decisionBusy, setDecisionBusy] = useState({
    orderKey: null,
    mode: null,
  });
  const [verification, setVerification] = useState(() =>
    readVerificationState(),
  );

  // Analytics & chart state
  const [dateRangePreset, setDateRangePreset] = useState("30d");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [chartMetric, setChartMetric] = useState("revenue"); // "revenue" | "orders"
  const [hoveredBucket, setHoveredBucket] = useState(null);
  const [allOrders, setAllOrders] = useState([]);
  const [reportSummary, setReportSummary] = useState({});

  // Price-only product management & price history state
  const [productsList, setProductsList] = useState([]);
  const [priceHistory, setPriceHistory] = useState([]);
  const [selectedProductId, setSelectedProductId] = useState("");
  const [priceForm, setPriceForm] = useState({
    price: "",
    reason: "",
  });
  const [savingPrice, setSavingPrice] = useState(false);

  useEffect(() => {
    setVerification(readVerificationState());
  }, [location.key]);

  const effectiveStatus = String(
    location.state?.verificationStatus || verification.status || "approved",
  ).toLowerCase();
  const isBanned =
    effectiveStatus === "banned" || effectiveStatus === "blocked";
  const isLimitedAccess =
    !isBanned &&
    (effectiveStatus === "deferred" || effectiveStatus === "rejected");
  const isWaitingApproval =
    !isBanned &&
    (effectiveStatus === "pending" || Boolean(location.state?.justSubmittedNow));

  const loadSellerData = useCallback(async (isBackground = false) => {
    try {
      const [reports, orderResponse, productResponse, dashExtra] =
        await Promise.all([
          sellerApi.reports().catch(() => null),
          sellerApi.orders().catch(() => null),
          sellerApi.products({ page_size: 50 }).catch(() => null),
          fetch(DASHBOARD_ENDPOINT, {
            credentials: "include",
            headers: readAuthHeader(),
          })
            .then((r) => r.json().catch(() => null))
            .catch(() => null),
        ]);

      const reportData = reports?.data || {};
      const dashRecentOrders = Array.isArray(dashExtra?.data?.recent_orders)
        ? dashExtra.data.recent_orders
        : [];
      const dashByOrderNo = new Map();
      const dashById = new Map();
      for (const dOrd of dashRecentOrders) {
        if (dOrd?.order_no) dashByOrderNo.set(String(dOrd.order_no), dOrd);
        if (dOrd?.id != null) dashById.set(String(dOrd.id), dOrd);
      }

      const rawOrders = Array.isArray(orderResponse?.data?.items)
        ? orderResponse.data.items
        : Array.isArray(orderResponse?.data)
          ? orderResponse.data
          : dashRecentOrders;

      const orders = rawOrders.map((ord) => {
        const matched =
          (ord?.order_no && dashByOrderNo.get(String(ord.order_no))) ||
          (ord?.id != null && dashById.get(String(ord.id))) ||
          null;
        if (!matched) return ord;
        return {
          ...ord,
          status: matched.status || ord.status,
          delivery_status: matched.delivery_status ?? ord.delivery_status,
          tracking_no: matched.tracking_no ?? ord.tracking_no,
        };
      });

      const resolvedProducts = Array.isArray(dashExtra?.data?.products)
        ? dashExtra.data.products
        : Array.isArray(productResponse?.data?.items)
          ? productResponse.data.items
          : [];

      setReportSummary(reportData);
      setAllOrders((prev) => {
        if (!busyOrderRef.current) return orders;
        const busyKey = String(busyOrderRef.current);
        return orders.map((nextOrd) => {
          const k = String(nextOrd?.order_no || nextOrd?.id || "");
          if (k !== busyKey) return nextOrd;
          const existing = prev.find(
            (p) => String(p?.order_no || p?.id || "") === busyKey,
          );
          return existing || nextOrd;
        });
      });

      setProductsList(resolvedProducts);
      setSelectedProductId((prev) => {
        if (
          prev &&
          resolvedProducts.some((item) => String(item.id) === String(prev))
        ) {
          return prev;
        }
        const firstId = resolvedProducts[0]?.id
          ? String(resolvedProducts[0].id)
          : "";
        if (firstId) {
          setPriceForm((f) => ({
            ...f,
            price:
              f.price === ""
                ? String(resolvedProducts[0].price ?? "")
                : f.price,
          }));
        }
        return firstId;
      });

      if (Array.isArray(dashExtra?.data?.price_history)) {
        setPriceHistory(dashExtra.data.price_history);
      }

      const lowStock = resolvedProducts.filter(
        (product) =>
          Number(product.quantity ?? 0) <=
          Number(product.reorderLevel ?? product.threshold ?? 5),
      );

      const pendingCount = orders.filter(
        (order) =>
          ![
            "delivered",
            "complete",
            "completed",
            "cancelled",
            "canceled",
            "rejected",
            "not_approved",
            "to_ship",
            "shipped",
            "out_for_delivery",
          ].includes(String(order.status || "").toLowerCase()),
      ).length;

      const totalSalesVal =
        reportData.sales_total ?? dashExtra?.data?.revenue ?? 0;
      const totalOrdersVal =
        reportData.order_count ?? dashExtra?.data?.order_count ?? orders.length;

      const stats = [
        {
          label: "Total sale",
          value: peso(Number(totalSalesVal)),
          icon: "wallet",
        },
        {
          label: "Total orders",
          value: Number(totalOrdersVal),
          icon: "receipt-text",
        },
        { label: "Pending Orders", value: pendingCount, icon: "box" },
        {
          label: "Low/ Out of stock",
          value: lowStock.length,
          icon: "triangle-alert",
        },
      ];

      if (statsRef.current) {
        statsRef.current.innerHTML = stats
          .map(
            (stat) =>
              `<section class="panel p-4"><div class="stat-head"><span class="stat-icon">${iconHtml(stat.icon)}</span><p class="stat-label">${stat.label}</p></div><p class="stat-value">${escapeHtml(stat.value)}</p></section>`,
          )
          .join("");
      }

      if (stockListRef.current) {
        stockListRef.current.innerHTML = lowStock
          .map(
            (product) =>
              `<li>${escapeHtml(product.name)}<span class="stock-badge">${Number(product.quantity ?? 0) === 0 ? "Out of stock" : `${Number(product.quantity ?? 0)} left`}</span></li>`,
          )
          .join("");
      }
    } catch (error) {
      if (!isBackground && statsRef.current) {
        statsRef.current.textContent =
          error?.message || "Could not load seller data.";
      }
    }
  }, []);

  useEffect(() => {
    loadSellerData(false);
  }, [loadSellerData]);

  useEffect(() => {
    const pollTimer = setInterval(() => {
      if (!busyOrderRef.current) {
        loadSellerData(true);
      }
    }, 8000);
    return () => clearInterval(pollTimer);
  }, [loadSellerData]);

  const handleOrderDecision = async (order, decision) => {
    const orderKey = String(order?.order_no ?? order?.id ?? "").trim();
    if (!orderKey || busyOrderRef.current) return;

    if (isBanned) {
      setBannerError(true);
      setPushBanner(
        "Account blocked/banned: Non-cooperative or unresponsive sellers cannot process orders.",
      );
      return;
    }

    if (isLimitedAccess) {
      setBannerError(true);
      setPushBanner(
        "Limited access: Click Submit now to complete business verification and wait for admin approval.",
      );
      return;
    }

    const isApprove = decision === "approve";
    busyOrderRef.current = orderKey;
    setDecisionBusy({ orderKey, mode: decision });
    setPushBanner("");
    setBannerError(false);

    try {
      const res = await fetch(DASHBOARD_ENDPOINT, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...readAuthHeader(),
        },
        body: JSON.stringify({
          action: isApprove ? "approve_order" : "reject_order",
          order_no: order.order_no ?? orderKey,
          order_id: order.id ?? undefined,
          note: isApprove
            ? "Seller approved order and sent to deliveries"
            : "Seller marked order as not approved",
        }),
      });

      const rawText = await res.text();
      let json = {};
      try {
        json = JSON.parse(rawText.replace(/^\uFEFF/, "").trim());
      } catch {
        json = {};
      }

      if (!res.ok || !json?.success) {
        const detail =
          json?.message ||
          json?.error ||
          (rawText && rawText.trim() ? rawText.trim().slice(0, 160) : "");
        throw new Error(
          detail
            ? `${detail} (HTTP ${res.status})`
            : `Could not update order (HTTP ${res.status}).`,
        );
      }

      const nextStatus =
        json?.data?.order_status ||
        json?.data?.status ||
        (isApprove ? "to_ship" : "cancelled");
      const nextDeliveryStatus =
        json?.data?.delivery_status ?? (isApprove ? "preparing" : null);
      const nextTrackingNo =
        json?.data?.tracking_no ?? order?.tracking_no ?? null;

      setAllOrders((prev) =>
        prev.map((item) => {
          const itemKey = String(item?.order_no ?? item?.id ?? "");
          const targetMatch =
            itemKey === orderKey ||
            (order?.id != null && String(item?.id) === String(order.id));
          if (!targetMatch) return item;
          return {
            ...item,
            status: nextStatus,
            delivery_status: nextDeliveryStatus,
            tracking_no: nextTrackingNo,
          };
        }),
      );

      const trk = json?.data?.tracking_no
        ? ` · Tracking: ${json.data.tracking_no}`
        : "";
      setBannerError(false);
      setPushBanner(
        isApprove
          ? `Order ${orderKey}: Approved (${nextStatus}) and sent to Deliveries${trk}.`
          : `Order ${orderKey}: Marked as Not Approved (${nextStatus}).`,
      );

      busyOrderRef.current = null;
      await loadSellerData(true);
    } catch (err) {
      busyOrderRef.current = null;
      setBannerError(true);
      setPushBanner(err?.message || "Failed to update order.");
    } finally {
      busyOrderRef.current = null;
      setDecisionBusy({ orderKey: null, mode: null });
    }
  };

  const analytics = useMemo(() => {
    const now = new Date();
    const endOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      23,
      59,
      59,
      999,
    );

    let startDate = null;
    let endDate = endOfToday;

    const presetObj = RANGE_PRESETS.find((r) => r.id === dateRangePreset);
    if (presetObj && typeof presetObj.days === "number") {
      startDate = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() - (presetObj.days - 1),
        0,
        0,
        0,
        0,
      );
    } else if (dateRangePreset === "custom") {
      if (customStart) {
        const s = new Date(`${customStart}T00:00:00`);
        if (!Number.isNaN(s.getTime())) startDate = s;
      }
      if (customEnd) {
        const e = new Date(`${customEnd}T23:59:59.999`);
        if (!Number.isNaN(e.getTime())) endDate = e;
      }
    }

    const filteredOrders = allOrders.filter((order) => {
      const dt = parseOrderDate(order);
      if (!dt) return dateRangePreset === "all";
      if (startDate && dt < startDate) return false;
      if (endDate && dt > endDate) return false;
      return true;
    });

    const validOrders = filteredOrders.filter(
      (o) => !isCancelledOrRejected(o.status),
    );

    const periodRevenue = validOrders.reduce(
      (acc, o) => acc + Number(o.total ?? o.amount ?? 0),
      0,
    );
    const periodOrderCount = validOrders.length;
    const avgOrderValue =
      periodOrderCount > 0 ? periodRevenue / periodOrderCount : 0;

    // Build daily buckets for chart
    const bucketMap = new Map();
    if (startDate && endDate && startDate <= endDate) {
      const cursor = new Date(
        startDate.getFullYear(),
        startDate.getMonth(),
        startDate.getDate(),
      );
      const limit = new Date(
        endDate.getFullYear(),
        endDate.getMonth(),
        endDate.getDate(),
      );
      let safety = 0;
      while (cursor <= limit && safety < 180) {
        const key = toDateKey(cursor);
        bucketMap.set(key, {
          key,
          label: formatShortDate(key),
          revenue: 0,
          orders: 0,
        });
        cursor.setDate(cursor.getDate() + 1);
        safety += 1;
      }
    }

    for (const order of validOrders) {
      const dt = parseOrderDate(order);
      const key = dt ? toDateKey(dt) : "undated";
      if (!bucketMap.has(key)) {
        bucketMap.set(key, {
          key,
          label: key === "undated" ? "Recent" : formatShortDate(key),
          revenue: 0,
          orders: 0,
        });
      }
      const b = bucketMap.get(key);
      b.revenue += Number(order.total ?? order.amount ?? 0);
      b.orders += 1;
    }

    const series = Array.from(bucketMap.values());

    // Top-selling product breakdown
    const productSalesMap = new Map();
    const productById = new Map();
    const productByName = new Map();
    for (const prod of productsList) {
      if (prod.id != null) productById.set(String(prod.id), prod);
      if (prod.name) {
        productByName.set(String(prod.name).trim().toLowerCase(), prod);
      }
    }

    for (const order of validOrders) {
      const orderTotal = Number(order.total ?? order.amount ?? 0);
      const items = Array.isArray(order.items)
        ? order.items
        : Array.isArray(order.line_items)
          ? order.line_items
          : [];

      if (items.length > 0) {
        for (const item of items) {
          const name =
            item.name ||
            item.product_name ||
            item.title ||
            (item.product_id && productById.get(String(item.product_id))?.name) ||
            "Store Item";
          const qty = Math.max(1, Number(item.quantity ?? item.qty ?? 1));
          const unitPrice = Number(
            item.price ??
              item.unit_price ??
              (item.product_id && productById.get(String(item.product_id))?.price) ??
              0,
          );
          const lineRevenue =
            item.subtotal != null
              ? Number(item.subtotal)
              : item.total != null
                ? Number(item.total)
                : unitPrice > 0
                  ? unitPrice * qty
                  : orderTotal / items.length;

          const key = String(name).trim().toLowerCase();
          const current = productSalesMap.get(key) || {
            name: String(name).trim(),
            units: 0,
            revenue: 0,
            orders: 0,
          };
          current.units += qty;
          current.revenue += lineRevenue;
          current.orders += 1;
          productSalesMap.set(key, current);
        }
      } else {
        const label =
          order.product_name ||
          order.item_name ||
          (order.product_id && productById.get(String(order.product_id))?.name) ||
          productsList[0]?.name ||
          `Order ${order.order_no || order.id || ""}`.trim();
        const key = String(label).trim().toLowerCase();
        const current = productSalesMap.get(key) || {
          name: String(label).trim(),
          units: 0,
          revenue: 0,
          orders: 0,
        };
        current.units += Math.max(
          1,
          Number(order.quantity ?? order.items_count ?? 1),
        );
        current.revenue += orderTotal;
        current.orders += 1;
        productSalesMap.set(key, current);
      }
    }

    if (productSalesMap.size === 0 && productsList.length > 0) {
      for (const prod of productsList.slice(0, 5)) {
        const key = String(prod.name || prod.id).toLowerCase();
        productSalesMap.set(key, {
          name: prod.name || `Product #${prod.id}`,
          units: 0,
          revenue: 0,
          orders: 0,
          stock: Number(prod.quantity ?? 0),
        });
      }
    }

    const totalBreakdownRevenue = Array.from(productSalesMap.values()).reduce(
      (sum, item) => sum + item.revenue,
      0,
    );

    const topProducts = Array.from(productSalesMap.values())
      .sort((a, b) => b.revenue - a.revenue || b.units - a.units)
      .slice(0, 6)
      .map((item) => {
        const matchedCatalog = productByName.get(item.name.toLowerCase());
        return {
          ...item,
          sharePct:
            totalBreakdownRevenue > 0
              ? Math.round((item.revenue / totalBreakdownRevenue) * 1000) / 10
              : 0,
          currentPrice:
            matchedCatalog?.price != null ? Number(matchedCatalog.price) : null,
        };
      });

    return {
      periodRevenue,
      periodOrderCount,
      avgOrderValue,
      series,
      topProducts,
      totalBreakdownRevenue,
    };
  }, [allOrders, dateRangePreset, customStart, customEnd, productsList]);

  const handleSelectProduct = (idStr) => {
    setSelectedProductId(idStr);
    const match = productsList.find(
      (item) => String(item.id) === String(idStr),
    );
    setPriceForm((prev) => ({
      ...prev,
      price: match ? String(match.price ?? "") : "",
    }));
  };

  const handleUpdatePrice = async (e) => {
    e.preventDefault();
    if (isBanned) {
      setBannerError(true);
      setPushBanner("Account is blocked/banned from updating prices.");
      return;
    }
    if (
      !selectedProductId ||
      priceForm.price === "" ||
      Number(priceForm.price) < 0
    ) {
      setBannerError(true);
      setPushBanner("Select an existing product and enter a valid price.");
      return;
    }

    setSavingPrice(true);
    setPushBanner("");
    setBannerError(false);
    try {
      const res = await fetch(DASHBOARD_ENDPOINT, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...readAuthHeader(),
        },
        body: JSON.stringify({
          action: "update_price",
          product_id: Number(selectedProductId),
          price: Number(priceForm.price),
          reason: priceForm.reason.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(
          json?.message || `Could not update price (HTTP ${res.status})`,
        );
      }
      setBannerError(false);
      setPushBanner(json.message || "Product price updated.");
      setPriceForm((prev) => ({ ...prev, reason: "" }));
      await loadSellerData(true);
    } catch (err) {
      setBannerError(true);
      setPushBanner(err?.message || "Failed to update price.");
    } finally {
      setSavingPrice(false);
    }
  };

  const maxMetricValue = useMemo(() => {
    const vals = analytics.series.map((d) =>
      chartMetric === "revenue" ? d.revenue : d.orders,
    );
    return Math.max(1, ...vals);
  }, [analytics.series, chartMetric]);

  return (
    <SellerShell>
      <section className="page-banner">
        <div>
          <h1>Kamusta, Sis</h1>
          <p>
            Overview of your shop, sales analytics, product pricing, and orders.
          </p>
        </div>
        <Link
          to="/home"
          className="btn-outline"
          style={{ minWidth: 140, padding: "0 14px" }}
        >
          Go to Homepage
        </Link>
        <span data-banner-mark></span>
      </section>

      {isBanned && (
        <section
          className="panel"
          role="alert"
          style={{
            marginBottom: 16,
            borderLeft: "4px solid #dc2626",
          }}
        >
          <strong>Account Blocked / Banned</strong>
          <p className="panel-desc" style={{ marginTop: 4 }}>
            {verification.message ||
              "Your seller account has been blocked/banned for being unresponsive or non-cooperative. Active listings are hidden."}
          </p>
        </section>
      )}

      {isLimitedAccess && (
        <section
          className="panel"
          role="region"
          aria-label="Limited seller access"
          style={{
            marginBottom: 16,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 16,
            flexWrap: "wrap",
            borderLeft: "4px solid var(--orange, #f97316)",
          }}
        >
          <div>
            <strong>Limited Access</strong>
            <p className="panel-desc" style={{ marginTop: 4 }}>
              {verification.message ||
                "You selected Submit Later. Complete business verification and keep response times prompt to avoid account restrictions."}
            </p>
          </div>
          <Link to="/seller/onboarding/business" className="btn-pill">
            Submit now
          </Link>
        </section>
      )}

      {isWaitingApproval && (
        <section
          className="panel"
          role="status"
          aria-label="Verification status"
          style={{
            marginBottom: 16,
            borderLeft: "4px solid #d97706",
          }}
        >
          <strong>Waiting for admin approval</strong>
          <p className="panel-desc" style={{ marginTop: 4 }}>
            Your business information and documents are under admin review.
          </p>
        </section>
      )}

      <div className="stats-grid" id="stats" ref={statsRef}></div>

      {/* Interactive Sales Analytics & Charts */}
      <section className="panel" style={{ marginTop: 20 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <div>
            <h2>Sales analytics &amp; reports</h2>
            <p className="panel-desc">
              Filter by date range, switch between revenue and order volume, and
              inspect top-selling products.
            </p>
          </div>

          <div
            style={{
              display: "flex",
              gap: 6,
              flexWrap: "wrap",
              alignItems: "center",
            }}
          >
            {RANGE_PRESETS.map((preset) => {
              const active = dateRangePreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={active ? "btn-primary" : "btn-outline"}
                  style={{ padding: "6px 12px", fontSize: 12 }}
                  onClick={() => setDateRangePreset(preset.id)}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        {dateRangePreset === "custom" && (
          <div
            style={{
              display: "flex",
              gap: 10,
              flexWrap: "wrap",
              alignItems: "center",
              marginTop: 12,
            }}
          >
            <label style={{ fontSize: 12 }}>
              From{" "}
              <input
                type="date"
                className="control"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                style={{ width: "auto", display: "inline-block" }}
              />
            </label>
            <label style={{ fontSize: 12 }}>
              To{" "}
              <input
                type="date"
                className="control"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                style={{ width: "auto", display: "inline-block" }}
              />
            </label>
          </div>
        )}

        {/* Filtered Period Summary Strip */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
            gap: 12,
            marginTop: 16,
          }}
        >
          <div
            style={{
              padding: "12px 14px",
              borderRadius: 10,
              border: "1px solid var(--border, #e5e7eb)",
            }}
          >
            <div style={{ fontSize: 12, color: "var(--muted-foreground)" }}>
              Filtered Sales
            </div>
            <div style={{ fontSize: 18, fontWeight: 700, marginTop: 2 }}>
              {peso(analytics.periodRevenue)}
            </div>
          </div>
          <div
            style={{
              padding: "12px 14px",
              borderRadius: 10,
              border: "1px solid var(--border, #e5e7eb)",
            }}
          >
            <div style={{ fontSize: 12, color: "var(--muted-foreground)" }}>
              Filtered Orders
            </div>
            <div style={{ fontSize: 18, fontWeight: 700, marginTop: 2 }}>
              {analytics.periodOrderCount}
            </div>
          </div>
          <div
            style={{
              padding: "12px 14px",
              borderRadius: 10,
              border: "1px solid var(--border, #e5e7eb)",
            }}
          >
            <div style={{ fontSize: 12, color: "var(--muted-foreground)" }}>
              Avg. Order Value
            </div>
            <div style={{ fontSize: 18, fontWeight: 700, marginTop: 2 }}>
              {peso(analytics.avgOrderValue)}
            </div>
          </div>
          <div
            style={{
              padding: "12px 14px",
              borderRadius: 10,
              border: "1px solid var(--border, #e5e7eb)",
            }}
          >
            <div style={{ fontSize: 12, color: "var(--muted-foreground)" }}>
              Lifetime Reported Sales
            </div>
            <div style={{ fontSize: 18, fontWeight: 700, marginTop: 2 }}>
              {peso(Number(reportSummary?.sales_total ?? 0))}
            </div>
          </div>
        </div>

        <div className="dash-grid" style={{ marginTop: 18 }}>
          {/* Visual Sales Graph */}
          <div
            style={{
              padding: 14,
              borderRadius: 12,
              border: "1px solid var(--border, #e5e7eb)",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 8,
                flexWrap: "wrap",
                marginBottom: 10,
              }}
            >
              <strong>
                {chartMetric === "revenue"
                  ? "Daily sales trend (₱)"
                  : "Daily order volume"}
              </strong>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  type="button"
                  className={chartMetric === "revenue" ? "btn-pill" : "btn-outline"}
                  style={{ padding: "4px 10px", fontSize: 12 }}
                  onClick={() => setChartMetric("revenue")}
                >
                  Revenue
                </button>
                <button
                  type="button"
                  className={chartMetric === "orders" ? "btn-pill" : "btn-outline"}
                  style={{ padding: "4px 10px", fontSize: 12 }}
                  onClick={() => setChartMetric("orders")}
                >
                  Orders
                </button>
              </div>
            </div>

            {hoveredBucket && (
              <div
                style={{
                  fontSize: 12,
                  marginBottom: 8,
                  padding: "6px 10px",
                  borderRadius: 8,
                  background: "var(--muted, #f3f4f6)",
                  display: "flex",
                  justifyContent: "space-between",
                }}
              >
                <strong>{hoveredBucket.label}</strong>
                <span>
                  Sales: <strong>{peso(hoveredBucket.revenue)}</strong> · Orders:{" "}
                  <strong>{hoveredBucket.orders}</strong>
                </span>
              </div>
            )}

            {analytics.series.length === 0 ? (
              <p className="panel-desc" style={{ padding: "28px 0" }}>
                No order dates in this range yet. Try "All time" or adjust dates.
              </p>
            ) : (
              <div style={{ width: "100%", overflowX: "auto" }}>
                <svg
                  viewBox={`0 0 ${Math.max(420, analytics.series.length * 36)} 190`}
                  style={{ width: "100%", height: 190, display: "block" }}
                  role="img"
                  aria-label="Sales chart"
                >
                  {[0, 0.5, 1].map((ratio, i) => {
                    const y = 150 - ratio * 120;
                    return (
                      <line
                        key={i}
                        x1={28}
                        y1={y}
                        x2={Math.max(420, analytics.series.length * 36) - 12}
                        y2={y}
                        stroke="#e5e7eb"
                        strokeDasharray="3 3"
                      />
                    );
                  })}

                  {analytics.series.map((pt, idx) => {
                    const colWidth = 36;
                    const x = 32 + idx * colWidth;
                    const barW = 18;
                    const rawVal =
                      chartMetric === "revenue" ? pt.revenue : pt.orders;
                    const barH = Math.max(
                      rawVal > 0 ? 6 : 2,
                      Math.round((rawVal / maxMetricValue) * 120),
                    );
                    const y = 150 - barH;
                    const isHovered = hoveredBucket?.key === pt.key;
                    const showLabel =
                      analytics.series.length <= 14 ||
                      idx % Math.ceil(analytics.series.length / 8) === 0 ||
                      idx === analytics.series.length - 1;

                    return (
                      <g
                        key={pt.key}
                        style={{ cursor: "pointer" }}
                        onMouseEnter={() => setHoveredBucket(pt)}
                        onFocus={() => setHoveredBucket(pt)}
                        onClick={() => setHoveredBucket(pt)}
                      >
                        <rect
                          x={x}
                          y={y}
                          width={barW}
                          height={barH}
                          rx={4}
                          fill={isHovered ? "#059669" : "#10b981"}
                          opacity={isHovered ? 1 : 0.85}
                        />
                        {showLabel && (
                          <text
                            x={x + barW / 2}
                            y={170}
                            textAnchor="middle"
                            fontSize="10"
                            fill="#6b7280"
                          >
                            {pt.label}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
              </div>
            )}
          </div>

          {/* Top-Selling Product Breakdown */}
          <div
            style={{
              padding: 14,
              borderRadius: 12,
              border: "1px solid var(--border, #e5e7eb)",
            }}
          >
            <strong>Top-selling products breakdown</strong>
            <p className="panel-desc" style={{ marginTop: 2 }}>
              Ranked by revenue share within the selected date range.
            </p>

            {analytics.topProducts.length === 0 ? (
              <p className="panel-desc" style={{ marginTop: 14 }}>
                No product sales recorded yet.
              </p>
            ) : (
              <div
                style={{
                  display: "grid",
                  gap: 12,
                  marginTop: 14,
                }}
              >
                {analytics.topProducts.map((prod, idx) => (
                  <div key={`${prod.name}-${idx}`}>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "baseline",
                        gap: 8,
                        fontSize: 13,
                      }}
                    >
                      <span>
                        <strong>#{idx + 1}</strong> {escapeHtml(prod.name)}
                        <span
                          style={{
                            marginLeft: 6,
                            fontSize: 11,
                            color: "var(--muted-foreground)",
                          }}
                        >
                          ({prod.units} unit{prod.units === 1 ? "" : "s"} ·{" "}
                          {prod.sharePct}%)
                        </span>
                      </span>
                      <strong>{peso(prod.revenue)}</strong>
                    </div>
                    <div
                      style={{
                        height: 7,
                        borderRadius: 999,
                        background: "#e5e7eb",
                        overflow: "hidden",
                        marginTop: 5,
                      }}
                    >
                      <div
                        style={{
                          width: `${Math.min(100, Math.max(2, prod.sharePct))}%`,
                          height: "100%",
                          background: "#10b981",
                          borderRadius: 999,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      <div className="dash-grid" style={{ marginTop: 20 }}>
        <section className="panel flex-col">
          <h2>Recent Order</h2>
          <p className="panel-desc">
            Approve orders to send them to Deliveries, or mark as Not Approve to
            keep them in Orders.
          </p>
          {pushBanner && (
            <div
              role="status"
              style={{
                marginTop: 12,
                padding: "10px 14px",
                borderRadius: 10,
                background: bannerError ? "#fef2f2" : "#e6f6ec",
                color: bannerError ? "#b91c1c" : "#226b4f",
                fontSize: 13,
                fontWeight: 600,
              }}
            >
              {pushBanner}
            </div>
          )}
          <div className="table-scroll mt-20">
            <table className="data-table compact">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Buyer</th>
                  <th>Total</th>
                  <th>Status</th>
                  <th>Approval</th>
                </tr>
              </thead>
              <tbody id="recent-orders">
                {allOrders.slice(0, 8).map((order, idx) => {
                  const st = String(order.status || "").toLowerCase();
                  const delSt = String(
                    order.delivery_status || "",
                  ).toLowerCase();
                  const orderKey = String(order.order_no ?? order.id ?? idx);
                  const alreadyInDelivery =
                    [
                      "preparing",
                      "shipped",
                      "in_transit",
                      "out_for_delivery",
                      "delivered",
                    ].includes(delSt) ||
                    [
                      "to_ship",
                      "shipped",
                      "out_for_delivery",
                      "delivered",
                    ].includes(st);
                  const canDecide =
                    !alreadyInDelivery &&
                    ["pending", "not_approved"].includes(st);
                  const isRowBusy = decisionBusy.orderKey === orderKey;
                  const rowDisabled =
                    Boolean(decisionBusy.orderKey) ||
                    isLimitedAccess ||
                    isBanned;

                  return (
                    <tr key={`${orderKey}-${idx}`}>
                      <td>
                        <strong>{orderKey}</strong>
                      </td>
                      <td>{order.buyer || ""}</td>
                      <td>{peso(Number(order.total ?? 0))}</td>
                      <td
                        dangerouslySetInnerHTML={{
                          __html: pill(order.status),
                        }}
                      />
                      <td>
                        {canDecide ? (
                          <>
                            <button
                              type="button"
                              className="edit-btn"
                              disabled={rowDisabled}
                              onClick={() =>
                                handleOrderDecision(order, "approve")
                              }
                              style={{ marginRight: 6 }}
                            >
                              {isRowBusy && decisionBusy.mode === "approve"
                                ? "Approving…"
                                : "Approve"}
                            </button>
                            <button
                              type="button"
                              className="edit-btn"
                              disabled={rowDisabled}
                              onClick={() =>
                                handleOrderDecision(order, "reject")
                              }
                              style={{
                                background: "transparent",
                                border: "1px solid var(--border)",
                                color: "var(--foreground)",
                              }}
                            >
                              {isRowBusy && decisionBusy.mode === "reject"
                                ? "Updating…"
                                : "Not Approve"}
                            </button>
                          </>
                        ) : ["cancelled", "canceled", "rejected"].includes(
                            st,
                          ) ? (
                          <span
                            style={{
                              fontSize: 12,
                              color: "var(--muted-foreground)",
                            }}
                          >
                            Not Approved
                          </span>
                        ) : (
                          <span
                            style={{
                              fontSize: 12,
                              color: "var(--muted-foreground)",
                            }}
                          >
                            In Deliveries
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <a className="btn-outline btn-view-all" href="/seller/orders">
            View all orders
          </a>
        </section>

        <div className="dash-side">
          <section className="panel">
            <h2>Stock Alert</h2>
            <p className="panel-desc">A little attention goes a long way.</p>
            <ul className="stock-list" id="stock-list" ref={stockListRef}></ul>
          </section>
          <section className="promo">
            <h2>Responsive sellers grow faster.</h2>
            <p>
              Keep stock accurate, update prices transparently, and respond
              promptly to orders and policy checks.
            </p>
          </section>
        </div>
      </div>

      {/* Product Price Management & Price History */}
      <div className="dash-grid" style={{ marginTop: 20 }}>
        <section className="panel">
          <h2>Product price management</h2>
          <p className="panel-desc">
            Change the price of an existing product. Every price change logs to
            Price History.
          </p>
          <form
            onSubmit={handleUpdatePrice}
            style={{ display: "grid", gap: 10, marginTop: 14 }}
          >
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 10,
              }}
            >
              <select
                className="control"
                value={selectedProductId}
                onChange={(e) => handleSelectProduct(e.target.value)}
                disabled={productsList.length === 0 || isBanned}
              >
                {productsList.length === 0 ? (
                  <option value="">No existing products</option>
                ) : (
                  productsList.map((p) => (
                    <option key={p.id} value={String(p.id)}>
                      {p.name} ({peso(Number(p.price ?? 0))})
                    </option>
                  ))
                )}
              </select>
              <input
                className="control"
                type="number"
                step="0.01"
                min="0"
                placeholder="New price (₱)"
                value={priceForm.price}
                onChange={(e) =>
                  setPriceForm((prev) => ({ ...prev, price: e.target.value }))
                }
                disabled={productsList.length === 0 || isBanned}
              />
            </div>
            <input
              className="control"
              type="text"
              placeholder="Price change note / reason (optional)"
              value={priceForm.reason}
              onChange={(e) =>
                setPriceForm((prev) => ({ ...prev, reason: e.target.value }))
              }
              disabled={productsList.length === 0 || isBanned}
            />
            <div>
              <button
                type="submit"
                className="btn-primary"
                disabled={savingPrice || productsList.length === 0 || isBanned}
              >
                {savingPrice ? "Updating…" : "Change Price"}
              </button>
            </div>
          </form>

          <div className="table-scroll mt-20">
            <table className="data-table compact">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Current Price</th>
                  <th>Stock</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {productsList.slice(0, 8).map((p) => (
                  <tr key={p.id}>
                    <td>
                      <strong>{p.name}</strong>
                    </td>
                    <td>{peso(Number(p.price ?? 0))}</td>
                    <td>{Number(p.quantity ?? 0)}</td>
                    <td>
                      <button
                        type="button"
                        className="edit-btn"
                        disabled={isBanned}
                        onClick={() => handleSelectProduct(String(p.id))}
                      >
                        Change Price
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel">
          <h2>Price history</h2>
          <p className="panel-desc">
            Audit trail of previous and current product prices.
          </p>
          <div className="table-scroll mt-20">
            <table className="data-table compact">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Old Price</th>
                  <th>New Price</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {priceHistory.length === 0 ? (
                  <tr>
                    <td
                      colSpan={4}
                      style={{ color: "var(--muted-foreground)" }}
                    >
                      No price changes recorded yet.
                    </td>
                  </tr>
                ) : (
                  priceHistory.slice(0, 10).map((row) => (
                    <tr key={row.id}>
                      <td>
                        <strong>
                          {row.product_name || `#${row.product_id}`}
                        </strong>
                      </td>
                      <td>{peso(Number(row.old_price ?? 0))}</td>
                      <td>
                        <strong>{peso(Number(row.new_price ?? 0))}</strong>
                      </td>
                      <td>{row.reason || "Price update"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </SellerShell>
  );
}

function iconHtml(name) {
  const paths = {
    wallet:
      '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
    "receipt-text":
      '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M14 8H8"/><path d="M16 12H8"/><path d="M13 16H8"/>',
    box: '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
    "triangle-alert":
      '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  };
  const d = paths[name];
  if (!d) return "";
  return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
}

function escapeHtml(s) {
  return String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}