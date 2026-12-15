const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomBytes,scryptSync}=require('node:crypto');
const adminPassword=randomBytes(24).toString('hex'),salt=randomBytes(16).toString('hex');
Object.assign(process.env,{
  DB_PATH:':memory:',HOST:'127.0.0.1',VERCEL:'',TURSO_DATABASE_URL:'',
  ADMIN_ACCOUNTS_JSON:JSON.stringify({staff:salt+':'+scryptSync(adminPassword,salt,64).toString('hex')}),
  GEMINI_API_KEY:'',GOOGLE_API_KEY:'',RAZORPAY_KEY_ID:'',RAZORPAY_KEY_SECRET:''
});
const app=require('./server');

test('staff directory, event privacy, password recovery and session revocation',async t=>{
  const server=app.listen(0,'127.0.0.1');
  await new Promise(r=>server.once('listening',r));
  t.after(()=>new Promise(r=>server.close(r)));
  async function api(path,body,headers={},method=body?'POST':'GET'){
    const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/'+path,{
      method,headers:{'Content-Type':'application/json',...headers},body:body?JSON.stringify(body):undefined
    });
    const data=await r.json();
    assert.doesNotMatch(JSON.stringify(data),/password_hash|admin_sessions|credential|learner_resets/);
    return {data,status:r.status,cookie:r.headers.get('set-cookie')};
  }
  const fixture={name:'Sample Learner',email:'first@example.invalid',city:'Pune',password:randomBytes(16).toString('hex')};
  const {data:{token,user}}=await api('auth/register',fixture);
  const learner={Authorization:'Bearer '+token};
  const signup=await api('auth/register',{...fixture,name:'Another Learner',email:'second@example.invalid'});
  const other={Authorization:'Bearer '+signup.data.token};
  const path='admin/learners/'+user.id;
  for(const route of ['admin/activity','admin/learners',path]){
    assert.equal((await api(route,null,learner)).status,401);
  }
  assert.equal((await api(path+'/reset',{password:fixture.password},learner)).status,401);
  assert.equal((await api('me',{goal:'Engineer'},learner,'PUT')).status,200);
  assert.equal((await api('leaderboard',null,learner)).status,200);
  assert.equal((await api('chat',{message:'private message'},learner)).status,200);
  const login=await api('admin/login',{login:'staff',password:adminPassword});
  const staff={Cookie:login.cookie.split(';')[0],'X-Admin-Action':'reset'};
  assert.match(login.cookie,/HttpOnly/);
  const stats=await api('admin/overview',null,staff);
  assert.equal(stats.data.totalLearners,2);
  const list=await api('admin/learners?q=FIRST',null,staff);
  assert.equal(list.data.rows.length,1);
  const profile=await api(path,null,staff);
  assert.equal(profile.data.profile.goal,'Engineer');
  const events=await api('admin/activity?learner='+user.id,null,staff);
  assert.deepEqual(events.data.rows.map(e=>e.action),['Used Margdarshak AI chat','Updated profile','Registered']);
  const visible=JSON.stringify([stats,list,profile,events]);
  for(const secret of [adminPassword,fixture.password,token,'private message']){
    assert.equal(visible.includes(secret),false);
  }
  assert.equal((await api(path+'/reset',{password:'wrong'},staff)).status,403);
  const issue=async()=>(await api(path+'/reset',{password:adminPassword},staff)).data.token;
  const first=await issue(),second=await issue();
  const password=randomBytes(18).toString('hex');
  const reset=token=>api('auth/reset-password',{token,password});
  assert.equal((await reset(first)).status,400);
  assert.equal((await api('me',null,learner)).status,200);
  const pair=await Promise.all([reset(second),reset(second)]);
  assert.deepEqual(pair.map(r=>r.status).sort(),[200,400]);
  assert.equal((await api('me',null,learner)).status,401);
  assert.equal((await api('me',null,other)).status,200);
  assert.equal((await api('auth/login',fixture)).status,401);
  assert.equal((await api('auth/login',{...fixture,password})).status,200);
  assert.equal((await api('admin/logout',{},staff)).status,200);
  assert.equal((await api(path,null,staff)).status,401);
});
