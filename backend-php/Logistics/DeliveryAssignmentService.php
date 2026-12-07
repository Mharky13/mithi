<?php

declare(strict_types=1);

require_once __DIR__ . '/LogisticsAuth.php';
require_once __DIR__ . '/DeliveryProofStorage.php';

final class DeliveryAssignmentService
{
    private const ACTIVE_ASSIGNMENTS = "('assigned','accepted')";
    private const FAILURE_REASONS = [
        'recipient_unavailable', 'incorrect_address', 'recipient_refused',
        'payment_unavailable', 'weather_condition', 'vehicle_problem', 'other',
    ];

    private LogisticsAuth $auth;

    public function __construct(private PDO $db)
    {
        $this->auth = new LogisticsAuth($db);
    }

    public function readyShipments(): array
    {
        $this->auth->requireStaff();
        return $this->rows(
            "SELECT d.id, o.order_no, d.store_id, s.name AS seller_name, d.tracking_no,
                    d.ready_at, d.pickup_address, d.shipping_fee, d.cod_amount
             FROM deliveries d JOIN orders o ON o.id=d.order_id JOIN stores s ON s.id=d.store_id
             WHERE d.status='ready_for_pickup' AND o.status NOT IN ('cancelled','delivered')
               AND NOT EXISTS (
                   SELECT 1 FROM delivery_assignments a WHERE a.delivery_id=d.id
                     AND a.status IN " . self::ACTIVE_ASSIGNMENTS . "
               )
             ORDER BY d.ready_at, d.id"
        );
    }

    public function availableRiders(): array
    {
        $this->auth->requireStaff();
        return $this->rows(
            "SELECT r.id, r.employee_code, u.first_name, u.last_name, r.vehicle_type
             FROM delivery_personnel r JOIN users u ON u.id=r.user_id
             WHERE r.availability='available' AND r.employment_status='active'
               AND u.status='active' AND u.role='rider'
               AND NOT EXISTS (
                   SELECT 1 FROM delivery_assignments a WHERE a.rider_id=r.id
                     AND a.status IN " . self::ACTIVE_ASSIGNMENTS . "
               )
             ORDER BY u.last_name, u.first_name, r.id"
        );
    }

    public function staffShipments(): array
    {
        $this->auth->requireStaff();
        return $this->rows(
            'SELECT d.id, o.order_no, d.store_id, s.name AS seller_name, d.tracking_no,
                    d.status, d.cod_amount, d.ready_at, d.delivered_at, d.confirmed_at,
                    a.id AS assignment_id, a.rider_id, a.status AS assignment_status,
                    (SELECT t.rescheduled_at FROM delivery_attempts t WHERE t.delivery_id=d.id ORDER BY t.attempt_number DESC LIMIT 1) AS retry_at
             FROM deliveries d JOIN orders o ON o.id=d.order_id JOIN stores s ON s.id=d.store_id
             LEFT JOIN delivery_assignments a ON a.delivery_id=d.id AND a.status IN ' . self::ACTIVE_ASSIGNMENTS . '
             ORDER BY d.id DESC LIMIT 200'
        );
    }

    public function riderShipments(): array
    {
        $actor = $this->auth->requireRider();
        $shipments = $this->rows(
            "SELECT a.id AS assignment_id, a.status AS assignment_status, a.assigned_at,

                    d.id, o.order_no, d.status, d.tracking_no, d.pickup_address, d.cod_amount,
                    CASE WHEN a.status='accepted' THEN o.ship_name END AS recipient,
                    CASE WHEN a.status='accepted' THEN o.ship_phone END AS recipient_phone,
                    CASE WHEN a.status='accepted' THEN o.ship_street END AS recipient_street,
                    CASE WHEN a.status='accepted' THEN o.ship_barangay END AS recipient_barangay,
                    CASE WHEN a.status='accepted' THEN o.ship_city END AS recipient_city,
                    CASE WHEN a.status='accepted' THEN o.ship_province END AS recipient_province
             FROM delivery_assignments a JOIN deliveries d ON d.id=a.delivery_id
             JOIN orders o ON o.id=d.order_id
             WHERE a.rider_id=? AND d.store_id IS NOT NULL
             ORDER BY a.id DESC LIMIT 200",
            [$actor['rider']['id']]
        );
        $ids = array_values(array_unique(array_column($shipments, 'id')));
        $products = [];
        if ($ids) {
            $parameters = implode(',',array_fill(0,count($ids),'?'));
            foreach ($this->rows(
                "SELECT i.delivery_id,o.product_name,o.quantity FROM delivery_items i
                 JOIN deliveries d ON d.id=i.delivery_id JOIN order_items o ON o.id=i.order_item_id AND o.order_id=d.order_id
                 WHERE i.delivery_id IN ($parameters) ORDER BY i.delivery_id,o.id",
                $ids
            ) as $item) {
                $products[(int)$item['delivery_id']][] = $item;
            }
        }
        foreach ($shipments as &$shipment) {
            $shipment['items'] = $products[(int)$shipment['id']] ?? [];
        }
        unset($shipment);
        return $shipments;
    }

