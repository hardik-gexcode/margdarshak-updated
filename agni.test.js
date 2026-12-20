const test=require('node:test');
const assert=require('node:assert/strict');
const express=require('express');
const Database=require('better-sqlite3');
const {storage}=require('./storage');
const {adminRoutes,publicRoutes}=require('./agni');
require('express-async-errors');

async function fixture(t){
  const sql=new Database(':memory:'),db=storage(sql);
  sql.exec(`CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT,email TEXT,xp INTEGER DEFAULT 0,level INTEGER DEFAULT 1,badges TEXT DEFAULT '[]');
    INSERT INTO users(id,name,email) VALUES ('a','Alpha','a@example.invalid'),('b','Beta','b@example.invalid')`);
  const loggedIn=(req,res,next)=>{
    if(!['a','b'].includes(req.get('authorization')))return res.sendStatus(401);
    req.user={id:req.get('authorization')};next();
  };
  const app=express();
  app.use(express.json());
  let now=100;
  app.use('/agni',publicRoutes(db,loggedIn,()=>now));
  const admin=express.Router();
  admin.use((req,res,next)=>{if(req.get('authorization')!=='staff')return res.sendStatus(401);req.admin='staff';next();});
  adminRoutes(admin,db,()=>now);
  app.use('/admin',admin);
  const server=app.listen(0,'127.0.0.1');
  await new Promise(r=>server.once('listening',r));
  t.after(async()=>{await new Promise(r=>server.close(r));sql.close();});
  const call=async(path,body,user='a')=>{
    const response=await fetch('http://127.0.0.1:'+server.address().port+path,{
      method:body?'POST':'GET',body:JSON.stringify(body),
      headers:{'content-type':'application/json',...(user?{authorization:user}:{}),'x-admin-action':'competition'}
    });
    return {status:response.status,data:response.headers.get('content-type')?.includes('json')?await response.json():null};
  };
  return {call,sql,db,time:t=>{now=t;}};
}

test('Lab status boundaries, protected registration, publication, correction, ties and awards',async t=>{
  const {call,time}=await fixture(t);
  const event={kind:'Quiz',title:'Test quiz',description:'Try this',link:'https://example.com',starts:150,ends:250};
  const post=(path,data)=>call('/admin/agni/'+path,data,'staff');
  assert.equal((await call('/admin/agni/events',event)).status,401);
  assert.equal((await post('events',{...event,link:'javascript:void(0)'})).status,400);
  const {id}=(await post('events',event)).data;
  const list=async user=>(await call('/agni/events',undefined,user)).data.events[0];
  const join='/agni/events/'+id+'/join';
  assert.equal((await list('')).status,'Upcoming');
  assert.equal((await call(join,{})).status,409);
  time(150);
  assert.equal((await call(join,{},'')).status,401);
  for(const user of ['a','b','a'])assert.equal((await call(join,{place:1},user)).status,200);
  assert.equal((await list('a')).entrants,2);
  assert.equal((await list('a')).link,event.link);
  assert.equal((await list('')).link,'');
  const result=(learner,place,award='')=>post(id+'/result',{learner,place,award});
  assert.equal((await result('a',1)).status,409);
  time(250);
  assert.equal((await list('a')).status,'Expired');
  assert.equal((await call(join,{})).status,409);
  assert.equal((await result('x',2)).status,409);
  assert.equal((await result('a',-1)).status,400);
  assert.equal((await result('a',1,'Top entry')).data.points,100);
  await result('b',1);
  assert.equal((await post('events',{...event,id})).status,409);
  assert.equal((await call('/agni/meter',undefined,'')).status,401);
  const meter=async()=> (await call('/agni/meter')).data;
  const scores=await meter();
  assert.deepEqual(scores.rows.map(r=>r.rank),[1,1]);
  assert.deepEqual(scores.me.awards,['Top entry']);
  assert.ok(!JSON.stringify(scores).includes('example.invalid'));
  await result('a',2);
  assert.equal((await meter()).me.rank,2);
  assert.equal((await meter()).me.points,75);
  assert.deepEqual((await meter()).me.awards,[]);
  await result('a',null);
  assert.equal((await meter()).me,null);
});
test('course XP backfills history once and is unique for each enrollment and certificate',async t=>{
  const {db,sql}=await fixture(t);
  const {install}=require('./courses/rewards');
  sql.exec(`CREATE TABLE course_enrollments(learner TEXT,course TEXT,PRIMARY KEY(learner,course));
    CREATE TABLE course_certificates(learner TEXT,course TEXT,PRIMARY KEY(learner,course));
    INSERT INTO course_enrollments VALUES('a','old');
    INSERT INTO course_certificates VALUES('a','old')`);
  install(db);install(db);
  for(const table of ['course_enrollments','course_certificates']){
    sql.exec("INSERT OR IGNORE INTO "+table+" VALUES ('a','old'),('a','new'),('a','new')");
  }
  install(db);
  const row=sql.prepare("SELECT xp,level,badges FROM users WHERE id='a'").get();
  assert.equal(row.xp,240);assert.equal(row.level,3);
  assert.deepEqual(JSON.parse(row.badges),['course_enrolled','course_completed']);
  assert.equal(sql.prepare("SELECT xp FROM users WHERE id='b'").get().xp,0);
});
