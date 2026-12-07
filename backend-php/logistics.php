<?php

declare(strict_types=1);

require_once __DIR__ . '/database.php';
require_once __DIR__ . '/Logistics/DeliveryPersonnel.php';
require_once __DIR__ . '/Logistics/DeliveryAssignmentService.php';
require_once __DIR__ . '/Logistics/DeliveryReportingService.php';

final class LogisticsController
{
    private LogisticsAuth $auth;
    private DeliveryPersonnel $personnel;
    private DeliveryAssignmentService $workflow;
    private DeliveryReportingService $reports;

    public function __construct(PDO $db)
    {
        $this->auth = new LogisticsAuth($db);
        $this->personnel = new DeliveryPersonnel($db);
        $this->workflow = new DeliveryAssignmentService($db);
        $this->reports = new DeliveryReportingService($db);
    }

    public function run(string $method): never
    {
        if ($method === 'GET') {
            $action = $this->text($_GET, 'action', 40) ?? '';
            $this->read($action);
        }
        $this->auth->requireLogisticsUser();
        $this->csrf();
        $body = $this->body();
        $action = $this->text($body, 'action', 40) ?? '';
        $this->mutate($action, $body);
    }

    private function read(string $action): never
    {
        $this->auth->requireLogisticsUser();
        if ($action === 'csrf') {
            $this->requireCookieSession();
            $_SESSION['csrf_token'] ??= bin2hex(random_bytes(32));
            self::send(200, ['csrf_token' => $_SESSION['csrf_token']]);
        }
        if ($action === 'history') {
            self::send(200, $this->workflow->history($this->id($_GET,'delivery_id')));
        }
        if ($action === 'proof') {
            self::send(200, $this->workflow->proofDetails($this->id($_GET,'delivery_id')));
        }
        if ($action === 'proof_photo') {
            $this->photo($this->id($_GET,'delivery_id'));
        }
        if ($action === 'rider_attempts') {
            self::send(200, $this->workflow->riderAttempts());
        }
        if ($action === 'rider_profile' || $action === 'rider_shipments') {
            self::send(200, $action === 'rider_profile' ? $this->auth->requireRider() : $this->workflow->riderShipments());
        }
        $this->auth->requireStaff();
        $page = $this->id($_GET, 'page', 1);
        $limit = $this->id($_GET, 'limit', 50);
        $filters = array_intersect_key($_GET, array_flip(['from','to','status','delivery_id','failed_only','q']));
        $data = match ($action) {
            'dashboard' => $this->reports->dashboard($filters),
            'reports' => $this->reports->report($filters),
            'shipments' => $this->reports->shipments($filters,$page,$limit),
            'shipment' => $this->reports->details($this->id($_GET,'delivery_id')),
            'attempts' => $this->reports->attempts($filters,$page,$limit),
            'ready_shipments' => $this->workflow->readyShipments(),
            'available_riders' => $this->workflow->availableRiders(),
            'personnel' => $this->personnel->getAll($this->personnelFilters()),
            'personnel_detail' => $this->personnel->getById($this->id($_GET,'rider_id')),
            default => throw new RuntimeException('Unknown logistics action.', 404),
        };
        self::send(200, $data);
    }

    private function mutate(string $action, array $body): never
    {
        if (in_array($action, ['register','update_personnel','employment','assign','cancel_assignment','reassign','schedule_retry','retry'], true)) {
            $this->auth->requireStaff();
            $data = match ($action) {
                'register' => $this->personnel->register($this->personnelFields($body)),
                'update_personnel' => $this->personnel->update($this->id($body,'rider_id'),$this->personnelFields($body)),
                'employment' => $this->personnel->updateEmploymentStatus($this->id($body,'rider_id'),$this->requiredText($body,'employment_status',32)),
                'assign' => $this->workflow->assign($this->id($body,'delivery_id'),$this->id($body,'rider_id')),
                'cancel_assignment' => $this->workflow->cancel($this->id($body,'assignment_id'),$this->text($body,'remarks',500)),
                'reassign' => $this->workflow->reassign($this->id($body,'assignment_id'),$this->id($body,'rider_id'),$this->text($body,'remarks',500)),
                'schedule_retry' => $this->workflow->scheduleRetry($this->id($body,'delivery_id'),$this->requiredText($body,'retry_at',19)),
                'retry' => $this->workflow->retry($this->id($body,'delivery_id')),
            };
            self::send($action === 'register' ? 201 : 200,$data);
        }
        $actor = $this->auth->requireRider();
        $data = match ($action) {
            'availability' => $this->personnel->updateAvailability($actor['rider']['id'],$this->requiredText($body,'availability',32)),
            'accept','reject' => $this->workflow->respond($this->id($body,'assignment_id'),$action==='accept',$this->text($body,'remarks',500)),
            'pickup','out_for_delivery' => $this->workflow->advance($this->id($body,'delivery_id'),$action==='pickup'?'picked_up':'out_for_delivery'),
            'location' => $this->location($body),
            'complete' => $this->workflow->complete(
                $this->id($body,'delivery_id'),$this->requiredText($body,'recipient',150),$_FILES['photo'] ?? [],
                $this->integer($body,'collected_centavos',0),$this->storage(),$this->text($body,'remarks',500)
            ),
            'fail' => $this->workflow->fail(
                $this->id($body,'delivery_id'),$this->requiredText($body,'reason',32),$this->text($body,'remarks',500),$this->text($body,'retry_at',19)
            ),
            default => throw new RuntimeException('Unknown logistics action.', 404),
        };
        self::send(200, $data);
    }

