import { resolveMithiMediaUrl } from '../../api/mithiMediaUrl';
import { useState, useRef, useEffect } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { authApi, catalogApi, cartApi } from '../../api/auth';

// Images — Vite resolves these at build time
import logoImg      from '../../assets/shared/mithi-circlelogo.png';
import cartIcon     from '../../assets/shared/Cart.svg';
import wishlistIcon from '../../assets/shared/Wishlist.png';
import searchIcon   from '../../assets/shared/SearchButton.png';
import avatarImg    from '../../assets/shared/p.png';
import homeIcon     from '../../assets/shared/Home Stuff.png';
import techIcon     from '../../assets/shared/Tech Stuff.png';
import accIcon      from '../../assets/shared/Accessories.png';
import wellnessIcon from '../../assets/shared/Wellness.png';

const CATEGORIES = [
  { key: 'home',        label: 'Home',        icon: homeIcon },
  { key: 'electronics', label: 'Electronics', icon: techIcon },
  { key: 'jewelry',     label: 'Jewelry',     icon: accIcon },
  { key: 'wellness',    label: 'Wellness',    icon: wellnessIcon },
];

const peso = n => '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2 });

function iconForCategory(category) {
  const searchText = `${category.slug || category.key || ''} ${category.name || category.label || ''}`.toLowerCase();
  return CATEGORIES.find(item => searchText.includes(item.key) || searchText.includes(item.label.toLowerCase()))?.icon || accIcon;
}

function readStoredUser() {
  try {
    return JSON.parse(localStorage.getItem('mithi_user') || 'null');
  } catch {
    return null;
  }
}

function readStoredCategorySlugs() {
  try {
    const stored = localStorage.getItem('mithi_visible_categories');
    if (!stored) return null;
    const categories = JSON.parse(stored);
    return Array.isArray(categories) && categories.every(category => typeof category === 'string')
      ? categories
      : null;
  } catch (error) {
    console.error('Unable to load saved category preferences.', error);
    return null;
  }
}

