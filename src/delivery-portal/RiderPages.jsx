import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { riderApi as api } from '../api/auth';
import { Badge, Heading, History, Panel, Result, RetryDateTimeInput } from './PortalComponents';
import { retryUtcTimestamp } from '../utils/philippineTime';
import { money, useData, usePortal, when, words } from './portalData';

const data = response => response.data;
const profile = () => api.profile().then(data);
const shipments = () => api.shipments().then(data);
const activity = () => api.attempts().then(data);
const overview = () => Promise.all([profile(),shipments(),activity()]);
const failures = ['recipient_unavailable','incorrect_address','recipient_refused','payment_unavailable','weather_condition','vehicle_problem','other'];
const address = row => [row.recipient_street,row.recipient_barangay,row.recipient_city,row.recipient_province].filter(Boolean).join(', ');
const active = row => row.assignment_status === 'accepted' && ['ready_for_pickup','picked_up','out_for_delivery'].includes(row.status);

export function RiderDashboard(){
  const result=useData(overview);
  return <><Heading title="Rider dashboard" /><Result result={result}>{([account,rows,attempts])=><>
    <Panel title={account.first_name+' '+account.last_name}><p>{account.rider.employee_code} <Badge status={account.rider.availability}/></p><Link to="/rider/profile">Manage availability</Link></Panel>
    <div className="mp-stats">{[
      ['Pending assignments',rows.filter(x=>x.assignment_status==='assigned').length,'assignments'],
      ['Active deliveries',rows.filter(active).length,'deliveries'],
      ['Completed deliveries',attempts.completed,'history'],
      ['Failed attempts',attempts.failed,'history'],
    ].map(([label,value,path])=><Link className="mp-stat" key={label} to={'/rider/'+path}><span>{label}</span><strong>{value}</strong></Link>)}</div>
  </>}</Result></>;
}

function ShipmentCard({row,children}){
  return <Panel title={row.order_no}>
    <div className="mp-actions"><Badge status={row.status}/><Badge status={row.assignment_status}/></div>
    <dl className="mp-fields"><dt>Tracking number</dt><dd>{row.tracking_no||'Unavailable'}</dd><dt>Pickup address</dt><dd>{row.pickup_address||'Unavailable'}</dd>
    {row.assignment_status==='accepted' && <><dt>Delivery address</dt><dd>{address(row)||'Unavailable'}<small>{row.recipient} {row.recipient_phone}</small></dd></>}
    <dt>Cash on delivery</dt><dd>{money(row.cod_amount)}</dd></dl>
    {row.items?.length>0 && <ul className="mp-list">{row.items.map((item,i)=><li key={i}>{item.product_name} × {item.quantity}</li>)}</ul>}
    {children}
  </Panel>;
}

export function RiderAssignments(){
  const result=useData(shipments);
  const {run,busy}=usePortal();
  return <><Heading title="Assignments" /><Result result={result}>{rows=>{
    const pending=rows.filter(x=>x.assignment_status==='assigned');
    return pending.length ? pending.map(row=><ShipmentCard key={row.assignment_id} row={row}>
      <p>Recipient details become available after you accept.</p>
      <div className="mp-actions">
        <button disabled={busy} onClick={()=>run(()=>api.accept(row.assignment_id),'Assignment accepted.','Accept this delivery assignment?')}>Accept</button>
        <button className="mp-secondary" disabled={busy} onClick={()=>run(()=>api.reject(row.assignment_id),'Assignment rejected.','Reject this delivery assignment?')}>Reject</button>
      </div>
    </ShipmentCard>) : <Panel><p className="mp-empty">No pending assignments.</p><Link to="/rider/deliveries">Open active deliveries</Link></Panel>;
  }}</Result></>;
}

function RiderShipmentHistory({deliveryId}){
  const load=useCallback(()=>api.history(deliveryId).then(data),[deliveryId]);
  const result=useData(load);
  return <Result result={result}>{history=><History history={history}/>}</Result>;
}

