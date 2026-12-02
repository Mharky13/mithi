import { useState, useCallback, useRef, useEffect } from 'react';
import {
  applyErrors as formsApplyErrors,
  fillSelect,
  bindPhone,
  bindDigits,
  bindUpload,
  showBanner,
  focusBanner,
} from './useForms';
import {
  REGIONS,
  getProvinces,
  getCities,
  getCity,
  isEmail,
  isPhMobile,
  isOtp,
  isZip,
  isTin,
  formatTin,
  escapeHtml,
} from './sellerData';

const DOCUMENT_TYPES = [
  'DTI Certificate of Business Name Registration',
  "Mayor's / Business Permit",
  'Barangay Business Clearance',
];
const ID_TYPES = ['Philippine National ID', 'Passport', "Driver's License", 'UMID', 'PRC ID', 'Postal ID'];
const SUFFIXES = ['Jr.', 'Sr.', 'II', 'III', 'IV'];

const GROUPS = [
  { label: 'Entity details', keys: ['lastName', 'firstName', 'businessName', 'region', 'province', 'city', 'barangay', 'address', 'zip'] },
  { label: 'Documents', keys: ['docType', 'idType', 'primaryDoc', 'idFront'] },
  { label: 'Contact verification', keys: ['email', 'phone', 'emailOtp', 'phoneOtp'] },
  { label: 'Tax details', keys: ['tin', 'birCert'] },
  { label: 'Agreement', keys: ['agree'] },
];

const TEXT_IDS = [
  'lastName', 'firstName', 'middleName', 'suffix', 'businessName', 'region', 'province', 'city', 'barangay',
  'address', 'zip', 'docType', 'idType', 'email', 'phone', 'emailOtp', 'phoneOtp', 'tin',
];

const UPLOAD_IDS = ['primaryDoc', 'idFront', 'birCert', 'birSeal'];

