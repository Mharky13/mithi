<?php

declare(strict_types=1);

class DeliveryFeeCalculator
{
    private PDO $pdo;

    private const SAME_PROVINCE_FEE = 50.00;
    private const SAME_REGION_FEE = 70.00;
    private const DIFFERENT_REGION_FEE = 120.00;
    private const DEFAULT_FEE = 50.00;

    private const EXTRA_ITEM_FEE = 10.00;
    private const INSURANCE_THRESHOLD = 1000.00;
    private const INSURANCE_RATE = 0.01;

    public function __construct(PDO $pdo)
    {
        $this->pdo = $pdo;
    }

    // Retrieve active shipping rates

    public function getShippingRates(): array
    {
        $stmt = $this->pdo->query(
            "SELECT
                id,
                region,
                method,
                base_fee,
                free_over,
                eta_min_days,
                eta_max_days
             FROM shipping_rates
             WHERE is_active = 1
             ORDER BY id ASC"
        );

        $rates = [];

        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $key = $this->normalizeLocation($row['region']);

            // Preserve the first configured rate for each region
            if (isset($rates[$key])) {
                continue;
            }

            $rates[$key] = [
                'id' => (int) $row['id'],
                'region' => $row['region'],
                'method' => $row['method'],
                'base_fee' => (float) $row['base_fee'],
                'free_over' => $row['free_over'] !== null
                    ? (float) $row['free_over']
                    : null,
                'eta_min_days' => (int) $row['eta_min_days'],
                'eta_max_days' => (int) $row['eta_max_days']
            ];
        }

