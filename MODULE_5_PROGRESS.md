# Module 5 development progress

## Phase 7.5.9.6 — Voucher discount allocation

**Functionally passed.** All 13 transaction verification checks passed for order 6. Shipment COD amounts of ₱950.99 and ₱650.00 reconciled to ₱1,600.99. One redemption was created for customer 2, voucher usage moved from 1 to 2, and stock moved from 14 to 12 trays and from 12 to 11 wallets.

**Pre-existing rows unchanged — NOT FULLY VERIFIED.** All five prior orders, six prior deliveries, and the original coupon redemption remain present. The previously captured values for order 5 and its two shipments match. The whole-table baseline cannot establish full row-by-row equality for the prior records. The user accepted this limitation.

## Phase 7.5.9.7 — Partial cart checkout

**Scenario prepared.** Use customer 2 and the Balanga City, Bataan address. Add one Wooden Tray (variant 2, store 1, ₱450.50) and one Leather Wallet (variant 6, store 2, ₱599.99) to the same active cart. Select only the tray. Use COD with no voucher. The current calculator quotes ₱70.00 for the selected tray and ₱140.00 in total if both sellers are selected. Expected order total and single shipment COD are ₱520.50.

Before submission, capture the active cart and both line IDs, quantities and prices. After submission, verify that the tray line is gone, the same cart is active, and the wallet line remains unchanged and can be quoted on its own without submitting another order. Expect one Store 1 shipment, one item mapping, one initial history record and one pending COD payment. Tray stock should move from 12 to 11, wallet stock should stay at 11, coupon redemptions should stay at two, and LOGISTICS50 usage should stay at two.

### Pre-existing row baseline

Captured on local `mithi_dev` in a read-only consistent snapshot before cart staging. Each digest is SHA-256 of PHP `json_encode($rows, JSON_THROW_ON_ERROR)` for the full rows fetched using PDO `FETCH_ASSOC` with native value types. Repeat with the same filters and sort order after checkout. The inventory scope excludes the tray variant expected to change. Compare the wallet cart row separately using its pre-submission snapshot.

| Table | Filter | Sort | Rows | SHA-256 |
|---|---|---|---:|---|
| orders | id <= 6 | id | 6 | 97a404719a22122a8646a6762aba452eeff4ea79815189c2e5e9bacb3629a38b |
| order_items | order_id <= 6 | id | 10 | 9eb74e725b70727115fbd23a9401bb4052afda0a4f50545272d9c01a975733bd |
| deliveries | id <= 8 | id | 8 | e649bd8493e146087c6096423d986c7f1c88d208c1f374138d4ff6468baab315 |
| delivery_items | delivery_id <= 8 | delivery_id, order_item_id | 5 | 0db4ba1acbbd8962c0564f89701cac08843eb5d9d156015812aad25c55c85b9a |
| delivery_status_history | delivery_id <= 8 | id | 5 | 8d066fb9d13c04f996791dbb56c3086c7b62aac19cfe0fab784d9e714d340c50 |
| payments | order_id <= 6 | id | 6 | e2e9bd23c192edd23634b846c6d5a47c3c8d2844f03512ab8fb3820b0f75801a |
| coupon_redemptions | order_id <= 6 | id | 2 | 98b8e566be6037f396dff20956bb6a38ea3047139f6984b338e19219c11c1fa0 |
| coupons | All rows | id | 1 | 3fd15c0e600ecbdb2d251c46af90f5aaccabfd2843e96276355880b0e6178652 |
| inventory | NOT (product_id = 2 AND variant_id <=> 2) | id | 5 | 617e99796ccce813b347e2e94f1da10aa661567a9918b333be5c325829af957d |

### Staged pre-submission baseline

All nine unrelated-record checksums above matched after cart staging. Counts were 6 orders, 8 deliveries, 5 item mappings, 5 shipment history records, 6 payments, and 2 coupon redemptions. LOGISTICS50 usage was 2.

Customer 2's cart 10 was active with two lines.

| Item | Cart item ID | Variant ID | Quantity | Unit price | Stock | Reserved |
|---|---:|---:|---:|---:|---:|---:|
| Wooden Tray | 11 | 2 | 1 | ₱450.50 | 12 | 0 |
| Leather Wallet | 12 | 6 | 1 | ₱599.99 | 11 | 0 |

The wallet line's full-row digest is `685ae8e894b8e769ca1900c4d7f1c255e6aa80b0f89ee7587327b7256dc9ebfb`, using the same method on the single row from `cart_items` with cart ID 10 and cart item ID 12.

The user verified a tray-only checkout at ₱520.50. Ready for submission approval.

### Post-checkout result

**Completed.** The frontend checkout created order 7 for customer 2 and exactly one Store 1 shipment, delivery 9. The order was unpaid with no coupon. The tray subtotal was ₱450.50, shipping was ₱70.00, and the order total, shipment COD, and pending COD payment were each ₱520.50. Delivery 9 had one unique tracking number, a matching Olongapo City pickup snapshot, one tray mapping, and one initial `preparing` history entry.

Cart 10 remained active. Line 11 was removed. Wallet line 12 retained its quantity, price, and full-row checksum. A read-only call to the checkout quote method returned one Store 2 shipment for the wallet, with a ₱599.99 subtotal and ₱70.00 shipping.

Tray inventory moved from 12 to 11. Wallet inventory remained 11 and reserved stock remained zero for both. All nine unrelated-record checksums matched. Voucher usage and redemption count both remained two. Final totals were 7 orders, 9 deliveries (3 legacy and 6 independent), 6 item mappings, 6 shipment history records, 7 payments, and 2 coupon redemptions.

## Phase 7.5.9.8 — Customer shipment retrieval

**Backend retrieval passed in read-only component testing.** Executed the existing GET query and response-building blocks against local `mithi_dev` for customers 1 and 2. Both returned each owned parent exactly once. Orders 1, 4, 5, 6 and 7 returned respectively 1, 1, 2, 2 and 1 shipments. Parent totals, statuses and payment statuses matched. Shipment items, tracking numbers, store details, fees and COD matched the persisted records, with the documented legacy fee fallback in tracking. The tracking response's pickup snapshots and shipment timelines matched the database. Reciprocal cross-customer tracking filters returned no orders, and Maria's filter for order 6 returned order 6 only. These tests exercised the retrieval logic without invoking HTTP authentication.

**Customer UI implemented.** Purchase History groups shipment items, tracking, statuses and charges beneath the parent. Allocated discounts are shown when the shipment and parent amounts reconcile. Delivery Status supports per-shipment tracking copy, pickup snapshots, history and reported GPS positions. The legacy display remains available. Order-level cancel and receipt confirmation controls remain available for shipments the backend allows to use them.

**Completed.** The frontend build, targeted lint, and component rendering checks passed. The user completed browser acceptance with **53/53** checks passing.

| Manual browser area | Passed |
|---|---:|
| Maria's multi-shipment Purchase History | 11/11 |
| Maria's single-seller and multi-seller Delivery Status | 10/10 |
| Individual shipment tracking details | 8/8 |
| Shipment switching and tracking-number copying | 8/8 |
| Juan's legacy Purchase History | 6/6 |
| Juan's legacy Delivery Status | 10/10 |

Both copied tracking numbers matched the selected shipment cards. Product assignments, pickup addresses, shipment histories, missing GPS handling, fees, allocated discounts, COD and parent totals displayed correctly. Legacy order `MTH-20261206-7D15A7F1` retained its layout, products, timeline, ₱110.00 shipping and ₱1,610.99 total. Supported order action controls remained visible. Destructive actions were outside this verification.

**Authenticated HTTP and authorization passed.** The running PHP app was verified against local `mithi_dev`. Juan and Maria authenticated through `login.php` as customers 1 and 2 with separate HttpOnly, SameSite=Strict session cookies. Both GET endpoints returned only their owned orders (Juan 1–5, Maria 6–7) and the expected shipment groups. Anonymous list and filtered requests returned HTTP 401 with empty data. For both customers, the tracking filter returned the owned order and returned HTTP 200 with empty data for the other customer's order, an invalid identifier and a well-formed nonexistent identifier. Customer shipment access was verified through the parent-order scope. The existing customer HTTP endpoints expose no standalone shipment-by-ID or shipment-by-tracking-number lookup. Both test sessions were logged out and reusing their cookies returned HTTP 401.

The tested payloads contained no credential, token or payment-card fields, and all responses were marked `no-store`. Deterministic full-row checksums and row counts matched before and after for 19 business tables: orders, order items, order status history, deliveries, delivery items, delivery status history, delivery assignments, delivery attempts, delivery proofs, delivery personnel, payments, coupons, coupon redemptions, inventory, carts, cart items, addresses, stores and users. No new orders or business-record changes were made. The temporary loopback diagnostic was removed.

## Phase 7.5.9.9 — Seller shipment retrieval

**Completed.** Backend retrieval, seller frontend integration, isolated readiness testing, browser acceptance, and final database verification passed. The running PHP app was verified against local `mithi_dev`. The reports schema prerequisite already existed, so no schema change was needed. Mark and Anna authenticated through the normal login flow with separate session cookies. Their store resolution, orders, and reports returned HTTP 200.

| Store | Independent order/delivery pairs | Legacy orders | Report totals |
|---|---|---|---|
| 1 · Mithi Test Crafts | 4/4, 5/5, 6/7, 7/9 | 1, 2, 3 | 7 unique orders, ₱0.00 delivered merchandise, 3 products, 79 units |
| 2 · Mithi Test Essentials | 5/6, 6/8 | 1, 3 | 4 unique orders, ₱0.00 delivered merchandise, 3 products, 86 units |

All six independent shipments matched persisted tracking, products, quantities, merchandise, shipping, COD and `preparing` status. For order 6 the persisted values imply ₱30.01 and ₱19.99 discounts for Stores 1 and 2. The API has no explicit shipment discount field. Legacy orders exposed only the store's products with no shipment fee or COD assigned. Store 2 had no order 7 shipment. Report counts matched unique in-scope parent IDs. Delivered revenue was zero for both stores, so a nonzero delivered-sales case was not exercised. The code sums delivered gross merchandise; COD and net revenue are different metrics.

**Authorization passed for supported reads.** Anonymous orders and reports returned 401; an authenticated customer received 403. Extra foreign, invalid or nonexistent order/shipment parameters left the scoped orders list unchanged because the API does not support those filters. A standalone shipment action returned 404. Invalid and nonexistent product-detail IDs returned 404. Responses contained no credential or payment-card fields. Buyer name, phone and destination matched only owned or legacy-participating orders. Both sellers and the customer were logged out; old cookies returned 401.

The initial read-only assessment matched deterministic full-row checksums and row counts across 22 business tables. Its loopback diagnostic was removed.

**Targeted integration implemented.** Seller Orders now shows shipment-specific products and available variant snapshots, tracking and copy controls, exact status labels, merchandise subtotal, shipping, COD, and reconciled allocated discount. Legacy rows preserve scoped products and omit unavailable shipment fees, COD, and readiness. Seller Dashboard links to the relevant order and no longer includes external dispatch actions. Seller Reports identifies delivered gross merchandise sales without changing the calculation. The backend adds size and color snapshots and a discount share only when persisted order, shipment, and item values reconcile.

**Isolated readiness and report testing passed.** Using actual login and separate cookies against local `mithi_shipments_test`, an owning seller marked an eligible shipment ready while the other seller's shipment was delivered and the parent was out for delivery. The existing terminal parent restrictions required no change. Anonymous requests returned 401, authenticated customer and invalid-CSRF requests returned 403, foreign, nonexistent and legacy deliveries returned 404, an invalid delivery ID returned 422, and repeated or delivered-shipment requests returned 409. The successful request wrote one history row with the correct actor and updated only that shipment. Inventory, payments, assignments, the parent order and sibling shipment remained unchanged. The delivered fixture added ₱599.99 of gross merchandise sales for Store 2 only and one unique order per participating store. Isolated fixtures were removed.

**Frontend verification passed at component level.** PHP syntax, targeted frontend lint, build, and rendering and handler tests passed. The handler tests covered per-row clipboard targets, confirmation cancellation, CSRF and delivery ID, error feedback, duplicate-click prevention, pending state, successful refresh, filter grouping, and legacy fallbacks. A headless browser attempt did not complete. The user subsequently completed authenticated browser acceptance for both sellers.

Read-only local verification after isolated testing showed deliveries 4–9 as `preparing` and report order counts of 7 for Store 1 and 4 for Store 2. The subsequent user-confirmed readiness transition is documented below.

### Manual readiness transition on local development data

During browser acceptance, the user confirmed readiness for **delivery 9**, Store 1, order 7. The browser reported success, displayed **Ready for pickup**, and removed the readiness button. Read-only verification confirmed `preparing → ready_for_pickup` at **2026-12-07 04:51:22 Asia/Shanghai** (stored UTC `2026-12-06 20:51:22`). History row 7 is the sole transition entry and has the same timestamp. The actor is Mark Cruz (user 3), the Store 1 owner. The original shipment creation history remains present.

