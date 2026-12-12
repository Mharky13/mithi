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