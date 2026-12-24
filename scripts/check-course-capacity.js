// Local-only exercise. No configured credentials, external service, load
// against Vercel, or real learner data. Playback time advances synthetically.
const assert=require('node:assert/strict');
const {AsyncLocalStorage}=require('node:async_hooks');
const express=require('express');
const Database=require('better-sqlite3');
const catalog=require('../courses/catalog');
const {courseRoutes}=require('../courses/routes');
const {payments}=require('../courses/payments');
const {storage}=require('../storage');
const clock=new AsyncLocalStorage();
const exhaustive=process.argv.includes('--full');
const raw=new Database(':memory:'),db=storage(raw);
db.exec("CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT, xp INTEGER DEFAULT 0, badges TEXT DEFAULT '[]', level INTEGER DEFAULT 1)");
const app=express();
app.use(express.json());
app.use((req,res,next)=>clock.run(Number(req.get('x-simulated-time')),next));
function auth(req,res,next){
  req.user=raw.prepare('SELECT id,name FROM users WHERE id=?').get(req.get('x-fixture'));
  if(!req.user)return res.sendStatus(401);
  next();
}
const billing=payments(db,auth,{RAZORPAY_KEY_ID:'rzp_test_local'});
const router=courseRoutes(db,auth,()=>clock.getStore(),catalog,billing);
app.use('/api',router);
require('../courses/rewards').install(db);
const user=raw.prepare("INSERT INTO users(id,name) VALUES(?,?)");
const access=raw.prepare(`INSERT INTO course_orders(order_id,learner,mode,amount,coupon,status,created_at,product,channel)
  VALUES(?,?,'test',9900,'','paid',1,?,'coordinator')`);
const people=1000;
const courseFor=i=>catalog[i%catalog.length];
const product=c=>c.id.replace(/^nptel-/,'');
raw.transaction(()=>{
  for(let i=0;i<people;i++){
    user.run('local-'+i,'Test learner '+i);
    access.run('example-'+i,'local-'+i,product(courseFor(i)));
  }
})();

const results=[];
// For a full 1,000-course simulation, run the same router directly in
// memory to avoid opening hundreds of thousands of loopback connections.
function dispatch(learner,time,url,body){
  return new Promise((resolve,reject)=>{
    const req={method:'POST',url,headers:{},get:()=>learner,body};
    const res={code:200,set(){return this;},status(n){this.code=n;return this;},
      json(value){if(this.code!==200)return reject(Error(url+' '+this.code));resolve(value);},
      sendStatus(code){reject(Error(url+' '+code));}};
    clock.run(time,()=>router.handle(req,res,error=>reject(error||Error('Not handled: '+url))));
  });
}
async function run(origin,i,full){
  const c=courseFor(i);
  const id=product(c),learner='local-'+i;
  let time=Date.UTC(2026,0,1),requests=0,bytes=0;
  async function post(suffix,body){
    requests++;
    if(exhaustive){
      const data=await dispatch(learner,time,'/courses/'+id+suffix,body);
      bytes+=Buffer.byteLength(JSON.stringify(data));
      return data;
    }
    const r=await fetch(origin+'/api/courses/'+id+suffix,{method:'POST',
      headers:{'Content-Type':'application/json','x-fixture':learner,'x-simulated-time':String(time)},
      body:JSON.stringify(body)});
    assert.equal(r.status,200,suffix);
    const s=await r.text();
    bytes+=Buffer.byteLength(s);
    return JSON.parse(s);
  }
  const record=await post('/enroll',{});
  assert.ok(record.enrolled&&record.lectures[0].mediaUrl);
  let watched=0;
  for(const l of full?c.lectures:c.lectures.slice(0,1)){
    const base='/lectures/'+l.id;
    const {token,syncSeconds}=await post(base+'/play',{sync:2,position:0});
    assert.ok(syncSeconds>=1&&syncSeconds<=270);
    let position=0,end;
    while(position<l.duration){
      const step=Math.min(syncSeconds,l.duration-position);
      position+=step;
      time+=step*1000;
      end=await post(base+'/progress',{token,sync:2,compact:true,event:position===l.duration?'ended':'tick',position});
      assert.equal(end.progress.watched,position);
    }
    watched+=l.duration;
    assert.equal(end.watched,watched);
    assert.equal(end.progress.questions.length,l.questions.length);
    assert.ok(end.progress.questions.every(q=>!('answer' in q)));
    const {course}=await post(base+'/checkpoint',{sync:2,answers:l.questions.map(q=>q.answer)});
    assert.equal(course.credited,watched);
    assert.equal(Boolean(course.certificateId),watched===record.total);
  }
  if(full)results.push({course:id,requests,responseKB:Math.round(bytes/1000)});
}
(async()=>{
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  try {
    let next=0;
    await Promise.all(Array.from({length:12},async()=>{
      while(next<people){
        const i=next++;
        await run(origin,i,exhaustive||i<catalog.length);
        if(exhaustive&&results.length%100===0)console.log('Completed',results.length);
      }
    }));
    assert.equal(raw.prepare('SELECT count(*) n FROM course_enrollments').get().n,people);
    const expected=exhaustive?people:catalog.length;
    assert.equal(raw.prepare('SELECT count(*) n FROM course_certificates').get().n,expected);
    assert.equal(raw.prepare('SELECT count(*) n FROM course_playback').get().n,0);
    assert.equal(raw.prepare('SELECT count(*) n FROM users WHERE xp>=20').get().n,people);
    assert.equal(raw.prepare('SELECT count(*) n FROM users WHERE xp=120').get().n,expected);
    console.table([...new Map(results.map(r=>[r.course,r])).values()]);
    console.log('Local enrollments and first checkpoints:',people,'full courses:',results.length,
      'mean calls per complete course:',Math.round(results.reduce((s,r)=>s+r.requests,0)/results.length));
  }finally{server.close();raw.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
