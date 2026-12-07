<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli' || getenv('MITHI_DB_MODE', true) !== 'integration-test') exit(1);
require_once __DIR__.'/../backend-php/database.php';
ob_start();
require_once __DIR__.'/../backend-php/OrderDeliveryUpdater.php';
require_once __DIR__.'/../backend-php/Logistics/DeliveryService.php';
function check(bool $ok,string $name): void { if (!$ok) throw new LogicException($name); echo "[PASS] $name\n"; }
function reject(callable $fn,int $code,string $name): void { try {$fn();} catch(RuntimeException $e){check($e->getCode()===$code,$name);return;} throw new LogicException($name.' unexpectedly accepted'); }
function scalar(PDO $p,string $sql,array $args=[]): mixed {$s=$p->prepare($sql);$s->execute($args);return $s->fetchColumn();}
$pdo=null;$ids=[];$numbers=[];$exit=0;
try {
 $pdo=Database::connect();
 check(scalar($pdo,'SELECT DATABASE()')==='mithi_integration_test','Isolated database');
 $pdo->exec("SET time_zone = '+00:00'");
 $service=new DeliveryService($pdo);
 check(session_status()===PHP_SESSION_ACTIVE,'Session initialized');
 $_SESSION['user_id']=1;
 $pdo->beginTransaction();
 foreach([false,true] as $multi){
  $id=(int)scalar($pdo,'SELECT COALESCE(MAX(id),0)+1 FROM orders');
  $no='TEST-UPD-'.bin2hex(random_bytes(8));
  $subtotal=$multi?1500.99:901; $fee=$multi?130:60; $total=$subtotal+$fee;
  $pdo->prepare("INSERT INTO orders (id,order_no,user_id,status,subtotal,discount,shipping_fee,tax,total,ship_name,ship_phone,ship_region,ship_province,ship_city,ship_barangay,ship_street,payment_status) VALUES (?,?,1,'pending',?,0,?,0,?,'Test Customer','00000000000','Central Luzon','Zambales','Olongapo','Test','Test Street','unpaid')")->execute([$id,$no,$subtotal,$fee,$total]);
  $ids[]=$id;$numbers[]=$no;
  $item=(int)scalar($pdo,'SELECT COALESCE(MAX(id),0)+1 FROM order_items');
  $s=$pdo->prepare('INSERT INTO order_items (id,order_id,product_id,product_name,unit_price,quantity,subtotal) VALUES (?,?,?,?,?,?,?)');
  $s->execute([$item,$id,2,'Wooden Tray',450.50,2,901]);
  if($multi)$s->execute([$item+1,$id,6,'Leather Wallet',599.99,1,599.99]);
  $pay=(int)scalar($pdo,'SELECT COALESCE(MAX(id),0)+1 FROM payments');
  $pdo->prepare("INSERT INTO payments (id,order_id,method,amount,status) VALUES (?,?,'cod',?,'pending')")->execute([$pay,$id,$total]);
  if($multi){$quote=(new DeliveryFeeCalculator($pdo))->calculateMultiSeller([['store_id'=>1,'unit_price'=>450.50,'quantity'=>2],['store_id'=>2,'unit_price'=>599.99,'quantity'=>1]],['region'=>'Central Luzon','province'=>'Zambales']);$shipments=$service->createShipments($id,$quote);}else{$pdo->prepare("INSERT INTO deliveries (order_id,status) VALUES (?,'preparing')")->execute([$id]);}
 }
 $pdo->commit();
 [$legacy,$multiId]=$ids; [$legacyNo,$multiNo]=$numbers;
 reject(fn()=>OrderDeliveryUpdater::update($pdo,$legacyNo,'shipped','','','',1),409,'Skipped transition rejected');
 reject(fn()=>OrderDeliveryUpdater::update($pdo,$legacyNo,'to_ship','','','',2),403,'Unauthorized seller rejected');
 $shared=(string)scalar($pdo,'SELECT order_no FROM orders WHERE id=1');
 reject(fn()=>OrderDeliveryUpdater::update($pdo,$shared,'to_ship','','','',1),403,'Legacy shared order rejected');
 $r=OrderDeliveryUpdater::update($pdo,$legacyNo,'to_ship','','','',1);
 check($r['status']==='to_ship' && scalar($pdo,'SELECT status FROM deliveries WHERE order_id=?',[$legacy])==='pending','Valid first transition');
 check($r['sms']==='disabled' && $r['dispatch_sync']==='disabled','External integrations disabled');
 OrderDeliveryUpdater::update($pdo,$legacyNo,'to_ship','','','',1);
 check((int)scalar($pdo,'SELECT COUNT(*) FROM order_status_history WHERE order_id=?',[$legacy])===1,'Duplicate update does not append history');
 OrderDeliveryUpdater::update($pdo,$legacyNo,'shipped','Test Courier','TEST-'.bin2hex(random_bytes(8)),'',1);
 reject(fn()=>OrderDeliveryUpdater::update($pdo,$legacyNo,'to_ship','','','',1),409,'Backward transition rejected');
 reject(fn()=>OrderDeliveryUpdater::update($pdo,$legacyNo,'out_for_delivery','','','',1),403,'Seller courier transition rejected');
 OrderDeliveryUpdater::update($pdo,$legacyNo,'out_for_delivery');
 OrderDeliveryUpdater::update($pdo,$legacyNo,'delivered');
 check(scalar($pdo,'SELECT status FROM orders WHERE id=?',[$legacy])==='delivered' && scalar($pdo,'SELECT status FROM deliveries WHERE order_id=?',[$legacy])==='delivered','Valid full progression');
 check(scalar($pdo,'SELECT payment_status FROM orders WHERE id=?',[$legacy])==='unpaid' && scalar($pdo,'SELECT status FROM payments WHERE order_id=?',[$legacy])==='pending','No automatic payment completion');
 check((int)scalar($pdo,'SELECT COUNT(*) FROM order_status_history WHERE order_id=?',[$legacy])===4,'Four history records');
 check((int)scalar($pdo,'SELECT COUNT(*) FROM notifications WHERE title=?',['Order update ('.$legacyNo.')'])===4,'Four notifications');
 reject(fn()=>OrderDeliveryUpdater::update($pdo,$multiNo,'to_ship','','','',1),409,'Order-wide update blocked for shipments');
 $a=(int)$shipments[0]['id'];$b=(int)$shipments[1]['id'];
 $_SESSION['user_id']=3;
 reject(fn()=>OrderDeliveryUpdater::markShipmentReady($pdo,$b),404,'Other seller shipment denied');
 OrderDeliveryUpdater::markShipmentReady($pdo,$a);
 check(scalar($pdo,'SELECT status FROM deliveries WHERE id=?',[$a])==='ready_for_pickup' && scalar($pdo,'SELECT status FROM deliveries WHERE id=?',[$b])==='preparing','Independent shipment readiness');
 check((int)scalar($pdo,"SELECT COUNT(*) FROM delivery_status_history WHERE delivery_id=? AND new_status='ready_for_pickup' AND changed_by=3",[$a])===1,'Shipment history recorded');
 reject(fn()=>OrderDeliveryUpdater::markShipmentReady($pdo,$a),409,'Repeated readiness rejected');
 $_SESSION['user_id']=4;OrderDeliveryUpdater::markShipmentReady($pdo,$b);
 check(scalar($pdo,'SELECT status FROM deliveries WHERE id=?',[$b])==='ready_for_pickup','Second seller readiness');
 check(scalar($pdo,'SELECT status FROM orders WHERE id=?',[$multiId])==='to_ship','Parent advances when a seller shipment is ready');
} catch(Throwable $e){$exit=1;fwrite(STDERR,'[FAIL] '.$e->getMessage().PHP_EOL);}
finally {
 if($pdo && $pdo->inTransaction())$pdo->rollBack();
 if($pdo && $ids){try{
  $pdo->beginTransaction();
  foreach($ids as $i=>$id){
   if(scalar($pdo,'SELECT order_no FROM orders WHERE id=?',[$id])!==$numbers[$i])continue;
   foreach(['delivery_status_history','delivery_items'] as $table)$pdo->prepare("DELETE FROM $table WHERE delivery_id IN (SELECT id FROM deliveries WHERE order_id=?)")->execute([$id]);
   foreach(['deliveries','order_status_history','payments','order_items'] as $table)$pdo->prepare("DELETE FROM $table WHERE order_id=?")->execute([$id]);
   $pdo->prepare('DELETE FROM notifications WHERE title=?')->execute(['Order update ('.$numbers[$i].')']);
   $pdo->prepare('DELETE FROM orders WHERE id=? AND order_no=?')->execute([$id,$numbers[$i]]);
  }
  $pdo->commit();
  foreach($numbers as $no)check((int)scalar($pdo,'SELECT COUNT(*) FROM orders WHERE order_no=?',[$no])===0,'Fixture removed: '.$no);
 }catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();$exit=1;fwrite(STDERR,'[CLEANUP FAIL] '.$e->getMessage().PHP_EOL);}}
}
if(!$exit)echo "ALL ORDER DELIVERY UPDATER TESTS PASSED\n";
exit($exit);
