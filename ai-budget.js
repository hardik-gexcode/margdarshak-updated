const {createHash} = require('node:crypto');

function dailyBudget(db, env=process.env, now=Date.now) {
  db=require('./storage').storage(db);
  const limit = (key, fallback) => /^\d+$/.test(env[key]) ? Number(env[key]) : fallback;
  const personal = limit('AI_DAILY_PER_LEARNER', 3), site = limit('AI_DAILY_TOTAL', 100);
  const fault = (status,message) => Object.assign(new Error(message),{status});
  const running = new Set();
  if (db) db.exec(`CREATE TABLE IF NOT EXISTS ai_usage (
    day TEXT NOT NULL, learner TEXT NOT NULL, fingerprint TEXT NOT NULL, result TEXT,
    PRIMARY KEY(day, learner, fingerprint)
  )`);
  // One slot per attempt, including provider failures. Only keep today's cache.
  const reserve = db && db.transaction(async (day, learner, fingerprint) => {
    await db.prepare('DELETE FROM ai_usage WHERE day < ?').run(day);
    const cached = await db.prepare('SELECT result FROM ai_usage WHERE day=? AND learner=? AND fingerprint=?').get(day,learner,fingerprint);
    if (cached?.result) return JSON.parse(cached.result);
    const count = await db.prepare('SELECT count(*) AS total, count(CASE WHEN learner=? THEN 1 END) AS mine FROM ai_usage WHERE day=?').get(learner,day);
    if (count.mine >= personal || count.total >= site) throw fault(429,'Daily AI limit reached. Try again tomorrow after midnight IST. Course help is still available.');
    // Give a failed attempt its own row so a genuine retry is counted.
    if (cached) await db.prepare("UPDATE ai_usage SET fingerprint=hex(randomblob(16)) WHERE day=? AND learner=? AND fingerprint=?").run(day,learner,fingerprint);
    await db.prepare('INSERT INTO ai_usage(day,learner,fingerprint) VALUES(?,?,?)').run(day,learner,fingerprint);
    return null;
  });
  return async function generate(learner, kind, input, request) {
    if (!db) throw fault(503,'AI requests need learner storage. Course help is still available.');
    if (running.has(learner)) throw fault(429,'Your previous request is still running.');
    const day = new Date(now()+19800000).toISOString().slice(0,10); // IST
    const fingerprint = createHash('sha256').update(JSON.stringify([kind,input])).digest('hex');
    running.add(learner);
    try {
      const cached = await reserve.immediate(day,learner,fingerprint);
      if (cached) return {value:cached,cached:true};
      const value = await request();
      await db.prepare('UPDATE ai_usage SET result=? WHERE day=? AND learner=? AND fingerprint=?').run(JSON.stringify(value),day,learner,fingerprint);
      return {value,cached:false};
    } finally {running.delete(learner);}
  };
}
module.exports={dailyBudget};