function ProofForm({row,close}){
  const {run,busy}=usePortal();
  const [photo,setPhoto]=useState(null);
  const [preview,setPreview]=useState('');
  useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview);},[preview]);
  function select(e){
    const value=e.target.files?.[0]??null;
    if(value && value.size>5*1024*1024){
      e.target.setCustomValidity('Choose a photo no larger than 5 MB.');
      e.target.reportValidity();
      setPhoto(null);setPreview('');
      return;
    }
    e.target.setCustomValidity('');
    setPhoto(value);setPreview(value?URL.createObjectURL(value):'');
  }
  async function submit(e){
    e.preventDefault();
    const form=new FormData(e.currentTarget);
    const collectedCentavos=Math.round(Number(row.cod_amount)*100);
    if(await run(()=>api.complete(row.id,{photo,recipient:form.get('recipient'),remarks:form.get('remarks'),collectedCentavos}),'Proof submitted. Shipment delivered.','Complete this shipment and confirm the recorded COD?'))close();
  }
  return <form className="mp-workflow-form" onSubmit={submit}>
    <h3>Proof of delivery</h3>
    <label>Recipient name<input name="recipient" required maxLength={150} defaultValue={row.recipient||''}/></label>
    <label>Proof photo<input type="file" name="proof" accept="image/jpeg,image/png,image/webp" capture="environment" required onChange={select}/></label>
    {preview&&<img className="mp-preview" src={preview} alt="Selected proof photo preview"/>}
    <label>Delivery remarks<textarea name="remarks" maxLength={500} rows={3}/></label>
    {Number(row.cod_amount)>0 && <label className="mp-check"><input type="checkbox" name="collected" required/>I collected {money(row.cod_amount)} in cash.</label>}
    <div className="mp-actions"><button disabled={busy||!photo}>{busy?'Submitting…':'Submit proof and complete delivery'}</button><button type="button" className="mp-secondary" onClick={close}>Close form</button></div>
  </form>;
}

function FailureForm({row,close}){
  const {run,busy}=usePortal();
  async function submit(e){
    e.preventDefault();
    const data=new FormData(e.currentTarget);
    if(await run(()=>api.fail(row.id,{reason:data.get('reason'),remarks:data.get('remarks'),retryAt:retryUtcTimestamp(data.get('retry'))}),'Failed delivery recorded.','Record this failed delivery and end the active assignment?'))close();
  }
  return <form className="mp-workflow-form" onSubmit={submit}>
    <h3>Report failed delivery</h3>
    <label>Failure reason<select name="reason" defaultValue="" required><option value="" disabled>Select reason</option>{failures.map(x=><option key={x} value={x}>{words(x)}</option>)}</select></label>
    <label>Remarks<textarea name="remarks" maxLength={500} rows={3}/></label>
    <RetryDateTimeInput label="Proposed retry (Philippine time, optional)" />
    <div className="mp-actions"><button disabled={busy}>Record failed delivery</button><button type="button" className="mp-secondary" onClick={close}>Close form</button></div>
  </form>;
}

function currentLocation() {
  if (!navigator.geolocation) return Promise.reject(new Error('Location sharing is unavailable in this browser.'));
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve(coords),
      error => reject(new Error(error.code === 1
        ? 'Allow location access to share your current position.'
        : 'Could not determine your current location. Please try again.')),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
    );
  });
}
function ActiveShipment({row}){
  const {busy,run}=usePortal();
  const [form,setForm]=useState(null);
  const [show,setShow]=useState(false);
  const steps=['ready_for_pickup','picked_up','out_for_delivery'];
  const step=steps.indexOf(row.status);
  return <ShipmentCard row={row}>
    <ol className="mp-progress">{steps.map((x,i)=><li key={x} aria-current={i===step?'step':undefined} className={i<=step?'mp-done':''}>{words(x)}</li>)}</ol>
    <div className="mp-actions">
      {row.status==='ready_for_pickup' && <button disabled={busy} onClick={()=>run(()=>api.pickup(row.id),'Pickup confirmed.','Confirm you picked up this shipment?')}>Confirm pickup</button>}
      {row.status==='picked_up' && <button disabled={busy} onClick={()=>run(()=>api.outForDelivery(row.id),'Shipment is out for delivery.','Mark this shipment out for delivery?')}>Mark out for delivery</button>}
      {row.status==='out_for_delivery' && <><button disabled={busy} onClick={()=>setForm('proof')}>Submit proof</button><button className="mp-secondary" disabled={busy} onClick={()=>setForm('failure')}>Report failure</button></>}
      {['picked_up','out_for_delivery'].includes(row.status) && (
        <button className="mp-secondary" disabled={busy} onClick={() => run(async () => {
          const { latitude, longitude } = await currentLocation();
          await api.location(row.id, latitude, longitude);
        }, 'Current location shared with the customer.')}>Share current location</button>
      )}
      <button className="mp-secondary" aria-expanded={show} onClick={()=>setShow(x=>!x)}>{show?'Hide history':'Show history'}</button>
    </div>
    {show && <RiderShipmentHistory deliveryId={row.id}/>}
    {row.status==='out_for_delivery' && form==='proof' && <ProofForm row={row} close={()=>setForm(null)}/>}
    {row.status==='out_for_delivery' && form==='failure' && <FailureForm row={row} close={()=>setForm(null)}/>}
  </ShipmentCard>;
}

