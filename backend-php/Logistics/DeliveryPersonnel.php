<?php

declare(strict_types=1);

require_once __DIR__ . '/LogisticsAuth.php';

class DeliveryPersonnel
{
  private PDO $pdo;
  private LogisticsAuth $auth;

  private const VEHICLE_TYPES = [
    'motorcycle',
    'bicycle',
    'car',
    'van',
    'other'
  ];

  private const AVAILABILITY = [
    'available',
    'busy',
    'offline'
  ];

  private const EMPLOYMENT_STATUS = [
    'active',
    'inactive',
    'suspended'
  ];

  public function __construct(PDO $pdo)
  {
    $this->pdo = $pdo;
    $this->auth = new LogisticsAuth($pdo);
  }

  private function generateEmployeeCode(): string
  {
    return 'RDR-' . strtoupper(bin2hex(random_bytes(8)));
  }

  public function register(array $data): array
  {
    $this->auth->requireStaff();

    $firstName = trim((string) ($data['first_name'] ?? ''));
    $lastName = trim((string) ($data['last_name'] ?? ''));
    $email = strtolower(trim((string) ($data['email'] ?? '')));
    $password = (string) ($data['password'] ?? '');
    $phone = trim((string) ($data['phone'] ?? ''));
    $vehicleType = trim((string) ($data['vehicle_type'] ?? ''));
    $plateNumber = strtoupper(trim((string) ($data['plate_number'] ?? '')));

    // Validate rider information

    if (
      $firstName === '' ||
      $lastName === '' ||
      strlen($firstName) > 100 ||
      strlen($lastName) > 100
    ) {
      throw new RuntimeException(
        'Valid first name and last name are required.',
        422
      );
    }

    if (
      !filter_var($email, FILTER_VALIDATE_EMAIL) ||
      strlen($email) > 100
    ) {
      throw new RuntimeException(
        'Invalid email address.',
        422
      );
    }

    if (strlen($password) < 8 || strlen($password) > 72) {
      throw new RuntimeException(
        'Password must contain 8 to 72 bytes.',
        422
      );
    }

    // Normalize Philippine mobile number

    $phone = preg_replace('/[\s-]+/', '', $phone);

    if (preg_match('/^09\d{9}$/', $phone)) {
      $phone = '+63' . substr($phone, 1);
    } elseif (preg_match('/^9\d{9}$/', $phone)) {
      $phone = '+63' . $phone;
    } elseif (preg_match('/^639\d{9}$/', $phone)) {
      $phone = '+' . $phone;
    }

    if (!preg_match('/^\+639\d{9}$/', $phone)) {
      throw new RuntimeException(
        'Invalid Philippine mobile number.',
        422
      );
    }

    if (!in_array($vehicleType, self::VEHICLE_TYPES, true)) {
      throw new RuntimeException(
        'Invalid vehicle type.',
        422
      );
    }

    if (
      in_array($vehicleType, ['motorcycle', 'car', 'van'], true) &&
      $plateNumber === ''
    ) {
      throw new RuntimeException(
        'Plate number is required for this vehicle.',
        422
      );
    }

    if (strlen($plateNumber) > 20) {
      throw new RuntimeException(
        'Plate number is too long.',
        422
      );
    }

    // Check for an existing email address

    $stmt = $this->pdo->prepare(
      "SELECT id FROM users
             WHERE email = :email
             LIMIT 1"
    );

    $stmt->execute([
      'email' => $email
    ]);

    if ($stmt->fetch()) {
      throw new RuntimeException(
        'Email address is already registered.',
        409
      );
    }

    $passwordHash = password_hash(
      $password,
      PASSWORD_DEFAULT
    );

    $employeeCode = $this->generateEmployeeCode();

    $this->pdo->beginTransaction();

    try {
      // Create the rider's user account

      $stmt = $this->pdo->prepare(
        "INSERT INTO users (
                    first_name,
                    last_name,
                    email,
                    password_hash,
                    phone,
                    role,
                    status
                ) VALUES (
                    :first_name,
                    :last_name,
                    :email,
                    :password_hash,
                    :phone,
                    'rider',
                    'active'
                )"
      );

      $stmt->execute([
        'first_name' => $firstName,
        'last_name' => $lastName,
        'email' => $email,
        'password_hash' => $passwordHash,
        'phone' => $phone
      ]);

      $userId = (int) $this->pdo->lastInsertId();

      // Create the delivery personnel record

      $stmt = $this->pdo->prepare(
        "INSERT INTO delivery_personnel (
                    user_id,
                    employee_code,
                    vehicle_type,
                    plate_number,
                    availability,
                    employment_status
                ) VALUES (
                    :user_id,
                    :employee_code,
                    :vehicle_type,
                    :plate_number,
                    'offline',
                    'active'
                )"
      );

