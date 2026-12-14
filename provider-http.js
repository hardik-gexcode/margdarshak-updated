const https = require('node:https');
const tls = require('node:tls');
const {execFileSync} = require('node:child_process');
const {readFileSync} = require('node:fs');

let agent;
function trustedAgent() {
  if (agent) return agent;
  if (process.platform !== 'win32') return https.globalAgent;
  // Node 22.12 bundles browser roots but does not import Windows enterprise roots.
  // Only read public certificates in the operating system's trusted Root stores.
  let ca;
  if (tls.getCACertificates) {
    ca=[...tls.getCACertificates('default'),...tls.getCACertificates('system')];
  } else {
    const command = "foreach ($place in 'LocalMachine','CurrentUser') { $store=New-Object System.Security.Cryptography.X509Certificates.X509Store('Root',$place); $store.Open('ReadOnly'); try { foreach ($cert in $store.Certificates) { '-----BEGIN CERTIFICATE-----'; [Convert]::ToBase64String($cert.RawData); '-----END CERTIFICATE-----' } } finally { $store.Close() } }";
    const roots = execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],
      {windowsHide:true,timeout:15000,maxBuffer:10*1024*1024,encoding:'utf8'});
    ca=[...tls.rootCertificates,roots];
    if(process.env.NODE_EXTRA_CA_CERTS) ca.push(readFileSync(process.env.NODE_EXTRA_CA_CERTS,'utf8'));
  }
  agent=new https.Agent({ca,keepAlive:true});
  return agent;
}
// JSON-only transport for the three fixed provider hosts. No credentials follow redirects.
function providerJson(url, options={}) {
  return new Promise((resolve,reject)=>{
    const req=https.request(url,{method:options.method || 'GET',headers:options.headers,signal:options.signal,agent:trustedAgent()},res=>{
      const chunks=[];let size=0;
      res.on('error',reject);
      res.on('data',chunk=>{
        size+=chunk.length;
        if(size>12*1024*1024) req.destroy(new Error('Provider response too large'));
        else chunks.push(chunk);
      });
      res.on('end',()=>resolve({status:res.statusCode,ok:res.statusCode>=200 && res.statusCode<300,
        json:async()=>JSON.parse(Buffer.concat(chunks).toString('utf8'))}));
    });
    req.on('error',reject);req.end(options.body);
  });
}
module.exports={providerJson};
