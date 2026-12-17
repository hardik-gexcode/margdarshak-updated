// Run with node --test app/scripts/payment-email.test.js after an app build.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const {JSDOM,VirtualConsole}=require('jsdom');
const {TextEncoder,TextDecoder}=require('node:util');
const build=path.join(__dirname,'../build');
const manifest=JSON.parse(readFileSync(path.join(build,'asset-manifest.json'),'utf8'));
const app=manifest.entrypoints.filter(p=>p.endsWith('.js')).map(p=>readFileSync(path.join(build,p),'utf8')).join('\n');

test('online enquiry is above coordinator payments with the right product and price',async t=>{
  const errors=[];
  const log=new VirtualConsole();
  log.on('jsdomError',e=>errors.push(e.message));
  const dom=new JSDOM('<div id="root"></div>',{url:'https://example.test/courses/106105171',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:log});
  t.after(()=>dom.window.close());
  const {window:w}=dom,{document:d}=w;
  Object.assign(w,{TextEncoder,TextDecoder});
  w.localStorage.setItem('mg_tok','unit-test');
  w.localStorage.setItem('mg_usr',JSON.stringify({name:'Example',id:'learner'}));
  const course=require('../../courses/catalog').find(c=>c.id==='nptel-106105171');
  const detail=require('../../courses/routes').describe(course,null,null,true);
  w.fetch=async(url,opts={})=>{
    let payload;
    if(url==='/api/courses/106105171')payload=detail;
    else if(url.startsWith('/api/payments/status?product='))payload={ready:false,price:url.endsWith('all')?59900:9900,methods:{coordinator:true}};
    else if(url==='/api/payments/quote'){
      const {coupon}=JSON.parse(opts.body);
      payload={price:59900,amount:coupon==='HALF'?29950:0,coupon};
    }else throw Error('Unexpected API '+url);
    return {ok:true,status:200,json:async()=>payload};
  };
  w.eval(app);
  const wait=async selector=>{
    for(let n=0;n<100;n++){
      if(d.querySelector(selector))return d.querySelector(selector);
      await new Promise(resolve=>setTimeout(resolve,15));
    }
    assert.fail('Did not render '+selector+' '+errors.join(' '));
  };
  async function check(plan,total){
    const box=await wait('.cp-online-help');
    assert.match(box.nextElementSibling.textContent,/Paid to class coordinator/);
    const url=new URL(box.querySelector('a').href);
    assert.equal(url.protocol,'mailto:');assert.equal(url.pathname,'support@marg-darshak.com');
    assert.ok(url.searchParams.get('body').includes(plan));
    assert.ok(url.searchParams.get('body').includes(total));
  }
  await check(course.title,'₹99');
  d.querySelector('input[value="all"]').click();
  await wait('.cp-prices .selected input[value="all"]');
  await check('All-course pass','₹599');
  async function apply(coupon){
    const input=d.getElementById('pass-coupon');
    Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(input,coupon);
    input.dispatchEvent(new w.Event('input',{bubbles:true}));
    await new Promise(resolve=>setTimeout(resolve,15));
    input.form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
    await wait('.cp-pass-actions p[role=status]');
  }
  await apply('HALF');
  await check('All-course pass','₹299.50');
  await apply('FREE');
  assert.ok(d.body.textContent.includes('Unlock for free'));
  assert.equal(d.querySelector('.cp-online-help'),null);
  assert.deepEqual(errors,[]);
});