    public function riderAttempts(): array
    {
        $rider = $this->auth->requireRider()['rider']['id'];
        $counts = $this->rows(
            "SELECT COALESCE(SUM(result='successful'),0) AS completed,
                    COALESCE(SUM(result='failed'),0) AS failed FROM delivery_attempts WHERE rider_id=?",
            [$rider]
        )[0];
        $items = $this->rows(
            'SELECT t.delivery_id,t.attempt_number,t.result,t.failure_reason,t.remarks,t.attempted_at,t.rescheduled_at,
                    o.order_no,d.tracking_no
             FROM delivery_attempts t JOIN deliveries d ON d.id=t.delivery_id JOIN orders o ON o.id=d.order_id
             WHERE t.rider_id=? ORDER BY t.id DESC LIMIT 200', [$rider]
        );
        return ['completed' => (int)$counts['completed'], 'failed' => (int)$counts['failed'], 'items' => $items];
    }

    public function assign(int $deliveryId, int $riderId): array
    {
        $actor = $this->auth->requireStaff();
        return $this->transaction(function () use ($deliveryId, $riderId, $actor): array {
            $shipment = $this->lockShipment($deliveryId);
            $this->requireReady($shipment);
            if ($this->activeAssignment($deliveryId)) {
                throw new RuntimeException('Shipment already has an active assignment.', 409);
            }
            $this->lockRiders([$riderId]);
            return $this->startAssignment($deliveryId, $riderId, $actor['id']);
        });
    }

    public function respond(int $assignmentId, bool $accept, ?string $remarks = null): array
    {
        $actor = $this->auth->requireRider();
        return $this->transaction(function () use ($assignmentId, $accept, $remarks, $actor): array {
            [$shipment, $assignment] = $this->lockAssignment($assignmentId);
            if ((int) $assignment['rider_id'] !== $actor['rider']['id']) {
                throw new RuntimeException('Assignment not found.', 404);
            }
            $this->requireReady($shipment);
            if ($assignment['status'] !== 'assigned') {
                throw new RuntimeException('Assignment has already been answered or ended.', 409);
            }
            $this->lockRiders([$actor['rider']['id']]);
            $this->requireActiveRider($actor['rider']['id']);
            if ($accept) {
                $this->write("UPDATE delivery_assignments SET status='accepted', accepted_at=UTC_TIMESTAMP() WHERE id=?", [$assignmentId]);
            } else {
                $this->endAssignment($assignment, 'rejected', $this->text($remarks, 500));
            }
            return ['assignment_id' => $assignmentId, 'delivery_id' => (int) $shipment['id'], 'status' => $accept ? 'accepted' : 'rejected'];
        });
    }

    public function cancel(int $assignmentId, ?string $remarks = null): array
    {
        return $this->replaceAssignment($assignmentId, null, $remarks);
    }

    public function reassign(int $assignmentId, int $newRiderId, ?string $remarks = null): array
    {
        return $this->replaceAssignment($assignmentId, $newRiderId, $remarks);
    }

