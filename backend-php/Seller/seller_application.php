<?php
declare(strict_types=1);
require_once __DIR__ . '/../database.php';
require_once __DIR__ . '/../Auth.php';

final class SellerApplicationApiException extends RuntimeException
{
    public function __construct(
        public readonly int $httpStatus,
        string $message,
        public readonly array $details = []
    ) {
        parent::__construct($message);
    }
}

final class SellerApplicationStatus
{
    public const DEFERRED = 'Deferred';
    public const PENDING = 'Pending';
    public const REVISION_REQUESTED = 'Revision Requested';
    public const APPROVED = 'Approved';
    public const REJECTED = 'Rejected';
    public const TRIAL_EXPIRED = 'Trial Expired';
}

final class SellerApplicationRepository
{
    private const TRIAL_DAYS = 3;

    public function __construct(private PDO $database)
    {
    }

    private function tableExists(string $table): bool
    {
        try {
            $stmt = $this->database->prepare('SHOW TABLES LIKE :table_name');
            $stmt->execute(['table_name' => $table]);
            return $stmt->fetchColumn() !== false;
        } catch (Throwable) {
            return false;
        }
    }

    private function rawColumns(string $table = 'SELLER_APPLICATIONS'): array
    {
        if (!$this->tableExists($table)) {
            return [];
        }
        try {
            $stmt = $this->database->query("SHOW COLUMNS FROM `{$table}`");
            if ($stmt === false) {
                return [];
            }
            return array_map('strval', $stmt->fetchAll(PDO::FETCH_COLUMN));
        } catch (Throwable) {
            return [];
        }
    }

    private function availableColumns(string $table = 'SELLER_APPLICATIONS'): array
    {
        return array_map('strtolower', $this->rawColumns($table));
    }

    private function resolveColumn(string $table, array $candidates, string $fallback): string
    {
        $rawCols = $this->rawColumns($table);
        foreach ($candidates as $candidate) {
            foreach ($rawCols as $col) {
                if (strtolower($col) === strtolower($candidate)) {
                    return $col;
                }
            }
        }
        return $fallback;
    }

    public function resolveUserColumn(string $table = 'SELLER_APPLICATIONS'): string
    {
        return $this->resolveColumn($table, ['user_id', 'userid'], 'user_ID');
    }

    public function extractUserId(array $row): int
    {
        foreach (['user_id', 'user_ID', 'userId', 'userid'] as $key) {
            if (array_key_exists($key, $row) && $row[$key] !== null) {
                return (int) $row[$key];
            }
        }
        return 0;
    }

    public function findLatestForUser(int $userId): ?array
    {
        $cols = $this->availableColumns('SELLER_APPLICATIONS');
        $userCol = $this->resolveUserColumn('SELLER_APPLICATIONS');
        $idCol = $this->resolveColumn('SELLER_APPLICATIONS', ['application_id', 'id'], 'application_ID');
        $dateCol = $this->resolveColumn('SELLER_APPLICATIONS', ['application_date', 'created_at'], 'application_Date');

        $orderBy = in_array(strtolower($dateCol), $cols, true)
            ? "`{$dateCol}` DESC, `{$idCol}` DESC"
            : "`{$idCol}` DESC";

        $query = $this->database->prepare(
            "SELECT * FROM `SELLER_APPLICATIONS` WHERE `{$userCol}` = :user_id ORDER BY {$orderBy} LIMIT 1"
        );
        $query->execute(['user_id' => $userId]);
        $application = $query->fetch();

        return $application === false ? null : $application;
    }

    public function findById(int $applicationId, bool $lock = false): ?array
    {
        $idCol = $this->resolveColumn('SELLER_APPLICATIONS', ['application_id', 'id'], 'application_ID');
        $query = $this->database->prepare(
            "SELECT * FROM `SELLER_APPLICATIONS` WHERE `{$idCol}` = :application_id" . ($lock ? ' FOR UPDATE' : '')
        );
        $query->execute(['application_id' => $applicationId]);
        $application = $query->fetch();

        return $application === false ? null : $application;
    }

