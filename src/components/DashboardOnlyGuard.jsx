import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";

const VERIFICATION_STORAGE_KEY = "mithi_seller_verification";
const DEFAULT_BACKEND_URL = "https://mithi-kgae.onrender.com";
const API_BASE = (
  (import.meta.env.VITE_API_BASE_URL || "").trim() || DEFAULT_BACKEND_URL
).replace(/\/+$/, "");

function readSellerVerification() {
  try {
    const raw = localStorage.getItem(VERIFICATION_STORAGE_KEY);
    if (!raw) return { status: "none", isApproved: false, message: "" };
    const parsed = JSON.parse(raw);
    const status = String(parsed?.status || "none").toLowerCase();
    const isApproved =
      typeof parsed?.isApproved === "boolean"
        ? parsed.isApproved
        : status === "approved";

    return {
      status: isApproved ? "approved" : status,
      isApproved,
      message: parsed?.message || "",
    };
  } catch {
    return { status: "none", isApproved: false, message: "" };
  }
}

function writeSellerVerification(status, isApproved, message = "") {
  try {
    localStorage.setItem(
      VERIFICATION_STORAGE_KEY,
      JSON.stringify({
        status: isApproved ? "approved" : status,
        isApproved,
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
      try {
        const res = await fetch(
          `${API_BASE}/Seller/seller_application.php?action=my_status`,
          { credentials: "include" },
        );
        const payload = await res.json().catch(() => null);

        if (!active) return;

        if (res.ok && payload) {
          const isApproved = Boolean(payload.isApproved);
          const rawStatus = String(
            payload.data?.applicationStatus ||
              (isApproved ? "approved" : "deferred"),
          ).toLowerCase();
          const nextStatus = isApproved ? "approved" : rawStatus;
          const nextMessage = isApproved
            ? ""
            : nextStatus === "pending"
              ? "Waiting for admin approval. Full shop features stay locked until approved."
              : "Other seller features are locked while business verification is incomplete. Complete verification to unlock them.";

          writeSellerVerification(nextStatus, isApproved, nextMessage);
          setVerification({
            status: nextStatus,
            isApproved,
            message: nextMessage,
          });
        } else if (res.status === 401 || res.status === 403) {
          writeSellerVerification(
            "none",
            false,
            "Sign in with an approved seller account to access full shop features.",
          );
          setVerification({
            status: "none",
            isApproved: false,
            message:
              "Sign in with an approved seller account to access full shop features.",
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

  if (checking && !verification.isApproved) {
    return null;
  }

  if (!verification.isApproved) {
    return (
      <Navigate
        to="/seller/dashboard"
        replace
        state={{
          verificationStatus: verification.status,
          isApprovedSeller: false,
          blockedFeatureNotice:
            verification.message ||
            "Full shop features stay locked until admin approval is granted.",
        }}
      />
    );
  }

  return children;
}