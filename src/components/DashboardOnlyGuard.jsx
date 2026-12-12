import { Navigate } from "react-router-dom";

const VERIFICATION_STORAGE_KEY = "mithi_seller_verification";

function readSellerVerification() {
  try {
    const raw = localStorage.getItem(VERIFICATION_STORAGE_KEY);
    if (!raw) return { status: "none", message: "" };
    const parsed = JSON.parse(raw);
    return {
      status: parsed?.status || "none",
      message: parsed?.message || "",
    };
  } catch {
    return { status: "none", message: "" };
  }
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL || "").trim().replace(/\/+$/, "");

async function syncSellerApprovalStatus() {
  const res = await fetch(`${API_BASE}/Backend/seller_application.php?action=my_status`, {
    credentials: "include",
  });
  const payload = await res.json().catch(() => null);
  if (res.ok && payload) {
    const appStatus = (payload.data?.applicationStatus || "deferred").toLowerCase();
    const isApproved = Boolean(payload.isApproved);
    localStorage.setItem(
      "mithi_seller_verification",
      JSON.stringify({
        status: isApproved ? "approved" : appStatus,
        isApproved,
        updatedAt: new Date().toISOString(),
      }),
    );
    return isApproved;
  }
  return false;
}

export default function DashboardOnlyGuard({ children }) {
  const verification = readSellerVerification();

  if (verification.status === "deferred") {
    return (
      <Navigate
        to="/seller/dashboard"
        replace
        state={{
          verificationStatus: "deferred",
          blockedFeatureNotice:
            verification.message ||
            "Other seller features are locked while Submit Later is active. Complete business verification to unlock them.",
        }}
      />
    );
  }

  return children;
}