<?php
declare(strict_types=1);

require_once __DIR__ . '/database.php';

if (!function_exists('mithi_apply_cors')) {
    function mithi_apply_cors(): void
    {
        if (headers_sent()) {
            return;
        }

        $allowedOrigins = [
            'https://mithi-app.onrender.com',
            'http://localhost:5173',
            'http://127.0.0.1:5173',
        ];
        $origin = trim((string) ($_SERVER['HTTP_ORIGIN'] ?? ''));

        if ($origin !== '' && in_array($origin, $allowedOrigins, true)) {
            header("Access-Control-Allow-Origin: {$origin}");
            header('Access-Control-Allow-Credentials: true');
            header('Vary: Origin');
        }
        header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With, X-CSRF-Token');
        header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');

        if (strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? '')) === 'OPTIONS') {
            http_response_code(204);
            exit;
        }
    }
}

mithi_apply_cors();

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
        if (strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? '')) !== 'POST') {
            throw new ApiException(405, 'Use a POST request.');
        }
        $contentType = strtolower(trim(explode(';', (string) ($_SERVER['CONTENT_TYPE'] ?? ''))[0]));
        $contentLength = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
        if ($contentType === 'application/json') {
            if ($contentLength > 32768) {
                throw new ApiException(413, 'Request is too large.');
            }
            $raw = file_get_contents('php://input');
            $body = json_decode($raw !== false ? $raw : '', true);
            if (!is_array($body)) {
                throw new ApiException(400, 'Malformed JSON request.');
            }
            return $body;
        }
        if ($contentType === 'multipart/form-data') {
            if ($contentLength > 5_500_000) {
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
        while (ob_get_level() > 0) {
            ob_end_clean();
        }
        http_response_code($status);
        if (!headers_sent()) {
            header('Content-Type: application/json; charset=utf-8');
            header('Cache-Control: no-store');
        }
        echo json_encode($body, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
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
    private function signingSecret(): string
    {
        $secret = getenv('APP_KEY') ?: getenv('TIDB_PASSWORD') ?: getenv('DB_PASS') ?: 'mithi_fallback_secret_2026';
        return hash('sha256', 'mithi_auth_token_v1:' . $secret, true);
    }

    private function shouldUseSecureCookie(): bool
    {
        if (!empty($_SERVER['HTTPS']) && strtolower((string) $_SERVER['HTTPS']) !== 'off') {
            return true;
        }
        $forwardedProto = strtolower((string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? ''));
        if ($forwardedProto === 'https') {
            return true;
        }
        $host = strtolower((string) ($_SERVER['HTTP_HOST'] ?? ''));
        return !str_starts_with($host, 'localhost') && !str_starts_with($host, '127.0.0.1');
    }

    public function issueToken(int $userId, string $role): string
    {
        $payload = json_encode([
            'uid' => $userId,
            'role' => $role,
            'exp' => time() + (86400 * 7),
        ]);
        $b64 = rtrim(strtr(base64_encode((string) $payload), '+/', '-_'), '=');
        $sig = rtrim(strtr(base64_encode(hash_hmac('sha256', $b64, $this->signingSecret(), true)), '+/', '-_'), '=');
        return $b64 . '.' . $sig;
    }

    private function extractBearerHeader(): string
    {
        $candidates = [
            $_SERVER['HTTP_AUTHORIZATION'] ?? '',
            $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '',
        ];
        foreach ($candidates as $val) {
            if (is_string($val) && trim($val) !== '') {
                return trim($val);
            }
        }
        foreach (['getallheaders', 'apache_request_headers'] as $fn) {
            if (function_exists($fn)) {
                $headers = $fn();
                if (is_array($headers)) {
                    foreach ($headers as $k => $v) {
                        if (strtolower((string) $k) === 'authorization' && is_string($v) && trim($v) !== '') {
                            return trim($v);
                        }
                    }
                }
            }
        }
        return '';
    }

    public function verifyTokenString(?string $rawToken): ?array
    {
        if (!is_string($rawToken) || trim($rawToken) === '') {
            return null;
        }
        $token = preg_match('/^Bearer\s+(.+)$/i', trim($rawToken), $m) ? trim($m[1]) : trim($rawToken);
        if (!preg_match('/^([A-Za-z0-9\-_]+)\.([A-Za-z0-9\-_]+)$/', $token, $parts)) {
            return null;
        }
        [, $b64, $sig] = $parts;
        $expected = rtrim(strtr(base64_encode(hash_hmac('sha256', $b64, $this->signingSecret(), true)), '+/', '-_'), '=');
        if (!hash_equals($expected, $sig)) {
            return null;
        }
        $json = base64_decode(strtr($b64, '-_', '+/'), true);
        $data = is_string($json) ? json_decode($json, true) : null;
        if (!is_array($data) || empty($data['uid']) || ($data['exp'] ?? 0) < time()) {
            return null;
        }
        return [
            'user_id' => (int) $data['uid'],
            'user_role' => (string) ($data['role'] ?? 'customer'),
        ];
    }

    public function verifyBearerToken(): ?array
    {
        return $this->verifyTokenString($this->extractBearerHeader());
    }

    private function restoreFromBearerIfEmpty(): void
    {
        if (empty($_SESSION['user_id'])) {
            $tokenUser = $this->verifyBearerToken();
            if ($tokenUser !== null) {
                $_SESSION['user_id'] = $tokenUser['user_id'];
                $_SESSION['user_role'] = $tokenUser['user_role'];
            }
        }
    }

    public function start(): void
    {
        if (session_status() === PHP_SESSION_ACTIVE) {
            $this->restoreFromBearerIfEmpty();
            return;
        }

        $secure = $this->shouldUseSecureCookie();
        $sameSite = $secure ? 'None' : 'Lax';

        session_name('mithi_session');
        session_set_cookie_params([
            'lifetime' => 0,
            'path' => '/',
            'secure' => $secure,
            'httponly' => true,
            'samesite' => $sameSite,
        ]);
        ini_set('session.use_strict_mode', '1');
        ini_set('session.use_only_cookies', '1');
        session_start();

        $this->restoreFromBearerIfEmpty();
    }

    public function completeLogin(int $userId, string $role): string
    {
        $this->start();
        session_regenerate_id(true);
        $_SESSION['user_id'] = $userId;
        $_SESSION['user_role'] = $role;
        return $this->issueToken($userId, $role);
    }

    public function destroy(): void
    {
        $this->start();
        $_SESSION = [];

        if (ini_get('session.use_cookies') && !headers_sent()) {
            $cookie = session_get_cookie_params();
            setcookie(session_name(), '', [
                'expires' => time() - 42000,
                'path' => $cookie['path'] ?: '/',
                'domain' => $cookie['domain'] ?: '',
                'secure' => (bool) ($cookie['secure'] ?? $this->shouldUseSecureCookie()),
                'httponly' => true,
                'samesite' => (string) ($cookie['samesite'] ?? ($this->shouldUseSecureCookie() ? 'None' : 'Lax')),
            ]);
        }

        session_destroy();
    }
}

final class AuthService
{
    private static bool $throttleTableChecked = false;

    public function __construct(
        private PDO $database,
        private SessionManager $sessions
    ) {
        if (!self::$throttleTableChecked) {
            $this->database->exec(
                'CREATE TABLE IF NOT EXISTS login_attempts (
                    bucket_key CHAR(64) NOT NULL PRIMARY KEY,
                    attempts INT UNSIGNED NOT NULL DEFAULT 0,
                    window_started_at DATETIME NOT NULL,
                    locked_until DATETIME NULL
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'
            );
            self::$throttleTableChecked = true;
        }
    }

    public static function formatFullName(?string $firstName, ?string $lastName): string
    {
        return trim(trim((string) $firstName) . ' ' . trim((string) $lastName));
    }

    public static function nextId(PDO $database, string $table): int
    {
        $statement = $database->query("SELECT COALESCE(MAX(id), 0) + 1 FROM `{$table}`");
        return (int) ($statement ? $statement->fetchColumn() : 1);
    }

    public function beginLogin(string $identifier, string $password): ApiResult
    {
        $keys = $this->throttleKeys($identifier);
        $this->assertNotRateLimited($keys);
        $query = $this->database->prepare(
            'SELECT id, first_name, last_name, email, password_hash, LOWER(role) AS role, LOWER(status) AS account_status FROM users WHERE email = :email LIMIT 1'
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
        $token = $this->sessions->completeLogin((int) $user['id'], $user['role']);
        return new ApiResult(200, ['success' => true, 'token' => $token, 'user' => $this->publicUser($user)]);
    }

    public function signup(
        string $firstName,
        string $lastName,
        string $email,
        string $password,
        ?string $phone = null,
        string $role = 'customer'
    ): ApiResult {
        try {
            $this->database->beginTransaction();
            $nextUserId = self::nextId($this->database, 'users');
            $insertUser = $this->database->prepare(
                "INSERT INTO users (id, first_name, last_name, email, password_hash, phone, role) VALUES (:id, :first_name, :last_name, :email, :password_hash, :phone, :role)"
            );
            $insertUser->execute([
                'id' => $nextUserId,
                'first_name' => $firstName,
                'last_name' => $lastName,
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
        $token = $this->sessions->completeLogin($nextUserId, $role);
        return new ApiResult(201, [
            'success' => true,
            'message' => 'Account created.',
            'token' => $token,
            'user' => [
                'id' => $nextUserId,
                'first_name' => $firstName,
                'last_name' => $lastName,
                'name' => self::formatFullName($firstName, $lastName),
                'email' => $email,
                'phone' => $phone,
                'role' => $role,
            ],
        ]);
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
            if ($this->database->inTransaction()) {
                $this->database->rollBack();
            }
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
        $firstName = (string) ($user['first_name'] ?? '');
        $lastName = (string) ($user['last_name'] ?? '');
        return [
            'id' => (int) $user['id'],
            'first_name' => $firstName,
            'last_name' => $lastName,
            'name' => self::formatFullName($firstName, $lastName),
            'email' => $user['email'],
            'role' => $user['role'],
        ];
    }
}

final class ReviewsHandler
{
    public const MIN_CHARS = 4;
    public const MAX_CHARS = 1000;

    public function __construct(private PDO $database)
    {
    }

    public function listReviews(int $productId, ?int $viewerId): array
    {
        if ($productId <= 0) {
            throw new ApiException(422, 'Invalid product.');
        }

        $exists = $this->database->prepare("SELECT 1 FROM products WHERE id = :id AND status = 'active' LIMIT 1");
        $exists->execute(['id' => $productId]);
        if ($exists->fetchColumn() === false) {
            throw new ApiException(404, 'Product not found.');
        }

        $updatedCol = $this->hasColumn('reviews', 'updated_at') ? 'r.updated_at' : 'NULL AS updated_at';
        $imageCol = $this->hasColumn('reviews', 'image_url') ? 'r.image_url' : 'NULL AS image_url';

        $stmt = $this->database->prepare("
            SELECT r.id, r.product_id, r.user_id, r.rating, r.comment, {$imageCol}, r.created_at, {$updatedCol},
                   u.first_name, u.last_name
            FROM reviews r
            INNER JOIN users u ON u.id = r.user_id
            WHERE r.product_id = :product_id
            ORDER BY r.created_at DESC, r.id DESC
        ");
        $stmt->execute(['product_id' => $productId]);
        $rows = $stmt->fetchAll();

        $sum = 0;
        $reviews = [];
        foreach ($rows as $row) {
            $rating = (int) $row['rating'];
            $sum += $rating;
            $authorId = (int) $row['user_id'];
            $fullName = AuthService::formatFullName(
                (string) ($row['first_name'] ?? ''),
                (string) ($row['last_name'] ?? '')
            );

            $reviews[] = [
                'id' => (int) $row['id'],
                'product_id' => (int) $row['product_id'],
                'rating' => $rating,
                'comment' => (string) $row['comment'],
                'image_url' => $row['image_url'] !== null ? (string) $row['image_url'] : null,
                'created_at' => (string) $row['created_at'],
                'updated_at' => $row['updated_at'] !== null ? (string) $row['updated_at'] : null,
                'author_name' => $fullName !== '' ? $fullName : 'Customer',
                'is_owner' => $viewerId !== null && $viewerId > 0 && $viewerId === $authorId,
            ];
        }

        $count = count($reviews);
        return [
            'success' => true,
            'product_id' => $productId,
            'average_rating' => $count > 0 ? round($sum / $count, 1) : 0.0,
            'total_reviews' => $count,
            'reviews' => $reviews,
        ];
    }

    public function createReview(int $userId, array $request): array
    {
        $productId = filter_var($request['product_id'] ?? null, FILTER_VALIDATE_INT);
        if ($productId === false || $productId === null || $productId <= 0) {
            throw new ApiException(422, 'Invalid product.');
        }

        [$rating, $comment] = $this->validateRatingAndComment($request);

        $exists = $this->database->prepare("SELECT 1 FROM products WHERE id = :id AND status = 'active' LIMIT 1");
        $exists->execute(['id' => $productId]);
        if ($exists->fetchColumn() === false) {
            throw new ApiException(404, 'Product not found.');
        }

        $imageUrl = $this->saveOptionalPhoto($_FILES['photo'] ?? null);
        $hasImageUrl = $this->hasColumn('reviews', 'image_url');

        try {
            $reviewId = AuthService::nextId($this->database, 'reviews');
            $cols = ['id', 'product_id', 'user_id', 'rating', 'comment', 'created_at'];
            $vals = [':id', ':product_id', ':user_id', ':rating', ':comment', 'NOW()'];
            $params = [
                'id' => $reviewId,
                'product_id' => (int) $productId,
                'user_id' => $userId,
                'rating' => $rating,
                'comment' => $comment,
            ];

            if ($hasImageUrl) {
                $cols[] = 'image_url';
                $vals[] = ':image_url';
                $params['image_url'] = $imageUrl;
            }

            $this->database->prepare(
                'INSERT INTO reviews (' . implode(', ', $cols) . ') VALUES (' . implode(', ', $vals) . ')'
            )->execute($params);
        } catch (PDOException $error) {
            if ((string) $error->getCode() === '23000') {
                throw new ApiException(409, 'You already reviewed this product.');
            }
            throw $error;
        }

        return [
            'success' => true,
            'message' => 'Review posted.',
            'review_id' => $reviewId,
            'summary' => $this->listReviews((int) $productId, $userId),
        ];
    }

    public function updateReview(int $userId, array $request): array
    {
        $reviewId = filter_var($request['review_id'] ?? $request['id'] ?? null, FILTER_VALIDATE_INT);
        if ($reviewId === false || $reviewId === null || $reviewId <= 0) {
            throw new ApiException(422, 'Invalid review.');
        }

        [$rating, $comment] = $this->validateRatingAndComment($request);

        $find = $this->database->prepare('SELECT id, product_id, user_id FROM reviews WHERE id = :id LIMIT 1');
        $find->execute(['id' => $reviewId]);
        $row = $find->fetch();
        if (!$row) {
            throw new ApiException(404, 'Review not found.');
        }
        if ((int) $row['user_id'] !== $userId) {
            throw new ApiException(403, 'You can only edit your own review.');
        }

        $imageUrl = $this->saveOptionalPhoto($_FILES['photo'] ?? null);
        $sets = ['rating = :rating', 'comment = :comment'];
        $params = [
            'rating' => $rating,
            'comment' => $comment,
            'id' => (int) $reviewId,
            'user_id' => $userId,
        ];

        if ($this->hasColumn('reviews', 'updated_at')) {
            $sets[] = 'updated_at = NOW()';
        }
        if ($imageUrl !== null && $this->hasColumn('reviews', 'image_url')) {
            $sets[] = 'image_url = :image_url';
            $params['image_url'] = $imageUrl;
        }

        $this->database->prepare(
            'UPDATE reviews SET ' . implode(', ', $sets) . ' WHERE id = :id AND user_id = :user_id'
        )->execute($params);

        return [
            'success' => true,
            'message' => 'Review updated.',
            'review_id' => (int) $reviewId,
            'summary' => $this->listReviews((int) $row['product_id'], $userId),
        ];
    }

    public function deleteReview(int $userId, array $request): array
    {
        $reviewId = filter_var($request['review_id'] ?? $request['id'] ?? null, FILTER_VALIDATE_INT);
        if ($reviewId === false || $reviewId === null || $reviewId <= 0) {
            throw new ApiException(422, 'Invalid review.');
        }

        $find = $this->database->prepare('SELECT id, product_id, user_id FROM reviews WHERE id = :id LIMIT 1');
        $find->execute(['id' => $reviewId]);
        $row = $find->fetch();
        if (!$row) {
            throw new ApiException(404, 'Review not found.');
        }
        if ((int) $row['user_id'] !== $userId) {
            throw new ApiException(403, 'You can only delete your own review.');
        }

        $this->database->prepare('DELETE FROM reviews WHERE id = :id AND user_id = :user_id')
            ->execute(['id' => (int) $reviewId, 'user_id' => $userId]);

        return [
            'success' => true,
            'message' => 'Review deleted.',
            'review_id' => (int) $reviewId,
            'summary' => $this->listReviews((int) $row['product_id'], $userId),
        ];
    }

    /**
     * @return array{0: int, 1: string}
     */
    private function validateRatingAndComment(array $request): array
    {
        $rating = filter_var($request['rating'] ?? null, FILTER_VALIDATE_INT);
        if ($rating === false || $rating === null || $rating < 1 || $rating > 5) {
            throw new ApiException(422, 'Choose a rating from 1 to 5 stars.');
        }

        $comment = is_string($request['comment'] ?? null) ? trim($request['comment']) : '';
        $len = mb_strlen($comment);
        if ($len < self::MIN_CHARS || $len > self::MAX_CHARS) {
            throw new ApiException(422, 'Comment must be ' . self::MIN_CHARS . ' to ' . self::MAX_CHARS . ' characters.');
        }

        return [(int) $rating, $comment];
    }

    private function envValue(string $key): string
    {
        $val = getenv($key);
        if (is_string($val) && trim($val) !== '') {
            return trim($val);
        }
        if (isset($_ENV[$key]) && is_string($_ENV[$key]) && trim($_ENV[$key]) !== '') {
            return trim($_ENV[$key]);
        }
        if (isset($_SERVER[$key]) && is_string($_SERVER[$key]) && trim($_SERVER[$key]) !== '') {
            return trim($_SERVER[$key]);
        }
        return '';
    }

    private function saveOptionalPhoto(?array $file): ?string
    {
        if ($file === null || ($file['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) {
            return null;
        }
        if (($file['error'] ?? UPLOAD_ERR_OK) !== UPLOAD_ERR_OK) {
            throw new ApiException(422, 'Could not upload review photo.');
        }
        if (!isset($file['tmp_name'], $file['size']) || (int) $file['size'] < 1 || (int) $file['size'] > 5_242_880) {
            throw new ApiException(422, 'The review photo must be 5 MB or smaller.');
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
            || $dimensions[0] > 8000
            || $dimensions[1] > 8000
        ) {
            throw new ApiException(422, 'Use a valid JPEG, PNG, or WebP photo.');
        }

        $cloudName = $this->envValue('CLOUDINARY_CLOUD_NAME');
        $apiKey = $this->envValue('CLOUDINARY_API_KEY');
        $apiSecret = $this->envValue('CLOUDINARY_API_SECRET');
        $uploadPreset = $this->envValue('CLOUDINARY_UPLOAD_PRESET');

        if ($cloudName === '' && ($apiKey === '' || $apiSecret === '')) {
            $cloudinaryUrl = $this->envValue('CLOUDINARY_URL');
            if ($cloudinaryUrl !== '' && preg_match('#^cloudinary://([^:]+):([^@]+)@([^/?]+)#i', $cloudinaryUrl, $m)) {
                $apiKey = urldecode($m[1]);
                $apiSecret = urldecode($m[2]);
                $cloudName = $m[3];
            }
        }

        if ($cloudName === '') {
            throw new ApiException(500, 'Cloudinary cloud name is not configured on the server.');
        }
        if (!function_exists('curl_init') || !class_exists('CURLFile')) {
            throw new ApiException(500, 'PHP cURL extension is required for Cloudinary uploads.');
        }

        $folder = 'mithi/reviews';
        $originalName = (string) ($file['name'] ?? ('review.' . $allowed[$mime]));
        $postFields = [
            'file' => new CURLFile($tmp, $mime, $originalName),
            'folder' => $folder,
        ];

        if ($apiKey !== '' && $apiSecret !== '') {
            $timestamp = time();
            $postFields['api_key'] = $apiKey;
            $postFields['timestamp'] = (string) $timestamp;
            $postFields['signature'] = sha1("folder={$folder}&timestamp={$timestamp}" . $apiSecret);
        } elseif ($uploadPreset !== '') {
            $postFields['upload_preset'] = $uploadPreset;
        } else {
            throw new ApiException(500, 'Cloudinary credentials or upload preset are not configured.');
        }

        $ch = curl_init("https://api.cloudinary.com/v1_1/{$cloudName}/image/upload");
        if ($ch === false) {
            throw new ApiException(502, 'Could not initialize Cloudinary upload.');
        }

        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $postFields,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 30,
        ]);

        $raw = curl_exec($ch);
        $curlErr = curl_error($ch);
        $httpCode = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        if ($raw === false || $curlErr !== '') {
            error_log('Cloudinary review upload cURL error: ' . $curlErr);
            throw new ApiException(502, 'Could not reach Cloudinary image service.');
        }

        $decoded = json_decode((string) $raw, true);
        $secureUrl = is_array($decoded) ? trim((string) ($decoded['secure_url'] ?? '')) : '';

        if ($httpCode < 200 || $httpCode >= 300 || $secureUrl === '') {
            $cloudMsg = is_array($decoded) && !empty($decoded['error']['message'])
                ? (string) $decoded['error']['message']
                : 'Cloudinary rejected the review photo.';
            error_log("Cloudinary review upload failed ({$httpCode}): {$cloudMsg}");
            throw new ApiException(502, $cloudMsg);
        }

        return $secureUrl;
    }

    private function hasColumn(string $table, string $column): bool
    {
        $stmt = $this->database->prepare("SHOW COLUMNS FROM `{$table}` LIKE :column_name");
        $stmt->execute(['column_name' => $column]);
        return $stmt->fetch() !== false;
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
            return $this->saveProfilePhoto(Database::connect(), (int) $userId, $request);
        }
        if (in_array($action, ['store_follow_status', 'store_follow', 'store_message'], true)) {
            return $this->storeEngagement($action, $request);
        }
        if (in_array($action, ['review_list', 'review', 'review_update', 'review_delete'], true)) {
            $sessions = new SessionManager();
            $sessions->start();
            $viewerId = filter_var($_SESSION['user_id'] ?? null, FILTER_VALIDATE_INT);
            $userId = ($viewerId !== false && $viewerId !== null && $viewerId > 0) ? (int) $viewerId : null;
            $reviews = new ReviewsHandler(Database::connect());

            if ($action === 'review_list') {
                $productId = filter_var($request['product_id'] ?? ($_GET['product_id'] ?? null), FILTER_VALIDATE_INT);
                return new ApiResult(
                    200,
                    $reviews->listReviews(($productId !== false && $productId !== null) ? (int) $productId : 0, $userId)
                );
            }
            if ($userId === null) {
                throw new ApiException(401, 'Please log in to manage reviews.');
            }
            if ($action === 'review') {
                return new ApiResult(201, $reviews->createReview($userId, $request));
            }
            if ($action === 'review_update') {
                return new ApiResult(200, $reviews->updateReview($userId, $request));
            }
            return new ApiResult(200, $reviews->deleteReview($userId, $request));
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
                $wishlistId = AuthService::nextId($database, 'wishlist');
                $database->prepare(
                    'INSERT INTO wishlist (id, user_id, product_id)
                     SELECT :id, :user_id, :product_id
                     WHERE NOT EXISTS (
                         SELECT 1 FROM wishlist
                         WHERE user_id = :check_user_id AND product_id = :check_product_id
                     )'
                )->execute([
                    'id' => $wishlistId,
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

            $firstName = AuthValidator::name($request['first_name'] ?? $request['firstName'] ?? null);
            $lastName = AuthValidator::name($request['last_name'] ?? $request['lastName'] ?? null);

            if ($firstName === null || $lastName === null) {
                $legacyName = AuthValidator::name($request['name'] ?? null);
                if ($legacyName === null) {
                    throw new ApiException(422, 'Enter a valid first and last name using letters only (up to 50 characters each).');
                }
                $parts = preg_split('/\s+/', $legacyName, 2) ?: [];
                $firstName = $parts[0] ?? '';
                $lastName = $parts[1] ?? '';
                if ($firstName === '' || $lastName === '') {
                    throw new ApiException(422, 'Enter both a first name and last name.');
                }
            }

            $database->prepare('UPDATE users SET first_name = :first_name, last_name = :last_name WHERE id = :id')
                ->execute([
                    'first_name' => $firstName,
                    'last_name' => $lastName,
                    'id' => $userId,
                ]);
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

    private function tableColumns(PDO $database, string $table): array
    {
        $statement = $database->query("SHOW COLUMNS FROM `{$table}`");
        return $statement === false ? [] : $statement->fetchAll(PDO::FETCH_COLUMN);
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

    private function saveProfilePhoto(PDO $database, int $userId, array $request = []): ApiResult
    {
        Database::ensureProfileImage($database);

        $cloudUrl = trim((string) ($request['profile_image_url'] ?? ''));
        if ($cloudUrl !== '') {
            $cloudName = trim((string) (getenv('CLOUDINARY_CLOUD_NAME') ?: ($_ENV['CLOUDINARY_CLOUD_NAME'] ?? '')));
            $validHost = preg_match('#^https://res\.cloudinary\.com/[A-Za-z0-9_-]+/image/upload/.+#', $cloudUrl) === 1;
            $matchesCloud = $cloudName === '' || str_contains($cloudUrl, "res.cloudinary.com/{$cloudName}/");
            if (!$validHost || !$matchesCloud) {
                throw new ApiException(422, 'Invalid Cloudinary image URL.');
            }

            $database->prepare('UPDATE users SET profile_image_url = :url WHERE id = :id')
                ->execute(['url' => $cloudUrl, 'id' => $userId]);

            return new ApiResult(200, $this->profilePayload($database, $userId));
        }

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
            'SELECT id, first_name, last_name, email, phone, profile_image_url, LOWER(role) AS role, created_at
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
        $addressCols = $this->tableColumns($database, 'addresses');
        $hasSplitName = in_array('first_name', $addressCols, true) && in_array('last_name', $addressCols, true);
        $hasFullName = in_array('full_name', $addressCols, true);

        $selectParts = ['label'];
        if ($hasSplitName) {
            $selectParts[] = 'first_name';
            $selectParts[] = 'last_name';
        }
        if ($hasFullName) {
            $selectParts[] = 'full_name';
        }
        $selectParts = array_merge($selectParts, ['phone', 'region', 'province', 'city', 'barangay', 'postal_code', 'street']);
        if ($details) {
            $selectParts = array_merge($selectParts, ['house_no', 'subdivision', 'landmark']);
        }

        $addressQuery = $database->prepare(
            'SELECT ' . implode(', ', $selectParts) . '
             FROM addresses WHERE user_id = :id ORDER BY is_default DESC, id DESC LIMIT 1'
        );
        $addressQuery->execute(['id' => $userId]);
        $row = $addressQuery->fetch();
        $address = null;
        if ($row !== false) {
            $addrFirst = (string) ($row['first_name'] ?? '');
            $addrLast = (string) ($row['last_name'] ?? '');
            $formattedName = $hasSplitName
                ? AuthService::formatFullName($addrFirst, $addrLast)
                : (string) ($row['full_name'] ?? '');
            $address = [
                'label' => $row['label'],
                'first_name' => $addrFirst,
                'last_name' => $addrLast,
                'full_name' => $formattedName,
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
        }

        $phone = (string) ($user['phone'] ?? '');
        $firstName = (string) ($user['first_name'] ?? '');
        $lastName = (string) ($user['last_name'] ?? '');

        return [
            'success' => true,
            'user' => [
                'id' => (int) $user['id'],
                'first_name' => $firstName,
                'last_name' => $lastName,
                'name' => AuthService::formatFullName($firstName, $lastName),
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
        $senderQuery = $database->prepare('SELECT first_name, last_name FROM users WHERE id = :id LIMIT 1');
        $senderQuery->execute(['id' => $userId]);
        $senderRow = $senderQuery->fetch() ?: [];
        $senderName = AuthService::formatFullName(
            $senderRow['first_name'] ?? '',
            $senderRow['last_name'] ?? ''
        );
        $notifId = AuthService::nextId($database, 'notifications');
        $database->prepare(
            'INSERT INTO notifications (id, user_id, title, message, kind)
             VALUES (:id, :user_id, :title, :message, :kind)'
        )->execute([
            'id' => $notifId,
            'user_id' => (int) $store['owner_id'],
            'title' => 'Message from ' . ($senderName !== '' ? $senderName : 'Customer'),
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

            $nameQuery = $database->prepare('SELECT first_name, last_name FROM users WHERE id = :id LIMIT 1');
            $nameQuery->execute(['id' => $userId]);
            $nameRow = $nameQuery->fetch() ?: [];
            $firstName = trim((string) ($nameRow['first_name'] ?? ''));
            $lastName = trim((string) ($nameRow['last_name'] ?? ''));

            $existing = $database->prepare(
                'SELECT id FROM addresses WHERE user_id = :id ORDER BY is_default DESC, id DESC LIMIT 1'
            );
            $existing->execute(['id' => $userId]);
            $addressId = $existing->fetchColumn();
            $details = Database::ensureAddressDetails($database);
            $addressCols = $this->tableColumns($database, 'addresses');
            $hasSplitName = in_array('first_name', $addressCols, true) && in_array('last_name', $addressCols, true);

            if ($addressId !== false) {
                $assignments = [];
                $params = [
                    'phone' => $phone,
                    'region' => $data['region'],
                    'province' => $data['province'],
                    'city' => $data['city'],
                    'barangay' => $data['barangay'],
                    'postal_code' => $data['postal_code'],
                    'street' => $data['street'],
                    'id' => $addressId,
                    'user_id' => $userId,
                ];
                if ($hasSplitName) {
                    $assignments[] = 'first_name = :first_name';
                    $assignments[] = 'last_name = :last_name';
                    $params['first_name'] = $firstName;
                    $params['last_name'] = $lastName;
                }
                $assignments[] = 'phone = :phone';
                $assignments[] = 'region = :region';
                $assignments[] = 'province = :province';
                $assignments[] = 'city = :city';
                $assignments[] = 'barangay = :barangay';
                $assignments[] = 'postal_code = :postal_code';
                $assignments[] = 'street = :street';
                $assignments[] = 'is_default = 1';
                if ($details) {
                    $assignments[] = 'house_no = NULL';
                    $assignments[] = 'subdivision = NULL';
                    $assignments[] = 'landmark = NULL';
                }
                $database->prepare(
                    'UPDATE addresses SET ' . implode(', ', $assignments) . ' WHERE id = :id AND user_id = :user_id'
                )->execute($params);
            } else {
                $newAddressId = AuthService::nextId($database, 'addresses');
                $columns = ['id', 'user_id', 'label'];
                $placeholders = [':id', ':user_id', "'Home'"];
                $params = [
                    'id' => $newAddressId,
                    'user_id' => $userId,
                    'phone' => $phone,
                    'region' => $data['region'],
                    'province' => $data['province'],
                    'city' => $data['city'],
                    'barangay' => $data['barangay'],
                    'postal_code' => $data['postal_code'],
                    'street' => $data['street'],
                ];
                if ($hasSplitName) {
                    $columns[] = 'first_name';
                    $columns[] = 'last_name';
                    $placeholders[] = ':first_name';
                    $placeholders[] = ':last_name';
                    $params['first_name'] = $firstName;
                    $params['last_name'] = $lastName;
                }
                $columns = array_merge($columns, ['phone', 'region', 'province', 'city', 'barangay', 'postal_code', 'street', 'is_default']);
                $placeholders = array_merge($placeholders, [':phone', ':region', ':province', ':city', ':barangay', ':postal_code', ':street', '1']);
                $database->prepare(
                    'INSERT INTO addresses (' . implode(', ', $columns) . ') VALUES (' . implode(', ', $placeholders) . ')'
                )->execute($params);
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