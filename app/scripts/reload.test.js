// Run after the production app build. Exercise deep links without loading any
// external resources, as when an older asset is unavailable during a rollout.
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {TextEncoder,TextDecoder}=require('node:util');
const {JSDOM,VirtualConsole}=require('jsdom');
let server,origin;
before(async()=>{
  Object.assign(process.env,{DB_PATH:':memory:',VERCEL:'',TURSO_DATABASE_URL:'',GEMINI_API_KEY:'',GOOGLE_API_KEY:'',ADMIN_ACCOUNTS_JSON:'{}'});
  server=require('../../server').listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  origin='http://127.0.0.1:'+server.address().port;
});
after(()=>new Promise(resolve=>server.close(resolve)));

test('every app entry has visible HTML, local styles and its matching inline script',async()=>{
  const paths=['/agni-lab','/agni-lab/?tab=all','/agni-meter','/auth','/learner.html','/dashboard',
    '/admin','/reset-password','/courses','/courses/106105171?pace=6','/profile','/badges','/market','/analyze','/roadmap','/chat'];
  for(const path of paths){
    const response=await fetch(origin+path);
    assert.equal(response.status,200,path);
    if(path==='/admin'||path==='/reset-password'){
      assert.match(response.headers.get('cache-control'),/no-store/,path);
      assert.equal(response.headers.get('vercel-cdn-cache-control'),null,path);
    }else{
      assert.match(response.headers.get('cache-control'),/max-age=0, must-revalidate/,path);
      assert.match(response.headers.get('vercel-cdn-cache-control'),/max-age=86400/,path);
    }
    const html=await response.text();
    assert.match(html,/<div id="root">\s*(?:<!--preview-->\s*)?<main/,path);
    assert.match(html,/<script id="app-code">[\s\S]{10000,}<\/script>/,path);
    assert.match(html,/<style>[^<]{1000,}/,path);
    assert.doesNotMatch(html,/<script[^>]+\bsrc=|<link[^>]+rel="stylesheet"|@import\s+url\(/i,path);
  }
});

test('public files support cached seeking and only public API data opts into CDN reuse',async()=>{
  for(const name of ['hero-forest-scrub','hero-forest','hq-map-scrub','login-paper']){
    const file=await fetch(origin+'/videos/'+name+'.mp4',{headers:{Range:'bytes=0-31'}});
    assert.equal(file.status,206);
    assert.equal((await file.arrayBuffer()).byteLength,32);
    assert.match(file.headers.get('cache-control'),/max-age=604800/);
  }
  for(const path of ['/','/api/catalog','/api/catalog/106105171']){
    const r=await fetch(origin+path);
    assert.equal(r.status,200);
    assert.match(r.headers.get('vercel-cdn-cache-control'),/max-age=86400/);
    assert.equal(r.headers.get('set-cookie'),null);
    await r.body.cancel();
  }
  for(const path of ['/api/me','/api/courses','/api/payments/receipts','/api/admin/receipts']){
    const r=await fetch(origin+path);
    assert.equal(r.status,401);
    assert.equal(r.headers.get('vercel-cdn-cache-control'),null);
    assert.match(r.headers.get('cache-control'),/no-store/);
  }
});

test('a reload can reuse an unchanged app, but a stale release gets fresh code',async()=>{
  const url=origin+'/agni-lab';
  // Node fetch adds no-cache to conditional requests by default, which
  // forces a full response. Match a normal browser reload explicitly.
  const reload=(tag,mode='max-age=0')=>fetch(url,{headers:{'If-None-Match':tag,'Cache-Control':mode}});
  const stale=await reload('"old-release"');
  assert.equal(stale.status,200);
  const tag=stale.headers.get('etag');
  assert.ok(tag);
  assert.ok((await stale.text()).includes('<h1>Agni Lab</h1>'));
  const current=await reload(tag);
  assert.equal(current.status,304);
  const hard=await reload(tag,'no-cache');
  assert.equal(hard.status,200);
  assert.ok((await hard.text()).includes('<script id="app-code">'));
});

async function openApp(t,prepare,path='/agni-lab'){
  const html=await (await fetch(origin+path)).text();
  const errors=[],log=new VirtualConsole();
  log.on('jsdomError',error=>errors.push(error.message));
  const {window}=new JSDOM(html,{url:origin+path,runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:log,
    beforeParse(w){
      Object.assign(w,{TextEncoder,TextDecoder});
      prepare(w);
    }
  });
  t.after(()=>{window.close();assert.deepEqual(errors,[]);});
  const wait=async (selector,pattern)=>{
    for(let i=0;i<120;i++){
      const el=window.document.querySelector(selector);
      if(el&&(!pattern||pattern.test(el.textContent)))return el;
      await new Promise(resolve=>setTimeout(resolve,15));
    }
    assert.fail('Missing '+selector+' '+errors.join(' '));
  };
  return {window,wait};
}

test('Agni Lab opens repeatedly with unavailable browser storage and no external assets',async t=>{
  for(let i=0;i<3;i++){
    const {window,wait}=await openApp(t,w=>{
      Object.defineProperty(w,'localStorage',{get(){throw Error('Storage unavailable');}});
      w.fetch=(path,opts)=>fetch(origin+path,opts);
    });
    await wait('.ag-intro');
    assert.equal(window.document.querySelector('h1').textContent,'Agni Lab');
    const buttons=window.document.querySelectorAll('.ag-tabs button');
    assert.equal(buttons.length,4);
    buttons[1].click();
    await wait('.ag-tabs button:nth-child(2)[aria-pressed="true"]');
  }
});

test('a stalled Agni feed times out and recovers on retry or reconnect',async t=>{
  let requests=0;
  const {window,wait}=await openApp(t,w=>{
    const later=w.setTimeout.bind(w);
    w.setTimeout=(fn,ms,...args)=>later(fn,ms===15000?30:ms,...args);
    w.fetch=(url,{signal})=>{
      assert.equal(url,'/api/agni/events');
      requests++;
      if(requests===1)return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted'))));
      if(requests===2)return Promise.resolve({ok:true,json:async()=>({})});
      return Promise.resolve({ok:true,json:async()=>({time:Date.now(),events:[]})});
    };
  });
  assert.match((await wait('[role="alert"]')).textContent,/too long/);
  (await wait('[role="alert"] button')).click();
  await wait('[role="alert"]',/competition data/);
  window.dispatchEvent(new window.Event('online'));
  await wait('.ag-intro');
  assert.equal(requests,3);
});

test('signed-in reloads can recover from a stale profile and retry failed badge reads',async t=>{
  let reads=0;
  const {window,wait}=await openApp(t,w=>{
    w.localStorage.setItem('mg_tok','fixture');
    w.localStorage.setItem('mg_usr','{');
    w.fetch=async url=>{
      if(url==='/api/me')return {ok:true,json:async()=>({id:'sample',name:'Sample Learner'})};
      if(url==='/api/badges'&&++reads===1)return {ok:false,json:async()=>({error:'Try later'})};
      return {ok:true,json:async()=>[]};
    };
  },'/badges');
  await wait('[role="alert"]',/Try later/);
  (await wait('button.btn-outline',/Retry/)).click();
  await wait('h2',/progress/);
  assert.equal(reads,2);
  assert.equal(window.location.pathname,'/badges');
});