    private function replaceAssignment(int $assignmentId, ?int $newRiderId, ?string $remarks): array
    {
        $actor = $this->auth->requireStaff();
        return $this->transaction(function () use ($assignmentId, $newRiderId, $remarks, $actor): array {
            [$shipment, $assignment] = $this->lockAssignment($assignmentId);
            $this->requireReady($shipment);
            if (!in_array($assignment['status'], ['assigned', 'accepted'], true)) {
                throw new RuntimeException('Only active assignments can be changed.', 409);
            }
            $oldRider = (int) $assignment['rider_id'];
            if ($oldRider === $newRiderId) {
                throw new RuntimeException('Choose a different rider for reassignment.', 422);
            }
            $this->lockRiders($newRiderId === null ? [$oldRider] : [$oldRider, $newRiderId]);
            $status = $newRiderId === null ? 'cancelled' : 'reassigned';
            $this->endAssignment($assignment, $status, $this->text($remarks, 500));
            return $newRiderId === null
                ? ['assignment_id' => $assignmentId, 'delivery_id' => (int) $shipment['id'], 'status' => $status]
                : $this->startAssignment((int) $shipment['id'], $newRiderId, $actor['id']);
        });
    }

    public function advance(int $deliveryId, string $status): array
    {
        $actor = $this->auth->requireRider();
        $previous = ['picked_up' => 'ready_for_pickup', 'out_for_delivery' => 'picked_up'][$status] ?? null;
        if ($previous === null) {
            throw new RuntimeException('Unsupported shipment status.', 422);
        }
        return $this->transaction(function () use ($deliveryId, $previous, $status, $actor): array {
            $shipment = $this->lockShipment($deliveryId);
            $this->acceptedAssignment($deliveryId, $actor['rider']['id']);
            return $this->transition($shipment, $previous, $status, $actor['id']);
        });
    }

    public function updateLocation(int $deliveryId, float $latitude, float $longitude): void
    {
        $actor = $this->auth->requireRider();
        if (!is_finite($latitude) || !is_finite($longitude) || abs($latitude) > 90 || abs($longitude) > 180) {
            throw new RuntimeException('Invalid shipment coordinates.', 422);
        }
        $this->transaction(function () use ($deliveryId, $latitude, $longitude, $actor): void {
            $shipment = $this->lockShipment($deliveryId);
            $this->acceptedAssignment($deliveryId, $actor['rider']['id']);
            if (!in_array($shipment['status'], ['picked_up', 'out_for_delivery'], true)) {
                throw new RuntimeException('Location is available only in transit.', 409);
            }
            $this->write('UPDATE deliveries SET current_lat=?, current_lng=?, location_updated_at=UTC_TIMESTAMP() WHERE id=?', [$latitude, $longitude, $deliveryId]);
        });
    }

    public function complete(
        int $deliveryId,
        string $recipient,
        string|array $photoInput,
        int $collectedCentavos,
        DeliveryProofStorage $storage,
        ?string $remarks = null
    ): array {
        $actor = $this->auth->requireRider();
        $photoBytes = is_array($photoInput) ? DeliveryProofStorage::readUpload($photoInput) : $photoInput;
        $recipient = $this->text($recipient, 150);
        $remarks = $this->text($remarks, 500);
        if ($recipient === null || $collectedCentavos < 0) {
            throw new RuntimeException('Recipient and COD collection amount are required.', 422);
        }
        $photo = null;
        $databaseWorkFinished = false;
        try {
            return $this->transaction(function () use ($deliveryId, $recipient, $photoBytes, $collectedCentavos, $storage, $remarks, $actor, &$photo, &$databaseWorkFinished): array {
                $shipment = $this->lockShipment($deliveryId);
                $assignment = $this->acceptedAssignment($deliveryId, $actor['rider']['id']);
                if ($shipment['status'] !== 'out_for_delivery') {
                    throw new RuntimeException('Shipment must be out for delivery.', 409);
                }
                $cod = $this->cents($shipment['cod_amount']);
                if ($collectedCentavos !== $cod) {
                    throw new RuntimeException('Collected amount must match shipment COD.', 422);
                }
                $payment = $this->codPayment($shipment);
                $photo = $storage->store($photoBytes);
                $this->write(
                    'INSERT INTO delivery_proofs (delivery_id,rider_id,recipient_name,photo_path,remarks,delivered_at)
                     VALUES (?,?,?,?,?,UTC_TIMESTAMP())',
                    [$deliveryId, $assignment['rider_id'], $recipient, $photo, $remarks]
                );
                $this->recordAttempt($deliveryId, (int) $assignment['rider_id'], 'successful', null, $remarks, null);
                $this->endAssignment($assignment, 'completed', null);
                $result = $this->transition($shipment, 'out_for_delivery', 'delivered', $actor['id'], $remarks, $payment);
                $databaseWorkFinished = true;
                return $result;
            });
        } catch (Throwable $error) {
            // Preserve the photo on an ambiguous commit outcome. Removing it could orphan a committed proof.
            if ($photo !== null && !$databaseWorkFinished) {
                $storage->remove($photo);
            }
            throw $error;
        }
    }

