const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
// Optional operator-initiated staged recovery. No HTTP route can start a restore.
if (process.env.MG_RESTORE_RECIPIENT && process.env.VERCEL_ENV === 'production') {
  require('../backups/recovery').stage(require('@vercel/blob'), process.env.MG_RESTORE_DAY,
    process.env.MG_RESTORE_RECIPIENT).then(() => console.log('Encrypted recovery transfer prepared.'))
    .catch(() => { console.error('Could not prepare encrypted recovery transfer.'); process.exitCode=1; });
}
require('./receipt-assets').bundle();
require('../courses/receipt-pdf').check().then(()=>console.log('Receipt PDF rendering verified.'));
const destination=path.join(root,'public');
// Media must already be in public/ when Vercel discovers static files.
// Never duplicate it in the server function.
for(const dir of ['assets','videos'])fs.accessSync(path.join(destination,dir));
fs.cpSync(path.join(root,'app/build/static'),path.join(destination,'static'),{recursive:true});
fs.copyFileSync(path.join(root,'app/public/favicon.ico'),path.join(destination,'favicon.ico'));
fs.copyFileSync(path.join(root,'app/public/logo-mark.png'),path.join(destination,'logo-mark.png'));
const {home}=require('../search');
fs.writeFileSync(path.join(destination,'index.html'),home(fs.readFileSync(path.join(root,'index.html'),'utf8')));
const shell=fs.readFileSync(path.join(root,'app/build/index.html'),'utf8');
fs.writeFileSync(path.join(destination,'learner.html'),shell.replace('</head>','<meta name="robots" content="noindex"></head>'));
