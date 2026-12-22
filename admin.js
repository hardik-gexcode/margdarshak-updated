const express = require('express');
const { randomBytes, createHash, scryptSync, timingSafeEqual } = require('node:crypto');

function adminRoutes(db, env = process.env) {
  db=require('./storage').storage(db);
  const router = express.Router();
  let accounts = {};
  try { accounts = JSON.parse(env.ADMIN_ACCOUNTS_JSON || '{}') || {}; }
  catch { console.warn('Admin sign-in disabled: invalid ADMIN_ACCOUNTS_JSON.'); }
  const cookie = 'mg_admin';
  const options = { httpOnly: true, secure: env.NODE_ENV === 'production'||!!env.VERCEL, sameSite: 'strict', path: '/api/admin' };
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
  function authenticate(id,password) {
    const stored=Object.hasOwn(accounts,id) && accounts[id];
    const match=typeof stored==='string' && /^([a-f0-9]{32}):([a-f0-9]{128})$/.exec(stored);
    const hash=scryptSync(password,match?match[1]:'0'.repeat(32),64);
    return match && timingSafeEqual(hash,Buffer.from(match[2],'hex'));
  }
  router.post(['/login','/learners/:id/reset'],(req,res,next)=>{
    const now=Date.now();
    for(const [key,entry] of attempts) if(entry.until<=now) attempts.delete(key);
    const key=req.ip;
    const attempt=attempts.get(key)||{count:0,until:now+10*60*1000};
    if(attempt.count>=10)return res.status(429).json({error:'Too many attempts. Try again in ten minutes.'});
    attempt.count++;
    attempts.set(key,attempt);
    res.on('finish',()=>{if(res.statusCode===200)attempts.delete(key);});
    next();
  });
  router.post('/login', async (req,res) => {
    const {login, password} = req.body || {};
    if (typeof login !== 'string' || typeof password !== 'string' || password.length > 512) return res.status(400).json({error:'Enter your admin login and password.'});
    const now = Date.now();
    const id=login.trim().toLowerCase();
    if(!authenticate(id,password))return res.status(401).json({error:'Invalid admin credentials.'});
    const stored=accounts[id];
    const token = randomBytes(32).toString('hex');
    await db.prepare('DELETE FROM admin_sessions WHERE expires <= ? OR token = ?').run(now,digest(tokenOf(req)));
    await db.prepare('INSERT INTO admin_sessions VALUES (?,?,?,?)').run(digest(token),id,digest(stored),now+lifetime);
    res.cookie(cookie,token,{...options,maxAge:lifetime}).json({ok:true});
  });
  router.post('/logout', async (req,res) => {
    await db.prepare('DELETE FROM admin_sessions WHERE token=?').run(digest(tokenOf(req)));
    res.clearCookie(cookie,options).json({ok:true});
  });
  router.use(async (req,res,next)=>{
    const token=tokenOf(req);
    if(!token)return res.status(401).json({error:'Admin sign-in required.'});
    const s=await db.prepare('SELECT * FROM admin_sessions WHERE token=? AND expires>?').get(digest(token),Date.now());
    if(!s || typeof accounts[s.login]!=='string' || !Object.hasOwn(accounts,s.login) || s.credential!==digest(accounts[s.login]))
      return res.status(401).json({error:'Admin sign-in required.'});
    req.admin=s.login;
    next();
  });
  const catalog=[...require('./courses/catalog'),...require('./courses/legacy-catalog')];
  const {describe}=require('./courses/routes');
  const courseName=id=>id==='all'?'All courses':catalog.find(c=>c.id===id || c.id==='nptel-'+id)?.title||id;
  require('./courses/reviews').reviewRoutes(router,db,env,courseName);
  require('./agni').adminRoutes(router,db);
  const pageSize=20;
  const offsetOf=req=>Math.min(10000000,Math.max(0,parseInt(req.query.offset,10)||0));
  router.get('/overview',async (req,res)=>{
    const stats=await db.prepare(`SELECT COUNT(*) totalLearners,COUNT(skill_analysis) scansCompleted,
      COUNT(roadmap) roadmapsCreated,COUNT(DISTINCT NULLIF(trim(city),'')) activeCities,
      (SELECT COUNT(*) FROM course_certificates) certificates FROM users`).get();
    const topGoals=await db.prepare(`SELECT COALESCE(NULLIF(trim(goal),''),'Goal not set') goal, COUNT(*) learners
      FROM users GROUP BY 1 ORDER BY learners DESC,1 LIMIT 5`).all();
    res.json({...stats,topGoals,login:req.admin});
  });
  router.get('/learners',async(req,res)=>{
    const q=String(req.query.q||'').trim().slice(0,254);
    const rows=await db.prepare(`SELECT id,name,email,city,xp,created_at,
      (SELECT COUNT(*) FROM course_enrollments WHERE learner=u.id) courses,
      (SELECT COUNT(*) FROM course_certificates WHERE learner=u.id) certificates,
      (SELECT created_at FROM learner_activity WHERE learner=u.id ORDER BY id DESC LIMIT 1) lastActivity
      FROM users u WHERE ?='' OR instr(lower(name||' '||email||' '||city||' '||id),lower(?))>0
      ORDER BY u.created_at DESC,id LIMIT ? OFFSET ?`).all(q,q,pageSize+1,offsetOf(req));
    res.json({rows:rows.slice(0,pageSize),more:rows.length>pageSize,pageSize});
  });
  router.get('/activity',async(req,res)=>{
    const learner=String(req.query.learner||'');
    const cursor=Number(req.query.before);
    const args=[],where=[];
    if(learner){where.push('a.learner=?');args.push(learner);}
    if(Number.isSafeInteger(cursor)&&cursor>0){where.push('a.id<?');args.push(cursor);}
    const events=await db.prepare(`SELECT a.id,a.learner,a.created_at,a.action,a.detail,u.name
      FROM learner_activity a JOIN users u ON u.id=a.learner
      ${where.length?'WHERE '+where.join(' AND '):''} ORDER BY a.id DESC LIMIT ?`).all(...args,pageSize+1);
    res.json({rows:events.slice(0,pageSize).map(e=>({...e,detail:courseName(e.detail)})),more:events.length>pageSize});
  });
  router.get('/learners/:id',async(req,res)=>{
    const id=req.params.id;
    const profile=await db.prepare(`SELECT id,name,email,city,background,goal,xp,level,badges,created_at,
      skill_analysis IS NOT NULL scanned,roadmap IS NOT NULL planned,
      (SELECT COUNT(*) FROM sessions WHERE email=u.email) sessions
      FROM users u WHERE id=?`).get(id);
    if(!profile)return res.status(404).json({error:'Learner not found.'});
    const [orders,rows]=await Promise.all([
      db.prepare(`SELECT o.order_id,o.product,o.status,o.amount,o.coupon,o.mode,o.created_at,o.channel,o.reviewed_by,o.reason,
        r.seq,r.issued_at FROM course_orders o LEFT JOIN course_receipts r ON r.order_id=o.order_id
        WHERE o.learner=? ORDER BY o.created_at DESC`).all(id),
      db.prepare(`SELECT e.course,e.progress,e.started_at,c.id certificate,c.issued_at
        FROM course_enrollments e LEFT JOIN course_certificates c ON c.learner=e.learner AND c.course=e.course
        WHERE e.learner=? ORDER BY e.started_at DESC`).all(id)
    ]);
    const courses=rows.map(row=>{
      const course=catalog.find(c=>c.id===row.course);
      if(!course)return {title:row.course,certificate:row.certificate};
      const {title,count,ended,submitted,watched,credited,total,correct,questions}=describe(course,JSON.parse(row.progress),row.certificate);
      return {title,count,ended,submitted,watched,credited,total,correct,questions,certificate:row.certificate,started:row.started_at,issued:row.issued_at};
    });
    res.json({profile:{...profile,learnerId:require('./courses/learner-id').learnerId(id),badges:JSON.parse(profile.badges||'[]')},courses,
      orders:orders.map(o=>({...o,product:courseName(o.product),
        receipt:o.seq&&o.mode===(env.RAZORPAY_KEY_ID?.startsWith('rzp_test_')?'test':'live')?require('./courses/receipts').numberOf(o):null}))});
  });
  router.post('/learners/:id/reset',async(req,res)=>{
    if(!req.is('application/json')||req.get('x-admin-action')!=='reset')
      return res.status(400).json({error:'Confirm the reset request.'});
    const id=req.params.id;
    const {password}=req.body||{};
    if(typeof password!=='string'||password.length>512||!authenticate(req.admin,password))
      return res.status(403).json({error:'Check your admin password or retry in ten minutes.'});
    const token=randomBytes(32).toString('hex'),expires=Date.now()+15*60000;
    const saved=await db.transaction(async()=>{
      if(!await db.prepare('SELECT 1 FROM users WHERE id=?').get(id))return false;
      await db.prepare('INSERT OR REPLACE INTO learner_resets(learner,digest,expires) VALUES(?,?,?)').run(id,digest(token),expires);
      await req.activity(id,'Password reset link issued','Admin · '+req.admin);
      return true;
    }).immediate();
    if(!saved)return res.status(404).json({error:'Learner not found.'});
    res.json({token,expires});
  });
  return router;
}
module.exports = {adminRoutes};
