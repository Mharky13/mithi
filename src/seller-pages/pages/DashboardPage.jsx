import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import SellerShell from "../components/SellerShell";
import { peso } from "../hooks/sellerData";
import { pill } from "../hooks/useSeller";
import { sellerApi } from "../../api/auth";

const VERIFICATION_STORAGE_KEY = "mithi_seller_verification";

function readVerificationState() {
  try {
    const raw = localStorage.getItem(VERIFICATION_STORAGE_KEY);
    if (!raw) return { status: "approved", message: "" };
    const parsed = JSON.parse(raw);
    return {
      status: String(parsed?.status || "approved").toLowerCase(),
      message: String(parsed?.message || ""),
    };
  } catch {
    return { status: "approved", message: "" };
  }
}

export default function DashboardPage() {
  const location = useLocation();
  const statsRef = useRef(null);
  const ordersBodyRef = useRef(null);
  const stockListRef = useRef(null);
  const loaderRef = useRef(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [pushBanner, setPushBanner] = useState("");
  const [verification, setVerification] = useState(() =>
    readVerificationState(),
  );

  useEffect(() => {
    setVerification(readVerificationState());
  }, [location.key, refreshKey]);

  const effectiveStatus = String(
    location.state?.verificationStatus || verification.status || "approved",
  ).toLowerCase();
  const isLimitedAccess =
    effectiveStatus === "deferred" || effectiveStatus === "rejected";
  const isWaitingApproval =
    effectiveStatus === "pending" || Boolean(location.state?.justSubmittedNow);

  useEffect(() => {
    let cancelled = false;
    const bodyEl = ordersBodyRef.current;

    const loadSellerData = (isBackground = false) => {
      Promise.all([
        sellerApi.reports(),
        sellerApi.orders(),
        sellerApi.products({ page_size: 50 }),
      ])
        .then(([reports, orderResponse, productResponse]) => {
          if (cancelled) return;
          const reportData = reports?.data || {};
          const orders = Array.isArray(orderResponse?.data?.items)
            ? orderResponse.data.items
            : [];
          const products = Array.isArray(productResponse?.data?.items)
            ? productResponse.data.items
            : [];
          const lowStock = products.filter(
            (product) =>
              Number(product.quantity ?? 0) <=
              Number(product.reorderLevel ?? 5),
          );

          const pendingCount = orders.filter(
            (order) =>
              ![
                "delivered",
                "complete",
                "completed",
                "cancelled",
                "canceled",
                "not_approved",
              ].includes(String(order.status || "").toLowerCase()),
          ).length;

          const stats = [
            {
              label: "Total sale",
              value: peso(Number(reportData.sales_total ?? 0)),
              icon: "wallet",
            },
            {
              label: "Total orders",
              value: Number(reportData.order_count ?? 0),
              icon: "receipt-text",
            },
            { label: "Pending Orders", value: pendingCount, icon: "box" },
            {
              label: "Low/ Out of stock",
              value: lowStock.length,
              icon: "triangle-alert",
            },
          ];

          if (statsRef.current) {
            statsRef.current.innerHTML = stats
              .map(
                (stat) =>
                  `<section class="panel p-4"><div class="stat-head"><span class="stat-icon">${iconHtml(stat.icon)}</span><p class="stat-label">${stat.label}</p></div><p class="stat-value">${escapeHtml(stat.value)}</p></section>`,
              )
              .join("");
          }

          if (bodyEl) {
            bodyEl.innerHTML = orders
              .slice(0, 8)
              .map((order) => {
                const st = String(order.status || "").toLowerCase();
                const orderKey = order.order_no || order.id;
                const canDecide = ["pending", "not_approved"].includes(st);

                let actionHtml = `<span style="font-size:12px;color:var(--muted-foreground)">In Deliveries</span>`;
                if (canDecide) {
                  const disabledAttr = isLimitedAccess ? " disabled" : "";
                  actionHtml = `<button type="button" class="edit-btn" data-order-id="${escapeHtml(orderKey)}" data-decision="approve"${disabledAttr} style="margin-right:6px">Approve</button><button type="button" class="edit-btn" data-order-id="${escapeHtml(orderKey)}" data-decision="reject"${disabledAttr} style="background:transparent;border:1px solid var(--border);color:var(--foreground)">Not Approve</button>`;
                } else if (
                  ["cancelled", "canceled", "rejected"].includes(st)
                ) {
                  actionHtml = `<span style="font-size:12px;color:var(--muted-foreground)">Not Approved</span>`;
                }

                return `<tr><td><strong>${escapeHtml(orderKey)}</strong></td><td>${escapeHtml(order.buyer || "")}</td><td>${peso(Number(order.total ?? 0))}</td><td>${pill(order.status)}</td><td>${actionHtml}</td></tr>`;
              })
              .join("");
          }

          if (stockListRef.current) {
            stockListRef.current.innerHTML = lowStock
              .map(
                (product) =>
                  `<li>${escapeHtml(product.name)}<span class="stock-badge">${Number(product.quantity ?? 0) === 0 ? "Out of stock" : `${Number(product.quantity ?? 0)} left`}</span></li>`,
              )
              .join("");
          }
        })
        .catch((error) => {
          if (!cancelled && !isBackground && statsRef.current) {
            statsRef.current.textContent =
              error.message || "Could not load seller data.";
          }
        });
    };

    loaderRef.current = loadSellerData;
    loadSellerData(false);

    const onTableClick = async (event) => {
      const btn = event.target.closest("button[data-decision]");
      if (!btn || !bodyEl?.contains(btn)) return;

      if (isLimitedAccess) {
        setPushBanner(
          "Limited access: Click Submit now to complete business verification and wait for admin approval.",
        );
        return;
      }

      const orderNo = btn.dataset.orderId;
      const decision = btn.dataset.decision; // "approve" | "reject"
      const isApprove = decision === "approve";
      const rowButtons =
        btn.parentElement?.querySelectorAll("button[data-decision]") || [btn];

      rowButtons.forEach((b) => {
        b.disabled = true;
      });
      btn.textContent = isApprove ? "Approving…" : "Updating…";
      setPushBanner("");

      try {
        const endpoint = "/backend-php/Seller/seller_dashboard.php";
        const headers = {};
        let authToken = "";
        try {
          authToken =
            localStorage.getItem("mithi_auth_token") ||
            localStorage.getItem("mithi_token") ||
            localStorage.getItem("token") ||
            "";
          if (authToken) headers.Authorization = `Bearer ${authToken}`;
        } catch {
          /* ignore storage access errors */
        }

        const requestPayload = {
          action: isApprove ? "approve_order" : "reject_order",
          order_no: orderNo,
          note: isApprove
            ? "Seller approved order and sent to deliveries"
            : "Seller marked order as not approved",
          ...(authToken ? { auth_token: authToken } : {}),
        };

        const res = await fetch(endpoint, {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            ...headers,
          },
          body: JSON.stringify(requestPayload),
        });

        const rawText = await res.text();
        let json = {};
        try {
          json = JSON.parse(rawText.replace(/^\uFEFF/, "").trim());
        } catch {
          json = {};
        }

        if (!res.ok || !json?.success) {
          const detail =
            json?.message ||
            json?.error ||
            (rawText && rawText.trim() ? rawText.trim().slice(0, 160) : "");
          throw new Error(
            detail
              ? `${detail} (HTTP ${res.status})`
              : `Could not update order (HTTP ${res.status}).`,
          );
        }

        const trk = json?.data?.tracking_no
          ? ` · Tracking: ${json.data.tracking_no}`
          : "";
        setPushBanner(
          isApprove
            ? `Order ${orderNo}: Approved and sent to Deliveries${trk}.`
            : `Order ${orderNo}: Marked as Not Approved in Orders.`,
        );
        setRefreshKey((k) => k + 1);
      } catch (err) {
        setPushBanner(err.message || "Failed to update order.");
        rowButtons.forEach((b) => {
          b.disabled = false;
        });
        const rejectBtn = btn.parentElement?.querySelector(
          'button[data-decision="reject"]',
        );
        const approveBtn = btn.parentElement?.querySelector(
          'button[data-decision="approve"]',
        );
        if (approveBtn) approveBtn.textContent = "Approve";
        if (rejectBtn) rejectBtn.textContent = "Not Approve";
      }
    };

    bodyEl?.addEventListener("click", onTableClick);
    return () => {
      cancelled = true;
      bodyEl?.removeEventListener("click", onTableClick);
    };
  }, [isLimitedAccess]);

  useEffect(() => {
    if (refreshKey > 0) {
      loaderRef.current?.(false);
    }
  }, [refreshKey]);

  useEffect(() => {
    const pollTimer = setInterval(() => {
      loaderRef.current?.(true);
    }, 5000);
    return () => clearInterval(pollTimer);
  }, []);

  return (
    <SellerShell>
      <section className="page-banner">
        <div>
          <h1>Kamusta, Sis</h1>
          <p>A little overview of your shop today.</p>
        </div>
        <Link
          to="/home"
          className="btn-outline"
          style={{ minWidth: 140, padding: "0 14px" }}
        >
          Go to Homepage
        </Link>
        <span data-banner-mark></span>
      </section>

      {isLimitedAccess && (
        <section
          className="panel"
          role="region"
          aria-label="Limited seller access"
          style={{
            marginBottom: 16,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 16,
            flexWrap: "wrap",
            borderLeft: "4px solid var(--orange, #f97316)",
          }}
        >
          <div>
            <strong>Limited Access</strong>
            <p className="panel-desc" style={{ marginTop: 4 }}>
              {verification.message ||
                "You selected Submit Later. Your access to seller actions is limited until you submit your business information and an admin approves it."}
            </p>
          </div>
          <Link to="/seller/onboarding/business" className="btn-pill">
            Submit now
          </Link>
        </section>
      )}

      {isWaitingApproval && (
        <section
          className="panel"
          role="status"
          aria-label="Verification status"
          style={{
            marginBottom: 16,
            borderLeft: "4px solid #d97706",
          }}
        >
          <strong>Waiting for admin approval</strong>
          <p className="panel-desc" style={{ marginTop: 4 }}>
            Your business information has been submitted and is waiting for
            admin approval. Full access to all seller features will unlock once
            approved.
          </p>
        </section>
      )}

      <div className="stats-grid" id="stats" ref={statsRef}></div>
      <div className="dash-grid">
        <section className="panel flex-col">
          <h2>Recent Order</h2>
          <p className="panel-desc">
            Approve orders to send them to Deliveries, or mark as Not Approve to
            keep them in Orders.
          </p>
          {pushBanner && (
            <div
              style={{
                marginTop: 12,
                padding: "10px 14px",
                borderRadius: 10,
                background: "#e6f6ec",
                color: "#226b4f",
                fontSize: 13,
                fontWeight: 600,
              }}
            >
              {pushBanner}
            </div>
          )}
          <div className="table-scroll mt-20">
            <table className="data-table compact">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Buyer</th>
                  <th>Total</th>
                  <th>Status</th>
                  <th>Approval</th>
                </tr>
              </thead>
              <tbody id="recent-orders" ref={ordersBodyRef}></tbody>
            </table>
          </div>
          <a className="btn-outline btn-view-all" href="/seller/orders">
            View all orders
          </a>
        </section>
        <div className="dash-side">
          <section className="panel">
            <h2>Stock Alert</h2>
            <p className="panel-desc">A little attention goes a long way.</p>
            <ul className="stock-list" id="stock-list" ref={stockListRef}></ul>
          </section>
          <section className="promo">
            <h2>Your next great day starts here.</h2>
            <p>
              Keep your products up to date so shoppers can find their next
              favorite.
            </p>
          </section>
        </div>
      </div>
    </SellerShell>
  );
}

function iconHtml(name) {
  const paths = {
    wallet:
      '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
    "receipt-text":
      '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M14 8H8"/><path d="M16 12H8"/><path d="M13 16H8"/>',
    box: '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
    "triangle-alert":
      '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  };
  const d = paths[name];
  if (!d) return "";
  return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
}

function escapeHtml(s) {
  return String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}