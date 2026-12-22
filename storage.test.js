const {spawnSync}=require('node:child_process');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {createClient}=require('@libsql/client');
const {storage}=require('./storage');
const {dailyBudget}=require('./ai-budget');
const {payments}=require('./courses/payments');
const {courseRoutes}=require('./courses/routes');

if(process.argv[2]==='--storage-worker') {
  checkStorage(process.argv[3],process.argv[4]).catch(error=>{console.error(error);process.exitCode=1;});
} else require('node:test').test('libSQL preserves orders, progress and daily usage across process restarts',t=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'mg-libsql-'));
  const file=path.join(directory,'test.sqlite');
  t.after(()=>{
    for(const suffix of ['','-wal','-shm','-journal'])if(fs.existsSync(file+suffix))fs.unlinkSync(file+suffix);
    fs.rmdirSync(directory);
  });
  // Running two processes also releases native SQLite file handles before Windows cleanup.
  for(const phase of ['write','read']) {
    const result=spawnSync(process.execPath,[__filename,'--storage-worker',file,phase],{encoding:'utf8',timeout:30000});
    assert.ifError(result.error);
    assert.equal(result.status,0,result.stderr);
  }
});

async function checkStorage(file,phase){
  const client=createClient({url:pathToFileURL(file).href});
  try {
    const db=storage(client),auth=()=>{};
    db.exec("CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT DEFAULT 'Original learner', xp INTEGER DEFAULT 0, level INTEGER DEFAULT 1, badges TEXT DEFAULT '[]'); INSERT OR IGNORE INTO users(id) VALUES('learner');");
    const billing=payments(db,auth,{});
    const receipts=require('./courses/receipts');
    receipts.includeExisting(db);
    const courses=courseRoutes(db,auth,Date.now,undefined,billing);
    require('./courses/rewards').install(db);
    require('./agni').publicRoutes(db,auth);
    const budget=dailyBudget(db,{AI_DAILY_PER_LEARNER:1},()=>123456);
    await db.ready();
    if(phase==='write') {
      const add=db.prepare("INSERT INTO course_orders (order_id,learner,mode,amount,coupon,status,created_at,product) VALUES (?, 'learner','live',9900,'','paid',1,'106106212')");
      await assert.rejects(db.transaction(async()=>{
        await add.run('rolledback');
        throw Error('rollback');
      }).immediate(),/rollback/);
      assert.equal(await billing.hasAccess('learner','106106212'),false);
      await add.run('ok');
      await db.prepare("UPDATE course_orders SET payment_id='pay_previous' WHERE order_id='ok'").run();
      await db.prepare(`INSERT INTO course_orders(order_id,learner,mode,amount,coupon,status,created_at,product,channel)
        VALUES('sample','learner','live',6930,'AGNIBYTES30','review',100,'106105191','coordinator')`).run();
      await db.transaction(async()=>{
        const order=await db.prepare("SELECT * FROM course_orders WHERE order_id='sample'").get();
        await db.prepare("UPDATE course_orders SET status='paid',reviewed_by='admin',reviewed_at=1000 WHERE order_id='sample'").run();
        assert.match(await receipts.issue(db,order,1000),/^MD-6970-000001$/);
      }).immediate();
      await db.prepare("UPDATE users SET name='Later name'").run();
      await db.prepare("INSERT INTO course_enrollments(learner,course,access_type,started_at) VALUES('learner','nptel-106106212','purchase','2026-11-01')").run();
      await budget('learner','pick','goal',async()=>({index:2}));
    } else {
      const rows=await db.prepare('SELECT * FROM course_receipts ORDER BY seq').all();
      assert.equal(rows.length,2);
      assert.equal(rows[0].recipient,'Original learner');
      assert.equal(rows[0].price,9900);
      assert.equal(rows[1].order_id,'ok');
      assert.equal(rows[1].confirmed_at,null);
      assert.equal((await billing.status('learner','106105191')).receipt.number,'MD-6970-000001');
      assert.equal(await billing.hasAccess('learner','106106212'),true);
      assert.equal(await billing.hasAccess('learner','110105156'),false);
      const progress=await db.prepare("SELECT xp,badges FROM users WHERE id='learner'").get();
      assert.equal(progress.xp,20);
      assert.deepEqual(JSON.parse(progress.badges),['course_enrolled']);
      const list=await courses.forLearner({id:'learner'});
      assert.deepEqual(list.filter(c=>c.enrolled).map(c=>c.id),['106106212']);
      assert.deepEqual((await budget('learner','pick','goal',()=>assert.fail('cache miss'))).value,{index:2});
      await assert.rejects(budget('learner','roadmap','new',()=>{}),{status:429});
    }
  } finally {client.close();}
}
