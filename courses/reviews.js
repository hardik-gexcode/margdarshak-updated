const {randomUUID}=require('node:crypto');
const receipts=require('./receipts');

function checkoutExtras({db,router,mode,quote,status,hasAccess,env,ready,pending,guarded,gateway,reconcile}){
  const dynamic=!!(ready&&env.RAZORPAY_QR_ENABLED!=='false');
  let allowed=false;
  try{allowed=Object.values(JSON.parse(env.ADMIN_ACCOUNTS_JSON||'{}')).some(v=>/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(v));}catch{}
  const latest=(learner,product)=>db.prepare(`SELECT order_id,product,amount,coupon,channel,status,reason,created_at FROM course_orders
    WHERE learner=? AND mode=? AND (product=? OR product='all') AND channel='coordinator'
    ORDER BY (status='review') DESC,created_at DESC LIMIT 1`).get(learner,mode,product);
  const methods={coordinator:allowed,gatewayQr:dynamic};
  const check=(req,res)=>{
    const q=quote(req.product,req.body?.coupon);
    if(!q)res.status(400).json({error:'This coupon code is not valid.'});
    else if(q.amount!==req.body?.amount)res.status(409).json({error:'The total changed. Review the price and try again.'});
    else return q;
    return null;
  };
  router.post('/redeem',guarded(async(req,res)=>{
    const q=check(req,res);
    if(!q)return;
    if(q.amount!==0||!q.coupon)return res.status(400).json({error:'A full discount is required.'});
    const learner=req.user.id;
    const blocked=await db.transaction(async()=>{
      if(await hasAccess(learner,q.product))return;
      if(await pending(learner,q.product)||(await latest(learner,q.product))?.status==='review')return true;
      await db.prepare(`INSERT INTO course_orders
        (order_id,learner,mode,amount,coupon,status,created_at,product,channel)
        VALUES (?,?,?,0,?,'paid',?,?,'coupon')`).run('coupon_'+randomUUID(),learner,mode,q.coupon,Date.now(),q.product);
      await req.activity?.(learner,'Redeemed a full discount',q.product);
    }).immediate();
    if(blocked)return res.status(409).json({error:'Check your existing payment or approval request first.'});
    res.json(await status(learner,q.product));
  }));
  router.post('/requests',guarded(async(req,res)=>{
    const q=check(req,res);
    if(!q)return;
    const {channel,confirmed}=req.body;
    if(channel!=='coordinator'||!allowed||confirmed!==true||q.amount<=0)
      return res.status(400).json({error:'Select a valid payment method and confirm your payment.'});
    const clean=x=>typeof x==='string'?x.trim().replace(/\s+/g,' '):'';
    const coordinator=clean(req.body.coordinator);
    const reference=clean(req.body.reference);
    if(coordinator.length<2||coordinator.length>80||reference.length>80)
      return res.status(400).json({error:'Enter the coordinator’s name and an optional class or receipt reference.'});
    const learner=req.user.id;
    const problem=await db.transaction(async()=>{
      if(await hasAccess(learner,q.product))return;
      if(await pending(learner,q.product))return 'Check your existing payment before requesting approval.';
      if((await latest(learner,q.product))?.status==='review')return 'A request is already awaiting approval.';
      await db.prepare(`INSERT INTO course_orders
        (order_id,learner,mode,amount,coupon,status,created_at,product,channel,coordinator,reference)
        VALUES (?,?,?,?,?,'review',?,?,?,?,?)`)
        .run('request_'+randomUUID(),learner,mode,q.amount,q.coupon,Date.now(),q.product,channel,coordinator,reference);
      await req.activity?.(learner,'Requested coordinator approval',q.product);
    }).immediate();
    if(problem)return res.status(409).json({error:problem});
    res.json(await status(learner,q.product));
  }));
  router.post('/gateway-qr',guarded(async(req,res)=>{
    if(!dynamic)return res.status(503).json({error:'Gateway QR is unavailable.'});
    const q=check(req,res);
    if(!q)return;
    if(!q.amount)return res.status(400).json({error:'No payment is required.'});
    const learner=req.user.id;
    if(await hasAccess(learner,q.product))return res.json(await status(learner,q.product));
    if((await latest(learner,q.product))?.status==='review')return res.status(409).json({error:'Payment is already under review.'});
    let existing=await pending(learner,q.product);
    if(existing?.channel==='gateway_qr'&&existing.expires_at<=Date.now()){
      await reconcile(existing);
      if(await hasAccess(learner,q.product))return res.json(await status(learner,q.product));
      existing=await pending(learner,q.product);
    }
    if(!existing){
      const close=Math.floor(Date.now()/1000)+15*60;
      const qr=await gateway('payments/qr_codes',{type:'upi_qr',usage:'single_use',fixed_amount:true,payment_amount:q.amount,
        name:'Margdarshak',description:'Course access',close_by:close});
      if(!/^qr_[a-zA-Z0-9]+$/.test(qr.id)||qr.status!=='active'||qr.payment_amount!==q.amount||
        qr.usage!=='single_use'||qr.fixed_amount!==true||!/^https:\/\//.test(qr.image_url))throw Error('Invalid QR response');
      await db.prepare(`INSERT OR IGNORE INTO course_orders
        (order_id,learner,mode,amount,coupon,created_at,product,channel,qr_url,expires_at)
        VALUES (?,?,?,?,?,?,?,'gateway_qr',?,?)`).run(qr.id,learner,mode,q.amount,q.coupon,Date.now(),q.product,qr.image_url,(qr.close_by||close)*1000);
      existing=await pending(learner,q.product);
    }
    if(existing?.channel!=='gateway_qr'||existing.amount!==q.amount)return res.status(409).json({error:'Another order is open. Check its status first.'});
    res.json(await status(learner,q.product));
  }));
  return {methods,latest};
}

function reviewRoutes(router,db,env,courseName){
  const mode=env.RAZORPAY_KEY_ID?.startsWith('rzp_test_')?'test':'live';
  receipts.routes(router,db,mode,true);
  router.get('/payments',async(req,res)=>{
    const offset=Math.max(0,Math.min(parseInt(req.query.offset,10)||0,1e7));
    const decided=req.query.history==='true';
    // Keep the notification timestamp after a decision. Count only pending
    // rows and look up the last submission via its own index.
    const counts=await db.prepare(`SELECT count(*) total,
      (SELECT max(created_at) FROM course_orders WHERE mode=? AND channel='coordinator') newest
      FROM course_orders WHERE mode=? AND status='review' AND channel='coordinator'`).get(mode,mode);
    if(req.query.summary==='true')return res.json({mode,...counts});
    const rows=await
      db.prepare(`SELECT o.order_id,o.learner,o.product,o.amount,o.coupon,o.channel,o.reference,o.coordinator,o.created_at,
        o.status,o.reason,o.reviewed_by,o.reviewed_at,u.name,u.email,r.seq,r.issued_at FROM course_orders o JOIN users u ON u.id=o.learner
        LEFT JOIN course_receipts r ON r.order_id=o.order_id
        WHERE o.mode=? AND o.channel='coordinator' AND ${decided?"o.status IN ('paid','rejected')":"o.status='review'"}
        ORDER BY ${decided?'o.reviewed_at DESC':'o.created_at ASC'},o.order_id LIMIT 21 OFFSET ?`).all(mode,offset);
    res.json({mode,...counts,more:rows.length>20,rows:rows.slice(0,20).map(row=>({...row,title:courseName(row.product),
      receipt:row.seq?receipts.numberOf({...row,mode}):null}))});
  });
  router.post('/payments/:id',async(req,res)=>{
    const {decision}=req.body||{};
    if(!req.is('application/json')||req.get('x-admin-action')!=='review'||!['approve','reject'].includes(decision))
      return res.status(400).json({error:'Confirm your payment decision.'});
    const reason=decision==='reject'&&typeof req.body.reason==='string'?req.body.reason.trim():'';
    if(decision==='reject'&&(!reason||reason.length>180))return res.status(400).json({error:'Add a short reason for the learner.'});
    let receipt;
    const result=await db.transaction(async()=>{
      const o=await db.prepare("SELECT * FROM course_orders WHERE order_id=? AND mode=? AND channel='coordinator'").get(req.params.id,mode);
      if(!o||o.status!=='review')return 'This request was already handled or is unavailable.';
      if(decision==='approve'&&await db.prepare("SELECT 1 FROM course_orders WHERE mode=? AND learner=? AND status='paid' AND product IN ('all',?)").get(mode,o.learner,o.product))return 'Access is already active. Check for a duplicate payment before closing this request.';
      const at=Date.now();
      const changed=await db.prepare(`UPDATE course_orders SET status=?,reviewed_by=?,reviewed_at=?,reason=?
        WHERE order_id=? AND status='review'`).run(decision==='approve'?'paid':'rejected',req.admin,at,reason,o.order_id);
      if(!changed.changes)return 'Another admin already handled this request.';
      if(decision==='approve')receipt=await receipts.issue(db,o,at);
      await req.activity?.(o.learner,decision==='approve'?'Payment approved':'Payment rejected',courseName(o.product)+' · '+req.admin);
    }).immediate();
    if(result)return res.status(409).json({error:result});
    res.json({ok:true,receipt});
  });
}
module.exports={checkoutExtras,reviewRoutes};
