<?php
declare(strict_types=1);

require_once __DIR__ . '/database.php';

final class ApiException extends RuntimeException
{
    public function __construct(public readonly int $status, string $message)
    {
        parent::__construct($message);
    }
}

final class ApiResult
{
    public function __construct(public readonly int $status, public readonly array $body)
    {
    }
}

final class ApiRequest
{
    public static function readJson(): array
    {
        if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
            throw new ApiException(405, 'Use a POST request.');
        }
        $contentType = strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0]));
        $contentLength = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
        if ($contentType === 'application/json') {
            if ($contentLength > 8192) {
                throw new ApiException(413, 'Request is too large.');
            }
            $body = json_decode(file_get_contents('php://input'), true);
            if (!is_array($body)) {
                throw new ApiException(400, 'Malformed JSON request.');
            }
            return $body;
        }
        if ($contentType === 'multipart/form-data') {
            if ($contentLength > 5_300_000) {
                throw new ApiException(413, 'Request is too large.');
            }
            return $_POST;
        }
        throw new ApiException(415, 'Send a JSON or multipart form request.');
    }
}

final class JsonResponse
{
    public static function send(int $status, array $body): never
    {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        echo json_encode($body, JSON_UNESCAPED_SLASHES);
        exit;
    }
}

final class AuthValidator
{
    public static function identifier(mixed $value): ?string
    {
        if (!is_string($value)) {
            return null;
        }
        $value = trim($value);
        if ($value === '' || strlen($value) > 254) {
            return null;
        }
        if (filter_var($value, FILTER_VALIDATE_EMAIL)) {
            return strtolower($value);
        }
        return preg_match('/^[A-Za-z0-9._-]{3,32}$/', $value) ? strtolower($value) : null;
    }

    public static function loginPassword(mixed $value): bool
    {
        return is_string($value) && $value !== '' && strlen($value) <= 72;
    }

    public static function signupPassword(mixed $value): bool
    {
        return is_string($value) && strlen($value) >= 8 && strlen($value) <= 72;
    }

    public static function name(mixed $value): ?string
    {
        if (!is_string($value)) {
            return null;
        }
        $value = trim($value);
        return $value !== '' && strlen($value) <= 50 && preg_match("/^[\p{L} '-]+$/u", $value)
            ? $value
            : null;
    }

    public static function email(mixed $value): ?string
    {
        if (!is_string($value)) {
            return null;
        }
        $value = strtolower(trim($value));
        return strlen($value) <= 100 && filter_var($value, FILTER_VALIDATE_EMAIL) ? $value : null;
    }

    public static function phone(mixed $value): ?string
    {
        if (!is_string($value)) {
            return null;
        }
        $digits = preg_replace('/\D+/', '', $value) ?? '';
        if (str_starts_with($digits, '63')) {
            $digits = substr($digits, 2);
        } elseif (str_starts_with($digits, '0')) {
            $digits = substr($digits, 1);
        }
        return preg_match('/^9\d{9}$/', $digits) ? '+63' . $digits : null;
    }
}

final class SessionManager
{
    public function start(): void
    {
        if (session_status() === PHP_SESSION_ACTIVE) {
            return;
        }
        session_name('mithi_session');
        session_set_cookie_params([
            'lifetime' => 0,
            'path' => '/',
            'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
            'httponly' => true,
            'samesite' => 'Strict',
        ]);
        ini_set('session.use_strict_mode', '1');
        ini_set('session.use_only_cookies', '1');
        session_start();
    }

    public function completeLogin(int $userId, string $role): void
    {
        $this->start();
        session_regenerate_id(true);
        $_SESSION['user_id'] = $userId;
        $_SESSION['user_role'] = $role;
    }

    public function destroy(): void
    {
        $this->start();
        $_SESSION = [];

        if (ini_get('session.use_cookies')) {
            $cookie = session_get_cookie_params();
            setcookie(session_name(), '', [
                'expires' => time() - 42000,
                'path' => $cookie['path'],
                'domain' => $cookie['domain'],
                'secure' => $cookie['secure'],
                'httponly' => $cookie['httponly'],
                'samesite' => $cookie['samesite'] ?? 'Strict',
            ]);
        }

        session_destroy();
    }
}