Shipping remains ₱70.00 and COD remains ₱520.50. Parent order 7 remains pending and unpaid, with its verified totals and no coupon. Its current `updated_at` equals `created_at`. Payment 7 remains pending COD for ₱520.50 with no paid timestamp. Tray and wallet stock remain 11 each, with zero reserved. No rider assignments exist, including for delivery 9. All nine earlier scoped checksums and the wallet cart-row checksum matched. The earlier persisted baseline did not include full-row pre-transition digests for order 7, payment 7, or the purchased tray inventory row. Their previously observed values match.

Preserve delivery 9 in `ready_for_pickup` as the planned Phase 7.6 assignment fixture. Current counts are 7 orders, 9 deliveries (3 legacy and 6 independent), 6 item mappings, 7 shipment status history rows, 7 payments, 2 coupon redemptions, and 0 assignments, attempts, or proofs. LOGISTICS50 usage remains 2.

### Post-readiness development baseline

Captured on `mithi_dev` in one read-only consistent snapshot. Each digest is SHA-256 of PHP `json_encode($rows, JSON_THROW_ON_ERROR)` over all rows selected with PDO `FETCH_ASSOC` and native value types. Sort by `id` except `delivery_items`, which sorts by `delivery_id, order_item_id`. Retain the earlier filtered baseline for comparisons tied to Phase 7.5.9.7.

| Table | Rows | SHA-256 |
|---|---:|---|
| orders | 7 | 675abd84f1257c4215f3294c4ba510a757b1f3e681e51825681a20e0d87660f5 |
| order_items | 11 | 033dcf721d965d5f7137ff6de8cfab91e81a5d78d03277459fcd4eb34aa8e465 |
| order_status_history | 7 | 8f06d2c5c91a1d8cd01ef1c17b74b87f36c6ec362f44e0d8c22f7ffee337728a |
| deliveries | 9 | 490fda14dfda3952a24a4a8b5b058afa232e522a787bde1894e419e130938578 |
| delivery_items | 6 | 0ec209096f1d4d134de38a1504ca46e79f1196c4c23e90a3333ea0ecb0379a0b |
| delivery_status_history | 7 | e63f41eaf6b916c0e2201576a63ecd5b725552ea011d016cf3ba06d30aa5f507 |
| delivery_assignments | 0 | 4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945 |
| delivery_attempts | 0 | 4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945 |
| delivery_proofs | 0 | 4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945 |
| payments | 7 | c41505c5284aec02a97417a248f1e8b3b299e42394c8f5cf3e4781383059f5f3 |
| coupon_redemptions | 2 | 98b8e566be6037f396dff20956bb6a38ea3047139f6984b338e19219c11c1fa0 |
| coupons | 1 | 3fd15c0e600ecbdb2d251c46af90f5aaccabfd2843e96276355880b0e6178652 |
| inventory | 6 | 173c149b23eaf150d845a76fd33b46fcaac566bf6562d713a3b0ca06feb8ea86 |
| carts | 10 | 1bcc39b317c9046cd6fac59e9cb9eeec64a161876595cb27f6f33f8dceba5fcc |
| cart_items | 11 | 8811ff2023223f12c5af3c5077f5d2aca1ff05a32bca433fd607b4092762b306 |

### Consolidated browser acceptance and final database verification

| Seller | Orders and shipments | Merchandise subtotal | Dashboard and reports | Tracking and readiness |
|---|---|---:|---|---|
| Mark Cruz · Mithi Test Crafts | 7 orders, 4 independent shipments | ₱4,754.50 | Dashboard 7 total, 7 pending, ₱0.00 gross delivered merchandise sales. Reports 7 orders, 3 products, 79 in stock. Dashboard links filter the selected order. | Delivery 7 tracking copied correctly. Canceling readiness left delivery 7 preparing. Delivery 9 readiness persisted after revisiting. |
| Anna Garcia · Mithi Test Essentials | 4 orders, 2 independent shipments | ₱2,399.96 | Dashboard 4 total, 4 pending, ₱0.00 gross delivered merchandise sales. Reports 4 orders, 3 products, 86 in stock. Dashboard navigation scoped delivery 8 to Store 2. | Delivery 8 tracking copied correctly. Canceling readiness left both shipments preparing. |

Both sellers verified scoped product details, tracking numbers, statuses, fees, allocated discounts, COD amounts, and legacy compatibility. Obsolete dispatch controls were absent. At 375 × 667, the mobile layout was functionally acceptable through horizontal scrolling. The existing port 5500 live-reload WebSocket error is a non-blocking development issue.

**Final database verification passed.** All 15 post-readiness table counts and deterministic checksums matched. There are 7 parent orders, 9 deliveries (3 legacy, 6 independent), 7 shipment status history rows, 6 delivery item mappings, 7 payments, 2 coupon redemptions, and zero rider assignments. Delivery 9 remains `ready_for_pickup`. Deliveries 4–8 remain `preparing`. History row 7 remains the only readiness transition. LOGISTICS50 usage is 2. Tray and wallet stocks are 11 each with zero reserved. Maria's wallet line 12 remains in active cart 10 at quantity 1 and ₱599.99, and its own full-row checksum matched.

The earlier voucher checkout's pre-existing-row equality remains **NOT FULLY VERIFIED**. The later baseline also does not establish full-row equality across the readiness transition for order 7, payment 7, or the tray inventory row. Their recorded pre-transition values matched, and their full-row checksums matched from the post-readiness baseline onward.

## Phase 7.5.9.10 — Final regression testing

**Completed.** The initial regression found a stale rollback harness. The corrected repository script passed both rollback scenarios, and both previously skipped migration files passed replay on a fresh isolated MariaDB instance. **Phase 7.5.9 — End-to-end Testing** and **Phase 7.5 — DeliveryService** are also complete. Phase 7.6 awaits approval.

| Suite or check | Passed | Failed | Skipped |
|---|---:|---:|---:|
| DeliveryPersonnel script, isolated copy | 114 | 0 | 0 |
| Successful and duplicate rider registration, isolated fixture | 5 | 0 | 0 |
| DeliveryFeeCalculator | 52 | 0 | 0 |
| DeliveryService | 12 | 0 | 0 |
| Checkout rollback, original script | 1 | 1 | 0 |
| Checkout rollback, temporary harness adapted to the current feature gate | 35 | 0 | 0 |
| Checkout rollback, corrected repository script | 39 | 0 | 0 |
| Successful checkout, voucher, inventory, and partial cart assertions over isolated HTTP | 11 | 0 | 0 |
| OrderDeliveryUpdater | 23 | 0 | 0 |
| Seller shipments and reports script, corrected isolated runner | 14 | 0 | 0 |
| Customer history, tracking and authorization over isolated HTTP | 10 | 0 | 0 |
| Seller shipment retrieval and scoped reports over isolated HTTP | 5 | 0 | 0 |
| Isolated checkout fixture cleanup and database checksum restoration | 1 | 0 | 0 |
| Delivery webhook script and additional unset-configuration check | 35 | 0 | 0 |
| Customer and seller component rendering and handler assertions | 18 | 0 | 0 |
| PHP syntax files | 46 | 0 | 0 |
| Targeted frontend lint | 1 | 0 | 0 |
| Production frontend build | 1 | 0 | 0 |
| Migration schema and data compatibility, read-only | 16 | 0 | 0 |
| Migration DDL replay, initial run | 0 | 0 | 2 |
| Migration DDL replay, both files on a fresh isolated instance | 12 | 0 | 0 |
| Development before-and-after table checksums | 22 | 0 | 0 |

The original rollback script stopped with “Expected disabled feature flag” before reaching either failure injection because it looked for the removed compile-time `MULTI_SELLER_SHIPMENTS` constant. A temporary adapter demonstrated the application rollback path in the initial run. After approval, `tests/test_checkout_rollback.php` was updated to exercise the current runtime flag and guard on a checkout copy that uses an isolated schema and marker. It verifies the loopback TCP connection, port and selected schema before mutations, checks that the gate defaults off and rejects missing or mismatched configuration, and checks that fixture cleanup restores the isolated baseline. The corrected repository test passed 39/39 assertions, including both trigger-injected failures and unchanged checkout records. Production application logic and database guards were unchanged.

The seller suite initially stopped twice with 1 pass, 1 failure, and 0 reported skips per run. The temporary runner omitted the controller copy and then allowed its child process to inherit the XAMPP session path. With the controller included and a writable isolated PHP session path inherited by the child, the existing suite passed 14/14. These were runner setup errors. Application fixture-writing tests used only `mithi_shipments_test`. Migration constraints, centavo column types, roles, foreign keys, legacy compatibility and mapped items were checked on both existing local schemas.

Migration 001 and 002 were subsequently replayed in order against a minimal pre-migration fixture on a separate, fresh loopback MariaDB instance with a dedicated temporary data directory and port. Each migration's `USE` directive was redirected to that instance's `mithi_restore_test`; its DDL was otherwise unchanged. The versioned `config/e-commerce.sql` does not define the required legacy `deliveries` table, so it was not used as a pre-migration backup. The replay passed 12/12 assertions covering logistics tables and roles, preservation of the legacy row, delivery auto-increment, multi-store shipments, composite and tracking uniqueness, foreign keys, unique item mappings, and exact decimal COD. The instance was shut down and its temporary data removed. Neither migration was replayed on the existing development or test schemas.

All 22 `mithi_dev` table digests matched the fresh pre-test baseline in both the initial run and the follow-up. All 15 previously saved post-readiness digests also matched. The seven orders, nine deliveries (three legacy and six independent), seven shipment history rows, six mappings, seven payments, two redemptions, LOGISTICS50 usage of two, stock of 11 each for the tray and wallet, Maria’s active wallet cart line, and zero assignments were preserved. Delivery 9 remains ready for pickup and deliveries 4–8 remain preparing. Earlier **NOT FULLY VERIFIED** findings are unchanged. Concurrent checkout and fresh full browser acceptance were outside these regression executions.

Targeted lint reported one existing CheckoutPage state-in-effect warning. The build reported the existing Vite chunk-size advisory, and Git reported line-ending normalization notices. The port 5500 live-reload issue remains non-blocking. The Git review found no new test artifacts, database dumps, or high-confidence credential markers in the reviewed changes. The existing tracked backend environment file was left unopened and unchanged, and the root local override remains ignored. No files were staged, committed, or pushed.

## Temporary Upstream Integration roadmap

Phase 7.6 is paused while Module 5 is prepared for integration with upstream. The existing development fixtures and prior verification limitations remain in effect.

| Step | Work | Status |
|---|---|---|
| UI.1 | Upstream compatibility assessment | Complete |
| UI.2 | Review and secure Module 5 checkpoint | Complete |
| UI.3 | Create isolated integration branch and worktree | Complete |
| UI.4 | Reconcile overlapping files | Complete; behavioral reconciliation deferred to UI.5 |
| UI.5 | Resolve authentication and API compatibility | Approved implementation and isolated verification complete; hosted policy decisions remain blocked |
| UI.6 | Verify deployment and database safety | Pending |
| UI.7 | Rerun Phase 7.5 regression tests | Pending |
| UI.8 | Final integration approval | Pending |

At review, `module-5-delivery-logistics` and its remote tracking branch were at `c6c52b2`, and `origin/main` was at `2da60dc`. The checkpoint review covered 16 modified tracked files and 19 untracked files, with nothing staged. The proposed checkpoint includes 33 paths covering the logistics services, checkout and retrieval integration, customer and seller views, local router, two migrations, six regression scripts, and this tracker.

- **Requires review** — `tests/test_delivery_personnel.php` writes to the rider records in whichever database it targets and currently hard-codes `mithi_dev`. The Phase 7.5 run used an isolated copy. Keep the original local and hold it from the proposed checkpoint until an isolated database guard and fixture-only output are approved.
- **Exclude** — `scripts/seed_development.php` contains a fixed shared development login credential. It is a local fixture bootstrap and is not directly invoked by the seven regression scripts under review. Keep it local and out of the proposed checkpoint. A configurable fixture credential can be reviewed separately.

The proposed commit message is `Checkpoint Module 5 shipment workflows and regression coverage`. The root `.env.local` remains ignored. The checkpoint path list contains no environment files, dumps, backups, or generated artifacts. The inherited tracked `backend-php/.env` remains a repository and deployment concern. Its contents were not accessed. The file remains in Git history and in the inherited tree of any checkpoint until separately addressed.

The local checkpoint is `1770734cc4a99e4c96fe88666438a02559e34e19` on `module-5-delivery-logistics`, one commit ahead of its remote tracking branch. It contains exactly the 33 approved paths. The only post-review source correction was removal of trailing whitespace and an extra blank line from migration 001. The staged format and credential and artifact checks passed. The excluded seed script and the rider test held for review remain unchanged and untracked.

All 15 saved post-readiness checksums match on local `mithi_dev`. Delivery 9 remains `ready_for_pickup` and there are no rider assignments. No migrations were executed and no database records changed. This checkpoint record is an unstaged tracker update made after the commit.

### UI.3 — Isolated integration worktree

