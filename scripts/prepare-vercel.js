const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const destination=path.join(root,'public');
fs.mkdirSync(destination,{recursive:true});
for(const dir of ['assets','videos']) {
  fs.cpSync(path.join(root,dir),path.join(destination,dir),{recursive:true});
}
fs.cpSync(path.join(root,'app/build/static'),path.join(destination,'static'),{recursive:true});
fs.copyFileSync(path.join(root,'index.html'),path.join(destination,'index.html'));
fs.copyFileSync(path.join(root,'app/build/index.html'),path.join(destination,'learner.html'));
