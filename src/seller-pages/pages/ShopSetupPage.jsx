import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import OnboardingShell from "../components/OnboardingShell";
import Icon from "../components/Icon";
import { authApi, sellerApi } from "../../api/auth";
import {
  applyErrors as formsApplyErrors,
  fillSelect,
  bindPhone,
  showBanner,
  focusBanner,
} from "../hooks/useForms";
import { isPhMobile, isZip } from "../hooks/sellerData";
import {
  fetchPsgcRegions,
  fetchPsgcProvinces,
  fetchPsgcCitiesMunicipalities,
  fetchPsgcBarangays,
  findByName,
} from "../hooks/psgcLocations";

const FIELD_IDS = [
  "shopName",
  "firstName",
  "lastName",
  "phone",
  "region",
  "province",
  "city",
  "barangay",
  "postal",
  "address",
];

function setSelectPlaceholder(selectEl, text) {
  if (!selectEl) return;
  fillSelect(selectEl, [], text);
  selectEl.value = "";
}

export default function ShopSetupPage() {
  const navigate = useNavigate();
  const formRef = useRef(null);
  const bannerRef = useRef(null);
  const footerNoteRef = useRef(null);
  const phoneRef = useRef(null);
  const regionRef = useRef(null);
  const provinceRef = useRef(null);
  const cityRef = useRef(null);
  const barangayRef = useRef(null);
  const postalRef = useRef(null);
  const submittedRef = useRef(false);

  const [manualPostal, setManualPostal] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let locationSeq = 0;

    let regionsList = [];
    let provincesList = [];
    let citiesList = [];
    let barangaysList = [];

    authApi
      .profile()
      .then((response) => {
        const role = String(response.user?.role || "").toLowerCase();
        if (!cancelled && role !== "seller" && role !== "customer") {
          navigate("/seller/login", { replace: true });
        }
      })
      .catch(() => {
        if (!cancelled) navigate("/seller/login", { replace: true });
      });

    const form = formRef.current;
    const banner = bannerRef.current;
    const footerNote = footerNoteRef.current;
    const phone = phoneRef.current;
    const region = regionRef.current;
    const province = provinceRef.current;
    const city = cityRef.current;
    const barangay = barangayRef.current;
    const postal = postalRef.current;
    let saving = false;

    const values = () => {
      const v = {};
      FIELD_IDS.forEach((k) => {
        const el = document.getElementById(k);
        v[k] = el ? el.value : "";
      });
      return v;
    };

    const resetPostalState = (zipCode = "") => {
      const hasZip = /^\d{4}$/.test(String(zipCode || "").trim());
      if (hasZip) {
        setManualPostal(false);
        if (postal && postal.tagName === "SELECT") {
          fillSelect(postal, [zipCode], "Select postal code");
          postal.value = zipCode;
          postal.disabled = false;
        }
      } else {
        setManualPostal(true);
      }
    };

    const syncLocation = async ({
      loadRegions = false,
      loadProvinces = false,
      loadCities = false,
      loadBarangays = false,
    } = {}) => {
      const seq = ++locationSeq;
      const v = values();

      if (loadRegions) {
        if (region) {
          region.disabled = true;
          setSelectPlaceholder(region, "Loading regions...");
        }
        regionsList = await fetchPsgcRegions();
        if (cancelled || seq !== locationSeq) return;
        fillSelect(
          region,
          regionsList.map((r) => r.name),
          "Select region",
        );
        if (region) {
          region.disabled = regionsList.length === 0;
          const matched = findByName(regionsList, v.region);
          region.value = matched ? matched.name : "";
        }
      }

      const regObj = findByName(regionsList, region?.value);

      if (loadProvinces) {
        provincesList = [];
        citiesList = [];
        barangaysList = [];
        setSelectPlaceholder(
          province,
          regObj ? "Loading provinces..." : "Select province",
        );
        setSelectPlaceholder(city, "Select city / municipality");
        setSelectPlaceholder(barangay, "Select barangay");
        if (province) province.disabled = true;
        if (city) city.disabled = true;
        if (barangay) barangay.disabled = true;
        resetPostalState("");

        if (regObj) {
          provincesList = await fetchPsgcProvinces(regObj.code, regObj.name);
          if (cancelled || seq !== locationSeq) return;
          fillSelect(
            province,
            provincesList.map((p) => p.name),
            "Select province",
          );
          if (province) province.disabled = provincesList.length === 0;
        }
      }

      const provObj = findByName(provincesList, province?.value);

      if (loadCities) {
        citiesList = [];
        barangaysList = [];
        setSelectPlaceholder(
          city,
          regObj && provObj ? "Loading cities..." : "Select city / municipality",
        );
        setSelectPlaceholder(barangay, "Select barangay");
        if (city) city.disabled = true;
        if (barangay) barangay.disabled = true;
        resetPostalState("");

        if (regObj && provObj) {
          citiesList = await fetchPsgcCitiesMunicipalities(
            provObj,
            regObj.code,
          );
          if (cancelled || seq !== locationSeq) return;
          fillSelect(
            city,
            citiesList.map((c) => c.name),
            "Select city / municipality",
          );
          if (city) city.disabled = citiesList.length === 0;
        }
      }

      const cityObj = findByName(citiesList, city?.value);

      if (loadBarangays) {
        barangaysList = [];
        setSelectPlaceholder(
          barangay,
          cityObj ? "Loading barangays..." : "Select barangay",
        );
        if (barangay) barangay.disabled = true;

        if (cityObj) {
          resetPostalState(cityObj.postal);
          barangaysList = await fetchPsgcBarangays(cityObj.code);
          if (cancelled || seq !== locationSeq) return;
          fillSelect(barangay, barangaysList, "Select barangay");
          if (barangay) barangay.disabled = barangaysList.length === 0;
        } else {
          resetPostalState("");
        }
      }
    };

    const validate = (v) => {
      const e = {};
      if (!v.shopName.trim()) e.shopName = "Enter your shop name.";
      if (v.firstName.trim().length < 1)
        e.firstName = "Enter the pickup contact's first name.";
      if (v.lastName.trim().length < 1)
        e.lastName = "Enter the pickup contact's last name.";
      if (!isPhMobile(v.phone))
        e.phone = "Enter a valid Philippine mobile number.";
      if (!v.region) e.region = "Select your region first.";
      if (!v.province) e.province = "Select your province.";
      if (!v.city) e.city = "Select your city or municipality.";
      if (!v.barangay) e.barangay = "Select your barangay.";
      if (!isZip(v.postal)) e.postal = "Enter a 4-digit postal code.";
      if (v.address.trim().length < 5)
        e.address = "Enter the complete pickup address.";
      return e;
    };

    const render = (force = false) => {
      const v = values();
      const errors = force || submittedRef.current ? validate(v) : {};
      const count = Object.keys(errors).length;
      formsApplyErrors(form, errors);
      if (count > 0) {
        if (banner) {
          showBanner(
            banner,
            "We couldn't continue yet",
            `Complete the ${count} highlighted field${count === 1 ? "" : "s"}, then save your shop setup.`,
          );
        }
        if (footerNote)
          footerNote.textContent =
            "Correct the highlighted fields to continue.";
      } else {
        if (banner) banner.hidden = true;
        if (footerNote)
          footerNote.textContent =
            "You can review your details before submitting.";
      }
      return errors;
    };

    const handleRegionChange = async () => {
      if (province) province.value = "";
      if (city) city.value = "";
      if (barangay) barangay.value = "";
      if (postal) postal.value = "";
      await syncLocation({ loadProvinces: true });
      if (submittedRef.current) render();
    };

    const handleProvinceChange = async () => {
      if (city) city.value = "";
      if (barangay) barangay.value = "";
      if (postal) postal.value = "";
      await syncLocation({ loadCities: true });
      if (submittedRef.current) render();
    };

    const handleCityChange = async () => {
      if (barangay) barangay.value = "";
      if (postal) postal.value = "";
      await syncLocation({ loadBarangays: true });
      if (submittedRef.current) render();
    };

    const handleSubmit = async (e) => {
      e.preventDefault();
      if (saving) return;
      submittedRef.current = true;
      const errors = render(true);
      if (Object.keys(errors).length > 0) {
        if (banner) focusBanner(banner);
        return;
      }
      const submit = form.querySelector('button[type="submit"]');
      saving = true;
      if (submit) {
        submit.disabled = true;
        submit.textContent = "Saving…";
      }
      try {
        const v = values();
        const firstName = v.firstName.trim();
        const lastName = v.lastName.trim();
        await sellerApi.saveStore({
          store_name: v.shopName.trim(),
          first_name: firstName,
          last_name: lastName,
          full_name: `${firstName} ${lastName}`.trim(),
          phone: v.phone,
          region: v.region,
          province: v.province,
          city: v.city,
          barangay: v.barangay,
          postal_code: v.postal.trim(),
          street: v.address.trim(),
        });
        try {
          const cachedUser = JSON.parse(
            localStorage.getItem("mithi_user") || "{}",
          );
          localStorage.setItem(
            "mithi_user",
            JSON.stringify({ ...cachedUser, role: "seller" }),
          );
        } catch {
          /* local cache is optional */
        }
        navigate("/seller/onboarding/business", { replace: true });
      } catch (error) {
        if (banner) {
          const title = banner.querySelector(".form-banner-title-text");
          const body = banner.querySelector(".form-banner-body");
          if (title) title.textContent = "Could not save your shop";
          if (body) body.textContent = error.message || "Please try again.";
          banner.hidden = false;
          focusBanner(banner);
        }
      } finally {
        saving = false;
        if (submit) {
          submit.disabled = false;
          submit.textContent = "Continue";
        }
      }
    };

    const handleInput = () => {
      if (submittedRef.current) render();
    };
    const handleChange = () => {
      if (submittedRef.current) render();
    };

    syncLocation({ loadRegions: true });
    if (phone) bindPhone(phone);

    region?.addEventListener("change", handleRegionChange);
    province?.addEventListener("change", handleProvinceChange);
    city?.addEventListener("change", handleCityChange);
    form?.addEventListener("submit", handleSubmit);
    form?.addEventListener("input", handleInput);
    form?.addEventListener("change", handleChange);

    return () => {
      cancelled = true;
      region?.removeEventListener("change", handleRegionChange);
      province?.removeEventListener("change", handleProvinceChange);
      city?.removeEventListener("change", handleCityChange);
      form?.removeEventListener("submit", handleSubmit);
      form?.removeEventListener("input", handleInput);
      form?.removeEventListener("change", handleChange);
    };
  }, [navigate]);

  return (
    <OnboardingShell page="onboarding-shop" step="shop">
      <form id="shop-form" ref={formRef} noValidate>
        <p className="eyebrow">SELLER SHOP SETUP</p>
        <h1 className="page-title">Let&apos;s set up your shop</h1>
        <div className="page-lead">
          <p>
            Add your shop name and pickup details to activate your seller shop.
          </p>
          <p className="required-note">* Required fields</p>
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
              <span className="form-banner-title-text"></span>
            </p>
            <div className="form-banner-body"></div>
          </div>
          <section
            className="section-card"
            aria-labelledby="shop-information-title"
          >
            <h2 id="shop-information-title">Shop information</h2>
            <p className="section-desc">
              Make it memorable. This is the name customers will see.
            </p>
            <div className="section-body">
              <div className="field" data-field="shopName">
                <label className="field-label" htmlFor="shopName">
                  Shop name *
                </label>
                <input
                  className="control"
                  id="shopName"
                  name="shopName"
                  type="text"
                  placeholder="Enter your shop name"
                />
                <p className="field-error" id="shopName-error" hidden></p>
              </div>
            </div>
          </section>
          <section
            className="section-card"
            aria-labelledby="pickup-address-title"
          >
            <h2 id="pickup-address-title">Pickup address</h2>
            <p className="section-desc">
              Tell us who to contact and where couriers should collect your
              orders.
            </p>
            <div className="section-body">
              <div className="form-grid g-md-2">
                <div className="field" data-field="firstName">
                  <label className="field-label" htmlFor="firstName">
                    First name *
                  </label>
                  <input
                    className="control"
                    id="firstName"
                    name="firstName"
                    type="text"
                    placeholder="Enter pickup contact’s first name"
                    autoComplete="given-name"
                  />
                  <p className="field-error" id="firstName-error" hidden></p>
                </div>
                <div className="field" data-field="lastName">
                  <label className="field-label" htmlFor="lastName">
                    Last name *
                  </label>
                  <input
                    className="control"
                    id="lastName"
                    name="lastName"
                    type="text"
                    placeholder="Enter pickup contact’s last name"
                    autoComplete="family-name"
                  />
                  <p className="field-error" id="lastName-error" hidden></p>
                </div>
              </div>
              <div className="form-grid g-md-2 mt-5">
                <div className="field" data-field="phone">
                  <label className="field-label" htmlFor="phone">
                    Phone number *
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
                      autoComplete="tel-national"
                      placeholder="9XX XXX XXXX"
                      ref={phoneRef}
                    />
                  </div>
                  <p className="field-error" id="phone-error" hidden></p>
                </div>
                <div className="field" data-field="region">
                  <label className="field-label" htmlFor="region">
                    Region *
                  </label>
                  <div className="select-wrap">
                    <select
                      className="control"
                      id="region"
                      name="region"
                      ref={regionRef}
                    />
                    <Icon name="chevron-down" />
                  </div>
                  <p className="field-error" id="region-error" hidden></p>
                </div>
              </div>
              <div className="form-grid g-md-2 mt-5">
                <div className="field" data-field="province">
                  <label className="field-label" htmlFor="province">
                    Province *
                  </label>
                  <div className="select-wrap">
                    <select
                      className="control"
                      id="province"
                      name="province"
                      disabled
                      ref={provinceRef}
                    />
                    <Icon name="chevron-down" />
                  </div>
                  <p className="field-error" id="province-error" hidden></p>
                </div>
                <div className="field" data-field="city">
                  <label className="field-label" htmlFor="city">
                    City / Municipality *
                  </label>
                  <div className="select-wrap">
                    <select
                      className="control"
                      id="city"
                      name="city"
                      disabled
                      ref={cityRef}
                    />
                    <Icon name="chevron-down" />
                  </div>
                  <p className="field-error" id="city-error" hidden></p>
                </div>
              </div>
              <div className="form-grid g-md-2 mt-5">
                <div className="field" data-field="barangay">
                  <label className="field-label" htmlFor="barangay">
                    Barangay *
                  </label>
                  <div className="select-wrap">
                    <select
                      className="control"
                      id="barangay"
                      name="barangay"
                      disabled
                      ref={barangayRef}
                    />
                    <Icon name="chevron-down" />
                  </div>
                  <p className="field-error" id="barangay-error" hidden></p>
                  <p className="field-hint">
                    Choose your location in order: region → province → city →
                    barangay.
                  </p>
                </div>
                <div className="field" data-field="postal">
                  <label className="field-label" htmlFor="postal">
                    Postal code *
                  </label>
                  {manualPostal ? (
                    <input
                      className="control"
                      id="postal"
                      name="postal"
                      type="text"
                      inputMode="numeric"
                      maxLength={4}
                      placeholder="Enter 4-digit postal code"
                      ref={postalRef}
                    />
                  ) : (
                    <div className="select-wrap">
                      <select
                        className="control"
                        id="postal"
                        name="postal"
                        disabled
                        ref={postalRef}
                      />
                      <Icon name="chevron-down" />
                    </div>
                  )}
                  <p className="field-error" id="postal-error" hidden></p>
                </div>
              </div>
              <div className="field mt-5" data-field="address">
                <label className="field-label" htmlFor="address">
                  Detailed address *
                </label>
                <textarea
                  className="control"
                  id="address"
                  name="address"
                  placeholder="Unit no., building, street, subdivision, and nearby landmark"
                  autoComplete="street-address"
                />
                <p className="field-error" id="address-error" hidden></p>
              </div>
            </div>
          </section>
        </div>
        <div className="form-footer">
          <p className="form-footer-note" id="footer-note" ref={footerNoteRef}>
            You can review your details before submitting.
          </p>
          <div className="form-footer-actions">
            <button type="submit" className="btn-primary btn-full btn-full-sm">
              Continue
            </button>
          </div>
        </div>
      </form>
    </OnboardingShell>
  );
}