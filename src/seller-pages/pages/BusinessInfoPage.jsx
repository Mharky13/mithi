import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import OnboardingShell from "../components/OnboardingShell";
import Icon from "../components/Icon";
import LeafletPinPicker from "../components/LeafletPinPicker";
import {
  applyErrors as formsApplyErrors,
  fillSelect,
  bindPhone,
  bindDigits,
  bindUpload,
  showBanner,
  focusBanner,
} from "../hooks/useForms";
import {
  REGIONS,
  getProvinces as getFallbackProvinces,
  getCities as getFallbackCities,
  getCity as getFallbackCity,
  formatTin,
  escapeHtml,
} from "../hooks/sellerData";
import {
  fetchPsgcRegions,
  fetchPsgcProvinces,
  fetchPsgcCitiesMunicipalities,
  fetchPsgcBarangays,
} from "../hooks/psgcLocations";

const DOCUMENT_TYPES = [
  "DTI Certificate of Business Name Registration",
  "Mayor's / Business Permit",
  "Barangay Business Clearance",
];
const ID_TYPES = [
  "Philippine National ID",
  "Passport",
  "Driver's License",
  "UMID",
  "PRC ID",
  "Postal ID",
];
const SUFFIXES = ["Jr.", "Sr.", "II", "III", "IV"];
const MAP_PRESETS = [
  { label: "Angeles City, Pampanga", lat: 15.145, lng: 120.5887 },
  { label: "San Fernando, Pampanga", lat: 15.0285, lng: 120.6898 },
  { label: "Metro Manila", lat: 14.5995, lng: 120.9842 },
  { label: "Cebu City", lat: 10.3157, lng: 123.8854 },
];
const GROUPS = [
  {
    label: "Entity details",
    keys: [
      "businessName",
      "region",
      "province",
      "city",
      "barangay",
      "address",
      "zip",
    ],
  },
  { label: "Documents", keys: ["docType", "idType", "primaryDoc", "idFront"] },
  { label: "Contact & tax", keys: ["email", "phone", "tin"] },
  { label: "Agreement", keys: ["agree"] },
];
const UPLOAD_IDS = ["primaryDoc", "idFront", "birCert", "birSeal"];

const VERIFICATION_STORAGE_KEY = "mithi_seller_verification";
const DEFAULT_BACKEND_URL = "https://mithi-kgae.onrender.com";
const API_BASE = (
  (import.meta.env.VITE_API_BASE_URL || "").trim() || DEFAULT_BACKEND_URL
).replace(/\/+$/, "");
const SELLER_APPLICATION_ENDPOINT = `${API_BASE}/Seller/seller_application.php?action=submit`;

const REGION_ALIASES = {
  "metro manila": ["ncr", "national capital region"],
  "central luzon": ["region iii", "region 3"],
  calabarzon: ["region iv a", "region 4a"],
  mimaropa: ["region iv b", "region 4b"],
  "ilocos region": ["region i", "region 1"],
  "cagayan valley": ["region ii", "region 2"],
  "bicol region": ["region v", "region 5"],
  "western visayas": ["region vi", "region 6"],
  "central visayas": ["region vii", "region 7"],
  "eastern visayas": ["region viii", "region 8"],
  "zamboanga peninsula": ["region ix", "region 9"],
  "northern mindanao": ["region x", "region 10"],
  "davao region": ["region xi", "region 11"],
  soccsksargen: ["region xii", "region 12"],
  caraga: ["region xiii", "region 13"],
  "cordillera administrative region": ["car"],
  "bangsamoro autonomous region in muslim mindanao": ["barmm", "armm"],
};

