// Run after the production app build.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM,VirtualConsole}=require('jsdom');
const {TextEncoder,TextDecoder}=require('node:util');
const catalog=require('../../courses/catalog');
const {describe}=require('../../courses/routes');
const build=path.join(__dirname,'../build');
const bundle=JSON.parse(fs.readFileSync(path.join(build,'asset-manifest.json'))).entrypoints
  .filter(name=>name.endsWith('.js')).map(name=>fs.readFileSync(path.join(build,name),'utf8')).join('\n');

async function open(t,route,api,session=false,prepare){
  const errors=[];
  const log=new VirtualConsole();
  log.on('jsdomError',e=>errors.push(e.message));
  const {window:w}=new JSDOM('<div id="root"></div>',{
    url:'https://www.marg-darshak.com'+route,pretendToBeVisual:true,runScripts:'outside-only',virtualConsole:log,
  });
  t.after(()=>{w.close();assert.deepEqual(errors,[]);});
  Object.assign(w,{TextEncoder,TextDecoder});
  w.fetch=async(url,opts={})=>({ok:true,status:200,json:async()=>api(url,opts.body&&JSON.parse(opts.body))});
  if(session){
    w.localStorage.setItem('mg_tok','example');
    w.localStorage.setItem('mg_usr',JSON.stringify({id:'example',name:'Learner'}));
    w.HTMLMediaElement.prototype.load=()=>{};
    w.HTMLMediaElement.prototype.pause=()=>{};
    w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
    w.HTMLDialogElement.prototype.close=function(){this.open=false;};
  }
  prepare?.(w);
  w.eval(bundle);
  const wait=async selector=>{
    for(let i=0;i<120;i++){
      const el=w.document.querySelector(selector);
      if(el)return el;
      await new Promise(resolve=>setTimeout(resolve,15));
    }
    assert.fail('Did not render '+selector+' '+errors.join(' '));
  };
  return {w,wait};
}

async function verificationServer(t, lookup, timeoutMs){
  const app=require('express')();
  const {registerVerification}=require('../../courses/verification');
  registerVerification(app,lookup,timeoutMs);
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  return (route,options)=>fetch('http://127.0.0.1:'+server.address().port+route,options);
}

test('QR scan shows a verified learner, course and QR without loading the app or running scripts',async t=>{
  const id='12345678-1234-1234-1234-123456789012';
  const record={id,learnerId:'MG-1234-1234-1234',recipient:'Example Learner <img onerror=alert(1)>',courseId:'106105171',
    title:catalog[0].title,correct:93,questions:100,total:20000,issued_at:'2026-10-20',
    started_at:'invalid',topics:'A & B <script>alert(1)</script>',institute:'IIT Kharagpur'};
  const get=await verificationServer(t,async key=>key===id?record:null);
  const result=await get('/verify/'+id+'/?scan=1');
  assert.equal(result.status,200);
  assert.match(result.headers.get('cache-control'),/no-store/);
  assert.match(result.headers.get('x-robots-tag'),/noindex/);
  const html=await result.text();
  const {window:w}=new JSDOM(html);
  t.after(()=>w.close());
  const summary=w.document.querySelector('.verify-summary');
  assert.match(summary.textContent,/Example Learner.*MG-1234-1234-1234/);
  assert.ok(summary.textContent.includes(record.title));
  assert.ok(summary.textContent.includes('93%'));
  assert.equal(summary.querySelector('a').getAttribute('href'),'#certificate');
  assert.equal(w.document.querySelectorAll('script[src],link[rel=stylesheet],[onerror],#root').length,0);
  const award=w.document.querySelector('#certificate .award');
  assert.ok(award.textContent.includes(catalog[0].title));
  assert.ok(award.querySelector('.award-brand img'));
  const qr=award.querySelector('.award-qr').getAttribute('src');
  const expected=await require('qrcode').toString('https://marg-darshak.com/verify/'+id,
    {type:'svg',margin:4,errorCorrectionLevel:'M'});
  assert.equal(qr,'data:image/svg+xml;base64,'+Buffer.from(expected).toString('base64'));
  assert.equal(award.querySelectorAll('img').length,2);
  assert.equal(award.querySelectorAll('script').length,0);
  assert.doesNotMatch(w.document.body.textContent,/\bIIT\b|NPTEL|Lecture source|institution shown/i);
});

test('unknown or incomplete QR codes and storage failures always give readable, distinct responses',async t=>{
  const get=await verificationServer(t,async id=>{
    if(id==='down')throw Error('private error');
    if(id==='slow')return new Promise(()=>{});
    return null;
  },30);
  for(const [id,status] of [['',404],['unknown',404],['down',503],['slow',503]]){
    const result=await get('/verify/'+id);
    assert.equal(result.status,status);
    const html=await result.text();
    assert.match(html,/role="alert"/);
    assert.match(html,status===404?/No Margdarshak certificate/:/Try again/);
    assert.doesNotMatch(html,/Course completion verified|private error|id="root"/);
  }
});

test('all nine cards are vocational courses with no institutional claims',async t=>{
  const {w,wait}=await open(t,'/courses',()=>catalog.map(c=>describe(c,null,null)));
  await wait('.cp-card');
  assert.equal(w.document.querySelectorAll('.cp-card').length,9);
  assert.match(w.document.body.textContent,/Vocational Skill Development Courses/);
  assert.doesNotMatch(w.document.body.textContent,/\bIIT\b|NPTEL|Chennai Mathematical Institute/i);
});

