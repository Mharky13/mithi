<?php
declare(strict_types=1);

final class OrderDeliveryUpdater
{
    private const NEXT = ['pending'=>'to_ship','to_ship'=>'shipped','shipped'=>'out_for_delivery','out_for_delivery'=>'delivered'];

    private static function rows(PDO $pdo, string $sql, array $args): array
    {
        $s=$pdo->prepare($sql); $s->execute($args); return $s->fetchAll(PDO::FETCH_ASSOC);
    }

    // Legacy entry point. Caller must authenticate seller or webhook before calling.
    public static function update(PDO $pdo, string $orderNo, string $newStatus, string $carrier='', string $trackingNo='', string $note='', ?int $restrictStoreId=null): array
    {
        $orderNo=trim($orderNo); $newStatus=strtolower(trim($newStatus));
        if ($orderNo==='' || !in_array($newStatus,self::NEXT,true)) throw new InvalidArgumentException('Invalid order or status.',422);
        if ($pdo->inTransaction()) throw new RuntimeException('Updater requires its own transaction.',409);
        $pdo->beginTransaction();
        try {
            $o=self::rows($pdo,'SELECT * FROM orders WHERE order_no=? FOR UPDATE',[$orderNo])[0] ?? throw new RuntimeException('Order not found.',404);
            $id=(int)$o['id'];
            $ds=self::rows($pdo,'SELECT * FROM deliveries WHERE order_id=? FOR UPDATE',[$id]);
            if(count($ds)!==1 || $ds[0]['store_id']!==null) throw new RuntimeException('Shipment-specific workflow required.',409);
            if($restrictStoreId!==null){
                $items=self::rows($pdo,'SELECT p.store_id FROM order_items oi LEFT JOIN products p ON p.id=oi.product_id WHERE oi.order_id=?',[$id]);
                if(!$items) throw new RuntimeException('Order items unavailable.',409);
                foreach($items as $item) if((int)$item['store_id']!==$restrictStoreId) throw new RuntimeException('Legacy shared order requires logistics handling.',403);
                if($newStatus!=='to_ship' && $newStatus!=='shipped') throw new RuntimeException('Seller cannot confirm courier delivery.',403);
            }
            if($o['status']===$newStatus){ $pdo->commit(); return self::result($orderNo,$newStatus); }
            if((self::NEXT[$o['status']]??null)!==$newStatus) throw new RuntimeException('Invalid status transition.',409);
            $d=$ds[0];
            $pdo->prepare("UPDATE deliveries SET status=?, carrier=COALESCE(NULLIF(?,''),carrier), tracking_no=COALESCE(NULLIF(?,''),tracking_no), shipped_at=IF(?='shipped',COALESCE(shipped_at,NOW()),shipped_at), delivered_at=IF(?='delivered',COALESCE(delivered_at,NOW()),delivered_at) WHERE id=?")->execute([$newStatus==='to_ship'?'pending':$newStatus,trim($carrier),trim($trackingNo),$newStatus,$newStatus,$d['id']]);
            $pdo->prepare('UPDATE orders SET status=?,updated_at=NOW() WHERE id=?')->execute([$newStatus,$id]);
            $message=trim($note) ?: 'Order status updated to '.$newStatus;
            // Existing schema uses manual IDs; duplicate-key errors roll back the entire update.
            $pdo->prepare('INSERT INTO order_status_history (id,order_id,status,note) SELECT COALESCE(MAX(id),0)+1,?,?,? FROM order_status_history')->execute([$id,$newStatus,mb_substr($message,0,255)]);
            $pdo->prepare("INSERT INTO notifications (id,user_id,title,message,kind) SELECT COALESCE(MAX(id),0)+1,?,?,?,'order' FROM notifications")->execute([$o['user_id'],'Order update ('.$orderNo.')',mb_substr($message,0,500)]);
            $pdo->commit();
            return self::result($orderNo,$newStatus);
        }catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();throw $e;}
    }

    // New seller workflow: only readiness is allowed here. Rider transitions belong to the logistics service.
    public static function markShipmentReady(PDO $pdo,int $deliveryId): array
    {
        require_once __DIR__.'/Logistics/LogisticsAuth.php';
        $actor=(new LogisticsAuth($pdo))->requireRole(['seller']);
        if($pdo->inTransaction()) throw new RuntimeException('Updater requires its own transaction.',409);
        $pdo->beginTransaction();
        try{
            $d=self::rows($pdo,'SELECT d.order_id FROM deliveries d JOIN stores s ON s.id=d.store_id WHERE d.id=? AND s.owner_id=?',[$deliveryId,$actor['id']])[0]??throw new RuntimeException('Shipment not found.',404);
            $o=self::rows($pdo,'SELECT status FROM orders WHERE id=? FOR UPDATE',[$d['order_id']])[0]??throw new RuntimeException('Order not found.',404);
            if(in_array($o['status'],['cancelled','delivered'],true))throw new RuntimeException('Order is closed.',409);
            $s=$pdo->prepare("UPDATE deliveries d JOIN stores s ON s.id=d.store_id SET d.status='ready_for_pickup',d.ready_at=NOW() WHERE d.id=? AND s.owner_id=? AND d.status='preparing'");
            $s->execute([$deliveryId,$actor['id']]);
            if($s->rowCount()!==1)throw new RuntimeException('Shipment is not preparing.',409);
            $pdo->prepare('INSERT INTO delivery_status_history (delivery_id,previous_status,new_status,changed_by,remarks) VALUES (?,?,?,?,?)')->execute([$deliveryId,'preparing','ready_for_pickup',$actor['id'],'Seller marked ready']);
            if ($o['status'] === 'pending') {
                $legacy = self::rows($pdo, 'SELECT id FROM deliveries WHERE order_id=? AND store_id IS NULL LIMIT 1 FOR UPDATE', [$d['order_id']]);
                if (!$legacy) {
                    $pdo->prepare("UPDATE orders SET status='to_ship',updated_at=UTC_TIMESTAMP() WHERE id=?")->execute([$d['order_id']]);
                    $pdo->prepare('INSERT INTO order_status_history (id,order_id,status,note) SELECT COALESCE(MAX(id),0)+1,?,?,? FROM order_status_history')->execute([$d['order_id'],'to_ship','Independent shipment ready for pickup']);
                }
            }
            $pdo->commit();return ['delivery_id'=>$deliveryId,'status'=>'ready_for_pickup','sms'=>'disabled','dispatch_sync'=>'disabled'];
        }catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();throw $e;}
    }
    private static function result(string $orderNo,string $status): array
    {return ['order_no'=>$orderNo,'status'=>$status,'sms'=>'disabled','dispatch_sync'=>'disabled'];}
}