export function useBusiness({ onSuccess }) {
  const [submitted, setSubmitted] = useState(false);
  const [otpSent, setOtpSent] = useState({ email: false, phone: false });
  const [errors, setErrors] = useState({});
  const [uploads, setUploads] = useState({});
  const formRef = useRef(null);
  const bannerRef = useRef(null);
  const detailsRef = useRef(null);
  const footerNoteRef = useRef(null);
  const agreeRef = useRef(null);

  const $ = useCallback((id) => document.getElementById(id), []);

  const later = useCallback(() => {
    const checked = formRef.current?.querySelector('input[name="timing"]:checked');
    return checked ? checked.value === 'later' : false;
  }, []);

  useEffect(() => {
    // static selects
    const suffixEl = $('suffix');
    const docTypeEl = $('docType');
    const idTypeEl = $('idType');
    if (suffixEl) fillSelect(suffixEl, SUFFIXES, 'Select suffix');
    if (docTypeEl) fillSelect(docTypeEl, DOCUMENT_TYPES, 'Select document type');
    if (idTypeEl) fillSelect(idTypeEl, ID_TYPES, 'Select government ID type');

    // uploads
    const next = {};
    UPLOAD_IDS.forEach((id) => {
      next[id] = bindUpload(id, () => { if (submitted) render(); });
    });
    setUploads(next);

    // masks
    const phoneEl = $('phone');
    if (phoneEl) bindPhone(phoneEl);
    bindDigits($('zip'), 4);
    bindDigits($('emailOtp'), 6);
    bindDigits($('phoneOtp'), 6);
    const tinEl = $('tin');
    if (tinEl) {
      tinEl.addEventListener('input', (e) => { e.target.value = formatTin(e.target.value); });
    }

    syncLocation();
    render();
  }, [submitted, render, syncLocation, $, bindDigits, bindPhone, bindUpload, fillSelect, formatTin]);

  const syncLocation = useCallback(() => {
    const region = $('region')?.value;
    const province = $('province')?.value;
    const city = getCity(region, province, $('city')?.value);
    fillSelect($('region'), REGIONS.map((r) => r.name), 'Select region');
    fillSelect($('province'), getProvinces(region).map((p) => p.name), 'Select province');
    fillSelect($('city'), getCities(region, province).map((c) => c.name), 'Select municipality');
    fillSelect($('barangay'), city ? city.barangays : [], 'Select barangay');
    const provinceEl = $('province');
    const cityEl = $('city');
    const barangayEl = $('barangay');
    if (provinceEl) provinceEl.disabled = !$('region')?.value;
    if (cityEl) cityEl.disabled = !$('province')?.value;
    if (barangayEl) barangayEl.disabled = !$('city')?.value;
  }, [$]);

  const bindLocationListeners = useCallback(() => {
    const regionEl = $('region');
    const provinceEl = $('province');
    const cityEl = $('city');
    if (regionEl) {
      regionEl.addEventListener('change', () => {
        $('province').value = ''; $('city').value = ''; $('barangay').value = '';
        syncLocation();
        if (submitted) render();
      });
    }
    if (provinceEl) {
      provinceEl.addEventListener('change', () => {
        $('city').value = ''; $('barangay').value = '';
        syncLocation();
        if (submitted) render();
      });
    }
    if (cityEl) {
      cityEl.addEventListener('change', () => {
        $('barangay').value = '';
        const city = getCity($('region')?.value, $('province')?.value, $('city')?.value);
        syncLocation();
        if (!$('zip')?.value && city) $('zip').value = city.postal;
        if (submitted) render();
      });
    }
  }, [$, syncLocation, submitted, render]);

  const updateOtpButtons = useCallback(() => {
    const emailBtn = $('emailOtpBtn');
    const phoneBtn = $('phoneOtpBtn');
    if (emailBtn) emailBtn.disabled = !isEmail($('email')?.value);
    if (phoneBtn) phoneBtn.disabled = !isPhMobile($('phone')?.value);
  }, [$]);

  const bindOtp = useCallback((kind) => {
    const btn = $(kind + 'OtpBtn');
    if (!btn) return;
    btn.addEventListener('click', () => {
      setOtpSent((prev) => ({ ...prev, [kind]: true }));
      btn.textContent = 'Resend';
      const note = $(kind + '-note');
      if (note) note.hidden = false;
    });
  }, [$]);

  const values = useCallback(() => {
    const v = {};
    TEXT_IDS.forEach((id) => {
      const el = $(id);
      v[id] = el ? el.value : '';
    });
    return v;
  }, [$]);

  const validate = useCallback(() => {
    const t = values();
    const e = {};
    const laterFlag = later();
    const agree = agreeRef.current;
    if (!agree?.checked) e.agree = 'Confirm the details and accept the terms to submit.';
    if (laterFlag) return e;

    if (!t.lastName.trim()) e.lastName = 'Enter your last name.';
    if (!t.firstName.trim()) e.firstName = 'Enter your first name.';
    if (!t.businessName.trim()) e.businessName = "Enter the name on your registration document.";
    if (!t.region) e.region = 'Select your region.';
    if (!t.province) e.province = 'Select your province.';
    if (!t.city) e.city = 'Select a municipality / city.';
    if (!t.barangay) e.barangay = 'Select your barangay.';
    if (t.address.trim().length < 5) e.address = 'Enter your registered business address.';
    if (!isZip(t.zip)) e.zip = 'Enter a 4-digit ZIP code.';
    if (!t.docType) e.docType = 'Select your registration document type.';
    if (!t.idType) e.idType = 'Select the ID type you will upload.';
    const up = uploads;
    if (!up.primaryDoc?.getFile()) e.primaryDoc = 'Upload your business registration document.';
    if (!up.idFront?.getFile()) e.idFront = 'Upload the front of your government photo ID.';
    if (!isEmail(t.email)) e.email = 'Enter a valid business email address.';
    if (!isPhMobile(t.phone)) e.phone = 'Enter a valid Philippine mobile number.';
    if (!isOtp(t.emailOtp)) e.emailOtp = 'Enter the code sent to your email.';
    if (!isOtp(t.phoneOtp)) e.phoneOtp = 'Enter the code sent to your phone.';
    if (!isTin(t.tin)) e.tin = 'Enter your 9-digit TIN and branch code.';
    if (!up.birCert?.getFile()) e.birCert = 'Upload your BIR Certificate of Registration.';
    return e;
  }, [later, values, uploads, isEmail, isPhMobile, isOtp, isZip, isTin]);

  const render = useCallback(() => {
    const details = detailsRef.current;
    if (details) details.hidden = later();
    updateOtpButtons();
    const errs = submitted ? validate() : {};
    const count = Object.keys(errs).length;
    const shown = { ...errs };
    Object.keys(uploads).forEach((id) => {
      const local = uploads[id]?.getLocalError();
      if (local) shown[id] = local;
    });
    const form = formRef.current;
    if (form) formsApplyErrors(form, shown);

    const agree = agreeRef.current;
    if (errs.agree) {
      agree?.setAttribute('aria-invalid', 'true');
      agree?.setAttribute('aria-describedby', 'agree-error');
    } else {
      agree?.removeAttribute('aria-invalid');
      agree?.removeAttribute('aria-describedby');
    }

    const banner = bannerRef.current;
    const footerNote = footerNoteRef.current;
    if (count > 0) {
      const breakdown = GROUPS
        .map((g) => ({ label: g.label, count: g.keys.filter((k) => errs[k]).length }))
        .filter((g) => g.count > 0)
        .map((g) => `${g.label} (${g.count})`)
        .join(' · ');
      if (banner) {
        showBanner(
          banner,
          `Review ${count} item${count === 1 ? '' : 's'} before submitting`,
          `<p>Complete the highlighted fields, uploads and agreement below.</p><p class="banner-breakdown">${escapeHtml(breakdown)}</p>`
        );
      }
      if (footerNote) footerNote.textContent = 'Resolve the highlighted items before submitting.';
    } else {
      if (banner) banner.hidden = true;
      if (footerNote) footerNote.textContent = 'Review your information before you submit.';
    }
    setErrors(errs);
    return errs;
  }, [submitted, later, updateOtpButtons, validate, uploads, formsApplyErrors, GROUPS, escapeHtml, showBanner]);

  useEffect(() => {
    bindLocationListeners();
    bindOtp('email');
    bindOtp('phone');
  }, [bindLocationListeners, bindOtp]);

  const handleSubmit = useCallback(
    (e) => {
      e.preventDefault();
      setSubmitted(true);
      if (Object.keys(render()).length === 0) {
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
    else updateOtpButtons();
  }, [submitted, render, updateOtpButtons]);

  const handleChange = useCallback(render, [render]);

  return {
    formRef,
    bannerRef,
    detailsRef,
    footerNoteRef,
    agreeRef,
    $,
    submitted,
    otpSent,
    errors,
    handleSubmit,
    handleInput,
    handleChange,
    render,
  };
}