test('the player merges a compact pause update without replacing the video or syllabus',async t=>{
  const course=catalog[0],lesson=course.lectures[0];
  const detail=describe(course,{},null,true);
  const updates=[];
  const {w,wait}=await open(t,'/courses/'+detail.id,(url,body)=>{
    if(!body)return detail;
    if(url.endsWith('/play'))return {token:'test'};
    updates.push(body);
    return {progress:{id:lesson.id,watched:5,resume:5},watched:5};
  },true);
  const v=await wait('video[src]');
  const src=v.src;
  Object.defineProperties(v,{readyState:{value:4},paused:{value:false}});
  v.currentTime=lesson.clipStart;
  v.dispatchEvent(new w.Event('playing'));
  v.dispatchEvent(new w.Event('pause'));
  const label=await wait('.cp-lesson-footer span');
  for(let i=0;i<80&&!label.textContent.startsWith('5s of');i++)await new Promise(r=>setTimeout(r,12));
  assert.equal(updates.length,1);
  assert.equal(updates[0].compact,true);
  assert.match(label.textContent,/^5s of/);
  assert.equal(w.document.querySelector('video[src]'),v);
  assert.equal(v.src,src);
});

test('local playback updates and bookmarks avoid network saves until sync, pause and end',async t=>{
  const course=catalog[0],lesson=course.lectures.find(l=>l.duration>300);
  const detail=describe({...course,lectures:[lesson]}, {},null,true);
  detail.receiptNumber=null;
  const key='mg_resume:example:'+detail.id+':'+lesson.id;
  let sample,ms=0;
  const sent=[];
  const {w,wait}=await open(t,'/courses/'+detail.id,(url,body)=>{
    if(url==='/api/me')return {id:'example',name:'Learner'};
    if(!body)return detail;
    if(url.endsWith('/play'))return {token:'local',syncSeconds:240,ranges:[]};
    sent.push(body.event);
    const progress={id:lesson.id,watched:body.position,resume:body.position};
    if(body.event==='ended'){
      progress.ended=true;
      progress.questions=lesson.questions.map(({prompt,options})=>({prompt,options}));
      return {progress,ended:1,credited:lesson.duration};
    }
    return {progress};
  },true,w=>{
    const interval=w.setInterval.bind(w);
    w.setInterval=(fn,delay,...args)=>{
      if(delay===400){sample=fn;return 0;}
      return interval(fn,delay,...args);
    };
    Object.defineProperty(w.performance,'now',{value:()=>ms});
  });
  const v=await wait('video[src]');
  Object.defineProperties(v,{readyState:{value:4},paused:{value:false}});
  const fire=name=>v.dispatchEvent(new w.Event(name));
  const flush=()=>new Promise(r=>setTimeout(r,30));
  v.currentTime=lesson.clipStart;
  fire('playing');await flush();
  function step(){ms+=5000;v.currentTime+=5;sample();}
  for(let i=0;i<47;i++)step();
  await flush();
  assert.equal(JSON.parse(w.localStorage.getItem(key)).pos,235);
  assert.match((await wait('.cp-lesson-footer span')).textContent,/3m of/);
  assert.deepEqual(sent,[]);
  step();await flush();
  assert.deepEqual(sent,['tick']);
  step();fire('pause');await flush();
  assert.deepEqual(sent,['tick','stop']);
  assert.equal(w.localStorage.getItem(key),null);
  Object.defineProperty(v,'duration',{value:lesson.clipStart+lesson.duration});
  v.currentTime=lesson.clipStart+lesson.duration;fire('ended');
  await wait('dialog[open]');
  assert.deepEqual(sent,['tick','stop','ended']);
});

test('player honors source bounds, resumes on the right clock and opens one checkpoint on seek',async t=>{
  const course=catalog.find(c=>c.id.endsWith('111104089'));
  const lesson=course.lectures[0];
  const detail=describe(course,{[lesson.id]:{resume:37}},null,true);
  const events=[];
  const {w,wait}=await open(t,'/courses/'+detail.id,(url,body)=>{
    if(!body)return detail;
    events.push(body);
    if(url.endsWith('/play'))return {token:'test'};
    return describe(course,{[lesson.id]:{ended:true}},null,true);
  },true);
  const v=await wait('video[src]');
  const end=lesson.duration+lesson.clipStart;
  assert.ok(v.src.endsWith('#t=14,'+end));
  Object.defineProperty(v,'duration',{value:end+32});
  const fire=event=>v.dispatchEvent(new w.Event(event));
  fire('loadedmetadata');
  assert.equal(v.currentTime,37);
  v.currentTime=0;fire('seeking');fire('seeked');
  assert.equal(v.currentTime,14);
  v.currentTime=end+30;fire('seeking');fire('seeked');fire('ended');
  assert.equal(v.currentTime,end);
  await wait('dialog[open]');
  assert.equal(events.filter(e=>e.event==='ended').length,1);
  assert.equal(events.at(-1).position,lesson.duration);
});

test('a narrated title card keeps its audio and restores the complete frame for teaching',async t=>{
  const course=catalog.find(c=>c.id.endsWith('110105121'));
  const lesson=course.lectures[7];
  const detail=describe({...course,lectures:[lesson]}, {},null,true);
  const {w,wait}=await open(t,'/courses/'+detail.id,()=>detail,true);
  const v=await wait('video[src]');
  assert.equal(v.currentTime,0);
  assert.ok(v.classList.contains('cp-title-crop'));
  v.currentTime=45;v.dispatchEvent(new w.Event('timeupdate'));
  assert.equal(v.classList.contains('cp-title-crop'),false);
});
