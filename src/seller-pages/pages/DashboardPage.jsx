import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import SellerShell from "../components/SellerShell";
import { peso } from "../hooks/sellerData";
import { pill } from "../hooks/useSeller";
import { sellerApi } from "../../api/auth";

export default function DashboardPage() {
  const statsRef = useRef(null);
  const ordersBodyRef = useRef(null);
  const stockListRef = useRef(null);
  const loaderRef = useRef(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [pushBanner, setPushBanner] = useState("");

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
                const canPush = ["pending", "to_ship"].includes(st);
                const actionHtml = canPush
                  ? `<button type="button" class="edit-btn" data-push-order="${escapeHtml(order.id)}">${st === "pending" ? "Push to Dispatch" : "Re-push"}</button>`
                  : `<span style="font-size:12px;color:var(--muted-foreground)">In Dispatch</span>`;
                return `<tr><td><strong>${escapeHtml(order.id)}</strong></td><td>${escapeHtml(order.buyer || "")}</td><td>${peso(Number(order.total ?? 0))}</td><td>${pill(order.status)}</td><td>${actionHtml}</td></tr>`;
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
      const btn = event.target.closest("button[data-push-order]");
      if (!btn || !bodyEl?.contains(btn)) return;
      const orderNo = btn.dataset.pushOrder;
      btn.disabled = true;
      btn.textContent = "Pushing…";
      setPushBanner("");

      try {
        const endpoint = "/api/Seller/seller_inventory.php";
        const headers = {};
        try {
          const token =
            localStorage.getItem("mithi_token") ||
            localStorage.getItem("token") ||
            "";
          if (token) headers.Authorization = `Bearer ${token}`;
        } catch {
          /* ignore storage access errors */
        }

        const csrfRes = await fetch(`${endpoint}?action=csrf`, {
          credentials: "include",
          headers,
        });
        const csrfJson = await csrfRes.json().catch(() => ({}));
        const csrfToken = csrfJson?.data?.csrf_token || "";

        const res = await fetch(endpoint, {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            ...(csrfToken ? { "X-CSRF-Token": csrfToken } : {}),
            ...headers,
          },
          body: JSON.stringify({
            action: "update_order_status",
            order_no: orderNo,
            status: "to_ship",
            carrier: "Mithi Partner Courier",
            note: "Seller packed order and pushed to dispatch portal",
          }),
        });

        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json?.success) {
          throw new Error(
            json?.message || `Could not push order to dispatch (HTTP ${res.status}).`,
          );
        }

        const syncNote =
          json.data?.dispatch_sync === "pushed"
            ? "Synced to Dispatch Portal!"
            : `Updated to To Ship (Dispatch sync: ${json.data?.dispatch_sync || "pending"})`;
        setPushBanner(`Order ${orderNo}: ${syncNote}`);
        setRefreshKey((k) => k + 1);
      } catch (err) {
        setPushBanner(err.message || "Failed to push order.");
        btn.disabled = false;
        btn.textContent = "Push to Dispatch";
      }
    };

    bodyEl?.addEventListener("click", onTableClick);
    return () => {
      cancelled = true;
      bodyEl?.removeEventListener("click", onTableClick);
    };
  }, []);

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
      <div className="stats-grid" id="stats" ref={statsRef}></div>
      <div className="dash-grid">
        <section className="panel flex-col">
          <h2>Recent Order</h2>
          <p className="panel-desc">
            Click "Push to Dispatch" when packed to send the order to your
            courier portal.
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
                  <th>Dispatch</th>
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