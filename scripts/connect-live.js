const {openSettings}=require('./private-settings');
const {Writable}=require('node:stream');
const {createInterface}=require('node:readline/promises');
const {check}=require('./check-live');

async function main(){
  if(!process.stdin.isTTY)throw Error('Run npm run connect:live in an interactive terminal.');
  const settings=openSettings();
  const quiet=new Writable({write(chunk,encoding,done){done();}});
  const terminal=createInterface({input:process.stdin,output:quiet,terminal:true});
  console.log('Connect Margdarshak services. Input is hidden. Press Enter to keep an existing setting or skip it.');
  const fields=[['GEMINI_API_KEY','Google AI Studio API key'],['RAZORPAY_KEY_ID','Razorpay key ID'],
    ['RAZORPAY_KEY_SECRET','Razorpay key secret'],['RAZORPAY_WEBHOOK_SECRET','Razorpay webhook signing secret'],
    ['PUBLIC_BASE_URL','Public HTTPS site address']];
  try{
    for(const [name,label] of fields){
      process.stderr.write(label+': ');const value=(await terminal.question('')).trim();process.stderr.write('\n');
      if(!value)continue;
      if(name==='PUBLIC_BASE_URL' && new URL(value).protocol!=='https:')throw Error('The public site address must use HTTPS.');
      settings.set(name,value);
    }
  }finally{terminal.close();}
  if(settings.save()){
    console.log('Saved the private settings. Restart the app server to use them.');
  }
  if(!await check({...settings.parse(),...process.env}))process.exitCode=1;
}
main().catch(e=>{console.error(e.code || (e instanceof TypeError?'Invalid setting.':e.message));process.exitCode=1;});
