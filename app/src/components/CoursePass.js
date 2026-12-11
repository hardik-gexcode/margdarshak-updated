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

export default function CoursePass({onAccess, enrolling}) {
  const {api, user} = useAuth();
  const [status,setStatus] = useState(null), [coupon,setCoupon] = useState(''), [quote,setQuote] = useState(null);
  const [error,setError] = useState(''), [message,setMessage] = useState(''), [busy,setBusy] = useState(false);
  useEffect(() => {
    let mounted = true;
    api('/payments/status').then(s=>{if(mounted){setStatus(s);if(s.pendingQuote){setQuote(s.pendingQuote);setCoupon(s.pendingQuote.coupon);}}}).catch(e=>{if(mounted)setError(e.message);});
    return ()=>{mounted=false;};
  },[api]);
  async function checkStatus() {
    setBusy(true); setError('');
    try {
      const s = await api('/payments/reconcile',{method:'POST',body:{}});
      setStatus(s); setMessage(s.hasPass ? 'Your pass is active.' : 'No completed payment has been confirmed yet.');
    } catch(e){setError(e.message);} finally {setBusy(false);}
  }
  async function applyCoupon(e) {
    e.preventDefault(); setBusy(true); setError(''); setMessage('');
    try {const q=await api('/payments/quote',{method:'POST',body:{coupon}}); setQuote(q); setCoupon(q.coupon);}
    catch(e){setQuote(null);setError(e.message);} finally {setBusy(false);}
  }
  async function buy() {
    setBusy(true); setError(''); setMessage('');
    try {
      const Checkout = await loadCheckout();
      const order = await api('/payments/orders',{method:'POST',body:{coupon:quote?.coupon || ''}});
      if (order.hasPass) {setStatus(s=>({...s,hasPass:true})); setBusy(false); return;}
      const currentQuote = {coupon:order.coupon,amount:order.amount,price:status.price};
      setStatus(s=>({...s,pendingQuote:currentQuote})); setQuote(currentQuote); setCoupon(order.coupon);
      if (order.amount !== (quote?.amount ?? status.price)) throw new Error('An existing checkout has a different total. Review the amount below before continuing.');
      const checkout=new Checkout({key:order.key,order_id:order.orderId,amount:order.amount,currency:order.currency,
        name:'Margdarshak',description:'All-course pass',prefill:{name:user.name,email:user.email},theme:{color:'#22685a'},
        modal:{ondismiss:()=>{setBusy(false);setMessage('Checkout closed. If you paid, check your payment status below.');}},
        handler:async result=>{
          try {
            const verified=await api('/payments/verify',{method:'POST',body:result});
            setStatus(verified);setMessage(verified.hasPass ? 'Payment confirmed. Your pass is active.' : 'Payment is awaiting confirmation. Check its status before paying again.');
          } catch(e){setError(e.message);} finally {setBusy(false);}
        }});
      checkout.open();
    } catch(e){setBusy(false);setError(e.message);}
  }
  const unapplied = coupon.trim().toUpperCase() !== (quote?.coupon || '');
  if (status?.hasPass) return <div className="cp-enroll"><div><strong>All-course pass active</strong><p>Pick any course and earn its certificate by completing the lectures and checkpoints.</p></div>
    {onAccess && <button className="cp-btn" onClick={onAccess} disabled={enrolling}>{enrolling ? 'Enrolling…' : 'Enroll in course'}</button>}</div>;
  return <section className="cp-pass" aria-label="All-course pass">
    <div className="cp-pass-copy"><span className="cp-label">All-course pass</span><h2>{rupees(status?.price ?? 59900)} <small>one time</small></h2>
      <p>Access all nine courses, their quizzes and a verifiable certificate for each course you complete.</p></div>
    <div className="cp-pass-actions">{status?.pendingQuote ? <p>Continue your existing checkout at {rupees(status.pendingQuote.amount)}.</p> : <form onSubmit={applyCoupon}>
      <label htmlFor="pass-coupon">Coupon code <small>(optional)</small></label>
      <div className="cp-coupon-row"><input id="pass-coupon" value={coupon} maxLength={64} autoComplete="off" onChange={e=>{setCoupon(e.target.value);setQuote(null);setError('');setMessage('');}}/>
        <button type="submit" disabled={busy || !coupon.trim()} className="cp-text-btn">Apply</button></div></form>}
      {quote?.coupon && <p role="status">{quote.coupon} applied · You save {rupees(quote.price-quote.amount)}</p>}
      {status?.ready && status.mode==='test' && <p>Test checkout · simulated payments</p>}
      {status?.ready ? <button className="cp-btn" disabled={busy || unapplied} onClick={buy}>{busy ? 'Please wait…' : 'Pay '+rupees(quote?.amount ?? status.price)}</button>
       : <p role="status">{status ? 'Checkout is not open yet. You can still explore every syllabus.' : 'Checking checkout availability…'}</p>}
      {(status?.ready || error) && <button className="cp-text-btn" disabled={busy} onClick={checkStatus}>Check payment status</button>}
      {message && <p role="status">{message}</p>}{error && <p role="alert" className="cp-alert">{error}</p>}</div>
  </section>;
}
