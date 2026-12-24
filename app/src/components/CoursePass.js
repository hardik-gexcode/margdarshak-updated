import {paymentEmail,supportEmail} from './SiteFooter';
import {ReceiptDownload} from './Receipts';
import { useEffect, useState } from 'react';
import { Clock3, QrCode, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const rupees = paise => new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:paise % 100 ? 2 : 0}).format(paise / 100);
function OnlinePaymentHelp({plan,amount}){
  const subject=encodeURIComponent('Online payment enquiry · '+plan);
  const body=encodeURIComponent('Hello Margdarshak,\r\n\r\nPlease share online payment instructions for '+plan+'.\r\nTotal shown at checkout: '+rupees(amount));
  return <div className="cp-online-help">
    <strong>Want to pay online?</strong>
    <p>Email <a href={'mailto:'+supportEmail+'?subject='+subject+'&body='+body}>{supportEmail}</a> for payment instructions.</p>
  </div>;
}
let checkoutScript;
function loadCheckout() {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  if (!checkoutScript) checkoutScript = new Promise((resolve,reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    const fail = () => {clearTimeout(timer); script.remove(); checkoutScript = null; reject(new Error('Checkout could not load. Please try again.'));};
    const timer = setTimeout(fail,15000);
    script.onload = () => {if (!window.Razorpay) return fail(); clearTimeout(timer); resolve(window.Razorpay);};
    script.onerror = fail; document.head.appendChild(script);
  });
  return checkoutScript;
}

