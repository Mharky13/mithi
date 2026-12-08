import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import SellerShell from "../../components/SellerShell";
import { peso } from "../../hooks/sellerData";
import { pill } from "../../hooks/useSeller";
import { sellerApi } from "../../../api/auth";

export default function DeliveryStatusPage() {
  const ordersBodyRef = useRef(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [pushBanner, setPushBanner] = useState("");

  useEffect(() => {
    let cancelled = false;
    const bodyEl = ordersBodyRef.current;

    const loadDeliveries = () => {
      sellerApi
        .orders()
        .then((orderResponse) => {
          if (cancelled || !bodyEl) return;
          const orders = Array.isArray(orderResponse?.data?.items)
            ? orderResponse.data.items
            : [];

          bodyEl.innerHTML = orders
            .map((order) => {
              const st = String(order.status || "").toLowerCase();
              const orderKey = order.order_no || order.id;
              const canDecide = ["pending", "not_approved"].includes(st);

              let actionHtml = `<span style="font-size:12px;color:var(--muted-foreground)">In Deliveries</span>`;
              if (canDecide) {
                actionHtml = `<button type="button" class="edit-btn" data-order-id="${escapeHtml(orderKey)}" data-decision="approve" style="margin-right:6px">Approve</button><button type="button" class="edit-btn" data-order-id="${escapeHtml(orderKey)}" data-decision="reject" style="background:transparent;border:1px solid var(--border);color:var(--foreground)">Not Approve</button>`;
              } else if (["cancelled", "canceled", "rejected"].includes(st)) {
                actionHtml = `<span style="font-size:12px;color:var(--muted-foreground)">Not Approved</span>`;
              }

              return `<tr><td><strong>${escapeHtml(orderKey)}</strong></td><td>${escapeHtml(order.buyer || "")}</td><td>${peso(Number(order.total ?? 0))}</td><td>${pill(order.status)}</td><td>${actionHtml}</td></tr>`;
            })
            .join("");
        })
        .catch((error) => {
          if (!cancelled && bodyEl) {
            bodyEl.innerHTML = `<tr><td colspan="5">${escapeHtml(error.message || "Could not load orders.")}</td></tr>`;
          }
        });
    };

    loadDeliveries();

    const onTableClick = async (event) => {
      const btn = event.target.closest("button[data-decision]");
      if (!btn || !bodyEl?.contains(btn)) return;

      const orderNo = btn.dataset.orderId;
      const decision = btn.dataset.decision;
      const isApprove = decision === "approve";
      const rowButtons = btn.parentElement?.querySelectorAll("button[data-decision]") || [btn];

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

        const res = await fetch(endpoint, {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            ...headers,
          },
          body: JSON.stringify({
            action: isApprove ? "approve_order" : "reject_order",
            order_no: orderNo,
            note: isApprove
              ? "Seller approved order and sent to deliveries"
              : "Seller marked order as not approved",
            ...(authToken ? { auth_token: authToken } : {}),
          }),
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

        const trk = json?.data?.tracking_no ? ` · Tracking: ${json.data.tracking_no}` : "";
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
        const rejectBtn = btn.parentElement?.querySelector('button[data-decision="reject"]');
        const approveBtn = btn.parentElement?.querySelector('button[data-decision="approve"]');
        if (approveBtn) approveBtn.textContent = "Approve";
        if (rejectBtn) rejectBtn.textContent = "Not Approve";
      }
    };

    bodyEl?.addEventListener("click", onTableClick);
    return () => {
      cancelled = true;
      bodyEl?.removeEventListener("click", onTableClick);
    };
  }, [refreshKey]);

  return (
    <SellerShell>
      <section className="page-banner">
        <div>
          <h1>Delivery Status</h1>
          <p>Track and approve orders heading to delivery.</p>
        </div>
        <Link
          to="/seller/dashboard"
          className="btn-outline"
          style={{ minWidth: 140, padding: "0 14px" }}
        >
          Back to Dashboard
        </Link>
      </section>
      <section className="panel flex-col">
        <h2>Orders</h2>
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
            <tbody id="delivery-orders" ref={ordersBodyRef}></tbody>
          </table>
        </div>
      </section>
    </SellerShell>
  );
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