<?php
declare(strict_types=1);

final class DeliveryWebhook
{
    private const MAX_BODY = 8192;

    private static function respond(int $status, array $body): never
    {
        http_response_code($status);
        echo json_encode($body, JSON_INVALID_UTF8_SUBSTITUTE);
        exit;
    }

    private static function reject(int $status, string $message): never
    {
        self::respond($status, ['success' => false, 'message' => $message]);
    }

    public static function run(): never
    {
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
            header('Allow: POST');
            self::reject(405, 'Method not allowed.');
        }
        // Explicit process environment only. Never use a source-code fallback.
        $secret = getenv('MITHI_WEBHOOK_SECRET');
        if (getenv('MITHI_WEBHOOK_ENABLED') !== '1' || !is_string($secret) || strlen($secret) < 32) {
            self::reject(503, 'Webhook unavailable.');
        }
        $provided = $_SERVER['HTTP_X_WEBHOOK_SECRET'] ?? '';
        if (!is_string($provided) || !hash_equals($secret, $provided)) {
            self::reject(401, 'Unauthorized webhook request.');
        }
        $type = strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0]));
        if ($type !== 'application/json') {
            self::reject(415, 'Use application/json.');
        }
        $raw = file_get_contents('php://input', false, null, 0, self::MAX_BODY + 1);
        if ($raw === false || strlen($raw) > self::MAX_BODY) {
            self::reject(413, 'Payload too large or unreadable.');
        }
        try {
            $object = json_decode($raw, false, 16, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            self::reject(400, 'Invalid JSON payload.');
        }
        if (!$object instanceof stdClass) self::reject(400, 'Expected a JSON object.');
        $input = get_object_vars($object);
        $limits = ['order_no'=>80, 'status'=>32, 'carrier'=>100, 'tracking_no'=>80, 'note'=>255];
        if (array_diff_key($input, $limits)) self::reject(422, 'Unsupported payload fields.');
        $values = [];
        foreach ($limits as $key => $limit) {
            $value = array_key_exists($key, $input) ? $input[$key] : '';
            if (!is_string($value) || strlen($value) > $limit || preg_match('/[\x00-\x1F\x7F]/', $value)) {
                self::reject(422, 'Invalid field: '.$key);
            }
            $values[$key] = trim($value);
        }
        $status = strtolower($values['status']);
        if ($values['order_no'] === '' || !in_array($status, ['to_ship','shipped','out_for_delivery','delivered'], true)) {
            self::reject(422, 'Provide a valid order number and status.');
        }
        try {
            require_once __DIR__.'/database.php';
            require_once __DIR__.'/OrderDeliveryUpdater.php';
            $pdo = Database::connect();
            // The updater locks the parent and rejects nonlegacy shipments inside its transaction.
            $result = OrderDeliveryUpdater::update($pdo, $values['order_no'], $status,
                $values['carrier'], $values['tracking_no'], $values['note'], null);
            self::respond(200, ['success'=>true, 'data'=>$result]);
        } catch (Throwable $e) {
            $code = (int)$e->getCode();
            $messages = [403=>'Update forbidden.',404=>'Order not found.',409=>'Update conflicts with current delivery state.',422=>'Invalid delivery update.'];
            if (!$e instanceof PDOException && isset($messages[$code])) self::reject($code, $messages[$code]);
            error_log('Delivery webhook failed: '.get_class($e));
            self::reject(500, 'Unable to process delivery update.');
        }
    }
}

DeliveryWebhook::run();
