<?php
declare(strict_types=1);

require_once __DIR__ . '/database.php';
require_once __DIR__ . '/Auth.php';

function ordersRespond(int $status, array $body): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($body, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

try {
    (new SessionManager())->start();
    $userId = filter_var($_SESSION['user_id'] ?? null, FILTER_VALIDATE_INT);
    if ($userId === false || $userId === null || $userId <= 0) {
        ordersRespond(401, ['success' => false, 'message' => 'Please log in first.', 'data' => []]);
    }

    $pdo = Database::connect();
    $stmt = $pdo->prepare("
        SELECT
            o.id,
            o.order_no,
            o.status,
            o.subtotal,
            o.discount,
            o.shipping_fee,
            o.tax,
            o.total,
            o.payment_status,
            o.created_at,
            p.method,
            p.status AS payment_record_status,
            d.status AS delivery_status,
            d.tracking_no,
            d.carrier
        FROM orders o
        LEFT JOIN payments p
            ON p.id = (
                SELECT p2.id FROM payments p2
                WHERE p2.order_id = o.id
                ORDER BY p2.id DESC LIMIT 1
            )
        LEFT JOIN deliveries d
            ON d.id = (
                SELECT d2.id FROM deliveries d2
                WHERE d2.order_id = o.id
                ORDER BY d2.id DESC LIMIT 1
            )
        WHERE o.user_id = :user_id
        ORDER BY o.created_at DESC, o.id DESC
        LIMIT 50
    ");
    $stmt->execute(['user_id' => (int) $userId]);
    $orders = $stmt->fetchAll();

    $itemStmt = $pdo->prepare("
        SELECT
            oi.product_name,
            oi.size,
            oi.color,
            oi.unit_price,
            oi.quantity,
            oi.subtotal,
            (
                SELECT pi.url FROM product_images pi
                WHERE pi.product_id = oi.product_id
                ORDER BY pi.sort_order ASC, pi.id ASC
                LIMIT 1
            ) AS image
        FROM order_items oi
        WHERE oi.order_id = :order_id
        ORDER BY oi.id ASC
    ");

    $result = [];
    foreach ($orders as $order) {
        $itemStmt->execute(['order_id' => $order['id']]);
        $result[] = [
            'id' => (int) $order['id'],
            'order_no' => $order['order_no'],
            'status' => $order['status'],
            'subtotal' => (float) $order['subtotal'],
            'discount' => (float) $order['discount'],
            'shipping_fee' => (float) $order['shipping_fee'],
            'tax' => (float) $order['tax'],
            'total' => (float) $order['total'],
            'payment_status' => $order['payment_status'],
            'payment_method' => $order['method'],
            'delivery_status' => $order['delivery_status'],
            'tracking_no' => $order['tracking_no'],
            'carrier' => $order['carrier'],
            'created_at' => $order['created_at'],
            'items' => array_map(static fn(array $row): array => [
                'name' => $row['product_name'],
                'size' => $row['size'],
                'color' => $row['color'],
                'unit_price' => (float) $row['unit_price'],
                'quantity' => (int) $row['quantity'],
                'subtotal' => (float) $row['subtotal'],
                'image' => $row['image'],
            ], $itemStmt->fetchAll()),
        ];
    }

    ordersRespond(200, [
        'success' => true,
        'message' => $result === [] ? 'You have no orders yet.' : 'Orders loaded.',
        'data' => $result,
    ]);
} catch (Throwable $error) {
    error_log('Order page error: ' . $error->getMessage());
    ordersRespond(500, [
        'success' => false,
        'message' => 'Orders are temporarily unavailable.',
        'data' => [],
    ]);
}