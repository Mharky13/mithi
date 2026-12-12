import { Link } from "react-router-dom";

const VERIFICATION_STORAGE_KEY = "mithi_seller_verification";

export function getSellerVerificationState() {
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

export default function SellerDeferredNotice() {
  const { status, message } = getSellerVerificationState();

  if (status !== "deferred") return null;

  return (
    <div
      role="alert"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        flexWrap: "wrap",
        gap: 12,
        padding: "12px 16px",
        marginBottom: 18,
        borderRadius: 12,
        background: "#fff4e5",
        border: "1px solid #f2c078",
        color: "#7a3e00",
        fontSize: 13,
        fontWeight: 600,
      }}
    >
      <span>
        {message ||
          "You need to submit your business info to access other seller features."}
      </span>
      <Link
        to="/seller/onboarding/business"
        style={{
          color: "#9c4200",
          fontWeight: 700,
          textDecoration: "underline",
        }}
      >
        Submit business info
      </Link>
    </div>
  );
}