    public function proofDetails(int $deliveryId): array
    {
        $proof = $this->authorizedProof($deliveryId);
        unset($proof['photo_path']);
        return $proof;
    }

    public function proof(int $deliveryId, DeliveryProofStorage $storage): array
    {
        $proof = $this->authorizedProof($deliveryId);
        $photo = $storage->read($proof['photo_path']);
        unset($proof['photo_path']);
        return $proof + $photo;
    }

    private function authorizedProof(int $deliveryId): array
    {
        $actor = $this->auth->requireRole(['admin', 'logistics_staff', 'customer', 'rider', 'seller']);
        [$scope, $parameters] = match ($actor['role']) {
            'customer' => ['o.user_id=?', [$actor['id']]],
            'rider' => ['p.rider_id=?', [$this->auth->requireRider()['rider']['id']]],
            'seller' => ['s.owner_id=?', [$actor['id']]],
            default => ['1=1', []],
        };
        $proof = $this->rows(
            "SELECT p.delivery_id, p.rider_id, p.recipient_name, p.photo_path, p.remarks, p.delivered_at
             FROM delivery_proofs p JOIN deliveries d ON d.id=p.delivery_id
             JOIN orders o ON o.id=d.order_id JOIN stores s ON s.id=d.store_id
             WHERE p.delivery_id=? AND d.status='delivered' AND $scope",
            [$deliveryId, ...$parameters]
        )[0] ?? null;
        if (!$proof) {
            throw new RuntimeException('Delivery proof not found.', 404);
        }
        return $proof;
    }

    public function confirmReceipt(int $deliveryId, string $orderNo): array
    {
        $actor = $this->auth->requireRole(['customer']);
        return $this->transaction(function () use ($deliveryId, $orderNo, $actor): array {
            $shipment = $this->lockShipment($deliveryId, $actor['id'], $orderNo);
            if ($shipment['status'] !== 'delivered') {
                throw new RuntimeException('Only delivered shipments can be confirmed.', 409);
            }
            $this->write('UPDATE deliveries SET confirmed_at=COALESCE(confirmed_at,UTC_TIMESTAMP()) WHERE id=?', [$deliveryId]);
            return ['delivery_id' => $deliveryId, 'confirmed_at' => $this->rows('SELECT confirmed_at FROM deliveries WHERE id=?', [$deliveryId])[0]['confirmed_at']];
        });
    }

    public function fail(int $deliveryId, string $reason, ?string $remarks = null, ?string $retryAt = null): array
    {
        $actor = $this->auth->requireRider();
        if (!in_array($reason, self::FAILURE_REASONS, true)) {
            throw new RuntimeException('Choose a valid failure reason.', 422);
        }
        $remarks = $this->text($remarks, 500);
        return $this->transaction(function () use ($deliveryId, $reason, $remarks, $retryAt, $actor): array {
            $shipment = $this->lockShipment($deliveryId);
            $assignment = $this->acceptedAssignment($deliveryId, $actor['rider']['id']);
            if ($shipment['status'] !== 'out_for_delivery') {
                throw new RuntimeException('Only shipments out for delivery can record a failed attempt.', 409);
            }
            $this->recordAttempt($deliveryId, (int) $assignment['rider_id'], 'failed', $reason, $remarks, $this->retryTime($retryAt));
            $this->endAssignment($assignment, 'completed', $reason);
            return $this->transition($shipment, 'out_for_delivery', 'failed', $actor['id'], $reason);
        });
    }