Created `module-5-upstream-integration` at `C:\Users\QHTF\mithi-integration`, based on verified `origin/main` commit `2da60dca1a51b4b9c37508d05e7a2f1847d29a38`. The worktree is clean. Sparse checkout excludes `.env` and `.env.*` at any depth, so the upstream tracked environment files and the original local override are absent from its working files. The checkpoint has not been applied, and the application was not started.

The original branch remains at `1770734cc4a99e4c96fe88666438a02559e34e19`. Verified the existing unstaged tracker content and both untracked held files by checksum before adding this tracker entry. The tracker remains unstaged.

### UI.4 — Apply checkpoint without committing

Applied checkpoint `1770734cc4a99e4c96fe88666438a02559e34e19` with `git cherry-pick --no-commit` only in `C:\Users\QHTF\mithi-integration`. Git combined all three overlapping files without textual conflicts. The integration branch still points to `2da60dca1a51b4b9c37508d05e7a2f1847d29a38`. Exactly 33 expected paths are staged, with no missing or unexpected paths, unstaged edits, or untracked files. The staged whitespace check passed. Sparse checkout still excludes the tracked environment files and local override from disk.

- `backend-php/database.php` retains upstream CORS and preflight handling alongside Module 5's local override and connection guard. The actual runtime connection was outside this step.
- `src/api/auth.js` retains Module 5's quote and shipment action methods, but upstream's shared helper still defaults to the hosted backend, resolves HTTP and API failures without preserving the original error contract, and omits cart-count notifications. Secure cross-site cookies, Bearer fallback, and readiness CSRF also require integration verification.
- `src/pages/CheckoutPage.jsx` retains server quotes, selected item IDs, cart ID and expected shipping fee. Its confirmation flow relies on API rejections. With the upstream helper, a rejected checkout can reach its success path.

Verified the original checkpoint and prior unstaged tracker and held-file checksums before appending this entry. No integration commit was created, no environment files were materialized, and no application or database was accessed. UI.5 awaits approval. Phase 7.6 remains paused.

### UI.5 — Authentication and API compatibility

| Step | Work | Status |
|---|---|---|
| UI.5.1 | Inspect integrated authentication and API architecture | Complete; read-only |
| UI.5.2 | Resolve environment-aware API routing | Complete; implementation unstaged in integration worktree |
| UI.5.3 | Restore API error handling and cart events | Complete; implementation unstaged in integration worktree |
| UI.5.4 | Resolve cookie, session, and Bearer compatibility | Local and mocked compatibility verified; hosted signing and revocation decisions blocked |
| UI.5.5 | Verify CSRF and role-based authorization | Existing contract verified in isolated tests; cookie-blocked hosted writes remain restricted |
| UI.5.6 | Resolve image and asset URL consistency | Complete in isolated integration worktree |
| UI.5.7 | Review changes and run isolated compatibility tests | Complete; UI.6 awaits approval |

Compared the integrated sources with upstream `2da60dc` and Module 5 checkpoint `1770734`. The integrated `Auth.php`, app review helper, cart page and product listing match upstream. Checkout and seller PHP endpoints, LogisticsAuth, and the local router match the checkpoint. Login and signup entry points and Vite configuration match both. The request client, database bootstrap and checkout page contain changes from both sides.

| Risk | Source and finding | Targeted correction and required regression |
|---|---|---|
| HIGH | `src/api/auth.js:6`, `src/App.jsx:220`, `src/pages/CartPage.jsx:778`, `vite.config.js:9`. Shared requests use the Vite build variable or default to Render even in local development. The raw review helper uses a different hosted fallback and sends cookies without Bearer. The raw cart fallback uses relative `/api` and sends cookies without Bearer. The Vite proxy only handles relative `/api` requests. | Select local `/api` in development, require a deliberate hosted configuration, and use the same shared transport for reviews and cart. Test all customer and seller endpoints with network interception, both missing and configured hosted bases, and verify local runs emit zero hosted requests. |
| HIGH | `backend-php/database.php:22,49`, `backend-php/checkout.php:21,784`, `backend-php/router.local.php:4`. The local guard depends on the presence of the local override. Without that file, the connector takes its hosted configuration path. Checkout can connect before authentication or its shipment-creation gate. The router protects files during local serving and does not validate the database target. | Require explicit local mode with fail-closed connection checks before constructing PDO. Preserve the existing checkout gate and hosted TLS configuration. Test absent, unreadable and non-loopback local settings with an isolated connector; test that no outbound connection is attempted. |
| HIGH | `src/api/auth.js:21`, `src/pages/CheckoutPage.jsx:460`, `src/pages/PurchaseHistoryPage.jsx:100`, `src/pages/DeliveryStatusPage.jsx:271`, `src/seller-pages/components/SellerShell.jsx:39`, `src/seller-pages/pages/OrdersPage.jsx:48`. JSON error responses resolve, eliminating `error.status` and letting some consumers enter success paths. Network rejections and JSON parse errors propagate as native errors. | Restore checked response parsing and structured failure errors. Keep the successful upstream auth response contract. Test 401/403/409/422/500, HTTP 200 with `success:false`, malformed and BOM-prefixed JSON, and network failure. Verify rejected checkout, cancel/confirm and readiness cannot report success. |
| MEDIUM | `src/api/auth.js:35`, `src/components/shared/Navbar.jsx:219`. The checkpoint dispatched `mithi:cart` for successful numeric `data.item_count`. Upstream removed shared dispatch while several pages still dispatch manually. | Restore success-only events, including zero, and check manual call sites for duplicate notifications. Test add/update/remove/move and rejected responses. |
| HIGH | `backend-php/Auth.php:145,193,229,729`, `src/api/auth.js:8,38`, `backend-php/order_page.php:17`, `backend-php/delivery_tracking.php:23`. Upstream forces Secure, SameSite=None cookies and restores session identity from a signed seven-day Bearer token stored in local storage. Session logout has no token revocation, restored sessions are not bounded by token expiry here, and local token removal depends on receiving parseable JSON. The signing key has a hard-coded fallback and can reuse database credentials. Some customer endpoints trust the restored user ID without rechecking account status. | Obtain group approval for hosted cookie modes and token policy. Require a dedicated configured key, fail closed without it, define expiry/revocation and storage, clear local auth on logout even after failures, and revalidate active identity for protected routes. Test cookie and Bearer modes, expired/malformed credentials, inactive accounts, logout and session replay using isolated services. |
| HIGH | `backend-php/Auth.php:4`, `backend-php/database.php:2`, `src/api/auth.js:180`, `backend-php/Seller/seller_inventory.php:196,648,695,1183`, `backend-php/Logistics/LogisticsAuth.php:29`. Both bootstraps emit CORS/preflight headers. Readiness fetches a random session-bound CSRF token and sends it in `X-CSRF-Token` with the delivery ID. A Bearer-only request may restore the identity in a new session while losing the stored CSRF token. The CSRF GET runs before the seller-only check. Store ownership and current active-user role checks remain in place. | Consolidate exact-origin CORS after group review. Preserve session-bound CSRF and shipment ownership, and define whether hosted writes require a retained session cookie. Test allowed/denied origins and preflights, cookie-disabled behavior, missing/invalid/cross-session CSRF, anonymous/customer/foreign seller denial, and valid owner transitions in isolation. Preserve legitimate store onboarding. |
| MEDIUM | `backend-php/product_listing.php:7`, `backend-php/Auth.php:689,1009`, `backend-php/Seller/seller_inventory.php:173,263`, `src/App.jsx:371,829`, `src/pages/CartPage.jsx:72`, `src/pages/PurchaseHistoryPage.jsx:78`. A hard-coded hosted image normalizer is present but has no response call site. Uploads and returned paths can be relative `/api/images/...`, while consumers render them directly. They resolve through Vite locally and against the frontend origin on hosted pages unless the host proxies that route. | Use one public asset resolver or consistent response contract. Keep local paths local, retain legitimate absolute URLs and bundled assets, and map relative hosted paths to the configured backend. Test thumbnails, avatars, store logos, reviews and uploads against local and hosted mocks. Hosted asset policy requires group approval. |

The raw map geocoding and routing calls in `src/pages/DeliveryStatusPage.jsx:41,79` are separate from the Mithi API. Do not attach Mithi credentials to them. No runtime behavior was tested, and effective hosted settings were not inspected. The 33 checkpoint paths remain staged in the integration worktree. Application files, databases and environment files were untouched. Phase 7.6 remains paused.

### UI.5.2 — Environment-aware API routing

Implemented only in `C:\Users\QHTF\mithi-integration` on `module-5-upstream-integration`, at `2da60dc`. Local Vite development uses the existing relative `/api` proxy and rejects other overrides before dispatch. Hosted requests require an explicit HTTPS `VITE_API_URL` without embedded credentials, query, or fragment. The resolver normalizes trailing slashes and endpoint prefixes while respecting the configured hosted base path. The deployment origin and base path still require group leader approval.

Added `src/api/mithiApiUrl.js` and updated `src/api/auth.js`, `src/App.jsx`, and `src/pages/CartPage.jsx`. Product reviews and the raw cart fallback now use the shared Mithi transport and retain their existing response handling. The transport preserves methods, query parameters, JSON, multipart bodies, cookie and Bearer options, and CSRF headers. External map requests remain independent. The shared structured error contract, cart events, auth policies, database safety, and image resolution remain assigned to their respective later steps.

**Verification:** 35 mocked routing checks passed, with zero failures and zero live network calls. Coverage included local override rejection, hosted configuration and joining, auth, profile/cart, checkout, shipment retrieval, seller reporting and readiness, product reviews, multipart files, and no Mithi authentication headers on external map fetches. Targeted lint passed with three warnings in unchanged React effects. No application was started, no environment files were materialized, and no database was accessed.

The 33 checkpoint paths remain staged. Three modified routing callers have unstaged changes and the new resolver is untracked. The original Module 5 checkpoint and the two held files remain intact. This tracker entry remains unstaged in the original worktree. UI.5.3 awaits approval, and Phase 7.6 remains paused.

### UI.5.3 — API error handling and cart events

The shared client now rejects HTTP and application failures with the HTTP status and safe validation details. It accepts BOM-prefixed successful JSON, treats HTTP 204/205 as intentional no-content responses, and gives safe messages for empty or malformed responses, network failures, and server errors. It does not pass raw failed payloads, stack traces, or recognized credential fields to user-facing errors.

Product reviews and the cart fallback use the shared parser. Checkout requires a returned order ID before recording success. Delivery receipt confirmation now uses the existing login prompt on HTTP 401. Purchase History, Delivery Status, Seller Shell, Seller Orders, and other shared consumers use their existing failure branches when the client rejects. Removed manual cart event dispatch from App, Cart, and Last Viewed. The shared client emits one Navbar-compatible event for a successful numeric item count, including zero, and preserves the aggregate badge count when the response contains the active carts.

**Verification:** 20 response checks, 16 consumer and cart-event checks, and all 35 routing checks passed. Zero live requests were made. An initial VM harness run compared objects from separate JavaScript contexts without normalizing their prototypes. The corrected comparisons passed. Targeted lint had no errors and four warnings in unchanged effects. No application or database was started or accessed. Environment exclusions and the 33 staged checkpoint paths remain intact. UI.5.2 and UI.5.3 changes are unstaged or untracked in the integration worktree only. The original checkpoint and the two held files remain intact. UI.5.4 awaits approval, and Phase 7.6 remains paused.

### UI.5.4–UI.5.5 — Cookie, session, Bearer, CSRF, and role compatibility

Implemented the approved compatibility changes only in `C:\Users\QHTF\mithi-integration`. Changes in this batch are `backend-php/Auth.php`, `backend-php/checkout.php`, `backend-php/delivery_tracking.php`, `backend-php/notifications.php`, `backend-php/order_page.php`, `backend-php/shopping_cart.php`, and `src/api/auth.js`. No new permanent files were added.

- Direct loopback HTTP now uses an HttpOnly, SameSite=Strict session cookie. Hosted and HTTPS requests preserve the existing Secure, HttpOnly, SameSite=None attributes. Logout uses the session's cookie attributes. Login rotates the session and discards old identity and CSRF state.
- Bearer fallback validates the signature, claim types, role, and expiry. A restored PHP session cannot continue beyond the token expiry. An existing valid cookie identity retains precedence. The client clears its stored Bearer on logout even after network, routing, parse, or HTTP failures. A failed logout request may leave the server-side session and HttpOnly cookie active.
- Protected profile, review mutations, wishlist, shop engagement, cart, checkout, notifications, orders, and tracking paths now recheck current account status before proceeding. Anonymous voucher and review reads retain public behavior. Order ownership, seller store ownership, and LogisticsAuth's database-backed roles remain in place. CSRF stays session-bound. The seller endpoint and existing CORS allowlist are unchanged.

| Isolated verification | Passed | Failed |
|---|---:|---:|
| PHP session, login/signup, Bearer claims, active accounts, seller readiness, CSRF, customer ownership, logistics roles, and CORS preflights | 56 | 0 |
| Frontend logout cleanup | 5 | 0 |
| UI.5.2 routing regressions | 35 | 0 |
| UI.5.3 response and frontend regressions | 36 | 0 |
| PHP syntax checks | 10 | 0 |
| Shared client lint | 1 | 0 |

