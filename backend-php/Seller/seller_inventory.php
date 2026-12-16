<?php
declare(strict_types=1);

require_once __DIR__ . '/../database.php';
require_once __DIR__ . '/../Auth.php';
require_once __DIR__ . '/../OrderDeliveryUpdater.php';

final class SellerProductApi
{
    private const MAX_IMAGE_SIZE = 5242880;
    private const MAX_IMAGES = 5;

    private PDO $db;
    private int $userId;
    private string $role;
    private ?array $store;

    public function __construct()
    {
        $this->applyCorsHeaders();

        if (strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
            http_response_code(204);
            exit;
        }

        $sessions = new SessionManager();
        $sessions->start();
        $userId = filter_var($_SESSION['user_id'] ?? null, FILTER_VALIDATE_INT);
        if ($userId === false || $userId === null || $userId <= 0) {
            $this->fail(401, 'Please log in first.');
        }
        $this->userId = (int) $userId;
        $this->db = Database::connect();

        $user = $this->db->prepare(
            "SELECT role, status FROM users WHERE id = :id LIMIT 1"
        );
        $user->execute(['id' => $this->userId]);
        $account = $user->fetch();
        if ($account === false || strtolower((string) $account['status']) !== 'active') {
            $this->fail(403, 'An active seller account is required.');
        }
        $this->role = strtolower((string) $account['role']);
        if (!in_array($this->role, ['customer', 'seller'], true)) {
            $this->fail(403, 'An active seller account is required.');
        }

        $this->store = null;
        if ($this->role === 'seller') {
            $stmt = $this->db->prepare(
                "SELECT id, name, slug, description, region, logo_url, status FROM stores WHERE owner_id = :id ORDER BY id ASC LIMIT 1"
            );
            $stmt->execute(['id' => $this->userId]);
            $store = $stmt->fetch();
            $this->store = $store === false ? null : $store;
        }
    }

    private function applyCorsHeaders(): void
    {
        $origin = trim((string) ($_SERVER['HTTP_ORIGIN'] ?? ''));
        $allowedOrigins = [
            'https://mithi-app.onrender.com',
            'https://mithi-kgae.onrender.com',
            'http://localhost:5173',
            'http://127.0.0.1:5173',
        ];
        if ($origin !== '' && in_array($origin, $allowedOrigins, true)) {
            header('Access-Control-Allow-Origin: ' . $origin);
            header('Vary: Origin');
            header('Access-Control-Allow-Credentials: true');
            header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
            header('Access-Control-Allow-Headers: Content-Type, Authorization, X-CSRF-Token');
        }
    }

    private function fail(int $status, string $message): never
    {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode(['success' => false, 'message' => $message]);
        exit;
    }

    private function requireSeller(): void
    {
        if ($this->role !== 'seller') {
            $this->fail(403, 'An active seller account is required.');
        }
    }

    private function ok(array $data, int $status = 200): never
    {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        echo json_encode(['success' => true, 'data' => $data]);
        exit;
    }

