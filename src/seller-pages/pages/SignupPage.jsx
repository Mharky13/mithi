import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import AuthShell from "../components/AuthShell";
import { applyErrors as formsApplyErrors } from "../hooks/useForms";
import { isPhMobile, isEmail } from "../hooks/sellerData";
import { authApi } from "../../api/auth";
import bagBlue from "../../seller/images/bag-blue.png";
import bagOrange from "../../seller/images/bag-orange.png";

const isNamePart = (value) => /^[\p{L} '-]+$/u.test(String(value || "").trim());

export default function SignupPage() {
  const navigate = useNavigate();
  const formRef = useRef(null);
  const termsRef = useRef(null);
  const termsWrapRef = useRef(null);
  const termsErrorRef = useRef(null);
  const submittingRef = useRef(false);
  const [submitted, setSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [serverError, setServerError] = useState("");

  useEffect(() => {
    const form = formRef.current;
    const terms = termsRef.current;
    const termsWrap = termsWrapRef.current;
    const termsError = termsErrorRef.current;

    const values = () => ({
      firstName: document.getElementById("firstName")?.value || "",
      lastName: document.getElementById("lastName")?.value || "",
      mobile: document.getElementById("mobile")?.value || "",
      email: document.getElementById("email")?.value || "",
      password: document.getElementById("password")?.value || "",
      confirm: document.getElementById("confirm")?.value || "",
    });

    const validate = () => {
      const v = values();
      const errors = {};
      if (!isNamePart(v.firstName)) errors.firstName = "Enter your first name.";
      if (!isNamePart(v.lastName)) errors.lastName = "Enter your last name.";
      if (!isPhMobile(v.mobile)) errors.mobile = "Enter a valid mobile number.";
      if (!isEmail(v.email)) errors.email = "Enter a valid email address.";
      if (v.password.length < 8) errors.password = "Use at least 8 characters.";
      if (!v.confirm || v.confirm !== v.password)
        errors.confirm = "Passwords do not match.";
      if (!terms?.checked)
        errors.terms = "Agree to the Terms & Privacy Policies to continue.";
      return errors;
    };

    const render = (force = false) => {
      const errors = submitted || force ? validate() : {};
      formsApplyErrors(form, errors);
      if (termsWrap)
        termsWrap.classList.toggle("is-invalid", Boolean(errors.terms));
      if (termsError) {
        termsError.hidden = !errors.terms;
        termsError.textContent = errors.terms || "";
      }
      if (terms) {
        if (errors.terms) {
          terms.setAttribute("aria-invalid", "true");
          terms.setAttribute("aria-describedby", "terms-error");
        } else {
          terms.removeAttribute("aria-invalid");
          terms.removeAttribute("aria-describedby");
        }
      }
      return errors;
    };

    const handleSubmit = async (e) => {
      e.preventDefault();
      setSubmitted(true);
      setServerError("");
      if (submittingRef.current || Object.keys(render(true)).length > 0) return;

      const formValues = values();
      const firstName = formValues.firstName.trim();
      const lastName = formValues.lastName.trim();
      submittingRef.current = true;
      setIsSubmitting(true);
      let accountCreated = false;
      try {
        await authApi.signup(
          firstName,
          lastName,
          formValues.email,
          formValues.password,
          formValues.mobile,
          "seller",
        );
        accountCreated = true;
        await authApi.login(formValues.email, formValues.password);
        navigate("/seller/onboarding/shop");
      } catch (error) {
        setServerError(
          accountCreated
            ? "Your account was created, but we could not sign you in. Please sign in to continue."
            : error.message ||
                "We could not create your account. Please try again.",
        );
      } finally {
        submittingRef.current = false;
        setIsSubmitting(false);
      }
    };

    const handleInput = () => {
      setServerError("");
      if (submitted) render();
    };

    const handleTermsChange = () => {
      if (submitted) render();
    };

    form.addEventListener("submit", handleSubmit);
    form.addEventListener("input", handleInput);
    terms.addEventListener("change", handleTermsChange);

    return () => {
      form.removeEventListener("submit", handleSubmit);
      form.removeEventListener("input", handleInput);
      terms.removeEventListener("change", handleTermsChange);
    };
  }, [submitted, navigate]);

  return (
    <AuthShell page="signup">
      <section className="auth-hero">
        <h1>
          <span className="hero-name">Mithi</span>
          <span className="hero-sub">Seller Center</span>
        </h1>
        <p className="auth-tagline">Your shop starts here.</p>
        <div className="auth-bags-mobile" aria-hidden="true">
          <img
            className="bag-blue"
            src={bagBlue}
            alt=""
            width="1000"
            height="798"
          />
          <img
            className="bag-orange"
            src={bagOrange}
            alt=""
            width="1000"
            height="798"
          />
        </div>
      </section>
      <section className="auth-card is-signup">
        <div>
          <h2 className="signup-title">Create your seller account</h2>
          <p className="signup-lead">
            Create your account first. Your shop details come next.
          </p>
          <form
            className="signup-form"
            id="signup-form"
            ref={formRef}
            noValidate
          >
            <div className="signup-fields">
              <div className="auth-field is-md" data-field="firstName">
                <div className="auth-label-row">
                  <label className="auth-label" htmlFor="firstName">
                    First name
                  </label>
                </div>
                <input
                  className="auth-input"
                  id="firstName"
                  name="firstName"
                  type="text"
                  placeholder="Enter your first name"
                  data-placeholder="Enter your first name"
                  autoComplete="given-name"
                />
                <p className="auth-error" id="firstName-error" hidden></p>
              </div>
              <div className="auth-field is-md" data-field="lastName">
                <div className="auth-label-row">
                  <label className="auth-label" htmlFor="lastName">
                    Last name
                  </label>
                </div>
                <input
                  className="auth-input"
                  id="lastName"
                  name="lastName"
                  type="text"
                  placeholder="Enter your last name"
                  data-placeholder="Enter your last name"
                  autoComplete="family-name"
                />
                <p className="auth-error" id="lastName-error" hidden></p>
              </div>
              <div className="auth-field is-md" data-field="mobile">
                <div className="auth-label-row">
                  <label className="auth-label" htmlFor="mobile">
                    Mobile number
                  </label>
                </div>
                <input
                  className="auth-input"
                  id="mobile"
                  name="mobile"
                  type="tel"
                  placeholder="+63 9XX XXX XXXX"
                  data-placeholder="+63 9XX XXX XXXX"
                  inputMode="numeric"
                  autoComplete="tel"
                  maxLength={13}
                  onInput={(e) => {
                    e.currentTarget.value = e.currentTarget.value
                      .replace(/\D/g, "")
                      .slice(0, 13);
                  }}
                />
                <p className="auth-error" id="mobile-error" hidden></p>
              </div>
              <div className="auth-field is-md" data-field="email">
                <div className="auth-label-row">
                  <label className="auth-label" htmlFor="email">
                    Email address
                  </label>
                </div>
                <input
                  className="auth-input"
                  id="email"
                  name="email"
                  type="email"
                  placeholder="you@example.com"
                  data-placeholder="you@example.com"
                  autoComplete="email"
                />
                <p className="auth-error" id="email-error" hidden></p>
              </div>
              <div className="auth-field is-md" data-field="password">
                <div className="auth-label-row">
                  <label className="auth-label" htmlFor="password">
                    Password
                  </label>
                </div>
                <input
                  className="auth-input"
                  id="password"
                  name="password"
                  type="password"
                  placeholder="At least 8 characters"
                  data-placeholder="At least 8 characters"
                  autoComplete="new-password"
                />
                <p className="auth-error" id="password-error" hidden></p>
              </div>
              <div className="auth-field is-md tight" data-field="confirm">
                <div className="auth-label-row">
                  <label className="auth-label" htmlFor="confirm">
                    Confirm Password
                  </label>
                </div>
                <input
                  className="auth-input"
                  id="confirm"
                  name="confirm"
                  type="password"
                  placeholder="Re-enter your password"
                  data-placeholder="Re-enter your password"
                  autoComplete="new-password"
                />
                <p className="auth-error" id="confirm-error" hidden></p>
              </div>
            </div>
            <div className="terms" id="terms-wrap" ref={termsWrapRef}>
              <label>
                <input type="checkbox" id="terms" name="terms" ref={termsRef} />
                <span>
                  I agree to the{" "}
                  <a href="#terms">Terms &amp; Privacy Policies</a>
                </span>
              </label>
              <p className="terms-error" id="terms-error" hidden></p>
            </div>
            <p className="auth-error" role="alert" hidden={!serverError}>
              {serverError}
            </p>
            <button type="submit" className="btn-auth" disabled={isSubmitting}>
              {isSubmitting ? "Creating account…" : "Create account & continue"}
            </button>
            <p className="signup-foot">
              Already selling on Mithi? <a href="/seller/login">Sign in</a>
            </p>
          </form>
        </div>
      </section>
    </AuthShell>
  );
}
