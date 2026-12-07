<?php
declare(strict_types=1);

require_once __DIR__ . '/database.php';
require_once __DIR__ . '/Auth.php';

function notificationsRespond(int $status, array $body): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($body, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

try {
    $sessions = new SessionManager();
    $sessions->start();
    $userId = filter_var($_SESSION['user_id'] ?? null, FILTER_VALIDATE_INT);
    if ($userId === false || $userId === null || $userId <= 0) {
        notificationsRespond(401, ['success' => false, 'message' => 'Please log in first.', 'data' => []]);
    }
    $userId = (int) $userId;

    $pdo = Database::connect();
    if ($sessions->activeUserId($pdo) === null) {
        notificationsRespond(401, ['success' => false, 'message' => 'Please log in first.', 'data' => []]);
    }
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

    if ($method === 'POST') {
        $input = json_decode(file_get_contents('php://input'), true);
        $action = is_array($input) ? ($input['action'] ?? '') : '';

        if ($action === 'read_all') {
            $pdo->prepare('UPDATE notifications SET is_read = 1 WHERE user_id = :user_id')
                ->execute(['user_id' => $userId]);
        } elseif ($action === 'read') {
            $id = filter_var($input['id'] ?? null, FILTER_VALIDATE_INT);
            if ($id === false || $id === null || $id <= 0) {
                notificationsRespond(422, ['success' => false, 'message' => 'Invalid notification id.', 'data' => []]);
            }
            $pdo->prepare('UPDATE notifications SET is_read = 1 WHERE id = :id AND user_id = :user_id')
                ->execute(['id' => $id, 'user_id' => $userId]);
        } else {
            notificationsRespond(400, ['success' => false, 'message' => 'Invalid notification action.', 'data' => []]);
        }
    }

    $stmt = $pdo->prepare("
        SELECT id, title, message, kind, is_read, created_at
        FROM notifications
        WHERE user_id = :user_id
        ORDER BY created_at DESC, id DESC
        LIMIT 100
    ");
    $stmt->execute(['user_id' => $userId]);
    $rows = $stmt->fetchAll();

    $data = array_map(static fn(array $row): array => [
        'id' => (int) $row['id'],
        'title' => $row['title'],
        'message' => $row['message'],
        'kind' => $row['kind'],
        'is_read' => (bool) $row['is_read'],
        'created_at' => $row['created_at'],
    ], $rows);

    $unread = count(array_filter($data, static fn(array $n): bool => !$n['is_read']));

    notificationsRespond(200, [
        'success' => true,
        'message' => $data === [] ? 'You have no notifications.' : 'Notifications loaded.',
        'unread' => $unread,
        'data' => $data,
    ]);
} catch (Throwable $error) {
    error_log('Notifications error: ' . $error->getMessage());
    notificationsRespond(500, [
        'success' => false,
        'message' => 'Notifications are temporarily unavailable.',
        'data' => [],
    ]);
}
