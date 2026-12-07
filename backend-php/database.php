<?php
$allowedOrigins = [
    'https://mithi-app.onrender.com',
    'http://localhost:5173',
];
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if (in_array($origin, $allowedOrigins, true)) {
    header("Access-Control-Allow-Origin: $origin");
    header('Access-Control-Allow-Credentials: true');
    header('Vary: Origin');
}
header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With, X-CSRF-Token');
header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');


if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
    http_response_code(200);
    exit;
}


require_once __DIR__ . '/DatabaseConnectionConfig.php';

final class Database
{
    public static function connect(): PDO
    {
        try {
            $config = DatabaseConnectionConfig::resolve(
                getenv('MITHI_DB_MODE', true),
                PHP_SAPI,
                static function (): string|false {
                    $path = dirname(__DIR__) . '/.env.local';
                    return is_file($path) && is_readable($path) ? @file_get_contents($path, false, null, 0, 16385) : false;
                },
                static fn(string $name): string|false => getenv($name, true)
            );
        } catch (RuntimeException) {
            throw new RuntimeException('Database configuration is unavailable or invalid.');
        }

        $settings = $config['settings'];
        $options = [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => true,
        ];
        if (!$config['local'] && empty($config['test'])) {
            $ca = __DIR__ . '/isrgrootx1.pem';
            if (!is_file($ca) || !is_readable($ca)) {
                throw new RuntimeException('Hosted database TLS verification is unavailable.');
            }
            $options[PDO::MYSQL_ATTR_SSL_CA] = $ca;
            $options[PDO::MYSQL_ATTR_SSL_VERIFY_SERVER_CERT] = true;
        }

        $host = $settings['DB_HOST'];
        $port = $settings['DB_PORT'];
        $name = $settings['DB_NAME'];
        try {
            $connection = new PDO(
                "mysql:host={$host};port={$port};dbname={$name};charset=utf8mb4",
                $settings['DB_USER'],
                $settings['DB_PASSWORD'],
                $options
            );
            $connection->exec("SET time_zone = '+00:00'");
        } catch (PDOException) {
            throw new RuntimeException('Database connection is unavailable.');
        }

        if (!empty($config['test'])) {
            self::requireIntegrationTestConnection($connection);
        }

        if ($config['local']) {
            // Preserve the checkout gate inputs without publishing the database password.
            foreach (['DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER'] as $key) {
                putenv($key . '=' . $settings[$key]);
            }
            putenv('MITHI_MULTI_SELLER_SHIPMENTS=' . $config['shipment_flag']);
        }

        return $connection;
    }

    public static function requireIntegrationTestConnection(PDO $connection): void
    {
        $identity = $connection->query(
            'SELECT DATABASE() AS db, CURRENT_USER() AS account, @@hostname AS hostname, @@port AS port, VERSION() AS version'
        )->fetch();
        if (getenv('MITHI_DB_MODE', true) !== 'integration-test'
            || ($identity['db'] ?? '') !== 'mithi_integration_test'
            || ($identity['account'] ?? '') !== 'mithi_integration_runner@127.0.0.1'
            || strcasecmp((string) ($identity['hostname'] ?? ''), (string) gethostname()) !== 0
            || (int) ($identity['port'] ?? 0) !== 3306
            || !str_contains((string) ($identity['version'] ?? ''), 'MariaDB')) {
            throw new RuntimeException('Unexpected integration test database identity.');
        }

        $scope = ' ON `mithi\_integration\_test`.* TO ';
        $privileges = [];
        foreach ($connection->query('SHOW GRANTS')->fetchAll(PDO::FETCH_COLUMN) as $grant) {
            if (str_starts_with($grant, 'GRANT USAGE ON *.* TO ') && !str_contains($grant, 'WITH GRANT OPTION')) {
                continue;
            }
            if (!str_contains($grant, $scope) || str_contains($grant, 'WITH GRANT OPTION')) {
                throw new RuntimeException('Unexpected integration test database privileges.');
            }
            [$prefix] = explode($scope, $grant, 2);
            $privileges = array_merge($privileges, explode(', ', substr($prefix, strlen('GRANT '))));
        }
        sort($privileges);
        if ($privileges !== ['CREATE', 'DELETE', 'INSERT', 'SELECT', 'TRIGGER', 'UPDATE']) {
            throw new RuntimeException('Unexpected integration test database privileges.');
        }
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
}
