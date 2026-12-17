// Run with node --test app/scripts/admin-page.test.js after an app build.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const {JSDOM,VirtualConsole}=require('jsdom');
const {TextEncoder,TextDecoder}=require('node:util');
const page=readFileSync(path.join(__dirname,'../build/admin.html'),'utf8');

test('admin boots without external code or learner storage, even when session lookup stalls',async t=>{
  const errors=[],calls=[];
  const log=new VirtualConsole();
  log.on('jsdomError',e=>errors.push(e.message));
  const dom=new JSDOM(page,{url:'https://example.test/admin',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:log,
    beforeParse(window){
      Object.assign(window,{TextEncoder,TextDecoder});
      Object.defineProperty(window,'localStorage',{get(){throw new Error('Storage denied');}});
      window.fetch=async(url,{signal,body})=>{
        calls.push(url);
        if(calls.length===1)return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new Error('aborted'))));
        if(url==='/api/admin/login')assert.equal(JSON.parse(body).login,'staff.admin');
        const data=url==='/api/admin/overview'?{totalLearners:0,activeCities:0,scansCompleted:0,roadmapsCreated:0,certificates:0,login:'staff.admin',topGoals:[]}:
          {ok:true,rows:[],total:0};
        return {ok:true,json:async()=>data};
      };
    }
  });
  t.after(()=>dom.window.close());
  const {document}=dom.window;
  assert.equal(document.querySelectorAll('script[src],link[rel=stylesheet]').length,0);
  assert.doesNotMatch(document.querySelector('style').textContent,/@import/);
  const wait=async predicate=>{
    for(let i=0;i<80;i++){
      if(predicate())return;
      await new Promise(resolve=>setTimeout(resolve,15));
    }
    assert.fail('Admin render failed. '+errors.join(' '));
  };
  await wait(()=>calls.length>0);
  const form=document.querySelector('form');
  assert.ok(form);
  assert.equal(form.querySelector('.primary').disabled,false);
  form.elements.login.value='staff.admin';
  form.elements.password.value='fixture';
  form.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));
  await wait(()=>document.querySelector('.adm-inbox')&&calls.some(x=>x.startsWith('/api/admin/payments')));
  assert.ok(calls.includes('/api/admin/login'));
  assert.equal(document.querySelector('h1').textContent,'Learner overview');
  assert.deepEqual(errors,[]);
});
