<?php
declare(strict_types=1);

ob_start();
register_shutdown_function(static function (): void {
    $err = error_get_last();
    if ($err !== null && in_array($err['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR], true)) {
        while (ob_get_level() > 0) {
            ob_end_clean();
        }
        if (!headers_sent()) {
            http_response_code(500);
            header('Content-Type: application/json; charset=utf-8');
            header('Cache-Control: no-store');
        }
        echo json_encode([
            'success' => false,
            'message' => $err['message'] . ' in ' . basename((string) $err['file']) . ':' . (int) $err['line'],
        ], JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    }
});

require_once __DIR__ . '/../database.php';
require_once __DIR__ . '/../Auth.php';

if (!headers_sent()) {
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
}

if (strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? '')) === 'OPTIONS') {
    http_response_code(204);
    exit;
}

function dashRespond(int $status, array $body): never
{
    while (ob_get_level() > 0) {
        ob_end_clean();
    }
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($body, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function dashTableExists(PDO $db, string $table): bool
{
    try {
        $stmt = $db->prepare('SHOW TABLES LIKE :table_name');
        $stmt->execute(['table_name' => $table]);
        return $stmt->fetchColumn() !== false;
    } catch (Throwable) {
        return false;
    }
}

function dashTableColumns(PDO $db, string $table): array
{
    if (!dashTableExists($db, $table)) {
        return [];
    }
    return $db->query("SHOW COLUMNS FROM `{$table}`")->fetchAll(PDO::FETCH_COLUMN);
}

function dashResolveProductPriceColumn(array $prodCols): string
{
    foreach (['base_price', 'price', 'unit_price'] as $candidate) {
        if (in_array($candidate, $prodCols, true)) {
            return $candidate;
        }
    }
    return 'base_price';
}

function dashAssertSellerNotBanned(PDO $db, int $userId): void
{
    $cols = dashTableColumns($db, 'users');
    $select = ['id', 'status'];
    if (in_array('is_blocked', $cols, true)) {
        $select[] = 'is_blocked';
    }
    if (in_array('blocked_reason', $cols, true)) {
        $select[] = 'blocked_reason';
    }
    $stmt = $db->prepare('SELECT ' . implode(', ', $select) . ' FROM `users` WHERE `id` = :id LIMIT 1');
    $stmt->execute(['id' => $userId]);
    $u = $stmt->fetch();
    if (!$u) {
        return;
    }
    $blocked = (int) ($u['is_blocked'] ?? 0) === 1
        || in_array(strtolower(trim((string) ($u['status'] ?? 'active'))), ['banned', 'blocked', 'suspended'], true);
    if ($blocked) {
        $reason = trim((string) ($u['blocked_reason'] ?? ''));
        $msg = 'Account blocked/banned for unresponsive or non-cooperative behavior.';
        if ($reason !== '') {
            $msg .= ' Reason: ' . $reason;
        }
        dashRespond(403, ['success' => false, 'message' => $msg]);
    }
}

function dashRecordPriceHistory(
    PDO $db,
    int $productId,
    int $storeId,
    float $oldPrice,
    float $newPrice,
    int $userId,
    ?string $reason = null
): void {
    if (!dashTableExists($db, 'product_price_history')) {
        return;
    }
    if (abs($oldPrice - $newPrice) < 0.005) {
        return;
    }
    $stmt = $db->prepare(
        'INSERT INTO `product_price_history` (`product_id`, `store_id`, `old_price`, `new_price`, `changed_by`, `reason`)
         VALUES (:product_id, :store_id, :old_price, :new_price, :changed_by, :reason)'
    );
    $stmt->execute([
        'product_id' => $productId,
        'store_id'   => $storeId,
        'old_price'  => round($oldPrice, 2),
        'new_price'  => round($newPrice, 2),
        'changed_by' => $userId,
        'reason'     => ($reason !== null && trim($reason) !== '') ? substr(trim($reason), 0, 255) : 'Seller price update',
    ]);
}

function dashNextId(PDO $db, string $table): int
{
    $stmt = $db->query("SELECT COALESCE(MAX(`id`), 0) + 1 FROM `{$table}`");
    $val = $stmt ? (int) $stmt->fetchColumn() : 1;
    return max(1, $val);
}

function dashGenerateTrackingNo(): string
{
    return 'TRK-' . strtoupper(bin2hex(random_bytes(5)));
}

function dashResolveOrderStatus(PDO $db, array $candidates): string
{
    $col = $db->query("SHOW COLUMNS FROM `orders` LIKE 'status'")->fetch();
    $type = (string) ($col['Type'] ?? '');

    if (stripos($type, 'enum(') === 0) {
        preg_match_all("/'((?:\\\\'|[^'])*)'/", $type, $matches);
        $allowed = array_map(
            static fn(string $v): string => str_replace("\\'", "'", $v),
            $matches[1] ?? []
        );
        foreach ($candidates as $c) {
            if (in_array($c, $allowed, true)) {
                return $c;
            }
        }
        return $allowed[0] ?? $candidates[0];
    }

    return $candidates[0];
}

function dashLockPendingSellerOrder(PDO $db, int $orderId): void
{
    $order = $db->prepare('SELECT `status` FROM `orders` WHERE `id` = :id LIMIT 1 FOR UPDATE');
    $order->execute(['id' => $orderId]);
    $current = strtolower(trim((string) $order->fetchColumn()));
    if ($current !== 'pending') {
        if ($db->inTransaction()) {
            $db->rollBack();
        }
        dashRespond(409, ['success' => false, 'message' => 'This order is no longer waiting for a seller decision.']);
    }

    if (dashTableExists($db, 'deliveries')) {
        $delivery = $db->prepare('SELECT `status` FROM `deliveries` WHERE `order_id` = :order_id LIMIT 1 FOR UPDATE');
        $delivery->execute(['order_id' => $orderId]);
        $deliveryStatus = strtolower(trim((string) $delivery->fetchColumn()));
        if (in_array($deliveryStatus, ['preparing', 'shipped', 'in_transit', 'out_for_delivery', 'delivered'], true)) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            dashRespond(409, ['success' => false, 'message' => 'This order has already entered delivery and can no longer be changed.']);
        }
    }
}

function dashUpsertDelivery(
    PDO $db,
    int $orderId,
    string $deliveryStatus,
    ?string $carrier = null,
    ?string $trackingNo = null
): array {
    if (!dashTableExists($db, 'deliveries')) {
        return ['delivery_id' => null, 'tracking_no' => $trackingNo];
    }

    $cleanCarrier = ($carrier !== null && trim($carrier) !== '') ? trim($carrier) : null;
    $cleanTracking = ($trackingNo !== null && trim($trackingNo) !== '') ? trim($trackingNo) : null;

    $check = $db->prepare('SELECT `id`, `tracking_no` FROM `deliveries` WHERE `order_id` = :order_id LIMIT 1');
    $check->execute(['order_id' => $orderId]);
    $existing = $check->fetch();
    $existingId = (int) ($existing['id'] ?? 0);
    $existingTracking = isset($existing['tracking_no']) && trim((string) $existing['tracking_no']) !== ''
        ? trim((string) $existing['tracking_no'])
        : null;

    $resolvedTracking = $cleanTracking ?? $existingTracking;
    if (
        $resolvedTracking === null
        && in_array($deliveryStatus, ['preparing', 'shipped', 'in_transit', 'out_for_delivery'], true)
    ) {
        $resolvedTracking = dashGenerateTrackingNo();
    }

    $delCols = dashTableColumns($db, 'deliveries');
    $hasUpdatedAt = in_array('updated_at', $delCols, true);

    if ($existingId > 0) {
        $updatedSql = $hasUpdatedAt ? ', `updated_at` = CURRENT_TIMESTAMP' : '';
        $stmt = $db->prepare("
            UPDATE `deliveries`
            SET `status` = :status,
                `carrier` = COALESCE(:carrier, `carrier`),
                `tracking_no` = COALESCE(:tracking_no, `tracking_no`),
                `shipped_at` = CASE
                    WHEN :status_ship IN ('shipped', 'in_transit', 'out_for_delivery') AND `shipped_at` IS NULL THEN CURRENT_TIMESTAMP
                    ELSE `shipped_at`
                END,
                `delivered_at` = CASE
                    WHEN :status_del = 'delivered' AND `delivered_at` IS NULL THEN CURRENT_TIMESTAMP
                    ELSE `delivered_at`
                END
                {$updatedSql}
            WHERE `id` = :id
        ");
        $stmt->execute([
            'status'      => $deliveryStatus,
            'carrier'     => $cleanCarrier,
            'tracking_no' => $resolvedTracking,
            'status_ship' => $deliveryStatus,
            'status_del'  => $deliveryStatus,
            'id'          => $existingId,
        ]);
        return ['delivery_id' => $existingId, 'tracking_no' => $resolvedTracking];
    }

    $nextId = dashNextId($db, 'deliveries');
    $updatedCol = $hasUpdatedAt ? ', `updated_at`' : '';
    $updatedVal = $hasUpdatedAt ? ', CURRENT_TIMESTAMP' : '';
    $updatedDup = $hasUpdatedAt ? ', `updated_at` = CURRENT_TIMESTAMP' : '';

    $insert = $db->prepare("
        INSERT INTO `deliveries` (
            `id`,
            `order_id`,
            `carrier`,
            `tracking_no`,
            `status`,
            `shipped_at`,
            `delivered_at`{$updatedCol}
        )
        VALUES (
            :id,
            :order_id,
            :carrier,
            :tracking_no,
            :status,
            CASE WHEN :status_ship IN ('shipped', 'in_transit', 'out_for_delivery') THEN CURRENT_TIMESTAMP ELSE NULL END,
            CASE WHEN :status_del = 'delivered' THEN CURRENT_TIMESTAMP ELSE NULL END
            {$updatedVal}
        )
        ON DUPLICATE KEY UPDATE
            `status` = VALUES(`status`),
            `carrier` = COALESCE(VALUES(`carrier`), `carrier`),
            `tracking_no` = COALESCE(VALUES(`tracking_no`), `tracking_no`),
            `shipped_at` = COALESCE(`shipped_at`, VALUES(`shipped_at`)),
            `delivered_at` = COALESCE(`delivered_at`, VALUES(`delivered_at`))
            {$updatedDup}
    ");
    $insert->execute([
        'id'          => $nextId,
        'order_id'    => $orderId,
        'carrier'     => $cleanCarrier,
        'tracking_no' => $resolvedTracking,
        'status'      => $deliveryStatus,
        'status_ship' => $deliveryStatus,
        'status_del'  => $deliveryStatus,
    ]);

    $fetchId = $db->prepare('SELECT `id`, `tracking_no` FROM `deliveries` WHERE `order_id` = :order_id LIMIT 1');
    $fetchId->execute(['order_id' => $orderId]);
    $savedRow = $fetchId->fetch() ?: [];

    return [
        'delivery_id' => isset($savedRow['id']) ? (int) $savedRow['id'] : $nextId,
        'tracking_no' => isset($savedRow['tracking_no']) && trim((string) $savedRow['tracking_no']) !== ''
            ? (string) $savedRow['tracking_no']
            : $resolvedTracking,
    ];
}

function dashLogHistory(PDO $db, int $orderId, string $status, string $notes): void
{
    if (!dashTableExists($db, 'order_status_history')) {
        return;
    }

    $cols = dashTableColumns($db, 'order_status_history');
    $hasId = in_array('id', $cols, true);
    $noteCol = in_array('note', $cols, true) ? 'note' : (in_array('notes', $cols, true) ? 'notes' : null);
    $hasCreatedAt = in_array('created_at', $cols, true);

    $columns = [];
    $placeholders = [];
    $params = ['order_id' => $orderId, 'status' => $status];
    if ($hasId) {
        $columns[] = 'id';
        $placeholders[] = ':id';
        $params['id'] = dashNextId($db, 'order_status_history');
    }
    $columns[] = 'order_id';
    $placeholders[] = ':order_id';
    $columns[] = 'status';
    $placeholders[] = ':status';
    if ($noteCol !== null) {
        $columns[] = $noteCol;
        $placeholders[] = ':note_val';
        $params['note_val'] = $notes;
    }
    if ($hasCreatedAt) {
        $columns[] = 'created_at';
        $placeholders[] = 'NOW()';
    }
    $stmt = $db->prepare(
        'INSERT INTO `order_status_history` (' . implode(', ', $columns) . ') VALUES (' . implode(', ', $placeholders) . ')'
    );
    $stmt->execute($params);
}

$sessions = new SessionManager();
$sessions->start();
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$rawBody = file_get_contents('php://input');
$decodedBody = json_decode($rawBody ?: '', true);
$requestBody = is_array($decodedBody) ? $decodedBody : $_POST;

if (empty($_SESSION['user_id'])) {
    $fallbackToken = $requestBody['auth_token']
        ?? $requestBody['token']
        ?? ($_GET['auth_token'] ?? $_GET['token'] ?? null);
    $tokenUser = $sessions->verifyTokenString(is_string($fallbackToken) ? $fallbackToken : null);
    if ($tokenUser !== null) {
        $_SESSION['user_id'] = $tokenUser['user_id'];
        $_SESSION['user_role'] = $tokenUser['user_role'];
    }
}

$userId = filter_var($_SESSION['user_id'] ?? null, FILTER_VALIDATE_INT);
if ($userId === false || $userId === null || $userId <= 0) {
    dashRespond(401, ['success' => false, 'message' => 'Please log in first.']);
}

if ($method === 'POST') {
    $input = $requestBody;
    $rawAction = strtolower(trim((string) ($input['action'] ?? $_GET['action'] ?? '')));
    $action = match ($rawAction) {
        'approve', 'approve_order' => 'approve_order',
        'reject', 'reject_order', 'not_approve', 'not_approved' => 'reject_order',
        'update_delivery', 'update_delivery_status' => 'update_delivery_status',
        'update_price', 'save_product' => $rawAction,
        default => $rawAction,
    };
    if ($action === '') {
        dashRespond(400, ['success' => false, 'message' => 'Action is required.']);
    }
    try {
        $db = Database::connect();
        dashAssertSellerNotBanned($db, $userId);
        $storeStmt = $db->prepare(
            'SELECT `id` FROM `stores` WHERE `owner_id` = :owner_id ORDER BY `id` ASC LIMIT 1'
        );
        $storeStmt->execute(['owner_id' => $userId]);
        $storeId = (int) $storeStmt->fetchColumn();
        if ($storeId <= 0) {
            dashRespond(403, ['success' => false, 'message' => 'Seller store not found.']);
        }
        if ($action === 'update_price' || $action === 'save_product') {
            $productId = filter_var($input['product_id'] ?? $input['id'] ?? null, FILTER_VALIDATE_INT) ?: 0;
            $price = isset($input['price']) && is_numeric($input['price']) ? (float) $input['price'] : -1.0;
            $reason = isset($input['reason']) ? trim((string) $input['reason']) : null;
            if ($productId <= 0 || $price < 0) {
                dashRespond(422, ['success' => false, 'message' => 'Select an existing product and enter a valid price.']);
            }
            $prodCols = dashTableColumns($db, 'products');
            $priceCol = dashResolveProductPriceColumn($prodCols);
            $db->beginTransaction();
            $existingStmt = $db->prepare("SELECT `id`, `name`, `{$priceCol}` AS current_price FROM `products` WHERE `id` = :id AND `store_id` = :store_id LIMIT 1");
            $existingStmt->execute(['id' => $productId, 'store_id' => $storeId]);
            $existing = $existingStmt->fetch();
            if (!$existing) {
                $db->rollBack();
                dashRespond(404, ['success' => false, 'message' => 'Product not found in your store.']);
            }
            $oldPrice = (float) ($existing['current_price'] ?? 0.0);
            $newPrice = round($price, 2);
            $sets = ["`{$priceCol}` = :price"];
            $params = ['price' => $newPrice, 'id' => $productId, 'store_id' => $storeId];
            if (in_array('updated_at', $prodCols, true)) {
                $sets[] = '`updated_at` = NOW()';
            }
            $db->prepare('UPDATE `products` SET ' . implode(', ', $sets) . ' WHERE `id` = :id AND `store_id` = :store_id')
                ->execute($params);
            dashRecordPriceHistory($db, $productId, $storeId, $oldPrice, $newPrice, $userId, $reason);
            $db->commit();
            dashRespond(200, [
                'success' => true,
                'message' => 'Product price updated and recorded in price history.',
                'data'    => [
                    'product_id' => $productId,
                    'name'       => (string) ($existing['name'] ?? ''),
                    'old_price'  => $oldPrice,
                    'price'      => $newPrice,
                ],
            ]);
        }
        $orderRef = trim((string) (
            $input['order_no']
            ?? $input['orderNo']
            ?? $input['order_id']
            ?? $input['orderId']
            ?? $input['id']
            ?? ''
        ));
        if ($orderRef === '') {
            dashRespond(422, ['success' => false, 'message' => 'Order number or ID is required.']);
        }
        $orderStmt = $db->prepare("
            SELECT DISTINCT o.`id`, o.`order_no`
            FROM `orders` o
            INNER JOIN `order_items` oi ON oi.`order_id` = o.`id`
            INNER JOIN `products` p ON p.`id` = oi.`product_id`
            WHERE (o.`order_no` = :order_no OR CAST(o.`id` AS CHAR) = :order_id_str)
            AND p.`store_id` = :store_id
            LIMIT 1
        ");
        $orderStmt->execute([
            'order_no'     => $orderRef,
            'order_id_str' => $orderRef,
            'store_id'     => $storeId,
        ]);
        $orderRow = $orderStmt->fetch();
        if (!$orderRow) {
            dashRespond(404, ['success' => false, 'message' => 'Order not found for your store.']);
        }
        $orderId = (int) $orderRow['id'];
        $carrier = isset($input['carrier']) && trim((string) $input['carrier']) !== ''
            ? trim((string) $input['carrier'])
            : null;
        $trackingInput = isset($input['tracking_no']) && trim((string) $input['tracking_no']) !== ''
            ? trim((string) $input['tracking_no'])
            : null;
        $orderCols = dashTableColumns($db, 'orders');
        $orderUpdatedSql = in_array('updated_at', $orderCols, true) ? ', `updated_at` = NOW()' : '';

        if ($action === 'approve_order') {
            $orderStatus = dashResolveOrderStatus($db, ['to_ship', 'shipped', 'out_for_delivery', 'delivered']);
            $note = (string) ($input['note'] ?? 'Seller approved order and sent to deliveries');
            $db->beginTransaction();
            dashLockPendingSellerOrder($db, $orderId);
            $db->prepare("UPDATE `orders` SET `status` = :status{$orderUpdatedSql} WHERE `id` = :id")
                ->execute(['status' => $orderStatus, 'id' => $orderId]);
            $deliveryInfo = dashUpsertDelivery($db, $orderId, 'preparing', $carrier, $trackingInput);
            dashLogHistory($db, $orderId, $orderStatus, $note);
            $db->commit();

            $verifyStmt = $db->prepare('SELECT `status` FROM `orders` WHERE `id` = :id LIMIT 1');
            $verifyStmt->execute(['id' => $orderId]);
            $persistedStatus = (string) ($verifyStmt->fetchColumn() ?: $orderStatus);

            dashRespond(200, [
                'success' => true,
                'message' => 'Order approved and sent to deliveries.',
                'data'    => [
                    'order_id'        => $orderId,
                    'order_no'        => $orderRow['order_no'],
                    'delivery_id'     => $deliveryInfo['delivery_id'],
                    'tracking_no'     => $deliveryInfo['tracking_no'],
                    'status'          => $persistedStatus,
                    'order_status'    => $persistedStatus,
                    'delivery_status' => 'preparing',
                    'redirect_to'     => '/seller/deliveries',
                ],
            ]);
        }

        if ($action === 'reject_order') {
            $orderStatus = dashResolveOrderStatus($db, ['cancelled', 'not_approved']);
            $note = (string) ($input['note'] ?? 'Seller marked order as not approved');
            $db->beginTransaction();
            dashLockPendingSellerOrder($db, $orderId);
            $items = $db->prepare('SELECT `product_id`, `variant_id`, `quantity` FROM `order_items` WHERE `order_id` = :order_id');
            $items->execute(['order_id' => $orderId]);
            $restock = $db->prepare(
                'UPDATE `inventory`
                 SET `quantity` = `quantity` + :quantity, `updated_at` = NOW()
                 WHERE `product_id` = :product_id AND `variant_id` <=> :variant_id
                 ORDER BY `quantity` DESC
                 LIMIT 1'
            );
            foreach ($items->fetchAll() as $item) {
                $restock->execute([
                    'quantity' => (int) $item['quantity'],
                    'product_id' => (int) $item['product_id'],
                    'variant_id' => $item['variant_id'] === null ? null : (int) $item['variant_id'],
                ]);
            }
            $db->prepare("UPDATE `orders` SET `status` = :status{$orderUpdatedSql} WHERE `id` = :id")
                ->execute(['status' => $orderStatus, 'id' => $orderId]);
            if (dashTableExists($db, 'deliveries')) {
                $delStmt = $db->prepare('SELECT `id`, `status` FROM `deliveries` WHERE `order_id` = :order_id LIMIT 1');
                $delStmt->execute(['order_id' => $orderId]);
                $delivery = $delStmt->fetch();
                if ($delivery) {
                    if (strtolower((string) $delivery['status']) === 'preparing') {
                        $db->prepare('DELETE FROM `deliveries` WHERE `id` = :id')
                            ->execute(['id' => (int) $delivery['id']]);
                    } else {
                        $db->prepare("UPDATE `deliveries` SET `status` = 'cancelled', `updated_at` = CURRENT_TIMESTAMP WHERE `id` = :id")
                            ->execute(['id' => (int) $delivery['id']]);
                    }
                }
            }
            dashLogHistory($db, $orderId, $orderStatus, $note);
            $db->commit();

            $verifyStmt = $db->prepare('SELECT `status` FROM `orders` WHERE `id` = :id LIMIT 1');
            $verifyStmt->execute(['id' => $orderId]);
            $persistedStatus = (string) ($verifyStmt->fetchColumn() ?: $orderStatus);

            dashRespond(200, [
                'success' => true,
                'message' => "Order marked as {$persistedStatus}.",
                'data'    => [
                    'order_id'        => $orderId,
                    'order_no'        => $orderRow['order_no'],
                    'status'          => $persistedStatus,
                    'order_status'    => $persistedStatus,
                    'delivery_status' => null,
                ],
            ]);
        }

        if ($action === 'update_delivery_status') {
            $deliveryStatus = strtolower(trim((string) ($input['delivery_status'] ?? $input['status'] ?? '')));
            $allowedDeliveries = ['preparing', 'shipped', 'in_transit', 'out_for_delivery', 'delivered', 'cancelled'];
            if (!in_array($deliveryStatus, $allowedDeliveries, true)) {
                dashRespond(422, ['success' => false, 'message' => 'Invalid delivery status.']);
            }
            $mappedOrderStatus = match ($deliveryStatus) {
                'preparing'        => dashResolveOrderStatus($db, ['to_ship']),
                'shipped',
                'in_transit'       => dashResolveOrderStatus($db, ['shipped', 'to_ship']),
                'out_for_delivery' => dashResolveOrderStatus($db, ['out_for_delivery', 'shipped', 'to_ship']),
                'delivered'        => dashResolveOrderStatus($db, ['delivered']),
                'cancelled'        => dashResolveOrderStatus($db, ['cancelled']),
            };
            $db->beginTransaction();
            $deliveryInfo = dashUpsertDelivery(
                $db,
                $orderId,
                $deliveryStatus,
                $carrier,
                $trackingInput
            );
            $db->prepare("UPDATE `orders` SET `status` = :status{$orderUpdatedSql} WHERE `id` = :id")
                ->execute(['status' => $mappedOrderStatus, 'id' => $orderId]);
            dashLogHistory(
                $db,
                $orderId,
                $deliveryStatus,
                (string) ($input['note'] ?? ('Delivery updated to ' . str_replace('_', ' ', $deliveryStatus)))
            );
            $db->commit();
            dashRespond(200, [
                'success' => true,
                'message' => 'Delivery and customer order status updated.',
                'data'    => [
                    'order_id'        => $orderId,
                    'order_no'        => $orderRow['order_no'],
                    'delivery_id'     => $deliveryInfo['delivery_id'],
                    'tracking_no'     => $deliveryInfo['tracking_no'],
                    'status'          => $mappedOrderStatus,
                    'order_status'    => $mappedOrderStatus,
                    'delivery_status' => $deliveryStatus,
                ],
            ]);
        }
        dashRespond(400, ['success' => false, 'message' => 'Unsupported action: ' . $rawAction]);
    } catch (Throwable $error) {
        if (isset($db) && $db->inTransaction()) {
            $db->rollBack();
        }
        error_log('Seller dashboard POST error: ' . $error->getMessage());
        dashRespond(500, ['success' => false, 'message' => 'Could not update order or delivery: ' . $error->getMessage()]);
    }
}

if ($method !== 'GET') {
    header('Allow: GET, POST, OPTIONS');
    dashRespond(405, ['success' => false, 'message' => 'Use a GET or POST request.']);
}

try {
    $db = Database::connect();
    dashAssertSellerNotBanned($db, $userId);
    $storeStmt = $db->prepare(
        'SELECT `id`, `name`, `description`, `region`, `logo_url`, `status` FROM `stores` WHERE `owner_id` = :id ORDER BY `id` ASC LIMIT 1'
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
                'products' => [],
                'price_history' => [],
            ],
        ]);
    }
    $storeId = (int) $store['id'];
    $getAction = trim((string) ($_GET['action'] ?? ''));
    if ($getAction === 'price_history') {
        $pid = filter_var($_GET['product_id'] ?? null, FILTER_VALIDATE_INT) ?: 0;
        if (!dashTableExists($db, 'product_price_history')) {
            dashRespond(200, ['success' => true, 'data' => []]);
        }
        if ($pid > 0) {
            $hStmt = $db->prepare(
                'SELECT h.*, p.`name` AS product_name
                 FROM `product_price_history` h
                 LEFT JOIN `products` p ON p.`id` = h.`product_id`
                 WHERE h.`store_id` = :store_id AND h.`product_id` = :pid
                 ORDER BY h.`changed_at` DESC, h.`id` DESC
                 LIMIT 50'
            );
            $hStmt->execute(['store_id' => $storeId, 'pid' => $pid]);
        } else {
            $hStmt = $db->prepare(
                'SELECT h.*, p.`name` AS product_name
                 FROM `product_price_history` h
                 LEFT JOIN `products` p ON p.`id` = h.`product_id`
                 WHERE h.`store_id` = :store_id
                 ORDER BY h.`changed_at` DESC, h.`id` DESC
                 LIMIT 50'
            );
            $hStmt->execute(['store_id' => $storeId]);
        }
        dashRespond(200, ['success' => true, 'data' => $hStmt->fetchAll()]);
    }
    $productStmt = $db->prepare("SELECT COUNT(*) FROM `products` WHERE `store_id` = :s AND `status` <> 'inactive'");
    $productStmt->execute(['s' => $storeId]);
    $productCount = (int) $productStmt->fetchColumn();
    $prodCols = dashTableColumns($db, 'products');
    $priceCol = dashResolveProductPriceColumn($prodCols);
    $hasInv = dashTableExists($db, 'inventory');
    $prodSql = $hasInv
        ? "SELECT p.`id`, p.`name`, p.`{$priceCol}` AS price, " . (in_array('status', $prodCols, true) ? 'p.`status`' : "'active' AS status") . ",
           COALESCE(SUM(i.`quantity`), 0) AS quantity
           FROM `products` p
           LEFT JOIN `inventory` i ON i.`product_id` = p.`id`
           WHERE p.`store_id` = :s
           GROUP BY p.`id`, p.`name`, p.`{$priceCol}`" . (in_array('status', $prodCols, true) ? ', p.`status`' : '') . "
           ORDER BY p.`id` DESC LIMIT 50"
        : "SELECT p.`id`, p.`name`, p.`{$priceCol}` AS price, " . (in_array('status', $prodCols, true) ? 'p.`status`' : "'active' AS status") . ", 0 AS quantity
           FROM `products` p WHERE p.`store_id` = :s ORDER BY p.`id` DESC LIMIT 50";
    $prodListStmt = $db->prepare($prodSql);
    $prodListStmt->execute(['s' => $storeId]);
    $productsList = $prodListStmt->fetchAll();
    $priceHistory = [];
    if (dashTableExists($db, 'product_price_history')) {
        $phStmt = $db->prepare(
            'SELECT h.`id`, h.`product_id`, p.`name` AS product_name, h.`old_price`, h.`new_price`, h.`reason`, h.`changed_at`
             FROM `product_price_history` h
             LEFT JOIN `products` p ON p.`id` = h.`product_id`
             WHERE h.`store_id` = :store_id
             ORDER BY h.`changed_at` DESC, h.`id` DESC
             LIMIT 25'
        );
        $phStmt->execute(['store_id' => $storeId]);
        $priceHistory = $phStmt->fetchAll();
    }
    $hasOrderItems = dashTableExists($db, 'order_items');
    $orderFromJoins = $hasOrderItems
        ? " FROM `orders` o
            INNER JOIN `order_items` oi ON oi.`order_id` = o.`id`
            INNER JOIN `products` p ON p.`id` = oi.`product_id` "
        : " FROM `orders` o ";
    $orderWhere = $hasOrderItems
        ? " WHERE p.`store_id` = :store_id "
        : " WHERE 1 = 0 ";
    $revenueExpr = $hasOrderItems
        ? "COALESCE(SUM(CASE WHEN o.`status` IN ('delivered', 'completed') THEN oi.`subtotal` ELSE 0 END), 0)"
        : "0";
    $totalsStmt = $db->prepare(
        "SELECT COUNT(DISTINCT o.`id`) AS order_count,
                COUNT(DISTINCT CASE WHEN o.`status` = 'pending' THEN o.`id` END) AS pending_orders,
                {$revenueExpr} AS revenue
         {$orderFromJoins}
         {$orderWhere}"
    );
    $totalsStmt->execute(['store_id' => $storeId]);
    $totals = $totalsStmt->fetch() ?: ['order_count' => 0, 'pending_orders' => 0, 'revenue' => 0];
    $hasDeliveries = dashTableExists($db, 'deliveries');
    $deliverySelect = $hasDeliveries
        ? 'd.`status` AS delivery_status, d.`carrier`, d.`tracking_no`'
        : 'NULL AS delivery_status, NULL AS carrier, NULL AS tracking_no';
    $deliveryJoin = $hasDeliveries
        ? ' LEFT JOIN `deliveries` d ON d.`order_id` = o.`id` '
        : ' ';
    $deliveryGroup = $hasDeliveries
        ? ', d.`status`, d.`carrier`, d.`tracking_no`'
        : '';
    $recentStmt = $db->prepare(
        "SELECT o.`id`, o.`order_no`, o.`status`, o.`total`, o.`created_at`,
                {$deliverySelect}
         {$orderFromJoins}
         {$deliveryJoin}
         {$orderWhere}
         GROUP BY o.`id`, o.`order_no`, o.`status`, o.`total`, o.`created_at`{$deliveryGroup}
         ORDER BY o.`created_at` DESC, o.`id` DESC
         LIMIT 20"
    );
    $recentStmt->execute(['store_id' => $storeId]);
    $recent = [];
    foreach ($recentStmt->fetchAll() as $row) {
        $recent[] = [
            'id'              => (int) $row['id'],
            'order_no'        => $row['order_no'],
            'status'          => $row['status'],
            'total'           => (float) $row['total'],
            'created_at'      => $row['created_at'],
            'delivery_status' => $row['delivery_status'],
            'carrier'         => $row['carrier'],
            'tracking_no'     => $row['tracking_no'],
        ];
    }
    $low = [];
    if ($hasInv) {
        $lowStmt = $db->prepare(
            "SELECT p.`id`, p.`name`,
                    COALESCE(SUM(i.`quantity`), 0) AS quantity,
                    COALESCE(MAX(i.`low_stock_threshold`), 5) AS threshold
             FROM `products` p
             LEFT JOIN `inventory` i ON i.`product_id` = p.`id`
             WHERE p.`store_id` = :s AND p.`status` = 'active'
             GROUP BY p.`id`, p.`name`
             HAVING COALESCE(SUM(i.`quantity`), 0) <= COALESCE(MAX(i.`low_stock_threshold`), 5)
             ORDER BY quantity ASC
             LIMIT 5"
        );
        $lowStmt->execute(['s' => $storeId]);
        foreach ($lowStmt->fetchAll() as $row) {
            $low[] = [
                'product_id' => (int) $row['id'],
                'name'       => $row['name'],
                'quantity'   => (int) $row['quantity'],
                'threshold'  => (int) $row['threshold'],
            ];
        }
    }
    dashRespond(200, [
        'success' => true,
        'data' => [
            'store' => [
                'id'          => $storeId,
                'name'        => $store['name'],
                'description' => (string) ($store['description'] ?? ''),
                'region'      => (string) ($store['region'] ?? ''),
                'logo_url'    => (string) ($store['logo_url'] ?? ''),
                'status'      => $store['status'],
            ],
            'product_count'  => $productCount,
            'order_count'    => (int) $totals['order_count'],
            'pending_orders' => (int) $totals['pending_orders'],
            'revenue'        => (float) $totals['revenue'],
            'low_stock'      => $low,
            'recent_orders'  => $recent,
            'products'       => $productsList,
            'price_history'  => $priceHistory,
        ],
    ]);
} catch (Throwable $error) {
    error_log('Seller dashboard error: ' . $error->getMessage());
    dashRespond(500, ['success' => false, 'message' => 'Dashboard data is temporarily unavailable: ' . $error->getMessage()]);
}