    public function upsertForUser(
        int $userId,
        array $info,
        string $status,
        string $submissionMode,
        ?int $existingId = null,
        bool $startTrial = true
    ): int {
        $existingCols = $this->availableColumns('SELLER_APPLICATIONS');
        $userCol = $this->resolveUserColumn('SELLER_APPLICATIONS');
        $idCol = $this->resolveColumn('SELLER_APPLICATIONS', ['application_id', 'id'], 'application_ID');
        $dateCol = $this->resolveColumn('SELLER_APPLICATIONS', ['application_date', 'created_at'], 'application_Date');
        $reviewedCol = $this->resolveColumn('SELLER_APPLICATIONS', ['application_reviewedat', 'reviewed_at'], 'application_ReviewedAt');

        $candidateData = [
            'store_Name' => $info['store_name'],
            'tax_ID' => $info['tax_id'],
            'seller_type' => $info['seller_type'],
            'registered_name' => $info['registered_name'],
            'store_Address' => $info['address'],
            'region' => $info['region'],
            'province' => $info['province'],
            'municipality' => $info['municipality'],
            'barangay' => $info['barangay'],
            'zip_code' => $info['zip_code'],
            'business_email' => $info['business_email'],
            'business_phone' => $info['business_phone'],
            'vat_status' => $info['vat_status'],
            'sworn_declaration' => $info['sworn_declaration'],
            'submission_mode' => $submissionMode,
            'application_Status' => $status,
        ];

        $filteredData = [];
        foreach ($candidateData as $col => $val) {
            if ($existingCols === [] || in_array(strtolower($col), $existingCols, true)) {
                $filteredData[$col] = $val;
            }
        }

        if ($existingId !== null) {
            $setClauses = [];
            $params = [
                'application_id' => $existingId,
                'user_id' => $userId,
            ];
            foreach ($filteredData as $col => $val) {
                $paramKey = strtolower($col);
                $setClauses[] = "`{$col}` = :{$paramKey}";
                $params[$paramKey] = $val;
            }
            if (in_array(strtolower($dateCol), $existingCols, true)) {
                $setClauses[] = "`{$dateCol}` = NOW()";
            }
            if (in_array(strtolower($reviewedCol), $existingCols, true)) {
                $setClauses[] = "`{$reviewedCol}` = NULL";
            }
            if ($startTrial) {
                if (in_array('trial_started_at', $existingCols, true)) {
                    $setClauses[] = '`trial_started_at` = NOW()';
                }
                if (in_array('trial_expires_at', $existingCols, true)) {
                    $setClauses[] = '`trial_expires_at` = DATE_ADD(NOW(), INTERVAL ' . self::TRIAL_DAYS . ' DAY)';
                }
            }

            $sql = 'UPDATE `SELLER_APPLICATIONS` SET ' . implode(', ', $setClauses)
                . " WHERE `{$idCol}` = :application_id AND `{$userCol}` = :user_id";
            $query = $this->database->prepare($sql);
            $query->execute($params);

            return $existingId;
        }

        $columns = ["`{$userCol}`"];
        $placeholders = [':user_id'];
        $params = ['user_id' => $userId];

        foreach ($filteredData as $col => $val) {
            $paramKey = strtolower($col);
            $columns[] = "`{$col}`";
            $placeholders[] = ":{$paramKey}";
            $params[$paramKey] = $val;
        }

        if ($startTrial) {
            if (in_array('trial_started_at', $existingCols, true)) {
                $columns[] = '`trial_started_at`';
                $placeholders[] = 'NOW()';
            }
            if (in_array('trial_expires_at', $existingCols, true)) {
                $columns[] = '`trial_expires_at`';
                $placeholders[] = 'DATE_ADD(NOW(), INTERVAL ' . self::TRIAL_DAYS . ' DAY)';
            }
        }

        $sql = 'INSERT INTO `SELLER_APPLICATIONS` (' . implode(', ', $columns)
            . ') VALUES (' . implode(', ', $placeholders) . ')';
        $query = $this->database->prepare($sql);
        $query->execute($params);

        return (int) $this->database->lastInsertId();
    }

    public function computeTrialState(array $application): array
    {
        $status = (string) ($application['application_Status'] ?? $application['application_status'] ?? '');
        if ($status === SellerApplicationStatus::APPROVED) {
            return [
                'isTrialActive' => false,
                'isTrialExpired' => false,
                'trialEndsAt' => null,
                'trialDaysRemaining' => 0,
            ];
        }

        $startedAtRaw = $application['trial_started_at']
            ?? ($application['application_Date'] ?? ($application['application_date'] ?? ($application['created_at'] ?? null)));
        $expiresAtRaw = $application['trial_expires_at'] ?? null;

        $expiresTs = null;
        if (is_string($expiresAtRaw) && trim($expiresAtRaw) !== '') {
            $parsed = strtotime($expiresAtRaw . (str_contains($expiresAtRaw, 'UTC') || str_contains($expiresAtRaw, '+') ? '' : ' UTC'));
            if ($parsed !== false) {
                $expiresTs = $parsed;
            }
        } elseif (is_string($startedAtRaw) && trim($startedAtRaw) !== '') {
            $parsed = strtotime($startedAtRaw . (str_contains($startedAtRaw, 'UTC') || str_contains($startedAtRaw, '+') ? '' : ' UTC'));
            if ($parsed !== false) {
                $expiresTs = $parsed + (self::TRIAL_DAYS * 86400);
            }
        }

        if ($expiresTs === null) {
            return [
                'isTrialActive' => false,
                'isTrialExpired' => false,
                'trialEndsAt' => null,
                'trialDaysRemaining' => 0,
            ];
        }

        $now = time();
        $isTrialEligibleStatus = in_array($status, [
            SellerApplicationStatus::PENDING,
            SellerApplicationStatus::DEFERRED,
            SellerApplicationStatus::REVISION_REQUESTED,
        ], true);

        if (!$isTrialEligibleStatus && $status !== SellerApplicationStatus::TRIAL_EXPIRED) {
            return [
                'isTrialActive' => false,
                'isTrialExpired' => false,
                'trialEndsAt' => gmdate('c', $expiresTs),
                'trialDaysRemaining' => 0,
            ];
        }

        $remainingSeconds = max(0, $expiresTs - $now);
        $expired = $now >= $expiresTs;

        return [
            'isTrialActive' => !$expired,
            'isTrialExpired' => $expired,
            'trialEndsAt' => gmdate('c', $expiresTs),
            'trialDaysRemaining' => $expired ? 0 : (int) ceil($remainingSeconds / 86400),
        ];
    }

    public function expireTrialAndRevertUser(int $userId, int $applicationId): void
    {
        $cols = $this->availableColumns('SELLER_APPLICATIONS');
        $userCol = $this->resolveUserColumn('SELLER_APPLICATIONS');
        $idCol = $this->resolveColumn('SELLER_APPLICATIONS', ['application_id', 'id'], 'application_ID');
        $newStatus = SellerApplicationStatus::TRIAL_EXPIRED;

        if (in_array('application_status', $cols, true)) {
            $stmt = $this->database->prepare(
                "UPDATE `SELLER_APPLICATIONS` SET `application_Status` = :status WHERE `{$idCol}` = :app_id AND `{$userCol}` = :user_id"
            );
            $stmt->execute([
                'status' => $newStatus,
                'app_id' => $applicationId,
                'user_id' => $userId,
            ]);
        }

        if ($this->tableExists('users')) {
            $this->database->prepare(
                "UPDATE `users` SET `role` = 'customer' WHERE `id` = :user_id"
            )->execute(['user_id' => $userId]);
        }

        $this->hideSellerProducts($userId);
    }