An initial PHP harness run had two incorrect expectations: ApiException exposes an HTTP status separately, and denied preflights do not require positive allow headers. The corrected isolated run passed. No application servers, databases, or live network services were used. The hosted mode was simulated.

**Blocked on group leader approval:** replace the hard-coded and database-credential signing fallbacks with a dedicated deployment signing key; agree on hosted token storage, lifetime, and revocation. Isolated testing reproduced replay of an unexpired signed token after logout. A Bearer-only client without a retained PHP session cookie still receives 403 for readiness, as required by existing CSRF policy. A hosted strategy for cookie-blocked writes and any shared CORS or CSRF contract changes require approval. Customer mutation CSRF policy remains outside this batch.

The integration branch remains at upstream `2da60dc`. The 33 staged checkpoint paths and environment exclusions are intact. All implementation changes remain unstaged or untracked in the integration worktree, and both original held files are unchanged. Recommended next batch is UI.5.6 for image and asset URLs, subject to approval. Phase 7.6 remains paused.

### UI.5.6–UI.5.7 — Asset URLs and final compatibility regression

Added `src/api/mithiMediaUrl.js` in the integration worktree. Local backend media uses the Vite `/api` proxy. Hosted backend media uses the same validated `VITE_API_URL` base as API requests. Duplicate legacy proxy prefixes normalize to a single prefix, and invalid media references or missing hosted configuration use the existing display fallback. Legitimate absolute images, bundled assets, blob previews, and image data previews remain supported. The resolver performs no fetch and adds no credentials. Removed the unused hard-coded image normalizer from `backend-php/product_listing.php`. Upload requests and returned paths remain unchanged.

Updated media consumers in `src/App.jsx`, `src/components/shared/Navbar.jsx`, `src/pages/CartPage.jsx`, `src/pages/CheckoutPage.jsx`, `src/pages/CustomerProfilePage.jsx`, `src/pages/DeliveryStatusPage.jsx`, `src/pages/HomePage.jsx`, `src/pages/LastViewedPage.jsx`, `src/pages/PurchaseHistoryPage.jsx`, `src/pages/RegionalFindsPage.jsx`, `src/seller-pages/pages/ReportsPage.jsx`, and `src/seller-pages/pages/StoreSettingsPage.jsx`. Existing bundled banners and generated product-upload previews stay on their existing paths.

| Fresh verification | Passed | Failed |
|---|---:|---:|
| Environment-aware routing | 35 | 0 |
| API responses and errors | 20 | 0 |
| Checkout, cart events, and frontend consumers | 16 | 0 |
| Session, Bearer, CORS, CSRF, account and shipment authorization | 56 | 0 |
| Frontend logout cleanup | 5 | 0 |
| Asset resolution, upload responses, and rendering fallbacks | 37 | 0 |
| PHP syntax files | 22 | 0 |
| Targeted frontend lint | 1 | 0 |
| Offline in-memory frontend build | 1 | 0 |

The isolated build reused the existing installed dependencies with environment-file loading disabled and a synthetic HTTPS API base. It produced 16 in-memory outputs and wrote no build artifacts. Targeted lint had six existing React effect warnings and no errors. No live requests were sent and no application or database was started or accessed.

Diff review found no new hosted URL fallback, high-confidence credential marker, duplicate Mithi transport, or generated artifact. Checkout processor logic matches the staged implementation. The original 33 checkpoint paths remain staged, with 20 tracked files edited outside the index and the two URL resolver modules untracked. The branch remains at `2da60dc`, environment files remain excluded, and both original held files are unchanged.

The isolated security harness again reproduced Bearer replay after logout. Dedicated signing-key configuration, hosted token storage and lifetime, revocation, failed server-side logout, cookie-blocked hosted CSRF mutations, and final hosted API and asset origins remain open for group leader approval. Live browser and hosted acceptance were outside this batch. Backend database isolation remains the next priority under UI.6, which has not started. Phase 7.6 remains paused.

### UI.6 — Deployment and database safety

UI.6 is complete within the approved implementation and isolated verification scope. Local database runtime isolation, hosted TLS negotiation, Apache access enforcement, and Docker build-context behavior remain **NOT FULLY VERIFIED**. UI.7 awaits approval and Phase 7.6 remains paused.

| Step | Result |
|---|---|
| UI.6.1 — Assessment | Identified implicit hosted fallback in the shared PDO connector, late checkout gating, and whole-context Docker copying into Apache's web root. Normal application endpoints use the shared connector, including login, customer, seller, and logistics paths. Repository database tests and development seeding were inspected and excluded from this batch. The actual hosted Docker build context remains unconfirmed. |
| UI.6.2 — Fail-closed connector | Added strict pre-PDO validation with a trusted process mode. Local mode pins the loopback TCP destination, schema, and user, validates the local configuration, and rejects conflicting inherited values and alternate DSN/socket settings. Connector errors omit details and previous exceptions. The checkout feature gate and processor remain intact. |
| UI.6.3 — Environment separation | Hosted mode uses explicit process variables on supported web SAPIs, requires a readable CA and PDO server certificate verification, and keeps the local shipment flag disabled. The hosted configuration contract awaits group leader approval. |
| UI.6.4 — Deployment protections | Added root and backend Docker ignore rules. Apache server configuration and per-directory rules deny sensitive paths. The local router blocks comparable paths and executable files under media directories. Ordinary API, public image, and upload URLs remain allowed in the isolated checks. |
| UI.6.5 — Credential protection | The inherited tracked `backend-php/.env` remains excluded from the integration working files. Docker excludes it from build input under both candidate contexts. The existing Git object and history exposure remains unresolved. |
| UI.6.6 — Isolated safety tests | Completed the fresh checks below. No database, live network, server, container, or migration was used. |
| UI.6.7 — Final review | Integration HEAD and `origin/main` remain at `2da60dc`. The 33 checkpoint paths remain staged. UI.5 and UI.6 edits are unstaged or untracked. The original checkpoint and both held-file hashes match the before review. Only this tracker changed in the original worktree. |

UI.6 modified `backend-php/database.php`, `backend-php/router.local.php`, `backend-php/Dockerfile`, and `backend-php/.htaccess`. It added `backend-php/DatabaseConnectionConfig.php`, `.dockerignore`, and `backend-php/.dockerignore`.

For a separately authorized local runtime check, set `MITHI_DB_MODE=local` in the trusted launcher process. The root local marker requires explicit `DB_HOST=127.0.0.1`, `DB_PORT=3306`, `DB_NAME=mithi_dev`, `DB_USER=root`, and `DB_PASSWORD` with the local value or an explicit empty value for a passwordless fixture. These constants identify the allowed development target. Use a fictional value such as `example-only` when illustrating the password. The optional `MITHI_MULTI_SELLER_SHIPMENTS` accepts `0` or `1` and defaults to `0`. If set in both locations, the marker and process values must agree. Review the existing local setup separately before launching because the strict parser rejects unknown keys, duplicates, and unsupported formatting. No environment file was opened, created, or modified in this batch.

The proposed hosted contract uses `MITHI_DB_MODE=hosted` and explicit process variables for `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD`. Fictional examples are `db.example.invalid`, `4406`, `example_schema`, `example_user`, and `example-only`. Keep `MITHI_MULTI_SELLER_SHIPMENTS` unset or set it to `0`. Review the actual hosted build context, TLS certificate chain, and environment-variable injection with the group leader before deploying.

| Fresh verification | Passed | Failed |
|---|---:|---:|
| Database connection boundary using mock PDO | 25 | 0 |
| Checkout shipment feature gate | 5 | 0 |
| Local router and static Apache/Docker checks | 24 | 0 |
| API routing | 35 | 0 |
| API error contract | 20 | 0 |
| Checkout, cart events, and consumer behavior | 16 | 0 |
| PHP auth, CORS, CSRF, and ownership regression | 56 | 0 |
| PHP syntax files | 4 | 0 |

All 20 configuration-rejection cases recorded zero mock PDO constructor calls. Four valid configuration cases reached mock PDO, including a fictional hosted configuration that required TLS verification. A separate simulated PDO failure verified that connector errors suppress the underlying exception. The first harness run used the wrong CA lookup directory in its in-memory evaluation. The corrected harness preserved the production path and passed. The five checkout cases covered flag disabled, enabled locally, missing local marker, remote host, and effective schema mismatch. The customer and seller regression harness still reproduced signed Bearer replay after logout.

Group leader decisions remain open for rotating inherited credentials, removing the tracked environment file in a separate approved change, and deciding how to handle existing Git history. Deployment exclusions do not remove past exposure. Dedicated signing-key configuration, hosted token storage and lifetime, revocation, failed server-side logout, cookie-blocked CSRF mutations, and final hosted API and asset origins remain open. Existing verification limitations and the last recorded development database baseline remain in force. This batch did not reread that database. The integration backend is ready for a separately authorized local runtime check after the explicit local configuration is reviewed.


### UI.7 — Full regression, Batch A

| Step | Status |
|---|---|
| UI.7.1 — Local environment preparation | Configuration validated in memory. Explicit approval is pending to create the ignored integration-only root marker. |
| UI.7.2 — Runtime database isolation | Pending configuration approval. Listener ownership, database identity, and the runtime shipment gate are unverified. |
| UI.7.3 — Development baseline | Pending approved read-only connection. No fresh comparison of the 15 saved post-readiness table digests or wallet cart-row checksum was performed. |

The actual integration resolver accepted the proposed values in memory with this shell's inherited settings. It resolved local mode to 127.0.0.1:3306/mithi_dev with shipment flag 1. The XAMPP PHP CLI has pdo_mysql. The proposed integration-only .env.local contains DB_HOST=127.0.0.1, DB_PORT=3306, DB_NAME=mithi_dev, DB_USER=root, an explicit empty DB_PASSWORD, and MITHI_MULTI_SELLER_SHIPMENTS=1. Set MITHI_DB_MODE=local in the diagnostic process environment.

After approval, identify the process owning the local port 3306 listener and verify that it is the intended MariaDB binary. From the integration worktree, set the local mode and run the diagnostic through C:/xampp/php/php.exe on standard input. Revalidate the marker and inherited settings before invoking PDO. Use the actual integration connector for database name, hostname, port and version. Verify the checkout feature gate and compare the saved digests and fixture values in a read-only consistent snapshot. Stop on an isolation or baseline discrepancy.

The root marker is absent and ignored by *.local. Sparse-checkout is active and the tracked backend environment files remain absent. The integration branch remains at 2da60dc with 33 staged paths. UI.5 and UI.6 changes and both resolver modules are present. The original checkpoint and both held-file hashes match. No environment file or diagnostic file was created, no server was started, and no database was accessed.

For Batch B, use a dedicated fixture-only local schema such as mithi_shipments_test with a separately validated loopback connection, a schema-scoped test account, and pre-mutation identity assertions. Keep the application connector and checkout safety guards in place. All prior NOT FULLY VERIFIED findings and hosted security decisions remain open. UI.7.4 and Phase 7.6 remain paused.


#### Batch A completion

UI.7.1, UI.7.2, and UI.7.3 passed. After explicit approval, created the integration-root .env.local with the approved settings and verified that Git ignores it and that it is outside the index. The sibling file and tracked backend environment files remain absent.

The diagnostic set MITHI_DB_MODE=local. The integration resolver accepted 127.0.0.1:3306/mithi_dev and found no conflicting inherited settings. The actual integration Database::connect implementation returned schema mithi_dev, hostname DESKTOP-RFR1DK9, port 3306, and version 10.4.32-MariaDB. The hostname matched the Windows host and the version matched the XAMPP binary owning the listener, c:/xampp/mysql/bin/mysqld.exe, PID 16272. The listener was bound to 0.0.0.0 and its settings were unchanged. The diagnostic used loopback. Hosted mode is excluded by the explicit local mode and the CLI gate. The actual checkout feature-gate method returned true with the verified connection. The method was evaluated in memory without dispatching checkout.

All 15 saved table counts and SHA-256 checksums matched in a read-only consistent snapshot. Verified seven orders, nine deliveries (three legacy and six independent), six delivery item mappings, seven shipment history rows, seven payments, two coupon redemptions, LOGISTICS50 used_count of two, and zero delivery assignments. Deliveries 4–8 remain preparing and delivery 9 remains ready_for_pickup. Tray and wallet stock remain 11 each with zero reserved. Maria's wallet line 12 remains in active cart 10 at quantity one and 599.99. Its separate checksum matched. The first diagnostic stopped when its assertion used the wrong reserved-inventory column name. The corrected read-only run passed. There were no database discrepancies.

No HTTP servers were started, database records changed, migrations run, or hosted services contacted. The diagnostic ran on standard input and created no temporary files. The original checkpoint and held files are intact. All 33 checkpoint paths remain staged in the integration worktree. Prior verification limitations and hosted security decisions remain open.

The dedicated fixture-only schema and schema-scoped account are approved as the Batch B strategy. Creation and implementation require separate Batch B approval. UI.7.4 and Phase 7.6 remain paused.


