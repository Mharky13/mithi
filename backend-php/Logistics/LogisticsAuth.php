<?php

declare(strict_types=1);

require_once __DIR__ . '/../Auth.php';

class LogisticsAuth
{
    private PDO $pdo;

    private const STAFF_ROLES = [
        'admin',
        'logistics_staff'
    ];

    private const LOGISTICS_ROLES = [
        'admin',
        'logistics_staff',
        'rider'
    ];

    public function __construct(PDO $pdo)
    {
        $this->pdo = $pdo;

        $sessionManager = new SessionManager();
        $sessionManager->start();
    }
    public function requireAuthenticatedUser(): array
    {
        $userId = (int) ($_SESSION['user_id'] ?? 0);

        if ($userId <= 0) {
            throw new RuntimeException(
                'Authentication required.',
                401
            );
        }

        $stmt = $this->pdo->prepare(
            "SELECT id, first_name, last_name,
                    email, role, status
             FROM users
             WHERE id = :id
             LIMIT 1"
        );

        $stmt->execute([
            'id' => $userId
        ]);

        $user = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$user || $user['status'] !== 'active') {
            throw new RuntimeException(
                'Account is unavailable or inactive.',
                403
            );
        }

        $user['id'] = (int) $user['id'];

        return $user;
    }

    public function requireRole(array $allowedRoles): array
    {
        $user = $this->requireAuthenticatedUser();

        if (!in_array($user['role'], $allowedRoles, true)) {
            throw new RuntimeException(
                'You do not have permission to perform this action.',
                403
            );
        }

        return $user;
    }

    public function requireAdmin(): array
    {
        return $this->requireRole(['admin']);
    }

    public function requireStaff(): array
    {
        return $this->requireRole(self::STAFF_ROLES);
    }

    public function requireLogisticsUser(): array
    {
        return $this->requireRole(self::LOGISTICS_ROLES);
    }

    public function requireRider(): array
    {
        $user = $this->requireRole(['rider']);

        $stmt = $this->pdo->prepare(
            "SELECT id, user_id, employee_code,
                    vehicle_type, plate_number,
                    availability, employment_status
             FROM delivery_personnel
             WHERE user_id = :user_id
             LIMIT 1"
        );

        $stmt->execute([
            'user_id' => $user['id']
        ]);

        $rider = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$rider || $rider['employment_status'] !== 'active') {
            throw new RuntimeException(
                'Rider account is unavailable or inactive.',
                403
            );
        }

        $rider['id'] = (int) $rider['id'];
        $rider['user_id'] = (int) $rider['user_id'];

        $user['rider'] = $rider;

        return $user;
    }
}