    public function hideSellerProducts(int $userId): void
    {
        if ($this->tableExists('stores') && $this->tableExists('products')) {
            $storeStmt = $this->database->prepare('SELECT id FROM `stores` WHERE `owner_id` = :owner_id');
            $storeStmt->execute(['owner_id' => $userId]);
            $storeIds = $storeStmt->fetchAll(PDO::FETCH_COLUMN);

            if ($storeIds !== []) {
                $placeholders = implode(',', array_fill(0, count($storeIds), '?'));
                $prodCols = $this->availableColumns('products');
                if (in_array('status', $prodCols, true)) {
                    $updateProd = $this->database->prepare(
                        "UPDATE `products` SET `status` = 'inactive' WHERE `store_id` IN ({$placeholders})"
                    );
                    $updateProd->execute($storeIds);
                }
                $storeCols = $this->availableColumns('stores');
                if (in_array('status', $storeCols, true)) {
                    $updateStore = $this->database->prepare(
                        "UPDATE `stores` SET `status` = 'inactive' WHERE `owner_id` = ?"
                    );
                    $updateStore->execute([$userId]);
                }
            }
        }

        if ($this->tableExists('PRODUCTS') && $this->tableExists('SELLERS')) {
            $sellerStmt = $this->database->prepare('SELECT seller_ID FROM `SELLERS` WHERE `user_ID` = :user_id');
            $sellerStmt->execute(['user_id' => $userId]);
            $sellerIds = $sellerStmt->fetchAll(PDO::FETCH_COLUMN);

            if ($sellerIds !== []) {
                $prodCols = $this->availableColumns('PRODUCTS');
                $placeholders = implode(',', array_fill(0, count($sellerIds), '?'));
                if (in_array('product_status', $prodCols, true)) {
                    $this->database->prepare(
                        "UPDATE `PRODUCTS` SET `product_Status` = 'Inactive' WHERE `seller_ID` IN ({$placeholders})"
                    )->execute($sellerIds);
                } elseif (in_array('status', $prodCols, true)) {
                    $this->database->prepare(
                        "UPDATE `PRODUCTS` SET `status` = 'inactive' WHERE `seller_ID` IN ({$placeholders})"
                    )->execute($sellerIds);
                }
            }
        }
    }

    public function deleteDocumentsForApplication(int $applicationId): void
    {
        if (!$this->tableExists('SELLER_APPLICATION_DOCUMENTS')) {
            return;
        }
        $query = $this->database->prepare(
            'DELETE FROM SELLER_APPLICATION_DOCUMENTS WHERE application_ID = :application_id'
        );
        $query->execute(['application_id' => $applicationId]);
    }

    public function saveDocument(int $applicationId, string $type, string $path): void
    {
        if (!$this->tableExists('SELLER_APPLICATION_DOCUMENTS')) {
            return;
        }
        $query = $this->database->prepare(
            'INSERT INTO SELLER_APPLICATION_DOCUMENTS (application_ID, document_Type, file_Path) VALUES (:application_id, :document_type, :file_path)'
        );
        $query->execute([
            'application_id' => $applicationId,
            'document_type' => $type,
            'file_path' => $path,
        ]);
    }

    public function documentsForApplication(int $applicationId): array
    {
        if (!$this->tableExists('SELLER_APPLICATION_DOCUMENTS')) {
            return [];
        }
        $query = $this->database->prepare(
            'SELECT document_ID, document_Type FROM SELLER_APPLICATION_DOCUMENTS WHERE application_ID = :application_id ORDER BY document_ID'
        );
        $query->execute(['application_id' => $applicationId]);

        return $query->fetchAll();
    }

    public function findDocument(int $applicationId, string $type): ?array
    {
        if (!$this->tableExists('SELLER_APPLICATION_DOCUMENTS')) {
            return null;
        }
        $query = $this->database->prepare(
            'SELECT file_Path FROM SELLER_APPLICATION_DOCUMENTS WHERE application_ID = :application_id AND document_Type = :document_type LIMIT 1'
        );
        $query->execute([
            'application_id' => $applicationId,
            'document_type' => $type,
        ]);
        $document = $query->fetch();

        return $document === false ? null : $document;
    }

    public function all(?string $status): array
    {
        $cols = $this->availableColumns('SELLER_APPLICATIONS');
        $idCol = $this->resolveColumn('SELLER_APPLICATIONS', ['application_id', 'id'], 'application_ID');
        $dateCol = $this->resolveColumn('SELLER_APPLICATIONS', ['application_date', 'created_at'], 'application_Date');
        $orderBy = in_array(strtolower($dateCol), $cols, true)
            ? "`{$dateCol}` DESC, `{$idCol}` DESC"
            : "`{$idCol}` DESC";

        if ($status === null) {
            return $this->database->query(
                "SELECT * FROM SELLER_APPLICATIONS ORDER BY {$orderBy}"
            )->fetchAll();
        }

        $query = $this->database->prepare(
            "SELECT * FROM SELLER_APPLICATIONS WHERE application_Status = :status ORDER BY {$orderBy}"
        );
        $query->execute(['status' => $status]);

        return $query->fetchAll();
    }

    public function updateDecision(int $applicationId, int $adminId, string $status): void
    {
        $idCol = $this->resolveColumn('SELLER_APPLICATIONS', ['application_id', 'id'], 'application_ID');
        $query = $this->database->prepare(
            "UPDATE SELLER_APPLICATIONS SET application_Status = :status, admin_ID = :admin_id, application_ReviewedAt = NOW() WHERE `{$idCol}` = :application_id"
        );
        $query->execute([
            'status' => $status,
            'admin_id' => $adminId,
            'application_id' => $applicationId,
        ]);
    }

    public function logAudit(int $applicationId, int $adminId, string $action, ?string $reason): void
    {
        if (!$this->tableExists('SELLER_APPLICATION_AUDIT_LOGS')) {
            return;
        }
        $query = $this->database->prepare(
            'INSERT INTO SELLER_APPLICATION_AUDIT_LOGS (application_ID, admin_ID, action, reason) VALUES (:application_id, :admin_id, :action, :reason)'
        );
        $query->execute([
            'application_id' => $applicationId,
            'admin_id' => $adminId,
            'action' => $action,
            'reason' => $reason,
        ]);
    }
}

