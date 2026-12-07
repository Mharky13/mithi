<?php
declare(strict_types=1);

namespace App\Inventory;

use InvalidArgumentException;
use PDO;
use RuntimeException;
use Throwable;

final class InventoryException extends RuntimeException
{
}

final class InventoryService
{
    public const MAX_QUANTITY = 1000000;
    public const DEFAULT_LOW_STOCK_THRESHOLD = 5;
    public const MAX_REASON_LENGTH = 255;
    public const MAX_PAGE_SIZE = 100;

    public function __construct(private PDO $database)
    {
    }

    public function listForStore(
        int $storeId,
        int $page = 1,
        int $pageSize = 20,
        string $keyword = '',
        string $state = ''
    ): array {
        if ($page < 1 || $pageSize < 1 || $pageSize > self::MAX_PAGE_SIZE) {
            throw new InvalidArgumentException('Invalid page or page size.');
        }
        if ($state !== '' && !in_array($state, ['In Stock', 'Low Stock', 'Out of Stock'], true)) {
            throw new InvalidArgumentException('Invalid stock-state filter.');
        }

        $where = ['p.store_id = :store_id', "p.status <> 'inactive'"];
        $parameters = ['store_id' => $storeId];
        if ($keyword !== '') {
            $where[] = 'p.name LIKE :keyword';
            $parameters['keyword'] = '%' . $keyword . '%';
        }

        $qtyExpr = 'COALESCE(i.quantity, 0)';
        $thresholdExpr = 'COALESCE(i.low_stock_threshold, ' . self::DEFAULT_LOW_STOCK_THRESHOLD . ')';
        $stateSql = "CASE
            WHEN {$qtyExpr} <= 0 THEN 'Out of Stock'
            WHEN {$qtyExpr} <= {$thresholdExpr} THEN 'Low Stock'
            ELSE 'In Stock'
        END";
        if ($state !== '') {
            $where[] = $stateSql . ' = :stock_state';
            $parameters['stock_state'] = $state;
        }
        $whereSql = implode(' AND ', $where);

        $count = $this->database->prepare("
            SELECT COUNT(*)
            FROM products p
            LEFT JOIN inventory i ON i.product_id = p.id
            WHERE {$whereSql}
        ");
        $this->bind($count, $parameters);
        $count->execute();
        $total = (int) $count->fetchColumn();

        $query = $this->database->prepare("
            SELECT COALESCE(i.id, 0) AS inventory_id,
                p.id AS product_id,
                p.name AS product_name,
                p.status AS product_status,
                {$qtyExpr} AS quantity,
                0 AS reserved,
                GREATEST({$qtyExpr}, 0) AS available,
                {$thresholdExpr} AS low_stock_threshold,
                {$stateSql} AS stock_state,
                i.updated_at
            FROM products p
            LEFT JOIN inventory i ON i.product_id = p.id
            WHERE {$whereSql}
            ORDER BY p.name ASC, p.id ASC
            LIMIT :row_limit OFFSET :row_offset
        ");
        $this->bind($query, $parameters);
        $query->bindValue(':row_limit', $pageSize, PDO::PARAM_INT);
        $query->bindValue(':row_offset', ($page - 1) * $pageSize, PDO::PARAM_INT);
        $query->execute();
        $items = $query->fetchAll(PDO::FETCH_ASSOC);

        foreach ($items as &$item) {
            foreach (['inventory_id', 'product_id', 'quantity', 'reserved', 'available', 'low_stock_threshold'] as $field) {
                $item[$field] = (int) $item[$field];
            }
        }
        unset($item);

        return [
            'items' => $items,
            'pagination' => [
                'page' => $page,
                'page_size' => $pageSize,
                'total' => $total,
                'total_pages' => $pageSize > 0 ? (int) ceil($total / $pageSize) : 0,
            ],
        ];
    }

    public function updateStock(
        int $inventoryId,
        int $storeId,
        mixed $newQuantity,
        string $reason,
        mixed $newThreshold = null
    ): array {
        $quantity = $this->validateQuantity($newQuantity);
        $reason = trim($reason);
        if ($reason === '' || mb_strlen($reason) > self::MAX_REASON_LENGTH) {
            throw new InvalidArgumentException('A valid adjustment reason (1-255 characters) is required.');
        }
        $threshold = $newThreshold === null || $newThreshold === ''
            ? null
            : $this->validateQuantity($newThreshold);

        return $this->transaction(function () use ($inventoryId, $storeId, $quantity, $threshold): array {
            $inventory = $this->ownedInventory($inventoryId, $storeId, true);
            $oldState = self::stockState($inventory);

            $update = $this->database->prepare("
                UPDATE inventory
                SET quantity = :quantity,
                    low_stock_threshold = COALESCE(:threshold, low_stock_threshold),
                    updated_at = NOW()
                WHERE id = :inventory_id
            ");
            $update->execute([
                'quantity' => $quantity,
                'threshold' => $threshold,
                'inventory_id' => $inventoryId,
            ]);

            $updated = $this->ownedInventory($inventoryId, $storeId);
            $newState = self::stockState($updated);
            $notifyLowStock = $newState !== $oldState && in_array($newState, ['Low Stock', 'Out of Stock'], true);

            if ($notifyLowStock) {
                $notif = $this->database->prepare("
                    INSERT INTO notifications (user_id, title, message, kind)
                    VALUES (:user_id, :title, :message, 'system')
                ");
                $notif->execute([
                    'user_id' => (int) $updated['owner_id'],
                    'title' => 'Inventory Alert: ' . $newState,
                    'message' => $updated['product_name'] . ' is now ' . $newState . ' (' . $quantity . ' left).',
                ]);
            }

            return [
                'inventory' => $updated,
                'available' => self::available($updated),
                'stock_state' => $newState,
                'notification_required' => $notifyLowStock,
            ];
        });
    }

    public static function stockState(array $inventory): string
    {
        $available = self::available($inventory);
        if ($available === 0) {
            return 'Out of Stock';
        }
        $threshold = (int) ($inventory['low_stock_threshold'] ?? self::DEFAULT_LOW_STOCK_THRESHOLD);
        if ($available <= $threshold) {
            return 'Low Stock';
        }
        return 'In Stock';
    }

    public static function available(array $inventory): int
    {
        return max(0, (int) ($inventory['quantity'] ?? 0));
    }

    private function validateQuantity(mixed $value): int
    {
        $quantity = filter_var($value, FILTER_VALIDATE_INT);
        if ($quantity === false || $quantity < 0 || $quantity > self::MAX_QUANTITY) {
            throw new InvalidArgumentException(
                'Stock quantity must be a whole number from 0 to ' . self::MAX_QUANTITY . '.'
            );
        }

        return $quantity;
    }

    private function ownedInventory(int $inventoryId, int $storeId, bool $lock = false): array
    {
        $query = $this->database->prepare("
            SELECT i.*, p.name AS product_name, p.store_id, st.owner_id
            FROM inventory i
            INNER JOIN products p ON p.id = i.product_id
            INNER JOIN stores st ON st.id = p.store_id
            WHERE i.id = :inventory_id
              AND p.store_id = :store_id" . ($lock ? ' FOR UPDATE' : '')
        );
        $query->execute(['inventory_id' => $inventoryId, 'store_id' => $storeId]);
        $inventory = $query->fetch(PDO::FETCH_ASSOC);
        if ($inventory === false) {
            throw new InventoryException('Inventory record not found or you do not own this product.');
        }

        return $inventory;
    }

    private function transaction(callable $action): mixed
    {
        $ownsTransaction = !$this->database->inTransaction();
        if ($ownsTransaction) {
            $this->database->beginTransaction();
        }
        try {
            $result = $action();
            if ($ownsTransaction) {
                $this->database->commit();
            }
            return $result;
        } catch (Throwable $error) {
            if ($ownsTransaction && $this->database->inTransaction()) {
                $this->database->rollBack();
            }
            throw $error;
        }
    }

    private function bind(\PDOStatement $statement, array $parameters): void
    {
        foreach ($parameters as $name => $value) {
            $statement->bindValue(
                ':' . $name,
                $value,
                is_int($value) ? PDO::PARAM_INT : PDO::PARAM_STR
            );
        }
    }
}