final class AuthService
{
    public function __construct(
        private PDO $database,
        private SessionManager $sessions
    ) {
        $this->database->exec(
            'CREATE TABLE IF NOT EXISTS login_attempts (
                bucket_key CHAR(64) NOT NULL PRIMARY KEY,
                attempts INT UNSIGNED NOT NULL DEFAULT 0,
                window_started_at DATETIME NOT NULL,
                locked_until DATETIME NULL
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'
        );
    }

    public function beginLogin(string $identifier, string $password): ApiResult
    {
        $keys = $this->throttleKeys($identifier);
        $this->assertNotRateLimited($keys);
        $query = $this->database->prepare(
            'SELECT id, name, email, password_hash, LOWER(role) AS role, LOWER(status) AS account_status FROM users WHERE email = :email LIMIT 1'
        );
        $query->execute(['email' => $identifier]);
        $user = $query->fetch();

        if (!$user || !password_verify($password, $user['password_hash'])) {
            $this->recordFailedLogin($keys);
            throw new ApiException(401, 'Invalid email/username or password.');
        }
        if ($user['account_status'] !== 'active') {
            throw new ApiException(403, 'This account is not available for login.');
        }

        $this->clearLoginAttempts($keys);
        $this->sessions->completeLogin((int) $user['id'], $user['role']);
        return new ApiResult(200, ['success' => true, 'user' => $this->publicUser($user)]);
    }

    public function signup(
        string $firstName,
        string $lastName,
        string $email,
        string $password,
        ?string $phone = null,
        string $role = 'customer'
    ): ApiResult
    {
        try {
            $this->database->beginTransaction();
            $insertUser = $this->database->prepare(
                "INSERT INTO users (name, email, password_hash, phone, role) VALUES (:name, :email, :password_hash, :phone, :role)"
            );
            $insertUser->execute([
                'name' => $firstName . ' ' . $lastName,
                'email' => $email,
                'password_hash' => password_hash($password, PASSWORD_DEFAULT),
                'phone' => $phone,
                'role' => $role,
            ]);
            $this->database->commit();
        } catch (Throwable $error) {
            if ($this->database->inTransaction()) {
                $this->database->rollBack();
            }
            if (!$error instanceof PDOException) {
                throw $error;
            }
            if ((string) $error->getCode() === '23000') {
                throw new ApiException(409, 'An account with this email already exists.');
            }
            throw $error;
        }
        return new ApiResult(201, ['success' => true, 'message' => 'Account created.']);
    }

    private function throttleKeys(string $identifier): array
    {
        $address = (string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown');
        return [hash('sha256', 'identifier:' . strtolower($identifier) . ':' . $address), hash('sha256', 'address:' . $address)];
    }

    private function assertNotRateLimited(array $keys): void
    {
        $query = $this->database->prepare('SELECT locked_until FROM login_attempts WHERE bucket_key IN (:first_key, :second_key)');
        $query->execute(['first_key' => $keys[0], 'second_key' => $keys[1]]);
        foreach ($query->fetchAll() as $row) {
            if ($row['locked_until'] !== null && strtotime($row['locked_until'] . ' UTC') > time()) {
                throw new ApiException(429, 'Too many attempts. Try again in 15 minutes.');
            }
        }
    }

    private function recordFailedLogin(array $keys): void
    {
        $this->database->beginTransaction();
        try {
            foreach ($keys as $key) {
                $insert = $this->database->prepare(
                    'INSERT INTO login_attempts (bucket_key, attempts, window_started_at) VALUES (:key, 0, UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE bucket_key = VALUES(bucket_key)'
                );
                $insert->execute(['key' => $key]);
                $select = $this->database->prepare('SELECT attempts, window_started_at FROM login_attempts WHERE bucket_key = :key FOR UPDATE');
                $select->execute(['key' => $key]);
                $row = $select->fetch();
                $expired = strtotime($row['window_started_at'] . ' UTC') < time() - 900;
                $attempts = $expired ? 1 : (int) $row['attempts'] + 1;
                $update = $this->database->prepare(
                    'UPDATE login_attempts SET attempts = :attempts, window_started_at = :started_at, locked_until = :locked_until WHERE bucket_key = :key'
                );
                $update->execute([
                    'attempts' => $attempts,
                    'started_at' => $expired ? gmdate('Y-m-d H:i:s') : $row['window_started_at'],
                    'locked_until' => $attempts >= 5 ? gmdate('Y-m-d H:i:s', time() + 900) : null,
                    'key' => $key,
                ]);
            }
            $this->database->commit();
        } catch (Throwable $error) {
            $this->database->rollBack();
            throw $error;
        }
    }

    private function clearLoginAttempts(array $keys): void
    {
        $delete = $this->database->prepare('DELETE FROM login_attempts WHERE bucket_key IN (:first_key, :second_key)');
        $delete->execute(['first_key' => $keys[0], 'second_key' => $keys[1]]);
    }

    private function publicUser(array $user): array
    {
        return [
            'id' => (int) $user['id'],
            'name' => $user['name'],
            'email' => $user['email'],
            'role' => $user['role'],
        ];
    }
}

abstract class ApiController
{
    private ?AuthService $service = null;

