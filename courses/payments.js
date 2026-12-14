const express = require('express');
const { createHmac, randomUUID, timingSafeEqual } = require('node:crypto');

const PRICE = 59900; // INR paise
const CURRENCY = 'INR';
const paymentIdPattern = /^pay_[A-Za-z0-9]+$/;
function signatureMatches(secret, bytes, signature) {
  if (!secret || typeof signature !== 'string' || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  return timingSafeEqual(createHmac('sha256',secret).update(bytes).digest(), Buffer.from(signature,'hex'));
}

function payments(db, auth, env = process.env, request = require('../provider-http').providerJson) {
  const key = env.RAZORPAY_KEY_ID || '', secret = env.RAZORPAY_KEY_SECRET || '';
  const mode = key.startsWith('rzp_test_') ? 'test' : 'live';
  const ready = !!(db && /^rzp_(test|live)_[a-z0-9]+$/i.test(key) && secret && (mode === 'test' || env.RAZORPAY_WEBHOOK_SECRET));
  const router = express.Router();
  let coupons = {};
  try { coupons = JSON.parse(env.COURSE_COUPONS_JSON || '{}') || {}; }
  catch { console.warn('Discount codes are disabled: invalid COURSE_COUPONS_JSON.'); }

  if (db) db.exec(`
    CREATE TABLE IF NOT EXISTS course_orders (
      order_id TEXT PRIMARY KEY, learner TEXT NOT NULL, mode TEXT NOT NULL,
      amount INTEGER NOT NULL, coupon TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
      payment_id TEXT UNIQUE, created_at INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS course_pending_pass
      ON course_orders(learner,mode) WHERE status='pending';
    CREATE INDEX IF NOT EXISTS course_order_access ON course_orders(learner,mode,status);
  `);
  const hasPass = learner => !!db?.prepare("SELECT 1 FROM course_orders WHERE learner=? AND mode=? AND status='paid'").get(learner,mode);
  const pending = learner => db.prepare("SELECT * FROM course_orders WHERE learner=? AND mode=? AND status='pending'").get(learner,mode);
  const orderById = id => db.prepare('SELECT * FROM course_orders WHERE mode=? AND order_id=?').get(mode,id);
  function quote(raw) {
    if (raw != null && typeof raw !== 'string') return null;
    const coupon = (raw || '').trim().toUpperCase();
    if (!coupon) return {coupon:'', amount:PRICE, price:PRICE, currency:CURRENCY};
    if (!Object.hasOwn(coupons,coupon)) return null;
    const rule = coupons[coupon];
    if (!rule || typeof rule !== 'object') return null;
    const discount = Number.isInteger(rule.percent) && rule.percent > 0 && rule.percent < 100
      ? Math.round(PRICE * rule.percent / 100) : rule.paiseOff;
    if (!Number.isInteger(discount) || discount <= 0 || discount >= PRICE) return null;
    return {coupon, amount:PRICE-discount, price:PRICE, currency:CURRENCY};
  }
  async function gateway(path, body) {
    const response = await request('https://api.razorpay.com/v1/' + path, {
      method: body ? 'POST' : 'GET', signal:AbortSignal.timeout(12000),
      headers:{Authorization:'Basic '+Buffer.from(key+':'+secret).toString('base64'),'Content-Type':'application/json'},
      ...(body && {body:JSON.stringify(body)}),
    });
    if (!response.ok) throw new Error('Gateway request failed');
    return response.json();
  }
  function record(payment) {
    const order = typeof payment?.order_id === 'string' && orderById(payment.order_id);
    if (!order || !paymentIdPattern.test(payment.id) || payment.currency !== CURRENCY || payment.amount !== order.amount) return false;
    if (order.payment_id && order.payment_id !== payment.id) return false;
    if (payment.status === 'refunded' || payment.amount_refunded >= order.amount) {
      db.prepare("UPDATE course_orders SET status='refunded',payment_id=? WHERE order_id=?").run(payment.id,order.order_id);
    } else if (payment.status === 'captured' && payment.captured === true) {
      db.prepare("UPDATE course_orders SET status='paid',payment_id=? WHERE order_id=? AND status='pending'").run(payment.id,order.order_id);
    }
    return hasPass(order.learner);
  }
  async function reconcile(order) {
    const list = await gateway('orders/'+order.order_id+'/payments');
    for (const payment of list.items || []) if (payment.order_id === order.order_id) record(payment);
  }
  function guarded(fn) {
    return async (req,res) => {
      try { await fn(req,res); }
      catch { res.status(503).json({error:'Payment confirmation is temporarily unavailable. Check payment status before paying again.'}); }
    };
  }
  // Mounted ahead of express.json so the signature covers the original bytes.
  const webhook = guarded(async (req,res) => {
    if (!Buffer.isBuffer(req.body) || !signatureMatches(env.RAZORPAY_WEBHOOK_SECRET,req.body,req.get('x-razorpay-signature'))) {
      return res.status(400).json({error:'Invalid webhook signature.'});
    }
    if (!db) return res.sendStatus(503);
    let event;
    try {event = JSON.parse(req.body.toString('utf8'));} catch {return res.sendStatus(400);}
    if (['order.paid','payment.captured'].includes(event.event)) record(event.payload?.payment?.entity);
    if (event.event === 'refund.processed') {
      const id = event.payload?.refund?.entity?.payment_id;
      if (paymentIdPattern.test(id)) record(await gateway('payments/'+id));
    }
    res.json({ok:true});
  });
  router.use(auth,(req,res,next)=>{res.set('Cache-Control','no-store'); if(!db)return res.status(503).json({error:'Learner storage is unavailable.'}); next();});
  const status = learner => {
    const current = db && pending(learner);
    return {hasPass:hasPass(learner), ready, mode, price:PRICE, currency:CURRENCY,
      pendingQuote:current ? {coupon:current.coupon,amount:current.amount,price:PRICE} : null};
  };
  router.get('/status',(req,res)=>res.json(status(req.user.id)));
  router.post('/quote',(req,res)=>{
    const q = quote(req.body?.coupon);
    if (!q) return res.status(400).json({error:'This coupon code is not valid.'});
    res.json(q);
  });
  router.post('/orders',guarded(async (req,res)=>{
    if (hasPass(req.user.id)) return res.json({hasPass:true});
    if (!ready) return res.status(503).json({error:'Checkout is not open yet.'});
    const learner=req.user.id;
    let order=pending(learner);
    const q = order || quote(req.body?.coupon);
    if (!q) return res.status(400).json({error:'This coupon code is not valid.'});
    if (order) {
      await reconcile(order);
      if (hasPass(learner)) return res.json({hasPass:true});
      order=pending(learner);
    }
    if (!order) {
      const remote = await gateway('orders',{amount:q.amount,currency:CURRENCY,receipt:randomUUID(),partial_payment:false});
      if (!/^order_[a-z0-9]+$/i.test(remote.id) || remote.amount !== q.amount || remote.currency !== CURRENCY) throw new Error('Invalid order');
      // Only a persisted order is ever given to Checkout, also across concurrent requests.
      db.prepare('INSERT OR IGNORE INTO course_orders(order_id,learner,mode,amount,coupon,created_at) VALUES(?,?,?,?,?,?)')
        .run(remote.id,learner,mode,q.amount,q.coupon,Date.now());
      if (hasPass(learner)) return res.json({hasPass:true});
      order=pending(learner);
    }
    res.json({orderId:order.order_id,key,amount:order.amount,coupon:order.coupon,currency:CURRENCY});
  }));
  router.post('/verify',guarded(async (req,res)=>{
    const body = req.body || {};
    const order = typeof body.razorpay_order_id === 'string' && orderById(body.razorpay_order_id);
    const paymentId = body.razorpay_payment_id;
    if (!order || order.learner !== req.user.id || !paymentIdPattern.test(paymentId) ||
        !signatureMatches(secret, order.order_id+'|'+paymentId,body.razorpay_signature)) return res.status(400).json({error:'Unable to verify that payment.'});
    const payment = await gateway('payments/'+paymentId);
    if (payment.order_id !== order.order_id || payment.id !== paymentId) return res.status(400).json({error:'Payment does not match this order.'});
    record(payment);
    res.json(status(req.user.id));
  }));
  router.post('/reconcile',guarded(async(req,res)=>{
    if (ready && !hasPass(req.user.id)) {
      const orders = db.prepare("SELECT * FROM course_orders WHERE learner=? AND mode=? AND status='pending' ORDER BY created_at DESC").all(req.user.id,mode);
      for (const order of orders) {await reconcile(order); if (hasPass(req.user.id)) break;}
    }
    res.json(status(req.user.id));
  }));
  return {router,webhook,hasPass,status,mode};
}
module.exports={payments};