    private function photo(int $id): never
    {
        $proof = $this->workflow->proof($id,$this->storage());
        header('Content-Type: ' . $proof['content_type']);
        header('Content-Disposition: attachment; filename="delivery-proof.' . match($proof['content_type']) {
            'image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp',
        } . '"');
        header('X-Content-Type-Options: nosniff');
        header('Content-Length: ' . strlen($proof['bytes']));
        echo $proof['bytes'];
        exit;
    }

    private function storage(): DeliveryProofStorage
    {
        $path = getenv('MITHI_DELIVERY_PROOF_DIR', true);
        // Reuse the private fixture directory in the local integration environment only.
        if ($path === false && getenv('MITHI_DB_MODE',true) === 'integration-test' && DIRECTORY_SEPARATOR === '\\') {
            $local = getenv('LOCALAPPDATA',true);
            if (is_string($local) && $local !== '') $path = $local . '/Mithi-Integration-Proofs';
        }
        if (!is_string($path) || $path === '') throw new RuntimeException('Private proof storage is unavailable.');
        return new DeliveryProofStorage($path);
    }

    private function location(array $body): array
    {
        $id = $this->id($body,'delivery_id');
        $lat = $body['latitude'] ?? null;
        $lng = $body['longitude'] ?? null;
        if (!is_numeric($lat) || !is_numeric($lng)) throw new RuntimeException('Coordinates are required.',422);
        $this->workflow->updateLocation($id,(float)$lat,(float)$lng);
        return ['delivery_id' => $id];
    }

    private function personnelFilters(): array
    {
        $filters = [];
        foreach (['availability','employment_status','vehicle_type','search'] as $key) {
            $filters[$key] = $this->text($_GET,$key,120);
        }
        return $filters;
    }

    private function personnelFields(array $body): array
    {
        $data = array_intersect_key($body,array_flip(['first_name','last_name','email','password','phone','vehicle_type','plate_number']));
        foreach ($data as $value) {
            if (!is_string($value)) throw new RuntimeException('Personnel details must be text.',422);
        }
        return $data;
    }

    private function requireCookieSession(): void
    {
        if (isset($_SESSION['bearer_expires_at'])) throw new RuntimeException('Sign in again to change logistics records.',403);
    }

    private function csrf(): void
    {
        $this->requireCookieSession();
        $stored = $_SESSION['csrf_token'] ?? '';
        $sent = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
        if (!is_string($stored) || !is_string($sent) || $stored === '' || !hash_equals($stored,$sent)) {
            throw new RuntimeException('Refresh your session before changing logistics records.',403);
        }
    }

    private function body(): array
    {
        $type = strtolower(trim(explode(';',$_SERVER['CONTENT_TYPE'] ?? '',2)[0]));
        if ($type==='multipart/form-data') {
            if ((int)($_SERVER['CONTENT_LENGTH'] ?? 0) > 6*1024*1024) throw new RuntimeException('Upload is too large.',413);
            return $_POST;
        }
        if ($type!=='application/json') throw new RuntimeException('Send JSON or multipart form data.',415);
        $raw=file_get_contents('php://input',false,null,0,16385);
        if ($raw===false || strlen($raw)>16384) throw new RuntimeException('Request is too large.',413);
        $value=json_decode($raw);
        if (!$value instanceof stdClass) throw new RuntimeException('Expected a JSON object.',400);
        return (array)$value;
    }

    private function id(array $input,string $key,?int $fallback=null): int
    {
        if (!array_key_exists($key,$input) && $fallback!==null) return $fallback;
        return $this->integer($input,$key,1);
    }

    private function integer(array $input,string $key,int $min): int
    {
        $value=$input[$key]??null;
        $number=is_int($value)||is_string($value) ? filter_var($value,FILTER_VALIDATE_INT,['options'=>['min_range'=>$min]]) : false;
        if ($number===false) throw new RuntimeException('Invalid ' . $key . '.',422);
        return $number;
    }

    private function text(array $input,string $key,int $limit): ?string
    {
        $value=$input[$key]??null;
        if ($value===null) return null;
        if (!is_string($value)||strlen($value)>$limit||preg_match('//u',$value)!==1) throw new RuntimeException('Invalid ' . $key . '.',422);
        return trim($value);
    }

    private function requiredText(array $input,string $key,int $limit): string
    {
        $value=$this->text($input,$key,$limit);
        if ($value===null || $value==='') throw new RuntimeException('Missing ' . $key . '.',422);
        return $value;
    }

    public static function send(int $status,mixed $data=null,?string $error=null): never
    {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode($error===null ? ['success'=>true,'data'=>$data] : ['success'=>false,'message'=>$error,'data'=>null], JSON_INVALID_UTF8_SUBSTITUTE);
        exit;
    }
}

header('Cache-Control: no-store');
$method=$_SERVER['REQUEST_METHOD']??'';
if (!in_array($method,['GET','POST'],true)) {
    header('Allow: GET, POST');
    LogisticsController::send(405,null,'Use GET or POST.');
}
try {
    (new LogisticsController(Database::connect()))->run($method);
} catch (Throwable $error) {
    $status = (int)$error->getCode();
    if ($error instanceof RuntimeException && !$error instanceof PDOException
        && in_array($status,[400,401,403,404,409,413,415,422],true)) {
        LogisticsController::send($status,null,$error->getMessage());
    }
    error_log('Logistics request failed: ' . get_class($error));
    LogisticsController::send(500,null,'Logistics request could not be completed.');
}
