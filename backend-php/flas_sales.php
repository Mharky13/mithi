<?php
declare(strict_types=1);

require_once __DIR__ . '/database.php';
require_once __DIR__ . '/Auth.php';

final class FlashSalesService
{
    public function __construct(private PDO $database)
    {
    }

    public function listActive(): array
    {
        $priceExpr = $this->productPriceExpression('p');

        $stmt = $this->database->prepare("
            SELECT
                fs.id AS flash_sale_id,
                fs.product_id,
                p.name,
                {$priceExpr} AS original_price,
                fs.flash_price,
                fs.flash_stock,
                fs.starts_at,
                fs.ends_at,
                fs.status
            FROM flash_sales fs
            INNER JOIN products p ON p.id = fs.product_id
            WHERE fs.status = 'active'
              AND p.status = 'active'
              AND NOW() BETWEEN fs.starts_at AND fs.ends_at
              AND fs.flash_stock > 0
            ORDER BY fs.ends_at ASC, fs.id DESC
        ");
        $stmt->execute();

        $items = [];
        foreach ($stmt->fetchAll() as $row) {
            $original = (float) $row['original_price'];
            $flash = (float) $row['flash_price'];
            $discountPercent = $original > 0 && $flash < $original
                ? (int) round((($original - $flash) / $original) * 100)
                : 0;

            $items[] = [
                'flash_sale_id' => (int) $row['flash_sale_id'],
                'product_id' => (int) $row['product_id'],
                'name' => (string) $row['name'],
                'original_price' => $original,
                'flash_price' => $flash,
                'discount_percent' => $discountPercent,
                'flash_stock' => (int) $row['flash_stock'],
                'starts_at' => (string) $row['starts_at'],
                'ends_at' => (string) $row['ends_at'],
                'status' => (string) $row['status'],
            ];
        }

        return [
            'success' => true,
            'flash_sales' => $items,
        ];
    }

    public function enrollProduct(int $userId, string $role, array $request): ApiResult
    {
        $productId = filter_var($request['product_id'] ?? null, FILTER_VALIDATE_INT);
        if ($productId === false || $productId === null || $productId <= 0) {
            throw new ApiException(422, 'Select a valid product.');
        }

        $flashPrice = filter_var($request['flash_price'] ?? null, FILTER_VALIDATE_FLOAT);
        if ($flashPrice === false || $flashPrice === null || $flashPrice <= 0) {
            throw new ApiException(422, 'Enter a valid flash sale price greater than zero.');
        }

        $flashStock = filter_var($request['flash_stock'] ?? 1, FILTER_VALIDATE_INT);
        if ($flashStock === false || $flashStock === null || $flashStock <= 0) {
            throw new ApiException(422, 'Flash sale stock must be at least 1.');
        }

        $startsAt = $this->parseDateTime($request['starts_at'] ?? null, 'Start time');
        $endsAt = $this->parseDateTime($request['ends_at'] ?? null, 'End time');
        if (strtotime($endsAt) <= strtotime($startsAt)) {
            throw new ApiException(422, 'End time must be later than start time.');
        }

        $priceExpr = $this->productPriceExpression('p');
        $productCols = $this->tableColumns('products');
        $hasStoreId = in_array('store_id', $productCols, true);
        $storeSelect = $hasStoreId ? ', p.store_id' : '';

        $stmt = $this->database->prepare(
            "SELECT p.id, {$priceExpr} AS base_price{$storeSelect}
             FROM products p
             WHERE p.id = :id AND p.status = 'active'
             LIMIT 1"
        );
        $stmt->execute(['id' => (int) $productId]);
        $product = $stmt->fetch();
        if ($product === false) {
            throw new ApiException(404, 'Product not found.');
        }

        if ($role !== 'admin' && $hasStoreId) {
            $storeId = (int) ($product['store_id'] ?? 0);
            if ($storeId <= 0) {
                throw new ApiException(403, 'You do not have permission to enroll this product.');
            }
            $ownerStmt = $this->database->prepare('SELECT 1 FROM stores WHERE id = :store_id AND owner_id = :owner_id LIMIT 1');
            $ownerStmt->execute(['store_id' => $storeId, 'owner_id' => $userId]);
            if ($ownerStmt->fetchColumn() === false) {
                throw new ApiException(403, 'You can only enroll products from your own shop.');
            }
        }

        $originalPrice = (float) $product['base_price'];
        if ($originalPrice > 0 && (float) $flashPrice >= $originalPrice) {
            throw new ApiException(422, 'Flash sale price must be lower than the regular price.');
        }

        $status = strtotime($startsAt) <= time() ? 'active' : 'scheduled';
        $flashSaleId = AuthService::nextId($this->database, 'flash_sales');

        $insert = $this->database->prepare(
            'INSERT INTO flash_sales (id, product_id, flash_price, flash_stock, starts_at, ends_at, status)
             VALUES (:id, :product_id, :flash_price, :flash_stock, :starts_at, :ends_at, :status)'
        );
        $insert->execute([
            'id' => $flashSaleId,
            'product_id' => (int) $productId,
            'flash_price' => number_format((float) $flashPrice, 2, '.', ''),
            'flash_stock' => (int) $flashStock,
            'starts_at' => $startsAt,
            'ends_at' => $endsAt,
            'status' => $status,
        ]);

        return new ApiResult(201, [
            'success' => true,
            'message' => 'Product added to flash sale.',
            'flash_sale_id' => $flashSaleId,
            'status' => $status,
        ]);
    }

    public function cancelFlashSale(int $userId, string $role, array $request): ApiResult
    {
        $flashSaleId = filter_var($request['flash_sale_id'] ?? $request['id'] ?? null, FILTER_VALIDATE_INT);
        if ($flashSaleId === false || $flashSaleId === null || $flashSaleId <= 0) {
            throw new ApiException(422, 'Invalid flash sale.');
        }

        $productCols = $this->tableColumns('products');
        $hasStoreId = in_array('store_id', $productCols, true);
        $storeSelect = $hasStoreId ? ', p.store_id' : '';

        $stmt = $this->database->prepare(
            "SELECT fs.id{$storeSelect}
             FROM flash_sales fs
             INNER JOIN products p ON p.id = fs.product_id
             WHERE fs.id = :id
             LIMIT 1"
        );
        $stmt->execute(['id' => (int) $flashSaleId]);
        $row = $stmt->fetch();
        if ($row === false) {
            throw new ApiException(404, 'Flash sale not found.');
        }

        if ($role !== 'admin' && $hasStoreId) {
            $storeId = (int) ($row['store_id'] ?? 0);
            $ownerStmt = $this->database->prepare('SELECT 1 FROM stores WHERE id = :store_id AND owner_id = :owner_id LIMIT 1');
            $ownerStmt->execute(['store_id' => $storeId, 'owner_id' => $userId]);
            if ($ownerStmt->fetchColumn() === false) {
                throw new ApiException(403, 'You can only cancel flash sales for your own shop.');
            }
        }

        $this->database->prepare("UPDATE flash_sales SET status = 'cancelled' WHERE id = :id")
            ->execute(['id' => (int) $flashSaleId]);

        return new ApiResult(200, [
            'success' => true,
            'message' => 'Flash sale cancelled.',
            'flash_sale_id' => (int) $flashSaleId,
        ]);
    }

    private function parseDateTime(mixed $value, string $label): string
    {
        if (!is_string($value) || trim($value) === '') {
            throw new ApiException(422, "{$label} is required.");
        }
        $ts = strtotime(trim($value));
        if ($ts === false) {
            throw new ApiException(422, "{$label} is invalid.");
        }
        return date('Y-m-d H:i:s', $ts);
    }

    private function tableColumns(string $table): array
    {
        $stmt = $this->database->query("SHOW COLUMNS FROM `{$table}`");
        return $stmt === false ? [] : $stmt->fetchAll(PDO::FETCH_COLUMN);
    }

    private function productPriceExpression(string $alias): string
    {
        $cols = $this->tableColumns('products');
        if (in_array('price', $cols, true)) {
            return "{$alias}.price";
        }
        if (in_array('base_price', $cols, true)) {
            return "{$alias}.base_price";
        }
        return '0';
    }
}

final class FlashSalesController extends ApiController
{
    protected function process(array $request): ApiResult
    {
        $method = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));
        if ($method === 'GET') {
            $service = new FlashSalesService(Database::connect());
            return new ApiResult(200, $service->listActive());
        }

        $action = (string) ($request['action'] ?? 'list');
        $service = new FlashSalesService(Database::connect());

        if ($action === 'list') {
            return new ApiResult(200, $service->listActive());
        }

        $sessions = new SessionManager();
        $sessions->start();
        $userId = filter_var($_SESSION['user_id'] ?? null, FILTER_VALIDATE_INT);
        if ($userId === false || $userId === null || $userId <= 0) {
            throw new ApiException(401, 'Please log in first.');
        }

        $role = strtolower((string) ($_SESSION['user_role'] ?? 'customer'));
        if (!in_array($role, ['seller', 'admin'], true)) {
            throw new ApiException(403, 'Only sellers or admins can manage flash sales.');
        }

        if ($action === 'enroll') {
            return $service->enrollProduct((int) $userId, $role, $request);
        }

        if ($action === 'cancel') {
            return $service->cancelFlashSale((int) $userId, $role, $request);
        }

        throw new ApiException(400, 'Unsupported flash sale action.');
    }
}

if (basename((string) ($_SERVER['SCRIPT_FILENAME'] ?? '')) === basename(__FILE__)) {
    (new FlashSalesController())->handle();
}