    final public function handle(): never
    {
        try {
            $result = $this->process(ApiRequest::readJson());
            JsonResponse::send($result->status, $result->body);
        } catch (ApiException $error) {
            JsonResponse::send($error->status, ['success' => false, 'message' => $error->getMessage()]);
        } catch (Throwable $error) {
            error_log(static::class . ' error: ' . $error->getMessage());
            JsonResponse::send(500, ['success' => false, 'message' => 'The request is temporarily unavailable. Please try again.']);
        }
    }

    abstract protected function process(array $request): ApiResult;

    protected function authService(): AuthService
    {
        if ($this->service === null) {
            $this->service = new AuthService(Database::connect(), new SessionManager());
        }
        return $this->service;
    }
}

final class LoginController extends ApiController
{
    protected function process(array $request): ApiResult
    {
        $action = $request['action'] ?? 'login';
        if ($action === 'logout') {
            (new SessionManager())->destroy();
            return new ApiResult(200, ['success' => true, 'message' => 'Logged out.']);
        }
        if ($action === 'profile' || $action === 'verify_profile') {
            $sessions = new SessionManager();
            $sessions->start();
            $userId = filter_var($_SESSION['user_id'] ?? null, FILTER_VALIDATE_INT);
            if ($userId === false || $userId === null || $userId <= 0) {
                throw new ApiException(401, 'Please log in first.');
            }
            $database = Database::connect();
            if ($action === 'verify_profile') {
                $this->saveVerifiedProfile($database, $userId, $request);
            }
            return new ApiResult(200, $this->profilePayload($database, $userId));
        }
        if ($action === 'profile_photo') {
            $sessions = new SessionManager();
            $sessions->start();
            $userId = filter_var($_SESSION['user_id'] ?? null, FILTER_VALIDATE_INT);
            if ($userId === false || $userId === null || $userId <= 0) {
                throw new ApiException(401, 'Please log in first.');
            }
            return $this->saveProfilePhoto(Database::connect(), (int) $userId);
        }
        if (in_array($action, ['store_follow_status', 'store_follow', 'store_message'], true)) {
            return $this->storeEngagement($action, $request);
        }
        if ($action === 'review') {
            $sessions = new SessionManager();
            $sessions->start();
            $userId = filter_var($_SESSION['user_id'] ?? null, FILTER_VALIDATE_INT);
            if ($userId === false || $userId === null || $userId <= 0) {
                throw new ApiException(401, 'Please log in to write a review.');
            }
            $productId = filter_var($request['product_id'] ?? null, FILTER_VALIDATE_INT);
            $rating = filter_var($request['rating'] ?? null, FILTER_VALIDATE_INT);
            $comment = is_string($request['comment'] ?? null) ? trim($request['comment']) : '';
            if ($productId === false || $productId === null || $productId <= 0) {
                throw new ApiException(422, 'Invalid product.');
            }
            if ($rating === false || $rating === null || $rating < 1 || $rating > 5) {
                throw new ApiException(422, 'Choose a rating from 1 to 5 stars.');
            }
            if (mb_strlen($comment) < 4 || mb_strlen($comment) > 1000) {
                throw new ApiException(422, 'Comment must be 4 to 1000 characters.');
            }
            $database = Database::connect();
            $exists = $database->prepare("SELECT 1 FROM products WHERE id = :id AND status = 'active' LIMIT 1");
            $exists->execute(['id' => $productId]);
            if ($exists->fetchColumn() === false) {
                throw new ApiException(404, 'Product not found.');
            }
            try {
                $database->prepare(
                    'INSERT INTO reviews (product_id, user_id, rating, comment, created_at)
                     VALUES (:product_id, :user_id, :rating, :comment, NOW())'
                )->execute([
                    'product_id' => $productId,
                    'user_id' => $userId,
                    'rating' => $rating,
                    'comment' => $comment,
                ]);
            } catch (PDOException $error) {
                if ((string) $error->getCode() === '23000') {
                    throw new ApiException(409, 'You already reviewed this product.');
                }
                throw $error;
            }
            return new ApiResult(201, ['success' => true, 'message' => 'Review posted.']);
        }
        if ($action === 'wishlist_add' || $action === 'wishlist_remove') {
            $sessions = new SessionManager();
            $sessions->start();
            $userId = filter_var($_SESSION['user_id'] ?? null, FILTER_VALIDATE_INT);
            if ($userId === false || $userId === null || $userId <= 0) {
                throw new ApiException(401, 'Please log in to manage your wishlist.');
            }
            $productId = filter_var($request['product_id'] ?? null, FILTER_VALIDATE_INT);
            if ($productId === false || $productId === null || $productId <= 0) {
                throw new ApiException(422, 'Invalid product.');
            }
            $database = Database::connect();
            $product = $database->prepare(
                "SELECT id FROM products WHERE id = :id AND status = 'active' LIMIT 1"
            );
            $product->execute(['id' => $productId]);
            if ($product->fetchColumn() === false) {
                throw new ApiException(404, 'Product not found.');
            }
            if ($action === 'wishlist_add') {
                $database->prepare(
                    'INSERT INTO wishlist (user_id, product_id)
                     SELECT :user_id, :product_id
                     WHERE NOT EXISTS (
                         SELECT 1 FROM wishlist
                         WHERE user_id = :check_user_id AND product_id = :check_product_id
                     )'
                )->execute([
                    'user_id' => $userId,
                    'product_id' => $productId,
                    'check_user_id' => $userId,
                    'check_product_id' => $productId,
                ]);
                $message = 'Product added to your wishlist.';
            } else {
                $database->prepare(
                    'DELETE FROM wishlist WHERE user_id = :user_id AND product_id = :product_id'
                )->execute(['user_id' => $userId, 'product_id' => $productId]);
                $message = 'Product removed from your wishlist.';
            }
            $payload = $this->profilePayload($database, (int) $userId);
            $payload['message'] = $message;
            return new ApiResult(200, $payload);
        }
        if ($action === 'update_profile' || $action === 'change_password') {
            $sessions = new SessionManager();
            $sessions->start();
            $userId = filter_var($_SESSION['user_id'] ?? null, FILTER_VALIDATE_INT);
            if ($userId === false || $userId === null || $userId <= 0) {
                throw new ApiException(401, 'Please log in first.');
            }
            $database = Database::connect();
            if ($action === 'change_password') {
                return $this->changePassword($database, (int) $userId, $request);
            }
            $name = AuthValidator::name($request['name'] ?? null);
            if ($name === null) {
                throw new ApiException(422, 'Enter a name using letters only (up to 50 characters).');
            }
            $database->prepare('UPDATE users SET name = :name WHERE id = :id')
                ->execute(['name' => $name, 'id' => $userId]);
            $payload = $this->profilePayload($database, (int) $userId);
            $payload['message'] = 'Profile updated.';
            return new ApiResult(200, $payload);
        }
        if ($action === 'delete_account') {
            $sessions = new SessionManager();
            $sessions->start();
            $userId = filter_var($_SESSION['user_id'] ?? null, FILTER_VALIDATE_INT);
            if ($userId === false || $userId === null || $userId <= 0) {
                throw new ApiException(401, 'Please log in first.');
            }
            $this->deleteAccount(Database::connect(), (int) $userId, $request);
            $sessions->destroy();
            return new ApiResult(200, ['success' => true, 'message' => 'Your account has been deleted.']);
        }
        if ($action !== 'login') {
            throw new ApiException(400, 'Unsupported login action.');
        }

        $identifier = AuthValidator::email($request['identifier'] ?? $request['email'] ?? null);
        $password = $request['password'] ?? null;
        if ($identifier === null || !AuthValidator::loginPassword($password)) {
            throw new ApiException(422, 'Enter a valid email and password.');
        }
        return $this->authService()->beginLogin($identifier, $password);
    }

