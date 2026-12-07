import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { logisticsApi as api } from '../api/auth';
import { Badge, Heading, History, Pager, Panel, Result, RetryDateTimeInput, StatusSelect, Table } from './PortalComponents';
import { parseDatabaseTime, retryUtcTimestamp } from '../utils/philippineTime';
import { money, useData, usePortal, when, words } from './portalData';

const payload = response => response.data;
const statsFields = [
  ['total_shipments','Total shipments'], ['awaiting_pickup','Ready for pickup'], ['unassigned','Unassigned'],
  ['assigned','Assigned'], ['in_transit','In transit'], ['completed','Delivered'], ['failed','Failed'],
];
const vehicleTypes = ['motorcycle','bicycle','car','van','other'];
const employmentTypes = ['active','inactive','suspended'];
const dashboard = () => Promise.all([
  api.dashboard().then(payload), api.availableRiders().then(payload), api.shipments({ limit: 8 }).then(payload),
]);
const queue = () => Promise.all([
  api.readyShipments().then(payload), api.availableRiders().then(payload),
  api.shipments({ status: 'ready_for_pickup', limit: 100 }).then(payload),
]);

function Stats({ stats, available }) {
  return <div className="mp-stats">
    {statsFields.map(([field,label]) => <div className="mp-stat" key={field}><span>{label}</span><strong>{stats[field]}</strong></div>)}
    {available != null && <div className="mp-stat"><span>Available riders</span><strong>{available}</strong></div>}
    <div className="mp-stat"><span>Shipment delivery success rate</span><strong>{stats.delivery_success_percent == null ? '—' : stats.delivery_success_percent + '%'}</strong></div>
  </div>;
}

export function StaffDashboard({ title = 'Logistics dashboard' }) {
  const result = useData(dashboard);
  return <><Heading title={title}><div className="mp-actions"><Link className="mp-button" to="/logistics/assignments">Assign shipments</Link><Link className="mp-button mp-secondary" to="/logistics/failed-deliveries">Review failed deliveries</Link></div></Heading>
    <Result result={result}>{([stats,riders,recent]) => <><Stats stats={stats} available={riders.length} />
      <Panel title="Recent shipments"><ShipmentTable items={recent.items} detail={row => <Link to={'/logistics/shipments?delivery=' + row.id}>View shipment</Link>} /></Panel>
    </>}</Result></>;
}

function ShipmentTable({ items, detail }) {
  return <Table headings={['Order / shipment','Tracking','Seller','Status','Rider','Shipping','COD','Details']} rows={items.map(row => ({
    key: row.id, cells: [<span key="order">{row.order_no}<small>#{row.id}</small></span>,row.tracking_no || '—',row.seller_name || 'Legacy',
      <Badge key="status" status={row.status} />,row.rider_id == null ? '—' : '#' + row.rider_id,money(row.shipping_fee),money(row.cod_amount),detail(row)],
  }))} />;
}

export function Personnel() {
  const [search,setSearch] = useState('');
  const [employment,setEmployment] = useState('');
  const [availability,setAvailability] = useState('');
  const [edit,setEdit] = useState(null);
  const load = useCallback(() => api.listPersonnel({search,employment_status:employment,availability}).then(payload), [search,employment,availability]);
  const people = useData(load);
  return <><Heading title="Delivery personnel"><button onClick={() => setEdit('new')}>Register rider</button></Heading>
    <Panel><div className="mp-filters">
      <label>Search personnel<input value={search} onChange={e => setSearch(e.target.value)} placeholder="Name, email or employee code" /></label>
      <label>Employment<select value={employment} onChange={e => setEmployment(e.target.value)}><option value="">All</option>{employmentTypes.map(x => <option key={x}>{x}</option>)}</select></label>
      <label>Availability<select value={availability} onChange={e => setAvailability(e.target.value)}><option value="">All</option><option>available</option><option>busy</option><option>offline</option></select></label>
    </div>
    <Result result={people}>{rows => <Table headings={['Rider','Employee code','Vehicle','Availability','Employment','Details']} rows={rows.map(row => ({
      key: row.rider_id, cells: [<span key="rider">{row.full_name}<small>{row.email}</small></span>,row.employee_code,<span key="vehicle">{words(row.vehicle_type)}<small>{row.plate_number}</small></span>,<Badge key="status" status={row.availability}/>,<Badge key="employment" status={row.employment_status}/>,<button key="details" className="mp-secondary" onClick={() => setEdit(row.rider_id)}>View / edit</button>],
    }))} />}</Result></Panel>
    {edit === 'new' ? <RiderEditor close={() => setEdit(null)} /> : edit != null && <PersonnelDetail id={edit} close={() => setEdit(null)} />}
  </>;
}