#### Batch B — Dedicated database proposal awaiting approval

Verified integration branch module-5-upstream-integration at 2da60dc with 33 staged checkpoint paths and the ignored integration-root marker. The original checkpoint and both held-file hashes match. No database connection, schema creation, account creation, migration, fixture write, or application start occurred during proposal preparation.

The repository SQL baseline uses a different schema and older table names. Migrations 001 and 002 explicitly select mithi_dev. The regression scripts also contain fixed database targets, including one mithi_dev suite. Run none unchanged. Approved provisioning would use reviewed table definitions only, fictional fixture data, and schema-scoped access to mithi_integration_test over loopback. Review sanitized in-memory migration copies, verify the connection identity, and reject statements that select or reference other schemas before replay. Preserve the main database and its 15 saved table checksums.

Proposed dedicated mode reads the fixed loopback destination and exact test account, with a random secret supplied through trusted process configuration. It fails closed for missing or conflicting settings and never reads the integration-root local marker in test mode. CLI and the approved loopback PHP test server are the only proposed runtimes. The ordinary local and hosted modes retain their existing guards.

UI.7.4–UI.7.6 await provisioning approval. UI.7.7 awaits automated passes and manual browser confirmation. UI.7.8 follows manual acceptance. The dedicated schema and account will be preserved unless separately approved for removal. Prior verification limitations and hosted security decisions remain open. UI.8 and Phase 7.6 remain paused.


#### Batch B — Provisioned, blocked on account isolation

Confirmed the dedicated schema and account were absent before provisioning. Created mithi_integration_test with utf8mb4/utf8mb4_unicode_ci and initialized 36 empty InnoDB tables from reviewed local table definitions, in foreign-key order. Copied no rows, credentials, or stored programs. Created the loopback runner with the six approved direct privileges scoped to the exact dedicated schema. The generated secret was protected with user-scoped Windows encryption outside Git. The original integration marker was unchanged.

Added the explicit integration-test mode and test checkout gate in backend-php/DatabaseConnectionConfig.php, backend-php/database.php, and backend-php/checkout.php. PHP syntax passed on all three files. The connector verified mithi_integration_test, mithi_integration_runner@127.0.0.1, the local XAMPP MariaDB hostname and port 3306, MariaDB 10.4.32, and the six direct schema grants. An independent scope check then found that SHOW DATABASES additionally lists an existing test schema and that the runner can select it. This fails the dedicated-schema isolation requirement. The source of the additional access remains unverified. The first reporting probe also used a CLI stream constant unavailable for standard-input PHP. A corrected read-only probe established the actual scope failure.

Stopped at the privilege mismatch. No fixture rows were seeded, no migration DDL was replayed, no database-dependent regression harness ran, and no HTTP server started. UI.7.4–UI.7.6 are blocked. UI.7.7 has not started. Post-provision verification of the 15 mithi_dev digests and separate wallet checksum remains pending. Provisioning did not write to mithi_dev. The dedicated schema and runner are preserved. Resolving the scope mismatch requires separate approval to inspect and, if warranted, correct the MariaDB grant responsible for access to test. UI.8 and Phase 7.6 remain paused.


#### Batch B — Read-only isolation investigation and post-provision integrity

Verified the runner connects with USER() mithi_integration_runner@localhost, CURRENT_USER() mithi_integration_runner@127.0.0.1, and no active/default role or role mapping. Its direct global privilege is USAGE and its explicit database grant contains only the six approved privileges. No runner or anonymous table/column grants or runner proxy mapping were found. There is no anonymous login account. Two shared mysql.db entries for empty User and Host=% grant access to test and test followed by a literal underscore and any suffix. These entries account for the runner's extra access. They include SELECT, INSERT, UPDATE, DELETE, CREATE, DROP, and ALTER. These privileges were established from grant metadata without exercising writes or DDL.

The runner can see and select test, which contains zero tables, so table-data access could not be exercised. information_schema is normal metadata visibility. USE was denied for all 14 other existing schemas, including mithi_dev. All 36 dedicated tables remain empty. No authentication hashes or complete account records were queried or printed.

The proposed shared-server correction is to remove exactly the two matching mysql.db rows and reload privileges, after a separate approval and validation that only those two rows match. It leaves the named runner grant untouched but affects any local account relying on ambient test or test_ grants. MariaDB 10.4 has additive grants and no supported per-account DENY for these entries. A separate MariaDB instance avoids modifying shared grants but requires a new endpoint and setup approval. Restore the exact two rows and reload privileges to roll back. Reconnect as the runner and verify that test and all unrelated schemas are denied, the dedicated schema remains accessible with the six approved grants, and system metadata remains visible. No privilege correction was executed.

Post-provision read-only verification passed all 15 saved mithi_dev table counts and digests and Maria's separate wallet checksum. The Phase 7.5 values match, with seven orders, nine deliveries (three legacy and six independent), six delivery mappings, seven shipment history rows, seven payments, two coupon redemptions, two LOGISTICS50 uses, and zero assignments. Delivery 9 remains ready_for_pickup, deliveries 4–8 preparing, and both inventory fixtures remain 11 with zero reserved. Maria's active cart 10 retains wallet line 12, quantity one at 599.99. Earlier verification limitations remain open.

No fixtures were seeded, migrations replayed, regression suites run, or servers started. UI.7.4–UI.7.8, UI.8, and Phase 7.6 remain paused.


#### Batch B — Shared grant correction and automated regression

Confirmed XAMPP MariaDB 10.4.32 on the Windows host through 127.0.0.1:3306. Matched two existing shared grant rows by all columns, including Delete_history_priv. The test schema had no tables, no existing schema used the literal test_ prefix, and no live sessions, named grants, or readable XAMPP document-root project configuration indicated reliance. This inspection cannot rule out offline projects with configuration outside the inspected scope. Preserved every original grant field and the rollback SQL in a Windows user-encrypted record outside Git. Verified the rollback values against both live rows and verified the saved record by decrypting it. No rollback SQL was executed.

Deleted exactly two approved mysql.db rows and reloaded privileges. A fresh restricted session passed database and account identity, verified the exact six named grants and no extra active role, saw only its dedicated schema and information_schema, and was denied USE for test and all 14 other checked schemas. All 36 dedicated tables were empty before seeding. The actual checkout identity gate accepted the verified runner. No listener configuration or named grant was modified.

Seeded fictional users, stores, addresses, products and variants, stock, rates, voucher, carts, legacy orders and deliveries, and rider records. Subsequent successful tests created dedicated checkout orders and retained a ready-for-pickup fixture. No rider assignments or rollback triggers remain. The initial runs exposed fixture and harness assumptions that were corrected and rerun: seller pickup label and province, replacement of path tokens inside quoted PHP source, authenticated rollback sessions, converted cart semantics for full checkout, one redemption per customer per voucher, and issuing the CSRF token through the actual endpoint. No application code was modified in this correction turn. The dedicated mode implementation from provisioning remains unstaged in DatabaseConnectionConfig.php, database.php, and checkout.php. Database-dependent repository suites ran through temporary retargeted adapters and were cleaned up. Raw repository scripts still have their original targets.

| Fresh final suite | Passed | Failed |
|---|---:|---:|
| DeliveryPersonnel | 11 | 0 |
| DeliveryFeeCalculator | 52 | 0 |
| DeliveryService | 12 | 0 |
| Checkout rollback | 38 | 0 |
| OrderDeliveryUpdater | 23 | 0 |
| Seller shipment harness | 14 | 0 |
| Webhook handler via CLI request adapter | 34 | 0 |
| Customer and seller endpoints using actual application login and issued CSRF, including two webhook smoke cases | 16 | 0 |
| Customer single-seller, multi-seller, voucher and partial checkout | 27 | 0 |
| Customer cart API | 9 | 0 |
| Catalog and local media paths | 4 | 0 |
| Seller clipboard, navigation and report presentation | 7 | 0 |
| API routing, errors and consumer behavior | 71 | 0 |
| Auth, CORS, CSRF and ownership mocks | 56 | 0 |
| Media resolver | 37 | 0 |
| Migrated schema structure and fixture cleanup | 9 | 0 |
| PHP syntax files | 3 | 0 |

UI.7.4 passed the executed backend regression checks. Migration DDL replay remains **NOT FULLY VERIFIED**. Both files select mithi_dev, the older baseline uses incompatible table names, and the cloned schema already contains the migrations. Validated the resulting logistics structure, including account roles, delivery fields and logistics tables, order/store uniqueness, tracking uniqueness, and auto-increment. Running the raw migrations or applying them to existing fixtures was excluded. Webhook handler tests used actual code and the isolated MariaDB connection through a CLI request adapter. HTTP transport and browser rendering remain pending.

UI.7.5 and UI.7.6 passed automated workflow checks. Checkout persisted 961.00 for the single-seller partial checkout and 1580.99 for the two-seller voucher checkout, with 30.01 and 19.99 allocated discounts. Seller report checks tied delivered merchandise to 450.50 and 599.99 for the two stores. The real readiness endpoint rejected missing CSRF, a foreign seller and a duplicate request, and recorded one authorized transition. Manual browser acceptance has not started. Before UI.7.7, recheck the occupied port 8000 and confirm the integration proxy and dedicated database connection. Use a local-only profile that blocks external geocoding, routing, tiles, fonts, and media requests. Deliver fictional login access through a local-only mechanism.

After correction and again after the automated regressions, all 15 saved mithi_dev counts and checksums plus Maria's wallet-row checksum matched. Delivery 9 remains ready_for_pickup and there are zero development assignments. All original Phase 7.5 fixtures, checkout gates, both held file hashes, checkpoint 1770734, integration HEAD 2da60dc, 33 staged paths and environment exclusions remain intact. No hosted service was accessed. UI.7.7, UI.7.8, UI.8 and Phase 7.6 were not started. Prior verification limitations and hosted security decisions remain open.

##### Dedicated acceptance fixture baseline

SHA-256 of sorted full rows using the same PHP JSON method as the development checksum. Sort by id except delivery_items, sorted by delivery_id and order_item_id.

| Table | Rows | SHA-256 |
|---|---:|---|
| users | 7 | `8ea91089ad2941effd19c9382594632e5c18048e18087a47e1af839dc9949d64` |
| stores | 2 | `dfe42dfc593f77b5182a4e2f2497dce28d3b9e691a0a3875bad6f1a7ec8c6bd1` |
| products | 3 | `31db886de53e1118ee95986827f74ae3e433bfca33857016cebc4033653b1a39` |
| inventory | 3 | `2c5eca6ea5973f85e1a848bc70581ef0e5531d30c307dcadbc1d1a50ce3bd114` |
| carts | 8 | `919b56dd8b9d2bd790676c3ce6d22d5fd5c1069147d4f2018506eb1fc81fc55c` |
| cart_items | 9 | `0d2d16a91772d00155cb70b189161dd06e407d89592f5ed2560964dff6d92046` |
| orders | 7 | `14ff9183a57a901651d44679ac844b60c4e78e294fa852ee8697804a8bdd134a` |
| deliveries | 9 | `d371667e5a5526938709edef021aa0e885da069a5a33fabbc8d6f66ac046f29d` |
| delivery_items | 7 | `f5d82db0072d10dd2368551176c6e9c79afb04cbaf0cab689a6c0b0e46ad9b98` |
| delivery_status_history | 8 | `546e438bda8f438e029c73ce1074961d75a294e92f07649ea43ec25e0237672c` |
| payments | 7 | `b355bfaa554324bb84cd10d611c58b5e15de9bc8fd72eaa12e752ca5b6af25ba` |
| coupons | 2 | `591514f3a386a4c8318a99d7daa832a52eca759b7f154dd741bc5b894e3b43ef` |
| coupon_redemptions | 2 | `437b86ab75a86cf8f2bc9cd9a7d62a8aec36573adc4f125f61fb575b88dd1f96` |
| delivery_personnel | 2 | `7f75655c8be2d982b396f9c14b3b0654804f18596fddada788a2204312b4060f` |


### UI.7.7 — Manual browser acceptance prepared

Acceptance frontend runs at http://127.0.0.1:5173/ (PID 4992). Its local /api proxy goes to the integration PHP server at http://127.0.0.1:8001/ (PID 6808). The existing PHP listener on port 8000 (PID 16892) was left running. The dedicated HTTP guard in backend-php/DatabaseConnectionConfig.php now permits only the acceptance endpoint on loopback port 8001. An external-to-Git frontend launcher uses installed dependencies and disables Vite environment-file loading. No package install or tracked proxy edit was needed.

The frontend, proxied catalog, and all three fixture thumbnails returned 200. Four fictional accounts logged in through the running application in separate sessions and retrieved their scoped customer or seller data. The temporary HTTP probe verified mithi_integration_test, mithi_integration_runner@127.0.0.1, MariaDB 10.4.32, the approved grant scope, and the enabled checkout identity gate. The probe was removed. Both shared grants are still absent. The test database has seven existing orders, nine deliveries, and zero rider assignments before acceptance.

