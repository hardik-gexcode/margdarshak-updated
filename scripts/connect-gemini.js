const {gemini}=require('../guidance');
const {openSettings}=require('./private-settings');

async function connect(key,settings=openSettings(),client=gemini,env=process.env) {
  // Never pass credentials as arguments, or include provider error bodies in the response.
  if(!key || key.length>1024 || /[\s"\\]/.test(key)) return 2;
  if(env.GEMINI_API_KEY || env.GOOGLE_API_KEY) return 6;
  settings.set('GEMINI_API_KEY',key);
  const ai=client({...settings.parse(),...env,GEMINI_API_KEY:key});
  try {
    await ai.generate('pick','Choose the first course index.','0');
  } catch (e) {
    if(e.status===429) return 3;
    if(e.status===503) return 4;
    return 2;
  }
  settings.save();
  return 0;
}
if(require.main===module) {
  async function main(){
    if(process.stdin.isTTY) return 5;
    process.stdin.setEncoding('utf8');
    let value='';
    for await(const chunk of process.stdin){
      value+=chunk;
      if(value.length>1024) return 2;
    }
    return connect(value.trim());
  }
  main().then(code=>{process.exitCode=code;}).catch(()=>{process.exitCode=5;});
}
module.exports={connect};
