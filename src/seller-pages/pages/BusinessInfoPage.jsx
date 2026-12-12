import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import OnboardingShell from "../components/OnboardingShell";
import Icon from "../components/Icon";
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
  getProvinces,
  getCities,
  getCity,
  formatTin,
  escapeHtml,
} from "../hooks/sellerData";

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
const GROUPS = [
  {
    label: "Entity details",
    keys: [
      "firstName",
      "lastName",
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
  {
    label: "Contact verification",
    keys: ["email", "phone", "emailOtp", "phoneOtp"],
  },
  { label: "Tax details", keys: ["tin", "birCert"] },
  { label: "Submission", keys: ["businessSubmission"] },
  { label: "Agreement", keys: ["agree"] },
];
const UPLOAD_IDS = ["primaryDoc", "idFront", "birCert", "birSeal"];

const VERIFICATION_STORAGE_KEY = "mithi_seller_verification";
const DEFAULT_BACKEND_URL = "https://mithi-kgae.onrender.com";
const API_BASE = (
  (import.meta.env.VITE_API_BASE_URL || "").trim() || DEFAULT_BACKEND_URL
).replace(/\/+$/, "");
const SELLER_APPLICATION_ENDPOINT = `${API_BASE}/Seller/seller_application.php?action=submit`;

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

  useEffect(() => {
    const form = formRef.current;
    const banner = bannerRef.current;
    const details = detailsRef.current;
    const footerNote = footerNoteRef.current;
    const agree = agreeRef.current;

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
    bindDigits($("emailOtp"), 6);
    bindDigits($("phoneOtp"), 6);
    const tinEl = $("tin");
    if (tinEl)
      tinEl.addEventListener("input", (e) => {
        e.target.value = formatTin(e.target.value);
      });

    const validate = () => {
      const e = {};
      const isDeferred = later();
      if (isDeferred) return e;

      const firstName = ($("firstName")?.value || "").trim();
      const lastName = ($("lastName")?.value || "").trim();
      const businessName = ($("businessName")?.value || "").trim();
      const region = ($("region")?.value || "").trim();
      const province = ($("province")?.value || "").trim();
      const city = ($("city")?.value || "").trim();
      const barangay = ($("barangay")?.value || "").trim();
      const address = ($("address")?.value || "").trim();
      const zip = ($("zip")?.value || "").trim();
      const docType = ($("docType")?.value || "").trim();
      const idType = ($("idType")?.value || "").trim();
      const email = ($("email")?.value || "").trim();
      const phone = ($("phone")?.value || "").trim();
      const tin = ($("tin")?.value || "").trim();

      if (!firstName) e.firstName = "Enter your first name.";
      if (!lastName) e.lastName = "Enter your last name.";
      if (!businessName) e.businessName = "Enter your business or trade name.";
      if (!region) e.region = "Select a region.";
      if (!province) e.province = "Select a province.";
      if (!city) e.city = "Select a municipality or city.";
      if (!barangay) e.barangay = "Select a barangay.";
      if (!address) e.address = "Enter your registered address.";
      if (!zip) e.zip = "Enter your zip code.";
      if (!docType) e.docType = "Select a primary business document type.";
      if (!idType) e.idType = "Select a government ID type.";
      if (!$("primaryDoc")?.files?.length)
        e.primaryDoc = "Upload your primary business document.";
      if (!$("idFront")?.files?.length)
        e.idFront = "Upload the front of your government ID.";
      if (!email) e.email = "Enter your business email.";
      if (!phone) e.phone = "Enter your business phone number.";
      if (!tin) e.tin = "Enter your TIN.";
      if (!agree?.checked)
        e.agree = "Confirm the details and accept the terms to submit.";

      return e;
    };

    const syncLocation = () => {
      const region = $("region")?.value;
      const province = $("province")?.value;
      const city = getCity(region, province, $("city")?.value);
      fillSelect(
        $("region"),
        REGIONS.map((r) => r.name),
        "Select region",
      );
      fillSelect(
        $("province"),
        getProvinces(region).map((p) => p.name),
        "Select province",
      );
      fillSelect(
        $("city"),
        getCities(region, province).map((c) => c.name),
        "Select municipality",
      );
      fillSelect($("barangay"), city ? city.barangays : [], "Select barangay");
      const provinceEl = $("province");
      const cityEl = $("city");
      const barangayEl = $("barangay");
      if (provinceEl) provinceEl.disabled = !$("region")?.value;
      if (cityEl) cityEl.disabled = !$("province")?.value;
      if (barangayEl) barangayEl.disabled = !$("city")?.value;
    };
    syncLocation();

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
            `<p>Complete the highlighted fields, uploads and agreement below.</p><p class="banner-breakdown">${escapeHtml(breakdown)}</p>`,
          );
        }
        if (footerNote)
          footerNote.textContent =
            "Resolve the highlighted items before submitting.";
      } else {
        if (banner) banner.hidden = true;
        if (footerNote)
          footerNote.textContent = "Review your information before you submit.";
      }
      return errors;
    };

    const bindLocation = () => {
      const regionEl = $("region");
      const provinceEl = $("province");
      const cityEl = $("city");
      if (regionEl)
        regionEl.addEventListener("change", () => {
          $("province").value = "";
          $("city").value = "";
          $("barangay").value = "";
          syncLocation();
          if (submittedRef.current) render();
        });
      if (provinceEl)
        provinceEl.addEventListener("change", () => {
          $("city").value = "";
          $("barangay").value = "";
          syncLocation();
          if (submittedRef.current) render();
        });
      if (cityEl)
        cityEl.addEventListener("change", () => {
          $("barangay").value = "";
          const c = getCity(
            $("region")?.value,
            $("province")?.value,
            $("city")?.value,
          );
          syncLocation();
          if (!$("zip")?.value && c) $("zip").value = c.postal;
          if (submittedRef.current) render();
        });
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
        form?.querySelector('input[name="sellerType"]:checked')?.value || "",
      );
      formData.append("registered_name", registeredName);
      formData.append("region", ($("region")?.value || "").trim());
      formData.append("province", ($("province")?.value || "").trim());
      formData.append("municipality", ($("city")?.value || "").trim());
      formData.append("barangay", ($("barangay")?.value || "").trim());
      formData.append("zip_code", ($("zip")?.value || "").trim());
      formData.append("business_email", ($("email")?.value || "").trim());
      formData.append("business_phone", ($("phone")?.value || "").trim());
      formData.append(
        "vat_status",
        form?.querySelector('input[name="vat"]:checked')?.value || "",
      );
      formData.append(
        "sworn_declaration",
        form?.querySelector('input[name="sworn"]:checked')?.value || "",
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
            "Backend did not save the application. Check VITE_API_BASE_URL on Render so it points to your PHP backend service.";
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

        if (choseLater) {
          saveVerificationState(
            "deferred",
            `3-day seller trial active (${trialDays} day${trialDays === 1 ? "" : "s"} left) while awaiting admin approval. Complete your business info anytime; if unapproved after 3 days, your account reverts to customer and your products are hidden.`,
            {
              applicationId: data.applicationId,
              hasSellerAccess,
              isTrialActive,
              trialEndsAt,
            },
          );
          navigate("/seller/dashboard", {
            state: {
              verificationStatus: "deferred",
              isApprovedSeller: false,
              hasSellerAccess,
              isTrialActive,
              trialEndsAt,
              applicationId: data.applicationId,
            },
          });
        } else {
          saveVerificationState(
            "pending",
            `3-day seller trial active (${trialDays} day${trialDays === 1 ? "" : "s"} left) while awaiting admin approval. If unapproved after 3 days, your account reverts to customer and your products are hidden.`,
            {
              applicationId: data.applicationId,
              hasSellerAccess,
              isTrialActive,
              trialEndsAt,
            },
          );
          navigate("/seller/dashboard", {
            state: {
              verificationStatus: "pending",
              isApprovedSeller: false,
              hasSellerAccess,
              isTrialActive,
              trialEndsAt,
              applicationId: data.applicationId,
              justSubmittedNow: true,
            },
          });
        }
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
            Choose Submit Now or Submit Later to start a 3-day seller trial while
            awaiting admin approval. If unapproved after 3 days, your account
            reverts to customer and your products are hidden.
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
              <span aria-hidden="true">! </span>
              <span className="form-banner-title-text"></span>
            </p>
            <div className="form-banner-body"></div>
          </div>
          <section
            className="section-card"
            aria-labelledby="submit-business-information-title"
          >
            <h2 id="submit-business-information-title">
              Submit business information
            </h2>
            <p className="section-desc">
              Choose when you’d like to provide your business registration
              details.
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
                  <p className="radio-aside">
                    Both options start a 3-day seller trial while awaiting admin
                    approval. You can complete your details anytime.
                  </p>
                </div>
              </fieldset>
            </div>
          </section>
          <div
            className="form-stack flush"
            id="business-details"
            ref={detailsRef}
          >
            <section
              className="section-card"
              aria-labelledby="entity-information-title"
            >
              <h2 id="entity-information-title">Entity information</h2>
              <p className="section-desc">
                Use the details exactly as they appear on your registration
                documents.
              </p>
              <div className="section-body">
                <fieldset className="radio-group">
                  <legend>Seller type *</legend>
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
                      <span className="radio-label">
                        One Person Corporation
                      </span>
                    </label>
                  </div>
                </fieldset>
                <p className="sub-heading mt-6">Individual registered name</p>
                <div className="form-grid g-sm-2 g-lg-4 mt-3">
                  <div className="field" data-field="firstName">
                    <label className="field-label" htmlFor="firstName">
                      First name *
                    </label>
                    <input
                      className="control"
                      id="firstName"
                      name="firstName"
                      type="text"
                      placeholder="First name"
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
                      placeholder="Last name"
                      autoComplete="family-name"
                    />
                    <p className="field-error" id="lastName-error" hidden></p>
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
                      autoComplete="additional-name"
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
                    Business name / Trade name *
                  </label>
                  <input
                    className="control"
                    id="businessName"
                    name="businessName"
                    type="text"
                    placeholder="Enter your registered business or trade name"
                  />
                  <p className="field-error" id="businessName-error" hidden></p>
                </div>
                <p className="sub-heading mt-7">General location</p>
                <div className="form-grid g-sm-2 g-lg-4 mt-3">
                  <div className="field" data-field="region">
                    <label className="field-label" htmlFor="region">
                      Region *
                    </label>
                    <div className="select-wrap">
                      <select className="control" id="region" name="region" />
                      <Icon name="chevron-down" />
                    </div>
                    <p className="field-error" id="region-error" hidden></p>
                  </div>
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
                      />
                      <Icon name="chevron-down" />
                    </div>
                    <p className="field-error" id="province-error" hidden></p>
                  </div>
                  <div className="field" data-field="city">
                    <label className="field-label" htmlFor="city">
                      Municipality / City *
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
                    <p className="field-error" id="city-error" hidden></p>
                  </div>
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
                      />
                      <Icon name="chevron-down" />
                    </div>
                    <p className="field-error" id="barangay-error" hidden></p>
                  </div>
                </div>
                <div className="form-grid g-lg-4 mt-5">
                  <div className="field lg-span-3" data-field="address">
                    <label className="field-label" htmlFor="address">
                      Registered address *
                    </label>
                    <input
                      className="control"
                      id="address"
                      name="address"
                      type="text"
                      placeholder="Unit no., building, street, and subdivision"
                      autoComplete="street-address"
                    />
                    <p className="field-error" id="address-error" hidden></p>
                  </div>
                  <div className="field" data-field="zip">
                    <label className="field-label" htmlFor="zip">
                      Zip code *
                    </label>
                    <input
                      className="control"
                      id="zip"
                      name="zip"
                      type="text"
                      placeholder="e.g. 1000"
                      inputMode="numeric"
                      maxLength="4"
                      autoComplete="postal-code"
                    />
                    <p className="field-error" id="zip-error" hidden></p>
                  </div>
                </div>
              </div>
            </section>
            <section
              className="section-card"
              aria-labelledby="business-documents-title"
            >
              <h2 id="business-documents-title">Business documents</h2>
              <p className="section-desc">
                Document storage is not configured yet. You can provide these
                documents later.
              </p>
              <div className="section-body">
                <div className="form-grid g-md-2">
                  <div className="field" data-field="docType">
                    <label className="field-label" htmlFor="docType">
                      Primary business document type *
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
                      Primary business document *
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
                        JPG, JPEG, PNG or PDF · Maximum 20 MB
                      </span>
                    </label>
                    <p className="field-error" id="primaryDoc-error" hidden></p>
                  </div>
                  <div className="field" data-field="idFront">
                    <label className="field-label" htmlFor="idFront">
                      Government ID (w/ Photo) — Front *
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
                        JPG, JPEG, PNG or PDF · Maximum 20 MB
                      </span>
                    </label>
                    <p className="field-error" id="idFront-error" hidden></p>
                  </div>
                </div>
              </div>
            </section>
            <section
              className="section-card"
              aria-labelledby="business-contact-verification-title"
            >
              <h2 id="business-contact-verification-title">
                Business contact &amp; verification
              </h2>
              <p className="section-desc">
                OTP delivery is not configured yet. You can provide these
                details later.
              </p>
              <div className="section-body">
                <div className="form-grid g-md-2">
                  <div className="field" data-field="email">
                    <label className="field-label" htmlFor="email">
                      Business email *
                    </label>
                    <div className="otp-row">
                      <div className="grow">
                        <input
                          className="control"
                          id="email"
                          name="email"
                          type="email"
                          placeholder="name@business.com"
                          autoComplete="email"
                        />
                      </div>
                      <button
                        type="button"
                        className="btn-otp"
                        id="emailOtpBtn"
                        disabled
                      >
                        OTP unavailable
                      </button>
                    </div>
                    <p className="field-error" id="email-error" hidden></p>
                    <p className="field-note" id="email-note" role="status">
                      OTP delivery is not configured. Select Submit Later to
                      continue.
                    </p>
                  </div>
                  <div className="field" data-field="phone">
                    <label className="field-label" htmlFor="phone">
                      Business phone number *
                    </label>
                    <div className="otp-row">
                      <div className="grow">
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
                          />
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn-otp"
                        id="phoneOtpBtn"
                        disabled
                      >
                        OTP unavailable
                      </button>
                    </div>
                    <p className="field-error" id="phone-error" hidden></p>
                    <p className="field-note" id="phone-note" role="status">
                      OTP delivery is not configured. Select Submit Later to
                      continue.
                    </p>
                  </div>
                  <div className="field" data-field="emailOtp">
                    <label className="field-label" htmlFor="emailOtp">
                      Business email verification *
                    </label>
                    <input
                      className="control"
                      id="emailOtp"
                      name="emailOtp"
                      type="text"
                      placeholder="Enter 6-digit email OTP"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                    />
                    <p className="field-error" id="emailOtp-error" hidden></p>
                  </div>
                  <div className="field" data-field="phoneOtp">
                    <label className="field-label" htmlFor="phoneOtp">
                      Business phone number verification *
                    </label>
                    <input
                      className="control"
                      id="phoneOtp"
                      name="phoneOtp"
                      type="text"
                      placeholder="Enter 6-digit SMS OTP"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                    />
                    <p className="field-error" id="phoneOtp-error" hidden></p>
                  </div>
                </div>
              </div>
            </section>
            <section
              className="section-card"
              aria-labelledby="tax-information-title"
            >
              <h2 id="tax-information-title">Tax information</h2>
              <p className="section-desc">
                Provide your tax details as registered with the Bureau of
                Internal Revenue.
              </p>
              <div className="section-body">
                <div className="form-grid g-md-2">
                  <div className="field" data-field="tin">
                    <label className="field-label" htmlFor="tin">
                      Taxpayer Identification Number (TIN) *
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
                </div>
                <p className="help-text">
                  Your 9-digit TIN and 3 to 5 digit branch code. Please use
                  &ldquo;000&rdquo; as your branch code if you don&apos;t have
                  one (e.g. 999-999-999-000).
                </p>
                <fieldset className="radio-group mt-8">
                  <legend>Value Added Tax registration status *</legend>
                  <div className="radio-options">
                    <label className="radio-card w-200-sm">
                      <input
                        className="sr-only"
                        type="radio"
                        name="vat"
                        value="vat"
                        defaultChecked
                      />
                      <span className="radio-dot" aria-hidden="true"></span>
                      <span className="radio-label">VAT Registered</span>
                    </label>
                    <label className="radio-card w-200-sm">
                      <input
                        className="sr-only"
                        type="radio"
                        name="vat"
                        value="non-vat"
                      />
                      <span className="radio-dot" aria-hidden="true"></span>
                      <span className="radio-label">Non-VAT Registered</span>
                    </label>
                  </div>
                </fieldset>
                <div className="form-grid g-md-2 mt-6">
                  <div className="field" data-field="birCert">
                    <label className="field-label" htmlFor="birCert">
                      BIR Certificate of Registration *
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
                          <span className="upload-sub">or drag and drop</span>
                        </span>
                      </span>
                      <span className="upload-hint">
                        JPG, JPEG, PNG or PDF · Maximum 20 MB
                      </span>
                    </label>
                    <p className="field-error" id="birCert-error" hidden></p>
                  </div>
                  <div className="field" data-field="birSeal">
                    <label className="field-label" htmlFor="birSeal">
                      BIR Registration Seal Badge (Optional)
                    </label>
                    <label className="upload" htmlFor="birSeal">
                      <input
                        className="sr-only"
                        id="birSeal"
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
                        JPG, JPEG, PNG or PDF · Maximum 20 MB
                      </span>
                    </label>
                    <p className="field-error" id="birSeal-error" hidden></p>
                  </div>
                </div>
                <fieldset className="radio-group mt-7">
                  <legend>Submit Sworn Declaration *</legend>
                  <div className="radio-options">
                    <label className="radio-card w-132">
                      <input
                        className="sr-only"
                        type="radio"
                        name="sworn"
                        value="yes"
                      />
                      <span className="radio-dot" aria-hidden="true"></span>
                      <span className="radio-label">Yes</span>
                    </label>
                    <label className="radio-card w-132">
                      <input
                        className="sr-only"
                        type="radio"
                        name="sworn"
                        value="no"
                        defaultChecked
                      />
                      <span className="radio-dot" aria-hidden="true"></span>
                      <span className="radio-label">No</span>
                    </label>
                  </div>
                </fieldset>
                <p className="notice">
                  Submission of Sworn Declaration is required to be exempted
                  from withholding tax if your total annual gross remittance is
                  less than or equal to ₱500,000.00.
                </p>
              </div>
            </section>
          </div>
          <section
            className="section-card no-desc"
            aria-labelledby="agreement-title"
          >
            <h2 id="agreement-title">Agreement</h2>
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
                    I confirm that the information provided is accurate and I
                    agree to the{" "}
                    <a className="link-strong" href="#terms">
                      Terms of Service
                    </a>{" "}
                    and{" "}
                    <a className="link-strong" href="#privacy">
                      Privacy Policy
                    </a>
                    .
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