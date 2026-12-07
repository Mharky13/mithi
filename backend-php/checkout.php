<?php
declare(strict_types=1);

ini_set('display_errors', '0');
ini_set('log_errors', '1');

require_once __DIR__ . '/database.php';
require_once __DIR__ . '/Auth.php';
require_once __DIR__ . '/Logistics/DeliveryFeeCalculator.php';
require_once __DIR__ . '/Logistics/DeliveryService.php';


final class CheckoutRejected extends RuntimeException
{
}

final class CheckoutProcessor
{
    private const PAYMENT_METHODS = ['cod'];
    // Development-only feature; never activate against the cloud database.
    private function multiSellerShipmentsEnabled(): bool
    {
        if (getenv('MITHI_DB_MODE', true) === 'integration-test') {
            Database::requireIntegrationTestConnection($this->conn);
            return true;
        }

        if (getenv('MITHI_MULTI_SELLER_SHIPMENTS') !== '1') {
            return false;
        }
        if (!is_file(dirname(__DIR__) . '/.env.local')
            || getenv('DB_HOST') !== '127.0.0.1'
            || getenv('DB_PORT') !== '3306'
            || getenv('DB_NAME') !== 'mithi_dev'
            || getenv('DB_USER') !== 'root'
            || $this->conn->query('SELECT DATABASE()')->fetchColumn() !== 'mithi_dev') {
            throw new RuntimeException('Unsafe multi-seller shipment configuration.');
        }
        return true;
    }

    public function __construct(private PDO $conn)
    {
    }

    private function nextId(string $table): int
    {
        $stmt = $this->conn->query("SELECT COALESCE(MAX(id), 0) + 1 FROM `{$table}`");
        return (int) ($stmt ? $stmt->fetchColumn() : 1);
    }

