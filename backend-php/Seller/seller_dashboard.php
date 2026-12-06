<?php
declare(strict_types=1);

require_once __DIR__ . '/../database.php';
require_once __DIR__ . '/../Auth.php';
require_once __DIR__ . '/OrderDeliveryUpdater.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function dashRespond(int $status, array $body): never
{
    http_response_code($status);
    echo json_encode($body);
    exit;
}

$sessions = new SessionManager();
$sessions->start();
$userId = filter_var($_SESSION['user_id'] ?? null, FILTER_VALIDATE_INT);
if ($userId === false || $userId === null || $userId <= 0) {
    dashRespond(401, ['success' => false, 'message' => 'Please log in first.']);
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET') {
    header('Allow: GET');
    dashRespond(405, ['success' => false, 'message' => 'Use a GET request.']);
}

try {
    $db = Database::connect();

    $storeStmt = $db->prepare(
        'SELECT id, name, description, region, logo_url, status FROM stores WHERE owner_id = :id ORDER BY id ASC LIMIT 1'
    );
    $storeStmt->execute(['id' => $userId]);
    $store = $storeStmt->fetch();
    if ($store === false) {
        dashRespond(200, [
            'success' => true,
            'data' => [
                'store' => null,
                'product_count' => 0,
                'order_count' => 0,
                'pending_orders' => 0,
                'revenue' => 0.0,
                'low_stock' => [],
                'recent_orders' => [],
            ],
        ]);
    }
    $storeId = (int) $store['id'];

    $productStmt = $db->prepare("SELECT COUNT(*) FROM products WHERE store_id = :s AND status <> 'inactive'");
    $productStmt->execute(['s' => $storeId]);
    $productCount = (int) $productStmt->fetchColumn();

    $orderScope = "
        FROM orders o
        INNER JOIN order_items oi ON oi.order_id = o.id
        INNER JOIN products p ON p.id = oi.product_id
        WHERE p.store_id = :store_id
    ";

    $totalsStmt = $db->prepare(
        "SELECT COUNT(DISTINCT o.id) AS order_count,
                COUNT(DISTINCT CASE WHEN o.status = 'pending' THEN o.id END) AS pending_orders,
                COALESCE(SUM(CASE WHEN o.status = 'delivered' THEN oi.subtotal ELSE 0 END), 0) AS revenue
         {$orderScope}"
    );
    $totalsStmt->execute(['store_id' => $storeId]);
    $totals = $totalsStmt->fetch() ?: ['order_count' => 0, 'pending_orders' => 0, 'revenue' => 0];

    $recentStmt = $db->prepare(
        "SELECT o.id, o.order_no, o.status, o.total, o.created_at
         {$orderScope}
         GROUP BY o.id, o.order_no, o.status, o.total, o.created_at
         ORDER BY o.created_at DESC, o.id DESC
         LIMIT 5"
    );
    $recentStmt->execute(['store_id' => $storeId]);
    $recent = [];
    foreach ($recentStmt->fetchAll() as $row) {
        $recent[] = [
            'id' => (int) $row['id'],
            'order_no' => $row['order_no'],
            'status' => $row['status'],
            'total' => (float) $row['total'],
            'created_at' => $row['created_at'],
        ];
    }

    $lowStmt = $db->prepare(
        "SELECT p.id, p.name,
                COALESCE(SUM(i.quantity), 0) AS quantity,
                COALESCE(MAX(i.low_stock_threshold), 5) AS threshold
         FROM products p
         LEFT JOIN inventory i ON i.product_id = p.id
         WHERE p.store_id = :s AND p.status = 'active'
         GROUP BY p.id, p.name
         HAVING COALESCE(SUM(i.quantity), 0) <= COALESCE(MAX(i.low_stock_threshold), 5)
         ORDER BY quantity ASC
         LIMIT 5"
    );
    $lowStmt->execute(['s' => $storeId]);
    $low = [];
    foreach ($lowStmt->fetchAll() as $row) {
        $low[] = [
            'product_id' => (int) $row['id'],
            'name' => $row['name'],
            'quantity' => (int) $row['quantity'],
            'threshold' => (int) $row['threshold'],
        ];
    }

    dashRespond(200, [
        'success' => true,
        'data' => [
            'store' => [
                'id' => $storeId,
                'name' => $store['name'],
                'description' => (string) ($store['description'] ?? ''),
                'region' => (string) ($store['region'] ?? ''),
                'logo_url' => (string) ($store['logo_url'] ?? ''),
                'status' => $store['status'],
            ],
            'product_count' => $productCount,
            'order_count' => (int) $totals['order_count'],
            'pending_orders' => (int) $totals['pending_orders'],
            'revenue' => (float) $totals['revenue'],
            'low_stock' => $low,
            'recent_orders' => $recent,
        ],
    ]);
} catch (Throwable $error) {
    error_log('Seller dashboard error: ' . $error->getMessage());
    dashRespond(500, ['success' => false, 'message' => 'Dashboard data is temporarily unavailable.']);
}