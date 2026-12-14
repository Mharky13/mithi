import { useEffect, useRef, useState } from "react";
import L from "leaflet";

const LEAFLET_CSS_ID = "mithi-leaflet-css";
const LEAFLET_CSS_URL = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
const NOMINATIM_REVERSE_URL = "https://nominatim.openstreetmap.org/reverse";
const NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search";

function ensureLeafletCss() {
  if (typeof document === "undefined") return;
  if (document.getElementById(LEAFLET_CSS_ID)) return;
  const link = document.createElement("link");
  link.id = LEAFLET_CSS_ID;
  link.rel = "stylesheet";
  link.href = LEAFLET_CSS_URL;
  document.head.appendChild(link);
}

function formatReverseAddress(data, fallbackLabel = "") {
  if (!data || typeof data !== "object") {
    return {
      streetAddress: fallbackLabel,
      region: "",
      province: "",
      municipality: "",
      barangay: "",
      postcode: "",
    };
  }
  const addr = data.address || {};
  const streetParts = [
    addr.house_number,
    addr.road || addr.street || addr.pedestrian || addr.footway,
  ].filter(Boolean);

  const displaySegments =
    typeof data.display_name === "string"
      ? data.display_name
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

  const barangayFromDisplay =
    displaySegments.find((seg) => /\b(barangay|brgy\.?)\b/i.test(seg)) || "";

  const barangay =
    addr.suburb ||
    addr.neighbourhood ||
    addr.quarter ||
    addr.village ||
    addr.hamlet ||
    addr.city_district ||
    barangayFromDisplay ||
    "";

  const municipality = addr.city || addr.municipality || addr.town || "";

  const province = addr.province || addr.state_district || addr.county || "";

  const region = addr.region || addr.state || "";

  const postcode = addr.postcode || "";

  const streetAddress =
    streetParts.join(", ") ||
    (displaySegments.length > 0
      ? displaySegments.slice(0, 2).join(", ")
      : fallbackLabel);

  return {
    streetAddress,
    region,
    province,
    municipality,
    barangay,
    postcode,
  };
}

