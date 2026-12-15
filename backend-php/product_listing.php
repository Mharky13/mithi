<?php
declare(strict_types=1);

require_once __DIR__ . '/database.php';

function normalizeBackendImages(mixed $data): mixed
{
    $baseUrl = 'https://mithi-kgae.onrender.com/';
    if (is_array($data)) {
        foreach ($data as $key => $value) {
            if (is_string($value) && in_array($key, ['image', 'url', 'image_url', 'store_logo', 'logo_url'], true)) {
                if ($value !== '' && !str_starts_with($value, 'http://') && !str_starts_with($value, 'https://') && !str_starts_with($value, 'data:')) {
                    $clean = preg_replace('#^/?api/#', '', ltrim($value, '/'));
                    $data[$key] = $baseUrl . $clean;
                }
            } elseif (is_array($value)) {
                $data[$key] = normalizeBackendImages($value);
            }
        }
    }
    return $data;
}

function productListingParam(string $key, string $default = ''): string
{
    $value = $_GET[$key] ?? $default;
    return is_string($value) ? trim($value) : $default;
}

function formatReviewerName(?string $firstName, ?string $lastName): string
{
    $full = trim(trim((string) $firstName) . ' ' . trim((string) $lastName));
    return $full !== '' ? $full : 'Customer';
}

function reviewOptionalColumns(PDO $pdo): array
{
    static $cache = null;
    if ($cache !== null) {
        return $cache;
    }

    $hasUpdatedAt = false;
    $hasImageUrl = false;
    try {
        $stmt = $pdo->query('SHOW COLUMNS FROM `reviews`');
        if ($stmt !== false) {
            foreach ($stmt->fetchAll(PDO::FETCH_COLUMN) as $col) {
                if ($col === 'updated_at') {
                    $hasUpdatedAt = true;
                } elseif ($col === 'image_url') {
                    $hasImageUrl = true;
                }
            }
        }
    } catch (Throwable) {
        // Keep defaults if column inspection is unavailable
    }

    $cache = [
        'updated_at' => $hasUpdatedAt,
        'image_url' => $hasImageUrl,
    ];
    return $cache;
}

function hasFlashSalesTable(PDO $pdo): bool
{
    static $hasTable = null;
    if ($hasTable !== null) {
        return $hasTable;
    }

    try {
        $stmt = $pdo->query("SHOW TABLES LIKE 'flash_sales'");
        $hasTable = ($stmt !== false && $stmt->fetchColumn() !== false);
    } catch (Throwable) {
        $hasTable = false;
    }

    return $hasTable;
}

function productBaseOrSaleSql(PDO $pdo, string $alias = 'p'): string
{
    return "(CASE
        WHEN {$alias}.sale_price IS NOT NULL
            AND {$alias}.sale_price > 0
            AND {$alias}.sale_price < {$alias}.base_price
        THEN {$alias}.sale_price
        ELSE {$alias}.base_price
    END)";
}

