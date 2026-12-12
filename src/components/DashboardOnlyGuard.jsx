import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";

const VERIFICATION_STORAGE_KEY = "mithi_seller_verification";
const DEFAULT_BACKEND_URL = "https://mithi-kgae.onrender.com";
const API_BASE = (
  (import.meta.env.VITE_API_BASE_URL || "").trim() || DEFAULT_BACKEND_URL
).replace(/\/+$/, "");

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

function readSellerVerification() {
  try {
    const raw = localStorage.getItem(VERIFICATION_STORAGE_KEY);
    if (!raw) {
      return {
        status: "none",
        isApproved: false,
        hasSellerAccess: false,
        isTrialActive: false,
        trialEndsAt: null,
        message: "",
      };
    }
    const parsed = JSON.parse(raw);
    const status = String(parsed?.status || "none").toLowerCase();
    const isApproved =
      typeof parsed?.isApproved === "boolean"
        ? parsed.isApproved
        : status === "approved";
    const isTrialActive = Boolean(parsed?.isTrialActive);
    const hasSellerAccess =
      typeof parsed?.hasSellerAccess === "boolean"
        ? parsed.hasSellerAccess
        : isApproved || isTrialActive;

    return {
      status: isApproved ? "approved" : status,
      isApproved,
      hasSellerAccess,
      isTrialActive,
      trialEndsAt: parsed?.trialEndsAt || null,
      message: parsed?.message || "",
    };
  } catch {
    return {
      status: "none",
      isApproved: false,
      hasSellerAccess: false,
      isTrialActive: false,
      trialEndsAt: null,
      message: "",
    };
  }
}

function writeSellerVerification(
  status,
  isApproved,
  message = "",
  extra = {},
) {
  try {
    const isTrialActive = Boolean(extra.isTrialActive);
    const hasSellerAccess =
      typeof extra.hasSellerAccess === "boolean"
        ? extra.hasSellerAccess
        : isApproved || isTrialActive;

    localStorage.setItem(
      VERIFICATION_STORAGE_KEY,
      JSON.stringify({
        status: isApproved ? "approved" : status,
        isApproved,
        hasSellerAccess,
        isTrialActive,
        trialEndsAt: extra.trialEndsAt || null,
        message,
        updatedAt: new Date().toISOString(),
      }),
    );
  } catch {
    /* ignore storage errors */
  }
}

export default function DashboardOnlyGuard({ children }) {
  const [verification, setVerification] = useState(() =>
    readSellerVerification(),
  );
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let active = true;

    async function verifyWithBackend() {
      const token = readAuthToken();
      const headers = token ? { Authorization: `Bearer ${token}` } : {};

      try {
        const res = await fetch(
          `${API_BASE}/Seller/seller_application.php?action=my_status`,
          { credentials: "include", headers },
        );
        const payload = await res.json().catch(() => null);

        if (!active) return;

        if (res.ok && payload) {
          const isApproved = Boolean(payload.isApproved);
          const isTrialActive = Boolean(payload.isTrialActive);
          const hasSellerAccess =
            typeof payload.hasSellerAccess === "boolean"
              ? payload.hasSellerAccess
              : isApproved || isTrialActive;
          const rawStatus = String(
            payload.data?.applicationStatus ||
              (isApproved ? "approved" : "deferred"),
          ).toLowerCase();
          const nextStatus = isApproved ? "approved" : rawStatus;
          const daysLeft = Number(payload.trialDaysRemaining || 0);
          const nextMessage = isApproved
            ? ""
            : isTrialActive
              ? `3-day seller trial active (${daysLeft} day${daysLeft === 1 ? "" : "s"} left) while awaiting admin approval.`
              : nextStatus === "trial expired"
                ? "Your 3-day seller trial ended before approval. Your account returned to customer and your products are hidden."
                : "Submit your business info to start your 3-day seller trial while awaiting admin approval.";

          writeSellerVerification(nextStatus, isApproved, nextMessage, {
            hasSellerAccess,
            isTrialActive,
            trialEndsAt: payload.trialEndsAt || null,
          });
          setVerification({
            status: nextStatus,
            isApproved,
            hasSellerAccess,
            isTrialActive,
            trialEndsAt: payload.trialEndsAt || null,
            message: nextMessage,
          });
        } else if (res.status === 401 || res.status === 403) {
          writeSellerVerification(
            "none",
            false,
            "Sign in with an active account to access seller features.",
            { hasSellerAccess: false, isTrialActive: false },
          );
          setVerification({
            status: "none",
            isApproved: false,
            hasSellerAccess: false,
            isTrialActive: false,
            trialEndsAt: null,
            message:
              "Sign in with an active account to access seller features.",
          });
        }
      } catch {
        /* keep cached state if offline */
      } finally {
        if (active) setChecking(false);
      }
    }

    verifyWithBackend();
    return () => {
      active = false;
    };
  }, []);

  if (checking && !verification.hasSellerAccess) {
    return null;
  }

  if (!verification.hasSellerAccess) {
    return (
      <Navigate
        to="/seller/dashboard"
        replace
        state={{
          verificationStatus: verification.status,
          isApprovedSeller: verification.isApproved,
          isTrialActive: false,
          blockedFeatureNotice:
            verification.message ||
            "Your 3-day seller trial is not active. Submit business info or await admin approval.",
        }}
      />
    );
  }

  return children;
}