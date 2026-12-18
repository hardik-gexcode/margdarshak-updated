// Ship the staff entry as one response. A cached HTML page must never depend
// on a previous deployment's hashed JS or CSS still being available.
const fs=require('node:fs');
const path=require('node:path');
const build=path.join(__dirname,'..','build');
const read=file=>fs.readFileSync(path.join(build,file),'utf8');
const {entrypoints}=JSON.parse(read('asset-manifest.json'));
// The staff UI uses system fonts. An external @import can block the first paint.
const css=entrypoints.filter(name=>name.endsWith('.css')).map(read).join('\n')
  .replace(/@import\s+url\([^)]*fonts\.googleapis\.com[^)]*\)\s*;/gi,'');
const js=entrypoints.filter(name=>name.endsWith('.js')).map(read).join('\n;\n');
if(!js||!css)throw Error('Admin entry assets are missing');
const inlineCSS=css.replace(/<\/style/gi,'<\\/style');
const inlineJS=js.replace(/<\/script/gi,'<\\/script');
const page=`<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" type="image/png" sizes="384x384" href="/assets/margdarshak-icon.png"><link rel="apple-touch-icon" href="/assets/margdarshak-icon.png">
<meta name="robots" content="noindex,nofollow">
<title>Staff access · Margdarshak</title>
<style>${inlineCSS}</style>
</head><body>
<div id="root">
  <main class="adm adm-access"><div>
    <a href="/" class="mg-brand"><img src="/assets/margdarshak-brand.png" alt="Margdarshak"></a>
    <h1>Admin sign-in</h1>
    <p role="status" id="staff-status">Opening staff access…</p>
    <noscript>Enable JavaScript to sign in and use the dashboard.</noscript>
    <a href="/admin?refresh=1">Reload admin page</a>
  </div></main>
</div>
<script>
setTimeout(function(){
  var message=document.getElementById('staff-status');
  if(message)message.textContent='The admin page could not start. Reload or open this page in an updated browser.';
},10000);
</script>
<script>
${inlineJS}
</script></body></html>`;
fs.writeFileSync(path.join(build,'admin.html'),page);

// The first page after learner login must also work if a separate bundle
// request would hit a stale deployment or a blocked font provider.
const dashboard=`<!doctype html>
<html lang="en-IN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" type="image/png" sizes="384x384" href="/assets/margdarshak-icon.png"><link rel="apple-touch-icon" href="/assets/margdarshak-icon.png">
<meta name="robots" content="noindex,nofollow">
<title>Dashboard · Margdarshak</title>
<style>${inlineCSS}</style>
</head><body>
<div id="root">
  <main class="adm adm-access"><div>
    <a href="/" class="mg-brand"><img src="/assets/margdarshak-brand.png" alt="Margdarshak"></a>
    <h1>Your dashboard</h1>
    <p role="status" id="dashboard-status">Opening your dashboard…</p>
    <noscript>Please enable JavaScript to use your dashboard.</noscript>
    <a href="/dashboard?refresh=1">Reload dashboard</a>
    <a href="/contact">Contact support</a>
  </div></main>
</div>
<script>
setTimeout(function(){
  var message=document.getElementById('dashboard-status');
  if(message)message.textContent='Your dashboard could not start. Reload the page or contact support.';
},10000);
</script>
<script>
${inlineJS}
</script></body></html>`;
fs.writeFileSync(path.join(build,'dashboard.html'),dashboard);
