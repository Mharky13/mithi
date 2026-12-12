import { getSellerVerificationState } from "./SellerDeferredNotice";

export default function SellerFeatureLock({ children }) {
  const { status, message } = getSellerVerificationState();
  const isDeferred = status === "deferred";
  const notice =
    message || "You need to submit your business info to use this feature.";

  if (!isDeferred) return children;

  return (
    <div
      aria-disabled="true"
      title={notice}
      style={{
        opacity: 0.5,
        pointerEvents: "none",
        userSelect: "none",
        cursor: "not-allowed",
      }}
    >
      {children}
    </div>
  );
}