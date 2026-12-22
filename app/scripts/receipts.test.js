// Exercise the deployed HTML and actual authenticated endpoints, without a
// payment provider, external scripts or credentials from the developer's .env.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomBytes,scryptSync}=require('node:crypto');
const {JSDOM,VirtualConsole}=require('jsdom');
const {TextEncoder,TextDecoder}=require('node:util');

test('cash approval publishes the same receipt in checkout, profile and the admin register',async t=>{
  const salt=randomBytes(16).toString('hex'),password=randomBytes(18).toString('hex');
  Object.assign(process.env,{DB_PATH:':memory:',VERCEL:'',TURSO_DATABASE_URL:'',
    GEMINI_API_KEY:'',GOOGLE_API_KEY:'',RAZORPAY_KEY_ID:'',RAZORPAY_KEY_SECRET:'',RAZORPAY_WEBHOOK_SECRET:'',
    ADMIN_ACCOUNTS_JSON:JSON.stringify({office:salt+':'+scryptSync(password,salt,64).toString('hex')})});
  const server=require('../../server').listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const windows=[],errors=[];
  t.after(async()=>{
    windows.forEach(w=>w.close());
    await new Promise(done=>server.close(done));
    assert.deepEqual(errors,[]);
  });
  const health=await (await fetch(origin+'/api/status')).json();
  assert.equal(health.receiptAssets,true);
  const post=(path,data,token)=>fetch(origin+'/api/'+path,{method:'POST',body:JSON.stringify(data),
    headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})}});
  const {user,token}=await (await post('auth/register',{name:'Sample Learner',email:'sample@example.invalid',password})).json();
  const product='106105191';
  const pending=await post('payments/requests',{product,amount:9900,channel:'coordinator',coordinator:'Test Coordinator',confirmed:true},token);
  assert.equal(pending.status,200);
  const admin=await post('admin/login',{login:'office',password});
  const cookie=admin.headers.get('set-cookie').split(';')[0];
  async function visit(path,staff=false){
    const log=new VirtualConsole(),files=[];
    log.on('jsdomError',e=>errors.push(e.message));
    const html=await (await fetch(origin+path)).text();
    const {window}=new JSDOM(html,{url:origin+path,runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:log,
      beforeParse(w){
        Object.assign(w,{TextEncoder,TextDecoder});
        if(!staff){
          w.localStorage.setItem('mg_tok',token);
          w.localStorage.setItem('mg_usr',JSON.stringify(user));
        }
        w.fetch=(url,options={})=>{
          const headers={...options.headers};
          if(staff&&url.startsWith('/api/admin/'))headers.cookie=cookie;
          return fetch(origin+url,{...options,headers});
        };
        w.URL.createObjectURL=blob=>{files.push({blob});return 'blob:fixture';};
        w.HTMLAnchorElement.prototype.click=function(){files.at(-1).name=this.download;};
      }});
    windows.push(window);
    const wait=async fn=>{
      for(let i=0;i<250;i++){
        const result=fn();
        if(result)return result;
        await new Promise(resolve=>setTimeout(resolve,20));
      }
      assert.fail(path+' missing '+fn+' '+errors.join(' '));
    };
    const button=label=>wait(()=>Array.from(window.document.querySelectorAll('button')).find(b=>b.textContent===label&&!b.disabled));
    async function download(selector){
      const btn=await wait(()=>window.document.querySelector(selector+' .receipt-actions button'));
      const n=files.length;
      btn.click();
      const file=await wait(()=>files[n]);
      assert.equal(file.blob.type,'application/pdf');
      assert.ok(file.blob.size>10000);
      return file.name;
    }
    return {button,download,wait,window};
  }
  const checkout=await visit('/courses/'+product);
  await checkout.wait(()=>checkout.window.document.querySelector('.cp-pass')&&checkout.window.document.body.textContent.includes('approval'));
  assert.equal(checkout.window.document.querySelector('.receipt-actions'),null);
  const staff=await visit('/admin',true);
  await staff.wait(()=>staff.window.document.body.textContent.includes('1 awaiting approval'));
  (await staff.button('Review payments')).click();
  (await staff.button('Approve')).click();
  (await staff.button('Confirm approval')).click();
  const file=await staff.download('.adm-inbox');
  assert.match(file,/^MD-\d{4}-\d{6}-office\.pdf$/);
  (await staff.button('View receipts')).click();
  assert.equal(await staff.download('.receipt-history'),file);
  const learnerFile=file.replace('-office.pdf','.pdf');
  checkout.window.dispatchEvent(new checkout.window.Event('focus'));
  assert.equal(await checkout.download('.cp-enroll'),learnerFile);
  const profile=await visit('/profile');
  assert.equal(await profile.download('.receipt-history'),learnerFile);
  assert.equal(profile.window.document.body.textContent.includes('Approved by office'),false);
});
