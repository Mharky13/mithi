<?php
declare(strict_types=1);

require_once __DIR__ . '/database.php';
require_once __DIR__ . '/OrderDeliveryUpdater.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$expectedSecret = getenv('MITHI_WEBHOOK_SECRET') ?: 'MITHI_PARTNER_SECRET_2026';
$providedSecret = $_SERVER['HTTP_X_WEBHOOK_SECRET'] ?? '';

if (!hash_equals($expectedSecret, $providedSecret)) {
    http_response_code(401);
    echo json_encode(['success' => false, 'message' => 'Unauthorized webhook request.']);
    exit;
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'message' => 'Method not allowed.']);
    exit;
}

$input = json_decode(file_get_contents('php://input') ?: '', true);
if (!is_array($input)) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => 'Invalid JSON payload.']);
    exit;
}

try {
    $pdo = Database::connect();
    $result = OrderDeliveryUpdater::update(
        $pdo,
        (string) ($input['order_no'] ?? ''),
        (string) ($input['status'] ?? ''),
        (string) ($input['carrier'] ?? ''),
        (string) ($input['tracking_no'] ?? ''),
        (string) ($input['note'] ?? ''),
        null
    );
    echo json_encode(['success' => true, 'data' => $result]);
} catch (Throwable $e) {
    $code = $e->getCode();
    http_response_code(($code >= 400 && $code < 500) ? $code : 500);
    echo json_encode(['success' => false, 'message' => $e->getMessage()]);
}
