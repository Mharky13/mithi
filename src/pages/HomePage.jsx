import { useState, useEffect, useRef, useMemo } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import Navbar from "../components/shared/Navbar";
import Footer from "../components/shared/Footer";
import Toast from "../components/shared/Toast";
import { authApi, catalogApi } from "../api/auth";

// Banner images
import header1 from "../assets/home/HEADER1.png";
import header2 from "../assets/home/HEADER2.png";
import header3 from "../assets/home/HEADER3.png";

import tarsisPng from "../assets/home/Tarsis.png";

// Misc
import leafDiscount from "../assets/home/Leaf Percent Discount.svg";

const LAST_VIEWED_KEY = "mithi_last_viewed";

/* ── Section tabs (design only; products come from the API) ─────────── */
const TOP_CATS = [
  { key: "popular", title: "Top Products", g: ["#e18d17", "#d98312"] },
  { key: "new", title: "New Arrivals", g: ["#ee8fa6", "#d9607e"] },
  { key: "regional", title: "Regional Finds", g: ["#4aa583", "#2f8a68"] },
  { key: "sale", title: "Flash Sale", g: ["#6c82d8", "#4a60b8"] },
];

const peso = (n) => {
  const value = Number(n);
  const safe = Number.isFinite(value) ? value : 0;
  return "₱" + safe.toLocaleString("en-PH", { minimumFractionDigits: 2 });
};

function getEffectivePrice(item) {
  if (!item) return 0;
  const base = Number(item.base_price) || 0;
  const sale = Number(item.sale_price);
  return sale > 0 && sale < base ? sale : base;
}

function hasDiscount(item) {
  if (!item) return false;
  const base = Number(item.base_price) || 0;
  const sale = Number(item.sale_price);
  return sale > 0 && sale < base;
}

function formatSoldLabel(soldCount) {
  const sold = Number(soldCount) || 0;
  return sold > 0 ? `${sold.toLocaleString("en-PH")} sold` : "New arrival";
}

function getStockStatus(item) {
  const rawStock = item?.stock ?? item?.stock_qty ?? item?.quantity;
  if (rawStock === undefined || rawStock === null || rawStock === "") {
    return { label: "In Stock", outOfStock: false };
  }
  const qty = Number(rawStock);
  if (Number.isFinite(qty) && qty <= 0) {
    return { label: "Out of Stock", outOfStock: true };
  }
  return { label: "In Stock", outOfStock: false };
}

function getItemKey(item, fallback = "") {
  return String(item?.id ?? item?.slug ?? item?.name ?? fallback);
}

