const express = require('express');
const {createHmac, randomUUID, timingSafeEqual} = require('node:crypto');
const {storage} = require('../storage');
const catalog = require('./catalog');
const receipts = require('./receipts');

const CURRENCY='INR';
const {priceFor}=require('./pricing');
const products=new Map(catalog.map(c=>[c.id.replace(/^nptel-/,'') ,c]));
const publicId=id=>id.replace(/^nptel-/,'');
const paymentIdPattern=/^pay_[A-Za-z0-9]+$/;
function signatureMatches(secret,bytes,signature){
  if(!secret || typeof signature!=='string' || !/^[a-f0-9]{64}$/i.test(signature))return false;
  return timingSafeEqual(createHmac('sha256',secret).update(bytes).digest(),Buffer.from(signature,'hex'));
}

function payments(database,auth,env=process.env,request=require('../provider-http').providerJson){
  const db=storage(database);
  const key=env.RAZORPAY_KEY_ID||'',secret=env.RAZORPAY_KEY_SECRET||'';
  const mode=key.startsWith('rzp_test_')?'test':'live';
  const ready=!!(db && /^rzp_(test|live)_[a-z0-9]+$/.test(key) && secret && (mode==='test'||env.RAZORPAY_WEBHOOK_SECRET));
  const router=express.Router();
  let coupons={AGNIBYTES30:{percent:30}};
  try {coupons={...coupons,...JSON.parse(env.COURSE_COUPONS_JSON || '{}')};}
  catch {console.warn('Additional coupons disabled. Check COURSE_COUPONS_JSON.');}

  if(db){
    db.exec(`CREATE TABLE IF NOT EXISTS course_orders (
      order_id TEXT PRIMARY KEY, learner TEXT NOT NULL, mode TEXT NOT NULL,
      amount INTEGER NOT NULL, coupon TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
      payment_id TEXT UNIQUE, created_at INTEGER NOT NULL
    );`);
    // Existing orders always represented the all-course pass.
    db.migrate('course_orders',{
      product:"TEXT NOT NULL DEFAULT 'all'",channel:"TEXT NOT NULL DEFAULT 'gateway'",
      coordinator:'TEXT',reference:'TEXT',reviewed_by:'TEXT',reviewed_at:'INTEGER',reason:'TEXT',qr_url:'TEXT',expires_at:'INTEGER'
    });
    db.exec(`DROP INDEX IF EXISTS course_pending_pass;
      CREATE UNIQUE INDEX IF NOT EXISTS course_pending_product ON course_orders(learner,mode,product) WHERE status='pending';
      CREATE UNIQUE INDEX IF NOT EXISTS course_pending_approval ON course_orders(learner,mode,product) WHERE status='review';
      CREATE INDEX IF NOT EXISTS course_review_queue ON course_orders(mode,status,created_at);
      CREATE INDEX IF NOT EXISTS course_coordinator_newest ON course_orders(mode,created_at) WHERE channel='coordinator';
      CREATE INDEX IF NOT EXISTS course_order_access ON course_orders(learner,mode,status);`);
    receipts.install(db);
  }
  const entitlements=async learner=>new Set(db?(await db.prepare("SELECT product FROM course_orders WHERE learner=? AND mode=? AND status='paid'").all(learner,mode)).map(o=>o.product):[]);
  const hasPass=async learner=>(await entitlements(learner)).has('all');
  const hasAccess=async(learner,product)=>{
    const paid=await entitlements(learner);
    return paid.has('all')||paid.has(publicId(product));
  };
  const pending=(learner,product)=>db.prepare("SELECT * FROM course_orders WHERE learner=? AND mode=? AND product=? AND status='pending'").get(learner,mode,product);
  const orderById=id=>db.prepare('SELECT * FROM course_orders WHERE mode=? AND order_id=?').get(mode,id);
  function quote(product,raw){
    if(raw!=null && typeof raw!=='string')return null;
    const price=priceFor(product),coupon=(raw||'').trim().toUpperCase();
    let discount=0;
    if(coupon){
      if(!Object.hasOwn(coupons,coupon))return null;
      const rule=coupons[coupon];
      if(!rule || typeof rule!=='object')return null;
      discount=Number.isInteger(rule.percent)&&rule.percent>0&&rule.percent<=100?Math.round(price*rule.percent/100):rule.paiseOff;
      if(!Number.isInteger(discount)||discount<=0||discount>price)return null;
    }
    return {product,coupon,amount:price-discount,price,currency:CURRENCY};
  }
  async function gateway(path,body){
    const response=await request('https://api.razorpay.com/v1/'+path,{
      method:body?'POST':'GET',signal:AbortSignal.timeout(12000),
      headers:{Authorization:'Basic '+Buffer.from(key+':'+secret).toString('base64'),'Content-Type':'application/json'},
      ...(body&&{body:JSON.stringify(body)}),
    });
    if(!response.ok)throw Error('Gateway request failed');
    return response.json();
  }
  async function record(payment,qrId){
    if(!payment||!paymentIdPattern.test(payment.id))return;
    const order=qrId ? await orderById(qrId) : typeof payment.order_id==='string'?await orderById(payment.order_id):
      await db.prepare("SELECT * FROM course_orders WHERE payment_id=? AND mode=? AND channel='gateway_qr'").get(payment.id,mode);
    if(qrId ? order?.channel!=='gateway_qr' : !['gateway','gateway_qr'].includes(order?.channel))return;
    if(order.channel==='gateway_qr' && !qrId && order.payment_id!==payment.id)return;
    if(!order || !paymentIdPattern.test(payment.id) || payment.currency!==CURRENCY || payment.amount!==order.amount)return;
    if(order.payment_id && order.payment_id!==payment.id)return;
    if(payment.status==='refunded'||payment.amount_refunded>=order.amount){
      await db.prepare("UPDATE course_orders SET status='refunded',payment_id=? WHERE order_id=? AND (payment_id IS NULL OR payment_id=?)").run(payment.id,order.order_id,payment.id);
    }else if(payment.status==='captured'&&payment.captured===true){
      await db.transaction(async()=>{
        const changed=await db.prepare("UPDATE course_orders SET status='paid',payment_id=? WHERE order_id=? AND status IN ('pending','expired')").run(payment.id,order.order_id);
        if(changed.changes)await receipts.issue(db,order,Date.now());
      }).immediate();
    }
  }
  async function reconcile(order){
    if(order.channel==='gateway_qr'){
      const list=await gateway('payments/qr_codes/'+order.order_id+'/payments');
      for(const p of list.items||[])await record(p,order.order_id);
      if(order.expires_at<=Date.now())await db.prepare("UPDATE course_orders SET status='expired' WHERE order_id=? AND status='pending'").run(order.order_id);
      return;
    }
    const list=await gateway('orders/'+order.order_id+'/payments');
    const payments=(list.items||[]).filter(p=>p.order_id===order.order_id);
    for(const payment of payments)await record(payment);
    return payments;
  }
  const guarded=fn=>async(req,res)=>{
    try{await fn(req,res);}
    catch{res.status(503).json({error:'Payment confirmation is temporarily unavailable. Check payment status before paying again.'});}
  };
  const webhook=guarded(async(req,res)=>{
    if(!Buffer.isBuffer(req.body)||!signatureMatches(env.RAZORPAY_WEBHOOK_SECRET,req.body,req.get('x-razorpay-signature')))return res.status(400).json({error:'Invalid webhook signature.'});
    if(!db)return res.sendStatus(503);
    let event;
    try{event=JSON.parse(req.body.toString('utf8'));}catch{return res.sendStatus(400);}
    if(['order.paid','payment.captured'].includes(event.event))await record(event.payload?.payment?.entity);
    if(event.event==='qr_code.credited'){
      const id=event.payload?.qr_code?.entity?.id;
      const reported=event.payload?.payment?.entity;
      if(typeof id==='string'&&/^qr_[a-z0-9]+$/i.test(id)&&paymentIdPattern.test(reported?.id)){
        const order=await orderById(id);
        if(order?.channel==='gateway_qr'&&reported.amount===order.amount&&reported.currency===CURRENCY&&
           reported.status==='captured'&&reported.captured===true&&['pending','expired'].includes(order.status)){
          // An older credit webhook can arrive after the refund event.
          const current=await gateway('payments/'+reported.id);
          if(current.id===reported.id)await record(current,id);
        }
      }
    }
    if(event.event==='refund.processed'){
      const id=event.payload?.refund?.entity?.payment_id;
      if(paymentIdPattern.test(id)){
        const linked=await db.prepare("SELECT order_id FROM course_orders WHERE payment_id=? AND mode=? AND channel='gateway_qr'").get(id,mode);
        const p=await gateway('payments/'+id);
        if(p.id===id)await record(p,linked?.order_id);
      }
    }
    res.json({ok:true});
  });
  router.use(auth,(req,res,next)=>{
    res.set('Cache-Control','no-store');
    if(!db)return res.status(503).json({error:'Learner storage is unavailable.'});
    const product=(req.method==='GET'?req.query.product:req.body?.product)??'all';
    if(product!=='all'&&!products.has(product))return res.status(400).json({error:'Unknown course.'});
    req.product=product;
    next();
  });
  receipts.routes(router,db,mode);
  const extras=require('./reviews').checkoutExtras({db,router,mode,quote,status,hasAccess,env,ready,pending,guarded,gateway,reconcile});
  async function status(learner,product='all'){
    const [paid,current,review]=await Promise.all([entitlements(learner),db&&pending(learner,product),db&&extras.latest(learner,product)]);
    const price=priceFor(product);
    const access=paid.has('all')||paid.has(product);
    return {product,hasPass:paid.has('all'),hasAccess:access,
      receipt:access?await receipts.forProduct(db,mode,learner,product):null,
      purchased:[...paid].filter(p=>p!=='all'),ready,mode,price,currency:CURRENCY,
      methods:extras.methods,review:review&&['review','rejected'].includes(review.status)?review:null,
      qr:current?.channel==='gateway_qr'?{image:current.qr_url,expires:current.expires_at}:null,
      pendingQuote:current?{product,coupon:current.coupon,amount:current.amount,price}:null};
  }
  router.get('/status',guarded(async(req,res)=>res.json(await status(req.user.id,req.product))));
  router.post('/quote',(req,res)=>{
    const q=quote(req.product,req.body?.coupon);
    if(!q)return res.status(400).json({error:'This coupon code is not valid.'});
    res.json(q);
  });
  router.post('/change-method',guarded(async(req,res)=>{
    const learner=req.user.id,product=req.product;
    const order=await pending(learner,product);
    if(!order)return res.json(await status(learner,product));
    if(order.channel!=='gateway'||!ready||order.amount!==req.body.amount||order.coupon!==req.body.coupon)
      return res.status(409).json({error:'Refresh your existing payment before switching methods.'});
    const attempts=await reconcile(order);
    if(await hasAccess(learner,product))return res.json(await status(learner,product));
    if(attempts.some(p=>p.status!=='failed'&&p.status!=='refunded'))
      return res.status(409).json({error:'A payment is being processed. Check payment status before continuing.'});
    // Preserve the order ID for signed callbacks if an earlier checkout settles late.
    await db.prepare("UPDATE course_orders SET status='expired' WHERE order_id=? AND status='pending'").run(order.order_id);
    res.json(await status(learner,product));
  }));
  router.post('/orders',guarded(async(req,res)=>{
    const learner=req.user.id,product=req.product;
    if(await hasAccess(learner,product))return res.json(await status(learner,product));
    if(!ready)return res.status(503).json({error:'Checkout is not open yet.'});
    if((await extras.latest(learner,product))?.status==='review')return res.status(409).json({error:'Your request is awaiting approval.'});
    let order=await pending(learner,product);
    if(order?.channel==='gateway_qr')return res.status(409).json({error:'Check your existing QR payment first.'});
    const q=order||quote(product,req.body?.coupon);
    if(!q)return res.status(400).json({error:'This coupon code is not valid.'});
    if(q.amount===0)return res.status(400).json({error:'Redeem the full discount without checkout.'});
    if(order){
      await reconcile(order);
      if(await hasAccess(learner,product))return res.json(await status(learner,product));
      order=await pending(learner,product);
    }
    if(!order){
      const remote=await gateway('orders',{amount:q.amount,currency:CURRENCY,receipt:randomUUID(),partial_payment:false});
      if(!/^order_[a-z0-9]+$/i.test(remote.id)||remote.amount!==q.amount||remote.currency!==CURRENCY)throw Error('Invalid order');
      await db.prepare('INSERT OR IGNORE INTO course_orders(order_id,learner,mode,amount,coupon,created_at,product) VALUES(?,?,?,?,?,?,?)')
        .run(remote.id,learner,mode,q.amount,q.coupon,Date.now(),product);
      if(await hasAccess(learner,product))return res.json(await status(learner,product));
      order=await pending(learner,product);
    }
    if(order?.channel!=='gateway')return res.status(409).json({error:'Check your open payment first.'});
    res.json({product,orderId:order.order_id,key,amount:order.amount,coupon:order.coupon,currency:CURRENCY});
  }));
  router.post('/verify',guarded(async(req,res)=>{
    const body=req.body||{};
    const order=typeof body.razorpay_order_id==='string' && await orderById(body.razorpay_order_id);
    const paymentId=body.razorpay_payment_id;
    if(!order||order.channel!=='gateway'||order.learner!==req.user.id||order.product!==req.product||!paymentIdPattern.test(paymentId)||
       !signatureMatches(secret,order.order_id+'|'+paymentId,body.razorpay_signature))return res.status(400).json({error:'Unable to verify that payment.'});
    const payment=await gateway('payments/'+paymentId);
    if(payment.order_id!==order.order_id||payment.id!==paymentId)return res.status(400).json({error:'Payment does not match this order.'});
    await record(payment);
    res.json(await status(req.user.id,order.product));
  }));
  router.post('/reconcile',guarded(async(req,res)=>{
    const learner=req.user.id,product=req.product;
    if(ready&&!await hasAccess(learner,product)){
      const order=await pending(learner,product);
      if(order)await reconcile(order);
    }
    res.json(await status(learner,product));
  }));
  return {router,webhook,hasPass,hasAccess,entitlements,status,mode};
}
module.exports={payments};
