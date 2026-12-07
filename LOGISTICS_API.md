# Logistics and rider API

Use `/api/logistics.php` through the frontend proxy. Authenticate with the existing `POST /api/login.php` application login. The shared API client retains session cookies and existing Bearer behavior. Staff routes require an active `admin` or `logistics_staff` account. Rider routes require an active rider account and active personnel record.

Send `action` and parameters in the GET query or POST body. All POST requests require a cookie-backed session and the `X-CSRF-Token` from `GET ?action=csrf`. The client helpers obtain it before mutations. JSON mutations use `application/json`. Completion uses `multipart/form-data` with a browser-generated boundary. Successful JSON responses contain `success: true` and `data`. Errors contain `success: false`, `message`, and `data: null`, with HTTP 400, 401, 403, 404, 409, 413, 415, or 422 for client errors. Registration returns 201. Unexpected server errors are generic.

## Staff

| Method | Action | Parameters | Data |
|---|---|---|---|
| GET | `dashboard` | Optional `from`, `to`, `status` | Shipment status and assignment counts, success percentage, shipping fees, recorded COD |
| GET | `reports` | Dashboard filters | `summary` and `personnel` attempt metrics |
| GET | `shipments` | Dashboard filters, `q` (tracking or order substring), `page`, `limit` | `{items,total,page,limit}` |
| GET | `shipment` | `delivery_id` | Shipment, destination, location, and assigned merchandise |
| GET | `ready_shipments` | None | Independent shipments ready and awaiting assignment |
| GET | `available_riders` | None | Eligible currently available riders |
| GET | `personnel` | Optional `search`, `availability`, `employment_status`, `vehicle_type` | Personnel records |
| GET | `personnel_detail` | `rider_id` | Personnel record |
| GET | `attempts` | Dashboard filters, optional `delivery_id`, `failed_only=1`, `page`, `limit` | `{items,total,page,limit}` |
| POST | `register` | `first_name`, `last_name`, `email`, `password`, `phone`, `vehicle_type`; `plate_number` for motor vehicles | New personnel summary |
| POST | `update_personnel` | `rider_id` and changed profile/vehicle fields | Updated summary |
| POST | `employment` | `rider_id`, `employment_status` | Updated status |
| POST | `assign` | `delivery_id`, `rider_id` | Assignment ID and status |
| POST | `cancel_assignment` | `assignment_id`, optional `remarks` | Ended assignment |
| POST | `reassign` | `assignment_id`, replacement `rider_id`, optional `remarks` | New assignment |
| POST | `schedule_retry` | `delivery_id`, future UTC `retry_at` (YYYY-MM-DD HH:mm:ss) | Updated retry date |
| POST | `retry` | `delivery_id` | Shipment returned to pickup queue when due |

Report dates are inclusive UTC calendar dates and scope shipments by creation date, including legacy order creation date when the shipment date is missing. Status filtering uses the current shipment status. Delivery success percentage divides delivered shipments by delivered plus currently failed shipments, and returns null for an empty denominator. Rider performance uses attempt rows for filtered shipments. Unassigned counts independent preparing, ready, or failed shipments without an active reservation. Fee totals use persisted shipment fees and exclude missing legacy fees. Recorded COD totals use proof-backed successful COD shipments. They do not measure remitted cash, payouts, or financial settlement.

## Rider

| Method | Action | Parameters | Data |
|---|---|---|---|
| GET | `rider_profile` | None | Own account and personnel information |
| GET | `rider_shipments` | None | Own assignment and shipment list |
| GET | `rider_attempts` | None | Own lifetime completed and failed attempt counts and up to 200 latest attempts |
| POST | `availability` | `availability` (available or offline) | Own availability |
| POST | `accept`, `reject` | `assignment_id`; optional `remarks` for rejection | Assignment and resulting status |
| POST | `pickup`, `out_for_delivery` | `delivery_id` | Shipment and parent statuses |
| POST | `location` | `delivery_id`, `latitude`, `longitude` | Updated shipment ID |
| POST | `complete` | Multipart `delivery_id`, `recipient`, `photo`, integer `collected_centavos`, optional `remarks` | Shipment and parent statuses |
| POST | `fail` | `delivery_id`, `reason`, optional `remarks`, optional future UTC `retry_at` | Failed shipment status |

Failure reasons are `recipient_unavailable`, `incorrect_address`, `recipient_refused`, `payment_unavailable`, `weather_condition`, `vehicle_problem`, and `other`. Proof photos support JPEG, PNG and WebP, up to 5 MB and 6000 × 6000 pixels, subject to PHP upload limits. A rider cannot record another rider's proof or collect an amount different from the shipment COD.

## Shared role-scoped reads

| Method | Action | Parameters | Data |
|---|---|---|---|
| GET | `csrf` | Cookie-backed session | `csrf_token` |
| GET | `history` | `delivery_id` | Assignment, status, and attempt history. Rider assignment and attempt rows are limited to that rider. |
| GET | `proof` | `delivery_id` | Proof metadata, including recipient, delivering rider, delivery time and remarks |
| GET | `proof_photo` | `delivery_id` | Authorized binary attachment with no-store and nosniff. Staff can access eligible proof records. Riders can access their own proofs. |

Use `logisticsApi` and `riderApi` in `src/api/auth.js`. `proofPhoto()` returns a Blob. Use a short-lived object URL in the interface and revoke it when finished. No public file path is returned. Configure a private, writable, out-of-web-root directory with `MITHI_DELIVERY_PROOF_DIR` outside the Windows integration fixture runtime.

The existing customer tracking and receipt endpoint remains separate. Its ownership checks and shipment receipt confirmation are unchanged.
