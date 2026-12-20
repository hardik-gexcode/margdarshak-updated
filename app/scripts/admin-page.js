// Keep every deep link self-contained. The HTML and its bundle must come
// from the same release, even when a deploy happens between requests.
const fs=require('node:fs');
const path=require('node:path');
const build=path.join(__dirname,'..','build');
const read=file=>fs.readFileSync(path.join(build,file),'utf8');
const {entrypoints}=JSON.parse(read('asset-manifest.json'));
// An external @import blocks first paint and can delay script execution.
const css=entrypoints.filter(name=>name.endsWith('.css')).map(read).join('\n')
  .replace(/@import\s+url\([^)]*fonts\.googleapis\.com[^)]*\)\s*;/gi,'');
const js=entrypoints.filter(name=>name.endsWith('.js')).map(read).join('\n;\n');
if(!js||!css)throw Error('App entry assets are missing');
const inlineCSS=css.replace(/<\/style/gi,'<\\/style');
const inlineJS=js.replace(/<\/script/gi,'<\\/script');
function writePage(file,title,heading,message,reload) {
  const page=`<!doctype html>
<html lang="en-IN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" type="image/png" sizes="384x384" href="/assets/margdarshak-icon.png"><link rel="apple-touch-icon" href="/assets/margdarshak-icon.png">
${file==='index'?'':'<meta name="robots" content="noindex,nofollow">'}
<title>${title}</title>
<style>${inlineCSS}</style>
</head><body>
<div id="root">
  <!--preview-->
  <main class="adm adm-access"><div>
    <a href="/" class="mg-brand"><img src="/assets/margdarshak-brand.png" alt="Margdarshak"></a>
    <h1>${heading}</h1>
    <p role="status" id="app-status">${message}</p>
    <noscript>Enable JavaScript to use this page.</noscript>
    <a href="">${reload}</a>
    <a href="/contact">Contact support</a>
  </div></main>
  <!--/preview-->
</div>
<script>
setTimeout(function(){
  var message=document.getElementById('app-status');
  if(message)message.textContent='This is taking longer than usual. Check your connection and reload this page.';
},10000);
</script>
<script id="app-code">
${inlineJS}
</script></body></html>`;
  fs.writeFileSync(path.join(build,file+'.html'),page);
}

writePage('admin','Staff access · Margdarshak','Admin sign-in','Opening staff access…','Reload admin page');
writePage('dashboard','Dashboard · Margdarshak','Your dashboard','Opening your dashboard…','Reload dashboard');
writePage('index','Margdarshak','Margdarshak','Opening this page…','Reload page');
