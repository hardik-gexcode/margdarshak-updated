const externalGeminiKey=Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

require('express-async-errors');
const app = express();
app.get('/api/internal/cloud-backup', require('./backups/cloud').handler());
app.use(cors());
const search = require('./search');
const catalog = require('./courses/catalog');
const info = require('./site-info');
search.discovery(app,catalog,info.infoSlugs);


// ─── Upload directory ──────────────────────────────────────────────────────────
const UPLOAD = path.join(__dirname, 'uploads');
if (!process.env.VERCEL && !process.env.TURSO_DATABASE_URL && !fs.existsSync(UPLOAD)) fs.mkdirSync(UPLOAD, { recursive: true });
if(!process.env.VERCEL && !process.env.TURSO_DATABASE_URL) app.use('/uploads', express.static(UPLOAD));

// ─── Cinematic video assets (hero, HQ map, login) ─────────────────────────────
// Vercel serves these directly from public/. Local/self-hosted Express
// handles range requests and gives browsers the same reuse window.
if(!process.env.VERCEL || process.env.VERCEL_ENV==='development'){
  app.use('/videos',express.static(path.join(__dirname,'public','videos'),{maxAge:'7d'}));
  app.use('/assets',express.static(path.join(__dirname,'public','assets'),{maxAge:'1d'}));
}
info.registerInfoPages(app);