function PersonnelDetail({ id, close }) {
  const load = useCallback(() => api.personnel(id).then(payload),[id]);
  const detail=useData(load);
  return <Result result={detail}>{rider => <RiderEditor key={id} rider={rider} close={close} />}</Result>;
}

function RiderEditor({ rider, close }) {
  const { busy, run }=usePortal();
  async function save(event) {
    event.preventDefault();
    const fields=Object.fromEntries(new FormData(event.currentTarget));
    if (['motorcycle','car','van'].includes(fields.vehicle_type) && !fields.plate_number.trim()) {
      const input=event.currentTarget.elements.plate_number;
      input.setCustomValidity('Enter a plate number for this vehicle.');
      input.reportValidity();
      return;
    }
    if (await run(() => rider ? api.updatePersonnel(rider.rider_id,fields) : api.registerPersonnel(fields),rider ? 'Rider details updated.' : 'Rider registered.',rider ? 'Save these rider details?' : 'Register this rider?')) close();
  }
  function employment(event) {
    event.preventDefault();
    const value=new FormData(event.currentTarget).get('employment_status');
    if(value!==rider.employment_status) run(() => api.setEmployment(rider.rider_id,value),'Employment status updated.','Change this rider’s employment to '+value+'?');
  }
  return <Panel title={rider ? 'Rider details' : 'Register rider'}>
    {rider && <p>Employee code <strong>{rider.employee_code}</strong> <Badge status={rider.availability} /></p>}
    <form onSubmit={save}>
      <div className="mp-filters">
        <label>First name<input name="first_name" defaultValue={rider?.first_name} required maxLength={100} /></label>
        <label>Last name<input name="last_name" defaultValue={rider?.last_name} required maxLength={100} /></label>
        <label>Email<input type="email" name="email" defaultValue={rider?.email} required maxLength={100} /></label>
        {!rider && <label>Initial password<input type="password" name="password" autoComplete="new-password" required minLength={8} maxLength={72} /></label>}
        <label>Phone<input name="phone" type="tel" defaultValue={rider?.phone} required /></label>
        <label>Vehicle<select name="vehicle_type" defaultValue={rider?.vehicle_type ?? 'bicycle'} onChange={e => e.currentTarget.form.elements.plate_number.setCustomValidity('')}>{vehicleTypes.map(x => <option key={x}>{x}</option>)}</select></label>
        <label>Plate number<input name="plate_number" maxLength={20} defaultValue={rider?.plate_number ?? ''} onChange={e=>e.currentTarget.setCustomValidity('')} /></label>
      </div>
      <div className="mp-actions"><button disabled={busy}>{rider ? 'Save details' : 'Register rider'}</button><button type="button" className="mp-secondary" onClick={close}>Close form</button></div>
    </form>
    {rider && <form className="mp-actions" onSubmit={employment}><label>Employment status<select name="employment_status" defaultValue={rider.employment_status}>{employmentTypes.map(x=><option key={x}>{x}</option>)}</select></label><button disabled={busy} className="mp-secondary">Update employment</button></form>}
  </Panel>;
}

export function Shipments() {
  const [search,setSearch]=useState('');
  const [status,setStatus]=useState('');
  const [page,setPage]=useState(1);
  const [selected,setSelected]=useState((new URLSearchParams(window.location.search)).get('delivery'));
  const load=useCallback(() => api.shipments({q:search,status,page,limit:20}).then(payload),[search,status,page]);
  const list=useData(load);
  return <><Heading title="Shipments" /><Panel><div className="mp-filters"><label>Search shipments<input value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}} placeholder="Tracking number or order number" /></label><StatusSelect value={status} onChange={value=>{setStatus(value);setPage(1);}} /></div>
    <Result result={list}>{data=><><ShipmentTable items={data.items} detail={row=><button className="mp-secondary" onClick={()=>setSelected(row.id)}>View details</button>} /><Pager {...data} change={setPage}/></>}</Result></Panel>
    {selected && <ShipmentDetail key={selected} id={selected} close={()=>setSelected(null)} />}</>;
}

