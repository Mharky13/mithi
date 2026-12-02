import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import AuthShell from '../components/AuthShell';
import { applyErrors as formsApplyErrors } from '../hooks/useForms';
import { isEmail } from '../hooks/sellerData';
import { authApi, sellerApi } from '../../api/auth';
import bagBlue from '../../seller/images/bag-blue.png';
import bagOrange from '../../seller/images/bag-orange.png';

export default function LoginPage() {
  const navigate = useNavigate();
  const formRef = useRef(null);
  const identifierRef = useRef(null);
  const passwordRef = useRef(null);
  const forgotBtnRef = useRef(null);
  const resetHintRef = useRef(null);
  const submittingRef = useRef(false);
  const [submitted, setSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    const form = formRef.current;
    const identifier = identifierRef.current;
    const password = passwordRef.current;
    const forgotBtn = forgotBtnRef.current;
    const resetHint = resetHintRef.current;

    const validate = () => {
      const errors = {};
      if (identifier && !isEmail(identifier.value.trim())) errors.identifier = 'Enter a valid email address.';
      if (password && !password.value) errors.password = 'Enter your password.';
      return errors;
    };

    const render = (force = false) => {
      const errors = submitted || force ? validate() : {};
      formsApplyErrors(form, errors);
      return errors;
    };

    const handleSubmit = async (e) => {
      e.preventDefault();
      setSubmitted(true);
      if (submittingRef.current || Object.keys(render(true)).length > 0) return;

      submittingRef.current = true;
      setIsSubmitting(true);
      try {
        const response = await authApi.login(identifier.value.trim(), password.value);
        if (response.user?.role !== 'seller') {
          await authApi.logout();
          throw new Error('This is not a seller account. Create a seller account to continue.');
        }
        const storeResponse = await sellerApi.store();
        navigate(storeResponse.data?.store ? '/seller/dashboard' : '/seller/onboarding/shop');
      } catch (error) {
        formsApplyErrors(form, { identifier: error.message || 'We could not sign you in. Please try again.' });
      } finally {
        submittingRef.current = false;
        setIsSubmitting(false);
      }
    };

    const handleInput = () => {
      if (submitted) render();
    };

    const handleForgot = () => {
      if (resetHint) resetHint.hidden = !resetHint.hidden;
    };

    form.addEventListener('submit', handleSubmit);
    form.addEventListener('input', handleInput);
    forgotBtn.addEventListener('click', handleForgot);

    return () => {
      form.removeEventListener('submit', handleSubmit);
      form.removeEventListener('input', handleInput);
      forgotBtn.removeEventListener('click', handleForgot);
    };
  }, [submitted, navigate]);

  return (
    <AuthShell page="login">
      <section className="auth-hero">
        <h1>
          <span className="hero-name">Mithi</span>
          <span className="hero-sub">Seller Center</span>
        </h1>
        <p className="auth-tagline">Welcome back, Sis!</p>
        <div className="auth-bags-mobile" aria-hidden="true">
          <img className="bag-blue" src={bagBlue} alt="" width="1000" height="798" />
          <img className="bag-orange" src={bagOrange} alt="" width="1000" height="798" />
        </div>
      </section>
      <section className="auth-card">
        <div className="login-wrap">
          <h2 className="login-title">Mithi Seller Center</h2>
          <p className="login-lead">Sign in to manage your shop.</p>
          <form className="login-form" id="login-form" ref={formRef} noValidate>
            <h3>Sign in to continue</h3>
            <div className="auth-field" data-field="identifier">
              <div className="auth-label-row">
                <label className="auth-label" htmlFor="identifier">Email address</label>
              </div>
              <input
                className="auth-input"
                id="identifier"
                name="identifier"
                type="email"
                placeholder="Enter email address"
                data-placeholder="Enter email address"
                autoComplete="email"
                ref={identifierRef}
              />
              <p className="auth-error" id="identifier-error" hidden></p>
            </div>
            <div className="auth-field" data-field="password">
              <div className="auth-label-row">
                <label className="auth-label" htmlFor="password">Password</label>
                <button type="button" className="forgot-btn" id="forgot-btn" ref={forgotBtnRef}>
                  Forgot your password
                </button>
              </div>
              <div className="auth-password-wrap">
                <input
                  className="auth-input"
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Enter Password"
                  data-placeholder="Enter Password"
                  autoComplete="current-password"
                  ref={passwordRef}
                />
                <button
                  type="button"
                  className="auth-password-toggle"
                  onClick={() => setShowPassword(visible => !visible)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  aria-controls="password"
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z" />
                    <circle cx="12" cy="12" r="3" />
                    {showPassword && <path d="m3 3 18 18" />}
                  </svg>
                </button>
              </div>
              <p className="auth-error" id="password-error" hidden></p>
            </div>
            <p className="reset-hint" id="reset-hint" role="status" hidden>
              Password reset is not available yet. Please contact Mithi seller support.
            </p>
            <button type="submit" className="btn-auth" disabled={isSubmitting}>
              {isSubmitting ? 'Signing in…' : 'Sign in'}
            </button>
            <label className="remember">
              <input className="sr-only" type="checkbox" name="remember" />
              <span className="remember-box" aria-hidden="true"></span>
              Keep me signed in
            </label>
            <p className="login-next">Next: Seller dashboard</p>
          </form>
          <div className="divider-row">
            <span className="line" aria-hidden="true"></span>
            <span className="text">New to Mithi, Sis?</span>
            <span className="line" aria-hidden="true"></span>
          </div>
          <a className="btn-secondary-auth" href="/seller/signup">
            Create a seller account
          </a>
        </div>
      </section>
    </AuthShell>
  );
}
