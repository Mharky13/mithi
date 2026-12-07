<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit(1);
ob_start();
require_once __DIR__.'/../backend-php/OrderDeliveryUpdater.php';
require_once __DIR__.'/../backend-php/Logistics/DeliveryService.php';
function check(bool $ok,string $name): void { if (!$ok) throw new LogicException($name); echo "[PASS] $name\n"; }
function reject(callable $fn,int $code,string $name): void { try {$fn();} catch(RuntimeException $e){check($e->getCode()===$code,$name);return;} throw new LogicException($name.' unexpectedly accepted'); }
function scalar(PDO $p,string $sql,array $args=[]): mixed {$s=$p->prepare($sql);$s->execute($args);return $s->fetchColumn();}
$server=null;$dir=null;$pdo=null;$ids=[];$numbers=[];$exit=0;
try {
 $pdo=new PDO('mysql:host=127.0.0.1;port=3306;dbname=mithi_shipments_test;charset=utf8mb4','root','',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
 check(scalar($pdo,'SELECT DATABASE()')==='mithi_shipments_test','Isolated database');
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
 $dir=sys_get_temp_dir().DIRECTORY_SEPARATOR.'mithi-webhook-'.bin2hex(random_bytes(8));
 if(!mkdir($dir))throw new RuntimeException('Cannot create test directory');
 foreach(['delivery-webhook.php','OrderDeliveryUpdater.php'] as $file) if(!copy(__DIR__.'/../backend-php/'.$file,$dir.'/'.$file))throw new RuntimeException('Cannot copy '.$file);
 file_put_contents($dir.'/database.php', <<<'STUB'
<?php
final class Database {
 public static function connect(): PDO {
  $p=new PDO('mysql:host=127.0.0.1;port=3306;dbname=mithi_shipments_test;charset=utf8mb4','root','',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
  if($p->query('SELECT DATABASE()')->fetchColumn()!=='mithi_shipments_test')throw new RuntimeException('Wrong database');
  return $p;
 }
}
STUB);
 $secret=bin2hex(random_bytes(32));
 $socket=stream_socket_server('tcp://127.0.0.1:0',$errno,$errstr);
 if(!$socket)throw new RuntimeException('Cannot reserve port');
 $address=stream_socket_get_name($socket,false);fclose($socket);
 $url='http://'.$address.'/delivery-webhook.php';
 $start=function(bool $enabled)use($dir,$address,$secret){
  $env=getenv();$env['MITHI_WEBHOOK_ENABLED']=$enabled?'1':'0';$env['MITHI_WEBHOOK_SECRET']=$secret;
  $p=proc_open([PHP_BINARY,'-S',$address,'-t',$dir],[0=>['pipe','r'],1=>['file',$dir.'/server.log','a'],2=>['file',$dir.'/server.log','a']],$pipes,$dir,$env);
  if(!is_resource($p))throw new RuntimeException('Cannot start test server');fclose($pipes[0]);return $p;
 };
 $request=function(int $expected,string $name,string $body='',?string $key=null,string $method='POST',string $type='application/json')use($url){
  $headers="Content-Type: $type\r\nConnection: close\r\n";if($key!==null)$headers.="X-Webhook-Secret: $key\r\n";
  $ctx=stream_context_create(['http'=>['method'=>$method,'header'=>$headers,'content'=>$body,'ignore_errors'=>true,'timeout'=>5]]);
  $raw=@file_get_contents($url,false,$ctx);$line=$http_response_header[0]??'';
  $data=json_decode($raw===false?'':$raw,true);
  check(preg_match('/\s'. $expected .'\s/',$line)===1 && is_array($data) && ($data['success']??null)===($expected===200),$name.' (expected '.$expected.', got '.$line.')');return $data;
 };
 $payload=fn(string $no,string $status)=>json_encode(['order_no'=>$no,'status'=>$status]);
 $server=$start(false);usleep(700000);
 $request(503,'Disabled webhook',$payload($legacyNo,'to_ship'),$secret);
 proc_terminate($server);proc_close($server);$server=null;
 $server=$start(true);usleep(700000);
 $request(405,'GET rejected','',$secret,'GET');
 $request(401,'Missing secret',$payload($legacyNo,'to_ship'));
 $request(401,'Wrong secret',$payload($legacyNo,'to_ship'),'wrong');
 $request(415,'Wrong content type','{}',$secret,'POST','text/plain');
 $request(413,'Oversized payload',str_repeat('x',8193),$secret);
 $request(400,'Malformed JSON','{',$secret);
 $request(400,'Array rejected','[]',$secret);
 $request(422,'Unknown field','{"delivery_id":1}',$secret);
 $request(422,'Wrong field type','{"order_no":123,"status":"to_ship"}',$secret);
 $request(422,'Missing fields','{}',$secret);
 $request(422,'Invalid status',$payload($legacyNo,'cancelled'),$secret);
 $request(404,'Unknown order',$payload('TEST-MISSING-'.bin2hex(random_bytes(8)),'to_ship'),$secret);
 $request(409,'Skipped transition',$payload($legacyNo,'shipped'),$secret);
 $request(409,'Independent shipments protected',$payload($multiNo,'to_ship'),$secret);
 check(scalar($pdo,'SELECT status FROM orders WHERE id=?',[$legacy])==='pending','Rejected requests did not change legacy order');
 foreach(['to_ship','shipped','out_for_delivery','delivered'] as $status){
  $r=$request(200,'Legacy '.$status,$payload($legacyNo,$status),$secret);
  check(($r['data']['sms']??null)==='disabled' && ($r['data']['dispatch_sync']??null)==='disabled','External integrations disabled: '.$status);
 }
 $request(200,'Duplicate delivery update',$payload($legacyNo,'delivered'),$secret);
 $request(409,'Backward transition',$payload($legacyNo,'shipped'),$secret);
 check(scalar($pdo,'SELECT status FROM orders WHERE id=?',[$legacy])==='delivered' && scalar($pdo,'SELECT status FROM deliveries WHERE order_id=?',[$legacy])==='delivered','Delivery persisted');
 check(scalar($pdo,'SELECT payment_status FROM orders WHERE id=?',[$legacy])==='unpaid' && scalar($pdo,'SELECT status FROM payments WHERE order_id=?',[$legacy])==='pending','Payment unchanged');
 check((int)scalar($pdo,'SELECT COUNT(*) FROM order_status_history WHERE order_id=?',[$legacy])===4,'No duplicate history');
 check((int)scalar($pdo,"SELECT COUNT(*) FROM deliveries WHERE order_id=? AND status='preparing'",[$multiId])===2,'Independent shipments unchanged');
} catch(Throwable $e){$exit=1;fwrite(STDERR,'[FAIL] '.$e->getMessage().PHP_EOL);}
finally {
 if(is_resource($server)){proc_terminate($server);proc_close($server);}
 if($dir && is_dir($dir)){foreach(glob($dir."/*") as $f)unlink($f);rmdir($dir);}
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
if(!$exit)echo "ALL DELIVERY WEBHOOK TESTS PASSED\n";
exit($exit);
