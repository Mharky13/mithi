<?php
declare(strict_types=1);

final class OrderDeliveryUpdater
{
    private const ALLOWED_STATUSES = ['to_ship', 'shipped', 'out_for_delivery', 'delivered'];

    public static function update(
        PDO $pdo,
        string $orderNo,
        string $newStatus,
        string $carrier = '',
        string $trackingNo = '',
        string $note = '',
        ?int $restrictStoreId = null
    ): array {
        $orderNo = trim($orderNo);
        $newStatus = strtolower(trim($newStatus));

        if ($orderNo === '' || !in_array($newStatus, self::ALLOWED_STATUSES, true)) {
            throw new InvalidArgumentException('Provide a valid order number and delivery status.', 422);
        }

        $pdo->beginTransaction();
        try {
            if ($restrictStoreId !== null) {
                $stmt = $pdo->prepare("
                    SELECT o.*
                    FROM orders o
                    INNER JOIN order_items oi ON oi.order_id = o.id
                    INNER JOIN products p ON p.id = oi.product_id
                    WHERE o.order_no = :order_no AND p.store_id = :store_id
                    LIMIT 1 FOR UPDATE
                ");
                $stmt->execute(['order_no' => $orderNo, 'store_id' => $restrictStoreId]);
            } else {
                $stmt = $pdo->prepare('SELECT * FROM orders WHERE order_no = :order_no LIMIT 1 FOR UPDATE');
                $stmt->execute(['order_no' => $orderNo]);
            }

            $order = $stmt->fetch();
            if (!$order) {
                throw new RuntimeException('Order not found or does not belong to your store.', 404);
            }
            if ($order['status'] === 'cancelled') {
                throw new RuntimeException('Cancelled orders cannot be updated.', 409);
            }

            $orderId = (int) $order['id'];
            $customerUserId = (int) $order['user_id'];

            // 1. Update orders table (auto-mark COD as paid on delivery)
            $pdo->prepare("
                UPDATE orders
                SET status = :status,
                    payment_status = CASE WHEN :s_check = 'delivered' THEN 'paid' ELSE payment_status END,
                    updated_at = NOW()
                WHERE id = :id
            ")->execute([
                'status' => $newStatus,
                's_check' => $newStatus,
                'id' => $orderId,
            ]);

            // 2. Upsert deliveries table (map 'to_ship' -> 'pending' for deliveries.status compatibility)
            $deliveryTableStatus = $newStatus === 'to_ship' ? 'pending' : $newStatus;

            $delCheck = $pdo->prepare('SELECT id FROM deliveries WHERE order_id = :id LIMIT 1');
            $delCheck->execute(['id' => $orderId]);
            if ($delCheck->fetch()) {
                $pdo->prepare("
                    UPDATE deliveries
                    SET status = :status,
                        carrier = COALESCE(NULLIF(:carrier, ''), carrier),
                        tracking_no = COALESCE(NULLIF(:tracking_no, ''), tracking_no),
                        shipped_at = IF(:s1 = 'shipped', COALESCE(shipped_at, NOW()), shipped_at),
                        delivered_at = IF(:s2 = 'delivered', NOW(), delivered_at)
                    WHERE order_id = :id
                ")->execute([
                    'status' => $deliveryTableStatus,
                    'carrier' => trim($carrier),
                    'tracking_no' => trim($trackingNo),
                    's1' => $newStatus,
                    's2' => $newStatus,
                    'id' => $orderId,
                ]);
            } else {
                $pdo->prepare("
                    INSERT INTO deliveries (order_id, carrier, tracking_no, status, shipped_at, delivered_at)
                    VALUES (:id, :carrier, :tracking_no, :status, IF(:s1 = 'shipped', NOW(), NULL), IF(:s2 = 'delivered', NOW(), NULL))
                ")->execute([
                    'id' => $orderId,
                    'carrier' => trim($carrier) ?: 'Mithi Partner Courier',
                    'tracking_no' => trim($trackingNo) ?: $orderNo,
                    'status' => $deliveryTableStatus,
                    's1' => $newStatus,
                    's2' => $newStatus,
                ]);
            }

            // 3. Append to order_status_history timeline
            $defaultNotes = [
                'to_ship' => 'Seller is preparing your order for shipment',
                'shipped' => 'Order has been handed over to the courier',
                'out_for_delivery' => 'Rider is out for delivery and arriving soon',
                'delivered' => 'Order has been delivered',
            ];
            $timelineNote = trim($note) !== '' ? trim($note) : $defaultNotes[$newStatus];

