import { useState, useCallback, useRef, useEffect } from 'react';
import {
  applyErrors as formsApplyErrors,
  fillSelect,
  bindPhone,
  showBanner,
  focusBanner,
} from './useForms';
import {
  REGIONS,
  getProvinces,
  getCities,
  getCity,
  isPhMobile,
  isZip,
} from './sellerData';

const FIELD_IDS = [
  'shopName', 'fullName', 'phone', 'region', 'province', 'city', 'barangay', 'postal', 'address',
];

export function useShop({ onSuccess }) {
  const [submitted, setSubmitted] = useState(false);
  const [errors, setErrors] = useState({});
  const [regionOptions, setRegionOptions] = useState([]);
  const [provinceOptions, setProvinceOptions] = useState([]);
  const [cityOptions, setCityOptions] = useState([]);
  const [barangayOptions, setBarangayOptions] = useState([]);
  const [postalOptions, setPostalOptions] = useState([]);
  const [disabled, setDisabled] = useState({
    province: true, city: true, barangay: true, postal: true,
  });
  const formRef = useRef(null);
  const bannerRef = useRef(null);
  const footerNoteRef = useRef(null);
  const phoneRef = useRef(null);

  const values = useCallback(() => {
    const v = {};
    FIELD_IDS.forEach((k) => {
      const el = document.getElementById(k);
      v[k] = el ? el.value : '';
    });
    return v;
  }, []);

  const syncLocation = useCallback(() => {
    const v = values();
    const city = getCity(v.region, v.province, v.city);
    setRegionOptions(REGIONS.map((r) => r.name));
    setProvinceOptions(getProvinces(v.region).map((p) => p.name));
    setCityOptions(getCities(v.region, v.province).map((c) => c.name));
    setBarangayOptions(city ? city.barangays : []);
    setPostalOptions(city ? [city.postal] : []);
    setDisabled({
      province: !v.region,
      city: !v.province,
      barangay: !v.city,
      postal: !v.city,
    });
    // reset selects via DOM
    const regionEl = document.getElementById('region');
    const provinceEl = document.getElementById('province');
    const cityEl = document.getElementById('city');
    const barangayEl = document.getElementById('barangay');
    const postalEl = document.getElementById('postal');
    if (regionEl) fillSelect(regionEl, REGIONS.map((r) => r.name), 'Select region');
    if (provinceEl) fillSelect(provinceEl, getProvinces(v.region).map((p) => p.name), 'Select province');
    if (cityEl) fillSelect(cityEl, getCities(v.region, v.province).map((c) => c.name), 'Select city / municipality');
    if (barangayEl) fillSelect(barangayEl, city ? city.barangays : [], 'Select barangay');
    if (postalEl) fillSelect(postalEl, city ? [city.postal] : [], 'Select postal code');
    if (provinceEl) provinceEl.disabled = !v.region;
    if (cityEl) cityEl.disabled = !v.province;
    if (barangayEl) barangayEl.disabled = !v.city;
    if (postalEl) postalEl.disabled = !v.city;
  }, [values]);

  const validate = useCallback((v) => {
    const e = {};
    if (!v.shopName.trim()) e.shopName = 'Enter your shop name.';
    if (v.fullName.trim().length < 2) e.fullName = "Enter the pickup contact's full name.";
    if (!isPhMobile(v.phone)) e.phone = 'Enter a valid Philippine mobile number.';
    if (!v.region) e.region = 'Select your region first.';
    if (!v.province) e.province = 'Select your province.';
    if (!v.city) e.city = 'Select your city or municipality.';
    if (!v.barangay) e.barangay = 'Select your barangay.';
    if (!isZip(v.postal)) e.postal = 'Enter a 4-digit postal code.';
    if (v.address.trim().length < 5) e.address = 'Enter the complete pickup address.';
    return e;
  }, []);

  const render = useCallback(() => {
    const v = values();
    const errs = submitted ? validate(v) : {};
    const count = Object.keys(errs).length;
    const form = formRef.current;
    if (form) formsApplyErrors(form, errs);

    const banner = bannerRef.current;
    const footerNote = footerNoteRef.current;
    if (count > 0) {
      if (banner) {
        showBanner(
          banner,
          "We couldn't continue yet",
          `Complete the ${count} highlighted field${count === 1 ? '' : 's'}, then continue to Business information.`
        );
      }
      if (footerNote) footerNote.textContent = 'Correct the highlighted fields to continue.';
    } else {
      if (banner) banner.hidden = true;
      if (footerNote) footerNote.textContent = 'You can review your details before submitting.';
    }
    setErrors(errs);
    return errs;
  }, [submitted, values, validate]);

  const handleRegionChange = useCallback(() => {
    const provinceEl = document.getElementById('province');
    const cityEl = document.getElementById('city');
    const barangayEl = document.getElementById('barangay');
    const postalEl = document.getElementById('postal');
    if (provinceEl) provinceEl.value = '';
    if (cityEl) cityEl.value = '';
    if (barangayEl) barangayEl.value = '';
    if (postalEl) postalEl.value = '';
    syncLocation();
    if (submitted) render();
  }, [syncLocation, render, submitted]);

  const handleProvinceChange = useCallback(() => {
    const cityEl = document.getElementById('city');
    const barangayEl = document.getElementById('barangay');
    const postalEl = document.getElementById('postal');
    if (cityEl) cityEl.value = '';
    if (barangayEl) barangayEl.value = '';
    if (postalEl) postalEl.value = '';
    syncLocation();
    if (submitted) render();
  }, [syncLocation, render, submitted]);

  const handleCityChange = useCallback(() => {
    const barangayEl = document.getElementById('barangay');
    const postalEl = document.getElementById('postal');
    if (barangayEl) barangayEl.value = '';
    const city = getCity(document.getElementById('region')?.value, document.getElementById('province')?.value, document.getElementById('city')?.value);
    syncLocation();
    if (postalEl) postalEl.value = city ? city.postal : '';
    if (submitted) render();
  }, [syncLocation, render, submitted]);

  useEffect(() => {
    syncLocation();
    if (phoneRef.current) bindPhone(phoneRef.current);
  }, [syncLocation]);

  const handleSubmit = useCallback(
    (e) => {
      e.preventDefault();
      setSubmitted(true);
      const errs = render();
      if (Object.keys(errs).length === 0) {
        if (onSuccess) onSuccess();
        return;
      }
      const banner = bannerRef.current;
      if (banner) focusBanner(banner);
    },
    [onSuccess, render, focusBanner]
  );

  const handleInput = useCallback(() => {
    if (submitted) render();
  }, [render]);

  const handleChange = useCallback(() => {
    if (submitted) render();
  }, [render]);

  return {
    formRef,
    bannerRef,
    footerNoteRef,
    phoneRef,
    submitted,
    errors,
    regionOptions,
    provinceOptions,
    cityOptions,
    barangayOptions,
    postalOptions,
    disabled,
    handleSubmit,
    handleInput,
    handleChange,
    handleRegionChange,
    handleProvinceChange,
    handleCityChange,
  };
}
