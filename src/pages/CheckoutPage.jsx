import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import Navbar from "../components/shared/Navbar";
import Toast from "../components/shared/Toast";
import { cartApi, checkoutApi } from "../api/auth";
import { REGIONS } from "../seller-pages/hooks/sellerData";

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

function resolveCheckoutItemPricing(item, flashMap) {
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
  };
}

const PAYMENTS = [
  {
    key: "cod",
    label: "Cash on Delivery (COD)",
    hint: "Pay when it arrives",
    disabled: false,
  },
  {
    key: "gcash",
    label: "GCash (Under Development)",
    hint: "Currently unavailable",
    disabled: true,
  },
  {
    key: "card",
    label: "Credit / Debit Card (Under Development)",
    hint: "Currently unavailable",
    disabled: true,
  },
];

const peso = (n) =>
  "₱" + Number(n).toLocaleString("en-PH", { minimumFractionDigits: 2 });
const digitsOnly = (value) =>
  String(value ?? "")
    .replace(/\D/g, "")
    .slice(0, 13);

function splitFullName(fullName = "") {
  const parts = String(fullName ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return { first_name: "", last_name: "" };
  if (parts.length === 1) return { first_name: parts[0], last_name: "" };
  return {
    first_name: parts[0],
    last_name: parts.slice(1).join(" "),
  };
}

function joinFullName(firstName = "", lastName = "") {
  return [String(firstName ?? "").trim(), String(lastName ?? "").trim()]
    .filter(Boolean)
    .join(" ");
}

const CLAIM_KEY = "mithi_claimed_vouchers";
const CENTRAL_LUZON = "Region III (Central Luzon)";
const CENTRAL_LUZON_PROVINCES = [
  "Aurora",
  "Bataan",
  "Bulacan",
  "Nueva Ecija",
  "Pampanga",
  "Tarlac",
  "Zambales",
];

const FALLBACK_REGIONS_AND_PROVINCES = {
  "National Capital Region (NCR)": ["Metro Manila"],
  "Cordillera Administrative Region (CAR)": [
    "Abra",
    "Apayao",
    "Benguet",
    "Ifugao",
    "Kalinga",
    "Mountain Province",
  ],
  "Region I (Ilocos Region)": [
    "Ilocos Norte",
    "Ilocos Sur",
    "La Union",
    "Pangasinan",
  ],
  "Region II (Cagayan Valley)": [
    "Batanes",
    "Cagayan",
    "Isabela",
    "Nueva Vizcaya",
    "Quirino",
  ],
  "Region III (Central Luzon)": CENTRAL_LUZON_PROVINCES,
  "Region IV-A (CALABARZON)": [
    "Batangas",
    "Cavite",
    "Laguna",
    "Quezon",
    "Rizal",
  ],
  "MIMAROPA Region": [
    "Marinduque",
    "Occidental Mindoro",
    "Oriental Mindoro",
    "Palawan",
    "Romblon",
  ],
  "Region V (Bicol Region)": [
    "Albay",
    "Camarines Norte",
    "Camarines Sur",
    "Catanduanes",
    "Masbate",
    "Sorsogon",
  ],
  "Region VI (Western Visayas)": [
    "Aklan",
    "Antique",
    "Capiz",
    "Guimaras",
    "Iloilo",
    "Negros Occidental",
  ],
  "Negros Island Region (NIR)": [
    "Negros Occidental",
    "Negros Oriental",
    "Siquijor",
  ],
  "Region VII (Central Visayas)": [
    "Bohol",
    "Cebu",
    "Negros Oriental",
    "Siquijor",
  ],
  "Region VIII (Eastern Visayas)": [
    "Biliran",
    "Eastern Samar",
    "Leyte",
    "Northern Samar",
    "Samar",
    "Southern Leyte",
  ],
  "Region IX (Zamboanga Peninsula)": [
    "Zamboanga del Norte",
    "Zamboanga del Sur",
    "Zamboanga Sibugay",
  ],
  "Region X (Northern Mindanao)": [
    "Bukidnon",
    "Camiguin",
    "Lanao del Norte",
    "Misamis Occidental",
    "Misamis Oriental",
  ],
  "Region XI (Davao Region)": [
    "Davao de Oro",
    "Davao del Norte",
    "Davao del Sur",
    "Davao Occidental",
    "Davao Oriental",
  ],
  "Region XII (SOCCSKSARGEN)": [
    "Cotabato",
    "Sarangani",
    "South Cotabato",
    "Sultan Kudarat",
  ],
  "Region XIII (Caraga)": [
    "Agusan del Norte",
    "Agusan del Sur",
    "Dinagat Islands",
    "Surigao del Norte",
    "Surigao del Sur",
  ],
  "Bangsamoro Autonomous Region in Muslim Mindanao (BARMM)": [
    "Basilan",
    "Lanao del Sur",
    "Maguindanao del Norte",
    "Maguindanao del Sur",
    "Sulu",
    "Tawi-Tawi",
  ],
};

function buildRegionMap(regionsList = []) {
  const map = new Map();

  for (const [regName, provList] of Object.entries(
    FALLBACK_REGIONS_AND_PROVINCES,
  )) {
    map.set(regName, [...provList]);
  }

  for (const region of Array.isArray(regionsList) ? regionsList : []) {
    const regName = String(region?.name || "").trim();
    if (!regName) continue;
    const existing = map.get(regName) || [];
    const fromData = Array.isArray(region?.provinces)
      ? region.provinces
          .map((p) => (typeof p === "string" ? p : p?.name))
          .filter(Boolean)
      : [];
    map.set(regName, [...new Set([...existing, ...fromData])]);
  }

  const centralProvs = map.get(CENTRAL_LUZON) || [];
  map.set(CENTRAL_LUZON, [
    ...new Set([...centralProvs, ...CENTRAL_LUZON_PROVINCES]),
  ]);

  return map;
}

const REGION_MAP = buildRegionMap(REGIONS);
const REGION_NAMES = Array.from(REGION_MAP.keys());
const PROVINCES_BY_REGION = Object.fromEntries(REGION_MAP.entries());

function readClaimedCodes() {
  try {
    const raw = JSON.parse(localStorage.getItem(CLAIM_KEY) || "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function couponLabel(c) {
  const min = Number(c.min_subtotal) || 0;
  const amount =
    c.type === "percent"
      ? `${Number(c.value)}% off`
      : `₱${Number(c.value).toLocaleString("en-PH")} off`;
  return min > 0
    ? `${amount} orders over ₱${min.toLocaleString("en-PH")}`
    : `${amount} your order`;
}

export default function CheckoutPage() {
  const [items, setItems] = useState([]);
  const [activeCartName, setActiveCartName] = useState("");
  const [subtotal, setSubtotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [authRequired, setAuthRequired] = useState(false);
  const [selectionError, setSelectionError] = useState("");
  const [, setHasSavedAddress] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [placed, setPlaced] = useState(null);
  const [toast, setToast] = useState({ message: "", type: "info" });
  const [meta, setMeta] = useState({ regions: [], coupons: [] });
  const [claimedCodes, setClaimedCodes] = useState(readClaimedCodes);
  const [voucherSearch, setVoucherSearch] = useState("");
  const [selectedCoupon, setSelectedCoupon] = useState(null);
  const [savedAddresses, setSavedAddresses] = useState([]);
  const [selectedAddressId, setSelectedAddressId] = useState("new");

  const [form, setForm] = useState(() => {
    let user = {};
    try {
      user = JSON.parse(localStorage.getItem("mithi_user") || "{}");
    } catch {
      /* ignore */
    }
    const parsed = splitFullName(user.name || "");
    return {
      first_name: user.first_name || parsed.first_name,
      last_name: user.last_name || parsed.last_name,
      phone: "",
      region: CENTRAL_LUZON,
      province: "",
      city: "",
      barangay: "",
      houseNo: "",
      address: "",
      subdivision: "",
      landmark: "",
      postalCode: "",
      paymentMethod: "cod",
    };
  });
  const location = useLocation();
  const requestedCartItemIds = Array.isArray(location.state?.cartItemIds)
    ? location.state.cartItemIds
    : null;
  const requestedCartId =
    location.state?.cartId != null ? Number(location.state.cartId) : null;

  const navigate = useNavigate();

  useEffect(() => {
    let cancelled = false;

    Promise.all([cartApi.get(requestedCartId), fetchActiveFlashSalesMap()])
      .then(([res, salesMap]) => {
        if (cancelled) return;
        const cartItems = res.data.items || [];
        const currentCart = (res.data.carts || []).find(
          (c) => Number(c.id) === Number(res.data.active_cart_id),
        );
        if (currentCart?.name) setActiveCartName(currentCart.name);

        const selectedIds =
          requestedCartItemIds === null
            ? null
            : new Set(requestedCartItemIds.map(Number));
        const filteredItems =
          selectedIds === null
            ? cartItems
            : cartItems.filter((item) =>
                selectedIds.has(Number(item.cart_item_id)),
              );
        if (
          selectedIds !== null &&
          (selectedIds.size === 0 || filteredItems.length !== selectedIds.size)
        ) {
          setSelectionError(
            "Some selected items are no longer in your cart. Please choose your items again.",
          );
          setItems([]);
          setSubtotal(0);
          return;
        }
        const checkoutItems = filteredItems.map((item) => {
          const pricing = resolveCheckoutItemPricing(item, salesMap);
          return {
            ...item,
            unit_price: pricing.unitPrice,
            original_price: pricing.originalUnitPrice,
            subtotal: pricing.subtotal,
          };
        });
        setItems(checkoutItems);
        setSubtotal(
          checkoutItems.reduce(
            (sum, item) => sum + Number(item.subtotal || 0),
            0,
          ),
        );
      })
      .catch((err) => {
        if (cancelled) return;
        if (err.status === 401) setAuthRequired(true);
        else setToast({ message: err.message, type: "error" });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    checkoutApi
      .info(requestedCartId)
      .then((res) => {
        if (cancelled) return;
        const data = res.data || {};
        const coupons = data.coupons || [];
        setMeta({ regions: data.regions || [], coupons });
        const list = Array.isArray(data.addresses)
          ? data.addresses
          : data.address
            ? [data.address]
            : [];
        setSavedAddresses(list);
        if (list.length > 0) {
          setHasSavedAddress(true);
          applySavedAddress(list[0]);
        }
      })
      .catch(() => {
        /* cart call already reports auth or server errors */
      });

    return () => {
      cancelled = true;
    };
  }, [requestedCartItemIds, requestedCartId]);

  function setField(key, value) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function setRegion(region) {
    setForm((f) => {
      const nextProvinces = PROVINCES_BY_REGION[region] || [];
      const keepProvince =
        f.region === region && nextProvinces.includes(f.province);
      return {
        ...f,
        region,
        province: keepProvince ? f.province : "",
      };
    });
  }

  function applySavedAddress(addr) {
    if (!addr) {
      setSelectedAddressId("new");
      setForm((f) => ({
        ...f,
        addressLabel: "Home",
        province: "",
        city: "",
        barangay: "",
        houseNo: "",
        address: "",
        subdivision: "",
        landmark: "",
        postalCode: "",
        paymentMethod: "cod",
      }));
      return;
    }
    setSelectedAddressId(addr.id ? String(addr.id) : "new");
    const legacyProvince = CENTRAL_LUZON_PROVINCES.includes(addr.region)
      ? addr.region
      : "";
    const savedRegion = REGION_NAMES.includes(addr.region)
      ? addr.region
      : legacyProvince
        ? CENTRAL_LUZON
        : CENTRAL_LUZON;
    const provinces = PROVINCES_BY_REGION[savedRegion] || [];
    const savedProvince = addr.province || legacyProvince || "";
    const prefPay = addr.preferred_payment === "cod" ? "cod" : "cod";
    const parsedAddrName = splitFullName(addr.full_name || "");

    setForm((f) => ({
      ...f,
      addressLabel: addr.label || "Home",
      first_name: addr.first_name || parsedAddrName.first_name || f.first_name,
      last_name: addr.last_name || parsedAddrName.last_name || f.last_name,
      phone: digitsOnly(addr.phone || f.phone),
      region: savedRegion,
      province: provinces.includes(savedProvince) ? savedProvince : "",
      city: addr.city || "",
      barangay: addr.barangay || "",
      houseNo: addr.house_no || "",
      address: addr.street || "",
      subdivision: addr.subdivision || "",
      landmark: addr.landmark || "",
      postalCode: addr.postal_code || "",
      paymentMethod: prefPay,
    }));
  }

  const search = voucherSearch.trim().toLowerCase();
  const claimedCoupons = meta.coupons.filter((c) =>
    claimedCodes.includes(c.code),
  );
  const voucherList = claimedCoupons.filter(
    (c) =>
      search === "" ||
      c.code.toLowerCase().includes(search) ||
      couponLabel(c).toLowerCase().includes(search),
  );

  function applyBestVoucher() {
    const eligibleList = claimedCoupons.filter(
      (c) => subtotal >= Number(c.min_subtotal),
    );
    if (eligibleList.length === 0) return;
    const best = eligibleList.reduce((top, curr) => {
      const topDisc =
        top.type === "percent"
          ? (subtotal * Number(top.value)) / 100
          : Number(top.value);
      const currDisc =
        curr.type === "percent"
          ? (subtotal * Number(curr.value)) / 100
          : Number(curr.value);
      return currDisc > topDisc ? curr : top;
    }, eligibleList[0]);
    setSelectedCoupon(best);
  }

  function handleSubmit(e) {
    e.preventDefault();
    if (!submitting) setConfirmOpen(true);
  }

  async function confirmCheckout() {
    if (submitting) return;
    setConfirmOpen(false);
    setSubmitting(true);
    try {
      const address = [
        form.houseNo,
        form.address,
        form.subdivision,
        form.landmark,
      ]
        .map((s) => s.trim())
        .filter(Boolean)
        .join(", ");
      const fullName = joinFullName(form.first_name, form.last_name);
      const res = await checkoutApi.place({
        ...form,
        first_name: form.first_name.trim(),
        last_name: form.last_name.trim(),
        name: fullName,
        address,
        street: form.address,
        addressId:
          selectedAddressId !== "new" ? Number(selectedAddressId) : null,
        couponCode: selectedCoupon?.code,
        cartItemIds: items.map((item) => Number(item.cart_item_id)),
        ...(requestedCartId != null ? { cartId: requestedCartId } : {}),
      });

      if (res.coupon_code) {
        setClaimedCodes((prev) => {
          const next = prev.filter((c) => c !== res.coupon_code);
          try {
            localStorage.setItem(CLAIM_KEY, JSON.stringify(next));
          } catch {
            /* private mode */
          }
          return next;
        });
        setSelectedCoupon(null);
      }
      setPlaced(res);
      setToast({ message: res.message, type: "success" });
    } catch (err) {
      setToast({ message: err.message, type: "error" });
    } finally {
      setSubmitting(false);
    }
  }

  const input = {
    width: "100%",
    minHeight: "2.75rem",
    padding: ".6rem .9rem",
    fontFamily: "'Montserrat', sans-serif",
    fontSize: 14,
    color: "#475467",
    background: "#fff",
    border: "1px solid #D0D5DD",
    borderRadius: 10,
  };
  const label = {
    display: "block",
    fontSize: 12,
    fontWeight: 700,
    color: "var(--slate)",
    marginBottom: 6,
  };

  const defaultRate = meta.regions.find(
    (r) => r.region.trim().toLowerCase() === "default",
  ) || {
    base_fee: 85,
    free_over: 1500,
    eta_min_days: 3,
    eta_max_days: 7,
  };

  const findDbRate = (province, region) => {
    const provKey = String(province || "").trim().toLowerCase();
    const regKey = String(region || "").trim().toLowerCase();
    return (
      meta.regions.find((r) => r.region.trim().toLowerCase() === provKey) ||
      meta.regions.find((r) => r.region.trim().toLowerCase() === regKey) ||
      defaultRate
    );
  };

  const storeShippingBreakdown = Object.values(
    items.reduce((acc, item) => {
      const sid = Number(item.store_id || 0);
      if (!acc[sid]) {
        acc[sid] = {
          storeId: sid,
          storeName: item.store_name || "Mithi Seller",
          storeProvince: item.store_province || "Zambales",
          storeRegion: item.store_region || CENTRAL_LUZON,
          subtotal: 0,
          itemQty: 0,
        };
      }
      acc[sid].subtotal += Number(item.subtotal || 0);
      acc[sid].itemQty += Math.max(1, Number(item.quantity || 1));
      return acc;
    }, {}),
  ).map((group) => {
    const bProv = form.province.trim().toLowerCase();
    const sProv = group.storeProvince.trim().toLowerCase();
    const tier = findDbRate(form.province, form.region);

    const isSameProvince = Boolean(bProv && sProv && bProv === sProv);
    const routeLabel = isSameProvince
      ? `Same province (${group.storeProvince})`
      : `${group.storeProvince} → ${form.province || form.region || "Destination"}`;

    const baseFee = isSameProvince
      ? Math.min(Number(tier.base_fee) || 38, 38)
      : Number(tier.base_fee) || 85;
    const freeOver = isSameProvince
      ? Math.min(Number(tier.free_over) || 500, 500)
      : Number(tier.free_over) || 0;
    const extraQtyFee = Math.max(0, group.itemQty - 1) * 5;
    const qualifiesFree = freeOver > 0 && group.subtotal >= freeOver;
    const fee =
      !form.province || qualifiesFree
        ? 0
        : Math.round((baseFee + extraQtyFee) * 100) / 100;

    return {
      ...group,
      routeLabel,
      baseFee,
      insuranceFee: 0,
      extraQtyFee,
      freeOver,
      qualifiesFree,
      fee,
      etaMin: Number(tier.eta_min_days) || 2,
      etaMax: Number(tier.eta_max_days) || 5,
      eta: `${tier.eta_min_days}–${tier.eta_max_days} days`,
    };
  });

  const availableProvinces = PROVINCES_BY_REGION[form.region] || [];

  const shippingFee = !form.province
    ? 0
    : Math.round(
        storeShippingBreakdown.reduce((sum, s) => sum + s.fee, 0) * 100,
      ) / 100;

  const rate =
    form.province && storeShippingBreakdown.length > 0
      ? {
          method: "Standard Local",
          eta_min_days: Math.min(
            ...storeShippingBreakdown.map((s) => s.etaMin),
          ),
          eta_max_days: Math.max(
            ...storeShippingBreakdown.map((s) => s.etaMax),
          ),
        }
      : null;

  const shippingNote = !form.province
    ? "Select province to compute seller shipping"
    : shippingFee === 0
      ? "Free shipping unlocked"
      : storeShippingBreakdown.length > 1
        ? `${storeShippingBreakdown.length} seller shipments`
        : storeShippingBreakdown[0]?.freeOver > 0
          ? `Add ${peso(Math.max(0, storeShippingBreakdown[0].freeOver - storeShippingBreakdown[0].subtotal))} more for free shipping`
          : storeShippingBreakdown[0]?.routeLabel || "";

  const couponUsable =
    selectedCoupon && subtotal >= Number(selectedCoupon.min_subtotal);
  const discount = couponUsable
    ? selectedCoupon.type === "percent"
      ? Math.round(subtotal * Number(selectedCoupon.value)) / 100
      : Math.min(Number(selectedCoupon.value), subtotal)
    : 0;
  const orderTotal = Math.max(0, subtotal - discount + shippingFee);

  if (loading) {
    return (
      <>
        <Navbar />
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast({ message: "", type: "info" })}
        />
        <main className="checkout-page">
          <h1
            style={{
              fontFamily: "'Montserrat Alternates', sans-serif",
              fontSize: "clamp(28px,4vw,36px)",
              fontWeight: 900,
              color: "var(--slate)",
              marginBottom: 32,
            }}
          >
            Checkout
          </h1>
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
        <main
          style={{
            maxWidth: 900,
            margin: "60px auto",
            padding: "0 20px",
            textAlign: "center",
          }}
        >
          <h1
            style={{
              fontFamily: "'Montserrat', sans-serif",
              fontSize: 24,
              fontWeight: 700,
              color: "var(--slate)",
            }}
          >
            Please log in to check out
          </h1>
          <Link
            to="/login"
            className="buy"
            style={{
              display: "inline-block",
              textDecoration: "none",
              marginTop: 16,
            }}
          >
            Go to Login
          </Link>
        </main>
      </>
    );
  }

  if (placed) {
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
            maxWidth: 700,
            margin: "60px auto",
            padding: "0 20px",
            textAlign: "center",
          }}
        >
          <div style={{ fontSize: 54, marginBottom: 12 }}>🎉</div>
          <p
            style={{
              color: "#2f8a68",
              fontSize: 13,
              fontWeight: 700,
              marginBottom: 6,
            }}
          >
            Success
          </p>
          <h1
            style={{
              fontFamily: "'Montserrat', sans-serif",
              fontSize: 26,
              fontWeight: 800,
              color: "var(--slate)",
              marginBottom: 8,
            }}
          >
            Order Done
          </h1>
          <p style={{ color: "var(--muted)", marginBottom: 6 }}>
            Your order <strong>{placed.order_no}</strong> totals{" "}
            <strong>{peso(placed.total)}</strong>.
          </p>
          {Number(placed.discount) > 0 && (
            <p
              style={{
                color: "#2f8a68",
                fontSize: 13,
                fontWeight: 600,
                marginBottom: 6,
              }}
            >
              Voucher {placed.coupon_code} applied — you saved{" "}
              {peso(placed.discount)}.
            </p>
          )}
          <p style={{ color: "var(--muted)", marginBottom: 24 }}>
            You can follow it from Delivery Status or review it in Purchase
            History.
          </p>
          <div
            style={{
              display: "flex",
              gap: 12,
              justifyContent: "center",
              flexWrap: "wrap",
            }}
          >
            <button
              type="button"
              className="buy"
              onClick={() => navigate("/delivery-status")}
            >
              Track order
            </button>
            <button
              type="button"
              className="buy"
              style={{ background: "var(--slate)" }}
              onClick={() => navigate("/purchase-history")}
            >
              Purchase history
            </button>
          </div>
        </main>
      </>
    );
  }

  if (items.length === 0) {
    return (
      <>
        <Navbar cartCount={0} />
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast({ message: "", type: "info" })}
        />
        <main
          style={{
            maxWidth: 900,
            margin: "60px auto",
            padding: "0 20px",
            textAlign: "center",
          }}
        >
          <h1
            style={{
              fontFamily: "'Montserrat', sans-serif",
              fontSize: 24,
              fontWeight: 700,
              color: "var(--slate)",
            }}
          >
            {selectionError || "Your cart is empty"}
          </h1>
          <Link
            to={selectionError ? "/cart" : "/"}
            className="buy"
            style={{
              display: "inline-block",
              textDecoration: "none",
              marginTop: 16,
            }}
          >
            {selectionError ? "Return to cart" : "Continue shopping"}
          </Link>
        </main>
      </>
    );
  }
  return (
    <>
      <Navbar cartCount={items.length} />
      <Toast
        message={toast.message}
        type={toast.type}
        onClose={() => setToast({ message: "", type: "info" })}
      />
      <main className="checkout-page">
        <Link to="/cart" className="checkout-back-link">
          <span aria-hidden="true">←</span> Back to cart
        </Link>
        <h1
          className="checkout-heading"
          style={{
            fontFamily: "'Montserrat Alternates', sans-serif",
            fontSize: "clamp(28px,4vw,36px)",
            fontWeight: 900,
            color: "var(--slate)",
            marginBottom: 32,
          }}
        >
          Checkout
        </h1>
        {activeCartName && (
          <div style={{ marginTop: -20, marginBottom: 22 }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                fontSize: 12,
                fontWeight: 700,
                padding: "5px 12px",
                borderRadius: 999,
                background: "var(--orange-l)",
                color: "var(--orange-d)",
              }}
            >
              🛒 Checking out from: {activeCartName}
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="checkout-layout">
          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            <section
              className="checkout-section"
              style={{
                background: "#fff",
                border: "1px solid #f0eade",
                borderRadius: 16,
              }}
            >
              <h2
                style={{
                  fontFamily: "'Montserrat', sans-serif",
                  fontSize: 18,
                  fontWeight: 700,
                  color: "var(--slate)",
                  marginBottom: 14,
                }}
              >
                Shipping details
              </h2>

              {/* 1. Saved Addresses & Label Row (above co-grid) */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
                  gap: 12,
                  marginBottom: 14,
                  paddingBottom: 14,
                  borderBottom: "1px solid #f0eade",
                }}
              >
                <div>
                  <label style={label} htmlFor="co-saved-addr">
                    Saved addresses
                  </label>
                  <select
                    id="co-saved-addr"
                    style={input}
                    value={selectedAddressId}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "new") {
                        applySavedAddress(null);
                      } else {
                        const found = savedAddresses.find(
                          (a) => String(a.id) === val,
                        );
                        if (found) applySavedAddress(found);
                      }
                    }}
                  >
                    {savedAddresses.map((a) => (
                      <option key={a.id} value={String(a.id)}>
                        {a.label || "Home"} —{" "}
                        {[a.street, a.city, a.province]
                          .filter(Boolean)
                          .join(", ")}
                      </option>
                    ))}
                    <option value="new">+ Add new address</option>
                  </select>
                </div>
                <div>
                  <label style={label} htmlFor="co-addr-label">
                    Address label
                  </label>
                  <input
                    id="co-addr-label"
                    style={input}
                    maxLength={40}
                    value={form.addressLabel || ""}
                    onChange={(e) => setField("addressLabel", e.target.value)}
                    placeholder="e.g. Home, Office, Parents"
                  />
                </div>
              </div>

              {/* 2. Compact 2-Column Shipping Form */}
              <div className="co-grid" style={{ gap: "12px 14px" }}>
                <div>
                  <label style={label} htmlFor="co-first-name">
                    First name
                  </label>
                  <input
                    id="co-first-name"
                    style={input}
                    value={form.first_name}
                    required
                    onChange={(e) => setField("first_name", e.target.value)}
                  />
                </div>
                <div>
                  <label style={label} htmlFor="co-last-name">
                    Last name
                  </label>
                  <input
                    id="co-last-name"
                    style={input}
                    value={form.last_name}
                    required
                    onChange={(e) => setField("last_name", e.target.value)}
                  />
                </div>
                <div>
                  <label style={label} htmlFor="co-phone">
                    Phone
                  </label>
                  <input
                    id="co-phone"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel"
                    maxLength={13}
                    style={input}
                    value={form.phone}
                    onChange={(e) =>
                      setField("phone", digitsOnly(e.target.value))
                    }
                    placeholder="09 1234 5678"
                  />
                </div>
                <div>
                  <label style={label} htmlFor="co-region">
                    Region
                  </label>
                  <select
                    id="co-region"
                    style={input}
                    value={form.region}
                    required
                    onChange={(e) => setRegion(e.target.value)}
                  >
                    <option value="">Select region</option>
                    {REGION_NAMES.map((region) => (
                      <option key={region} value={region}>
                        {region}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={label} htmlFor="co-province">
                    Province
                  </label>
                  <select
                    id="co-province"
                    style={input}
                    value={form.province}
                    required
                    onChange={(e) => setField("province", e.target.value)}
                  >
                    <option value="">Select province</option>
                    {availableProvinces.map((province) => (
                      <option key={province} value={province}>
                        {province}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={label} htmlFor="co-city">
                    City / Municipality
                  </label>
                  <input
                    id="co-city"
                    style={input}
                    value={form.city}
                    required
                    onChange={(e) => setField("city", e.target.value)}
                  />
                </div>
                <div>
                  <label style={label} htmlFor="co-brgy">
                    Barangay
                  </label>
                  <input
                    id="co-brgy"
                    style={input}
                    value={form.barangay}
                    onChange={(e) => setField("barangay", e.target.value)}
                  />
                </div>
                <div>
                  <label style={label} htmlFor="co-postal">
                    Postal code
                  </label>
                  <input
                    id="co-postal"
                    style={input}
                    value={form.postalCode}
                    required
                    onChange={(e) => setField("postalCode", e.target.value)}
                  />
                </div>
                <div>
                  <label style={label} htmlFor="co-house">
                    House / Unit no.
                  </label>
                  <input
                    id="co-house"
                    style={input}
                    value={form.houseNo}
                    maxLength={20}
                    onChange={(e) => setField("houseNo", e.target.value)}
                    placeholder="e.g. 12A, Unit 4"
                  />
                </div>
                <div>
                  <label style={label} htmlFor="co-address">
                    Street address
                  </label>
                  <input
                    id="co-address"
                    style={input}
                    value={form.address}
                    required
                    maxLength={110}
                    onChange={(e) => setField("address", e.target.value)}
                    placeholder="Street / road name"
                  />
                </div>
                <div>
                  <label style={label} htmlFor="co-subdivision">
                    Subdivision / Village
                  </label>
                  <input
                    id="co-subdivision"
                    style={input}
                    value={form.subdivision}
                    maxLength={50}
                    onChange={(e) => setField("subdivision", e.target.value)}
                    placeholder="Optional"
                  />
                </div>
                <div>
                  <label style={label} htmlFor="co-landmark">
                    Landmark
                  </label>
                  <input
                    id="co-landmark"
                    style={input}
                    value={form.landmark}
                    maxLength={50}
                    onChange={(e) => setField("landmark", e.target.value)}
                    placeholder="e.g. near barangay hall"
                  />
                </div>
              </div>

              {/* 3. Full-Width Delivery ETA Banner (below co-grid) */}
              {form.province && rate && (
                <div
                  style={{
                    marginTop: 14,
                    padding: "10px 14px",
                    borderRadius: 12,
                    background: "#fffaf5",
                    border: "1px solid #f0eade",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 8,
                    fontSize: 12.5,
                  }}
                >
                  <span style={{ color: "var(--slate-d)", fontWeight: 600 }}>
                    🚚 {rate.method} · Est.{" "}
                    <strong>
                      {rate.eta_min_days}–{rate.eta_max_days} days
                    </strong>{" "}
                    to {form.province}
                  </span>
                  <span style={{ fontWeight: 800, color: "var(--orange-d)" }}>
                    {shippingFee > 0 ? peso(shippingFee) : "Free"}
                  </span>
                </div>
              )}
            </section>
          </div>

          <aside
            className="checkout-aside checkout-section"
            style={{
              background: "#fff",
              border: "1px solid #f0eade",
              borderRadius: 16,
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

            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 12,
                marginBottom: 16,
                maxHeight: 280,
                overflow: "auto",
                paddingRight: 4,
              }}
            >
              {items.map((item) => {
                const variantText = [item.size, item.color]
                  .filter(Boolean)
                  .join(" · ");
                const qty = Math.max(1, Number(item.quantity || 1));
                const origSubtotal =
                  Number(item.original_price || 0) > Number(item.unit_price || 0)
                    ? Number(item.original_price) * qty
                    : 0;
                return (
                  <div
                    key={item.cart_item_id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      fontSize: 13,
                    }}
                  >
                    <div
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 10,
                        background: "#f0eade",
                        overflow: "hidden",
                        flex: "none",
                        display: "grid",
                        placeItems: "center",
                        fontSize: 10,
                        color: "var(--muted)",
                      }}
                    >
                      {item.image_url ? (
                        <img
                          src={item.image_url}
                          alt={item.product_name}
                          style={{
                            width: "100%",
                            height: "100%",
                            objectFit: "cover",
                          }}
                        />
                      ) : (
                        "Mithi"
                      )}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          fontWeight: 600,
                          color: "var(--slate-d)",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {item.product_name}
                      </div>
                      <div style={{ fontSize: 11, color: "var(--muted)" }}>
                        Qty {item.quantity}
                        {variantText ? ` · ${variantText}` : ""}
                        {item.store_name ? ` · ${item.store_name}` : ""}
                      </div>
                    </div>
                    <div
                      style={{
                        display: "inline-flex",
                        alignItems: "baseline",
                        gap: 6,
                        whiteSpace: "nowrap",
                      }}
                    >
                      <span
                        style={{
                          fontWeight: 700,
                          color: origSubtotal > 0 ? "var(--orange)" : "var(--slate)",
                        }}
                      >
                        {peso(item.subtotal)}
                      </span>
                      {origSubtotal > 0 && (
                        <span
                          style={{
                            fontSize: 11,
                            color: "var(--muted)",
                            textDecoration: "line-through",
                          }}
                        >
                          {peso(origSubtotal)}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Payment Method (cleanly above Vouchers) */}
            <div
              style={{
                borderTop: "1px solid #f0eade",
                paddingTop: 14,
                marginBottom: 14,
              }}
            >
              <label style={label} htmlFor="co-payment-select">
                Payment method
              </label>
              <select
                id="co-payment-select"
                style={{
                  ...input,
                  minHeight: "2.5rem",
                  padding: ".5rem .8rem",
                  fontSize: 13.5,
                }}
                value={form.paymentMethod}
                onChange={(e) => setField("paymentMethod", e.target.value)}
              >
                {PAYMENTS.map((p) => (
                  <option key={p.key} value={p.key} disabled={p.disabled}>
                    {p.label}
                  </option>
                ))}
              </select>
              <small
                style={{
                  display: "block",
                  marginTop: 5,
                  color: "var(--muted)",
                  fontSize: 11,
                  lineHeight: 1.4,
                }}
              >
                Cash on Delivery (COD) is active. GCash &amp; Card are under
                development.
              </small>
            </div>

            <div
              style={{
                borderTop: "1px solid #f0eade",
                paddingTop: 14,
                marginBottom: 14,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 6,
                }}
              >
                <label
                  htmlFor="co-voucher"
                  style={{ ...label, marginBottom: 0 }}
                >
                  Voucher
                </label>
                {claimedCoupons.some(
                  (c) => subtotal >= Number(c.min_subtotal),
                ) &&
                  !selectedCoupon && (
                    <button
                      type="button"
                      onClick={applyBestVoucher}
                      style={{
                        background: "none",
                        border: 0,
                        padding: 0,
                        fontSize: 11,
                        fontWeight: 700,
                        color: "var(--orange-d)",
                        cursor: "pointer",
                        textDecoration: "underline",
                      }}
                    >
                      Auto-apply best
                    </button>
                  )}
              </div>
              <input
                id="co-voucher"
                type="search"
                style={{
                  ...input,
                  minHeight: "2.35rem",
                  padding: ".45rem .8rem",
                  fontSize: 12.5,
                }}
                placeholder="Search your claimed vouchers"
                value={voucherSearch}
                onChange={(e) => setVoucherSearch(e.target.value)}
              />

              <div
                style={{
                  display: "grid",
                  gap: 8,
                  marginTop: 10,
                  maxHeight: 210,
                  overflow: "auto",
                }}
              >
                {claimedCoupons.length === 0 ? (
                  <p style={{ fontSize: 12, color: "var(--muted)", margin: 0 }}>
                    No claimed vouchers yet.{" "}
                    <Link
                      to="/vouchers"
                      style={{
                        color: "var(--orange)",
                        fontWeight: 700,
                        textDecoration: "none",
                      }}
                    >
                      Claim one
                    </Link>{" "}
                    first.
                  </p>
                ) : voucherList.length === 0 ? (
                  <p style={{ fontSize: 12, color: "var(--muted)", margin: 0 }}>
                    No claimed voucher matches “{voucherSearch.trim()}”.
                  </p>
                ) : (
                  voucherList.map((c) => {
                    const eligible = subtotal >= Number(c.min_subtotal);
                    const active = selectedCoupon?.code === c.code;
                    return (
                      <button
                        key={c.code}
                        type="button"
                        disabled={!eligible}
                        onClick={() => setSelectedCoupon(active ? null : c)}
                        style={{
                          textAlign: "left",
                          padding: "10px 12px",
                          borderRadius: 12,
                          border: active
                            ? "2px solid var(--orange)"
                            : "1px solid #f0eade",
                          background: active ? "var(--orange-l)" : "#fff",
                          cursor: eligible ? "pointer" : "not-allowed",
                          opacity: eligible ? 1 : 0.6,
                          fontFamily: "'Montserrat', sans-serif",
                        }}
                      >
                        <span
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "baseline",
                            gap: 8,
                          }}
                        >
                          <strong
                            style={{ fontSize: 13, color: "var(--slate)" }}
                          >
                            {c.code}
                          </strong>
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 700,
                              color: active
                                ? "var(--orange-d)"
                                : "var(--muted)",
                            }}
                          >
                            {active
                              ? "Applied"
                              : eligible
                                ? "Apply"
                                : `Spend ${peso(Number(c.min_subtotal) - subtotal)} more`}
                          </span>
                        </span>
                        <span
                          style={{
                            display: "block",
                            fontSize: 11.5,
                            color: "var(--muted)",
                            marginTop: 2,
                          }}
                        >
                          {couponLabel(c)}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <div
              style={{
                borderTop: "1px solid #f0eade",
                paddingTop: 12,
                display: "grid",
                gap: 8,
                fontSize: 14,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "var(--muted)" }}>Subtotal</span>
                <span style={{ fontWeight: 600, color: "var(--slate)" }}>
                  {peso(subtotal)}
                </span>
              </div>
              {discount > 0 && (
                <div
                  style={{ display: "flex", justifyContent: "space-between" }}
                >
                  <span style={{ color: "var(--muted)" }}>
                    Voucher {selectedCoupon.code}
                  </span>
                  <span style={{ fontWeight: 600, color: "#2f8a68" }}>
                    −{peso(discount)}
                  </span>
                </div>
              )}
              <div>
                <div
                  style={{ display: "flex", justifyContent: "space-between" }}
                >
                  <span style={{ color: "var(--muted)" }}>Shipping</span>
                  <span style={{ fontWeight: 600, color: "var(--slate)" }}>
                    {!rate ? "—" : shippingFee > 0 ? peso(shippingFee) : "Free"}
                  </span>
                </div>
                {shippingNote && (
                  <div
                    style={{
                      fontSize: 11.5,
                      color: "var(--muted)",
                      textAlign: "right",
                    }}
                  >
                    {shippingNote}
                  </div>
                )}
              </div>
              {form.province && storeShippingBreakdown.length > 0 && (
                <div style={{ display: "grid", gap: 4, marginTop: 4 }}>
                  {storeShippingBreakdown.map((s) => (
                    <div
                      key={s.storeId || s.storeName}
                      style={{ fontSize: 11.5, color: "var(--muted)" }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                        }}
                      >
                        <span>
                          🏪 {s.storeName} ({s.routeLabel})
                        </span>
                        <span
                          style={{ fontWeight: 600, color: "var(--slate)" }}
                        >
                          {s.fee > 0 ? peso(s.fee) : "Free"}
                        </span>
                      </div>
                      {!s.qualifiesFree &&
                        (s.insuranceFee > 0 || s.extraQtyFee > 0) && (
                          <div
                            style={{
                              fontSize: 10.5,
                              color: "var(--muted)",
                              paddingLeft: 16,
                            }}
                          >
                            Base {peso(s.baseFee)}
                            {s.insuranceFee > 0
                              ? ` + ${peso(s.insuranceFee)} parcel insurance`
                              : ""}
                            {s.extraQtyFee > 0
                              ? ` + ${peso(s.extraQtyFee)} extra item handling`
                              : ""}
                          </div>
                        )}
                    </div>
                  ))}
                </div>
              )}

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  paddingTop: 10,
                  marginBottom: 8,
                  borderTop: "1px dashed #f0eade",
                  fontSize: 16,
                }}
              >
                <span style={{ fontWeight: 700, color: "var(--slate)" }}>
                  Total
                </span>
                <span style={{ fontWeight: 800, color: "var(--orange)" }}>
                  {peso(orderTotal)}
                </span>
              </div>
            </div>
            <button
              type="submit"
              className="btn-primary"
              style={{ width: "100%" }}
              disabled={submitting}
            >
              {submitting ? "Placing order…" : "Place order"}
            </button>
          </aside>
        </form>
      </main>

      {submitting && (
        <div
          className="checkout-loading-overlay"
          role="status"
          aria-live="polite"
        >
          <div className="checkout-loading-card">
            <span className="checkout-loading-spinner" aria-hidden="true" />
            <span>Processing your order…</span>
          </div>
        </div>
      )}

      {confirmOpen && (
        <div
          className="checkout-confirm-overlay"
          onClick={(event) => {
            if (event.target === event.currentTarget && !submitting)
              setConfirmOpen(false);
          }}
        >
          <section
            className="checkout-confirm-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="checkout-confirm-title"
            aria-describedby="checkout-confirm-description"
          >
            <span aria-hidden="true" className="checkout-confirm-icon">
              ?
            </span>
            <h2 id="checkout-confirm-title">Confirm your checkout</h2>
            <p id="checkout-confirm-description">
              Are you sure you want to place this order for{" "}
              <strong>{peso(orderTotal)}</strong>?
            </p>
            <div className="checkout-confirm-actions">
              <button
                type="button"
                className="checkout-confirm-cancel"
                onClick={() => setConfirmOpen(false)}
                disabled={submitting}
              >
                Review order
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={confirmCheckout}
                disabled={submitting}
              >
                {submitting ? "Placing order…" : "Yes, place order"}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}