function activeFlashPriceSubquerySql(PDO $pdo, string $productAlias = 'p'): string
{
    if (!hasFlashSalesTable($pdo)) {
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

function effectiveProductPriceSql(PDO $pdo, string $alias = 'p'): string
{
    $baseOrSale = productBaseOrSaleSql($pdo, $alias);
    $flashSubquery = activeFlashPriceSubquerySql($pdo, $alias);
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

function resolveEffectivePrice(float $basePrice, mixed $salePrice, mixed $flashPrice = null): float
{
    $price = max(0.0, $basePrice);
    if ($salePrice !== null && $salePrice !== '') {
        $sale = (float) $salePrice;
        if ($sale > 0 && ($price <= 0 || $sale < $price)) {
            $price = $sale;
        }
    }
    if ($flashPrice !== null && $flashPrice !== '') {
        $flash = (float) $flashPrice;
        if ($flash > 0 && ($price <= 0 || $flash < $price)) {
            $price = $flash;
        }
    }
    return round($price, 2);
}

$keyword = productListingParam('q');
$regionInput = productListingParam('region');
$excludeRegionsRaw = productListingParam('exclude_regions');
$category = productListingParam('category');
$sort = productListingParam('sort', 'newest');
$availability = productListingParam('availability', 'all');
$featuredOnly = productListingParam('featured') === '1';
$productIdParam = productListingParam('id');
$storeIdParam = productListingParam('store_id');
$minPriceRaw = productListingParam('min_price');
$maxPriceRaw = productListingParam('max_price');
$pageRaw = productListingParam('page', '1');
$perPageRaw = productListingParam('per_page', '12');
$errors = [];

$allowedSorts = [
    'newest' => 'p.created_at DESC, p.id DESC',
    'price_asc' => 'effective_price ASC, p.name ASC',
    'price_desc' => 'effective_price DESC, p.name ASC',
    'name_asc' => 'p.name ASC',
    'name_desc' => 'p.name DESC',
    'rating' => 'COALESCE(rv.live_rating, 0) DESC, COALESCE(rv.live_review_count, 0) DESC',
    'popular' => 'COALESCE(sold.live_sold, 0) DESC, p.id ASC',
];
if (!isset($allowedSorts[$sort])) {
    $sort = 'newest';
}

$allowedAvailability = ['all', 'in_stock', 'out_of_stock'];
if (!in_array($availability, $allowedAvailability, true)) {
    $availability = 'all';
}

$minPrice = null;
$maxPrice = null;
$priceError = '';
if ($minPriceRaw !== '') {
    if (!is_numeric($minPriceRaw) || (float) $minPriceRaw < 0) {
        $priceError = 'Minimum price must be a non-negative number.';
    } else {
        $minPrice = (float) $minPriceRaw;
    }
}
if ($maxPriceRaw !== '') {
    if (!is_numeric($maxPriceRaw) || (float) $maxPriceRaw < 0) {
        $priceError = 'Maximum price must be a non-negative number.';
    } else {
        $maxPrice = (float) $maxPriceRaw;
    }
}
if ($minPrice !== null && $maxPrice !== null && $minPrice > $maxPrice) {
    $priceError = 'Minimum price cannot be greater than maximum price.';
}
if ($priceError !== '') {
    $errors[] = $priceError . ' The price filter was not applied.';
    $minPrice = null;
    $maxPrice = null;
}

$page = ctype_digit($pageRaw) && (int) $pageRaw > 0 ? (int) $pageRaw : 1;
$perPage = ctype_digit($perPageRaw) ? (int) $perPageRaw : 12;
$perPage = max(1, min(60, $perPage));
$offset = ($page - 1) * $perPage;
$categories = [];
$regions = [];
$products = [];
$totalProducts = 0;
$totalPages = 1;
$queryFailed = false;

try {
    $pdo = Database::connect();
} catch (Throwable $error) {
    error_log('Product listing database connection failed: ' . $error->getMessage());
    http_response_code(500);
    $errors[] = 'Products are temporarily unavailable because the database could not be reached.';
    $queryFailed = true;
}

if (!$queryFailed && $storeIdParam !== '') {
    if (!ctype_digit($storeIdParam) || (int) $storeIdParam <= 0) {
        http_response_code(400);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        echo json_encode(['success' => false, 'errors' => ['Invalid shop id.'], 'data' => []], JSON_UNESCAPED_SLASHES);
        exit;
    }

    $storeId = (int) $storeIdParam;
    try {
        $storeStmt = $pdo->prepare(
            "SELECT id, name, description, logo_url, region
             FROM stores
             WHERE id = :id AND status = 'active'
             LIMIT 1"
        );
        $storeStmt->execute(['id' => $storeId]);
        $store = $storeStmt->fetch();
        if (!$store) {
            http_response_code(404);
            header('Content-Type: application/json; charset=utf-8');
            header('Cache-Control: no-store');
            echo json_encode(['success' => false, 'errors' => ['Shop not found.'], 'data' => []], JSON_UNESCAPED_SLASHES);
            exit;
        }

        $summaryStmt = $pdo->prepare(
            "SELECT COUNT(r.id) AS review_count, COALESCE(AVG(r.rating), 0) AS average_rating
             FROM reviews r
             INNER JOIN products p ON p.id = r.product_id
             WHERE p.store_id = :store_id AND p.status = 'active'"
        );
        $summaryStmt->execute(['store_id' => $storeId]);
        $summary = $summaryStmt->fetch();

        $productCountStmt = $pdo->prepare(
            "SELECT COUNT(*) FROM products WHERE store_id = :store_id AND status = 'active'"
        );
        $productCountStmt->execute(['store_id' => $storeId]);
        $productCount = (int) $productCountStmt->fetchColumn();

        $flashSubquery = activeFlashPriceSubquerySql($pdo, 'p');
        $productsStmt = $pdo->prepare("
            SELECT
                p.id, p.name, p.base_price, p.sale_price,
                {$flashSubquery} AS flash_price,
                COALESCE(rv.average_rating, 0) AS rating,
                COALESCE(rv.review_count, 0) AS review_count,
                (SELECT pi.url FROM product_images pi
                 WHERE pi.product_id = p.id
                 ORDER BY pi.sort_order ASC, pi.id ASC
                 LIMIT 1) AS image
            FROM products p
            LEFT JOIN (
                SELECT product_id, COUNT(*) AS review_count, AVG(rating) AS average_rating
                FROM reviews
                GROUP BY product_id
            ) rv ON rv.product_id = p.id
            WHERE p.store_id = :store_id AND p.status = 'active'
            ORDER BY p.created_at DESC, p.id DESC
            LIMIT 100");
        $productsStmt->execute(['store_id' => $storeId]);
        $products = array_map(static fn(array $row): array => [
            'id' => (int) $row['id'],
            'name' => $row['name'],
            'base_price' => (float) $row['base_price'],
            'sale_price' => $row['sale_price'] === null ? null : (float) $row['sale_price'],
            'flash_price' => $row['flash_price'] === null ? null : (float) $row['flash_price'],
            'price' => resolveEffectivePrice((float) $row['base_price'], $row['sale_price'], $row['flash_price']),
            'rating' => (float) $row['rating'],
            'review_count' => (int) $row['review_count'],
            'image' => $row['image'],
        ], $productsStmt->fetchAll());

        $revCols = reviewOptionalColumns($pdo);
        $updatedSql = $revCols['updated_at'] ? 'r.updated_at' : 'NULL AS updated_at';
        $imageSql = $revCols['image_url'] ? 'r.image_url' : 'NULL AS image_url';

        $reviewsStmt = $pdo->prepare("
            SELECT r.id, r.rating, r.comment, {$imageSql}, r.created_at, {$updatedSql}, u.first_name, u.last_name,
                   p.id AS product_id, p.name AS product_name
            FROM reviews r
            INNER JOIN products p ON p.id = r.product_id
            INNER JOIN users u ON u.id = r.user_id
            WHERE p.store_id = :store_id AND p.status = 'active'
            ORDER BY r.created_at DESC, r.id DESC
            LIMIT 30");
        $reviewsStmt->execute(['store_id' => $storeId]);
        $reviews = array_map(static fn(array $row): array => [
            'id' => (int) $row['id'],
            'rating' => (int) $row['rating'],
            'comment' => $row['comment'],
            'image_url' => $row['image_url'] !== null ? (string) $row['image_url'] : null,
            'reviewer' => formatReviewerName($row['first_name'] ?? '', $row['last_name'] ?? ''),
            'created_at' => $row['created_at'],
            'updated_at' => $row['updated_at'] !== null ? (string) $row['updated_at'] : null,
            'product_id' => (int) $row['product_id'],
            'product_name' => $row['product_name'],
        ], $reviewsStmt->fetchAll());

        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        echo json_encode([
            'success' => true,
            'errors' => [],
            'data' => [
                'store' => [
                    'id' => (int) $store['id'],
                    'name' => $store['name'],
                    'description' => $store['description'],
                    'logo_url' => $store['logo_url'],
                    'region' => $store['region'],
                    'rating' => round((float) $summary['average_rating'], 1),
                    'review_count' => (int) $summary['review_count'],
                    'product_count' => $productCount,
                ],
                'products' => $products,
                'reviews' => $reviews,
            ],
        ], JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
        exit;
    } catch (Throwable $error) {
        error_log('Store profile query failed: ' . $error->getMessage());
        http_response_code(500);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        echo json_encode(['success' => false, 'errors' => ['Shop profile is temporarily unavailable.'], 'data' => []], JSON_UNESCAPED_SLASHES);
        exit;
    }
}

if (!$queryFailed && $productIdParam !== '') {
    if (!ctype_digit($productIdParam) || (int) $productIdParam <= 0) {
        http_response_code(400);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        echo json_encode(['success' => false, 'errors' => ['Invalid product id.'], 'data' => []], JSON_UNESCAPED_SLASHES);
        exit;
    }
    $detailId = (int) $productIdParam;
    $detailPriceSql = effectiveProductPriceSql($pdo, 'p');
    $flashSubquery = activeFlashPriceSubquerySql($pdo, 'p');
    try {
        $detailStmt = $pdo->prepare("
            SELECT
                p.id, p.name, p.slug, p.description, p.brand,
                p.base_price, p.sale_price,
                {$flashSubquery} AS flash_price,
                p.created_at,
                p.category_id,
                c.name AS category, c.slug AS category_slug,
                s.id AS store_id, s.name AS store, s.description AS store_description,
                s.logo_url AS store_logo, s.rating AS store_rating, s.region,
                {$detailPriceSql} AS effective_price,
                (SELECT COALESCE(SUM(GREATEST(i.quantity - i.reserved, 0)), 0) FROM inventory i WHERE i.product_id = p.id) AS stock
            FROM products p
            LEFT JOIN categories c ON c.id = p.category_id
            INNER JOIN stores s ON s.id = p.store_id
            WHERE p.id = :id AND p.status = 'active'
            LIMIT 1");
        $detailStmt->execute(['id' => $detailId]);
        $detail = $detailStmt->fetch();

        if (!$detail) {
            http_response_code(404);
            header('Content-Type: application/json; charset=utf-8');
            header('Cache-Control: no-store');
            echo json_encode(['success' => false, 'errors' => ['Product not found.'], 'data' => []], JSON_UNESCAPED_SLASHES);
            exit;
        }

        $imageStmt = $pdo->prepare(
            'SELECT url, alt FROM product_images WHERE product_id = :id ORDER BY sort_order ASC, id ASC'
        );
        $imageStmt->execute(['id' => $detailId]);
        $images = array_map(static fn(array $row): array => [
            'url' => $row['url'],
            'alt' => $row['alt'],
        ], $imageStmt->fetchAll());

        $variantStmt = $pdo->prepare("
            SELECT
                v.id, v.sku, v.size, v.color, v.price_override,
                COALESCE(v.price_override, {$detailPriceSql}) AS price,
                (SELECT COALESCE(SUM(GREATEST(i.quantity - i.reserved, 0)), 0)
                 FROM inventory i WHERE i.product_id = v.product_id AND i.variant_id = v.id) AS stock
            FROM product_variants v
            INNER JOIN products p ON p.id = v.product_id
            WHERE v.product_id = :id AND v.is_active = 1
            ORDER BY v.color ASC, v.size ASC, v.id ASC");
        $variantStmt->execute(['id' => $detailId]);
        $variants = array_map(static fn(array $row): array => [
            'id' => (int) $row['id'],
            'sku' => $row['sku'],
            'size' => $row['size'],
            'color' => $row['color'],
            'price' => (float) $row['price'],
            'has_price_override' => $row['price_override'] !== null,
            'stock' => (int) $row['stock'],
        ], $variantStmt->fetchAll());

        $revCols = reviewOptionalColumns($pdo);
        $updatedSql = $revCols['updated_at'] ? 'r.updated_at' : 'NULL AS updated_at';
        $imageSql = $revCols['image_url'] ? 'r.image_url' : 'NULL AS image_url';

        $reviewStmt = $pdo->prepare("
            SELECT r.id, r.rating, r.comment, {$imageSql}, r.created_at, {$updatedSql}, u.first_name, u.last_name
            FROM reviews r
            INNER JOIN users u ON u.id = r.user_id
            WHERE r.product_id = :id
            ORDER BY r.created_at DESC, r.id DESC
            LIMIT 30");
        $reviewStmt->execute(['id' => $detailId]);
        $reviews = array_map(static fn(array $row): array => [
            'id' => (int) $row['id'],
            'rating' => (int) $row['rating'],
            'comment' => $row['comment'],
            'image_url' => $row['image_url'] !== null ? (string) $row['image_url'] : null,
            'reviewer' => formatReviewerName($row['first_name'] ?? '', $row['last_name'] ?? ''),
            'created_at' => $row['created_at'],
            'updated_at' => $row['updated_at'] !== null ? (string) $row['updated_at'] : null,
        ], $reviewStmt->fetchAll());

        $summaryStmt = $pdo->prepare(
            'SELECT COUNT(*) AS total, COALESCE(AVG(rating), 0) AS average FROM reviews WHERE product_id = :id'
        );
        $summaryStmt->execute(['id' => $detailId]);
        $reviewSummary = $summaryStmt->fetch();

        $soldStmt = $pdo->prepare("
            SELECT COALESCE(SUM(oi.quantity), 0)
            FROM order_items oi
            INNER JOIN orders o ON o.id = oi.order_id
            WHERE oi.product_id = :id AND o.status <> 'cancelled'");
        $soldStmt->execute(['id' => $detailId]);
        $liveSold = (int) $soldStmt->fetchColumn();

        $relatedStmt = $pdo->prepare("
            SELECT
                p.id, p.name, p.base_price, p.sale_price,
                {$flashSubquery} AS flash_price,
                COALESCE(rv.live_rating, 0) AS rating,
                COALESCE(rv.live_review_count, 0) AS review_count,
                {$detailPriceSql} AS price,
                (SELECT pi.url FROM product_images pi WHERE pi.product_id = p.id
                 ORDER BY pi.sort_order ASC, pi.id ASC LIMIT 1) AS image
            FROM products p
            LEFT JOIN (
                SELECT product_id, COUNT(*) AS live_review_count, AVG(rating) AS live_rating
                FROM reviews
                GROUP BY product_id
            ) rv ON rv.product_id = p.id
            WHERE p.status = 'active' AND p.category_id = :category_id AND p.id <> :id
            ORDER BY p.sold_count DESC, p.id ASC
            LIMIT 6");
        $relatedStmt->execute([
            'category_id' => (int) $detail['category_id'],
            'id' => $detailId,
        ]);
        $related = array_map(static fn(array $row): array => [
            'id' => (int) $row['id'],
            'name' => $row['name'],
            'base_price' => (float) $row['base_price'],
            'sale_price' => $row['sale_price'] === null ? null : (float) $row['sale_price'],
            'flash_price' => $row['flash_price'] === null ? null : (float) $row['flash_price'],
            'price' => (float) $row['price'],
            'rating' => (float) $row['rating'],
            'review_count' => (int) $row['review_count'],
            'image' => $row['image'],
        ], $relatedStmt->fetchAll());

        $product = [
            'id' => (int) $detail['id'],
            'name' => $detail['name'],
            'slug' => $detail['slug'],
            'description' => $detail['description'],
            'brand' => $detail['brand'],
            'base_price' => (float) $detail['base_price'],
            'sale_price' => $detail['sale_price'] === null ? null : (float) $detail['sale_price'],
            'flash_price' => $detail['flash_price'] === null ? null : (float) $detail['flash_price'],
            'price' => (float) $detail['effective_price'],
            'rating' => round((float) $reviewSummary['average'], 1),
            'review_count' => (int) $reviewSummary['total'],
            'sold_count' => $liveSold,
            'category' => $detail['category'],
            'category_slug' => $detail['category_slug'],
            'store' => $detail['store'],
            'region' => $detail['region'],
            'image' => $images[0]['url'] ?? null,
            'images' => $images,
            'variants' => $variants,
            'stock' => (int) $detail['stock'],
            'store_info' => [
                'id' => (int) $detail['store_id'],
                'name' => $detail['store'],
                'description' => $detail['store_description'],
                'logo_url' => $detail['store_logo'],
                'region' => $detail['region'],
                'rating' => (float) $detail['store_rating'],
            ],
            'reviews' => $reviews,
            'review_summary' => [
                'count' => (int) $reviewSummary['total'],
                'average' => round((float) $reviewSummary['average'], 1),
            ],
            'created_at' => $detail['created_at'],
        ];

        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        echo json_encode([
            'success' => true,
            'errors' => [],
            'categories' => [],
            'regions' => [],
            'data' => [$product],
            'related' => $related,
            'pagination' => [
                'page' => 1,
                'per_page' => 1,
                'total_products' => 1,
                'total_pages' => 1,
            ],
        ], JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
        exit;
    } catch (Throwable $error) {
        error_log('Product detail query failed: ' . $error->getMessage());
        http_response_code(500);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        echo json_encode(['success' => false, 'errors' => ['Product details could not be loaded.'], 'data' => []], JSON_UNESCAPED_SLASHES);
        exit;
    }
}

if (!$queryFailed) {
    try {
        $categories = $pdo->query(
            'SELECT id, name, slug FROM categories WHERE is_active = 1 ORDER BY sort_order ASC, name ASC'
        )->fetchAll();
        $categories = array_map(static fn(array $row): array => [
            'id' => (int) $row['id'],
            'name' => $row['name'],
            'slug' => $row['slug'],
        ], $categories);
    } catch (Throwable $error) {
        error_log('Product listing category query failed: ' . $error->getMessage());
        $errors[] = 'Categories could not be loaded. Please try again later.';
    }

    try {
        $regions = $pdo->query(
            "SELECT DISTINCT region FROM stores WHERE status = 'active' AND region IS NOT NULL AND region <> '' ORDER BY region ASC"
        )->fetchAll(PDO::FETCH_COLUMN);
    } catch (Throwable $error) {
        error_log('Product listing region query failed: ' . $error->getMessage());
    }

    $validCategorySlugs = array_column($categories, 'slug');
    if ($category !== '' && !in_array($category, $validCategorySlugs, true) && !ctype_digit($category)) {
        $errors[] = 'Invalid category selected. The category filter was not applied.';
        $category = '';
    }

    $where = ["p.status = 'active'"];
    $params = [];

    if ($keyword !== '') {
        $where[] = '(p.name LIKE :name OR p.description LIKE :description OR p.brand LIKE :brand OR s.name LIKE :store OR c.name LIKE :category_name)';
        $term = '%' . $keyword . '%';
        $params += [
            'name' => $term,
            'description' => $term,
            'brand' => $term,
            'store' => $term,
            'category_name' => $term,
        ];
    }
    if ($regionInput !== '') {
        $where[] = 's.region = :region';
        $params['region'] = $regionInput;
    }
    $excludedRegions = array_slice(
        array_values(array_unique(array_filter(array_map('trim', explode(',', $excludeRegionsRaw))))),
        0,
        10
    );
    if ($excludedRegions !== []) {
        $excludedPlaceholders = [];
        foreach ($excludedRegions as $index => $excludedRegion) {
            $parameter = 'excluded_region_' . $index;
            $excludedPlaceholders[] = ':' . $parameter;
            $params[$parameter] = mb_strtolower($excludedRegion);
        }
        $where[] = "COALESCE(LOWER(TRIM(s.region)), '') NOT IN (" . implode(', ', $excludedPlaceholders) . ')';
    }
    if ($category !== '') {
        if (ctype_digit($category)) {
            $where[] = 'p.category_id = :category_id';
            $params['category_id'] = (int) $category;
        } else {
            $where[] = 'c.slug = :category_slug';
            $params['category_slug'] = $category;
        }
    }
    if ($featuredOnly) {
        $where[] = 'p.is_featured = 1';
    }

    $effectivePriceSql = effectiveProductPriceSql($pdo, 'p');
    $flashSubquery = activeFlashPriceSubquerySql($pdo, 'p');
    if ($minPrice !== null) {
        $where[] = $effectivePriceSql . ' >= :min_price';
        $params['min_price'] = $minPrice;
    }
    if ($maxPrice !== null) {
        $where[] = $effectivePriceSql . ' <= :max_price';
        $params['max_price'] = $maxPrice;
    }

    $stockSql = '(SELECT COALESCE(SUM(GREATEST(i.quantity - i.reserved, 0)), 0) FROM inventory i WHERE i.product_id = p.id)';
    if ($availability === 'in_stock') {
        $where[] = $stockSql . ' > 0';
    } elseif ($availability === 'out_of_stock') {
        $where[] = $stockSql . ' <= 0';
    }

    $fromSql = "
        FROM products p
        LEFT JOIN categories c ON c.id = p.category_id
        INNER JOIN stores s ON s.id = p.store_id
        LEFT JOIN (
            SELECT product_id, COUNT(*) AS live_review_count, AVG(rating) AS live_rating
            FROM reviews
            GROUP BY product_id
        ) rv ON rv.product_id = p.id
        LEFT JOIN (
            SELECT oi.product_id, SUM(oi.quantity) AS live_sold
            FROM order_items oi
            INNER JOIN orders o ON o.id = oi.order_id
            WHERE o.status <> 'cancelled'
            GROUP BY oi.product_id
        ) sold ON sold.product_id = p.id";
    $whereSql = implode(' AND ', $where);

    try {
        $countStmt = $pdo->prepare('SELECT COUNT(*) AS total ' . $fromSql . ' WHERE ' . $whereSql);
        $countStmt->execute($params);
        $totalProducts = (int) ($countStmt->fetch()['total'] ?? 0);
        $totalPages = max(1, (int) ceil($totalProducts / $perPage));

        if ($page > $totalPages) {
            $page = $totalPages;
            $offset = ($page - 1) * $perPage;
        }

        $sql = "
            SELECT
                p.id,
                p.name,
                p.slug,
                p.description,
                p.brand,
                p.base_price,
                p.sale_price,
                {$flashSubquery} AS flash_price,
                p.status,
                p.is_featured,
                COALESCE(rv.live_rating, 0) AS rating,
                COALESCE(rv.live_review_count, 0) AS review_count,
                COALESCE(sold.live_sold, 0) AS sold_count,
                p.created_at,
                c.name AS category,
                c.slug AS category_slug,
                s.name AS store,
                s.region,
                {$effectivePriceSql} AS effective_price,
                (
                    SELECT pi.url
                    FROM product_images pi
                    WHERE pi.product_id = p.id
                    ORDER BY pi.sort_order ASC, pi.id ASC
                    LIMIT 1
                ) AS image,
                {$stockSql} AS stock
            {$fromSql}
            WHERE {$whereSql}
            ORDER BY {$allowedSorts[$sort]}
            LIMIT :limit OFFSET :offset";
        $stmt = $pdo->prepare($sql);
        foreach ($params as $key => $value) {
            $stmt->bindValue(':' . $key, $value, is_int($value) ? PDO::PARAM_INT : PDO::PARAM_STR);
        }
        $stmt->bindValue(':limit', $perPage, PDO::PARAM_INT);
        $stmt->bindValue(':offset', $offset, PDO::PARAM_INT);
        $stmt->execute();
        $products = array_map(static function (array $row): array {
            return [
                'id' => (int) $row['id'],
                'name' => $row['name'],
                'slug' => $row['slug'],
                'description' => $row['description'],
                'brand' => $row['brand'],
                'base_price' => (float) $row['base_price'],
                'sale_price' => $row['sale_price'] === null ? null : (float) $row['sale_price'],
                'flash_price' => $row['flash_price'] === null ? null : (float) $row['flash_price'],
                'price' => (float) $row['effective_price'],
                'is_featured' => (bool) $row['is_featured'],
                'rating' => round((float) $row['rating'], 1),
                'review_count' => (int) $row['review_count'],
                'sold_count' => (int) $row['sold_count'],
                'category' => $row['category'],
                'category_slug' => $row['category_slug'],
                'store' => $row['store'],
                'region' => $row['region'],
                'image' => $row['image'],
                'stock' => (int) $row['stock'],
                'created_at' => $row['created_at'],
            ];
        }, $stmt->fetchAll());
    } catch (Throwable $error) {
        error_log('Product listing query failed: ' . $error->getMessage());
        http_response_code(500);
        $errors[] = 'Products could not be loaded. Check the database schema and try again later.';
        $products = [];
        $totalProducts = 0;
        $totalPages = 1;
    }
}

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
echo json_encode([
    'success' => !$queryFailed,
    'errors' => $errors,
    'categories' => $categories,
    'regions' => $regions,
    'data' => $products,
    'pagination' => [
        'page' => $page,
        'per_page' => $perPage,
        'total_products' => $totalProducts,
        'total_pages' => $totalPages,
    ],
], JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
