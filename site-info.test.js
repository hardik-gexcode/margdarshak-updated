const {test}=require('node:test');
const assert=require('node:assert/strict');
const express=require('express');
const {registerInfoPages}=require('./site-info');
const {answer}=require('./course-help');

test('public information pages work without sign-in, cookies, scripts or database access',async t=>{
  const app=express();
  registerInfoPages(app);
  const server=app.listen(0,'127.0.0.1');
  await new Promise(r=>server.once('listening',r));
  t.after(()=>new Promise(r=>server.close(r)));
  const paths=['/contact','/terms','/privacy','/refunds'];
  for(const path of paths){
    const response=await fetch('http://127.0.0.1:'+server.address().port+path);
    assert.equal(response.status,200);
    assert.match(response.headers.get('content-type'),/text\/html/);
    assert.equal(response.headers.get('set-cookie'),null);
    const body=await response.text();
    assert.doesNotMatch(body,/<script|Margdarshak®|undefined/);
    assert.match(body,/© 2026 Margdarshak Technologies Pvt Ltd\. All rights reserved\./);
    assert.match(body,/href="mailto:support@marg-darshak\.com/);
    assert.match(body,new RegExp('href="'+path+'" aria-current="page"'));
    for(const href of paths)assert.ok(body.includes('href="'+href+'"'));
    if(path==='/terms'){
      assert.match(body,/id="jurisdiction"/);assert.match(body,/Courts in Rajasthan/);assert.match(body,/consumer commission/);
    }
    if(path==='/refunds'||path==='/contact')assert.match(body,/mailto:support@marg-darshak\.com\?subject=Margdarshak%20payment%20issue/);
    if(path==='/refunds')assert.match(body,/does not guarantee a refund/);
  }
});

test('the assistant answers support and payment questions without using AI credits',async()=>{
  const ask=message=>answer({message,courses:[],pass:{},user:{},pick:assert.fail,explain:assert.fail});
  const online=await ask('How can I pay online?');
  assert.match(online.reply,/support@marg-darshak\.com/);
  assert.equal(online.links[0].to,'/refunds');
  for(const question of ['Contact support','Payment issue','I need a refund','How do I contact you?']){
    const {reply,links}=await ask(question);
    assert.match(reply,/support@marg-darshak\.com/);
    assert.ok(links.some(l=>l.to==='/contact'));
    if(/Payment|refund/.test(question))assert.equal(links[0].to,'/refunds');
  }
});