function ShipmentDetail({id,close}) {
  const load=useCallback(async()=>{
    const shipment=await api.shipment(id).then(payload);
    const history=shipment.store_id == null ? null : await api.history(id).then(payload);
    return {shipment,history};
  },[id]);
  const data=useData(load);
  const {run,busy}=usePortal();
  const [proof,setProof]=useState(null);
  useEffect(()=>()=>{if(proof?.url)URL.revokeObjectURL(proof.url);},[proof]);
  async function getProof(){
    await run(async()=>{
      const [details,photo]=await Promise.all([api.proof(id).then(payload),api.proofPhoto(id)]);
      setProof({...details,url:URL.createObjectURL(photo)});
    },'Delivery proof opened.');
  }
  return <Panel title={'Shipment #'+id}><button className="mp-secondary" onClick={close}>Close details</button>
    <Result result={data}>{({shipment:s,history})=><>
      <div className="mp-grid"><div><h3>{s.order_no}</h3><Badge status={s.status}/><p>{s.tracking_no || 'Tracking unavailable'}</p><p>Shipping {money(s.shipping_fee)} · COD {money(s.cod_amount)}</p></div>
      <div><h3>Pickup</h3><p>{s.seller_name || 'Legacy delivery'}</p><p>{s.pickup_address || 'Pickup address unavailable'}</p></div>
      <div><h3>Delivery address</h3><p>{s.ship_name} · {s.ship_phone}</p><p>{[s.ship_street,s.ship_barangay,s.ship_city,s.ship_province,s.ship_postal].filter(Boolean).join(', ')}</p></div></div>
      <Table headings={['Product','Quantity','Unit price','Merchandise subtotal']} rows={s.items.map((item,i)=>({key:i,cells:[item.product_name,item.quantity,money(item.unit_price),money(item.subtotal)]}))}/>
      {history && <History history={history} />}
      {s.status==='delivered' && s.store_id!=null && <button className="mp-secondary" disabled={busy} onClick={getProof}>View proof of delivery</button>}
      {proof && <div className="mp-proof"><img src={proof.url} alt="Proof of delivery"/><p>{proof.recipient_name} · {when(proof.delivered_at)}</p>{proof.remarks && <p>{proof.remarks}</p>}</div>}
    </>}</Result>
  </Panel>;
}

function RiderSelect({riders}) {
  return <label>Available rider<select name="rider" required defaultValue=""><option value="" disabled>Select a rider</option>{riders.map(r=><option key={r.id} value={r.id}>{r.first_name} {r.last_name} · {r.employee_code}</option>)}</select></label>;
}
function AssignmentAction({shipment,riders}) {
  const {busy,run}=usePortal();
  const assigned=shipment.assignment_id!=null;
  function submit(e){
    e.preventDefault();
    const rider=Number(new FormData(e.currentTarget).get('rider'));
    run(()=>assigned ? api.reassign(shipment.assignment_id,rider) : api.assign(shipment.id,rider),assigned?'Shipment reassigned.':'Rider assigned.',(assigned?'Reassign':'Assign a rider to')+' shipment #'+shipment.id+'?');
  }
  return <><form className="mp-actions" onSubmit={submit}><RiderSelect riders={riders}/><button disabled={busy||!riders.length}>{assigned?'Reassign':'Assign rider'}</button></form>
    {assigned && <button className="mp-secondary" disabled={busy} onClick={()=>run(()=>api.cancelAssignment(shipment.assignment_id),'Assignment cancelled.','Cancel this assignment?')}>Cancel assignment</button>}</>;
}