// ─── SQLite (better-sqlite3 — synchronous, file-based, free, no cloud) ────────
const hosted=!!process.env.VERCEL;
const cloud=!!process.env.TURSO_DATABASE_URL;
const {storage}=require('./storage');
let db;
try {
  if(cloud) {
    const url=process.env.TURSO_DATABASE_URL;
    if(hosted && (!/^(libsql|https):\/\//.test(url) || !process.env.TURSO_AUTH_TOKEN))
      throw Error('Missing persistent database credentials');
    const {createClient}=url.startsWith('file:') ? require('@libsql/client') : require('@libsql/client/web');
    db=storage(createClient({url,authToken:process.env.TURSO_AUTH_TOKEN}));
  } else {
    if(hosted)throw Error('Missing persistent database');
    const Database=require('better-sqlite3');
    const local=new Database(process.env.DB_PATH || path.join(__dirname,'margdarshak.db'));
    local.pragma('journal_mode = WAL');
    db=storage(local);
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      background TEXT DEFAULT '',
      goal TEXT DEFAULT '',
      city TEXT DEFAULT '',
      xp INTEGER DEFAULT 0,
      level INTEGER DEFAULT 1,
      badges TEXT DEFAULT '[]',
      avatar TEXT DEFAULT NULL,
      skill_analysis TEXT DEFAULT NULL,
      roadmap TEXT DEFAULT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS sessions_by_email ON sessions(email);
    CREATE INDEX IF NOT EXISTS learners_by_signup ON users(created_at DESC,id);
  `);
  if(db.remote) db.exec('CREATE TABLE IF NOT EXISTS avatars (learner TEXT PRIMARY KEY,id TEXT UNIQUE NOT NULL,mime TEXT NOT NULL,data BLOB NOT NULL);');
} catch(e) {
  console.error('Database initialization failed. Check persistent storage configuration.');
  db=null;
}
app.use('/api',async(req,res,next)=>{
  // Keep account, payment and learning data private by default. Only the
  // unpersonalized public catalog opts into shared caching below.
  res.set('Cache-Control','private, no-store');
  if(req.path==='/status' || (req.method==='GET' && /^\/catalog(?:\/|$)/.test(req.path)))return next();
  if(!db && (hosted || cloud || process.env.NODE_ENV==='production'))return res.status(503).json({error:'Persistent storage is not configured.'});
  if(db)await db.ready();
  next();
});
app.get('/api/avatars/:id',async(req,res)=>{
  const row=db?.remote && await db.prepare('SELECT mime,data FROM avatars WHERE id=?').get(req.params.id);
  if(!row)return res.sendStatus(404);
  res.set('X-Content-Type-Options','nosniff').type(row.mime).send(Buffer.from(row.data));
});

const {activityLog,trackCourseChanges}=require('./activity');
const activity=activityLog(db);
app.use('/api',(req,res,next)=>{req.activity=activity;next();});
const billing = require('./courses/payments').payments(db, auth);
if(db)require('./courses/receipts').includeExisting(db);
app.post('/api/payments/webhook', express.raw({type:'application/json',limit:'512kb'}), billing.webhook);
app.use(['/api/chat','/api/analyze','/api/roadmap','/api/admin','/api/auth/reset-password'],express.json({limit:'10kb'}));
app.use(express.json({ limit: '15mb' }));
app.use('/api/payments', billing.router);
app.use('/api/agni',require('./agni').publicRoutes(db,auth));
app.use('/api/admin', require('./admin').adminRoutes(db));

// ─── Password hashing (using built-in crypto — no external dep needed) ────────
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
function verifyPassword(password, stored) {
  try {
    const [salt, hash] = stored.split(':');
    const check = crypto.scryptSync(password, salt, 64).toString('hex');
    return check === hash;
  } catch { return false; }
}

// ─── Fallback in-memory store (if SQLite unavailable) ─────────────────────────
const memUsers = new Map();
const memSessions = new Map();

// ─── DB helpers ───────────────────────────────────────────────────────────────
async function dbGetUser(email) {
  if (db) {
    const row = await db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!row) return null;
    return { ...row, badges: JSON.parse(row.badges || '[]'), skillAnalysis: row.skill_analysis ? JSON.parse(row.skill_analysis) : null, roadmap: row.roadmap ? JSON.parse(row.roadmap) : null };
  }
  return memUsers.get(email) || null;
}
async function dbSetUser(user, creating=false, points=0, badge=null) {
  if (db) {
    if (!creating) {
      // A concurrent course enrollment can update XP while a guidance request is running.
      const saved=await db.prepare(`UPDATE users SET name=?,background=?,goal=?,city=?,xp=xp+?,
        level=1+CAST((xp+?)/100 AS INTEGER),badges=CASE WHEN ? IS NULL OR EXISTS
          (SELECT 1 FROM json_each(badges) WHERE value=?) THEN badges ELSE json_insert(badges,'$[#]',?) END,
        avatar=?,skill_analysis=?,roadmap=? WHERE email=? RETURNING xp,level,badges`)
        .get(user.name, user.background || '', user.goal || '', user.city || '', points, points, badge, badge, badge,
          user.avatar || null, user.skillAnalysis ? JSON.stringify(user.skillAnalysis) : null, user.roadmap ? JSON.stringify(user.roadmap) : null, user.email);
      Object.assign(user,saved,{badges:JSON.parse(saved.badges)});
    } else {
      await db.prepare(`INSERT INTO users (id,name,email,password_hash,background,goal,city,xp,level,badges,avatar,skill_analysis,roadmap) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(user.id, user.name, user.email, user.password_hash, user.background || '', user.goal || '', user.city || '', user.xp || 0, user.level || 1, JSON.stringify(user.badges || []), user.avatar || null, user.skillAnalysis ? JSON.stringify(user.skillAnalysis) : null, user.roadmap ? JSON.stringify(user.roadmap) : null);
    }
  } else {
    memUsers.set(user.email, user);
  }
}
async function dbGetSession(token) {
  if (db) return (await db.prepare('SELECT email FROM sessions WHERE token = ?').get(token))?.email;
  return memSessions.get(token);
}
async function dbSetSession(token, email) {
  if (db) {
    await db.prepare('INSERT INTO sessions (token, email) VALUES (?, ?)').run(token, email);
  } else {
    memSessions.set(token, email);
  }
}
async function dbDeleteSession(token) {
  if (db) await db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  else memSessions.delete(token);
}

async function dbAllUsers(){
  if(!db)return Array.from(memUsers.values());
  const rows=await db.prepare('SELECT name,xp,level,badges,city,avatar FROM users ORDER BY xp DESC LIMIT 10').all();
  return rows.map(row=>({...row,badges:JSON.parse(row.badges||'[]')}));
}

const genId = () => crypto.randomUUID();
const safe = u => {
  const { password_hash, password, skill_analysis, roadmap, ...s } = u;
  return { ...s, learnerId:require('./courses/learner-id').learnerId(u.id), skillAnalysis: u.skillAnalysis, roadmap: u.roadmap };
};

const {gemini,guidanceRoutes} = require('./guidance');
const ai = gemini();
// The local key dialog replaces .env atomically after testing it with Google.
// Hosted secrets take precedence and stay under the hosting provider's control.
if(process.env.HOST==='127.0.0.1' && !externalGeminiKey) {
  const {settingsPath,openSettings}=require('./scripts/private-settings');
  fs.watchFile(settingsPath,{interval:1500,persistent:false},()=>{
    try {
      const settings=openSettings().parse();
      Object.assign(ai,gemini({...settings,GEMINI_MODEL:process.env.GEMINI_MODEL || settings.GEMINI_MODEL}));
    } catch {console.warn('Could not reload local Gemini settings.');}
  });
}
const getOpenings = require('./openings').jobFeed();

// ─── XP & Badges ──────────────────────────────────────────────────────────────
async function addXP(u, amt, bid) {
  u.xp = (u.xp || 0) + amt;
  u.level = Math.floor(u.xp / 100) + 1;
  if (bid && !u.badges.includes(bid)) u.badges.push(bid);
  await dbSetUser(u,false,amt,bid);
}

// ─── Auth Routes ──────────────────────────────────────────────────────────────
app.post('/api/auth/register', async (req, res) => {
  const { name, email, password, background, goal, city } = req.body;
  if (!name || !email || !password) return res.status(400).json({ error: 'Name, email and password required.' });
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  if(typeof name!=='string'||!name.trim()||name.length>100||typeof email!=='string'||!email.trim()||email.length>254||typeof password!=='string'||password.length>512)return res.status(400).json({error:'Enter a valid name, email and password.'});
  if (await dbGetUser(email)) return res.status(400).json({ error: 'Email already registered.' });
  const user = { id: genId(), name, email, password_hash: hashPassword(password), background: background || '', goal: goal || '', city: city || '', xp: 0, level: 1, badges: [], avatar: null, skillAnalysis: null, roadmap: null, createdAt: new Date().toISOString() };
  try {await dbSetUser(user,true);} catch(e) {
    if(/UNIQUE constraint failed: users.email/.test(e.message))return res.status(409).json({error:'Email already registered.'});
    throw e;
  }
  const token = genId();
  await dbSetSession(token, email);
  await activity(user.id,'Registered');
  res.json({ token, user: safe(user) });
});

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body;
  if(typeof email!=='string'||typeof password!=='string'||password.length>512)return res.status(400).json({error:'Enter your email and password.'});
  const user = await dbGetUser(email);
  if (!user) return res.status(401).json({ error: 'Invalid email or password.' });
  const valid = user.password_hash ? verifyPassword(password, user.password_hash) : (user.password === password); // legacy fallback
  if (!valid) return res.status(401).json({ error: 'Invalid email or password.' });
  const token = genId();
  if(db){
    const saved=await db.prepare('INSERT INTO sessions(token,email) SELECT ?,email FROM users WHERE email=? AND password_hash=?').run(token,email,user.password_hash);
    if(!saved.changes)return res.status(401).json({error:'Please sign in again.'});
  }else await dbSetSession(token,email);
  await activity(user.id,'Signed in');
  res.json({ token, user: safe(user) });
});

