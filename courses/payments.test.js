const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createHmac, scryptSync} = require('node:crypto');
const express = require('express');
const Database = require('better-sqlite3');
const {payments} = require('./payments');
const {courseRoutes} = require('./routes');
const {adminRoutes} = require('../admin');

const sign = (key,value) => createHmac('sha256',key).update(value).digest('hex');

async function setup(t, overrides={}) {
  const db = new Database(':memory:');
  const auth = (req,res,next) => {
    if (!req.get('authorization')) return res.sendStatus(401);
    req.user={id:req.get('authorization'),name:'Learner'};next();
  };
  const env = {RAZORPAY_KEY_ID:'rzp_test_example',RAZORPAY_KEY_SECRET:'test_secret',RAZORPAY_WEBHOOK_SECRET:'test_hook',
    COURSE_COUPONS_JSON:'{"LESS":{"percent":10}}',...overrides};
  const captures = new Map(), created=[];
  async function gateway(url, options) {
    let data;
    if (options.method === 'POST') {
      const body=JSON.parse(options.body);
      data={...body, id:'order_'+(created.length+1)};created.push(data);
    } else if (url.endsWith('/payments')) {
      const id=url.split('/').at(-2);
      data={items:[...captures.values()].filter(p=>p.order_id===id)};
    } else data=captures.get(url.split('/').pop());
    return {ok:!!data,json:async()=>data};
  }
  const billing=payments(db,auth,env,gateway);
  const app=express();
  app.post('/api/payments/webhook',express.raw({type:'application/json'}),billing.webhook);
  app.use(express.json());
  app.use('/api/payments',billing.router);
  app.use('/api/admin',adminRoutes(db,env));
  db.exec('CREATE TABLE users(id TEXT PRIMARY KEY, name TEXT,email TEXT,city TEXT,goal TEXT,skill_analysis TEXT,roadmap TEXT)');
  // Existing free enrollment survives the migration to paid access.
  db.exec("CREATE TABLE course_enrollments(learner TEXT, course TEXT, progress TEXT DEFAULT '{}', PRIMARY KEY(learner,course))");
  db.prepare('INSERT INTO course_enrollments(learner,course) VALUES(?,?)').run('prior','nptel-106105171');
  app.use('/api',courseRoutes(db,auth,Date.now,undefined,billing));
  const server=app.listen(0,'127.0.0.1');
  await new Promise(r=>server.once('listening',r));
  t.after(async()=>{await new Promise(r=>server.close(r));db.close();});
  async function api(path, body, user='a', extra={}) {
    const res=await fetch('http://127.0.0.1:'+server.address().port+'/api'+path,{method:body===undefined?'GET':'POST',
      headers:{'Content-Type':'application/json',...(user&&{Authorization:user}),...extra},body:JSON.stringify(body)});
    return {res,status:res.status,data:res.headers.get('content-type')?.includes('application/json')?await res.json():null};
  }
  function hook(event) { return api('/payments/webhook',event,'',{'x-razorpay-signature':sign('test_hook',JSON.stringify(event))}); }
  return {api,captures,created,hook};
}
test('server prices the pass and coupon, verifies capture, shares pass across courses and handles refunds',async t=>{
  const {api,captures,hook}=await setup(t);
  const course='/courses/106105171';
  assert.equal((await api(course+'/enroll',{})).status,402);
  assert.equal((await api(course,undefined,'prior')).data.enrolled,true);
  assert.equal((await api('/payments/orders',{},'')).status,401);
  assert.equal((await api('/payments/orders',{coupon:'fake'})).status,400);
  assert.equal((await api('/payments/quote',{})).data.amount,59900);
  const order=(await api('/payments/orders',{coupon:' less ',amount:1})).data;
  assert.equal(order.amount,53910);
  assert.equal((await api('/payments/orders',{coupon:'LESS'})).data.orderId,order.orderId);
  const sameOrder=(await api('/payments/orders',{})).data;
  assert.equal(sameOrder.orderId,order.orderId); assert.equal(sameOrder.amount,53910);
  const p={id:'pay_first',order_id:order.orderId,status:'authorized',captured:false,currency:'INR',amount:53910};
  captures.set(p.id,p);
  const verify={razorpay_order_id:order.orderId,razorpay_payment_id:p.id,razorpay_signature:sign('test_secret',order.orderId+'|'+p.id)};
  assert.equal((await api('/payments/verify',verify,'b')).status,400);
  assert.equal((await api('/payments/verify',{...verify,razorpay_signature:'invalid'})).status,400);
  assert.equal((await api('/payments/verify',verify)).data.hasPass,false);
  p.status='captured';p.captured=true;p.amount=1;
  assert.equal((await api('/payments/verify',verify)).data.hasPass,false);
  p.amount=53910;
  assert.equal((await api('/payments/verify',verify)).data.hasPass,true);
  assert.equal((await api('/payments/orders',{})).data.hasPass,true);
  const enrolled=(await api(course+'/enroll',{})).data;
  assert.ok(enrolled.lectures[0].mediaUrl);
  assert.equal((await api('/courses/110105156/enroll',{})).data.enrolled,true);
  assert.equal((await api('/payments/status',undefined,'b')).data.hasPass,false);
  const event={event:'payment.captured',payload:{payment:{entity:{...p}}}};
  assert.equal((await api('/payments/webhook',event,'')).status,400);
  assert.equal((await hook(event)).status,200);
  p.amount_refunded=53910;p.status='refunded';
  assert.equal((await hook({event:'refund.processed',payload:{refund:{entity:{payment_id:p.id}}}})).status,200);
  assert.equal((await hook(event)).status,200);
  assert.equal((await api('/payments/status')).data.hasPass,false);
  assert.equal((await api(course)).data.lectures[0].mediaUrl,undefined);
  assert.equal((await api(course+'/lectures/'+enrolled.lectures[0].id+'/play',{position:0})).status,403);
});
test('a lost checkout callback is recovered by webhook or reconciliation; invalid coupons rejected',async t=>{
  const {api,captures,hook}=await setup(t,{COURSE_COUPONS_JSON:'{}'});
  assert.equal((await api('/payments/quote',{coupon:'LESS'})).status,400);
  for(const learner of ['recover','webhook']) {
    const order=(await api('/payments/orders',{},learner)).data;
    assert.equal(order.amount,59900);
    const p={id:'pay_'+learner,order_id:order.orderId,status:'captured',captured:true,currency:'INR',amount:59900};
    captures.set(p.id,p);
    if (learner==='recover') await api('/payments/reconcile',{},learner);
    else {const e={event:'order.paid',payload:{payment:{entity:p}}};await hook(e);await hook(e);}
    assert.equal((await api('/payments/status',undefined,learner)).data.hasPass,true);
  }
});
test('unconfigured checkout takes no payment and administrator sessions are independent',async t=>{
  const salt='ab'.repeat(16),password='example-test-only';
  const {api}=await setup(t,{RAZORPAY_KEY_ID:'',ADMIN_ACCOUNTS_JSON:JSON.stringify({staff:salt+':'+scryptSync(password,salt,64).toString('hex')})});
  assert.equal((await api('/payments/status')).data.ready,false);
  assert.equal((await api('/payments/orders',{})).status,503);
  assert.equal((await api('/admin/overview')).status,401);
  assert.equal((await api('/admin/login',{login:'learner',password})).status,401);
  const login=await api('/admin/login',{login:'staff',password},'');
  assert.equal(login.status,200);
  const cookie=login.res.headers.get('set-cookie').split(';')[0];
  assert.equal((await api('/admin/overview',undefined,'',{Cookie:cookie})).status,200);
  assert.equal((await api('/courses',undefined,'',{Cookie:cookie})).status,401);
  await api('/admin/logout',{},'',{Cookie:cookie});
  assert.equal((await api('/admin/overview',undefined,'',{Cookie:cookie})).status,401);
});