    public static function activeCoupons(PDO $conn): array
    {
        $rows = $conn->query("
            SELECT id, code, type, value, min_subtotal, ends_at, usage_limit, used_count
            FROM coupons
            WHERE is_active = 1 AND starts_at <= NOW() AND ends_at >= NOW()
            ORDER BY min_subtotal ASC, id ASC
        ")->fetchAll();

        $coupons = [];
        foreach ($rows as $row) {
            if ($row['usage_limit'] !== null && (int) $row['used_count'] >= (int) $row['usage_limit']) {
                continue;
            }
            $coupons[] = [
                'id' => (int) $row['id'],
                'code' => $row['code'],
                'type' => $row['type'],
                'value' => (float) $row['value'],
                'min_subtotal' => (float) $row['min_subtotal'],
                'ends_at' => $row['ends_at'],
            ];
        }

        return $coupons;
    }

    private function loadShippingRateMap(): array
    {
        return (new DeliveryFeeCalculator($this->conn))->getShippingRates();
    }

    private function calculateSellerShipping(array $items, string $province, string $region): array
    {
        try {
            return (new DeliveryFeeCalculator($this->conn))->calculateMultiSeller(
                $items, ['province' => $province, 'region' => $region]
            );
        } catch (RuntimeException $error) {
            if (in_array($error->getCode(), [404, 422], true)) {
                throw new CheckoutRejected($error->getMessage());
            }
            throw $error;
        }
    }

    public function quote(int $userId, ?int $cartId, array $ids, string $province, string $region): array
    {
        $stmt = $this->conn->prepare("SELECT id FROM carts WHERE user_id = :uid AND status = 'active'" .
            ($cartId !== null ? ' AND id = :cid' : '') . ' ORDER BY id ASC LIMIT 1');
        $params = ['uid' => $userId];
        if ($cartId !== null) $params['cid'] = $cartId;
        $stmt->execute($params);
        $id = $stmt->fetchColumn();
        if ($id === false) throw new CheckoutRejected('Your cart is empty.');
        $selected = [];
        foreach ($ids as $value) {
            $itemId = is_int($value) || is_string($value) ? filter_var($value, FILTER_VALIDATE_INT) : false;
            if ($itemId === false || $itemId <= 0) throw new CheckoutRejected('Invalid cart item.');
            $selected[$itemId] = true;
        }
        if (!$selected) throw new CheckoutRejected('Select at least one item.');
        $stmt = $this->conn->prepare('SELECT ci.id AS cart_item_id, ci.quantity, ci.unit_price, p.store_id FROM cart_items ci INNER JOIN products p ON p.id = ci.product_id WHERE ci.cart_id = :id');
        $stmt->execute(['id' => $id]);
        $items = array_values(array_filter($stmt->fetchAll(), static fn(array $row): bool => isset($selected[(int) $row['cart_item_id']])));
        if (count($items) !== count($selected)) throw new CheckoutRejected('Selected items are no longer in your cart.');
        return $this->calculateSellerShipping($items, $province, $region);
    }

    public function info(int $userId, ?int $requestedCartId = null): array
    {
        if ($requestedCartId !== null && $requestedCartId > 0) {
            $cartStmt = $this->conn->prepare(
                "SELECT id FROM carts WHERE id = :cart_id AND user_id = :user_id AND status = 'active' LIMIT 1"
            );
            $cartStmt->execute(['cart_id' => $requestedCartId, 'user_id' => $userId]);
        } else {
            $cartStmt = $this->conn->prepare(
                "SELECT id FROM carts WHERE user_id = :user_id AND status = 'active' ORDER BY id ASC LIMIT 1"
            );
            $cartStmt->execute(['user_id' => $userId]);
        }
        $cartId = $cartStmt->fetchColumn();

        $subtotal = 0.0;
        if ($cartId !== false) {
            $sumStmt = $this->conn->prepare(
                'SELECT COALESCE(SUM(unit_price * quantity), 0) FROM cart_items WHERE cart_id = :cart_id'
            );
            $sumStmt->execute(['cart_id' => $cartId]);
            $subtotal = round((float) $sumStmt->fetchColumn(), 2);
        }

        $rates = array_values($this->loadShippingRateMap());
        $addresses = $this->savedAddresses($userId);

        return [
            'subtotal' => $subtotal,
            'regions' => $rates,
            'coupons' => self::activeCoupons($this->conn),
            'address' => $addresses[0] ?? null,
            'addresses' => $addresses,
        ];
    }

    private function ensureAddressPaymentColumn(): void
    {
        $col = $this->conn->query("SHOW COLUMNS FROM addresses LIKE 'preferred_payment'")->fetch();
        if ($col === false) {
            $this->conn->exec("ALTER TABLE addresses ADD COLUMN preferred_payment VARCHAR(20) NULL DEFAULT 'cod'");
        }
    }

    private function savedAddresses(int $userId): array
    {
        $details = Database::ensureAddressDetails($this->conn);
        $this->ensureAddressPaymentColumn();

        $addrCols = $this->conn->query('SHOW COLUMNS FROM addresses')->fetchAll(PDO::FETCH_COLUMN);
        $hasSplitName = in_array('first_name', $addrCols, true) && in_array('last_name', $addrCols, true);
        $hasFullName = in_array('full_name', $addrCols, true);

        $selectParts = ['id', 'label'];
        if ($hasSplitName) {
            $selectParts[] = 'first_name';
            $selectParts[] = 'last_name';
        }
        if ($hasFullName) {
            $selectParts[] = 'full_name';
        }
        $selectParts = array_merge($selectParts, ['phone', 'region', 'province', 'city', 'barangay', 'postal_code', 'street', 'preferred_payment']);
        if ($details) {
            $selectParts = array_merge($selectParts, ['house_no', 'subdivision', 'landmark']);
        }

        $stmt = $this->conn->prepare(
            'SELECT ' . implode(', ', $selectParts) . ' FROM addresses WHERE user_id = :user_id ORDER BY is_default DESC, id DESC LIMIT 15'
        );
        $stmt->execute(['user_id' => $userId]);

        $list = [];
        foreach ($stmt->fetchAll() as $row) {
            $firstName = trim((string) ($row['first_name'] ?? ''));
            $lastName = trim((string) ($row['last_name'] ?? ''));
            $fullName = trim((string) ($row['full_name'] ?? ''));

            if ($hasSplitName && ($firstName !== '' || $lastName !== '')) {
                $fullName = trim($firstName . ' ' . $lastName);
            } elseif ($fullName !== '' && ($firstName === '' && $lastName === '')) {
                $parts = preg_split('/\s+/', $fullName, 2) ?: [];
                $firstName = $parts[0] ?? '';
                $lastName = $parts[1] ?? '';
            }

            $list[] = [
                'id' => (int) $row['id'],
                'label' => (string) ($row['label'] ?: 'Home'),
                'first_name' => $firstName,
                'last_name' => $lastName,
                'full_name' => $fullName,
                'phone' => (string) ($row['phone'] ?? ''),
                'region' => (string) ($row['region'] ?? ''),
                'province' => (string) ($row['province'] ?? ''),
                'city' => (string) ($row['city'] ?? ''),
                'barangay' => (string) ($row['barangay'] ?? ''),
                'postal_code' => (string) ($row['postal_code'] ?? ''),
                'street' => (string) ($row['street'] ?? ''),
                'house_no' => (string) ($row['house_no'] ?? ''),
                'subdivision' => (string) ($row['subdivision'] ?? ''),
                'landmark' => (string) ($row['landmark'] ?? ''),
                'preferred_payment' => (string) ($row['preferred_payment'] ?: 'cod'),
            ];
        }
        return $list;
    }

    private function saveAddress(int $userId, array $ship): void
    {
        // Schema preparation is performed before the checkout transaction.
        // Never execute schema-changing helpers while saving the address.
        $addrCols = $this->conn->query('SHOW COLUMNS FROM addresses')->fetchAll(PDO::FETCH_COLUMN);
        $details = count(array_intersect(['house_no', 'subdivision', 'landmark'], $addrCols)) === 3;
        $hasSplitName = in_array('first_name', $addrCols, true) && in_array('last_name', $addrCols, true);
        $hasFullName = in_array('full_name', $addrCols, true);

        $cut = static function (array $ship, string $key, int $max): ?string {
            $value = trim((string) ($ship[$key] ?? ''));
            if ($value === '') {
                return null;
            }
            return mb_substr($value, 0, $max);
        };

        $firstName = $cut($ship, 'first_name', 60) ?? '';
        $lastName = $cut($ship, 'last_name', 60) ?? '';
        $name = $cut($ship, 'name', 120) ?? trim($firstName . ' ' . $lastName);

        if ($firstName === '' && $lastName === '' && $name !== '') {
            $parts = preg_split('/\s+/', $name, 2) ?: [];
            $firstName = $parts[0] ?? '';
            $lastName = $parts[1] ?? '';
        } elseif ($name === '') {
            $name = trim($firstName . ' ' . $lastName);
        }

        $phone = $cut($ship, 'phone', 20);
        $region = $cut($ship, 'region', 100);
        $province = $cut($ship, 'province', 100);
        $city = $cut($ship, 'city', 100);
        $barangay = $cut($ship, 'barangay', 100);
        $postal = $cut($ship, 'postalCode', 12);
        $streetName = $cut($ship, 'streetName', 255);
        $street = $details && $streetName !== null
            ? $streetName
            : $cut($ship, 'street', 255);

        $addressId = filter_var($ship['addressId'] ?? null, FILTER_VALIDATE_INT);
        $label = $cut($ship, 'addressLabel', 40) ?? 'Home';
        $preferredPayment = in_array(strtolower(trim((string) ($ship['paymentMethod'] ?? 'cod'))), ['cod', 'gcash', 'card'], true)
            ? strtolower(trim((string) $ship['paymentMethod']))
            : 'cod';

        $params = [
            'user_id' => $userId,
            'label' => $label,
            'phone' => $phone ?? '',
            'region' => $region ?? '',
            'province' => $province ?? '',
            'city' => $city ?? '',
            'barangay' => $barangay ?? '',
            'postal_code' => $postal,
            'street' => $street ?? '',
            'preferred_payment' => $preferredPayment,
        ];

        if ($hasSplitName) {
            $params['first_name'] = $firstName;
            $params['last_name'] = $lastName;
        }
        if ($hasFullName) {
            $params['full_name'] = $name;
        }
        if ($details) {
            $params['house_no'] = $cut($ship, 'houseNo', 50);
            $params['subdivision'] = $cut($ship, 'subdivision', 100);
            $params['landmark'] = $cut($ship, 'landmark', 100);
        }

        if ($addressId !== false && $addressId !== null && $addressId > 0) {
            $sets = ['label = :label'];
            if ($hasSplitName) {
                $sets[] = 'first_name = :first_name';
                $sets[] = 'last_name = :last_name';
            }
            if ($hasFullName) {
                $sets[] = 'full_name = :full_name';
            }
            $sets = array_merge($sets, [
                'phone = :phone',
                'region = :region',
                'province = :province',
                'city = :city',
                'barangay = :barangay',
                'postal_code = :postal_code',
                'street = :street',
                'preferred_payment = :preferred_payment',
                'is_default = 1',
            ]);
            if ($details) {
                $sets[] = 'house_no = :house_no';
                $sets[] = 'subdivision = :subdivision';
                $sets[] = 'landmark = :landmark';
            }
            $params['id'] = (int) $addressId;
            $this->conn->prepare('UPDATE addresses SET ' . implode(', ', $sets) . ' WHERE id = :id AND user_id = :user_id')
                ->execute($params);
            return;
        }

        $params['id'] = $this->nextId('addresses');
        $columns = ['id', 'user_id', 'label'];
        $placeholders = [':id', ':user_id', ':label'];
        if ($hasSplitName) {
            $columns[] = 'first_name';
            $columns[] = 'last_name';
            $placeholders[] = ':first_name';
            $placeholders[] = ':last_name';
        }
        if ($hasFullName) {
            $columns[] = 'full_name';
            $placeholders[] = ':full_name';
        }
        $columns = array_merge($columns, ['phone', 'region', 'province', 'city', 'barangay', 'postal_code', 'street', 'preferred_payment', 'is_default']);
        $placeholders = array_merge($placeholders, [':phone', ':region', ':province', ':city', ':barangay', ':postal_code', ':street', ':preferred_payment', '1']);
        if ($details) {
            $columns = array_merge($columns, ['house_no', 'subdivision', 'landmark']);
            $placeholders = array_merge($placeholders, [':house_no', ':subdivision', ':landmark']);
        }

        $this->conn->prepare(
            'INSERT INTO addresses (' . implode(', ', $columns) . ') VALUES (' . implode(', ', $placeholders) . ')'
        )->execute($params);
    }

    public function process(
        int $userId,
        array $ship,
        string $paymentMethod,
        string $couponCode = '',
        ?array $cartItemIds = null,
        ?int $requestedCartId = null,
        ?float $expectedShippingFee = null
    ): array {
        if ($userId <= 0) {
            return ['success' => false, 'message' => 'Please log in first.', 'order_no' => null];
        }

        $paymentMethod = strtolower(trim($paymentMethod));
        if (!in_array($paymentMethod, self::PAYMENT_METHODS, true)) {
            return ['success' => false, 'message' => 'Unsupported payment method.', 'order_no' => null];
        }

        $hasSplitName = trim((string) ($ship['first_name'] ?? '')) !== ''
            && trim((string) ($ship['last_name'] ?? '')) !== '';
        $hasCombinedName = trim((string) ($ship['name'] ?? '')) !== '';
        if (!$hasSplitName && !$hasCombinedName) {
            return ['success' => false, 'message' => 'Complete all required checkout details.', 'order_no' => null];
        }

        foreach (['street', 'city', 'province', 'postalCode'] as $field) {
            if (trim((string) ($ship[$field] ?? '')) === '') {
                return ['success' => false, 'message' => 'Complete all required checkout details.', 'order_no' => null];
            }
        }

        $recipientName = trim((string) ($ship['name'] ?? ''));
        if ($recipientName === '') {
            $recipientName = trim(trim((string) ($ship['first_name'] ?? '')) . ' ' . trim((string) ($ship['last_name'] ?? '')));
        }

        if ($this->conn->inTransaction()) {
            return ['success' => false, 'message' => 'Checkout requires a new transaction.', 'order_no' => null];
        }

        try {
            // Schema helpers may execute DDL; run them before starting checkout.
            Database::ensureAddressDetails($this->conn);
            $this->ensureAddressPaymentColumn();
            $this->conn->beginTransaction();

            if ($requestedCartId !== null && $requestedCartId > 0) {
                $cartStmt = $this->conn->prepare(
                    "SELECT id FROM carts WHERE id = :cart_id AND user_id = :user_id AND status = 'active' LIMIT 1 FOR UPDATE"
                );
                $cartStmt->execute(['cart_id' => $requestedCartId, 'user_id' => $userId]);
            } else {
                $cartStmt = $this->conn->prepare(
                    "SELECT id FROM carts WHERE user_id = :user_id AND status = 'active' ORDER BY id ASC LIMIT 1 FOR UPDATE"
                );
                $cartStmt->execute(['user_id' => $userId]);
            }
            $cartId = $cartStmt->fetchColumn();

            if ($cartId === false) {
                throw new CheckoutRejected('Your cart is empty.');
            }

            $itemsStmt = $this->conn->prepare("
                SELECT
                    ci.id AS cart_item_id,
                    ci.quantity,
                    ci.unit_price,
                    p.id AS product_id,
                    p.name AS product_name,
                    p.store_id,
                    COALESCE(s.name, 'Mithi Seller') AS store_name,
                    v.size,
                    v.color,
                    (
                        SELECT COALESCE(SUM(GREATEST(i.quantity - i.reserved, 0)), 0)
                        FROM inventory i
                        WHERE i.product_id = p.id
                        AND (ci.variant_id IS NULL OR i.variant_id = ci.variant_id)
                    ) AS stock
                FROM cart_items ci
                INNER JOIN products p ON p.id = ci.product_id
                LEFT JOIN stores s ON s.id = p.store_id
                LEFT JOIN product_variants v ON v.id = ci.variant_id
                WHERE ci.cart_id = :cart_id
                FOR UPDATE
            ");

            $itemsStmt->execute(['cart_id' => $cartId]);
            $cartItems = $itemsStmt->fetchAll();

            if ($cartItems === []) {
                throw new CheckoutRejected('Your cart is empty.');
            }

            $items = $cartItems;
            $isPartialCheckout = false;
            $selectedIds = [];
            if ($cartItemIds !== null) {
                foreach ($cartItemIds as $value) {
                    if (!is_int($value) && !is_string($value)) {
                        throw new CheckoutRejected('The selected cart items are invalid.');
                    }
                    $id = filter_var($value, FILTER_VALIDATE_INT);
                    if ($id === false || $id <= 0) {
                        throw new CheckoutRejected('The selected cart items are invalid.');
                    }
                    $selectedIds[(int) $id] = (int) $id;
                }
                if ($selectedIds === []) {
                    throw new CheckoutRejected('Select at least one item to check out.');
                }

                $selectedSet = array_fill_keys(array_keys($selectedIds), true);
                $items = array_values(array_filter(
                    $cartItems,
                    static fn(array $item): bool => isset($selectedSet[(int) $item['cart_item_id']])
                ));
                if (count($items) !== count($selectedIds)) {
                    throw new CheckoutRejected('One or more selected items are no longer in your cart.');
                }
                $isPartialCheckout = count($items) < count($cartItems);
            }

            $subtotal = 0.0;
            foreach ($items as &$item) {
                $quantity = (int) $item['quantity'];
                if ($quantity <= 0 || $quantity > (int) $item['stock']) {
                    throw new CheckoutRejected('Insufficient stock for ' . $item['product_name'] . '. Please review your cart.');
                }
                $price = (float) $item['unit_price'];
                if (!is_finite($price) || $price < 0) {
                    throw new CheckoutRejected('Invalid price for ' . $item['product_name'] . '.');
                }
                $item['subtotal'] = round($price * $quantity, 2);
                $subtotal += $item['subtotal'];
            }
            unset($item);

            $shipCalc = $this->calculateSellerShipping(
                $items,
                (string) ($ship['province'] ?? ''),
                (string) ($ship['region'] ?? '')
            );
            $shippingFee = $shipCalc['shipping_fee'];
            if ($expectedShippingFee !== null && abs($shippingFee - $expectedShippingFee) > 0.00001) {
                throw new CheckoutRejected('Shipping fee changed. Refresh checkout and review the new total.');
            }
            $subtotal = round($subtotal, 2);

            $discount = 0.0;
            $couponId = null;
            $couponCode = strtoupper(trim($couponCode));
            if ($couponCode !== '') {
                $couponStmt = $this->conn->prepare('SELECT * FROM coupons WHERE code = :code LIMIT 1 FOR UPDATE');
                $couponStmt->execute(['code' => $couponCode]);
                $coupon = $couponStmt->fetch();

                if (!$coupon
                    || (int) $coupon['is_active'] !== 1
                    || strtotime((string) $coupon['starts_at']) > time()
                    || strtotime((string) $coupon['ends_at']) < time()) {
                    throw new CheckoutRejected('This voucher is not available right now.');
                }
                if ($coupon['usage_limit'] !== null && (int) $coupon['used_count'] >= (int) $coupon['usage_limit']) {
                    throw new CheckoutRejected('This voucher has reached its usage limit.');
                }
                $minSubtotal = (float) $coupon['min_subtotal'];
                if ($subtotal < $minSubtotal) {
                    throw new CheckoutRejected('This voucher requires a minimum spend of ₱' . number_format($minSubtotal, 2) . '.');
                }

                $usedStmt = $this->conn->prepare(
                    'SELECT 1 FROM coupon_redemptions WHERE coupon_id = :coupon_id AND user_id = :user_id LIMIT 1'
                );
                $usedStmt->execute(['coupon_id' => $coupon['id'], 'user_id' => $userId]);
                if ($usedStmt->fetchColumn() !== false) {
                    throw new CheckoutRejected('You have already used this voucher.');
                }

                $discount = $coupon['type'] === 'percent'
                    ? round($subtotal * (float) $coupon['value'] / 100, 2)
                    : (float) $coupon['value'];
                $discount = round(min($discount, $subtotal), 2);
                $couponId = (int) $coupon['id'];
            }

            $total = round($subtotal - $discount + $shippingFee, 2);
            if ($total <= 0) {
                throw new CheckoutRejected('The order total must be greater than zero.');
            }

            $paymentStatus = $paymentMethod === 'cod' ? 'unpaid' : 'paid';
            $orderNo = 'MTH-' . gmdate('Ymd') . '-' . strtoupper(bin2hex(random_bytes(4)));
            $orderId = $this->nextId('orders');

            $orderStmt = $this->conn->prepare("
                INSERT INTO orders
                    (id, order_no, user_id, status, subtotal, discount, shipping_fee, tax, total,
                     ship_name, ship_phone, ship_region, ship_province, ship_city,
                     ship_barangay, ship_postal, ship_street, payment_status, coupon_id)
                VALUES
                    (:id, :order_no, :user_id, 'pending', :subtotal, :discount, :shipping_fee, 0, :total,
                     :ship_name, :ship_phone, :ship_region, :ship_province, :ship_city,
                     :ship_barangay, :ship_postal, :ship_street, :payment_status, :coupon_id)
            ");
            $orderStmt->execute([
                'id' => $orderId,
                'order_no' => $orderNo,
                'user_id' => $userId,
                'subtotal' => $subtotal,
                'discount' => $discount,
                'shipping_fee' => $shippingFee,
                'total' => $total,
                'ship_name' => $recipientName,
                'ship_phone' => trim((string) ($ship['phone'] ?? '')),
                'ship_region' => trim((string) ($ship['region'] ?? '')),
                'ship_province' => trim((string) ($ship['province'] ?? '')),
                'ship_city' => trim((string) ($ship['city'] ?? '')),
                'ship_barangay' => trim((string) ($ship['barangay'] ?? '')),
                'ship_postal' => trim((string) ($ship['postalCode'] ?? '')),
                'ship_street' => trim((string) ($ship['street'] ?? '')),
                'payment_status' => $paymentStatus,
                'coupon_id' => $couponId,
            ]);

            $itemStmt = $this->conn->prepare("
                INSERT INTO order_items
                    (id, order_id, product_id, variant_id, product_name, size, color, unit_price, quantity, subtotal)
                VALUES
                    (:id, :order_id, :product_id, :variant_id, :product_name, :size, :color, :unit_price, :quantity, :subtotal)
            ");
            $stockStmt = $this->conn->prepare("
                UPDATE inventory
                SET quantity = quantity - :quantity, updated_at = NOW()
                WHERE product_id = :product_id
                  AND (:variant_check IS NULL OR variant_id = :variant_match)
                  AND quantity - reserved >= :required
                ORDER BY quantity DESC
                LIMIT 1
            ");
            $variantStmt = $this->conn->prepare(
                'SELECT variant_id FROM cart_items WHERE id = :id LIMIT 1'
            );

            foreach ($items as $item) {
                $variantStmt->execute(['id' => $item['cart_item_id']]);
                $variantId = $variantStmt->fetchColumn();
                $variantId = $variantId === false || $variantId === null ? null : (int) $variantId;

                $itemStmt->execute([
                    'id' => $this->nextId('order_items'),
                    'order_id' => $orderId,
                    'product_id' => $item['product_id'],
                    'variant_id' => $variantId,
                    'product_name' => $item['product_name'],
                    'size' => $item['size'],
                    'color' => $item['color'],
                    'unit_price' => $item['unit_price'],
                    'quantity' => $item['quantity'],
                    'subtotal' => $item['subtotal'],
                ]);

                $stockStmt->execute([
                    'quantity' => $item['quantity'],
                    'product_id' => $item['product_id'],
                    'variant_check' => $variantId,
                    'variant_match' => $variantId,
                    'required' => $item['quantity'],
                ]);
                if ($stockStmt->rowCount() !== 1) {
                    throw new CheckoutRejected('Stock changed during checkout. Please review your cart.');
                }
            }

            $this->conn->prepare(
                "INSERT INTO order_status_history (id, order_id, status, note) VALUES (:id, :order_id, 'pending', 'Order placed')"
            )->execute([
                'id' => $this->nextId('order_status_history'),
                'order_id' => $orderId,
            ]);

            $this->conn->prepare("
                INSERT INTO payments (id, order_id, method, amount, status, paid_at)
                VALUES (:id, :order_id, :method, :amount, :status, :paid_at)
            ")->execute([
                'id' => $this->nextId('payments'),
                'order_id' => $orderId,
                'method' => $paymentMethod,
                'amount' => $total,
                'status' => $paymentMethod === 'cod' ? 'pending' : 'paid',
                'paid_at' => $paymentMethod === 'cod' ? null : gmdate('Y-m-d H:i:s'),
            ]);

            if ($this->multiSellerShipmentsEnabled()) {
                (new DeliveryService($this->conn))->createShipments($orderId, $shipCalc);
            } else {
                $this->conn->prepare(
                    "INSERT INTO deliveries (id, order_id, status) VALUES (:id, :order_id, 'preparing')"
                )->execute([
                    'id' => $this->nextId('deliveries'),
                    'order_id' => $orderId,
                ]);
            }

            if ($isPartialCheckout) {
                $selectionParams = ['cart_id' => $cartId];
                $placeholders = [];
                foreach (array_values($selectedIds) as $index => $selectedId) {
                    $parameter = 'selected_' . $index;
                    $placeholders[] = ':' . $parameter;
                    $selectionParams[$parameter] = $selectedId;
                }
                $this->conn->prepare(
                    'DELETE FROM cart_items WHERE cart_id = :cart_id AND id IN (' . implode(', ', $placeholders) . ')'
                )->execute($selectionParams);

                $remainingStmt = $this->conn->prepare('SELECT COUNT(*) FROM cart_items WHERE cart_id = :cart_id');
                $remainingStmt->execute(['cart_id' => $cartId]);
                if ((int) $remainingStmt->fetchColumn() === 0) {
                    $this->conn->prepare(
                        "UPDATE carts SET status = 'converted', updated_at = NOW() WHERE id = :cart_id"
                    )->execute(['cart_id' => $cartId]);
                }
            } else {
                $this->conn->prepare(
                    "UPDATE carts SET status = 'converted', updated_at = NOW() WHERE id = :cart_id"
                )->execute(['cart_id' => $cartId]);
            }

            if ($couponId !== null) {
                $this->conn->prepare(
                    'INSERT INTO coupon_redemptions (id, coupon_id, user_id, order_id, discount_amount)
                     VALUES (:id, :coupon_id, :user_id, :order_id, :discount_amount)'
                )->execute([
                    'id' => $this->nextId('coupon_redemptions'),
                    'coupon_id' => $couponId,
                    'user_id' => $userId,
                    'order_id' => $orderId,
                    'discount_amount' => $discount,
                ]);
                $this->conn->prepare(
                    'UPDATE coupons SET used_count = used_count + 1 WHERE id = :id'
                )->execute(['id' => $couponId]);
            }

            try {
                $this->saveAddress($userId, $ship);
            } catch (Throwable $addressError) {
                error_log('Address save failed: ' . $addressError->getMessage());
            }

            $this->conn->commit();

            return [
                'success' => true,
                'message' => 'Checkout successful. Your order has been placed.',
                'order_no' => $orderNo,
                'order_id' => $orderId,
                'subtotal' => $subtotal,
                'discount' => $discount,
                'shipping_fee' => $shippingFee,
                'total' => $total,
                'coupon_code' => $couponId === null ? null : $couponCode,
            ];
        } catch (CheckoutRejected $error) {
            if ($this->conn->inTransaction()) {
                $this->conn->rollBack();
            }
            return ['success' => false, 'message' => $error->getMessage(), 'order_no' => null];
        } catch (Throwable $error) {
            if ($this->conn->inTransaction()) {
                $this->conn->rollBack();
            }
            error_log('Checkout error: ' . $error->getMessage());
            return [
                'success' => false,
                'message' => 'Checkout failed because of a server or database error. Please try again later.',
                'order_no' => null,
            ];
        }
    }
}

final class CheckoutRequestException extends RuntimeException
{
}

final class CheckoutRequest
{
    public static function readJson(): array
    {
        if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
            header('Allow: POST');
            throw new CheckoutRequestException('Use a POST request.', 405);
        }

        if ((int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > 8192) {
            throw new CheckoutRequestException('Request is too large.', 413);
        }

        $contentType = strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0]));
        if ($contentType !== 'application/json') {
            throw new CheckoutRequestException('Send a JSON request.', 415);
        }

        $request = json_decode(file_get_contents('php://input'), true);
        if (!is_array($request)) {
            throw new CheckoutRequestException('Malformed JSON request.', 400);
        }

        return $request;
    }
}

final class CheckoutResponse
{
    public static function send(int $status, array $body): never
    {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        echo json_encode($body, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
        exit;
    }
}

final class CheckoutController
{
    public function __construct(private SessionManager $sessions)
    {
    }

