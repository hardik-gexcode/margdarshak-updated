const express = require('express');
const { randomBytes, createHash, scryptSync, timingSafeEqual } = require('node:crypto');

function adminRoutes(db, allUsers, env = process.env) {
  db=require('./storage').storage(db);
  const router = express.Router();
  let accounts = {};
  try { accounts = JSON.parse(env.ADMIN_ACCOUNTS_JSON || '{}') || {}; }
  catch { console.warn('Admin sign-in disabled: invalid ADMIN_ACCOUNTS_JSON.'); }
  const cookie = 'mg_admin';
  const options = { httpOnly: true, secure: env.NODE_ENV === 'production', sameSite: 'strict', path: '/api/admin' };
  const digest = s => createHash('sha256').update(s).digest('hex');
  const lifetime = 8 * 60 * 60 * 1000;
  if (db) db.exec('CREATE TABLE IF NOT EXISTS admin_sessions (token TEXT PRIMARY KEY, login TEXT NOT NULL, credential TEXT NOT NULL, expires INTEGER NOT NULL)');
  const attempts = new Map();
  const tokenOf = req => (req.headers.cookie || '').match(/(?:^|;\s*)mg_admin=([a-f0-9]{64})(?:;|$)/)?.[1] || '';
  router.use((req,res,next) => {
    res.set('Cache-Control','no-store');
    if (!db) return res.status(503).json({error:'Admin sign-in is unavailable.'});
    next();
  });
  router.post('/login', async (req,res) => {
    const {login, password} = req.body || {};
    if (typeof login !== 'string' || typeof password !== 'string' || password.length > 512) return res.status(400).json({error:'Enter your admin login and password.'});
    const now = Date.now();
    for (const [key,entry] of attempts) if (entry.until <= now) attempts.delete(key);
    const key = req.ip;
    const attempt = attempts.get(key) || {count:0, until:now + 10 * 60 * 1000};
    if (attempt.count >= 10) return res.status(429).json({error:'Too many attempts. Try again in ten minutes.'});
    const id = login.trim().toLowerCase();
    const stored = Object.hasOwn(accounts,id) && accounts[id];
    const match = typeof stored === 'string' && /^([a-f0-9]{32}):([a-f0-9]{128})$/.exec(stored);
    const hash = scryptSync(password, match ? match[1] : '0'.repeat(32), 64);
    if (!match || !timingSafeEqual(hash,Buffer.from(match[2],'hex'))) {
      attempt.count++; attempts.set(key,attempt);
      return res.status(401).json({error:'Invalid admin credentials.'});
    }
    attempts.delete(key);
    const token = randomBytes(32).toString('hex');
    await db.prepare('DELETE FROM admin_sessions WHERE expires <= ? OR token = ?').run(now,digest(tokenOf(req)));
    await db.prepare('INSERT INTO admin_sessions VALUES (?,?,?,?)').run(digest(token),id,digest(stored),now+lifetime);
    res.cookie(cookie,token,{...options,maxAge:lifetime}).json({ok:true});
  });
  router.post('/logout', async (req,res) => {
    await db.prepare('DELETE FROM admin_sessions WHERE token=?').run(digest(tokenOf(req)));
    res.clearCookie(cookie,options).json({ok:true});
  });
  router.get('/overview',async (req,res) => {
    const s = await db.prepare('SELECT * FROM admin_sessions WHERE token=? AND expires>?').get(digest(tokenOf(req)),Date.now());
    if (!s || !Object.hasOwn(accounts,s.login) || s.credential !== digest(accounts[s.login])) return res.status(401).json({error:'Admin sign-in required.'});
    const users = await allUsers();
    const goals = new Map();
    for (const u of users) {
      const goal = (u.goal || 'Goal not set').trim();
      goals.set(goal, (goals.get(goal) || 0) + 1);
    }
    res.json({totalLearners:users.length,scansCompleted:users.filter(u=>u.skill_analysis || u.skillAnalysis).length,
      roadmapsCreated:users.filter(u=>u.roadmap).length,activeCities:new Set(users.map(u=>u.city).filter(Boolean)).size,
      topGoals:[...goals].sort((a,b)=>b[1]-a[1]).slice(0,5).map(([goal,learners])=>({goal,learners}))});
  });
  return router;
}
module.exports = { adminRoutes };