export default function CoursePass({course,onAccess, enrolling}) {
  const {api, user} = useAuth();
  const [product,setProduct]=useState(course?.id || 'all');
  const single=product!=='all';
  const [status,setStatus] = useState(null), [coupon,setCoupon] = useState(''), [quote,setQuote] = useState(null);
  const [error,setError] = useState(''), [message,setMessage] = useState(''), [busy,setBusy] = useState(false);
  const [confirming,setConfirming] = useState(false);
  useEffect(() => {
    let mounted = true;
    async function restore() {
      try {
        let s = await api('/payments/status?product='+encodeURIComponent(product));
        if (!mounted) return;
        if (s.pendingQuote && s.ready && !s.hasAccess) {
          // A browser can close between the bank's confirmation and Checkout's callback.
          try {s = await api('/payments/reconcile',{method:'POST',body:{product}});}
          catch (e) {if (mounted) setError(e.message);}
        }
        if (mounted) {
          setStatus(s);
          setQuote(s.pendingQuote);
          if(s.pendingQuote)setCoupon(s.pendingQuote.coupon);
        }
      } catch(e) {if(mounted)setError(e.message);}
    }
    restore();
    return ()=>{mounted=false;};
  },[api,product]);
  useEffect(()=>{
    if (!confirming) return;
    let active=true, timer, attempts=0;
    async function poll() {
      try {
        const s=await api('/payments/reconcile',{method:'POST',body:{product}});
        if(!active) return;
        setStatus(s);
        if(s.hasAccess) {setConfirming(false);return;}
      } catch { /* A brief network failure can resolve before the next attempt. */ }
      if(!active) return;
      if(++attempts<3) timer=setTimeout(poll,4000);
      else {setConfirming(false);setMessage('Payment pending. Check payment status before trying again.');}
    }
    timer=setTimeout(poll,2500);
    return ()=>{active=false;clearTimeout(timer);};
  },[confirming,api,product]);
  async function checkStatus() {
    setBusy(true); setError('');
    try {
      const s = await api('/payments/reconcile',{method:'POST',body:{product}});
      if(qrActive&&!s.qr&&!s.hasAccess)setMessage('QR expired. Check your bank before paying again.');
      setStatus(s); setQuote(s.pendingQuote); setCoupon(s.pendingQuote?.coupon || ''); if(!qrActive||s.qr||s.hasAccess)setMessage(s.hasAccess ? 'Access confirmed.' : s.review?.status==='review'?'Still awaiting approval.':s.review?.status==='rejected'?'':'No completed payment has been confirmed yet.');
    } catch(e){setError(e.message);} finally {setBusy(false);}
  }
  async function applyCoupon(e) {
    e.preventDefault(); setBusy(true); setError(''); setMessage('');
    try {const q=await api('/payments/quote',{method:'POST',body:{product,coupon}}); setQuote(q); setCoupon(q.coupon);}
    catch(e){setQuote(null);setError(e.message);} finally {setBusy(false);}
  }
  async function buy() {
    setBusy(true); setError(''); setMessage('');
    try {
      const Checkout = await loadCheckout();
      const order = await api('/payments/orders',{method:'POST',body:{product,coupon:quote?.coupon || ''}});
      if (order.hasAccess) {setStatus(order); setBusy(false); return;}
      const currentQuote = {coupon:order.coupon,amount:order.amount,price:status.price};
      setStatus(s=>({...s,pendingQuote:currentQuote})); setQuote(currentQuote); setCoupon(order.coupon);
      if (order.amount !== (quote?.amount ?? status.price)) throw new Error('An existing checkout has a different total. Review the amount below before continuing.');
      const checkout=new Checkout({key:order.key,order_id:order.orderId,amount:order.amount,currency:order.currency,
        name:'Margdarshak',description:single?course.title:'All-course pass',prefill:{name:user.name,email:user.email},theme:{color:'#22685a'},
        modal:{ondismiss:()=>{setBusy(false);setMessage('Checkout closed. If you paid, check your payment status below.');}},
        handler:async result=>{
          setMessage('Confirming your payment…');
          try {
            const verified=await api('/payments/verify',{method:'POST',body:{...result,product}});
            setStatus(verified);setConfirming(!verified.hasAccess);
          } catch(e){setConfirming(true);} finally {setBusy(false);}
        }});
      checkout.open();
    } catch(e){setBusy(false);setError(e.message);}
  }
  const [manual,setManual]=useState(false);
  const [coordinator,setCoordinator]=useState(''),[reference,setReference]=useState('');
  const waiting=status?.review?.status==='review'&&!status?.hasAccess;
  const qrActive=!!status?.qr&&!status?.hasAccess;
  useEffect(()=>{
    if((!waiting&&!qrActive)||busy)return;
    let active=true,running=false;
    async function refresh(){
      if(document.hidden||running)return;
      running=true;
      try {
        const s=qrActive?await api('/payments/reconcile',{method:'POST',body:{product}}):
          await api('/payments/status?product='+encodeURIComponent(product));
        if(!active)return;
        setStatus(s);
        if(s.hasAccess||s.review?.status==='rejected'){setError('');setMessage('');}
        if(qrActive&&!s.qr&&!s.hasAccess){
          setMessage('The QR code expired. Check your bank before paying again.');
          setQuote(null);setCoupon('');
        }
      }catch{/* Keep the manual refresh available if the connection drops. */}
      finally{running=false;}
    }
    // A coordinator can take hours to review a request. Slow down unattended
    // checks while retaining instant refresh on return and the manual button.
    let attempts=0,timer;
    function schedule(){
      const delay=qrActive ? 6000 : Math.min(240000,20000*2**Math.min(4,Math.floor(attempts/3)));
      timer=setTimeout(async()=>{
        if(!active)return;
        if(!document.hidden){attempts++;await refresh();}
        if(active)schedule();
      },delay);
    }
    schedule();
    window.addEventListener('focus',refresh);
    document.addEventListener('visibilitychange',refresh);
    return ()=>{active=false;clearTimeout(timer);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh);};
  },[waiting,qrActive,product,api,busy]);
  const total=quote?.amount??status?.price??(single?9900:59900);
  async function complete(path,data={}){
    setBusy(true);setError('');setMessage('');
    try{
      const s=await api('/payments/'+path,{method:'POST',body:{product,coupon:quote?.coupon||'',amount:total,...data}});
      setStatus(s);setManual(false);
      if(path==='change-method'){setQuote(null);setCoupon('');}
      if(s.pendingQuote){setQuote(s.pendingQuote);setCoupon(s.pendingQuote.coupon);}
      setReference('');setCoordinator('');
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }
  const unapplied = coupon.trim().toUpperCase() !== (quote?.coupon || '');
  const canEnroll=status?.hasAccess || status?.purchased?.includes(course?.id);
  if(canEnroll) return <div className="cp-enroll"><div><strong>{status.hasPass?'All-course pass active':'This course is unlocked'}</strong>
    <p>{status.hasPass?'Enroll in any course to start learning.':'Your purchase is confirmed. Enroll to start your first lecture.'}</p>
    {status.receipt&&<ReceiptDownload number={status.receipt.number}/>}</div>
    {onAccess && <button className="cp-btn" onClick={onAccess} disabled={enrolling}>{enrolling ? 'Enrolling…' : 'Enroll in course'}</button>}</div>;
  const locked=busy||confirming||unapplied;
  return <section className="cp-pass" aria-label="Course access">
    <div className="cp-pass-copy">
      <span className="cp-label">One-time payment</span>
      {course ? <fieldset className="cp-prices" disabled={busy || confirming || manual}>
        <legend>Choose your access</legend>
        {[[course.id,'This course','₹99'],['all','All nine courses','₹599']].map(([id,title,price])=>
          <label key={id} className={product===id?'selected':''}>
            <input type="radio" name="access-plan" value={id} checked={product===id} onChange={()=>{
              setProduct(id);setManual(false);setCoordinator('');setReference('');setStatus(null);setQuote(null);setCoupon('');setMessage('');setError('');
            }}/><span>{title}</span><b>{price}</b>
          </label>)}
      </fieldset> : <><h2>₹599 <small>for all nine courses</small></h2>
        <p>Prefer a single course? Open its syllabus to buy it for ₹99.</p></>}
      <p>Includes lectures, checkpoints and a QR-verifiable certificate for each course you complete.</p>
      <div className="cp-payment-help">
        <p><a href="/refunds" target="_blank" rel="noopener">Payments &amp; refunds</a> · <a href="/terms" target="_blank" rel="noopener">Terms of Use</a></p>
        <p><a href={paymentEmail}>Report a payment issue</a></p>
      </div>
    </div>
    <div className="cp-pass-actions">
      {waiting?<div className="cp-review" role="status">
        <Clock3 size={21}/><h3>Awaiting approval</h3>
        <p>{status.review.product==='all'?'All-course pass':'This course'} · {rupees(status.review.amount)}</p>
        <p>Your payment request is with the admins. You can enroll after approval. No further payment is needed.</p>
      </div>:qrActive?<div className="cp-review cp-scan" role="status">
        <h3>Scan to pay {rupees(status.pendingQuote.amount)}</h3>
        <img src={status.qr.image} alt="Razorpay UPI payment QR code"/>
        <p>Use a UPI app. This QR expires at {new Date(status.qr.expires).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'})}. Access updates automatically after payment confirmation.</p>
      </div>:<>
      {status?.review?.status==='rejected'&&<div role="status" className="cp-alert">
        <strong>Request declined</strong><p>{status.review.reason}</p><small>Check with the coordinator before submitting a new request.</small>
      </div>}
      {!manual&&(status?.pendingQuote ? <p>Continue your existing checkout at {rupees(status.pendingQuote.amount)}.</p> : <form onSubmit={applyCoupon}>
      <label htmlFor="pass-coupon">Coupon code <small>(optional)</small></label>
      <div className="cp-coupon-row"><input id="pass-coupon" disabled={!status || busy || confirming} value={coupon} maxLength={64} autoComplete="off" onChange={e=>{setCoupon(e.target.value);setQuote(null);setError('');setMessage('');}}/>
        <button type="submit" disabled={!status || busy || confirming || !coupon.trim()} className="cp-text-btn">Apply</button></div></form>)}
      {quote?.coupon && <p role="status">{quote.coupon} applied · You save {rupees(quote.price-quote.amount)}</p>}
      {status?.pendingQuote&&!manual&&<button className="cp-text-btn" disabled={busy||confirming} onClick={()=>{
        if(window.confirm('Only change methods if you have not paid. Close any other checkout windows first.'))complete('change-method');
      }}>Change payment method or coupon</button>}
      {status?.ready && status.mode==='test' && <p>Test checkout · simulated payments</p>}
      <div className="cp-payment-total"><span>{single?'Course total':'Pass total'}</span><strong>{rupees(total)}</strong></div>
      {!status?<p>Checking payment status…</p>:total===0?
        <button className="cp-btn" disabled={busy||unapplied} onClick={()=>complete('redeem')}>{busy?'Please wait…':'Unlock for free'}</button>
      :manual?<form className="cp-request-form" onSubmit={e=>{e.preventDefault();complete('requests',{channel:'coordinator',confirmed:true,coordinator,reference});}}>
        <strong>Paid to class coordinator</strong>
        <label>Coordinator’s name<input required minLength={2} maxLength={80} placeholder="Full name" value={coordinator} onChange={e=>setCoordinator(e.target.value)}/></label>
        <label><span>Class or receipt reference <small>(optional)</small></span><input maxLength={80} value={reference} onChange={e=>setReference(e.target.value)}/></label>
        <label className="cp-payment-consent"><input type="checkbox" required/><span>I confirm that I paid {rupees(total)} to my class coordinator for {single?course.title:'the all-course pass'}.</span></label>
        <p>An admin must verify your payment before you can enroll.</p>
        <button className="cp-btn" disabled={busy||coordinator.trim().length<2}>Request approval</button>
        <button type="button" className="cp-text-btn" disabled={busy} onClick={()=>{setManual(false);setError('');}}>Back to payment options</button>
      </form>:<>
        {status.ready&&<button className="cp-btn" disabled={locked} onClick={buy}>{busy||confirming?'Please wait…':'Pay '+rupees(total)}</button>}
        {status.methods?.gatewayQr&&!status.pendingQuote&&<button className="cp-btn secondary" disabled={locked} onClick={()=>complete('gateway-qr')}><QrCode size={17}/>Pay by UPI QR</button>}
        {!status.ready&&!status.pendingQuote&&<OnlinePaymentHelp plan={single?course.title:'All-course pass'} amount={total}/>}
        {status.methods?.coordinator&&!status.pendingQuote&&<button className={'cp-btn'+(status.ready?' secondary':'')} disabled={locked} onClick={()=>{setManual(true);setMessage('');setError('');}}><Users size={17}/>Paid to class coordinator</button>}
        {status.methods?.coordinator&&!status.pendingQuote&&<small className="cp-payment-hint">Use this option only if you’ve already paid your class coordinator.</small>}
        {unapplied&&<small>Apply or clear the coupon to continue.</small>}
      </>}
      </>}
      {(waiting||qrActive||status?.pendingQuote||error||confirming)&&!manual&&<button className="cp-text-btn" disabled={busy||confirming} onClick={checkStatus}>Check payment status</button>}
      {message && <p role="status">{message}</p>}{error && <p role="alert" className="cp-alert">{error}</p>}</div>
  </section>;
}
