<?php
declare(strict_types=1);

final class DatabaseConnectionConfig
{
    private const KEYS = ['DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASSWORD'];
    private const SHIPMENT_FLAG = 'MITHI_MULTI_SELLER_SHIPMENTS';

    public static function resolve(string|false $mode, string $sapi, callable $readLocal, callable $readProcess): array
    {
        if ($mode !== 'local' && $mode !== 'hosted' && $mode !== 'integration-test') {
            throw new RuntimeException('Set a valid MITHI_DB_MODE before using the database.');
        }

        foreach (['DB_DSN', 'DATABASE_URL', 'DB_SOCKET', 'DB_UNIX_SOCKET'] as $key) {
            if ($readProcess($key) !== false) {
                throw new RuntimeException('Conflicting database connection settings.');
            }
        }

        if ($mode === 'integration-test') {
            $settings = [
                'DB_HOST' => '127.0.0.1',
                'DB_PORT' => '3306',
                'DB_NAME' => 'mithi_integration_test',
                'DB_USER' => 'mithi_integration_runner',
            ];
            $password = $readProcess('MITHI_INTEGRATION_DB_PASSWORD');
            $httpPort = $_SERVER['SERVER_PORT'] ?? '';
            $http = $sapi === 'cli-server'
                && in_array($httpPort, ['8001', '8002'], true)
                && $readProcess('MITHI_INTEGRATION_HTTP') === '127.0.0.1:' . $httpPort
                && ($_SERVER['REMOTE_ADDR'] ?? '') === '127.0.0.1';
            if (($sapi !== 'cli' && !$http) || !is_string($password)
                || !preg_match('/\A[0-9a-f]{64}\z/', $password)
                || $readProcess('DB_PASSWORD') !== false
                || $readProcess(self::SHIPMENT_FLAG) !== false) {
                throw new RuntimeException('Invalid integration test configuration.');
            }
            foreach ($settings as $key => $value) {
                $inherited = $readProcess($key);
                if ($inherited !== false && $inherited !== $value) {
                    throw new RuntimeException('Conflicting integration test settings.');
                }
            }
            $settings['DB_PASSWORD'] = $password;
            return ['local' => false, 'test' => true, 'settings' => $settings, 'shipment_flag' => '1'];
        }

        if ($mode === 'local') {
            $settings = self::parseLocal($readLocal());
            foreach (self::KEYS as $key) {
                $inherited = $readProcess($key);
                if ($inherited !== false && $inherited !== ($settings[$key] ?? null)) {
                    throw new RuntimeException('Conflicting local database settings.');
                }
            }
            $processFlag = $readProcess(self::SHIPMENT_FLAG);
            $fileFlag = $settings[self::SHIPMENT_FLAG] ?? null;
            if ($fileFlag !== null && $processFlag !== false && $fileFlag !== $processFlag) {
                throw new RuntimeException('Conflicting local shipment feature settings.');
            }
            $flag = $fileFlag ?? ($processFlag === false ? '0' : $processFlag);
            if ($flag !== '0' && $flag !== '1') {
                throw new RuntimeException('Invalid local shipment feature setting.');
            }
            if (($settings['DB_HOST'] ?? null) !== '127.0.0.1'
                || ($settings['DB_PORT'] ?? null) !== '3306'
                || ($settings['DB_NAME'] ?? null) !== 'mithi_dev'
                || ($settings['DB_USER'] ?? null) !== 'root'
                || !array_key_exists('DB_PASSWORD', $settings)) {
                throw new RuntimeException('Invalid or incomplete local database configuration.');
            }

            return ['local' => true, 'settings' => $settings, 'shipment_flag' => $flag];
        }

        if (!in_array($sapi, ['apache2handler', 'fpm-fcgi', 'cgi-fcgi'], true)) {
            throw new RuntimeException('Hosted database mode requires a supported web server.');
        }
        $flag = $readProcess(self::SHIPMENT_FLAG);
        if ($flag !== false && $flag !== '0') {
            throw new RuntimeException('The local shipment feature must be disabled in hosted mode.');
        }

        $settings = [];
        foreach (self::KEYS as $key) {
            $value = $readProcess($key);
            if ($value === false || $value === '' || preg_match('/[\x00-\x1F\x7F]/', $value)) {
                throw new RuntimeException('Hosted database configuration is incomplete or invalid.');
            }
            $settings[$key] = $value;
        }
        $host = $settings['DB_HOST'];
        $port = $settings['DB_PORT'];
        if (!str_contains($host, '.') || str_ends_with($host, '.')
            || !filter_var($host, FILTER_VALIDATE_DOMAIN, FILTER_FLAG_HOSTNAME)
            || filter_var($host, FILTER_VALIDATE_IP)
            || !preg_match('/^[1-9][0-9]{0,4}$/D', $port) || (int) $port > 65535
            || !preg_match('/^[a-zA-Z0-9_]+$/D', $settings['DB_NAME'])
            || !preg_match('/^[a-zA-Z0-9_.-]+$/D', $settings['DB_USER'])) {
            throw new RuntimeException('Hosted database configuration is invalid.');
        }

        return ['local' => false, 'settings' => $settings, 'shipment_flag' => '0'];
    }

    private static function parseLocal(string|false $contents): array
    {
        if ($contents === false || strlen($contents) > 16384) {
            throw new RuntimeException('Local database configuration is missing or unreadable.');
        }

        $settings = [];
        foreach (preg_split('/\r\n|\n|\r/', $contents) as $line) {
            $line = trim($line, " \t");
            if ($line === '' || str_starts_with($line, '#')) continue;

            if (!preg_match('/^([A-Z][A-Z0-9_]*)[ \t]*=[ \t]*(.*)$/D', $line, $match)) {
                throw new RuntimeException('Local database configuration is malformed.');
            }

            [, $key, $value] = $match;
            if ((!in_array($key, self::KEYS, true) && $key !== self::SHIPMENT_FLAG)
                || array_key_exists($key, $settings)
                || preg_match('/[\x00-\x1F\x7F]/', $value)) {
                throw new RuntimeException('Local database configuration is malformed or ambiguous.');
            }
            if (preg_match('/^(?:"([^"]*)"|\'([^\']*)\')$/D', $value, $quoted, PREG_UNMATCHED_AS_NULL)) {
                $value = $quoted[1] ?? $quoted[2];
            } elseif (preg_match('/[\s#"\'\x60]/', $value)) {
                throw new RuntimeException('Local database configuration is malformed.');
            }

            $settings[$key] = $value;
        }
        return $settings;
    }
}
