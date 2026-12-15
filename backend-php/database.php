<?php
declare(strict_types=1);

if (!headers_sent()) {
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
}

if (strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? '')) === 'OPTIONS') {
    http_response_code(204);
    exit;
}

$envFile = __DIR__ . '/.env';
if (is_file($envFile) && is_readable($envFile)) {
    foreach (file($envFile, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $line) {
        $line = trim($line);
        if ($line === '' || strpos($line, '#') === 0 || strpos($line, '=') === false) {
            continue;
        }
        [$k, $v] = explode('=', $line, 2);
        $k = trim($k);
        $v = trim($v, " \t\n\r\0\x0B\"'");
        if ($k !== '' && getenv($k) === false) {
            putenv("{$k}={$v}");
        }
    }
}

final class Database
{
    private static ?PDO $connection = null;

    public static function connect(): PDO
    {
        if (self::$connection instanceof PDO) {
            return self::$connection;
        }

        $host = getenv('DB_HOST') ?: 'gateway01.ap-southeast-1.prod.aws.tidbcloud.com';
        $port = getenv('DB_PORT') ?: '4000';
        $name = getenv('DB_NAME') ?: 'mithi_v2';
        $user = getenv('DB_USER') ?: '323ib8gqNPJCmo6.root';
        $password = getenv('DB_PASSWORD') ?: '';

        if ($name === '' || $user === '') {
            throw new RuntimeException('Database configuration is incomplete.');
        }

        $options = [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => true,
        ];
        $caPath = __DIR__ . '/isrgrootx1.pem';
        if (is_file($caPath) && is_readable($caPath)) {
            $options[PDO::MYSQL_ATTR_SSL_CA] = $caPath;
        }

        $connection = new PDO(
            "mysql:host={$host};port={$port};dbname={$name};charset=utf8mb4",
            $user,
            $password,
            $options
        );
        $connection->exec("SET time_zone = '+00:00'");
        self::$connection = $connection;

        return $connection;
    }

    public static function ensureAddressDetails(PDO $connection): bool
    {
        static $available = null;
        if ($available !== null) {
            return $available;
        }
        try {
            if ($connection->query("SHOW COLUMNS FROM addresses LIKE 'house_no'")->fetch() === false) {
                $connection->exec(
                    'ALTER TABLE addresses
                    ADD COLUMN house_no VARCHAR(50) NULL AFTER street,
                    ADD COLUMN subdivision VARCHAR(100) NULL AFTER house_no,
                    ADD COLUMN landmark VARCHAR(100) NULL AFTER subdivision'
                );
            }
            $available = true;
        } catch (Throwable $error) {
            $available = false;
            try {
                $available = $connection->query("SHOW COLUMNS FROM addresses LIKE 'house_no'")->fetch() !== false;
            } catch (Throwable $retryError) {
                $available = false;
            }
            if (!$available) {
                error_log('Address detail columns unavailable: ' . $error->getMessage());
            }
        }
        return $available;
    }

    public static function ensureProfileImage(PDO $connection): void
    {
        if ($connection->query("SHOW COLUMNS FROM users LIKE 'profile_image_url'")->fetch() === false) {
            $connection->exec('ALTER TABLE users ADD COLUMN profile_image_url VARCHAR(255) NULL');
        }
    }

    public static function ensureStoreFollowers(PDO $connection): void
    {
        $connection->exec(
            'CREATE TABLE IF NOT EXISTS store_followers (
                store_id INT NOT NULL,
                user_id INT NOT NULL,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (store_id, user_id),
                KEY idx_store_followers_user (user_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'
        );
    }

    public static function couponStoreScopeAvailable(PDO $connection): bool
    {
        return $connection->query("SHOW COLUMNS FROM coupons LIKE 'store_id'")->fetch() !== false;
    }

    public static function ensureCouponStoreScope(PDO $connection): void
    {
        static $available = false;
        if ($available) {
            return;
        }

        try {
            if (!self::couponStoreScopeAvailable($connection)) {
                $connection->exec('ALTER TABLE coupons ADD COLUMN store_id INT NULL DEFAULT NULL');
            }
            if (!self::couponStoreScopeAvailable($connection)) {
                throw new RuntimeException('The coupon store scope column was not created.');
            }
            $available = true;
        } catch (Throwable $error) {
            error_log('Coupon store scope unavailable: ' . $error->getMessage());
            throw new RuntimeException('Shop vouchers are not available until the database update is applied.', 0, $error);
        }
    }
}
