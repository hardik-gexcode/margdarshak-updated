if(require.main===module) require('dotenv').config({quiet:true});
const {gemini} = require('../guidance');
const {providerJson} = require('../provider-http');

async function check(env=process.env) {
  const ai=gemini(env,providerJson);
  const key=env.RAZORPAY_KEY_ID,secret=env.RAZORPAY_KEY_SECRET;
  const checks = [
    ['AI generation',async()=>{
      if(!ai.configured) throw Error('Missing GEMINI_API_KEY.');
      await ai.generate('pick','Return the first course index.','0');
      return 'Live model responded ('+ai.model+').';
    }],
    ['Razorpay account',async()=>{
      if(!key || !secret) throw Error('Missing Razorpay merchant credentials.');
      const res=await providerJson('https://api.razorpay.com/v1/orders?count=1',{headers:{Authorization:'Basic '+Buffer.from(key+':'+secret).toString('base64')},signal:AbortSignal.timeout(15000)});
      if(!res.ok) throw Error('Merchant authentication failed (HTTP '+res.status+').');
      if(!key.startsWith('rzp_live_')) throw Error('Test credentials authenticated. Real payments require live credentials.');
      return 'Live credentials authenticated with a read-only Orders request.';
    }],
    ['Payment notifications',async()=>{
      if(!env.RAZORPAY_WEBHOOK_SECRET) throw Error('Missing RAZORPAY_WEBHOOK_SECRET.');
      let url;
      try {url=new URL(env.PUBLIC_BASE_URL);}catch{}
      if(url?.protocol!=='https:') throw Error('Set PUBLIC_BASE_URL to the public HTTPS address of your deployment.');
      return 'Configured webhook destination '+new URL('/api/payments/webhook',url).href+'. Delivery is confirmed by a signed event from Razorpay.';
    }],
  ];
  const results=await Promise.all(checks.map(async ([name,run])=>{
    try{return {name,ok:true,message:await run()};}
    catch(e){return {name,ok:false,message:e.message};}
  }));
  for(const r of results) console.log(r.name+' — '+r.message);
  return results.every(r=>r.ok);
}
if(require.main===module) check().then(ok=>{if(!ok)process.exitCode=1;}).catch(()=>{process.exitCode=1;});
module.exports={check};