function readRecentlyViewed() {
  try {
    const parsed = JSON.parse(localStorage.getItem(LAST_VIEWED_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function rememberViewed(item) {
  try {
    const entry = {
      id: item.id,
      name: item.name,
      price: item.price ?? getEffectivePrice(item),
      image: item.image || null,
      at: Date.now(),
    };
    const list = readRecentlyViewed().filter(
      (x) => String(x.id) !== String(item.id),
    );
    list.unshift(entry);
    localStorage.setItem(LAST_VIEWED_KEY, JSON.stringify(list.slice(0, 30)));
  } catch {
    /* storage unavailable — ignore */
  }
}

/* ── Floating Hover Popover (matches reference card popover) ───────── */
function ProductHoverPopover({ hoverState, onOpen, onClose }) {
  if (!hoverState?.item) return null;

  const { item, rect } = hoverState;
  const price = item.price ?? getEffectivePrice(item);
  const rating = Number(item.rating) || 0;
  const reviewCount = Number(item.review_count) || 0;
  const stockStatus = getStockStatus(item);
  const description = String(
    item.description || item.short_description || item.region || "",
  ).trim();

  const popoverWidth = 280;
  const margin = 12;
  const viewportWidth =
    typeof window !== "undefined" ? window.innerWidth : 1200;
  const centerX = rect.left + rect.width / 2;
  const left = Math.min(
    Math.max(centerX - popoverWidth / 2, margin),
    Math.max(margin, viewportWidth - popoverWidth - margin),
  );
  const pointerOffset = Math.min(
    Math.max(centerX - left, 22),
    popoverWidth - 22,
  );
  const placeBelow = rect.top < 250;

  const style = {
    position: "fixed",
    left: `${left}px`,
    width: `${popoverWidth}px`,
    zIndex: 2500,
    "--arrow-left": `${pointerOffset}px`,
    ...(placeBelow
      ? { top: `${rect.bottom + 12}px` }
      : { bottom: `${window.innerHeight - rect.top + 12}px` }),
  };

  return (
    <div
      className={`prod-popover${placeBelow ? " prod-popover--below" : ""}`}
      style={style}
      onMouseLeave={onClose}
    >
      <div className="prod-popover-head">
        <h4 className="prod-popover-title">{item.name}</h4>
        <span
          className={`prod-popover-stock${stockStatus.outOfStock ? " is-out" : ""}`}
        >
          {stockStatus.label}
        </span>
      </div>

      <div className="prod-popover-rating">
        {reviewCount > 0 ? (
          <>
            <span className="prod-popover-star">★ {rating.toFixed(1)}</span>
            <span>
              ({reviewCount} review{reviewCount === 1 ? "" : "s"})
            </span>
          </>
        ) : (
          <span>{formatSoldLabel(item.sold_count)}</span>
        )}
      </div>

      <div className="prod-popover-price">{peso(price)}</div>

      {description && (
        <p className="prod-popover-desc">{description}</p>
      )}

      <button
        type="button"
        className="prod-popover-btn"
        onClick={() => onOpen(item)}
      >
        <span>View Details</span>
        <span aria-hidden="true">→</span>
      </button>
    </div>
  );
}

/* ── Compact review line shared by product cards ────────────────────── */
function CardReviews({ item }) {
  const count = Number(item.review_count) || 0;
  if (count <= 0) {
    return (
      <div style={{ marginTop: 4, fontSize: 11, color: "var(--muted)" }}>
        No reviews yet
      </div>
    );
  }
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 5,
        marginTop: 4,
        fontSize: 11,
        color: "var(--muted)",
        whiteSpace: "nowrap",
        overflow: "hidden",
      }}
    >
      <span style={{ color: "var(--orange)", fontWeight: 700 }}>
        ★ {Number(item.rating || 0).toFixed(1)}
      </span>
      <span>
        · {count} review{count === 1 ? "" : "s"}
      </span>
    </div>
  );
}

function WishlistButton({ item, isWishlisted, busy, onClick }) {
  return (
    <button
      type="button"
      className="wishlist-card-button"
      aria-label={
        isWishlisted
          ? `Remove ${item.name} from wishlist`
          : `Add ${item.name} to wishlist`
      }
      aria-pressed={isWishlisted}
      disabled={busy}
      onClick={onClick}
    >
      <span aria-hidden="true">{isWishlisted ? "♥" : "♡"}</span>
    </button>
  );
}

function TopCard({
  item,
  onOpen,
  onHoverEnter,
  onHoverLeave,
  isWishlisted,
  wishlistBusy,
  onWishlist,
  eager = false,
}) {
  const price = getEffectivePrice(item);
  return (
    <div
      className="top-card-wrap"
      onMouseEnter={(e) => onHoverEnter(item, e.currentTarget)}
      onMouseLeave={onHoverLeave}
    >
      <button
        type="button"
        className="top-card"
        onClick={() => onOpen(item)}
        style={{ textAlign: "left" }}
      >
        <span className="thumb">
          <Thumb item={item} eager={eager} />
          <span className="sales">{formatSoldLabel(item.sold_count)}</span>
        </span>
        <span className="card-name">{item.name}</span>
        <span className="top-price">{peso(price)}</span>
      </button>
      <WishlistButton
        item={item}
        isWishlisted={isWishlisted}
        busy={wishlistBusy}
        onClick={onWishlist}
      />
    </div>
  );
}

/* ── Product thumb (falls back to the item name when no image) ──────── */
function Thumb({ item, className = "", eager = false }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [item.image]);

  if (!item.image || failed) {
    return (
      <span
        style={{
          fontSize: 11,
          color: "#8b969f",
          textAlign: "center",
          padding: "0 4px",
        }}
      >
        {item.name}
      </span>
    );
  }
  return (
    <img
      src={item.image}
      alt={item.name}
      loading={eager ? "eager" : "lazy"}
      className={className}
      style={{
        width: "100%",
        height: "100%",
        objectFit: "cover",
        display: "block",
      }}
      onError={() => setFailed(true)}
    />
  );
}

/* ── FlashCard ─────────────────────────────────────────────────────── */
function FlashCard({
  item,
  onOpen,
  onHoverEnter,
  onHoverLeave,
  isWishlisted,
  wishlistBusy,
  onWishlist,
  eager = false,
}) {
  return (
    <div
      className="flash-item-wrap"
      onMouseEnter={(e) => onHoverEnter(item, e.currentTarget)}
      onMouseLeave={onHoverLeave}
    >
      <button
        type="button"
        className="flash-product"
        onClick={() => onOpen(item)}
        style={{ textAlign: "left" }}
      >
        <div className="thumb">
          <Thumb item={item} eager={eager} />
        </div>
        {item.off > 0 && <span className="discount">{item.off}% OFF</span>}
        <span className="name">{item.name}</span>
        <span className="price">
          <strong>{peso(item.price)}</strong>
        </span>
        <span className="sold">
          <b>{formatSoldLabel(item.sold_count)}</b>
        </span>
      </button>
      <WishlistButton
        item={item}
        isWishlisted={isWishlisted}
        busy={wishlistBusy}
        onClick={onWishlist}
      />
    </div>
  );
}