    private function input(): array
    {
        $type = strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0]));
        if ($type === 'application/json') {
            $body = json_decode(file_get_contents('php://input') ?: '', true);
            if (!is_array($body)) {
                $this->fail(400, 'Malformed JSON request.');
            }
            return $body;
        }
        return $_POST;
    }

    private function nextId(string $table): int
    {
        $stmt = $this->db->query("SELECT COALESCE(MAX(id), 0) + 1 FROM `{$table}`");
        return (int) ($stmt->fetchColumn() ?: 1);
    }

    private function ownProduct(int $productId): array
    {
        $this->requireStore();
        $stmt = $this->db->prepare(
            'SELECT * FROM products WHERE id = :id AND store_id = :store_id LIMIT 1'
        );
        $stmt->execute(['id' => $productId, 'store_id' => (int) $this->store['id']]);
        $product = $stmt->fetch();
        if ($product === false) {
            $this->fail(404, 'Product not found.');
        }
        return $product;
    }

    private function slugFor(string $name): string
    {
        $base = strtolower(trim(preg_replace('/[^A-Za-z0-9]+/', '-', $name) ?? '', '-'));
        if ($base === '') {
            $base = 'product';
        }
        $base = substr($base, 0, 150);
        for ($i = 0; $i < 5; $i++) {
            $slug = $base . '-' . substr(bin2hex(random_bytes(3)), 0, 6);
            $check = $this->db->prepare('SELECT 1 FROM products WHERE slug = :slug LIMIT 1');
            $check->execute(['slug' => $slug]);
            if ($check->fetchColumn() === false) {
                return $slug;
            }
        }
        return $base . '-' . bin2hex(random_bytes(6));
    }

    /**
     * Normalizes single-file or multi-file $_FILES entries into a list of file arrays.
     *
     * @return array<int, array{name: string, type: string, tmp_name: string, error: int, size: int}>
     */
    private function normalizeFiles(mixed $rawFiles): array
    {
        if (!is_array($rawFiles) || !isset($rawFiles['name'])) {
            return [];
        }
        if (!is_array($rawFiles['name'])) {
            return [[
                'name' => (string) ($rawFiles['name'] ?? ''),
                'type' => (string) ($rawFiles['type'] ?? ''),
                'tmp_name' => (string) ($rawFiles['tmp_name'] ?? ''),
                'error' => (int) ($rawFiles['error'] ?? UPLOAD_ERR_NO_FILE),
                'size' => (int) ($rawFiles['size'] ?? 0),
            ]];
        }

        $items = [];
        $count = count($rawFiles['name']);
        for ($i = 0; $i < $count; $i++) {
            $items[] = [
                'name' => (string) ($rawFiles['name'][$i] ?? ''),
                'type' => (string) ($rawFiles['type'][$i] ?? ''),
                'tmp_name' => (string) ($rawFiles['tmp_name'][$i] ?? ''),
                'error' => (int) ($rawFiles['error'][$i] ?? UPLOAD_ERR_NO_FILE),
                'size' => (int) ($rawFiles['size'][$i] ?? 0),
            ];
        }
        return $items;
    }

    private function uploadToCloudinary(string $tmpPath, string $mimeType, string $originalName, string $folder): string
    {
        if (!function_exists('curl_init')) {
            $this->fail(500, 'PHP cURL extension is required for image uploads.');
        }

        $cloudName = trim((string) (getenv('CLOUDINARY_CLOUD_NAME') ?: ''));
        $apiKey    = trim((string) (getenv('CLOUDINARY_API_KEY') ?: ''));
        $apiSecret = trim((string) (getenv('CLOUDINARY_API_SECRET') ?: ''));

        if ($cloudName === '' || $apiKey === '' || $apiSecret === '') {
            $this->fail(500, 'Image storage is not configured on the server.');
        }

        $timestamp = time();
        $signature = sha1("folder={$folder}&timestamp={$timestamp}{$apiSecret}");

        $ch = curl_init("https://api.cloudinary.com/v1_1/{$cloudName}/image/upload");
        curl_setopt_array($ch, [
            CURLOPT_POST           => true,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POSTFIELDS     => [
                'file'      => new CURLFile($tmpPath, $mimeType, $originalName !== '' ? $originalName : 'upload.jpg'),
                'api_key'   => $apiKey,
                'timestamp' => $timestamp,
                'folder'    => $folder,
                'signature' => $signature,
            ],
        ]);

        $raw = curl_exec($ch);
        $httpCode = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $curlError = curl_error($ch);
        curl_close($ch);

        if ($raw === false || $curlError !== '') {
            error_log('Cloudinary cURL error: ' . $curlError);
            $this->fail(502, 'Could not connect to image storage.');
        }

        $decoded = json_decode($raw, true);
        if ($httpCode < 200 || $httpCode >= 300 || !is_array($decoded) || empty($decoded['secure_url'])) {
            error_log('Cloudinary upload failed (' . $httpCode . '): ' . $raw);
            $this->fail(502, 'Could not upload the image.');
        }

        return (string) $decoded['secure_url'];
    }

    private function saveImages(int $productId, int $sortStart = 0): int
    {
        $files = $this->normalizeFiles($_FILES['images'] ?? null);
        if ($files === []) {
            return 0;
        }

        $allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
        $finfo = new finfo(FILEINFO_MIME_TYPE);
        $saved = 0;

        foreach ($files as $file) {
            if ($file['error'] === UPLOAD_ERR_NO_FILE) {
                continue;
            }
            if ($file['error'] !== UPLOAD_ERR_OK || $file['size'] > self::MAX_IMAGE_SIZE) {
                $this->fail(422, 'Each image must be 5 MB or smaller.');
            }
            $tmp = $file['tmp_name'];
            $mime = is_uploaded_file($tmp) ? (string) $finfo->file($tmp) : '';
            if (!in_array($mime, $allowedMimes, true) || @getimagesize($tmp) === false) {
                $this->fail(422, 'Images must be JPEG, PNG, or WebP.');
            }

            $secureUrl = $this->uploadToCloudinary($tmp, $mime, $file['name'], 'mithi/products');

            $this->db->prepare(
                'INSERT INTO product_images (id, product_id, url, image_url, alt, sort_order)
                 VALUES (:id, :p, :u, :iu, :a, :s)'
            )->execute([
                'id' => $this->nextId('product_images'),
                'p'  => $productId,
                'u'  => $secureUrl,
                'iu' => $secureUrl,
                'a'  => null,
                's'  => $sortStart + $saved,
            ]);
            $saved++;
        }

        $total = $this->db->prepare('SELECT COUNT(*) FROM product_images WHERE product_id = :p');
        $total->execute(['p' => $productId]);
        if ((int) $total->fetchColumn() > self::MAX_IMAGES) {
            $this->fail(422, 'A product can have at most 5 images.');
        }
        return $saved;
    }

    private function requireStore(): array
    {
        if ($this->store === null) {
            $this->fail(409, 'Set up your store before continuing.');
        }
        return $this->store;
    }

    private function ensureCouponScope(): void
    {
        try {
            Database::ensureCouponStoreScope($this->db);
        } catch (Throwable) {
            $this->fail(503, 'The voucher database update is not available yet. Please try again later.');
        }
    }

    private function notifyMarketingStaffOfShopVoucher(array $store, string $code): void
    {
        $storeName = mb_substr(trim((string) ($store['name'] ?? '')), 0, 120);
        if ($storeName === '') {
            return;
        }

        $actorColumn = $this->db->query("SHOW COLUMNS FROM notifications LIKE 'actor_name'")->fetch() !== false;
        $title = 'New shop voucher created';
        $message = 'Voucher ' . $code . ' from ' . $storeName . ' is now available.';
        if ($actorColumn) {
            $stmt = $this->db->prepare(
                "INSERT INTO notifications (user_id,title,message,kind,actor_name)
                 SELECT id,:title,:message,'marketing',:actor_name
                 FROM users WHERE role='marketing' AND status='active'"
            );
            $stmt->execute(['title' => $title, 'message' => $message, 'actor_name' => $storeName]);
            return;
        }

        $stmt = $this->db->prepare(
            "INSERT INTO notifications (user_id,title,message,kind)
             SELECT id,:title,:message,'marketing'
             FROM users WHERE role='marketing' AND status='active'"
        );
        $stmt->execute(['title' => $title, 'message' => $message]);
    }

    private function sellerCoupons(): never
    {
        $store = $this->requireStore();
        $this->ensureCouponScope();

        $stmt = $this->db->prepare(
            'SELECT id, store_id, code, type, value, min_subtotal, starts_at, ends_at,
                    usage_limit, used_count, is_active
             FROM coupons
             WHERE store_id = :store_id
             ORDER BY id DESC'
        );
        $stmt->execute(['store_id' => (int) $store['id']]);
        $rows = $stmt->fetchAll();
        $now = new DateTimeImmutable('now', new DateTimeZone('Asia/Manila'));

        foreach ($rows as &$row) {
            $startsAt = new DateTimeImmutable((string) $row['starts_at'], new DateTimeZone('Asia/Manila'));
            $endsAt = new DateTimeImmutable((string) $row['ends_at'], new DateTimeZone('Asia/Manila'));
            if ($endsAt < $now) {
                $status = 'ended';
            } elseif ($row['usage_limit'] !== null && (int) $row['used_count'] >= (int) $row['usage_limit']) {
                $status = 'used_up';
            } elseif ((int) $row['is_active'] !== 1) {
                $status = 'paused';
            } elseif ($startsAt > $now) {
                $status = 'scheduled';
            } else {
                $status = 'active';
            }
            $row['id'] = (int) $row['id'];
            $row['store_id'] = (int) $row['store_id'];
            $row['value'] = (float) $row['value'];
            $row['min_subtotal'] = (float) $row['min_subtotal'];
            $row['used_count'] = (int) $row['used_count'];
            $row['usage_limit'] = $row['usage_limit'] === null ? null : (int) $row['usage_limit'];
            $row['is_active'] = (int) $row['is_active'];
            $row['store_name'] = (string) $store['name'];
            $row['status'] = $status;
        }
        unset($row);

        $this->ok(['store' => $store, 'coupons' => $rows]);
    }

    private function createCoupon(array $input): never
    {
        $store = $this->requireStore();
        $this->ensureCouponScope();

        $code = strtoupper(trim((string) ($input['code'] ?? '')));
        if (!preg_match('/^[A-Z0-9][A-Z0-9_-]{2,39}$/', $code)) {
            $this->fail(422, 'Voucher codes must be 3–40 characters using letters, numbers, hyphens, or underscores.');
        }

        $type = strtolower(trim((string) ($input['type'] ?? '')));
        if (!in_array($type, ['percent', 'fixed'], true)) {
            $this->fail(422, 'Choose a percentage or fixed amount discount.');
        }
        $value = filter_var($input['value'] ?? null, FILTER_VALIDATE_FLOAT);
        if ($value === false || !is_finite((float) $value) || round((float) $value, 2) <= 0 || (float) $value > 99999999.99
            || ($type === 'percent' && (float) $value > 100)) {
            $this->fail(422, $type === 'percent' ? 'Percentage discounts must be greater than 0 and no more than 100.' : 'Enter a fixed discount greater than 0.');
        }

        $minSubtotal = filter_var($input['min_subtotal'] ?? 0, FILTER_VALIDATE_FLOAT);
        if ($minSubtotal === false || !is_finite((float) $minSubtotal) || (float) $minSubtotal < 0 || (float) $minSubtotal > 99999999.99) {
            $this->fail(422, 'Minimum spend must be a valid amount of ₱0 or more.');
        }

        $timezone = new DateTimeZone('Asia/Manila');
        $startDate = trim((string) ($input['start_date'] ?? ''));
        $endDate = trim((string) ($input['end_date'] ?? ''));
        $start = DateTimeImmutable::createFromFormat('!Y-m-d', $startDate, $timezone);
        $end = DateTimeImmutable::createFromFormat('!Y-m-d', $endDate, $timezone);
        if (!$start || !$end || $start->format('Y-m-d') !== $startDate || $end->format('Y-m-d') !== $endDate) {
            $this->fail(422, 'Choose valid start and end dates.');
        }
        $startsAt = $start->setTime(0, 0, 0);
        $endsAt = $end->setTime(23, 59, 59);
        if ($endsAt <= $startsAt) {
            $this->fail(422, 'The end date must be on or after the start date.');
        }

        $usageLimitRaw = trim((string) ($input['usage_limit'] ?? ''));
        $usageLimit = null;
        if ($usageLimitRaw !== '') {
            $usageLimit = filter_var($usageLimitRaw, FILTER_VALIDATE_INT);
            if ($usageLimit === false || $usageLimit < 1 || $usageLimit > 1000000000) {
                $this->fail(422, 'Usage limit must be a whole number greater than 0.');
            }
        }

        try {
            $this->db->beginTransaction();
            $existing = $this->db->prepare('SELECT id FROM coupons WHERE UPPER(code) = :code LIMIT 1 FOR UPDATE');
            $existing->execute(['code' => $code]);
            if ($existing->fetchColumn() !== false) {
                $this->db->rollBack();
                $this->fail(409, 'That voucher code is already in use. Choose another code.');
            }

            $couponId = $this->nextId('coupons');
            $insert = $this->db->prepare(
                'INSERT INTO coupons
                    (id, store_id, code, type, value, min_subtotal, starts_at, ends_at,
                     usage_limit, created_by, used_count, is_active)
                 VALUES
                    (:id, :store_id, :code, :type, :value, :min_subtotal, :starts_at, :ends_at,
                     :usage_limit, :created_by, 0, 1)'
            );
            $insert->execute([
                'id' => $couponId,
                'store_id' => (int) $store['id'],
                'code' => $code,
                'type' => $type,
                'value' => round((float) $value, 2),
                'min_subtotal' => round((float) $minSubtotal, 2),
                'starts_at' => $startsAt->format('Y-m-d H:i:s'),
                'ends_at' => $endsAt->format('Y-m-d H:i:s'),
                'usage_limit' => $usageLimit,
                'created_by' => $this->userId,
            ]);
            $this->notifyMarketingStaffOfShopVoucher($store, $code);
            $this->db->commit();
            $this->ok(['id' => $couponId, 'code' => $code, 'store_id' => (int) $store['id']]);
        } catch (PDOException $error) {
            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }
            if ((string) $error->getCode() === '23000') {
                $this->fail(409, 'That voucher code is already in use. Choose another code.');
            }
            error_log('Seller voucher creation failed: ' . $error->getMessage());
            $this->fail(500, 'Could not create the voucher. Please try again.');
        } catch (Throwable $error) {
            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }
            error_log('Seller voucher creation failed: ' . $error->getMessage());
            $this->fail(500, 'Could not create the voucher. Please try again.');
        }
    }

    private function setCouponActive(array $input): never
    {
        $store = $this->requireStore();
        $this->ensureCouponScope();
        $id = filter_var($input['id'] ?? null, FILTER_VALIDATE_INT);
        $isActive = filter_var($input['is_active'] ?? null, FILTER_VALIDATE_INT);
        if ($id === false || $id <= 0 || !in_array($isActive, [0, 1], true)) {
            $this->fail(422, 'Choose a valid voucher and status.');
        }

        $stmt = $this->db->prepare(
            'SELECT usage_limit, used_count, ends_at FROM coupons WHERE id = :id AND store_id = :store_id LIMIT 1'
        );
        $stmt->execute(['id' => $id, 'store_id' => (int) $store['id']]);
        $coupon = $stmt->fetch();
        if (!$coupon) {
            $this->fail(404, 'Voucher not found in your shop.');
        }
        if ($isActive === 1) {
            $now = new DateTimeImmutable('now', new DateTimeZone('Asia/Manila'));
            $endsAt = new DateTimeImmutable((string) $coupon['ends_at'], new DateTimeZone('Asia/Manila'));
            if ($endsAt < $now) {
                $this->fail(422, 'An ended voucher cannot be activated.');
            }
            if ($coupon['usage_limit'] !== null && (int) $coupon['used_count'] >= (int) $coupon['usage_limit']) {
                $this->fail(422, 'A voucher that has reached its usage limit cannot be activated.');
            }
        }

        $this->db->prepare(
            'UPDATE coupons SET is_active = :is_active WHERE id = :id AND store_id = :store_id'
        )->execute([
            'is_active' => $isActive,
            'id' => $id,
            'store_id' => (int) $store['id'],
        ]);
        $this->ok(['id' => $id, 'is_active' => $isActive]);
    }

    private function csrfKey(): string
    {
        $secret = getenv('APP_KEY')
            ?: getenv('CSRF_SECRET')
            ?: getenv('TIDB_PASSWORD')
            ?: getenv('DB_PASS')
            ?: 'mithi_fallback_secret_2026';
        return hash_hmac('sha256', 'mithi_seller_csrf_v1:' . $this->userId, $secret);
    }

    private function issueCsrfToken(): string
    {
        if (session_status() === PHP_SESSION_ACTIVE && !empty($_SESSION['csrf_token']) && is_string($_SESSION['csrf_token'])) {
            return $_SESSION['csrf_token'];
        }
        $token = $this->csrfKey();
        if (session_status() === PHP_SESSION_ACTIVE) {
            $_SESSION['csrf_token'] = $token;
        }
        return $token;
    }

    private function requireCsrf(array $input): void
    {
        $submitted = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? $input['csrf_token'] ?? '';
        if (!is_string($submitted) || $submitted === '') {
            $this->fail(403, 'Your session expired. Refresh the page and try again.');
        }

        $stored = (session_status() === PHP_SESSION_ACTIVE) ? ($_SESSION['csrf_token'] ?? '') : '';
        if (is_string($stored) && $stored !== '' && hash_equals($stored, $submitted)) {
            return;
        }

        if ($this->userId > 0 && hash_equals($this->csrfKey(), $submitted)) {
            return;
        }

        $this->fail(403, 'Your session expired. Refresh the page and try again.');
    }

    private function storePayload(): array
    {
        $user = $this->db->prepare('SELECT first_name, last_name, email, phone FROM users WHERE id = :id LIMIT 1');
        $user->execute(['id' => $this->userId]);
        $account = $user->fetch();
        $address = $this->db->prepare(
            "SELECT first_name, last_name, phone, region, province, city, barangay, postal_code, street
             FROM addresses WHERE user_id = :id AND label = 'Seller Pickup' ORDER BY id DESC LIMIT 1"
        );
        $address->execute(['id' => $this->userId]);
        return [
            'store' => $this->store,
            'user' => $account ?: null,
            'address' => $address->fetch() ?: null,
        ];
    }

    private function saveStoreLogo(): ?string
    {
        $file = $_FILES['logo'] ?? null;
        if ($file === null) {
            return null;
        }
        if (!is_array($file)) {
            $this->fail(422, 'Choose a valid shop logo image.');
        }
        $errorCode = (int) ($file['error'] ?? UPLOAD_ERR_NO_FILE);
        if ($errorCode === UPLOAD_ERR_NO_FILE) {
            return null;
        }
        if ($errorCode !== UPLOAD_ERR_OK) {
            $this->fail(422, 'Choose a valid shop logo image.');
        }
        if ((int) ($file['size'] ?? 0) > self::MAX_IMAGE_SIZE) {
            $this->fail(422, 'The shop logo must be 5 MB or smaller.');
        }

        $temporaryPath = (string) ($file['tmp_name'] ?? '');
        $mime = is_uploaded_file($temporaryPath)
            ? (string) (new finfo(FILEINFO_MIME_TYPE))->file($temporaryPath)
            : '';
        $allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
        if (!in_array($mime, $allowedMimes, true) || @getimagesize($temporaryPath) === false) {
            $this->fail(422, 'Shop logos must be JPEG, PNG, or WebP images.');
        }

        return $this->uploadToCloudinary(
            $temporaryPath,
            $mime,
            (string) ($file['name'] ?? 'logo.png'),
            'mithi/stores'
        );
    }

    private function saveStore(array $input): never
    {
        $name = $this->cleanText('store_name', 120, $input, true);
        $firstName = $this->cleanText('first_name', 100, $input, true);
        $lastName = $this->cleanText('last_name', 100, $input, true);
        $phone = AuthValidator::phone($input['phone'] ?? null);
        $region = $this->cleanText('region', 100, $input, true);
        $province = $this->cleanText('province', 100, $input, true);
        $city = $this->cleanText('city', 100, $input, true);
        $barangay = $this->cleanText('barangay', 100, $input, true);
        $postal = $this->cleanText('postal_code', 12, $input, true);
        $street = $this->cleanText('street', 255, $input, true);
        $description = $this->cleanText('description', 1000, $input);
        $storeStatus = strtolower(trim((string) ($input['store_status'] ?? 'active')));
        if (!in_array($storeStatus, ['active', 'inactive'], true)) {
            $this->fail(422, 'Choose a valid store status.');
        }
        if ($phone === null || !preg_match('/^\d{4,12}$/', $postal)) {
            $this->fail(422, 'Enter a valid Philippine mobile number and postal code.');
        }

        $slugBase = strtolower(trim(preg_replace('/[^A-Za-z0-9]+/', '-', $name) ?? '', '-'));
        $slug = substr($slugBase ?: 'seller-store', 0, 120) . '-' . bin2hex(random_bytes(4));
        $logoUrl = $this->saveStoreLogo();

        try {
            $this->db->beginTransaction();
            if ($this->store === null) {
                $storeId = $this->nextId('stores');
                $this->db->prepare(
                    "INSERT INTO stores (id, owner_id, name, slug, description, region, status)
                     VALUES (:id, :owner_id, :name, :slug, :description, :region, :status)"
                )->execute([
                    'id' => $storeId,
                    'owner_id' => $this->userId,
                    'name' => $name,
                    'slug' => $slug,
                    'description' => $description === '' ? null : $description,
                    'region' => $region,
                    'status' => $storeStatus,
                ]);
            } else {
                $storeId = (int) $this->store['id'];
                $this->db->prepare(
                    'UPDATE stores SET name = :name, description = :description, region = :region, status = :status WHERE id = :id AND owner_id = :owner_id'
                )->execute([
                    'name' => $name,
                    'description' => $description === '' ? null : $description,
                    'region' => $region,
                    'status' => $storeStatus,
                    'id' => $storeId,
                    'owner_id' => $this->userId,
                ]);
            }
            if ($logoUrl !== null) {
                $this->db->prepare(
                    'UPDATE stores SET logo_url = :logo_url WHERE id = :id AND owner_id = :owner_id'
                )->execute([
                    'logo_url' => $logoUrl,
                    'id' => $storeId,
                    'owner_id' => $this->userId,
                ]);
            }

            $this->db->prepare('UPDATE users SET first_name = :first_name, last_name = :last_name, phone = :phone WHERE id = :id')
                ->execute([
                    'first_name' => $firstName,
                    'last_name' => $lastName,
                    'phone' => $phone,
                    'id' => $this->userId,
                ]);

            $existingAddress = $this->db->prepare(
                "SELECT id FROM addresses WHERE user_id = :id AND label = 'Seller Pickup' ORDER BY id DESC LIMIT 1"
            );
            $existingAddress->execute(['id' => $this->userId]);
            $addressId = $existingAddress->fetchColumn();
            $addressData = [
                'first_name' => $firstName,
                'last_name' => $lastName,
                'phone' => $phone,
                'region' => $region,
                'province' => $province,
                'city' => $city,
                'barangay' => $barangay,
                'postal_code' => $postal,
                'street' => $street,
            ];
            if ($addressId === false) {
                $this->db->prepare(
                    "INSERT INTO addresses
                        (id, user_id, label, first_name, last_name, phone, region, province, city, barangay, postal_code, street, is_default)
                     VALUES
                        (:id, :user_id, 'Seller Pickup', :first_name, :last_name, :phone, :region, :province, :city, :barangay, :postal_code, :street, 0)"
                )->execute(['id' => $this->nextId('addresses'), 'user_id' => $this->userId] + $addressData);
            } else {
                $this->db->prepare(
                    "UPDATE addresses SET first_name = :first_name, last_name = :last_name, phone = :phone, region = :region,
                        province = :province, city = :city, barangay = :barangay, postal_code = :postal_code, street = :street
                     WHERE id = :id AND user_id = :user_id"
                )->execute($addressData + ['id' => (int) $addressId, 'user_id' => $this->userId]);
            }
            if ($this->role === 'customer') {
                $promote = $this->db->prepare(
                    "UPDATE users SET role = 'seller'
                     WHERE id = :id AND LOWER(role) = 'customer' AND LOWER(status) = 'active'"
                );
                $promote->execute(['id' => $this->userId]);
                if ($promote->rowCount() !== 1) {
                    throw new RuntimeException('The customer account could not be activated as a seller.');
                }
            }
            $this->db->commit();
        } catch (Throwable $error) {
            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }
            error_log('Seller store save failed: ' . $error->getMessage());
            $this->fail(500, 'Could not save your store details. Please try again.');
        }
        if ($this->role === 'customer') {
            $this->role = 'seller';
        }

        $stmt = $this->db->prepare(
            'SELECT id, name, slug, description, region, logo_url, status FROM stores WHERE owner_id = :id ORDER BY id ASC LIMIT 1'
        );
        $stmt->execute(['id' => $this->userId]);
        $this->store = $stmt->fetch() ?: null;
        $this->ok($this->storePayload());
    }

    private function sellerOrders(): never
    {
        $store = $this->requireStore();
        $query = $this->db->prepare("
            SELECT o.id, o.order_no, o.status, o.payment_status, o.total, o.created_at,
                   o.ship_name, o.ship_phone, o.ship_city, o.ship_province,
                   d.status AS delivery_status, d.carrier, d.tracking_no,
                   COUNT(oi.id) AS item_count, COALESCE(SUM(oi.subtotal), 0) AS seller_total
            FROM orders o
            INNER JOIN order_items oi ON oi.order_id = o.id
            INNER JOIN products p ON p.id = oi.product_id
            LEFT JOIN deliveries d ON d.order_id = o.id
            WHERE p.store_id = :store_id
            GROUP BY o.id, o.order_no, o.status, o.payment_status, o.total, o.created_at,
                     o.ship_name, o.ship_phone, o.ship_city, o.ship_province,
                     d.status, d.carrier, d.tracking_no
            ORDER BY o.created_at DESC, o.id DESC
            LIMIT 100
        ");
        $query->execute(['store_id' => (int) $store['id']]);
        $this->ok(['items' => array_map(static fn(array $row): array => [
            'id' => $row['order_no'],
            'date' => $row['created_at'],
            'buyer' => $row['ship_name'],
            'phone' => $row['ship_phone'],
            'destination' => trim(($row['ship_city'] ?? '') . ', ' . ($row['ship_province'] ?? ''), ', '),
            'items' => (int) $row['item_count'],
            'total' => (float) $row['seller_total'],
            'payment_status' => $row['payment_status'],
            'status' => $row['status'],
            'delivery_status' => $row['delivery_status'] ?? null,
            'carrier' => $row['carrier'] ?? '',
            'tracking_no' => $row['tracking_no'] ?? '',
        ], $query->fetchAll())]);
    }

    private function sellerReports(): never
    {
        $store = $this->requireStore();
        Database::ensureProfileImage($this->db);
        $query = $this->db->prepare("
            SELECT
                (SELECT COUNT(*) FROM products p
                 WHERE p.store_id = :products_store AND p.status <> 'inactive') AS product_count,
                (SELECT COALESCE(SUM(i.quantity), 0) FROM inventory i
                 INNER JOIN products p ON p.id = i.product_id
                 WHERE p.store_id = :inventory_store AND p.status <> 'inactive') AS stock_count,
                (SELECT COUNT(DISTINCT o.id) FROM orders o
                 INNER JOIN order_items oi ON oi.order_id = o.id
                 INNER JOIN products p ON p.id = oi.product_id
                 WHERE p.store_id = :orders_store AND o.status <> 'cancelled') AS order_count,
                (SELECT COALESCE(SUM(oi.subtotal), 0) FROM orders o
                 INNER JOIN order_items oi ON oi.order_id = o.id
                 INNER JOIN products p ON p.id = oi.product_id
                 WHERE p.store_id = :sales_store AND o.status = 'delivered') AS sales_total
        ");
        $storeId = (int) $store['id'];
        $query->execute([
            'products_store' => $storeId,
            'inventory_store' => $storeId,
            'orders_store' => $storeId,
            'sales_store' => $storeId,
        ]);
        $summary = $query->fetch() ?: [
            'product_count' => 0,
            'stock_count' => 0,
            'order_count' => 0,
            'sales_total' => 0,
        ];
        $reviewsQuery = $this->db->prepare("
            SELECT r.id, r.rating, r.comment, r.created_at,
                   p.id AS product_id, p.name AS product_name,
                   (SELECT COALESCE(NULLIF(pi.image_url, ''), pi.url) FROM product_images pi
                    WHERE pi.product_id = p.id
                    ORDER BY pi.sort_order ASC, pi.id ASC LIMIT 1) AS product_image,
                   u.first_name, u.last_name, u.profile_image_url AS reviewer_photo,
                   s.name AS seller_name, s.logo_url AS seller_profile
            FROM reviews r
            INNER JOIN products p ON p.id = r.product_id
            INNER JOIN users u ON u.id = r.user_id
            INNER JOIN stores s ON s.id = p.store_id
            WHERE p.store_id = :store_id
            ORDER BY r.created_at DESC, r.id DESC
            LIMIT 100
        ");
        $reviewsQuery->execute(['store_id' => $storeId]);
        $summary['reviews'] = array_map(static fn(array $review): array => [
            'id' => (int) $review['id'],
            'rating' => (int) $review['rating'],
            'comment' => $review['comment'],
            'created_at' => $review['created_at'],
            'product_id' => (int) $review['product_id'],
            'product_name' => $review['product_name'],
            'product_image' => $review['product_image'],
            'first_name' => (string) ($review['first_name'] ?? ''),
            'last_name' => (string) ($review['last_name'] ?? ''),
            'reviewer' => AuthService::formatFullName($review['first_name'] ?? '', $review['last_name'] ?? ''),
            'reviewer_photo' => $review['reviewer_photo'],
            'seller_name' => $review['seller_name'],
            'seller_profile' => $review['seller_profile'],
        ], $reviewsQuery->fetchAll());
        $this->ok($summary);
    }

    private function sellerNotifications(): never
    {
        $query = $this->db->prepare(
            'SELECT id, title, message, kind, is_read, created_at FROM notifications WHERE user_id = :id ORDER BY created_at DESC, id DESC LIMIT 100'
        );
        $query->execute(['id' => $this->userId]);
        $this->ok(['items' => $query->fetchAll()]);
    }

    private function cleanText(string $key, int $max, array $input, bool $required = false): string
    {
        $value = is_string($input[$key] ?? null) ? trim($input[$key]) : '';
        if ($required && $value === '') {
            $this->fail(422, ucfirst($key) . ' is required.');
        }
        if (mb_strlen($value) > $max) {
            $this->fail(422, ucfirst($key) . ' is too long.');
        }
        return $value;
    }

    private function productVariants(array $input): array
    {
        $variants = $input['variants'] ?? null;
        if (is_string($variants)) {
            $variants = json_decode($variants, true);
        }
        if (!is_array($variants) || count($variants) < 1 || count($variants) > 4) {
            $this->fail(422, 'Add between one and four product options.');
        }

        $result = [];
        $seenNames = [];
        $seenIds = [];
        foreach (array_values($variants) as $variant) {
            if (!is_array($variant)) {
                $this->fail(422, 'One of the product options is invalid.');
            }
            $name = trim((string) ($variant['name'] ?? ''));
            $description = trim((string) ($variant['desc'] ?? ''));
            $price = round((float) ($variant['price'] ?? 0), 2);
            $stock = filter_var($variant['stock'] ?? null, FILTER_VALIDATE_INT);
            if ($name === '' || mb_strlen($name) > 30 || mb_strlen($description) > 50) {
                $this->fail(422, 'Each option needs a name and a description of 50 characters or fewer.');
            }
            if (isset($seenNames[mb_strtolower($name)])) {
                $this->fail(422, 'Option names must be different.');
            }
            if (!is_finite($price) || $price <= 0 || $stock === false || $stock < 0 || $stock > 1000000) {
                $this->fail(422, 'Each option needs a valid price and stock quantity.');
            }
            $seenNames[mb_strtolower($name)] = true;
            $variantId = null;
            if (isset($variant['id']) && $variant['id'] !== '') {
                $variantId = filter_var($variant['id'], FILTER_VALIDATE_INT);
                if ($variantId === false || $variantId <= 0 || isset($seenIds[$variantId])) {
                    $this->fail(422, 'One of the product options is invalid.');
                }
                $seenIds[$variantId] = true;
            }
            $result[] = [
                'id' => $variantId,
                'name' => $name,
                'description' => $description,
                'price' => $price,
                'stock' => $stock,
            ];
        }
        if (array_sum(array_column($result, 'stock')) > 1000000) {
            $this->fail(422, 'Combined option stock must not exceed 1,000,000.');
        }
        return $result;
    }

    public function run(): never
    {
        $action = strtolower(trim((string) ($_GET['action'] ?? $_POST['action'] ?? '')));
        $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

        if ($method === 'GET') {
            if ($action === 'csrf') {
                $token = $this->issueCsrfToken();
                $this->ok(['csrf_token' => $token]);
            }
            $this->requireSeller();
            if ($action === 'store') {
                $this->ok($this->storePayload());
            }
            if ($action === 'coupons') {
                $this->sellerCoupons();
            }
            if ($action === 'categories') {
                $rows = $this->db->query(
                    'SELECT id, name FROM categories WHERE is_active = 1 ORDER BY sort_order ASC, name ASC'
                )->fetchAll();
                $this->ok(array_map(static fn(array $r): array => [
                    'id' => (int) $r['id'],
                    'name' => $r['name'],
                ], $rows));
            }
            if ($action === 'list') {
                $this->requireStore();
                $this->listProducts();
            }
            if ($action === 'details') {
                $this->productDetails((int) ($_GET['id'] ?? 0));
            }
            if ($action === 'orders') {
                $this->sellerOrders();
            }
            if ($action === 'reports') {
                $this->sellerReports();
            }
            if ($action === 'notifications') {
                $this->sellerNotifications();
            }
            $this->fail(404, 'Unknown action.');
        }

        if ($method !== 'POST') {
            header('Allow: GET, POST');
            $this->fail(405, 'Use GET or POST.');
        }

        $input = $this->input();
        $action = strtolower(trim((string) ($input['action'] ?? $action)));

        $this->requireCsrf($input);
        if ($action === 'save_store') {
            $this->saveStore($input);
        }
        $this->requireSeller();
        if ($action === 'create_coupon') {
            $this->createCoupon($input);
        }
        if ($action === 'set_coupon_active') {
            $this->setCouponActive($input);
        }
        if ($action === 'create') {
            $this->createProduct($input);
        }
        if ($action === 'update') {
            $this->updateProduct($input);
        }
        if ($action === 'stock') {
            $this->updateStock($input);
        }
        if ($action === 'remove_image') {
            $this->removeImage($input);
        }
        if ($action === 'archive') {
            $this->archiveProduct($input);
        }
        if ($action === 'update_order_status') {
            $this->updateOrderStatus($input);
        }
        if ($action === 'read_notification') {
            $id = filter_var($input['id'] ?? null, FILTER_VALIDATE_INT);
            if ($id === false || $id <= 0) {
                $this->fail(422, 'Invalid notification.');
            }
            $this->db->prepare('UPDATE notifications SET is_read = 1 WHERE id = :id AND user_id = :user_id')
                ->execute(['id' => $id, 'user_id' => $this->userId]);
            $this->ok(['id' => $id]);
        }
        $this->fail(404, 'Unknown action.');
    }

    private function listProducts(): never
    {
        $store = $this->requireStore();
        $page = max(1, (int) ($_GET['page'] ?? 1));
        $pageSize = min(50, max(1, (int) ($_GET['page_size'] ?? 20)));
        $status = strtolower(trim((string) ($_GET['status'] ?? 'all')));
        $keyword = trim((string) ($_GET['keyword'] ?? ''));

        $where = ['p.store_id = :store_id'];
        $params = ['store_id' => (int) $store['id']];
        if (in_array($status, ['active', 'draft', 'inactive'], true)) {
            $where[] = 'p.status = :status';
            $params['status'] = $status;
        }
        if ($keyword !== '') {
            $where[] = '(p.name LIKE :kw OR p.description LIKE :kw)';
            $params['kw'] = '%' . $keyword . '%';
        }
        $whereSql = implode(' AND ', $where);

        $countStmt = $this->db->prepare("SELECT COUNT(*) FROM products p WHERE {$whereSql}");
        $countStmt->execute($params);
        $total = (int) $countStmt->fetchColumn();

        $stmt = $this->db->prepare(
            "SELECT p.id, p.name, p.description, p.status, p.base_price, p.sale_price, p.created_at,
                    c.name AS category_name,
                    CONCAT('MTH-', LPAD(p.id, 6, '0')) AS sku,
                    (SELECT COALESCE(SUM(i.quantity), 0) FROM inventory i WHERE i.product_id = p.id) AS quantity,
                    (SELECT COALESCE(NULLIF(pi.image_url, ''), pi.url) FROM product_images pi WHERE pi.product_id = p.id
                     ORDER BY pi.sort_order ASC, pi.id ASC LIMIT 1) AS image
             FROM products p
             LEFT JOIN categories c ON c.id = p.category_id
             WHERE {$whereSql}
             ORDER BY p.created_at DESC, p.id DESC
             LIMIT {$pageSize} OFFSET " . (($page - 1) * $pageSize)
        );
        $stmt->execute($params);

        $items = [];
        foreach ($stmt->fetchAll() as $row) {
            $items[] = [
                'id' => (int) $row['id'],
                'sku' => $row['sku'],
                'name' => $row['name'],
                'description' => $row['description'] ?? '',
                'status' => $row['status'],
                'price' => (float) $row['base_price'],
                'sale_price' => $row['sale_price'] === null ? null : (float) $row['sale_price'],
                'category' => $row['category_name'],
                'quantity' => (int) $row['quantity'],
                'reorderLevel' => 5,
                'reorderQty' => 0,
                'image' => $row['image'],
                'created_at' => $row['created_at'],
            ];
        }

        $this->ok([
            'items' => $items,
            'pagination' => [
                'page' => $page,
                'page_size' => $pageSize,
                'total' => $total,
                'pages' => max(1, (int) ceil($total / $pageSize)),
            ],
        ]);
    }

    private function productDetails(int $id): never
    {
        $product = $this->ownProduct($id);
        $images = $this->db->prepare(
            'SELECT id, COALESCE(NULLIF(image_url, \'\'), url) AS url FROM product_images WHERE product_id = :p ORDER BY sort_order ASC, id ASC'
        );
        $images->execute(['p' => $id]);
        $stock = $this->db->prepare(
            'SELECT COALESCE(SUM(i.quantity), 0)
             FROM inventory i
             LEFT JOIN product_variants v ON v.id = i.variant_id
             WHERE i.product_id = :p AND (i.variant_id IS NULL OR v.is_active = 1)'
        );
        $stock->execute(['p' => $id]);
        $variants = $this->db->prepare(
            'SELECT v.id, v.sku, v.size, v.color,
                    COALESCE(v.price_override, p.base_price) AS price,
                    (SELECT COALESCE(SUM(i.quantity), 0)
                     FROM inventory i
                     WHERE i.product_id = p.id AND i.variant_id = v.id) AS stock
             FROM product_variants v
             INNER JOIN products p ON p.id = v.product_id
             WHERE v.product_id = :p AND v.is_active = 1
             ORDER BY v.id ASC'
        );
        $variants->execute(['p' => $id]);

        $this->ok([
            'product' => [
                'id' => (int) $product['id'],
                'name' => $product['name'],
                'description' => (string) ($product['description'] ?? ''),
                'price' => (float) $product['base_price'],
                'sale_price' => $product['sale_price'] === null ? null : (float) $product['sale_price'],
                'category_id' => (int) $product['category_id'],
                'status' => $product['status'],
                'quantity' => (int) $stock->fetchColumn(),
            ],
            'variants' => array_map(static fn(array $variant): array => [
                'id' => (int) $variant['id'],
                'sku' => $variant['sku'],
                'size' => $variant['size'],
                'color' => $variant['color'],
                'price' => (float) $variant['price'],
                'stock' => (int) $variant['stock'],
            ], $variants->fetchAll()),
            'images' => array_map(static fn(array $r): array => [
                'id' => (int) $r['id'],
                'url' => $r['url'],
            ], $images->fetchAll()),
        ]);
    }

    private function createProduct(array $input): never
    {
        $store = $this->requireStore();
        $variants = $this->productVariants($input);
        $name = $this->cleanText('name', 180, $input, true);
        $description = $this->cleanText('description', 5000, $input);
        $prices = array_column($variants, 'price');
        $price = min($prices);
        $salePrice = null;
        if (trim((string) ($input['sale_price'] ?? '')) !== '') {
            $salePrice = round((float) $input['sale_price'], 2);
            if (!is_finite($salePrice) || $salePrice <= 0 || $salePrice >= $price) {
                $this->fail(422, 'Sale price must be above zero and below the regular price.');
            }
        }
        $categoryId = (int) ($input['category_id'] ?? 0);
        $category = $this->db->prepare('SELECT 1 FROM categories WHERE id = :id AND is_active = 1 LIMIT 1');
        $category->execute(['id' => $categoryId]);
        if ($category->fetchColumn() === false) {
            $this->fail(422, 'Choose a valid category.');
        }
        $quantity = array_sum(array_column($variants, 'stock'));
        $requested = strtolower(trim((string) ($input['status'] ?? 'active')));
        if (!in_array($requested, ['active', 'draft'], true)) {
            $this->fail(422, 'Status must be active or draft.');
        }
        $status = $requested === 'active' && $quantity > 0 ? 'active' : 'draft';

        $normalizedFiles = $this->normalizeFiles($_FILES['images'] ?? null);
        $hasUploadedPhoto = false;
        foreach ($normalizedFiles as $file) {
            if ($file['error'] !== UPLOAD_ERR_NO_FILE) {
                $hasUploadedPhoto = true;
                break;
            }
        }
        if ($requested === 'active' && !$hasUploadedPhoto) {
            $this->fail(422, 'Add at least one product photo.');
        }

        if ($status === 'active') {
            Database::ensureStoreFollowers($this->db);
        }
        $this->db->beginTransaction();
        try {
            $productId = $this->nextId('products');
            $this->db->prepare(
                'INSERT INTO products
                    (id, store_id, category_id, name, slug, description, base_price, sale_price, status)
                 VALUES
                    (:id, :store_id, :category_id, :name, :slug, :description, :price, :sale_price, :status)'
            )->execute([
                'id' => $productId,
                'store_id' => (int) $store['id'],
                'category_id' => $categoryId,
                'name' => $name,
                'slug' => $this->slugFor($name),
                'description' => $description === '' ? null : $description,
                'price' => $price,
                'sale_price' => $salePrice,
                'status' => $status,
            ]);

            foreach ($variants as $index => $variant) {
                $variantId = $this->nextId('product_variants');
                $this->db->prepare(
                    'INSERT INTO product_variants
                        (id, product_id, sku, size, color, price_override, is_active)
                     VALUES (:id, :product_id, :sku, :size, :color, :price, 1)'
                )->execute([
                    'id' => $variantId,
                    'product_id' => $productId,
                    'sku' => sprintf('MTH-%d-%02d', $productId, $index + 1),
                    'size' => $variant['name'],
                    'color' => $variant['description'] === '' ? null : $variant['description'],
                    'price' => $variant['price'],
                ]);
                $this->db->prepare(
                    'INSERT INTO inventory (id, product_id, variant_id, quantity) VALUES (:id, :p, :v, :q)'
                )->execute(['id' => $this->nextId('inventory'), 'p' => $productId, 'v' => $variantId, 'q' => $variant['stock']]);
            }

            $this->saveImages($productId);

            if ($status === 'active') {
                $this->db->prepare(
                    "INSERT INTO notifications (user_id, title, message, kind)
                     SELECT user_id, :title, :message, 'product'
                     FROM store_followers
                     WHERE store_id = :store_id"
                )->execute([
                    'title' => 'New product from ' . $store['name'],
                    'message' => $name . ' is now available in ' . $store['name'] . '.',
                    'store_id' => (int) $store['id'],
                ]);
            }

            $this->db->commit();
        } catch (Throwable $error) {
            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }
            error_log('Seller product create failed: ' . $error->getMessage());
            $this->fail(500, 'Could not save the product. Please try again.');
        }

        $this->ok(['product_id' => $productId, 'status' => $status], 201);
    }

    private function updateProduct(array $input): never
    {
        $store = $this->requireStore();
        $id = (int) ($input['id'] ?? 0);
        $product = $this->ownProduct($id);

        $name = $this->cleanText('name', 180, $input, true);
        $description = $this->cleanText('description', 5000, $input);
        $hasVariants = array_key_exists('variants', $input);
        $variants = $hasVariants ? $this->productVariants($input) : [];
        $prices = $hasVariants ? array_column($variants, 'price') : [];
        $price = $hasVariants ? min($prices) : round((float) ($input['price'] ?? 0), 2);
        if (!is_finite($price) || $price <= 0) {
            $this->fail(422, 'Enter a price greater than zero.');
        }
        $salePriceInput = $input['sale_price'] ?? $product['sale_price'];
        $salePrice = trim((string) $salePriceInput) === '' ? null : round((float) $salePriceInput, 2);
        if ($salePrice !== null && $hasVariants && $salePrice >= $price) {
            $salePrice = null;
        }
        if ($salePrice !== null && (!is_finite($salePrice) || $salePrice <= 0 || (!$hasVariants && $salePrice >= $price))) {
            $this->fail(422, 'Sale price must be above zero and below the regular price.');
        }
        $categoryId = (int) ($input['category_id'] ?? 0);
        $category = $this->db->prepare('SELECT 1 FROM categories WHERE id = :id AND is_active = 1 LIMIT 1');
        $category->execute(['id' => $categoryId]);
        if ($category->fetchColumn() === false) {
            $this->fail(422, 'Choose a valid category.');
        }

        $existingVariants = [];
        if ($hasVariants) {
            $existingQuery = $this->db->prepare(
                'SELECT v.id, COALESCE(i.reserved, 0) AS reserved
                 FROM product_variants v
                 LEFT JOIN inventory i ON i.product_id = v.product_id AND i.variant_id = v.id
                 WHERE v.product_id = :id'
            );
            $existingQuery->execute(['id' => $id]);
            foreach ($existingQuery->fetchAll() as $row) {
                $existingVariants[(int) $row['id']] = (int) $row['reserved'];
            }
            foreach ($variants as $variant) {
                if ($variant['id'] !== null && !array_key_exists($variant['id'], $existingVariants)) {
                    $this->fail(422, 'A selected option does not belong to this product.');
                }
                if ($variant['id'] !== null && $variant['stock'] < $existingVariants[$variant['id']]) {
                    $this->fail(422, 'Stock cannot be lower than the quantity already reserved.');
                }
            }
            $quantity = array_sum(array_column($variants, 'stock'));
        } else {
            $quantity = filter_var($input['quantity'] ?? null, FILTER_VALIDATE_INT);
            if ($quantity === false || $quantity < 0 || $quantity > 1000000) {
                $this->fail(422, 'Quantity must be a whole number from 0 to 1,000,000.');
            }
        }
        if ($quantity > 1000000) {
            $this->fail(422, 'Combined option stock must not exceed 1,000,000.');
        }
        $requested = strtolower(trim((string) ($input['status'] ?? 'draft')));
        if (!in_array($requested, ['active', 'draft', 'inactive'], true)) {
            $this->fail(422, 'Choose a valid status.');
        }
        $status = $requested === 'active' && $quantity > 0 ? 'active' : ($requested === 'active' ? 'draft' : $requested);

        $this->db->beginTransaction();
        try {
            $this->db->prepare(
                'UPDATE products
                 SET name = :name, description = :description, base_price = :price,
                     sale_price = :sale_price, category_id = :category_id, status = :status,
                     updated_at = NOW()
                 WHERE id = :id AND store_id = :store_id'
            )->execute([
                'name' => $name,
                'description' => $description === '' ? null : $description,
                'price' => $price,
                'sale_price' => $salePrice,
                'category_id' => $categoryId,
                'status' => $status,
                'id' => $id,
                'store_id' => (int) $store['id'],
            ]);

            if ($hasVariants) {
                $keptIds = [];
                foreach ($variants as $variant) {
                    if ($variant['id'] !== null) {
                        $variantId = $variant['id'];
                        $keptIds[] = $variantId;
                        $this->db->prepare(
                            'UPDATE product_variants
                             SET size = :size, color = :color, price_override = :price, is_active = 1
                             WHERE id = :id AND product_id = :product_id'
                        )->execute([
                            'size' => $variant['name'],
                            'color' => $variant['description'] === '' ? null : $variant['description'],
                            'price' => $variant['price'],
                            'id' => $variantId,
                            'product_id' => $id,
                        ]);
                        $inventory = $this->db->prepare(
                            'SELECT id FROM inventory WHERE product_id = :p AND variant_id = :v LIMIT 1'
                        );
                        $inventory->execute(['p' => $id, 'v' => $variantId]);
                        $inventoryId = $inventory->fetchColumn();
                        if ($inventoryId === false) {
                            $this->db->prepare(
                                'INSERT INTO inventory (id, product_id, variant_id, quantity) VALUES (:id, :p, :v, :q)'
                            )->execute(['id' => $this->nextId('inventory'), 'p' => $id, 'v' => $variantId, 'q' => $variant['stock']]);
                        } else {
                            $this->db->prepare('UPDATE inventory SET quantity = :q WHERE id = :id')
                                ->execute(['q' => $variant['stock'], 'id' => $inventoryId]);
                        }
                    } else {
                        $variantId = $this->nextId('product_variants');
                        $this->db->prepare(
                            'INSERT INTO product_variants
                                (id, product_id, sku, size, color, price_override, is_active)
                             VALUES (:id, :product_id, :sku, :size, :color, :price, 1)'
                        )->execute([
                            'id' => $variantId,
                            'product_id' => $id,
                            'sku' => 'MTH-' . $id . '-' . strtoupper(bin2hex(random_bytes(4))),
                            'size' => $variant['name'],
                            'color' => $variant['description'] === '' ? null : $variant['description'],
                            'price' => $variant['price'],
                        ]);
                        $this->db->prepare(
                            'INSERT INTO inventory (id, product_id, variant_id, quantity) VALUES (:id, :p, :v, :q)'
                        )->execute(['id' => $this->nextId('inventory'), 'p' => $id, 'v' => $variantId, 'q' => $variant['stock']]);
                    }
                }

                foreach (array_diff(array_keys($existingVariants), $keptIds) as $removedId) {
                    $this->db->prepare(
                        'UPDATE product_variants SET is_active = 0 WHERE id = :id AND product_id = :product_id'
                    )->execute(['id' => $removedId, 'product_id' => $id]);
                    $this->db->prepare(
                        'UPDATE inventory SET quantity = reserved WHERE product_id = :p AND variant_id = :v'
                    )->execute(['p' => $id, 'v' => $removedId]);
                }
                $this->db->prepare(
                    'UPDATE inventory SET quantity = reserved WHERE product_id = :p AND variant_id IS NULL'
                )->execute(['p' => $id]);
            } else {
                $stock = $this->db->prepare(
                    'SELECT id FROM inventory WHERE product_id = :p AND variant_id IS NULL LIMIT 1'
                );
                $stock->execute(['p' => $id]);
                $inventoryId = $stock->fetchColumn();
                if ($inventoryId === false) {
                    $this->db->prepare(
                        'INSERT INTO inventory (id, product_id, variant_id, quantity) VALUES (:id, :p, NULL, :q)'
                    )->execute(['id' => $this->nextId('inventory'), 'p' => $id, 'q' => $quantity]);
                } else {
                    $this->db->prepare('UPDATE inventory SET quantity = :q WHERE id = :id')
                        ->execute(['q' => $quantity, 'id' => $inventoryId]);
                }
            }

            $this->saveImages($id);

            $this->db->commit();
        } catch (Throwable $error) {
            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }
            error_log('Seller product update failed: ' . $error->getMessage());
            $this->fail(500, 'Could not update the product. Please try again.');
        }

        $this->ok(['product_id' => $id, 'status' => $status]);
    }

    private function updateStock(array $input): never
    {
        $id = (int) ($input['product_id'] ?? 0);
        $quantity = (int) ($input['quantity'] ?? -1);
        if ($quantity < 0 || $quantity > 1000000) {
            $this->fail(422, 'Quantity must be a whole number from 0 to 1,000,000.');
        }
        $this->ownProduct($id);

        $stock = $this->db->prepare(
            'SELECT id FROM inventory WHERE product_id = :p AND variant_id IS NULL LIMIT 1'
        );
        $stock->execute(['p' => $id]);
        $inventoryId = $stock->fetchColumn();
        if ($inventoryId === false) {
            $this->db->prepare(
                'INSERT INTO inventory (id, product_id, variant_id, quantity) VALUES (:id, :p, NULL, :q)'
            )->execute(['id' => $this->nextId('inventory'), 'p' => $id, 'q' => $quantity]);
        } else {
            $this->db->prepare('UPDATE inventory SET quantity = :q WHERE id = :id')
                ->execute(['q' => $quantity, 'id' => $inventoryId]);
        }

        $this->ok(['product_id' => $id, 'quantity' => $quantity]);
    }

    private function removeImage(array $input): never
    {
        $imageId = (int) ($input['image_id'] ?? 0);
        $id = (int) ($input['product_id'] ?? 0);
        $this->ownProduct($id);

        $count = $this->db->prepare('SELECT COUNT(*) FROM product_images WHERE product_id = :p');
        $count->execute(['p' => $id]);
        if ((int) $count->fetchColumn() <= 1) {
            $this->fail(422, 'Keep at least one product photo.');
        }
        $this->db->prepare('DELETE FROM product_images WHERE id = :id AND product_id = :p')
            ->execute(['id' => $imageId, 'p' => $id]);
        $this->ok(['product_id' => $id]);
    }

    private function archiveProduct(array $input): never
    {
        $id = (int) ($input['id'] ?? 0);
        $this->ownProduct($id);
        $this->db->prepare('UPDATE products SET status = :status, updated_at = NOW() WHERE id = :id')
            ->execute(['status' => 'inactive', 'id' => $id]);
        $this->ok(['product_id' => $id, 'status' => 'inactive']);
    }

    private function updateOrderStatus(array $input): never
    {
        $store = $this->requireStore();
        $orderNo = (string) ($input['order_no'] ?? '');
        $status = (string) ($input['status'] ?? '');
        $carrier = (string) ($input['carrier'] ?? '');
        $trackingNo = (string) ($input['tracking_no'] ?? '');
        $note = (string) ($input['note'] ?? '');

        try {
            $result = OrderDeliveryUpdater::update(
                $this->db,
                $orderNo,
                $status,
                $carrier,
                $trackingNo,
                $note,
                (int) $store['id']
            );
            $this->ok($result);
        } catch (Throwable $e) {
            $code = $e->getCode();
            $httpStatus = ($code >= 400 && $code < 500) ? $code : 500;
            $this->fail($httpStatus, $e->getMessage());
        }
    }
}
(new SellerProductApi())->run();
