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

async function open(t,route,api,session=false){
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

test('public certificate shows the right learner, course and QR without an institute badge',async t=>{
  const id='12345678-1234-1234-1234-123456789012';
  const {w,wait}=await open(t,'/verify/'+id,url=>{
    assert.equal(url,'/api/certificates/'+id);
    return {id,learnerId:'MG-1234-1234-1234',recipient:'Example Learner',courseId:'106105171',
      title:catalog[0].title,correct:93,questions:100,total:20000,issued_at:'2026-10-20',
      institute:'IIT Kharagpur'};
  });
  const summary=await wait('.verify-summary');
  assert.match(summary.textContent,/Example Learner.*MG-1234-1234-1234/);
  summary.querySelector('button').click();
  const award=await wait('.verify-full .award');
  assert.ok(award.textContent.includes(catalog[0].title));
  assert.ok(award.querySelector('.award-brand img'));
  assert.equal(award.querySelector('.award-qr').getAttribute('src'),'/api/certificates/'+id+'/qr');
  assert.equal(award.querySelectorAll('img').length,2);
  assert.doesNotMatch(w.document.body.textContent,/\bIIT\b|NPTEL|Lecture source|institution shown/i);
});

test('all nine cards are vocational courses with no institutional claims',async t=>{
  const {w,wait}=await open(t,'/courses',()=>catalog.map(c=>describe(c,null,null)));
  await wait('.cp-card');
  assert.equal(w.document.querySelectorAll('.cp-card').length,9);
  assert.match(w.document.body.textContent,/Vocational Skill Development Courses/);
  assert.doesNotMatch(w.document.body.textContent,/\bIIT\b|NPTEL|Chennai Mathematical Institute/i);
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
