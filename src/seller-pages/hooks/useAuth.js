import { useState, useCallback } from 'react';
import { applyErrors as formsApplyErrors } from './useForms';
import { isFullName, isPhMobile, isEmail } from './sellerData';

export function useSignup({ onSuccess }) {
  const [submitted, setSubmitted] = useState(false);
  const [errors, setErrors] = useState({});

  const values = useCallback(() => ({
    fullName: document.getElementById('fullName')?.value || '',
    mobile: document.getElementById('mobile')?.value || '',
    email: document.getElementById('email')?.value || '',
    password: document.getElementById('password')?.value || '',
    confirm: document.getElementById('confirm')?.value || '',
  }), []);

  const validate = useCallback(() => {
    const v = values();
    const e = {};
    if (!isFullName(v.fullName)) e.fullName = 'Enter your full name.';
    if (!isPhMobile(v.mobile)) e.mobile = 'Enter a valid mobile number.';
    if (!isEmail(v.email)) e.email = 'Enter a valid email address.';
    if (v.password.length < 8) e.password = 'Use at least 8 characters.';
    if (!v.confirm || v.confirm !== v.password) e.confirm = 'Passwords do not match.';
    if (!document.getElementById('terms')?.checked) e.terms = 'Agree to the Terms & Privacy Policies to continue.';
    return e;
  }, [values]);

  const render = useCallback((form) => {
    const errs = submitted ? validate() : {};
    formsApplyErrors(form, errs);
    const termsWrap = document.getElementById('terms-wrap');
    const termsError = document.getElementById('terms-error');
    const terms = document.getElementById('terms');
    if (termsWrap) termsWrap.classList.toggle('is-invalid', Boolean(errs.terms));
    if (termsError) {
      termsError.hidden = !errs.terms;
      termsError.textContent = errs.terms || '';
    }
    if (terms) {
      if (errs.terms) {
        terms.setAttribute('aria-invalid', 'true');
        terms.setAttribute('aria-describedby', 'terms-error');
      } else {
        terms.removeAttribute('aria-invalid');
        terms.removeAttribute('aria-describedby');
      }
    }
    setErrors(errs);
    return errs;
  }, [submitted]);

  const handleSubmit = useCallback(
    (e) => {
      e.preventDefault();
      setSubmitted(true);
      const form = e.currentTarget;
      const errs = render(form);
      if (Object.keys(errs).length === 0 && onSuccess) onSuccess();
    },
    [onSuccess, render]
  );

  const handleInput = useCallback(() => {
    if (submitted) {
      const form = document.getElementById('signup-form');
      if (form) render(form);
    }
  }, [submitted, render]);

  return { submitted, errors, handleSubmit, handleInput, render };
}