        return $rates;
    }

    // Retrieve the seller's actual pickup address

    public function getSellerPickupAddress(int $storeId): array
    {
        if ($storeId <= 0) {
            throw new RuntimeException(
                'Invalid store ID.',
                422
            );
        }

        $stmt = $this->pdo->prepare(
            "SELECT
                s.id AS store_id,
                s.name AS store_name,
                s.owner_id,
                s.region AS store_region,
                a.id AS address_id,
                a.first_name,
                a.last_name,
                a.phone,
                a.region,
                a.province,
                a.city,
                a.barangay,
                a.postal_code,
                a.street,
                a.house_no,
                a.subdivision,
                a.landmark
             FROM stores s
             LEFT JOIN addresses a
                ON a.user_id = s.owner_id
                AND a.label = 'Seller Pickup'
             WHERE s.id = :store_id
             ORDER BY a.id DESC
             LIMIT 1"
        );

        $stmt->execute([
            'store_id' => $storeId
        ]);

        $address = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$address) {
            throw new RuntimeException(
                'Store not found.',
                404
            );
        }

        if (
            empty($address['address_id']) ||
            empty(trim((string) $address['province'])) ||
            empty(trim((string) $address['region']))
        ) {
            throw new RuntimeException(
                'Seller pickup address is incomplete.',
                422
            );
        }

        $address['store_id'] = (int) $address['store_id'];
        $address['owner_id'] = (int) $address['owner_id'];
        $address['address_id'] = (int) $address['address_id'];

        $address['formatted_address'] =
            $this->formatAddress($address);

        return $address;
    }

    // Normalize geographic location names

    private function normalizeLocation(?string $location): string
    {
        $location = strtolower(trim($location ?? ''));

        $location = preg_replace(
            '/\s+/',
            ' ',
            $location
        ) ?? '';

        return match ($location) {
            'region iii',
            'region 3',
            'region iii (central luzon)',
            'region 3 (central luzon)' => 'central luzon',

            'national capital region',
            'metro manila',
            'ncr (national capital region)' => 'ncr',

            'region iv-a',
            'region 4a',
            'region iv-a (calabarzon)' => 'calabarzon',

            'region vii',
            'region 7',
            'region vii (central visayas)' => 'central visayas',

            'region xi',
            'region 11',
            'davao region' => 'davao',

            default => $location
        };
    }

    // Format a complete address

    private function formatAddress(array $address): string
    {
        $parts = [
            $address['house_no'] ?? '',
            $address['street'] ?? '',
            $address['subdivision'] ?? '',
            $address['barangay'] ?? '',
            $address['city'] ?? '',
            $address['province'] ?? '',
            $address['region'] ?? '',
            $address['postal_code'] ?? ''
        ];

        $parts = array_map(
            static fn($part) => trim((string) $part),
            $parts
        );

        $parts = array_filter(
            $parts,
            static fn($part) => $part !== ''
        );

        return implode(', ', $parts);
    }

    // Determine the shipping category

    public function determineShippingCategory(
        array $origin,
        array $destination
    ): string {
        $originProvince = $this->normalizeLocation(
            $origin['province'] ?? ''
        );

        $destinationProvince = $this->normalizeLocation(
            $destination['province'] ?? ''
        );

        $originRegion = $this->normalizeLocation(
            $origin['region'] ?? ''
        );

        $destinationRegion = $this->normalizeLocation(
            $destination['region'] ?? ''
        );

        if (
            $originProvince === '' ||
            $destinationProvince === '' ||
            $originRegion === '' ||
            $destinationRegion === ''
        ) {
            return 'default';
        }

        if (
            $originProvince === $destinationProvince &&
            $originRegion === $destinationRegion
        ) {
            return 'same_province';
        }

        if ($originRegion === $destinationRegion) {
            return 'same_region';
        }

        return 'different_region';
    }

    // Resolve the configured shipping rate

    private function resolveShippingRate(
        string $category,
        array $rates
    ): array {
        switch ($category) {

            case 'same_province':
                $rateKey = 'zambales';
                $fallbackFee = self::SAME_PROVINCE_FEE;
                $etaMin = 1;
                $etaMax = 3;
                break;

            case 'same_region':
                $rateKey = 'bataan';
                $fallbackFee = self::SAME_REGION_FEE;
                $etaMin = 2;
                $etaMax = 4;
                break;

            case 'different_region':
                $rateKey = 'ncr';
                $fallbackFee = self::DIFFERENT_REGION_FEE;
                $etaMin = 3;
                $etaMax = 6;
                break;

            default:
                $rateKey = 'default';
                $fallbackFee = self::DEFAULT_FEE;
                $etaMin = 3;
                $etaMax = 7;
                break;
        }

        $configuredRate = $rates[$rateKey] ?? null;

        if ($configuredRate !== null) {

            if (
                !is_finite($configuredRate['base_fee']) ||
                $configuredRate['base_fee'] < 0 ||
                $configuredRate['eta_min_days'] < 0 ||
                $configuredRate['eta_max_days'] <
                    $configuredRate['eta_min_days']
            ) {
                throw new RuntimeException(
                    'Invalid shipping rate configuration.',
                    500
                );
            }

            return [
                'rate_id' => $configuredRate['id'],
                'rate_key' => $rateKey,
                'method' => $configuredRate['method'],
                'base_fee' => $configuredRate['base_fee'],
                'free_over' => $configuredRate['free_over'],
                'eta_min_days' =>
                    $configuredRate['eta_min_days'],
                'eta_max_days' =>
                    $configuredRate['eta_max_days'],
                'source' => 'database'
            ];
        }

        return [
            'rate_id' => null,
            'rate_key' => $rateKey,
            'method' => 'Standard',
            'base_fee' => $fallbackFee,
            'free_over' => null,
            'eta_min_days' => $etaMin,
            'eta_max_days' => $etaMax,
            'source' => 'fallback'
        ];
    }

    // Convert a monetary amount into integer centavos

    private function toCentavos(float $amount): int
    {
        if (
            !is_finite($amount) ||
            $amount < 0 ||
            $amount > 9999999999.99
        ) {
            throw new RuntimeException(
                'Invalid monetary amount.',
                422
            );
        }

        return (int) round(
            $amount * 100,
            0,
            PHP_ROUND_HALF_UP
        );
    }

    // Convert centavos back into pesos

    private function toPesos(int $centavos): float
    {
        return $centavos / 100;
    }

    // Calculate a single seller shipment

    public function calculateShipment(
        int $storeId,
        float $subtotal,
        int $quantity,
        array $destination
    ): array {
        if ($quantity <= 0) {
            throw new RuntimeException(
                'Item quantity must be greater than zero.',
                422
            );
        }

        $subtotalCentavos = $this->toCentavos($subtotal);

        if (
            empty(trim((string) ($destination['region'] ?? ''))) ||
            empty(trim((string) ($destination['province'] ?? '')))
        ) {
            throw new RuntimeException(
                'Destination region and province are required.',
                422
            );
        }

        $origin = $this->getSellerPickupAddress($storeId);

        $category = $this->determineShippingCategory(
            $origin,
            $destination
        );

        $rates = $this->getShippingRates();

        $rate = $this->resolveShippingRate(
            $category,
            $rates
        );

        // Calculate base fee in centavos

        $baseCentavos = $this->toCentavos(
            $rate['base_fee']
        );

        // Charge for every additional item

        $extraItems = max(0, $quantity - 1);

        $extraCentavos =
            $extraItems *
            $this->toCentavos(self::EXTRA_ITEM_FEE);

        // Insurance applies only to the amount
        // exceeding the insurance threshold

        $thresholdCentavos = $this->toCentavos(
            self::INSURANCE_THRESHOLD
        );

        $insuredCentavos = max(
            0,
            $subtotalCentavos - $thresholdCentavos
        );

        $insuranceCentavos = (int) round(
            $insuredCentavos * self::INSURANCE_RATE,
            0,
            PHP_ROUND_HALF_UP
        );

        // Preserve existing checkout behavior.
        // free_over is returned but not applied.

        $totalCentavos =
            $baseCentavos +
            $extraCentavos +
            $insuranceCentavos;

        return [
            'store_id' => $storeId,
            'store_name' => $origin['store_name'],
            'shipping_category' => $category,
            'shipping_method' => $rate['method'],
            'rate_id' => $rate['rate_id'],
            'rate_source' => $rate['source'],
            'rate_key' => $rate['rate_key'],

            'origin' => [
                'region' => $origin['region'],
                'province' => $origin['province'],
                'city' => $origin['city'],
                'barangay' => $origin['barangay'],
                'formatted_address' =>
                    $origin['formatted_address']
            ],

            'destination' => [
                'region' => $destination['region'],
                'province' => $destination['province'],
                'city' => $destination['city'] ?? '',
                'barangay' => $destination['barangay'] ?? ''
            ],

            'subtotal' => $this->toPesos(
                $subtotalCentavos
            ),

            'quantity' => $quantity,
            'extra_items' => $extraItems,

            'base_fee' => $this->toPesos(
                $baseCentavos
            ),

            'extra_item_fee' => $this->toPesos(
                $extraCentavos
            ),

            'insurance_fee' => $this->toPesos(
                $insuranceCentavos
            ),

            'shipping_fee' => $this->toPesos(
                $totalCentavos
            ),

            'free_over' => $rate['free_over'],
            'eta_min_days' => $rate['eta_min_days'],
            'eta_max_days' => $rate['eta_max_days']
        ];
    }

    // Calculate multiple seller shipments

    public function calculateMultiSeller(
        array $items,
        array $destination
    ): array {
        if (empty($items)) {
            throw new RuntimeException(
                'No items provided for shipping calculation.',
                422
            );
        }

        $groupedItems = [];

        foreach ($items as $item) {

            if (!is_array($item)) {
                throw new RuntimeException(
                    'Invalid item information.',
                    422
                );
            }

            $storeId = filter_var(
                $item['store_id'] ?? null,
                FILTER_VALIDATE_INT
            );

            $quantity = filter_var(
                $item['quantity'] ?? null,
                FILTER_VALIDATE_INT
            );

            $unitPrice = $item['unit_price'] ?? null;

            if (
                $storeId === false ||
                $storeId <= 0 ||
                $quantity === false ||
                $quantity <= 0 ||
                !is_numeric($unitPrice)
            ) {
                throw new RuntimeException(
                    'Invalid item information.',
                    422
                );
            }

            $priceCentavos = $this->toCentavos(
                (float) $unitPrice
            );

            if (!isset($groupedItems[$storeId])) {
                $groupedItems[$storeId] = [
                    'store_id' => $storeId,
                    'subtotal_centavos' => 0,
                    'quantity' => 0
                ];
            }

            $groupedItems[$storeId]['subtotal_centavos'] +=
                $priceCentavos * $quantity;

            $groupedItems[$storeId]['quantity'] +=
                $quantity;
        }

        $shipments = [];

        $totalSubtotalCentavos = 0;
        $totalShippingCentavos = 0;
        $totalQuantity = 0;

        $etaMin = null;
        $etaMax = 0;

        foreach ($groupedItems as $group) {

            $shipment = $this->calculateShipment(
                $group['store_id'],
                $this->toPesos(
                    $group['subtotal_centavos']
                ),
                $group['quantity'],
                $destination
            );

            $shipments[] = $shipment;

            $totalSubtotalCentavos +=
                $group['subtotal_centavos'];

            $totalShippingCentavos +=
                $this->toCentavos(
                    $shipment['shipping_fee']
                );

            $totalQuantity += $group['quantity'];

            $etaMin = $etaMin === null
                ? $shipment['eta_min_days']
                : min(
                    $etaMin,
                    $shipment['eta_min_days']
                );

            $etaMax = max(
                $etaMax,
                $shipment['eta_max_days']
            );
        }

        return [
            'shipment_count' => count($shipments),
            'total_quantity' => $totalQuantity,

            'subtotal' => $this->toPesos(
                $totalSubtotalCentavos
            ),

            'shipping_fee' => $this->toPesos(
                $totalShippingCentavos
            ),

            'total' => $this->toPesos(
                $totalSubtotalCentavos +
                $totalShippingCentavos
            ),

            'eta_min_days' => $etaMin,
            'eta_max_days' => $etaMax,

            'shipments' => $shipments
        ];
    }
}
