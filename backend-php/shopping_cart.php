<?php
declare(strict_types=1);

require_once __DIR__ . '/database.php';
require_once __DIR__ . '/Auth.php';

final class CartApiException extends RuntimeException
{
    public function __construct(
        public readonly int $httpStatus,
        string $message,
        public readonly mixed $data = null
    ) {
        parent::__construct($message);
    }
}

final class CartRepository
{
    public function __construct(private PDO $database)
    {
    }

    private function hasFlashSalesTable(): bool
    {
        static $hasTable = null;
        if ($hasTable !== null) {
            return $hasTable;
        }

        try {
            $stmt = $this->database->query("SHOW TABLES LIKE 'flash_sales'");
            $hasTable = ($stmt !== false && $stmt->fetchColumn() !== false);
        } catch (Throwable) {
            $hasTable = false;
        }

        return $hasTable;
    }

    private function activeFlashPriceSql(string $productAlias = 'p'): string
    {
        if (!$this->hasFlashSalesTable()) {
            return 'NULL';
        }

        return "(SELECT fs.flash_price
            FROM flash_sales fs
            WHERE fs.product_id = {$productAlias}.id
              AND fs.status = 'active'
              AND fs.flash_stock > 0
              AND fs.starts_at <= NOW()
              AND fs.ends_at >= NOW()
            ORDER BY fs.flash_price ASC, fs.id DESC
            LIMIT 1)";
    }

    private function productEffectivePriceSql(string $alias = 'p'): string
    {
        $baseOrSale = "(CASE
            WHEN {$alias}.sale_price IS NOT NULL AND {$alias}.sale_price > 0 AND {$alias}.sale_price < {$alias}.base_price
            THEN {$alias}.sale_price
            ELSE {$alias}.base_price
        END)";
        $flashSubquery = $this->activeFlashPriceSql($alias);
        if ($flashSubquery === 'NULL') {
            return $baseOrSale;
        }

        return "(CASE
            WHEN {$flashSubquery} IS NOT NULL
                AND {$flashSubquery} > 0
                AND {$flashSubquery} < {$baseOrSale}
            THEN {$flashSubquery}
            ELSE {$baseOrSale}
        END)";
    }

    private function fetchActiveFlashPrice(int $productId): ?float
    {
        if (!$this->hasFlashSalesTable()) {
            return null;
        }

        $stmt = $this->database->prepare("
            SELECT fs.flash_price
            FROM flash_sales fs
            WHERE fs.product_id = :product_id
              AND fs.status = 'active'
              AND fs.flash_stock > 0
              AND fs.starts_at <= NOW()
              AND fs.ends_at >= NOW()
            ORDER BY fs.flash_price ASC, fs.id DESC
            LIMIT 1
        ");
        $stmt->execute(['product_id' => $productId]);
        $flashPrice = $stmt->fetchColumn();
        if ($flashPrice === false || $flashPrice === null || (float) $flashPrice <= 0) {
            return null;
        }

        return round((float) $flashPrice, 2);
    }

    public static function effectiveUnitPrice(
        float $basePrice,
        mixed $salePrice,
        mixed $variantPriceOverride = null,
        mixed $flashPrice = null
    ): float {
        $productPrice = ($salePrice !== null && $salePrice !== '' && (float) $salePrice > 0 && (float) $salePrice < $basePrice)
            ? (float) $salePrice
            : $basePrice;

        if ($flashPrice !== null && $flashPrice !== '') {
            $flash = (float) $flashPrice;
            if ($flash > 0 && ($productPrice <= 0 || $flash < $productPrice)) {
                $productPrice = $flash;
            }
        }

        if ($variantPriceOverride !== null && $variantPriceOverride !== '') {
            $override = (float) $variantPriceOverride;
            if ($override > 0) {
                return round(min($productPrice, $override), 2);
            }
        }

        return round(max(0.0, $productPrice), 2);
    }

    private function hasBudgetColumn(): bool
    {
        static $hasCol = null;
        if ($hasCol !== null) {
            return $hasCol;
        }
        $check = $this->database->query("SHOW COLUMNS FROM carts LIKE 'budget_limit'");
        $hasCol = ($check && $check->fetch() !== false);
        return $hasCol;
    }

    private function computeLiveCartTotals(int $cartId): array
    {
        $flashSql = $this->activeFlashPriceSql('p');
        $stmt = $this->database->prepare("
            SELECT
                ci.id AS cart_item_id,
                ci.quantity,
                p.base_price,
                p.sale_price,
                {$flashSql} AS flash_price,
                v.price_override
            FROM cart_items ci
            INNER JOIN products p ON p.id = ci.product_id
            LEFT JOIN product_variants v ON v.id = ci.variant_id
            WHERE ci.cart_id = :cart_id
        ");
        $stmt->execute(['cart_id' => $cartId]);
        $rows = $stmt->fetchAll();

        $itemCount = 0;
        $total = 0.0;
        foreach ($rows as $row) {
            $qty = max(0, (int) $row['quantity']);
            $unit = self::effectiveUnitPrice(
                (float) $row['base_price'],
                $row['sale_price'],
                $row['price_override'],
                $row['flash_price']
            );
            $itemCount++;
            $total += round($unit * $qty, 2);
        }

        return [
            'item_count' => $itemCount,
            'total' => round($total, 2),
        ];
    }

    public function getUserActiveCarts(int $userId): array
    {
        $budgetSelect = $this->hasBudgetColumn() ? 'c.budget_limit' : 'NULL AS budget_limit';
        $query = $this->database->prepare("
            SELECT c.id, c.name, {$budgetSelect}
            FROM carts c
            WHERE c.user_id = :user_id AND c.status = 'active'
            ORDER BY c.id ASC
        ");
        $query->execute(['user_id' => $userId]);
        $carts = $query->fetchAll();

        if ($carts === []) {
            $newId = $this->createCart($userId, 'Main Cart');
            return [
                [
                    'id' => $newId,
                    'name' => 'Main Cart',
                    'budget_limit' => null,
                    'item_count' => 0,
                    'total' => 0.0,
                ]
            ];
        }

        foreach ($carts as &$c) {
            $c['id'] = (int) $c['id'];
            $c['budget_limit'] = $c['budget_limit'] === null ? null : round((float) $c['budget_limit'], 2);
            $live = $this->computeLiveCartTotals($c['id']);
            $c['item_count'] = $live['item_count'];
            $c['total'] = $live['total'];
        }
        unset($c);

        return $carts;
    }

    public function resolveActiveCartId(int $userId, ?int $requestedCartId = null): int
    {
        $carts = $this->getUserActiveCarts($userId);
        if ($requestedCartId !== null) {
            foreach ($carts as $c) {
                if ($c['id'] === $requestedCartId) {
                    return $requestedCartId;
                }
            }
        }
        return (int) $carts[0]['id'];
    }

    public function createCart(int $userId, string $name): int
    {
        $cleanName = trim($name) !== '' ? mb_substr(trim($name), 0, 60) : 'New Cart';

        $countStmt = $this->database->prepare(
            "SELECT COUNT(*) FROM carts WHERE user_id = :user_id AND status = 'active'"
        );
        $countStmt->execute(['user_id' => $userId]);
        if ((int) $countStmt->fetchColumn() >= 6) {
            throw new CartApiException(422, 'You can only have up to 6 active carts.');
        }

        $token = hash('sha256', session_id() . ':' . $userId . ':' . bin2hex(random_bytes(8)));
        $insert = $this->database->prepare(
            "INSERT INTO carts (user_id, name, session_token, status) VALUES (:user_id, :name, :token, 'active')"
        );
        $insert->execute([
            'user_id' => $userId,
            'name' => $cleanName,
            'token' => $token,
        ]);

        return (int) $this->database->lastInsertId();
    }

    public function renameCart(int $userId, int $cartId, string $name): void
    {
        $cleanName = trim($name);
        if ($cleanName === '') {
            throw new CartApiException(422, 'Cart name cannot be empty.');
        }
        $stmt = $this->database->prepare(
            "UPDATE carts SET name = :name WHERE id = :id AND user_id = :user_id AND status = 'active'"
        );
        $stmt->execute([
            'name' => mb_substr($cleanName, 0, 60),
            'id' => $cartId,
            'user_id' => $userId,
        ]);
        if ($stmt->rowCount() === 0) {
            throw new CartApiException(404, 'Cart not found.');
        }
    }

    public function setCartBudget(int $userId, int $cartId, ?float $budgetLimit): void
    {
        if (!$this->hasBudgetColumn()) {
            throw new CartApiException(422, 'Cart budget is not enabled on this database.');
        }
        if ($budgetLimit !== null && (!is_finite($budgetLimit) || $budgetLimit < 0 || $budgetLimit > 1000000)) {
            throw new CartApiException(422, 'Budget limit must be between ₱1 and ₱1,000,000.');
        }

        $stmt = $this->database->prepare(
            "UPDATE carts SET budget_limit = :budget WHERE id = :id AND user_id = :user_id AND status = 'active'"
        );
        $stmt->execute([
            'budget' => ($budgetLimit === null || $budgetLimit <= 0) ? null : round($budgetLimit, 2),
            'id' => $cartId,
            'user_id' => $userId,
        ]);
        if ($stmt->rowCount() === 0) {
            throw new CartApiException(404, 'Cart not found.');
        }
    }

    public function deleteCart(int $userId, int $cartId): int
    {
        $carts = $this->getUserActiveCarts($userId);
        if (count($carts) <= 1) {
            throw new CartApiException(422, 'You cannot delete your only active cart.');
        }

        $this->database->beginTransaction();
        try {
            $check = $this->database->prepare(
                "SELECT id FROM carts WHERE id = :id AND user_id = :user_id AND status = 'active'"
            );
            $check->execute(['id' => $cartId, 'user_id' => $userId]);
            if (!$check->fetch()) {
                throw new CartApiException(404, 'Cart not found.');
            }

            $this->database->prepare('DELETE FROM cart_items WHERE cart_id = :id')->execute(['id' => $cartId]);
            $this->database->prepare('DELETE FROM carts WHERE id = :id')->execute(['id' => $cartId]);
            $this->database->commit();
        } catch (Throwable $e) {
            if ($this->database->inTransaction()) {
                $this->database->rollBack();
            }
            throw $e;
        }

        return $this->resolveActiveCartId($userId);
    }

    public function moveItemToCart(int $userId, int $sourceCartId, int $targetCartId, int $cartItemId): array
    {
        if ($sourceCartId === $targetCartId) {
            throw new CartApiException(422, 'Item is already in that cart.');
        }

        $this->database->beginTransaction();
        try {
            $targetCheck = $this->database->prepare(
                "SELECT id FROM carts WHERE id = :id AND user_id = :user_id AND status = 'active' LIMIT 1"
            );
            $targetCheck->execute(['id' => $targetCartId, 'user_id' => $userId]);
            if (!$targetCheck->fetch()) {
                throw new CartApiException(404, 'Target cart not found.');
            }

            $srcStmt = $this->database->prepare(
                'SELECT id, product_id, variant_id, quantity, unit_price FROM cart_items
                 WHERE id = :id AND cart_id = :cart_id LIMIT 1 FOR UPDATE'
            );
            $srcStmt->execute(['id' => $cartItemId, 'cart_id' => $sourceCartId]);
            $srcItem = $srcStmt->fetch();
            if (!$srcItem) {
                throw new CartApiException(404, 'Item not found in source cart.');
            }

            $dupStmt = $this->database->prepare(
                'SELECT id, quantity FROM cart_items
                 WHERE cart_id = :cart_id AND product_id = :product_id AND variant_id <=> :variant_id
                 LIMIT 1 FOR UPDATE'
            );
            $dupStmt->execute([
                'cart_id' => $targetCartId,
                'product_id' => $srcItem['product_id'],
                'variant_id' => $srcItem['variant_id'],
            ]);
            $existingTarget = $dupStmt->fetch();

            if ($existingTarget) {
                $mergedQty = (int) $existingTarget['quantity'] + (int) $srcItem['quantity'];
                $this->database->prepare(
                    'UPDATE cart_items SET quantity = :qty, unit_price = :price, updated_at = NOW() WHERE id = :id'
                )->execute([
                    'qty' => $mergedQty,
                    'price' => $srcItem['unit_price'],
                    'id' => $existingTarget['id'],
                ]);
                $this->database->prepare('DELETE FROM cart_items WHERE id = :id')->execute(['id' => $cartItemId]);
            } else {
                $this->database->prepare(
                    'UPDATE cart_items SET cart_id = :target_cart_id, updated_at = NOW() WHERE id = :id'
                )->execute([
                    'target_cart_id' => $targetCartId,
                    'id' => $cartItemId,
                ]);
            }

            $this->database->commit();
        } catch (Throwable $e) {
            if ($this->database->inTransaction()) {
                $this->database->rollBack();
            }
            throw $e;
        }

        return $this->getCart($userId, $sourceCartId);
    }

    public function getCart(int $userId, int $cartId): array
    {
        $categorySelect = "'' AS category,";
        $categoryJoin = '';
        $cols = $this->database->query('SHOW COLUMNS FROM products')->fetchAll(PDO::FETCH_COLUMN);
        if (in_array('category', $cols, true)) {
            $categorySelect = "COALESCE(p.category, '') AS category,";
        } elseif (in_array('category_id', $cols, true)) {
            $catTable = $this->database->query("SHOW TABLES LIKE 'categories'")->fetchColumn();
            if ($catTable !== false) {
                $catCols = $this->database->query('SHOW COLUMNS FROM categories')->fetchAll(PDO::FETCH_COLUMN);
                $nameCol = in_array('name', $catCols, true) ? 'name' : (in_array('category_name', $catCols, true) ? 'category_name' : null);
                if ($nameCol !== null) {
                    $categorySelect = "COALESCE(cat.{$nameCol}, '') AS category,";
                    $categoryJoin = 'LEFT JOIN categories cat ON cat.id = p.category_id';
                }
            } else {
                $pCatTable = $this->database->query("SHOW TABLES LIKE 'product_categories'")->fetchColumn();
                if ($pCatTable !== false) {
                    $catCols = $this->database->query('SHOW COLUMNS FROM product_categories')->fetchAll(PDO::FETCH_COLUMN);
                    $nameCol = in_array('name', $catCols, true) ? 'name' : (in_array('category_name', $catCols, true) ? 'category_name' : null);
                    if ($nameCol !== null) {
                        $categorySelect = "COALESCE(cat.{$nameCol}, '') AS category,";
                        $categoryJoin = 'LEFT JOIN product_categories cat ON cat.id = p.category_id';
                    }
                }
            }
        }

        $storeCols = $this->database->query('SHOW COLUMNS FROM stores')->fetchAll(PDO::FETCH_COLUMN);
        $storeProvSql = in_array('province', $storeCols, true) ? "COALESCE(s.province, '')" : "''";
        $storeRegSql = in_array('region', $storeCols, true) ? "COALESCE(s.region, '')" : "''";
        $storeCitySql = in_array('city', $storeCols, true) ? "COALESCE(s.city, '')" : "''";
        $flashSql = $this->activeFlashPriceSql('p');

        $query = $this->database->prepare("
            SELECT
                ci.id AS cart_item_id,
                ci.product_id,
                ci.variant_id,
                v.size,
                v.color,
                v.price_override,
                p.name AS product_name,
                p.base_price,
                p.sale_price,
                {$flashSql} AS flash_price,
                {$categorySelect}
                p.store_id,
                COALESCE(s.name, 'Mithi Seller') AS store_name,
                {$storeProvSql} AS store_province,
                {$storeRegSql} AS store_region,
                {$storeCitySql} AS store_city,
                (
                    SELECT pi.url FROM product_images pi
                    WHERE pi.product_id = p.id
                    ORDER BY pi.sort_order ASC, pi.id ASC
                    LIMIT 1
                ) AS image_url,
                ci.unit_price AS stored_unit_price,
                (
                    SELECT COALESCE(SUM(GREATEST(i.quantity - i.reserved, 0)), 0)
                    FROM inventory i
                    WHERE i.product_id = p.id
                    AND (ci.variant_id IS NULL OR i.variant_id = ci.variant_id)
                ) AS stock,
                ci.quantity
            FROM cart_items ci
            INNER JOIN products p ON p.id = ci.product_id
            LEFT JOIN stores s ON s.id = p.store_id
            {$categoryJoin}
            LEFT JOIN product_variants v ON v.id = ci.variant_id
            WHERE ci.cart_id = :cart_id
            ORDER BY s.name ASC, ci.id DESC
        ");

        $query->execute(['cart_id' => $cartId]);
        $items = $query->fetchAll();
        $total = 0.0;

        foreach ($items as &$item) {
            $item['cart_item_id'] = (int) $item['cart_item_id'];
            $item['product_id'] = (int) $item['product_id'];
            $item['variant_id'] = $item['variant_id'] === null ? null : (int) $item['variant_id'];
            $effectivePrice = self::effectiveUnitPrice(
                (float) $item['base_price'],
                $item['sale_price'],
                $item['price_override'],
                $item['flash_price']
            );
            $item['price'] = $effectivePrice;
            $item['unit_price'] = $effectivePrice;
            $item['original_price'] = (float) $item['base_price'];
            $item['quantity'] = (int) $item['quantity'];
            $item['stock'] = (int) $item['stock'];
            $item['size'] = $item['size'] === null ? null : (string) $item['size'];
            $item['color'] = $item['color'] === null ? null : (string) $item['color'];
            $item['subtotal'] = round($item['price'] * $item['quantity'], 2);
            $total += $item['subtotal'];
            $item['store_id'] = $item['store_id'] === null ? 0 : (int) $item['store_id'];
            $item['store_name'] = (string) ($item['store_name'] ?? 'Mithi Seller');
            $item['category'] = trim((string) ($item['category'] ?? ''));
            $item['store_province'] = trim((string) ($item['store_province'] ?? ''));
            $item['store_region'] = trim((string) ($item['store_region'] ?? ''));
            $item['store_city'] = trim((string) ($item['store_city'] ?? ''));
            unset($item['base_price'], $item['sale_price'], $item['flash_price'], $item['price_override'], $item['stored_unit_price']);
        }
        unset($item);

        $productIds = array_values(array_unique(array_map(
            static fn(array $item): int => $item['product_id'],
            $items
        )));
        $variantsByProduct = [];
        if ($productIds !== []) {
            $placeholders = implode(',', array_fill(0, count($productIds), '?'));
            $productEffectiveSql = $this->productEffectivePriceSql('p');
            $variants = $this->database->prepare("
                SELECT
                    v.product_id, v.id, v.sku, v.size, v.color,
                    COALESCE(v.price_override, {$productEffectiveSql}) AS price,
                    (
                        SELECT COALESCE(SUM(GREATEST(i.quantity - i.reserved, 0)), 0)
                        FROM inventory i
                        WHERE i.product_id = v.product_id AND i.variant_id = v.id
                    ) AS stock
                FROM product_variants v
                INNER JOIN products p ON p.id = v.product_id
                WHERE v.product_id IN ({$placeholders}) AND v.is_active = 1
                ORDER BY v.color ASC, v.size ASC, v.id ASC
            ");
            $variants->execute($productIds);
            foreach ($variants->fetchAll() as $row) {
                $variantsByProduct[(int) $row['product_id']][] = [
                    'id' => (int) $row['id'],
                    'sku' => $row['sku'],
                    'size' => $row['size'] === null ? null : (string) $row['size'],
                    'color' => $row['color'] === null ? null : (string) $row['color'],
                    'price' => (float) $row['price'],
                    'stock' => (int) $row['stock'],
                ];
            }
        }
        foreach ($items as &$item) {
            $item['variants'] = $variantsByProduct[$item['product_id']] ?? [];
        }
        unset($item);

        return [
            'active_cart_id' => $cartId,
            'carts' => $this->getUserActiveCarts($userId),
            'items' => $items,
            'item_count' => count($items),
            'total' => round($total, 2),
        ];
    }

    public function addItem(int $userId, int $cartId, int $productId, ?int $variantId, int $quantity): array
    {
        $this->database->beginTransaction();
        try {
            $product = $this->database->prepare(
                'SELECT p.id, p.base_price, p.sale_price, p.status,
                    (SELECT COALESCE(SUM(GREATEST(i.quantity - i.reserved, 0)), 0)
                     FROM inventory i
                     WHERE i.product_id = p.id AND (:variant_check IS NULL OR i.variant_id = :variant_match)) AS stock
                 FROM products p WHERE p.id = :product_id LIMIT 1'
            );
            $product->execute([
                'product_id' => $productId,
                'variant_check' => $variantId,
                'variant_match' => $variantId,
            ]);
            $row = $product->fetch();
            if (!$row || $row['status'] !== 'active') {
                throw new CartApiException(404, 'That product is not available.');
            }

            $override = null;
            if ($variantId !== null) {
                $variant = $this->database->prepare(
                    'SELECT price_override FROM product_variants WHERE id = :id AND product_id = :product_id AND is_active = 1'
                );
                $variant->execute(['id' => $variantId, 'product_id' => $productId]);
                $foundOverride = $variant->fetchColumn();
                if ($foundOverride === false) {
                    throw new CartApiException(404, 'That product option is not available.');
                }
                $override = $foundOverride;
            }

            $flashPrice = $this->fetchActiveFlashPrice($productId);
            $unitPrice = self::effectiveUnitPrice(
                (float) $row['base_price'],
                $row['sale_price'],
                $override,
                $flashPrice
            );

            $stock = (int) $row['stock'];
            $existing = $this->database->prepare(
                'SELECT id, quantity FROM cart_items
                 WHERE cart_id = :cart_id AND product_id = :product_id AND variant_id <=> :variant_id
                 LIMIT 1 FOR UPDATE'
            );
            $existing->execute([
                'cart_id' => $cartId,
                'product_id' => $productId,
                'variant_id' => $variantId,
            ]);
            $item = $existing->fetch();
            $newQuantity = ($item ? (int) $item['quantity'] : 0) + $quantity;

            if ($newQuantity > $stock) {
                throw new CartApiException(409, 'Not enough stock available.', ['available_stock' => $stock]);
            }

            if ($item) {
                $update = $this->database->prepare(
                    'UPDATE cart_items SET quantity = :quantity, unit_price = :price, updated_at = NOW() WHERE id = :id'
                );
                $update->execute(['quantity' => $newQuantity, 'price' => $unitPrice, 'id' => $item['id']]);
            } else {
                $insert = $this->database->prepare(
                    'INSERT INTO cart_items (cart_id, product_id, variant_id, quantity, unit_price)
                     VALUES (:cart_id, :product_id, :variant_id, :quantity, :price)'
                );
                $insert->execute([
                    'cart_id' => $cartId,
                    'product_id' => $productId,
                    'variant_id' => $variantId,
                    'quantity' => $newQuantity,
                    'price' => $unitPrice,
                ]);
            }

            $this->database->commit();
        } catch (Throwable $error) {
            if ($this->database->inTransaction()) {
                $this->database->rollBack();
            }
            throw $error;
        }

        return $this->getCart($userId, $cartId);
    }

    public function updateQuantity(int $userId, int $cartId, int $cartItemId, int $quantity): array
    {
        $this->database->beginTransaction();
        try {
            $flashSql = $this->activeFlashPriceSql('p');
            $query = $this->database->prepare("
                SELECT ci.id, ci.product_id, ci.variant_id, p.base_price, p.sale_price,
                    {$flashSql} AS flash_price, v.price_override,
                    (SELECT COALESCE(SUM(GREATEST(i.quantity - i.reserved, 0)), 0)
                     FROM inventory i
                     WHERE i.product_id = ci.product_id
                       AND (ci.variant_id IS NULL OR i.variant_id = ci.variant_id)) AS stock
                FROM cart_items ci
                INNER JOIN products p ON p.id = ci.product_id
                LEFT JOIN product_variants v ON v.id = ci.variant_id
                WHERE ci.id = :cart_item_id AND ci.cart_id = :cart_id
                FOR UPDATE
            ");
            $query->execute(['cart_item_id' => $cartItemId, 'cart_id' => $cartId]);
            $item = $query->fetch();
            if (!$item) {
                throw new CartApiException(404, 'Item not found in your cart.');
            }
            $stock = (int) $item['stock'];
            if ($quantity > $stock) {
                throw new CartApiException(409, 'Not enough stock available.', ['available_stock' => $stock]);
            }

            $unitPrice = self::effectiveUnitPrice(
                (float) $item['base_price'],
                $item['sale_price'],
                $item['price_override'],
                $item['flash_price']
            );
            $update = $this->database->prepare(
                'UPDATE cart_items SET quantity = :quantity, unit_price = :price, updated_at = NOW() WHERE id = :id'
            );
            $update->execute(['quantity' => $quantity, 'price' => $unitPrice, 'id' => $cartItemId]);
            $this->database->commit();
        } catch (Throwable $error) {
            if ($this->database->inTransaction()) {
                $this->database->rollBack();
            }
            throw $error;
        }

        return $this->getCart($userId, $cartId);
    }

    public function changeVariant(int $userId, int $cartId, int $cartItemId, int $variantId, ?int $quantity): array
    {
        $this->database->beginTransaction();
        try {
            $current = $this->database->prepare(
                'SELECT id, product_id, quantity FROM cart_items
                 WHERE id = :cart_item_id AND cart_id = :cart_id
                 LIMIT 1 FOR UPDATE'
            );
            $current->execute(['cart_item_id' => $cartItemId, 'cart_id' => $cartId]);
            $item = $current->fetch();
            if (!$item) {
                throw new CartApiException(404, 'Item not found in your cart.');
            }

            $productId = (int) $item['product_id'];
            $targetQuantity = $quantity ?? (int) $item['quantity'];

            $flashSql = $this->activeFlashPriceSql('p');
            $variant = $this->database->prepare("
                SELECT v.id, p.base_price, p.sale_price, {$flashSql} AS flash_price, v.price_override,
                    (SELECT COALESCE(SUM(GREATEST(i.quantity - i.reserved, 0)), 0)
                     FROM inventory i
                     WHERE i.product_id = v.product_id AND i.variant_id = v.id) AS stock
                 FROM product_variants v
                 INNER JOIN products p ON p.id = v.product_id
                 WHERE v.id = :variant_id AND v.product_id = :product_id AND v.is_active = 1
                 LIMIT 1
            ");
            $variant->execute(['variant_id' => $variantId, 'product_id' => $productId]);
            $option = $variant->fetch();
            if (!$option) {
                throw new CartApiException(404, 'That product option is not available.');
            }

            $stock = (int) $option['stock'];
            $effectivePrice = self::effectiveUnitPrice(
                (float) $option['base_price'],
                $option['sale_price'],
                $option['price_override'],
                $option['flash_price']
            );
            $sibling = $this->database->prepare(
                'SELECT id, quantity FROM cart_items
                 WHERE cart_id = :cart_id AND product_id = :product_id
                   AND variant_id = :variant_id AND id <> :id
                 LIMIT 1 FOR UPDATE'
            );
            $sibling->execute([
                'cart_id' => $cartId,
                'product_id' => $productId,
                'variant_id' => $variantId,
                'id' => $cartItemId,
            ]);
            $other = $sibling->fetch();

            if ($other) {
                $merged = (int) $other['quantity'] + $targetQuantity;
                if ($merged > $stock) {
                    throw new CartApiException(409, 'Not enough stock available for that option.', ['available_stock' => $stock]);
                }
                $this->database->prepare(
                    'UPDATE cart_items SET quantity = :quantity, unit_price = :price, updated_at = NOW() WHERE id = :id'
                )->execute(['quantity' => $merged, 'price' => $effectivePrice, 'id' => $other['id']]);
                $this->database->prepare('DELETE FROM cart_items WHERE id = :id')->execute(['id' => $cartItemId]);
            } else {
                if ($targetQuantity > $stock) {
                    throw new CartApiException(409, 'Not enough stock available for that option.', ['available_stock' => $stock]);
                }
                $this->database->prepare(
                    'UPDATE cart_items SET variant_id = :variant_id, quantity = :quantity, unit_price = :price, updated_at = NOW() WHERE id = :id'
                )->execute([
                    'variant_id' => $variantId,
                    'quantity' => $targetQuantity,
                    'price' => $effectivePrice,
                    'id' => $cartItemId,
                ]);
            }

            $this->database->commit();
        } catch (Throwable $error) {
            if ($this->database->inTransaction()) {
                $this->database->rollBack();
            }
            throw $error;
        }

        return $this->getCart($userId, $cartId);
    }

    public function removeItem(int $userId, int $cartId, int $cartItemId): array
    {
        $query = $this->database->prepare(
            'DELETE FROM cart_items WHERE id = :cart_item_id AND cart_id = :cart_id'
        );
        $query->execute(['cart_item_id' => $cartItemId, 'cart_id' => $cartId]);
        if ($query->rowCount() !== 1) {
            throw new CartApiException(404, 'Cart item not found.');
        }

        return $this->getCart($userId, $cartId);
    }
}

final class CartController
{
    private ?CartRepository $repository = null;

    public function __construct(private SessionManager $sessions)
    {
    }

    public function handle(): never
    {
        try {
            $input = $this->readInput();
            $action = $input['action'] ?? $_GET['action'] ?? 'get';
            if (!is_string($action)) {
                throw new CartApiException(400, 'Invalid action.');
            }
            $action = trim($action);

            if ($action !== 'get' && ($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
                header('Allow: POST');
                throw new CartApiException(405, 'Use a POST request for cart changes.');
            }

            $this->sessions->start();
            $userId = filter_var($_SESSION['user_id'] ?? null, FILTER_VALIDATE_INT);
            if ($userId === false || $userId === null || $userId <= 0) {
                throw new CartApiException(401, 'Please log in first.');
            }

            $this->repository = new CartRepository(Database::connect());
            $requestedCartId = $this->optionalInteger($input['cart_id'] ?? $_GET['cart_id'] ?? null);
            $cartId = $this->repository->resolveActiveCartId((int) $userId, $requestedCartId);

            $this->dispatch($action, $input, (int) $userId, $cartId);
        } catch (CartApiException $error) {
            self::respond(false, $error->getMessage(), $error->data, $error->httpStatus);
        } catch (Throwable $error) {
            error_log('Shopping cart error: ' . $error->getMessage());
            self::respond(
                false,
                'Cart operation failed because of a server or database error. Please try again later.',
                null,
                500
            );
        }
    }

    private function readInput(): array
    {
        $contentLength = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
        if ($contentLength > 8192) {
            throw new CartApiException(413, 'Request is too large.');
        }

        $rawBody = file_get_contents('php://input');
        $json = json_decode($rawBody, true);
        if (is_array($json)) {
            return $json;
        }

        if (
            $rawBody !== '' && str_contains(
                strtolower($_SERVER['CONTENT_TYPE'] ?? ''),
                'application/json'
            )
        ) {
            throw new CartApiException(400, 'Malformed JSON request.');
        }

        return $_POST;
    }

    private function dispatch(string $action, array $input, int $userId, int $cartId): never
    {
        switch ($action) {
            case 'get':
                $cart = $this->repository->getCart($userId, $cartId);
                self::respond(
                    true,
                    $cart['items'] === [] ? 'This cart is empty.' : 'Cart retrieved successfully.',
                    $cart
                );

            case 'create_cart':
                $name = (string) ($input['name'] ?? 'New Cart');
                $newCartId = $this->repository->createCart($userId, $name);
                self::respond(true, 'New cart created.', $this->repository->getCart($userId, $newCartId));

            case 'rename_cart':
                $name = (string) ($input['name'] ?? '');
                $this->repository->renameCart($userId, $cartId, $name);
                self::respond(true, 'Cart renamed.', $this->repository->getCart($userId, $cartId));

            case 'set_budget':
                $rawBudget = $input['budget_limit'] ?? null;
                $budget = ($rawBudget === null || $rawBudget === '') ? null : (float) $rawBudget;
                $this->repository->setCartBudget($userId, $cartId, $budget);
                self::respond(
                    true,
                    $budget === null ? 'Cart budget cleared.' : 'Cart budget updated.',
                    $this->repository->getCart($userId, $cartId)
                );

            case 'delete_cart':
                $fallbackCartId = $this->repository->deleteCart($userId, $cartId);
                self::respond(true, 'Cart deleted.', $this->repository->getCart($userId, $fallbackCartId));

            case 'move_item':
                $cartItemId = $this->positiveInteger($input['cart_item_id'] ?? null);
                $targetCartId = $this->positiveInteger($input['target_cart_id'] ?? null);
                if ($cartItemId === null || $targetCartId === null) {
                    throw new CartApiException(422, 'Select a valid item and destination cart.');
                }
                self::respond(
                    true,
                    'Item moved to another cart.',
                    $this->repository->moveItemToCart($userId, $cartId, $targetCartId, $cartItemId)
                );

            case 'add':
                $productId = $this->positiveInteger($input['product_id'] ?? $input['product_ID'] ?? null);
                $variantId = $this->optionalInteger($input['variant_id'] ?? $input['variant_ID'] ?? null);
                $quantity = $this->positiveInteger($input['qty'] ?? $input['quantity'] ?? 1);
                if ($productId === null || $quantity === null) {
                    throw new CartApiException(422, 'Invalid product or quantity. Quantity must be at least 1.');
                }
                self::respond(
                    true,
                    'Item added to cart.',
                    $this->repository->addItem($userId, $cartId, $productId, $variantId, $quantity)
                );

            case 'update':
            case 'update_quantity':
                $cartItemId = $this->positiveInteger($input['cart_item_id'] ?? $input['cart_item_ID'] ?? null);
                if ($cartItemId === null) {
                    throw new CartApiException(422, 'Invalid cart item.');
                }
                $quantity = $this->positiveInteger($input['qty'] ?? $input['quantity'] ?? null);
                $variantId = $this->optionalInteger($input['variant_id'] ?? $input['variant_ID'] ?? null);
                if ($variantId !== null) {
                    self::respond(
                        true,
                        'Variant updated.',
                        $this->repository->changeVariant($userId, $cartId, $cartItemId, $variantId, $quantity)
                    );
                }
                if ($quantity === null) {
                    throw new CartApiException(422, 'Invalid quantity.');
                }
                self::respond(true, 'Cart updated.', $this->repository->updateQuantity($userId, $cartId, $cartItemId, $quantity));

            case 'remove':
            case 'remove_item':
                $cartItemId = $this->positiveInteger($input['cart_item_id'] ?? $input['cart_item_ID'] ?? null);
                if ($cartItemId === null) {
                    throw new CartApiException(422, 'Invalid cart item ID.');
                }
                self::respond(true, 'Item removed.', $this->repository->removeItem($userId, $cartId, $cartItemId));

            case 'checkout':
                $cart = $this->repository->getCart($userId, $cartId);
                if ($cart['items'] === []) {
                    throw new CartApiException(422, 'Your cart is empty.');
                }

                $selectedIds = null;
                if (array_key_exists('cartItemIds', $input)) {
                    if (!is_array($input['cartItemIds']) || $input['cartItemIds'] === []) {
                        throw new CartApiException(422, 'Select at least one cart item to check out.');
                    }
                    $selectedIds = [];
                    foreach ($input['cartItemIds'] as $rawId) {
                        $validId = $this->positiveInteger($rawId);
                        if ($validId === null) {
                            throw new CartApiException(422, 'Invalid cart item ID.');
                        }
                        $selectedIds[$validId] = true;
                    }
                }

                $itemsToCheck = $selectedIds === null
                    ? $cart['items']
                    : array_values(array_filter(
                        $cart['items'],
                        static fn(array $item): bool => isset($selectedIds[(int) $item['cart_item_id']])
                    ));

                if ($selectedIds !== null && count($itemsToCheck) !== count($selectedIds)) {
                    throw new CartApiException(404, 'One or more selected cart items were not found in this cart.');
                }

                foreach ($itemsToCheck as $item) {
                    if ($item['stock'] < $item['quantity']) {
                        throw new CartApiException(409, 'Stock has changed. Please update your cart.', [
                            'product_id' => $item['product_id'],
                            'available_stock' => $item['stock'],
                        ]);
                    }
                }
                self::respond(true, 'Cart validated for checkout.', $cart);

            default:
                throw new CartApiException(400, 'Invalid action.');
        }
    }

    private function positiveInteger(mixed $value): ?int
    {
        $integer = filter_var($value, FILTER_VALIDATE_INT);
        return $integer !== false && $integer !== null && $integer > 0 ? $integer : null;
    }

    private function optionalInteger(mixed $value): ?int
    {
        if ($value === null || $value === '') {
            return null;
        }
        return $this->positiveInteger($value);
    }

    private static function respond(
        bool $success,
        string $message,
        mixed $data = null,
        int $status = 200
    ): never {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        echo json_encode([
            'success' => $success,
            'message' => $message,
            'data' => $data,
        ], JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
        exit;
    }
}

(new CartController(new SessionManager()))->handle();