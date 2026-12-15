import { useEffect, useRef } from 'react';
import SellerShell from '../components/SellerShell';
import Icon from '../components/Icon';
import { isEmail } from '../hooks/sellerData';
import { REGIONAL_FIND_REGIONS } from '../../data/regionalFindRegions';
import { applyErrors as formsApplyErrors, fillSelect } from '../hooks/useForms';
import { sellerApi } from '../../api/auth';

export default function StoreSettingsPage() {
  const formRef = useRef(null);
  const statusRef = useRef(null);
  const saveStatusRef = useRef(null);
  const logoInputRef = useRef(null);
  const logoPreviewRef = useRef(null);
  const logoPlaceholderRef = useRef(null);
  const submittedRef = useRef(false);

  useEffect(() => {
    const form = formRef.current;
    const status = statusRef.current;
    const logoInput = logoInputRef.current;
    const logoPreview = logoPreviewRef.current;
    const logoPlaceholder = logoPlaceholderRef.current;
    const $ = (id) => document.getElementById(id);
    let savedStore = null;
    let saving = false;
    let previewObjectUrl = null;

    const showLogoPreview = (source) => {
      if (logoPreview) {
        logoPreview.src = source;
        logoPreview.hidden = false;
      }
      if (logoPlaceholder) logoPlaceholder.hidden = true;
    };

    const regionNames = [...REGIONAL_FIND_REGIONS];
    fillSelect($('region'), regionNames, 'Choose your region');
    fillSelect(status, ['Open', 'Closed', 'On vacation'], 'Select status');
    status.value = 'Open';
    sellerApi.store().then(({ data }) => {
      savedStore = data;
      if (!data.store) return;
      $('name').value = data.store.name || '';
      const savedRegion = String(data.store.region || '').trim();
      if (savedRegion && !regionNames.includes(savedRegion)) {
        regionNames.push(savedRegion);
        fillSelect($('region'), regionNames, 'Choose your region');
      }
      $('region').value = savedRegion;
      $('description').value = data.store.description || '';
      $('email').value = data.user?.email || '';
      $('phone').value = (data.address?.phone || data.user?.phone || '').replace(/\D/g, '').slice(0, 13);
      $('pickup').value = data.address?.street || '';
      if (data.store.logo_url) showLogoPreview(data.store.logo_url);
      status.value = data.store.status === 'active' ? 'Open' : 'Closed';
    }).catch((error) => {
      if (saveStatusRef.current) saveStatusRef.current.textContent = error.message || 'Could not load store settings.';
    });

    const validate = () => {
      const e = {};
      if (!/^[A-Za-z0-9 '&.-]{2,}$/.test($('name').value.trim())) e.name = 'Invalid characters';
      if (!$('region').value) e.region = 'Select a region';
      if (!isEmail($('email').value)) e.email = 'Email must contain @';
      if (!/^\+?\d{10,13}$/.test($('phone').value.replace(/\s/g, ''))) e.phone = 'Must contain only numbers';
      const fee = $('fee').value;
      if (fee && !/^\d+(\.\d{1,2})?$/.test(fee)) e.fee = 'Enter an amount, e.g. 50';
      const logo = logoInput?.files?.[0];
      if (logo && logo.size > 5 * 1024 * 1024) e.logo = 'Shop logo must be 5 MB or smaller.';
      else if (logo && !['image/jpeg', 'image/png', 'image/webp'].includes(logo.type)) {
        e.logo = 'Choose a JPEG, PNG, or WebP image.';
      }
      return e;
    };

    const render = () => {
      const errors = submittedRef.current ? validate() : {};
      formsApplyErrors(form, errors);
      return errors;
    };

    const handleSubmit = async (e) => {
      e.preventDefault();
      if (saving) return;
      submittedRef.current = true;
      if (Object.keys(render()).length > 0) {
        if (saveStatusRef.current) saveStatusRef.current.textContent = '';
        return;
      }
      if (!savedStore?.address) {
        if (saveStatusRef.current) saveStatusRef.current.textContent = 'Complete your pickup details before editing store settings.';
        return;
      }
      const button = form.querySelector('button[type="submit"]');
      saving = true;
      if (button) button.disabled = true;
      try {
        const logoFile = logoInput?.files?.[0] || null;
        const { data } = await sellerApi.saveStore({
          store_name: $('name').value.trim(),
          full_name: savedStore.address.full_name || savedStore.user?.name || '',
          phone: $('phone').value.trim(),
          region: $('region').value,
          province: savedStore.address.province,
          city: savedStore.address.city,
          barangay: savedStore.address.barangay,
          postal_code: savedStore.address.postal_code,
          street: $('pickup').value.trim(),
          description: $('description').value.trim(),
          store_status: status.value === 'Open' ? 'active' : 'inactive',
        }, logoFile);
        savedStore = data;
        if (logoFile) {
          if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
          previewObjectUrl = null;
          if (logoInput) logoInput.value = '';
        }
        if (data.store?.logo_url) showLogoPreview(data.store.logo_url);
        if (saveStatusRef.current) {
          saveStatusRef.current.textContent = 'Store details saved. Contact email and shipping fee are read-only.';
        }
      } catch (error) {
        if (saveStatusRef.current) saveStatusRef.current.textContent = error.message || 'Could not save your store settings.';
      } finally {
        saving = false;
        if (button) button.disabled = false;
      }
    };

    const handleInput = () => {
      if (saveStatusRef.current) saveStatusRef.current.textContent = '';
      if (submittedRef.current) render();
    };

    const handleChange = () => {
      if (saveStatusRef.current) saveStatusRef.current.textContent = '';
      if (submittedRef.current) render();
    };

    const handleLogoChange = () => {
      const logo = logoInput?.files?.[0];
      if (!logo) return;
      if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
      previewObjectUrl = URL.createObjectURL(logo);
      showLogoPreview(previewObjectUrl);
      handleChange();
    };

    form.addEventListener('submit', handleSubmit);
    form.addEventListener('input', handleInput);
    form.addEventListener('change', handleChange);
    logoInput?.addEventListener('change', handleLogoChange);

    return () => {
      form.removeEventListener('submit', handleSubmit);
      form.removeEventListener('input', handleInput);
      form.removeEventListener('change', handleChange);
      logoInput?.removeEventListener('change', handleLogoChange);
      if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
    };
  }, []);

  return (
    <SellerShell>
      <section className="page-banner">
        <div>
          <h1>Store mo, Sis</h1>
          <p>Make your shop feel like you. Keep your details up to date.</p>
        </div>
        <span data-banner-mark></span>
      </section>
      <div className="store-grid">
        <section className="panel">
          <h2>Shop details</h2>
          <p className="panel-desc">The details customers and couriers need.</p>
          <form className="store-form" id="store-form" ref={formRef} noValidate>
            <div className="field" data-field="name">
              <label className="field-label" htmlFor="name">Store Name</label>
              <input className="control" id="name" name="name" type="text" placeholder="" />
              <p className="field-error" id="name-error" hidden></p>
            </div>
            <div className="field" data-field="region">
              <label className="field-label" htmlFor="region">Region</label>
              <div className="select-wrap"><select className="control" id="region" name="region" /><Icon name="chevron-down" /></div>
              <p className="field-error" id="region-error" hidden></p>
            </div>
            <div className="field" data-field="email">
              <label className="field-label" htmlFor="email">Contact Email</label>
              <input className="control" id="email" name="email" type="email" placeholder="Add contact email" readOnly />
              <p className="field-error" id="email-error" hidden></p>
            </div>
            <div className="field" data-field="phone">
              <label className="field-label" htmlFor="phone">Phone Number</label>
              <input
                className="control"
                id="phone"
                name="phone"
                type="tel"
                placeholder="Add phone number"
                inputMode="numeric"
                maxLength={13}
                onInput={e => { e.currentTarget.value = e.currentTarget.value.replace(/\D/g, '').slice(0, 13); }}
              />
              <p className="field-error" id="phone-error" hidden></p>
            </div>
            <div className="field full" data-field="pickup">
              <label className="field-label" htmlFor="pickup">Pickup address</label>
              <input className="control" id="pickup" name="pickup" type="text" placeholder="Add your pickup address" />
              <p className="field-error" id="pickup-error" hidden></p>
            </div>
            <div className="field full" data-field="description">
              <label className="field-label" htmlFor="description">Description</label>
              <textarea className="control" id="description" name="description" placeholder="Tell shoppers a little about your store."></textarea>
              <p className="field-error" id="description-error" hidden></p>
            </div>
            <div className="field full" data-field="logo">
              <label className="field-label" htmlFor="logo">Shop profile photo</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <span
                  ref={logoPlaceholderRef}
                  style={{ width: 64, height: 64, borderRadius: 16, background: 'var(--paper)', color: 'var(--brand)', display: 'grid', placeItems: 'center', fontWeight: 800, flex: 'none' }}
                  aria-hidden="true"
                >
                  Shop
                </span>
                <img
                  ref={logoPreviewRef}
                  alt="Shop profile photo preview"
                  hidden
                  onError={() => {
                    if (logoPreviewRef.current) logoPreviewRef.current.hidden = true;
                    if (logoPlaceholderRef.current) logoPlaceholderRef.current.hidden = false;
                  }}
                  style={{ width: 64, height: 64, borderRadius: 16, objectFit: 'cover', flex: 'none' }}
                />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <input
                    className="control"
                    id="logo"
                    name="logo"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    ref={logoInputRef}
                    aria-describedby="logo-help"
                  />
                  <small id="logo-help" style={{ display: 'block', marginTop: 6, color: 'var(--muted-foreground)', fontSize: 11 }}>
                    JPEG, PNG, or WebP; maximum 5 MB.
                  </small>
                </div>
              </div>
              <p className="field-error" id="logo-error" hidden></p>
            </div>
            <div className="field" data-field="fee">
              <label className="field-label" htmlFor="fee">Base shipping fee</label>
              <input className="control" id="fee" name="fee" type="text" placeholder="Not configured" inputMode="decimal" readOnly />
              <p className="field-error" id="fee-error" hidden></p>
            </div>
            <div className="field" data-field="status">
              <label className="field-label" htmlFor="status">Store status</label>
              <div className="select-wrap"><select className="control" id="status" name="status" ref={statusRef} /><Icon name="chevron-down" /></div>
              <p className="field-error" id="status-error" hidden></p>
            </div>
            <div className="full">
              <button type="submit" className="store-save">Save Changes</button>
              <p className="save-status" id="save-status" role="status" ref={saveStatusRef}></p>
            </div>
          </form>
        </section>
        <section className="panel h-fit">
          <h2 className="tips-title">A warm welcome starts here.</h2>
          <p className="panel-desc tips-desc">Help people feel confident shopping with your store.</p>
          <ol className="tips">
            <li><span className="num">01</span>Use a name shoppers recognize.</li>
            <li><span className="num">02</span>Add a reachable email and phone.</li>
            <li><span className="num">03</span>Keep your pickup address current.</li>
            <li><span className="num">04</span>Share what makes your shop special.</li>
          </ol>
        </section>
      </div>
    </SellerShell>
  );
}
