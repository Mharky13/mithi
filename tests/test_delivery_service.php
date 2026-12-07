<?php

declare(strict_types=1);

ob_start();

if (PHP_SAPI !== 'cli') exit(1);
require_once __DIR__ . '/../backend-php/Logistics/DeliveryService.php';
function check(bool $ok, string $name): void
{
    if (!$ok) throw new RuntimeException($name);
    echo "[PASS] $name\n";
}
$pdo = null;
try {
    $pdo = new PDO('mysql:host=127.0.0.1;port=3306;dbname=mithi_shipments_test;charset=utf8mb4', 'root', '', [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    check($pdo->query('SELECT DATABASE()')->fetchColumn() === 'mithi_shipments_test', 'Isolated database');
    $pdo->exec("SET time_zone = '+00:00'");
    $service = new DeliveryService($pdo);
    $_SESSION['user_id'] = 1;
    $pdo->beginTransaction();
    $id = (int)$pdo->query('SELECT COALESCE(MAX(id),0)+1 FROM orders')->fetchColumn();
    $quote = (new DeliveryFeeCalculator($pdo))->calculateMultiSeller([['store_id' => 1, 'unit_price' => 450.50, 'quantity' => 2], ['store_id' => 2, 'unit_price' => 599.99, 'quantity' => 1]], ['region' => 'Central Luzon', 'province' => 'Zambales']);
    $pdo->prepare("INSERT INTO orders (id,order_no,user_id,status,subtotal,discount,shipping_fee,tax,total,ship_name,ship_phone,ship_region,ship_province,ship_city,ship_barangay,ship_street,payment_status) VALUES (?, ?,1,'pending',1500.99,50,130,0,1580.99,'Test Customer','00000000000','Central Luzon','Zambales','Olongapo','Test','Test Street','unpaid')")->execute([$id, 'TEST-' . bin2hex(random_bytes(8))]);
    $itemId = (int)$pdo->query('SELECT COALESCE(MAX(id),0)+1 FROM order_items')->fetchColumn();
    $s = $pdo->prepare('INSERT INTO order_items (id,order_id,product_id,product_name,unit_price,quantity,subtotal) VALUES (?,?,?,?,?,?,?)');
    $s->execute([$itemId, $id, 2, 'Wooden Tray', 450.50, 2, 901]);
    $s->execute([$itemId + 1, $id, 6, 'Leather Wallet', 599.99, 1, 599.99]);
    $paymentId = (int)$pdo->query('SELECT COALESCE(MAX(id),0)+1 FROM payments')->fetchColumn();
    $pdo->prepare("INSERT INTO payments (id,order_id,method,amount,status) VALUES (?,?,'cod',1580.99,'pending')")->execute([$paymentId, $id]);
    $shipments = $service->createShipments($id, $quote);
    check(count($shipments) === 2, 'Two independent shipments');
    check($shipments[0]['shipping_fee'] === '60.00' && $shipments[1]['shipping_fee'] === '70.00', 'Shipping allocation');
    check($shipments[0]['cod_amount'] === '930.99' && $shipments[1]['cod_amount'] === '650.00', 'Discount and COD allocation');
    check($shipments[0]['tracking_no'] !== $shipments[1]['tracking_no'], 'Distinct tracking numbers');
    check(count($service->getDeliveryItems($shipments[0]['id'])) === 1, 'Shipment items linked');
    check(count($service->getByOrderId($id)) === 2, 'Customer sees own shipments');
    try {
        $service->createShipments($id, $quote);
        throw new LogicException('Duplicate accepted');
    } catch (RuntimeException $e) {
        check($e->getCode() === 409, 'Duplicate rejected');
    }
    $_SESSION['user_id'] = 2;
    check($service->getByOrderId($id) === [], 'Other customer denied');
    $_SESSION['user_id'] = 3;
    check(count($service->getByOrderId($id)) === 1, 'Seller sees own shipment only');
    $_SESSION['user_id'] = 5;
    check(count($service->getByOrderId($id)) === 2, 'Admin sees both shipments');
    $pdo->rollBack();
    $s = $pdo->prepare('SELECT COUNT(*) FROM deliveries WHERE order_id=?');
    $s->execute([$id]);
    check((int)$s->fetchColumn() === 0, 'Fixture rolled back');
    echo "ALL SHIPMENT CREATION TESTS PASSED\n";
} catch (Throwable $e) {
    if ($pdo && $pdo->inTransaction()) $pdo->rollBack();
    fwrite(STDERR, '[FAIL] ' . $e->getMessage() . PHP_EOL);
    exit(1);
}
