import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';

const rupees = paise => new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:paise % 100 ? 2 : 0}).format(paise / 100);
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
          setCoupon(s.pendingQuote?.coupon || '');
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
      setStatus(s); setQuote(s.pendingQuote); setCoupon(s.pendingQuote?.coupon || ''); setMessage(s.hasAccess ? 'Payment confirmed.' : 'No completed payment has been confirmed yet.');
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
  const unapplied = coupon.trim().toUpperCase() !== (quote?.coupon || '');
  const canEnroll=status?.hasAccess || status?.purchased?.includes(course?.id);
  if(canEnroll) return <div className="cp-enroll"><div><strong>{status.hasPass?'All-course pass active':'This course is unlocked'}</strong>
    <p>{status.hasPass?'Enroll in any course to start learning.':'Your purchase is confirmed. Enroll to start your first lecture.'}</p></div>
    {onAccess && <button className="cp-btn" onClick={onAccess} disabled={enrolling}>{enrolling ? 'Enrolling…' : 'Enroll in course'}</button>}</div>;
  const basePrice=single?9900:59900;
  return <section className="cp-pass" aria-label="Course access">
    <div className="cp-pass-copy">
      <span className="cp-label">One-time payment</span>
      {course ? <fieldset className="cp-prices" disabled={busy || confirming}>
        <legend>Choose your access</legend>
        {[[course.id,'This course','₹99'],['all','All nine courses','₹599']].map(([id,title,price])=>
          <label key={id} className={product===id?'selected':''}>
            <input type="radio" name="access-plan" value={id} checked={product===id} onChange={()=>{
              setProduct(id);setStatus(null);setQuote(null);setCoupon('');setMessage('');setError('');
            }}/><span>{title}</span><b>{price}</b>
          </label>)}
      </fieldset> : <><h2>₹599 <small>for all nine courses</small></h2>
        <p>Prefer a single course? Open its syllabus to buy it for ₹99.</p></>}
      <p>Includes lectures, checkpoints and a QR-verifiable certificate for each course you complete.</p>
    </div>
    <div className="cp-pass-actions">{status?.pendingQuote ? <p>Continue your existing checkout at {rupees(status.pendingQuote.amount)}.</p> : <form onSubmit={applyCoupon}>
      <label htmlFor="pass-coupon">Coupon code <small>(optional)</small></label>
      <div className="cp-coupon-row"><input id="pass-coupon" disabled={busy || confirming} value={coupon} maxLength={64} autoComplete="off" onChange={e=>{setCoupon(e.target.value);setQuote(null);setError('');setMessage('');}}/>
        <button type="submit" disabled={!status || busy || confirming || !coupon.trim()} className="cp-text-btn">Apply</button></div></form>}
      {quote?.coupon && <p role="status">{quote.coupon} applied · You save {rupees(quote.price-quote.amount)}</p>}
      {status?.ready && status.mode==='test' && <p>Test checkout · simulated payments</p>}
      <button className="cp-btn" disabled={!status?.ready || busy || confirming || unapplied} onClick={buy}>{busy || confirming ? 'Please wait…' : 'Pay '+rupees(quote?.amount ?? status?.price ?? basePrice)}</button>
      {!status?.ready && <p role="status">{status ? 'Razorpay checkout is temporarily unavailable. You can still explore all nine syllabi.' : 'Checking payment status…'}</p>}
      {(status?.ready || error) && <button className="cp-text-btn" disabled={busy || confirming} onClick={checkStatus}>Check payment status</button>}
      {message && <p role="status">{message}</p>}{error && <p role="alert" className="cp-alert">{error}</p>}</div>
  </section>;
}
