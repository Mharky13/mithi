<?php

declare(strict_types=1);

require_once __DIR__ . '/LogisticsAuth.php';

final class DeliveryReportingService
{
    private const STATUSES = [
        'pending', 'preparing', 'ready_for_pickup', 'picked_up', 'shipped',
        'out_for_delivery', 'delivered', 'failed', 'cancelled',
    ];
    private LogisticsAuth $auth;

    public function __construct(private PDO $db)
    {
        $this->auth = new LogisticsAuth($db);
    }

    public function dashboard(array $filters): array
    {
        $this->auth->requireStaff();
        [$where, $args] = $this->filter($filters);
        return $this->summary($where, $args);
    }

    public function report(array $filters): array
    {
        $this->auth->requireStaff();
        [$where, $args] = $this->filter($filters);

        // Scope by shipment creation date. Count attempt rows independently of assignments and items.
        $performance = $this->query(
            "SELECT r.id AS rider_id, r.employee_code, u.first_name, u.last_name,
                    COUNT(*) AS attempts, COUNT(DISTINCT d.id) AS distinct_shipments,
                    SUM(t.result='successful') AS successful_attempts, SUM(t.result='failed') AS failed_attempts
             FROM delivery_attempts t JOIN deliveries d ON d.id=t.delivery_id
             JOIN orders o ON o.id=d.order_id JOIN delivery_personnel r ON r.id=t.rider_id
             JOIN users u ON u.id=r.user_id $where
             GROUP BY r.id,r.employee_code,u.first_name,u.last_name ORDER BY r.id", $args
        );
        foreach ($performance as &$rider) {
            foreach (['rider_id','attempts','distinct_shipments','successful_attempts','failed_attempts'] as $field) {
                $rider[$field] = (int) $rider[$field];
            }
            $rider['attempt_success_percent'] = round($rider['successful_attempts'] * 100 / $rider['attempts'], 2);
        }
        unset($rider);
        return ['summary' => $this->summary($where, $args), 'personnel' => $performance];
    }

    public function shipments(array $filters, int $page = 1, int $limit = 50): array
    {
        $this->auth->requireStaff();
        [$where, $args] = $this->filter($filters);
        $term = $filters['q'] ?? '';
        if (!is_string($term) || strlen($term) > 100) throw new RuntimeException('Invalid shipment search.', 422);
        if (trim($term) !== '') {
            $where .= ' AND (LOCATE(?, o.order_no) > 0 OR LOCATE(?, d.tracking_no) > 0)';
            $args[] = trim($term);
            $args[] = trim($term);
        }
        $window = $this->window($page, $limit);
        $base = "FROM deliveries d JOIN orders o ON o.id=d.order_id LEFT JOIN stores s ON s.id=d.store_id $where";
        $items = $this->query(
            "SELECT d.id,d.store_id,s.name AS seller_name,o.order_no,d.status,d.tracking_no,
                    d.shipping_fee,d.cod_amount,d.ready_at,d.delivered_at,d.confirmed_at,
                    a.id AS assignment_id,a.rider_id,a.status AS assignment_status,
                    (SELECT t.rescheduled_at FROM delivery_attempts t WHERE t.delivery_id=d.id AND t.result='failed'
                     ORDER BY t.attempt_number DESC LIMIT 1) AS retry_at
             FROM deliveries d JOIN orders o ON o.id=d.order_id LEFT JOIN stores s ON s.id=d.store_id
             LEFT JOIN delivery_assignments a ON a.id=(
                 SELECT aa.id FROM delivery_assignments aa WHERE aa.delivery_id=d.id AND aa.status IN ('assigned','accepted')
                 ORDER BY aa.id DESC LIMIT 1
             ) $where ORDER BY d.id DESC $window", $args
        );
        return ['items' => $items, 'total' => (int) $this->query("SELECT COUNT(*) AS n $base", $args)[0]['n'], 'page' => $page, 'limit' => $limit];
    }

    public function details(int $id): array
    {
        $this->auth->requireStaff();
        $row = $this->query(
            'SELECT d.id,d.store_id,s.name AS seller_name,o.order_no,d.status,d.tracking_no,d.shipping_fee,
                    d.cod_amount,d.pickup_address,d.ready_at,d.picked_up_at,d.delivered_at,d.confirmed_at,
                    d.current_lat,d.current_lng,d.location_updated_at,o.ship_name,o.ship_phone,o.ship_street,
                    o.ship_barangay,o.ship_city,o.ship_province,o.ship_postal
             FROM deliveries d JOIN orders o ON o.id=d.order_id LEFT JOIN stores s ON s.id=d.store_id WHERE d.id=?', [$id]
        )[0] ?? null;
        if (!$row) {
            throw new RuntimeException('Shipment not found.', 404);
        }
        $row['items'] = $this->query(
            'SELECT oi.product_id,oi.variant_id,oi.product_name,oi.quantity,oi.unit_price,oi.subtotal
             FROM order_items oi WHERE EXISTS (
                 SELECT 1 FROM deliveries d WHERE d.id=? AND d.order_id=oi.order_id
                     AND (d.store_id IS NULL OR EXISTS (
                         SELECT 1 FROM delivery_items i WHERE i.delivery_id=d.id AND i.order_item_id=oi.id
                     ))
             ) ORDER BY oi.id', [$id]
        );
        return $row;
    }

