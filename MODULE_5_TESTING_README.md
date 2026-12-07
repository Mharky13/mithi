# Module 5 local testing guide

Use the accepted `mithi-integration-v2` source for a local test. The steps below assume a fresh, disposable MariaDB installation on the same computer as PHP.

## 1. Install the prerequisites

- Git, Node.js 22.12 or later, and npm. The locked Vite version also supports Node.js 20.19 or later in the 20.x line.
- PHP 8.3 on your PATH, with `pdo_mysql`, `mbstring`, and `fileinfo` enabled.
- Local MariaDB reachable at `127.0.0.1:3306`. Local acceptance used MariaDB 10.4.32.
- A browser and a private writable directory for delivery proof uploads. Keep it outside the repository and web root.

From the repository root, install the locked frontend dependencies.

```sh
npm ci
```

## 2. Prepare the isolated database

1. In your local database administration client, create a disposable `mithi_integration_test` schema. Load a **reviewed, row-free baseline matching the current application schema**, including the Module 5 tables. The repository does not yet contain a clean bootstrap for that schema.
2. Review [001_delivery_logistics.sql](database/migrations/001_delivery_logistics.sql) and [002_multi_seller_shipments.sql](database/migrations/002_multi_seller_shipments.sql) in that order. Both contain `USE mithi_dev`. The older [e-commerce schema](config/e-commerce.sql) uses different table and column names. Do not import it as the current baseline or execute the migrations as written. If using a baseline that already includes the logistics tables and constraints, review them without replaying the migrations. Fresh DDL replay remains **not fully verified**.
3. Create a dedicated local account named `mithi_integration_runner` at `127.0.0.1`. Generate a fresh 64-character lowercase hexadecimal runner password, equivalent to 32 cryptographically random bytes. Grant only `SELECT`, `INSERT`, `UPDATE`, `DELETE`, `CREATE`, and `TRIGGER` on the **literal** `mithi_integration_test` schema. Escape the underscores when using a MariaDB database grant pattern. Use no grant option, roles, or additional application-schema privileges.
4. Confirm that a fresh runner connection resolves to `mithi_integration_runner@127.0.0.1` and `mithi_integration_test`. Verify it cannot select `mithi_dev`, the default `test` schema, or any unrelated application schema. If access is broader, stop and review the grants before starting PHP.

**Setup prerequisite:** The previous fixture database was initialized from reviewed local table definitions and seeded with test-specific data. The old seed script is machine-local, targets development data, and is excluded. This repository still needs a reviewed, portable schema and fixture provisioning procedure for a fresh checkout. The manual account steps below apply once the current schema has been initialized. Do not import existing users or business records.

## 3. Start the application

### PHP backend

Set these values only in the backend terminal. Replace the placeholder paths and use your password manager to supply the runner password at runtime. This mode provides the fixed database host, port, schema, and account. Leave conflicting `DB_*`, `DATABASE_URL`, and `MITHI_MULTI_SELLER_SHIPMENTS` overrides unset. You do not need a repository `.env.local` for this mode.

| Variable | Example or source |
| --- | --- |
| `MITHI_DB_MODE` | `integration-test` |
| `MITHI_INTEGRATION_HTTP` | `127.0.0.1:8002` |
| `MITHI_INTEGRATION_DB_PASSWORD` | The locally generated 64-character runner secret from your password manager |
| `MITHI_DELIVERY_PROOF_DIR` | An existing absolute path to your private proof directory |

PowerShell example, from the repository root. Paste the **runner** secret when prompted. The prompt masks it.

```powershell
$env:MITHI_DB_MODE = 'integration-test'
$env:MITHI_INTEGRATION_HTTP = '127.0.0.1:8002'
$env:MITHI_DELIVERY_PROOF_DIR = (Resolve-Path 'path-to-private-proof-folder').Path
$runnerSecret = Read-Host 'Local database runner password' -AsSecureString
try {
  $env:MITHI_INTEGRATION_DB_PASSWORD = [System.Net.NetworkCredential]::new('', $runnerSecret).Password
  php -S 127.0.0.1:8002 -t backend-php backend-php/router.local.php
} finally {
  Remove-Item Env:MITHI_INTEGRATION_DB_PASSWORD -ErrorAction SilentlyContinue
  $runnerSecret.Dispose()
}
```

On Bash, set the same nonsecret variables with `export`, read the secret using `read -rsp 'Local database runner password: ' MITHI_INTEGRATION_DB_PASSWORD`, and export it for the PHP command above. Unset it after stopping PHP. Never put either password in command-line arguments or committed configuration. The test HTTP guard supports loopback backend ports **8001 and 8002**. Keep the PHP bind address, runtime setting and frontend proxy in agreement.