function normalizePlaceName(val) {
  return String(val || "")
    .toLowerCase()
    .replace(
      /\b(city of|municipality of|province of|barangay|brgy\.?|region\s+[ivx0-9]+\s*[-–—()]?\s*|ncr\s*[-–—()]?\s*)\b/gi,
      "",
    )
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function looksLikeRegionOnly(val) {
  const norm = normalizePlaceName(val);
  if (!norm) return false;
  if (REGION_ALIASES[norm]) return true;
  return Object.entries(REGION_ALIASES).some(([k, aliases]) =>
    [k, ...aliases].some((term) => norm === term || norm.includes(term)),
  );
}

function findBestOption(options, rawValue) {
  const list = Array.isArray(options) ? options : [];
  const raw = String(rawValue || "").trim();
  if (!raw || list.length === 0) return "";

  const exact = list.find(
    (opt) => String(opt).toLowerCase() === raw.toLowerCase(),
  );
  if (exact) return exact;

  const normTarget = normalizePlaceName(raw);
  if (!normTarget) return "";

  for (const opt of list) {
    const normOpt = normalizePlaceName(opt);
    if (!normOpt) continue;
    if (normOpt === normTarget) return opt;

    const aliases = REGION_ALIASES[normOpt] || REGION_ALIASES[normTarget] || [];
    if (aliases.some((a) => normOpt.includes(a) || normTarget.includes(a))) {
      return opt;
    }
  }

  if (normTarget.length >= 4) {
    for (const opt of list) {
      const normOpt = normalizePlaceName(opt);
      if (!normOpt || normOpt.length < 4) continue;
      if (normOpt.includes(normTarget) || normTarget.includes(normOpt)) {
        return opt;
      }
    }
  }

  return "";
}

function setSelectOptionMatching(selectEl, desiredValue) {
  if (!selectEl) return "";
  const cleanDesired = String(desiredValue || "").trim();
  if (!cleanDesired) {
    selectEl.value = "";
    return "";
  }

  const options = Array.from(selectEl.options || []);
  const byExact = options.find(
    (o) =>
      String(o.value).toLowerCase() === cleanDesired.toLowerCase() ||
      String(o.textContent || "").trim().toLowerCase() ===
        cleanDesired.toLowerCase(),
  );
  if (byExact) {
    selectEl.value = byExact.value;
    return selectEl.value;
  }

  const normDesired = normalizePlaceName(cleanDesired);
  const byNorm = options.find((o) => {
    const vNorm = normalizePlaceName(o.value);
    const tNorm = normalizePlaceName(o.textContent);
    return (
      (vNorm && vNorm === normDesired) || (tNorm && tNorm === normDesired)
    );
  });
  if (byNorm) {
    selectEl.value = byNorm.value;
    return selectEl.value;
  }

  const extraOpt = document.createElement("option");
  extraOpt.value = cleanDesired;
  extraOpt.textContent = cleanDesired;
  selectEl.insertBefore(extraOpt, options[1] || null);
  selectEl.value = cleanDesired;
  return selectEl.value;
}

function applySelectValue(selectEl, options, placeholder, desiredValue) {
  if (!selectEl) return "";
  const list = Array.isArray(options) ? [...options] : [];
  fillSelect(selectEl, list, placeholder);
  return setSelectOptionMatching(selectEl, desiredValue);
}

function readAuthToken() {
  const keys = [
    "mithi_token",
    "mithi_auth_token",
    "auth_token",
    "token",
    "access_token",
  ];
  for (const key of keys) {
    try {
      const val =
        localStorage.getItem(key) || sessionStorage.getItem(key) || "";
      if (val.trim()) return val.trim().replace(/^Bearer\s+/i, "");
    } catch {
      /* ignore storage errors */
    }
  }
  return "";
}

function saveVerificationState(status, message = "", extra = {}) {
  try {
    const isApproved = status === "approved";
    const isTrialActive = Boolean(extra.isTrialActive);
    const hasSellerAccess =
      typeof extra.hasSellerAccess === "boolean"
        ? extra.hasSellerAccess
        : isApproved || isTrialActive;

    localStorage.setItem(
      VERIFICATION_STORAGE_KEY,
      JSON.stringify({
        status,
        isApproved,
        hasSellerAccess,
        isTrialActive,
        trialEndsAt: extra.trialEndsAt || null,
        message,
        ...extra,
        updatedAt: new Date().toISOString(),
      }),
    );
  } catch {
    /* ignore storage errors */
  }
}

const $ = (id) => document.getElementById(id);

export default function BusinessInfoPage() {
  const navigate = useNavigate();
  const formRef = useRef(null);
  const bannerRef = useRef(null);
  const detailsRef = useRef(null);
  const footerNoteRef = useRef(null);
  const agreeRef = useRef(null);
  const uploadsRef = useRef({});
  const submittedRef = useRef(false);
  const applyLocationRef = useRef(null);

  const [coords, setCoords] = useState({ lat: 15.145, lng: 120.5887 });
  const coordsRef = useRef(coords);
  coordsRef.current = coords;

  const [branches, setBranches] = useState([]);
  const branchesRef = useRef(branches);
  branchesRef.current = branches;

  const [newBranch, setNewBranch] = useState({
    branch_name: "",
    street_address: "",
  });

  const handleAddBranch = () => {
    const name = newBranch.branch_name.trim();
    const street = newBranch.street_address.trim();
    if (!name && !street) return;
    setBranches((prev) => [
      ...prev,
      {
        branch_name: name || `Branch #${prev.length + 1}`,
        street_address: street || ($("address")?.value || "").trim(),
        latitude: coordsRef.current.lat,
        longitude: coordsRef.current.lng,
      },
    ]);
    setNewBranch({ branch_name: "", street_address: "" });
  };

  const handleRemoveBranch = (idx) => {
    setBranches((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleAddressResolved = (resolved) => {
    if (!resolved) return;

    const rawProvince = resolved.province || resolved.county || "";
    const safeProvince = looksLikeRegionOnly(rawProvince) ? "" : rawProvince;

    applyLocationRef.current?.({
      region: resolved.region || resolved.state || rawProvince,
      province: safeProvince,
      municipality: resolved.municipality,
      barangay: resolved.barangay,
    });

    const addressEl = $("address");
    if (addressEl && resolved.streetAddress) {
      addressEl.value = resolved.streetAddress;
      addressEl.dispatchEvent(new Event("input", { bubbles: true }));
    }

    const zipEl = $("zip");
    const digitsOnly = String(resolved.postcode || "")
      .replace(/\D/g, "")
      .slice(0, 4);
    if (zipEl && digitsOnly.length === 4) {
      zipEl.value = digitsOnly;
      zipEl.dispatchEvent(new Event("input", { bubbles: true }));
    }
  };

  useEffect(() => {
    const form = formRef.current;
    const banner = bannerRef.current;
    const details = detailsRef.current;
    const footerNote = footerNoteRef.current;
    const agree = agreeRef.current;

    let locationSeq = 0;
    let psgcRegionsList = [];
    let psgcProvincesList = [];
    let psgcCitiesList = [];
    let psgcBarangaysList = [];

    const getRegionNames = () => {
      const liveNames = psgcRegionsList.map((r) => r.name);
      const fallbackNames = REGIONS.map((r) => r.name);
      return Array.from(new Set([...liveNames, ...fallbackNames]));
    };

    const getProvinceEntries = (regionName) => {
      if (!regionName) return [];
      const fromPsgc = psgcProvincesList.map((p) => ({
        name: p.name,
        raw: p,
      }));
      if (fromPsgc.length > 0) return fromPsgc;

      const exactFallback = getFallbackProvinces(regionName) || [];
      if (exactFallback.length > 0) {
        return exactFallback.map((p) => ({ name: p.name, raw: p }));
      }

      const matchedFallbackRegion = REGIONS.find(
        (r) => findBestOption([r.name], regionName) !== "",
      );
      if (matchedFallbackRegion) {
        return (getFallbackProvinces(matchedFallbackRegion.name) || []).map(
          (p) => ({ name: p.name, raw: p }),
        );
      }
      return [];
    };

    const getCityEntries = (regionName, provinceName) => {
      if (!regionName || !provinceName) return [];
      const fromPsgc = psgcCitiesList.map((c) => ({
        name: c.name,
        postal: c.postal || "",
        raw: c,
      }));
      if (fromPsgc.length > 0) return fromPsgc;

      const exactCities = getFallbackCities(regionName, provinceName) || [];
      if (exactCities.length > 0) {
        return exactCities.map((c) => ({
          name: c.name,
          postal: c.postal || "",
          barangays: c.barangays || [],
          raw: c,
        }));
      }

      for (const r of REGIONS) {
        for (const p of getFallbackProvinces(r.name) || []) {
          if (findBestOption([p.name], provinceName) !== "") {
            return (getFallbackCities(r.name, p.name) || []).map((c) => ({
              name: c.name,
              postal: c.postal || "",
              barangays: c.barangays || [],
              raw: c,
            }));
          }
        }
      }
      return [];
    };

    const getBarangayList = (regionName, provinceName, cityName) => {
      if (!cityName) return [];
      if (psgcBarangaysList.length > 0) return psgcBarangaysList;
      const fallbackCityObj = getFallbackCity(regionName, provinceName, cityName);
      return fallbackCityObj?.barangays || [];
    };

    const later = () => {
      const checked = form?.querySelector('input[name="timing"]:checked');
      return checked ? checked.value === "later" : true;
    };

    fillSelect($("suffix"), SUFFIXES, "Select suffix");
    fillSelect($("docType"), DOCUMENT_TYPES, "Select document type");
    fillSelect($("idType"), ID_TYPES, "Select government ID type");

    const next = {};
    UPLOAD_IDS.forEach((id) => {
      next[id] = bindUpload(id, () => {
        if (submittedRef.current) render();
      });
    });
    uploadsRef.current = next;

    bindPhone($("phone"));
    bindDigits($("zip"), 4);
    const tinEl = $("tin");
    if (tinEl) {
      tinEl.addEventListener("input", (e) => {
        e.target.value = formatTin(e.target.value);
      });
    }

    const validate = () => {
      const e = {};
      if (later()) return e;

      const businessName = ($("businessName")?.value || "").trim();
      const address = ($("address")?.value || "").trim();
      const docType = ($("docType")?.value || "").trim();
      const idType = ($("idType")?.value || "").trim();
      const email = ($("email")?.value || "").trim();
      const phone = ($("phone")?.value || "").trim();
      const tin = ($("tin")?.value || "").trim();

      if (!businessName) e.businessName = "Enter your business or trade name.";
      if (!address) e.address = "Enter your registered business address.";
      if (!docType) e.docType = "Select a business document type.";
      if (!idType) e.idType = "Select a government ID type.";
      if (!$("primaryDoc")?.files?.length) {
        e.primaryDoc = "Upload your business document for verification.";
      }
      if (!$("idFront")?.files?.length) {
        e.idFront = "Upload your government ID for verification.";
      }
      if (!email) e.email = "Enter your business email.";
      if (!phone) e.phone = "Enter your business phone number.";
      if (!tin) e.tin = "Enter your TIN.";
      if (!agree?.checked) {
        e.agree = "Confirm your details and policy agreement to submit.";
      }

      return e;
    };

    const syncLocation = () => {
      const regionEl = $("region");
      const provinceEl = $("province");
      const cityEl = $("city");
      const barangayEl = $("barangay");

      const currentRegion = regionEl?.value || "";
      const currentProvince = provinceEl?.value || "";
      const currentCity = cityEl?.value || "";
      const currentBarangay = barangayEl?.value || "";

      const activeRegion = applySelectValue(
        regionEl,
        getRegionNames(),
        "Select region",
        currentRegion,
      );

      const provinceNames = getProvinceEntries(activeRegion).map((p) => p.name);
      if (provinceEl) provinceEl.disabled = !activeRegion && !currentProvince;
      const activeProvince = applySelectValue(
        provinceEl,
        provinceNames,
        "Select province",
        currentProvince,
      );

      const cityNames = getCityEntries(activeRegion, activeProvince).map(
        (c) => c.name,
      );
      if (cityEl) cityEl.disabled = !activeProvince && !currentCity;
      const activeCity = applySelectValue(
        cityEl,
        cityNames,
        "Select municipality",
        currentCity,
      );

      const barangayNames = getBarangayList(
        activeRegion,
        activeProvince,
        activeCity,
      );
      if (barangayEl) {
        barangayEl.disabled = !activeCity && !currentBarangay;
      }
      applySelectValue(
        barangayEl,
        barangayNames,
        "Select barangay",
        currentBarangay,
      );
    };

    const loadRegionsInitial = async () => {
      const seq = ++locationSeq;
      const liveRegions = await fetchPsgcRegions();
      if (seq !== locationSeq) return;
      if (liveRegions.length > 0) {
        psgcRegionsList = liveRegions;
      }
      syncLocation();
    };

    const loadProvincesForRegion = async (regionName, preferredProvince = "") => {
      const seq = ++locationSeq;
      psgcProvincesList = [];
      psgcCitiesList = [];
      psgcBarangaysList = [];

      const regObj = psgcRegionsList.find(
        (r) =>
          String(r.name).toLowerCase() === String(regionName).toLowerCase() ||
          findBestOption([r.name], regionName) !== "",
      );

      if (regObj?.code) {
        const fetchedProvs = await fetchPsgcProvinces(regObj.code, regObj.name);
        if (seq !== locationSeq) return "";
        psgcProvincesList = fetchedProvs;
      }

      const provinceEl = $("province");
      const provNames = getProvinceEntries(regionName).map((p) => p.name);
      const matchedProv =
        findBestOption(provNames, preferredProvince) || preferredProvince || "";

      if (provinceEl) provinceEl.disabled = !regionName && !matchedProv;
      const activeProv = applySelectValue(
        provinceEl,
        provNames,
        "Select province",
        matchedProv,
      );

      applySelectValue($("city"), [], "Select municipality", "");
      if ($("city")) $("city").disabled = !activeProv;
      applySelectValue($("barangay"), [], "Select barangay", "");
      if ($("barangay")) $("barangay").disabled = true;

      return activeProv;
    };

    const loadCitiesForProvince = async (
      regionName,
      provinceName,
      preferredCity = "",
    ) => {
      const seq = ++locationSeq;
      psgcCitiesList = [];
      psgcBarangaysList = [];

      const regObj = psgcRegionsList.find(
        (r) =>
          String(r.name).toLowerCase() === String(regionName).toLowerCase() ||
          findBestOption([r.name], regionName) !== "",
      );
      const provEntry = getProvinceEntries(regionName).find(
        (p) =>
          String(p.name).toLowerCase() === String(provinceName).toLowerCase() ||
          findBestOption([p.name], provinceName) !== "",
      );

      if (provEntry?.raw?.code) {
        const fetchedCities = await fetchPsgcCitiesMunicipalities(
          provEntry.raw,
          regObj?.code || "",
        );
        if (seq !== locationSeq) return "";
        psgcCitiesList = fetchedCities;
      }

      const cityEl = $("city");
      const cityNames = getCityEntries(regionName, provinceName).map(
        (c) => c.name,
      );
      const matchedCity =
        findBestOption(cityNames, preferredCity) || preferredCity || "";

      if (cityEl) cityEl.disabled = !provinceName && !matchedCity;
      const activeCity = applySelectValue(
        cityEl,
        cityNames,
        "Select municipality",
        matchedCity,
      );

      applySelectValue($("barangay"), [], "Select barangay", "");
      if ($("barangay")) $("barangay").disabled = !activeCity;

      return activeCity;
    };

    const loadBarangaysForCity = async (
      regionName,
      provinceName,
      cityName,
      preferredBarangay = "",
    ) => {
      const seq = ++locationSeq;
      psgcBarangaysList = [];

      const cityEntry = getCityEntries(regionName, provinceName).find(
        (c) =>
          String(c.name).toLowerCase() === String(cityName).toLowerCase() ||
          findBestOption([c.name], cityName) !== "",
      );

      if (cityEntry?.raw?.code) {
        const fetchedBrgys = await fetchPsgcBarangays(cityEntry.raw.code);
        if (seq !== locationSeq) return "";
        psgcBarangaysList = fetchedBrgys;
      }

      const barangayEl = $("barangay");
      const brgyNames = getBarangayList(regionName, provinceName, cityName);
      const cleanBrgy = String(preferredBarangay || "").trim();
      const matchedBrgy = findBestOption(brgyNames, cleanBrgy) || cleanBrgy;

      if (barangayEl) barangayEl.disabled = !cityName && !matchedBrgy;
      const activeBrgy = applySelectValue(
        barangayEl,
        brgyNames,
        "Select barangay",
        matchedBrgy,
      );

      const zipEl = $("zip");
      if (zipEl && !zipEl.value && cityEntry?.postal) {
        const digits = String(cityEntry.postal).replace(/\D/g, "").slice(0, 4);
        if (digits.length === 4) zipEl.value = digits;
      }

      return activeBrgy;
    };

    applyLocationRef.current = async ({
      region,
      province,
      municipality,
      barangay,
    }) => {
      const regionEl = $("region");
      if (!regionEl) return;

      if (psgcRegionsList.length === 0) {
        const fetched = await fetchPsgcRegions();
        if (fetched.length > 0) psgcRegionsList = fetched;
      }

      const regionNames = getRegionNames();
      let matchedRegion = findBestOption(regionNames, region) || "";

      let inferredRegion = "";
      let inferredProvince = "";
      if (municipality) {
        for (const r of REGIONS) {
          for (const p of getFallbackProvinces(r.name) || []) {
            const foundCity = findBestOption(
              (getFallbackCities(r.name, p.name) || []).map((c) => c.name),
              municipality,
            );
            if (foundCity) {
              inferredRegion = findBestOption(regionNames, r.name) || r.name;
              inferredProvince = p.name;
              break;
            }
          }
          if (inferredProvince) break;
        }
      }

      if (!matchedRegion && inferredRegion) {
        matchedRegion = inferredRegion;
      }

      const activeRegion = applySelectValue(
        regionEl,
        regionNames,
        "Select region",
        matchedRegion,
      );

      const cleanInputProvince = looksLikeRegionOnly(province) ? "" : province;
      const candidateProvince = cleanInputProvince || inferredProvince || "";

      let activeProvince = await loadProvincesForRegion(
        activeRegion,
        candidateProvince,
      );

      if (!activeProvince && inferredProvince) {
        const provNames = getProvinceEntries(activeRegion).map((p) => p.name);
        const bestFallbackProv = findBestOption(provNames, inferredProvince);
        if (bestFallbackProv) {
          if ($("province")) $("province").disabled = false;
          activeProvince = applySelectValue(
            $("province"),
            provNames,
            "Select province",
            bestFallbackProv,
          );
          if ($("city")) $("city").disabled = !activeProvince;
        }
      }

      const activeCity = await loadCitiesForProvince(
        activeRegion,
        activeProvince,
        municipality,
      );
      await loadBarangaysForCity(
        activeRegion,
        activeProvince,
        activeCity,
        barangay,
      );

      if (submittedRef.current) render();
    };

    syncLocation();
    loadRegionsInitial();

    const errsAgree = (errs) => Boolean(errs.agree);

    const render = (force = false) => {
      if (details) details.hidden = later();
      const errors = force || submittedRef.current ? validate() : {};
      const count = Object.keys(errors).length;
      const shown = { ...errors };
      if (!later()) {
        Object.keys(uploadsRef.current).forEach((id) => {
          const local = uploadsRef.current[id]?.getLocalError();
          if (local) shown[id] = local;
        });
      }
      formsApplyErrors(form, shown);
      if (errsAgree(errors)) {
        agree?.setAttribute("aria-invalid", "true");
        agree?.setAttribute("aria-describedby", "agree-error");
      } else {
        agree?.removeAttribute("aria-invalid");
        agree?.removeAttribute("aria-describedby");
      }
      if (count > 0) {
        const breakdown = GROUPS.map((g) => ({
          label: g.label,
          count: g.keys.filter((k) => errors[k]).length,
        }))
          .filter((g) => g.count > 0)
          .map((g) => `${g.label} (${g.count})`)
          .join(" · ");
        if (banner) {
          showBanner(
            banner,
            `Review ${count} item${count === 1 ? "" : "s"} before submitting`,
            `<p>Complete the highlighted fields, uploads and policy agreement below.</p><p class="banner-breakdown">${escapeHtml(breakdown)}</p>`,
          );
        }
        if (footerNote) {
          footerNote.textContent =
            "Resolve the highlighted items before submitting.";
        }
      } else {
        if (banner) banner.hidden = true;
        if (footerNote) {
          footerNote.textContent = "Review your information before you submit.";
        }
      }
      return errors;
    };

    const bindLocation = () => {
      const regionEl = $("region");
      const provinceEl = $("province");
      const cityEl = $("city");
      if (regionEl) {
        regionEl.addEventListener("change", async () => {
          await loadProvincesForRegion(regionEl.value, "");
          if (submittedRef.current) render();
        });
      }
      if (provinceEl) {
        provinceEl.addEventListener("change", async () => {
          await loadCitiesForProvince(
            $("region")?.value || "",
            provinceEl.value,
            "",
          );
          if (submittedRef.current) render();
        });
      }
      if (cityEl) {
        cityEl.addEventListener("change", async () => {
          const rVal = $("region")?.value || "";
          const pVal = $("province")?.value || "";
          const cVal = cityEl.value;
          await loadBarangaysForCity(rVal, pVal, cVal, "");
          const cityEntry = getCityEntries(rVal, pVal).find(
            (c) => c.name === cVal,
          );
          if (cityEntry?.postal && $("zip")) {
            const digits = String(cityEntry.postal).replace(/\D/g, "").slice(0, 4);
            if (digits.length === 4) $("zip").value = digits;
          }
          if (submittedRef.current) render();
        });
      }
    };
    bindLocation();

    const handleSubmit = async (e) => {
      e.preventDefault();
      submittedRef.current = true;
      if (Object.keys(render(true)).length > 0) {
        if (banner) focusBanner(banner);
        return;
      }

      const choseLater = later();
      const formData = new FormData();
      formData.append("action", "submit");
      formData.append(
        "submission_mode",
        choseLater ? "submit_later" : "submit_now",
      );

      const fullAddress = [
        ($("address")?.value || "").trim(),
        ($("barangay")?.value || "").trim(),
        ($("city")?.value || "").trim(),
        ($("province")?.value || "").trim(),
        ($("region")?.value || "").trim(),
        ($("zip")?.value || "").trim(),
      ]
        .filter(Boolean)
        .join(", ");

      const registeredName = [
        ($("firstName")?.value || "").trim(),
        ($("middleName")?.value || "").trim(),
        ($("lastName")?.value || "").trim(),
        ($("suffix")?.value || "").trim(),
      ]
        .filter(Boolean)
        .join(" ");

      const shopDraft = (() => {
        try {
          return JSON.parse(
            localStorage.getItem("mithi_seller_shop_draft") || "{}",
          );
        } catch {
          return {};
        }
      })();

      const storeName =
        ($("businessName")?.value || "").trim() ||
        (shopDraft.shopName || "").trim();

      formData.append("store_name", storeName);
      formData.append("tax_id", ($("tin")?.value || "").trim());
      formData.append("address", fullAddress);
      formData.append(
        "seller_type",
        form?.querySelector('input[name="sellerType"]:checked')?.value || "sole",
      );
      formData.append("doc_type", ($("docType")?.value || "").trim());
      formData.append("id_type", ($("idType")?.value || "").trim());
      formData.append("registered_name", registeredName);
      formData.append("region", ($("region")?.value || "").trim());
      formData.append("province", ($("province")?.value || "").trim());
      formData.append("municipality", ($("city")?.value || "").trim());
      formData.append("barangay", ($("barangay")?.value || "").trim());
      formData.append("zip_code", ($("zip")?.value || "").trim());
      formData.append("latitude", String(coordsRef.current.lat));
      formData.append("longitude", String(coordsRef.current.lng));
      formData.append("branches", JSON.stringify(branchesRef.current));
      formData.append("business_email", ($("email")?.value || "").trim());
      formData.append("business_phone", ($("phone")?.value || "").trim());
      formData.append(
        "vat_status",
        form?.querySelector('input[name="vat"]:checked')?.value || "non-vat",
      );
      formData.append(
        "sworn_declaration",
        form?.querySelector('input[name="sworn"]:checked')?.value || "no",
      );

      if (!choseLater) {
        const primaryDocFile = $("primaryDoc")?.files?.[0];
        const idFrontFile = $("idFront")?.files?.[0];
        if (primaryDocFile) formData.append("business_permit", primaryDocFile);
        if (idFrontFile) formData.append("government_id", idFrontFile);
      }

      const token = readAuthToken();
      const headers = token ? { Authorization: `Bearer ${token}` } : {};

      try {
        const res = await fetch(SELLER_APPLICATION_ENDPOINT, {
          method: "POST",
          body: formData,
          headers,
          credentials: "include",
        });
        const rawText = await res.text();
        let data = null;
        try {
          data = rawText ? JSON.parse(rawText) : null;
        } catch {
          data = null;
        }

        if (!res.ok || !data || !data.applicationId) {
          const fallbackMsg =
            data?.message ||
            "Backend did not save the application. Check VITE_API_BASE_URL on Render.";
          if (banner) {
            showBanner(
              banner,
              `Submission failed (${res.status})`,
              `<p>${escapeHtml(fallbackMsg)}</p>`,
            );
            focusBanner(banner);
          }
          return;
        }

        const trialDays = Number(data.trialDaysRemaining ?? 3);
        const trialEndsAt = data.trialEndsAt || null;
        const isTrialActive =
          typeof data.isTrialActive === "boolean" ? data.isTrialActive : true;
        const hasSellerAccess =
          typeof data.hasSellerAccess === "boolean"
            ? data.hasSellerAccess
            : isTrialActive;

        const nextStatus = choseLater ? "deferred" : "pending";
        saveVerificationState(
          nextStatus,
          `3-day seller trial active (${trialDays} day${trialDays === 1 ? "" : "s"} left) while documentation is verified by admin. Unresponsive or non-cooperative sellers may be blocked or banned.`,
          {
            applicationId: data.applicationId,
            hasSellerAccess,
            isTrialActive,
            trialEndsAt,
            branches: branchesRef.current,
            coordinates: coordsRef.current,
          },
        );

        navigate("/seller/dashboard", {
          state: {
            verificationStatus: nextStatus,
            isApprovedSeller: false,
            hasSellerAccess,
            isTrialActive,
            trialEndsAt,
            applicationId: data.applicationId,
            justSubmittedNow: !choseLater,
          },
        });
      } catch {
        if (banner) {
          showBanner(
            banner,
            "Network error",
            "<p>Could not reach the backend server. Verify VITE_API_BASE_URL and try again.</p>",
          );
          focusBanner(banner);
        }
      }
    };

    const handleInput = () => {
      if (submittedRef.current) render();
    };

    const handleChange = () => render();

    form.addEventListener("submit", handleSubmit);
    form.addEventListener("input", handleInput);
    form.addEventListener("change", handleChange);

    render();

    return () => {
      Object.values(uploadsRef.current).forEach((upload) => upload.destroy?.());
      form.removeEventListener("submit", handleSubmit);
      form.removeEventListener("input", handleInput);
      form.removeEventListener("change", handleChange);
    };
  }, [navigate]);

  return (
    <OnboardingShell page="onboarding-business" step="business">
      <form id="business-form" ref={formRef} noValidate>
        <p className="eyebrow">STEP 2 OF 2</p>
        <h1 className="page-title">Tell us about your business</h1>
        <div className="page-lead">
          <p>
            Streamlined seller onboarding with map location pin, extra store
            branches, and document verification. Sellers must stay responsive and
            cooperative—unresponsive accounts can be blocked or banned.
          </p>
          <p className="required-note">* Required for immediate verification</p>
        </div>
        <div className="form-stack">
          <div
            className="form-banner"
            id="form-banner"
            role="alert"
            tabIndex="-1"
            hidden
            ref={bannerRef}
          >
            <p className="form-banner-title">
              <span aria-hidden="true">! </span>
              <span className="form-banner-title-text"></span>
            </p>
            <div className="form-banner-body"></div>
          </div>

          <section
            className="section-card"
            aria-labelledby="submit-business-information-title"
          >
            <h2 id="submit-business-information-title">Submission mode</h2>
            <p className="section-desc">
              Submit Now for document verification or Submit Later to start with
              your 3-day seller trial right away.
            </p>
            <div className="section-body">
              <fieldset className="radio-group">
                <legend className="sr-only">Submission timing</legend>
                <div className="radio-options">
                  <label className="radio-card w-200-sm">
                    <input
                      className="sr-only"
                      type="radio"
                      name="timing"
                      value="now"
                    />
                    <span className="radio-dot" aria-hidden="true"></span>
                    <span className="radio-label">Submit Now</span>
                  </label>
                  <label className="radio-card w-200-sm">
                    <input
                      className="sr-only"
                      type="radio"
                      name="timing"
                      value="later"
                      defaultChecked
                    />
                    <span className="radio-dot" aria-hidden="true"></span>
                    <span className="radio-label">Submit Later</span>
                  </label>
                </div>
              </fieldset>
            </div>
          </section>

          <div className="form-stack flush" id="business-details" ref={detailsRef}>
            <section
              className="section-card"
              aria-labelledby="entity-information-title"
            >
              <h2 id="entity-information-title">Store &amp; location</h2>
              <p className="section-desc">
                Enter your main store details, pick a map spot, and add extra
                branches if your store has multiple locations.
              </p>
              <div className="section-body">
                <fieldset className="radio-group">
                  <legend>Seller type</legend>
                  <div className="radio-options">
                    <label className="radio-card type-card">
                      <input
                        className="sr-only"
                        type="radio"
                        name="sellerType"
                        value="sole"
                        defaultChecked
                      />
                      <span className="radio-dot" aria-hidden="true"></span>
                      <span className="radio-label">Sole Proprietorship</span>
                    </label>
                    <label className="radio-card type-card">
                      <input
                        className="sr-only"
                        type="radio"
                        name="sellerType"
                        value="corp"
                      />
                      <span className="radio-dot" aria-hidden="true"></span>
                      <span className="radio-label">
                        Corporation / Partnership / Cooperative
                      </span>
                    </label>
                    <label className="radio-card type-card">
                      <input
                        className="sr-only"
                        type="radio"
                        name="sellerType"
                        value="opc"
                      />
                      <span className="radio-dot" aria-hidden="true"></span>
                      <span className="radio-label">One Person Corporation</span>
                    </label>
                  </div>
                </fieldset>

                <div className="form-grid g-sm-2 g-lg-4 mt-5">
                  <div className="field" data-field="firstName">
                    <label className="field-label" htmlFor="firstName">
                      Owner first name
                    </label>
                    <input
                      className="control"
                      id="firstName"
                      name="firstName"
                      type="text"
                      placeholder="First name"
                    />
                  </div>
                  <div className="field" data-field="lastName">
                    <label className="field-label" htmlFor="lastName">
                      Owner last name
                    </label>
                    <input
                      className="control"
                      id="lastName"
                      name="lastName"
                      type="text"
                      placeholder="Last name"
                    />
                  </div>
                  <div className="field" data-field="middleName">
                    <label className="field-label" htmlFor="middleName">
                      Middle name
                    </label>
                    <input
                      className="control"
                      id="middleName"
                      name="middleName"
                      type="text"
                      placeholder="Middle name"
                    />
                  </div>
                  <div className="field" data-field="suffix">
                    <label className="field-label" htmlFor="suffix">
                      Suffix
                    </label>
                    <div className="select-wrap">
                      <select className="control" id="suffix" name="suffix" />
                      <Icon name="chevron-down" />
                    </div>
                  </div>
                </div>

                <div className="field mt-5" data-field="businessName">
                  <label className="field-label" htmlFor="businessName">
                    Store / Business name *
                  </label>
                  <input
                    className="control"
                    id="businessName"
                    name="businessName"
                    type="text"
                    placeholder="Enter your store or business name"
                  />
                  <p className="field-error" id="businessName-error" hidden></p>
                </div>

                <div className="form-grid g-sm-2 g-lg-4 mt-5">
                  <div className="field" data-field="region">
                    <label className="field-label" htmlFor="region">
                      Region
                    </label>
                    <div className="select-wrap">
                      <select className="control" id="region" name="region" />
                      <Icon name="chevron-down" />
                    </div>
                  </div>
                  <div className="field" data-field="province">
                    <label className="field-label" htmlFor="province">
                      Province
                    </label>
                    <div className="select-wrap">
                      <select
                        className="control"
                        id="province"
                        name="province"
                        disabled
                      />
                      <Icon name="chevron-down" />
                    </div>
                  </div>
                  <div className="field" data-field="city">
                    <label className="field-label" htmlFor="city">
                      Municipality / City
                    </label>
                    <div className="select-wrap">
                      <select
                        className="control"
                        id="city"
                        name="city"
                        disabled
                      />
                      <Icon name="chevron-down" />
                    </div>
                  </div>
                  <div className="field" data-field="barangay">
                    <label className="field-label" htmlFor="barangay">
                      Barangay
                    </label>
                    <div className="select-wrap">
                      <select
                        className="control"
                        id="barangay"
                        name="barangay"
                        disabled
                      />
                      <Icon name="chevron-down" />
                    </div>
                  </div>
                </div>

                <div className="form-grid g-lg-4 mt-5">
                  <div className="field lg-span-3" data-field="address">
                    <label className="field-label" htmlFor="address">
                      Main store / business address *
                    </label>
                    <input
                      className="control"
                      id="address"
                      name="address"
                      type="text"
                      placeholder="Unit no., street, landmark"
                    />
                    <p className="field-error" id="address-error" hidden></p>
                  </div>
                  <div className="field" data-field="zip">
                    <label className="field-label" htmlFor="zip">
                      Zip code
                    </label>
                    <input
                      className="control"
                      id="zip"
                      name="zip"
                      type="text"
                      placeholder="e.g. 2009"
                      inputMode="numeric"
                      maxLength="4"
                    />
                  </div>
                </div>

                <LeafletPinPicker
                  coords={coords}
                  onChangeCoords={setCoords}
                  onAddressResolved={handleAddressResolved}
                  presets={MAP_PRESETS}
                />

                {/* Extra Branches Under Store */}
                <div
                  className="mt-6"
                  style={{
                    padding: 14,
                    borderRadius: 12,
                    border: "1px solid var(--border, #e5e7eb)",
                  }}
                >
                  <strong>Extra store branches (optional)</strong>
                  <p className="field-note" style={{ marginTop: 4 }}>
                    Add additional branches under your store with their own
                    location pin.
                  </p>
                  <div className="form-grid g-md-2 mt-3">
                    <input
                      className="control"
                      type="text"
                      placeholder="Branch name (e.g. SM Clark Branch)"
                      value={newBranch.branch_name}
                      onChange={(e) =>
                        setNewBranch((p) => ({
                          ...p,
                          branch_name: e.target.value,
                        }))
                      }
                    />
                    <div style={{ display: "flex", gap: 8 }}>
                      <input
                        className="control"
                        type="text"
                        placeholder="Branch street / address"
                        value={newBranch.street_address}
                        onChange={(e) =>
                          setNewBranch((p) => ({
                            ...p,
                            street_address: e.target.value,
                          }))
                        }
                      />
                      <button
                        type="button"
                        className="btn-outline"
                        style={{ whiteSpace: "nowrap", padding: "0 14px" }}
                        onClick={handleAddBranch}
                      >
                        + Add Branch
                      </button>
                    </div>
                  </div>
                  {branches.length > 0 && (
                    <ul style={{ marginTop: 10, paddingLeft: 18, fontSize: 13 }}>
                      {branches.map((br, index) => (
                        <li
                          key={`${br.branch_name}-${index}`}
                          style={{ marginBottom: 6 }}
                        >
                          <strong>{escapeHtml(br.branch_name)}</strong> —{" "}
                          {escapeHtml(br.street_address)}{" "}
                          <button
                            type="button"
                            onClick={() => handleRemoveBranch(index)}
                            style={{
                              marginLeft: 8,
                              fontSize: 12,
                              color: "#dc2626",
                              background: "none",
                              border: "none",
                              cursor: "pointer",
                            }}
                          >
                            Remove
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </section>

            <section
              className="section-card"
              aria-labelledby="business-documents-title"
            >
              <h2 id="business-documents-title">
                Documentation verification &amp; tax
              </h2>
              <p className="section-desc">
                Upload clear documents so admin can verify your seller account
                quickly.
              </p>
              <div className="section-body">
                <div className="form-grid g-md-2">
                  <div className="field" data-field="docType">
                    <label className="field-label" htmlFor="docType">
                      Business registration document *
                    </label>
                    <div className="select-wrap">
                      <select className="control" id="docType" name="docType" />
                      <Icon name="chevron-down" />
                    </div>
                    <p className="field-error" id="docType-error" hidden></p>
                  </div>
                  <div className="field" data-field="idType">
                    <label className="field-label" htmlFor="idType">
                      Government ID type *
                    </label>
                    <div className="select-wrap">
                      <select className="control" id="idType" name="idType" />
                      <Icon name="chevron-down" />
                    </div>
                    <p className="field-error" id="idType-error" hidden></p>
                  </div>
                  <div className="field" data-field="primaryDoc">
                    <label className="field-label" htmlFor="primaryDoc">
                      Business permit / DTI / clearance *
                    </label>
                    <label className="upload" htmlFor="primaryDoc">
                      <input
                        className="sr-only"
                        id="primaryDoc"
                        type="file"
                        accept=".jpg,.jpeg,.png,.pdf"
                      />
                      <span className="upload-main">
                        <Icon name="arrow-up" />
                        <span className="upload-text">
                          <span className="upload-title">Click to upload</span>
                          <span className="upload-sub">or drag and drop</span>
                        </span>
                      </span>
                      <span className="upload-hint">
                        JPG, JPEG, PNG or PDF · Max 20 MB
                      </span>
                    </label>
                    <p className="field-error" id="primaryDoc-error" hidden></p>
                  </div>
                  <div className="field" data-field="idFront">
                    <label className="field-label" htmlFor="idFront">
                      Government ID front *
                    </label>
                    <label className="upload" htmlFor="idFront">
                      <input
                        className="sr-only"
                        id="idFront"
                        type="file"
                        accept=".jpg,.jpeg,.png,.pdf"
                      />
                      <span className="upload-main">
                        <Icon name="arrow-up" />
                        <span className="upload-text">
                          <span className="upload-title">Click to upload</span>
                          <span className="upload-sub">or drag and drop</span>
                        </span>
                      </span>
                      <span className="upload-hint">
                        JPG, JPEG, PNG or PDF · Max 20 MB
                      </span>
                    </label>
                    <p className="field-error" id="idFront-error" hidden></p>
                  </div>
                  <div className="field" data-field="email">
                    <label className="field-label" htmlFor="email">
                      Business email *
                    </label>
                    <input
                      className="control"
                      id="email"
                      name="email"
                      type="email"
                      placeholder="name@business.com"
                    />
                    <p className="field-error" id="email-error" hidden></p>
                  </div>
                  <div className="field" data-field="phone">
                    <label className="field-label" htmlFor="phone">
                      Business phone number *
                    </label>
                    <div className="control phone-control">
                      <span className="phone-prefix" aria-hidden="true">
                        +63
                      </span>
                      <span className="phone-sep" aria-hidden="true"></span>
                      <input
                        id="phone"
                        name="phone"
                        type="tel"
                        inputMode="numeric"
                        placeholder="9XX XXX XXXX"
                      />
                    </div>
                    <p className="field-error" id="phone-error" hidden></p>
                  </div>
                  <div className="field" data-field="tin">
                    <label className="field-label" htmlFor="tin">
                      TIN *
                    </label>
                    <input
                      className="control"
                      id="tin"
                      name="tin"
                      type="text"
                      placeholder="999-999-999-000"
                      inputMode="numeric"
                    />
                    <p className="field-error" id="tin-error" hidden></p>
                  </div>
                  <div className="field" data-field="birCert">
                    <label className="field-label" htmlFor="birCert">
                      BIR Certificate (Optional)
                    </label>
                    <label className="upload" htmlFor="birCert">
                      <input
                        className="sr-only"
                        id="birCert"
                        type="file"
                        accept=".jpg,.jpeg,.png,.pdf"
                      />
                      <span className="upload-main">
                        <Icon name="arrow-up" />
                        <span className="upload-text">
                          <span className="upload-title">Click to upload</span>
                          <span className="upload-sub">optional</span>
                        </span>
                      </span>
                      <span className="upload-hint">
                        JPG, JPEG, PNG or PDF · Max 20 MB
                      </span>
                    </label>
                  </div>
                </div>
              </div>
            </section>
          </div>

          <section
            className="section-card no-desc"
            aria-labelledby="agreement-title"
          >
            <h2 id="agreement-title">Seller policy &amp; agreement</h2>
            <div className="section-body">
              <div data-field="agree">
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    id="agree"
                    name="agree"
                    ref={agreeRef}
                  />
                  <span>
                    I confirm my documents and store branches are accurate, and I
                    agree to stay responsive and cooperative—understanding that
                    unresponsive or non-cooperative sellers may be blocked or
                    banned.
                  </span>
                </label>
                <p
                  className="field-error agree-error"
                  id="agree-error"
                  hidden
                ></p>
              </div>
            </div>
          </section>
        </div>

        <div className="form-footer">
          <p className="form-footer-note" id="footer-note" ref={footerNoteRef}>
            Review your information before you submit.
          </p>
          <div className="form-footer-actions">
            <a className="back-link" href="/seller/onboarding/shop">
              <Icon name="arrow-left" />
              Back
            </a>
            <button type="submit" className="btn-primary btn-grow">
              Submit
            </button>
          </div>
        </div>
      </form>
    </OnboardingShell>
  );
}