test('₹99 purchases and the launch coupon are scoped to the selected product, including refunds',async t=>{
  const {api,captures,hook}=await setup(t,{COURSE_COUPONS_JSON:'{}'});
  const product='106106212', other='106105171',coupon='agnibytes30';
  const quote=async body=>(await api('/payments/quote',body)).data;
  assert.equal((await quote({product})).amount,9900);
  assert.equal((await quote({product,coupon})).amount,6930);
  assert.equal((await quote({coupon})).amount,41930);
  assert.equal((await api('/payments/orders',{product:'unknown'})).status,400);
  const single=(await api('/payments/orders',{product,coupon,amount:1})).data;
  const bundle=(await api('/payments/orders',{coupon})).data;
  assert.notEqual(bundle.orderId,single.orderId);
  assert.equal(single.amount,6930);assert.equal(bundle.amount,41930);
  const capture=async(order,id)=>{
    const p={id,order_id:order.orderId,status:'captured',captured:true,currency:'INR',amount:order.amount};
    captures.set(id,p);
    const verify={razorpay_order_id:order.orderId,razorpay_payment_id:id,razorpay_signature:sign('test_secret',order.orderId+'|'+id)};
    if(order.product!=='all')assert.equal((await api('/payments/verify',verify)).status,400);
    const result=await api('/payments/verify',{...verify,product:order.product});
    assert.equal(result.data.hasAccess,true);
    return p;
  };
  const one=await capture(single,'pay_one');
  assert.equal((await api('/payments/status?product='+product)).data.hasPass,false);
  assert.equal((await api('/payments/status?product='+product,undefined,'different')).data.hasAccess,false);
  assert.equal((await api('/courses/'+product+'/enroll',{})).status,200);
  assert.equal((await api('/courses/'+other+'/enroll',{})).status,402);
  const all=await capture(bundle,'pay_bundle');
  assert.equal((await api('/courses/'+other+'/enroll',{})).status,200);
  const refund=async p=>{
    p.status='refunded';p.amount_refunded=p.amount;
    await hook({event:'refund.processed',payload:{refund:{entity:{payment_id:p.id}}}});
  };
  await refund(all);
  assert.equal((await api('/courses/'+product)).data.enrolled,true);
  assert.equal((await api('/courses/'+other)).data.enrolled,false);
  await refund(one);
  assert.equal((await api('/courses/'+product)).data.enrolled,false);
});