app.post('/api/auth/logout', async (req, res) => {
  const token = req.headers.authorization?.replace('Bearer ', '');
  if (token) {
    const email=await dbGetSession(token);
    await dbDeleteSession(token);
    if(email){
      const user=await dbGetUser(email);
      if(user)await activity(user.id,'Signed out');
    }
  }
  res.json({ ok: true });
});

app.post('/api/auth/reset-password',async(req,res)=>{
  res.set('Cache-Control','no-store');
  const {token,password}=req.body || {};
  if(!db || typeof token!=='string'|| !/^[a-f0-9]{64}$/.test(token))return res.status(400).json({error:'Invalid reset link.'});
  if(typeof password!=='string'||password.length<12||password.length>512)return res.status(400).json({error:'Use a password of 12 to 512 characters.'});
  const digest=crypto.createHash('sha256').update(token).digest('hex');
  const changed=await db.transaction(async()=>{
    const reset=await db.prepare('DELETE FROM learner_resets WHERE digest=? AND expires>? RETURNING learner').get(digest,Date.now());
    if(!reset)return false;
    const saved=await db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hashPassword(password),reset.learner);
    if(!saved.changes)return false;
    await db.prepare('DELETE FROM sessions WHERE email=(SELECT email FROM users WHERE id=?)').run(reset.learner);
    await db.prepare('DELETE FROM course_playback WHERE learner=?').run(reset.learner);
    await activity(reset.learner,'Password reset completed');
    return true;
  }).immediate();
  if(!changed)return res.status(400).json({error:'This reset link has expired or has already been used.'});
  res.json({ok:true});
});