export function Assignments() {
  const data=useData(queue);
  const [detail,setDetail]=useState(null);
  return <><Heading title="Delivery assignments" /><Result result={data}>{([ready,riders,all])=><>
    <Panel title="Ready for pickup">{!riders.length && <p className="mp-empty">No riders are currently available.</p>}
      <Table headings={['Order / shipment','Tracking','Seller','Pickup','Assign']} rows={ready.map(row=>({key:row.id,cells:[<span key="order">{row.order_no}<small>#{row.id}</small></span>,row.tracking_no,row.seller_name,row.pickup_address,<AssignmentAction key="action" shipment={row} riders={riders}/>]}))} />
    </Panel>
    <Panel title="Active pickup assignments"><Table headings={['Order / shipment','Rider','Assignment','Actions','Details']} rows={all.items.filter(x=>x.assignment_id!=null).map(row=>({key:row.id,cells:[<span key="order">{row.order_no}<small>#{row.id}</small></span>,'#'+row.rider_id,<Badge key="status" status={row.assignment_status}/>,<AssignmentAction key="action" shipment={row} riders={riders}/>,<button key="details" className="mp-secondary" onClick={()=>setDetail(row.id)}>View history</button>]}))} /></Panel>
  </>}</Result>{detail && <ShipmentDetail id={detail} key={detail} close={()=>setDetail(null)}/>}</>;
}

function FailedActions({row}) {
  const {run,busy}=usePortal();
  const [now,setNow]=useState(()=>Date.now());
  useEffect(()=>{
    if (!row.retry_at) return undefined;
    const timer=window.setInterval(()=>setNow(Date.now()),1000);
    return ()=>window.clearInterval(timer);
  },[row.retry_at]);
  const due = !row.retry_at || (parseDatabaseTime(row.retry_at)?.getTime() ?? Infinity) <= now;
  function schedule(e){
    e.preventDefault();
    const date = new FormData(e.currentTarget).get('retry');
    run(() => api.scheduleRetry(row.id, retryUtcTimestamp(date)), 'Retry scheduled.', 'Save this retry schedule?');
  }
  return <><form className="mp-actions" onSubmit={schedule}><RetryDateTimeInput label="Reschedule (Philippine time)" required /><button disabled={busy}>Schedule retry</button></form>
    <button className="mp-secondary" disabled={busy||!due} onClick={()=>run(()=>api.retry(row.id),'Shipment returned to pickup.','Return this shipment to the pickup queue?')}>Return to pickup queue</button></>;
}

export function FailedDeliveries() {
  const [page,setPage]=useState(1);
  const [detail,setDetail]=useState(null);
  const load=useCallback(()=>api.shipments({status:'failed',page,limit:20}).then(payload),[page]);
  const results=useData(load);
  return <><Heading title="Failed deliveries" /><Panel><Result result={results}>{data=><>
    <Table headings={['Order / shipment','Tracking','Scheduled retry','Actions','Failed attempts']} rows={data.items.map(row=>({key:row.id,cells:[<span key="order">{row.order_no}<small>#{row.id}</small></span>,row.tracking_no,when(row.retry_at),<FailedActions key="action" row={row}/>,<button key="details" className="mp-secondary" onClick={()=>setDetail(row.id)}>View attempts</button>]}))}/>
    <Pager {...data} change={setPage}/></>}</Result></Panel>
    {detail && <ShipmentDetail key={detail} id={detail} close={()=>setDetail(null)}/>}</>;
}

export function Reports() {
  const [from,setFrom]=useState(''),[to,setTo]=useState(''),[status,setStatus]=useState(''),[page,setPage]=useState(1);
  const load=useCallback(()=>Promise.all([
    api.reports({from,to,status}).then(payload),
    api.attempts({from,to,status,page,limit:12}).then(payload),
  ]),[from,to,status,page]);
  const result=useData(load);
  return <><Heading title="Delivery reports" /><Panel><div className="mp-filters">
    <label>From (UTC)<input type="date" value={from} onChange={e=>{setFrom(e.target.value);setPage(1);}}/></label>
    <label>To (UTC)<input type="date" value={to} onChange={e=>{setTo(e.target.value);setPage(1);}}/></label>
    <StatusSelect value={status} onChange={value=>{setStatus(value);setPage(1);}}/>
  </div></Panel><Result result={result}>{([report,attempts])=><>
        <Stats stats={report.summary}/>
    <p>Shipment delivery success rate is delivered shipments divided by delivered plus currently failed shipments. Each shipment counts once.</p>
    <div className="mp-grid"><Panel title="Recorded shipping fees"><strong>{money(report.summary.delivery_fee_total)}</strong></Panel>
    <Panel title="Recorded COD collections"><strong>{money(report.summary.recorded_cod_collections)}</strong><p>Proof-backed shipment collections. Settlement totals are unavailable in this report.</p></Panel></div>
    <Panel title="Rider performance"><p>Delivery attempt success rate is successful attempts divided by all recorded attempts for the rider. Each retry counts as another attempt.</p><Table headings={['Rider','Unique shipments','Attempts','Successful','Failed','Delivery attempt success rate']} rows={report.personnel.map(row=>({key:row.rider_id,cells:[<span key="rider">{row.first_name} {row.last_name}<small>{row.employee_code}</small></span>,row.distinct_shipments,row.attempts,row.successful_attempts,row.failed_attempts,row.attempt_success_percent+'%']}))}/></Panel>
    <Panel title="Delivery attempts"><Table headings={['Order / shipment','Attempt','Rider','Outcome','Reason / remarks','Time']} rows={attempts.items.map(row=>({key:row.delivery_id+'-'+row.attempt_number,cells:[<>{row.order_no}<small>#{row.delivery_id}</small></>,row.attempt_number,'#'+row.rider_id,<Badge key="status" status={row.result}/>,<span key="reason">{words(row.failure_reason)}<small>{row.remarks}</small></span>,when(row.attempted_at)]}))}/><Pager {...attempts} change={setPage}/></Panel>
  </>}</Result></>;
}