      $stmt->execute([
        'user_id' => $userId,
        'employee_code' => $employeeCode,
        'vehicle_type' => $vehicleType,
        'plate_number' => $plateNumber !== ''
          ? $plateNumber
          : null
      ]);

      $riderId = (int) $this->pdo->lastInsertId();

      $this->pdo->commit();

      return [
        'message' => 'Rider registered successfully.',
        'rider_id' => $riderId,
        'user_id' => $userId,
        'employee_code' => $employeeCode,
        'first_name' => $firstName,
        'last_name' => $lastName,
        'email' => $email,
        'phone' => $phone,
        'vehicle_type' => $vehicleType,
        'availability' => 'offline',
        'employment_status' => 'active'
      ];
    } catch (Throwable $e) {
      if ($this->pdo->inTransaction()) {
        $this->pdo->rollBack();
      }

      if (
        $e instanceof PDOException &&
        (string) $e->getCode() === '23000' &&
        (int) ($e->errorInfo[1] ?? 0) === 1062
      ) {
        throw new RuntimeException(
          'A registration identifier already exists.',
          409
        );
      }

      throw $e;
    }
  }


  public function getAll(array $filters = []): array
  {
    $this->auth->requireStaff();

    $search = trim((string) ($filters['search'] ?? ''));
    $availability = trim((string) ($filters['availability'] ?? ''));
    $employmentStatus = trim((string) ($filters['employment_status'] ?? ''));
    $vehicleType = trim((string) ($filters['vehicle_type'] ?? ''));

    $sql = "
        SELECT
            dp.id AS rider_id,
            dp.user_id,
            dp.employee_code,
            u.first_name,
            u.last_name,
            CONCAT(u.first_name, ' ', u.last_name) AS full_name,
            u.email,
            u.phone,
            u.status AS account_status,
            dp.vehicle_type,
            dp.plate_number,
            dp.availability,
            dp.employment_status,
            dp.created_at,
            dp.updated_at
        FROM delivery_personnel dp
        INNER JOIN users u
            ON u.id = dp.user_id
        WHERE u.role = 'rider'
    ";

    $params = [];

    // Search by name, email, phone, or employee code

    if ($search !== '') {
      $sql .= "
            AND (
                CONCAT(u.first_name, ' ', u.last_name) LIKE :search_name
                OR u.email LIKE :search_email
                OR u.phone LIKE :search_phone
                OR dp.employee_code LIKE :search_code
            )
        ";

      $params['search_name'] = '%' . $search . '%';
      $params['search_email'] = '%' . $search . '%';
      $params['search_phone'] = '%' . $search . '%';
      $params['search_code'] = '%' . $search . '%';
    }

    // Filter by availability

    if ($availability !== '') {
      if (!in_array($availability, self::AVAILABILITY, true)) {
        throw new RuntimeException(
          'Invalid availability filter.',
          422
        );
      }

      $sql .= " AND dp.availability = :availability";
      $params['availability'] = $availability;
    }

    // Filter by employment status

    if ($employmentStatus !== '') {
      if (!in_array($employmentStatus, self::EMPLOYMENT_STATUS, true)) {
        throw new RuntimeException(
          'Invalid employment status filter.',
          422
        );
      }

      $sql .= " AND dp.employment_status = :employment_status";
      $params['employment_status'] = $employmentStatus;
    }

    // Filter by vehicle type

    if ($vehicleType !== '') {
      if (!in_array($vehicleType, self::VEHICLE_TYPES, true)) {
        throw new RuntimeException(
          'Invalid vehicle type filter.',
          422
        );
      }

      $sql .= " AND dp.vehicle_type = :vehicle_type";
      $params['vehicle_type'] = $vehicleType;
    }

    $sql .= " ORDER BY dp.created_at DESC, dp.id DESC";

    $stmt = $this->pdo->prepare($sql);
    $stmt->execute($params);

    return $stmt->fetchAll(PDO::FETCH_ASSOC);
  }


  public function getById(int $riderId): array
  {
    $this->auth->requireStaff();

    if ($riderId <= 0) {
      throw new RuntimeException(
        'Invalid rider ID.',
        422
      );
    }

    $stmt = $this->pdo->prepare(
      "SELECT
            dp.id AS rider_id,
            dp.user_id,
            dp.employee_code,
            u.first_name,
            u.last_name,
            CONCAT(u.first_name, ' ', u.last_name) AS full_name,
            u.email,
            u.phone,
            u.status AS account_status,
            dp.vehicle_type,
            dp.plate_number,
            dp.availability,
            dp.employment_status,
            dp.created_at,
            dp.updated_at
         FROM delivery_personnel dp
         INNER JOIN users u
            ON u.id = dp.user_id
         WHERE dp.id = :rider_id
           AND u.role = 'rider'
         LIMIT 1"
    );

    $stmt->execute([
      'rider_id' => $riderId
    ]);

    $rider = $stmt->fetch(PDO::FETCH_ASSOC);

    if (!$rider) {
      throw new RuntimeException(
        'Rider not found.',
        404
      );
    }

    return $rider;
  }