            $pdo->prepare('INSERT INTO order_status_history (order_id, status, note) VALUES (:id, :status, :note)')
                ->execute(['id' => $orderId, 'status' => $newStatus, 'note' => $timelineNote]);

            // 4. Insert in-app notification for customer
            $notifTitles = [
                'to_ship' => 'Order Being Prepared',
                'shipped' => 'Order Shipped',
                'out_for_delivery' => 'Order Arriving Today!',
                'delivered' => 'Order Delivered',
            ];
            $pdo->prepare("
                INSERT INTO notifications (user_id, title, message, kind)
                VALUES (:user_id, :title, :message, 'order')
            ")->execute([
                'user_id' => $customerUserId,
                'title' => $notifTitles[$newStatus] . " ({$orderNo})",
                'message' => $timelineNote,
            ]);

            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }

        // 5. Auto-push to Dispatch Portal when Seller marks order 'to_ship' or 'shipped'
        $dispatchSync = 'not_applicable';
        if ($restrictStoreId !== null && in_array($newStatus, ['to_ship', 'shipped'], true)) {
            $dispatchSync = self::pushToDispatchPortal($order, $carrier);
        }

        // 6. Send SMS to customer's ship_phone
        $smsStatus = self::sendCustomerSms($order, $newStatus, $carrier, $trackingNo);

        return [
            'order_no'      => $orderNo,
            'status'        => $newStatus,
            'sms'           => $smsStatus,
            'dispatch_sync' => $dispatchSync,
        ];
    }

    private static function pushToDispatchPortal(array $order, string $carrier): string
    {
        $dispatchUrl = getenv('DISPATCH_API_URL') ?: 'http://127.0.0.1:8080/dispatch-api.php';

        $payload = json_encode([
            'action'         => 'register',
            'order_no'       => (string) $order['order_no'],
            'customer_name'  => (string) ($order['ship_name'] ?? 'Customer'),
            'customer_phone' => (string) ($order['ship_phone'] ?? ''),
            'cod_amount'     => (float) ($order['total'] ?? 0),
            'is_paid'        => strtolower((string) ($order['payment_status'] ?? 'unpaid')) === 'paid',
            'rider_name'     => trim($carrier) !== '' ? trim($carrier) : 'Rider Mark',
        ]);

        $ch = curl_init($dispatchUrl);
        curl_setopt_array($ch, [
            CURLOPT_POST           => true,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => 2,
            CURLOPT_TIMEOUT        => 4,
            CURLOPT_HTTPHEADER     => ['Content-Type: application/json'],
            CURLOPT_POSTFIELDS     => $payload,
        ]);
        curl_exec($ch);
        $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        return ($code >= 200 && $code < 300) ? 'pushed' : "failed_http_{$code}";
    }

    private static function sendCustomerSms(array $order, string $status, string $carrier, string $trackingNo): string
    {
        if (!in_array($status, ['shipped', 'out_for_delivery', 'delivered'], true)) {
            return 'not_applicable';
        }
        $phone = trim((string) ($order['ship_phone'] ?? ''));
        if ($phone === '') {
            return 'no_phone';
        }

        $name = $order['ship_name'] ?: 'Customer';
        $orderNo = $order['order_no'];
        $total = number_format((float) $order['total'], 2);
        $isCod = strtolower((string) $order['payment_status']) !== 'paid';

        $msg = match ($status) {
            'shipped' => "Hi {$name}! Your Mithi order {$orderNo} has shipped"
                . ($carrier ? " via {$carrier}" : '')
                . ($trackingNo ? " (Tracking: {$trackingNo})" : '') . ".",
            'out_for_delivery' => "Hi {$name}! Your Mithi order {$orderNo} is OUT FOR DELIVERY and arriving soon."
                . ($isCod ? " Please prepare PHP {$total} for COD." : " Order is already PAID."),
            'delivered' => "Thank you {$name}! Your Mithi order {$orderNo} has been DELIVERED.",
        };

        $apiKey = getenv('SEMAPHORE_API_KEY') ?: '';
        if ($apiKey !== '') {
            $ch = curl_init('https://semaphore.co');
            curl_setopt_array($ch, [
                CURLOPT_POST => true,
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_POSTFIELDS => http_build_query([
                    'apikey' => $apiKey,
                    'number' => $phone,
                    'message' => $msg,
                    'sendername' => 'MITHI',
                ]),
            ]);
            curl_exec($ch);
            curl_close($ch);
            return 'sent';
        }

        error_log("[MITHI SMS -> {$phone}]: {$msg}");
        return 'logged_dev';
    }
}