    private function changePassword(PDO $database, int $userId, array $request): ApiResult
    {
        $current = $request['current_password'] ?? null;
        $new = $request['new_password'] ?? null;
        if (!is_string($current) || $current === '') {
            throw new ApiException(422, 'Enter your current password.');
        }
        if (!AuthValidator::signupPassword($new)) {
            throw new ApiException(422, 'New password must be 8 to 72 characters.');
        }

        $query = $database->prepare('SELECT password_hash FROM users WHERE id = :id LIMIT 1');
        $query->execute(['id' => $userId]);
        $hash = $query->fetchColumn();
        if ($hash === false) {
            throw new ApiException(404, 'Account not found.');
        }
        if (!password_verify($current, (string) $hash)) {
            throw new ApiException(422, 'Current password is incorrect.');
        }
        if (password_verify((string) $new, (string) $hash)) {
            throw new ApiException(422, 'Choose a password that is different from your current one.');
        }

        $database->prepare('UPDATE users SET password_hash = :hash WHERE id = :id')
            ->execute(['hash' => password_hash($new, PASSWORD_DEFAULT), 'id' => $userId]);

        return new ApiResult(200, ['success' => true, 'message' => 'Password updated.']);
    }

    private function deleteAccount(PDO $database, int $userId, array $request): void
    {
        $password = $request['password'] ?? null;
        if (!is_string($password) || $password === '') {
            throw new ApiException(422, 'Enter your password to confirm.');
        }

        $query = $database->prepare('SELECT password_hash FROM users WHERE id = :id LIMIT 1');
        $query->execute(['id' => $userId]);
        $hash = $query->fetchColumn();
        if ($hash === false) {
            throw new ApiException(404, 'Account not found.');
        }
        if (!password_verify($password, (string) $hash)) {
            throw new ApiException(422, 'Password is incorrect.');
        }

        $ownsStore = $database->prepare('SELECT 1 FROM stores WHERE owner_id = :id LIMIT 1');
        $ownsStore->execute(['id' => $userId]);
        if ($ownsStore->fetchColumn() !== false) {
            throw new ApiException(403, 'Seller accounts must be closed through support.');
        }

        $database->beginTransaction();
        try {
            // Orders are kept for seller/tax records; users.orders FK sets their user_id to NULL.
            $database->prepare(
                'DELETE ci FROM cart_items ci INNER JOIN carts c ON c.id = ci.cart_id WHERE c.user_id = :id'
            )->execute(['id' => $userId]);
            $database->prepare('DELETE FROM carts WHERE user_id = :id')->execute(['id' => $userId]);
            $database->prepare('DELETE FROM users WHERE id = :id')->execute(['id' => $userId]);
            $database->commit();
        } catch (Throwable $error) {
            if ($database->inTransaction()) {
                $database->rollBack();
            }
            throw $error;
        }
    }