final class SellerApplicationUserRepository
{
    public function __construct(private PDO $database)
    {
    }

    private function tableExists(string $table): bool
    {
        try {
            $statement = $this->database->prepare('SHOW TABLES LIKE :table_name');
            $statement->execute(['table_name' => $table]);
            return $statement->fetchColumn() !== false;
        } catch (Throwable) {
            return false;
        }
    }

    private function tableColumns(string $table): array
    {
        if (!$this->tableExists($table)) {
            return [];
        }
        try {
            $statement = $this->database->query("SHOW COLUMNS FROM `{$table}`");
            return $statement === false ? [] : array_map('strval', $statement->fetchAll(PDO::FETCH_COLUMN));
        } catch (Throwable) {
            return [];
        }
    }

    public function findActiveUser(int $userId): ?array
    {
        $query = $this->database->prepare(
            "SELECT id AS user_ID, id, email AS user_Email, email, role AS user_Role, role, first_name, last_name, phone, name
             FROM `users`
             WHERE `id` = :user_id AND `status` = 'active'
             LIMIT 1"
        );
        $query->execute(['user_id' => $userId]);
        $user = $query->fetch();

        return $user === false ? null : $user;
    }

    public function findCustomer(int $userId): ?array
    {
        if ($this->tableExists('CUSTOMERS')) {
            $customerCols = $this->tableColumns('CUSTOMERS');
            $hasFirstLast = in_array('first_name', $customerCols, true) && in_array('last_name', $customerCols, true);

            if ($hasFirstLast) {
                $query = $this->database->prepare(
                    'SELECT customer_ID, customer_Phone, first_name, last_name FROM CUSTOMERS WHERE user_ID = :user_id LIMIT 1'
                );
                $query->execute(['user_id' => $userId]);
                $customer = $query->fetch();
                if ($customer !== false) {
                    $customer['first_name'] = (string) ($customer['first_name'] ?? '');
                    $customer['last_name'] = (string) ($customer['last_name'] ?? '');
                    $customer['full_name'] = AuthService::formatFullName($customer['first_name'], $customer['last_name']);
                    return $customer;
                }
            } else {
                $query = $this->database->prepare(
                    'SELECT customer_ID, customer_Phone, customer_FN, customer_LN FROM CUSTOMERS WHERE user_ID = :user_id LIMIT 1'
                );
                $query->execute(['user_id' => $userId]);
                $customer = $query->fetch();
                if ($customer !== false) {
                    $firstName = (string) ($customer['customer_FN'] ?? '');
                    $lastName = (string) ($customer['customer_LN'] ?? '');
                    $customer['first_name'] = $firstName;
                    $customer['last_name'] = $lastName;
                    $customer['full_name'] = AuthService::formatFullName($firstName, $lastName);
                    return $customer;
                }
            }
        }

        $user = $this->findActiveUser($userId);
        if ($user === null) {
            return null;
        }

        $firstName = (string) ($user['first_name'] ?? '');
        $lastName = (string) ($user['last_name'] ?? '');
        if ($firstName === '' && $lastName === '' && !empty($user['name'])) {
            $parts = preg_split('/\s+/', trim((string) $user['name']), 2) ?: [];
            $firstName = $parts[0] ?? '';
            $lastName = $parts[1] ?? '';
        }

        return [
            'customer_ID' => null,
            'customer_Phone' => (string) ($user['phone'] ?? ''),
            'first_name' => $firstName,
            'last_name' => $lastName,
            'full_name' => AuthService::formatFullName($firstName, $lastName),
        ];
    }

    public function findAdminId(int $userId): ?int
    {
        if (!$this->tableExists('ADMINS')) {
            return null;
        }
        $query = $this->database->prepare(
            'SELECT admin_ID FROM ADMINS WHERE user_ID = :user_id LIMIT 1'
        );
        $query->execute(['user_id' => $userId]);
        $adminId = $query->fetchColumn();

        return $adminId === false ? null : (int) $adminId;
    }