// ─── Auth Middleware ───────────────────────────────────────────────────────────
async function auth(req, res, next) {
  const token = req.headers.authorization?.replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: 'Unauthorized.' });
  // A course or order request needs an identity, never a full profile, AI
  // results or password hash. A single indexed join still checks revocation.
  if(db && /^\/api\/(courses|payments)(?:[/?]|$)/i.test(req.originalUrl)){
    const identity=await db.prepare(`SELECT u.id,u.name FROM sessions s
      JOIN users u ON u.email=s.email WHERE s.token=?`).get(token);
    if(!identity)return res.status(401).json({error:'Session expired. Please log in again.'});
    req.user=identity;
    return next();
  }
  const email = await dbGetSession(token);
  if (!email) return res.status(401).json({ error: 'Session expired. Please log in again.' });
  const user = await dbGetUser(email);
  if (!user) return res.status(401).json({ error: 'User not found.' });
  req.user = user;
  next();
}

// ─── User Routes ──────────────────────────────────────────────────────────────
const courses = require('./courses/routes').courseRoutes(db, auth, Date.now, undefined, billing);
trackCourseChanges(db);
require('./courses/rewards').install(db);
app.use('/api', courses);

app.get('/api/me', auth, async (req, res) => res.json(safe(req.user)));

app.put('/api/me', auth, async (req, res) => {
  const { name, background, goal, city } = req.body;
  const u = req.user;
  if (name !== undefined && (typeof name!=='string'||!name.trim()||name.length>100))return res.status(400).json({error:'Enter a valid name.'});
  if (name) u.name = name.trim();
  if (background !== undefined) u.background = background;
  if (goal !== undefined) u.goal = goal;
  if (city !== undefined) u.city = city;
  await dbSetUser(u);
  await activity(u.id,'Updated profile');
  res.json(safe(u));
});

