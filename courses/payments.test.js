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
      data=url.endsWith('/payments/qr_codes')?{...body,id:'qr_'+(created.length+1),status:'active',image_url:'https://rzp.io/i/fixture'}:
        {...body, id:'order_'+(created.length+1)};
      created.push(data);
    } else if (url.endsWith('/payments')) {
      const id=url.split('/').at(-2);
      data={items:[...captures.values()].filter(p=>p.order_id===id||p.qrId===id)};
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
  db.prepare("INSERT INTO users(id,name,email) VALUES (?,?,?)").run("a","Learner","test@example.invalid");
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
  return {api,captures,created,hook,db};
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
  assert.deepEqual((await api('/payments/receipts')).data.rows,[]);
  p.status='captured';p.captured=true;p.amount=1;
  assert.equal((await api('/payments/verify',verify)).data.hasPass,false);
  p.amount=53910;
  const confirmed=(await api('/payments/verify',verify)).data;
  assert.equal(confirmed.hasPass,true);
  assert.equal(confirmed.receipt.amount,53910);
  assert.equal(confirmed.receipt.method,'Razorpay checkout');
  assert.match(confirmed.receipt.number,/^TEST-MD-\d{4}-\d{6}$/);
  assert.equal((await api('/payments/orders',{})).data.hasPass,true);
  const enrolled=(await api(course+'/enroll',{})).data;
  assert.ok(enrolled.lectures[0].mediaUrl);
  assert.equal((await api('/courses/110105156/enroll',{})).data.enrolled,true);
  assert.equal((await api('/payments/status',undefined,'b')).data.hasPass,false);
  const event={event:'payment.captured',payload:{payment:{entity:{...p}}}};
  assert.equal((await api('/payments/webhook',event,'')).status,400);
  assert.equal((await hook(event)).status,200);
  assert.deepEqual((await api('/payments/receipts')).data.rows,[confirmed.receipt]);
  p.amount_refunded=53910;p.status='refunded';
  assert.equal((await hook({event:'refund.processed',payload:{refund:{entity:{payment_id:p.id}}}})).status,200);
  assert.equal((await hook(event)).status,200);
  assert.deepEqual((await api('/payments/receipts')).data.rows,[{...confirmed.receipt,status:'refunded'}]);
  assert.equal((await api('/payments/status')).data.receipt,null);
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

test('all staff see pending coordinator requests but only one can decide, and only the selected product unlocks',async t=>{
  const password='staff-fixture-only',salt='ba'.repeat(16);
  const hash=salt+':'+scryptSync(password,salt,64).toString('hex');
  const {api}=await setup(t,{RAZORPAY_KEY_ID:'',ADMIN_ACCOUNTS_JSON:JSON.stringify({first:hash,second:hash,third:hash})});
  const product='106105171',course='/courses/'+product;
  const form={channel:'coordinator',product,amount:6930,coupon:'AGNIBYTES30',confirmed:true,coordinator:'Course rep',reference:'Section B'};
  assert.deepEqual((await api('/payments/status')).data.methods,{coordinator:true,gatewayQr:false});
  assert.equal((await api('/payments/requests',form,'')).status,401);
  assert.equal((await api('/payments/gateway-qr',form)).status,503);
  for(const invalid of [{confirmed:false},{channel:'gateway'},{coordinator:''},{amount:1},{coupon:'invented'}])
    assert.ok([400,409].includes((await api('/payments/requests',{...form,...invalid})).status));
  const {data}=await api('/payments/requests',form);
  assert.equal(data.review.status,'review');assert.equal(data.hasAccess,false);
  assert.deepEqual((await api('/payments/receipts')).data.rows,[]);
  assert.equal((await api('/payments/requests',form)).status,409);
  assert.equal((await api(course+'/enroll',{})).status,402);
  assert.ok(!(await api(course)).data.lectures[0].mediaUrl);
  const path='/admin/payments/'+data.review.order_id;
  assert.equal((await api('/admin/payments')).status,401);
  assert.equal((await api(path,{decision:'approve'})).status,401);
  const staff=[];
  for(const login of ['first','second','third']){
    const session=await api('/admin/login',{login,password},'');
    const cookie=session.res.headers.get('set-cookie').split(';')[0];
    const headers={cookie,'X-Admin-Action':'review'};
    const queue=(await api('/admin/payments',undefined,'',headers)).data;
    assert.equal(queue.total,1);assert.equal(queue.rows[0].reference,'Section B');assert.equal(queue.rows[0].amount,6930);
    staff.push(headers);
  }
  assert.equal((await api(path,{decision:'approve'},'',{cookie:staff[0].cookie})).status,400);
  assert.equal((await api(path,{decision:'reject'},'',staff[1])).status,400);
  const votes=await Promise.all(staff.map(h=>api(path,{decision:'approve'},'',h)));
  assert.deepEqual(votes.map(v=>v.status).sort(),[200,409,409]);
  const number=votes.find(v=>v.status===200).data.receipt;
  assert.match(number,/^MD-\d{4}-000001$/);
  const payment=(await api('/payments/status?product='+product)).data.receipt;
  assert.equal(payment.amount,6930);
  assert.equal(payment.number,number);
  assert.equal(payment.approvedBy,undefined);
  for(const headers of staff){
    const list=(await api('/admin/receipts?q='+number,undefined,'',headers)).data;
    assert.equal(list.rows.length,1);
    assert.equal(list.rows[0].number,number);
    assert.ok(list.rows[0].approvedBy);
  }
  const file='/receipts/'+number+'.pdf';
  assert.equal((await api('/payments'+file,undefined,'')).status,401);
  assert.equal((await api('/payments'+file,undefined,'other')).status,404);
  assert.equal((await api('/admin'+file)).status,401);
  assert.equal((await api('/admin/receipts')).status,401);
  for(const office of [false,true]){
    const {res}=await api((office?'/admin':'/payments')+file+'?office=true',undefined,office?'':'a',office?staff[0]:{});
    assert.equal(res.status,200);
    assert.match(res.headers.get('content-type'),/application\/pdf/);
    assert.match(res.headers.get('cache-control'),/no-store/);
    assert.ok(res.headers.get('content-disposition').includes(number+(office?'-office':'')+'.pdf'));
    const pdf=Buffer.from(await res.arrayBuffer());
    assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
    assert.equal((pdf.toString('latin1').match(/\/Type \/Page\b/g)||[]).length,1);
  }
  const classroom=(await api(course+'/enroll',{})).data;
  assert.ok(classroom.lectures[0].mediaUrl);
  assert.equal(classroom.receiptNumber,number);
  assert.equal((await api(course+'/enroll',{})).data.receiptNumber,number);
  assert.equal((await api('/courses/110105156/enroll',{})).status,402);
  const history=(await api('/admin/payments?history=true',undefined,'',staff[2])).data;
  assert.equal(history.total,0);assert.ok(history.newest);assert.ok(history.rows[0].reviewed_by);
  assert.equal(history.rows[0].receipt,number);
  const all={...form,product:'all',amount:59900,coupon:''};
  const id=(await api('/payments/requests',all)).data.review.order_id;
  assert.equal((await api('/payments/status?product=110105156')).data.review.product,'all');
  assert.equal((await api('/admin/payments/'+id,{decision:'reject',reason:'Check your receipt'},'',staff[2])).status,200);
  assert.equal((await api('/payments/receipts')).data.rows.length,1);
  assert.equal((await api('/payments/status')).data.review.reason,'Check your receipt');
  const next=(await api('/payments/requests',all)).data.review.order_id;
  assert.notEqual(next,id);
  await api('/admin/payments/'+next,{decision:'approve'},'',staff[1]);
  const second=(await api('/payments/status')).data.receipt;
  assert.notEqual(number,second.number);
  assert.equal((await api('/payments/status?product='+product)).data.receipt.number,number);
  assert.equal((await api('/courses/110105156/enroll',{})).status,200);
});
test('a server-configured 100% coupon works without gateway credentials and never trusts the browser total',async t=>{
  const {api,created,db}=await setup(t,{RAZORPAY_KEY_ID:'',COURSE_COUPONS_JSON:'{"SCHOLAR":{"percent":100}}'});
  const input={product:'106105171',coupon:' scholar ',amount:0};
  for(const coupon of ['','INVALID','AGNIBYTES30'])
    assert.notEqual((await api('/payments/redeem',{...input,coupon})).status,200);
  assert.equal((await api('/payments/quote',input)).data.amount,0);
  assert.equal((await api('/payments/redeem',input)).data.hasAccess,true);
  assert.equal((await api('/payments/redeem',input)).data.hasPass,false);
  assert.equal((await api('/payments/redeem',{...input,product:'all'})).data.hasPass,true);
  assert.equal((await api('/payments/status',undefined,'other')).data.hasPass,false);
  assert.equal(db.prepare('SELECT count(*) n FROM course_orders').get().n,2);
  assert.deepEqual((await api('/payments/receipts')).data.rows,[]);
  assert.equal(created.length,0);
});
test('single-use Razorpay QR checks capture, amount, signature, duplicate receipt delivery, refund, expiry and recovery',async t=>{
  const password='test-only-password',salt='ac'.repeat(16);
  const {api,hook,created,captures,db}=await setup(t,{ADMIN_ACCOUNTS_JSON:JSON.stringify({staff:salt+':'+scryptSync(password,salt,64).toString('hex')})});
  const path='/payments/gateway-qr',body={coupon:'LESS',amount:53910};
  assert.equal((await api(path,{...body,amount:100})).status,409);
  const {data}=await api(path,body);
  assert.ok(data.qr.image.startsWith('https://'));assert.equal(data.hasPass,false);
  await api(path,body);assert.equal(created.length,1);
  const qr=created[0];assert.equal(qr.payment_amount,53910);assert.equal(qr.fixed_amount,true);assert.equal(qr.usage,'single_use');
  assert.equal((await api('/payments/orders',{})).status,409);
  const p={id:'pay_QR',order_id:null,qrId:qr.id,status:'captured',captured:true,currency:'INR',amount:1};
  const event={event:'qr_code.credited',payload:{qr_code:{entity:qr},payment:{entity:p}}};
  captures.set(p.id,p);
  assert.equal((await api('/payments/webhook',event)).status,400);
  await hook(event);assert.equal((await api('/payments/status')).data.hasAccess,false);
  p.amount=53910;p.captured=false;
  await hook(event);assert.equal((await api('/payments/status')).data.hasAccess,false);
  p.captured=true;
  await hook(event);await hook(event);assert.equal((await api('/payments/status')).data.hasAccess,true);
  const receipts=(await api('/payments/receipts')).data.rows;
  assert.equal(receipts.length,1);
  assert.equal(receipts[0].method,'UPI QR via Razorpay');
  assert.equal((await api('/payments/receipts/'+receipts[0].number+'.pdf')).status,200);
  const auth=await api('/admin/login',{login:'staff',password},'');
  const headers={cookie:auth.res.headers.get('set-cookie').split(';')[0]};
  const register=(await api('/admin/receipts?q=pay_QR',undefined,'',headers)).data;
  assert.equal(register.rows.length,1);
  assert.equal(register.rows[0].number,receipts[0].number);
  assert.equal(register.rows[0].paymentId,p.id);
  assert.equal(register.rows[0].amount,53910);
  assert.equal(register.rows[0].approvedBy,null);
  const office=await api('/admin/receipts/'+receipts[0].number+'.pdf',undefined,'',headers);
  assert.equal(office.status,200);
  assert.ok(office.res.headers.get('content-disposition').includes('-office.pdf'));
  assert.equal(Buffer.from(await office.res.arrayBuffer()).subarray(0,5).toString(),'%PDF-');
  assert.equal((await api('/payments/status',undefined,'b')).data.hasAccess,false);
  const stale=JSON.parse(JSON.stringify(event));
  p.status='refunded';p.amount_refunded=p.amount;
  await hook({event:'refund.processed',payload:{refund:{entity:{payment_id:p.id}}}});
  await hook(stale);
  assert.equal((await api('/payments/status')).data.hasAccess,false);
  await api(path,body,'b');
  db.prepare("UPDATE course_orders SET expires_at=0 WHERE learner='b'").run();
  assert.equal((await api('/payments/reconcile',{},'b')).data.qr,null);
  await api(path,body,'b');assert.equal(created.length,3);
  captures.set('pay_second',{...stale.payload.payment.entity,id:'pay_second',qrId:created[2].id});
  assert.equal((await api('/payments/reconcile',{},'b')).data.hasAccess,true);
});

test('a dismissed online order can change methods only after checking for an in-flight payment',async t=>{
  const {api,captures}=await setup(t,{COURSE_COUPONS_JSON:'{"SCHOLAR":{"percent":100}}'});
  const order=(await api('/payments/orders',{})).data;
  const check={amount:59900,coupon:''};
  captures.set('pay_open',{id:'pay_open',order_id:order.orderId,status:'authorized',amount:59900,currency:'INR'});
  assert.equal((await api('/payments/change-method',check)).status,409);
  assert.equal((await api('/payments/redeem',{amount:0,coupon:'SCHOLAR'})).status,409);
  captures.get('pay_open').status='failed';
  assert.equal((await api('/payments/change-method',check)).data.pendingQuote,null);
  assert.equal((await api('/payments/redeem',{amount:0,coupon:'SCHOLAR'})).data.hasPass,true);
});
