'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {generateRecipient, receive} = require('../backups/recovery');
const {pathFor} = require('../backups/cloud');

async function recover() {
  const [day, output] = process.argv.slice(2);
  const root = fs.realpathSync(path.join(__dirname,'..'));
  if (fs.realpathSync(process.cwd()) !== root || !process.env.BLOB_READ_WRITE_TOKEN || process.env.VERCEL === '1' && process.env.VERCEL_DEPLOYMENT_ID) {
    throw Error('Run locally from the linked project');
  }
  pathFor(day);
  if (output) {
    const dir = fs.realpathSync(path.dirname(output));
    const relative = path.relative(root, dir);
    if (!path.isAbsolute(output) || !output.endsWith('.sqlite') || fs.existsSync(output) ||
        !(relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative))) {
      throw Error('Choose a new absolute SQLite path outside the repository');
    }
  }
  const store = require('@vercel/blob');
  if (!(await store.list({prefix:pathFor(day)})).blobs.some(b => b.pathname === pathFor(day))) {
    throw Error('Backup date unavailable');
  }
  const pair = generateRecipient();
  // Pass only the public recipient and date. Use local CLI authentication and
  // keep the production env run credentials out of the build command.
  const env = {};
  for (const [k,v] of Object.entries(process.env)) {
    if (/^(PATH|PATHEXT|SystemRoot|ComSpec|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|TEMP|TMP|NODE_EXTRA_CA_CERTS|VERCEL_TELEMETRY_DISABLED|XDG_CONFIG_HOME)$/i.test(k)) env[k] = v;
  }
  console.log('Starting an isolated recovery build. No domain promotion.');
  const args = ['deploy','--prod','--skip-domain','--non-interactive','--build-env',
    'MG_RESTORE_DAY=' + day,'--build-env','MG_RESTORE_RECIPIENT=' + pair.recipient];
  const windows = process.platform === 'win32';
  const stage = spawnSync(windows ? 'vercel.cmd' : 'vercel', args, {
    env, stdio:'inherit', windowsHide:true, shell:windows
  });
  if (stage.status !== 0) throw Error('Staged build failed');
  const {data,tables} = await receive(store,day,pair);
  if (output) fs.writeFileSync(output, data, {flag:'wx', mode:0o600});
  console.log('Verified ' + day + ', ' + tables + ' tables. ' +
    (output ? 'Wrote a separate SQLite file.' : 'In-memory recovery only.'));
}

recover().catch(() => {
  console.error('Recovery failed. Check the backup date, local CLI sign-in, staging build and destination.');
  process.exitCode = 1;
});
