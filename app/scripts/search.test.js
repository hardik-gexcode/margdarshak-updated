// Run after building the React app and preparing the Vercel public directory.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {JSDOM}=require('jsdom');

test('the sitemap and public HTML identify the site, courses and only the current icon',async t=>{
  Object.assign(process.env,{DB_PATH:':memory:',VERCEL:'',TURSO_DATABASE_URL:'',INDEXNOW_KEY:'test-indexnow',GOOGLE_SITE_VERIFICATION:'test-token'});
  const server=require('../../server').listen(0,'127.0.0.1');
  await new Promise(r=>server.once('listening',r));
  t.after(()=>new Promise(r=>server.close(r)));
  const site='https://www.marg-darshak.com';
  const get=(path,opts)=>fetch('http://127.0.0.1:'+server.address().port+path,opts);
  assert.ok((await (await get('/robots.txt')).text()).includes('Sitemap: '+site+'/sitemap.xml'));
  const sitemap=await (await get('/sitemap.xml')).text();
  const xml=new JSDOM(sitemap,{contentType:'application/xml'});
  const urls=Array.from(xml.window.document.querySelectorAll('loc'),n=>n.textContent);
  assert.equal(urls.length,16);
  assert.equal(new Set(urls).size,16);
  assert.equal(urls.filter(url=>/\/courses\/\d{9}$/.test(url)).length,9);
  assert.doesNotMatch(sitemap,/verify|dashboard|admin|token|auth|api\/|nptel/i);
  const titles=new Set();
  const icon='/assets/margdarshak-icon.png';
  const appCode=new JSDOM(readFileSync(join(__dirname,'../build/index.html'),'utf8')).window.document.getElementById('app-code').textContent;
  for(const url of urls){
    assert.equal(new URL(url).origin,site);
    const response=await get(new URL(url).pathname);
    assert.equal(response.status,200,url);
    assert.equal(response.headers.get('x-robots-tag'),null);
    const dom=new JSDOM(await response.text());
    const doc=dom.window.document;
    const select=s=>doc.querySelector(s);
    assert.equal(select('link[rel=canonical]').getAttribute('href'),url);
    assert.equal(select('meta[property="og:url"]').content,url);
    assert.equal(select('link[rel=icon]').getAttribute('href'),icon);
    assert.equal(doc.querySelectorAll('link[rel=icon]').length,1);
    assert.ok(select('meta[name=description]').content.length>40);
    assert.match(doc.title,/Margdarshak/);
    titles.add(doc.title);
    assert.ok(select('h1'));
    if(url===site+'/'||url.startsWith(site+'/courses')){
      const graph=JSON.parse(select('script[type="application/ld+json"]').textContent)['@graph'];
      if(url===site+'/'){
        assert.equal(select('meta[name=google-site-verification]').content,'test-token');
        assert.equal(graph.find(x=>x['@type']==='Organization').logo,site+icon);
        assert.equal(graph.find(x=>x['@type']==='WebSite').name,'Margdarshak');
        assert.ok(select('a[href="/about"]'));
      }else if(url.endsWith('/courses')){
        assert.equal(graph[0].itemListElement.length,9);
        for(const item of graph[0].itemListElement)assert.ok(select('a[href="'+new URL(item.url).pathname+'"]'));
      }else{
        assert.equal(graph[0].name,select('h1').textContent);
        assert.ok(doc.querySelectorAll('ol li').length>=4);
        // The shared player code names these fields. Only the unmodified
        // build may be embedded, and the public HTML must expose no records.
        const script=doc.getElementById('app-code');
        assert.ok(script.textContent===appCode);
        script.remove();
        assert.doesNotMatch(doc.body.innerHTML,/media\.dev|clipStart|answers|recordingCredit/);
      }
    }
    dom.window.close();
  }
  assert.equal(titles.size,urls.length);
  assert.equal(await (await get('/test-indexnow.txt')).text(),'test-indexnow');
  assert.equal((await get('/courses/not-real')).status,404);
  const old=await get('/courses/nptel-106105171?pace=6',{redirect:'manual'});
  assert.equal(old.status,301);
  assert.equal(old.headers.get('location'),'/courses/106105171?pace=6');
  for(const path of ['/admin','/dashboard','/verify/example','/auth','/reset-password','/profile','/learner.html']){
    const r=await get(path);
    assert.match(r.headers.get('x-robots-tag'),/noindex/);
    assert.ok((await r.text()).includes(icon));
  }
  for(const path of ['/favicon.ico',icon]){
    const r=await get(path);
    assert.equal(r.status,200);
    assert.ok(Buffer.from(await r.arrayBuffer()).equals(readFileSync(join(__dirname,'../../public',path))));
  }
  const staticHtml=readFileSync(join(__dirname,'../../public/index.html'),'utf8');
  assert.ok(staticHtml.includes(icon)&&staticHtml.includes('rel="canonical"'));
});