export default function LeafletPinPicker({
  coords,
  onChangeCoords,
  onAddressResolved,
  presets = [],
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const onChangeRef = useRef(onChangeCoords);
  const onAddressRef = useRef(onAddressResolved);
  const abortRef = useRef(null);
  const searchAbortRef = useRef(null);
  const lastSearchTimeRef = useRef(0);
  const focusZoomRef = useRef(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searchStatus, setSearchStatus] = useState("");

  onChangeRef.current = onChangeCoords;
  onAddressRef.current = onAddressResolved;

  const moveMapTo = (lat, lng, targetZoom = null) => {
    const map = mapRef.current;
    const marker = markerRef.current;
    if (!map || !marker) return;

    marker.setLatLng([lat, lng]);
    const nextZoom = typeof targetZoom === "number" ? targetZoom : map.getZoom();
    map.invalidateSize();
    map.setView([lat, lng], nextZoom, { animate: false });
    requestAnimationFrame(() => {
      map.invalidateSize();
    });
  };

  const reverseGeocode = async (lat, lng, fallbackLabel = "") => {
    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const url = `${NOMINATIM_REVERSE_URL}?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&addressdetails=1`;
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          Accept: "application/json",
        },
      });
      if (!res.ok) {
        if (fallbackLabel) {
          onAddressRef.current?.({
            streetAddress: fallbackLabel,
            region: "",
            province: "",
            municipality: "",
            barangay: "",
            postcode: "",
          });
        }
        return;
      }
      const json = await res.json();
      const parsed = formatReverseAddress(json, fallbackLabel);
      onAddressRef.current?.(parsed);
    } catch (err) {
      if (err?.name === "AbortError") return;
      if (fallbackLabel) {
        onAddressRef.current?.({
          streetAddress: fallbackLabel,
          region: "",
          province: "",
          municipality: "",
          barangay: "",
          postcode: "",
        });
      }
    }
  };

  const runSearch = async () => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchStatus("Type a place name first.");
      return;
    }

    const now = Date.now();
    const elapsed = now - lastSearchTimeRef.current;
    if (elapsed < 1000) {
      await new Promise((r) => setTimeout(r, 1000 - elapsed));
    }
    lastSearchTimeRef.current = Date.now();

    if (searchAbortRef.current) {
      searchAbortRef.current.abort();
    }
    const controller = new AbortController();
    searchAbortRef.current = controller;

    setSearching(true);
    setSearchStatus("");

    try {
      const url = `${NOMINATIM_SEARCH_URL}?format=jsonv2&addressdetails=1&countrycodes=ph&limit=6&q=${encodeURIComponent(q)}`;
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });

      if (!res.ok) {
        setSearchResults([]);
        setSearchStatus(
          res.status === 429 || res.status === 403
            ? `Search blocked or rate-limited by Nominatim (HTTP ${res.status}). Wait a moment and try again.`
            : `Search failed (HTTP ${res.status}).`,
        );
        return;
      }

      const list = await res.json();
      const results = Array.isArray(list) ? list : [];
      setSearchResults(results);
      if (results.length === 0) {
        setSearchStatus("No matching places found in the Philippines.");
      }
    } catch (err) {
      if (err?.name === "AbortError") return;
      setSearchResults([]);
      setSearchStatus(
        "Search request failed (network, CORS, or ad blocker). Check DevTools Console for details.",
      );
    } finally {
      setSearching(false);
    }
  };

  const handlePickSearchResult = (item) => {
    const lat = Number(Number(item.lat).toFixed(6));
    const lng = Number(Number(item.lon).toFixed(6));
    if (Number.isNaN(lat) || Number.isNaN(lng)) return;

    focusZoomRef.current = 17;
    moveMapTo(lat, lng, 17);
    onChangeRef.current?.({ lat, lng });

    const parsed = formatReverseAddress(item, item.display_name || searchQuery);
    if (!parsed.streetAddress && item.display_name) {
      parsed.streetAddress = item.display_name
        .split(",")
        .slice(0, 2)
        .join(",")
        .trim();
    }
    onAddressRef.current?.(parsed);
    setSearchResults([]);
    setSearchStatus("");
  };

  useEffect(() => {
    ensureLeafletCss();
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const initialLat = Number(coords?.lat ?? 15.145);
    const initialLng = Number(coords?.lng ?? 120.5887);

    const map = L.map(el, {
      center: [initialLat, initialLng],
      zoom: 14,
      scrollWheelZoom: false,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    }).addTo(map);

    const marker = L.circleMarker([initialLat, initialLng], {
      radius: 9,
      color: "#0f766e",
      weight: 3,
      fillColor: "#10b981",
      fillOpacity: 0.9,
    }).addTo(map);

    map.on("click", (e) => {
      const lat = Number(e.latlng.lat.toFixed(6));
      const lng = Number(e.latlng.lng.toFixed(6));
      marker.setLatLng([lat, lng]);
      onChangeRef.current?.({ lat, lng });
      reverseGeocode(lat, lng);
    });

    const resizeTimer = setTimeout(() => {
      map.invalidateSize();
    }, 100);

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize();
    });
    resizeObserver.observe(el);

    mapRef.current = map;
    markerRef.current = marker;

    return () => {
      clearTimeout(resizeTimer);
      resizeObserver.disconnect();
      if (abortRef.current) abortRef.current.abort();
      if (searchAbortRef.current) searchAbortRef.current.abort();
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!coords) return;
    const lat = Number(coords.lat);
    const lng = Number(coords.lng);
    if (Number.isNaN(lat) || Number.isNaN(lng)) return;

    const customZoom = focusZoomRef.current;
    focusZoomRef.current = null;
    moveMapTo(lat, lng, customZoom);
  }, [coords?.lat, coords?.lng]);

  const handlePresetClick = (preset) => {
    const nextCoords = { lat: preset.lat, lng: preset.lng };
    focusZoomRef.current = 14;
    moveMapTo(preset.lat, preset.lng, 14);
    onChangeRef.current?.(nextCoords);
    reverseGeocode(preset.lat, preset.lng, preset.label);
  };

  return (
    <div
      className="mt-6"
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
        <strong>Map pin selector (Leaflet)</strong>
        <span style={{ fontSize: 12, color: "var(--muted-foreground)" }}>
          Lat: {Number(coords.lat).toFixed(4)} · Lng:{" "}
          {Number(coords.lng).toFixed(4)}
        </span>
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
        <input
          className="control"
          type="text"
          placeholder="Search street, barangay, city, or landmark..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              runSearch();
            }
          }}
        />
        <button
          type="button"
          className="btn-outline"
          style={{ whiteSpace: "nowrap", padding: "0 14px" }}
          onClick={runSearch}
          disabled={searching}
        >
          {searching ? "Searching…" : "Search"}
        </button>
      </div>

      {searchStatus && (
        <p
          role="status"
          style={{ fontSize: 12, color: "#b45309", marginBottom: 8 }}
        >
          {searchStatus}
        </p>
      )}

      {searchResults.length > 0 && (
        <ul
          style={{
            listStyle: "none",
            margin: "0 0 10px 0",
            padding: 6,
            borderRadius: 8,
            border: "1px solid var(--border, #e5e7eb)",
            background: "#fff",
            maxHeight: 160,
            overflowY: "auto",
          }}
        >
          {searchResults.map((item, idx) => (
            <li key={item.place_id || idx}>
              <button
                type="button"
                onClick={() => handlePickSearchResult(item)}
                style={{
                  width: "100%",
                  textAlign: "left",
                  padding: "6px 8px",
                  fontSize: 12,
                  background: "transparent",
                  border: "none",
                  borderRadius: 6,
                  cursor: "pointer",
                }}
              >
                {item.display_name}
              </button>
            </li>
          ))}
        </ul>
      )}

      {presets.length > 0 && (
        <div
          style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}
        >
          {presets.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className="btn-outline"
              style={{ padding: "6px 10px", fontSize: 12 }}
              onClick={() => handlePresetClick(preset)}
            >
              {preset.label}
            </button>
          ))}
        </div>
      )}

      <div
        ref={containerRef}
        aria-label="Interactive Leaflet map pin selector"
        style={{
          height: 220,
          width: "100%",
          borderRadius: 10,
          overflow: "hidden",
          border: "1px solid #cbd5e1",
          zIndex: 1,
        }}
      />
      <p className="field-note" style={{ marginTop: 6 }}>
        Search a place, click the map, or pick a preset to auto-fill address,
        region, province, municipality, and barangay.
      </p>
    </div>
  );
}