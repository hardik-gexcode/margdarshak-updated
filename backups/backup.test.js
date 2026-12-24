'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {randomBytes} = require('node:crypto');
const {createClient} = require('@libsql/client');
const Database = require('better-sqlite3');
const {snapshot,verify} = require('./sqlite');
const {generateRecipient,stage,receive} = require('./recovery');
const {handler,run,pathFor,seal,open,excess} = require('./cloud');

function blobStore() {
  const files = new Map();
  return {
    files,
    async list({prefix}) {
      const blobs = [...files].filter(([name]) => name.startsWith(prefix))
        .map(([pathname,bytes]) => ({pathname, size:bytes.length}));
      return {blobs, hasMore:false};
    },
    async put(name,bytes,opts) {
      assert.equal(opts.access,'private');
      assert.equal(opts.allowOverwrite,false);
      assert(!files.has(name));
      files.set(name,Buffer.from(bytes));
    },
    async get(name,opts) {
      assert.equal(opts.access,'private');
      assert.equal(opts.useCache,false);
      const bytes = files.get(name);
      if (!bytes) return null;
      return {statusCode:200, blob:{size:bytes.length}, stream:new Response(bytes).body};
    },
    async del(paths) { for (const name of [paths].flat()) files.delete(name); }
  };
}

async function fixture() {
  const client = createClient({url:'file::memory:',intMode:'bigint'});
  try {
    await client.executeMultiple("CREATE TABLE users(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT);" +
      "INSERT INTO users VALUES(1, 'Student'); INSERT INTO users VALUES(9, 'test'); DELETE FROM users WHERE id=9;" +
      "CREATE TABLE avatars(id INTEGER PRIMARY KEY,data BLOB); INSERT INTO avatars VALUES(1,x'00fe'),(3,x'11'),(6,x'0123');" +
      "CREATE TABLE course_playback(t INTEGER); INSERT INTO course_playback VALUES(9007199254740993);" +
      "CREATE INDEX by_name ON users(name); CREATE VIEW names AS SELECT name FROM users;");
    for (const t of ['sessions','learner_activity','agni_events','agni_entries','course_orders','course_receipts',
      'course_enrollments','course_certificates','admin_sessions','learner_resets','ai_usage','course_reward_versions']) {
      await client.execute('CREATE TABLE '+t+' (id TEXT PRIMARY KEY)');
    }
    return await snapshot(client);
  } finally {
    client.close();
  }
}

test('read-only snapshot preserves binary pages, large integers, views, indexes and sequences',async () => {
  const bytes = await fixture();
  assert.equal(verify(bytes),16);
  const db = new Database(bytes);
  try {
    assert.equal(db.prepare('SELECT name FROM names').get().name,'Student');
    assert.equal(db.prepare("SELECT count(*) n FROM sqlite_master WHERE name='by_name'").get().n,1);
    assert.equal(db.prepare("INSERT INTO users(name) VALUES ('New')").run().lastInsertRowid,10);
    assert.equal(db.prepare('SELECT data FROM avatars WHERE id=6').get().data.toString('hex'),'0123');
    assert.equal(db.prepare('SELECT t FROM course_playback').safeIntegers().get().t,9007199254740993n);
  } finally {db.close();}
});

test('wrong key, date and damaged archive fail authentication', () => {
  const key = randomBytes(32);
  const data = seal(Buffer.from('private'),key,'day');
  assert.throws(() => open(data,randomBytes(32),'day'));
  assert.throws(() => open(data,key,'other'));
  data[33] ^= 1;
  assert.throws(() => open(data,key,'day'));
  assert.throws(() => pathFor('2026-02-31'));
});

test('repeated daily run rechecks the same private copy, only recipient can restore',async () => {
  const store = blobStore(), key = randomBytes(32), day = '2026-12-24';
  const data = await fixture();
  await run({store,key,day,capture:async () => data});
  const result = await run({store,key,day,capture:assert.fail});
  assert.equal(result.existing,true);
  assert.equal(store.files.size,1);
  const pair = generateRecipient();
  await stage(store,day,pair.recipient,key);
  assert.equal(store.files.size,2);
  await assert.rejects(receive(store,day,{...pair, privateKey:generateRecipient().privateKey}));
  const recovered = await receive(store,day,pair);
  assert(recovered.data.equals(data));
  assert.deepEqual([...store.files.keys()],[pathFor(day)]);
});

test('failed uploads and damaged readbacks never start retention, even at the file limit',async () => {
  const store = blobStore(), key = randomBytes(32), day = '2026-12-24';
  for (let i=1;i<=30;i++) store.files.set(pathFor('2026-11-'+String(i).padStart(2,'0')),Buffer.from('old'));
  store.files.set('margdarshak/turso/v1/other',Buffer.from('keep'));
  const data = await fixture();
  const options = {store,key,day,capture:async () => data};
  await assert.rejects(run({...options,store:{...store,put:async () => {throw Error('Failed');}}}));
  assert.equal(store.files.size,31);
  await assert.rejects(run({...options,store:{...store,get:async () => null}}));
  assert.equal(store.files.size,32);
  const result = await run(options);
  assert.equal(result.pruned,1);
  assert(!store.files.has(pathFor('2026-11-01')));
  assert(store.files.has('margdarshak/turso/v1/other'));
  assert.equal(excess([1,2,3,4,5].map(i => ({pathname:pathFor('2026-12-0'+i),size:140_000_000}))).length,2);
});

test('cron rejects missing, invalid, preview and HEAD requests before any work',async () => {
  const secret = randomBytes(32).toString('hex');
  let calls = 0;
  const res = {set(){},status(n){this.code=n;return this;},end(){},json(){}};
  const env = {VERCEL_ENV:'production',CRON_SECRET:secret};
  const invoke = (auth,config=env,method='GET') => handler(async () => {calls++;return {};},config)(
    {headers:{authorization:auth},method},res);
  for (const args of [[],['Bearer '+ '0'.repeat(64)],['Bearer undefined',{}],
    ['Bearer '+secret,{...env,VERCEL_ENV:'preview'}],['Bearer '+secret,env,'HEAD']]) {
    await invoke(...args);
    assert.equal(res.code,401);
  }
  assert.equal(calls,0);
  await invoke('Bearer '+secret);
  assert.equal(res.code,200);
  assert.equal(calls,1);
});