    public function scheduleRetry(int $deliveryId, string $retryAt): array
    {
        $actor = $this->auth->requireStaff();
        return $this->transaction(function () use ($deliveryId, $retryAt, $actor): array {
            $shipment = $this->lockShipment($deliveryId);
            $time = $this->retryTime($retryAt);
            if ($time === null) throw new RuntimeException('A future UTC retry date is required.', 422);
            if ($shipment['status'] !== 'failed' || $this->activeAssignment($deliveryId)) {
                throw new RuntimeException('Only an unassigned failed shipment can be rescheduled.', 409);
            }
            $attempt = $this->rows(
                "SELECT id,rescheduled_at FROM delivery_attempts WHERE delivery_id=? AND result='failed' ORDER BY attempt_number DESC LIMIT 1 FOR UPDATE",
                [$deliveryId]
            )[0] ?? null;
            if (!$attempt) throw new RuntimeException('Failed attempt not found.', 409);
            if ($attempt['rescheduled_at'] !== $time) {
                $this->write('UPDATE delivery_attempts SET rescheduled_at=? WHERE id=?', [$time, $attempt['id']]);
                $this->write(
                    'INSERT INTO delivery_status_history (delivery_id,previous_status,new_status,changed_by,remarks) VALUES (?,?,?,?,?)',
                    [$deliveryId, 'failed', 'failed', $actor['id'], 'Retry rescheduled to ' . $time . ' UTC']
                );
            }
            return ['delivery_id' => $deliveryId, 'rescheduled_at' => $time];
        });
    }

    public function retry(int $deliveryId): array
    {
        $actor = $this->auth->requireStaff();
        return $this->transaction(function () use ($deliveryId, $actor): array {
            $shipment = $this->lockShipment($deliveryId);
            if ($shipment['status'] !== 'failed' || $this->activeAssignment($deliveryId)) {
                throw new RuntimeException('Only failed shipments without an active assignment can be retried.', 409);
            }
            $attempt = $this->rows(
                "SELECT rescheduled_at FROM delivery_attempts WHERE delivery_id=? AND result='failed' ORDER BY attempt_number DESC LIMIT 1",
                [$deliveryId]
            )[0] ?? null;
            if (!$attempt || ($attempt['rescheduled_at'] !== null && strcmp($attempt['rescheduled_at'], gmdate('Y-m-d H:i:s')) > 0)) {
                throw new RuntimeException('The shipment is not eligible for retry yet.', 409);
            }
            return $this->transition($shipment, 'failed', 'ready_for_pickup', $actor['id'], 'Staff returned shipment to the pickup queue');
        });
    }

    public function history(int $deliveryId): array
    {
        $actor = $this->auth->requireLogisticsUser();
        if ($actor['role'] === 'rider') {
            $rider = $this->auth->requireRider()['rider']['id'];
            if (!$this->rows('SELECT id FROM delivery_assignments WHERE delivery_id=? AND rider_id=? LIMIT 1', [$deliveryId, $rider])) {
                throw new RuntimeException('Shipment not found.', 404);
            }
        }
        if (!$this->rows('SELECT id FROM deliveries WHERE id=? AND store_id IS NOT NULL', [$deliveryId])) {
            throw new RuntimeException('Shipment not found.', 404);
        }
        return [
            'assignments' => $this->rows(
                'SELECT id,rider_id,assigned_by,status,assigned_at,accepted_at,completed_at,ended_at,remarks
                 FROM delivery_assignments WHERE delivery_id=?' . ($actor['role'] === 'rider' ? ' AND rider_id=?' : '') . ' ORDER BY id',
                $actor['role'] === 'rider' ? [$deliveryId, $rider] : [$deliveryId]
            ),
            'statuses' => $this->rows(
                'SELECT previous_status,new_status,created_at FROM delivery_status_history WHERE delivery_id=? ORDER BY id',
                [$deliveryId]
            ),
            'attempts' => $this->rows(
                'SELECT attempt_number,result,failure_reason,remarks,attempted_at,rescheduled_at
                 FROM delivery_attempts WHERE delivery_id=?' . ($actor['role'] === 'rider' ? ' AND rider_id=?' : '') . ' ORDER BY attempt_number',
                $actor['role'] === 'rider' ? [$deliveryId, $rider] : [$deliveryId]
            ),
        ];
    }