export function RiderDeliveries(){
  const result=useData(shipments);
  return <><Heading title="Active deliveries" /><Result result={result}>{rows=>{
    const open=rows.filter(active);
    return open.length ? open.map(row=><ActiveShipment row={row} key={row.assignment_id}/>) : <Panel><p className="mp-empty">No active deliveries.</p><Link to="/rider/assignments">Check assignments</Link></Panel>;
  }}</Result></>;
}

export function RiderHistory(){
  const result=useData(shipments);
  const attempts=useData(activity);
  const [detail,setDetail]=useState(null);
  return <><Heading title="Delivery history" />
    <Panel title="Completed and failed attempts"><Result result={attempts}>{record=>record.items.length ? <ul className="mp-list">{record.items.map(row=><li key={row.delivery_id+'-'+row.attempt_number}>
      <div className="mp-between"><strong>{row.order_no}</strong><Badge status={row.result}/></div>
      <small>{row.tracking_no ?? 'Tracking unavailable'} · {when(row.attempted_at)}</small>
      {row.failure_reason&&<p>{words(row.failure_reason)}</p>}{row.remarks&&<p>{row.remarks}</p>}
    </li>)}</ul> : <p className="mp-empty">No completed or failed attempts.</p>}</Result></Panel>
    <Panel title="Past assignments"><Result result={result}>{rows=>{
    const previous=rows.filter(row=>!['assigned','accepted'].includes(row.assignment_status));
    return previous.length ? <ul className="mp-list">{previous.map(row=><li key={row.assignment_id}>
      <div className="mp-between"><div><strong>{row.order_no}</strong><p>{row.tracking_no||'Tracking unavailable'}</p></div><Badge status={row.assignment_status}/></div>
      <small>Assigned {when(row.assigned_at)}</small><button className="mp-secondary" aria-expanded={detail===row.assignment_id} onClick={()=>setDetail(x=>x===row.assignment_id?null:row.assignment_id)}>{detail===row.assignment_id?'Hide activity':'View activity'}</button>
      {detail===row.assignment_id && <RiderShipmentHistory deliveryId={row.id}/>}
    </li>)}</ul> : <p className="mp-empty">No past assignments.</p>;
  }}</Result></Panel></>;
}

export function RiderProfile(){
  const result=useData(profile);
  const {busy,run}=usePortal();
  return <><Heading title="Rider profile" /><Result result={result}>{account=>{
    const rider=account.rider;
    return <Panel title={account.first_name+' '+account.last_name}><dl className="mp-fields"><dt>Employee code</dt><dd>{rider.employee_code}</dd><dt>Email</dt><dd>{account.email}</dd><dt>Vehicle</dt><dd>{words(rider.vehicle_type)}</dd><dt>Plate number</dt><dd>{rider.plate_number||'—'}</dd><dt>Employment</dt><dd><Badge status={rider.employment_status}/></dd><dt>Availability</dt><dd><Badge status={rider.availability}/></dd></dl>
    {rider.availability==='busy'?<p>Availability is managed while you have an active assignment.</p>:<div className="mp-actions">{['available','offline'].filter(x=>x!==rider.availability).map(x=><button disabled={busy} key={x} onClick={()=>run(()=>api.availability(x),'Availability updated.')}>{x==='available'?'Go available':'Go offline'}</button>)}</div>}</Panel>;
  }}</Result></>;
}
