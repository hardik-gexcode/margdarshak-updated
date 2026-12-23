// Run after an app build. Test the deployed HTML, including its inline scripts.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const {JSDOM,VirtualConsole}=require('jsdom');
const {TextEncoder,TextDecoder}=require('node:util');
const page=readFileSync(path.join(__dirname,'../build/dashboard.html'),'utf8');

async function render(t,{token='sample',cached,denied=false,api,readOnly=false}){
  const errors=[];
  const log=new VirtualConsole();
  log.on('jsdomError',e=>errors.push(e.message));
  const dom=new JSDOM(page,{url:'https://www.marg-darshak.com/dashboard',pretendToBeVisual:true,runScripts:'dangerously',virtualConsole:log,
    beforeParse(window){
      Object.assign(window,{TextEncoder,TextDecoder,fetch:api||asyncFail});
      if(denied){
        Object.defineProperty(window,'localStorage',{get(){throw new Error('Storage disabled');}});
        return;
      }
      window.localStorage.setItem('mg_tok',token);
      if(cached!==undefined)window.localStorage.setItem('mg_usr',cached);
      if(readOnly)window.Storage.prototype.setItem=()=>{throw new Error('Quota exceeded');};
    }
  });
  async function asyncFail(){throw new Error('Unexpected network call');}
  t.after(()=>dom.window.close());
  const doc=dom.window.document;
  for(let i=0;i<100&&!doc.querySelector('.apple-dashboard,[role="alert"]');i++)await new Promise(resolve=>setTimeout(resolve,15));
  assert.deepEqual(errors,[]);
  assert.equal(doc.querySelectorAll('script[src],link[rel=stylesheet]').length,0);
  assert.doesNotMatch(doc.querySelector('style').textContent,/@import/);
  return doc;
}

test('new and returning learners can reach the dashboard after registration and login',async t=>{
  Object.assign(process.env,{DB_PATH:':memory:',VERCEL:'',TURSO_DATABASE_URL:'',GEMINI_API_KEY:'',GOOGLE_API_KEY:'',ADMIN_ACCOUNTS_JSON:'{}'});
  const server=require('../../server').listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const origin='http://127.0.0.1:'+server.address().port;
  const entry=await fetch(origin+'/dashboard');
  assert.match(entry.headers.get('cache-control'),/max-age=0, must-revalidate/);
  assert.match(entry.headers.get('vercel-cdn-cache-control'),/max-age=86400/);
  assert.ok(await entry.text()===page,'Expected the standalone dashboard HTML');
  const account={email:'demo@example.invalid',name:'Sample Learner',password:require('node:crypto').randomUUID()};
  for(const route of ['register','login']){
    const r=await fetch(origin+'/api/auth/'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(account)});
    assert.equal(r.status,200);
    const {user,token}=await r.json();
    const doc=await render(t,{token,cached:JSON.stringify(user)});
    assert.match(doc.querySelector('h1').textContent,/Sample/);
    assert.match(doc.getElementById('root').textContent,/Explore Courses/);
    if(route==='login'){
      const recovered=await render(t,{token,cached:'{invalid',readOnly:true,api:(url,options)=>fetch(origin+url,options)});
      assert.match(recovered.querySelector('h1').textContent,/Sample/);
    }
  }
});
test('old profile and scan fields do not crash the dashboard',async t=>{
  const user={id:'1',name:'Learner',skillAnalysis:{marketInsight:{summary:'Focus on analytics'}},roadmap:{},xp:20};
  const doc=await render(t,{cached:JSON.stringify(user)});
  assert.match(doc.getElementById('root').textContent,/Focus on analytics/);
  const partial=await render(t,{cached:JSON.stringify({...user,name:{},goal:{},xp:{},skillAnalysis:{marketInsight:{}}})});
  assert.ok(partial.querySelector('.apple-dashboard'));
  assert.doesNotMatch(partial.getElementById('root').textContent,/\[object Object\]|NaN/);
});
test('disabled storage and an unavailable profile API give actionable recovery options',async t=>{
  for(const scenario of [{denied:true},{api:async()=>({ok:false,status:503})}]){
    const doc=await render(t,scenario);
    assert.ok(doc.querySelector('[role="alert"]'));
    assert.ok(doc.querySelector('a[href="/?auth=login"]'));
    assert.ok(doc.querySelector('a[href="/contact"]'));
  }
});