A separate Chrome profile uses an external-request blocking proxy and disables external DNS resolution. The frontend sends a restrictive CSP. The headless probe rendered the React login form, retrieved the catalog through the local proxy, and observed CSP block font/CDN requests and a deliberate external fetch before transport. There were zero uncaught page errors in the login smoke test. The first probes used overly strict DevTools event assumptions. The corrected probe verified actual blocked-resource events and no external responses. Maps and remote fonts will fall back or be unavailable during this offline acceptance run.

Local helpers are under %LOCALAPPDATA%/Mithi-UI77. Open-Acceptance.ps1 opens the isolated browser. Copy-FixturePassword.ps1 copies only the fictional application password to the local clipboard using the protected Windows secret. The four application accounts are customer-1@example.test, customer-2@example.test, seller-3@example.test and seller-4@example.test. No runner password was displayed. Verified Zambales quotes of 50.00 for one tray, 70.00 for one wallet, and 130.00 for two trays plus one wallet. Customer 2 has no prior FIXTURE50 redemption.

All 15 development checksums and Maria's separate wallet checksum matched after server startup and account probes. Development delivery 9 remains ready_for_pickup, with zero assignments. Integration HEAD is 2da60dc, all 33 checkpoint paths remain staged, the approved integration marker is ignored, and the original checkpoint and held files are preserved. Migration DDL replay remains NOT FULLY VERIFIED. Manual acceptance awaits user confirmation. UI.7.8, UI.8 and Phase 7.6 have not started.


### UI.7.7 — Manual acceptance confirmed

The user confirmed customer and seller login, local product images, cart management, single-seller and selected-item checkout, voucher multi-seller checkout, customer history and tracking, seller shipment isolation, tracking copy, persistent readiness, delivered gross merchandise totals of 450.50 and 599.99, and purchase-history usability at 375 x 667. Voucher claiming was not manually exercised because FIXTURE50 was already claimed. Some seller checks may have used a regular Chrome session, and the supplied network observations do not establish destination coverage for those manual sessions. Blocked Google Fonts under CSP and the refused port 5500 live-reload WebSocket are non-blocking local issues.

### UI.7.8 — Final regression and data integrity complete

All 29 isolated acceptance database assertions passed. Order MTH-20261207-01F30D63 has one tray shipment (delivery 31), subtotal 450.50, shipping 50.00, and pending COD 500.50. MTH-20261207-38B41CAB has one wallet shipment (delivery 32), subtotal 599.99, shipping 70.00, and pending COD 669.99. MTH-20261207-1AC250B4 has subtotal 1500.99, shipping 130.00, FIXTURE50 discount 50.00, one voucher redemption, and one pending COD payment for 1580.99. Delivery 33 has two trays, shipping 60.00, allocated discount 30.01, and COD 930.99. Delivery 34 has one wallet, shipping 70.00, allocated discount 19.99, and COD 650.00. All four tracking numbers are unique. Delivery 33 has a valid ready_at and exactly one ready_for_pickup transition by seller user 3. Delivery 34 remains preparing with only its initial history. Both development schemas still have zero assignments. Delivery 33 is preserved for future assignment testing.

Fixed the catalog inconsistency in integration src/pages/HomePage.jsx and src/components/shared/Navbar.jsx. Keyword search now includes sold-out matches while ordinary browsing retains the in-stock filter. Autocomplete selections open the product detail route directly. The isolated Chrome regression passed 18 checks across search results, autocomplete navigation, disabled purchase controls, cookie login/logout, anonymous and foreign customer access, seller shipment isolation, no uncaught page errors, and verified external-resource blocking. A direct sold-out add returned HTTP 409 and preserved the cart. A separate authenticated stale-cart checkout probe preserved orders, payments, shipments, inventory, and the cart line on rejection. Its scoped fixture was removed. The browser regression validates the isolated automated session. Complete isolation of the reported manual sessions remains NOT FULLY VERIFIED.

Ten PHP syntax checks passed. Targeted lint had zero errors and two pre-existing React effect warnings. The offline frontend build passed with 16 in-memory outputs and wrote no artifacts. Migration DDL replay remains NOT FULLY VERIFIED. The previously documented hosted security decisions and other historical verification limitations remain open.

Final local development comparison passed all 15 mithi_dev counts and checksums and Maria's wallet checksum. Delivery 9 remains ready_for_pickup; deliveries 4–8 remain preparing. Both shared test grants are still absent. Original checkpoint 1770734 and both held-file hashes match. Integration HEAD and origin/main remain 2da60dc. All 33 checkpoint paths remain staged, integration edits remain outside the index, the integration-root marker remains ignored, and tracked backend environment files remain excluded. No hosted service, deployment, or Git integration operation was performed.

### UI.8 — Final integration assessment ready for approval

The integration worktree is ready for continued local Module 5 development. Await final integration approval before starting the combined Phase 7.6–7.9 implementation batch. Keep Delivery 33 on the isolated schema as the assignment fixture and preserve delivery 9 in mithi_dev. No commit, merge, rebase, push, or Phase 7.6 work has been started.


### UI.8 — Accepted for local development

The user approved C:/Users/QHTF/mithi-integration as the local base. This unstaged tracker carries forward the original tracker history. Migration DDL replay, manual-browser network coverage, earlier baseline limitations, and outstanding hosted authentication and credential decisions retain their prior classifications. No merge, commit, push, or deployment was authorized or performed.

### Phases 7.6–7.9 — Logistics services implemented and verified

The integration worktree now has DeliveryAssignmentService and DeliveryProofStorage. The assignment service provides readyShipments, availableRiders, staffShipments, riderShipments, assign, respond, cancel, reassign, advance, updateLocation, complete, proof, confirmReceipt, fail, retry, and history. Transactions lock the parent before the shipment, then lock affected riders. Assignment reservations and releases maintain availability. Rejection, cancellation, reassignment and completion preserve their assignment rows.

Preparing and seller readiness use the existing delivery status convention. Assignment and acceptance remain assignment statuses while the shipment is ready_for_pickup. Shipment transitions are ready_for_pickup to picked_up to out_for_delivery, then delivered with proof or failed with a numbered attempt. Staff can retry an eligible failure at or after its scheduled UTC time. Retry clears stale GPS and returns the shipment to the pickup queue. GPS updates require the accepted rider and an in-transit shipment. The parent tracks independent shipment progress and reaches delivered only when every sibling is delivered.

Delivery completion validates recipient, uploaded photo type/size/dimensions, payment method, shipment COD and total order reconciliation. Private photo storage uses opaque file identifiers outside the web root. Proof, successful attempt, assignment closure, shipment history and final COD settlement share the database transaction. The first completed sibling does not pay the parent. The final completed sibling marks the one reconcilable pending COD payment paid. The current schema records collection evidence as a verified proof tied to the shipment COD. It has no separate collection ledger. New customer receipt confirmation is shipment-specific, session-CSRF protected, ownership-scoped, and idempotent through the existing tracking endpoint and customer page. Legacy readiness and tracking remain compatible.

| Verification | Passed | Failed |
|---|---:|---:|
| Final lifecycle and authorization suite | 46 | 0 |
| Concurrent duplicate assignment against Delivery 33 | 1 | 0 |
| Actual customer receipt endpoint | 7 | 0 |
| Genuine loopback PHP multipart upload validation | 1 | 0 |
| Existing seller readiness and legacy updater regression | 23 | 0 |
| PHP syntax files | 5 | 0 |

The injected late failure removed the test-created photo and rolled back the proof, attempts, assignment and shipment changes. An initial harness attempt needed a missing require corrected. The final isolated lifecycle fixture order MTH-20261207-344E4603 reached delivered and paid only after both siblings completed. Delivery 33 retains its original readiness and test assignment history, with no active assignment after concurrency cleanup. Delivery 34 remains preparing and its shipment row and history matched before and after. The offline frontend build produced 16 in-memory outputs and targeted lint passed. Temporary endpoint and upload probes were removed.

All 15 mithi_dev post-readiness checksums and Maria's wallet checksum matched after the workflow tests. Development Delivery 9 remains ready_for_pickup and the development assignment count is zero. The original checkpoint and both held files remain intact. The integration HEAD remains 2da60dc with all 33 checkpoint paths staged. This batch is unstaged or untracked in the integration worktree. No migration or schema change was required.

Phases 7.6–7.9 service work is complete locally. Phase 7.10–7.12 can wire the tested staff and rider contracts into role-scoped APIs and screens. That work should provision a dedicated private proof directory and stream proof photos through authorized responses with safe content headers. Staff and rider APIs and interfaces were outside this service batch.


### Phases 7.10–7.12 — Reporting and logistics APIs complete

Added DeliveryReportingService for independent shipment-based totals, ready and assignment counts, transit and terminal volume, delivery success rate, stored shipment fees, proof-backed recorded COD, rider attempt performance, shipment details and paginated attempt history. Reports use persisted fees, exclude missing legacy shipment fees, and use one row per shipment. The date range is the inclusive UTC shipment creation range (legacy fallback is the parent creation date). Recorded COD is evidence of collection from completed shipment proofs and attempts. It does not represent remittances, payouts, or settlement.

The new /api/logistics.php dispatches staff and rider actions through existing application authentication, role and ownership checks, and cookie-session CSRF for mutations. It serves upload completion through multipart and returns protected proof metadata and photos only with authorization. Staff can update future retry dates with history. Existing customer tracking and receipt confirmation remain in place. The shared frontend client exports logisticsApi and riderApi. See LOGISTICS_API.md for methods, parameters, payloads, roles, report definitions, and private storage setup.

The final isolated loopback suite passed 70/70 checks for real fixture login, access controls, missing CSRF, personnel registration and employment changes, rider availability, assignment and reassignment, failed attempt and retry scheduling, GPS, multipart proof, authorized retrieval, repeat completion, receipt confirmation, full COD reconciliation, and exact deltas in report counts, shipping fees, and recorded COD. The first run used an overly strict Cache-Control equality assertion. The corrected assertion confirmed the no-store directive alongside the session headers. A separate client VM harness passed routing, JSON plus CSRF, multipart boundary, cookie and proof Blob checks. Three PHP syntax checks, targeted API-client lint, and the 16-output offline build passed. Transaction rollback and concurrent duplicate assignment were also verified in the preceding accepted service batch.

The final isolated test order is MTH-20261207-79DE5DBA. Delivery 33 is again available and ready_for_pickup with no active assignment. Delivery 34 and its history matched before and after readiness tests. All 15 mithi_dev digests and Maria's wallet row matched. Development Delivery 9 remains ready_for_pickup, development assignments remain zero, and the two shared grants remain absent. The original checkpoint and held files match, the 33 staged paths remain intact, integration HEAD is 2da60dc, and all environment protections are preserved. No schema, hosted service, Git integration, or production change was made.

Fictional interface accounts are logistics_staff-5@example.test and rider-6@example.test. Their application password can be copied with the existing local-only %LOCALAPPDATA%/Mithi-UI77/Copy-FixturePassword.ps1 helper. No runner password is shown. Staff and rider interfaces can now be built against the verified contracts. Hosted storage provisioning, hosted security decisions, and the prior NOT FULLY VERIFIED findings remain open.


### Phase 8 — Staff and rider portals implemented, awaiting manual acceptance

Integrated the protected logistics and rider routes into App.jsx. Logistics has login, dashboard, personnel, shipments, assignments, failed deliveries, and reports. Rider has login, dashboard, assignments, active deliveries, history, and profile. Both portals use existing application login and logout, cookie restoration, server roles, and session-CSRF API mutations. They reuse the Mithi logo, typography, and colors. The staff sidebar becomes compact navigation on narrow screens. Rider actions and upload forms use mobile-friendly spacing and touch targets.

The staff portal uses actual dashboard metrics, personnel registration and editing, employment changes, shipment search and filters, authorized shipment details and proof viewing, the pickup queue, assignment management, failure history, retry scheduling, and filtered reports. The rider portal uses owned assignment and attempt data, recipient address disclosure after acceptance, merchandise and COD details, acceptance and rejection, pickup, out-for-delivery, multipart photo preview and completion, failure reporting, and availability. Both show loading, empty, validation, success, and failure states and refresh after mutations. The report labels proof-backed COD separately from settlement.

Added DeliveryPortal.jsx, StaffPages.jsx, RiderPages.jsx, PortalComponents.jsx, portalData.js, and portal.css under src/delivery-portal. Updated App.jsx, src/api/auth.js, three logistics PHP files, and LOGISTICS_API.md. Backend additions are shipment search, assignment-scoped merchandise, and the rider's own attempt report. No new schema was needed.

20 final automated isolated Chrome checks passed at 1366 x 900 and 375 x 667. They covered both sign-ins, unauthorized role redirect, real dashboard data, staff registration/editing/employment, shipment search and detail, assignment, rider acceptance and pickup, proof upload, private proof viewing, customer status synchronization, failure and retry, reassignment and cancellation, reports, logout, and no external responses or uncaught browser errors. Three additional direct API checks passed for the ready queue, order search, and own attempt totals. Three PHP syntax checks, targeted portal lint with no warnings, and the 16-output offline build passed. Earlier new lint warnings were addressed before the final rerun. The first supplementary API probe had a duplicate declaration in its temporary harness and passed on correction.