    private function saveProfilePhoto(PDO $database, int $userId): ApiResult
    {
        Database::ensureProfileImage($database);
        $file = $_FILES['photo'] ?? null;
        if (!is_array($file) || ($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
            throw new ApiException(422, 'Choose a photo to upload.');
        }
        if (!isset($file['tmp_name'], $file['size']) || (int) $file['size'] < 1 || (int) $file['size'] > 5_242_880) {
            throw new ApiException(422, 'The photo must be 5 MB or smaller.');
        }

        $tmp = (string) $file['tmp_name'];
        $mime = is_uploaded_file($tmp) ? (new finfo(FILEINFO_MIME_TYPE))->file($tmp) : false;
        $allowed = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'];
        $dimensions = @getimagesize($tmp);
        if (
            !is_string($mime)
            || !isset($allowed[$mime])
            || $dimensions === false
            || $dimensions[0] < 1
            || $dimensions[1] < 1
            || $dimensions[0] > 10000
            || $dimensions[1] > 10000
            || $dimensions[0] * $dimensions[1] > 40000000
        ) {
            throw new ApiException(422, 'Use a valid JPEG, PNG, or WebP photo.');
        }

        $directory = __DIR__ . '/images/customer-profile';
        if (!is_dir($directory) && !mkdir($directory, 0775, true) && !is_dir($directory)) {
            throw new ApiException(500, 'Could not prepare the photo folder.');
        }
        $filename = bin2hex(random_bytes(16)) . '.' . $allowed[$mime];
        $path = $directory . DIRECTORY_SEPARATOR . $filename;
        if (!move_uploaded_file($tmp, $path)) {
            throw new ApiException(500, 'Could not save the photo.');
        }

        $oldPhoto = $database->prepare('SELECT profile_image_url FROM users WHERE id = :id LIMIT 1');
        $oldPhoto->execute(['id' => $userId]);
        $oldUrl = $oldPhoto->fetchColumn();
        $url = '/api/images/customer-profile/' . $filename;
        try {
            $database->prepare('UPDATE users SET profile_image_url = :url WHERE id = :id')
                ->execute(['url' => $url, 'id' => $userId]);
        } catch (Throwable $error) {
            if (is_file($path)) {
                unlink($path);
            }
            throw $error;
        }

        if (is_string($oldUrl) && str_starts_with($oldUrl, '/api/images/customer-profile/')) {
            $oldFilename = basename($oldUrl);
            $oldPath = $directory . DIRECTORY_SEPARATOR . $oldFilename;
            if ($oldFilename !== $filename && is_file($oldPath)) {
                unlink($oldPath);
            }
        }

        return new ApiResult(200, $this->profilePayload($database, $userId));
    }

    private function profilePayload(PDO $database, int $userId): array
    {
        Database::ensureProfileImage($database);
        $query = $database->prepare(
            'SELECT id, name, email, phone, profile_image_url, LOWER(role) AS role, created_at
             FROM users WHERE id = :id LIMIT 1'
        );
        $query->execute(['id' => $userId]);
        $user = $query->fetch();
        if (!$user) {
            throw new ApiException(404, 'Account not found.');
        }

        $wishlist = $database->prepare(
            "SELECT w.id, p.id AS product_id, p.name,
                (CASE WHEN p.sale_price IS NOT NULL AND p.sale_price > 0 AND p.sale_price < p.base_price
                    THEN p.sale_price ELSE p.base_price END) AS price
             FROM wishlist w
             INNER JOIN products p ON p.id = w.product_id
             WHERE w.user_id = :id AND p.status = 'active'
             ORDER BY w.id DESC"
        );
        $wishlist->execute(['id' => $userId]);
        $items = [];
        foreach ($wishlist->fetchAll() as $row) {
            $items[] = [
                'id' => (int) $row['id'],
                'product_id' => (int) $row['product_id'],
                'name' => $row['name'],
                'price' => (float) $row['price'],
            ];
        }

        $details = Database::ensureAddressDetails($database);
        $addressColumns = 'label, full_name, phone, region, province, city, barangay, postal_code, street'
            . ($details ? ', house_no, subdivision, landmark' : '');
        $addressQuery = $database->prepare(
            "SELECT {$addressColumns}
             FROM addresses WHERE user_id = :id ORDER BY is_default DESC, id DESC LIMIT 1"
        );
        $addressQuery->execute(['id' => $userId]);
        $row = $addressQuery->fetch();
        $address = $row === false ? null : [
            'label' => $row['label'],
            'full_name' => $row['full_name'],
            'phone' => $row['phone'],
            'region' => $row['region'],
            'province' => $row['province'],
            'city' => $row['city'],
            'barangay' => $row['barangay'],
            'postal_code' => (string) ($row['postal_code'] ?? ''),
            'street' => $row['street'],
            'house_no' => (string) ($row['house_no'] ?? ''),
            'subdivision' => (string) ($row['subdivision'] ?? ''),
            'landmark' => (string) ($row['landmark'] ?? ''),
        ];

        $phone = (string) ($user['phone'] ?? '');

        return [
            'success' => true,
            'user' => [
                'id' => (int) $user['id'],
                'name' => $user['name'],
                'email' => $user['email'],
                'phone' => $phone,
                'profile_image_url' => $user['profile_image_url'],
                'role' => $user['role'],
                'created_at' => $user['created_at'],
            ],
            'wishlist' => $items,
            'address' => $address,
            'verified' => $phone !== '' && $address !== null,
        ];
    }

    private function storeEngagement(string $action, array $request): ApiResult
    {
        $sessions = new SessionManager();
        $sessions->start();
        $userId = filter_var($_SESSION['user_id'] ?? null, FILTER_VALIDATE_INT);
        if ($userId === false || $userId === null || $userId <= 0) {
            throw new ApiException(401, 'Please log in to follow or message a shop.');
        }

        $storeId = filter_var($request['store_id'] ?? null, FILTER_VALIDATE_INT);
        if ($storeId === false || $storeId === null || $storeId <= 0) {
            throw new ApiException(422, 'Invalid shop.');
        }

        $database = Database::connect();
        $storeQuery = $database->prepare(
            "SELECT id, owner_id, name FROM stores WHERE id = :id AND status = 'active' LIMIT 1"
        );
        $storeQuery->execute(['id' => $storeId]);
        $store = $storeQuery->fetch();
        if ($store === false) {
            throw new ApiException(404, 'Shop not found.');
        }

        if ($action === 'store_follow_status') {
            $isOwner = (int) $store['owner_id'] === (int) $userId;
            $following = false;
            if (!$isOwner) {
                Database::ensureStoreFollowers($database);
                $followQuery = $database->prepare(
                    'SELECT 1 FROM store_followers WHERE store_id = :store_id AND user_id = :user_id LIMIT 1'
                );
                $followQuery->execute(['store_id' => $storeId, 'user_id' => $userId]);
                $following = $followQuery->fetchColumn() !== false;
            }
            return new ApiResult(200, ['success' => true, 'following' => $following, 'is_owner' => $isOwner]);
        }
        if ((int) $store['owner_id'] === (int) $userId) {
            throw new ApiException(422, 'You cannot follow or message your own shop.');
        }

        if ($action === 'store_follow') {
            $following = $request['following'] ?? null;
            if (!is_bool($following)) {
                throw new ApiException(422, 'Choose whether to follow this shop.');
            }
            Database::ensureStoreFollowers($database);
            if ($following) {
                $database->prepare(
                    'INSERT IGNORE INTO store_followers (store_id, user_id) VALUES (:store_id, :user_id)'
                )->execute(['store_id' => $storeId, 'user_id' => $userId]);
            } else {
                $database->prepare(
                    'DELETE FROM store_followers WHERE store_id = :store_id AND user_id = :user_id'
                )->execute(['store_id' => $storeId, 'user_id' => $userId]);
            }
            return new ApiResult(200, ['success' => true, 'following' => $following]);
        }

        $message = is_string($request['message'] ?? null) ? trim($request['message']) : '';
        if ($message === '' || mb_strlen($message) > 1000) {
            throw new ApiException(422, 'Message must be between 1 and 1000 characters.');
        }
        $senderQuery = $database->prepare('SELECT name FROM users WHERE id = :id LIMIT 1');
        $senderQuery->execute(['id' => $userId]);
        $senderName = (string) $senderQuery->fetchColumn();
        $database->prepare(
            'INSERT INTO notifications (user_id, title, message, kind)
             VALUES (:user_id, :title, :message, :kind)'
        )->execute([
            'user_id' => (int) $store['owner_id'],
            'title' => 'Message from ' . $senderName,
            'message' => $message,
            'kind' => 'system',
        ]);
        return new ApiResult(201, ['success' => true, 'message' => 'Message sent to the shop.']);
    }

    private function saveVerifiedProfile(PDO $database, int $userId, array $request): void
    {
        $phone = is_string($request['phone'] ?? null) ? trim($request['phone']) : '';
        if (!preg_match('/^(09\d{9}|\+639\d{9})$/', $phone)) {
            throw new ApiException(422, 'Enter a valid Philippine mobile number (09XXXXXXXXX or +639XXXXXXXXX).');
        }

        $spec = [
            'street' => ['Street address', 255, true],
            'barangay' => ['Barangay', 100, true],
            'city' => ['City / Municipality', 100, true],
            'province' => ['Province', 100, true],
            'region' => ['Region', 100, true],
            'postal_code' => ['ZIP code', 12, false],
        ];
        $data = [];
        foreach ($spec as $key => [$label, $maxLength, $required]) {
            $value = is_string($request[$key] ?? null) ? trim($request[$key]) : '';
            if ($required && $value === '') {
                throw new ApiException(422, $label . ' is required to verify your profile.');
            }
            if (mb_strlen($value) > $maxLength) {
                throw new ApiException(422, $label . ' is too long.');
            }
            $data[$key] = $value === '' ? null : $value;
        }

        Database::ensureAddressDetails($database);

        $database->beginTransaction();
        try {
            $database->prepare('UPDATE users SET phone = :phone WHERE id = :id')
                ->execute(['phone' => $phone, 'id' => $userId]);

            $nameQuery = $database->prepare('SELECT name FROM users WHERE id = :id LIMIT 1');
            $nameQuery->execute(['id' => $userId]);
            $fullName = (string) $nameQuery->fetchColumn();

            $existing = $database->prepare(
                'SELECT id FROM addresses WHERE user_id = :id ORDER BY is_default DESC, id DESC LIMIT 1'
            );
            $existing->execute(['id' => $userId]);
            $addressId = $existing->fetchColumn();
            $details = Database::ensureAddressDetails($database);

            if ($addressId !== false) {
                $sets = 'full_name = :full_name, phone = :phone, region = :region, province = :province,
                         city = :city, barangay = :barangay, postal_code = :postal_code, street = :street,
                         is_default = 1';
                if ($details) {
                    $sets .= ', house_no = NULL, subdivision = NULL, landmark = NULL';
                }
                $database->prepare(
                    "UPDATE addresses SET {$sets} WHERE id = :id AND user_id = :user_id"
                )->execute([
                    'full_name' => $fullName,
                    'phone' => $phone,
                    'region' => $data['region'],
                    'province' => $data['province'],
                    'city' => $data['city'],
                    'barangay' => $data['barangay'],
                    'postal_code' => $data['postal_code'],
                    'street' => $data['street'],
                    'id' => $addressId,
                    'user_id' => $userId,
                ]);
            } else {
                $database->prepare(
                    "INSERT INTO addresses
                        (user_id, label, full_name, phone, region, province, city, barangay, postal_code, street, is_default)
                     VALUES (:user_id, 'Home', :full_name, :phone, :region, :province, :city, :barangay, :postal_code, :street, 1)"
                )->execute([
                    'user_id' => $userId,
                    'full_name' => $fullName,
                    'phone' => $phone,
                    'region' => $data['region'],
                    'province' => $data['province'],
                    'city' => $data['city'],
                    'barangay' => $data['barangay'],
                    'postal_code' => $data['postal_code'],
                    'street' => $data['street'],
                ]);
            }

            $database->commit();
        } catch (Throwable $error) {
            if ($database->inTransaction()) {
                $database->rollBack();
            }
            throw $error;
        }
    }
}

final class SignupController extends ApiController
{
    protected function process(array $request): ApiResult
    {
        $action = $request['action'] ?? '';
        if ($action !== 'signup') {
            throw new ApiException(400, 'Unsupported account action.');
        }
        $firstName = AuthValidator::name($request['firstName'] ?? null);
        $lastName = AuthValidator::name($request['lastName'] ?? null);
        $email = AuthValidator::email($request['email'] ?? null);
        $password = $request['password'] ?? null;
        $phone = array_key_exists('phone', $request)
            ? AuthValidator::phone($request['phone'])
            : null;
        $role = $request['role'] ?? 'customer';
        if (
            $firstName === null
            || $lastName === null
            || $email === null
            || !AuthValidator::signupPassword($password)
            || (array_key_exists('phone', $request) && $phone === null)
            || !is_string($role)
            || !in_array($role, ['customer', 'seller'], true)
        ) {
            throw new ApiException(422, 'Check your name, mobile number, email, and password. Passwords must be 8 to 72 characters.');
        }
        return $this->authService()->signup($firstName, $lastName, $email, $password, $phone, $role);
    }
}