public function update(int $riderId, array $data): array
{
    $this->auth->requireStaff();

    if ($riderId <= 0) {
        throw new RuntimeException(
            'Invalid rider ID.',
            422
        );
    }

    $this->pdo->beginTransaction();

    try {
        // Retrieve and lock the existing rider

        $stmt = $this->pdo->prepare(
            "SELECT
                dp.id AS rider_id,
                dp.user_id,
                u.first_name,
                u.last_name,
                u.email,
                u.phone,
                dp.vehicle_type,
                dp.plate_number
             FROM delivery_personnel dp
             INNER JOIN users u
                ON u.id = dp.user_id
             WHERE dp.id = :rider_id
               AND u.role = 'rider'
             FOR UPDATE"
        );

        $stmt->execute([
            'rider_id' => $riderId
        ]);

        $rider = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$rider) {
            throw new RuntimeException(
                'Rider not found.',
                404
            );
        }

        // Preserve existing values when fields are omitted

        $firstName = trim((string) (
            $data['first_name'] ?? $rider['first_name']
        ));

        $lastName = trim((string) (
            $data['last_name'] ?? $rider['last_name']
        ));

        $email = strtolower(trim((string) (
            $data['email'] ?? $rider['email']
        )));

        $phone = trim((string) (
            $data['phone'] ?? $rider['phone']
        ));

        $vehicleType = trim((string) (
            $data['vehicle_type'] ?? $rider['vehicle_type']
        ));

        $plateNumber = strtoupper(trim((string) (
            $data['plate_number'] ?? $rider['plate_number']
        )));

        // Validate personal information

        if (
            $firstName === '' ||
            $lastName === '' ||
            strlen($firstName) > 100 ||
            strlen($lastName) > 100
        ) {
            throw new RuntimeException(
                'Valid first name and last name are required.',
                422
            );
        }

        if (
            !filter_var($email, FILTER_VALIDATE_EMAIL) ||
            strlen($email) > 100
        ) {
            throw new RuntimeException(
                'Invalid email address.',
                422
            );
        }

        // Normalize Philippine mobile number

        $phone = preg_replace('/[\s-]+/', '', $phone);

        if (preg_match('/^09\d{9}$/', $phone)) {
            $phone = '+63' . substr($phone, 1);
        } elseif (preg_match('/^9\d{9}$/', $phone)) {
            $phone = '+63' . $phone;
        } elseif (preg_match('/^639\d{9}$/', $phone)) {
            $phone = '+' . $phone;
        }

        if (!preg_match('/^\+639\d{9}$/', $phone)) {
            throw new RuntimeException(
                'Invalid Philippine mobile number.',
                422
            );
        }

        // Validate vehicle information

        if (!in_array(
            $vehicleType,
            self::VEHICLE_TYPES,
            true
        )) {
            throw new RuntimeException(
                'Invalid vehicle type.',
                422
            );
        }

        if (
            in_array(
                $vehicleType,
                ['motorcycle', 'car', 'van'],
                true
            ) &&
            $plateNumber === ''
        ) {
            throw new RuntimeException(
                'Plate number is required for this vehicle.',
                422
            );
        }

        if (strlen($plateNumber) > 20) {
            throw new RuntimeException(
                'Plate number is too long.',
                422
            );
        }

        // Check if another user owns the email

        $stmt = $this->pdo->prepare(
            "SELECT id
             FROM users
             WHERE email = :email
               AND id != :user_id
             LIMIT 1"
        );

        $stmt->execute([
            'email' => $email,
            'user_id' => $rider['user_id']
        ]);

        if ($stmt->fetch()) {
            throw new RuntimeException(
                'Email address is already registered.',
                409
            );
        }

        // Update personal information

        $stmt = $this->pdo->prepare(
            "UPDATE users
             SET first_name = :first_name,
                 last_name = :last_name,
                 email = :email,
                 phone = :phone
             WHERE id = :user_id"
        );

        $stmt->execute([
            'first_name' => $firstName,
            'last_name' => $lastName,
            'email' => $email,
            'phone' => $phone,
            'user_id' => $rider['user_id']
        ]);

        // Update vehicle information

        $stmt = $this->pdo->prepare(
            "UPDATE delivery_personnel
             SET vehicle_type = :vehicle_type,
                 plate_number = :plate_number
             WHERE id = :rider_id"
        );

        $stmt->execute([
            'vehicle_type' => $vehicleType,
            'plate_number' => $plateNumber !== ''
                ? $plateNumber
                : null,
            'rider_id' => $riderId
        ]);

        $this->pdo->commit();

    } catch (Throwable $e) {
        if ($this->pdo->inTransaction()) {
            $this->pdo->rollBack();
        }

        if (
            $e instanceof PDOException &&
            (string) $e->getCode() === '23000' &&
            (int) ($e->errorInfo[1] ?? 0) === 1062
        ) {
            throw new RuntimeException(
                'Email address is already registered.',
                409
            );
        }

        throw $e;
    }

    return [
        'message' => 'Rider information updated successfully.',
        'rider' => $this->getById($riderId)
    ];
}