The disposable browser demonstration order is MTH-20261207-1A680663. Delivery 50 is delivered with proof, and Delivery 51 is ready and unassigned after retry. Delivery 33 is ready and unassigned. Delivery 34 and its history are unchanged. All 15 mithi_dev digests and Maria's wallet digest matched. Development Delivery 9 remains ready with zero assignments. The integration HEAD and original checkpoint are unchanged, all 33 staged checkpoint paths remain staged, and both held files and environment exclusions remain intact.

Use the existing isolated browser and clipboard helpers under %LOCALAPPDATA%/Mithi-UI77 with logistics_staff-5@example.test and rider-6@example.test. Both portals are ready at http://127.0.0.1:5173/logistics/login and http://127.0.0.1:5173/rider/login. Manual acceptance has not started. Prior migration and hosted security limitations remain open.


### Phase 8 — Manual acceptance and final corrections verified

The user confirmed manual acceptance of the core logistics staff and rider workflows. Read-only pre/post comparison verified that Delivery 51 is delivered with a private proof photo, one successful attempt following an earlier failed attempt, 669.99 COD, a paid parent, and customer receipt confirmation at 07:22:12 UTC (3:22:12 PM Philippine time). Delivery 49 retains two failed attempts and is ready_for_pickup without an active assignment. Delivery 33 remains ready_for_pickup and unassigned. Delivery 34 remains preparing and its full shipment snapshot and history match. All four acceptance snapshots matched before and after regression testing.

Login success now uses a single role destination helper across customer, seller, and portal entry forms. Customer cart continuation and seller onboarding are preserved. Logistics staff, riders, sellers, customers, and administrators land in their role-specific routes. The protected administrator landing reuses the authorized logistics overview and leaves existing administrator backend modules intact. Portal operation notices clear on navigation and expire after five seconds.

Retry calendars use Philippine dates and the next valid minute. Elapsed dates and times fail native field validation. The backend strictly parses UTC input and validates it after acquiring the relevant shipment locks, preserving the existing UTC storage and API contract. Shared timestamp formatting preserves explicit offsets, reads timezone-less database timestamps as UTC, and displays Philippine time in the customer, seller, logistics, and rider views. Reports describe shipment delivery success as delivered over delivered plus currently failed shipments. Rider attempt success counts successful attempts over all recorded attempts, including retries.

The final isolated regression passed 32/32 Chrome checks and 75/75 HTTP API checks. Coverage included all five role redirects, protected routes, logout, notice navigation and expiry, retry calendars with a Los Angeles browser timezone, denied past or invalid retry submissions, assignment and reassignment, pickup, proof upload and private viewing, failed attempts and retry, COD reconciliation, and customer receipt. Separate timestamp checks passed across UTC, Los Angeles, and Tokyo Node process timezones. Shipment and rider report calculations independently reconciled against raw isolated database rows. Four PHP syntax checks, frontend lint with zero errors and two existing App.jsx effect warnings, and the 16-output offline production build passed. An initial browser harness needed a clean cookie boundary after the role matrix. An initial timestamp harness assertion needed an encoding-independent em dash comparison. The corrected runs passed.

The temporary isolated administrator login fixture was removed. All 15 mithi_dev checksums and Maria's wallet checksum matched. Development Delivery 9 is ready_for_pickup and development assignments remain zero. The original checkpoint and held files match, all 33 integration checkpoint paths remain staged, and environment exclusions are intact. No migration, production access, deployment, or Git integration action occurred. Migration replay and previously documented hosted security limitations remain open. Phase 8 verification is complete and awaits approval to proceed.


### Phase 9 — System-wide integration testing complete, awaiting approval

Phase 8 was accepted for local development. The integration worktree remains the local base. Reviewed the Module 5 handover, backend services, current schema, endpoint contract, and customer, seller, logistics, and rider interfaces before testing.

| Module 5 requirement | Implementation and dependencies | Phase 9 evidence |
|---|---|---|
| Registration, session, and role authorization | Auth.php, mithi.php, login.php, LogisticsAuth, users, and role-specific React routes | Public signup rejects elevated roles and duplicate signup. An actual newly registered customer authenticated, while foreign, anonymous, and cross-session requests were rejected. Logout revoked cookie access. |
| Personnel and availability | DeliveryPersonnel, logistics.php, delivery_personnel, staff and rider portals | Registration, updates, suspension, reactivation, availability, and eligible-rider retrieval passed. |
| Catalog, inventory, and cart | product_listing.php, shopping_cart.php, products, product_variants, inventory, carts and cart_items | In-stock products entered the cart. Sold-out add failed. Partial checkout preserved the wallet and its price. |
| Address and delivery fees | CheckoutProcessor, DeliveryFeeCalculator, addresses, shipping_rates | Checkout saved the customer address and captured both the delivery and seller pickup snapshots. The 52 fee assertions and selected-item quote passed. |
| Voucher, multi-seller checkout, and pending COD | CheckoutProcessor, DeliveryService, orders, order_items, coupon_redemptions, payments, deliveries and delivery_items | Single-seller partial checkout totaled PHP 500.50. Voucher multi-seller checkout reconciled PHP 1,500.99 merchandise plus PHP 130 shipping less PHP 50 to PHP 1,580.99. COD split PHP 930.99 and PHP 650.00. One parent, one voucher redemption, and one COD payment persisted. Repeated checkout failed. |
| Seller readiness and legacy orders | seller_inventory.php, OrderDeliveryUpdater, seller pages, shipment history | Seller isolation and pickup readiness passed. Legacy orders progressed through the existing updater. The disabled webhook boundary still protected independent shipments. |
| Assignment and status transitions | DeliveryAssignmentService, logistics.php, delivery_assignments and delivery_status_history | Assignment, rejection, reassignment, pickup, delivery and state restrictions passed. Two concurrent attempts on disposable Delivery 61 returned one assignment and one conflict. The assignment was cancelled after verification. |
| Tracking and GPS | RiderPages.jsx, logistics.php, delivery_tracking.php, deliveries location fields, Delivery Status | Rider location sharing works on demand for accepted in-transit shipments. Isolated Chrome provided test coordinates, and customer tracking returned them only on the reporting shipment. Foreign customer and rider requests and invalid coordinates were denied. |
| Proof and COD reconciliation | DeliveryProofStorage, delivery_proofs, delivery_attempts, payments and customer receipt endpoint | Multipart completion and authorized image retrieval passed. Wrong COD and duplicate proof completion were rejected. First delivery left the sibling and parent incomplete and unpaid. Final delivery reconciled the single payment. Customer receipt confirmation passed. |
| Failed delivery and retry | DeliveryAssignmentService, delivery_attempts, logistics and rider screens | Failure reason, attempt history, future reschedule, early retry rejection, and successful retry passed. |
| Seller and logistics reporting | seller_inventory.php, DeliveryReportingService and reports pages | Store-specific totals and gross sales behavior passed. Shipment counts, proof-backed COD and shipment fees matched direct persisted totals without duplicate joins. |
| Environment, transaction, and deployment safeguards | DatabaseConnectionConfig, Database connector, rollback tests, Docker/Apache protections | Nine config boundary cases passed without PDO. Both injected checkout rollback paths passed. Actual integration runner exposed only its dedicated schema and system metadata. Shared local test grants remain absent. |

#### Defects corrected

The GPS API and customer tracking payload existed, but the rider page had no location action. Added a permission-based Share current location control for picked_up and out_for_delivery shipments. It sends a one-time browser position over the existing role- and CSRF-protected endpoint. The final browser did not receive any external response. A physical-device GPS reading and hosted map tiles were not exercised.

The order updater regression still constructed a privileged PDO connection even after its schema name was retargeted. It now runs through the restricted Database connector in integration-test mode. Other repository harnesses with old embedded DSNs were reviewed and run only from temporary isolated adapters. The first cross-module harness incorrectly expected a cart response field named unit_price. The rerun used the actual price field and passed.

| Fresh verification | Passed | Failed |
|---|---:|---:|
| Cross-module HTTP workflow | 92 | 0 |
| Isolated browser workflow including GPS | 21 | 0 |
| Fee calculator, shipment service, updater, seller, checkout rollback and webhook suites | 173 | 0 |
| Concurrent assignment | 1 | 0 |
| Final isolated record and grant-scope checks | 12 | 0 |
| HTTP auth, CSRF, logout and default-disabled webhook checks | 7 | 0 |
| Database config boundary checks | 9 | 0 |
| PHP syntax | 19 | 0 |

Browser test order MTH-20261207-A894B7C4 and cross-module order MTH-20261207-3710CB77 used disposable test fixtures. Webhook-enabled cases used the existing handler through a CLI transport adapter, while the disabled default was also confirmed on the actual local HTTP endpoint. The production frontend built offline with 16 in-memory outputs. Targeted lint reported zero errors and one pre-existing CheckoutPage effect warning.

#### Preservation and Phase 10 readiness

Deliveries 33, 34, 49, and 51 matched their accepted snapshots and histories after testing. All 15 mithi_dev table checksums and Maria's wallet checksum matched. Development Delivery 9 remains ready for pickup and development assignments remain zero. Integration HEAD remains 2da60dc with all 33 checkpoint paths staged. Original checkpoint and held-file hashes match. Local marker and tracked environment exclusions remain in place. No migration, hosted access, Git integration action, or deployment occurred.

Recommend Phase 10 approval for local acceptance and presentation preparation. Production readiness is still gated by the existing migration replay finding, hosted TLS/deployment verification, dedicated signing key and token revocation decisions, tracked environment credential remediation, hosted CSRF/cookie compatibility, and private proof storage provisioning. Independent shipment cancellation and concurrent checkout remain outside the verified workflow. External dispatch and SMS stay disabled, and webhook replay protection remains open. Historical baseline limitations remain in force. Phase 10 has not started.

## UI2.5 — v2 runtime compatibility and regression

v2 remains based on 8ca19f5 with all 71 reconciled paths staged. The UI2.5 corrections and this tracker entry remain unstaged. The original 1770734 worktree fingerprint matches, and the a6f421a checkpoint worktree remains clean. Both tracked backend environment paths remain excluded. The separately approved root local marker is ignored. The v2 test processes used explicit integration-test mode on loopback 8002 with the isolated frontend proxy on 5174. They were stopped after testing. Existing listeners were left running. npm installed 164 locked packages offline.

Verified local MariaDB 10.4.32 at 127.0.0.1:3306 through the actual connector. The dedicated runner had six approved schema privileges, global USAGE, zero roles and no table or column grants. USE test and USE mithi_dev were denied as the runner. The browser blocked 11 external resource requests in the final run. No hosted service, migration, deployment, or commit was used.

Final isolated HTTP checks passed 20/20 across main-login roles, inactive accounts, rider creation, duplication, role denial, public privileged signup rejection, session-bound CSRF, Bearer read fallback, and cookie logout. Final Chrome checks passed 6/6. Customer, seller, logistics staff, rider, and administrator all logged in through /login and reached their expected dashboards. Staff registered a new rider in Personnel Management. That rider used the same main login screen and reached the rider dashboard. The logistics staff account was provisioned as a disposable database fixture because the administrator portal has no staff creation flow. Recommend an administrator-only, audited, session-CSRF-protected staff provisioning action and form with role fixed to logistics_staff, approved separately. No administrator module changes were made. Earlier harness setup failures were corrected and rerun.

The active inventory schema confirmed quantity, reserved, low_stock_threshold, and variant_id. Notifications require an explicit ID. Corrected low-stock alerts and seller product follower notifications accordingly. Isolated inventory service checks passed 9/9 for reserved quantities, variant identity and SKU, pagination, threshold and quantity changes, ownership and reserved-floor rejection, alert IDs, duplicate suppression, and transaction restoration. Seller product follower notification fan-out, full product and onboarding browser flows, and notification concurrency still need runtime coverage.

The restricted repository updater suite passed 23/23. An in-memory extension passed 40/40 including duplicate assignment, rider ownership, rejection, reassignment, pickup and transit, GPS persistence, failed attempts, retry scheduling, proof validation and authorized retrieval, centavo COD matching, sibling independence, full parent reconciliation, receipt and staff dashboard. Both injected checkout rollback scenarios passed 36/36 with an in-memory adapter using the current isolated identity guard and unchanged application checkout. Cleanup matched the 14 rollback-table checksums. The other legacy-schema scripts were not run as written. API/media resolver checks passed 13/13. PHP syntax passed for 29 affected files. Frontend lint exited successfully with warnings. Offline production build completed with the existing large-chunk warning.

The final isolated read-only probe confirmed delivery 33 ready and unassigned, delivery 34 preparing, delivery 49 ready with two failed attempts, and delivery 51 delivered with a proof row, a successful attempt, a receipt and COD amount 669.99. Scoped snapshots of deliveries, histories, items, assignments and attempts matched across the standalone updater run. The development read-only probe matched recorded fixture values including seven orders, nine deliveries, seven histories, six mappings, seven payments, two redemptions, voucher count two, stocks 11 each, wallet line 12, delivery 9 ready and zero assignments. Exact comparison to all 15 saved development hashes and the separate wallet hash remains **NOT FULLY VERIFIED** because the saved digest values were not located for this batch.