    public function handle(): never
    {
        try {
            if (($_SERVER['REQUEST_METHOD'] ?? '') === 'GET') {
                $this->sessions->start();
                $pdo = Database::connect();
                $action = strtolower(trim((string) ($_GET['action'] ?? '')));

                if ($action === 'vouchers') {
                    $viewerId = $this->sessions->activeUserId($pdo);
                    $redeemed = [];
                    if ($viewerId !== null) {
                        $usedStmt = $pdo->prepare("
                            SELECT c.code, c.type, c.value, c.min_subtotal, c.ends_at,
                                   r.discount_amount, r.created_at
                            FROM coupon_redemptions r
                            INNER JOIN coupons c ON c.id = r.coupon_id
                            WHERE r.user_id = :user_id
                            ORDER BY r.created_at DESC, r.id DESC
                        ");
                        $usedStmt->execute(['user_id' => $viewerId]);
                        foreach ($usedStmt->fetchAll() as $row) {
                            $redeemed[] = [
                                'code' => $row['code'],
                                'type' => $row['type'],
                                'value' => (float) $row['value'],
                                'min_subtotal' => (float) $row['min_subtotal'],
                                'ends_at' => $row['ends_at'],
                                'discount_amount' => (float) $row['discount_amount'],
                                'used_at' => $row['created_at'],
                            ];
                        }
                    }

                    CheckoutResponse::send(200, [
                        'success' => true,
                        'data' => [
                            'coupons' => CheckoutProcessor::activeCoupons($pdo),
                            'redeemed' => $redeemed,
                        ],
                    ]);
                }

                $userId = $this->sessions->activeUserId($pdo);
                if ($userId === null) {
                    throw new CheckoutRequestException('Please log in first.', 401);
                }

                $getCartId = filter_var($_GET['cart_id'] ?? $_GET['cartId'] ?? null, FILTER_VALIDATE_INT);
                $getCartIdParam = ($getCartId !== false && $getCartId !== null && $getCartId > 0) ? (int) $getCartId : null;

                CheckoutResponse::send(200, [
                    'success' => true,
                    'data' => (new CheckoutProcessor($pdo))->info((int) $userId, $getCartIdParam),
                ]);
            }

            $request = CheckoutRequest::readJson();
            $this->sessions->start();
            $userId = filter_var($_SESSION['user_id'] ?? null, FILTER_VALIDATE_INT);

            if ($userId === false || $userId === null || $userId <= 0) {
                throw new CheckoutRequestException('Please log in first.', 401);
            }

            $pdo = Database::connect();
            if ($this->sessions->activeUserId($pdo) === null) {
                throw new CheckoutRequestException('Please log in first.', 401);
            }
            if (array_key_exists('cartItemIds', $request) && !is_array($request['cartItemIds'])) {
                throw new CheckoutRequestException('Selected cart items must be an array.', 400);
            }
            $requestedCartId = filter_var($request['cartId'] ?? $request['cart_id'] ?? null, FILTER_VALIDATE_INT);
            $cartIdParam = ($requestedCartId !== false && $requestedCartId !== null && $requestedCartId > 0)
                ? (int) $requestedCartId
                : null;

            if (($request['action'] ?? '') === 'quote') {
                try {
                    $quote = (new CheckoutProcessor($pdo))->quote((int) $userId, $cartIdParam,
                        $request['cartItemIds'] ?? [], (string) ($request['province'] ?? ''), (string) ($request['region'] ?? ''));
                    CheckoutResponse::send(200, ['success' => true, 'data' => $quote]);
                } catch (CheckoutRejected $error) {
                    throw new CheckoutRequestException($error->getMessage(), 422);
                }
            }
            $expectedShippingFee = $request['expectedShippingFee'] ?? null;
            if ($expectedShippingFee !== null && (!is_numeric($expectedShippingFee) || !is_finite((float) $expectedShippingFee) || (float) $expectedShippingFee < 0)) {
                throw new CheckoutRequestException('Invalid shipping fee.', 422);
            }

            $userStmt = $pdo->prepare('SELECT first_name, last_name, phone FROM users WHERE id = :id LIMIT 1');
            $userStmt->execute(['id' => $userId]);
            $user = $userStmt->fetch() ?: ['first_name' => '', 'last_name' => '', 'phone' => ''];

            $firstName = trim((string) ($request['first_name'] ?? $request['firstName'] ?? $user['first_name'] ?? ''));
            $lastName = trim((string) ($request['last_name'] ?? $request['lastName'] ?? $user['last_name'] ?? ''));
            $fallbackFullName = trim($firstName . ' ' . $lastName);
            $recipientName = trim((string) ($request['name'] ?? $fallbackFullName));

            $ship = [
                'first_name' => $firstName,
                'last_name' => $lastName,
                'name' => $recipientName,
                'phone' => trim((string) ($request['phone'] ?? $user['phone'] ?? '')),
                'street' => trim((string) ($request['address'] ?? $request['street'] ?? '')),
                'streetName' => trim((string) ($request['street'] ?? '')),
                'houseNo' => trim((string) ($request['houseNo'] ?? '')),
                'subdivision' => trim((string) ($request['subdivision'] ?? '')),
                'landmark' => trim((string) ($request['landmark'] ?? '')),
                'barangay' => trim((string) ($request['barangay'] ?? '')),
                'city' => trim((string) ($request['city'] ?? '')),
                'province' => trim((string) ($request['province'] ?? '')),
                'region' => trim((string) ($request['region'] ?? '')),
                'postalCode' => trim((string) ($request['postalCode'] ?? $request['postal_code'] ?? '')),
                'addressId' => $request['addressId'] ?? null,
                'addressLabel' => trim((string) ($request['addressLabel'] ?? 'Home')),
                'paymentMethod' => trim((string) ($request['paymentMethod'] ?? 'cod')),
            ];

            $processor = new CheckoutProcessor($pdo);
            $result = $processor->process(
                (int) $userId,
                $ship,
                (string) ($request['paymentMethod'] ?? ''),
                (string) ($request['couponCode'] ?? $request['coupon_code'] ?? ''),
                array_key_exists('cartItemIds', $request) ? $request['cartItemIds'] : null,
                $cartIdParam,
                $expectedShippingFee === null ? null : (float) $expectedShippingFee
            );

            CheckoutResponse::send(($result['success'] ?? false) ? 200 : 422, $result);
        } catch (CheckoutRequestException $error) {
            CheckoutResponse::send((int) $error->getCode() ?: 400, [
                'success' => false,
                'message' => $error->getMessage(),
                'order_no' => null,
            ]);
        } catch (Throwable $error) {
            error_log('Checkout endpoint error: ' . $error->getMessage());
            CheckoutResponse::send(500, [
                'success' => false,
                'message' => 'Checkout is temporarily unavailable. Please try again later.',
                'order_no' => null,
            ]);
        }
    }
}

(new CheckoutController(new SessionManager()))->handle();