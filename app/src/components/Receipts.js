import {useEffect,useState} from 'react';
import {Download,FileText,Search} from 'lucide-react';
import {useAuth} from '../context/AuthContext';
import './receipts.css';

const money=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'});
const date=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',year:'numeric',month:'short',day:'numeric'});

export function ReceiptDownload({number,office=false}){
  const auth=useAuth();
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  async function download(){
    setBusy(true);setError('');
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),30000);
    try{
      const path='/api/'+(office?'admin':'payments')+'/receipts/'+encodeURIComponent(number)+'.pdf';
      const response=await fetch(path,{signal:controller.signal,cache:'no-store',credentials:'same-origin',
        headers:office?{}:{Authorization:'Bearer '+auth.token}});
      if(response.status===401){setError('Sign in again to download this receipt.');return;}
      if(!response.ok||!response.headers.get('content-type')?.includes('application/pdf'))throw new Error();
      const url=URL.createObjectURL(await response.blob());
      const link=document.createElement('a');
      link.href=url;link.download=number+(office?'-office':'')+'.pdf';
      document.body.appendChild(link);link.click();link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
    }catch{setError('Download failed. Check your connection and try again.');}
    finally{clearTimeout(timer);setBusy(false);}
  }
  return <div className="receipt-actions">
    <small>{number}</small>
    <button type="button" disabled={busy} onClick={download}>
      <Download size={15}/>{busy?'Preparing PDF…':office?'Download office copy':'Download receipt'}
    </button>
    {error&&<span role="alert">{error}</span>}
  </div>;
}

function Row({receipt:r,office}){
  return <article className="receipt-row">
    <div>
      {office&&<small>{r.recipient} · {r.learnerId}</small>}
      <strong>{r.title} · {money.format(r.amount/100)}</strong>
      <small>{r.method} · {date.format(r.issuedAt)}{r.status==='refunded'?' · Refunded':''}</small>
      {office&&<small>{r.approvedBy?'Approved by '+r.approvedBy:r.paymentId}</small>}
    </div>
    <ReceiptDownload number={r.number} office={office}/>
  </article>;
}

export function LearnerReceipts({product}){
  const {api,user}=useAuth();
  const [rows,setRows]=useState(null),[error,setError]=useState(''),[retry,setRetry]=useState(0);
  useEffect(()=>{
    let active=true;
    setRows(null);setError('');
    const path=product?'/payments/status?product='+encodeURIComponent(product):'/payments/receipts';
    api(path,{cache:'no-store'}).then(data=>{
      if(active)setRows(product?(data.receipt?[data.receipt]:[]):data.rows||[]);
    }).catch(e=>{if(active)setError(e.message);});
    return ()=>{active=false;};
  },[product,api,user.id,retry]);
  if(product)return rows?.length?<ReceiptDownload number={rows[0].number}/>:null;
  return <section className="card receipt-history" aria-label="Payment receipts">
    <h2><FileText size={19}/>Payment receipts</h2>
    {error?<p role="alert">{error} <button type="button" className="btn btn-outline btn-sm" onClick={()=>setRetry(n=>n+1)}>Retry</button></p>:
      !rows?<p role="status">Loading receipts…</p>:rows.length?rows.map(r=><Row key={r.number} receipt={r}/>):
      <p>Receipts appear here after a cash payment is approved or an online payment is confirmed.</p>}
  </section>;
}

export function ReceiptRegister({admin,refresh,onError}){
  const [open,setOpen]=useState(false),[search,setSearch]=useState(''),[offset,setOffset]=useState(0);
  const [page,setPage]=useState(null),[error,setError]=useState('');
  useEffect(()=>{
    if(!open)return;
    let active=true;
    setPage(null);setError('');
    const timer=setTimeout(()=>admin('receipts?offset='+offset+'&q='+encodeURIComponent(search.trim()))
      .then(data=>{if(active)setPage(data);})
      .catch(err=>{if(active){if(err.status===401)onError(err);else setError('Unable to load receipts. Select Refresh to retry.');}}),search?250:0);
    return ()=>{active=false;clearTimeout(timer);};
  },[open,admin,search,offset,refresh,onError]);
  return <section className="adm-panel receipt-history" aria-label="Receipt register">
    <div className="adm-line">
      <div><h2><FileText size={19}/>Receipt register</h2><small>Cash and Razorpay payments</small></div>
      <button type="button" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>{open?'Close':'View receipts'}</button>
    </div>
    {open&&<>
      <label className="adm-search"><Search size={16}/><input type="search" maxLength={100} value={search} onChange={e=>{setSearch(e.target.value);setOffset(0);}}
        placeholder="Receipt no., learner name or payment ID" aria-label="Search receipts"/></label>
      {error?<p role="alert">{error}</p>:!page?<p role="status">Loading receipts…</p>:
        page.rows?.length?page.rows.map(r=><Row key={r.number} receipt={r} office/>):<p>No receipts found.</p>}
      {(page?.more||offset>0)&&<div className="adm-actions">
        <button disabled={!offset} onClick={()=>setOffset(offset-20)}>Previous</button>
        <button disabled={!page?.more} onClick={()=>setOffset(offset+20)}>Next</button>
      </div>}
    </>}
  </section>;
}
