import { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import SellerShell from '../components/SellerShell';
import Icon from '../components/Icon';
import { sellerApi } from '../../api/auth';
import {
  applyErrors as formsApplyErrors,
  fillSelect,
  bindDigits,
  showBanner,
  focusBanner,
} from '../hooks/useForms';

const MAX_PHOTOS = 4;
const MAX_OPTIONS = 4;
const MAX_BYTES = 5 * 1024 * 1024;
const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp'];
const PREFS = [
  { key: 'ratings', label: 'Allow ratings' },
  { key: 'stock', label: 'Show stock left' },
  { key: 'comments', label: 'With comments' },
  { key: 'media', label: 'With media' },
];

const FIELD_LABELS = {
  name: 'Product name',
  cover: 'Product cover',
  description: 'Description',
  category: 'Category',
  reorderLevel: 'Reorder level',
  reorderQty: 'Reorder quantity',
};

const iconCheck = () => '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
const iconX = () => '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
const iconPlus = () => '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/><path d="M12 5v14"/></svg>';
const iconCircle = () => '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/></svg>';
const iconImg = () => '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M16 5h6"/><path d="M19 2v6"/><path d="M21 11.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7.5"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/><circle cx="9" cy="9" r="2"/></svg>';

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function extractErrorInfo(error, fallbackMessage) {
  const status = error?.status ?? error?.response?.status ?? null;
  const rawMessage =
    error?.data?.message ||
    error?.response?.data?.message ||
    (typeof error?.message === 'string' && error.message.trim() !== '' ? error.message.trim() : '');

  const message =
    rawMessage ||
    (status === 401 || status === 403
      ? 'Your session expired. Refresh the page and try again.'
      : fallbackMessage);

  return { status, message };
}

export default function AddProductPage() {
  const formRef = useRef(null);
  const bannerRef = useRef(null);
  const nameRef = useRef(null);
  const descRef = useRef(null);
  const categoryRef = useRef(null);
  const reorderLevelRef = useRef(null);
  const reorderQtyRef = useRef(null);
  const skuRef = useRef(null);

  const stageRef = useRef(null);
  const thumbsRef = useRef(null);
  const photoInputRef = useRef(null);
  const previewImgRef = useRef(null);
  const previewNameRef = useRef(null);
  const previewPriceRef = useRef(null);
  const variantSummaryRef = useRef(null);
  const priceRangeRef = useRef(null);
  const selectedLineRef = useRef(null);
  const tagCountRef = useRef(null);
  const descriptionCountRef = useRef(null);
  const checklistRef = useRef(null);
  const optionsRef = useRef(null);
  const prefsRef = useRef(null);
  const tag1Ref = useRef(null);
  const tag2Ref = useRef(null);
  const tag3Ref = useRef(null);

  const notifyRef = useRef(null);
  const notifyCloseRef = useRef(null);
  const notifyViewRef = useRef(null);
  const notifyAnotherRef = useRef(null);
  const notifyThumbRef = useRef(null);
  const notifyNameRef = useRef(null);
  const notifyNoteRef = useRef(null);
  const notifyTitleRef = useRef(null);
  const notifyTextRef = useRef(null);
  const currentRef = useRef({});
  const openerRef = useRef(null);
  const pendingPhotoSlotRef = useRef(null);

  const [photos, setPhotos] = useState(new Array(MAX_PHOTOS).fill(null));
  const [active, setActive] = useState(0);
  const [options, setOptions] = useState([{ name: 'Single item', desc: 'Choose the individual item.', price: '', stock: 1 }]);
  const [selected, setSelected] = useState(0);
  const [prefs, setPrefs] = useState([true, false, true, true]);
  const [photoError, setPhotoError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [submitMode, setSubmitMode] = useState('Active');
  const submittingRef = useRef(false);

  const fmtPrice = useCallback((n) => '₱' + (Number.isInteger(n) ? n.toLocaleString('en-PH') : n.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })), []);
  const validPrice = useCallback((v) => /^\d+(\.\d{1,2})?$/.test(String(v).trim()) && parseFloat(v) > 0, []);
  const prices = useCallback(() => options.filter((o) => validPrice(o.price)).map((o) => parseFloat(o.price)), [options, validPrice]);
  const priceText = useCallback(() => {
    const p = prices();
    if (!p.length) return '₱0';
    const lo = Math.min(...p);
    const hi = Math.max(...p);
    return lo === hi ? fmtPrice(lo) : `${fmtPrice(lo)} – ${fmtPrice(hi)}`;
  }, [prices, fmtPrice]);
  const coverUrl = useCallback(() => {
    const first = photos.find(Boolean);
    return photos[0] ? photos[0].url : first ? first.url : '';
  }, [photos]);
  const productName = useCallback(() => (nameRef.current ? nameRef.current.value.trim() : ''), []);

  const measureCtxRef = useRef(null);
  const fitName = useCallback(() => {
    const input = nameRef.current;
    if (!input) return;
    const cs = getComputedStyle(input);
    if (!measureCtxRef.current) measureCtxRef.current = document.createElement('canvas').getContext('2d');
    measureCtxRef.current.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    const text = input.value || input.placeholder;
    input.style.width = Math.ceil(measureCtxRef.current.measureText(text).width) + 32 + 'px';
  }, []);

  const renderPhotos = useCallback(() => {
    const stage = stageRef.current;
    const thumbs = thumbsRef.current;
    if (!stage || !thumbs) return;
    const cur = photos[active];
    stage.classList.toggle('is-empty', !cur);
    if (cur) {
      const tools = [
        '<button type="button" data-act="replace">Replace</button>',
        active > 0 ? '<button type="button" data-act="cover">Make cover</button>' : '',
        '<button type="button" data-act="remove">Remove</button>',
      ].join('');
      stage.innerHTML = `<img src="${cur.url}" alt="${active === 0 ? 'Product cover' : 'Photo variation ' + active}"><div class="pp-stage-tools">${tools}</div>`;
    } else {
      stage.innerHTML = `<button type="button" class="pp-stage-empty" data-act="pick">${iconImg()}<strong>${active === 0 ? 'Add product cover' : 'Add photo variation ' + active}</strong><span>Click to browse or drop an image here</span></button>`;
    }
    thumbs.innerHTML = photos.map((p, i) => {
      const label = (i === 0 ? 'Cover photo' : 'Photo variation ' + i) + (p ? '' : ' (empty, add a photo)');
      const imgHtml = p ? `<img src="${p.url}" alt="" />` : iconImg();
      const badge = i === 0 ? '<span class="pp-thumb-badge">Cover</span>' : '';
      return `<button type="button" class="pp-thumb${i === active ? ' is-active' : ''}${p ? '' : ' is-empty'}" data-slot="${i}" aria-label="${label}"${i === active ? ' aria-current="true"' : ''}>${imgHtml}${badge}</button>`;
    }).join('');
  }, [photos, active]);

  const updatePreview = useCallback(() => {
    const container = previewImgRef.current;
    if (!container) return;
    const url = coverUrl();
    container.innerHTML = url ? `<img src="${url}" alt="" />` : iconImg();
  }, [coverUrl]);

  const updateDerived = useCallback(() => {
    const sel = options[selected];
    const name = productName();
    if (priceRangeRef.current) priceRangeRef.current.textContent = priceText();
    if (previewPriceRef.current) previewPriceRef.current.textContent = priceText();
    if (previewNameRef.current) previewNameRef.current.textContent = name || 'Product Name';
    if (variantSummaryRef.current) variantSummaryRef.current.textContent = `${options.length} ${options.length === 1 ? 'option' : 'options'} · ${sel.name || 'Untitled'}`;
    if (selectedLineRef.current) selectedLineRef.current.textContent = `Selected: ${sel.name || 'Untitled option'} · Stock ${sel.stock}`;
    document.querySelectorAll('.pp-stock-input').forEach((inp) => {
      if (document.activeElement !== inp) inp.value = sel.stock;
    });
    options.forEach((o, i) => {
      const el = document.querySelector(`[data-stock-for="${i}"]`);
      if (el) el.textContent = `Stock ${o.stock}`;
    });
    if (tagCountRef.current) tagCountRef.current.textContent = ([tag1Ref.current, tag2Ref.current, tag3Ref.current].map((el) => el ? el.value.trim() : '').filter(Boolean)).length;
    if (descriptionCountRef.current && descRef.current) descriptionCountRef.current.textContent = `${descRef.current.value.length}/400`;
    if (checklistRef.current) {
      const list = [
        { label: 'Cover photo added', done: Boolean(photos[0]) },
        { label: 'Name and description', done: productName().length >= 2 && (descRef.current ? descRef.current.value.trim().length : 0) >= 20 },
        { label: 'Price on every option', done: options.every((o) => validPrice(o.price)) },
        { label: 'Category chosen', done: Boolean(categoryRef.current ? categoryRef.current.value : '') },
      ];
      checklistRef.current.innerHTML = list.map((c) => `<li class="${c.done ? 'is-done' : ''}">${c.done ? iconCheck() : iconCircle()}${c.label}</li>`).join('');
    }
    updatePreview();
  }, [options, selected, priceText, productName, photos, validPrice, updatePreview]);

  const addFiles = useCallback((files, startSlot) => {
    const list = Array.prototype.slice.call(files || []);
    if (!list.length) return;
    let rejected = false;
    let first = -1;
    const next = photos.slice();
    list.forEach((file) => {
      if (ACCEPTED.indexOf(file.type) < 0 || file.size > MAX_BYTES) { rejected = true; return; }
      let slot = first < 0 ? startSlot : -1;
      if (first >= 0) {
        for (let i = 0; i < MAX_PHOTOS; i++) { if (!next[i]) { slot = i; break; } }
      }
      if (slot < 0) return;
      if (next[slot]) URL.revokeObjectURL(next[slot].url);
      next[slot] = { url: URL.createObjectURL(file), file };
      if (first < 0) first = slot;
    });
    if (first >= 0) setActive(first);
    setPhotos(next);
    setPhotoError(rejected ? 'Use a JPG, PNG or WEBP image up to 5 MB.' : '');
  }, [photos]);

  const renderOptions = useCallback(() => {
    const container = optionsRef.current;
    if (!container) return;
    const activeInput = container.contains(document.activeElement) ? document.activeElement : null;
    const activeId = activeInput ? activeInput.id : '';
    const selectionStart = activeInput && typeof activeInput.selectionStart === 'number' ? activeInput.selectionStart : null;
    const selectionEnd = activeInput && typeof activeInput.selectionEnd === 'number' ? activeInput.selectionEnd : null;
    const canRemove = options.length > 1;
    container.innerHTML = options.map((o, i) => {
      const sel = i === selected ? ' is-selected' : '';
      const rm = canRemove ? `<button type="button" class="pp-opt-remove" data-remove="${i}" aria-label="Remove option ${i + 1}">${iconX()}</button>` : '';
      return `<div class="pp-opt${sel}" data-i="${i}"><div class="pp-opt-head"><div class="field" data-field="opt-${i}-name"><label class="sr-only" for="opt-${i}-name">Option ${i + 1} name</label><input class="pp-in pp-in-name" id="opt-${i}-name" data-key="name" maxlength="30" placeholder="e.g. Single item" value="${escapeHtml(o.name)}" autocomplete="off"><p class="field-error" id="opt-${i}-name-error" hidden></p></div><span class="pp-opt-check" aria-hidden="true">${iconCheck()}</span>${rm}</div><div class="field"><label class="sr-only" for="opt-${i}-desc">Option ${i + 1} description</label><input class="pp-in" id="opt-${i}-desc" data-key="desc" maxlength="50" placeholder="Short description" value="${escapeHtml(o.desc)}" autocomplete="off"></div><div class="field" data-field="opt-${i}-price"><label class="sr-only" for="opt-${i}-price">Option ${i + 1} price in pesos</label><div class="pp-price-wrap"><span class="pp-price-sign" aria-hidden="true">₱</span><input class="pp-in pp-in-price" id="opt-${i}-price" data-key="price" inputmode="decimal" maxlength="9" placeholder="0" value="${escapeHtml(o.price)}" autocomplete="off"></div><p class="field-error" id="opt-${i}-price-error" hidden></p></div><p class="pp-opt-stock" data-stock-for="${i}">Stock ${o.stock}</p></div>`;
    }).join('') + (options.length < MAX_OPTIONS ? `<button type="button" class="pp-opt-add" id="add-option">${iconPlus()}Add option</button>` : '');
    if (activeId) {
      const replacement = document.getElementById(activeId);
      if (replacement && container.contains(replacement)) {
        replacement.focus();
        if (selectionStart !== null && typeof replacement.setSelectionRange === 'function') {
          replacement.setSelectionRange(selectionStart, selectionEnd);
        }
      }
    }
  }, [options, selected]);

  const renderPrefs = useCallback(() => {
    const container = prefsRef.current;
    if (!container) return;
    container.innerHTML = PREFS.map((p, i) => `<button type="button" class="pp-chip" data-pref="${i}" aria-pressed="${prefs[i]}">${p.label}</button>`).join('');
  }, [prefs]);

  const setStock = useCallback((n) => {
    const v = Math.max(0, Math.min(99999, n));
    setOptions((prev) => {
      const next = prev.slice();
      next[selected] = { ...next[selected], stock: v };
      return next;
    });
  }, [selected]);

  const validate = useCallback((mode) => {
    const e = {};
    const name = productName();
    if (name.length < 2) e.name = 'Enter a product name (at least 2 characters).';
    if (mode !== 'Draft' && !photos[0]) e.cover = 'Add a product cover photo.';
    if (mode !== 'Draft' && descRef.current && descRef.current.value.trim().length < 20) e.description = 'Add a short description (at least 20 characters).';
    if (!categoryRef.current || !categoryRef.current.value) e.category = 'Choose a category.';
    ['reorderLevel', 'reorderQty'].forEach((k) => {
      const el = document.getElementById(k);
      const v = el ? el.value.trim() : '';
      if (v && !/^\d+$/.test(v)) e[k] = 'Use whole numbers only.';
    });
    const seen = {};
    options.forEach((o, i) => {
      const n = o.name.trim();
      if (!n) e[`opt-${i}-name`] = 'Name this option.';
      else if (seen[n.toLowerCase()]) e[`opt-${i}-name`] = 'Option names must be different.';
      seen[n.toLowerCase()] = true;
      if (!validPrice(o.price)) e[`opt-${i}-price`] = 'Enter a price, e.g. 128.';
    });
    return e;
  }, [photos, options, validPrice, productName, categoryRef, descRef]);

  const renderErrors = useCallback((mode = submitMode, force = false) => {
    let errors = submitted || force ? validate(mode) : {};
    if (photoError) errors = { ...errors, cover: photoError };
    const form = formRef.current;
    if (form) formsApplyErrors(form, errors);
    if (submitted && !Object.keys(errors).length && bannerRef.current) bannerRef.current.hidden = true;
    return errors;
  }, [submitted, submitMode, photoError, validate]);

  const bannerList = useCallback((errors) => {
    const labels = Object.keys(errors).map((k) => {
      const m = k.match(/^opt-(\d+)-(name|price)$/);
      if (m) return `Option ${Number(m[1]) + 1} ${m[2]}`;
      return FIELD_LABELS[k] || k;
    });
    return 'Please check: ' + labels.join(', ') + '.';
  }, []);

  const buildRow = useCallback((status, sku = '') => {
    const p = prices();
    const totalStock = options.reduce((s, o) => s + (Number(o.stock) || 0), 0);
    const desc = descRef.current ? descRef.current.value.trim() : '';
    return {
      sku,
      name: productName(),
      description: desc.length > 60 ? desc.slice(0, 57) + '…' : desc,
      category: (categoryRef.current ? categoryRef.current.value : '') || 'Uncategorized',
      price: p.length ? Math.min(...p) : 0,
      stock: totalStock,
      reorderLevel: parseInt((document.getElementById('reorderLevel')?.value || ''), 10) || 0,
      reorderQty: parseInt((document.getElementById('reorderQty')?.value || ''), 10) || 0,
      status,
    };
  }, [options, prices, productName, descRef, categoryRef]);

  const imgOrIcon = useCallback((url) => url ? `<img src="${url}" alt="" />` : iconImg(), []);

  const openNotify = useCallback((row, mode, saved) => {
    const notify = notifyRef.current;
    openerRef.current = document.activeElement;
    const live = row.status === 'Active';
    if (notifyTitleRef.current) notifyTitleRef.current.textContent = live ? 'Product added, Sis!' : 'Saved as draft, Sis!';
    if (notifyTextRef.current) notifyTextRef.current.textContent = live
      ? 'Your active listing is now available in the homepage catalog.'
      : 'Your draft is saved. Finish it and publish whenever you’re ready.';
    if (notifyNameRef.current) notifyNameRef.current.textContent = row.name;
    if (notifyNoteRef.current) notifyNoteRef.current.textContent = (saved ? 'Your product is in your catalog as ' : 'Not stored in this browser. Status: ') + row.status + '.';
    if (notifyThumbRef.current) notifyThumbRef.current.innerHTML = imgOrIcon(coverUrl());
    if (notify) notify.hidden = false;
    document.body.style.overflow = 'hidden';
    if (notifyViewRef.current) notifyViewRef.current.focus();
  }, [coverUrl, imgOrIcon]);

  const closeNotify = useCallback(() => {
    if (notifyRef.current) notifyRef.current.hidden = true;
    document.body.style.overflow = '';
    if (openerRef.current && openerRef.current.focus) openerRef.current.focus();
  }, []);

  const notifyClick = useCallback((e) => {
    if (e.target === notifyRef.current) closeNotify();
  }, [closeNotify]);

  const notifyKeydown = useCallback((e) => {
    if (e.key === 'Escape') { closeNotify(); return; }
    if (e.key !== 'Tab') return;
    const dialog = notifyRef.current?.querySelector('.pp-notify');
    if (!dialog) return;
    const f = Array.prototype.slice.call(dialog.querySelectorAll('button, a[href]'));
    const first = f[0];
    const last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }, [closeNotify]);

  // --- mount-once DOM wiring ---
  useEffect(() => {
    let isMounted = true;
    const form = formRef.current;
    const category = categoryRef.current;
    const reorderLevel = reorderLevelRef.current;
    const reorderQty = reorderQtyRef.current;
    const stage = stageRef.current;
    const thumbs = thumbsRef.current;
    const photoInput = photoInputRef.current;
    const nameInput = nameRef.current;
    const optionsEl = optionsRef.current;
    const prefsEl = prefsRef.current;
    const notifyEl = notifyRef.current;
    const notifyCloseEl = notifyCloseRef.current;
    const notifyAnotherEl = notifyAnotherRef.current;

    sellerApi.categories()
      .then((res) => {
        if (!isMounted || !category) return;
        const list = Array.isArray(res?.data) ? res.data : [];
        fillSelect(
          category,
          list.map((item) => ({
            value: String(item.id),
            label: item.name,
          })),
          'Choose a category'
        );
      })
      .catch((error) => {
        if (!isMounted || !bannerRef.current) return;
        const info = extractErrorInfo(error, 'Could not load categories. Please try again.');
        showBanner(bannerRef.current, 'Could not load categories', escapeHtml(info.message));
      });

    bindDigits(reorderLevel, 6);
    bindDigits(reorderQty, 6);

    fitName();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitName);

    const onStageClick = (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const act = btn.dataset.act;
      if (act === 'pick' || act === 'replace') {
        pendingPhotoSlotRef.current = currentRef.current.active;
        photoInput.value = '';
        photoInput.click();
      }
      if (act === 'remove') {
        const { active: slot, photos: currentPhotos } = currentRef.current;
        if (currentPhotos[slot]) URL.revokeObjectURL(currentPhotos[slot].url);
        setPhotos((prev) => { const next = prev.slice(); next[slot] = null; return next; });
        setPhotoError('');
      }
      if (act === 'cover') {
        const slot = currentRef.current.active;
        setPhotos((prev) => {
          const next = prev.slice();
          const tmp = next[0]; next[0] = next[slot]; next[slot] = tmp;
          return next;
        });
        setActive(0);
      }
    };
    const onThumbsClick = (e) => {
      const btn = e.target.closest('[data-slot]');
      if (!btn) return;
      const i = Number(btn.dataset.slot);
      const { photos: currentPhotos } = currentRef.current;
      setActive(i);
      if (!currentPhotos[i]) {
        pendingPhotoSlotRef.current = i;
        photoInput.value = '';
        photoInput.click();
      }
    };
    const onPhotoChange = () => {
      const slot = pendingPhotoSlotRef.current === null
        ? currentRef.current.active
        : pendingPhotoSlotRef.current;
      pendingPhotoSlotRef.current = null;
      currentRef.current.addFiles(photoInput.files, slot);
    };
    const onStageDragover = (e) => { e.preventDefault(); stage.classList.add('is-dragging'); };
    const onStageDragleave = () => { stage.classList.remove('is-dragging'); };
    const onStageDrop = (e) => {
      e.preventDefault();
      stage.classList.remove('is-dragging');
      currentRef.current.addFiles(e.dataTransfer.files, currentRef.current.active);
    };

    stage.addEventListener('click', onStageClick);
    thumbs.addEventListener('click', onThumbsClick);
    photoInput.addEventListener('change', onPhotoChange);
    stage.addEventListener('dragover', onStageDragover);
    stage.addEventListener('dragleave', onStageDragleave);
    stage.addEventListener('drop', onStageDrop);

    const onOptionsInput = (e) => {
      const input = e.target.closest('input[data-key]');
      if (!input) return;
      const card = input.closest('.pp-opt');
      const i = Number(card.dataset.i);
      const key = input.dataset.key;
      if (key === 'price') input.value = input.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');
      setOptions((prev) => { const next = prev.slice(); next[i] = { ...next[i], [key]: input.value }; return next; });
      if (currentRef.current.submitted) currentRef.current.renderErrors();
    };
    const onOptionsFocusIn = (e) => {
      const card = e.target.closest('.pp-opt');
      if (card) setSelected(Number(card.dataset.i));
    };
    const onOptionsClick = (e) => {
      const rm = e.target.closest('[data-remove]');
      if (rm) {
        const i = Number(rm.dataset.remove);
        const nextLength = currentRef.current.options.length - 1;
        setOptions((prev) => { const next = prev.slice(); next.splice(i, 1); return next; });
        setSelected((prevSel) => Math.min(prevSel > i ? prevSel - 1 : prevSel, Math.max(0, nextLength - 1)));
        return;
      }
      if (e.target.closest('#add-option')) {
        if (currentRef.current.options.length >= MAX_OPTIONS) return;
        setOptions((prev) => [...prev, { name: '', desc: '', price: '', stock: 1 }]);
        setSelected((prev) => prev + 1);
        return;
      }
      const card = e.target.closest('.pp-opt');
      if (card) setSelected(Number(card.dataset.i));
    };
    optionsEl.addEventListener('input', onOptionsInput);
    optionsEl.addEventListener('focusin', onOptionsFocusIn);
    optionsEl.addEventListener('click', onOptionsClick);

    const onPrefsClick = (e) => {
      const btn = e.target.closest('[data-pref]');
      if (!btn) return;
      const i = Number(btn.dataset.pref);
      setPrefs((prev) => { const next = prev.slice(); next[i] = !next[i]; return next; });
    };
    prefsEl.addEventListener('click', onPrefsClick);

    const steppers = document.querySelectorAll('.pp-stepper');
    const onStepperClick = (e) => {
      const btn = e.target.closest('[data-step]');
      if (btn) {
        const { options: currentOptions, selected: currentSelected } = currentRef.current;
        currentRef.current.setStock(currentOptions[currentSelected].stock + Number(btn.dataset.step));
      }
    };
    const onStepperInput = function () {
      this.value = this.value.replace(/\D/g, '').slice(0, 5);
      if (this.value !== '') currentRef.current.setStock(parseInt(this.value, 10));
    };
    const onStepperBlur = function () {
      const { options: currentOptions, selected: currentSelected } = currentRef.current;
      this.value = currentOptions[currentSelected].stock;
    };
    const onStepperKeydown = function (e) {
      const { options: currentOptions, selected: currentSelected, setStock: updateStock } = currentRef.current;
      if (e.key === 'ArrowUp') { e.preventDefault(); updateStock(currentOptions[currentSelected].stock + 1); }
      if (e.key === 'ArrowDown') { e.preventDefault(); updateStock(currentOptions[currentSelected].stock - 1); }
    };
    steppers.forEach((stepper) => {
      stepper.addEventListener('click', onStepperClick);
      const input = stepper.querySelector('input');
      input.addEventListener('input', onStepperInput);
      input.addEventListener('blur', onStepperBlur);
      input.addEventListener('keydown', onStepperKeydown);
    });

    const jump = document.getElementById('jump-variants');
    const onJumpClick = () => {
      const el = document.getElementById('variants');
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      const first = document.getElementById(`opt-${currentRef.current.selected}-name`);
      if (first) first.focus({ preventScroll: true });
    };
    if (jump) jump.addEventListener('click', onJumpClick);

    const onFormInput = (e) => {
      if (e.target === nameInput) currentRef.current.fitName();
      if (currentRef.current.submitted && !e.target.closest('#options')) currentRef.current.renderErrors();
      if (!e.target.closest('#options')) currentRef.current.updateDerived();
    };
    const onFormChange = () => {
      if (currentRef.current.submitted) currentRef.current.renderErrors();
      currentRef.current.updateDerived();
    };
    form.addEventListener('input', onFormInput);
    form.addEventListener('change', onFormChange);

    const saveDraft = document.getElementById('save-draft');
    const onSaveDraft = () => currentRef.current.submit('Draft');
    saveDraft.addEventListener('click', onSaveDraft);
    const onFormSubmit = (e) => { e.preventDefault(); currentRef.current.submit('Active'); };
    form.addEventListener('submit', onFormSubmit);
    const onNotifyAnother = () => { window.location.reload(); };

    notifyCloseEl.addEventListener('click', closeNotify);
    notifyEl.addEventListener('click', notifyClick);
    notifyEl.addEventListener('keydown', notifyKeydown);
    notifyAnotherEl.addEventListener('click', onNotifyAnother);

    return () => {
      isMounted = false;
      stage.removeEventListener('click', onStageClick);
      thumbs.removeEventListener('click', onThumbsClick);
      photoInput.removeEventListener('change', onPhotoChange);
      stage.removeEventListener('dragover', onStageDragover);
      stage.removeEventListener('dragleave', onStageDragleave);
      stage.removeEventListener('drop', onStageDrop);
      optionsEl.removeEventListener('input', onOptionsInput);
      optionsEl.removeEventListener('focusin', onOptionsFocusIn);
      optionsEl.removeEventListener('click', onOptionsClick);
      prefsEl.removeEventListener('click', onPrefsClick);
      steppers.forEach((stepper) => {
        stepper.removeEventListener('click', onStepperClick);
        const input = stepper.querySelector('input');
        input.removeEventListener('input', onStepperInput);
        input.removeEventListener('blur', onStepperBlur);
        input.removeEventListener('keydown', onStepperKeydown);
      });
      if (jump) jump.removeEventListener('click', onJumpClick);
      form.removeEventListener('input', onFormInput);
      form.removeEventListener('change', onFormChange);
      saveDraft.removeEventListener('click', onSaveDraft);
      form.removeEventListener('submit', onFormSubmit);
      notifyCloseEl.removeEventListener('click', closeNotify);
      notifyEl.removeEventListener('click', notifyClick);
      notifyEl.removeEventListener('keydown', notifyKeydown);
      notifyAnotherEl.removeEventListener('click', onNotifyAnother);
      currentRef.current.photos.forEach((photo) => {
        if (photo) URL.revokeObjectURL(photo.url);
      });
    };
  }, [closeNotify, fitName, notifyClick, notifyKeydown]); // mount once

  // --- render sync effects ---
  useEffect(() => { renderPhotos(); }, [renderPhotos]);
  useEffect(() => { renderOptions(); }, [renderOptions]);
  useEffect(() => { renderPrefs(); }, [renderPrefs]);
  useEffect(() => { if (submitted) renderErrors(); }, [options, selected, submitted, renderErrors]);
  useEffect(() => { fitName(); updateDerived(); }, [fitName, updateDerived]);
  useEffect(() => { if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitName); }, [fitName]);

  const submit = useCallback(async (mode) => {
    if (submittingRef.current) return;
    setSubmitMode(mode);
    setSubmitted(true);
    const errors = renderErrors(mode, true);
    const banner = bannerRef.current;
    if (Object.keys(errors).length) {
      if (banner) {
        showBanner(banner, mode === 'Draft' ? 'Add a name to save your draft' : 'A few details still need you, Sis', bannerList(errors));
        focusBanner(banner);
      }
      return;
    }
    if (banner) banner.hidden = true;
    submittingRef.current = true;
    const buttons = [document.getElementById('publish'), document.getElementById('save-draft')];
    buttons.forEach((button) => { if (button) button.disabled = true; });
    try {
      const pricesForProduct = prices();
      const quantity = options.reduce((sum, option) => sum + (Number(option.stock) || 0), 0);
      const normalizedVariants = options.map((option) => ({
        name: option.name.trim(),
        desc: option.desc.trim(),
        price: Number(option.price),
        stock: Number(option.stock) || 0,
      }));
      const result = await sellerApi.createProduct({
        name: productName(),
        description: descRef.current ? descRef.current.value.trim() : '',
        category_id: categoryRef.current.value,
        price: pricesForProduct.length ? Math.min(...pricesForProduct) : 0,
        quantity,
        variants: normalizedVariants,
        status: mode === 'Draft' ? 'draft' : 'active',
      }, photos.filter(Boolean).map((photo) => photo.file));

      const savedStatus = result?.data?.status === 'active' ? 'Active' : 'Draft';
      const productId = Number(result?.data?.product_id || 0);
      const sku = productId > 0 ? `MTH-${String(productId).padStart(6, '0')}` : '';
      const row = buildRow(savedStatus, sku);
      if (skuRef.current && sku) skuRef.current.value = sku;
      openNotify(row, mode, true);
    } catch (error) {
      const info = extractErrorInfo(error, 'Please try again.');
      if (banner) {
        showBanner(banner, 'Could not save your product', escapeHtml(info.message));
        focusBanner(banner);
      }
    } finally {
      submittingRef.current = false;
      buttons.forEach((button) => { if (button) button.disabled = false; });
    }
  }, [buildRow, renderErrors, bannerList, openNotify, prices, options, productName, photos]);

  useLayoutEffect(() => {
    currentRef.current = {
      active,
      photos,
      options,
      selected,
      submitted,
      addFiles,
      renderErrors,
      updateDerived,
      fitName,
      setStock,
      submit,
    };
  });

  return (
    <SellerShell>
      <form className="pp" id="product-form" ref={formRef} noValidate>
        <nav className="pp-crumbs" aria-label="Breadcrumb">
          <a href="/seller/dashboard">Home</a><span aria-hidden="true">/</span>
          <a href="/seller/products">Products</a><span aria-hidden="true">/</span>
          <span aria-current="page">Add product</span>
          <a className="pp-btn-sm" href="/">Back to homepage</a>
        </nav>
        <div className="form-banner" id="form-banner" tabIndex="-1" role="alert" hidden ref={bannerRef}>
          <p className="form-banner-title"><span className="form-banner-title-text"></span></p>
          <div className="form-banner-body"></div>
        </div>
        <section className="pp-card pp-hero" aria-label="Product basics">
          <div className="pp-gallery">
            <div className="field" data-field="cover">
              <div className="pp-stage" id="stage" ref={stageRef}></div>
              <div className="pp-thumbs" id="thumbs" ref={thumbsRef} role="group" aria-label="Product photos"></div>
              <p className="pp-photo-hint">Slot 1 is your cover. Add up to 3 photo variations. JPG, PNG or WEBP, 5 MB each.</p>
              <p className="field-error" id="cover-error" hidden></p>
              <input className="sr-only" type="file" id="photo-input" ref={photoInputRef} accept="image/jpeg,image/png,image/webp" multiple tabIndex="-1" aria-label="Upload product photos" />
            </div>
          </div>
          <div className="pp-info">
            <p className="pp-eyebrow">Curated finds, close to home</p>
            <div className="field pp-name-field" data-field="name">
              <label className="sr-only" htmlFor="name">Product name</label>
              <input className="pp-title-input" id="name" name="name" type="text" maxLength="80" placeholder="Product Name" autoComplete="off" ref={nameRef} />
              <p className="field-error" id="name-error" hidden></p>
            </div>
            <div className="field pp-desc-field" data-field="description">
              <label className="sr-only" htmlFor="description">Product description</label>
              <textarea className="control pp-desc" id="description" name="description" maxLength="400" rows="3" placeholder="Discover the details, choose your preferred option, and make it yours. Have a question? Reach out to the seller before ordering." ref={descRef}></textarea>
              <div className="pp-desc-meta">
                <p className="field-error" id="description-error" hidden></p>
                <span className="pp-count" id="description-count">0/400</span>
              </div>
            </div>
            <p className="pp-rating"><span className="pp-star" aria-hidden="true"><Icon name="star" /></span><span className="pp-rating-num">New</span><span className="pp-rating-label">Customer rating</span></p>
            <p className="pp-price" id="price-range" aria-live="polite" ref={priceRangeRef}>₱0</p>
            <p className="pp-row-label">Choose a variant</p>
            <button type="button" className="pp-select" id="jump-variants"><span id="variant-summary" ref={variantSummaryRef}>1 option</span><Icon name="chevron-down" /></button>
            <div className="pp-qty-row">
              <span className="pp-row-label" id="qty-label-hero">Quantity</span>
              <div className="pp-stepper" role="group" aria-labelledby="qty-label-hero">
                <button type="button" data-step="-1" aria-label="Decrease stock"><span data-icon="minus"><Icon name="minus" /></span></button>
                <input type="text" inputMode="numeric" className="pp-stock-input" aria-label="Stock quantity" value="1" />
                <button type="button" data-step="1" aria-label="Increase stock"><span data-icon="plus"><Icon name="plus" /></span></button>
              </div>
            </div>
            <div className="pp-actions">
              <button type="button" className="pp-btn-outline" id="save-draft">Save as draft</button>
              <button type="submit" className="pp-btn-solid" id="publish">Publish product</button>
            </div>
            <p className="pp-fineprint">Review your listing before publishing.</p>
          </div>
        </section>

        <section className="pp-card pp-shop" aria-label="Your shop">
          <div>
            <p className="pp-shop-name" id="shop-name">Your shop</p>
            <p className="pp-shop-status">Active</p>
            <div className="pp-shop-actions">
              <a className="pp-btn-sm" href="/seller/store">Store settings</a>
              <a className="pp-btn-sm" href="/seller/store">View shop</a>
            </div>
          </div>
          <div>
            <h2 className="pp-shop-title">Shop with a little more confidence</h2>
            <p className="pp-shop-text">Add clear photos, honest details, shipping and the options that are right for shoppers, so they know what to expect before they order.</p>
          </div>
        </section>

        <div className="pp-split">
          <section className="pp-card pp-specs" aria-label="Product specifications">
            <h2 className="pp-h2">Product Specifications</h2>
            <div className="pp-spec-list">
              <div className="pp-spec">
                <label className="pp-spec-label" htmlFor="category">Category</label>
                <div className="field" data-field="category">
                  <div className="select-wrap"><select className="control pp-control" id="category" name="category" ref={categoryRef} /><Icon name="chevron-down" /></div>
                  <p className="field-error" id="category-error" hidden></p>
                </div>
              </div>
              <div className="pp-spec">
                <label className="pp-spec-label" htmlFor="type">Product Type</label>
                <div className="field" data-field="type">
                  <input className="control pp-control" id="type" name="type" type="text" maxLength="40" placeholder="e.g. Desktop computer" />
                  <p className="field-error" id="type-error" hidden></p>
                </div>
              </div>
              <div className="pp-spec">
                <label className="pp-spec-label" htmlFor="material">Material</label>
                <div className="field" data-field="material">
                  <input className="control pp-control" id="material" name="material" type="text" maxLength="60" placeholder="e.g. Steel, cotton, ceramic" />
                  <p className="field-error" id="material-error" hidden></p>
                </div>
              </div>
              <div className="pp-spec">
                <label className="pp-spec-label" htmlFor="sku">SKU#</label>
                <div className="field" data-field="sku">
                  <input className="control pp-control" id="sku" name="sku" type="text" maxLength="20" placeholder="Generated when saved" ref={skuRef} readOnly />
                  <p className="field-error" id="sku-error" hidden></p>
                </div>
              </div>
              <div className="pp-spec">
                <label className="pp-spec-label" htmlFor="reorderLevel">Reorder level</label>
                <div className="field" data-field="reorderLevel">
                  <input className="control pp-control" id="reorderLevel" name="reorderLevel" type="text" inputMode="numeric" placeholder="Alert me when stock drops to" ref={reorderLevelRef} />
                  <p className="field-error" id="reorderLevel-error" hidden></p>
                </div>
              </div>
              <div className="pp-spec">
                <label className="pp-spec-label" htmlFor="reorderQty">Reorder quantity</label>
                <div className="field" data-field="reorderQty">
                  <input className="control pp-control" id="reorderQty" name="reorderQty" type="text" inputMode="numeric" placeholder="How many to restock" ref={reorderQtyRef} />
                  <p className="field-error" id="reorderQty-error" hidden></p>
                </div>
              </div>
            </div>
            <h2 className="pp-h2 pp-h2-gap">Product Details</h2>
            <div className="pp-detail">
              <label className="pp-h3" htmlFor="details">A closer look before you choose</label>
              <textarea className="control pp-area" id="details" name="details" maxLength="800" rows="4" placeholder="Use the gallery to explore the product, then choose your preferred variant. For exact dimensions, materials, compatibility or care instructions, send the seller a message." />
            </div>
            <div className="pp-detail">
              <label className="pp-h3" htmlFor="notes">Before you order</label>
              <textarea className="control pp-area" id="notes" name="notes" maxLength="600" rows="4" placeholder="One point per line, for example:&#10;Check the selected variant and quantity.&#10;Review shipping and payment details at checkout." />
            </div>
          </section>
          <aside className="pp-side" aria-label="Highlights and shopper settings">
            <section className="pp-card pp-high">
              <div className="pp-high-main">
                <h2 className="pp-big-title">Highlights</h2>
                <p className="pp-big-num"><span id="tag-count" ref={tagCountRef}>0</span><span className="pp-big-of">/3</span></p>
                <p className="pp-small">Tags added</p>
              </div>
              <div className="pp-tags" role="group" aria-label="Product tags">
                <label className="sr-only" htmlFor="tag-1">Tag 1</label><input className="pp-tag tone-1" id="tag-1" maxLength="14" placeholder="Sturdy" autoComplete="off" ref={tag1Ref} />
                <label className="sr-only" htmlFor="tag-2">Tag 2</label><input className="pp-tag tone-2" id="tag-2" maxLength="14" placeholder="Longlasting" autoComplete="off" ref={tag2Ref} />
                <label className="sr-only" htmlFor="tag-3">Tag 3</label><input className="pp-tag tone-3" id="tag-3" maxLength="14" placeholder="Efficient" autoComplete="off" ref={tag3Ref} />
              </div>
            </section>
            <div className="pp-prefs">
              <p className="pp-prefs-title">Shopper settings</p>
              <div className="pp-chip-list" id="prefs" ref={prefsRef} role="group" aria-label="Shopper settings"></div>
            </div>
          </aside>
        </div>

        <section className="pp-variants" id="variants" aria-labelledby="variants-title">
          <div className="pp-var-main">
            <p className="pp-eyebrow">Your pick, your way</p>
            <h2 className="pp-underline" id="variants-title">Choose your variant</h2>
            <p className="pp-sub">Find the option that is right for you.</p>
            <div className="pp-card pp-preview">
              <div className="pp-preview-img" id="preview-img" ref={previewImgRef}></div>
              <div>
                <p className="pp-preview-name" id="preview-name" ref={previewNameRef}>Product Name</p>
                <p className="pp-preview-price" id="preview-price" ref={previewPriceRef}>₱0</p>
                <p className="pp-preview-text">Select an option below to continue.</p>
              </div>
            </div>
            <h3 className="pp-h3-lg">Available options</h3>
            <p className="pp-tiny">Add up to 4 options, for example a single item or a bundle.</p>
            <div className="pp-options" id="options" ref={optionsRef}></div>
          </div>
          <div className="pp-var-side">
            <div className="pp-var-qty">
              <h3 className="pp-h3-lg" id="qty-label">Quantity</h3>
              <div className="pp-stepper pp-stepper-white" role="group" aria-labelledby="qty-label">
                <button type="button" data-step="-1" aria-label="Decrease stock"><span data-icon="minus"><Icon name="minus" /></span></button>
                <input type="text" inputMode="numeric" className="pp-stock-input" aria-label="Stock quantity" value="1" />
                <button type="button" data-step="1" aria-label="Increase stock"><span data-icon="plus"><Icon name="plus" /></span></button>
              </div>
            </div>
            <div className="pp-check">
              <p className="pp-check-title">A little check before publishing</p>
              <p className="pp-check-text">Confirm your photos, options and stock.<br />Need more details? Ask Seller Support before publishing.</p>
              <ul className="pp-checklist" id="checklist" ref={checklistRef}></ul>
            </div>
            <p className="pp-selected" id="selected-line" aria-live="polite" ref={selectedLineRef}>Selected: Single item · Stock 1</p>
            <button type="submit" className="pp-confirm" id="confirm">Confirm selection</button>
          </div>
        </section>

        <section className="pp-banner">
          <h2>Good finds. Real people. A little closer to home.</h2>
          <p>Need a hand with your listing? Mithi Seller Support is here to help.</p>
        </section>
      </form>

      <div className="pp-overlay" id="notify" ref={notifyRef} hidden>
        <div className="pp-notify" role="dialog" aria-modal="true" aria-labelledby="notify-title" tabIndex="-1">
          <button type="button" className="pp-notify-close" id="notify-close" ref={notifyCloseRef} aria-label="Close"><span data-icon="x"><Icon name="x" /></span></button>
          <p className="pp-notify-eyebrow">Product update</p>
          <div className="pp-notify-badge" aria-hidden="true"><span data-icon="check"><Icon name="check" /></span></div>
          <h2 className="pp-underline pp-notify-title" id="notify-title" ref={notifyTitleRef}>Product added, Sis!</h2>
          <p className="pp-notify-text" id="notify-text" ref={notifyTextRef}>Your listing is live and ready for shoppers.</p>
          <div className="pp-card pp-notify-item">
            <div className="pp-notify-thumb" id="notify-thumb" ref={notifyThumbRef}></div>
            <div>
              <p className="pp-notify-name" id="notify-name" ref={notifyNameRef}>Product Name</p>
              <p className="pp-notify-note" id="notify-note" ref={notifyNoteRef}>Your product is in your catalog.</p>
            </div>
          </div>
          <a className="pp-notify-primary" href="/seller/products" id="notify-view" ref={notifyViewRef}>View products</a>
          <button type="button" className="pp-notify-secondary" id="notify-another" ref={notifyAnotherRef}>Add another product</button>
        </div>
      </div>
    </SellerShell>
  );
}