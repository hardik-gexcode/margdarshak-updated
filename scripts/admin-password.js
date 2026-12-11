const { randomBytes, scryptSync } = require('node:crypto');
const { createInterface } = require('node:readline/promises');
const { Writable } = require('node:stream');

async function main() {
  if (!process.stdin.isTTY) throw new Error('Run this command in an interactive terminal.');
  process.stderr.write('Enter the admin password (input is hidden): ');
  const quiet = new Writable({ write(chunk, encoding, done) { done(); } });
  const terminal = createInterface({ input:process.stdin, output:quiet, terminal:true });
  try {
    const password = await terminal.question('');
    process.stderr.write('\n');
    if (password.length < 12 || password.length > 512) throw new Error('Use a password of 12 to 512 characters.');
    const salt = randomBytes(16).toString('hex');
    console.log(salt + ':' + scryptSync(password,salt,64).toString('hex'));
  } finally { terminal.close(); }
}
main().catch(e=>{console.error(e.message); process.exitCode=1;});
