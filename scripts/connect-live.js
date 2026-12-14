const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {Writable}=require('node:stream');
const {createInterface}=require('node:readline/promises');
const dotenv=require('dotenv');
const {check}=require('./check-live');

async function main(){
  if(!process.stdin.isTTY)throw Error('Run npm run connect:live in an interactive terminal.');
  const file=path.resolve(__dirname,'../.env');
  const original=fs.existsSync(file)?fs.readFileSync(file,'utf8'):'';
  let content=original;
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
      if(/[\r\n"\\]/.test(value))throw Error('A setting contains unsupported characters. Edit the private .env file directly.');
      if(name==='PUBLIC_BASE_URL' && new URL(value).protocol!=='https:')throw Error('The public site address must use HTTPS.');
      const line=name+'="'+value+'"', pattern=new RegExp('^(?:export\\s+)?'+name+'\\s*=.*$','gm');
      if(pattern.test(content))content=content.replace(pattern,()=>line);
      else content=content.trimEnd()+'\n'+line+'\n';
    }
  }finally{terminal.close();}
  if(content!==original){
    const temp=file+'.'+randomUUID()+'.tmp';
    try{
      fs.writeFileSync(temp,content.trimStart(),{mode:0o600,flag:'wx'});
      if((fs.existsSync(file)?fs.readFileSync(file,'utf8'):'')!==original)throw Error('The settings changed in another process. Reopen setup.');
      fs.renameSync(temp,file);
    }finally{if(fs.existsSync(temp))fs.unlinkSync(temp);}
    console.log('Saved the private settings. Restart the app server to use them.');
  }
  if(!await check({...dotenv.parse(content),...process.env}))process.exitCode=1;
}
main().catch(e=>{console.error(e.code || (e instanceof TypeError?'Invalid setting.':e.message));process.exitCode=1;});
