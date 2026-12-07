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

function nextDeliveryId(PDO $pdo, string $table): int
{
    $stmt = $pdo->query("SELECT COALESCE(MAX(id), 0) + 1 FROM `{$table}`");
    return (int) ($stmt ? $stmt->fetchColumn() : 1);
}

try {
    $sessions = new SessionManager();
    $sessions->start();
    $userId = filter_var($_SESSION['user_id'] ?? null, FILTER_VALIDATE_INT);
    if ($userId === false || $userId === null || $userId <= 0) {
        deliveryRespond(401, ['success' => false, 'message' => 'Please log in first.', 'data' => []]);
    }

    $pdo = Database::connect();
    if ($sessions->activeUserId($pdo) === null) {
        deliveryRespond(401, ['success' => false, 'message' => 'Please log in first.', 'data' => []]);
    }

    if (($_SERVER['REQUEST_METHOD'] ?? '') === 'GET' && ($_GET['action'] ?? '') === 'receipt_csrf') {
        if (isset($_SESSION['bearer_expires_at'])) {
            deliveryRespond(403, ['success' => false, 'message' => 'Sign in again to confirm receipt.']);
        }
        $_SESSION['csrf_token'] ??= bin2hex(random_bytes(32));
        deliveryRespond(200, ['success' => true, 'data' => ['csrf_token' => $_SESSION['csrf_token']]]);
    }

    if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
        $input = json_decode(file_get_contents('php://input'), true);
        if (!is_array($input)) {
            deliveryRespond(400, ['success' => false, 'message' => 'Malformed JSON request.', 'data' => []]);
        }
        $action = is_string($input['action'] ?? null) ? trim($input['action']) : '';
        if (!in_array($action, ['cancel', 'confirm_received'], true)) {
            deliveryRespond(400, ['success' => false, 'message' => 'Unsupported delivery action.', 'data' => []]);
        }
        $orderNo = is_string($input['order_no'] ?? null) ? trim($input['order_no']) : '';
        if ($orderNo === '') {
            deliveryRespond(422, ['success' => false, 'message' => 'Choose an order first.', 'data' => []]);
        }

        if ($action === 'confirm_received') {
            if (array_key_exists('delivery_id', $input)) {
                $token = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
                $sessionToken = $_SESSION['csrf_token'] ?? '';
                if (isset($_SESSION['bearer_expires_at']) || !is_string($token) || !is_string($sessionToken)
                    || $sessionToken === '' || !hash_equals($sessionToken, $token)) {
                    deliveryRespond(403, ['success' => false, 'message' => 'Refresh your session before confirming receipt.']);
                }
                $deliveryId = filter_var($input['delivery_id'], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
                if ($deliveryId === false) {
                    deliveryRespond(422, ['success' => false, 'message' => 'Choose a valid shipment.']);
                }
                require_once __DIR__ . '/Logistics/DeliveryAssignmentService.php';
                try {
                    $receipt = (new DeliveryAssignmentService($pdo))->confirmReceipt($deliveryId, $orderNo);
                    deliveryRespond(200, ['success' => true, 'message' => 'Shipment receipt confirmed.', 'data' => $receipt]);
                } catch (RuntimeException $error) {
                    $code = (int) $error->getCode();
                    if (in_array($code, [401, 403, 404, 409, 422], true)) {
                        deliveryRespond($code, ['success' => false, 'message' => $error->getMessage()]);
                    }
                    throw $error;
                }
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
                $shipmentCheck = $pdo->prepare('SELECT id, store_id, status FROM deliveries WHERE order_id = :id FOR UPDATE');
                $shipmentCheck->execute(['id' => $order['id']]);
                $lockedShipments = $shipmentCheck->fetchAll();
                if (count($lockedShipments) > 1 || array_filter($lockedShipments, static fn(array $d): bool => $d['store_id'] !== null)) {
                    $pdo->rollBack();
                    deliveryRespond(409, ['success' => false, 'message' => 'This order requires shipment-specific confirmation.', 'data' => []]);
                }
                if ($order['status'] === 'delivered') {
                    $pdo->rollBack();
                    deliveryRespond(200, ['success' => true, 'message' => 'Order is already marked as delivered.', 'data' => ['order_no' => $orderNo, 'status' => 'delivered']]);
                }
                if (!in_array($order['status'], ['shipped', 'out_for_delivery'], true)) {
                    $pdo->rollBack();
                    deliveryRespond(409, ['success' => false, 'message' => 'Only shipped orders can be confirmed as received.', 'data' => []]);
                }

                $orderId = (int) $order['id'];
                $historyId = nextDeliveryId($pdo, 'order_status_history');
                $pdo->prepare("UPDATE orders SET status = 'delivered', payment_status = 'paid', updated_at = NOW() WHERE id = :id")
                    ->execute(['id' => $orderId]);
                $pdo->prepare("UPDATE deliveries SET status = 'delivered', delivered_at = COALESCE(delivered_at, NOW()) WHERE order_id = :id")
                    ->execute(['id' => $orderId]);
                $pdo->prepare("UPDATE payments SET status = 'paid', paid_at = COALESCE(paid_at, NOW()) WHERE order_id = :id AND status = 'pending'")
                    ->execute(['id' => $orderId]);
                $pdo->prepare("INSERT INTO order_status_history (id, order_id, status, note) VALUES (:id, :order_id, 'delivered', 'Confirmed received by customer')")
                    ->execute(['id' => $historyId, 'order_id' => $orderId]);

                $pdo->commit();
            } catch (Throwable $error) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                throw $error;
            }

            deliveryRespond(200, [
                'success' => true,
                'message' => 'Thank you! Order marked as delivered.',
                'data' => ['order_no' => $orderNo, 'status' => 'delivered'],
            ]);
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
            $shipmentCheck = $pdo->prepare('SELECT id, store_id, status FROM deliveries WHERE order_id = :id FOR UPDATE');
            $shipmentCheck->execute(['id' => $order['id']]);
            $lockedShipments = $shipmentCheck->fetchAll();
            if (count($lockedShipments) > 1 || array_filter($lockedShipments, static fn(array $d): bool => $d['store_id'] !== null)) {
                $pdo->rollBack();
                deliveryRespond(409, ['success' => false, 'message' => 'This order requires shipment-aware cancellation.', 'data' => []]);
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

            $pdo->prepare("UPDATE deliveries SET status = 'cancelled' WHERE order_id = :id")->execute(['id' => $orderId]);
            $historyId = nextDeliveryId($pdo, 'order_status_history');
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
                "INSERT INTO order_status_history (id, order_id, status, note) VALUES (:id, :order_id, 'cancelled', 'Cancelled by customer')"
            )->execute(['id' => $historyId, 'order_id' => $orderId]);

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

    $delCols = $pdo->query('SHOW COLUMNS FROM deliveries')->fetchAll(PDO::FETCH_COLUMN);
    $hasGps = in_array('current_lat', $delCols, true) && in_array('current_lng', $delCols, true);
    $gpsSelect = $hasGps ? ', d.current_lat, d.current_lng' : ', NULL AS current_lat, NULL AS current_lng';

    $stmt = $pdo->prepare("
        SELECT
            o.id,
            o.order_no,
            o.status,
            o.subtotal,
            o.discount,
            o.shipping_fee,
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
            {$gpsSelect}
        FROM orders o
        LEFT JOIN deliveries d ON d.id = (SELECT MIN(d0.id) FROM deliveries d0 WHERE d0.order_id = o.id)
        WHERE o.user_id = :user_id{$filter}
        ORDER BY o.created_at DESC, o.id DESC
        LIMIT 50
    ");
    $stmt->execute($params);
    $orders = $stmt->fetchAll();

    $storeCols = $pdo->query('SHOW COLUMNS FROM stores')->fetchAll(PDO::FETCH_COLUMN);
    $storeProvSql = in_array('province', $storeCols, true) ? "COALESCE(s.province, '')" : "''";
    $storeCitySql = in_array('city', $storeCols, true) ? "COALESCE(s.city, '')" : "''";
    $storeRegSql = in_array('region', $storeCols, true) ? "COALESCE(s.region, '')" : "''";

    $itemStmt = $pdo->prepare("
        SELECT
            oi.id AS order_item_id,
            oi.product_id,
            oi.product_name,
            oi.size,
            oi.color,
            oi.unit_price,
            oi.quantity,
            oi.subtotal,
            COALESCE(s.name, 'Mithi Seller') AS store_name,
            {$storeCitySql} AS store_city,
            {$storeProvSql} AS store_province,
            {$storeRegSql} AS store_region,
            (
                SELECT pi.url FROM product_images pi
                WHERE pi.product_id = oi.product_id
                ORDER BY pi.sort_order ASC, pi.id ASC
                LIMIT 1
            ) AS image_url
        FROM order_items oi
        LEFT JOIN products p ON p.id = oi.product_id
        LEFT JOIN stores s ON s.id = p.store_id
        WHERE oi.order_id = :order_id
        ORDER BY oi.id ASC
    ");
    $historyStmt = $pdo->prepare("
        SELECT status, note, created_at FROM order_status_history
        WHERE order_id = :order_id ORDER BY created_at ASC, id ASC
    ");

    $shipmentStmt = $pdo->prepare("SELECT d.*, s.name AS store_name FROM deliveries d LEFT JOIN stores s ON s.id = d.store_id WHERE d.order_id = :order_id ORDER BY d.id");
    $linkStmt = $pdo->prepare("SELECT di.order_item_id FROM delivery_items di INNER JOIN order_items oi ON oi.id = di.order_item_id WHERE di.delivery_id = :delivery_id AND oi.order_id = :order_id");
    $shipmentHistory = $pdo->prepare("SELECT new_status AS status, remarks AS note, created_at FROM delivery_status_history WHERE delivery_id = :id ORDER BY created_at, id");
    $mapItem = static fn(array $row): array => [
        'product_id' => (int) $row['product_id'], 'name' => $row['product_name'],
        'size' => $row['size'], 'color' => $row['color'], 'unit_price' => (float) $row['unit_price'],
        'quantity' => (int) $row['quantity'], 'subtotal' => (float) $row['subtotal'],
        'store_name' => $row['store_name'], 'image_url' => $row['image_url'],
    ];
    $result = [];
    foreach ($orders as $order) {
        $itemStmt->execute(['order_id' => $order['id']]);
        $historyStmt->execute(['order_id' => $order['id']]);
        $fetchedItems = $itemStmt->fetchAll();
        $shipmentStmt->execute(['order_id' => $order['id']]);
        $shipmentRows = $shipmentStmt->fetchAll();
        $shipments = [];
        foreach ($shipmentRows as $d) {
            $legacy = $d['store_id'] === null;
            $linkStmt->execute(['delivery_id' => $d['id'], 'order_id' => $order['id']]);
            $linked = array_fill_keys($linkStmt->fetchAll(PDO::FETCH_COLUMN), true);
            $shipmentItems = $legacy && count($shipmentRows) === 1 ? $fetchedItems : array_values(array_filter($fetchedItems, static fn(array $item): bool => isset($linked[$item['order_item_id']])));
            $shipmentHistory->execute(['id' => $d['id']]);
            $shipments[] = [
                'id' => (int) $d['id'], 'store_id' => $legacy ? null : (int) $d['store_id'],
                'store_name' => $d['store_name'], 'legacy' => $legacy,
                'status' => $d['status'], 'carrier' => $d['carrier'], 'tracking_no' => $d['tracking_no'],
                'shipping_fee' => $d['shipping_fee'] !== null ? (float) $d['shipping_fee'] : ($legacy && count($shipmentRows) === 1 ? (float) $order['shipping_fee'] : null),
                'cod_amount' => $d['cod_amount'] !== null ? (float) $d['cod_amount'] : null,
                'pickup_address' => $d['pickup_address'], 'shipped_at' => $d['shipped_at'], 'delivered_at' => $d['delivered_at'],
                'ready_at' => $d['ready_at'], 'picked_up_at' => $d['picked_up_at'],
                'confirmed_at' => $d['confirmed_at'], 'lat' => $d['current_lat'] !== null ? (float) $d['current_lat'] : null,
                'lng' => $d['current_lng'] !== null ? (float) $d['current_lng'] : null,
                'location_updated_at' => $d['location_updated_at'],
                'items' => array_map($mapItem, $shipmentItems), 'timeline' => $shipmentHistory->fetchAll(),
            ];
        }
        $multiple = count($shipments) > 1;
        $result[] = [
            'id' => (int) $order['id'],
            'order_no' => $order['order_no'],
            'status' => $order['status'],
            'subtotal' => (float) ($order['subtotal'] ?? $order['total']),
            'discount' => (float) ($order['discount'] ?? 0),
            'shipping_fee' => (float) ($order['shipping_fee'] ?? 0),
            'total' => (float) $order['total'],
            'payment_status' => $order['payment_status'],
            'created_at' => $order['created_at'],
            'origin' => [
                'city' => $multiple ? '' : ($fetchedItems[0]['store_city'] ?? ''),
                'province' => $multiple ? '' : ($fetchedItems[0]['store_province'] ?? ''),
                'region' => $multiple ? '' : ($fetchedItems[0]['store_region'] ?? ''),
            ],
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
            'shipment_count' => count($shipments),
            'shipments' => $shipments,
            'delivery' => [
                'carrier' => $multiple ? null : $order['carrier'],
                'tracking_no' => $multiple ? null : $order['tracking_no'],
                'status' => $multiple ? $order['status'] : $order['delivery_status'],
                'shipped_at' => $multiple ? null : $order['shipped_at'],
                'delivered_at' => $multiple ? null : $order['delivered_at'],
                'lat' => !$multiple && $order['current_lat'] !== null ? (float) $order['current_lat'] : null,
                'lng' => !$multiple && $order['current_lng'] !== null ? (float) $order['current_lng'] : null,
            ],
            'items' => array_map(static fn(array $row): array => [
                'product_id' => (int) $row['product_id'],
                'name' => $row['product_name'],
                'size' => $row['size'],
                'color' => $row['color'],
                'unit_price' => (float) $row['unit_price'],
                'quantity' => (int) $row['quantity'],
                'subtotal' => (float) $row['subtotal'],
                'store_name' => $row['store_name'],
                'image_url' => $row['image_url'],
            ], $fetchedItems),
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