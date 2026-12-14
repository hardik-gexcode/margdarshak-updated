const {providerJson} = require('./provider-http');
const boards=[['mongodb','MongoDB'],['stripe','Stripe'],['twilio','Twilio']];
const india=/\b(india|bengaluru|bangalore|hyderabad|gurugram|gurgaon|mumbai|pune|chennai|delhi|noida|kolkata)\b/i;
function jobFeed(request=providerJson, now=Date.now) {
  let cache, pending;
  async function refresh(){
    const results=await Promise.allSettled(boards.map(async ([slug,company])=>{
      const res=await request('https://boards-api.greenhouse.io/v1/boards/'+slug+'/jobs',{signal:AbortSignal.timeout(10000)});
      if(!res.ok) throw Error();
      const data=await res.json();
      if(!Array.isArray(data.jobs)) throw Error();
      return data.jobs.filter(j=>india.test(j.location?.name) && typeof j.title==='string' && /^https:\/\//i.test(j.absolute_url)).map(j=>({
        id:slug+'-'+j.id,title:j.title,location:j.location.name,company,url:j.absolute_url,updatedAt:j.updated_at,
      }));
    }));
    const jobs=results.flatMap(r=>r.status==='fulfilled'?r.value:[]);
    const unavailable=boards.filter((_,i)=>results[i].status==='rejected').map(b=>b[1]);
    if(unavailable.length===boards.length) throw Error('Employer boards are temporarily unavailable.');
    cache={checkedAt:new Date(now()).toISOString(),jobs:jobs.sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt))),unavailable};
    return cache;
  }
  return async()=>{
    if(cache && now()-Date.parse(cache.checkedAt)<10*60*1000)return cache;
    if(!pending) pending=refresh().finally(()=>{pending=null;});
    return pending;
  };
}
module.exports={jobFeed};
