<?php
declare(strict_types=1);
require_once __DIR__ . '/LogisticsAuth.php';
require_once __DIR__ . '/DeliveryFeeCalculator.php';

final class DeliveryService
{
    private LogisticsAuth $auth;
    public function __construct(private PDO $pdo)
    {
        $this->auth = new LogisticsAuth($pdo);
    }
    private function rows(string $sql, array $params = []): array
    {
        $s = $this->pdo->prepare($sql);
        $s->execute($params);
        return $s->fetchAll(PDO::FETCH_ASSOC);
    }
    private function cents(mixed $value): int
    {
        if (!is_numeric($value) || !is_finite((float)$value) || $value < 0 || $value > 9999999999.99) {
            throw new RuntimeException('Invalid monetary amount.', 422);
        }
        return (int) round((float)$value * 100, 0, PHP_ROUND_HALF_UP);
    }
    private function pesos(int $value): string
    {
        return sprintf('%d.%02d', intdiv($value, 100), $value % 100);
    }
    // Internal checkout operation: caller owns the transaction and must roll back on error.
    // Never expose the quote argument directly to an HTTP client.
    public function createShipments(int $orderId, array $quote): array
    {
        if (!$this->pdo->inTransaction()) throw new RuntimeException('Checkout transaction required.', 409);
        $user = $this->auth->requireRole(['customer','seller','admin','logistics_staff']);
        $order = $this->rows('SELECT * FROM orders WHERE id = ? FOR UPDATE', [$orderId])[0] ?? null;
        if (!$order) throw new RuntimeException('Order not found.', 404);
        if (!in_array($user['role'], ['admin','logistics_staff'], true) && (int)$order['user_id'] !== $user['id']) throw new RuntimeException('Access denied.', 403);
        if ($order['status'] !== 'pending' || $order['payment_status'] !== 'unpaid') throw new RuntimeException('Only new unpaid orders are supported.', 409);
        if ($this->rows('SELECT id FROM deliveries WHERE order_id = ? FOR UPDATE', [$orderId])) throw new RuntimeException('Delivery already exists; legacy orders are not converted.', 409);
        $payments = $this->rows('SELECT method, amount, status FROM payments WHERE order_id = ? FOR UPDATE', [$orderId]);
        if (count($payments) !== 1 || $payments[0]['method'] !== 'cod' || $payments[0]['status'] !== 'pending' || $this->cents($payments[0]['amount']) !== $this->cents($order['total'])) throw new RuntimeException('Pending COD payment required.', 409);
        $items = $this->rows('SELECT oi.*, p.store_id FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ? ORDER BY oi.id FOR UPDATE', [$orderId]);
        $groups = [];
        foreach ($items as $item) {
            $store = (int)$item['store_id']; $qty = (int)$item['quantity']; $sub = $this->cents($item['subtotal']);
            if ($store <= 0 || $qty <= 0 || $sub !== $this->cents($item['unit_price']) * $qty) throw new RuntimeException('Invalid order item.', 422);
            $groups[$store] ??= ['subtotal'=>0,'quantity'=>0,'ids'=>[]];
            $groups[$store]['subtotal'] += $sub; $groups[$store]['quantity'] += $qty; $groups[$store]['ids'][] = (int)$item['id'];
        }
        ksort($groups);
        $subtotal = $this->cents($order['subtotal']); $discount = $this->cents($order['discount']); $shipping = $this->cents($order['shipping_fee']);
        if (!$groups || array_sum(array_column($groups,'subtotal')) !== $subtotal || $discount > $subtotal || $this->cents($order['tax']) !== 0 || $subtotal - $discount + $shipping !== $this->cents($order['total'])) throw new RuntimeException('Order totals do not reconcile.', 422);
        $rates = [];
        foreach ($quote['shipments'] ?? [] as $q) {
            $store = (int)$q['store_id'];
            if (!isset($groups[$store]) || isset($rates[$store]) || $this->cents($q['subtotal']) !== $groups[$store]['subtotal'] || (int)$q['quantity'] !== $groups[$store]['quantity'] || trim((string)($q['origin']['formatted_address'] ?? '')) === '') throw new RuntimeException('Shipment quote mismatch.', 422);
            $rates[$store] = $q;
        }
        if (count($rates) !== count($groups) || array_sum(array_map(fn($q)=>$this->cents($q['shipping_fee']),$rates)) !== $shipping) throw new RuntimeException('Shipping total mismatch.', 422);
        // Cumulative proportional rounding preserves the exact discount, including centavos.
        $cumulative = 0; $allocated = 0; $result = [];
        foreach ($groups as $store => $group) {
            $cumulative += $group['subtotal'];
            $target = $subtotal === 0 ? 0 : ($cumulative === $subtotal ? $discount : (int)round($discount * ($cumulative / $subtotal), 0, PHP_ROUND_HALF_UP));
            $share = $target - $allocated; $allocated = $target;
            $fee = $this->cents($rates[$store]['shipping_fee']); $cod = $group['subtotal'] - $share + $fee;
            $tracking = 'MTH-DLV-' . strtoupper(bin2hex(random_bytes(16)));
            $s = $this->pdo->prepare("INSERT INTO deliveries (order_id,store_id,tracking_no,status,shipping_fee,cod_amount,pickup_address,created_at) VALUES (?,?,?,'preparing',?,?,?,NOW())");
            $s->execute([$orderId,$store,$tracking,$this->pesos($fee),$this->pesos($cod),$rates[$store]['origin']['formatted_address']]);
            $id = (int)$this->pdo->lastInsertId();
            $s = $this->pdo->prepare('INSERT INTO delivery_items (delivery_id,order_item_id) VALUES (?,?)');
            foreach ($group['ids'] as $itemId) $s->execute([$id,$itemId]);
            $this->history($id,null,'preparing',$user['id'],'Shipment created');
            $result[] = ['id'=>$id,'store_id'=>$store,'tracking_no'=>$tracking,'shipping_fee'=>$this->pesos($fee),'cod_amount'=>$this->pesos($cod)];
        }
        return $result;
    }
    private function history(int $id, ?string $old, string $new, int $actor, string $note): void
    {
        $this->pdo->prepare('INSERT INTO delivery_status_history (delivery_id,previous_status,new_status,changed_by,remarks) VALUES (?,?,?,?,?)')->execute([$id,$old,$new,$actor,$note]);
    }
    private function scope(): array
    {
        $u = $this->auth->requireAuthenticatedUser();
        return match($u['role']) {
            'admin','logistics_staff' => ['1=1',[]],
            'customer' => ['o.user_id = ?',[$u['id']]],
            'seller' => ['EXISTS (SELECT 1 FROM stores s WHERE s.id=d.store_id AND s.owner_id=?)',[$u['id']]],
            'rider' => ["EXISTS (SELECT 1 FROM delivery_assignments a WHERE a.delivery_id=d.id AND a.rider_id=? AND a.status IN ('assigned','accepted'))",[$this->auth->requireRider()['rider']['id']]],
            default => throw new RuntimeException('Access denied.',403)
        };
    }
    private function select(string $condition='1=1', array $params=[]): array
    {
        [$scope,$args]=$this->scope();
        return $this->rows("SELECT d.*,o.order_no FROM deliveries d JOIN orders o ON o.id=d.order_id WHERE ($scope) AND ($condition) ORDER BY d.id DESC LIMIT 100",array_merge($args,$params));
    }
    public function getAll(array $filters=[]): array
    {
        $this->auth->requireStaff();
        return isset($filters['status']) ? $this->select('d.status=?',[$filters['status']]) : $this->select();
    }
    public function getById(int $id): array { return $this->select('d.id=?',[$id])[0] ?? throw new RuntimeException('Shipment not found.',404); }
    public function getByOrderId(int $id): array { return $this->select('d.order_id=?',[$id]); }
    public function getByTrackingNumber(string $tracking): array { return $this->select('d.tracking_no=?',[$tracking])[0] ?? throw new RuntimeException('Shipment not found.',404); }
    public function getDeliveryItems(int $id): array
    {
        $this->getById($id);
        return $this->rows('SELECT oi.* FROM delivery_items di JOIN order_items oi ON oi.id=di.order_item_id WHERE di.delivery_id=? ORDER BY oi.id',[$id]);
    }
    public function markReadyForPickup(int $id): array
    {
        $u=$this->auth->requireRole(['seller']);
        if ($this->pdo->inTransaction()) throw new RuntimeException('Unexpected transaction.',409);
        $this->pdo->beginTransaction();
        try {
            $d=$this->getById($id);
            $order=$this->rows('SELECT status FROM orders WHERE id=? FOR UPDATE',[$d['order_id']])[0] ?? null;
            if (!$order || !in_array($order['status'],['pending','to_ship'],true)) throw new RuntimeException('Order cannot be prepared.',409);
            $s=$this->pdo->prepare("UPDATE deliveries d JOIN stores s ON s.id=d.store_id SET d.status='ready_for_pickup',d.ready_at=NOW() WHERE d.id=? AND s.owner_id=? AND d.status='preparing'");
            $s->execute([$id,$u['id']]);
            if ($s->rowCount()!==1) throw new RuntimeException('Shipment cannot be prepared.',409);
            $this->history($id,'preparing','ready_for_pickup',$u['id'],'Seller marked ready');
            $this->pdo->commit();
        } catch(Throwable $e) { if($this->pdo->inTransaction()) $this->pdo->rollBack(); throw $e; }
        return $this->getById($id);
    }
}