export default function Navbar({ cartCount = 0, username }) {
  const [query,      setQuery]      = useState('');
  const [catOpen,    setCatOpen]    = useState(false);
  const [categories, setCategories] = useState([]);
  const [visibleCategorySlugs, setVisibleCategorySlugs] = useState(readStoredCategorySlugs);
  const [categoryEditMode, setCategoryEditMode] = useState(false);
  const [categoryPreferenceError, setCategoryPreferenceError] = useState('');
  const [user, setUser]             = useState(readStoredUser);
  const [liveCount, setLiveCount]   = useState(0);
  const [suggestions, setSuggestions]     = useState([]);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const navigate    = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const catRef      = useRef(null);
  const searchRef   = useRef(null);
  const headerRef   = useRef(null);
  const navRef      = useRef(null);

  const displayName = username || user?.name || 'Username';
  const term = query.trim();
  const showSuggest = suggestOpen && term.length >= 2;
  const count = cartCount > 0 ? cartCount : liveCount;
  const categoryItems = categories.length
    ? categories
    : CATEGORIES.map(({ key, label }) => ({ key, label, slug: key, name: label }));
  const visibleCategoryItems = visibleCategorySlugs === null
    ? categoryItems
    : categoryItems.filter(category => visibleCategorySlugs.includes(category.slug || category.key));
  const selectedCategory = searchParams.get('category') || '';
  const isHome = location.pathname === '/' || location.pathname === '/home';
  const isProfile = location.pathname === '/profile' || location.pathname === '/login';

  function openMobileCategories() {
    setMobileNavOpen(false);
    setCategoryEditMode(false);
    setCatOpen(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  useEffect(() => {
    if (!mobileNavOpen) return undefined;
    function closeOnEscape(event) {
      if (event.key === 'Escape') setMobileNavOpen(false);
    }
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [mobileNavOpen]);

  useEffect(() => {
    let cancelled = false;
    catalogApi.products({ per_page: 1 })
      .then(res => {
        if (!cancelled) setCategories(Array.isArray(res.categories) ? res.categories : []);
      })
      .catch(error => {
        if (!cancelled) console.error('Unable to load product categories.', error);
      });
    return () => { cancelled = true; };
  }, []);

  // The backend session is authoritative; local storage may contain an old display name.
  useEffect(() => {
    let cancelled = false;
    authApi.profile()
      .then(res => {
        if (cancelled || !res.user) return;
        const nextUser = {
          ...(readStoredUser() || {}),
          id: res.user.id,
          name: res.user.name,
          email: res.user.email,
          role: res.user.role,
          profile_image_url: res.user.profile_image_url || '',
        };
        try {
          localStorage.setItem('mithi_user', JSON.stringify(nextUser));
        } catch (error) {
          console.error('Unable to update the cached account details.', error);
        }
        setUser(nextUser);
      })
      .catch(error => {
        if (cancelled) return;
        if (error.status === 401) {
          setUser(null);
          try {
            localStorage.removeItem('mithi_user');
          } catch (storageError) {
            console.error('Unable to clear the expired account details.', storageError);
          }
          return;
        }
        console.error('Unable to verify the account shown in the navigation bar.', error);
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    function onProfileUpdate(event) {
      if (event.detail) setUser(current => ({ ...current, ...event.detail }));
    }
    window.addEventListener('mithi:profile', onProfileUpdate);
    return () => window.removeEventListener('mithi:profile', onProfileUpdate);
  }, []);

  // Close dropdowns on outside click
  useEffect(() => {
    function onOutside(e) {
      if (catRef.current && !catRef.current.contains(e.target)) {
        setCatOpen(false);
        setCategoryEditMode(false);
        setCategoryPreferenceError('');
      }
      if (searchRef.current && !searchRef.current.contains(e.target)) setSuggestOpen(false);
      if (
        mobileNavOpen
        && !headerRef.current?.contains(e.target)
        && !navRef.current?.contains(e.target)
      ) {
        setMobileNavOpen(false);
      }
    }
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [mobileNavOpen]);

  // Live product suggestions while typing (Shopee-style)
  useEffect(() => {
    if (term.length < 2) {
      setSuggestions([]);
      setSuggestLoading(false);
      return;
    }
    let cancelled = false;
    setSuggestLoading(true);
    const timer = setTimeout(() => {
      catalogApi.products({ q: term, per_page: 6 })
        .then(res => {
          if (cancelled) return;
          setSuggestions(res.data || []);
          setSuggestLoading(false);
        })
        .catch(() => {
          if (cancelled) return;
          setSuggestions([]);
          setSuggestLoading(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [term]);

  // Keep the cart badge in sync with the backend and with add/remove actions
  useEffect(() => {
    if (!user) return undefined;
    let cancelled = false;
    cartApi.get()
      .then(res => { if (!cancelled) setLiveCount(Number(res.data?.item_count) || 0); })
      .catch(() => { /* logged out or offline — badge stays as-is */ });
    function onCart(e) {
      if (typeof e.detail?.count === 'number') setLiveCount(e.detail.count);
    }
    window.addEventListener('mithi:cart', onCart);
    return () => {
      cancelled = true;
      window.removeEventListener('mithi:cart', onCart);
    };
  }, [user]);

  function goSearch(text) {
    const t = String(text || '').trim();
    if (!t) return;
    setSuggestOpen(false);
    setCatOpen(false);
    setMobileNavOpen(false);
    navigate(`/?q=${encodeURIComponent(t)}`);
  }

  function handleSearch(e) {
    e.preventDefault();
    goSearch(query);
  }

  function pickSuggestion(item) {
    setQuery(item.name);
    setSuggestOpen(false);
    setCatOpen(false);
    setMobileNavOpen(false);
    navigate('/product/' + encodeURIComponent(item.id));
  }

  function goCategory(category) {
    const slug = category.slug || category.key;
    if (!slug) return;
    setQuery('');
    setSuggestOpen(false);
    setCatOpen(false);
    setMobileNavOpen(false);
    setCategoryEditMode(false);
    navigate(`/home?category=${encodeURIComponent(slug)}`);
  }

  function toggleCategoryVisibility(slug) {
    const currentlyVisible = visibleCategorySlugs === null
      ? categoryItems.map(category => category.slug || category.key)
      : visibleCategorySlugs;
    const nextVisible = currentlyVisible.includes(slug)
      ? currentlyVisible.filter(categorySlug => categorySlug !== slug)
      : [...currentlyVisible, slug];
    try {
      localStorage.setItem('mithi_visible_categories', JSON.stringify(nextVisible));
      setVisibleCategorySlugs(nextVisible);
      setCategoryPreferenceError('');
    } catch (error) {
      console.error('Unable to save category preferences.', error);
      setCategoryPreferenceError('Could not save your category choices. Please try again.');
    }
  }

  return (
    <>
      {/* ── Top header ─────────────────────────────────────────────────── */}
      <header className="site-header" ref={headerRef}>
        {/* Brand */}
        <Link to="/home" className="brand" aria-label="Mithi home" onClick={() => setMobileNavOpen(false)}>
          <img src={logoImg} alt="" />
          <span>Mithi</span>
        </Link>

        {/* Search */}
        <form className="search" role="search" onSubmit={handleSearch} ref={searchRef}>
          <div className="cat-wrap" ref={catRef}>
            <button
              type="button"
              className={`category-btn${catOpen ? ' open' : ''}`}
              aria-haspopup="true"
              aria-expanded={catOpen}
              onClick={() => {
                if (catOpen) {
                  setCategoryEditMode(false);
                  setCategoryPreferenceError('');
                }
                setCatOpen(!catOpen);
              }}
            >
              {/* Grid icon */}
              <svg className="grid-ico" viewBox="0 0 16 16" aria-hidden="true">
                <g fill="currentColor">
                  {[3,8,13].flatMap(x => [3,8,13].map(y => (
                    <circle key={`${x}-${y}`} cx={x} cy={y} r="1.5" />
                  )))}
                </g>
              </svg>
              <span className="lbl">Categories</span>
              <span className="chev" aria-hidden="true">▾</span>
            </button>

            {/* Dropdown */}
            {catOpen && (
              <div className="cat-menu open">
                <div className="cat-pills">
                  {(categoryEditMode ? categoryItems : visibleCategoryItems).map(cat => {
                    const slug = cat.slug || cat.key;
                    const label = cat.name || cat.label;
                    const isVisible = visibleCategorySlugs === null || visibleCategorySlugs.includes(slug);
                    return (
                      <button
                        key={slug}
                        type="button"
                        className="cat-pill"
                        data-hidden={categoryEditMode && !isVisible}
                        aria-label={categoryEditMode
                          ? `${isVisible ? 'Hide' : 'Show'} ${label}`
                          : `Browse ${label}`}
                        aria-pressed={categoryEditMode ? isVisible : selectedCategory === slug}
                        title={categoryEditMode
                          ? `${isVisible ? 'Hide' : 'Show'} ${label}`
                          : label}
                        onClick={() => categoryEditMode
                          ? toggleCategoryVisibility(slug)
                          : goCategory(cat)}
                      >
                        <img className="cat-icon" src={iconForCategory(cat)} alt="" />
                      </button>
                    );
                  })}
                  {!categoryEditMode && visibleCategoryItems.length === 0 && (
                    <span className="cat-empty">No categories shown</span>
                  )}
                </div>
                <div className="cat-menu-actions">
                  <button
                    type="button"
                    className="cat-edit-btn"
                    aria-pressed={categoryEditMode}
                    onClick={() => {
                      setCategoryEditMode(mode => !mode);
                      setCategoryPreferenceError('');
                    }}
                  >
                    {categoryEditMode ? 'Done' : 'Edit'}
                  </button>
                </div>
                {categoryPreferenceError && (
                  <p className="cat-preference-error" role="alert">{categoryPreferenceError}</p>
                )}
              </div>
            )}
          </div>

          <div className="search-field">
            <input
              id="searchInput"
              type="search"
              placeholder="Search products"
              aria-label="Search products"
              autoComplete="off"
              value={query}
              onChange={e => { setQuery(e.target.value); setSuggestOpen(true); }}
              onFocus={() => setSuggestOpen(true)}
              onKeyDown={e => { if (e.key === 'Escape') setSuggestOpen(false); }}
            />
            <button type="submit" className="search-btn" aria-label="Search">
              <img src={searchIcon} alt="" />
            </button>

            {showSuggest && (
              <div className="search-suggest" role="listbox" aria-label="Product suggestions">
                {suggestLoading && suggestions.length === 0 && (
                  <div className="search-suggest-empty">Searching products…</div>
                )}
                {!suggestLoading && suggestions.length === 0 && (
                  <div className="search-suggest-empty">No products match “{term}”.</div>
                )}
                {suggestions.map(item => (
                  <button
                    key={item.id}
                    type="button"
                    className="search-suggest-item"
                    role="option"
                    aria-selected="false"
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => pickSuggestion(item)}
                  >
                    {resolveMithiMediaUrl(item.image)
                      ? <img src={resolveMithiMediaUrl(item.image)} alt="" loading="lazy" />
                      : <span className="search-suggest-fallback">{item.name.charAt(0)}</span>}
                    <span className="search-suggest-body">
                      <span className="search-suggest-name">{item.name}</span>
                      <span className="search-suggest-price">
                        {peso(item.sale_price && item.sale_price < item.base_price ? item.sale_price : item.base_price)}
                        {item.region ? <em> · {item.region}</em> : null}
                      </span>
                    </span>
                  </button>
                ))}
                <button
                  type="button"
                  className="search-suggest-all"
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => goSearch(query)}
                >
                  View all results for “{term}” ›
                </button>
              </div>
            )}
          </div>
        </form>

        {/* Actions */}
        <div className="header-actions">
          <button
            type="button"
            className="mobile-menu-toggle"
            aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-controls="main-site-nav"
            aria-expanded={mobileNavOpen}
            onClick={() => setMobileNavOpen(open => !open)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {mobileNavOpen
                ? <path d="M6 6l12 12M18 6L6 18" />
                : <path d="M4 6h16M4 12h16M4 18h16" />}
            </svg>
          </button>
          <button type="button" className="icon-btn" aria-label="Cart" onClick={() => { setMobileNavOpen(false); navigate('/cart'); }}>
            <img src={cartIcon} alt="" />
            {count > 0 && <span id="cartCount">{count}</span>}
          </button>
          <button type="button" className="icon-btn wish-btn" aria-label="Wishlist" onClick={() => { setMobileNavOpen(false); navigate('/wishlist'); }}>
            <img src={wishlistIcon} alt="" />
          </button>

          {user ? (
            <>
              <span className="username">{displayName}</span>
              <button type="button" className="avatar user-btn" aria-label="User account" onClick={() => { setMobileNavOpen(false); navigate('/profile'); }}>
                <img src={resolveMithiMediaUrl(user.profile_image_url) || avatarImg} alt="" />
              </button>
            </>
          ) : (
            <div className="auth-actions">
              <Link to="/login" className="auth-btn auth-login" onClick={() => setMobileNavOpen(false)}>Log In</Link>
              <Link to="/login?mode=signup" className="auth-btn auth-signup" onClick={() => setMobileNavOpen(false)}>Sign Up</Link>
            </div>
          )}
        </div>
      </header>

      {/* ── Sub-nav ─────────────────────────────────────────────────────── */}
      <nav
        id="main-site-nav"
        className={`main-nav${mobileNavOpen ? ' is-open' : ''}`}
        aria-label="Main"
        ref={navRef}
      >
        <button type="button" className="nav-item" onClick={() => { setMobileNavOpen(false); navigate('/regional-finds'); }}>
          Regional finds
        </button>
        <button type="button" className="nav-item" onClick={() => { setMobileNavOpen(false); navigate('/vouchers'); }}>
          Vouchers
        </button>
        <button type="button" className="nav-seller" onClick={() => { setMobileNavOpen(false); navigate(user ? '/profile' : '/login?mode=signup'); }}>
          <b>Sell Now!</b>
        </button>
      </nav>

      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        <Link to="/home" className={isHome ? 'active' : ''} aria-current={isHome ? 'page' : undefined}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z" />
          </svg>
          <span>Home</span>
        </Link>
        <button
          type="button"
          className={catOpen || selectedCategory ? 'active' : ''}
          aria-label="Browse categories"
          onClick={openMobileCategories}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="3" y="3" width="7" height="7" rx="1" />
            <rect x="14" y="3" width="7" height="7" rx="1" />
            <rect x="3" y="14" width="7" height="7" rx="1" />
            <rect x="14" y="14" width="7" height="7" rx="1" />
          </svg>
          <span>Categories</span>
        </button>
        <Link to="/cart" className={location.pathname === '/cart' ? 'active' : ''} aria-current={location.pathname === '/cart' ? 'page' : undefined}>
          <span className="mobile-nav-icon-wrap">
            <img src={cartIcon} alt="" />
            {count > 0 && <span className="mobile-nav-badge">{count}</span>}
          </span>
          <span>Cart</span>
        </Link>
        <Link to="/wishlist" className={location.pathname === '/wishlist' ? 'active' : ''} aria-current={location.pathname === '/wishlist' ? 'page' : undefined}>
          <img src={wishlistIcon} alt="" />
          <span>Wishlist</span>
        </Link>
        <Link to={user ? '/profile' : '/login'} className={isProfile ? 'active' : ''} aria-current={isProfile ? 'page' : undefined}>
          <img className="mobile-account-icon" src={resolveMithiMediaUrl(user?.profile_image_url) || avatarImg} alt="" />
          <span>Account</span>
        </Link>
      </nav>
    </>
  );
}
