import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import Navbar from "../components/shared/Navbar";
import Footer from "../components/shared/Footer";
import Toast from "../components/shared/Toast";
import { authApi, catalogApi } from "../api/auth";

import header1 from "../assets/home/HEADER1.png";
import header2 from "../assets/home/HEADER2.png";
import header3 from "../assets/home/HEADER3.png";

import tarsisPng from "../assets/home/Tarsis.png";

import leafDiscount from "../assets/home/Leaf Percent Discount.svg";

const LAST_VIEWED_KEY = "mithi_last_viewed";
const API_BASE =
  import.meta.env.VITE_API_BASE_URL ||
  import.meta.env.VITE_API_URL ||
  "/api";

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

function formatSoldLabel(soldCount) {
  const sold = Number(soldCount) || 0;
  return sold > 0 ? `${sold.toLocaleString("en-PH")} sold` : "New arrival";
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
      price: item.price ?? 0,
      image: item.image || null,
      at: Date.now(),
    };
    const list = readRecentlyViewed().filter(
      (x) => String(x.id) !== String(item.id),
    );
    list.unshift(entry);
    localStorage.setItem(LAST_VIEWED_KEY, JSON.stringify(list.slice(0, 30)));
  } catch {
  }
}

async function fetchActiveFlashSales() {
  const base = String(API_BASE || "/api").replace(/\/+$/, "");
  const res = await fetch(`${base}/flash_sales.php`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ action: "list" }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) {
    throw new Error(data.message || "Could not load flash sales.");
  }
  return Array.isArray(data.flash_sales) ? data.flash_sales : [];
}

