export const REGIONS = [
  {
    name: 'National Capital Region (NCR)',
    provinces: [
      {
        name: 'Metro Manila',
        cities: [
          { name: 'Quezon City', postal: '1100', barangays: ['Bagong Pag-asa', 'Batasan Hills', 'Commonwealth', 'Diliman', 'Loyola Heights'] },
          { name: 'City of Manila', postal: '1000', barangays: ['Binondo', 'Ermita', 'Malate', 'Sampaloc', 'Tondo'] },
          { name: 'Makati City', postal: '1200', barangays: ['Bel-Air', 'Poblacion', 'San Antonio', 'San Lorenzo'] },
          { name: 'Pasig City', postal: '1600', barangays: ['Kapitolyo', 'Oranbo', 'San Antonio', 'Ugong'] },
        ],
      },
    ],
  },
  {
    name: 'Region IV-A (CALABARZON)',
    provinces: [
      {
        name: 'Cavite',
        cities: [
          { name: 'Bacoor City', postal: '4102', barangays: ['Molino I', 'Molino II', 'Niog', 'Talaba'] },
          { name: 'Imus City', postal: '4103', barangays: ['Anabu I', 'Bucandala', 'Malagasang', 'Poblacion'] },
        ],
      },
      {
        name: 'Laguna',
        cities: [
          { name: 'Santa Rosa City', postal: '4026', barangays: ['Balibago', 'Dila', 'Market Area', 'Tagapo'] },
          { name: 'Calamba City', postal: '4027', barangays: ['Canlubang', 'Halang', 'Parian', 'Real'] },
        ],
      },
    ],
  },
  {
    name: 'Region III (Central Luzon)',
    provinces: [
      {
        name: 'Pampanga',
        cities: [
          { name: 'City of San Fernando', postal: '2000', barangays: ['Dolores', 'San Agustin', 'Sindalan', 'Telabastagan'] },
          { name: 'Angeles City', postal: '2009', barangays: ['Balibago', 'Malabanias', 'Pampang', 'Pulung Maragul'] },
        ],
      },
      {
        name: 'Zambales',
        cities: [
          { name: 'Olongapo City', postal: '2200', barangays: ['East Tapinac', 'Gordon Heights', 'New Cabalan', 'West Bajac-Bajac'] },
          { name: 'Iba', postal: '2201', barangays: ['Bangantalinga', 'Lipay', 'Palanginan', 'Poblacion'] },
          { name: 'Subic', postal: '2209', barangays: ['Calapandayan', 'Mangan-Vaca', 'Matain', 'Wawandue'] },
        ],
      },
      {
        name: 'Bulacan',
        cities: [
          { name: 'Malolos', postal: '3000', barangays: ['Atlantica', 'Longos', 'Mojon', 'San Pablo'] },
          { name: 'Meycauayan', postal: '3020', barangays: ['Bancal', 'Camalig', 'Lawang Bato', 'Malhacan'] },
        ],
      },
      {
        name: 'Tarlac',
        cities: [
          { name: 'Tarlac City', postal: '2300', barangays: ['Matatalaib', 'San Nicolas', 'San Roque', 'Sto. Cristo'] },
          { name: 'Concepcion', postal: '2316', barangays: ['Alfonso', 'San Jose', 'Sta. Rosa', 'Tinang'] },
        ],
      },
      {
        name: 'Bataan',
        cities: [
          { name: 'Balanga', postal: '2100', barangays: ['Cupang Proper', 'Poblacion', 'Puerto Rivas', 'Tenejero'] },
          { name: 'Mariveles', postal: '2105', barangays: ['Alas-asin', 'Baseco Country', 'Camaya', 'Poblacion'] },
        ],
      },
      {
        name: 'Nueva Ecija',
        cities: [
          { name: 'Cabanatuan City', postal: '3100', barangays: ['Daan Sarile', 'Mabini Extension', 'Sangitan', 'Sumacab Este'] },
          { name: 'San Jose City', postal: '3121', barangays: ['A. Pascual', 'Malasin', 'Palestina', 'R. Eugenio'] },
        ],
      },
      {
        name: 'Aurora',
        cities: [
          { name: 'Baler', postal: '3200', barangays: ['Pingit', 'Sabang', 'Suklayin', 'Zabali'] },
          { name: 'Maria Aurora', postal: '3202', barangays: ['Bazal', 'Debucao', 'Poblacion', 'Quirino'] },
        ],
      },
    ],
  },
  {
    name: 'Region VII (Central Visayas)',
    provinces: [
      {
        name: 'Cebu',
        cities: [
          { name: 'Cebu City', postal: '6000', barangays: ['Banilad', 'Guadalupe', 'Lahug', 'Mabolo'] },
          { name: 'Mandaue City', postal: '6014', barangays: ['Banilad', 'Centro', 'Subangdaku', 'Tipolo'] },
        ],
      },
    ],
  },
  {
    name: 'Region XI (Davao Region)',
    provinces: [
      { name: 'Davao del Sur', cities: [{ name: 'Davao City', postal: '8000', barangays: ['Buhangin', 'Poblacion', 'Talomo', 'Toril'] }] },
    ],
  },
];

export const VERIFICATION_STORAGE_KEY = 'mithi_seller_verification';

export function getSellerVerification() {
  try {
    const raw = localStorage.getItem(VERIFICATION_STORAGE_KEY);
    if (!raw) return { status: 'none', message: '', updatedAt: null };
    const parsed = JSON.parse(raw);
    return {
      status: parsed?.status || 'none',
      message: parsed?.message || '',
      updatedAt: parsed?.updatedAt || null,
    };
  } catch {
    return { status: 'none', message: '', updatedAt: null };
  }
}

export function isDashboardOnlyMode() {
  return getSellerVerification().status === 'deferred';
}

export function peso(n) {
  return '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());

export function phDigits(v) {
  const digits = v.replace(/\D/g, '');
  if (digits.startsWith('63')) return digits.slice(2);
  if (digits.startsWith('0')) return digits.slice(1);
  return digits;
}

export const isPhMobile = (v) => /^9\d{9}$/.test(phDigits(v));
export const isEmailOrPhone = (v) => isEmail(v) || isPhMobile(v);
export const isFullName = (v) => /^[A-Za-zÀ-ÿñÑ.'\- ]{2,}$/.test(v.trim()) && v.trim().includes(' ');
export const isOtp = (v) => /^\d{6}$/.test(v);
export const isZip = (v) => /^\d{4}$/.test(v);
export const isTin = (v) => /^\d{3}-\d{3}-\d{3}-\d{3,5}$/.test(v);

export function formatTin(v) {
  const d = v.replace(/\D/g, '').slice(0, 14);
  return [d.slice(0, 3), d.slice(3, 6), d.slice(6, 9), d.slice(9)].filter(Boolean).join('-');
}

export function formatPhMobile(v) {
  const d = v.replace(/\D/g, '').slice(0, 10);
  return [d.slice(0, 3), d.slice(3, 6), d.slice(6)].filter(Boolean).join(' ');
}

export function getProvinces(region) {
  const r = REGIONS.find((x) => x.name === region);
  return r ? r.provinces : [];
}

export function getCities(region, province) {
  const p = getProvinces(region).find((x) => x.name === province);
  return p ? p.cities : [];
}

export function getCity(region, province, city) {
  return getCities(region, province).find((c) => c.name === city);
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}