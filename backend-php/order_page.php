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
    $sessions = new SessionManager();
    $sessions->start();
    $userId = filter_var($_SESSION['user_id'] ?? null, FILTER_VALIDATE_INT);
    if ($userId === false || $userId === null || $userId <= 0) {
        ordersRespond(401, ['success' => false, 'message' => 'Please log in first.', 'data' => []]);
    }

    $pdo = Database::connect();
    if ($sessions->activeUserId($pdo) === null) {
        ordersRespond(401, ['success' => false, 'message' => 'Please log in first.', 'data' => []]);
    }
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
            p.status AS payment_record_status
        FROM orders o
        LEFT JOIN payments p ON p.id = (
            SELECT p2.id FROM payments p2 WHERE p2.order_id = o.id
            ORDER BY p2.id DESC LIMIT 1
        )
        WHERE o.user_id = :user_id
        ORDER BY o.created_at DESC, o.id DESC
        LIMIT 50
    ");
    $stmt->execute(['user_id' => (int) $userId]);
    $orders = $stmt->fetchAll();

    $itemStmt = $pdo->prepare("
        SELECT
            oi.id,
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

    // Read the shipment records separately to avoid multiplying parent orders.
    $deliveryStmt = $pdo->prepare("
        SELECT d.*, s.name AS store_name
        FROM deliveries d
        LEFT JOIN stores s ON s.id = d.store_id
        WHERE d.order_id = :order_id
        ORDER BY d.id ASC
    ");
    $linkStmt = $pdo->prepare("
        SELECT di.delivery_id, di.order_item_id
        FROM delivery_items di
        INNER JOIN deliveries d ON d.id = di.delivery_id
        INNER JOIN order_items oi ON oi.id = di.order_item_id AND oi.order_id = d.order_id
        WHERE d.order_id = :order_id
    ");
    $formatItem = static fn(array $row): array => [
        'name' => $row['product_name'],
        'size' => $row['size'],
        'color' => $row['color'],
        'unit_price' => (float) $row['unit_price'],
        'quantity' => (int) $row['quantity'],
        'subtotal' => (float) $row['subtotal'],
        'image' => $row['image'],
    ];

    $result = [];
    foreach ($orders as $order) {
        $itemStmt->execute(['order_id' => $order['id']]);
        $items = [];
        foreach ($itemStmt->fetchAll() as $row) {
            $items[(int) $row['id']] = $formatItem($row);
        }
        $deliveryStmt->execute(['order_id' => $order['id']]);
        $deliveries = $deliveryStmt->fetchAll();
        $linkStmt->execute(['order_id' => $order['id']]);
        $linked = [];
        foreach ($linkStmt->fetchAll() as $link) {
            $linked[(int) $link['delivery_id']][] = $items[(int) $link['order_item_id']];
        }
        $shipments = [];
        foreach ($deliveries as $delivery) {
            $legacy = $delivery['store_id'] === null;
            $shipments[] = [
                'id' => (int) $delivery['id'],
                'store_id' => $legacy ? null : (int) $delivery['store_id'],
                'store_name' => $delivery['store_name'],
                'status' => $delivery['status'],
                'tracking_no' => $delivery['tracking_no'],
                'carrier' => $delivery['carrier'],
                'shipping_fee' => $delivery['shipping_fee'] === null ? null : (float) $delivery['shipping_fee'],
                'cod_amount' => $delivery['cod_amount'] === null ? null : (float) $delivery['cod_amount'],
                'is_legacy' => $legacy,
                'items' => $legacy && count($deliveries) === 1 ? array_values($items) : ($linked[(int) $delivery['id']] ?? []),
            ];
        }
        // Only expose a single tracking number when the order has one shipment.
        $single = count($shipments) === 1 ? $shipments[0] : null;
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
            'delivery_status' => $single['status'] ?? (count($shipments) > 1 ? $order['status'] : null),
            'tracking_no' => $single['tracking_no'] ?? null,
            'carrier' => $single['carrier'] ?? null,
            'created_at' => $order['created_at'],
            'items' => array_values($items),
            'shipment_count' => count($shipments),
            'shipments' => $shipments,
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
