import { useState, useId } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { authApi, cartApi, takePendingCart } from '../api/auth';
import Toast from '../components/shared/Toast';

// Images
import bannerVineTop    from '../assets/login/banner-vine-top.png';
import bannerVineBottom from '../assets/login/banner-vine-bottom.png';
import bannerShadow     from '../assets/login/banner-shadow.png';
import logov4           from '../assets/login/mithi-logov4.png';
import tarsier          from '../assets/login/mithi-tarsier.png';
import leafColored      from '../assets/login/LEAF-COLORED.png';

/* ── tiny helpers ──────────────────────────────────────────────────── */
const EMAIL_RE    = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NAME_RE     = /^[\p{L} '-]+$/u;
const MIN_PW      = 8;

function validate(fields) {
  const errs = {};
  if (!fields.firstName || !NAME_RE.test(fields.firstName)) errs.firstName = 'Invalid characters';
  if (!fields.lastName  || !NAME_RE.test(fields.lastName))  errs.lastName  = 'Invalid characters';
  if (!EMAIL_RE.test(fields.email))                          errs.email     = 'Invalid email / Required';
  if (!fields.password || fields.password.length < MIN_PW)  errs.password  = `Min ${MIN_PW} characters`;
  if (fields.password !== fields.confirmPassword)            errs.confirmPassword = 'Passwords do not match';
  if (!fields.agreeTerms)                                    errs.agreeTerms = 'Please accept the terms.';
  return errs;
}

/* ── PasswordField ─────────────────────────────────────────────────── */
function PasswordField({ id, label, value, onChange, autoComplete, error }) {
  const [show, setShow] = useState(false);
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-bold text-[#475467]">{label}</label>
      <div className="relative has-toggle" data-field>
        <input
          type={show ? 'text' : 'password'}
          id={id}
          name={id}
          autoComplete={autoComplete}
          value={value}
          onChange={onChange}
          className={`custom-input${error ? ' is-invalid' : ''}`}
        />
        {error && <span className="field-error" role="alert">{error}</span>}
        <button
          type="button"
          className="pw-toggle absolute top-1/2 right-1 -translate-y-1/2 w-11 h-11 grid place-items-center text-gray-400 hover:text-gray-600"
          onClick={() => setShow(s => !s)}
          aria-label={show ? 'Hide password' : 'Show password'}
          aria-pressed={show}
        >
          <i className={`${show ? 'fas fa-eye-slash' : 'far fa-eye'}`} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/* ── TextField ─────────────────────────────────────────────────────── */
function TextField({ id, label, type = 'text', placeholder, autoComplete, value, onChange, error }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-bold text-[#475467]">{label}</label>
      <div className="relative" data-field>
        <input
          type={type}
          id={id}
          name={id}
          placeholder={placeholder}
          autoComplete={autoComplete}
          value={value}
          onChange={onChange}
          className={`custom-input${error ? ' is-invalid' : ''}`}
        />
        {error && <span className="field-error" role="alert">{error}</span>}
      </div>
    </div>
  );
}

/* ── Google SVG ────────────────────────────────────────────────────── */
function GoogleIcon() {
  return (
    <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
    </svg>
  );
}

/* ═══════════════════════════════════════════════════════════════════
   LoginPage
   ═══════════════════════════════════════════════════════════════════ */
export default function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [mode, setMode] = useState(searchParams.get('mode') === 'signup' ? 'signup' : 'login');   // 'login' | 'signup'

  /* Login state */
  const [loginEmail, setLoginEmail]       = useState('');
  const [loginPw, setLoginPw]             = useState('');
  const [loginLoading, setLoginLoading]   = useState(false);

  /* Signup state */
  const [form, setForm]       = useState({ firstName:'', lastName:'', email:'', password:'', confirmPassword:'', agreeTerms:false });
  const [errors, setErrors]   = useState({});
  const [signupLoading, setSignupLoading] = useState(false);

  /* Toast */
  const [toast, setToast] = useState({ message: '', type: 'info' });
  const showToast = (message, type = 'info') => setToast({ message, type });
  const clearToast = () => setToast({ message: '', type: 'info' });

  /* ── handlers ── */
  async function handleLogin(e) {
    e.preventDefault();
    setLoginLoading(true);
    try {
      const res = await authApi.login(loginEmail, loginPw);
      try { localStorage.setItem('mithi_user', JSON.stringify(res.user || {})); } catch { /* storage full */ }

      const pending = takePendingCart();
      if (pending) {
        try {
          await cartApi.add(pending.id, pending.qty || 1);
          showToast(`${pending.name} is in your cart — almost yours!`, 'success');
          setTimeout(() => navigate('/cart'), 900);
          return;
        } catch {
          showToast(`Welcome back, ${res.user.name}! Re-add ${pending.name} from the shop when ready.`, 'info');
          setTimeout(() => navigate('/home'), 1200);
          return;
        }
      }

      showToast(`Welcome back, ${res.user.name}!`, 'success');
      setTimeout(() => navigate('/home'), 1000);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoginLoading(false);
    }
  }

  async function handleSignup(e) {
    e.preventDefault();
    const errs = validate(form);
    if (Object.keys(errs).length) { setErrors(errs); return; }
    setErrors({});
    setSignupLoading(true);
    try {
      const res = await authApi.signup(form.firstName, form.lastName, form.email, form.password);
      showToast(`${res.message} Welcome, ${form.firstName}!`, 'success');
      setLoginEmail(form.email);
      setMode('login');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSignupLoading(false);
    }
  }

  function field(key) {
    return {
      value: form[key],
      onChange: e => { setForm(f => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })); setErrors(er => ({ ...er, [key]: '' })); },
      error: errors[key],
    };
  }

  /* ── render ── */
  return (
    <div className="login-page min-h-dvh flex p-3 sm:p-4 md:p-8">
      <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css" />

      <Toast message={toast.message} type={toast.type} onClose={clearToast} />

      <main
        data-mode={mode}
        className="relative my-auto w-full max-w-[75rem] grid gap-5 sm:gap-6 md:gap-8 lg:gap-12
                   md:grid-cols-[4fr_5fr] lg:grid-cols-2 bg-white rounded-[24px] sm:rounded-[32px]
                   border border-orange-100/60 shadow-card-glow p-4 sm:p-6 md:p-8 lg:p-11"
        style={{ '--tw-shadow': '0 30px 70px -10px rgba(235,110,40,0.38), 0 15px 35px -10px rgba(0,0,0,0.12)' }}
      >
        {/* ── LEFT: Banner ── */}
        <section className="banner relative min-h-[170px] sm:min-h-[220px] md:min-h-[35rem] lg:min-h-[43.75rem]" style={{ containerType:'inline-size' }}>
          <div className="banner-surface absolute inset-0 rounded-2xl sm:rounded-3xl overflow-hidden" aria-hidden="true">
            <img src={bannerVineTop}    alt="" className="absolute inset-0 w-full h-full object-cover" />
            <img src={bannerVineBottom} alt="" className="absolute inset-x-0 bottom-0 w-full h-auto" />
            <img src={bannerShadow}     alt="" className={`banner-shadow absolute bottom-0 left-1/2 -translate-x-1/2 w-[60%] md:bottom-[-1%] md:w-[80%] brightness-[0.8] transition-opacity duration-300 ${mode === 'signup' ? 'opacity-0' : 'opacity-100'}`} />
          </div>

          <div className="relative z-20 p-4 sm:p-5 md:p-9 flex flex-col items-start w-fit max-w-full mx-auto">
            <p className="brand-wordmark">Mithi</p>
            <p className="brand-tagline mt-1 md:mt-2">Tara na, Sis!</p>
          </div>

          <img
            src={logov4}
            alt="Mithi tarsier hugging a shopping bag"
            className={`banner-art absolute z-10 h-auto max-w-none drop-shadow-xl left-1/2 -translate-x-1/2 bottom-0 w-[42%] sm:w-[58%] md:translate-x-0 md:left-[-4%] md:bottom-[3%] md:w-[122%] transition-all duration-300 ${mode === 'signup' ? 'opacity-0 translate-y-3 pointer-events-none' : 'opacity-100'}`}
          />
          <img
            src={tarsier}
            alt=""
            aria-hidden="true"
            className={`banner-art absolute z-10 h-auto max-w-none drop-shadow-xl left-1/2 -translate-x-1/2 bottom-0 w-[34%] sm:w-[44%] md:translate-x-0 md:left-[-6%] md:w-[110%] transition-all duration-300 ${mode === 'login' ? 'opacity-0 translate-y-3 pointer-events-none' : 'opacity-100'}`}
          />
        </section>

        {/* ── RIGHT: Forms ── */}
        <section className="flex flex-col justify-center md:px-1 lg:px-6 py-2">

          {/* Login form */}
          {mode === 'login' && (
            <div>
              <h1 tabIndex={-1} className="text-[1.75rem] md:text-[2.5rem] font-extrabold text-[#475467] tracking-tight flex items-center gap-3">
                Login na, Sis! <img src={leafColored} alt="" />
              </h1>
              <p className="mt-2 mb-6 text-sm text-gray-500 leading-relaxed">
                Welcome back! We are thrilled to see you again and help you pick up right where you left off.
              </p>

              <form className="space-y-4" noValidate onSubmit={handleLogin}>
                <TextField
                  id="email" label="Your Email or Username" placeholder="name@example.com or username"
                  autoComplete="username" value={loginEmail} onChange={e => setLoginEmail(e.target.value)}
                />
                <PasswordField
                  id="password" label="Your Password" value={loginPw}
                  onChange={e => setLoginPw(e.target.value)} autoComplete="current-password"
                />
                <div className="flex flex-wrap items-center justify-between gap-x-4 text-xs">
                  <button type="button" className="inline-flex items-center min-h-[44px] text-[#475467] underline font-medium hover:text-orange-600">
                    Forgot your Password?
                  </button>
                </div>
                <button type="submit" className="btn-primary" disabled={loginLoading}>
                  <span>{loginLoading ? 'Logging in…' : 'Login'}</span>
                  {loginLoading && <i className="fas fa-spinner fa-spin ml-2" aria-hidden="true" />}
                </button>
              </form>
            </div>
          )}

          {/* Signup form */}
          {mode === 'signup' && (
            <div>
              <h1 tabIndex={-1} className="text-[1.75rem] md:text-[2.5rem] font-extrabold text-[#475467] tracking-tight flex items-center gap-3">
                Sign up na, Sis! <img src={leafColored} alt="" />
              </h1>
              <p className="mt-2 mb-5 text-sm text-gray-500 leading-relaxed">
                Welcome to our community! Explore collections and enjoy effortless shopping!
              </p>

              <form className="space-y-3.5" noValidate onSubmit={handleSignup}>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-3">
                  <TextField id="firstName" label="Your First Name" placeholder="Juan" autoComplete="given-name"  {...field('firstName')} />
                  <TextField id="lastName"  label="Your Last Name"  placeholder="Dela Cruz" autoComplete="family-name" {...field('lastName')} />
                </div>
                <TextField id="signupEmail" label="Your Email" type="email" placeholder="name@example.com" autoComplete="email" {...field('email')} />
                <PasswordField id="signupPassword"   label="Your Password"    autoComplete="new-password" {...field('password')} />
                <PasswordField id="confirmPassword"  label="Confirm Password" autoComplete="new-password" {...field('confirmPassword')} />

                <div className="flex flex-col items-center text-xs">
                  <label className="inline-flex items-center gap-2 min-h-[44px] cursor-pointer select-none text-gray-600 font-medium">
                    <input
                      type="checkbox"
                      id="agreeTerms"
                      className={`check${errors.agreeTerms ? ' is-invalid' : ''}`}
                      checked={form.agreeTerms}
                      onChange={e => { setForm(f => ({ ...f, agreeTerms: e.target.checked })); setErrors(er => ({ ...er, agreeTerms: '' })); }}
                    />
                    <span>I agree to the <a href="/terms" className="underline font-bold text-[#475467] hover:text-orange-500">Terms &amp; Privacy Policies</a></span>
                  </label>
                  {errors.agreeTerms && (
                    <p role="alert" className="text-[11px] text-[#E5484D] font-medium">{errors.agreeTerms}</p>
                  )}
                </div>

                <button type="submit" className="btn-primary" disabled={signupLoading}>
                  <span>{signupLoading ? 'Creating Account…' : 'Get Started'}</span>
                  {signupLoading && <i className="fas fa-spinner fa-spin ml-2" aria-hidden="true" />}
                </button>
              </form>
            </div>
          )}

          {/* Social logins */}
          <div className="relative my-5 flex items-center justify-center">
            <div className="absolute inset-x-0 top-1/2 border-t border-gray-200" />
            <span className="relative px-4 bg-white text-[11px] text-gray-400 font-medium">or continue with</span>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <button type="button" className="btn-social" aria-label="Continue with Google">
              <GoogleIcon />
            </button>
            <button type="button" className="btn-social text-[#1877F2]" aria-label="Continue with Facebook">
              <i className="fab fa-facebook text-lg" aria-hidden="true" />
            </button>
            <button type="button" className="btn-social text-black" aria-label="Continue with phone number">
              <i className="fas fa-mobile-alt text-lg" aria-hidden="true" />
            </button>
          </div>

          {mode === 'login' ? (
            <p className="mt-4 text-center text-xs text-gray-500 font-medium">
              Don't have an account?{' '}
              <button type="button" onClick={() => setMode('signup')} className="inline-flex items-center min-h-[44px] px-1 text-orange-500 font-bold hover:underline">
                Sign Up
              </button>
            </p>
          ) : (
            <p className="mt-4 text-center text-xs text-gray-500 font-medium">
              Already have an account?{' '}
              <button type="button" onClick={() => setMode('login')} className="inline-flex items-center min-h-[44px] px-1 text-orange-500 font-bold hover:underline">
                Login
              </button>
            </p>
          )}
        </section>
      </main>
    </div>
  );
}