// ─── Avatar Upload (FIXED: correct URL path) ──────────────────────────────────
app.post('/api/avatar', auth, async (req, res) => {
  const { base64 } = req.body;
  if(db?.remote){
    const match=typeof base64==='string' && base64.match(/^data:image\/(jpeg|png|webp);base64,([a-zA-Z0-9+/=]+)$/);
    if(!match || match[2].length>3*1024*1024) return res.status(400).json({error:'Use a JPEG, PNG or WebP under 2 MB.'});
    const bytes=Buffer.from(match[2],'base64');
    if(bytes.length>2*1024*1024) return res.status(400).json({error:'Use an image under 2 MB.'});
    const id=crypto.randomUUID();
    await db.prepare('INSERT OR REPLACE INTO avatars (learner,id,mime,data) VALUES (?,?,?,?)').run(req.user.id,id,'image/'+match[1],bytes);
    req.user.avatar='/api/avatars/'+id;
    await addXP(req.user,10,'avatar_set');
    await activity(req.user.id,'Updated profile photo');
    return res.json({url:req.user.avatar,xp:req.user.xp,badges:req.user.badges});
  }
  if (!base64) return res.status(400).json({ error: 'No image provided.' });
  try {
    // Strip data URL prefix if present
    const data = base64.replace(/^data:image\/\w+;base64,/, '');
    const buf = Buffer.from(data, 'base64');
    if (buf.length > 8 * 1024 * 1024) return res.status(400).json({ error: 'Image too large. Max 8MB.' });
    const fn = 'av_' + req.user.id + '_' + Date.now() + '.jpg';
    const fp = path.join(UPLOAD, fn);
    fs.writeFileSync(fp, buf);
    // FIX: store the full relative URL that works from the frontend
    req.user.avatar = '/uploads/' + fn;
    await addXP(req.user, 10, 'avatar_set');
    await activity(req.user.id,'Updated profile photo');
    res.json({ url: req.user.avatar, xp: req.user.xp, badges: req.user.badges });
  } catch (e) {
    res.status(500).json({ error: 'Upload failed: ' + e.message });
  }
});

// ─── AI Routes ────────────────────────────────────────────────────────────────
app.use('/api',guidanceRoutes(auth,{db,ai,getUser:dbGetUser,addXP,getOpenings,forLearner:courses.forLearner,passStatus:billing.status}));
app.get('/api/market/openings',auth,async(req,res)=>{
  try {const feed=await getOpenings();await activity(req.user.id,'Viewed job openings');res.json(feed);}
  catch {res.status(503).json({error:'Employer job boards could not be reached. Please retry.'});}
});

// ─── Static Routes ────────────────────────────────────────────────────────────
app.get('/api/market', auth, (req, res) => res.json({ industries: [{ name: 'Information Technology', growth: '+22%', openings: '2.5M+', salary: '₹8-20 LPA', color: '#2B9E96' }, { name: 'Data & AI', growth: '+38%', openings: '450K+', salary: '₹12-35 LPA', color: '#7B6CF6' }, { name: 'Financial Services', growth: '+15%', openings: '1.2M+', salary: '₹6-18 LPA', color: '#E8601A' }, { name: 'E-commerce', growth: '+25%', openings: '800K+', salary: '₹4-12 LPA', color: '#F472B6' }, { name: 'Healthcare Tech', growth: '+18%', openings: '300K+', salary: '₹5-15 LPA', color: '#4A9E3A' }, { name: 'EdTech', growth: '+20%', openings: '180K+', salary: '₹4-10 LPA', color: '#F5C842' }], topSkills: [{ skill: 'Python', demand: 98, salary: '₹8-25 LPA', jobs: '180K+' }, { skill: 'Data Analysis', demand: 95, salary: '₹6-20 LPA', jobs: '220K+' }, { skill: 'Machine Learning', demand: 92, salary: '₹12-35 LPA', jobs: '85K+' }, { skill: 'Cloud (AWS/Azure)', demand: 90, salary: '₹10-28 LPA', jobs: '150K+' }, { skill: 'React / Node.js', demand: 88, salary: '₹7-22 LPA', jobs: '200K+' }, { skill: 'Digital Marketing', demand: 85, salary: '₹4-12 LPA', jobs: '300K+' }, { skill: 'SQL & Databases', demand: 87, salary: '₹6-18 LPA', jobs: '175K+' }, { skill: 'Communication', demand: 80, salary: '₹5-15 LPA', jobs: '500K+' }], topCompanies: [{ name: 'TCS', openings: '45K+', type: 'IT Services', location: 'Pan India' }, { name: 'Infosys', openings: '38K+', type: 'IT Services', location: 'Pan India' }, { name: 'Flipkart', openings: '8K+', type: 'E-commerce', location: 'Bengaluru' }, { name: 'Razorpay', openings: '2K+', type: 'FinTech', location: 'Bengaluru' }, { name: 'Zomato', openings: '3K+', type: 'FoodTech', location: 'Gurugram' }, { name: 'Amazon India', openings: '12K+', type: 'E-commerce/Cloud', location: 'Hyderabad' }, { name: 'Paytm', openings: '4K+', type: 'FinTech', location: 'Noida' }, { name: 'Swiggy', openings: '5K+', type: 'FoodTech', location: 'Bengaluru' }], salaryTrends: [{ month: 'Jul', avg: 7.2 }, { month: 'Aug', avg: 7.5 }, { month: 'Sep', avg: 7.8 }, { month: 'Oct', avg: 8.1 }, { month: 'Nov', avg: 8.4 }, { month: 'Dec', avg: 8.6 }, { month: 'Jan', avg: 9.0 }, { month: 'Feb', avg: 9.2 }, { month: 'Mar', avg: 9.5 }] }));