Unverified runtime coverage includes the dedicated portal login screens, explicit token expiry, transport fault injection, fresh successful customer checkout submissions and partial-cart preservation, address edits, concurrent assignment race, multipart HTTP proof upload, seller onboarding and product UI flows, rider report rendering and end-to-end timezone and customer GPS display. Historical evidence remains recorded separately. Migration DDL replay, hosted authentication policy, and deployment-owner decisions remain open. Local checkpoint acceptance should be conditional on the outstanding regressions. UI2.6 and Phase 10 remain paused.

## UI2.5B - Remaining regression verification

Final isolated runtime suite passed **34/34**. Two fresh fictional customers completed seller business onboarding and reauthenticated as sellers. They created active products through genuine multipart image requests. Product edits preserved variant IDs and generated SKUs, persisted whole-number quantities, and rejected fractional stock, foreign variant IDs, and updates below reserved stock. An active product announcement produced exactly two notifications for two followers, with distinct explicit IDs.

Successful checkout tests covered one seller, two sellers with a single fictional 25.00 voucher redemption, and partial selection. The single-seller order reconciled pending COD to its shipment. The multi-seller order created two independent shipments, with a merchandise subtotal of 1050.49 and combined shipment COD equal to the discounted parent total. The partial checkout preserved the unselected cart row at quantity 1 and 599.99, charged the selected shipment fee only, and left the reservation and unselected inventory intact.

Two independent PHP workers used distinct authenticated staff sessions and database connections. A parent row lock synchronized competing assignments. One worker succeeded and one received 409, leaving exactly one active assignment. The winning rider accepted, picked up, and advanced the disposable shipment over HTTP. A genuine multipart PNG proof completed the shipment. The assigned rider retrieved the exact image and staff retrieval succeeded. An unrelated rider received 404, anonymous access received 401, and the customer received 403 on the logistics proof route. The expired cookie session was removed through PHP garbage collection and rejected. A formerly valid Bearer-derived session with its stored expiry in the past was cleared and rejected. Hosted token replay and revocation policy remain open.

The final run had zero failed assertions. Two earlier harness assertions were corrected for PowerShell array handling and decimal comparison. No application code was changed in UI2.5B. The restricted test runner was used for all mutations. Cleanup restored the scoped isolated table checksums and the acceptance records, including the shipment histories and proof rows for Deliveries 33, 34, 49 and 51. Existing accepted fixtures were outside the mutation scope.

The original post-readiness development baseline and separate wallet digest were located in this tracker. A fresh read-only consistent snapshot matched **15/15 historical table counts and SHA-256 digests**, plus Maria's full wallet row digest. This resolves the unavailable-baseline limitation recorded in UI2.5. Delivery 9 is ready_for_pickup, deliveries 4 through 8 are preparing, development assignments are zero, stocks are 11 each with zero reserved, LOGISTICS50 used_count is 2, and wallet line 12 remains in cart 10 at unit price 599.99. Earlier limitations concerning evidence predating that baseline remain open.

PHP syntax passed 29/29. Frontend lint returned zero errors and 32 warnings. The offline production build passed with the large-chunk warning and environment-file loading disabled. The original worktree at 1770734 and prior clean integration checkpoint at a6f421a remain preserved. v2 remains at 8ca19f5 with 71 staged paths, the three UI2.5 code corrections and this tracker unstaged, and no untracked paths. The two tracked backend environment files remain excluded and the local marker remains ignored. No schema changes, migration replay, production access, hosted network requests, or Git integration operations occurred.

Administrator-side logistics staff provisioning remains a cross-module dependency for the administrator module owner. No administrator changes were made. Prior successful rider registration, five-role main login redirection, and public signup role restrictions remain recorded. Seller onboarding and product tests exercised actual HTTP endpoints. A fresh browser walkthrough of those forms was not part of UI2.5B. Migration DDL replay and hosted security and deployment decisions remain open. Recommend accepting v2 for local development and proceeding to UI2.6 after approval. Phase 10 remains paused.

## UI2.6 - Final upstream integration acceptance

**Accepted for local development on December 7, 2026.** The active development worktree is `C:/Users/QHTF/mithi-integration-v2` on `module-5-upstream-integration-v2`. HEAD and the assessed `origin/main` base are both `8ca19f5d47f66a1cfd33a088e1cb33dc590d1280`. This is the current local baseline, with reconciliation still in the index and subsequent compatibility changes in the working tree.

| Step | Final status |
|---|---|
| UI2.1 - Fetch-only upstream assessment | Complete |
| UI2.2 - Secure completed Module 5 checkpoint | Complete |
| UI2.3 - Create isolated v2 integration worktree | Complete |
| UI2.4 - Apply and reconcile Module 5 checkpoint | Complete |
| UI2.5 and UI2.5B - Runtime compatibility and remaining regression verification | Complete and accepted |
| UI2.6 - Final upstream integration acceptance | Complete |
| Phase 7 - Logistics backend and services | Complete |
| Phase 8 - Logistics staff and rider interfaces | Complete |
| Phase 9 - System-wide integration testing | Complete |
| Phase 10 | Approved to resume after the UI2.6 report. Work has not started. |

### Feature and evidence review

All nine required Module 5 features remain implemented and accepted locally.

| Feature | Verified implementation and accepted evidence |
|---|---|
| Delivery personnel registration and management | Personnel Management, logistics API, and DeliveryPersonnel cover registration, eligibility, employment and availability. |
| Delivery assignment and reassignment | Assignment service and staff/rider interfaces cover assignment, rider response and reassignment. Concurrent assignment produced one winner and one conflict. |
| Delivery address management | Checkout retains customer addresses and captures seller pickup and delivery snapshots. |
| Shipment tracking and GPS sharing | Customer tracking and rider location sharing remain integrated, with shipment-scoped visibility and isolated location verification. |
| Delivery status updates | Seller readiness and rider transitions record shipment history, preserve independent sibling shipments and support customer receipt. |
| Delivery fee computation | Selected-item calculations, single- and multi-seller checkout, voucher allocation and centavo reconciliation passed. |
| Proof of delivery and COD | Genuine multipart upload, protected retrieval, private proof, and parent payment reconciliation passed locally. |
| Failed delivery and retry management | Failure history, scheduling validation and successful retry passed. |
| Delivery reports | Seller and logistics reports retain scoped merchandise, delivery and recorded COD metrics. |

The final main-login browser run verified customer to `/home`, seller to `/seller/dashboard`, logistics staff to `/logistics/dashboard`, rider to `/rider/dashboard`, and administrator to `/admin/dashboard`. Logistics staff created a rider through Personnel Management. The new rider used the main login successfully. Public signup rejected both privileged roles. The final UI2.5B run passed 34/34, PHP syntax passed 29/29, frontend lint had zero errors and 32 warnings, and the offline build passed with the existing large-chunk warning. UI2.6 reviewed the accepted results without rerunning runtime tests.

The exact 71 staged paths match the 69 approved checkpoint paths plus the two upstream inventory reconciliation paths. The three unstaged compatibility corrections are `backend-php/DatabaseConnectionConfig.php`, `backend-php/Seller/inventory_Service.php`, and `backend-php/Seller/seller_inventory.php`. This tracker is the fourth unstaged path. There are zero untracked paths and no unmerged entries. The original `mithi` fingerprint matched at `1770734`, including its tracker update and held files. The previous integration worktree remains clean at the 69-file checkpoint `a6f421a27e0634642fa61f6640eabc030553731d`.

Sparse checkout excludes both tracked backend environment paths. The root local marker remains ignored and unstaged. Source inspection confirmed the dedicated-test identity and grant checks, loopback test connector, checkout gate, and local API proxy requirement. Accepted UI2.5B read-only evidence matched all 15 historical development table counts and SHA-256 digests plus Maria's separate wallet digest. Development Delivery 9 remains ready and development assignments remain zero. Accepted isolated Deliveries 33, 34, 49 and 51, their histories and proof records matched the scoped cleanup checks. No additional database inspection or application change was needed in UI2.6.

### Outstanding limitations

- Administrator-side logistics staff provisioning is missing and requires coordination with the administrator module owner. Existing rider registration is accepted.
- Seller product management and onboarding passed through authenticated HTTP. A fresh browser walkthrough is outstanding. Dedicated portal login screens, transport fault injection, and rider report rendering retain their existing verification limitations.
- Migration DDL replay remains **NOT FULLY VERIFIED**. Hosted authentication and deployment safeguards are pending group-owner decisions and verification, including dedicated signing keys, token storage, lifetime and revocation, failed logout, cookie-blocked CSRF, hosted TLS, environment credential remediation and approved API and asset origins.
- Hosted private proof storage needs deployment provisioning and access verification. Webhook replay protection remains open. External dispatch and SMS remain disabled.
- Independent shipment cancellation and concurrent checkout remain outside verified coverage. Physical-device GPS and hosted map tiles remain unverified.
- Existing frontend lint and build warnings, historical baseline limitations predating the saved development digests, and prior manual browser network limitations remain recorded.

Local development acceptance is complete. Production readiness remains pending. No commit, merge, push, migration, hosted access, deployment, or Phase 10 work was performed.

## Logistics staff and rider typography

Applied Mithi typography exclusively to the logistics staff and rider portal roots in the active v2 worktree. Sidebar brand text uses Montserrat Alternates 800 and primary headings use Montserrat Alternates 700. Section headings use Montserrat 700 and 600. Inter covers body and controls at 400, medium labels, navigation and supporting text at 400-500, and buttons and action links at 600. The existing logo artwork, colors, layout, components, and workflow behavior were preserved. The customer, seller, and administrator modules retain their existing styling.

Reused the same official font families named by the shared Mithi stylesheet. The repository had no local font files, so eight official Google Fonts Latin and Latin Extended WOFF2 subsets were bundled under src/delivery-portal/fonts. The three SIL Open Font License notices are in public/portal-font-licenses and accompany the production build output. Portal-only font aliases prevent the new font files from changing typography in other modules.

Isolated Chrome with mocked API data passed all 26 staff and rider route/viewport checks at 1440x950 and 375x812, plus two administrator scope checks. Chrome reported that actual glyphs used the three custom font families while external font requests were blocked. All eight local font files loaded, including the Latin Extended subsets. Checked login and alert text, sidebar, dashboards, tables, cards, shipment details, forms and buttons. Reviewed screenshots for spacing, text wrapping, alignment and readability. No page-wide horizontal overflow was detected. Wide tables retain their existing internal scroll. Browser-native confirmations and picker popups remain platform-rendered. Physical-device rendering was not tested.

Frontend lint returned zero errors and 32 existing warnings, with zero portal warnings. The offline production build passed with the existing large-chunk warning and emitted all eight fonts and three license notices. The 71 staged paths were preserved. No backend, API, database, or other module styling changed. Phase 11 submission preparation remains paused pending approval.

## System-wide typography standardization

Localized the three official families in src/typography.css and shared them across customer, seller, administrator, shared navigation and forms, and the previously accepted logistics staff and rider portals. The existing eight WOFF2 files and three license notices were reused byte-for-byte. The shared HTML entry no longer requests Google Fonts. Legacy typography declarations were reconciled in shared and seller styles and in customer views that applied hard-coded inline font families. Heading sizes, layouts, colors, application behavior, backend, and database records were preserved.

Wordmarks use Montserrat Alternates at 700-800, H1 uses Montserrat Alternates 700, H2 uses Montserrat 700, H3 uses Montserrat 600, and body and controls use Inter 400-500 with Inter 600 for buttons and equivalent links. The visual check caught two seller outline actions still using 500. The central action typography rule was corrected and retested.

The offline Vite production build and an isolated loopback preview passed. Chrome verified actual glyph rendering from all three custom families for each of the five roles with external network requests blocked and API responses mocked. All eight production font files loaded, including the Latin Extended subsets, and all three license notices were present. The production font URLs are same-origin asset paths. There are no filesystem or hardcoded localhost font URLs. All 48 view and viewport combinations passed at 1440x950 and 375x812, including main and seller sign-in and registration views. No clipped text or page-wide horizontal overflow was detected in the tested views. Existing internal table and navigation scrolling remains. Browser-native form popups retain platform rendering. The blocked legacy Font Awesome CDN stylesheet leaves its existing external icon glyphs unavailable in the isolated preview. Their implementation and loading configuration were unchanged.

Frontend lint returned zero errors and 32 existing warnings. The build retains the existing large-chunk warning. All 71 staged checkpoint paths and the three backend compatibility corrections remain preserved. No commits, deployments, or database access occurred. Phase 11 submission preparation remains paused pending approval.

## Proposed Phase 11 submission manifest addition

- Include [MODULE_5_TESTING_README.md](MODULE_5_TESTING_README.md) for the group leader. It documents isolated setup, secure local credentials, fixture accounts, and the end-to-end Module 5 workflow.
- A fresh checkout still needs a reviewed portable schema initializer and fixture seeder. The guide provides manual account provisioning steps for an initialized test schema. No provisioning script or database change is included. Phase 11 remains paused.
