import { useRef, useCallback } from 'react';

const CONTROL_SELECTOR =
  'input:not([type=radio]):not([type=checkbox]):not([type=file]), select, textarea';

export function applyErrors(root, errors) {
  if (!root) return;
  root.querySelectorAll('[data-field]').forEach((field) => {
    const key = field.dataset.field;
    const msg = errors[key];
    const errEl = field.querySelector('.field-error, .auth-error');
    field.classList.toggle('is-invalid', Boolean(msg));
    if (errEl) {
      errEl.hidden = !msg;
      errEl.textContent = msg || '';
    }
    field.querySelectorAll(CONTROL_SELECTOR + ', input[type=file]').forEach((ctrl) => {
      if (msg && errEl) {
        ctrl.setAttribute('aria-invalid', 'true');
        ctrl.setAttribute('aria-describedby', errEl.id);
      } else {
        ctrl.removeAttribute('aria-invalid');
        ctrl.removeAttribute('aria-describedby');
      }
    });
  });
}

export function fillSelect(select, options, placeholder) {
  if (!select) return;
  const prev = select.value;
  select.innerHTML = '';
  const first = document.createElement('option');
  first.value = '';
  first.textContent = placeholder;
  select.appendChild(first);
  options.forEach((option) => {
    const opt = document.createElement('option');
    opt.value = typeof option === 'string' ? option : option.value;
    opt.textContent = typeof option === 'string' ? option : option.label;
    select.appendChild(opt);
  });
  select.value = options.some((option) => (
    (typeof option === 'string' ? option : option.value) === prev
  )) ? prev : '';
}

export function bindPhone(input) {
  if (!input) return;
  const handleInput = () => {
    input.value = formatPhMobile(input.value);
  };
  input.addEventListener('input', handleInput);
  return () => input.removeEventListener('input', handleInput);
}

export function bindDigits(input, maxLength) {
  if (!input) return;
  const handleInput = () => {
    input.value = input.value.replace(/\D/g, '').slice(0, maxLength);
  };
  input.addEventListener('input', handleInput);
  return () => input.removeEventListener('input', handleInput);
}

export function bindUpload(id, onChange) {
  const input = document.getElementById(id);
  if (!input) return { getFile: () => null, getLocalError: () => '' };
  const box = input.closest('.upload');
  const title = box ? box.querySelector('.upload-title') : null;
  const sub = box ? box.querySelector('.upload-sub') : null;
  const accepted = ['image/jpeg', 'image/png', 'application/pdf'];
  const maxBytes = 20 * 1024 * 1024;
  let file = null;
  let localError = '';

  const accept = (next) => {
    if (!next) return;
    if (accepted.indexOf(next.type) < 0) {
      localError = 'Use a JPG, JPEG, PNG or PDF file.';
    } else if (next.size > maxBytes) {
      localError = 'File is larger than 20 MB.';
    } else {
      localError = '';
      file = next;
      if (title) title.textContent = next.name;
      if (sub) sub.textContent = 'Click to replace';
      if (box) box.classList.add('has-file');
    }
    if (onChange) onChange();
  };

  const handlers = {
    change: () => accept(input.files && input.files[0]),
    dragover: (e) => { e.preventDefault(); if (box) box.classList.add('is-dragging'); },
    dragleave: () => { if (box) box.classList.remove('is-dragging'); },
    drop: (e) => {
      e.preventDefault();
      if (box) box.classList.remove('is-dragging');
      accept(e.dataTransfer.files && e.dataTransfer.files[0]);
    },
  };
  input.addEventListener('change', handlers.change);
  if (box) {
    box.addEventListener('dragover', handlers.dragover);
    box.addEventListener('dragleave', handlers.dragleave);
    box.addEventListener('drop', handlers.drop);
  }

  return {
    getFile: () => file,
    getLocalError: () => localError,
    destroy: () => {
      input.removeEventListener('change', handlers.change);
      if (box) {
        box.removeEventListener('dragover', handlers.dragover);
        box.removeEventListener('dragleave', handlers.dragleave);
        box.removeEventListener('drop', handlers.drop);
      }
    },
  };
}

export function showBanner(banner, title, bodyHtml) {
  if (!banner) return;
  const titleEl = banner.querySelector('.form-banner-title-text');
  const bodyEl = banner.querySelector('.form-banner-body');
  if (titleEl) titleEl.textContent = title;
  if (bodyEl) bodyEl.innerHTML = bodyHtml;
  banner.hidden = false;
}

export function focusBanner(banner) {
  if (!banner) return;
  requestAnimationFrame(() => {
    banner.scrollIntoView({ behavior: 'smooth', block: 'center' });
    banner.focus({ preventScroll: true });
  });
}

export function useForms() {
  const bannerRef = useRef(null);
  const applyFormErrors = useCallback((root, errors) => applyErrors(root, errors), []);
  const fillSelectCallback = useCallback((select, options, placeholder) => fillSelect(select, options, placeholder), []);
  const bindPhoneCallback = useCallback((input) => bindPhone(input), []);
  const bindDigitsCallback = useCallback((input, maxLength) => bindDigits(input, maxLength), []);
  const bindUploadCallback = useCallback((id, onChange) => bindUpload(id, onChange), []);
  const showBannerCallback = useCallback((banner, title, bodyHtml) => showBanner(banner, title, bodyHtml), []);
  const focusBannerCallback = useCallback((banner) => focusBanner(banner), []);

  return {
    bannerRef,
    applyErrors: applyFormErrors,
    fillSelect: fillSelectCallback,
    bindPhone: bindPhoneCallback,
    bindDigits: bindDigitsCallback,
    bindUpload: bindUploadCallback,
    showBanner: showBannerCallback,
    focusBanner: focusBannerCallback,
  };
}

function formatPhMobile(v) {
  const d = v.replace(/\D/g, '').slice(0, 10);
  return [d.slice(0, 3), d.slice(3, 6), d.slice(6)].filter(Boolean).join(' ');
}