public function updateAvailability(
    int $riderId,
    string $availability
): array {
    $user = $this->auth->requireLogisticsUser();

    if ($riderId <= 0) {
        throw new RuntimeException(
            'Invalid rider ID.',
            422
        );
    }

    // Riders can only modify their own availability

    if ($user['role'] === 'rider') {
        $riderUser = $this->auth->requireRider();

        if ($riderUser['rider']['id'] !== $riderId) {
            throw new RuntimeException(
                'You cannot modify another rider.',
                403
            );
        }
    }

    // Busy is controlled by the assignment system

    if (!in_array(
        $availability,
        ['available', 'offline'],
        true
    )) {
        throw new RuntimeException(
            'Availability must be available or offline.',
            422
        );
    }

    $this->pdo->beginTransaction();

    try {
        // Retrieve and lock the rider record

        $stmt = $this->pdo->prepare(
            "SELECT
                dp.id,
                dp.availability,
                dp.employment_status,
                u.status AS account_status
             FROM delivery_personnel dp
             INNER JOIN users u
                ON u.id = dp.user_id
             WHERE dp.id = :rider_id
               AND u.role = 'rider'
             FOR UPDATE"
        );

        $stmt->execute([
            'rider_id' => $riderId
        ]);

        $rider = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$rider) {
            throw new RuntimeException(
                'Rider not found.',
                404
            );
        }

        if (
            $rider['employment_status'] !== 'active' ||
            $rider['account_status'] !== 'active'
        ) {
            throw new RuntimeException(
                'Rider account is inactive or suspended.',
                403
            );
        }

        // Check for active delivery assignments

        $stmt = $this->pdo->prepare(
            "SELECT COUNT(*)
             FROM delivery_assignments
             WHERE rider_id = :rider_id
               AND status IN ('assigned', 'accepted')"
        );

        $stmt->execute([
            'rider_id' => $riderId
        ]);

        $activeAssignments = (int) $stmt->fetchColumn();

        if ($activeAssignments > 0) {
            throw new RuntimeException(
                'Cannot change availability while handling an active delivery.',
                409
            );
        }

        // Update rider availability

        $stmt = $this->pdo->prepare(
            "UPDATE delivery_personnel
             SET availability = :availability
             WHERE id = :rider_id"
        );

        $stmt->execute([
            'availability' => $availability,
            'rider_id' => $riderId
        ]);

        $this->pdo->commit();

        return [
            'message' => 'Rider availability updated successfully.',
            'rider_id' => $riderId,
            'previous_availability' => $rider['availability'],
            'availability' => $availability
        ];

    } catch (Throwable $e) {
        if ($this->pdo->inTransaction()) {
            $this->pdo->rollBack();
        }

        throw $e;
    }
}


