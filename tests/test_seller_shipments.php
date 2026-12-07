<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit(1);
ob_start();
function db(): PDO {
 $p=new PDO('mysql:host=127.0.0.1;port=3306;dbname=mithi_shipments_test;charset=utf8mb4','root','',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC]);
 if($p->query('SELECT DATABASE()')->fetchColumn()!=='mithi_shipments_test') throw new RuntimeException('Wrong database');
 $p->exec("SET time_zone='+00:00'"); return $p;
}
function check(bool $ok,string $name): void {if(!$ok)throw new RuntimeException($name);echo "[PASS] $name\n";}
function scalar(PDO $p,string $sql,array $args=[]): mixed {$s=$p->prepare($sql);$s->execute($args);return $s->fetchColumn();}
// Child invokes the actual controller with an injected isolated PDO and simulated session.
if(($argv[1]??'')==='child'){
 $p=db(); $file=__DIR__.'/../backend-php/Seller/seller_inventory.php';
 $src=file_get_contents($file); $src=preg_replace('/\(new SellerProductApi\(\)\)->run\(\);\s*$/','',$src,-1,$count);
 if($count!==1)throw new RuntimeException('Unexpected controller entry point');
 $src=str_replace('__DIR__',var_export(dirname($file),true),$src);
 $src=preg_replace('/\A<\?php\s*/','',$src,1,$openingCount);
 if($openingCount!==1)throw new RuntimeException('Unexpected controller opening tag');
 eval($src);
 (new SessionManager())->start();
 $uid=(int)$argv[2]; $action=$argv[3];
 $s=$p->prepare('SELECT id FROM stores WHERE owner_id=? ORDER BY id LIMIT 1');$s->execute([$uid]);$store=$s->fetch();
 $_SESSION['user_id']=$uid;$_SESSION['user_role']='seller';$_SESSION['csrf_token']='test-token';
 $r=new ReflectionClass(SellerProductApi::class);$api=$r->newInstanceWithoutConstructor();
 foreach(['db'=>$p,'userId'=>$uid,'role'=>'seller','store'=>$store] as $k=>$v)$r->getProperty($k)->setValue($api,$v);
 $_GET=['action'=>$action];$_SERVER['REQUEST_METHOD']='GET';
 if($action==='update_order_status') {$_SERVER['REQUEST_METHOD']='POST';$_POST=['action'=>$action,'delivery_id'=>(int)$argv[4],'status'=>'ready_for_pickup','csrf_token'=>'test-token'];}
 $api->run();
}
function callApi(int $uid,string $action,int $delivery=0): array {
 $proc=proc_open([PHP_BINARY,__FILE__,'child',(string)$uid,$action,(string)$delivery],[0=>['pipe','r'],1=>['pipe','w'],2=>['pipe','w']],$pipes);
 if(!is_resource($proc))throw new RuntimeException('Cannot start child');fclose($pipes[0]);$out=stream_get_contents($pipes[1]);$err=stream_get_contents($pipes[2]);fclose($pipes[1]);fclose($pipes[2]);$code=proc_close($proc);
 $json=json_decode($out,true);if($code!==0||!is_array($json)||$err!=='')throw new RuntimeException('Controller error: '.$err.' '.$out);return $json;
}
function orderRow(int $uid,string $no): array {$r=callApi($uid,'orders');if(!($r['success']??false))throw new RuntimeException('Orders request failed');$rows=array_values(array_filter($r['data']['items'],fn($x)=>$x['id']===$no));if(count($rows)!==1)throw new RuntimeException('Expected exactly one fixture row');return $rows[0];}
$p=null;$id=null;$no='TEST-SELL-'.bin2hex(random_bytes(8));$exit=0;
try {
 $p=db();check(true,'Isolated database');
 require_once __DIR__.'/../backend-php/Logistics/DeliveryService.php';
 $service=new DeliveryService($p);$_SESSION['user_id']=1;
 $base=[];foreach([3,4] as $u){$r=callApi($u,'reports');if(!($r['success']??false))throw new RuntimeException('Baseline report failed');$base[$u]=$r['data'];}
 $p->beginTransaction();$id=(int)scalar($p,'SELECT COALESCE(MAX(id),0)+1 FROM orders');
 $p->prepare("INSERT INTO orders (id,order_no,user_id,status,subtotal,discount,shipping_fee,tax,total,ship_name,ship_phone,ship_region,ship_province,ship_city,ship_barangay,ship_street,payment_status) VALUES (?,?,1,'pending',1500.99,0,130,0,1630.99,'Test Customer','00000000000','Central Luzon','Zambales','Olongapo','Test','Test Street','unpaid')")->execute([$id,$no]);
 $item=(int)scalar($p,'SELECT COALESCE(MAX(id),0)+1 FROM order_items');$s=$p->prepare('INSERT INTO order_items (id,order_id,product_id,product_name,unit_price,quantity,subtotal) VALUES (?,?,?,?,?,?,?)');$s->execute([$item,$id,2,'Wooden Tray',450.50,2,901]);$s->execute([$item+1,$id,6,'Leather Wallet',599.99,1,599.99]);
 $pay=(int)scalar($p,'SELECT COALESCE(MAX(id),0)+1 FROM payments');$p->prepare("INSERT INTO payments (id,order_id,method,amount,status) VALUES (?,?,'cod',1630.99,'pending')")->execute([$pay,$id]);
 $quote=(new DeliveryFeeCalculator($p))->calculateMultiSeller([['store_id'=>1,'unit_price'=>450.50,'quantity'=>2],['store_id'=>2,'unit_price'=>599.99,'quantity'=>1]],['region'=>'Central Luzon','province'=>'Zambales']);$ship=$service->createShipments($id,$quote);$p->commit();
 $a=orderRow(3,$no);$b=orderRow(4,$no);
 check(!$a['is_legacy']&&!$b['is_legacy']&&$a['delivery_id']!==$b['delivery_id'],'Independent shipment rows');
 check($a['items']===2&&$b['items']===1&&abs($a['total']-901)<.001&&abs($b['total']-599.99)<.001,'Quantities and subtotals');
 check(count($a['products'])===1&&count($b['products'])===1&&$a['products'][0]['product_name']==='Wooden Tray'&&$b['products'][0]['product_name']==='Leather Wallet','Seller product isolation');
 check($a['tracking_no']!==''&&$b['tracking_no']!==''&&$a['tracking_no']!==$b['tracking_no'],'Independent tracking');
 check((float)$a['shipping_fee']===60.0&&(float)$b['shipping_fee']===70.0&&(float)$a['cod_amount']===961.0&&(float)$b['cod_amount']===669.99,'Fees and COD');
 check($a['can_mark_ready']&&$b['can_mark_ready'],'Readiness available');
 $r=callApi(3,'update_order_status',$b['delivery_id']);check(($r['success']??true)===false,'Other seller update rejected');
 $r=callApi(3,'update_order_status',$a['delivery_id']);check(($r['success']??false)===true,'Own readiness accepted');
 check(orderRow(3,$no)['status']==='ready_for_pickup'&&orderRow(4,$no)['status']==='preparing','Independent readiness');
 // Simulate a delivered shipment solely to exercise reporting, not the rider workflow.
 $p->prepare("UPDATE deliveries SET status='delivered' WHERE id=? AND order_id=?")->execute([$a['delivery_id'],$id]);
 foreach([3=>901,4=>0] as $u=>$delta){$r=callApi($u,'reports');check(($r['success']??false)&& (int)$r['data']['order_count']===(int)$base[$u]['order_count']+1 && abs((float)$r['data']['sales_total']-(float)$base[$u]['sales_total']-$delta)<.001,'Independent report totals seller '.$u);}
 check(scalar($p,'SELECT payment_status FROM orders WHERE id=?',[$id])==='unpaid','Payment unchanged');
} catch(Throwable $e){$exit=1;fwrite(STDERR,'[FAIL] '.$e->getMessage().PHP_EOL);}
finally {if($p&&$p->inTransaction())$p->rollBack();if($p&&$id){try{$p->beginTransaction();if(scalar($p,'SELECT order_no FROM orders WHERE id=?',[$id])===$no){foreach(['delivery_status_history','delivery_items'] as $t)$p->prepare("DELETE FROM $t WHERE delivery_id IN (SELECT id FROM deliveries WHERE order_id=?)")->execute([$id]);foreach(['deliveries','order_status_history','payments','order_items'] as $t)$p->prepare("DELETE FROM $t WHERE order_id=?")->execute([$id]);$p->prepare('DELETE FROM orders WHERE id=? AND order_no=?')->execute([$id,$no]);}$p->commit();check((int)scalar($p,'SELECT COUNT(*) FROM orders WHERE order_no=?',[$no])===0,'Fixture removed');}catch(Throwable $e){if($p->inTransaction())$p->rollBack();$exit=1;fwrite(STDERR,'[CLEANUP FAIL] '.$e->getMessage().PHP_EOL);}}}
if(!$exit)echo "ALL SELLER SHIPMENT TESTS PASSED\n";exit($exit);
