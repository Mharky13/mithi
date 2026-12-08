<?php
declare(strict_types=1);

require_once __DIR__ . '/database.php';
require_once __DIR__ . '/Auth.php';

$sellerNotifServicePath = __DIR__ . '/Seller/Seller_Notificationservices.php';
if (!is_file($sellerNotifServicePath)) {
    $sellerNotifServicePath = __DIR__ . '/../Seller/Seller_Notificationservices.php';
}
if (is_file($sellerNotifServicePath)) {
    require_once $sellerNotifServicePath;
}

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

function saveRefundEvidenceImage(array $file): ?string
{
    if (($file['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) {
        return null;
    }
    if (($file['error'] ?? UPLOAD_ERR_OK) !== UPLOAD_ERR_OK) {
        error_log('[refund_upload] Upload error code: ' . (string) ($file['error'] ?? 'unknown'));
        deliveryRespond(400, ['success' => false, 'message' => 'Failed to upload refund image.', 'data' => []]);
    }

    $maxBytes = 5 * 1024 * 1024; // 5 MB
    $size = (int) ($file['size'] ?? 0);
    if ($size <= 0 || $size > $maxBytes) {
        deliveryRespond(422, ['success' => false, 'message' => 'Refund image must be 5 MB or smaller.', 'data' => []]);
    }

    $tmpName = (string) ($file['tmp_name'] ?? '');
    if ($tmpName === '' || !is_uploaded_file($tmpName)) {
        deliveryRespond(400, ['success' => false, 'message' => 'Invalid uploaded file.', 'data' => []]);
    }

    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $mime = (string) $finfo->file($tmpName);
    $allowedMimes = [
        'image/jpeg' => 'jpg',
        'image/png'  => 'png',
        'image/webp' => 'webp',
        'image/gif'  => 'gif',
    ];
    if (!isset($allowedMimes[$mime])) {
        deliveryRespond(422, ['success' => false, 'message' => 'Only JPG, PNG, WebP, or GIF images are allowed.', 'data' => []]);
    }

    $uploadDir = __DIR__ . '/../uploads/refunds';
    if (!is_dir($uploadDir) && !mkdir($uploadDir, 0775, true) && !is_dir($uploadDir)) {
        error_log('[refund_upload] Could not create directory: ' . $uploadDir);
        deliveryRespond(500, ['success' => false, 'message' => 'Could not create refund upload folder.', 'data' => []]);
    }

    $fileName = 'refund_' . bin2hex(random_bytes(10)) . '.' . $allowedMimes[$mime];
    $destPath = $uploadDir . '/' . $fileName;
    if (!move_uploaded_file($tmpName, $destPath)) {
        error_log('[refund_upload] move_uploaded_file failed to: ' . $destPath);
        deliveryRespond(500, ['success' => false, 'message' => 'Could not save refund image.', 'data' => []]);
    }

    return '/uploads/refunds/' . $fileName;
}

try {
    $sessions = new SessionManager();
    $sessions->start();

    $rawInput = file_get_contents('php://input');
    $contentType = strtolower((string) ($_SERVER['CONTENT_TYPE'] ?? ''));
    $isMultipart = str_contains($contentType, 'multipart/form-data');

    if ($isMultipart) {
        $input = $_POST;
    } else {
        $input = json_decode($rawInput ?: '', true);
        if (!is_array($input)) {
            $input = $_POST;
        }
    }

    if (empty($_SESSION['user_id'])) {
        $fallbackToken = $input['auth_token']
            ?? $input['token']
            ?? ($_GET['auth_token'] ?? $_GET['token'] ?? null);
        $tokenUser = $sessions->verifyTokenString(is_string($fallbackToken) ? $fallbackToken : null);
        if ($tokenUser !== null) {
            $_SESSION['user_id'] = $tokenUser['user_id'];
            $_SESSION['user_role'] = $tokenUser['user_role'];
        }
    }

    $userId = filter_var($_SESSION['user_id'] ?? null, FILTER_VALIDATE_INT);
    if ($userId === false || $userId === null || $userId <= 0) {
        deliveryRespond(401, ['success' => false, 'message' => 'Please log in first.', 'data' => []]);
    }

    $pdo = Database::connect();

    if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
        if (
            !$isMultipart
            && !is_array($input)
            && ($rawInput !== '' && json_decode($rawInput, true) === null && empty($_POST))
        ) {
            deliveryRespond(400, ['success' => false, 'message' => 'Malformed JSON request.', 'data' => []]);
        }
        $action = is_string($input['action'] ?? null) ? trim($input['action']) : '';
        if (!in_array($action, ['cancel', 'confirm_received', 'request_refund'], true)) {
            deliveryRespond(400, ['success' => false, 'message' => 'Unsupported delivery action.', 'data' => []]);
        }
        $orderNo = is_string($input['order_no'] ?? null) ? trim($input['order_no']) : '';
        if ($orderNo === '') {
            deliveryRespond(422, ['success' => false, 'message' => 'Choose an order first.', 'data' => []]);
        }

        if ($action === 'request_refund') {
            $reason = is_string($input['reason'] ?? null) ? trim($input['reason']) : '';
            if ($reason === '' || mb_strlen($reason) > 500) {
                deliveryRespond(422, ['success' => false, 'message' => 'Enter a reason (up to 500 characters).', 'data' => []]);
            }

            $evidencePath = null;
            if (isset($_FILES['image']) && is_array($_FILES['image'])) {
                $evidencePath = saveRefundEvidenceImage($_FILES['image']);
            }

            try {
                $pdo->beginTransaction();

                $find = $pdo->prepare(
                    'SELECT id, order_no, status, total FROM orders WHERE order_no = :order_no AND user_id = :user_id LIMIT 1 FOR UPDATE'
                );
                $find->execute(['order_no' => $orderNo, 'user_id' => (int) $userId]);
                $order = $find->fetch();
                if (!$order) {
                    $pdo->rollBack();
                    deliveryRespond(404, ['success' => false, 'message' => 'Order not found.', 'data' => []]);
                }
                if (strtolower((string) ($order['status'] ?? '')) !== 'delivered') {
                    $pdo->rollBack();
                    deliveryRespond(409, ['success' => false, 'message' => 'Refunds can only be requested after delivery.', 'data' => []]);
                }

                $orderId = (int) $order['id'];
                $existing = $pdo->prepare(
                    "SELECT id, status FROM refund_requests
                     WHERE order_id = :order_id AND status IN ('pending', 'approved', 'completed')
                     LIMIT 1"
                );
                $existing->execute(['order_id' => $orderId]);
                if ($existing->fetch()) {
                    $pdo->rollBack();
                    deliveryRespond(409, ['success' => false, 'message' => 'A refund request already exists for this order.', 'data' => []]);
                }

                $payStmt = $pdo->prepare('SELECT id FROM payments WHERE order_id = :order_id ORDER BY id DESC LIMIT 1');
                $payStmt->execute(['order_id' => $orderId]);
                $paymentId = (int) ($payStmt->fetchColumn() ?: 0);

                $storeStmt = $pdo->prepare("
                    SELECT DISTINCT s.owner_id
                    FROM order_items oi
                    INNER JOIN products p ON p.id = oi.product_id
                    INNER JOIN stores s ON s.id = p.store_id
                    WHERE oi.order_id = :order_id
                    LIMIT 1
                ");
                $storeStmt->execute(['order_id' => $orderId]);
                $sellerOwnerId = (int) ($storeStmt->fetchColumn() ?: 0);

                $reqId = nextDeliveryId($pdo, 'refund_requests');
                $refundCols = $pdo->query('SHOW COLUMNS FROM refund_requests')->fetchAll(PDO::FETCH_COLUMN);
                $hasEvidenceCol = $evidencePath !== null && in_array('evidence_image', $refundCols, true);

                if ($hasEvidenceCol) {
                    $pdo->prepare("
                        INSERT INTO refund_requests
                            (id, payment_id, order_id, user_id, amount, reason, evidence_image, status, requested_at)
                        VALUES
                            (:id, :payment_id, :order_id, :user_id, :amount, :reason, :evidence_image, 'pending', NOW())
                    ")->execute([
                        'id'             => $reqId,
                        'payment_id'     => $paymentId,
                        'order_id'       => $orderId,
                        'user_id'        => (int) $userId,
                        'amount'         => (float) $order['total'],
                        'reason'         => $reason,
                        'evidence_image' => $evidencePath,
                    ]);
                } else {
                    $pdo->prepare("
                        INSERT INTO refund_requests
                            (id, payment_id, order_id, user_id, amount, reason, status, requested_at)
                        VALUES
                            (:id, :payment_id, :order_id, :user_id, :amount, :reason, 'pending', NOW())
                    ")->execute([
                        'id'         => $reqId,
                        'payment_id' => $paymentId,
                        'order_id'   => $orderId,
                        'user_id'    => (int) $userId,
                        'amount'     => (float) $order['total'],
                        'reason'     => $reason,
                    ]);
                }

                $historyNote = 'Customer requested refund: ' . $reason . ($evidencePath ? " [Photo: {$evidencePath}]" : '');
                $historyId = nextDeliveryId($pdo, 'order_status_history');
                $pdo->prepare("
                    INSERT INTO order_status_history (id, order_id, status, note)
                    VALUES (:id, :order_id, 'refund_requested', :note)
                ")->execute([
                    'id'       => $historyId,
                    'order_id' => $orderId,
                    'note'     => $historyNote,
                ]);

                if ($sellerOwnerId > 0 && class_exists('\App\SellerNotifications\SellerNotificationService')) {
                    $notifContent = 'Customer requested ₱' . number_format((float) $order['total'], 2)
                        . ' refund for order ' . $order['order_no']
                        . '. Reason: ' . $reason
                        . ($evidencePath ? ' | Evidence: ' . $evidencePath : '');
                    $notifService = new \App\SellerNotifications\SellerNotificationService($pdo);
                    $notifService->createNotification(
                        $sellerOwnerId,
                        'refund_request',
                        $notifContent,
                        (string) $order['order_no']
                    );
                } else {
                    error_log("[refund_request] Skipped SellerNotificationService for order {$orderNo}: sellerOwnerId={$sellerOwnerId}, class_exists=" . (class_exists('\App\SellerNotifications\SellerNotificationService') ? '1' : '0'));
                }

                $pdo->commit();
                error_log("[refund_request] Created refund_request #{$reqId} for order {$orderNo} (user #{$userId}, amount={$order['total']})");
            } catch (Throwable $error) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                error_log("[refund_request] Failed for order {$orderNo} (user #{$userId}): " . $error->getMessage());
                deliveryRespond(500, [
                    'success' => false,
                    'message' => 'Could not submit refund request right now.',
                    'data'    => [],
                ]);
            }

            deliveryRespond(200, [
                'success' => true,
                'message' => 'Refund request sent to seller for approval.',
                'data'    => [
                    'refund_request_id' => $reqId,
                    'order_no'          => $orderNo,
                    'status'            => 'pending',
                    'evidence_image'    => $evidencePath,
                ],
            ]);
        }

        if ($action === 'confirm_received') {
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
            $currentOrderStatus = strtolower((string) ($order['status'] ?? ''));
            if ($currentOrderStatus === 'cancelled' || $currentOrderStatus === 'canceled') {
                $pdo->rollBack();
                deliveryRespond(409, ['success' => false, 'message' => 'This order is already cancelled.', 'data' => []]);
            }
            if (!in_array($currentOrderStatus, ['pending', 'processing', 'to_ship', 'approved'], true)) {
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

            $delStmt = $pdo->prepare('SELECT id, status FROM deliveries WHERE order_id = :order_id LIMIT 1');
            $delStmt->execute(['order_id' => $orderId]);
            $delivery = $delStmt->fetch();
            if ($delivery) {
                if (strtolower((string) $delivery['status']) === 'preparing') {
                    $pdo->prepare('DELETE FROM deliveries WHERE id = :id')
                        ->execute(['id' => (int) $delivery['id']]);
                } else {
                    $pdo->prepare("UPDATE deliveries SET status = 'cancelled' WHERE id = :id")
                        ->execute(['id' => (int) $delivery['id']]);
                }
            }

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
        LEFT JOIN deliveries d ON d.order_id = o.id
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

    $result = [];
    foreach ($orders as $order) {
        $itemStmt->execute(['order_id' => $order['id']]);
        $historyStmt->execute(['order_id' => $order['id']]);
        $fetchedItems = $itemStmt->fetchAll();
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
                'city' => $fetchedItems[0]['store_city'] ?? '',
                'province' => $fetchedItems[0]['store_province'] ?? '',
                'region' => $fetchedItems[0]['store_region'] ?? '',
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
            'delivery' => [
                'carrier' => $order['carrier'],
                'tracking_no' => $order['tracking_no'],
                'status' => $order['delivery_status'],
                'shipped_at' => $order['shipped_at'],
                'delivered_at' => $order['delivered_at'],
                'lat' => $order['current_lat'] !== null ? (float) $order['current_lat'] : null,
                'lng' => $order['current_lng'] !== null ? (float) $order['current_lng'] : null,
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