### Frontend

Start Vite in a **separate terminal** with no backend credentials. The default npm development command proxies to port 8000. Use the following override for the isolated backend on 8002. Paste into PowerShell from the repository root. In Bash, pass the same JavaScript body to `node --input-type=module` using a quoted heredoc.

```powershell
@'
import react from "@vitejs/plugin-react";
import { createServer } from "vite";

const server = await createServer({
  configFile: false,
  envDir: false,
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5176,
    strictPort: true,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8002",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
});
await server.listen();
server.printUrls();
'@ | node --input-type=module
```

Open `http://127.0.0.1:5176/login`. If the frontend port is occupied, choose a free loopback port and use the printed URL. The routes are relative to the frontend. Keep `VITE_API_URL` unset for local Vite development so requests use the local `/api` proxy. A read-only check is to open `/api/product_listing.php?per_page=1` on the frontend origin and confirm that it returns successful JSON.

## 4. Provision the fictional accounts

| Role | Email |
| --- | --- |
| Logistics staff | [logistics_staff-5@example.test](mailto:logistics_staff-5@example.test) |
| Delivery rider | [rider-6@example.test](mailto:rider-6@example.test) |
| Customer 1 | [customer-1@example.test](mailto:customer-1@example.test) |
| Customer 2 | [customer-2@example.test](mailto:customer-2@example.test) |
| Seller 1 | [seller-3@example.test](mailto:seller-3@example.test) |
| Seller 2 | [seller-4@example.test](mailto:seller-4@example.test) |

1. Choose a strong, unique **application** test password in your password manager. Use that password for these disposable accounts, or store one password per account. Retrieve the password from your own password manager at sign-in. Keep it separate from the database runner secret.
2. Register both customers through `/login?mode=signup`. Register both sellers through `/seller/signup`, then finish shop onboarding and enter valid fictional pickup addresses. Add active test products with positive stock and a photo. Before checkout, ensure the isolated schema has a usable category and a shipping rate for the chosen pickup and destination.
3. Have the local database owner provision the first active `logistics_staff` account in the initialized fixture schema. Use the current `users` fields for first name, last name, email, `password_hash`, role and status. Generate the hash with PHP `password_hash(..., PASSWORD_DEFAULT)` from a privately entered application password. Write only the hash to the test database. Administrator-side logistics staff provisioning is a pending cross-module dependency. Public signup cannot create privileged roles.
4. Sign in as logistics staff and register `rider-6@example.test` from **Personnel**, using a valid fictional Philippine mobile number and the chosen application password. Sign in as the rider and set availability to **Available** before assigning deliveries.

The manual procedure creates the named accounts through the available workflows after schema setup. A one-command bootstrap still requires approval for a portable, reviewed schema initializer and fixture seeder. Neither has been added in this submission.

## 5. Sign in and test

All six accounts can use **`/login`**. After successful sign-in, the application selects the page for that account's role.

| Role | Landing route |
| --- | --- |
| Customer | `/home` |
| Seller | `/seller/dashboard` |
| Logistics staff | `/logistics/dashboard` |
| Delivery rider | `/rider/dashboard` |
| Administrator | `/admin/dashboard` |

The six-account set has no administrator fixture. The administrator route requires an authorized administrator account.

1. Sign in as a customer and place a COD order using a fictional delivery address covered by your test shipping rate.
2. Sign in as the seller. Open the shipment and mark it **Ready for pickup**.
3. Sign in as logistics staff.
4. Register a fictional rider in **Personnel**, or use the existing rider created above.
5. Assign the shipment to an available rider in **Assignments**.
6. Sign in as the rider and accept the assignment.
7. Confirm pickup, then mark the shipment **Out for delivery**.
8. Submit proof using a synthetic photo and confirm the collected COD amount.
9. Sign in as the customer, open the delivered shipment, and confirm receipt.
10. Sign in as logistics staff and review **Reports** and the shipment history.

## 6. Testing and deployment boundaries

- Keep these accounts and all fixture data local. Never seed them into a production database. Use separate browser profiles for simultaneous roles because loopback cookies can be shared across ports.
- Local acceptance passed. The group leader owns hosted deployment and its approvals. Outstanding items include reviewed migration replay, hosted authentication and signing-key configuration, deployment isolation, protected proof storage, and webhook replay protection. See [MODULE_5_PROGRESS.md](MODULE_5_PROGRESS.md) for the full list.
