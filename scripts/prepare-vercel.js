const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
require('./receipt-assets').bundle();
require('../courses/receipt-pdf').check().then(()=>console.log('Receipt PDF rendering verified.'));
const destination=path.join(root,'public');
fs.mkdirSync(destination,{recursive:true});
for(const dir of ['assets','videos']) {
  fs.cpSync(path.join(root,dir),path.join(destination,dir),{recursive:true});
}
fs.cpSync(path.join(root,'app/build/static'),path.join(destination,'static'),{recursive:true});
fs.copyFileSync(path.join(root,'app/public/favicon.ico'),path.join(destination,'favicon.ico'));
fs.copyFileSync(path.join(root,'app/public/logo-mark.png'),path.join(destination,'logo-mark.png'));
const {home}=require('../search');
fs.writeFileSync(path.join(destination,'index.html'),home(fs.readFileSync(path.join(root,'index.html'),'utf8')));
const shell=fs.readFileSync(path.join(root,'app/build/index.html'),'utf8');
fs.writeFileSync(path.join(destination,'learner.html'),shell.replace('</head>','<meta name="robots" content="noindex"></head>'));