/* ── DiscoverCard ──────────────────────────────────────────────────── */
function DiscoverCard({
  item,
  onOpen,
  onHoverEnter,
  onHoverLeave,
  isWishlisted,
  wishlistBusy,
  onWishlist,
}) {
  return (
    <div
      className="discover-card-wrap"
      onMouseEnter={(e) => onHoverEnter(item, e.currentTarget)}
      onMouseLeave={onHoverLeave}
    >
      <button
        type="button"
        className="discover-card"
        onClick={() => onOpen(item)}
        style={{ textAlign: "left" }}
      >
        <div className="img-wrap">
          <Thumb item={item} />
        </div>
        <div className="info">
          <div className="prod-name">{item.name}</div>
          <div>
            <span className="prod-price">{peso(item.price)}</span>
            {item.old > 0 && <span className="prod-old">{peso(item.old)}</span>}
          </div>
          <CardReviews item={item} />
        </div>
      </button>
      <WishlistButton
        item={item}
        isWishlisted={isWishlisted}
        busy={wishlistBusy}
        onClick={onWishlist}
      />
    </div>
  );
}

/* ── SearchCard (Shopee-style result tile) ─────────────────────────── */
function SearchCard({
  item,
  onOpen,
  onHoverEnter,
  onHoverLeave,
  isWishlisted,
  wishlistBusy,
  onWishlist,
}) {
  return (
    <div
      className="discover-card-wrap"
      onMouseEnter={(e) => onHoverEnter(item, e.currentTarget)}
      onMouseLeave={onHoverLeave}
    >
      <button
        type="button"
        className="discover-card"
        onClick={() => onOpen(item)}
        style={{ textAlign: "left" }}
      >
        <div className="img-wrap">
          <Thumb item={item} />
        </div>
        <div className="info">
          <div className="prod-name">{item.name}</div>
          <div>
            <span className="prod-price">{peso(item.price)}</span>
            {item.old > 0 && <span className="prod-old">{peso(item.old)}</span>}
          </div>
          <CardReviews item={item} />
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              gap: 6,
              marginTop: 6,
              fontSize: 11,
              color: "var(--muted)",
            }}
          >
            <span>{formatSoldLabel(item.sold_count)}</span>
            {item.region && <span>{item.region}</span>}
          </div>
        </div>
      </button>
      <WishlistButton
        item={item}
        isWishlisted={isWishlisted}
        busy={wishlistBusy}
        onClick={onWishlist}
      />
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════
   HomePage
   ═══════════════════════════════════════════════════════════════════ */
