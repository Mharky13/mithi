<?php
declare(strict_types=1);

require_once __DIR__ . '/database.php';
require_once __DIR__ . '/Auth.php';

function deliveryRespond(int $status, array $body): never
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
        deliveryRespond(401, ['success' => false, 'message' => 'Please log in first.', 'data' => []]);
    }

    $pdo = Database::connect();

    if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
        $input = json_decode(file_get_contents('php://input'), true);
        if (!is_array($input)) {
            deliveryRespond(400, ['success' => false, 'message' => 'Malformed JSON request.', 'data' => []]);
        }
        $action = is_string($input['action'] ?? null) ? trim($input['action']) : '';
        if ($action !== 'cancel') {
            deliveryRespond(400, ['success' => false, 'message' => 'Unsupported delivery action.', 'data' => []]);
        }
        $orderNo = is_string($input['order_no'] ?? null) ? trim($input['order_no']) : '';
        if ($orderNo === '') {
            deliveryRespond(422, ['success' => false, 'message' => 'Choose an order to cancel.', 'data' => []]);
        }

        try {
            $pdo->beginTransaction();
            $find = $pdo->prepare(
                'SELECT id, status FROM orders WHERE order_no = :order_no AND user_id = :user_id LIMIT 1 FOR UPDATE'
            );
            $find->execute(['order_no' => $orderNo, 'user_id' => (int) $userId]);
            $order = $find->fetch();
            if (!$order) {
                $pdo->rollBack();
                deliveryRespond(404, ['success' => false, 'message' => 'Order not found.', 'data' => []]);
            }
            if ($order['status'] === 'cancelled') {
                $pdo->rollBack();
                deliveryRespond(409, ['success' => false, 'message' => 'This order is already cancelled.', 'data' => []]);
            }
            if (!in_array($order['status'], ['pending', 'to_ship'], true)) {
                $pdo->rollBack();
                deliveryRespond(409, [
                    'success' => false,
                    'message' => 'This order has already shipped and can no longer be cancelled.',
                    'data' => [],
                ]);
            }

            $orderId = (int) $order['id'];
            $items = $pdo->prepare('SELECT product_id, variant_id, quantity FROM order_items WHERE order_id = :id');
            $items->execute(['id' => $orderId]);
            $restock = $pdo->prepare(
                'UPDATE inventory SET quantity = quantity + :qty, updated_at = NOW()
                 WHERE product_id = :product_id AND variant_id <=> :variant_id
                 ORDER BY quantity DESC
                 LIMIT 1'
            );
            foreach ($items->fetchAll() as $item) {
                $restock->execute([
                    'qty' => (int) $item['quantity'],
                    'product_id' => (int) $item['product_id'],
                    'variant_id' => $item['variant_id'] === null ? null : (int) $item['variant_id'],
                ]);
            }

            $pdo->prepare(
                "UPDATE orders
                 SET status = 'cancelled',
                     payment_status = CASE WHEN payment_status = 'paid' THEN 'refunded' ELSE payment_status END,
                     updated_at = NOW()
                 WHERE id = :id"
            )->execute(['id' => $orderId]);
            $pdo->prepare("UPDATE payments SET status = 'refunded' WHERE order_id = :id AND status = 'paid'")
                ->execute(['id' => $orderId]);
            $pdo->prepare(
                "INSERT INTO order_status_history (order_id, status, note) VALUES (:id, 'cancelled', 'Cancelled by customer')"
            )->execute(['id' => $orderId]);

            $pdo->commit();
        } catch (Throwable $error) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $error;
        }

        deliveryRespond(200, [
            'success' => true,
            'message' => 'Order cancelled. Any amount paid will be refunded.',
            'data' => ['order_no' => $orderNo, 'status' => 'cancelled'],
        ]);
    }

    $asOf = trim((string) ($_GET['order'] ?? ''));
    $params = ['user_id' => (int) $userId];
    $filter = '';
    if ($asOf !== '') {
        $filter = ' AND o.order_no = :order_no';
        $params['order_no'] = $asOf;
    }

    $stmt = $pdo->prepare("
        SELECT
            o.id,
            o.order_no,
            o.status,
            o.total,
            o.payment_status,
            o.created_at,
            o.ship_name,
            o.ship_phone,
            o.ship_street,
            o.ship_barangay,
            o.ship_city,
            o.ship_province,
            o.ship_region,
            o.ship_postal,
            d.carrier,
            d.tracking_no,
            d.status AS delivery_status,
            d.shipped_at,
            d.delivered_at
        FROM orders o
        LEFT JOIN deliveries d ON d.order_id = o.id
        WHERE o.user_id = :user_id{$filter}
        ORDER BY o.created_at DESC, o.id DESC
        LIMIT 50
    ");
    $stmt->execute($params);
    $orders = $stmt->fetchAll();

    $itemStmt = $pdo->prepare("
        SELECT product_name, size, color, unit_price, quantity, subtotal
        FROM order_items WHERE order_id = :order_id ORDER BY id ASC
    ");
    $historyStmt = $pdo->prepare("
        SELECT status, note, created_at FROM order_status_history
        WHERE order_id = :order_id ORDER BY created_at ASC, id ASC
    ");

    $result = [];
    foreach ($orders as $order) {
        $itemStmt->execute(['order_id' => $order['id']]);
        $historyStmt->execute(['order_id' => $order['id']]);

        $result[] = [
            'id' => (int) $order['id'],
            'order_no' => $order['order_no'],
            'status' => $order['status'],
            'total' => (float) $order['total'],
            'payment_status' => $order['payment_status'],
            'created_at' => $order['created_at'],
            'ship_to' => [
                'name' => $order['ship_name'],
                'phone' => $order['ship_phone'],
                'street' => $order['ship_street'],
                'barangay' => $order['ship_barangay'],
                'city' => $order['ship_city'],
                'province' => $order['ship_province'],
                'region' => $order['ship_region'],
                'postal' => $order['ship_postal'],
            ],
            'delivery' => [
                'carrier' => $order['carrier'],
                'tracking_no' => $order['tracking_no'],
                'status' => $order['delivery_status'],
                'shipped_at' => $order['shipped_at'],
                'delivered_at' => $order['delivered_at'],
            ],
            'items' => array_map(static fn(array $row): array => [
                'name' => $row['product_name'],
                'size' => $row['size'],
                'color' => $row['color'],
                'unit_price' => (float) $row['unit_price'],
                'quantity' => (int) $row['quantity'],
                'subtotal' => (float) $row['subtotal'],
            ], $itemStmt->fetchAll()),
            'timeline' => array_map(static fn(array $row): array => [
                'status' => $row['status'],
                'note' => $row['note'],
                'created_at' => $row['created_at'],
            ], $historyStmt->fetchAll()),
        ];
    }

    deliveryRespond(200, [
        'success' => true,
        'message' => $result === [] ? 'No deliveries yet.' : 'Deliveries loaded.',
        'data' => $result,
    ]);
} catch (Throwable $error) {
    error_log('Delivery tracking error: ' . $error->getMessage());
    deliveryRespond(500, [
        'success' => false,
        'message' => 'Delivery status is temporarily unavailable.',
        'data' => [],
    ]);
}