    public function attempts(array $filters, int $page = 1, int $limit = 50): array
    {
        $this->auth->requireStaff();
        [$where, $args] = $this->filter($filters);
        if (($filters['failed_only'] ?? '') === '1') {
            $where .= " AND t.result='failed'";
        }
        if (isset($filters['delivery_id'])) {
            $id = filter_var($filters['delivery_id'], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
            if ($id === false) throw new RuntimeException('Invalid shipment identifier.', 422);
            $where .= ' AND d.id=?';
            $args[] = $id;
        }
        $window = $this->window($page, $limit);
        $base = "FROM delivery_attempts t JOIN deliveries d ON d.id=t.delivery_id JOIN orders o ON o.id=d.order_id $where";
        $items = $this->query(
            "SELECT t.delivery_id,o.order_no,t.rider_id,t.attempt_number,t.result,t.failure_reason,
                    t.remarks,t.attempted_at,t.rescheduled_at $base ORDER BY t.attempted_at DESC,t.id DESC $window", $args
        );
        return ['items' => $items, 'total' => (int) $this->query("SELECT COUNT(*) AS n $base", $args)[0]['n'], 'page' => $page, 'limit' => $limit];
    }

    private function summary(string $where, array $args): array
    {
        $row = $this->query(
            "SELECT COUNT(*) AS total_shipments,
                    COALESCE(SUM(x.status='ready_for_pickup'),0) AS awaiting_pickup,
                    COALESCE(SUM(x.has_assignment),0) AS assigned,
                    COALESCE(SUM(NOT x.has_assignment AND x.store_id IS NOT NULL AND x.status IN ('preparing','ready_for_pickup','failed')),0) AS unassigned,
                    COALESCE(SUM(x.status IN ('picked_up','shipped','out_for_delivery')),0) AS in_transit,
                    COALESCE(SUM(x.status='delivered'),0) AS completed,
                    COALESCE(SUM(x.status='failed'),0) AS failed,
                    COALESCE(SUM(x.fee),0) AS delivery_fee_total,
                    COALESCE(SUM(x.collected),0) AS recorded_cod_collections
             FROM (
                SELECT d.status,d.store_id,d.shipping_fee AS fee,
                       EXISTS(SELECT 1 FROM delivery_assignments a WHERE a.delivery_id=d.id AND a.status IN ('assigned','accepted')) AS has_assignment,
                       CASE WHEN d.store_id IS NOT NULL AND d.status='delivered'
                         AND EXISTS(SELECT 1 FROM delivery_proofs p WHERE p.delivery_id=d.id)
                         AND EXISTS(SELECT 1 FROM delivery_attempts t WHERE t.delivery_id=d.id AND t.result='successful')
                         AND EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.method='cod')
                       THEN d.cod_amount ELSE 0 END AS collected
                FROM deliveries d JOIN orders o ON o.id=d.order_id $where
             ) x", $args
        )[0];
        foreach (['total_shipments','awaiting_pickup','assigned','unassigned','in_transit','completed','failed'] as $field) {
            $row[$field] = (int) $row[$field];
        }
        $terminal = $row['completed'] + $row['failed'];
        $row['delivery_success_percent'] = $terminal ? round($row['completed'] * 100 / $terminal, 2) : null;
        return $row;
    }

    private function filter(array $filters): array
    {
        $where = ['1=1'];
        $args = [];
        $from = $this->date($filters['from'] ?? null);
        $to = $this->date($filters['to'] ?? null);
        if ($from && $to && $from > $to) throw new RuntimeException('Start date must precede end date.', 422);
        if ($from) {
            $where[] = 'COALESCE(d.created_at,o.created_at)>=?';
            $args[] = $from->format('Y-m-d');
        }
        if ($to) {
            $where[] = 'COALESCE(d.created_at,o.created_at)<?';
            $args[] = $to->modify('+1 day')->format('Y-m-d');
        }
        $status = $filters['status'] ?? null;
        if ($status !== null && $status !== '') {
            if (!in_array($status,self::STATUSES,true)) throw new RuntimeException('Invalid shipment status filter.', 422);
            $where[] = 'd.status=?';
            $args[] = $status;
        }
        return ['WHERE ' . implode(' AND ', $where), $args];
    }

    private function date(mixed $value): ?DateTimeImmutable
    {
        if ($value === null || $value === '') return null;
        $date = is_string($value) ? DateTimeImmutable::createFromFormat('!Y-m-d', $value, new DateTimeZone('UTC')) : false;
        if (!$date || $date->format('Y-m-d') !== $value) throw new RuntimeException('Use valid dates in YYYY-MM-DD format.', 422);
        return $date;
    }

    private function window(int $page, int $limit): string
    {
        if ($page < 1 || $page > 100000 || $limit < 1 || $limit > 100) throw new RuntimeException('Invalid page or limit.', 422);
        return 'LIMIT ' . $limit . ' OFFSET ' . (($page - 1) * $limit);
    }

    private function query(string $sql, array $args): array
    {
        $stmt = $this->db->prepare($sql);
        $stmt->execute($args);
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }
}