    public function promoteToSeller(int $userId, array $customer, array $user, string $storeName): void
    {
        $update = $this->database->prepare(
            "UPDATE `users` SET `role` = 'seller' WHERE `id` = :user_id"
        );
        $update->execute(['user_id' => $userId]);

        if (!$this->tableExists('SELLERS')) {
            return;
        }

        $firstName = (string) ($customer['first_name'] ?? $customer['customer_FN'] ?? $user['first_name'] ?? '');
        $lastName = (string) ($customer['last_name'] ?? $customer['customer_LN'] ?? $user['last_name'] ?? '');
        $sellerCols = $this->tableColumns('SELLERS');
        $usesSplitCols = in_array('first_name', $sellerCols, true) && in_array('last_name', $sellerCols, true);

        $exists = $this->database->prepare('SELECT 1 FROM SELLERS WHERE user_ID = :user_id LIMIT 1');
        $exists->execute(['user_id' => $userId]);
        if ($exists->fetchColumn() !== false) {
            return;
        }

        if ($usesSplitCols) {
            $insert = $this->database->prepare("
                INSERT INTO SELLERS
                    (user_ID, sellerPhone, sellerEmail, first_name, last_name, sellerStoreName)
                VALUES
                    (:user_id, :phone, :email, :first_name, :last_name, :store_name)
            ");
        } else {
            $insert = $this->database->prepare("
                INSERT INTO SELLERS
                    (user_ID, sellerPhone, sellerEmail, sellerFN, sellerLN, sellerStoreName)
                VALUES
                    (:user_id, :phone, :email, :first_name, :last_name, :store_name)
            ");
        }

        $insert->execute([
            'user_id' => $userId,
            'phone' => $customer['customer_Phone'] ?? $user['phone'] ?? '',
            'email' => $user['email'] ?? $user['user_Email'] ?? '',
            'first_name' => $firstName,
            'last_name' => $lastName,
            'store_name' => $storeName,
        ]);
    }
}

final class SellerApplicationDocumentStorage
{
    private const MAX_FILE_SIZE = 20971520;
    private const ALLOWED_MIME_TYPES = [
        'image/jpeg' => 'jpg',
        'image/png' => 'png',
        'application/pdf' => 'pdf',
    ];

    public function __construct(
        private string $directory = ''
    ) {
        if ($this->directory === '') {
            $this->directory = rtrim(sys_get_temp_dir(), DIRECTORY_SEPARATOR)
                . DIRECTORY_SEPARATOR . 'mithi-seller-documents';
        }
    }

    public function store(array $file, string $type): string
    {
        if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
            throw new SellerApplicationApiException(422, "The {$type} upload failed.");
        }
        if (!isset($file['tmp_name'], $file['size']) || (int) $file['size'] > self::MAX_FILE_SIZE) {
            throw new SellerApplicationApiException(422, "The {$type} file must not exceed 20 MB.");
        }
        if (!is_uploaded_file($file['tmp_name'])) {
            throw new SellerApplicationApiException(422, "The {$type} upload is invalid.");
        }

        $mime = (new finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']);
        if (!is_string($mime) || !isset(self::ALLOWED_MIME_TYPES[$mime])) {
            throw new SellerApplicationApiException(422, "The {$type} must be a JPEG, PNG, or PDF file.");
        }
        if (!is_dir($this->directory) && !mkdir($this->directory, 0700, true) && !is_dir($this->directory)) {
            throw new RuntimeException('Could not create private document storage.');
        }

        $path = $this->directory . DIRECTORY_SEPARATOR
            . $type . '_' . bin2hex(random_bytes(16)) . '.' . self::ALLOWED_MIME_TYPES[$mime];
        if (!move_uploaded_file($file['tmp_name'], $path)) {
            throw new RuntimeException("Could not store the {$type} document.");
        }

        return $path;
    }
}

final class SellerApplicationService
{
    public function __construct(
        private PDO $database,
        private SellerApplicationRepository $applications,
        private SellerApplicationUserRepository $users,
        private SellerApplicationDocumentStorage $documents
    ) {
    }

    public function currentUser(): array
    {
        $userId = filter_var($_SESSION['user_id'] ?? null, FILTER_VALIDATE_INT);
        if ($userId === false || $userId <= 0) {
            throw new SellerApplicationApiException(401, 'Please log in to continue.');
        }

        $user = $this->users->findActiveUser($userId);
        if ($user === null) {
            throw new SellerApplicationApiException(401, 'Your account is unavailable. Please log in again.');
        }

        $user['user_Role'] = strtolower(trim((string) $user['user_Role']));

        $latestApp = $this->applications->findLatestForUser($userId);
        if ($latestApp !== null && !in_array($user['user_Role'], ['admin', 'seller'], true) && $latestApp['application_Status'] !== SellerApplicationStatus::APPROVED) {
            $trial = $this->applications->computeTrialState($latestApp);
            if ($trial['isTrialExpired'] && $latestApp['application_Status'] !== SellerApplicationStatus::TRIAL_EXPIRED) {
                $this->applications->expireTrialAndRevertUser($userId, (int) $latestApp['application_ID']);
                $user['user_Role'] = 'customer';
                $_SESSION['user_role'] = 'customer';
                $this->notify(
                    $userId,
                    '3-day seller trial ended',
                    'Your 3-day seller trial ended before admin approval. Your account returned to customer and your products were hidden.'
                );
            } elseif ($trial['isTrialExpired']) {
                $user['user_Role'] = 'customer';
                $_SESSION['user_role'] = 'customer';
            }
        }

        return $user;
    }

    public function myStatus(array $user): array
    {
        $application = $this->applications->findLatestForUser((int) $user['user_ID']);
        $isApproved = $user['user_Role'] === 'seller'
            || ($application !== null && $application['application_Status'] === SellerApplicationStatus::APPROVED);

        $trial = $application !== null
            ? $this->applications->computeTrialState($application)
            : [
                'isTrialActive' => false,
                'isTrialExpired' => false,
                'trialEndsAt' => null,
                'trialDaysRemaining' => 0,
            ];

        $hasSellerAccess = $isApproved || $trial['isTrialActive'];

        return [
            'status' => 200,
            'isApproved' => $isApproved,
            'hasSellerAccess' => $hasSellerAccess,
            'isTrialActive' => $trial['isTrialActive'],
            'isTrialExpired' => $trial['isTrialExpired'],
            'trialEndsAt' => $trial['trialEndsAt'],
            'trialDaysRemaining' => $trial['trialDaysRemaining'],
            'userRole' => $user['user_Role'],
            'data' => $application === null ? null : [
                'applicationId' => (int) ($application['application_ID'] ?? $application['id'] ?? 0),
                'storeName' => $application['store_Name'] ?? $application['store_name'] ?? null,
                'applicationStatus' => $application['application_Status'] ?? $application['application_status'] ?? null,
                'submissionMode' => $application['submission_mode'] ?? null,
                'submittedAt' => $application['application_Date'] ?? $application['application_date'] ?? $application['created_at'] ?? null,
                'reviewedAt' => $application['application_ReviewedAt'] ?? $application['reviewed_at'] ?? null,
                'trialEndsAt' => $trial['trialEndsAt'],
                'trialDaysRemaining' => $trial['trialDaysRemaining'],
            ],
        ];
    }

    public function submit(array $user, array $info, array $files): array
    {
        $role = strtolower(trim((string) ($user['user_Role'] ?? '')));
        if (!in_array($role, ['customer', 'seller'], true)) {
            throw new SellerApplicationApiException(403, 'Only customer or seller accounts may submit a seller application.');
        }

        $existing = $this->applications->findLatestForUser((int) $user['user_ID']);
        $existingId = null;
        if ($existing !== null) {
            if ($existing['application_Status'] === SellerApplicationStatus::APPROVED && $role !== 'seller') {
                throw new SellerApplicationApiException(409, 'Your account is already an active seller.');
            }
            $existingId = (int) ($existing['application_ID'] ?? $existing['id'] ?? 0);
            if ($existingId <= 0) {
                $existingId = null;
            }
        }

        $mode = strtolower(trim((string) ($info['submission_mode'] ?? 'submit_now')));
        $isDeferred = in_array($mode, ['submit_later', 'later', 'deferred'], true);
        $validated = $this->validateInfo($info, $isDeferred);

        $storedPaths = [];
        if (!$isDeferred) {
            foreach (['government_id', 'business_permit'] as $requiredFile) {
                if (!isset($files[$requiredFile]) || !is_array($files[$requiredFile])) {
                    throw new SellerApplicationApiException(422, "The {$requiredFile} document is required.");
                }
            }
        }

        $this->database->beginTransaction();
        try {
            if (!$isDeferred) {
                foreach (['government_id', 'business_permit'] as $type) {
                    $storedPaths[$type] = $this->documents->store($files[$type], $type);
                }
            }

            $status = $isDeferred ? SellerApplicationStatus::DEFERRED : SellerApplicationStatus::PENDING;
            $applicationId = $this->applications->upsertForUser(
                (int) $user['user_ID'],
                $validated,
                $status,
                $isDeferred ? 'submit_later' : 'submit_now',
                $existingId,
                true
            );

            if (!$isDeferred && $existingId !== null) {
                $this->applications->deleteDocumentsForApplication($applicationId);
            }
            foreach ($storedPaths as $type => $path) {
                $this->applications->saveDocument($applicationId, $type, $path);
            }

            if ($isDeferred) {
                $this->notify(
                    (int) $user['user_ID'],
                    '3-day seller trial started (Submit Later)',
                    'You chose Submit Later and have a 3-day seller trial while awaiting admin approval. Complete your business info anytime; if unapproved after 3 days, your account reverts to customer and your products are hidden.'
                );
            } else {
                $this->notify(
                    (int) $user['user_ID'],
                    '3-day seller trial started',
                    'Your seller application is under admin review and your 3-day seller trial is active. If unapproved after 3 days, your account reverts to customer and your products are hidden.'
                );
            }

            $this->database->commit();
        } catch (Throwable $error) {
            if ($this->database->inTransaction()) {
                $this->database->rollBack();
            }
            foreach ($storedPaths as $path) {
                if (is_file($path) && !unlink($path)) {
                    error_log('Unable to remove uncommitted seller application document: ' . $path);
                }
            }
            throw $error;
        }

        $savedApp = $this->applications->findById($applicationId);
        $trial = $savedApp !== null
            ? $this->applications->computeTrialState($savedApp)
            : ['trialEndsAt' => null, 'trialDaysRemaining' => 0];

        return [
            'status' => $existingId === null ? 201 : 200,
            'isApproved' => $role === 'seller',
            'hasSellerAccess' => true,
            'isTrialActive' => true,
            'trialEndsAt' => $trial['trialEndsAt'],
            'trialDaysRemaining' => $trial['trialDaysRemaining'],
            'message' => $isDeferred
                ? 'Saved as deferred with a 3-day seller trial while awaiting admin approval.'
                : 'Application submitted! You have a 3-day seller trial while awaiting admin approval.',
            'applicationStatus' => $isDeferred ? SellerApplicationStatus::DEFERRED : SellerApplicationStatus::PENDING,
            'applicationId' => $applicationId,
        ];
    }

    public function status(array $user, int $applicationId): array
    {
        if ($applicationId <= 0) {
            throw new SellerApplicationApiException(422, 'A valid application id is required.');
        }

        $application = $this->applications->findById($applicationId);
        if ($application === null) {
            throw new SellerApplicationApiException(404, 'Application not found.');
        }
        $applicantUserId = $this->applications->extractUserId($application);
        if ($applicantUserId !== (int) $user['user_ID'] && $user['user_Role'] !== 'admin') {
            throw new SellerApplicationApiException(403, 'You are not allowed to view this application.');
        }

        $trial = $this->applications->computeTrialState($application);

        return [
            'status' => 200,
            'isApproved' => ($application['application_Status'] ?? $application['application_status'] ?? null) === SellerApplicationStatus::APPROVED,
            'isTrialActive' => $trial['isTrialActive'],
            'isTrialExpired' => $trial['isTrialExpired'],
            'trialEndsAt' => $trial['trialEndsAt'],
            'trialDaysRemaining' => $trial['trialDaysRemaining'],
            'data' => [
                'applicationId' => (int) ($application['application_ID'] ?? $application['id'] ?? 0),
                'storeName' => $application['store_Name'] ?? $application['store_name'] ?? null,
                'taxId' => $application['tax_ID'] ?? $application['tax_id'] ?? null,
                'address' => $application['store_Address'] ?? $application['store_address'] ?? null,
                'applicationStatus' => $application['application_Status'] ?? $application['application_status'] ?? null,
                'submittedAt' => $application['application_Date'] ?? $application['application_date'] ?? $application['created_at'] ?? null,
                'reviewedAt' => $application['application_ReviewedAt'] ?? $application['reviewed_at'] ?? null,
                'trialEndsAt' => $trial['trialEndsAt'],
                'trialDaysRemaining' => $trial['trialDaysRemaining'],
            ],
        ];
    }

    public function listForAdmin(array $admin, ?string $status): array
    {
        $this->assertAdmin($admin);
        $allowedStatuses = [
            SellerApplicationStatus::DEFERRED,
            SellerApplicationStatus::PENDING,
            SellerApplicationStatus::REVISION_REQUESTED,
            SellerApplicationStatus::APPROVED,
            SellerApplicationStatus::REJECTED,
            SellerApplicationStatus::TRIAL_EXPIRED,
        ];
        if ($status !== null && !in_array($status, $allowedStatuses, true)) {
            throw new SellerApplicationApiException(422, 'Invalid application status filter.');
        }

        $applications = $this->applications->all($status);
        foreach ($applications as &$application) {
            $appId = (int) ($application['application_ID'] ?? $application['id'] ?? 0);
            $application['documents'] = $this->applications->documentsForApplication($appId);
            $application['trial'] = $this->applications->computeTrialState($application);
        }
        unset($application);

        return ['status' => 200, 'data' => $applications];
    }

    public function documentForAdmin(array $admin, int $applicationId, string $type): string
    {
        $this->assertAdmin($admin);
        if ($applicationId <= 0 || !in_array($type, ['government_id', 'business_permit'], true)) {
            throw new SellerApplicationApiException(422, 'Invalid document request.');
        }

        if ($this->applications->findById($applicationId) === null) {
            throw new SellerApplicationApiException(404, 'Application not found.');
        }
        $document = $this->applications->findDocument($applicationId, $type);
        if ($document === null || !is_file($document['file_Path'])) {
            throw new SellerApplicationApiException(404, 'Document not found.');
        }

        return $document['file_Path'];
    }

    public function decide(array $admin, int $applicationId, string $decision, ?string $reason): array
    {
        $this->assertAdmin($admin);
        $adminId = $this->users->findAdminId((int) $admin['user_ID']);
        if ($adminId === null) {
            throw new SellerApplicationApiException(403, 'Admin account record not found.');
        }
        if ($applicationId <= 0) {
            throw new SellerApplicationApiException(422, 'A valid application id is required.');
        }

        $decision = strtoupper(trim($decision));
        $reason = $reason === null ? null : trim($reason);
        if ($reason !== null && strlen($reason) > 2000) {
            throw new SellerApplicationApiException(422, 'The reason must be 2000 characters or fewer.');
        }

        $this->database->beginTransaction();
        try {
            $application = $this->applications->findById($applicationId, true);
            if ($application === null) {
                throw new SellerApplicationApiException(404, 'Application not found.');
            }
            $currentStatus = (string) ($application['application_Status'] ?? $application['application_status'] ?? '');
            if (!in_array($currentStatus, [
                SellerApplicationStatus::PENDING,
                SellerApplicationStatus::DEFERRED,
                SellerApplicationStatus::REVISION_REQUESTED,
                SellerApplicationStatus::TRIAL_EXPIRED,
            ], true)) {
                throw new SellerApplicationApiException(409, 'A final decision has already been recorded.');
            }

            $applicantUserId = $this->applications->extractUserId($application);
            $storeName = (string) ($application['store_Name'] ?? $application['store_name'] ?? 'Store');

            if ($decision === 'APPROVE') {
                $customer = $this->users->findCustomer($applicantUserId);
                $user = $this->users->findActiveUser($applicantUserId);
                if ($customer === null || $user === null) {
                    throw new SellerApplicationApiException(409, 'The applicant account is incomplete.');
                }
                $this->users->promoteToSeller(
                    $applicantUserId,
                    $customer,
                    $user,
                    $storeName
                );
                $status = SellerApplicationStatus::APPROVED;
                $auditReason = $reason ?? 'Approved by administrator.';
            } elseif ($decision === 'REJECT') {
                if ($reason === null || $reason === '') {
                    throw new SellerApplicationApiException(422, 'A reason is required to reject an application.');
                }
                $this->applications->expireTrialAndRevertUser($applicantUserId, $applicationId);
                $status = SellerApplicationStatus::REJECTED;
                $auditReason = $reason;
            } elseif ($decision === 'REQUEST_REVISION') {
                if ($reason === null || $reason === '') {
                    throw new SellerApplicationApiException(422, 'Revision details are required.');
                }
                $status = SellerApplicationStatus::REVISION_REQUESTED;
                $auditReason = $reason;
            } else {
                throw new SellerApplicationApiException(422, 'Choose approve, reject, or request_revision.');
            }

            $this->applications->updateDecision($applicationId, $adminId, $status);
            $this->applications->logAudit($applicationId, $adminId, $decision, $auditReason);
            $this->notify(
                $applicantUserId,
                'Seller application update',
                "Your seller application status is {$status}. {$auditReason}"
            );
            $this->database->commit();
        } catch (Throwable $error) {
            if ($this->database->inTransaction()) {
                $this->database->rollBack();
            }
            throw $error;
        }

        return ['status' => 200, 'message' => 'Application decision recorded.'];
    }

    private function validateInfo(array $info, bool $isDeferred): array
    {
        $validated = [];
        foreach ([
            'store_name' => ['Store name', 100],
            'tax_id' => ['Tax ID', 100],
            'address' => ['Business address', 255],
        ] as $key => [$label, $maximumLength]) {
            $raw = $info[$key] ?? null;
            $trimmed = is_string($raw) ? trim($raw) : '';
            if ($trimmed === '') {
                if ($isDeferred) {
                    if ($key === 'store_name') {
                        $validated[$key] = 'Pending Store Name';
                    } elseif ($key === 'address') {
                        $validated[$key] = 'Pending Business Address';
                    } else {
                        $validated[$key] = null;
                    }
                    continue;
                }
                throw new SellerApplicationApiException(422, "{$label} is required.");
            }
            if (strlen($trimmed) > $maximumLength) {
                throw new SellerApplicationApiException(
                    422,
                    "{$label} must be no longer than {$maximumLength} characters."
                );
            }
            $validated[$key] = $trimmed;
        }

        foreach ([
            'seller_type' => 100,
            'registered_name' => 200,
            'region' => 120,
            'province' => 120,
            'municipality' => 120,
            'barangay' => 120,
            'zip_code' => 20,
            'business_email' => 190,
            'business_phone' => 40,
            'vat_status' => 50,
            'sworn_declaration' => 10,
        ] as $key => $maxLen) {
            $raw = $info[$key] ?? null;
            $trimmed = is_string($raw) ? trim($raw) : '';
            $validated[$key] = $trimmed === '' ? null : substr($trimmed, 0, $maxLen);
        }

        return $validated;
    }

    private function assertAdmin(array $user): void
    {
        if ($user['user_Role'] !== 'admin') {
            throw new SellerApplicationApiException(403, 'Admin access is required.');
        }
    }

    private function notify(int $userId, string $title, string $message): void
    {
        try {
            $stmt = $this->database->prepare('SHOW TABLES LIKE :t');
            $stmt->execute(['t' => 'NOTIFICATIONS']);
            if ($stmt->fetchColumn() === false) {
                return;
            }
            $query = $this->database->prepare(
                'INSERT INTO NOTIFICATIONS (user_ID, notificationTitle, notificationMessage) VALUES (:user_id, :title, :message)'
            );
            $query->execute([
                'user_id' => $userId,
                'title' => $title,
                'message' => $message,
            ]);
        } catch (Throwable $e) {
            error_log('Seller notification insert skipped/failed: ' . $e->getMessage());
        }
    }
}

final class SellerApplicationController
{
    private SellerApplicationService $service;
    private SessionManager $sessions;

    public function __construct()
    {
        $this->sessions = new SessionManager();
    }

    private function applyCors(): void
    {
        if (function_exists('mithi_apply_cors')) {
            mithi_apply_cors();
        }
    }

    public function handle(): never
    {
        $this->applyCors();
        header('Cache-Control: no-store');
        try {
            $this->sessions->start();
            $database = Database::connect();
            $this->service = new SellerApplicationService(
                $database,
                new SellerApplicationRepository($database),
                new SellerApplicationUserRepository($database),
                new SellerApplicationDocumentStorage(getenv('SELLER_DOCUMENT_DIR') ?: '')
            );
            $user = $this->service->currentUser();
            $action = $_GET['action'] ?? $_POST['action'] ?? '';
            if (!is_string($action)) {
                throw new SellerApplicationApiException(400, 'Invalid action.');
            }

            if ($action === 'submit') {
                $this->requireMethod('POST');
                $this->sendJson($this->service->submit($user, $_POST, $_FILES));
            } elseif ($action === 'my_status') {
                $this->requireMethod('GET');
                $this->sendJson($this->service->myStatus($user));
            } elseif ($action === 'status') {
                $this->requireMethod('GET');
                $this->sendJson($this->service->status(
                    $user,
                    filter_var($_GET['id'] ?? null, FILTER_VALIDATE_INT) ?: 0
                ));
            } elseif ($action === 'admin_list') {
                $this->requireMethod('GET');
                $status = $_GET['status'] ?? null;
                if ($status !== null && !is_string($status)) {
                    throw new SellerApplicationApiException(422, 'Invalid application status filter.');
                }
                $this->sendJson($this->service->listForAdmin($user, $status));
            } elseif ($action === 'admin_document') {
                $this->requireMethod('GET');
                $applicationId = filter_var($_GET['id'] ?? null, FILTER_VALIDATE_INT) ?: 0;
                $type = $_GET['type'] ?? '';
                if (!is_string($type)) {
                    throw new SellerApplicationApiException(422, 'Invalid document request.');
                }
                $path = $this->service->documentForAdmin($user, $applicationId, $type);
                $mime = (new finfo(FILEINFO_MIME_TYPE))->file($path);
                if (!is_string($mime)) {
                    throw new RuntimeException('Could not determine document type.');
                }
                header('Content-Type: ' . $mime);
                header('Content-Disposition: attachment; filename="' . basename($path) . '"');
                header('X-Content-Type-Options: nosniff');
                readfile($path);
                exit;
            } elseif ($action === 'admin_decision') {
                $this->requireMethod('POST');
                $input = $this->readDecisionInput();
                $this->sendJson($this->service->decide(
                    $user,
                    filter_var($input['application_id'] ?? null, FILTER_VALIDATE_INT) ?: 0,
                    is_string($input['decision'] ?? null) ? $input['decision'] : '',
                    is_string($input['reason'] ?? null) ? $input['reason'] : null
                ));
            } else {
                throw new SellerApplicationApiException(404, 'Unknown seller application action.');
            }
        } catch (SellerApplicationApiException $error) {
            $this->sendJson([
                'status' => $error->httpStatus,
                'message' => $error->getMessage(),
                ...($error->details === [] ? [] : ['errors' => $error->details]),
            ], $error->httpStatus);
        } catch (Throwable $error) {
            error_log(sprintf(
                'Seller applications API error [%s]: %s in %s:%d',
                $error::class,
                $error->getMessage(),
                $error->getFile(),
                $error->getLine()
            ));
            $this->sendJson([
                'status' => 500,
                'message' => 'The request could not be completed. Please try again later.',
            ], 500);
        }
    }

    private function readDecisionInput(): array
    {
        $contentType = strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0]));
        if ($contentType === 'application/json') {
            $input = json_decode(file_get_contents('php://input'), true);
            if (!is_array($input)) {
                throw new SellerApplicationApiException(400, 'Malformed JSON request.');
            }
            return $input;
        }

        if ($contentType === 'application/x-www-form-urlencoded' || $contentType === 'multipart/form-data') {
            return $_POST;
        }

        throw new SellerApplicationApiException(415, 'Send JSON or form data.');
    }

    private function requireMethod(string $expected): void
    {
        if (($_SERVER['REQUEST_METHOD'] ?? '') !== $expected) {
            header('Allow: ' . $expected);
            throw new SellerApplicationApiException(405, "Use a {$expected} request.");
        }
    }

    private function sendJson(array $body, ?int $httpStatus = null): never
    {
        $status = $httpStatus ?? (int) ($body['status'] ?? 200);
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode($body, JSON_UNESCAPED_SLASHES);
        exit;
    }
}

(new SellerApplicationController())->handle();