    private function transaction(callable $work): mixed
    {
        if ($this->db->inTransaction()) {
            throw new LogicException('Shipment operations require a separate transaction.');
        }
        $this->db->beginTransaction();
        try {
            $result = $work();
            $this->db->commit();
            return $result;
        } catch (Throwable $error) {
            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }
            throw $error;
        }
    }

    // Lock the parent before its shipments, then riders in ID order. This serializes sibling reconciliation.
    private function lockShipment(int $deliveryId, ?int $customer = null, ?string $orderNo = null): array
    {
        $link = $this->rows('SELECT order_id FROM deliveries WHERE id=? AND store_id IS NOT NULL', [$deliveryId])[0] ?? null;
        $order = $link ? $this->rows('SELECT id,user_id,order_no,status,total,payment_status FROM orders WHERE id=? FOR UPDATE', [$link['order_id']])[0] ?? null : null;
        if (!$order || ($customer !== null && ((int) $order['user_id'] !== $customer || $order['order_no'] !== $orderNo))) {
            throw new RuntimeException('Shipment not found.', 404);
        }
        if ($order['status'] === 'cancelled') {
            throw new RuntimeException('Order is cancelled.', 409);
        }
        $shipment = $this->rows(
            'SELECT id,order_id,status,cod_amount FROM deliveries WHERE id=? AND order_id=? AND store_id IS NOT NULL FOR UPDATE',
            [$deliveryId, $order['id']]
        )[0] ?? null;
        if (!$shipment) {
            throw new RuntimeException('Shipment not found.', 404);
        }
        return $shipment + ['order' => $order];
    }

    private function lockAssignment(int $assignmentId): array
    {
        $link = $this->rows('SELECT delivery_id FROM delivery_assignments WHERE id=?', [$assignmentId])[0] ?? null;
        if (!$link) {
            throw new RuntimeException('Assignment not found.', 404);
        }
        $shipment = $this->lockShipment((int) $link['delivery_id']);
        $assignment = $this->rows('SELECT * FROM delivery_assignments WHERE id=? AND delivery_id=? FOR UPDATE', [$assignmentId, $shipment['id']])[0] ?? null;
        if (!$assignment) {
            throw new RuntimeException('Assignment not found.', 404);
        }
        return [$shipment, $assignment];
    }

    private function activeAssignment(int $deliveryId): ?array
    {
        $rows = $this->rows(
            'SELECT * FROM delivery_assignments WHERE delivery_id=? AND status IN ' . self::ACTIVE_ASSIGNMENTS . ' FOR UPDATE',
            [$deliveryId]
        );
        if (count($rows) > 1) {
            throw new RuntimeException('Shipment has inconsistent active assignments.', 409);
        }
        return $rows[0] ?? null;
    }

    private function acceptedAssignment(int $deliveryId, int $riderId): array
    {
        $assignment = $this->activeAssignment($deliveryId);
        if (!$assignment || (int) $assignment['rider_id'] !== $riderId) {
            throw new RuntimeException('Shipment not found.', 404);
        }
        if ($assignment['status'] !== 'accepted') {
            throw new RuntimeException('The assigned rider must accept first.', 409);
        }
        $this->lockRiders([$riderId]);
        $this->requireActiveRider($riderId);
        return $assignment;
    }

    private function lockRiders(array $ids): void
    {
        sort($ids, SORT_NUMERIC);
        foreach ($ids as $id) {
            if (!$this->rows('SELECT id FROM delivery_personnel WHERE id=? FOR UPDATE', [$id])) {
                throw new RuntimeException('Rider not found.', 404);
            }
        }
    }

    private function requireActiveRider(int $riderId): array
    {
        $rider = $this->rows(
            "SELECT r.availability FROM delivery_personnel r JOIN users u ON u.id=r.user_id
             WHERE r.id=? AND r.employment_status='active' AND u.status='active' AND u.role='rider' FOR UPDATE",
            [$riderId]
        )[0] ?? null;
        if (!$rider) {
            throw new RuntimeException('Rider is inactive or ineligible.', 409);
        }
        return $rider;
    }

    private function requireReady(array $shipment): void
    {
        if ($shipment['status'] !== 'ready_for_pickup' || $shipment['order']['status'] === 'delivered') {
            throw new RuntimeException('Shipment is not ready for pickup.', 409);
        }
    }

    private function startAssignment(int $deliveryId, int $riderId, int $actorId): array
    {
        $rider = $this->requireActiveRider($riderId);
        if ($rider['availability'] !== 'available' || $this->rows(
            'SELECT id FROM delivery_assignments WHERE rider_id=? AND status IN ' . self::ACTIVE_ASSIGNMENTS . ' FOR UPDATE',
            [$riderId]
        )) {
            throw new RuntimeException('Rider is not available.', 409);
        }
        $this->write('INSERT INTO delivery_assignments (delivery_id,rider_id,assigned_by) VALUES (?,?,?)', [$deliveryId, $riderId, $actorId]);
        $id = (int) $this->db->lastInsertId();
        $this->write("UPDATE delivery_personnel SET availability='busy' WHERE id=?", [$riderId]);
        return ['assignment_id' => $id, 'delivery_id' => $deliveryId, 'rider_id' => $riderId, 'status' => 'assigned'];
    }

    private function endAssignment(array $assignment, string $status, ?string $remarks): void
    {
        $this->write(
            "UPDATE delivery_assignments SET status=?, ended_at=UTC_TIMESTAMP(), remarks=?,
             completed_at=CASE WHEN ?='completed' THEN UTC_TIMESTAMP() ELSE completed_at END WHERE id=?",
            [$status, $remarks, $status, $assignment['id']]
        );
        $rider = (int) $assignment['rider_id'];
        if (!$this->rows('SELECT id FROM delivery_assignments WHERE rider_id=? AND status IN ' . self::ACTIVE_ASSIGNMENTS . ' FOR UPDATE', [$rider])) {
            $this->write(
                "UPDATE delivery_personnel r JOIN users u ON u.id=r.user_id
                 SET r.availability=CASE WHEN r.employment_status='active' AND u.status='active' AND u.role='rider' THEN 'available' ELSE 'offline' END
                 WHERE r.id=? AND r.availability='busy'",
                [$rider]
            );
        }
    }

    private function transition(array $shipment, string $expected, string $next, int $actor, ?string $remarks = null, ?array $payment = null): array
    {
        if ($shipment['status'] !== $expected || $shipment['order']['status'] === 'delivered') {
            throw new RuntimeException('Shipment cannot make that status transition.', 409);
        }
        $fields = match ($next) {
            'picked_up' => ', picked_up_at=UTC_TIMESTAMP(), shipped_at=UTC_TIMESTAMP()',
            'delivered' => ', delivered_at=UTC_TIMESTAMP()',
            'ready_for_pickup' => ', ready_at=UTC_TIMESTAMP(), picked_up_at=NULL, shipped_at=NULL, current_lat=NULL, current_lng=NULL, location_updated_at=NULL',
            default => '',
        };
        $this->write('UPDATE deliveries SET status=?, updated_at=UTC_TIMESTAMP()' . $fields . ' WHERE id=?', [$next, $shipment['id']]);
        $this->write(
            'INSERT INTO delivery_status_history (delivery_id,previous_status,new_status,changed_by,remarks) VALUES (?,?,?,?,?)',
            [$shipment['id'], $expected, $next, $actor, $remarks]
        );
        $order = $this->syncParent($shipment['order'], $payment);
        return ['delivery_id' => (int) $shipment['id'], 'status' => $next, 'order_status' => $order];
    }

    private function syncParent(array $order, ?array $payment): string
    {
        $shipments = $this->rows(
            'SELECT d.status,d.store_id,d.cod_amount,p.id AS proof_id FROM deliveries d
             LEFT JOIN delivery_proofs p ON p.delivery_id=d.id WHERE d.order_id=? ORDER BY d.id FOR UPDATE',
            [$order['id']]
        );
        // Independent and legacy rows must never be aggregated together.
        foreach ($shipments as $item) {
            if ($item['store_id'] === null) {
                throw new RuntimeException('Mixed legacy and independent fulfillment cannot be reconciled.', 409);
            }
        }
        $statuses = array_column($shipments, 'status');
        $rank = ['pending' => 0, 'to_ship' => 1, 'shipped' => 2, 'out_for_delivery' => 3, 'delivered' => 4];
        $next = $order['status'];
        if ($statuses && count(array_filter($statuses, fn(string $state): bool => $state === 'delivered')) === count($statuses)) {
            if ($payment === null) {
                throw new RuntimeException('Final COD reconciliation is required.', 409);
            }
            $cod = 0;
            foreach ($shipments as $item) {
                if ($item['proof_id'] === null) {
                    throw new RuntimeException('Every shipment must have verified delivery proof.', 409);
                }
                $cod += $this->cents($item['cod_amount']);
            }
            if ($cod !== $this->cents($order['total'])) {
                throw new RuntimeException('Shipment COD does not reconcile with the order.', 409);
            }
            $this->write("UPDATE payments SET status='paid',paid_at=UTC_TIMESTAMP() WHERE id=?", [$payment['id']]);
            $this->write("UPDATE orders SET payment_status='paid' WHERE id=?", [$order['id']]);
            $next = 'delivered';
        } elseif (in_array('out_for_delivery', $statuses, true) || in_array('delivered', $statuses, true)) {
            $next = 'out_for_delivery';
        } elseif (in_array('picked_up', $statuses, true) || in_array('failed', $statuses, true)) {
            $next = 'shipped';
        } elseif (in_array('ready_for_pickup', $statuses, true)) {
            $next = 'to_ship';
        }
        if (($rank[$next] ?? -1) > ($rank[$order['status']] ?? -1)) {
            $this->write('UPDATE orders SET status=?,updated_at=UTC_TIMESTAMP() WHERE id=?', [$next, $order['id']]);
            $this->write(
                'INSERT INTO order_status_history (id,order_id,status,note) SELECT COALESCE(MAX(id),0)+1,?,?,? FROM order_status_history',
                [$order['id'], $next, 'Independent shipment progress']
            );
            return $next;
        }
        return $order['status'];
    }

    private function codPayment(array $shipment): array
    {
        $order = $shipment['order'];
        $payments = $this->rows('SELECT id,amount,method,status FROM payments WHERE order_id=? FOR UPDATE', [$order['id']]);
        $payment = $payments[0] ?? null;
        if (count($payments) !== 1 || $payment['method'] !== 'cod' || $payment['status'] !== 'pending'
            || $order['payment_status'] !== 'unpaid' || $this->cents($payment['amount']) !== $this->cents($order['total'])) {
            throw new RuntimeException('Parent order has no reconcilable pending COD payment.', 409);
        }
        $shipments = $this->rows('SELECT store_id,cod_amount FROM deliveries WHERE order_id=? ORDER BY id FOR UPDATE', [$order['id']]);
        $total = 0;
        foreach ($shipments as $item) {
            if ($item['store_id'] === null) {
                throw new RuntimeException('Mixed legacy and independent fulfillment cannot be reconciled.', 409);
            }
            $total += $this->cents($item['cod_amount']);
        }
        if ($total !== $this->cents($order['total'])) {
            throw new RuntimeException('Shipment COD does not reconcile with the order.', 409);
        }
        return $payment;
    }

    private function recordAttempt(int $deliveryId, int $rider, string $result, ?string $reason, ?string $remarks, ?string $retryAt): void
    {
        $number = (int) $this->rows('SELECT COALESCE(MAX(attempt_number),0)+1 AS n FROM delivery_attempts WHERE delivery_id=? FOR UPDATE', [$deliveryId])[0]['n'];
        $this->write(
            'INSERT INTO delivery_attempts (delivery_id,rider_id,attempt_number,result,failure_reason,remarks,rescheduled_at) VALUES (?,?,?,?,?,?,?)',
            [$deliveryId, $rider, $number, $result, $reason, $remarks, $retryAt]
        );
    }

    private function retryTime(?string $value): ?string
    {
        if ($value === null || $value === '') {
            return null;
        }
        if (!preg_match('/\A\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\z/', $value)) {
            throw new RuntimeException('Retry date must be a future UTC timestamp.', 422);
        }
        $date = DateTimeImmutable::createFromFormat('!Y-m-d H:i:s', $value, new DateTimeZone('UTC'));
        if (!$date || $date->format('Y-m-d H:i:s') !== $value || $date <= new DateTimeImmutable('now', new DateTimeZone('UTC'))) {
            throw new RuntimeException('Retry date must be a future UTC timestamp.', 422);
        }
        return $value;
    }

    private function cents(mixed $amount): int
    {
        if (!is_numeric($amount) || !is_finite((float) $amount) || $amount < 0) {
            throw new RuntimeException('Shipment COD is missing or invalid.', 409);
        }
        return (int) round((float) $amount * 100);
    }

    private function text(?string $text, int $limit): ?string
    {
        $text = trim($text ?? '');
        if (preg_match('//u', $text) !== 1 || strlen($text) > $limit) {
            throw new RuntimeException('Invalid or oversized shipment details.', 422);
        }
        return $text === '' ? null : $text;
    }

    private function rows(string $sql, array $params = []): array
    {
        $statement = $this->db->prepare($sql);
        $statement->execute($params);
        return $statement->fetchAll(PDO::FETCH_ASSOC);
    }

    private function write(string $sql, array $params): void
    {
        $this->db->prepare($sql)->execute($params);
    }
}