app.get('/api/badges', auth, (req, res) => {
  const ALL = [{ id: 'first_analysis', name: 'Navigator', icon: '🧭', desc: 'Completed first AI Skill Scan', xp: 50 }, { id: 'roadmap_created', name: 'Pathfinder', icon: '🗺️', desc: 'Generated 90-day roadmap', xp: 30 }, { id: 'first_chat', name: 'Curious Mind', icon: '💬', desc: 'First AI mentor conversation', xp: 5 }, { id: 'avatar_set', name: 'Face of India', icon: '🤳', desc: 'Uploaded profile picture', xp: 10 }, { id: 'week_streak', name: 'Consistent', icon: '🔥', desc: '7-day learning streak', xp: 100 }, { id: 'top10', name: 'Rising Star', icon: '⭐', desc: 'Reached top 10 leaderboard', xp: 200 }, { id: 'skill_master', name: 'Skill Master', icon: '🏆', desc: 'Completed 5 skill assessments', xp: 150 }, { id: 'mentor_10', name: 'Guided', icon: '🎓', desc: '10 AI mentor conversations', xp: 80 }];
  res.json([...require('./courses/rewards').badges,...ALL].map(b => ({ ...b, earned: (req.user.badges || []).includes(b.id) })));
});

app.get('/api/leaderboard', auth, async (req, res) => {
  res.json((await dbAllUsers()).map(u => ({ name: u.name, xp: u.xp || 0, level: u.level || 1, badges: (u.badges || []).length, city: u.city || 'India', avatar: u.avatar || null })).sort((a, b) => b.xp - a.xp).slice(0, 10));
});

let receiptCheck;
app.get('/api/status',async(req,res)=>{
  if(db)await db.ready();
  // Only render once per instance, even for concurrent health checks.
  receiptCheck??=Promise.resolve().then(()=>require('./courses/receipt-pdf').check()).catch(err=>{
    console.error('Receipt PDF check failed:',err.message.split('\n')[0]);
    return false;
  });
  const receiptAssets=await receiptCheck;
  res.status(db?200:503).json({ok:!!db,aiMode:ai.configured?'gemini-configured':'unconfigured',db:db?.remote?'libsql':db?'sqlite':'unavailable',receiptAssets});
});
app.use('/api',(err,req,res,next)=>{
  if(res.headersSent)return next(err);
  const status=err.status===413?413:err.status===400?400:503;
  res.status(status).json({error:status===413?'Request too large.':status===400?'Invalid request.':'Unable to reach learner storage. Please retry.'});
});

// ─── Serve React build ────────────────────────────────────────────────────────
const BUILD = path.join(__dirname, 'app', 'build');
const LANDING = path.join(__dirname, 'index.html');

// Landing page FIRST — before React static, so / always shows landing
const homepage = search.home(fs.readFileSync(LANDING, 'utf8'));
app.get('/', (_req, res) => revalidate(res).send(homepage));
app.get('/index.html', (_req, res) => res.redirect(301, '/'));

