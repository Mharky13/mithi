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
    private const PRICE_SQL = '(CASE
        WHEN p.sale_price IS NOT NULL AND p.sale_price > 0 AND p.sale_price < p.base_price
        THEN p.sale_price
        ELSE p.base_price
    END)';

    public function __construct(private PDO $database)
    {
    }

    public function findOrCreateActiveCartId(int $userId): int
    {
        $query = $this->database->prepare(
            "SELECT id FROM carts WHERE user_id = :user_id AND status = 'active' ORDER BY id DESC LIMIT 1"
        );
        $query->execute(['user_id' => $userId]);
        $cartId = $query->fetchColumn();
        if ($cartId !== false) {
            return (int) $cartId;
        }

        // Nonce keeps session_token unique per cart; converted carts keep their token
        // and would otherwise collide with every new cart for the same session.
        $token = hash('sha256', session_id() . ':' . $userId . ':' . bin2hex(random_bytes(8)));
        $insert = $this->database->prepare(
            "INSERT INTO carts (user_id, session_token, status) VALUES (:user_id, :token, 'active')"
        );
        $insert->execute(['user_id' => $userId, 'token' => $token]);

        return (int) $this->database->lastInsertId();
    }

    public function getCart(int $cartId): array
    {
        $query = $this->database->prepare("
            SELECT
                ci.id AS cart_item_id,
                ci.product_id,
                ci.variant_id,
                v.size,
                v.color,
                p.name AS product_name,
                (
                    SELECT pi.url FROM product_images pi
                    WHERE pi.product_id = p.id
                    ORDER BY pi.sort_order ASC, pi.id ASC
                    LIMIT 1
                ) AS image_url,
                ci.unit_price AS price,
                (
                    SELECT COALESCE(SUM(GREATEST(i.quantity - i.reserved, 0)), 0)
                    FROM inventory i
                    WHERE i.product_id = p.id
                      AND (ci.variant_id IS NULL OR i.variant_id = ci.variant_id)
                ) AS stock,
                ci.quantity
            FROM cart_items ci
            INNER JOIN products p ON p.id = ci.product_id
            LEFT JOIN product_variants v ON v.id = ci.variant_id
            WHERE ci.cart_id = :cart_id
            ORDER BY ci.id DESC
        ");
        $query->execute(['cart_id' => $cartId]);
        $items = $query->fetchAll();
        $total = 0.0;

        foreach ($items as &$item) {
            $item['cart_item_id'] = (int) $item['cart_item_id'];
            $item['product_id'] = (int) $item['product_id'];
            $item['variant_id'] = $item['variant_id'] === null ? null : (int) $item['variant_id'];
            $item['price'] = (float) $item['price'];
            $item['quantity'] = (int) $item['quantity'];
            $item['stock'] = (int) $item['stock'];
            $item['size'] = $item['size'] === null ? null : (string) $item['size'];
            $item['color'] = $item['color'] === null ? null : (string) $item['color'];
            $item['subtotal'] = round($item['price'] * $item['quantity'], 2);
            $total += $item['subtotal'];
        }
        unset($item);

        $productIds = array_values(array_unique(array_map(
            static fn(array $item): int => $item['product_id'],
            $items
        )));
        $variantsByProduct = [];
        if ($productIds !== []) {
            $placeholders = implode(',', array_fill(0, count($productIds), '?'));
            $variants = $this->database->prepare("
                SELECT
                    v.product_id, v.id, v.sku, v.size, v.color,
                    COALESCE(v.price_override, " . self::PRICE_SQL . ") AS price,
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
            'items' => $items,
            'item_count' => count($items),
            'total' => round($total, 2),
        ];
    }

    public function addItem(int $cartId, int $productId, ?int $variantId, int $quantity): array
    {
        $this->database->beginTransaction();
        try {
            $product = $this->database->prepare(
                'SELECT p.id, ' . self::PRICE_SQL . " AS price, p.status,
                    (SELECT COALESCE(SUM(GREATEST(i.quantity - i.reserved, 0)), 0)
                     FROM inventory i
                     WHERE i.product_id = p.id AND (:variant_check IS NULL OR i.variant_id = :variant_match)) AS stock
                 FROM products p WHERE p.id = :product_id LIMIT 1"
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

            $unitPrice = (float) $row['price'];
            if ($variantId !== null) {
                $variant = $this->database->prepare(
                    'SELECT price_override FROM product_variants WHERE id = :id AND product_id = :product_id AND is_active = 1'
                );
                $variant->execute(['id' => $variantId, 'product_id' => $productId]);
                $override = $variant->fetchColumn();
                if ($override === false) {
                    throw new CartApiException(404, 'That product option is not available.');
                }
                if ($override !== null) {
                    $unitPrice = (float) $override;
                }
            }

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

        return $this->getCart($cartId);
    }

    public function updateQuantity(int $cartId, int $cartItemId, int $quantity): array
    {
        $this->database->beginTransaction();
        try {
            $query = $this->database->prepare("
                SELECT ci.id, ci.product_id, ci.variant_id, ci.unit_price,
                    (SELECT COALESCE(SUM(GREATEST(i.quantity - i.reserved, 0)), 0)
                     FROM inventory i
                     WHERE i.product_id = ci.product_id
                       AND (ci.variant_id IS NULL OR i.variant_id = ci.variant_id)) AS stock
                FROM cart_items ci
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

            $update = $this->database->prepare(
                'UPDATE cart_items SET quantity = :quantity, updated_at = NOW() WHERE id = :id'
            );
            $update->execute(['quantity' => $quantity, 'id' => $cartItemId]);
            $this->database->commit();
        } catch (Throwable $error) {
            if ($this->database->inTransaction()) {
                $this->database->rollBack();
            }
            throw $error;
        }

        return $this->getCart($cartId);
    }

    public function changeVariant(int $cartId, int $cartItemId, int $variantId, ?int $quantity): array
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

            $variant = $this->database->prepare(
                'SELECT v.id, COALESCE(v.price_override, ' . self::PRICE_SQL . ') AS price,
                    (SELECT COALESCE(SUM(GREATEST(i.quantity - i.reserved, 0)), 0)
                     FROM inventory i
                     WHERE i.product_id = v.product_id AND i.variant_id = v.id) AS stock
                 FROM product_variants v
                 INNER JOIN products p ON p.id = v.product_id
                 WHERE v.id = :variant_id AND v.product_id = :product_id AND v.is_active = 1
                 LIMIT 1'
            );
            $variant->execute(['variant_id' => $variantId, 'product_id' => $productId]);
            $option = $variant->fetch();
            if (!$option) {
                throw new CartApiException(404, 'That product option is not available.');
            }

            $stock = (int) $option['stock'];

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
                )->execute(['quantity' => $merged, 'price' => (float) $option['price'], 'id' => $other['id']]);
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
                    'price' => (float) $option['price'],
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

        return $this->getCart($cartId);
    }

    public function removeItem(int $cartId, int $cartItemId): array
    {
        $query = $this->database->prepare(
            'DELETE FROM cart_items WHERE id = :cart_item_id AND cart_id = :cart_id'
        );
        $query->execute(['cart_item_id' => $cartItemId, 'cart_id' => $cartId]);
        if ($query->rowCount() !== 1) {
            throw new CartApiException(404, 'Cart item not found.');
        }

        return $this->getCart($cartId);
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
            $cartId = $this->repository->findOrCreateActiveCartId((int) $userId);

            $this->dispatch($action, $input, $cartId);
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

        if ($rawBody !== '' && str_contains(
            strtolower($_SERVER['CONTENT_TYPE'] ?? ''),
            'application/json'
        )) {
            throw new CartApiException(400, 'Malformed JSON request.');
        }

        return $_POST;
    }

    private function dispatch(string $action, array $input, int $cartId): never
    {
        switch ($action) {
            case 'get':
                $cart = $this->repository->getCart($cartId);
                self::respond(
                    true,
                    $cart['items'] === [] ? 'Your cart is empty.' : 'Cart retrieved successfully.',
                    $cart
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
                    $this->repository->addItem($cartId, $productId, $variantId, $quantity)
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
                        $this->repository->changeVariant($cartId, $cartItemId, $variantId, $quantity)
                    );
                }
                if ($quantity === null) {
                    throw new CartApiException(422, 'Invalid quantity.');
                }
                self::respond(true, 'Cart updated.', $this->repository->updateQuantity($cartId, $cartItemId, $quantity));

            case 'remove':
            case 'remove_item':
                $cartItemId = $this->positiveInteger($input['cart_item_id'] ?? $input['cart_item_ID'] ?? null);
                if ($cartItemId === null) {
                    throw new CartApiException(422, 'Invalid cart item ID.');
                }
                self::respond(true, 'Item removed.', $this->repository->removeItem($cartId, $cartItemId));

            case 'checkout':
                $cart = $this->repository->getCart($cartId);
                if ($cart['items'] === []) {
                    throw new CartApiException(422, 'Your cart is empty.');
                }
                foreach ($cart['items'] as $item) {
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