export default function HomePage() {
  const [topIdx, setTopIdx] = useState(0);
  const [topPaused, setTopPaused] = useState(false);
  const [selectedRegion, setSelectedRegion] = useState("all");
  const [onlyDiscounted, setOnlyDiscounted] = useState(false);
  const [searchRegion, setSearchRegion] = useState("all");
  const [recentItems, setRecentItems] = useState(() => readRecentlyViewed());
  const [flashIdx, setFlashIdx] = useState(0);
  const [toast, setToast] = useState({ message: "", type: "info" });
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [wishlistIds, setWishlistIds] = useState(() => new Set());
  const [wishlistBusyId, setWishlistBusyId] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [catalogError, setCatalogError] = useState("");
  const [searchSort, setSearchSort] = useState("relevant");
  const [hoverState, setHoverState] = useState(null);
  const hoverCloseTimer = useRef(null);
  const flashRef = useRef(null);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const q = (searchParams.get("q") || "").trim();
  const categorySlug = (searchParams.get("category") || "").trim();
  const categoryName =
    categories.find((category) => category.slug === categorySlug)?.name ||
    categorySlug;

  function handleHoverEnter(item, el) {
    if (hoverCloseTimer.current) {
      clearTimeout(hoverCloseTimer.current);
      hoverCloseTimer.current = null;
    }
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setHoverState({ item, rect });
  }

  function handleHoverLeave() {
    if (hoverCloseTimer.current) clearTimeout(hoverCloseTimer.current);
    hoverCloseTimer.current = setTimeout(() => {
      setHoverState(null);
    }, 90);
  }

  useEffect(() => {
    const dismiss = () => setHoverState(null);
    window.addEventListener("scroll", dismiss, { passive: true });
    window.addEventListener("resize", dismiss);
    return () => {
      window.removeEventListener("scroll", dismiss);
      window.removeEventListener("resize", dismiss);
      if (hoverCloseTimer.current) clearTimeout(hoverCloseTimer.current);
    };
  }, []);

  const availableTopIndices = useMemo(() => {
    if (products.length === 0) return [0];
    return [
      0,
      1,
      ...(products.some((product) => product.region) ? [2] : []),
      ...(products.some((product) => hasDiscount(product)) ? [3] : []),
    ];
  }, [products]);

  const availableTopKey = availableTopIndices.join(",");
  const activeTopIdx = availableTopIndices.includes(topIdx)
    ? topIdx
    : availableTopIndices[0];
  const activeCat = TOP_CATS[activeTopIdx];

  useEffect(() => {
    if (activeCat.key !== "regional" && selectedRegion !== "all") {
      setSelectedRegion("all");
    }
  }, [activeCat.key, selectedRegion]);

  const availableRegions = useMemo(() => {
    const regions = new Set(
      products
        .map((product) => String(product.region || "").trim())
        .filter(Boolean),
    );
    return Array.from(regions).sort((a, b) => a.localeCompare(b));
  }, [products]);

  useEffect(() => {
    if (
      selectedRegion !== "all" &&
      !availableRegions.includes(selectedRegion)
    ) {
      setSelectedRegion("all");
    }
    if (searchRegion !== "all" && !availableRegions.includes(searchRegion)) {
      setSearchRegion("all");
    }
  }, [availableRegions, selectedRegion, searchRegion]);

  /* Load catalogue from the backend (filtered when searching or filtering by category) */
  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    setSearchSort("relevant");
    setOnlyDiscounted(false);
    setSearchRegion("all");
    setFlashIdx(0);
    if (q || categorySlug) setProducts([]);
    catalogApi
      .products({
        per_page: 60,
        sort: "popular",
        availability: "in_stock",
        ...(q ? { q } : {}),
        ...(categorySlug ? { category: categorySlug } : {}),
      })
      .then((res) => {
        if (cancelled) return;
        setProducts(res.data || []);
        setCategories(res.categories || []);
        setCatalogError("");
        setLoaded(true);
      })
      .catch((error) => {
        if (cancelled) return;
        setProducts([]);
        setCatalogError(
          error.message || "Products are temporarily unavailable.",
        );
        setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [q, categorySlug]);

  useEffect(() => {
    let cancelled = false;
    authApi
      .profile()
      .then((res) => {
        if (!cancelled) {
          setWishlistIds(
            new Set(
              (res.wishlist || []).map((item) => String(item.product_id)),
            ),
          );
        }
      })
      .catch((error) => {
        if (!cancelled && error.status !== 401) {
          setToast({
            message: error.message || "Could not load your wishlist.",
            type: "error",
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const handleWishlistChange = (event) => {
      const productId = String(event.detail?.productId || "");
      if (!productId) return;
      setWishlistIds((current) => {
        const next = new Set(current);
        if (event.detail.saved) next.add(productId);
        else next.delete(productId);
        return next;
      });
    };
    window.addEventListener("mithi:wishlist", handleWishlistChange);
    return () =>
      window.removeEventListener("mithi:wishlist", handleWishlistChange);
  }, []);

  async function toggleWishlist(item) {
    const productId = Number(item.id);
    const key = String(productId);
    if (
      !Number.isSafeInteger(productId) ||
      productId <= 0 ||
      wishlistBusyId === key
    )
      return;
    const wasSaved = wishlistIds.has(key);
    setWishlistBusyId(key);
    try {
      if (wasSaved) await authApi.removeWishlist(productId);
      else await authApi.addWishlist(productId);
      setWishlistIds((current) => {
        const next = new Set(current);
        if (wasSaved) next.delete(key);
        else next.add(key);
        return next;
      });
      window.dispatchEvent(
        new CustomEvent("mithi:wishlist", {
          detail: { productId, saved: !wasSaved },
        }),
      );
      setToast({
        message: wasSaved
          ? "Removed from your wishlist."
          : "Added to your wishlist.",
        type: "success",
      });
    } catch (error) {
      setToast({
        message:
          error.status === 401
            ? "Please log in to save products to your wishlist."
            : error.message || "Could not update your wishlist.",
        type: error.status === 401 ? "info" : "error",
      });
    } finally {
      setWishlistBusyId(null);
    }
  }

  /* Keep the carousel on categories that have products to show; pause on hover/focus. */
  useEffect(() => {
    if (!loaded || topPaused) return undefined;
    const topIndices = availableTopKey.split(",").map(Number);
    if (topIndices.length < 2) return undefined;
    const t = setInterval(
      () =>
        setTopIdx((current) => {
          const currentIndex = topIndices.indexOf(current);
          return topIndices[
            (currentIndex + 1 + topIndices.length) % topIndices.length
          ];
        }),
      4000,
    );
    return () => clearInterval(t);
  }, [loaded, topPaused, availableTopKey]);

  const sectionProducts = useMemo(() => {
    if (products.length === 0) return [];
    const list = [...products];
    switch (activeCat.key) {
      case "new":
        return list
          .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
          .slice(0, 6);
      case "regional": {
        const regionalList =
          selectedRegion === "all"
            ? list.filter((p) => p.region)
            : list.filter(
                (p) =>
                  String(p.region || "").trim().toLowerCase() ===
                  selectedRegion.toLowerCase(),
              );
        return regionalList.slice(0, 6);
      }
      case "sale":
        return list
          .filter((p) => hasDiscount(p))
          .sort(
            (a, b) =>
              Number(a.sale_price) / Number(a.base_price) -
              Number(b.sale_price) / Number(b.base_price),
          )
          .slice(0, 6);
      default:
        return list
          .sort(
            (a, b) => (Number(b.sold_count) || 0) - (Number(a.sold_count) || 0),
          )
          .slice(0, 6);
    }
  }, [products, activeCat.key, selectedRegion]);

  function moveTopCategory(direction) {
    setSelectedRegion("all");
    setTopIdx((current) => {
      const currentIndex = availableTopIndices.indexOf(current);
      const startIndex = currentIndex < 0 ? 0 : currentIndex;
      return availableTopIndices[
        (startIndex + direction + availableTopIndices.length) %
          availableTopIndices.length
      ];
    });
  }

  const flashItems = useMemo(
    () =>
      products
        .filter((p) => hasDiscount(p))
        .sort(
          (a, b) =>
            Number(a.sale_price) / Number(a.base_price) -
            Number(b.sale_price) / Number(b.base_price),
        )
        .slice(0, 7)
        .map((p) => ({
          ...p,
          price: Number(p.sale_price),
          off: Math.round(
            (1 - Number(p.sale_price) / Number(p.base_price)) * 100,
          ),
        })),
    [products],
  );

  const discoverItems = useMemo(
    () =>
      products.map((p) => ({
        ...p,
        price: getEffectivePrice(p),
        old: hasDiscount(p) ? Number(p.base_price) : 0,
      })),
    [products],
  );

  const dailyPick = products[0] || null;
  const dailySold = Number(dailyPick?.sold_count) || 0;
  const dailyPrice = getEffectivePrice(dailyPick);

  const searchResults = useMemo(() => {
    const filtered = products.filter((p) => {
      if (onlyDiscounted && !hasDiscount(p)) return false;
      if (
        searchRegion !== "all" &&
        String(p.region || "").trim().toLowerCase() !==
          searchRegion.toLowerCase()
      ) {
        return false;
      }
      return true;
    });

    const list = filtered.map((p) => ({
      ...p,
      price: getEffectivePrice(p),
      old: hasDiscount(p) ? Number(p.base_price) : 0,
    }));

    switch (searchSort) {
      case "price_asc":
        return list.sort((a, b) => a.price - b.price);
      case "price_desc":
        return list.sort((a, b) => b.price - a.price);
      case "newest":
        return list.sort(
          (a, b) => new Date(b.created_at) - new Date(a.created_at),
        );
      default:
        return list;
    }
  }, [products, onlyDiscounted, searchRegion, searchSort]);

  function resetSearchFilters() {
    setOnlyDiscounted(false);
    setSearchRegion("all");
    setSearchSort("relevant");
    setSearchParams({});
  }

  function getVisibleFlashCount() {
    if (!flashRef.current) return 5;
    return (
      Number(getComputedStyle(flashRef.current).getPropertyValue("--visible")) || 5
    );
  }

  useEffect(() => {
    const visible = getVisibleFlashCount();
    const max = Math.max(0, flashItems.length - visible);
    setFlashIdx((current) => Math.min(current, max));
  }, [flashItems.length]);

  function moveFlash(dir) {
    const visible = getVisibleFlashCount();
    setFlashIdx((i) => {
      const max = Math.max(0, flashItems.length - visible);
      return Math.max(0, Math.min(max, i + dir));
    });
  }

  useEffect(() => {
    const track = flashRef.current;
    if (!track) return undefined;
    const updatePosition = () => {
      const visible =
        Number(getComputedStyle(track).getPropertyValue("--visible")) || 5;
      const max = Math.max(0, flashItems.length - visible);
      const currentIndex = Math.min(flashIdx, max);
      const first = track.firstElementChild;
      if (!first) return;
      const gap = parseFloat(getComputedStyle(track).columnGap) || 0;
      track.style.transform = `translateX(-${currentIndex * (first.getBoundingClientRect().width + gap)}px)`;
    };
    updatePosition();
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(updatePosition);
    if (observer) observer.observe(track.parentElement);
    else window.addEventListener("resize", updatePosition);
    return () => {
      if (observer) observer.disconnect();
      else window.removeEventListener("resize", updatePosition);
    };
  }, [flashIdx, flashItems.length]);

  function openProduct(item) {
    setHoverState(null);
    rememberViewed(item);
    setRecentItems(readRecentlyViewed().slice(0, 6));
    if (String(item.id).match(/^\d+$/)) {
      navigate(`/product/${item.id}`);
    } else {
      setToast({
        message: `${item.name} is a preview item and has no listing yet.`,
        type: "info",
      });
    }
  }

  function buyDailyPick() {
    if (dailyPick) openProduct(dailyPick);
  }

  const hasSubFilters = onlyDiscounted || searchRegion !== "all";
  const emptyFilterHeading = catalogError
    ? "Products are temporarily unavailable"
    : hasSubFilters
      ? "No products match your active filters"
      : q
        ? `No products found for “${q}”`
        : `No products found in “${categoryName}”`;

  const visibleRecent = recentItems.slice(0, 6);

  return (
    <>
      <Navbar />
      <Toast
        message={toast.message}
        type={toast.type}
        onClose={() => setToast({ message: "", type: "info" })}
      />
      <ProductHoverPopover
        hoverState={hoverState}
        onOpen={openProduct}
        onClose={handleHoverLeave}
      />

      <main>
        {q || categorySlug ? (
          <section
            style={{
              maxWidth: 1600,
              margin: "28px auto 60px",
              padding: "0 clamp(14px,3vw,40px)",
            }}
          >
            <nav
              aria-label="Breadcrumb"
              style={{ fontSize: 13, color: "var(--muted)", marginBottom: 10 }}
            >
              <Link
                to="/"
                style={{ color: "var(--slate)", textDecoration: "none" }}
              >
                Home
              </Link>
              <span style={{ margin: "0 8px" }}>&gt;</span>
              <span style={{ color: "var(--slate-d)", fontWeight: 600 }}>
                {categorySlug && !q ? "Category" : "Search"}
              </span>
            </nav>

            <h1
              style={{
                fontFamily: "'Montserrat Alternates', sans-serif",
                fontSize: "clamp(22px,3.4vw,32px)",
                fontWeight: 900,
                color: "var(--slate)",
                margin: "0 0 4px",
              }}
            >
              {q ? (
                <>
                  Search results for{" "}
                  <span style={{ color: "var(--orange)" }}>“{q}”</span>
                </>
              ) : (
                <>
                  Products in{" "}
                  <span
                    style={{
                      color: "var(--orange)",
                      textTransform: "capitalize",
                    }}
                  >
                    {categoryName}
                  </span>
                </>
              )}
            </h1>

            <div className="filter-toolbar">
              <span
                aria-live="polite"
                style={{ fontSize: 13, color: "var(--muted)" }}
              >
                {loaded
                  ? `${searchResults.length} product${searchResults.length === 1 ? "" : "s"} found`
                  : "Searching products…"}
              </span>

              <div className="filter-controls">
                <button
                  type="button"
                  className={`filter-toggle-chip${onlyDiscounted ? " is-active" : ""}`}
                  aria-pressed={onlyDiscounted}
                  onClick={() => setOnlyDiscounted((v) => !v)}
                >
                  On Sale
                </button>

                {availableRegions.length > 0 && (
                  <label className="filter-select-label">
                    Region
                    <select
                      value={searchRegion}
                      onChange={(e) => setSearchRegion(e.target.value)}
                      className="filter-select"
                    >
                      <option value="all">All regions</option>
                      {availableRegions.map((region) => (
                        <option key={region} value={region}>
                          {region}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <label className="filter-select-label">
                  Sort
                  <select
                    value={searchSort}
                    onChange={(e) => setSearchSort(e.target.value)}
                    className="filter-select"
                  >
                    <option value="relevant">Relevance</option>
                    <option value="newest">Newest</option>
                    <option value="price_asc">Price: low to high</option>
                    <option value="price_desc">Price: high to low</option>
                  </select>
                </label>

                {(q || categorySlug || hasSubFilters || searchSort !== "relevant") && (
                  <button
                    type="button"
                    className="filter-reset-btn"
                    onClick={resetSearchFilters}
                  >
                    Clear filters
                  </button>
                )}
              </div>
            </div>

            {loaded && searchResults.length === 0 ? (
              <div
                style={{
                  background: "#fff",
                  border: "1px solid #f0eade",
                  borderRadius: 16,
                  padding: "48px 24px",
                  textAlign: "center",
                }}
              >
                <div style={{ fontSize: 44, marginBottom: 10 }}>🔍</div>
                <h2
                  style={{
                    fontFamily: "'Montserrat', sans-serif",
                    fontSize: 20,
                    fontWeight: 700,
                    color: "var(--slate)",
                    margin: "0 0 6px",
                  }}
                >
                  {emptyFilterHeading}
                </h2>
                <p
                  style={{
                    fontSize: 13,
                    color: "var(--muted)",
                    margin: "0 0 20px",
                  }}
                >
                  {catalogError ||
                    "Try a different keyword or filter, or browse everything Mithi has to offer."}
                </p>
                {!catalogError && (
                  <button
                    type="button"
                    className="buy"
                    onClick={resetSearchFilters}
                  >
                    Browse all products
                  </button>
                )}
              </div>
            ) : (
              <div
                className="discover-grid"
                style={{ padding: 0, maxWidth: "none" }}
              >
                {searchResults.map((item, index) => (
                  <SearchCard
                    key={getItemKey(item, `search-${index}`)}
                    item={item}
                    onOpen={openProduct}
                    onHoverEnter={handleHoverEnter}
                    onHoverLeave={handleHoverLeave}
                    isWishlisted={wishlistIds.has(String(item.id))}
                    wishlistBusy={wishlistBusyId === String(item.id)}
                    onWishlist={() => toggleWishlist(item)}
                  />
                ))}
              </div>
            )}
          </section>
        ) : (
          <>
            {/* ── Promo banners ── */}
            <section className="promos">
              <div className="promo-card">
                <img src={header1} alt="Get that bag, sis! Mithi banner" />
              </div>
              <div className="side-promos">
                <div className="promo-card">
                  <img src={header2} alt="11.11 Flash Sale" />
                </div>
                <div className="promo-card">
                  <img src={header3} alt="Free and discounted shipping" />
                </div>
              </div>
            </section>

            {/* ── Top Products ── */}
            <section
              className="products-section"
              style={{ "--g1": activeCat.g[0], "--g2": activeCat.g[1] }}
              onMouseEnter={() => setTopPaused(true)}
              onMouseLeave={() => setTopPaused(false)}
              onFocusCapture={() => setTopPaused(true)}
              onBlurCapture={() => setTopPaused(false)}
            >
              <h1 aria-live="polite">{activeCat.title}</h1>

              <div
                className="top-section-tabs"
                role="tablist"
                aria-label="Featured sections"
              >
                {availableTopIndices.map((idx) => {
                  const tab = TOP_CATS[idx];
                  const isActive = idx === activeTopIdx;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      className={`top-section-tab${isActive ? " is-active" : ""}`}
                      onClick={() => {
                        setSelectedRegion("all");
                        setTopIdx(idx);
                      }}
                    >
                      {tab.title}
                    </button>
                  );
                })}
              </div>

              <div className="product-panel">
                <div className="panel-top">
                  <a href="#discover" className="see-all">
                    See All ›
                  </a>
                </div>

                {activeCat.key === "regional" && availableRegions.length > 0 && (
                  <div
                    className="regional-chips"
                    role="group"
                    aria-label="Filter by region"
                  >
                    <button
                      type="button"
                      className={`regional-chip${selectedRegion === "all" ? " is-active" : ""}`}
                      onClick={() => setSelectedRegion("all")}
                    >
                      All Regions
                    </button>
                    {availableRegions.map((region) => (
                      <button
                        key={region}
                        type="button"
                        className={`regional-chip${selectedRegion === region ? " is-active" : ""}`}
                        onClick={() => setSelectedRegion(region)}
                      >
                        {region}
                      </button>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  className="arrow category-prev"
                  aria-label="Previous category"
                  onClick={() => moveTopCategory(-1)}
                >
                  ‹
                </button>
                <div className="top-cards">
                  {sectionProducts.length === 0 ? (
                    <p className="top-empty">
                      {catalogError ||
                        (loaded
                          ? "No products in this section yet."
                          : "Loading products…")}
                    </p>
                  ) : (
                    sectionProducts.map((item, index) => (
                      <TopCard
                        key={getItemKey(item, `top-${index}`)}
                        item={item}
                        onOpen={openProduct}
                        onHoverEnter={handleHoverEnter}
                        onHoverLeave={handleHoverLeave}
                        isWishlisted={wishlistIds.has(String(item.id))}
                        wishlistBusy={wishlistBusyId === String(item.id)}
                        onWishlist={() => toggleWishlist(item)}
                        eager
                      />
                    ))
                  )}
                </div>
                <button
                  type="button"
                  className="arrow category-next"
                  aria-label="Next category"
                  onClick={() => moveTopCategory(1)}
                >
                  ›
                </button>
              </div>
            </section>

            {/* ── Flash Sale ── */}
            <div className="flash-wrap">
              <div
                className={`flash${loaded && flashItems.length === 0 ? " is-empty" : ""}`}
              >
                <div className="flash-title">
                  <span
                    style={{ display: "flex", alignItems: "center", gap: 8 }}
                  >
                    <img src={leafDiscount} alt="" style={{ width: 28 }} />
                    <span className="flash-text">
                      <em>FLASH</em>
                      <span className="regular-sales"> SALES</span>
                    </span>
                  </span>
                  <a href="#discover" className="see-all">
                    See All ›
                  </a>
                </div>

                <div className="carousel">
                  <div ref={flashRef} className="flash-products">
                    {flashItems.map((item, i) => (
                      <FlashCard
                        key={getItemKey(item, `flash-${i}`)}
                        item={item}
                        onOpen={openProduct}
                        onHoverEnter={handleHoverEnter}
                        onHoverLeave={handleHoverLeave}
                        isWishlisted={wishlistIds.has(String(item.id))}
                        wishlistBusy={wishlistBusyId === String(item.id)}
                        onWishlist={() => toggleWishlist(item)}
                        eager
                      />
                    ))}
                  </div>
                  {loaded && flashItems.length === 0 && (
                    <p
                      role={catalogError ? "alert" : undefined}
                      className="flash-empty"
                    >
                      {catalogError ||
                        "No discounted products are available right now."}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  className="arrow left"
                  onClick={() => moveFlash(-1)}
                  aria-label="Previous deals"
                >
                  ‹
                </button>
                <button
                  type="button"
                  className="arrow right"
                  onClick={() => moveFlash(1)}
                  aria-label="Next deals"
                >
                  ›
                </button>
              </div>
            </div>

            {/* ── Daily Pick ── */}
            <div className="daily">
              <h2
                className="daily-title"
                aria-label="Tarsis’ Product of the Day!"
              >
                <svg
                  viewBox="0 0 1440 150"
                  aria-hidden="true"
                  focusable="false"
                >
                  <defs>
                    <path
                      id="dailyCurve"
                      d="M0 56C40 52 90 47 140 47C280 47 280 105 420 105C560 105 560 47 700 47C840 47 840 105 980 105C1120 105 1120 47 1260 47C1340 47 1400 52 1440 56"
                    />
                  </defs>
                  <text>
                    <textPath
                      href="#dailyCurve"
                      startOffset="50%"
                      textAnchor="middle"
                    >
                      Tarsis’ Product of the Day!
                    </textPath>
                  </text>
                </svg>
              </h2>
              <div className="daily-content">
                {dailyPick?.image ? (
                  <img
                    className="laptop"
                    src={dailyPick.image}
                    alt={dailyPick.name}
                  />
                ) : (
                  <div
                    className="laptop"
                    style={{
                      aspectRatio: "1",
                      borderRadius: 16,
                      background: "#fff",
                      display: "grid",
                      placeItems: "center",
                      padding: 16,
                      textAlign: "center",
                      color: "var(--muted)",
                    }}
                  >
                    {dailyPick?.name ||
                      (loaded
                        ? "Seller products will appear here."
                        : "Loading products…")}
                  </div>
                )}
                <div className="details">
                  <div className="price-tag">
                    <strong>{dailyPick ? peso(dailyPrice) : "—"}</strong>
                    <small>
                      {dailyPick
                        ? formatSoldLabel(dailySold)
                        : "Live seller listings"}
                    </small>
                  </div>
                  <h3>
                    {dailyPick?.name ||
                      (catalogError
                        ? "Catalog unavailable"
                        : "No products available yet")}
                  </h3>
                  <p className="specs">
                    {dailyPick?.description ||
                      catalogError ||
                      "New products from sellers will appear here once they are listed."}
                  </p>
                  <button
                    type="button"
                    className="buy"
                    onClick={buyDailyPick}
                    disabled={!dailyPick}
                    style={{
                      opacity: dailyPick ? 1 : 0.6,
                      cursor: dailyPick ? "pointer" : "not-allowed",
                    }}
                  >
                    {dailyPick ? "View product" : "Coming soon"}
                  </button>
                </div>
                <img className="mascot" src={tarsisPng} alt="Tarsis mascot" />
              </div>
            </div>

            {/* ── Recently Viewed ── */}
            {visibleRecent.length > 0 && (
              <section
                className="recent-strip"
                aria-label="Recently viewed products"
              >
                <div className="recent-strip-header">
                  <h2>Recently Viewed</h2>
                  <button
                    type="button"
                    className="recent-clear-btn"
                    onClick={() => {
                      try {
                        localStorage.removeItem(LAST_VIEWED_KEY);
                      } catch {
                        /* ignore */
                      }
                      setRecentItems([]);
                    }}
                  >
                    Clear
                  </button>
                </div>
                <div className="recent-strip-row">
                  {visibleRecent.map((item, idx) => (
                    <button
                      key={getItemKey(item, `recent-${idx}`)}
                      type="button"
                      className="recent-pill-card"
                      onClick={() => openProduct(item)}
                    >
                      <span className="recent-thumb">
                        <Thumb item={item} />
                      </span>
                      <span className="recent-meta">
                        <span className="recent-name">{item.name}</span>
                        <span className="recent-price">{peso(item.price)}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* ── Daily Discover ── */}
            <h2 className="discover-title" id="discover">
              DAILY DISCOVER,<span className="sis"> SIS!</span>
            </h2>
            <section className="discover-grid">
              {loaded && discoverItems.length === 0 && (
                <p
                  role={catalogError ? "alert" : undefined}
                  style={{
                    color: "var(--muted)",
                    gridColumn: "1/-1",
                    textAlign: "center",
                  }}
                >
                  {catalogError ||
                    "No products are available yet. Check back soon for seller listings."}
                </p>
              )}
              {discoverItems.map((item, index) => (
                <DiscoverCard
                  key={getItemKey(item, `discover-${index}`)}
                  item={item}
                  onOpen={openProduct}
                  onHoverEnter={handleHoverEnter}
                  onHoverLeave={handleHoverLeave}
                  isWishlisted={wishlistIds.has(String(item.id))}
                  wishlistBusy={wishlistBusyId === String(item.id)}
                  onWishlist={() => toggleWishlist(item)}
                />
              ))}
            </section>
          </>
        )}
      </main>

      <Footer />
    </>
  );
}