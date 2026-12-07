<?php

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('CLI execution only.');
}

require_once __DIR__ .
    '/../backend-php/Logistics/DeliveryFeeCalculator.php';

function checkResult(
    bool $condition,
    string $message
): void {
    if (!$condition) {
        throw new LogicException(
            $message . ' failed.'
        );
    }

    echo "[PASS] $message\n";
}

function moneyEquals(
    float $actual,
    float $expected
): bool {
    return abs($actual - $expected) < 0.00001;
}

function expectError(
    callable $callback,
    int $expectedCode,
    string $message
): void {
    try {
        $callback();

        throw new LogicException(
            $message . ' was incorrectly accepted.'
        );

    } catch (RuntimeException $e) {

        if ($e->getCode() !== $expectedCode) {
            throw $e;
        }

        echo "[PASS] $message rejected ";
        echo "($expectedCode).\n";
    }
}

try {

    // Connect directly to the local database

    $pdo = new PDO(
        'mysql:host=127.0.0.1;port=3306;' .
        'dbname=mithi_dev;charset=utf8mb4',
        'root',
        '',
        [
            PDO::ATTR_ERRMODE =>
                PDO::ERRMODE_EXCEPTION,

            PDO::ATTR_DEFAULT_FETCH_MODE =>
                PDO::FETCH_ASSOC
        ]
    );

    $database = $pdo->query(
        "SELECT DATABASE()"
    )->fetchColumn();

    if ($database !== 'mithi_dev') {
        throw new RuntimeException(
            'Unsafe database connection.'
        );
    }

    $calculator = new DeliveryFeeCalculator($pdo);

    echo "========================================\n";
    echo " DELIVERY FEE CALCULATOR TESTS\n";
    echo "========================================\n\n";

    checkResult(
        $database === 'mithi_dev',
        'Connected to local development database'
    );

    checkResult(
        $calculator instanceof DeliveryFeeCalculator,
        'DeliveryFeeCalculator initialized'
    );

    // =====================================
    // SHIPPING RATE TESTS
    // =====================================

    echo "\nSHIPPING RATE TESTS\n";
    echo "----------------------------------------\n";

    $rates = $calculator->getShippingRates();

    checkResult(
        count($rates) > 0,
        'Active shipping rates retrieved'
    );

    $expectedRates = [
        'zambales' => 50.00,
        'bataan' => 70.00,
        'ncr' => 120.00,
        'default' => 50.00
    ];

    foreach ($expectedRates as $key => $expected) {

        checkResult(
            isset($rates[$key]),
            "Configured rate exists: $key"
        );

        checkResult(
            moneyEquals(
                $rates[$key]['base_fee'],
                $expected
            ),
            "Expected base fee verified: $key"
        );
    }

    // =====================================
    // SELLER PICKUP ADDRESS TESTS
    // =====================================

    echo "\nSELLER PICKUP ADDRESS TESTS\n";
    echo "----------------------------------------\n";

    $seller1 = $calculator->getSellerPickupAddress(1);
    $seller2 = $calculator->getSellerPickupAddress(2);

    checkResult(
        strcasecmp(
            $seller1['province'],
            'Zambales'
        ) === 0,
        'Seller 1 pickup province is Zambales'
    );

    checkResult(
        strcasecmp(
            $seller2['province'],
            'Pampanga'
        ) === 0,
        'Seller 2 pickup province is Pampanga'
    );

    checkResult(
        !empty($seller1['formatted_address']),
        'Seller 1 formatted address generated'
    );

    checkResult(
        !empty($seller2['formatted_address']),
        'Seller 2 formatted address generated'
    );

    expectError(
        fn() => $calculator->getSellerPickupAddress(999999),
        404,
        'Nonexistent store'
    );

    expectError(
        fn() => $calculator->getSellerPickupAddress(0),
        422,
        'Invalid store ID'
    );

    // =====================================
    // DESTINATION TEST DATA
    // =====================================

    $zambales = [
        'region' => 'Central Luzon',
        'province' => 'Zambales',
        'city' => 'Olongapo',
        'barangay' => 'East Bajac-Bajac'
    ];

    $pampanga = [
        'region' => 'Central Luzon',
        'province' => 'Pampanga',
        'city' => 'Angeles'
    ];

    $manila = [
        'region' => 'NCR',
        'province' => 'Metro Manila',
        'city' => 'Manila'
    ];

    // =====================================
    // SHIPPING CATEGORY TESTS
    // =====================================

    echo "\nSHIPPING CATEGORY TESTS\n";
    echo "----------------------------------------\n";

    checkResult(
        $calculator->determineShippingCategory(
            $seller1,
            $zambales
        ) === 'same_province',
        'Same province correctly identified'
    );

    checkResult(
        $calculator->determineShippingCategory(
            $seller1,
            $pampanga
        ) === 'same_region',
        'Same region correctly identified'
    );

    checkResult(
        $calculator->determineShippingCategory(
            $seller1,
            $manila
        ) === 'different_region',
        'Different region correctly identified'
    );

    checkResult(
        $calculator->determineShippingCategory(
            $seller1,
            []
        ) === 'default',
        'Missing location classified as default'
    );

    checkResult(
        $calculator->determineShippingCategory(
            $seller1,
            [
                'region' => ' Region III ',
                'province' => ' ZAMBALES '
            ]
        ) === 'same_province',
        'Geographic normalization successful'
    );

    // =====================================
    // INDIVIDUAL SHIPMENT TESTS
    // =====================================

    echo "\nINDIVIDUAL SHIPMENT TESTS\n";
    echo "----------------------------------------\n";

    $cases = [
        [
            'name' => 'Same province base fee',
            'store' => 1,
            'subtotal' => 350.00,
            'quantity' => 1,
            'destination' => $zambales,
            'expected' => 50.00
        ],
        [
            'name' => 'Same region base fee',
            'store' => 2,
            'subtotal' => 599.99,
            'quantity' => 1,
            'destination' => $zambales,
            'expected' => 70.00
        ],
        [
            'name' => 'Different region base fee',
            'store' => 1,
            'subtotal' => 350.00,
            'quantity' => 1,
            'destination' => $manila,
            'expected' => 120.00
        ],
        [
            'name' => 'Additional item charge',
            'store' => 1,
            'subtotal' => 901.00,
            'quantity' => 2,
            'destination' => $zambales,
            'expected' => 60.00
        ],
        [
            'name' => 'Multiple additional items',
            'store' => 1,
            'subtotal' => 900.00,
            'quantity' => 4,
            'destination' => $zambales,
            'expected' => 80.00
        ],
        [
            'name' => 'Insurance below threshold',
            'store' => 1,
            'subtotal' => 999.99,
            'quantity' => 1,
            'destination' => $zambales,
            'expected' => 50.00
        ],
        [
            'name' => 'Insurance at threshold',
            'store' => 1,
            'subtotal' => 1000.00,
            'quantity' => 1,
            'destination' => $zambales,
            'expected' => 50.00
        ],
        [
            'name' => 'Insurance above threshold',
            'store' => 1,
            'subtotal' => 1500.00,
            'quantity' => 1,
            'destination' => $zambales,
            'expected' => 55.00
        ],
        [
            'name' => 'Insurance centavo precision',
            'store' => 1,
            'subtotal' => 1500.99,
            'quantity' => 1,
            'destination' => $zambales,
            'expected' => 55.01
        ],
        [
            'name' => 'Insurance half-centavo rounding',
            'store' => 1,
            'subtotal' => 1000.50,
            'quantity' => 1,
            'destination' => $zambales,
            'expected' => 50.01
        ],
        [
            'name' => 'Combined additional items and insurance',
            'store' => 1,
            'subtotal' => 1500.00,
            'quantity' => 3,
            'destination' => $zambales,
            'expected' => 75.00
        ]
    ];

    foreach ($cases as $case) {

        $result = $calculator->calculateShipment(
            $case['store'],
            $case['subtotal'],
            $case['quantity'],
            $case['destination']
        );

        checkResult(
            moneyEquals(
                $result['shipping_fee'],
                $case['expected']
            ),
            $case['name'] . ': PHP ' .
                number_format(
                    $result['shipping_fee'],
                    2
                )
        );
    }

    // =====================================
    // MULTI-SELLER SHIPPING TESTS
    // =====================================

    echo "\nMULTI-SELLER SHIPPING TESTS\n";
    echo "----------------------------------------\n";

    $items = [
        [
            'store_id' => 1,
            'unit_price' => 450.50,
            'quantity' => 2
        ],
        [
            'store_id' => 2,
            'unit_price' => 599.99,
            'quantity' => 1
        ]
    ];

    $result = $calculator->calculateMultiSeller(
        $items,
        $zambales
    );

    checkResult(
        $result['shipment_count'] === 2,
        'Two independent seller shipments generated'
    );

    checkResult(
        $result['total_quantity'] === 3,
        'Total item quantity preserved'
    );

    checkResult(
        moneyEquals(
            $result['subtotal'],
            1500.99
        ),
        'Subtotal centavo precision preserved'
    );

    checkResult(
        moneyEquals(
            $result['shipments'][0]['shipping_fee'],
            60.00
        ),
        'Seller 1 shipping fee is PHP 60.00'
    );

    checkResult(
        moneyEquals(
            $result['shipments'][1]['shipping_fee'],
            70.00
        ),
        'Seller 2 shipping fee is PHP 70.00'
    );

    checkResult(
        moneyEquals(
            $result['shipping_fee'],
            130.00
        ),
        'Combined shipping fee is PHP 130.00'
    );

    checkResult(
        moneyEquals(
            $result['total'],
            1630.99
        ),
        'Corrected order total is PHP 1,630.99'
    );

    checkResult(
        $result['eta_min_days'] <=
            $result['eta_max_days'],
        'Estimated delivery range is valid'
    );

    // Test grouping multiple products from one seller

    $sameSeller = $calculator->calculateMultiSeller(
        [
            [
                'store_id' => 1,
                'unit_price' => 350.00,
                'quantity' => 1
            ],
            [
                'store_id' => 1,
                'unit_price' => 450.50,
                'quantity' => 1
            ]
        ],
        $zambales
    );

    checkResult(
        $sameSeller['shipment_count'] === 1,
        'Products from same seller grouped together'
    );

    checkResult(
        moneyEquals(
            $sameSeller['subtotal'],
            800.50
        ),
        'Grouped subtotal is correct'
    );

    checkResult(
        moneyEquals(
            $sameSeller['shipping_fee'],
            60.00
        ),
        'Grouped shipping fee is correct'
    );

    // =====================================
    // INVALID INPUT TESTS
    // =====================================

    echo "\nINVALID INPUT TESTS\n";
    echo "----------------------------------------\n";

    expectError(
        fn() => $calculator->calculateShipment(
            1,
            -100.00,
            1,
            $zambales
        ),
        422,
        'Negative subtotal'
    );

    expectError(
        fn() => $calculator->calculateShipment(
            1,
            100.00,
            0,
            $zambales
        ),
        422,
        'Zero quantity'
    );

    expectError(
        fn() => $calculator->calculateShipment(
            1,
            100.00,
            -1,
            $zambales
        ),
        422,
        'Negative quantity'
    );

    expectError(
        fn() => $calculator->calculateShipment(
            1,
            100.00,
            1,
            []
        ),
        422,
        'Missing destination'
    );

    expectError(
        fn() => $calculator->calculateMultiSeller(
            [],
            $zambales
        ),
        422,
        'Empty item list'
    );

    expectError(
        fn() => $calculator->calculateMultiSeller(
            [
                [
                    'store_id' => 1,
                    'unit_price' => -100.00,
                    'quantity' => 1
                ]
            ],
            $zambales
        ),
        422,
        'Negative product price'
    );

    expectError(
        fn() => $calculator->calculateMultiSeller(
            [
                [
                    'store_id' => 1,
                    'unit_price' => 100.00,
                    'quantity' => 1.5
                ]
            ],
            $zambales
        ),
        422,
        'Fractional item quantity'
    );

    expectError(
        fn() => $calculator->calculateMultiSeller(
            [
                [
                    'store_id' => 1,
                    'unit_price' => 'invalid',
                    'quantity' => 1
                ]
            ],
            $zambales
        ),
        422,
        'Nonnumeric product price'
    );

    // =====================================
    // FINAL CALCULATION SUMMARY
    // =====================================

    echo "\nFINAL MULTI-SELLER SUMMARY\n";
    echo "----------------------------------------\n";

    foreach ($result['shipments'] as $shipment) {

        echo "Store: " . $shipment['store_name'] . "\n";

        echo "Origin: " .
            $shipment['origin']['province'] . "\n";

        echo "Category: " .
            $shipment['shipping_category'] . "\n";

        echo "Subtotal: PHP " .
            number_format(
                $shipment['subtotal'],
                2
            ) . "\n";

        echo "Shipping: PHP " .
            number_format(
                $shipment['shipping_fee'],
                2
            ) . "\n\n";
    }

    echo "Total subtotal: PHP " .
        number_format($result['subtotal'], 2) . "\n";

    echo "Total shipping: PHP " .
        number_format($result['shipping_fee'], 2) . "\n";

    echo "Order total: PHP " .
        number_format($result['total'], 2) . "\n";

    echo "\n========================================\n";
    echo " ALL DELIVERY FEE TESTS PASSED\n";
    echo "========================================\n";

} catch (Throwable $e) {

    echo "\n[FAIL] " . $e->getMessage() . "\n";

    exit(1);
}