public function updateEmploymentStatus(
    int $riderId,
    string $employmentStatus
): array {
    $this->auth->requireStaff();

    if ($riderId <= 0) {
        throw new RuntimeException(
            'Invalid rider ID.',
            422
        );
    }

    if (!in_array(
        $employmentStatus,
        self::EMPLOYMENT_STATUS,
        true
    )) {
        throw new RuntimeException(
            'Invalid employment status.',
            422
        );
    }

    $this->pdo->beginTransaction();

    try {
        // Retrieve and lock the rider record

        $stmt = $this->pdo->prepare(
            "SELECT
                dp.id,
                dp.user_id,
                dp.availability,
                dp.employment_status,
                u.status AS account_status
             FROM delivery_personnel dp
             INNER JOIN users u
                ON u.id = dp.user_id
             WHERE dp.id = :rider_id
               AND u.role = 'rider'
             FOR UPDATE"
        );

        $stmt->execute([
            'rider_id' => $riderId
        ]);

        $rider = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$rider) {
            throw new RuntimeException(
                'Rider not found.',
                404
            );
        }

        if ($rider['account_status'] === 'deleted') {
            throw new RuntimeException(
                'Deleted accounts cannot be reactivated.',
                409
            );
        }

        // Check for active delivery assignments

        $stmt = $this->pdo->prepare(
            "SELECT COUNT(*)
             FROM delivery_assignments
             WHERE rider_id = :rider_id
               AND status IN ('assigned', 'accepted')"
        );

        $stmt->execute([
            'rider_id' => $riderId
        ]);

        $activeAssignments = (int) $stmt->fetchColumn();

        if (
            $employmentStatus !== 'active' &&
            $activeAssignments > 0
        ) {
            throw new RuntimeException(
                'Resolve or reassign active deliveries first.',
                409
            );
        }

        // Determine account status

        $accountStatus = $employmentStatus === 'active'
            ? 'active'
            : 'suspended';

        // Determine rider availability

        if ($employmentStatus !== 'active') {
            $availability = 'offline';
        } elseif ($activeAssignments > 0) {
            $availability = 'busy';
        } elseif ($rider['employment_status'] !== 'active') {
            $availability = 'offline';
        } else {
            $availability = $rider['availability'];
        }

        // Update delivery personnel

        $stmt = $this->pdo->prepare(
            "UPDATE delivery_personnel
             SET employment_status = :employment_status,
                 availability = :availability
             WHERE id = :rider_id"
        );

        $stmt->execute([
            'employment_status' => $employmentStatus,
            'availability' => $availability,
            'rider_id' => $riderId
        ]);

        // Synchronize the user account status

        $stmt = $this->pdo->prepare(
            "UPDATE users
             SET status = :status
             WHERE id = :user_id"
        );

        $stmt->execute([
            'status' => $accountStatus,
            'user_id' => $rider['user_id']
        ]);

        $this->pdo->commit();

        return [
            'message' => 'Employment status updated successfully.',
            'rider_id' => $riderId,
            'previous_status' => $rider['employment_status'],
            'employment_status' => $employmentStatus,
            'account_status' => $accountStatus,
            'availability' => $availability
        ];

    } catch (Throwable $e) {
        if ($this->pdo->inTransaction()) {
            $this->pdo->rollBack();
        }

        throw $e;
    }
}


}
