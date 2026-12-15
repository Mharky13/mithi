const PSGC_PRIMARY = "https://psgc.gitlab.io/api";
const PSGC_FALLBACK = "https://psgc.cloud/api";

const cache = {
  regions: null,
  provincesByRegion: new Map(),
  citiesByParent: new Map(),
  barangaysByCity: new Map(),
};

function normalizeName(str = "") {
  return String(str)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function findByName(items = [], name = "") {
  const target = normalizeName(name);
  if (!target) return null;
  return (
    items.find((item) => normalizeName(item?.name || item) === target) || null
  );
}

async function fetchJson(paths) {
  for (const base of [PSGC_PRIMARY, PSGC_FALLBACK]) {
    for (const path of paths) {
      try {
        const res = await fetch(`${base}${path}`);
        if (!res.ok) continue;
        const data = await res.json();
        if (Array.isArray(data)) return data;
        if (Array.isArray(data?.data)) return data.data;
      } catch {
        // try next endpoint
      }
    }
  }
  return [];
}

export async function fetchPsgcRegions() {
  if (cache.regions) return cache.regions;
  const rows = await fetchJson(["/regions.json", "/regions"]);
  const normalized = rows
    .map((r) => ({
      code: String(r.code || ""),
      name: String(r.regionName || r.name || "").trim(),
    }))
    .filter((r) => r.code && r.name);
  cache.regions = normalized;
  return normalized;
}

export async function fetchPsgcProvinces(regionCode, regionName = "") {
  if (!regionCode) return [];
  if (cache.provincesByRegion.has(regionCode)) {
    return cache.provincesByRegion.get(regionCode);
  }

  const rows = await fetchJson([
    `/regions/${regionCode}/provinces.json`,
    `/regions/${regionCode}/provinces`,
  ]);

  let list = rows
    .map((p) => ({
      code: String(p.code || ""),
      name: String(p.name || "").trim(),
      isVirtualMetroManila: false,
    }))
    .filter((p) => p.code && p.name);

  if (list.length === 0 && /ncr|national capital/i.test(regionName)) {
    list = [
      {
        code: regionCode,
        name: "Metro Manila",
        isVirtualMetroManila: true,
      },
    ];
  }

  cache.provincesByRegion.set(regionCode, list);
  return list;
}

export async function fetchPsgcCitiesMunicipalities(provinceObj, regionCode = "") {
  if (!provinceObj?.code) return [];
  const cacheKey = `${provinceObj.isVirtualMetroManila ? "ncr:" : "prov:"}${provinceObj.code}`;
  if (cache.citiesByParent.has(cacheKey)) {
    return cache.citiesByParent.get(cacheKey);
  }

  const paths = provinceObj.isVirtualMetroManila
    ? [
        `/regions/${regionCode || provinceObj.code}/cities-municipalities.json`,
        `/regions/${regionCode || provinceObj.code}/cities-municipalities`,
      ]
    : [
        `/provinces/${provinceObj.code}/cities-municipalities.json`,
        `/provinces/${provinceObj.code}/cities-municipalities`,
      ];

  const rows = await fetchJson(paths);
  const list = rows
    .map((c) => ({
      code: String(c.code || ""),
      name: String(c.name || "").trim(),
      postal: String(c.zip_code || c.zipCode || "").trim(),
    }))
    .filter((c) => c.code && c.name);

  cache.citiesByParent.set(cacheKey, list);
  return list;
}

export async function fetchPsgcBarangays(cityCode) {
  if (!cityCode) return [];
  if (cache.barangaysByCity.has(cityCode)) {
    return cache.barangaysByCity.get(cityCode);
  }

  const rows = await fetchJson([
    `/cities-municipalities/${cityCode}/barangays.json`,
    `/cities-municipalities/${cityCode}/barangays`,
  ]);

  const list = rows
    .map((b) => String(b.name || "").trim())
    .filter(Boolean);

  cache.barangaysByCity.set(cityCode, list);
  return list;
}