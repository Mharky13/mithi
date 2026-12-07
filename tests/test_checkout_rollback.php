<?php
declare(strict_types=1);
ob_start();
if (PHP_SAPI !== 'cli') exit(1);
date_default_timezone_set('UTC');
$pdo = null; $cart = null; $coupon = null; $trigger = null; $tmp = null; $beforeFixtures = null; $exit = 1;
function check(bool $ok, string $label): void { if (!$ok) throw new RuntimeException($label); echo "[PASS] $label\n"; }
function snapshot(PDO $pdo): array {
    $out = [];
    foreach (['orders','order_items','inventory','payments','deliveries','delivery_items','delivery_status_history','order_status_history','carts','cart_items','coupons','coupon_redemptions','addresses','notifications'] as $t) {
        $r = $pdo->query("CHECKSUM TABLE `$t` EXTENDED")->fetch(PDO::FETCH_NUM);
        if (!isset($r[1]) || !is_numeric($r[1])) throw new RuntimeException("Cannot checksum $t");
        $out[$t] = (string)$r[1];
    }
    return $out;
}
try {
    $pdo = new PDO('mysql:host=127.0.0.1;port=3306;dbname=mithi_shipments_test;charset=utf8mb4','root','',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>true]);
    $connection = $pdo->query('SELECT DATABASE() AS db, @@port AS port')->fetch();
    check(
        $connection['db'] === 'mithi_shipments_test'
        && (int) $connection['port'] === 3306
        && str_starts_with($pdo->getAttribute(PDO::ATTR_CONNECTION_STATUS), '127.0.0.1 via TCP/IP'),
        'Isolated local database'
    );
    $pdo->exec("SET time_zone = '+00:00'");
    $root = dirname(__DIR__).'/backend-php';
    $tmp = sys_get_temp_dir().'/mithi_rollback_'.bin2hex(random_bytes(8));
    if (!mkdir($tmp.'/Logistics',0700,true)) throw new RuntimeException('Cannot create temporary directory');
    foreach (['Auth.php','Logistics/LogisticsAuth.php','Logistics/DeliveryFeeCalculator.php','Logistics/DeliveryService.php'] as $f) {
        if (!copy($root.'/'.$f,$tmp.'/'.$f)) throw new RuntimeException("Cannot copy $f");
    }
    // Never load the production connector in this test.
    file_put_contents($tmp.'/database.php', <<<'STUB'
<?php
final class Database {
    public static function ensureAddressDetails(PDO $pdo): bool {
        if ($pdo->inTransaction() || $pdo->query('SELECT DATABASE()')->fetchColumn() !== 'mithi_shipments_test') throw new RuntimeException('Unsafe schema helper invocation');
        $cols = $pdo->query('SHOW COLUMNS FROM addresses')->fetchAll(PDO::FETCH_COLUMN);
        foreach (['house_no','subdivision','landmark','preferred_payment'] as $c) if (!in_array($c,$cols,true)) throw new RuntimeException('Missing address column');
        return true;
    }
    public static function connect(): PDO { throw new RuntimeException('Unexpected database connection'); }
}
STUB
    );
    $source = file_get_contents($root.'/checkout.php');
    if ($source === false) throw new RuntimeException('Cannot read checkout');
    // Keep the runtime guard in the copied class and change only its local fixture identifiers.
    $gateStart = strpos($source, '    private function multiSellerShipmentsEnabled(): bool');
    $gateEnd = $gateStart === false ? false : strpos($source, '    public function __construct(', $gateStart);
    if ($gateStart === false || $gateEnd === false) throw new RuntimeException('Unexpected feature gate layout');
    $gate = substr($source, $gateStart, $gateEnd - $gateStart);
    $gate = str_replace("dirname(__DIR__) . '/.env.local'", "__DIR__ . '/isolated-test.marker'", $gate, $markerCount);
    $gate = str_replace("'mithi_dev'", "'mithi_shipments_test'", $gate, $schemaCount);
    if ($markerCount !== 1 || $schemaCount !== 2) throw new RuntimeException('Unexpected feature gate configuration');
    $source = substr_replace($source, $gate, $gateStart, $gateEnd - $gateStart);
    $source = str_replace('(new CheckoutController(new SessionManager()))->handle();','',$source,$n);
    if ($n !== 1) throw new RuntimeException('Unexpected checkout entry point');
    file_put_contents($tmp.'/checkout.php',$source);
    require $tmp.'/checkout.php';
    session_save_path($tmp);
    (new SessionManager())->start(); $_SESSION['user_id']=1; $_SESSION['user_role']='customer';
    $processor = new CheckoutProcessor($pdo);
    $gateMethod = new ReflectionMethod($processor, 'multiSellerShipmentsEnabled');
    putenv('MITHI_MULTI_SELLER_SHIPMENTS');
    check($gateMethod->invoke($processor) === false, 'Runtime feature gate defaults to disabled');
    putenv('MITHI_MULTI_SELLER_SHIPMENTS=1');
    putenv('DB_HOST=127.0.0.1');
    putenv('DB_PORT=3306');
    putenv('DB_NAME=mithi_shipments_test');
    putenv('DB_USER=root');
    $rejected = false;
    try {
        $gateMethod->invoke($processor);
    } catch (RuntimeException $error) {
        $rejected = $error->getMessage() === 'Unsafe multi-seller shipment configuration.';
    }
    check($rejected, 'Runtime feature gate rejects missing isolated marker');
    if (!touch($tmp.'/isolated-test.marker')) throw new RuntimeException('Cannot create isolated marker');
    putenv('DB_NAME=invalid_test_database');
    $rejected = false;
    try {
        $gateMethod->invoke($processor);
    } catch (RuntimeException $error) {
        $rejected = $error->getMessage() === 'Unsafe multi-seller shipment configuration.';
    }
    check($rejected, 'Runtime feature gate rejects a mismatched database setting');
    putenv('DB_NAME=mithi_shipments_test');
    check($gateMethod->invoke($processor) === true, 'Runtime feature gate accepts only the configured isolated fixture');
    $beforeFixtures = snapshot($pdo);
    $pdo->prepare("INSERT INTO carts (user_id,name,session_token,status) VALUES (1,?,?,'active')")->execute(['Rollback test',bin2hex(random_bytes(32))]);
    $cart=(int)$pdo->lastInsertId();
    $s=$pdo->prepare('INSERT INTO cart_items (cart_id,product_id,variant_id,quantity,unit_price) VALUES (?,?,?,?,?)');
    $s->execute([$cart,2,2,2,'450.50']); $s->execute([$cart,6,6,1,'599.99']);
    $code='ROLLBACK-'.bin2hex(random_bytes(8));
    $id=(int)$pdo->query('SELECT COALESCE(MAX(id),0)+1 FROM coupons')->fetchColumn();
    $pdo->prepare("INSERT INTO coupons (id,code,type,value,min_subtotal,starts_at,ends_at,usage_limit,used_count,is_active) VALUES (?,?,'fixed',50,0,UTC_TIMESTAMP()-INTERVAL 1 DAY,UTC_TIMESTAMP()+INTERVAL 1 DAY,10,0,1)")->execute([$id,$code]); $coupon=$id;
    $ship=['first_name'=>'Test','last_name'=>'Customer','name'=>'Test Customer','phone'=>'+639000000001','street'=>'Test Street','city'=>'Olongapo','province'=>'Zambales','region'=>'Central Luzon','barangay'=>'East Tapinac','postalCode'=>'2200'];
    $ids=$pdo->query("SELECT id FROM cart_items WHERE cart_id=$cart ORDER BY id")->fetchAll(PDO::FETCH_COLUMN);
    $quote=$processor->quote(1,$cart,$ids,'Zambales','Central Luzon');
    check(abs((float)$quote['shipping_fee']-130)<0.001,'Expected shipping quote');
    $baseline=snapshot($pdo);
    foreach (['shipment','coupon'] as $stage) {
        $name='rb_test_'.bin2hex(random_bytes(6));
        $pdo->exec('SET @rb_reached = 0');
        if ($stage==='shipment') {
            $sql="CREATE TRIGGER `$name` BEFORE INSERT ON deliveries FOR EACH ROW BEGIN IF NEW.store_id=2 THEN SET @rb_reached=1; SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Injected second shipment failure'; END IF; END";
        } else {
            $sql="CREATE TRIGGER `$name` BEFORE UPDATE ON coupons FOR EACH ROW BEGIN IF OLD.id=$coupon THEN SET @rb_reached=1; SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Injected late coupon failure'; END IF; END";
        }
        $pdo->exec($sql); $trigger=$name;
        $result=$processor->process(1,$ship,'cod',$code,$ids,$cart,130.0);
        check((int)$pdo->query('SELECT @rb_reached')->fetchColumn()===1,"Injected $stage failure reached");
        check(($result['success']??true)===false && !$pdo->inTransaction(),"$stage checkout rejected and transaction closed");
        $after=snapshot($pdo);
        foreach ($baseline as $table=>$hash) check($after[$table]===$hash,"$stage rollback: $table unchanged");
        $pdo->exec("DROP TRIGGER `$trigger`"); $trigger=null;
    }
    $exit=0;
} catch(Throwable $e) { fwrite(STDERR,"[FAIL] ".$e->getMessage()."\n"); }
finally {
    try {
        if ($pdo) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            if ($trigger!==null) $pdo->exec("DROP TRIGGER `$trigger`");
            if ($cart!==null) { $pdo->prepare('DELETE FROM cart_items WHERE cart_id=?')->execute([$cart]); $pdo->prepare('DELETE FROM carts WHERE id=?')->execute([$cart]); }
            if ($coupon!==null) $pdo->prepare('DELETE FROM coupons WHERE id=? AND used_count=0')->execute([$coupon]);
            if ($beforeFixtures!==null) check(snapshot($pdo) === $beforeFixtures, 'Isolated fixture cleanup restores all checksums');
        }
        if ($tmp!==null && is_dir($tmp)) {
            if (session_status() === PHP_SESSION_ACTIVE) session_destroy();
            foreach (glob($tmp.'/Logistics/*')?:[] as $f) unlink($f);
            rmdir($tmp.'/Logistics');
            foreach (glob($tmp.'/*')?:[] as $f) unlink($f);
            rmdir($tmp);
        }
    } catch(Throwable $e) { fwrite(STDERR,"[FAIL] Cleanup: ".$e->getMessage()."\n"); $exit=1; }
}
if ($exit===0) echo "ALL CHECKOUT ROLLBACK TESTS PASSED\n";
exit($exit);