// Validate the self-contained document on reload. The browser can reuse
// unchanged bytes, but a new release gets a new ETag. No profile data here.
let learnerShell;
function learnerPage() {
  return learnerShell ??= fs.readFileSync(path.join(BUILD,'index.html'),'utf8');
}
function revalidate(res) {
  // Only for identical, build-time HTML. Learner data is fetched separately.
  return res.set('Cache-Control','public, max-age=0, must-revalidate')
    .set('Vercel-CDN-Cache-Control','public, max-age=86400').type('html');
}

app.get(['/courses','/courses/:course'], (req,res) => {
  const id = req.params.course;
  const course = id && catalog.find(c => c.id === id || search.coursePath(c) === '/courses/'+id);
  if (id && !course) {
    // Older short courses are available to existing learners only.
    const known = require('./courses/legacy-catalog').some(c=>c.id===id);
    res.set('X-Robots-Tag','noindex');
    if(!known)return res.set('Cache-Control','no-store').status(404).type('html').send(learnerPage());
    return revalidate(res).send(learnerPage());
  }
  if (course && course.id===id) {
    return res.redirect(301,search.coursePath(course)+(req.query.pace==='6'?'?pace=6':''));
  }
  revalidate(res).send(search.coursePage(learnerPage(),catalog,course));
});

// Both post-login routes carry their own styles and code across deployments.
app.get('/dashboard',(req,res)=>{
  revalidate(res);
  const page=path.join(BUILD,'dashboard.html');
  res.sendFile(fs.existsSync(page)?page:path.join(BUILD,'index.html'));
});
app.get(['/admin','/admin.html'],(req,res)=>{
  res.set('Cache-Control','private, no-store');
  res.set('X-Frame-Options','DENY');
  const page=path.join(BUILD,'admin.html');
  res.sendFile(fs.existsSync(page)?page:path.join(BUILD,'index.html'));
});
app.get('/district',(req,res)=>res.redirect('/admin'));
app.get('/dashboard.html',(req,res)=>res.redirect('/dashboard'));

// React static files (js/css/media) — only after landing route is registered
app.use(express.static(BUILD));

// Scanners may block scripts, cookies and the learner app's secondary requests.
require('./courses/verification').registerVerification(app, courses.findCertificate);

const learnerRoutes=['/learner.html','/reset-password','/auth','/analyze','/roadmap','/market','/chat','/badges','/profile','/agni-lab','/agni-meter'];
app.get(learnerRoutes,(req,res)=>{
  const title={'/agni-lab':'Agni Lab','/agni-meter':'Agni Meter'}[req.path.toLowerCase().replace(/\/$/,'')];
  const shell=learnerPage();
  if(/^\/reset-password\/?$/i.test(req.path))return res.set('Cache-Control','private, no-store').type('html').send(shell);
  revalidate(res).send(title ? shell.replace('<title>Margdarshak</title>','<title>'+title+' · Margdarshak</title>')
    .replace('<h1>Margdarshak</h1>','<h1>'+title+'</h1>') : shell);
});

const PORT = process.env.PORT || 3001;
module.exports=app;
if(require.main===module && !hosted)app.listen(PORT, process.env.HOST, () => {
  console.log('\n✅  MARGDARSHAK → http://localhost:' + PORT);
  console.log('🗃️  Database: ' + (db?.remote ? 'libSQL' : db ? 'SQLite' : 'In-memory (install better-sqlite3 for persistence)'));
  console.log('🤖  AI: ' + (ai.configured ? 'Gemini configured (' + ai.model + ')' : 'Awaiting a provider key'));
  if (!ai.configured) console.log('\n💡  Get free Gemini key: https://aistudio.google.com/app/apikey\n    Add to .env: GEMINI_API_KEY=your_key\n');
  console.log('🏠  Landing: http://localhost:' + PORT + '/');
  console.log('📱  App:     http://localhost:' + PORT + '/auth\n');
});