function CardHoverDetails({ item, showRating = true }) {
  const region = item.region ? String(item.region).trim() : "";
  const categoryName =
    item.category_name ||
    item.category?.name ||
    (typeof item.category === "string" ? item.category : "") ||
    "";
  const rating = Number(item.rating) || 0;
  const reviewCount = Number(item.review_count) || 0;
  const stock = Number(
    item.flash_stock ?? item.stock ?? item.stock_qty ?? item.quantity,
  );
  const description = String(
    item.short_description || item.description || "",
  ).trim();

  return (
    <div className="card-hover-details">
      <div className="card-hover-inner">
        {showRating && (
          <div className="card-hover-rating">
            {reviewCount > 0 ? (
              <>
                <span className="card-hover-stars">★ {rating.toFixed(1)}</span>
                <span className="card-hover-reviews">
                  ({reviewCount} review{reviewCount === 1 ? "" : "s"})
                </span>
              </>
            ) : (
              <span className="card-hover-reviews">☆ No reviews yet</span>
            )}
          </div>
        )}

        {(region || categoryName) && (
          <div className="card-hover-badges">
            {region && (
              <span className="card-hover-badge card-hover-badge--region">
                {region}
              </span>
            )}
            {categoryName && (
              <span className="card-hover-badge card-hover-badge--category">
                {categoryName}
              </span>
            )}
          </div>
        )}

        {description && <p className="card-hover-desc">{description}</p>}

        <div className="card-hover-meta">
          <span>{formatSoldLabel(item.sold_count)}</span>
          {Number.isFinite(stock) && stock > 0 && <span>{stock} in stock</span>}
        </div>
      </div>
    </div>
  );
}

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
  isWishlisted,
  wishlistBusy,
  onWishlist,
  eager = false,
}) {
  return (
    <div className="top-card-wrap">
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
        <span className="top-price">{peso(item.price)}</span>
        <CardHoverDetails item={item} />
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

function FlashCard({
  item,
  onOpen,
  isWishlisted,
  wishlistBusy,
  onWishlist,
  eager = false,
}) {
  return (
    <div className="flash-item-wrap">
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
          {item.old > 0 && <del className="flash-old-price">{peso(item.old)}</del>}
        </span>
        <CardHoverDetails item={item} />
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

function DiscoverCard({
  item,
  onOpen,
  isWishlisted,
  wishlistBusy,
  onWishlist,
}) {
  return (
    <div className="discover-card-wrap">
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
          <CardHoverDetails item={item} showRating={false} />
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

function SearchCard({ item, onOpen, isWishlisted, wishlistBusy, onWishlist }) {
  return (
    <div className="discover-card-wrap">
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
          <CardHoverDetails item={item} showRating={false} />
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

export default function HomePage() {
  const [topIdx, setTopIdx] = useState(0);
  const [topPaused, setTopPaused] = useState(false);
  const [selectedRegion, setSelectedRegion] = useState("all");
  const [onlyDiscounted, setOnlyDiscounted] = useState(false);
  const [searchRegion, setSearchRegion] = useState("all");
  const [recentItems, setRecentItems] = useState(() => readRecentlyViewed());
  const [flashIdx, setFlashIdx] = useState(0);
  const [timeLeft, setTimeLeft] = useState("");
  const [toast, setToast] = useState({ message: "", type: "info" });
  const [products, setProducts] = useState([]);
  const [flashSales, setFlashSales] = useState([]);
  const [categories, setCategories] = useState([]);
  const [wishlistIds, setWishlistIds] = useState(() => new Set());
  const [wishlistBusyId, setWishlistBusyId] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [catalogError, setCatalogError] = useState("");
  const [searchSort, setSearchSort] = useState("relevant");
  const flashRef = useRef(null);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const q = (searchParams.get("q") || "").trim();
  const categorySlug = (searchParams.get("category") || "").trim();
  const categoryName =
    categories.find((category) => category.slug === categorySlug)?.name ||
    categorySlug;

  const flashByProductId = useMemo(() => {
    const map = new Map();
    for (const sale of flashSales) {
      const pid = Number(sale.product_id);
      const flashPrice = Number(sale.flash_price);
      if (Number.isSafeInteger(pid) && pid > 0 && flashPrice > 0) {
        map.set(pid, {
          flashSaleId: Number(sale.flash_sale_id),
          flashPrice,
          originalPrice: Number(sale.original_price) || 0,
          discountPercent: Number(sale.discount_percent) || 0,
          flashStock: Number(sale.flash_stock) || 0,
          endsAt: sale.ends_at || null,
        });
      }
    }
    return map;
  }, [flashSales]);

  const getBasePrice = useCallback(
    (item) => {
      if (!item) return 0;
      const flash = flashByProductId.get(Number(item.id));
      const base = Number(item.base_price ?? item.price) || 0;
      if (flash && flash.originalPrice > base) return flash.originalPrice;
      return base;
    },
    [flashByProductId],
  );

  const getEffectivePrice = useCallback(
    (item) => {
      if (!item) return 0;
      const flash = flashByProductId.get(Number(item.id));
      const base = getBasePrice(item);
      if (flash && flash.flashPrice > 0 && (base <= 0 || flash.flashPrice < base)) {
        return flash.flashPrice;
      }
      const sale = Number(item.sale_price);
      return sale > 0 && (base <= 0 || sale < base) ? sale : base;
    },
    [flashByProductId, getBasePrice],
  );

  const hasDiscount = useCallback(
    (item) => {
      if (!item) return false;
      const flash = flashByProductId.get(Number(item.id));
      if (flash && flash.flashPrice > 0) {
        const base = getBasePrice(item);
        return base <= 0 || flash.flashPrice < base;
      }
      const base = Number(item.base_price) || 0;
      const sale = Number(item.sale_price);
      return sale > 0 && sale < base;
    },
    [flashByProductId, getBasePrice],
  );

  const availableTopIndices = useMemo(() => {
    if (products.length === 0 && flashSales.length === 0) return [0];
    return [
      0,
      1,
      ...(products.some((product) => product.region) ? [2] : []),
      ...(products.some((product) => hasDiscount(product)) || flashSales.length > 0
        ? [3]
        : []),
    ];
  }, [products, flashSales, hasDiscount]);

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

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    setSearchSort("relevant");
    setOnlyDiscounted(false);
    setSearchRegion("all");
    setFlashIdx(0);
    if (q || categorySlug) setProducts([]);

    Promise.all([
      catalogApi.products({
        per_page: 60,
        sort: "popular",
        availability: "in_stock",
        ...(q ? { q } : {}),
        ...(categorySlug ? { category: categorySlug } : {}),
      }),
      fetchActiveFlashSales().catch(() => []),
    ])
      .then(([res, activeSales]) => {
        if (cancelled) return;
        setProducts(res.data || []);
        setCategories(res.categories || []);
        setFlashSales(activeSales);
        setCatalogError("");
        setLoaded(true);
      })
      .catch((error) => {
        if (cancelled) return;
        setProducts([]);
        setFlashSales([]);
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

  const enrichedProducts = useMemo(
    () =>
      products.map((p) => {
        const base = getBasePrice(p);
        const price = getEffectivePrice(p);
        const old = hasDiscount(p) && base > price ? base : 0;
        const flash = flashByProductId.get(Number(p.id));
        return {
          ...p,
          base_price: base,
          price,
          old,
          flash_sale_id: flash?.flashSaleId ?? null,
          flash_stock: flash?.flashStock ?? null,
          ends_at: flash?.endsAt ?? null,
        };
      }),
    [products, getBasePrice, getEffectivePrice, hasDiscount, flashByProductId],
  );

  const sectionProducts = useMemo(() => {
    if (enrichedProducts.length === 0) return [];
    const list = [...enrichedProducts];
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
          .sort((a, b) => a.price - b.price)
          .slice(0, 6);
      default:
        return list
          .sort(
            (a, b) => (Number(b.sold_count) || 0) - (Number(a.sold_count) || 0),
          )
          .slice(0, 6);
    }
  }, [enrichedProducts, activeCat.key, selectedRegion, hasDiscount]);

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

  const flashItems = useMemo(() => {
    const productMap = new Map(enrichedProducts.map((p) => [Number(p.id), p]));
    const items = [];

    for (const sale of flashSales) {
      const pid = Number(sale.product_id);
      const existing = productMap.get(pid);
      const flashPrice = Number(sale.flash_price) || 0;
      if (flashPrice <= 0) continue;

      const basePrice =
        Number(existing?.base_price) ||
        Number(sale.original_price) ||
        flashPrice;
      const off =
        Number(sale.discount_percent) > 0
          ? Number(sale.discount_percent)
          : basePrice > flashPrice
            ? Math.round((1 - flashPrice / basePrice) * 100)
            : 0;

      items.push({
        ...(existing || {}),
        id: pid,
        name: existing?.name || sale.name || `Product #${pid}`,
        image: existing?.image || sale.image_url || null,
        base_price: basePrice,
        price: flashPrice,
        old: basePrice > flashPrice ? basePrice : 0,
        off,
        flash_sale_id: Number(sale.flash_sale_id),
        flash_stock: Number(sale.flash_stock) || 0,
        ends_at: sale.ends_at || null,
        sold_count: Number(existing?.sold_count) || 0,
      });
    }

    if (items.length > 0) return items.slice(0, 10);

    return enrichedProducts
      .filter((p) => hasDiscount(p))
      .slice(0, 7)
      .map((p) => ({
        ...p,
        off:
          p.base_price > p.price
            ? Math.round((1 - p.price / p.base_price) * 100)
            : 0,
      }));
  }, [enrichedProducts, flashSales, hasDiscount]);

  useEffect(() => {
    const nearestEnd = flashItems
      .map((item) => item.ends_at)
      .filter(Boolean)
      .map((d) => new Date(String(d).replace(" ", "T")).getTime())
      .filter((ms) => Number.isFinite(ms) && ms > Date.now())
      .sort((a, b) => a - b)[0];

    if (!nearestEnd) {
      setTimeLeft("");
      return undefined;
    }

    const tick = () => {
      const diff = Math.max(0, nearestEnd - Date.now());
      const hrs = String(Math.floor(diff / 3600000)).padStart(2, "0");
      const mins = String(Math.floor((diff % 3600000) / 60000)).padStart(
        2,
        "0",
      );
      const secs = String(Math.floor((diff % 60000) / 1000)).padStart(2, "0");
      setTimeLeft(`${hrs}:${mins}:${secs}`);
    };

    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [flashItems]);

  const discoverItems = enrichedProducts;

  const dailyPick = enrichedProducts[0] || null;
  const dailySold = Number(dailyPick?.sold_count) || 0;
  const dailyPrice = dailyPick ? dailyPick.price : 0;

  const searchResults = useMemo(() => {
    const filtered = enrichedProducts.filter((p) => {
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

    switch (searchSort) {
      case "price_asc":
        return [...filtered].sort((a, b) => a.price - b.price);
      case "price_desc":
        return [...filtered].sort((a, b) => b.price - a.price);
      case "newest":
        return [...filtered].sort(
          (a, b) => new Date(b.created_at) - new Date(a.created_at),
        );
      default:
        return filtered;
    }
  }, [enrichedProducts, onlyDiscounted, searchRegion, searchSort, hasDiscount]);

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
                    {timeLeft && (
                      <span
                        className="flash-timer"
                        style={{
                          marginLeft: 6,
                          padding: "2px 8px",
                          borderRadius: 6,
                          background: "var(--orange, #e18d17)",
                          color: "#fff",
                          fontSize: 12,
                          fontWeight: 700,
                        }}
                      >
                        {timeLeft}
                      </span>
                    )}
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