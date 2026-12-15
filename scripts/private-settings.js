const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');

const settingsPath = path.resolve(__dirname,'../.env');

// Both setup tools preserve unrelated settings, including payment credentials.
function openSettings(file=settingsPath) {
  const read = () => fs.existsSync(file) ? fs.readFileSync(file,'utf8') : '';
  const original=read();
  let content=original;
  function set(name,value) {
    if(!/^[A-Z_]+$/.test(name) || /[\r\n"\\]/.test(value))
      throw Error('A setting contains unsupported characters. Edit the private .env file directly.');
    const line=name+'="'+value+'"';
    const pattern=new RegExp('^(?:export[ \\t]+)?'+name+'[ \\t]*=.*$','gm');
    if(pattern.test(content)) content=content.replace(pattern,()=>line);
    else content=content.trimEnd()+'\n'+line+'\n';
  }
  function save() {
    if(content===original) return false;
    const temp=file+'.'+randomUUID()+'.tmp';
    try {
      fs.writeFileSync(temp,content.trimStart(),{mode:0o600,flag:'wx'});
      if(read()!==original) throw Error('The settings changed in another process. Reopen setup.');
      fs.renameSync(temp,file);
    } finally {if(fs.existsSync(temp)) fs.unlinkSync(temp);}
    return true;
  }
  return {set,save,parse:()=>require('dotenv').parse(content)};
}
module.exports={openSettings,settingsPath};
